import { createClient } from "@supabase/supabase-js";
import seed from "./seed.json";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = url && key ? createClient(url, key) : null;

export const TRAMOS = seed.tramos;
export const TRAMO_COLORS = ["#C8323A", "#1F63B5"];
export const TRAMO_TINTS = ["#F7DADB", "#DCE9F8"];

// Carga paradas y trazado. Sin Supabase configurado, usa los datos del mapa de Dylan.
export async function loadTour() {
  if (!supabase) return { stops: seed.stops, track: seed.track, source: "seed" };
  const [s, r] = await Promise.all([
    supabase.from("stops").select("*").order("ord"),
    supabase.from("route").select("track").eq("id", 1).maybeSingle(),
  ]);
  if (s.error || !s.data?.length) return { stops: seed.stops, track: seed.track, source: "seed" };
  return { stops: s.data, track: r.data?.track || seed.track, source: "supabase" };
}

// Acceso del turista: enlace personal (?t=...) que Dylan envía, o sesión de administrador.
export async function checkAccess(token) {
  if (!supabase) return { ok: true, name: null };
  if (token) {
    const { data } = await supabase.rpc("guest_access", { p_token: token });
    if (data && data.length) return { ok: true, name: data[0].name, via: "guest" };
  }
  const { data: s } = await supabase.auth.getSession();
  if (s?.session) {
    const { data: a } = await supabase.from("admins").select("email");
    if (a && a.length) return { ok: true, name: null, via: "admin" };
  }
  return { ok: false };
}

export function guestLink(token) {
  const base = typeof window !== "undefined" ? window.location.origin : "https://caminandopty.com";
  return `${base}/?t=${token}`;
}
