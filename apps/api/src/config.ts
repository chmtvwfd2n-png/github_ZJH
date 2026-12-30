import { existsSync } from 'node:fs';
import path from 'node:path';

import type { CoreConfig } from '@mfaa/core';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

let envLoaded = false;

/** 从当前目录向上查找仓库根目录（以 pnpm-workspace.yaml 为标志）。 */
export function findRepoRoot(startDir: string = process.cwd()): string {
  let current = path.resolve(startDir);
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(path.join(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return path.resolve(startDir, '../..');
}

/** 依次从当前目录、仓库根目录查找 .env（不覆盖已存在的环境变量）。 */
export function loadRootEnv(): void {
  if (envLoaded) {
    return;
  }
  envLoaded = true;
  const cwd = process.cwd();
  const root = findRepoRoot(cwd);
  const candidates = [path.resolve(cwd, '.env'), path.resolve(root, '.env'), path.resolve(cwd, '../../.env')];
  for (const file of candidates) {
    if (existsSync(file)) {
      loadDotenv({ path: file, quiet: true });
      break;
    }
  }
}

const booleanFromEnv = z.preprocess((value) => {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
  }
  return false;
}, z.boolean());

const optionalBooleanFromEnv = z.preprocess((value) => {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
  }
  return undefined;
}, z.boolean().optional());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.string().url().default('http://localhost:3000'),
  DEMO_MODE: booleanFromEnv,
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  PRIVACY_PEPPER: z.string().min(8).default('local-dev-pepper-change-me'),
  PROVIDER_MODE: z.enum(['mock', 'real']).default('mock'),
  QUEUE_DRIVER: z.enum(['db', 'redis']).default('db'),
  STORAGE_DRIVER: z.enum(['local', 's3', 'oss']).default('local'),
  /** 仅用于本地 HTTP 演示；生产 HTTPS 环境不要设置或设为 true */
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  /** 本地存储目录与上传临时目录：相对仓库根目录或绝对路径 */
  LOCAL_STORAGE_DIR: z.string().min(1).default('data/uploads'),
  UPLOAD_TMP_DIR: z.string().min(1).default('data/tmp'),
  SIGNED_URL_SECRET: z.string().min(16).default('local-dev-signing-secret-change-me'),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(900),
  MAX_IMAGE_MB: z.coerce.number().int().min(1).max(100).default(10),
  MAX_AUDIO_MB: z.coerce.number().int().min(1).max(200).default(20),
  MAX_VIDEO_MB: z.coerce.number().int().min(1).max(2048).default(200),
  MAX_ASSETS_PER_WORKSPACE: z.coerce.number().int().min(1).max(10_000).default(200),
  /** 任务队列与额度内核 */
  JOB_LEASE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(3_600_000).default(120_000),
  JOB_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  /** 是否开放内部测试工具（mock.echo）；未显式设置时非生产环境开启、生产环境关闭 */
  INTERNAL_TOOLS_ENABLED: optionalBooleanFromEnv,
  /** 速率限制（进程内固定窗口限流，单实例；多实例部署需共享存储如 Redis） */
  RATE_LIMIT_ENABLED: optionalBooleanFromEnv,
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().min(1).max(1_000_000).default(300),
  RATE_LIMIT_AUTH_WINDOW_SECONDS: z.coerce.number().int().min(1).max(86_400).default(300),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().min(1).max(10_000).default(20),
  RATE_LIMIT_FILES_MAX: z.coerce.number().int().min(1).max(1_000_000).default(1200),
});

export interface AppRateLimitConfig {
  enabled: boolean;
  /** 全局与文件桶的窗口（毫秒） */
  windowMs: number;
  globalMax: number;
  /** 登录/注册/演示登录严格桶窗口（毫秒） */
  authWindowMs: number;
  authMax: number;
  filesMax: number;
}

export interface AppConfig extends CoreConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  webOrigin: string;
  secureCookies: boolean;
  localStorageDir: string;
  uploadTmpDir: string;
  signedUrlSecret: string;
  signedUrlTtlSeconds: number;
  maxImageBytes: number;
  maxAudioBytes: number;
  maxVideoBytes: number;
  maxAssetsPerWorkspace: number;
  /** multipart 层硬上限（取三类文件上限的最大值） */
  maxUploadBytes: number;
  jobLeaseTimeoutMs: number;
  jobMaxAttempts: number;
  internalToolsEnabled: boolean;
  rateLimit: AppRateLimitConfig;
}

/** 测试辅助或独立脚本注册 @fastify/multipart 时使用的默认限制 */
export const MULTIPART_LIMITS = {
  fileSize: 200 * 1024 * 1024,
  files: 1,
  fields: 10,
  fieldSize: 64 * 1024,
} as const;

const DEFAULT_PEPPERS = new Set(['local-dev-pepper-change-me', 'change-me-in-production']);
const DEFAULT_SIGNING_SECRETS = new Set(['local-dev-signing-secret-change-me', 'change-me-in-production']);

function resolveFromRoot(root: string, value: string): string {
  return path.isAbsolute(value) ? value : path.resolve(root, value);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  loadRootEnv();
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    console.error('[api] 环境变量配置不合法:', parsed.error.flatten().fieldErrors);
    throw new Error('INVALID_ENV_CONFIG');
  }
  const data = parsed.data;

  if (data.NODE_ENV === 'production') {
    if (DEFAULT_PEPPERS.has(data.PRIVACY_PEPPER)) {
      throw new Error('生产环境必须设置独立的 PRIVACY_PEPPER');
    }
    if (DEFAULT_SIGNING_SECRETS.has(data.SIGNED_URL_SECRET)) {
      throw new Error('生产环境必须设置独立的 SIGNED_URL_SECRET（至少 16 位随机值）');
    }
  }

  const repoRoot = findRepoRoot();
  const maxImageBytes = data.MAX_IMAGE_MB * 1024 * 1024;
  const maxAudioBytes = data.MAX_AUDIO_MB * 1024 * 1024;
  const maxVideoBytes = data.MAX_VIDEO_MB * 1024 * 1024;

  return {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    webOrigin: data.WEB_ORIGIN,
    secureCookies: data.COOKIE_SECURE !== undefined ? data.COOKIE_SECURE === 'true' : data.NODE_ENV === 'production',
    demoMode: data.DEMO_MODE,
    sessionTtlDays: data.SESSION_TTL_DAYS,
    privacyPepper: data.PRIVACY_PEPPER,
    engineMode: data.PROVIDER_MODE,
    queueDriver: data.QUEUE_DRIVER,
    storageDriver: data.STORAGE_DRIVER,
    localStorageDir: resolveFromRoot(repoRoot, data.LOCAL_STORAGE_DIR),
    uploadTmpDir: resolveFromRoot(repoRoot, data.UPLOAD_TMP_DIR),
    signedUrlSecret: data.SIGNED_URL_SECRET,
    signedUrlTtlSeconds: data.SIGNED_URL_TTL_SECONDS,
    maxImageBytes,
    maxAudioBytes,
    maxVideoBytes,
    maxAssetsPerWorkspace: data.MAX_ASSETS_PER_WORKSPACE,
    maxUploadBytes: Math.max(maxImageBytes, maxAudioBytes, maxVideoBytes),
    jobLeaseTimeoutMs: data.JOB_LEASE_TIMEOUT_MS,
    jobMaxAttempts: data.JOB_MAX_ATTEMPTS,
    internalToolsEnabled: data.INTERNAL_TOOLS_ENABLED ?? data.NODE_ENV !== 'production',
    rateLimit: {
      enabled: data.RATE_LIMIT_ENABLED ?? true,
      windowMs: data.RATE_LIMIT_WINDOW_SECONDS * 1000,
      globalMax: data.RATE_LIMIT_GLOBAL_MAX,
      authWindowMs: data.RATE_LIMIT_AUTH_WINDOW_SECONDS * 1000,
      authMax: data.RATE_LIMIT_AUTH_MAX,
      filesMax: data.RATE_LIMIT_FILES_MAX,
    },
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
