import { existsSync } from 'node:fs';
import path from 'node:path';

import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

let envLoaded = false;

function findRepoRoot(startDir: string = process.cwd()): string {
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

/** 从当前目录与仓库根目录查找 .env（不覆盖已存在的环境变量）。 */
export function loadWorkerEnv(): void {
  if (envLoaded) {
    return;
  }
  envLoaded = true;
  const cwd = process.cwd();
  const root = findRepoRoot(cwd);
  for (const file of [path.resolve(cwd, '.env'), path.resolve(root, '.env'), path.resolve(cwd, '../../.env')]) {
    if (existsSync(file)) {
      loadDotenv({ path: file, quiet: true });
      break;
    }
  }
}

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
  QUEUE_DRIVER: z.enum(['db', 'redis']).default('db'),
  PROVIDER_MODE: z.enum(['mock', 'real']).default('mock'),
  STORAGE_DRIVER: z.enum(['local', 's3', 'oss']).default('local'),
  JOB_LEASE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(3_600_000).default(120_000),
  JOB_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(100).max(600_000).default(15_000),
  JOB_POLL_INTERVAL_MS: z.coerce.number().int().min(50).max(60_000).default(1_000),
  JOB_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  INTERNAL_TOOLS_ENABLED: optionalBooleanFromEnv,
  WORKER_HEARTBEAT_LOG_MS: z.coerce.number().int().min(1000).max(3_600_000).default(60_000),
  LOCAL_STORAGE_DIR: z.string().min(1).default('data/uploads'),
  SIGNED_URL_SECRET: z.string().min(16).default('local-dev-signing-secret-change-me'),
  MAX_ASSETS_PER_WORKSPACE: z.coerce.number().int().min(1).max(10_000).default(200),
});

export interface WorkerConfig {
  nodeEnv: 'development' | 'test' | 'production';
  queueDriver: 'db' | 'redis';
  engineMode: 'mock' | 'real';
  storageDriver: string;
  /** 单次执行租约；超时后中止处理器并按超时处理 */
  jobLeaseTimeoutMs: number;
  /** 心跳间隔：必须明显小于租约时长，默认取租约的 1/4 并限制在 [100ms, 配置值] */
  jobHeartbeatIntervalMs: number;
  jobPollIntervalMs: number;
  jobMaxAttempts: number;
  internalToolsEnabled: boolean;
  workerHeartbeatLogMs: number;
  /** 本地存储目录（绝对路径）与签名密钥（用于读取参考图、写入结果文件、生成签名地址） */
  localStorageDir: string;
  signedUrlSecret: string;
  maxAssetsPerWorkspace: number;
}

const DEFAULT_SIGNING_SECRETS = new Set(['local-dev-signing-secret-change-me', 'change-me-in-production']);

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  loadWorkerEnv();
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    console.error('[worker] 环境变量配置不合法:', parsed.error.flatten().fieldErrors);
    throw new Error('INVALID_ENV_CONFIG');
  }
  const data = parsed.data;
  if (data.NODE_ENV === 'production' && DEFAULT_SIGNING_SECRETS.has(data.SIGNED_URL_SECRET)) {
    throw new Error('生产环境必须设置独立的 SIGNED_URL_SECRET（至少 16 位随机值）');
  }
  const maxHeartbeat = Math.max(100, Math.floor(data.JOB_LEASE_TIMEOUT_MS / 4));
  const root = findRepoRoot();
  return {
    nodeEnv: data.NODE_ENV,
    queueDriver: data.QUEUE_DRIVER,
    engineMode: data.PROVIDER_MODE,
    storageDriver: data.STORAGE_DRIVER,
    jobLeaseTimeoutMs: data.JOB_LEASE_TIMEOUT_MS,
    jobHeartbeatIntervalMs: Math.min(data.JOB_HEARTBEAT_INTERVAL_MS, maxHeartbeat),
    jobPollIntervalMs: data.JOB_POLL_INTERVAL_MS,
    jobMaxAttempts: data.JOB_MAX_ATTEMPTS,
    internalToolsEnabled: data.INTERNAL_TOOLS_ENABLED ?? data.NODE_ENV !== 'production',
    workerHeartbeatLogMs: data.WORKER_HEARTBEAT_LOG_MS,
    localStorageDir: path.isAbsolute(data.LOCAL_STORAGE_DIR) ? data.LOCAL_STORAGE_DIR : path.resolve(root, data.LOCAL_STORAGE_DIR),
    signedUrlSecret: data.SIGNED_URL_SECRET,
    maxAssetsPerWorkspace: data.MAX_ASSETS_PER_WORKSPACE,
  };
}
