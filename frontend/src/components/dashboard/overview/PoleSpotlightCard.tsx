import React from 'react';
import { ArrowRight } from 'lucide-react';
import type { PoleId, TelemetryPacket, WebSocketFloodForecast } from '../../../types/telemetry';
import { nodeTitle, useNodes } from '../../../state/nodes';
import { tiltSwitchText } from '../../../utils/tilt';
import { CONDITION_STYLE, colors } from '../../../theme/tokens';
import type { PoleConditionInfo } from '../../../hooks/useNirikshaStatus';

interface PoleSpotlightCardProps {
  poleId: PoleId;
  info: PoleConditionInfo;
  address?: string;
  packet: TelemetryPacket | null;
  forecast: WebSocketFloodForecast | undefined;
  onViewDetails: () => void;
}

/** A few readings for the selected node. The full picture is behind "View details". */
export const PoleSpotlightCard: React.FC<PoleSpotlightCardProps> = ({ poleId, info, address, packet, forecast, onViewDetails }) => {
  const node = useNodes().find((n) => n.uid === poleId);
  const title = node ? nodeTitle(node) : 'Node';
  const offline = info.condition === 'offline';
  const live = offline ? null : packet;
  const style = CONDITION_STYLE[info.condition];
  const water = offline ? 'No data' : info.depthCm === null ? 'Not Connected' : `${info.depthCm.toFixed(1)} cm`;
  const predicted = forecast?.status === 'MODEL_READY' ? forecast.horizons['15'] : null;

  const rows: Array<[string, string]> = [
    ['Water level', water],
    ['Tilt switch', tiltSwitchText(live)],
    ['Anomaly score', typeof live?.anomaly_score === 'number' ? `${live.anomaly_score.toFixed(2)}${live.is_ml_anomaly ? ', anomaly' : ''}` : 'No data']
  ];
  if (predicted !== null) rows.push(['In 15 min', `${predicted.toFixed(1)} cm`]);

  return (
    <section aria-label={`${title} detail`} style={{ borderTop: `1px solid ${colors.border}`, paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: colors.ink }}>{title}</h3>
        <span title={info.reasons.join(', ') || undefined} style={{ padding: '2px 10px', borderRadius: '9999px', fontSize: '12px', fontWeight: 700, backgroundColor: style.soft, color: style.color }}>
          {style.label}
        </span>
      </div>
      {address && <p style={{ margin: 0, fontSize: '12px', color: colors.textMuted }}>{address}</p>}
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '1fr auto', rowGap: '4px', fontSize: '12.5px' }}>
        {rows.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt style={{ color: colors.textMuted }}>{label}</dt>
            <dd style={{ margin: 0, fontWeight: 700, color: colors.ink }}>{value}</dd>
          </React.Fragment>
        ))}
      </dl>
      <button type="button" className="nk-btn" onClick={onViewDetails} style={{ height: '34px', flexShrink: 0 }}>
        View details <ArrowRight size={15} />
      </button>
    </section>
  );
};
