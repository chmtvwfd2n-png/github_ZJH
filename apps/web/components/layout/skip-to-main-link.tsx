/**
 * 跳过导航链接：键盘/读屏用户首次 Tab 即出现（视觉隐藏，聚焦时以浮层显示），
 * 激活后焦点直达页面内 id="main-content" 的 <main tabIndex={-1}>。
 * 登录后应用页面（AppShell）与公共页面（/login、/register、/help、/legal/*）共用同一实现。
 */
export function SkipToMainLink() {
  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary focus:shadow-pop focus:outline-none focus:ring-2 focus:ring-ring"
    >
      跳到主要内容
    </a>
  );
}
