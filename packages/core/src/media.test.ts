import { describe, expect, it } from 'vitest';

import { declaredMimeFamily, detectMediaType, sanitizeOriginalName } from './media';

function bufferWithAscii(prefix: number[], text: string): Buffer {
  return Buffer.concat([Buffer.from(prefix), Buffer.from(text, 'latin1')]);
}

function ftyp(brand: string): Buffer {
  return bufferWithAscii([0x00, 0x00, 0x00, 0x18], `ftyp${brand}\0\0\0\0`);
}

describe('detectMediaType（魔数识别）', () => {
  it('识别允许的图片格式', () => {
    expect(detectMediaType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toMatchObject({ kind: 'IMAGE', mimeType: 'image/jpeg', ext: 'jpg' });
    expect(detectMediaType(bufferWithAscii([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'rest'))).toMatchObject({
      kind: 'IMAGE',
      mimeType: 'image/png',
      ext: 'png',
    });
    expect(detectMediaType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1'))).toMatchObject({ kind: 'IMAGE', mimeType: 'image/webp', ext: 'webp' });
  });

  it('识别允许的音频与视频格式', () => {
    expect(detectMediaType(Buffer.from('RIFF\0\0\0\0WAVEfmt ', 'latin1'))).toMatchObject({ kind: 'AUDIO', mimeType: 'audio/wav' });
    expect(detectMediaType(Buffer.from('OggS\0\x02', 'latin1'))).toMatchObject({ kind: 'AUDIO', mimeType: 'audio/ogg' });
    expect(detectMediaType(Buffer.from('ID3\x04\0', 'latin1'))).toMatchObject({ kind: 'AUDIO', mimeType: 'audio/mpeg' });
    expect(detectMediaType(Buffer.from([0xff, 0xfb, 0x90, 0x00]))).toMatchObject({ kind: 'AUDIO', mimeType: 'audio/mpeg' });
    expect(detectMediaType(ftyp('M4A '))).toMatchObject({ kind: 'AUDIO', mimeType: 'audio/mp4', ext: 'm4a' });
    expect(detectMediaType(ftyp('isom'))).toMatchObject({ kind: 'VIDEO', mimeType: 'video/mp4', ext: 'mp4' });
    expect(detectMediaType(ftyp('mp42'))).toMatchObject({ kind: 'VIDEO', mimeType: 'video/mp4' });
    expect(detectMediaType(ftyp('qt  '))).toMatchObject({ kind: 'VIDEO', mimeType: 'video/quicktime', ext: 'mov' });
    expect(detectMediaType(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]))).toMatchObject({ kind: 'VIDEO', mimeType: 'video/webm' });
  });

  it('拒绝伪装成图片的文本、HTML、SVG 与可执行文件', () => {
    expect(detectMediaType(Buffer.from('<html><script>alert(1)</script></html>'))).toBeNull();
    expect(detectMediaType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(detectMediaType(Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'latin1'))).toBeNull();
    expect(detectMediaType(Buffer.from('plain text renamed to .jpg'))).toBeNull();
    expect(detectMediaType(Buffer.alloc(0))).toBeNull();
  });

  it('声明 MIME 大类只认可 image/audio/video，其余忽略', () => {
    expect(declaredMimeFamily('image/jpeg')).toBe('image');
    expect(declaredMimeFamily('audio/mp4')).toBe('audio');
    expect(declaredMimeFamily('video/mp4; codecs=avc1')).toBe('video');
    expect(declaredMimeFamily('application/octet-stream')).toBeNull();
    expect(declaredMimeFamily('text/html')).toBeNull();
    expect(declaredMimeFamily(undefined)).toBeNull();
  });
});

describe('sanitizeOriginalName', () => {
  it('去除路径、控制字符并限制长度', () => {
    expect(sanitizeOriginalName('C:\\Users\\demo\\春季海报.png')).toBe('春季海报.png');
    expect(sanitizeOriginalName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeOriginalName('a\u0000b\nc.jpg')).toBe('abc.jpg');
    expect(sanitizeOriginalName('')).toBe('未命名素材');
    expect(Array.from(sanitizeOriginalName('长'.repeat(200))).length).toBe(120);
  });
});
