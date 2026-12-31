export function Logo() {
  return (
    <a className="logo" href="#/" aria-label="Tab home page">
      <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="var(--cobalt)" />
        <path d="M9 21 23 11" stroke="var(--butter)" strokeWidth="4" strokeLinecap="round" />
      </svg>
      Tab
    </a>
  );
}
