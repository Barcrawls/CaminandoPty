// Mapa base: teselas de OpenStreetMap servidas por OpenFreeMap (gratis, sin llave),
// recoloreadas con la paleta aprobada: gris perla, calles blancas, avenidas en amarillo claro.
export const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

const C = {
  land: "#EEF1F4",
  water: "#9FD6F2",
  park: "#C9E6B5",
  street: "#FFFFFF",
  casing: "#D3DAE3",
  major: "#FFF3D1",
  majorCasing: "#E2C26E",
  building: "#E3E8EE",
  label: "#45557A",
};

function set(map, id, prop, value) {
  try { map.setPaintProperty(id, prop, value); } catch { /* la capa no tiene esa propiedad */ }
}

export function recolor(map) {
  const layers = map.getStyle()?.layers || [];
  for (const l of layers) {
    const id = l.id;
    const sl = l["source-layer"] || "";
    if (l.type === "background") set(map, id, "background-color", C.land);
    else if (sl === "water" && l.type === "fill") set(map, id, "fill-color", C.water);
    else if (sl === "waterway" && l.type === "line") set(map, id, "line-color", C.water);
    else if ((sl === "park" || /park|grass|wood|landcover/.test(id)) && l.type === "fill") set(map, id, "fill-color", C.park);
    else if (sl === "landuse" && l.type === "fill") set(map, id, "fill-color", C.land);
    else if (sl === "building" && l.type === "fill") set(map, id, "fill-color", C.building);
    else if (sl === "transportation" && l.type === "line") {
      const major = /motorway|trunk|primary/.test(id);
      if (/casing/.test(id)) set(map, id, "line-color", major ? C.majorCasing : C.casing);
      else set(map, id, "line-color", major ? C.major : C.street);
    } else if (l.type === "symbol" && /road|transportation|street|highway/.test(id + sl)) {
      set(map, id, "text-color", C.label);
      set(map, id, "text-halo-color", "#FFFFFF");
      set(map, id, "text-halo-width", 1.6);
    }
  }
}
