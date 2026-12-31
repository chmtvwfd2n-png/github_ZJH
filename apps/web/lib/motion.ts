/** 是否开启系统“减少动态效果”偏好（prefers-reduced-motion: reduce，SSR 下恒为 false） */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * 把元素滚动到视口顶部（带 scroll-mt 偏移）。
 * 系统开启“减少动态效果”时瞬时滚动（auto），否则平滑滚动（smooth），与 globals.css 的 reduced-motion 规则保持一致；
 * 显式传入 behavior 不会受 CSS `scroll-behavior` 约束，因此需要在 JS 中判断。
 */
export function scrollToBlock(element: Element | null | undefined): void {
  element?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
}
