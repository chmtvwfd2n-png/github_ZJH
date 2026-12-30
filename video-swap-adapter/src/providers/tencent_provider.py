"""腾讯云（tencent）视频换人适配器 —— 占位模板。

与 volc_provider 结构完全对齐：配置前置校验 -> 参数映射骨架 -> 调用日志 -> 占位真实调用。
拿到【服务商官方文档】后只需补全本文件（勿改上层路由/任务表/错误码）。
"""

from __future__ import annotations

from typing import Any, ClassVar

from ..schemas.video_swap_schema import AppError, ErrorCode, TaskStatus
from .base import ProviderTaskState, VideoSwapProvider

# TODO(官方文档): 接口路径（Action / Version / 资源路径等）属于腾讯云官方文档内容，拿到文档后替换占位值；
# 域名/接入地址来自 .env 的 TENCENT_ENDPOINT（禁止写死在代码里）。
TENCENT_SUBMIT_PATH = "/<TENCENT_SUBMIT_PATH_FROM_OFFICIAL_DOCS>"
TENCENT_QUERY_PATH = "/<TENCENT_QUERY_PATH_FROM_OFFICIAL_DOCS>"


class TencentVideoSwapProvider(VideoSwapProvider):
    """腾讯云视频换人适配器（占位实现）。"""

    name: ClassVar[str] = "tencent"
    submit_path: ClassVar[str] = TENCENT_SUBMIT_PATH
    query_path: ClassVar[str] = TENCENT_QUERY_PATH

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
        """统一入参 -> 腾讯云提交请求体（占位映射）。

        TODO(官方文档): 按腾讯云文档确认下列映射：
        - 源视频与参考人脸图字段名（VideoUrl / ImageUrl / InputVideo 等）及嵌套结构；
        - Action / Version / Region 等公共参数（region 来自 self.config.region）；
        - 是否使用 COS bucket（self.config.bucket）中转输入输出；
        - 回调相关参数（CallbackUrl / SessionId 等）。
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
        """腾讯云查询响应 -> 统一 ProviderTaskState（占位映射）。

        TODO(官方文档): 把供应商状态映射为 TaskStatus：
        排队/等待 -> PENDING；处理中 -> RUNNING（解析进度 0~100）；成功 -> SUCCESS（解析结果视频地址）；
        失败 -> FAILED（解析失败原因与错误码，如内容审核未通过、人脸检测失败）。
        """
        _ = data
        raise AppError(
            ErrorCode.PROVIDER_NOT_IMPLEMENTED,
            "tencent 适配器为占位实现：尚未接入官方文档，无法解析查询响应",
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
        # 2. 按腾讯云 TC3-HMAC-SHA256 签名规范（SecretId=self.config.api_key / SecretKey=self.config.api_secret）生成 Authorization 头，禁止把密钥写进日志；
        # 3. 非 2xx 调用 self._raise_for_http_status(resp.status_code, action="submit_task")，并按响应体 Error.Code 做精细化映射；
        # 4. 成功时解析腾讯云返回的任务 ID（如 TaskId / JobId），返回 ProviderTaskState(task_id=..., status=TaskStatus.PENDING, progress=0)。
        raise AppError(
            ErrorCode.PROVIDER_NOT_IMPLEMENTED,
            "腾讯云视频换人适配器为占位实现：已校验配置并完成参数映射，待拿到官方文档与密钥后补全真实 HTTP 调用",
            provider=self.name,
        )

    async def query_task(self, provider_task_id: str) -> ProviderTaskState:
        self._ensure_configured()
        self._log_call("query_task", task_id=provider_task_id)
        # TODO(官方文档):
        # 1. 请求 f"{self.config.endpoint.rstrip('/')}{self.query_path}"（带上供应商任务 ID）；
        # 2. 按 TC3 签名规范鉴权；非 2xx 调用 self._raise_for_http_status(..., action="query_task")；
        # 3. 成功时 return self.map_query_state(resp_json)。
        raise AppError(
            ErrorCode.PROVIDER_NOT_IMPLEMENTED,
            "腾讯云视频换人适配器为占位实现：待拿到官方文档后补全任务状态查询",
            provider=self.name,
        )
