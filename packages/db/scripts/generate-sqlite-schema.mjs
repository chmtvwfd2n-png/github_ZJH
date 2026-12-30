// 从 Postgres 基准 Schema 派生本地 SQLite Schema（只替换 datasource provider）。
// 这样本地无需 Docker/Postgres 即可运行与测试；生产迁移只维护 schema.prisma。
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const prismaDir = path.resolve(here, '../prisma');
const sourcePath = path.join(prismaDir, 'schema.prisma');
const targetPath = path.join(prismaDir, 'schema.sqlite.prisma');

const source = readFileSync(sourcePath, 'utf8');
const marker = 'provider = "postgresql"';
if (!source.includes(marker)) {
  throw new Error(`schema.prisma 中未找到 ${marker}，请检查基准 Schema`);
}

const derived = `// AUTO-GENERATED from schema.prisma for local SQLite dev/test. Do not edit by hand.\n${source.replace(
  marker,
  'provider = "sqlite"',
)}`;

writeFileSync(targetPath, derived, 'utf8');
console.log('[db] generated prisma/schema.sqlite.prisma from prisma/schema.prisma');
