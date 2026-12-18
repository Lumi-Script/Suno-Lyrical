/// <reference types="vite/client" />

declare module 'virtual:music-library' {
  import type { MusicLibraryManifest } from './types/library';
  const manifest: MusicLibraryManifest;
  export default manifest;
}
