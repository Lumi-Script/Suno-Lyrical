import { useCallback, useEffect, useState } from 'react';
import initialManifest from 'virtual:music-library';
import type { MusicLibraryManifest } from '../types/library';

export function useMusicLibrary() {
  const [manifest, setManifest] = useState<MusicLibraryManifest>(initialManifest);
  const [isScanning, setIsScanning] = useState(false);

  const rescan = useCallback(async () => {
    setIsScanning(true);
    try {
      const res = await fetch('/@library/rescan', { cache: 'no-store' });
      if (res.ok) {
        const nextManifest: MusicLibraryManifest = await res.json();
        setManifest(nextManifest);
      }
    } catch {
      // Static build without dev middleware; keep embedded manifest
    } finally {
      setIsScanning(false);
    }
  }, []);

  useEffect(() => {
    if (import.meta.hot) {
      const handler = (updated: MusicLibraryManifest) => {
        setManifest(updated);
      };
      import.meta.hot.on('suno-lyrical:library-updated', handler);
      return () => {
        import.meta.hot?.off('suno-lyrical:library-updated', handler);
      };
    }
  }, []);

  return {
    manifest,
    isScanning,
    rescan,
  };
}
