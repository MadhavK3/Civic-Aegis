import React, { useState, useEffect } from 'react';
import { API_BASE } from '../../constants/api';
import { useNodes } from '../../state/nodes';
import { CheckCircle2, Network } from 'lucide-react';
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
  onOpenSiteSetup: () => void;
  audioMuted?: boolean;
  onToggleMute?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  selectedPort,
  ports,
  onConfigUpdate,
  onScanPorts,
  onResetData,
  onOpenSiteSetup
}) => {
  const depthNodes = useNodes().filter((n) => n.sensors.includes('water_depth'));
  const [siteThresholds, setSiteThresholds] = useState<Record<number, string>>({});
  const [allThreshold, setAllThreshold] = useState<string>('');
  const [baudRate, setBaudRate] = useState<string>('115200');
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);

  // Database credential settings state
  const [dbHost, setDbHost] = useState<string>('');
  const [dbPort, setDbPort] = useState<number>(5432);
  const [dbUser, setDbUser] = useState<string>('');
  const [dbPassword, setDbPassword] = useState<string>('');
  const [dbName, setDbName] = useState<string>('');
  const [dbStatusMsg, setDbStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [isUpdatingDb, setIsUpdatingDb] = useState<boolean>(false);

  // Ollama AI local engine configuration state
  const [ollamaHost, setOllamaHost] = useState<string>('');
  const [ollamaModel, setOllamaModel] = useState<string>('');
  const [ollamaStatusMsg, setOllamaStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [isUpdatingOllama, setIsUpdatingOllama] = useState<boolean>(false);

  // Operational mode & MQTT configuration state
  const [activeInputMode, setActiveInputMode] = useState<'serial' | 'mqtt'>('serial');
  const [streamError, setStreamError] = useState<string | null>(null);
  const [mqttHost, setMqttHost] = useState<string>('');
  const [mqttPort, setMqttPort] = useState<number>(1883);
  const [mqttTopic, setMqttTopic] = useState<string>('');
  const [mqttUser, setMqttUser] = useState<string>('');
  const [mqttPassword, setMqttPassword] = useState<string>('');
  const [mqttStatusMsg, setMqttStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [isConnectingMqtt, setIsConnectingMqtt] = useState<boolean>(false);

  const handleSaveMqtt = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsConnectingMqtt(true);
    setMqttStatusMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/mqtt/config`, {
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
    } catch {
      setMqttStatusMsg({ text: 'Failed to configure MQTT broker', isError: true });
    } finally {
      setIsConnectingMqtt(false);
      setTimeout(() => setMqttStatusMsg(null), 4000);
    }
  };

  const handleModeChange = async (mode: 'serial' | 'mqtt') => {
    setStreamError(null);
    try {
      const res = await fetch(`${API_BASE}/api/stream`, {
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
    fetch(`${API_BASE}/api/telemetry/db-config`)
      .then((res) => res.json())
      .then((cfg) => {
        if (cfg.host) setDbHost(cfg.host);
        if (cfg.port) setDbPort(cfg.port);
        if (cfg.user) setDbUser(cfg.user);
        if (cfg.database) setDbName(cfg.database);
      })
      .catch(() => {});

    fetch(`${API_BASE}/api/mqtt`)
      .then((res) => res.json())
      .then((cfg) => {
        if (cfg.host) setMqttHost(cfg.host);
        if (cfg.port) setMqttPort(cfg.port);
        if (cfg.topic) setMqttTopic(cfg.topic);
      })
      .catch(() => {});

    fetch(`${API_BASE}/api/stream`)
      .then((res) => res.json())
      .then((cfg) => {
        if (cfg.stream) setActiveInputMode(cfg.stream);
      })
      .catch(() => {});

    fetch(`${API_BASE}/api/ai/config`)
      .then((res) => res.json())
      .then((cfg) => {
        if (cfg.host) setOllamaHost(cfg.host);
        if (cfg.model) setOllamaModel(cfg.model);
      })
      .catch(() => {});

    fetch(`${API_BASE}/api/forecast/thresholds`)
      .then((res) => res.json())
      .then((cfg) => {
        const map = cfg?.pole_thresholds_cm || {};
        if (cfg?.default_threshold_cm != null) setAllThreshold(String(cfg.default_threshold_cm));
        setSiteThresholds(Object.fromEntries(Object.entries(map).filter(([, v]) => v != null).map(([k, v]) => [Number(k), String(v)])));
      })
      .catch(() => {});
  }, []);

  const handleSaveDbCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdatingDb(true);
    setDbStatusMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/telemetry/db-config`, {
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
      const res = await fetch(`${API_BASE}/api/ai/config`, {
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
      const limits = [
        { pole_id: null, warning_threshold_cm: parseVal(allThreshold) },
        ...depthNodes.map((node) => ({ pole_id: node.uid, warning_threshold_cm: parseVal(siteThresholds[node.uid] ?? '') }))
      ];
      // One at a time: the backend rewrites the whole file on each save
      for (const limit of limits) {
        await fetch(`${API_BASE}/api/forecast/thresholds`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(limit)
        });
      }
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

      <div className="nk-card nk-toolbar">
        <div>
          <h3 style={{ fontSize: '15px', fontWeight: 700, margin: 0 }}>Site setup</h3>
          <span className="nk-muted" style={{ fontSize: '12px' }}>Networks, node placement and fitted sensors</span>
        </div>
        <button type="button" className="nk-btn-secondary" onClick={onOpenSiteSetup}>
          <Network size={14} /> Open site setup
        </button>
      </div>

      <div className="nk-grid-2">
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
        />

        {/* Card 2: FloodCast site escalation thresholds */}
        <VoltageFloodThresholdCard
          nodes={depthNodes}
          values={siteThresholds}
          allValue={allThreshold}
          onAllChange={setAllThreshold}
          onChange={(uid, value) => setSiteThresholds((prev) => ({ ...prev, [uid]: value }))}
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
