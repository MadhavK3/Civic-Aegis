import { useState, useEffect } from 'react';
import type { PoleId, TimeRangeOption, TelemetryPacket } from './types/telemetry';
import { useWebSocketTelemetry } from './hooks/useWebSocketTelemetry';
import { useHazardDetection } from './hooks/useHazardDetection';
import { useEmergencyAudio } from './hooks/useEmergencyAudio';
import { useAlerts } from './hooks/useAlerts';
import { Sidebar, type ActiveView } from './components/Sidebar';
import { Header } from './components/Header';
import { CustomizableDashboard } from './components/dashboard/CustomizableDashboard';
import { DashboardOverview } from './components/dashboard/overview/DashboardOverview';
import { VoltageEmergencyModal } from './components/modals/VoltageEmergencyModal';
import { SettingsView } from './components/views/SettingsView';
import { FleetNodesView } from './components/views/FleetNodesView';
import { AlertsHistoryView } from './components/views/AlertsHistoryView';
import { CompareDashboardView } from './components/views/CompareDashboardView';
import { LiveMapView } from './components/views/LiveMapView';
import { ReportsView } from './components/views/ReportsView';
import { HistoryView } from './components/views/HistoryView';
import { AiAssistantView } from './components/views/AiAssistantView';
import { AiAssistantDrawer } from './components/AiAssistantDrawer';

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState<boolean>(false);
  const [activePoleTab, setActivePoleTab] = useState<PoleId>(1);
  const [timeRange, setTimeRange] = useState<TimeRangeOption>('realtime');
  const [historicalData, setHistoricalData] = useState<TelemetryPacket[]>([]);
  const [, setIsLoadingHistory] = useState<boolean>(false);

  // High Voltage Emergency Modal & Sound Alert State
  const [voltageAlertDismissed, setVoltageAlertDismissed] = useState<boolean>(false);
  const [audioMuted, setAudioMuted] = useState<boolean>(false);

  const {
    alerts: persistentAlerts,
    unresolvedAlerts,
    unresolvedCount,
    isLoading: isLoadingAlerts,
    fetchAlerts: refreshAlerts,
    assignAlert,
    updateAlertStatus,
    resolveAlert,
    resolveSelectedAlerts,
    resolveAllAlerts,
    handleWsAlertEvent
  } = useAlerts();

  // Real-time WebSocket hook with alert event dispatch
  const {
    telemetryHistory,
    latestPole1,
    latestPole2,
    latestPole3,
    latestAny,
    latestForecastByPole,
    ports,
    selectedPort,
    serialConnected,
    mqttConnected,
    wsConnected,
    packetRate,
    scanPorts,
    handleConfigUpdate,
    handleResetData
  } = useWebSocketTelemetry(handleWsAlertEvent);

  const {
    poleStateMap,
    downPoles,
    offlinePoles,
    voltageHazardPoles,
    gridOvervoltagePoles,
    isVoltageEmergency,
    mlAnomalyPoles
  } = useHazardDetection(latestPole1, latestPole2, latestPole3);

  const isEffectiveVoltageEmergency = isVoltageEmergency;

  // Synthesized emergency audio hook
  const { startAlarm, stopAlarm } = useEmergencyAudio(audioMuted);

  const isEmergencySoundActive = isEffectiveVoltageEmergency && !voltageAlertDismissed;

  useEffect(() => {
    if (isEmergencySoundActive && !audioMuted) {
      startAlarm();
    } else {
      stopAlarm();
    }
    return () => {
      stopAlarm();
    };
  }, [isEmergencySoundActive, audioMuted, startAlarm, stopAlarm]);

  // Global Keyboard Shortcuts: Escape to dismiss alerts
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Ignore key events when typing inside inputs, textareas, selects, or editable fields
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      // 'Escape' -> Dismiss active emergency dialogue
      if (event.key === 'Escape') {
        setVoltageAlertDismissed(true);
        stopAlarm();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [stopAlarm]);

  useEffect(() => {
    if (!isEffectiveVoltageEmergency) {
      setVoltageAlertDismissed(false);
    }
  }, [isEffectiveVoltageEmergency]);

  // Fetch data for a selected historical time range (1h, 6h, 24h)
  const handleTimeRangeChange = async (range: TimeRangeOption) => {
    setTimeRange(range);
    if (range === 'realtime') {
      setHistoricalData([]);
      return;
    }

    setIsLoadingHistory(true);
    try {
      const now = Date.now() / 1000;
      let durationSeconds = 3600; // default 1 hour
      if (range === '6h') durationSeconds = 6 * 3600;
      else if (range === '24h') durationSeconds = 24 * 3600;

      const sinceTimestamp = now - durationSeconds;
      const res = await fetch(`http://127.0.0.1:8000/api/telemetry/recent?limit=2000&since_timestamp=${sinceTimestamp}`);
      const json = await res.json();
      if (json.data && Array.isArray(json.data)) {
        setHistoricalData(json.data);
      }
    } catch (err) {
      console.error('Failed to load time range data', err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const selectedLatest = activePoleTab === 1 ? latestPole1
    : activePoleTab === 2 ? latestPole2
    : latestPole3 ?? latestAny;

  const selectedState = poleStateMap[activePoleTab];



  const onFullReset = async () => {
    await handleResetData();
    setHistoricalData([]);
  };

  const handleSelectPoleFromOtherViews = (poleId: PoleId) => {
    setActivePoleTab(poleId);
    setActiveView('dashboard');
  };

  return (
    <div className="nk-app">
      {/* Sidebar Navigation */}
      <Sidebar
        activeView={activeView}
        setActiveView={setActiveView}
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
        downPoles={downPoles}
        offlinePoles={offlinePoles}
        wsConnected={wsConnected}
        selectedPort={selectedPort}
        packetRate={packetRate}
        unresolvedAlertsCount={unresolvedCount}
      />

      {/* Main Content Area */}
      <main className="nk-main">
        <div className="nk-content">

          {/* Header Bar */}
          <Header
            activeView={activeView}
            downPoles={downPoles}
            offlinePoles={offlinePoles}
            liveHazardsCount={
              (isEffectiveVoltageEmergency ? 1 : 0) +
              gridOvervoltagePoles.length +
              downPoles.length +
              mlAnomalyPoles.length +
              offlinePoles.length
            }
            isVoltageEmergency={isEffectiveVoltageEmergency}
            mlAnomalyPoles={mlAnomalyPoles}
            wsConnected={wsConnected}
            serialConnected={serialConnected}
            mqttConnected={mqttConnected}
            selectedPort={selectedPort}
            packetRate={packetRate}
            unresolvedAlertsCount={unresolvedCount}
            onNavigateAlerts={() => setActiveView('alerts')}
            onOpenAi={() => setAiDrawerOpen(true)}
            lastUpdated={latestAny?.timestamp ?? null}
            telemetryFlowing={([1, 2, 3] as PoleId[]).some((id) => !poleStateMap[id].isOffline)}
            onRefresh={() => {
              refreshAlerts();
              scanPorts();
            }}
            onNavigateSettings={() => setActiveView('settings')}
          />

          {/* VIEW: Dashboard (Main Telemetry View) */}
          {activeView === 'dashboard' && (
            <DashboardOverview
              latestByPole={{ 1: latestPole1, 2: latestPole2, 3: latestPole3 }}
              poleStateMap={poleStateMap}
              forecastByPole={latestForecastByPole}
              telemetryHistory={telemetryHistory}
              alerts={persistentAlerts}
              unresolvedCount={unresolvedCount}
              selectedPoleId={activePoleTab}
              onSelectPole={setActivePoleTab}
              wsConnected={wsConnected}
              serialConnected={serialConnected}
              mqttConnected={mqttConnected}
              onViewAlerts={() => setActiveView('alerts')}
              onViewMap={() => setActiveView('map')}
            />
          )}

          {activeView === 'dashboard' && (
            <div style={{ marginTop: '20px' }}>
            <CustomizableDashboard
              activePoleTab={activePoleTab}
              setActivePoleTab={setActivePoleTab}
              latestPole1={latestPole1}
              latestPole2={latestPole2}
              latestPole3={latestPole3}
              latestAny={latestAny}
              telemetryHistory={telemetryHistory}
              historicalData={historicalData}
              timeRange={timeRange}
              onTimeRangeChange={handleTimeRangeChange}
              poleStateMap={poleStateMap}
              selectedLatest={selectedLatest}
              selectedState={selectedState}
              latestForecastByPole={latestForecastByPole}
              onNavigateToMap={() => setActiveView('map')}
              persistentAlerts={persistentAlerts}
            />
            </div>
          )}

          {/* VIEW: Dual-Node Comparison Dashboard */}
          {activeView === 'compare' && (
            <CompareDashboardView
              latestPole1={latestPole1}
              latestPole2={latestPole2}
              latestPole3={latestPole3}
              telemetryHistory={telemetryHistory}
              historicalData={historicalData}
              timeRange={timeRange}
              onTimeRangeChange={handleTimeRangeChange}
              poleStateMap={poleStateMap}
            />
          )}

          {/* VIEW: Fleet Nodes */}
          {activeView === 'fleet' && (
            <FleetNodesView
              poleStateMap={poleStateMap}
              latestPole1={latestPole1}
              latestPole2={latestPole2}
              latestPole3={latestPole3}
              onSelectPole={handleSelectPoleFromOtherViews}
            />
          )}

          {/* VIEW: Live Map (Spatial Vector Topology) */}
          {activeView === 'map' && (
            <LiveMapView
              key={`map-view-${activePoleTab}`}
              poleStateMap={poleStateMap}
              latestPole1={latestPole1}
              latestPole2={latestPole2}
              latestPole3={latestPole3}
              onSelectPole={handleSelectPoleFromOtherViews}
              initialSelectedPoleId={activePoleTab}
            />
          )}

          {/* VIEW: Historical Telemetry Log Explorer */}
          {activeView === 'history' && (
            <HistoryView />
          )}

          {/* VIEW: Reports & Audit Generator */}
          {activeView === 'reports' && (
            <ReportsView
              persistentAlerts={persistentAlerts}
            />
          )}

          {/* VIEW: AI Assistant & Safety Diagnostics */}
          {activeView === 'ai' && (
            <AiAssistantView
              latestPole1={latestPole1}
              latestPole2={latestPole2}
              latestPole3={latestPole3}
              persistentAlerts={persistentAlerts}
            />
          )}

          {/* VIEW: Alerts & Event Log */}
          {activeView === 'alerts' && (
            <AlertsHistoryView
              downPoles={downPoles}
              offlinePoles={offlinePoles}
              poleStateMap={poleStateMap}
              voltageHazardPoles={voltageHazardPoles}
              mlAnomalyPoles={mlAnomalyPoles}
              isVoltageEmergency={isEffectiveVoltageEmergency}
              audioMuted={audioMuted}
              onToggleMute={() => setAudioMuted(!audioMuted)}
              onSelectPole={handleSelectPoleFromOtherViews}
              persistentAlerts={persistentAlerts}
              unresolvedAlerts={unresolvedAlerts}
              onAssignAlert={assignAlert}
              onUpdateAlertStatus={updateAlertStatus}
              onResolveAlert={resolveAlert}
              onResolveSelected={resolveSelectedAlerts}
              onResolveAll={resolveAllAlerts}
              onRefreshAlerts={refreshAlerts}
              isLoadingAlerts={isLoadingAlerts}
            />
          )}

          {/* VIEW: Settings & Calibration */}
          {activeView === 'settings' && (
            <SettingsView
              selectedPort={selectedPort}
              ports={ports}
              onConfigUpdate={handleConfigUpdate}
              onScanPorts={scanPorts}
              onResetData={onFullReset}
              audioMuted={audioMuted}
              onToggleMute={() => setAudioMuted(!audioMuted)}
            />
          )}

        </div>
      </main>

      {/* Critical Voltage Emergency Modal & Siren Tone Dialog */}
      <VoltageEmergencyModal
        isVoltageEmergency={isEffectiveVoltageEmergency}
        voltageAlertDismissed={voltageAlertDismissed}
        onDismiss={() => {
          setVoltageAlertDismissed(true);
          stopAlarm();
        }}
        audioMuted={audioMuted}
        onToggleMute={() => setAudioMuted(!audioMuted)}
        latestPole1={latestPole1}
        latestPole2={latestPole2}
        latestPole3={latestPole3}
        onNavigateToLocation={(poleId) => {
          setActivePoleTab(poleId as PoleId);
          setActiveView('map');
          setVoltageAlertDismissed(true);
          stopAlarm();
        }}
      />

      {/* Global Right Corner AI Assistant Drawer */}
      <AiAssistantDrawer
        isOpen={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
        latestPole1={latestPole1}
        latestPole2={latestPole2}
        latestPole3={latestPole3}
        persistentAlerts={persistentAlerts}
        poleStateMap={poleStateMap}
        onNavigatePole={handleSelectPoleFromOtherViews}
        onOpenFullView={() => setActiveView('ai')}
      />
    </div>
  );
}
