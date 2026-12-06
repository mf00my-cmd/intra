function bounded(name: string, fallback: number, min: number, max: number) {
  const raw = process.env[name];
  if (!raw || !/^\d+$/.test(raw)) return fallback;
  const number = Number(raw);
  return Number.isSafeInteger(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

export const contextLimits = {
  depth: bounded('INTRA_CONTEXT_MAX_DEPTH', 4, 0, 6),
  objects: bounded('INTRA_CONTEXT_MAX_OBJECTS', 24, 1, 48),
  bytes: bounded('INTRA_CONTEXT_MAX_BYTES', 65_536, 16_384, 131_072)
};
