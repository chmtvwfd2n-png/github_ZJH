import {
  JobPermanentError,
  REAL_VIDEO_PROMPT_PROVIDER_KEY,
  type JobResultArtifact,
  type VideoPromptContext,
  type VideoPromptProvider,
  type VideoPromptRequest,
} from '@mfaa/core';

/**
 * 真实视频反推提示词（多模态视频理解）Provider 骨架（未接入任何供应商 SDK）：
 * 缺少配置或尚未实现时安全降级并给出清晰提示，不编造接口地址、模型名或参数。
 * 真实接入前需要提供：官方接口文档与地域 Base URL、鉴权方式与 API Key、模型 ID（需支持视频输入）、
 * 同步/异步方式与回调签名、单次视频大小/时长上限、计费方式与单价、内容审核要求与结果留存时效。
 *
 * 在 PROVIDER_MODE=real 下，服务端工具注册表会直接以 PROVIDER_NOT_CONFIGURED(503) 拒绝提交，
 * 不会创建任务或扣费；本类仅作为后续接入的接口占位。
 */
export class RealVideoPromptProvider implements VideoPromptProvider {
  readonly key = REAL_VIDEO_PROMPT_PROVIDER_KEY;
  readonly mode = 'REAL' as const;

  constructor(private readonly env: Record<string, string | undefined> = process.env) {}

  missingConfig(): string[] {
    return ['VIDEO_PROMPT_PROVIDER_API_KEY'].filter((key) => !this.env[key]);
  }

  isConfigured(): boolean {
    // 即使配置了密钥，真实适配器也尚未实现，始终视为未就绪
    return false;
  }

  async generate(_request: VideoPromptRequest, _context: VideoPromptContext): Promise<JobResultArtifact[]> {
    const missing = this.missingConfig();
    const detail = missing.length > 0 ? `缺少配置：${missing.join('、')}` : '适配器尚未实现真实 SDK 接入';
    throw new JobPermanentError(
      'PROVIDER_NOT_CONFIGURED',
      `真实视频反推提示词供应商尚未接入（${detail}），无法生成内容；请使用模拟模式（PROVIDER_MODE=mock）`,
    );
  }
}
