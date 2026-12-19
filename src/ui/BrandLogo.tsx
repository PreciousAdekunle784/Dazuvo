/**
 * The official DAZUVO logo, unmodified: the standard artwork on light themes and
 * the official reversed artwork on dark ones (CSS picks, so there's no flash).
 */
export function BrandLogo({ mark = false }: { mark?: boolean }) {
  const name = mark ? 'dazuvo-mark' : 'dazuvo-logo';
  const size = mark ? { width: 264, height: 208 } : { width: 1079, height: 203 };
  const alt = mark ? '' : 'DAZUVO';
  return (
    <>
      <img className="brand-on-light" src={`/brand/${name}.png`} alt={alt} {...size} />
      <img className="brand-on-dark" src={`/brand/${name}-reversed.png`} alt={alt} {...size} />
    </>
  );
}
