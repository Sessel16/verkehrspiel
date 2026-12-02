// Gleisgraph: aus OSM-Ways bauen, Wege suchen (A*)
const Net = (() => {
  const T = Math.PI / 180;
  const hav = (a, b) => { const x = Math.sin((b[0]-a[0])*T/2)**2 + Math.cos(a[0]*T)*Math.cos(b[0]*T)*Math.sin((b[1]-a[1])*T/2)**2; return 12742000*Math.asin(Math.sqrt(x)); };

  function build(ways) {
    const g = { pts: [], adj: [] }, idx = new Map();
    const add = p => { g.pts.push(p); g.adj.push([]); return g.pts.length - 1; };
    const link = (a, b) => { const d = hav(g.pts[a], g.pts[b]); g.adj[a].push([b, d]); g.adj[b].push([a, d]); };
    for (const w of ways) {
      let prev = -1;
      w.nodes.forEach((id, k) => {
        const p = w.geometry[k]; if (!p) { prev = -1; return; }
        let cur = idx.get(id); if (cur === undefined) { cur = add([p.lat, p.lon]); idx.set(id, cur); }
        if (prev >= 0 && prev !== cur) {
          const A = g.pts[prev], B = g.pts[cur], n = Math.ceil(hav(A, B) / 30); let last = prev;
          for (let s = 1; s < n; s++) { const f = s / n, m = add([A[0]+(B[0]-A[0])*f, A[1]+(B[1]-A[1])*f]); link(last, m); last = m; }
          link(last, cur);
        }
        prev = cur;
      });
    }
    return g;
  }

  function nearest(g, ll, maxM) {
    let best = -1, bd = maxM;
    for (let i = 0; i < g.pts.length; i++) { const d = hav(g.pts[i], ll); if (d < bd) { bd = d; best = i; } }
    return best;
  }

  function path(g, a, b) {
    const dist = new Map([[a, 0]]), from = new Map(), done = new Set(), h = [[hav(g.pts[a], g.pts[b]), a]];
    const push = e => { h.push(e); let i = h.length-1; while (i) { const p = (i-1)>>1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } };
    const pop = () => { const t = h[0], l = h.pop(); if (h.length) { h[0] = l; let i = 0; for (;;) { let c = 2*i+1; if (c >= h.length) break; if (c+1 < h.length && h[c+1][0] < h[c][0]) c++; if (h[i][0] <= h[c][0]) break; [h[i], h[c]] = [h[c], h[i]]; i = c; } } return t; };
    while (h.length) {
      const u = pop()[1]; if (done.has(u)) continue; done.add(u);
      if (u === b) { const r = [b]; while (r[0] !== a) r.unshift(from.get(r[0])); return r; }
      for (const [v, d] of g.adj[u]) { const nd = dist.get(u) + d; if (nd < (dist.has(v) ? dist.get(v) : Infinity)) { dist.set(v, nd); from.set(v, u); push([nd + hav(g.pts[v], g.pts[b]), v]); } }
    }
    return null;
  }

  // Strecke über mehrere Haltestellen -> Punkte, kumulierte Länge, Haltestellen-Positionen
  function route(g, nodes) {
    let ids = [nodes[0]]; const at = [0];
    for (let i = 1; i < nodes.length; i++) { const p = path(g, nodes[i-1], nodes[i]); if (!p) return null; ids = ids.concat(p.slice(1)); at.push(ids.length - 1); }
    const pts = ids.map(i => g.pts[i]), cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i-1] + hav(pts[i-1], pts[i]));
    const stopS = at.map(i => cum[i]);
    return { pts, cum, stopS, len: cum[cum.length-1] };
  }

  function pos(r, s) {
    let lo = 0, hi = r.cum.length - 1;
    while (hi - lo > 1) { const m = (lo+hi)>>1; if (r.cum[m] <= s) lo = m; else hi = m; }
    const f = (s - r.cum[lo]) / ((r.cum[hi] - r.cum[lo]) || 1), A = r.pts[lo], B = r.pts[hi];
    return [A[0]+(B[0]-A[0])*f, A[1]+(B[1]-A[1])*f];
  }
  return { build, nearest, route, pos, hav };
})();
