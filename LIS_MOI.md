# Évolud Chantier – LIS_MOI (point de reprise)
Fait par Saïd OUFQIR · mis à jour le 01/12/2026 · version **v6.33**

## À l'attention d'un autre compte Claude qui reprend le projet
Évolud Chantier est une appli web (PWA) de suivi de chantier développée par Saïd OUFQIR, conducteur de travaux chez Bouygues Bâtiment Nord-Est.
- Elle est en ligne sur https://evolud-chantier.fr (GitHub Pages du dépôt `jonaidinodias-glitch/EVOLUD`, domaine OVH).
- Le serveur de synchro est un Google Apps Script (Code.gs) relié à un Google Sheet et à un Drive. Les téléphones sont autorisés dans l'onglet « Appareils ».
- La plupart des fichiers de l'appli sont **chiffrés** (`*.js.enc`). Les sources lisibles et les outils de chiffrement sont dans le zip `Evolud_COMPLET` sur le PC de Saïd.
- `diagam.js` (diags amiante et modules ajoutés) et `sw.js` (cache hors ligne) ne sont **pas chiffrés**.
- Règle de travail : on ajoute **par-dessus** l'existant, sans modifier les fonctions d'origine. Chaque module est un bloc `(function(){…})()` indépendant, signé « fait par Saïd ».

## Contenu de ce zip
| Fichier | État |
|---|---|
| `Evolud_v6.33_a_envoyer_GitHub/diagam.js` | **modifié** : nouveau module ajouté à la fin (lignes 1600 et suivantes). Les lignes 1 à 1599 sont identiques à la v6.32. |
| `Evolud_v6.33_a_envoyer_GitHub/sw.js` | **modifié** : cache `evolud-v633` (au lieu de v632) pour forcer la mise à jour. |
| `Evolud_v6.33_a_envoyer_GitHub/v6.js.enc` | inchangé (v6.32). |
| `LIS_MOI.md` | ce fichier |

⚠️ Ce zip ne contient pas toute l'appli : index.html, les autres `.js.enc`, les sources lisibles, Code.gs et les outils de chiffrement manquent. Pour avoir un **Evolud_COMPLET v6.33**, copie `diagam.js`, `sw.js` et ce `LIS_MOI.md` dans ton dossier `Evolud_COMPLET` (à la place des anciens), puis zippe ce dossier.

## Nouveau dans la v6.33 : ☢️ analyse amiante tâche par tâche + diags complémentaires du jour
Module « 🔬 analyse amiante TÂCHE PAR TÂCHE », à la fin de `diagam.js`, API `window.EvoludDiagTaches`.

1. **Dans chaque VTE et dans chaque fiche logement**, la carte « ☢️ Diag amiante » affiche une ligne de synthèse et un bouton « 🔬 Analyse par tâche ».
   - Pour chaque tâche du logement, l'appli liste les zones qu'elle touche. Exemple : « Bloc porte isolant bas cave » → murs de la cave, plafond de la cave, bloc porte de cave.
   - Pour chaque zone, elle vérifie dans les sondages du diag (`r.S`) : ✔ couvert sans amiante · ☣️ amiante (mode opératoire SS4 / SS3) · 🔴 non diagnostiqué (diag complémentaire) · 🟠 à vérifier · ⚪ tâche sans règle.
2. **Automatique après la VTE** : dès qu'une VTE est faite (date ≤ aujourd'hui, 7 derniers jours), l'analyse est enregistrée dans la fiche du logement (`log.dgt` : date de la 1re analyse, résultat), puis refaite si les tâches ou le diag changent. Un message s'affiche s'il faut un diag complémentaire. Seuls les rôles conducteur, chef et direction déclenchent cet enregistrement.
3. **Bouton « 📤 Diags complémentaires du jour »**, sur l'accueil, sur la page ☢️ Diags amiante et dans la carte diag. On choisit une date de VTE, puis :
   - un Excel avec 2 onglets (« Demandes diag compl » pour le client, « Analyse complète ») ;
   - un PDF pour le client (impression, puis « Enregistrer en PDF ») ;
   - le texte du mail à copier.
- Les règles « tâche → zones » sont dans le tableau `REGLES` du module. La première règle qui correspond au nom de la tâche s'applique, donc l'ordre compte. Pour une nouvelle tâche, il suffit d'ajouter une ligne.
- Codes des pièces : ENT, SEJ, DGT, DGT2, CH1-3, ESC1, PAL, COMB (BP) / CUI, SDB, WC (BS) / CAVE, ESC0, GAR / EXT. Ce découpage BP / BS est une hypothèse, à faire valider par Saïd.
- Familles de matériaux : celles de `famille()` dans le moteur (mur, plafond, plafond2, pv, mastic, jointDO, jointMaco, appui, allege, imposte, linteau, seuil, portemaco, vmc, toiture, tresse, plinthe, carrelage, faience, bois, solsouple).

### Testé / pas testé
- ✅ Testé en simulation (Node.js) : analyse par tâche sur un diag fictif, demandes au client, texte du mail, fichier Excel (ouvert et relu), syntaxe de `diagam.js` et `sw.js`, lignes 1 à 1599 de `diagam.js` inchangées.
- ❌ **Pas testé dans l'appli réelle** (je n'ai pas index.html ni les fichiers chiffrés) ni sur de vrais diags PDF. Restent donc à vérifier : affichage des boutons, enregistrement `log.dgt`, impression PDF sur iPhone, noms réels des tâches.
- En cas de problème, remettre le `diagam.js` et le `sw.js` de la v6.32 sur GitHub suffit à revenir en arrière.

## Où on en est
- v6.32 en ligne le 30/11/2026. **v6.33 : à mettre sur GitHub** (diagam.js + sw.js), puis à tester sur une VTE réelle.
- Planning d'Alexandre (« Planning EVOLUD VERSION D », SharePoint) : l'automatisation via Power Automate → Gmail est **bloquée par la règle de sécurité DLP de Bouygues**. Le flux a été supprimé et on ne cherche pas à contourner cette règle. Import **manuel chaque matin** : télécharger le fichier (Teams ou Excel → Fichier → Enregistrer une copie), puis Évolud → Planning → « 📥 Lire seulement le fichier ». Le cadre « Planning automatique » de l'appli ne reçoit plus rien : il peut être retiré.

## Prochaines étapes
1. Saïd teste la v6.33 sur 2 ou 3 VTE réelles et signale les tâches « ⚪ sans règle » et les zones mal classées.
2. Valider avec lui le découpage des pièces BP / BS et les règles (notamment trappes de combles et trappes 30×30, cave, VMC).
3. Retirer de l'écran Planning le cadre « Planning automatique », qui ne sert plus.
