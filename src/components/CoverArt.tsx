import { useState } from 'react';
import { Disc3 } from 'lucide-react';

interface CoverArtProps {
  src: string | null;
  alt: string;
  size?: number;
  className?: string;
  glow?: boolean;
}

export function CoverArt({ src, alt, size, className = '', glow = false }: CoverArtProps) {
  const [failed, setFailed] = useState(false);

  const style = size ? { width: size, height: size } : undefined;
  const showImage = Boolean(src) && !failed;

  return (
    <div
      className={`cover-art ${glow ? 'playing-glow' : ''} ${className}`.trim()}
      style={style}
    >
      {showImage ? (
        <img
          src={src!}
          alt={alt}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="cover-art-fallback">
          <Disc3 size={size ? Math.max(18, Math.round(size * 0.42)) : 36} strokeWidth={1.5} />
        </div>
      )}
    </div>
  );
}
