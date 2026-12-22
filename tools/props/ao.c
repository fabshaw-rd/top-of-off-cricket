// How much of the sky each point of a prop can see, and each patch of grass round it.  stdin: header and arrays, stdout: a byte per point.
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
typedef struct { float lo[3], hi[3]; int a, n, l, r; } Node;
static float *T; static int nt, *ord, nn; static Node *N; static float *cen;
static int ax; static int cmp(const void *p, const void *q) { float a = cen[*(int *)p * 3 + ax], b = cen[*(int *)q * 3 + ax]; return a < b ? -1 : a > b; }
static int build(int a, int n) { int id = nn++; Node *d = &N[id]; for (int k = 0; k < 3; k++) d->lo[k] = 1e9, d->hi[k] = -1e9; float cl[3] = {1e9,1e9,1e9}, ch[3] = {-1e9,-1e9,-1e9};
  for (int i = a; i < a + n; i++) for (int k = 0; k < 3; k++) { for (int v = 0; v < 3; v++) { float x = T[ord[i] * 9 + v * 3 + k]; if (x < d->lo[k]) d->lo[k] = x; if (x > d->hi[k]) d->hi[k] = x; } float c = cen[ord[i] * 3 + k]; if (c < cl[k]) cl[k] = c; if (c > ch[k]) ch[k] = c; }
  d->a = a; d->n = n; d->l = -1; if (n <= 4) return id; ax = 0; for (int k = 1; k < 3; k++) if (ch[k] - cl[k] > ch[ax] - cl[ax]) ax = k; qsort(ord + a, n, sizeof(int), cmp); int m = n / 2, l = build(a, m), r = build(a + m, n - m); N[id].l = l; N[id].r = r; return id; }
static float hit(const float *o, const float *d, float tm) { int st[96], sp = 0; st[sp++] = 0; float inv[3] = {1 / d[0], 1 / d[1], 1 / d[2]};
  while (sp) { Node *n = &N[st[--sp]]; float t0 = 0, t1 = tm; for (int k = 0; k < 3; k++) { float a = (n->lo[k] - o[k]) * inv[k], b = (n->hi[k] - o[k]) * inv[k]; if (a > b) { float q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; } if (t0 > t1) continue;
    if (n->l >= 0) { st[sp++] = n->l; st[sp++] = n->r; continue; }
    for (int i = n->a; i < n->a + n->n; i++) { float *v = T + ord[i] * 9, e1[3], e2[3], p[3], s[3], q[3]; for (int k = 0; k < 3; k++) e1[k] = v[3 + k] - v[k], e2[k] = v[6 + k] - v[k], s[k] = o[k] - v[k];
      p[0] = d[1] * e2[2] - d[2] * e2[1]; p[1] = d[2] * e2[0] - d[0] * e2[2]; p[2] = d[0] * e2[1] - d[1] * e2[0]; float det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2]; if (fabsf(det) < 1e-12f) continue; det = 1 / det;
      float u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * det; if (u < 0 || u > 1) continue; q[0] = s[1] * e1[2] - s[2] * e1[1]; q[1] = s[2] * e1[0] - s[0] * e1[2]; q[2] = s[0] * e1[1] - s[1] * e1[0];
      float w = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * det; if (w < 0 || u + w > 1) continue; float t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * det; if (t > 1e-4f && t < tm) tm = t; } }
  return tm; }
int main(void) { int h[4]; if (fread(h, 4, 4, stdin) != 4) return 1; nt = h[0]; int np = h[1], ground = h[2]; float reach = h[3] / 1000.f; T = malloc(nt * 36 + 4); float *P = malloc(np * 24 + 4);
  if (fread(T, 36, nt, stdin) != (size_t)nt || fread(P, 24, np, stdin) != (size_t)np) return 1; ord = malloc(nt * 4); cen = malloc(nt * 12); N = malloc(sizeof(Node) * (2 * nt + 2)); for (int i = 0; i < nt; i++) { ord[i] = i; for (int k = 0; k < 3; k++) cen[i * 3 + k] = (T[i * 9 + k] + T[i * 9 + 3 + k] + T[i * 9 + 6 + k]) / 3; } build(0, nt);
  unsigned char *O = malloc(np); const int R = 160;
  for (int i = 0; i < np; i++) { float *p = P + i * 6, *n = p + 3, a[3], b[3]; if (fabsf(n[0]) < 0.8f) { a[0] = 0; a[1] = n[2]; a[2] = -n[1]; } else { a[0] = -n[2]; a[1] = 0; a[2] = n[0]; } float l = sqrtf(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); for (int k = 0; k < 3; k++) a[k] /= l; b[0] = n[1] * a[2] - n[2] * a[1]; b[1] = n[2] * a[0] - n[0] * a[2]; b[2] = n[0] * a[1] - n[1] * a[0];
    float o[3] = {p[0] + n[0] * 0.004f, p[1] + n[1] * 0.004f, p[2] + n[2] * 0.004f}, s = 0; for (int r = 0; r < R; r++) { float u = (r + 0.5f) / R, ph = r * 2.39996323f + i * 0.7f, c = sqrtf(1 - u), q = sqrtf(u), d[3]; for (int k = 0; k < 3; k++) d[k] = a[k] * q * cosf(ph) + b[k] * q * sinf(ph) + n[k] * c + 1e-7f;
      float t = hit(o, d, reach); float w = t >= reach ? 1 : powf(t / reach, 0.7f) * 0.85f; if (ground && d[1] < 0 && w > 0.999f) { float g = -o[1] / d[1]; w = g > reach ? 1 : 0.55f + 0.45f * g / reach; } s += w; }
    float v = s / R; O[i] = (unsigned char)(255 * (v < 0 ? 0 : v > 1 ? 1 : v) + 0.5f); }
  fwrite(O, 1, np, stdout); return 0; }
