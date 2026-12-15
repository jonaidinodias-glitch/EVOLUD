/* Évolud Chantier – 📊 Réalisé jour par jour · conçu et développé par Saïd OUFQIR – fait par Saïd
   Module autonome (comme scen.js / guide.js) : s'ajoute à l'appli sans toucher aux autres modules.
   - Bouton « 📊 » flottant (à gauche, au-dessus du bouton logistique)
   - Compte à l'instant T les tâches réalisées par prestation (trappes BP, trappes BS, rampants, soufflage, GC, VMC…)
   - Réalisé aujourd'hui / hier / 7 jours / mois, et tableau jour par jour (30, 60 ou 90 jours)
   - Filtre par entreprise (BBNE, GDS, ISOWECK…) et recherche par UG
   - Export Excel (.csv) : récap par prestation + matrice jour × prestation
   Données : lues dans l'appli (tâches synchronisées), sinon import du fichier .csv de l'onglet « Taches » du Google Sheet serveur.
   Règle « réalisée » : tâche non supprimée avec une date de fin (terminée le) ou un statut fait / déposée Gamma.
   Date retenue : « terminée le », à défaut « déposée Gamma le ».
   API : window.EvoludRealise.open()
   v1.0 (Évolud v6.90) – fait par Saïd
*/
(function () {
  'use strict';
  if (window.EvoludRealise) return;
  var VERSION = 'realise-1.0';
  var KEYI = 'evolud_realise_import_v1';

  /* ---------- outils ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function jour(ts) { var d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function jourFr(k) { var p = k.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  var JS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  function jourSem(k) { var p = k.split('-'); return JS[new Date(+p[0], +p[1] - 1, +p[2]).getDay()]; }
  function addJ(k, n) { var p = k.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]); d.setDate(d.getDate() + n); return jour(d.getTime()); }
  function frDate(s) {   // « 30/11/2026 » ou « 2026-11-30 » → timestamp (midi local)
    if (!s) return 0; s = String(s).trim(); var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1], 12).getTime();
    m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return new Date(+m[1], +m[2] - 1, +m[3], 12).getTime();
    return 0;
  }
  function nb(n) { return (n || 0).toLocaleString('fr-FR'); }

  /* ---------- statuts ---------- */
  var FAITS = { fait: 1, faite: 1, termine: 1, terminee: 1, gamma: 1, realise: 1, realisee: 1, valide: 1, validee: 1, facture: 1, facturee: 1, ok: 1, 'deposee gamma': 1, 'deposee_gamma': 1 };
  var LIB = { a_faire: 'À faire', afaire: 'À faire', 'a faire': 'À faire', planifie: 'Planifiée', planifiee: 'Planifiée', dp: 'Attente diag (DP)', fait: 'Faite', gamma: 'Déposée Gamma', 'deposee gamma': 'Déposée Gamma', bloque: 'Bloquée', bloquee: 'Bloquée', en_cours: 'En cours' };
  function libStatut(s) { var n = norm(s); return LIB[n] || LIB[n.replace(/\s+/g, '_')] || (s ? String(s) : '—'); }
  function estAttenteDiag(s) { var n = norm(s); return n === 'dp' || /diag/.test(n); }

  /* ---------- recherche des tâches dans l'appli ---------- */
  function estTache(o) { return o && typeof o === 'object' && typeof o.id === 'string' && /^T-/.test(o.id) && typeof o.prest === 'string' && ('statut' in o || 'doneAt' in o || 'ug' in o); }
  function collecte(root, maxNodes, acc) {
    var seen = typeof WeakSet !== 'undefined' ? new WeakSet() : null, nodes = 0;
    (function walk(o, d) {
      if (!o || typeof o !== 'object' || d > 7 || ++nodes > maxNodes) return;
      if (seen) { if (seen.has(o)) return; seen.add(o); }
      if (o.nodeType || o === window) return;
      if (estTache(o)) { garde(acc, o); return; }
      if (o.data && estTache(o.data)) { garde(acc, o.data); return; }
      var ks; try { ks = Object.keys(o); } catch (e) { return; }
      for (var i = 0; i < ks.length; i++) { var v; try { v = o[ks[i]]; } catch (e) { continue; }
        if (typeof v === 'string') { if (v.length > 40 && v.length < 8e6 && (v[0] === '{' || v[0] === '[') && v.indexOf('"prest"') >= 0 && v.indexOf('"T-') >= 0) { try { walk(JSON.parse(v), d + 1); } catch (e) { } } }
        else if (v && typeof v === 'object') walk(v, d + 1); }
    })(root, 0);
  }
  function garde(acc, t) { var a = acc[t.id]; if (!a || (t.updatedAt || 0) >= (a.updatedAt || 0)) acc[t.id] = t; }
  var NATIFS = null;
  function depuisWindow(acc) {
    if (!NATIFS) { NATIFS = {}; try { var f = document.createElement('iframe'); f.style.display = 'none'; document.body.appendChild(f); Object.getOwnPropertyNames(f.contentWindow).forEach(function (k) { NATIFS[k] = 1; }); f.remove(); } catch (e) { } }
    var obj = {}; Object.getOwnPropertyNames(window).forEach(function (k) { if (NATIFS[k] || /^(webkit|on)/.test(k) || /^Evolud/.test(k)) return; try { var v = window[k]; if (v && typeof v === 'object') obj[k] = v; } catch (e) { } });
    collecte(obj, 1500000, acc);
  }
  function depuisLocal(acc) { var o = {}; try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k === 'evolud_k' || k === KEYI) continue; o[k] = localStorage.getItem(k); } } catch (e) { } collecte(o, 1500000, acc); }
  function depuisIDB(acc) {
    if (!window.indexedDB || !indexedDB.databases) return Promise.resolve();
    return indexedDB.databases().then(function (dbs) {
      return dbs.reduce(function (p, info) { return p.then(function () { if (!info.name) return; return new Promise(function (ok) {
        var rq; try { rq = indexedDB.open(info.name); } catch (e) { return ok(); }
        var fini = false, done = function () { if (!fini) { fini = true; ok(); } }; setTimeout(done, 8000);
        rq.onerror = done; rq.onupgradeneeded = function () { try { rq.transaction.abort(); } catch (e) { } done(); };
        rq.onsuccess = function () { var db = rq.result, names = [].slice.call(db.objectStoreNames), res = {}, n = names.length; if (!n) { db.close(); return done(); }
          try { var tx = db.transaction(names, 'readonly'); names.forEach(function (s) { var g = tx.objectStore(s).getAll(); g.onsuccess = function () { res[s] = g.result; if (--n === 0) { db.close(); collecte(res, 2000000, acc); done(); } }; g.onerror = function () { if (--n === 0) { db.close(); collecte(res, 2000000, acc); done(); } }; }); }
          catch (e) { db.close(); done(); } };
      }); }); }, Promise.resolve());
    }).catch(function () { });
  }

  /* ---------- import du .csv de l'onglet « Taches » ---------- */
  function parseCSV(txt) {
    var rows = [], row = [], f = '', q = false, i = 0, c, sep = ',';
    var l1 = txt.slice(0, txt.indexOf('\n') > 0 ? txt.indexOf('\n') : txt.length);
    if ((l1.match(/;/g) || []).length > (l1.match(/,/g) || []).length) sep = ';';
    if (txt.charCodeAt(0) === 0xFEFF) i = 1;
    for (; i < txt.length; i++) { c = txt[i];
      if (q) { if (c === '"') { if (txt[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true; else if (c === sep) { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  function depuisCSV(txt) {
    var rows = parseCSV(txt); if (rows.length < 2) return [];
    var h = rows[0].map(norm), col = function (re) { for (var i = 0; i < h.length; i++) if (re.test(h[i])) return i; return -1; };
    var cId = col(/^id$/), cUg = col(/^ug$/), cPr = col(/^prestation/), cEn = col(/^entreprise/), cSt = col(/^statut/), cTe = col(/^terminee/), cGa = col(/^gamma/), cSu = col(/^supprim/), cJs = col(/^json$/);
    var out = [];
    for (var r = 1; r < rows.length; r++) { var x = rows[r]; if (!x || !x[cId] || !/^T-/.test(x[cId])) continue;
      var t = null; if (cJs >= 0 && x[cJs]) { try { t = JSON.parse(x[cJs]); } catch (e) { t = null; } }
      if (!t || !estTache(t)) t = { id: x[cId], ug: x[cUg], prest: x[cPr] || '', ent: cEn >= 0 ? x[cEn] : '', statut: cSt >= 0 ? x[cSt] : '' };
      if (!t.doneAt && cTe >= 0) t.doneAt = frDate(x[cTe]); if (!t.gammaAt && cGa >= 0) t.gammaAt = frDate(x[cGa]);
      if (cSu >= 0 && /^(oui|true|1|x)$/i.test(String(x[cSu]).trim())) t.deleted = true;
      out.push(t); }
    return out;
  }

  /* ---------- calcul ---------- */
  var TACHES = [], SRC = '', LU = 0;
  function charge() {
    var acc = {};
    try { depuisWindow(acc); } catch (e) { }
    if (Object.keys(acc).length < 10) try { depuisLocal(acc); } catch (e) { }
    var p = Object.keys(acc).length >= 10 ? Promise.resolve() : depuisIDB(acc);
    return p.then(function () {
      var l = Object.keys(acc).map(function (k) { return acc[k]; });
      if (l.length >= 10) { SRC = 'appli (tâches synchronisées)'; }
      else { var imp = null; try { imp = JSON.parse(localStorage.getItem(KEYI) || 'null'); } catch (e) { }
        if (imp && imp.t && imp.t.length) { l = imp.t; SRC = 'fichier Taches importé le ' + imp.d; } else SRC = ''; }
      TACHES = l; LU = Date.now(); return l;
    });
  }
  function estSupprimee(t) { return !!(t.deleted || t.supprimee || t.del || t.delAt); }
  function dateFaite(t) { var d = +t.doneAt || 0; if (!d) d = +t.gammaAt || 0; if (!d && FAITS[norm(t.statut)] && t.doneTs) d = +t.doneTs; return d; }
  function estFaite(t) { return dateFaite(t) > 0 || !!FAITS[norm(t.statut)]; }
  function calc(f) {
    var auj = jour(Date.now()), hier = addJ(auj, -1), s7 = addJ(auj, -6), mois = auj.slice(0, 7);
    var P = {}, J = {}, ST = {}, tot = { faites: 0, total: 0, auj: 0, hier: 0, s7: 0, mois: 0, diag: 0, sansDate: 0 }, ents = {};
    TACHES.forEach(function (t) {
      if (estSupprimee(t)) return;
      var ent = String(t.ent || '').trim() || '—'; ents[ent] = 1;
      if (f.ent && ent !== f.ent) return;
      if (f.ug && String(t.ug || '').indexOf(f.ug) < 0) return;
      var pr = String(t.prest || '').trim() || '(sans prestation)';
      var p = P[pr] || (P[pr] = { n: pr, faites: 0, total: 0, auj: 0, hier: 0, s7: 0, mois: 0, diag: 0 });
      p.total++; tot.total++;
      var sl = libStatut(t.statut); ST[sl] = (ST[sl] || 0) + 1;
      if (estFaite(t)) {
        p.faites++; tot.faites++;
        var d = dateFaite(t);
        if (d) { var k = jour(d); var j = J[k] || (J[k] = { tot: 0, p: {} }); j.tot++; j.p[pr] = (j.p[pr] || 0) + 1;
          if (k === auj) { p.auj++; tot.auj++; } if (k === hier) { p.hier++; tot.hier++; } if (k >= s7) { p.s7++; tot.s7++; } if (k.slice(0, 7) === mois) { p.mois++; tot.mois++; } }
        else tot.sansDate++;
      } else if (estAttenteDiag(t.statut)) { p.diag++; tot.diag++; }
    });
    var lp = Object.keys(P).map(function (k) { return P[k]; }).sort(function (a, b) { return b.total - a.total || a.n.localeCompare(b.n); });
    return { P: lp, J: J, ST: ST, tot: tot, auj: auj, ents: Object.keys(ents).sort() };
  }

  /* ---------- export Excel (.csv ; séparateur point-virgule) ---------- */
  function telecharge(nom, lignes) {
    var txt = '﻿' + lignes.map(function (l) { return l.map(function (v) { v = String(v == null ? '' : v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(';'); }).join('\r\n');
    var b = new Blob([txt], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = nom; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  function exporter(r) {
    var auj = r.auj, l = [['Évolud – Réalisé au ' + jourFr(auj) + ' ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + (F.ent ? ' – ' + F.ent : '') + ' – fait par Saïd'], [],
      ['Prestation', 'Faites', 'Total', 'Reste à faire', 'dont attente diag', '% fait', "Aujourd'hui", 'Hier', '7 jours', 'Mois en cours']];
    r.P.forEach(function (p) { l.push([p.n, p.faites, p.total, p.total - p.faites, p.diag, p.total ? Math.round(p.faites / p.total * 100) + ' %' : '', p.auj, p.hier, p.s7, p.mois]); });
    l.push(['TOTAL', r.tot.faites, r.tot.total, r.tot.total - r.tot.faites, r.tot.diag, r.tot.total ? Math.round(r.tot.faites / r.tot.total * 100) + ' %' : '', r.tot.auj, r.tot.hier, r.tot.s7, r.tot.mois]);
    l.push([], ['Jour par jour']);
    var noms = r.P.map(function (p) { return p.n; });
    l.push(['Date', 'Jour', 'Total'].concat(noms));
    Object.keys(r.J).sort().reverse().forEach(function (k) { var j = r.J[k]; l.push([jourFr(k), jourSem(k), j.tot].concat(noms.map(function (n) { return j.p[n] || ''; }))); });
    telecharge('Evolud_Realise_' + auj + '.csv', l);
  }

  /* ---------- affichage ---------- */
  var root = null, F = { ent: '', ug: '', jours: 30 };
  function styles() {
    if (document.getElementById('erl-css')) return;
    var s = document.createElement('style'); s.id = 'erl-css';
    s.textContent = [
      '.erl-fab{position:fixed;left:max(14px,env(safe-area-inset-left));bottom:calc(206px + env(safe-area-inset-bottom));z-index:2147483000;width:50px;height:50px;border-radius:50%;border:0;background:#23355f;color:#fff;font:700 22px/50px system-ui,-apple-system,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.25);cursor:pointer}',
      '.erl{position:fixed;inset:0;z-index:2147483100;background:#eef1f6;color:#1d2433;font:15px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;overflow:auto;display:none;-webkit-overflow-scrolling:touch}.erl.open{display:block}',
      '.erl *{box-sizing:border-box}',
      '.erl-top{position:sticky;top:0;z-index:2;background:#23355f;color:#fff;padding:calc(10px + env(safe-area-inset-top)) 12px 10px;display:flex;align-items:center;gap:8px}',
      '.erl-top h1{font-size:18px;margin:0;flex:1}',
      '.erl-b{border:0;border-radius:10px;padding:9px 12px;font:600 14px system-ui,sans-serif;background:#fff;color:#23355f;cursor:pointer}.erl-b.p{background:#2f6fed;color:#fff}.erl-b.g{background:#e4e9f2}',
      '.erl-m{max-width:1100px;margin:0 auto;padding:12px 12px calc(110px + env(safe-area-inset-bottom))}',
      '.erl-src{font-size:13px;color:#5a6478;margin:2px 0 10px}',
      '.erl-k{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-bottom:12px}',
      '.erl-kc{background:#fff;border-radius:14px;padding:12px;box-shadow:0 1px 3px rgba(0,0,0,.06)}.erl-kc b{display:block;font-size:26px;color:#23355f}.erl-kc span{font-size:13px;color:#5a6478}',
      '.erl-c{background:#fff;border-radius:14px;padding:12px;margin-bottom:12px;box-shadow:0 1px 3px rgba(0,0,0,.06)}.erl-c h2{font-size:16px;margin:0 0 8px}',
      '.erl-f{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}.erl-f select,.erl-f input{font:15px system-ui,sans-serif;padding:9px 10px;border:1px solid #cdd5e3;border-radius:10px;background:#fff;min-width:0}',
      '.erl-t{width:100%;border-collapse:collapse;font-size:14px}.erl-t th{text-align:right;font-weight:600;color:#5a6478;padding:6px;border-bottom:1px solid #e1e6ef;white-space:nowrap}.erl-t th:first-child,.erl-t td:first-child{text-align:left}',
      '.erl-t td{text-align:right;padding:7px 6px;border-bottom:1px solid #f0f2f7;white-space:nowrap}.erl-t tr.tot td{font-weight:700;border-top:2px solid #23355f}',
      '.erl-sc{overflow-x:auto;-webkit-overflow-scrolling:touch}',
      '.erl-bar{height:8px;background:#e4e9f2;border-radius:4px;overflow:hidden;min-width:60px}.erl-bar i{display:block;height:100%;background:#1f9d55}',
      '.erl-z{color:#b0b7c5}.erl-n{color:#1f9d55;font-weight:700}',
      '.erl-ch{display:flex;align-items:flex-end;gap:2px;height:120px;padding-top:6px;overflow-x:auto}.erl-ch div{flex:1 0 10px;background:#2f6fed;border-radius:3px 3px 0 0;min-height:1px;position:relative}.erl-ch div.we{background:#9db8f5}',
      '.erl-chips{display:flex;flex-wrap:wrap;gap:4px;white-space:normal}.erl-chips span{background:#eef1f6;border-radius:8px;padding:2px 7px;font-size:12px}',
      '.erl-vide{padding:20px;text-align:center;color:#5a6478}',
      '.erl-ts{position:fixed;left:50%;bottom:calc(90px + env(safe-area-inset-bottom));transform:translateX(-50%);background:#23355f;color:#fff;padding:10px 16px;border-radius:10px;font-size:14px;display:none;z-index:2147483300}'
    ].join('\n');
    document.head.appendChild(s);
  }
  function toast(t) { var e = document.getElementById('erl-ts'); if (!e) { e = document.createElement('div'); e.id = 'erl-ts'; e.className = 'erl-ts'; document.body.appendChild(e); } e.textContent = t; e.style.display = 'block'; clearTimeout(e._t); e._t = setTimeout(function () { e.style.display = 'none'; }, 3000); }

  function rendu() {
    if (!root) return;
    var m = root.querySelector('.erl-m');
    if (!TACHES.length) {
      m.innerHTML = '<div class="erl-c erl-vide"><p><b>Aucune tâche trouvée dans l\'appli sur cet appareil.</b></p><p>Ouvre d\'abord Évolud et laisse la synchro se faire, puis touche « Actualiser ».</p><p>Sinon : importe le fichier .csv de l\'onglet « Taches » du Google Sheet serveur (Fichier → Télécharger → .csv).</p><p><button class="erl-b p" data-a="imp">📥 Importer le .csv Taches</button></p></div>';
      return;
    }
    var r = calc(F), t = r.tot, pc = t.total ? Math.round(t.faites / t.total * 100) : 0;
    var h = '<div class="erl-src">Source : ' + esc(SRC) + ' · lu à ' + new Date(LU).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + ' · tâches supprimées exclues</div>';
    h += '<div class="erl-f"><select data-f="ent"><option value="">Toutes entreprises</option>' + r.ents.map(function (e) { return '<option' + (F.ent === e ? ' selected' : '') + '>' + esc(e) + '</option>'; }).join('') + '</select>' +
      '<input data-f="ug" inputmode="numeric" placeholder="UG…" value="' + esc(F.ug) + '" style="width:110px">' +
      '<select data-f="jours">' + [30, 60, 90, 365].map(function (n) { return '<option value="' + n + '"' + (F.jours === n ? ' selected' : '') + '>' + n + ' jours</option>'; }).join('') + '</select></div>';
    h += '<div class="erl-k">' +
      '<div class="erl-kc"><b>' + nb(t.faites) + '</b><span>tâches réalisées sur ' + nb(t.total) + ' (' + pc + ' %)</span></div>' +
      '<div class="erl-kc"><b>' + nb(t.auj) + '</b><span>aujourd\'hui (' + jourFr(r.auj) + ')</span></div>' +
      '<div class="erl-kc"><b>' + nb(t.hier) + '</b><span>hier</span></div>' +
      '<div class="erl-kc"><b>' + nb(t.s7) + '</b><span>7 derniers jours</span></div>' +
      '<div class="erl-kc"><b>' + nb(t.mois) + '</b><span>mois en cours</span></div>' +
      '<div class="erl-kc"><b>' + nb(t.total - t.faites) + '</b><span>reste à faire · dont ' + nb(t.diag) + ' attente diag</span></div></div>';
    h += '<div class="erl-c"><h2>Par prestation – à l\'instant T</h2><div class="erl-sc"><table class="erl-t"><thead><tr><th>Prestation</th><th>Faites</th><th>Total</th><th>Reste</th><th>Att. diag</th><th>%</th><th>Auj.</th><th>Hier</th><th>7 j</th><th>Mois</th></tr></thead><tbody>';
    r.P.forEach(function (p) { var q = p.total ? Math.round(p.faites / p.total * 100) : 0;
      h += '<tr><td>' + esc(p.n) + '</td><td><b>' + nb(p.faites) + '</b></td><td>' + nb(p.total) + '</td><td>' + nb(p.total - p.faites) + '</td><td' + (p.diag ? '' : ' class="erl-z"') + '>' + nb(p.diag) + '</td><td><div class="erl-bar" title="' + q + ' %"><i style="width:' + q + '%"></i></div>' + q + ' %</td>' +
        '<td' + (p.auj ? ' class="erl-n"' : ' class="erl-z"') + '>' + nb(p.auj) + '</td><td' + (p.hier ? '' : ' class="erl-z"') + '>' + nb(p.hier) + '</td><td>' + nb(p.s7) + '</td><td>' + nb(p.mois) + '</td></tr>'; });
    h += '<tr class="tot"><td>TOTAL</td><td>' + nb(t.faites) + '</td><td>' + nb(t.total) + '</td><td>' + nb(t.total - t.faites) + '</td><td>' + nb(t.diag) + '</td><td>' + pc + ' %</td><td>' + nb(t.auj) + '</td><td>' + nb(t.hier) + '</td><td>' + nb(t.s7) + '</td><td>' + nb(t.mois) + '</td></tr></tbody></table></div>';
    if (t.sansDate) h += '<div class="erl-src">' + nb(t.sansDate) + ' tâche(s) faite(s) sans date de fin : comptées dans « Faites », pas dans le jour par jour.</div>';
    h += '</div>';
    // jour par jour
    var jours = [], k = r.auj; for (var i = 0; i < F.jours; i++) { jours.push(k); k = addJ(k, -1); }
    var max = 1; jours.forEach(function (d) { if (r.J[d] && r.J[d].tot > max) max = r.J[d].tot; });
    h += '<div class="erl-c"><h2>Jour par jour – ' + F.jours + ' derniers jours</h2><div class="erl-ch">' + jours.slice().reverse().map(function (d) { var n = r.J[d] ? r.J[d].tot : 0, we = /^(sam|dim)/.test(jourSem(d)); return '<div class="' + (we ? 'we' : '') + '" style="height:' + Math.round(n / max * 100) + '%" title="' + jourFr(d) + ' : ' + n + '"></div>'; }).join('') + '</div>';
    h += '<div class="erl-sc"><table class="erl-t"><thead><tr><th>Date</th><th>Total</th><th style="text-align:left">Détail</th></tr></thead><tbody>';
    jours.forEach(function (d) { var j = r.J[d]; if (!j) return;
      h += '<tr><td>' + jourSem(d) + ' ' + jourFr(d) + '</td><td><b>' + j.tot + '</b></td><td style="text-align:left"><div class="erl-chips">' + Object.keys(j.p).sort(function (a, b) { return j.p[b] - j.p[a]; }).map(function (n) { return '<span>' + esc(n) + ' : <b>' + j.p[n] + '</b></span>'; }).join('') + '</div></td></tr>'; });
    h += '</tbody></table></div></div>';
    h += '<div class="erl-c"><h2>Statuts</h2><div class="erl-chips">' + Object.keys(r.ST).sort(function (a, b) { return r.ST[b] - r.ST[a]; }).map(function (s) { return '<span>' + esc(s) + ' : <b>' + nb(r.ST[s]) + '</b></span>'; }).join('') + '</div></div>';
    h += '<div class="erl-src">Réalisée = date de fin (planning Excel / appli) ou déposée dans Gamma. ' + VERSION + ' – fait par Saïd</div>';
    m.innerHTML = h;
    m._r = r;
  }
  function importer() {
    var i = document.createElement('input'); i.type = 'file'; i.accept = '.csv,text/csv,text/plain';
    i.onchange = function () { var f = i.files && i.files[0]; if (!f) return; var rd = new FileReader();
      rd.onload = function () { var l = depuisCSV(String(rd.result || '')); if (!l.length) { toast('Fichier non reconnu (onglet Taches attendu)'); return; }
        TACHES = l; SRC = 'fichier ' + f.name; LU = Date.now();
        var leger = l.map(function (t) { return { id: t.id, ug: t.ug, prest: t.prest, ent: t.ent, statut: t.statut, doneAt: t.doneAt || 0, gammaAt: t.gammaAt || 0, deleted: t.deleted ? 1 : 0, updatedAt: t.updatedAt || 0 }; });
        try { localStorage.setItem(KEYI, JSON.stringify({ d: new Date().toLocaleString('fr-FR'), t: leger })); } catch (e) { }
        toast(nb(l.length) + ' tâches importées'); rendu(); };
      rd.readAsText(f, 'utf-8'); };
    i.click();
  }
  function construit() {
    styles(); if (root) return;
    root = document.createElement('div'); root.className = 'erl';
    root.innerHTML = '<div class="erl-top"><button class="erl-b g" data-a="x">✕</button><h1>📊 Réalisé</h1><button class="erl-b" data-a="maj" title="Actualiser">🔄</button><button class="erl-b" data-a="imp" title="Importer le .csv Taches">📥</button><button class="erl-b p" data-a="xls">Excel</button></div><div class="erl-m"><div class="erl-vide">Lecture des tâches…</div></div>';
    root.addEventListener('click', function (e) { var b = e.target.closest('[data-a]'); if (!b) return; var a = b.getAttribute('data-a');
      if (a === 'x') fermer(); else if (a === 'maj') actualise(); else if (a === 'imp') importer();
      else if (a === 'xls') { var m = root.querySelector('.erl-m'); if (m._r) exporter(m._r); else toast('Rien à exporter'); } });
    root.addEventListener('change', function (e) { var f = e.target.getAttribute('data-f'); if (!f) return; F[f] = f === 'jours' ? +e.target.value : e.target.value; rendu(); });
    root.addEventListener('input', function (e) { if (e.target.getAttribute('data-f') === 'ug') { F.ug = e.target.value.trim(); clearTimeout(root._u); root._u = setTimeout(rendu, 300); } });
    document.body.appendChild(root);
  }
  function actualise() { var m = root.querySelector('.erl-m'); m.innerHTML = '<div class="erl-vide">Lecture des tâches…</div>'; setTimeout(function () { charge().then(rendu, rendu); }, 30); }
  function ouvrir() { construit(); root.classList.add('open'); actualise(); }
  function fermer() { if (root) root.classList.remove('open'); }
  function fab() {
    if (!document.body) return; styles();
    if (!document.querySelector('.erl-fab')) { var b = document.createElement('button'); b.className = 'erl-fab'; b.textContent = '📊'; b.title = 'Réalisé jour par jour'; b.onclick = ouvrir; document.body.appendChild(b); }
  }

  window.EvoludRealise = { open: ouvrir, close: fermer, version: VERSION, _test: { depuisCSV: depuisCSV, calc: function (f) { return calc(f || F); }, set: function (l) { TACHES = l; SRC = 'test'; LU = Date.now(); }, estFaite: estFaite } };
  function go() { fab(); setInterval(fab, 3000); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
