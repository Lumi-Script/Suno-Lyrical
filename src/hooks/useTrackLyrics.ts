import { useEffect, useState } from 'react';
import type { RawLyricsFile, TrackItem } from '../types/library';
import { parseLyricsJson, type ParsedLyrics } from '../utils/parseLyrics';

const lyricsCache = new Map<string, ParsedLyrics>();

export function useTrackLyrics(track: TrackItem | null) {
  const [lyrics, setLyrics] = useState<ParsedLyrics>({ lines: [], hasSyllableTiming: false });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const lyricsUrl = track?.lyricsUrl;
    if (!lyricsUrl) {
      setLyrics({ lines: [], hasSyllableTiming: false });
      setIsLoading(false);
      setError(null);
      return;
    }

    const cached = lyricsCache.get(lyricsUrl);
    if (cached) {
      setLyrics(cached);
      setIsLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setError(null);

    fetch(lyricsUrl, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const raw: RawLyricsFile = await res.json();
        const parsed = parseLyricsJson(raw);
        lyricsCache.set(lyricsUrl, parsed);
        setLyrics(parsed);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setLyrics({ lines: [], hasSyllableTiming: false });
        setError('Could not load timed lyrics JSON.');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [track?.lyricsUrl]);

  return { lyrics, isLoading, error };
}
