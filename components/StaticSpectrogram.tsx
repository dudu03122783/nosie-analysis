import React, { useEffect, useRef, useState, useMemo } from 'react';
import { SpectrogramSettings } from '../types';
import { PALETTE } from '../utils/colorMap';
import { FFTHelper } from '../utils/fft';
import { ReferenceLine } from '../utils/traction';

interface StaticSpectrogramProps {
  audioBuffer: AudioBuffer | null;
  settings: SpectrogramSettings;
  currentTime: number;
  onSeek: (time: number) => void;
  referenceLines?: ReferenceLine[];
}

const calculateTicks = (min: number, max: number, maxTicks: number) => {
  const range = max - min;
  const roughStep = range / maxTicks;
  const powerOf10 = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const normalizedStep = roughStep / powerOf10;

  let step;
  if (normalizedStep < 1.5) step = 1;
  else if (normalizedStep < 3.5) step = 2;
  else step = 5;

  const actualStep = step * powerOf10;
  
  const ticks = [];
  const startTick = Math.ceil(min / actualStep) * actualStep;
  for (let t = startTick; t <= max; t += actualStep) {
    ticks.push(t);
  }
  return ticks;
};

export const StaticSpectrogram: React.FC<StaticSpectrogramProps> = ({
  audioBuffer,
  settings,
  currentTime,
  onSeek,
  referenceLines = []
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const ppsRef = useRef<number>(50);
  
  const fftHelper = useMemo(() => new FFTHelper(settings.fftSize), [settings.fftSize]);
  
  // Interactive State
  const [hoverInfo, setHoverInfo] = useState<{x: number, y: number, freq: number, time: number, db?: string} | null>(null);
  const [resolution, setResolution] = useState<{freqRes: number, timeRes: number} | null>(null);
  const [axisLabels, setAxisLabels] = useState<number[]>([]);

  useEffect(() => {
    if (!audioBuffer || !canvasRef.current || !containerRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    setIsGenerating(true);
    setProgress(0);

    const rawData = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;
    const fftSize = settings.fftSize;
    const stepSize = Math.floor(fftSize / 2);
    const totalSteps = Math.floor((rawData.length - fftSize) / stepSize);
    
    const MAX_CANVAS_HEIGHT = 30000;
    let pixelsPerSecond = 100; 
    
    if (audioBuffer.duration * pixelsPerSecond > MAX_CANVAS_HEIGHT) {
      pixelsPerSecond = MAX_CANVAS_HEIGHT / audioBuffer.duration;
      if (pixelsPerSecond < 10) pixelsPerSecond = 10;
    }
    
    ppsRef.current = pixelsPerSecond;

    const targetHeight = Math.floor(audioBuffer.duration * pixelsPerSecond);
    canvas.height = Math.max(targetHeight, 200);
    canvas.width = containerRef.current.clientWidth;

    ctx.fillStyle = '#02081f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const nyquist = sampleRate / 2;
    const hzPerBin = nyquist / (fftSize / 2);
    const minBin = Math.floor(settings.minFrequency / hzPerBin);
    const maxBin = Math.min(Math.floor(settings.maxFrequency / hzPerBin), fftSize / 2);
    const binCount = Math.max(1, maxBin - minBin);

    setResolution({
      freqRes: (settings.maxFrequency - settings.minFrequency) / canvas.width,
      timeRes: 1000 / pixelsPerSecond
    });

    const freqTicks = calculateTicks(settings.minFrequency, settings.maxFrequency, 10);
    setAxisLabels(freqTicks);

    const imgData = ctx.createImageData(canvas.width, canvas.height);
    const data = imgData.data;

    for (let i = 0; i < data.length; i += 4) {
      data[i] = 2; data[i + 1] = 8; data[i + 2] = 36; data[i + 3] = 255; 
    }

    let currentStep = 0;
    const stepsPerChunk = 200; 

    const drawGridAndFinish = () => {
        ctx.putImageData(imgData, 0, 0);
        ctx.lineWidth = 1;
        ctx.font = '10px monospace';
        
        const timeTicks = calculateTicks(0, audioBuffer.duration, canvas.height / 60);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';

        timeTicks.forEach(t => {
            const y = canvas.height - (t * pixelsPerSecond);
            if (y < 0 || y > canvas.height) return;
            ctx.beginPath();
            ctx.moveTo(0, Math.floor(y) + 0.5);
            ctx.lineTo(canvas.width, Math.floor(y) + 0.5);
            ctx.stroke();
            ctx.fillText(t.toFixed(1) + 's', 4, y - 2);
        });

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        freqTicks.forEach(hz => {
            const x = ((hz - settings.minFrequency) / (settings.maxFrequency - settings.minFrequency)) * canvas.width;
            ctx.beginPath();
            ctx.moveTo(Math.floor(x) + 0.5, 0);
            ctx.lineTo(Math.floor(x) + 0.5, canvas.height);
            ctx.stroke();
        });

        setIsGenerating(false);
        if (containerRef.current) {
            containerRef.current.scrollTop = containerRef.current.scrollHeight;
        }
    };

    const renderLoop = () => {
      const chunkLimit = Math.min(currentStep + stepsPerChunk, totalSteps);
      
      for (let i = currentStep; i < chunkLimit; i++) {
        const startSample = i * stepSize;
        const chunk = rawData.slice(startSample, startSample + fftSize);
        if (chunk.length < fftSize) break; 

        const magnitudes = fftHelper.calculate(chunk);
        const startTime = startSample / sampleRate;
        const endTime = (startSample + stepSize) / sampleRate;
        const yStart = canvas.height - (startTime * pixelsPerSecond);
        const yEnd = canvas.height - (endTime * pixelsPerSecond);
        const rowBottom = Math.floor(yStart);
        const rowTop = Math.floor(yEnd);
        const drawStartY = Math.max(0, rowTop);
        const drawEndY = Math.min(canvas.height, rowBottom);
        
        if (drawEndY <= drawStartY) continue; 

        for (let x = 0; x < canvas.width; x++) {
            const binIndex = minBin + Math.floor((x / canvas.width) * binCount);
            const mag = magnitudes[binIndex];
            const db = 20 * Math.log10(mag + 1e-6);
            let val = (db + 100) * settings.sensitivity; 
            const intensity = Math.max(0, Math.min(255, val));
            const pIdx = Math.floor(intensity) * 4;
            const r = PALETTE[pIdx], g = PALETTE[pIdx + 1], b = PALETTE[pIdx + 2];

            for (let y = drawStartY; y < drawEndY; y++) {
                const destIdx = (y * canvas.width + x) * 4;
                data[destIdx] = r; data[destIdx + 1] = g; data[destIdx + 2] = b; data[destIdx + 3] = 255;
            }
        }
      }

      currentStep = chunkLimit;
      setProgress(currentStep / totalSteps);
      if (currentStep < totalSteps) {
        requestAnimationFrame(renderLoop);
      } else {
        drawGridAndFinish();
      }
    };

    requestAnimationFrame(renderLoop);

  }, [audioBuffer, settings.fftSize, settings.minFrequency, settings.maxFrequency, settings.sensitivity, fftHelper]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || isGenerating || !audioBuffer) return;
    
    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    const height = canvasRef.current.height;
    const width = canvasRef.current.width;
    const time = Math.max(0, (height - y) / ppsRef.current);
    
    const freqRange = settings.maxFrequency - settings.minFrequency;
    const freq = settings.minFrequency + (x / width) * freqRange;

    // Localized FFT for accurate dB at the mouse position
    const sampleRate = audioBuffer.sampleRate;
    const startSample = Math.floor(time * sampleRate);
    const rawData = audioBuffer.getChannelData(0);
    const chunk = rawData.slice(startSample, startSample + settings.fftSize);
    
    let dbStr = "--";
    if (chunk.length === settings.fftSize) {
      const magnitudes = fftHelper.calculate(chunk);
      const nyquist = sampleRate / 2;
      const hzPerBin = nyquist / (settings.fftSize / 2);
      const binIdx = Math.floor(freq / hzPerBin);
      const mag = magnitudes[binIdx] || 0;
      const dbValue = 20 * Math.log10(mag + 1e-6);
      
      if (settings.displayMode === 'db') {
          dbStr = (dbValue + 100).toFixed(1) + ' dB';
      } else {
          dbStr = dbValue.toFixed(1) + ' dBFS';
      }
    }
    
    setHoverInfo({ x, y, time, freq, db: dbStr });
  };

  const handleMouseLeave = () => setHoverInfo(null);
  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => { if (hoverInfo) onSeek(hoverInfo.time); };

  const playheadY = canvasRef.current 
    ? canvasRef.current.height - (currentTime * ppsRef.current) 
    : -100;

  // Auto-scroll to keep playhead in view
  useEffect(() => {
    if (containerRef.current && playheadY >= 0) {
      const container = containerRef.current;
      const halfHeight = container.clientHeight / 2;
      // Scroll so playhead is centered
      // Note: scrollTop 0 is at the top. playheadY is distance from top of canvas.
      // We want container.scrollTop to be such that playheadY is in the middle.
      // But we only want to auto-scroll if we are playing (currentTime changing)
      // We can check if the playhead is out of the "viewing window" or just always center it.
      // Always centering gives a smooth "following" effect.
      
      // Check if we need to scroll (optional optimization, but centering is good)
      container.scrollTop = playheadY - halfHeight;
    }
  }, [currentTime, playheadY]);

  return (
    <div className="detail-wrap">
       {!audioBuffer && !isGenerating && (
         <div className="empty-state">
           <div className="empty-orb" />
           <p>导入音视频后，这里会生成可滚动的细节频谱</p>
           <span>纵轴是时间（从下往上）· 横轴是频率 · 点击可定位播放</span>
         </div>
       )}

       {resolution && (
         <div className="detail-badge">
            精度 {resolution.freqRes.toFixed(2)} Hz/px · {resolution.timeRes.toFixed(1)} ms/px
         </div>
       )}

       {isGenerating && (
         <div className="generating">
            <span>正在构建细节频谱… {Math.round(progress * 100)}%</span>
            <div className="progress-track"><div style={{ width: `${progress * 100}%` }} /></div>
         </div>
       )}

       <div ref={containerRef} className="detail-scroll">
          <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
            onClick={handleClick}
          />

          {hoverInfo && !isGenerating && (
             <>
               <div className="hover-line-h" style={{ top: hoverInfo.y }} />
               <div className="hover-line-v" style={{ left: hoverInfo.x }} />
               <div
                 className="hover-tip"
                 style={{
                   left: hoverInfo.x + 15,
                   top: Math.max(8, hoverInfo.y - 64),
                   transform: hoverInfo.x > (canvasRef.current?.width || 0) - 170 ? 'translateX(-115%)' : undefined
                 }}
               >
                 <span>时间 {hoverInfo.time.toFixed(3)} s · 强度 {hoverInfo.db}</span>
                 <strong>{hoverInfo.freq.toFixed(1)} Hz</strong>
               </div>
             </>
          )}

          {!isGenerating && audioBuffer && playheadY >= 0 && playheadY <= (canvasRef.current?.height || 0) && (
             <div className="detail-playhead" style={{ top: playheadY }} />
          )}
       </div>

       {referenceLines
         .filter((l) => l.freq >= settings.minFrequency && l.freq <= settings.maxFrequency)
         .map((l) => {
           const leftPct = ((l.freq - settings.minFrequency) / (settings.maxFrequency - settings.minFrequency)) * 100;
           return (
             <div key={l.id} className="ref-line-v" style={{ left: `${leftPct}%`, borderLeftColor: l.color, borderLeftStyle: l.dashed ? 'dashed' : 'solid' }}>
               <span className="ref-label ref-label-v" style={{ color: l.color, borderColor: l.color }}>
                 {l.label} {l.freq.toFixed(l.freq < 10 ? 2 : 1)}Hz
               </span>
             </div>
           );
         })}

       <div className="detail-axis">
          {axisLabels.map((hz) => {
             const leftPct = ((hz - settings.minFrequency) / (settings.maxFrequency - settings.minFrequency)) * 100;
             if (leftPct < 0 || leftPct > 100) return null;
             return (
               <span key={hz} style={{ left: `${leftPct}%` }}>{hz} Hz</span>
             )
          })}
       </div>
    </div>
  );
};