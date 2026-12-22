// Cloth hung on a body. Small steps of position-based dynamics: threads that hardly stretch, a little stiffness against folding,
// weight, the body to rest on (a grid of distances to its surface) and cloth that does not pass through itself.
#include <math.h>
#include <stdlib.h>
#include <string.h>
typedef float F;
typedef struct { int nx, ny, nz; F h, ox, oy, oz; F *d; } Sdf;
static inline F mn(F a, F b) { return a < b ? a : b; } static inline F mx(F a, F b) { return a > b ? a : b; }
static void closest(const F *p, const F *a, const F *b, const F *c, F *w) {
  F ab[3], ac[3], ap[3]; for (int i = 0; i < 3; i++) { ab[i] = b[i] - a[i]; ac[i] = c[i] - a[i]; ap[i] = p[i] - a[i]; }
#define D(u, v) (u[0] * v[0] + u[1] * v[1] + u[2] * v[2])
  F d1 = D(ab, ap), d2 = D(ac, ap); if (d1 <= 0 && d2 <= 0) { w[0] = 1; w[1] = w[2] = 0; return; }
  F bp[3] = { p[0] - b[0], p[1] - b[1], p[2] - b[2] }, d3 = D(ab, bp), d4 = D(ac, bp); if (d3 >= 0 && d4 <= d3) { w[1] = 1; w[0] = w[2] = 0; return; }
  F vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { F v = d1 / (d1 - d3); w[0] = 1 - v; w[1] = v; w[2] = 0; return; }
  F cp[3] = { p[0] - c[0], p[1] - c[1], p[2] - c[2] }, d5 = D(ab, cp), d6 = D(ac, cp); if (d6 >= 0 && d5 <= d6) { w[2] = 1; w[0] = w[1] = 0; return; }
  F vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { F v = d2 / (d2 - d6); w[0] = 1 - v; w[1] = 0; w[2] = v; return; }
  F va = d3 * d6 - d5 * d4; if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) { F v = (d4 - d3) / ((d4 - d3) + (d5 - d6)); w[0] = 0; w[1] = 1 - v; w[2] = v; return; }
  F dn = 1 / (va + vb + vc); w[1] = vb * dn; w[2] = vc * dn; w[0] = 1 - w[1] - w[2];
}
void sdf_fill(const F *P, const F *N, const int *T, int nt, int nx, int ny, int nz, F h, F ox, F oy, F oz, F band, F *d) {
  long n = (long)nx * ny * nz; for (long i = 0; i < n; i++) d[i] = 1e3f; int B = (int)ceilf(band / h);
  for (int t = 0; t < nt; t++) {
    const F *a = P + 3 * T[t * 3], *b = P + 3 * T[t * 3 + 1], *c = P + 3 * T[t * 3 + 2], *na = N + 3 * T[t * 3], *nb = N + 3 * T[t * 3 + 1], *nc = N + 3 * T[t * 3 + 2];
    int lo[3], hi[3], nn[3] = { nx, ny, nz }; F o[3] = { ox, oy, oz };
    for (int k = 0; k < 3; k++) { lo[k] = (int)floorf((mn(a[k], mn(b[k], c[k])) - o[k]) / h) - B; hi[k] = (int)ceilf((mx(a[k], mx(b[k], c[k])) - o[k]) / h) + B; if (lo[k] < 0) lo[k] = 0; if (hi[k] > nn[k] - 1) hi[k] = nn[k] - 1; }
    for (int z = lo[2]; z <= hi[2]; z++) for (int y = lo[1]; y <= hi[1]; y++) for (int x = lo[0]; x <= hi[0]; x++) {
      F p[3] = { ox + x * h, oy + y * h, oz + z * h }, w[3]; closest(p, a, b, c, w); F q[3], m[3]; for (int k = 0; k < 3; k++) { q[k] = p[k] - (a[k] * w[0] + b[k] * w[1] + c[k] * w[2]); m[k] = na[k] * w[0] + nb[k] * w[1] + nc[k] * w[2]; }
      F l = sqrtf(D(q, q)); long i = ((long)z * ny + y) * nx + x; if (l < fabsf(d[i])) d[i] = D(q, m) < 0 ? -l : l;
    }
  }
}
static F samp(const Sdf *s, const F *p, F *g) {
  F u = (p[0] - s->ox) / s->h, v = (p[1] - s->oy) / s->h, w = (p[2] - s->oz) / s->h; int x = (int)floorf(u), y = (int)floorf(v), z = (int)floorf(w);
  if (x < 0 || y < 0 || z < 0 || x >= s->nx - 1 || y >= s->ny - 1 || z >= s->nz - 1) return 1e3f; u -= x; v -= y; w -= z;
  const F *d = s->d + ((long)z * s->ny + y) * s->nx + x; long Y = s->nx, Z = (long)s->nx * s->ny; F c000 = d[0], c100 = d[1], c010 = d[Y], c110 = d[Y + 1], c001 = d[Z], c101 = d[Z + 1], c011 = d[Z + Y], c111 = d[Z + Y + 1];
  if (c000 > 100 || c100 > 100 || c010 > 100 || c110 > 100 || c001 > 100 || c101 > 100 || c011 > 100 || c111 > 100) return 1e3f;
  F a00 = c000 + (c100 - c000) * u, a10 = c010 + (c110 - c010) * u, a01 = c001 + (c101 - c001) * u, a11 = c011 + (c111 - c011) * u, b0 = a00 + (a10 - a00) * v, b1 = a01 + (a11 - a01) * v;
  g[0] = ((c100 - c000) * (1 - v) * (1 - w) + (c110 - c010) * v * (1 - w) + (c101 - c001) * (1 - v) * w + (c111 - c011) * v * w); g[1] = ((a10 - a00) * (1 - w) + (a11 - a01) * w); g[2] = b1 - b0; F l = sqrtf(D(g, g)) + 1e-9f; g[0] /= l; g[1] /= l; g[2] /= l; return b0 + (b1 - b0) * w;
}
// e: pairs, l0: rest, k: compliance (0 stiff). Edges first, then bends. pin: 0 free.. im: inverse mass
void sim(F *x, F *v, const F *im, int n, const int *e, const F *l0, const F *k, int ne, const int *be, const F *bl0, const F *bk, int nb, const F *d0, const F *d1, int nx, int ny, int nz, F h, F ox, F oy, F oz,
         int steps, F dt, F thick, F mu, F damp, F grav, F selfr, const F *goal, const F *gk, const int *adjs, const int *adj) {
  F *p = malloc(sizeof(F) * 3 * n); Sdf A = { nx, ny, nz, h, ox, oy, oz, (F *)d0 }, Bd = { nx, ny, nz, h, ox, oy, oz, (F *)d1 };
  int HN = 1 << 16, *head = malloc(sizeof(int) * HN), *nxt = malloc(sizeof(int) * n); F i2 = 1 / (dt * dt);
  for (int s = 0; s < steps; s++) {
    F al = (F)(s + 1) / steps;
    for (int i = 0; i < n; i++) { if (im[i] > 0) { v[i * 3 + 1] -= grav * dt; } for (int c = 0; c < 3; c++) { v[i * 3 + c] *= damp; p[i * 3 + c] = x[i * 3 + c] + (im[i] > 0 ? v[i * 3 + c] * dt : 0); } }
    for (int pass = 0; pass < 2; pass++) for (int q = 0; q < ne; q++) { int i = e[q * 2], j = e[q * 2 + 1]; F *a = p + i * 3, *b = p + j * 3, d[3] = { b[0] - a[0], b[1] - a[1], b[2] - a[2] }, l = sqrtf(D(d, d)) + 1e-9f, C = l - l0[q], w = im[i] + im[j]; if (w <= 0) continue; F ks = k[q]; if (C < 0) ks = ks * 6 + 2e-7f; F la = -C / (w + ks * i2) / l; for (int c = 0; c < 3; c++) { a[c] -= im[i] * la * d[c]; b[c] += im[j] * la * d[c]; } }
    for (int q = 0; q < nb; q++) { int i = be[q * 2], j = be[q * 2 + 1]; F *a = p + i * 3, *b = p + j * 3, d[3] = { b[0] - a[0], b[1] - a[1], b[2] - a[2] }, l = sqrtf(D(d, d)) + 1e-9f, C = l - bl0[q], w = im[i] + im[j]; if (w <= 0 || C > 0) continue; F la = -C / (w + bk[q] * i2) / l; for (int c = 0; c < 3; c++) { a[c] -= im[i] * la * d[c]; b[c] += im[j] * la * d[c]; } }
    if (goal) for (int i = 0; i < n; i++) if (gk[i] > 0) for (int c = 0; c < 3; c++) p[i * 3 + c] += (goal[i * 3 + c] - p[i * 3 + c]) * gk[i];
    if (selfr > 0 && s % 2 == 0) {
      memset(head, 255, sizeof(int) * HN); F ih = 1 / selfr;
#define HH(X, Y, Z) (((unsigned)(X) * 73856093u ^ (unsigned)(Y) * 19349663u ^ (unsigned)(Z) * 83492791u) & (HN - 1))
      for (int i = 0; i < n; i++) { int X = (int)floorf(p[i * 3] * ih), Y = (int)floorf(p[i * 3 + 1] * ih), Z = (int)floorf(p[i * 3 + 2] * ih); unsigned q = HH(X, Y, Z); nxt[i] = head[q]; head[q] = i; }
      for (int i = 0; i < n; i++) { int X = (int)floorf(p[i * 3] * ih), Y = (int)floorf(p[i * 3 + 1] * ih), Z = (int)floorf(p[i * 3 + 2] * ih);
        for (int a = -1; a < 2; a++) for (int b = -1; b < 2; b++) for (int c = -1; c < 2; c++) for (int j = head[HH(X + a, Y + b, Z + c)]; j >= 0; j = nxt[j]) if (j > i) {
          F d[3] = { p[j * 3] - p[i * 3], p[j * 3 + 1] - p[i * 3 + 1], p[j * 3 + 2] - p[i * 3 + 2] }, l2 = D(d, d); if (l2 >= selfr * selfr || l2 < 1e-12f) continue; int near = 0; for (int q = adjs[i]; q < adjs[i + 1]; q++) if (adj[q] == j) { near = 1; break; } if (near) continue;
          F l = sqrtf(l2), w = im[i] + im[j]; if (w <= 0) continue; F la = (selfr - l) / w / l * 0.6f; for (int c2 = 0; c2 < 3; c2++) { p[i * 3 + c2] -= im[i] * la * d[c2]; p[j * 3 + c2] += im[j] * la * d[c2]; } } }
    }
    for (int i = 0; i < n; i++) { if (im[i] <= 0) continue; F g0[3], g1[3], a = samp(&A, p + i * 3, g0), b = samp(&Bd, p + i * 3, g1); if (a > 100 && b > 100) continue; F d, g[3]; if (b > 100) { d = a; memcpy(g, g0, 12); } else if (a > 100) { d = b; memcpy(g, g1, 12); } else { d = a + (b - a) * al; for (int c = 0; c < 3; c++) g[c] = g0[c] + (g1[c] - g0[c]) * al; F l = sqrtf(D(g, g)) + 1e-9f; for (int c = 0; c < 3; c++) g[c] /= l; }
      if (d < thick) { F u = thick - d; for (int c = 0; c < 3; c++) p[i * 3 + c] += g[c] * u; F t[3]; for (int c = 0; c < 3; c++) t[c] = p[i * 3 + c] - x[i * 3 + c]; F tn = D(t, g); for (int c = 0; c < 3; c++) t[c] -= tn * g[c]; F l = sqrtf(D(t, t)), m = mu * (u + 0.00002f); F f = l > 1e-9f ? mn(1, m / l) : 1; for (int c = 0; c < 3; c++) p[i * 3 + c] -= t[c] * f; } }
    for (int i = 0; i < n * 3; i++) { F nv = (p[i] - x[i]) / dt; if (nv > 6) nv = 6; if (nv < -6) nv = -6; v[i] = nv; x[i] = p[i]; }
  }
  free(p); free(head); free(nxt);
}
