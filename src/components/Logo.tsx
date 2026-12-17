import { brand } from '../config/brand';

/**
 * Renders the official logo file when configured (unmodified, at its intrinsic
 * proportions). Until then, a plain typographic wordmark stands in.
 */
export function Logo({ className = '' }: { className?: string }) {
  if (brand.logoSrc) {
    return (
      <img
        className={`logo logo--img ${className}`}
        src={brand.logoSrc}
        width={brand.logoWidth}
        height={brand.logoHeight}
        alt={brand.name}
        decoding="async"
      />
    );
  }
  return (
    <span className={`logo logo--text ${className}`} aria-label={brand.name} role="img">
      {brand.name}
    </span>
  );
}
