export interface SpectrogramSettings {
  minFrequency: number;
  maxFrequency: number;
  fftSize: number; // Power of 2, e.g., 1024, 2048, 4096
  smoothingTimeConstant: number;
  sensitivity: number; // Gain multiplier
  speed: number; // Scroll speed
  displayMode: 'db' | 'dbfs'; // dB (SPL-like, positive) or dBFS (negative)
}

export interface AnalysisResult {
  text: string;
  timestamp: string;
}