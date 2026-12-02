/* Évolud – ☢️ diags amiante Gamma → Évolud (v1.1) · fait par Saïd OUFQIR
 * Lancé automatiquement par le bouton « 🔄 Gamma → Évolud » (chargé à la fin de gamma.js), dans la session Gamma.
 * 1) relit la page Dossier des logements (liens « fichiers/amiante/…pdf ») ;
 * 2) chaque NOUVEAU rapport amiante (lien jamais lu sur cet ordinateur) est ouvert et analysé ici même
 *    (pdf.js + moteur diagcore.js, les mêmes que dans l'appli) : sondages, amiante oui / non, codes Hn / Pn…;
 * 3) les résumés des 30 derniers jours partent au serveur Évolud (params gdaD1…gdaDn + gdaMeta).
 * L'appli les range dans la fiche de chaque logement : analyse par tâche, diags complémentaires, tableau « Synt. Logements allégés ».
 * Lecture seule dans Gamma.
 */
(function () {
'use strict';
var C = window.__EVG;
if (!C || !C.u || !/gamma-solutions\.fr$/i.test(location.hostname)) return;
if (window.__gdaRun) return; window.__gdaRun = 1;
var SRC = (document.currentScript && document.currentScript.src) || '';
var EVO = SRC ? SRC.replace(/[^/]*$/, '') : 'https://evolud-chantier.fr/';
var BASE = location.origin + '/index.php', parser = new DOMParser();
var txt = function (e) { return e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : ''; };
var KC = 'evolud_gda_cache_v1', cache = { d: {}, r: {} };   // d[ug] = {at, u:[liens]} ; r[lien] = résumé
try { cache = JSON.parse(localStorage.getItem(KC) || 'null') || cache; cache.d = cache.d || {}; cache.r = cache.r || {}; } catch (e) { }
var garder = function () { try { localStorage.setItem(KC, JSON.stringify(cache)); } catch (e) { var k = Object.keys(cache.r).sort(function (a, b) { return (cache.r[a].at || 0) - (cache.r[b].at || 0); }); k.slice(0, Math.ceil(k.length / 3)).forEach(function (x) { cache.r[x] = { at: cache.r[x].at, vu: 1 }; }); try { localStorage.setItem(KC, JSON.stringify(cache)); } catch (e2) { } } };
var MAX_PDF = 60;   // rapports analysés au plus par passage (le reste au passage suivant)

/* ---------- petite fenêtre ---------- */
var box = document.createElement('div');
box.id = 'gda-box';
box.style.cssText = 'position:fixed;left:10px;right:10px;bottom:96px;max-width:560px;margin:0 auto;z-index:2147483645;background:#fff;border:2px solid #8e2a2a;border-radius:12px;padding:10px 14px;font:14px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;color:#1d2733;box-shadow:0 6px 24px rgba(0,0,0,.25)';
box.innerHTML = '<div style="display:flex;justify-content:space-between;gap:8px"><b>☢️ Diags amiante</b><span id="gda-x" style="cursor:pointer;padding:0 4px">✕</span></div><div id="gda-msg">Démarrage…</div>';
document.body.appendChild(box);
box.querySelector('#gda-x').onclick = function () { box.style.display = 'none'; };
var msg = function (h) { var m = box.querySelector('#gda-msg'); if (m) m.innerHTML = h; };

function api(body, essai) {
  essai = essai || 1;
  var b = Object.assign({ token: C.t, device: C.d, user: C.n }, body);
  return fetch(C.u, { method: 'POST', body: JSON.stringify(b) }).then(function (r) { return r.json(); }).then(function (j) { if (!j.ok) throw new Error(j.error || 'erreur serveur'); return j; })
    .catch(function (e) { if (essai >= 5 || /jeton|token|autoris/i.test(String(e && e.message))) throw e; return new Promise(function (ok) { setTimeout(ok, 3000 * essai); }).then(function () { return api(body, essai + 1); }); });
}
function pool(items, n, fn, onStep) {
  var i = 0, done = 0, out = {};
  return new Promise(function (ok) {
    if (!items.length) return ok(out);
    function next() { if (i >= items.length) return; var k = items[i++];
      fn(k).then(function (v) { out[k] = v; }).catch(function () { }).then(function () { done++; onStep(done, items.length); if (done === items.length) ok(out); else next(); }); }
    for (var j = 0; j < n; j++) next();
  });
}

/* ---------- moteur d'analyse + lecteur PDF (chargés depuis Évolud) ---------- */
function charger(f) { return new Promise(function (ok, ko) { var s = document.createElement('script'); s.charset = 'utf-8'; s.src = EVO + f + '?v=' + Date.now(); s.onload = ok; s.onerror = function () { ko(new Error(f + ' introuvable')); }; document.body.appendChild(s); }); }
function polyfills() {
  try { if (typeof ReadableStream !== 'undefined' && !ReadableStream.prototype[Symbol.asyncIterator]) ReadableStream.prototype[Symbol.asyncIterator] = async function* () { var r = this.getReader(); try { for (;;) { var x = await r.read(); if (x.done) return; yield x.value; } } finally { try { r.releaseLock(); } catch (e) { } } }; } catch (e) { }
  try { if (!Promise.withResolvers) Promise.withResolvers = function () { var a, b, p = new Promise(function (x, y) { a = x; b = y; }); return { promise: p, resolve: a, reject: b }; }; } catch (e) { }
}
var PJ = null;
function outils() {   // v6.35.1 : lecteur PDF chargé en script classique (Safari refuse les « modules » d'un autre site sur Gamma)
  polyfills();
  var core = window.EvoludDiagCore ? Promise.resolve() : charger('diagcore.js');
  return core.then(function () {
    if (PJ) return PJ;
    var avant = window.pdfjsLib;
    var w = window.pdfjsWorker ? Promise.resolve() : charger('pdf.worker.classic.js');
    return w.then(function () { return charger('pdf.classic.js'); }).then(function () {
      var m = window.pdfjsLib; if (!m || !m.getDocument) throw new Error('lecteur PDF incomplet');
      if (avant && avant !== m) window.pdfjsLib = avant;   // on ne touche pas au lecteur PDF de Gamma s'il en a un
      try { m.GlobalWorkerOptions.workerSrc = EVO + 'pdf.worker.classic.js'; } catch (e) { }
      PJ = m; return m;
    });
  });
}

/* ---------- liste des logements (même source que gamma.js) ---------- */
function liste() {
  var url = location.origin + '/pages/data_tableau_general.php?id_ville=0&id_pot=0&annee=0&scenario=0&territoire=0&etat=0&antenne=0';
  return fetch(url, { credentials: 'same-origin' }).then(function (r) { return r.text(); }).then(function (t) {
    var j = JSON.parse(t), rows = Array.isArray(j) ? j : (j.data || j.aaData || []), out = {};
    var frag = function (h) { return parser.parseFromString('<div>' + String(h == null ? '' : h) + '</div>', 'text/html').body.firstChild; };
    var ph = function (h) { var d = frag(h), sp = d.querySelector('span'); return txt(sp) || txt(d); };
    rows.forEach(function (r) {
      var ug = txt(frag(r.code_ug)); if (!/^\d{5,7}$/.test(ug)) return;
      var a = frag(r.action).querySelector('a[href*="id_ug="]'), id = a ? ((a.getAttribute('href').match(/id_ug=(\d+)/) || [])[1] || '') : String(r.id_ug || '');
      if (!id) return;
      var P = [ph(r.preparation), ph(r.conception), ph(r.realisation), ph(r.reception)];
      if (P.every(function (p) { return /annul/i.test(p); })) return;
      out[ug] = { id: id, P: P };
    });
    return out;
  });
}
/* liens des rapports amiante sur la page Dossier (même lecture que gamma.js) */
function liensAmiante(id) {
  return fetch(BASE + '?module=dossier&id_ug=' + id, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('Gamma ' + r.status); return r.text(); }).then(function (raw) {
    var out = [], re = /<td>\s*([^<]{2,60}?)\s*<\/td>\s*<td>\s*<a href="\.?\/?(fichiers\/[^"]+)"[^>]*>[^<]*<\/a>\s*<\/td>/gi, mm;
    while ((mm = re.exec(raw)) && out.length < 20) { var lab = mm[1].trim(), p = mm[2]; if (/fichiers\/amiante\//i.test(p) || (/amiante/i.test(lab) && /\.pdf$/i.test(p) && !/plomb/i.test(lab))) out.push(location.origin + '/' + p.replace(/^\//, '')); }
    return out;
  });
}
/* ---------- analyse d'un rapport ---------- */
function analyser(ug, url) {
  return fetch(url, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('PDF ' + r.status); return r.arrayBuffer(); }).then(function (ab) {
    var Co = window.EvoludDiagCore;
    return Co.lirePdf(PJ, new Uint8Array(ab)).then(function (pages) {
      var R = Co.analyser(pages), ugR = R.ug; R.ug = ug;
      var res = Co.resume(R); res.file = decodeURIComponent(url.replace(/^.*\//, '')); res.url = url; res.gk = url; res.src = 'gamma'; res.at = Date.now();
      if (ugR && ugR !== String(ug)) res.ugRapport = ugR;
      if (!R.sondages.length) { res.am = '?'; res.compl = 'À VÉRIFIER'; res.items = ['Rapport non lu automatiquement (PDF scanné ou mise en page inconnue) : à vérifier à la main']; res.illisible = 1; }
      return res;
    });
  });
}

/* ---------- attendre la fin de la mise à jour principale (évite « serveur occupé ») ---------- */
function attendreGamma() {
  var t0 = Date.now();
  return new Promise(function (ok) {
    (function tic() {
      var b = document.getElementById('evg-box'), m = b && b.querySelector('#evg-msg'), t = m ? m.textContent : '';
      var g = document.getElementById('gph-box'), gm = g && g.querySelector('#gph-msg'), gt = gm ? gm.textContent : '';
      var fini1 = !b || b.style.display === 'none' || /termin[ée]e|d[ée]j[aà] [ée]t[ée] faite|Probl[eè]me|pas connect/i.test(t);
      var fini2 = !g || g.style.display === 'none' || /envoy[ée]es|⚠️/.test(gt);
      if ((fini1 && fini2) || Date.now() - t0 > 20 * 60e3) return ok();
      setTimeout(tic, 2500);
    })();
  });
}

function run() {
  var L, now = Date.now(), neufs = [], nLu = 0, ko = 0;
  msg('Lecture de la liste des logements…');
  liste().then(function (x) {
    L = x;
    var ugs = Object.keys(L).filter(function (ug) { return !/termin|ok$|effectu|valid/i.test(L[ug].P[3] || ''); });   // pas encore réceptionnés
    // page Dossier relue toutes les 20 h tant qu'il n'y a pas de rapport, tous les 5 jours sinon
    /* v6.38 : on reprend d'abord les liens « amiante » des pages Dossier déjà lues par la mise à jour principale (mémoire evolud_loc_cache_v4) */
    var lc = {}; try { lc = JSON.parse(localStorage.getItem('evolud_loc_cache_v4') || '{}') || {}; } catch (e) { }
    ugs.forEach(function (ug) { var c = lc[ug], D = c && c.v && c.v[3], cd = cache.d[ug]; if (!D || !D.docs || (cd && (cd.at || 0) >= (c.at || 0))) return;
      var u = D.docs.filter(function (d) { return /fichiers\/amiante\//i.test(d[1]) || (/amiante/i.test(d[0]) && /\.pdf$/i.test(d[1]) && !/plomb/i.test(d[0])); }).map(function (d) { return location.origin + '/' + String(d[1]).replace(/^\.?\//, ''); });
      cache.d[ug] = { at: c.at || now, u: u }; });
    /* page Dossier relue : sans rapport amiante tous les 3 jours, avec rapport tous les 30 jours ; 120 pages au plus par passage */
    var todo = ugs.filter(function (ug) { var c = cache.d[ug]; if (!c) return true; var age = now - (c.at || 0); return age > ((c.u && c.u.length) ? 30 * 864e5 : 3 * 864e5); })
      .sort(function (a, b) { return ((cache.d[a] || {}).at || 0) - ((cache.d[b] || {}).at || 0); }).slice(0, 120);
    msg('Pages Dossier : ' + todo.length + ' à relire (' + (ugs.length - todo.length) + ' déjà à jour)…');
    return pool(todo, 4, function (ug) { return liensAmiante(L[ug].id); }, function (d, n) { msg('☢️ Recherche des rapports amiante : <b>' + d + ' / ' + n + '</b>'); }).then(function (D) {
      Object.keys(D).forEach(function (ug) { if (D[ug]) cache.d[ug] = { at: now, u: D[ug] }; }); garder();
      ugs.forEach(function (ug) { ((cache.d[ug] || {}).u || []).forEach(function (u) { var c = cache.r[u]; if (!c || (c.err && now - (c.at || 0) > 3 * 864e5)) neufs.push([ug, u]); }); });
      // priorité : logements dont la VTE est faite ou en cours, puis les autres
      var vte = function (ug) { return /ok$|cours|termin|valid|r[ée]alis|effectu/i.test(L[ug].P[1] || '') ? 0 : 1; };
      neufs.sort(function (a, b) { return vte(a[0]) - vte(b[0]); });
    });
  }).then(function () {
    if (!neufs.length) { msg('Aucun nouveau rapport amiante dans Gamma.'); return; }
    var lot = neufs.slice(0, MAX_PDF);
    msg('☢️ ' + neufs.length + ' nouveau(x) rapport(s) amiante · chargement du lecteur…');
    return outils().then(function () {
      return pool(lot.map(function (x, i) { return i; }), 2, function (i) { var x = lot[i];
        return analyser(x[0], x[1]).then(function (res) { cache.r[x[1]] = res; nLu++; if (nLu % 5 === 0) garder(); }, function (e) { ko++; cache.r[x[1]] = { at: now, err: String(e && e.message || e).slice(0, 80), ug: x[0] }; });
      }, function (d, n) { msg('☢️ Analyse des rapports : <b>' + d + ' / ' + n + '</b>' + (neufs.length > lot.length ? ' (+' + (neufs.length - lot.length) + ' au prochain passage)' : '')); });
    }, function (e) { throw new Error('lecteur PDF non chargé (' + (e && e.message || e) + ')'); });
  }).then(function () {
    garder();
    // envoi : résumés des 30 derniers jours (le plus récent par logement)
    var lim = now - 30 * 864e5, R = {};
    Object.keys(cache.r).forEach(function (u) { var r = cache.r[u]; if (!r || r.err || r.vu || !r.ug || (r.at || 0) < lim) return; if (!R[r.ug] || (R[r.ug].at || 0) < r.at) R[r.ug] = r; });
    var n = Object.keys(R).length;
    if (!n) { if (nLu || ko) msg('☢️ ' + nLu + ' rapport(s) lu(s)' + (ko ? ', ' + ko + ' illisible(s)' : '') + '. Rien à envoyer.'); return; }
    msg('☢️ ' + nLu + ' nouveau(x) rapport(s) analysé(s)' + (ko ? ' (' + ko + ' en échec)' : '') + '. En attente de la fin de la mise à jour principale…');
    return attendreGamma().then(function () {
      var s = JSON.stringify({ r: R }), SZ = 30000, k = Math.ceil(s.length / SZ), by = C.n || '', recs = [];
      for (var i = 0; i < k; i++) recs.push({ c: 'params', id: 'gdaD' + (i + 1), updatedAt: now, data: { id: 'gdaD' + (i + 1), v: s.slice(i * SZ, (i + 1) * SZ), updatedAt: now, by: by } });
      var seq = Promise.resolve(), paq = [];
      for (var j = 0; j < recs.length; j += 4) paq.push(recs.slice(j, j + 4));
      paq.forEach(function (p, q) { seq = seq.then(function () { msg('☢️ Envoi vers Évolud : ' + (q + 1) + ' / ' + paq.length); return api({ action: 'sync', since: now, records: p }); }); });
      return seq.then(function () { return api({ action: 'sync', since: now, records: [{ c: 'params', id: 'gdaMeta', updatedAt: now, data: { id: 'gdaMeta', v: { le: now, n: k, par: by, nUg: n, nNeuf: nLu }, updatedAt: now, by: by } }] }); })
        .then(function () { msg('✅ Diags amiante : <b>' + n + '</b> logement(s) envoyé(s) à Évolud · ' + nLu + ' nouveau(x) rapport(s) lu(s) ce passage' + (ko ? ', ' + ko + ' en échec' : '') + (neufs.length > MAX_PDF ? ', ' + (neufs.length - MAX_PDF) + ' au prochain passage' : '') + '. L\'appli les range dans les fiches logement.'); });
    });
  }).catch(function (e) { msg('⚠️ Diags amiante : ' + (e && e.message || e)); });
}
/* v6.38 : déjà envoyé aujourd'hui (par n'importe quel appareil) → on ne refait pas, sauf si on le demande */
function dejaFait() {
  var mn = new Date(); mn.setHours(0, 0, 0, 0);
  return api({ action: 'sync', since: mn.getTime(), records: [] }).then(function (j) {
    var m = (j.records || []).filter(function (x) { return x.c === 'params' && x.id === 'gdaMeta' && x.data && x.data.v && x.data.v.le >= mn.getTime(); })[0];
    return m ? m.data.v : null; }).catch(function () { return null; });
}
setTimeout(function () { dejaFait().then(function (v) {
  if (!v) return run();
  msg('✅ Diags amiante déjà traités aujourd\'hui à ' + new Date(v.le).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + (v.par ? ' par ' + v.par : '') + '. <a href="#" id="gda-re">Refaire quand même</a>');
  var a = document.getElementById('gda-re'); if (a) a.onclick = function (e) { e.preventDefault(); run(); };
}); }, 2500);
})();
