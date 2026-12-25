// Moteur : meilleurs couples (même cour d'appel), garanties face aux appels intermédiaires.
// vœux : tableau ordonné d'identifiants de type de poste (1er = préféré), par personne.
// dispo : { id: unités restantes }

export function restant(poste, pris) { return Math.max(0, poste.qte - (pris[poste.id] || 0)); }

export function dispoParCA(postes, pris) {
  const m = {};
  for (const p of postes) m[p.ca] = (m[p.ca] || 0) + restant(p, pris);
  return m;
}

// Unités restantes de la CA qui conviennent à une personne (ses vœux).
function unitesVoeux(postes, voeuxSet, pris, ca) {
  let n = 0;
  for (const p of postes) if (p.ca === ca && voeuxSet.has(p.id)) n += restant(p, pris);
  return n;
}

// Garantie : si k autres personnes (inconnues) passent avant, les deux trouvent-ils quand même
// chacun une unité qui leur convient dans la CA ? (condition de Hall exacte pour 2 personnes)
export function garantie(postes, voeuxA, voeuxB, pris, ca, k) {
  const sA = new Set(voeuxA), sB = new Set(voeuxB);
  let uA = 0, uB = 0, uU = 0;
  for (const p of postes) {
    if (p.ca !== ca) continue;
    const r = restant(p, pris);
    const a = sA.has(p.id), b = sB.has(p.id);
    if (a) uA += r; if (b) uB += r; if (a || b) uU += r;
  }
  return uA > k && uB > k && uU > k + 1;
}

// Meilleurs couples valides. mode : "somme" (rang A + rang B) ou "pire" (le moins bon des deux rangs d'abord).
export function meilleursCouples(postes, voeuxA, voeuxB, pris, { mode = "somme", poidsA = 1, poidsB = 1, limite = 50 } = {}) {
  const byId = new Map(postes.map((p) => [p.id, p]));
  const lA = voeuxA.map((id, i) => ({ p: byId.get(id), r: i + 1 })).filter((x) => x.p && restant(x.p, pris) > 0);
  const lB = voeuxB.map((id, i) => ({ p: byId.get(id), r: i + 1 })).filter((x) => x.p && restant(x.p, pris) > 0);
  const parCA = new Map();
  for (const y of lB) { if (!parCA.has(y.p.ca)) parCA.set(y.p.ca, []); parCA.get(y.p.ca).push(y); }
  const out = [];
  for (const x of lA) {
    const cands = parCA.get(x.p.ca) || [];
    for (const y of cands) {
      if (x.p.id === y.p.id && restant(x.p, pris) < 2) continue; // même poste, une seule unité
      const score = mode === "pire" ? Math.max(x.r * poidsA, y.r * poidsB) * 10000 + x.r * poidsA + y.r * poidsB : x.r * poidsA + y.r * poidsB;
      out.push({ a: x.p, b: y.p, rA: x.r, rB: y.r, ca: x.p.ca, score });
    }
  }
  out.sort((m, n) => m.score - n.score || m.rA - n.rA);
  return out.slice(0, limite);
}

// Situation selon le rang appelé. c = rang de la prochaine personne à choisir. rA/rB = rangs de classement.
// Retourne pour chaque couple : garanti si on se révoque (choix ensemble au rang du 2e) / garanti si le 1er choisit seul maintenant.
export function evaluer(postes, voeuxA, voeuxB, pris, couple, { rA, rB, c }) {
  const premier = rA <= rB ? "A" : "B";
  const rF = Math.min(rA, rB), rS = Math.max(rA, rB);
  const kJoint = Math.max(0, rS - c - (rF >= c ? 1 : 0));
  const kSepare = Math.max(0, rS - rF - 1);
  const sB = new Set(premier === "A" ? voeuxB : voeuxA);
  const jointOK = garantie(postes, voeuxA, voeuxB, pris, couple.ca, kJoint);
  // Le premier choisit « a » maintenant : le second doit encore trouver une unité de la CA, hors celle prise.
  const pF = premier === "A" ? couple.a : couple.b;
  let uS = 0;
  for (const p of postes) if (p.ca === couple.ca && sB.has(p.id)) uS += restant(p, pris) - (p.id === pF.id ? 1 : 0);
  const separeOK = uS > kSepare;
  return { premier, jointOK, separeOK, kJoint, kSepare, margeSepare: uS - kSepare };
}
