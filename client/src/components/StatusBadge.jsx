export function StatusBadge({ status }) {
  const normalized = String(status || 'new');
  const label = normalized
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

  let extraClass = '';
  if (normalized === 'in_call') {
    extraClass = ' pill-active';
  } else if (normalized === 'done' || normalized === 'booked') {
    extraClass = ' pill-done';
  }

  return <span className={`pill${extraClass}`}>{label}</span>;
}

export default StatusBadge;

