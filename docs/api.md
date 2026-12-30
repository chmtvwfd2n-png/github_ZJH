# API 参考（阶段八切片：安全加固后）

- 基础路径：`/api/v1`（健康检查为 `/api/health`、`/api/ready`）
- 认证：Cookie `mfaa_session`（也支持 `Authorization: Bearer <token>` 预留）
- CSRF：写请求（POST/PATCH/PUT/DELETE）若存在 `mfaa_csrf` Cookie，必须携带同名 `X-CSRF-Token` 请求头；带 `Origin` 的写请求必须等于 `WEB_ORIGIN`
- 响应类型：`application/json; charset=utf-8`
- 安全响应头（阶段八切片）：所有响应（含错误响应）带 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`、`Permissions-Policy`、`Cross-Origin-Resource-Policy: same-origin`、`Cross-Origin-Opener-Policy: same-origin`；非签名文件接口附加 `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` 与缺省 `Cache-Control: no-store`；签名文件路由 `/api/v1/files/*` 不附加文档级 CSP，保留自身 `Cache-Control: private, max-age=60`；仅 `NODE_ENV=production` 且 `COOKIE_SECURE` 生效（HTTPS）时附加 `Strict-Transport-Security`
- 速率限制（阶段八切片）：按客户端 IP 进程内固定窗口计数——`auth` 桶（`POST /auth/login`、`/auth/register`、`/auth/demo-login`，默认 20 次 / 5 分钟）、`files` 桶（`/api/v1/files/*`，默认 1200 次 / 分钟）、`global` 桶（其余 `/api/*`，默认 300 次 / 分钟）；`/api/health`、`/api/ready` 与 OPTIONS 预检不计入。受计数请求响应带 `X-RateLimit-Limit`、`X-RateLimit-Remaining`、`X-RateLimit-Reset`（Unix 秒）；超限返回 `429 RATE_LIMITED`（`{ error: { code: "RATE_LIMITED", message: "操作过于频繁，请在 N 秒后重试", details: { retryAfterSeconds } } }`）并带 `Retry-After` 响应头，限流先于 CSRF 与会话认证执行。可用环境变量 `RATE_LIMIT_*` 调整（见 `.env.example`）
- 权威契约：`packages/contracts/src/*.ts`（Zod）；交互式文档：开发环境 `GET /api/docs`、`GET /api/openapi.json`

## 统一错误结构

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "请求参数不合法",
    "details": [{ "path": "email", "message": "请输入有效的邮箱地址" }],
    "requestId": "req-12"
  }
}
```

常见错误码：`VALIDATION_ERROR`、`UNAUTHENTICATED`、`INVALID_CREDENTIALS`、`FORBIDDEN`、`NOT_FOUND`、`EMAIL_TAKEN`、`DEMO_DISABLED`、`DEMO_ACCOUNT_NOT_SEEDED`、`WECHAT_NOT_CONFIGURED`、`PAYMENT_NOT_CONFIGURED`、`INVALID_PASSWORD`、`PLAN_NOT_CONFIGURED`、`INTERNAL_ERROR`；素材库新增：`ASSET_TOO_LARGE`（413）、`ASSET_TYPE_NOT_ALLOWED`（415）、`ASSET_TYPE_MISMATCH`（415）、`ASSET_INVALID`（400）、`ASSET_LIMIT_EXCEEDED`（400）、`STORAGE_QUOTA_EXCEEDED`（413）、`STORAGE_NOT_CONFIGURED`（503）、`SIGNED_URL_INVALID`（403）、`UPLOAD_FAILED`（500）；任务与额度内核新增：`INSUFFICIENT_CREDITS`（402）、`TOOL_NOT_AVAILABLE`（400）、`PROVIDER_NOT_CONFIGURED`（503）、`QUEUE_NOT_CONFIGURED`（503）、`QUEUE_SUBMIT_FAILED`（503）、`IDEMPOTENCY_CONFLICT`（409）、`JOB_NOT_CANCELLABLE`（409）、`JOB_NOT_RETRYABLE`（409）；安全加固新增：`RATE_LIMITED`（429，带 `Retry-After`）。任务内部的失败原因写入任务字段 `errorCode`（如 `JOB_TIMEOUT`、`JOB_HANDLER_NOT_FOUND`、`JOB_FAILED`、`QUEUE_SUBMIT_FAILED`、`MOCK_PERMANENT_FAILURE`、`MOCK_RETRYABLE_FAILURE`），不是 HTTP 错误码。

> 非成员访问工作空间及其子资源统一返回 `404 NOT_FOUND`。

## 认证与账户

| 方法 | 路径 | 公开 | 说明 |
|---|---|---|---|
| POST | `/auth/register` | 是 | Body：`{ email, password, nickname }`；创建用户、个人工作空间、免费订阅、200 点赠送流水、协议同意记录，并下发会话/CSRF Cookie；返回 `AuthMeResponse` |
| POST | `/auth/login` | 是 | Body：`{ email, password }`；失败统一 `401 INVALID_CREDENTIALS` |
| POST | `/auth/demo-login` | 是 | 仅 `DEMO_MODE=true`；登录 seed 演示账号；未 seed 返回 `503 DEMO_ACCOUNT_NOT_SEEDED` |
| POST | `/auth/logout` | 是（携带 Cookie 时吊销） | 吊销当前会话并清除 Cookie |
| GET | `/auth/me` | 否 | 当前用户、工作空间列表、`currentWorkspaceId`、`meta`（`engineMode`/`demoMode`/`queueDriver`/`storageDriver`）；缺 CSRF Cookie 时补发 |
| GET | `/auth/sessions` | 否 | 有效会话列表（`isCurrent`），不返回令牌与哈希 |
| DELETE | `/auth/sessions/:id` | 否 | 吊销自己的会话；`{ sessionId, revokedCurrent }` |
| GET | `/auth/oauth/wechat/start` | 是 | 占位：`501 WECHAT_NOT_CONFIGURED` |
| PATCH | `/me` | 否 | Body：`{ nickname?, avatarKey? }`（至少一项）；返回 `{ user }` |
| POST | `/me/export` | 否 | 返回账户数据 JSON（`Content-Disposition: attachment`），写审计 |
| DELETE | `/me` | 否 | Body：`{ password, confirm: "注销账户" }`；成功 `{ deleted: true }` 并清 Cookie |

`AuthMeResponse` 示例：

```json
{
  "user": { "id": "…", "email": "demo@mfaa.local", "nickname": "演示用户", "avatarKey": "indigo", "role": "USER", "status": "ACTIVE", "createdAt": "…" },
  "workspaces": [
    {
      "id": "…", "name": "演示工作空间", "ownerId": "…", "role": "OWNER", "storageQuotaMb": 1024,
      "plan": { "code": "free", "name": "免费版", "priceCents": 0, "monthlyCredits": 200, "storageQuotaMb": 1024, "features": ["…"], "isActive": true, "sortOrder": 1 },
      "creditsAvailable": 200, "createdAt": "…"
    }
  ],
  "currentWorkspaceId": "…",
  "meta": { "engineMode": "mock", "demoMode": true, "queueDriver": "db", "storageDriver": "local" }
}
```

## 工作空间、额度与套餐

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/workspaces` | 当前用户的有效工作空间摘要列表 |
| POST | `/workspaces` | Body：`{ name }`；新建工作空间 + 免费订阅 + 初始赠送；每人最多 5 个 |
| GET | `/workspaces/:wid` | 详情（含角色、订阅周期） |
| PATCH | `/workspaces/:wid` | Body：`{ name }`；仅 OWNER/ADMIN（阶段一仅 OWNER） |
| GET | `/workspaces/:wid/usage` | `{ creditsAvailable, storageUsedBytes, storageQuotaBytes, storageQuotaMb, assetCount, workCount, jobCount }` |
| GET | `/workspaces/:wid/ledger?type=&cursor=&limit=` | 额度流水，倒序游标分页；`type ∈ GRANT/CONSUME/REFUND/ADJUST`；`limit` 1–50 默认 20；无效游标 `400` |
| GET | `/workspaces/:wid/members` | 成员只读列表（`userId/email/nickname/avatarKey/role/joinedAt`） |
| GET | `/workspaces/:wid/subscription` | 当前订阅与套餐；`paymentEnabled: false` |
| POST | `/workspaces/:wid/subscription/checkout` | 占位：校验成员关系并写审计后返回 `501 PAYMENT_NOT_CONFIGURED` |
| GET | `/plans` | 公开；启用套餐列表；`paymentEnabled: false` |

## 素材库（阶段二）

所有素材接口均需登录；工作空间素材接口校验成员关系（非成员与不存在统一 404）。契约见 `packages/contracts/src/assets.ts`。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/workspaces/:wid/assets` | `multipart/form-data`，文件字段名必须为 `file`，每次仅 1 个文件；可选字段 `category`（`GENERAL/PRODUCT/PERSON/BACKGROUND/REFERENCE/BGM/OTHER`）、`tags`（逗号分隔，最多 10 个，单个 1–16 字符）。返回 `201 AssetDto` |
| GET | `/workspaces/:wid/assets` | 查询：`kind`（`IMAGE/AUDIO/VIDEO`）、`category`、`tag`、`q`（名称关键词，≤80 字符）、`source`、`sort`（`newest/oldest/name/size`，默认 `newest`）、`cursor`（上一页 `nextCursor`）、`limit`（1–50，默认 24）。返回 `{ items, nextCursor, availableTags }`；`availableTags` 为当前工作空间全部未删除素材的标签 |
| GET | `/assets/:id` | 单个素材详情 `AssetDto` |
| PATCH | `/assets/:id` | Body：`{ name?, category?, tags? }`（至少一项）；名称 1–120 字符；返回更新后的 `AssetDto` |
| DELETE | `/assets/:id` | 软删除并清理原文件与缩略图，释放用量；返回 `{ deleted: true, id }` |
| POST | `/assets/batch-delete` | Body：`{ ids: string[] }`（1–100 个 UUID，自动去重）；返回 `{ deletedIds }`；任一素材不可访问则整批 404 不删除 |
| POST | `/assets/batch-update` | Body：`{ ids: string[], category?, addTags?, removeTags? }`（至少一项修改）；标签与已有标签合并，超过 10 个整批 400 不生效；返回 `{ updatedIds }` |
| GET | `/assets/:id/content` | 302 跳转到短时签名预览地址（`inline`），`Cache-Control: no-store` |
| GET | `/assets/:id/download` | 302 跳转到短时签名下载地址（`Content-Disposition: attachment`，保留原文件名） |

`AssetDto` 示例：

```json
{
  "id": "…", "workspaceId": "…", "kind": "IMAGE", "name": "春季新品海报.png",
  "mimeType": "image/png", "sizeBytes": 29777, "width": 640, "height": 480, "durationMs": null,
  "category": "PRODUCT", "source": "UPLOAD", "tags": ["春季", "海报"],
  "createdAt": "…", "updatedAt": "…",
  "urls": {
    "content": "/api/v1/files/<payload>.<hmac>",
    "thumbnail": "/api/v1/files/<payload>.<hmac>",
    "download": "/api/v1/files/<payload>.<hmac>"
  }
}
```

- 上传限制默认：图片 ≤10MB、音频 ≤20MB、视频 ≤200MB（`MAX_IMAGE_MB/MAX_AUDIO_MB/MAX_VIDEO_MB`）；单工作空间素材数量上限默认 200（`MAX_ASSETS_PER_WORKSPACE`）；存储空间以工作空间 `storageQuotaMb` 为准。
- 支持的类型（按文件头魔数识别，不信任扩展名与 MIME）：JPG/PNG/WebP、MP3/WAV/OGG/M4A、MP4/MOV/WebM；SVG/HTML 及其他类型返回 `415 ASSET_TYPE_NOT_ALLOWED`；声明的 `Content-Type` 大类与魔数不一致返回 `415 ASSET_TYPE_MISMATCH`。
- 图片会校验可解析性并生成最长边 480px 的 WebP 缩略图（`urls.thumbnail`）；音频/视频缩略图为 `null`。
- `urls.*` 为短期有效（默认 900 秒，`SIGNED_URL_TTL_SECONDS`）的签名地址；镜像部署请改用对象存储适配器（当前仅骨架）。

### 签名文件服务（本地存储适配器）

| 方法 | 路径 | 公开 | 说明 |
|---|---|---|---|
| GET | `/files/:token` | 是（凭签名） | 校验 HMAC 签名与过期时间；无效/过期/被篡改返回 `403 SIGNED_URL_INVALID`；支持单段 `Range` 请求（响应 `206` 与 `Content-Range`，非法范围 `416`）；响应带 `X-Content-Type-Options: nosniff`、`Content-Disposition` 与 `Cache-Control: private, max-age=60` |

`/api/ready` 现在同时检查数据库与存储适配器：存储未配置时返回 `503`，响应体 `checks: { database, storage }`。

## 任务队列与额度内核（阶段三）

所有任务接口均需登录；工作空间接口校验成员关系，任务级接口（`/jobs/:jid*`）按任务所属工作空间的成员关系校验；非成员与不存在统一返回 `404`。契约见 `packages/contracts/src/jobs.ts`。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/workspaces/:wid/jobs/estimate` | Body：`{ toolKey, input }`。校验工具是否开放、供应商是否配置与输入是否合法（图生图还会校验参考图归属），返回 `{ toolKey, toolName, costCredits, availableCredits, sufficient, isDemo }`；**不创建任务、不扣费**。未开放工具 `400 TOOL_NOT_AVAILABLE`；真实模式未配置供应商 `503 PROVIDER_NOT_CONFIGURED`；非法输入/参考图不属于本空间 `400 VALIDATION_ERROR` |
| POST | `/workspaces/:wid/jobs` | Body：`{ toolKey, input, clientRequestId, retryOfJobId? }`（`clientRequestId` 为 UUID；`retryOfJobId` 可选，指向已结束的旧任务用于重试/重新生成）。服务端计价并在同一事务内：条件扣减额度（`available >= cost`）+ 写 `CONSUME` 流水 + 创建任务 +（数字人口播）写入只追加的 `ConsentRecord` + 首个 `JobEvent` + 审计。返回 `201 JobDto`（`status = "queued"`）。同一 `clientRequestId` 且工具/输入/retryOf 相同 → 返回已有任务、不重复扣费；同键不同请求 → `409 IDEMPOTENCY_CONFLICT`；余额不足 → `402 INSUFFICIENT_CREDITS`（不创建任务）；队列不可用 → `503 QUEUE_NOT_CONFIGURED`；入队失败 → 任务标记失败并自动退款后返回 `503 QUEUE_SUBMIT_FAILED`；`retryOfJobId` 指向未结束任务 → `409 JOB_NOT_RETRYABLE`，指向不存在/他人任务 → `404` |
| GET | `/workspaces/:wid/jobs` | 查询：`status`（`all/active/succeeded/failed/cancelled`，`active` 为 queued+running；默认 `all`）、`toolKey`、`cursor`（上一页 `nextCursor`）、`limit`（1–50，默认 20）。按创建时间倒序游标分页，返回 `{ items, nextCursor }`（每项含 `results`，**不含**原始输入）；无效游标 `400` |
| GET | `/jobs/:jid` | 任务详情 `JobDetailDto` = `JobDto` + `input`（原始输入，仅任务所属工作空间成员可见，用于复制提示词与重新生成） |
| GET | `/jobs/:jid/events` | 任务时间线 `{ items: JobEventDto[] }`（`id, status, progress, message, meta, createdAt`） |
| POST | `/jobs/:jid/cancel` | 取消 `queued` 或 `running` 任务：状态置为 `cancelled`、写 `REFUND` 流水（恰好一次）在同一事务完成。任务已结束或状态已变化 → `409 JOB_NOT_CANCELLABLE` |
| POST | `/jobs/:jid/retry` | Body：`{ clientRequestId }`。仅 `failed` / `cancelled` 任务可重试：以相同的 `toolKey` 与输入创建**新任务**（`retryOfJobId` 指向旧任务），重新计价、扣费并同样幂等；旧任务保持终态。其他状态 → `409 JOB_NOT_RETRYABLE` |
| POST | `/jobs/:jid/results/:rid/save` | Body：`{ targets: ("ASSET" \| "WORK")[] }`（至少一项，自动去重）。**幂等**保存结果：`ASSET` 复制到素材独立存储键并创建/恢复 `source=GENERATION` 素材（受素材数量上限与空间配额约束：`400 ASSET_LIMIT_EXCEEDED` / `413 STORAGE_QUOTA_EXCEEDED`）；`WORK` 自动确保素材存在后保存到作品（同一任务的结果归入同一个 `Work`，`WorkItem` 关联素材，首次设置封面；可在作品库中查看）。素材与作品的 `kind` 由结果类型决定（`VIDEO` 结果为视频素材/视频作品并保留 `durationMs` 与封面缩略图；图片结果为 `IMAGE`）；作品标题取输入中的提示词或口播文案前 18 字。返回 `{ resultId, savedAssetId, savedWorkId }`；任务未成功 `400 VALIDATION_ERROR`；他人任务/结果不存在 `404` |

`JobDto` 示例：

```json
{
  "id": "…", "workspaceId": "…", "toolKey": "text-to-image", "toolName": "文生图",
  "status": "succeeded", "progress": 100, "isDemo": true, "providerMode": "MOCK",
  "costCredits": 20, "refunded": false, "attempts": 1, "maxAttempts": 3,
  "errorCode": null, "errorMessage": null, "retryOfJobId": null,
  "inputSummary": { "promptLength": 31, "hasNegativePrompt": true, "aspectRatio": "1:1", "style": "poster", "count": 2 },
  "results": [
    {
      "id": "…", "sortIndex": 0, "resultType": "IMAGE", "mimeType": "image/png", "width": 1024, "height": 1024,
      "durationMs": null, "textContent": null, "isDemo": true, "savedAssetId": null, "savedWorkId": null,
      "meta": { "mock": true, "watermark": true, "provider": "mock.image", "style": "poster", "aspectRatio": "1:1", "seed": 123 },
      "urls": { "content": "/api/v1/files/…", "thumbnail": "/api/v1/files/…", "download": "/api/v1/files/…" },
      "createdAt": "…"
    }
  ],
  "createdAt": "…", "startedAt": "…", "finishedAt": "…", "updatedAt": "…"
}
```

- 状态机：`queued → running → succeeded / failed`；`queued` 或 `running` 可 `→ cancelled`。终态（`succeeded` / `failed` / `cancelled`）不可再迁移；取消与完成竞争时以带条件的更新结果为准，失败方返回 `409` 或丢弃迟到结果（被丢弃执行产生的结果文件会被清理）。
- 自动重试：处理器抛出的可重试错误在 `attempts < maxAttempts`（默认 3）时回到 `queued`，**不重复扣费**；重试耗尽、永久错误、执行超时或 Worker 心跳过期/崩溃 → `failed` 并恰好退款一次（退款流水幂等键 `job:{jid}:refund`）。
- 可提交的工具（输入契约见 `packages/contracts/src/image-tools.ts`、`avatar-tools.ts`、`video-tools.ts`、`upscale-tools.ts`、`prompt-tools.ts` 与 `remix-tools.ts`）：
  - `text-to-image`（文生图，Mock）：`{ prompt(1–500), negativePrompt?(≤300), aspectRatio: 1:1|3:4|4:3|16:9|9:16, style: poster|minimal|ecommerce|guochao|fresh|tech, count: 1–4 }`，**10 点/张（占位价格）**；输出 1–4 张 PNG（1024×1024 / 768×1024 / 1024×768 / 1280×720 / 720×1280）。
  - `image-to-image`（图生图，Mock）：`{ assetId(参考图 UUID), prompt(1–500), negativePrompt?(≤300), strength: 0.05–1, style }`，**15 点/次（占位价格）**；参考图必须属于当前工作空间、未删除且为图片素材，否则 `400 VALIDATION_ERROR`（不创建任务、不扣费）；输出 1 张 1024×1024 PNG。
  - `avatar`（数字人口播，Mock，阶段六）：`{ roleId: xiaoya|aming|lele|chenlaoshi, voiceId: warm-female|steady-male|bright-female|magnetic-male, script(1–500 字), speed: 0.8–1.5, aspectRatio: 9:16|16:9, consentConfirmed: true }`，按文案长度 **15 点 / 100 字（占位价格，不足 100 字按 100 字计）**；`consentConfirmed` 必须为 `true`，否则 `400 VALIDATION_ERROR`（不创建任务、不扣费、不写授权记录）。提交时在同一事务写入 `ConsentRecord`（`type = AVATAR_DIGITAL_HUMAN_AUTHORIZATION`、`documentVersion = v1`、声明原文与 SHA-256 哈希、`jobId`）；重复的 `clientRequestId` 不重复写入，重试/重新生成会为新任务写入新记录，取消/失败后记录保留。输出 1 个 `VIDEO` 结果（`resultType = VIDEO`、`video/mp4`，9:16 为 540×960、16:9 为 960×540，时长 4–12 秒按文案与语速估算，无音轨）与 WebP 封面缩略图；`meta` 含 `{ mock: true, watermark: true, provider: "mock.avatar", roleId, voiceId, speed, aspectRatio, durationSeconds, fps: 12, scriptLength, hasAudio: false, realVoice: false }`。
  - `text-to-video`（文生视频，Mock，阶段七）：`{ prompt(1–300 字), caption?(≤40 字，可选画面字幕), style: product|store|festival|brand|tech|fresh, aspectRatio: 9:16|16:9|1:1, durationSeconds: 4|6|8 }`，按视频时长 **10 点/秒（占位价格：4/6/8 秒 = 40/60/80 点）**；无需授权确认，不写 `ConsentRecord`。输出 1 个 `VIDEO` 结果（`resultType = VIDEO`、`video/mp4`，9:16 为 540×960、16:9 为 960×540、1:1 为 640×640，时长 4/6/8 秒，无音轨）与 WebP 封面缩略图；`meta` 含 `{ mock: true, watermark: true, provider: "mock.video", style, aspectRatio, durationSeconds, fps: 12, shots, promptLength, hasCaption, hasAudio: false, captionLength? }`，不含描述/字幕原文。
  - `image-to-video`（图生视频，Mock，阶段七）：`{ assetId(参考图 UUID), prompt(1–300 字), caption?(≤40 字), motion: 0.1–1（运动幅度，控制参考图镜头缩放/平移幅度）, style, aspectRatio, durationSeconds: 4|6|8 }`，按视频时长 **15 点/秒（占位价格：4/6/8 秒 = 60/90/120 点）**；参考图必须属于当前工作空间、未删除且为图片素材，否则 `400 VALIDATION_ERROR`（不创建任务、不扣费）；无需授权确认，不写 `ConsentRecord`。输出 1 个 `VIDEO` 结果（`video/mp4`，尺寸同文生视频，无音轨）与 WebP 封面缩略图；`meta` 含 `{ mock: true, watermark: true, provider: "mock.video", style, aspectRatio, durationSeconds, fps: 12, shots, promptLength, hasCaption, hasAudio: false, captionLength?, source: "REFERENCE_IMAGE", motion }`，不含描述/字幕原文；任务执行时参考图已被删除 → 永久失败 `REFERENCE_IMAGE_NOT_FOUND` 并自动退款。
  - `upscale`（高清修复，Mock，阶段七）：`{ assetId(待修复图片 UUID), factor: 2|4, sharpen: 0–1 }`，按倍数 **2× = 10 点、4× = 20 点（占位价格）**；待修复图片必须属于当前工作空间、未删除且为图片素材，否则 `400 VALIDATION_ERROR`（不创建任务、不扣费）；无需授权确认，不写 `ConsentRecord`。输出 1 个 `IMAGE` 结果（`image/png`，宽高为原图 × 倍数，长边超过 4096 时等比截断）+ WebP 缩略图；`meta` 含 `{ mock: true, watermark: true, provider: "mock.upscale", factor, sharpen, kernel: "lanczos3", sourceWidth, sourceHeight, outputWidth, outputHeight, scale, capped }`；任务执行时图片已被删除 → 永久失败 `REFERENCE_IMAGE_NOT_FOUND` 并自动退款。
  - `video-to-prompt`（视频反推提示词，Mock，阶段七）：`{ assetId(视频 UUID), purpose: text-to-video|image-to-video|remix, focus: shot|rhythm|script }`，**固定 15 点/次（占位价格）**；要分析的视频必须属于当前工作空间、未删除且为视频素材，否则 `400 VALIDATION_ERROR`（不创建任务、不扣费）；无需授权确认，不写 `ConsentRecord`。**不解析视频画面、音频或字幕内容**，仅按文件信息与选项生成确定性结构化提示词模板；输出 1 个 `TEXT` 结果：`mimeType = image/png`（结果卡片 1080×1440，带“演示结果 · MOCK · 非真实视频理解”水印与 EXIF/XMP 元数据）、`textContent` 为提示词模板文本、附 WebP 缩略图；`meta` 含 `{ mock: true, watermark: true, provider: "mock.video-prompt", purpose, focus, templateSeed, textLength, shotCount, estimatedDuration, sourceMimeType, sourceSizeBytes }`；任务执行时视频已被删除 → 永久失败 `REFERENCE_VIDEO_NOT_FOUND` 并自动退款。
  - `remix`（混剪，Mock，阶段七）：`{ assetIds: UUID[2–6]（不重复，按片段顺序）, aspectRatio: 9:16|16:9|1:1, durationSeconds: 4|6|8, transition: cut|fade（硬切 / 淡入淡出（叠化））, caption?(≤40 字) }`，按成片总时长 **12 点/秒（占位价格：4/6/8 秒 = 48/72/96 点，与素材数量无关）**；所选素材必须全部属于当前工作空间、未删除且为图片或视频素材（不足 2 个、超过 6 个、重复、非法 UUID、包含音频素材、不属于本空间或已删除均返回 `400 VALIDATION_ERROR`，不创建任务、不扣费）；无需授权确认，不写 `ConsentRecord`。总时长按片段尽量均分（余数帧分给靠前片段）；**视频素材不读取、不解析、不剪辑真实画面**（仅按文件名渲染占位卡），图片素材做镜头缩放/平移运动示意，叠化转场为片段结尾若干帧（≤6 帧、≤最短片段 1/3）与下一片段首帧的帧混合；输出 1 个 `VIDEO` 结果（`video/mp4`，尺寸同文生视频、时长 4/6/8 秒、无音轨）与 WebP 封面缩略图（第 1 帧）；`meta` 含 `{ mock: true, watermark: true, provider: "mock.remix", assetCount, imageCount, videoCount, aspectRatio, durationSeconds, transition, transitionLabel, fadeFrames, fps: 12, clipFrames, hasCaption, hasAudio: false, captionLength? }`，不含文件名/字幕原文；任务执行时任一素材已被删除 → 永久失败 `REFERENCE_ASSET_NOT_FOUND` 并自动退款；图片文件缺失 → `REFERENCE_ASSET_NOT_FOUND`、无法解析 → `REFERENCE_IMAGE_INVALID`；ffmpeg 不可用 → `VIDEO_ENCODER_UNAVAILABLE`。
  - `mock.echo`：内部测试工具（固定 10 点，不在界面与工具目录中暴露；生产默认关闭，`PROVIDER_MODE=real` 时不可用）。
  - `PROVIDER_MODE=real` 时文生图/图生图/数字人/文生视频/图生视频/高清修复/视频反推提示词/混剪均返回 `503 PROVIDER_NOT_CONFIGURED`，不创建任务、不扣费（数字人不写授权记录）；视频换人（`video-swap`）未注册，提交返回 `400 TOOL_NOT_AVAILABLE`。
- 结果文件位于本地存储的 `workspaces/{wid}/results/{jobId}/{序号}/result.png`（缩略图 `thumbnail.webp`；文生图/图生图/高清修复/视频反推提示词结果卡片均如此），或数字人口播/文生视频/图生视频/混剪的 `result.mp4`（封面 `poster.webp`），通过短时签名地址访问；Mock 结果内嵌 EXIF/XMP 或 MP4 元数据并带可见水印，`isDemo = true`。视频反推提示词结果的 `resultType = TEXT`、`textContent` 为结构化提示词模板文本（列表与详情均返回）。
- 任务事件、`ProviderInvocation.paramsSummary`（`{ inputSummary, inputHash, inputBytes }`）、结果 `meta` 与审计 `metaJson` 只记录脱敏摘要，不包含输入原文；`JobDto.inputSummary` 同样为脱敏摘要；原始输入仅在 `GET /jobs/:jid` 对任务所属成员返回。

## 作品库（阶段五）

作品由“保存结果到作品”（`POST /jobs/:jid/results/:rid/save`，`targets` 含 `WORK`）写入；本组接口只负责查询、筛选、重命名、收藏与软删除。契约见 `packages/contracts/src/works.ts`。所有接口需登录；工作空间列表校验成员关系，作品级接口（`/works/:workId`）按作品所属工作空间的成员关系校验；非成员与不存在统一返回 `404`。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/workspaces/:wid/works` | 查询：`kind`（图片/音频/视频）、`favorite=true/false`、`toolKey`（来源工具）、`q`（标题关键词，≤80 字符）、`cursor`、`limit`（1–50，默认 24）。按创建时间倒序游标分页，返回 `{ items, nextCursor }`，每项为 `WorkDto`（含封面签名地址 `cover`、来源工具 `sourceToolKey/sourceToolName`、`isDemo`、`isFavorite`、未删除素材数 `itemCount`）；无效游标/参数 `400` |
| GET | `/works/:workId` | 作品详情 `WorkDetailDto` = `WorkDto` + `items`（每项含 `assetId`、`sortIndex`、宽高、名称与 `urls.{content,thumbnail,download}` 签名地址）。素材已删除的条目不返回；封面取封面素材或首个未删除结果素材，全部删除后 `cover = null` |
| PATCH | `/works/:workId` | Body：`{ title?, isFavorite? }`（至少一项）。标题去除首尾空白后 1–60 字符；返回更新后的 `WorkDetailDto`；写入 `work.update` 审计 |
| DELETE | `/works/:workId` | 软删除作品（仅标记 `Work.deletedAt`），**不删除素材、不删除来源任务及其结果文件**；返回 `{ deleted: true, id }`；写入 `work.delete` 审计。重复删除 `404` |

`WorkDto` 示例：

```json
{
  "id": "…", "workspaceId": "…", "title": "文生图：春季新品海报", "kind": "IMAGE",
  "cover": { "assetId": "…", "url": "/api/v1/files/…", "thumbnailUrl": "/api/v1/files/…" },
  "sourceJobId": "…", "sourceToolKey": "text-to-image", "sourceToolName": "文生图", "isDemo": true,
  "isFavorite": false, "itemCount": 2,
  "createdAt": "…", "updatedAt": "…"
}
```

- 再次创作：前端由 `sourceToolKey` + `sourceJobId` 生成 `/app/text-to-image?fromJob=…`、`/app/image-to-image?fromJob=…`、`/app/avatar?fromJob=…`、`/app/text-to-video?fromJob=…`、`/app/image-to-video?fromJob=…`、`/app/upscale?fromJob=…`、`/app/video-to-prompt?fromJob=…` 或 `/app/remix?fromJob=…`，工具页读取 `GET /jobs/:jid` 的原始 `input` 预填表单（参考图/待修复图片/待分析视频仍可用时自动选中；数字人预填形象/音色/口语文案/语速/比例，但授权确认必须由用户重新勾选；文生视频预填画面描述/字幕/风格/比例/时长；图生视频还会预填运动幅度并在参考图仍可用时自动选中；高清修复预填放大倍数与锐化强度并在原图仍可用时自动选中；视频反推提示词预填复用目标/分析重点并在视频仍可用时自动选中；混剪预填比例/时长/转场/字幕并按原顺序自动选中仍可用的素材）。
- 已删除的素材不会出现在作品条目、封面与 `itemCount` 中；作品本身可通过 `DELETE /works/:workId` 移除。

## 工具目录（阶段七：8 个 AI 工具均可用（模拟演示），仍为前端静态契约）

`GET /tools` 尚未提供；前端直接读取 `@mfaa/contracts` 的 `TOOL_CATALOG`。当前 `text-to-image`、`image-to-image`、`avatar`、`text-to-video`、`image-to-video`、`upscale`、`video-to-prompt`、`remix` 为 `available`（模拟演示）；`video-swap` 为 `gated`（需授权，默认禁用）。数字人选项来自 `packages/contracts/src/avatar-tools.ts`；文生视频/图生视频选项来自 `packages/contracts/src/video-tools.ts`；高清修复选项来自 `packages/contracts/src/upscale-tools.ts`；视频反推提示词选项（复用目标/分析重点/固定计价）来自 `packages/contracts/src/prompt-tools.ts`；混剪选项（素材数量 2–6、转场、时长档位、按秒计价）来自 `packages/contracts/src/remix-tools.ts`。

## 系统

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | `{ status: "ok", timestamp }` |
| GET | `/api/ready` | 数据库检查 + 当前模式（不返回任何密钥）；失败 `503` |

## 当前仍未提供的 API

- `GET /tools`、`GET /tools/:key/options`：工具目录与选项接口尚未提供（前端使用 `@mfaa/contracts` 静态目录与图片工具选项常量）
- 视频换人（`video-swap`）：尚未注册（`gated`），提交返回 `TOOL_NOT_AVAILABLE`
- 真实图片 / 数字人 / 视频 / 高清修复 / 视频反推 / 混剪供应商接口与回调：未接入（`PROVIDER_MODE=real` 返回 `PROVIDER_NOT_CONFIGURED`）
- 授权确认记录查询/撤销接口：暂无（`ConsentRecord` 只追加写入，未提供 API 或界面查看）
- 作品不支持把素材从作品移除（仅可整体删除作品）、不支持多作品合并或公开分享链接；没有批量下载/打包接口
