import asyncio
import logging
import math
import random
import time
from typing import Awaitable, Callable, Dict, Any, List

from .normalizer import normalize_mesh_packet
from .stream_source import SIMULATED, stream_selector

logger = logging.getLogger("protocols.simulator")


class SimulatorManager:
    """
    Generates test packets while the simulated stream is selected. Each pole only
    reports the sensors its hardware carries, so the dashboard behaves as it would
    in the field.
    """

    def __init__(self, broadcast_callback: Callable[[Dict[str, Any]], Awaitable[None]]):
        self.broadcast_callback = broadcast_callback
        self.is_running: bool = False
        self.interval_seconds: float = 1.5
        self.scenario: str = "normal"
        self.pole_ids: List[int] = [1, 2, 3]
        self._tick: int = 0

    @property
    def is_enabled(self) -> bool:
        return stream_selector.active == SIMULATED

    def get_status(self) -> Dict[str, Any]:
        return {
            "is_enabled": self.is_enabled,
            "is_running": self.is_running,
            "interval_seconds": self.interval_seconds,
            "scenario": self.scenario,
            "poles": self.pole_ids,
        }

    def stop(self):
        self.is_running = False

    def _build_raw_packet(self, pole_id: int) -> Dict[str, Any]:
        phase = self._tick * 0.25 + pole_id * 1.1
        packet: Dict[str, Any] = {"pole_id": pole_id, "timestamp": time.time()}

        if pole_id == 3:
            # Gateway hub: MPU6050 only, angles are derived by the normalizer
            packet.update(
                accel_x=round(random.uniform(-0.03, 0.03), 3),
                accel_y=round(random.uniform(-0.03, 0.03), 3),
                accel_z=round(9.81 + random.uniform(-0.04, 0.04), 3),
                gyro_x=round(random.uniform(-0.2, 0.2), 2),
                gyro_y=round(random.uniform(-0.2, 0.2), 2),
                gyro_z=round(random.uniform(-0.2, 0.2), 2),
            )
            return packet

        water_depth = 4.5 + 2.5 * math.sin(phase) + random.uniform(-0.3, 0.3)
        voltage = 0.0
        if self.scenario == "flood":
            water_depth = 28.0 + 12.0 * abs(math.sin(phase * 0.4)) + random.uniform(-0.5, 0.5)
        elif self.scenario == "electrocution" and pole_id == 1:
            water_depth = 24.0 + 8.0 * abs(math.sin(phase * 0.4)) + random.uniform(-0.4, 0.4)
            voltage = 230.0 + 6.0 * math.sin(phase) + random.uniform(-1.0, 1.0)

        packet.update(
            water_depth=round(max(0.0, water_depth), 2),
            is_upright=not (self.scenario == "pole_down" and pole_id == 1),
            voltage=round(voltage, 2),
        )

        if pole_id == 2:
            # PZEM-004T: current in amperes, as the real module reports it
            current = 0.42 + 0.05 * math.cos(phase * 0.5) + random.uniform(-0.005, 0.005)
            packet.update(
                current=round(current, 3),
                power=round(voltage * current * 0.96, 2),
                energy=round(12.4 + self._tick * 0.002, 3),
                frequency=round(50.0 + random.uniform(-0.05, 0.05), 2),
                pf=round(0.96 + random.uniform(-0.01, 0.01), 2),
            )
        return packet

    async def run_loop(self):
        self.is_running = True
        logger.info("Simulator loop ready; emits only while the simulated stream is selected.")
        while self.is_running:
            if not self.is_enabled:
                await asyncio.sleep(0.5)
                continue
            self._tick += 1
            for pole_id in self.pole_ids:
                raw = self._build_raw_packet(pole_id)
                await self.broadcast_callback(normalize_mesh_packet(raw, source=SIMULATED, seq=self._tick))
            await asyncio.sleep(max(0.25, self.interval_seconds))
