/* Évolud – 📷 photos de travaux Gamma → Évolud (v1.0) · fait par Saïd OUFQIR
 * Lancé automatiquement par le bouton « 🔄 Gamma → Évolud » (chargé à la fin de gamma.js), dans la session Gamma.
 * Lit la page « Travaux » de chaque logement (?module=travaux&id_ug=…) : lignes de travaux, état (Terminé…),
 * articles, photos « pendant » et « après travaux » avec leurs commentaires, puis envoie le tout au serveur Évolud
 * (params gphD1…gphDn + gphMeta). L'appli s'en sert pour clôturer les tâches déjà prouvées par une photo dans Gamma.
 * Ne touche à rien dans Gamma (lecture seule).
 */
(function () {
'use strict';
var C = window.__EVG;
if (!C || !C.u || !/gamma-solutions\.fr$/i.test(location.hostname)) return;
if (window.__gphRun) return; window.__gphRun = 1;
var BASE = location.origin + '/index.php', parser = new DOMParser();
var txt = function (e) { return e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : ''; };
var KC = 'evolud_gph_cache_v1', cache = {};
try { cache = JSON.parse(localStorage.getItem(KC) || '{}') || {}; } catch (e) { cache = {}; }

/* ---------- petite fenêtre en bas (n'empêche pas la fenêtre principale) ---------- */
var box = document.createElement('div');
box.id = 'gph-box';
box.style.cssText = 'position:fixed;left:10px;right:10px;bottom:10px;max-width:560px;margin:0 auto;z-index:2147483646;background:#fff;border:2px solid #1f3a5f;border-radius:12px;padding:10px 14px;font:14px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;color:#1d2733;box-shadow:0 6px 24px rgba(0,0,0,.25)';
box.innerHTML = '<div style="display:flex;justify-content:space-between;gap:8px"><b>📷 Photos de travaux</b><span id="gph-x" style="cursor:pointer;padding:0 4px">✕</span></div><div id="gph-msg">Démarrage…</div>';
document.body.appendChild(box);
box.querySelector('#gph-x').onclick = function () { box.style.display = 'none'; };
var msg = function (h) { var m = box.querySelector('#gph-msg'); if (m) m.innerHTML = h; };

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

/* ---------- lecture d'une page Travaux ---------- */
function lirePage(html) {
  var doc = parser.parseFromString(html, 'text/html'), L = [];
  [].slice.call(doc.querySelectorAll('[id="selection-container"]')).forEach(function (c) {
    var h = c.querySelector('h3'); if (!h) return;
    var ht = txt(h), m = ht.match(/:\s*(.*?)\s*(?:\(([^)]*)\))?\s*$/), titre = m ? m[1] : ht, etat = m && m[2] ? m[2] : '';
    var com = c.querySelector('textarea#commentaire, textarea[name="commentaire"]'), visite = com ? String(com.textContent || '').replace(/[ \t\r]+/g, ' ').replace(/\n\s*/g, '\n').trim().slice(0, 300) : '';
    var arts = [].slice.call(c.querySelectorAll('table tbody tr')).map(function (tr) { var td = tr.cells; return td.length >= 2 ? [txt(td[0]).slice(0, 90), txt(td[1])] : null; }).filter(Boolean);
    var grid = [].slice.call(c.querySelectorAll('.grid2')).filter(function (g) { return /Photo apr.{1,2}s travaux/i.test(txt(g)); })[0];
    var col = function (k) {
      if (!grid) return []; var F = [].slice.call(grid.children).filter(function (e) { return e.classList.contains('field'); }), f = F[k]; if (!f) return [];
      var out = [], cur = null;
      [].slice.call(f.querySelectorAll('a[href*="photos/travaux/"], textarea')).forEach(function (e) {
        if (e.tagName === 'A') { cur = [(e.getAttribute('href') || '').replace(/^.*photos\/travaux\//, ''), '']; out.push(cur); }
        else if (cur && !cur[1]) cur[1] = txt(e).slice(0, 120);
      });
      return out;
    };
    L.push([titre.slice(0, 80), etat.slice(0, 30), visite, arts, col(2), col(3)]);
  });
  return L;
}
function lireUG(id) {
  return fetch(BASE + '?module=travaux&id_ug=' + id, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('Gamma ' + r.status); return r.text(); }).then(lirePage);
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

/* ---------- attendre que la mise à jour principale ait fini d'envoyer (évite « serveur occupé ») ---------- */
function attendreGamma() {
  var t0 = Date.now();
  return new Promise(function (ok) {
    (function tic() {
      var b = document.getElementById('evg-box'), m = b && b.querySelector('#evg-msg'), t = m ? m.textContent : '';
      if (!b || b.style.display === 'none' || /termin[ée]e|d[ée]j[aà] [ée]t[ée] faite|Probl[eè]me|pas connect/i.test(t) || Date.now() - t0 > 15 * 60e3) return ok();
      setTimeout(tic, 2000);
    })();
  });
}

function run() {
  var L, R = {}, now = Date.now();
  msg('Lecture de la liste des logements…');
  liste().then(function (x) {
    L = x;
    // VTE faite (conception OK) ou au-delà ; logements entièrement « Terminé » relus au plus tous les 30 jours, les autres toutes les 20 h
    var ugs = Object.keys(L).filter(function (ug) { return L[ug].P.slice(1).some(function (p) { return /^ok$|cours|termin|valid|r[ée]alis|effectu/i.test(p); }); });
    /* v6.38 : on ne relit chaque jour que les logements où des travaux sont en cours (étape Réalisation en cours) ;
       travaux pas commencés : 1 fois par semaine ; travaux finis ou réceptionnés : 1 fois par mois ; 150 pages au plus par passage */
    var etat = function (ug) { var P = L[ug].P || [], r = String(P[2] || ''), rc = String(P[3] || '');
      if (/^ok$|termin|valid|effectu|r[ée]alis/i.test(rc) || /^ok$|termin|valid|effectu/i.test(r)) return 'fini'; if (/cours|d[ée]marr|planif/i.test(r)) return 'cours'; return 'avant'; };
    var todo = ugs.filter(function (ug) { var c = cache[ug]; if (!c) return true; var age = now - (c.at || 0), e = etat(ug);
      var fini = e === 'fini' || (c.l && c.l.length && c.l.every(function (l) { return /termin/i.test(l[1]); }));
      return age > (fini ? 30 * 864e5 : e === 'cours' ? 20 * 3600e3 : 7 * 864e5); });
    todo.sort(function (a, b) { var o = { cours: 0, avant: 1, fini: 2 }; return (o[etat(a)] - o[etat(b)]) || ((cache[a] || {}).at || 0) - ((cache[b] || {}).at || 0); }); todo = todo.slice(0, 150);
    ugs.forEach(function (ug) { if (todo.indexOf(ug) < 0 && cache[ug] && cache[ug].l) R[ug] = { t: cache[ug].at, l: cache[ug].l }; });
    msg('Pages Travaux : ' + todo.length + ' à lire (' + (ugs.length - todo.length) + ' déjà à jour)…');
    return pool(todo, 5, function (ug) { return lireUG(L[ug].id); }, function (d, n) { msg('Pages Travaux : <b>' + d + ' / ' + n + '</b>'); });
  }).then(function (P) {
    Object.keys(P).forEach(function (ug) { if (!P[ug]) return; cache[ug] = { at: now, l: P[ug] }; R[ug] = { t: now, l: P[ug] }; });
    try { localStorage.setItem(KC, JSON.stringify(cache)); } catch (e) { }
    Object.keys(R).forEach(function (ug) { if (!R[ug].l.length) delete R[ug]; });
    var nApres = 0; Object.keys(R).forEach(function (ug) { R[ug].l.forEach(function (l) { nApres += l[5].length; }); });
    msg('Lu : <b>' + Object.keys(R).length + '</b> logements avec photos (' + nApres + ' photos après travaux). En attente de la fin de la mise à jour principale…');
    return attendreGamma().then(function () {
      var s = JSON.stringify({ base: location.origin + '/photos/travaux/', ug: R }), SZ = 30000, n = Math.ceil(s.length / SZ), by = C.n || '', recs = [];
      for (var i = 0; i < n; i++) recs.push({ c: 'params', id: 'gphD' + (i + 1), updatedAt: now, data: { id: 'gphD' + (i + 1), v: s.slice(i * SZ, (i + 1) * SZ), updatedAt: now, by: by } });
      var seq = Promise.resolve(), paq = [];
      for (var j = 0; j < recs.length; j += 4) paq.push(recs.slice(j, j + 4));
      paq.forEach(function (p, q) { seq = seq.then(function () { msg('Envoi vers Évolud : ' + (q + 1) + ' / ' + paq.length); return api({ action: 'sync', since: now, records: p }); }); });
      return seq.then(function () { return api({ action: 'sync', since: now, records: [{ c: 'params', id: 'gphMeta', updatedAt: now, data: { id: 'gphMeta', v: { le: now, n: n, par: by, nUg: Object.keys(R).length, nApres: nApres }, updatedAt: now, by: by } }] }); })
        .then(function () { msg('✅ Photos envoyées : <b>' + Object.keys(R).length + '</b> logements, ' + nApres + ' photos après travaux. L\'appli clôture les tâches prouvées.'); });
    });
  }).catch(function (e) { msg('⚠️ Photos de travaux : ' + (e && e.message || e)); });
}
/* v6.38 : déjà envoyé aujourd'hui (par n'importe quel appareil) → on ne refait pas, sauf si on le demande */
function dejaFait() {
  var mn = new Date(); mn.setHours(0, 0, 0, 0);
  return api({ action: 'sync', since: mn.getTime(), records: [] }).then(function (j) {
    var m = (j.records || []).filter(function (x) { return x.c === 'params' && x.id === 'gphMeta' && x.data && x.data.v && x.data.v.le >= mn.getTime(); })[0];
    return m ? m.data.v : null; }).catch(function () { return null; });
}
setTimeout(function () { dejaFait().then(function (v) {
  if (!v) return run();
  msg('✅ Photos déjà envoyées aujourd\'hui à ' + new Date(v.le).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + (v.par ? ' par ' + v.par : '') + '. <a href="#" id="gph-re">Refaire quand même</a>');
  var a = document.getElementById('gph-re'); if (a) a.onclick = function (e) { e.preventDefault(); run(); };
}); }, 1500);
})();
