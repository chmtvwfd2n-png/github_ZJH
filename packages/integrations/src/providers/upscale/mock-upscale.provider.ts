import { upscaleTargetSize } from '@mfaa/contracts';
import {
  JobPermanentError,
  MOCK_UPSCALE_PROVIDER_KEY,
  type JobResultArtifact,
  type StorageProvider,
  type UpscaleGenerationContext,
  type UpscaleGenerationProvider,
  type UpscaleGenerationRequest,
} from '@mfaa/core';
import sharp from 'sharp';

/** 可见水印与元数据文案：必须如实标注为本地程序放大，不冒充 AI 超分 */
export const UPSCALE_WATERMARK_TEXT = '演示生成 · MOCK · 本地放大非 AI 超分';
export const UPSCALE_EXIF_DESCRIPTION = 'AI 创作工坊 Mock 高清修复演示图（本地程序 Lanczos3 放大与锐化，非 AI 超分）';
const XMP_METADATA =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  '<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:description><rdf:Alt>' +
  '<rdf:li xml:lang="x-default">AI 创作工坊 Mock 高清修复演示图（本地程序 Lanczos3 放大与锐化，非 AI 超分）</rdf:li>' +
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

function buildOverlaySvg(options: { width: number; height: number; factor: number; sharpen: number; scale: number; capped: boolean }): string {
  const { width: W, height: H, factor, sharpen, scale, capped } = options;
  const unit = Math.min(W, H);
  const margin = Math.round(W * 0.035);
  const badgeFont = Math.max(14, Math.round(unit * 0.032));
  const badgeW = Math.round(badgeFont * 8.4);
  const badgeH = Math.round(badgeFont * 1.9);
  const watermarkFont = Math.max(16, Math.round(unit * 0.048));
  const watermarkW = Math.round(W * 0.78);
  const watermarkH = Math.round(unit * 0.11);
  const footerSize = Math.max(12, Math.round(unit * 0.024));
  const footerY = H - Math.round(margin * 0.8);
  const footerText = `AI 创作工坊 · 高清修复 Mock · ${capped ? `${factor}× 请求（长边上限截断为 ${scale}×）` : `${factor}×`} 本地放大与锐化（非 AI 超分）`;
  const cx = Math.round(W / 2);
  const cy = Math.round(H / 2);
  const wmY = cy - Math.round(watermarkH / 2);

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
<rect x="${margin}" y="${margin}" width="${badgeW}" height="${badgeH}" rx="${Math.round(badgeH / 2)}" fill="#0B1020" fill-opacity="0.5"/>
<text x="${margin + Math.round(badgeW / 2)}" y="${margin + Math.round(badgeH * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${badgeFont}" font-weight="700" fill="#FFFFFF">演示生成 · DEMO</text>
<g transform="rotate(-16 ${cx} ${cy})">
  <rect x="${Math.round((W - watermarkW) / 2)}" y="${wmY}" width="${watermarkW}" height="${watermarkH}" rx="${Math.round(watermarkH * 0.18)}" fill="#0B1020" fill-opacity="0.34"/>
  <text x="${cx}" y="${wmY + Math.round(watermarkH * 0.68)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${watermarkFont}" font-weight="800" fill="#FFFFFF" fill-opacity="0.9">${UPSCALE_WATERMARK_TEXT}</text>
</g>
<text x="${margin}" y="${footerY}" font-family="${FONT_STACK}" font-size="${footerSize}" font-weight="600" fill="#FFFFFF" fill-opacity="0.92" stroke="#0B1020" stroke-opacity="0.55" stroke-width="${Math.max(1, Math.round(footerSize * 0.14))}" paint-order="stroke">${escapeXml(`${footerText}${sharpen > 0 ? ` · 锐化 ${sharpen.toFixed(2)}` : ' · 不锐化'}`)}</text>
</svg>`;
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
 * Mock 高清修复 Provider：用 sharp 在本地做 Lanczos3 重采样放大与可选锐化（不调用任何外部服务）：
 * - 输出尺寸由 upscaleTargetSize 计算（2× / 4×；长边超过 4096 时等比截断）
 * - 锐化强度 0–1 映射到 sharp sharpen 的 sigma（0.5 + sharpen × 1.5；0 表示不锐化）
 * - 可见水印：“演示生成 · DEMO”徽标 + 斜向“演示生成 · MOCK · 本地放大非 AI 超分”水印条 + 页脚说明
 * - 文件元数据：EXIF（ImageDescription/Software/Artist/Copyright）与 XMP（dc:description）标明 Mock 本地放大
 * - 输出 PNG 与 WebP 缩略图（最长边 480px）；不是 AI 超分，不会补出真实细节
 */
export class MockUpscaleProvider implements UpscaleGenerationProvider {
  readonly key = MOCK_UPSCALE_PROVIDER_KEY;
  readonly mode = 'MOCK' as const;

  constructor(private readonly storage: StorageProvider) {}

  isConfigured(): boolean {
    return this.storage.isConfigured();
  }

  missingConfig(): string[] {
    return this.storage.missingConfig();
  }

  async generate(request: UpscaleGenerationRequest, context: UpscaleGenerationContext): Promise<JobResultArtifact[]> {
    const { job, signal, reportProgress } = context;
    const baseKey = `workspaces/${job.workspaceId}/results/${job.id}/1`;
    const storageKey = `${baseKey}/result.png`;
    const thumbnailKey = `${baseKey}/thumbnail.webp`;
    const written: string[] = [];

    try {
      throwIfAborted(signal);
      await reportProgress(8, '已读取放大倍数与锐化参数，准备本地放大（模拟）');

      let source: Buffer;
      try {
        source = await this.storage.getBuffer(request.reference.storageKey);
      } catch {
        throw new JobPermanentError('REFERENCE_IMAGE_NOT_FOUND', '图片不存在或已被删除，请重新选择要修复的图片');
      }
      const metadata = await sharp(source, { limitInputPixels: 268_402_689 }).metadata();
      if (!metadata.width || !metadata.height) {
        throw new JobPermanentError('REFERENCE_IMAGE_INVALID', '图片无法解析，请重新选择要修复的图片');
      }
      const swapped = (metadata.orientation ?? 1) >= 5;
      const sourceWidth = swapped ? metadata.height : metadata.width;
      const sourceHeight = swapped ? metadata.width : metadata.height;
      const target = upscaleTargetSize(sourceWidth, sourceHeight, request.factor);
      throwIfAborted(signal);
      await reportProgress(30, `正在本地放大（Lanczos3）：${sourceWidth}×${sourceHeight} → ${target.width}×${target.height}`);

      const sharpen = Math.max(0, Math.min(1, request.sharpen));
      let pipeline = sharp(source, { limitInputPixels: 268_402_689 })
        .rotate()
        .resize({ width: target.width, height: target.height, fit: 'fill', kernel: 'lanczos3' });
      if (sharpen > 0) {
        pipeline = pipeline.sharpen({ sigma: 0.5 + sharpen * 1.5 });
      }
      const overlaySvg = buildOverlaySvg({
        width: target.width,
        height: target.height,
        factor: request.factor,
        sharpen,
        scale: target.scale,
        capped: target.capped,
      });
      const composed = await pipeline.composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }]).png().toBuffer();
      throwIfAborted(signal);
      await reportProgress(72, '本地放大完成，正在写入水印元数据与缩略图');

      const png = await sharp(composed)
        .png({ compressionLevel: 9 })
        .withExif({
          IFD0: {
            ImageDescription: UPSCALE_EXIF_DESCRIPTION,
            Software: 'mfaa-mock-upscale-provider',
            Artist: 'AI 创作工坊 Demo',
            Copyright: '演示生成（Mock），本地放大非 AI 超分',
          },
        })
        .withXmp(XMP_METADATA)
        .toBuffer();
      const thumbnail = await makeThumbnail(png);
      throwIfAborted(signal);

      await this.storage.putBuffer(storageKey, png, 'image/png');
      written.push(storageKey);
      await this.storage.putBuffer(thumbnailKey, thumbnail, 'image/webp');
      written.push(thumbnailKey);
      await reportProgress(98, '演示结果已写入，等待落库');

      return [
        {
          resultType: 'IMAGE',
          storageKey,
          thumbnailKey,
          mimeType: 'image/png',
          width: target.width,
          height: target.height,
          durationMs: null,
          textContent: null,
          isDemo: true,
          meta: {
            mock: true,
            watermark: true,
            provider: this.key,
            factor: request.factor,
            sharpen,
            kernel: 'lanczos3',
            sourceWidth,
            sourceHeight,
            outputWidth: target.width,
            outputHeight: target.height,
            scale: target.scale,
            capped: target.capped,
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
