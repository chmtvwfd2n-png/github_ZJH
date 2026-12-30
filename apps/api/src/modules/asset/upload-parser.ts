import { createWriteStream } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';

import { ERROR_CODES, assetCategorySchema, type AssetCategory } from '@mfaa/contracts';
import { AppError, errors, normalizeAssetTags, type UploadAssetInput } from '@mfaa/core';
import type { FastifyRequest } from 'fastify';

import type { AppConfig } from '../../config';

function hasCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  );
}

function tooLargeError(config: AppConfig): AppError {
  const limitMb = Math.round(config.maxUploadBytes / (1024 * 1024));
  return new AppError(ERROR_CODES.ASSET_TOO_LARGE, 413, `文件大小超过系统允许的最大值（${limitMb} MB）`);
}

/**
 * 解析单文件 multipart 上传：
 * - 文件流式写入临时目录（不整块读入内存），字段名必须为 file，每次仅允许 1 个文件
 * - 可选字段：category（素材分类）、tags（逗号分隔，最多 10 个）
 * - 返回的 tempPath 由调用方在 finally 中删除
 */
export async function parseAssetUpload(req: FastifyRequest, config: AppConfig): Promise<UploadAssetInput> {
  if (!req.isMultipart()) {
    throw errors.validation('请使用 multipart/form-data 上传文件（文件字段名为 file）');
  }

  const fields: Record<string, string> = {};
  let tempPath: string | null = null;
  let originalName = '';
  let declaredMimeType: string | undefined;
  let sizeBytes = 0;
  let fileCount = 0;

  try {
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        fileCount += 1;
        if (part.fieldname !== 'file') {
          part.file.resume();
          throw errors.validation('文件字段名必须为 file');
        }
        if (fileCount > 1) {
          part.file.resume();
          throw errors.validation('每次只能上传一个文件（批量上传请由前端逐个提交）');
        }

        await mkdir(config.uploadTmpDir, { recursive: true });
        const target = path.join(config.uploadTmpDir, `upload-${randomUUID()}.part`);
        try {
          await pipeline(part.file, createWriteStream(target));
        } catch (error) {
          await rm(target, { force: true });
          if (hasCode(error, 'FST_REQ_FILE_TOO_LARGE')) {
            throw tooLargeError(config);
          }
          throw new AppError(ERROR_CODES.UPLOAD_FAILED, 500, '文件上传中断，请重试');
        }
        if (part.file.truncated) {
          await rm(target, { force: true });
          throw tooLargeError(config);
        }

        tempPath = target;
        originalName = part.filename ?? '未命名素材';
        declaredMimeType = part.mimetype || undefined;
        sizeBytes = (await stat(target)).size;
      } else {
        fields[part.fieldname] =
          typeof part.value === 'string' ? part.value : Buffer.isBuffer(part.value) ? part.value.toString('utf8') : '';
      }
    }

    if (!tempPath) {
      throw errors.validation('请选择要上传的文件');
    }

    let category: AssetCategory | undefined;
    const rawCategory = fields.category?.trim();
    if (rawCategory) {
      const parsed = assetCategorySchema.safeParse(rawCategory);
      if (!parsed.success) {
        throw errors.validation('素材分类不合法');
      }
      category = parsed.data;
    }

    let tags: string[] | undefined;
    const rawTags = fields.tags?.trim();
    if (rawTags) {
      tags = normalizeAssetTags(
        rawTags
          .split(/[,，]/)
          .map((item) => item.trim())
          .filter(Boolean),
      );
    }

    return { tempPath, originalName, declaredMimeType, sizeBytes, category, tags };
  } catch (error) {
    if (tempPath) {
      await rm(tempPath, { force: true });
    }
    if (hasCode(error, 'FST_FILES_LIMIT') || hasCode(error, 'FST_PARTS_LIMIT')) {
      throw errors.validation('每次只能上传一个文件（批量上传请由前端逐个提交）');
    }
    if (hasCode(error, 'FST_REQ_FILE_TOO_LARGE')) {
      throw tooLargeError(config);
    }
    if (hasCode(error, 'FST_INVALID_MULTIPART_CONTENT_TYPE')) {
      throw errors.validation('上传请求格式不正确，请使用 multipart/form-data');
    }
    throw error;
  }
}
