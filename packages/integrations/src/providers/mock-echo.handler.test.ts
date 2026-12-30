import {
  isJobPermanentError,
  isJobRetryableError,
  MOCK_ECHO_TOOL_KEY,
  type ClaimedJob,
  type JobExecutionContext,
} from '@mfaa/core';
import { describe, expect, it } from 'vitest';

import { MockEchoHandler } from './mock-echo.handler';

function makeJob(attempts = 1): ClaimedJob {
  return {
    id: 'job-1',
    workspaceId: 'ws-1',
    userId: 'user-1',
    toolKey: MOCK_ECHO_TOOL_KEY,
    providerKey: 'mock',
    providerMode: 'MOCK',
    modelKey: null,
    inputJson: '{}',
    costCredits: 10,
    attempts,
    maxAttempts: 3,
    timeoutAt: null,
    isDemo: true,
    createdAt: new Date(),
  };
}

function makeContext(input: Record<string, unknown>, attempts = 1, signal = new AbortController().signal) {
  const progress: Array<{ progress: number; message?: string }> = [];
  const ctx: JobExecutionContext = {
    job: makeJob(attempts),
    input,
    attempt: attempts,
    signal,
    reportProgress: async (value, message) => {
      progress.push(message === undefined ? { progress: value } : { progress: value, message });
    },
  };
  return { ctx, progress };
}

describe('MockEchoHandler', () => {
  it('按步骤汇报进度并返回脱敏结果元数据（不含原文）', async () => {
    const handler = new MockEchoHandler();
    const { ctx, progress } = makeContext({ text: '你好，世界', delayMs: 0, steps: 4 });
    const result = await handler.execute(ctx);
    expect(progress.map((item) => item.progress)).toEqual([23, 45, 68, 90]);
    expect(result.meta).toEqual({ echoLength: 5, demo: true });
    expect(JSON.stringify(result)).not.toContain('你好');
  });

  it('retryable 失败在指定尝试次数前抛出可重试错误，之后成功', async () => {
    const handler = new MockEchoHandler();
    const input = { text: 'abc', delayMs: 0, steps: 1, failure: 'retryable', failUntilAttempt: 2 };
    await expect(handler.execute(makeContext(input, 1).ctx)).rejects.toSatisfy((error: unknown) => {
      return isJobRetryableError(error) && error.code === 'MOCK_RETRYABLE_FAILURE';
    });
    await expect(handler.execute(makeContext(input, 2).ctx)).rejects.toSatisfy(isJobRetryableError);
    await expect(handler.execute(makeContext(input, 3).ctx)).resolves.toEqual({ meta: { echoLength: 3, demo: true } });
  });

  it('permanent 失败抛出不可重试错误', async () => {
    const handler = new MockEchoHandler();
    const input = { text: 'abc', delayMs: 0, steps: 1, failure: 'permanent' };
    await expect(handler.execute(makeContext(input, 3).ctx)).rejects.toSatisfy((error: unknown) => {
      return isJobPermanentError(error) && error.code === 'MOCK_PERMANENT_FAILURE';
    });
  });

  it('执行过程中收到中止信号会尽快结束', async () => {
    const handler = new MockEchoHandler();
    const controller = new AbortController();
    const { ctx } = makeContext({ text: 'abc', delayMs: 5_000, steps: 5 }, 1, controller.signal);
    const started = Date.now();
    const pending = handler.execute(ctx);
    setTimeout(() => controller.abort(), 20);
    await expect(pending).rejects.toSatisfy((error: unknown) => isJobRetryableError(error) && error.code === 'JOB_TIMEOUT');
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
