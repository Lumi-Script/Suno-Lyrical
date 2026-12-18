import { useCallback, useEffect, useRef, useState } from 'react';
import type { TrackItem } from '../types/library';

export type RepeatMode = 'off' | 'all' | 'one';

export interface AudioPlayerState {
  currentTrack: TrackItem | null;
  queue: TrackItem[];
  queueIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  error: string | null;
}

export function useAudioPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const [queue, setQueue] = useState<TrackItem[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [error, setError] = useState<string | null>(null);

  const currentTrack = queueIndex >= 0 && queueIndex < queue.length ? queue[queueIndex] : null;

  // Keep refs for event listeners
  const queueRef = useRef(queue);
  const queueIndexRef = useRef(queueIndex);
  const shuffleRef = useRef(shuffle);
  const repeatRef = useRef(repeatMode);

  queueRef.current = queue;
  queueIndexRef.current = queueIndex;
  shuffleRef.current = shuffle;
  repeatRef.current = repeatMode;

  const ensureAudio = useCallback(() => {
    if (!audioRef.current) {
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.volume = volume;
      audioRef.current = audio;
    }
    return audioRef.current;
  }, [volume]);

  const loadAndPlay = useCallback(
    async (track: TrackItem, autoPlay = true) => {
      const audio = ensureAudio();
      setError(null);
      setCurrentTime(0);
      setDuration(track.duration || 0);
      setIsBuffering(true);

      audio.src = track.audioUrl;
      audio.load();

      if (autoPlay) {
        try {
          await audio.play();
          setIsPlaying(true);
        } catch (err) {
          // Autoplay restriction or load abort
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setIsPlaying(false);
          if (err instanceof DOMException && err.name !== 'NotAllowedError') {
            setError('Unable to play this audio file.');
          }
        } finally {
          setIsBuffering(false);
        }
      } else {
        setIsPlaying(false);
        setIsBuffering(false);
      }
    },
    [ensureAudio]
  );

  const playTrack = useCallback(
    (track: TrackItem, newQueue?: TrackItem[], autoPlay = true) => {
      const targetQueue = newQueue && newQueue.length > 0 ? newQueue : [track];
      const idx = targetQueue.findIndex((t) => t.id === track.id);
      const resolvedIdx = idx >= 0 ? idx : 0;

      // If clicking the already loaded track, just toggle or ensure playing
      if (currentTrack && currentTrack.id === track.id && audioRef.current?.src) {
        setQueue(targetQueue);
        setQueueIndex(resolvedIdx);
        if (autoPlay && audioRef.current.paused) {
          audioRef.current.play().catch(() => {});
        }
        return;
      }

      setQueue(targetQueue);
      setQueueIndex(resolvedIdx);
      loadAndPlay(targetQueue[resolvedIdx], autoPlay);
    },
    [currentTrack, loadAndPlay]
  );

  const selectTrackWithoutPlay = useCallback(
    (track: TrackItem, newQueue?: TrackItem[]) => {
      const targetQueue = newQueue && newQueue.length > 0 ? newQueue : [track];
      const idx = targetQueue.findIndex((t) => t.id === track.id);
      const resolvedIdx = idx >= 0 ? idx : 0;
      setQueue(targetQueue);
      setQueueIndex(resolvedIdx);
      loadAndPlay(targetQueue[resolvedIdx], false);
    },
    [loadAndPlay]
  );

  const togglePlay = useCallback(async () => {
    const audio = ensureAudio();
    if (!currentTrack) return;

    if (!audio.src) {
      await loadAndPlay(currentTrack, true);
      return;
    }

    if (audio.paused) {
      try {
        await audio.play();
        setIsPlaying(true);
      } catch (err) {
        if (err instanceof DOMException && err.name !== 'AbortError') {
          setError('Playback failed.');
        }
      }
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [currentTrack, ensureAudio, loadAndPlay]);

  const seek = useCallback((timeSec: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const maxTime = Number.isFinite(audio.duration) ? audio.duration : duration;
    const clamped = Math.max(0, Math.min(maxTime || timeSec, timeSec));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  }, [duration]);

  const next = useCallback(() => {
    const q = queueRef.current;
    const idx = queueIndexRef.current;
    if (q.length === 0) return;

    let nextIdx: number;
    if (shuffleRef.current && q.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * q.length);
      } while (nextIdx === idx);
    } else if (idx + 1 < q.length) {
      nextIdx = idx + 1;
    } else if (repeatRef.current === 'all') {
      nextIdx = 0;
    } else {
      return;
    }

    setQueueIndex(nextIdx);
    loadAndPlay(q[nextIdx], true);
  }, [loadAndPlay]);

  const previous = useCallback(() => {
    const audio = audioRef.current;
    const q = queueRef.current;
    const idx = queueIndexRef.current;
    if (q.length === 0) return;

    // If > 3 seconds in, restart current track
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }

    const prevIdx = idx > 0 ? idx - 1 : repeatRef.current === 'all' ? q.length - 1 : 0;
    setQueueIndex(prevIdx);
    loadAndPlay(q[prevIdx], true);
  }, [loadAndPlay]);

  const setVolume = useCallback((val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    setVolumeState(clamped);
    if (clamped > 0 && isMuted) {
      setIsMuted(false);
    }
    if (audioRef.current) {
      audioRef.current.volume = clamped;
      audioRef.current.muted = false;
    }
  }, [isMuted]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const nextMuted = !prev;
      if (audioRef.current) {
        audioRef.current.muted = nextMuted;
      }
      return nextMuted;
    });
  }, []);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => {
      if (prev === 'off') return 'all';
      if (prev === 'all') return 'one';
      return 'off';
    });
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => !prev);
  }, []);

  // Attach native audio events
  useEffect(() => {
    const audio = ensureAudio();

    const onLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
      setIsBuffering(false);
    };

    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onWaiting = () => setIsBuffering(true);
    const onCanPlay = () => setIsBuffering(false);
    const onTimeUpdate = () => {
      if (audio.paused) {
        setCurrentTime(audio.currentTime);
      }
    };
    const onError = () => {
      setIsBuffering(false);
      setIsPlaying(false);
      setError('Could not decode or stream audio file.');
    };
    const onEnded = () => {
      if (repeatRef.current === 'one') {
        audio.currentTime = 0;
        audio.play().catch(() => {});
        return;
      }
      const q = queueRef.current;
      const idx = queueIndexRef.current;
      if (shuffleRef.current && q.length > 1) {
        next();
      } else if (idx + 1 < q.length || repeatRef.current === 'all') {
        next();
      } else {
        setIsPlaying(false);
      }
    };

    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('error', onError);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('ended', onEnded);
    };
  }, [ensureAudio, next]);

  // High-frequency 60/120fps playback clock for smooth syllable karaoke fill
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const tick = () => {
      const audio = audioRef.current;
      if (audio) {
        setCurrentTime(audio.currentTime);
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isPlaying]);

  return {
    currentTrack,
    queue,
    queueIndex,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    volume,
    isMuted,
    shuffle,
    repeatMode,
    error,
    playTrack,
    selectTrackWithoutPlay,
    togglePlay,
    seek,
    next,
    previous,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeatMode,
  };
}
