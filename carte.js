// Carte de France (Leaflet + fond CARTO/OpenStreetMap) : un marqueur par juridiction.
const LEAFLET = "https://unpkg.com/leaflet@1.9.4/dist/";
let L = null, geo = {};
const cacheGeo = (() => { try { return JSON.parse(localStorage.getItem("geo-cache") || "{}"); } catch { return {}; } })();
const METRO = { latMin: 41, latMax: 51.5, lonMin: -5.6, lonMax: 9.9 };
const estMetro = ([la, lo]) => la >= METRO.latMin && la <= METRO.latMax && lo >= METRO.lonMin && lo <= METRO.lonMax;

function charger() {
  return new Promise((ok, ko) => {
    if (window.L) { L = window.L; return ok(); }
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = LEAFLET + "leaflet.css"; document.head.append(css);
    const s = document.createElement("script"); s.src = LEAFLET + "leaflet.js";
    s.onload = () => { L = window.L; ok(); };
    s.onerror = () => ko(new Error("Carte indisponible (pas de connexion ?)"));
    document.head.append(s);
  }).then(() => fetch("data/geo.json").then((r) => r.json()).then((j) => { geo = j; }).catch(() => { geo = {}; }));
}

// Coordonnées d'une juridiction : table embarquée, puis cache, puis géocodage à la volée (nouvelle liste, nouvelles villes).
async function coord(nom) {
  const direct = geo[nom] || geo["@" + nom] || cacheGeo[nom];
  if (direct) return direct;
  try {
    const r = await (await fetch(`https://geo.api.gouv.fr/communes?nom=${encodeURIComponent(nom)}&fields=centre&boost=population&limit=1`)).json();
    if (r[0]) { cacheGeo[nom] = [r[0].centre.coordinates[1], r[0].centre.coordinates[0]]; localStorage.setItem("geo-cache", JSON.stringify(cacheGeo)); return cacheGeo[nom]; }
  } catch { /* hors ligne : le lieu n'apparaît pas sur la carte mais reste dans la liste */ }
  return null;
}

export function creerCarte(el, onClick) {
  const ctl = { marqueurs: new Map(), pos: new Map() };
  ctl.pret = charger().then(() => {
    ctl.map = L.map(el, { minZoom: 4, maxZoom: 12, zoomSnap: 0.25 }).fitBounds([[41.2, -5], [51.2, 9.6]]);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© contributeurs OpenStreetMap" }).addTo(ctl.map);
  });
  // sites : [{ key, label, style: {color, fillColor, fillOpacity, radius, weight} }]. cadrer : null | "metropole" | [keys]
  ctl.maj = async (sites, cadrer) => {
    await ctl.pret;
    const outremer = [], vus = new Set();
    for (const s of sites) {
      if (!ctl.pos.has(s.key)) ctl.pos.set(s.key, await coord(s.key));
      const c = ctl.pos.get(s.key);
      if (!c) continue;
      if (!estMetro(c)) { outremer.push(s); continue; }
      vus.add(s.key);
      let m = ctl.marqueurs.get(s.key);
      if (!m) { m = L.circleMarker(c, { ...s.style }).addTo(ctl.map).on("click", () => onClick(s.key)); ctl.marqueurs.set(s.key, m); }
      m.setStyle(s.style); m.unbindTooltip(); m.bindTooltip(s.label, { direction: "top", className: "tt-box" });
      if (s.style.fillOpacity > 0.5) m.bringToFront();
    }
    for (const [k, m] of ctl.marqueurs) if (!vus.has(k)) { m.remove(); ctl.marqueurs.delete(k); }
    if (cadrer) ctl.map.invalidateSize(); // la carte peut avoir été créée dans un conteneur de taille nulle
    if (cadrer === "metropole") ctl.map.fitBounds([[41.2, -5], [51.2, 9.6]]);
    else if (Array.isArray(cadrer) && cadrer.length) {
      const pts = cadrer.map((k) => ctl.pos.get(k)).filter((c) => c && estMetro(c));
      if (pts.length) ctl.map.fitBounds(pts, { padding: [40, 40], maxZoom: 9 });
    }
    return { outremer };
  };
  ctl.invalider = () => ctl.pret.then(() => ctl.map.invalidateSize());
  return ctl;
}
