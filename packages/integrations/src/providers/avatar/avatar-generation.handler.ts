import { avatarInputSchema } from '@mfaa/contracts';
import {
  AVATAR_TOOL_KEY,
  type AvatarGenerationProvider,
  type JobExecutionContext,
  type JobExecutionResult,
  type JobHandler,
} from '@mfaa/core';

export interface AvatarGenerationHandlerDeps {
  provider: AvatarGenerationProvider;
}

/**
 * 数字人口播任务处理器：解析并再次校验输入（必须含授权确认）→ 调用 AvatarGenerationProvider。
 * 授权确认记录已在提交阶段（JobService.submit）与扣费、建任务同一事务写入 ConsentRecord。
 */
export class AvatarGenerationHandler implements JobHandler {
  readonly toolKey = AVATAR_TOOL_KEY;

  constructor(private readonly deps: AvatarGenerationHandlerDeps) {}

  async execute(ctx: JobExecutionContext): Promise<JobExecutionResult> {
    const input = avatarInputSchema.parse(ctx.input);
    const provider = this.deps.provider;
    const results = await provider.generate(
      {
        toolKey: this.toolKey,
        roleId: input.roleId,
        voiceId: input.voiceId,
        script: input.script,
        speed: input.speed,
        aspectRatio: input.aspectRatio,
      },
      { job: ctx.job, signal: ctx.signal, reportProgress: ctx.reportProgress },
    );
    return {
      meta: {
        provider: provider.key,
        mock: provider.mode === 'MOCK',
        count: results.length,
        hasAudio: false,
        realVoice: false,
      },
      results,
    };
  }
}

/** 创建数字人工具处理器集合（key 为工具标识）。 */
export function createAvatarToolHandlers(deps: AvatarGenerationHandlerDeps): Map<string, JobHandler> {
  return new Map<string, JobHandler>([[AVATAR_TOOL_KEY, new AvatarGenerationHandler(deps)]]);
}
