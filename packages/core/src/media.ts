import { open } from 'node:fs/promises';

import sharp from 'sharp';

import type { AssetKind } from '@mfaa/contracts';

export interface DetectedMediaType {
  kind: AssetKind;
  mimeType: string;
  ext: string;
  label: string;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const MP4_BRANDS = new Set([
  'isom',
  'iso2',
  'iso3',
  'iso4',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'avc1',
  'M4V ',
  'MSNV',
  'dash',
  'f4v ',
  '3gp4',
  '3gp5',
  '3gp6',
  '3g2a',
]);

function ascii(buffer: Buffer, start: number, length: number): string {
  return buffer.subarray(start, start + length).toString('latin1');
}

/**
 * 通过文件头魔数识别媒体类型，不信任扩展名与客户端声明的 Content-Type。
 * 仅允许图片 JPG/PNG/WebP、音频 MP3/WAV/OGG/M4A、视频 MP4/MOV/WebM；SVG/HTML 等一律拒绝。
 */
export function detectMediaType(head: Buffer): DetectedMediaType | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return { kind: 'IMAGE', mimeType: 'image/jpeg', ext: 'jpg', label: 'JPG 图片' };
  }
  if (head.length >= 8 && head.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { kind: 'IMAGE', mimeType: 'image/png', ext: 'png', label: 'PNG 图片' };
  }
  if (head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP') {
    return { kind: 'IMAGE', mimeType: 'image/webp', ext: 'webp', label: 'WebP 图片' };
  }
  if (head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WAVE') {
    return { kind: 'AUDIO', mimeType: 'audio/wav', ext: 'wav', label: 'WAV 音频' };
  }
  if (head.length >= 4 && ascii(head, 0, 4) === 'OggS') {
    return { kind: 'AUDIO', mimeType: 'audio/ogg', ext: 'ogg', label: 'OGG 音频' };
  }
  if (head.length >= 3 && ascii(head, 0, 3) === 'ID3') {
    return { kind: 'AUDIO', mimeType: 'audio/mpeg', ext: 'mp3', label: 'MP3 音频' };
  }
  if (head.length >= 4) {
    const b0 = head[0] ?? 0;
    const b1 = head[1] ?? 0;
    // MPEG 音频帧同步：11 位全 1，且 layer 位不为保留值 00
    if (b0 === 0xff && (b1 & 0xe0) === 0xe0 && (b1 & 0x06) !== 0x00) {
      return { kind: 'AUDIO', mimeType: 'audio/mpeg', ext: 'mp3', label: 'MP3 音频' };
    }
  }
  if (head.length >= 12 && ascii(head, 4, 4) === 'ftyp') {
    const brand = ascii(head, 8, 4);
    if (brand === 'M4A ') {
      return { kind: 'AUDIO', mimeType: 'audio/mp4', ext: 'm4a', label: 'M4A 音频' };
    }
    if (brand === 'qt  ') {
      return { kind: 'VIDEO', mimeType: 'video/quicktime', ext: 'mov', label: 'MOV 视频' };
    }
    if (MP4_BRANDS.has(brand)) {
      return { kind: 'VIDEO', mimeType: 'video/mp4', ext: 'mp4', label: 'MP4 视频' };
    }
  }
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return { kind: 'VIDEO', mimeType: 'video/webm', ext: 'webm', label: 'WebM 视频' };
  }
  return null;
}

export function mediaFamilyForKind(kind: AssetKind): 'image' | 'audio' | 'video' {
  switch (kind) {
    case 'IMAGE':
      return 'image';
    case 'AUDIO':
      return 'audio';
    case 'VIDEO':
      return 'video';
  }
}

/** 从声明的 MIME 提取大类；application/octet-stream 或空值返回 null（忽略，以魔数为准）。 */
export function declaredMimeFamily(mimeType: string | undefined | null): 'image' | 'audio' | 'video' | null {
  if (!mimeType) {
    return null;
  }
  const normalized = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (normalized.startsWith('image/')) {
    return 'image';
  }
  if (normalized.startsWith('audio/')) {
    return 'audio';
  }
  if (normalized.startsWith('video/')) {
    return 'video';
  }
  return null;
}

export const ALLOWED_MEDIA_HINT = '图片 JPG/PNG/WebP、音频 MP3/WAV/OGG/M4A、视频 MP4/MOV/WebM';

/** 仅读取文件头部若干字节用于魔数识别，避免把大文件整块读入内存。 */
export async function readFileHead(filePath: string, length = 64): Promise<Buffer> {
  const handle = await open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

export interface ProcessedImage {
  width: number;
  height: number;
  thumbnail: Buffer;
}

/** 校验图片可解析并提取尺寸，同时生成 WebP 缩略图（最长边 480px，不放大）。 */
export async function processImageFile(filePath: string): Promise<ProcessedImage> {
  const image = sharp(filePath, { failOn: 'error', limitInputPixels: 268_402_689 });
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error('图片缺少有效尺寸');
  }
  const thumbnail = await image
    .clone()
    .rotate()
    .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();
  if (thumbnail.length === 0) {
    throw new Error('缩略图生成失败');
  }
  return { width: metadata.width, height: metadata.height, thumbnail };
}

/** 仅保留文件名本身（去除路径与控制字符），限制 120 字符；真实存储格式由魔数决定。 */
export function sanitizeOriginalName(raw: string | undefined | null): string {
  if (!raw) {
    return '未命名素材';
  }
  const withoutPath = raw.replace(/\\/g, '/').split('/').pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = withoutPath.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return Array.from(cleaned).slice(0, 120).join('') || '未命名素材';
}
