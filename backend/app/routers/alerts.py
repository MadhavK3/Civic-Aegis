"""
API Router for Persistent PostgreSQL Alerts (Querying, Assigning, Tracking, Resolving).
"""
from typing import Optional, List
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from app.db import (
    get_alerts,
    assign_alert,
    update_alert_status,
    resolve_alert,
    resolve_multiple_alerts,
    resolve_all_alerts,
    clear_all_alerts,
)
from app.connection_manager import ws_manager
from app.protocols.stream_source import stream_selector


class ResolveRequest(BaseModel):
    resolved_by: str = "Operator"


class ResolveMultipleRequest(BaseModel):
    alert_ids: List[int]
    resolved_by: str = "Operator"


class AssignAlertRequest(BaseModel):
    assigned_to: str
    notes: Optional[str] = None


class UpdateAlertStatusRequest(BaseModel):
    status: str
    operator: Optional[str] = None
    notes: Optional[str] = None


def create_alerts_router():
    router = APIRouter(prefix="/api/alerts", tags=["alerts"])

    @router.get("")
    async def fetch_alerts(
        status: Optional[str] = None,
        pole_id: Optional[int] = None,
        severity: Optional[str] = None,
        limit: int = 200
    ):
        """Returns alerts stored in PostgreSQL with optional status/pole/severity filtering."""
        data = await get_alerts(
            status=status, pole_id=pole_id, severity=severity, limit=limit, stream=stream_selector.active
        )
        return {"alerts": data}

    @router.post("/{alert_id}/assign")
    async def assign_single_alert(alert_id: int, req: AssignAlertRequest):
        """Assigns an incident alert to a field responder."""
        if not req.assigned_to.strip():
            raise HTTPException(status_code=400, detail="Assignee name cannot be blank.")
        result = await assign_alert(alert_id, assigned_to=req.assigned_to.strip(), notes=req.notes)
        if not result:
            raise HTTPException(status_code=404, detail="Alert not found.")
        await ws_manager.broadcast({"type": "ALERT_UPDATED", "alert": result})
        return {"status": "success", "alert": result}

    @router.patch("/{alert_id}/status")
    async def patch_alert_status(alert_id: int, req: UpdateAlertStatusRequest):
        """Updates an alert along UNRESOLVED -> ASSIGNED -> IN_PROGRESS -> RESOLVED."""
        try:
            result = await update_alert_status(
                alert_id,
                status=req.status,
                operator=req.operator,
                notes=req.notes,
            )
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e)) from e
        if not result:
            raise HTTPException(status_code=404, detail="Alert not found.")
        event_type = "ALERT_RESOLVED" if result.get("status") == "RESOLVED" else "ALERT_UPDATED"
        await ws_manager.broadcast({"type": event_type, "alert": result})
        return {"status": "success", "alert": result}

    @router.post("/resolve-multiple")
    async def resolve_batch(req: ResolveMultipleRequest):
        """Marks multiple selected persistent alerts as RESOLVED in PostgreSQL."""
        results = await resolve_multiple_alerts(req.alert_ids, resolved_by=req.resolved_by)
        for item in results:
            await ws_manager.broadcast({"type": "ALERT_RESOLVED", "alert": item})
        return {"status": "success", "resolved_alerts": results, "count": len(results)}

    @router.post("/{alert_id}/resolve")
    async def resolve_single_alert(alert_id: int, req: ResolveRequest):
        """Marks a persistent alert as RESOLVED in PostgreSQL."""
        result = await resolve_alert(alert_id, resolved_by=req.resolved_by)
        if not result:
            raise HTTPException(status_code=404, detail="Alert not found or already resolved.")
        await ws_manager.broadcast({"type": "ALERT_RESOLVED", "alert": result})
        return {"status": "success", "alert": result}

    @router.post("/resolve-all")
    async def resolve_all(req: ResolveRequest, pole_id: Optional[int] = None):
        """Resolves all currently active open alerts."""
        count = await resolve_all_alerts(pole_id=pole_id, resolved_by=req.resolved_by, stream=stream_selector.active)
        await ws_manager.broadcast({
            "type": "ALL_ALERTS_RESOLVED",
            "pole_id": pole_id,
            "count": count,
        })
        return {"status": "success", "resolved_count": count}

    @router.post("/reset")
    async def reset_alerts():
        """Clears all stored alerts from the database."""
        await clear_all_alerts()
        await ws_manager.broadcast({"type": "ALERTS_CLEARED"})
        return {"status": "success", "message": "Alerts table truncated."}

    return router
