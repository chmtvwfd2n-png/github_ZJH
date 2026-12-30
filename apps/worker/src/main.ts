import {
  JobService,
  JobWorker,
  MOCK_ECHO_TOOL_KEY,
  type CoreConfig,
  type JobHandler,
  type StorageProvider,
} from '@mfaa/core';
import { configureSqliteConnection, PrismaClient } from '@mfaa/db';
import {
  createAvatarToolHandlers,
  createImageToolHandlers,
  createJobQueue,
  createRemixToolHandlers,
  createStorageProvider,
  createUpscaleToolHandlers,
  createVideoPromptToolHandlers,
  createVideoToolHandlers,
  MockAvatarProvider,
  MockEchoHandler,
  MockImageProvider,
  MockRemixProvider,
  MockUpscaleProvider,
  MockVideoPromptProvider,
  MockVideoProvider,
  RealAvatarProvider,
  RealImageProvider,
  RealRemixProvider,
  RealUpscaleProvider,
  RealVideoPromptProvider,
  RealVideoProvider,
} from '@mfaa/integrations';

import { loadWorkerConfig } from './config';

function log(event: string, data: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ ts: new Date().toISOString(), service: 'worker', event, ...data }));
}

async function main(): Promise<void> {
  const config = loadWorkerConfig();
  const prisma = new PrismaClient();
  await prisma.$connect();
  await configureSqliteConnection(prisma);
  await prisma.$queryRaw`SELECT 1`;

  const queue = createJobQueue({ driver: config.queueDriver, prisma, env: process.env });
  if (!queue.isConfigured()) {
    const missing = queue.missingConfig();
    log('worker.failed', {
      error: 'QUEUE_NOT_CONFIGURED',
      queueDriver: config.queueDriver,
      missing,
      message: `队列适配器 ${queue.name} 尚未实现或缺少配置；本地/演示请使用 QUEUE_DRIVER=db`,
    });
    await prisma.$disconnect();
    process.exit(1);
  }

  const storage: StorageProvider = createStorageProvider({
    driver: config.storageDriver,
    localDir: config.localStorageDir,
    signingSecret: config.signedUrlSecret,
    publicBasePath: '/api/v1/files',
    env: process.env,
  });
  if (!storage.isConfigured()) {
    log('worker.failed', {
      error: 'STORAGE_NOT_CONFIGURED',
      storageDriver: config.storageDriver,
      missing: storage.missingConfig(),
      message: `存储适配器 ${storage.name} 尚未实现或缺少配置；本地/演示请使用 STORAGE_DRIVER=local`,
    });
    await prisma.$disconnect();
    process.exit(1);
  }

  const coreConfig: CoreConfig = {
    demoMode: false,
    sessionTtlDays: 30,
    privacyPepper: process.env.PRIVACY_PEPPER ?? 'worker-no-pepper',
    engineMode: config.engineMode,
    queueDriver: config.queueDriver,
    storageDriver: config.storageDriver,
  };
  const jobService = new JobService(
    prisma,
    coreConfig,
    queue,
    {
      leaseTimeoutMs: config.jobLeaseTimeoutMs,
      maxAttempts: config.jobMaxAttempts,
      internalToolsEnabled: config.internalToolsEnabled,
      maxAssetsPerWorkspace: config.maxAssetsPerWorkspace,
    },
    storage,
  );

  // 处理器注册表：工具有哪些处理器由引擎模式决定
  // - mock.image：文生图 / 图生图（sharp 本地合成演示图片，不调用外部服务）
  // - mock.avatar：数字人口播（sharp 渲染画面 + 本地 ffmpeg 合成演示 MP4，不调用外部服务）
  // - mock.video：文生视频 / 图生视频（sharp 渲染分镜/参考图运动图层 + 本地 ffmpeg 合成演示 MP4，不调用外部服务）
  // - mock.upscale：高清修复（sharp 本地 Lanczos3 放大与可选锐化，不调用外部服务）
  // - mock.video-prompt：视频反推提示词（按文件信息与选项生成确定性提示词模板与结果卡片，不解析视频内容、不调用外部服务）
  // - mock.remix：混剪（图片素材镜头运动 + 视频素材占位卡（不解析画面）+ 本地 ffmpeg 合成演示 MP4，不调用外部服务）
  // - real.image / real.avatar / real.video / real.upscale / real.video-prompt / real.remix：真实供应商骨架（未配置，仅占位）
  // - mock.echo：内部测试工具（仅非生产且模拟模式，不暴露在界面）
  const handlers = new Map<string, JobHandler>();
  const imageProvider = config.engineMode === 'mock' ? new MockImageProvider(storage) : new RealImageProvider(process.env);
  for (const [toolKey, handler] of createImageToolHandlers({ prisma, storage, provider: imageProvider })) {
    handlers.set(toolKey, handler);
  }
  const avatarProvider = config.engineMode === 'mock' ? new MockAvatarProvider(storage) : new RealAvatarProvider(process.env);
  for (const [toolKey, handler] of createAvatarToolHandlers({ provider: avatarProvider })) {
    handlers.set(toolKey, handler);
  }
  const videoProvider = config.engineMode === 'mock' ? new MockVideoProvider(storage) : new RealVideoProvider(process.env);
  for (const [toolKey, handler] of createVideoToolHandlers({ prisma, provider: videoProvider })) {
    handlers.set(toolKey, handler);
  }
  const upscaleProvider = config.engineMode === 'mock' ? new MockUpscaleProvider(storage) : new RealUpscaleProvider(process.env);
  for (const [toolKey, handler] of createUpscaleToolHandlers({ prisma, provider: upscaleProvider })) {
    handlers.set(toolKey, handler);
  }
  const promptProvider =
    config.engineMode === 'mock' ? new MockVideoPromptProvider(storage) : new RealVideoPromptProvider(process.env);
  for (const [toolKey, handler] of createVideoPromptToolHandlers({ prisma, provider: promptProvider })) {
    handlers.set(toolKey, handler);
  }
  const remixProvider = config.engineMode === 'mock' ? new MockRemixProvider(storage) : new RealRemixProvider(process.env);
  for (const [toolKey, handler] of createRemixToolHandlers({ prisma, provider: remixProvider })) {
    handlers.set(toolKey, handler);
  }
  if (config.internalToolsEnabled && config.engineMode === 'mock') {
    handlers.set(MOCK_ECHO_TOOL_KEY, new MockEchoHandler());
  }

  const worker = new JobWorker(queue, jobService, handlers, {
    leaseTimeoutMs: config.jobLeaseTimeoutMs,
    heartbeatIntervalMs: config.jobHeartbeatIntervalMs,
    pollIntervalMs: config.jobPollIntervalMs,
    logger: log,
    storage,
  });

  log('worker.started', {
    stage: 7,
    queueDriver: config.queueDriver,
    engineMode: config.engineMode,
    storageDriver: storage.name,
    imageProvider: imageProvider.key,
    avatarProvider: avatarProvider.key,
    videoProvider: videoProvider.key,
    upscaleProvider: upscaleProvider.key,
    promptProvider: promptProvider.key,
    remixProvider: remixProvider.key,
    handlers: [...handlers.keys()],
    leaseTimeoutMs: config.jobLeaseTimeoutMs,
    heartbeatIntervalMs: config.jobHeartbeatIntervalMs,
    pollIntervalMs: config.jobPollIntervalMs,
  });

  const runController = new AbortController();
  const heartbeatTimer = setInterval(() => {
    log('worker.heartbeat', { handlers: handlers.size, stats: worker.stats });
  }, config.workerHeartbeatLogMs);

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    log('worker.stopping', { signal });
    runController.abort();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  try {
    await worker.run(runController.signal);
  } catch (error) {
    log('worker.failed', { error: error instanceof Error ? error.message.slice(0, 300) : String(error) });
    process.exitCode = 1;
  } finally {
    clearInterval(heartbeatTimer);
    log('worker.stopped', { stats: worker.stats });
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  log('worker.failed', { error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
});
