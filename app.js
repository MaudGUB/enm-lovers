import { CONFIG } from "./config.js";
import { parseListe, totalPostes, CATEGORIES } from "./parser.js";
import { meilleursCouples, evaluer, garantie, restant } from "./engine.js";

/* ---------- Utilitaires ---------- */
const h = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (["value", "checked", "disabled", "selected"].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
const $app = document.getElementById("app");
const P = CONFIG.personnes; // [0] = A, [1] = B
const nomDe = (slot) => P.find((p) => p.id === slot)?.nom || slot;
const cleLocale = "postes-couple-v1";

/* ---------- État ---------- */
const S = {
  postes: [],
  voeux: Object.fromEntries(P.map((p) => [p.id, { ids: [], elig: p.eligibleDefaut.slice() }])),
  live: { rangs: {}, courant: 1, mode: "somme", pris: {} },
};
const ui = { tab: "liste", slot: P[0].id, moi: null, user: null, sync: "", filtres: {}, import: null, voirTous: false, rech: "", caSel: "" };
let adapter = null;

/* ---------- Adaptateur local (sans Firebase) ---------- */
function adapterLocal() {
  const charger = () => { try { return JSON.parse(localStorage.getItem(cleLocale) || "null"); } catch { return null; } };
  const sauver = () => localStorage.setItem(cleLocale, JSON.stringify(S));
  const d = charger();
  if (d) { S.postes = d.postes || []; Object.assign(S.voeux, d.voeux || {}); Object.assign(S.live, d.live || {}); }
  return {
    mode: "local",
    async postes(list) { S.postes = list; sauver(); },
    async voeux(slot) { sauver(); },
    async live() { sauver(); },
    async pris() { sauver(); },
    async resetPris() { S.live.pris = {}; sauver(); },
  };
}

/* ---------- Adaptateur Firebase (Spark : Auth + Firestore, aucune fonction serveur) ---------- */
async function adapterFirebase(cfg, render) {
  const V = "10.14.1", base = `https://www.gstatic.com/firebasejs/${V}/`;
  const [{ initializeApp }, A, F] = await Promise.all([import(base + "firebase-app.js"), import(base + "firebase-auth.js"), import(base + "firebase-firestore.js")]);
  const app = initializeApp(cfg);
  const auth = A.getAuth(app);
  const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  const dPostes = F.doc(db, "couple", "postes"), dLive = F.doc(db, "couple", "live");
  const dVoeux = (slot) => F.doc(db, "couple", "voeux_" + slot);
  let unsubs = [];
  const majSync = (snap) => { ui.sync = snap.metadata.hasPendingWrites ? "envoi en cours…" : snap.metadata.fromCache ? "hors ligne (données locales)" : "synchronisé"; };
  const ecoute = () => {
    unsubs.push(F.onSnapshot(dPostes, { includeMetadataChanges: true }, (s) => { if (s.exists()) S.postes = s.data().liste || []; majSync(s); render(); }));
    unsubs.push(F.onSnapshot(dLive, { includeMetadataChanges: true }, (s) => { if (s.exists()) { const d = s.data(); S.live = { rangs: d.rangs || {}, courant: d.courant || 1, mode: d.mode || "somme", pris: d.pris || {} }; } majSync(s); render(); }));
    for (const p of P) unsubs.push(F.onSnapshot(dVoeux(p.id), (s) => { if (s.exists()) S.voeux[p.id] = { ids: s.data().ids || [], elig: s.data().elig || p.eligibleDefaut.slice() }; render(); }));
  };
  A.onAuthStateChanged(auth, (u) => {
    unsubs.forEach((x) => x()); unsubs = [];
    ui.user = u;
    if (u) {
      const mail = (u.email || "").toLowerCase();
      const trouve = P.find((p) => mail.startsWith(p.id.toLowerCase() + "@"));
      ui.moi = trouve ? trouve.id : null;
      if (ui.moi) ui.slot = ui.moi;
      ecoute();
    }
    ui.authPret = true; render();
  });
  return {
    mode: "firebase",
    async connexion(id, mdp) {
      const email = id.includes("@") ? id : `${id.trim().toLowerCase()}@${CONFIG.domaine}`;
      await A.signInWithEmailAndPassword(auth, email, mdp);
    },
    async deconnexion() { await A.signOut(auth); },
    async postes(list) { await F.setDoc(dPostes, { liste: list, maj: Date.now() }); },
    async voeux(slot) { await F.setDoc(dVoeux(slot), S.voeux[slot]); },
    async live(patch) { await F.setDoc(dLive, patch, { merge: true }); },
    async pris(id, n) { await F.setDoc(dLive, { pris: { [id]: n } }, { merge: true }); },
    async resetPris() { await F.setDoc(dLive, { pris: {} }, { mergeFields: ["pris"] }); },
  };
}

/* ---------- Accesseurs ---------- */
const parId = () => new Map(S.postes.map((p) => [p.id, p]));
const idsValides = (slot) => { const m = parId(); return S.voeux[slot].ids.filter((id) => m.has(id)); };
const libPoste = (p) => (p.siege ? `Cour d'appel de ${p.ca}` : p.lieu) + " · " + p.fonction;
const rang = (slot) => S.live.rangs[slot] || null;
const A = P[0].id, B = P[1].id;

/* ---------- Écritures ---------- */
const run = (fn) => Promise.resolve(fn).catch((e) => { console.error(e); alert("Enregistrement impossible : " + (e.code || e.message)); });
const saveVoeux = (slot) => run(adapter.voeux(slot));
const saveLive = (patch) => { for (const [k, v] of Object.entries(patch)) { if (k === "rangs") S.live.rangs = { ...S.live.rangs, ...v }; else S.live[k] = v; } run(adapter.live(patch)); render(); };
const setPris = (id, n) => { S.live.pris = { ...S.live.pris, [id]: n }; run(adapter.pris(id, n)); render(); };

/* ---------- Rendu général ---------- */
function render() {
  const actif = document.activeElement;
  const memo = actif && actif.id ? { id: actif.id, s: actif.selectionStart, e: actif.selectionEnd } : null;
  $app.textContent = "";
  if (adapter && adapter.mode === "firebase" && !ui.user) { $app.append(vueConnexion()); return; }
  const tabs = [["liste", "1 · Liste des postes"], ["voeux", "2 · Vœux & classement"], ["direct", "3 · Appel en direct"]];
  $app.append(
    h("header", { class: "top" },
      h("div", { class: "brand" }, h("small", {}, "Affectations ENM"), "Postes à deux"),
      h("nav", { class: "tabs" }, tabs.map(([k, l]) => h("button", { "aria-selected": String(ui.tab === k), onclick: () => { ui.tab = k; render(); window.scrollTo(0, 0); } }, l))),
      h("div", { class: "who" },
        adapter.mode === "local" ? h("span", { class: "tag warn" }, "Mode local : non synchronisé") : [h("span", {}, ui.user.email.split("@")[0]), h("span", { class: "muted" }, ui.sync), h("button", { class: "small", onclick: () => adapter.deconnexion() }, "Déconnexion")],
      )),
    h("main", {}, barreRangs(), ui.tab === "liste" ? vueListe() : ui.tab === "voeux" ? vueVoeux() : vueDirect()),
  );
  if (memo) { const el = document.getElementById(memo.id); if (el) { el.focus(); try { el.setSelectionRange(memo.s, memo.e); } catch {} } }
}

function vueConnexion() {
  const id = h("input", { id: "lid", placeholder: "Identifiant", autocomplete: "username" });
  const mdp = h("input", { id: "lmdp", type: "password", placeholder: "Mot de passe", autocomplete: "current-password" });
  const err = h("p", { class: "muted", id: "lerr" });
  const go = async (ev) => { ev.preventDefault(); err.textContent = ""; try { await adapter.connexion(id.value, mdp.value); } catch (e) { err.textContent = "Identifiant ou mot de passe incorrect."; } };
  return h("form", { class: "login card", onsubmit: go }, h("h2", {}, "Postes ENM · à deux"), h("p", { class: "muted" }, "Connexion avec l'identifiant et le mot de passe qui vous ont été remis."), id, mdp, h("button", { class: "primary", type: "submit" }, "Se connecter"), err);
}

function barreRangs() {
  const champ = (slot) => h("label", {}, `${nomDe(slot)} · rang de classement `, h("input", { type: "number", min: 1, id: "rang-" + slot, value: rang(slot) || "", onchange: (e) => saveLive({ rangs: { [slot]: parseInt(e.target.value) || null } }) }));
  return h("div", { class: "card row gap" }, h("strong", {}, "Classement de sortie"), champ(A), champ(B),
    h("span", { class: "muted" }, "Le rang est celui de l'appel des postes (1 = premier appelé)."));
}

/* ---------- 1. Liste ---------- */
function vueListe() {
  const imp = ui.import;
  const info = S.postes.length
    ? h("p", {}, h("strong", {}, totalPostes(S.postes) + " postes"), ` (${S.postes.length} types) dans ${new Set(S.postes.map((p) => p.ca)).size} cours d'appel sont chargés.`)
    : h("p", { class: "muted" }, "Aucune liste chargée pour l'instant.");
  const zone = h("textarea", { id: "paste", placeholder: "Collez ici le texte de la liste des postes (copié du PDF)…" });
  const analyser = (texte) => {
    const postes = parseListe(texte);
    const annonce = (texte.match(/(\d{2,4})\s+postes/i) || [])[1];
    ui.import = { postes, annonce: annonce ? parseInt(annonce) : null };
    render();
  };
  const fichier = h("input", {
    type: "file", accept: ".pdf,.txt,application/pdf,text/plain", onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { analyser(f.name.toLowerCase().endsWith(".pdf") ? await texteDuPdf(f) : await f.text()); } catch (err) { alert("Lecture impossible : " + err.message + "\nAstuce : ouvrez le PDF, copiez tout le texte (Ctrl+A, Ctrl+C) et collez-le dans la zone."); }
    },
  });
  const aperçu = imp && h("div", { class: "card" },
    h("h3", {}, "Résultat de la lecture"),
    h("p", {}, h("strong", {}, totalPostes(imp.postes) + " postes"), ` · ${imp.postes.length} types · ${new Set(imp.postes.map((p) => p.ca)).size} cours d'appel`),
    imp.annonce != null && (imp.annonce === totalPostes(imp.postes)
      ? h("div", { class: "banner ok" }, `Cohérent avec le total annoncé par le document (${imp.annonce} postes).`)
      : h("div", { class: "banner ko" }, `Le document annonce ${imp.annonce} postes mais ${totalPostes(imp.postes)} ont été lus : vérifiez avant de continuer.`)),
    h("details", {}, h("summary", {}, "Détail par cour d'appel"), h("table", {}, [...groupBy(imp.postes, (p) => p.ca)].map(([ca, l]) => h("tr", {}, h("td", { class: "ca" }, ca), h("td", {}, l.reduce((s, p) => s + p.qte, 0) + " postes"))))),
    h("div", { class: "row", style: "margin-top:10px" }, h("button", { class: "primary", onclick: () => utiliserListe(imp.postes) }, "Utiliser cette liste")),
  );
  return h("div", {},
    h("div", { class: "card" }, h("h2", {}, "Liste des postes offerts"), info,
      S.postes.length > 0 && h("div", { class: "row" }, h("button", { onclick: () => { if (confirm("Remettre tous les postes comme disponibles ?")) { run(adapter.resetPris()); render(); } } }, "Remettre tous les postes disponibles")),
    ),
    h("div", { class: "card" }, h("h3", {}, "Importer la liste reçue le soir de la publication"),
      h("p", { class: "muted" }, "Déposez le PDF, ou collez son texte. Le format attendu : « Cour d'appel de … », puis « Tribunal judiciaire de … », puis une ligne « - Fonction » par poste."),
      h("div", { class: "row" }, fichier), h("p", { class: "muted" }, "ou"), zone, h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "primary", onclick: () => analyser(document.getElementById("paste").value) }, "Analyser le texte"))),
    aperçu,
    h("div", { class: "card" }, h("h3", {}, "Répétition"), h("p", { class: "muted" }, "Charge la liste de la promotion 2024 (441 postes) pour s'entraîner. Elle remplace la liste actuelle ; à remplacer par la vraie liste le moment venu."),
      h("button", { onclick: async () => { if (S.postes.length && !confirm("Remplacer la liste actuelle par l'exemple 2024 ?")) return; const d = await (await fetch("data/promo2024.json")).json(); utiliserListe(d.postes, true); } }, "Charger l'exemple 2024")),
  );
}
function utiliserListe(postes, silencieux) {
  if (!postes.length) return alert("Aucun poste lu.");
  S.postes = postes; ui.import = null;
  run(adapter.postes(postes)); run(adapter.resetPris()); S.live.pris = {};
  const m = parId();
  for (const p of P) { const v = S.voeux[p.id]; const avant = v.ids.length; v.ids = v.ids.filter((id) => m.has(id)); if (v.ids.length !== avant || true) saveVoeux(p.id); }
  ui.tab = "voeux"; render();
}
const groupBy = (arr, f) => { const m = new Map(); for (const x of arr) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };

async function texteDuPdf(file) {
  const lib = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/pdf.min.mjs");
  lib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/pdf.worker.min.mjs";
  const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  let out = "";
  for (let n = 1; n <= pdf.numPages; n++) {
    const items = (await (await pdf.getPage(n)).getTextContent()).items.filter((i) => i.str !== undefined);
    const lignes = [];
    for (const it of items.sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4])) {
      const y = it.transform[5]; const l = lignes[lignes.length - 1];
      if (l && Math.abs(l.y - y) < 3) l.t += it.str; else lignes.push({ y, t: it.str });
    }
    out += lignes.map((l) => l.t).join("\n") + "\n\n";
  }
  return out;
}

/* ---------- 2. Vœux ---------- */
function vueVoeux() {
  if (!S.postes.length) return h("div", { class: "banner warn" }, "Chargez d'abord la liste des postes (onglet 1).");
  const slot = ui.slot;
  const f = (ui.filtres[slot] ||= { q: "", ca: "", cat: "elig", cache: true });
  const v = S.voeux[slot];
  const idsOk = idsValides(slot);
  const classes = new Set(idsOk);
  const modifiable = !ui.moi || ui.moi === slot;
  const sel = h("div", { class: "row" }, P.map((p) => h("button", { class: ui.slot === p.id ? "primary" : "", onclick: () => { ui.slot = p.id; render(); } }, "Vœux de " + p.nom)), !modifiable && h("span", { class: "tag warn" }, "lecture seule (ce n'est pas votre compte)"));
  const elig = h("div", { class: "card" }, h("h3", {}, `Postes visés par ${nomDe(slot)}`),
    h("div", { class: "row gap" }, Object.entries(CATEGORIES).filter(([k]) => S.postes.some((p) => p.cat === k)).map(([k, l]) =>
      h("label", {}, h("input", { type: "checkbox", checked: v.elig.includes(k), disabled: !modifiable, onchange: (e) => { v.elig = e.target.checked ? [...v.elig, k] : v.elig.filter((x) => x !== k); saveVoeux(slot); render(); } }), ` ${l} (${S.postes.filter((p) => p.cat === k).reduce((s, p) => s + p.qte, 0)})`))));
  const cas = [...new Set(S.postes.map((p) => p.ca))].sort((a, b) => a.localeCompare(b, "fr"));
  const q = f.q.toLowerCase();
  const catalogue = S.postes.filter((p) => (f.cat === "elig" ? v.elig.includes(p.cat) : f.cat === "tous" ? true : p.cat === f.cat) && (!f.ca || p.ca === f.ca) && (!f.cache || !classes.has(p.id)) && (!q || (p.ca + " " + p.lieu + " " + p.fonction).toLowerCase().includes(q)))
    .sort((a, b) => a.ca.localeCompare(b.ca, "fr") || a.lieu.localeCompare(b.lieu, "fr"));
  const ajouter = (liste) => { v.ids = [...idsOk, ...liste.filter((p) => !classes.has(p.id)).map((p) => p.id)]; saveVoeux(slot); render(); };
  const colCat = h("div", { class: "card" }, h("h3", {}, `Catalogue (${catalogue.length})`),
    h("div", { class: "row" },
      h("input", { id: "rech-" + slot, placeholder: "Rechercher (ville, fonction…)", value: f.q, oninput: (e) => { f.q = e.target.value; render(); } }),
      h("select", { onchange: (e) => { f.ca = e.target.value; render(); } }, h("option", { value: "" }, "Toutes les cours d'appel"), cas.map((c) => h("option", { value: c, selected: f.ca === c }, c))),
      h("select", { onchange: (e) => { f.cat = e.target.value; render(); } }, h("option", { value: "elig", selected: f.cat === "elig" }, "Postes visés"), h("option", { value: "tous", selected: f.cat === "tous" }, "Tous les postes"), Object.entries(CATEGORIES).map(([k, l]) => h("option", { value: k, selected: f.cat === k }, l))),
      h("label", {}, h("input", { type: "checkbox", checked: f.cache, onchange: (e) => { f.cache = e.target.checked; render(); } }), " masquer les déjà classés")),
    h("div", { class: "row", style: "margin:8px 0" }, h("button", { class: "corail", disabled: !modifiable || !catalogue.length, onclick: () => ajouter(catalogue) }, `Ajouter les ${catalogue.length} résultats au classement`)),
    h("ul", { class: "list" }, catalogue.map((p) => h("li", {}, h("button", { class: "small", disabled: !modifiable || classes.has(p.id), onclick: () => ajouter([p]) }, "+"), h("span", { class: "txt" }, h("span", { class: "ca" }, p.ca), " · ", h("span", { class: "lieu" }, p.siege ? "Cour d'appel" : p.lieu), " · ", p.fonction, p.qte > 1 ? ` (×${p.qte})` : "")))));
  const deplacer = (i, j) => { if (j < 0 || j >= idsOk.length || i === j) return; const a = idsOk.slice(); const [x] = a.splice(i, 1); a.splice(j, 0, x); v.ids = a; saveVoeux(slot); render(); };
  const m = parId();
  let dragI = null;
  const colRank = h("div", { class: "card" }, h("h3", {}, `Classement de ${nomDe(slot)} (${idsOk.length})`),
    h("div", { class: "row" },
      h("button", { disabled: !modifiable || !idsOk.length, onclick: () => { const ordre = []; for (const id of idsOk) { const ca = m.get(id).ca; if (!ordre.includes(ca)) ordre.push(ca); } v.ids = ordre.flatMap((ca) => idsOk.filter((id) => m.get(id).ca === ca)); saveVoeux(slot); render(); } }, "Regrouper par cour d'appel"),
      h("button", { disabled: !modifiable || !idsOk.length, onclick: () => { if (confirm("Vider tout le classement ?")) { v.ids = []; saveVoeux(slot); render(); } } }, "Vider")),
    h("p", { class: "muted" }, "Le 1er est le poste préféré. Glissez-déposez, ou utilisez ▲ ▼ ou le numéro. Un poste absent de la liste est considéré comme refusé."),
    h("ul", { class: "list" }, idsOk.map((id, i) => { const p = m.get(id); return h("li", {
      draggable: modifiable ? "true" : null,
      ondragstart: (e) => { dragI = i; e.currentTarget.classList.add("drag"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); },
      ondragend: (e) => e.currentTarget.classList.remove("drag"),
      ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add("over"); },
      ondragleave: (e) => e.currentTarget.classList.remove("over"),
      ondrop: (e) => { e.preventDefault(); if (dragI != null) deplacer(dragI, i); dragI = null; },
    },
      h("span", { class: "grip" }, "⠿"),
      h("input", { type: "number", min: 1, max: idsOk.length, value: i + 1, disabled: !modifiable, style: "width:56px", onchange: (e) => deplacer(i, (parseInt(e.target.value) || i + 1) - 1) }),
      h("span", { class: "txt" }, h("span", { class: "ca" }, p.ca), " · ", h("span", { class: "lieu" }, p.siege ? "Cour d'appel" : p.lieu), " · ", p.fonction, p.qte > 1 ? ` (×${p.qte})` : ""),
      h("button", { class: "small", disabled: !modifiable, onclick: () => deplacer(i, i - 1) }, "▲"), h("button", { class: "small", disabled: !modifiable, onclick: () => deplacer(i, i + 1) }, "▼"),
      h("button", { class: "small", disabled: !modifiable, onclick: () => { v.ids = idsOk.filter((x) => x !== id); saveVoeux(slot); render(); } }, "✕")); })));
  return h("div", {}, h("div", { class: "card" }, sel), elig, h("div", { class: "grid2" }, colCat, colRank), vueCouverture());
}

/* Ressorts où les deux peuvent se retrouver, avec le meilleur couple de chacun */
function vueCouverture() {
  const vA = idsValides(A), vB = idsValides(B);
  const couples = meilleursCouples(S.postes, vA, vB, {}, { mode: S.live.mode, limite: 100000 });
  const best = new Map();
  for (const c of couples) if (!best.has(c.ca)) best.set(c.ca, c);
  const lignes = [...best.values()];
  return h("details", { class: "card", open: true }, h("summary", {}, h("strong", {}, `Cours d'appel où vous pouvez vous retrouver (${lignes.length})`)),
    !lignes.length ? h("p", { class: "muted" }, "Aucune cour d'appel commune pour l'instant : classez des postes dans les mêmes ressorts.") :
      h("table", {}, h("tr", {}, ["Cour d'appel", nomDe(A), nomDe(B), "Score"].map((t) => h("th", {}, t))),
        lignes.map((c) => h("tr", {}, h("td", { class: "ca" }, c.ca), h("td", {}, h("span", { class: "tag e" }, "n°" + c.rA), libPoste(c.a)), h("td", {}, h("span", { class: "tag c" }, "n°" + c.rB), libPoste(c.b)), h("td", {}, c.score)))));
}

/* ---------- 3. Appel en direct ---------- */
function vueDirect() {
  if (!S.postes.length) return h("div", { class: "banner warn" }, "Chargez d'abord la liste des postes (onglet 1).");
  const vA = idsValides(A), vB = idsValides(B), pris = S.live.pris;
  const rA = rang(A), rB = rang(B), c = S.live.courant || 1, mode = S.live.mode;
  const m = parId();
  const parts = h("div", { class: "card row gap sticky-info" },
    h("label", {}, h("strong", {}, "Rang actuellement appelé "), h("input", { type: "number", min: 1, id: "courant", value: c, onchange: (e) => saveLive({ courant: Math.max(1, parseInt(e.target.value) || 1) }) })),
    h("button", { onclick: () => saveLive({ courant: c + 1 }) }, "Suivant ▶"), h("button", { onclick: () => saveLive({ courant: Math.max(1, c - 1) }) }, "◀"),
    h("label", {}, "Meilleur couple selon ", h("select", { onchange: (e) => saveLive({ mode: e.target.value }) }, h("option", { value: "somme", selected: mode === "somme" }, "la somme des deux rangs"), h("option", { value: "pire", selected: mode === "pire" }, "le moins bon des deux rangs"))));
  if (!rA || !rB) return h("div", {}, parts, h("div", { class: "banner warn" }, "Renseignez les deux rangs de classement ci-dessus pour obtenir les recommandations."), vueCoches(vA, vB, null));
  const F = rA <= rB ? A : B, Sd = F === A ? B : A, rF = Math.min(rA, rB), rS = Math.max(rA, rB);
  const couples = meilleursCouples(S.postes, vA, vB, pris, { mode, limite: 100000 });
  const evals = couples.map((cp) => ({ cp, ev: evaluer(S.postes, vA, vB, pris, cp, { rA, rB, c }) }));
  const top = evals[0];
  const premierSur = evals.find((x) => x.ev.separeOK), ensembleSur = evals.find((x) => x.ev.jointOK);
  const kJ = top ? top.ev.kJoint : 0;
  const poste1 = (x) => (F === A ? x.cp.a : x.cp.b), poste2 = (x) => (F === A ? x.cp.b : x.cp.a);
  const carte = (titre, x, extra, cls, vide) => x ? h("div", { class: "card " + (cls || "") }, h("h3", {}, titre),
    h("p", {}, h("span", { class: "tag e" }, nomDe(F)), h("span", { class: "big" }, libPoste(poste1(x))), h("br"), h("span", { class: "tag c" }, nomDe(Sd)), h("span", { class: "big" }, libPoste(poste2(x))), h("br"), h("span", { class: "muted" }, `Cour d'appel de ${x.cp.ca} · rangs ${nomDe(A)} n°${x.cp.rA} / ${nomDe(B)} n°${x.cp.rB}`)), extra,
    h("button", { class: "small", onclick: () => validerCouple(x.cp) }, "Marquer ce couple comme pris")) : h("div", { class: "card" }, h("h3", {}, titre), h("p", { class: "muted" }, vide || "Aucun couple possible."));
  let etat;
  if (c > rS) etat = h("div", { class: "banner ko" }, "Les deux rangs sont déjà passés.");
  else if (c < rF) etat = h("div", { class: "banner warn" }, `Encore ${rF - c} personne(s) avant ${nomDe(F)} (n°${rF}). Cochez les postes pris au fur et à mesure.`);
  else if (c === rF) etat = h("div", { class: "banner ok" }, `Tour de ${nomDe(F)} (n°${rF}) : choisir seul maintenant si le couple est garanti, sinon se révoquer pour être appelé avec ${nomDe(Sd)} (n°${rS}).`);
  else if (c < rS) etat = h("div", { class: "banner warn" }, `${nomDe(F)} s'est révoqué(e) : vous serez appelés ensemble au n°${rS} (encore ${rS - c} personne(s)).`);
  else etat = h("div", { class: "banner ok" }, `C'est à vous deux : choisissez le couple recommandé.`);
  const lignes = evals.slice(0, 25);
  return h("div", {}, parts, etat,
    top ? h("div", { class: "grid2" },
      carte(c >= rS ? "Votre meilleur couple maintenant" : "Meilleur couple (toutes situations)", top, h("p", {}, badge(top.ev.jointOK, "Garanti en attendant l'appel à deux"), badge(top.ev.separeOK, `Garanti si ${nomDe(F)} choisit seul`)), "best"),
      h("div", {}, carte("Meilleur couple garanti si on se révoque / attend le n°" + rS, ensembleSur, ensembleSur && h("p", { class: "muted" }, `Quoi qu'il arrive entre-temps (${kJ} appel(s) intermédiaires au pire), il restera un poste de chacun dans cette cour d'appel.`), "", "Aucune cour d'appel n'offre encore cette garantie : trop d'appels intermédiaires. Le risque diminue au fil des appels ; en attendant, visez le meilleur couple et surveillez les colonnes « garanti »."),
        c <= rF ? carte(`Meilleur couple garanti si ${nomDe(F)} choisit seul maintenant`, premierSur, null, "", "Aucun couple n'est garanti si " + nomDe(F) + " choisit seul : se révoquer reste plus prudent.") : null))
      : h("div", { class: "banner ko" }, "Plus aucun couple possible dans une même cour d'appel avec les vœux actuels. Ajoutez des vœux ou relâchez les critères."),
    h("div", { class: "card" }, h("h3", {}, "Meilleurs couples disponibles"), h("p", { class: "muted" }, "« Garanti » = quoi qu'il arrive entre-temps, chacun aura encore au moins un poste de ses vœux dans cette cour d'appel (pas forcément ce poste précis)."),
      h("table", {}, h("tr", {}, ["#", "Cour d'appel", nomDe(F), nomDe(Sd), "Attendre l'appel à deux", `${nomDe(F)} seul maintenant`].map((t) => h("th", {}, t))),
        lignes.map((x, i) => h("tr", { class: i === 0 ? "best" : "" }, h("td", {}, i + 1), h("td", { class: "ca" }, x.cp.ca), h("td", {}, h("span", { class: "tag e" }, "n°" + (F === A ? x.cp.rA : x.cp.rB)), libPoste(poste1(x))), h("td", {}, h("span", { class: "tag c" }, "n°" + (F === A ? x.cp.rB : x.cp.rA)), libPoste(poste2(x))), h("td", {}, badge(x.ev.jointOK)), h("td", {}, badge(x.ev.separeOK)))))),
    vueCoches(vA, vB, { rA, rB, c }));
}
const badge = (ok, txt) => h("span", { class: "tag " + (ok ? "ok" : "ko") }, (ok ? "✔ " : "✖ ") + (txt || (ok ? "garanti" : "risqué")));
function validerCouple(cp) {
  const a = cp.a, b = cp.b;
  const pr = { ...S.live.pris }; pr[a.id] = (pr[a.id] || 0) + 1; pr[b.id] = (pr[b.id] || 0) + 1;
  S.live.pris = pr; run(adapter.pris(a.id, pr[a.id])); run(adapter.pris(b.id, pr[b.id])); render();
}

function vueCoches(vA, vB) {
  const m = new Map(); vA.forEach((id, i) => m.set(id, { a: i + 1 })); vB.forEach((id, i) => m.set(id, { ...(m.get(id) || {}), b: i + 1 }));
  const liste = S.postes.filter((p) => ui.voirTous || m.has(p.id)).filter((p) => !ui.caSel || p.ca === ui.caSel).filter((p) => !ui.rech || (p.ca + " " + p.lieu + " " + p.fonction).toLowerCase().includes(ui.rech.toLowerCase()));
  const cas = [...new Set(S.postes.map((p) => p.ca))].sort((a, b) => a.localeCompare(b, "fr"));
  const groupes = groupBy(liste.sort((a, b) => a.ca.localeCompare(b.ca, "fr") || a.lieu.localeCompare(b.lieu, "fr")), (p) => p.ca);
  const pris = S.live.pris;
  return h("div", { class: "card" }, h("h2", {}, "Postes pris : cochez au fil des appels"),
    h("div", { class: "row" },
      h("input", { id: "rech-live", placeholder: "Rechercher…", value: ui.rech, oninput: (e) => { ui.rech = e.target.value; render(); } }),
      h("select", { onchange: (e) => { ui.caSel = e.target.value; render(); } }, h("option", { value: "" }, "Toutes les cours d'appel"), cas.map((c) => h("option", { value: c, selected: ui.caSel === c }, c))),
      h("label", {}, h("input", { type: "checkbox", checked: ui.voirTous, onchange: (e) => { ui.voirTous = e.target.checked; render(); } }), " afficher aussi les postes que vous n'avez pas classés")),
    [...groupes].map(([ca, l]) => {
      const rest = l.reduce((s, p) => s + restant(p, pris), 0);
      return h("details", { class: "ca-d", open: !!ui.caSel || !!ui.rech }, h("summary", {}, ca, h("span", { class: "muted" }, `  ·  ${rest} poste(s) restant(s)`)),
        l.map((p) => { const r = restant(p, pris); const t = m.get(p.id) || {};
          return h("div", { class: "poste" }, h("span", { class: "txt " + (r === 0 ? "taken" : "") }, h("span", { class: "lieu" }, p.siege ? "Cour d'appel" : p.lieu), " · ", p.fonction, "  ", t.a && h("span", { class: "tag e" }, `${nomDe(A)} n°${t.a}`), t.b && h("span", { class: "tag c" }, `${nomDe(B)} n°${t.b}`)),
            h("span", { class: "muted" }, `${r}/${p.qte} dispo`),
            h("button", { class: "small", disabled: r === 0, onclick: () => setPris(p.id, (pris[p.id] || 0) + 1) }, "Pris"),
            h("button", { class: "small", disabled: !(pris[p.id] > 0), onclick: () => setPris(p.id, Math.max(0, (pris[p.id] || 0) - 1)) }, "Annuler")); }));
    }));
}

/* ---------- Démarrage ---------- */
(async () => {
  try {
    // « ?local » dans l'adresse : mode entraînement, sans Firebase ni connexion (données seulement dans ce navigateur).
    const forceLocal = new URLSearchParams(location.search).has("local");
    adapter = CONFIG.firebase && !forceLocal ? await adapterFirebase(CONFIG.firebase, render) : adapterLocal();
  } catch (e) { console.error(e); $app.textContent = "Impossible de charger Firebase : " + e.message; return; }
  if (adapter.mode === "local") render();
})();
window.addEventListener("online", () => render());
window.addEventListener("offline", () => render());
