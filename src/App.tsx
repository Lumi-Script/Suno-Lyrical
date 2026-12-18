import { useEffect, useMemo, useState } from 'react';
import { AlbumPanel } from './components/AlbumPanel';
import { LibrarySidebar } from './components/LibrarySidebar';
import { LyricsStage } from './components/LyricsStage';
import { PlayerBar } from './components/PlayerBar';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { useMusicLibrary } from './hooks/useMusicLibrary';
import { useTrackLyrics } from './hooks/useTrackLyrics';
import { DEFAULT_PALETTE, extractCoverPalette } from './utils/colorExtract';

export function App() {
  const { manifest, isScanning, rescan } = useMusicLibrary();
  const player = useAudioPlayer();
  const { lyrics, isLoading: isLoadingLyrics, error: lyricsError } = useTrackLyrics(
    player.currentTrack
  );

  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Auto-select initial album & cue a track with timed lyrics on first load
  useEffect(() => {
    if (manifest.albums.length === 0) return;

    const currentStillExists = selectedAlbumId
      ? manifest.albums.some((a) => a.id === selectedAlbumId)
      : false;

    if (!currentStillExists) {
      const preferredAlbum =
        manifest.albums.find((a) => a.tracks.some((t) => t.hasLyrics && t.duration > 60)) ??
        manifest.albums.find((a) => a.lyricsCount > 0) ??
        manifest.albums[0];

      setSelectedAlbumId(preferredAlbum.id);

      if (!player.currentTrack && preferredAlbum.tracks.length > 0) {
        const firstTrack =
          preferredAlbum.tracks.find((t) => t.hasLyrics) ?? preferredAlbum.tracks[0];
        player.selectTrackWithoutPlay(firstTrack, preferredAlbum.tracks);
      }
    }
  }, [manifest.albums, selectedAlbumId, player.currentTrack, player.selectTrackWithoutPlay]);

  const selectedAlbum = useMemo(
    () => manifest.albums.find((a) => a.id === selectedAlbumId) ?? manifest.albums[0] ?? null,
    [manifest.albums, selectedAlbumId]
  );

  const activeCoverUrl = player.currentTrack?.coverUrl ?? selectedAlbum?.coverUrl ?? null;

  // Extract dynamic ambient palette from Cover.*
  useEffect(() => {
    let cancelled = false;

    extractCoverPalette(activeCoverUrl).then((palette) => {
      if (cancelled) return;
      const root = document.documentElement;
      root.style.setProperty('--bg-primary', palette.primary);
      root.style.setProperty('--bg-secondary', palette.secondary);
      root.style.setProperty('--bg-accent', palette.accent);
    });

    return () => {
      cancelled = true;
    };
  }, [activeCoverUrl]);

  // Ensure sensible fallback palette on initial render
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--bg-primary', DEFAULT_PALETTE.primary);
    root.style.setProperty('--bg-secondary', DEFAULT_PALETTE.secondary);
    root.style.setProperty('--bg-accent', DEFAULT_PALETTE.accent);
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        player.togglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        player.seek(player.currentTime + 5);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        player.seek(Math.max(0, player.currentTime - 5));
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        player.setVolume(player.volume + 0.05);
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        player.setVolume(player.volume - 0.05);
      } else if (e.key === 'm' || e.key === 'M') {
        player.toggleMute();
      } else if (e.key === 'n' || e.key === 'N') {
        player.next();
      } else if (e.key === 'p' || e.key === 'P') {
        player.previous();
      } else if (e.key === 'l' || e.key === 'L') {
        setCinemaMode((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [player]);

  const handleToggleCinema = () => {
    setCinemaMode((prev) => {
      const nextMode = !prev;
      setSidebarCollapsed(nextMode);
      return nextMode;
    });
  };

  return (
    <div className="app-shell">
      <div className="ambient-backdrop" aria-hidden="true" />
      <div className="ambient-vignette" aria-hidden="true" />

      <div className={`app-workspace ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
        <LibrarySidebar
          albums={manifest.albums}
          totalTracks={manifest.totalTracks}
          selectedAlbumId={selectedAlbum?.id ?? null}
          playingAlbumId={player.currentTrack?.albumId ?? null}
          isScanning={isScanning}
          onSelectAlbum={(album) => setSelectedAlbumId(album.id)}
          onRescan={rescan}
        />

        <main className={`main-stage ${cinemaMode ? 'cinema-mode' : ''}`}>
          <AlbumPanel
            album={selectedAlbum}
            currentTrack={player.currentTrack}
            isPlaying={player.isPlaying}
            onPlayTrack={(track, tracks) => player.playTrack(track, tracks, true)}
            onTogglePlay={player.togglePlay}
          />

          <LyricsStage
            track={player.currentTrack}
            lyrics={lyrics}
            isLoadingLyrics={isLoadingLyrics}
            lyricsError={lyricsError}
            currentTime={player.currentTime}
            isPlaying={player.isPlaying}
            cinemaMode={cinemaMode}
            sidebarCollapsed={sidebarCollapsed}
            onToggleCinemaMode={handleToggleCinema}
            onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
            onSeek={player.seek}
          />
        </main>
      </div>

      <PlayerBar
        track={player.currentTrack}
        isPlaying={player.isPlaying}
        isBuffering={player.isBuffering}
        currentTime={player.currentTime}
        duration={player.duration}
        volume={player.volume}
        isMuted={player.isMuted}
        shuffle={player.shuffle}
        repeatMode={player.repeatMode}
        cinemaMode={cinemaMode}
        onTogglePlay={player.togglePlay}
        onNext={player.next}
        onPrevious={player.previous}
        onSeek={player.seek}
        onVolumeChange={player.setVolume}
        onToggleMute={player.toggleMute}
        onToggleShuffle={player.toggleShuffle}
        onCycleRepeat={player.cycleRepeatMode}
        onToggleCinemaMode={handleToggleCinema}
        onSelectPlayingAlbum={() => {
          if (player.currentTrack) {
            setSelectedAlbumId(player.currentTrack.albumId);
            setCinemaMode(false);
          }
        }}
      />
    </div>
  );
}

export default App;
