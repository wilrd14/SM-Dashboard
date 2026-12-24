'use client';

import { useState, type ReactNode } from 'react';

import { cn } from '@/shared/ui/cn';

type RemoteImageProps = {
  src: string | null;
  alt: string;
  className: string;
  /** Shown when there is no URL or it no longer works (some networks sign theirs for a few hours). */
  fallback: ReactNode;
};

/** True for an image that failed before hydration, when `onError` was not listening yet. */
export function hasFailed(image: Pick<HTMLImageElement, 'complete' | 'naturalWidth'>): boolean {
  return image.complete && image.naturalWidth === 0;
}

/** Image from a network CDN that gives way to `fallback` when it cannot be loaded. */
export function RemoteImage({ src, alt, className, fallback }: RemoteImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || src === failedSrc) return fallback;

  return (
    // eslint-disable-next-line @next/next/no-img-element -- Remote images come from arbitrary network CDNs.
    <img
      ref={(image) => {
        if (image && hasFailed(image)) setFailedSrc(src);
      }}
      src={src}
      alt={alt}
      onError={() => setFailedSrc(src)}
      // Hides the alt text the browser paints over a broken image until hydration.
      className={cn('text-transparent', className)}
    />
  );
}
