/** The shooting star, same shapes as web/public/favicon.svg, without the tile. */
export function StarMark({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="2 2.6 12 12" aria-hidden>
      <path d="M12.6 4.6 Q8.2 9.4 2.6 13.6 Q7.6 8.8 11.4 3.4 Z" fill="currentColor" opacity="0.55" />
      <circle cx="12" cy="4" r="1.7" fill="currentColor" />
    </svg>
  );
}
