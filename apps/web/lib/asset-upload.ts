import {
  ASSET_FORMAT_HINT,
  ASSET_KIND_LABELS,
  ASSET_UPLOAD_LIMITS,
  MAX_TAGS_PER_ASSET,
  tagSchema,
  type ApiErrorBody,
  type AssetDto,
  type AssetKind,
} from '@mfaa/contracts';

import { ApiError, readCookie } from '@/lib/api';
import { formatBytes } from '@/lib/format';

export type UploadTaskStatus = 'queued' | 'uploading' | 'done' | 'error';

export interface UploadTask {
  id: string;
  file: File;
  name: string;
  sizeBytes: number;
  kind: AssetKind | null;
  progress: number;
  status: UploadTaskStatus;
  error?: string;
}

type FileLike = Pick<File, 'type' | 'name' | 'size'>;

const IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
]);
const VIDEO_MIMES = new Set(['video/mp4', 'video/quicktime', 'video/webm']);

/** 仅用于客户端预检与图标展示；服务端始终以魔数识别结果为准。 */
export function inferAssetKind(file: Pick<File, 'type' | 'name'>): AssetKind | null {
  const type = file.type.toLowerCase();
  if (type && type !== 'application/octet-stream') {
    if (type.startsWith('image/')) {
      return IMAGE_MIMES.has(type) ? 'IMAGE' : null;
    }
    if (type.startsWith('audio/')) {
      return AUDIO_MIMES.has(type) ? 'AUDIO' : null;
    }
    if (type.startsWith('video/')) {
      return VIDEO_MIMES.has(type) ? 'VIDEO' : null;
    }
    // 浏览器给出了明确的非媒体类型（例如 text/html、application/pdf）：直接拒绝，不再按扩展名猜测
    return null;
  }
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
    return 'IMAGE';
  }
  if (['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) {
    return 'AUDIO';
  }
  if (['mp4', 'mov', 'webm'].includes(ext)) {
    return 'VIDEO';
  }
  return null;
}

/** 返回错误信息；null 表示客户端预检通过（服务端仍会再次校验类型、大小、数量与空间）。 */
export function validateUploadFile(file: FileLike): string | null {
  const kind = inferAssetKind(file);
  if (!kind) {
    return `不支持的文件类型。支持：${ASSET_FORMAT_HINT}`;
  }
  if (file.size <= 0) {
    return '文件内容为空，请重新选择文件';
  }
  const limit = ASSET_UPLOAD_LIMITS[kind];
  if (file.size > limit.maxBytes) {
    return `${ASSET_KIND_LABELS[kind]}大小不能超过 ${limit.label}（当前 ${formatBytes(file.size)}）`;
  }
  return null;
}

/**
 * 使用 XMLHttpRequest 上传单个素材以获取真实上传进度（fetch 不支持上传进度）。
 * 与 apiFetch 一致的错误结构解析与 CSRF 头。
 */
export function uploadAssetRequest(
  workspaceId: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<AssetDto> {
  return new Promise<AssetDto>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/v1/workspaces/${workspaceId}/assets`);
    xhr.withCredentials = true;

    const csrf = readCookie('mfaa_csrf');
    if (csrf) {
      xhr.setRequestHeader('X-CSRF-Token', csrf);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onerror = () => {
      reject(new ApiError('网络异常，上传失败，请检查网络后重试', { status: 0, code: 'NETWORK_ERROR' }));
    };
    xhr.onabort = () => {
      reject(new ApiError('上传已取消', { status: 0, code: 'ABORTED' }));
    };
    xhr.onload = () => {
      let payload: unknown = null;
      try {
        payload = JSON.parse(xhr.responseText) as unknown;
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve(payload as AssetDto);
        return;
      }
      const error = (payload as Partial<ApiErrorBody> | null)?.error;
      reject(
        new ApiError(error?.message ?? `上传失败（${xhr.status}）`, {
          status: xhr.status,
          code: error?.code ?? 'UPLOAD_FAILED',
          requestId: error?.requestId ?? null,
          details: error?.details,
        }),
      );
    };

    const form = new FormData();
    form.append('file', file, file.name);
    xhr.send(form);
  });
}

export function parseTagsInput(raw: string): string[] {
  const result: string[] = [];
  for (const part of raw.split(/[,，]/)) {
    const tag = part.trim();
    if (tag && !result.includes(tag)) {
      result.push(tag);
    }
  }
  return result;
}

/** 向标签列表追加（支持一次输入多个，以逗号分隔），校验单个标签格式与数量上限。 */
export function addTagToList(current: readonly string[], raw: string): { tags: string[]; error: string | null } {
  const candidates = parseTagsInput(raw);
  if (candidates.length === 0) {
    return { tags: [...current], error: '请输入标签内容' };
  }
  for (const candidate of candidates) {
    const parsed = tagSchema.safeParse(candidate);
    if (!parsed.success) {
      return { tags: [...current], error: parsed.error.issues[0]?.message ?? '标签不合法' };
    }
  }
  const next = [...current];
  for (const tag of candidates) {
    if (!next.includes(tag)) {
      next.push(tag);
    }
  }
  if (next.length === current.length) {
    return { tags: [...current], error: '标签已存在' };
  }
  if (next.length > MAX_TAGS_PER_ASSET) {
    return { tags: [...current], error: `最多添加 ${MAX_TAGS_PER_ASSET} 个标签（当前已有 ${current.length} 个）` };
  }
  return { tags: next, error: null };
}
