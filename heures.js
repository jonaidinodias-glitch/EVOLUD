/* Évolud Chantier – 🤝 Heures d'insertion · conçu et développé par Saïd OUFQIR – fait par Saïd
   Module autonome (non chiffré) : suivi des heures d'insertion (clause sociale) pour BBNE,
   les co-traitants (GDS, ISOWECK) et les sous-traitants.
   - Objectif global du marché + objectif par entreprise, dates de début / fin, pénalité €/h
   - Personnes en insertion (structure ETTI / GEIQ / EI / ACI / embauche directe, contrat, public, entrée / sortie)
   - Saisie des heures : une ligne, ou la SEMAINE entière d'un coup (toutes les personnes actives)
   - Tableau de bord : réalisé / objectif, objectif à date (prorata temps), avance / retard,
     rythme nécessaire, projection fin de chantier, pénalité estimée, par entreprise et mois par mois
   - Export Excel (.csv), import .csv d'heures (relevés ETTI / facilitateur), sauvegarde / restauration .json
   Données gardées sur l'appareil (localStorage) ET partagées avec l'équipe par le serveur Évolud
   (action « insertion », onglet « Insertion » du Google Sheet – Code.gs v5.7). Secours : sauvegarde .json.
   API : window.EvoludInsertion.open()  ·  lien direct : #/insertion
*/
(function () {
  'use strict';
  if (window.EvoludInsertion) return;
  var VERSION = 'insertion-1.1';
  var KEY = 'evolud_insertion_v1';
  var root = null, VUE = 'bord';
  var F = { ent: 'Toutes', mois: '', q: '' };

  /* ---------- outils ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); }
  function num(s) { if (s == null || s === '') return NaN; if (typeof s === 'number') return s; s = String(s).replace(/[h€\s\u00a0\u202f]/gi, ''); if (s.indexOf(',') >= 0) s = s.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); return s === '' ? NaN : parseFloat(s); }
  function hh(n) { n = isFinite(n) ? n : 0; return (Math.round(n * 10) / 10).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' h'; }
  function eur(n) { return (isFinite(n) ? n : 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }); }
  function pct(a, b) { return b > 0 ? Math.round(a / b * 100) : 0; }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function auj() { return iso(new Date()); }
  function dt(s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function lundi(s) { var d = dt(s) || new Date(); var j = (d.getDay() + 6) % 7; d.setDate(d.getDate() - j); return iso(d); }
  function frDate(s) { var d = dt(s); return d ? pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() : ''; }
  function moisDe(s) { return String(s || '').slice(0, 7); }
  var MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function moisLib(m) { var p = /^(\d{4})-(\d{2})$/.exec(m || ''); return p ? MOIS[+p[2] - 1] + ' ' + p[1].slice(2) : m; }
  // date lue dans un .csv : 2026-12-15, 15/12/2026, 15/12/26
  function lireDate(v) {
    v = String(v || '').trim(); var m;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v))) return m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]);
    if ((m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/.exec(v))) { var y = +m[3]; if (y < 100) y += 2000; return y + '-' + pad(+m[2]) + '-' + pad(+m[1]); }
    return '';
  }

  /* ---------- données ---------- */
  var LISTES = {
    type: ['Mandataire', 'Co-traitant', 'Sous-traitant'],
    structure: ['ETTI (intérim d\'insertion)', 'GEIQ', 'EI (entreprise d\'insertion)', 'ACI', 'Embauche directe', 'Autre'],
    contrat: ['Mise à disposition (intérim)', 'CDDI', 'Contrat de professionnalisation', 'Apprentissage', 'CDD', 'CDI', 'Autre'],
    pub: ['Demandeur d\'emploi longue durée', 'Allocataire RSA / ASS', 'Jeune -26 ans sans qualification', 'Travailleur handicapé (RQTH)', 'Senior +50 ans', 'Résident QPV', 'Autre public prioritaire']
  };
  function defaut() {
    return {
      v: 1,
      conf: { objectif: 0, debut: '', fin: '', penalite: 0, chantier: 'Évolud' },
      ents: [
        { id: 'bbne', nom: 'BBNE', type: 'Mandataire', objectif: 0 },
        { id: 'gds', nom: 'GDS', type: 'Co-traitant', objectif: 0 },
        { id: 'isoweck', nom: 'ISOWECK', type: 'Co-traitant', objectif: 0 }
      ],
      pers: [], heures: [], maj: ''
    };
  }
  var D = null;
  function charge() {
    try { var t = localStorage.getItem(KEY); D = t ? JSON.parse(t) : defaut(); } catch (e) { D = defaut(); }
    var d0 = defaut();
    D.conf = Object.assign(d0.conf, D.conf || {});
    D.ents = Array.isArray(D.ents) ? D.ents : d0.ents;
    D.pers = Array.isArray(D.pers) ? D.pers : [];
    D.heures = Array.isArray(D.heures) ? D.heures : [];
    D.sync = Object.assign({ since: 0, dirty: {}, tomb: {}, conf: {}, last: 0, err: '' }, D.sync || {});
    SNAP = photo();
    return D;
  }
  function sauve(sansSync) {
    D.maj = new Date().toISOString();
    if (!sansSync) marque();
    try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { toast('⚠️ Enregistrement impossible sur cet appareil (mémoire pleine ?)'); return false; }
    if (!sansSync) planSync(1500);
    return true;
  }

  /* ---------- synchro équipe (serveur Évolud, action « insertion » – Code.gs v5.7) ----------
     Chaque élément = un enregistrement : C:conf (paramètres), E:<id> (entreprise), P:<id> (personne), H:<id> (heures).
     Les changements sont repérés tout seuls à chaque enregistrement (comparaison avec l'état précédent) ;
     une suppression part comme « supprimé » pour disparaître aussi chez les collègues. Le plus récent gagne. */
  var SNAP = {}, SYNC = { en: false, encore: false, t: null };
  function elements() {
    var o = { 'C:conf': D.conf };
    D.ents.forEach(function (e) { o['E:' + e.id] = e; });
    D.pers.forEach(function (p) { o['P:' + p.id] = p; });
    D.heures.forEach(function (x) { o['H:' + x.id] = x; });
    return o;
  }
  function sansU(o) { var c = {}; for (var k in o) if (k !== 'u') c[k] = o[k]; return JSON.stringify(c); }
  function photo() { var o = elements(), s = {}; for (var k in o) s[k] = sansU(o[k]); return s; }
  function marque() {
    var o = elements(), now = Date.now(), cur = {};
    for (var k in o) { var j = sansU(o[k]); if (SNAP[k] !== j) { o[k].u = now; D.sync.dirty[k] = 1; delete D.sync.tomb[k]; } cur[k] = j; }
    for (var k2 in SNAP) if (!(k2 in cur)) { D.sync.tomb[k2] = now; D.sync.dirty[k2] = 1; }
    SNAP = cur;
  }
  function detecte() {
    var out = {}, vus = [];
    function take(o) {
      var ks = Object.keys(o), url = null, i, k, v;
      for (i = 0; i < ks.length; i++) { v = o[ks[i]]; if (typeof v === 'string' && /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/.test(v)) url = v; }
      if (url) { if (!out.u) out.u = url; for (i = 0; i < ks.length; i++) { k = ks[i]; v = o[k]; if (typeof v !== 'string') continue; if (/^(t|token|cle|clé|key|cleChantier)$/i.test(k) && !out.t) out.t = v; if (/^(d|device|deviceId|appareil|dev)$/i.test(k) && !out.d) out.d = v; if (/^(n|user|nom|userName|utilisateur)$/i.test(k) && !out.n) out.n = v; } }
      for (i = 0; i < ks.length; i++) { k = ks[i]; v = o[k]; if (typeof v !== 'string' || v.length > 120) continue; if (/^(token|cle|clé|cleChantier)$/i.test(k) && !out.t) out.t = v; if (/^(device|deviceId|appareil)$/i.test(k) && !out.d) out.d = v; }
    }
    function visit(o, d) {
      if (o == null || d > 6) return;
      if (typeof o === 'string') { if (!out.u) { var m = o.match(/https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/); if (m) out.u = m[0]; } if (o.length < 300000 && (o[0] === '{' || o[0] === '[')) { try { visit(JSON.parse(o), d + 1); } catch (e) { } } return; }
      if (typeof o !== 'object' || vus.indexOf(o) >= 0) return; vus.push(o); try { take(o); } catch (e) { }
      var n = 0; for (var k in o) { if (++n > 400) break; visit(o[k], d + 1); }
    }
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k === 'evolud_k' || k === KEY) continue; var v = localStorage.getItem(k); if (/token|cle|clé/i.test(k) && v && v.length < 120 && !out.t && v[0] !== '{') out.t = v; if (/device|appareil/i.test(k) && v && v.length < 120 && !out.d && v[0] !== '{') out.d = v; visit(v, 0); } } catch (e) { }
    try { if (window.__EVG) visit(window.__EVG, 0); } catch (e) { }
    return out;
  }
  function connexion() {
    var c = D.sync.conf || {}, d = (c.u && c.t) ? {} : detecte();
    if (!c.d && !d.d) { c.d = 'INS-' + uid().toUpperCase(); D.sync.conf = c; }
    return { u: c.u || d.u || '', t: c.t || d.t || '', d: c.d || d.d || '', n: c.n || d.n || '', auto: !(c.u && c.t) };
  }
  function planSync(ms) { clearTimeout(SYNC.t); SYNC.t = setTimeout(synchro, ms || 1500); }
  function etat(txt, err) { D.sync.err = err ? txt : ''; var e = root && root.querySelector('.ehi-sy'); if (e) { e.textContent = txt; e.style.color = err ? '#ffd2d2' : '#cfe0ff'; } }
  function synchro(manuel) {
    if (SYNC.en) { SYNC.encore = true; return Promise.resolve(); }
    var c = connexion();
    if (!c.u || !c.t) { etat('hors ligne équipe', false); if (manuel) toast('Serveur Évolud non trouvé sur cet appareil : renseigne l\'adresse et la clé dans Paramètres → Synchro équipe'); return Promise.resolve(); }
    if (!navigator.onLine) { etat('pas de réseau', false); return Promise.resolve(); }
    var cles = Object.keys(D.sync.dirty), o = elements(), recs = cles.map(function (k) {
      if (D.sync.tomb[k] && !o[k]) return { c: 'insertion', id: k, updatedAt: D.sync.tomb[k], data: { id: k, k: k, deleted: true, updatedAt: D.sync.tomb[k] } };
      var x = o[k]; if (!x) return null; var d = JSON.parse(JSON.stringify(x)); d.updatedAt = x.u || Date.now();
      if (k.charAt(0) === 'H') { var p = per(x.pers), e = ent(x.ent); d.pNom = p ? p.nom : ''; d.eNom = e ? e.nom : ''; }
      if (k.charAt(0) === 'P') { var e2 = ent(x.ent); d.eNom = e2 ? e2.nom : ''; }
      d.by = c.n || ''; d.k = k; return { c: 'insertion', id: k, updatedAt: d.updatedAt, data: d };
    }).filter(Boolean);
    SYNC.en = true; etat('synchro…', false);
    return fetch(c.u, { method: 'POST', body: JSON.stringify({ token: c.t, device: c.d, user: (c.n ? c.n + ' ' : '') + '(insertion)', action: 'insertion', since: D.sync.since || 0, records: recs }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok) throw new Error((j && j.error) || 'réponse vide');
        cles.forEach(function (k) { delete D.sync.dirty[k]; });
        var n = recoit(j.records || []);
        D.sync.since = j.now || D.sync.since; D.sync.last = Date.now();
        SNAP = photo(); sauve(true);
        etat('✓ équipe ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }), false);
        if (n && root && root.classList.contains('open')) render();
        if (manuel) toast('✔ Synchro équipe faite' + (n ? ' · ' + n + ' changement(s) reçu(s)' : ''));
      })
      .catch(function (e) {
        var m = String((e && e.message) || e);
        if (/action inconnue/i.test(m)) m = 'serveur à mettre à jour (Code.gs v5.7)';
        etat('⚠ ' + m, true); if (manuel) toast('⚠️ Synchro équipe : ' + m);
        try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (x) { }
      })
      .then(function () { SYNC.en = false; if (SYNC.encore) { SYNC.encore = false; planSync(800); } });
  }
  function recoit(recs) {
    var n = 0;
    recs.forEach(function (r) {
      if (!r || r.c !== 'insertion' || !r.id) return;
      var k = String(r.id), d = r.data || {}, t = +r.updatedAt || +d.updatedAt || 0, typ = k.charAt(0), id = k.slice(2);
      var liste = typ === 'E' ? D.ents : typ === 'P' ? D.pers : typ === 'H' ? D.heures : null;
      var loc = typ === 'C' ? D.conf : liste ? liste.filter(function (x) { return x.id === id; })[0] : null;
      if (D.sync.dirty[k] && loc && (loc.u || 0) > t) return;              // ma modif est plus récente : elle partira
      if (D.sync.tomb[k] && D.sync.tomb[k] >= t) return;                    // supprimé ici après
      if (d.deleted) { if (liste && loc && (loc.u || 0) <= t) { liste.splice(liste.indexOf(loc), 1); n++; } D.sync.tomb[k] = t; delete D.sync.dirty[k]; return; }
      if (loc && (loc.u || 0) >= t) return;
      var o = {}; for (var x in d) if (['updatedAt', 'by', 'pNom', 'eNom', 'deleted', 'k'].indexOf(x) < 0) o[x] = d[x];
      o.u = t; if (typ !== 'C') o.id = id;
      if (typ === 'C') { D.conf = Object.assign(defaut().conf, o); n++; }
      else if (liste) { if (loc) liste[liste.indexOf(loc)] = o; else liste.push(o); n++; }
      delete D.sync.dirty[k];
    });
    return n;
  }
  function ent(id) { for (var i = 0; i < D.ents.length; i++) if (D.ents[i].id === id) return D.ents[i]; return null; }
  function per(id) { for (var i = 0; i < D.pers.length; i++) if (D.pers[i].id === id) return D.pers[i]; return null; }
  function entParNom(nom) { var n = norm(nom); if (!n) return null; for (var i = 0; i < D.ents.length; i++) if (norm(D.ents[i].nom) === n) return D.ents[i]; return null; }
  function perParNom(nom) { var n = norm(nom); if (!n) return null; for (var i = 0; i < D.pers.length; i++) if (norm(D.pers[i].nom) === n) return D.pers[i]; return null; }
  function actif(p, jour) { jour = jour || auj(); return (!p.entree || p.entree <= jour) && (!p.sortie || p.sortie >= jour); }

  /* ---------- calculs ---------- */
  // part du temps écoulé entre début et fin (0 → 1) à la date donnée
  function avancementTemps(jour) {
    var a = dt(D.conf.debut), b = dt(D.conf.fin), j = dt(jour || auj());
    if (!a || !b || b <= a) return null;
    return Math.max(0, Math.min(1, (j - a) / (b - a)));
  }
  function moisRestants() {
    var b = dt(D.conf.fin), j = new Date(); if (!b) return null;
    var m = (b - j) / (1000 * 3600 * 24 * 30.44); return Math.max(0, m);
  }
  function calc() {
    var r = { tot: 0, val: 0, parEnt: {}, parMois: {}, parPers: {}, mois: [] };
    D.ents.forEach(function (e) { r.parEnt[e.id] = { h: 0, val: 0, pers: {} }; });
    D.heures.forEach(function (x) {
      var h = +x.h || 0; if (!h) return;
      r.tot += h; if (x.statut === 'validée') r.val += h;
      if (!r.parEnt[x.ent]) r.parEnt[x.ent] = { h: 0, val: 0, pers: {} };
      r.parEnt[x.ent].h += h; if (x.statut === 'validée') r.parEnt[x.ent].val += h;
      if (x.pers) r.parEnt[x.ent].pers[x.pers] = 1;
      var m = moisDe(x.date); if (!r.parMois[m]) r.parMois[m] = { tot: 0 }; r.parMois[m].tot += h; r.parMois[m][x.ent] = (r.parMois[m][x.ent] || 0) + h;
      if (x.pers) { r.parPers[x.pers] = r.parPers[x.pers] || { h: 0, der: '' }; r.parPers[x.pers].h += h; if (x.date > r.parPers[x.pers].der) r.parPers[x.pers].der = x.date; }
    });
    r.mois = Object.keys(r.parMois).filter(Boolean).sort();
    var obj = +D.conf.objectif || 0;
    if (!obj) D.ents.forEach(function (e) { obj += +e.objectif || 0; });
    r.obj = obj;
    var t = avancementTemps(); r.tps = t;
    r.objDate = t == null ? null : obj * t;
    r.ecart = r.objDate == null ? null : r.tot - r.objDate;
    var mr = moisRestants(); r.moisRest = mr;
    r.reste = Math.max(0, obj - r.tot);
    r.rythme = (mr && mr > 0.05) ? r.reste / mr : null;
    // projection au rythme moyen depuis le début (ou depuis la 1re heure saisie)
    var a = dt(D.conf.debut) || (r.mois.length ? dt(r.mois[0] + '-01') : null), b = dt(D.conf.fin), j = new Date();
    if (a && b && b > a && j > a) { var ecoule = (Math.min(j, b) - a), total = (b - a); r.proj = ecoule > 0 ? r.tot * total / ecoule : null; } else r.proj = null;
    r.penal = (D.conf.penalite > 0 && r.proj != null && r.proj < obj) ? (obj - r.proj) * D.conf.penalite : 0;
    return r;
  }

  /* ---------- styles ---------- */
  function styles() {
    if (document.getElementById('ehi-css')) return;
    var s = document.createElement('style'); s.id = 'ehi-css';
    s.textContent = [
      '.ehi-fab{position:fixed;left:max(14px,env(safe-area-inset-left));bottom:calc(318px + env(safe-area-inset-bottom));z-index:2147483000;width:50px;height:50px;border-radius:50%;border:0;background:#2e7d32;color:#fff;font:700 22px/50px system-ui,-apple-system,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.25);cursor:pointer}',
      '.ehi{position:fixed;inset:0;z-index:2147483100;background:#eef1f6;color:#1d2433;font:15px/1.4 -apple-system,"Segoe UI",Roboto,sans-serif;overflow:auto;display:none;-webkit-overflow-scrolling:touch}.ehi.open{display:block}',
      '.ehi-top{position:sticky;top:0;z-index:3;background:#1F3864;color:#fff;padding:calc(10px + env(safe-area-inset-top)) 12px 10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.ehi-top h1{font-size:17px;margin:0;flex:1;white-space:nowrap}',
      '.ehi-b{background:rgba(255,255,255,.16);color:#fff;border:0;border-radius:9px;padding:8px 11px;font-size:14px;cursor:pointer}.ehi-b.p{background:#2e7d32}',
      '.ehi-tabs{position:sticky;top:calc(56px + env(safe-area-inset-top));z-index:2;display:flex;gap:6px;overflow-x:auto;padding:8px 12px;background:#eef1f6;border-bottom:1px solid #dde3ee}',
      '.ehi-tabs button{flex:0 0 auto;border:0;border-radius:20px;padding:8px 13px;background:#fff;color:#1F3864;font:600 14px system-ui,-apple-system,sans-serif;cursor:pointer}.ehi-tabs button.on{background:#1F3864;color:#fff}',
      '.ehi-m{max-width:1100px;margin:0 auto;padding:12px 12px calc(120px + env(safe-area-inset-bottom))}',
      '.ehi-k{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-bottom:12px}',
      '.ehi-kpi{background:#fff;border-radius:14px;padding:12px;box-shadow:0 1px 3px rgba(0,0,0,.06)}.ehi-kpi .v{font-size:23px;font-weight:800;color:#1F3864}.ehi-kpi .l{color:#5a6478;font-size:12px;margin-top:4px}.ehi-kpi.r .v{color:#C00000}.ehi-kpi.g .v{color:#2e7d32}.ehi-kpi.o .v{color:#E26B0A}',
      '.ehi-c{background:#fff;border-radius:14px;padding:12px;margin-bottom:12px;box-shadow:0 1px 3px rgba(0,0,0,.06);overflow-x:auto}.ehi-c h2{font-size:16px;margin:0 0 10px;color:#1F3864}',
      '.ehi-t{width:100%;border-collapse:collapse;font-size:14px}.ehi-t th{text-align:right;color:#5a6478;font-weight:600;padding:6px;border-bottom:1px solid #e1e6ef;white-space:nowrap}.ehi-t th:first-child,.ehi-t td:first-child{text-align:left}.ehi-t td{text-align:right;padding:7px 6px;border-bottom:1px solid #f0f2f7;white-space:nowrap}.ehi-t tfoot td{font-weight:800;border-top:2px solid #1F3864}',
      '.ehi-bar{height:9px;border-radius:5px;background:#eef1f6;overflow:hidden;min-width:70px;position:relative}.ehi-bar i{display:block;height:100%;background:linear-gradient(90deg,#2F5597,#4fe3d6)}.ehi-bar s{position:absolute;top:-2px;bottom:-2px;width:2px;background:#E26B0A}',
      '.ehi-f{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;align-items:flex-end}.ehi-f label{display:flex;flex-direction:column;font-size:12px;color:#5a6478;font-weight:600;gap:3px;flex:1 1 140px}',
      '.ehi input,.ehi select{font:15px system-ui,-apple-system,sans-serif;padding:9px 10px;border:1px solid #cdd5e3;border-radius:10px;background:#fff;color:#1d2433;width:100%;box-sizing:border-box}',
      '.ehi-btn{border:0;border-radius:10px;padding:10px 14px;font:650 14px system-ui,-apple-system,sans-serif;background:#2F5597;color:#fff;cursor:pointer}.ehi-btn.v{background:#2e7d32}.ehi-btn.s{background:#e7edf7;color:#1F3864}.ehi-btn.r{background:#fde0e0;color:#C00000}.ehi-btn.sm{padding:6px 9px;font-size:13px}',
      '.ehi-tag{display:inline-block;padding:2px 8px;border-radius:20px;font-size:12px;font-weight:600}.ehi-tag.ok{background:#e2efda;color:#2e7d32}.ehi-tag.ko{background:#fff2cc;color:#9a6a00}.ehi-tag.no{background:#eceff4;color:#5a6478}',
      '.ehi-vide{background:#fff;border-radius:14px;padding:18px;text-align:center;color:#5a6478;margin-bottom:12px}',
      '.ehi-note{color:#8a93a6;font-size:12px;margin:8px 0 0}',
      '.ehi-al{border-radius:12px;padding:10px 12px;margin-bottom:12px;font-size:14px}.ehi-al.r{background:#fde0e0;color:#8b0000}.ehi-al.g{background:#e2efda;color:#1e5a22}.ehi-al.o{background:#fff2cc;color:#7a5200}',
      '.ehi-ts{position:fixed;left:50%;bottom:calc(90px + env(safe-area-inset-bottom));transform:translateX(-50%);background:#1F3864;color:#fff;padding:10px 16px;border-radius:10px;font-size:14px;display:none;z-index:2147483300;max-width:90vw;text-align:center;font:15px/1.35 -apple-system,"Segoe UI",Roboto,sans-serif}',
      '.ehi-sem td input{width:80px;text-align:right}'
    ].join('');
    document.head.appendChild(s);
  }
  function toast(t) { var e = document.getElementById('ehi-ts'); if (!e) { e = document.createElement('div'); e.id = 'ehi-ts'; e.className = 'ehi-ts'; document.body.appendChild(e); } e.textContent = t; e.style.display = 'block'; clearTimeout(e._t); e._t = setTimeout(function () { e.style.display = 'none'; }, 3200); }
  function telecharge(nom, contenu, type) {
    var b = new Blob([contenu], { type: type || 'text/csv;charset=utf-8' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = nom; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  function csv(lignes) { return '\ufeff' + lignes.map(function (l) { return l.map(function (v) { v = String(v == null ? '' : v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(';'); }).join('\r\n'); }
  function parseCSV(t) {
    t = String(t || '').replace(/^\ufeff/, '');
    var l1 = t.split('\n')[0] || '', sep = (l1.split(';').length >= l1.split(',').length) ? ';' : (l1.indexOf('\t') >= 0 ? '\t' : ',');
    if (l1.indexOf('\t') >= 0 && l1.split('\t').length > l1.split(sep).length) sep = '\t';
    var rows = [], row = [], f = '', q = false, i = 0;
    while (i < t.length) {
      var c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else { if (c === '"') q = true; else if (c === sep) { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
      i++;
    }
    if (f.length || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return x && x.trim(); }); });
  }
  function opts(liste, val, vide) { return (vide ? '<option value="">' + esc(vide) + '</option>' : '') + liste.map(function (o) { var v = typeof o === 'string' ? o : o.v, l = typeof o === 'string' ? o : o.l; return '<option value="' + esc(v) + '"' + (v === val ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join(''); }
  function entOpts(val, vide) { return opts(D.ents.map(function (e) { return { v: e.id, l: e.nom + ' (' + e.type + ')' }; }), val, vide); }
  function persOpts(val, vide, seulsActifs) { return opts(D.pers.filter(function (p) { return !seulsActifs || actif(p) || p.id === val; }).sort(function (a, b) { return a.nom.localeCompare(b.nom); }).map(function (p) { var e = ent(p.ent); return { v: p.id, l: p.nom + (e ? ' – ' + e.nom : '') }; }), val, vide); }

  /* ---------- rendu ---------- */
  function render() {
    if (!root) return;
    root.querySelectorAll('.ehi-tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === VUE); });
    var m = root.querySelector('.ehi-m');
    var h = VUE === 'bord' ? vBord() : VUE === 'saisie' ? vSaisie() : VUE === 'pers' ? vPers() : VUE === 'ents' ? vEnts() : vParam();
    m.innerHTML = h + '<p style="text-align:center;color:#8a93a6;font-size:12px">Suivi des heures d\'insertion · ' + VERSION + ' · conçu et développé par Saïd OUFQIR</p>';
  }

  function vBord() {
    var r = calc(), h = '';
    if (!r.obj) h += '<div class="ehi-al o">⚙️ Renseigne l\'<b>objectif d\'heures</b> du marché (onglet <b>Paramètres</b>) ou par entreprise (onglet <b>Entreprises</b>) pour voir l\'avancement et le retard.</div>';
    if (r.obj && r.ecart != null) {
      if (r.ecart < 0) h += '<div class="ehi-al r">⚠️ <b>Retard de ' + hh(-r.ecart) + '</b> par rapport à l\'objectif à date (' + hh(r.objDate) + ' attendues au ' + frDate(auj()) + ').' + (r.rythme != null ? ' Il faut <b>' + hh(r.rythme) + ' par mois</b> jusqu\'à la fin.' : '') + '</div>';
      else h += '<div class="ehi-al g">✅ <b>En avance de ' + hh(r.ecart) + '</b> sur l\'objectif à date (' + hh(r.objDate) + ').</div>';
    }
    var k = [
      [hh(r.tot), 'Heures réalisées', ''],
      [r.obj ? hh(r.obj) : '—', 'Objectif du marché', ''],
      [r.obj ? pct(r.tot, r.obj) + ' %' : '—', 'Avancement', r.obj && r.tot >= r.obj ? 'g' : ''],
      [r.obj ? hh(r.reste) : '—', 'Reste à faire', r.reste > 0 ? 'o' : 'g'],
      [r.objDate != null ? hh(r.objDate) : '—', 'Objectif à date (prorata temps)', ''],
      [r.ecart != null ? (r.ecart >= 0 ? '+' : '−') + hh(Math.abs(r.ecart)) : '—', 'Avance / retard', r.ecart == null ? '' : r.ecart >= 0 ? 'g' : 'r'],
      [r.rythme != null ? hh(r.rythme) : '—', 'Rythme nécessaire / mois', ''],
      [r.proj != null ? hh(r.proj) : '—', 'Projection fin (rythme actuel)', r.proj != null && r.obj && r.proj < r.obj ? 'r' : 'g'],
      [hh(r.val), 'Validées par le facilitateur', ''],
      [String(D.pers.filter(function (p) { return actif(p); }).length), 'Personnes actives', '']
    ];
    if (D.conf.penalite > 0) k.push([eur(r.penal), 'Pénalité estimée si rythme inchangé', r.penal > 0 ? 'r' : 'g']);
    h += '<div class="ehi-k">' + k.map(function (x) { return '<div class="ehi-kpi ' + x[2] + '"><div class="v">' + x[0] + '</div><div class="l">' + x[1] + '</div></div>'; }).join('') + '</div>';

    // par entreprise
    var t = r.tps;
    h += '<div class="ehi-c"><h2>Par entreprise</h2><table class="ehi-t"><thead><tr><th>Entreprise</th><th>Objectif</th><th>Réalisé</th><th>%</th><th>À date</th><th>Écart</th><th>Reste</th><th>Pers.</th><th style="width:22%">Avancement</th></tr></thead><tbody>';
    var tot = { o: 0, h: 0, d: 0, p: 0 };
    D.ents.forEach(function (e) {
      var x = r.parEnt[e.id] || { h: 0, pers: {} }, o = +e.objectif || 0, ad = (t != null && o) ? o * t : null, ec = ad != null ? x.h - ad : null, np = Object.keys(x.pers).length;
      tot.o += o; tot.h += x.h; if (ad != null) tot.d += ad; tot.p += np;
      var w = o ? Math.min(100, x.h / o * 100) : 0, ws = (o && t != null) ? Math.min(100, t * 100) : null;
      h += '<tr><td><b>' + esc(e.nom) + '</b> <span class="ehi-tag no">' + esc(e.type) + '</span></td><td>' + (o ? hh(o) : '—') + '</td><td><b>' + hh(x.h) + '</b></td><td>' + (o ? pct(x.h, o) + ' %' : '—') + '</td><td>' + (ad != null ? hh(ad) : '—') + '</td><td style="color:' + (ec == null ? '#5a6478' : ec >= 0 ? '#2e7d32' : '#C00000') + '">' + (ec == null ? '—' : (ec >= 0 ? '+' : '−') + hh(Math.abs(ec))) + '</td><td>' + (o ? hh(Math.max(0, o - x.h)) : '—') + '</td><td>' + np + '</td><td><div class="ehi-bar"><i style="width:' + w.toFixed(0) + '%"></i>' + (ws != null ? '<s style="left:' + ws.toFixed(0) + '%"></s>' : '') + '</div></td></tr>';
    });
    // heures rattachées à une entreprise supprimée
    Object.keys(r.parEnt).forEach(function (id) { if (!ent(id) && r.parEnt[id].h) { tot.h += r.parEnt[id].h; h += '<tr><td><i>Entreprise supprimée</i></td><td>—</td><td>' + hh(r.parEnt[id].h) + '</td><td colspan="6"></td></tr>'; } });
    h += '</tbody><tfoot><tr><td>Total</td><td>' + (tot.o ? hh(tot.o) : '—') + '</td><td>' + hh(tot.h) + '</td><td>' + (tot.o ? pct(tot.h, tot.o) + ' %' : '—') + '</td><td>' + (t != null && tot.o ? hh(tot.d) : '—') + '</td><td></td><td>' + (tot.o ? hh(Math.max(0, tot.o - tot.h)) : '—') + '</td><td>' + tot.p + '</td><td></td></tr></tfoot></table>';
    if (D.conf.objectif && tot.o && Math.abs(tot.o - D.conf.objectif) > 0.5) h += '<p class="ehi-note">⚠️ La somme des objectifs par entreprise (' + hh(tot.o) + ') ne correspond pas à l\'objectif du marché (' + hh(D.conf.objectif) + ').</p>';
    h += '<p class="ehi-note">Trait orange = objectif à date au prorata du temps (' + (D.conf.debut && D.conf.fin ? frDate(D.conf.debut) + ' → ' + frDate(D.conf.fin) : 'dates à renseigner dans Paramètres') + ').</p></div>';

    // mois par mois
    if (r.mois.length) {
      var ms = r.mois.slice(-12), cumul = 0;
      r.mois.forEach(function (m) { if (ms.indexOf(m) < 0) cumul += r.parMois[m].tot; });
      var mx = Math.max.apply(null, ms.map(function (m) { return r.parMois[m].tot; }).concat([1]));
      h += '<div class="ehi-c"><h2>Mois par mois' + (r.mois.length > 12 ? ' (12 derniers)' : '') + '</h2><table class="ehi-t"><thead><tr><th>Mois</th>' + D.ents.map(function (e) { return '<th>' + esc(e.nom) + '</th>'; }).join('') + '<th>Total</th><th>Cumul</th><th style="width:18%"></th></tr></thead><tbody>';
      ms.forEach(function (m) {
        var x = r.parMois[m]; cumul += x.tot;
        h += '<tr><td><b>' + moisLib(m) + '</b></td>' + D.ents.map(function (e) { return '<td>' + (x[e.id] ? hh(x[e.id]) : '<span style="color:#c0c6d2">—</span>') + '</td>'; }).join('') + '<td><b>' + hh(x.tot) + '</b></td><td>' + hh(cumul) + '</td><td><div class="ehi-bar"><i style="width:' + (x.tot / mx * 100).toFixed(0) + '%"></i></div></td></tr>';
      });
      h += '</tbody></table></div>';
    }

    // personnes
    var pp = D.pers.slice().sort(function (a, b) { return ((r.parPers[b.id] || {}).h || 0) - ((r.parPers[a.id] || {}).h || 0); });
    if (pp.length) {
      h += '<div class="ehi-c"><h2>Heures par personne</h2><table class="ehi-t"><thead><tr><th>Personne</th><th>Entreprise</th><th>Structure</th><th>Heures</th><th>Dernière saisie</th><th>État</th></tr></thead><tbody>';
      pp.forEach(function (p) {
        var x = r.parPers[p.id] || { h: 0, der: '' }, e = ent(p.ent), a = actif(p);
        h += '<tr><td><b>' + esc(p.nom) + '</b></td><td style="text-align:left">' + esc(e ? e.nom : '—') + '</td><td style="text-align:left">' + esc(p.structure || '') + '</td><td><b>' + hh(x.h) + '</b></td><td>' + (x.der ? frDate(x.der) : '—') + '</td><td>' + (a ? '<span class="ehi-tag ok">active</span>' : '<span class="ehi-tag no">sortie</span>') + (p.eligible ? ' <span class="ehi-tag ok">éligibilité ✔</span>' : ' <span class="ehi-tag ko">éligibilité ?</span>') + '</td></tr>';
      });
      h += '</tbody></table></div>';
    }
    if (!D.heures.length) h += '<div class="ehi-vide"><p><b>Aucune heure saisie pour l\'instant.</b></p><p>1. Onglet <b>Personnes</b> : ajoute les personnes en insertion.<br>2. Onglet <b>Saisie</b> : saisis les heures de la semaine.</p><p><button class="ehi-btn" data-a="go" data-v="pers">➕ Ajouter une personne</button></p></div>';
    return h;
  }

  function vSaisie() {
    var h = '';
    if (!D.pers.length) return '<div class="ehi-vide"><p><b>Ajoute d\'abord les personnes en insertion.</b></p><p><button class="ehi-btn" data-a="go" data-v="pers">➕ Ajouter une personne</button></p></div>';
    // saisie de la semaine
    var sem = F.sem || lundi(auj()), act = D.pers.filter(function (p) { return actif(p, sem) || actif(p, iso(new Date(dt(sem).getTime() + 6 * 864e5))); });
    var deja = {}; D.heures.forEach(function (x) { if (x.date === sem && x.semaine) deja[x.pers] = x; });
    h += '<div class="ehi-c"><h2>⚡ Saisie rapide de la semaine</h2><div class="ehi-f"><label>Semaine du lundi<input type="date" data-f="sem" value="' + esc(sem) + '"></label><label>Statut<select data-f="semstat">' + opts(['déclarée', 'validée'], F.semstat || 'déclarée') + '</select></label></div>';
    if (!act.length) h += '<p class="ehi-note">Aucune personne active cette semaine (vérifie les dates d\'entrée / sortie).</p>';
    else {
      h += '<table class="ehi-t ehi-sem"><thead><tr><th>Personne</th><th>Entreprise</th><th>Heures de la semaine</th></tr></thead><tbody>';
      act.sort(function (a, b) { return a.nom.localeCompare(b.nom); }).forEach(function (p) { var e = ent(p.ent); h += '<tr><td><b>' + esc(p.nom) + '</b></td><td style="text-align:left">' + esc(e ? e.nom : '—') + '</td><td><input inputmode="decimal" data-sem="' + esc(p.id) + '" value="' + (deja[p.id] ? String(deja[p.id].h).replace('.', ',') : '') + '" placeholder="0"></td></tr>'; });
      h += '</tbody></table><p style="margin:10px 0 0"><button class="ehi-btn v" data-a="semok">💾 Enregistrer la semaine</button></p><p class="ehi-note">Une ligne par personne et par semaine : si tu ré-enregistres, la semaine est remplacée (pas de doublon). Laisse vide ou 0 pour supprimer.</p>';
    }
    h += '</div>';
    // saisie unitaire
    h += '<div class="ehi-c"><h2>➕ Ajouter une ligne d\'heures</h2><div class="ehi-f">' +
      '<label>Date<input type="date" id="ehi-d" value="' + auj() + '"></label>' +
      '<label>Personne<select id="ehi-p">' + persOpts('', 'Choisir…', true) + '</select></label>' +
      '<label>Entreprise<select id="ehi-e">' + entOpts('', 'Celle de la personne') + '</select></label>' +
      '<label style="flex:0 1 110px">Heures<input id="ehi-h" inputmode="decimal" placeholder="7"></label>' +
      '<label>Statut<select id="ehi-s">' + opts(['déclarée', 'validée'], 'déclarée') + '</select></label>' +
      '<label>Logement UG / note<input id="ehi-n" placeholder="facultatif"></label>' +
      '</div><button class="ehi-btn v" data-a="add">Ajouter</button></div>';
    // historique
    var ms = {}; D.heures.forEach(function (x) { ms[moisDe(x.date)] = 1; });
    var listeMois = Object.keys(ms).sort().reverse();
    var L = D.heures.filter(function (x) { if (F.ent !== 'Toutes' && x.ent !== F.ent) return false; if (F.mois && moisDe(x.date) !== F.mois) return false; if (F.q) { var p = per(x.pers); if (norm((p ? p.nom : '') + ' ' + (x.note || '')).indexOf(norm(F.q)) < 0) return false; } return true; }).sort(function (a, b) { return b.date < a.date ? -1 : b.date > a.date ? 1 : 0; });
    var s = 0; L.forEach(function (x) { s += +x.h || 0; });
    h += '<div class="ehi-c"><h2>Historique · ' + L.length + ' ligne(s) · ' + hh(s) + '</h2><div class="ehi-f">' +
      '<label>Entreprise<select data-f="ent">' + opts([{ v: 'Toutes', l: 'Toutes' }].concat(D.ents.map(function (e) { return { v: e.id, l: e.nom }; })), F.ent) + '</select></label>' +
      '<label>Mois<select data-f="mois">' + opts(listeMois.map(function (m) { return { v: m, l: moisLib(m) }; }), F.mois, 'Tous') + '</select></label>' +
      '<label>Recherche<input data-f="q" placeholder="nom, UG…" value="' + esc(F.q) + '"></label></div>';
    if (L.length) {
      h += '<table class="ehi-t"><thead><tr><th>Date</th><th>Personne</th><th>Entreprise</th><th>Heures</th><th>Statut</th><th>Note</th><th></th></tr></thead><tbody>';
      L.slice(0, 400).forEach(function (x) {
        var p = per(x.pers), e = ent(x.ent);
        h += '<tr><td>' + (x.semaine ? 'sem. ' : '') + frDate(x.date) + '</td><td style="text-align:left"><b>' + esc(p ? p.nom : (x.nomLibre || '—')) + '</b></td><td style="text-align:left">' + esc(e ? e.nom : '—') + '</td><td><b>' + hh(x.h) + '</b></td><td><button class="ehi-btn sm ' + (x.statut === 'validée' ? 'v' : 's') + '" data-a="stat" data-id="' + esc(x.id) + '">' + esc(x.statut || 'déclarée') + '</button></td><td style="text-align:left">' + esc(x.note || '') + '</td><td><button class="ehi-btn sm r" data-a="delh" data-id="' + esc(x.id) + '">✕</button></td></tr>';
      });
      h += '</tbody></table>' + (L.length > 400 ? '<p class="ehi-note">400 premières lignes affichées. « Excel » exporte tout.</p>' : '') + '<p class="ehi-note">Touche le statut pour passer « déclarée » ↔ « validée » (validée = contrôlée par le facilitateur de la clause).</p>';
    } else h += '<p class="ehi-note">Aucune ligne.</p>';
    return h + '</div>';
  }

  function vPers() {
    var e0 = F.editP ? per(F.editP) : null, p = e0 || { nom: '', ent: (D.ents[0] || {}).id, structure: LISTES.structure[0], contrat: LISTES.contrat[0], pub: '', entree: auj(), sortie: '', eligible: false, note: '' };
    var h = '<div class="ehi-c"><h2>' + (e0 ? '✏️ Modifier ' + esc(e0.nom) : '➕ Nouvelle personne en insertion') + '</h2><div class="ehi-f">' +
      '<label>Nom ou initiales<input id="ehi-pn" value="' + esc(p.nom) + '" placeholder="ex. M. DUPONT ou J.D."></label>' +
      '<label>Entreprise qui l\'emploie<select id="ehi-pe">' + entOpts(p.ent) + '</select></label>' +
      '<label>Structure<select id="ehi-ps">' + opts(LISTES.structure, p.structure) + '</select></label>' +
      '<label>Contrat<select id="ehi-pc">' + opts(LISTES.contrat, p.contrat) + '</select></label>' +
      '<label>Public prioritaire<select id="ehi-pp">' + opts(LISTES.pub, p.pub, '—') + '</select></label>' +
      '<label>Entrée<input type="date" id="ehi-pi" value="' + esc(p.entree || '') + '"></label>' +
      '<label>Sortie<input type="date" id="ehi-po" value="' + esc(p.sortie || '') + '"></label>' +
      '<label>Éligibilité validée par le facilitateur<select id="ehi-pv">' + opts([{ v: '0', l: 'Non / en attente' }, { v: '1', l: 'Oui' }], p.eligible ? '1' : '0') + '</select></label>' +
      '<label>Note<input id="ehi-pt" value="' + esc(p.note || '') + '" placeholder="ETTI, poste, qualification…"></label>' +
      '</div><button class="ehi-btn v" data-a="savep">' + (e0 ? 'Enregistrer' : 'Ajouter') + '</button>' + (e0 ? ' <button class="ehi-btn s" data-a="annp">Annuler</button>' : '') +
      '<p class="ehi-note">🔒 Données personnelles : n\'inscris que le nécessaire au suivi de la clause (nom ou initiales). Pas de n° de sécu, d\'adresse ni de détail sur la situation de la personne.</p></div>';
    var r = calc();
    if (D.pers.length) {
      h += '<div class="ehi-c"><h2>' + D.pers.length + ' personne(s)</h2><table class="ehi-t"><thead><tr><th>Personne</th><th>Entreprise</th><th>Structure</th><th>Contrat</th><th>Entrée</th><th>Sortie</th><th>Heures</th><th></th></tr></thead><tbody>';
      D.pers.slice().sort(function (a, b) { return a.nom.localeCompare(b.nom); }).forEach(function (q) {
        var e = ent(q.ent);
        h += '<tr><td><b>' + esc(q.nom) + '</b>' + (actif(q) ? '' : ' <span class="ehi-tag no">sortie</span>') + '</td><td style="text-align:left">' + esc(e ? e.nom : '—') + '</td><td style="text-align:left">' + esc(q.structure || '') + '</td><td style="text-align:left">' + esc(q.contrat || '') + '</td><td>' + frDate(q.entree) + '</td><td>' + frDate(q.sortie) + '</td><td><b>' + hh((r.parPers[q.id] || {}).h || 0) + '</b></td><td><button class="ehi-btn sm s" data-a="editp" data-id="' + esc(q.id) + '">✏️</button> <button class="ehi-btn sm r" data-a="delp" data-id="' + esc(q.id) + '">✕</button></td></tr>';
      });
      h += '</tbody></table></div>';
    }
    return h;
  }

  function vEnts() {
    var h = '<div class="ehi-c"><h2>Entreprises et objectifs d\'heures</h2><table class="ehi-t"><thead><tr><th>Entreprise</th><th>Rôle</th><th>Objectif (h)</th><th></th></tr></thead><tbody>';
    D.ents.forEach(function (e) {
      h += '<tr><td><input data-en="' + esc(e.id) + '" value="' + esc(e.nom) + '" style="min-width:130px"></td><td><select data-et="' + esc(e.id) + '">' + opts(LISTES.type, e.type) + '</select></td><td><input inputmode="decimal" data-eo="' + esc(e.id) + '" value="' + (e.objectif ? String(e.objectif).replace('.', ',') : '') + '" placeholder="0" style="width:110px;text-align:right"></td><td>' + (D.ents.length > 1 ? '<button class="ehi-btn sm r" data-a="dele" data-id="' + esc(e.id) + '">✕</button>' : '') + '</td></tr>';
    });
    var so = 0; D.ents.forEach(function (e) { so += +e.objectif || 0; });
    h += '</tbody><tfoot><tr><td>Total</td><td></td><td>' + hh(so) + '</td><td></td></tr></tfoot></table>' +
      '<p style="margin:10px 0 0"><button class="ehi-btn v" data-a="savee">💾 Enregistrer</button></p>' +
      (D.conf.objectif ? '<p class="ehi-note">Objectif du marché (Paramètres) : ' + hh(D.conf.objectif) + (Math.abs(so - D.conf.objectif) > 0.5 && so ? ' — ⚠️ écart de ' + hh(Math.abs(D.conf.objectif - so)) + ' avec la somme ci-dessus.' : ' ✔') + '</p>' : '') + '</div>';
    h += '<div class="ehi-c"><h2>➕ Ajouter un sous-traitant ou une entreprise</h2><div class="ehi-f"><label>Nom<input id="ehi-nn" placeholder="ex. Sous-traitant plâtrerie"></label><label>Rôle<select id="ehi-nt">' + opts(LISTES.type, 'Sous-traitant') + '</select></label><label style="flex:0 1 130px">Objectif (h)<input id="ehi-no" inputmode="decimal" placeholder="0"></label></div><button class="ehi-btn v" data-a="adde">Ajouter</button>' +
      '<p class="ehi-note">Les heures d\'un sous-traitant comptent dans l\'objectif du marché. Si le marché fixe l\'objectif au titulaire seulement, mets 0 h d\'objectif au sous-traitant : ses heures resteront comptées dans le total.</p></div>';
    return h;
  }

  function vParam() {
    var c = D.conf;
    var h = '<div class="ehi-c"><h2>Clause d\'insertion du marché</h2><div class="ehi-f">' +
      '<label>Chantier / marché<input id="ehi-cc" value="' + esc(c.chantier || '') + '"></label>' +
      '<label>Objectif total d\'heures<input id="ehi-co" inputmode="decimal" value="' + (c.objectif ? String(c.objectif).replace('.', ',') : '') + '" placeholder="ex. 5 000"></label>' +
      '<label>Début de la période<input type="date" id="ehi-cd" value="' + esc(c.debut || '') + '"></label>' +
      '<label>Fin de la période<input type="date" id="ehi-cf" value="' + esc(c.fin || '') + '"></label>' +
      '<label>Pénalité par heure non réalisée (€)<input id="ehi-cp" inputmode="decimal" value="' + (c.penalite ? String(c.penalite).replace('.', ',') : '') + '" placeholder="selon CCAP"></label>' +
      '</div><button class="ehi-btn v" data-a="savec">💾 Enregistrer</button>' +
      '<p class="ehi-note">Objectif, dates et pénalité : à reprendre de l\'article « clause sociale / insertion » du CCAP ou de l\'acte d\'engagement. Laisse l\'objectif total vide pour utiliser la somme des objectifs par entreprise.</p></div>';
    var cx = connexion(), sc = D.sync.conf || {};
    h += '<div class="ehi-c"><h2>🔄 Synchro équipe</h2>' +
      '<p style="margin:0 0 8px">' + (cx.u && cx.t ? '✅ Serveur Évolud ' + (cx.auto ? 'trouvé tout seul sur cet appareil' : 'réglé à la main') : '⚠️ Serveur Évolud non trouvé sur cet appareil') +
      (D.sync.last ? ' · dernière synchro ' + new Date(D.sync.last).toLocaleString('fr-FR') : '') + (D.sync.err ? '<br><b style="color:#C00000">' + esc(D.sync.err) + '</b>' : '') +
      ' · ' + Object.keys(D.sync.dirty).length + ' en attente</p>' +
      '<p><button class="ehi-btn" data-a="sync">🔄 Synchroniser maintenant</button></p>' +
      '<details' + (cx.u && cx.t ? '' : ' open') + '><summary class="ehi-note" style="cursor:pointer">Régler à la main (si non trouvé)</summary><div class="ehi-f" style="margin-top:8px">' +
      '<label>Adresse du serveur (…/exec)<input id="ehi-su" value="' + esc(sc.u || '') + '" placeholder="https://script.google.com/macros/s/…/exec"></label>' +
      '<label>Clé du chantier<input id="ehi-st" type="password" value="' + esc(sc.t || '') + '"></label>' +
      '<label>Ton nom<input id="ehi-sn" value="' + esc(sc.n || '') + '"></label></div><button class="ehi-btn s" data-a="savesy">Enregistrer le réglage</button>' +
      '<p class="ehi-note">Vide = détection automatique depuis Évolud. Si le serveur répond « Téléphone non autorisé », passe « oui » dans l\'onglet Appareils du Google Sheet pour le code indiqué.</p></details>' +
      '<p class="ehi-note">Les heures, personnes et entreprises sont partagées avec toute l\'équipe par le serveur Évolud (onglet « Insertion » du Google Sheet). Le plus récent gagne ; une suppression est supprimée chez tout le monde.</p></div>';
    h += '<div class="ehi-c"><h2>Fichiers</h2>' +
      '<p><button class="ehi-btn" data-a="xls">📊 Exporter Excel (.csv)</button> <button class="ehi-btn s" data-a="imp">📥 Importer des heures (.csv)</button></p>' +
      '<p class="ehi-note">Import : une ligne par relevé, colonnes <b>Date ; Personne ; Entreprise ; Heures</b> (+ facultatif : Statut ; Note). Les personnes et entreprises inconnues sont créées automatiquement.</p>' +
      '<p style="margin-top:14px"><button class="ehi-btn" data-a="bak">💾 Sauvegarde complète (.json)</button> <button class="ehi-btn s" data-a="rest">♻️ Restaurer / fusionner une sauvegarde</button></p>' +
      '<p class="ehi-note">Secours sans réseau : « Sauvegarde complète » puis « Restaurer » sur l\'autre appareil (fusion sans doublon).</p>' +
      '<p style="margin-top:14px"><button class="ehi-btn r" data-a="raz">🗑️ Vider cet appareil</button></p></div>';
    return h;
  }

  /* ---------- actions ---------- */
  function val(id) { var e = root.querySelector('#' + id); return e ? e.value : ''; }
  function action(a, el) {
    var id = el.getAttribute('data-id');
    if (a === 'go') { VUE = el.getAttribute('data-v'); render(); window.scrollTo(0, 0); return; }
    if (a === 'add') {
      var p = val('ehi-p'), h = num(val('ehi-h')), d = val('ehi-d');
      if (!p) return toast('Choisis une personne'); if (!(h > 0)) return toast('Indique un nombre d\'heures'); if (!d) return toast('Indique la date');
      if (h > 80) return toast('Plus de 80 h sur une ligne : vérifie la saisie');
      var pp = per(p);
      D.heures.push({ id: uid(), date: d, pers: p, ent: val('ehi-e') || (pp && pp.ent) || '', h: h, statut: val('ehi-s') || 'déclarée', note: val('ehi-n').trim() });
      sauve(); toast('✔ ' + hh(h) + ' ajoutées'); render(); return;
    }
    if (a === 'semok') {
      var sem = F.sem || lundi(auj()), st = F.semstat || 'déclarée', n = 0, bad = 0;
      root.querySelectorAll('[data-sem]').forEach(function (inp) {
        var pid = inp.getAttribute('data-sem'), v = inp.value.trim(), hv = v === '' ? 0 : num(v);
        if (!isFinite(hv) || hv < 0 || hv > 80) { bad++; return; }
        D.heures = D.heures.filter(function (x) { return !(x.semaine && x.date === sem && x.pers === pid); });
        if (hv > 0) { var q = per(pid); D.heures.push({ id: uid(), date: sem, semaine: true, pers: pid, ent: (q && q.ent) || '', h: hv, statut: st, note: '' }); n++; }
      });
      sauve(); toast(bad ? '⚠️ ' + bad + ' valeur(s) ignorée(s) (0 à 80 h)' : '✔ Semaine du ' + frDate(sem) + ' enregistrée (' + n + ' personne(s))'); render(); return;
    }
    if (a === 'stat') { D.heures.forEach(function (x) { if (x.id === id) x.statut = x.statut === 'validée' ? 'déclarée' : 'validée'; }); sauve(); render(); return; }
    if (a === 'delh') { if (!confirm('Supprimer cette ligne d\'heures ?')) return; D.heures = D.heures.filter(function (x) { return x.id !== id; }); sauve(); render(); return; }
    if (a === 'savep') {
      var nom = val('ehi-pn').trim(); if (!nom) return toast('Indique le nom ou les initiales');
      var autre = perParNom(nom); if (autre && autre.id !== F.editP) return toast('Cette personne existe déjà');
      if (val('ehi-pi') && val('ehi-po') && val('ehi-po') < val('ehi-pi')) return toast('La sortie est avant l\'entrée');
      var o = F.editP ? per(F.editP) : { id: uid() };
      var entAvant = o.ent;
      Object.assign(o, { nom: nom, ent: val('ehi-pe'), structure: val('ehi-ps'), contrat: val('ehi-pc'), pub: val('ehi-pp'), entree: val('ehi-pi'), sortie: val('ehi-po'), eligible: val('ehi-pv') === '1', note: val('ehi-pt').trim() });
      if (!F.editP) D.pers.push(o);
      else if (entAvant && entAvant !== o.ent) {
        var nb = D.heures.filter(function (x) { return x.pers === o.id && x.ent === entAvant; }).length;
        if (nb && confirm('Changer aussi l\'entreprise de ses ' + nb + ' ligne(s) d\'heures déjà saisies ?')) D.heures.forEach(function (x) { if (x.pers === o.id && x.ent === entAvant) x.ent = o.ent; });
      }
      F.editP = null; sauve(); toast('✔ ' + nom + ' enregistré(e)'); render(); return;
    }
    if (a === 'editp') { F.editP = id; render(); window.scrollTo(0, 0); return; }
    if (a === 'annp') { F.editP = null; render(); return; }
    if (a === 'delp') {
      var q = per(id), nh = D.heures.filter(function (x) { return x.pers === id; }).length;
      if (!confirm('Supprimer ' + (q ? q.nom : 'cette personne') + (nh ? ' ET ses ' + nh + ' ligne(s) d\'heures' : '') + ' ?')) return;
      D.pers = D.pers.filter(function (x) { return x.id !== id; }); D.heures = D.heures.filter(function (x) { return x.pers !== id; }); sauve(); render(); return;
    }
    if (a === 'savee') {
      var err = '';
      D.ents.forEach(function (e) {
        var n = root.querySelector('[data-en="' + e.id + '"]'), t = root.querySelector('[data-et="' + e.id + '"]'), ob = root.querySelector('[data-eo="' + e.id + '"]');
        if (n && n.value.trim()) e.nom = n.value.trim(); if (t) e.type = t.value;
        if (ob) { var v = ob.value.trim() === '' ? 0 : num(ob.value); if (isFinite(v) && v >= 0) e.objectif = v; else err = e.nom; }
      });
      sauve(); toast(err ? '⚠️ Objectif invalide pour ' + err : '✔ Entreprises enregistrées'); render(); return;
    }
    if (a === 'adde') {
      var nn = val('ehi-nn').trim(); if (!nn) return toast('Indique le nom'); if (entParNom(nn)) return toast('Cette entreprise existe déjà');
      var oo = num(val('ehi-no'));
      D.ents.push({ id: 'e' + uid(), nom: nn, type: val('ehi-nt') || 'Sous-traitant', objectif: isFinite(oo) && oo > 0 ? oo : 0 }); sauve(); toast('✔ ' + nn + ' ajoutée'); render(); return;
    }
    if (a === 'dele') {
      var e = ent(id), nh2 = D.heures.filter(function (x) { return x.ent === id; }).length, np = D.pers.filter(function (x) { return x.ent === id; }).length;
      if (nh2 || np) return toast('Impossible : ' + (e ? e.nom : '') + ' a ' + np + ' personne(s) et ' + nh2 + ' ligne(s) d\'heures');
      if (!confirm('Supprimer ' + (e ? e.nom : 'cette entreprise') + ' ?')) return;
      D.ents = D.ents.filter(function (x) { return x.id !== id; }); sauve(); render(); return;
    }
    if (a === 'savec') {
      var ob2 = val('ehi-co').trim() === '' ? 0 : num(val('ehi-co')), pe = val('ehi-cp').trim() === '' ? 0 : num(val('ehi-cp'));
      if (!isFinite(ob2) || ob2 < 0) return toast('Objectif invalide'); if (!isFinite(pe) || pe < 0) return toast('Pénalité invalide');
      var cd = val('ehi-cd'), cf = val('ehi-cf'); if (cd && cf && cf <= cd) return toast('La fin doit être après le début');
      Object.assign(D.conf, { chantier: val('ehi-cc').trim(), objectif: ob2, debut: cd, fin: cf, penalite: pe }); sauve(); toast('✔ Paramètres enregistrés'); render(); return;
    }
    if (a === 'sync') { planSync(1); clearTimeout(SYNC.t); synchro(true); return; }
    if (a === 'savesy') {
      var u = val('ehi-su').trim(), t = val('ehi-st').trim(), nn = val('ehi-sn').trim();
      if (u && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/.test(u)) return toast('Adresse attendue : https://script.google.com/macros/s/…/exec');
      D.sync.conf = Object.assign(D.sync.conf || {}, { u: u, t: t, n: nn }); if (!u || !t) { delete D.sync.conf.u; delete D.sync.conf.t; }
      D.sync.since = 0; sauve(true); toast('✔ Réglage enregistré'); synchro(true).then(render); return;
    }
    if (a === 'xls') return exportXls();
    if (a === 'imp') return choisirFichier('.csv,.txt,text/csv', importCsv);
    if (a === 'bak') { telecharge('Evolud_Insertion_sauvegarde_' + auj() + '.json', JSON.stringify(D, null, 1), 'application/json'); toast('✔ Sauvegarde téléchargée'); return; }
    if (a === 'rest') return choisirFichier('.json,application/json', restaurer);
    if (a === 'raz') {
      if (!confirm('Effacer les données d\'insertion de CET appareil ?\n(Ne supprime rien chez les collègues ni sur le serveur.)')) return;
      if (!confirm('Confirmer : suppression définitive sur cet appareil ?')) return;
      var cf = D.sync.conf; D = defaut(); D.sync = { since: 0, dirty: {}, tomb: {}, conf: cf, last: 0, err: '' }; SNAP = photo(); sauve(true);
      toast('Données effacées sur cet appareil (la synchro équipe les renverra si elles existent sur le serveur)'); VUE = 'bord'; render(); planSync(500); return;
    }
  }

  function choisirFichier(accept, fn) {
    var i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.style.display = 'none';
    i.onchange = function () { var f = i.files && i.files[0]; if (!f) return; var rd = new FileReader(); rd.onload = function () { try { fn(String(rd.result || '')); } catch (e) { toast('⚠️ Fichier illisible : ' + e.message); } i.remove(); }; rd.readAsText(f, 'utf-8'); };
    document.body.appendChild(i); i.click();
  }

  function importCsv(txt) {
    var rows = parseCSV(txt); if (rows.length < 2) return toast('Fichier vide');
    var hd = rows[0].map(norm), col = function (re) { for (var i = 0; i < hd.length; i++) if (re.test(hd[i])) return i; return -1; };
    var cD = col(/^date|semaine|jour/), cP = col(/personne|nom|salarie|beneficiaire|participant/), cE = col(/entreprise|societe|employeur|titulaire|sous.?traitant/), cH = col(/heure|nb ?h|^h$|volume/), cS = col(/statut|valid/), cN = col(/note|commentaire|ug|logement/);
    if (cD < 0 || cP < 0 || cH < 0) return toast('Colonnes attendues : Date ; Personne ; Entreprise ; Heures');
    var n = 0, ko = 0, newP = 0, newE = 0, dbl = 0;
    var cles = {}; D.heures.forEach(function (x) { cles[x.date + '|' + x.pers + '|' + x.h] = 1; });
    rows.slice(1).forEach(function (r) {
      var d = lireDate(r[cD]), h = num(r[cH]), nom = String(r[cP] || '').trim();
      if (!d || !(h > 0) || h > 300 || !nom) { ko++; return; }
      var e = cE >= 0 ? entParNom(r[cE]) : null;
      if (!e && cE >= 0 && String(r[cE] || '').trim()) { e = { id: 'e' + uid(), nom: String(r[cE]).trim(), type: 'Sous-traitant', objectif: 0 }; D.ents.push(e); newE++; }
      var p = perParNom(nom);
      if (!p) { p = { id: uid(), nom: nom, ent: e ? e.id : (D.ents[0] || {}).id, structure: 'Autre', contrat: 'Autre', pub: '', entree: d, sortie: '', eligible: false, note: 'créée par import' }; D.pers.push(p); newP++; }
      else if (p.entree && d < p.entree) p.entree = d;
      var k = d + '|' + p.id + '|' + h; if (cles[k]) { dbl++; return; } cles[k] = 1;
      var st = cS >= 0 && /valid|oui|ok/.test(norm(r[cS])) ? 'validée' : 'déclarée';
      D.heures.push({ id: uid(), date: d, pers: p.id, ent: e ? e.id : p.ent, h: h, statut: st, note: cN >= 0 ? String(r[cN] || '').trim() : 'import' }); n++;
    });
    sauve(); render();
    toast('✔ ' + n + ' ligne(s) importée(s)' + (newP ? ' · ' + newP + ' personne(s) créée(s)' : '') + (newE ? ' · ' + newE + ' entreprise(s) créée(s)' : '') + (dbl ? ' · ' + dbl + ' doublon(s) ignoré(s)' : '') + (ko ? ' · ' + ko + ' ligne(s) illisible(s)' : ''));
  }

  function restaurer(txt) {
    var o = JSON.parse(txt); if (!o || !Array.isArray(o.heures) || !Array.isArray(o.pers)) return toast('Ce n\'est pas une sauvegarde Insertion Évolud');
    var vide = !D.heures.length && !D.pers.length;
    if (!vide && !confirm('Fusionner cette sauvegarde avec les données de cet appareil ?\n(OK = fusion sans doublon · Annuler = ne rien faire)')) return;
    var a = 0, b = 0, c = 0;
    (o.ents || []).forEach(function (e) { if (!ent(e.id)) { var m = entParNom(e.nom); if (m) { remap(o, e.id, m.id); } else { D.ents.push(e); c++; } } });
    var idsP = {}; D.pers.forEach(function (p) { idsP[p.id] = 1; });
    o.pers.forEach(function (p) { if (idsP[p.id]) return; var m = perParNom(p.nom); if (m) { o.heures.forEach(function (x) { if (x.pers === p.id) x.pers = m.id; }); return; } D.pers.push(p); idsP[p.id] = 1; b++; });
    var idsH = {}; D.heures.forEach(function (x) { idsH[x.id] = 1; });
    var semK = {}; D.heures.forEach(function (x) { if (x.semaine) semK[x.date + '|' + x.pers] = 1; });
    o.heures.forEach(function (x) { if (idsH[x.id]) return; if (x.semaine && semK[x.date + '|' + x.pers]) return; D.heures.push(x); idsH[x.id] = 1; a++; });
    if (vide && o.conf) D.conf = Object.assign(defaut().conf, o.conf);
    else if (o.conf && !D.conf.objectif && o.conf.objectif) D.conf = Object.assign(D.conf, o.conf);
    sauve(); render(); toast('✔ Fusion : ' + a + ' ligne(s), ' + b + ' personne(s), ' + c + ' entreprise(s) ajoutée(s)');
  }
  function remap(o, de, vers) { (o.pers || []).forEach(function (p) { if (p.ent === de) p.ent = vers; }); (o.heures || []).forEach(function (x) { if (x.ent === de) x.ent = vers; }); }

  function exportXls() {
    var r = calc(), L = [];
    L.push(['SUIVI DES HEURES D\'INSERTION – ' + (D.conf.chantier || 'Évolud') + ' – au ' + frDate(auj())]);
    L.push(['Objectif marché (h)', r.obj, 'Réalisé (h)', r.tot, 'Avancement %', r.obj ? pct(r.tot, r.obj) : '', 'Objectif à date (h)', r.objDate != null ? Math.round(r.objDate) : '', 'Avance/retard (h)', r.ecart != null ? Math.round(r.ecart) : '', 'Rythme nécessaire h/mois', r.rythme != null ? Math.round(r.rythme) : '']);
    L.push([]);
    L.push(['Entreprise', 'Rôle', 'Objectif (h)', 'Réalisé (h)', 'Validé facilitateur (h)', '%', 'Objectif à date (h)', 'Écart (h)', 'Reste (h)', 'Nb personnes']);
    D.ents.forEach(function (e) { var x = r.parEnt[e.id] || { h: 0, val: 0, pers: {} }, o = +e.objectif || 0, ad = (r.tps != null && o) ? o * r.tps : null; L.push([e.nom, e.type, o, x.h, x.val, o ? pct(x.h, o) : '', ad != null ? Math.round(ad) : '', ad != null ? Math.round(x.h - ad) : '', o ? Math.max(0, o - x.h) : '', Object.keys(x.pers).length]); });
    L.push([]);
    L.push(['Mois'].concat(D.ents.map(function (e) { return e.nom; })).concat(['Total']));
    r.mois.forEach(function (m) { var x = r.parMois[m]; L.push([m].concat(D.ents.map(function (e) { return x[e.id] || 0; })).concat([x.tot])); });
    L.push([]);
    L.push(['Personne', 'Entreprise', 'Structure', 'Contrat', 'Public', 'Entrée', 'Sortie', 'Éligibilité validée', 'Heures']);
    D.pers.forEach(function (p) { var e = ent(p.ent); L.push([p.nom, e ? e.nom : '', p.structure, p.contrat, p.pub, frDate(p.entree), frDate(p.sortie), p.eligible ? 'oui' : 'non', (r.parPers[p.id] || {}).h || 0]); });
    L.push([]);
    L.push(['Date', 'Type', 'Personne', 'Entreprise', 'Heures', 'Statut', 'Note']);
    D.heures.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }).forEach(function (x) { var p = per(x.pers), e = ent(x.ent); L.push([frDate(x.date), x.semaine ? 'semaine' : 'jour', p ? p.nom : '', e ? e.nom : '', String(x.h).replace('.', ','), x.statut || 'déclarée', x.note || '']); });
    // nombres au format français
    L = L.map(function (l) { return l.map(function (v) { return typeof v === 'number' ? String(Math.round(v * 10) / 10).replace('.', ',') : v; }); });
    telecharge('Evolud_Heures_insertion_' + auj() + '.csv', csv(L)); toast('✔ Fichier Excel téléchargé');
  }

  /* ---------- ouverture ---------- */
  function construit() {
    styles();
    root = document.createElement('div'); root.className = 'ehi';
    root.innerHTML = '<div class="ehi-top"><button class="ehi-b" data-a="close">✕</button><h1>🤝 Heures d\'insertion <small class="ehi-sy" style="display:block;font-size:11px;font-weight:400;color:#cfe0ff"></small></h1><button class="ehi-b" data-a="sync" title="Synchro équipe">🔄</button><button class="ehi-b" data-a="xls">📊 Excel</button></div>' +
      '<div class="ehi-tabs">' + [['bord', '📈 Tableau de bord'], ['saisie', '⏱️ Saisie'], ['pers', '👷 Personnes'], ['ents', '🏢 Entreprises'], ['param', '⚙️ Paramètres']].map(function (t) { return '<button data-v="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="ehi-m"></div>';
    document.body.appendChild(root);
    root.addEventListener('click', function (ev) {
      var t = ev.target.closest('[data-v],[data-a]'); if (!t || !root.contains(t)) return;
      var a = t.getAttribute('data-a');
      if (a === 'close') return close();
      if (!a && t.parentNode.classList.contains('ehi-tabs')) { VUE = t.getAttribute('data-v'); F.editP = null; render(); root.scrollTop = 0; return; }
      if (a) action(a, t);
    });
    root.addEventListener('change', function (ev) {
      var f = ev.target.getAttribute('data-f'); if (f) { F[f] = ev.target.value; if (f !== 'q') render(); return; }
      if (ev.target.id === 'ehi-p') { var p = per(ev.target.value), s = root.querySelector('#ehi-e'); if (p && s) s.value = p.ent || ''; }
    });
    root.addEventListener('input', function (ev) { if (ev.target.getAttribute('data-f') === 'q') { F.q = ev.target.value; clearTimeout(root._q); root._q = setTimeout(function () { var pos = ev.target.selectionStart; render(); var i = root.querySelector('[data-f="q"]'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (e) { } } }, 350); } });
  }
  function open() { charge(); if (!root) construit(); render(); root.classList.add('open'); root.scrollTop = 0; document.documentElement.style.overflow = 'hidden'; etat(D.sync.err || (D.sync.last ? '✓ équipe ' + new Date(D.sync.last).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : ''), !!D.sync.err); planSync(300); }
  function close() { if (root) root.classList.remove('open'); document.documentElement.style.overflow = ''; if (location.hash === '#/insertion') try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } }

  function fab() {
    if (document.querySelector('.ehi-fab')) return;
    styles();
    var b = document.createElement('button'); b.className = 'ehi-fab'; b.type = 'button'; b.title = 'Heures d\'insertion (BBNE, co-traitants, sous-traitants)'; b.setAttribute('aria-label', 'Heures d\'insertion'); b.textContent = '🤝';
    b.addEventListener('click', open); document.body.appendChild(b);
  }
  function hash() { if (location.hash === '#/insertion') open(); }

  window.EvoludInsertion = { open: open, close: close, version: VERSION, _test: { calc: function () { charge(); return calc(); }, parseCSV: parseCSV, lireDate: lireDate, num: num, importCsv: function (t) { charge(); if (!root) construit(); importCsv(t); }, data: function () { return D; }, synchro: function () { return synchro(true); }, connexion: function () { if (!D) charge(); return connexion(); } } };
  function init() { fab(); hash(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.addEventListener('hashchange', hash);
})();
