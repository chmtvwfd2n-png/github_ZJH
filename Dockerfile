# 单镜像多用途：compose 中各服务使用同一镜像、不同启动命令。
# 说明：本机无 Docker，本文件与 docker-compose.yml 尚未在本机实测（见 docs/known-limitations.md）。
FROM node:24-bookworm-slim

ENV NEXT_TELEMETRY_DISABLED=1 \
    PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g pnpm@10.34.10

WORKDIR /app

# 先复制依赖清单以利用缓存
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/integrations/package.json packages/integrations/package.json

RUN pnpm install --frozen-lockfile

COPY . .

# 生产使用 PostgreSQL：从基准 schema 生成 Prisma Client（不使用本地 SQLite schema）
RUN pnpm --filter @mfaa/db exec prisma generate --schema prisma/schema.prisma

# Next.js rewrites 在构建时固化 API 地址；容器内通过服务名 api 访问
ARG API_INTERNAL_URL=http://api:4000
ENV API_INTERNAL_URL=$API_INTERNAL_URL
RUN pnpm --filter @mfaa/web build

EXPOSE 3000 4000

CMD ["pnpm", "--filter", "@mfaa/web", "start"]
