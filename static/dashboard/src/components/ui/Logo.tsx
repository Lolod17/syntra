/**
 * SYNTRA mark: three stacked layers joined by a single spine — separate
 * sources of truth (docs, decisions, delivery) held in one context.
 */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="logo-mark">
      <path d="M16 18.5 26 23.5 16 28.5 6 23.5Z" fill="none" stroke="var(--slate-500)" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M16 11.5 26 16.5 16 21.5 6 16.5Z" fill="var(--bg)" stroke="var(--text)" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M16 4.5 26 9.5 16 14.5 6 9.5Z" fill="var(--accent)" />
      <path d="M16 14.5V28.5" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="16" cy="21.5" r="1.7" fill="var(--accent)" />
      <circle cx="16" cy="28.5" r="1.7" fill="var(--accent)" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <LogoMark />
      <span className="logo__word">SYNTRA</span>
    </span>
  );
}
