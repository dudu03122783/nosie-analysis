import React, { useEffect, useRef, useState, useMemo } from 'react';
import { SpectrogramSettings } from '../types';
import { PALETTE } from '../utils/colorMap';
import { FFTHelper } from '../utils/fft';

interface StaticSpectrogramProps {
  audioBuffer: AudioBuffer | null;
  settings: SpectrogramSettings;
  currentTime: number;
  onSeek: (time: number) => void;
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
  onSeek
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

    ctx.fillStyle = '#000020';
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
      data[i] = 0; data[i + 1] = 0; data[i + 2] = 32; data[i + 3] = 255; 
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
    <div className="relative w-full h-full bg-slate-950 rounded-lg overflow-hidden border border-slate-700 flex flex-col">
       {!audioBuffer && !isGenerating && (
         <div className="absolute inset-0 flex items-center justify-center text-slate-500 z-10 p-8 text-center bg-slate-900/40">
           <div className="flex flex-col items-center gap-4">
             <svg className="w-16 h-16 text-slate-700 animate-pulse" fill="none" viewBox="0 0 24 24" stroke="currentColor">
               <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
             </svg>
             <p className="text-sm">请从左侧导入音视频文件<br/>全景频谱图将自动在此生成</p>
           </div>
         </div>
       )}

       <div className="absolute top-0 right-0 z-30 bg-black/70 px-2 py-1 text-[9px] text-slate-400 backdrop-blur rounded-bl border-b border-l border-slate-700 pointer-events-none">
          {resolution && (
             <>精度: {resolution.freqRes.toFixed(2)} Hz/px | {resolution.timeRes.toFixed(1)} ms/px</>
          )}
       </div>

       {isGenerating && (
         <div className="absolute inset-0 bg-black/60 z-20 flex items-center justify-center flex-col gap-2 backdrop-blur-sm">
            <div className="text-blue-400 font-bold animate-pulse">正在构建高精度网格...</div>
            <div className="w-64 h-2 bg-slate-700 rounded-full overflow-hidden">
              <div className="h-full bg-blue-500 transition-all duration-75 ease-out" style={{ width: `${progress * 100}%` }} />
            </div>
         </div>
       )}

       <div ref={containerRef} className="flex-1 relative overflow-y-auto scrollbar-thin bg-[#000020] cursor-crosshair">
          <canvas 
            ref={canvasRef}
            className="block w-full"
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
            onClick={handleClick}
          />
          
          {hoverInfo && !isGenerating && (
             <>
               <div className="absolute left-0 right-0 h-[1px] bg-white/30 pointer-events-none" style={{ top: hoverInfo.y }} />
               <div className="absolute top-0 bottom-0 w-[1px] bg-white/30 pointer-events-none" style={{ left: hoverInfo.x }} />
               
               <div 
                 className="absolute z-40 bg-slate-900/95 text-white text-[11px] p-2 rounded border border-blue-500 shadow-2xl pointer-events-none whitespace-nowrap flex flex-col gap-1 min-w-[100px]"
                 style={{ 
                   left: hoverInfo.x + 15, 
                   top: hoverInfo.y - 45,
                   transform: hoverInfo.x > (canvasRef.current?.width || 0) - 150 ? 'translateX(-110%)' : 'none'
                 }}
               >
                 <div className="flex justify-between items-center border-b border-slate-700 pb-1 mb-1">
                   <span className="text-slate-400">频率:</span>
                   <span className="font-mono text-blue-300 font-bold">{hoverInfo.freq.toFixed(1)} Hz</span>
                 </div>
                 <div className="flex justify-between items-center">
                   <span className="text-slate-400">时间:</span>
                   <span className="font-mono text-slate-300">{hoverInfo.time.toFixed(3)} s</span>
                 </div>
                 <div className="flex justify-between items-center">
                   <span className="text-slate-400">强度:</span>
                   <span className="font-mono text-orange-400 font-bold">{hoverInfo.db}</span>
                 </div>
               </div>
             </>
          )}

          {!isGenerating && playheadY >= 0 && playheadY <= (canvasRef.current?.height || 0) && (
             <div 
               className="absolute left-0 right-0 h-[1px] bg-red-500 shadow-[0_0_10px_rgba(255,0,0,1)] z-10 pointer-events-none"
               style={{ top: playheadY }}
             />
          )}
       </div>

       <div className="h-6 bg-slate-900 border-t border-slate-700 shrink-0 z-20 relative shadow-lg overflow-hidden">
          {axisLabels.map((hz) => {
             const leftPct = ((hz - settings.minFrequency) / (settings.maxFrequency - settings.minFrequency)) * 100;
             if (leftPct < 0 || leftPct > 100) return null;
             return (
               <div 
                 key={hz} 
                 className="absolute top-1 text-[10px] text-slate-400 font-mono -translate-x-1/2 border-l border-slate-700 pl-1 h-3 leading-none"
                 style={{ left: `${leftPct}%` }}
               >
                 {hz}
               </div>
             )
          })}
       </div>
    </div>
  );
};