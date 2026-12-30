'use client';

import { ASSET_KIND_LABELS, assetCategoryLabel, type AssetDto } from '@mfaa/contracts';
import { Check, Play } from 'lucide-react';

import { AssetKindIcon } from '@/components/assets/asset-kind';
import { Badge } from '@/components/ui/badge';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';

export function AssetCard({
  asset,
  selectMode,
  selected,
  onToggleSelect,
  onOpen,
}: {
  asset: AssetDto;
  selectMode: boolean;
  selected: boolean;
  onToggleSelect: (asset: AssetDto) => void;
  onOpen: (asset: AssetDto) => void;
}) {
  return (
    <div
      className={cn(
        'group relative overflow-hidden rounded-2xl border bg-card shadow-soft transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-card',
        selected ? 'border-primary ring-2 ring-primary/30' : 'border-border',
      )}
    >
      {selectMode ? (
        <button
          type="button"
          onClick={() => onToggleSelect(asset)}
          aria-label={selected ? `取消选择 ${asset.name}` : `选择 ${asset.name}`}
          aria-pressed={selected}
          className={cn(
            'absolute left-2 top-2 z-10 inline-flex h-8 w-8 items-center justify-center rounded-lg border shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            selected ? 'border-primary bg-primary text-white' : 'border-border bg-card/95 text-transparent hover:border-primary/50',
          )}
        >
          <Check className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}

      <button
        type="button"
        onClick={() => (selectMode ? onToggleSelect(asset) : onOpen(asset))}
        tabIndex={selectMode ? -1 : undefined}
        aria-hidden={selectMode ? true : undefined}
        className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="sr-only">预览：</span>
        <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-muted/60">
          {asset.urls.thumbnail ? (
            <>
              <img
                src={asset.urls.thumbnail}
                alt=""
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
              />
              {asset.kind === 'VIDEO' ? (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-slate-950/55 text-white shadow-sm">
                    <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                  </span>
                </span>
              ) : null}
            </>
          ) : asset.kind === 'VIDEO' ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-indigo-50 via-violet-50 to-indigo-100 text-primary">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-card/80 shadow-sm">
                <Play className="h-5 w-5 fill-current" aria-hidden="true" />
              </span>
              <span className="text-xs font-medium text-primary/80">点击预览视频</span>
            </div>
          ) : asset.kind === 'AUDIO' ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-amber-50 to-orange-100 text-warning">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-card/80 shadow-sm">
                <AssetKindIcon kind="AUDIO" className="h-5 w-5" />
              </span>
              <span className="text-xs font-medium text-warning/80">点击预览音频</span>
            </div>
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-muted text-muted-foreground">
              <AssetKindIcon kind={asset.kind} className="h-8 w-8" />
              <span className="text-xs">暂无缩略图</span>
            </div>
          )}

          <Badge variant="secondary" className="absolute right-2 top-2 bg-card/90 backdrop-blur-sm">
            {ASSET_KIND_LABELS[asset.kind]}
          </Badge>
        </div>

        <div className="space-y-1.5 p-3">
          <p className="truncate text-sm font-medium text-foreground" title={asset.name}>
            {asset.name}
          </p>
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
            <span>{formatBytes(asset.sizeBytes)}</span>
            {asset.width && asset.height ? (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {asset.width}×{asset.height}
                </span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <span>{assetCategoryLabel(asset.category)}</span>
          </div>
          {asset.tags.length > 0 ? (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {asset.tags.slice(0, 3).map((tag) => (
                <span key={tag} className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  #{tag}
                </span>
              ))}
              {asset.tags.length > 3 ? <span className="text-[10px] text-muted-foreground">+{asset.tags.length - 3}</span> : null}
            </div>
          ) : null}
        </div>
      </button>
    </div>
  );
}
