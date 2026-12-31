// 正式 E2E 入口：pnpm e2e
// 前置：已在另一终端启动服务 —— 开发模式 corepack pnpm dev，或生产构建（pnpm build 后启动 API + Worker + next start）。
// 流程：在运行需要干净数据的套件（visual / generate / media）前自动执行 pnpm e2e:reset 复位演示账号数据（仅演示账号所在工作空间；E2E_SKIP_RESET=1 跳过），再运行所选套件。
// 环境变量：BASE_URL（默认 http://localhost:3000）、E2E_SUITES=responsive,security,visual,keyboard,keyboard-forms,motion,generate,media,visual-data,keyboard-forms-data,keyboard-dialogs,a11y,pwa,keyboard-destructive、E2E_HEADED=1、E2E_SKIP_RESET=1、E2E_PWA=1、E2E_UPDATE_BASELINES=1（重录视觉基线）、E2E_VISUAL_FORCE=1、BROWSER_PATH。
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

import { ARTIFACTS_DIR, BASE_URL, REPO_ROOT, createSuiteContext, launchBrowser } from './lib/harness.mjs';
import a11y from './suites/a11y.mjs';
import generate from './suites/generate.mjs';
import keyboard from './suites/keyboard.mjs';
import keyboardDestructive from './suites/keyboard-destructive.mjs';
import keyboardForms from './suites/keyboard-forms.mjs';
import keyboardFormsData from './suites/keyboard-forms-data.mjs';
import keyboardDialogs from './suites/keyboard-dialogs.mjs';
import motion from './suites/motion.mjs';
import generateMedia from './suites/generate-media.mjs';
import pwa from './suites/pwa.mjs';
import responsive from './suites/responsive.mjs';
import security from './suites/security.mjs';
import visual from './suites/visual.mjs';
import visualData from './suites/visual-data.mjs';

// 顺序：visual 在数据套件之前（需要复位后的空态页面）；keyboard 只读；keyboard-forms 会实际提交昵称/工作空间名称并立即恢复原值（不依赖数据）；motion 只读（默认/减弱动画验收，登录一次并复用登录态）；visual-data 只读、依赖 generateMedia 结束时的 media 数据（素材 5 / 作品 3 / 任务 3 / 余额 85）做数据态截图比对，紧随 generateMedia 之后；keyboard-forms-data 依赖 media 素材（素材编辑改名并改回、批量编辑加标签后移除、导出 JSON），与 keyboard-dialogs、a11y 一同置于 generate / media 之后；keyboard-destructive 真实删除作品/素材并注销演示账号，排在最后（pwa 之后），结束时自行执行 pnpm e2e:reset 复位演示账号数据
const ALL_SUITES = [responsive, security, visual, keyboard, keyboardForms, motion, generate, generateMedia, visualData, keyboardFormsData, keyboardDialogs, a11y, pwa, keyboardDestructive];

function parseSelection() {
  const raw = (process.env.E2E_SUITES ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (raw.length === 0) {
    return ALL_SUITES;
  }
  const unknown = raw.filter((name) => !ALL_SUITES.some((suite) => suite.name === name));
  if (unknown.length > 0) {
    console.error(`[e2e] 未知套件：${unknown.join(', ')}（可选：${ALL_SUITES.map((suite) => suite.name).join(', ')}）`);
    process.exit(1);
  }
  return ALL_SUITES.filter((suite) => raw.includes(suite.name));
}

async function probe(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    return response;
  } catch {
    return null;
  }
}

async function main() {
  const suites = parseSelection();

  const resetDemoData = (suiteName) => {
    if (process.env.E2E_SKIP_RESET === '1') {
      console.log(`[e2e] 跳过数据复位（E2E_SKIP_RESET=1，运行 ${suiteName} 前不重置演示账号数据）`);
      return;
    }
    console.log(`[e2e] 运行 ${suiteName} 前复位演示账号数据（pnpm e2e:reset）…`);
    const reset = spawnSync('corepack pnpm run e2e:reset', { cwd: REPO_ROOT, stdio: 'inherit', shell: true });
    if (reset.status !== 0) {
      console.error('[e2e] 演示数据复位失败，已中止');
      process.exit(1);
    }
  };

  const [health, web] = await Promise.all([probe(`${BASE_URL}/api/health`), probe(`${BASE_URL}/login`)]);
  if (!health || health.status !== 200 || !web || web.status !== 200) {
    console.error(`[e2e] 未检测到可用的 Web / API 服务（${BASE_URL}）。请先运行 corepack pnpm dev（或生产构建后启动 API + Worker + next start）再重试。`);
    process.exit(1);
  }
  const csp = web.headers.get('content-security-policy') ?? '';
  const mode = csp.includes("'unsafe-eval'") ? 'dev' : 'prod';
  console.log(`[e2e] 目标 ${BASE_URL}（${mode === 'prod' ? '生产构建' : '开发模式'} CSP）；套件：${suites.map((suite) => suite.name).join(', ')}`);
  mkdirSync(ARTIFACTS_DIR, { recursive: true });

  const browser = await launchBrowser();
  const results = [];
  try {
    for (const suite of suites) {
      const ctx = createSuiteContext({ browser, name: suite.name, mode });
      if (suite.needsCleanState) {
        resetDemoData(suite.name);
      }
      console.log(`\n=== [${suite.name}] ${suite.title} ===`);
      try {
        await suite.run(ctx);
      } catch (error) {
        const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
        ctx.errors.push(`套件异常：${message}`);
        console.error(error);
      }
      results.push({ suite, ctx });
    }
  } finally {
    await browser.close();
  }

  let passed = 0;
  let failed = 0;
  let errors = 0;
  let skipped = 0;
  const failedLines = [];
  for (const { suite, ctx } of results) {
    if (ctx.skipped) {
      skipped += 1;
      console.log(`SKIP [${suite.name}] ${ctx.skipReason ?? ''}`);
      continue;
    }
    const okCount = ctx.checks.filter((item) => item.ok).length;
    const failItems = ctx.checks.filter((item) => !item.ok);
    passed += okCount;
    failed += failItems.length;
    errors += ctx.errors.length;
    console.log(`RESULT [${suite.name}] 检查 ${okCount}/${ctx.checks.length} 通过；控制台/页面错误 ${ctx.errors.length} 条`);
    for (const item of failItems) {
      failedLines.push(`- [${suite.name}] ${item.label}${item.detail ? ` -- ${item.detail}` : ''}`);
    }
    if (ctx.errors.length > 0) {
      console.log(ctx.errors.slice(0, 20).join('\n'));
    }
  }
  if (failedLines.length > 0) {
    console.log(`\n[e2e] 失败项：\n${failedLines.join('\n')}`);
  }
  console.log(`\n[e2e] 完成：通过 ${passed} 项，失败 ${failed} 项，控制台/页面错误 ${errors} 条，跳过套件 ${skipped} 个；截图目录 ${ARTIFACTS_DIR}`);
  process.exit(failed > 0 || errors > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('[e2e] 未捕获异常：', error);
  process.exit(1);
});
