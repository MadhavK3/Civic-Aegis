import React from 'react';
import { Cpu } from 'lucide-react';

export interface OllamaConfigCardProps {
  ollamaHost: string;
  setOllamaHost: (h: string) => void;
  ollamaModel: string;
  setOllamaModel: (m: string) => void;
  ollamaStatusMsg: { text: string; isError: boolean } | null;
  isUpdatingOllama: boolean;
  onSaveOllama: (e: React.FormEvent) => void;
}

export const OllamaConfigCard: React.FC<OllamaConfigCardProps> = ({
  ollamaHost,
  setOllamaHost,
  ollamaModel,
  setOllamaModel,
  ollamaStatusMsg,
  isUpdatingOllama,
  onSaveOllama
}) => {
  return (
    <section style={{
      backgroundColor: '#ffffff',
      border: '1px solid #e6edf5',
      borderRadius: '14px',
      padding: '20px',
      display: 'flex',
      flexDirection: 'column',
      gap: '16px',
      boxShadow: '0 6px 24px rgba(15, 45, 90, 0.06), 0 1px 2px rgba(15, 45, 90, 0.04)'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
        <div style={{ width: '28px', height: '28px', borderRadius: '8px', backgroundColor: '#faf5ff', border: '1px solid #e9d5ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#7c3aed' }}>
          <Cpu style={{ width: '16px', height: '16px' }} />
        </div>
        <div>
          <h3 style={{ fontSize: '15px', fontWeight: '700', color: '#0f172a', margin: 0 }}>
            Ollama AI Local Engine
          </h3>
          <span style={{ fontSize: '11px', color: '#64748b' }}>
            Offline LLM inference endpoint & model tag
          </span>
        </div>
      </div>

      <form onSubmit={onSaveOllama} style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1 }}>
        <div>
          <label style={{ fontSize: '11px', fontWeight: '600', color: '#475569', display: 'block', marginBottom: '4px' }}>
            Ollama Model Tag (e.g. what you use for ollama pull)
          </label>
          <input
            type="text"
            value={ollamaModel}
            onChange={(e) => setOllamaModel(e.target.value)}
            style={{
              width: '100%',
              padding: '7px 10px',
              borderRadius: '8px',
              fontSize: '12px',
              border: '1px solid #d5dfeb',
              backgroundColor: '#ffffff',
              fontFamily: 'monospace'
            }}
            placeholder="Model name, for example qwen2.5:7b"
            required
          />
          <span style={{ fontSize: '11px', color: '#64748b', display: 'block', marginTop: '3px' }}>
            Directly matches model pulled via <code style={{ backgroundColor: '#f1f5f9', padding: '1px 4px', borderRadius: '3px' }}>ollama pull &lt;model&gt;</code>.
          </span>
        </div>

        <div>
          <label style={{ fontSize: '11px', fontWeight: '600', color: '#475569', display: 'block', marginBottom: '4px' }}>
            Ollama Daemon Endpoint (Host & Port)
          </label>
          <input
            type="text"
            value={ollamaHost}
            onChange={(e) => setOllamaHost(e.target.value)}
            style={{
              width: '100%',
              padding: '7px 10px',
              borderRadius: '8px',
              fontSize: '12px',
              border: '1px solid #d5dfeb',
              backgroundColor: '#ffffff',
              fontFamily: 'monospace'
            }}
            placeholder="Address of the Ollama server"
            required
          />
          <span style={{ fontSize: '11px', color: '#64748b', display: 'block', marginTop: '3px' }}>
            Default local HTTP API port: <code style={{ backgroundColor: '#f1f5f9', padding: '1px 4px', borderRadius: '3px' }}>11434</code>.
          </span>
        </div>

        {ollamaStatusMsg && (
          <div style={{
            fontSize: '11px',
            fontWeight: '600',
            padding: '8px 12px',
            borderRadius: '8px',
            backgroundColor: ollamaStatusMsg.isError ? '#fef2f2' : '#ecfdf5',
            color: ollamaStatusMsg.isError ? '#dc2626' : '#059669',
            border: `1px solid ${ollamaStatusMsg.isError ? '#fca5a5' : '#a7f3d0'}`
          }}>
            {ollamaStatusMsg.text}
          </div>
        )}

        <button
          type="submit"
          disabled={isUpdatingOllama}
          style={{
            marginTop: 'auto',
            padding: '9px 14px',
            borderRadius: '8px',
            backgroundColor: isUpdatingOllama ? '#94a3b8' : '#0f2c4f',
            color: '#ffffff',
            border: 'none',
            fontWeight: '600',
            fontSize: '13px',
            cursor: isUpdatingOllama ? 'not-allowed' : 'pointer',
            transition: 'all 0.15s ease'
          }}
        >
          {isUpdatingOllama ? 'Saving Configuration...' : 'Save Ollama Configuration'}
        </button>
      </form>
    </section>
  );
};
