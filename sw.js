// v6.99.8 : Excel – DÉTAIL PAR UG en tête + bouton « Excel par UG » + cache evolud-v6998 – fait par Saïd
// v6.99.7 : scripts planlive / bpuscen appelés avec ?v= (aucune vieille copie possible sur PC) + cache evolud-v6997 – fait par Saïd
// v6.99.6 : Excel détail par UG + adresse et commune du logement + cache evolud-v6996 – fait par Saïd
// v6.99.5 : budget – scénario 99 supprimé (logements reclassés dans les 14 scénarios) + UG dans l'Excel + cache evolud-v6995 – fait par Saïd
// v6.99.4 : bons – montant bon VTE / bon VTS et écart par UG + total + Excel + cache evolud-v6994 – fait par Saïd
// v6.99.3 : origine des bons – règle simple : VTS faite = VTS, sinon VTE + cache evolud-v6993 – fait par Saïd
// v6.99.2 : budget par scénario – vrais lots et codes BPU des lignes Gamma (plus les titres de section = textes VTE) + cache evolud-v6992 – fait par Saïd
// v6.99.1 : origine des bons – date de l'étape 6 Gamma si date d'édition absente ; sans VTS = bon issu de la VTE + cache evolud-v6991 – fait par Saïd
// v6.99 : 📄 origine des bons de commande VTE / VTS (bpuscen.js : onglet « Bons VTE / VTS », bandeau sur l'écran Bons de commande, Excel) + cache evolud-v699 – fait par Saïd
// v6.98 : 📐 Budget par scénario (bpuscen.js : BPU par lot, moyennes par logement, tableau croisé, projection, Excel) + carte : GO / amiante localisée / diag consultable + cache evolud-v698 – fait par Saïd
// v6.97.2 : plan dynamique allégé (aucun calcul à chaque changement d'écran) + cache evolud-v6972 – fait par Saïd
// v6.97.1 : 🗺️ Plan dynamique visible sur PC (bouton rond si l'en-tête le cache) + lien #/planlive + cache evolud-v6971 – fait par Saïd
// v6.97 : 🗺️ Plan dynamique (planlive.js, lecture seule) – équipes en intervention à l'instant T + présence d'amiante + alertes zone non diagnostiquée, bouton 🗺️ ou #/plan + cache evolud-v697 – fait par Saïd
// v6.96 : 🤝 Heures d'insertion (heures.js) – suivi clause sociale BBNE / co-traitants / sous-traitants : objectifs, saisie semaine, tableau de bord, export Excel, sauvegarde .json + cache evolud-v696 – fait par Saïd
/* Évolud – cache hors ligne · conçu et développé par Saïd OUFQIR */
const C = 'evolud-v6998', IMG = 'evolud-img';
const FILES = ['./', 'index.html', 'boot.js', 'idx.js', 'data.js.enc', 'lib.js.enc', 'plan.js.enc', 'app.js.enc', 'diags.js.enc', 'charge.js.enc', 'mt.js.enc', 'fin.js.enc', 'opr.js.enc', 'cr.js.enc', 'ajout.js.enc', 'v52.js.enc', 'v53.js.enc', 'v54.js.enc', 'v55.js.enc', 'ops.js.enc', 'pen.js.enc', 'etat.js.enc', 'gam.js.enc', 'pano.js.enc', 'vr.js.enc', 'proteg.js.enc', 'm6.js.enc', 'outils.js.enc', 'v6.js.enc', 'gall.js.enc', 'guide.js', 'scen.js', 'logi.js', 'diagam.js', 'dtu.js', 'cite3d.js', 'realise.js', 'scenreel.js', 'heures.js', 'planlive.js', 'bpuscen.js', 'logistique.html', 'indices.html', 'erbm.html', 'plans.json.enc', 'plans2.json.enc', 'manifest.json', 'icon-192.png', 'icon-512.png'];  // v5.8.0 : fichiers chiffrés
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => Promise.allSettled(FILES.map(f => c.add(f)))).then(() => self.skipWaiting())); });  // v5.31.3 : un fichier manquant ne bloque plus l'installation
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C && k !== IMG).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.includes('/img/')) { e.respondWith(caches.open(IMG).then(c => c.match(e.request).then(r => r || fetch(e.request).then(res => { if (res.ok && !res.redirected && res.type === 'basic') c.put(e.request, res.clone()); return res; })))); return; }
  // v5.8.24 : guide d'utilisation – on ajoute tuto.js à la page principale (index.html)
  const page = e.request.mode === 'navigate' || /\/$|index\.html$/.test(u.pathname);
  const appli = /\/$|index\.html$/.test(u.pathname);   // v5.31.3 : scripts ajoutés seulement à l'appli, pas aux autres pages (logistique.html)
  if (page && !appli) { e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok && !r.redirected && r.type === 'basic') { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); } return r; }).catch(() => caches.match(e.request).then(r => r || Response.error()))); return; }
  if (page) {
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok && !r.redirected && r.type === 'basic') { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return addTuto(r); }
      return caches.match(e.request).then(m => m ? addTuto(m) : r);
    }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html')).then(r => r ? addTuto(r) : Response.error())));
    return;
  }
  // réseau d'abord en revalidant toujours (mise à jour immédiate), cache si hors ligne
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok && !r.redirected && r.type === 'basic') { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; } return caches.match(e.request).then(m => m || r); })  /* v5.7.3 : on ne met jamais en cache une page de connexion, une redirection ou une erreur */.catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});

// v6.92b : téléchargement Gamma plus rapide (6 pages en parallèle) – fait par Saïd
// v6.92 : 🎯 Scénarios réels (scenreel.js) + répartition par entreprise (BBNE/GDS/ISOWECK) avec filtre – fait par Saïd
// v6.80 : ⚡ appli beaucoup plus rapide – index par logement (tâches, VTE), dates mémorisées : accueil 6-8 s → 0,07 s – fait par Saïd
// v6.79 : (version précédente)
// v6.74 : bouton Gamma – envoi complet à chaque fois + contrôle d'envoi (plus de données illisibles) – fait par Saïd
// v6.73 : Plus → carte « Données Gamma de cet appareil » (envoi reçu, morceaux manquants, dates de validation chargées) – fait par Saïd
// v6.72 : Plus → carte « Planning de cet appareil » (contrôle PC / téléphone) + reprise forcée du planning du serveur – fait par Saïd
// v6.71 : les 2 plannings Excel (Graphiques + import appli) fusionnés – même nombre de VTE partout, stable – fait par Saïd
// v6.70 : 🚀 Prêts à démarrer (diag OK, sans MEXT, sans diag compl., par date limite) + page maj.html (mise à jour en 1 clic) – fait par Saïd
// v6.69 : mise à jour automatique de l'appli sur tous les appareils (contrôle toutes les 3 min et au retour sur l'appli) – fait par Saïd
// v6.68 : planning Excel de l'écran Graphiques partagé par le serveur (même nombre de VTE sur PC et téléphone) – fait par Saïd
// v6.67 : 🔁 Tout recharger depuis le serveur (bouton dans Plus + 1 fois automatiquement par appareil) – fait par Saïd
// v6.65 : date de validation des bons = étape 6 du dossier Gamma (« Commande validée le … ») ; bouton Gamma : dossiers relus même sans nom, 200 par passage – fait par Saïd
// v6.64 : BPU du marché (sans prix) – code, co-traitant, TVA et lot de chaque ligne de bon + TVA / TTC (fichier BON_ET_BPU) – fait par Saïd
// v6.63 : vraie date d'édition des bons de commande lue par le bouton Gamma sur la page du bon (gamma.js) et affichée sur chaque ligne – fait par Saïd
// v6.62 : bons de commande – date de commande validée sur chaque ligne (fiche > étape Gamma > date du bon ≈), ordre chronologique écran + exports – fait par Saïd
// v6.61 : bons de commande – filtres période (jour, hier, semaine, semaine dernière, mois, du…au), date du bon ou de validation, ville, cité, validés / en attente / tous, recherche – fait par Saïd
// v6.85 : VTE faite = bon de commande dans Gamma (diagam.js) + cache evolud-v685 – fait par Saïd
// v6.60.1 : bons validés client = bon Gamma sans étape « Attente validation de commande TCE / chiffrage MOE » (0 bon trouvé en v6.60) – fait par Saïd
// v6.60 : bons de commande – extraction des seuls bons validés par le client et lignes avec valeur ; Soffite placo en ml = « gaine technique d'angle non démontable » du BdC (VTE + réel ↔ BdC) – fait par Saïd
// v6.58 : 📈 Graphes – bouton « 📂 Charger le planning Excel » (lecture directe du .xlsx), planning = référence pour date VTE et MEXT – fait par Saïd
// v6.57 : 📈 Graphes – bouquet moyen VTE/VTS sans estimation (bon de commande Gamma, sinon montant commande ; sans BdC = exclu et listé) – fait par Saïd
// v6.41 : 🧰 Options, doublons masqués, Relances, Rapport de la semaine – fait par Saïd
// v6.40 : VTE assistée (logements similaires + saisie rapide) – fait par Saïd
// v6.39 : locataire Gamma dans la fiche VTE + nouveautés Gamma – fait par Saïd
// v6.37 : écran 🏁 VTS faites / à faire (projection) – fait par Saïd
// v6.36 : plus aucune mention ERBM dans Évolud (bouton ERBM retiré) – fait par Saïd
// v6.35 : diags amiante récupérés par le bouton Gamma (gdiag.js + diagcore.js) – fait par Saïd
// v6.34 : diagam.js + Infos Dossiers (trappes 30x30, murs froids) – fait par Saïd
// v6.33 : diagam.js + analyse amiante par tâche (fait par Saïd)
// v6.25 : + diagam.js (☢️ diags amiante). Insère guide.js, scen.js, logi.js et diagam.js (bouton Logistique) avant </body> (une seule fois chacun)
function addTuto(r) {
  const ct = r.headers.get('content-type') || '';
  if (ct && !ct.includes('html')) return r;
  return r.text().then(t => {
    ['guide.js', 'scen.js', 'logi.js', 'diagam.js', 'dtu.js', 'cite3d.js', 'realise.js', 'scenreel.js', 'heures.js', 'planlive.js', 'bpuscen.js'].forEach(f => { if (!t.includes(f)) t = t.includes('</body>') ? t.replace('</body>', '<script src="' + f + '"></script></body>') : t + '<script src="' + f + '"></script>'; });   // v5.25.9 : + comparatif scénarios
    const h = new Headers(r.headers); h.set('content-type', 'text/html; charset=utf-8'); h.delete('content-length');
    return new Response(t, { status: 200, headers: h });
  });
}
// v6.86 : 📘 Réponse DTU (dtu.js) – question chantier → réponse instantanée hors ligne avec référence DTU / norme / article + vérificateurs chiffrés + cache evolud-v686 – fait par Saïd
// v6.87 : ⚖️ Scénarios – carte CCAG art. 15 selon le type de marché (5 % forfait · 20 % prix unitaires · minimum en accord-cadre à bons de commande · hors CCAG), plus de conclusion automatique ; courrier de réserve adapté (scen.js) + cache evolud-v687 – fait par Saïd
// v6.88 : bouton Gamma → Évolud – délai maxi 90 s par paquet (fin du blocage « 32 / 78 »), nouvel essai affiché, écran maintenu allumé (gamma.js) + cache evolud-v688 – fait par Saïd
// v6.89 : 🏙️ Cité en 3D (cite3d.js : moteur 3D maison sur canvas, lecture seule, hors ligne ; bouton 🏙️ à côté de Synchro ou #/cite3d) + cache evolud-v689 – fait par Saïd
// v6.90 : 📊 Réalisé jour par jour (realise.js, lecture seule) – tâches faites par prestation à l'instant T, aujourd'hui / hier / 7 j / mois, jour par jour, filtre entreprise, export Excel + cache evolud-v690 – fait par Saïd
// v6.91 : plus de « 1 en attente » permanent (signal de connexion envoyé avec la synchro), fausses « Nouvelles données » supprimées, boucles allégées – fait par Saïd
// v6.92 : 🎯 Scénarios réels (scenreel.js) + répartition par entreprise BBNE/GDS/ISOWECK avec filtre + cache evolud-v693 – fait par Saïd
// v6.93 : bouton Gamma plus rapide (6 pages en parallèle) – fait par Saïd
// v6.94 : 🎯 lit maintenant les données Gamma en mémoire de l'appli (chercheWindow, comme le module Scénarios) → fini le « Aucune donnée » sur iPhone après synchro + cache evolud-v694 – fait par Saïd
// v6.95 : envoi vers Évolud plus rapide – paquets ~100 Ko / 40 morceaux (avant 60 Ko / 25) → moitié moins de paquets, toujours UN PAR UN (pas de parallèle) + cache evolud-v695 – fait par Saïd
