import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  REMIX_TRANSITIONS,
  VIDEO_ASPECT_RATIOS,
  VIDEO_STYLES,
  splitRemixFrames,
  type VideoAspectRatio,
} from '@mfaa/contracts';
import {
  JobPermanentError,
  MOCK_REMIX_PROVIDER_KEY,
  type JobResultArtifact,
  type RemixAssetInput,
  type RemixContext,
  type RemixProvider,
  type RemixRequest,
  type StorageProvider,
} from '@mfaa/core';
import sharp from 'sharp';

import {
  MOCK_VIDEO_FPS,
  VIDEO_FONT_STACK as FONT_STACK,
  blendOver,
  encodeRgbaFrames,
  escapeXml,
  fillRectAlpha,
  lerpFrame,
  renderCoverVariant,
  renderLayerRgba,
  renderWebpPoster,
  resolveFfmpegPath,
  seededRandom,
  throwIfAborted,
  wrapText,
} from '../video/mock-video.kit';

/** 可见水印与文件元数据文案：必须如实标注为 Mock 演示与程序合成，不冒充真实剪辑成片 */
export const REMIX_WATERMARK_TEXT = '演示结果 · MOCK · 非真实混剪成片';
export const REMIX_DEMO_COMMENT =
  'AI 创作工坊 Mock 混剪演示视频（演示结果，非真实剪辑 / MOCK / 图片素材镜头运动、视频素材占位卡（不解析真实视频画面）与文字排版示意，无音轨）';

/** 每个图片片段预渲染的镜头运动关键帧数量（相邻关键帧逐帧线性插值） */
export const REMIX_IMAGE_VARIANT_COUNT = 9;
/** 叠化（fade）时每个片段结尾与下一片段第 1 帧交叉淡化的最大帧数（会按片段帧数缩短） */
export const REMIX_FADE_MAX_FRAMES = 6;

const IMAGE_ZOOM_RANGE = 0.12;
const IMAGE_PAN_RANGE = 0.8;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function hashSeed(key: string): number {
  return createHash('sha256').update(key).digest().readUInt32BE(0);
}

/** 按字符数截断过长素材名称（超出以省略号结尾） */
export function truncateLabel(value: string, maxChars: number): string {
  const chars = Array.from(value.replace(/\s+/g, ' ').trim());
  if (chars.length <= maxChars) {
    return chars.join('');
  }
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`;
}

/** 计算每个片段的起始帧与帧数（按选择顺序均分总帧数；叠化时返回每段结尾的淡化帧数） */
export function computeRemixTimeline(
  totalFrames: number,
  clipCount: number,
  transition: RemixRequest['transition'],
): { frames: number[]; starts: number[]; fadeFrames: number } {
  const frames = splitRemixFrames(totalFrames, clipCount);
  const starts: number[] = [];
  let cursor = 0;
  for (const count of frames) {
    starts.push(cursor);
    cursor += count;
  }
  const minFrames = Math.min(...frames);
  const fadeFrames =
    transition === 'fade' ? Math.max(1, Math.min(REMIX_FADE_MAX_FRAMES, Math.floor(minFrames / 3))) : 0;
  return { frames, starts, fadeFrames };
}

interface RemixLayout {
  width: number;
  height: number;
  unit: number;
  wide: boolean;
  margin: number;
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
  chipFont: number;
  chipH: number;
  chipY: number;
  captionX: number;
  captionW: number;
  captionH: number;
  captionBottom: number;
  captionFont: number;
  hintY: number;
}

function computeLayout(width: number, height: number): RemixLayout {
  const unit = Math.min(width, height);
  const wide = width > height;
  const margin = Math.round(unit * 0.052);
  const progressH = Math.max(4, Math.round(unit * 0.011));
  const progressY = height - Math.round(unit * 0.075);
  const footerSize = Math.max(12, Math.round(unit * 0.026));
  const footerY = height - Math.round(unit * 0.022);
  const captionH = Math.round(unit * 0.085);
  const captionBottom = progressY - Math.round(unit * 0.035);
  const chipH = Math.round(unit * 0.062);
  return {
    width,
    height,
    unit,
    wide,
    margin,
    progressX: margin,
    progressY,
    progressW: width - margin * 2,
    progressH,
    footerY,
    footerSize,
    badgeFont: Math.max(13, Math.round(unit * 0.027)),
    badgeW: Math.round(unit * 0.33),
    badgeH: Math.round(unit * 0.06),
    topRightSize: Math.max(12, Math.round(unit * 0.026)),
    subHintSize: Math.max(11, Math.round(unit * 0.026)),
    watermarkFont: wide ? Math.max(16, Math.round(unit * 0.036)) : Math.max(18, Math.round(unit * 0.045)),
    watermarkW: Math.round(width * (wide ? 0.5 : 0.74)),
    watermarkH: Math.round(unit * (wide ? 0.08 : 0.1)),
    chipFont: Math.max(12, Math.round(unit * 0.03)),
    chipH,
    chipY: Math.round(height * (wide ? 0.4 : 0.42)) - Math.round(chipH * 0.5),
    captionX: margin,
    captionW: width - margin * 2,
    captionH,
    captionBottom,
    captionFont: Math.round(unit * 0.044),
    hintY: captionBottom - captionH - Math.round(unit * 0.022),
  };
}

/** 视频素材占位卡底图（整帧不透明）：确定性渐变 + 装饰圆 + 播放标志 + “视频素材占位卡”说明，不解析真实视频画面 */
function buildVideoPlaceholderSvg(
  layout: RemixLayout,
  asset: RemixAssetInput,
  clipIndex: number,
  clipCount: number,
  seed: number,
): string {
  const { width: W, height: H, unit, margin } = layout;
  const style = VIDEO_STYLES[hashSeed(`remix-video:${asset.assetId}`) % VIDEO_STYLES.length] ?? VIDEO_STYLES[0];
  const rand = seededRandom(seed + clipIndex * 7919);
  const circles = Array.from({ length: 4 }, () => {
    const x = Math.round(W * (0.08 + rand() * 0.84));
    const y = Math.round(H * (0.06 + rand() * 0.62));
    const r = Math.round(unit * (0.12 + rand() * 0.2));
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="#FFFFFF" fill-opacity="${(0.05 + rand() * 0.07).toFixed(2)}"/>`;
  }).join('');
  const cx = Math.round(W / 2);
  const cy = Math.round(H * (layout.wide ? 0.3 : 0.31));
  const R = Math.round(unit * (layout.wide ? 0.13 : 0.12));
  const titleFont = Math.round(unit * (layout.wide ? 0.056 : 0.064));
  const nameFont = Math.max(12, Math.round(unit * 0.03));
  const noteFont = Math.max(11, Math.round(unit * 0.026));
  const nameLines = wrapText(`素材：${asset.originalName}`, Math.max(8, Math.floor((W - margin * 2) / (nameFont * 1.05))), 2);
  const nameStartY = Math.round(H * (layout.wide ? 0.6 : 0.58));

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${style.colors.from}"/>
    <stop offset="1" stop-color="${style.colors.to}"/>
  </linearGradient>
</defs>
<rect width="100%" height="100%" fill="url(#bg)"/>
${circles}
<circle cx="${cx}" cy="${cy}" r="${R}" fill="#FFFFFF" fill-opacity="0.14" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="${Math.max(3, Math.round(unit * 0.008))}"/>
<path d="M ${Math.round(cx - R * 0.28)} ${Math.round(cy - R * 0.42)} L ${Math.round(cx + R * 0.46)} ${cy} L ${Math.round(cx - R * 0.28)} ${Math.round(cy + R * 0.42)} Z" fill="#FFFFFF" fill-opacity="0.92"/>
<text x="${cx}" y="${Math.round(H * (layout.wide ? 0.52 : 0.51))}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${titleFont}" font-weight="800" fill="#FFFFFF">视频素材占位卡</text>
${nameLines
  .map(
    (line, index) =>
      `<text x="${cx}" y="${nameStartY + index * Math.round(nameFont * 1.36)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${nameFont}" font-weight="600" fill="#FFFFFF" fill-opacity="0.9">${escapeXml(line)}</text>`,
  )
  .join('')}
<text x="${cx}" y="${nameStartY + nameLines.length * Math.round(nameFont * 1.36) + Math.round(unit * 0.018)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${noteFont}" fill="#FFFFFF" fill-opacity="0.76">Mock 演示不解析、不剪辑真实视频画面（片段 ${clipIndex + 1}/${clipCount}）</text>
</svg>`;
}

/** 透明叠加层：DEMO 徽标 / 水印 / 片段标签 / 可选字幕 / 提示 / 进度条轨道 / 页脚 */
function buildRemixOverlaySvg(
  layout: RemixLayout,
  info: {
    clipIndex: number;
    clipCount: number;
    asset: RemixAssetInput;
    caption?: string;
    aspectRatio: VideoAspectRatio;
    durationSeconds: number;
  },
): string {
  const { width: W, height: H, unit, margin } = layout;
  const { badgeFont, badgeW, badgeH, topRightSize, subHintSize, watermarkFont, watermarkW, watermarkH } = layout;
  const cx = Math.round(W / 2);
  const cy = Math.round(H / 2);
  const isImage = info.asset.kind === 'IMAGE';
  const kindLabel = isImage ? '图片素材' : '视频素材';
  const maxNameChars = layout.wide ? 18 : 12;
  const chipText = `片段 ${info.clipIndex + 1}/${info.clipCount} · ${kindLabel} · ${truncateLabel(info.asset.originalName, maxNameChars)}`;
  const chipTextWidth = Array.from(chipText).reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e80 ? 1 : 0.58), 0);
  const chipW = Math.min(W - margin * 2, Math.round(chipTextWidth * layout.chipFont + unit * 0.05));
  const chipX = Math.round((W - chipW) / 2);

  const captionSvg = info.caption
    ? `<rect x="${layout.captionX}" y="${layout.captionBottom - layout.captionH}" width="${layout.captionW}" height="${layout.captionH}" rx="${Math.round(layout.captionH * 0.3)}" fill="#0B1020" fill-opacity="0.72"/>
<text x="${cx}" y="${layout.captionBottom - Math.round(layout.captionH * 0.32)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${layout.captionFont}" font-weight="700" fill="#FFFFFF">${escapeXml(info.caption)}</text>`
    : '';

  const hintText = isImage
    ? '图片素材镜头缩放/平移与文字排版示意（Mock · 程序合成）'
    : '视频素材占位卡（Mock 不解析、不剪辑真实视频画面）';
  const footerText = layout.wide
    ? 'AI 创作工坊 · 混剪 · Mock 演示（程序合成，非真实剪辑）'
    : 'AI 创作工坊 · 混剪 · Mock 演示（非真实剪辑）';
  const wmY = cy - Math.round(watermarkH / 2);

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
<rect x="${margin}" y="${margin}" width="${badgeW}" height="${badgeH}" rx="${Math.round(badgeH / 2)}" fill="#0B1020" fill-opacity="0.45"/>
<text x="${margin + Math.round(badgeW / 2)}" y="${margin + Math.round(badgeH * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${badgeFont}" font-weight="700" fill="#FFFFFF">演示结果 · DEMO</text>
<text x="${W - margin}" y="${margin + Math.round(badgeH * 0.68)}" text-anchor="end" font-family="${FONT_STACK}" font-size="${topRightSize}" font-weight="600" fill="#FFFFFF" fill-opacity="0.86">${escapeXml(`${info.aspectRatio} · ${W}×${H} · ${info.durationSeconds} 秒 · Mock 演示`)}</text>
<rect x="${margin}" y="${Math.round(margin + badgeH + unit * 0.02)}" width="${Math.round(unit * 0.44)}" height="${Math.round(unit * 0.048)}" rx="${Math.round(unit * 0.024)}" fill="#0B1020" fill-opacity="0.42"/>
<text x="${margin + Math.round(unit * 0.02)}" y="${Math.round(margin + badgeH + unit * 0.02 + unit * 0.033)}" font-family="${FONT_STACK}" font-size="${Math.max(11, Math.round(unit * 0.024))}" font-weight="600" fill="#FFFFFF" fill-opacity="0.92">${isImage ? '图片素材 · 镜头运动示意' : '视频素材 · 占位卡（不解析画面）'}</text>
<g transform="rotate(-16 ${cx} ${cy})">
  <rect x="${Math.round((W - watermarkW) / 2)}" y="${wmY}" width="${watermarkW}" height="${watermarkH}" rx="${Math.round(watermarkH * 0.18)}" fill="#0B1020" fill-opacity="0.38"/>
  <text x="${cx}" y="${wmY + Math.round(watermarkH * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${watermarkFont}" font-weight="800" fill="#FFFFFF" fill-opacity="0.92">${REMIX_WATERMARK_TEXT}</text>
</g>
<rect x="${chipX}" y="${layout.chipY}" width="${chipW}" height="${layout.chipH}" rx="${Math.round(layout.chipH / 2)}" fill="#0B1020" fill-opacity="0.42"/>
<text x="${cx}" y="${layout.chipY + Math.round(layout.chipH * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${layout.chipFont}" font-weight="600" fill="#FFFFFF" fill-opacity="0.92">${escapeXml(chipText)}</text>
${captionSvg}
<text x="${cx}" y="${layout.hintY}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${subHintSize}" fill="#FFFFFF" fill-opacity="0.72">${escapeXml(hintText)}</text>
<rect x="${layout.progressX}" y="${layout.progressY}" width="${layout.progressW}" height="${layout.progressH}" rx="${Math.round(layout.progressH / 2)}" fill="#FFFFFF" fill-opacity="0.2"/>
<text x="${margin}" y="${layout.footerY}" font-family="${FONT_STACK}" font-size="${layout.footerSize}" fill="#FFFFFF" fill-opacity="0.82">${escapeXml(footerText)}</text>
</svg>`;
}

/**
 * Mock 混剪 Provider：把 2–6 个图片/视频素材按选择顺序合成为演示视频（不调用任何外部服务）：
 * - 图片素材：以真实图片文件为底图，逐帧施加镜头缩放/平移运动（Ken Burns 示意，关键帧线性插值）+ 叠加层
 * - 视频素材：仅显示“视频素材占位卡”（文件名 + 说明），**不读取、不解析、不剪辑真实视频画面**
 * - 片段时长：总时长 4 / 6 / 8 秒按片段均分（余数帧分给靠前的片段）；转场支持硬切（cut）与叠化（fade）
 * - 可见水印：“演示结果 · MOCK · 非真实混剪成片”（斜向水印条 + 左上角“演示结果 · DEMO”徽标 + 页脚说明）
 * - 视频元数据：MP4 title / artist / comment / description / copyright 标明 Mock 演示与程序合成
 * - 无音轨（H.264 + yuv420p + faststart，12fps，浏览器可直接播放）；不读取音频素材
 */
export class MockRemixProvider implements RemixProvider {
  readonly key = MOCK_REMIX_PROVIDER_KEY;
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

  async generate(request: RemixRequest, context: RemixContext): Promise<JobResultArtifact[]> {
    const { job, signal, reportProgress } = context;
    const ffmpegPath = this.options.ffmpegPath ?? resolveFfmpegPath();
    if (!ffmpegPath) {
      throw new JobPermanentError(
        'VIDEO_ENCODER_UNAVAILABLE',
        '本地视频合成组件（ffmpeg）不可用，无法生成演示视频；请检查 FFMPEG_PATH 配置或运行平台是否受支持',
      );
    }

    const assets = request.assets;
    const clipCount = assets.length;
    if (clipCount < 2) {
      throw new JobPermanentError('REMIX_ASSETS_INVALID', '混剪至少需要 2 个素材');
    }
    const size = VIDEO_ASPECT_RATIOS.find((item) => item.value === request.aspectRatio) ?? VIDEO_ASPECT_RATIOS[1];
    const width = size.width;
    const height = size.height;
    const layout = computeLayout(width, height);
    const durationSeconds = Math.max(1, Math.round(request.durationSeconds));
    const totalFrames = durationSeconds * MOCK_VIDEO_FPS;
    const seed = hashSeed(`remix:${job.id}`);
    const caption = request.caption?.trim() || undefined;
    const imageCount = assets.filter((asset) => asset.kind === 'IMAGE').length;
    const videoCount = clipCount - imageCount;
    const transitionLabel = REMIX_TRANSITIONS.find((item) => item.value === request.transition)?.label ?? '硬切';

    const baseKey = `workspaces/${job.workspaceId}/results/${job.id}/1`;
    const storageKey = `${baseKey}/result.mp4`;
    const thumbnailKey = `${baseKey}/poster.webp`;
    const written: string[] = [];
    let tempDir: string | null = null;

    try {
      throwIfAborted(signal);
      await reportProgress(
        6,
        `已读取 ${clipCount} 个素材（图片 ${imageCount} 个 / 视频 ${videoCount} 个）与转场参数，准备合成演示视频（模拟）`,
      );

      const { frames: clipFrames, starts: clipStarts, fadeFrames } = computeRemixTimeline(totalFrames, clipCount, request.transition);

      // 每个片段：image（图片：9 个镜头运动关键帧）或 video（视频：占位卡单帧）；均已叠加文字/水印层
      type ClipLayer = { kind: 'image'; variants: Buffer[] } | { kind: 'video'; frame: Buffer };
      const clipLayers: ClipLayer[] = [];
      for (let index = 0; index < clipCount; index += 1) {
        throwIfAborted(signal);
        const asset = assets[index]!;
        const overlayRaw = await renderLayerRgba(
          buildRemixOverlaySvg(layout, {
            clipIndex: index,
            clipCount,
            asset,
            ...(caption ? { caption } : {}),
            aspectRatio: request.aspectRatio,
            durationSeconds,
          }),
          width,
          height,
        );
        if (asset.kind === 'IMAGE') {
          let source: Buffer;
          try {
            source = await this.storage.getBuffer(asset.storageKey);
          } catch {
            throw new JobPermanentError('REFERENCE_ASSET_NOT_FOUND', '所选素材不存在或已被删除，请重新选择素材');
          }
          const direction = index % 2 === 0 ? 1 : -1;
          const variants: Buffer[] = [];
          for (let keyframe = 0; keyframe < REMIX_IMAGE_VARIANT_COUNT; keyframe += 1) {
            throwIfAborted(signal);
            const t = keyframe / (REMIX_IMAGE_VARIANT_COUNT - 1);
            const zoom = 1 + IMAGE_ZOOM_RANGE * (0.15 + 0.85 * t);
            const panX = clamp01(0.5 + direction * (t - 0.5) * IMAGE_PAN_RANGE);
            const panY = clamp01(0.5 + direction * (t - 0.5) * 0.25);
            let base: Buffer;
            try {
              base = await renderCoverVariant(source, width, height, zoom, panX, panY);
            } catch {
              throw new JobPermanentError('REFERENCE_IMAGE_INVALID', '图片素材无法解析，请重新选择该图片素材');
            }
            blendOver(base, overlayRaw, width, height, width, height, 0, 0);
            variants.push(base);
          }
          clipLayers.push({ kind: 'image', variants });
        } else {
          // 视频素材：Mock 不读取视频文件，只按素材名称与编号渲染占位卡
          const placeholderRaw = await renderLayerRgba(
            buildVideoPlaceholderSvg(layout, asset, index, clipCount, seed),
            width,
            height,
          );
          blendOver(placeholderRaw, overlayRaw, width, height, width, height, 0, 0);
          clipLayers.push({ kind: 'video', frame: placeholderRaw });
        }
      }
      await reportProgress(
        20,
        `已渲染 ${clipCount} 个片段（图片镜头运动 ${imageCount} 个 / 视频占位卡 ${videoCount} 个），开始编码演示视频（模拟）`,
      );
      throwIfAborted(signal);

      tempDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-remix-'));
      const outPath = path.join(tempDir, `${randomUUID()}.mp4`);

      const clipFrameAt = (clipIndex: number, localFrame: number): Buffer => {
        const layer = clipLayers[clipIndex];
        if (!layer) {
          throw new Error('混剪片段索引超出范围');
        }
        if (layer.kind === 'video') {
          return Buffer.from(layer.frame);
        }
        const variants = layer.variants;
        const count = clipFrames[clipIndex] ?? 1;
        const u = count <= 1 ? 0 : Math.min(1, Math.max(0, localFrame / (count - 1)));
        const position = u * (variants.length - 1);
        const low = Math.floor(position);
        const high = Math.min(variants.length - 1, low + 1);
        return lerpFrame(variants[low]!, variants[high]!, position - low);
      };

      let firstFrame: Buffer | null = null;

      await encodeRgbaFrames({
        ffmpegPath,
        width,
        height,
        fps: MOCK_VIDEO_FPS,
        totalFrames,
        outPath,
        signal,
        metadata: {
          title: `混剪 · ${clipCount} 个素材（Mock 演示）`,
          artist: 'AI 创作工坊 Demo',
          comment: REMIX_DEMO_COMMENT,
          description: REMIX_WATERMARK_TEXT,
          copyright: '演示结果（Mock），非真实剪辑成片',
        },
        renderFrame: (frame) => {
          let clipIndex = clipCount - 1;
          for (let index = 0; index < clipCount; index += 1) {
            const start = clipStarts[index]!;
            const count = clipFrames[index]!;
            if (frame >= start && frame < start + count) {
              clipIndex = index;
              break;
            }
          }
          const start = clipStarts[clipIndex]!;
          const count = clipFrames[clipIndex]!;
          const local = frame - start;
          let canvas = clipFrameAt(clipIndex, local);
          if (fadeFrames > 0 && clipIndex < clipCount - 1 && local > count - 1 - fadeFrames) {
            // 叠化：片段结尾 fadeFrames 帧逐步过渡到下一片段第 1 帧
            const t = (local - (count - 1 - fadeFrames)) / fadeFrames;
            const nextFirst = clipFrameAt(clipIndex + 1, 0);
            canvas = lerpFrame(canvas, nextFirst, Math.min(1, t));
          }
          if (frame === 0) {
            firstFrame = Buffer.from(canvas);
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

      const posterRaw = firstFrame ?? clipFrameAt(0, 0);
      const posterPng = await sharp(posterRaw, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
      const poster = await renderWebpPoster(posterPng);

      await this.storage.putBuffer(storageKey, mp4, 'video/mp4');
      written.push(storageKey);
      await this.storage.putBuffer(thumbnailKey, poster, 'image/webp');
      written.push(thumbnailKey);
      await reportProgress(98, '演示视频合成完成，等待写入结果');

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
            assetCount: clipCount,
            imageCount,
            videoCount,
            aspectRatio: request.aspectRatio,
            durationSeconds,
            transition: request.transition,
            transitionLabel,
            fadeFrames,
            fps: MOCK_VIDEO_FPS,
            clipFrames,
            hasCaption: Boolean(caption),
            hasAudio: false,
            ...(caption ? { captionLength: Array.from(caption).length } : {}),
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
