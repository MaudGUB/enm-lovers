// Génère data/geo.json : coordonnées [lat, lon] de chaque juridiction (commune) via geo.api.gouv.fr.
// Clés : « @<cour d'appel> » pour le siège de la cour, « <ville> » pour un tribunal.
import { readFileSync, writeFileSync } from "fs";
const postes = JSON.parse(readFileSync("data/promo2024.json", "utf8")).postes;
const ALIAS = { "Chartes": "Chartres", "Brive": "Brive-la-Gaillarde", "Evry": "Évry-Courcouronnes", "Digne": "Digne-les-Bains", "Val-de-Briey": "Val de Briey", "Saint Denis de La Réunion": "Saint-Denis", "Saint-Etienne": "Saint-Étienne", "Epinal": "Épinal", "Evreux": "Évreux" };
const REGION_DOM = { "Basse-Terre": "01", "Pointe-à-Pitre": "01", "Fort-de-France": "02", "Cayenne": "03", "Saint Denis de La Réunion": "04", "Mamoudzou": "06" };
const cles = new Map(); // clé -> { nom, ca }
for (const p of postes) { const k = p.siege ? "@" + p.ca : p.lieu; if (!cles.has(k)) cles.set(k, { nom: p.siege ? p.ca : p.lieu, ca: p.ca }); }
const out = {}, doutes = [];
for (const [k, { nom, ca }] of cles) {
  const q = ALIAS[nom] || nom;
  const dom = REGION_DOM[nom] || REGION_DOM[ca];
  const r = await (await fetch(`https://geo.api.gouv.fr/communes?nom=${encodeURIComponent(q)}&fields=nom,centre,codeRegion,population&boost=population&limit=6`)).json();
  const ok = r.filter((c) => (dom ? c.codeRegion === dom : !["01", "02", "03", "04", "06"].includes(c.codeRegion)));
  const f = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  const best = ok.find((c) => f(c.nom) === f(q)) || ok[0]; // nom exact d'abord (évite Chaumont -> Chaumontel)
  if (!best) { doutes.push(k + " : aucun résultat"); continue; }
  out[k] = [best.centre.coordinates[1], best.centre.coordinates[0]];
  if (best.nom.toLowerCase().replace(/[^a-z]/g, "") !== q.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "")) doutes.push(`${k} -> ${best.nom}`);
}
writeFileSync("data/geo.json", JSON.stringify(out));
console.log(Object.keys(out).length, "/", cles.size, "\nÀ vérifier :\n" + doutes.join("\n"));
