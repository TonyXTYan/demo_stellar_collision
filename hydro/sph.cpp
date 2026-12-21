// Newtonian SPH for stellar encounters and its verification problems.
//
// Method (Price 2012, J. Comput. Phys. 231, 759; Price et al. 2018 Phantom paper):
//   * Wendland C2 kernel, compact support 2h; h_i = eta (m/rho_i)^(1/3) solved with rho by Newton iteration.
//   * grad-h ("Omega") terms in the pressure force and the pressure work, so the hydro force is exactly
//     derived from the discrete Lagrangian and conserves energy and momentum to round-off.
//   * Monaghan (1997) signal-velocity artificial viscosity with a Balsara (1995) switch, and Price (2008)
//     artificial conductivity with v_sig = |v_ij . r_ij| (vanishes in hydrostatic equilibrium; Wadsley 2017).
//   * Barnes-Hut octree gravity (monopole + quadrupole, opening angle theta) with fixed Plummer softening.
//     The same octree, carrying the largest h in every node, finds hydro neighbours.
//   * Kick-drift-kick leapfrog with a global step: C_cour h/v_sig and 0.25 sqrt(h/|a|).
// Units: G = 1. For stars: M_star_1 = 1, R_star_1 = 1, time unit sqrt(R^3/(G M)).
//
// Usage:  sph MODE key=value ...
//   MODE star     relax one polytrope and write it (n=, mass=, radius=, N=, out=)
//   MODE collide  two relaxed stars on a Kepler orbit (a=, b=, rp=, r0=, ... see main)
//   MODE sod      3-D periodic shock tube (gamma 1.4), writes a profile
//   MODE sedov    3-D periodic point blast, writes a profile
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <map>
#include <numeric>
#include <random>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>
#ifdef _OPENMP
#include <omp.h>
#endif

using std::vector;
namespace fs = std::filesystem;
constexpr double PI = 3.14159265358979323846;
constexpr double SIGMA = 21.0 / (16.0 * PI);  // Wendland C2 3-D normalisation, support 2h

// ---------------------------------------------------------------- kernel
inline double kW(double q) {  // h^3 W
  if (q >= 2) return 0;
  double z = 1 - 0.5 * q, z2 = z * z;
  return SIGMA * z2 * z2 * (2 * q + 1);
}
inline double kF(double q) {  // h^5 (dW/dr)/r
  if (q >= 2) return 0;
  double z = 1 - 0.5 * q;
  return -5 * SIGMA * z * z * z;
}
inline double kdWdh(double q) {  // h^4 dW/dh = -(3 W + q dW/dq) h^3
  if (q >= 2) return 0;
  double z = 1 - 0.5 * q;
  double w = SIGMA * z * z * z * z * (2 * q + 1), dq = -5 * SIGMA * q * z * z * z;
  return -(3 * w + q * dq);
}

// ---------------------------------------------------------------- options
struct Opts {
  std::map<std::string, std::string> kv;
  double num(const std::string& k, double d) const { auto i = kv.find(k); return i == kv.end() ? d : std::stod(i->second); }
  std::string str(const std::string& k, const std::string& d) const { auto i = kv.find(k); return i == kv.end() ? d : i->second; }
};

// ---------------------------------------------------------------- state
struct Gas {
  int n = 0;
  double m = 0, gamma = 5.0 / 3.0, eta = 1.4, eps = 0.03, theta = 0.5, cour = 0.3, alpha = 1.0, alphau = 1.0;
  bool gravity = true, balsara = true, periodic = false;
  double L[3] = {1, 1, 1}, lo[3] = {0, 0, 0};
  vector<double> x, y, z, vx, vy, vz, ax, ay, az, u, du, h, rho, om, P, cs, divv, curl, fb, phi, vsig, heat, dheat;
  vector<int> id;
  vector<float> tag;  // per-particle tracer (initial enclosed mass fraction)
  vector<uint8_t> origin;
  void resize(int N) {
    n = N;
    for (auto* a : {&x, &y, &z, &vx, &vy, &vz, &ax, &ay, &az, &u, &du, &h, &rho, &om, &P, &cs, &divv, &curl, &fb, &phi, &vsig, &heat, &dheat}) a->assign(N, 0.0);
    id.resize(N); std::iota(id.begin(), id.end(), 0);
    tag.assign(N, 0); origin.assign(N, 0);
  }
  void wrap(double& d, int k) const {
    if (!periodic) return;
    if (d > 0.5 * L[k]) d -= L[k];
    else if (d < -0.5 * L[k]) d += L[k];
  }
};

// ---------------------------------------------------------------- octree
struct Node {
  double bmin[3], bmax[3], com[3], mass, q[6], hmax, size;
  int start, count, child;  // child: first of 8 consecutive slots (-1 for leaf); empty children have count 0
};
struct Tree {
  vector<Node> nodes;
  vector<int> idx;
  const Gas* g = nullptr;
  static constexpr int LEAF = 8;
  void build(const Gas& gas) {
    g = &gas;
    idx.resize(gas.n); std::iota(idx.begin(), idx.end(), 0);
    nodes.clear(); nodes.reserve(gas.n);
    double mn[3] = {1e300, 1e300, 1e300}, mx[3] = {-1e300, -1e300, -1e300};
    for (int i = 0; i < gas.n; i++) {
      double p[3] = {gas.x[i], gas.y[i], gas.z[i]};
      for (int k = 0; k < 3; k++) { mn[k] = std::min(mn[k], p[k]); mx[k] = std::max(mx[k], p[k]); }
    }
    double c[3], half = 0;
    for (int k = 0; k < 3; k++) { c[k] = 0.5 * (mn[k] + mx[k]); half = std::max(half, 0.5 * (mx[k] - mn[k])); }
    half = half * 1.0001 + 1e-12;
    nodes.push_back({});
    split(0, 0, gas.n, c, half, 0);
  }
  void split(int ni, int s, int cnt, const double c[3], double half, int depth) {
    nodes[ni].start = s; nodes[ni].count = cnt; nodes[ni].child = -1;
    if (cnt <= LEAF || depth > 40) { moments(ni); return; }
    // Partition indices into octants.
    int counts[8] = {0};
    auto oct = [&](int i) { return (g->x[i] > c[0]) | ((g->y[i] > c[1]) << 1) | ((g->z[i] > c[2]) << 2); };
    for (int k = s; k < s + cnt; k++) counts[oct(idx[k])]++;
    int off[8], run = s;
    for (int o = 0; o < 8; o++) { off[o] = run; run += counts[o]; }
    vector<int> tmp(idx.begin() + s, idx.begin() + s + cnt);
    int pos[8]; std::copy(off, off + 8, pos);
    for (int i : tmp) idx[pos[oct(i)]++] = i;
    int first = nodes.size();
    nodes.resize(first + 8);
    nodes[ni].child = first;
    for (int o = 0; o < 8; o++) {
      double cc[3] = {c[0] + ((o & 1) ? .5 : -.5) * half, c[1] + ((o & 2) ? .5 : -.5) * half, c[2] + ((o & 4) ? .5 : -.5) * half};
      if (counts[o]) split(first + o, off[o], counts[o], cc, 0.5 * half, depth + 1);
      else { nodes[first + o] = Node{}; nodes[first + o].count = 0; nodes[first + o].child = -1; nodes[first + o].start = off[o]; }
    }
    moments(ni);
  }
  void moments(int ni) {
    Node& nd = nodes[ni];
    for (int k = 0; k < 3; k++) { nd.bmin[k] = 1e300; nd.bmax[k] = -1e300; nd.com[k] = 0; }
    nd.mass = 0; nd.hmax = 0; std::fill(nd.q, nd.q + 6, 0.0);
    for (int k = nd.start; k < nd.start + nd.count; k++) {
      int i = idx[k];
      double p[3] = {g->x[i], g->y[i], g->z[i]};
      for (int a = 0; a < 3; a++) { nd.bmin[a] = std::min(nd.bmin[a], p[a]); nd.bmax[a] = std::max(nd.bmax[a], p[a]); nd.com[a] += g->m * p[a]; }
      nd.mass += g->m; nd.hmax = std::max(nd.hmax, g->h[i]);
    }
    if (nd.mass > 0) for (int a = 0; a < 3; a++) nd.com[a] /= nd.mass;
    for (int k = nd.start; k < nd.start + nd.count; k++) {
      int i = idx[k];
      double d[3] = {g->x[i] - nd.com[0], g->y[i] - nd.com[1], g->z[i] - nd.com[2]}, r2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      nd.q[0] += g->m * (3 * d[0] * d[0] - r2); nd.q[1] += g->m * (3 * d[1] * d[1] - r2); nd.q[2] += g->m * (3 * d[2] * d[2] - r2);
      nd.q[3] += g->m * 3 * d[0] * d[1]; nd.q[4] += g->m * 3 * d[0] * d[2]; nd.q[5] += g->m * 3 * d[1] * d[2];
    }
    nd.size = std::max({nd.bmax[0] - nd.bmin[0], nd.bmax[1] - nd.bmin[1], nd.bmax[2] - nd.bmin[2], 0.0});
  }
  // Refresh hmax only (h changes after the tree is built).
  double refreshH(int ni) {
    Node& nd = nodes[ni];
    double hm = 0;
    if (nd.count == 0) { nd.hmax = 0; return 0; }
    if (nd.child < 0) for (int k = nd.start; k < nd.start + nd.count; k++) hm = std::max(hm, g->h[idx[k]]);
    else for (int o = 0; o < 8; o++) hm = std::max(hm, refreshH(nd.child + o));
    return nd.hmax = hm;
  }
  // Squared distance from point to node box along periodic minimum image.
  double boxDist2(const Node& nd, const double p[3]) const {
    double d2 = 0;
    for (int a = 0; a < 3; a++) {
      double d = 0;
      if (p[a] < nd.bmin[a]) d = nd.bmin[a] - p[a];
      else if (p[a] > nd.bmax[a]) d = p[a] - nd.bmax[a];
      if (g->periodic) d = std::max(0.0, std::min(d, g->L[a] - (nd.bmax[a] - nd.bmin[a]) - d));
      d2 += d * d;
    }
    return d2;
  }
  // Particles within distance R of node G's box (candidates for every particle of G).
  void gatherBox(const Node& G, double R, vector<int>& out) const {
    out.clear();
    int stack[512], sp = 0; stack[sp++] = 0;
    while (sp) {
      const Node& nd = nodes[stack[--sp]];
      if (!nd.count) continue;
      double d2 = 0;
      for (int a = 0; a < 3; a++) {
        double d = std::max({0.0, G.bmin[a] - nd.bmax[a], nd.bmin[a] - G.bmax[a]});
        if (g->periodic) d = std::max(0.0, std::min(d, g->L[a] - (std::max(G.bmax[a], nd.bmax[a]) - std::min(G.bmin[a], nd.bmin[a]))));
        d2 += d * d;
      }
      if (d2 >= R * R) continue;
      if (nd.child < 0) for (int k = nd.start; k < nd.start + nd.count; k++) out.push_back(idx[k]);
      else for (int o = 0; o < 8; o++) stack[sp++] = nd.child + o;
    }
  }
  vector<int> leaves() const {
    vector<int> out;
    for (size_t k = 0; k < nodes.size(); k++) if (nodes[k].child < 0 && nodes[k].count) out.push_back(k);
    return out;
  }
  // Neighbours j with |r_ij| < max(R, 2 h_j) when symmetric, else < R.
  void gather(const double p[3], double R, bool symmetric, vector<int>& out) const {
    out.clear();
    int stack[512], sp = 0; stack[sp++] = 0;
    while (sp) {
      const Node& nd = nodes[stack[--sp]];
      if (!nd.count) continue;
      double reach = symmetric ? std::max(R, 2 * nd.hmax) : R;
      if (boxDist2(nd, p) >= reach * reach) continue;
      if (nd.child < 0) {
        for (int k = nd.start; k < nd.start + nd.count; k++) {
          int j = idx[k];
          double dx = p[0] - g->x[j], dy = p[1] - g->y[j], dz = p[2] - g->z[j];
          g->wrap(dx, 0); g->wrap(dy, 1); g->wrap(dz, 2);
          double r2 = dx * dx + dy * dy + dz * dz, rr = symmetric ? std::max(R, 2 * g->h[j]) : R;
          if (r2 < rr * rr) out.push_back(j);
        }
      } else for (int o = 0; o < 8; o++) stack[sp++] = nd.child + o;
    }
  }
  // Group walk: one interaction list per group of <= GROUP particles, then a tight evaluation loop.
  // A node is used as a multipole only if it is outside the group's box and size < theta * distance from its
  // centre of mass to that box, which is at least as strict as the per-particle criterion.
  static constexpr int GROUP = 32;
  void gravityAll(vector<double>& gx, vector<double>& gy, vector<double>& gz, vector<double>& pot) const {
    vector<int> groups; { int st[512], sp = 0; st[sp++] = 0;
      while (sp) { int ni = st[--sp]; const Node& nd = nodes[ni]; if (!nd.count) continue;
        if (nd.count <= GROUP || nd.child < 0) groups.push_back(ni); else for (int o = 0; o < 8; o++) st[sp++] = nd.child + o; } }
    const double e2 = g->eps * g->eps, th2 = g->theta * g->theta;
#pragma omp parallel
    {
      vector<int> mp, direct;
#pragma omp for schedule(dynamic, 4)
      for (size_t gi = 0; gi < groups.size(); gi++) {
        const Node& G = nodes[groups[gi]];
        mp.clear(); direct.clear();
        int st[512], sp = 0; st[sp++] = 0;
        while (sp) {
          int ni = st[--sp]; const Node& nd = nodes[ni]; if (!nd.count) continue;
          double d2 = boxDist2(G, nd.com);
          bool overlap = nd.bmax[0] >= G.bmin[0] && nd.bmin[0] <= G.bmax[0] && nd.bmax[1] >= G.bmin[1] && nd.bmin[1] <= G.bmax[1] &&
                         nd.bmax[2] >= G.bmin[2] && nd.bmin[2] <= G.bmax[2];
          if (!overlap && nd.size * nd.size < th2 * d2) { mp.push_back(ni); continue; }
          if (nd.child < 0) { for (int k = nd.start; k < nd.start + nd.count; k++) direct.push_back(idx[k]); continue; }
          for (int o = 0; o < 8; o++) st[sp++] = nd.child + o;
        }
        for (int k = G.start; k < G.start + G.count; k++) {
          int i = idx[k];
          const double px = g->x[i], py = g->y[i], pz = g->z[i];
          double ax = 0, ay = 0, az = 0, ph = 0;
          for (int j : direct) {
            if (j == i) continue;
            double dx = px - g->x[j], dy = py - g->y[j], dz = pz - g->z[j], inv = 1 / std::sqrt(dx * dx + dy * dy + dz * dz + e2), f = g->m * inv * inv * inv;
            ax -= f * dx; ay -= f * dy; az -= f * dz; ph -= g->m * inv;
          }
          for (int ni : mp) {
            const Node& nd = nodes[ni];
            double d[3] = {px - nd.com[0], py - nd.com[1], pz - nd.com[2]}, r2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
            double inv = 1 / std::sqrt(r2 + e2), f = nd.mass * inv * inv * inv;
            ax -= f * d[0]; ay -= f * d[1]; az -= f * d[2]; ph -= nd.mass * inv;
            double i2 = 1 / r2, i5 = i2 * i2 * std::sqrt(i2), i7 = i5 * i2;
            const double* q = nd.q;
            double Qd0 = q[0] * d[0] + q[3] * d[1] + q[4] * d[2], Qd1 = q[3] * d[0] + q[1] * d[1] + q[5] * d[2], Qd2 = q[4] * d[0] + q[5] * d[1] + q[2] * d[2];
            double dQd = d[0] * Qd0 + d[1] * Qd1 + d[2] * Qd2;
            ph -= 0.5 * dQd * i5;
            ax += Qd0 * i5 - 2.5 * dQd * d[0] * i7; ay += Qd1 * i5 - 2.5 * dQd * d[1] * i7; az += Qd2 * i5 - 2.5 * dQd * d[2] * i7;
          }
          gx[i] = ax; gy[i] = ay; gz[i] = az; pot[i] = ph;
        }
      }
    }
  }
  // Softened gravitational acceleration and potential at particle i.
  void gravity(int i, double& gx, double& gy, double& gz, double& pot) const {
    const double p[3] = {g->x[i], g->y[i], g->z[i]}, e2 = g->eps * g->eps, th2 = g->theta * g->theta;
    gx = gy = gz = pot = 0;
    int stack[512], sp = 0; stack[sp++] = 0;
    while (sp) {
      const Node& nd = nodes[stack[--sp]];
      if (!nd.count) continue;
      double d[3] = {p[0] - nd.com[0], p[1] - nd.com[1], p[2] - nd.com[2]}, r2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      bool inside = p[0] >= nd.bmin[0] - 1e-12 && p[0] <= nd.bmax[0] + 1e-12 && p[1] >= nd.bmin[1] - 1e-12 && p[1] <= nd.bmax[1] + 1e-12 &&
                    p[2] >= nd.bmin[2] - 1e-12 && p[2] <= nd.bmax[2] + 1e-12;
      if (nd.child >= 0 && (inside || nd.size * nd.size >= th2 * r2)) { for (int o = 0; o < 8; o++) stack[sp++] = nd.child + o; continue; }
      if (nd.child < 0 && (inside || nd.size * nd.size >= th2 * r2)) {
        for (int k = nd.start; k < nd.start + nd.count; k++) {
          int j = idx[k]; if (j == i) continue;
          double dx = p[0] - g->x[j], dy = p[1] - g->y[j], dz = p[2] - g->z[j], s2 = dx * dx + dy * dy + dz * dz + e2, inv = 1 / std::sqrt(s2), f = g->m * inv * inv * inv;
          gx -= f * dx; gy -= f * dy; gz -= f * dz; pot -= g->m * inv;
        }
        continue;
      }
      double s2 = r2 + e2, inv = 1 / std::sqrt(s2), f = nd.mass * inv * inv * inv;
      gx -= f * d[0]; gy -= f * d[1]; gz -= f * d[2]; pot -= nd.mass * inv;
      // Quadrupole (unsoftened; only used for well-separated nodes).
      double r = std::sqrt(r2), i2 = 1 / r2, i5 = i2 * i2 / r, i7 = i5 * i2;
      const double* q = nd.q;
      double Qd[3] = {q[0] * d[0] + q[3] * d[1] + q[4] * d[2], q[3] * d[0] + q[1] * d[1] + q[5] * d[2], q[4] * d[0] + q[5] * d[1] + q[2] * d[2]};
      double dQd = d[0] * Qd[0] + d[1] * Qd[1] + d[2] * Qd[2];
      pot -= 0.5 * dQd * i5;
      gx += Qd[0] * i5 - 2.5 * dQd * d[0] * i7; gy += Qd[1] * i5 - 2.5 * dQd * d[1] * i7; gz += Qd[2] * i5 - 2.5 * dQd * d[2] * i7;
    }
  }
};

// ---------------------------------------------------------------- physics
struct Solver {
  Gas& g;
  Tree tree;
  int polyMode = 0;       // 1: relax with fixed per-particle entropy A_i: P = A_i rho^gamma (u from rho each step)
  vector<double> polyA;
  vector<vector<int>> nb;  // own-h neighbours from the density pass
  long steps = 0;
  explicit Solver(Gas& gas) : g(gas) {}

  void density() {
    tree.build(g);
    nb.resize(g.n);
    vector<int> leafs = tree.leaves();
#pragma omp parallel
    {
      vector<int> list, cand;
#pragma omp for schedule(dynamic, 8)
      for (size_t li = 0; li < leafs.size(); li++) {
       const Node& G = tree.nodes[leafs[li]];
       double Rg = 0;
       for (int k = G.start; k < G.start + G.count; k++) Rg = std::max(Rg, 2.4 * (g.h[tree.idx[k]] > 0 ? g.h[tree.idx[k]] : 0.1));
       tree.gatherBox(G, Rg, cand);
       for (int t = G.start; t < G.start + G.count; t++) {
        int i = tree.idx[t];
        const double p[3] = {g.x[i], g.y[i], g.z[i]};
        double hh = g.h[i] > 0 ? g.h[i] : 0.1;
        double R = 2.4 * hh;
        list.clear();
        for (int j : cand) {
          double dx = p[0] - g.x[j], dy = p[1] - g.y[j], dz = p[2] - g.z[j];
          g.wrap(dx, 0); g.wrap(dy, 1); g.wrap(dz, 2);
          if (dx * dx + dy * dy + dz * dz < R * R) list.push_back(j);
        }
        double rhoS = 0, dS = 0;
        bool ok = false;
        for (int it = 0; it < 60; it++) {
          if (2 * hh > R) { R = 2.4 * hh; tree.gather(p, R, false, list); }
          rhoS = 0; dS = 0;
          double ih = 1 / hh, ih3 = ih * ih * ih;
          for (int j : list) {
            double dx = p[0] - g.x[j], dy = p[1] - g.y[j], dz = p[2] - g.z[j];
            g.wrap(dx, 0); g.wrap(dy, 1); g.wrap(dz, 2);
            double q = std::sqrt(dx * dx + dy * dy + dz * dz) * ih;
            rhoS += g.m * kW(q) * ih3; dS += g.m * kdWdh(q) * ih3 * ih;
          }
          double rhoH = g.m * std::pow(g.eta / hh, 3), f = rhoS - rhoH, fp = dS + 3 * rhoH / hh;
          double hn = hh - f / fp;
          if (!(fp > 0) || !std::isfinite(hn)) hn = hh * (rhoS < rhoH ? 1.2 : 0.85);
          hn = std::min(1.25 * hh, std::max(0.8 * hh, hn));
          if (std::abs(hn - hh) < 1e-6 * hh) { hh = hn; ok = true; break; }
          hh = hn;
        }
        if (!ok) {  // Final consistent evaluation at the last h; report non-convergence rarely.
          static int warned = 0;
          if (warned++ < 5) fprintf(stderr, "warning: h iteration not converged for particle %d\n", g.id[i]);
        }
        // Consistent final sums at hh.
        if (2 * hh > R) { R = 2.4 * hh; tree.gather(p, R, false, list); }
        rhoS = 0; dS = 0;
        double ih = 1 / hh, ih3 = ih * ih * ih;
        vector<int>& mine = nb[i]; mine.clear();
        for (int j : list) {
          double dx = p[0] - g.x[j], dy = p[1] - g.y[j], dz = p[2] - g.z[j];
          g.wrap(dx, 0); g.wrap(dy, 1); g.wrap(dz, 2);
          double q = std::sqrt(dx * dx + dy * dy + dz * dz) * ih;
          if (q >= 2) continue;
          mine.push_back(j);
          rhoS += g.m * kW(q) * ih3; dS += g.m * kdWdh(q) * ih3 * ih;
        }
        g.h[i] = hh; g.rho[i] = rhoS;
        g.om[i] = 1 + hh / (3 * rhoS) * dS;
        if (!(g.om[i] > 0.05)) g.om[i] = 0.05;  // guard; never reached in the runs reported
       }
      }
    }
    tree.refreshH(0);
    // EOS
    for (int i = 0; i < g.n; i++) {
      if (polyMode) g.u[i] = polyA[i] * std::pow(g.rho[i], g.gamma - 1) / (g.gamma - 1);
      if (!(g.u[i] > 0) || !std::isfinite(g.u[i])) throw std::runtime_error("invalid internal energy");
      g.P[i] = (g.gamma - 1) * g.rho[i] * g.u[i];
      g.cs[i] = std::sqrt(g.gamma * (g.gamma - 1) * g.u[i]);
    }
    // Velocity divergence and curl (Balsara switch).
#pragma omp parallel for schedule(dynamic, 64)
    for (int i = 0; i < g.n; i++) {
      double dv = 0, cx = 0, cy = 0, cz = 0, ih = 1 / g.h[i], ih5 = ih * ih * ih * ih * ih;
      for (int j : nb[i]) {
        if (j == i) continue;
        double dx = g.x[i] - g.x[j], dy = g.y[i] - g.y[j], dz = g.z[i] - g.z[j];
        g.wrap(dx, 0); g.wrap(dy, 1); g.wrap(dz, 2);
        double r = std::sqrt(dx * dx + dy * dy + dz * dz), F = g.m * kF(r * ih) * ih5;
        double wx = g.vx[i] - g.vx[j], wy = g.vy[i] - g.vy[j], wz = g.vz[i] - g.vz[j];
        dv += F * (wx * dx + wy * dy + wz * dz);
        cx += F * (wy * dz - wz * dy); cy += F * (wz * dx - wx * dz); cz += F * (wx * dy - wy * dx);
      }
      double s = -1 / (g.om[i] * g.rho[i]);
      g.divv[i] = s * dv; g.curl[i] = std::abs(s) * std::sqrt(cx * cx + cy * cy + cz * cz);
      double d = std::abs(g.divv[i]);
      g.fb[i] = g.balsara ? d / (d + g.curl[i] + 1e-4 * g.cs[i] / g.h[i]) : 1.0;
    }
  }

  // Symmetric neighbour lists: j with r < 2 h_i (from the density pass) or r < 2 h_j (its transpose).
  vector<int> symStart, symList;
  void symmetricLists() {
    int n = g.n;
    vector<int> cnt(n + 1, 0);
    for (int i = 0; i < n; i++) for (int j : nb[i]) if (j != i) cnt[j]++;  // transpose counts
    vector<int> tStart(n + 1, 0);
    for (int i = 0; i < n; i++) tStart[i + 1] = tStart[i] + cnt[i];
    vector<int> tList(tStart[n]), fill(tStart.begin(), tStart.end() - 1);
    for (int i = 0; i < n; i++) for (int j : nb[i]) if (j != i) tList[fill[j]++] = i;
    symStart.assign(n + 1, 0);
    vector<vector<int>> merged(n);
#pragma omp parallel
    {
      vector<char> mark;
#pragma omp for schedule(dynamic, 256)
      for (int i = 0; i < n; i++) {
        auto& out = merged[i];
        out.clear();
        for (int j : nb[i]) if (j != i) out.push_back(j);
        std::sort(out.begin(), out.end());
        size_t own = out.size();
        for (int k = tStart[i]; k < tStart[i + 1]; k++) {
          int j = tList[k];
          if (!std::binary_search(out.begin(), out.begin() + own, j)) out.push_back(j);
        }
      }
    }
    for (int i = 0; i < n; i++) symStart[i + 1] = symStart[i] + merged[i].size();
    symList.resize(symStart[n]);
    for (int i = 0; i < n; i++) std::copy(merged[i].begin(), merged[i].end(), symList.begin() + symStart[i]);
  }

  void forces() {
    density();
    symmetricLists();
#pragma omp parallel
    {
#pragma omp for schedule(dynamic, 64)
      for (int t = 0; t < g.n; t++) {
        int i = tree.idx[t];
        const double p[3] = {g.x[i], g.y[i], g.z[i]};
        double ax = 0, ay = 0, az = 0, du = 0, heat = 0, vs = g.cs[i];
        const double Pi = g.P[i] / (g.om[i] * g.rho[i] * g.rho[i]), ihi = 1 / g.h[i], ihi5 = std::pow(ihi, 5);
        for (int k = symStart[i]; k < symStart[i + 1]; k++) {
          int j = symList[k];
          double dx = p[0] - g.x[j], dy = p[1] - g.y[j], dz = p[2] - g.z[j];
          g.wrap(dx, 0); g.wrap(dy, 1); g.wrap(dz, 2);
          double r = std::sqrt(dx * dx + dy * dy + dz * dz);
          if (r <= 0) continue;
          double ihj = 1 / g.h[j], Fi = kF(r * ihi) * ihi5, Fj = kF(r * ihj) * std::pow(ihj, 5);
          const double Pj = g.P[j] / (g.om[j] * g.rho[j] * g.rho[j]);
          double wx = g.vx[i] - g.vx[j], wy = g.vy[i] - g.vy[j], wz = g.vz[i] - g.vz[j];
          double vdotr = wx * dx + wy * dy + wz * dz, w = vdotr / r;
          // pressure (grad-h)
          double fp = -g.m * (Pi * Fi + Pj * Fj);
          du += g.m * Pi * Fi * vdotr;
          // dissipation, using the mean kernel gradient
          double Fb = 0.5 * (Fi + Fj), rhobar = 0.5 * (g.rho[i] + g.rho[j]);
          double fv = 0;
          if (w < 0) {
            double a = g.alpha * 0.5 * (g.fb[i] + g.fb[j]), sig = g.cs[i] + g.cs[j] - 3 * w;
            double Pi_ij = -0.5 * a * sig * w / rhobar;  // >= 0
            fv = -g.m * Pi_ij * Fb;
            double q = 0.5 * g.m * Pi_ij * Fb * vdotr;  // >= 0 since Fb<0 and vdotr<0
            du += q; heat += q;
            vs = std::max(vs, sig);
          }
          // conductivity (Price 2008) with v_sig = |v_ij . r_hat|
          du += 0.5 * g.m * g.alphau * std::abs(w) * (g.u[i] - g.u[j]) / rhobar * Fb * r;
          double f = fp + fv;
          ax += f * dx; ay += f * dy; az += f * dz;
        }
        g.ax[i] = ax; g.ay[i] = ay; g.az[i] = az;
        g.du[i] = polyMode ? 0 : du; g.dheat[i] = polyMode ? 0 : heat; g.vsig[i] = vs;
      }
    }
    if (g.gravity) {
      vector<double> gx(g.n), gy(g.n), gz(g.n);
      tree.gravityAll(gx, gy, gz, g.phi);
      for (int i = 0; i < g.n; i++) { g.ax[i] += gx[i]; g.ay[i] += gy[i]; g.az[i] += gz[i]; }
    } else std::fill(g.phi.begin(), g.phi.end(), 0.0);
  }

  double timestep() const {
    double dt = 1e30;
    for (int i = 0; i < g.n; i++) {
      double a = std::sqrt(g.ax[i] * g.ax[i] + g.ay[i] * g.ay[i] + g.az[i] * g.az[i]);
      dt = std::min(dt, g.cour * g.h[i] / g.vsig[i]);
      if (a > 0) dt = std::min(dt, 0.25 * std::sqrt(g.h[i] / a));
      if (g.du[i] < 0) dt = std::min(dt, 0.3 * g.u[i] / -g.du[i]);
    }
    return dt;
  }

  // One KDK step; forces must be current on entry. damp: velocity e-folding time (0 = none).
  void step(double dt, double damp = 0) {
    int n = g.n;
#pragma omp parallel for
    for (int i = 0; i < n; i++) {
      g.vx[i] += 0.5 * dt * g.ax[i]; g.vy[i] += 0.5 * dt * g.ay[i]; g.vz[i] += 0.5 * dt * g.az[i];
      g.u[i] += 0.5 * dt * g.du[i]; g.heat[i] += 0.5 * dt * g.dheat[i];
      g.x[i] += dt * g.vx[i]; g.y[i] += dt * g.vy[i]; g.z[i] += dt * g.vz[i];
      if (g.periodic) {
        double* c[3] = {&g.x[i], &g.y[i], &g.z[i]};
        for (int k = 0; k < 3; k++) { double s = *c[k] - g.lo[k]; s -= g.L[k] * std::floor(s / g.L[k]); *c[k] = g.lo[k] + s; }
      }
    }
    // predicted v, u for the dissipative terms
    vector<double> hv[4] = {g.vx, g.vy, g.vz, g.u};
#pragma omp parallel for
    for (int i = 0; i < n; i++) {
      g.vx[i] += 0.5 * dt * g.ax[i]; g.vy[i] += 0.5 * dt * g.ay[i]; g.vz[i] += 0.5 * dt * g.az[i]; g.u[i] += 0.5 * dt * g.du[i];
      if (!(g.u[i] > 0)) g.u[i] = 0.5 * hv[3][i];
    }
    forces();
#pragma omp parallel for
    for (int i = 0; i < n; i++) {
      g.vx[i] = hv[0][i] + 0.5 * dt * g.ax[i]; g.vy[i] = hv[1][i] + 0.5 * dt * g.ay[i]; g.vz[i] = hv[2][i] + 0.5 * dt * g.az[i];
      if (!polyMode) g.u[i] = hv[3][i] + 0.5 * dt * g.du[i];
      if (!(g.u[i] > 0)) g.u[i] = 0.5 * hv[3][i];
      g.heat[i] += 0.5 * dt * g.dheat[i];
      if (damp > 0) { double f = std::exp(-dt / damp); g.vx[i] *= f; g.vy[i] *= f; g.vz[i] *= f; }
    }
    if (!polyMode) {  // refresh EOS with the corrected u for diagnostics and the next step
      for (int i = 0; i < n; i++) { g.P[i] = (g.gamma - 1) * g.rho[i] * g.u[i]; g.cs[i] = std::sqrt(g.gamma * (g.gamma - 1) * g.u[i]); }
    }
    steps++;
  }

  // Reorder arrays along the tree for memory locality (ids are kept).
  void reorder() {
    tree.build(g);
    const vector<int>& o = tree.idx;
    auto perm = [&](auto& a) { auto b = a; for (int k = 0; k < g.n; k++) a[k] = b[o[k]]; };
    for (auto* a : {&g.x, &g.y, &g.z, &g.vx, &g.vy, &g.vz, &g.ax, &g.ay, &g.az, &g.u, &g.du, &g.h, &g.rho, &g.om, &g.P, &g.cs, &g.divv, &g.curl, &g.fb, &g.phi, &g.vsig, &g.heat, &g.dheat}) perm(*a);
    perm(g.id); perm(g.tag); perm(g.origin);
    if (!polyA.empty()) perm(polyA);
  }
};

// ---------------------------------------------------------------- diagnostics
struct Diag {
  double t, E, K, U, W, p[3], Lm[3], heat, rhomax;
};
Diag diag(const Gas& g, double t) {
  Diag d{}; d.t = t;
  for (int i = 0; i < g.n; i++) {
    double v2 = g.vx[i] * g.vx[i] + g.vy[i] * g.vy[i] + g.vz[i] * g.vz[i];
    d.K += 0.5 * g.m * v2; d.U += g.m * g.u[i]; d.W += 0.5 * g.m * g.phi[i]; d.heat += g.m * g.heat[i];
    d.p[0] += g.m * g.vx[i]; d.p[1] += g.m * g.vy[i]; d.p[2] += g.m * g.vz[i];
    d.Lm[0] += g.m * (g.y[i] * g.vz[i] - g.z[i] * g.vy[i]); d.Lm[1] += g.m * (g.z[i] * g.vx[i] - g.x[i] * g.vz[i]); d.Lm[2] += g.m * (g.x[i] * g.vy[i] - g.y[i] * g.vx[i]);
    d.rhomax = std::max(d.rhomax, g.rho[i]);
  }
  d.E = d.K + d.U + d.W;
  return d;
}

// ---------------------------------------------------------------- stars
struct LaneEmden { double xi1, mu1; vector<double> xi, theta, mu; };  // mu = -xi^2 theta'
LaneEmden laneEmden(double n) {
  LaneEmden le;
  double h = 1e-4, x = 1e-6, y = 1, w = 0;  // w = -x^2 y'
  auto f = [&](double x, double y, double w, double& dy, double& dw) { dy = -w / (x * x); dw = x * x * std::pow(std::max(y, 0.0), n); };
  // series start
  x = 1e-3; y = 1 - x * x / 6 + n * std::pow(x, 4) / 120; w = x * x * x / 3 - n * std::pow(x, 5) / 30;
  le.xi.push_back(0); le.theta.push_back(1); le.mu.push_back(0);
  while (y > 0) {
    double k1y, k1w, k2y, k2w, k3y, k3w, k4y, k4w;
    f(x, y, w, k1y, k1w); f(x + h / 2, y + h / 2 * k1y, w + h / 2 * k1w, k2y, k2w);
    f(x + h / 2, y + h / 2 * k2y, w + h / 2 * k2w, k3y, k3w); f(x + h, y + h * k3y, w + h * k3w, k4y, k4w);
    double yn = y + h / 6 * (k1y + 2 * k2y + 2 * k3y + k4y), wn = w + h / 6 * (k1w + 2 * k2w + 2 * k3w + k4w);
    if (yn <= 0) { double s = y / (y - yn); le.xi1 = x + s * h; le.mu1 = w + s * (wn - w); break; }
    x += h; y = yn; w = wn;
    le.xi.push_back(x); le.theta.push_back(y); le.mu.push_back(w);
  }
  le.xi.push_back(le.xi1); le.theta.push_back(0); le.mu.push_back(le.mu1);
  return le;
}
// Polytropic constant K for mass M and radius R (G=1).
double polyK(double n, double M, double R, const LaneEmden& le) {
  double a = R / le.xi1, rhoc = M / (4 * PI * a * a * a * le.mu1);
  return 4 * PI * a * a * std::pow(rhoc, 1 - 1 / n) / (n + 1);
}

// Relax one polytrope of N particles; positions start from a cubic lattice stretched to the Lane-Emden m(r).
Gas makeStar(double n, double M, double R, int N, double eta, double eps, double tRelax, std::ostream& log) {
  LaneEmden le = laneEmden(n);
  double K = polyK(n, M, R, le);
  // Lattice points inside the unit sphere: pick spacing so the count is close to N.
  vector<std::array<double, 3>> pts;
  double d = std::cbrt(4.0 / 3 * PI / N) * 0.99;
  for (;;) {
    pts.clear();
    int k = (int)std::ceil(1 / d) + 1;
    for (int i = -k; i <= k; i++) for (int j = -k; j <= k; j++) for (int l = -k; l <= k; l++) {
      double p[3] = {(i + 0.37) * d, (j + 0.21) * d, (l + 0.13) * d};  // offsets break the lattice's mirror symmetry
      if (p[0] * p[0] + p[1] * p[1] + p[2] * p[2] < 1) pts.push_back({p[0], p[1], p[2]});
    }
    if ((int)pts.size() >= N) break;
    d *= 0.99;
  }
  // Trim or keep: sort by radius and keep exactly N innermost.
  std::sort(pts.begin(), pts.end(), [](auto& a, auto& b) { return a[0] * a[0] + a[1] * a[1] + a[2] * a[2] < b[0] * b[0] + b[1] * b[1] + b[2] * b[2]; });
  if ((int)pts.size() < N) throw std::runtime_error("lattice too small");
  pts.resize(N);
  // Radial stretch: uniform-sphere mass fraction q = r^3 maps to the polytrope radius with m(r)/M = q.
  vector<double> mfrac(le.xi.size());
  for (size_t k = 0; k < le.xi.size(); k++) mfrac[k] = le.mu[k] / le.mu1;
  Gas g; g.resize(N); g.m = M / N; g.eta = eta; g.eps = eps;
  for (int i = 0; i < N; i++) {
    double r = std::sqrt(pts[i][0] * pts[i][0] + pts[i][1] * pts[i][1] + pts[i][2] * pts[i][2]);
    double q = (i + 0.5) / N;  // enclosed mass fraction by rank, exact for the lattice shell order
    size_t k = std::lower_bound(mfrac.begin(), mfrac.end(), q) - mfrac.begin();
    k = std::max<size_t>(1, std::min(k, mfrac.size() - 1));
    double xi = le.xi[k - 1] + (le.xi[k] - le.xi[k - 1]) * (q - mfrac[k - 1]) / (mfrac[k] - mfrac[k - 1]);
    double rn = R * xi / le.xi1, s = r > 0 ? rn / r : 0;
    g.x[i] = pts[i][0] * s; g.y[i] = pts[i][1] * s; g.z[i] = pts[i][2] * s;
    g.tag[i] = (float)q; g.h[i] = 0.1 * R;
  }
  double c[3] = {0, 0, 0};
  for (int i = 0; i < N; i++) { c[0] += g.x[i] / N; c[1] += g.y[i] / N; c[2] += g.z[i] / N; }
  for (int i = 0; i < N; i++) { g.x[i] -= c[0]; g.y[i] -= c[1]; g.z[i] -= c[2]; }
  // Entropy profile of the polytrope, A(m) = P/rho^gamma = K rho_LE(m)^(1 + 1/n - gamma), assigned by mass
  // coordinate. For n = 1.5 and gamma = 5/3 it is constant. Relaxing with P = K rho^(1+1/n) instead would be
  // neutrally stable for n = 3 (Gamma = 4/3) and drift in radius; with fixed A_i and gamma = 5/3 it is stable.
  double a = R / le.xi1, rhoc = M / (4 * PI * a * a * a * le.mu1);
  Solver s(g);
  s.polyMode = 1; s.polyA.resize(N);
  for (int i = 0; i < N; i++) {
    double q = g.tag[i];
    size_t k = std::lower_bound(mfrac.begin(), mfrac.end(), q) - mfrac.begin();
    k = std::max<size_t>(1, std::min(k, mfrac.size() - 1));
    double f = (q - mfrac[k - 1]) / (mfrac[k] - mfrac[k - 1]), th = le.theta[k - 1] + f * (le.theta[k] - le.theta[k - 1]);
    double rho = rhoc * std::pow(std::max(th, 1e-6), n);
    s.polyA[i] = K * std::pow(rho, 1 + 1 / n - g.gamma);
  }
  s.forces();
  double t = 0, tau = 0.25 * std::sqrt(R * R * R / M);
  int k = 0;
  while (t < tRelax) {
    double dt = std::min(s.timestep(), tRelax - t);
    s.step(dt, tau);
    t += dt;
    if (++k % 25 == 0) s.reorder(), s.forces();
  }
  // Freeze entropy: u stays as set by the polytrope at the relaxed density.
  s.polyMode = 0;
  for (int i = 0; i < N; i++) { g.vx[i] = g.vy[i] = g.vz[i] = 0; g.heat[i] = 0; }
  s.forces();
  log << "star n=" << n << " M=" << M << " R=" << R << " N=" << N << " K=" << K << " relax_steps=" << s.steps << "\n";
  return g;
}

// ---------------------------------------------------------------- I/O
void writeStar(const Gas& g, const std::string& path, double n, double M, double R) {
  std::ofstream f(path, std::ios::binary);
  int32_t N = g.n; f.write((char*)&N, 4);
  double hdr[5] = {n, M, R, g.m, g.eps}; f.write((char*)hdr, sizeof hdr);
  vector<int> order(g.n); for (int i = 0; i < g.n; i++) order[g.id[i]] = i;
  for (int k = 0; k < g.n; k++) {
    int i = order[k];
    double v[6] = {g.x[i], g.y[i], g.z[i], g.u[i], g.h[i], (double)g.tag[i]};
    f.write((char*)v, sizeof v);
  }
  if (!f) throw std::runtime_error("write failed: " + path);
}
Gas readStar(const std::string& path, double& n, double& M, double& R) {
  std::ifstream f(path, std::ios::binary);
  int32_t N; f.read((char*)&N, 4);
  double hdr[5]; f.read((char*)hdr, sizeof hdr);
  n = hdr[0]; M = hdr[1]; R = hdr[2];
  Gas g; g.resize(N); g.m = hdr[3]; g.eps = hdr[4];
  for (int i = 0; i < N; i++) {
    double v[6]; f.read((char*)v, sizeof v);
    g.x[i] = v[0]; g.y[i] = v[1]; g.z[i] = v[2]; g.u[i] = v[3]; g.h[i] = v[4]; g.tag[i] = (float)v[5];
  }
  if (!f) throw std::runtime_error("read failed: " + path);
  return g;
}

// Radial profile of a single star about its centre of mass: r, rho, u (one row per particle, sorted by r).
void writeProfile(const Gas& g, const std::string& path) {
  double c[3] = {0, 0, 0};
  for (int i = 0; i < g.n; i++) { c[0] += g.x[i] / g.n; c[1] += g.y[i] / g.n; c[2] += g.z[i] / g.n; }
  vector<std::array<double, 4>> rows;
  for (int i = 0; i < g.n; i++) rows.push_back({std::sqrt((g.x[i] - c[0]) * (g.x[i] - c[0]) + (g.y[i] - c[1]) * (g.y[i] - c[1]) + (g.z[i] - c[2]) * (g.z[i] - c[2])), g.rho[i], g.u[i], g.h[i]});
  std::sort(rows.begin(), rows.end());
  std::ofstream f(path); f.precision(9); f << "r,rho,u,h\n";
  for (auto& r : rows) f << r[0] << "," << r[1] << "," << r[2] << "," << r[3] << "\n";
}

// ---------------------------------------------------------------- modes
int modeStar(const Opts& o) {
  double n = o.num("n", 1.5), M = o.num("mass", 1), R = o.num("radius", 1), eta = o.num("eta", 1.4);
  int N = (int)o.num("N", 4000);
  // Default softening: half the central smoothing length of the target polytrope.
  LaneEmden le = laneEmden(n);
  double a = R / le.xi1, rhoc = M / (4 * PI * a * a * a * le.mu1);
  double eps = o.num("eps", 0.5 * eta * std::cbrt(M / N / rhoc));
  std::string out = o.str("out", "star.bin");
  auto t0 = std::chrono::steady_clock::now();
  Gas g = makeStar(n, M, R, N, eta, eps, o.num("relax", 10), std::cout);
  writeStar(g, out, n, M, R);
  writeProfile(g, out + ".profile.csv");
  // Undamped hold to test equilibrium: log r90, central density, energy.
  double hold = o.num("hold", 0);
  if (hold > 0) {
    Solver s(g); s.forces();
    std::ofstream f(o.str("holdlog", out + ".hold.csv")); f.precision(10);
    f << "t,E,r90,rho_max,rho_c10\n";
    double t = 0, next = 0;
    auto row = [&] {
      vector<double> r(g.n), rr(g.rho);
      for (int i = 0; i < g.n; i++) r[i] = std::sqrt(g.x[i] * g.x[i] + g.y[i] * g.y[i] + g.z[i] * g.z[i]);
      vector<double> rs = r; std::nth_element(rs.begin(), rs.begin() + (int)(0.9 * g.n), rs.end());
      std::sort(rr.begin(), rr.end(), std::greater<double>());
      double c10 = 0; int m10 = std::max(1, g.n / 100); for (int i = 0; i < m10; i++) c10 += rr[i] / m10;
      Diag d = diag(g, t);
      f << t << "," << d.E << "," << rs[(int)(0.9 * g.n)] << "," << d.rhomax << "," << c10 << "\n";
    };
    while (t < hold - 1e-12) {
      if (t >= next - 1e-12) { row(); next += 0.25; }
      double dt = std::min(s.timestep(), next - t);
      s.step(dt); t += dt;
      if (s.steps % 25 == 0) s.reorder(), s.forces();
    }
    row();
    writeProfile(g, out + ".profile-after-hold.csv");
  }
  std::cout << "eps=" << g.eps << " seconds=" << std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count() << "\n";
  return 0;
}

// Two stars on a Kepler orbit; writes diagnostics, a subsample at a fixed cadence, and full checkpoints.
int modeCollide(const Opts& o) {
  double nA, MA, RA, nB, MB, RB;
  Gas A = readStar(o.str("a", "starA.bin"), nA, MA, RA), B = readStar(o.str("b", "starB.bin"), nB, MB, RB);
  if (std::abs(A.m - B.m) > 1e-12 * A.m) throw std::runtime_error("stars need equal particle masses");
  fs::path out = o.str("out", "run"); fs::create_directories(out);
  double rp = o.num("rp", 0), r0 = o.num("r0", 4), tEnd = o.num("tend", 30), cadence = o.num("cadence", 0.04);
  double vrel = o.num("vrel", 0);  // head-on: closing speed (0 => parabolic)
  double Mt = MA + MB;
  // Relative orbit (B relative to A) in the x-y plane, incoming, ending at periastron rp on the +x axis side.
  double rx, ry, vxr, vyr;
  if (rp <= 0) { rx = r0; ry = 0; double v = vrel > 0 ? vrel : std::sqrt(2 * Mt / r0); vxr = -v; vyr = 0; }
  else {
    double p = 2 * rp, cf = p / r0 - 1, f = -std::acos(std::max(-1.0, std::min(1.0, cf))), k = std::sqrt(Mt / p);
    double vr = k * std::sin(f), vt = k * (1 + std::cos(f));
    rx = r0 * std::cos(f); ry = r0 * std::sin(f);
    vxr = vr * std::cos(f) - vt * std::sin(f); vyr = vr * std::sin(f) + vt * std::cos(f);
  }
  if (std::abs(A.eps - B.eps) > 1e-12) throw std::runtime_error("stars need the same gravitational softening");
  Gas g; g.resize(A.n + B.n); g.m = A.m; g.eta = o.num("eta", 1.4); g.eps = A.eps;
  g.theta = o.num("theta", 0.5); g.balsara = o.num("balsara", 1) != 0; g.alpha = o.num("alpha", 1.0);
  for (int i = 0; i < A.n; i++) {
    g.x[i] = A.x[i] - MB / Mt * rx; g.y[i] = A.y[i] - MB / Mt * ry; g.z[i] = A.z[i];
    g.vx[i] = -MB / Mt * vxr; g.vy[i] = -MB / Mt * vyr; g.u[i] = A.u[i]; g.h[i] = A.h[i]; g.tag[i] = A.tag[i]; g.origin[i] = 0;
  }
  for (int k = 0; k < B.n; k++) {
    int i = A.n + k;
    g.x[i] = B.x[k] + MA / Mt * rx; g.y[i] = B.y[k] + MA / Mt * ry; g.z[i] = B.z[k];
    g.vx[i] = MA / Mt * vxr; g.vy[i] = MA / Mt * vyr; g.u[i] = B.u[k]; g.h[i] = B.h[k]; g.tag[i] = B.tag[k]; g.origin[i] = 1;
  }
  // Subsample: a seeded random permutation in each star, proportional to its particle count.
  int nship = std::min(g.n, (int)o.num("ship", 16384));
  vector<int> ship;
  {
    std::mt19937_64 rng(20261221);
    vector<int> a(A.n), b(B.n);
    std::iota(a.begin(), a.end(), 0); std::iota(b.begin(), b.end(), A.n);
    std::shuffle(a.begin(), a.end(), rng); std::shuffle(b.begin(), b.end(), rng);
    int na = (int)std::lround((double)nship * A.n / g.n), nbb = nship - na;
    a.resize(na); b.resize(nbb); std::sort(a.begin(), a.end()); std::sort(b.begin(), b.end());
    ship = a; ship.insert(ship.end(), b.begin(), b.end());
  }
  {
    std::ofstream f(out / "ship.bin", std::ios::binary);
    for (int id : ship) { float v[2] = {g.tag[id], (float)g.origin[id]}; f.write((char*)v, 8); }
  }
  Solver s(g);
  s.forces();
  Diag d0 = diag(g, 0);
  std::ofstream csv(out / "diagnostics.csv"); csv.precision(12);
  csv << "t,E,K,U,W,px,py,pz,Lx,Ly,Lz,heat,rho_max,dt,steps\n";
  std::ofstream snaps(out / "snapshots.bin", std::ios::binary);
  std::ofstream times(out / "times.csv"); times.precision(12); times << "t\n";
  vector<int> where(g.n);
  double t = 0, next = 0, dt = 0;
  auto t0 = std::chrono::steady_clock::now();
  auto dump = [&] {
    for (int i = 0; i < g.n; i++) where[g.id[i]] = i;
    for (int id : ship) {
      int i = where[id];
      float v[9] = {(float)g.x[i], (float)g.y[i], (float)g.z[i], (float)g.vx[i], (float)g.vy[i], (float)g.vz[i], (float)g.h[i], (float)g.u[i], (float)g.rho[i]};
      snaps.write((char*)v, sizeof v);
    }
    times << t << "\n";
    Diag d = diag(g, t);
    csv << t << "," << d.E << "," << d.K << "," << d.U << "," << d.W << "," << d.p[0] << "," << d.p[1] << "," << d.p[2] << "," << d.Lm[0] << "," << d.Lm[1] << "," << d.Lm[2]
        << "," << d.heat << "," << d.rhomax << "," << dt << "," << s.steps << "\n";
    csv.flush();
  };
  auto checkpoint = [&](const std::string& name) {
    for (int i = 0; i < g.n; i++) where[g.id[i]] = i;
    std::ofstream f(out / name, std::ios::binary);
    int32_t N = g.n; f.write((char*)&N, 4);
    for (int id = 0; id < g.n; id++) {
      int i = where[id];
      double v[12] = {g.x[i], g.y[i], g.z[i], g.vx[i], g.vy[i], g.vz[i], g.u[i], g.h[i], g.rho[i], g.phi[i], (double)g.tag[i], (double)g.origin[i]};
      f.write((char*)v, sizeof v);
    }
  };
  checkpoint("full-0000.bin");
  int nck = 1;
  double ckEvery = o.num("checkpoint", 5);
  while (t < tEnd - 1e-12) {
    if (t >= next - 1e-12) { dump(); next += cadence; }
    dt = std::min(s.timestep(), next - t);
    s.step(dt); t += dt;
    if (s.steps % 20 == 0) s.reorder(), s.forces();
    if (t >= nck * ckEvery - 1e-12) { char b[32]; snprintf(b, sizeof b, "full-%04d.bin", (int)std::lround(t * 100)); checkpoint(b); nck++; }
    if (s.steps % 200 == 0) {
      Diag d = diag(g, t);
      fprintf(stderr, "t=%.4f dt=%.2e steps=%ld dE/|E0|=%.2e wall=%.0fs\n", t, dt, s.steps, (d.E - d0.E) / std::abs(d0.E),
              std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count());
    }
  }
  dump();
  checkpoint("full-final.bin");
  std::ofstream meta(out / "run.json"); meta.precision(12);
  meta << "{\"N\":" << g.n << ",\"NA\":" << A.n << ",\"NB\":" << B.n << ",\"ship\":" << ship.size() << ",\"m\":" << g.m << ",\"MA\":" << MA << ",\"RA\":" << RA << ",\"nA\":" << nA
       << ",\"MB\":" << MB << ",\"RB\":" << RB << ",\"nB\":" << nB << ",\"rp\":" << rp << ",\"r0\":" << r0 << ",\"vrel\":" << vrel << ",\"eps\":" << g.eps << ",\"eta\":" << g.eta
       << ",\"theta\":" << g.theta << ",\"alpha\":" << g.alpha << ",\"balsara\":" << (g.balsara ? "true" : "false") << ",\"gamma\":" << g.gamma << ",\"cadence\":" << cadence
       << ",\"tend\":" << tEnd << ",\"steps\":" << s.steps << ",\"wall_seconds\":" << std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count() << "}\n";
  return 0;
}

// Lattice filling a periodic box region [x0,x1) x [0,Ly) x [0,Lz) with spacing d.
void lattice(Gas& g, vector<std::array<double, 3>>& pts, double x0, double x1, double Ly, double Lz, double d) {
  int nx = (int)std::lround((x1 - x0) / d), ny = (int)std::lround(Ly / d), nz = (int)std::lround(Lz / d);
  for (int i = 0; i < nx; i++) for (int j = 0; j < ny; j++) for (int k = 0; k < nz; k++) pts.push_back({x0 + (i + 0.5) * d, (j + 0.5) * d, (k + 0.5) * d});
  (void)g;
}

int modeSod(const Opts& o) {
  // Sod (1978): (rho,P) = (1,1) | (0.125,0.1), gamma 1.4, at t=0.2. Periodic in all directions, x in [-1,1).
  double d = o.num("d", 1.0 / 64), Ly = 8 * d * 2 * std::lround(o.num("width", 1)), tEnd = o.num("tend", 0.2);
  vector<std::array<double, 3>> L, R;
  Gas g;
  lattice(g, L, -1, 0, Ly, Ly, d);
  lattice(g, R, 0, 1, Ly, Ly, 2 * d);
  g.resize(L.size() + R.size());
  g.gamma = 1.4; g.gravity = false; g.periodic = true; g.balsara = false;  // no gravity; shock tube is the standard AV test
  g.alphau = o.num("alphau", 1.0);
  g.L[0] = 2; g.L[1] = Ly; g.L[2] = Ly; g.lo[0] = -1; g.lo[1] = 0; g.lo[2] = 0;
  g.m = 1.0 * d * d * d;
  for (size_t i = 0; i < L.size() + R.size(); i++) {
    bool left = i < L.size();
    auto& p = left ? L[i] : R[i - L.size()];
    g.x[i] = p[0]; g.y[i] = p[1]; g.z[i] = p[2];
    double rho = left ? 1 : 0.125, P = left ? 1 : 0.1;
    g.u[i] = P / ((g.gamma - 1) * rho); g.h[i] = g.eta * (left ? d : 2 * d);
  }
  Solver s(g); s.forces();
  double t = 0;
  while (t < tEnd - 1e-12) { double dt = std::min(s.timestep(), tEnd - t); s.step(dt); t += dt; if (s.steps % 20 == 0) s.reorder(), s.forces(); }
  std::ofstream f(o.str("out", "sod.csv")); f.precision(9); f << "x,rho,vx,P,u\n";
  for (int i = 0; i < g.n; i++) f << g.x[i] << "," << g.rho[i] << "," << g.vx[i] << "," << g.P[i] << "," << g.u[i] << "\n";
  Diag d1 = diag(g, t);
  std::cout << "sod N=" << g.n << " steps=" << s.steps << " E=" << d1.E << " px=" << d1.p[0] << "\n";
  return 0;
}

int modeSedov(const Opts& o) {
  // Sedov-Taylor: E=1 deposited at the origin into uniform rho=1, P=1e-6 gas, gamma 5/3, periodic box [-0.5,0.5)^3.
  int nside = (int)o.num("nside", 32);
  double d = 1.0 / nside, tEnd = o.num("tend", 0.05), E = 1;
  vector<std::array<double, 3>> pts;
  Gas g;
  for (int i = 0; i < nside; i++) for (int j = 0; j < nside; j++) for (int k = 0; k < nside; k++) pts.push_back({-0.5 + (i + 0.5) * d, -0.5 + (j + 0.5) * d, -0.5 + (k + 0.5) * d});
  g.resize(pts.size()); g.gravity = false; g.periodic = true;
  for (int a = 0; a < 3; a++) { g.L[a] = 1; g.lo[a] = -0.5; }
  g.m = d * d * d;
  double hinj = o.num("hinj", 1.5 * d), wsum = 0;
  vector<double> w(g.n);
  for (int i = 0; i < g.n; i++) {
    g.x[i] = pts[i][0]; g.y[i] = pts[i][1]; g.z[i] = pts[i][2]; g.h[i] = g.eta * d;
    double r = std::sqrt(g.x[i] * g.x[i] + g.y[i] * g.y[i] + g.z[i] * g.z[i]);
    w[i] = kW(r / hinj); wsum += w[i];
  }
  for (int i = 0; i < g.n; i++) g.u[i] = 1e-6 / ((g.gamma - 1) * 1.0) + E * w[i] / (g.m * wsum);
  Solver s(g); s.forces();
  double E0 = diag(g, 0).E, t = 0;
  while (t < tEnd - 1e-12) { double dt = std::min(s.timestep(), tEnd - t); s.step(dt); t += dt; if (s.steps % 20 == 0) s.reorder(), s.forces(); }
  std::ofstream f(o.str("out", "sedov.csv")); f.precision(9); f << "r,rho,vr,P\n";
  for (int i = 0; i < g.n; i++) {
    double r = std::sqrt(g.x[i] * g.x[i] + g.y[i] * g.y[i] + g.z[i] * g.z[i]);
    double vr = r > 0 ? (g.x[i] * g.vx[i] + g.y[i] * g.vy[i] + g.z[i] * g.vz[i]) / r : 0;
    f << r << "," << g.rho[i] << "," << vr << "," << g.P[i] << "\n";
  }
  Diag d1 = diag(g, t);
  std::cout << "sedov N=" << g.n << " steps=" << s.steps << " E0=" << E0 << " E=" << d1.E << "\n";
  return 0;
}

int main(int argc, char** argv) {
  try {
    if (argc < 2) throw std::runtime_error("usage: sph star|collide|sod|sedov key=value ...");
    Opts o;
    for (int i = 2; i < argc; i++) {
      std::string a = argv[i]; auto e = a.find('=');
      if (e == std::string::npos) throw std::runtime_error("bad option " + a);
      o.kv[a.substr(0, e)] = a.substr(e + 1);
    }
    std::string mode = argv[1];
    if (mode == "star") return modeStar(o);
    if (mode == "collide") return modeCollide(o);
    if (mode == "sod") return modeSod(o);
    if (mode == "sedov") return modeSedov(o);
    throw std::runtime_error("unknown mode " + mode);
  } catch (std::exception& e) {
    std::cerr << "error: " << e.what() << "\n";
    return 1;
  }
}
