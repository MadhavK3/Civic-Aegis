"""
API Router for PostgreSQL Telemetry Queries, CSV Exports, and Database Configuration.
"""
import time
from typing import Optional
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from fastapi.responses import PlainTextResponse
from app.core.config import settings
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
from app.core.wire import iso_utc, to_wire
from app.db.nodes_repo import load_layout
from app.nodes import node_registry
from app.protocols.stream_source import stream_selector


def _as_documents(rows):
    documents = []
    for row in rows:
        document = to_wire(row)
        document["stored_at"] = row.get("created_at")
        documents.append(document)
    return documents


class DatabaseConfigRequest(BaseModel):
    host: str
    port: int = 5432
    user: str
    password: str = ""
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
            result = await reconnect_db(
                host=req.host,
                port=req.port,
                user=req.user,
                # Left blank in the form: keep the password already configured
                password=req.password or settings.DB_PASSWORD,
                database=req.database,
            )
        except Exception as e:
            raise HTTPException(status_code=400, detail=str(e)) from e
        await load_layout(node_registry)
        await ws_manager.broadcast({"type": "NODES_CHANGED", **node_registry.as_dict()})
        return result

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
        return {"data": _as_documents(data)}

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
        return {"data": _as_documents(data), "bucket_seconds": bucket}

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
        page = await get_telemetry_history(
            limit=limit,
            offset=offset,
            pole_id=pole_id,
            since_timestamp=since_timestamp,
            until_timestamp=until_timestamp,
            is_upright=is_upright,
            stream=stream_selector.active,
        )
        return {**page, "data": _as_documents(page["data"])}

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

        columns = [
            "recorded_at", "node_id", "network", "sequence", "tilted", "tilt_angle_deg",
            "voltage_v", "current_a", "power_w", "water_depth_cm", "anomaly_score", "is_anomaly",
        ]

        def cell(value):
            return "" if value is None else str(value)

        lines = [",".join(columns)]
        for r in records:
            node = node_registry.get(r.get("pole_id"))
            upright = r.get("is_upright")
            lines.append(",".join(cell(v) for v in (
                iso_utc(float(r.get("timestamp") or 0.0)),
                node.number if node else r.get("pole_id"),
                node.network if node else None,
                r.get("seq"),
                None if upright is None else not upright,
                r.get("tilt_angle"),
                r.get("voltage"),
                r.get("current_a"),
                r.get("power"),
                r.get("water_depth"),
                r.get("anomaly_score"),
                r.get("is_ml_anomaly"),
            )))

        return PlainTextResponse(
            content="\n".join(lines),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=telemetry_export.csv"},
        )

    return router
