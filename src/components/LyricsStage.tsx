import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  AlignLeft,
  ArrowDown,
  Maximize2,
  Minimize2,
  Music,
  PanelLeft,
  Sparkles,
} from 'lucide-react';
import type { TrackItem } from '../types/library';
import {
  findActiveLineIndex,
  getInterludeState,
  type ParsedLyrics,
} from '../utils/parseLyrics';
import { CoverArt } from './CoverArt';

interface LyricsStageProps {
  track: TrackItem | null;
  lyrics: ParsedLyrics;
  isLoadingLyrics: boolean;
  lyricsError: string | null;
  currentTime: number;
  isPlaying: boolean;
  cinemaMode: boolean;
  sidebarCollapsed: boolean;
  onToggleCinemaMode: () => void;
  onToggleSidebar: () => void;
  onSeek: (timeSec: number) => void;
}

export function LyricsStage({
  track,
  lyrics,
  isLoadingLyrics,
  lyricsError,
  currentTime,
  isPlaying,
  cinemaMode,
  sidebarCollapsed,
  onToggleCinemaMode,
  onToggleSidebar,
  onSeek,
}: LyricsStageProps) {
  const [karaokeMode, setKaraokeMode] = useState(true);
  const [offsetSec, setOffsetSec] = useState(0);
  const [userScrolled, setUserScrolled] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const autoScrollResetTimer = useRef<number | null>(null);
  const programmaticScrollUntil = useRef<number>(0);

  const effectiveTime = currentTime + offsetSec;

  const activeLineIndex = useMemo(
    () => findActiveLineIndex(lyrics.lines, effectiveTime),
    [lyrics.lines, effectiveTime]
  );

  const interlude = useMemo(
    () => getInterludeState(lyrics.lines, effectiveTime),
    [lyrics.lines, effectiveTime]
  );

  const scrollToLine = useCallback((lineIndex: number, behavior: ScrollBehavior = 'smooth') => {
    const viewport = viewportRef.current;
    const lineEl = lineRefs.current.get(lineIndex);
    if (!viewport || !lineEl) return;

    const targetTop =
      lineEl.offsetTop - viewport.clientHeight * 0.38 + lineEl.clientHeight * 0.5;

    programmaticScrollUntil.current = performance.now() + 650;
    viewport.scrollTo({
      top: Math.max(0, targetTop),
      behavior,
    });
  }, []);

  // Reset scroll state when switching tracks
  useEffect(() => {
    setUserScrolled(false);
    setOffsetSec(0);
    if (viewportRef.current) {
      programmaticScrollUntil.current = performance.now() + 400;
      viewportRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [track?.id]);

  // Smoothly keep active line centered when auto-sync is engaged
  useEffect(() => {
    if (userScrolled) return;
    if (activeLineIndex >= 0) {
      scrollToLine(activeLineIndex, 'smooth');
    } else if (interlude && interlude.nextLineIndex >= 0) {
      scrollToLine(interlude.nextLineIndex, 'smooth');
    }
  }, [activeLineIndex, interlude?.nextLineIndex, userScrolled, scrollToLine]);

  const handleViewportScroll = useCallback(() => {
    if (performance.now() < programmaticScrollUntil.current) return;
    if (!isPlaying) return;

    setUserScrolled(true);
    if (autoScrollResetTimer.current !== null) {
      window.clearTimeout(autoScrollResetTimer.current);
    }
    autoScrollResetTimer.current = window.setTimeout(() => {
      setUserScrolled(false);
    }, 5500);
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      if (autoScrollResetTimer.current !== null) {
        window.clearTimeout(autoScrollResetTimer.current);
      }
    };
  }, []);

  const handleResyncNow = () => {
    setUserScrolled(false);
    const targetIdx =
      activeLineIndex >= 0
        ? activeLineIndex
        : interlude
          ? interlude.nextLineIndex
          : 0;
    scrollToLine(targetIdx, 'smooth');
  };

  const nudgeOffset = (delta: number) => {
    setOffsetSec((prev) => Math.round((prev + delta) * 100) / 100);
  };

  const expectedJsonName = track
    ? `${track.filename.replace(/\.[^.]+$/, '')}.json`
    : 'songname.json';

  return (
    <section className="lyrics-stage glass-panel" aria-label="Timed Lyrics">
      <div className="lyrics-topbar">
        <div className="lyrics-topbar-left">
          <button
            type="button"
            className={`icon-btn ${!sidebarCollapsed ? 'active' : ''}`}
            onClick={onToggleSidebar}
            title={sidebarCollapsed ? 'Show library sidebar' : 'Hide library sidebar'}
            aria-label="Toggle library sidebar"
          >
            <PanelLeft size={16} />
          </button>

          {track && (
            <>
              <CoverArt src={track.coverUrl} alt={track.album} size={36} />
              <div className="lyrics-now-meta">
                <div className="lyrics-now-title">{track.title}</div>
                <div className="lyrics-now-sub">
                  {track.artist} · {track.album}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="lyrics-topbar-actions">
          {lyrics.lines.length > 0 && (
            <>
              <div
                className="offset-control"
                title="Fine-tune lyrics timing offset (click value to reset)"
              >
                <button
                  type="button"
                  className="offset-btn"
                  onClick={() => nudgeOffset(-0.05)}
                  aria-label="Delay lyrics by 50 milliseconds"
                >
                  −
                </button>
                <span
                  className="offset-value"
                  onClick={() => setOffsetSec(0)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setOffsetSec(0);
                  }}
                >
                  {offsetSec >= 0 ? `+${offsetSec.toFixed(2)}s` : `${offsetSec.toFixed(2)}s`}
                </span>
                <button
                  type="button"
                  className="offset-btn"
                  onClick={() => nudgeOffset(0.05)}
                  aria-label="Advance lyrics by 50 milliseconds"
                >
                  +
                </button>
              </div>

              {lyrics.hasSyllableTiming && (
                <button
                  type="button"
                  className={`icon-btn ${karaokeMode ? 'active' : ''}`}
                  onClick={() => setKaraokeMode((prev) => !prev)}
                  title={
                    karaokeMode
                      ? 'Syllable karaoke sync (click for line mode)'
                      : 'Line sync (click for syllable karaoke)'
                  }
                  aria-label="Toggle syllable karaoke mode"
                >
                  {karaokeMode ? <Sparkles size={16} /> : <AlignLeft size={16} />}
                </button>
              )}
            </>
          )}

          <button
            type="button"
            className={`icon-btn ${cinemaMode ? 'active' : ''}`}
            onClick={onToggleCinemaMode}
            title={cinemaMode ? 'Exit cinema focus (L)' : 'Cinema focus mode (L)'}
            aria-label="Toggle cinema mode"
          >
            {cinemaMode ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>

      {!track ? (
        <div className="lyrics-empty-state">
          <Music size={42} strokeWidth={1.4} style={{ opacity: 0.45 }} />
          <h2 className="lyrics-empty-title">Choose a song to begin</h2>
          <p className="lyrics-empty-desc">
            Select an album sorted by album artist on the left and press play to watch
            syllable-synced timed lyrics flow in real time.
          </p>
        </div>
      ) : isLoadingLyrics ? (
        <div className="lyrics-empty-state">
          <p className="lyrics-empty-desc">Loading timed lyrics…</p>
        </div>
      ) : lyrics.lines.length === 0 ? (
        <div className="lyrics-empty-state">
          <CoverArt
            src={track.coverUrl}
            alt={track.album}
            size={188}
            glow={isPlaying}
          />
          <h2 className="lyrics-empty-title" style={{ marginTop: 8 }}>
            {track.title}
          </h2>
          <p className="lyrics-empty-desc">
            {lyricsError ?? (
              <>
                No timed lyrics found for this track. Place{' '}
                <span className="lyrics-empty-code">{expectedJsonName}</span> in the same
                album folder for live synced lyrics.
              </>
            )}
          </p>
        </div>
      ) : (
        <>
          <div
            ref={viewportRef}
            className="lyrics-viewport"
            onScroll={handleViewportScroll}
          >
            <div className="lyrics-track-inner">
              {lyrics.lines.map((line, index) => {
                const isActive = index === activeLineIndex;
                const isPast =
                  activeLineIndex >= 0
                    ? index < activeLineIndex
                    : effectiveTime > line.end_s;
                const showInterludeBefore =
                  interlude?.active && interlude.nextLineIndex === index;

                return (
                  <div key={line.id}>
                    {showInterludeBefore && (
                      <div className="interlude-dots" aria-label="Instrumental interlude">
                        {[0, 1, 2].map((dotIdx) => {
                          const threshold = (dotIdx + 1) / 3.4;
                          const lit = (interlude?.progress ?? 0) >= threshold * 0.72;
                          return (
                            <span
                              key={dotIdx}
                              className={`interlude-dot ${lit ? 'lit' : ''}`}
                            />
                          );
                        })}
                      </div>
                    )}

                    {line.section && (
                      <div className="lyric-section-tag">{line.section}</div>
                    )}

                    <button
                      ref={(el) => {
                        if (el) lineRefs.current.set(index, el);
                        else lineRefs.current.delete(index);
                      }}
                      type="button"
                      className={[
                        'lyric-line',
                        isActive ? 'active' : isPast ? 'past' : 'upcoming',
                        karaokeMode && lyrics.hasSyllableTiming
                          ? 'karaoke-mode'
                          : 'line-mode',
                        line.stanzaBreakBefore && !line.section ? 'stanza-gap' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => {
                        setUserScrolled(false);
                        onSeek(Math.max(0, line.start_s));
                      }}
                    >
                      {isActive && karaokeMode && lyrics.hasSyllableTiming
                        ? line.wordGroups.map((group, gIdx) => (
                            <span key={gIdx}>
                              {group.hasLeadingSpace ? ' ' : ''}
                              <span className="lyric-word-group">
                                {group.syllables.map((syl, sIdx) => {
                                  const dur = Math.max(0.025, syl.end_s - syl.start_s);
                                  let pct = 0;
                                  if (effectiveTime >= syl.end_s) pct = 100;
                                  else if (effectiveTime > syl.start_s) {
                                    pct = ((effectiveTime - syl.start_s) / dur) * 100;
                                  }
                                  const singing = pct > 0 && pct < 100;
                                  return (
                                    <span
                                      key={sIdx}
                                      className={`lyric-syllable ${singing ? 'singing' : ''}`}
                                      style={{ '--p': `${pct.toFixed(1)}%` } as CSSProperties}
                                    >
                                      {syl.text}
                                    </span>
                                  );
                                })}
                              </span>
                            </span>
                          ))
                        : line.text}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {userScrolled && (
            <button type="button" className="resync-pill" onClick={handleResyncNow}>
              <ArrowDown size={14} />
              Sync to current line
            </button>
          )}
        </>
      )}
    </section>
  );
}
