import { createHash } from 'node:crypto';

import {
  imageAspectRatioSize,
  imageStyleLabel,
  type ImageAspectRatio,
  type ImageStyle,
} from '@mfaa/contracts';
import {
  MOCK_IMAGE_PROVIDER_KEY,
  type ImageGenerationContext,
  type ImageGenerationProvider,
  type ImageGenerationRequest,
  type JobResultArtifact,
  type StorageProvider,
} from '@mfaa/core';
import sharp from 'sharp';

interface StylePalette {
  from: string;
  via: string;
  to: string;
  /** 浅色背景使用深色文字 */
  light: boolean;
  accent: string;
  label: string;
}

const PALETTES: Record<ImageStyle, StylePalette> = {
  poster: { from: '#4338CA', via: '#6366F1', to: '#8B5CF6', light: false, accent: '#FDE68A', label: '营销海报' },
  minimal: { from: '#F8FAFC', via: '#EEF2FF', to: '#E0E7FF', light: true, accent: '#4F46E5', label: '极简留白' },
  ecommerce: { from: '#EA580C', via: '#F97316', to: '#FBBF24', light: false, accent: '#FFF7ED', label: '电商主图' },
  guochao: { from: '#7F1D1D', via: '#B91C1C', to: '#D97706', light: false, accent: '#FDE68A', label: '国潮' },
  fresh: { from: '#ECFDF5', via: '#A7F3D0', to: '#6EE7B7', light: true, accent: '#047857', label: '清新自然' },
  tech: { from: '#0F172A', via: '#1E3A8A', to: '#0284C7', light: false, accent: '#7DD3FC', label: '科技未来' },
};

const WATERMARK_TEXT = '演示生成 · MOCK · 非真实 AI 生成';
const EXIF_DESCRIPTION = 'AI 创作工坊 Mock 演示图片（演示生成，非真实 AI 生成）';
const XMP_METADATA =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  '<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:description><rdf:Alt>' +
  '<rdf:li xml:lang="x-default">AI 创作工坊 Mock 演示图片（演示生成，非真实 AI 生成）</rdf:li>' +
  '</rdf:Alt></dc:description></rdf:Description></rdf:RDF></x:xmpmeta>';

const FONT_STACK = "'Microsoft YaHei','PingFang SC','Noto Sans CJK SC','Noto Sans SC','WenQuanYi Micro Hei',sans-serif";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 确定性 PRNG（mulberry32）：同一任务与序号的演示图保持一致，便于复现与测试 */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFor(jobId: string, index: number): number {
  const hash = createHash('sha256').update(`${jobId}:${index}`).digest();
  return hash.readUInt32BE(0);
}

/** 按字符宽度估算换行（中文约 1 个字符宽，英文数字约 0.56 个字符宽），最多 maxLines 行，超出以省略号结尾 */
function wrapText(text: string, maxUnitsPerLine: number, maxLines: number): string[] {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  const lines: string[] = [];
  let current = '';
  let units = 0;
  let index = 0;
  const widthOf = (char: string): number => (char.charCodeAt(0) > 0x2e80 ? 1 : 0.56);
  while (index < chars.length) {
    const char = chars[index] ?? '';
    const w = widthOf(char);
    if (units + w > maxUnitsPerLine && current.length > 0) {
      lines.push(current);
      current = '';
      units = 0;
      if (lines.length === maxLines) {
        const last = lines[maxLines - 1] ?? '';
        lines[maxLines - 1] = `${Array.from(last).slice(0, -1).join('')}…`;
        return lines;
      }
    }
    current += char;
    units += w;
    index += 1;
  }
  if (current.length > 0) {
    lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

function buildOverlaySvg(options: {
  width: number;
  height: number;
  palette: StylePalette;
  style: ImageStyle;
  styleLabel: string;
  aspectRatio: ImageAspectRatio;
  prompt: string;
  seed: number;
  /** 图生图：底图已存在，仅叠加风格色罩与文字水印 */
  imageToImage: boolean;
  strength?: number;
}): string {
  const { width: W, height: H, palette, styleLabel, aspectRatio, prompt, seed, imageToImage } = options;
  const unit = Math.min(W, H);
  const margin = Math.round(unit * 0.07);
  const rand = seededRandom(seed);
  const textColor = palette.light ? '#0F172A' : '#FFFFFF';
  const badgeTextColor = '#FFFFFF';
  const badgeFill = palette.light ? palette.accent : '#0B1020';
  const badgeOpacity = palette.light ? 0.92 : 0.42;

  const circles = Array.from({ length: 4 }, (_, index) => {
    const cx = Math.round(W * (0.1 + rand() * 0.8));
    const cy = Math.round(H * (0.08 + rand() * 0.84));
    const r = Math.round(unit * (0.12 + rand() * 0.22));
    const opacity = (0.06 + rand() * 0.12).toFixed(2);
    const fill = index % 2 === 0 ? palette.accent : '#FFFFFF';
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" fill-opacity="${opacity}"/>`;
  }).join('');

  const ring = `<circle cx="${Math.round(W * (0.72 + rand() * 0.16))}" cy="${Math.round(H * (0.16 + rand() * 0.12))}" r="${Math.round(unit * 0.11)}" fill="none" stroke="${palette.accent}" stroke-opacity="${imageToImage ? 0.4 : 0.55}" stroke-width="${Math.max(4, Math.round(unit * 0.008))}"/>`;

  const stripes = Array.from({ length: 5 }, (_, index) => {
    const x = Math.round(W * 0.62 + index * unit * 0.055);
    return `<rect x="${x}" y="${-Math.round(H * 0.2)}" width="${Math.round(unit * 0.014)}" height="${Math.round(H * 1.4)}" fill="${palette.accent}" fill-opacity="0.10" transform="rotate(28 ${x} ${Math.round(H / 2)})"/>`;
  }).join('');

  const badgeFont = Math.max(20, Math.round(unit * 0.026));
  const badgeWidth = Math.round(unit * 0.26);
  const badgeHeight = Math.round(unit * 0.058);

  const titleChars = Array.from(prompt);
  const headlineSize = Math.round(unit * (imageToImage ? 0.064 : 0.07));
  const bodySize = Math.round(unit * 0.036);
  const taglineSize = Math.round(bodySize * 0.74);
  const headlineUnits = Math.max(4, Math.floor((W - margin * 2) / (headlineSize * 1.02)));
  const headlineLines = wrapText(prompt, headlineUnits, 2);
  const headlineChars = Array.from(headlineLines.join('')).length;
  const promptTruncated = titleChars.length > headlineChars || headlineLines.some((line) => line.endsWith('…'));
  const bodyUnits = Math.max(8, Math.floor((W - margin * 2) / (bodySize * 1.02)));
  // 文生图：标题无法完整显示时在下方用较小字号补全提示词；图生图：空间留给底图，仅显示标题与说明
  const bodyLines = promptTruncated && !imageToImage ? wrapText(prompt, bodyUnits, 3) : [];
  const textTop = imageToImage ? Math.round(H * 0.52) : Math.round(H * 0.3);
  const headlineLineHeight = Math.round(headlineSize * 1.2);
  const headlineSvg = headlineLines
    .map(
      (line, index) =>
        `<text x="${margin}" y="${textTop + index * headlineLineHeight}" font-family="${FONT_STACK}" font-size="${headlineSize}" font-weight="800" fill="${textColor}">${escapeXml(line)}</text>`,
    )
    .join('');
  let cursor =
    textTop + (headlineLines.length - 1) * headlineLineHeight + Math.round(headlineSize * 1.05) + Math.round(taglineSize * 0.4);
  const taglineY = cursor + taglineSize;
  cursor = taglineY + Math.round(bodySize * 0.55);
  const bodySvg = bodyLines
    .map(
      (line, index) =>
        `<text x="${margin}" y="${cursor + (index + 1) * Math.round(bodySize * 1.45)}" font-family="${FONT_STACK}" font-size="${bodySize}" fill="${textColor}" fill-opacity="0.88">${escapeXml(line)}</text>`,
    )
    .join('');

  // 图生图：风格色罩 + 参考图提示；文生图：渐变背景
  const background = imageToImage
    ? `<defs><linearGradient id="tint" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${palette.from}" stop-opacity="${(0.35 + (options.strength ?? 0.6) * 0.35).toFixed(2)}"/><stop offset="1" stop-color="${palette.to}" stop-opacity="${(0.3 + (options.strength ?? 0.6) * 0.35).toFixed(2)}"/></linearGradient><rect id="fade" x="0" y="${Math.round(H * 0.45)}" width="${W}" height="${Math.round(H * 0.55)}" fill="#0F172A" fill-opacity="0.28"/></defs><rect width="100%" height="100%" fill="url(#tint)"/><rect x="0" y="${Math.round(H * 0.45)}" width="${W}" height="${Math.round(H * 0.55)}" fill="#0F172A" fill-opacity="${palette.light ? 0.2 : 0.3}"/>`
    : `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${palette.from}"/><stop offset="0.55" stop-color="${palette.via}"/><stop offset="1" stop-color="${palette.to}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#bg)"/>`;

  const watermarkSize = Math.max(24, Math.round(unit * 0.038));
  const watermarkWidth = Math.round(unit * 0.68);
  const watermarkHeight = Math.round(unit * 0.1);
  const watermarkY = Math.round(H * 0.74);
  const footerSize = Math.max(18, Math.round(unit * 0.024));
  const footer = `AI 创作工坊 · ${styleLabel} · ${aspectRatio} · 模拟演示`;
  const imageToImageTag = imageToImage
    ? `<text x="${W - margin}" y="${margin + badgeFont + 6}" text-anchor="end" font-family="${FONT_STACK}" font-size="${Math.round(badgeFont * 0.9)}" font-weight="700" fill="${textColor}" fill-opacity="0.9">图生图 · 重绘强度 ${(options.strength ?? 0.6).toFixed(2)}</text>`
    : '';
  const layerLabel = imageToImage ? '参考图合成' : '程序合成';
  const tagline = imageToImage ? '基于参考图合成示意' : '提示词排版示意';

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
${background}
${imageToImage ? '' : circles}
${imageToImage ? '' : ring}
${options.style === 'tech' || options.style === 'ecommerce' ? stripes : ''}
<rect x="${margin}" y="${margin}" width="${badgeWidth}" height="${badgeHeight}" rx="${Math.round(badgeHeight / 2)}" fill="${badgeFill}" fill-opacity="${badgeOpacity}"/>
<text x="${margin + Math.round(badgeWidth / 2)}" y="${margin + Math.round(badgeHeight * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${badgeFont}" font-weight="700" fill="${badgeTextColor}">演示生成 · DEMO</text>
${imageToImageTag}
${headlineSvg}
<text x="${margin}" y="${taglineY}" font-family="${FONT_STACK}" font-size="${taglineSize}" fill="${textColor}" fill-opacity="0.72">${escapeXml(tagline)} · ${layerLabel}</text>
${bodySvg}
<g transform="rotate(-16 ${Math.round(W / 2)} ${watermarkY + Math.round(watermarkHeight / 2)})">
  <rect x="${Math.round((W - watermarkWidth) / 2)}" y="${watermarkY}" width="${watermarkWidth}" height="${watermarkHeight}" rx="${Math.round(watermarkHeight * 0.18)}" fill="#0B1020" fill-opacity="0.34"/>
  <text x="${Math.round(W / 2)}" y="${watermarkY + Math.round(watermarkHeight * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${watermarkSize}" font-weight="800" fill="#FFFFFF" fill-opacity="0.9">${WATERMARK_TEXT}</text>
</g>
<text x="${margin}" y="${H - Math.round(margin * 0.72)}" font-family="${FONT_STACK}" font-size="${footerSize}" fill="${textColor}" fill-opacity="0.78">${escapeXml(footer)}</text>
</svg>`;
}

async function finalizePng(input: sharp.Sharp): Promise<Buffer> {
  return input
    .png({ compressionLevel: 9 })
    .withExif({
      IFD0: {
        ImageDescription: EXIF_DESCRIPTION,
        Software: 'mfaa-mock-image-provider',
        Artist: 'AI 创作工坊 Demo',
        Copyright: '演示生成（Mock），非真实 AI 生成',
      },
    })
    .withXmp(XMP_METADATA)
    .toBuffer();
}

async function makeThumbnail(png: Buffer): Promise<Buffer> {
  return sharp(png)
    .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error('任务已中止');
  }
}

/**
 * Mock 图片 Provider：用 sharp + SVG 在本地合成演示图片，不调用任何外部服务。
 * - 可见水印：“演示生成 · MOCK · 非真实 AI 生成”（斜向水印条 + 左上角徽标）
 * - 文件元数据：EXIF ImageDescription/Software 与 XMP dc:description 标明 Mock 演示图片
 * - 文生图：按风格配色生成渐变海报与提示词排版；图生图：对参考图缩放/调色/模糊后叠加风格色罩与水面文字
 * - 结果固定为 PNG，缩略图为 WebP（最长边 480px）
 */
export class MockImageProvider implements ImageGenerationProvider {
  readonly key = MOCK_IMAGE_PROVIDER_KEY;
  readonly mode = 'MOCK' as const;

  constructor(private readonly storage: StorageProvider) {}

  isConfigured(): boolean {
    return this.storage.isConfigured();
  }

  missingConfig(): string[] {
    return this.storage.missingConfig();
  }

  async generate(request: ImageGenerationRequest, context: ImageGenerationContext): Promise<JobResultArtifact[]> {
    const { job, signal, reportProgress } = context;
    const { width, height } = imageAspectRatioSize(request.aspectRatio);
    const palette = PALETTES[request.style];
    const styleLabel = imageStyleLabel(request.style);
    const count = Math.max(1, request.count);
    let referenceBuffer: Buffer | null = null;
    if (request.reference) {
      referenceBuffer = await this.storage.getBuffer(request.reference.storageKey);
    }

    const written: string[] = [];
    const artifacts: JobResultArtifact[] = [];
    try {
      await reportProgress(8, '已读取参数，准备合成演示图片（模拟）');
      for (let index = 0; index < count; index += 1) {
        throwIfAborted(signal);
        const seed = seedFor(job.id, index);
        const overlaySvg = buildOverlaySvg({
          width,
          height,
          palette,
          style: request.style,
          styleLabel,
          aspectRatio: request.aspectRatio,
          prompt: request.prompt,
          seed,
          imageToImage: Boolean(referenceBuffer),
          ...(request.strength !== undefined ? { strength: request.strength } : {}),
        });

        let png: Buffer;
        if (referenceBuffer) {
          const strength = request.strength ?? 0.6;
          const rand = seededRandom(seed);
          const base = sharp(referenceBuffer, { limitInputPixels: 268_402_689 })
            .rotate()
            .resize({ width, height, fit: 'cover', position: 'attention' })
            .modulate({
              brightness: 0.94 + rand() * 0.12,
              saturation: 0.85 + strength * 0.6,
            })
            .blur(strength > 0.5 ? 0.6 + (strength - 0.5) * 2.4 : 0);
          const composed = await base
            .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
            .png()
            .toBuffer();
          png = await finalizePng(sharp(composed));
        } else {
          const svgBuffer = Buffer.from(overlaySvg);
          png = await finalizePng(sharp(svgBuffer, { limitInputPixels: 268_402_689 }));
        }
        throwIfAborted(signal);

        const thumbnail = await makeThumbnail(png);
        const baseKey = `workspaces/${job.workspaceId}/results/${job.id}/${index + 1}`;
        const storageKey = `${baseKey}/result.png`;
        const thumbnailKey = `${baseKey}/thumbnail.webp`;
        await this.storage.putBuffer(storageKey, png, 'image/png');
        written.push(storageKey);
        await this.storage.putBuffer(thumbnailKey, thumbnail, 'image/webp');
        written.push(thumbnailKey);

        artifacts.push({
          resultType: 'IMAGE',
          storageKey,
          thumbnailKey,
          mimeType: 'image/png',
          width,
          height,
          durationMs: null,
          isDemo: true,
          meta: {
            mock: true,
            watermark: true,
            provider: this.key,
            style: request.style,
            aspectRatio: request.aspectRatio,
            seed,
            ...(request.reference ? { source: 'REFERENCE_IMAGE', strength: request.strength ?? 0.6 } : {}),
          },
        });
        await reportProgress(10 + Math.round(((index + 1) / count) * 85), `已合成演示图片（${index + 1}/${count}）`);
      }
      await reportProgress(98, '演示图片合成完成，等待写入结果');
      return artifacts;
    } catch (error) {
      for (const key of written) {
        await this.storage.delete(key).catch(() => undefined);
      }
      throw error;
    }
  }
}

export { WATERMARK_TEXT, EXIF_DESCRIPTION };
