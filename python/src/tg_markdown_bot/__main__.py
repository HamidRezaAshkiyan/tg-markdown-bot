from __future__ import annotations

import logging
import sys

from .bot import create_application
from .config import Config


def main() -> None:
    logging.basicConfig(
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        level=logging.INFO,
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)

    try:
        config = Config.from_env()
    except ValueError as exc:
        logging.error("Configuration error: %s", exc)
        sys.exit(1)

    logging.info(
        "Starting tg-markdown-bot (channel_auto_format=%s, target_channels=%d)",
        config.channel_auto_format,
        len(config.target_channels),
    )
    app = create_application(config)
    app.run_polling(drop_pending_updates=True)


if __name__ == "__main__":
    main()
