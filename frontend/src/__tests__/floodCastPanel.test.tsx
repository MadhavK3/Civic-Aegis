import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, render, screen, cleanup } from '@testing-library/react';
import { FloodCastPanel } from '../components/dashboard/FloodCastPanel';
import type { PoleForecastApiResponse, WebSocketFloodForecast } from '../types/telemetry';

afterEach(() => {
  cleanup();
});

const baseForecast = (overrides: Partial<PoleForecastApiResponse> = {}): PoleForecastApiResponse => ({
  pole_id: 1,
  model_name: 'NIRIKSHA FloodCast',
  model_version: 'floodcast-xgb-v1',
  generated_at: '2026-12-12T10:00:00Z',
  current_depth_cm: 18.0,
  forecast: {
    '5_minutes': 22.4,
    '10_minutes': 26.8,
    '15_minutes': 31.2,
  },
  rise_rate_cm_per_minute: 0.85,
  forecast_status: 'MODEL_READY',
  status_detail: 'Predictions generated from 7 contiguous 5-minute median observations.',
  data_quality: 'GOOD',
  observed_buckets: 7,
  required_buckets: 7,
  out_of_domain_reasons: [],
  unit: 'cm',
  site_warning_threshold_cm: null,
  threshold_breach_horizon_minutes: null,
  escalation_warning: false,
  ...overrides,
});

describe('FloodCastPanel', () => {
  it('renders 5/10/15-minute forecasts and early escalation warning when site threshold is exceeded', () => {
    const fc = baseForecast({
      site_warning_threshold_cm: 25.0,
      threshold_breach_horizon_minutes: 10,
      escalation_warning: true,
    });

    render(
      <FloodCastPanel
        selectedPoleId={1}
        initialForecast={fc}
        initialHistory={[
          { bucket_timestamp: 1700000000, bucket_iso: '2026-12-12T09:55:00Z', depth_cm: 15.0, sample_count: 10 },
          { bucket_timestamp: 1700000300, bucket_iso: '2026-12-12T10:00:00Z', depth_cm: 18.0, sample_count: 10 },
        ]}
      />
    );

    expect(screen.getByText(/FLOODCAST — Predictive Water-Level Monitoring/i)).toBeTruthy();
    expect(screen.getByText('+5 Min Forecast')).toBeTruthy();
    expect(screen.getByText('+10 Min Forecast')).toBeTruthy();
    expect(screen.getByText('+15 Min Forecast')).toBeTruthy();
    expect(screen.getByText('18.0 cm')).toBeTruthy();
    expect(screen.getByText('22.4 cm')).toBeTruthy();
    expect(screen.getByText('26.8 cm')).toBeTruthy();
    expect(screen.getByText('31.2 cm')).toBeTruthy();
    expect(screen.getByText('+0.85 cm/min')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('renders warm-up state without fabricating forecast numbers', () => {
    const fc = baseForecast({
      forecast_status: 'WARMING_UP',
      forecast: { '5_minutes': null, '10_minutes': null, '15_minutes': null },
      rise_rate_cm_per_minute: null,
      observed_buckets: 3,
      required_buckets: 7,
      status_detail: 'Collecting 5-minute median observations (3/7 buckets ready).',
    });

    render(<FloodCastPanel selectedPoleId={1} initialForecast={fc} />);

    expect(screen.getByTestId('floodcast-status-badge').textContent).toBe('WARMING_UP');
    expect(screen.getByText(/Warming Up \(3\/7 contiguous 5-min median buckets\)/i)).toBeTruthy();
  });

  it('renders missing sensor state for poles without water-depth hardware', () => {
    const fc = baseForecast({
      pole_id: 3,
      current_depth_cm: null,
      forecast_status: 'SENSOR_UNAVAILABLE',
      forecast: { '5_minutes': null, '10_minutes': null, '15_minutes': null },
      rise_rate_cm_per_minute: null,
      observed_buckets: 0,
      status_detail: 'Water-depth sensor is NOT_CONNECTED or not fitted on this pole.',
    });

    render(<FloodCastPanel selectedPoleId={3} initialForecast={fc} />);

    expect(screen.getByTestId('floodcast-status-badge').textContent).toBe('SENSOR_UNAVAILABLE');
    expect(screen.getByText(/Water-Depth Sensor Unavailable on Pole 3/i)).toBeTruthy();
  });

  it('renders model-unavailable state gracefully', () => {
    const fc = baseForecast({
      forecast_status: 'MODEL_UNAVAILABLE',
      forecast: { '5_minutes': null, '10_minutes': null, '15_minutes': null },
      rise_rate_cm_per_minute: null,
      status_detail: 'FloodCast model artifact not loaded.',
    });

    render(<FloodCastPanel selectedPoleId={1} initialForecast={fc} />);

    expect(screen.getByTestId('floodcast-status-badge').textContent).toBe('MODEL_UNAVAILABLE');
    expect(screen.getByText('FloodCast Model Unavailable')).toBeTruthy();
  });

  it('updates displayed predictions when live WebSocket forecast arrives', () => {
    const initial = baseForecast();
    const liveWs: WebSocketFloodForecast = {
      status: 'MODEL_READY',
      model_version: 'floodcast-xgb-v1',
      generated_at: '2026-12-12T10:05:00Z',
      current_depth_cm: 24.0,
      rise_rate_cm_per_minute: 1.2,
      observed_buckets: 7,
      required_buckets: 7,
      horizons: { '5': 29.5, '10': 35.1, '15': 40.7 },
    };

    const { rerender } = render(
      <FloodCastPanel selectedPoleId={1} initialForecast={initial} wsForecast={null} />
    );
    expect(screen.getByText('22.4 cm')).toBeTruthy();

    rerender(<FloodCastPanel selectedPoleId={1} initialForecast={initial} wsForecast={liveWs} />);
    expect(screen.getByText('24.0 cm')).toBeTruthy();
    expect(screen.getByText('29.5 cm')).toBeTruthy();
    expect(screen.getByText('35.1 cm')).toBeTruthy();
    expect(screen.getByText('40.7 cm')).toBeTruthy();
  });

  it('warns when the measured depth already exceeds the threshold even if forecasts fall below it', () => {
    const fc = baseForecast({
      site_warning_threshold_cm: 15.0,
      current_depth_cm: 18.0,
      forecast: { '5_minutes': 12.0, '10_minutes': 10.0, '15_minutes': 9.0 },
    });

    render(<FloodCastPanel selectedPoleId={1} initialForecast={fc} />);

    expect(screen.getByRole('alert').textContent).toMatch(/Flood Threshold Reached/);
  });

  it('withdraws live forecasts after a minute without new telemetry', () => {
    vi.useFakeTimers();
    const liveWs: WebSocketFloodForecast = {
      status: 'MODEL_READY',
      model_version: 'floodcast-xgb-v2',
      generated_at: '2026-12-12T10:05:00Z',
      current_depth_cm: 24.0,
      rise_rate_cm_per_minute: 1.2,
      observed_buckets: 7,
      required_buckets: 7,
      horizons: { '5': 29.5, '10': 35.1, '15': 40.7 },
    };

    render(<FloodCastPanel selectedPoleId={1} initialForecast={baseForecast()} wsForecast={liveWs} />);
    expect(screen.getByText('29.5 cm')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(61_000);
    });

    expect(screen.queryByText('29.5 cm')).toBeNull();
    expect(screen.getByTestId('floodcast-status-badge').textContent).toBe('INSUFFICIENT_HISTORY');
    vi.useRealTimers();
  });
});
