import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  VIDEO_ASPECT_RATIOS,
  VIDEO_MOTION_DEFAULT,
  getVideoStyle,
  type VideoAspectRatio,
} from '@mfaa/contracts';
import {
  JobPermanentError,
  MOCK_VIDEO_PROVIDER_KEY,
  type JobResultArtifact,
  type StorageProvider,
  type VideoGenerationContext,
  type VideoGenerationProvider,
  type VideoGenerationRequest,
} from '@mfaa/core';
import sharp from 'sharp';

import {
  MOCK_VIDEO_FPS,
  VIDEO_FONT_STACK as FONT_STACK,
  encodeRgbaFrames,
  escapeXml,
  fillRectAlpha,
  lerpFrame,
  renderLayerRgba,
  renderWebpPoster,
  resolveFfmpegPath,
  seededRandom,
  throwIfAborted,
  wrapText,
  blendOver,
} from './mock-video.kit';

/** 可见水印与文件元数据文案：必须如实标注 Mock 演示，不冒充真实 AI 视频 */
export const VIDEO_WATERMARK_TEXT = '演示结果 · MOCK · 非真实 AI 生成';
export const VIDEO_DEMO_COMMENT =
  'AI 创作工坊 Mock 文生视频/图生视频演示视频（演示结果，非真实 AI 生成 / MOCK / 程序合成的动态图形、参考图运动与文字排版示意）';

/** 图生视频：每个镜头预渲染的镜头运动关键帧数量（相邻关键帧逐帧线性插值） */
export const IMAGE_SHOT_VARIANT_COUNT = 9;

function seedFor(jobId: string): number {
  const hash = createHash('sha256').update(`video:${jobId}`).digest();
  return hash.readUInt32BE(0);
}

interface VideoLayout {
  width: number;
  height: number;
  unit: number;
  wide: boolean;
  margin: number;
  heroCx: number;
  heroCy: number;
  heroR: number;
  chipY: number;
  promptFont: number;
  promptLineHeight: number;
  promptStartY: number;
  promptUnitsPerLine: number;
  maxPromptLines: number;
  captionX: number;
  captionW: number;
  captionH: number;
  captionBottom: number;
  captionFont: number;
  hintY: number;
  progressX: number;
  progressY: number;
  progressW: number;
  progressH: number;
  footerY: number;
  footerSize: number;
  badgeFont: number;
  badgeW: number;
  badgeH: number;
  topRightSize: number;
  subHintSize: number;
  watermarkFont: number;
  watermarkW: number;
  watermarkH: number;
}

function computeLayout(width: number, height: number): VideoLayout {
  const unit = Math.min(width, height);
  const wide = width > height;
  const margin = Math.round(unit * 0.052);
  const progressH = Math.max(4, Math.round(unit * 0.011));
  const progressY = height - Math.round(unit * 0.075);
  const footerSize = Math.max(12, Math.round(unit * 0.026));
  const footerY = height - Math.round(unit * 0.022);
  const promptFont = Math.round(unit * (wide ? 0.055 : 0.062));
  const promptLineHeight = Math.round(promptFont * 1.32);
  const captionH = Math.round(unit * 0.085);
  const captionBottom = progressY - Math.round(unit * 0.035);
  const subHintSize = Math.max(11, Math.round(unit * 0.026));
  const textWidth = width - margin * 2;
  const badgeFont = Math.max(13, Math.round(unit * 0.027));
  return {
    width,
    height,
    unit,
    wide,
    margin,
    heroCx: Math.round(width / 2),
    heroCy: Math.round(height * (wide ? 0.24 : 0.25)),
    heroR: Math.round(unit * (wide ? 0.13 : 0.12)),
    chipY: Math.round(height * (wide ? 0.42 : 0.365)),
    promptFont,
    promptLineHeight,
    promptStartY: Math.round(height * (wide ? 0.51 : 0.46)),
    promptUnitsPerLine: Math.max(8, Math.floor(textWidth / (promptFont * 1.02))),
    maxPromptLines: wide ? 3 : 4,
    captionX: margin,
    captionW: textWidth,
    captionH,
    captionBottom,
    captionFont: Math.round(unit * 0.044),
    hintY: captionBottom - captionH - Math.round(unit * 0.022),
    progressX: margin,
    progressY,
    progressW: textWidth,
    progressH,
    footerY,
    footerSize,
    badgeFont,
    badgeW: Math.round(unit * 0.33),
    badgeH: Math.round(unit * 0.06),
    topRightSize: Math.max(12, Math.round(unit * 0.026)),
    subHintSize,
    watermarkFont: wide ? Math.max(16, Math.round(unit * 0.036)) : Math.max(18, Math.round(unit * 0.045)),
    watermarkW: Math.round(width * (wide ? 0.5 : 0.74)),
    watermarkH: Math.round(unit * (wide ? 0.08 : 0.1)),
  };
}

/** 把画面描述折成若干行并均分到最多 3 个镜头（每镜头最多 maxPromptLines 行） */
export function buildVideoShots(prompt: string, layout: Pick<VideoLayout, 'promptUnitsPerLine' | 'maxPromptLines'>): string[][] {
  const maxLines = layout.maxPromptLines * 3;
  const lines = wrapText(prompt, layout.promptUnitsPerLine, maxLines);
  const shotCount = Math.min(3, Math.max(1, Math.ceil(lines.length / layout.maxPromptLines)));
  const perShot = Math.ceil(lines.length / shotCount);
  const shots: string[][] = [];
  for (let index = 0; index < lines.length; index += perShot) {
    shots.push(lines.slice(index, index + perShot));
  }
  return shots.length > 0 ? shots : [['']];
}

/**
 * 构建镜头画面 SVG：
 * - 'gradient'（文生视频）：整帧样式渐变背景 + 装饰圆 + 顶部徽标 / 圆形播放图形 / 水印 / 镜头标签 / 画面描述文字 / 可选字幕条 / 进度条轨道 / 页脚
 * - 'overlay'（图生视频）：透明背景的叠加层（参考图作为底层由 sharp 另行合成）：风格色调叠加 + 底部压暗渐变 + 文字暗色卡片 + 其余徽标/水印/文字元素
 */
function buildShotSvg(
  layout: VideoLayout,
  info: {
    shotIndex: number;
    shotCount: number;
    lines: string[];
    caption?: string;
    styleLabel: string;
    from: string;
    to: string;
    aspectRatio: VideoAspectRatio;
    durationSeconds: number;
    seed: number;
  },
  variant: 'gradient' | 'overlay' = 'gradient',
): string {
  const { width: W, height: H, unit, margin } = layout;
  const rand = seededRandom(info.seed + info.shotIndex * 7919);
  const { badgeFont, badgeW, badgeH, topRightSize, subHintSize, watermarkFont, watermarkW, watermarkH } = layout;
  const cx = layout.heroCx;
  const cy = layout.heroCy;
  const R = layout.heroR;
  const circles = Array.from({ length: 4 }, () => {
    const x = Math.round(W * (0.08 + rand() * 0.84));
    const y = Math.round(H * (0.06 + rand() * 0.62));
    const r = Math.round(unit * (0.12 + rand() * 0.2));
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="#FFFFFF" fill-opacity="${(0.05 + rand() * 0.07).toFixed(2)}"/>`;
  }).join('');

  // 主角图形：圆形“播放”标志（文生视频为抽象图形示意；图生视频为参考图之上的图标）
  const triangle = `<path d="M ${Math.round(cx - R * 0.28)} ${Math.round(cy - R * 0.42)} L ${Math.round(cx + R * 0.46)} ${cy} L ${Math.round(cx - R * 0.28)} ${Math.round(cy + R * 0.42)} Z" fill="#FFFFFF" fill-opacity="0.92"/>`;

  const isOverlay = variant === 'overlay';
  const backdrop = isOverlay
    ? `<defs>
  <linearGradient id="tint" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${info.from}" stop-opacity="0.34"/>
    <stop offset="1" stop-color="${info.to}" stop-opacity="0.3"/>
  </linearGradient>
  <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0B1020" stop-opacity="0"/>
    <stop offset="1" stop-color="#0B1020" stop-opacity="0.62"/>
  </linearGradient>
</defs>
<rect width="100%" height="100%" fill="url(#tint)"/>
<rect x="0" y="${Math.round(H * 0.52)}" width="${W}" height="${Math.round(H * 0.48)}" fill="url(#fade)"/>`
    : `<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${info.from}"/>
    <stop offset="1" stop-color="${info.to}"/>
  </linearGradient>
</defs>
<rect width="100%" height="100%" fill="url(#bg)"/>`;

  // 文字排版示意：画面描述按镜头分行显示；图生视频在文字下垫暗色圆角卡片保证可读性
  const promptCard = isOverlay && info.lines.length > 0
    ? `<rect x="${margin - Math.round(unit * 0.03)}" y="${layout.promptStartY - layout.promptFont - Math.round(unit * 0.028)}" width="${W - (margin - Math.round(unit * 0.03)) * 2}" height="${info.lines.length * layout.promptLineHeight + Math.round(unit * 0.036)}" rx="${Math.round(unit * 0.036)}" fill="#0B1020" fill-opacity="0.5"/>`
    : '';
  const textX = isOverlay ? margin + Math.round(unit * 0.012) : margin;
  const promptSvg = info.lines
    .map(
      (line, index) =>
        `<text x="${textX}" y="${layout.promptStartY + index * layout.promptLineHeight}" font-family="${FONT_STACK}" font-size="${layout.promptFont}" font-weight="800" fill="#FFFFFF">${escapeXml(line)}</text>`,
    )
    .join('');

  const chipFont = Math.max(12, Math.round(unit * 0.03));
  const chipText = `镜头 ${info.shotIndex + 1}/${info.shotCount} · ${info.styleLabel} · 文字排版示意`;
  const chipW = Math.min(W - margin * 2, Math.round(chipText.length * chipFont * 1.02 + unit * 0.05));
  const chipH = Math.round(unit * 0.062);
  const chipY = layout.chipY - Math.round(chipH * 0.72);

  const captionSvg = info.caption
    ? `<rect x="${layout.captionX}" y="${layout.captionBottom - layout.captionH}" width="${layout.captionW}" height="${layout.captionH}" rx="${Math.round(layout.captionH * 0.3)}" fill="#0B1020" fill-opacity="0.72"/>
<text x="${Math.round(W / 2)}" y="${layout.captionBottom - Math.round(layout.captionH * 0.32)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${layout.captionFont}" font-weight="700" fill="#FFFFFF">${escapeXml(info.caption)}</text>`
    : '';

  const hintText = isOverlay
    ? '参考图镜头运动与文字排版示意（Mock · 程序合成）'
    : '动态图形与文字排版示意（Mock · 程序合成）';
  const wmY = cy - Math.round(watermarkH / 2);
  const footerText = layout.wide
    ? 'AI 创作工坊 · 文生视频 / 图生视频 · Mock 演示（程序合成，非真实 AI 视频）'
    : 'AI 创作工坊 · 文生视频 / 图生视频 · Mock 演示（非真实 AI 视频）';

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
${backdrop}
${circles}
<rect x="${margin}" y="${margin}" width="${badgeW}" height="${badgeH}" rx="${Math.round(badgeH / 2)}" fill="#0B1020" fill-opacity="0.45"/>
<text x="${margin + Math.round(badgeW / 2)}" y="${margin + Math.round(badgeH * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${badgeFont}" font-weight="700" fill="#FFFFFF">演示结果 · DEMO</text>
<text x="${W - margin}" y="${margin + Math.round(badgeH * 0.68)}" text-anchor="end" font-family="${FONT_STACK}" font-size="${topRightSize}" font-weight="600" fill="#FFFFFF" fill-opacity="0.86">${escapeXml(`${info.aspectRatio} · ${W}×${H} · ${info.durationSeconds} 秒 · Mock 演示`)}</text>
<rect x="${margin}" y="${Math.round(margin + badgeH + unit * 0.02)}" width="${Math.round(unit * 0.44)}" height="${Math.round(unit * 0.048)}" rx="${Math.round(unit * 0.024)}" fill="#0B1020" fill-opacity="0.42"/>
<text x="${margin + Math.round(unit * 0.02)}" y="${Math.round(margin + badgeH + unit * 0.02 + unit * 0.033)}" font-family="${FONT_STACK}" font-size="${Math.max(11, Math.round(unit * 0.024))}" font-weight="600" fill="#FFFFFF" fill-opacity="0.92">${isOverlay ? '参考图合成 · 镜头运动示意' : '程序合成 · 动态图形示意'}</text>
<circle cx="${cx}" cy="${cy}" r="${R}" fill="#FFFFFF" fill-opacity="0.14" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="${Math.max(3, Math.round(unit * 0.008))}"/>
${triangle}
<g transform="rotate(-16 ${cx} ${cy})">
  <rect x="${Math.round((W - watermarkW) / 2)}" y="${wmY}" width="${watermarkW}" height="${watermarkH}" rx="${Math.round(watermarkH * 0.18)}" fill="#0B1020" fill-opacity="0.38"/>
  <text x="${cx}" y="${wmY + Math.round(watermarkH * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${watermarkFont}" font-weight="800" fill="#FFFFFF" fill-opacity="0.92">${VIDEO_WATERMARK_TEXT}</text>
</g>
<rect x="${Math.round((W - chipW) / 2)}" y="${chipY}" width="${chipW}" height="${chipH}" rx="${Math.round(chipH / 2)}" fill="#0B1020" fill-opacity="0.36"/>
<text x="${cx}" y="${chipY + Math.round(chipH * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${chipFont}" font-weight="600" fill="#FFFFFF" fill-opacity="0.92">${escapeXml(chipText)}</text>
${promptCard}
${promptSvg}
${captionSvg}
<text x="${cx}" y="${layout.hintY}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${subHintSize}" fill="#FFFFFF" fill-opacity="0.72">${escapeXml(hintText)}</text>
<rect x="${layout.progressX}" y="${layout.progressY}" width="${layout.progressW}" height="${layout.progressH}" rx="${Math.round(layout.progressH / 2)}" fill="#FFFFFF" fill-opacity="0.2"/>
<text x="${margin}" y="${layout.footerY}" font-family="${FONT_STACK}" font-size="${layout.footerSize}" fill="#FFFFFF" fill-opacity="0.82">${escapeXml(footerText)}</text>
</svg>`;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * 图生视频：从参考图生成一个镜头运动的 RGBA 关键帧画面（缩放 + 平移，类似 Ken Burns 效果）。
 * zoom 为目标放大倍数（≥1），panX / panY 为放大后在可移动范围内的位置（0–1），最后按目标比例 cover 裁剪到 width × height。
 */
async function renderReferenceVariant(
  reference: Buffer,
  width: number,
  height: number,
  zoom: number,
  panX: number,
  panY: number,
): Promise<Buffer> {
  const safeZoom = Math.max(1, zoom);
  const zoomedW = Math.round(width * safeZoom);
  const zoomedH = Math.round(height * safeZoom);
  const left = Math.round(Math.max(0, zoomedW - width) * clamp01(panX));
  const top = Math.round(Math.max(0, zoomedH - height) * clamp01(panY));
  const { data, info } = await sharp(reference, { limitInputPixels: 268_402_689 })
    .rotate()
    .resize({ width: zoomedW, height: zoomedH, fit: 'cover', position: 'attention' })
    .extract({ left, top, width, height })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.width !== width || info.height !== height) {
    throw new Error('参考图画面渲染尺寸不符合预期');
  }
  return data;
}

/**
 * Mock 视频 Provider（文生视频 / 图生视频共用）：用 sharp 渲染画面并用本地 ffmpeg
 * （@ffmpeg-installer/ffmpeg 或 FFMPEG_PATH）合成 MP4 示例视频，不调用任何外部服务：
 * - 文生视频：画面内容为“动态图形 + 画面描述文字排版示意”（最多 3 个镜头；可选画面字幕条），不解析语义、不生成真实视频
 * - 图生视频：以参考图（必须已由处理器校验属于任务工作空间且未删除）为底图，施加风格色调叠加与镜头缩放/平移运动
 *   （运动幅度 0.1–1 控制缩放与平移幅度；关键帧逐帧线性插值）+ 文字排版示意与可选字幕条
 * - 可见水印：“演示结果 · MOCK · 非真实 AI 生成”（斜向水印条 + 左上角“演示结果 · DEMO”徽标 + 页脚说明）
 * - 视频元数据：MP4 title / artist / comment / description / copyright 标明 Mock 演示与非真实 AI 生成
 * - 时长 4 / 6 / 8 秒（12fps，H.264 + yuv420p + faststart，无音轨，浏览器可直接播放）
 */
export class MockVideoProvider implements VideoGenerationProvider {
  readonly key = MOCK_VIDEO_PROVIDER_KEY;
  readonly mode = 'MOCK' as const;

  constructor(
    private readonly storage: StorageProvider,
    private readonly options: { ffmpegPath?: string } = {},
  ) {}

  isConfigured(): boolean {
    return this.storage.isConfigured();
  }

  missingConfig(): string[] {
    return this.storage.missingConfig();
  }

  async generate(request: VideoGenerationRequest, context: VideoGenerationContext): Promise<JobResultArtifact[]> {
    const { job, signal, reportProgress } = context;
    const ffmpegPath = this.options.ffmpegPath ?? resolveFfmpegPath();
    if (!ffmpegPath) {
      throw new JobPermanentError(
        'VIDEO_ENCODER_UNAVAILABLE',
        '本地视频合成组件（ffmpeg）不可用，无法生成演示视频；请检查 FFMPEG_PATH 配置或运行平台是否受支持',
      );
    }

    const style = getVideoStyle(request.style);
    const size = VIDEO_ASPECT_RATIOS.find((item) => item.value === request.aspectRatio) ?? VIDEO_ASPECT_RATIOS[1];
    const { width, height } = { width: size.width, height: size.height };
    const layout = computeLayout(width, height);
    const prompt = request.prompt.trim();
    const promptLength = Array.from(prompt).length;
    const caption = request.caption?.trim() || undefined;
    const durationSeconds = Math.max(1, Math.round(request.durationSeconds));
    const totalFrames = durationSeconds * MOCK_VIDEO_FPS;
    const seed = seedFor(job.id);
    const isImageToVideo = Boolean(request.reference);

    const baseKey = `workspaces/${job.workspaceId}/results/${job.id}/1`;
    const storageKey = `${baseKey}/result.mp4`;
    const thumbnailKey = `${baseKey}/poster.webp`;
    const written: string[] = [];
    let tempDir: string | null = null;

    try {
      throwIfAborted(signal);
      await reportProgress(
        6,
        isImageToVideo
          ? '已读取参考图、运动幅度与时长参数，准备合成演示视频（模拟）'
          : '已读取画面描述、风格与时长参数，准备合成演示视频（模拟）',
      );

      const shots = buildVideoShots(prompt, layout);
      const shotInfo = (index: number) => ({
        shotIndex: index,
        shotCount: shots.length,
        lines: shots[index] ?? [''],
        ...(caption ? { caption } : {}),
        styleLabel: style?.label ?? '视频',
        from: style?.colors.from ?? '#4338CA',
        to: style?.colors.to ?? '#7C3AED',
        aspectRatio: request.aspectRatio,
        durationSeconds,
        seed,
      });

      const textShotLayers: Buffer[] = [];
      let firstTextSvg = '';
      const imageShots: Buffer[][] = [];

      if (isImageToVideo) {
        let referenceBuffer: Buffer;
        try {
          referenceBuffer = await this.storage.getBuffer(request.reference!.storageKey);
        } catch {
          throw new JobPermanentError('REFERENCE_IMAGE_NOT_FOUND', '参考图不存在或已被删除，请重新选择参考图');
        }
        const motion = Math.max(0.1, Math.min(1, request.motion ?? VIDEO_MOTION_DEFAULT));
        const zoomRange = 0.03 + motion * 0.09;
        const panRange = 0.6 + motion * 0.4;
        for (let index = 0; index < shots.length; index += 1) {
          throwIfAborted(signal);
          const overlayRaw = await renderLayerRgba(buildShotSvg(layout, shotInfo(index), 'overlay'), width, height);
          const direction = index % 2 === 0 ? 1 : -1;
          const variants: Buffer[] = [];
          for (let keyframe = 0; keyframe < IMAGE_SHOT_VARIANT_COUNT; keyframe += 1) {
            throwIfAborted(signal);
            const t = keyframe / (IMAGE_SHOT_VARIANT_COUNT - 1);
            const zoom = 1 + zoomRange * (0.15 + 0.85 * t);
            const panX = clamp01(0.5 + direction * (t - 0.5) * panRange);
            const panY = clamp01(0.5 + direction * (t - 0.5) * 0.25);
            const base = await renderReferenceVariant(referenceBuffer, width, height, zoom, panX, panY);
            blendOver(base, overlayRaw, width, height, width, height, 0, 0);
            variants.push(base);
          }
          imageShots.push(variants);
        }
        await reportProgress(20, `已渲染参考图镜头运动关键帧（${shots.length} 个镜头），开始编码演示视频（模拟）`);
      } else {
        for (let index = 0; index < shots.length; index += 1) {
          throwIfAborted(signal);
          const svg = buildShotSvg(layout, shotInfo(index), 'gradient');
          if (index === 0) {
            firstTextSvg = svg;
          }
          textShotLayers.push(await renderLayerRgba(svg, width, height));
        }
        await reportProgress(14, `已排版分镜与文字示意（${shots.length} 个镜头），开始编码演示视频（模拟）`);
      }
      throwIfAborted(signal);

      tempDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-video-'));
      const outPath = path.join(tempDir, `${randomUUID()}.mp4`);

      // 动态装饰图形（仅文生视频）：若干半透明方块以确定性轨迹漂移（纯图形示意）
      const motionRand = seededRandom(seed ^ 0x9e3779b9);
      const blockCount = 7;
      const blocks = Array.from({ length: blockCount }, () => {
        const sizePx = Math.round(layout.unit * (0.02 + motionRand() * 0.03));
        return {
          size: sizePx,
          x0: Math.round(motionRand() * width),
          y0: Math.round(motionRand() * height),
          vx: (motionRand() - 0.5) * layout.unit * 0.012,
          vy: (motionRand() - 0.5) * layout.unit * 0.009,
          alpha: 0.07 + motionRand() * 0.08,
        };
      });
      const shotCount = shots.length;
      const shotFrames = Math.max(1, Math.floor(totalFrames / shotCount));

      await encodeRgbaFrames({
        ffmpegPath,
        width,
        height,
        fps: MOCK_VIDEO_FPS,
        totalFrames,
        outPath,
        signal,
        metadata: {
          title: `${style?.label ?? '视频'} · ${isImageToVideo ? '图生视频' : '文生视频'}（Mock 演示）`,
          artist: 'AI 创作工坊 Demo',
          comment: VIDEO_DEMO_COMMENT,
          description: VIDEO_WATERMARK_TEXT,
          copyright: '演示结果（Mock），非真实 AI 生成',
        },
        renderFrame: (frame) => {
          const shotIndex = Math.min(shotCount - 1, Math.floor(frame / shotFrames));
          let canvas: Buffer;
          if (isImageToVideo) {
            const variants = imageShots[shotIndex] ?? imageShots[0]!;
            const shotStart = shotIndex * shotFrames;
            const shotEnd = shotIndex === shotCount - 1 ? totalFrames : shotStart + shotFrames;
            const localFrames = Math.max(1, shotEnd - shotStart);
            const u = Math.min(1, Math.max(0, (frame - shotStart) / Math.max(1, localFrames - 1)));
            const position = u * (variants.length - 1);
            const low = Math.floor(position);
            const high = Math.min(variants.length - 1, low + 1);
            canvas = lerpFrame(variants[low]!, variants[high]!, position - low);
          } else {
            canvas = Buffer.from(textShotLayers[shotIndex] ?? textShotLayers[0]!);
            for (const block of blocks) {
              const bx = Math.round((((block.x0 + frame * block.vx) % width) + width) % width);
              const by = Math.round((((block.y0 + frame * block.vy) % height) + height) % height);
              fillRectAlpha(canvas, width, height, bx, by, block.size, block.size, 255, 255, 255, block.alpha);
            }
          }
          // 进度条
          const fillW = Math.max(1, Math.round((layout.progressW * (frame + 1)) / totalFrames));
          fillRectAlpha(canvas, width, height, layout.progressX, layout.progressY, fillW, layout.progressH, 255, 255, 255, 0.92);
          return canvas;
        },
      });
      await reportProgress(72, '演示视频编码完成（模拟）');
      throwIfAborted(signal);

      const mp4 = await readFile(outPath);
      if (mp4.length < 1024) {
        throw new Error('演示视频编码结果为空');
      }
      await reportProgress(90, '正在写入结果与封面');

      // 封面（作品封面/结果缩略图）：文生视频复用第 1 个镜头 SVG；图生视频复用第 1 个镜头第 1 个关键帧
      let posterPng: Buffer;
      if (isImageToVideo && imageShots[0]?.[0]) {
        posterPng = await sharp(imageShots[0][0], { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
      } else {
        posterPng = await sharp(Buffer.from(firstTextSvg), { limitInputPixels: 268_402_689 }).png({ compressionLevel: 9 }).toBuffer();
      }
      const poster = await renderWebpPoster(posterPng);

      await this.storage.putBuffer(storageKey, mp4, 'video/mp4');
      written.push(storageKey);
      await this.storage.putBuffer(thumbnailKey, poster, 'image/webp');
      written.push(thumbnailKey);
      await reportProgress(98, '演示视频合成完成，等待写入结果');

      const motionValue = isImageToVideo ? Math.max(0.1, Math.min(1, request.motion ?? VIDEO_MOTION_DEFAULT)) : undefined;
      return [
        {
          resultType: 'VIDEO',
          storageKey,
          thumbnailKey,
          mimeType: 'video/mp4',
          width,
          height,
          durationMs: durationSeconds * 1000,
          textContent: null,
          isDemo: true,
          meta: {
            mock: true,
            watermark: true,
            provider: this.key,
            style: request.style,
            aspectRatio: request.aspectRatio,
            durationSeconds,
            fps: MOCK_VIDEO_FPS,
            shots: shots.length,
            promptLength,
            hasCaption: Boolean(caption),
            hasAudio: false,
            ...(caption ? { captionLength: Array.from(caption).length } : {}),
            ...(isImageToVideo ? { source: 'REFERENCE_IMAGE', motion: motionValue } : {}),
          },
        },
      ];
    } catch (error) {
      for (const key of written) {
        await this.storage.delete(key).catch(() => undefined);
      }
      throw error;
    } finally {
      if (tempDir) {
        await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }
}
