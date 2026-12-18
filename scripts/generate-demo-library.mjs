import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const MUSIC_ROOT = path.resolve(process.cwd(), 'music');

/** Build an ID3v2.3 tag buffer with UTF-8/ISO-8859-1 text frames (including TPE2 Album Artist). */
function buildId3v23(tags) {
  const frames = [];

  function addTextFrame(id, value) {
    if (!value) return;
    // Encoding 0x03 = UTF-8 (supported by ID3v2.4, and music-metadata handles it cleanly)
    const textBytes = Buffer.from(String(value), 'utf-8');
    const payload = Buffer.concat([Buffer.from([0x03]), textBytes]);
    const header = Buffer.alloc(10);
    header.write(id, 0, 4, 'ascii');
    // Synchsafe integer for ID3v2.4
    const size = payload.length;
    header[4] = (size >> 21) & 0x7f;
    header[5] = (size >> 14) & 0x7f;
    header[6] = (size >> 7) & 0x7f;
    header[7] = size & 0x7f;
    header[8] = 0;
    header[9] = 0;
    frames.push(header, payload);
  }

  addTextFrame('TIT2', tags.title);
  addTextFrame('TPE1', tags.artist);
  addTextFrame('TPE2', tags.albumArtist);
  addTextFrame('TALB', tags.album);
  addTextFrame('TRCK', tags.track);
  addTextFrame('TDRC', tags.year);
  addTextFrame('TCON', tags.genre);

  const body = Buffer.concat(frames);
  const tagHeader = Buffer.alloc(10);
  tagHeader.write('ID3', 0, 3, 'ascii');
  tagHeader[3] = 4; // ID3v2.4
  tagHeader[4] = 0;
  tagHeader[5] = 0;
  const totalSize = body.length;
  tagHeader[6] = (totalSize >> 21) & 0x7f;
  tagHeader[7] = (totalSize >> 14) & 0x7f;
  tagHeader[8] = (totalSize >> 7) & 0x7f;
  tagHeader[9] = totalSize & 0x7f;

  return Buffer.concat([tagHeader, body]);
}

/** Synthesize a warm lo-fi ambient chord progression WAV with embedded ID3v2.4 metadata chunk. */
function buildAmbientWav({ durationSec, sampleRate = 8000, chords, bpm = 92, tags }) {
  const numSamples = Math.floor(durationSec * sampleRate);
  const pcmData = Buffer.alloc(numSamples * 2);
  const beatDuration = 60 / bpm;
  const chordDuration = beatDuration * 4;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / chordDuration) % chords.length;
    const chord = chords[chordIdx];
    const chordLocalT = t % chordDuration;

    // Smooth envelope per chord
    const attack = Math.min(1, chordLocalT / 0.12);
    const release = Math.min(1, (chordDuration - chordLocalT) / 0.25);
    const padEnv = attack * release;

    // Gentle rhythmic pulse on each beat
    const beatT = t % beatDuration;
    const pulse = Math.exp(-beatT * 7) * 0.22;

    // Fade in/out overall track
    const fadeIn = Math.min(1, t / 1.5);
    const fadeOut = Math.min(1, Math.max(0, (durationSec - t) / 2.5));

    let sample = 0;
    for (let n = 0; n < chord.length; n++) {
      const freq = chord[n];
      const vibrato = Math.sin(2 * Math.PI * 0.35 * t + n) * 0.002;
      const harmonic =
        Math.sin(2 * Math.PI * freq * (1 + vibrato) * t) * 0.55 +
        Math.sin(2 * Math.PI * freq * 2 * t) * 0.12;
      sample += harmonic / chord.length;
    }

    // Soft sub bass on root note
    const rootFreq = chord[0] / 2;
    const bass = Math.sin(2 * Math.PI * rootFreq * t) * (0.28 + pulse);

    const mixed = (sample * 0.55 * padEnv + bass * 0.45) * fadeIn * fadeOut;
    const clamped = Math.max(-0.92, Math.min(0.92, mixed));
    pcmData.writeInt16LE(Math.round(clamped * 32767), i * 2);
  }

  // Build fmt chunk
  const fmtChunk = Buffer.alloc(24);
  fmtChunk.write('fmt ', 0, 4, 'ascii');
  fmtChunk.writeUInt32LE(16, 4);
  fmtChunk.writeUInt16LE(1, 8); // PCM
  fmtChunk.writeUInt16LE(1, 10); // Mono
  fmtChunk.writeUInt32LE(sampleRate, 12);
  fmtChunk.writeUInt32LE(sampleRate * 2, 16); // Byte rate
  fmtChunk.writeUInt16LE(2, 20); // Block align
  fmtChunk.writeUInt16LE(16, 22); // Bits per sample

  // Build data chunk
  const dataHeader = Buffer.alloc(8);
  dataHeader.write('data', 0, 4, 'ascii');
  dataHeader.writeUInt32LE(pcmData.length, 4);

  // Build id3 chunk (padded to even byte boundary per RIFF spec)
  const id3Raw = buildId3v23(tags);
  const id3Pad = id3Raw.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
  const id3Header = Buffer.alloc(8);
  id3Header.write('id3 ', 0, 4, 'ascii');
  id3Header.writeUInt32LE(id3Raw.length, 4);

  const riffPayload = Buffer.concat([
    Buffer.from('WAVE', 'ascii'),
    fmtChunk,
    dataHeader,
    pcmData,
    id3Header,
    id3Raw,
    id3Pad,
  ]);

  const riffHeader = Buffer.alloc(8);
  riffHeader.write('RIFF', 0, 4, 'ascii');
  riffHeader.writeUInt32LE(riffPayload.length, 4);

  return Buffer.concat([riffHeader, riffPayload]);
}

/** Minimal pure-Node PNG encoder for sleek editorial album covers. */
function encodePng(width, height, rgba) {
  function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc ^= buf[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function generateArtworkPng({ width = 512, height = 512, palette, style = 'orb' }) {
  const buf = Buffer.alloc(width * height * 4);
  const [c1, c2, c3, accent] = palette;

  for (let y = 0; y < height; y++) {
    const ny = y / height;
    for (let x = 0; x < width; x++) {
      const nx = x / width;
      const dx = nx - 0.5;
      const dy = ny - 0.5;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // Base moody diagonal gradient
      const mix = Math.min(1, Math.max(0, nx * 0.55 + ny * 0.65));
      let r = c1[0] * (1 - mix) + c2[0] * mix;
      let g = c1[1] * (1 - mix) + c2[1] * mix;
      let b = c1[2] * (1 - mix) + c2[2] * mix;

      // Secondary radial aura
      const aura = Math.exp(-Math.pow((nx - 0.28) * 2.2, 2) - Math.pow((ny - 0.3) * 2.2, 2));
      r = r * (1 - aura * 0.65) + c3[0] * (aura * 0.65);
      g = g * (1 - aura * 0.65) + c3[1] * (aura * 0.65);
      b = b * (1 - aura * 0.65) + c3[2] * (aura * 0.65);

      if (style === 'orb') {
        // Luminous editorial glass ring + center glow
        const orbGlow = Math.exp(-Math.pow(dist * 3.1, 2));
        const ring = Math.exp(-Math.pow((dist - 0.27) * 42, 2));
        const innerRing = Math.exp(-Math.pow((dist - 0.16) * 55, 2)) * 0.55;
        const glow = Math.min(1, orbGlow * 0.55 + ring * 0.85 + innerRing);
        r = r * (1 - glow) + accent[0] * glow;
        g = g * (1 - glow) + accent[1] * glow;
        b = b * (1 - glow) + accent[2] * glow;
      } else {
        // Architectural horizon waves
        const wave = Math.sin(nx * Math.PI * 5 + ny * 4) * 0.05;
        const band1 = Math.exp(-Math.pow((ny - 0.48 + wave) * 24, 2));
        const band2 = Math.exp(-Math.pow((ny - 0.58 - wave * 0.8) * 30, 2)) * 0.65;
        const sun = Math.exp(-Math.pow((nx - 0.68) * 4.5, 2) - Math.pow((ny - 0.34) * 4.5, 2));
        const glow = Math.min(1, band1 * 0.75 + band2 + sun * 0.8);
        r = r * (1 - glow) + accent[0] * glow;
        g = g * (1 - glow) + accent[1] * glow;
        b = b * (1 - glow) + accent[2] * glow;
      }

      // Subtle vinyl film grain
      const grain = ((((x * 374761393 + y * 668265263) ^ (x * y)) & 255) / 255 - 0.5) * 9;
      const idx = (y * width + x) * 4;
      buf[idx] = Math.max(0, Math.min(255, Math.round(r + grain)));
      buf[idx + 1] = Math.max(0, Math.min(255, Math.round(g + grain)));
      buf[idx + 2] = Math.max(0, Math.min(255, Math.round(b + grain)));
      buf[idx + 3] = 255;
    }
  }

  return encodePng(width, height, buf);
}

const ALBERT_ROAD_LYRICS = {
  alignmentData: [
    { word: '[Verse 1]\nChecking ', success: true, start_s: 3.197, end_s: 3.685, p_align: 0.99 },
    { word: 'in ', success: true, start_s: 3.8855, end_s: 4.086, p_align: 0.99 },
    { word: 'again\n', success: true, start_s: 4.166, end_s: 5.593, p_align: 0.99 },
    { word: 'Albert ', success: true, start_s: 5.673, end_s: 6.016, p_align: 0.99 },
    { word: 'Road, ', success: true, start_s: 6.10975, end_s: 6.578, p_align: 0.99 },
    { word: 'baby\n', success: true, start_s: 6.642, end_s: 9.193, p_align: 0.99 },
    { word: 'Hand ', success: true, start_s: 9.29475, end_s: 9.603, p_align: 0.99 },
    { word: 'over ', success: true, start_s: 9.68375, end_s: 10.024, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 10.063, end_s: 10.141, p_align: 0.99 },
    { word: 'laces\n', success: true, start_s: 10.3475, end_s: 13.823, p_align: 0.99 },
    { word: 'Uber ', success: true, start_s: 13.99, end_s: 14.147, p_align: 0.99 },
    { word: 'pulled ', success: true, start_s: 14.181, end_s: 14.351, p_align: 0.99 },
    { word: 'up ', success: true, start_s: 14.403, end_s: 14.455, p_align: 0.99 },
    { word: 'to ', success: true, start_s: 14.5475, end_s: 14.661, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 14.69133, end_s: 14.752, p_align: 0.99 },
    { word: 'front ', success: true, start_s: 14.832, end_s: 15.246, p_align: 0.99 },
    { word: 'glass ', success: true, start_s: 15.3324, end_s: 15.687, p_align: 0.99 },
    { word: 'door\n', success: true, start_s: 15.767, end_s: 17.062, p_align: 0.99 },
    { word: 'Nurse ', success: true, start_s: 17.101, end_s: 17.518, p_align: 0.99 },
    { word: 'looking ', success: true, start_s: 17.56914, end_s: 17.876, p_align: 0.99 },
    { word: 'at ', success: true, start_s: 17.935, end_s: 17.994, p_align: 0.99 },
    { word: 'me ', success: true, start_s: 18.074, end_s: 18.175, p_align: 0.99 },
    { word: 'like ', success: true, start_s: 18.22025, end_s: 18.356, p_align: 0.99 },
    { word: "she's ", success: true, start_s: 18.375, end_s: 18.537, p_align: 0.99 },
    { word: 'seen ', success: true, start_s: 18.605, end_s: 18.809, p_align: 0.99 },
    { word: 'it ', success: true, start_s: 18.889, end_s: 19.296, p_align: 0.99 },
    { word: 'before\n', success: true, start_s: 19.376, end_s: 20.513, p_align: 0.99 },
    { word: 'Took ', success: true, start_s: 20.57975, end_s: 20.78, p_align: 0.99 },
    { word: 'my ', success: true, start_s: 20.8775, end_s: 21.079, p_align: 0.99 },
    { word: 'designer ', success: true, start_s: 21.10267, end_s: 21.751, p_align: 0.99 },
    { word: 'belt, ', success: true, start_s: 21.76067, end_s: 21.927, p_align: 0.99 },
    { word: 'took ', success: true, start_s: 21.983, end_s: 22.387, p_align: 0.99 },
    { word: 'my ', success: true, start_s: 22.4965, end_s: 22.606, p_align: 0.99 },
    { word: 'shoestrings\n', success: true, start_s: 22.70025, end_s: 23.945, p_align: 0.99 },
    { word: 'Left ', success: true, start_s: 24.02025, end_s: 24.246, p_align: 0.99 },
    { word: 'me ', success: true, start_s: 24.342, end_s: 24.528, p_align: 0.99 },
    { word: 'with ', success: true, start_s: 24.57225, end_s: 24.705, p_align: 0.99 },
    { word: 'my ', success: true, start_s: 24.795, end_s: 24.954, p_align: 0.99 },
    { word: 'iPhone ', success: true, start_s: 25.053, end_s: 25.737, p_align: 0.99 },
    { word: 'and ', success: true, start_s: 25.817, end_s: 26.024, p_align: 0.99 },
    { word: 'my ', success: true, start_s: 26.1625, end_s: 26.301, p_align: 0.99 },
    { word: 'mood ', success: true, start_s: 26.39725, end_s: 26.686, p_align: 0.99 },
    { word: 'swings\n', success: true, start_s: 26.7295, end_s: 27.689, p_align: 0.99 },
    { word: 'Room 34 ', success: true, start_s: 27.769, end_s: 29.076, p_align: 0.99 },
    { word: 'with ', success: true, start_s: 29.13575, end_s: 29.315, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 29.395, end_s: 29.561, p_align: 0.99 },
    { word: 'view ', success: true, start_s: 29.641, end_s: 30.053, p_align: 0.99 },
    { word: 'of ', success: true, start_s: 30.1315, end_s: 30.21, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 30.284, end_s: 30.432, p_align: 0.99 },
    { word: 'park\n', success: true, start_s: 30.512, end_s: 31.314, p_align: 0.99 },
    { word: 'Sitting ', success: true, start_s: 31.39171, end_s: 31.858, p_align: 0.99 },
    { word: 'in ', success: true, start_s: 31.9695, end_s: 32.081, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 32.12667, end_s: 32.218, p_align: 0.99 },
    { word: 'corner ', success: true, start_s: 32.298, end_s: 32.737, p_align: 0.99 },
    { word: 'charging ', success: true, start_s: 32.8075, end_s: 33.28, p_align: 0.99 },
    { word: 'rent ', success: true, start_s: 33.36, end_s: 33.69, p_align: 0.99 },
    { word: 'to ', success: true, start_s: 33.77, end_s: 33.884, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 33.96167, end_s: 34.117, p_align: 0.99 },
    { word: 'dark\n', success: true, start_s: 34.197, end_s: 34.764, p_align: 0.99 },
    { word: 'Sign ', success: true, start_s: 34.8495, end_s: 35.106, p_align: 0.99 },
    { word: 'on ', success: true, start_s: 35.1995, end_s: 35.342, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 35.421, end_s: 35.579, p_align: 0.99 },
    { word: 'dotted ', success: true, start_s: 35.648, end_s: 35.967, p_align: 0.99 },
    { word: 'line, ', success: true, start_s: 36.04675, end_s: 36.34, p_align: 0.99 },
    { word: 'no ', success: true, start_s: 36.394, end_s: 36.448, p_align: 0.99 },
    { word: 'sharp ', success: true, start_s: 36.528, end_s: 36.961, p_align: 0.99 },
    { word: 'objects ', success: true, start_s: 37.041, end_s: 37.772, p_align: 0.99 },
    { word: 'allowed\n', success: true, start_s: 37.852, end_s: 38.39, p_align: 0.99 },
    { word: "I'm ", success: true, start_s: 38.413, end_s: 38.541, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 39.286, end_s: 39.286, p_align: 0.99 },
    { word: 'VIP ', success: true, start_s: 39.366, end_s: 39.69, p_align: 0.99 },
    { word: 'wreck ', success: true, start_s: 39.77, end_s: 40.174, p_align: 0.99 },
    { word: 'in ', success: true, start_s: 40.254, end_s: 40.374, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 40.513, end_s: 40.513, p_align: 0.99 },
    { word: 'sterile-ass ', success: true, start_s: 40.58925, end_s: 41.465, p_align: 0.99 },
    { word: 'crowd\n', success: true, start_s: 41.5482, end_s: 42.671, p_align: 0.99 },
    { word: 'Now ', success: true, start_s: 42.751, end_s: 42.918, p_align: 0.99 },
    { word: "I'm ", success: true, start_s: 42.931, end_s: 43.09, p_align: 0.99 },
    { word: 'trading ', success: true, start_s: 43.17, end_s: 43.679, p_align: 0.99 },
    { word: 'Balenciaga ', success: true, start_s: 43.708, end_s: 44.975, p_align: 0.99 },
    { word: 'for ', success: true, start_s: 45.055, end_s: 45.268, p_align: 0.99 },
    { word: 'paper ', success: true, start_s: 45.348, end_s: 46.029, p_align: 0.99 },
    { word: 'scrubs\n', success: true, start_s: 46.093, end_s: 47.052, p_align: 0.99 },
    { word: 'Looking ', success: true, start_s: 47.11629, end_s: 47.502, p_align: 0.99 },
    { word: 'for ', success: true, start_s: 47.582, end_s: 47.747, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 47.771, end_s: 47.771, p_align: 0.99 },
    { word: 'spark ', success: true, start_s: 47.863, end_s: 48.44, p_align: 0.99 },
    { word: 'in ', success: true, start_s: 48.547, end_s: 48.691, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 48.839, end_s: 48.879, p_align: 0.99 },
    { word: 'room ', success: true, start_s: 48.98825, end_s: 49.316, p_align: 0.99 },
    { word: 'without ', success: true, start_s: 49.388, end_s: 49.82, p_align: 0.99 },
    { word: 'plugs\n\n', success: true, start_s: 49.83975, end_s: 50.75176, p_align: 0.99 },
    { word: '[Chorus]\nWelcome ', success: true, start_s: 50.78153, end_s: 51.228, p_align: 0.99 },
    { word: 'to ', success: true, start_s: 51.341, end_s: 51.509, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 51.57333, end_s: 51.702, p_align: 0.99 },
    { word: 'clinic ', success: true, start_s: 51.745, end_s: 52.203, p_align: 0.99 },
    { word: 'on ', success: true, start_s: 52.336, end_s: 52.635, p_align: 0.99 },
    { word: 'Albert ', success: true, start_s: 52.844, end_s: 53.48, p_align: 0.99 },
    { word: 'Road\n', success: true, start_s: 53.5775, end_s: 54.193, p_align: 0.99 },
    { word: 'Where ', success: true, start_s: 54.2272, end_s: 54.364, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 54.412, end_s: 54.508, p_align: 0.99 },
    { word: 'rich ', success: true, start_s: 54.60425, end_s: 54.919, p_align: 0.99 },
    { word: 'kids ', success: true, start_s: 55.022, end_s: 55.414, p_align: 0.99 },
    { word: 'come ', success: true, start_s: 55.494, end_s: 55.846, p_align: 0.99 },
    { word: 'when ', success: true, start_s: 55.9065, end_s: 56.088, p_align: 0.99 },
    { word: 'their ', success: true, start_s: 56.1384, end_s: 56.34, p_align: 0.99 },
    { word: 'brains ', success: true, start_s: 56.38633, end_s: 57.031, p_align: 0.99 },
    { word: 'explode\n', success: true, start_s: 57.062, end_s: 58.156, p_align: 0.99 },
    { word: 'Popping ', success: true, start_s: 58.21857, end_s: 58.594, p_align: 0.99 },
    { word: 'little ', success: true, start_s: 58.674, end_s: 59.101, p_align: 0.99 },
    { word: 'cups ', success: true, start_s: 59.181, end_s: 59.593, p_align: 0.99 },
    { word: 'at 8:00 ', success: true, start_s: 59.673, end_s: 60.265, p_align: 0.99 },
    { word: 'AM ', success: true, start_s: 60.432, end_s: 60.744, p_align: 0.99 },
    { word: 'sharp\n', success: true, start_s: 60.824, end_s: 61.357, p_align: 0.99 },
    { word: 'Singing ', success: true, start_s: 61.41857, end_s: 61.788, p_align: 0.99 },
    { word: 'sad ', success: true, start_s: 61.89967, end_s: 62.271, p_align: 0.99 },
    { word: 'boy ', success: true, start_s: 62.37167, end_s: 62.783, p_align: 0.99 },
    { word: 'anthems ', success: true, start_s: 62.84, end_s: 63.278, p_align: 0.99 },
    { word: 'on ', success: true, start_s: 63.3655, end_s: 63.507, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 63.592, end_s: 63.592, p_align: 0.99 },
    { word: 'synthetic ', success: true, start_s: 63.72975, end_s: 64.573, p_align: 0.99 },
    { word: 'harp\n', success: true, start_s: 64.617, end_s: 65.459, p_align: 0.99 },
    { word: 'Ramsay ', success: true, start_s: 65.49267, end_s: 66.024, p_align: 0.99 },
    { word: 'got ', success: true, start_s: 66.104, end_s: 66.283, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 66.347, end_s: 66.475, p_align: 0.99 },
    { word: 'bill, ', success: true, start_s: 66.555, end_s: 67.4775, p_align: 0.99 },
    { word: 'daddy ', success: true, start_s: 67.529, end_s: 67.735, p_align: 0.99 },
    { word: 'signed ', success: true, start_s: 67.79767, end_s: 68.111, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 68.249, end_s: 68.249, p_align: 0.99 },
    { word: 'check\n', success: true, start_s: 68.3424, end_s: 68.716, p_align: 0.99 },
    { word: 'Another ', success: true, start_s: 68.77514, end_s: 69.13, p_align: 0.99 },
    { word: 'four-star ', success: true, start_s: 69.231, end_s: 69.81, p_align: 0.99 },
    { word: 'hotel ', success: true, start_s: 69.943, end_s: 71.004, p_align: 0.99 },
    { word: 'for ', success: true, start_s: 71.084, end_s: 71.311, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 71.472, end_s: 71.5, p_align: 0.99 },
    { word: 'nervous ', success: true, start_s: 71.57414, end_s: 72.019, p_align: 0.99 },
    { word: 'wreck\n\n', success: true, start_s: 72.099, end_s: 81.66757, p_align: 0.99 },
    { word: '[Verse 2]\nVitals ', success: true, start_s: 81.67914, end_s: 82.547, p_align: 0.99 },
    { word: 'taken ', success: true, start_s: 82.6318, end_s: 83.504, p_align: 0.99 },
    { word: 'by ', success: true, start_s: 83.584, end_s: 83.727, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 83.772, end_s: 83.772, p_align: 0.99 },
    { word: 'saint ', success: true, start_s: 83.8522, end_s: 84.184, p_align: 0.99 },
    { word: 'named ', success: true, start_s: 84.2234, end_s: 84.381, p_align: 0.99 },
    { word: 'Grace\n', success: true, start_s: 84.461, end_s: 85.325, p_align: 0.99 },
    { word: 'Blood ', success: true, start_s: 85.405, end_s: 85.804, p_align: 0.99 },
    { word: 'pressure ', success: true, start_s: 85.85625, end_s: 86.222, p_align: 0.99 },
    { word: 'spiking ', success: true, start_s: 86.2645, end_s: 87.142, p_align: 0.99 },
    { word: 'when ', success: true, start_s: 87.213, end_s: 87.426, p_align: 0.99 },
    { word: 'I ', success: true, start_s: 87.528, end_s: 87.625, p_align: 0.99 },
    { word: 'look ', success: true, start_s: 87.671, end_s: 87.809, p_align: 0.99 },
    { word: 'at ', success: true, start_s: 87.889, end_s: 87.973, p_align: 0.99 },
    { word: 'this ', success: true, start_s: 88.02225, end_s: 88.17, p_align: 0.99 },
    { word: 'place\n', success: true, start_s: 88.25, end_s: 88.721, p_align: 0.99 },
    { word: 'Art ', success: true, start_s: 88.801, end_s: 88.969, p_align: 0.99 },
    { word: 'therapy ', success: true, start_s: 89.05033, end_s: 89.75, p_align: 0.99 },
    { word: 'at 2:00, ', success: true, start_s: 89.83, end_s: 91.15, p_align: 0.99 },
    { word: 'I ', success: true, start_s: 91.19, end_s: 91.316, p_align: 0.99 },
    { word: 'painted ', success: true, start_s: 91.372, end_s: 91.708, p_align: 0.99 },
    { word: 'my ', success: true, start_s: 91.8285, end_s: 91.978, p_align: 0.99 },
    { word: 'phone\n', success: true, start_s: 92.0105, end_s: 92.283, p_align: 0.99 },
    { word: 'Surrounded ', success: true, start_s: 92.364, end_s: 93.191, p_align: 0.99 },
    { word: 'by ', success: true, start_s: 93.271, end_s: 93.536, p_align: 0.99 },
    { word: 'twenty ', success: true, start_s: 93.619, end_s: 94.034, p_align: 0.99 },
    { word: 'folks ', success: true, start_s: 94.114, end_s: 94.614, p_align: 0.99 },
    { word: 'completely ', success: true, start_s: 94.694, end_s: 95.595, p_align: 0.99 },
    { word: 'alone\n', success: true, start_s: 95.675, end_s: 96.078, p_align: 0.99 },
    { word: 'Group ', success: true, start_s: 96.078, end_s: 96.322, p_align: 0.99 },
    { word: 'circle ', success: true, start_s: 96.38467, end_s: 96.698, p_align: 0.99 },
    { word: 'starts, ', success: true, start_s: 96.78267, end_s: 97.5524, p_align: 0.99 },
    { word: 'they ', success: true, start_s: 97.5978, end_s: 97.734, p_align: 0.99 },
    { word: 'passed ', success: true, start_s: 97.78767, end_s: 98.056, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 98.136, end_s: 98.17, p_align: 0.99 },
    { word: 'tissue ', success: true, start_s: 98.228, end_s: 98.689, p_align: 0.99 },
    { word: 'box\n', success: true, start_s: 98.769, end_s: 99.126, p_align: 0.99 },
    { word: "I'm ", success: true, start_s: 99.126, end_s: 99.289, p_align: 0.99 },
    { word: 'sitting ', success: true, start_s: 99.35357, end_s: 99.741, p_align: 0.99 },
    { word: 'here ', success: true, start_s: 99.7975, end_s: 99.967, p_align: 0.99 },
    { word: 'shivering ', success: true, start_s: 100.04283, end_s: 100.745, p_align: 0.99 },
    { word: 'in ', success: true, start_s: 100.847, end_s: 100.949, p_align: 0.99 },
    { word: 'grippy ', success: true, start_s: 100.979, end_s: 101.423, p_align: 0.99 },
    { word: 'hospital ', success: true, start_s: 101.53, end_s: 102.279, p_align: 0.99 },
    { word: 'socks\n', success: true, start_s: 102.368, end_s: 102.785, p_align: 0.99 },
    { word: 'Told ', success: true, start_s: 102.8615, end_s: 103.091, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 103.13333, end_s: 103.218, p_align: 0.99 },
    { word: 'doctor ', success: true, start_s: 103.298, end_s: 103.757, p_align: 0.99 },
    { word: 'that ', success: true, start_s: 103.81125, end_s: 103.974, p_align: 0.99 },
    { word: "I'm ", success: true, start_s: 103.993, end_s: 104.126, p_align: 0.99 },
    { word: 'fine, ', success: true, start_s: 104.206, end_s: 104.6878, p_align: 0.99 },
    { word: 'just ', success: true, start_s: 104.7466, end_s: 104.923, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 105.003, end_s: 105.068, p_align: 0.99 },
    { word: 'little ', success: true, start_s: 105.1475, end_s: 105.545, p_align: 0.99 },
    { word: 'off-key\n', success: true, start_s: 105.648, end_s: 106.473, p_align: 0.99 },
    { word: 'He ', success: true, start_s: 106.553, end_s: 106.637, p_align: 0.99 },
    { word: 'wrote ', success: true, start_s: 106.6888, end_s: 106.896, p_align: 0.99 },
    { word: 'down ', success: true, start_s: 106.976, end_s: 107.336, p_align: 0.99 },
    { word: 'three ', success: true, start_s: 107.416, end_s: 107.78, p_align: 0.99 },
    { word: 'words: ', success: true, start_s: 107.86, end_s: 108.33612, p_align: 0.99 },
    { word: 'private ', success: true, start_s: 108.39225, end_s: 108.729, p_align: 0.99 },
    { word: 'insurance ', success: true, start_s: 108.79033, end_s: 109.246, p_align: 0.99 },
    { word: 'fee\n', success: true, start_s: 109.544, end_s: 110.136, p_align: 0.99 },
    { word: 'No ', success: true, start_s: 110.2725, end_s: 110.574, p_align: 0.99 },
    { word: 'belt, ', success: true, start_s: 110.62667, end_s: 111.099, p_align: 0.99 },
    { word: 'no ', success: true, start_s: 111.182, end_s: 111.362, p_align: 0.99 },
    { word: 'dignity, ', success: true, start_s: 111.46875, end_s: 112.228, p_align: 0.99 },
    { word: 'no ', success: true, start_s: 112.309, end_s: 112.39, p_align: 0.99 },
    { word: 'Wi-Fi ', success: true, start_s: 112.5135, end_s: 113.041, p_align: 0.99 },
    { word: 'reception\n', success: true, start_s: 113.0625, end_s: 113.77, p_align: 0.99 },
    { word: 'Just ', success: true, start_s: 113.85, end_s: 114.138, p_align: 0.99 },
    { word: 'five-star ', success: true, start_s: 114.22875, end_s: 115.024, p_align: 0.99 },
    { word: 'hospitality ', success: true, start_s: 115.14363, end_s: 116.276, p_align: 0.99 },
    { word: 'and ', success: true, start_s: 116.30967, end_s: 116.377, p_align: 0.99 },
    { word: 'self-deception\n\n', success: true, start_s: 116.457, end_s: 124.27818, p_align: 0.99 },
    { word: '[Chorus]\nWelcome ', success: true, start_s: 124.30735, end_s: 124.745, p_align: 0.99 },
    { word: 'to ', success: true, start_s: 124.8595, end_s: 125.02, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 125.086, end_s: 125.218, p_align: 0.99 },
    { word: 'clinic ', success: true, start_s: 125.259, end_s: 125.723, p_align: 0.99 },
    { word: 'on ', success: true, start_s: 125.844, end_s: 126.161, p_align: 0.99 },
    { word: 'Albert ', success: true, start_s: 126.241, end_s: 126.99, p_align: 0.99 },
    { word: 'Road\n', success: true, start_s: 127.0875, end_s: 127.685, p_align: 0.99 },
    { word: 'Where ', success: true, start_s: 127.7236, end_s: 127.878, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 127.917, end_s: 127.995, p_align: 0.99 },
    { word: 'rich ', success: true, start_s: 128.09925, end_s: 128.412, p_align: 0.99 },
    { word: 'kids ', success: true, start_s: 128.517, end_s: 128.921, p_align: 0.99 },
    { word: 'come ', success: true, start_s: 129.001, end_s: 129.297, p_align: 0.99 },
    { word: 'when ', success: true, start_s: 129.371, end_s: 129.593, p_align: 0.99 },
    { word: 'their ', success: true, start_s: 129.6298, end_s: 129.777, p_align: 0.99 },
    { word: 'brains ', success: true, start_s: 129.82167, end_s: 130.559, p_align: 0.99 },
    { word: 'explode\n', success: true, start_s: 130.64886, end_s: 131.665, p_align: 0.99 },
    { word: 'Popping ', success: true, start_s: 131.72486, end_s: 132.084, p_align: 0.99 },
    { word: 'little ', success: true, start_s: 132.161, end_s: 132.546, p_align: 0.99 },
    { word: 'cups ', success: true, start_s: 132.626, end_s: 133.04, p_align: 0.99 },
    { word: 'at 8:00 ', success: true, start_s: 133.12, end_s: 133.713, p_align: 0.99 },
    { word: 'AM ', success: true, start_s: 133.793, end_s: 134.197, p_align: 0.99 },
    { word: 'sharp\n', success: true, start_s: 134.2832, end_s: 134.812, p_align: 0.99 },
    { word: 'Singing ', success: true, start_s: 134.87343, end_s: 135.242, p_align: 0.99 },
    { word: 'sad ', success: true, start_s: 135.41533, end_s: 135.764, p_align: 0.99 },
    { word: 'boy ', success: true, start_s: 135.844, end_s: 136.219, p_align: 0.99 },
    { word: 'anthems ', success: true, start_s: 136.27967, end_s: 136.67, p_align: 0.99 },
    { word: 'on ', success: true, start_s: 136.782, end_s: 136.933, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 137.031, end_s: 137.031, p_align: 0.99 },
    { word: 'synthetic ', success: true, start_s: 137.15125, end_s: 138.01, p_align: 0.99 },
    { word: 'harp\n', success: true, start_s: 138.09, end_s: 138.895, p_align: 0.99 },
    { word: 'Ramsay ', success: true, start_s: 138.93367, end_s: 139.435, p_align: 0.99 },
    { word: 'got ', success: true, start_s: 139.52133, end_s: 139.717, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 139.77733, end_s: 139.898, p_align: 0.99 },
    { word: 'bill, ', success: true, start_s: 139.978, end_s: 140.865, p_align: 0.99 },
    { word: 'daddy ', success: true, start_s: 140.922, end_s: 141.15, p_align: 0.99 },
    { word: 'signed ', success: true, start_s: 141.20567, end_s: 141.484, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 141.633, end_s: 141.674, p_align: 0.99 },
    { word: 'check\n', success: true, start_s: 141.7634, end_s: 142.121, p_align: 0.99 },
    { word: 'Another ', success: true, start_s: 142.18257, end_s: 142.552, p_align: 0.99 },
    { word: 'four-star ', success: true, start_s: 142.632, end_s: 143.201, p_align: 0.99 },
    { word: 'hotel ', success: true, start_s: 143.327, end_s: 144.349, p_align: 0.99 },
    { word: 'for ', success: true, start_s: 144.429, end_s: 144.664, p_align: 0.99 },
    { word: 'a ', success: true, start_s: 144.834, end_s: 144.869, p_align: 0.99 },
    { word: 'nervous ', success: true, start_s: 144.942, end_s: 145.38, p_align: 0.99 },
    { word: 'wreck\n\n', success: true, start_s: 145.46, end_s: 146.75762, p_align: 0.99 },
    { word: '[Outro]\nYeah, ', success: true, start_s: 146.78223, end_s: 150.019, p_align: 0.99 },
    { word: 'room ', success: true, start_s: 150.083, end_s: 150.325, p_align: 0.99 },
    { word: 'service\n', success: true, start_s: 150.407, end_s: 153.58475, p_align: 0.99 },
    { word: 'Gaslight ', success: true, start_s: 153.6315, end_s: 154.045, p_align: 0.99 },
    { word: 'on ', success: true, start_s: 154.1375, end_s: 154.23, p_align: 0.99 },
    { word: 'my ', success: true, start_s: 154.326, end_s: 154.469, p_align: 0.99 },
    { word: 'face\n', success: true, start_s: 154.549, end_s: 157.246, p_align: 0.99 },
    { word: 'Albert ', success: true, start_s: 157.35, end_s: 157.723, p_align: 0.99 },
    { word: 'Road ', success: true, start_s: 157.80375, end_s: 158.12, p_align: 0.99 },
    { word: 'suite\n', success: true, start_s: 158.168, end_s: 159.566, p_align: 0.99 },
    { word: 'Keep ', success: true, start_s: 159.62925, end_s: 159.819, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 159.871, end_s: 159.975, p_align: 0.99 },
    { word: 'chain\n\n', success: true, start_s: 160.035, end_s: 160.395, p_align: 0.99 },
  ],
  alignedLyrics: [
    {
      text: 'Checking in again',
      start_s: 3.197,
      end_s: 4.486,
      words: [
        { text: 'Checking', start_s: 3.197, end_s: 3.685 },
        { text: ' in', start_s: 3.685, end_s: 4.086 },
        { text: ' again', start_s: 4.086, end_s: 4.486 },
      ],
    },
    {
      text: 'Albert Road, baby',
      start_s: 5.593,
      end_s: 6.834,
      words: [
        { text: 'Al', start_s: 5.593, end_s: 5.753 },
        { text: 'bert', start_s: 5.809, end_s: 6.016 },
        { text: ' Road,', start_s: 6.016, end_s: 6.391 },
        { text: ' baby', start_s: 6.514, end_s: 6.834 },
      ],
    },
    {
      text: 'Hand over the laces',
      start_s: 9.193,
      end_s: 10.794,
      words: [
        { text: 'Hand', start_s: 9.193, end_s: 9.6 },
        { text: ' over', start_s: 9.603, end_s: 9.926 },
        { text: ' the', start_s: 10.024, end_s: 10.141 },
        { text: ' la', start_s: 10.141, end_s: 10.554 },
        { text: 'ces', start_s: 10.554, end_s: 10.794 },
      ],
    },
    {
      text: 'Uber pulled up to the front glass door',
      start_s: 13.823,
      end_s: 16.007,
      words: [
        { text: 'U', start_s: 13.823, end_s: 13.99 },
        { text: 'ber', start_s: 13.99, end_s: 14.147 },
        { text: ' pulled', start_s: 14.147, end_s: 14.351 },
        { text: ' up', start_s: 14.351, end_s: 14.455 },
        { text: ' to', start_s: 14.455, end_s: 14.64 },
        { text: ' the', start_s: 14.661, end_s: 14.752 },
        { text: ' front', start_s: 14.752, end_s: 15.152 },
        { text: ' glass', start_s: 15.246, end_s: 15.678 },
        { text: ' door', start_s: 15.687, end_s: 16.007 },
      ],
    },
    {
      text: "Nurse looking at me like she's seen it before",
      start_s: 17.062,
      end_s: 19.776,
      words: [
        { text: 'Nur', start_s: 17.062, end_s: 17.179 },
        { text: 'se', start_s: 17.179, end_s: 17.372 },
        { text: ' looking', start_s: 17.518, end_s: 17.876 },
        { text: ' at', start_s: 17.876, end_s: 17.994 },
        { text: ' me', start_s: 17.994, end_s: 18.154 },
        { text: ' like', start_s: 18.175, end_s: 18.356 },
        { text: " she'", start_s: 18.356, end_s: 18.413 },
        { text: 's', start_s: 18.531, end_s: 18.537 },
        { text: ' seen', start_s: 18.537, end_s: 18.809 },
        { text: ' it', start_s: 18.809, end_s: 18.969 },
        { text: ' before', start_s: 19.296, end_s: 19.776 },
      ],
    },
    {
      text: 'Took my designer belt, took my shoestrings',
      start_s: 20.513,
      end_s: 23.604,
      words: [
        { text: 'Took', start_s: 20.513, end_s: 20.78 },
        { text: ' my', start_s: 20.78, end_s: 20.975 },
        { text: ' des', start_s: 21.079, end_s: 21.15 },
        { text: 'igner', start_s: 21.15, end_s: 21.615 },
        { text: ' bel', start_s: 21.751, end_s: 21.78 },
        { text: 't,', start_s: 21.78, end_s: 21.86 },
        { text: ' t', start_s: 21.871, end_s: 21.983 },
        { text: 'ook', start_s: 22.17, end_s: 22.387 },
        { text: ' my', start_s: 22.387, end_s: 22.606 },
        { text: ' shoe', start_s: 22.606, end_s: 22.983 },
        { text: 'strings', start_s: 23.044, end_s: 23.604 },
      ],
    },
    {
      text: 'Left me with my iPhone and my mood swings',
      start_s: 23.945,
      end_s: 27.189,
      words: [
        { text: 'Left', start_s: 23.945, end_s: 24.246 },
        { text: ' me', start_s: 24.246, end_s: 24.438 },
        { text: ' with', start_s: 24.528, end_s: 24.705 },
        { text: ' my', start_s: 24.705, end_s: 24.885 },
        { text: ' i', start_s: 24.954, end_s: 25.053 },
        { text: 'Phone', start_s: 25.316, end_s: 25.716 },
        { text: ' and', start_s: 25.737, end_s: 25.977 },
        { text: ' my', start_s: 26.024, end_s: 26.301 },
        { text: ' mood', start_s: 26.301, end_s: 26.686 },
        { text: ' sw', start_s: 26.686, end_s: 26.773 },
        { text: 'ing', start_s: 26.773, end_s: 26.858 },
        { text: 's', start_s: 26.858, end_s: 27.189 },
      ],
    },
    {
      text: 'Room 34 with a view of the park',
      start_s: 27.689,
      end_s: 30.752,
      words: [
        { text: 'Room', start_s: 27.689, end_s: 28.009 },
        { text: ' 3', start_s: 28.137, end_s: 28.217 },
        { text: '4', start_s: 28.553, end_s: 28.653 },
        { text: ' with', start_s: 29.076, end_s: 29.315 },
        { text: ' a', start_s: 29.315, end_s: 29.395 },
        { text: ' view', start_s: 29.561, end_s: 29.881 },
        { text: ' of', start_s: 30.053, end_s: 30.21 },
        { text: ' the', start_s: 30.21, end_s: 30.432 },
        { text: ' park', start_s: 30.432, end_s: 30.752 },
      ],
    },
    {
      text: 'Sitting in the corner charging rent to the dark',
      start_s: 31.314,
      end_s: 34.437,
      words: [
        { text: 'Sitting', start_s: 31.314, end_s: 31.858 },
        { text: ' in', start_s: 31.858, end_s: 32.081 },
        { text: ' the', start_s: 32.081, end_s: 32.218 },
        { text: ' corner', start_s: 32.218, end_s: 32.698 },
        { text: ' char', start_s: 32.737, end_s: 33.019 },
        { text: 'ging', start_s: 33.019, end_s: 33.28 },
        { text: ' rent', start_s: 33.28, end_s: 33.6 },
        { text: ' to', start_s: 33.69, end_s: 33.85 },
        { text: ' the', start_s: 33.884, end_s: 34.117 },
        { text: ' dark', start_s: 34.117, end_s: 34.437 },
      ],
    },
    {
      text: 'Sign on the dotted line, no sharp objects allowed',
      start_s: 34.764,
      end_s: 38.332,
      words: [
        { text: 'Sign', start_s: 34.764, end_s: 35.106 },
        { text: ' on', start_s: 35.106, end_s: 35.293 },
        { text: ' the', start_s: 35.342, end_s: 35.579 },
        { text: ' do', start_s: 35.579, end_s: 35.717 },
        { text: 'tt', start_s: 35.717, end_s: 35.832 },
        { text: 'ed', start_s: 35.832, end_s: 35.967 },
        { text: ' line,', start_s: 35.967, end_s: 36.286 },
        { text: ' no', start_s: 36.286, end_s: 36.448 },
        { text: ' sharp', start_s: 36.448, end_s: 36.848 },
        { text: ' ob', start_s: 36.961, end_s: 37.121 },
        { text: 'je', start_s: 37.161, end_s: 37.263 },
        { text: 'ct', start_s: 37.263, end_s: 37.346 },
        { text: 's', start_s: 37.346, end_s: 37.772 },
        { text: ' allowed', start_s: 37.772, end_s: 38.332 },
      ],
    },
    {
      text: "I'm a VIP wreck in a sterile-ass crowd",
      start_s: 38.39,
      end_s: 41.881,
      words: [
        { text: "I'", start_s: 38.39, end_s: 38.413 },
        { text: 'm', start_s: 38.509, end_s: 38.541 },
        { text: ' a', start_s: 38.541, end_s: 39.286 },
        { text: ' VIP', start_s: 39.286, end_s: 39.526 },
        { text: ' wreck', start_s: 39.69, end_s: 40.09 },
        { text: ' in', start_s: 40.174, end_s: 40.334 },
        { text: ' a', start_s: 40.374, end_s: 40.513 },
        { text: ' ster', start_s: 40.513, end_s: 40.818 },
        { text: 'ile', start_s: 40.818, end_s: 41.133 },
        { text: '-ass', start_s: 41.14, end_s: 41.465 },
        { text: ' crowd', start_s: 41.465, end_s: 41.881 },
      ],
    },
    {
      text: "Now I'm trading Balenciaga for paper scrubs",
      start_s: 42.671,
      end_s: 46.654,
      words: [
        { text: 'Now', start_s: 42.671, end_s: 42.911 },
        { text: " I'", start_s: 42.918, end_s: 42.931 },
        { text: 'm', start_s: 43.058, end_s: 43.09 },
        { text: ' trading', start_s: 43.09, end_s: 43.65 },
        { text: ' Bal', start_s: 43.679, end_s: 43.766 },
        { text: 'en', start_s: 43.766, end_s: 44.087 },
        { text: 'ci', start_s: 44.087, end_s: 44.711 },
        { text: 'aga', start_s: 44.711, end_s: 44.951 },
        { text: ' for', start_s: 44.975, end_s: 45.215 },
        { text: ' paper', start_s: 45.268, end_s: 45.668 },
        { text: ' sc', start_s: 46.029, end_s: 46.157 },
        { text: 'r', start_s: 46.157, end_s: 46.219 },
        { text: 'ub', start_s: 46.219, end_s: 46.301 },
        { text: 's', start_s: 46.301, end_s: 46.654 },
      ],
    },
    {
      text: 'Looking for a spark in a room without plugs',
      start_s: 47.052,
      end_s: 50.182,
      words: [
        { text: 'Looking', start_s: 47.052, end_s: 47.502 },
        { text: ' for', start_s: 47.502, end_s: 47.742 },
        { text: ' a', start_s: 47.747, end_s: 47.771 },
        { text: ' s', start_s: 47.771, end_s: 47.863 },
        { text: 'park', start_s: 47.863, end_s: 48.369 },
        { text: ' in', start_s: 48.44, end_s: 48.654 },
        { text: ' a', start_s: 48.691, end_s: 48.839 },
        { text: ' room', start_s: 48.879, end_s: 49.316 },
        { text: ' without', start_s: 49.316, end_s: 49.82 },
        { text: ' plug', start_s: 49.82, end_s: 49.899 },
        { text: 's', start_s: 49.899, end_s: 50.182 },
      ],
    },
    {
      text: 'Welcome to the clinic on Albert Road',
      start_s: 50.722,
      end_s: 53.87,
      words: [
        { text: 'Welcome', start_s: 50.722, end_s: 51.228 },
        { text: ' to', start_s: 51.228, end_s: 51.454 },
        { text: ' the', start_s: 51.509, end_s: 51.702 },
        { text: ' cl', start_s: 51.702, end_s: 51.788 },
        { text: 'in', start_s: 51.788, end_s: 51.948 },
        { text: 'ic', start_s: 51.953, end_s: 52.174 },
        { text: ' on', start_s: 52.203, end_s: 52.469 },
        { text: ' Al', start_s: 52.635, end_s: 53.053 },
        { text: 'ber', start_s: 53.062, end_s: 53.144 },
        { text: 't', start_s: 53.144, end_s: 53.48 },
        { text: ' Road', start_s: 53.48, end_s: 53.87 },
      ],
    },
    {
      text: 'Where the rich kids come when their brains explode',
      start_s: 54.193,
      end_s: 57.564,
      words: [
        { text: 'Where', start_s: 54.193, end_s: 54.364 },
        { text: ' the', start_s: 54.364, end_s: 54.508 },
        { text: ' rich', start_s: 54.508, end_s: 54.893 },
        { text: ' kids', start_s: 54.919, end_s: 55.331 },
        { text: ' come', start_s: 55.414, end_s: 55.734 },
        { text: ' when', start_s: 55.846, end_s: 56.088 },
        { text: ' their', start_s: 56.088, end_s: 56.34 },
        { text: ' bra', start_s: 56.34, end_s: 56.479 },
        { text: 'ins', start_s: 56.479, end_s: 57.031 },
        { text: ' expl', start_s: 57.031, end_s: 57.155 },
        { text: 'ode', start_s: 57.155, end_s: 57.564 },
      ],
    },
    {
      text: 'Popping little cups at 8:00 AM sharp',
      start_s: 58.156,
      end_s: 61.144,
      words: [
        { text: 'Popping', start_s: 58.156, end_s: 58.594 },
        { text: ' little', start_s: 58.594, end_s: 59.074 },
        { text: ' cups', start_s: 59.101, end_s: 59.421 },
        { text: ' at', start_s: 59.593, end_s: 59.753 },
        { text: ' 8:', start_s: 59.961, end_s: 60.041 },
        { text: '00', start_s: 60.235, end_s: 60.265 },
        { text: ' A', start_s: 60.265, end_s: 60.432 },
        { text: 'M', start_s: 60.432, end_s: 60.692 },
        { text: ' sharp', start_s: 60.744, end_s: 61.144 },
      ],
    },
    {
      text: 'Singing sad boy anthems on a synthetic harp',
      start_s: 61.357,
      end_s: 64.899,
      words: [
        { text: 'Singing', start_s: 61.357, end_s: 61.788 },
        { text: ' sad', start_s: 61.788, end_s: 62.123 },
        { text: ' boy', start_s: 62.271, end_s: 62.573 },
        { text: ' ant', start_s: 62.783, end_s: 62.954 },
        { text: 'he', start_s: 62.954, end_s: 63.053 },
        { text: 'ms', start_s: 63.053, end_s: 63.278 },
        { text: ' on', start_s: 63.278, end_s: 63.453 },
        { text: ' a', start_s: 63.507, end_s: 63.592 },
        { text: ' synt', start_s: 63.592, end_s: 64.143 },
        { text: 'hetic', start_s: 64.143, end_s: 64.543 },
        { text: ' har', start_s: 64.573, end_s: 64.705 },
        { text: 'p', start_s: 64.705, end_s: 64.899 },
      ],
    },
    {
      text: 'Ramsay got the bill, daddy signed a check',
      start_s: 65.459,
      end_s: 68.716,
      words: [
        { text: 'Ram', start_s: 65.459, end_s: 65.56 },
        { text: 's', start_s: 65.56, end_s: 65.694 },
        { text: 'a', start_s: 65.712, end_s: 65.792 },
        { text: 'y', start_s: 65.806, end_s: 66.013 },
        { text: ' got', start_s: 66.024, end_s: 66.264 },
        { text: ' the', start_s: 66.283, end_s: 66.475 },
        { text: ' bill,', start_s: 66.475, end_s: 66.795 },
        { text: ' daddy', start_s: 67.426, end_s: 67.735 },
        { text: ' signed', start_s: 67.735, end_s: 68.111 },
        { text: ' a', start_s: 68.111, end_s: 68.249 },
        { text: ' check', start_s: 68.249, end_s: 68.716 },
      ],
    },
    {
      text: 'Another four-star hotel for a nervous wreck',
      start_s: 68.716,
      end_s: 72.419,
      words: [
        { text: 'Another', start_s: 68.716, end_s: 69.13 },
        { text: ' four', start_s: 69.13, end_s: 69.534 },
        { text: '-star', start_s: 69.549, end_s: 69.81 },
        { text: ' hotel', start_s: 69.81, end_s: 70.475 },
        { text: ' for', start_s: 71.004, end_s: 71.244 },
        { text: ' a', start_s: 71.311, end_s: 71.472 },
        { text: ' nervous', start_s: 71.5, end_s: 72.019 },
        { text: ' wreck', start_s: 72.019, end_s: 72.419 },
      ],
    },
    {
      text: 'Vitals taken by a saint named Grace',
      start_s: 81.656,
      end_s: 84.781,
      words: [
        { text: 'Vit', start_s: 81.656, end_s: 81.818 },
        { text: 'als', start_s: 81.818, end_s: 82.102 },
        { text: ' taken', start_s: 82.547, end_s: 82.971 },
        { text: ' by', start_s: 83.504, end_s: 83.664 },
        { text: ' a', start_s: 83.727, end_s: 83.772 },
        { text: ' saint', start_s: 83.772, end_s: 84.173 },
        { text: ' named', start_s: 84.184, end_s: 84.381 },
        { text: ' Grace', start_s: 84.381, end_s: 84.781 },
      ],
    },
    {
      text: 'Blood pressure spiking when I look at this place',
      start_s: 85.325,
      end_s: 88.57,
      words: [
        { text: 'Blood', start_s: 85.325, end_s: 85.725 },
        { text: ' pressure', start_s: 85.804, end_s: 86.222 },
        { text: ' sp', start_s: 86.222, end_s: 86.307 },
        { text: 'ik', start_s: 86.307, end_s: 86.726 },
        { text: 'ing', start_s: 86.726, end_s: 86.966 },
        { text: ' when', start_s: 87.142, end_s: 87.426 },
        { text: ' I', start_s: 87.426, end_s: 87.528 },
        { text: ' look', start_s: 87.625, end_s: 87.809 },
        { text: ' at', start_s: 87.809, end_s: 87.969 },
        { text: ' this', start_s: 87.973, end_s: 88.17 },
        { text: ' place', start_s: 88.17, end_s: 88.57 },
      ],
    },
    {
      text: 'Art therapy at 2:00, I painted my phone',
      start_s: 88.721,
      end_s: 92.283,
      words: [
        { text: 'Art', start_s: 88.721, end_s: 88.961 },
        { text: ' the', start_s: 88.969, end_s: 89.213 },
        { text: 'ra', start_s: 89.221, end_s: 89.453 },
        { text: 'py', start_s: 89.479, end_s: 89.639 },
        { text: ' at', start_s: 89.75, end_s: 89.91 },
        { text: ' 2:', start_s: 89.916, end_s: 90.013 },
        { text: '00,', start_s: 90.674, end_s: 90.834 },
        { text: ' I', start_s: 91.11, end_s: 91.19 },
        { text: ' painted', start_s: 91.316, end_s: 91.708 },
        { text: ' my', start_s: 91.708, end_s: 91.949 },
        { text: ' ph', start_s: 91.978, end_s: 92.043 },
        { text: 'one', start_s: 92.043, end_s: 92.283 },
      ],
    },
    {
      text: 'Surrounded by twenty folks completely alone',
      start_s: 92.364,
      end_s: 95.995,
      words: [
        { text: 'Surrounded', start_s: 92.364, end_s: 93.164 },
        { text: ' by', start_s: 93.191, end_s: 93.351 },
        { text: ' twenty', start_s: 93.536, end_s: 94.034 },
        { text: ' folks', start_s: 94.034, end_s: 94.434 },
        { text: ' completely', start_s: 94.614, end_s: 95.414 },
        { text: ' alone', start_s: 95.595, end_s: 95.995 },
      ],
    },
    {
      text: 'Group circle starts, they passed a tissue box',
      start_s: 96.078,
      end_s: 98.929,
      words: [
        { text: 'Gr', start_s: 96.078, end_s: 96.128 },
        { text: 'ou', start_s: 96.128, end_s: 96.167 },
        { text: 'p', start_s: 96.167, end_s: 96.322 },
        { text: ' circle', start_s: 96.322, end_s: 96.698 },
        { text: ' starts,', start_s: 96.698, end_s: 97.206 },
        { text: ' they', start_s: 97.507, end_s: 97.734 },
        { text: ' passed', start_s: 97.734, end_s: 98.056 },
        { text: ' a', start_s: 98.056, end_s: 98.136 },
        { text: ' t', start_s: 98.17, end_s: 98.228 },
        { text: 'iss', start_s: 98.228, end_s: 98.357 },
        { text: 'ue', start_s: 98.357, end_s: 98.653 },
        { text: ' box', start_s: 98.689, end_s: 98.929 },
      ],
    },
    {
      text: "I'm sitting here shivering in grippy hospital socks",
      start_s: 99.126,
      end_s: 102.697,
      words: [
        { text: "I'", start_s: 99.126, end_s: 99.176 },
        { text: 'm', start_s: 99.201, end_s: 99.289 },
        { text: ' sitting', start_s: 99.289, end_s: 99.741 },
        { text: ' here', start_s: 99.741, end_s: 99.967 },
        { text: ' shiver', start_s: 99.967, end_s: 100.422 },
        { text: 'ing', start_s: 100.422, end_s: 100.733 },
        { text: ' in', start_s: 100.745, end_s: 100.949 },
        { text: ' gri', start_s: 100.949, end_s: 101.039 },
        { text: 'pp', start_s: 101.039, end_s: 101.199 },
        { text: 'y', start_s: 101.203, end_s: 101.283 },
        { text: ' hospital', start_s: 101.423, end_s: 102.279 },
        { text: ' so', start_s: 102.279, end_s: 102.457 },
        { text: 'cks', start_s: 102.457, end_s: 102.697 },
      ],
    },
    {
      text: "Told the doctor that I'm fine, just a little off-key",
      start_s: 102.785,
      end_s: 106.189,
      words: [
        { text: 'Told', start_s: 102.785, end_s: 103.091 },
        { text: ' the', start_s: 103.091, end_s: 103.218 },
        { text: ' doctor', start_s: 103.218, end_s: 103.698 },
        { text: ' that', start_s: 103.757, end_s: 103.974 },
        { text: " I'", start_s: 103.974, end_s: 103.993 },
        { text: 'm', start_s: 104.097, end_s: 104.126 },
        { text: ' fine,', start_s: 104.126, end_s: 104.446 },
        { text: ' just', start_s: 104.629, end_s: 104.923 },
        { text: ' a', start_s: 104.923, end_s: 105.003 },
        { text: ' little', start_s: 105.068, end_s: 105.545 },
        { text: ' off', start_s: 105.545, end_s: 105.854 },
        { text: '-key', start_s: 105.927, end_s: 106.189 },
      ],
    },
    {
      text: 'He wrote down three words: private insurance fee',
      start_s: 106.473,
      end_s: 109.767,
      words: [
        { text: 'He', start_s: 106.473, end_s: 106.633 },
        { text: ' wrote', start_s: 106.637, end_s: 106.896 },
        { text: ' down', start_s: 106.896, end_s: 107.216 },
        { text: ' three', start_s: 107.336, end_s: 107.736 },
        { text: ' words:', start_s: 107.78, end_s: 108.18 },
        { text: ' private', start_s: 108.28, end_s: 108.729 },
        { text: ' ins', start_s: 108.729, end_s: 108.913 },
        { text: 'ur', start_s: 108.913, end_s: 109.186 },
        { text: 'ance', start_s: 109.186, end_s: 109.246 },
        { text: ' f', start_s: 109.246, end_s: 109.544 },
        { text: 'ee', start_s: 109.607, end_s: 109.767 },
      ],
    },
    {
      text: 'No belt, no dignity, no Wi-Fi reception',
      start_s: 110.136,
      end_s: 113.64,
      words: [
        { text: 'No', start_s: 110.136, end_s: 110.409 },
        { text: ' bel', start_s: 110.574, end_s: 110.732 },
        { text: 't,', start_s: 110.732, end_s: 110.838 },
        { text: ' no', start_s: 111.016, end_s: 111.265 },
        { text: ' dign', start_s: 111.362, end_s: 111.789 },
        { text: 'ity,', start_s: 111.789, end_s: 112.036 },
        { text: ' no', start_s: 112.147, end_s: 112.39 },
        { text: ' Wi', start_s: 112.39, end_s: 112.637 },
        { text: '-Fi', start_s: 112.637, end_s: 112.908 },
        { text: ' rece', start_s: 113.041, end_s: 113.127 },
        { text: 'ption', start_s: 113.127, end_s: 113.64 },
      ],
    },
    {
      text: 'Just five-star hospitality and self-deception',
      start_s: 113.77,
      end_s: 117.516,
      words: [
        { text: 'Just', start_s: 113.77, end_s: 114.09 },
        { text: ' five', start_s: 114.138, end_s: 114.501 },
        { text: '-star', start_s: 114.593, end_s: 114.991 },
        { text: ' hospital', start_s: 115.024, end_s: 115.981 },
        { text: 'ity', start_s: 115.981, end_s: 116.221 },
        { text: ' and', start_s: 116.276, end_s: 116.377 },
        { text: ' self', start_s: 116.377, end_s: 116.697 },
        { text: '-de', start_s: 116.766, end_s: 116.911 },
        { text: 'ception', start_s: 116.911, end_s: 117.516 },
      ],
    },
    {
      text: 'Welcome to the clinic on Albert Road',
      start_s: 124.249,
      end_s: 127.38,
      words: [
        { text: 'Welcome', start_s: 124.249, end_s: 124.745 },
        { text: ' to', start_s: 124.745, end_s: 124.974 },
        { text: ' the', start_s: 125.02, end_s: 125.218 },
        { text: ' cl', start_s: 125.218, end_s: 125.3 },
        { text: 'in', start_s: 125.3, end_s: 125.454 },
        { text: 'ic', start_s: 125.454, end_s: 125.694 },
        { text: ' on', start_s: 125.723, end_s: 125.965 },
        { text: ' Al', start_s: 126.161, end_s: 126.321 },
        { text: 'bert', start_s: 126.48, end_s: 126.99 },
        { text: ' Road', start_s: 126.99, end_s: 127.38 },
      ],
    },
    {
      text: 'Where the rich kids come when their brains explode',
      start_s: 127.685,
      end_s: 131.188,
      words: [
        { text: 'Where', start_s: 127.685, end_s: 127.878 },
        { text: ' the', start_s: 127.878, end_s: 127.995 },
        { text: ' rich', start_s: 127.995, end_s: 128.412 },
        { text: ' kids', start_s: 128.412, end_s: 128.832 },
        { text: ' come', start_s: 128.921, end_s: 129.241 },
        { text: ' when', start_s: 129.297, end_s: 129.593 },
        { text: ' their', start_s: 129.593, end_s: 129.777 },
        { text: ' bra', start_s: 129.777, end_s: 129.911 },
        { text: 'ins', start_s: 129.911, end_s: 130.559 },
        { text: ' explode', start_s: 130.559, end_s: 131.188 },
      ],
    },
    {
      text: 'Popping little cups at 8:00 AM sharp',
      start_s: 131.665,
      end_s: 134.628,
      words: [
        { text: 'Popping', start_s: 131.665, end_s: 132.084 },
        { text: ' little', start_s: 132.084, end_s: 132.546 },
        { text: ' cups', start_s: 132.546, end_s: 132.866 },
        { text: ' at', start_s: 133.04, end_s: 133.2 },
        { text: ' 8:', start_s: 133.414, end_s: 133.494 },
        { text: '00', start_s: 133.662, end_s: 133.713 },
        { text: ' A', start_s: 133.713, end_s: 133.793 },
        { text: 'M', start_s: 133.872, end_s: 134.123 },
        { text: ' sharp', start_s: 134.197, end_s: 134.628 },
      ],
    },
    {
      text: 'Singing sad boy anthems on a synthetic harp',
      start_s: 134.812,
      end_s: 138.578,
      words: [
        { text: 'Singing', start_s: 134.812, end_s: 135.242 },
        { text: ' sad', start_s: 135.242, end_s: 135.762 },
        { text: ' boy', start_s: 135.764, end_s: 136.004 },
        { text: ' ant', start_s: 136.219, end_s: 136.401 },
        { text: 'he', start_s: 136.401, end_s: 136.49 },
        { text: 'ms', start_s: 136.49, end_s: 136.654 },
        { text: ' on', start_s: 136.67, end_s: 136.894 },
        { text: ' a', start_s: 136.933, end_s: 137.031 },
        { text: ' synt', start_s: 137.031, end_s: 137.512 },
        { text: 'hetic', start_s: 137.512, end_s: 137.912 },
        { text: ' har', start_s: 138.01, end_s: 138.25 },
        { text: 'p', start_s: 138.498, end_s: 138.578 },
      ],
    },
    {
      text: 'Ramsay got the bill, daddy signed a check',
      start_s: 138.895,
      end_s: 142.121,
      words: [
        { text: 'Ram', start_s: 138.895, end_s: 139.011 },
        { text: 's', start_s: 139.011, end_s: 139.195 },
        { text: 'ay', start_s: 139.195, end_s: 139.435 },
        { text: ' got', start_s: 139.435, end_s: 139.694 },
        { text: ' the', start_s: 139.717, end_s: 139.898 },
        { text: ' bill,', start_s: 139.898, end_s: 140.218 },
        { text: ' daddy', start_s: 140.808, end_s: 141.15 },
        { text: ' signed', start_s: 141.15, end_s: 141.484 },
        { text: ' a', start_s: 141.484, end_s: 141.633 },
        { text: ' check', start_s: 141.674, end_s: 142.121 },
      ],
    },
    {
      text: 'Another four-star hotel for a nervous wreck',
      start_s: 142.121,
      end_s: 145.78,
      words: [
        { text: 'Another', start_s: 142.121, end_s: 142.552 },
        { text: ' four', start_s: 142.552, end_s: 142.872 },
        { text: '-star', start_s: 142.907, end_s: 143.201 },
        { text: ' hotel', start_s: 143.201, end_s: 143.831 },
        { text: ' for', start_s: 144.349, end_s: 144.589 },
        { text: ' a', start_s: 144.664, end_s: 144.834 },
        { text: ' nervous', start_s: 144.869, end_s: 145.38 },
        { text: ' wreck', start_s: 145.38, end_s: 145.78 },
      ],
    },
    {
      text: 'Yeah, room service',
      start_s: 146.733,
      end_s: 153.725,
      words: [
        { text: 'Yeah,', start_s: 146.733, end_s: 147.053 },
        { text: ' room', start_s: 149.955, end_s: 150.275 },
        { text: ' serv', start_s: 150.325, end_s: 150.653 },
        { text: 'ic', start_s: 150.69, end_s: 150.85 },
        { text: 'e', start_s: 153.538, end_s: 153.725 },
      ],
    },
    {
      text: 'Gaslight on my face',
      start_s: 153.538,
      end_s: 154.789,
      words: [
        { text: 'Gas', start_s: 153.538, end_s: 153.725 },
        { text: 'light', start_s: 153.725, end_s: 154.045 },
        { text: ' on', start_s: 154.045, end_s: 154.23 },
        { text: ' my', start_s: 154.23, end_s: 154.422 },
        { text: ' face', start_s: 154.469, end_s: 154.789 },
      ],
    },
    {
      text: 'Albert Road suite',
      start_s: 157.246,
      end_s: 158.461,
      words: [
        { text: 'Al', start_s: 157.246, end_s: 157.454 },
        { text: 'bert', start_s: 157.466, end_s: 157.723 },
        { text: ' Road', start_s: 157.723, end_s: 158.046 },
        { text: ' su', start_s: 158.12, end_s: 158.216 },
        { text: 'ite', start_s: 158.216, end_s: 158.461 },
      ],
    },
    {
      text: 'Keep the chain',
      start_s: 159.566,
      end_s: 160.395,
      words: [
        { text: 'Keep', start_s: 159.566, end_s: 159.819 },
        { text: ' the', start_s: 159.819, end_s: 159.975 },
        { text: ' chain', start_s: 159.975, end_s: 160.395 },
      ],
    },
  ],
};

const VELVET_HORIZON_LYRICS = {
  alignmentData: [
    { word: '[Intro]\nNeon ', success: true, start_s: 2.0, end_s: 2.8, p_align: 0.99 },
    { word: 'static ', success: true, start_s: 2.9, end_s: 3.7, p_align: 0.99 },
    { word: 'on ', success: true, start_s: 3.8, end_s: 4.1, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 4.15, end_s: 4.35, p_align: 0.99 },
    { word: 'glass\n', success: true, start_s: 4.4, end_s: 5.8, p_align: 0.99 },
    { word: 'Watch ', success: true, start_s: 6.2, end_s: 6.8, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 6.85, end_s: 7.05, p_align: 0.99 },
    { word: 'midnight ', success: true, start_s: 7.1, end_s: 8.1, p_align: 0.99 },
    { word: 'traffic ', success: true, start_s: 8.15, end_s: 8.9, p_align: 0.99 },
    { word: 'pass\n\n', success: true, start_s: 8.95, end_s: 10.6, p_align: 0.99 },
    { word: '[Chorus]\nHold ', success: true, start_s: 11.4, end_s: 12.1, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 12.15, end_s: 12.4, p_align: 0.99 },
    { word: 'frequency ', success: true, start_s: 12.45, end_s: 13.9, p_align: 0.99 },
    { word: 'until ', success: true, start_s: 14.0, end_s: 14.7, p_align: 0.99 },
    { word: 'the ', success: true, start_s: 14.75, end_s: 14.95, p_align: 0.99 },
    { word: 'dawn\n', success: true, start_s: 15.0, end_s: 16.5, p_align: 0.99 },
    { word: 'Every ', success: true, start_s: 17.0, end_s: 17.7, p_align: 0.99 },
    { word: 'echo ', success: true, start_s: 17.8, end_s: 18.6, p_align: 0.99 },
    { word: 'lingers ', success: true, start_s: 18.7, end_s: 19.6, p_align: 0.99 },
    { word: 'on\n', success: true, start_s: 19.7, end_s: 21.8, p_align: 0.99 },
  ],
  alignedLyrics: [
    {
      text: 'Neon static on the glass',
      start_s: 2.0,
      end_s: 5.8,
      words: [
        { text: 'Ne', start_s: 2.0, end_s: 2.4 },
        { text: 'on', start_s: 2.4, end_s: 2.8 },
        { text: ' sta', start_s: 2.9, end_s: 3.3 },
        { text: 'tic', start_s: 3.3, end_s: 3.7 },
        { text: ' on', start_s: 3.8, end_s: 4.1 },
        { text: ' the', start_s: 4.15, end_s: 4.35 },
        { text: ' glass', start_s: 4.4, end_s: 5.8 },
      ],
    },
    {
      text: 'Watch the midnight traffic pass',
      start_s: 6.2,
      end_s: 10.6,
      words: [
        { text: 'Watch', start_s: 6.2, end_s: 6.8 },
        { text: ' the', start_s: 6.85, end_s: 7.05 },
        { text: ' mid', start_s: 7.1, end_s: 7.55 },
        { text: 'night', start_s: 7.55, end_s: 8.1 },
        { text: ' traf', start_s: 8.15, end_s: 8.5 },
        { text: 'fic', start_s: 8.5, end_s: 8.9 },
        { text: ' pass', start_s: 8.95, end_s: 10.6 },
      ],
    },
    {
      text: 'Hold the frequency until the dawn',
      start_s: 11.4,
      end_s: 16.5,
      words: [
        { text: 'Hold', start_s: 11.4, end_s: 12.1 },
        { text: ' the', start_s: 12.15, end_s: 12.4 },
        { text: ' fre', start_s: 12.45, end_s: 12.9 },
        { text: 'quen', start_s: 12.9, end_s: 13.4 },
        { text: 'cy', start_s: 13.4, end_s: 13.9 },
        { text: ' un', start_s: 14.0, end_s: 14.35 },
        { text: 'til', start_s: 14.35, end_s: 14.7 },
        { text: ' the', start_s: 14.75, end_s: 14.95 },
        { text: ' dawn', start_s: 15.0, end_s: 16.5 },
      ],
    },
    {
      text: 'Every echo lingers on',
      start_s: 17.0,
      end_s: 21.8,
      words: [
        { text: 'Ev', start_s: 17.0, end_s: 17.35 },
        { text: 'ery', start_s: 17.35, end_s: 17.7 },
        { text: ' ech', start_s: 17.8, end_s: 18.2 },
        { text: 'o', start_s: 18.2, end_s: 18.6 },
        { text: ' lin', start_s: 18.7, end_s: 19.15 },
        { text: 'gers', start_s: 19.15, end_s: 19.6 },
        { text: ' on', start_s: 19.7, end_s: 21.8 },
      ],
    },
  ],
};

async function main() {
  // Album 1: Album Artist "St. Jude Motel" -> Album "Room 34 Sessions"
  const album1Dir = path.join(MUSIC_ROOT, 'Room 34 Sessions');
  await fs.mkdir(album1Dir, { recursive: true });

  const albertRoadWav = buildAmbientWav({
    durationSec: 163,
    sampleRate: 8000,
    bpm: 94,
    chords: [
      [220.0, 261.63, 329.63, 392.0], // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 392.0], // G6
      [164.81, 196.0, 246.94, 293.66], // Em7
    ],
    tags: {
      title: 'Albert Road',
      artist: 'St. Jude Motel',
      albumArtist: 'St. Jude Motel',
      album: 'Room 34 Sessions',
      track: '1/2',
      year: '2026',
      genre: 'Alt-Pop',
    },
  });

  const nightShiftWav = buildAmbientWav({
    durationSec: 26,
    sampleRate: 8000,
    bpm: 86,
    chords: [
      [196.0, 233.08, 293.66, 349.23],
      [155.56, 196.0, 233.08, 293.66],
    ],
    tags: {
      title: 'Paper Scrubs (Interlude)',
      artist: 'St. Jude Motel',
      albumArtist: 'St. Jude Motel',
      album: 'Room 34 Sessions',
      track: '2/2',
      year: '2026',
      genre: 'Alt-Pop',
    },
  });

  await fs.writeFile(path.join(album1Dir, 'Albert Road.wav'), albertRoadWav);
  await fs.writeFile(
    path.join(album1Dir, 'Albert Road.json'),
    JSON.stringify(ALBERT_ROAD_LYRICS, null, 2),
    'utf-8'
  );
  await fs.writeFile(path.join(album1Dir, 'Paper Scrubs (Interlude).wav'), nightShiftWav);
  await fs.writeFile(
    path.join(album1Dir, 'Cover.png'),
    generateArtworkPng({
      style: 'orb',
      palette: [
        [15, 23, 42],    // deep midnight slate
        [88, 28, 135],   // ultraviolet plum
        [14, 116, 144],  // clinical cyan
        [244, 114, 182], // neon rose ring
      ],
    })
  );

  // Album 2: Album Artist "Aurelia Vance" -> sorts BEFORE "St. Jude Motel" by album artist!
  const album2Dir = path.join(MUSIC_ROOT, 'Velvet Horizon');
  await fs.mkdir(album2Dir, { recursive: true });

  const velvetWav = buildAmbientWav({
    durationSec: 24,
    sampleRate: 8000,
    bpm: 88,
    chords: [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0], // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 392.0], // G
    ],
    tags: {
      title: 'Neon Static',
      artist: 'Aurelia Vance',
      albumArtist: 'Aurelia Vance',
      album: 'Velvet Horizon',
      track: '1/1',
      year: '2025',
      genre: 'Synthwave',
    },
  });

  await fs.writeFile(path.join(album2Dir, 'Neon Static.wav'), velvetWav);
  await fs.writeFile(
    path.join(album2Dir, 'Neon Static.json'),
    JSON.stringify(VELVET_HORIZON_LYRICS, null, 2),
    'utf-8'
  );
  await fs.writeFile(
    path.join(album2Dir, 'Cover.png'),
    generateArtworkPng({
      style: 'waves',
      palette: [
        [24, 14, 18],    // deep espresso
        [124, 45, 18],   // burnt amber
        [159, 18, 57],   // crimson velvet
        [251, 191, 36],  // golden horizon
      ],
    })
  );

  console.log('Generated demo music library in:', MUSIC_ROOT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
