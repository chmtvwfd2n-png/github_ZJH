import type { PrismaClient } from '@prisma/client';

export * from '@prisma/client';

/**
 * 本地 SQLite 连接调优（仅当 DATABASE_URL 以 file: 开头时生效；PostgreSQL 会直接跳过）：
 * - WAL 日志：允许 API 与 Worker 两个进程并发读写，避免单写者互相阻塞
 * - synchronous=NORMAL：WAL 模式下提交不再每次全量 fsync，显著提升本地并发写入吞吐
 * - busy_timeout：遇到短暂写锁时等待而不是立即失败
 * 仅用于本地开发/测试/演示；生产使用 PostgreSQL。
 */
export async function configureSqliteConnection(prisma: PrismaClient): Promise<void> {
  const url = process.env.DATABASE_URL ?? '';
  if (!url.startsWith('file:')) {
    return;
  }
  try {
    await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL');
  } catch {
    // 某些只读/内存数据库不支持 WAL，忽略即可
  }
  try {
    await prisma.$executeRawUnsafe('PRAGMA synchronous = NORMAL');
    await prisma.$executeRawUnsafe('PRAGMA busy_timeout = 5000');
  } catch {
    // 忽略：调优失败不影响功能
  }
}
