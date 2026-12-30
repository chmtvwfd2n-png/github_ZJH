"""配置（pydantic-settings）：全部从环境变量 / .env 读取，禁止在代码里硬编码任何密钥或服务商地址。

字段命名与 .env.example 对齐（环境变量名不区分大小写）：
- DEFAULT_PROVIDER / GATED_SWAP_VIDEO / MAX_TASKS_PER_DAY / PROVIDER_TIMEOUT_SECONDS
- 每个供应商独立配置：<PROVIDER>_API_KEY / _API_SECRET / _ENDPOINT / _REGION / _BUCKET

拿到【服务商官方文档】后：把新的配置项（如模型 ID、回调验签公钥等）加进 Settings 与 _PROVIDER_FIELDS，
再同步更新 .env.example；各供应商的密钥用 SecretStr 承载，repr/日志中只会显示掩码。
"""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ProviderName = Literal["volc", "tencent"]


class ProviderEndpointConfig(BaseModel):
    """单个供应商的连接配置（全部来自环境变量；api_key/api_secret 用 SecretStr 防止意外打印）。"""

    model_config = ConfigDict(frozen=True)

    provider: str
    api_key: SecretStr | None = None
    api_secret: SecretStr | None = None
    endpoint: str = ""
    region: str = ""
    bucket: str = ""

    @property
    def is_configured(self) -> bool:
        """是否具备发起真实调用的最低配置：API Key 与接入地址。"""
        return bool(self.api_key and self.api_key.get_secret_value() and self.endpoint)

    def masked_summary(self) -> dict[str, str]:
        """可安全写入日志的配置摘要（绝不包含原始密钥）。"""

        def mask(secret: SecretStr | None) -> str:
            return "***" if secret and secret.get_secret_value() else "<unset>"

        return {
            "provider": self.provider,
            "api_key": mask(self.api_key),
            "api_secret": mask(self.api_secret),
            "endpoint": self.endpoint or "<unset>",
            "region": self.region or "<unset>",
            "bucket": self.bucket or "<unset>",
        }


class Settings(BaseSettings):
    """应用配置：从环境变量 / 项目根目录 .env 加载（缺失字段使用默认值，密钥默认空字符串）。"""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # ---- 闸门与默认项 ----
    GATED_SWAP_VIDEO: bool = Field(default=False, description="视频换人闸门开关；false 时所有请求返回 403")
    DEFAULT_PROVIDER: str = Field(default="volc", description="默认供应商：volc | tencent")
    MAX_TASKS_PER_DAY: int = Field(default=20, ge=0, description="每日提交任务上限（调用额度上限，0 表示不限制）")
    PROVIDER_TIMEOUT_SECONDS: float = Field(default=30.0, gt=0, description="调用供应商接口超时（秒）")

    # ---- 火山引擎（volc）：[服务商后台获取] ----
    VOLC_API_KEY: str = Field(default="", description="火山引擎 API Key（[服务商后台获取]）")
    VOLC_API_SECRET: str = Field(default="", description="火山引擎 API Secret（[服务商后台获取]，如采用 AK/SK 签名）")
    VOLC_ENDPOINT: str = Field(default="", description="火山引擎服务接入地址（[服务商后台获取]，不写死在代码里）")
    VOLC_REGION: str = Field(default="", description="火山引擎区域（[服务商后台获取]）")
    VOLC_BUCKET: str = Field(default="", description="火山引擎对象存储桶（[服务商后台获取]，如需要）")

    # ---- 腾讯云（tencent）：[服务商后台获取] ----
    TENCENT_API_KEY: str = Field(default="", description="腾讯云 SecretId / API Key（[服务商后台获取]）")
    TENCENT_API_SECRET: str = Field(default="", description="腾讯云 SecretKey（[服务商后台获取]）")
    TENCENT_ENDPOINT: str = Field(default="", description="腾讯云服务接入地址（[服务商后台获取]，不写死在代码里）")
    TENCENT_REGION: str = Field(default="", description="腾讯云区域（[服务商后台获取]）")
    TENCENT_BUCKET: str = Field(default="", description="腾讯云对象存储桶（[服务商后台获取]，如需要）")

    def get_provider_config(self, provider: str) -> ProviderEndpointConfig:
        """按供应商名读取其独立配置；未知供应商返回空配置（由工厂报 INVALID_PROVIDER）。"""
        key = provider.strip().lower()
        if key == "volc":
            return ProviderEndpointConfig(
                provider="volc",
                api_key=SecretStr(self.VOLC_API_KEY) if self.VOLC_API_KEY else None,
                api_secret=SecretStr(self.VOLC_API_SECRET) if self.VOLC_API_SECRET else None,
                endpoint=self.VOLC_ENDPOINT.strip(),
                region=self.VOLC_REGION.strip(),
                bucket=self.VOLC_BUCKET.strip(),
            )
        if key == "tencent":
            return ProviderEndpointConfig(
                provider="tencent",
                api_key=SecretStr(self.TENCENT_API_KEY) if self.TENCENT_API_KEY else None,
                api_secret=SecretStr(self.TENCENT_API_SECRET) if self.TENCENT_API_SECRET else None,
                endpoint=self.TENCENT_ENDPOINT.strip(),
                region=self.TENCENT_REGION.strip(),
                bucket=self.TENCENT_BUCKET.strip(),
            )
        return ProviderEndpointConfig(provider=key)

    def resolved_default_provider(self) -> str:
        return (self.DEFAULT_PROVIDER or "volc").strip().lower()


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """进程级单例配置（FastAPI 依赖与工厂默认使用；测试可用 dependency_overrides 或 cache_clear 覆盖）。"""
    return Settings()  # type: ignore[call-arg]  # pydantic-settings 从环境变量读取
