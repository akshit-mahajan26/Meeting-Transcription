"""Request and response models of the Fireflies account-linking endpoints (plan section 8)."""

from datetime import datetime
from typing import Any

from pydantic import BaseModel, SecretStr, field_validator


class ConnectRequest(BaseModel):
    password: SecretStr
    api_key: SecretStr
    sync_project: str | None = None

    @field_validator("api_key")
    @classmethod
    def _not_blank(cls, value: SecretStr) -> SecretStr:
        key = value.get_secret_value().strip()
        if not key:
            raise ValueError("An API key is required.")
        return SecretStr(key)


class DisconnectRequest(BaseModel):
    password: SecretStr
    keep_meetings: bool = False  # keep every synced meeting permanently instead of scheduling it for deletion


class SettingsRequest(BaseModel):
    """Only the fields present in the body are applied (model_fields_set)."""

    auto_sync: bool | None = None
    sync_project: str | None = None


class SyncRequest(BaseModel):
    include_deleted: bool = False


class PendingDeletion(BaseModel):
    meetings: int
    purge_at: datetime | None


class StatusResponse(BaseModel):
    linked: bool
    account_email: str | None
    auto_sync: bool
    sync_project: str | None
    sync_running: bool
    sync_heartbeat_at: datetime | None
    last_synced_at: datetime | None
    last_sync_result: dict[str, Any] | None
    pending_deletion: PendingDeletion | None
    deleted_meetings: int = 0
    synced_meetings: int = 0  # meetings a disconnect would schedule for deletion
    retention_days: int  # MEETING_RETENTION_DAYS, shown in the disconnect dialog


class DisconnectResponse(BaseModel):
    purge_at: datetime | None  # None when the meetings were kept
    meetings_scheduled: int
    meetings_kept: int = 0


class KeepResponse(BaseModel):
    meetings_kept: int
