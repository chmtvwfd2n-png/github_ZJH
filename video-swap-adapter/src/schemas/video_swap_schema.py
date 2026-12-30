"""视频换人统一请求/返回模型与统一错误码（pydantic v2）。

对外接口（所有供应商共用）：
- POST /api/video-swap/task        入参 VideoSwapTaskRequest -> 返回 VideoSwapTaskCreateResponse
- GET  /api/video-swap/task/{id}   返回 VideoSwapTaskStatusResponse
异常统一转换为 AppError(ErrorCode, message)，由入口统一处理为 {"error": {...}} 响应。
"""

from __future__ import annotations

from enum import StrEnum
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator

# ---------------------------------------------------------------------------
# 闸门开关关闭时的统一提示文案（需求指定）
# ---------------------------------------------------------------------------
GATED_DISABLED_MESSAGE = "视频换人功能暂未开放，等待供应商资质审核完成"


class TaskStatus(StrEnum):
    """异步任务的统一状态机（对外只暴露这 4 个值）。"""

    PENDING = "pending"  # 已提交、排队中
    RUNNING = "running"  # 处理中
    SUCCESS = "success"  # 成功，result_video_url 可用
    FAILED = "failed"  # 失败，error_msg 说明原因


class ErrorCode(StrEnum):
    """统一错误码：上层业务只按这些 code 分支处理，不感知具体供应商。"""

    GATED_DISABLED = "GATED_DISABLED"  # 功能未开放（403）
    INVALID_PROVIDER = "INVALID_PROVIDER"  # 未知供应商名（400）
    VALIDATION_ERROR = "VALIDATION_ERROR"  # 请求体校验失败（422）
    TASK_NOT_FOUND = "TASK_NOT_FOUND"  # 任务不存在（404）
    PROVIDER_NOT_CONFIGURED = "PROVIDER_NOT_CONFIGURED"  # 供应商缺少密钥/地址配置（503）
    PROVIDER_NOT_IMPLEMENTED = "PROVIDER_NOT_IMPLEMENTED"  # 占位适配器尚未接入真实调用（501）
    PROVIDER_AUTH_FAILED = "PROVIDER_AUTH_FAILED"  # 供应商鉴权失败（502）
    QUOTA_EXCEEDED = "QUOTA_EXCEEDED"  # 超出调用额度上限 / 供应商额度耗尽（429）
    PROVIDER_API_ERROR = "PROVIDER_API_ERROR"  # 供应商接口报错（502）


_ERROR_HTTP_STATUS: dict[ErrorCode, int] = {
    ErrorCode.GATED_DISABLED: 403,
    ErrorCode.INVALID_PROVIDER: 400,
    ErrorCode.VALIDATION_ERROR: 422,
    ErrorCode.TASK_NOT_FOUND: 404,
    ErrorCode.PROVIDER_NOT_CONFIGURED: 503,
    ErrorCode.PROVIDER_NOT_IMPLEMENTED: 501,
    ErrorCode.PROVIDER_AUTH_FAILED: 502,
    ErrorCode.QUOTA_EXCEEDED: 429,
    ErrorCode.PROVIDER_API_ERROR: 502,
}


def error_http_status(code: ErrorCode) -> int:
    """统一错误码 -> HTTP 状态码。"""
    return _ERROR_HTTP_STATUS.get(code, 500)


class AppError(Exception):
    """统一业务异常：供应商适配器与路由层都只抛它，由 main.py 的异常处理器转成 {"error": {...}}。"""

    def __init__(
        self,
        code: ErrorCode,
        message: str,
        *,
        provider: str | None = None,
        task_id: str | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.provider = provider
        self.task_id = task_id


# ---------------------------------------------------------------------------
# 请求 / 返回模型
# ---------------------------------------------------------------------------
def _validate_public_http_url(value: str) -> str:
    """校验为 http(s) 绝对地址（供应商需要可公网/可访问的 URL，不做下载与探测）。"""
    text = value.strip()
    parsed = urlparse(text)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("必须是 http(s) 绝对地址")
    return text


class VideoSwapTaskRequest(BaseModel):
    """POST /api/video-swap/task 入参。"""

    model_config = ConfigDict(extra="forbid")

    provider: str = Field(default="default", min_length=1, max_length=64, description="供应商标识：volc | tencent（或 default 使用 DEFAULT_PROVIDER）")
    source_video_url: str = Field(min_length=1, max_length=2048, description="源视频地址（http/https）")
    ref_face_image_url: str = Field(min_length=1, max_length=2048, description="参考人脸图片地址（http/https）")
    callback_url: str | None = Field(default=None, max_length=2048, description="异步回调地址（可空；预留）")

    @field_validator("provider")
    @classmethod
    def _strip_provider(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not cleaned:
            raise ValueError("provider 不能为空")
        return cleaned

    @field_validator("source_video_url", "ref_face_image_url")
    @classmethod
    def _check_required_url(cls, value: str) -> str:
        return _validate_public_http_url(value)

    @field_validator("callback_url")
    @classmethod
    def _check_callback_url(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        return _validate_public_http_url(value)


class VideoSwapTaskCreateResponse(BaseModel):
    """POST /api/video-swap/task 返回。"""

    task_id: str = Field(description="统一任务 ID（uuid）")
    status: TaskStatus = TaskStatus.PENDING
    provider: str


class VideoSwapTaskStatusResponse(BaseModel):
    """GET /api/video-swap/task/{task_id} 返回。"""

    task_id: str
    status: TaskStatus
    progress: int = Field(ge=0, le=100, description="进度 0~100")
    result_video_url: str | None = None
    error_msg: str | None = None


class ErrorDetail(BaseModel):
    code: ErrorCode
    message: str
    provider: str | None = None
    task_id: str | None = None


class ErrorResponse(BaseModel):
    """统一错误响应体：{"error": {"code", "message", "provider", "task_id"}}。"""

    error: ErrorDetail
