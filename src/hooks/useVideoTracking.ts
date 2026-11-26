import { useCallback, useEffect, useRef, useState } from "react";
import { getVideoProgressFn, saveVideoProgressFn } from "@/lib/essentra.functions";

// ---------------------------------------------------------------------------
// Video watch tracking — brief item 7.
//
// Records unique watch segments (never counts re-watched spans twice), saves
// every 5 seconds and on pause/unmount/seek, and resumes from the exact saved
// position. All state lives on the server (academy_lesson_watch); localStorage
// is never used for progress.
// ---------------------------------------------------------------------------

type Segment = [number, number];

export type TrackedVideo = HTMLVideoElement | null;

const SAVE_INTERVAL_MS = 5000;
/** Segments closer than this are merged to keep the ranges list small. */
const MERGE_EPSILON = 0.75;

export function mergeSegments(existing: Segment[], next: Segment): Segment[] {
  const all = [...existing, next].sort((a, b) => a[0] - b[0]);
  const merged: Segment[] = [];
  for (const seg of all) {
    const last = merged.at(-1);
    if (last && seg[0] <= last[1] + MERGE_EPSILON) {
      last[1] = Math.max(last[1], seg[1]);
    } else {
      merged.push([...seg] as Segment);
    }
  }
  return merged;
}

export function totalWatched(ranges: Segment[]): number {
  return ranges.reduce((sum, [start, end]) => sum + (end - start), 0);
}

export function useVideoTracking(options: {
  lessonId: string;
  version?: number | undefined;
  /** Called once when the tracked unique coverage crosses the threshold. */
  onComplete?: (() => void) | undefined;
}) {
  const { lessonId, version, onComplete } = options;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rangesRef = useRef<Segment[]>([]);
  const durationRef = useRef(0);
  const lastTickRef = useRef<{ time: number; wall: number } | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const savingRef = useRef(false);
  const dirtyRef = useRef(false);
  const [resumePosition, setResumePosition] = useState<number | null>(null);
  const [percentWatched, setPercentWatched] = useState(0);

  // Load saved progress once per lesson.
  useEffect(() => {
    let active = true;
    rangesRef.current = [];
    durationRef.current = 0;
    lastTickRef.current = null;
    completedRef.current = false;
    setPercentWatched(0);
    void getVideoProgressFn({ data: { lessonId } })
      .then((result) => {
        if (!active) return;
        if (result.ok) {
          rangesRef.current = result.data.ranges ?? [];
          if (result.data.position > 0.5) setResumePosition(result.data.position);
          setPercentWatched(result.data.percentComplete);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [lessonId]);

  const computeWatched = useCallback(() => totalWatched(rangesRef.current), []);

  const persist = useCallback(async () => {
    const video = videoRef.current;
    if (!video || savingRef.current) return;
    savingRef.current = true;
    try {
      const ranges = rangesRef.current;
      const duration = durationRef.current || video.duration || 0;
      const watched = totalWatched(ranges);
      const result = await saveVideoProgressFn({
        data: {
          lessonId,
          ...(version ? { version } : {}),
          position: video.currentTime,
          duration,
          watchedSeconds: watched,
          ranges,
        },
      });
      if (result.ok && duration > 0 && watched / duration >= 0.9 && !completedRef.current) {
        completedRef.current = true;
        onComplete?.();
      }
    } catch {
      // Network hiccup — the next tick retries; position is kept client-side.
    } finally {
      savingRef.current = false;
    }
  }, [lessonId, version, onComplete]);

  // Sample the current playback position, extending/creating the segment.
  const sample = useCallback((wall: number) => {
    const video = videoRef.current;
    if (!video || video.paused || video.seeking || video.readyState < 2) return;
    const time = video.currentTime;
    if (time <= 0) return;
    const last = lastTickRef.current;
    if (last) {
      const wallDelta = (wall - last.wall) / 1000;
      const timeDelta = time - last.time;
      // Only record continuous forward playback (≤ 2s wall drift); seeks jump.
      if (timeDelta > 0 && timeDelta <= wallDelta + 1 && wallDelta < 3) {
        const before = rangesRef.current;
        rangesRef.current = mergeSegments(before, [last.time, time]);
        if (rangesRef.current !== before) dirtyRef.current = true;
      }
    }
    lastTickRef.current = { time, wall };
  }, []);

  // Periodic sampler + saver.
  useEffect(() => {
    const interval = window.setInterval(() => {
      const video = videoRef.current;
      if (!video) return;
      sample(performance.now());
      const duration = durationRef.current || video.duration || 0;
      if (duration > 0) {
        const pct = Math.min(100, Math.round((totalWatched(rangesRef.current) / duration) * 100));
        setPercentWatched(pct);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [sample]);

  // Save every 5s while playing.
  useEffect(() => {
    const interval = window.setInterval(() => {
      const video = videoRef.current;
      if (video && !video.paused && !video.seeking && dirtyRef.current) {
        dirtyRef.current = false;
        void persist();
      }
    }, SAVE_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [persist]);

  // Save on pause and on tab hide.
  useEffect(() => {
    const onPause = () => void persist();
    const onHide = () => {
      if (document.visibilityState === "hidden") void persist();
    };
    window.addEventListener("pause-proxy", onPause);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pause-proxy", onPause);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [persist]);

  // Save on unmount.
  useEffect(() => {
    return () => {
      const video = videoRef.current;
      if (video && rangesRef.current.length && !savingRef.current) {
        void persist();
      }
    };
  }, [persist]);

  const bind = useCallback(
    (video: TrackedVideo) => {
      videoRef.current = video;
      if (!video) return;
      const onLoaded = () => {
        durationRef.current = video.duration || 0;
        if (pendingSeekRef.current !== null) {
          try {
            video.currentTime = pendingSeekRef.current;
          } catch {
            /* seek before metadata */
          }
          pendingSeekRef.current = null;
        }
      };
      const onPlay = () => {
        lastTickRef.current = null;
      };
      const onSeeked = () => {
        lastTickRef.current = { time: video.currentTime, wall: performance.now() };
        void persist();
      };
      const onEnded = () => {
        const duration = video.duration || 0;
        if (duration > 0) {
          rangesRef.current = mergeSegments(rangesRef.current, [0, duration]);
        }
        void persist();
      };
      video.addEventListener("loadedmetadata", onLoaded);
      video.addEventListener("play", onPlay);
      video.addEventListener("seeked", onSeeked);
      video.addEventListener("ended", onEnded);
      // Resume from saved position once metadata is available.
      setResumePosition((pos) => {
        if (pos !== null && video.readyState >= 1) {
          try {
            video.currentTime = pos;
          } catch {
            pendingSeekRef.current = pos;
          }
          return null;
        }
        if (pos !== null) pendingSeekRef.current = pos;
        return pos;
      });
      return () => {
        video.removeEventListener("loadedmetadata", onLoaded);
        video.removeEventListener("play", onPlay);
        video.removeEventListener("seeked", onSeeked);
        video.removeEventListener("ended", onEnded);
      };
    },
    [],
  );

  return {
    bind,
    resumePosition,
    percentWatched,
    getWatchedSeconds: computeWatched,
    flush: persist,
  };
}