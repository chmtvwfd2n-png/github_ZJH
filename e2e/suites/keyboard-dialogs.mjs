// 套件：数据态弹窗与列表筛选的键盘验收（依赖 media 套件生成的素材/作品/任务数据）
// 只读：不创建、不修改、不删除业务数据；默认在全量运行中排在 generateMedia 之后、a11y 之前。
// 覆盖：素材库素材预览弹窗、列表视图切换、素材编辑 / 删除素材确认 / 批量选择模式（选择素材、批量编辑、批量删除确认）弹窗、
// 作品库 → 作品详情预览/重命名/删除确认弹窗的键盘开关与焦点归还（DialogContent 统一归还焦点）、
// 任务中心状态筛选与额度与套餐流水筛选按钮组（role=group + aria-pressed）的键盘切换、任务详情页主内容区 Tab 可达与结果预览弹窗、
// 列表筛选控件（作品库搜索/来源工具/类型/仅看收藏、任务中心来源工具、素材库搜索/类型按钮组）、
// 设置页主内容区 Tab 可达与可见焦点指示、注销账户确认弹窗（只输入不提交）、账户菜单仅用键盘退出登录。
// 单独运行（E2E_SUITES=keyboard-dialogs）前需先让演示账号拥有 media 套件的数据，否则前置检查失败并提示。
import { activeInfo, api, countDialogFocusables, currentWorkspaceId, demoLogin, newPage, usageOf } from '../lib/harness.mjs';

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

/** 焦点陷阱检查结束后若停在原生 <select> 上，先 Tab 到下一个控件（按钮/输入框）再按 Escape */
async function tabOutOfSelect(page) {
  let cur = await activeInfo(page);
  for (let i = 0; i < 4 && cur.tag === 'SELECT'; i += 1) {
    await page.keyboard.press('Tab');
    cur = await activeInfo(page);
  }
  return cur;
}

/** 在弹窗内连续 Tab 次数并统计是否始终留在弹窗内、每站是否有焦点指示 */
async function checkFocusTrap(page) {
  const focusable = await countDialogFocusables(page);
  const stops = [];
  for (let i = 0; i < focusable + 1; i += 1) {
    await page.keyboard.press('Tab');
    stops.push(await activeInfo(page));
  }
  return {
    focusable,
    escaped: stops.filter((item) => !item.inDialog),
    // 原生 <video controls> 的内部控件由浏览器绘制焦点指示（不体现在 outline / box-shadow 上），不计入“无焦点指示”
    noRing: stops.filter((item) => item.inDialog && !hasRing(item) && item.tag !== 'VIDEO'),
  };
}

/** 读取筛选按钮组（role=group + aria-label）中某个按钮的 aria-pressed */
function pressedOf(page, groupLabel, label) {
  return page.evaluate(
    ([groupName, text]) => {
      const group = document.querySelector(`[role="group"][aria-label="${groupName}"]`);
      if (!group) {
        return null;
      }
      const button = Array.from(group.querySelectorAll('button')).find((item) => (item.textContent ?? '').trim() === text);
      return button ? button.getAttribute('aria-pressed') : null;
    },
    [groupLabel, label],
  );
}

/** 等待筛选按钮组达到期望的 aria-pressed 状态（超时不抛错，由后续 check 判定） */
async function waitPressed(page, groupLabel, expected) {
  await page
    .waitForFunction(
      ([groupName, map]) => {
        const group = document.querySelector(`[role="group"][aria-label="${groupName}"]`);
        if (!group) {
          return false;
        }
        return Object.entries(map).every(([text, value]) => {
          const button = Array.from(group.querySelectorAll('button')).find((item) => (item.textContent ?? '').trim() === text);
          return Boolean(button) && button.getAttribute('aria-pressed') === value;
        });
      },
      [groupLabel, expected],
      { timeout: 5000 },
    )
    .catch(() => undefined);
}

/** 额度与套餐页桌面表格中每行“类型”徽标的文本 */
function ledgerTypes(page) {
  return page.evaluate(() => {
    const section = document.querySelector('section[aria-label="额度流水"]');
    if (!section) {
      return [];
    }
    return Array.from(section.querySelectorAll('tbody tr')).map((row) => (row.querySelector('td:nth-child(2)')?.textContent ?? '').trim());
  });
}

export default {
  name: 'keyboard-dialogs',
  title: '数据态弹窗与筛选键盘验收',
  async run(ctx) {
    const { context, page } = await newPage(ctx, { label: 'keyboard-dialogs', width: 1440, height: 900 });
    try {
      await demoLogin(page, ctx.baseUrl);
      const wsId = await currentWorkspaceId(page);
      const usage = await usageOf(page, wsId);
      if (usage.assetCount < 5 || usage.workCount < 3 || usage.jobCount < 3) {
        ctx.check(
          '前置数据：演示账号存在 media 套件生成的素材 / 作品 / 任务',
          false,
          `实际 素材 ${usage.assetCount} / 作品 ${usage.workCount} / 任务 ${usage.jobCount}；请先运行 generateMedia（media）套件或完整 pnpm e2e`,
        );
        return;
      }
      ctx.check('前置数据：演示账号存在 media 套件生成的素材 / 作品 / 任务', true, `素材 ${usage.assetCount} / 作品 ${usage.workCount} / 任务 ${usage.jobCount}`);

      // ---------- 1) 素材库：素材卡片 → 素材预览弹窗 → Esc 关闭 → 焦点归还素材卡片 ----------
      await page.goto(`${ctx.baseUrl}/app/assets`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '素材库', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      const skipAssets = await skipToMain(page);
      ctx.check(
        '素材库：跳过导航链接直达主内容区',
        skipAssets.skip.text.includes('跳到主要内容') && skipAssets.landed.tag === 'MAIN' && skipAssets.landed.id === 'main-content',
        `landed=${skipAssets.landed.tag}#${skipAssets.landed.id}`,
      );
      const toAssetCard = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.startsWith('预览'), 60);
      ctx.check(
        '素材库：Tab 可达首个素材卡片（“预览：…”）且有可见焦点指示',
        toAssetCard.found && hasRing(toAssetCard.info),
        `tabs=${toAssetCard.tabs} "${toAssetCard.info.text.slice(0, 22)}"`,
      );
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const assetDialog = await activeInfo(page);
      ctx.check(
        '素材预览弹窗：Enter 打开后焦点自动移入弹窗内且有可见焦点指示',
        assetDialog.inDialog && hasRing(assetDialog),
        `${assetDialog.tag} "${assetDialog.text.slice(0, 20)}"`,
      );
      const assetTrap = await checkFocusTrap(page);
      ctx.check(
        '素材预览弹窗：连续 Tab 焦点始终留在弹窗内（焦点陷阱），每站均有可见焦点指示',
        assetTrap.escaped.length === 0 && assetTrap.noRing.length === 0,
        `可聚焦元素 ${assetTrap.focusable} 个；逃逸 ${assetTrap.escaped.length} 次，无焦点指示 ${assetTrap.noRing.length} 次`,
      );
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterAssetDialog = await activeInfo(page);
      ctx.check(
        '素材预览弹窗：Escape 关闭后焦点归还到该素材卡片且有可见焦点指示',
        afterAssetDialog.tag === 'BUTTON' && afterAssetDialog.text.startsWith('预览') && hasRing(afterAssetDialog),
        `${afterAssetDialog.tag} "${afterAssetDialog.text.slice(0, 22)}"`,
      );

      // ---------- 1b) 素材库列表视图：编辑素材 / 删除素材确认 / 批量编辑 / 批量删除确认弹窗（只取消，不保存/不删除） ----------
      // 整页重载让跳过导航链接再次可用（同一页面 hash 已是 #main-content 时 Enter 不会移动焦点）
      await page.goto(`${ctx.baseUrl}/app/assets`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '素材库', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await skipToMain(page);
      const toListView = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '列表视图', 20);
      ctx.check('素材库：Tab 可达“列表视图”切换按钮且有可见焦点指示', toListView.found && hasRing(toListView.info), `tabs=${toListView.tabs}`);
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: /^编辑 / }).first().waitFor({ timeout: 10_000 });
      const listPressed = await page.evaluate(() => document.querySelector('main button[aria-label="列表视图"]')?.getAttribute('aria-pressed'));
      ctx.check(
        '素材库：在“列表视图”按 Enter 切换为列表视图（aria-pressed=true，行内出现 编辑/下载/删除 操作）',
        listPressed === 'true',
        `aria-pressed=${listPressed}`,
      );
      const toEdit = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.startsWith('编辑 '), 8);
      ctx.check('素材库：Tab 可达首个素材的“编辑 …”按钮且有可见焦点指示', toEdit.found && hasRing(toEdit.info), `tabs=${toEdit.tabs}`);
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const editDialog = await activeInfo(page);
      ctx.check(
        '编辑素材弹窗：Enter 打开后焦点自动位于“素材名称”输入框 #asset-edit-name 且有可见焦点指示',
        editDialog.inDialog && editDialog.tag === 'INPUT' && editDialog.id === 'asset-edit-name' && hasRing(editDialog),
        `${editDialog.tag}#${editDialog.id}`,
      );
      const editTrap = await checkFocusTrap(page);
      ctx.check(
        '编辑素材弹窗：连续 Tab 焦点始终留在弹窗内（焦点陷阱），每站均有可见焦点指示',
        editTrap.escaped.length === 0 && editTrap.noRing.length === 0,
        `可聚焦元素 ${editTrap.focusable} 个；逃逸 ${editTrap.escaped.length} 次，无焦点指示 ${editTrap.noRing.length} 次`,
      );
      await tabOutOfSelect(page);
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterEdit = await activeInfo(page);
      ctx.check(
        '编辑素材弹窗：Escape 关闭后焦点归还到“编辑 …”按钮（未保存任何修改）',
        afterEdit.tag === 'BUTTON' && afterEdit.text.startsWith('编辑 ') && hasRing(afterEdit),
        `${afterEdit.tag} "${afterEdit.text.slice(0, 20)}"`,
      );

      const toDeleteAsset = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.startsWith('删除 '), 3);
      ctx.check('素材库：Tab 可达首个素材的“删除 …”按钮且有可见焦点指示', toDeleteAsset.found && hasRing(toDeleteAsset.info), `tabs=${toDeleteAsset.tabs}`);
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const deleteAssetDialog = await activeInfo(page);
      ctx.check(
        '删除素材确认弹窗：Enter 打开后焦点自动移入弹窗内且有可见焦点指示',
        deleteAssetDialog.inDialog && hasRing(deleteAssetDialog),
        `${deleteAssetDialog.tag} "${deleteAssetDialog.text.slice(0, 20)}"`,
      );
      const deleteAssetTrap = await checkFocusTrap(page);
      ctx.check(
        '删除素材确认弹窗：连续 Tab 焦点始终留在弹窗内（焦点陷阱），每站均有可见焦点指示',
        deleteAssetTrap.escaped.length === 0 && deleteAssetTrap.noRing.length === 0,
        `可聚焦元素 ${deleteAssetTrap.focusable} 个；逃逸 ${deleteAssetTrap.escaped.length} 次，无焦点指示 ${deleteAssetTrap.noRing.length} 次`,
      );
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterDeleteAsset = await activeInfo(page);
      ctx.check(
        '删除素材确认弹窗：Escape 取消关闭后焦点归还到“删除 …”按钮（未删除任何素材）',
        afterDeleteAsset.tag === 'BUTTON' && afterDeleteAsset.text.startsWith('删除 ') && hasRing(afterDeleteAsset),
        `${afterDeleteAsset.tag} "${afterDeleteAsset.text.slice(0, 20)}"`,
      );

      // 批量选择模式：进入 → 选中 1 个 → 批量编辑弹窗 → 批量删除确认弹窗 → 退出选择
      await page.goto(`${ctx.baseUrl}/app/assets`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '素材库', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await skipToMain(page);
      const batchRegion = () =>
        page.evaluate(() => {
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
      const toSelectMode = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '批量选择', 20);
      ctx.check('素材库：Tab 可达“批量选择”按钮且有可见焦点指示', toSelectMode.found && hasRing(toSelectMode.info), `tabs=${toSelectMode.tabs}`);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      const modeOn = await activeInfo(page);
      const zero = await batchRegion();
      ctx.check(
        '素材库：在“批量选择”按 Enter 进入选择模式（按钮变“退出选择”，出现“批量操作”区域，已选 0 个，“批量编辑/批量删除”禁用）',
        modeOn.tag === 'BUTTON' &&
          modeOn.text === '退出选择' &&
          hasRing(modeOn) &&
          zero.region &&
          zero.selectedText.includes('已选 0 个') &&
          zero.editEnabled === false &&
          zero.deleteEnabled === false,
        `"${modeOn.text}" region=${zero.region} ${zero.selectedText} 批量编辑可用=${zero.editEnabled} 批量删除可用=${zero.deleteEnabled}`,
      );
      const toPick = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.startsWith('选择 '), 8);
      ctx.check('素材库选择模式：Tab 可达首个素材的“选择 …”切换按钮且有可见焦点指示', toPick.found && hasRing(toPick.info), `tabs=${toPick.tabs}`);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      const picked = await activeInfo(page);
      const one = await batchRegion();
      const pickedPressed = await page.evaluate(() => document.activeElement?.getAttribute('aria-pressed'));
      ctx.check(
        '素材库选择模式：在“选择 …”按 Enter 选中该素材（aria-pressed=true，名称变“取消选择 …”，已选 1 个，“批量编辑/批量删除”启用）',
        picked.text.startsWith('取消选择 ') &&
          pickedPressed === 'true' &&
          one.selectedText.includes('已选 1 个') &&
          one.editEnabled === true &&
          one.deleteEnabled === true,
        `"${picked.text.slice(0, 18)}" aria-pressed=${pickedPressed} ${one.selectedText} 批量编辑可用=${one.editEnabled} 批量删除可用=${one.deleteEnabled}`,
      );
      // 批量操作栏在素材列表上方：从“选择 …”按钮 Shift+Tab 反向（批量删除 → 批量编辑）
      let toBatchEdit = 0;
      for (let i = 0; i < 4; i += 1) {
        const cur = await activeInfo(page);
        if (cur.tag === 'BUTTON' && cur.text === '批量编辑') {
          break;
        }
        await page.keyboard.press('Shift+Tab');
        toBatchEdit += 1;
      }
      const batchEditBtn = await activeInfo(page);
      ctx.check(
        '素材库选择模式：Shift+Tab 可达“批量编辑”按钮且有可见焦点指示',
        batchEditBtn.tag === 'BUTTON' && batchEditBtn.text === '批量编辑' && hasRing(batchEditBtn),
        `shiftTabs=${toBatchEdit}`,
      );
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const batchEditDialog = await activeInfo(page);
      ctx.check(
        '批量编辑弹窗：Enter 打开后焦点自动位于“分类”选择框 #batch-category 且有可见焦点指示',
        batchEditDialog.inDialog && batchEditDialog.tag === 'SELECT' && batchEditDialog.id === 'batch-category' && hasRing(batchEditDialog),
        `${batchEditDialog.tag}#${batchEditDialog.id}`,
      );
      const batchEditTrap = await checkFocusTrap(page);
      ctx.check(
        '批量编辑弹窗：连续 Tab 焦点始终留在弹窗内（焦点陷阱），每站均有可见焦点指示',
        batchEditTrap.escaped.length === 0 && batchEditTrap.noRing.length === 0,
        `可聚焦元素 ${batchEditTrap.focusable} 个；逃逸 ${batchEditTrap.escaped.length} 次，无焦点指示 ${batchEditTrap.noRing.length} 次`,
      );
      await tabOutOfSelect(page);
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterBatchEdit = await activeInfo(page);
      ctx.check(
        '批量编辑弹窗：Escape 关闭后焦点归还到“批量编辑”按钮（未应用任何修改）',
        afterBatchEdit.tag === 'BUTTON' && afterBatchEdit.text === '批量编辑' && hasRing(afterBatchEdit),
        `${afterBatchEdit.tag} "${afterBatchEdit.text}"`,
      );
      await page.keyboard.press('Tab');
      const batchDeleteBtn = await activeInfo(page);
      ctx.check('素材库选择模式：Tab 可达“批量删除”按钮且有可见焦点指示', batchDeleteBtn.tag === 'BUTTON' && batchDeleteBtn.text === '批量删除' && hasRing(batchDeleteBtn), `"${batchDeleteBtn.text}"`);
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const batchDeleteDialog = await activeInfo(page);
      ctx.check(
        '批量删除确认弹窗：Enter 打开后焦点自动移入弹窗内且有可见焦点指示',
        batchDeleteDialog.inDialog && hasRing(batchDeleteDialog),
        `${batchDeleteDialog.tag} "${batchDeleteDialog.text.slice(0, 20)}"`,
      );
      const batchDeleteTrap = await checkFocusTrap(page);
      ctx.check(
        '批量删除确认弹窗：连续 Tab 焦点始终留在弹窗内（焦点陷阱），每站均有可见焦点指示',
        batchDeleteTrap.escaped.length === 0 && batchDeleteTrap.noRing.length === 0,
        `可聚焦元素 ${batchDeleteTrap.focusable} 个；逃逸 ${batchDeleteTrap.escaped.length} 次，无焦点指示 ${batchDeleteTrap.noRing.length} 次`,
      );
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterBatchDelete = await activeInfo(page);
      ctx.check(
        '批量删除确认弹窗：Escape 取消关闭后焦点归还到“批量删除”按钮（未删除任何素材）',
        afterBatchDelete.tag === 'BUTTON' && afterBatchDelete.text === '批量删除' && hasRing(afterBatchDelete),
        `${afterBatchDelete.tag} "${afterBatchDelete.text}"`,
      );
      for (let i = 0; i < 5; i += 1) {
        const cur = await activeInfo(page);
        if (cur.tag === 'BUTTON' && cur.text === '退出选择') {
          break;
        }
        await page.keyboard.press('Shift+Tab');
      }
      const toExitSelect = await activeInfo(page);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(250);
      const exitSelect = await activeInfo(page);
      const afterExit = await batchRegion();
      ctx.check(
        '素材库选择模式：Shift+Tab 回到“退出选择”按 Enter 退出选择模式（按钮恢复“批量选择”，“批量操作”区域消失）',
        toExitSelect.text === '退出选择' && exitSelect.tag === 'BUTTON' && exitSelect.text === '批量选择' && exitSelect.indicator && !afterExit.region,
        `"${toExitSelect.text}" → "${exitSelect.text}" region=${afterExit.region}`,
      );

      // ---------- 2) 作品库 → 作品详情：预览弹窗 / 重命名弹窗 ----------
      await page.goto(`${ctx.baseUrl}/app/works`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '作品库', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await skipToMain(page);
      const toWorkLink = await tabUntil(page, (a) => a.tag === 'A' && a.text.includes('图生视频：'), 40);
      ctx.check(
        '作品库：Tab 可达“图生视频”作品卡片链接且有可见焦点指示',
        toWorkLink.found && hasRing(toWorkLink.info),
        `tabs=${toWorkLink.tabs} "${toWorkLink.info.text.slice(0, 24)}"`,
      );
      await page.keyboard.press('Enter');
      await page.waitForURL('**/app/works/**', { timeout: 15_000 });
      await page.getByRole('button', { name: '重命名' }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      const workUrl = page.url();
      // 客户端路由跳转后，浏览器顺序聚焦起点仍停留在原链接位置（下一个 Tab 会落在面包屑而非页面顶部跳转链接）；
      // 重新整页加载让顺序聚焦起点回到文档顶部，再验证跳转链接与弹窗。
      await page.goto(workUrl, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '重命名' }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');

      await skipToMain(page);
      const toPreview = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.includes('预览作品素材 1'), 20);
      ctx.check(
        '作品详情：Tab 可达“预览作品素材 1”按钮且有可见焦点指示',
        toPreview.found && hasRing(toPreview.info),
        `tabs=${toPreview.tabs}`,
      );
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const workPreviewDialog = await activeInfo(page);
      ctx.check(
        '作品详情预览弹窗：Enter 打开后焦点自动移入弹窗内且有可见焦点指示',
        workPreviewDialog.inDialog && hasRing(workPreviewDialog),
        `${workPreviewDialog.tag} "${workPreviewDialog.text.slice(0, 20)}"`,
      );
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterWorkPreview = await activeInfo(page);
      ctx.check(
        '作品详情预览弹窗：Escape 关闭后焦点归还到“预览作品素材 1”按钮',
        afterWorkPreview.tag === 'BUTTON' && afterWorkPreview.text.includes('预览作品素材 1') && hasRing(afterWorkPreview),
        `${afterWorkPreview.tag} "${afterWorkPreview.text.slice(0, 20)}"`,
      );

      // 重命名弹窗：重新进入详情页，经跳转链接进入主内容后 Tab 到“重命名”
      await page.goto(workUrl, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '重命名' }).waitFor({ timeout: 15_000 });
      await skipToMain(page);
      const toRename = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '重命名', 20);
      ctx.check(
        '作品详情：Tab 可达“重命名”按钮且有可见焦点指示',
        toRename.found && hasRing(toRename.info),
        `tabs=${toRename.tabs}`,
      );
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const renameDialog = await activeInfo(page);
      ctx.check(
        '重命名弹窗：Enter 打开后焦点自动位于“作品名称”输入框 #work-rename-title',
        renameDialog.inDialog && renameDialog.tag === 'INPUT' && renameDialog.id === 'work-rename-title' && hasRing(renameDialog),
        `${renameDialog.tag}#${renameDialog.id}`,
      );
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterRename = await activeInfo(page);
      ctx.check(
        '重命名弹窗：Escape 关闭后焦点归还到“重命名”按钮（未保存任何修改）',
        afterRename.tag === 'BUTTON' && afterRename.text === '重命名' && hasRing(afterRename),
        `${afterRename.tag} "${afterRename.text}"`,
      );

      // 删除作品确认弹窗：只验证打开与 Escape 取消，不按下“删除作品”
      const toDelete = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '删除', 6);
      ctx.check('作品详情：Tab 可达“删除”按钮且有可见焦点指示', toDelete.found && hasRing(toDelete.info), `tabs=${toDelete.tabs}`);
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const deleteDialog = await activeInfo(page);
      ctx.check(
        '删除作品弹窗：Enter 打开后焦点自动移入弹窗内且有可见焦点指示',
        deleteDialog.inDialog && hasRing(deleteDialog),
        `${deleteDialog.tag} "${deleteDialog.text.slice(0, 20)}"`,
      );
      const deleteTrap = await checkFocusTrap(page);
      ctx.check(
        '删除作品弹窗：连续 Tab 焦点始终留在弹窗内（焦点陷阱），每站均有可见焦点指示',
        deleteTrap.escaped.length === 0 && deleteTrap.noRing.length === 0,
        `可聚焦元素 ${deleteTrap.focusable} 个；逃逸 ${deleteTrap.escaped.length} 次，无焦点指示 ${deleteTrap.noRing.length} 次`,
      );
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterDeleteDialog = await activeInfo(page);
      ctx.check(
        '删除作品弹窗：Escape 取消关闭后焦点归还到“删除”按钮（未删除任何作品）',
        afterDeleteDialog.tag === 'BUTTON' && afterDeleteDialog.text === '删除' && hasRing(afterDeleteDialog),
        `${afterDeleteDialog.tag} "${afterDeleteDialog.text}"`,
      );

      // ---------- 3) 任务中心：状态筛选按钮组（role=group + aria-pressed）键盘切换 ----------
      await page.goto(`${ctx.baseUrl}/app/jobs`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '任务中心', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      const skipJobs = await skipToMain(page);
      ctx.check(
        '任务中心：跳过导航链接直达主内容区',
        skipJobs.skip.text.includes('跳到主要内容') && skipJobs.landed.tag === 'MAIN' && skipJobs.landed.id === 'main-content',
      );
      const JOB_GROUP = '按任务状态筛选';
      const toAll = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '全部', 20);
      ctx.check(
        '任务中心：Tab 可达状态筛选按钮组（role=group“按任务状态筛选”），“全部”默认 aria-pressed=true 且有焦点指示',
        toAll.found && hasRing(toAll.info) && (await pressedOf(page, JOB_GROUP, '全部')) === 'true',
        `tabs=${toAll.tabs} aria-pressed=${await pressedOf(page, JOB_GROUP, '全部')}`,
      );
      const toSucceeded = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '已完成', 5);
      ctx.check('任务中心：Tab 可达“已完成”筛选按钮', toSucceeded.found && hasRing(toSucceeded.info), `tabs=${toSucceeded.tabs}`);
      await page.keyboard.press('Enter');
      await waitPressed(page, JOB_GROUP, { 已完成: 'true', 全部: 'false' });
      ctx.check(
        '任务中心：在“已完成”按 Enter 切换筛选，aria-pressed 更新为 已完成=true / 全部=false',
        (await pressedOf(page, JOB_GROUP, '已完成')) === 'true' && (await pressedOf(page, JOB_GROUP, '全部')) === 'false',
        `已完成=${await pressedOf(page, JOB_GROUP, '已完成')} 全部=${await pressedOf(page, JOB_GROUP, '全部')}`,
      );
      // Shift+Tab 反向回到“全部”并恢复
      for (let i = 0; i < 4; i += 1) {
        const cur = await activeInfo(page);
        if (cur.tag === 'BUTTON' && cur.text === '全部') {
          break;
        }
        await page.keyboard.press('Shift+Tab');
      }
      await page.keyboard.press('Enter');
      await waitPressed(page, JOB_GROUP, { 全部: 'true', 已完成: 'false' });
      ctx.check(
        '任务中心：Shift+Tab 回到“全部”并按 Enter 恢复筛选',
        (await pressedOf(page, JOB_GROUP, '全部')) === 'true',
        `全部=${await pressedOf(page, JOB_GROUP, '全部')}`,
      );

      // ---------- 3b) 任务详情页与结果预览弹窗（只读：只 Tab 可达与打开预览，不按保存/复制/重新生成） ----------
      // 同一页面里 hash 已是 #main-content 时再次激活跳过导航链接不会移动焦点；整页重载任务中心后重新从顶部 Tab
      await page.goto(`${ctx.baseUrl}/app/jobs`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '任务中心', level: 1 }).waitFor({ timeout: 15_000 });
      await page.getByRole('link', { name: '查看详情' }).first().waitFor({ state: 'visible', timeout: 10_000 });
      await page.waitForLoadState('networkidle');
      await skipToMain(page);
      const toDetailLink = await tabUntil(page, (a) => a.tag === 'A' && a.text.includes('查看详情'), 40);
      ctx.check('任务中心：Tab 可达任务“查看详情”链接且有可见焦点指示', toDetailLink.found && hasRing(toDetailLink.info), `tabs=${toDetailLink.tabs}`);
      await page.keyboard.press('Enter');
      await page.waitForURL('**/app/jobs/**', { timeout: 15_000 });
      await page.getByRole('heading', { name: '任务详情', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      const jobUrl = page.url();
      // 客户端路由跳转后整页重载，使顺序聚焦起点回到文档顶部
      await page.goto(jobUrl, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '任务详情', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      const skipJob = await skipToMain(page);
      ctx.check(
        '任务详情：跳过导航链接直达主内容区',
        skipJob.skip.text.includes('跳到主要内容') && skipJob.landed.tag === 'MAIN' && skipJob.landed.id === 'main-content',
        `landed=${skipJob.landed.tag}#${skipJob.landed.id}`,
      );
      const jobStops = [];
      for (let i = 0; i < 40; i += 1) {
        await page.keyboard.press('Tab');
        const info = await activeInfo(page);
        if (!info.inMain) {
          break;
        }
        jobStops.push(info);
      }
      const jobNoRing = jobStops.filter((item) => !hasRing(item));
      const hasJobStop = (predicate) => jobStops.some(predicate);
      ctx.check(
        '任务详情：主内容区控件依次 Tab 可达且有可见焦点指示（不进入侧栏）',
        jobStops.length >= 5 && jobNoRing.length === 0,
        `停靠点 ${jobStops.length} 个；离开 main 前已收集全部停靠点；无焦点指示 ${jobNoRing.length} 个`,
      );
      ctx.check(
        '任务详情：停靠点包含 返回“任务中心”链接、结果预览按钮、“下载”、“复制…”与“重新生成”按钮（只校验可达，不按下保存/复制/重新生成）',
        hasJobStop((item) => item.tag === 'A' && item.text.includes('任务中心')) &&
          hasJobStop((item) => item.tag === 'BUTTON' && item.text.startsWith('预览结果 1')) &&
          hasJobStop((item) => item.tag === 'A' && item.text.includes('下载')) &&
          hasJobStop((item) => item.tag === 'BUTTON' && item.text.includes('复制')) &&
          hasJobStop((item) => item.tag === 'BUTTON' && item.text.includes('重新生成')),
        jobStops.map((item) => item.text.slice(0, 8) || item.tag).join(' → ').slice(0, 220),
      );
      await blur(page);
      await skipToMain(page);
      const toJobPreview = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.startsWith('预览结果 1'), 20);
      ctx.check('任务详情：Tab 可达结果预览按钮且有可见焦点指示', toJobPreview.found && hasRing(toJobPreview.info), `tabs=${toJobPreview.tabs}`);
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const jobPreviewDialog = await activeInfo(page);
      ctx.check(
        '结果预览弹窗：Enter 打开后焦点自动移入弹窗内且有可见焦点指示',
        jobPreviewDialog.inDialog && hasRing(jobPreviewDialog),
        `${jobPreviewDialog.tag} "${jobPreviewDialog.text.slice(0, 20)}"`,
      );
      const jobPreviewTrap = await checkFocusTrap(page);
      ctx.check(
        '结果预览弹窗：连续 Tab 焦点始终留在弹窗内（焦点陷阱），每站均有可见焦点指示',
        jobPreviewTrap.escaped.length === 0 && jobPreviewTrap.noRing.length === 0,
        `可聚焦元素 ${jobPreviewTrap.focusable} 个（另有原生 <video controls> 内部控件）；逃逸 ${jobPreviewTrap.escaped.length} 次，无焦点指示 ${jobPreviewTrap.noRing.length} 次`,
      );
      // 浏览器原生 <video controls> 的内部控件会吞掉 Escape（document 捕获阶段也收不到），无法从内部控件直接 Esc 关闭；
      // 继续 Tab 应到达有可见焦点指示的“关闭”按钮，再在该按钮上验证 Escape 关闭与焦点归还
      let exitVideo = await activeInfo(page);
      let toCloseButton = 0;
      while (exitVideo.tag === 'VIDEO' && toCloseButton < 6) {
        await page.keyboard.press('Tab');
        toCloseButton += 1;
        exitVideo = await activeInfo(page);
      }
      ctx.check(
        '结果预览弹窗：Tab 离开视频内部控件后到达“关闭”按钮且有可见焦点指示',
        exitVideo.inDialog && exitVideo.tag === 'BUTTON' && exitVideo.text.includes('关闭') && hasRing(exitVideo),
        `再按 Tab ${toCloseButton} 次到 ${exitVideo.tag} "${exitVideo.text.slice(0, 12)}"`,
      );
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterJobPreview = await activeInfo(page);
      ctx.check(
        '结果预览弹窗：在“关闭”按钮上按 Escape 关闭后焦点归还到结果预览按钮（未保存或重新生成任何任务）',
        afterJobPreview.tag === 'BUTTON' && afterJobPreview.text.startsWith('预览结果 1') && hasRing(afterJobPreview),
        `${afterJobPreview.tag} "${afterJobPreview.text.slice(0, 24)}"`,
      );

      // ---------- 4) 额度与套餐：流水类型筛选按钮组（role=group + aria-pressed）键盘切换 ----------
      await page.goto(`${ctx.baseUrl}/app/plans`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '额度与套餐', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await page.waitForSelector('section[aria-label="额度流水"] tbody tr', { timeout: 10_000 });
      const skipPlans = await skipToMain(page);
      ctx.check(
        '额度与套餐：跳过导航链接直达主内容区',
        skipPlans.skip.text.includes('跳到主要内容') && skipPlans.landed.tag === 'MAIN' && skipPlans.landed.id === 'main-content',
        `landed=${skipPlans.landed.tag}#${skipPlans.landed.id}`,
      );
      const LEDGER_GROUP = '按流水类型筛选';
      const allLedger = await ledgerTypes(page);
      const toLedgerAll = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '全部', 24);
      ctx.check(
        '额度与套餐：Tab 可达流水筛选按钮组（role=group“按流水类型筛选”），“全部”默认 aria-pressed=true 且有焦点指示',
        toLedgerAll.found && hasRing(toLedgerAll.info) && (await pressedOf(page, LEDGER_GROUP, '全部')) === 'true',
        `tabs=${toLedgerAll.tabs} aria-pressed=${await pressedOf(page, LEDGER_GROUP, '全部')}`,
      );
      ctx.check(
        '额度与套餐：“全部”筛选同时展示“赠送”与“消耗”流水',
        allLedger.includes('赠送') && allLedger.includes('消耗'),
        `流水类型=${allLedger.join('/')}`,
      );
      const toConsume = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '消耗', 4);
      ctx.check('额度与套餐：Tab 可达“消耗”筛选按钮且有可见焦点指示', toConsume.found && hasRing(toConsume.info), `tabs=${toConsume.tabs}`);
      await page.keyboard.press('Enter');
      await waitPressed(page, LEDGER_GROUP, { 消耗: 'true', 全部: 'false' });
      // 等待流水列表按新筛选条件重新加载（加载中骨架屏期间没有 tbody 行）
      await page
        .waitForFunction(() => {
          const section = document.querySelector('section[aria-label="额度流水"]');
          const rows = section ? Array.from(section.querySelectorAll('tbody tr')) : [];
          return rows.length > 0 && rows.every((row) => (row.querySelector('td:nth-child(2)')?.textContent ?? '').trim() === '消耗');
        }, null, { timeout: 5000 })
        .catch(() => undefined);
      const consumeLedger = await ledgerTypes(page);
      ctx.check(
        '额度与套餐：在“消耗”按 Enter 切换筛选，aria-pressed 更新为 消耗=true / 全部=false 且流水只剩“消耗”',
        (await pressedOf(page, LEDGER_GROUP, '消耗')) === 'true' &&
          (await pressedOf(page, LEDGER_GROUP, '全部')) === 'false' &&
          consumeLedger.length > 0 &&
          consumeLedger.every((type) => type === '消耗'),
        `消耗=${await pressedOf(page, LEDGER_GROUP, '消耗')} 全部=${await pressedOf(page, LEDGER_GROUP, '全部')} 流水类型=${consumeLedger.join('/')}`,
      );
      for (let i = 0; i < 4; i += 1) {
        const cur = await activeInfo(page);
        if (cur.tag === 'BUTTON' && cur.text === '全部') {
          break;
        }
        await page.keyboard.press('Shift+Tab');
      }
      await page.keyboard.press('Enter');
      await waitPressed(page, LEDGER_GROUP, { 全部: 'true', 消耗: 'false' });
      ctx.check(
        '额度与套餐：Shift+Tab 回到“全部”并按 Enter 恢复筛选',
        (await pressedOf(page, LEDGER_GROUP, '全部')) === 'true',
        `全部=${await pressedOf(page, LEDGER_GROUP, '全部')}`,
      );

      // ---------- 5) 设置页：主内容区 Tab 可达 + 注销账户确认弹窗（只输入不提交） ----------
      await page.goto(`${ctx.baseUrl}/app/settings`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '设置', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      const skipSettings = await skipToMain(page);
      ctx.check(
        '设置：跳过导航链接直达主内容区',
        skipSettings.skip.text.includes('跳到主要内容') && skipSettings.landed.tag === 'MAIN' && skipSettings.landed.id === 'main-content',
        `landed=${skipSettings.landed.tag}#${skipSettings.landed.id}`,
      );
      // 会话列表每个会话一个“下线该设备”按钮（演示账号多次登录后可达数十个），持续 Tab 直到“注销我的账户”
      const settingsStops = [];
      let leftMainEarly = false;
      for (let i = 0; i < 160; i += 1) {
        await page.keyboard.press('Tab');
        const info = await activeInfo(page);
        if (!info.inMain) {
          leftMainEarly = true;
          break;
        }
        settingsStops.push(info);
        if (info.tag === 'BUTTON' && info.text.includes('注销我的账户')) {
          break;
        }
      }
      const settingsNoRing = settingsStops.filter((item) => !hasRing(item));
      const reachedDanger = settingsStops.some((item) => item.tag === 'BUTTON' && item.text.includes('注销我的账户'));
      ctx.check(
        '设置：主内容区控件 Tab 依次可达且有可见焦点指示、不离开 main，最终到达“注销我的账户”',
        !leftMainEarly && reachedDanger && settingsStops.length >= 10 && settingsNoRing.length === 0,
        `停靠点 ${settingsStops.length} 个；提前离开 main=${leftMainEarly}；无焦点指示 ${settingsNoRing.length} 个`,
      );
      ctx.check(
        '设置：主内容区停靠点包含 昵称输入框 #profile-nickname、头像单选组（radio）、工作空间名称输入框 #workspace-rename、会话下线按钮与“注销我的账户”按钮',
        settingsStops.some((item) => item.tag === 'INPUT' && item.id === 'profile-nickname') &&
          settingsStops.filter((item) => item.role === 'radio').length >= 2 &&
          settingsStops.some((item) => item.tag === 'INPUT' && item.id === 'workspace-rename') &&
          settingsStops.some((item) => item.tag === 'BUTTON' && item.text.includes('下线')) &&
          reachedDanger,
        settingsStops.map((item) => item.text.slice(0, 6) || item.id || item.tag).slice(0, 14).join(' → '),
      );
      ctx.check(
        '设置：Tab 可达“注销我的账户”按钮且有可见焦点指示',
        reachedDanger && hasRing(settingsStops[settingsStops.length - 1]),
        `tabs=${settingsStops.length}`,
      );
      // 登录设备列表折叠：默认最多展示 5 个会话；超过 5 个时提供“显示其余 N 个设备（共 M 个）”切换按钮（aria-expanded）
      const sessionsResponse = await api(page, 'GET', '/auth/sessions');
      const totalSessions = Array.isArray(sessionsResponse.body?.items) ? sessionsResponse.body.items.length : 0;
      const countSessionButtons = () =>
        page.evaluate(() => document.querySelectorAll('main #session-list li button').length);
      const toggleStop = settingsStops.find((item) => item.tag === 'BUTTON' && item.text.startsWith('显示其余'));
      const collapsedCount = await countSessionButtons();
      ctx.check(
        '设置：登录设备列表默认最多展示 5 个会话；超过 5 个时提供“显示其余 N 个设备（共 M 个）”按钮且 aria-expanded=false',
        totalSessions <= 5
          ? !toggleStop && collapsedCount === totalSessions
          : Boolean(toggleStop) && toggleStop.expanded === 'false' && collapsedCount === 5,
        `会话总数=${totalSessions} 默认展示=${collapsedCount} 切换按钮="${toggleStop ? toggleStop.text : '无'}"`,
      );
      if (toggleStop) {
        // Shift+Tab 从“注销我的账户”反向经“授权与合规说明 / 用户协议 / 隐私政策 / 导出 JSON”4 个链接/按钮回到会话折叠按钮（共 5 步）
        let sessionToggle = await activeInfo(page);
        for (
          let i = 0;
          i < 8 && !(sessionToggle.tag === 'BUTTON' && (sessionToggle.text.startsWith('显示其余') || sessionToggle.text === '收起设备列表'));
          i += 1
        ) {
          await page.keyboard.press('Shift+Tab');
          sessionToggle = await activeInfo(page);
        }
        const reachedToggle = sessionToggle.tag === 'BUTTON' && sessionToggle.text.startsWith('显示其余') && hasRing(sessionToggle);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
        const expanded = await activeInfo(page);
        const expandedCount = await countSessionButtons();
        ctx.check(
          '设置：在“显示其余 …”按钮按 Enter 展开全部会话（按钮变“收起设备列表”且 aria-expanded=true，会话全部展示，焦点留在按钮上）',
          reachedToggle &&
            expanded.tag === 'BUTTON' &&
            expanded.text === '收起设备列表' &&
            expanded.expanded === 'true' &&
            expanded.indicator &&
            expandedCount === totalSessions,
          `展示 ${expandedCount}/${totalSessions} 个 aria-expanded=${expanded.expanded}`,
        );
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
        const collapsed = await activeInfo(page);
        const collapsedAgain = await countSessionButtons();
        ctx.check(
          '设置：在“收起设备列表”按钮按 Enter 收起（aria-expanded=false，恢复只展示 5 个会话）',
          collapsed.tag === 'BUTTON' && collapsed.text.startsWith('显示其余') && collapsed.expanded === 'false' && collapsedAgain === 5,
          `"${collapsed.text}" 展示 ${collapsedAgain} 个 aria-expanded=${collapsed.expanded}`,
        );
        // 收起后重新 Tab 回“注销我的账户”（经过 导出 JSON / 隐私政策 / 用户协议 / 授权与合规说明 共 5 站）再打开确认注销弹窗
        const backToDanger = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.includes('注销我的账户'), 8);
        ctx.check('设置：收起设备列表后 Tab 可再次到达“注销我的账户”按钮', backToDanger.found && hasRing(backToDanger.info), `tabs=${backToDanger.tabs}`);
      }
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      const dangerDialog = await activeInfo(page);
      ctx.check(
        '确认注销账户弹窗：Enter 打开后焦点自动位于“当前密码”输入框 #delete-password 且有可见焦点指示',
        dangerDialog.inDialog && dangerDialog.tag === 'INPUT' && dangerDialog.id === 'delete-password' && hasRing(dangerDialog),
        `${dangerDialog.tag}#${dangerDialog.id}`,
      );
      // “确认注销”按钮启用需同时满足“当前密码”非空与确认文本正确：初始焦点已在 #delete-password，键入占位密码（不提交）
      await page.keyboard.type('not-a-real-password');
      await page.waitForTimeout(100);
      const dangerTrap = await checkFocusTrap(page);
      ctx.check(
        '确认注销账户弹窗：连续 Tab 焦点始终留在弹窗内（焦点陷阱），每站均有可见焦点指示',
        dangerTrap.escaped.length === 0 && dangerTrap.noRing.length === 0,
        `可聚焦元素 ${dangerTrap.focusable} 个；逃逸 ${dangerTrap.escaped.length} 次，无焦点指示 ${dangerTrap.noRing.length} 次`,
      );
      // 焦点陷阱结束后焦点位于“确认文本”输入框或附近，向前 Tab 至 #delete-confirm（不按 Enter，避免提交）
      let confirmInput = await activeInfo(page);
      for (let i = 0; i < 4 && !(confirmInput.tag === 'INPUT' && confirmInput.id === 'delete-confirm'); i += 1) {
        await page.keyboard.press('Tab');
        confirmInput = await activeInfo(page);
      }
      const onConfirmInput = confirmInput.tag === 'INPUT' && confirmInput.id === 'delete-confirm';
      await page.keyboard.type('注销账户');
      await page.waitForTimeout(150);
      const confirmState = await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"]');
        const button = dialog && Array.from(dialog.querySelectorAll('button[type="submit"]')).find((item) => (item.textContent ?? '').includes('确认注销'));
        return { enabled: Boolean(button) && !button.disabled, value: document.activeElement?.id === 'delete-confirm' ? document.activeElement.value : '' };
      });
      ctx.check(
        '确认注销账户弹窗：Tab 到“确认文本”输入框并键盘输入“注销账户”（当前密码已键入占位值）后“确认注销”按钮启用（未按下提交）',
        onConfirmInput && confirmState.value === '注销账户' && confirmState.enabled,
        `value="${confirmState.value}" 确认按钮启用=${confirmState.enabled}`,
      );
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.waitForTimeout(200);
      const afterDanger = await activeInfo(page);
      ctx.check(
        '确认注销账户弹窗：Escape 关闭后焦点归还到“注销我的账户”按钮（未提交注销）',
        afterDanger.tag === 'BUTTON' && afterDanger.text.includes('注销我的账户') && hasRing(afterDanger),
        `${afterDanger.tag} "${afterDanger.text.slice(0, 20)}"`,
      );

      // ---------- 6) 列表筛选控件的键盘操作（只读筛选，不改数据；预期数量由 API 数据动态计算） ----------
      const worksAll = (await api(page, 'GET', `/workspaces/${wsId}/works?limit=50`)).body.items;
      const jobsAll = (await api(page, 'GET', `/workspaces/${wsId}/jobs`)).body.items;
      const assetsAll = (await api(page, 'GET', `/workspaces/${wsId}/assets?limit=50`)).body.items;
      const readActiveValue = () => page.evaluate(() => (document.activeElement instanceof HTMLSelectElement ? document.activeElement.value : null));
      const countTextOf = () =>
        page.evaluate(() => {
          const span = Array.from(document.querySelectorAll('main span')).find((item) => (item.textContent ?? '').includes('共找到'));
          return span ? (span.textContent ?? '').trim() : '';
        });
      const waitCount = (unit, expected) =>
        page
          .waitForFunction(
            ([label, want]) => {
              const span = Array.from(document.querySelectorAll('main span')).find((item) => (item.textContent ?? '').includes('共找到'));
              return Boolean(span) && (span.textContent ?? '').trim() === `共找到 ${want} 个${label}`;
            },
            [unit, expected],
            { timeout: 6000 },
          )
          .catch(() => undefined);

      // 作品库：搜索框 / 来源工具 / 类型 / 仅看收藏
      await page.goto(`${ctx.baseUrl}/app/works`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '作品库', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await skipToMain(page);
      const toWorkSearch = await tabUntil(page, (a) => a.tag === 'INPUT' && a.text.includes('搜索作品名称'), 6);
      ctx.check('作品库：Tab 可达搜索框“搜索作品名称”且有可见焦点指示', toWorkSearch.found && hasRing(toWorkSearch.info), `tabs=${toWorkSearch.tabs}`);
      await page.keyboard.type('图生视频');
      const expectedWorkSearch = worksAll.filter((item) => item.title.toLowerCase().includes('图生视频')).length;
      await waitCount('作品', expectedWorkSearch);
      const workSearchText = await countTextOf();
      const workSearchCards = await page.evaluate(() => document.querySelectorAll('main a[href^="/app/works/"]').length);
      ctx.check(
        '作品库：在搜索框用键盘输入“图生视频”后列表过滤为匹配的作品（与 API 数据计算结果一致）',
        expectedWorkSearch > 0 &&
          expectedWorkSearch < worksAll.length &&
          workSearchText === `共找到 ${expectedWorkSearch} 个作品` &&
          workSearchCards === expectedWorkSearch,
        `输入后 ${workSearchText}（卡片 ${workSearchCards} 个），预期 ${expectedWorkSearch}/${worksAll.length}`,
      );
      const toWorkClear = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '清空搜索', 3);
      ctx.check('作品库：输入搜索词后 Tab 可达“清空搜索”按钮且有可见焦点指示', toWorkClear.found && hasRing(toWorkClear.info), `tabs=${toWorkClear.tabs}`);
      await page.keyboard.press('Enter');
      await waitCount('作品', worksAll.length);
      ctx.check(
        '作品库：在“清空搜索”按 Enter 清空搜索词并恢复全部作品',
        (await countTextOf()) === `共找到 ${worksAll.length} 个作品`,
        `恢复后 ${await countTextOf()}`,
      );

      const toToolSelect = await tabUntil(page, (a) => a.tag === 'SELECT' && a.text === '按来源工具筛选', 4);
      ctx.check('作品库：Tab 可达“按来源工具筛选”下拉框且有可见焦点指示', toToolSelect.found && hasRing(toToolSelect.info), `tabs=${toToolSelect.tabs}`);
      let toolPresses = 0;
      while ((await readActiveValue()) !== 'image-to-video' && toolPresses < 12) {
        await page.keyboard.press('ArrowDown');
        toolPresses += 1;
      }
      const expectedWorkTool = worksAll.filter((item) => item.sourceToolKey === 'image-to-video').length;
      await waitCount('作品', expectedWorkTool);
      ctx.check(
        '作品库：在来源工具下拉框按 ArrowDown 切到“图生视频”后列表只剩该来源工具的作品（与 API 数据计算结果一致）',
        (await readActiveValue()) === 'image-to-video' &&
          expectedWorkTool > 0 &&
          expectedWorkTool < worksAll.length &&
          (await countTextOf()) === `共找到 ${expectedWorkTool} 个作品`,
        `ArrowDown×${toolPresses} → ${await readActiveValue()}，${await countTextOf()}，预期 ${expectedWorkTool}/${worksAll.length}`,
      );
      let restorePresses = 0;
      while ((await readActiveValue()) !== 'ALL' && restorePresses < 12) {
        await page.keyboard.press('ArrowUp');
        restorePresses += 1;
      }
      await waitCount('作品', worksAll.length);
      ctx.check(
        '作品库：按 ArrowUp 回到“全部来源”并恢复全部作品',
        (await readActiveValue()) === 'ALL' && (await countTextOf()) === `共找到 ${worksAll.length} 个作品`,
        `ArrowUp×${restorePresses} → ${await readActiveValue()}，${await countTextOf()}`,
      );

      await page.keyboard.press('Tab');
      const kindFocus = await activeInfo(page);
      ctx.check(
        '作品库：来源工具下拉框下一站是“按类型筛选”下拉框且有可见焦点指示',
        kindFocus.tag === 'SELECT' && kindFocus.text === '按类型筛选' && hasRing(kindFocus),
        `"${kindFocus.text}"`,
      );
      let kindPresses = 0;
      while ((await readActiveValue()) !== 'VIDEO' && kindPresses < 6) {
        await page.keyboard.press('ArrowDown');
        kindPresses += 1;
      }
      const expectedWorkKind = worksAll.filter((item) => item.kind === 'VIDEO').length;
      await waitCount('作品', expectedWorkKind);
      ctx.check(
        '作品库：在类型下拉框按 ArrowDown 切到“视频”后列表只剩视频作品（与 API 数据计算结果一致）',
        (await readActiveValue()) === 'VIDEO' &&
          expectedWorkKind > 0 &&
          expectedWorkKind < worksAll.length &&
          (await countTextOf()) === `共找到 ${expectedWorkKind} 个作品`,
        `ArrowDown×${kindPresses} → ${await readActiveValue()}，${await countTextOf()}，预期 ${expectedWorkKind}/${worksAll.length}`,
      );
      restorePresses = 0;
      while ((await readActiveValue()) !== 'ALL' && restorePresses < 6) {
        await page.keyboard.press('ArrowUp');
        restorePresses += 1;
      }
      await waitCount('作品', worksAll.length);
      ctx.check(
        '作品库：按 ArrowUp 回到“全部类型”并恢复全部作品',
        (await readActiveValue()) === 'ALL' && (await countTextOf()) === `共找到 ${worksAll.length} 个作品`,
        `ArrowUp×${restorePresses} → ${await readActiveValue()}，${await countTextOf()}`,
      );

      await page.keyboard.press('Tab');
      const favFocus = await activeInfo(page);
      ctx.check(
        '作品库：Tab 可达“仅看收藏”切换按钮且有可见焦点指示',
        favFocus.tag === 'BUTTON' && favFocus.text === '仅看收藏' && hasRing(favFocus),
        `"${favFocus.text}"`,
      );
      await page.keyboard.press('Enter');
      const expectedFav = worksAll.filter((item) => item.isFavorite).length;
      await waitCount('作品', expectedFav);
      const favPressed = await page.evaluate(() => document.activeElement?.getAttribute('aria-pressed'));
      ctx.check(
        '作品库：在“仅看收藏”按 Enter 只显示收藏作品（aria-pressed=true，数量与 API 数据一致）',
        favPressed === 'true' && (await countTextOf()) === `共找到 ${expectedFav} 个作品`,
        `aria-pressed=${favPressed}，${await countTextOf()}，预期 ${expectedFav}`,
      );
      await page.keyboard.press('Enter');
      await waitCount('作品', worksAll.length);
      const favPressedBack = await page.evaluate(() => document.activeElement?.getAttribute('aria-pressed'));
      ctx.check(
        '作品库：再按 Enter 取消“仅看收藏”并恢复全部作品',
        favPressedBack === 'false' && (await countTextOf()) === `共找到 ${worksAll.length} 个作品`,
        `aria-pressed=${favPressedBack}，${await countTextOf()}`,
      );

      // 任务中心：按来源工具筛选下拉框
      await page.goto(`${ctx.baseUrl}/app/jobs`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '任务中心', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await skipToMain(page);
      const toJobSource = await tabUntil(page, (a) => a.tag === 'SELECT' && a.text === '按来源工具筛选', 12);
      ctx.check('任务中心：Tab 可达“按来源工具筛选”下拉框且有可见焦点指示', toJobSource.found && hasRing(toJobSource.info), `tabs=${toJobSource.tabs}`);
      const detailLinkCount = () => page.getByRole('link', { name: '查看详情' }).count();
      const waitJobLinks = (want) =>
        page
          .waitForFunction(
            (n) =>
              Array.from(document.querySelectorAll('main a[href^="/app/jobs/"]')).filter((item) => (item.textContent ?? '').includes('查看详情'))
                .length === n,
            want,
            { timeout: 6000 },
          )
          .catch(() => undefined);
      let jobPresses = 0;
      while ((await readActiveValue()) !== 'image-to-video' && jobPresses < 12) {
        await page.keyboard.press('ArrowDown');
        jobPresses += 1;
      }
      const expectedJobTool = jobsAll.filter((item) => item.toolKey === 'image-to-video').length;
      await waitJobLinks(expectedJobTool);
      ctx.check(
        '任务中心：在来源工具下拉框按 ArrowDown 切到“图生视频”后列表只剩该工具任务（与 API 数据一致）',
        (await readActiveValue()) === 'image-to-video' &&
          expectedJobTool > 0 &&
          expectedJobTool < jobsAll.length &&
          (await detailLinkCount()) === expectedJobTool,
        `ArrowDown×${jobPresses} → ${await readActiveValue()}，查看详情链接 ${await detailLinkCount()} 个，预期 ${expectedJobTool}/${jobsAll.length}`,
      );
      let jobRestore = 0;
      while ((await readActiveValue()) !== 'ALL' && jobRestore < 12) {
        await page.keyboard.press('ArrowUp');
        jobRestore += 1;
      }
      await waitJobLinks(jobsAll.length);
      ctx.check(
        '任务中心：按 ArrowUp 回到“全部工具”并恢复全部任务',
        (await readActiveValue()) === 'ALL' && (await detailLinkCount()) === jobsAll.length,
        `ArrowUp×${jobRestore} → ${await readActiveValue()}，查看详情链接 ${await detailLinkCount()} 个`,
      );

      // 素材库：搜索框与类型筛选按钮组（role=group + aria-pressed）
      await page.goto(`${ctx.baseUrl}/app/assets`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '素材库', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await skipToMain(page);
      const toAssetSearch = await tabUntil(page, (a) => a.tag === 'INPUT' && a.text.includes('搜索素材名称'), 6);
      ctx.check('素材库：Tab 可达搜索框“搜索素材名称”且有可见焦点指示', toAssetSearch.found && hasRing(toAssetSearch.info), `tabs=${toAssetSearch.tabs}`);
      await page.keyboard.type('poster');
      const expectedAssetSearch = assetsAll.filter((item) => item.name.toLowerCase().includes('poster')).length;
      await waitCount('素材', expectedAssetSearch);
      ctx.check(
        '素材库：在搜索框用键盘输入“poster”后列表过滤为匹配的素材（与 API 数据计算结果一致）',
        expectedAssetSearch > 0 &&
          expectedAssetSearch < assetsAll.length &&
          (await countTextOf()) === `共找到 ${expectedAssetSearch} 个素材`,
        `输入后 ${await countTextOf()}，预期 ${expectedAssetSearch}/${assetsAll.length}`,
      );
      const toAssetClear = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '清空搜索', 3);
      ctx.check('素材库：输入搜索词后 Tab 可达“清空搜索”按钮且有可见焦点指示', toAssetClear.found && hasRing(toAssetClear.info), `tabs=${toAssetClear.tabs}`);
      await page.keyboard.press('Enter');
      await waitCount('素材', assetsAll.length);
      ctx.check(
        '素材库：在“清空搜索”按 Enter 清空搜索词并恢复全部素材',
        (await countTextOf()) === `共找到 ${assetsAll.length} 个素材`,
        `恢复后 ${await countTextOf()}`,
      );

      // 类型筛选按钮组：整页重载后从主内容顶部 Tab 到“图片”（需整页重载，hash 已是 #main-content 时跳过链接不再移动焦点）
      await page.goto(`${ctx.baseUrl}/app/assets`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '素材库', level: 1 }).waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await skipToMain(page);
      const toImageTab = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '图片', 12);
      ctx.check(
        '素材库：Tab 可达类型筛选按钮组（role=group“按类型筛选”）的“图片”按钮且有可见焦点指示',
        toImageTab.found && hasRing(toImageTab.info),
        `tabs=${toImageTab.tabs}`,
      );
      await page.keyboard.press('Enter');
      const expectedImage = assetsAll.filter((item) => item.kind === 'IMAGE').length;
      await waitCount('素材', expectedImage);
      const ASSET_GROUP = '按类型筛选';
      ctx.check(
        '素材库：在“图片”按 Enter 后只显示图片素材（aria-pressed 图片=true / 全部=false，数量与 API 数据一致）',
        expectedImage > 0 &&
          expectedImage < assetsAll.length &&
          (await pressedOf(page, ASSET_GROUP, '图片')) === 'true' &&
          (await pressedOf(page, ASSET_GROUP, '全部')) === 'false' &&
          (await countTextOf()) === `共找到 ${expectedImage} 个素材`,
        `图片=${await pressedOf(page, ASSET_GROUP, '图片')} 全部=${await pressedOf(page, ASSET_GROUP, '全部')}，${await countTextOf()}，预期 ${expectedImage}/${assetsAll.length}`,
      );
      await page.keyboard.press('Shift+Tab');
      const toAllTab = await activeInfo(page);
      await page.keyboard.press('Enter');
      await waitCount('素材', assetsAll.length);
      ctx.check(
        '素材库：Shift+Tab 回到“全部”按 Enter 恢复全部素材',
        toAllTab.tag === 'BUTTON' &&
          toAllTab.text === '全部' &&
          (await pressedOf(page, ASSET_GROUP, '全部')) === 'true' &&
          (await countTextOf()) === `共找到 ${assetsAll.length} 个素材`,
        `"${toAllTab.text}" → 全部=${await pressedOf(page, ASSET_GROUP, '全部')}，${await countTextOf()}`,
      );

      // 分类下拉框（按分类筛选）：从“全部”按钮 Tab 4 站到达
      const toCategory = await tabUntil(page, (a) => a.tag === 'SELECT' && a.text === '按分类筛选', 6);
      ctx.check('素材库：Tab 可达“按分类筛选”下拉框且有可见焦点指示', toCategory.found && hasRing(toCategory.info), `tabs=${toCategory.tabs}`);
      let categoryPresses = 0;
      while ((await readActiveValue()) !== 'PRODUCT' && categoryPresses < 10) {
        await page.keyboard.press('ArrowDown');
        categoryPresses += 1;
      }
      const expectedProduct = assetsAll.filter((item) => item.category === 'PRODUCT').length;
      await waitCount('素材', expectedProduct);
      ctx.check(
        '素材库：在分类下拉框按 ArrowDown 切到“商品”后列表只剩该分类素材（与 API 数据计算结果一致）',
        (await readActiveValue()) === 'PRODUCT' &&
          expectedProduct < assetsAll.length &&
          (await countTextOf()) === `共找到 ${expectedProduct} 个素材`,
        `ArrowDown×${categoryPresses} → ${await readActiveValue()}，${await countTextOf()}，预期 ${expectedProduct}/${assetsAll.length}`,
      );
      let categoryRestore = 0;
      while ((await readActiveValue()) !== 'ALL' && categoryRestore < 10) {
        await page.keyboard.press('ArrowUp');
        categoryRestore += 1;
      }
      await waitCount('素材', assetsAll.length);
      ctx.check(
        '素材库：按 ArrowUp 回到“全部分类”并恢复全部素材',
        (await readActiveValue()) === 'ALL' && (await countTextOf()) === `共找到 ${assetsAll.length} 个素材`,
        `ArrowUp×${categoryRestore} → ${await readActiveValue()}，${await countTextOf()}`,
      );

      // 标签下拉框：无标签时仅“全部标签”一项，只确认可达与焦点指示
      await page.keyboard.press('Tab');
      const tagFilterFocus = await activeInfo(page);
      ctx.check(
        '素材库：Tab 可达“按标签筛选”下拉框且有可见焦点指示（无标签时仅“全部标签”一项，值为 ALL）',
        tagFilterFocus.tag === 'SELECT' && tagFilterFocus.text === '按标签筛选' && hasRing(tagFilterFocus) && (await readActiveValue()) === 'ALL',
        `"${tagFilterFocus.text}" value=${await readActiveValue()}`,
      );

      // 排序方式下拉框：按名称排序后首张素材名应与 API sort=name 首条一致，再回到“最新上传”
      await page.keyboard.press('Tab');
      const sortFocus = await activeInfo(page);
      ctx.check('素材库：Tab 可达“排序方式”下拉框且有可见焦点指示', sortFocus.tag === 'SELECT' && sortFocus.text === '排序方式' && hasRing(sortFocus), `"${sortFocus.text}"`);
      const firstNameSorted = (await api(page, 'GET', `/workspaces/${wsId}/assets?limit=50&sort=name`)).body.items[0]?.name ?? '';
      const firstNameNewest = (await api(page, 'GET', `/workspaces/${wsId}/assets?limit=50`)).body.items[0]?.name ?? '';
      const firstCardName = () => page.evaluate(() => document.querySelector('main p[title]')?.getAttribute('title') ?? '');
      const waitFirstCard = (want) =>
        page
          .waitForFunction((expected) => document.querySelector('main p[title]')?.getAttribute('title') === expected, want, { timeout: 6000 })
          .catch(() => undefined);
      let sortPresses = 0;
      while ((await readActiveValue()) !== 'name' && sortPresses < 6) {
        await page.keyboard.press('ArrowDown');
        sortPresses += 1;
      }
      await waitFirstCard(firstNameSorted);
      ctx.check(
        '素材库：在排序下拉框按 ArrowDown 切到“按名称”后首张素材与 API sort=name 首条一致（列表重新排序）',
        (await readActiveValue()) === 'name' && (await firstCardName()) === firstNameSorted,
        `ArrowDown×${sortPresses} → ${await readActiveValue()}，首张="${await firstCardName()}"，预期 "${firstNameSorted}"`,
      );
      let sortRestore = 0;
      while ((await readActiveValue()) !== 'newest' && sortRestore < 6) {
        await page.keyboard.press('ArrowUp');
        sortRestore += 1;
      }
      await waitFirstCard(firstNameNewest);
      ctx.check(
        '素材库：按 ArrowUp 回到“最新上传”后首张素材恢复为最新素材（与 API 默认首条一致）',
        (await readActiveValue()) === 'newest' && (await firstCardName()) === firstNameNewest,
        `ArrowUp×${sortRestore} → ${await readActiveValue()}，首张="${await firstCardName()}"，预期 "${firstNameNewest}"`,
      );

      // ---------- 7) 仅用键盘退出登录 ----------
      await page.goto(`${ctx.baseUrl}/app`, { waitUntil: 'networkidle' });
      await blur(page);
      await page.keyboard.press('Tab');
      const toAccount = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.includes('账户菜单'), 40);
      ctx.check('/app：Tab 可达“账户菜单”按钮', toAccount.found, `tabs=${toAccount.tabs}`);
      await page.keyboard.press('Enter');
      await page.getByRole('menu').waitFor({ timeout: 8000 });
      await page.waitForTimeout(300);
      let logoutItem = null;
      for (let i = 0; i < 5; i += 1) {
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(80);
        const info = await activeInfo(page);
        if (info.role === 'menuitem' && info.text.includes('退出登录')) {
          logoutItem = info;
          break;
        }
      }
      ctx.check(
        '账户菜单：ArrowDown 到“退出登录”菜单项且有可见焦点指示',
        Boolean(logoutItem) && Boolean(logoutItem?.inMenu) && Boolean(logoutItem && hasRing(logoutItem)),
        logoutItem ? `"${logoutItem.text}"` : '未到达退出登录',
      );
      await page.keyboard.press('Enter');
      await page.waitForURL('**/login', { timeout: 20_000 });
      await page.getByRole('button', { name: '演示账号一键登录' }).waitFor({ timeout: 15_000 });
      ctx.check('账户菜单：在“退出登录”按 Enter 仅用键盘退出并回到 /login', new URL(page.url()).pathname === '/login', page.url());
    } finally {
      await context.close();
    }
  },
};
