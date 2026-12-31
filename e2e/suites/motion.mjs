// 套件：动画减弱（prefers-reduced-motion: reduce）支持验收
// 只读：登录、打开/关闭工具选择弹窗与账户菜单、在手机视口点击首页“开始创作”滚动按钮；不提交任务、不修改业务数据。
// 不需要复位演示数据。默认模式只登录一次，并把 storageState 复用给减弱模式上下文（避免重复触发 auth 限流）。
// 覆盖：① 默认模式（no-preference）下骨架屏/加载图标/弹窗/菜单/过渡保持原有动画与平滑滚动；
// ② 系统开启“减少动态效果”时，globals.css 全局规则把动画与过渡压缩为 0.01ms（只播放 1 次），
//    弹窗/菜单打开后立即可见（动画已结束、不透明、居中、无起始位移残留），Escape 关闭后焦点仍归还触发元素；
//    首页“开始创作”与创作工作台提交后的 scrollIntoView 由 lib/motion.ts 的 scrollToBlock 改为瞬时滚动（behavior: 'auto'）。
import { activeInfo, demoLogin, gotoAndWaitHeading, newPage } from '../lib/harness.mjs';

/** 解析 CSS transition-duration / animation-duration（可含逗号分隔多值）为最大秒数；兼容 "0.01ms" 与 "1e-05s" */
function toSeconds(value) {
  return Math.max(
    ...value.split(',').map((part) => {
      const text = part.trim();
      const num = Number.parseFloat(text);
      return text.endsWith('ms') ? num / 1000 : num;
    }),
  );
}

function near(actual, expected, epsilon = 0.01) {
  return Math.abs(actual - expected) <= epsilon;
}

/** 读取页面内临时探针元素的动画/过渡计算样式（探针位于视口外，测完移除） */
async function probeStyles(page) {
  return page.evaluate(() => {
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-9999px;top:0;width:10px;height:10px;opacity:0;pointer-events:none';
    host.innerHTML = [
      '<div data-probe="spin" class="animate-spin"></div>',
      '<div data-probe="pulse" class="animate-pulse"></div>',
      '<div data-probe="fade" class="animate-fade-in"></div>',
      '<div data-probe="slide" class="animate-slide-up"></div>',
      '<div data-probe="transform" class="transition-transform duration-300"></div>',
      '<div data-probe="width" class="transition-[width] duration-300"></div>',
    ].join('');
    document.body.appendChild(host);
    const result = {};
    for (const el of host.querySelectorAll('[data-probe]')) {
      const style = getComputedStyle(el);
      result[el.getAttribute('data-probe')] = {
        animationDuration: style.animationDuration,
        animationIterationCount: style.animationIterationCount,
        transitionDuration: style.transitionDuration,
      };
    }
    host.remove();
    return result;
  });
}

/** 读取真实界面元素的计算样式与子树内动画状态 */
async function styleOf(locator) {
  return locator.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      animationDuration: style.animationDuration,
      animationIterationCount: style.animationIterationCount,
      transitionDuration: style.transitionDuration,
      opacity: style.opacity,
      animations: el.getAnimations({ subtree: true }).map((animation) => ({
        playState: animation.playState,
        durationMs: Number(animation.effect?.getComputedTiming().duration ?? 0),
      })),
    };
  });
}

/** 在页面内拦截 Element.prototype.scrollIntoView，记录 behavior 选项 */
async function installScrollSpy(page) {
  await page.evaluate(() => {
    window.__mfaaScrollCalls = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) {
      window.__mfaaScrollCalls.push(options && typeof options === 'object' ? (options.behavior ?? null) : null);
      return original.apply(this, arguments);
    };
  });
}

/** 手机视口（390×844）打开首页并点击“开始创作”，返回 scrollIntoView 记录的 behavior 与目标信息 */
async function clickStartCreatingOnMobile(page, baseUrl) {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoAndWaitHeading(page, baseUrl, '/app', '开始创作');
  const startButton = page.getByRole('button', { name: '开始创作', exact: true });
  await startButton.waitFor({ state: 'visible', timeout: 12_000 });
  await installScrollSpy(page);
  await startButton.click();
  await page.waitForTimeout(150);
  return page.evaluate(() => ({
    behaviors: window.__mfaaScrollCalls.slice(),
    targetExists: Boolean(document.getElementById('ai-tools')),
    scrollY: Math.round(window.scrollY),
  }));
}

export default {
  name: 'motion',
  title: '动画减弱（prefers-reduced-motion）',
  async run(ctx) {
    // ---------- A) 默认模式（no-preference）：确认原有动画与平滑滚动保持不变 ----------
    const desktop = await newPage(ctx, { label: 'motion-default', reducedMotion: 'no-preference' });
    const { context, page } = desktop;
    let storageState;
    try {
      const matchesQuery = await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      ctx.check(
        '默认模式（no-preference）：matchMedia("(prefers-reduced-motion: reduce)") 为 false',
        matchesQuery === false,
        `matches=${matchesQuery}`,
      );

      await demoLogin(page, ctx.baseUrl);
      storageState = await context.storageState();

      const probe = await probeStyles(page);
      ctx.check(
        '默认模式：探针元素保持原有动画/过渡时长（加载 spin 1s 无限循环、骨架屏 pulse 2s 无限循环、遮罩 fade 160ms、弹窗/菜单 slide 200ms、transform 与 width 过渡 300ms）',
        near(toSeconds(probe.spin.animationDuration), 1) &&
          probe.spin.animationIterationCount === 'infinite' &&
          near(toSeconds(probe.pulse.animationDuration), 2) &&
          probe.pulse.animationIterationCount === 'infinite' &&
          near(toSeconds(probe.fade.animationDuration), 0.16) &&
          near(toSeconds(probe.slide.animationDuration), 0.2) &&
          near(toSeconds(probe.transform.transitionDuration), 0.3) &&
          near(toSeconds(probe.width.transitionDuration), 0.3),
        `spin=${probe.spin.animationDuration}/${probe.spin.animationIterationCount} pulse=${probe.pulse.animationDuration}/${probe.pulse.animationIterationCount} fade=${probe.fade.animationDuration} slide=${probe.slide.animationDuration} transform=${probe.transform.transitionDuration} width=${probe.width.transitionDuration}`,
      );

      await page.getByRole('button', { name: '开始新的创作', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ state: 'visible', timeout: 10_000 });
      const overlay = page.locator('[data-state="open"].animate-fade-in').first();
      const contentStyle = await styleOf(dialog);
      const overlayStyle = await styleOf(overlay);
      const closeStyle = await styleOf(dialog.getByRole('button', { name: '关闭' }).first());
      ctx.check(
        '默认模式：工具选择弹窗遮罩仍有 160ms 淡入、内容仍有 200ms 滑入，弹窗内“关闭”按钮仍有 150ms 颜色过渡',
        near(toSeconds(overlayStyle.animationDuration), 0.16) &&
          near(toSeconds(contentStyle.animationDuration), 0.2) &&
          near(toSeconds(closeStyle.transitionDuration), 0.15),
        `overlay=${overlayStyle.animationDuration} content=${contentStyle.animationDuration} close=${closeStyle.transitionDuration}`,
      );
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden', timeout: 10_000 });

      const smooth = await clickStartCreatingOnMobile(page, ctx.baseUrl);
      ctx.check(
        '默认模式：手机视口首页点击“开始创作”后 scrollIntoView 使用 behavior="smooth"（平滑滚动到 #ai-tools）',
        smooth.targetExists && smooth.behaviors.at(-1) === 'smooth',
        `behaviors=${JSON.stringify(smooth.behaviors)} target=${smooth.targetExists} scrollY=${smooth.scrollY}`,
      );
    } finally {
      await context.close();
    }

    // ---------- B) 减弱模式（reduce）：动画与过渡压缩到近零，功能与焦点管理不受影响 ----------
    const reduced = await newPage(ctx, { label: 'motion-reduce', reducedMotion: 'reduce', storageState });
    const { context: reducedContext, page: rpage } = reduced;
    try {
      const reducedMatches = await rpage.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      ctx.check(
        '减弱模式（reducedMotion: "reduce"）：matchMedia("(prefers-reduced-motion: reduce)") 为 true',
        reducedMatches === true,
        `matches=${reducedMatches}`,
      );

      await gotoAndWaitHeading(rpage, ctx.baseUrl, '/app', '欢迎回来');

      const reducedProbe = await probeStyles(rpage);
      const animationProbes = ['spin', 'pulse', 'fade', 'slide'];
      const transitionProbes = ['transform', 'width'];
      ctx.check(
        '减弱模式：探针元素动画时长压缩为 0.01ms（>0 且 ≤1ms）且只播放 1 次（spin/pulse/fade/slide）',
        animationProbes.every(
          (key) =>
            toSeconds(reducedProbe[key].animationDuration) > 0 &&
            toSeconds(reducedProbe[key].animationDuration) <= 0.001 &&
            reducedProbe[key].animationIterationCount === '1',
        ),
        animationProbes
          .map((key) => `${key}=${reducedProbe[key].animationDuration}/${reducedProbe[key].animationIterationCount}`)
          .join(' '),
      );
      ctx.check(
        '减弱模式：探针元素过渡时长压缩为 0.01ms（transition-transform 与 transition-[width] 均 ≤1ms）',
        transitionProbes.every(
          (key) => toSeconds(reducedProbe[key].transitionDuration) > 0 && toSeconds(reducedProbe[key].transitionDuration) <= 0.001,
        ),
        transitionProbes.map((key) => `${key}=${reducedProbe[key].transitionDuration}`).join(' '),
      );

      await rpage.getByRole('button', { name: '开始新的创作', exact: true }).click();
      const dialog = rpage.getByRole('dialog');
      await dialog.waitFor({ state: 'visible', timeout: 10_000 });
      await rpage.waitForTimeout(50);
      const overlay = rpage.locator('[data-state="open"].animate-fade-in').first();
      const contentStyle = await styleOf(dialog);
      const overlayStyle = await styleOf(overlay);
      const closeStyle = await styleOf(dialog.getByRole('button', { name: '关闭' }).first());
      ctx.check(
        '减弱模式：工具选择弹窗遮罩与内容动画压缩为 0.01ms 且只播放 1 次，打开后无仍在运行的动画（getAnimations 为空或全部已结束）、内容不透明（opacity=1），“关闭”按钮过渡也被压缩',
        toSeconds(overlayStyle.animationDuration) > 0 &&
          toSeconds(overlayStyle.animationDuration) <= 0.001 &&
          overlayStyle.animationIterationCount === '1' &&
          toSeconds(contentStyle.animationDuration) > 0 &&
          toSeconds(contentStyle.animationDuration) <= 0.001 &&
          contentStyle.animationIterationCount === '1' &&
          [overlayStyle, contentStyle].every((item) =>
            item.animations.every((animation) => animation.playState !== 'running' && animation.playState !== 'pending'),
          ) &&
          contentStyle.opacity === '1' &&
          toSeconds(closeStyle.transitionDuration) <= 0.001,
        `overlay=${overlayStyle.animationDuration}/${overlayStyle.animationIterationCount} anims=${JSON.stringify(overlayStyle.animations)} content=${contentStyle.animationDuration}/${contentStyle.animationIterationCount} anims=${JSON.stringify(contentStyle.animations)} opacity=${contentStyle.opacity} close=${closeStyle.transitionDuration}`,
      );

      const box = await dialog.boundingBox();
      const viewport = rpage.viewportSize();
      const centered =
        box &&
        viewport &&
        Math.abs(box.x + box.width / 2 - viewport.width / 2) <= 1.5 &&
        Math.abs(box.y + box.height / 2 - viewport.height / 2) <= 1.5;
      ctx.check(
        '减弱模式：工具选择弹窗打开后立即居中显示（动画瞬时完成，无起始位移残留）',
        centered,
        `box=${box ? `${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.width)}×${Math.round(box.height)}` : 'null'} viewport=${viewport ? `${viewport.width}×${viewport.height}` : 'null'}`,
      );

      await rpage.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden', timeout: 10_000 });
      await rpage.waitForTimeout(200);
      const afterDialogClose = await activeInfo(rpage);
      ctx.check(
        '减弱模式：Escape 关闭工具选择弹窗后焦点仍归还“开始新的创作”触发按钮',
        afterDialogClose.tag === 'BUTTON' && afterDialogClose.text.includes('开始新的创作'),
        `${afterDialogClose.tag} "${afterDialogClose.text}"`,
      );

      await rpage.getByRole('button', { name: /账户菜单/ }).click();
      const menu = rpage.getByRole('menu');
      await menu.waitFor({ state: 'visible', timeout: 10_000 });
      await rpage.waitForTimeout(50);
      const menuStyle = await styleOf(menu);
      ctx.check(
        '减弱模式：账户菜单内容动画压缩为 0.01ms 且只播放 1 次，打开后无仍在运行的动画并以不透明状态显示',
        toSeconds(menuStyle.animationDuration) > 0 &&
          toSeconds(menuStyle.animationDuration) <= 0.001 &&
          menuStyle.animationIterationCount === '1' &&
          menuStyle.animations.every((item) => item.playState !== 'running' && item.playState !== 'pending') &&
          menuStyle.opacity === '1',
        `animation=${menuStyle.animationDuration}/${menuStyle.animationIterationCount} anims=${JSON.stringify(menuStyle.animations)} opacity=${menuStyle.opacity}`,
      );
      await rpage.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden', timeout: 10_000 });
      await rpage.waitForTimeout(200);
      const afterMenuClose = await activeInfo(rpage);
      ctx.check(
        '减弱模式：Escape 关闭账户菜单后焦点仍归还“账户菜单”触发按钮',
        afterMenuClose.tag === 'BUTTON' && afterMenuClose.text.includes('账户菜单'),
        `${afterMenuClose.tag} "${afterMenuClose.text}"`,
      );

      const instant = await clickStartCreatingOnMobile(rpage, ctx.baseUrl);
      ctx.check(
        '减弱模式：手机视口首页点击“开始创作”后 scrollIntoView 使用 behavior="auto"（瞬时滚动到 #ai-tools，不做平滑动画）',
        instant.targetExists && instant.behaviors.at(-1) === 'auto' && instant.scrollY > 0,
        `behaviors=${JSON.stringify(instant.behaviors)} target=${instant.targetExists} scrollY=${instant.scrollY}`,
      );
    } finally {
      await reducedContext.close();
    }
  },
};
