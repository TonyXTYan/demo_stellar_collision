// Kernel projection, light-travel time and a grey photosphere estimate for SPH particles.
// Pure functions (no DOM); the WebGL renderer mirrors projectColumns() and is checked against it by eye only.

// Wendland C2, support 2h, h^3 W(q).
const SIGMA = 21 / (16 * Math.PI);
export const kernel3 = q => q >= 2 ? 0 : SIGMA * (1 - q / 2) ** 4 * (2 * q + 1);

/** h^2 x column integral of the 3-D kernel at projected radius s = R/h, tabulated on [0, 2]. */
export function columnKernelTable(size = 256) {
  const table = new Float32Array(size);
  for (let k = 0; k < size; k++) {
    const s = 2 * k / (size - 1), zmax = Math.sqrt(Math.max(0, 4 - s * s)), m = 64;
    let sum = 0;
    for (let j = 0; j <= m; j++) {  // Simpson in z on [0, zmax]
      const z = zmax * j / m, w = j === 0 || j === m ? 1 : (j % 2 ? 4 : 2);
      sum += w * kernel3(Math.hypot(s, z));
    }
    table[k] = 2 * sum * zmax / (3 * m);
  }
  return table;
}
export const COLUMN = columnKernelTable();
export function column(s) {  // linear interpolation in the table
  if (!(s < 2)) return 0;
  const x = s / 2 * (COLUMN.length - 1), k = Math.floor(x), f = x - k;
  return COLUMN[k] * (1 - f) + COLUMN[Math.min(k + 1, COLUMN.length - 1)] * f;
}

/** Orthonormal image basis. Observer far away along +n; image right = e1, up = e2. */
export const VIEWS = Object.freeze({
  face: {e1: [1, 0, 0], e2: [0, 1, 0], n: [0, 0, 1], label: 'Face-on (orbit plane in view)'},
  edge: {e1: [1, 0, 0], e2: [0, 0, 1], n: [0, -1, 0], label: 'Edge-on (orbit plane seen sideways)'},
});
const dot = (a, x, y, z) => a[0] * x + a[1] * y + a[2] * z;

/**
 * Light-travel time. A distant observer along +n receives at arrival time T (relative to light from the origin)
 * light emitted at t_e solving  t_e - n.x(t_e)/c = T. g(t) = t - n.x(t)/c - T is increasing while |v| < c, so
 * Newton's method from t = T converges; returns positions at the emission times.
 */
export function retarded(replay, T, view, c, out = {}) {
  const n = replay.n, nv = view.n, s = new Float64Array(8);
  for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'h', 'u', 'te']) if (!out[k] || out[k].length !== n) out[k] = new Float32Array(n);
  let worst = 0, iters = 0;
  for (let i = 0; i < n; i++) {
    let t = T;
    for (let k = 0; k < 12; k++) {
      replay.sample(i, t, s);
      const g = t - dot(nv, s[0], s[1], s[2]) / c - T, gp = 1 - dot(nv, s[3], s[4], s[5]) / c;
      const dt = g / gp;
      t -= dt; iters++;
      if (Math.abs(dt) < 1e-10 * (1 + Math.abs(t))) break;
    }
    replay.sample(i, t, s);
    worst = Math.max(worst, Math.abs(t - dot(nv, s[0], s[1], s[2]) / c - T));
    out.x[i] = s[0]; out.y[i] = s[1]; out.z[i] = s[2]; out.vx[i] = s[3]; out.vy[i] = s[4]; out.vz[i] = s[5]; out.h[i] = s[6]; out.u[i] = s[7]; out.te[i] = t;
  }
  out.residual = worst; out.iterations = iters / n;
  return out;
}

/**
 * CPU reference projection onto a side x side grid covering [-extent, extent]^2. Weights per particle mass m:
 * channel 0 column density, 1 column x u, 2 column from star B, 3 column x initial mass fraction.
 */
export function projectColumns(p, view, {side = 128, extent = 3, mass, hscale = 1, origin, tag}) {
  const grid = new Float64Array(4 * side * side), px = 2 * extent / side;
  for (let i = 0; i < p.x.length; i++) {
    const X = dot(view.e1, p.x[i], p.y[i], p.z[i]), Y = dot(view.e2, p.x[i], p.y[i], p.z[i]), h = p.h[i] * hscale;
    const cx = (X + extent) / px - 0.5, cy = (extent - Y) / px - 0.5, r = 2 * h / px;
    const x0 = Math.max(0, Math.ceil(cx - r)), x1 = Math.min(side - 1, Math.floor(cx + r)), y0 = Math.max(0, Math.ceil(cy - r)), y1 = Math.min(side - 1, Math.floor(cy + r));
    const norm = mass / (h * h), u = p.u[i], b = origin ? origin[i] : 0, q = tag ? tag[i] : 0;
    for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
      const w = norm * column(Math.hypot(ix - cx, iy - cy) * px / h);
      if (!w) continue;
      const o = 4 * (iy * side + ix);
      grid[o] += w; grid[o + 1] += w * u; grid[o + 2] += w * b; grid[o + 3] += w * q;
    }
  }
  return {grid, side, extent, pixel: px};
}

// ---------------------------------------------------------------- solar units and the photosphere estimate
export const SOLAR = Object.freeze({
  M: 1.98847e33, R: 6.957e10, G: 6.6743e-8, c: 2.99792458e10, sigma: 5.670374e-5, kB: 1.380649e-16, mH: 1.6735575e-24, Lsun: 3.828e33,
  mu: 0.62, kappa: 0.34, // fully ionised solar mix; electron-scattering opacity 0.2(1+X), X = 0.7
});
export const UNITS = (() => {
  const {M, R, G, c, mu, mH, kB} = SOLAR, v = Math.sqrt(G * M / R);
  return Object.freeze({
    time: Math.sqrt(R ** 3 / (G * M)),        // s per code time unit (1593 s for M = R = 1 solar)
    velocity: v,                               // cm/s
    density: M / R ** 3,                       // g/cm^3
    column: M / R ** 2,                        // g/cm^2
    energy: v * v,                             // erg/g
    temperature: (2 / 3) * mu * mH * v * v / kB, // K per unit specific internal energy (gamma = 5/3)
    c: c / v,                                  // light speed in code units (686.5)
  });
})();

/**
 * Grey photosphere. Each particle is treated as an optically thick parcel whose own outer column sets the
 * depth of its centre, tau_i = kappa rho_i h_i; the grey Eddington relation T^4 = (3/4) T_eff^4 (tau + 2/3) then
 * gives T_eff,i^4 = (4/3) T_i^4 / (tau_i + 2/3). The image is the formal front-to-back sum
 * F = sum_i sigma T_eff,i^4 e^(-tau_front) (1 - e^(-dtau_i)), with dtau_i = kappa x (particle column in the pixel).
 * Returns per-pixel T_eff (K) and the isotropic-equivalent luminosity 4 sum F A (L_sun) for this view.
 * Resolution dependent and without cooling: an estimate, not radiative transfer through a resolved atmosphere.
 */
export function photosphere(p, view, {side = 96, extent = 3, mass, solverMass, eta = 1.4, hscale = 1}) {
  const n = p.x.length, depth = new Float64Array(n), order = new Uint32Array(n);
  for (let i = 0; i < n; i++) { depth[i] = dot(view.n, p.x[i], p.y[i], p.z[i]); order[i] = i; }
  order.sort((a, b) => depth[b] - depth[a]); // nearest the observer first
  const tau = new Float64Array(side * side), flux = new Float64Array(side * side), px = 2 * extent / side;
  const {kappa, sigma, R, Lsun} = SOLAR, Tunit = UNITS.temperature, rhoUnit = UNITS.density;
  let opaque = 0;
  for (const i of order) {
    const h = p.h[i], hd = h * hscale;
    const rho = solverMass * (eta / h) ** 3;            // the solver's own density, rho = m (eta/h)^3
    const T = p.u[i] * Tunit, tauSelf = kappa * rho * rhoUnit * h * R;
    const S = sigma * (4 / 3) * T ** 4 / (tauSelf + 2 / 3);
    const X = dot(view.e1, p.x[i], p.y[i], p.z[i]), Y = dot(view.e2, p.x[i], p.y[i], p.z[i]);
    const cx = (X + extent) / px - 0.5, cy = (extent - Y) / px - 0.5, r = 2 * hd / px;
    const x0 = Math.max(0, Math.ceil(cx - r)), x1 = Math.min(side - 1, Math.floor(cx + r)), y0 = Math.max(0, Math.ceil(cy - r)), y1 = Math.min(side - 1, Math.floor(cy + r));
    const norm = kappa * mass / (hd * hd) * (UNITS.column);
    for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
      const k = iy * side + ix;
      if (tau[k] > 40) continue;
      const dtau = norm * column(Math.hypot(ix - cx, iy - cy) * px / hd);
      if (!dtau) continue;
      flux[k] += S * Math.exp(-tau[k]) * -Math.expm1(-dtau);
      tau[k] += dtau;
      if (tau[k] > 40) opaque++;
    }
  }
  const teff = new Float32Array(side * side);
  let L = 0;
  const area = (px * R) ** 2;
  for (let k = 0; k < flux.length; k++) { teff[k] = (flux[k] / sigma) ** 0.25; L += 4 * flux[k] * area; }
  return {teff, side, extent, luminosity: L / Lsun, opaquePixels: opaque};
}
