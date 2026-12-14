/**
 * NIRIKSHA design tokens. Every redesigned surface pulls colours, radii and shadows
 * from here so the pages stay visually consistent.
 */
export const colors = {
  navy900: '#0a1f3a',
  navy800: '#0d2a4a',
  navy700: '#123760',
  navy600: '#18487a',
  primary: '#2563eb',
  primaryHover: '#1d4ed8',
  blue: '#2563eb',
  blueSoft: '#e8f0fe',
  cyan: '#38bdf8',
  teal: '#14b8a6',
  ink: '#0f172a',
  text: '#1e293b',
  textMuted: '#475569',
  textFaint: '#8a99ad',
  border: '#e2e8f0',
  borderStrong: '#cbd5e1',
  surface: '#ffffff',
  surfaceAlt: '#f8fafc',
  page: '#f8fafc',
  normal: '#16a34a',
  normalSoft: '#e7f7ec',
  warning: '#f59e0b',
  warningSoft: '#fff5e0',
  critical: '#e11d48',
  criticalSoft: '#ffe8ec',
  offline: '#94a3b8',
  offlineSoft: '#eef2f6'
} as const;

export const radius = {
  card: '8px',
  control: '6px',
  pill: '9999px'
} as const;

export const shadow = {
  card: 'none',
  raised: '0 8px 24px rgba(15, 23, 42, 0.12)'
} as const;

/** Titles, pole numbers and readings: the lettering of road and utility signs. */
export const displayFont = "'Barlow Semi Condensed', 'Inter', system-ui, sans-serif";

export type PoleCondition = 'normal' | 'warning' | 'critical' | 'offline';

export const CONDITION_STYLE: Record<PoleCondition, { label: string; color: string; soft: string }> = {
  normal: { label: 'Normal', color: colors.normal, soft: colors.normalSoft },
  warning: { label: 'Warning', color: colors.warning, soft: colors.warningSoft },
  critical: { label: 'Critical', color: colors.critical, soft: colors.criticalSoft },
  offline: { label: 'Offline', color: colors.offline, soft: colors.offlineSoft }
};
