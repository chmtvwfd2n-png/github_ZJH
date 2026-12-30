import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  AVATAR_ASPECT_RATIOS,
  avatarDurationSeconds,
  avatarScriptLength,
  getAvatarRole,
  getAvatarVoice,
  type AvatarAspectRatio,
} from '@mfaa/contracts';
import {
  JobPermanentError,
  MOCK_AVATAR_PROVIDER_KEY,
  type AvatarGenerationContext,
  type AvatarGenerationProvider,
  type AvatarGenerationRequest,
  type JobResultArtifact,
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
  renderLayerRgba,
  renderWebpPoster,
  resolveFfmpegPath,
  seededRandom,
  throwIfAborted,
  wrapText,
} from '../video/mock-video.kit';

export { resolveFfmpegPath };

/** 可见水印与文件元数据文案：必须如实标注 Mock 演示，不伪造真实数字人/语音 */
export const AVATAR_WATERMARK_TEXT = '演示结果 · MOCK · 非真实数字人';
export const AVATAR_VIDEO_COMMENT = 'AI 创作工坊 Mock 数字人演示视频（演示结果，非真实数字人 / MOCK / 不含真实语音与口型）';

export const AVATAR_VIDEO_FPS = MOCK_VIDEO_FPS;
const SUBTITLE_CHARS_PER_LINE = 18;
const SUBTITLE_MAX_LINES = 2;

function seedFor(jobId: string): number {
  const hash = createHash('sha256').update(`avatar:${jobId}`).digest();
  return hash.readUInt32BE(0);
}

/** 口播文案字幕分段：每行最多 18 个字符宽，每段最多 2 行；覆盖整段文案 */
export function buildSubtitleSegments(script: string): string[][] {
  const totalChars = Math.max(1, Array.from(script.trim()).length);
  const lines = wrapText(script, SUBTITLE_CHARS_PER_LINE, Math.max(1, Math.ceil(totalChars / SUBTITLE_CHARS_PER_LINE)));
  const segments: string[][] = [];
  for (let index = 0; index < lines.length; index += SUBTITLE_MAX_LINES) {
    const group = lines.slice(index, index + SUBTITLE_MAX_LINES);
    if (group.length > 0) {
      segments.push(group);
    }
  }
  return segments.length > 0 ? segments : [['']];
}

interface AvatarLayout {
  width: number;
  height: number;
  unit: number;
  wide: boolean;
  margin: number;
  avatarCx: number;
  avatarCy: number;
  avatarR: number;
  nameY: number;
  titleY: number;
  voiceY: number;
  nameSize: number;
  titleSize: number;
  voiceSize: number;
  waveCx: number;
  waveBaseY: number;
  waveMaxH: number;
  waveLabelY: number;
  cardW: number;
  cardPadX: number;
  cardPadY: number;
  subFont: number;
  subLineHeight: number;
  subtitleBottom: number;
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

/** 竖屏（9:16）与横屏（16:9）分别排布：横屏纵向空间有限，头像、文案信息与字幕区整体收紧 */
function computeLayout(width: number, height: number): AvatarLayout {
  const unit = Math.min(width, height);
  const wide = width > height;
  const margin = Math.round(unit * 0.052);
  const progressH = Math.max(4, Math.round(unit * 0.011));
  const progressY = height - Math.round(unit * 0.075);
  const footerSize = Math.max(12, Math.round(unit * 0.026));
  const footerY = height - Math.round(unit * 0.022);
  const subFont = Math.round(unit * (wide ? 0.04 : 0.044));
  const subLineHeight = Math.round(subFont * 1.4);
  const cardPadX = Math.round(unit * 0.037);
  const cardPadY = Math.round(unit * (wide ? 0.024 : 0.03));
  const subtitleBottom = progressY - Math.round(unit * (wide ? 0.028 : 0.035));
  const maxCardHeight = cardPadY * 2 + SUBTITLE_MAX_LINES * subLineHeight;
  const hintY = subtitleBottom - maxCardHeight - Math.round(unit * 0.014);
  const subHintSize = Math.max(11, Math.round(subFont * 0.6));
  const badgeFont = Math.max(13, Math.round(unit * 0.027));
  const badgeW = Math.round(unit * 0.33);
  const badgeH = Math.round(unit * 0.06);
  const topRightSize = Math.max(12, Math.round(unit * 0.026));

  const common = {
    width,
    height,
    unit,
    wide,
    margin,
    cardW: width - margin * 2,
    cardPadX,
    cardPadY,
    subFont,
    subLineHeight,
    subtitleBottom,
    hintY,
    progressX: margin,
    progressY,
    progressW: width - margin * 2,
    progressH,
    footerY,
    footerSize,
    badgeFont,
    badgeW,
    badgeH,
    topRightSize,
    subHintSize,
  };

  if (wide) {
    const nameY = Math.round(height * 0.455);
    const waveBaseY = nameY + Math.round(unit * 0.145);
    return {
      ...common,
      avatarCx: Math.round(width / 2),
      avatarCy: Math.round(height * 0.245),
      avatarR: Math.round(unit * 0.14),
      nameY,
      titleY: nameY + Math.round(unit * 0.052),
      voiceY: nameY + Math.round(unit * 0.095),
      nameSize: Math.round(unit * 0.066),
      titleSize: Math.round(unit * 0.032),
      voiceSize: Math.round(unit * 0.03),
      waveCx: Math.round(width / 2),
      waveBaseY,
      waveMaxH: Math.round(unit * 0.036),
      waveLabelY: waveBaseY + Math.round(unit * 0.042),
      watermarkFont: Math.max(16, Math.round(unit * 0.036)),
      watermarkW: Math.round(width * 0.5),
      watermarkH: Math.round(unit * 0.08),
    };
  }

  const nameY = Math.round(height * 0.465);
  const waveBaseY = nameY + Math.round(unit * 0.2);
  return {
    ...common,
    avatarCx: Math.round(width / 2),
    avatarCy: Math.round(height * 0.3),
    avatarR: Math.round(unit * 0.155),
    nameY,
    titleY: nameY + Math.round(unit * 0.06),
    voiceY: nameY + Math.round(unit * 0.115),
    nameSize: Math.round(unit * 0.075),
    titleSize: Math.round(unit * 0.036),
    voiceSize: Math.round(unit * 0.032),
    waveCx: Math.round(width / 2),
    waveBaseY,
    waveMaxH: Math.round(unit * 0.06),
    waveLabelY: waveBaseY + Math.round(unit * 0.05),
    watermarkFont: Math.max(18, Math.round(unit * 0.045)),
    watermarkW: Math.round(width * 0.74),
    watermarkH: Math.round(unit * 0.1),
  };
}

function buildBackgroundSvg(
  layout: AvatarLayout,
  info: { roleName: string; roleTitle: string; voiceName: string; speed: number; aspectRatio: AvatarAspectRatio; from: string; to: string; seed: number },
): string {
  const { width: W, height: H, unit, margin, avatarCx: cx, avatarCy: cy, avatarR: R, footerSize, footerY } = layout;
  const rand = seededRandom(info.seed);
  const { badgeFont, badgeW, badgeH, topRightSize, subHintSize, watermarkFont, watermarkW, watermarkH } = layout;
  const circles = Array.from({ length: 4 }, () => {
    const x = Math.round(W * (0.08 + rand() * 0.84));
    const y = Math.round(H * (0.06 + rand() * 0.6));
    const r = Math.round(unit * (0.12 + rand() * 0.2));
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="#FFFFFF" fill-opacity="${(0.05 + rand() * 0.07).toFixed(2)}"/>`;
  }).join('');
  const wmY = cy - Math.round(watermarkH / 2);
  const footerText = layout.wide
    ? 'AI 创作工坊 · 数字人口播 · Mock 演示（非真实数字人，不含真实语音与口型）'
    : 'AI 创作工坊 · 数字人口播 · Mock 演示（不含真实语音与口型）';

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${info.from}"/>
    <stop offset="1" stop-color="${info.to}"/>
  </linearGradient>
  <clipPath id="avatarClip"><circle cx="${cx}" cy="${cy}" r="${R}"/></clipPath>
</defs>
<rect width="100%" height="100%" fill="url(#bg)"/>
${circles}
<rect x="${margin}" y="${margin}" width="${badgeW}" height="${badgeH}" rx="${Math.round(badgeH / 2)}" fill="#0B1020" fill-opacity="0.45"/>
<text x="${margin + Math.round(badgeW / 2)}" y="${margin + Math.round(badgeH * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${badgeFont}" font-weight="700" fill="#FFFFFF">演示结果 · DEMO</text>
<text x="${W - margin}" y="${margin + Math.round(badgeH * 0.68)}" text-anchor="end" font-family="${FONT_STACK}" font-size="${topRightSize}" font-weight="600" fill="#FFFFFF" fill-opacity="0.82">${escapeXml(`${info.aspectRatio} · ${W}×${H} · Mock 演示`)}</text>
<circle cx="${cx}" cy="${cy}" r="${R}" fill="#FFFFFF" fill-opacity="0.14" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="${Math.max(3, Math.round(unit * 0.008))}"/>
<g clip-path="url(#avatarClip)">
  <circle cx="${cx}" cy="${Math.round(cy - R * 0.2)}" r="${Math.round(R * 0.34)}" fill="#FFFFFF" fill-opacity="0.92"/>
  <path d="M ${Math.round(cx - R * 0.66)} ${Math.round(cy + R * 0.92)} C ${Math.round(cx - R * 0.66)} ${Math.round(cy + R * 0.2)}, ${Math.round(cx + R * 0.66)} ${Math.round(cy + R * 0.2)}, ${Math.round(cx + R * 0.66)} ${Math.round(cy + R * 0.92)} Z" fill="#FFFFFF" fill-opacity="0.92"/>
</g>
<rect x="${margin}" y="${Math.round(margin + badgeH + unit * 0.02)}" width="${Math.round(unit * 0.36)}" height="${Math.round(unit * 0.048)}" rx="${Math.round(unit * 0.024)}" fill="#0B1020" fill-opacity="0.35"/>
<text x="${margin + Math.round(unit * 0.02)}" y="${Math.round(margin + badgeH + unit * 0.02 + unit * 0.033)}" font-family="${FONT_STACK}" font-size="${Math.max(11, Math.round(unit * 0.024))}" font-weight="600" fill="#FFFFFF" fill-opacity="0.9">预设演示形象 · 非真实人物</text>
<text x="${cx}" y="${layout.nameY}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${layout.nameSize}" font-weight="800" fill="#FFFFFF">${escapeXml(info.roleName)}</text>
<text x="${cx}" y="${layout.titleY}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${layout.titleSize}" fill="#FFFFFF" fill-opacity="0.86">${escapeXml(`${info.roleTitle} · 演示形象`)}</text>
<text x="${cx}" y="${layout.voiceY}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${layout.voiceSize}" fill="#FFFFFF" fill-opacity="0.86">${escapeXml(`演示音色：${info.voiceName} · 语速 ${info.speed.toFixed(1)}×`)}</text>
<text x="${cx}" y="${layout.waveLabelY}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${subHintSize}" fill="#FFFFFF" fill-opacity="0.7">模拟波形示意 · 无真实语音与口型</text>
<text x="${cx}" y="${layout.hintY}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${subHintSize}" fill="#FFFFFF" fill-opacity="0.62">口播文案字幕排版示意（Mock · 程序合成）</text>
<g transform="rotate(-16 ${cx} ${cy})">
  <rect x="${Math.round((W - watermarkW) / 2)}" y="${wmY}" width="${watermarkW}" height="${watermarkH}" rx="${Math.round(watermarkH * 0.18)}" fill="#0B1020" fill-opacity="0.34"/>
  <text x="${cx}" y="${wmY + Math.round(watermarkH * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${watermarkFont}" font-weight="800" fill="#FFFFFF" fill-opacity="0.92">${AVATAR_WATERMARK_TEXT}</text>
</g>
<rect x="${layout.progressX}" y="${layout.progressY}" width="${layout.progressW}" height="${layout.progressH}" rx="${Math.round(layout.progressH / 2)}" fill="#FFFFFF" fill-opacity="0.2"/>
<text x="${margin}" y="${footerY}" font-family="${FONT_STACK}" font-size="${footerSize}" fill="#FFFFFF" fill-opacity="0.78">${escapeXml(footerText)}</text>
</svg>`;
}

function buildSubtitleSvg(lines: string[], layout: AvatarLayout): { svg: string; width: number; height: number } {
  const { cardW, cardPadX, cardPadY, subFont, subLineHeight } = layout;
  const height = cardPadY * 2 + Math.max(1, lines.length) * subLineHeight;
  const text = lines
    .map(
      (line, index) =>
        `<text x="${cardPadX}" y="${cardPadY + Math.round(subFont * 0.92) + index * subLineHeight}" font-family="${FONT_STACK}" font-size="${subFont}" font-weight="700" fill="#FFFFFF">${escapeXml(line)}</text>`,
    )
    .join('');
  const svg = `<svg width="${cardW}" height="${height}" viewBox="0 0 ${cardW} ${height}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${cardW}" height="${height}" rx="${Math.round(subFont * 0.6)}" fill="#0B1020" fill-opacity="0.72"/>${text}</svg>`;
  return { svg, width: cardW, height };
}

/**
 * Mock 数字人 Provider：用 sharp 渲染演示画面并用本地 ffmpeg（@ffmpeg-installer/ffmpeg 或 FFMPEG_PATH）
 * 合成 MP4 示例视频，不调用任何外部服务：
 * - 可见水印：“演示结果 · MOCK · 非真实数字人”（斜向水印条 + 左上角徽标 + 页脚说明）
 * - 视频元数据：MP4 title / artist / comment / description / copyright 标明 Mock 演示与“不含真实语音与口型”
 * - 仅字幕排版示意与模拟波形条：不合成任何语音（无音轨），不对应真实人物口型
 * - 时长按文案长度与语速估算（4–12 秒，12fps，H.264 + yuv420p + faststart，浏览器可直接播放）
 */
export class MockAvatarProvider implements AvatarGenerationProvider {
  readonly key = MOCK_AVATAR_PROVIDER_KEY;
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

  async generate(request: AvatarGenerationRequest, context: AvatarGenerationContext): Promise<JobResultArtifact[]> {
    const { job, signal, reportProgress } = context;
    const ffmpegPath = this.options.ffmpegPath ?? resolveFfmpegPath();
    if (!ffmpegPath) {
      throw new JobPermanentError(
        'AVATAR_ENCODER_UNAVAILABLE',
        '本地视频合成组件（ffmpeg）不可用，无法生成演示视频；请检查 FFMPEG_PATH 配置或运行平台是否受支持',
      );
    }

    const role = getAvatarRole(request.roleId) ?? getAvatarRole('xiaoya')!;
    const voice = getAvatarVoice(request.voiceId) ?? getAvatarVoice('warm-female')!;
    const size = AVATAR_ASPECT_RATIOS.find((item) => item.value === request.aspectRatio) ?? AVATAR_ASPECT_RATIOS[0];
    const { width, height } = { width: size.width, height: size.height };
    const layout = computeLayout(width, height);
    const script = request.script.trim();
    const scriptLength = avatarScriptLength(script);
    const durationSeconds = avatarDurationSeconds(script, request.speed);
    const totalFrames = durationSeconds * AVATAR_VIDEO_FPS;
    const seed = seedFor(job.id);

    const baseKey = `workspaces/${job.workspaceId}/results/${job.id}/1`;
    const storageKey = `${baseKey}/result.mp4`;
    const thumbnailKey = `${baseKey}/poster.webp`;
    const written: string[] = [];
    let tempDir: string | null = null;

    try {
      throwIfAborted(signal);
      await reportProgress(6, '已读取形象、音色与文案参数，准备合成演示视频（模拟）');

      const backgroundSvg = buildBackgroundSvg(layout, {
        roleName: role.name,
        roleTitle: role.title,
        voiceName: voice.name,
        speed: request.speed,
        aspectRatio: request.aspectRatio,
        from: role.colors.from,
        to: role.colors.to,
        seed,
      });
      const background = await renderLayerRgba(backgroundSvg, width, height);
      throwIfAborted(signal);

      // 字幕分段：按字符数比例分配每段的显示时长
      const segments = buildSubtitleSegments(script);
      const segmentLayers: { data: Buffer; height: number }[] = [];
      for (const lines of segments) {
        throwIfAborted(signal);
        const built = buildSubtitleSvg(lines, layout);
        segmentLayers.push({ data: await renderLayerRgba(built.svg, built.width, built.height), height: built.height });
      }
      const segmentWeights = segments.map((lines) => Math.max(1, Array.from(lines.join('')).length));
      const totalWeight = segmentWeights.reduce((sum, value) => sum + value, 0);
      const cumulative: number[] = [];
      let running = 0;
      for (const weight of segmentWeights) {
        running += weight;
        cumulative.push(running / totalWeight);
      }
      const activeSegmentIndex = (frame: number): number => {
        const progress = (frame + 0.5) / totalFrames;
        for (let index = 0; index < cumulative.length; index += 1) {
          if (progress < (cumulative[index] ?? 1)) {
            return index;
          }
        }
        return cumulative.length - 1;
      };
      await reportProgress(16, `已排版本地字幕与画面（${segments.length} 段），开始编码演示视频（模拟）`);
      throwIfAborted(signal);

      tempDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-avatar-'));
      const outPath = path.join(tempDir, `${randomUUID()}.mp4`);

      const barCount = 7;
      const barW = Math.max(5, Math.round(layout.unit * 0.014));
      const barGap = Math.max(4, Math.round(layout.unit * 0.012));
      const barStartX = Math.round(layout.waveCx - (barCount * barW + (barCount - 1) * barGap) / 2);
      const minBarH = Math.max(4, Math.round(layout.waveMaxH * 0.22));
      const phase = seededRandom(seed)() * Math.PI * 2;

      await encodeRgbaFrames({
        ffmpegPath,
        width,
        height,
        fps: AVATAR_VIDEO_FPS,
        totalFrames,
        outPath,
        signal,
        metadata: {
          title: `${role.name} · 数字人口播（Mock 演示）`,
          artist: 'AI 创作工坊 Demo',
          comment: AVATAR_VIDEO_COMMENT,
          description: AVATAR_WATERMARK_TEXT,
          copyright: '演示结果（Mock），非真实数字人',
        },
        renderFrame: (frame) => {
          const canvas = Buffer.from(background);
          const segIndex = activeSegmentIndex(frame);
          const layer = segmentLayers[segIndex];
          if (layer) {
            blendOver(canvas, layer.data, width, height, layout.cardW, layer.height, layout.margin, layout.subtitleBottom - layer.height);
          }
          // 模拟波形条（无音频）：确定性的起伏示意，不伪造真实语音
          for (let bar = 0; bar < barCount; bar += 1) {
            const wave = 0.5 + 0.5 * Math.sin(frame * 0.72 + bar * 1.15 + phase);
            const wave2 = 0.5 + 0.5 * Math.sin(frame * 1.31 + bar * 0.6 + phase * 0.5);
            const barH = Math.round(minBarH + (layout.waveMaxH - minBarH) * Math.min(1, wave * 0.65 + wave2 * 0.35));
            fillRectAlpha(canvas, width, height, barStartX + bar * (barW + barGap), layout.waveBaseY - barH, barW, barH, 255, 255, 255, 0.9);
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

      // 封面（作品封面/结果缩略图）：复用背景画面（含形象、水印与说明），生成 WebP 缩略图
      const posterPng = await sharp(Buffer.from(backgroundSvg), { limitInputPixels: 268_402_689 }).png({ compressionLevel: 9 }).toBuffer();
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
            roleId: role.id,
            voiceId: voice.id,
            speed: request.speed,
            aspectRatio: request.aspectRatio,
            durationSeconds,
            fps: AVATAR_VIDEO_FPS,
            scriptLength,
            hasAudio: false,
            realVoice: false,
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
