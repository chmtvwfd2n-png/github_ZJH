import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

import { Controller, Get, Inject, Param, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AssetService, errors, type StorageDisposition } from '@mfaa/core';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { Public } from '../../common/http';

export interface ByteRange {
  start: number;
  end: number;
}

/** 解析单段 Range 头（bytes=start-end / bytes=start- / bytes=-suffix）；非法或多段返回 null。 */
export function parseRangeHeader(header: string | undefined, total: number): ByteRange | null {
  if (!header || total <= 0) {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) {
    return null;
  }
  const startRaw = match[1] ?? '';
  const endRaw = match[2] ?? '';
  if (!startRaw && !endRaw) {
    return null;
  }
  if (!startRaw) {
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) {
      return null;
    }
    return { start: Math.max(0, total - suffix), end: total - 1 };
  }
  const start = Number(startRaw);
  if (!Number.isFinite(start) || start < 0 || start >= total) {
    return null;
  }
  const end = endRaw ? Math.min(Number(endRaw), total - 1) : total - 1;
  if (!Number.isFinite(end) || end < start) {
    return null;
  }
  return { start, end };
}

/** 生成安全的 Content-Disposition：ASCII 回退名 + RFC 5987 UTF-8 文件名，防止头注入。 */
export function buildContentDisposition(disposition: StorageDisposition, filename: string): string {
  const cleaned = filename.replace(/[\r\n]/g, ' ').trim() || 'download';
  const fallback = cleaned.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_').slice(0, 120) || 'download';
  const encoded = encodeURIComponent(cleaned).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

/**
 * 短时签名文件服务（本地存储适配器）：
 * - token 由 HMAC 签名并带过期时间，无需登录态；被篡改或过期返回 403 SIGNED_URL_INVALID
 * - 支持单段 Range 请求（视频/音频拖动播放），响应私有缓存头与 nosniff
 * - 对象存储适配器不经过此路由，而是由 /assets/:id/content 直接 302 到预签名外链
 */
@ApiTags('files')
@Controller('v1/files')
export class FileController {
  constructor(@Inject(AssetService) private readonly assetService: AssetService) {}

  @Public()
  @Get(':token')
  async serve(
    @Param('token') token: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const file = await this.assetService.resolveSignedToken(token);

    let info: Awaited<ReturnType<typeof stat>>;
    try {
      info = await stat(file.absolutePath);
    } catch {
      throw errors.notFound('文件不存在或已被删除');
    }
    if (!info.isFile()) {
      throw errors.notFound('文件不存在或已被删除');
    }
    const total = info.size;

    reply.header('Content-Type', file.mimeType);
    reply.header('Accept-Ranges', 'bytes');
    reply.header('Cache-Control', 'private, max-age=60');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Content-Disposition', buildContentDisposition(file.disposition, file.filename));

    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const range = parseRangeHeader(rangeHeader, total);
      if (!range) {
        reply.header('Content-Range', `bytes */${total}`);
        reply.status(416).send();
        return;
      }
      reply.header('Content-Range', `bytes ${range.start}-${range.end}/${total}`);
      reply.header('Content-Length', range.end - range.start + 1);
      reply.status(206).send(createReadStream(file.absolutePath, { start: range.start, end: range.end }));
      return;
    }

    reply.header('Content-Length', total);
    reply.status(200).send(createReadStream(file.absolutePath));
  }
}
