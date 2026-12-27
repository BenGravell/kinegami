// Five seconds along a fixed Cartesian axis. The terminal velocity is w and acceleration is zero.
// k is the log ratio of early to late progress odds. k=0 gives ordinary time.
export const duration = 5;

export function axis(p, v, a, end, w, k = 0) {
  const T = duration,
    r = Math.exp(k);
  // Convert physical boundary derivatives to derivatives wrt warped phase z.
  const b = (T * v) / r,
    c = (T * T * a + 2 * b * r * (r - 1)) / (2 * r * r);
  const d = end - p - b - c,
    e = T * w * r - b - 2 * c;
  const h = T * w * r * (r - 1) - c;
  const f = 10 * d - 4 * e + h,
    g = -15 * d + 7 * e - 2 * h,
    j = 6 * d - 3 * e + h;
  return (t) => {
    const u = t / T,
      den = 1 + (r - 1) * u,
      z = (r * u) / den;
    const dz = r / (T * den * den),
      ddz = (-2 * (r - 1) * dz) / (T * den);
    const slope = b + z * (2 * c + z * (3 * f + z * (4 * g + 5 * j * z)));
    const second = 2 * c + z * (6 * f + z * (12 * g + 20 * j * z));
    return {
      p: p + z * (b + z * (c + z * (f + z * (g + z * j)))),
      v: slope * dz,
      a: second * dz * dz + slope * ddz,
    };
  };
}
