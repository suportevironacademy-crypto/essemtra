import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Play,
  Pause,
  Volume2,
  Volume1,
  VolumeX,
  RotateCcw,
  RotateCw,
  Maximize,
  Minimize,
  PictureInPicture2,
  Settings2,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { useVideoTracking } from "@/hooks/useVideoTracking";

// ---------------------------------------------------------------------------
// ESSENTRA video player — brief item 7 ("experiência Netflix").
// Custom controls over the native <video> element: play/pause, ±10s, volume,
// speed, seek bar with watch coverage, fullscreen, PiP, prev/next lesson.
// Watch tracking (unique segments, 5s autosave, exact resume) is handled by
// useVideoTracking.
// ---------------------------------------------------------------------------

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

function fmt(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}

export type PlayerNextLesson = {
  lessonId: string;
  title: string;
} | null;

export function VideoPlayer({
  src,
  lessonId,
  version,
  title,
  nextTitle,
  onEnded,
  onNext,
  onPrev,
  hasNext,
  hasPrev,
}: {
  src: string;
  lessonId: string;
  version?: number | undefined;
  title: string;
  nextTitle?: string | undefined;
  onEnded?: (() => void) | undefined;
  onNext?: (() => void) | undefined;
  onPrev?: (() => void) | undefined;
  hasNext: boolean;
  hasPrev: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hideTimer = useRef<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [autoplayNext, setAutoplayNext] = useState(true);

  const { bind, resumePosition, percentWatched } = useVideoTracking({
    lessonId,
    version,
  });

  // Wire tracking bind + local UI listeners.
  const attach = useCallback(
    (video: HTMLVideoElement | null) => {
      const unbind = bind(video);
      videoRef.current = video;
      if (!video) return;
      const onTime = () => setCurrent(video.currentTime);
      const onMeta = () => setDuration(video.duration || 0);
      const onProgress = () => {
        if (video.buffered.length > 0)
          setBuffered(video.buffered.end(video.buffered.length - 1));
      };
      const onPlayEvt = () => setPlaying(true);
      const onPauseEvt = () => setPlaying(false);
      const onEndedEvt = () => {
        setPlaying(false);
        if (onNext && autoplayNext) {
          setCountdown(5);
        } else {
          onEnded?.();
        }
      };
      video.addEventListener("timeupdate", onTime);
      video.addEventListener("loadedmetadata", onMeta);
      video.addEventListener("progress", onProgress);
      video.addEventListener("play", onPlayEvt);
      video.addEventListener("pause", onPauseEvt);
      video.addEventListener("ended", onEndedEvt);
      return () => {
        unbind?.();
        video.removeEventListener("timeupdate", onTime);
        video.removeEventListener("loadedmetadata", onMeta);
        video.removeEventListener("progress", onProgress);
        video.removeEventListener("play", onPlayEvt);
        video.removeEventListener("pause", onPauseEvt);
        video.removeEventListener("ended", onEndedEvt);
      };
    },
    [bind, onNext, autoplayNext, onEnded],
  );

  // Countdown → auto-advance.
  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      setCountdown(null);
      if (onNext) onNext();
      return;
    }
    const timer = window.setTimeout(() => setCountdown((c) => (c ?? 1) - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, onNext]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  }, []);

  const skip = useCallback((delta: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + delta));
  }, []);

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void container.requestFullscreen().catch(() => undefined);
  }, []);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement)
        await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      /* PiP unsupported */
    }
  }, []);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (playing && !speedOpen) setControlsVisible(false);
    }, 3000);
  }, [playing, speedOpen]);

  useEffect(() => {
    if (!playing) setControlsVisible(true);
  }, [playing]);

  const onSeek = (event: React.MouseEvent<HTMLDivElement>) => {
    const video = videoRef.current;
    if (!video || !duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    video.currentTime = ratio * duration;
  };

  return (
    <div
      ref={containerRef}
      className="group relative aspect-video w-full overflow-hidden rounded-xl border border-border bg-black select-none"
      onMouseMove={showControls}
      onMouseLeave={() => playing && setControlsVisible(false)}
    >
      <video
        ref={attach}
        src={src}
        className="h-full w-full"
        playsInline
        preload="metadata"
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
      />

      {/* Center play overlay when paused */}
      {!playing && countdown === null && (
        <button
          onClick={togglePlay}
          aria-label="Reproduzir"
          className="absolute inset-0 m-auto flex h-16 w-16 items-center justify-center rounded-full bg-primary/90 text-primary-foreground shadow-glow transition hover:scale-105"
        >
          <Play className="h-7 w-7 translate-x-0.5" />
        </button>
      )}

      {/* Autoplay countdown overlay */}
      {countdown !== null && onNext && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/80 px-6 text-center">
          <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
            Próxima aula em {countdown}
          </p>
          <p className="font-display text-xl font-bold text-white">{nextTitle ?? title}</p>
          <div className="flex gap-3">
            <button
              onClick={() => {
                setCountdown(null);
                onNext();
              }}
              className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-glow"
            >
              Assistir agora
            </button>
            <button
              onClick={() => setCountdown(null)}
              className="rounded-lg border border-white/20 px-5 py-2 text-sm text-white hover:bg-white/10"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Controls */}
      <div
        className={`absolute inset-x-0 bottom-0 z-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-4 pb-3 pt-8 transition-opacity duration-300 ${
          controlsVisible || !playing ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        {/* Seek bar */}
        <div
          className="group/bar relative h-4 cursor-pointer"
          onClick={onSeek}
          role="slider"
          aria-label="Barra de reprodução"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={duration ? Math.round((current / duration) * 100) : 0}
          tabIndex={0}
        >
          <div className="absolute top-1/2 h-1 w-full -translate-y-1/2 rounded-full bg-white/20">
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-white/30"
              style={{ width: duration ? `${(buffered / duration) * 100}%` : "0%" }}
            />
            {/* Unique-watch coverage */}
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-primary/60"
              style={{ width: `${percentWatched}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-primary"
              style={{ width: duration ? `${(current / duration) * 100}%` : "0%" }}
            />
          </div>
          <div
            className="absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-primary opacity-0 transition group-hover/bar:opacity-100"
            style={{ left: duration ? `${(current / duration) * 100}%` : "0%" }}
          />
        </div>

        <div className="mt-1 flex items-center gap-3 text-white">
          <button onClick={togglePlay} aria-label={playing ? "Pausar" : "Reproduzir"} className="hover:text-primary">
            {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
          </button>
          <button onClick={() => skip(-10)} aria-label="Retroceder 10 segundos" className="hover:text-primary">
            <RotateCcw className="h-5 w-5" />
          </button>
          <button onClick={() => skip(10)} aria-label="Avançar 10 segundos" className="hover:text-primary">
            <RotateCw className="h-5 w-5" />
          </button>

          <div className="group/vol flex items-center gap-1">
            <button
              onClick={() => {
                const video = videoRef.current;
                if (!video) return;
                video.muted = !video.muted;
                setMuted(video.muted);
              }}
              aria-label={muted ? "Ativar som" : "Silenciar"}
              className="hover:text-primary"
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-5 w-5" />
              ) : volume < 0.5 ? (
                <Volume1 className="h-5 w-5" />
              ) : (
                <Volume2 className="h-5 w-5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              aria-label="Volume"
              onChange={(e) => {
                const video = videoRef.current;
                const v = Number(e.target.value);
                if (!video) return;
                video.volume = v;
                video.muted = v === 0;
                setVolume(v);
                setMuted(v === 0);
              }}
              className="h-1 w-0 cursor-pointer opacity-0 transition-all duration-200 group-hover/vol:w-20 group-hover/vol:opacity-100 accent-[var(--primary)]"
            />
          </div>

          <span className="text-xs tabular-nums text-white/90">
            {fmt(current)} <span className="text-white/50">/ {fmt(duration)}</span>
          </span>

          <div className="ml-auto flex items-center gap-3">
            {onPrev && (
              <button
                onClick={onPrev}
                disabled={!hasPrev}
                aria-label="Aula anterior"
                className="hover:text-primary disabled:opacity-30"
              >
                <SkipBack className="h-4 w-4" />
              </button>
            )}
            {onNext && (
              <button
                onClick={onNext}
                disabled={!hasNext}
                aria-label="Próxima aula"
                className="hover:text-primary disabled:opacity-30"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            )}
            <div className="relative">
              <button
                onClick={() => setSpeedOpen((o) => !o)}
                aria-label="Velocidade de reprodução"
                className="flex items-center gap-1 text-xs font-semibold hover:text-primary"
              >
                <Settings2 className="h-4 w-4" />
                {speed}x
              </button>
              {speedOpen && (
                <div className="absolute bottom-8 right-0 z-20 rounded-lg border border-white/10 bg-black/95 py-1 shadow-xl">
                  {SPEEDS.map((s) => (
                    <button
                      key={s}
                      onClick={() => {
                        const video = videoRef.current;
                        if (!video) return;
                        video.playbackRate = s;
                        setSpeed(s);
                        setSpeedOpen(false);
                      }}
                      className={`block w-full px-4 py-1.5 text-left text-xs hover:bg-white/10 ${
                        s === speed ? "font-bold text-primary" : "text-white"
                      }`}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button onClick={togglePip} aria-label="Picture-in-Picture" className="hover:text-primary">
              <PictureInPicture2 className="h-4 w-4" />
            </button>
            <button onClick={toggleFullscreen} aria-label="Tela cheia" className="hover:text-primary">
              {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}