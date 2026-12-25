import { CONFIG } from "./config.js";
import { parseListe, totalPostes, CATEGORIES } from "./parser.js";
import { meilleursCouples, restant } from "./engine.js";
import { creerCarte } from "./carte.js";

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
const ui = { tab: "voeux", slot: P[0].id, moi: null, user: null, sync: "", filtres: {}, import: null, voirTous: false, rech: "", caSel: "", cat: "", voeuxSeuls: false, sites: new Set(), carte: null, cadre: null };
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
  const tab = S.postes.length ? ui.tab : "liste"; // sans liste, on tombe sur l'import ; sinon sur les vœux
  const tabs = [["voeux", "1 · Vœux & classement"], ["direct", "2 · Appel en direct"]];
  $app.append(
    h("header", { class: "top" },
      h("div", { class: "brand" }, h("small", {}, "Affectations ENM"), "Postes à deux"),
      h("nav", { class: "tabs" }, tabs.map(([k, l]) => h("button", { "aria-selected": String(tab === k), onclick: () => { ui.tab = k; render(); window.scrollTo(0, 0); } }, l))),
      h("div", { class: "who" },
        h("button", { class: "discret" + (tab === "liste" ? " on" : ""), title: "Importer ou remplacer la liste des postes (une seule fois)", onclick: () => { ui.tab = "liste"; render(); } }, "⚙ Liste des postes"),
        adapter.mode === "local" ? h("span", { class: "tag warn" }, "Mode local : non synchronisé") : [h("span", {}, ui.user.email.split("@")[0]), h("span", { class: "muted" }, ui.sync), h("button", { class: "small", onclick: () => adapter.deconnexion() }, "Déconnexion")],
      )),
    h("main", {}, barreRangs(), tab === "liste" ? vueListe() : tab === "voeux" ? vueVoeux() : vueDirect()),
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

/* Compteur de profondeur : en unités de postes (un poste ×3 compte 3), pas en postes « uniques ».
   Quand le couple est appelé au rang R, R-1 postes sont déjà partis : chacun doit en avoir classé au moins R. */
function compteur(slot) {
  const m = parId();
  const unites = idsValides(slot).reduce((t, id) => t + m.get(id).qte, 0);
  const visees = S.postes.filter((p) => S.voeux[slot].elig.includes(p.cat)).reduce((t, p) => t + p.qte, 0);
  const rangs = [rang(A), rang(B)].filter(Boolean);
  const requis = rangs.length ? Math.max(...rangs) : null;
  const etat = requis == null ? "" : unites < requis ? "ko" : unites < visees ? "warn" : "ok";
  const msg = requis == null ? "Saisissez les rangs de classement pour voir s'il y a assez de postes classés."
    : unites < requis ? `Il manque ${requis - unites} poste(s) : au rang ${requis}, ${requis - 1} postes seront déjà pris.`
    : unites < visees ? `Assez pour le rang ${requis}. Il reste ${visees - unites} poste(s) visé(s) non classé(s) : classez-les tous par sécurité.`
    : "Tous les postes visés sont classés.";
  return h("span", { class: "tag " + etat, title: msg + " (compté en unités : un poste ×3 compte 3)" }, `${nomDe(slot)} : ${unites} classés / ${visees} visés` + (requis ? ` · minimum ${requis}` : ""), etat === "ko" ? " ⚠" : etat === "ok" ? " ✓" : "");
}

function barreRangs() {
  const champ = (slot) => h("label", {}, `${nomDe(slot)} · rang de classement `, h("input", { type: "number", min: 1, id: "rang-" + slot, value: rang(slot) || "", onchange: (e) => saveLive({ rangs: { [slot]: parseInt(e.target.value) || null } }) }));
  const manque = S.postes.length && [A, B].some((s) => { const r = Math.max(...[rang(A), rang(B)].filter(Boolean), 0); return r && idsValides(s).reduce((t, id) => t + parId().get(id).qte, 0) < r; });
  return h("div", { class: "card" }, h("div", { class: "row gap" }, h("strong", {}, "Classement de sortie"), champ(A), champ(B),
    h("span", { class: "muted" }, "Le rang est celui de l'appel des postes (1 = premier appelé).")),
    S.postes.length > 0 && h("div", { class: "row gap compteur" }, h("strong", {}, "Postes classés"), compteur(A), compteur(B)),
    manque && h("div", { class: "banner warn" }, "Il faut classer au moins autant de postes (en unités) que le rang du couple, sinon il peut ne plus rester de choix le moment venu."));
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
    S.postes.length > 0 && (() => {
      const nouv = new Set(imp.postes.map((x) => x.id)), anc = new Map(S.postes.map((x) => [x.id, x]));
      const ajoutes = imp.postes.filter((x) => !anc.has(x.id)).reduce((t, x) => t + x.qte, 0);
      const retires = S.postes.filter((x) => !nouv.has(x.id)).reduce((t, x) => t + x.qte, 0);
      const prisN = Object.values(S.live.pris || {}).reduce((t, n) => t + n, 0);
      return h("div", { class: "banner warn" }, h("strong", {}, `Une liste est déjà chargée (${totalPostes(S.postes)} postes). `), "La nouvelle la remplacerait : ",
        `${ajoutes} poste(s) nouveau(x), ${retires} poste(s) absent(s) de la nouvelle liste. `,
        P.map((q) => { const ids = idsValides(q.id); const perdus = ids.filter((id) => !nouv.has(id)).length; return `${q.nom} : ${ids.length - perdus} vœu(x) conservé(s)` + (perdus ? `, ${perdus} perdu(s)` : "") + ". "; }),
        prisN ? `Les ${prisN} poste(s) marqués « pris » seront remis à zéro.` : "");
    })(),
    h("div", { class: "row", style: "margin-top:10px" }, h("button", { class: "primary", onclick: () => { if (S.postes.length && !confirm(`Remplacer la liste actuelle (${totalPostes(S.postes)} postes) par la nouvelle (${totalPostes(imp.postes)} postes) ?`)) return; utiliserListe(imp.postes); } }, S.postes.length ? "Remplacer la liste actuelle" : "Utiliser cette liste"), h("button", { onclick: () => { ui.import = null; render(); } }, "Annuler")),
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
  const f = (ui.filtres[slot] ||= { q: "", ca: "", cat: "elig", cache: true, mode: "liste" });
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
  const mk = (p) => (p.siege ? p.ca : p.lieu); // clé d'une juridiction sur la carte (siège de la cour = ville de la cour)
  const bascule = h("div", { class: "seg" }, [["liste", "Liste"], ["carte", "Carte"]].map(([k, l]) => h("button", { class: f.mode === k ? "on" : "", onclick: () => { f.mode = k; render(); } }, l)));
  const filtres = h("div", { class: "row" },
    h("input", { id: "rech-" + slot, placeholder: "Rechercher (ville, fonction…)", value: f.q, oninput: (e) => { f.q = e.target.value; render(); } }),
    h("select", { onchange: (e) => { f.ca = e.target.value; render(); } }, h("option", { value: "" }, "Toutes les cours d'appel"), cas.map((c) => h("option", { value: c, selected: f.ca === c }, c))),
    h("select", { onchange: (e) => { f.cat = e.target.value; render(); } }, h("option", { value: "elig", selected: f.cat === "elig" }, "Postes visés"), h("option", { value: "tous", selected: f.cat === "tous" }, "Tous les postes"), Object.entries(CATEGORIES).map(([k, l]) => h("option", { value: k, selected: f.cat === k }, l))),
    h("label", {}, h("input", { type: "checkbox", checked: f.cache, onchange: (e) => { f.cache = e.target.checked; render(); } }), " masquer les déjà classés"));
  const tagIdent = (p) => p.qte > 1 && h("span", { class: "tag warn", title: "Postes identiques : le vœu reste valable tant qu'il en reste au moins un" }, "×" + p.qte + " identiques");
  const colListe = h("div", { class: "card" }, h("div", { class: "row entete" }, h("h3", {}, `Catalogue (${catalogue.reduce((t, x) => t + x.qte, 0)} postes)`), bascule), filtres,
    h("div", { class: "row", style: "margin:8px 0" }, h("button", { class: "corail", disabled: !modifiable || !catalogue.length, onclick: () => ajouter(catalogue) }, `Ajouter les ${catalogue.reduce((t, x) => t + x.qte, 0)} postes au classement` + (catalogue.reduce((t, x) => t + x.qte, 0) !== catalogue.length ? ` (${catalogue.length} lignes)` : ""))),
    h("ul", { class: "list" }, catalogue.map((p) => h("li", {}, h("button", { class: "small", disabled: !modifiable || classes.has(p.id), onclick: () => ajouter([p]) }, "+"), h("span", { class: "txt" }, h("span", { class: "ca" }, p.ca), " · ", h("span", { class: "lieu" }, p.siege ? "Cour d'appel" : p.lieu), " · ", p.fonction, tagIdent(p))))));

  // ----- Mode carte : on clique des villes, on ajoute leurs postes au classement -----
  const colCarte = () => {
    const sitesMap = new Map();
    for (const p of S.postes) { const k = mk(p); if (!sitesMap.has(k)) sitesMap.set(k, { key: k, ca: p.ca, postes: [] }); sitesMap.get(k).postes.push(p); }
    const actifs = new Set(catalogue.map(mk));
    const sA = new Set(idsValides(A)), sB = new Set(idsValides(B));
    const sites = [...sitesMap.values()].map((s) => {
      const a = s.postes.some((p) => sA.has(p.id)), b = s.postes.some((p) => sB.has(p.id)), sel = ui.sites.has(s.key);
      const total = s.postes.reduce((t, p) => t + p.qte, 0);
      return { key: s.key, label: (() => { const rA = idsValides(A), rB = idsValides(B); const MAX = 14;
        const ligne = (q) => { const i = rA.indexOf(q.id), j = rB.indexOf(q.id); return h("div", { class: "tt-l" }, h("span", {}, q.fonction, q.qte > 1 ? ` ×${q.qte}` : ""), i >= 0 && h("span", { class: "tag e" }, nomDe(A)[0] + " n°" + (i + 1)), j >= 0 && h("span", { class: "tag c" }, nomDe(B)[0] + " n°" + (j + 1))); };
        return h("div", { class: "tt" }, h("strong", {}, s.key, h("span", { class: "muted" }, ` · ${total} poste${total > 1 ? "s" : ""}`)), ...s.postes.slice(0, MAX).map(ligne), s.postes.length > MAX && h("div", { class: "muted" }, `… et ${s.postes.length - MAX} autres lignes (cliquez pour tout voir)`)); })(), style: { radius: 5 + Math.min(11, 2 * Math.sqrt(total)), color: sel ? "#002060" : actifs.has(s.key) ? "#ffffff" : "#6b7a99", weight: sel ? 4 : actifs.has(s.key) ? 1.5 : 1.2, opacity: 1, fillColor: a && b ? "#F5926A" : a ? "#8d66d0" : b ? "#F2A8BC" : "#aab4c8", fillOpacity: actifs.has(s.key) ? 0.95 : 0.55 } };
    });
    if (!ui.carte) { const el = h("div", { class: "carte" }); ui.carte = { el, ctl: creerCarte(el, (key) => { if (ui.sites.has(key)) ui.sites.delete(key); else ui.sites.add(key); render(); }) }; }
    const cadrer = ui.cadre !== f.ca ? (f.ca ? sites.filter((s) => sitesMap.get(s.key).ca === f.ca).map((s) => s.key) : "metropole") : null;
    ui.cadre = f.ca;
    const om = h("div", { class: "row" });
    ui.carte.ctl.maj(sites, cadrer).then(({ outremer }) => {
      if (outremer.length) om.append(h("span", { class: "muted" }, "Outre-mer :"), ...outremer.map((s) => h("button", { class: "chip" + (ui.sites.has(s.key) ? " on" : ""), onclick: () => { if (ui.sites.has(s.key)) ui.sites.delete(s.key); else ui.sites.add(s.key); render(); } }, s.key)));
    }).catch((e) => om.append(h("span", { class: "tag ko" }, e.message)));
    setTimeout(() => ui.carte.ctl.invalider(), 50);
    const sel = [...ui.sites].filter((k) => sitesMap.has(k));
    const aAjouter = sel.flatMap((k) => sitesMap.get(k).postes).filter((p) => v.elig.includes(p.cat) && !classes.has(p.id));
    const panneau = sel.length ? [
      h("div", { class: "row", style: "margin:8px 0" },
        h("button", { class: "corail", disabled: !modifiable || !aAjouter.length, onclick: () => ajouter(aAjouter) }, `Ajouter les ${aAjouter.reduce((t, x) => t + x.qte, 0)} postes visés au classement`),
        h("button", { onclick: () => { ui.sites.clear(); render(); } }, "Tout désélectionner")),
      ...sel.map((k) => { const s = sitesMap.get(k); const ressort = S.postes.filter((p) => p.ca === s.ca && v.elig.includes(p.cat) && !classes.has(p.id));
        return h("div", { class: "site" },
          h("div", { class: "row", style: "justify-content:space-between" }, h("strong", {}, k, h("span", { class: "muted" }, ` · cour d'appel de ${s.ca}`)), h("button", { class: "small", onclick: () => { ui.sites.delete(k); render(); } }, "✕")),
          s.postes.map((p) => h("div", { class: "poste" }, h("span", { class: "txt" }, p.fonction, " ", tagIdent(p)),
            classes.has(p.id) ? h("span", { class: "tag ok" }, "classé n°" + (idsOk.indexOf(p.id) + 1))
              : v.elig.includes(p.cat) ? h("button", { class: "small", disabled: !modifiable, onclick: () => ajouter([p]) }, "+ Classer") : h("span", { class: "tag" }, "hors postes visés"))),
          h("button", { class: "small", disabled: !modifiable || !ressort.length, onclick: () => ajouter(ressort) }, `Ajouter tout le ressort de ${s.ca} (${ressort.reduce((t, x) => t + x.qte, 0)})`));
      })] : h("p", { class: "muted" }, "Cliquez sur des villes de la carte pour les sélectionner, puis ajoutez leurs postes au classement.");
    return h("div", { class: "card" }, h("div", { class: "row entete" }, h("h3", {}, "Carte des juridictions"), bascule), filtres,
      h("div", { class: "legende" }, h("span", { class: "pt", style: "background:#8d66d0" }), nomDe(A), h("span", { class: "pt", style: "background:#F2A8BC" }), nomDe(B), h("span", { class: "pt", style: "background:#F5926A" }), "les deux", h("span", { class: "pt", style: "background:#aab4c8" }), "aucun vœu", h("span", { class: "muted" }, " · taille = nombre de postes · contour foncé = sélectionné")),
      ui.carte.el, om, panneau);
  };
  const colCat = f.mode === "carte" ? colCarte() : colListe;
  const deplacer = (i, j) => { if (j < 0 || j >= idsOk.length || i === j) return; const a = idsOk.slice(); const [x] = a.splice(i, 1); a.splice(j, 0, x); v.ids = a; saveVoeux(slot); render(); };
  const m = parId();
  let dragI = null;
  const colRank = h("div", { class: "card" }, h("h3", {}, `Classement de ${nomDe(slot)} (${idsOk.reduce((t, id) => t + m.get(id).qte, 0)} postes`, idsOk.length !== idsOk.reduce((t, id) => t + m.get(id).qte, 0) && h("span", { class: "muted", style: "font-weight:500" }, ` · ${idsOk.length} lignes`), ")"),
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
      h("span", { class: "txt" }, h("span", { class: "ca" }, p.ca), " · ", h("span", { class: "lieu" }, p.siege ? "Cour d'appel" : p.lieu), " · ", p.fonction, p.qte > 1 && h("span", { class: "tag warn", title: "Postes identiques : le vœu reste valable tant qu'il en reste au moins un" }, "×" + p.qte + " identiques")),
      h("button", { class: "small", disabled: !modifiable, onclick: () => deplacer(i, i - 1) }, "▲"), h("button", { class: "small", disabled: !modifiable, onclick: () => deplacer(i, i + 1) }, "▼"),
      h("button", { class: "small", disabled: !modifiable, onclick: () => { v.ids = idsOk.filter((x) => x !== id); saveVoeux(slot); render(); } }, "✕")); })));
  return h("div", {}, h("div", { class: "card" }, sel), elig, h("div", { class: f.mode === "carte" ? "grid2 large" : "grid2" }, colCat, colRank), vueCouverture());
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
const fold = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const CHIPS = [["", "Tous"], ["SPR", "Substituts"], ["JUGE", "Juges"], ["JE", "Enfants"], ["JI", "Instruction"], ["JAP", "JAP"], ["JCP", "Protection"], ["SUBPLACE", "Substituts placés"], ["JUGEPLACE", "Juges placés"]];

function vueDirect() {
  if (!S.postes.length) return h("div", { class: "banner warn" }, "Chargez d'abord la liste des postes (onglet 1).");
  const vA = idsValides(A), vB = idsValides(B), pris = S.live.pris, mode = S.live.mode;
  const rA = rang(A), rB = rang(B);
  const couples = meilleursCouples(S.postes, vA, vB, pris, { mode, limite: 15 });
  const top = couples[0];
  const rangVoeu = new Map(); vA.forEach((id, i) => rangVoeu.set(id, { ...(rangVoeu.get(id) || {}), a: i + 1 })); vB.forEach((id, i) => rangVoeu.set(id, { ...(rangVoeu.get(id) || {}), b: i + 1 }));

  const prendre = (id) => setPris(id, (pris[id] || 0) + 1);
  const annuler = (id) => setPris(id, Math.max(0, (pris[id] || 0) - 1));
  const boutonsPris = (p) => [
    h("button", { class: "pris", disabled: restant(p, pris) === 0, onclick: () => prendre(p.id) }, "Pris"),
    h("button", { class: "small", disabled: !(pris[p.id] > 0), title: "Annuler un « pris »", onclick: () => annuler(p.id) }, "↩"),
  ];
  const dispo = (p) => { const r = restant(p, pris); return h("span", { class: "tag " + (r === 0 ? "ko" : r < p.qte ? "warn" : "ok") }, `${r}/${p.qte} dispo`); };

  // Rappel du principe : le premier des deux se révoque, on choisit ensemble au rang du second.
  let rappel = null;
  if (rA && rB) {
    const F = rA <= rB ? A : B, Sd = F === A ? B : A, rF = Math.min(rA, rB), rS = Math.max(rA, rB);
    rappel = h("p", { class: "muted" }, `${nomDe(F)} (n°${rF}) se révoque : vous choisissez ensemble quand ${nomDe(Sd)} est appelé(e) (n°${rS}).`);
  }
  const bloc = (slot, p, r) => h("div", { class: "pbloc " + (slot === A ? "pa" : "pb") },
    h("span", { class: "tag " + (slot === A ? "e" : "c") }, `${nomDe(slot)} · vœu n°${r}`),
    h("div", { class: "big" }, libPoste(p)),
    h("div", { class: "muted" }, `Cour d'appel de ${p.ca}`),
    h("div", { class: "row", style: "margin-top:8px" }, dispo(p), boutonsPris(p)));
  const haut = h("div", { class: "card hero" },
    h("div", { class: "row", style: "justify-content:space-between" }, h("h2", {}, "Meilleur couple possible maintenant"),
      h("label", { class: "muted" }, "Classer selon ", h("select", { onchange: (e) => saveLive({ mode: e.target.value }) }, h("option", { value: "somme", selected: mode === "somme" }, "la somme des deux rangs"), h("option", { value: "pire", selected: mode === "pire" }, "le moins bon des deux rangs")))),
    top ? h("div", { class: "grid2" }, bloc(A, top.a, top.rA), bloc(B, top.b, top.rB)) : h("div", { class: "banner ko" }, "Plus aucun couple possible dans une même cour d'appel avec les vœux actuels."),
    top && h("p", { class: "muted" }, "Un poste pris ne retire le couple que lorsque tous les postes identiques sont pris. ", "Cochez « Pris » ici ou dans la recherche ci-dessous."),
    rappel);

  // Recherche rapide
  const mots = fold(ui.rech).split(/\s+/).filter(Boolean);
  const cas = [...new Set(S.postes.map((p) => p.ca))].sort((a, b) => a.localeCompare(b, "fr"));
  const res = S.postes.filter((p) => (!ui.cat || p.cat === ui.cat) && (!ui.caSel || p.ca === ui.caSel) && (!ui.voeuxSeuls || rangVoeu.has(p.id))
    && mots.every((m) => fold(p.ca + " " + p.lieu + " " + p.fonction).includes(m)))
    .sort((a, b) => a.ca.localeCompare(b.ca, "fr") || a.lieu.localeCompare(b.lieu, "fr") || a.fonction.localeCompare(b.fonction, "fr"));
  const MAX = 60;
  const ligne = (p) => { const t = rangVoeu.get(p.id) || {}; const r = restant(p, pris);
    return h("div", { class: "poste" + (r === 0 ? " vide" : "") },
      h("span", { class: "txt" }, h("span", { class: "ca" }, p.ca), " · ", h("span", { class: "lieu" }, p.siege ? "Cour d'appel" : p.lieu), " · ", p.fonction, " ",
        t.a && h("span", { class: "tag e" }, `${nomDe(A)} n°${t.a}`), t.b && h("span", { class: "tag c" }, `${nomDe(B)} n°${t.b}`)),
      dispo(p), boutonsPris(p)); };
  const champ = h("input", { id: "rech-live", class: "grand", type: "search", placeholder: "Chercher un poste : « marseille juge », « lille », « enfants »…", value: ui.rech, autocomplete: "off",
    oninput: (e) => { ui.rech = e.target.value; render(); },
    onkeydown: (e) => { if (e.key === "Enter" && res.length === 1 && restant(res[0], pris) > 0) { prendre(res[0].id); } } });
  const centre = h("div", { class: "card" }, h("h2", {}, "Postes pris : cherchez, cliquez « Pris »"), champ,
    h("div", { class: "chips" }, CHIPS.map(([k, l]) => h("button", { class: "chip" + (ui.cat === k ? " on" : ""), onclick: () => { ui.cat = k; render(); } }, l))),
    h("div", { class: "row", style: "margin:8px 0" },
      h("select", { onchange: (e) => { ui.caSel = e.target.value; render(); } }, h("option", { value: "" }, "Toutes les cours d'appel"), cas.map((c) => h("option", { value: c, selected: ui.caSel === c }, c))),
      h("label", {}, h("input", { type: "checkbox", checked: ui.voeuxSeuls, onchange: (e) => { ui.voeuxSeuls = e.target.checked; render(); } }), " seulement mes vœux"),
      h("span", { class: "muted" }, `${res.length} ligne(s) · ${res.reduce((t, x) => t + x.qte, 0)} postes` + (res.length === 1 ? " · Entrée = Pris" : ""))),
    h("div", { class: "resultats" }, res.slice(0, MAX).map(ligne), res.length > MAX && h("p", { class: "muted" }, `Affichage limité à ${MAX} : précisez la recherche.`), !res.length && h("p", { class: "muted" }, "Aucun poste ne correspond.")));

  // Couples suivants (à droite)
  const suite = h("div", { class: "card" }, h("h3", {}, "Couples suivants"),
    couples.slice(1).length ? couples.slice(1).map((x, i) => h("div", { class: "suite" },
      h("div", { class: "ca" }, `${i + 2}. ${x.ca}`),
      h("div", {}, h("span", { class: "tag e" }, nomDe(A) + " n°" + x.rA), libPoste(x.a), " ", h("span", { class: "muted" }, `(${restant(x.a, pris)})`)),
      h("div", {}, h("span", { class: "tag c" }, nomDe(B) + " n°" + x.rB), libPoste(x.b), " ", h("span", { class: "muted" }, `(${restant(x.b, pris)})`)))) : h("p", { class: "muted" }, "Pas d'autre couple."));

  return h("div", {}, haut, h("div", { class: "live-grid" }, centre, suite));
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
