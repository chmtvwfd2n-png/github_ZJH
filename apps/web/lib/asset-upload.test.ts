import { describe, expect, it } from 'vitest';

import { addTagToList, inferAssetKind, parseTagsInput, validateUploadFile } from './asset-upload';

function fileLike(name: string, type: string, size: number) {
  return { name, type, size };
}

describe('素材客户端预检', () => {
  it('按 MIME 或扩展名推断类型，拒绝 GIF/SVG 等不支持格式', () => {
    expect(inferAssetKind(fileLike('海报.png', 'image/png', 10))).toBe('IMAGE');
    expect(inferAssetKind(fileLike('配乐.mp3', '', 10))).toBe('AUDIO');
    expect(inferAssetKind(fileLike('口播.m4a', 'audio/mp4', 10))).toBe('AUDIO');
    expect(inferAssetKind(fileLike('展示.mp4', 'video/mp4', 10))).toBe('VIDEO');
    expect(inferAssetKind(fileLike('照片.jpg', 'application/octet-stream', 10))).toBe('IMAGE');
    expect(inferAssetKind(fileLike('动图.gif', 'image/gif', 10))).toBeNull();
    expect(inferAssetKind(fileLike('矢量.svg', 'image/svg+xml', 10))).toBeNull();
    expect(inferAssetKind(fileLike('伪装.jpg', 'text/html', 10))).toBeNull();
  });

  it('按类型校验空文件与大小上限', () => {
    expect(validateUploadFile(fileLike('a.png', 'image/png', 1024))).toBeNull();
    expect(validateUploadFile(fileLike('a.png', 'image/png', 0))).toContain('为空');
    expect(validateUploadFile(fileLike('a.gif', 'image/gif', 10))).toContain('不支持的文件类型');
    expect(validateUploadFile(fileLike('big.png', 'image/png', 10 * 1024 * 1024 + 1))).toContain('10 MB');
    expect(validateUploadFile(fileLike('big.wav', 'audio/wav', 20 * 1024 * 1024 + 1))).toContain('20 MB');
    expect(validateUploadFile(fileLike('big.mp4', 'video/mp4', 200 * 1024 * 1024 + 1))).toContain('200 MB');
    // 边界值允许
    expect(validateUploadFile(fileLike('ok.png', 'image/png', 10 * 1024 * 1024))).toBeNull();
  });

  it('解析与校验标签：支持中英文逗号、去重、数量与长度限制', () => {
    expect(parseTagsInput('海报, 春季，海报 ,新品')).toEqual(['海报', '春季', '新品']);

    const first = addTagToList([], '海报，春季');
    expect(first.error).toBeNull();
    expect(first.tags).toEqual(['海报', '春季']);

    expect(addTagToList(first.tags, '海报').error).toBe('标签已存在');
    expect(addTagToList(first.tags, '   ').error).toBe('请输入标签内容');
    expect(addTagToList(first.tags, '这个标签实在是太长超过十六个字符了').error).toContain('16');

    const full = Array.from({ length: 10 }, (_, index) => `标签${index}`);
    expect(addTagToList(full, '再来一个').error).toContain('最多添加 10 个标签');
    // 与已有标签重复时即使已满也不报数量错误
    expect(addTagToList(full, '标签0').error).toBe('标签已存在');
    // 一次添加多个但都合法
    const multi = addTagToList(['海报'], '新品, 爆款');
    expect(multi.error).toBeNull();
    expect(multi.tags).toEqual(['海报', '新品', '爆款']);
  });
});
