from .ports import create_ports_router
from .mqtt import create_mqtt_router
from .simulator import create_simulator_router
from .stream import create_stream_router
from .telemetry import create_telemetry_router
from .websockets import create_ws_router
from .alerts import create_alerts_router
from .ai_assistant import create_ai_assistant_router
from .forecast import create_forecast_router

__all__ = [
    "create_ports_router",
    "create_mqtt_router",
    "create_simulator_router",
    "create_stream_router",
    "create_telemetry_router",
    "create_ws_router",
    "create_alerts_router",
    "create_ai_assistant_router",
    "create_forecast_router",
]
