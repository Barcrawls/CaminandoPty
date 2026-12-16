"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import maplibregl from "maplibre-gl";
import { loadTour, checkAccess, TRAMOS, TRAMO_COLORS, TRAMO_TINTS } from "../lib/data";
import { densify, arrivals, routeSegments, meters, toLngLat } from "../lib/route";
import { STYLE_URL, recolor } from "../lib/mapstyle";
import { iconKey, iconSvg, balloonSvg, ICONS } from "../lib/icons";

const STORE = "cpty-desbloqueadas";
const LOCK = (c) => `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 11 V8 a4.5 4.5 0 0 1 9 0 V11" stroke="${c}" stroke-width="2.6" fill="none" stroke-linecap="round"/><rect x="4.5" y="10.5" width="15" height="11" rx="2.5" fill="${c}"/></svg>`;

function readUnlocked() {
  try { return new Set(JSON.parse(localStorage.getItem(STORE) || "[]")); } catch { return new Set(); }
}

function Svg({ html, className, style }) {
  return <span className={className} style={style} dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function Tour() {
  const [data, setData] = useState(null);
  const [tramo, setTramo] = useState(-1);
  const [selId, setSelId] = useState(null);
  const [unlocked, setUnlocked] = useState(() => new Set());
  const [lastId, setLastId] = useState(null);
  const [pos, setPos] = useState(null);
  const [gps, setGps] = useState("off"); // off | asking | on | denied | unavailable
  const [welcome, setWelcome] = useState(false);
  const [story, setStory] = useState(null);
  const [demo, setDemo] = useState(false);
  const [demoIdx, setDemoIdx] = useState(0);
  const [pop, setPop] = useState(false);
  const [access, setAccess] = useState({ state: "checking" });
  const mapEl = useRef(null);
  const map = useRef(null);
  const markers = useRef([]);
  const meMarker = useRef(null);
  const watchId = useRef(null);
  const [mapReady, setMapReady] = useState(false);

  // Datos y estado guardado
  useEffect(() => {
    loadTour().then(setData);
    setUnlocked(readUnlocked());
    const q = new URLSearchParams(window.location.search);
    const isDemo = q.has("demo");
    setDemo(isDemo);
    if (!localStorage.getItem("cpty-bienvenida")) setWelcome(true);
    const urlToken = q.get("t");
    if (urlToken) {
      try { localStorage.setItem("cpty-token", urlToken); } catch {}
      window.history.replaceState(null, "", window.location.pathname + (isDemo ? "?demo" : ""));
    }
    let token = urlToken;
    try { token = token || localStorage.getItem("cpty-token"); } catch {}
    if (isDemo) setAccess({ state: "ok" });
    else checkAccess(token).then((r) => setAccess(r.ok ? { state: "ok", name: r.name } : { state: "denied" }));
  }, []);

  const stops = useMemo(() => (data ? data.stops.filter((s) => s.visible).sort((a, b) => a.ord - b.ord) : []), [data]);
  const dense = useMemo(() => (data ? densify(data.track) : null), [data]);
  const arr = useMemo(() => (dense ? arrivals(stops, dense) : []), [stops, dense]);
  const segs = useMemo(() => (dense ? routeSegments(stops, dense, arr) : []), [stops, dense, arr]);

  // Posición: GPS real, o simulada sobre el trazado en modo demostración
  const here = demo && dense ? dense.pts[Math.min(demoIdx, dense.pts.length - 1)] : pos;
  const dist = useCallback((s) => (here ? meters(here, [s.lat, s.lng]) : null), [here]);
  const isNear = useCallback((s) => { const d = dist(s); return d !== null && d <= (s.radius_m || 40); }, [dist]);

  const nextStop = stops.find((s) => !unlocked.has(s.id)) || null;
  const sel = stops.find((s) => s.id === selId) || nextStop || stops[0] || null;

  // Al acercarse a una parada bloqueada, se selecciona sola y vibra
  const nearLocked = stops.find((s) => !unlocked.has(s.id) && isNear(s));
  const lastNear = useRef(null);
  useEffect(() => {
    if (nearLocked && lastNear.current !== nearLocked.id) {
      lastNear.current = nearLocked.id;
      setSelId(nearLocked.id);
      if (navigator.vibrate) navigator.vibrate(120);
    }
  }, [nearLocked]);

  const unlock = (s) => {
    const n = new Set(unlocked);
    n.add(s.id);
    setUnlocked(n);
    setLastId(s.id);
    setPop(true);
    setTimeout(() => setPop(false), 600);
    try { localStorage.setItem(STORE, JSON.stringify([...n])); } catch {}
  };

  const startGps = () => {
    localStorage.setItem("cpty-bienvenida", "1");
    setWelcome(false);
    if (demo) return;
    if (!("geolocation" in navigator)) { setGps("unavailable"); return; }
    setGps("asking");
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = navigator.geolocation.watchPosition(
      (p) => { setGps("on"); setPos([p.coords.latitude, p.coords.longitude]); },
      (e) => setGps(e.code === 1 ? "denied" : "unavailable"),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
  };
  useEffect(() => () => { if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current); }, []);

  const demoStep = () => {
    if (!dense || !nextStop) return;
    const i = stops.indexOf(nextStop);
    const goal = arr[i] >= 0 ? arr[i] : demoIdx;
    let j = demoIdx;
    while (j < goal && dense.cum[j] - dense.cum[demoIdx] < 80) j++;
    setDemoIdx(j);
    setSelId(nextStop.id);
  };

  // Mapa
  useEffect(() => {
    if (!data || access.state !== "ok" || map.current || !mapEl.current) return;
    const m = new maplibregl.Map({
      container: mapEl.current,
      style: STYLE_URL,
      center: [-79.5325, 8.9725],
      zoom: 15.4,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    m.touchZoomRotate.disableRotation();
    map.current = m;
    m.on("load", () => {
      recolor(m);
      const chev = document.createElement("canvas");
      chev.width = 24; chev.height = 24;
      const c = chev.getContext("2d");
      c.strokeStyle = "#fff"; c.lineWidth = 4; c.lineCap = "round"; c.lineJoin = "round";
      c.beginPath(); c.moveTo(8, 5); c.lineTo(16, 12); c.lineTo(8, 19); c.stroke();
      m.addImage("chev", c.getImageData(0, 0, 24, 24), { pixelRatio: 2 });
      const empty = { type: "FeatureCollection", features: [] };
      m.addSource("route", { type: "geojson", data: empty });
      const colorExpr = ["match", ["get", "tramo"], 1, TRAMO_COLORS[1], TRAMO_COLORS[0]];
      m.addLayer({ id: "r-dim", type: "line", source: "route", filter: ["==", ["get", "kind"], "dim"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#B7C0CE", "line-width": 4 } });
      m.addLayer({ id: "r-shadow", type: "line", source: "route", filter: ["!=", ["get", "kind"], "dim"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#1B2A4A", "line-opacity": 0.15, "line-width": 12, "line-translate": [0, 2] } });
      m.addLayer({ id: "r-case", type: "line", source: "route", filter: ["!=", ["get", "kind"], "dim"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#FFFFFF", "line-width": 10 } });
      m.addLayer({ id: "r-pending", type: "line", source: "route", filter: ["==", ["get", "kind"], "pending"], layout: { "line-join": "round" }, paint: { "line-color": colorExpr, "line-width": 6, "line-dasharray": [1.7, 1.2] } });
      m.addLayer({ id: "r-walked", type: "line", source: "route", filter: ["==", ["get", "kind"], "walked"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": colorExpr, "line-width": 6 } });
      m.addLayer({ id: "r-arrows", type: "symbol", source: "route", filter: ["==", ["get", "kind"], "pending"], layout: { "symbol-placement": "line", "symbol-spacing": 70, "icon-image": "chev", "icon-size": 0.9, "icon-rotation-alignment": "map", "icon-allow-overlap": true } });
      setMapReady(true);
    });
    return () => { m.remove(); map.current = null; };
  }, [data, access.state]);

  // Línea de la ruta
  useEffect(() => {
    const m = map.current;
    if (!mapReady || !m) return;
    const feats = segs.map((sg, i) => {
      const to = stops[i + 1];
      const dim = tramo >= 0 && sg.tramo !== tramo;
      const kind = dim ? "dim" : unlocked.has(to.id) ? "walked" : "pending";
      return { type: "Feature", properties: { tramo: sg.tramo, kind }, geometry: { type: "LineString", coordinates: sg.pts.map(toLngLat) } };
    });
    m.getSource("route").setData({ type: "FeatureCollection", features: feats });
  }, [mapReady, segs, stops, tramo, unlocked]);

  // Encuadre al cambiar de tramo
  useEffect(() => {
    const m = map.current;
    if (!mapReady || !m || !stops.length) return;
    const list = tramo >= 0 ? stops.filter((s) => s.tramo === tramo) : stops;
    if (!list.length) return;
    const b = new maplibregl.LngLatBounds();
    list.forEach((s) => b.extend([s.lng, s.lat]));
    const head = 150, sheet = Math.min(340, window.innerHeight * 0.42);
    m.fitBounds(b, { padding: { top: head, bottom: sheet, left: 40, right: 70 }, maxZoom: 17, duration: 600 });
  }, [mapReady, tramo, stops]);

  // Marcadores
  useEffect(() => {
    const m = map.current;
    if (!mapReady || !m) return;
    markers.current.forEach((mk) => mk.remove());
    markers.current = [];
    stops.forEach((s, i) => {
      const open = unlocked.has(s.id);
      const next = !open && nextStop && nextStop.id === s.id;
      const dim = tramo >= 0 && s.tramo !== tramo;
      const color = TRAMO_COLORS[s.tramo] || TRAMO_COLORS[0];
      const el = document.createElement("button");
      el.type = "button";
      el.className = ["mk", open ? "open" : next ? "next" : "locked", sel && sel.id === s.id ? "sel" : "", dim ? "dim" : ""].join(" ");
      el.style.setProperty("--c", color);
      el.setAttribute("aria-label", `Parada ${i + 1}: ${s.name}${open ? "" : ", bloqueada"}`);
      let html = "";
      if (open) {
        html = `<span class="mk-in">${iconSvg(iconKey(s), 36)}</span><span class="bal${s.id === lastId ? " rise" : ""}">${balloonSvg(16, 32)}</span><span class="num">${i + 1}</span>`;
      } else if (next) {
        html = `<span class="pulse"></span><span class="mk-in">${i + 1}</span>`;
        if (!(sel && sel.id === s.id) && !dim) html += `<span class="tag up">Siguiente: ${s.name.replace(/</g, "&lt;")}</span>`;
      } else {
        html = `<span class="mk-in">${i + 1}</span>`;
      }
      if (sel && sel.id === s.id && !dim) html += `<span class="tag down">${s.name.replace(/</g, "&lt;")}</span>`;
      el.innerHTML = html;
      el.addEventListener("click", (e) => { e.stopPropagation(); setSelId(s.id); });
      const mk = new maplibregl.Marker({ element: el }).setLngLat([s.lng, s.lat]).addTo(m);
      el.style.zIndex = String(sel && sel.id === s.id ? 30 : next ? 25 : open ? 20 : 10);
      markers.current.push(mk);
    });
  }, [mapReady, stops, unlocked, nextStop, sel, tramo, lastId]);

  // Punto de ubicación
  useEffect(() => {
    const m = map.current;
    if (!mapReady || !m) return;
    if (!here) { if (meMarker.current) { meMarker.current.remove(); meMarker.current = null; } return; }
    if (!meMarker.current) {
      const el = document.createElement("div");
      el.className = "me";
      el.setAttribute("aria-label", "Tu ubicación");
      meMarker.current = new maplibregl.Marker({ element: el }).setLngLat(toLngLat(here)).addTo(m);
    } else meMarker.current.setLngLat(toLngLat(here));
  }, [mapReady, here]);

  const centerMe = () => {
    const m = map.current;
    if (!m) return;
    if (here) m.easeTo({ center: toLngLat(here), zoom: Math.max(m.getZoom(), 17), duration: 500 });
    else startGps();
  };

  if (access.state === "denied") return (
    <div className="full" style={{ position: "fixed" }}>
      <div className="hero"><Svg html={iconSvg("jaen", 180, ICONS.globo)} /></div>
      <h2>Up Walking Tour</h2>
      <p>Este mapa es para quienes hacen el recorrido con Dylan por Bella Vista Viejo y La Exposición. Al reservar, te llega por correo tu enlace personal para entrar.</p>
      <p>Si ya reservaste, abre el enlace del correo desde este teléfono. Si no lo encuentras, escríbenos.</p>
      <a className="btn primary" href="mailto:caminandopty12@gmail.com?subject=Quiero%20hacer%20el%20Up%20Walking%20Tour">Escribir para reservar</a>
    </div>
  );
  if (!data || access.state !== "ok") return <div className="app" aria-busy="true" />;

  // Ficha
  const idx = sel ? stops.indexOf(sel) : -1;
  const open = sel && unlocked.has(sel.id);
  const near = sel && !open && isNear(sel);
  const d = sel ? dist(sel) : null;
  const isNext = sel && nextStop && sel.id === nextStop.id;
  const color = sel ? TRAMO_COLORS[sel.tramo] : TRAMO_COLORS[0];
  const status = open ? ["Desbloqueada", "var(--ok)"] : near ? ["Estás aquí", "var(--navy)"] : d !== null ? [`A ${Math.max(10, Math.round(d / 10) * 10)} m`, "var(--ink2)"] : ["Bloqueada", "var(--ink2)"];
  const text = open ? (sel.note || "Dylan está preparando la historia de esta parada.") : near ? "Ya llegaste. Desbloquéala para ver su historia y sumar tu globo." : "Camina hasta aquí para desbloquear su historia.";
  const routeHref = sel ? `https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${sel.lat},${sel.lng}` : "#";

  return (
    <div className="app">
      <div ref={mapEl} className="map" />

      <header className="head">
        <div className="head-row">
          <h1>Bella Vista y La Exposición</h1>
          <div className={"counter" + (pop ? " pop" : "")} role="img" aria-label={`${unlocked.size} de ${stops.length} globos`}>
            <Svg html={balloonSvg(13, 26)} />
            <span>{stops.filter((s) => unlocked.has(s.id)).length}/{stops.length}</span>
          </div>
        </div>
        <div className="segs" role="group" aria-label="Tramo">
          {[{ k: -1, label: "Toda" }, { k: 0, label: TRAMOS[0] }, { k: 1, label: TRAMOS[1] }].map((c) => (
            <button key={c.k} className={"seg" + (c.k < 0 ? " all" : "")} aria-pressed={tramo === c.k} style={{ "--c": c.k < 0 ? "#1B2A4A" : TRAMO_COLORS[c.k] }}
              onClick={() => { setTramo(c.k); const f = c.k < 0 ? null : stops.find((s) => s.tramo === c.k && !unlocked.has(s.id)) || stops.find((s) => s.tramo === c.k); if (f) setSelId(f.id); }}>
              {c.label}
            </button>
          ))}
        </div>
      </header>

      <div className="fabs">
        <button className="fab" aria-label="Acercar el mapa" onClick={() => map.current?.zoomIn()}><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 3 V15 M3 9 H15" stroke="#1B2A4A" strokeWidth="2.6" strokeLinecap="round" /></svg></button>
        <button className="fab" aria-label="Alejar el mapa" onClick={() => map.current?.zoomOut()}><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 9 H15" stroke="#1B2A4A" strokeWidth="2.6" strokeLinecap="round" /></svg></button>
        <button className="fab" aria-label="Centrar en mi ubicación" onClick={centerMe}><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="5" stroke="#0E9F8E" strokeWidth="2.4" fill="none" /><circle cx="10" cy="10" r="1.8" fill="#0E9F8E" /><path d="M10 1 V4 M10 16 V19 M1 10 H4 M16 10 H19" stroke="#1B2A4A" strokeWidth="2.2" strokeLinecap="round" /></svg></button>
      </div>

      {sel && (
        <section className="sheet" aria-live="polite">
          <div className="grip" />
          <div className="row">
            <div className="thumb" style={{ background: TRAMO_TINTS[sel.tramo] }}>
              <Svg html={iconSvg(iconKey(sel), 64)} style={{ display: "flex", filter: open ? "none" : "brightness(0) opacity(0.2)" }} />
              {open && <Svg className={"bal" + (sel.id === lastId ? " rise" : "")} html={balloonSvg(18, 36)} />}
              {!open && <Svg className="lock" html={LOCK("#4E5B78")} />}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="meta">Parada {idx + 1} de {stops.length} · <span style={{ color }}>{TRAMOS[sel.tramo]}</span></div>
              <h2>{sel.name}</h2>
              <div className="status" style={{ color: status[1] }}>{status[0]}</div>
            </div>
          </div>
          <p className="text">{text}</p>

          {open && (
            <div className="btns">
              <button className="btn primary grow" onClick={() => setStory(sel)}>Ver su historia</button>
              {sel.photo_url && <button className="link" onClick={() => setStory({ ...sel, photoFirst: true })}>Antes y ahora</button>}
            </div>
          )}
          {!open && near && (
            <button className="btn primary" onClick={() => unlock(sel)}><Svg html={balloonSvg(13, 26)} /> Llegué: soltar el globo</button>
          )}
          {!open && !near && here && (
            <div className="btns">
              <div className="btn ghost grow" role="status">Te faltan {Math.max(10, Math.round(d / 10) * 10)} m</div>
              {demo ? <button className="btn dashed" onClick={demoStep}>Simular paso</button> : <a className="btn" href={routeHref} target="_blank" rel="noreferrer">Cómo llegar</a>}
            </div>
          )}
          {!open && !near && !here && (
            gps === "denied" ? <p className="text">Activa la ubicación de tu navegador para desbloquear las paradas al llegar.</p>
              : <button className="btn primary" onClick={startGps}>{gps === "asking" ? "Buscando tu ubicación…" : "Activar mi ubicación"}</button>
          )}
          {!open && !isNext && nextStop && (
            <button className="link" style={{ height: 32, alignSelf: "flex-start" }} onClick={() => setSelId(nextStop.id)}>Ir a la siguiente parada: {nextStop.name}</button>
          )}
        </section>
      )}

      {welcome && (
        <div className="full" role="dialog" aria-modal="true" aria-labelledby="bienvenida">
          <div className="hero"><Svg html={iconSvg("jaen", 180, ICONS.globo)} /></div>
          <h2 id="bienvenida">{access.name ? `Hola, ${access.name.split(" ")[0]}. ` : ""}Salvemos estas casas, un globo a la vez</h2>
          <p>Recorre a pie Bella Vista Viejo y La Exposición. Cada parada está bloqueada hasta que llegas: al estar frente al edificio, suelta su globo y descubre su historia.</p>
          <p>Para eso necesitamos tu ubicación mientras caminas. No la guardamos ni la compartimos.</p>
          <button className="btn primary" onClick={startGps}>Empezar el recorrido</button>
          <button className="link" onClick={() => { localStorage.setItem("cpty-bienvenida", "1"); setWelcome(false); }}>Solo quiero ver el mapa</button>
        </div>
      )}

      {story && (
        <div className="full" role="dialog" aria-modal="true" aria-labelledby="historia">
          <button className="btn close" onClick={() => setStory(null)}>Cerrar</button>
          {story.photo_url ? <img src={story.photo_url} alt={`Foto de ${story.name}`} /> : <div className="hero" style={{ background: TRAMO_TINTS[story.tramo] }}><Svg html={iconSvg(iconKey(story), 180, ICONS.globo)} /></div>}
          <div className="meta" style={{ color: TRAMO_COLORS[story.tramo] }}>{TRAMOS[story.tramo]}</div>
          <h2 id="historia">{story.name}</h2>
          {(story.story || story.note || "Dylan está preparando la historia de esta parada.").split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}
        </div>
      )}
    </div>
  );
}
