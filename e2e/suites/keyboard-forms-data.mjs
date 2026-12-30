// 套件：数据态键盘表单提交与恢复（素材编辑改名并改回 / 批量编辑添加并移除标签 / 数据导出下载）
// 依赖 media 套件生成的素材（至少 1 个）：全量运行时排在 generate / media 之后、keyboard-dialogs 之前；
// 单独运行（E2E_SUITES=keyboard-forms-data）前需先让演示账号拥有素材，否则前置检查失败并提示。
// 用键盘（Tab / Enter / Ctrl+A / 输入）实际提交并验证 API 生效，再把素材名称与标签改回原值；结束时（含异常）通过 API 兜底恢复。
import { readFileSync } from 'node:fs';

import { activeInfo, api, currentWorkspaceId, demoLogin, newPage, usageOf } from '../lib/harness.mjs';

const NEW_TAG = '键盘测试标签';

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

/** 轮询素材列表直到目标素材满足条件（提交后等待接口生效） */
async function waitAsset(page, workspaceId, assetId, predicate, timeoutMs = 8000) {
  const started = Date.now();
  let item = null;
  while (Date.now() - started < timeoutMs) {
    const list = (await api(page, 'GET', `/workspaces/${workspaceId}/assets?limit=50`)).body?.items ?? [];
    item = list.find((asset) => asset.id === assetId) ?? null;
    if (item && predicate(item)) {
      return { ok: true, item };
    }
    await page.waitForTimeout(150);
  }
  return { ok: false, item };
}

/** 读取当前焦点下拉框（select）的选中值 */
function readActiveSelectValue(page) {
  return page.evaluate(() => (document.activeElement instanceof HTMLSelectElement ? document.activeElement.value : null));
}

/** 读取当前焦点下拉框的全部选项文本 */
function readActiveSelectOptions(page) {
  return page.evaluate(() =>
    document.activeElement instanceof HTMLSelectElement
      ? Array.from(document.activeElement.options).map((option) => (option.textContent ?? '').trim())
      : [],
  );
}

/** 素材库列表计数文案（“共找到 N 个素材”） */
function assetCountText(page) {
  return page.evaluate(() => {
    const span = Array.from(document.querySelectorAll('main span')).find((item) => (item.textContent ?? '').includes('共找到'));
    return span ? (span.textContent ?? '').trim() : '';
  });
}

/** 等待素材库列表计数变为预期文本（筛选/提交后列表有加载态） */
async function waitAssetCountText(page, expected, timeoutMs = 6000) {
  await page
    .waitForFunction(
      (want) => {
        const span = Array.from(document.querySelectorAll('main span')).find((item) => (item.textContent ?? '').includes('共找到'));
        return Boolean(span) && (span.textContent ?? '').trim() === want;
      },
      expected,
      { timeout: timeoutMs },
    )
    .catch(() => undefined);
}

/** 整页打开素材库并经跳过导航链接进入主内容（不切视图，焦点在 main） */
async function openAssetsMain(page, baseUrl) {
  await page.goto(`${baseUrl}/app/assets`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: '素材库', level: 1 }).waitFor({ timeout: 15_000 });
  await page.waitForLoadState('networkidle');
  return skipToMain(page);
}

/** 整页打开素材库并经跳过导航链接与键盘切到列表视图（焦点停在“列表视图”按钮上） */
async function openAssetListView(page, baseUrl) {
  await page.goto(`${baseUrl}/app/assets`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: '素材库', level: 1 }).waitFor({ timeout: 15_000 });
  await page.waitForLoadState('networkidle');
  await skipToMain(page);
  const toList = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '列表视图', 20);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^编辑 / }).first().waitFor({ timeout: 10_000 });
  return toList;
}

/** 从列表视图（焦点在“列表视图”按钮）用键盘进入选择模式、选中首个素材并打开批量编辑弹窗 */
async function openBatchEditForFirst(page) {
  await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '批量选择', 6);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.startsWith('选择 '), 8);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  for (let i = 0; i < 4; i += 1) {
    const cur = await activeInfo(page);
    if (cur.tag === 'BUTTON' && cur.text === '批量编辑') {
      break;
    }
    await page.keyboard.press('Shift+Tab');
  }
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').waitFor({ timeout: 8000 });
  await page.waitForTimeout(300);
}

export default {
  name: 'keyboard-forms-data',
  title: '数据态键盘表单提交与恢复',
  async run(ctx) {
    const { context, page } = await newPage(ctx, { label: 'keyboard-forms-data', width: 1440, height: 900 });
    try {
      await demoLogin(page, ctx.baseUrl);
      const wsId = await currentWorkspaceId(page);
      const usage = await usageOf(page, wsId);
      if (usage.assetCount < 1) {
        ctx.check(
          '前置数据：演示账号存在 media 套件生成的素材',
          false,
          `实际素材 ${usage.assetCount}；请先运行 generateMedia（media）套件或完整 pnpm e2e`,
        );
        return;
      }
      ctx.check('前置数据：演示账号存在 media 套件生成的素材', true, `素材 ${usage.assetCount}`);

      // 页面默认按最新在前展示，API 列表同样以最新在前：首个素材即列表第一行
      const assets = (await api(page, 'GET', `/workspaces/${wsId}/assets?limit=50`)).body.items;
      const target = assets[0];
      const original = { name: target.name, category: target.category, tags: [...target.tags] };
      const renamed = `键盘测试-${original.name}`;
      const restoreAsset = async () => {
        try {
          await api(page, 'PATCH', `/assets/${target.id}`, { name: original.name, category: original.category, tags: original.tags });
        } catch {
          // 页面已关闭或恢复失败时忽略；测试数据由 pnpm e2e:reset 兜底清空
        }
      };

      try {
        // ---------- 1) 素材编辑弹窗：键盘改名并保存 → 再改回 ----------
        await openAssetListView(page, ctx.baseUrl);
        const toEdit = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.startsWith('编辑 '), 8);
        ctx.check('素材库列表视图：Tab 可达首个素材的“编辑 …”按钮且有可见焦点指示', toEdit.found && hasRing(toEdit.info), `tabs=${toEdit.tabs}`);
        await page.keyboard.press('Enter');
        await page.getByRole('dialog').waitFor({ timeout: 8000 });
        await page.waitForTimeout(300);
        const editInitial = await activeInfo(page);
        ctx.check(
          '编辑素材弹窗：打开后焦点位于“素材名称”输入框且值为该素材原名（#asset-edit-name）',
          editInitial.tag === 'INPUT' &&
            editInitial.id === 'asset-edit-name' &&
            hasRing(editInitial) &&
            editInitial.value === original.name,
          `value="${editInitial.value.slice(0, 24)}" 原名="${original.name.slice(0, 24)}"`,
        );
        await page.keyboard.press('Control+A');
        await page.keyboard.type(renamed);
        const toSaveEdit = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '保存修改', 15);
        const saveEditEnabled = await page.evaluate(() => (document.activeElement instanceof HTMLButtonElement ? !document.activeElement.disabled : false));
        ctx.check(
          '编辑素材弹窗：键盘输入新名称后 Tab 可达“保存修改”按钮且有可见焦点指示（按钮可用）',
          toSaveEdit.found && hasRing(toSaveEdit.info) && saveEditEnabled,
          `tabs=${toSaveEdit.tabs} 可用=${saveEditEnabled}`,
        );
        await page.keyboard.press('Enter');
        const savedName = await waitAsset(page, wsId, target.id, (a) => a.name === renamed);
        const dialogClosed = await page
          .getByRole('dialog')
          .waitFor({ state: 'detached', timeout: 8000 })
          .then(() => true)
          .catch(() => false);
        ctx.check(
          '编辑素材弹窗：在“保存修改”按 Enter 提交后素材名称更新（API 读到新名称）且弹窗关闭',
          savedName.ok && dialogClosed,
          `名称=${savedName.item?.name?.slice(0, 28)}`,
        );

        // 键盘改回原名称
        await openAssetListView(page, ctx.baseUrl);
        const toRenamedEdit = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === `编辑 ${renamed}`, 8);
        await page.keyboard.press('Enter');
        await page.getByRole('dialog').waitFor({ timeout: 8000 });
        await page.waitForTimeout(300);
        await page.keyboard.press('Control+A');
        await page.keyboard.type(original.name);
        const toSaveEditBack = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '保存修改', 15);
        await page.keyboard.press('Enter');
        const restoredName = await waitAsset(page, wsId, target.id, (a) => a.name === original.name);
        ctx.check(
          '编辑素材弹窗：再次用键盘改回原名称并按 Enter 提交后 API 恢复原名称',
          toRenamedEdit.found && toSaveEditBack.found && restoredName.ok,
          `名称=${restoredName.item?.name?.slice(0, 28)}`,
        );

        // ---------- 2) 批量编辑：键盘添加标签并应用 → 再标记移除标签并应用 ----------
        await openAssetListView(page, ctx.baseUrl);
        await openBatchEditForFirst(page);
        const batchInitial = await activeInfo(page);
        ctx.check(
          '批量编辑弹窗：打开后焦点位于“分类”选择框 #batch-category 且有可见焦点指示',
          batchInitial.tag === 'SELECT' && batchInitial.id === 'batch-category' && hasRing(batchInitial),
          `${batchInitial.tag}#${batchInitial.id}`,
        );
        await page.keyboard.press('Tab');
        const tagFocus = await activeInfo(page);
        await page.keyboard.type(NEW_TAG);
        const toAddBtn = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '添加', 3);
        ctx.check(
          '批量编辑弹窗：Tab 到“添加标签”输入框并键盘输入标签名，再 Tab 到“添加”按钮且有可见焦点指示',
          tagFocus.tag === 'INPUT' && tagFocus.id === 'batch-add-tag' && hasRing(tagFocus) && toAddBtn.found && hasRing(toAddBtn.info),
          `输入框=${tagFocus.tag}#${tagFocus.id}`,
        );
        await page.keyboard.press('Enter');
        await page.waitForTimeout(200);
        const afterAdd = await activeInfo(page);
        const chipAdded = await page.getByRole('button', { name: `取消添加标签 ${NEW_TAG}` }).count();
        ctx.check(
          '批量编辑弹窗：在“添加”按 Enter 后标签加入待应用列表（出现“取消添加标签 …”），焦点回到“添加标签”输入框 #batch-add-tag 而不丢到页面外',
          afterAdd.tag === 'INPUT' && afterAdd.id === 'batch-add-tag' && hasRing(afterAdd) && chipAdded === 1,
          `焦点=${afterAdd.tag}#${afterAdd.id} 待添加标签数=${chipAdded}`,
        );
        const toApply = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '应用到 1 个素材', 8);
        ctx.check('批量编辑弹窗：Tab 可达“应用到 1 个素材”按钮且有可见焦点指示', toApply.found && hasRing(toApply.info), `tabs=${toApply.tabs}`);
        await page.keyboard.press('Enter');
        const tagAdded = await waitAsset(page, wsId, target.id, (a) => a.tags.includes(NEW_TAG));
        ctx.check(
          '批量编辑弹窗：按 Enter 应用后素材已包含新标签（API 读到标签）',
          tagAdded.ok && tagAdded.item?.tags.includes(NEW_TAG),
          `tags=${(tagAdded.item?.tags ?? []).join('/')}`,
        );

        // ---------- 2b) 有标签时的“按标签筛选”键盘切换（只读筛选） ----------
        const assetsWithNewTag = (await api(page, 'GET', `/workspaces/${wsId}/assets?limit=50`)).body.items ?? [];
        const assetsWithTagCount = assetsWithNewTag.filter((asset) => asset.tags.includes(NEW_TAG)).length;
        const totalAssetsNow = assetsWithNewTag.length;
        await openAssetsMain(page, ctx.baseUrl);
        const toTagSelect = await tabUntil(page, (a) => a.tag === 'SELECT' && a.text === '按标签筛选', 14);
        const tagOptions = toTagSelect.found ? await readActiveSelectOptions(page) : [];
        ctx.check(
          `素材库：Tab 可达“按标签筛选”下拉框且有可见焦点指示，添加标签后选项包含 #${NEW_TAG}`,
          toTagSelect.found && hasRing(toTagSelect.info) && tagOptions.includes(`#${NEW_TAG}`),
          `tabs=${toTagSelect.tabs} 选项=${tagOptions.join('/')}`,
        );
        let tagPresses = 0;
        while ((await readActiveSelectValue(page)) !== NEW_TAG && tagPresses < 10) {
          await page.keyboard.press('ArrowDown');
          tagPresses += 1;
        }
        await waitAssetCountText(page, `共找到 ${assetsWithTagCount} 个素材`);
        ctx.check(
          `素材库：在标签下拉框按 ArrowDown 选中 #${NEW_TAG} 后列表只剩含该标签的素材（与 API 数据一致）`,
          (await readActiveSelectValue(page)) === NEW_TAG &&
            assetsWithTagCount > 0 &&
            assetsWithTagCount < totalAssetsNow &&
            (await assetCountText(page)) === `共找到 ${assetsWithTagCount} 个素材`,
          `ArrowDown×${tagPresses} → ${await readActiveSelectValue(page)}，${await assetCountText(page)}，预期 ${assetsWithTagCount}/${totalAssetsNow}`,
        );
        let tagRestore = 0;
        while ((await readActiveSelectValue(page)) !== 'ALL' && tagRestore < 10) {
          await page.keyboard.press('ArrowUp');
          tagRestore += 1;
        }
        await waitAssetCountText(page, `共找到 ${totalAssetsNow} 个素材`);
        ctx.check(
          '素材库：按 ArrowUp 回到“全部标签”并恢复全部素材',
          (await readActiveSelectValue(page)) === 'ALL' && (await assetCountText(page)) === `共找到 ${totalAssetsNow} 个素材`,
          `ArrowUp×${tagRestore} → ${await readActiveSelectValue(page)}，${await assetCountText(page)}`,
        );

        // 通过批量编辑“移除标签”移回
        await openAssetListView(page, ctx.baseUrl);
        await openBatchEditForFirst(page);
        const toRemoveChip = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === `#${NEW_TAG}`, 14);
        const removePressedBefore = await page.evaluate(() => document.activeElement?.getAttribute('aria-pressed'));
        ctx.check(
          `批量编辑弹窗（移除标签）：Tab 可达刚添加的标签按钮 #${NEW_TAG}（aria-pressed=false）且有可见焦点指示`,
          toRemoveChip.found && hasRing(toRemoveChip.info) && removePressedBefore === 'false',
          `tabs=${toRemoveChip.tabs} aria-pressed=${removePressedBefore}`,
        );
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
        const removePressedAfter = await page.evaluate(() => document.activeElement?.getAttribute('aria-pressed'));
        const toApplyRemove = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text === '应用到 1 个素材', 6);
        ctx.check(
          '批量编辑弹窗（移除标签）：在标签按钮按 Enter 标记为移除（aria-pressed=true），Tab 可达“应用到 1 个素材”且有可见焦点指示',
          removePressedAfter === 'true' && toApplyRemove.found && hasRing(toApplyRemove.info),
          `aria-pressed=${removePressedAfter} tabs=${toApplyRemove.tabs}`,
        );
        await page.keyboard.press('Enter');
        const tagRemoved = await waitAsset(
          page,
          wsId,
          target.id,
          (a) => a.tags.length === original.tags.length && original.tags.every((tag) => a.tags.includes(tag)),
        );
        ctx.check(
          '批量编辑弹窗（移除标签）：按 Enter 应用后素材标签恢复原值（API 读到）',
          tagRemoved.ok,
          `tags=${(tagRemoved.item?.tags ?? []).join('/')}`,
        );

        // 移除标签后：标签下拉框不再包含该标签，列表恢复全部素材
        await openAssetsMain(page, ctx.baseUrl);
        const toTagSelectAfter = await tabUntil(page, (a) => a.tag === 'SELECT' && a.text === '按标签筛选', 14);
        const tagOptionsAfter = toTagSelectAfter.found ? await readActiveSelectOptions(page) : [];
        const totalAssetsFinal = ((await api(page, 'GET', `/workspaces/${wsId}/assets?limit=50`)).body.items ?? []).length;
        ctx.check(
          `素材库：移除标签后重新打开素材库，标签下拉框不再包含 #${NEW_TAG} 且选中“全部标签”、列表为全部素材`,
          toTagSelectAfter.found &&
            hasRing(toTagSelectAfter.info) &&
            !tagOptionsAfter.includes(`#${NEW_TAG}`) &&
            (await readActiveSelectValue(page)) === 'ALL' &&
            (await assetCountText(page)) === `共找到 ${totalAssetsFinal} 个素材`,
          `选项=${tagOptionsAfter.join('/')} value=${await readActiveSelectValue(page)} 计数=${await assetCountText(page)}`,
        );

        // ---------- 3) 设置页：仅用键盘导出账户数据（下载 JSON） ----------
        await page.goto(`${ctx.baseUrl}/app/settings`, { waitUntil: 'networkidle' });
        await page.getByRole('heading', { name: '设置', level: 1 }).waitFor({ timeout: 15_000 });
        await page.waitForLoadState('networkidle');
        await skipToMain(page);
        const toExport = await tabUntil(page, (a) => a.tag === 'BUTTON' && a.text.includes('导出 JSON'), 40);
        ctx.check('设置：Tab 可达“导出 JSON”按钮且有可见焦点指示', toExport.found && hasRing(toExport.info), `tabs=${toExport.tabs}`);
        const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), page.keyboard.press('Enter')]);
        const filename = download.suggestedFilename();
        const filePath = await download.path();
        let exportJson = null;
        try {
          exportJson = JSON.parse(readFileSync(filePath, 'utf8'));
        } catch {
          exportJson = null;
        }
        ctx.check(
          '设置：在“导出 JSON”按 Enter 触发下载 mfaa-account-export.json，内容为格式版本 1 的 JSON 且含演示账号邮箱',
          filename === 'mfaa-account-export.json' &&
            Boolean(exportJson) &&
            exportJson.formatVersion === 1 &&
            exportJson.user?.email === 'demo@mfaa.local',
          `文件名=${filename} formatVersion=${exportJson?.formatVersion} email=${exportJson?.user?.email}`,
        );
        const exportText = exportJson ? JSON.stringify(exportJson) : '';
        ctx.check(
          '设置：导出的 JSON 不包含 passwordHash / tokenHash 等敏感字段',
          exportText.length > 0 && !/passwordHash|tokenHash/i.test(exportText),
          `长度=${exportText.length}`,
        );

        // ---------- 4) 最终状态校验 ----------
        const finalList = (await api(page, 'GET', `/workspaces/${wsId}/assets?limit=50`)).body.items;
        const finalTarget = finalList.find((item) => item.id === target.id);
        ctx.check(
          '恢复校验：结束时目标素材的名称、分类与标签与套件开始时一致',
          Boolean(finalTarget) &&
            finalTarget.name === original.name &&
            finalTarget.category === original.category &&
            finalTarget.tags.length === original.tags.length &&
            original.tags.every((tag) => finalTarget.tags.includes(tag)),
          `名称=${finalTarget?.name?.slice(0, 28)} 分类=${finalTarget?.category} 标签=${(finalTarget?.tags ?? []).join('/')}`,
        );
      } finally {
        await restoreAsset();
      }
    } finally {
      await context.close();
    }
  },
};
