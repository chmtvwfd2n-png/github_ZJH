import { describe, expect, it } from 'vitest';

import {
  buildResultDownloadName,
  clampStrength,
  copyButtonLabel,
  copyTextFromJobDetail,
  isSelectableReference,
  isVideoResult,
  promptFromJobDetail,
  toolDisplayName,
} from './image-generation';
import {
  IMAGE_STRENGTH_DEFAULT,
  IMAGE_STRENGTH_MAX,
  IMAGE_STRENGTH_MIN,
  imageToImageInputSchema,
  textToImageInputSchema,
} from '@mfaa/contracts';

describe('图片/视频生成本地辅助函数', () => {
  it('重绘强度收敛到合法范围并保留两位小数', () => {
    expect(clampStrength(Number.NaN)).toBe(IMAGE_STRENGTH_DEFAULT);
    expect(clampStrength(-1)).toBe(IMAGE_STRENGTH_MIN);
    expect(clampStrength(5)).toBe(IMAGE_STRENGTH_MAX);
    expect(clampStrength(0.666)).toBe(0.67);
    expect(clampStrength(0.6)).toBe(0.6);
  });

  it('结果下载文件名包含工具名、任务短 ID、序号与扩展名', () => {
    expect(buildResultDownloadName('text-to-image', 'abcdef12-3456-7890-abcd-ef1234567890', 0, 'image/png')).toBe(
      '文生图-演示-abcdef12-1.png',
    );
    expect(buildResultDownloadName('image-to-image', 'abcdef12-3456-7890-abcd-ef1234567890', 1, 'image/webp')).toBe(
      '图生图-演示-abcdef12-2.webp',
    );
    expect(buildResultDownloadName('avatar', 'abcdef12-3456-7890-abcd-ef1234567890', 0, 'video/mp4')).toBe(
      '数字人-演示-abcdef12-1.mp4',
    );
    expect(buildResultDownloadName('text-to-video', 'abcdef12-3456-7890-abcd-ef1234567890', 0, 'video/mp4')).toBe(
      '文生视频-演示-abcdef12-1.mp4',
    );
    expect(buildResultDownloadName('image-to-video', 'abcdef12-3456-7890-abcd-ef1234567890', 0, 'video/mp4')).toBe(
      '图生视频-演示-abcdef12-1.mp4',
    );
    expect(buildResultDownloadName('upscale', 'abcdef12-3456-7890-abcd-ef1234567890', 0, 'image/png')).toBe(
      '高清修复-演示-abcdef12-1.png',
    );
    expect(buildResultDownloadName('video-to-prompt', 'abcdef12-3456-7890-abcd-ef1234567890', 0, 'image/png')).toBe(
      '视频反推提示词-演示-abcdef12-1.png',
    );
    expect(buildResultDownloadName('remix', 'abcdef12-3456-7890-abcd-ef1234567890', 0, 'video/mp4')).toBe(
      '混剪-演示-abcdef12-1.mp4',
    );
    expect(toolDisplayName('unknown')).toBe('生成结果');
  });

  it('仅从任务详情读取提示词，参考图必须是图片素材', () => {
    expect(promptFromJobDetail({ input: { prompt: '春季新品' } } as never)).toBe('春季新品');
    expect(promptFromJobDetail({ input: {} } as never)).toBe('');
    expect(promptFromJobDetail(null)).toBe('');
    expect(isSelectableReference({ kind: 'IMAGE' })).toBe(true);
    expect(isSelectableReference({ kind: 'AUDIO' })).toBe(false);
    expect(isSelectableReference(null)).toBe(false);
  });

  it('复制文案：图片工具取提示词，数字人取口播文案；视频结果按 resultType 或 mimeType 识别', () => {
    expect(copyTextFromJobDetail({ toolKey: 'text-to-image', input: { prompt: '春季新品' } } as never)).toBe('春季新品');
    expect(copyTextFromJobDetail({ toolKey: 'text-to-video', input: { prompt: '门店探店镜头' } } as never)).toBe('门店探店镜头');
    expect(copyButtonLabel('text-to-video')).toBe('复制提示词');
    expect(copyTextFromJobDetail({ toolKey: 'image-to-video', input: { prompt: '让海报动起来' } } as never)).toBe('让海报动起来');
    expect(copyTextFromJobDetail({ toolKey: 'upscale', input: { assetId: 'x', factor: 2, sharpen: 0.5 } } as never)).toBe('');
    expect(copyButtonLabel('upscale')).toBe('复制提示词');
    // 输入中没有提示词的工具（如视频反推提示词）可回退到结果文本
    expect(
      copyTextFromJobDetail({ toolKey: 'video-to-prompt', input: { assetId: 'x', purpose: 'remix', focus: 'shot' } } as never, '【模拟反推】模板'),
    ).toBe('【模拟反推】模板');
    expect(copyTextFromJobDetail({ toolKey: 'text-to-image', input: { prompt: '春季新品' } } as never, '回退文本')).toBe('春季新品');
    expect(copyButtonLabel('video-to-prompt')).toBe('复制提示词');
    // 混剪输入没有提示词，可复制的文案是可选画面字幕
    expect(copyTextFromJobDetail({ toolKey: 'remix', input: { assetIds: [], caption: '限时优惠进行中' } } as never)).toBe('限时优惠进行中');
    expect(copyTextFromJobDetail({ toolKey: 'remix', input: { assetIds: [] } } as never)).toBe('');
    expect(copyButtonLabel('remix')).toBe('复制字幕');
    expect(copyButtonLabel('image-to-video')).toBe('复制提示词');
    expect(copyTextFromJobDetail({ toolKey: 'avatar', input: { script: '欢迎来到直播间' } } as never)).toBe('欢迎来到直播间');
    expect(copyTextFromJobDetail({ toolKey: 'avatar', input: { prompt: '旧字段' } } as never)).toBe('');
    expect(copyTextFromJobDetail({ toolKey: 'text-to-image', input: { script: '不是提示词' } } as never)).toBe('');
    expect(copyTextFromJobDetail(null)).toBe('');
    expect(copyButtonLabel('avatar')).toBe('复制口播文案');
    expect(copyButtonLabel('text-to-image')).toBe('复制提示词');
    expect(isVideoResult({ resultType: 'VIDEO', mimeType: 'video/mp4' })).toBe(true);
    expect(isVideoResult({ resultType: 'IMAGE', mimeType: 'video/webm' })).toBe(true);
    expect(isVideoResult({ resultType: 'IMAGE', mimeType: 'image/png' })).toBe(false);
    expect(isVideoResult(null)).toBe(false);
  });

  it('表单 Schema 在提交前拦截非法输入（与服务端同一契约）', () => {
    expect(textToImageInputSchema.safeParse({ prompt: '  ', aspectRatio: '1:1', style: 'poster', count: 1 }).success).toBe(false);
    expect(
      textToImageInputSchema.safeParse({ prompt: '春季新品', aspectRatio: '1:1', style: 'poster', count: 2 }).success,
    ).toBe(true);
    expect(
      imageToImageInputSchema.safeParse({ assetId: 'bad', prompt: '国潮', strength: 0.6, style: 'guochao' }).success,
    ).toBe(false);
  });
});
