import { useState } from 'react';
import { cn } from '../lib/ui';

type CardImageProps = {
  src?: string | null;
  alt: string;
  className?: string;
};

export function CardImage({ src, alt, className }: CardImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return (
      <div
        role="img"
        aria-label={`${alt} unavailable`}
        className={cn(
          'grid aspect-[5/7] w-full place-content-center justify-items-center gap-1.5 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] text-center text-xs font-medium text-[var(--muted)]',
          className,
        )}
      >
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="3" y="3" width="18" height="18" rx="3" />
          <circle cx="9" cy="9" r="1.5" />
          <path d="m3 17 5-4 3 3 5-6 5 5" />
        </svg>
        <span>No image</span>
      </div>
    );
  }

  return (
    <img
      className={cn('block aspect-[5/7] w-full object-contain shadow-[var(--shadow-sm)]', className)}
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailedSrc(src)}
      onLoad={() => setFailedSrc(null)}
    />
  );
}
