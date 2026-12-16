"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { iconSvg, ICONS } from "../lib/icons";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });
const fmt = (d) => new Date(d + "T12:00:00").toLocaleDateString("es-PA", { weekday: "long", day: "numeric", month: "long" });
const PAGOS = [["efectivo", "Efectivo, el día del tour"], ["yappy", "Yappy"], ["ach", "Transferencia ACH"]];

export default function Booking() {
  const q = useSearchParams();
  const fixedDate = /^\d{4}-\d{2}-\d{2}$/.test(q.get("fecha") || "") ? q.get("fecha") : null;
  const [f, setF] = useState({ name: "", email: "", phone: "", party: 1, payment: "", date: fixedDate || "", website: "" });
  const [state, setState] = useState("form");
  const [err, setErr] = useState("");
  const [res, setRes] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    if (!f.payment) { setErr("Elige cómo vas a pagar."); return; }
    setState("sending"); setErr("");
    try {
      const r = await fetch("/api/reserva", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "No se pudo guardar la reserva."); setState("form"); return; }
      setRes(j); setState("done");
    } catch {
      setErr("No hay conexión. Revisa tu internet e intenta de nuevo."); setState("form");
    }
  };

  if (state === "done") return (
    <main className="admin" style={{ maxWidth: 560 }}>
      <div className="hero"><span dangerouslySetInnerHTML={{ __html: iconSvg("urraca", 180, ICONS.globo) }} /></div>
      <h1>¡Listo, {f.name.split(" ")[0]}!</h1>
      <p className="text">Tu reserva para el {fmt(f.date)} quedó registrada, para {f.party} {Number(f.party) === 1 ? "persona" : "personas"}.</p>
      {res.emailSent
        ? <p className="text">Te enviamos la confirmación a <b>{f.email}</b> con tu enlace personal al mapa del recorrido. Si no la ves, revisa la carpeta de spam.</p>
        : <p className="text">Dylan te enviará la confirmación a <b>{f.email}</b>. Mientras tanto, guarda tu enlace personal al mapa:</p>}
      {f.payment === "yappy" && <p className="text">Para pagar por Yappy: <b>6377-2186</b> (Dylan Figueroa).</p>}
      {f.payment === "ach" && <p className="text">Para pagar por ACH: <b>Dylan Figueroa, Banco General, Cuenta de Ahorros 04-04-98-618691-3</b>.</p>}
      {f.payment === "efectivo" && <p className="text">Pagas en efectivo el día del tour, directamente con Dylan.</p>}
      <a className="btn primary" href={res.link}>Abrir mi mapa del tour</a>
    </main>
  );

  return (
    <form className="admin" style={{ maxWidth: 560 }} onSubmit={submit}>
      <div className="hero"><span dangerouslySetInnerHTML={{ __html: iconSvg("jaen", 180, ICONS.globo) }} /></div>
      <h1>Reserva tu Up Walking Tour</h1>
      <p className="note">Un recorrido a pie con Dylan por Bella Vista Viejo y La Exposición. Llena tus datos y te llega la confirmación por correo.</p>
      <label className="field">Nombre y apellido<input required autoComplete="name" value={f.name} onChange={set("name")} /></label>
      <label className="field">Correo<input required type="email" autoComplete="email" inputMode="email" value={f.email} onChange={set("email")} /></label>
      <label className="field">Teléfono o WhatsApp (opcional)<input type="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} /></label>
      <div style={{ display: "flex", gap: 10 }}>
        <label className="field" style={{ flex: 1 }}>Personas<input required type="number" min={1} max={20} value={f.party} onChange={set("party")} /></label>
        {fixedDate
          ? <div className="field" style={{ flex: 2 }}>Fecha<span style={{ fontWeight: 400, fontSize: 16, padding: "10px 0" }}>{fmt(fixedDate)}</span></div>
          : <label className="field" style={{ flex: 2 }}>Fecha<input required type="date" min={today()} value={f.date} onChange={set("date")} /></label>}
      </div>
      <fieldset className="field" style={{ border: "none", padding: 0, margin: 0 }}>
        <legend style={{ fontWeight: 700, marginBottom: 6 }}>¿Cómo vas a pagar?</legend>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {PAGOS.map(([k, l]) => (
            <label key={k} className="card" style={{ display: "flex", alignItems: "center", gap: 12, fontWeight: 700, padding: "12px 14px", border: f.payment === k ? "2px solid #1B2A4A" : "2px solid transparent" }}>
              <input type="radio" name="payment" value={k} checked={f.payment === k} onChange={set("payment")} style={{ width: 22, height: 22, accentColor: "#1B2A4A" }} />{l}
            </label>
          ))}
        </div>
      </fieldset>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} aria-hidden="true" style={{ position: "absolute", left: -9999, width: 1, height: 1 }} />
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn primary" disabled={state === "sending"}>{state === "sending" ? "Enviando…" : "Confirmar reserva"}</button>
    </form>
  );
}
