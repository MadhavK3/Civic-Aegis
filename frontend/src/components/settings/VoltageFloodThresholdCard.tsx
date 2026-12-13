import React from 'react';
import { Sliders } from 'lucide-react';
import { nodeTitle, type NodeInfo } from '../../state/nodes';

export interface VoltageFloodThresholdCardProps {
  /** Nodes that have a water-depth sensor */
  nodes: NodeInfo[];
  values: Record<number, string>;
  /** Limit for every node without one of its own */
  allValue: string;
  onAllChange: (value: string) => void;
  onChange: (uid: number, value: string) => void;
  onApply: () => void;
}

export const VoltageFloodThresholdCard: React.FC<VoltageFloodThresholdCardProps> = ({ nodes, values, allValue, onAllChange, onChange, onApply }) => {
  return (
    <section style={{
      backgroundColor: '#ffffff',
      border: '1px solid #e6edf5',
      borderRadius: '14px',
      padding: '20px',
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
      boxShadow: '0 6px 24px rgba(15, 45, 90, 0.06), 0 1px 2px rgba(15, 45, 90, 0.04)'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', borderBottom: '1px solid #f1f5f9', paddingBottom: '10px' }}>
        <div style={{ width: '28px', height: '28px', borderRadius: '8px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb' }}>
          <Sliders style={{ width: '16px', height: '16px' }} />
        </div>
        <div>
          <h3 style={{ fontSize: '15px', fontWeight: '700', color: '#0f172a', margin: 0 }}>
            Flood warning limits
          </h3>
          <span style={{ fontSize: '11px', color: '#64748b' }}>
            Water-depth warning limit for all nodes, or node by node (cm)
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
        <div style={{ fontSize: '11.5px', color: '#475569', backgroundColor: '#f5f8fc', border: '1px solid #e6edf5', borderRadius: '8px', padding: '8px 10px' }}>
          <strong>Alarms:</strong> any node reading above 5 V raises a critical alarm. Water at the limit raises a side warning. A node&apos;s own limit wins over the limit for all nodes; with neither, it is 15 cm. A 0 V reading does not prove water is safe.
        </div>

        <label className="nk-field">
          All nodes warning limit (cm)
          <input
            className="nk-input"
            type="number"
            min="1"
            step="0.5"
            placeholder="15 (default)"
            value={allValue}
            onChange={(e) => onAllChange(e.target.value)}
          />
        </label>

        {nodes.length === 0 && <div className="nk-muted" style={{ fontSize: '12px' }}>No node has a water-depth sensor.</div>}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '260px', overflowY: 'auto' }}>
          {nodes.map((node) => (
            <label key={node.uid} className="nk-field">
              {nodeTitle(node)} warning limit (cm)
              <input
                className="nk-input"
                type="number"
                min="1"
                step="0.5"
                placeholder={allValue ? `${allValue} (all nodes)` : '15 (default)'}
                value={values[node.uid] ?? ''}
                onChange={(e) => onChange(node.uid, e.target.value)}
              />
            </label>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={onApply}
        style={{
          marginTop: 'auto',
          padding: '8px 12px',
          borderRadius: '8px',
          backgroundColor: '#0f2c4f',
          color: '#ffffff',
          border: 'none',
          fontWeight: '600',
          fontSize: '12px',
          cursor: 'pointer',
          transition: 'all 0.15s ease'
        }}
      >
        Save warning limits
      </button>
    </section>
  );
};
