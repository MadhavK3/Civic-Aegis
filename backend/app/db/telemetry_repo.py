import json
import logging
from typing import List, Dict, Any, Optional
from app.db.connection import get_pool
from app.db.buffer import clear_buffer

logger = logging.getLogger("db.telemetry_repo")

_TELEMETRY_COLUMNS = """
    seq, timestamp, pole_id, mesh_node_id,
    water_depth, is_upright, voltage, current_ma, power, energy, frequency, pf,
    accel_x, accel_y, accel_z, gyro_x, gyro_y, gyro_z,
    pitch, roll, tilt_angle,
    anomaly_score, is_ml_anomaly, sensors_json, status, source, created_at
"""


_STREAM_PREFIXES = {"serial": "SERIAL%", "mqtt": "MQTT%", "simulated": "simulated%"}


def _add_stream_filter(stream: Optional[str], conditions: List[str], args: List[Any]):
    """Keeps simulated and hardware rows from appearing in each other's views."""
    if stream in _STREAM_PREFIXES:
        args.append(_STREAM_PREFIXES[stream])
        conditions.append(f"source LIKE ${len(args)}")


def _parse_sensors_json(row_dict: Dict[str, Any]):
    if row_dict.get("sensors_json"):
        try:
            raw = row_dict["sensors_json"]
            row_dict["sensors"] = json.loads(raw) if isinstance(raw, str) else raw
        except Exception:
            pass


async def get_recent_telemetry(
    limit: int = 200,
    pole_id: Optional[int] = None,
    since_timestamp: Optional[float] = None,
    stream: Optional[str] = None
) -> List[Dict[str, Any]]:
    """Fetches latest telemetry rows ordered chronologically for frontend hydration."""
    pool = get_pool()
    if not pool:
        return []

    try:
        async with pool.acquire() as conn:
            query = f"SELECT {_TELEMETRY_COLUMNS} FROM telemetry"
            conditions, args, idx = [], [], 1
            if pole_id is not None:
                conditions.append(f"pole_id = ${idx}")
                args.append(pole_id)
                idx += 1
            if since_timestamp is not None:
                conditions.append(f"timestamp >= ${idx}")
                args.append(since_timestamp)
                idx += 1
            _add_stream_filter(stream, conditions, args)

            if conditions:
                query += " WHERE " + " AND ".join(conditions)

            query += f" ORDER BY id DESC LIMIT ${len(args) + 1}"
            args.append(limit)

            rows = await conn.fetch(query, *args)
            result = []
            for r in reversed(rows):
                item = dict(r)
                if item.get("created_at"):
                    item["created_at"] = item["created_at"].isoformat()
                _parse_sensors_json(item)
                result.append(item)
            return result
    except Exception as e:
        logger.error(f"Error querying recent telemetry: {e}")
        return []


async def get_telemetry_history(
    limit: int = 100,
    offset: int = 0,
    pole_id: Optional[int] = None,
    since_timestamp: Optional[float] = None,
    until_timestamp: Optional[float] = None,
    is_upright: Optional[bool] = None,
    stream: Optional[str] = None
) -> Dict[str, Any]:
    """Fetches paginated telemetry with total count for historical exploration."""
    pool = get_pool()
    if not pool:
        return {"data": [], "total": 0, "limit": limit, "offset": offset}

    try:
        async with pool.acquire() as conn:
            conditions, args, idx = [], [], 1
            if pole_id is not None:
                conditions.append(f"pole_id = ${idx}")
                args.append(pole_id)
                idx += 1
            if since_timestamp is not None:
                conditions.append(f"timestamp >= ${idx}")
                args.append(since_timestamp)
                idx += 1
            if until_timestamp is not None:
                conditions.append(f"timestamp <= ${idx}")
                args.append(until_timestamp)
                idx += 1
            if is_upright is not None:
                conditions.append(f"is_upright = ${idx}")
                args.append(is_upright)
                idx += 1
            _add_stream_filter(stream, conditions, args)
            idx = len(args) + 1

            where = f" WHERE {' AND '.join(conditions)}" if conditions else ""
            total = await conn.fetchval(f"SELECT COUNT(*) FROM telemetry{where}", *args)

            query = f"""
                SELECT {_TELEMETRY_COLUMNS}
                FROM telemetry
                {where}
                ORDER BY timestamp DESC
                LIMIT ${idx} OFFSET ${idx + 1}
            """
            rows = await conn.fetch(query, *(args + [limit, offset]))
            items = []
            for r in rows:
                row_dict = dict(r)
                if row_dict.get("created_at"):
                    row_dict["created_at"] = row_dict["created_at"].isoformat()
                _parse_sensors_json(row_dict)
                items.append(row_dict)

            return {"data": items, "total": total, "limit": limit, "offset": offset}
    except Exception as e:
        logger.error(f"Error querying telemetry history: {e}")
        return {"data": [], "total": 0, "limit": limit, "offset": offset}


async def get_telemetry_stats(
    since_timestamp: Optional[float] = None,
    until_timestamp: Optional[float] = None,
    pole_id: Optional[int] = None,
    stream: Optional[str] = None
) -> Dict[str, Any]:
    """Aggregates min, max, avg statistics for impact and audit analysis."""
    pool = get_pool()
    if not pool:
        return {"poles": {}, "sample_count": 0}

    try:
        async with pool.acquire() as conn:
            conditions, args, idx = [], [], 1
            if pole_id is not None:
                conditions.append(f"pole_id = ${idx}")
                args.append(pole_id)
                idx += 1
            if since_timestamp is not None:
                conditions.append(f"timestamp >= ${idx}")
                args.append(since_timestamp)
                idx += 1
            if until_timestamp is not None:
                conditions.append(f"timestamp <= ${idx}")
                args.append(until_timestamp)
                idx += 1
            _add_stream_filter(stream, conditions, args)

            where = f" WHERE {' AND '.join(conditions)}" if conditions else ""
            query = f"""
                SELECT
                    pole_id, COUNT(*) as sample_count,
                    MIN(water_depth) as min_depth, MAX(water_depth) as max_depth, AVG(water_depth) as avg_depth,
                    MIN(voltage) as min_voltage, MAX(voltage) as max_voltage, AVG(voltage) as avg_voltage,
                    MIN(current_ma) as min_current, MAX(current_ma) as max_current, AVG(current_ma) as avg_current,
                    MIN(power) as min_power, MAX(power) as max_power, AVG(power) as avg_power,
                    MIN(tilt_angle) as min_tilt, MAX(tilt_angle) as max_tilt, AVG(tilt_angle) as avg_tilt,
                    MAX(anomaly_score) as max_anomaly_score,
                    SUM(CASE WHEN is_upright = false THEN 1 ELSE 0 END) as tilt_incident_count,
                    SUM(CASE WHEN is_ml_anomaly = true THEN 1 ELSE 0 END) as ml_anomaly_count
                FROM telemetry
                {where}
                GROUP BY pole_id ORDER BY pole_id ASC
            """
            rows = await conn.fetch(query, *args)
            poles, total_samples = {}, 0
            for r in rows:
                p_id = r["pole_id"]
                s_count = r["sample_count"]
                total_samples += s_count
                poles[p_id] = {
                    "sample_count": s_count,
                    "tilt_incidents": r["tilt_incident_count"],
                    "ml_anomalies": r["ml_anomaly_count"],
                    "max_anomaly_score": r["max_anomaly_score"],
                    "water_depth": {"min": r["min_depth"], "max": r["max_depth"], "avg": round(r["avg_depth"], 2) if r["avg_depth"] is not None else None},
                    "voltage": {"min": r["min_voltage"], "max": r["max_voltage"], "avg": round(r["avg_voltage"], 2) if r["avg_voltage"] is not None else None},
                    "current_ma": {"min": r["min_current"], "max": r["max_current"], "avg": round(r["avg_current"], 2) if r["avg_current"] is not None else None},
                    "power": {"min": r["min_power"], "max": r["max_power"], "avg": round(r["avg_power"], 2) if r["avg_power"] is not None else None},
                    "tilt_angle": {"min": r["min_tilt"], "max": r["max_tilt"], "avg": round(r["avg_tilt"], 2) if r["avg_tilt"] is not None else None},
                }
            return {"poles": poles, "sample_count": total_samples}
    except Exception as e:
        logger.error(f"Error querying telemetry stats: {e}")
        return {"poles": {}, "sample_count": 0}


async def get_telemetry_series(
    since_timestamp: float,
    bucket_seconds: float,
    pole_id: Optional[int] = None,
    stream: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Averages readings into fixed time buckets per pole, so a long range returns a
    bounded number of points covering all of it rather than only its newest rows.
    """
    pool = get_pool()
    if not pool:
        return []

    args: List[Any] = [float(bucket_seconds), float(since_timestamp)]
    conditions = ["timestamp >= $2"]
    if pole_id is not None:
        args.append(pole_id)
        conditions.append(f"pole_id = ${len(args)}")
    _add_stream_filter(stream, conditions, args)

    averaged = ", ".join(
        f"AVG({c}) AS {c}"
        for c in (
            "water_depth", "voltage", "current_ma", "power", "energy", "frequency", "pf",
            "accel_x", "accel_y", "accel_z", "gyro_x", "gyro_y", "gyro_z",
            "pitch", "roll", "tilt_angle", "anomaly_score",
        )
    )
    query = f"""
        SELECT FLOOR(timestamp / $1::float8) * $1::float8 AS timestamp, pole_id, {averaged},
               BOOL_AND(is_upright) AS is_upright, BOOL_OR(is_ml_anomaly) AS is_ml_anomaly
        FROM telemetry
        WHERE {" AND ".join(conditions)}
        GROUP BY 1, pole_id
        ORDER BY 1, pole_id
    """
    try:
        async with pool.acquire() as conn:
            rows = await conn.fetch(query, *args)
        return [
            {k: (round(v, 3) if isinstance(v, float) and k != "timestamp" else v) for k, v in dict(r).items()}
            for r in rows
        ]
    except Exception as e:
        logger.error(f"Error querying telemetry series: {e}")
        return []


async def clear_telemetry():
    """Truncates telemetry table and flushes memory buffers."""
    clear_buffer()
    pool = get_pool()
    if pool:
        try:
            async with pool.acquire() as conn:
                await conn.execute("TRUNCATE TABLE telemetry;")
                logger.info("Telemetry records truncated.")
        except Exception as e:
            logger.error(f"Failed to truncate telemetry: {e}")
