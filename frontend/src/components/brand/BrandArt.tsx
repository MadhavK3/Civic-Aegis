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

/** Compact banner mark beside page titles. */
export const BannerMark: React.FC<{ size?: number }> = ({ size = 72 }) => (
  <svg width={size} height={size * 0.62} viewBox="0 0 116 72" aria-hidden="true">
    <path d="M10 40 L28 24 L46 40 V52 H10 Z" fill="#1d6fd8" />
    <rect x="23" y="41" width="9" height="11" fill="#e8f0fe" />
    <rect x="52" y="16" width="12" height="36" rx="1.5" fill="#0f2c4f" />
    <rect x="67" y="6" width="13" height="46" rx="1.5" fill="#1d6fd8" />
    <rect x="83" y="22" width="11" height="30" rx="1.5" fill="#0f2c4f" />
    {[12, 20, 28, 36].map((y) => (
      <rect key={y} x="70.5" y={y} width="6" height="3" fill="#e8f0fe" />
    ))}
    <path d="M2 58 C14 50 26 66 40 58 S66 50 80 58 S104 66 114 58" fill="none" stroke="#14b8a6" strokeWidth="5" strokeLinecap="round" />
    <path d="M8 68 C20 61 32 74 46 67 S72 61 86 67 S104 72 110 68" fill="none" stroke="#38bdf8" strokeWidth="4" strokeLinecap="round" />
  </svg>
);

/** Decorative heritage skyline with a teal wave for the page banner. */
export const SkylineArt: React.FC = () => (
  <svg className="nk-banner-art" viewBox="0 0 640 220" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
    <defs>
      <linearGradient id="nk-sky" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#eaf1f9" stopOpacity="1" />
        <stop offset="35%" stopColor="#dde9f6" stopOpacity="0.6" />
        <stop offset="100%" stopColor="#cfe2f5" stopOpacity="0.9" />
      </linearGradient>
      <linearGradient id="nk-stone" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#c2d3e6" />
        <stop offset="100%" stopColor="#9fb6cf" />
      </linearGradient>
      <linearGradient id="nk-fade" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#eaf1f9" />
        <stop offset="100%" stopColor="#eaf1f9" stopOpacity="0" />
      </linearGradient>
      <linearGradient id="nk-wave" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#5eead4" stopOpacity="0" />
        <stop offset="60%" stopColor="#2dd4bf" stopOpacity="0.55" />
        <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.85" />
      </linearGradient>
    </defs>
    <rect width="640" height="220" fill="url(#nk-sky)" />
    {/* trees */}
    {[150, 182, 560, 600, 626].map((x, i) => (
      <ellipse key={x} cx={x} cy={168 - (i % 2) * 6} rx="26" ry="20" fill="#a9c3b4" opacity="0.55" />
    ))}
    {/* palace body */}
    <g fill="url(#nk-stone)" opacity="0.92">
      <rect x="230" y="120" width="320" height="64" />
      <rect x="200" y="135" width="34" height="49" />
      <rect x="546" y="135" width="34" height="49" />
      {/* central tower */}
      <rect x="358" y="62" width="64" height="60" />
      <rect x="370" y="36" width="40" height="28" />
      <path d="M370 36 Q390 8 410 36 Z" />
      <rect x="388" y="2" width="4" height="12" />
      {/* side turrets */}
      {[246, 304, 456, 514].map((x) => (
        <g key={x}>
          <rect x={x} y="96" width="22" height="26" />
          <path d={`M${x} 96 Q${x + 11} 78 ${x + 22} 96 Z`} />
          <rect x={x + 10} y="72" width="2" height="8" />
        </g>
      ))}
      <rect x="206" y="118" width="22" height="18" />
      <path d="M206 118 Q217 104 228 118 Z" />
      <rect x="552" y="118" width="22" height="18" />
      <path d="M552 118 Q563 104 574 118 Z" />
    </g>
    {/* arches and windows */}
    <g fill="#7f9cbb" opacity="0.7">
      {Array.from({ length: 12 }, (_, i) => 244 + i * 25).map((x) => (
        <path key={x} d={`M${x} 184 V164 Q${x + 7} 154 ${x + 14} 164 V184 Z`} />
      ))}
      {Array.from({ length: 12 }, (_, i) => 246 + i * 25).map((x) => (
        <rect key={x} x={x} y="132" width="9" height="14" rx="4" />
      ))}
      {[374, 386, 398].map((x) => (
        <rect key={x} x={x} y="78" width="8" height="18" rx="4" />
      ))}
    </g>
    <rect x="0" y="0" width="230" height="220" fill="url(#nk-fade)" />
    <path d="M0 220 V196 C120 176 220 214 360 192 S560 150 640 160 V220 Z" fill="url(#nk-wave)" />
    <path d="M120 220 C240 200 380 222 480 198 S600 176 640 186 V220 Z" fill="#0d9488" opacity="0.35" />
  </svg>
);

/** Small campus illustration for the team card in the sidebar. */
export const CampusArt: React.FC = () => (
  <svg viewBox="0 0 180 72" width="100%" height="64" aria-hidden="true" preserveAspectRatio="xMidYMax meet">
    <defs>
      <linearGradient id="nk-campus" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#c9d9ea" />
        <stop offset="100%" stopColor="#8fa9c4" />
      </linearGradient>
    </defs>
    <g fill="url(#nk-campus)" opacity="0.85">
      <rect x="30" y="38" width="120" height="30" />
      <rect x="76" y="16" width="28" height="24" />
      <path d="M76 16 Q90 0 104 16 Z" />
      {[38, 56, 116, 134].map((x) => (
        <g key={x}>
          <rect x={x} y="28" width="10" height="12" />
          <path d={`M${x} 28 Q${x + 5} 20 ${x + 10} 28 Z`} />
        </g>
      ))}
    </g>
    <g fill="#3d5f85" opacity="0.6">
      {Array.from({ length: 9 }, (_, i) => 36 + i * 13).map((x) => (
        <path key={x} d={`M${x} 68 V58 Q${x + 4} 52 ${x + 8} 58 V68 Z`} />
      ))}
    </g>
    <ellipse cx="14" cy="62" rx="16" ry="10" fill="#4b7a66" opacity="0.5" />
    <ellipse cx="168" cy="62" rx="16" ry="10" fill="#4b7a66" opacity="0.5" />
  </svg>
);
