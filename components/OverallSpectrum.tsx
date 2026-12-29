import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SpectrogramSettings } from '../types';
import { FFTHelper } from '../utils/fft';
import { ReferenceLine } from '../utils/traction';
import { CANVAS_PALETTES, ThemeName } from '../utils/themes';

interface Props {
  audioBuffer: AudioBuffer | null;
  settings: SpectrogramSettings;
  referenceLines?: ReferenceLine[];
  theme?: ThemeName;
}

interface Peak { freq: number; db: number }

/**
 * Whole-file frequency picture: average spectrum (blue area) and
 * maximum spectrum (faint line) computed across the entire recording,
 * with the dominant frequencies labelled.
 */
export const OverallSpectrum: React.FC<Props> = ({ audioBuffer, settings, referenceLines = [], theme = 'renoveru' }) => {
  const pal = CANVAS_PALETTES[theme];
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<Peak[]>([]);
  const [size, setSize] = useState({ w: 700, h: 220 });
  const fftSize = Math.min(settings.fftSize, 8192);
  const fftHelper = useMemo(() => new FFTHelper(fftSize), [fftSize]);

  useEffect(() => {
    if (!wrapRef.current) return;
    const ro = new ResizeObserver(() => {
      const el = wrapRef.current;
      if (el) setSize({ w: Math.max(300, el.clientWidth), h: Math.max(160, el.clientHeight) });
    });
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let cancelled = false;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.floor(size.w * dpr);
    const H = Math.floor(size.h * dpr);
    canvas.width = W;
    canvas.height = H;
    ctx.clearRect(0, 0, W, H);

    const padL = 44 * dpr, padR = 14 * dpr, padT = 16 * dpr, padB = 26 * dpr;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const dbTop = 0, dbBottom = -100;
    const yFor = (db: number) => padT + ((dbTop - Math.max(dbBottom, Math.min(dbTop, db))) / (dbTop - dbBottom)) * plotH;
    const xFor = (f: number) => padL + ((f - settings.minFrequency) / (settings.maxFrequency - settings.minFrequency)) * plotW;

    // grid + labels
    ctx.font = `${10 * dpr}px ui-monospace, monospace`;
    ctx.fillStyle = pal.muted;
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    for (let db = 0; db >= -100; db -= 20) {
      const y = yFor(db);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      const label = settings.displayMode === 'db' ? `${db + 100}` : `${db}`;
      ctx.fillText(label, padL - 6 * dpr, y);
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (let i = 0; i <= 5; i++) {
      const f = settings.minFrequency + (i / 5) * (settings.maxFrequency - settings.minFrequency);
      const x = xFor(f);
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, H - padB); ctx.stroke();
      ctx.fillText(`${Math.round(f)}`, x, H - padB + 6 * dpr);
    }
    ctx.textAlign = 'right';
    ctx.fillText('Hz', W - padR, H - padB + 6 * dpr);

    // traction-machine reference lines
    ctx.font = `600 ${10 * dpr}px ui-monospace, monospace`;
    referenceLines
      .filter((l) => l.freq >= settings.minFrequency && l.freq <= settings.maxFrequency)
      .forEach((l, i) => {
        const x = xFor(l.freq);
        ctx.beginPath();
        ctx.setLineDash(l.dashed ? [5 * dpr, 4 * dpr] : []);
        ctx.strokeStyle = l.color;
        ctx.lineWidth = 1.2 * dpr;
        ctx.moveTo(x, padT);
        ctx.lineTo(x, H - padB);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.save();
        ctx.translate(x + 3 * dpr, padT + 4 * dpr + (i % 3) * 13 * dpr);
        ctx.fillStyle = l.color;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`${l.label} ${l.freq.toFixed(l.freq < 10 ? 2 : 1)}`, 0, 0);
        ctx.restore();
      });

    if (!audioBuffer) {
      ctx.fillStyle = pal.muted;
      ctx.font = `${13 * dpr}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('导入文件后，这里会显示全程平均噪音频谱', W / 2, H / 2);
      setPeaks([]);
      return;
    }

    const raw = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;
    const hzPerBin = sampleRate / 2 / (fftSize / 2);
    const minBin = Math.max(1, Math.floor(settings.minFrequency / hzPerBin));
    const maxBin = Math.min(Math.floor(settings.maxFrequency / hzPerBin), fftSize / 2 - 1);
    const binCount = Math.max(2, maxBin - minBin);

    // Sample frames evenly across the whole file.
    const maxFrames = 240;
    const totalFrames = Math.max(1, Math.floor((raw.length - fftSize) / (fftSize / 2)));
    const frameStep = Math.max(1, Math.floor(totalFrames / maxFrames));
    const powerSum = new Float64Array(binCount);
    const maxMag = new Float32Array(binCount);
    let framesDone = 0;
    let frameIdx = 0;

    const finish = () => {
      if (cancelled || framesDone === 0) return;
      const avgDb = new Float32Array(binCount);
      const maxDb = new Float32Array(binCount);
      for (let i = 0; i < binCount; i++) {
        const avgMag = Math.sqrt(powerSum[i] / framesDone);
        avgDb[i] = 20 * Math.log10(avgMag + 1e-6);
        maxDb[i] = 20 * Math.log10(maxMag[i] + 1e-6);
      }

      // maximum envelope (faint)
      ctx.beginPath();
      for (let i = 0; i < binCount; i++) {
        const x = padL + (i / (binCount - 1)) * plotW;
        const y = yFor(maxDb[i]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = pal.maxLine;
      ctx.lineWidth = 1 * dpr;
      ctx.stroke();

      // average spectrum (filled)
      const grad = ctx.createLinearGradient(0, padT, 0, H - padB);
      grad.addColorStop(0, pal.accentFill);
      grad.addColorStop(0.6, pal.accentFill);
      grad.addColorStop(1, pal.accentFill2);
      ctx.beginPath();
      ctx.moveTo(padL, H - padB);
      for (let i = 0; i < binCount; i++) {
        const x = padL + (i / (binCount - 1)) * plotW;
        ctx.lineTo(x, yFor(avgDb[i]));
      }
      ctx.lineTo(padL + plotW, H - padB);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.beginPath();
      for (let i = 0; i < binCount; i++) {
        const x = padL + (i / (binCount - 1)) * plotW;
        const y = yFor(avgDb[i]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1.6 * dpr;
      ctx.stroke();

      // dominant peaks on the average spectrum
      const found: Peak[] = [];
      for (let i = 2; i < binCount - 2; i++) {
        if (avgDb[i] > avgDb[i - 1] && avgDb[i] >= avgDb[i + 1] && avgDb[i] > avgDb[i - 2] && avgDb[i] >= avgDb[i + 2]) {
          found.push({ freq: (minBin + i) * hzPerBin, db: avgDb[i] });
        }
      }
      found.sort((a, b) => b.db - a.db);
      const chosen: Peak[] = [];
      for (const p of found) {
        if (chosen.every((c) => Math.abs(c.freq - p.freq) > (settings.maxFrequency - settings.minFrequency) * 0.04)) {
          chosen.push(p);
        }
        if (chosen.length >= 4) break;
      }
      chosen.sort((a, b) => a.freq - b.freq);
      setPeaks(chosen);

      ctx.font = `600 ${10 * dpr}px ui-monospace, monospace`;
      for (const p of chosen) {
        const x = xFor(p.freq);
        const y = yFor(p.db);
        ctx.beginPath();
        ctx.arc(x, y, 3 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = pal.peakDot;
        ctx.fill();
        ctx.strokeStyle = pal.accent;
        ctx.stroke();
        ctx.fillStyle = pal.ink;
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText(`${p.freq.toFixed(0)} Hz`, x, y - 6 * dpr);
      }
    };

    const chunk = () => {
      if (cancelled) return;
      const end = Math.min(frameIdx + 24 * frameStep, totalFrames);
      for (; frameIdx < end; frameIdx += frameStep) {
        const start = frameIdx * Math.floor(fftSize / 2);
        if (start + fftSize > raw.length) break;
        const slice = new Float32Array(fftSize);
        slice.set(raw.subarray(start, start + fftSize));
        const mags = fftHelper.calculate(slice);
        for (let i = 0; i < binCount; i++) {
          const m = mags[minBin + i] || 0;
          powerSum[i] += m * m;
          if (m > maxMag[i]) maxMag[i] = m;
        }
        framesDone++;
      }
      if (frameIdx < totalFrames) requestAnimationFrame(chunk);
      else finish();
    };
    requestAnimationFrame(chunk);
    return () => { cancelled = true; };
  }, [audioBuffer, settings.minFrequency, settings.maxFrequency, settings.displayMode, fftSize, fftHelper, size.w, size.h, referenceLines, theme]);

  return (
    <div className="overall-spectrum">
      <div ref={wrapRef} className="overall-canvas-wrap">
        <canvas ref={canvasRef} className="overview-canvas" />
      </div>
      <div className="peak-chips">
        <span className="peak-chips-label">全程主导频率</span>
        {peaks.length === 0 && <span className="peak-chip muted">—</span>}
        {peaks.map((p) => (
          <span key={p.freq} className="peak-chip">
            {p.freq.toFixed(0)} Hz
            <em>{settings.displayMode === 'db' ? `${(p.db + 100).toFixed(1)} dB` : `${p.db.toFixed(1)} dBFS`}</em>
          </span>
        ))}
        <span className="spectrum-legend">
          <i className="legend-avg" /> 平均 <i className="legend-max" /> 最大
        </span>
      </div>
    </div>
  );
};
