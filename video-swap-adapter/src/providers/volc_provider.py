"""火山引擎（volc）视频换人适配器 —— 占位模板。

当前状态：官方文档、API Key、审核权限尚未拿到，这里实现：
- 配置前置校验（缺失 api_key / endpoint -> PROVIDER_NOT_CONFIGURED）
- 统一参数 -> 火山字段的映射骨架（build_submit_payload，参数对齐但字段名待文档确认）
- 调用日志（task_id、供应商、调用时间；绝不打印密钥）
- 真正的 HTTP 调用与响应解析保持占位：抛出 PROVIDER_NOT_IMPLEMENTED，并在 TODO(官方文档) 处标注补全点。

拿到【服务商官方文档】后只需补全本文件（不改上层路由/任务表/错误码）。
"""

from __future__ import annotations

from typing import Any, ClassVar

from ..schemas.video_swap_schema import AppError, ErrorCode, TaskStatus
from .base import ProviderTaskState, VideoSwapProvider

# TODO(官方文档): 接口路径属于火山引擎官方文档内容，拿到文档后替换下面两处占位值；
# 域名/接入地址来自 .env 的 VOLC_ENDPOINT（禁止写死在代码里）。
VOLC_SUBMIT_PATH = "/<VOLC_SUBMIT_PATH_FROM_OFFICIAL_DOCS>"
VOLC_QUERY_PATH = "/<VOLC_QUERY_PATH_FROM_OFFICIAL_DOCS>"


class VolcVideoSwapProvider(VideoSwapProvider):
    """火山引擎视频换人适配器（占位实现）。"""

    name: ClassVar[str] = "volc"
    submit_path: ClassVar[str] = VOLC_SUBMIT_PATH
    query_path: ClassVar[str] = VOLC_QUERY_PATH

    # ------------------------------------------------------------------
    # 参数映射（结构完整、参数对齐；字段名待官方文档确认）
    # ------------------------------------------------------------------
    def build_submit_payload(
        self,
        *,
        source_video_url: str,
        ref_face_image_url: str,
        callback_url: str | None,
    ) -> dict[str, Any]:
        """统一入参 -> 火山提交请求体（占位映射）。

        TODO(官方文档): 按火山文档确认下列映射：
        - 源视频字段名（video_url / video / media_url 等）与参考人脸图字段名（image_url / face_image 等）；
        - 是否需要外层包 data / req_key / action 等信封结构；
        - region / bucket 等是否必填（来自 self.config.region / self.config.bucket）；
        - callback_url 字段名与是否支持异步回调。
        """
        payload: dict[str, Any] = {
            "video_url": source_video_url,
            "ref_face_image_url": ref_face_image_url,
        }
        if callback_url:
            payload["callback_url"] = callback_url
        if self.config.region:
            payload["region"] = self.config.region
        if self.config.bucket:
            payload["bucket"] = self.config.bucket
        return payload

    def map_query_state(self, data: dict[str, Any]) -> ProviderTaskState:
        """火山查询响应 -> 统一 ProviderTaskState（占位映射）。

        TODO(官方文档): 按火山文档把供应商状态字符串映射为 TaskStatus：
        排队/待处理 -> PENDING；处理中 -> RUNNING；成功 -> SUCCESS（解析结果视频 URL 与进度百分比）；
        失败/审核拒绝 -> FAILED（解析 error_msg / 错误码）。
        """
        _ = data
        raise AppError(
            ErrorCode.PROVIDER_NOT_IMPLEMENTED,
            "volc 适配器为占位实现：尚未接入官方文档，无法解析查询响应",
            provider=self.name,
        )

    # ------------------------------------------------------------------
    # 统一接口实现（占位）
    # ------------------------------------------------------------------
    async def submit_task(
        self,
        *,
        source_video_url: str,
        ref_face_image_url: str,
        callback_url: str | None = None,
    ) -> ProviderTaskState:
        self._ensure_configured()
        payload = self.build_submit_payload(
            source_video_url=source_video_url,
            ref_face_image_url=ref_face_image_url,
            callback_url=callback_url,
        )
        self._log_call("submit_task", extra=f"payload_keys={sorted(payload)}")
        # TODO(官方文档):
        # 1. 用 httpx.AsyncClient(timeout=self.timeout_seconds) 请求 f"{self.config.endpoint.rstrip('/')}{self.submit_path}"；
        # 2. 按火山签名规范（如火山 V4 签名，使用 self.config.api_key / api_secret）生成鉴权头，禁止把密钥写进日志；
        # 3. 非 2xx 时调用 self._raise_for_http_status(resp.status_code, action="submit_task")，并根据响应体业务错误码做精细化映射；
        # 4. 成功时解析供应商任务 ID 与初始状态，返回 ProviderTaskState(task_id=..., status=TaskStatus.PENDING, progress=0)。
        raise AppError(
            ErrorCode.PROVIDER_NOT_IMPLEMENTED,
            "火山引擎视频换人适配器为占位实现：已校验配置并完成参数映射，待拿到官方文档与密钥后补全真实 HTTP 调用",
            provider=self.name,
        )

    async def query_task(self, provider_task_id: str) -> ProviderTaskState:
        self._ensure_configured()
        self._log_call("query_task", task_id=provider_task_id)
        # TODO(官方文档):
        # 1. 请求 f"{self.config.endpoint.rstrip('/')}{self.query_path}"（带上供应商任务 ID）；
        # 2. 按火山签名规范鉴权；非 2xx 调用 self._raise_for_http_status(..., action="query_task")；
        # 3. 成功时 return self.map_query_state(resp_json)。
        raise AppError(
            ErrorCode.PROVIDER_NOT_IMPLEMENTED,
            "火山引擎视频换人适配器为占位实现：待拿到官方文档后补全任务状态查询",
            provider=self.name,
        )

    # 已实现的状态机说明：成功查询时返回的进度应为 0~100 的整数
    @staticmethod
    def clamp_progress(value: int | float | None) -> int:
        if value is None:
            return 0
        return max(0, min(100, int(round(value))))
