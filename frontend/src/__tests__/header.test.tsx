import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Header } from '../components/Header';
import { setLayout } from '../state/nodes';
import { makeAlert, makeLayout } from './helpers';

const bell = () => screen.getByRole('button', { name: /^Alerts \(/ });

describe('header', () => {
  beforeEach(() => setLayout(makeLayout()));

  const base = { wsConnected: true, serialConnected: true, mqttConnected: false, selectedPort: 'COM7', packetRate: 1 };

  it('lists the actual open alerts under the bell, newest first', () => {
    const onNavigateAlerts = vi.fn();
    const openAlerts = [
      makeAlert({ id: 1, pole_id: 1, title: 'Older voltage', severity: 'critical', triggered_at: '2026-12-13T10:00:00Z' }),
      makeAlert({ id: 2, pole_id: 2, title: 'Newer water', severity: 'warning', triggered_at: '2026-12-13T11:00:00Z' })
    ];
    render(<Header {...base} openAlerts={openAlerts} onNavigateAlerts={onNavigateAlerts} />);
    fireEvent.click(bell());
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows[0]).toContain('Newer water');
    expect(rows[0]).toContain('Node 2, warning');
    expect(rows[1]).toContain('Older voltage');
    fireEvent.click(screen.getByText('Newer water'));
    expect(screen.queryByText('Newer water')).toBeNull();
    fireEvent.click(bell());
    fireEvent.click(screen.getByRole('button', { name: /View all alerts/ }));
    expect(onNavigateAlerts).toHaveBeenCalledTimes(2);
  });

  it('says when nothing is open and closes on an outside click', () => {
    render(<Header {...base} openAlerts={[]} />);
    fireEvent.click(bell());
    expect(screen.getByText('No open alerts')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('No open alerts')).toBeNull();
  });

  it('reports the link state, runs the actions', async () => {
    const onRefresh = vi.fn();
    const onNavigateSettings = vi.fn();
    const view = render(<Header {...base} wsConnected={false} openAlerts={[]} />);
    expect(screen.getByRole('status').textContent).toBe('Backend Offline');
    view.rerender(<Header {...base} openAlerts={[]} />);
    expect(screen.getByRole('status').textContent).toBe('Awaiting Telemetry');
    view.rerender(
      <Header {...base} openAlerts={[]} telemetryFlowing lastUpdated={1797176461} onRefresh={onRefresh} onNavigateSettings={onNavigateSettings} />
    );
    expect(screen.getByRole('status').textContent).toBe('Live System');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Refresh data' }));
    });
    expect(onRefresh).toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { expanded: false }).at(-1)!);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(onNavigateSettings).toHaveBeenCalled();
  });
});
