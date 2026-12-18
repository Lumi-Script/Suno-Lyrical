import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite';
import { parseFile } from 'music-metadata';
import type { AlbumItem, MusicLibraryManifest, TrackItem } from '../src/types/library';

const VIRTUAL_MODULE_ID = 'virtual:music-library';
const RESOLVED_VIRTUAL_MODULE_ID = '\0' + VIRTUAL_MODULE_ID;

const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.flac',
  '.wav',
  '.m4a',
  '.aac',
  '.ogg',
  '.opus',
  '.webm',
]);

const COVER_EXTENSIONS = ['.png', '.webp', '.jpg', '.jpeg', '.gif'];

const MIME_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.webm': 'audio/webm',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.json': 'application/json; charset=utf-8',
};

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export interface MusicLibraryPluginOptions {
  /** Directory to scan for album folders. Defaults to process.env.MUSIC_DIR or "./music". */
  musicDir?: string;
}

interface ScannedLibraryResult {
  manifest: MusicLibraryManifest;
  referencedFiles: Set<string>;
}

function stableId(input: string): string {
  return crypto.createHash('sha1').update(input).digest('hex').slice(0, 12);
}

function toPosixRelative(rootDir: string, fullPath: string): string {
  return path.relative(rootDir, fullPath).split(path.sep).join('/');
}

function encodeRelativeUrl(prefix: string, posixRelative: string): string {
  const encoded = posixRelative
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${prefix}/${encoded}`;
}

function findCoverFile(entries: fs.Dirent[], dirPath: string): string | null {
  const files = entries.filter((e) => e.isFile()).map((e) => e.name);

  // Prefer exact "Cover.<ext>" casing first
  for (const ext of COVER_EXTENSIONS) {
    const exact = `Cover${ext}`;
    if (files.includes(exact)) {
      return path.join(dirPath, exact);
    }
  }

  // Fallback to case-insensitive "cover.<ext>"
  const lowerMap = new Map(files.map((name) => [name.toLowerCase(), name]));
  for (const ext of COVER_EXTENSIONS) {
    const match = lowerMap.get(`cover${ext}`);
    if (match) {
      return path.join(dirPath, match);
    }
  }

  return null;
}

function findLyricsFile(entries: fs.Dirent[], dirPath: string, audioFilename: string): string | null {
  const baseName = path.parse(audioFilename).name;
  const exactTarget = `${baseName}.json`;
  const files = entries.filter((e) => e.isFile()).map((e) => e.name);

  if (files.includes(exactTarget)) {
    return path.join(dirPath, exactTarget);
  }

  const lowerTarget = exactTarget.toLowerCase();
  const match = files.find((name) => name.toLowerCase() === lowerTarget);
  return match ? path.join(dirPath, match) : null;
}

function pickMostFrequent(values: string[], fallback: string): string {
  const counts = new Map<string, number>();
  for (const val of values) {
    const trimmed = val.trim();
    if (!trimmed) continue;
    counts.set(trimmed, (counts.get(trimmed) ?? 0) + 1);
  }
  let best = fallback;
  let bestCount = 0;
  for (const [val, count] of counts.entries()) {
    if (count > bestCount) {
      best = val;
      bestCount = count;
    }
  }
  return best;
}

async function walkDirectories(rootDir: string): Promise<string[]> {
  const dirs: string[] = [];
  if (!fs.existsSync(rootDir)) {
    return dirs;
  }

  async function visit(currentDir: string) {
    dirs.push(currentDir);
    const entries = await fsp.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith('.')) {
        await visit(path.join(currentDir, entry.name));
      }
    }
  }

  await visit(rootDir);
  return dirs;
}

async function scanMusicLibrary(
  musicDir: string,
  fileUrlPrefix: string
): Promise<ScannedLibraryResult> {
  const referencedFiles = new Set<string>();
  const dirs = await walkDirectories(musicDir);

  interface AlbumBucket {
    id: string;
    title: string;
    folder: string;
    coverUrl: string | null;
    albumArtistVotes: string[];
    artistVotes: string[];
    years: number[];
    genres: string[];
    tracks: TrackItem[];
  }

  const buckets = new Map<string, AlbumBucket>();

  for (const dirPath of dirs) {
    const entries = await fsp.readdir(dirPath, { withFileTypes: true });
    const audioFiles = entries
      .filter((entry) => entry.isFile() && AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
      .sort((a, b) => collator.compare(a.name, b.name));

    if (audioFiles.length === 0) continue;

    const folderRel = toPosixRelative(musicDir, dirPath) || '.';
    const folderName = path.basename(dirPath);
    const coverPath = findCoverFile(entries, dirPath);
    let coverUrl: string | null = null;
    if (coverPath) {
      const coverRel = toPosixRelative(musicDir, coverPath);
      referencedFiles.add(coverRel);
      coverUrl = encodeRelativeUrl(fileUrlPrefix, coverRel);
    }

    for (const audioEntry of audioFiles) {
      const audioFullPath = path.join(dirPath, audioEntry.name);
      const audioRel = toPosixRelative(musicDir, audioFullPath);
      referencedFiles.add(audioRel);

      const lyricsFullPath = findLyricsFile(entries, dirPath, audioEntry.name);
      let lyricsUrl: string | null = null;
      if (lyricsFullPath) {
        const lyricsRel = toPosixRelative(musicDir, lyricsFullPath);
        referencedFiles.add(lyricsRel);
        lyricsUrl = encodeRelativeUrl(fileUrlPrefix, lyricsRel);
      }

      const fallbackTitle = path.parse(audioEntry.name).name;
      let title = fallbackTitle;
      let artist = '';
      let albumArtist = '';
      let album = folderName;
      let trackNumber: number | null = null;
      let discNumber = 1;
      let duration = 0;
      let year: number | null = null;
      let genre: string | null = null;

      try {
        const metadata = await parseFile(audioFullPath, {
          duration: true,
          skipCovers: true,
        });
        const { common, format } = metadata;
        if (common.title?.trim()) title = common.title.trim();
        if (common.artist?.trim()) artist = common.artist.trim();
        if (common.albumartist?.trim()) albumArtist = common.albumartist.trim();
        if (common.album?.trim()) album = common.album.trim();
        if (common.track?.no) trackNumber = common.track.no;
        if (common.disk?.no) discNumber = common.disk.no;
        if (typeof format.duration === 'number' && Number.isFinite(format.duration)) {
          duration = format.duration;
        }
        if (common.year) year = common.year;
        if (common.genre?.[0]?.trim()) genre = common.genre[0].trim();
      } catch (err) {
        console.warn(`[music-library] Could not parse metadata for ${audioRel}:`, err);
      }

      const resolvedAlbumArtist = albumArtist || artist || 'Unknown Artist';
      const resolvedArtist = artist || resolvedAlbumArtist;
      const bucketKey = `${folderRel}::${album.toLowerCase()}`;
      const albumId = stableId(bucketKey);

      let bucket = buckets.get(bucketKey);
      if (!bucket) {
        bucket = {
          id: albumId,
          title: album,
          folder: folderRel,
          coverUrl,
          albumArtistVotes: [],
          artistVotes: [],
          years: [],
          genres: [],
          tracks: [],
        };
        buckets.set(bucketKey, bucket);
      }

      if (albumArtist) bucket.albumArtistVotes.push(albumArtist);
      if (artist) bucket.artistVotes.push(artist);
      if (year) bucket.years.push(year);
      if (genre) bucket.genres.push(genre);

      bucket.tracks.push({
        id: stableId(audioRel),
        title,
        artist: resolvedArtist,
        albumArtist: resolvedAlbumArtist,
        album,
        trackNumber,
        discNumber,
        duration,
        year,
        genre,
        filename: audioEntry.name,
        audioUrl: encodeRelativeUrl(fileUrlPrefix, audioRel),
        lyricsUrl,
        hasLyrics: lyricsUrl !== null,
        coverUrl,
        albumId,
      });
    }
  }

  const albums: AlbumItem[] = Array.from(buckets.values()).map((bucket) => {
    const canonicalAlbumArtist =
      bucket.albumArtistVotes.length > 0
        ? pickMostFrequent(bucket.albumArtistVotes, 'Unknown Artist')
        : pickMostFrequent(bucket.artistVotes, 'Unknown Artist');

    const sortedTracks = bucket.tracks
      .map((t) => ({
        ...t,
        albumArtist: t.albumArtist === 'Unknown Artist' ? canonicalAlbumArtist : t.albumArtist,
      }))
      .sort((a, b) => {
        if (a.discNumber !== b.discNumber) return a.discNumber - b.discNumber;
        if (a.trackNumber !== null && b.trackNumber !== null && a.trackNumber !== b.trackNumber) {
          return a.trackNumber - b.trackNumber;
        }
        if (a.trackNumber !== null && b.trackNumber === null) return -1;
        if (a.trackNumber === null && b.trackNumber !== null) return 1;
        return collator.compare(a.filename, b.filename);
      });

    const totalDuration = sortedTracks.reduce((sum, t) => sum + (t.duration || 0), 0);
    const lyricsCount = sortedTracks.filter((t) => t.hasLyrics).length;
    const year = bucket.years.length > 0 ? Math.min(...bucket.years) : null;
    const genre = bucket.genres.length > 0 ? pickMostFrequent(bucket.genres, '') || null : null;

    return {
      id: bucket.id,
      title: bucket.title,
      albumArtist: canonicalAlbumArtist,
      year,
      genre,
      folder: bucket.folder,
      coverUrl: bucket.coverUrl,
      tracks: sortedTracks,
      totalDuration,
      lyricsCount,
    };
  });

  // Sort albums primarily by 'album artist' metadata, then year, then album title
  albums.sort((a, b) => {
    const artistCmp = collator.compare(a.albumArtist, b.albumArtist);
    if (artistCmp !== 0) return artistCmp;
    if (a.year !== null && b.year !== null && a.year !== b.year) {
      return a.year - b.year;
    }
    return collator.compare(a.title, b.title);
  });

  const albumArtists = Array.from(new Set(albums.map((a) => a.albumArtist))).sort((a, b) =>
    collator.compare(a, b)
  );
  const totalTracks = albums.reduce((sum, a) => sum + a.tracks.length, 0);

  return {
    manifest: {
      scannedAt: new Date().toISOString(),
      musicDir,
      albums,
      albumArtists,
      totalTracks,
    },
    referencedFiles,
  };
}

function streamFileWithRanges(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string
): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
  } catch {
    res.statusCode = 404;
    res.end('Not found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const totalSize = stat.size;
  const rangeHeader = req.headers.range;

  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-cache');

  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      res.end();
      return;
    }

    const startStr = match[1];
    const endStr = match[2];
    let start = startStr ? Number.parseInt(startStr, 10) : 0;
    let end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;

    if (!startStr && endStr) {
      // Suffix range: bytes=-500
      const suffixLength = Number.parseInt(endStr, 10);
      start = Math.max(0, totalSize - suffixLength);
      end = totalSize - 1;
    }

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      res.end();
      return;
    }

    end = Math.min(end, totalSize - 1);
    const chunkSize = end - start + 1;

    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', chunkSize);

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Length', totalSize);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  fs.createReadStream(filePath).pipe(res);
}

export function musicLibraryPlugin(options: MusicLibraryPluginOptions = {}): Plugin {
  let rootDir = process.cwd();
  let resolvedMusicDir = '';
  let isBuild = false;
  let cachedScan: ScannedLibraryResult | null = null;

  function getUrlPrefix(): string {
    return isBuild ? './library' : '/@library/files';
  }

  async function ensureScanned(force = false): Promise<ScannedLibraryResult> {
    if (!cachedScan || force) {
      cachedScan = await scanMusicLibrary(resolvedMusicDir, getUrlPrefix());
    }
    return cachedScan;
  }

  function attachLibraryMiddleware(middlewares: ViteDevServer['middlewares']) {
    middlewares.use(async (req, res, next) => {
      const rawUrl = req.url;
      if (!rawUrl) return next();

      const pathname = rawUrl.split('?')[0];

      if (pathname === '/@library/manifest.json' || pathname === '/@library/rescan') {
        try {
          const force = pathname === '/@library/rescan';
          const result = await ensureScanned(force);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(result.manifest));
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(err) }));
        }
        return;
      }

      if (pathname.startsWith('/@library/files/')) {
        const encodedRel = pathname.slice('/@library/files/'.length);
        let decodedRel: string;
        try {
          decodedRel = encodedRel
            .split('/')
            .map((segment) => decodeURIComponent(segment))
            .join(path.sep);
        } catch {
          res.statusCode = 400;
          res.end('Bad path encoding');
          return;
        }

        const resolvedRoot = path.resolve(resolvedMusicDir);
        const targetPath = path.resolve(resolvedRoot, decodedRel);

        // Guard against directory traversal
        if (targetPath !== resolvedRoot && !targetPath.startsWith(resolvedRoot + path.sep)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }

        streamFileWithRanges(req, res, targetPath);
        return;
      }

      next();
    });
  }

  return {
    name: 'vite-plugin-music-library',

    configResolved(config: ResolvedConfig) {
      rootDir = config.root;
      isBuild = config.command === 'build';
      const configured = options.musicDir || process.env.MUSIC_DIR || 'music';
      resolvedMusicDir = path.isAbsolute(configured)
        ? configured
        : path.resolve(rootDir, configured);
    },

    resolveId(id: string) {
      if (id === VIRTUAL_MODULE_ID) {
        return RESOLVED_VIRTUAL_MODULE_ID;
      }
      return null;
    },

    async load(id: string) {
      if (id === RESOLVED_VIRTUAL_MODULE_ID) {
        const { manifest } = await ensureScanned(true);
        return `export default ${JSON.stringify(manifest)};`;
      }
      return null;
    },

    configureServer(server: ViteDevServer) {
      attachLibraryMiddleware(server.middlewares);

      if (fs.existsSync(resolvedMusicDir)) {
        server.watcher.add(resolvedMusicDir);
      }

      let debounceTimer: NodeJS.Timeout | null = null;
      const triggerLibraryRefresh = (changedPath: string) => {
        const resolvedChanged = path.resolve(changedPath);
        const resolvedRoot = path.resolve(resolvedMusicDir);
        if (
          resolvedChanged === resolvedRoot ||
          resolvedChanged.startsWith(resolvedRoot + path.sep)
        ) {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(async () => {
            cachedScan = null;
            const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_MODULE_ID);
            if (mod) {
              server.moduleGraph.invalidateModule(mod);
            }
            const { manifest } = await ensureScanned(true);
            server.ws.send({
              type: 'custom',
              event: 'suno-lyrical:library-updated',
              data: manifest,
            });
          }, 250);
        }
      };

      server.watcher.on('add', triggerLibraryRefresh);
      server.watcher.on('change', triggerLibraryRefresh);
      server.watcher.on('unlink', triggerLibraryRefresh);
    },

    configurePreviewServer(server) {
      // Allow preview to serve /@library/manifest.json if requested
      attachLibraryMiddleware(server.middlewares);
    },

    async closeBundle() {
      if (!isBuild) return;
      const { manifest, referencedFiles } = await ensureScanned(true);
      const outLibraryDir = path.resolve(rootDir, 'dist', 'library');
      await fsp.mkdir(outLibraryDir, { recursive: true });

      for (const relPosix of referencedFiles) {
        const srcPath = path.join(resolvedMusicDir, ...relPosix.split('/'));
        const destPath = path.join(outLibraryDir, ...relPosix.split('/'));
        await fsp.mkdir(path.dirname(destPath), { recursive: true });
        await fsp.copyFile(srcPath, destPath);
      }

      await fsp.writeFile(
        path.join(outLibraryDir, 'manifest.json'),
        JSON.stringify(manifest, null, 2),
        'utf-8'
      );
    },
  };
}
