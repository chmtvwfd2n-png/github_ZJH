// 套件：键盘可用性与焦点管理（仅用键盘完成登录、开关弹窗/菜单、表单填写）
// 只读：不提交任何生成任务、不创建业务数据（登录会新建会话记录，与 responsive 套件相同）；不需要复位演示数据。
// 覆盖：Tab / Shift+Tab 顺序与可见焦点指示、Enter 激活、弹窗焦点陷阱与循环、Escape 关闭、焦点归还触发元素、
// 菜单方向键导航、跳过导航链接（跳到主要内容）、新建工作空间弹窗、侧栏链接键盘跳转、
// 文生图表单（textarea + 原生 select）键盘输入、其余 7 个工具工作台主内容区的 Tab 顺序与焦点指示、
// 帮助中心公共页面（PublicHeader 页头 + 帮助主题锚点 + 底部链接）键盘路径；
// 公共页面（/login、/help、/legal/*）的“跳到主要内容”跳过导航链接（与 AppShell 共用 SkipToMainLink 组件）。
import { activeInfo, countDialogFocusables, newPage } from '../lib/harness.mjs';

/** 键盘焦点指示是否可见 */
function hasRing(info) {
  return info.focusVisible && info.indicator;
}

/** 反复按 Tab 直到当前焦点满足条件（最多 maxTabs 次） */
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

const LOGIN_STOPS = [
  ['跳过导航链接“跳到主要内容”', (a) => a.tag === 'A' && a.text.includes('跳到主要内容')],
  ['品牌链接', (a) => a.tag === 'A' && a.text.includes('AI 创作工坊')],
  ['邮箱输入框', (a) => a.tag === 'INPUT' && a.placeholder === 'name@example.com'],
  ['密码输入框', (a) => a.tag === 'INPUT' && a.placeholder === '请输入密码'],
  ['显示密码按钮', (a) => a.tag === 'BUTTON' && a.text.includes('显示密码')],
  ['登录按钮', (a) => a.tag === 'BUTTON' && a.text === '登录'],
  ['演示账号一键登录按钮', (a) => a.tag === 'BUTTON' && a.text.includes('演示账号一键登录')],
  ['免费注册链接', (a) => a.tag === 'A' && a.text.includes('免费注册')],
  ['用户协议链接', (a) => a.tag === 'A' && a.text.includes('用户协议')],
  ['隐私政策链接', (a) => a.tag === 'A' && a.text.includes('隐私政策')],
];

const APP_STOPS = [
  ['跳过导航链接“跳到主要内容”', (a) => a.tag === 'A' && a.text.includes('跳到主要内容')],
  ['品牌链接', (a) => a.tag === 'A' && a.text.includes('AI 创作工坊')],
  ['工作空间切换按钮', (a) => a.tag === 'BUTTON' && a.text.includes('切换或新建工作空间')],
  ['开始新的创作按钮', (a) => a.tag === 'BUTTON' && a.text.includes('开始新的创作')],
  ['创作中心导航链接', (a) => a.tag === 'A' && a.text === '创作中心'],
];

export default {
  name: 'keyboard',
  title: '键盘可用性与焦点管理',
  async run(ctx) {
    const { context, page } = await newPage(ctx, { label: 'keyboard', width: 1440, height: 900 });
    try {
      // ---------- 1) 登录页：公共页跳过导航链接、Tab 顺序、可见焦点指示、仅用键盘登录 ----------
      await page.goto(`${ctx.baseUrl}/login`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '演示账号一键登录' }).waitFor({ timeout: 15_000 });
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
      await page.keyboard.press('Tab');
      const loginSkip = await activeInfo(page);
      ctx.check(
        '登录页：首次 Tab 聚焦到公共页面的“跳到主要内容”跳过导航链接，聚焦时以可见浮层显示且有焦点指示',
        loginSkip.tag === 'A' &&
          loginSkip.text.includes('跳到主要内容') &&
          loginSkip.focusVisible &&
          loginSkip.indicator &&
          loginSkip.rectWidth >= 40 &&
          loginSkip.rectHeight >= 20,
        `${loginSkip.tag} "${loginSkip.text}" ${loginSkip.rectWidth}×${loginSkip.rectHeight}`,
      );
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      const loginAfterSkip = await activeInfo(page);
      const loginSkipHash = await page.evaluate(() => window.location.hash);
      await page.keyboard.press('Tab');
      const loginAfterSkipTab = await activeInfo(page);
      ctx.check(
        '登录页：Enter 激活跳过导航后焦点进入主内容区 #main-content，下一次 Tab 直接落到表单“邮箱”输入框（跳过左侧品牌区）',
        loginAfterSkip.tag === 'MAIN' &&
          loginAfterSkip.id === 'main-content' &&
          loginSkipHash === '#main-content' &&
          loginAfterSkipTab.tag === 'INPUT' &&
          loginAfterSkipTab.placeholder === 'name@example.com' &&
          loginAfterSkipTab.inMain &&
          hasRing(loginAfterSkipTab),
        `${loginAfterSkip.tag}#${loginAfterSkip.id} hash=${loginSkipHash} 下一次 Tab=${loginAfterSkipTab.tag} "${loginAfterSkipTab.placeholder}" inMain=${loginAfterSkipTab.inMain}`,
      );

      await page.goto(`${ctx.baseUrl}/login`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '演示账号一键登录' }).waitFor({ timeout: 15_000 });
      const loginStops = [];
      for (let i = 0; i < LOGIN_STOPS.length; i += 1) {
        await page.keyboard.press('Tab');
        const info = await activeInfo(page);
        loginStops.push(info);
        const [label, match] = LOGIN_STOPS[i];
        ctx.check(
          `登录页：第 ${i + 1} 个 Tab 停靠点为${label}且有可见焦点指示`,
          match(info) && hasRing(info),
          `${info.tag} "${info.text || info.placeholder}" focusVisible=${info.focusVisible} indicator=${info.indicator}`,
        );
      }
      ctx.check(
        '登录页：连续 10 次 Tab 均停留在页面可聚焦元素上（顺序 跳到主要内容 → 品牌 → 邮箱 → 密码 → 显示密码 → 登录 → 演示登录 → 免费注册 → 用户协议 → 隐私政策）',
        loginStops.every((item) => item.tag !== 'BODY'),
      );

      // 反向 Shift+Tab 3 次：隐私政策 → 用户协议 → 免费注册 → 演示账号一键登录，再按 Enter 登录
      for (let i = 0; i < 3; i += 1) {
        await page.keyboard.press('Shift+Tab');
      }
      const backToDemo = await activeInfo(page);
      ctx.check(
        '登录页：Shift+Tab 反向 3 次回到“演示账号一键登录”按钮',
        backToDemo.tag === 'BUTTON' && backToDemo.text.includes('演示账号一键登录'),
        `${backToDemo.tag} "${backToDemo.text}"`,
      );
      await page.keyboard.press('Enter');
      await page.waitForURL('**/app', { timeout: 25_000 });
      await page.getByText('可用额度').first().waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      ctx.check('登录页：仅用键盘（Tab + Enter）完成演示账号登录并进入 /app', new URL(page.url()).pathname === '/app', page.url());

      // ---------- 2) /app：跳过导航链接、Tab 顺序与焦点指示（不点击鼠标） ----------
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
      await page.goto(`${ctx.baseUrl}/app`, { waitUntil: 'networkidle' });
      await page.keyboard.press('Tab');
      const skipLink = await activeInfo(page);
      ctx.check(
        '/app：首次 Tab 聚焦到“跳到主要内容”跳过导航链接，聚焦时以可见浮层显示且有焦点指示',
        skipLink.tag === 'A' &&
          skipLink.text.includes('跳到主要内容') &&
          skipLink.focusVisible &&
          skipLink.indicator &&
          skipLink.rectWidth >= 40 &&
          skipLink.rectHeight >= 20,
        `${skipLink.tag} "${skipLink.text}" ${skipLink.rectWidth}×${skipLink.rectHeight}`,
      );
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      const afterSkip = await activeInfo(page);
      const hash = await page.evaluate(() => window.location.hash);
      ctx.check(
        '/app：Enter 激活“跳到主要内容”，焦点移动到主内容区 #main-content',
        afterSkip.tag === 'MAIN' && afterSkip.id === 'main-content' && afterSkip.inMain && hash === '#main-content',
        `${afterSkip.tag}#${afterSkip.id} hash=${hash}`,
      );
      await page.keyboard.press('Tab');
      const afterSkipTab = await activeInfo(page);
      ctx.check(
        '/app：跳转后下一次 Tab 直接进入主内容区的可聚焦元素（跳过侧栏全部导航链接）',
        afterSkipTab.inMain && afterSkipTab.tag !== 'BODY' && hasRing(afterSkipTab),
        `${afterSkipTab.tag} "${afterSkipTab.text.slice(0, 16)}"`,
      );

      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
      await page.goto(`${ctx.baseUrl}/app`, { waitUntil: 'networkidle' });
      const appStops = [];
      for (let i = 0; i < 12; i += 1) {
        await page.keyboard.press('Tab');
        appStops.push(await activeInfo(page));
      }
      const appFirstStopsOk = APP_STOPS.every(([label, match], index) => {
        const ok = match(appStops[index]);
        if (!ok) {
          ctx.check(`/app：第 ${index + 1} 个 Tab 停靠点为${label}`, false, `${appStops[index].tag} "${appStops[index].text}"`);
        }
        return ok;
      });
      ctx.check(
        '/app：前 5 个 Tab 停靠点依次为 跳到主要内容 → 品牌链接 → 工作空间切换 → 开始新的创作 → 创作中心，前 12 站均有可见焦点指示',
        appFirstStopsOk && appStops.every(hasRing),
        appStops.map((item) => `"${item.text.slice(0, 12)}"${hasRing(item) ? '' : '(无焦点指示)'}`).join(' → '),
      );

      // ---------- 3) 工具选择弹窗：Enter 打开 → 焦点移入 → 陷阱与循环 → Shift+Tab → Esc 关闭 → 焦点归还 ----------
      await page.goto(`${ctx.baseUrl}/app`, { waitUntil: 'networkidle' });
      const toPicker = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.includes('开始新的创作'), 10);
      ctx.check('/app：Tab 可达“开始新的创作”按钮', toPicker.found, `tabs=${toPicker.tabs}`);
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 10_000 });
      await page.waitForTimeout(300);
      const dialogInitial = await activeInfo(page);
      ctx.check(
        '弹窗：Enter 打开“开始新的创作”，焦点自动移入弹窗内的工具按钮',
        dialogInitial.inDialog && dialogInitial.tag === 'BUTTON' && hasRing(dialogInitial),
        `${dialogInitial.tag} "${dialogInitial.text.slice(0, 16)}"`,
      );
      const focusable = await countDialogFocusables(page);
      const trapStops = [];
      let returnAt = 0;
      const loopTabs = Math.min(focusable + 2, 20);
      for (let i = 1; i <= loopTabs; i += 1) {
        await page.keyboard.press('Tab');
        const info = await activeInfo(page);
        trapStops.push(info);
        if (returnAt === 0 && i > 0 && info.tag === dialogInitial.tag && info.text === dialogInitial.text) {
          returnAt = i;
        }
      }
      ctx.check(
        '弹窗：连续 Tab 焦点始终留在弹窗内（焦点陷阱），每站均有可见焦点指示',
        trapStops.every((item) => item.inDialog && hasRing(item)),
        trapStops.filter((item) => !item.inDialog).map((item) => `逃逸到 "${item.text.slice(0, 16)}"`).join('；'),
      );
      ctx.check(
        '弹窗：Tab 依次经过全部工具按钮与“关闭”按钮后循环回到首个工具按钮',
        returnAt === focusable && trapStops.slice(0, focusable).some((item) => item.text.includes('关闭')),
        `可聚焦元素 ${focusable} 个，第 ${returnAt} 次 Tab 回到起点`,
      );
      // 先正向 Tab 回到首个工具按钮（起点），再 Shift+Tab 反向一步应到“关闭”按钮
      for (let i = 0; i < focusable; i += 1) {
        const cur = await activeInfo(page);
        if (cur.tag === dialogInitial.tag && cur.text === dialogInitial.text) {
          break;
        }
        await page.keyboard.press('Tab');
      }
      await page.keyboard.press('Shift+Tab');
      const reverse = await activeInfo(page);
      ctx.check(
        '弹窗：Shift+Tab 反向移动焦点（首个工具按钮 → 关闭按钮）且仍在弹窗内',
        reverse.inDialog && reverse.tag === 'BUTTON' && reverse.text.includes('关闭') && hasRing(reverse),
        `${reverse.tag} "${reverse.text}"`,
      );
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterDialogClose = await activeInfo(page);
      ctx.check(
        '弹窗：Escape 关闭弹窗，焦点归还到触发按钮“开始新的创作”',
        afterDialogClose.tag === 'BUTTON' && afterDialogClose.text.includes('开始新的创作') && hasRing(afterDialogClose),
        `${afterDialogClose.tag} "${afterDialogClose.text}"`,
      );

      // ---------- 4) 账户菜单：Enter 打开 → 方向键导航 → Esc 关闭 → 焦点归还 ----------
      await page.goto(`${ctx.baseUrl}/app`, { waitUntil: 'networkidle' });
      const toMenu = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.includes('账户菜单'), 60);
      ctx.check('/app：Tab 可达顶部“账户菜单”按钮', toMenu.found, `tabs=${toMenu.tabs}`);
      await page.keyboard.press('Enter');
      await page.getByRole('menu').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const menuInitial = await activeInfo(page);
      ctx.check(
        '账户菜单：Enter 打开后焦点位于首个菜单项“个人设置”',
        menuInitial.role === 'menuitem' && menuInitial.inMenu && menuInitial.text.includes('个人设置') && hasRing(menuInitial),
        `${menuInitial.role} "${menuInitial.text}"`,
      );
      const menuDown = [];
      for (let i = 0; i < 3; i += 1) {
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(80);
        menuDown.push(await activeInfo(page));
      }
      const expectedDown = ['额度与套餐', '帮助中心', '退出登录'];
      ctx.check(
        '账户菜单：ArrowDown 依次移动 个人设置 → 额度与套餐 → 帮助中心 → 退出登录，每项均有可见焦点指示',
        menuDown.every((item, index) => item.role === 'menuitem' && item.inMenu && item.text.includes(expectedDown[index]) && hasRing(item)),
        menuDown.map((item) => `"${item.text}"`).join(' → '),
      );
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(80);
      const menuUp = await activeInfo(page);
      ctx.check(
        '账户菜单：ArrowUp 反向移动（退出登录 → 帮助中心）',
        menuUp.role === 'menuitem' && menuUp.inMenu && menuUp.text.includes('帮助中心'),
        `"${menuUp.text}"`,
      );
      await page.keyboard.press('Escape');
      await page.getByRole('menu').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterMenuClose = await activeInfo(page);
      ctx.check(
        '账户菜单：Escape 关闭后焦点归还到“账户菜单”触发按钮',
        afterMenuClose.tag === 'BUTTON' && afterMenuClose.text.includes('账户菜单') && hasRing(afterMenuClose),
        `${afterMenuClose.tag} "${afterMenuClose.text}"`,
      );

      // ---------- 5) 新建工作空间弹窗：菜单 Enter → 焦点移入 → 陷阱 → Esc 关闭 → 焦点归还 ----------
      await page.goto(`${ctx.baseUrl}/app`, { waitUntil: 'networkidle' });
      const toWorkspace = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.includes('切换或新建工作空间'), 10);
      ctx.check('/app：Tab 可达“切换或新建工作空间”按钮', toWorkspace.found, `tabs=${toWorkspace.tabs}`);
      await page.keyboard.press('Enter');
      await page.getByRole('menu').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const workspaceMenu = await activeInfo(page);
      let toNewWorkspace = null;
      let arrowSteps = 0;
      for (let i = 0; i < 4; i += 1) {
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(80);
        arrowSteps += 1;
        const info = await activeInfo(page);
        if (info.role === 'menuitem' && info.text.includes('新建工作空间')) {
          toNewWorkspace = info;
          break;
        }
      }
      ctx.check(
        '工作空间菜单：Enter 打开后焦点位于菜单内（当前工作空间单选项），ArrowDown 移动到“新建工作空间”且有可见焦点指示',
        workspaceMenu.inMenu &&
          workspaceMenu.role === 'menuitemradio' &&
          Boolean(toNewWorkspace) &&
          Boolean(toNewWorkspace?.inMenu) &&
          Boolean(toNewWorkspace && hasRing(toNewWorkspace)),
        `初始 ${workspaceMenu.role} "${workspaceMenu.text.slice(0, 14)}" → ArrowDown×${arrowSteps}`,
      );
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const newWorkspaceInitial = await activeInfo(page);
      ctx.check(
        '新建工作空间弹窗：Enter 打开，焦点自动位于“工作空间名称”输入框且有可见焦点指示',
        newWorkspaceInitial.inDialog && newWorkspaceInitial.tag === 'INPUT' && newWorkspaceInitial.id === 'workspace-name' && hasRing(newWorkspaceInitial),
        `${newWorkspaceInitial.tag}#${newWorkspaceInitial.id}`,
      );
      const wsFocusable = await countDialogFocusables(page);
      const wsTrapStops = [];
      for (let i = 0; i < wsFocusable + 1; i += 1) {
        await page.keyboard.press('Tab');
        wsTrapStops.push(await activeInfo(page));
      }
      ctx.check(
        '新建工作空间弹窗：连续 Tab 焦点始终留在弹窗内（焦点陷阱），每站均有可见焦点指示',
        wsTrapStops.every((item) => item.inDialog && hasRing(item)),
        `可聚焦元素 ${wsFocusable} 个；${wsTrapStops.filter((item) => !item.inDialog).map((item) => `逃逸到 "${item.text.slice(0, 16)}"`).join('；')}`,
      );
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterNewWorkspace = await activeInfo(page);
      ctx.check(
        '新建工作空间弹窗：Escape 关闭后焦点归还“切换或新建工作空间”触发按钮',
        afterNewWorkspace.tag === 'BUTTON' && afterNewWorkspace.text.includes('切换或新建工作空间') && hasRing(afterNewWorkspace),
        `${afterNewWorkspace.tag} "${afterNewWorkspace.text.slice(0, 20)}"`,
      );

      // ---------- 6) 其余 7 个工具工作台：跳过导航直达主内容，主内容区控件 Tab 顺序与焦点指示 ----------
      const OTHER_TOOL_PAGES = [
        ['/app/image-to-image', '图生图'],
        ['/app/avatar', '数字人'],
        ['/app/text-to-video', '文生视频'],
        ['/app/image-to-video', '图生视频'],
        ['/app/upscale', '高清修复'],
        ['/app/video-to-prompt', '视频反推提示词'],
        ['/app/remix', '混剪'],
      ];
      for (const [route, heading] of OTHER_TOOL_PAGES) {
        await page.goto(`${ctx.baseUrl}${route}`, { waitUntil: 'networkidle' });
        await page.getByRole('heading', { name: heading, level: 1 }).waitFor({ timeout: 15_000 });
        await page.waitForLoadState('networkidle');
        await page.evaluate(() => {
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
        });
        await page.keyboard.press('Tab');
        const skip = await activeInfo(page);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
        const landed = await activeInfo(page);
        const stops = [];
        let leftMain = false;
        for (let i = 0; i < 40; i += 1) {
          await page.keyboard.press('Tab');
          const info = await activeInfo(page);
          if (info.tag === 'BODY' || !info.inMain) {
            leftMain = true;
            break;
          }
          stops.push(info);
        }
        const badStops = stops.filter((item) => !hasRing(item));
        ctx.check(
          `${heading}页（${route}）：跳过导航链接直达主内容，Tab 依次经过 ${stops.length} 个主内容区控件且均有可见焦点指示`,
          skip.text.includes('跳到主要内容') && landed.tag === 'MAIN' && landed.id === 'main-content' && leftMain && stops.length >= 3 && badStops.length === 0,
          `landed=${landed.tag}#${landed.id} stops=${stops.length}${badStops.length > 0 ? ` 无焦点指示：${badStops.map((item) => `${item.tag} "${(item.text || item.id).slice(0, 12)}"`).join('、')}` : ''}`,
        );
      }

      // ---------- 7) 侧栏键盘跳转 + 工具页表单键盘输入 ----------
      await page.goto(`${ctx.baseUrl}/app`, { waitUntil: 'networkidle' });
      const toToolLink = await tabUntil(page, (a) => a.tag === 'A' && a.text === '文生图', 30);
      ctx.check('/app：Tab 可达侧栏“文生图”链接', toToolLink.found, `tabs=${toToolLink.tabs}`);
      await page.keyboard.press('Enter');
      await page.waitForURL('**/app/text-to-image', { timeout: 15_000 });
      await page.getByRole('heading', { name: '文生图', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      ctx.check('侧栏：在“文生图”链接按 Enter 跳转到 /app/text-to-image 并渲染页面标题', new URL(page.url()).pathname === '/app/text-to-image', page.url());

      const toPrompt = await tabUntil(page, (a) => a.tag === 'TEXTAREA', 90);
      ctx.check(
        '文生图页：Tab 可达提示词输入框且有可见焦点指示',
        toPrompt.found && toPrompt.info.id === 'text-to-image-prompt' && hasRing(toPrompt.info),
        `tabs=${toPrompt.tabs} id="${toPrompt.info.id}"`,
      );
      await page.keyboard.type('键盘测试提示词，清新紫色调');
      const typed = await activeInfo(page);
      ctx.check('文生图页：纯键盘输入提示词生效', typed.value === '键盘测试提示词，清新紫色调', `value="${typed.value}"`);

      const toAspect = await tabUntil(page, (a) => a.tag === 'SELECT' && a.id === 'aspect-ratio', 15);
      const defaultAspect = toAspect.info.value;
      ctx.check(
        '文生图页：Tab 可达“画面比例”原生下拉框且有可见焦点指示',
        toAspect.found && hasRing(toAspect.info),
        `tabs=${toAspect.tabs} 默认值=${defaultAspect}`,
      );
      await page.keyboard.press('ArrowDown');
      const afterAspect = await activeInfo(page);
      ctx.check(
        '文生图页：方向键切换下拉框选项（原生 select 键盘可用）',
        afterAspect.value !== defaultAspect && afterAspect.value.length > 0,
        `${defaultAspect} → ${afterAspect.value}`,
      );

      const toSubmit = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.includes('开始生成'), 25);
      ctx.check(
        '文生图页：Tab 可达“开始生成”提交按钮且有可见焦点指示（不实际按下，避免创建任务与扣费）',
        toSubmit.found && hasRing(toSubmit.info),
        `tabs=${toSubmit.tabs}`,
      );

      // ---------- 8) 帮助中心（公共页面：PublicHeader 页头 + 帮助主题锚点 + 底部链接；不经过 AppShell 跳过链接） ----------
      await page.goto(`${ctx.baseUrl}/app`, { waitUntil: 'networkidle' });
      const toHelpLink = await tabUntil(page, (a) => a.tag === 'A' && a.text === '帮助中心', 40);
      ctx.check('/app：Tab 可达侧栏“帮助中心”链接且有可见焦点指示', toHelpLink.found && hasRing(toHelpLink.info), `tabs=${toHelpLink.tabs}`);
      await page.keyboard.press('Enter');
      await page.waitForURL('**/help', { timeout: 15_000 });
      await page.getByRole('heading', { name: '帮助中心', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      ctx.check(
        '帮助中心页：在侧栏“帮助中心”链接按 Enter 跳转到 /help 并渲染标题',
        new URL(page.url()).pathname === '/help',
        page.url(),
      );

      // 公共页跳过导航链接：/help 首次 Tab 出现“跳到主要内容”，Enter 后焦点进入 main 且下一次 Tab 落到首个帮助主题锚点
      await page.goto(`${ctx.baseUrl}/help`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '帮助中心', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
      await page.keyboard.press('Tab');
      const helpSkip = await activeInfo(page);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      const helpAfterSkip = await activeInfo(page);
      const helpSkipHash = await page.evaluate(() => window.location.hash);
      await page.keyboard.press('Tab');
      const helpAfterSkipTab = await activeInfo(page);
      ctx.check(
        '帮助中心页：首次 Tab 聚焦“跳到主要内容”跳过导航链接，Enter 后焦点进入主内容区 #main-content，下一次 Tab 直接落到首个帮助主题锚点“新手教程”',
        helpSkip.tag === 'A' &&
          helpSkip.text.includes('跳到主要内容') &&
          helpSkip.focusVisible &&
          helpSkip.indicator &&
          helpAfterSkip.tag === 'MAIN' &&
          helpAfterSkip.id === 'main-content' &&
          helpSkipHash === '#main-content' &&
          helpAfterSkipTab.tag === 'A' &&
          helpAfterSkipTab.text.includes('新手教程') &&
          helpAfterSkipTab.inMain &&
          hasRing(helpAfterSkipTab),
        `skip="${helpSkip.text}" landed=${helpAfterSkip.tag}#${helpAfterSkip.id} hash=${helpSkipHash} 下一次 Tab="${helpAfterSkipTab.text.slice(0, 12)}"`,
      );

      // 整页重载让顺序聚焦起点回到文档顶部
      await page.goto(`${ctx.baseUrl}/help`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '帮助中心', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
      const helpHeaderStops = [];
      for (let i = 0; i < 4; i += 1) {
        await page.keyboard.press('Tab');
        helpHeaderStops.push(await activeInfo(page));
      }
      ctx.check(
        '帮助中心页：停靠点依次为 跳过导航链接 → 品牌链接 → 登录 → 免费注册，均有可见焦点指示',
        helpHeaderStops[0].tag === 'A' &&
          helpHeaderStops[0].text.includes('跳到主要内容') &&
          hasRing(helpHeaderStops[0]) &&
          helpHeaderStops[1].tag === 'A' &&
          helpHeaderStops[1].text.includes('AI 创作工坊') &&
          hasRing(helpHeaderStops[1]) &&
          helpHeaderStops[2].tag === 'A' &&
          helpHeaderStops[2].text === '登录' &&
          hasRing(helpHeaderStops[2]) &&
          helpHeaderStops[3].tag === 'A' &&
          helpHeaderStops[3].text === '免费注册' &&
          hasRing(helpHeaderStops[3]),
        helpHeaderStops.map((item) => `"${item.text.slice(0, 10)}"`).join(' → '),
      );
      const helpMainStops = [];
      for (let i = 0; i < 20; i += 1) {
        await page.keyboard.press('Tab');
        const info = await activeInfo(page);
        if (!info.inMain) {
          break;
        }
        helpMainStops.push(info);
      }
      const helpBadStops = helpMainStops.filter((item) => !hasRing(item));
      ctx.check(
        '帮助中心页：主内容区停靠点依次为 4 个“帮助主题”锚点链接（新手教程 / 常见问题 / 生成失败怎么办 / 授权与合规说明）与底部 3 个链接（返回工作台 / 隐私政策（占位）/ 用户协议（占位）），均有可见焦点指示',
        helpMainStops.length === 7 &&
          helpBadStops.length === 0 &&
          helpMainStops.slice(0, 4).every((item) => item.tag === 'A') &&
          helpMainStops[0].text.includes('新手教程') &&
          helpMainStops[1].text.includes('常见问题') &&
          helpMainStops[2].text.includes('生成失败怎么办') &&
          helpMainStops[3].text.includes('授权与合规说明') &&
          helpMainStops[4].text === '返回工作台' &&
          helpMainStops[5].text.includes('隐私政策') &&
          helpMainStops[6].text.includes('用户协议'),
        `stops=${helpMainStops.length} 无焦点指示=${helpBadStops.length}：${helpMainStops.map((item) => item.text.slice(0, 6)).join(' → ')}`,
      );

      // “帮助主题”锚点：键盘 Enter 激活后页面 hash 跳到对应小节且目标元素存在
      await page.goto(`${ctx.baseUrl}/help`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '帮助中心', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
      const toAnchor = await tabUntil(page, (a) => a.tag === 'A' && a.text.includes('生成失败怎么办'), 8);
      ctx.check(
        '帮助中心页：Tab 可达“生成失败怎么办”主题锚点链接且有可见焦点指示',
        toAnchor.found && hasRing(toAnchor.info),
        `tabs=${toAnchor.tabs}`,
      );
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      const anchorState = await page.evaluate(() => ({
        hash: window.location.hash,
        target: Boolean(document.getElementById('troubleshooting')),
        scrollY: Math.round(window.scrollY),
      }));
      // 浏览器激活页内锚点后 document.activeElement 变为 BODY，但顺序聚焦起点已移到目标小节之后：
      // 下一次 Tab 直接落到目标小节之后的“返回工作台”链接（而不是回到页头重新 Tab）
      await page.keyboard.press('Tab');
      const afterAnchor = await activeInfo(page);
      ctx.check(
        '帮助中心页：在“生成失败怎么办”锚点链接按 Enter 后 hash 变为 #troubleshooting、目标小节存在并滚动到位，下一次 Tab 直接到目标之后的“返回工作台”链接',
        anchorState.hash === '#troubleshooting' &&
          anchorState.target &&
          anchorState.scrollY > 0 &&
          afterAnchor.tag === 'A' &&
          afterAnchor.text === '返回工作台' &&
          afterAnchor.inMain &&
          hasRing(afterAnchor),
        `hash=${anchorState.hash} target=${anchorState.target} scrollY=${anchorState.scrollY} 下一次 Tab="${afterAnchor.text.slice(0, 12)}"`,
      );

      // 协议页（法定布局）共用同一公共跳过导航链接：/legal/terms 首次 Tab → Enter → 主内容区
      await page.goto(`${ctx.baseUrl}/legal/terms`, { waitUntil: 'networkidle' });
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
      await page.keyboard.press('Tab');
      const legalSkip = await activeInfo(page);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      const legalAfterSkip = await activeInfo(page);
      ctx.check(
        '协议页（/legal/terms）：首次 Tab 聚焦“跳到主要内容”跳过导航链接，Enter 后焦点进入主内容区 #main-content',
        legalSkip.tag === 'A' &&
          legalSkip.text.includes('跳到主要内容') &&
          hasRing(legalSkip) &&
          legalAfterSkip.tag === 'MAIN' &&
          legalAfterSkip.id === 'main-content',
        `skip="${legalSkip.text}" landed=${legalAfterSkip.tag}#${legalAfterSkip.id}`,
      );
    } finally {
      await context.close();
    }
  },
};
