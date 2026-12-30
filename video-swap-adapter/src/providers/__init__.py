"""供应商适配器包：抽象基类、内置占位适配器与工厂。"""

from .base import ProviderTaskState, VideoSwapProvider, provider_logger, utc_now_iso
from .provider_factory import PROVIDER_REGISTRY, get_provider, register_provider, resolve_provider_name
from .tencent_provider import TencentVideoSwapProvider
from .volc_provider import VolcVideoSwapProvider

__all__ = [
    "PROVIDER_REGISTRY",
    "ProviderTaskState",
    "TencentVideoSwapProvider",
    "VideoSwapProvider",
    "VolcVideoSwapProvider",
    "get_provider",
    "provider_logger",
    "register_provider",
    "resolve_provider_name",
    "utc_now_iso",
]
