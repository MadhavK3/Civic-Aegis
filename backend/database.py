"""
Backward-compatibility facade for CIVIC-AEGIS IoT database operations.
All core implementations reside in the modular `app.db` package.
"""
from app.db import (
    init_db,
    close_db,
    reconnect_db,
    get_pool,
    get_db_config,
    buffer_insert_telemetry,
    flush_buffer_now,
    batch_flush_worker,
    clear_buffer,
    get_recent_telemetry,
    get_telemetry_history,
    get_telemetry_stats,
    clear_telemetry,
    record_alert_if_new,
    get_alerts,
    resolve_alert,
    resolve_multiple_alerts,
    resolve_all_alerts,
    clear_all_alerts,
)

__all__ = [
    "init_db",
    "close_db",
    "reconnect_db",
    "get_pool",
    "get_db_config",
    "buffer_insert_telemetry",
    "flush_buffer_now",
    "batch_flush_worker",
    "clear_buffer",
    "get_recent_telemetry",
    "get_telemetry_history",
    "get_telemetry_stats",
    "clear_telemetry",
    "record_alert_if_new",
    "get_alerts",
    "resolve_alert",
    "resolve_multiple_alerts",
    "resolve_all_alerts",
    "clear_all_alerts",
]
