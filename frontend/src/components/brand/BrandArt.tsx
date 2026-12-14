import React from 'react';

/** Shield emblem: house and towers above flood waves. */
export const NirikshaShield: React.FC<{ size?: number }> = ({ size = 76 }) => (
  <svg width={size} height={size * 1.08} viewBox="0 0 100 108" role="img" aria-label="NIRIKSHA emblem">
    <defs>
      <linearGradient id="nk-shield" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#2dd4bf" />
        <stop offset="100%" stopColor="#0e7490" />
      </linearGradient>
      <linearGradient id="nk-shield-inner" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#0f3d5e" />
        <stop offset="100%" stopColor="#0b2a47" />
      </linearGradient>
    </defs>
    <path d="M50 4 L92 18 V52 C92 78 72 96 50 104 C28 96 8 78 8 52 V18 Z" fill="url(#nk-shield)" />
    <path d="M50 12 L84 23.5 V52 C84 73 68 88 50 95 C32 88 16 73 16 52 V23.5 Z" fill="url(#nk-shield-inner)" />
    {/* towers */}
    <rect x="54" y="30" width="9" height="34" rx="1" fill="#5eead4" />
    <rect x="65" y="38" width="8" height="26" rx="1" fill="#2dd4bf" />
    <rect x="45" y="40" width="7" height="24" rx="1" fill="#99f6e4" />
    {[34, 40, 46, 52].map((y) => (
      <rect key={y} x="56.5" y={y} width="4" height="2.4" fill="#0f3d5e" />
    ))}
    {/* house */}
    <path d="M24 50 L38 38 L52 50 V64 H24 Z" fill="#e0fbf7" />
    <rect x="34" y="54" width="7" height="10" fill="#0f3d5e" />
    {/* waves */}
    <path d="M18 70 C26 64 34 76 42 70 S58 64 66 70 S78 76 84 70" fill="none" stroke="#5eead4" strokeWidth="4" strokeLinecap="round" />
    <path d="M22 80 C30 74 38 86 46 80 S62 74 70 80 S78 84 80 81" fill="none" stroke="#2dd4bf" strokeWidth="3.2" strokeLinecap="round" />
  </svg>
);
