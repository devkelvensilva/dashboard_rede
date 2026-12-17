/** Agrupa pontos em buckets alinhados (média) para limitar o volume enviado ao gráfico. */
export function bucketize(points: [number, number][], bucketSec: number): [number, number][] {
  if (bucketSec <= 1) return points;
  const m = new Map<number, { s: number; n: number }>();
  for (const [t, v] of points) {
    const k = Math.floor(t / bucketSec) * bucketSec;
    const a = m.get(k);
    if (a) {
      a.s += v;
      a.n++;
    } else m.set(k, { s: v, n: 1 });
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([k, a]) => [k, a.s / a.n]);
}

export const bucketFor = (rangeSec: number, maxPoints = 500) => Math.max(1, Math.ceil(rangeSec / maxPoints));
