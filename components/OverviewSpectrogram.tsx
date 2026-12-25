import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SpectrogramSettings } from '../types';
import { PALETTE } from '../utils/colorMap';
import { FFTHelper } from '../utils/fft';
import { ReferenceLine } from '../utils/traction';

interface Props {
  audioBuffer: AudioBuffer | null;
  settings: SpectrogramSettings;
  currentTime: number;
  onSeek: (time: number) => void;
  referenceLines?: ReferenceLine[];
}

const fmtTime = (s: number) => {
  if (!isFinite(s)) return '0:00';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
};

/**
 * Whole-file overview: the entire recording fitted into one picture.
 * X axis = time (whole duration), Y axis = frequency (low at bottom).
 * No scrolling — click anywhere to seek.
 */
export const OverviewSpectrogram: React.FC<Props> = ({ audioBuffer, settings, currentTime, onSeek, referenceLines = [] }) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [progress, setProgress] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number; time: number; freq: number } | null>(null);
  const [size, setSize] = useState({ w: 900, h: 420 });

  // Overview uses a capped FFT size so a whole file renders quickly.
  const overviewFft = Math.min(settings.fftSize, 8192);
  const fftHelper = useMemo(() => new FFTHelper(overviewFft), [overviewFft]);

  useEffect(() => {
    if (!wrapRef.current) return;
    const ro = new ResizeObserver(() => {
      const el = wrapRef.current;
      if (el) setSize({ w: Math.max(320, el.clientWidth), h: Math.max(220, el.clientHeight) });
    });
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!audioBuffer || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.floor(size.w * dpr);
    const H = Math.floor(size.h * dpr);
    canvas.width = W;
    canvas.height = H;

    const raw = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;
    const duration = audioBuffer.duration;
    const hzPerBin = sampleRate / 2 / (overviewFft / 2);
    const minBin = Math.max(0, Math.floor(settings.minFrequency / hzPerBin));
    const maxBin = Math.min(Math.floor(settings.maxFrequency / hzPerBin), overviewFft / 2 - 1);
    const binCount = Math.max(1, maxBin - minBin);

    const img = ctx.createImageData(W, H);
    const data = img.data;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 2; data[i + 1] = 8; data[i + 2] = 36; data[i + 3] = 255;
    }

    setGenerating(true);
    setProgress(0);
    let col = 0;
    const colsPerChunk = 60;

    const renderChunk = () => {
      if (cancelled) return;
      const end = Math.min(col + colsPerChunk, W);
      for (; col < end; col++) {
        const t = (col / W) * duration;
        let start = Math.floor(t * sampleRate) - Math.floor(overviewFft / 2);
        start = Math.max(0, Math.min(start, Math.max(0, raw.length - overviewFft)));
        const chunk = new Float32Array(overviewFft);
        chunk.set(raw.subarray(start, start + overviewFft));
        const mags = fftHelper.calculate(chunk);
        for (let y = 0; y < H; y++) {
          // y=0 is top = highest frequency
          const frac = 1 - y / H;
          const bin = minBin + Math.floor(frac * binCount);
          const db = 20 * Math.log10((mags[bin] || 0) + 1e-6);
          const intensity = Math.max(0, Math.min(255, (db + 100) * settings.sensitivity));
          const p = Math.floor(intensity) * 4;
          const idx = (y * W + col) * 4;
          data[idx] = PALETTE[p];
          data[idx + 1] = PALETTE[p + 1];
          data[idx + 2] = PALETTE[p + 2];
          data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      setProgress(col / W);
      if (col < W) {
        requestAnimationFrame(renderChunk);
      } else {
        // subtle grid lines
        ctx.strokeStyle = 'rgba(200,230,255,0.10)';
        ctx.lineWidth = 1;
        for (let i = 1; i < 6; i++) {
          const x = Math.floor((W / 6) * i) + 0.5;
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
          const y = Math.floor((H / 6) * i) + 0.5;
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
        }
        setGenerating(false);
      }
    };
    requestAnimationFrame(renderChunk);
    return () => { cancelled = true; };
  }, [audioBuffer, settings.minFrequency, settings.maxFrequency, settings.sensitivity, overviewFft, fftHelper, size.w, size.h]);

  const handleMove = (e: React.MouseEvent) => {
    if (!audioBuffer || !wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const time = (x / rect.width) * audioBuffer.duration;
    const freq = settings.minFrequency + (1 - y / rect.height) * (settings.maxFrequency - settings.minFrequency);
    setHover({ x, y, time, freq });
  };

  const playheadPct = audioBuffer && audioBuffer.duration > 0
    ? Math.min(100, (currentTime / audioBuffer.duration) * 100)
    : 0;

  const freqTicks = [0, 0.25, 0.5, 0.75, 1].map(
    (f) => settings.minFrequency + f * (settings.maxFrequency - settings.minFrequency),
  );
  const timeTicks = audioBuffer
    ? [0, 0.25, 0.5, 0.75, 1].map((f) => f * audioBuffer.duration)
    : [0];

  return (
    <div className="overview">
      <div
        ref={wrapRef}
        className="overview-canvas-wrap"
        onMouseMove={handleMove}
        onMouseLeave={() => setHover(null)}
        onClick={() => hover && onSeek(hover.time)}
        title={audioBuffer ? '点击任意位置跳转播放' : undefined}
      >
        <canvas ref={canvasRef} className="overview-canvas" />
        {!audioBuffer && (
          <div className="empty-state">
            <div className="empty-orb" />
            <p>导入一段音视频后，<br />整个文件的噪音频率会一屏完整呈现</p>
            <span>横轴是全程时间 · 纵轴是频率 · 颜色越亮噪音越强</span>
          </div>
        )}
        {generating && audioBuffer && (
          <div className="generating">
            <span>正在绘制全局频谱… {Math.round(progress * 100)}%</span>
            <div className="progress-track"><div style={{ width: `${progress * 100}%` }} /></div>
          </div>
        )}
        {referenceLines
          .filter((l) => l.freq >= settings.minFrequency && l.freq <= settings.maxFrequency)
          .map((l) => {
            const topPct = (1 - (l.freq - settings.minFrequency) / (settings.maxFrequency - settings.minFrequency)) * 100;
            return (
              <div key={l.id} className="ref-line-h" style={{ top: `${topPct}%`, borderTopColor: l.color, borderTopStyle: l.dashed ? 'dashed' : 'solid' }}>
                <span className="ref-label" style={{ color: l.color, borderColor: l.color }}>
                  {l.label} {l.freq.toFixed(l.freq < 10 ? 2 : 1)}Hz
                </span>
              </div>
            );
          })}
        {audioBuffer && (
          <div className="playhead" style={{ left: `${playheadPct}%` }} />
        )}
        {hover && audioBuffer && (
          <>
            <div className="hover-line-v" style={{ left: hover.x }} />
            <div className="hover-line-h" style={{ top: hover.y }} />
            <div
              className="hover-tip"
              style={{
                left: hover.x + 14,
                top: Math.max(8, hover.y - 52),
                transform: hover.x > size.w - 170 ? 'translateX(-115%)' : undefined,
              }}
            >
              <span>{fmtTime(hover.time)} · {hover.time.toFixed(2)}s</span>
              <strong>{hover.freq.toFixed(0)} Hz</strong>
            </div>
          </>
        )}
        <div className="axis-y">
          {freqTicks.slice().reverse().map((hz, i) => (
            <span key={i}>{Math.round(hz)}</span>
          ))}
        </div>
      </div>
      <div className="axis-x">
        {timeTicks.map((t, i) => (
          <span key={i}>{fmtTime(t)}</span>
        ))}
        <em>时间 →</em>
      </div>
    </div>
  );
};
