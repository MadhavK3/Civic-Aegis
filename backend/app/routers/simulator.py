from typing import Optional

from fastapi import APIRouter
from pydantic import BaseModel

VALID_SCENARIOS = {"normal", "flood", "electrocution", "pole_down"}


class SimulatorConfigRequest(BaseModel):
    interval_seconds: Optional[float] = None
    scenario: Optional[str] = None


def create_simulator_router(simulator_mgr):
    router = APIRouter(prefix="/api/simulator", tags=["simulator"])

    @router.get("")
    async def get_simulator_status():
        return simulator_mgr.get_status()

    @router.post("/config")
    async def configure_simulator(config: SimulatorConfigRequest):
        """Tunes the simulator. Starting and stopping it is done through /api/stream."""
        if config.interval_seconds is not None and config.interval_seconds >= 0.25:
            simulator_mgr.interval_seconds = config.interval_seconds
        if config.scenario in VALID_SCENARIOS:
            simulator_mgr.scenario = config.scenario
        return {"status": "success", "message": "Simulator updated", **simulator_mgr.get_status()}

    return router
