import React, { useState, useRef, useEffect, useMemo } from 'react';
import { StaticSpectrogram } from './components/StaticSpectrogram';
import { OverviewSpectrogram } from './components/OverviewSpectrogram';
import { OverallSpectrum } from './components/OverallSpectrum';
import { SpectrogramSettings } from './types';
import { analyzeAudioContent } from './services/geminiService';
import { FFTHelper } from './utils/fft';
import { SPECTRUM_GRADIENT } from './utils/colorMap';
import { THEME_OPTIONS, ThemeName, DEFAULT_THEME, THEME_STORAGE_KEY, isThemeName, CANVAS_PALETTES, hexA } from './utils/themes';
import {
  TractionParams, TractionGroups, DEFAULT_GROUPS,
  getMachineSpecs, calculateMachineFreqs, tractionReferenceLines,
} from './utils/traction';

type ViewMode = 'overview' | 'detail' | 'spectrum';

const FREQ_PRESETS: Array<{ label: string; min: number; max: number }> = [
  { label: '低频 20–500', min: 20, max: 500 },
  { label: '常用 50–1000', min: 50, max: 1000 },
  { label: '人声 80–4000', min: 80, max: 4000 },
  { label: '全频 20–12000', min: 20, max: 12000 },
];

const fmtTime = (s: number) => {
  if (!isFinite(s) || s < 0) return '0:00';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
};

/** Soft drifting particles + wave lines behind the glass panels. */
const AmbientBackground: React.FC<{ theme: ThemeName }> = ({ theme }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let raf = 0;
    let w = 0, h = 0;
    const resize = () => {
      w = canvas.width = canvas.clientWidth;
      h = canvas.height = canvas.clientHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const dots = Array.from({ length: 70 }, () => ({
      x: Math.random(), y: Math.random(),
      r: 0.6 + Math.random() * 1.9,
      vx: (Math.random() - 0.5) * 0.00022,
      vy: -0.00012 - Math.random() * 0.0003,
      warm: Math.random(),
    }));
    let t = 0;
    const draw = () => {
      t += 0.004;
      ctx.clearRect(0, 0, w, h);
      // slow sine ribbons, like distant sound waves
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        for (let x = 0; x <= w; x += 14) {
          const y = h * (0.72 + k * 0.09)
            + Math.sin(x * 0.004 + t * (1 + k * 0.4) + k * 2.1) * (26 - k * 6)
            + Math.sin(x * 0.011 - t * 1.6) * 8;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = hexA(CANVAS_PALETTES[theme].accent, 0.16 - k * 0.045);
        ctx.lineWidth = 1.4 - k * 0.3;
        ctx.stroke();
      }
      for (const d of dots) {
        d.x += d.vx; d.y += d.vy;
        if (d.y < -0.02) { d.y = 1.02; d.x = Math.random(); }
        if (d.x < -0.02) d.x = 1.02;
        if (d.x > 1.02) d.x = -0.02;
        const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 2 + d.warm * 9));
        ctx.beginPath();
        ctx.arc(d.x * w, d.y * h, d.r, 0, Math.PI * 2);
        ctx.fillStyle = hexA(CANVAS_PALETTES[theme].accent, (d.warm > 0.72 ? 0.35 : 0.5) * tw);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, [theme]);
  return <canvas ref={ref} className="ambient" aria-hidden="true" />;
};

const App: React.FC = () => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [view, setView] = useState<ViewMode>('overview');
  const [theme, setTheme] = useState<ThemeName>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return isThemeName(saved) ? saved : DEFAULT_THEME;
    } catch { return DEFAULT_THEME; }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch { /* ignore */ }
  }, [theme]);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try { return localStorage.getItem('noise-lab-sidebar') !== 'closed'; } catch { return true; }
  });
  const toggleSidebar = () => {
    setSidebarOpen((open) => {
      try { localStorage.setItem('noise-lab-sidebar', open ? 'closed' : 'open'); } catch { /* ignore */ }
      return !open;
    });
  };
  const [settings, setSettings] = useState<SpectrogramSettings>({
    minFrequency: 50,
    maxFrequency: 1000,
    fftSize: 8192,
    smoothingTimeConstant: 0.0,
    sensitivity: 1.5,
    speed: 2,
    displayMode: 'dbfs',
  });
  const [refEnabled, setRefEnabled] = useState<boolean>(() => {
    try { return localStorage.getItem('noise-lab-ref-lines') !== 'off'; } catch { return true; }
  });
  const machineSpecs = useMemo(() => getMachineSpecs(), []);
  const uniqueModels = useMemo(
    () => Array.from(new Set(machineSpecs.map((m) => m.model))).sort(),
    [machineSpecs],
  );
  const [traction, setTraction] = useState<TractionParams>(() => {
    const fallback: TractionParams = {
      model: uniqueModels[0] || '',
      roping: 2,
      ratedSpeed: 1.0,
      ropeType: 'normal',
    };
    try {
      const raw = localStorage.getItem('noise-lab-traction-v2');
      return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
    } catch { return fallback; }
  });
  const [refGroups, setRefGroups] = useState<TractionGroups>(DEFAULT_GROUPS);
  useEffect(() => {
    try {
      localStorage.setItem('noise-lab-traction-v2', JSON.stringify(traction));
      localStorage.setItem('noise-lab-ref-lines', refEnabled ? 'on' : 'off');
    } catch { /* ignore */ }
  }, [traction, refEnabled]);
  // Same lookup as ELE-VibraSense4: spec by model name, roping overridden by user.
  const activeSpec = useMemo(() => {
    const base = machineSpecs.find((m) => m.model === traction.model);
    return base ? { ...base, roping: traction.roping } : null;
  }, [machineSpecs, traction.model, traction.roping]);
  const theoFreqs = useMemo(
    () => (activeSpec && traction.ratedSpeed > 0
      ? calculateMachineFreqs(activeSpec, traction.ratedSpeed, traction.ropeType)
      : null),
    [activeSpec, traction.ratedSpeed, traction.ropeType],
  );
  const referenceLines = useMemo(
    () => (refEnabled ? tractionReferenceLines(theoFreqs, refGroups) : []),
    [refEnabled, theoFreqs, refGroups],
  );
  const fitRangeToReferenceLines = () => {
    const all = tractionReferenceLines(theoFreqs, refGroups);
    if (!all.length) return;
    const lo = Math.min(...all.map((l) => l.freq));
    const hi = Math.max(...all.map((l) => l.freq));
    setSettings((prev) => ({
      ...prev,
      minFrequency: Math.max(0, Math.floor(lo * 0.5)),
      maxFrequency: Math.ceil(hi * 1.15),
    }));
  };
  const [aiResult, setAiResult] = useState<{ loading: boolean; text: string | null }>({ loading: false, text: null });
  const [fileName, setFileName] = useState('');
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const fftHelper = useMemo(() => new FFTHelper(settings.fftSize), [settings.fftSize]);

  const currentFrameStats = useMemo(() => {
    if (!audioBuffer) return null;
    const sampleRate = audioBuffer.sampleRate;
    const startSample = Math.floor(currentTime * sampleRate);
    const rawData = audioBuffer.getChannelData(0);
    if (startSample < 0 || startSample >= rawData.length) return null;
    const chunk = new Float32Array(settings.fftSize);
    chunk.set(rawData.subarray(startSample, startSample + settings.fftSize));
    const magnitudes = fftHelper.calculate(chunk);
    const hzPerBin = sampleRate / 2 / (settings.fftSize / 2);
    const peaks: { index: number; mag: number }[] = [];
    let sumMag = 0;
    for (let i = 0; i < magnitudes.length; i++) {
      sumMag += magnitudes[i];
      if (i > 0 && i < magnitudes.length - 1 && magnitudes[i] > magnitudes[i - 1] && magnitudes[i] > magnitudes[i + 1]) {
        const freq = i * hzPerBin;
        if (freq >= settings.minFrequency && freq <= settings.maxFrequency) peaks.push({ index: i, mag: magnitudes[i] });
      }
    }
    peaks.sort((a, b) => b.mag - a.mag);
    return {
      peaks: peaks.slice(0, 3).map((p) => ({ freq: p.index * hzPerBin, db: 20 * Math.log10(p.mag + 1e-6) })),
      noiseDb: 20 * Math.log10(sumMag / magnitudes.length + 1e-6),
    };
  }, [audioBuffer, currentTime, settings.fftSize, settings.minFrequency, settings.maxFrequency, fftHelper]);

  useEffect(() => {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    audioContextRef.current = new AudioContextClass({});
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !audioContextRef.current) return;
    setFileName(file.name);
    setCurrentTime(0);
    setView('overview');
    const url = URL.createObjectURL(file);
    const media = document.getElementById('media-player') as HTMLMediaElement;
    if (media) { media.src = url; media.load(); }
    try {
      const arrayBuffer = await file.arrayBuffer();
      const decoded = await audioContextRef.current.decodeAudioData(arrayBuffer);
      setAudioBuffer(decoded);
      setDuration(decoded.duration);
    } catch (err) {
      console.error('Error decoding audio data', err);
      alert('无法解码这个文件，请确认它是常见的音视频格式（wav / mp3 / m4a / mp4 等）。');
    }
    setAiResult({ loading: false, text: null });
  };

  const handleSeek = (time: number) => {
    const media = document.getElementById('media-player') as HTMLMediaElement;
    if (media) { media.currentTime = time; setCurrentTime(time); }
  };

  const togglePlay = () => {
    const media = document.getElementById('media-player') as HTMLMediaElement;
    if (!media || !media.src) return;
    if (media.paused) void media.play(); else media.pause();
  };

  const captureSnapshotAndAnalyze = async () => {
    setAiResult({ loading: true, text: null });
    try {
      const media = document.getElementById('media-player') as HTMLMediaElement;
      if (media && media.src) {
        const blob = await (await fetch(media.src)).blob();
        setAiResult({ loading: false, text: await analyzeAudioContent(blob) });
      } else {
        setAiResult({ loading: false, text: '没有可用的媒体数据进行分析。' });
      }
    } catch (err) {
      console.error(err);
      setAiResult({ loading: false, text: '分析时发生错误。' });
    }
  };

  const formatDb = (val: number) =>
    settings.displayMode === 'db' ? `${(val + 100).toFixed(1)} dB` : `${val.toFixed(1)} dBFS`;

  const exportOverviewPng = () => {
    const canvas = document.querySelector<HTMLCanvasElement>('.overview-canvas-wrap canvas');
    if (!canvas || !audioBuffer) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${fileName.replace(/\.[^.]+$/, '') || 'noise'}-全局频谱.png`;
    a.click();
  };

  return (
    <div className="app">
      <AmbientBackground theme={theme} />

      <header className="header">
        <div className="brand">
          <button
            className="icon-btn"
            onClick={toggleSidebar}
            title={sidebarOpen ? '隐藏左侧功能区' : '显示左侧功能区'}
            aria-label={sidebarOpen ? '隐藏左侧功能区' : '显示左侧功能区'}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <rect x="3" y="5" width="18" height="14" rx="3" />
              <path d="M9.5 5v14" />
              {sidebarOpen
                ? <path d="M15.5 9.5 13 12l2.5 2.5" />
                : <path d="M13 9.5 15.5 12 13 14.5" />}
            </svg>
          </button>
          <div className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M3 12h2l2-6 3 12 3-16 3 13 2-3h3" />
            </svg>
          </div>
          <div>
            <h1>噪音频谱分析 <span className="version-tag">v1.1.0</span></h1>
            <p>NOISE SPECTRUM LAB · リノベる RENOVERU 默认风格</p>
          </div>
        </div>
        <div className="header-actions">
          <label className="theme-picker">风格
            <select value={theme} onChange={(e) => setTheme(e.target.value as ThemeName)} title="界面风格（awesome-design-md-jp）">
              {THEME_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <span className="local-badge">本地运行 · 文件不出本机</span>
          <button className="btn btn-ghost" onClick={exportOverviewPng} disabled={!audioBuffer || view !== 'overview'}>
            导出总览图 PNG
          </button>
          <label className="btn btn-primary">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 16V4m0 0 4 4m-4-4L8 8" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
            </svg>
            导入音视频文件
            <input ref={fileInputRef} type="file" accept="audio/*,video/*" onChange={handleFileUpload} hidden />
          </label>
        </div>
      </header>

      <div className="layout">
        {sidebarOpen && (
        <aside className="sidebar glass">
          <section>
            <h2 className="section-title">文件</h2>
            <div className={`file-box${fileName ? '' : ' empty'}`}>
              {fileName || '还没有导入文件，点击右上角按钮选择一段录音或视频。'}
            </div>
            {audioBuffer && (
              <div className="file-meta">
                <span>时长 {audioBuffer.duration.toFixed(2)}s</span>
                <span>{audioBuffer.sampleRate} Hz</span>
                <span>{audioBuffer.numberOfChannels} 声道</span>
              </div>
            )}
          </section>

          <section>
            <h2 className="section-title">显示设置</h2>

            <div className="field">
              <div className="field-row"><label>强度单位</label></div>
              <div className="segmented">
                <button className={settings.displayMode === 'dbfs' ? 'active' : ''} onClick={() => setSettings({ ...settings, displayMode: 'dbfs' })}>dBFS</button>
                <button className={settings.displayMode === 'db' ? 'active' : ''} onClick={() => setSettings({ ...settings, displayMode: 'db' })}>dB（近似声压）</button>
              </div>
            </div>

            <div className="field">
              <div className="field-row">
                <label>频率范围</label>
                <span className="value">{settings.minFrequency} – {settings.maxFrequency} Hz</span>
              </div>
              <div className="preset-row" style={{ marginBottom: 10 }}>
                {FREQ_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    className={`chip-btn${settings.minFrequency === p.min && settings.maxFrequency === p.max ? ' active' : ''}`}
                    onClick={() => setSettings({ ...settings, minFrequency: p.min, maxFrequency: p.max })}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="freq-inputs">
                <input type="number" min={0} value={settings.minFrequency}
                  onChange={(e) => setSettings({ ...settings, minFrequency: Math.max(0, Number(e.target.value) || 0) })} />
                <span>—</span>
                <input type="number" min={10} value={settings.maxFrequency}
                  onChange={(e) => setSettings({ ...settings, maxFrequency: Math.max(10, Number(e.target.value) || 10) })} />
              </div>
            </div>

            <div className="field">
              <div className="field-row">
                <label>色彩强度</label>
                <span className="value">{settings.sensitivity.toFixed(1)}×</span>
              </div>
              <input type="range" min="0.5" max="4" step="0.1" value={settings.sensitivity}
                onChange={(e) => setSettings({ ...settings, sensitivity: Number(e.target.value) })} />
            </div>

            <div className="field">
              <div className="field-row"><label>FFT 精度</label></div>
              <select value={settings.fftSize} onChange={(e) => setSettings({ ...settings, fftSize: Number(e.target.value) })}>
                <option value="2048">2048 · 标准（快）</option>
                <option value="4096">4096 · 高</option>
                <option value="8192">8192 · 超高（推荐）</option>
                <option value="16384">16384 · 极致（较慢）</option>
              </select>
            </div>
          </section>

          <section>
            <h2 className="section-title">曳引机理论频率</h2>
            <div className="field">
              <div className="segmented">
                <button className={refEnabled ? 'active' : ''} onClick={() => setRefEnabled(true)}>显示参考线</button>
                <button className={!refEnabled ? 'active' : ''} onClick={() => setRefEnabled(false)}>隐藏</button>
              </div>
            </div>
            {refEnabled && (
              <>
                <div className="field">
                  <div className="field-row"><label>曳引机型号</label></div>
                  <select value={traction.model} onChange={(e) => setTraction({ ...traction, model: e.target.value })}>
                    {uniqueModels.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                  {activeSpec && (
                    <div className="file-meta">
                      <span>{activeSpec.type}</span>
                      <span>绳轮 Ø{activeSpec.sheaveD}mm</span>
                      <span>槽数 {activeSpec.slots}</span>
                      <span>磁石 {activeSpec.poles}</span>
                      <span>绳 Ø{activeSpec.ropeD}mm</span>
                    </div>
                  )}
                </div>
                <div className="field-grid">
                  <div className="field">
                    <div className="field-row"><label>绕绳比</label></div>
                    <div className="segmented">
                      {[1, 2].map((r) => (
                        <button key={r} className={traction.roping === r ? 'active' : ''}
                          onClick={() => setTraction({ ...traction, roping: r })}>{r}:1</button>
                      ))}
                    </div>
                  </div>
                  <div className="field">
                    <div className="field-row"><label>额定速度 (m/s)</label></div>
                    <input type="number" step="0.25" min="0" value={traction.ratedSpeed}
                      onChange={(e) => setTraction({ ...traction, ratedSpeed: Number(e.target.value) || 0 })} />
                  </div>
                </div>
                <div className="field">
                  <div className="field-row"><label>钢丝绳类型</label></div>
                  <div className="segmented">
                    <button className={traction.ropeType === 'normal' ? 'active' : ''}
                      onClick={() => setTraction({ ...traction, ropeType: 'normal' })}>普通钢丝绳</button>
                    <button className={traction.ropeType === 'sflex' ? 'active' : ''}
                      onClick={() => setTraction({ ...traction, ropeType: 'sflex' })}>Sflex 钢丝绳</button>
                  </div>
                </div>
                <div className="field">
                  <div className="field-row"><label>显示分组</label></div>
                  <div className="preset-row">
                    {([
                      ['rope', 'F1/F2 咬合'],
                      ['sheave', 'F3 绳轮'],
                      ['slot', 'FS 槽数'],
                      ['motor', '1f/2f/6f 马达'],
                    ] as Array<[keyof TractionGroups, string]>).map(([key, label]) => (
                      <button key={key} className={`chip-btn${refGroups[key] ? ' active' : ''}`}
                        onClick={() => setRefGroups({ ...refGroups, [key]: !refGroups[key] })}>{label}</button>
                    ))}
                  </div>
                </div>
                <div className="ref-summary">
                  {referenceLines.map((l) => (
                    <div className="stat-row" key={l.id}>
                      <span><i className="ref-dot" style={{ background: l.color }} />{l.label}</span>
                      <strong>{l.freq.toFixed(2)} Hz</strong>
                    </div>
                  ))}
                  {referenceLines.length === 0 && (
                    <div className="stat-row"><span>理论频率</span><strong>—</strong></div>
                  )}
                </div>
                <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center' }} onClick={fitRangeToReferenceLines}>
                  把频率范围适配到参考线
                </button>
                <p className="hint" style={{ marginTop: 12 }}>
                  与 ELE-VibraSense4 相同：F3 = V·N/(π·绳轮直径)，
                  F1 = V·N/(绳直径·A)（A：普通绳 6.5 / Sflex 7.3），F2 = F1/2，
                  FS = F3 × 槽数，1f = F3 × 磁石数/2，另有 2f、6f。参数会被记住。
                </p>
              </>
            )}
          </section>

          <p className="hint">
            「全局总览」把整个文件压进一屏：横轴是全程时间，纵轴是频率，颜色越亮噪音越强。
            点击图中任意位置即可跳到那个时刻；需要看细节时切换到「细节滚动」。
          </p>

          <details className="ai-box">
            <summary>智能诊断（可选，需 API Key）</summary>
            <button
              className="btn btn-ghost"
              style={{ width: '100%', justifyContent: 'center', marginTop: 12 }}
              onClick={captureSnapshotAndAnalyze}
              disabled={aiResult.loading || !fileName}
            >
              {aiResult.loading ? '正在分析…' : '生成诊断报告'}
            </button>
            {aiResult.text && <div className="ai-result">{aiResult.text}</div>}
          </details>
        </aside>
        )}

        <main className="main">
          <section className="card glass sheet-card">
            <div className="card-head">
              <div className="card-title">
                <h2>{view === 'overview' ? '全局频谱总览' : view === 'detail' ? '细节频谱' : '全局平均频谱'}</h2>
                <span>{
                  view === 'overview' ? '整个文件一屏看完，点击任意位置跳转播放'
                  : view === 'detail' ? '高精度滚动查看，右侧实时显示当前峰值'
                  : '整段录音的噪音频率分布与全程主导频率'
                }</span>
              </div>
              <button
                className={`chip-btn ref-toggle${refEnabled ? ' active' : ''}`}
                onClick={() => setRefEnabled(!refEnabled)}
                title="显示 / 隐藏曳引机参考线（在左侧功能区设置参数）"
              >
                参考线 {refEnabled ? '开' : '关'}
              </button>
              <div className="segmented view-tabs" role="tablist" aria-label="视图切换">
                <button role="tab" aria-selected={view === 'overview'} className={view === 'overview' ? 'active' : ''} onClick={() => setView('overview')}>全局总览</button>
                <button role="tab" aria-selected={view === 'detail'} className={view === 'detail' ? 'active' : ''} onClick={() => setView('detail')}>细节滚动</button>
                <button role="tab" aria-selected={view === 'spectrum'} className={view === 'spectrum' ? 'active' : ''} onClick={() => setView('spectrum')}>全局平均频谱</button>
              </div>
            </div>
            <div className="card-body">
              <div className="grow">
                {view === 'overview' && (
                  <OverviewSpectrogram audioBuffer={audioBuffer} settings={settings} currentTime={currentTime} onSeek={handleSeek} referenceLines={referenceLines} />
                )}
                {view === 'detail' && (
                  <StaticSpectrogram audioBuffer={audioBuffer} settings={settings} currentTime={currentTime} onSeek={handleSeek} referenceLines={referenceLines} />
                )}
                {view === 'spectrum' && (
                  <OverallSpectrum audioBuffer={audioBuffer} settings={settings} referenceLines={referenceLines} theme={theme} />
                )}
              </div>
              {view !== 'spectrum' && (
              <div className="legend">
                <span className="legend-title">强度<br />{settings.displayMode === 'db' ? 'dB' : 'dBFS'}</span>
                <div className="legend-bar-wrap">
                  <div className="legend-scale">
                    {(settings.displayMode === 'db' ? [100, 80, 60, 40, 20, 0] : [0, -20, -40, -60, -80, -100]).map((v) => (
                      <span key={v}>{v}</span>
                    ))}
                  </div>
                  <div className="legend-bar" style={{ background: SPECTRUM_GRADIENT }} />
                </div>
                <span className="legend-title">弱 → 强</span>
              </div>
              )}
              {view !== 'spectrum' && (
              <div className="stats">
                <h2 className="section-title"><span><span className="live-dot" />当前时刻</span></h2>
                <div className="stat-row"><span>播放位置</span><strong>{currentTime.toFixed(2)} s</strong></div>
                {currentFrameStats?.peaks.map((peak, i) => (
                  <div className="stat-row" key={i}>
                    <span>峰值 #{i + 1}</span>
                    <strong className={i === 0 ? 'hot' : ''}>{peak.freq.toFixed(1)} Hz · {formatDb(peak.db)}</strong>
                  </div>
                ))}
                {!currentFrameStats && <div className="stat-row"><span>峰值频率</span><strong>—</strong></div>}
                <div className="stat-row">
                  <span>平均底噪</span>
                  <strong>{currentFrameStats ? formatDb(currentFrameStats.noiseDb) : '—'}</strong>
                </div>
                <div className="stat-row"><span>FFT / 窗函数</span><strong>{settings.fftSize} · Hanning</strong></div>
                <div className="stat-row"><span>采样率</span><strong>{audioBuffer ? `${audioBuffer.sampleRate} Hz` : '—'}</strong></div>
              </div>
              )}
            </div>
          </section>

          <div className="player glass">
            <button className="play-btn" onClick={togglePlay} disabled={!fileName} aria-label={isPlaying ? '暂停' : '播放'}>
              {isPlaying ? (
                <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2" /><rect x="14" y="5" width="4" height="14" rx="1.2" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.54.84l10-6.5a1 1 0 0 0 0-1.68l-10-6.5A1 1 0 0 0 8 5.5Z" /></svg>
              )}
            </button>
            <span className="player-time">{fmtTime(currentTime)} / {fmtTime(duration)}</span>
            <video
              id="media-player"
              controls
              crossOrigin="anonymous"
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || duration)}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
            />
          </div>
        </main>
      </div>
    </div>
  );
};

export default App;
