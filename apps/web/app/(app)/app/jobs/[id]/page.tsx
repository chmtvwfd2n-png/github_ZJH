'use client';

import type { JobDetailDto, JobDto } from '@mfaa/contracts';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';

import { JobResultPanel } from '@/components/generate/job-result-panel';
import { useWorkspace } from '@/components/layout/workspace-context';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/api';
import { useCreateJob } from '@/lib/queries';

/**
 * 任务详情页：
 * - 复用任务进度与结果面板（1.5 秒轮询、终态停止、取消、失败重试、预览/下载/保存、复制提示词）
 * - “重新生成”以当前任务为 retryOfJobId 创建新任务并跳转到新任务详情页
 */
export default function JobDetailPage() {
  const params = useParams<{ id: string }>();
  const jobId = typeof params.id === 'string' ? params.id : '';
  const { workspace } = useWorkspace();
  const router = useRouter();
  const { toast } = useToast();
  const createJob = useCreateJob(workspace.id);

  const handleRegenerate = async (detail: JobDetailDto): Promise<void> => {
    if (createJob.isPending) {
      return;
    }
    try {
      const next = await createJob.mutateAsync({
        toolKey: detail.toolKey,
        input: detail.input,
        clientRequestId: crypto.randomUUID(),
        retryOfJobId: detail.id,
      });
      toast({ title: '已提交重新生成', description: `新任务已扣除 ${next.costCredits} 点额度`, variant: 'success' });
      router.push(`/app/jobs/${next.id}`);
    } catch (error) {
      toast({ title: '重新生成失败', description: errorMessage(error, '请稍后重试'), variant: 'error' });
    }
  };

  const handleRetryCreated = (job: JobDto): void => {
    router.push(`/app/jobs/${job.id}`);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 md:space-y-6">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link href="/app/jobs" className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          任务中心
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-foreground">任务详情</span>
      </div>
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">任务详情</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            查看任务进度、结果与额度变化；可取消、重试、重新生成、复制提示词或保存结果到素材/作品。
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" asChild className="self-start sm:self-auto">
          <Link href="/app/jobs">返回任务列表</Link>
        </Button>
      </header>

      <JobResultPanel
        key={`${workspace.id}:${jobId}`}
        workspaceId={workspace.id}
        jobId={jobId}
        onRegenerate={(detail) => void handleRegenerate(detail)}
        onRetryCreated={handleRetryCreated}
        regeneratePending={createJob.isPending}
      />
    </div>
  );
}
