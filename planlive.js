/* Évolud – 🗺️ PLAN DYNAMIQUE : où interviennent les équipes à l'instant T + présence d'amiante
   Conçu et développé par Saïd OUFQIR – fait par Saïd (Évolud v6.97, 18/12/2026)
   Module autonome, LECTURE SEULE (rien n'est modifié) :
   - logements placés avec la localisation déjà faite par la carte d'Évolud (EvoludCarte.GEO, adresses IGN) ;
   - couleur du logement = amiante : ☣️ rouge amiante au diag · 🟠 diag complémentaire à demander (zone non diagnostiquée
     ou diag absent) · 🟢 diag sans amiante · ⚪ pas de diag ;
   - interventions du jour (tâches DB.taches avec RDV à la date choisie, ou en cours aujourd'hui) : gros repère à la couleur
     de l'entreprise (BBNE bleu, GDS vert, ISOWECK orange), qui clignote en ROUGE si l'équipe touche une zone non
     diagnostiquée ou une zone amiantée (analyse par tâche EvoludDiagTaches.analyse) ;
   - liste par entreprise, alertes, itinéraire, « Ouvrir le logement » ; actualisation toute seule chaque minute.
   Ouverture : bouton 🗺️ (en-tête, à côté du 🏙️ ; sur PC bouton rond en bas à gauche si l'en-tête le cache) ou #/planlive.   API : window.EvoludPlan.open(), .donnees(date)
*/
(function () {
  'use strict';
  if (window.EvoludPlan) return;
  var VERSION = 'planlive-1.3 (Évolud v6.98)';
  var ENT = { BBNE: '#2f6fd1', GDS: '#2fa866', ISOWECK: '#f0a020' };
  var AMC = { am: '#d93a2f', compl: '#f0a020', ok: '#2fa866', nd: '#9aa3ad' };
  var AML = { am: '☣️ Amiante au diag', compl: '🟠 Diag complémentaire à demander', ok: '✅ GO : pas d\'amiante au diag', nd: '⚪ Pas de diag' };
  var FINIS = { terminee: 1, gamma: 1, annulee: 1, fait: 1, faite: 1 };
  var EN_COURS = { en_cours: 1, encours: 1, demarree: 1, commencee: 1 };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var iso = function (d) { var x = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return x.toISOString().slice(0, 10); };
  var frD = function (j) { return new Date(j + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); };
  var nrm = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); };
  var entCoul = function (e) { var k = String(e || '').toUpperCase(); for (var n in ENT) if (k.indexOf(n) >= 0) return ENT[n]; return '#8e44ad'; };
  var qui = function (id) { try { if (id && typeof userName === 'function') return userName(id) || ''; } catch (e) { } return ''; };
  var logOf = function (ug) { try { return typeof log === 'function' ? (log(ug) || {}) : {}; } catch (e) { return {}; } };

  /* ---------- amiante d'un logement ---------- */
  function amiante(ug, o) {
    var r = null; try { r = window.EvoludDiagTaches ? EvoludDiagTaches.resOf(ug) : null; } catch (e) { }
    var d = logOf(ug).dgt || {};
    if ((r && r.am === 'OUI') || (d.am > 0) || /amiante/i.test(String(o && o.am || ''))) return 'am';
    if (d.manque || d.non > 0) return 'compl';
    if (r) return 'ok';
    return 'nd';
  }
  /* analyse par tâche (zones touchées) : statuts OK / AM / NON / VERIF / PREC */
  function zonesTache(ug, prest) {
    var a = null; try { a = window.EvoludDiagTaches && EvoludDiagTaches.analyse(ug); } catch (e) { }
    if (!a || !a.taches) return { st: '', z: [] };
    var p = nrm(prest), t = a.taches.filter(function (x) { return nrm(x.nom) === p || nrm(x.nom).indexOf(p) >= 0 || p.indexOf(nrm(x.nom)) >= 0; })[0];
    if (!t) return { st: a.manque ? 'NON' : '', z: a.manque ? ['diag absent'] : [] };
    var pts = t.pts || [], st = pts.some(function (x) { return x.st === 'NON'; }) ? 'NON' : pts.some(function (x) { return x.st === 'AM'; }) ? 'AM' : pts.some(function (x) { return x.st === 'VERIF' || x.st === 'PREC'; }) ? 'VERIF' : pts.length ? 'OK' : '';
    return { st: st, z: pts.filter(function (x) { return x.st !== 'OK'; }).map(function (x) { return (x.z || x.n || x.lib || x.zone || 'zone') + ' : ' + ({ NON: 'non diagnostiquée', AM: 'AMIANTE', VERIF: 'à vérifier', PREC: 'à préciser' }[x.st] || x.st); }) };
  }

  /* ---------- données : logements + interventions de la date ---------- */
  function donnees(jour) {
    var L = [], GEO = {}, auj = iso(new Date());
    try { L = (window.EvoludCarte && EvoludCarte.donnees()) || []; } catch (e) { }
    try { GEO = (window.EvoludCarte && EvoludCarte.GEO()) || {}; } catch (e) { }
    var T = []; try { T = Object.values((typeof DB !== 'undefined' && DB.taches) || {}); } catch (e) { }
    var I = {};
    T.forEach(function (t) {
      if (!t || t.deleted || !t.ug) return;
      var st = nrm(t.statut).replace(/\s+/g, '_'), rdv = String((t.rdv || {}).date || '').slice(0, 10);
      var fait = +t.doneAt && iso(new Date(+t.doneAt)) === jour;
      var ici = (rdv === jour && !FINIS[st]) || (jour === auj && EN_COURS[st]) || fait;
      if (!ici) return;
      var u = String(t.ug); (I[u] = I[u] || []).push({ prest: t.prest || t.type || 'tâche', ent: t.ent || 'Autres', st: st, fait: !!fait || !!FINIS[st], h: (t.rdv || {}).heure || (t.rdv || {}).h || (t.rdv || {}).debut || '', qui: qui(t.assignee), cours: !!EN_COURS[st] });
    });
    var out = [], nonPlaces = [];
    L.forEach(function (o) {
      var ug = String(o.ug), g = GEO[(String(o.a) + '|' + String(o.v)).toLowerCase()];
      var it = (I[ug] || []).map(function (x) { var z = zonesTache(ug, x.prest); return Object.assign(x, { zst: z.st, zones: z.z }); });
      var e = { ug: ug, a: o.a, v: o.v, s: o.s, sc: o.sc || o.p || '', am: amiante(ug, o), it: it, alerte: it.some(function (x) { return !x.fait && (x.zst === 'NON' || x.zst === 'AM'); }) };
      if (it.length && e.am === 'am' && it.some(function (x) { return !x.zst && !x.fait; })) e.alerte = true;   // amiante au diag, tâche non analysée : prudence
      if (g && g.la != null && (g.ok !== false)) { e.la = +g.la; e.lo = +g.lo; out.push(e); } else if (it.length || e.am === 'am') nonPlaces.push(e);
    });
    return { L: out, non: nonPlaces, jour: jour };
  }

  /* ---------- écran ---------- */
  var S = { jour: iso(new Date()), vue: 'jour', carte: null, couche: null, timer: null, D: null };
  function chargerLeaflet() {
    if (window.L && L.map) return Promise.resolve();
    return new Promise(function (ok, ko) {
      var c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(c);
      var s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.onload = ok; s.onerror = function () { ko(new Error('Carte indisponible (pas de réseau)')); }; document.head.appendChild(s);
    });
  }
  function pop(e) {
    var h = '<div class="pl-pop"><b>UG ' + esc(e.ug) + '</b><br>' + esc(e.a) + (e.v ? ', ' + esc(e.v) : '') + (e.sc ? '<br><small>Scénario ' + esc(e.sc) + '</small>' : '') +
      '<div class="pl-am" style="background:' + AMC[e.am] + '">' + AML[e.am] + '</div>';
    // v1.3 : où est l'amiante (sondages positifs du diag) + diag consultable
    var r = null; try { r = window.EvoludDiagTaches ? EvoludDiagTaches.resOf(e.ug) : null; } catch (er) { }
    var pos = ((r && r.S) || []).filter(function (x) { return x && x[4]; }).map(function (x) { return (x[0] || 'zone') + (x[3] ? ' – ' + x[3] : x[2] ? ' – ' + x[2] : ''); });
    if (pos.length) h += '<div class="pl-r" style="margin-top:4px">☣️ Amiante : ' + pos.slice(0, 8).map(esc).join(' · ') + (pos.length > 8 ? ' (+' + (pos.length - 8) + ')' : '') + '</div>';
    else if (e.am === 'am') h += '<div class="pl-r" style="margin-top:4px">☣️ Amiante signalée : voir l\'emplacement dans le diag</div>';
    if (r && r.url) h += '<a class="pl-dg" target="_blank" rel="noopener" href="' + esc(r.url) + '">📄 Ouvrir le diag amiante</a>';
    else if (r) h += '<a class="pl-dg" href="#/logement/' + encodeURIComponent(e.ug) + '">📄 Diag dans la fiche du logement</a>';
    if (e.it.length) h += '<div style="margin-top:6px">' + e.it.map(function (x) {
      return '<div class="pl-t"><i style="background:' + entCoul(x.ent) + '"></i><b>' + esc(x.ent) + '</b> · ' + esc(x.prest) + (x.h ? ' · ' + esc(x.h) : '') + (x.qui ? ' · ' + esc(x.qui) : '') +
        (x.fait ? ' <span class="pl-ok">✔ fait</span>' : x.cours ? ' <span class="pl-c">en cours</span>' : '') +
        (x.zst === 'NON' ? '<div class="pl-r">🔴 Zone non diagnostiquée : NE PAS INTERVENIR sans diag complémentaire</div>' : x.zst === 'AM' ? '<div class="pl-r">☣️ Amiante dans la zone : mode opératoire SS4 obligatoire</div>' : x.zst === 'VERIF' ? '<div class="pl-o">🟠 Zone à vérifier dans le diag</div>' : '') +
        (x.zones.length ? '<small>' + x.zones.map(esc).join(' · ') + '</small>' : '') + '</div>';
    }).join('') + '</div>';
    h += '<div class="pl-bt"><a href="#/logement/' + encodeURIComponent(e.ug) + '">🏠 Logement</a><a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=' + e.la + ',' + e.lo + '">🧭 Itinéraire</a></div></div>';
    return h;
  }
  function dessiner() {
    if (!S.carte) return;
    var D = S.D = donnees(S.jour); if (S.couche) S.couche.remove(); S.couche = L.layerGroup().addTo(S.carte);
    var bornes = [];
    D.L.forEach(function (e) {
      var actif = e.it.length > 0; if (S.vue === 'jour' && !actif) return; if (S.vue === 'amiante' && e.am === 'ok') return;
      bornes.push([e.la, e.lo]);
      if (actif) {
        var ents = []; e.it.forEach(function (x) { if (ents.indexOf(x.ent) < 0) ents.push(x.ent); });
        var html = '<div class="pl-m' + (e.alerte ? ' al' : '') + (e.it.every(function (x) { return x.fait; }) ? ' fini' : '') + '" style="--c:' + entCoul(ents[0]) + ';--a:' + AMC[e.am] + '"><span>' + (e.am === 'am' ? '☣️' : '👷') + '</span><em>' + esc(ents.join(' + ')) + '</em></div>';
        L.marker([e.la, e.lo], { icon: L.divIcon({ className: '', html: html, iconSize: [40, 40], iconAnchor: [20, 20] }), zIndexOffset: e.alerte ? 1000 : 500 }).bindPopup(pop(e), { maxWidth: 320 }).addTo(S.couche);
      } else L.circleMarker([e.la, e.lo], { radius: 6, color: '#fff', weight: 1.5, fillColor: AMC[e.am], fillOpacity: 0.95 }).bindPopup(pop(e)).addTo(S.couche);
    });
    if (bornes.length && !S.cadre) { S.carte.fitBounds(bornes, { padding: [30, 30], maxZoom: 17 }); S.cadre = 1; }
    panneau(D);
  }
  function panneau(D) {
    var act = D.L.concat(D.non).filter(function (e) { return e.it.length; }), al = act.filter(function (e) { return e.alerte; });
    var par = {}; act.forEach(function (e) { e.it.forEach(function (x) { (par[x.ent] = par[x.ent] || []).push({ e: e, x: x }); }); });
    var nb = function (k) { return D.L.filter(function (e) { return e.am === k; }).length; };
    var h = '<div class="pl-k"><div><b>' + act.length + '</b><span>logements avec intervention</span></div><div><b>' + Object.keys(par).length + '</b><span>entreprise(s)</span></div>' +
      '<div class="' + (al.length ? 'r' : '') + '"><b>' + al.length + '</b><span>alerte(s) amiante</span></div><div><b>' + nb('am') + '</b><span>logements amiantés</span></div><div><b>' + nb('compl') + '</b><span>diags complémentaires</span></div></div>';
    if (al.length) h += '<div class="pl-al">⚠️ ' + al.map(function (e) { return '<a href="#" data-ug="' + esc(e.ug) + '">UG ' + esc(e.ug) + '</a>'; }).join(' · ') + ' : intervention sur zone amiantée ou non diagnostiquée</div>';
    h += Object.keys(par).sort().map(function (k) {
      return '<div class="pl-g"><h4><i style="background:' + entCoul(k) + '"></i>' + esc(k) + ' <small>' + par[k].length + ' tâche(s)</small></h4>' + par[k].map(function (p) {
        return '<button class="pl-li' + (p.e.alerte ? ' al' : '') + '" data-ug="' + esc(p.e.ug) + '"><b>' + esc(p.x.prest) + '</b> ' + (p.x.fait ? '✔' : p.x.cours ? '⏳' : '') + '<br><small>UG ' + esc(p.e.ug) + ' · ' + esc(p.e.a) + (p.x.h ? ' · ' + esc(p.x.h) : '') + (p.x.qui ? ' · ' + esc(p.x.qui) : '') + '</small><br><span style="color:' + AMC[p.e.am] + '">' + AML[p.e.am] + '</span>' + (p.e.la == null ? ' <small>(non placé sur la carte)</small>' : '') + '</button>';
      }).join('') + '</div>';
    }).join('') || '<p class="pl-vide">Aucune intervention prévue le ' + esc(frD(D.jour)) + ' (RDV des tâches dans Évolud).</p>';
    if (D.non.length) h += '<p class="pl-n">' + D.non.length + ' logement(s) non placé(s) : ouvre une fois la carte ♻️ Déchets d\'Évolud pour localiser les adresses.</p>';
    var p = document.getElementById('plSide'); if (p) p.innerHTML = h;
    var t = document.getElementById('plMaj'); if (t) t.textContent = 'Mis à jour à ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }
  function aller(ug) {
    var e = (S.D ? S.D.L : []).filter(function (x) { return x.ug === ug; })[0]; if (!e || !S.carte) return;
    S.carte.setView([e.la, e.lo], 18); S.couche.eachLayer(function (m) { var ll = m.getLatLng && m.getLatLng(); if (ll && ll.lat === e.la && ll.lng === e.lo) m.openPopup(); });
    if (innerWidth < 760) document.getElementById('plMap').scrollIntoView({ behavior: 'smooth' });
  }
  function open() {
    if (document.getElementById('plDlg')) return;
    var d = document.createElement('div'); d.id = 'plDlg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Plan dynamique');
    d.innerHTML = '<div class="pl-box"><div class="pl-h"><h3>🗺️ Plan dynamique</h3><div class="pl-f">' +
      '<button class="b" data-j="-1" aria-label="Jour précédent">◀</button><input type="date" id="plJour" value="' + S.jour + '"><button class="b" data-j="1" aria-label="Jour suivant">▶</button><button class="b" data-j="0">Aujourd\'hui</button>' +
      '<select id="plVue" aria-label="Affichage"><option value="jour">Interventions du jour</option><option value="amiante">+ logements à risque amiante</option><option value="tout">Tout le chantier</option></select>' +
      '<button class="b" id="plX" aria-label="Fermer">✕</button></div></div><div class="pl-sub" id="plMaj"></div>' +
      '<div class="pl-lay"><div id="plMap"><div class="pl-vide">Chargement de la carte…</div></div><div id="plSide"></div></div>' +
      '<div class="pl-leg"><span><i style="background:' + ENT.BBNE + '"></i>BBNE</span><span><i style="background:' + ENT.GDS + '"></i>GDS</span><span><i style="background:' + ENT.ISOWECK + '"></i>ISOWECK</span>' +
      Object.keys(AML).map(function (k) { return '<span><i style="background:' + AMC[k] + '"></i>' + AML[k].replace(/^\S+ /, '') + '</span>'; }).join('') + '<span>🔴 clignote = alerte amiante</span></div></div>';
    document.body.appendChild(d); document.body.classList.add('pl-on');
    var vue = document.getElementById('plVue'); vue.value = S.vue;
    d.addEventListener('click', function (ev) {
      var j = ev.target.closest('[data-j]'), u = ev.target.closest('[data-ug]');
      if (j) { var n = +j.dataset.j; S.jour = n ? iso(new Date(new Date(S.jour + 'T12:00').getTime() + n * 864e5)) : iso(new Date()); document.getElementById('plJour').value = S.jour; S.cadre = 0; dessiner(); }
      else if (u) { ev.preventDefault(); aller(u.dataset.ug); }
      else if (ev.target.id === 'plX' || ev.target === d) fermer();
      else if (ev.target.closest('a[href^="#/logement"]')) fermer();
    });
    document.getElementById('plJour').onchange = function (e) { if (e.target.value) { S.jour = e.target.value; S.cadre = 0; dessiner(); } };
    vue.onchange = function () { S.vue = vue.value; S.cadre = 0; dessiner(); };
    document.addEventListener('keydown', echap);
    chargerLeaflet().then(function () {
      var m = document.getElementById('plMap'); if (!m) return; m.innerHTML = '';
      S.carte = L.map(m, { zoomControl: true }).setView([50.48, 2.55], 13);
      L.tileLayer('https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}', { maxZoom: 19, attribution: '© IGN' }).addTo(S.carte);
      S.cadre = 0; dessiner(); S.timer = setInterval(dessiner, 60000);
    }).catch(function (e) { var m = document.getElementById('plMap'); if (m) m.innerHTML = '<div class="pl-vide">' + esc(e.message) + ' – la liste reste disponible.</div>'; panneau(S.D = donnees(S.jour)); });
    if (location.hash !== '#/planlive') history.replaceState(null, '', location.pathname + '#/planlive');
  }
  function echap(e) { if (e.key === 'Escape') fermer(); }
  function fermer() {
    clearInterval(S.timer); S.timer = null; if (S.carte) { S.carte.remove(); S.carte = null; S.couche = null; }
    var d = document.getElementById('plDlg'); if (d) d.remove(); document.body.classList.remove('pl-on'); document.removeEventListener('keydown', echap);
    if (location.hash === '#/planlive') history.replaceState(null, '', location.pathname + '#/home');
  }
  function poseBouton(verifier) {
    if (!document.getElementById('plTab')) {
      var ref = document.getElementById('e3dTab') || document.getElementById('btnSync'), b = document.createElement('button');
      b.id = 'plTab'; b.type = 'button'; b.textContent = '🗺️'; b.title = 'Plan dynamique : équipes + amiante'; b.setAttribute('aria-label', 'Plan dynamique'); b.onclick = open;
      if (ref && ref.parentNode) { b.className = ref.className || 'btn'; ref.parentNode.insertBefore(b, ref); } else { b.className = 'pl-fab'; document.body.appendChild(b); }
    }
    // v1.2 : contrôle de visibilité seulement toutes les 3 s (jamais à chaque changement de page : aucun ralentissement)
    if (verifier !== true) return;
    var t = document.getElementById('plTab'), vis = t && t.className !== 'pl-fab' && t.offsetParent !== null && t.getBoundingClientRect().width > 0;
    var f = document.getElementById('plFab');
    if (!vis && !f && !(t && t.className === 'pl-fab')) { f = document.createElement('button'); f.id = 'plFab'; f.type = 'button'; f.className = 'pl-fab'; f.textContent = '🗺️'; f.title = 'Plan dynamique : équipes + amiante'; f.setAttribute('aria-label', 'Plan dynamique'); f.onclick = open; document.body.appendChild(f); }
    else if (vis && f) f.remove();
  }
  var CSS = '#plDlg{position:fixed;inset:0;background:rgba(5,15,30,.6);z-index:9998;display:flex;justify-content:center;align-items:center;padding:10px}' +
    '#plDlg .pl-box{background:#fff;color:#14202e;border-radius:16px;width:100%;max-width:1300px;height:min(94vh,900px);display:flex;flex-direction:column;padding:12px;box-shadow:0 12px 40px rgba(0,0,0,.35)}' +
    '.pl-h{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}.pl-h h3{margin:0;font-size:20px}.pl-f{display:flex;gap:6px;flex-wrap:wrap;align-items:center}' +
    '.pl-f input,.pl-f select{font-size:16px;min-height:44px;padding:6px;border:1px solid #c9d2dc;border-radius:8px;background:#fff;color:#14202e}.pl-f .b{min-height:44px;min-width:44px;border:1px solid #c9d2dc;border-radius:8px;background:#f4f7fb;font-size:15px;cursor:pointer;color:#14202e}' +
    '.pl-sub{font-size:12px;color:#667;margin:4px 0}.pl-lay{flex:1;display:grid;grid-template-columns:1fr 360px;gap:10px;min-height:0}' +
    '#plMap{border-radius:14px;overflow:hidden;border:1px solid #e1e7ee;min-height:300px;position:relative}#plSide{overflow:auto;padding-right:2px}' +
    '.pl-k{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:6px}.pl-k div{background:#f4f7fb;border-radius:10px;padding:8px}.pl-k b{display:block;font-size:20px}.pl-k span{font-size:11px;color:#556}.pl-k .r{background:#fde7e5;color:#b3261e}' +
    '.pl-al{margin:8px 0;padding:8px 10px;border-radius:10px;background:#d93a2f;color:#fff;font-weight:700;font-size:14px}.pl-al a{color:#fff}' +
    '.pl-g h4{margin:12px 0 6px;display:flex;align-items:center;gap:6px}.pl-g h4 small{color:#667;font-weight:400}.pl-g i,.pl-leg i,.pl-t i{display:inline-block;width:12px;height:12px;border-radius:50%}' +
    '.pl-li{display:block;width:100%;text-align:left;border:1px solid #e1e7ee;background:#fff;border-radius:10px;padding:8px 10px;margin-bottom:6px;font:inherit;font-size:14px;cursor:pointer;min-height:52px;color:#14202e}.pl-li.al{border:2px solid #d93a2f;background:#fff5f4}' +
    '.pl-leg{display:flex;flex-wrap:wrap;gap:12px;font-size:12.5px;margin-top:8px}.pl-leg span{display:flex;align-items:center;gap:5px}.pl-vide{padding:20px;color:#556;text-align:center}.pl-n{font-size:12px;color:#8a5a00}' +
    '.pl-m{width:40px;height:40px;border-radius:50%;background:var(--c);border:4px solid var(--a);display:grid;place-items:center;font-size:18px;box-shadow:0 3px 10px rgba(0,0,0,.35);position:relative}' +
    '.pl-m em{position:absolute;top:40px;left:50%;transform:translateX(-50%);white-space:nowrap;font-style:normal;font-size:11px;font-weight:700;background:#fff;color:#14202e;border-radius:8px;padding:1px 6px;box-shadow:0 1px 4px rgba(0,0,0,.25)}' +
    '.pl-m.al{animation:plAl 1s infinite}.pl-m.fini{opacity:.55}@keyframes plAl{0%,100%{box-shadow:0 0 0 0 rgba(217,58,47,.9)}50%{box-shadow:0 0 0 14px rgba(217,58,47,0)}}' +
    '.pl-pop{font-size:13.5px}.pl-am{color:#fff;border-radius:8px;padding:3px 8px;margin-top:6px;font-weight:700}.pl-t{border-top:1px solid #eee;padding:5px 0}.pl-r{color:#b3261e;font-weight:700}.pl-o{color:#8a5a00;font-weight:700}.pl-ok{color:#2f7d4f;font-weight:700}.pl-c{color:#2f6fd1;font-weight:700}' +
    '.pl-dg{display:block;margin-top:6px;text-align:center;background:#fff;border:2px solid #1F3864;color:#1F3864!important;border-radius:8px;padding:8px;font-weight:700;text-decoration:none}' +
    '.pl-bt{display:flex;gap:6px;margin-top:6px}.pl-bt a{flex:1;text-align:center;background:#1F3864;color:#fff!important;border-radius:8px;padding:9px 6px;text-decoration:none;font-weight:700}' +
    '.pl-fab{position:fixed;left:14px;bottom:calc(134px + env(safe-area-inset-bottom));width:52px;height:52px;border-radius:50%;border:0;background:#1F3864;color:#fff;font-size:24px;box-shadow:0 4px 14px rgba(0,0,0,.3);z-index:900}' +
    'body.pl-on .pl-fab{display:none}#plFab{bottom:calc(194px + env(safe-area-inset-bottom))}@media (prefers-reduced-motion:reduce){.pl-m.al{animation:none;outline:4px solid #d93a2f}}' +
    '@media (max-width:760px){#plDlg{padding:0}#plDlg .pl-box{height:100%;border-radius:0;overflow:auto;display:block}.pl-lay{display:block;flex:none}#plMap{height:55vh}#plSide{margin-top:8px;overflow:visible}}';
  function init() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    var att = 0; poseBouton(true); new MutationObserver(function () { if (!att) att = setTimeout(function () { att = 0; poseBouton(); }, 500); }).observe(document.body, { childList: true, subtree: true });
    addEventListener('hashchange', function () { if (/^#\/plan-?live$/.test(location.hash)) open(); });
    if (/^#\/plan-?live$/.test(location.hash)) setTimeout(open, 1500);
    setInterval(function () { poseBouton(true); }, 3000);   // l'en-tête peut changer selon la taille d'écran
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.EvoludPlan = { open: open, donnees: donnees, version: VERSION };
})();
