import { useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { TrackItem } from '../types/library';
import type { RepeatMode } from '../hooks/useAudioPlayer';
import { formatTime } from '../utils/formatTime';
import { CoverArt } from './CoverArt';

interface PlayerBarProps {
  track: TrackItem | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  cinemaMode: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeek: (timeSec: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleCinemaMode: () => void;
  onSelectPlayingAlbum: () => void;
}

export function PlayerBar({
  track,
  isPlaying,
  isBuffering,
  currentTime,
  duration,
  volume,
  isMuted,
  shuffle,
  repeatMode,
  cinemaMode,
  onTogglePlay,
  onNext,
  onPrevious,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleCinemaMode,
  onSelectPlayingAlbum,
}: PlayerBarProps) {
  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState<number>(0);

  const safeDuration = duration > 0 ? duration : track?.duration || 0;
  const progressPct = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0;

  const getScrubPosition = (e: MouseEvent<HTMLDivElement>) => {
    const el = scrubberRef.current;
    if (!el || safeDuration <= 0) return null;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    return { ratio, time: ratio * safeDuration };
  };

  const handleScrubClick = (e: MouseEvent<HTMLDivElement>) => {
    const pos = getScrubPosition(e);
    if (pos) onSeek(pos.time);
  };

  const handleScrubMove = (e: MouseEvent<HTMLDivElement>) => {
    const pos = getScrubPosition(e);
    if (pos) {
      setHoverTime(pos.time);
      setHoverPct(pos.ratio * 100);
    }
  };

  return (
    <footer className="player-dock">
      <div className="player-bar">
        <div
          className="player-track"
          onClick={onSelectPlayingAlbum}
          style={{ cursor: track ? 'pointer' : 'default' }}
        >
          <CoverArt
            src={track?.coverUrl ?? null}
            alt={track?.album ?? 'No track'}
            size={48}
          />
          <div className="player-track-meta">
            <div className="player-track-title">
              {track ? track.title : 'Nothing playing'}
            </div>
            <div className="player-track-artist">
              {track ? `${track.artist} · ${track.albumArtist}` : 'Select an album to listen'}
            </div>
          </div>
        </div>

        <div className="player-center">
          <div className="transport-buttons">
            <button
              type="button"
              className={`icon-btn ${shuffle ? 'active' : ''}`}
              onClick={onToggleShuffle}
              title="Shuffle"
              aria-label="Toggle shuffle"
              disabled={!track}
            >
              <Shuffle size={15} />
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={onPrevious}
              title="Previous (P)"
              aria-label="Previous track"
              disabled={!track}
            >
              <SkipBack size={18} fill="currentColor" />
            </button>

            <button
              type="button"
              className="play-toggle-btn"
              onClick={onTogglePlay}
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              disabled={!track}
            >
              {isPlaying && !isBuffering ? (
                <Pause size={19} fill="currentColor" />
              ) : (
                <Play size={19} fill="currentColor" style={{ marginLeft: 2 }} />
              )}
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={onNext}
              title="Next (N)"
              aria-label="Next track"
              disabled={!track}
            >
              <SkipForward size={18} fill="currentColor" />
            </button>

            <button
              type="button"
              className={`icon-btn ${repeatMode !== 'off' ? 'active' : ''}`}
              onClick={onCycleRepeat}
              title={`Repeat: ${repeatMode}`}
              aria-label="Cycle repeat mode"
              disabled={!track}
            >
              {repeatMode === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
            </button>
          </div>

          <div className="scrubber-row">
            <span className="time-label">{formatTime(currentTime)}</span>

            <div
              ref={scrubberRef}
              className="scrubber-track"
              onClick={handleScrubClick}
              onMouseMove={handleScrubMove}
              onMouseLeave={() => setHoverTime(null)}
              role="slider"
              aria-label="Seek timeline"
              aria-valuemin={0}
              aria-valuemax={Math.round(safeDuration)}
              aria-valuenow={Math.round(currentTime)}
              tabIndex={0}
            >
              {hoverTime !== null && (
                <div
                  className="scrubber-tooltip"
                  style={{ left: `${hoverPct}%` }}
                >
                  {formatTime(hoverTime)}
                </div>
              )}
              <div className="scrubber-rail">
                <div
                  className="scrubber-fill"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <span className="time-label right">{formatTime(safeDuration)}</span>
          </div>
        </div>

        <div className="player-right">
          <button
            type="button"
            className={`icon-btn ${cinemaMode ? 'active' : ''}`}
            onClick={onToggleCinemaMode}
            title="Cinema lyrics focus (L)"
            aria-label="Toggle cinema mode"
          >
            {cinemaMode ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>

          <div className="volume-group">
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleMute}
              title={isMuted ? 'Unmute (M)' : 'Mute (M)'}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <input
              type="range"
              className="volume-slider"
              min={0}
              max={1}
              step={0.01}
              value={isMuted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number.parseFloat(e.target.value))}
              aria-label="Volume"
            />
          </div>
        </div>
      </div>
    </footer>
  );
}
