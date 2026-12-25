// Configuration. Tant que `firebase` vaut null, l'app fonctionne en MODE LOCAL (données dans ce navigateur, sans synchronisation).
// Pour synchroniser les deux personnes : coller ici la configuration web du projet Firebase (elle est publique par conception ;
// la sécurité vient de la connexion et des règles Firestore, voir README.md).
export const CONFIG = {
  firebase: null,
  /* Exemple :
  firebase: { apiKey: "...", authDomain: "xxx.firebaseapp.com", projectId: "xxx", appId: "..." },
  */
  // Un identifiant sans « @ » (ex. « emilien ») est complété par ce domaine fictif pour former l'adresse de connexion Firebase.
  domaine: "couple-postes.app",
  personnes: [
    { id: "emilien", nom: "Emilien", eligibleDefaut: ["SPR"] },
    { id: "chiara", nom: "Chiara", eligibleDefaut: ["SPR", "JUGE", "JE", "JI", "JAP", "JCP"] },
  ],
};
