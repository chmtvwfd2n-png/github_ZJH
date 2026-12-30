"""入口：创建 FastAPI 应用（挂载视频换人路由与统一异常处理器），并支持 python -m src.main 启动。

统一异常处理器：
- AppError -> {"error": {"code", "message", "provider", "task_id"}} + 对应 HTTP 状态码
- RequestValidationError -> 422 + 错误码 VALIDATION_ERROR（不回显完整请求体，避免泄露敏感输入）
"""

from __future__ import annotations

import logging
import os
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .api import router as video_swap_router
from .schemas.video_swap_schema import (
    AppError,
    ErrorCode,
    ErrorDetail,
    ErrorResponse,
    error_http_status,
)

DEFAULT_PORT = 8010


def configure_logging() -> None:
    """日志规范：带时间戳与 logger 名；业务日志只记录 task_id、供应商名称、调用时间，绝不打印密钥。"""
    logging.basicConfig(
        level=os.getenv("LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )


def _error_response(code: ErrorCode, message: str, *, provider: str | None = None, task_id: str | None = None) -> JSONResponse:
    body = ErrorResponse(error=ErrorDetail(code=code, message=message, provider=provider, task_id=task_id)).model_dump(mode="json")
    return JSONResponse(status_code=error_http_status(code), content=body)


def create_app() -> FastAPI:
    """构建 FastAPI 应用（测试中可多次调用，互不共享路由外的全局状态由 api.reset_runtime_state 负责）。"""
    app = FastAPI(
        title="mfaa video-swap adapter",
        version="0.1.0",
        description="视频换人多供应商适配层（占位实现）：统一接口解耦业务层与第三方供应商 API。",
    )
    app.include_router(video_swap_router)

    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError) -> JSONResponse:
        return _error_response(exc.code, exc.message, provider=exc.provider, task_id=exc.task_id)

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
        errors: list[Any] = list(exc.errors())[:5]
        parts = [
            f"{'.'.join(str(item) for item in err.get('loc', []))}: {err.get('msg', 'invalid')}"
            for err in errors
            if isinstance(err, dict)
        ]
        return _error_response(ErrorCode.VALIDATION_ERROR, "请求体校验失败：" + "; ".join(parts))

    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    configure_logging()
    uvicorn.run(
        "src.main:app",
        host=os.getenv("VIDEO_SWAP_HOST", "127.0.0.1"),
        port=int(os.getenv("VIDEO_SWAP_PORT", str(DEFAULT_PORT))),
        reload=False,
    )
