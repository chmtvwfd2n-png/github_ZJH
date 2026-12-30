'use client';

import {
  AVATAR_TOOL_KEY,
  IMAGE_TO_VIDEO_TOOL_KEY,
  REMIX_TOOL_KEY,
  UPSCALE_TOOL_KEY,
  VIDEO_TO_PROMPT_TOOL_KEY,
  type JobDetailDto,
  type JobResultDto,
  type JobResultTarget,
} from '@mfaa/contracts';
import { Check, Download, FolderHeart, ImageDown } from 'lucide-react';

import { Badge, DemoBadge } from '@/components/ui/badge';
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
import { buildResultDownloadName, isVideoResult } from '@/lib/image-generation';

export function ResultPreviewDialog({
  result,
  job,
  onClose,
  onSave,
  savingKey,
}: {
  result: JobResultDto | null;
  job: JobDetailDto;
  onClose: () => void;
  onSave: (resultId: string, target: JobResultTarget) => void;
  savingKey: string | null;
}) {
  if (!result) {
    return null;
  }
  const savingAsset = savingKey === `${result.id}:ASSET`;
  const savingWork = savingKey === `${result.id}:WORK`;
  const busy = savingAsset || savingWork;
  const videoResult = isVideoResult(result);
  const durationLabel = result.durationMs && result.durationMs > 0 ? `${Math.round(result.durationMs / 1000)} 秒 · ` : '';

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
              <Badge variant="secondary">结果 {result.sortIndex + 1}</Badge>
              {result.isDemo ? <DemoBadge label="演示结果 · 模拟生成" /> : null}
              {result.savedAssetId ? (
                <Badge variant="success">
                  <Check className="h-3 w-3" aria-hidden="true" />
                  已保存到素材
                </Badge>
              ) : null}
              {result.savedWorkId ? (
                <Badge variant="success">
                  <Check className="h-3 w-3" aria-hidden="true" />
                  已保存到作品
                </Badge>
              ) : null}
            </div>
            <DialogTitle className="break-all text-lg">{job.toolName} · 结果预览</DialogTitle>
            <DialogDescription>
              {durationLabel}
              {result.width && result.height ? `${result.width} × ${result.height} · ` : ''}
              {result.mimeType} · 任务 {job.id.slice(0, 8)}
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="flex items-center justify-center bg-slate-950/95">
          {videoResult ? (
            <video
              key={result.id}
              src={result.urls.content}
              poster={result.urls.thumbnail ?? undefined}
              controls
              playsInline
              preload="metadata"
              aria-label={`${job.toolName}结果 ${result.sortIndex + 1}`}
              className="mx-auto max-h-[55vh] w-full bg-black object-contain"
            />
          ) : (
            <img
              src={result.urls.content}
              alt={`${job.toolName}结果 ${result.sortIndex + 1}`}
              className="mx-auto max-h-[55vh] w-full object-contain"
            />
          )}
        </div>

        <div className="space-y-2 p-5 md:p-6">
          {result.isDemo ? (
            <p className="rounded-lg border border-warning/25 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning">
              {videoResult
                ? job.toolKey === AVATAR_TOOL_KEY
                  ? '这是程序合成的演示视频（Mock），带“演示结果 · MOCK · 非真实数字人”水印与视频元数据，仅字幕排版示意与模拟波形条，不包含真实口播语音与真实数字人口型，不代表真实 AI 生成效果。'
                  : job.toolKey === IMAGE_TO_VIDEO_TOOL_KEY
                    ? '这是程序合成的演示视频（Mock），带“演示结果 · MOCK · 非真实 AI 生成”水印与视频元数据，画面为参考图镜头缩放/平移运动与文字排版示意，不是真实 AI 视频，不代表真实 AI 生成效果。'
                    : job.toolKey === REMIX_TOOL_KEY
                      ? '这是程序合成的演示视频（Mock），带“演示结果 · MOCK · 非真实混剪成片”水印与视频元数据，图片素材为镜头缩放/平移运动示意，视频素材仅为占位卡（不解析真实视频画面），无音轨，不是真实剪辑成片。'
                      : '这是程序合成的演示视频（Mock），带“演示结果 · MOCK · 非真实 AI 生成”水印与视频元数据，画面为动态图形与文字排版示意（最多 3 个镜头），不是真实 AI 视频，不代表真实 AI 生成效果。'
                : job.toolKey === UPSCALE_TOOL_KEY
                  ? '这是本地程序放大与锐化的演示图片（Mock）：Lanczos3 重采样 + 可选锐化，带“演示生成 · MOCK · 本地放大非 AI 超分”水印与 EXIF/XMP 元数据，不是 AI 超分，不会凭空补出真实细节。'
                  : job.toolKey === VIDEO_TO_PROMPT_TOOL_KEY
                    ? '这是本地程序生成的模拟反推结果卡片（Mock）：不解析视频画面、音频或字幕内容，仅根据文件信息与选项生成结构化提示词模板，带“演示结果 · MOCK · 非真实视频理解”水印与 EXIF/XMP 元数据，不代表真实视频理解效果。'
                    : '这是程序合成的演示图片（Mock），带“演示生成 · MOCK · 非真实 AI 生成”水印与文件元数据，不代表真实 AI 生成效果。'}
            </p>
          ) : null}
          {result.textContent ? (
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/30 p-3 font-sans text-xs leading-relaxed text-foreground">
              {result.textContent}
            </pre>
          ) : null}
          <p className="text-xs text-muted-foreground">
            下载文件名：{buildResultDownloadName(job.toolKey, job.id, result.sortIndex, result.mimeType)}
          </p>
        </div>

        <DialogFooter className="m-0 flex-wrap gap-2 border-t border-border bg-background/60 px-5 py-4 md:px-6">
          <DialogClose asChild>
            <Button variant="ghost">关闭</Button>
          </DialogClose>
          <Button variant="outline" asChild>
            <a href={result.urls.download} download>
              <Download className="h-4 w-4" aria-hidden="true" />
              下载
            </a>
          </Button>
          <Button
            type="button"
            variant="outline"
            loading={savingAsset}
            disabled={busy || Boolean(result.savedAssetId)}
            onClick={() => onSave(result.id, 'ASSET')}
          >
            {result.savedAssetId ? <Check className="h-4 w-4" aria-hidden="true" /> : <ImageDown className="h-4 w-4" aria-hidden="true" />}
            {result.savedAssetId ? '已保存到素材' : '保存到素材'}
          </Button>
          <Button type="button" loading={savingWork} disabled={busy || Boolean(result.savedWorkId)} onClick={() => onSave(result.id, 'WORK')}>
            {result.savedWorkId ? <Check className="h-4 w-4" aria-hidden="true" /> : <FolderHeart className="h-4 w-4" aria-hidden="true" />}
            {result.savedWorkId ? '已保存到作品' : '保存到作品'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
