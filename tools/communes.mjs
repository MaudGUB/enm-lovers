// Génère data/communes.json : toutes les communes [nom, lat, lon, population] (source : geo.api.gouv.fr), pour un fonctionnement 100 % hors-ligne de la carte.
import { writeFileSync } from "fs";
const r = await (await fetch("https://geo.api.gouv.fr/communes?fields=nom,centre,population&format=json&geometry=centre")).json();
const out = r.filter((c) => c.centre).map((c) => [c.nom, +c.centre.coordinates[1].toFixed(3), +c.centre.coordinates[0].toFixed(3), c.population || 0]);
writeFileSync("data/communes.json", JSON.stringify(out));
console.log(out.length, "communes");
