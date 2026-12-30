import type { EngineMode } from '@mfaa/contracts';

export interface CoreConfig {
  demoMode: boolean;
  sessionTtlDays: number;
  privacyPepper: string;
  engineMode: EngineMode;
  queueDriver: string;
  storageDriver: string;
}

/** 来自 HTTP 请求的最小上下文，用于审计；IP 会在领域服务内哈希后落库。 */
export interface RequestContext {
  ip?: string | undefined;
  userAgent?: string | undefined;
  requestId?: string | undefined;
}

export interface AuditContext {
  ipHash: string | null;
  requestId: string | null;
  userAgent: string | null;
}
