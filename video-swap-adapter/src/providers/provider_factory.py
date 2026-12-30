"""供应商工厂：根据请求体 provider / 配置选择并实例化适配器。

业务层只调用 get_provider(name, settings) 拿到 VideoSwapProvider 抽象接口；
新增供应商只需实现适配器类并 register_provider(...)（或直接加进 PROVIDER_REGISTRY），不用改路由。
"""

from __future__ import annotations

from ..config import Settings, get_settings
from ..schemas.video_swap_schema import AppError, ErrorCode
from .base import VideoSwapProvider
from .tencent_provider import TencentVideoSwapProvider
from .volc_provider import VolcVideoSwapProvider

#: 内置供应商注册表：{供应商标识: 适配器类}
PROVIDER_REGISTRY: dict[str, type[VideoSwapProvider]] = {
    VolcVideoSwapProvider.name: VolcVideoSwapProvider,
    TencentVideoSwapProvider.name: TencentVideoSwapProvider,
}


def register_provider(name: str, provider_cls: type[VideoSwapProvider]) -> None:
    """注册新的供应商适配器（也可用于测试注册 mock 供应商）。"""
    PROVIDER_REGISTRY[name.strip().lower()] = provider_cls


def resolve_provider_name(name: str, settings: Settings) -> str:
    """把请求中的 provider 规范化为小写标识；"default" 或空串使用配置的 DEFAULT_PROVIDER。"""
    key = (name or "").strip().lower()
    if not key or key == "default":
        key = settings.resolved_default_provider()
    return key


def get_provider(name: str, settings: Settings | None = None) -> VideoSwapProvider:
    """按名称创建供应商适配器实例；未知供应商抛统一错误码 INVALID_PROVIDER（HTTP 400）。"""
    active_settings = settings or get_settings()
    key = resolve_provider_name(name, active_settings)
    provider_cls = PROVIDER_REGISTRY.get(key)
    if provider_cls is None:
        available = ", ".join(sorted(PROVIDER_REGISTRY))
        raise AppError(
            ErrorCode.INVALID_PROVIDER,
            f"不支持的供应商：{name!r}（可选：{available}）",
            provider=key,
        )
    config = active_settings.get_provider_config(key)
    return provider_cls(config, timeout_seconds=active_settings.PROVIDER_TIMEOUT_SECONDS)
