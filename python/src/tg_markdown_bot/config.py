from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Literal

from dotenv import load_dotenv

ChannelAutoFormatMode = Literal["prefix", "all", "off"]


@dataclass(frozen=True)
class Config:
    bot_token: str
    allowed_user_ids: frozenset[int]
    target_channels: tuple[str, ...]
    channel_auto_format: ChannelAutoFormatMode

    @classmethod
    def from_env(cls) -> Config:
        load_dotenv()

        bot_token = os.getenv("BOT_TOKEN", "").strip()
        if not bot_token:
            raise ValueError("BOT_TOKEN environment variable is required.")

        raw_users = os.getenv("ALLOWED_USER_IDS", "").strip()
        allowed_users: set[int] = set()
        for item in raw_users.split(","):
            item = item.strip()
            if item:
                allowed_users.add(int(item))

        raw_channels = os.getenv("TARGET_CHANNELS", "").strip()
        target_channels = tuple(
            ch.strip() for ch in raw_channels.split(",") if ch.strip()
        )

        raw_mode = os.getenv("CHANNEL_AUTO_FORMAT", "prefix").strip().lower()
        if raw_mode not in ("prefix", "all", "off"):
            raise ValueError(
                f"Invalid CHANNEL_AUTO_FORMAT={raw_mode!r}. Expected 'prefix', 'all', or 'off'."
            )

        return cls(
            bot_token=bot_token,
            allowed_user_ids=frozenset(allowed_users),
            target_channels=target_channels,
            channel_auto_format=raw_mode,  # type: ignore[arg-type]
        )

    def is_user_allowed(self, user_id: int | None) -> bool:
        if not self.allowed_user_ids:
            return True
        return user_id is not None and user_id in self.allowed_user_ids
