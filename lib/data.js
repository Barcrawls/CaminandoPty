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
