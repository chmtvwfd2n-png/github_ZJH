// 视觉回归公共工具：PNG 解码与逐像素比对（pngjs + pixelmatch）。
// 仅用于 e2e/suites/visual.mjs；两者都是根 devDependencies，不进入运行时依赖与 pnpm test。
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

/** 截图时被遮罩区域统一填充的颜色（遮罩：设置/套餐页的日期时间等动态文本） */
export const VISUAL_MASK_COLOR = '#FF00FF';

/** formatDateTime 输出的日期时间文本（如 2026-12-25 12:00），用于定位需要遮罩的动态元素 */
export const DATETIME_TEXT = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/;

/** 单像素颜色容差（pixelmatch 的 OKLab 距离阈值，越小越敏感；默认 0.1，忽略抗锯齿像素） */
export const PIXEL_THRESHOLD = 0.1;

/**
 * 比较两张同尺寸 PNG 截图。
 * 默认允许的差异像素数 = max(80, 全图像素 × 0.02%)（吸收极少量渲染噪声，仍能发现任何真实的布局/文案/颜色变化）。
 * 尺寸不一致直接判定失败（不生成差异图）。
 */
export function comparePng(baselineBuffer, actualBuffer, { threshold = PIXEL_THRESHOLD, maxDiffPixels } = {}) {
  const baseline = PNG.sync.read(baselineBuffer);
  const actual = PNG.sync.read(actualBuffer);
  const size = {
    width: actual.width,
    height: actual.height,
    baselineWidth: baseline.width,
    baselineHeight: baseline.height,
  };
  if (baseline.width !== actual.width || baseline.height !== actual.height) {
    return { ...size, sameSize: false, total: actual.width * actual.height, diffPixels: null, diffRatio: null, allowance: 0, ok: false, diffPng: null };
  }
  const { width, height } = actual;
  const diff = new PNG({ width, height });
  const diffPixels = pixelmatch(baseline.data, actual.data, diff.data, width, height, { threshold });
  const total = width * height;
  const allowance = maxDiffPixels ?? Math.max(80, Math.round(total * 0.0002));
  return {
    ...size,
    sameSize: true,
    total,
    diffPixels,
    diffRatio: diffPixels / total,
    allowance,
    ok: diffPixels <= allowance,
    diffPng: PNG.sync.write(diff),
  };
}
