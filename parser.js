// Lecture de la « Liste des postes offerts aux auditeurs de justice » (texte extrait du PDF).
// Structure : « Cour d'appel de X » > « Tribunal judiciaire de Y » > « - Fonction » (une ligne par poste).
// Deux lignes identiques = deux postes identiques (on garde la quantité).

export const norm = (s) => String(s).replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim();

export function categorie(fonction) {
  const f = norm(fonction).toLowerCase();
  if (f.startsWith("substitut du procureur")) return "SPR";
  if (f.startsWith("substitut plac")) return "SUBPLACE";
  if (f.startsWith("juge plac")) return "JUGEPLACE";
  if (f.startsWith("juge des enfants")) return "JE";
  if (f.startsWith("juge d'instruction")) return "JI";
  if (f.startsWith("juge de l'application") || f.startsWith("juge d'application")) return "JAP";
  if (f.startsWith("juge des contentieux")) return "JCP";
  if (f.startsWith("juge")) return "JUGE";
  return "AUTRE";
}
export const CATEGORIES = {
  SPR: "Substitut du procureur de la République",
  SUBPLACE: "Substitut placé auprès du procureur général",
  JUGEPLACE: "Juge placé auprès du premier président",
  JUGE: "Juge (siège)",
  JE: "Juge des enfants",
  JI: "Juge d'instruction",
  JAP: "Juge de l'application des peines",
  JCP: "Juge des contentieux de la protection",
  AUTRE: "Autre",
};

function fixFonction(f) {
  f = norm(f);
  if (/^juge de l'application$/i.test(f)) f = "Juge de l'application des peines"; // coupure de page dans la liste 2024
  if (/^juge d'application des peines$/i.test(f)) f = "Juge de l'application des peines";
  return f;
}

export function parseListe(texte) {
  const lignes = String(texte).replace(/\r/g, "").replace(/\f/g, "\n").split("\n");
  const brut = []; // lignes logiques
  for (const l of lignes) {
    const t = norm(l);
    if (!t || /^\d{1,3}$/.test(t)) continue;
    const prev = brut[brut.length - 1];
    const estEntete = /^(cour d'appel|tribunal|outre-mer|liste des postes|direction des services|aux auditeurs|\d+ postes)/i.test(t);
    if (!t.startsWith("-") && !estEntete && prev && prev.startsWith("-") && /-$/.test(prev)) {
      brut[brut.length - 1] = prev + t; // mot coupé en fin de ligne (« Saint-\nMartin »)
      continue;
    }
    brut.push(t);
  }
  let ca = null, site = null;
  const map = new Map();
  for (const t of brut) {
    if (/^cour d'appel/i.test(t) || /^tribunal supérieur d'appel/i.test(t)) { ca = t.replace(/^cour d'appel (de la |de l'|de |d')?/i, "").trim(); ca = ca.charAt(0).toUpperCase() + ca.slice(1); site = null; continue; }
    if (/^tribunal/i.test(t) && !t.startsWith("-")) { site = t; continue; }
    if (t.startsWith("-")) {
      if (!ca) continue;
      const fonction = fixFonction(t.replace(/^-\s*/, ""));
      const ART = { "du ": "Le ", "de la ": "La ", "des ": "Les ", "de l'": "L'" };
      const lieu = site ? site.replace(/^tribunal judiciaire (de la |de l'|du |des |de |d')?/i, (m, a) => ART[(a || "").toLowerCase()] || "").replace(/^tribunal /i, "") : "Cour d'appel";
      const lieuLib = site ? (lieu.charAt(0).toUpperCase() + lieu.slice(1)) : "Cour d'appel";
      const key = [ca, lieuLib, fonction].join("|");
      if (!map.has(key)) map.set(key, { ca, lieu: lieuLib, siege: !site, fonction, cat: categorie(fonction), qte: 0 });
      map.get(key).qte++;
    }
  }
  const utilises = new Set();
  return [...map.values()].map((p) => {
    // identifiant stable (même poste = même id d'une importation à l'autre) : les vœux survivent à une réimportation
    let h = 5381; for (const ch of [p.ca, p.lieu, p.fonction].join("|")) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
    let id = "p" + h.toString(36); while (utilises.has(id)) id += "x"; utilises.add(id);
    return { id, ...p };
  });
}

export const totalPostes = (postes) => postes.reduce((s, p) => s + p.qte, 0);
