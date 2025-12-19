/**
 * Maps a value (0-255) to an RGB color based on a "Jet" like colormap 
 * typical in scientific visualization (Blue=Quiet, Red=Loud).
 */
export const getHeatmapColor = (value: number): string => {
  // Normalize value 0-1
  const n = value / 255;
  
  let r = 0;
  let g = 0;
  let b = 0;

  // Visual approximation of the provided reference image color scale
  // Deep Blue -> Blue -> Cyan -> Green -> Yellow -> Red
  
  if (n < 0.1) {
    // Deep blue background noise
    r = 0; g = 0; b = 40 + (n * 10 * 100); 
  } else if (n < 0.35) {
    // Blue to Cyan
    const t = (n - 0.1) / 0.25;
    r = 0;
    g = Math.floor(255 * t);
    b = 255;
  } else if (n < 0.6) {
    // Cyan to Green
    const t = (n - 0.35) / 0.25;
    r = 0;
    g = 255;
    b = Math.floor(255 * (1 - t));
  } else if (n < 0.85) {
    // Green to Yellow
    const t = (n - 0.6) / 0.25;
    r = Math.floor(255 * t);
    g = 255;
    b = 0;
  } else {
    // Yellow to Red
    const t = (n - 0.85) / 0.15;
    r = 255;
    g = Math.floor(255 * (1 - t));
    b = 0;
  }

  return `rgb(${r},${g},${b})`;
};

// Pre-calculate palette for performance
export const PALETTE = new Uint8ClampedArray(256 * 4);
for (let i = 0; i < 256; i++) {
  const n = i / 255;
  let r = 0, g = 0, b = 0;

  if (i < 20) {
    // Very dark blue for almost silence (better contrast)
    r = 0; g = 0; b = 30 + i * 2;
  } else if (n < 0.35) {
    const t = (n - 0.1) / 0.25;
    r = 0; g = Math.floor(255 * t); b = 255;
  } else if (n < 0.6) {
    const t = (n - 0.35) / 0.25;
    r = 0; g = 255; b = Math.floor(255 * (1 - t));
  } else if (n < 0.85) {
    const t = (n - 0.6) / 0.25;
    r = Math.floor(255 * t); g = 255; b = 0;
  } else {
    const t = (n - 0.85) / 0.15;
    r = 255; g = Math.floor(255 * (1 - t)); b = 0;
  }

  PALETTE[i * 4 + 0] = r;
  PALETTE[i * 4 + 1] = g;
  PALETTE[i * 4 + 2] = b;
  PALETTE[i * 4 + 3] = 255; // Alpha
}