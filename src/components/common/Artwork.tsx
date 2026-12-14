import React, { useState } from 'react';
import { Disc3 } from 'lucide-react';

interface ArtworkProps {
  src?: string | null;
  alt: string;
  className?: string;
  rounded?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full';
}

const radiusMap = {
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
  full: 'rounded-full',
};

export const Artwork: React.FC<ArtworkProps> = ({
  src,
  alt,
  className = 'w-12 h-12',
  rounded = 'lg',
}) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`relative flex items-center justify-center overflow-hidden bg-[#171717] border border-white/10 text-[#666666] shrink-0 ${radiusMap[rounded]} ${className}`}
      >
        <div
          className="absolute inset-0 opacity-40"
          style={{
            background:
              'radial-gradient(circle at 30% 25%, rgba(255,255,255,0.12), transparent 65%)',
          }}
        />
        <Disc3 className="w-1/3 h-1/3 min-w-4 min-h-4 relative z-10" aria-hidden="true" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-[#171717] shrink-0 ${radiusMap[rounded]} ${className}`}
    />
  );
};
