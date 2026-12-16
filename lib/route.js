// Cálculos de la ruta: distancias, trazado denso, llegada a cada parada y línea entre paradas visibles.

const R = 6371000;

export function meters(a, b) {
  const kx = Math.cos((a[0] * Math.PI) / 180) * 111320;
  return Math.hypot((a[1] - b[1]) * kx, (a[0] - b[0]) * 110574);
}

// Divide el trazado de Dylan en puntos cada ~10 m y acumula la distancia.
export function densify(track) {
  const pts = [track[0]];
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1];
    const b = track[i];
    const n = Math.max(1, Math.ceil(meters(a, b) / 10));
    for (let k = 1; k <= n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + meters(pts[i - 1], pts[i]));
  return { pts, cum };
}

// Para cada parada (en el orden de Dylan) busca el punto del trazado donde se llega a ella.
// Devuelve -1 cuando la parada queda fuera del trazado o rompe el orden del recorrido.
export function arrivals(stops, dense) {
  const out = [];
  let prev = 0;
  for (const s of stops) {
    const p = [s.lat, s.lng];
    let hit = -1;
    for (let i = prev; i < dense.pts.length; i++) {
      if (meters(dense.pts[i], p) <= 35) { hit = i; break; }
    }
    if (hit < 0) {
      let best = -1, bd = Infinity;
      for (let i = prev; i < dense.pts.length && dense.cum[i] - dense.cum[prev] <= 600; i++) {
        const d = meters(dense.pts[i], p);
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0 && bd <= 200) hit = best;
    }
    out.push(hit);
    if (hit >= 0) prev = hit;
  }
  return out;
}

// Quita los desvíos de ida y vuelta: si la línea vuelve a un punto ya pisado, corta el lazo.
export function prune(pts) {
  const out = [];
  for (const p of pts) {
    let j = -1;
    for (let i = out.length - 2; i >= 0; i--) {
      if (Math.abs(out[i][0] - p[0]) < 0.00007 && Math.abs(out[i][1] - p[1]) < 0.00007) { j = i; break; }
    }
    if (j >= 0) out.length = j + 1;
    else out.push(p);
  }
  return out;
}

// Tramos de la línea entre paradas visibles consecutivas. Si el orden de Dylan no sigue
// el trazado, une las dos paradas en línea recta (marcada como "directa").
export function routeSegments(stops, dense, arr) {
  const segs = [];
  for (let i = 1; i < stops.length; i++) {
    const a = arr[i - 1];
    const b = arr[i];
    const from = stops[i - 1];
    const to = stops[i];
    if (a >= 0 && b > a) {
      segs.push({ tramo: to.tramo, a, b, pts: prune(dense.pts.slice(a, b + 1)), direct: false });
    } else {
      segs.push({ tramo: to.tramo, a: -1, b: -1, pts: [[from.lat, from.lng], [to.lat, to.lng]], direct: true });
    }
  }
  return segs;
}

export function lengthKm(segs) {
  let m = 0;
  for (const s of segs) for (let i = 1; i < s.pts.length; i++) m += meters(s.pts[i - 1], s.pts[i]);
  return m / 1000;
}

export const toLngLat = (p) => [p[1], p[0]];
