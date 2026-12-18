export const STATUS_LABELS = {
  SLEEP_PROTECTED: 'Safe to Sleep',
  LEAVE_NOW: 'Leave Now',
  AT_RISK: 'Connection at Risk',
  LOW_STALE: 'Signal Delayed (>45m)',
  SAFE: 'Safe Connection',
  WATCH: 'Watch',
  HIGH: 'Fresh Signal',
};

export function formatStatusLabel(status) {
  return STATUS_LABELS[status] || status;
}
