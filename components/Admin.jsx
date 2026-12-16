"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { supabase, TRAMOS, TRAMO_COLORS } from "../lib/data";
import { densify, arrivals, routeSegments, lengthKm, toLngLat } from "../lib/route";
import { STYLE_URL, recolor } from "../lib/mapstyle";

const KINDS = [["casa", "Casa"], ["edificio", "Edificio"], ["templo", "Templo o colegio"], ["parque", "Parque o plaza"]];

function Login() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState("idle");
  const [msg, setMsg] = useState("");
  const send = async (e) => {
    e.preventDefault();
    setState("sending");
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: window.location.origin + "/admin" } });
    if (error) { setState("idle"); setMsg("No se pudo enviar el enlace: " + error.message); }
    else { setState("sent"); setMsg(""); }
  };
  return (
    <form className="admin" onSubmit={send}>
      <h1>Panel de Caminando PTY</h1>
      <p className="note">Solo para administrar la ruta. Escribe tu correo y te enviamos un enlace para entrar, sin contraseña.</p>
      <label className="field">Correo
        <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <button className="btn primary" disabled={state === "sending"}>{state === "sending" ? "Enviando…" : "Enviarme el enlace"}</button>
      {state === "sent" && <p className="ok">Listo. Revisa tu correo y abre el enlace desde este mismo teléfono o computadora.</p>}
      {msg && <p className="err">{msg}</p>}
    </form>
  );
}

function Preview({ stops, track }) {
  const el = useRef(null);
  const m = useRef(null);
  const markers = useRef([]);
  const [ready, setReady] = useState(false);
  const visible = useMemo(() => stops.filter((s) => s.visible).sort((a, b) => a.ord - b.ord), [stops]);
  useEffect(() => {
    if (m.current || !el.current) return;
    const map = new maplibregl.Map({ container: el.current, style: STYLE_URL, center: [-79.5325, 8.9725], zoom: 14.6, attributionControl: { compact: true }, dragRotate: false });
    m.current = map;
    map.on("load", () => {
      recolor(map);
      map.addSource("r", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "case", type: "line", source: "r", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#fff", "line-width": 7 } });
      const col = ["match", ["get", "tramo"], 1, TRAMO_COLORS[1], TRAMO_COLORS[0]];
      map.addLayer({ id: "line", type: "line", source: "r", filter: ["!", ["get", "direct"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": col, "line-width": 4 } });
      map.addLayer({ id: "direct", type: "line", source: "r", filter: ["get", "direct"], paint: { "line-color": col, "line-width": 4, "line-dasharray": [1, 1.5] } });
      setReady(true);
    });
    return () => { map.remove(); m.current = null; };
  }, []);
  useEffect(() => {
    const map = m.current;
    if (!ready || !map) return;
    const dense = densify(track);
    const segs = routeSegments(visible, dense, arrivals(visible, dense));
    map.getSource("r").setData({ type: "FeatureCollection", features: segs.map((s) => ({ type: "Feature", properties: { tramo: s.tramo, direct: s.direct }, geometry: { type: "LineString", coordinates: s.pts.map(toLngLat) } })) });
    markers.current.forEach((x) => x.remove());
    markers.current = stops.map((s) => {
      const d = document.createElement("div");
      d.style.cssText = `width:14px;height:14px;border-radius:50%;border:2px solid ${s.visible ? "#fff" : "#5A6785"};background:${s.visible ? TRAMO_COLORS[s.tramo] : "#fff"}`;
      d.title = s.name;
      return new maplibregl.Marker({ element: d }).setLngLat([s.lng, s.lat]).addTo(map);
    });
    if (stops.length) {
      const b = new maplibregl.LngLatBounds();
      stops.forEach((s) => b.extend([s.lng, s.lat]));
      map.fitBounds(b, { padding: 24, duration: 0 });
    }
  }, [ready, stops, visible, track]);
  return <div ref={el} className="pmap" aria-label="Vista previa de la ruta" />;
}

function Editor({ stop, onSaved, onClose }) {
  const [f, setF] = useState({ name: stop.name, tramo: stop.tramo, kind: stop.kind, note: stop.note || "", story: stop.story || "", radius_m: stop.radius_m || 40 });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "number" || k === "tramo" ? Number(e.target.value) : e.target.value });
  const save = async () => {
    setBusy(true); setMsg("");
    const { error } = await supabase.from("stops").update({ ...f, note: f.note || null, story: f.story || null }).eq("id", stop.id);
    setBusy(false);
    if (error) setMsg("No se guardó: " + error.message); else { setMsg("Guardado."); onSaved(); }
  };
  const upload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true); setMsg("Subiendo foto…");
    const path = `${stop.id}/${Date.now()}-${file.name.replace(/[^\w.\-]/g, "_")}`;
    const up = await supabase.storage.from("fotos").upload(path, file, { upsert: false, contentType: file.type });
    if (up.error) { setBusy(false); setMsg("No se subió la foto: " + up.error.message); return; }
    const url = supabase.storage.from("fotos").getPublicUrl(path).data.publicUrl;
    const { error } = await supabase.from("stops").update({ photo_url: url }).eq("id", stop.id);
    setBusy(false);
    if (error) setMsg("La foto subió pero no se guardó: " + error.message); else { setMsg("Foto guardada."); onSaved(); }
  };
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <label className="field">Nombre<input value={f.name} onChange={set("name")} /></label>
      <div style={{ display: "flex", gap: 10 }}>
        <label className="field" style={{ flex: 1 }}>Tramo<select value={f.tramo} onChange={set("tramo")}>{TRAMOS.map((t, i) => <option key={i} value={i}>{t}</option>)}</select></label>
        <label className="field" style={{ flex: 1 }}>Tipo<select value={f.kind} onChange={set("kind")}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      </div>
      <label className="field">Nota corta (se ve en la ficha)<input value={f.note} onChange={set("note")} maxLength={140} /></label>
      <label className="field">Historia completa (se ve al desbloquear)<textarea value={f.story} onChange={set("story")} /></label>
      <label className="field">Distancia para desbloquear (metros)<input type="number" min={10} max={500} value={f.radius_m} onChange={set("radius_m")} /></label>
      <label className="field">Foto del edificio{stop.photo_url && <img src={stop.photo_url} alt="" style={{ width: 140, borderRadius: 10 }} />}<input type="file" accept="image/*" onChange={upload} /></label>
      <div className="btns">
        <button className="btn primary grow" onClick={save} disabled={busy}>{busy ? "Guardando…" : "Guardar cambios"}</button>
        <button className="btn" onClick={onClose}>Cerrar</button>
      </div>
      {msg && <p className={msg.startsWith("No") ? "err" : "ok"}>{msg}</p>}
    </div>
  );
}

export default function Admin() {
  const [session, setSession] = useState(undefined);
  const [isAdmin, setIsAdmin] = useState(null);
  const [stops, setStops] = useState([]);
  const [track, setTrack] = useState(null);
  const [open, setOpen] = useState(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!supabase) { setSession(null); return; }
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const load = async () => {
    const [s, r] = await Promise.all([supabase.from("stops").select("*").order("ord"), supabase.from("route").select("track").eq("id", 1).maybeSingle()]);
    if (s.data) setStops(s.data);
    if (r.data) setTrack(r.data.track);
  };

  useEffect(() => {
    if (!session) return;
    supabase.from("admins").select("email").then(({ data }) => setIsAdmin(!!data?.length));
    load();
  }, [session]);

  if (!supabase) return <div className="admin"><h1>Panel</h1><p className="err">Falta configurar Supabase en este sitio.</p></div>;
  if (session === undefined) return <div className="admin" aria-busy="true" />;
  if (!session) return <Login />;
  if (isAdmin === false) return (
    <div className="admin"><h1>Sin acceso</h1><p className="note">El correo {session.user.email} no tiene permiso para editar la ruta.</p><button className="btn" onClick={() => supabase.auth.signOut()}>Salir</button></div>
  );

  const sorted = [...stops].sort((a, b) => a.ord - b.ord);
  const visible = sorted.filter((s) => s.visible);
  let km = 0;
  if (track) { const dense = densify(track); km = lengthKm(routeSegments(visible, dense, arrivals(visible, dense))); }

  const toggle = async (s) => {
    setStops(stops.map((x) => (x.id === s.id ? { ...x, visible: !x.visible } : x)));
    const { error } = await supabase.from("stops").update({ visible: !s.visible }).eq("id", s.id);
    if (error) { setMsg("No se guardó: " + error.message); load(); } else setMsg("");
  };
  const move = async (s, dir) => {
    const i = sorted.indexOf(s);
    const o = sorted[i + dir];
    if (!o) return;
    setStops(stops.map((x) => (x.id === s.id ? { ...x, ord: o.ord } : x.id === o.id ? { ...x, ord: s.ord } : x)));
    const a = await supabase.from("stops").update({ ord: o.ord }).eq("id", s.id);
    const b = await supabase.from("stops").update({ ord: s.ord }).eq("id", o.id);
    if (a.error || b.error) { setMsg("No se pudo cambiar el orden."); load(); } else setMsg("");
  };

  return (
    <div className="admin">
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <h1 style={{ flex: 1 }}>Ruta Exposición – Bella Vista</h1>
        <button className="link" onClick={() => supabase.auth.signOut()}>Salir</button>
      </div>
      <p className="note">Lo que cambies aquí aparece al momento en el mapa de los turistas. Ellos no ven esta pantalla.</p>
      <div className="stats">
        <div className="card"><b>{visible.length}</b><span>paradas visibles</span></div>
        <div className="card"><b>{stops.length - visible.length}</b><span>ocultas</span></div>
        <div className="card"><b>{km.toFixed(1)}</b><span>km de ruta</span></div>
      </div>
      {track && <Preview stops={stops} track={track} />}
      <p className="note">Si cambias el orden y dos paradas seguidas no quedan sobre el trazado, la línea las une en recta con trazo punteado.</p>
      {msg && <p className="err">{msg}</p>}
      {[0, 1].map((t) => (
        <div className="card" key={t}>
          <div className="meta" style={{ color: TRAMO_COLORS[t], marginBottom: 6 }}>{TRAMOS[t]}</div>
          {sorted.filter((s) => s.tramo === t).map((s) => (
            <div key={s.id}>
              <div className="st">
                <input className="chk" type="checkbox" checked={s.visible} onChange={() => toggle(s)} aria-label={(s.visible ? "Ocultar " : "Mostrar ") + s.name} />
                <div className="nm">{s.name}<small>{s.visible ? "Visible" : "Oculta"}{s.photo_url ? " · con foto" : ""}{s.story ? " · con historia" : ""}</small></div>
                <button className="sq" aria-label={"Subir " + s.name} onClick={() => move(s, -1)}>↑</button>
                <button className="sq" aria-label={"Bajar " + s.name} onClick={() => move(s, 1)}>↓</button>
                <button className="btn" style={{ height: 40, fontSize: 15 }} onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? "Cerrar" : "Editar"}</button>
              </div>
              {open === s.id && <Editor stop={s} onSaved={load} onClose={() => setOpen(null)} />}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
