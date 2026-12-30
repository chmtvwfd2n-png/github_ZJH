import { z } from 'zod';

import type { GenerationTool } from '../tool.registry';

/**
 * 内部回显测试工具：仅用于验证任务队列、状态机与额度流水，不在界面与工具目录中暴露。
 * 生产环境默认不注册（INTERNAL_TOOLS_ENABLED=false），真实模式下也不可用。
 */
export const MOCK_ECHO_TOOL_KEY = 'mock.echo';
export const MOCK_ECHO_COST_CREDITS = 10;
export const MOCK_ECHO_DEFAULT_DELAY_MS = 30;
export const MOCK_ECHO_DEFAULT_STEPS = 3;

export const mockEchoInputSchema = z
  .object({
    text: z.string().trim().min(1, '请输入要回显的文本').max(500, '文本最多 500 个字符'),
    /** 模拟耗时（毫秒），用于测试进度、取消与超时 */
    delayMs: z.number().int().min(0).max(30_000).optional(),
    steps: z.number().int().min(1).max(5).optional(),
    failure: z.enum(['none', 'retryable', 'permanent']).optional(),
    failUntilAttempt: z.number().int().min(1).max(10).optional(),
  })
  .strict();

export type MockEchoInput = z.infer<typeof mockEchoInputSchema>;

export const MOCK_ECHO_TOOL: GenerationTool<MockEchoInput> = {
  key: MOCK_ECHO_TOOL_KEY,
  displayName: '内部回显测试（模拟）',
  description: '内部测试工具：不生成真实内容，仅用于验证任务队列与额度流水，不在界面中展示。',
  internal: true,
  providerKey: 'mock',
  providerMode: 'MOCK',
  isDemo: true,
  inputSchema: mockEchoInputSchema,
  estimateCost: () => MOCK_ECHO_COST_CREDITS,
  summarizeInput: (input) => ({
    textLength: Array.from(input.text).length,
    steps: input.steps ?? MOCK_ECHO_DEFAULT_STEPS,
    ...(input.delayMs !== undefined ? { delayMs: input.delayMs } : {}),
    failure: input.failure ?? 'none',
  }),
};
