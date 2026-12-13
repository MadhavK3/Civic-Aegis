"""
API Router for PostgreSQL Telemetry Queries, CSV Exports, and Database Configuration.
"""
import time
from typing import Optional
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from fastapi.responses import PlainTextResponse
from app.db import (
    get_recent_telemetry,
    clear_telemetry,
    clear_all_alerts,
    get_db_config,
    reconnect_db,
    get_telemetry_history,
    get_telemetry_stats,
    get_telemetry_series,
)
from app.connection_manager import ws_manager
from app.protocols.stream_source import stream_selector


class DatabaseConfigRequest(BaseModel):
    host: str
    port: int = 5432
    user: str
    password: str
    database: str


def create_telemetry_router(serial_mgr):
    router = APIRouter(prefix="/api/telemetry", tags=["telemetry"])

    @router.get("/db-config")
    async def fetch_db_config():
        """Returns current active database connection configuration."""
        return get_db_config()

    @router.post("/db-config")
    async def update_db_config(req: DatabaseConfigRequest):
        """Tests credentials, reconnects pool, and updates backend .env."""
        try:
            return await reconnect_db(
                host=req.host,
                port=req.port,
                user=req.user,
                password=req.password,
                database=req.database,
            )
        except Exception as e:
            raise HTTPException(status_code=400, detail=str(e))

    @router.post("/reset")
    async def reset_telemetry():
        """Wipes PostgreSQL telemetry data, alerts, and clears memory buffers."""
        await clear_telemetry()
        await clear_all_alerts()
        serial_mgr.seq = 1
        await ws_manager.broadcast({"type": "TELEMETRY_RESET"})
        return {"status": "success", "message": "Telemetry and alerts database tables reset successfully."}

    @router.get("/recent")
    async def get_recent(
        limit: int = 200,
        pole_id: Optional[int] = None,
        since_timestamp: Optional[float] = None
    ):
        data = await get_recent_telemetry(
            limit=limit, pole_id=pole_id, since_timestamp=since_timestamp, stream=stream_selector.active
        )
        return {"data": data}

    @router.get("/series")
    async def get_series(
        since_timestamp: float,
        points: int = Query(240, ge=10, le=1000),
        pole_id: Optional[int] = None,
    ):
        """Time-bucketed averages covering the whole requested range."""
        bucket = max(1.0, (time.time() - since_timestamp) / points)
        data = await get_telemetry_series(
            since_timestamp, bucket, pole_id=pole_id, stream=stream_selector.active
        )
        return {"data": data, "bucket_seconds": bucket}

    @router.get("/history")
    async def get_history(
        limit: int = 50,
        offset: int = 0,
        pole_id: Optional[int] = None,
        since_timestamp: Optional[float] = None,
        until_timestamp: Optional[float] = None,
        is_upright: Optional[bool] = None
    ):
        """Returns paginated historical records from PostgreSQL with total count."""
        return await get_telemetry_history(
            limit=limit,
            offset=offset,
            pole_id=pole_id,
            since_timestamp=since_timestamp,
            until_timestamp=until_timestamp,
            is_upright=is_upright,
            stream=stream_selector.active,
        )

    @router.get("/stats")
    async def get_stats(
        since_timestamp: Optional[float] = None,
        until_timestamp: Optional[float] = None,
        pole_id: Optional[int] = None
    ):
        """Returns aggregated telemetry stats (min, max, avg) for pole impact analysis."""
        return await get_telemetry_stats(
            since_timestamp=since_timestamp,
            until_timestamp=until_timestamp,
            pole_id=pole_id,
            stream=stream_selector.active,
        )

    @router.get("/export")
    async def export_telemetry_csv(
        pole_id: Optional[int] = None,
        since_timestamp: Optional[float] = None,
        limit: int = 1000
    ):
        """Generates downloadable CSV export of telemetry records."""
        records = await get_recent_telemetry(
            limit=limit, pole_id=pole_id, since_timestamp=since_timestamp, stream=stream_selector.active
        )

        headers = [
            "timestamp", "created_at", "pole_id", "seq", "is_upright",
            "tilt_angle_deg", "voltage_v", "current_ma", "power_w",
            "water_depth_cm", "anomaly_score", "is_ml_anomaly"
        ]

        lines = [",".join(headers)]
        for r in records:
            lines.append(",".join([
                str(r.get("timestamp") or ""),
                str(r.get("created_at") or ""),
                str(r.get("pole_id") or ""),
                str(r.get("seq") or ""),
                str(r.get("is_upright") if r.get("is_upright") is not None else ""),
                str(r.get("tilt_angle") if r.get("tilt_angle") is not None else ""),
                str(r.get("voltage") if r.get("voltage") is not None else ""),
                str(r.get("current_ma") if r.get("current_ma") is not None else ""),
                str(r.get("power") if r.get("power") is not None else ""),
                str(r.get("water_depth") if r.get("water_depth") is not None else ""),
                str(r.get("anomaly_score") if r.get("anomaly_score") is not None else ""),
                str(r.get("is_ml_anomaly") if r.get("is_ml_anomaly") is not None else ""),
            ]))

        return PlainTextResponse(
            content="\n".join(lines),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=telemetry_export.csv"},
        )

    return router
