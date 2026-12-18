export interface AlignmentDataItem {
  word: string;
  success?: boolean;
  start_s: number;
  end_s: number;
  p_align?: number;
}

export interface AlignedWord {
  text: string;
  start_s: number;
  end_s: number;
}

export interface AlignedLyricLine {
  text: string;
  start_s: number;
  end_s: number;
  words?: AlignedWord[];
}

export interface RawLyricsFile {
  alignmentData?: AlignmentDataItem[];
  alignedLyrics?: AlignedLyricLine[];
}

export interface TrackItem {
  id: string;
  title: string;
  artist: string;
  albumArtist: string;
  album: string;
  trackNumber: number | null;
  discNumber: number;
  duration: number;
  year: number | null;
  genre: string | null;
  filename: string;
  audioUrl: string;
  lyricsUrl: string | null;
  hasLyrics: boolean;
  coverUrl: string | null;
  albumId: string;
}

export interface AlbumItem {
  id: string;
  title: string;
  albumArtist: string;
  year: number | null;
  genre: string | null;
  folder: string;
  coverUrl: string | null;
  tracks: TrackItem[];
  totalDuration: number;
  lyricsCount: number;
}

export interface MusicLibraryManifest {
  scannedAt: string;
  musicDir: string;
  albums: AlbumItem[];
  albumArtists: string[];
  totalTracks: number;
}
