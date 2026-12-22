export function formatCountdown(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) return { expired: false, label: 'Lifetime', urgent: false };
  const target = new Date(expiresAt).getTime();
  if (!Number.isFinite(target)) return { expired: false, label: 'Lifetime', urgent: false };
  const diff = target - nowMs;
  if (diff <= 0) return { expired: true, label: 'EXPIRED', urgent: true };

  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  const pad = (n) => String(n).padStart(2, '0');
  const label =
    days > 0
      ? `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`
      : `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;

  return { expired: false, label, urgent: diff < 24 * 3600 * 1000 };
}

export function formatDurationLabel(days) {
  const d = Number(days || 0);
  if (d <= 0) return 'Lifetime';
  return d === 1 ? '1 Day' : `${d} Days`;
}
