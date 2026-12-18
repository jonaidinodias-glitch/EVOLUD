/* Évolud – 📐 BUDGET PAR SCÉNARIO (BPU par lot) : la réalité de chaque scénario et l'hypothèse de vente
   Conçu et développé par Saïd OUFQIR – fait par Saïd (Évolud v6.98, 18/12/2026)
   Module autonome, LECTURE SEULE. Données : lignes des bons de commande Gamma (établis après les VTE) de chaque logement
   (window.GAMMA[ug].bdc), scénario commandé (g.sc). Logements annulés exclus.
   - Pour chaque scénario : nombre de logements, montant réel moyen / mini / maxi par logement ;
   - pour chaque ligne BPU (par lot) : quantité MOYENNE par logement calculée sur TOUS les logements du scénario
     (un logement sans la tâche compte pour 0 : la ligne reste dans le scénario avec sa petite quantité moyenne),
     % de logements concernés, prix unitaire moyen, montant moyen par logement ;
   - tableau croisé lignes BPU × scénarios (quantités moyennes) ;
   - projection année suivante : nombre de logements prévus par scénario (par défaut = réel, + coefficient %),
     budget par ligne BPU, par lot et total = hypothèse de vente ;
   - export Excel (.csv) du détail, du tableau croisé et de la projection.
   Ouverture : bouton 📐 (en-tête) ou #/budget.   API : window.EvoludBudgetScen.open(), .calcul()
*/
(function () {
  'use strict';
  if (window.EvoludBudgetScen) return;
  var VERSION = 'bpuscen-1.3 (Évolud v6.99.5)', KP = 'evolud_budget_proj_v1';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var nrm = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); };
  var num = function (v) { if (typeof v === 'number') return v; var s = String(v == null ? '' : v).replace(/[€\s\u00a0\u202f]/g, ''); if (s.indexOf(',') >= 0) s = s.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); var n = parseFloat(s); return isFinite(n) ? n : 0; };
  var eur = function (n) { return (isFinite(n) ? n : 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }); };
  var q2 = function (n) { return (isFinite(n) ? n : 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 }); };
  var scN = function (v) { var m = /\d+/.exec(String(v == null ? '' : v)); return m ? +m[0] : 0; };

  /* lignes du bon de commande d'un logement : { lot, code, a (désignation), u, q, e }
     ligne Gamma = [article « code - désignation », PU, unité, qté, total HT, code, cotraitant, TVA, lot, CEE]
     (les titres de section du bon sont les descriptions de la VTE : ils ne servent PAS de lot) */
  var cotr = function (a) { a = nrm(a); return /insufflation|soufflage|flocons/.test(a) ? 'ISOWECK' : /vmc|ventilation|entrees? d.air|extracteur|bouche/.test(a) ? 'GDS' : 'BBNE'; };
  function ligne(r) {
    var art = String(r[0]), m = /^\s*([A-Z0-9][A-Z0-9._\/-]{1,15})\s+[-–]\s+(.+)$/i.exec(art);
    var code = String(r[5] || (m ? m[1] : '')).trim(), des = m ? m[2] : art;
    var lot = String(r[8] || '').trim(); lot = lot ? (/^lot/i.test(lot) ? lot : 'Lot ' + lot) : (String(r[6] || '').trim().toUpperCase() || cotr(des));
    return { lot: lot, code: code, a: des.trim(), u: String(r[2] || ''), q: num(r[3]), e: num(r[4]) };
  }
  function lignes(g) {
    var B = g && g.bdc, out = []; if (!B) return out;
    (B.l || []).forEach(function (r) { if (r && r[0]) out.push(ligne(r)); });
    (B.sec || []).forEach(function (s) { (s && s[3] || []).forEach(function (r) { if (r && r[0]) out.push(ligne(r)); }); });
    return out;
  }
  var annule = function (g) { return g && g.ph && g.ph.length && g.ph.every(function (p) { return /annul/i.test(p && p[0] || ''); }); };

  /* calcul complet */
  function calcul() {
    var G = window.GAMMA || {}, S = {}, K = {}, U = [];
    Object.keys(G).forEach(function (ug) {
      var g = G[ug]; if (!g || annule(g)) return; var L = lignes(g); if (!L.length) return;
      // v1.3 : scénario 99 (hors grille) ou absent → reclassé dans l'un des 14 scénarios d'après ses lignes (logique 🎯 Scénarios réels)
      var sc = scN(g.sc) || 0, reclasse = false;
      if (sc === 99 || !sc) { var T = window.EvoludScenReel && EvoludScenReel._test; if (T) { try { var c = T.classe(T.detecte(L.map(function (l) { return l.a; }))); if (c && c.s) { sc = c.s; reclasse = true; } } catch (e) { } } }
      var s = S[sc] = S[sc] || { sc: sc, ugs: [], tot: [], L: {}, rec: 0 }, tot = 0, vu = {}; if (reclasse) s.rec++;
      U.push({ ug: ug, sc: sc, scG: scN(g.sc) || '', rec: reclasse, L: L });
      L.forEach(function (l) {
        var k = l.code ? 'c|' + nrm(l.code) : nrm(l.lot) + '|' + nrm(l.a) + '|' + nrm(l.u); K[k] = K[k] || { lot: l.lot, a: (l.code ? l.code + ' – ' : '') + l.a, u: l.u };
        var x = s.L[k] = s.L[k] || { k: k, q: 0, e: 0, n: 0 }; x.q += l.q; x.e += l.e; if (!vu[k]) { vu[k] = 1; x.n++; } tot += l.e;
      });
      s.ugs.push(ug); s.tot.push(tot);
    });
    var scs = Object.keys(S).map(Number).sort(function (a, b) { return a - b; }).map(function (k) {
      var s = S[k], N = s.ugs.length, T = s.tot.reduce(function (a, b) { return a + b; }, 0);
      var L = Object.keys(s.L).map(function (kk) { var x = s.L[kk], d = K[kk]; return { k: kk, lot: d.lot, a: d.a, u: d.u, qMoy: x.q / N, eMoy: x.e / N, pu: x.q ? x.e / x.q : 0, freq: x.n / N, qTot: x.q, eTot: x.e }; })
        .sort(function (a, b) { return a.lot.localeCompare(b.lot) || b.eMoy - a.eMoy; });
      return { sc: k, rec: s.rec, N: N, moy: T / N, min: Math.min.apply(null, s.tot), max: Math.max.apply(null, s.tot), tot: T, L: L };
    });
    return { U: U, scs: scs, K: K, nLog: scs.reduce(function (a, s) { return a + s.N; }, 0) };
  }

  /* v1.1 : origine de chaque bon de commande (VTE ou VTS) */
  /* montant du bon de la VTE : photo prise tant que l'UG n'a pas de VTS (gardée sur l'appareil),
     sinon commande validée (EVOLUD_MT) ; montant du bon de la VTS = bon Gamma actuel */
  var KS = 'evolud_bon_vte_v1', SNAP = (function () { try { return JSON.parse(localStorage.getItem(KS) || '{}') || {}; } catch (e) { return {}; } })();
  function bons() {
    var G = window.GAMMA || {}, C = {}, MT = (window.EVOLUD_MT && EVOLUD_MT.ug) || {}, chg = false; try { (window.EvoludCarte && EvoludCarte.donnees() || []).forEach(function (o) { C[String(o.ug)] = o; }); } catch (e) { }
    var j0 = new Date().toISOString().slice(0, 10), out = [];
    Object.keys(G).forEach(function (ug) {
      var g = G[ug]; if (!g || !g.bdc || annule(g)) return; var c = C[ug] || {};
      // date du bon : date d'édition lue dans Gamma, sinon étape 6 du dossier « Commande validée le … »
      var et6 = ((g.dos || {}).et || []).filter(function (x) { return x && x[0] === 6 && x[3]; })[0];
      var dB = isoD(g.bdc.ded) || isoD(et6 && et6[3]), vte = String(c.vte || '').slice(0, 10), vts = String(c.vts || (g.vts || []).filter(Boolean).sort()[0] || '').slice(0, 10);
      var vtsFaite = vts && vts <= j0, org, why;
      // règle de Saïd : pas de VTS faite → bon issu de la VTE ; VTS faite → bon issu de la VTS
      if (vtsFaite) { org = 'VTS'; why = 'VTS faite le ' + fr(vts) + ' : le bon vient de la VTS' + (dB ? ' (bon du ' + fr(dB) + ')' : ''); }
      else { org = 'VTE'; why = 'pas de VTS' + (vts ? ' (prévue le ' + fr(vts) + ')' : '') + ' : le bon vient de la VTE' + (vte ? ' du ' + fr(vte) : '') + (dB ? ' (bon du ' + fr(dB) + ')' : ''); }
      var tot = num(g.bdc.tot) || lignes(g).reduce(function (a, l) { return a + l.e; }, 0), mVTE = null, mVTS = null, srcVTE = '';
      if (!vtsFaite) { mVTE = tot; if (tot && (!SNAP[ug] || SNAP[ug].t !== tot)) { SNAP[ug] = { t: tot, d: j0 }; chg = true; } }
      else { mVTS = tot; if (SNAP[ug]) { mVTE = SNAP[ug].t; srcVTE = 'bon relevé avant la VTS (' + fr(SNAP[ug].d) + ')'; } else if (num((MT[ug] || {}).m)) { mVTE = num(MT[ug].m); srcVTE = 'commande validée'; } }
      var etat = vtsFaite ? 'en VTS (faite le ' + fr(vts) + ')' : vts ? 'VTS prévue le ' + fr(vts) : vte ? 'VTE faite le ' + fr(vte) : 'VTE à faire';
      out.push({ ug: ug, a: c.a || g.adr || '', sc: scN(g.sc) || '', tot: tot, mVTE: mVTE, mVTS: mVTS, ecart: mVTE != null && mVTS != null ? mVTS - mVTE : null, srcVTE: srcVTE, dB: dB, vte: vte, vts: vts, org: org, why: why, etat: etat });
    });
    if (chg) try { localStorage.setItem(KS, JSON.stringify(SNAP)); } catch (e) { }
    return out.sort(function (a, b) { return (b.dB || '').localeCompare(a.dB || ''); });
  }
  var fr = function (d) { return d ? d.split('-').reverse().join('/') : ''; };
  function isoD(v) { var t = String(v || '').trim(), m; if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t))) return m[1] + '-' + m[2] + '-' + m[3]; if ((m = /(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})/.exec(t))) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); return ''; }

  /* projection mémorisée sur l'appareil */
  var P = (function () { try { return JSON.parse(localStorage.getItem(KP) || '{}') || {}; } catch (e) { return {}; } })();
  P.coef = P.coef == null ? 0 : P.coef; P.n = P.n || {};
  var sauver = function () { try { localStorage.setItem(KP, JSON.stringify(P)); } catch (e) { } };
  var nProj = function (s) { var v = P.n[s.sc]; return Math.round((v != null && v !== '' ? +v : s.N) * (1 + (+P.coef || 0) / 100)); };

  /* ---------- écran ---------- */
  var V = { vue: 'scen', sc: '', lot: '', q: '', org: '' }, D = null;
  function rendre() {
    var b = document.getElementById('bsBody'); if (!b) return; D = D || calcul();
    if (!D.scs.length) { b.innerHTML = '<p class="bs-vide">Aucun bon de commande Gamma en mémoire sur cet appareil. Lance le bouton Gamma → Évolud puis rouvre cet écran.</p>'; return; }
    var lots = {}; D.scs.forEach(function (s) { s.L.forEach(function (l) { lots[l.lot] = 1; }); });
    var filt = function (l) { return (!V.lot || l.lot === V.lot) && (!V.q || nrm(l.a).indexOf(nrm(V.q)) >= 0); };
    var h = '<div class="bs-f"><select id="bsLot"><option value="">Tous les lots</option>' + Object.keys(lots).sort().map(function (l) { return '<option' + (V.lot === l ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join('') + '</select>' +
      '<input id="bsQ" placeholder="Chercher une ligne (ex. garde-corps)" value="' + esc(V.q) + '"></div>';
    if (V.vue === 'scen') {
      h += '<div class="bs-cards">' + D.scs.map(function (s) { return '<button class="bs-c' + (String(V.sc) === String(s.sc) ? ' on' : '') + '" data-sc="' + s.sc + '"><b>Scénario ' + (s.sc || '?') + '</b><span>' + s.N + ' logements</span><em>' + eur(s.moy) + ' / logt</em><small>mini ' + eur(s.min) + ' · maxi ' + eur(s.max) + '</small></button>'; }).join('') + '</div>';
      var s = D.scs.filter(function (x) { return String(x.sc) === String(V.sc); })[0] || D.scs[0]; V.sc = s.sc;
      h += '<h3>La réalité du scénario ' + (s.sc || '?') + ' : ' + eur(s.moy) + ' par logement en moyenne (' + s.N + ' logements)</h3>' +
        '<div class="bs-t"><table><tr><th>Lot</th><th>Ligne BPU</th><th>U</th><th>Qté moy. / logt</th><th>% logts</th><th>PU moyen</th><th>€ moy. / logt</th></tr>' +
        s.L.filter(filt).map(function (l) { return '<tr><td>' + esc(l.lot) + '</td><td>' + esc(l.a) + '</td><td>' + esc(l.u) + '</td><td class="n"><b>' + q2(l.qMoy) + '</b></td><td class="n">' + Math.round(l.freq * 100) + ' %</td><td class="n">' + q2(l.pu) + ' €</td><td class="n">' + eur(l.eMoy) + '</td></tr>'; }).join('') + '</table></div>';
    } else if (V.vue === 'croise') {
      var keys = Object.keys(D.K).filter(function (k) { return filt(D.K[k]); }).sort(function (a, b) { return D.K[a].lot.localeCompare(D.K[b].lot) || D.K[a].a.localeCompare(D.K[b].a); });
      var M = D.scs.map(function (s) { var o = {}; s.L.forEach(function (l) { o[l.k] = l; }); return o; });
      h += '<p class="bs-n">Quantité moyenne par logement de chaque ligne BPU, par scénario (0 = ligne jamais commandée dans ce scénario).</p><div class="bs-t"><table><tr><th>Lot</th><th>Ligne BPU</th><th>U</th>' + D.scs.map(function (s) { return '<th>Sc. ' + (s.sc || '?') + '<br><small>' + s.N + ' logts</small></th>'; }).join('') + '</tr>' +
        keys.map(function (k) { var d = D.K[k]; return '<tr><td>' + esc(d.lot) + '</td><td>' + esc(d.a) + '</td><td>' + esc(d.u) + '</td>' + M.map(function (m) { var l = m[k]; return '<td class="n' + (l ? '' : ' z') + '">' + (l ? q2(l.qMoy) : '0') + '</td>'; }).join('') + '</tr>'; }).join('') + '</table></div>';
    } else if (V.vue === 'bons') {
      var B = bons().filter(function (x) { return (!V.q || x.ug.indexOf(V.q) >= 0 || nrm(x.a).indexOf(nrm(V.q)) >= 0) && (!V.org || x.org === V.org); }), nb = {};
      bons().forEach(function (x) { nb[x.org] = (nb[x.org] || 0) + 1; });
      h = '<div class="bs-f"><select id="bsOrg"><option value="">Toutes origines</option>' + ['VTE', 'VTS'].map(function (o) { return '<option' + (V.org === o ? ' selected' : '') + ' value="' + o + '">' + o + ' (' + (nb[o] || 0) + ')</option>'; }).join('') + '</select><input id="bsQ" placeholder="UG ou adresse" value="' + esc(V.q) + '"></div>' +
        (function () { var E = B.filter(function (x) { return x.ecart != null; }), sv = E.reduce(function (a, x) { return a + x.mVTE; }, 0), ss = E.reduce(function (a, x) { return a + x.mVTS; }, 0); return E.length ? '<h3>' + E.length + ' UG en VTS comparées : bons VTE ' + eur(sv) + ' → bons VTS ' + eur(ss) + ' = écart ' + (ss - sv > 0 ? '+' : '') + eur(ss - sv) + ' (' + (sv ? Math.round((ss - sv) / sv * 100) : 0) + ' %)</h3>' : ''; })() +
        '<p class="bs-n">Règle : pas de VTS faite = bon issu de la VTE ; VTS faite = bon issu de la VTS.</p><div class="bs-t"><table><tr><th>UG</th><th>Adresse</th><th>Sc.</th><th>Bon VTE</th><th>Bon VTS</th><th>Écart VTS − VTE</th><th>VTE</th><th>VTS</th><th>Bon issu de</th><th>Où en est l\'UG / d\'où vient le bon</th></tr>' +
        B.map(function (x) { return '<tr><td><a href="#/logement/' + encodeURIComponent(x.ug) + '">' + esc(x.ug) + '</a></td><td>' + esc(x.a) + '</td><td>' + esc(x.sc) + '</td><td class="n">' + (x.mVTE != null ? eur(x.mVTE) : '—') + (x.srcVTE ? '<br><small>' + esc(x.srcVTE) + '</small>' : '') + '</td><td class="n">' + (x.mVTS != null ? eur(x.mVTS) : '—') + '</td><td class="n"' + (x.ecart ? ' style="font-weight:800;color:' + (x.ecart > 0 ? '#2f7d4f' : '#b3261e') + '"' : '') + '>' + (x.ecart != null ? (x.ecart > 0 ? '+' : '') + eur(x.ecart) : '—') + '</td><td>' + fr(x.vte) + '</td><td>' + fr(x.vts) + '</td><td><b class="bs-o ' + (x.org === 'VTS' ? 's' : x.org === 'VTE' ? 'e' : 'x') + '">' + esc(x.org) + '</b></td><td>' + esc(x.etat) + ' · ' + esc(x.why) + '</td></tr>'; }).join('') + '</table></div>';
    } else {
      var tot = 0, parLot = {}, parLigne = {};
      D.scs.forEach(function (s) { var n = nProj(s); s.L.forEach(function (l) { var e = l.eMoy * n, q = l.qMoy * n; tot += e; parLot[l.lot] = (parLot[l.lot] || 0) + e; var x = parLigne[l.k] = parLigne[l.k] || { lot: l.lot, a: l.a, u: l.u, q: 0, e: 0 }; x.q += q; x.e += e; }); });
      h += '<div class="bs-proj"><label>Évolution globale <input id="bsCoef" type="number" step="1" value="' + esc(P.coef) + '"> %</label><span>Nombre de logements prévus par scénario (vide = comme cette année) :</span></div>' +
        '<div class="bs-cards">' + D.scs.map(function (s) { return '<label class="bs-c"><b>Scénario ' + (s.sc || '?') + '</b><span>cette année : ' + s.N + '</span><input type="number" min="0" data-np="' + s.sc + '" value="' + esc(P.n[s.sc] != null ? P.n[s.sc] : '') + '" placeholder="' + s.N + '"><em>' + nProj(s) + ' logts → ' + eur(s.moy * nProj(s)) + '</em></label>'; }).join('') + '</div>' +
        '<h3>Budget prévisionnel : ' + eur(tot) + '</h3><div class="bs-t"><table><tr><th>Lot</th><th>Budget</th><th>Part</th></tr>' + Object.keys(parLot).sort().map(function (l) { return '<tr><td>' + esc(l) + '</td><td class="n">' + eur(parLot[l]) + '</td><td class="n">' + (tot ? Math.round(parLot[l] / tot * 100) : 0) + ' %</td></tr>'; }).join('') + '</table></div>' +
        '<h3>Par ligne BPU</h3><div class="bs-t"><table><tr><th>Lot</th><th>Ligne BPU</th><th>U</th><th>Quantité prévue</th><th>Budget</th></tr>' + Object.keys(parLigne).map(function (k) { return parLigne[k]; }).filter(filt).sort(function (a, b) { return b.e - a.e; }).map(function (x) { return '<tr><td>' + esc(x.lot) + '</td><td>' + esc(x.a) + '</td><td>' + esc(x.u) + '</td><td class="n">' + q2(x.q) + '</td><td class="n">' + eur(x.e) + '</td></tr>'; }).join('') + '</table></div>';
    }
    b.innerHTML = h;
  }
  function csv(nom, rows) {
    var t = '\ufeff' + rows.map(function (r) { return r.map(function (v) { v = typeof v === 'number' ? String(Math.round(v * 100) / 100).replace('.', ',') : String(v == null ? '' : v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(';'); }).join('\r\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/csv;charset=utf-8' })); a.download = nom; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  function exporter() {
    D = D || calcul(); var j = new Date().toISOString().slice(0, 10), R = [['Évolud – Budget par scénario (BPU par lot) – ' + j + ' – fait par Saïd'], ['Scénario 99 supprimé : ses logements sont reclassés dans les 14 scénarios d\'après leurs lignes (logique Scénarios réels).'], []];
    R.push(['DÉTAIL PAR UG (lignes de chaque bon de commande)'], ['UG', 'Logement (adresse)', 'Commune', 'Scénario retenu', 'Scénario Gamma', 'Reclassé (ex-99)', 'Lot', 'Code BPU', 'Ligne BPU', 'Unité', 'Quantité', 'Montant HT']);
    var AD = {}; try { (window.EvoludCarte && EvoludCarte.donnees() || []).forEach(function (o) { AD[String(o.ug)] = o; }); } catch (e) { }
    D.U.forEach(function (u) { var o = AD[u.ug] || {}, g = (window.GAMMA || {})[u.ug] || {}; u.L.forEach(function (l) { R.push([u.ug, o.a || g.adr || '', o.v || '', u.sc, u.scG, u.rec ? 'oui' : '', l.lot, l.code, l.a, l.u, l.q, l.e]); }); });
    R.push([], ['DÉTAIL PAR SCÉNARIO'], ['Scénario', 'Nb logements', 'Montant moyen / logt', 'Lot', 'Ligne BPU', 'Unité', 'Qté moyenne / logt', '% logements', 'PU moyen', '€ moyen / logt', 'Qté totale', '€ total']);
    D.scs.forEach(function (s) { s.L.forEach(function (l) { R.push([s.sc, s.N, s.moy, l.lot, l.a, l.u, l.qMoy, l.freq * 100, l.pu, l.eMoy, l.qTot, l.eTot]); }); });
    R.push([], ['TABLEAU CROISÉ – quantité moyenne par logement'], ['Lot', 'Ligne BPU', 'Unité'].concat(D.scs.map(function (s) { return 'Scénario ' + s.sc + ' (' + s.N + ')'; })));
    var M = D.scs.map(function (s) { var o = {}; s.L.forEach(function (l) { o[l.k] = l.qMoy; }); return o; });
    Object.keys(D.K).sort().forEach(function (k) { var d = D.K[k]; R.push([d.lot, d.a, d.u].concat(M.map(function (m) { return m[k] || 0; }))); });
    R.push([], ['PROJECTION (évolution ' + (P.coef || 0) + ' %)'], ['Scénario', 'Logements cette année', 'Logements prévus', 'Montant moyen / logt', 'Budget']);
    var tot = 0; D.scs.forEach(function (s) { var n = nProj(s); tot += s.moy * n; R.push([s.sc, s.N, n, s.moy, s.moy * n]); }); R.push(['TOTAL', '', '', '', tot]);
    R.push([], ['BONS DE COMMANDE – ORIGINE VTE / VTS'], ['UG', 'Adresse', 'Scénario', 'Bon VTE', 'Source bon VTE', 'Bon VTS', 'Écart VTS - VTE', 'Bon édité le', 'Date VTE', 'Date VTS', 'Bon issu de', 'Où en est l\'UG', 'Explication']);
    bons().forEach(function (x) { R.push([x.ug, x.a, x.sc, x.mVTE != null ? x.mVTE : '', x.srcVTE, x.mVTS != null ? x.mVTS : '', x.ecart != null ? x.ecart : '', fr(x.dB), fr(x.vte), fr(x.vts), x.org, x.etat, x.why]); });
    csv('Evolud_budget_scenarios_' + j + '.csv', R);
  }
  function exporterUG() {
    D = D || calcul(); var j = new Date().toISOString().slice(0, 10), R = [['Évolud – Lignes BPU par UG – ' + j + ' – fait par Saïd'], []];
    var AD = {}; try { (window.EvoludCarte && EvoludCarte.donnees() || []).forEach(function (o) { AD[String(o.ug)] = o; }); } catch (e) { }
    R.push(['UG', 'Logement (adresse)', 'Commune', 'Scénario retenu', 'Scénario Gamma', 'Reclassé (ex-99)', 'Lot', 'Code BPU', 'Ligne BPU', 'Unité', 'Quantité', 'Montant HT']);
    D.U.forEach(function (u) { var o = AD[u.ug] || {}, g = (window.GAMMA || {})[u.ug] || {}; u.L.forEach(function (l) { R.push([u.ug, o.a || g.adr || '', o.v || '', u.sc, u.scG, u.rec ? 'oui' : '', l.lot, l.code, l.a, l.u, l.q, l.e]); }); });
    csv('Evolud_BPU_par_UG_' + j + '.csv', R);
  }
  function open() {
    if (document.getElementById('bsDlg')) return; D = null;
    var d = document.createElement('div'); d.id = 'bsDlg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Budget par scénario');
    d.innerHTML = '<div class="bs-box"><div class="bs-h"><h3>📐 Budget par scénario</h3><div class="bs-tabs">' +
      [['scen', 'Réalité par scénario'], ['croise', 'Tableau croisé'], ['proj', 'Projection / budget'], ['bons', 'Bons VTE / VTS']].map(function (x) { return '<button data-v="' + x[0] + '"' + (V.vue === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join('') +
      '<button data-x="xls">⬇️ Excel</button><button data-x="xug">⬇️ Excel par UG</button><button data-x="close" aria-label="Fermer">✕</button></div></div><p class="bs-n">Source : bons de commande Gamma (établis après les VTE), logements annulés exclus. Moyennes sur tous les logements du scénario.</p><div id="bsBody"></div></div>';
    document.body.appendChild(d);
    d.addEventListener('click', function (e) {
      var v = e.target.closest('[data-v]'), x = e.target.closest('[data-x]'), c = e.target.closest('[data-sc]');
      if (v) { V.vue = v.dataset.v; d.querySelectorAll('[data-v]').forEach(function (b) { b.classList.toggle('on', b === v); }); rendre(); }
      else if (x && x.dataset.x === 'xls') exporter(); else if (x && x.dataset.x === 'xug') exporterUG(); else if ((x && x.dataset.x === 'close') || e.target === d) fermer(); else if (c) { V.sc = c.dataset.sc; rendre(); }
    });
    d.addEventListener('change', function (e) {
      var t = e.target; if (t.id === 'bsLot') { V.lot = t.value; rendre(); } if (t.id === 'bsOrg') { V.org = t.value; rendre(); }
      if (t.id === 'bsCoef') { P.coef = +t.value || 0; sauver(); rendre(); }
      if (t.dataset && t.dataset.np) { if (t.value === '') delete P.n[t.dataset.np]; else P.n[t.dataset.np] = +t.value; sauver(); rendre(); }
    });
    d.addEventListener('input', function (e) { if (e.target.id === 'bsQ') { V.q = e.target.value; var p = e.target.selectionStart; rendre(); var i = document.getElementById('bsQ'); if (i) { i.focus(); try { i.setSelectionRange(p, p); } catch (er) { } } } });
    rendre(); if (location.hash !== '#/budget') history.replaceState(null, '', location.pathname + '#/budget');
  }
  function fermer() { var d = document.getElementById('bsDlg'); if (d) d.remove(); if (location.hash === '#/budget') history.replaceState(null, '', location.pathname + '#/home'); }
  function poseBouton() {
    if (document.getElementById('bsTab')) return;
    var ref = document.getElementById('plTab') || document.getElementById('e3dTab') || document.getElementById('btnSync'); if (!ref || !ref.parentNode) return;
    var b = document.createElement('button'); b.id = 'bsTab'; b.type = 'button'; b.className = ref.className || 'btn'; b.textContent = '📐'; b.title = 'Budget par scénario (BPU)'; b.setAttribute('aria-label', 'Budget par scénario'); b.onclick = open;
    ref.parentNode.insertBefore(b, ref);
  }
  /* sur l'écran 📄 Bons de commande (#/bdc) : bouton vers les colonnes VTE / VTS */
  function bandeau() {
    var ici = /^#\/bdc/.test(location.hash), b = document.getElementById('bsBdc');
    if (!ici) { if (b) b.remove(); return; } if (b) return;
    b = document.createElement('button'); b.id = 'bsBdc'; b.type = 'button'; b.textContent = '📄 Origine des bons : VTE / VTS (+ Excel)';
    b.onclick = function () { V.vue = 'bons'; open(); };
    var app = document.getElementById('app') || document.querySelector('main') || document.body; app.insertBefore(b, app.firstChild);
  }
  var CSS = '#bsBdc{display:block;width:calc(100% - 20px);margin:8px 10px;min-height:52px;border:0;border-radius:12px;background:#1F3864;color:#fff;font:inherit;font-weight:700;font-size:16px;cursor:pointer}' +
    '#bsDlg{position:fixed;inset:0;background:rgba(5,15,30,.6);z-index:9998;display:flex;justify-content:center;align-items:center;padding:10px}' +
    '#bsDlg .bs-box{background:#fff;color:#14202e;border-radius:16px;width:100%;max-width:1300px;height:min(94vh,920px);display:flex;flex-direction:column;padding:12px;overflow:hidden}' +
    '.bs-h{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}.bs-h h3{margin:0;font-size:20px}.bs-tabs{display:flex;gap:6px;flex-wrap:wrap}' +
    '.bs-tabs button{min-height:44px;padding:0 12px;border:1px solid #c9d2dc;border-radius:8px;background:#f4f7fb;font:inherit;cursor:pointer;color:#14202e}.bs-tabs button.on{background:#1F3864;color:#fff;border-color:#1F3864}' +
    '#bsBody{flex:1;overflow:auto}.bs-n{font-size:12px;color:#667;margin:4px 0}.bs-vide{padding:30px;text-align:center;color:#556}' +
    '.bs-f{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}.bs-f select,.bs-f input,.bs-proj input,.bs-c input{font-size:16px;min-height:44px;padding:6px 8px;border:1px solid #c9d2dc;border-radius:8px;background:#fff;color:#14202e}.bs-f input{flex:1;min-width:200px}' +
    '.bs-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px;margin:6px 0}.bs-c{display:flex;flex-direction:column;gap:2px;text-align:left;border:1px solid #e1e7ee;background:#f8fafc;border-radius:12px;padding:8px 10px;font:inherit;cursor:pointer;color:#14202e}' +
    '.bs-c.on{border:2px solid #1F3864;background:#eef3fb}.bs-c span,.bs-c small{font-size:12px;color:#667}.bs-c em{font-style:normal;font-weight:800;color:#1F3864}.bs-c input{width:100%}' +
    '#bsDlg h3{margin:12px 0 6px;font-size:16px}.bs-t{overflow:auto;border:1px solid #e1e7ee;border-radius:10px}.bs-t table{border-collapse:collapse;width:100%;font-size:13px}' +
    '.bs-t th{position:sticky;top:0;background:#1F3864;color:#fff;padding:6px 8px;text-align:left;white-space:nowrap}.bs-t td{padding:5px 8px;border-top:1px solid #eef1f5;vertical-align:top}.bs-t td.n{text-align:right;white-space:nowrap}.bs-t td.z{color:#bbb}' +
    '.bs-proj{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:6px 0;font-size:14px}.bs-proj input{width:90px}' +
    '.bs-o{color:#fff;border-radius:8px;padding:1px 8px;font-size:12px}.bs-o.e{background:#2f6fd1}.bs-o.s{background:#2fa866}.bs-o.x{background:#9aa3ad}.bs-t a{color:#1F3864;font-weight:700}' +
    '@media (max-width:700px){#bsDlg{padding:0}#bsDlg .bs-box{height:100%;border-radius:0}}';
  function init() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    poseBouton(); setInterval(function () { poseBouton(); bandeau(); }, 1500);
    addEventListener('hashchange', function () { if (location.hash === '#/budget') open(); });
    if (location.hash === '#/budget') setTimeout(open, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.EvoludBudgetScen = { open: open, calcul: calcul, bons: bons, version: VERSION };
})();
