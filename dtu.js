/* Évolud Chantier – 📘 Réponse DTU · assistant réglementaire de chantier
   Conçu et développé par Saïd OUFQIR – fait par Saïd (v6.86, 11/12/2026)
   Module autonome NON chiffré, ajouté à la page par sw.js (comme guide.js) : ne modifie aucune fonction existante.
   - Bouton « 📘 » dans la barre du haut (sur tous les écrans) + #dtu dans l'adresse
   - Question en texte libre → réponse instantanée, HORS LIGNE (aucun serveur, aucune IA en ligne)
   - Chaque réponse : verdict, valeurs à retenir, pièges, texte de référence (DTU / norme / article), niveau de fiabilité
   - Vérificateurs chiffrés (garde-corps, vides, garde-corps provisoire, conduit de fumée, charge plafond, salle de bain, allège)
   - Jamais de « je ne sais pas » : si aucune fiche précise, le texte qui s'applique + escalade (conducteur, IA)
   - Questions sans fiche enregistrées (export CSV) pour enrichir la base ; règles « chantier / CCTP » ajoutables
   API : window.EvoludDTU.open('question'), .ask('question') → résultat, .fiches
*/
(function () {
  'use strict';
  if (window.EvoludDTU) return;
  var VERSION = 'dtu-1.0 (v6.86)';
  var MAJ_BASE = '11/12/2026';
  var K_HIST = 'evolud_dtu_hist', K_MISS = 'evolud_dtu_sansfiche', K_PERSO = 'evolud_dtu_perso';

  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* =====================================================================
     1. THÈMES
     ===================================================================== */
  var THEMES = {
    GC: ['🛡️', 'Garde-corps définitifs'], HT: ['🪜', 'Travail en hauteur (chantier)'], AM: ['☢️', 'Amiante · plomb'],
    CB: ['🌬️', 'Combles · soufflage'], RP: ['🏠', 'Rampants · combles aménagés'], PQ: ['🧱', 'Plaques de plâtre · trappes'],
    MN: ['🪟', 'Menuiseries'], VM: ['💨', 'VMC · ventilation'], EL: ['⚡', 'Électricité'], GN: ['⚖️', 'Règles générales · droit'],
    AU: ['📚', 'Autres DTU']
  };

  /* =====================================================================
     2. BASE DE CONNAISSANCES
     v : 'oui' | 'non' | 'cond' (sous conditions) | 'info'
     f : 'v' = vérifié sur source officielle ou professionnelle (déc. 2026) · 'a' = règle de l'art, à confirmer sur le texte
     k : mots-clés et façons de poser la question (le moteur cherche dedans)
     c : vérificateur chiffré associé
     ===================================================================== */
  var B = [];
  function F(id, th, t, v, r, val, cond, ref, f, k, c) { B.push({ id: id, th: th, t: t, v: v, r: r, val: val || [], cond: cond || [], ref: ref || [], f: f, k: k || '', c: c || null }); }

  /* ---------- GARDE-CORPS DÉFINITIFS ---------- */
  F('gc-oblig', 'GC', 'Quand un garde-corps est-il obligatoire ?', 'info',
    'Dès que la hauteur de chute dépasse 1 m (balcon, terrasse, palier, fenêtre basse, mezzanine, trémie d\'escalier…). En dessous de 1 m, pas d\'obligation de garde-corps.',
    ['Hauteur de chute > 1 m → élément de protection obligatoire', 'Pas obligatoire au rez-de-chaussée sans hauteur de chute'],
    ['La hauteur de chute se mesure depuis le sol où l\'on se tient jusqu\'au niveau bas (jardin, cour, cave…)', 'Un talus ou une pente forte en contrebas compte aussi : vérifier sur la norme'],
    ['CCH art. L134-12 et R134-59 (ex-R111-15)', 'NF P01-012 (nov. 2024) – éléments de protection contre les chutes', 'AQC – Fiche Qualité Réglementaire A01'], 'v',
    'garde-corps obligatoire quand faut il hauteur de chute 1 m balcon terrasse fenetre palier mezzanine rez de chaussee besoin', 'chu');
  F('gc-hauteur', 'GC', 'Hauteur minimale d\'un garde-corps', 'cond',
    'Minimum 1,00 m mesuré depuis le sol fini (zone où l\'on se tient debout). Seule exception : garde-corps épais (muret, jardinière maçonnée) — 0,80 m si l\'épaisseur dépasse 0,50 m (CCH).',
    ['Épaisseur ≤ 0,50 m : H ≥ 1,00 m (CCH, bâtiment existant)', 'Épaisseur > 0,50 m : H ≥ 0,80 m', 'NF P01-012 version 2024 (neuf) : 1,00 m jusqu\'à 0,25 m d\'épaisseur, puis 0,975 / 0,95 / 0,925 / 0,90 / 0,85 / 0,80 m par tranches de 5 cm jusqu\'à > 0,50 m'],
    ['La hauteur se mesure depuis le sol FINI (après carrelage, parquet, étanchéité)', 'Un appui (radiateur, seuil, jardinière, lisse basse) devant le garde-corps fait monter la hauteur exigée : voir « appui / zone de stationnement précaire »', 'Le CCTP du marché peut être plus exigeant : il prime'],
    ['CCH art. R134-59 (ex-R111-15)', 'NF P01-012 (1988 pour l\'existant / nov. 2024 pour le neuf)', 'service-public.gouv.fr F481'], 'v',
    'hauteur minimale garde-corps combien cm 1 m 90 cm 95 cm 80 cm droit de poser garde-corps a telle hauteur conforme rambarde balcon epaisseur muret', 'gch');
  F('gc-zsp', 'GC', 'Appui devant le garde-corps (radiateur, seuil, jardinière) – zone de stationnement précaire', 'cond',
    'Tout ce sur quoi un enfant peut monter devant le garde-corps (seuil de porte-fenêtre, radiateur, convecteur, jardinière, lisse basse, muret bas…) est une zone de stationnement précaire : la protection doit être plus haute.',
    ['Version 1988 : H ≥ 1,00 m depuis le sol ET ≥ 0,90 m au-dessus de l\'appui précaire (appui < 0,45 m)', 'Version 2024 : appui « parasite » → rehausser le garde-corps de la hauteur de l\'appui (1,00 m + hauteur de l\'appui)', 'Tout seuil de porte-fenêtre est une zone de stationnement précaire'],
    ['Piège fréquent en rénovation : radiateur reposé sous une fenêtre basse = effet d\'échelle', 'Barreaux horizontaux ou lisse basse escaladables = appui'],
    ['NF P01-012 (1988 et 2024)', 'AQC – Fiches Qualité Réglementaire A01 et A02'], 'v',
    'appui precaire zone stationnement precaire zsp radiateur convecteur seuil porte fenetre jardiniere escalade effet echelle lisse basse enfant monter', 'gch');
  F('gc-vides', 'GC', 'Espacement des barreaux et vides d\'un garde-corps', 'cond',
    'Barreaux verticaux : vide de 11 cm maximum. Lisses horizontales : 18 cm maximum seulement en partie haute ; en partie basse (zone escaladable) 11 cm maximum et pas d\'élément qui fait échelle.',
    ['Barreaux verticaux : vide ≤ 0,11 m', 'Vides en partie haute : ≤ 0,18 m (au-dessus de 0,45 m en 1988 ; zone basse portée à 0,60 m dans la version 2024)', 'Gabarit enfant : 11 × 11 × 25 cm ne doit pas passer'],
    ['Vide entre garde-corps et maçonnerie (tableau, mur) : même règle, souvent oublié', 'Vide sous le garde-corps : vérifier la valeur de la version applicable (2024 plus stricte)', 'Lisses horizontales réglables : contrôler après serrage'],
    ['NF P01-012 (1988 et 2024)', 'AQC – Fiche Qualité Réglementaire A02'], 'v',
    'espacement barreaux ecartement vide entre barreaux 11 cm 12 cm 18 cm lisses horizontales remplissage cable inox passage tete enfant gabarit', 'gcv');
  F('gc-fenetre', 'GC', 'Fenêtre basse / allège : faut-il une barre d\'appui ou un garde-corps ?', 'cond',
    'Si l\'allège (bas de la fenêtre) est à moins de 0,90 m du sol intérieur et qu\'il y a un vide derrière (étage), il faut compléter la protection jusqu\'à 1,00 m (barre d\'appui ou garde-corps). À 0,90 m ou plus : pas obligatoire.',
    ['Allège ≥ 0,90 m : pas de protection complémentaire', 'Allège < 0,90 m : protection jusqu\'à 1,00 m du sol', 'Allège épaisse > 0,50 m : 0,80 m suffit (CCH)'],
    ['Changement de menuiserie en rénovation : si la nouvelle fenêtre baisse l\'allège (dormant plus bas, suppression d\'imposte, porte BS), la règle s\'applique', 'Un radiateur sous la fenêtre = appui : voir la fiche « zone de stationnement précaire »'],
    ['CCH art. R134-59', 'NF P01-012', 'service-public.gouv.fr F481', 'CAPEB – Protection des chutes'], 'v',
    'fenetre basse allege barre d appui 90 cm hauteur allege porte fenetre garde-corps fenetre etage menuiserie protection chute', 'all');
  F('gc-escalier', 'GC', 'Escalier : rampe et garde-corps', 'info',
    'Le côté vide d\'un escalier et de sa trémie doit être protégé (rampe / garde-corps) : dimensions et vides selon la NF P01-012. Escaliers en bois et garde-corps associés : NF DTU 36.3.',
    ['Vides entre barreaux de rampe : 11 cm maximum', 'Trémie d\'escalier au-dessus du vide : garde-corps comme un palier'],
    ['Pendant les travaux, escalier sans rampe définitive : garde-corps provisoire + plinthe (R4534-84)'],
    ['NF P01-012', 'NF DTU 36.3 (escaliers bois)', 'Code du travail R4534-84'], 'a',
    'escalier rampe main courante garde-corps escalier tremie escalier marche limon norme escalier');
  F('gc-2024', 'GC', 'Quelle version de la NF P01-012 appliquer (1988 ou 2024) ?', 'info',
    'La version révisée (entrée au catalogue AFNOR le 22/11/2024, applicable depuis juin 2025) vise les bâtiments neufs. En rénovation de l\'existant : CCH + version prévue au marché. En cas de doute, appliquer la plus exigeante et le faire valider.',
    ['Neuf : NF P01-012 nov. 2024', 'Existant : CCH + marché (souvent NF P01-012 de 1988)'],
    ['Remplacement complet d\'un garde-corps : le CCTP fixe la référence – le lire avant de commander'],
    ['AFNOR – NF P01-012 (2024)', 'FFB – « Garde-corps : des exigences clarifiées »'], 'v',
    'nouvelle norme garde-corps 2024 version 1988 neuf existant renovation quelle version applicable');
  F('gc-effort', 'GC', 'Résistance d\'un garde-corps (fixations, essais)', 'info',
    'La résistance se justifie par la norme d\'essais NF P01-013 (efforts selon l\'usage du bâtiment). Sur chantier : fixations prévues par le fabricant, sur support sain, jamais dans un enduit ou un isolant seul.',
    ['Essais : NF P01-013', 'Charges d\'exploitation : NF EN 1991 / NF P06-111-2'],
    ['Fixation en tableau sur maçonnerie creuse : chevilles adaptées (chimiques), à valider', 'Garde-corps vitré : NF DTU 39 P5'],
    ['NF P01-013', 'NF DTU 39 P5 (garde-corps vitrés)'], 'a',
    'resistance garde-corps fixation cheville effort essai solidite garde-corps vitre verre');

  /* ---------- TRAVAIL EN HAUTEUR (CHANTIER) ---------- */
  F('ht-gcprov', 'HT', 'Garde-corps provisoire de chantier', 'cond',
    'Obligatoire pour protéger toute zone de travail au bord du vide (dalle, plancher, toiture, échafaudage) : lisse haute entre 1,00 m et 1,10 m, lisse intermédiaire à mi-hauteur, plinthe de butée de 10 à 15 cm, rigide et bien fixé.',
    ['Lisse haute (main courante) : 1,00 à 1,10 m', 'Lisse intermédiaire : à mi-hauteur', 'Plinthe : 10 à 15 cm', 'Ou tout autre moyen de sécurité équivalente (filet…)'],
    ['Protection collective AVANT protection individuelle (harnais)', 'Toiture-terrasse en étanchéité : NF P93-355 (potelets + filet)', 'Matériel conforme NF EN 13374'],
    ['Code du travail art. R4323-59', 'INRS – équipements temporaires de protection collective', 'NF EN 13374'], 'v',
    'garde-corps provisoire chantier lisse intermediaire plinthe hauteur 1 m 1,10 m protection collective zone de travail rive dalle bord de vide securite', 'gcp');
  F('ht-priorite', 'HT', 'Protection collective ou harnais ?', 'info',
    'La protection collective (garde-corps, échafaudage, PIRL, filet) est la règle. Le harnais n\'est admis que si une protection collective est techniquement impossible, avec point d\'ancrage vérifié et personne formée, jamais seul sur le chantier.',
    ['Ordre : supprimer le risque → protection collective → protection individuelle'],
    ['Harnais : formation, vérification périodique, plan de sauvetage'],
    ['Code du travail art. R4323-58 à R4323-61', 'INRS – réglementation du travail en hauteur'], 'v',
    'harnais antichute ligne de vie protection collective individuelle travail en hauteur epi ancrage');
  F('ht-echelle', 'HT', 'Peut-on travailler sur une échelle ou un escabeau ?', 'non',
    'Non en règle générale : échelle, escabeau et marchepied sont des moyens d\'ACCÈS, pas des postes de travail. Exception seulement si une protection collective est techniquement impossible, ou si le risque est faible ET le travail court et non répétitif.',
    ['Pose de trappes, rampants, plafonds en série = travail répétitif → PIRL / plateforme / échafaudage roulant', 'Échafaudage sur taquets d\'échelle : interdit'],
    ['L\'évaluation du risque doit être écrite (document unique / mode opératoire)'],
    ['Code du travail art. R4323-63', 'INRS – équipements d\'accès en hauteur', 'OPPBTP – « L\'échelle est un moyen d\'accès »'], 'v',
    'echelle escabeau marchepied travailler sur echelle poste de travail interdit autorise pirl plateforme individuelle roulante court duree trappe plafond');
  F('ht-echaf', 'HT', 'Échafaudage : montage, garde-corps, vérifications', 'cond',
    'Montage et démontage par des personnes formées, garde-corps complets sur les côtés extérieurs (1,00–1,10 m + lisse intermédiaire + plinthe), vérification avant mise en service puis vérifications périodiques, consignées.',
    ['Garde-corps : comme R4323-59', 'Vérifications : avant utilisation, journalière (examen d\'état) et trimestrielle – arrêté du 21/12/2004'],
    ['Échafaudage roulant : roues bloquées, personne dessus interdite pendant le déplacement'],
    ['Code du travail art. R4323-69 à R4323-80 (dont R4323-77)', 'Arrêté du 21 décembre 2004 (vérification des échafaudages)'], 'a',
    'echafaudage echaf montage demontage verification journaliere trimestrielle roulant tour garde-corps echafaudage formation');
  F('ht-tremie', 'HT', 'Trémie, ouverture dans un plancher, escalier sans rampe', 'non',
    'Aucune trémie ni ouverture ne reste sans protection : garde-corps avec plinthe, ou plancher provisoire jointif solidement fixé. Un escalier sans rampe définitive est bordé côté vide d\'un garde-corps et d\'une plinthe.',
    ['Escalier sans rampe : garde-corps + plinthe côté vide', 'Trémie : garde-corps + plinthe, ou platelage jointif fixé (pas posé)'],
    ['Couvrir une trémie avec une plaque non fixée = cause classique d\'accident'],
    ['Code du travail art. R4534-84 (escaliers)', 'Code du travail, dispositions BTP R4534-1 et suivants', 'DREETS – mémo juridique chute de hauteur'], 'v',
    'tremie ouverture plancher trou plancher escalier sans rampe tremie escalier platelage couvrir protection');
  F('ht-pirl', 'HT', 'PIRL / plateforme : le bon équipement pour les trappes et plafonds', 'info',
    'Pour les trappes de visite, rampants, plafonds en intérieur : PIRL (plateforme individuelle roulante légère) ou PIR, avec garde-corps intégré. C\'est un poste de travail, contrairement à l\'escabeau.',
    ['Freins bloqués avant de monter', 'Ne pas monter sur les garde-corps de la plateforme'],
    ['Escalier, sol en pente ou encombré : choisir un modèle adapté (pieds réglables)'],
    ['Code du travail art. R4323-63 (par opposition)', 'NF P93-352 (PIRL)'], 'a',
    'pirl pir plateforme individuelle roulante legere escabeau plateforme trappe interieur plafond rampant');
  F('ht-toiture', 'HT', 'Intervention en toiture / en comble au-dessus du vide', 'cond',
    'En toiture : protection collective en rive (garde-corps de rive, échafaudage, filet) avant toute intervention ; harnais seulement si impossible. En comble : circuler uniquement sur un chemin de circulation (planches posées sur la charpente), jamais sur le plafond en plâtre.',
    ['Comble : chemin de circulation sur solives / entraits', 'Ne jamais poser le pied entre les solives'],
    ['Plafond en plâtre ou BA13 ne porte pas une personne', 'Prévoir l\'éclairage du comble'],
    ['Code du travail art. R4323-58 et suivants', 'NF DTU 45.11 (chemin de circulation)', 'INRS'], 'a',
    'toiture toit comble circuler marcher planche chemin de circulation passer a travers plafond rive couvreur');
  F('ht-retrait', 'GN', 'Droit de retrait : danger grave et imminent', 'oui',
    'Oui : tout salarié peut se retirer d\'une situation dont il a un motif raisonnable de penser qu\'elle présente un danger grave et imminent pour sa vie ou sa santé, après avoir alerté son responsable.',
    ['Alerter immédiatement le chef / conducteur', 'Aucune sanction ni retenue de salaire si le retrait est justifié'],
    ['Ne pas créer un nouveau danger pour les autres en se retirant'],
    ['Code du travail art. L4131-1 et L4131-3'], 'a',
    'droit de retrait danger grave imminent refuser travailler securite peur accident');

  /* ---------- AMIANTE · PLOMB ---------- */
  F('am-rat', 'AM', 'Repérage amiante avant travaux (RAT) : est-il obligatoire ?', 'oui',
    'Oui : avant tous travaux sur un bâtiment construit avant le 1er janvier 1997, le donneur d\'ordre doit fournir un repérage amiante avant travaux couvrant TOUT le périmètre des travaux. Pas de repérage sur la zone = on n\'intervient pas.',
    ['Périmètre : chaque mur, plafond, sol, conduit touché par la tâche', 'Norme du repérage : NF X 46-020'],
    ['Zone non sondée (mur, plafond, cave…) → demander un diag complémentaire AVANT de toucher', 'Dans Évolud : bouton « 🔬 Analyse par tâche » dans la VTE'],
    ['Code du travail art. L4412-2 et R4412-97 et suivants', 'Arrêté du 16 juillet 2019', 'INRS – Repérage amiante avant travaux'], 'v',
    'amiante reperage avant travaux rat raat diag amiante obligatoire avant 1997 diagnostic percer mur zone non diagnostiquee diag complementaire');
  F('am-ss3ss4', 'AM', 'Sous-section 3 ou sous-section 4 ?', 'info',
    'SS3 = retrait, encapsulage ou démolition de matériaux amiantés : entreprise CERTIFIÉE obligatoire. SS4 = intervention sur un matériau amianté sans le retirer (percer, carotter, déposer une fenêtre…) : personnel formé SS4 + mode opératoire. C\'est au donneur d\'ordre de positionner les travaux.',
    ['SS3 : entreprise certifiée (R4412-129)', 'SS4 : formation SS4 + mode opératoire + mesures d\'empoussièrement', 'Dépose de fenêtres à joints amiantés : SS4 si traitées ensuite en installation fixe, sinon SS3'],
    ['Percer une trappe dans un enduit ou une colle amiantés = SS4 au minimum', 'Valeur limite d\'exposition à respecter dans les deux cas'],
    ['Code du travail art. R4412-94 et suivants, R4412-129', 'DGT – logigrammes SS3 / SS4', 'FFB – « Amiante : quels travaux relèvent des sous-sections 3 et 4 ? »'], 'v',
    'sous section 3 sous section 4 ss3 ss4 difference amiante retrait encapsulage intervention certification formation joint fenetre amiante mode operatoire');
  F('am-decouverte', 'AM', 'Matériau suspect découvert en cours de travaux', 'non',
    'On ne continue pas : arrêt de la tâche, on ne touche plus, on balise la zone, on prévient immédiatement le chef / conducteur, qui fait faire un repérage complémentaire avant toute reprise.',
    ['Matériaux suspects : dalles de sol, colles noires, enduits, plaques fibres-ciment, joints, calorifuges, conduits'],
    ['Ne pas balayer à sec, ne pas aspirer avec un aspirateur classique'],
    ['Code du travail art. R4412-97 et suivants', 'OPPBTP – prévention du risque amiante'], 'a',
    'materiau suspect decouverte amiante en cours de travaux colle noire dalle fibre ciment plaque inconnu que faire arreter');
  F('am-vlep', 'AM', 'Valeur limite d\'exposition à l\'amiante', 'info',
    'Valeur limite d\'exposition professionnelle : 10 fibres par litre en moyenne sur 8 heures. Elle s\'applique en SS3 comme en SS4 ; le niveau d\'empoussièrement de chaque processus doit être évalué.',
    ['VLEP : 10 f/L sur 8 h'], ['Protection respiratoire adaptée au niveau d\'empoussièrement'],
    ['Code du travail art. R4412-100', 'FFB – Amiante bâtiment'], 'a',
    'vlep valeur limite exposition amiante fibres par litre empoussierement masque protection respiratoire');
  F('am-plomb', 'AM', 'Plomb dans les peintures', 'cond',
    'Logements construits avant 1949 : risque de peintures au plomb (voir CREP). Ponçage, décapage thermique ou grattage de ces peintures : protections, pas de ponçage à sec, nettoyage humide, déchets séparés.',
    ['Repère : CREP (constat de risque d\'exposition au plomb)'],
    ['Décapage thermique de peinture au plomb = dégagement de vapeurs toxiques'],
    ['Code de la santé publique (CREP)', 'Code du travail – agents chimiques CMR'], 'a',
    'plomb peinture crep avant 1949 poncer decaper saturnisme');

  /* ---------- COMBLES PERDUS · SOUFFLAGE (NF DTU 45.11) ---------- */
  F('cb-dtu', 'CB', 'Isolation des combles perdus par soufflage : quel DTU ?', 'info',
    'NF DTU 45.11 (révisé en novembre 2025) : soufflage d\'isolant en vrac (laines minérales ou ouate de cellulose) dans les combles perdus, non aménagés ou non aménageables. Panneaux et rouleaux : NF DTU 45.10.',
    ['Soufflage : NF DTU 45.11 (nov. 2025)', 'Rouleaux / panneaux : NF DTU 45.10 (juil. 2020)'],
    ['Avant soufflage : état des lieux (couverture étanche, pas d\'infiltration, électricité, conduits)'],
    ['NF DTU 45.11 (nov. 2025)', 'NF DTU 45.10', 'FFB – calepin isolation par soufflage'], 'v',
    'soufflage combles perdus ouate cellulose laine soufflee vrac isolation combles quel dtu isoweck');
  F('cb-conduit', 'CB', 'Distance entre l\'isolant et un conduit de fumée', 'non',
    'On ne colle jamais l\'isolant au conduit : 10 cm autour d\'un conduit maçonné, 8 cm autour d\'un conduit métallique isolé (ou la valeur de son Avis Technique), 3 fois le diamètre avec 37,5 cm minimum autour d\'un conduit de raccordement. Arrêtoir / coffrage incombustible obligatoire.',
    ['Conduit maçonné : 10 cm', 'Conduit métallique : 8 cm (ou Avis Technique / Cahier CSTB 3816)', 'Conduit de raccordement : 3 × diamètre, mini 37,5 cm', 'Arrêtoir classé au moins A2-s2,d0 (ou M0), dépassant le niveau de l\'isolant'],
    ['Risque incendie majeur : alerte C2P 2025 sur le soufflage en combles', 'Les points chauds (cheminée, poêle, chaudière) se repèrent pendant la VTE'],
    ['NF DTU 24.1 (fumisterie)', 'NF DTU 45.11 §6.1.2', 'CAPEB – Alerte C2P soufflage (juil. 2025)'], 'v',
    'conduit de fumee cheminee poele chaudiere insert distance isolant ecart feu 10 cm 8 cm arretoir coffrage incombustible soufflage autour conduit', 'cdf');
  F('cb-spot', 'CB', 'Spots encastrés, boîtiers, transformateurs sous l\'isolant', 'non',
    'Pas d\'isolant directement sur un spot encastré ou un transformateur : capot de protection conforme au NF DTU 45.11 (incombustible, étanche à la poussière). Les boîtiers de dérivation sont repérés pour rester accessibles.',
    ['Capot de protection : A2-s2,d0 minimum, étanche à la poussière', 'Repère sur chaque boîtier électrique'],
    ['Câbles et boîtiers : jamais noyés sans repérage'],
    ['NF DTU 45.11 (annexe B partie P1-2)', 'CAPEB – Alerte C2P soufflage'], 'v',
    'spot encastre luminaire transformateur capot protection boitier electrique sous isolant soufflage cable');
  F('cb-reperes', 'CB', 'Repères d\'épaisseur et contrôle du soufflage', 'cond',
    'Avant de souffler : poser des repères (piges) de la hauteur à atteindre, environ 4 pour 100 m², visibles depuis l\'accès. Après : mesurer l\'épaisseur, contrôler le pouvoir couvrant (kg/m²) et remplir la fiche de chantier.',
    ['≈ 4 repères pour 100 m²', 'Épaisseur à souffler = épaisseur après tassement + tassement annoncé par le fabricant'],
    ['Ouate de cellulose : tenir compte du tassement', 'Fiche de fin de chantier à laisser près de la trappe'],
    ['NF DTU 45.11', 'PRO\'RÉNO – mémo chantier combles perdus par soufflage'], 'v',
    'reperes epaisseur pige hauteur soufflage controle epaisseur fiche chantier pouvoir couvrant tassement mesure');
  F('cb-charge', 'CB', 'Poids de l\'isolant sur un plafond en plaques de plâtre', 'cond',
    'Le plafond doit porter l\'isolant. Pour une BA13 simple : isolant ≤ 6 kg/m² avec fourrures à 0,60 m, ≤ 10 kg/m² à 0,50 m, ≤ 15 kg/m² à 0,40 m. Au-delà : calcul ou essai.',
    ['Charge isolant (kg/m²) = épaisseur (m) × masse volumique (kg/m³)', 'BA13 : 0,60 m → 6 kg/m² · 0,50 m → 10 kg/m² · 0,40 m → 15 kg/m²'],
    ['Ouate de cellulose épaisse : souvent > 6 kg/m² → vérifier l\'entraxe AVANT de souffler', 'Plafond ancien (lattis, plâtre sur canisse) : état à vérifier en VTE'],
    ['NF DTU 25.41 (révisé 2022) – tableaux plafonds', 'NF DTU 45.11'], 'v',
    'poids isolant plafond charge kg m2 fourrure entraxe ba13 placo supporte ouate trop lourd affaissement plafond soufflage', 'plc');
  F('cb-ventil', 'CB', 'Ventilation du comble et déflecteurs', 'cond',
    'Le soufflage ne doit pas boucher la ventilation du comble (entrées d\'air en égout). Mettre des déflecteurs en bas de pente quand l\'isolant risque d\'obstruer la lame de ventilation, et des arrêtoirs autour de la trappe d\'accès.',
    ['Déflecteurs en égout si nécessaire', 'Arrêtoir autour de la trappe d\'accès au comble'],
    ['Comble mal ventilé = condensation sous couverture'],
    ['NF DTU 45.11', 'DTU couverture de la série 40'], 'a',
    'ventilation comble deflecteur egout lame d air arretoir trappe acces comble condensation');
  F('cb-vmc', 'CB', 'Caisson VMC et gaines dans un comble isolé', 'cond',
    'Le caisson VMC est fixé (suspendu) à la charpente, hors de la couche d\'isolant et accessible. Les gaines restent tendues, non écrasées et calorifugées dans le comble non chauffé.',
    ['Caisson : fixé sur un élément de charpente, accessible pour l\'entretien', 'Gaines : calorifugées en volume non chauffé'],
    ['Coordination GDS / ISOWECK : VMC posée avant le soufflage'],
    ['NF DTU 68.3', 'NF DTU 45.11'], 'a',
    'caisson vmc comble gaine ecrasee calorifuge soufflage apres vmc gds isoweck ordre');

  /* ---------- RAMPANTS · COMBLES AMÉNAGÉS (NF DTU 45.10) ---------- */
  F('rp-isolant', 'RP', 'Quel isolant en rampants (combles aménagés) ?', 'cond',
    'En rampants : laine minérale semi-rigide ou rigide (pas de rouleau mou seul), λ ≤ 0,036 W/(m·K) entre chevrons ou fermettes, en contact continu, sans vide.',
    ['Isolant semi-rigide ou rigide obligatoire en rampants', 'λ ≤ 0,036 W/(m·K)', '3 couches au total : ≤ 15 kg/m²'],
    ['Avant de poser : écran de sous-toiture en bon état, pas d\'infiltration'],
    ['NF DTU 45.10 (juillet 2020)', 'PRO\'RÉNO – calepin rampants'], 'v',
    'rampant combles amenages isolant semi rigide rouleau lambda 0,036 chevrons fermettes laine minerale isolation sous rampant');
  F('rp-parevapeur', 'RP', 'Pare-vapeur en rampants : obligatoire ?', 'cond',
    'Obligatoire (pare-vapeur Sd > 18 m ou membrane sous DTA) notamment avec un écran de sous-toiture HPV, en toiture neuve ou refaite entièrement, en maison ossature bois, en zone très froide. Il doit être continu, jonctions et périphérie scotchées.',
    ['Sd > 18 m (Sd > 57 m en zone très froide)', 'Le kraft de la laine n\'est PAS un pare-vapeur'],
    ['Percements (spots, boîtiers) : manchons / adhésifs dédiés', 'En rénovation sans écran HPV : sinon justifier une ventilation suffisante sous écran'],
    ['NF DTU 45.10', 'ISOVER – antisèches DTU 45.10'], 'v',
    'pare vapeur frein vapeur membrane rampant obligatoire kraft sd scotch continuite etancheite a l air');
  F('rp-lame', 'RP', 'Lame d\'air sous l\'écran de sous-toiture', 'cond',
    'Écran HPV + pare-vapeur continu côté intérieur : l\'isolant peut être en contact avec l\'écran (pas de lame d\'air). Écran non HPV ou pas d\'écran : laisser une lame d\'air ventilée d\'au moins 2 cm sous l\'écran (ou sous la couverture).',
    ['HPV + pare-vapeur : contact direct admis', 'Sinon : lame d\'air ventilée ≥ 2 cm'],
    ['Identifier l\'écran existant pendant la VTE (marquage, Avis Technique)'],
    ['NF DTU 45.10', 'DTU de couverture série 40', 'FFB – ventilation des couvertures en petits éléments'], 'v',
    'lame d air ecran sous toiture hpv pare pluie contact isolant ventilation 2 cm rampant sous toiture');

  /* ---------- PLAQUES DE PLÂTRE · TRAPPES (NF DTU 25.41) ---------- */
  F('pq-plafond', 'PQ', 'Plafond BA13 : entraxe des fourrures et suspentes', 'cond',
    'BA13 simple sous isolant léger (≤ 6 kg/m²) : fourrures à 0,60 m maximum, suspentes tous les 1,20 m maximum. Plus d\'isolant ou plaque plus lourde : resserrer (0,50 ou 0,40 m) selon les tableaux du DTU.',
    ['BA13 : 0,60 m (6 kg/m²) · 0,50 m (10 kg/m²) · 0,40 m (15 kg/m²)', 'Suspentes : ≤ 1,20 m', 'Décaler les éclisses d\'une ligne à l\'autre'],
    ['Distance fourrure de rive / mur < entraxe des fourrures'],
    ['NF DTU 25.41 (fév. 2022)', 'Guide CAPEB/FFB/SNIP NF DTU 25.41'], 'v',
    'plafond placo ba13 fourrure entraxe 60 cm 0,60 suspente 1,20 m faux plafond plaque de platre ossature', 'plc');
  F('pq-vis', 'PQ', 'Vissage des plaques de plâtre', 'cond',
    'Vis à au moins 10 mm des bords ; longueur = épaisseur des plaques traversées + au moins 10 mm (≈ 25 mm pour une BA13, 35 mm pour deux).',
    ['Vis à ≥ 10 mm des bords', 'Longueur ≥ épaisseur plaques + 10 mm'],
    ['Tête de vis légèrement noyée sans déchirer le carton'],
    ['NF DTU 25.41'], 'a',
    'vis placo longueur vis ba13 vissage distance bord 25 mm 35 mm');
  F('pq-humide', 'PQ', 'Plaques de plâtre en salle de bain / pièce humide', 'cond',
    'En pièce humide (salle de bain, douche) : plaques hydrofugées (H1) et protection à l\'eau sous carrelage dans les zones exposées (système de protection à l\'eau sous carrelage). Le classement du local (EA, EB, EB+…) fixe la solution.',
    ['Plaque H1 en local humide', 'Pied de cloison protégé'],
    ['Douche à l\'italienne : SPEC / SEL sous Avis Technique'],
    ['NF DTU 25.41', 'NF DTU 52.2 (carrelage collé)'], 'a',
    'placo hydrofuge salle de bain douche h1 vert piece humide eb+ protection eau sous carrelage spec');
  F('pq-trappe', 'PQ', 'Ouvrir une trappe de visite (30×30) dans un doublage ou un plafond', 'cond',
    'Autorisé si : 1) la zone est couverte par le repérage amiante (sinon diag complémentaire avant), 2) l\'ossature est renforcée autour de l\'ouverture (chevêtre) sans couper de fourrure porteuse sans reprise, 3) la trappe est adaptée à la paroi (même résistance au feu / acoustique si la paroi en a une), 4) aucun réseau derrière (détecteur).',
    ['Avant : vérifier amiante (bouton « 🔬 Analyse par tâche » d\'Évolud)', 'Chevêtre autour de l\'ouverture', 'Paroi coupe-feu : trappe avec PV feu équivalent'],
    ['Doublage collé (plâtre + isolant) : couper proprement, reboucher l\'isolant', 'Percer sur un mur non diagnostiqué = interdit'],
    ['NF DTU 25.41', 'Code du travail R4412-97 (repérage amiante)', 'Notice du fabricant de la trappe'], 'a',
    'trappe de visite 30x30 trappe placo ouvrir doublage plafond trappe isolation verification isolant mur facade bp bs decoupe chevetre');
  F('pq-cloison', 'PQ', 'Hauteur maximale d\'une cloison en plaques de plâtre', 'cond',
    'Cloison courante 72/48 (BA13 sur montants de 48 mm) : environ 2,50 m avec montants simples à 0,60 m. Au-delà : resserrer l\'entraxe, doubler les montants ou prendre un montant plus large, selon les tableaux du DTU ou du fabricant.',
    ['72/48 montants simples à 0,60 m : ≈ 2,50 m'], ['Toujours lire le tableau du système du fabricant'],
    ['NF DTU 25.41', 'Documentation du fabricant (système sous PV)'], 'a',
    'cloison placo hauteur maximum 72 48 montant entraxe 60 cm cloison haute');
  F('pq-erp', 'PQ', 'Doublage sur ossature en ERP', 'info',
    'En établissement recevant du public, le NF DTU 25.41 impose pour les doublages sur ossature un parement d\'au moins deux plaques.',
    ['ERP : parement 2 plaques minimum'], [], ['NF DTU 25.41'], 'v', 'erp etablissement recevant du public doublage deux plaques parement');

  /* ---------- MENUISERIES (NF DTU 36.5) ---------- */
  F('mn-dtu', 'MN', 'Pose de fenêtres en rénovation', 'cond',
    'NF DTU 36.5 : pose sur dormant existant seulement s\'il est sain, stable et d\'équerre ; fixations dans la maçonnerie ou le dormant selon le tableau du DTU et la notice ; calfeutrement continu (mousse imprégnée, mastic sur fond de joint) ; appui et rejingot respectés.',
    ['Rénovation sur dormant : dormant sain contrôlé avant commande', 'Calfeutrement continu sur toute la périphérie', 'Nombre et position des fixations : tableau du DTU 36.5 + notice'],
    ['Joints amiantés dans l\'ancien mastic : voir fiche SS3/SS4', 'Allège abaissée : vérifier la fiche « fenêtre basse »'],
    ['NF DTU 36.5', 'Notice de pose du fabricant'], 'a',
    'pose fenetre menuiserie renovation dormant existant calfeutrement mousse mastic fixation tapee porte bs pvc dtu 36.5 grosfilex');
  F('mn-entreeair', 'MN', 'Entrées d\'air sur les nouvelles fenêtres', 'cond',
    'Avec une VMC : entrées d\'air uniquement dans les pièces principales (séjour, chambres), au moins une par pièce. Jamais d\'entrée d\'air dans la cuisine, la salle de bain ou les WC.',
    ['Pièces principales : au moins une entrée d\'air chacune', 'Pièces de service : aucune entrée d\'air (bouche d\'extraction à la place)'],
    ['Changer les fenêtres sans entrées d\'air dans un logement ventilé = défaut', 'Module adapté au type de VMC (autoréglable / hygro)'],
    ['NF DTU 68.3', 'Arrêté du 24 mars 1982 (aération des logements)', 'AQC – fiches D01 et D02'], 'v',
    'entree d air fenetre mortaise grille aeration chambre sejour cuisine salle de bain vmc nouvelle fenetre');

  /* ---------- VMC (NF DTU 68.3) ---------- */
  F('vm-principe', 'VM', 'VMC : où mettre les bouches et les entrées d\'air ?', 'info',
    'Bouches d\'extraction dans TOUTES les pièces de service (cuisine, salle de bain, salle d\'eau, WC) ; entrées d\'air dans les pièces principales ; l\'air doit passer en permanence (détalonnage des portes ou grilles de transit).',
    ['Extraction : cuisine, SdB, WC', 'Entrées d\'air : séjour, chambres', 'Transit : détalonnage ou grille'],
    ['Ne pas inverser les bouches entre pièces ou entre types de logement (débits différents)'],
    ['NF DTU 68.3 (2013, P1-1-1 à P1-1-4)', 'Arrêté du 24 mars 1982'], 'v',
    'vmc bouche extraction ou mettre piece de service cuisine salle de bain wc simple flux hygro principe ventilation balayage');
  F('vm-detalon', 'VM', 'Détalonnage des portes', 'cond',
    'Chaque porte intérieure laisse passer l\'air : détalonnage (jour sous la porte) ou grille de transit. Usage courant : environ 1 cm sous les portes des pièces principales, salle de bain et WC, environ 2 cm sous la porte de cuisine.',
    ['≈ 1 cm : pièces principales, SdB, WC', '≈ 2 cm : cuisine'],
    ['Pose d\'un revêtement de sol plus épais (parquet, carrelage) = refaire le détalonnage', 'Valeurs exactes : sections de passage du NF DTU 68.3 §5.2'],
    ['NF DTU 68.3 P1-1-1 §5.2 (passages de transit)'], 'a',
    'detalonnage detalonner porte passage transit grille 1 cm 2 cm jour sous porte cuisine vmc');
  F('vm-bouche', 'VM', 'Implantation d\'une bouche d\'extraction', 'cond',
    'Axe de la bouche à au moins 20 cm des parois (angle mur/plafond), bouche en partie haute (≥ 1,80 m environ), pas derrière un meuble ou un faux plafond fermé.',
    ['Distances d1 et d2 : ≥ 20 cm de l\'axe de la bouche', 'Hauteur ≥ 1,80 m'],
    ['Bouche adaptée à la pièce et au type de logement (ex. cuisine T3 ≠ T5)'],
    ['NF DTU 68.3 P1-1-1', 'AQC – Fiche Qualité Réglementaire D01'], 'v',
    'implantation bouche vmc distance mur plafond 20 cm hauteur 1,80 position bouche extraction');
  F('vm-debit', 'VM', 'Débits à extraire (exemple d\'un T3)', 'info',
    'Les débits dépendent du nombre de pièces principales. Exemple pour 3 pièces principales : cuisine 105 m³/h (pointe), salle de bain 30 m³/h, WC 15 m³/h.',
    ['T3 (3 pièces principales) : cuisine 105 · SdB 30 · WC 15 m³/h'],
    ['Hygroréglable : débits de l\'Avis Technique du système', 'Contrôle de débit à la réception (autocontrôle)'],
    ['Arrêté du 24 mars 1982', 'NF DTU 68.3'], 'v',
    'debit vmc m3 h cuisine salle de bain wc t3 combien extraire mesure debit');

  /* ---------- ÉLECTRICITÉ (NF C 15-100) ---------- */
  F('el-sdb', 'EL', 'Prise ou interrupteur dans une salle de bain : où est-ce autorisé ?', 'cond',
    'Interdit dans les volumes 0, 1 et 2 (sauf prise rasoir à transformateur de séparation en volume 2). Volume 2 = 60 cm autour de la baignoire ou du receveur, jusqu\'à 2,25 m de haut. Au-delà (hors volume) : prise autorisée, protégée par un différentiel 30 mA.',
    ['Volume 0 : intérieur baignoire / receveur', 'Volume 1 : au-dessus, jusqu\'à 2,25 m', 'Volume 2 : 60 cm autour du volume 1, jusqu\'à 2,25 m', 'Hors volume : prise OK (30 mA)'],
    ['Le lavabo seul ne crée pas de volume', 'Volume 2 : appareils classe II, IPX4 minimum'],
    ['NF C 15-100 (édition août 2024), partie salle d\'eau'], 'v',
    'salle de bain prise interrupteur volume 0 1 2 60 cm 2,25 m douche baignoire receveur electricite seche serviette', 'sdb');
  F('el-prise', 'EL', 'Hauteur des prises de courant', 'info',
    'Prise de courant 16 A : axe à au moins 5 cm du sol fini.',
    ['Prise 16 A : ≥ 5 cm du sol fini'], ['Plinthes ou nouveau revêtement de sol : recontrôler la hauteur'],
    ['NF C 15-100'], 'a', 'hauteur prise de courant sol 5 cm prise electrique hauteur');
  F('el-habil', 'EL', 'Travailler près d\'une installation électrique', 'non',
    'Sans habilitation électrique adaptée, on ne touche pas à une installation sous tension. Avant de percer, ouvrir une trappe ou souffler : repérer les câbles et faire couper (consigner) le circuit concerné.',
    ['Habilitation : NF C 18-510', 'Consignation avant intervention'],
    ['Câble coupé en ouvrant une trappe : ne pas réparer soi-même'],
    ['NF C 18-510', 'Code du travail art. R4544-9'], 'a',
    'habilitation electrique cable sous tension consignation couper courant percer trappe electricien');

  /* ---------- RÈGLES GÉNÉRALES ---------- */
  F('gn-hierarchie', 'GN', 'Qui prime : la loi, le marché (CCTP) ou le DTU ?', 'info',
    'Ordre : 1) la loi et les règlements (Code du travail, CCH) — toujours ; 2) les pièces du marché (CCTP) ; 3) les NF DTU, contractuels dès que le marché les vise et références des règles de l\'art pour les assureurs ; 4) Avis Techniques et notices pour les procédés non traditionnels.',
    ['Le CCTP peut être plus exigeant qu\'un DTU, jamais moins exigeant que la loi'],
    ['Procédé non couvert par un DTU ni un Avis Technique = technique non courante → accord de l\'assureur'],
    ['Code de la construction et de l\'habitation', 'NF DTU (normes homologuées AFNOR)'], 'a',
    'qui prime dtu cctp loi marche contractuel regle de l art assurance decennale avis technique hierarchie norme obligatoire');
  F('gn-doute', 'GN', 'Doute sur une règle : à qui demander ?', 'info',
    'Ne jamais deviner sur la sécurité ou l\'amiante : arrêter la tâche concernée et demander au chef de chantier, puis au conducteur de travaux. Il tranche avec le CCTP, le bureau de contrôle, la maîtrise d\'œuvre ou le coordonnateur SPS.',
    ['Chef de chantier → conducteur de travaux → bureau de contrôle / MOE / CSPS'], [],
    ['PGC / PPSPS du chantier'], 'a', 'doute qui demander pas sur question escalade conducteur bureau de controle coordonnateur sps');
  F('gn-pmr', 'GN', 'Accessibilité (PMR) en logement', 'info',
    'Logements neufs : arrêté du 24 décembre 2015 (bâtiments d\'habitation collectifs et maisons individuelles neufs). En rénovation de logements existants occupés, les obligations dépendent de l\'ampleur des travaux et du marché : voir le CCTP et le conducteur.',
    [], ['Ne jamais réduire une accessibilité existante (largeur de passage, seuil) sans accord'],
    ['CCH – accessibilité des bâtiments d\'habitation', 'Arrêté du 24 décembre 2015 (neuf)'], 'a',
    'accessibilite pmr handicap fauteuil roulant largeur porte seuil ressaut');
  F('gn-reserve', 'GN', 'Travail non conforme au DTU : conséquences', 'info',
    'Non-conformité = réserve à la réception, reprise aux frais de l\'entreprise, et risque de refus de garantie par l\'assureur si le sinistre vient de la non-conformité.',
    [], ['Mieux vaut signaler un support non conforme AVANT (réserve sur support) que reprendre après'],
    ['Code civil art. 1792 (garantie décennale)', 'NF DTU P2 (clauses administratives)'], 'a',
    'non conforme dtu reserve reception assurance decennale reprise sinistre garantie');

  /* ---------- AUTRES DTU (fiches index) ---------- */
  F('au-carrelage', 'AU', 'Carrelage', 'info', 'Carrelage collé au sol et au mur : NF DTU 52.2. Carrelage scellé : NF DTU 52.1.', [], ['Support : planéité, propreté, humidité contrôlées avant pose'], ['NF DTU 52.2', 'NF DTU 52.1'], 'v', 'carrelage faience colle joint scelle chape carreleur');
  F('au-peinture', 'AU', 'Peinture', 'info', 'Travaux de peinture des bâtiments : NF DTU 59.1. Revêtements muraux (toile, papier) : NF DTU 59.4.', [], ['Support sec, sain, dépoussiéré ; humidité du support à vérifier'], ['NF DTU 59.1', 'NF DTU 59.4'], 'a', 'peinture peindre support humide sous couche impression papier peint toile de verre facade exterieure ravalement');
  F('au-chape', 'AU', 'Chapes et dalles', 'info', 'Chapes et dalles à base de liants hydrauliques : NF DTU 26.2. Dallages : NF DTU 13.3.', [], [], ['NF DTU 26.2', 'NF DTU 13.3'], 'a', 'chape dalle ragreage dallage beton sol');
  F('au-plomberie', 'AU', 'Plomberie sanitaire', 'info', 'Plomberie sanitaire (évacuations, alimentation, pose d\'appareils) : NF DTU 60.1 ; dimensionnement des canalisations : NF DTU 60.11.', [], ['Près de la baignoire / douche : respecter aussi les volumes électriques (NF C 15-100)'], ['NF DTU 60.1', 'NF DTU 60.11'], 'a', 'plomberie canalisation evacuation pente eau chaude sanitaire wc lavabo pose baignoire receveur douche evier appareil sanitaire');
  F('au-gaz', 'AU', 'Installations de gaz', 'info', 'Installations de gaz dans les bâtiments d\'habitation : NF DTU 61.1. Intervention réservée à un professionnel qualifié.', [], ['Logement au gaz + VMC : VMC gaz (VMC-Gaz) spécifique'], ['NF DTU 61.1', 'Arrêté du 23 février 2018'], 'a', 'gaz chaudiere conduite gaz robinet vmc gaz');
  F('au-fumisterie', 'AU', 'Conduits de fumée', 'info', 'Travaux de fumisterie (conduits, écarts au feu) : NF DTU 24.1.', ['Écarts : 10 cm maçonné, 8 cm métallique isolé (selon Avis Technique)'], [], ['NF DTU 24.1'], 'v', 'fumisterie conduit fumee tubage ramonage ecart au feu');
  F('au-couverture', 'AU', 'Couverture (tuiles, ardoises)', 'info', 'Tuiles terre cuite : NF DTU 40.21 ; ardoises : NF DTU 40.11. Sous ardoises : lame d\'air ventilée de 2 cm minimum.', ['Lame d\'air sous ardoises ≥ 2 cm'], [], ['NF DTU 40.11', 'NF DTU 40.21', 'FFB – ventilation des couvertures'], 'v', 'couverture tuile ardoise toiture liteau ecran fuite couvreur');
  F('au-etancheite', 'AU', 'Toitures-terrasses (étanchéité)', 'info', 'Étanchéité des toitures-terrasses : NF DTU 43.1. Protections collectives de chantier spécifiques : NF P93-355.', [], [], ['NF DTU 43.1', 'NF P93-355'], 'a', 'etancheite toiture terrasse acrotere releve membrane');
  F('au-maconnerie', 'AU', 'Maçonnerie', 'info', 'Ouvrages en maçonnerie de petits éléments : NF DTU 20.1. Enduits de mortier : NF DTU 26.1.', [], [], ['NF DTU 20.1', 'NF DTU 26.1'], 'a', 'maconnerie parpaing brique mur enduit mortier linteau');
  F('au-ite', 'AU', 'Isolation thermique par l\'extérieur (ITE)', 'info', 'ITE sous enduit : procédés sous Avis Technique / Document Technique d\'Application (pas de DTU traditionnel) ; ITE sous bardage : NF DTU 41.2 pour le bardage bois.', [], ['Lire l\'Avis Technique du système posé'], ['Avis Technique du système', 'NF DTU 41.2'], 'a', 'ite isolation exterieur facade enduit bardage polystyrene');
  F('au-parquet', 'AU', 'Parquets et sols souples', 'info', 'Parquets cloués : NF DTU 51.1 ; parquets collés : NF DTU 51.2 ; parquets flottants : NF DTU 51.11 ; sols PVC collés : NF DTU 53.2.', [], [], ['NF DTU 51.1', 'NF DTU 51.2', 'NF DTU 51.11', 'NF DTU 53.2'], 'a', 'parquet flottant sol souple pvc lino moquette');
  F('au-plafsusp', 'AU', 'Plafonds suspendus (dalles)', 'info', 'Plafonds suspendus en éléments (dalles) : NF DTU 58.1.', [], [], ['NF DTU 58.1'], 'a', 'faux plafond dalles plafond suspendu demontable');
  F('au-beton', 'AU', 'Béton (ouvrages)', 'info', 'Exécution des ouvrages en béton : NF DTU 21.', [], [], ['NF DTU 21'], 'a', 'beton coffrage ferraillage dalle poteau');
  F('au-charpente', 'AU', 'Charpente bois', 'info', 'Charpentes en bois : NF DTU 31.1. Ne jamais couper un élément de charpente (fermette, entrait) sans accord.', [], ['Fermettes industrielles : aucune coupe ni entaille'], ['NF DTU 31.1', 'NF DTU 31.3'], 'a', 'charpente fermette couper entrait chevron panne bois');

  /* Fiches « chantier » ajoutées par le conducteur (stockées sur l'appareil) */
  function fichesPerso() { return lsGet(K_PERSO, []).map(function (p) { return { id: p.id, th: 'CH', t: p.t, v: p.v || 'info', r: p.r, val: p.val || [], cond: [], ref: p.ref ? [p.ref] : ['Règle du chantier'], f: 'c', k: p.k || '', c: null, perso: true }; }); }
  THEMES.CH = ['🏗️', 'Règles du chantier (CCTP)'];

  /* =====================================================================
     3. MOTEUR DE RECHERCHE (hors ligne, instantané)
     ===================================================================== */
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe').replace(/[’']/g, ' ').replace(/[^a-z0-9,.]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  // concepts : si une forme apparaît, on ajoute le mot-concept (pas de remplacement : on garde les mots d'origine)
  var SYN = [
    [/\b(garde ?corps|garde ?fous?|rambardes?|balustrades?|gc)\b/g, 'gardecorps'],
    [/\b(placos?|ba ?13|ba ?15|plaques? de platre|platrerie|plaquiste)\b/g, 'placo'],
    [/\b(salles? de bains?|sdb|salles? d eau|douches?|baignoires?|receveurs?)\b/g, 'sdb'],
    [/\b(vmc|ventilations?|extractions?|bouches?|aerations?)\b/g, 'vmc'],
    [/\b(echelles?|escabeaux?|escabeau|marchepieds?)\b/g, 'echelle'],
    [/\b(echafaudages?|echafs?)\b/g, 'echafaudage'],
    [/\b(pirl|pir|plateformes? individuelles?)\b/g, 'pirl'],
    [/\b(amiante|amiantes?|ss3|ss4|mca|sous ?sections?|fibres?)\b/g, 'amiante'],
    [/\b(diags?|diagnostics?|reperages?|rat|raat)\b/g, 'reperage'],
    [/\b(combles?|greniers?)\b/g, 'comble'],
    [/\b(souffl\w*|ouate|vrac|cellulose)\b/g, 'soufflage'],
    [/\b(rampants?|sous rampants?|combles? amenages?|mansard\w*)\b/g, 'rampant'],
    [/\b(conduits? de fumees?|cheminees?|poeles?|inserts?|chaudieres?|fumisterie|tubages?)\b/g, 'conduitfumee'],
    [/\b(spots?|luminaires?|transfos?|transformateurs?|boitiers?)\b/g, 'spot'],
    [/\b(fenetres?|menuiseries?|chassis|portes? fenetres?|baies?|porte bs)\b/g, 'fenetre'],
    [/\b(alleges?|appuis? de fenetres?|fenetres? basses?)\b/g, 'allege'],
    [/\b(prises?|interrupteurs?|electri\w*|cables?|courant)\b/g, 'elec'],
    [/\b(barreaux?|ecartements?|espacements?|entre barreaux|cables? inox|remplissages?)\b/g, 'espacement'],
    [/\b(trappes?)\b/g, 'trappe'],
    [/\b(pare ?vapeurs?|frein ?vapeurs?|membranes?)\b/g, 'parevapeur'],
    [/\b(hpv|pare ?pluies?|ecrans?)\b/g, 'ecran'],
    [/\b(harnais|antichutes?|lignes? de vie|longes?)\b/g, 'harnais'],
    [/\b(toitures?|toits?|couvertures?|tuiles?|ardoises?)\b/g, 'toiture'],
    [/\b(tremies?|tremi|ouvertures? dans le plancher|trous? dans le plancher)\b/g, 'tremie'],
    [/\b(detalon\w*|transit|sous les portes?)\b/g, 'detalonnage'],
    [/\b(entrees? d air|grilles? d aeration|mortaises?)\b/g, 'entreeair'],
    [/\b(isolants?|isolations?|isoler|laines?)\b/g, 'isolation'],
    [/\b(retrait|danger grave|danger imminent)\b/g, 'droitretrait'],
    [/\b(provisoires?|chantiers?|temporaires?|rives?|bords? de dalle)\b/g, 'provisoire'],
    [/\b(radiateurs?|convecteurs?|jardinieres?|seuils?|marche ?pied|appui|zsp)\b/g, 'appui'],
    [/\b(poids|lourd\w*|charges?|kg ?m2|kg\/m2|kilos?)\b/g, 'charge'],
    [/\b(fourrures?|suspentes?|ossatures?|entraxes?)\b/g, 'fourrure'],
    [/\b(plomb|crep|saturnisme)\b/g, 'plomb'],
    [/\b(cctp|marche|contrat|contractuel)\b/g, 'cctp'],
    [/\b(hauts?|hautes?|hauteurs?)\b/g, 'hauteur']
  ];
  var STOP = ' le la les l un une des de du d j je tu il elle on nous vous ils est es ce c ca cela que qu qui quoi quel quelle quels quelles a au aux en dans sur pour par avec sans ou et mais si se sa son ses mon ma mes ton ta pas ne n y faut il dois doit peut peux pouvoir avoir droit ai as quand comment combien dtu norme normes regle regles reglementation reglementaire selon poser pose mettre faire fait est-ce estce oui non bien tres plus moins quoi alors donc voila bonjour svp stp chez the of bon bonne ok correct normal possible besoin '.split(' ').reduce(function (o, w) { if (w) o[w] = 1; return o; }, {});
  function stem(w) { if (w.length > 5 && /(ements|ement)$/.test(w)) return w.replace(/s$/, ''); if (w.length > 4 && /[sx]$/.test(w)) return w.slice(0, -1); return w; }
  function enrich(n) { var extra = []; SYN.forEach(function (s) { s[0].lastIndex = 0; if (s[0].test(n)) extra.push(s[1]); }); return n + ' ' + extra.join(' '); }
  function tokens(s) { return enrich(norm(s)).replace(/[,.]/g, ' ').split(' ').filter(function (w) { return w && !STOP[w] && !/\d/.test(w) && w.length > 1; }).map(stem); }

  var IDX = null, IDF = {};
  function buildIndex() {
    var all = B.concat(fichesPerso());
    var df = {};
    IDX = all.map(function (fi) {
      var fields = [[tokens(fi.t), 3], [tokens(fi.k), 2.2], [tokens(fi.r), 1], [tokens(fi.val.join(' ')), 0.5], [tokens(THEMES[fi.th] ? THEMES[fi.th][1] : ''), 1]];
      var w = {};
      fields.forEach(function (f) { f[0].forEach(function (t) { w[t] = Math.max(w[t] || 0, f[1]); }); });
      Object.keys(w).forEach(function (t) { df[t] = (df[t] || 0) + 1; });
      return { fi: fi, w: w, keys: Object.keys(w) };
    });
    var N = IDX.length;
    IDF = {}; Object.keys(df).forEach(function (t) { IDF[t] = Math.log(1 + N / df[t]); });
  }
  function search(q) {
    if (!IDX) buildIndex();
    var qt = tokens(q), seen = {};
    qt = qt.filter(function (t) { if (seen[t]) return false; seen[t] = 1; return true; });
    if (!qt.length) return { q: q, toks: [], res: [] };
    var res = IDX.map(function (d) {
      var s = 0, hit = 0;
      qt.forEach(function (t) {
        var idf = IDF[t] || Math.log(1 + IDX.length);
        if (d.w[t]) { s += idf * d.w[t]; hit++; return; }
        if (t.length >= 4) {  // saisie en cours / variante de mot
          for (var i = 0; i < d.keys.length; i++) { var k = d.keys[i]; if (k.length >= 4 && (k.indexOf(t) === 0 || (t.indexOf(k) === 0 && k.length >= 5))) { s += 0.55 * (IDF[k] || 1) * d.w[k]; hit++; break; } }
        }
      });
      if (d.fi.perso) s *= 1.25;  // la règle du chantier passe devant
      var cov = hit / qt.length;
      return { fi: d.fi, s: s * (0.6 + 0.4 * cov), cov: cov };
    }).filter(function (r) { return r.s > 0; }).sort(function (a, b) { return b.s - a.s; });
    return { q: q, toks: qt, res: res };
  }

  /* ---------- lecture des nombres dans la question (95 cm, 0,95 m, 1m10, 12 kg) ---------- */
  function nombres(q) {
    var n = norm(q).replace(/(\d)\s*m\s*(\d{2})\b/g, function (m0, a, b) { return a + '.' + b + ' m'; }), out = [], m;
    var re = /(\d+(?:[.,]\d+)?)\s*(mm|cm|m(?![a-z0-9])|kg(?: ?\/? ?m2)?|kg)?/g;
    while ((m = re.exec(n))) {
      var v = parseFloat(m[1].replace(',', '.')); if (isNaN(v)) continue;
      var u = m[2] || '';
      if (/^kg/.test(u)) { out.push({ v: v, u: 'kg' }); continue; }
      var met = u === 'mm' ? v / 1000 : u === 'cm' ? v / 100 : u === 'm' ? v : (v > 4 ? v / 100 : v);  // sans unité : > 4 = des cm
      out.push({ v: met, u: 'm', brut: !u });
    }
    return out;
  }

  /* =====================================================================
     4. VÉRIFICATEURS CHIFFRÉS
     ===================================================================== */
  function f2(x) { return (Math.round(x * 1000) / 1000).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 3 }); }
  function cm(x) { return Math.round(x * 1000) / 10 + ' cm'; }
  function h2024(e) { return e <= 0.25 ? 1.00 : e <= 0.30 ? 0.975 : e <= 0.35 ? 0.95 : e <= 0.40 ? 0.925 : e <= 0.45 ? 0.90 : e <= 0.50 ? 0.85 : 0.80; }
  var CALC = {
    chu: {
      titre: 'Faut-il un garde-corps ? (hauteur de chute)',
      champs: [['c', 'Hauteur de chute : du sol où l\'on se tient jusqu\'au niveau bas (m)', 1.00]],
      prim: 'c',
      run: function (p) {
        return p.c > 1.00 ? { v: 'non', txt: 'Chute de ' + f2(p.c) + ' m > 1 m : protection OBLIGATOIRE (garde-corps, ou barre d\'appui si allège < 0,90 m).', det: ['Hauteur mini de la protection : 1,00 m depuis le sol fini intérieur (0,80 m si épaisseur > 0,50 m).'] } : { v: 'oui', txt: 'Chute de ' + f2(p.c) + ' m ≤ 1 m : pas d\'obligation de garde-corps.', det: ['Une protection reste conseillée près d\'un passage ou d\'enfants.'] };
      }
    },
    gch: {
      titre: 'Vérifier une hauteur de garde-corps',
      champs: [['h', 'Hauteur du garde-corps depuis le sol fini (m)', 1.00], ['e', 'Épaisseur du garde-corps / muret (m)', 0.10], ['a', 'Hauteur d\'un appui devant (radiateur, seuil…) – 0 si aucun (m)', 0]],
      prim: 'h',
      run: function (p) {
        var reqC = p.e > 0.50 ? 0.80 : 1.00, req24 = h2024(p.e), lignes = [];
        var reqA = 0;
        if (p.a > 0 && p.a < 0.45) { reqA = Math.max(p.a + 0.90, req24 + p.a); lignes.push('Appui à ' + cm(p.a) + ' : exigé au moins ' + f2(p.a + 0.90) + ' m (0,90 m au-dessus de l\'appui, 1988) et ' + f2(req24 + p.a) + ' m (rehausse de l\'appui, 2024).'); }
        else if (p.a >= 0.45) lignes.push('Appui à ' + cm(p.a) + ' (≥ 0,45 m) : c\'est une zone où l\'on se tient — la hauteur se mesure depuis cet appui. Vérifiez sur place avec le conducteur.');
        var strict = Math.max(reqC, req24, reqA);
        lignes.unshift('Exigé : ' + f2(reqC) + ' m (CCH, existant) · ' + f2(req24) + ' m (NF P01-012 2024, neuf).');
        var v = p.h >= strict ? 'oui' : (p.h >= Math.max(reqC, reqA ? Math.max(p.a + 0.90, reqC) : 0) ? 'cond' : 'non');
        var txt = v === 'oui' ? 'CONFORME : ' + f2(p.h) + ' m ≥ ' + f2(strict) + ' m exigé.' : v === 'cond' ? 'CONFORME en bâtiment existant (CCH), mais PAS pour la version 2024 de la norme (neuf) : il faut ' + f2(strict) + ' m.' : 'NON CONFORME : ' + f2(p.h) + ' m < ' + f2(strict) + ' m exigé. Il manque ' + cm(strict - p.h) + '.';
        return { v: v, txt: txt, det: lignes };
      }
    },
    gcv: {
      titre: 'Vérifier un vide / espacement',
      champs: [['s', 'Vide mesuré entre éléments (m)', 0.11], ['z', 'Hauteur du bas de ce vide au-dessus du sol (m) – 0 pour des barreaux verticaux', 0]],
      prim: 's',
      run: function (p) {
        var lim, why;
        if (p.z >= 0.60) { lim = 0.18; why = 'vide situé entièrement au-dessus de 0,60 m (zone haute, valable 1988 et 2024)'; }
        else if (p.z >= 0.45) { lim = 0.18; why = 'au-dessus de 0,45 m : 0,18 m admis en version 1988, mais la version 2024 étend la zone basse à 0,60 m (→ 0,11 m)'; }
        else { lim = 0.11; why = 'barreaux verticaux ou zone basse escaladable'; }
        var v = p.s <= lim ? (p.z >= 0.45 && p.z < 0.60 && p.s > 0.11 ? 'cond' : 'oui') : 'non';
        return { v: v, txt: v === 'non' ? 'NON CONFORME : ' + cm(p.s) + ' > ' + cm(lim) + ' maximum.' : v === 'cond' ? 'Conforme en version 1988 seulement (' + cm(p.s) + ' ≤ 18 cm) ; en version 2024 il faut ≤ 11 cm à cette hauteur.' : 'CONFORME : ' + cm(p.s) + ' ≤ ' + cm(lim) + '.', det: ['Règle appliquée : ' + why + '.', 'Contrôle complémentaire : le gabarit 11 × 11 × 25 cm ne doit passer nulle part.'] };
      }
    },
    gcp: {
      titre: 'Vérifier un garde-corps provisoire de chantier',
      champs: [['h', 'Hauteur de la lisse haute (m)', 1.00], ['p', 'Hauteur de la plinthe (m)', 0.15], ['li', 'Lisse intermédiaire présente ? (1 = oui, 0 = non)', 1]],
      prim: 'h',
      run: function (p) {
        var err = [];
        if (p.h < 1.00) err.push('lisse haute trop basse (' + cm(p.h) + ' < 100 cm)');
        if (p.h > 1.10) err.push('lisse haute trop haute (' + cm(p.h) + ' > 110 cm : on peut passer dessous)');
        if (p.p < 0.10) err.push('plinthe trop basse (' + cm(p.p) + ' < 10 cm)');
        if (!(p.li >= 1)) err.push('lisse intermédiaire absente');
        return err.length ? { v: 'non', txt: 'NON CONFORME : ' + err.join(' ; ') + '.', det: ['Exigé : lisse haute 1,00 à 1,10 m, lisse intermédiaire à mi-hauteur, plinthe 10 à 15 cm (R4323-59).'] } : { v: 'oui', txt: 'CONFORME à l\'article R4323-59 (lisse haute ' + cm(p.h) + ', plinthe ' + cm(p.p) + ', lisse intermédiaire).', det: ['Vérifier aussi la fixation et la rigidité (pas de serre-joint de fortune).'] };
      }
    },
    cdf: {
      titre: 'Vérifier l\'écart isolant / conduit de fumée',
      champs: [['t', 'Type : 1 = maçonné · 2 = métallique isolé · 3 = conduit de raccordement', 1], ['d', 'Distance isolant ↔ conduit (m)', 0.10], ['dia', 'Diamètre du conduit de raccordement (m) – type 3 seulement', 0.15]],
      prim: 'd',
      run: function (p) {
        var req = p.t >= 3 ? Math.max(3 * p.dia, 0.375) : p.t >= 2 ? 0.08 : 0.10;
        var nom = p.t >= 3 ? 'raccordement (3 × Ø, mini 37,5 cm)' : p.t >= 2 ? 'métallique isolé (8 cm, ou valeur de l\'Avis Technique)' : 'maçonné (10 cm)';
        return p.d >= req ? { v: 'oui', txt: 'CONFORME : ' + cm(p.d) + ' ≥ ' + cm(req) + ' (' + nom + ').', det: ['Arrêtoir / coffrage incombustible (A2-s2,d0 mini) obligatoire, plus haut que l\'isolant.'] } : { v: 'non', txt: 'NON CONFORME – RISQUE INCENDIE : ' + cm(p.d) + ' < ' + cm(req) + ' exigé (' + nom + ').', det: ['Retirer l\'isolant autour du conduit et poser l\'arrêtoir avant de continuer.'] };
      }
    },
    plc: {
      titre: 'Vérifier le poids d\'isolant sur un plafond BA13',
      champs: [['ep', 'Épaisseur d\'isolant soufflé ou posé (m)', 0.30], ['rho', 'Masse volumique de l\'isolant (kg/m³, voir fiche produit)', 25], ['ent', 'Entraxe des fourrures (m) : 0,60 · 0,50 · 0,40', 0.60]],
      prim: 'ep',
      run: function (p) {
        var ch = p.ep * p.rho, lim = p.ent <= 0.40 ? 15 : p.ent <= 0.50 ? 10 : p.ent <= 0.60 ? 6 : 0;
        var need = ch <= 6 ? '0,60 m' : ch <= 10 ? '0,50 m' : ch <= 15 ? '0,40 m' : 'calcul ou essai (au-delà des tableaux)';
        var info = 'Masse volumique prise : ' + f2(p.rho) + ' kg/m³ — remplace-la par celle de la fiche produit (ouate souvent 25 à 35 kg/m³ en combles, laine minérale soufflée nettement moins).';
        if (!lim) return { v: 'non', txt: 'Entraxe ' + f2(p.ent) + ' m > 0,60 m : hors DTU pour un plafond BA13.', det: ['Charge calculée : ' + f2(ch) + ' kg/m².'] };
        return ch <= lim ? { v: 'oui', txt: 'CONFORME : ' + f2(ch) + ' kg/m² ≤ ' + lim + ' kg/m² admis avec fourrures à ' + f2(p.ent) + ' m.', det: [info, 'Valable pour une BA13 simple. Autres plaques : tableau du NF DTU 25.41.'] } : { v: 'non', txt: 'NON CONFORME : ' + f2(ch) + ' kg/m² > ' + lim + ' kg/m² admis à ' + f2(p.ent) + ' m. Entraxe nécessaire : ' + need + '.', det: [info, 'Risque d\'affaissement du plafond. Ne pas souffler avant d\'avoir renforcé l\'ossature ou réduit l\'épaisseur avec le conducteur.'] };
      }
    },
    sdb: {
      titre: 'Prise / interrupteur dans la salle de bain',
      champs: [['d', 'Distance horizontale au bord de la baignoire ou du receveur (m)', 0.60], ['ht', 'Hauteur au-dessus du sol (m)', 1.10]],
      prim: 'd',
      run: function (p) {
        if (p.ht >= 2.25) return { v: 'oui', txt: 'Hors volume (au-dessus de 2,25 m) : autorisé avec différentiel 30 mA.', det: [] };
        if (p.d <= 0) return { v: 'non', txt: 'Volume 0 ou 1 (à l\'aplomb de la baignoire / du receveur) : aucune prise ni interrupteur 230 V.', det: [] };
        if (p.d < 0.60) return { v: 'non', txt: 'Volume 2 (' + cm(p.d) + ' < 60 cm) : prise de courant 230 V INTERDITE (seule une prise rasoir à transformateur de séparation est admise).', det: ['Déplacer à 60 cm ou plus du bord, ou au-dessus de 2,25 m.'] };
        return { v: 'oui', txt: 'Hors volume (' + cm(p.d) + ' ≥ 60 cm) : prise autorisée, protégée par un différentiel 30 mA.', det: ['Prise à au moins 5 cm du sol fini.'] };
      }
    },
    all: {
      titre: 'Vérifier une allège de fenêtre',
      champs: [['a', 'Hauteur de l\'allège depuis le sol intérieur fini (m)', 0.90], ['e', 'Épaisseur de l\'allège (m)', 0.30], ['pr', 'Hauteur du haut de la barre d\'appui / garde-corps prévu (m) – 0 si aucun', 0]],
      prim: 'a',
      run: function (p) {
        if (p.a >= 0.90) return { v: 'oui', txt: 'Allège ' + cm(p.a) + ' ≥ 90 cm : pas de protection complémentaire obligatoire.', det: ['Attention à un radiateur ou un appui devant la fenêtre (effet d\'échelle).'] };
        var req = p.e > 0.50 ? 0.80 : 1.00;
        if (p.pr >= req) return { v: 'oui', txt: 'Allège basse (' + cm(p.a) + '), mais la protection prévue monte à ' + cm(p.pr) + ' ≥ ' + cm(req) + ' : CONFORME.', det: ['Vide entre allège et barre : 11 cm maxi en partie basse, 18 cm au-dessus.'] };
        return { v: 'non', txt: 'Allège ' + cm(p.a) + ' < 90 cm : il FAUT une barre d\'appui ou un garde-corps jusqu\'à ' + cm(req) + ' du sol.', det: [p.pr ? 'Protection prévue trop basse : ' + cm(p.pr) + '.' : 'Aucune protection prévue.'] };
      }
    }
  };

  /* =====================================================================
     5. RÉFÉRENTIEL (réponse de secours : le texte qui s'applique)
     ===================================================================== */
  var REFS = [
    ['garde-corps rambarde balcon', 'NF P01-012 · CCH R134-59'], ['provisoire chantier hauteur rive', 'Code du travail R4323-58 à R4323-90'],
    ['amiante reperage', 'Code du travail R4412-94 à R4412-148 · NF X 46-020'], ['soufflage comble', 'NF DTU 45.11'], ['rampant isolation rouleau panneau', 'NF DTU 45.10'],
    ['placo plaque platre cloison doublage plafond', 'NF DTU 25.41'], ['fenetre menuiserie', 'NF DTU 36.5'], ['vitrage verre', 'NF DTU 39'],
    ['vmc ventilation', 'NF DTU 68.3 · arrêté du 24/03/1982'], ['elec prise tableau cable', 'NF C 15-100 · NF C 18-510'], ['conduitfumee', 'NF DTU 24.1'],
    ['carrelage faience', 'NF DTU 52.2'], ['peinture', 'NF DTU 59.1'], ['chape dalle', 'NF DTU 26.2'], ['plomberie evacuation', 'NF DTU 60.1'],
    ['gaz', 'NF DTU 61.1'], ['toiture tuile', 'NF DTU 40.21'], ['ardoise', 'NF DTU 40.11'], ['etancheite terrasse', 'NF DTU 43.1'],
    ['maconnerie parpaing brique', 'NF DTU 20.1'], ['enduit facade', 'NF DTU 26.1'], ['beton', 'NF DTU 21'], ['charpente', 'NF DTU 31.1'],
    ['parquet', 'NF DTU 51.1 / 51.2 / 51.11'], ['escalier', 'NF P01-012 (rampes) · NF DTU 36.3 (escaliers bois)'], ['accessibilite pmr handicap', 'CCH (accessibilité) · arrêté du 24/12/2015 (neuf)'],
    ['incendie feu coupe feu', 'Arrêté du 31/01/1986 (habitation) · PV de résistance au feu du système'], ['acoustique bruit', 'Arrêté du 30/06/1999 (habitation)'],
    ['plomb', 'CSP – CREP'], ['echafaudage', 'R4323-69 à R4323-80 · arrêté du 21/12/2004'], ['dechet', 'Code de l\'environnement – tri 7 flux']
  ];
  function referentiel(toks) {
    var out = [];
    REFS.forEach(function (r) { var ks = tokens(r[0]); var hit = ks.some(function (k) { return toks.indexOf(k) >= 0; }); if (hit) out.push(r[1]); });
    return out;
  }

  /* =====================================================================
     6. RÉPONDRE (API)
     ===================================================================== */
  function ask(q) {
    var r = search(q), nbq = nombres(q).filter(function (n) { return n.u === 'm'; });
    if (nbq.length && r.res[0] && !r.res[0].fi.c) {  // un chiffre dans la question : on préfère la fiche qui sait le vérifier
      for (var i = 1; i < Math.min(4, r.res.length); i++) { if (r.res[i].fi.c && r.res[i].s >= 0.85 * r.res[0].s) { var x = r.res.splice(i, 1)[0]; r.res.unshift(x); break; } }
    }
    if (nbq.length && r.res[0] && r.res[0].fi.id === 'gc-oblig' && !/(chute|oblig|exterieur|jardin|contrebas|dehors|faut)/.test(norm(q))) {  // « garde-corps 0,98 m » = hauteur du garde-corps
      for (var j = 1; j < r.res.length; j++) if (r.res[j].fi.id === 'gc-hauteur') { r.res.unshift(r.res.splice(j, 1)[0]); break; }
    }
    var top = r.res[0], second = r.res[1];
    // 3 = sûr · 2 = probable · 1 = réponse la plus proche (à vérifier) · 0 = pas de fiche
    var conf = !top ? 0 : (top.s >= 9 && top.cov >= 0.6) ? 3 : (top.s >= 6 && top.cov >= 0.5) ? 2 : top.s >= 2.5 ? 1 : 0;
    if (top && second && top.s - second.s < 0.6 && conf > 2) conf = 2;
    var out = { q: q, conf: conf, fiche: conf ? top.fi : null, autres: r.res.slice(conf ? 1 : 0, conf ? 4 : 5).map(function (x) { return x.fi; }), refs: referentiel(r.toks), toks: r.toks };
    if (out.fiche && out.fiche.c) {
      var nb = nbq, cid = out.fiche.c;
      if (/(chute|exterieur|contrebas|dehors|jardin|vide de)/.test(norm(q)) && (cid === 'gch' || cid === 'all')) cid = 'chu';
      var C = CALC[cid];
      if (nb.length && C) {
        var p = {}; C.champs.forEach(function (c) { p[c[0]] = c[2]; });
        p[C.prim] = nb[0].v;
        var nq = norm(q);
        if (cid === 'gch' && nb[1] && /epais/.test(nq)) p.e = nb[1].v;
        if (cid === 'gcv' && nb[1] && /(sol|haut|dessus)/.test(nq)) p.z = nb[1].v;
        if (cid === 'plc' && nb[1] && /(fourrure|entraxe|ossature)/.test(nq)) p.ent = nb[1].v;
        if (cid === 'plc') { var kg = nombres(q).filter(function (n) { return n.u === 'kg'; })[0]; if (kg) { p.rho = kg.v / Math.max(p.ep, 0.01); } }
        if (cid === 'cdf' && /metal|inox|tubage/.test(nq)) p.t = 2;
        if (cid === 'cdf' && /raccordement/.test(nq)) p.t = 3;
        if (cid === 'sdb' && nb[1] && /(haut|sol)/.test(nq)) p.ht = nb[1].v;
        out.calc = { id: cid, p: p, r: C.run(p), lu: C.champs.filter(function (c) { return p[c[0]] !== c[2]; }).map(function (c) { return c[1].replace(/\s*\(.*$/, '') + ' = ' + f2(p[c[0]]); }) };
      }
    }
    return out;
  }

  /* =====================================================================
     7. INTERFACE
     ===================================================================== */
  var CSS = [
    '#edtuB{margin-right:2px}',
    '#edtu{position:fixed;inset:0;z-index:2147483400;background:#eef2f8;color:#1d2433;font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;display:none;flex-direction:column}',
    '#edtu.on{display:flex}',
    '#edtu .hd{background:#1F3864;color:#fff;padding:10px 12px;padding-top:calc(10px + env(safe-area-inset-top));display:flex;align-items:center;gap:8px}',
    '#edtu .hd b{flex:1;font-size:17px}',
    '#edtu .hd button{background:rgba(255,255,255,.15);color:#fff;border:0;border-radius:9px;padding:7px 11px;font-size:15px}',
    '#edtu .sb{background:#1F3864;padding:0 12px 12px;display:flex;gap:8px}',
    '#edtu .sb input{flex:1;font:inherit;font-size:16px;padding:12px 13px;border:0;border-radius:12px;min-width:0}',
    '#edtu .sb button{border:0;border-radius:12px;background:#E26B0A;color:#fff;font-weight:700;padding:0 14px;font-size:15px}',
    '#edtu .bd{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px 12px calc(30px + env(safe-area-inset-bottom));max-width:860px;width:100%;margin:0 auto;box-sizing:border-box}',
    '#edtu .cd{background:#fff;border-radius:14px;padding:13px 14px;margin-bottom:10px;box-shadow:0 1px 3px rgba(20,40,80,.08)}',
    '#edtu h4{margin:0 0 8px;color:#1F3864;font-size:15px}',
    '#edtu .chips{display:flex;flex-wrap:wrap;gap:6px}',
    '#edtu .chip{border:1px solid #cfd6e3;background:#fff;border-radius:20px;padding:7px 11px;font-size:13px;color:#1F3864;font-weight:600;cursor:pointer}',
    '#edtu .ql{display:block;width:100%;text-align:left;border:0;background:none;padding:9px 2px;border-bottom:1px solid #e2e7f0;font:inherit;color:#1d2433;cursor:pointer}',
    '#edtu .ql:last-child{border-bottom:0}',
    '#edtu .ql small{display:block;color:#5b667a;font-size:12px}',
    '#edtu .vd{border-radius:14px;padding:14px;margin-bottom:10px;color:#fff;font-weight:700;font-size:17px;line-height:1.35}',
    '#edtu .vd small{display:block;font-weight:500;font-size:13px;opacity:.95;margin-top:4px}',
    '#edtu .v-oui{background:#2e7d32}#edtu .v-non{background:#C00000}#edtu .v-cond{background:#E26B0A}#edtu .v-info{background:#2F5597}',
    '#edtu ul{margin:4px 0 0;padding-left:20px}#edtu li{margin:3px 0}',
    '#edtu .ref{font-size:13px;color:#1F3864;background:#F2F6FC;border-radius:10px;padding:9px 11px}',
    '#edtu .fb{font-size:12px;border-radius:20px;padding:3px 9px;display:inline-block;font-weight:700}',
    '#edtu .fb-v{background:#dff3e0;color:#1b5e20}#edtu .fb-a{background:#fff3cd;color:#7a5b00}#edtu .fb-c{background:#efe1fa;color:#7030A0}',
    '#edtu .calc label{display:block;font-size:12px;color:#5b667a;margin:8px 0 3px;font-weight:600}',
    '#edtu .calc input{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:9px 10px;border:1px solid #cfd6e3;border-radius:10px}',
    '#edtu .res{margin-top:10px;border-radius:10px;padding:10px 12px;font-weight:700}',
    '#edtu .r-oui{background:#dff3e0;color:#1b5e20}#edtu .r-non{background:#fbe0e0;color:#C00000}#edtu .r-cond{background:#fde9d7;color:#a34a00}',
    '#edtu .res small{display:block;font-weight:500;color:#1d2433;margin-top:4px}',
    '#edtu .btn{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:10px;padding:10px 13px;font:inherit;font-weight:650;background:#2F5597;color:#fff;cursor:pointer;margin:4px 6px 0 0;text-decoration:none}',
    '#edtu .btn.sec{background:#e7edf7;color:#1F3864}',
    '#edtu .mut{color:#5b667a;font-size:13px}',
    '#edtu textarea,#edtu .fm input,#edtu select{width:100%;box-sizing:border-box;font:inherit;padding:9px 10px;border:1px solid #cfd6e3;border-radius:10px;margin-top:3px}',
    '#edtu .ft{text-align:center;font-size:11.5px;color:#5b667a;margin-top:14px}',
    '#edtuFab{position:fixed;right:14px;bottom:calc(206px + env(safe-area-inset-bottom));z-index:2147483000;width:50px;height:50px;border-radius:50%;border:0;background:#1F3864;color:#fff;font:700 22px/50px system-ui;box-shadow:0 4px 14px rgba(0,0,0,.25);display:none}',
    '@media print{#edtu .hd,#edtu .sb,#edtu .btn{display:none!important}#edtu{position:static}}'
  ].join('\n');

  var root, inp, body, timer;
  var VLAB = { oui: '✅ OUI', non: '⛔ NON', cond: '⚠️ OUI, SOUS CONDITIONS', info: 'ℹ️ LA RÈGLE' };
  var FLAB = { v: ['fb-v', '✔ Vérifié sur source officielle/professionnelle (' + MAJ_BASE + ')'], a: ['fb-a', '◐ Règle de l\'art – à confirmer sur le texte'], c: ['fb-c', '🏗️ Règle du chantier (saisie par le conducteur)'] };

  function el(id) { return document.getElementById(id); }
  function build() {
    if (root) return;
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement('div'); root.id = 'edtu';
    root.innerHTML = '<div class="hd"><button id="edtuBack" title="Retour">←</button><b>📘 Réponse DTU</b><button id="edtuMenu" title="Outils">⚙️</button><button id="edtuX" title="Fermer">✕</button></div>' +
      '<div class="sb"><input id="edtuQ" type="search" enterkeyhint="search" autocomplete="off" placeholder="Pose ta question… ex : garde-corps à 95 cm ?"><button id="edtuGo">Réponse</button></div>' +
      '<div class="bd" id="edtuBd"></div>';
    document.body.appendChild(root);
    inp = el('edtuQ'); body = el('edtuBd');
    inp.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(function () { var v = inp.value.trim(); v.length >= 3 ? answer(v, false) : home(); }, 120); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    el('edtuGo').onclick = go;
    el('edtuX').onclick = close;
    el('edtuBack').onclick = function () { inp.value = ''; home(); };
    el('edtuMenu').onclick = outils;
    body.addEventListener('click', function (e) {
      var t = e.target.closest('[data-q],[data-f],[data-th],[data-act]'); if (!t) return;
      if (t.dataset.q != null) { inp.value = t.dataset.q; go(); }
      else if (t.dataset.f) { showFiche(t.dataset.f, inp.value.trim()); }
      else if (t.dataset.th) { theme(t.dataset.th); }
      else if (t.dataset.act) act(t.dataset.act, t);
    });
  }
  function go() { var v = inp.value.trim(); if (!v) return home(); answer(v, true); inp.blur(); }
  function open(q) {
    build(); root.classList.add('on'); document.documentElement.style.overflow = 'hidden';
    if (q) { inp.value = q; answer(q, true); } else { inp.value = ''; home(); setTimeout(function () { try { inp.focus(); } catch (e) {} }, 60); }
  }
  function close() { if (!root) return; root.classList.remove('on'); document.documentElement.style.overflow = ''; if (location.hash === '#dtu') history.replaceState(null, '', location.pathname + location.search); }

  var FREQ = ['Garde-corps à 95 cm, j\'ai le droit ?', 'Espacement maximum entre barreaux ?', 'Garde-corps provisoire : quelle hauteur ?', 'Je peux travailler sur un escabeau ?',
    'Ouvrir une trappe 30x30 dans un mur non diagnostiqué ?', 'Distance isolant / conduit de cheminée ?', 'Poids d\'isolant soufflé sur un plafond BA13 ?', 'Prise à 50 cm de la douche ?',
    'Allège de fenêtre à 80 cm ?', 'SS3 ou SS4 pour déposer des fenêtres ?', 'Pare-vapeur obligatoire en rampants ?', 'Entrées d\'air dans la salle de bain ?'];

  function home() {
    var h = lsGet(K_HIST, []).slice(0, 6), html = '';
    html += '<div class="cd"><h4>Pose ta question comme tu la dirais au chef</h4><div class="mut">Réponse immédiate, même sans réseau. Chaque réponse cite le DTU, la norme ou l\'article de loi. Si un chiffre est dans ta question (95 cm, 0,80 m…), l\'appli vérifie directement.</div></div>';
    html += '<div class="cd"><h4>Questions fréquentes</h4>' + FREQ.map(function (q) { return '<button class="ql" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div>';
    if (h.length) html += '<div class="cd"><h4>Mes dernières questions</h4>' + h.map(function (q) { return '<button class="ql" data-q="' + esc(q) + '">🕘 ' + esc(q) + '</button>'; }).join('') + '</div>';
    html += '<div class="cd"><h4>Par thème</h4><div class="chips">' + Object.keys(THEMES).filter(function (k) { return k !== 'CH' || fichesPerso().length; }).map(function (k) { return '<button class="chip" data-th="' + k + '">' + THEMES[k][0] + ' ' + esc(THEMES[k][1]) + '</button>'; }).join('') + '</div></div>';
    html += pied();
    body.innerHTML = html; body.scrollTop = 0;
  }
  function pied() { return '<div class="ft">Base : ' + (B.length + fichesPerso().length) + ' fiches · ' + VERSION + ' · mise à jour ' + MAJ_BASE + '<br>Les textes complets des DTU sont vendus par l\'AFNOR : l\'appli en donne les règles clés et la référence exacte.<br>Évolud Chantier · fait par Saïd</div>'; }
  function theme(k) {
    var list = B.concat(fichesPerso()).filter(function (f) { return f.th === k; });
    body.innerHTML = '<div class="cd"><h4>' + THEMES[k][0] + ' ' + esc(THEMES[k][1]) + '</h4>' + list.map(function (f) { return '<button class="ql" data-f="' + f.id + '">' + esc(f.t) + '<small>' + esc(f.ref[0] || '') + '</small></button>'; }).join('') + '</div>' + pied();
    body.scrollTop = 0;
  }
  function trouve(id) { return B.concat(fichesPerso()).filter(function (f) { return f.id === id; })[0]; }

  function ficheHTML(f, calc, conf) {
    var fl = FLAB[f.f] || FLAB.a, h = '';
    if (conf === 1) { /* bandeau neutre déjà affiché : pas de verdict en gros */ }
    else if (calc) h += '<div class="vd v-' + calc.r.v + '">' + esc(calc.r.txt) + '<small>J\'ai compris : ' + esc(calc.lu.join(' · ') || 'valeurs par défaut') + '. Si ce n\'est pas ça, corrige dans le vérificateur plus bas.</small></div>';
    else h += '<div class="vd v-' + f.v + '">' + VLAB[f.v] + '<small>' + esc(f.t) + '</small></div>';
    h += '<div class="cd"><h4>Réponse</h4><div>' + esc(f.r) + '</div>';
    if (calc && calc.r.det && calc.r.det.length) h += '<ul>' + calc.r.det.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul>';
    h += '</div>';
    if (f.val.length) h += '<div class="cd"><h4>📏 Valeurs à retenir</h4><ul>' + f.val.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
    if (f.cond.length) h += '<div class="cd"><h4>⚠️ Pièges et conditions</h4><ul>' + f.cond.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
    var cc = calc ? calc.id : f.c; if (cc && CALC[cc]) h += calcHTML(cc, calc ? calc.p : null);
    h += '<div class="cd"><h4>📘 Texte de référence</h4><div class="ref">' + f.ref.map(esc).join('<br>') + '</div><div style="margin-top:8px"><span class="fb ' + fl[0] + '">' + fl[1] + '</span></div>' +
      '<div class="mut" style="margin-top:6px">Le CCTP du marché et les consignes du conducteur priment s\'ils sont plus exigeants. En cas de doute sur la sécurité ou l\'amiante : on arrête et on demande.</div></div>';
    h += '<div class="cd">' + (conf ? '<button class="btn sec" data-act="pasca">👎 Ce n\'est pas ma question</button>' : '') + '<button class="btn sec" data-act="partager">📤 Partager</button><button class="btn sec" data-act="conducteur">📨 Demander au conducteur</button><button class="btn sec" data-act="ia">🤖 Approfondir avec l\'IA</button></div>';
    return h;
  }
  function calcHTML(id, pv) {
    var C = CALC[id];
    var h = '<div class="cd calc" data-calc="' + id + '"><h4>🧮 ' + esc(C.titre) + '</h4>';
    C.champs.forEach(function (c) { var v = pv && pv[c[0]] != null ? pv[c[0]] : c[2]; h += '<label>' + esc(c[1]) + '</label><input inputmode="decimal" data-k="' + c[0] + '" value="' + String(Math.round(v * 1000) / 1000).replace('.', ',') + '">'; });
    return h + '<div class="res" data-out></div></div>';
  }
  function bindCalc() {
    var box = body.querySelector('[data-calc]'); if (!box) return;
    var C = CALC[box.dataset.calc];
    function upd() {
      var p = {};
      box.querySelectorAll('input[data-k]').forEach(function (i) { var v = parseFloat(String(i.value).replace(',', '.')); p[i.dataset.k] = isNaN(v) ? 0 : v; });
      var r = C.run(p), o = box.querySelector('[data-out]');
      o.className = 'res r-' + (r.v === 'info' ? 'cond' : r.v);
      o.innerHTML = esc(r.txt) + (r.det && r.det.length ? '<small>' + r.det.map(esc).join('<br>') + '</small>' : '');
    }
    box.addEventListener('input', upd); upd();
  }

  var dernier = null;
  function answer(q, final) {
    var a = ask(q); dernier = a;
    if (final) {
      var h = lsGet(K_HIST, []).filter(function (x) { return x !== q; }); h.unshift(q); lsSet(K_HIST, h.slice(0, 20));
      if (a.conf < 2) { var m = lsGet(K_MISS, []); m.unshift({ d: new Date().toISOString(), q: q, proche: a.fiche ? a.fiche.id : (a.autres[0] ? a.autres[0].id : '') }); lsSet(K_MISS, m.slice(0, 300)); }
    }
    var html = '';
    if (a.fiche) {
      if (a.conf === 1) html += '<div class="vd" style="background:#5b667a">🔎 Pas de réponse sûre à ta question<small>Fiche la plus proche ci-dessous : « ' + esc(a.fiche.t) + ' ». Vérifie qu\'elle correspond bien, sinon demande au conducteur. Ta question est enregistrée pour compléter la base.</small></div>' +
        (a.refs.length ? '<div class="cd"><h4>📘 Texte(s) qui régissent ce sujet</h4><div class="ref">' + a.refs.map(esc).join('<br>') + '</div></div>' : '');
      html += ficheHTML(a.fiche, a.calc, a.conf);
    } else {
      html += '<div class="vd v-cond">🔎 Pas encore de fiche précise pour cette question<small>Elle est enregistrée pour être ajoutée à la base. Voici ce qui s\'applique :</small></div>';
      html += '<div class="cd"><h4>📘 Texte(s) qui régissent ce sujet</h4>' + (a.refs.length ? '<div class="ref">' + a.refs.map(esc).join('<br>') + '</div>' : '<div class="mut">Sujet non reconnu. Reformule avec le nom de l\'ouvrage (garde-corps, placo, VMC, fenêtre, isolant, amiante…).</div>') +
        '<div class="mut" style="margin-top:8px">Règle de prudence : tant que la réponse n\'est pas confirmée, on ne réalise pas la tâche si elle touche à la sécurité, à l\'amiante, au feu ou à la structure.</div>' +
        '<div style="margin-top:6px"><button class="btn" data-act="conducteur">📨 Demander au conducteur</button><button class="btn sec" data-act="ia">🤖 Demander à l\'IA</button></div></div>';
    }
    if (a.autres.length) html += '<div class="cd"><h4>Voir aussi</h4>' + a.autres.map(function (f) { return '<button class="ql" data-f="' + f.id + '">' + THEMES[f.th][0] + ' ' + esc(f.t) + '<small>' + esc(f.ref[0] || '') + '</small></button>'; }).join('') + '</div>';
    body.innerHTML = html + pied(); body.scrollTop = 0; bindCalc();
  }
  function showFiche(id, q) {
    var f = trouve(id); if (!f) return;
    dernier = { q: q || f.t, fiche: f, conf: 3, autres: [], refs: [] };
    body.innerHTML = ficheHTML(f, null) + pied(); body.scrollTop = 0; bindCalc();
  }

  function texteReponse() {
    var a = dernier; if (!a) return '';
    var f = a.fiche, t = 'Question : ' + a.q + '\n';
    if (f) { t += (a.calc ? a.calc.r.txt : VLAB[f.v] + ' – ' + f.t) + '\n' + f.r + '\n'; if (f.val.length) t += '• ' + f.val.join('\n• ') + '\n'; t += 'Référence : ' + f.ref.join(' ; ') + '\n'; }
    else t += 'Pas de fiche précise. Textes applicables : ' + (a.refs.join(' ; ') || 'à identifier') + '\n';
    return t + '— Évolud Chantier · Réponse DTU';
  }
  function act(k) {
    if (k === 'partager') {
      var t = texteReponse();
      if (navigator.share) navigator.share({ title: 'Réponse DTU – Évolud', text: t }).catch(function () {});
      else copier(t, 'Réponse copiée');
    } else if (k === 'conducteur') {
      location.href = 'mailto:?subject=' + encodeURIComponent('Question DTU chantier : ' + (dernier ? dernier.q : '')) + '&body=' + encodeURIComponent(texteReponse() + '\n\nMerci de me confirmer avant de réaliser la tâche.');
    } else if (k === 'ia') {
      var p = 'Tu es un expert technique du BTP en France (NF DTU, normes NF, Code du travail, CCH). Question d\'un compagnon sur un chantier de rénovation de logements occupés : « ' + (dernier ? dernier.q : '') + ' ». ' +
        'Réponds en français simple : 1) OUI / NON / SOUS CONDITIONS, 2) les valeurs chiffrées, 3) le texte exact (DTU, partie, article), 4) ce qui doit être vérifié sur place. Si tu n\'es pas certain, dis-le clairement.' +
        (dernier && dernier.fiche ? ' Réponse déjà trouvée dans l\'appli, à confirmer ou compléter : ' + dernier.fiche.r + ' (réf. ' + dernier.fiche.ref.join(' ; ') + ').' : '');
      copier(p, 'Question copiée : colle-la dans Claude');
      setTimeout(function () { window.open('https://claude.ai/new?q=' + encodeURIComponent(p), '_blank'); }, 350);
    } else if (k === 'csv') exportCSV();
    else if (k === 'videq') { if (confirm('Effacer la liste des questions sans fiche de cet appareil ?')) { lsSet(K_MISS, []); outils(); } }
    else if (k === 'ajout') formPerso();
    else if (k === 'savep') savePerso();
    else if (k === 'expp') telecharger('evolud_regles_chantier.json', JSON.stringify(lsGet(K_PERSO, []), null, 1), 'application/json');
    else if (k === 'impp') importPerso();
    else if (k === 'test') selfTest();
  }
  function copier(t, msg) {
    var ok = function () { toast(msg); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, function () { fallback(); }); else fallback();
    function fallback() { var ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); ok(); } catch (e) {} ta.remove(); }
  }
  function toast(m) { var d = document.createElement('div'); d.textContent = m; d.style.cssText = 'position:fixed;left:50%;bottom:calc(40px + env(safe-area-inset-bottom));transform:translateX(-50%);background:#1d2433;color:#fff;padding:10px 16px;border-radius:20px;font-size:14px;z-index:2147483500'; document.body.appendChild(d); setTimeout(function () { d.remove(); }, 2200); }
  function telecharger(nom, txt, type) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: type })); a.download = nom; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); }

  function outils() {
    var m = lsGet(K_MISS, []);
    var h = '<div class="cd"><h4>❓ Questions sans fiche précise (' + m.length + ')</h4><div class="mut">Ce que l\'équipe a demandé et qui n\'a pas trouvé de fiche sûre. Envoie-les pour enrichir la base.</div>' +
      (m.length ? m.slice(0, 30).map(function (x) { return '<button class="ql" data-q="' + esc(x.q) + '">' + esc(x.q) + '<small>' + esc(x.d.slice(0, 10)) + '</small></button>'; }).join('') : '') +
      '<div style="margin-top:6px"><button class="btn" data-act="csv">⬇️ Exporter (Excel / CSV)</button><button class="btn sec" data-act="videq">Effacer</button></div></div>';
    h += '<div class="cd"><h4>🏗️ Règles du chantier (CCTP, consignes)</h4><div class="mut">Une règle propre au marché (ex. « garde-corps : NF P01-012 version 2024 exigée par le CCTP ») passe devant les fiches générales. Enregistrée sur cet appareil.</div>' +
      fichesPerso().map(function (f) { return '<button class="ql" data-f="' + f.id + '">' + esc(f.t) + '</button>'; }).join('') +
      '<div style="margin-top:6px"><button class="btn" data-act="ajout">➕ Ajouter une règle</button><button class="btn sec" data-act="expp">⬇️ Exporter</button><button class="btn sec" data-act="impp">⬆️ Importer</button></div></div>';
    h += '<div class="cd"><h4>🔬 Contrôle de la base</h4><div class="mut">Lance les questions de contrôle pour vérifier que le moteur répond juste.</div><button class="btn sec" data-act="test">Lancer le contrôle</button><div id="edtuT"></div></div>';
    body.innerHTML = h + pied(); body.scrollTop = 0;
  }
  function exportCSV() {
    var rows = [['Date', 'Question', 'Fiche la plus proche']].concat(lsGet(K_MISS, []).map(function (x) { return [x.d.slice(0, 16).replace('T', ' '), x.q, x.proche]; }));
    telecharger('questions_sans_fiche_DTU.csv', '﻿' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n'), 'text/csv');
  }
  function formPerso() {
    body.innerHTML = '<div class="cd fm"><h4>➕ Nouvelle règle du chantier</h4>' +
      '<label class="mut">Question / titre</label><input id="pT" placeholder="ex : Hauteur des garde-corps de fenêtre sur ce marché">' +
      '<label class="mut">Réponse</label><textarea id="pR" rows="4"></textarea>' +
      '<label class="mut">Verdict</label><select id="pV"><option value="info">ℹ️ Règle</option><option value="oui">✅ Oui</option><option value="non">⛔ Non</option><option value="cond">⚠️ Sous conditions</option></select>' +
      '<label class="mut">Référence (CCTP article, consigne…)</label><input id="pF" placeholder="ex : CCTP lot 1 art. 3.4">' +
      '<label class="mut">Mots-clés (comment l\'équipe pose la question)</label><input id="pK" placeholder="garde-corps fenetre hauteur">' +
      '<div style="margin-top:8px"><button class="btn" data-act="savep">Enregistrer</button></div></div>';
  }
  function savePerso() {
    var t = el('pT').value.trim(), r = el('pR').value.trim(); if (!t || !r) return toast('Titre et réponse obligatoires');
    var l = lsGet(K_PERSO, []); l.push({ id: 'ch-' + Date.now().toString(36), t: t, r: r, v: el('pV').value, ref: el('pF').value.trim(), k: el('pK').value.trim() + ' ' + t });
    lsSet(K_PERSO, l); IDX = null; toast('Règle enregistrée'); outils();
  }
  function importPerso() {
    var i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = function () { var fr = new FileReader(); fr.onload = function () { try { var n = JSON.parse(fr.result); if (!Array.isArray(n)) throw 0; var l = lsGet(K_PERSO, []), ids = l.map(function (x) { return x.id; }); n.forEach(function (x) { if (x && x.id && x.t && x.r && ids.indexOf(x.id) < 0) l.push(x); }); lsSet(K_PERSO, l); IDX = null; toast(n.length + ' règle(s) lue(s)'); outils(); } catch (e) { toast('Fichier non reconnu'); } }; fr.readAsText(i.files[0]); };
    i.click();
  }

  /* ---------- contrôle qualité intégré : questions réelles → fiche attendue ---------- */
  var TESTS = [
    ['est-ce que j\'ai le droit de poser un garde-corps à 95 cm', 'gc-hauteur', 'non'], ['garde corps 1m10 c bon ?', 'gc-hauteur', 'oui'], ['hauteur rambarde balcon', 'gc-hauteur'],
    ['garde-corps obligatoire à partir de quelle hauteur de chute', 'gc-oblig'], ['ecartement barreaux 12 cm', 'gc-vides', 'non'], ['espace entre les barreaux maximum', 'gc-vides'],
    ['radiateur devant le garde corps', 'gc-zsp'], ['quelle peinture pour une facade', 'au-peinture'], ['allège fenêtre 80 cm faut-il une barre d\'appui', 'gc-fenetre', 'non'], ['fenetre basse etage protection', 'gc-fenetre'],
    ['garde corps provisoire chantier hauteur', 'ht-gcprov'], ['plinthe garde corps chantier', 'ht-gcprov'], ['je peux bosser sur un escabeau pour les trappes', 'ht-echelle'],
    ['travailler sur une echelle', 'ht-echelle'], ['verification echafaudage', 'ht-echaf'], ['tremie escalier sans protection', 'ht-tremie'], ['harnais ou garde corps', 'ht-priorite'],
    ['repérage amiante obligatoire avant de percer', 'am-rat'], ['mur pas diagnostiqué je peux faire la trappe', 'pq-trappe'], ['difference ss3 ss4', 'am-ss3ss4'],
    ['depose fenetre joint amiante', 'am-ss3ss4'], ['j ai trouvé une colle noire sous le lino', 'am-decouverte'], ['distance isolant cheminée', 'cb-conduit'],
    ['ecart au feu conduit metallique soufflage 5 cm', 'cb-conduit', 'non'], ['spot encastré sous la laine soufflée', 'cb-spot'], ['combien de piges pour le soufflage', 'cb-reperes'],
    ['poids ouate de cellulose sur placo', 'cb-charge'], ['entraxe fourrures plafond ba13', 'pq-plafond'], ['pare vapeur obligatoire rampant', 'rp-parevapeur'],
    ['lame d air sous ecran hpv', 'rp-lame'], ['isolant rampant rouleau', 'rp-isolant'], ['prise a 50 cm de la douche', 'el-sdb', 'non'], ['interrupteur salle de bain', 'el-sdb'],
    ['entrée d\'air dans la salle de bain', 'mn-entreeair'], ['detalonnage porte cuisine', 'vm-detalon'], ['bouche vmc distance plafond', 'vm-bouche'],
    ['debit vmc t3', 'vm-debit'], ['qui prime le dtu ou le cctp', 'gn-hierarchie'], ['droit de retrait', 'ht-retrait'], ['trappe de visite placo 30x30', 'pq-trappe'], ['pose fenetre renovation dormant', 'mn-dtu'],
    ['vide de 15 cm entre lisses a 70 cm du sol', 'gc-vides', 'oui'], ['ouate 35 cm sur placo fourrures 60', 'cb-charge', 'non'], ['quelle norme pour un escalier', 'gc-escalier'],
    ['accessibilite pmr', 'gn-pmr'], ['garde-corps 0,98 m', 'gc-hauteur', 'non'], ['lisse provisoire a 1,20 m', 'ht-gcprov', 'non'], ['conduit inox 6 cm de la laine', 'cb-conduit', 'non'],
    ['prise a 70 cm de la baignoire', 'el-sdb', 'oui'], ['fenetre a 1m20 du sol exterieur garde corps', 'gc-fenetre', 'non'], ['balcon hauteur de chute 80 cm', 'gc-oblig', 'oui'], ['terrasse a 1,50 m du jardin garde corps obligatoire', 'gc-oblig', 'non'], ['qui decide si j ai un doute', 'gn-doute'], ['plomb peinture ancienne', 'am-plomb']
  ];
  function selfTest() {
    var ok = 0, ko = [];
    TESTS.forEach(function (t) { var a = ask(t[0]); var good = t[1] === '-' ? (!a.fiche || a.conf < 2 || a.fiche.th === 'AU') : a.fiche && a.fiche.id === t[1] && (!t[2] || (a.calc && a.calc.r.v === t[2])); if (good) ok++; else ko.push(t[0] + ' → ' + (a.fiche ? a.fiche.id : 'aucune') + (a.calc ? ' (' + a.calc.r.v + ')' : '') + ' au lieu de ' + t[1] + (t[2] ? ' (' + t[2] + ')' : '')); });
    var box = el('edtuT'); if (box) box.innerHTML = '<div class="res ' + (ko.length ? 'r-cond' : 'r-oui') + '">' + ok + ' / ' + TESTS.length + ' bonnes réponses' + (ko.length ? '<small>' + ko.map(esc).join('<br>') + '</small>' : '') + '</div>';
    return { ok: ok, total: TESTS.length, erreurs: ko };
  }

  /* ---------- bouton dans la barre du haut (sinon bouton rond) ---------- */
  function bouton() {
    if (el('edtuB') || el('edtuFab')) return;
    var st = document.createElement('style'); st.textContent = '#edtuB{margin-right:2px}#edtuFab{position:fixed;right:14px;bottom:calc(206px + env(safe-area-inset-bottom));z-index:2147483000;width:50px;height:50px;border-radius:50%;border:0;background:#1F3864;color:#fff;font:700 22px/50px system-ui;box-shadow:0 4px 14px rgba(0,0,0,.25)}'; document.head.appendChild(st);
    var hdr = document.querySelector('header'), sync = el('btnSync'), b = document.createElement('button');
    b.type = 'button'; b.textContent = '📘'; b.title = 'Réponse DTU : pose ta question'; b.setAttribute('aria-label', 'Réponse DTU');
    b.onclick = function () { open(); };
    if (hdr && sync) { b.id = 'edtuB'; hdr.insertBefore(b, sync); }
    else { b.id = 'edtuFab'; document.body.appendChild(b); }
  }
  function init() {
    bouton();
    if (location.hash === '#dtu') open();
    window.addEventListener('hashchange', function () { if (location.hash === '#dtu') open(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.EvoludDTU = { version: VERSION, open: open, close: close, ask: ask, search: search, test: selfTest, fiches: B, calc: CALC };
})();
