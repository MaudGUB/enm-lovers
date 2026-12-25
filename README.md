# Postes à deux — affectations ENM

Application web statique (GitHub Pages) + Firebase **Spark** (gratuit : Authentication e-mail/mot de passe + Firestore, aucune fonction serveur) pour deux personnes qui doivent obtenir des postes dans **la même cour d'appel**.

## Fonctionnement
1. **Liste des postes** : importer le PDF (ou son texte) reçu le soir de la publication. Contrôle automatique du total de postes annoncé.
2. **Vœux & classement** : chacun classe les postes qu'il accepte (1er = préféré). Un poste non classé est refusé. L'app liste les cours d'appel où le couple peut se retrouver.
3. **Appel en direct** : renseigner les deux rangs de classement et le rang actuellement appelé, cocher les postes pris. L'app recalcule en direct le meilleur couple possible et indique, pour chaque couple, s'il est **garanti** (quoi qu'il arrive aux autres appels, chacun garde au moins un poste de ses vœux dans cette cour d'appel) :
   - si le premier des deux choisit seul au moment de son rang ;
   - ou si le premier se **révoque** et passe avec le second à son rang.

Le calcul de garantie est exact pour deux personnes (condition de Hall) ; il suppose le pire cas : tous les appelés intermédiaires peuvent prendre n'importe quel poste.

Sans configuration Firebase, l'app tourne en **mode local** (données dans le navigateur, non synchronisées) : pratique pour s'entraîner avec « Charger l'exemple 2024 ».

## Mise en route de la synchronisation
Projet Firebase `enm-lovers` (Spark) : base Firestore (Paris), règles publiées, connexion e-mail/mot de passe activée, domaine `maudgub.github.io` autorisé, configuration collée dans `config.js`. **Reste à faire : créer les deux comptes dans Authentication › Utilisateurs.** Détail des étapes d'origine :
1. Console Firebase : créer un projet (forfait **Spark**, Analytics désactivé), région Firestore proche (ex. europe-west9).
2. Authentication › Méthode de connexion : activer **E-mail/Mot de passe** (laisser l'inscription libre désactivée : on crée les comptes à la main).
3. Authentication › Utilisateurs : créer deux comptes `emilien@enm-lovers.app` et `chiara@enm-lovers.app` avec un mot de passe chacun (à communiquer par un canal sûr). À la connexion, on saisit simplement `emilien` ou `chiara`.
4. Authentication › Paramètres › Domaines autorisés : ajouter `<compte>.github.io`.
5. Firestore : créer la base, puis coller le contenu de `firestore.rules` dans l'onglet Règles et publier.
6. Paramètres du projet › Vos applications › Web : copier la configuration et la coller dans `config.js` (`firebase: { ... }`), puis commit/push. Cette configuration est publique par conception ; la sécurité repose sur la connexion et les règles.

## Développement
```
node tests/test.mjs          # parseur + moteur (441 postes attendus sur la liste 2024)
python -m http.server 8000   # puis http://localhost:8000
```
