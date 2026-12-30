import type { AssetDto } from '@mfaa/contracts';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/prisma.service';
import { authed, cookieHeader, createTestApp, registerUser, type TestUser } from './helpers';

let app: NestFastifyApplication;

const binaryParser = (res: any, callback: (err: Error | null, body: Buffer) => void): void => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

interface UploadFixture {
  buffer: Buffer;
  filename: string;
  contentType: string;
}

async function makePng(width = 120, height = 80): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 79, g: 70, b: 229 } },
  })
    .png()
    .toBuffer();
}

function makeWav(payloadBytes: number): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + payloadBytes, 4);
  header.write('WAVE', 8, 'latin1');
  header.write('fmt ', 12, 'latin1');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36, 'latin1');
  header.writeUInt32LE(payloadBytes, 40);
  return Buffer.concat([header, Buffer.alloc(payloadBytes)]);
}

function makeFakeMp4(payloadBytes = 256): Buffer {
  const box = Buffer.alloc(24);
  box.writeUInt32BE(24, 0);
  box.write('ftyp', 4, 'latin1');
  box.write('isom', 8, 'latin1');
  box.writeUInt32BE(0, 12);
  box.write('isomiso2', 16, 'latin1');
  return Buffer.concat([box, Buffer.alloc(payloadBytes)]);
}

function makeFakeMp3(payloadBytes = 128): Buffer {
  return Buffer.concat([Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00', 'latin1'), Buffer.alloc(payloadBytes)]);
}

function uploadAsset(
  user: TestUser,
  file: UploadFixture,
  fields: Record<string, string> = {},
  workspaceId: string = user.workspaceId,
): request.Test {
  let req = authed(app, user, 'post', `/api/v1/workspaces/${workspaceId}/assets`);
  for (const [key, value] of Object.entries(fields)) {
    req = req.field(key, value);
  }
  return req.attach('file', file.buffer, { filename: file.filename, contentType: file.contentType });
}

function fetchFile(url: string, range?: string): request.Test {
  let req = request(app.getHttpServer()).get(url).buffer(true).parse(binaryParser);
  if (range) {
    req = req.set('Range', range);
  }
  return req;
}

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
});

describe('素材上传、签名访问与校验', () => {
  it('上传 PNG：生成缩略图、记录尺寸，支持预览、Range 读取、下载与过期/篡改校验', async () => {
    const user = await registerUser(app);
    const png = await makePng(120, 80);
    const response = await uploadAsset(
      user,
      { buffer: png, filename: '春季海报.png', contentType: 'image/png' },
      { category: 'PRODUCT', tags: '海报, 春季, 海报' },
    ).expect(201);

    const asset = response.body as AssetDto;
    expect(asset).toMatchObject({
      workspaceId: user.workspaceId,
      kind: 'IMAGE',
      name: '春季海报.png',
      mimeType: 'image/png',
      sizeBytes: png.length,
      width: 120,
      height: 80,
      category: 'PRODUCT',
      source: 'UPLOAD',
    });
    expect(asset.tags.sort()).toEqual(['春季', '海报'].sort());
    expect(asset.urls.content.startsWith('/api/v1/files/')).toBe(true);
    expect(asset.urls.download.startsWith('/api/v1/files/')).toBe(true);
    expect(asset.urls.thumbnail?.startsWith('/api/v1/files/')).toBe(true);

    // 原图（完整）
    const full = await fetchFile(asset.urls.content).expect(200);
    expect(full.headers['content-type']).toContain('image/png');
    expect(full.headers['accept-ranges']).toBe('bytes');
    expect(full.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(full.body as Buffer, png)).toBe(0);

    // Range 读取（视频/音频拖动依赖）
    const partial = await fetchFile(asset.urls.content, 'bytes=0-7').expect(206);
    expect(partial.headers['content-range']).toBe(`bytes 0-7/${png.length}`);
    expect(partial.headers['content-length']).toBe('8');
    expect(Buffer.compare(partial.body as Buffer, png.subarray(0, 8))).toBe(0);

    // 非法 Range
    const invalidRange = await request(app.getHttpServer())
      .get(asset.urls.content)
      .set('Range', `bytes=${png.length + 10}-`)
      .expect(416);
    expect(invalidRange.headers['content-range']).toBe(`bytes */${png.length}`);

    // 缩略图（WebP）
    const thumb = await request(app.getHttpServer()).get(asset.urls.thumbnail ?? '').expect(200);
    expect(thumb.headers['content-type']).toContain('image/webp');
    expect(Number(thumb.headers['content-length'])).toBeGreaterThan(0);

    // 下载：302 到带 attachment 的签名地址
    const downloadRedirect = await request(app.getHttpServer())
      .get(`/api/v1/assets/${asset.id}/download`)
      .set('Cookie', cookieHeader(user.jar))
      .expect(302);
    const location = downloadRedirect.headers.location as string;
    expect(location.startsWith('/api/v1/files/')).toBe(true);
    const downloaded = await fetchFile(location).expect(200);
    expect(downloaded.headers['content-disposition']).toContain('attachment;');
    expect(downloaded.headers['content-disposition']).toContain(encodeURIComponent('春季海报.png'));

    // 内容预览：302 到内联签名地址
    const contentRedirect = await request(app.getHttpServer())
      .get(`/api/v1/assets/${asset.id}/content`)
      .set('Cookie', cookieHeader(user.jar))
      .expect(302);
    expect(contentRedirect.headers.location).toMatch(/^\/api\/v1\/files\//);

    // 篡改签名 → 403；伪造 token → 403
    const token = asset.urls.content.split('/').pop() ?? '';
    const tampered = `${token.slice(0, -3)}${token.endsWith('abc') ? 'xyz' : 'abc'}`;
    const tamperedRes = await request(app.getHttpServer()).get(`/api/v1/files/${tampered}`).expect(403);
    expect(tamperedRes.body.error.code).toBe('SIGNED_URL_INVALID');
    const forgedRes = await request(app.getHttpServer()).get('/api/v1/files/forged.token').expect(403);
    expect(forgedRes.body.error.code).toBe('SIGNED_URL_INVALID');

    // 用量联动
    const usage = await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/usage`).expect(200);
    expect(usage.body).toMatchObject({ assetCount: 1, storageUsedBytes: png.length, creditsAvailable: 200 });
  });

  it('音频（WAV/MP3）与视频（MP4）可上传并如实记录类型；无缩略图', async () => {
    const user = await registerUser(app);
    const wav = makeWav(2048);
    const audioRes = await uploadAsset(user, { buffer: wav, filename: '口播配乐.wav', contentType: 'audio/wav' }).expect(201);
    const audio = audioRes.body as AssetDto;
    expect(audio).toMatchObject({ kind: 'AUDIO', mimeType: 'audio/wav', sizeBytes: wav.length, width: null, height: null, category: 'GENERAL' });
    expect(audio.urls.thumbnail).toBeNull();
    const audioContent = await fetchFile(audio.urls.content, 'bytes=0-11').expect(206);
    expect(audioContent.headers['content-type']).toContain('audio/wav');
    expect((audioContent.body as Buffer).subarray(0, 4).toString('latin1')).toBe('RIFF');

    const mp3 = makeFakeMp3();
    const mp3Res = await uploadAsset(user, { buffer: mp3, filename: '背景音乐.mp3', contentType: 'audio/mpeg' }).expect(201);
    expect(mp3Res.body).toMatchObject({ kind: 'AUDIO', mimeType: 'audio/mpeg', width: null });

    const mp4 = makeFakeMp4();
    const videoRes = await uploadAsset(user, { buffer: mp4, filename: '商品展示.mp4', contentType: 'video/mp4' }, { category: 'OTHER' }).expect(201);
    const video = videoRes.body as AssetDto;
    expect(video).toMatchObject({ kind: 'VIDEO', mimeType: 'video/mp4', sizeBytes: mp4.length, category: 'OTHER' });
    expect(video.urls.thumbnail).toBeNull();
    const videoHead = await fetchFile(video.urls.content, 'bytes=0-11').expect(206);
    expect(videoHead.headers['content-type']).toContain('video/mp4');
    expect((videoHead.body as Buffer).subarray(4, 8).toString('latin1')).toBe('ftyp');
  });

  it('拒绝伪装文件、声明类型不一致、超限、空文件与缺少文件；失败上传不产生素材与残留用量', async () => {
    const user = await registerUser(app);
    const png = await makePng(40, 40);

    const html = await uploadAsset(user, {
      buffer: Buffer.from('<html><script>alert(1)</script></html>'),
      filename: '伪装.jpg',
      contentType: 'image/jpeg',
    }).expect(415);
    expect(html.body.error.code).toBe('ASSET_TYPE_NOT_ALLOWED');

    const svg = await uploadAsset(user, {
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      filename: 'icon.svg',
      contentType: 'image/svg+xml',
    }).expect(415);
    expect(svg.body.error.code).toBe('ASSET_TYPE_NOT_ALLOWED');

    const mismatch = await uploadAsset(user, { buffer: png, filename: '图片.png', contentType: 'video/mp4' }).expect(415);
    expect(mismatch.body.error.code).toBe('ASSET_TYPE_MISMATCH');

    // 测试环境 MAX_IMAGE_MB=1：在合法 PNG 后追加填充字节使大小超限（大小校验先于图片解析）
    const oversized = Buffer.concat([png, Buffer.alloc(1024 * 1024 + 16)]);
    const tooLarge = await uploadAsset(user, { buffer: oversized, filename: '超大图.png', contentType: 'image/png' }).expect(413);
    expect(tooLarge.body.error.code).toBe('ASSET_TOO_LARGE');
    expect(tooLarge.body.error.message).toContain('1 MB');

    // 声明 application/octet-stream 时忽略声明，以魔数为准
    const empty = await uploadAsset(user, { buffer: Buffer.alloc(0), filename: '空文件.png', contentType: 'image/png' });
    expect(empty.status).toBe(400);
    expect(['ASSET_INVALID', 'VALIDATION_ERROR']).toContain(empty.body.error.code);

    // 没有文件，只有普通字段
    const noFile = await authed(app, user, 'post', `/api/v1/workspaces/${user.workspaceId}/assets`).field('category', 'PRODUCT');
    const noFileRes = await noFile;
    expect(noFileRes.status).toBe(400);
    expect(noFileRes.body.error.code).toBe('VALIDATION_ERROR');

    // 非法分类字段
    const badCategory = await uploadAsset(
      user,
      { buffer: png, filename: '图.png', contentType: 'image/png' },
      { category: 'NOT_A_CATEGORY' },
    ).expect(400);
    expect(badCategory.body.error.code).toBe('VALIDATION_ERROR');

    // 失败上传不留下素材与空间占用
    const list = await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/assets`).expect(200);
    expect(list.body.items).toHaveLength(0);
    const usage = await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/usage`).expect(200);
    expect(usage.body).toMatchObject({ assetCount: 0, storageUsedBytes: 0 });
  });

  it('上传缺少 CSRF Token 时被拒绝；非成员不能向他人工作空间上传', async () => {
    const alice = await registerUser(app);
    const bob = await registerUser(app);
    const png = await makePng(32, 32);

    const noCsrf = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${alice.workspaceId}/assets`)
      .set('Cookie', cookieHeader(alice.jar))
      .attach('file', png, { filename: 'a.png', contentType: 'image/png' })
      .expect(403);
    expect(noCsrf.body.error.code).toBe('FORBIDDEN');

    const crossWorkspace = await uploadAsset(bob, { buffer: png, filename: 'b.png', contentType: 'image/png' }, {}, alice.workspaceId).expect(404);
    expect(crossWorkspace.body.error.code).toBe('NOT_FOUND');

    const list = await authed(app, alice, 'get', `/api/v1/workspaces/${alice.workspaceId}/assets`).expect(200);
    expect(list.body.items).toHaveLength(0);
  });
});

describe('素材筛选、搜索、排序与分页', () => {
  let user: TestUser;
  let imageId = '';
  let backgroundId = '';
  let audioId = '';

  beforeAll(async () => {
    user = await registerUser(app, { email: `assets-filter-${crypto.randomUUID()}@example.com` });
    const png = await makePng(100, 60);
    const first = await uploadAsset(
      user,
      { buffer: png, filename: '春季新品海报.png', contentType: 'image/png' },
      { category: 'PRODUCT', tags: '海报, 春季' },
    ).expect(201);
    imageId = first.body.id;
    const second = await uploadAsset(
      user,
      { buffer: png, filename: '门店背景图.png', contentType: 'image/png' },
      { category: 'BACKGROUND', tags: '门店' },
    ).expect(201);
    backgroundId = second.body.id;
    const third = await uploadAsset(
      user,
      { buffer: makeWav(1500), filename: '口播配乐.wav', contentType: 'audio/wav' },
      { category: 'BGM', tags: '配乐' },
    ).expect(201);
    audioId = third.body.id;
  });

  const list = (query: string) => authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/assets${query}`);

  it('类型、分类、标签、关键词筛选与组合筛选', async () => {
    const all = await list('').expect(200);
    expect(all.body.items).toHaveLength(3);
    expect(all.body.availableTags).toEqual(expect.arrayContaining(['海报', '春季', '门店', '配乐']));

    const images = await list('?kind=IMAGE').expect(200);
    expect(images.body.items.map((item: AssetDto) => item.id).sort()).toEqual([imageId, backgroundId].sort());

    const audio = await list('?kind=AUDIO').expect(200);
    expect(audio.body.items.map((item: AssetDto) => item.id)).toEqual([audioId]);

    const product = await list('?category=PRODUCT').expect(200);
    expect(product.body.items.map((item: AssetDto) => item.id)).toEqual([imageId]);

    const tagged = await list(`?tag=${encodeURIComponent('门店')}`).expect(200);
    expect(tagged.body.items.map((item: AssetDto) => item.id)).toEqual([backgroundId]);

    const keyword = await list(`?q=${encodeURIComponent('新品')}`).expect(200);
    expect(keyword.body.items.map((item: AssetDto) => item.id)).toEqual([imageId]);

    const combined = await list(`?kind=AUDIO&category=BGM&tag=${encodeURIComponent('配乐')}`).expect(200);
    expect(combined.body.items.map((item: AssetDto) => item.id)).toEqual([audioId]);

    const none = await list('?q=不存在的关键词').expect(200);
    expect(none.body.items).toHaveLength(0);
    // 筛选结果为空时仍返回全部标签，便于切换筛选
    expect(none.body.availableTags).toEqual(expect.arrayContaining(['海报', '门店', '配乐']));

    const badKind = await list('?kind=DOCUMENT').expect(400);
    expect(badKind.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('按大小排序与游标分页', async () => {
    const bySize = await list('?sort=size').expect(200);
    expect(bySize.body.items[0].id).toBe(audioId);

    const page1 = await list('?limit=2').expect(200);
    expect(page1.body.items).toHaveLength(2);
    expect(page1.body.nextCursor).toBeTruthy();

    const page2 = await list(`?limit=2&cursor=${page1.body.nextCursor}`).expect(200);
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.nextCursor).toBeNull();
    const ids = [...page1.body.items, ...page2.body.items].map((item: AssetDto) => item.id).sort();
    expect(ids).toEqual([imageId, backgroundId, audioId].sort());

    const invalidCursor = await list(`?cursor=${crypto.randomUUID()}`).expect(400);
    expect(invalidCursor.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('分页游标不能跨工作空间使用', async () => {
    const other = await registerUser(app);
    const page1 = await list('?limit=1').expect(200);
    const cross = await authed(app, other, 'get', `/api/v1/workspaces/${other.workspaceId}/assets?cursor=${page1.body.nextCursor}`).expect(400);
    expect(cross.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('素材编辑、批量操作与删除', () => {
  it('重命名、修改分类与标签；非法输入被拒绝；标签去重', async () => {
    const user = await registerUser(app);
    const png = await makePng();
    const created = await uploadAsset(user, { buffer: png, filename: '原始名称.png', contentType: 'image/png' }).expect(201);
    const id = created.body.id as string;

    const updated = await authed(app, user, 'patch', `/api/v1/assets/${id}`)
      .send({ name: '  主图-已改名  ', category: 'PRODUCT', tags: ['新品', '主图', '新品', '  主图  '] })
      .expect(200);
    expect(updated.body).toMatchObject({ name: '主图-已改名', category: 'PRODUCT' });
    expect(updated.body.tags.sort()).toEqual(['主图', '新品'].sort());

    const fetched = await authed(app, user, 'get', `/api/v1/assets/${id}`).expect(200);
    expect(fetched.body).toMatchObject({ name: '主图-已改名', category: 'PRODUCT' });
    expect(fetched.body.urls.content.startsWith('/api/v1/files/')).toBe(true);

    const search = await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/assets?q=${encodeURIComponent('改名')}`).expect(200);
    expect(search.body.items.map((item: AssetDto) => item.id)).toEqual([id]);
    const byTag = await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/assets?tag=${encodeURIComponent('新品')}`).expect(200);
    expect(byTag.body.items.map((item: AssetDto) => item.id)).toEqual([id]);

    await authed(app, user, 'patch', `/api/v1/assets/${id}`).send({}).expect(400);
    await authed(app, user, 'patch', `/api/v1/assets/${id}`).send({ name: '   ' }).expect(400);
    await authed(app, user, 'patch', `/api/v1/assets/${id}`).send({ name: '长'.repeat(121) }).expect(400);
    await authed(app, user, 'patch', `/api/v1/assets/${id}`).send({ category: 'UNKNOWN' }).expect(400);
    const badTag = await authed(app, user, 'patch', `/api/v1/assets/${id}`).send({ tags: ['合法', 'a,b'] }).expect(400);
    expect(badTag.body.error.code).toBe('VALIDATION_ERROR');
    const tooManyTags = await authed(app, user, 'patch', `/api/v1/assets/${id}`)
      .send({ tags: Array.from({ length: 11 }, (_, index) => `标签${index}`) })
      .expect(400);
    expect(tooManyTags.body.error.code).toBe('VALIDATION_ERROR');

    const unchanged = await authed(app, user, 'get', `/api/v1/assets/${id}`).expect(200);
    expect(unchanged.body.tags.sort()).toEqual(['主图', '新品'].sort());
    await authed(app, user, 'patch', `/api/v1/assets/${crypto.randomUUID()}`).send({ name: 'x' }).expect(404);
  });

  it('批量编辑：修改分类、添加与移除标签；标签超限或包含无权素材时整批不生效', async () => {
    const user = await registerUser(app);
    const other = await registerUser(app);
    const png = await makePng(64, 64);
    const first = await uploadAsset(user, { buffer: png, filename: '图一.png', contentType: 'image/png' }, { tags: '已有' }).expect(201);
    const second = await uploadAsset(user, { buffer: png, filename: '图二.png', contentType: 'image/png' }, { tags: '已有' }).expect(201);
    const ids = [first.body.id as string, second.body.id as string];

    const batch1 = await authed(app, user, 'post', '/api/v1/assets/batch-update')
      .send({ ids, category: 'REFERENCE', addTags: ['批量', '参考'] })
      .expect(200);
    expect(batch1.body.updatedIds.sort()).toEqual([...ids].sort());

    const after1 = await Promise.all(ids.map((id) => authed(app, user, 'get', `/api/v1/assets/${id}`).expect(200)));
    for (const item of after1) {
      expect(item.body.category).toBe('REFERENCE');
      expect(item.body.tags).toEqual(expect.arrayContaining(['已有', '批量', '参考']));
    }

    await authed(app, user, 'post', '/api/v1/assets/batch-update')
      .send({ ids, removeTags: ['参考', '批量'], addTags: ['统一'] })
      .expect(200);
    const after2 = await Promise.all(ids.map((id) => authed(app, user, 'get', `/api/v1/assets/${id}`).expect(200)));
    for (const item of after2) {
      expect(item.body.tags.sort()).toEqual(['已有', '统一'].sort());
    }

    // 再加 9 个标签会超过 10 个上限 → 整批拒绝且不部分生效
    const extraNine = Array.from({ length: 9 }, (_, index) => `扩展${index}`);
    const overLimit = await authed(app, user, 'post', '/api/v1/assets/batch-update').send({ ids, addTags: extraNine }).expect(400);
    expect(overLimit.body.error.code).toBe('VALIDATION_ERROR');
    const afterRejected = await authed(app, user, 'get', `/api/v1/assets/${ids[0]}`).expect(200);
    expect(afterRejected.body.tags.sort()).toEqual(['已有', '统一'].sort());

    // 包含他人素材：整批 404，自己的素材也不被修改
    const others = await uploadAsset(other, { buffer: png, filename: '他人.png', contentType: 'image/png' }).expect(201);
    const mixed = await authed(app, user, 'post', '/api/v1/assets/batch-update')
      .send({ ids: [ids[0], others.body.id], category: 'OTHER' })
      .expect(404);
    expect(mixed.body.error.code).toBe('NOT_FOUND');
    const afterMixed = await authed(app, user, 'get', `/api/v1/assets/${ids[0]}`).expect(200);
    expect(afterMixed.body.category).toBe('REFERENCE');
    const othersStill = await authed(app, other, 'get', `/api/v1/assets/${others.body.id}`).expect(200);
    expect(othersStill.body.category).toBe('GENERAL');

    await authed(app, user, 'post', '/api/v1/assets/batch-update').send({ ids, category: 'OTHER' }).expect(200);
    await authed(app, user, 'post', '/api/v1/assets/batch-update').send({ ids, addTags: [] }).expect(400);
  });

  it('单个删除与批量删除：软删除、物理文件清理、用量释放、签名链接失效', async () => {
    const user = await registerUser(app);
    const png = await makePng();
    const wav = makeWav(1000);
    const first = await uploadAsset(user, { buffer: png, filename: '删除一.png', contentType: 'image/png' }).expect(201);
    const second = await uploadAsset(user, { buffer: png, filename: '删除二.png', contentType: 'image/png' }).expect(201);
    const third = await uploadAsset(user, { buffer: wav, filename: '删除三.wav', contentType: 'audio/wav' }).expect(201);

    const deleted = await authed(app, user, 'delete', `/api/v1/assets/${first.body.id}`).expect(200);
    expect(deleted.body).toEqual({ deleted: true, id: first.body.id });
    await authed(app, user, 'get', `/api/v1/assets/${first.body.id}`).expect(404);
    await authed(app, user, 'delete', `/api/v1/assets/${first.body.id}`).expect(404);
    // 原签名链接对应文件已被清理
    const gone = await request(app.getHttpServer()).get(first.body.urls.content as string).expect(404);
    expect(gone.body.error.code).toBe('NOT_FOUND');
    const thumbGone = await request(app.getHttpServer()).get(first.body.urls.thumbnail as string).expect(404);
    expect(thumbGone.body.error.code).toBe('NOT_FOUND');

    const usageAfterOne = await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/usage`).expect(200);
    expect(usageAfterOne.body).toMatchObject({
      assetCount: 2,
      storageUsedBytes: (second.body.sizeBytes as number) + (third.body.sizeBytes as number),
    });

    const batch = await authed(app, user, 'post', '/api/v1/assets/batch-delete')
      .send({ ids: [second.body.id, third.body.id] })
      .expect(200);
    expect(batch.body.deletedIds.sort()).toEqual([second.body.id, third.body.id].sort());

    const list = await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/assets`).expect(200);
    expect(list.body.items).toHaveLength(0);
    expect(list.body.availableTags).toEqual([]);
    const usage = await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/usage`).expect(200);
    expect(usage.body).toMatchObject({ assetCount: 0, storageUsedBytes: 0 });

    await authed(app, user, 'post', '/api/v1/assets/batch-delete').send({ ids: [second.body.id] }).expect(404);
  });

  it('权限隔离：不能读取、修改、删除、批量操作或下载他人素材，列表互不可见', async () => {
    const alice = await registerUser(app);
    const bob = await registerUser(app);
    const png = await makePng(48, 48);
    const aliceAsset = await uploadAsset(alice, { buffer: png, filename: 'Alice私有素材.png', contentType: 'image/png' }, { tags: '私有' }).expect(201);
    const bobAsset = await uploadAsset(bob, { buffer: png, filename: 'Bob素材.png', contentType: 'image/png' }).expect(201);
    const id = aliceAsset.body.id as string;

    await authed(app, bob, 'get', `/api/v1/assets/${id}`).expect(404);
    await authed(app, bob, 'patch', `/api/v1/assets/${id}`).send({ name: '篡改' }).expect(404);
    await authed(app, bob, 'delete', `/api/v1/assets/${id}`).expect(404);
    await authed(app, bob, 'get', `/api/v1/assets/${id}/content`).expect(404);
    await authed(app, bob, 'get', `/api/v1/assets/${id}/download`).expect(404);
    await authed(app, bob, 'get', `/api/v1/workspaces/${alice.workspaceId}/assets`).expect(404);
    await authed(app, bob, 'get', `/api/v1/workspaces/${alice.workspaceId}/assets?tag=${encodeURIComponent('私有')}`).expect(404);

    const batchDelete = await authed(app, bob, 'post', '/api/v1/assets/batch-delete').send({ ids: [bobAsset.body.id, id] }).expect(404);
    expect(batchDelete.body.error.code).toBe('NOT_FOUND');
    const bobList = await authed(app, bob, 'get', `/api/v1/workspaces/${bob.workspaceId}/assets`).expect(200);
    expect(bobList.body.items.map((item: AssetDto) => item.id)).toEqual([bobAsset.body.id]);
    expect(bobList.body.availableTags).toEqual([]);

    const aliceStill = await authed(app, alice, 'get', `/api/v1/assets/${id}`).expect(200);
    expect(aliceStill.body).toMatchObject({ name: 'Alice私有素材.png', tags: ['私有'] });
    const bobStill = await authed(app, bob, 'get', `/api/v1/assets/${bobAsset.body.id}`).expect(200);
    expect(bobStill.body.name).toBe('Bob素材.png');
  });

  it('数量上限与存储空间配额生效，并返回清晰错误码', async () => {
    const user = await registerUser(app);
    const png = await makePng(32, 32);
    for (let index = 0; index < 3; index += 1) {
      await uploadAsset(user, { buffer: png, filename: `素材${index}.png`, contentType: 'image/png' }).expect(201);
    }
    const fourth = await uploadAsset(user, { buffer: png, filename: '素材4.png', contentType: 'image/png' }).expect(400);
    expect(fourth.body.error.code).toBe('ASSET_LIMIT_EXCEEDED');

    // 空间配额：把工作空间配额调为 1MB，上传 1.2MB 的 WAV（低于音频 2MB 单文件上限）
    const quotaUser = await registerUser(app);
    const prisma = app.get(PrismaService);
    await prisma.workspace.update({ where: { id: quotaUser.workspaceId }, data: { storageQuotaMb: 1 } });
    const bigWav = makeWav(1_200_000);
    const overQuota = await uploadAsset(quotaUser, { buffer: bigWav, filename: '大音频.wav', contentType: 'audio/wav' }).expect(413);
    expect(overQuota.body.error.code).toBe('STORAGE_QUOTA_EXCEEDED');
    const usage = await authed(app, quotaUser, 'get', `/api/v1/workspaces/${quotaUser.workspaceId}/usage`).expect(200);
    expect(usage.body).toMatchObject({ assetCount: 0, storageUsedBytes: 0 });
    // 小文件仍可上传
    await uploadAsset(quotaUser, { buffer: png, filename: '小图.png', contentType: 'image/png' }).expect(201);
  });

  it('注销账户时同步清理其上传素材的物理文件', async () => {
    const user = await registerUser(app, { email: `assets-delete-account-${crypto.randomUUID()}@example.com` });
    const png = await makePng(36, 36);
    const uploaded = await uploadAsset(user, { buffer: png, filename: '注销前上传.png', contentType: 'image/png' }).expect(201);
    const contentUrl = uploaded.body.urls.content as string;
    const thumbUrl = uploaded.body.urls.thumbnail as string;
    await fetchFile(contentUrl).expect(200);

    await authed(app, user, 'delete', '/api/v1/me').send({ password: 'Test12345!', confirm: '注销账户' }).expect(200);

    await request(app.getHttpServer()).get(contentUrl).expect(404);
    await request(app.getHttpServer()).get(thumbUrl).expect(404);
  });
});
