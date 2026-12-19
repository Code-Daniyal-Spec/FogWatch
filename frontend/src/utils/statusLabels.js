export const STATUS_LABELS = {
  SLEEP_PROTECTED: 'Safe to Sleep',
  LEAVE_NOW: 'Leave Now',
  AT_RISK: 'Connection at Risk',
  LOW_STALE: 'Signal Delayed (>45m)',
  SAFE: 'Safe Connection',
  WATCH: 'Watch',
  HIGH: 'Fresh Signal',
};

export const DATA_SOURCE_LABELS = {
  LIVE_API: 'Live API',
  CACHED: 'Cached',
  STALE: 'Stale (>45m)',
  SIMULATED: 'Simulated',
};

export const DATA_SOURCE_STYLES = {
  LIVE_API: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  CACHED: 'border-sky-300 bg-sky-50 text-sky-900',
  STALE: 'border-amber-300 bg-amber-50 text-amber-900',
  SIMULATED: 'border-[#D1D5CF] bg-white text-[#526066]',
};

export function formatStatusLabel(status) {
  return STATUS_LABELS[status] || status;
}

export function formatDataSourceLabel(source) {
  return DATA_SOURCE_LABELS[source] || DATA_SOURCE_LABELS.SIMULATED;
}

export function getDataSourceStyle(source) {
  return DATA_SOURCE_STYLES[source] || DATA_SOURCE_STYLES.SIMULATED;
}
