// 套件：响应式页面与移动端宽度验收（桌面 1440 + 手机 375 / 390 / 430）
import { demoLogin, gotoAndWaitHeading, newPage, overflow } from '../lib/harness.mjs';

const DESKTOP_ROUTES = [
  ['/app', null],
  ['/app/remix', '混剪'],
  ['/app/text-to-image', '文生图'],
  ['/app/text-to-video', '文生视频'],
  ['/app/image-to-video', '图生视频'],
  ['/app/upscale', '高清修复'],
  ['/app/video-to-prompt', '视频反推提示词'],
  ['/app/avatar', '数字人'],
  ['/app/assets', '素材库'],
  ['/app/works', '作品库'],
  ['/app/jobs', '任务中心'],
  ['/help', '帮助中心'],
  ['/app/plans', '额度与套餐'],
  ['/app/settings', '设置'],
];

const MOBILE_ROUTES = [
  ['/app', null],
  ['/app/remix', '混剪'],
  ['/app/text-to-image', '文生图'],
  ['/app/upscale', '高清修复'],
  ['/app/video-to-prompt', '视频反推提示词'],
  ['/app/avatar', '数字人'],
  ['/app/assets', '素材库'],
  ['/app/works', '作品库'],
  ['/app/jobs', '任务中心'],
  ['/help', '帮助中心'],
  ['/app/plans', '额度与套餐'],
  ['/app/settings', '设置'],
];

export default {
  name: 'responsive',
  title: '响应式页面与移动端宽度验收',
  async run(ctx) {
    // 桌面端 1440×900
    const desktop = await newPage(ctx, { label: 'desktop', width: 1440, height: 900 });
    const page = desktop.page;
    try {
      await page.goto(`${ctx.baseUrl}/login`, { waitUntil: 'networkidle' });
      ctx.check('桌面 1440：登录页无横向溢出', (await overflow(page)) <= 0);
      await demoLogin(page, ctx.baseUrl);
      const homeText = await page.locator('main').innerText();
      ctx.check('首页显示“8 个 AI 工具已开放（均为模拟生成）”徽标', homeText.includes('8 个 AI 工具已开放（均为模拟生成）'));
      const headHtml = await page.content();
      ctx.check(
        '页面声明 PWA manifest 与 apple-touch-icon',
        /<link[^>]+rel="manifest"[^>]+href="\/manifest.webmanifest"/.test(headHtml) && /<link[^>]+rel="apple-touch-icon"/.test(headHtml),
      );
      const homeOverflow = await overflow(page);
      ctx.check('桌面 1440：登录后首页无横向溢出', homeOverflow <= 0, homeOverflow > 0 ? `overflow=${homeOverflow}px` : '');
      await ctx.screenshot(page, 'desktop-home.png');
      const apiHealth = await page.evaluate(async () => (await fetch('/api/health')).status);
      ctx.check('经 Web 代理的 /api/health 返回 200', apiHealth === 200);

      for (const [route, heading] of DESKTOP_ROUTES) {
        await gotoAndWaitHeading(page, ctx.baseUrl, route, heading);
        const over = await overflow(page);
        const textLength = (await page.locator('main').first().innerText()).length;
        ctx.check(
          `桌面 1440：${route}${heading ? `（${heading}）` : ''} 渲染且无横向溢出`,
          over <= 0 && textLength > 0,
          over > 0 ? `overflow=${over}px` : '',
        );
      }
    } finally {
      await desktop.context.close();
    }

    // 手机端 375 / 390 / 430 宽度
    for (const width of [375, 390, 430]) {
      const mobile = await newPage(ctx, { label: `mobile${width}`, width, height: 844 });
      const mp = mobile.page;
      try {
        await mp.goto(`${ctx.baseUrl}/login`, { waitUntil: 'networkidle' });
        const loginOverflow = await overflow(mp);
        const demoButtonVisible = await mp.getByRole('button', { name: '演示账号一键登录' }).isVisible();
        ctx.check(
          `手机 ${width}：登录页无横向溢出且演示登录按钮可见`,
          loginOverflow <= 0 && demoButtonVisible,
          loginOverflow > 0 ? `overflow=${loginOverflow}px` : '',
        );
        await demoLogin(mp, ctx.baseUrl);
        const navVisible = await mp.getByRole('navigation', { name: '底部导航' }).isVisible();
        const homeOver = await overflow(mp);
        ctx.check(
          `手机 ${width}：登录后底部导航可见且首页无横向溢出`,
          navVisible && homeOver <= 0,
          homeOver > 0 ? `overflow=${homeOver}px` : '',
        );
        if (width === 390) {
          await ctx.screenshot(mp, 'mobile-390-home.png');
        }
        for (const [route, heading] of MOBILE_ROUTES) {
          if (route === '/app') {
            continue;
          }
          await gotoAndWaitHeading(mp, ctx.baseUrl, route, heading);
          const over = await overflow(mp);
          ctx.check(
            `手机 ${width}：${route}（${heading}）无横向溢出`,
            over <= 0,
            over > 0 ? `overflow=${over}px` : '',
          );
          if (width === 390 && route === '/app/remix') {
            await ctx.screenshot(mp, 'mobile-390-remix.png');
          }
        }
      } finally {
        await mobile.context.close();
      }
    }
  },
};
