import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportsView } from '../components/views/ReportsView';
import { HistoryView } from '../components/views/HistoryView';
import { HistoryPagination } from '../components/history/HistoryPagination';
import { setLayout } from '../state/nodes';
import { makeAlert, makeLayout, stubFetch } from './helpers';

const row = (seq: number, uid: number, sensors: Record<string, number | boolean>, anomaly: number | null = 0.2) => ({
  schema_version: 1,
  type: 'telemetry',
  node: { id: uid, uid, name: `Node ${uid}`, network: 1, role: 'relay', hardware_id: null },
  sequence: seq,
  recorded_at: new Date(1797176461000 + seq * 1000).toISOString(),
  source: 'serial',
  status: seq === 1 ? 'ALERT' : 'NORMAL',
  sensors: Object.fromEntries(Object.entries(sensors).map(([k, value]) => [k, { value, unit: '', status: 'CONNECTED' }])),
  analysis: { anomaly_score: anomaly, is_anomaly: seq === 2 }
});

const rows = [
  row(1, 1, { voltage: 12, tilted: true, tilt_angle: 30 }),
  row(2, 2, { water_depth: 4.5, tilted: false, power: 3 }),
  row(3, 3, {}, null)
];

const click = (name: string | RegExp) => fireEvent.click(screen.getAllByRole('button', { name })[0]);
const sequences = () => Array.from(document.querySelectorAll('tbody tr td:first-child div:first-child')).map((el) => el.textContent);

describe('telemetry history', () => {
  let fetchMock: ReturnType<typeof stubFetch>;
  beforeEach(() => {
    setLayout(makeLayout());
    fetchMock = stubFetch({ '/api/telemetry/history': { data: rows, total: 45 } });
  });

  const lastUrl = () => String(fetchMock.mock.calls.at(-1)![0]);

  it('sorts, searches and shows the raw packet', async () => {
    render(<HistoryView />);
    await screen.findAllByRole('button', { name: 'View JSON' });
    expect(sequences()).toEqual(['#3', '#2', '#1']);
    fireEvent.click(screen.getByText('Seq / Timestamp'));
    expect(sequences()).toEqual(['#1', '#2', '#3']);
    for (const column of ['Node', 'Tilt switch', 'Tilt angle', 'Voltage', 'Water Depth', 'Power Grid', 'ML Anomaly']) {
      fireEvent.click(screen.getByRole('columnheader', { name: column }));
      fireEvent.click(screen.getByRole('columnheader', { name: column }));
      expect(sequences()).toHaveLength(3);
    }
    const search = screen.getByPlaceholderText(/Search sequence/);
    for (const [query, expected] of [['12.0v', 1], ['4.5cm', 1], ['3.0w', 1], ['fallen', 1], ['anomaly', 1], ['alert', 1], ['#2', 1], ['node 3', 1]] as const) {
      fireEvent.change(search, { target: { value: query } });
      expect(sequences()).toHaveLength(expected);
    }
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('No telemetry records matched "zzz".')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Clear search'));
    click('View JSON');
    expect(screen.getByText(/"schema_version": 1/)).toBeTruthy();
    fireEvent.click(document.querySelector('pre')!);
    fireEvent.click(screen.getByText(/^Packet /).closest('div')!.parentElement!.querySelector('button')!);
    expect(screen.queryByText(/"schema_version": 1/)).toBeNull();
  });

  it('asks the server for filtered pages', async () => {
    render(<HistoryView />);
    await screen.findAllByRole('button', { name: 'View JSON' });
    click(/^Filter$/);
    fireEvent.change(screen.getByDisplayValue('Any'), { target: { value: 'tilted' } });
    await waitFor(() => expect(lastUrl()).toContain('is_upright=false'));
    fireEvent.change(screen.getByDisplayValue('Tilted only'), { target: { value: 'upright' } });
    await waitFor(() => expect(lastUrl()).toContain('is_upright=true'));
    click(/All nodes/);
    fireEvent.click(screen.getAllByText('Relay, network 1', { selector: 'span' })[0]);
    await waitFor(() => expect(lastUrl()).toContain('pole_id='));
    click('Reset All');
    click('Apply Filters');
    await waitFor(() => expect(lastUrl()).not.toContain('pole_id='));
    fireEvent.click(screen.getAllByTitle('Next Page')[0]);
    await waitFor(() => expect(lastUrl()).toContain('offset=20'));
    fireEvent.change(screen.getAllByDisplayValue('20')[0], { target: { value: '50' } });
    await waitFor(() => expect(lastUrl()).toContain('limit=50&offset=0'));
    click(/Refresh/);
    click(/^Filter$/);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('Filter Telemetry')).toBeNull();
  });

  it('shows an empty table when the backend fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<HistoryView />);
    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(await screen.findByText('No telemetry records available.')).toBeTruthy();
  });

  it('jumps between many pages', () => {
    const onPageChange = vi.fn();
    render(<HistoryPagination currentPage={10} totalPages={20} totalCount={400} pageSize={20} onPageChange={onPageChange} />);
    expect(screen.getAllByText('...')).toHaveLength(2);
    for (const title of ['First Page', 'Previous Page', 'Next Page', 'Last Page']) fireEvent.click(screen.getByTitle(title));
    click('11');
    const jump = screen.getByPlaceholderText('Go');
    fireEvent.change(jump, { target: { value: '99' } });
    click('Go');
    fireEvent.change(jump, { target: { value: '15' } });
    click('Go');
    expect(onPageChange.mock.calls.map((c) => c[0])).toEqual([1, 9, 11, 20, 11, 15]);
  });
});

describe('reports', () => {
  it('scopes, exports and prints the report', async () => {
    setLayout(makeLayout());
    const summary = { min: 1, max: 2, avg: 1.5 };
    const fetchMock = stubFetch({
      '/api/telemetry/stats': { sample_count: 7, poles: { '2': { sample_count: 7, voltage: summary, power: summary, water_depth: summary } } }
    });
    const open = vi.fn();
    const print = vi.fn();
    vi.stubGlobal('open', open);
    vi.stubGlobal('print', print);
    render(<ReportsView persistentAlerts={[makeAlert({ id: 1, pole_id: 2 }), makeAlert({ id: 2, pole_id: 3, severity: 'warning', status: 'RESOLVED' })]} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const lastUrl = () => String(fetchMock.mock.calls.at(-1)![0]);
    for (const window of ['1h', '6h', '7d']) {
      if (!screen.queryByText('Report Scope')) click(/Filter Report Scope/);
      fireEvent.change(screen.getByDisplayValue(/Past/), { target: { value: window } });
      await act(async () => {});
      click('Export CSV');
    }
    expect(open).toHaveBeenCalledTimes(3);
    click(/All nodes/);
    fireEvent.click(screen.getAllByText('Relay, network 1', { selector: 'span' })[0]);
    await waitFor(() => expect(lastUrl()).toContain('pole_id='));
    click('Export CSV');
    expect(String(open.mock.calls.at(-1)![0])).toContain('pole_id=');
    click('Reset');
    click('Apply Scope');
    click(/Filter Report Scope/);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('Report Scope')).toBeNull();
    click(/Refresh/);
    click('Print');
    click('Download PDF Report');
    expect(print).toHaveBeenCalledTimes(2);
  });

  it('survives a failed statistics request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ReportsView persistentAlerts={[]} />);
    await waitFor(() => expect(error).toHaveBeenCalled());
  });
});
