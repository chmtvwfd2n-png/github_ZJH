import { createHash } from 'node:crypto';

import { promptFocusLabel, promptPurposeLabel } from '@mfaa/contracts';
import {
  MOCK_VIDEO_PROMPT_PROVIDER_KEY,
  type JobResultArtifact,
  type StorageProvider,
  type VideoPromptContext,
  type VideoPromptProvider,
  type VideoPromptRequest,
} from '@mfaa/core';
import sharp from 'sharp';

import { VIDEO_FONT_STACK as FONT_STACK, escapeXml, renderWebpPoster, seededRandom, throwIfAborted, wrapText } from '../video/mock-video.kit';

/** 可见水印与元数据文案：必须如实标注为模拟反推、不解析视频内容 */
export const VIDEO_PROMPT_WATERMARK_TEXT = '演示结果 · MOCK · 非真实视频理解';
export const VIDEO_PROMPT_EXIF_DESCRIPTION = 'AI 创作工坊 Mock 视频反推提示词结果卡片（模拟模板，不解析视频画面，非真实视频理解）';
const XMP_METADATA =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  '<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:description><rdf:Alt>' +
  '<rdf:li xml:lang="x-default">AI 创作工坊 Mock 视频反推提示词结果卡片（模拟模板，不解析视频画面，非真实视频理解）</rdf:li>' +
  '</rdf:Alt></dc:description></rdf:Description></rdf:RDF></x:xmpmeta>';

export const VIDEO_PROMPT_CARD_WIDTH = 1080;
export const VIDEO_PROMPT_CARD_HEIGHT = 1440;

const SUBJECTS = ['新品主视觉展示', '门店实景探访', '人物出镜口播', '产品细节特写', '节日促销氛围', '用户使用场景'];
const VISUAL_STYLES = [
  '暖色调、自然光，画面干净通透',
  '高对比、强节奏，适合信息流投放',
  '柔和渐变与极简留白，突出主体',
  '霓虹冷色与科技质感，强调未来感',
  '红金喜庆配色，融入国潮元素',
];
const CAMERAS = [
  '开场缓推近景，中景切换展示细节',
  '手持跟拍开场，定格特写收尾',
  '俯拍全景开场，平视特写推进',
  '环绕运镜展示主体，快速切镜保持节奏',
];
const RHYTHMS = [
  '每 1.5–2 秒一次硬切，开场 1 秒抓注意力',
  '前快后慢，结尾定格约 0.8 秒',
  '三段式节奏：痛点引入、卖点展示、行动号召',
];
const OPENINGS = [
  '用一句简短提问或强对比画面抓住注意力',
  '先给出结果或惊喜画面，再回溯原因',
  '特写产品/场景细节，配合简短字幕点题',
];
const BODIES = [
  '分点展示 2–3 个核心卖点，每点配一个画面证据',
  '用前后对比或使用过程证明效果',
  '围绕一个主卖点展开，配合字幕强化记忆点',
];
const ENDINGS = [
  '回到产品全景并给出行动号召（如“点击下方链接了解更多”）',
  '定格关键信息并提示限时活动（需按真实活动填写）',
  '以品牌/门店标识收尾，字幕重复核心卖点',
];
const PURPOSE_HINTS: Record<string, string> = {
  'text-to-video': '适合作为文生视频的画面描述',
  'image-to-video': '适合作为图生视频的镜头运动描述（参考图需另选）',
  remix: '适合作为混剪脚本的结构参考（素材需自行准备）',
};
const FOCUS_TIPS: Record<string, string> = {
  shot: '镜头与画面：优先补充主体、景别、光线与色彩关键词；如需真实画面细节，请人工核对原视频。',
  rhythm: '节奏与剪辑：按镜头数拆分时长，确认每个镜头只承担一个信息点；切点可对齐鼓点或字幕切换。',
  script: '口播文案：按“开场提问 → 卖点证据 → 行动号召”三段撰写，单句不超过 20 字，字幕与口播同步。',
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '大小未知';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function hashSeed(key: string): number {
  return createHash('sha256').update(key).digest().readUInt32BE(0);
}

/** 生成确定性的结构化提示词模板文本（同一视频 + 选项 → 同一文本；不解析视频内容） */
export function buildReversePromptText(
  reference: { originalName: string; mimeType: string; sizeBytes: number; durationMs?: number | null },
  purpose: string,
  focus: string,
  seed: number,
): { text: string; shotCount: number; totalSeconds: number; estimatedDuration: boolean } {
  const pick = <T>(list: readonly T[], salt: number): T => list[(seed >>> (salt * 3)) % list.length] ?? list[0]!;
  const subject = pick(SUBJECTS, 1);
  const visualStyle = pick(VISUAL_STYLES, 2);
  const camera = pick(CAMERAS, 3);
  const rhythm = pick(RHYTHMS, 4);
  const opening = pick(OPENINGS, 5);
  const body = pick(BODIES, 6);
  const ending = pick(ENDINGS, 7);
  const shotCount = 3 + (seed % 3);
  const purposeLabel = promptPurposeLabel(purpose);
  const focusLabel = promptFocusLabel(focus);
  const estimatedDuration = !reference.durationMs || reference.durationMs <= 0;
  const totalSeconds = estimatedDuration ? 8 + (seed % 8) : Math.max(3, Math.round((reference.durationMs ?? 0) / 1000));
  const openEnd = Math.max(1, Math.round(totalSeconds * 0.25));
  const bodyEnd = Math.max(openEnd + 1, Math.round(totalSeconds * 0.78));
  const sourceInfo = `${reference.originalName}（${reference.mimeType}，${formatBytes(reference.sizeBytes)}${estimatedDuration ? '，时长未解析，按约 ' + totalSeconds + ' 秒示意' : '，时长约 ' + totalSeconds + ' 秒'}）`;
  const purposeHint = PURPOSE_HINTS[purpose] ?? PURPOSE_HINTS['text-to-video']!;
  const focusTip = FOCUS_TIPS[focus] ?? FOCUS_TIPS.shot!;
  const promptLine =
    focus === 'script'
      ? `${subject}，${visualStyle}；${camera}；共 ${shotCount} 个镜头，${rhythm}；口播按“提问 → 卖点 → 行动号召”展开。${purposeHint}。`
      : `${subject}，${visualStyle}；${camera}；共 ${shotCount} 个镜头，${rhythm}。${purposeHint}。`;

  const text = [
    '【模拟反推｜非真实视频理解，不解析视频画面内容】',
    `来源视频：${sourceInfo}`,
    `复用目标：${purposeLabel} · 分析重点：${focusLabel}`,
    '',
    '提示词（可直接复制，请按实际视频修改）：',
    promptLine,
    '',
    '结构拆解：',
    `1. 开场（约 0–${openEnd} 秒）：${opening}`,
    `2. 主体（约 ${openEnd}–${bodyEnd} 秒）：${body}${focus === 'script' ? '；口播逐条对应字幕，关键卖点重复一次' : ''}`,
    `3. 结尾（约 ${bodyEnd}–${totalSeconds} 秒）：${ending}`,
    `补充建议：${focusTip}`,
    '※ 本内容由本地程序按文件信息与选项生成，未分析视频画面、音频或字幕，不代表真实视频理解结果。',
  ].join('\n');
  return { text, shotCount, totalSeconds, estimatedDuration };
}

interface CardLayout {
  width: number;
  height: number;
  margin: number;
  cardX: number;
  cardY: number;
  cardW: number;
  cardPadX: number;
  cardPadY: number;
  textFont: number;
  lineHeight: number;
  maxLines: number;
}

const CARD_LAYOUT: CardLayout = (() => {
  const width = VIDEO_PROMPT_CARD_WIDTH;
  const height = VIDEO_PROMPT_CARD_HEIGHT;
  const margin = 56;
  const cardPadX = 40;
  const cardPadY = 38;
  const textFont = 26;
  const lineHeight = 40;
  const cardY = 250;
  const cardMaxBottom = 1330;
  const maxLines = Math.floor((cardMaxBottom - cardY - cardPadY * 2) / lineHeight);
  return {
    width,
    height,
    margin,
    cardX: margin,
    cardY,
    cardW: width - margin * 2,
    cardPadX,
    cardPadY,
    textFont,
    lineHeight,
    maxLines,
  };
})();

function wrapCardText(text: string, unitsPerLine: number, maxLines: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (out.length >= maxLines) {
      break;
    }
    if (paragraph.trim() === '') {
      out.push('');
      continue;
    }
    const lines = wrapText(paragraph, unitsPerLine, maxLines - out.length);
    out.push(...lines);
  }
  if (out.length > maxLines) {
    out.length = maxLines;
  }
  if (out.length > 0) {
    const sourceLines = text.split('\n').flatMap((p) => (p.trim() === '' ? [''] : wrapText(p, unitsPerLine, 100)));
    if (sourceLines.length > maxLines) {
      const last = out[maxLines - 1] ?? '';
      out[maxLines - 1] = `${Array.from(last).slice(0, -1).join('')}…`;
    }
  }
  return out;
}

function buildCardSvg(layout: CardLayout, info: { title: string; subtitle: string; lines: string[]; seed: number }): string {
  const { width: W, height: H, margin, cardX, cardY, cardW, cardPadX, cardPadY, textFont, lineHeight } = layout;
  const unit = Math.min(W, H);
  const rand = seededRandom(info.seed);
  const circles = Array.from({ length: 4 }, () => {
    const x = Math.round(W * (0.08 + rand() * 0.84));
    const y = Math.round(H * (0.04 + rand() * 0.5));
    const r = Math.round(unit * (0.12 + rand() * 0.18));
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="#FFFFFF" fill-opacity="${(0.05 + rand() * 0.07).toFixed(2)}"/>`;
  }).join('');
  const linesHeight = info.lines.length * lineHeight;
  const cardH = cardPadY * 2 + linesHeight;
  const unitsPerLine = Math.max(10, Math.floor((cardW - cardPadX * 2) / (textFont * 1.02)));
  const textSvg = info.lines
    .map((line, index) => {
      if (line === '') {
        return '';
      }
      const isHeader = line.startsWith('【模拟反推');
      const isSection = /^(提示词|结构拆解|补充建议)/.test(line);
      const fill = isHeader ? '#4338CA' : isSection ? '#1E1B4B' : '#334155';
      const weight = isHeader || isSection ? '800' : '500';
      return `<text x="${cardX + cardPadX}" y="${cardY + cardPadY + Math.round(textFont * 0.95) + index * lineHeight}" font-family="${FONT_STACK}" font-size="${textFont}" font-weight="${weight}" fill="${fill}">${escapeXml(line)}</text>`;
    })
    .join('');
  const badgeFont = 26;
  const badgeW = 232;
  const badgeH = 52;
  const titleSize = 46;
  const subSize = 25;
  const watermarkFont = 46;
  const watermarkW = Math.round(W * 0.84);
  const watermarkH = 96;
  const wmY = cardY + Math.round(cardH * 0.55) - Math.round(watermarkH / 2);
  const cx = Math.round(W / 2);
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#3730A3"/>
    <stop offset="1" stop-color="#7C3AED"/>
  </linearGradient>
</defs>
<rect width="100%" height="100%" fill="url(#bg)"/>
${circles}
<rect x="${margin}" y="${margin - 16}" width="${badgeW}" height="${badgeH}" rx="${Math.round(badgeH / 2)}" fill="#0B1020" fill-opacity="0.45"/>
<text x="${margin + Math.round(badgeW / 2)}" y="${margin - 16 + Math.round(badgeH * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${badgeFont}" font-weight="700" fill="#FFFFFF">演示结果 · DEMO</text>
<text x="${W - margin}" y="${margin - 16 + Math.round(badgeH * 0.68)}" text-anchor="end" font-family="${FONT_STACK}" font-size="${subSize}" font-weight="600" fill="#FFFFFF" fill-opacity="0.86">Mock · 非真实视频理解</text>
<text x="${margin}" y="${margin + 92}" font-family="${FONT_STACK}" font-size="${titleSize}" font-weight="800" fill="#FFFFFF">${escapeXml(info.title)}</text>
<text x="${margin}" y="${margin + 136}" font-family="${FONT_STACK}" font-size="${subSize}" font-weight="600" fill="#FFFFFF" fill-opacity="0.85">${escapeXml(info.subtitle)}</text>
<rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="28" fill="#FFFFFF" fill-opacity="0.94"/>
<text x="${cardX + cardPadX}" y="${cardY - 14}" font-family="${FONT_STACK}" font-size="${subSize}" font-weight="600" fill="#FFFFFF" fill-opacity="0.8">结果卡片 · 结构化提示词模板（${unitsPerLine} 字/行自动折行）</text>
${textSvg}
<g transform="rotate(-14 ${cx} ${wmY + Math.round(watermarkH / 2)})">
  <rect x="${Math.round((W - watermarkW) / 2)}" y="${wmY}" width="${watermarkW}" height="${watermarkH}" rx="${Math.round(watermarkH * 0.18)}" fill="#0B1020" fill-opacity="0.2"/>
  <text x="${cx}" y="${wmY + Math.round(watermarkH * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${watermarkFont}" font-weight="800" fill="#FFFFFF" fill-opacity="0.8">${VIDEO_PROMPT_WATERMARK_TEXT}</text>
</g>
<text x="${margin}" y="${H - 34}" font-family="${FONT_STACK}" font-size="${Math.max(14, 22)}" fill="#FFFFFF" fill-opacity="0.82">AI 创作工坊 · 视频反推提示词 · Mock 演示（不解析视频画面、音频或字幕内容）</text>
</svg>`;
}

/**
 * Mock 视频反推提示词 Provider：不读取视频内容（不调用任何外部服务），仅根据视频文件信息与所选选项
 * 生成确定性的结构化提示词模板（写入结果 textContent）并渲染结果卡片 PNG：
 * - 可见水印：“演示结果 · DEMO”徽标 + 斜向“演示结果 · MOCK · 非真实视频理解”水印条 + 页脚说明
 * - 文件元数据：EXIF（ImageDescription/Software/Artist/Copyright）与 XMP（dc:description）标明 Mock 模拟反推
 * - 输出 PNG（1080×1440）与 WebP 缩略图（最长边 480px）
 */
export class MockVideoPromptProvider implements VideoPromptProvider {
  readonly key = MOCK_VIDEO_PROMPT_PROVIDER_KEY;
  readonly mode = 'MOCK' as const;

  constructor(private readonly storage: StorageProvider) {}

  isConfigured(): boolean {
    return this.storage.isConfigured();
  }

  missingConfig(): string[] {
    return this.storage.missingConfig();
  }

  async generate(request: VideoPromptRequest, context: VideoPromptContext): Promise<JobResultArtifact[]> {
    const { job, signal, reportProgress } = context;
    const baseKey = `workspaces/${job.workspaceId}/results/${job.id}/1`;
    const storageKey = `${baseKey}/result.png`;
    const thumbnailKey = `${baseKey}/thumbnail.webp`;
    const written: string[] = [];

    try {
      throwIfAborted(signal);
      await reportProgress(8, '已读取视频文件信息与选项，准备生成结构化提示词模板（模拟）');

      const seed = hashSeed(`${request.reference.originalName}|${request.reference.mimeType}|${request.reference.sizeBytes}|${request.purpose}|${request.focus}`);
      const built = buildReversePromptText(request.reference, request.purpose, request.focus, seed);
      throwIfAborted(signal);
      await reportProgress(35, '已生成结构化提示词模板（模拟，不解析视频内容），正在渲染结果卡片');

      const layout = CARD_LAYOUT;
      const unitsPerLine = Math.max(10, Math.floor((layout.cardW - layout.cardPadX * 2) / (layout.textFont * 1.02)));
      const lines = wrapCardText(built.text, unitsPerLine, layout.maxLines);
      const svg = buildCardSvg(layout, {
        title: '视频反推提示词 · 模拟模板',
        subtitle: `复用目标：${promptPurposeLabel(request.purpose)} · 分析重点：${promptFocusLabel(request.focus)} · 示意镜头数：${built.shotCount}`,
        lines,
        seed,
      });
      const composed = await sharp(Buffer.from(svg), { limitInputPixels: 268_402_689 }).png().toBuffer();
      throwIfAborted(signal);
      await reportProgress(70, '结果卡片已渲染，正在写入水印元数据与缩略图');

      const png = await sharp(composed)
        .png({ compressionLevel: 9 })
        .withExif({
          IFD0: {
            ImageDescription: VIDEO_PROMPT_EXIF_DESCRIPTION,
            Software: 'mfaa-mock-video-prompt-provider',
            Artist: 'AI 创作工坊 Demo',
            Copyright: '演示结果（Mock），非真实视频理解',
          },
        })
        .withXmp(XMP_METADATA)
        .toBuffer();
      const thumbnail = await renderWebpPoster(png);
      throwIfAborted(signal);

      await this.storage.putBuffer(storageKey, png, 'image/png');
      written.push(storageKey);
      await this.storage.putBuffer(thumbnailKey, thumbnail, 'image/webp');
      written.push(thumbnailKey);
      await reportProgress(98, '演示结果已写入，等待落库');

      return [
        {
          resultType: 'TEXT',
          storageKey,
          thumbnailKey,
          mimeType: 'image/png',
          width: layout.width,
          height: layout.height,
          durationMs: null,
          textContent: built.text,
          isDemo: true,
          meta: {
            mock: true,
            watermark: true,
            provider: this.key,
            purpose: request.purpose,
            focus: request.focus,
            templateSeed: seed,
            textLength: Array.from(built.text).length,
            shotCount: built.shotCount,
            estimatedDuration: built.estimatedDuration,
            sourceMimeType: request.reference.mimeType,
            sourceSizeBytes: request.reference.sizeBytes,
          },
        },
      ];
    } catch (error) {
      for (const key of written) {
        await this.storage.delete(key).catch(() => undefined);
      }
      throw error;
    }
  }
}
