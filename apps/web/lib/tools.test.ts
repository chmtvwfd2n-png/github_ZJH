import { TOOL_CATALOG } from '@mfaa/contracts';
import { describe, expect, it } from 'vitest';

import { filterTools } from './tools';

describe('filterTools（首页工具搜索）', () => {
  it('空查询和纯空格返回全部工具', () => {
    expect(filterTools('')).toHaveLength(TOOL_CATALOG.length);
    expect(filterTools('   ')).toHaveLength(TOOL_CATALOG.length);
  });

  it('按分类“图片”过滤出文生图、图生图、高清修复', () => {
    const keys = filterTools('图片').map((tool) => tool.key);
    expect(keys).toEqual(expect.arrayContaining(['text-to-image', 'image-to-image', 'upscale']));
    expect(keys).not.toContain('avatar');
    expect(keys).not.toContain('text-to-video');
  });

  it('按名称“数字人”和关键词“短视频”过滤', () => {
    expect(filterTools('数字人').map((tool) => tool.key)).toContain('avatar');
    expect(filterTools('短视频').map((tool) => tool.key)).toEqual(expect.arrayContaining(['text-to-video', 'remix']));
  });

  it('不区分大小写，未匹配时返回空数组', () => {
    expect(filterTools('IMAGE').map((tool) => tool.key)).toEqual(
      expect.arrayContaining(['text-to-image', 'image-to-image', 'image-to-video']),
    );
    expect(filterTools('不存在的工具')).toEqual([]);
  });
});
