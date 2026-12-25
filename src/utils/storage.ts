/** localStorage can be missing or blocked (private windows, embedded pages). The game must not care. */
const PREFIX = 'surfing-game:';

export function load(key: string, fallback: number): number {
  try {
    const saved = localStorage.getItem(PREFIX + key);
    const n = saved === null ? NaN : Number(saved);
    return Number.isFinite(n) ? n : fallback;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: number) {
  try {
    localStorage.setItem(PREFIX + key, String(value));
  } catch {
    // Nothing to do: the score simply will not be remembered.
  }
}
