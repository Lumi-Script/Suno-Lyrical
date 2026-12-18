export interface CoverPalette {
  primary: string;   // "r, g, b"
  secondary: string; // "r, g, b"
  accent: string;    // "r, g, b"
}

export const DEFAULT_PALETTE: CoverPalette = {
  primary: '99, 102, 241',   // indigo
  secondary: '15, 23, 42',   // deep slate
  accent: '236, 72, 153',    // rose
};

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case r:
      h = (g - b) / d + (g < b ? 6 : 0);
      break;
    case g:
      h = (b - r) / d + 2;
      break;
    case b:
      h = (r - g) / d + 4;
      break;
  }
  return [h / 6, s, l];
}

export async function extractCoverPalette(imageUrl: string | null): Promise<CoverPalette> {
  if (!imageUrl) return DEFAULT_PALETTE;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const size = 28;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(DEFAULT_PALETTE);
          return;
        }

        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Quantize pixels into 24-bucket hue+brightness clusters
        const buckets = new Map<
          string,
          { r: number; g: number; b: number; count: number; score: number }
        >();

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 180) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const [h, s, l] = rgbToHsl(r, g, b);

          // Skip near-black and near-white extremes for ambient glows
          if (l < 0.08 || l > 0.92) continue;

          const key = `${Math.floor(h * 12)}-${Math.floor(s * 3)}-${Math.floor(l * 3)}`;
          const vibrancy = s * (1 - Math.abs(l - 0.5) * 1.4);
          const existing = buckets.get(key);
          if (existing) {
            existing.r += r;
            existing.g += g;
            existing.b += b;
            existing.count += 1;
            existing.score += 0.25 + vibrancy * 2.2;
          } else {
            buckets.set(key, {
              r,
              g,
              b,
              count: 1,
              score: 0.25 + vibrancy * 2.2,
            });
          }
        }

        const ranked = Array.from(buckets.values())
          .sort((a, b) => b.score - a.score)
          .map((bucket) => ({
            r: Math.round(bucket.r / bucket.count),
            g: Math.round(bucket.g / bucket.count),
            b: Math.round(bucket.b / bucket.count),
          }));

        if (ranked.length === 0) {
          resolve(DEFAULT_PALETTE);
          return;
        }

        const primary = ranked[0];
        // Pick a secondary color reasonably distant from primary
        const secondary =
          ranked.find(
            (c) =>
              Math.abs(c.r - primary.r) +
                Math.abs(c.g - primary.g) +
                Math.abs(c.b - primary.b) >
              110
          ) ?? ranked[Math.min(1, ranked.length - 1)];

        const accent =
          ranked.find(
            (c) =>
              Math.abs(c.r - primary.r) + Math.abs(c.g - primary.g) + Math.abs(c.b - primary.b) >
                150 &&
              Math.abs(c.r - secondary.r) +
                Math.abs(c.g - secondary.g) +
                Math.abs(c.b - secondary.b) >
                90
          ) ?? primary;

        resolve({
          primary: `${primary.r}, ${primary.g}, ${primary.b}`,
          secondary: `${secondary.r}, ${secondary.g}, ${secondary.b}`,
          accent: `${accent.r}, ${accent.g}, ${accent.b}`,
        });
      } catch {
        resolve(DEFAULT_PALETTE);
      }
    };

    img.onerror = () => resolve(DEFAULT_PALETTE);
    img.src = imageUrl;
  });
}
