import React, { useState, useEffect, useMemo, useCallback } from 'react';
import type { PersistentAlert, PoleId } from '../../types/telemetry';
import { API_BASE } from '../../constants/api';
import { useNodes } from '../../state/nodes';
import { networkColour } from '../../constants/mapConfig';
import { AuditChartsSection } from '../reports/AuditChartsSection';
import { ReportsFilterBar } from '../reports/ReportsFilterBar';
import { ReportExecutiveSummary } from '../reports/ReportExecutiveSummary';
import { ReportNodeStatsTable, type PoleStatSummary } from '../reports/ReportNodeStatsTable';

interface ReportsViewProps {
  persistentAlerts: PersistentAlert[];
}

export const ReportsView: React.FC<ReportsViewProps> = ({ persistentAlerts }) => {
  const nodes = useNodes();
  const [timeWindow, setTimeWindow] = useState<'1h' | '6h' | '24h' | '7d'>('24h');
  const [selectedPole, setSelectedPole] = useState<PoleId | 'all'>('all');
  const [statsData, setStatsData] = useState<Record<number, PoleStatSummary>>({});
  const [totalSamples, setTotalSamples] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [generatedAt, setGeneratedAt] = useState<Date>(new Date());
  const [isFilterOpen, setIsFilterOpen] = useState<boolean>(false);

  const fetchStats = useCallback(async () => {
    setIsLoading(true);
    try {
      const now = Date.now() / 1000;
      let duration = 24 * 3600;
      if (timeWindow === '1h') duration = 3600;
      else if (timeWindow === '6h') duration = 6 * 3600;
      else if (timeWindow === '7d') duration = 7 * 24 * 3600;

      const sinceTimestamp = now - duration;
      let url = `${API_BASE}/api/telemetry/stats?since_timestamp=${sinceTimestamp}`;
      if (selectedPole !== 'all') {
        url += `&pole_id=${selectedPole}`;
      }

      const res = await fetch(url);
      const json = await res.json();
      if (json && json.poles) {
        setStatsData(json.poles);
        setTotalSamples(json.sample_count || 0);
        setGeneratedAt(new Date());
      }
    } catch (err) {
      console.error('Failed to load telemetry stats', err);
    } finally {
      setIsLoading(false);
    }
  }, [timeWindow, selectedPole]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- shows the refresh spinner while statistics load
    fetchStats();
  }, [fetchStats]);

  const handleExportCsv = () => {
    const now = Date.now() / 1000;
    let duration = 24 * 3600;
    if (timeWindow === '1h') duration = 3600;
    else if (timeWindow === '6h') duration = 6 * 3600;
    else if (timeWindow === '7d') duration = 7 * 24 * 3600;

    const sinceTimestamp = now - duration;
    let url = `${API_BASE}/api/telemetry/export?since_timestamp=${sinceTimestamp}&limit=2000`;
    if (selectedPole !== 'all') {
      url += `&pole_id=${selectedPole}`;
    }
    window.open(url, '_blank');
  };

  const handlePrint = () => {
    window.print();
  };

  // Incident counts from persistent alerts
  const criticalCount = persistentAlerts.filter((a) => a.severity === 'critical').length;
  const warningCount = persistentAlerts.filter((a) => a.severity === 'warning').length;
  const resolvedCount = persistentAlerts.filter((a) => a.status === 'RESOLVED').length;
  const totalAlerts = persistentAlerts.length;

  const poleAlertsData = useMemo(
    () =>
      nodes.map((node) => {
        const own = persistentAlerts.filter((a) => a.pole_id === node.uid);
        return {
          name: `Node ${node.number}`,
          critical: own.filter((a) => a.severity === 'critical').length,
          warning: own.filter((a) => a.severity === 'warning').length
        };
      }),
    [nodes, persistentAlerts]
  );

  const nodeSampleDistribution = useMemo(
    () =>
      nodes.map((node) => ({
        name: `Node ${node.number}`,
        samples: statsData[node.uid]?.sample_count || 0,
        fill: networkColour(node.network)
      })),
    [nodes, statsData]
  );

  const averageMetricsData = useMemo(
    () =>
      nodes.map((node) => ({
        name: `Node ${node.number}`,
        voltage: statsData[node.uid]?.voltage?.avg ?? null,
        power: statsData[node.uid]?.power?.avg ?? null,
        water: statsData[node.uid]?.water_depth?.avg ?? null
      })),
    [nodes, statsData]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Action Controls Toolbar */}
      <ReportsFilterBar
        timeWindow={timeWindow}
        onTimeWindowChange={setTimeWindow}
        selectedPole={selectedPole}
        onSelectedPoleChange={setSelectedPole}
        isFilterOpen={isFilterOpen}
        onToggleFilterOpen={() => setIsFilterOpen((prev) => !prev)}
        onCloseFilter={() => setIsFilterOpen(false)}
        isLoading={isLoading}
        onRefresh={fetchStats}
        onExportCsv={handleExportCsv}
        onPrint={handlePrint}
      />

      {/* Report Document Sheet (Laboratory Print-Friendly Layout) */}
      <div
        id="printable-report-sheet"
        style={{
          backgroundColor: '#ffffff',
          border: '1px solid #e6edf5',
          borderRadius: '14px',
          padding: '32px 36px',
          boxShadow: '0 6px 24px rgba(15, 45, 90, 0.06), 0 1px 2px rgba(15, 45, 90, 0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: '24px'
        }}
      >
        {/* Document Header & Executive KPI Cards */}
        <ReportExecutiveSummary
          selectedPole={selectedPole}
          timeWindow={timeWindow}
          generatedAt={generatedAt}
          totalSamples={totalSamples}
          criticalCount={criticalCount}
          warningCount={warningCount}
        />

        {/* Statistical Summary per Node */}
        <ReportNodeStatsTable
          statsData={statsData}
          selectedPole={selectedPole}
        />

        {/* Visual Charts Section (Pie & Bar Charts) */}
        <AuditChartsSection
          criticalCount={criticalCount}
          warningCount={warningCount}
          resolvedCount={resolvedCount}
          totalAlerts={totalAlerts}
          poleAlertsData={poleAlertsData}
          nodeSampleDistribution={nodeSampleDistribution}
          averageMetricsData={averageMetricsData}
        />

      </div>
    </div>
  );
};
