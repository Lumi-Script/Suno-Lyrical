import { useMemo, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowUpZA,
  AudioLines,
  Music2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { AlbumItem } from '../types/library';
import { CoverArt } from './CoverArt';

export type AlbumSortKey = 'albumArtist' | 'title' | 'year';

interface LibrarySidebarProps {
  albums: AlbumItem[];
  totalTracks: number;
  selectedAlbumId: string | null;
  playingAlbumId: string | null;
  isScanning: boolean;
  onSelectAlbum: (album: AlbumItem) => void;
  onRescan: () => void;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function LibrarySidebar({
  albums,
  totalTracks,
  selectedAlbumId,
  playingAlbumId,
  isScanning,
  onSelectAlbum,
  onRescan,
}: LibrarySidebarProps) {
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<AlbumSortKey>('albumArtist');
  const [sortAsc, setSortAsc] = useState(true);

  const filteredAndSorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? albums.filter(
          (album) =>
            album.albumArtist.toLowerCase().includes(q) ||
            album.title.toLowerCase().includes(q) ||
            album.tracks.some(
              (t) =>
                t.title.toLowerCase().includes(q) ||
                t.artist.toLowerCase().includes(q)
            )
        )
      : [...albums];

    filtered.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'albumArtist') {
        cmp = collator.compare(a.albumArtist, b.albumArtist);
        if (cmp === 0) cmp = collator.compare(a.title, b.title);
      } else if (sortKey === 'title') {
        cmp = collator.compare(a.title, b.title);
      } else {
        const ya = a.year ?? 0;
        const yb = b.year ?? 0;
        cmp = ya - yb;
        if (cmp === 0) cmp = collator.compare(a.albumArtist, b.albumArtist);
      }
      return sortAsc ? cmp : -cmp;
    });

    return filtered;
  }, [albums, query, sortKey, sortAsc]);

  // Group albums under Album Artist headers when sorted by Album Artist
  const groupedByArtist = useMemo(() => {
    if (sortKey !== 'albumArtist') {
      return [{ artist: 'All Albums', items: filteredAndSorted }];
    }
    const groups = new Map<string, AlbumItem[]>();
    for (const album of filteredAndSorted) {
      const list = groups.get(album.albumArtist);
      if (list) list.push(album);
      else groups.set(album.albumArtist, [album]);
    }
    return Array.from(groups.entries()).map(([artist, items]) => ({ artist, items }));
  }, [filteredAndSorted, sortKey]);

  return (
    <aside className="library-sidebar glass-panel" aria-label="Music Library">
      <div className="sidebar-header">
        <div className="brand-lockup">
          <div className="brand-icon">
            <AudioLines size={18} strokeWidth={2.2} />
          </div>
          <div>
            <h1 className="brand-title">Lyrical</h1>
            <p className="brand-subtitle">
              {albums.length} {albums.length === 1 ? 'album' : 'albums'} · {totalTracks}{' '}
              {totalTracks === 1 ? 'track' : 'tracks'}
            </p>
          </div>
        </div>

        <button
          type="button"
          className="icon-btn"
          onClick={onRescan}
          title="Rescan music folder"
          aria-label="Rescan music folder"
        >
          <RefreshCw size={16} className={isScanning ? 'spin' : ''} />
        </button>
      </div>

      <div className="sidebar-controls">
        <div className="search-box">
          <Search size={14} />
          <input
            type="text"
            className="search-input"
            placeholder="Filter album artist, album, song…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Filter library"
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              onClick={() => setQuery('')}
              aria-label="Clear filter"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="sort-row">
          <div className="sort-pills" role="group" aria-label="Sort albums by">
            <button
              type="button"
              className={`sort-pill ${sortKey === 'albumArtist' ? 'active' : ''}`}
              onClick={() => setSortKey('albumArtist')}
            >
              Album Artist
            </button>
            <button
              type="button"
              className={`sort-pill ${sortKey === 'title' ? 'active' : ''}`}
              onClick={() => setSortKey('title')}
            >
              Album
            </button>
            <button
              type="button"
              className={`sort-pill ${sortKey === 'year' ? 'active' : ''}`}
              onClick={() => setSortKey('year')}
            >
              Year
            </button>
          </div>

          <button
            type="button"
            className="sort-dir-btn"
            onClick={() => setSortAsc((prev) => !prev)}
            title={sortAsc ? 'Ascending' : 'Descending'}
            aria-label="Toggle sort order"
          >
            {sortAsc ? <ArrowDownAZ size={14} /> : <ArrowUpZA size={14} />}
          </button>
        </div>
      </div>

      <div className="sidebar-scroll">
        {filteredAndSorted.length === 0 ? (
          <div className="lyrics-empty-state" style={{ padding: '32px 16px' }}>
            <Music2 size={28} strokeWidth={1.6} style={{ opacity: 0.45 }} />
            <p className="lyrics-empty-desc">
              {albums.length === 0
                ? 'Drop album folders with audio files, songname.json, and Cover.png into ./music'
                : 'No matching albums or tracks found.'}
            </p>
          </div>
        ) : (
          groupedByArtist.map((group) => (
            <div key={group.artist} className="artist-group">
              <div className="artist-group-header">
                <span>{group.artist}</span>
                <span>{group.items.length}</span>
              </div>

              {group.items.map((album) => {
                const isSelected = album.id === selectedAlbumId;
                const isPlayingAlbum = album.id === playingAlbumId;

                return (
                  <button
                    key={album.id}
                    type="button"
                    className={`album-card-btn ${isSelected ? 'selected' : ''}`}
                    onClick={() => onSelectAlbum(album)}
                  >
                    <CoverArt
                      src={album.coverUrl}
                      alt={`${album.title} cover`}
                      size={48}
                    />
                    <div className="album-card-meta">
                      <div className="album-card-title">{album.title}</div>
                      <div className="album-card-sub">
                        {album.albumArtist}
                        {album.year ? ` · ${album.year}` : ''}
                      </div>
                      <div className="album-card-tags">
                        <span>
                          {album.tracks.length}{' '}
                          {album.tracks.length === 1 ? 'song' : 'songs'}
                        </span>
                        {album.lyricsCount > 0 && (
                          <span className="lyrics-dot">
                            <Sparkles size={10} />
                            {album.lyricsCount} timed
                          </span>
                        )}
                        {isPlayingAlbum && (
                          <span style={{ color: '#fff', fontWeight: 700 }}>● Live</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
