import { Disc3, Pause, Play } from 'lucide-react';
import type { AlbumItem, TrackItem } from '../types/library';
import { formatTime, formatTotalDuration } from '../utils/formatTime';
import { CoverArt } from './CoverArt';

interface AlbumPanelProps {
  album: AlbumItem | null;
  currentTrack: TrackItem | null;
  isPlaying: boolean;
  onPlayTrack: (track: TrackItem, albumTracks: TrackItem[]) => void;
  onTogglePlay: () => void;
}

export function AlbumPanel({
  album,
  currentTrack,
  isPlaying,
  onPlayTrack,
  onTogglePlay,
}: AlbumPanelProps) {
  if (!album) {
    return (
      <section className="album-panel glass-panel">
        <div className="lyrics-empty-state">
          <Disc3 size={38} strokeWidth={1.4} style={{ opacity: 0.45 }} />
          <p className="lyrics-empty-desc">Select an album from the library to explore its tracks.</p>
        </div>
      </section>
    );
  }

  const isCurrentAlbum = currentTrack?.albumId === album.id;

  const handleAlbumPlayToggle = () => {
    if (isCurrentAlbum) {
      onTogglePlay();
    } else if (album.tracks.length > 0) {
      onPlayTrack(album.tracks[0], album.tracks);
    }
  };

  return (
    <section className="album-panel glass-panel" aria-label={`Album: ${album.title}`}>
      <div className="album-hero">
        <CoverArt
          src={album.coverUrl}
          alt={`${album.title} cover art`}
          className={`album-hero-cover ${isCurrentAlbum && isPlaying ? 'is-playing' : ''}`}
          glow={isCurrentAlbum && isPlaying}
        />

        <span className="album-artist-chip">{album.albumArtist}</span>
        <h2 className="album-hero-title">{album.title}</h2>
        <div className="album-hero-stats">
          {album.year ? `${album.year} · ` : ''}
          {album.tracks.length} {album.tracks.length === 1 ? 'track' : 'tracks'} ·{' '}
          {formatTotalDuration(album.totalDuration)}
        </div>

        <div className="album-hero-actions">
          <button
            type="button"
            className="primary-pill-btn"
            onClick={handleAlbumPlayToggle}
            disabled={album.tracks.length === 0}
          >
            {isCurrentAlbum && isPlaying ? (
              <>
                <Pause size={15} fill="currentColor" />
                Pause
              </>
            ) : (
              <>
                <Play size={15} fill="currentColor" />
                {isCurrentAlbum ? 'Resume' : 'Play Album'}
              </>
            )}
          </button>
        </div>
      </div>

      <div className="tracklist-scroll" role="list">
        {album.tracks.map((track, idx) => {
          const isActive = currentTrack?.id === track.id;
          const displayNum = track.trackNumber ?? idx + 1;

          return (
            <button
              key={track.id}
              type="button"
              role="listitem"
              className={`track-row ${isActive ? 'active' : ''}`}
              onClick={() => {
                if (isActive) onTogglePlay();
                else onPlayTrack(track, album.tracks);
              }}
            >
              <span className="track-num">
                {isActive ? (
                  <span className={`eq-bars ${!isPlaying ? 'paused' : ''}`}>
                    <span />
                    <span />
                    <span />
                  </span>
                ) : (
                  displayNum
                )}
              </span>

              <div className="track-info">
                <div className="track-name">{track.title}</div>
                <div className="track-sub">
                  <span>{track.artist}</span>
                  {track.hasLyrics && <span className="synced-badge">Synced</span>}
                </div>
              </div>

              <span className="track-dur">{formatTime(track.duration)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
