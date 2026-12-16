import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";

export const runtime = "nodejs";

const PAGO = { efectivo: "Efectivo, el día del tour", yappy: "Yappy", ach: "Transferencia ACH" };

const PAGO_INFO = {
  efectivo: "Pagas en efectivo el día del tour, directamente con Dylan.",
  yappy: "Puedes pagar por Yappy al 6377-2186 (Dylan Figueroa). Envía el comprobante respondiendo a este correo.",
  ach: "Puedes pagar por transferencia ACH a: Dylan Figueroa, Banco General, Cuenta de Ahorros 04-04-98-618691-3. Envía el comprobante respondiendo a este correo.",
};

function fecha(d) {
  return new Date(d + "T12:00:00").toLocaleDateString("es-PA", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export async function POST(req) {
  let b;
  try { b = await req.json(); } catch { return NextResponse.json({ error: "Datos no válidos" }, { status: 400 }); }
  // Campo trampa: las personas no lo ven; los robots sí lo llenan.
  if (b.website) return NextResponse.json({ ok: true, emailSent: false });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ error: "El sitio no está configurado" }, { status: 500 });
  const supabase = createClient(url, key, { auth: { persistSession: false } });

  const name = String(b.name || "").trim();
  const email = String(b.email || "").trim();
  const phone = String(b.phone || "").trim();
  const party = Number(b.party) || 0;
  const payment = String(b.payment || "");
  const date = String(b.date || "");

  const { data: token, error } = await supabase.rpc("create_booking", {
    p_name: name, p_email: email, p_phone: phone, p_party: party, p_payment: payment, p_date: date,
  });
  if (error || !token) {
    const msg = error?.message && !/function|permission|relation/i.test(error.message) ? error.message : "No se pudo guardar la reserva. Intenta de nuevo.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  const site = process.env.SITE_URL || new URL(req.url).origin;
  const link = `${site}/?t=${token}`;

  let emailSent = false;
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (user && pass) {
    try {
      const t = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
      const first = name.split(" ")[0];
      const text = `Hola ${first},\n\nTu reserva para el Up Walking Tour está confirmada.\n\nFecha: ${fecha(date)}\nPersonas: ${party}\nPago: ${PAGO[payment]}\n${PAGO_INFO[payment]}\n\nEste es tu enlace personal al mapa del recorrido por Bella Vista Viejo y La Exposición. Ábrelo en tu teléfono el día del tour:\n${link}\n\nAl llegar a cada parada, suelta su globo y descubre la historia del edificio.\n\nNos vemos,\nDylan · Caminando PTY`;
      const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:24px;color:#1B2A4A;max-width:520px">
<p>Hola ${esc(first)},</p>
<p>Tu reserva para el <b>Up Walking Tour</b> está confirmada.</p>
<p><b>Fecha:</b> ${esc(fecha(date))}<br><b>Personas:</b> ${party}<br><b>Pago:</b> ${esc(PAGO[payment])}</p>
<p style="background:#F4F6FA;border-radius:12px;padding:12px 14px">${esc(PAGO_INFO[payment])}</p>
<p>Este es tu enlace personal al mapa del recorrido por Bella Vista Viejo y La Exposición. Ábrelo en tu teléfono el día del tour:</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#1B2A4A;color:#fff;text-decoration:none;padding:12px 20px;border-radius:24px;font-weight:bold">Abrir mi mapa del tour</a></p>
<p>Al llegar a cada parada, suelta su globo y descubre la historia del edificio.</p>
<p>Nos vemos,<br>Dylan · Caminando PTY</p></div>`;
      await t.sendMail({ from: `Caminando PTY <${user}>`, to: email, replyTo: user, subject: "Tu reserva del Up Walking Tour", text, html });
      emailSent = true;
      await t.sendMail({
        from: `Caminando PTY <${user}>`, to: user, subject: `Nueva reserva: ${name} (${party}) · ${date}`,
        text: `${name}\n${email}${phone ? "\n" + phone : ""}\nPersonas: ${party}\nPago: ${PAGO[payment]}\nFecha: ${fecha(date)}\n\nYa aparece en tu panel.`,
      }).catch(() => {});
    } catch {
      emailSent = false;
    }
  }

  return NextResponse.json({ ok: true, emailSent, link });
}
