/* Évolud Chantier – 🎯 Scénarios réels · conçu et développé par Saïd OUFQIR – fait par Saïd
   Module autonome (lecture seule, comme realise.js) : reclasse chaque logement dans le bon scénario
   d'après les travaux réellement commandés (lignes du bon de commande Gamma), selon la grille officielle
   des 14 scénarios, et le compare au scénario commandé (g.sc) pour repérer les logements à réaffecter.
   Données : lues via le module scen.js (mêmes données Gamma de l'appli) ; sinon import du .csv « Détail BdC ».
   API : window.EvoludScenReel.open()
*/
(function () {
  'use strict';
  if (window.EvoludScenReel) return;
  var VERSION = 'scenreel-1.1';
  var KEYI = 'evolud_scenreel_import_v1';
  var root = null, DATA = [], SRC = '';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019\-]/g, ' '); }
  function num(s) { if (s == null || s === '') return NaN; if (typeof s === 'number') return s; s = String(s).replace(/[€\s\u00a0\u202f]/g, ''); if (s.indexOf(',') >= 0) { s = s.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); } return s === '' ? NaN : parseFloat(s); }
  function eur(n) { return (isFinite(n) ? n : 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }); }
  function nb(n) { return (n || 0).toLocaleString('fr-FR'); }
  function scNum(v) { var m = /\d+/.exec(String(v == null ? '' : v)); return m ? parseInt(m[0], 10) : 0; }

  /* ---------- grille des 14 scénarios ---------- */
  var SC = { 1: ['R', 'C', 'Vi'], 2: ['C', 'Vi', 'P'], 3: ['R', 'C', 'Vi', 'M', 'P'], 4: ['C'], 5: ['C', 'P'], 6: ['C', 'M', 'P'], 7: ['Vi'], 8: ['Vi', 'P'], 9: ['Vi', 'M', 'P'], 10: ['Vr'], 11: ['Vr', 'P'], 12: ['Vr', 'M', 'P'], 13: ['M', 'P', 'R', 'C', 'Vi', 'ITI'], 14: ['M', 'P', 'R', 'C', 'Vi', 'ITI'] };
  var LIB = { 1: 'Rampants + Combles + VMC', 2: 'Combles + VMC + Portes', 3: 'Rampants+Combles+VMC+Menuis+Portes', 4: 'Iso Combles', 5: 'Combles + Portes', 6: 'Combles + Menuis + Portes', 7: 'Install VMC', 8: 'VMC + Portes', 9: 'VMC + Menuis + Portes', 10: 'Rempl VMC', 11: 'Rempl VMC + Portes', 12: 'Rempl VMC + Menuis + Portes', 13: 'Complet + ITI 1 mur', 14: 'Complet + ITI 2 murs' };
  function sameSet(a, b) { if (a.length !== b.length) return false; for (var i = 0; i < b.length; i++) if (a.indexOf(b[i]) < 0) return false; return true; }
  function detecte(designations) {
    var d = { R: 0, C: 0, Vi: 0, Vr: 0, M: 0, P: 0, ITI: 0 };
    designations.forEach(function (raw) {
      var a = norm(raw);
      if (/rampant/.test(a)) d.R++;
      if (/combles perdus/.test(a) || /insufflation/.test(a)) d.C++;
      if (/installation d une vmc/.test(a) || /sortie de ventilation speciale vmc/.test(a) || /extracteur d air pour vmr/.test(a)) d.Vi++;
      if (/remplac/.test(a) && (/vmc/.test(a) || /ventilation meca/.test(a))) d.Vr++;
      if (/chassis exterieur/.test(a) || /bloc porte fenetre/.test(a) || /vantail ouvrant oscillo/.test(a)) d.M++;
      if (/bloc porte d entree/.test(a) || /porte d entree/.test(a)) d.P++;
      if (/cloison de doublage isolante thermique/.test(a)) d.ITI++;
    });
    return d;
  }
  function classe(d) {
    var set = []; ['R', 'C', 'Vi', 'Vr', 'M', 'P', 'ITI'].forEach(function (k) { if (d[k] > 0) set.push(k); });
    if (set.indexOf('ITI') >= 0) { var s2 = d.ITI >= 2 ? 14 : 13; return { s: s2, exact: sameSet(set, SC[s2]), set: set }; }
    var best = 4, bj = -1;
    for (var s in SC) { if (SC[s].indexOf('ITI') >= 0) continue; var req = SC[s]; var inter = 0; req.forEach(function (x) { if (set.indexOf(x) >= 0) inter++; }); var u = {}; req.concat(set).forEach(function (x) { u[x] = 1; }); var uni = Object.keys(u).length; var j = uni ? inter / uni : 0; if (j > bj || (j === bj && req.length > SC[best].length)) { bj = j; best = +s; } }
    return { s: best, exact: sameSet(set, SC[best]), set: set };
  }

  /* ---------- attribution par entreprise ---------- */
  var ENTS = ['BBNE', 'GDS', 'ISOWECK'];
  function entiteDe(raw) {
    var a = norm(raw);
    if (/installation d une vmc|sortie de ventilation|forfait entrees d air|entree d air|extracteur d air|\bvm[cr]\b|ventilation mec/.test(a)) return 'GDS';
    if (/combles perdus par insufflation|insufflation|evacuation de laine/.test(a)) return 'ISOWECK';
    return 'BBNE';
  }

  /* ---------- récupération des logements Gamma (via scen.js) ---------- */
  function lignesDe(g) {
    var out = []; if (!g || !g.bdc) return out;
    (g.bdc.l || []).forEach(function (l) { if (l && l[0]) out.push(l[0]); });
    (g.bdc.sec || []).forEach(function (s) { (s && s[3] || []).forEach(function (l) { if (l && l[0]) out.push(l[0]); }); });
    return out;
  }
  function depuisLocal() { var o = {}; try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k === KEYI || k === 'evolud_k') continue; o[k] = localStorage.getItem(k); } } catch (e) { } return o; }
  function depuisIDB() {
    if (!window.indexedDB || !indexedDB.databases) return Promise.resolve({});
    return indexedDB.databases().then(function (dbs) {
      var acc = {};
      return dbs.reduce(function (p, info) { return p.then(function () { if (!info.name) return; return new Promise(function (ok) {
        var rq; try { rq = indexedDB.open(info.name); } catch (e) { return ok(); }
        var fini = false, done = function () { if (!fini) { fini = true; ok(); } }; setTimeout(done, 8000);
        rq.onerror = done; rq.onupgradeneeded = function () { try { rq.transaction.abort(); } catch (e) { } done(); };
        rq.onsuccess = function () { var db = rq.result, names = [].slice.call(db.objectStoreNames), n = names.length; if (!n) { db.close(); return done(); }
          try { var tx = db.transaction(names, 'readonly'); names.forEach(function (s) { var gg = tx.objectStore(s).getAll(); gg.onsuccess = function () { acc['idb_' + info.name + '_' + s] = gg.result; if (--n === 0) { db.close(); done(); } }; gg.onerror = function () { if (--n === 0) { db.close(); done(); } }; }); } catch (e) { db.close(); done(); }
        };
      }); }); }, Promise.resolve()).then(function () { return acc; });
    }).catch(function () { return {}; });
  }
  function vide(G) { return !G || typeof G !== 'object' || !Object.keys(G).length; }
  function rechercher(src, max) { try { if (window.EvoludScen && window.EvoludScen._test && window.EvoludScen._test.search) return window.EvoludScen._test.search(src, max || 400000); } catch (e) { } return null; }
  // 1) scanne les variables en mémoire de l'appli (méthode fiable de scen.js, marche même sans indexedDB.databases)
  var NATIFS = null;
  function chercheWindow() {
    if (!NATIFS) { NATIFS = {}; try { var f = document.createElement('iframe'); f.style.display = 'none'; document.body.appendChild(f); Object.getOwnPropertyNames(f.contentWindow).forEach(function (k) { NATIFS[k] = 1; }); f.remove(); } catch (e) { } }
    var obj = {}; Object.getOwnPropertyNames(window).forEach(function (k) { if (NATIFS[k] || /^(webkit|on)/.test(k) || k === 'EvoludScen' || k === 'EvoludScenReel' || k === 'EvoludTuto') return; try { var v = window[k]; if (v && typeof v === 'object') obj[k] = v; } catch (e) { } });
    return rechercher(obj, 400000);
  }
  function recupG() {
    var imp = null; try { imp = JSON.parse(localStorage.getItem(KEYI) || 'null'); } catch (e) { }
    // 1) mémoire vive de l'appli (prioritaire, fiable sur iPhone)
    var G = null; try { G = chercheWindow(); } catch (e) { }
    if (!vide(G)) return Promise.resolve({ G: G, imp: imp });
    // 2) IndexedDB + localStorage
    return depuisIDB().then(function (idb) {
      var r = depuisLocal(); for (var k in idb) r[k] = idb[k];
      var G2 = rechercher(r, 600000);
      // 3) import mémorisé par le module Scénarios
      if (vide(G2)) { try { var gi = JSON.parse(localStorage.getItem('evolud_scen_gamma_import_v1') || 'null'); if (gi && gi.data) G2 = gi.data; } catch (e) { } }
      return { G: G2, imp: imp };
    });
  }
  function construire(G) {
    var rows = [];
    for (var k in G) { var g = G[k]; if (!g || !g.bdc) continue;
      var des = lignesDe(g); var d = detecte(des); var c = classe(d);
      var ents = {}; des.forEach(function (x) { var e = entiteDe(x); ents[e] = ents[e] || { pres: 1 }; });
      rows.push({ ug: k, cite: g.cite || '', ht: num(g.bdc.tot) || 0, scReel: c.s, exact: c.exact, scCom: scNum(g.sc), comp: c.set.join(', '), ents: ents, euro: false });
    }
    return rows;
  }
  function depuisImport(txt) {
    var rows = parseCSV(txt); if (rows.length < 2) return [];
    var h = rows[0].map(norm), col = function (re) { for (var i = 0; i < h.length; i++) if (re.test(h[i])) return i; return -1; };
    var cUG = col(/code ug|^ug$|id ug/), cArt = col(/article|designation|libelle|prestation/), cHT = col(/sous.?total|montant ht|total ht/), cCite = col(/cite|logts/), cCot = col(/cotraitant|entreprise|sous.?trait/);
    if (cUG < 0 || cArt < 0) return [];
    var map = {};
    for (var i = 1; i < rows.length; i++) { var r = rows[i]; var ug = (r[cUG] || '').trim(); if (!ug) continue; var m = (map[ug] = map[ug] || { des: [], ht: 0, cite: '', ents: {} });
      var des = r[cArt] || ''; m.des.push(des); var ht = cHT >= 0 ? (num(r[cHT]) || 0) : 0; m.ht += ht;
      if (cCite >= 0 && r[cCite]) m.cite = r[cCite];
      var e = (cCot >= 0 && r[cCot] && String(r[cCot]).trim()) ? String(r[cCot]).trim().toUpperCase() : entiteDe(des);
      (m.ents[e] = m.ents[e] || { pres: 1, ht: 0 }).ht += ht; }
    var out = []; for (var u in map) { var mm = map[u]; var c = classe(detecte(mm.des)); out.push({ ug: u, cite: mm.cite, ht: mm.ht, scReel: c.s, exact: c.exact, scCom: 0, comp: c.set.join(', '), ents: mm.ents, euro: true }); }
    return out;
  }
  function parseCSV(txt) {
    txt = txt.replace(/^\ufeff/, ''); var sep = (txt.split('\n')[0].split(';').length > txt.split('\n')[0].split(',').length) ? ';' : ',';
    var rows = [], i = 0, f = '', row = [], q = false, c;
    while (i < txt.length) { c = txt[i];
      if (q) { if (c === '"') { if (txt[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else { if (c === '"') q = true; else if (c === sep) { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
      i++;
    } if (f.length || row.length) { row.push(f); rows.push(row); } return rows.filter(function (r) { return r.some(function (x) { return x && x.trim(); }); });
  }

  /* ---------- UI ---------- */
  function styles() {
    if (document.getElementById('esr-css')) return;
    var s = document.createElement('style'); s.id = 'esr-css';
    s.textContent = [
      '.esr-fab{position:fixed;left:max(14px,env(safe-area-inset-left));bottom:calc(262px + env(safe-area-inset-bottom));z-index:2147483000;width:50px;height:50px;border-radius:50%;border:0;background:#1F3864;color:#fff;font:700 22px/50px system-ui,-apple-system,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.25);cursor:pointer}',
      '.esr{position:fixed;inset:0;z-index:2147483100;background:#eef1f6;color:#1d2433;font:15px/1.4 -apple-system,"Segoe UI",Roboto,sans-serif;overflow:auto;display:none}.esr.open{display:block}',
      '.esr-top{position:sticky;top:0;z-index:2;background:#1F3864;color:#fff;padding:calc(10px + env(safe-area-inset-top)) 12px 10px;display:flex;align-items:center;gap:8px}.esr-top h1{font-size:17px;margin:0;flex:1}',
      '.esr-b{background:rgba(255,255,255,.16);color:#fff;border:0;border-radius:9px;padding:8px 11px;font-size:14px;cursor:pointer}.esr-b.p{background:#2e7d32}.esr-b.g{background:rgba(255,255,255,.1)}',
      '.esr-m{max-width:1100px;margin:0 auto;padding:12px 12px calc(120px + env(safe-area-inset-bottom))}',
      '.esr-k{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-bottom:12px}',
      '.esr-kpi{background:#fff;border-radius:14px;padding:12px;box-shadow:0 1px 3px rgba(0,0,0,.06)}.esr-kpi .v{font-size:24px;font-weight:800;color:#1F3864}.esr-kpi .l{color:#5a6478;font-size:12px;margin-top:4px}.esr-kpi.r .v{color:#C00000}',
      '.esr-c{background:#fff;border-radius:14px;padding:12px;margin-bottom:12px;box-shadow:0 1px 3px rgba(0,0,0,.06)}.esr-c h2{font-size:16px;margin:0 0 10px;color:#1F3864}',
      '.esr-t{width:100%;border-collapse:collapse;font-size:14px}.esr-t th{text-align:right;color:#5a6478;font-weight:600;padding:6px;border-bottom:1px solid #e1e6ef;white-space:nowrap}.esr-t th:first-child,.esr-t td:first-child{text-align:left}.esr-t td{text-align:right;padding:7px 6px;border-bottom:1px solid #f0f2f7}',
      '.esr-bar{height:8px;border-radius:4px;background:#eef1f6;overflow:hidden;min-width:60px}.esr-bar i{display:block;height:100%;background:linear-gradient(90deg,#2F5597,#4fe3d6)}',
      '.esr-f{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}.esr-f select,.esr-f input{font:15px system-ui;padding:9px 10px;border:1px solid #cdd5e3;border-radius:10px;background:#fff}',
      '.esr-tag{display:inline-block;padding:2px 8px;border-radius:20px;font-size:12px;font-weight:600}.esr-tag.ok{background:#e2efda;color:#2e7d32}.esr-tag.ko{background:#fff2cc;color:#9a6a00}.esr-tag.ch{background:#fde0e0;color:#C00000}',
      '.esr-vide{background:#fff;border-radius:14px;padding:18px;text-align:center;color:#5a6478}',
      '.esr-ts{position:fixed;left:50%;bottom:calc(90px + env(safe-area-inset-bottom));transform:translateX(-50%);background:#1F3864;color:#fff;padding:10px 16px;border-radius:10px;font-size:14px;display:none;z-index:2147483300}'
    ].join('');
    document.head.appendChild(s);
  }
  function toast(t) { var e = document.getElementById('esr-ts'); if (!e) { e = document.createElement('div'); e.id = 'esr-ts'; e.className = 'esr-ts'; document.body.appendChild(e); } e.textContent = t; e.style.display = 'block'; clearTimeout(e._t); e._t = setTimeout(function () { e.style.display = 'none'; }, 3000); }
  function telecharge(nom, lignes) {
    var txt = '\ufeff' + lignes.map(function (l) { return l.map(function (v) { v = String(v == null ? '' : v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(';'); }).join('\r\n');
    var b = new Blob([txt], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = nom; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  var F = { filtre: 'tous', q: '', ent: 'Tous' };
  function render() {
    var m = root.querySelector('.esr-m'); if (!DATA.length) {
      m.innerHTML = '<div class="esr-vide"><p><b>Aucune donnée Gamma trouvée sur cet appareil.</b></p><p>Ouvre Évolud et laisse la synchro Gamma se faire, puis touche 🔄. Sinon importe le fichier <b>Détail BdC</b> (.csv).</p><p><button class="esr-b p" data-a="imp">📥 Importer le .csv Détail BdC</button></p></div>'; return;
    }
    var syn = {}, exact = 0, areaff = 0, totHt = 0;
    DATA.forEach(function (r) { (syn[r.scReel] = syn[r.scReel] || { n: 0, ht: 0 }); syn[r.scReel].n++; syn[r.scReel].ht += r.ht; if (r.exact) exact++; if (r.scCom && r.scCom !== r.scReel) areaff++; totHt += r.ht; });
    var hasCom = DATA.some(function (r) { return r.scCom; });
    var k = [['Logements', nb(DATA.length), ''], ['Travaux HT', eur(totHt), ''], ['Scénario conforme', exact + ' / ' + DATA.length, ''], ['À réaffecter', hasCom ? nb(areaff) : '—', 'r']];
    var h = '<div class="esr-k">' + k.map(function (x) { return '<div class="esr-kpi ' + x[2] + '"><div class="v">' + x[1] + '</div><div class="l">' + x[0] + '</div></div>'; }).join('') + '</div>';
    var mx = Math.max.apply(null, Object.keys(syn).map(function (s) { return syn[s].n; }).concat([1]));
    h += '<div class="esr-c"><h2>Répartition par scénario réel</h2><table class="esr-t"><thead><tr><th>Scénario</th><th>Logts</th><th>Montant HT</th><th style="width:28%">Poids</th></tr></thead><tbody>';
    Object.keys(syn).sort(function (a, b) { return syn[b].n - syn[a].n; }).forEach(function (s) { h += '<tr><td><b>Sc ' + s + '</b> · ' + esc(LIB[s] || '') + '</td><td>' + nb(syn[s].n) + '</td><td>' + eur(syn[s].ht) + '</td><td><div class="esr-bar"><i style="width:' + (syn[s].n / mx * 100).toFixed(0) + '%"></i></div></td></tr>'; });
    h += '</tbody></table></div>';
    // par entreprise
    var ET = {}; ENTS.forEach(function (e) { ET[e] = { ht: 0, ug: 0 }; });
    var euro = DATA.some(function (r) { return r.euro; });
    DATA.forEach(function (r) { for (var e in (r.ents || {})) { if (!ET[e]) ET[e] = { ht: 0, ug: 0 }; ET[e].ug++; ET[e].ht += (r.ents[e].ht || 0); } });
    var mxe = Math.max.apply(null, Object.keys(ET).map(function (e) { return ET[e].ht || ET[e].ug; }).concat([1]));
    h += '<div class="esr-c"><h2>Travaux par entreprise</h2>';
    h += '<div class="esr-f">' + ['Tous'].concat(Object.keys(ET)).map(function (e) { return '<button type="button" class="esr-chip' + (F.ent === e ? ' on' : '') + '" data-ent="' + esc(e) + '">' + esc(e) + '</button>'; }).join('') + '</div>';
    h += '<table class="esr-t"><tbody>';
    Object.keys(ET).sort(function (a, b) { return (ET[b].ht || ET[b].ug) - (ET[a].ht || ET[a].ug); }).forEach(function (e) { h += '<tr><td><b>' + esc(e) + '</b></td><td>' + nb(ET[e].ug) + ' logt</td><td>' + (euro ? eur(ET[e].ht) : '—') + '</td><td style="width:34%"><div class="esr-bar"><i style="width:' + ((ET[e].ht || ET[e].ug) / mxe * 100).toFixed(0) + '%"></i></div></td></tr>'; });
    h += '</tbody></table>' + (euro ? '' : '<p style="color:#8a93a6;font-size:12px;margin:8px 0 0">Montants € : importe le fichier « Détail BdC » (📥). Sinon, répartition d\'après le type de prestation.</p>') + '</div>';
    // liste
    var opts = ['tous', 'areaff', 'atyp'].map(function (v) { return '<option value="' + v + '"' + (F.filtre === v ? ' selected' : '') + '>' + ({ tous: 'Tous les logements', areaff: 'À réaffecter (commandé ≠ réel)', atyp: 'Combinaisons atypiques' }[v]) + '</option>'; }).join('');
    h += '<div class="esr-f"><select data-f="filtre">' + opts + '</select><input data-f="q" placeholder="UG…" value="' + esc(F.q) + '" style="width:120px"></div>';
    var list = DATA.filter(function (r) { if (F.filtre === 'areaff' && !(r.scCom && r.scCom !== r.scReel)) return false; if (F.filtre === 'atyp' && r.exact) return false; if (F.ent !== 'Tous' && !(r.ents && r.ents[F.ent])) return false; if (F.q && String(r.ug).indexOf(F.q) < 0) return false; return true; });
    list.sort(function (a, b) { return b.ht - a.ht; });
    h += '<div class="esr-c"><h2>' + nb(list.length) + ' logement(s)' + (F.ent !== 'Tous' ? ' · ' + esc(F.ent) : '') + '</h2><table class="esr-t"><thead><tr><th>UG</th><th>Cité</th><th>HT</th><th>Commandé</th><th>Réel</th><th>État</th></tr></thead><tbody>';
    list.slice(0, 500).forEach(function (r) {
      var tag = r.exact ? '<span class="esr-tag ok">exact</span>' : '<span class="esr-tag ko">atypique</span>';
      if (r.scCom && r.scCom !== r.scReel) tag = '<span class="esr-tag ch">réaffecter</span>';
      var htAff = (F.ent !== 'Tous' && r.ents && r.ents[F.ent]) ? r.ents[F.ent].ht : r.ht;
      h += '<tr><td><b>' + esc(r.ug) + '</b></td><td style="text-align:left">' + esc(r.cite) + '</td><td>' + eur(htAff) + '</td><td>' + (r.scCom ? 'Sc ' + r.scCom : '—') + '</td><td><b>Sc ' + r.scReel + '</b></td><td>' + tag + '</td></tr>';
    });
    h += '</tbody></table>' + (list.length > 500 ? '<p class="l">500 premiers affichés. Utilise « Excel » pour tout.</p>' : '') + '</div>';
    h += '<p style="text-align:center;color:#8a93a6;font-size:12px">Scénarios reconstitués d\'après la grille officielle des 14 scénarios et les travaux commandés. Conçu et développé par Saïd OUFQIR.</p>';
    m.innerHTML = h;
  }
  function exporter() {
    if (!DATA.length) return toast('Aucune donnée');
    var l = [['Code UG', 'Cité', 'Montant HT', 'HT BBNE', 'HT GDS', 'HT ISOWECK', 'Scénario commandé', 'Scénario réel', 'Correspondance', 'À réaffecter', 'Composants']];
    DATA.forEach(function (r) { var e = r.ents || {}; var g = function (k) { return e[k] && e[k].ht ? Math.round(e[k].ht) : (e[k] ? 'oui' : ''); }; l.push([r.ug, r.cite, Math.round(r.ht), g('BBNE'), g('GDS'), g('ISOWECK'), r.scCom || '', r.scReel, r.exact ? 'Exacte' : 'Atypique', (r.scCom && r.scCom !== r.scReel) ? 'OUI' : '', r.comp]); });
    telecharge('Evolud_Scenarios_reels_' + new Date().toISOString().slice(0, 10) + '.csv', l);
  }
  function importer() {
    var i = document.createElement('input'); i.type = 'file'; i.accept = '.csv,text/csv,text/plain';
    i.onchange = function () { var f = i.files[0]; if (!f) return; var rd = new FileReader(); rd.onload = function () { var rows = depuisImport(rd.result); if (!rows.length) return toast('Fichier non reconnu (colonnes Code UG + Article attendues)'); DATA = rows; SRC = 'fichier importé'; try { localStorage.setItem(KEYI, JSON.stringify({ d: new Date().toISOString().slice(0, 10), rows: rows })); } catch (e) { } toast(rows.length + ' logements classés'); render(); }; rd.readAsText(f, 'utf-8'); };
    i.click();
  }
  function charge() {
    var m = root.querySelector('.esr-m'); m.innerHTML = '<div class="esr-vide">Lecture des données Gamma…</div>';
    recupG().then(function (x) {
      if (x.G && Object.keys(x.G).length) { DATA = construire(x.G); SRC = 'appli'; }
      else { var imp = null; try { imp = JSON.parse(localStorage.getItem(KEYI) || 'null'); } catch (e) { } DATA = (imp && imp.rows) || []; SRC = DATA.length ? 'fichier importé le ' + imp.d : ''; }
      render();
    });
  }
  function ouvrir() {
    styles(); if (!root) {
      root = document.createElement('div'); root.className = 'esr';
      root.innerHTML = '<div class="esr-top"><button class="esr-b g" data-a="x">✕</button><h1>🎯 Scénarios réels</h1><button class="esr-b" data-a="maj" title="Actualiser">🔄</button><button class="esr-b" data-a="imp" title="Importer le Détail BdC">📥</button><button class="esr-b p" data-a="xls">Excel</button></div><div class="esr-m"><div class="esr-vide">Chargement…</div></div>';
      document.body.appendChild(root);
      root.addEventListener('click', function (e) { var a = e.target.closest('[data-a]'); if (a) { var k = a.getAttribute('data-a'); if (k === 'x') return fermer(); if (k === 'maj') return charge(); if (k === 'imp') return importer(); if (k === 'xls') return exporter(); } var ch = e.target.closest('[data-ent]'); if (ch) { F.ent = ch.getAttribute('data-ent'); render(); } });
      root.addEventListener('change', function (e) { var f = e.target.getAttribute && e.target.getAttribute('data-f'); if (f) { F[f] = e.target.value; render(); } });
      root.addEventListener('input', function (e) { var f = e.target.getAttribute && e.target.getAttribute('data-f'); if (f === 'q') { F.q = e.target.value; render(); } });
    }
    root.classList.add('open'); charge();
  }
  function fermer() { if (root) root.classList.remove('open'); }
  function fab() { if (document.querySelector('.esr-fab')) return; styles(); var b = document.createElement('button'); b.className = 'esr-fab'; b.title = 'Scénarios réels'; b.textContent = '🎯'; b.onclick = ouvrir; document.body.appendChild(b); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fab); else fab();
  window.EvoludScenReel = { open: ouvrir, close: fermer, version: VERSION, _test: { detecte: detecte, classe: classe, scNum: scNum, depuisImport: depuisImport, num: num } };
})();
