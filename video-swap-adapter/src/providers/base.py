"""供应商适配器抽象基类：统一接口、统一日志、统一异常转换。

业务层（api.py）只依赖 VideoSwapProvider 的：
- async submit_task(...) -> ProviderTaskState  # 提交异步任务，返回供应商侧 task_id（状态 pending）
- async query_task(provider_task_id) -> ProviderTaskState  # 轮询查询（排队/处理中/成功/失败）
- async handle_callback(payload) -> ProviderTaskState | None  # 回调钩子预留位置（当前未接入路由）

新增供应商步骤（拿到【服务商官方文档】后）：
1. 在 providers/ 下新建 xxx_provider.py，实现 VideoSwapProvider 的 submit_task / query_task（按文档补全
   鉴权签名、请求字段映射、异步任务 ID 解析、状态与进度映射、错误码转换）；
2. 在 provider_factory.PROVIDER_REGISTRY 注册 {name: XxxProvider}；
3. 在 config.Settings 与 .env.example 增加该供应商的独立配置项；
4. 上层路由、任务表、错误码全部无需改动。
"""

from __future__ import annotations

import logging
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from typing import Any, ClassVar

from pydantic import BaseModel, ConfigDict, Field

from ..config import ProviderEndpointConfig
from ..schemas.video_swap_schema import AppError, ErrorCode, TaskStatus

# 专用于供应商适配器的日志器：只记录 task_id、供应商名、调用时间与动作，绝不记录 api_key/secret
provider_logger = logging.getLogger("video_swap.provider")


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class ProviderTaskState(BaseModel):
    """适配器向上层返回的统一任务状态（各供应商返回格式在适配器内完成映射）。"""

    model_config = ConfigDict(extra="ignore")

    task_id: str = Field(description="供应商侧（或适配器侧）任务 ID，用于后续查询")
    status: TaskStatus = TaskStatus.PENDING
    progress: int = Field(default=0, ge=0, le=100)
    result_video_url: str | None = None
    error_msg: str | None = None


class VideoSwapProvider(ABC):
    """视频换人供应商抽象基类（异步任务模式：提交 -> task_id -> 轮询状态，预留回调钩子）。"""

    #: 供应商标识（与请求体 provider、.env 前缀一致，如 "volc" / "tencent"）
    name: ClassVar[str]

    def __init__(self, config: ProviderEndpointConfig, *, timeout_seconds: float = 30.0) -> None:
        self.config = config
        self.timeout_seconds = timeout_seconds

    # ------------------------------------------------------------------
    # 统一接口（子类必须实现）
    # ------------------------------------------------------------------
    @abstractmethod
    async def submit_task(
        self,
        *,
        source_video_url: str,
        ref_face_image_url: str,
        callback_url: str | None = None,
    ) -> ProviderTaskState:
        """提交视频换人异步任务。

        约定：成功时返回 ProviderTaskState(task_id=供应商任务 ID, status=TaskStatus.PENDING)；
        鉴权失败抛 PROVIDER_AUTH_FAILED、额度耗尽抛 QUOTA_EXCEEDED、其他接口错误抛 PROVIDER_API_ERROR。
        """

    @abstractmethod
    async def query_task(self, provider_task_id: str) -> ProviderTaskState:
        """按供应商任务 ID 查询状态并映射为统一 TaskStatus（pending/running/success/failed）。"""

    # ------------------------------------------------------------------
    # 回调钩子（预留位置，当前不暴露为路由）
    # ------------------------------------------------------------------
    async def verify_callback(self, headers: dict[str, str], raw_body: bytes) -> bool:
        """回调验签预留钩子。

        TODO(官方文档): 按服务商回调签名规范（如 HMAC/时间戳/nonce）实现验签；
        在拿到官方文档前默认返回 False，避免误信未验签的回调。
        """
        _ = (headers, raw_body)
        return False

    async def handle_callback(self, payload: dict[str, Any]) -> ProviderTaskState | None:
        """回调通知处理预留钩子：把供应商回调载荷映射为统一 ProviderTaskState。

        TODO(官方文档): 实现回调字段解析与状态映射，并在 api.py 新增 POST /api/video-swap/callback/{provider}
        路由（先 verify_callback 再 handle_callback，按 provider_task_id 更新内存任务表）；
        当前默认抛 PROVIDER_NOT_IMPLEMENTED，表示尚未接入回调。
        """
        _ = payload
        raise AppError(
            ErrorCode.PROVIDER_NOT_IMPLEMENTED,
            f"{self.name} 供应商尚未接入异步回调（占位钩子），请使用查询接口轮询任务状态",
            provider=self.name,
        )

    # ------------------------------------------------------------------
    # 公共辅助
    # ------------------------------------------------------------------
    def _ensure_configured(self) -> None:
        """真实调用前的前置校验：缺少 API Key / Endpoint 时抛统一错误码 PROVIDER_NOT_CONFIGURED。"""
        if not self.config.is_configured:
            raise AppError(
                ErrorCode.PROVIDER_NOT_CONFIGURED,
                f"{self.name} 供应商尚未配置 API Key 或接入地址，请在 .env 中补充（见 .env.example），"
                "字段需从服务商后台获取",
                provider=self.name,
            )

    def _log_call(self, action: str, *, task_id: str | None = None, extra: str | None = None) -> None:
        """统一调用日志：task_id、供应商名称、调用时间（UTC ISO8601）；绝不输出任何密钥字段。"""
        provider_logger.info(
            "video_swap.provider_call provider=%s action=%s task_id=%s called_at=%s%s",
            self.name,
            action,
            task_id or "-",
            utc_now_iso(),
            f" {extra}" if extra else "",
        )

    def _raise_for_http_status(self, status_code: int, *, action: str) -> None:
        """把供应商 HTTP 状态码转换为统一错误码（未来真实调用时统一使用）。

        TODO(官方文档): 若服务商在错误响应体里返回业务错误码（如鉴权过期、余额不足、内容审核拒绝），
        在各自适配器里先解析响应体错误码，再映射为 AppError(PROVIDER_AUTH_FAILED / QUOTA_EXCEEDED / PROVIDER_API_ERROR)。
        """
        if status_code in (401, 403):
            raise AppError(ErrorCode.PROVIDER_AUTH_FAILED, f"{self.name} 供应商鉴权失败（HTTP {status_code}，{action}）", provider=self.name)
        if status_code == 429:
            raise AppError(ErrorCode.QUOTA_EXCEEDED, f"{self.name} 供应商调用额度已耗尽（HTTP 429，{action}）", provider=self.name)
        raise AppError(ErrorCode.PROVIDER_API_ERROR, f"{self.name} 供应商接口报错（HTTP {status_code}，{action}）", provider=self.name)
