function getStorageKey(user) {
  const uid = user?.sub || user?.email;
  return uid ? `fogwatch_trips_${uid}` : null;
}

export function loadSavedTrips(user) {
  const key = getStorageKey(user);
  if (!key || typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveUserTrip(user, tripConfig) {
  const key = getStorageKey(user);
  if (!key || typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  const existing = loadSavedTrips(user);
  const id =
    tripConfig.id ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `trip-${Date.now()}`);

  const nextItem = {
    ...tripConfig,
    id,
    savedAt: Date.now(),
  };

  // Deduplicate by mode + signature label
  const filtered = existing.filter((item) => item.label !== nextItem.label || item.mode !== nextItem.mode);
  const updated = [nextItem, ...filtered].slice(0, 10);

  try {
    window.localStorage.setItem(key, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function deleteSavedTrip(user, tripId) {
  const key = getStorageKey(user);
  if (!key || typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  const updated = loadSavedTrips(user).filter((item) => item.id !== tripId);
  try {
    window.localStorage.setItem(key, JSON.stringify(updated));
  } catch {
    // Ignore
  }
  return updated;
}
