"""
API Router for NIRIKSHA FloodCast predictive water-level forecasting.
"""

import json
from typing import Optional
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.db.forecasts_repo import get_recent_forecasts
from app.forecasting.model_loader import DEFAULT_MODEL_DIR
from app.nodes import node_registry

AUDIT_REPORT_PATH = DEFAULT_MODEL_DIR / "audit_report.json"


class SiteThresholdRequest(BaseModel):
    # null sets the limit for all nodes
    pole_id: Optional[int]
    warning_threshold_cm: Optional[float] = None


def create_forecast_router(floodcast_service):
    router = APIRouter(prefix="/api/forecast", tags=["forecasting"])

    @router.get("/status")
    async def get_forecast_status():
        """Returns FloodCast model status, provenance metadata, domain bounds, and per-pole statuses."""
        return floodcast_service.get_system_status(node.uid for node in node_registry.nodes())

    @router.get("/thresholds")
    async def get_site_thresholds():
        """Returns per-pole configurable flood-escalation warning thresholds (cm)."""
        return {
            "requires_local_calibration": True,
            "calibration_note": (
                "No universal flood depth threshold is safe for all electrical installations; "
                "configure thresholds per pole based on local foundation and conduit height."
            ),
            "pole_thresholds_cm": floodcast_service.get_site_thresholds(),
            "default_threshold_cm": floodcast_service.get_default_threshold(),
        }

    @router.post("/thresholds")
    async def update_site_threshold(req: SiteThresholdRequest):
        """Sets the water-depth warning threshold of one pole, or of all poles."""
        try:
            updated = floodcast_service.set_site_threshold(req.pole_id, req.warning_threshold_cm)
            return {
                "status": "success",
                "requires_local_calibration": True,
                "pole_thresholds_cm": updated,
            }
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @router.get("/evaluation")
    async def get_forecast_evaluation(threshold_cm: int = 10):
        """
        Offline early-warning skill from models/floodcast/audit_report.json (FloodNet
        test period, not live NIRIKSHA telemetry). 404 when the audit has not been run.
        """
        if not AUDIT_REPORT_PATH.exists():
            raise HTTPException(status_code=404, detail="FloodCast audit report not generated. Run `python -m app.forecasting.audit`.")
        try:
            report = json.loads(AUDIT_REPORT_PATH.read_text(encoding="utf-8"))
            events = report["events"]["chrono_test"][f"{threshold_cm}cm"]
            current, previous = events["v2_rolling"], events["v1_as_deployed"]
        except (KeyError, ValueError, OSError) as exc:
            raise HTTPException(status_code=404, detail=f"No evaluation for {threshold_cm} cm: {exc}") from exc

        lead = current.get("lead_time_minutes") or {}
        prev_rate = previous.get("detection_rate")
        rate = current.get("detection_rate")
        return {
            "source": "Offline replay on FloodNet chronological test period",
            "threshold_cm": threshold_cm,
            "crossings_scored": current["crossings_scored"],
            "crossings_warned": current["warned_in_advance"],
            "detection_rate": rate,
            "warning_episodes": current["warning_episodes"],
            "false_warning_episodes": current["false_warning_episodes"],
            "false_warning_ratio": current["false_warning_ratio"],
            "median_lead_time_minutes": lead.get("median"),
            "previous_model_detection_rate": prev_rate,
            "detection_rate_change_points": (
                round((rate - prev_rate) * 100, 1) if rate is not None and prev_rate is not None else None
            ),
        }

    @router.get("/{pole_id}")
    async def get_pole_forecast(pole_id: int):
        """Returns current water depth, 5/10/15-minute XGBoost predictions, and warm-up status."""
        if pole_id < 1:
            raise HTTPException(status_code=400, detail="pole_id must be >= 1")
        resp = floodcast_service.get_pole_forecast(pole_id)
        return JSONResponse(content=resp.model_dump(by_alias=True))

    @router.get("/{pole_id}/history")
    async def get_pole_forecast_history(pole_id: int, limit: int = Query(50, ge=1, le=500)):
        """Returns recent 5-minute aggregated observations and generated forecasts for a pole."""
        if pole_id < 1:
            raise HTTPException(status_code=400, detail="pole_id must be >= 1")
        in_memory = floodcast_service.get_pole_forecast_history(pole_id, limit=limit)
        db_rows = await get_recent_forecasts(pole_id=pole_id, limit=limit)
        in_memory["persisted_forecasts"] = db_rows
        return in_memory

    return router
