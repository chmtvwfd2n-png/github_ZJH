# 视频换人多供应商适配后端模块（video-swap-adapter）

独立的 Python（uv + FastAPI + pydantic-settings）服务，只负责「视频换人」任务的统一供应商适配层与两条路由，不包含任何前端代码。

> 当前状态：供应商密钥、官方文档、审核权限尚未拿到，所有真实供应商调用均为**占位实现**（结构完整、参数对齐，不写死任何服务商地址与密钥）；`GATED_SWAP_VIDEO` 默认 `false`，关闭时所有请求返回 403。

## 目录结构

```
video-swap-adapter/
├── pyproject.toml
├── .env.example
├── README.md
├── src/
│   ├── providers/
│   │   ├── __init__.py
│   │   ├── base.py               # 抽象基类：统一接口、统一错误码、回调钩子预留
│   │   ├── volc_provider.py      # 火山引擎视频换人适配器（占位模板）
│   │   ├── tencent_provider.py   # 腾讯云适配器（占位模板）
│   │   └── provider_factory.py   # 工厂：按配置/注册表选择供应商
│   ├── schemas/
│   │   ├── __init__.py
│   │   └── video_swap_schema.py  # pydantic 请求/返回模型、统一错误码与异常
│   ├── config.py                 # pydantic-settings，读取环境变量（禁止硬编码密钥）
│   ├── api.py                    # FastAPI 路由：提交任务、查询任务 + 内存任务表 + 每日调用额度
│   └── main.py                   # 入口：create_app / app / uvicorn
└── tests/
    └── test_video_swap.py        # 单元测试（mock 供应商，不发起真实请求）
```

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/video-swap/task` | 提交视频换人任务。入参：`provider`、`source_video_url`、`ref_face_image_url`、`callback_url`（可为 null）。返回：`task_id`（uuid）、`status: "pending"`、`provider` |
| GET | `/api/video-swap/task/{task_id}` | 查询任务。返回：`task_id`、`status: "pending"|"running"|"success"|"failed"`、`progress: 0~100`、`result_video_url`、`error_msg` |

统一错误响应：`{"error": {"code": "...", "message": "...", "provider": "...", "task_id": "..."}}`

| 错误码 | HTTP | 含义 |
| --- | --- | --- |
| `GATED_DISABLED` | 403 | `GATED_SWAP_VIDEO=false`，提示「视频换人功能暂未开放，等待供应商资质审核完成」 |
| `INVALID_PROVIDER` | 400 | 未知的供应商名 |
| `VALIDATION_ERROR` | 422 | 请求体校验失败 |
| `TASK_NOT_FOUND` | 404 | 任务不存在 |
| `PROVIDER_NOT_CONFIGURED` | 503 | 该供应商缺少 api_key / endpoint 配置 |
| `PROVIDER_NOT_IMPLEMENTED` | 501 | 占位适配器尚未接入真实调用（拿到官方文档后补全） |
| `PROVIDER_AUTH_FAILED` | 502 | 供应商鉴权失败 |
| `QUOTA_EXCEEDED` | 429 | 超出本地每日调用上限（`MAX_TASKS_PER_DAY`）或供应商额度耗尽 |
| `PROVIDER_API_ERROR` | 502 | 供应商接口报错 |

## 启动与测试

```bash
cd video-swap-adapter
uv sync                                   # 创建 .venv 并安装依赖（含 dev 组）
cp .env.example .env                      # 本地配置；先保持 GATED_SWAP_VIDEO=false
uv run uvicorn src.main:app --reload --port 8010
# 未开放（默认）：POST http://127.0.0.1:8010/api/video-swap/task -> 403 GATED_DISABLED
```

```bash
uv run pytest                             # 单元测试（全部 mock，不发起真实网络请求）
```

拿到供应商官方文档、API Key 与审核权限后：在 `.env` 填入 `VOLC_*` / `TENCENT_*` 配置并设 `GATED_SWAP_VIDEO=true`，再按各适配器里 `TODO(官方文档)` 注释补全真实 HTTP 调用与状态映射即可，上层路由与业务无需改动。
