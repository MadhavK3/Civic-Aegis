import logging
import asyncpg

logger = logging.getLogger("db.schema")


async def create_tables_and_indexes(conn: asyncpg.Connection):
    """Executes schema DDL, column migrations, and high-performance indexes."""
    await conn.execute("""
        CREATE TABLE IF NOT EXISTS telemetry (
            id BIGSERIAL PRIMARY KEY,
            seq BIGINT,
            timestamp DOUBLE PRECISION,
            pole_id INT DEFAULT 1,
            mesh_node_id BIGINT,
            water_depth DOUBLE PRECISION,
            is_upright BOOLEAN,
            voltage DOUBLE PRECISION,
            current_a DOUBLE PRECISION,
            power DOUBLE PRECISION,
            energy DOUBLE PRECISION,
            frequency DOUBLE PRECISION,
            pf DOUBLE PRECISION,
            accel_x DOUBLE PRECISION,
            accel_y DOUBLE PRECISION,
            accel_z DOUBLE PRECISION,
            gyro_x DOUBLE PRECISION,
            gyro_y DOUBLE PRECISION,
            gyro_z DOUBLE PRECISION,
            pitch DOUBLE PRECISION,
            roll DOUBLE PRECISION,
            tilt_angle DOUBLE PRECISION,
            anomaly_score DOUBLE PRECISION,
            is_ml_anomaly BOOLEAN DEFAULT FALSE,
            sensors_json JSONB,
            status VARCHAR(32) DEFAULT 'NORMAL',
            source VARCHAR(64),
            raw_payload TEXT,
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
    """)

    # The column always held amperes; the old name said milliamps
    await conn.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_name='telemetry' AND column_name='current_ma') THEN
                ALTER TABLE telemetry RENAME COLUMN current_ma TO current_a;
            END IF;
        END $$;
    """)

    telemetry_columns = [
        ("pole_id", "INT DEFAULT 1"),
        ("mesh_node_id", "BIGINT"),
        ("water_depth", "DOUBLE PRECISION"),
        ("is_upright", "BOOLEAN"),
        ("power", "DOUBLE PRECISION"),
        ("energy", "DOUBLE PRECISION"),
        ("frequency", "DOUBLE PRECISION"),
        ("pf", "DOUBLE PRECISION"),
        ("sensors_json", "JSONB"),
        ("accel_x", "DOUBLE PRECISION"),
        ("accel_y", "DOUBLE PRECISION"),
        ("accel_z", "DOUBLE PRECISION"),
        ("gyro_x", "DOUBLE PRECISION"),
        ("gyro_y", "DOUBLE PRECISION"),
        ("gyro_z", "DOUBLE PRECISION"),
        ("pitch", "DOUBLE PRECISION"),
        ("roll", "DOUBLE PRECISION"),
        ("tilt_angle", "DOUBLE PRECISION"),
        ("anomaly_score", "DOUBLE PRECISION"),
        ("is_ml_anomaly", "BOOLEAN DEFAULT FALSE"),
    ]
    for col_name, col_type in telemetry_columns:
        await conn.execute(f"""
            DO $$
            BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_name='telemetry' AND column_name='{col_name}'
                ) THEN
                    ALTER TABLE telemetry ADD COLUMN {col_name} {col_type};
                END IF;
            END $$;
        """)

    await conn.execute("""
        CREATE TABLE IF NOT EXISTS networks (
            number INT PRIMARY KEY,
            name TEXT NOT NULL,
            serial_port TEXT
        );
    """)
    await conn.execute("""
        CREATE TABLE IF NOT EXISTS nodes (
            uid INT PRIMARY KEY,
            number INT NOT NULL,
            name TEXT NOT NULL,
            network INT NOT NULL DEFAULT 1,
            role VARCHAR(16) NOT NULL DEFAULT 'relay',
            lat DOUBLE PRECISION,
            lng DOUBLE PRECISION,
            radius DOUBLE PRECISION NOT NULL DEFAULT 170,
            sensors TEXT NOT NULL DEFAULT '[]',
            hardware_id TEXT,
            legacy_pole_id INT,
            deleted BOOLEAN NOT NULL DEFAULT FALSE
        );
    """)

    await conn.execute("""
        CREATE TABLE IF NOT EXISTS node_addresses (
            lat DOUBLE PRECISION NOT NULL,
            lng DOUBLE PRECISION NOT NULL,
            address TEXT NOT NULL,
            PRIMARY KEY (lat, lng)
        );
    """)
    await conn.execute("ALTER TABLE node_addresses ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'nominatim'")

    # Persistent alerts supporting Alert -> Assign -> Track -> Resolve workflow
    await conn.execute("""
        CREATE TABLE IF NOT EXISTS alerts (
            id BIGSERIAL PRIMARY KEY,
            pole_id INT NOT NULL,
            alert_type VARCHAR(64) NOT NULL,
            severity VARCHAR(32) NOT NULL,
            title TEXT NOT NULL,
            description TEXT,
            trigger_value DOUBLE PRECISION,
            unit VARCHAR(16),
            status VARCHAR(32) DEFAULT 'UNRESOLVED',
            assigned_to VARCHAR(64),
            assigned_at TIMESTAMPTZ,
            notes TEXT,
            triggered_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
            resolved_at TIMESTAMPTZ,
            resolved_by VARCHAR(64)
        );
    """)

    alert_columns = [
        ("assigned_to", "VARCHAR(64)"),
        ("assigned_at", "TIMESTAMPTZ"),
        ("notes", "TEXT"),
        ("updated_at", "TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP"),
        ("source", "VARCHAR(16)"),
    ]
    for col_name, col_type in alert_columns:
        await conn.execute(f"""
            DO $$
            BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_name='alerts' AND column_name='{col_name}'
                ) THEN
                    ALTER TABLE alerts ADD COLUMN {col_name} {col_type};
                END IF;
            END $$;
        """)

    await conn.execute("CREATE INDEX IF NOT EXISTS idx_telemetry_timestamp ON telemetry(timestamp DESC);")
    await conn.execute("CREATE INDEX IF NOT EXISTS idx_telemetry_seq ON telemetry(seq DESC);")
    await conn.execute("CREATE INDEX IF NOT EXISTS idx_telemetry_pole_time ON telemetry(pole_id, timestamp DESC);")
    await conn.execute("CREATE INDEX IF NOT EXISTS idx_alerts_status_time ON alerts(status, triggered_at DESC);")
    await conn.execute("CREATE INDEX IF NOT EXISTS idx_alerts_pole_time ON alerts(pole_id, triggered_at DESC);")

    await _configure_timescaledb_if_available(conn)
    logger.info("Database schema migrations and performance indexes verified.")


async def _configure_timescaledb_if_available(conn: asyncpg.Connection):
    """Detects and activates TimescaleDB hypertable for ultra-high-throughput telemetry."""
    try:
        is_avail = await conn.fetchval("SELECT count(1) FROM pg_available_extensions WHERE name = 'timescaledb'")
        if not is_avail:
            logger.info("TimescaleDB extension not present; running on optimized PostgreSQL.")
            return

        await conn.execute("CREATE EXTENSION IF NOT EXISTS timescaledb CASCADE;")
        is_hyper = await conn.fetchval("""
            SELECT count(1) FROM _timescaledb_catalog.hypertable
            WHERE table_name = 'telemetry'
        """)
        if not is_hyper:
            await conn.execute("""
                SELECT create_hypertable(
                    'telemetry',
                    by_range('created_at'),
                    if_not_exists => TRUE,
                    migrate_data => TRUE
                );
            """)
            logger.info("TimescaleDB hypertable active.")
    except Exception as e:
        logger.warning(f"TimescaleDB initialization skipped: {e}")
