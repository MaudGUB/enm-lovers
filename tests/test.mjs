import { readFileSync } from "fs";
import { parseListe, totalPostes } from "../parser.js";
import { meilleursCouples, garantie, evaluer } from "../engine.js";
import assert from "assert";
const txt = readFileSync(process.argv[2] || "tests/liste2024.txt", "utf8");
const postes = parseListe(txt);
const tot = totalPostes(postes);
console.log("types:", postes.length, "postes:", tot, "CA:", new Set(postes.map(p=>p.ca)).size);
assert.equal(tot, 441, "441 postes attendus");
const cats = {}; postes.forEach(p => cats[p.cat] = (cats[p.cat]||0)+p.qte); console.log(cats);
assert(!postes.some(p=>p.cat==="AUTRE"));
console.log([...new Set(postes.map(p=>p.ca))].join(" | "));
// Moteur : petit scénario
const P = [
 {id:"x1",ca:"Z",lieu:"L1",fonction:"Substitut",cat:"SPR",qte:1},
 {id:"x2",ca:"Z",lieu:"L2",fonction:"Juge",cat:"JUGE",qte:1},
 {id:"x3",ca:"Y",lieu:"L3",fonction:"Substitut",cat:"SPR",qte:2},
];
const E=["x1","x3"], C=["x2","x1","x3"];
let m = meilleursCouples(P,E,C,{});
console.log(m.map(x=>x.a.id+"+"+x.b.id+" "+x.score));
assert.equal(m[0].a.id,"x1"); assert.equal(m[0].b.id,"x2");
// x1 pris -> plus de couple en Z pour E
m = meilleursCouples(P,E,C,{x1:1});
assert(m.every(x=>x.ca==="Y"));
// même poste x3 deux unités ok ; une unité -> refusé
assert(meilleursCouples(P,["x3"],["x3"],{}).length===1);
assert(meilleursCouples(P,["x3"],["x3"],{x3:1}).length===0);
// garanties : Z a 1 unité E (x1), C a x2+x1 : union 2
assert(garantie(P,E,C,{},"Z",0)); assert(!garantie(P,E,C,{},"Z",1));
assert(garantie(P,E,C,{},"Y",0)); assert(garantie(P,["x3"],["x3"],{},"Y",0)); assert(!garantie(P,["x3"],["x3"],{},"Y",1));
console.log("OK");
