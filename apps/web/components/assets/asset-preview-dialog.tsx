'use client';

import { ASSET_KIND_LABELS, assetCategoryLabel, type AssetDto } from '@mfaa/contracts';
import { Download, Music, Pencil, Trash2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatBytes, formatDateTime } from '@/lib/format';

export function AssetPreviewDialog({
  asset,
  onClose,
  onEdit,
  onDelete,
}: {
  asset: AssetDto | null;
  onClose: () => void;
  onEdit: (asset: AssetDto) => void;
  onDelete: (asset: AssetDto) => void;
}) {
  if (!asset) {
    return null;
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-3xl gap-0 overflow-hidden p-0">
        <div className="p-5 pb-4 pr-14 md:p-6 md:pb-4 md:pr-14">
          <DialogHeader className="mb-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary">{ASSET_KIND_LABELS[asset.kind]}</Badge>
              <Badge variant="outline">{assetCategoryLabel(asset.category)}</Badge>
              {asset.source === 'UPLOAD' ? (
                <Badge variant="outline">用户上传</Badge>
              ) : (
                <Badge variant="demo">生成结果</Badge>
              )}
            </div>
            <DialogTitle className="break-all text-lg">{asset.name}</DialogTitle>
            <DialogDescription>
              上传于 {formatDateTime(asset.createdAt)} · {formatBytes(asset.sizeBytes)}
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="bg-slate-950/95">
          {asset.kind === 'IMAGE' ? (
            <img
              src={asset.urls.content}
              alt={asset.name}
              className="mx-auto max-h-[50vh] w-full object-contain"
            />
          ) : asset.kind === 'VIDEO' ? (
            <video
              key={asset.id}
              src={asset.urls.content}
              controls
              playsInline
              preload="metadata"
              aria-label={`视频预览：${asset.name}`}
              className="mx-auto max-h-[50vh] w-full bg-black"
            />
          ) : (
            <div className="flex flex-col items-center gap-4 bg-gradient-to-br from-amber-50 to-orange-100 px-5 py-8 md:px-8">
              <span className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-card text-warning shadow-soft">
                <Music className="h-7 w-7" aria-hidden="true" />
              </span>
              <audio
                key={asset.id}
                src={asset.urls.content}
                controls
                preload="metadata"
                aria-label={`音频预览：${asset.name}`}
                className="w-full max-w-md"
              />
            </div>
          )}
        </div>

        <div className="space-y-3 p-5 md:p-6">
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-foreground">类型</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {ASSET_KIND_LABELS[asset.kind]} · {asset.mimeType}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">大小</dt>
              <dd className="mt-0.5 font-medium text-foreground">{formatBytes(asset.sizeBytes)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">尺寸</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {asset.width && asset.height ? `${asset.width} × ${asset.height}` : '未解析'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">来源</dt>
              <dd className="mt-0.5 font-medium text-foreground">{asset.source === 'UPLOAD' ? '用户上传' : '生成结果'}</dd>
            </div>
          </dl>
          <div>
            <p className="text-xs text-muted-foreground">标签</p>
            {asset.tags.length > 0 ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {asset.tags.map((tag) => (
                  <span key={tag} className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    #{tag}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">暂无标签，可通过“编辑”添加分类与标签。</p>
            )}
          </div>
        </div>

        <DialogFooter className="m-0 gap-2 border-t border-border bg-background/60 px-5 py-4 md:px-6">
          <DialogClose asChild>
            <Button variant="ghost">关闭</Button>
          </DialogClose>
          <Button
            type="button"
            variant="outline"
            className="text-destructive hover:bg-destructive-soft hover:text-destructive"
            onClick={() => onDelete(asset)}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            删除
          </Button>
          <Button type="button" variant="outline" onClick={() => onEdit(asset)}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
            编辑
          </Button>
          <Button asChild>
            <a href={asset.urls.download} download>
              <Download className="h-4 w-4" aria-hidden="true" />
              下载
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
