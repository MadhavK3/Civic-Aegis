import React, { useState, useEffect } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { PortInfo } from '../../types/telemetry';
import { TelemetrySourceCard } from '../settings/TelemetrySourceCard';
import { VoltageFloodThresholdCard } from '../settings/VoltageFloodThresholdCard';
import { OllamaConfigCard } from '../settings/OllamaConfigCard';
import { DatabaseMaintenanceCard } from '../settings/DatabaseMaintenanceCard';

interface SettingsViewProps {
  selectedPort: string;
  ports: PortInfo[];
  onConfigUpdate: (portName: string) => void;
  onScanPorts: () => void;
  onResetData: () => void;
  audioMuted?: boolean;
  onToggleMute?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  selectedPort,
  ports,
  onConfigUpdate,
  onScanPorts,
  onResetData
}) => {
  const [pole1SiteThreshold, setPole1SiteThreshold] = useState<string>('');
  const [pole2SiteThreshold, setPole2SiteThreshold] = useState<string>('');
  const [baudRate, setBaudRate] = useState<string>('115200');
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);

  // Database credential settings state
  const [dbHost, setDbHost] = useState<string>('localhost');
  const [dbPort, setDbPort] = useState<number>(5432);
  const [dbUser, setDbUser] = useState<string>('postgres');
  const [dbPassword, setDbPassword] = useState<string>('postgres');
  const [dbName, setDbName] = useState<string>('iot_dashboard');
  const [dbStatusMsg, setDbStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [isUpdatingDb, setIsUpdatingDb] = useState<boolean>(false);

  // Ollama AI local engine configuration state
  const [ollamaHost, setOllamaHost] = useState<string>('http://127.0.0.1:11434');
  const [ollamaModel, setOllamaModel] = useState<string>('qwen2.5:0.5b');
  const [ollamaStatusMsg, setOllamaStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [isUpdatingOllama, setIsUpdatingOllama] = useState<boolean>(false);

  // Operational mode & MQTT configuration state
  const [activeInputMode, setActiveInputMode] = useState<'serial' | 'mqtt' | 'simulated'>('serial');
  const [streamError, setStreamError] = useState<string | null>(null);
  const [simulatorInterval, setSimulatorInterval] = useState<number>(1.5);
  const [simulatorScenario, setSimulatorScenario] = useState<'normal' | 'flood' | 'electrocution' | 'pole_down'>('normal');
  const [simulatorStatusMsg, setSimulatorStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [isUpdatingSimulator, setIsUpdatingSimulator] = useState<boolean>(false);
  const [mqttHost, setMqttHost] = useState<string>('192.168.1.100');
  const [mqttPort, setMqttPort] = useState<number>(1883);
  const [mqttTopic, setMqttTopic] = useState<string>('sensors/smartpole/#');
  const [mqttUser, setMqttUser] = useState<string>('');
  const [mqttPassword, setMqttPassword] = useState<string>('');
  const [mqttStatusMsg, setMqttStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [isConnectingMqtt, setIsConnectingMqtt] = useState<boolean>(false);

  const handleSaveMqtt = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsConnectingMqtt(true);
    setMqttStatusMsg(null);
    try {
      const res = await fetch('http://127.0.0.1:8000/api/mqtt/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: mqttHost.trim(),
          port: Number(mqttPort),
          topic: mqttTopic.trim(),
          username: mqttUser.trim() || null,
          password: mqttPassword.trim() || null
        })
      });
      const data = await res.json();
      setMqttStatusMsg({ text: data.message || `Connected to MQTT Broker [${mqttHost}:${mqttPort}]`, isError: false });
    } catch (err) {
      setMqttStatusMsg({ text: 'Failed to configure MQTT broker', isError: true });
    } finally {
      setIsConnectingMqtt(false);
      setTimeout(() => setMqttStatusMsg(null), 4000);
    }
  };

  const configureSimulator = async (changes: { interval_seconds?: number; scenario?: string }) => {
    setIsUpdatingSimulator(true);
    setSimulatorStatusMsg(null);
    try {
      const res = await fetch('http://127.0.0.1:8000/api/simulator/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes)
      });
      if (!res.ok) throw new Error('rejected');
      setSimulatorStatusMsg({ text: 'Simulator updated', isError: false });
    } catch {
      setSimulatorStatusMsg({ text: 'Failed to update the simulator', isError: true });
    } finally {
      setIsUpdatingSimulator(false);
      setTimeout(() => setSimulatorStatusMsg(null), 4000);
    }
  };

  const handleChangeSimulatorScenario = (scenario: 'normal' | 'flood' | 'electrocution' | 'pole_down') => {
    setSimulatorScenario(scenario);
    configureSimulator({ scenario });
  };

  const handleChangeSimulatorInterval = (interval: number) => {
    setSimulatorInterval(interval);
    configureSimulator({ interval_seconds: interval });
  };

  // The backend ingests exactly one stream; the button reflects what it confirms
  const handleModeChange = async (mode: 'serial' | 'mqtt' | 'simulated') => {
    setStreamError(null);
    try {
      const res = await fetch('http://127.0.0.1:8000/api/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stream: mode })
      });
      if (!res.ok) throw new Error('rejected');
      setActiveInputMode((await res.json()).stream);
    } catch {
      setStreamError('Could not switch the telemetry stream. Is the backend running?');
    }
  };

  // Fetch initial db configuration, Ollama, and MQTT configuration from backend
  useEffect(() => {
    fetch('http://127.0.0.1:8000/api/telemetry/db-config')
      .then((res) => res.json())
      .then((cfg) => {
        if (cfg.host) setDbHost(cfg.host);
        if (cfg.port) setDbPort(cfg.port);
        if (cfg.user) setDbUser(cfg.user);
        if (cfg.database) setDbName(cfg.database);
      })
      .catch(() => {});

    fetch('http://127.0.0.1:8000/api/mqtt')
      .then((res) => res.json())
      .then((cfg) => {
        if (cfg.host) setMqttHost(cfg.host);
        if (cfg.port) setMqttPort(cfg.port);
        if (cfg.topic) setMqttTopic(cfg.topic);
      })
      .catch(() => {});

    fetch('http://127.0.0.1:8000/api/stream')
      .then((res) => res.json())
      .then((cfg) => {
        if (cfg.stream) setActiveInputMode(cfg.stream);
      })
      .catch(() => {});

    fetch('http://127.0.0.1:8000/api/simulator')
      .then((res) => res.json())
      .then((cfg) => {
        if (cfg.interval_seconds) setSimulatorInterval(cfg.interval_seconds);
        if (cfg.scenario) setSimulatorScenario(cfg.scenario);
      })
      .catch(() => {});

    fetch('http://127.0.0.1:8000/api/ai/config')
      .then((res) => res.json())
      .then((cfg) => {
        if (cfg.host) setOllamaHost(cfg.host);
        if (cfg.model) setOllamaModel(cfg.model);
      })
      .catch(() => {});

    fetch('http://127.0.0.1:8000/api/forecast/thresholds')
      .then((res) => res.json())
      .then((cfg) => {
        const map = cfg?.pole_thresholds_cm || {};
        if (map['1'] != null) setPole1SiteThreshold(String(map['1']));
        if (map['2'] != null) setPole2SiteThreshold(String(map['2']));
      })
      .catch(() => {});
  }, []);

  const handleSaveDbCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdatingDb(true);
    setDbStatusMsg(null);
    try {
      const res = await fetch('http://127.0.0.1:8000/api/telemetry/db-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: dbHost,
          port: Number(dbPort),
          user: dbUser,
          password: dbPassword,
          database: dbName
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || 'Connection failed');
      }
      setDbStatusMsg({ text: 'Database credentials applied & verified!', isError: false });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to connect to database';
      setDbStatusMsg({ text: msg, isError: true });
    } finally {
      setIsUpdatingDb(false);
      setTimeout(() => setDbStatusMsg(null), 5000);
    }
  };

  const handleSaveOllamaConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdatingOllama(true);
    setOllamaStatusMsg(null);
    try {
      const res = await fetch('http://127.0.0.1:8000/api/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: ollamaHost.trim(),
          model: ollamaModel.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || 'Failed to update Ollama configuration');
      }
      setOllamaStatusMsg({ text: `Model "${ollamaModel.trim()}" configured and saved!`, isError: false });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save Ollama configuration';
      setOllamaStatusMsg({ text: msg, isError: true });
    } finally {
      setIsUpdatingOllama(false);
      setTimeout(() => setOllamaStatusMsg(null), 5000);
    }
  };

  const handleSaveThresholds = async () => {
    const parseVal = (raw: string) => {
      const t = raw.trim();
      if (!t) return null;
      const n = Number(t);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    try {
      await Promise.all([
        fetch('http://127.0.0.1:8000/api/forecast/thresholds', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pole_id: 1, warning_threshold_cm: parseVal(pole1SiteThreshold) })
        }),
        fetch('http://127.0.0.1:8000/api/forecast/thresholds', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pole_id: 2, warning_threshold_cm: parseVal(pole2SiteThreshold) })
        })
      ]);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2500);
    } catch {
      // ignore if backend unavailable
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {savedSuccess && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          backgroundColor: '#ecfdf5',
          color: '#059669',
          border: '1px solid #a7f3d0',
          padding: '10px 16px',
          borderRadius: '8px',
          fontSize: '13px',
          fontWeight: '600',
          boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
        }}>
          <CheckCircle2 style={{ width: '16px', height: '16px' }} />
          Threshold parameters successfully preserved and applied!
        </div>
      )}

      {/* Uniform Responsive 1x1 Grid Layout with Balanced Sized Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
        gap: '20px',
        alignItems: 'stretch'
      }}>
        {/* Card 1: Input source */}
        <TelemetrySourceCard
          selectedPort={selectedPort}
          ports={ports}
          activeInputMode={activeInputMode}
          setActiveInputMode={handleModeChange}
          streamError={streamError}
          onConfigUpdate={onConfigUpdate}
          onScanPorts={onScanPorts}
          baudRate={baudRate}
          setBaudRate={setBaudRate}
          mqttHost={mqttHost}
          setMqttHost={setMqttHost}
          mqttPort={mqttPort}
          setMqttPort={setMqttPort}
          mqttTopic={mqttTopic}
          setMqttTopic={setMqttTopic}
          mqttUser={mqttUser}
          setMqttUser={setMqttUser}
          mqttPassword={mqttPassword}
          setMqttPassword={setMqttPassword}
          mqttStatusMsg={mqttStatusMsg}
          isConnectingMqtt={isConnectingMqtt}
          onSaveMqtt={handleSaveMqtt}
          simulatorInterval={simulatorInterval}
          setSimulatorInterval={handleChangeSimulatorInterval}
          simulatorScenario={simulatorScenario}
          onChangeSimulatorScenario={handleChangeSimulatorScenario}
          simulatorStatusMsg={simulatorStatusMsg}
          isUpdatingSimulator={isUpdatingSimulator}
        />

        {/* Card 2: FloodCast site escalation thresholds */}
        <VoltageFloodThresholdCard
          pole1SiteThreshold={pole1SiteThreshold}
          setPole1SiteThreshold={setPole1SiteThreshold}
          pole2SiteThreshold={pole2SiteThreshold}
          setPole2SiteThreshold={setPole2SiteThreshold}
          onApply={handleSaveThresholds}
        />

        {/* Card 3: Ollama configuration */}
        <OllamaConfigCard
          ollamaHost={ollamaHost}
          setOllamaHost={setOllamaHost}
          ollamaModel={ollamaModel}
          setOllamaModel={setOllamaModel}
          ollamaStatusMsg={ollamaStatusMsg}
          isUpdatingOllama={isUpdatingOllama}
          onSaveOllama={handleSaveOllamaConfig}
        />

        {/* Card 5: Database Maintenance */}
        <DatabaseMaintenanceCard
          dbHost={dbHost}
          setDbHost={setDbHost}
          dbPort={dbPort}
          setDbPort={setDbPort}
          dbUser={dbUser}
          setDbUser={setDbUser}
          dbPassword={dbPassword}
          setDbPassword={setDbPassword}
          dbName={dbName}
          setDbName={setDbName}
          dbStatusMsg={dbStatusMsg}
          isUpdatingDb={isUpdatingDb}
          onSaveDb={handleSaveDbCredentials}
          onResetData={onResetData}
        />
      </div>
    </div>
  );
};
