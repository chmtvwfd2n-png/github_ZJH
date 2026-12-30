import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'file:./test.db',
      DEMO_MODE: 'true',
      PRIVACY_PEPPER: 'test-pepper-123456',
      WEB_ORIGIN: 'http://localhost:3000',
      PROVIDER_MODE: 'mock',
      QUEUE_DRIVER: 'db',
      STORAGE_DRIVER: 'local',
      LOCAL_STORAGE_DIR: 'data/test-uploads',
      UPLOAD_TMP_DIR: 'data/test-tmp',
      SIGNED_URL_SECRET: 'test-signing-secret-1234567890',
      SIGNED_URL_TTL_SECONDS: '900',
      MAX_IMAGE_MB: '1',
      MAX_AUDIO_MB: '2',
      MAX_VIDEO_MB: '5',
      MAX_ASSETS_PER_WORKSPACE: '3',
      // 速率限制保持启用但使用高额度，避免常规测试误触发；security.test.ts 会按用例临时覆盖为低额度
      RATE_LIMIT_ENABLED: 'true',
      RATE_LIMIT_WINDOW_SECONDS: '60',
      RATE_LIMIT_GLOBAL_MAX: '100000',
      RATE_LIMIT_AUTH_WINDOW_SECONDS: '300',
      RATE_LIMIT_AUTH_MAX: '1000',
      RATE_LIMIT_FILES_MAX: '100000',
    },
  },
});
