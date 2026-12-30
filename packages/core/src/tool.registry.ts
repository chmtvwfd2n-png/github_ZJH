import { ERROR_CODES, type EngineMode } from '@mfaa/contracts';
import type { PrismaClient } from '@mfaa/db';
import type { ZodTypeAny } from 'zod';

import { AppError } from './errors';

/** 工具输入校验可用的上下文（例如校验参考图是否属于当前工作空间）。 */
export interface ToolInputContext {
  db: PrismaClient;
  workspaceId: string;
  userId: string;
}

/**
 * 可提交的生成工具定义（服务端计价与输入校验的唯一事实来源）。
 * 未注册或未开放的工具一律返回 TOOL_NOT_AVAILABLE，Provider 未配置返回 PROVIDER_NOT_CONFIGURED，
 * 均不创建任务、不扣费。
 */
export interface GenerationTool<Input = unknown> {
  key: string;
  displayName: string;
  description: string;
  /** 内部测试工具：不出现在用户界面与工具目录中 */
  internal: boolean;
  providerKey: string;
  providerMode: 'MOCK' | 'REAL';
  /** 模拟/演示结果标识：必须如实为 true，界面需展示“演示/模拟生成” */
  isDemo: boolean;
  inputSchema: ZodTypeAny;
  /** 服务端计价（绝不信任客户端传入的金额） */
  estimateCost(input: Input): number;
  /** 脱敏后的输入摘要：可写入审计日志、调用日志与任务列表，不得包含完整提示词等原文 */
  summarizeInput(input: Input): Record<string, unknown>;
  /** 需要访问数据库的异步输入校验（如参考图归属）；失败应抛出 AppError(VALIDATION_ERROR) */
  validateInput?(input: Input, context: ToolInputContext): Promise<void>;
  /** 工具当前是否不可用（如真实供应商未配置）；返回应抛出的 AppError */
  unavailable?(): AppError;
  /**
   * 授权确认声明（如数字人口播）：提交时由 JobService 在同一事务内写入只追加的 ConsentRecord，
   * 携带文档版本、声明原文与哈希；返回 null 表示该工具无需授权记录。
   */
  consent?(input: Input): ToolConsent | null;
}

/** 写入 ConsentRecord 的授权确认声明（文档版本 + 声明原文 + 哈希） */
export interface ToolConsent {
  type: string;
  documentVersion: string;
  documentHash: string;
  statement: string;
}

export function toolNotAvailableError(): AppError {
  return new AppError(ERROR_CODES.TOOL_NOT_AVAILABLE, 400, '该工具暂未开放，当前无法提交任务');
}

export class ToolRegistry {
  private readonly tools: Map<string, GenerationTool>;

  constructor(tools: readonly GenerationTool[]) {
    this.tools = new Map(tools.map((tool) => [tool.key, tool]));
  }

  get(key: string): GenerationTool | undefined {
    return this.tools.get(key);
  }

  requireAvailable(key: string): GenerationTool {
    const tool = this.tools.get(key);
    if (!tool) {
      throw toolNotAvailableError();
    }
    if (tool.unavailable) {
      throw tool.unavailable();
    }
    return tool;
  }

  list(): GenerationTool[] {
    return [...this.tools.values()];
  }
}

export interface ToolRegistryOptions {
  engineMode: EngineMode;
  internalToolsEnabled: boolean;
}
