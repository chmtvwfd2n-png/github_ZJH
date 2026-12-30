'use client';

import {
  IMAGE_UPLOAD_ACCEPT,
  REMIX_MAX_ASSETS,
  REMIX_MIN_ASSETS,
  type AssetDto,
} from '@mfaa/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Check, ImagePlus, Loader2, Play, X } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/api';
import { inferAssetKind, uploadAssetRequest, validateUploadFile } from '@/lib/asset-upload';
import { queryKeys, useAssets } from '@/lib/queries';
import { cn } from '@/lib/utils';

const VIDEO_ACCEPT = 'video/mp4,video/quicktime,video/webm';
const MAX_PICKABLE = 12;

/**
 * 混剪多素材选择器：
 * - 可上传新的图片 / 视频素材（走素材上传接口，进入素材库并自动追加到已选列表末尾）
 * - 也可从当前工作空间最近的图片与视频素材中点击选择（按点击顺序添加，再次点击取消）
 * - 已选素材支持上移 / 下移调整片段顺序与移除；数量范围 2–6 个
 */
export function RemixAssetPicker({
  workspaceId,
  value,
  onChange,
  disabled = false,
}: {
  workspaceId: string;
  value: AssetDto[];
  onChange: (assets: AssetDto[]) => void;
  disabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingKind, setUploadingKind] = useState<'IMAGE' | 'VIDEO' | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const imagesQuery = useAssets(workspaceId, { kind: 'IMAGE', limit: 12, sort: 'newest' });
  const videosQuery = useAssets(workspaceId, { kind: 'VIDEO', limit: 12, sort: 'newest' });
  const uploading = uploadingKind !== null;
  const pending = imagesQuery.isPending || videosQuery.isPending;
  const failed = imagesQuery.isError && videosQuery.isError;
  const assets = [
    ...(imagesQuery.data?.pages.flatMap((page) => page.items) ?? []),
    ...(videosQuery.data?.pages.flatMap((page) => page.items) ?? []),
  ];
  const pickable = [...new Map(assets.map((asset) => [asset.id, asset])).values()]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .slice(0, MAX_PICKABLE);
  const selectedIds = new Set(value.map((asset) => asset.id));

  const toggle = (asset: AssetDto): void => {
    if (disabled || uploading) {
      return;
    }
    if (selectedIds.has(asset.id)) {
      setError(null);
      onChange(value.filter((item) => item.id !== asset.id));
      return;
    }
    if (value.length >= REMIX_MAX_ASSETS) {
      setError(`最多选择 ${REMIX_MAX_ASSETS} 个素材，请先移除部分已选素材`);
      return;
    }
    setError(null);
    onChange([...value, asset]);
  };

  const move = (index: number, delta: -1 | 1): void => {
    const target = index + delta;
    if (target < 0 || target >= value.length) {
      return;
    }
    const next = [...value];
    const current = next[index]!;
    next[index] = next[target]!;
    next[target] = current;
    onChange(next);
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>, kind: 'IMAGE' | 'VIDEO'): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    const noun = kind === 'IMAGE' ? '图片' : '视频';
    const validationError = validateUploadFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }
    if (inferAssetKind(file) !== kind) {
      setError(`仅支持上传${noun}素材（${kind === 'IMAGE' ? 'JPG / PNG / WebP' : 'MP4 / MOV / WebM'}）`);
      return;
    }
    setError(null);
    setUploadingKind(kind);
    setUploadProgress(0);
    try {
      const asset = await uploadAssetRequest(workspaceId, file, (percent) => setUploadProgress(percent));
      if (asset.kind !== kind) {
        setError(`上传的文件不是有效的${noun}素材，请重新选择`);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.assets(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.usage(workspaceId) });
      if (selectedIds.has(asset.id)) {
        toast({ title: `${noun}已在素材库与已选列表中`, variant: 'success' });
      } else if (value.length >= REMIX_MAX_ASSETS) {
        toast({ title: `${noun}已上传到素材库`, description: `已选素材已达上限 ${REMIX_MAX_ASSETS} 个，未自动添加`, variant: 'success' });
      } else {
        onChange([...value, asset]);
        toast({ title: `${noun}素材已上传并添加为片段`, variant: 'success' });
      }
    } catch (err) {
      setError(errorMessage(err, `${noun}素材上传失败，请重试`));
    } finally {
      setUploadingKind(null);
    }
  };

  return (
    <div className="space-y-3">
      {value.length > 0 ? (
        <div className="space-y-2">
          <ol className="space-y-2" aria-label="已选素材（按片段顺序）">
            {value.map((asset, index) => (
              <li key={asset.id} className="flex items-center gap-2.5 rounded-xl border border-primary/30 bg-primary/[0.04] p-2">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-white">
                  {index + 1}
                </span>
                {asset.kind === 'VIDEO' || !asset.urls.thumbnail ? (
                  <span
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-gradient-to-br from-indigo-50 via-violet-50 to-indigo-100 text-primary"
                    aria-hidden="true"
                  >
                    <Play className="h-4 w-4 fill-current" />
                  </span>
                ) : (
                  <img
                    src={asset.urls.thumbnail ?? asset.urls.content}
                    alt={`已选素材：${asset.name}`}
                    className="h-10 w-10 shrink-0 rounded-lg border border-border object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground" title={asset.name}>
                    {asset.name}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    片段 {index + 1} · {asset.kind === 'IMAGE' ? '图片素材（镜头运动示意）' : '视频素材（占位卡，不解析画面）'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => move(index, -1)}
                  disabled={disabled || uploading || index === 0}
                  aria-label={`上移 ${asset.name}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-card hover:text-foreground disabled:opacity-40"
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => move(index, 1)}
                  disabled={disabled || uploading || index === value.length - 1}
                  aria-label={`下移 ${asset.name}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-card hover:text-foreground disabled:opacity-40"
                >
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => toggle(asset)}
                  disabled={disabled || uploading}
                  aria-label={`移除 ${asset.name}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-card hover:text-destructive disabled:opacity-50"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">
            已选 {value.length}/{REMIX_MAX_ASSETS} 个素材（至少 {REMIX_MIN_ASSETS} 个）· 成片按片段 1→{value.length} 的顺序依次展示。
          </p>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-muted/30 px-4 py-5 text-center">
          <ImagePlus className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <p className="text-xs text-muted-foreground">
            请上传图片/视频素材，或从下方素材库中选择（至少 {REMIX_MIN_ASSETS} 个、最多 {REMIX_MAX_ASSETS} 个，按选择顺序成片）
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={imageInputRef}
          id="remix-image-upload"
          type="file"
          accept={IMAGE_UPLOAD_ACCEPT}
          className="sr-only"
          aria-label="上传图片素材"
          disabled={disabled || uploading}
          onChange={(event) => void handleUpload(event, 'IMAGE')}
        />
        <input
          ref={videoInputRef}
          id="remix-video-upload"
          type="file"
          accept={VIDEO_ACCEPT}
          className="sr-only"
          aria-label="上传视频素材"
          disabled={disabled || uploading}
          onChange={(event) => void handleUpload(event, 'VIDEO')}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || uploading}
          onClick={() => imageInputRef.current?.click()}
        >
          {uploadingKind === 'IMAGE' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {uploadingKind === 'IMAGE' ? `上传中 ${uploadProgress}%` : '上传图片'}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || uploading}
          onClick={() => videoInputRef.current?.click()}
        >
          {uploadingKind === 'VIDEO' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {uploadingKind === 'VIDEO' ? `上传中 ${uploadProgress}%` : '上传视频'}
        </Button>
        <span className="text-xs text-muted-foreground">图片 JPG / PNG / WebP（≤10MB）· 视频 MP4 / MOV / WebM（≤200MB），上传后进入素材库</span>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">或从素材库选择最近的图片与视频（按点击顺序添加为片段）</p>
        {pending ? (
          <div className="grid grid-cols-4 gap-2" aria-busy="true">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="aspect-square rounded-lg" />
            ))}
          </div>
        ) : failed ? (
          <p className="text-xs text-destructive">素材列表加载失败，可直接上传素材。</p>
        ) : pickable.length === 0 ? (
          <p className="text-xs text-muted-foreground">素材库暂无图片或视频素材，上传素材后会自动出现在这里。</p>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {pickable.map((asset) => {
              const order = value.findIndex((item) => item.id === asset.id);
              const isSelected = order >= 0;
              return (
                <button
                  key={asset.id}
                  type="button"
                  aria-label={`选择素材 ${asset.name} ${asset.kind === 'VIDEO' ? '视频' : '图片'}${isSelected ? order + 1 : ''}`}
                  aria-pressed={isSelected}
                  disabled={disabled || uploading}
                  onClick={() => toggle(asset)}
                  className={cn(
                    'group relative aspect-square overflow-hidden rounded-lg border bg-muted transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isSelected ? 'border-primary ring-2 ring-primary/30' : 'border-border hover:border-primary/50',
                  )}
                >
                  {asset.urls.thumbnail ? (
                    <img src={asset.urls.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover" />
                  ) : asset.kind === 'VIDEO' ? (
                    <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-indigo-50 via-violet-50 to-indigo-100 text-primary">
                      <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                    </span>
                  ) : (
                    <img src={asset.urls.content} alt="" loading="lazy" className="h-full w-full object-cover" />
                  )}
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 left-1 rounded bg-slate-950/60 px-1 py-0.5 text-[10px] font-medium text-white"
                  >
                    {asset.kind === 'VIDEO' ? '视频' : '图片'}
                  </span>
                  {isSelected ? (
                    <span
                      aria-hidden="true"
                      className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-xs font-semibold text-white"
                    >
                      {order + 1}
                    </span>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="absolute right-1 top-1 hidden h-5 w-5 items-center justify-center rounded-full bg-white/85 text-primary group-hover:inline-flex"
                    >
                      <Check className="h-3 w-3" aria-hidden="true" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
