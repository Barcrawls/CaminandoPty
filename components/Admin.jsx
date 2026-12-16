"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { supabase, TRAMOS, TRAMO_COLORS, guestLink } from "../lib/data";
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


const PAGOS = { efectivo: "Efectivo", yappy: "Yappy", ach: "ACH" };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });
const fmtDate = (d) => new Date(d + "T12:00:00").toLocaleDateString("es-PA", { weekday: "long", day: "numeric", month: "long" });

function mailHref(g) {
  const link = guestLink(g.token);
  const subject = "Tu acceso al Up Walking Tour";
  const body = `Hola ${g.name.split(" ")[0]},\n\nGracias por venir al Up Walking Tour por Bella Vista Viejo y La Exposición (${fmtDate(g.tour_date)}).\n\nEste es tu enlace personal al mapa del recorrido. Ábrelo en tu teléfono el día del tour:\n${link}\n\nAl llegar a cada parada, suelta su globo y descubre la historia del edificio.\n\nNos vemos,\nDylan · Caminando PTY`;
  return `mailto:${encodeURIComponent(g.email || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function waHref(g) {
  let n = (g.phone || "").replace(/\D/g, "");
  if (n.length === 8) n = "507" + n;
  const text = `Hola ${g.name.split(" ")[0]}, este es tu acceso al mapa del Up Walking Tour (${fmtDate(g.tour_date)}): ${guestLink(g.token)}`;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

function Guests() {
  const [date, setDate] = useState(today());
  const [list, setList] = useState([]);
  const [f, setF] = useState({ name: "", email: "", phone: "", party_size: 1, notes: "", payment: "" });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(null);
  const [copied, setCopied] = useState(null);

  const load = async () => {
    const { data, error } = await supabase.from("guests").select("*").eq("tour_date", date).order("created_at");
    if (error) setMsg("No se pudo cargar la lista: " + error.message); else setList(data);
  };
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(t); window.removeEventListener("focus", onFocus); };
  }, [date]);

  const add = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg("");
    const row = { name: f.name.trim(), email: f.email.trim() || null, phone: f.phone.trim() || null, party_size: Number(f.party_size) || 1, notes: f.notes.trim() || null, payment: f.payment || null, tour_date: date };
    const { error } = await supabase.from("guests").insert(row);
    setBusy(false);
    if (error) setMsg("No se agregó: " + error.message);
    else { setF({ name: "", email: "", phone: "", party_size: 1, notes: "", payment: "" }); load(); }
  };
  const update = async (g, patch) => {
    setList(list.map((x) => (x.id === g.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from("guests").update(patch).eq("id", g.id);
    if (error) { setMsg("No se guardó: " + error.message); load(); }
  };
  const del = async (g) => {
    const { error } = await supabase.from("guests").delete().eq("id", g.id);
    setConfirmDel(null);
    if (error) setMsg("No se borró: " + error.message); else load();
  };
  const copy = async (g) => {
    try { await navigator.clipboard.writeText(guestLink(g.token)); setCopied(g.id); setTimeout(() => setCopied(null), 1500); } catch { setMsg("No se pudo copiar. Mantén presionado el enlace para copiarlo."); }
  };

  const bookingLink = (typeof window !== "undefined" ? window.location.origin : "https://caminandopty.com") + "/reserva?fecha=" + date;
  const copyBooking = async () => { try { await navigator.clipboard.writeText(bookingLink); setCopied("reserva"); setTimeout(() => setCopied(null), 1500); } catch { setMsg("No se pudo copiar el enlace."); } };
  const shareBooking = `https://wa.me/?text=${encodeURIComponent("Reserva tu lugar en el Up Walking Tour del " + fmtDate(date) + ": " + bookingLink)}`;
  const people = list.reduce((a, g) => a + g.party_size, 0);
  const inside = list.filter((g) => g.checked_in).reduce((a, g) => a + g.party_size, 0);

  return (
    <>
      <label className="field">Fecha del tour<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <div className="stats">
        <div className="card"><b>{list.length}</b><span>reservas</span></div>
        <div className="card"><b>{people}</b><span>personas</span></div>
        <div className="card"><b>{inside}</b><span>llegaron</span></div>
        <div className="card"><b>{list.filter((g) => g.paid).reduce((a, g) => a + g.party_size, 0)}</b><span>pagaron</span></div>
      </div>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="meta">Enlace de reserva para el {fmtDate(date)}</div>
        <p className="note" style={{ margin: 0 }}>Compártelo y cada persona llena sus datos: le llega la confirmación por correo y aparece sola en esta lista.</p>
        <div className="note" style={{ wordBreak: "break-all", fontWeight: 700, color: "#1B2A4A" }}>{bookingLink}</div>
        <div className="btns">
          <button className="btn grow" style={{ height: 44, fontSize: 15 }} onClick={copyBooking}>{copied === "reserva" ? "Copiado" : "Copiar enlace"}</button>
          <a className="btn grow" style={{ height: 44, fontSize: 15 }} href={shareBooking} target="_blank" rel="noreferrer">Compartir por WhatsApp</a>
        </div>
      </div>
      <form className="card" onSubmit={add} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="meta">Agregar cliente para el {fmtDate(date)}</div>
        <label className="field">Nombre<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <div style={{ display: "flex", gap: 10 }}>
          <label className="field" style={{ flex: 2 }}>Correo<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
          <label className="field" style={{ flex: 1 }}>Personas<input type="number" min={1} max={50} value={f.party_size} onChange={(e) => setF({ ...f, party_size: e.target.value })} /></label>
        </div>
        <label className="field">Teléfono o WhatsApp<input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
        <label className="field">Método de pago<select value={f.payment} onChange={(e) => setF({ ...f, payment: e.target.value })}><option value="">Sin definir</option>{Object.entries(PAGOS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field">Notas<input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
        <button className="btn primary" disabled={busy}>{busy ? "Agregando…" : "Agregar a la lista"}</button>
      </form>
      {msg && <p className="err">{msg}</p>}
      <div className="card">
        {!list.length && <p className="note">Todavía no hay clientes para esta fecha.</p>}
        {list.map((g) => (
          <div className="st" key={g.id} style={{ flexWrap: "wrap" }}>
            <input className="chk" type="checkbox" checked={g.checked_in} aria-label={"Check-in de " + g.name}
              onChange={() => update(g, { checked_in: !g.checked_in, checked_in_at: g.checked_in ? null : new Date().toISOString() })} />
            <div className="nm">{g.name} · {g.party_size} {g.party_size === 1 ? "persona" : "personas"}
              <small>{[g.email, g.phone, g.notes].filter(Boolean).join(" · ") || "Sin datos de contacto"}{g.source === "formulario" ? " · reservó en línea" : ""}{g.sent_at ? " · acceso enviado" : ""}{g.checked_in ? " · llegó" : ""}</small>
              <small style={{ color: g.paid ? "#1E7A4C" : "#45557A", fontWeight: 700 }}>Pago: {PAGOS[g.payment] || "sin definir"}{g.paid ? " · pagado" : " · pendiente"}</small>
            </div>
            <div className="btns" style={{ width: "100%", flexWrap: "wrap" }}>
              {g.email && <a className="btn" style={{ height: 40, fontSize: 15 }} href={mailHref(g)} onClick={() => update(g, { sent_at: new Date().toISOString() })}>Enviar correo</a>}
              {g.phone && <a className="btn" style={{ height: 40, fontSize: 15 }} href={waHref(g)} target="_blank" rel="noreferrer" onClick={() => update(g, { sent_at: new Date().toISOString() })}>WhatsApp</a>}
              <button className="btn" style={{ height: 40, fontSize: 15 }} onClick={() => update(g, { paid: !g.paid })}>{g.paid ? "Marcar sin pagar" : "Marcar pagado"}</button>
              <button className="btn" style={{ height: 40, fontSize: 15 }} onClick={() => copy(g)}>{copied === g.id ? "Copiado" : "Copiar enlace"}</button>
              {confirmDel === g.id
                ? <button className="btn" style={{ height: 40, fontSize: 15, borderColor: "#B42318", color: "#B42318" }} onClick={() => del(g)}>Confirmar borrar</button>
                : <button className="link" style={{ height: 40 }} onClick={() => setConfirmDel(g.id)}>Borrar</button>}
            </div>
          </div>
        ))}
      </div>
      <p className="note">"Enviar correo" abre tu app de correo con el mensaje y el enlace personal listos; solo tocas Enviar. Si borras a un cliente, su enlace deja de funcionar.</p>
    </>
  );
}

export default function Admin() {
  const [session, setSession] = useState(undefined);
  const [isAdmin, setIsAdmin] = useState(null);
  const [stops, setStops] = useState([]);
  const [saved, setSaved] = useState([]);
  const [saving, setSaving] = useState(false);
  const [okMsg, setOkMsg] = useState("");
  const [track, setTrack] = useState(null);
  const [open, setOpen] = useState(null);
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState("clientes");

  useEffect(() => {
    if (!supabase) { setSession(null); return; }
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const load = async (keep = false) => {
    const [s, r] = await Promise.all([supabase.from("stops").select("*").order("ord"), supabase.from("route").select("track").eq("id", 1).maybeSingle()]);
    if (s.data) {
      setSaved(s.data);
      // Al recargar después de editar una parada, conserva el orden y la visibilidad que aún no se guardaron.
      setStops((prev) => keep ? s.data.map((x) => { const d = prev.find((p) => p.id === x.id); return d ? { ...x, ord: d.ord, visible: d.visible } : x; }) : s.data);
    }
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

  const byId = Object.fromEntries(saved.map((x) => [x.id, x]));
  const changed = stops.filter((x) => !byId[x.id] || byId[x.id].ord !== x.ord || byId[x.id].visible !== x.visible);
  const toggle = (s) => { setOkMsg(""); setStops(stops.map((x) => (x.id === s.id ? { ...x, visible: !x.visible } : x))); };
  const move = (s, dir) => {
    const same = sorted.filter((x) => x.tramo === s.tramo);
    const o = same[same.indexOf(s) + dir];
    if (!o) return;
    setOkMsg("");
    setStops(stops.map((x) => (x.id === s.id ? { ...x, ord: o.ord } : x.id === o.id ? { ...x, ord: s.ord } : x)));
  };
  const saveRoute = async () => {
    setSaving(true); setMsg("");
    const results = await Promise.all(changed.map((x) => supabase.from("stops").update({ ord: x.ord, visible: x.visible }).eq("id", x.id)));
    setSaving(false);
    if (results.some((r) => r.error)) { setMsg("No se guardaron todos los cambios. Revisa tu conexión e intenta de nuevo."); return; }
    setSaved(stops); setOkMsg("Ruta guardada. Los turistas ya ven el cambio.");
  };
  const discard = () => { setStops(saved); setOkMsg(""); setMsg(""); };

  return (
    <div className="admin">
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <h1 style={{ flex: 1 }}>Panel de Caminando PTY</h1>
        <button className="link" onClick={() => supabase.auth.signOut()}>Salir</button>
      </div>
      <div className="segs" role="tablist">
        {[["clientes", "Clientes y check-in"], ["ruta", "Ruta y paradas"]].map(([k, l]) => (
          <button key={k} role="tab" className="seg" aria-pressed={tab === k} aria-selected={tab === k} style={{ "--c": "#1B2A4A" }} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === "clientes" ? <Guests /> : <>
      <p className="note">Marca, oculta o reordena paradas y toca "Guardar ruta". Los turistas solo ven los cambios guardados, y nunca ven esta pantalla.</p>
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
              {open === s.id && <Editor stop={s} onSaved={() => load(true)} onClose={() => setOpen(null)} />}
            </div>
          ))}
        </div>
      ))}
      <div className="savebar" role="status">
        {changed.length > 0
          ? <><span>{changed.length === 1 ? "1 cambio sin guardar" : `${changed.length} cambios sin guardar`}</span>
              <button className="btn" onClick={discard} disabled={saving}>Descartar</button>
              <button className="btn primary" onClick={saveRoute} disabled={saving}>{saving ? "Guardando…" : "Guardar ruta"}</button></>
          : <span>{okMsg || "Todo guardado"}</span>}
      </div>
      </>}
    </div>
  );
}
