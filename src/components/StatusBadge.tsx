/**
 * Status (good / warning / serious / critical) always ships as icon + label:
 * the icon carries the status color, the text stays in the text ink.
 */
export type StatusLevel = 'good' | 'warning' | 'serious' | 'critical' | 'neutral';

function Icon({ level }: { level: StatusLevel }) {
  if (level === 'good') {
    return (
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <circle cx="8" cy="8" r="7" className="icon-fill" />
        <path d="M4.5 8.2l2.3 2.3 4.7-4.9" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (level === 'neutral') {
    return (
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <circle cx="8" cy="8" r="7" className="icon-fill" />
        <path d="M8 7v4.5M8 4.6v.1" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (level === 'critical') {
    return (
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d="M5.1 1h5.8L15 5.1v5.8L10.9 15H5.1L1 10.9V5.1z" className="icon-fill" />
        <path d="M8 4.3v4.6M8 11.4v.1" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M8 1.2l7 13H1z" className="icon-fill" strokeLinejoin="round" />
      <path d="M8 5.8v4M8 12.1v.1" stroke={level === 'warning' ? '#0b0b0b' : '#fff'} strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function StatusBadge({ level, label }: { level: StatusLevel; label: string }) {
  return (
    <span className={`status-badge status-${level}`}>
      <Icon level={level} />
      <span>{label}</span>
    </span>
  );
}
