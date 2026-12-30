'use client';

import { IMAGE_UPLOAD_ACCEPT, type AssetDto } from '@mfaa/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ImagePlus, Loader2, Play, X } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/api';
import { uploadAssetRequest, inferAssetKind, validateUploadFile } from '@/lib/asset-upload';
import { queryKeys, useAssets } from '@/lib/queries';
import { cn } from '@/lib/utils';

type PickerMediaKind = 'IMAGE' | 'VIDEO';

const MEDIA_CONFIG: Record<
  PickerMediaKind,
  {
    noun: string;
    accept: string;
    limitHint: string;
    emptyHint: string;
    listLabel: string;
    listEmpty: string;
    selectAriaPrefix: string;
    wrongTypeError: string;
    uploadedWrongTypeError: string;
    uploadSuccessToast: string;
    uploadFailedDefault: string;
    listFailed: string;
    replaceButton: string;
  }
> = {
  IMAGE: {
    noun: '参考图',
    accept: IMAGE_UPLOAD_ACCEPT,
    limitHint: '支持 JPG / PNG / WebP（≤10MB），上传后进入素材库',
    emptyHint: '请上传一张参考图，或从下方素材库中选择',
    listLabel: '或从素材库选择最近的图片',
    listEmpty: '素材库暂无图片素材，上传参考图后会自动出现在这里。',
    selectAriaPrefix: '选择参考图',
    wrongTypeError: '参考图仅支持 JPG / PNG / WebP 图片',
    uploadedWrongTypeError: '上传的文件不是有效的图片，请重新选择',
    uploadSuccessToast: '参考图已上传并选中',
    uploadFailedDefault: '参考图上传失败，请重试',
    listFailed: '素材列表加载失败，可直接上传参考图。',
    replaceButton: '更换参考图（上传新图）',
  },
  VIDEO: {
    noun: '视频',
    accept: 'video/mp4,video/quicktime,video/webm',
    limitHint: '支持 MP4 / MOV / WebM（≤200MB），上传后进入素材库',
    emptyHint: '请上传一段视频，或从下方素材库中选择',
    listLabel: '或从素材库选择最近的视频',
    listEmpty: '素材库暂无视频素材，上传视频后会自动出现在这里。',
    selectAriaPrefix: '选择视频',
    wrongTypeError: '仅支持 MP4 / MOV / WebM 视频',
    uploadedWrongTypeError: '上传的文件不是有效的视频，请重新选择',
    uploadSuccessToast: '视频已上传并选中',
    uploadFailedDefault: '视频上传失败，请重试',
    listFailed: '素材列表加载失败，可直接上传视频。',
    replaceButton: '更换视频（上传新视频）',
  },
};

/**
 * 参考素材选择器（默认图片；mediaKind="VIDEO" 时为视频）：
 * - 可上传新的素材文件（走素材上传接口，进入素材库并自动选中）
 * - 也可从当前工作空间最近的同类型素材中选择
 */
export function ReferenceAssetPicker({
  workspaceId,
  value,
  onChange,
  disabled = false,
  mediaKind = 'IMAGE',
}: {
  workspaceId: string;
  value: string | null;
  onChange: (asset: AssetDto | null) => void;
  disabled?: boolean;
  mediaKind?: PickerMediaKind;
}) {
  const cfg = MEDIA_CONFIG[mediaKind];
  const isVideo = mediaKind === 'VIDEO';
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [localSelected, setLocalSelected] = useState<AssetDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const assetsQuery = useAssets(workspaceId, { kind: mediaKind, limit: 12, sort: 'newest' });
  const assets = assetsQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const selected = value ? (localSelected?.id === value ? localSelected : assets.find((asset) => asset.id === value) ?? localSelected) : null;
  const pickable = assets.slice(0, 8);

  const select = (asset: AssetDto | null): void => {
    setLocalSelected(asset);
    setError(null);
    onChange(asset);
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    const validationError = validateUploadFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }
    if (inferAssetKind(file) !== mediaKind) {
      setError(cfg.wrongTypeError);
      return;
    }
    setError(null);
    setUploading(true);
    setUploadProgress(0);
    try {
      const asset = await uploadAssetRequest(workspaceId, file, (percent) => setUploadProgress(percent));
      if (asset.kind !== mediaKind) {
        setError(cfg.uploadedWrongTypeError);
        return;
      }
      select(asset);
      void queryClient.invalidateQueries({ queryKey: queryKeys.assets(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.usage(workspaceId) });
      toast({ title: cfg.uploadSuccessToast, variant: 'success' });
    } catch (err) {
      setError(errorMessage(err, cfg.uploadFailedDefault));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3">
      {selected ? (
        <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/[0.04] p-2.5">
          {isVideo ? (
            <span
              className="inline-flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-border bg-gradient-to-br from-indigo-50 via-violet-50 to-indigo-100 text-primary"
              aria-hidden="true"
            >
              <Play className="h-5 w-5 fill-current" />
            </span>
          ) : (
            <img
              src={selected.urls.thumbnail ?? selected.urls.content}
              alt={`已选${cfg.noun}：${selected.name}`}
              className="h-16 w-16 shrink-0 rounded-lg border border-border object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground" title={selected.name}>
              {selected.name}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {selected.width && selected.height ? `${selected.width}×${selected.height} · ` : ''}
              {cfg.noun}已选中
            </p>
          </div>
          <button
            type="button"
            onClick={() => select(null)}
            disabled={disabled || uploading}
            aria-label={`移除${cfg.noun}`}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-card hover:text-destructive disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-muted/30 px-4 py-5 text-center">
          {isVideo ? (
            <Play className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          ) : (
            <ImagePlus className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          )}
          <p className="text-xs text-muted-foreground">{cfg.emptyHint}</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          id="reference-asset-upload"
          type="file"
          accept={cfg.accept}
          className="sr-only"
          aria-label={`上传${cfg.noun}`}
          disabled={disabled || uploading}
          onChange={(event) => void handleUpload(event)}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {uploading ? `上传中 ${uploadProgress}%` : selected ? cfg.replaceButton : `上传${cfg.noun}`}
        </Button>
        <span className="text-xs text-muted-foreground">{cfg.limitHint}</span>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">{cfg.listLabel}</p>
        {assetsQuery.isPending ? (
          <div className="grid grid-cols-4 gap-2" aria-busy="true">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="aspect-square rounded-lg" />
            ))}
          </div>
        ) : assetsQuery.isError ? (
          <p className="text-xs text-destructive">{cfg.listFailed}</p>
        ) : pickable.length === 0 ? (
          <p className="text-xs text-muted-foreground">{cfg.listEmpty}</p>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {pickable.map((asset) => {
              const isSelected = asset.id === value;
              return (
                <button
                  key={asset.id}
                  type="button"
                  aria-label={`${cfg.selectAriaPrefix} ${asset.name}`}
                  aria-pressed={isSelected}
                  disabled={disabled || uploading}
                  onClick={() => select(asset)}
                  className={cn(
                    'group relative aspect-square overflow-hidden rounded-lg border bg-muted transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isSelected ? 'border-primary ring-2 ring-primary/30' : 'border-border hover:border-primary/50',
                  )}
                >
                  {asset.urls.thumbnail ? (
                    <img src={asset.urls.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-indigo-50 via-violet-50 to-indigo-100 text-primary">
                      <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                    </span>
                  )}
                  {isSelected ? (
                    <span className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-white">
                      <Check className="h-3 w-3" aria-hidden="true" />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
