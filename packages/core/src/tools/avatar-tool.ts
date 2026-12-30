import { createHash } from 'node:crypto';

import {
  AVATAR_CONSENT_STATEMENT,
  AVATAR_CONSENT_TYPE,
  AVATAR_CONSENT_VERSION,
  AVATAR_TOOL_KEY,
  ERROR_CODES,
  avatarCostForScript,
  avatarInputSchema,
  type AvatarInput,
  type EngineMode,
} from '@mfaa/contracts';

import { AppError } from '../errors';
import type { GenerationTool, ToolConsent } from '../tool.registry';

export { AVATAR_TOOL_KEY };

export const MOCK_AVATAR_PROVIDER_KEY = 'mock.avatar';
export const REAL_AVATAR_PROVIDER_KEY = 'real.avatar';

/** 真实数字人供应商尚未接入时，明确返回 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费，也不编造接口。 */
export function realAvatarProviderNotConfiguredError(): AppError {
  return new AppError(
    ERROR_CODES.PROVIDER_NOT_CONFIGURED,
    503,
    '真实数字人供应商尚未配置，当前无法提交任务；请使用模拟模式（PROVIDER_MODE=mock）或等待管理员完成供应商接入',
  );
}

/** 授权声明的确定性哈希：版本 + 声明原文的 SHA-256（十六进制），与 ConsentRecord 一同落库用于合规审计。 */
export function avatarConsentHash(version: string = AVATAR_CONSENT_VERSION, statement: string = AVATAR_CONSENT_STATEMENT): string {
  return createHash('sha256').update(`${version}\n${statement}`).digest('hex');
}

export function avatarConsentForInput(): ToolConsent {
  return {
    type: AVATAR_CONSENT_TYPE,
    documentVersion: AVATAR_CONSENT_VERSION,
    documentHash: avatarConsentHash(),
    statement: AVATAR_CONSENT_STATEMENT,
  };
}

/**
 * 数字人口播工具定义：按文案长度 15 点 / 100 字（占位价，不足 100 字按 100 字计）；
 * 输入必须包含 consentConfirmed=true（未确认授权由 Schema 拒绝，不创建任务、不扣费）。
 * 提交时 JobService 会在同一事务内写入 ConsentRecord（只追加，带版本与哈希）。
 */
export function createAvatarTool(mode: EngineMode): GenerationTool<AvatarInput> {
  const mock = mode === 'mock';
  return {
    key: AVATAR_TOOL_KEY,
    displayName: '数字人',
    description: '选择预设演示形象与演示音色，输入口播文案与语速，生成口播视频（当前为模拟演示，不含真实语音与口型）。',
    internal: false,
    providerKey: mock ? MOCK_AVATAR_PROVIDER_KEY : REAL_AVATAR_PROVIDER_KEY,
    providerMode: mock ? 'MOCK' : 'REAL',
    isDemo: mock,
    inputSchema: avatarInputSchema,
    estimateCost: (input) => avatarCostForScript(input.script),
    summarizeInput: (input) => ({
      roleId: input.roleId,
      voiceId: input.voiceId,
      scriptLength: Array.from(input.script).length,
      speed: input.speed,
      aspectRatio: input.aspectRatio,
      consentConfirmed: input.consentConfirmed,
    }),
    consent: () => (mock ? avatarConsentForInput() : null),
    ...(mock ? {} : { unavailable: realAvatarProviderNotConfiguredError }),
  };
}
