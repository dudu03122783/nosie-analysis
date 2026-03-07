/**
 * Simple in-place Cooley-Tukey FFT implementation.
 * Input: real arrays.
 * Returns: spectrum magnitudes.
 */
export class FFTHelper {
  size: number;
  reverseTable: Uint32Array;
  sinTable: Float32Array;
  cosTable: Float32Array;

  constructor(size: number) {
    this.size = size;
    this.reverseTable = new Uint32Array(size);
    this.sinTable = new Float32Array(size);
    this.cosTable = new Float32Array(size);

    let limit = 1;
    let bit = size >> 1;

    while (limit < size) {
      for (let i = 0; i < limit; i++) {
        this.reverseTable[i + limit] = this.reverseTable[i] + bit;
      }
      limit <<= 1;
      bit >>= 1;
    }

    for (let i = 0; i < size; i++) {
      this.sinTable[i] = Math.sin(-Math.PI / i);
      this.cosTable[i] = Math.cos(-Math.PI / i);
    }
  }

  calculate(waveform: Float32Array): Float32Array {
    const size = this.size;
    const real = new Float32Array(size);
    const imag = new Float32Array(size);

    // Apply Hanning Window and bit-reverse copy
    for (let i = 0; i < size; i++) {
      // Hanning window
      const multiplier = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
      const val = waveform[i] * multiplier;
      
      const k = this.reverseTable[i];
      real[k] = val;
      imag[k] = 0;
    }

    let halfSize = 1;
    while (halfSize < size) {
      const phaseStep = halfSize; // index into sin/cos tables
      // In a full implementation we interpolate, but here we can rely on standard math if tables are tricky for variable phases
      // Actually, standard iterative FFT:
      
      const phaseShiftReal = Math.cos(-Math.PI / halfSize);
      const phaseShiftImag = Math.sin(-Math.PI / halfSize);
      
      let currentPhaseReal = 1.0;
      let currentPhaseImag = 0.0;

      for (let fftStep = 0; fftStep < halfSize; fftStep++) {
        for (let i = fftStep; i < size; i += 2 * halfSize) {
          const j = i + halfSize;
          const tr = currentPhaseReal * real[j] - currentPhaseImag * imag[j];
          const ti = currentPhaseReal * imag[j] + currentPhaseImag * real[j];

          real[j] = real[i] - tr;
          imag[j] = imag[i] - ti;
          real[i] += tr;
          imag[i] += ti;
        }
        
        // Rotate phase
        const tmpReal = currentPhaseReal;
        currentPhaseReal = tmpReal * phaseShiftReal - currentPhaseImag * phaseShiftImag;
        currentPhaseImag = tmpReal * phaseShiftImag + currentPhaseImag * phaseShiftReal;
      }
      halfSize <<= 1;
    }

    // Calculate magnitudes
    const magnitudes = new Float32Array(size / 2);
    // Normalize by dividing by (size / 2) to get amplitude in 0-1 range for full scale signals
    const normFactor = 2.0 / size; 
    for (let i = 0; i < size / 2; i++) {
      magnitudes[i] = Math.sqrt(real[i] * real[i] + imag[i] * imag[i]) * normFactor;
    }
    
    return magnitudes;
  }
}