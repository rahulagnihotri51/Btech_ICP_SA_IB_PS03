// Keeps only well formed keystrokes: { k: non-empty string, t: number >= 0 }.
export function cleanKeys(keys) {
  if (!Array.isArray(keys)) return [];
  return keys.filter(
    (key) => typeof key?.k === 'string' && key.k !== '' && Number.isFinite(key.t) && key.t >= 0,
  );
}
