
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { SpectrogramSettings } from '../types';
import { PALETTE } from '../utils/colorMap';

interface SpectrogramProps {
  settings: SpectrogramSettings;
  isPlaying: boolean;
  audioElementId: string;
  setAudioContextRef: (ctx: AudioContext | null) => void;
}

export const Spectrogram: React.FC<SpectrogramProps> = ({
  settings,
  isPlaying,
  audioElementId,
  setAudioContextRef
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const animationFrameRef = useRef<number>();
  const tempCanvasRef = useRef<HTMLCanvasElement | null>(null); // For scrolling effect
  
  const [dimensions, setDimensions] = useState({ width: 800, height: 400 });

  // Initialize Audio Context
  useEffect(() => {
    const initAudio = async () => {
      if (audioContextRef.current) return;
      
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      // Pass an empty options object to satisfy TypeScript constructor requirements
      const ctx = new AudioContextClass({});
      audioContextRef.current = ctx;
      setAudioContextRef(ctx);

      const analyser = ctx.createAnalyser();
      analyser.fftSize = settings.fftSize;
      analyser.smoothingTimeConstant = settings.smoothingTimeConstant;
      analyserRef.current = analyser;

      // Connect to the audio element immediately if possible
      const audioElement = document.getElementById(audioElementId) as HTMLMediaElement;
      if (audioElement) {
        try {
          // Check if source already exists to avoid errors on re-renders
          if (!sourceNodeRef.current) {
            const source = ctx.createMediaElementSource(audioElement);
            source.connect(analyser);
            analyser.connect(ctx.destination); // Hear the output
            sourceNodeRef.current = source;
          }
        } catch (e) {
          console.warn("MediaElementSource connection issue:", e);
        }
      }
    };

    initAudio();
  }, [audioElementId, setAudioContextRef, settings.fftSize, settings.smoothingTimeConstant]);

  // Handle Resize
  useEffect(() => {
    const handleResize = () => {
      if (containerRef.current) {
        setDimensions({
          width: containerRef.current.clientWidth,
          height: containerRef.current.clientHeight,
        });
      }
    };
    window.addEventListener('resize', handleResize);
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Handle Playback State
  useEffect(() => {
    if (isPlaying && audioContextRef.current?.state === 'suspended') {
      audioContextRef.current.resume();
    }
  }, [isPlaying]);

  // Update Analyser Settings dynamically
  useEffect(() => {
    if (analyserRef.current) {
      analyserRef.current.fftSize = settings.fftSize;
      analyserRef.current.smoothingTimeConstant = settings.smoothingTimeConstant;
    }
  }, [settings.fftSize, settings.smoothingTimeConstant]);


  // Drawing Loop
  const draw = useCallback(() => {
    if (!canvasRef.current || !analyserRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    // Create temp canvas for scrolling if not exists or size changed
    if (!tempCanvasRef.current || tempCanvasRef.current.width !== canvas.width || tempCanvasRef.current.height !== canvas.height) {
      tempCanvasRef.current = document.createElement('canvas');
      tempCanvasRef.current.width = canvas.width;
      tempCanvasRef.current.height = canvas.height;
    }
    const tempCtx = tempCanvasRef.current.getContext('2d');
    if (!tempCtx) return;

    const bufferLength = analyserRef.current.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    analyserRef.current.getByteFrequencyData(dataArray);

    // Scroll Logic:
    // 1. Draw current canvas to temp canvas, shifted up by 'speed' pixels
    tempCtx.drawImage(canvas, 0, -settings.speed);
    
    // 2. Generate the new row(s) of pixels at the bottom
    const imgData = tempCtx.createImageData(canvas.width, settings.speed);
    
    // Determine the frequency range to display
    // Nyquist frequency is sampleRate / 2
    const sampleRate = audioContextRef.current?.sampleRate || 44100;
    const nyquist = sampleRate / 2;
    
    // Calculate start and end indices for the dataArray based on min/max Hz settings
    const hzPerBin = nyquist / bufferLength;
    const startIndex = Math.floor(settings.minFrequency / hzPerBin);
    const endIndex = Math.min(Math.floor(settings.maxFrequency / hzPerBin), bufferLength - 1);
    const displayBinCount = endIndex - startIndex;

    // We need to map 'displayBinCount' bins to 'canvas.width' pixels
    for (let x = 0; x < canvas.width; x++) {
      // Map x pixel to frequency bin index
      const binIndex = startIndex + Math.floor((x / canvas.width) * displayBinCount);
      
      let value = dataArray[binIndex] || 0;
      
      // Apply sensitivity gain
      value = Math.min(255, value * settings.sensitivity);

      // Get color from palette
      const offset = value * 4;
      const r = PALETTE[offset];
      const g = PALETTE[offset + 1];
      const b = PALETTE[offset + 2];
      const a = 255;

      // Fill the vertical slice for the scroll speed
      for (let y = 0; y < settings.speed; y++) {
        const pixelIndex = (y * canvas.width + x) * 4;
        imgData.data[pixelIndex] = r;
        imgData.data[pixelIndex + 1] = g;
        imgData.data[pixelIndex + 2] = b;
        imgData.data[pixelIndex + 3] = a;
      }
    }

    // 3. Put the new row at the bottom of the temp canvas
    tempCtx.putImageData(imgData, 0, canvas.height - settings.speed);

    // 4. Draw temp canvas back to main canvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(tempCanvasRef.current, 0, 0);

    animationFrameRef.current = requestAnimationFrame(draw);
  }, [settings]);

  useEffect(() => {
    if (isPlaying) {
      animationFrameRef.current = requestAnimationFrame(draw);
    } else {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    }
    return () => {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    };
  }, [isPlaying, draw]);


  return (
    <div ref={containerRef} className="relative w-full h-full bg-slate-950 rounded-lg overflow-hidden shadow-inner border border-slate-700">
      <canvas 
        ref={canvasRef} 
        width={dimensions.width} 
        height={dimensions.height} 
        className="block w-full h-full"
      />
      
      {/* Simple Y-Axis overlay (Time) */}
      <div className="absolute left-0 top-0 bottom-0 w-8 flex flex-col justify-between text-[10px] text-slate-400 font-mono pointer-events-none p-1 bg-black/20">
        <span>0s</span>
        <span>-2s</span>
        <span>-5s</span>
      </div>

      {/* Simple X-Axis overlay (Hz) */}
      <div className="absolute left-8 right-0 bottom-0 h-6 flex justify-between px-2 text-[10px] text-slate-400 font-mono pointer-events-none bg-black/40 items-center">
        <span>{settings.minFrequency}Hz</span>
        <span>{Math.round((settings.maxFrequency - settings.minFrequency)/4 + settings.minFrequency)}Hz</span>
        <span>{Math.round((settings.maxFrequency - settings.minFrequency)/2 + settings.minFrequency)}Hz</span>
        <span>{Math.round((settings.maxFrequency - settings.minFrequency)*0.75 + settings.minFrequency)}Hz</span>
        <span>{settings.maxFrequency}Hz</span>
      </div>
    </div>
  );
};
