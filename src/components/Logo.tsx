import { brand } from '../config/brand';

/**
 * The official DAZUVO logo, rendered unmodified at its intrinsic proportions.
 * `tone` picks the artwork for the background it sits on: "reversed" (white
 * letterforms) on dark surfaces, "original" (black letterforms) on light ones.
 */
export function Logo({ tone = 'reversed', className = '' }: { tone?: 'reversed' | 'original'; className?: string }) {
  return (
    <img
      className={`logo ${className}`}
      src={brand.logo[tone]}
      width={brand.logo.width}
      height={brand.logo.height}
      alt={brand.name}
      decoding="async"
    />
  );
}
