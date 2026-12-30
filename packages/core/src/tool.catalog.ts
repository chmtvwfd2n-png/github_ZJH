import type { GenerationTool, ToolRegistryOptions } from './tool.registry';
import { ToolRegistry } from './tool.registry';
import { createAvatarTool } from './tools/avatar-tool';
import { createImageToImageTool, createTextToImageTool } from './tools/image-tools';
import { MOCK_ECHO_TOOL } from './tools/mock-echo';
import { createRemixTool } from './tools/remix-tool';
import { createUpscaleTool } from './tools/upscale-tool';
import { createVideoToPromptTool } from './tools/video-prompt-tool';
import { createImageToVideoTool, createTextToVideoTool } from './tools/video-tools';

/**
 * 生成服务端可用的工具注册表：
 * - 文生图 / 图生图 / 数字人口播 / 文生视频 / 图生视频 / 高清修复 / 视频反推提示词 / 混剪始终注册（模拟模式为可用的 Mock 演示；真实模式因供应商未配置返回 PROVIDER_NOT_CONFIGURED）
 * - 内部测试工具 mock.echo 仅在非生产且模拟引擎模式下注册
 */
export function createGenerationToolRegistry(options: ToolRegistryOptions): ToolRegistry {
  const tools: GenerationTool[] = [
    createTextToImageTool(options.engineMode),
    createImageToImageTool(options.engineMode),
    createAvatarTool(options.engineMode),
    createTextToVideoTool(options.engineMode),
    createImageToVideoTool(options.engineMode),
    createUpscaleTool(options.engineMode),
    createVideoToPromptTool(options.engineMode),
    createRemixTool(options.engineMode),
  ];
  if (options.internalToolsEnabled && options.engineMode === 'mock') {
    tools.push(MOCK_ECHO_TOOL);
  }
  return new ToolRegistry(tools);
}
