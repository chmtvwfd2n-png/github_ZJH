// 套件：键盘表单实际提交与恢复（设置页“昵称”与“工作空间名称”）
// 用键盘（Tab / Enter / Ctrl+A / 输入）真正提交“保存资料”与“保存名称”，确认 /auth/me 读到新值后再用键盘改回原值；
// 结束时（含异常）通过 API 兜底恢复昵称、头像与工作空间名称，保证不影响其他套件与视觉基线。
// 只修改演示账号自己的资料并立即恢复，不创建任务、不消耗额度；不需要复位（pnpm e2e:reset 也会兜底恢复默认资料）。
import { activeInfo, api, currentWorkspaceId, demoLogin, newPage } from '../lib/harness.mjs';

const NEW_NICKNAME = '键盘测试昵称';
const NEW_WORKSPACE_NAME = '键盘测试空间';

function hasRing(info) {
  return info.focusVisible && info.indicator;
}

async function tabUntil(page, predicate, maxTabs) {
  for (let i = 1; i <= maxTabs; i += 1) {
    await page.keyboard.press('Tab');
    const info = await activeInfo(page);
    if (predicate(info)) {
      return { found: true, tabs: i, info };
    }
  }
  return { found: false, tabs: maxTabs, info: await activeInfo(page) };
}

async function blur(page) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
}

/** 用跳转链接（首次 Tab + Enter）把焦点移入主内容区 */
async function skipToMain(page) {
  await blur(page);
  await page.keyboard.press('Tab');
  const skip = await activeInfo(page);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  const landed = await activeInfo(page);
  return { skip, landed };
}

/** 轮询 /auth/me 直到满足条件（提交后等待接口生效） */
async function waitMe(page, predicate, timeoutMs = 8000) {
  const started = Date.now();
  let me = null;
  while (Date.now() - started < timeoutMs) {
    me = (await api(page, 'GET', '/auth/me')).body;
    if (predicate(me)) {
      return { ok: true, me };
    }
    await page.waitForTimeout(150);
  }
  return { ok: false, me };
}

async function isActiveButtonEnabled(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    return el instanceof HTMLButtonElement ? !el.disabled : false;
  });
}

async function openSettings(page, baseUrl) {
  await page.goto(`${baseUrl}/app/settings`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: '设置', level: 1 }).waitFor({ timeout: 15_000 });
  await page.waitForLoadState('networkidle');
}

export default {
  name: 'keyboard-forms',
  title: '键盘表单实际提交与恢复',
  async run(ctx) {
    const { context, page } = await newPage(ctx, { label: 'keyboard-forms', width: 1440, height: 900 });
    try {
      await demoLogin(page, ctx.baseUrl);
      const wsId = await currentWorkspaceId(page);
      const initialMe = (await api(page, 'GET', '/auth/me')).body;
      const originalNickname = initialMe.user.nickname;
      const originalAvatarKey = initialMe.user.avatarKey ?? null;
      const originalWorkspaceName = initialMe.workspaces.find((item) => item.id === wsId)?.name ?? '';

      const restoreAll = async () => {
        try {
          await api(page, 'PATCH', '/me', { nickname: originalNickname, avatarKey: originalAvatarKey });
          await api(page, 'PATCH', `/workspaces/${wsId}`, { name: originalWorkspaceName });
        } catch {
          // 页面已关闭或恢复失败时忽略；pnpm e2e:reset 会兜底恢复默认资料
        }
      };

      try {
        // ---------- 1) 个人资料：键盘修改昵称并提交 → 键盘改回 ----------
        await openSettings(page, ctx.baseUrl);
        const skip = await skipToMain(page);
        ctx.check(
          '设置：跳过导航链接直达主内容区',
          skip.skip.text.includes('跳到主要内容') && skip.landed.tag === 'MAIN' && skip.landed.id === 'main-content',
          `landed=${skip.landed.tag}#${skip.landed.id}`,
        );
        await page.keyboard.press('Tab');
        const nicknameFocus = await activeInfo(page);
        ctx.check(
          '设置：首次 Tab 聚焦“昵称”输入框 #profile-nickname 且有可见焦点指示',
          nicknameFocus.tag === 'INPUT' && nicknameFocus.id === 'profile-nickname' && hasRing(nicknameFocus),
          `${nicknameFocus.tag}#${nicknameFocus.id}`,
        );
        await page.keyboard.press('Control+A');
        await page.keyboard.type(NEW_NICKNAME);
        const toSaveProfile = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '保存资料', 12);
        const saveProfileEnabled = await isActiveButtonEnabled(page);
        ctx.check(
          '设置：键盘输入新昵称后 Tab 可达“保存资料”按钮且有可见焦点指示（按钮由禁用变为可用）',
          toSaveProfile.found && hasRing(toSaveProfile.info) && saveProfileEnabled,
          `tabs=${toSaveProfile.tabs} 可用=${saveProfileEnabled}`,
        );
        await page.keyboard.press('Enter');
        const profileSaved = await waitMe(page, (me) => me?.user?.nickname === NEW_NICKNAME);
        ctx.check(
          `设置：在“保存资料”按 Enter 提交后昵称更新为“${NEW_NICKNAME}”（/auth/me 读到新值）`,
          profileSaved.ok,
          `昵称=${profileSaved.me?.user?.nickname}`,
        );

        await openSettings(page, ctx.baseUrl);
        await skipToMain(page);
        await page.keyboard.press('Tab');
        await page.keyboard.press('Control+A');
        await page.keyboard.type(originalNickname);
        const toSaveProfileBack = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '保存资料', 12);
        const saveProfileBackEnabled = await isActiveButtonEnabled(page);
        await page.keyboard.press('Enter');
        const profileRestored = await waitMe(page, (me) => me?.user?.nickname === originalNickname);
        ctx.check(
          '设置：再次用键盘改回原昵称并按 Enter 提交后 /auth/me 昵称恢复原值',
          toSaveProfileBack.found && saveProfileBackEnabled && profileRestored.ok,
          `昵称=${profileRestored.me?.user?.nickname}`,
        );

        // ---------- 2) 工作空间名称：键盘修改并提交 → 键盘改回 ----------
        await openSettings(page, ctx.baseUrl);
        await skipToMain(page);
        const toWorkspaceInput = await tabUntil(page, (a) => a.tag === 'INPUT' && a.id === 'workspace-rename', 12);
        ctx.check(
          '设置：Tab 可达工作空间名称输入框 #workspace-rename 且有可见焦点指示',
          toWorkspaceInput.found && hasRing(toWorkspaceInput.info),
          `tabs=${toWorkspaceInput.tabs}`,
        );
        await page.keyboard.press('Control+A');
        await page.keyboard.type(NEW_WORKSPACE_NAME);
        const toSaveWorkspace = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '保存名称', 4);
        const saveWorkspaceEnabled = await isActiveButtonEnabled(page);
        ctx.check(
          '设置：键盘输入新工作空间名称后 Tab 可达“保存名称”按钮且有可见焦点指示（按钮由禁用变为可用）',
          toSaveWorkspace.found && hasRing(toSaveWorkspace.info) && saveWorkspaceEnabled,
          `tabs=${toSaveWorkspace.tabs} 可用=${saveWorkspaceEnabled}`,
        );
        await page.keyboard.press('Enter');
        const workspaceSaved = await waitMe(page, (me) => me?.workspaces?.some((item) => item.id === wsId && item.name === NEW_WORKSPACE_NAME));
        ctx.check(
          `设置：在“保存名称”按 Enter 提交后工作空间名称更新为“${NEW_WORKSPACE_NAME}”（/auth/me 读到新值）`,
          workspaceSaved.ok,
          `名称=${workspaceSaved.me?.workspaces?.find((item) => item.id === wsId)?.name}`,
        );

        await openSettings(page, ctx.baseUrl);
        await skipToMain(page);
        const toWorkspaceInputBack = await tabUntil(page, (a) => a.tag === 'INPUT' && a.id === 'workspace-rename', 12);
        await page.keyboard.press('Control+A');
        await page.keyboard.type(originalWorkspaceName);
        const toSaveWorkspaceBack = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '保存名称', 4);
        const saveWorkspaceBackEnabled = await isActiveButtonEnabled(page);
        await page.keyboard.press('Enter');
        const workspaceRestored = await waitMe(page, (me) => me?.workspaces?.some((item) => item.id === wsId && item.name === originalWorkspaceName));
        ctx.check(
          '设置：再次用键盘改回原工作空间名称并按 Enter 提交后 /auth/me 恢复原值',
          toWorkspaceInputBack.found && toSaveWorkspaceBack.found && saveWorkspaceBackEnabled && workspaceRestored.ok,
          `名称=${workspaceRestored.me?.workspaces?.find((item) => item.id === wsId)?.name}`,
        );

        // ---------- 3) 登录设备：键盘“下线该设备”撤销一个旧会话（真实撤销、不可恢复；仅撤销演示账号的一个历史会话） ----------
        await openSettings(page, ctx.baseUrl);
        const beforeSessions = (await api(page, 'GET', '/auth/sessions')).body.items ?? [];
        ctx.check(
          '设置：演示账号存在当前会话之外的历史会话（可供下线）',
          beforeSessions.length >= 2 && beforeSessions[0]?.isCurrent === true,
          `会话数=${beforeSessions.length}`,
        );
        await skipToMain(page);
        const toRevoke = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '下线该设备', 30);
        ctx.check(
          '设置：Tab 可达旧会话的“下线该设备”按钮且有可见焦点指示（第 12 站，当前会话为“退出当前设备”）',
          toRevoke.found && hasRing(toRevoke.info),
          `tabs=${toRevoke.tabs}`,
        );
        if (toRevoke.found) {
          await page.keyboard.press('Enter');
          const toastShown = await page
            .getByText('该设备已下线')
            .first()
            .waitFor({ timeout: 8000 })
            .then(() => true)
            .catch(() => false);
          let afterSessions = [];
          for (let i = 0; i < 20; i += 1) {
            afterSessions = (await api(page, 'GET', '/auth/sessions')).body.items ?? [];
            if (beforeSessions.some((item) => !afterSessions.some((next) => next.id === item.id))) {
              break;
            }
            await page.waitForTimeout(200);
          }
          const removedIds = beforeSessions
            .filter((item) => !afterSessions.some((next) => next.id === item.id))
            .map((item) => item.id);
          const currentKept = afterSessions.some((item) => item.id === beforeSessions[0].id);
          ctx.check(
            '设置：在“下线该设备”按 Enter 后提示“该设备已下线”，被撤销的正是该旧会话（/auth/sessions 前后差集仅该会话，当前会话保留）',
            toastShown && removedIds.length === 1 && removedIds[0] === beforeSessions[1].id && currentKept,
            `toast=${toastShown} 撤销=${removedIds.length} 命中目标=${removedIds[0] === beforeSessions[1].id} 当前会话保留=${currentKept}`,
          );
          await page.waitForTimeout(300);
          const visibleSessionButtons = await page.evaluate(() => document.querySelectorAll('main #session-list li button').length);
          ctx.check(
            '设置：下线后会话列表自动刷新并仍默认折叠展示 5 个会话',
            visibleSessionButtons === 5,
            `列表内按钮=${visibleSessionButtons} 个`,
          );
        }

        // ---------- 4) 最终状态校验 ----------
        const finalMe = (await api(page, 'GET', '/auth/me')).body;
        const finalWsName = finalMe.workspaces.find((item) => item.id === wsId)?.name ?? '';
        ctx.check(
          '恢复校验：结束时昵称、头像与工作空间名称与套件开始时一致',
          finalMe.user.nickname === originalNickname &&
            (finalMe.user.avatarKey ?? null) === originalAvatarKey &&
            finalWsName === originalWorkspaceName,
          `昵称=${finalMe.user.nickname} 头像=${finalMe.user.avatarKey ?? 'null'} 工作空间=${finalWsName}`,
        );
      } finally {
        await restoreAll();
      }
    } finally {
      await context.close();
    }
  },
};
