// 套件：不可回滚破坏性操作的键盘验收（真实删除：作品 / 单个素材 / 批量素材 / 注销账户）
// 依赖 media 套件生成的数据（素材 ≥ 5 / 作品 ≥ 3，与 keyboard-dialogs 相同）；全量运行时排在最后（a11y / pwa 之后）。
// 通过键盘 Tab / Enter / 输入实际按下确认按钮完成删除，并用 API 校验结果；本套件会真实修改与删除演示账号数据：
// 注销账户会注销演示账号（邮箱假名化、会话吊销、工作空间归档），因此结束时（含异常，finally）无条件执行
// pnpm e2e:reset 恢复演示账号（reset-demo-data.mjs 会恢复被注销的演示账号）与默认空数据，避免影响后续运行。
// 单独运行（E2E_SUITES=keyboard-destructive）前需先让演示账号拥有 media 套件的数据，否则前置检查失败并提示。
import { spawnSync } from 'node:child_process';

import { activeInfo, api, BASE_URL, currentWorkspaceId, demoLogin, newPage, REPO_ROOT, usageOf } from '../lib/harness.mjs';

const DEMO_PASSWORD = 'Demo12345!';
const ACCOUNT_DELETED_NOTICE = '账户已注销，所有会话已失效。感谢你的使用。';

/**
 * 预期返回错误状态码的校验请求（404 / 401 / 503 等）：经 Playwright APIRequestContext 发送（与浏览器上下文共享 Cookie），
 * 不经过页面脚本 fetch，避免把预期的 4xx/5xx 记录为页面控制台“Failed to load resource”错误。
 */
async function expectedErrorApi(context, method, apiPath, body) {
  const headers = body ? { 'Content-Type': 'application/json' } : {};
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
    const csrf = (await context.cookies()).find((item) => item.name === 'mfaa_csrf')?.value;
    if (csrf) {
      headers['X-CSRF-Token'] = csrf;
    }
  }
  const response = await context.request.fetch(`${BASE_URL}/api/v1${apiPath}`, {
    method,
    headers,
    data: body ? JSON.stringify(body) : undefined,
  });
  let parsed = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }
  return { status: response.status(), body: parsed };
}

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

/** 素材库“批量操作”区域状态（已选数量、批量编辑/批量删除是否可用） */
function batchRegion(page) {
  return page.evaluate(() => {
    const region = document.querySelector('[role="region"][aria-label="批量操作"]');
    const btn = (text) => {
      const button = region && Array.from(region.querySelectorAll('button')).find((item) => (item.textContent ?? '').trim() === text);
      return button ? !button.disabled : null;
    };
    return {
      region: Boolean(region),
      selectedText: region?.querySelector('[aria-live]')?.textContent?.trim() ?? '',
      editEnabled: btn('批量编辑'),
      deleteEnabled: btn('批量删除'),
    };
  });
}

/** 素材库列表计数文案（“共找到 N 个素材”） */
function assetCountText(page) {
  return page.evaluate(() => {
    const span = Array.from(document.querySelectorAll('main span')).find((item) => (item.textContent ?? '').includes('共找到'));
    return span ? (span.textContent ?? '').trim() : '';
  });
}

/** 等待素材列表计数文案更新为指定数量（加载/刷新期间可能暂时为空） */
async function waitAssetCount(page, expected) {
  await page
    .waitForFunction(
      (want) => {
        const span = Array.from(document.querySelectorAll('main span')).find((item) => (item.textContent ?? '').includes('共找到'));
        return Boolean(span) && (span.textContent ?? '').trim() === `共找到 ${want} 个素材`;
      },
      expected,
      { timeout: 8000 },
    )
    .catch(() => undefined);
}

export default {
  name: 'keyboard-destructive',
  title: '不可回滚破坏性操作的键盘验收（真实删除）',
  async run(ctx) {
    const { context, page } = await newPage(ctx, { label: 'keyboard-destructive', width: 1440, height: 900 });
    let resetDone = false;
    const resetDemoData = () => {
      const reset = spawnSync('corepack pnpm run e2e:reset', { cwd: REPO_ROOT, stdio: 'inherit', shell: true });
      return reset.status === 0;
    };
    try {
      await demoLogin(page, ctx.baseUrl);
      const wsId = await currentWorkspaceId(page);
      const usage = await usageOf(page, wsId);
      if (usage.assetCount < 5 || usage.workCount < 3) {
        ctx.check(
          '前置数据：演示账号存在 media 套件生成的素材（≥5）与作品（≥3）',
          false,
          `实际 素材 ${usage.assetCount} / 作品 ${usage.workCount}；请先运行 generateMedia（media）套件或完整 pnpm e2e`,
        );
        return;
      }
      ctx.check(
        '前置数据：演示账号存在 media 套件生成的素材（≥5）与作品（≥3）',
        true,
        `素材 ${usage.assetCount} / 作品 ${usage.workCount}`,
      );

      // ---------- 1) 删除作品：作品详情 → “删除” → 确认弹窗 → Tab 到“删除作品”按 Enter 真实删除 ----------
      const worksBefore = (await api(page, 'GET', `/workspaces/${wsId}/works?limit=50`)).body.items;
      const targetWork = worksBefore[0];
      ctx.check('作品库：存在可供删除的作品', Boolean(targetWork), `共 ${worksBefore.length} 个，目标“${targetWork?.title ?? ''}”`);
      if (!targetWork) {
        return;
      }
      await page.goto(`${ctx.baseUrl}/app/works/${targetWork.id}`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '重命名' }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      const skipWork = await skipToMain(page);
      ctx.check(
        '作品详情：跳过导航链接直达主内容区',
        skipWork.skip.text.includes('跳到主要内容') && skipWork.landed.tag === 'MAIN' && skipWork.landed.id === 'main-content',
        `landed=${skipWork.landed.tag}#${skipWork.landed.id}`,
      );
      const toDeleteWork = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '删除', 20);
      ctx.check('作品详情：Tab 可达“删除”按钮且有可见焦点指示', toDeleteWork.found && hasRing(toDeleteWork.info), `tabs=${toDeleteWork.tabs}`);
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const deleteWorkDialog = await activeInfo(page);
      ctx.check(
        '删除作品弹窗：Enter 打开后焦点自动移入弹窗内且有可见焦点指示',
        deleteWorkDialog.inDialog && hasRing(deleteWorkDialog),
        `${deleteWorkDialog.tag} "${deleteWorkDialog.text.slice(0, 20)}"`,
      );
      const toConfirmWork = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '删除作品', 8);
      ctx.check(
        '删除作品弹窗：Tab 可达“删除作品”确认按钮且有可见焦点指示（此时尚未删除）',
        toConfirmWork.found && hasRing(toConfirmWork.info),
        `tabs=${toConfirmWork.tabs} "${toConfirmWork.info.text}"`,
      );
      const workStillThere = await expectedErrorApi(context, 'GET', `/works/${targetWork.id}`);
      ctx.check(
        '删除作品弹窗：在确认按钮上按 Enter 之前作品仍可访问（未误删）',
        workStillThere.status === 200,
        `GET /works/${targetWork.id.slice(0, 8)}… → ${workStillThere.status}`,
      );
      await page.keyboard.press('Enter');
      const deleteWorkToast = await page
        .getByText('作品已删除')
        .first()
        .waitFor({ timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
      const navigatedToWorks = await page
        .waitForURL((url) => url.pathname === '/app/works', { timeout: 15_000 })
        .then(() => true)
        .catch(() => false);
      await page.waitForLoadState('networkidle');
      ctx.check(
        '作品详情：在删除确认弹窗按 Enter 真实删除作品（提示“作品已删除”并跳转作品库）',
        deleteWorkToast && navigatedToWorks,
        `toast=${deleteWorkToast} url=${new URL(page.url()).pathname}`,
      );
      const worksAfter = (await api(page, 'GET', `/workspaces/${wsId}/works?limit=50`)).body.items;
      const deletedWorkDetail = await expectedErrorApi(context, 'GET', `/works/${targetWork.id}`);
      const usageAfterWork = await usageOf(page, wsId);
      ctx.check(
        '删除作品后 API 校验：作品详情 404、作品列表不再包含该作品（数量 -1）、用量 workCount -1',
        deletedWorkDetail.status === 404 &&
          !worksAfter.some((item) => item.id === targetWork.id) &&
          worksAfter.length === worksBefore.length - 1 &&
          usageAfterWork.workCount === usage.workCount - 1,
        `详情=${deletedWorkDetail.status} 列表 ${worksBefore.length}→${worksAfter.length} 用量 ${usage.workCount}→${usageAfterWork.workCount}`,
      );

      // ---------- 2) 删除单个素材：素材库列表视图 → “删除 …” → 确认弹窗 → Tab 到“删除素材”按 Enter ----------
      const assetsBeforeSingle = (await api(page, 'GET', `/workspaces/${wsId}/assets?limit=50`)).body.items;
      await page.goto(`${ctx.baseUrl}/app/assets`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '素材库', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      const skipAssets = await skipToMain(page);
      ctx.check(
        '素材库：跳过导航链接直达主内容区',
        skipAssets.skip.text.includes('跳到主要内容') && skipAssets.landed.tag === 'MAIN' && skipAssets.landed.id === 'main-content',
        `landed=${skipAssets.landed.tag}#${skipAssets.landed.id}`,
      );
      const toListView = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '列表视图', 20);
      ctx.check('素材库：Tab 可达“列表视图”切换按钮且有可见焦点指示', toListView.found && hasRing(toListView.info), `tabs=${toListView.tabs}`);
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: /^编辑 / }).first().waitFor({ timeout: 10_000 });
      const toDeleteAsset = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.startsWith('删除 '), 14);
      const deletedAssetName = toDeleteAsset.info.text.replace(/^删除\s+/, '');
      ctx.check(
        '素材库：Tab 可达首个素材的“删除 …”按钮且有可见焦点指示',
        toDeleteAsset.found && hasRing(toDeleteAsset.info),
        `tabs=${toDeleteAsset.tabs} "${toDeleteAsset.info.text.slice(0, 24)}"`,
      );
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const deleteAssetDialog = await activeInfo(page);
      ctx.check(
        '删除素材确认弹窗：Enter 打开后焦点自动移入弹窗内且有可见焦点指示',
        deleteAssetDialog.inDialog && hasRing(deleteAssetDialog),
        `${deleteAssetDialog.tag} "${deleteAssetDialog.text.slice(0, 20)}"`,
      );
      const toConfirmAsset = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '删除素材', 8);
      ctx.check(
        '删除素材确认弹窗：Tab 可达“删除素材”确认按钮且有可见焦点指示（此时尚未删除）',
        toConfirmAsset.found && hasRing(toConfirmAsset.info),
        `tabs=${toConfirmAsset.tabs} "${toConfirmAsset.info.text}"`,
      );
      await page.keyboard.press('Enter');
      const deleteAssetToast = await page
        .getByText('素材已删除', { exact: true })
        .first()
        .waitFor({ timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
      await page
        .getByRole('dialog')
        .waitFor({ state: 'detached', timeout: 8000 })
        .catch(() => undefined);
      await waitAssetCount(page, assetsBeforeSingle.length - 1);
      const countAfterSingle = await assetCountText(page);
      const assetsAfterSingle = (await api(page, 'GET', `/workspaces/${wsId}/assets?limit=50`)).body.items;
      const removedSingle = assetsBeforeSingle.filter((item) => !assetsAfterSingle.some((next) => next.id === item.id));
      const usageAfterSingle = await usageOf(page, wsId);
      ctx.check(
        '素材库：在删除素材确认弹窗按 Enter 真实删除该素材（提示“素材已删除”、弹窗关闭、列表计数刷新）',
        deleteAssetToast && removedSingle.length === 1 && removedSingle[0]?.name === deletedAssetName && countAfterSingle === `共找到 ${assetsAfterSingle.length} 个素材`,
        `toast=${deleteAssetToast} 被删“${removedSingle[0]?.name ?? ''}” 列表计数="${countAfterSingle}"`,
      );
      const deletedAssetGet = removedSingle[0] ? await expectedErrorApi(context, 'GET', `/assets/${removedSingle[0].id}`) : { status: 0 };
      ctx.check(
        '删除素材后 API 校验：列表恰好减少 1 个且为被删除的素材，详情 404，用量 assetCount -1',
        removedSingle.length === 1 &&
          assetsAfterSingle.length === assetsBeforeSingle.length - 1 &&
          deletedAssetGet.status === 404 &&
          usageAfterSingle.assetCount === usage.assetCount - 1,
        `列表 ${assetsBeforeSingle.length}→${assetsAfterSingle.length} 详情=${deletedAssetGet.status} 用量 ${usage.assetCount}→${usageAfterSingle.assetCount}`,
      );

      // ---------- 3) 批量删除素材：选择模式选中 2 个 → 批量删除 → 确认弹窗 → Tab 到“确认删除 2 个”按 Enter ----------
      const assetsBeforeBatch = (await api(page, 'GET', `/workspaces/${wsId}/assets?limit=50`)).body.items;
      await page.goto(`${ctx.baseUrl}/app/assets`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '素材库', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await skipToMain(page);
      const toSelectMode = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '批量选择', 20);
      ctx.check('素材库：Tab 可达“批量选择”按钮且有可见焦点指示', toSelectMode.found && hasRing(toSelectMode.info), `tabs=${toSelectMode.tabs}`);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      const toPick1 = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.startsWith('选择 '), 8);
      ctx.check('素材库选择模式：Tab 可达首个素材的“选择 …”切换按钮且有可见焦点指示', toPick1.found && hasRing(toPick1.info), `tabs=${toPick1.tabs}`);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
      const pick1 = await activeInfo(page);
      const picked1Name = pick1.text.replace(/^取消选择\s+/, '');
      ctx.check(
        '素材库选择模式：在首个“选择 …”按 Enter 选中该素材（名称变“取消选择 …”，已选 1 个）',
        pick1.tag === 'BUTTON' && pick1.text.startsWith('取消选择 ') && hasRing(pick1) && (await batchRegion(page)).selectedText.includes('已选 1 个'),
        `"${pick1.text.slice(0, 20)}" ${(await batchRegion(page)).selectedText}`,
      );
      const toPick2 = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.startsWith('选择 '), 6);
      ctx.check('素材库选择模式：Tab 可达下一个素材的“选择 …”切换按钮且有可见焦点指示', toPick2.found && hasRing(toPick2.info), `tabs=${toPick2.tabs}`);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
      const pick2 = await activeInfo(page);
      const picked2Name = pick2.text.replace(/^取消选择\s+/, '');
      const twoSelected = await batchRegion(page);
      ctx.check(
        '素材库选择模式：再选中第二个素材后已选 2 个、“批量编辑/批量删除”可用',
        pick2.tag === 'BUTTON' && pick2.text.startsWith('取消选择 ') && twoSelected.selectedText.includes('已选 2 个') && twoSelected.editEnabled === true && twoSelected.deleteEnabled === true,
        `"${pick2.text.slice(0, 20)}" ${twoSelected.selectedText}`,
      );
      let toBatchDelete = 0;
      for (let i = 0; i < 12; i += 1) {
        const cur = await activeInfo(page);
        if (cur.tag === 'BUTTON' && cur.text === '批量删除') {
          break;
        }
        await page.keyboard.press('Shift+Tab');
        toBatchDelete += 1;
      }
      const batchDeleteBtn = await activeInfo(page);
      ctx.check(
        '素材库选择模式：Shift+Tab 可达“批量删除”按钮且有可见焦点指示',
        batchDeleteBtn.tag === 'BUTTON' && batchDeleteBtn.text === '批量删除' && hasRing(batchDeleteBtn),
        `shiftTabs=${toBatchDelete}`,
      );
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const batchDeleteDialog = await activeInfo(page);
      ctx.check(
        '批量删除确认弹窗：Enter 打开后焦点自动移入弹窗内且有可见焦点指示',
        batchDeleteDialog.inDialog && hasRing(batchDeleteDialog),
        `${batchDeleteDialog.tag} "${batchDeleteDialog.text.slice(0, 20)}"`,
      );
      const toConfirmBatch = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.startsWith('确认删除 2 个'), 8);
      ctx.check(
        '批量删除确认弹窗：Tab 可达“确认删除 2 个”确认按钮且有可见焦点指示（此时尚未删除）',
        toConfirmBatch.found && hasRing(toConfirmBatch.info),
        `tabs=${toConfirmBatch.tabs} "${toConfirmBatch.info.text}"`,
      );
      await page.keyboard.press('Enter');
      const batchDeleteToast = await page
        .getByText('已删除 2 个素材')
        .first()
        .waitFor({ timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
      await page
        .getByRole('dialog')
        .waitFor({ state: 'detached', timeout: 8000 })
        .catch(() => undefined);
      await waitAssetCount(page, assetsBeforeBatch.length - 2);
      await page.waitForTimeout(200);
      const countAfterBatch = await assetCountText(page);
      const assetsAfterBatch = (await api(page, 'GET', `/workspaces/${wsId}/assets?limit=50`)).body.items;
      const removedBatch = assetsBeforeBatch.filter((item) => !assetsAfterBatch.some((next) => next.id === item.id));
      const removedNames = removedBatch.map((item) => item.name).sort();
      const pickedNames = [picked1Name, picked2Name].sort();
      const usageAfterBatch = await usageOf(page, wsId);
      const afterBatchUi = await page.evaluate(() => {
        const region = document.querySelector('[role="region"][aria-label="批量操作"]');
        const button = Array.from(document.querySelectorAll('main button')).find((item) => (item.textContent ?? '').trim() === '批量选择');
        return { region: Boolean(region), hasSelectModeButton: Boolean(button), pressed: button?.getAttribute('aria-pressed') ?? null };
      });
      ctx.check(
        '素材库：在批量删除确认弹窗按 Enter 真实删除所选 2 个素材（提示“已删除 2 个素材”、退出选择模式、列表计数刷新）',
        batchDeleteToast && countAfterBatch === `共找到 ${assetsAfterBatch.length} 个素材` && !afterBatchUi.region && afterBatchUi.hasSelectModeButton && afterBatchUi.pressed === 'false',
        `toast=${batchDeleteToast} 计数="${countAfterBatch}" region=${afterBatchUi.region} 批量选择按钮=${afterBatchUi.hasSelectModeButton} aria-pressed=${afterBatchUi.pressed}`,
      );
      ctx.check(
        '批量删除素材后 API 校验：列表恰好减少 2 个且为所选的 2 个素材，用量 assetCount -2',
        removedBatch.length === 2 &&
          assetsAfterBatch.length === assetsBeforeBatch.length - 2 &&
          JSON.stringify(removedNames) === JSON.stringify(pickedNames) &&
          usageAfterBatch.assetCount === assetsBeforeBatch.length - 2,
        `列表 ${assetsBeforeBatch.length}→${assetsAfterBatch.length} 被删=[${removedNames.join('/')}] 所选=[${pickedNames.join('/')}] 用量 ${assetsBeforeBatch.length}→${usageAfterBatch.assetCount}`,
      );

      // ---------- 4) 注销账户：设置页 → “注销我的账户” → 键入演示密码与“注销账户” → Tab 到“确认注销”按 Enter ----------
      await page.goto(`${ctx.baseUrl}/app/settings`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '设置', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await skipToMain(page);
      const toDanger = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.includes('注销我的账户'), 160);
      ctx.check('设置：Tab 可达“注销我的账户”按钮且有可见焦点指示', toDanger.found && hasRing(toDanger.info), `tabs=${toDanger.tabs}`);
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const dangerDialog = await activeInfo(page);
      ctx.check(
        '确认注销账户弹窗：Enter 打开后焦点自动位于“当前密码”输入框 #delete-password 且有可见焦点指示',
        dangerDialog.inDialog && dangerDialog.tag === 'INPUT' && dangerDialog.id === 'delete-password' && hasRing(dangerDialog),
        `${dangerDialog.tag}#${dangerDialog.id}`,
      );
      await page.keyboard.type(DEMO_PASSWORD);
      await page.waitForTimeout(100);
      const toConfirmText = await tabUntil(page, (a) => a.tag === 'INPUT' && a.id === 'delete-confirm', 4);
      ctx.check(
        '确认注销账户弹窗：Tab 可达“确认文本”输入框 #delete-confirm 且有可见焦点指示',
        toConfirmText.found && hasRing(toConfirmText.info),
        `tabs=${toConfirmText.tabs}`,
      );
      await page.keyboard.type('注销账户');
      await page.waitForTimeout(150);
      const submitEnabled = await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"]');
        const button = dialog && Array.from(dialog.querySelectorAll('button[type="submit"]')).find((item) => (item.textContent ?? '').includes('确认注销'));
        return Boolean(button) && !button.disabled;
      });
      ctx.check('确认注销账户弹窗：键入正确演示密码与“注销账户”后“确认注销”按钮启用（尚未提交）', submitEnabled, `启用=${submitEnabled}`);
      const toSubmit = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '确认注销', 6);
      ctx.check('确认注销账户弹窗：Tab 可达“确认注销”提交按钮且有可见焦点指示', toSubmit.found && hasRing(toSubmit.info), `tabs=${toSubmit.tabs}`);
      const meBeforeDelete = await api(page, 'GET', '/auth/me');
      ctx.check('确认注销账户弹窗：在提交按钮上按 Enter 之前账号仍可用（/auth/me 200）', meBeforeDelete.status === 200, `GET /auth/me → ${meBeforeDelete.status}`);

      await page.keyboard.press('Enter');
      const reachedDeletedLogin = await page
        .waitForURL((url) => url.pathname === '/login' && url.searchParams.get('deleted') === '1', { timeout: 25_000 })
        .then(() => true)
        .catch(() => false);
      const deletedNotice = await page
        .getByText(ACCOUNT_DELETED_NOTICE)
        .first()
        .waitFor({ timeout: 8000 })
        .then(() => true)
        .catch(() => false);
      ctx.check(
        '确认注销账户弹窗：在“确认注销”按 Enter 后真实注销账号并跳转 /login?deleted=1 显示注销提示',
        reachedDeletedLogin && deletedNotice,
        `url=${page.url()} notice=${deletedNotice}`,
      );
      const meAfterDelete = await expectedErrorApi(context, 'GET', '/auth/me');
      const demoLoginAfterDelete = await expectedErrorApi(context, 'POST', '/auth/demo-login');
      const passwordLoginAfterDelete = await expectedErrorApi(context, 'POST', '/auth/login', { email: 'demo@mfaa.local', password: DEMO_PASSWORD });
      ctx.check(
        '注销账户后 API 校验：会话失效（/auth/me 401）、演示一键登录 503（演示账号不存在）、原邮箱密码登录 401',
        meAfterDelete.status === 401 && demoLoginAfterDelete.status === 503 && passwordLoginAfterDelete.status === 401,
        `me=${meAfterDelete.status} demo-login=${demoLoginAfterDelete.status} login=${passwordLoginAfterDelete.status}`,
      );

      // ---------- 5) 复位演示账号数据（恢复被注销的演示账号为默认邮箱/昵称/头像/演示密码，并清空业务数据） ----------
      const resetOk = resetDemoData();
      resetDone = true;
      ctx.check('注销账户后执行 pnpm e2e:reset 成功（恢复已注销的演示账号与默认资料/空数据）', resetOk, `exit=${resetOk ? 0 : '非 0'}`);
      await demoLogin(page, ctx.baseUrl);
      const meRestored = await api(page, 'GET', '/auth/me');
      const restoredWsId = await currentWorkspaceId(page);
      const restoredUsage = await usageOf(page, restoredWsId);
      ctx.check(
        '复位后演示账号可重新登录：昵称/头像/工作空间名称恢复默认，素材与作品清空（0 / 0）',
        meRestored.status === 200 &&
          meRestored.body?.user?.nickname === '演示用户' &&
          meRestored.body?.user?.avatarKey === 'indigo' &&
          meRestored.body?.workspaces?.some((item) => item.id === restoredWsId && item.name === '演示工作空间') &&
          restoredUsage.assetCount === 0 &&
          restoredUsage.workCount === 0 &&
          restoredUsage.creditsAvailable === 200,
        `me=${meRestored.status} 昵称=${meRestored.body?.user?.nickname} 头像=${meRestored.body?.user?.avatarKey} 素材=${restoredUsage.assetCount} 作品=${restoredUsage.workCount} 额度=${restoredUsage.creditsAvailable}`,
      );
    } finally {
      if (!resetDone) {
        console.log('[keyboard-destructive] 异常退出，兜底复位演示账号数据（pnpm e2e:reset）…');
        resetDemoData();
      }
      await context.close();
    }
  },
};
