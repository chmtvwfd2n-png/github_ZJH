"""单元测试示例：全部使用 Mock 供应商，不发起任何真实网络请求。

覆盖：
- 闸门开关（GATED_SWAP_VIDEO=false -> 403 + 指定提示文案）
- 统一接口 POST /api/video-swap/task 与 GET /api/video-swap/task/{task_id} 的 pending -> running -> success / failed 状态流
- 未知供应商 400、任务不存在 404、请求体校验 422
- 每日调用额度上限 429（失败提交不扣本地额度）
- 供应商鉴权失败 -> PROVIDER_AUTH_FAILED、占位适配器（volc/tencent）未配置 503 / 已配置但未实现 501
- 日志与响应中不出现原始 api_key；配置从环境变量读取且 SecretStr 掩码
"""

from __future__ import annotations

import logging
import uuid

import pytest
from fastapi.testclient import TestClient

from src.api import DAILY_QUOTA, reset_runtime_state
from src.config import Settings, get_settings
from src.main import create_app
from src.providers.base import ProviderTaskState, VideoSwapProvider
from src.providers.provider_factory import PROVIDER_REGISTRY, get_provider
from src.schemas.video_swap_schema import GATED_DISABLED_MESSAGE, AppError, ErrorCode, TaskStatus

SECRET_KEY = "super-secret-api-key-should-never-appear"

PAYLOAD = {
    "provider": "mock",
    "source_video_url": "https://example.com/source.mp4",
    "ref_face_image_url": "https://example.com/face.png",
    "callback_url": None,
}


class MockProvider(VideoSwapProvider):
    """测试用 Mock 供应商：submit 立即返回供应商任务 ID，query 按预置状态序列推进。"""

    name = "mock"
    states: list[ProviderTaskState] = []
    submit_calls: list[tuple[str, str, str | None]] = []
    query_index: int = 0
    fail_auth: bool = False

    async def submit_task(
        self,
        *,
        source_video_url: str,
        ref_face_image_url: str,
        callback_url: str | None = None,
    ) -> ProviderTaskState:
        if self.__class__.fail_auth:
            raise AppError(ErrorCode.PROVIDER_AUTH_FAILED, "mock 鉴权失败", provider=self.name)
        self.__class__.submit_calls.append((source_video_url, ref_face_image_url, callback_url))
        return ProviderTaskState(task_id=f"mock-task-{len(self.__class__.submit_calls)}", status=TaskStatus.PENDING)

    async def query_task(self, provider_task_id: str) -> ProviderTaskState:
        _ = provider_task_id
        idx = self.__class__.query_index
        states = self.__class__.states
        state = states[min(idx, len(states) - 1)]
        self.__class__.query_index += 1
        return state


@pytest.fixture(autouse=True)
def _mock_provider(monkeypatch: pytest.MonkeyPatch) -> None:
    """每个测试前重置 Mock 状态并注册到工厂；测试结束后由 monkeypatch 自动还原注册表。"""
    MockProvider.states = []
    MockProvider.submit_calls = []
    MockProvider.query_index = 0
    MockProvider.fail_auth = False
    monkeypatch.setitem(PROVIDER_REGISTRY, MockProvider.name, MockProvider)
    reset_runtime_state()


@pytest.fixture()
def make_client():
    def _make(**overrides: object) -> TestClient:
        reset_runtime_state()
        defaults: dict[str, object] = {
            "GATED_SWAP_VIDEO": True,
            "DEFAULT_PROVIDER": "mock",
            "MAX_TASKS_PER_DAY": 20,
            # 显式置空供应商配置，避免受宿主环境变量影响
            "VOLC_API_KEY": "",
            "VOLC_API_SECRET": "",
            "VOLC_ENDPOINT": "",
            "VOLC_REGION": "",
            "VOLC_BUCKET": "",
            "TENCENT_API_KEY": "",
            "TENCENT_API_SECRET": "",
            "TENCENT_ENDPOINT": "",
            "TENCENT_REGION": "",
            "TENCENT_BUCKET": "",
        }
        defaults.update(overrides)
        settings = Settings(_env_file=None, **defaults)  # type: ignore[arg-type]
        app = create_app()
        app.dependency_overrides[get_settings] = lambda: settings
        return TestClient(app)

    return _make


def _error_code(response) -> str:  # type: ignore[no-untyped-def]
    return response.json()["error"]["code"]


# ---------------------------------------------------------------------------
# 闸门开关
# ---------------------------------------------------------------------------
def test_gate_disabled_returns_403_with_required_message(make_client) -> None:  # type: ignore[no-untyped-def]
    client = make_client(GATED_SWAP_VIDEO=False)

    created = client.post("/api/video-swap/task", json=PAYLOAD)
    assert created.status_code == 403
    body = created.json()
    assert body["error"]["code"] == ErrorCode.GATED_DISABLED
    assert body["error"]["message"] == GATED_DISABLED_MESSAGE == "视频换人功能暂未开放，等待供应商资质审核完成"

    queried = client.get("/api/video-swap/task/any-task-id")
    assert queried.status_code == 403
    assert _error_code(queried) == ErrorCode.GATED_DISABLED


# ---------------------------------------------------------------------------
# 正常异步任务流
# ---------------------------------------------------------------------------
def test_submit_and_poll_task_lifecycle(make_client) -> None:  # type: ignore[no-untyped-def]
    MockProvider.states = [
        ProviderTaskState(task_id="mock-task-1", status=TaskStatus.PENDING, progress=0),
        ProviderTaskState(task_id="mock-task-1", status=TaskStatus.RUNNING, progress=50),
        ProviderTaskState(
            task_id="mock-task-1",
            status=TaskStatus.SUCCESS,
            progress=100,
            result_video_url="https://cdn.example.com/result.mp4",
        ),
    ]
    client = make_client()

    created = client.post("/api/video-swap/task", json=PAYLOAD)
    assert created.status_code == 200
    created_body = created.json()
    assert set(created_body) == {"task_id", "status", "provider"}
    assert created_body["status"] == "pending"
    assert created_body["provider"] == "mock"
    uuid.UUID(created_body["task_id"])  # 必须是合法 uuid
    assert MockProvider.submit_calls == [("https://example.com/source.mp4", "https://example.com/face.png", None)]

    task_id = created_body["task_id"]

    first = client.get(f"/api/video-swap/task/{task_id}")
    assert first.status_code == 200
    assert first.json() == {
        "task_id": task_id,
        "status": "pending",
        "progress": 0,
        "result_video_url": None,
        "error_msg": None,
    }

    second = client.get(f"/api/video-swap/task/{task_id}").json()
    assert second["status"] == "running" and second["progress"] == 50

    third = client.get(f"/api/video-swap/task/{task_id}").json()
    assert third["status"] == "success"
    assert third["progress"] == 100
    assert third["result_video_url"] == "https://cdn.example.com/result.mp4"
    assert third["error_msg"] is None


def test_failed_task_exposes_error_msg(make_client) -> None:  # type: ignore[no-untyped-def]
    MockProvider.states = [
        ProviderTaskState(task_id="mock-task-1", status=TaskStatus.FAILED, progress=40, error_msg="人脸检测失败"),
    ]
    client = make_client()
    task_id = client.post("/api/video-swap/task", json=PAYLOAD).json()["task_id"]

    body = client.get(f"/api/video-swap/task/{task_id}").json()
    assert body["status"] == "failed"
    assert body["progress"] == 40
    assert body["error_msg"] == "人脸检测失败"
    assert body["result_video_url"] is None


def test_default_provider_alias(make_client) -> None:  # type: ignore[no-untyped-def]
    MockProvider.states = [ProviderTaskState(task_id="mock-task-1", status=TaskStatus.PENDING)]
    client = make_client(DEFAULT_PROVIDER="mock")

    created = client.post("/api/video-swap/task", json={**PAYLOAD, "provider": "default"})
    assert created.status_code == 200
    assert created.json()["provider"] == "mock"


# ---------------------------------------------------------------------------
# 统一错误映射
# ---------------------------------------------------------------------------
def test_unknown_provider_returns_400(make_client) -> None:  # type: ignore[no-untyped-def]
    client = make_client()
    response = client.post("/api/video-swap/task", json={**PAYLOAD, "provider": "not-a-provider"})
    assert response.status_code == 400
    assert _error_code(response) == ErrorCode.INVALID_PROVIDER


def test_task_not_found_returns_404(make_client) -> None:  # type: ignore[no-untyped-def]
    client = make_client()
    response = client.get("/api/video-swap/task/does-not-exist")
    assert response.status_code == 404
    assert _error_code(response) == ErrorCode.TASK_NOT_FOUND


def test_validation_error_returns_unified_code(make_client) -> None:  # type: ignore[no-untyped-def]
    client = make_client()

    missing = client.post("/api/video-swap/task", json={"provider": "mock", "source_video_url": "https://example.com/a.mp4"})
    assert missing.status_code == 422
    assert _error_code(missing) == ErrorCode.VALIDATION_ERROR

    bad_url = client.post("/api/video-swap/task", json={**PAYLOAD, "ref_face_image_url": "ftp://example.com/face.png"})
    assert bad_url.status_code == 422
    assert _error_code(bad_url) == ErrorCode.VALIDATION_ERROR

    extra_field = client.post("/api/video-swap/task", json={**PAYLOAD, "unexpected": 1})
    assert extra_field.status_code == 422
    assert _error_code(extra_field) == ErrorCode.VALIDATION_ERROR


def test_provider_auth_failure_maps_to_unified_code_and_does_not_consume_quota(make_client) -> None:  # type: ignore[no-untyped-def]
    MockProvider.fail_auth = True
    MockProvider.states = [ProviderTaskState(task_id="mock-task-1", status=TaskStatus.PENDING)]
    client = make_client(MAX_TASKS_PER_DAY=1)

    failed = client.post("/api/video-swap/task", json=PAYLOAD)
    assert failed.status_code == 502
    assert _error_code(failed) == ErrorCode.PROVIDER_AUTH_FAILED
    assert failed.json()["error"]["provider"] == "mock"
    # 失败的提交不计入本地每日额度
    assert DAILY_QUOTA.used_today() == 0

    MockProvider.fail_auth = False
    ok = client.post("/api/video-swap/task", json=PAYLOAD)
    assert ok.status_code == 200
    assert DAILY_QUOTA.used_today() == 1


def test_daily_quota_exceeded_returns_429(make_client) -> None:  # type: ignore[no-untyped-def]
    MockProvider.states = [ProviderTaskState(task_id="mock-task-1", status=TaskStatus.PENDING)]
    client = make_client(MAX_TASKS_PER_DAY=2)

    assert client.post("/api/video-swap/task", json=PAYLOAD).status_code == 200
    assert client.post("/api/video-swap/task", json=PAYLOAD).status_code == 200
    # 超限请求直接 429，不触达供应商（submit 只被调用 2 次）
    over = client.post("/api/video-swap/task", json=PAYLOAD)
    assert over.status_code == 429
    assert _error_code(over) == ErrorCode.QUOTA_EXCEEDED
    assert len(MockProvider.submit_calls) == 2


# ---------------------------------------------------------------------------
# 占位适配器（volc / tencent）
# ---------------------------------------------------------------------------
def test_volc_without_config_returns_503(make_client) -> None:  # type: ignore[no-untyped-def]
    client = make_client()
    response = client.post("/api/video-swap/task", json={**PAYLOAD, "provider": "volc"})
    assert response.status_code == 503
    assert _error_code(response) == ErrorCode.PROVIDER_NOT_CONFIGURED


def test_volc_placeholder_configured_returns_501_and_never_leaks_api_key(make_client, caplog: pytest.LogCaptureFixture) -> None:  # type: ignore[no-untyped-def]
    client = make_client(
        VOLC_API_KEY=SECRET_KEY,
        VOLC_API_SECRET=SECRET_KEY + "-secret",
        VOLC_ENDPOINT="https://volc.example.invalid",
        VOLC_REGION="cn-north-1",
        VOLC_BUCKET="demo-bucket",
    )
    with caplog.at_level(logging.INFO):
        response = client.post("/api/video-swap/task", json={**PAYLOAD, "provider": "volc"})

    assert response.status_code == 501
    assert _error_code(response) == ErrorCode.PROVIDER_NOT_IMPLEMENTED
    # 响应与日志都不得包含原始密钥
    assert SECRET_KEY not in response.text
    assert SECRET_KEY not in caplog.text
    # 调用日志包含供应商名称与时间字段
    provider_logs = [record.getMessage() for record in caplog.records if record.name == "video_swap.provider"]
    assert any("provider=volc" in message and "action=submit_task" in message and "called_at=" in message for message in provider_logs)


def test_volc_configured_never_consumes_quota_on_placeholder_failure(make_client) -> None:  # type: ignore[no-untyped-def]
    client = make_client(MAX_TASKS_PER_DAY=1, VOLC_API_KEY=SECRET_KEY, VOLC_ENDPOINT="https://volc.example.invalid")
    assert client.post("/api/video-swap/task", json={**PAYLOAD, "provider": "volc"}).status_code == 501
    assert DAILY_QUOTA.used_today() == 0


def test_tencent_placeholder_returns_501_when_configured(make_client) -> None:  # type: ignore[no-untyped-def]
    client = make_client(
        TENCENT_API_KEY=SECRET_KEY,
        TENCENT_API_SECRET=SECRET_KEY + "-secret",
        TENCENT_ENDPOINT="https://tencent.example.invalid",
        TENCENT_REGION="ap-guangzhou",
    )
    response = client.post("/api/video-swap/task", json={**PAYLOAD, "provider": "tencent"})
    assert response.status_code == 501
    assert _error_code(response) == ErrorCode.PROVIDER_NOT_IMPLEMENTED
    assert SECRET_KEY not in response.text


def test_callback_hook_defaults_to_not_implemented(make_client) -> None:  # type: ignore[no-untyped-def]
    provider = get_provider("volc", Settings(_env_file=None, GATED_SWAP_VIDEO=True, VOLC_API_KEY=SECRET_KEY, VOLC_ENDPOINT="https://volc.example.invalid"))  # type: ignore[arg-type]
    assert provider.name == "volc"
    # 回调验签默认返回 False（未拿到官方文档前不信任回调）
    import asyncio

    assert asyncio.run(provider.verify_callback({}, b"{}")) is False
    with pytest.raises(AppError) as exc_info:
        asyncio.run(provider.handle_callback({}))
    assert exc_info.value.code == ErrorCode.PROVIDER_NOT_IMPLEMENTED


# ---------------------------------------------------------------------------
# 配置读取与密钥掩码
# ---------------------------------------------------------------------------
def test_settings_reads_env_and_masks_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GATED_SWAP_VIDEO", "false")
    monkeypatch.setenv("DEFAULT_PROVIDER", "tencent")
    monkeypatch.setenv("VOLC_API_KEY", SECRET_KEY)
    monkeypatch.setenv("VOLC_ENDPOINT", "https://volc.example.invalid")
    monkeypatch.setenv("VOLC_REGION", "cn-north-1")

    settings = Settings(_env_file=None)  # type: ignore[arg-type]
    assert settings.GATED_SWAP_VIDEO is False  # 默认关闭
    assert settings.resolved_default_provider() == "tencent"

    config = settings.get_provider_config("volc")
    assert config.is_configured is True
    summary = config.masked_summary()
    assert summary["api_key"] == "***"
    assert SECRET_KEY not in repr(config)
    assert SECRET_KEY not in str(summary)

    # 默认值：未配置任何环境变量时闸门关闭、默认供应商 volc、额度上限为正数
    for name in ["GATED_SWAP_VIDEO", "DEFAULT_PROVIDER", "VOLC_API_KEY", "VOLC_ENDPOINT", "VOLC_REGION", "MAX_TASKS_PER_DAY"]:
        monkeypatch.delenv(name, raising=False)
    defaults = Settings(_env_file=None)  # type: ignore[arg-type]
    assert defaults.GATED_SWAP_VIDEO is False
    assert defaults.resolved_default_provider() == "volc"
    assert defaults.MAX_TASKS_PER_DAY > 0
    assert defaults.get_provider_config("volc").is_configured is False
