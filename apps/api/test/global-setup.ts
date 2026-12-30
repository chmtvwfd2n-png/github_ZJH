import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '../../..');
const testUploadsDir = path.join(repoRoot, 'data', 'test-uploads');
const testTmpDir = path.join(repoRoot, 'data', 'test-tmp');

function cleanUploadDirs(): void {
  rmSync(testUploadsDir, { recursive: true, force: true });
  rmSync(testTmpDir, { recursive: true, force: true });
}

/**
 * 用独立的 SQLite 测试库（packages/db/prisma/test.db）重建 Schema 并写入 seed 数据。
 * 只删除测试库与测试上传目录本身，不会触碰本地开发库 dev.db 或任何生产数据库。
 */
export default function setup(): () => void {
  const dbDir = path.join(repoRoot, 'packages/db');
  const testDbPath = path.join(dbDir, 'prisma', 'test.db');
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    rmSync(`${testDbPath}${suffix}`, { force: true });
  }
  cleanUploadDirs();

  const env = {
    ...process.env,
    DATABASE_URL: 'file:./test.db',
  };

  execSync('corepack pnpm exec prisma db push --skip-generate --accept-data-loss=false --schema prisma/schema.sqlite.prisma', {
    cwd: dbDir,
    env,
    stdio: 'pipe',
  });
  execSync('corepack pnpm exec tsx prisma/seed.ts', {
    cwd: dbDir,
    env,
    stdio: 'pipe',
  });

  return () => {
    cleanUploadDirs();
  };
}
