import React from 'react';

/**
 * Schematic street map drawn in a 1000 x 650 coordinate space: land, parks, blocks,
 * roads and a river. Purely illustrative - pole positions come from mapConfig.
 */
const ROADS_H = [70, 235, 405, 585];
const ROADS_V = [120, 330, 560, 800, 940];

const blocks: Array<[number, number, number, number]> = [];
for (let r = 0; r < ROADS_H.length - 1; r++) {
  for (let c = 0; c < ROADS_V.length - 1; c++) {
    const x0 = ROADS_V[c] + 14;
    const x1 = ROADS_V[c + 1] - 14;
    const y0 = ROADS_H[r] + 14;
    const y1 = ROADS_H[r + 1] - 14;
    const cols = 2 + ((r + c) % 2);
    const rows = 2;
    const w = (x1 - x0 - (cols - 1) * 10) / cols;
    const h = (y1 - y0 - (rows - 1) * 10) / rows;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        if ((r * 7 + c * 3 + i * 5 + j) % 6 === 0) continue; // leave a few lots open
        blocks.push([x0 + i * (w + 10), y0 + j * (h + 10), w, h]);
      }
    }
  }
}

const RIVER = 'M -40 355 C 90 320 170 300 280 335 S 450 395 560 330 S 720 230 830 262 S 960 300 1040 250';

export const CityBackdrop: React.FC = () => (
  <g aria-hidden="true">
    <rect x="-200" y="-200" width="1400" height="1050" fill="#eef1f5" />
    {blocks.map(([x, y, w, h], idx) => (
      <rect key={idx} x={x} y={y} width={Math.max(w, 4)} height={Math.max(h, 4)} rx="5" fill="#e1e6ed" />
    ))}
    {/* parks */}
    <rect x="345" y="420" width="200" height="150" rx="14" fill="#d7ecd8" />
    <rect x="135" y="90" width="180" height="130" rx="14" fill="#dceedd" />
    <rect x="815" y="425" width="115" height="145" rx="14" fill="#d7ecd8" />
    <circle cx="690" cy="150" r="44" fill="#dceedd" />
    {/* roads: casing then surface */}
    <g stroke="#d3dbe5" strokeWidth="17" strokeLinecap="round" fill="none">
      {ROADS_H.map((y) => <line key={`hc${y}`} x1="-200" y1={y} x2="1200" y2={y} />)}
      {ROADS_V.map((x) => <line key={`vc${x}`} x1={x} y1="-200" x2={x} y2="850" />)}
      <path d="M -50 640 L 330 235 L 640 -60" />
      <path d="M 560 405 L 1050 700" />
    </g>
    <g stroke="#ffffff" strokeWidth="12" strokeLinecap="round" fill="none">
      {ROADS_H.map((y) => <line key={`h${y}`} x1="-200" y1={y} x2="1200" y2={y} />)}
      {ROADS_V.map((x) => <line key={`v${x}`} x1={x} y1="-200" x2={x} y2="850" />)}
      <path d="M -50 640 L 330 235 L 640 -60" />
      <path d="M 560 405 L 1050 700" />
    </g>
    {/* river */}
    <path d={RIVER} fill="none" stroke="#9ccbee" strokeWidth="46" strokeLinecap="round" />
    <path d={RIVER} fill="none" stroke="#b6dbf5" strokeWidth="34" strokeLinecap="round" />
    <path d="M 560 330 C 600 400 640 470 700 520 S 780 600 820 700" fill="none" stroke="#b6dbf5" strokeWidth="16" strokeLinecap="round" />
  </g>
);
