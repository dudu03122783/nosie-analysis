/**
 * Classic noise-analysis colormap (jet-like), kept intentionally:
 * deep blue (quiet) -> blue -> cyan -> green -> yellow -> red (loud).
 * Stops are smoothed so the picture has no hard colour bands.
 */
const STOPS: Array<[number, number, number, number]> = [
  // [position, r, g, b]
  [0.0, 2, 8, 36],
  [0.12, 0, 32, 160],
  [0.28, 0, 110, 255],
  [0.42, 0, 200, 255],
  [0.58, 0, 230, 160],
  [0.72, 120, 230, 60],
  [0.85, 255, 220, 0],
  [0.94, 255, 120, 0],
  [1.0, 255, 30, 20],
];

function sample(n: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, n));
  for (let i = 1; i < STOPS.length; i++) {
    if (x <= STOPS[i][0]) {
      const [p0, r0, g0, b0] = STOPS[i - 1];
      const [p1, r1, g1, b1] = STOPS[i];
      const t = (x - p0) / (p1 - p0 || 1);
      return [
        Math.round(r0 + (r1 - r0) * t),
        Math.round(g0 + (g1 - g0) * t),
        Math.round(b0 + (b1 - b0) * t),
      ];
    }
  }
  const last = STOPS[STOPS.length - 1];
  return [last[1], last[2], last[3]];
}

export const getHeatmapColor = (value: number): string => {
  const [r, g, b] = sample(value / 255);
  return `rgb(${r},${g},${b})`;
};

// Pre-calculate palette for performance
export const PALETTE = new Uint8ClampedArray(256 * 4);
for (let i = 0; i < 256; i++) {
  const [r, g, b] = sample(i / 255);
  PALETTE[i * 4 + 0] = r;
  PALETTE[i * 4 + 1] = g;
  PALETTE[i * 4 + 2] = b;
  PALETTE[i * 4 + 3] = 255;
}

export const SPECTRUM_GRADIENT =
  'linear-gradient(to top, rgb(2,8,36) 0%, rgb(0,32,160) 12%, rgb(0,110,255) 28%, rgb(0,200,255) 42%, rgb(0,230,160) 58%, rgb(120,230,60) 72%, rgb(255,220,0) 85%, rgb(255,120,0) 94%, rgb(255,30,20) 100%)';
