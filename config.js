// Configuration. Si `firebase` vaut null, l'app fonctionne en MODE LOCAL (données dans ce navigateur, sans synchronisation).
// Pour synchroniser les deux personnes : coller ici la configuration web du projet Firebase (elle est publique par conception ;
// la sécurité vient de la connexion et des règles Firestore, voir README.md).
export const CONFIG = {
  firebase: {
    apiKey: "AIzaSyDpKNXYUZOPIamEdXXA9Kg418Y1f230utI",
    authDomain: "enm-lovers.firebaseapp.com",
    projectId: "enm-lovers",
    appId: "1:671921754411:web:4b7393805f11b7de4af56e",
  },
  // Un identifiant sans « @ » (ex. « emilien ») est complété par ce domaine fictif pour former l'adresse de connexion Firebase.
  domaine: "enm-lovers.app",
  personnes: [
    { id: "emilien", nom: "Emilien", eligibleDefaut: ["SPR"] },
    { id: "chiara", nom: "Chiara", eligibleDefaut: ["SPR", "JUGE", "JE", "JI", "JAP", "JCP"] },
  ],
};
