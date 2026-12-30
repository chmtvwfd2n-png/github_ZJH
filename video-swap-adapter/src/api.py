"""FastAPI 路由：视频换人任务的提交与查询（只暴露这两条统一接口）。

- POST /api/video-swap/task            提交异步任务 -> {"task_id", "status": "pending", "provider"}
- GET  /api/video-swap/task/{task_id}  轮询任务状态 -> {"task_id", "status", "progress", "result_video_url", "error_msg"}

业务代码只依赖 VideoSwapProvider 抽象接口；具体供应商由 provider_factory 按配置选择。
任务表与每日调用额度当前为进程内内存实现（单实例有效、重启清零）：
TODO(后续接入真实存储时): 换成 Redis/数据库（任务表 + 每日额度计数），多实例部署共享。
回调预留：拿到供应商官方文档后，可在此新增 POST /api/video-swap/callback/{provider} 路由，
先 provider.verify_callback(...) 验签，再 provider.handle_callback(...) 解析并为对应任务更新状态。
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends

from .config import Settings, get_settings
from .providers.base import utc_now_iso
from .providers.provider_factory import get_provider
from .schemas.video_swap_schema import (
    GATED_DISABLED_MESSAGE,
    AppError,
    ErrorCode,
    TaskStatus,
    VideoSwapTaskCreateResponse,
    VideoSwapTaskRequest,
    VideoSwapTaskStatusResponse,
)

logger = logging.getLogger("video_swap.api")

router = APIRouter(prefix="/api/video-swap", tags=["video-swap"])

SettingsDep = Annotated[Settings, Depends(get_settings)]


# ---------------------------------------------------------------------------
# 闸门开关（前置校验）
# ---------------------------------------------------------------------------
def require_gate(settings: SettingsDep) -> Settings:
    """GATED_SWAP_VIDEO=false 时所有请求直接返回 403（错误码 GATED_DISABLED）。"""
    if not settings.GATED_SWAP_VIDEO:
        raise AppError(ErrorCode.GATED_DISABLED, GATED_DISABLED_MESSAGE)
    return settings


GatedSettingsDep = Annotated[Settings, Depends(require_gate)]


# ---------------------------------------------------------------------------
# 内存任务表（统一 task_id <-> 供应商任务 ID + 最近一次状态）
# ---------------------------------------------------------------------------
@dataclass
class TaskRecord:
    task_id: str
    provider: str
    provider_task_id: str
    status: TaskStatus = TaskStatus.PENDING
    progress: int = 0
    result_video_url: str | None = None
    error_msg: str | None = None
    created_at: str = field(default_factory=utc_now_iso)
    updated_at: str = field(default_factory=utc_now_iso)


class _TaskStore:
    def __init__(self) -> None:
        self._records: dict[str, TaskRecord] = {}

    def add(self, record: TaskRecord) -> None:
        self._records[record.task_id] = record

    def get(self, task_id: str) -> TaskRecord | None:
        return self._records.get(task_id)

    def reset(self) -> None:
        self._records.clear()


TASK_STORE = _TaskStore()


# ---------------------------------------------------------------------------
# 每日调用额度上限（防止超支；0 = 不限制）
# ---------------------------------------------------------------------------
class _DailyQuota:
    def __init__(self) -> None:
        self._day: date | None = None
        self._count: int = 0

    def _roll(self) -> None:
        today = datetime.now(timezone.utc).date()
        if self._day != today:
            self._day = today
            self._count = 0

    def ensure_available(self, limit: int) -> None:
        """超出每日上限时抛统一错误码 QUOTA_EXCEEDED（HTTP 429）。"""
        self._roll()
        if limit > 0 and self._count >= limit:
            raise AppError(
                ErrorCode.QUOTA_EXCEEDED,
                f"今日视频换人调用次数已达上限（{limit} 次/天），请明天再试；上限可通过环境变量 MAX_TASKS_PER_DAY 调整（0 表示不限制）",
            )

    def record(self) -> None:
        self._roll()
        self._count += 1

    def rollback(self) -> None:
        """提交调用失败（未真正创建任务）时回退计数。"""
        self._count = max(0, self._count - 1)

    def used_today(self) -> int:
        self._roll()
        return self._count

    def reset(self) -> None:
        self._day = None
        self._count = 0


DAILY_QUOTA = _DailyQuota()


def reset_runtime_state() -> None:
    """清空内存任务表与每日额度计数（仅供测试使用）。"""
    TASK_STORE.reset()
    DAILY_QUOTA.reset()


# ---------------------------------------------------------------------------
# 路由
# ---------------------------------------------------------------------------
@router.post("/task", response_model=VideoSwapTaskCreateResponse)
async def create_video_swap_task(
    payload: VideoSwapTaskRequest,
    settings: GatedSettingsDep,
) -> VideoSwapTaskCreateResponse:
    """提交视频换人任务：前置闸门校验 -> 选择供应商适配器 -> 额度检查 -> 调用适配器提交 -> 记录任务。"""
    # 统一选择供应商（未知供应商 -> INVALID_PROVIDER 400；未配置密钥在适配器 submit_task 前抛 PROVIDER_NOT_CONFIGURED 503）
    provider = get_provider(payload.provider, settings)

    # 本地调用额度上限（计费保护）：超限直接 429，不触达供应商
    DAILY_QUOTA.ensure_available(settings.MAX_TASKS_PER_DAY)
    DAILY_QUOTA.record()
    try:
        state = await provider.submit_task(
            source_video_url=payload.source_video_url,
            ref_face_image_url=payload.ref_face_image_url,
            callback_url=payload.callback_url,
        )
    except BaseException:
        # 供应商提交失败（鉴权失败、额度耗尽、接口报错、占位未实现等）不计入本地每日额度
        DAILY_QUOTA.rollback()
        raise

    task_id = str(uuid4())
    record = TaskRecord(
        task_id=task_id,
        provider=provider.name,
        provider_task_id=state.task_id,
        status=TaskStatus.PENDING,  # 对外统一在提交阶段返回 pending（供应商已完成时由查询接口如实反映）
        progress=0,
    )
    TASK_STORE.add(record)
    # 日志规范：task_id、供应商名称、调用时间；绝不打印 api_key/secret
    logger.info(
        "video_swap.task_created task_id=%s provider=%s provider_task_id=%s at=%s",
        task_id,
        provider.name,
        state.task_id,
        record.created_at,
    )
    return VideoSwapTaskCreateResponse(task_id=task_id, status=TaskStatus.PENDING, provider=provider.name)


@router.get("/task/{task_id}", response_model=VideoSwapTaskStatusResponse)
async def get_video_swap_task(
    task_id: str,
    settings: GatedSettingsDep,
) -> VideoSwapTaskStatusResponse:
    """查询任务状态：按记录找到供应商适配器 -> 轮询供应商 -> 更新并返回统一状态。"""
    record = TASK_STORE.get(task_id)
    if record is None:
        raise AppError(ErrorCode.TASK_NOT_FOUND, f"未找到任务：{task_id}", task_id=task_id)

    provider = get_provider(record.provider, settings)
    state = await provider.query_task(record.provider_task_id)

    record.status = state.status
    record.progress = max(0, min(100, int(state.progress)))
    record.result_video_url = state.result_video_url
    record.error_msg = state.error_msg
    record.updated_at = utc_now_iso()

    logger.info(
        "video_swap.task_queried task_id=%s provider=%s status=%s progress=%s at=%s",
        record.task_id,
        record.provider,
        record.status.value,
        record.progress,
        record.updated_at,
    )
    return VideoSwapTaskStatusResponse(
        task_id=record.task_id,
        status=record.status,
        progress=record.progress,
        result_video_url=record.result_video_url,
        error_msg=record.error_msg,
    )
