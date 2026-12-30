import {
  JOB_ERROR_CODES,
  JobPermanentError,
  JobRetryableError,
  MOCK_ECHO_DEFAULT_DELAY_MS,
  MOCK_ECHO_DEFAULT_STEPS,
  MOCK_ECHO_TOOL_KEY,
  mockEchoInputSchema,
  type JobExecutionContext,
  type JobExecutionResult,
  type JobHandler,
} from '@mfaa/core';

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (ms <= 0) {
      resolve();
      return;
    }
    if (signal.aborted) {
      reject(new JobRetryableError(JOB_ERROR_CODES.TIMEOUT, '任务执行超时'));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new JobRetryableError(JOB_ERROR_CODES.TIMEOUT, '任务执行超时'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * 内部测试工具 mock.echo 的处理器（Mock，不生成任何真实内容）：
 * 按 steps 汇报进度，按 delayMs 模拟耗时；failure 字段用于验证自动重试、永久失败与退款路径。
 */
export class MockEchoHandler implements JobHandler {
  readonly toolKey = MOCK_ECHO_TOOL_KEY;

  async execute(ctx: JobExecutionContext): Promise<JobExecutionResult> {
    const input = mockEchoInputSchema.parse(ctx.input);
    const steps = input.steps ?? MOCK_ECHO_DEFAULT_STEPS;
    const totalDelay = input.delayMs ?? MOCK_ECHO_DEFAULT_DELAY_MS;
    const perStep = totalDelay > 0 ? Math.max(1, Math.floor(totalDelay / steps)) : 0;

    for (let step = 1; step <= steps; step += 1) {
      await abortableSleep(perStep, ctx.signal);
      await ctx.reportProgress(Math.round((step / steps) * 90), `模拟处理中（${step}/${steps}）`);
    }

    if (input.failure === 'permanent') {
      throw new JobPermanentError('MOCK_PERMANENT_FAILURE', '模拟的永久失败（内部测试工具）');
    }
    if (input.failure === 'retryable' && ctx.attempt <= (input.failUntilAttempt ?? 1)) {
      throw new JobRetryableError('MOCK_RETRYABLE_FAILURE', '模拟的可重试失败（内部测试工具）');
    }

    // 结果元数据只记录长度，不保存回显原文
    return { meta: { echoLength: Array.from(input.text).length, demo: true } };
  }
}
