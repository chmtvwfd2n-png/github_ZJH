import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import type { Writable } from 'node:stream';

import sharp from 'sharp';

const requireFromHere = createRequire(import.meta.url);

export const VIDEO_FONT_STACK = "'Microsoft YaHei','PingFang SC','Noto Sans CJK SC','Noto Sans SC','WenQuanYi Micro Hei',sans-serif";

/** Mock 视频统一输出帧率（本地 raw RGBA → H.264 编码，控制合成耗时与体积） */
export const MOCK_VIDEO_FPS = 12;

/** 解析本地 ffmpeg 可执行文件：优先 FFMPEG_PATH，其次 @ffmpeg-installer/ffmpeg 随包二进制；不可用时返回 null */
export function resolveFfmpegPath(env: NodeJS.ProcessEnv = process.env): string | null {
  const override = env.FFMPEG_PATH?.trim();
  if (override) {
    return override;
  }
  try {
    const installer = requireFromHere('@ffmpeg-installer/ffmpeg') as { path?: unknown };
    return typeof installer?.path === 'string' && installer.path.length > 0 ? installer.path : null;
  } catch {
    return null;
  }
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 确定性 PRNG（mulberry32）：同一任务的演示视频画面保持一致，便于复现与测试 */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function charUnits(char: string): number {
  return char.charCodeAt(0) > 0x2e80 ? 1 : 0.56;
}

/** 中文避头标点：折行时允许悬挂在行尾，避免出现在行首 */
const NO_LINE_START = new Set(['，', '。', '！', '？', '、', '；', '：', '）', '》', '」', '』', '”', '’', '…', '·', ',', '.', '!', '?', ';', ':']);

/** 按字符宽度估算折行（中文约 1 个单位宽，英文数字约 0.56），最多 maxLines 行，超出以省略号结尾 */
export function wrapText(text: string, maxUnitsPerLine: number, maxLines: number): string[] {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  const lines: string[] = [];
  let current = '';
  let units = 0;
  for (const char of chars) {
    const w = charUnits(char);
    if (units + w > maxUnitsPerLine && current.length > 0) {
      if (NO_LINE_START.has(char)) {
        // 避头标点悬挂在行尾，随后立即换行
        current += char;
        lines.push(current);
        current = '';
        units = 0;
        if (lines.length === maxLines) {
          const last = lines[maxLines - 1] ?? '';
          const trimmed = Array.from(last).slice(0, -1).join('');
          lines[maxLines - 1] = `${trimmed}…`;
          return lines;
        }
        continue;
      }
      lines.push(current);
      current = '';
      units = 0;
      if (lines.length === maxLines) {
        const last = lines[maxLines - 1] ?? '';
        const trimmed = Array.from(last).slice(0, -1).join('');
        lines[maxLines - 1] = `${trimmed}…`;
        return lines;
      }
    }
    current += char;
    units += w;
  }
  if (current.length > 0) {
    lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

/** 用 sharp 把 SVG 渲染为指定宽高的 RGBA 原始像素（不透明或带透明度图层） */
export async function renderLayerRgba(svg: string, width: number, height: number): Promise<Buffer> {
  const { data, info } = await sharp(Buffer.from(svg), { limitInputPixels: 268_402_689 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.width !== width || info.height !== height || info.channels !== 4) {
    throw new Error('演示画布渲染尺寸不符合预期');
  }
  return data;
}

/** 将 RGBA 图层（带透明度）叠加到不透明背景上：dst = src * a + dst * (1 - a) */
export function blendOver(
  dst: Buffer,
  src: Buffer,
  dstWidth: number,
  dstHeight: number,
  srcWidth: number,
  srcHeight: number,
  x: number,
  y: number,
): void {
  for (let row = 0; row < srcHeight; row += 1) {
    const dy = y + row;
    if (dy < 0 || dy >= dstHeight) {
      continue;
    }
    let di = (dy * dstWidth + x) * 4;
    let si = row * srcWidth * 4;
    for (let col = 0; col < srcWidth; col += 1, di += 4, si += 4) {
      const a = src[si + 3]!;
      if (a === 0) {
        continue;
      }
      if (a === 255) {
        dst[di] = src[si]!;
        dst[di + 1] = src[si + 1]!;
        dst[di + 2] = src[si + 2]!;
        continue;
      }
      const inv = 255 - a;
      dst[di] = (src[si]! * a + dst[di]! * inv) / 255;
      dst[di + 1] = (src[si + 1]! * a + dst[di + 1]! * inv) / 255;
      dst[di + 2] = (src[si + 2]! * a + dst[di + 2]! * inv) / 255;
    }
  }
}

/** 在 RGBA 画面上叠加一个半透明纯色矩形（进度条 / 动态装饰块 / 波形条） */
export function fillRectAlpha(
  dst: Buffer,
  dstWidth: number,
  dstHeight: number,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
): void {
  const a = Math.max(0, Math.min(1, alpha));
  const inv = 1 - a;
  const sr = r * a;
  const sg = g * a;
  const sb = b * a;
  const startX = Math.max(0, x);
  const endX = Math.min(dstWidth, x + w);
  const startY = Math.max(0, y);
  const endY = Math.min(dstHeight, y + h);
  for (let row = startY; row < endY; row += 1) {
    let di = (row * dstWidth + startX) * 4;
    for (let col = startX; col < endX; col += 1, di += 4) {
      dst[di] = sr + dst[di]! * inv;
      dst[di + 1] = sg + dst[di + 1]! * inv;
      dst[di + 2] = sb + dst[di + 2]! * inv;
    }
  }
}

/** 线性插值两帧不透明 RGBA 画面（用于参考图镜头运动关键帧之间的平滑过渡）：out = a*(1-t) + b*t */
export function lerpFrame(a: Buffer, b: Buffer, t: number): Buffer {
  if (t <= 0) {
    return Buffer.from(a);
  }
  if (t >= 1) {
    return Buffer.from(b);
  }
  const out = Buffer.allocUnsafe(a.length);
  const inv = 1 - t;
  for (let i = 0; i < a.length; i += 4) {
    out[i] = a[i]! * inv + b[i]! * t;
    out[i + 1] = a[i + 1]! * inv + b[i + 1]! * t;
    out[i + 2] = a[i + 2]! * inv + b[i + 2]! * t;
    out[i + 3] = 255;
  }
  return out;
}

/**
 * 从源图生成一帧按目标比例 cover 裁剪并施加缩放/平移的 RGBA 画面（图片素材的镜头运动示意）：
 * zoom 为目标放大倍数（≥1），panX / panY 为放大后在可移动范围内的位置（0–1）。
 */
export async function renderCoverVariant(
  source: Buffer,
  width: number,
  height: number,
  zoom: number,
  panX: number,
  panY: number,
): Promise<Buffer> {
  const safeZoom = Math.max(1, zoom);
  const zoomedW = Math.round(width * safeZoom);
  const zoomedH = Math.round(height * safeZoom);
  const left = Math.round(Math.max(0, zoomedW - width) * Math.max(0, Math.min(1, panX)));
  const top = Math.round(Math.max(0, zoomedH - height) * Math.max(0, Math.min(1, panY)));
  const { data, info } = await sharp(source, { limitInputPixels: 268_402_689 })
    .rotate()
    .resize({ width: zoomedW, height: zoomedH, fit: 'cover', position: 'attention' })
    .extract({ left, top, width, height })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.width !== width || info.height !== height) {
    throw new Error('素材画面渲染尺寸不符合预期');
  }
  return data;
}

export function writeChunk(stdin: Writable, chunk: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = (): void => {
      stdin.off('drain', onDrain);
      stdin.off('error', onError);
      stdin.off('close', onClose);
    };
    const onDrain = (): void => {
      cleanup();
      resolve();
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    const onClose = (): void => {
      cleanup();
      reject(new Error('视频编码进程提前退出'));
    };
    if (stdin.write(chunk)) {
      resolve();
      return;
    }
    stdin.once('drain', onDrain);
    stdin.once('error', onError);
    stdin.once('close', onClose);
  });
}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error('任务已中止');
  }
}

/** 由 PNG 生成最长边 480px 的 WebP 封面（结果缩略图 / 作品封面） */
export async function renderWebpPoster(png: Buffer): Promise<Buffer> {
  return sharp(png)
    .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();
}

export interface MockVideoMetadata {
  title: string;
  artist: string;
  comment: string;
  description: string;
  copyright: string;
}

export interface EncodeRgbaFramesOptions {
  ffmpegPath: string;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  /** MP4 输出路径（临时目录内） */
  outPath: string;
  metadata: MockVideoMetadata;
  signal: AbortSignal;
  /** 返回第 frame 帧的 RGBA 原始像素（width × height × 4 字节） */
  renderFrame(frame: number): Buffer;
}

/**
 * 将逐帧 RGBA 画面通过管道交给本地 ffmpeg，编码为 H.264 / yuv420p / main profile / +faststart 的 MP4（无音轨）。
 * 失败或中止时终止编码进程并抛出错误；临时文件清理由调用方负责。
 */
export async function encodeRgbaFrames(options: EncodeRgbaFramesOptions): Promise<void> {
  const { ffmpegPath, width, height, fps, totalFrames, outPath, metadata, signal, renderFrame } = options;
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-s',
    `${width}x${height}`,
    '-r',
    String(fps),
    '-i',
    'pipe:0',
    '-an',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '27',
    '-pix_fmt',
    'yuv420p',
    '-profile:v',
    'main',
    '-movflags',
    '+faststart',
    '-metadata',
    `title=${metadata.title}`,
    '-metadata',
    `artist=${metadata.artist}`,
    '-metadata',
    `comment=${metadata.comment}`,
    '-metadata',
    `description=${metadata.description}`,
    '-metadata',
    `copyright=${metadata.copyright}`,
    outPath,
  ];
  const ffmpeg = spawn(ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  ffmpeg.stderr.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-2000);
  });
  const exited = new Promise<number>((resolve, reject) => {
    ffmpeg.once('error', reject);
    ffmpeg.once('close', (code) => resolve(code ?? -1));
  });

  try {
    for (let frame = 0; frame < totalFrames; frame += 1) {
      throwIfAborted(signal);
      await writeChunk(ffmpeg.stdin, renderFrame(frame));
    }
    ffmpeg.stdin.end();
  } catch (error) {
    ffmpeg.kill();
    await exited.catch(() => undefined);
    throw error;
  }

  const exitCode = await exited;
  if (exitCode !== 0) {
    throw new Error(`演示视频编码失败（ffmpeg 退出码 ${exitCode}）${stderr ? `：${stderr.slice(-300)}` : ''}`);
  }
}
