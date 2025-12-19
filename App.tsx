
import React, { useState, useRef, useEffect } from 'react';
import { Spectrogram } from './components/Spectrogram'; 
import { StaticSpectrogram } from './components/StaticSpectrogram';
import { SpectrogramSettings } from './types';
import { analyzeAudioContent } from './services/geminiService';

const App: React.FC = () => {
  // --- State ---
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [settings, setSettings] = useState<SpectrogramSettings>({
    minFrequency: 100, 
    maxFrequency: 500, 
    fftSize: 8192,     
    smoothingTimeConstant: 0.0,
    sensitivity: 1.5,
    speed: 2,
  });
  const [aiResult, setAiResult] = useState<{loading: boolean, text: string | null}>({ loading: false, text: null });
  const [fileName, setFileName] = useState<string>("");
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  
  // --- Refs ---
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  // Initialize Audio Context once
  useEffect(() => {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    // Pass an empty options object to satisfy TypeScript constructor requirements
    audioContextRef.current = new AudioContextClass({});
  }, []);

  // --- Handlers ---

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && audioContextRef.current) {
      setFileName(file.name);
      
      const url = URL.createObjectURL(file);
      const media = document.getElementById('media-player') as HTMLMediaElement;
      if (media) {
        media.src = url;
        media.load();
      }

      try {
        const arrayBuffer = await file.arrayBuffer();
        const decodedBuffer = await audioContextRef.current.decodeAudioData(arrayBuffer);
        setAudioBuffer(decodedBuffer);
      } catch (err) {
        console.error("Error decoding audio data", err);
        alert("无法解码音频文件，请确保格式正确。");
      }

      setAiResult({ loading: false, text: null });
    }
  };

  const handleTimeUpdate = (e: React.SyntheticEvent<HTMLMediaElement>) => {
    setCurrentTime(e.currentTarget.currentTime);
  };

  const handleSeek = (time: number) => {
    const media = document.getElementById('media-player') as HTMLMediaElement;
    if (media) {
      media.currentTime = time;
      setCurrentTime(time);
    }
  };

  const captureSnapshotAndAnalyze = async () => {
    setAiResult({ loading: true, text: null });
    
    try {
      let blob: Blob | null = null;
      const media = document.getElementById('media-player') as HTMLMediaElement;
      if (media && media.src) {
         const response = await fetch(media.src);
         blob = await response.blob();
      }

      if (blob) {
        const analysis = await analyzeAudioContent(blob);
        setAiResult({ loading: false, text: analysis });
      } else {
        setAiResult({ loading: false, text: "没有可用的媒体数据进行分析。" });
      }
    } catch (err) {
      console.error(err);
      setAiResult({ loading: false, text: "分析时发生错误。" });
    }
  };

  return (
    <div className="flex flex-col h-screen bg-slate-900 text-slate-200 font-sans overflow-hidden">
      
      {/* Header */}
      <header className="flex-none h-16 bg-slate-800 border-b border-slate-700 flex items-center justify-between px-6 shadow-md z-10">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded bg-gradient-to-br from-blue-500 to-cyan-400 flex items-center justify-center text-white font-bold text-lg">
            S
          </div>
          <h1 className="text-xl font-semibold tracking-wide text-white">Spectral<span className="text-blue-400">AI</span> 全景分析</h1>
        </div>
        
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 cursor-pointer bg-blue-600 hover:bg-blue-500 text-white text-sm px-4 py-2 rounded transition-colors shadow">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
            <span>导入音视频文件</span>
            <input 
              ref={fileInputRef}
              type="file" 
              accept="audio/*,video/*" 
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 flex overflow-hidden">
        
        {/* Sidebar Controls */}
        <aside className="w-72 bg-slate-800 border-r border-slate-700 p-4 overflow-y-auto flex flex-col gap-6 scrollbar-thin">
          
          {/* File Info */}
          <div className="flex flex-col gap-2">
             <h2 className="text-xs font-bold text-slate-400 uppercase tracking-wider">文件信息</h2>
             <div className="text-sm text-blue-300 break-all bg-slate-900/50 p-2 rounded border border-slate-700/50">
               {fileName || "请先上传文件"}
             </div>
             {audioBuffer && (
               <div className="text-[10px] text-slate-500 flex justify-between">
                 <span>时长: {audioBuffer.duration.toFixed(2)}s</span>
                 <span>采样率: {audioBuffer.sampleRate}Hz</span>
               </div>
             )}
          </div>

          {/* AI Analysis */}
          <div className="flex flex-col gap-2 p-3 bg-slate-900/50 rounded-lg border border-slate-700/50">
            <h2 className="text-xs font-bold text-blue-400 uppercase tracking-wider flex items-center gap-2">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
              Gemini AI 诊断
            </h2>
            <button
              onClick={captureSnapshotAndAnalyze}
              disabled={aiResult.loading || !fileName}
              className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs rounded shadow transition-colors"
            >
              {aiResult.loading ? '正在分析...' : '生成智能诊断报告'}
            </button>
            {aiResult.text && (
              <div className="mt-2 text-xs text-slate-300 p-2 bg-slate-950 rounded border border-slate-700 max-h-60 overflow-y-auto whitespace-pre-line leading-relaxed">
                {aiResult.text}
              </div>
            )}
          </div>

          {/* Frequency Settings */}
          <div className="flex flex-col gap-4">
             <h2 className="text-xs font-bold text-slate-400 uppercase tracking-wider">显示设置</h2>
             
             <div className="space-y-1">
               <div className="flex justify-between text-xs">
                 <span className="text-slate-400">频率范围 (Hz)</span>
                 <span className="text-blue-300">{settings.minFrequency} - {settings.maxFrequency}</span>
               </div>
               <div className="flex gap-2">
                 <input 
                   type="number" 
                   value={settings.minFrequency}
                   onChange={(e) => setSettings({...settings, minFrequency: Number(e.target.value)})}
                   className="w-1/2 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs"
                   placeholder="Min"
                 />
                 <input 
                   type="number" 
                   value={settings.maxFrequency}
                   onChange={(e) => setSettings({...settings, maxFrequency: Number(e.target.value)})}
                   className="w-1/2 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs"
                   placeholder="Max"
                 />
               </div>
             </div>

             <div className="space-y-1">
               <div className="flex justify-between text-xs">
                 <span className="text-slate-400">色彩强度 (Gain)</span>
                 <span className="text-blue-300">{settings.sensitivity.toFixed(1)}x</span>
               </div>
               <input 
                 type="range" 
                 min="0.5" 
                 max="10" 
                 step="0.1"
                 value={settings.sensitivity}
                 onChange={(e) => setSettings({...settings, sensitivity: Number(e.target.value)})}
                 className="w-full h-1 bg-slate-600 rounded-lg appearance-none cursor-pointer accent-blue-500"
               />
             </div>

             <div className="space-y-1">
               <span className="text-xs text-slate-400">FFT 精度 (分辨率)</span>
               <select 
                value={settings.fftSize}
                onChange={(e) => setSettings({...settings, fftSize: Number(e.target.value)})}
                className="w-full bg-slate-900 border border-slate-700 text-slate-300 text-xs rounded p-2 focus:ring-1 focus:ring-blue-500 outline-none"
               >
                 <option value="2048">2048 (标准)</option>
                 <option value="4096">4096 (高)</option>
                 <option value="8192">8192 (超高 - 推荐)</option>
                 <option value="16384">16384 (极致 - 较慢)</option>
               </select>
             </div>
          </div>
          
          <div className="p-3 bg-blue-900/20 rounded border border-blue-800/30 text-[10px] text-blue-300">
             提示: 点击右侧频谱图可快速定位播放进度。
             <br/>
             Y轴为时间(从下往上)，X轴为频率。
          </div>
        </aside>

        {/* Visualization Area */}
        <main className="flex-1 p-4 flex gap-4 relative flex-col">
          
          <div className="flex-1 flex gap-4 min-h-0">
             <div className="flex-1 flex flex-col gap-2 min-h-0">
                <StaticSpectrogram 
                  audioBuffer={audioBuffer}
                  settings={settings}
                  currentTime={currentTime}
                  onSeek={handleSeek}
                />
             </div>
  
             {/* Color Scale Legend with dB Markings */}
             <div className="w-16 flex flex-col items-center justify-between py-6 bg-slate-800 rounded-lg border border-slate-700 shadow-inner h-full shrink-0 pr-1">
               <div className="text-[10px] text-slate-400 font-bold mb-1">分贝 (dB)</div>
               <div className="flex-1 w-full flex">
                 {/* Legend Scale */}
                 <div className="w-2/5 flex flex-col justify-between text-[9px] text-slate-500 font-mono items-end pr-1 h-full">
                    <span>0</span>
                    <span>-20</span>
                    <span>-40</span>
                    <span>-60</span>
                    <span>-80</span>
                    <span>-100</span>
                 </div>
                 {/* Gradient Bar */}
                 <div className="flex-1 rounded border border-slate-600 relative">
                   <div 
                     className="absolute inset-0 w-full h-full"
                     style={{
                       background: `linear-gradient(to top, 
                         rgb(0,0,40) 0%, 
                         rgb(0,0,255) 20%, 
                         rgb(0,255,255) 40%, 
                         rgb(0,255,0) 60%, 
                         rgb(255,255,0) 80%, 
                         rgb(255,0,0) 100%)`
                     }}
                   />
                 </div>
               </div>
               <div className="text-[9px] text-slate-500 font-mono mt-2 uppercase tracking-tighter">强度</div>
             </div>
          </div>

          {/* Media Player Controls */}
          <div className="h-auto bg-slate-800 p-2 rounded border border-slate-700 shrink-0 bg-black flex justify-center">
              <video 
                id="media-player" 
                className="w-full max-h-32 object-contain" 
                controls 
                crossOrigin="anonymous"
                onTimeUpdate={handleTimeUpdate}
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
