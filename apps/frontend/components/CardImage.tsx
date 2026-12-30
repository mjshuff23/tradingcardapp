import { useState } from 'react';
import { cn } from '../lib/ui';

type CardImageProps = {
  src?: string | null;
  fallbackSrc?: string | null;
  alt: string;
  className?: string;
};

export function CardImage(props: CardImageProps) {
  return <ImageAttempt key={JSON.stringify([props.src, props.fallbackSrc])} {...props} />;
}

function ImageAttempt({ src, fallbackSrc, alt, className }: CardImageProps) {
  const [failed, setFailed] = useState<string[]>([]);
  const current = [src, fallbackSrc].find(url => url && !failed.includes(url));
  if (!current) {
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
      src={current}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(previous => [...previous, current])}
    />
  );
}
