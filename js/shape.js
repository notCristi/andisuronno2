// =====================================================================
//  The bottle's shape and its hammered glass: pure maths, no page, no WebGL.
//  geometry.worker.js runs the heavy part (buildHeavy) off the main thread,
//  so the splash keeps animating while the bottle is being built.
// =====================================================================

// same as THREE.MathUtils.smoothstep
function smoothstep(x, min, max) {
  if (x <= min) return 0;
  if (x >= max) return 1;
  x = (x - min) / (max - min);
  return x * x * (3 - 2 * x);
}

// ---------- bottle shape ----------
export const BW = 2.05, BD = 0.95, BN = 6.5;
export const BODY_TOP = 5.56, SHH = 0.62, FLARE = 0.86;
export const R = 0.615;
export const WALL = 0.075, BASE = 0.34, FILL = 6.22;
export const LW = 2.74, LH = LW * 2304 / 1728, LY = 3.11;
export const RECESS = 0.035;
export const SEG = 256, SQ = 3;
export const BOTTLE_H = 8.65, BOTTLE_MID = 4.35; // full height with cap, and the point it spins around
export const LIQ_TOP = 7.3;

// ---------- noise for the hammered glass ----------
function field(size, seed, octs) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const h = new Float32Array(size * size);
  for (const [cells, amp, ridge] of octs) {
    const g = new Float32Array(cells * cells).map(rnd);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = x / size * cells, fy = y / size * cells;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const v = (i, j) => g[(j % cells) * cells + (i % cells)];
      const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * sx;
      const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * sx;
      let n = a + (b - a) * sy;
      if (ridge) n = (1 - Math.abs(2 * n - 1)) ** 2;
      h[y * size + x] += n * amp;
    }
  }
  let lo = Infinity, hi = -Infinity;
  for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  for (let i = 0; i < h.length; i++) h[i] = (h[i] - lo) / (hi - lo);
  return h;
}
function sampler(h, size) {
  return (u, v) => {
    const fx = ((u % 1) + 1) % 1 * size, fy = ((v % 1) + 1) % 1 * size;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const x1 = (x0 + 1) % size, y1 = (y0 + 1) % size;
    const a = h[y0 * size + x0] * (1 - tx) + h[y0 * size + x1] * tx;
    const b = h[y1 * size + x0] * (1 - tx) + h[y1 * size + x1] * tx;
    return a * (1 - ty) + b * ty;
  };
}
const HS = 256;
let hammerFn = null;
const hammer = (u, v) => (hammerFn ||= makeHammer())(u, v);
function makeHammer() {
  return (() => {
  const base = sampler(field(HS, 11, [[4, 1, 0], [8, .5, 1], [16, .14, 0]]), HS);
  const wx = sampler(field(HS, 23, [[3, 1, 0], [6, .4, 0]]), HS);
  const wy = sampler(field(HS, 37, [[3, 1, 0], [6, .4, 0]]), HS);
  const out = new Float32Array(HS * HS);
  for (let y = 0; y < HS; y++) for (let x = 0; x < HS; x++) {
    const u = x / HS, v = y / HS;
    out[y * HS + x] = base(u + (wx(u, v) - .5) * .22, v + (wy(u, v) - .5) * .35);
  }
  return sampler(out, HS);
})();
}

function normalPixels(h, size, k) {
  const img = { data: new Uint8ClampedArray(size * size * 4) };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const L = h[y * size + (x + size - 1) % size], R = h[y * size + (x + 1) % size];
    const U = h[((y + size - 1) % size) * size + x], D = h[((y + 1) % size) * size + x];
    const nx = (L - R) * k, ny = (U - D) * k, l = Math.hypot(nx, ny, 1), i = (y * size + x) * 4;
    img.data[i] = (nx / l * .5 + .5) * 255; img.data[i + 1] = (ny / l * .5 + .5) * 255;
    img.data[i + 2] = (1 / l * .5 + .5) * 255; img.data[i + 3] = 255;
  }
  return img.data;
}


function ring(a, b, n) {
  const N = 1000, P = [], cum = [0];
  for (let i = 0; i <= N; i++) {
    const t = i / N * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), e = 2 / n;
    P.push([a * Math.sign(c) * Math.abs(c) ** e, b * Math.sign(s) * Math.abs(s) ** e]);
    if (i) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  }
  const out = []; let j = 0;
  for (let k = 0; k <= SEG; k++) {
    const T = k / SEG * cum[N];
    while (j < N - 1 && cum[j + 1] < T) j++;
    const f = (T - cum[j]) / (cum[j + 1] - cum[j] || 1);
    const x = P[j][0] + (P[j + 1][0] - P[j][0]) * f, z = P[j][1] + (P[j + 1][1] - P[j][1]) * f;
    const gx = n / a * Math.sign(x) * Math.abs(x / a) ** (n - 1), gz = n / b * Math.sign(z) * Math.abs(z / b) ** (n - 1);
    const l = Math.hypot(gx, gz) || 1;
    out.push([x, z, gx / l, gz / l]);
  }
  return out;
}
export function rows() {
  const r = [[0, 1.9, .8, BN - 1], [0.04, 1.99, .89, BN], [0.1, BW, BD, BN]];
  for (let y = 0.135; y < BODY_TOP; y += 0.04) r.push([y, BW, BD, BN]);
  const shoulder = p => {
    const c = Math.cos(p), s = Math.sin(p);
    return [BODY_TOP + SHH * s ** (2 / SQ), FLARE + (BW - FLARE) * c ** (2 / SQ), FLARE + (BD - FLARE) * c ** (2 / SQ), 2 + (BN - 2) * c ** 1.2];
  };
  for (let i = 0; i <= 40; i++) r.push(shoulder(i / 40 * Math.PI / 2));
  const yTop = BODY_TOP + SHH;
  for (let i = 1; i <= 10; i++) { const t = i / 10, rr = R + (FLARE - R) * (1 - t) ** 2; r.push([yTop + .3 * t, rr, rr, 2]); }
  for (let y = yTop + .35; y < 7.6; y += 0.05) r.push([y, R, R, 2]);
  r.push([7.62, R, R, 2]);
  const i = r.findIndex(q => q[0] >= FILL), A = r[i - 1], B = r[i], t = (FILL - A[0]) / (B[0] - A[0]);
  r.splice(i, 0, [FILL, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t, A[3] + (B[3] - A[3]) * t, 'fill']);
  return r;
}
function panelSD(x, y) {
  const hx = LW / 2 + .07, hy = LH / 2 + .07, rr = .14;
  const qx = Math.abs(x) - hx + rr, qy = Math.abs(y - LY) - hy + rr;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rr;
}
function dispAt(u, x, y, z, outer) {
  let m = 0.25 + 0.75 * smoothstep(y, 0.08, 0.45);
  m *= 1 - 0.75 * smoothstep(y, BODY_TOP - .1, BODY_TOP + .45);
  if (y > BODY_TOP + SHH) m *= y > BODY_TOP + SHH + .25 ? 0 : 0.4;
  let rec = 0;
  const d = panelSD(x, y);
  m *= smoothstep(d, .03, .22);
  if (outer) rec = -RECESS * (1 - smoothstep(d, -.07, .012));
  return (hammer(u * 5, y / 8.6 * 3.6) - .42) * 0.11 * m + rec;
}
export const faceZ = x => BD * (1 - Math.min(1, Math.abs(x) / BW) ** BN) ** (1 / BN);

export function loft(rs, closeBottom, closeTop, inset = 0) {
  const pos = [], uv = [], idx = [], W = SEG + 1;
  for (const [y, a, b, n] of rs) {
    for (const [i, [x, z, nx, nz]] of ring(a - inset, b - inset, n).entries()) {
      const u = i / SEG, d = dispAt(u, x, y, z, !inset);
      pos.push(x + nx * d, y, z + nz * d); uv.push(u, y / 8.6);
    }
  }
  for (let r = 0; r < rs.length - 1; r++) for (let i = 0; i < SEG; i++) {
    const p = r * W + i; idx.push(p, p + W, p + 1, p + 1, p + W, p + W + 1);
  }
  const fan = (r, up) => {
    const c = pos.length / 3; pos.push(0, rs[r][0], 0); uv.push(.5, .5);
    for (let i = 0; i < SEG; i++) { const p = r * W + i; up ? idx.push(c, p + 1, p) : idx.push(c, p, p + 1); }
  };
  if (closeBottom) fan(0, false);
  if (closeTop) fan(rs.length - 1, true);
  // exactly what THREE.BufferGeometry.setIndex + computeVertexNormals do, without loading three.js here
  const position = new Float32Array(pos), nrm = new Float32Array(position.length);
  const index = new (idx.some(v => v >= 65535) ? Uint32Array : Uint16Array)(idx);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
    const cbx = position[c] - position[b], cby = position[c + 1] - position[b + 1], cbz = position[c + 2] - position[b + 2];
    const abx = position[a] - position[b], aby = position[a + 1] - position[b + 1], abz = position[a + 2] - position[b + 2];
    const nx = cby * abz - cbz * aby, ny = cbz * abx - cbx * abz, nz = cbx * aby - cby * abx;
    for (const v of [a, b, c]) { nrm[v] = nrm[v] + nx; nrm[v + 1] = nrm[v + 1] + ny; nrm[v + 2] = nrm[v + 2] + nz; }
  }
  const unit = (x, y, z, o) => { const k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1); nrm[o] = x * k; nrm[o + 1] = y * k; nrm[o + 2] = z * k; };
  for (let o = 0; o < nrm.length; o += 3) unit(nrm[o], nrm[o + 1], nrm[o + 2], o);
  // the seam: both copies of a ring's first vertex share one averaged normal
  for (let r = 0; r < rs.length; r++) {
    const A = r * W * 3, B = A + SEG * 3;
    unit(nrm[A] + nrm[B], nrm[A + 1] + nrm[B + 1], nrm[A + 2] + nrm[B + 2], A);
    nrm.copyWithin(B, A, A + 3);
  }
  return { index, position, normal: nrm, uv: new Float32Array(uv) };
}

// Everything slow, as plain arrays that can be sent from the worker without copying.
export function buildHeavy() {
  const all = rows();
  const liqRows = [[BASE, BW, BD, BN], ...all.filter(r => r[0] > BASE + .02 && r[0] <= LIQ_TOP)];
  const S = 256, f = field(S, 71, [[5, 1, 0], [10, .6, 1], [20, .25, 1]]), caustic = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { caustic[i * 4] = caustic[i * 4 + 1] = caustic[i * 4 + 2] = f[i] * 255; caustic[i * 4 + 3] = 255; }
  return {
    fineNormal: normalPixels(field(256, 5, [[16, 1, 1], [32, .35, 0]]), 256, 2.2),
    caustic,
    liquid: loft(liqRows, true, false, WALL),
    glass: loft(all, true, false)
  };
}
export const transferables = d => [d.fineNormal.buffer, d.caustic.buffer,
  ...[d.liquid, d.glass].flatMap(g => [g.index.buffer, g.position.buffer, g.normal.buffer, g.uv.buffer])];
