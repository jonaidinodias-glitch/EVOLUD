/* v6.92 (fait par Saïd) : téléchargement Gamma plus rapide – 6 pages en parallèle au lieu de 3-4 (limite navigateur), réversible */
/* v6.88 (fait par Saïd) : envoi vers Évolud – délai maxi 90 s par paquet (plus de blocage « 32 / 78 »), nouvel essai affiché, écran maintenu allumé */
/* v6.76 (fait par Saïd) : enregistrement sûr dans la mémoire du navigateur – si elle est pleine, on vide d'abord ce qui se reconstruit (traces, ancien cache des bons) au lieu de tout perdre */
/* v6.82 (fait par Saïd) : les GROSSES mémoires (bons de commande, dossiers / locataires, réserves, photo des nouveautés) sont rangées dans IndexedDB
   (place quasi illimitée) au lieu de localStorage (~5 Mo sur iPhone, partagés avec Gamma) → fini « mémoire du navigateur pleine ».
   Si IndexedDB ne marche pas, on revient à l'ancien enregistrement (localStorage). */
var BIG = ['evolud_bdc_cache_v3', 'evolud_loc_cache_v4', 'evolud_res_cache_v1', 'evolud_gamma_snap_v1'], MEM = {}, IDB = null;
var PRET = new Promise(function (ok) { var fin = false, done = function (db) { if (fin) return; fin = true; IDB = db || null; ok(); };
  try { var r = indexedDB.open('evolud_gamma', 1); r.onupgradeneeded = function () { r.result.createObjectStore('kv'); }; r.onsuccess = function () { done(r.result); }; r.onerror = r.onblocked = function () { done(null); }; setTimeout(function () { done(null); }, 5000); } catch (e) { done(null); }
}).then(function () { if (!IDB) return;
  return Promise.all(BIG.map(function (k) { return new Promise(function (ok) { try { var q = IDB.transaction('kv').objectStore('kv').get(k); q.onsuccess = function () { if (typeof q.result === 'string') { MEM[k] = q.result; try { localStorage.removeItem(k); } catch (e) { } } ok(); }; q.onerror = function () { ok(); }; } catch (e) { ok(); } }); }));
}).then(function () { try { ['evolud_bdc_cache_v2', 'evolud_bdc_cache_v1', 'evolud_loc_cache_v3', 'evolud_loc_cache_v2', 'evolud_dbg_bdc', 'evolud_dbg_ded', 'evolud_dbg_bdc2', 'evolud_dbg_nom'].forEach(function (x) { localStorage.removeItem(x); }); } catch (e) { } }, function () { });
function GET(k) { if (MEM[k] != null) return MEM[k]; try { return localStorage.getItem(k); } catch (e) { return null; } }
function SAVE(k, v) { if (IDB && BIG.indexOf(k) >= 0) { MEM[k] = v;
    try { var tx = IDB.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = function () { try { localStorage.removeItem(k); } catch (e) { } }; tx.onerror = tx.onabort = function () { IDB = null; SAVE0(k, v); }; return true; } catch (e) { IDB = null; } }
  return SAVE0(k, v); }
function SAVE0(k, v) { var jet = ['evolud_dbg_bdc', 'evolud_dbg_ded', 'evolud_dbg_bdc2', 'evolud_bdc_cache_v2', 'evolud_bdc_cache_v1', 'evolud_loc_cache_v3', 'evolud_loc_cache_v2', 'evolud_gamma_snap_v1'];
  for (var i = 0; i <= jet.length; i++) { try { localStorage.setItem(k, v); return true; } catch (e) { if (i < jet.length && jet[i] !== k) { try { localStorage.removeItem(jet[i]); } catch (x) { } } } }
  try { Object.keys(localStorage).forEach(function (x) { if (/^evolud_(dbg_|gamma_snap)|_v[0-2]$/.test(x) && x !== k) localStorage.removeItem(x); }); localStorage.setItem(k, v); return true; } catch (e) { window.__evoSaveKO = (window.__evoSaveKO || 0) + 1; return false; } }
/* Évolud – mise à jour quotidienne Gamma → Évolud Chantier (lancé par le favori « 🔄 Gamma → Évolud »)
 * Conçu et développé par Saïd OUFQIR
 * Lit dans Gamma (session de la personne connectée) : liste des logements (étapes, scénario),
 * planning (dates de travaux, RDV VTE / VTS), bons de commande des VTE, locataires et (v5.28) réserves MOE des logements
 * passés en VTS – et envoie tout au serveur Évolud. UN SEUL bouton pour toute la mise à jour Gamma du chantier.
 * Une seule mise à jour par jour suffit pour toute l'équipe.
 */
(function () {
'use strict';
var C = window.__EVG;
if (!C || !C.u) { alert('Bouton Gamma → Évolud incomplet : réinstalle-le depuis l\'appli (Plus → 🔄 Bouton Gamma).'); return; }
if (!/gamma-solutions\.fr$/i.test(location.hostname)) { alert('Ouvre d\'abord Gamma (www.metc.gamma-solutions.fr), connecte-toi, puis touche le bouton.'); return; }
if (document.getElementById('evg-box')) return;
var BASE = location.origin + '/index.php';
var pad = function (n) { return String(n).padStart(2, '0'); };
var d0 = new Date(), TODAY = d0.getFullYear() + '-' + pad(d0.getMonth() + 1) + '-' + pad(d0.getDate());
var HEURE = pad(d0.getHours()) + 'h' + pad(d0.getMinutes());
var MIDNIGHT = new Date(TODAY + 'T00:00:00').getTime();

/* ---------- fenêtre de progression ---------- */
var box = document.createElement('div');
box.id = 'evg-box';
box.style.cssText = 'position:fixed;left:10px;right:10px;top:10px;max-width:560px;margin:0 auto;z-index:2147483647;background:#fff;border:3px solid #1f3a5f;border-radius:14px;padding:16px;font:15px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;color:#1d2733;box-shadow:0 10px 40px rgba(0,0,0,.35)';
box.innerHTML = '<div style="font-weight:800;font-size:17px;margin-bottom:6px">🔄 Gamma → Évolud</div><div id="evg-msg">Démarrage…</div><div style="height:8px;background:#e6eaf0;border-radius:6px;margin:10px 0"><div id="evg-bar" style="height:8px;width:2%;background:#e8792b;border-radius:6px;transition:width .3s"></div></div><div id="evg-btns" style="display:flex;gap:8px;flex-wrap:wrap"></div><div style="font-size:11px;color:#8a96a8;margin-top:8px">Évolud Chantier · conçu et développé par Saïd OUFQIR</div>';
document.body.appendChild(box);
var $m = box.querySelector('#evg-msg'), $b = box.querySelector('#evg-bar'), $btn = box.querySelector('#evg-btns');
function msg(h, p) { $m.innerHTML = h; if (p != null) $b.style.width = Math.max(2, Math.min(100, p)) + '%'; }
function btn(label, fn, main) { var b = document.createElement('button'); b.textContent = label; b.style.cssText = 'flex:1;padding:12px;border:0;border-radius:10px;font-size:15px;cursor:pointer;' + (main ? 'background:#1f3a5f;color:#fff;font-weight:700' : 'background:#eef1f5;color:#1d2733'); b.onclick = fn; $btn.appendChild(b); return b; }
function close() { box.remove(); }

/* ---------- serveur Évolud ---------- */
function api(body, essai) {   // v6.81 (fait par Saïd) : 6 essais espacés (3 s → 30 s) si le réseau coupe ou si le serveur Google est occupé (« Load failed »)
  /* v6.88 (fait par Saïd) : délai maxi de 90 s par envoi. Avant, une requête que Safari laissait « pendue » (ni réponse ni erreur)
     bloquait le bouton à l'infini (ex. 32 / 78 le 11/12). Elle est maintenant coupée puis refaite, et l'écran affiche chaque nouvel essai.
     Renvoyer un paquet déjà reçu ne crée pas de doublon (mêmes identifiants, même date). */
  essai = essai || 1;
  var b = Object.assign({ token: C.t, device: C.d, user: C.n }, body);
  var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, to = ctl ? setTimeout(function () { try { ctl.abort(); } catch (x) { } }, 90000) : null;
  return fetch(C.u, ctl ? { method: 'POST', body: JSON.stringify(b), signal: ctl.signal } : { method: 'POST', body: JSON.stringify(b) })
    .then(function (r) { return r.json(); }).then(function (j) { if (!j.ok) throw new Error(j.error || 'erreur serveur'); return j; })
    .then(function (j) { clearTimeout(to); return j; }, function (e) { clearTimeout(to); if (e && e.name === 'AbortError') e = new Error('le serveur Évolud ne répond pas (plus de 90 s)'); throw e; })
    .catch(function (e) { if (essai >= 6 || /jeton|token|autoris/i.test(String(e && e.message))) throw e;
      var w = [3, 6, 10, 20, 30][essai - 1]; try { if (api.onRetry) api.onRetry(essai + 1, w, e); } catch (x) { }
      return new Promise(function (ok) { setTimeout(ok, w * 1000); }).then(function () { return api(body, essai + 1); }); });
}
function evoVeille(on) {   // v6.88 : l'écran ne se met pas en veille pendant l'envoi (Safari iOS 16.4+ ; sans effet ailleurs)
  try { if (on) { if (navigator.wakeLock && !window.__evoWL) navigator.wakeLock.request('screen').then(function (l) { window.__evoWL = l; l.addEventListener && l.addEventListener('release', function () { window.__evoWL = null; }); }).catch(function () { }); }
    else if (window.__evoWL) { window.__evoWL.release(); window.__evoWL = null; } } catch (e) { }
}
function errTxt(e) { var t = String((e && e.message) || e || ''); return /load failed|failed to fetch|networkerror|network request failed/i.test(t) ? 'connexion au serveur Évolud coupée (réseau faible ou serveur Google occupé)' : t; }

/* ---------- lecture Gamma ---------- */
var parser = new DOMParser();
function getDoc(url) {
  return fetch(url, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('Gamma ' + r.status); return r.text(); }).then(function (t) { return parser.parseFromString(t, 'text/html'); });
}
var txt = function (e) { return e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : ''; };
var num = function (s) { s = String(s || '').replace(/[€\s]/g, ''); if (/,\d{3}(\.|$)/.test(s) || /\.\d{1,2}$/.test(s)) s = s.replace(/,/g, ''); else s = s.replace(/\./g, '').replace(',', '.'); var n = parseFloat(s); return isNaN(n) ? 0 : n; };
var ymd = function (s) { var m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : ''; };

function readCommandes() { // liste des logements : même source JSON que le tableau « Avancement commande » de Gamma
  var url = location.origin + '/pages/data_tableau_general.php?id_ville=0&id_pot=0&annee=0&scenario=0&territoire=0&etat=0&antenne=0';
  return fetch(url, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('Gamma ' + r.status); return r.text(); }).then(function (t) {
    var j; try { j = JSON.parse(t); } catch (e) { if (/password|connexion/i.test(t)) throw new Error('LOGIN'); throw new Error('liste des logements illisible (Gamma a peut-être changé)'); }
    var rows = Array.isArray(j) ? j : (j.data || j.aaData || []);
    if (!rows.length) throw new Error('aucun logement renvoyé par Gamma');
    var frag = function (h) { return parser.parseFromString('<div>' + String(h == null ? '' : h) + '</div>', 'text/html').body.firstChild; };
    var ph = function (h) { var d = frag(h), img = d.querySelector('img'), sp = d.querySelector('span'); return [txt(sp) || txt(d), img ? (img.getAttribute('title') || '') : '']; };
    var out = {};
    rows.forEach(function (r) {
      var ug = txt(frag(r.code_ug)); if (!/^\d{5,7}$/.test(ug)) return;
      var act = frag(r.action), link = act.querySelector('a[href*="id_ug="]'), id = link ? ((link.getAttribute('href').match(/id_ug=(\d+)/) || [])[1] || '') : (String(r.id_ug || ''));
      var sc = txt(frag(r.scenario)), m = sc.match(/n°\s*(\d+)\s*\(([\d\s.,]+)\s*€\)/);
      out[ug] = { id: id, a: txt(frag(r.adresse)), v: txt(frag(r.ville)), cite: txt(frag(r.pot)), an: txt(frag(r.annee)), cl: txt(frag(r.classe)), doc: txt(frag(r.document)).slice(0, 200),
        ph: [ph(r.preparation), ph(r.conception), ph(r.realisation), ph(r.reception)], sc: m ? +m[1] : '', forf: m ? num(m[2]) : 0 };
    });
    if (!Object.keys(out).length) throw new Error('format de la liste Gamma non reconnu');
    return out;
  });
}

function readPlanning() {
  var s = new Date(Date.now() - 400 * 864e5), e = new Date(Date.now() + 365 * 864e5);
  var body = new URLSearchParams();
  body.set('start', s.toISOString().slice(0, 10) + 'T00:00:00'); body.set('end', e.toISOString().slice(0, 10) + 'T00:00:00');
  body.set('where_requete', ' AND ( antenne.id_territoire="2")');
  body.set('from_requete', 'JOIN etat_process ON ug.id_ug=etat_process.id_ug JOIN pot ON pot.id_pot=ug.id_pot JOIN ville ON ville.id_ville=pot.id_ville JOIN antenne ON antenne.id_antenne=ville.id_antenne ');
  body.set('charge_reno', '0'); body.set('filtre_type', '');
  return fetch(location.origin + '/includes/planning/load_events.php', { method: 'POST', credentials: 'same-origin', body: body })
    .then(function (r) { return r.json(); }).catch(function () { return []; });
}

// v5.24 : page Dossier = nom et téléphone du locataire (étape 2 « Planification de la visite d'entrée »)
function fieldAfter(doc, re) {   // v5.24.4 : la page Dossier répète les champs à chaque étape : on prend la PREMIÈRE valeur NON VIDE
  var all = doc.body ? doc.body.getElementsByTagName('*') : [], hit = false, LBL = /^(Nom locataire|T[ée]l[ée]phone locataire|Mail locataire|Date (de )?(visite|d[ée]but|fin)|Heure|Agent MOE|Choix (TCE|MOE)|Code UG|Adresse|Cit[ée]|Ville|Sc[ée]nario)/i;
  for (var i = 0; i < all.length; i++) { var e = all[i], tg = e.tagName, tx = (e.textContent || '').trim();
    if (!hit) { if (e.children.length === 0 && re.test(tx) && tx.length < 40) hit = true; continue; }
    var v = '';
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tg)) { if (/^(hidden|button|submit)$/i.test(e.type || '')) continue;
      v = tg === 'SELECT' ? String((e.selectedOptions && e.selectedOptions[0] && e.selectedOptions[0].textContent) || (e.querySelector('option[selected]') || {}).textContent || '').trim() : String(e.value || e.getAttribute('value') || e.getAttribute('data-value') || e.textContent || '').trim();
      if (!v) { var ph = String(e.getAttribute('placeholder') || '').trim(); if (ph && !re.test(ph)) v = ph; }
      if (v) return v; hit = false; continue; }
    if (e.children.length === 0 && tx && !/^(SCRIPT|STYLE|OPTION)$/.test(tg)) { if (LBL.test(tx)) { hit = re.test(tx); continue; } return tx; }
  }
  return '';
}
/* v6.19 : étapes datées de la fiche dossier (« Etape 4 : Visite d'entrée – Visite terminée le 13/11/2026 par … ») → historique / preuves dans Évolud */
function etapesOf(doc) {
  var root = doc.body || doc.documentElement, w = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT), n, C = [];
  while ((n = w.nextNode())) { var p = n.parentElement && n.parentElement.tagName; if (p === 'SCRIPT' || p === 'STYLE' || p === 'OPTION') continue; var t = (n.textContent || '').replace(/\s+/g, ' ').trim(); if (t) C.push(t); }
  var out = [], cur = null, seen = {}, DT = /\b(\d{2})\/(\d{2})\/(\d{4})(?:\s+(?:à|a)\s+(\d{1,2})[h:](\d{2}))?/;
  C.forEach(function (t) {
    var h = t.match(/^Etape\s+(actuelle\s+)?(\d+)\s*:\s*(.*)$/i);
    if (h) { cur = { n: +h[2], lab: h[3].replace(/\s+(?:r[ée]alis[ée]e?|termin[ée]e?|valid[ée]e?)\s+le\s+.*$/i, '').slice(0, 90) };
      if (h[1]) { out.push([cur.n, cur.lab, 'étape actuelle', '']); cur = null; return; } if (!cur.lab) return; }
    if (!cur) return;
    if (!cur.lab && !DT.test(t)) { cur.lab = t.slice(0, 90); return; }   // v6.65 : « Etape 6 : » et « Validation de commande TCE » dans 2 morceaux de texte
    if (!/(r[ée]alis|termin|valid|effectu|fait|r[ée]ceptionn|lev[ée]|planifi|d[ée]pos)[a-zà-ÿ]*\s+le\s+\d{2}\/\d{2}\/\d{4}/i.test(t)) return;
    var m = t.match(DT), k = cur.n + '|' + t; if (!m || seen[k]) return; seen[k] = 1;
    out.push([cur.n, cur.lab, t.slice(0, 160), m[3] + '-' + m[2] + '-' + m[1] + (m[4] ? 'T' + ('0' + m[4]).slice(-2) + ':' + m[5] : '')]);
  });
  return out.slice(0, 30);
}
function readDossier(id) {   // v5.28.3 : champs lus par leur nom (nom_locataire, telephone_locataire…) – l'étiquette est APRÈS la case dans Gamma
  return fetch(BASE + '?module=dossier&id_ug=' + id, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('Gamma ' + r.status); return r.text(); }).then(function (raw) {
    var doc = parser.parseFromString(raw, 'text/html');
    var val = function (nm) { var E = doc.querySelectorAll('[name="' + nm + '"],#' + nm); for (var k = 0; k < E.length; k++) { var v = String(E[k].getAttribute('value') || E[k].value || '').trim(); if (v) return v; } return ''; };
    var n = val('nom_locataire') || val('nom_occupant'), t = (val('telephone_locataire') || val('telephone_occupant')).replace(/[^\d+]/g, ''), m = val('mail_locataire'), pn = val('prenom_locataire') || val('prenom_occupant');   /* v6.82 : aussi « occupant » */
    if (pn && n && n.toLowerCase().indexOf(pn.toLowerCase()) < 0) n = n + ' ' + pn; else if (pn && !n) n = pn;   /* v6.39 : prénom */
    if (!n) n = fieldAfter(doc, /^\s*Nom\s+(du\s+)?(locataire|occupant)\s*\*?\s*:?\s*$/i);
    if (!t) t = fieldAfter(doc, /^\s*T[ée]l[ée]phone\s+(du\s+)?locataire\s*\*?\s*:?\s*$/i).replace(/[^\d+]/g, '');
    if (/^[\d\s.+]{8,}$/.test(n)) { if (!t) t = n.replace(/[^\d+]/g, ''); n = ''; }
    if (t === '0' || /^0+$/.test(t)) t = '';
    if (!n && /locataire|occupant/i.test(raw)) try { var Z = window.__evoDbgNom = window.__evoDbgNom || [];   /* v6.82 : trace (3 dossiers) pour comprendre pourquoi le nom manque – gardée en mémoire vive, pas dans le navigateur */
      if (Z.length < 3) { var F = [].slice.call(doc.querySelectorAll('input[name],select[name],textarea[name]')).filter(function (e) { return /locat|occup|nom|prenom/i.test(e.name); }).slice(0, 8).map(function (e) { return e.name + (String(e.getAttribute('value') || e.value || '').trim() ? '=rempli' : '=vide'); });
        var ea = (etapesOf(doc).filter(function (x) { return x[2] === 'étape actuelle'; })[0] || []); Z.push('id ' + id + ' · étape ' + (ea[0] || '?') + ' ' + String(ea[1] || '').slice(0, 30) + ' · champs : ' + (F.join(', ') || 'aucun') + ' · mot « locataire » : ' + (/locataire/i.test(raw) ? 'oui' : 'non')); } } catch (e) { }
    // dossier : montants, scénario cible, dates de travaux, documents (diags amiante / plomb avec présence Oui/Non)
    var docs = [], re = /<td>\s*([^<]{2,60}?)\s*<\/td>\s*<td>\s*<a href="\.?\/?(fichiers\/[^"]+)"[^>]*>[^<]*<\/a>\s*<\/td>\s*<td>\s*(?:<span[^>]*>\s*(Oui|Non)\s*<\/span>)?\s*<\/td>/gi, mm;
    while ((mm = re.exec(raw)) && docs.length < 40) docs.push([mm[1].trim(), mm[2], mm[3] || '']);
    var D = { mi: num(val('montant_travaux')), mc: num(val('montant_commande')), sc: val('scenario_cible'), deb: val('date_rdv_travaux'), fin: val('date_fin_travaux'), docs: docs,
      am: /Pr[ée]sence amiante ou plomb dans l'UG/i.test(raw), et: etapesOf(doc) };
    if (!n && !/locataire|occupant/i.test(raw)) D.nl = 1;   /* v6.83 : dossier Gamma SANS rubrique locataire (logement pas lancé / hors périmètre) – ce n'est pas un nom « non trouvé » */
    return (n || t || docs.length || (D.et || []).length || D.mc || D.deb) ? [n.slice(0, 60), t.slice(0, 20), m.slice(0, 80), D] : null;   // v6.65 : étapes datées gardées même si le nom n'est pas lu
  }).catch(function () { return null; });
}
/* v6.18 : colonnes Codes / Cotraitant / TVA / Lot des bons de commande (lues par le titre des colonnes, où qu'elles soient sur la page) */
var nK = function (s) { return String(s || '').toLowerCase().replace(/[’']/g, "'").normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '').slice(0, 60); };
var tvaN = function (s) { s = String(s || '').trim(); if (!s) return ''; var n = num(s.replace(/%/g, '').trim()); if (!n) return s; return /%/.test(s) || n > 1 ? Math.round(n * 10) / 1000 : n; };
function colsOf(tab) {
  var hr = tab.querySelector('thead tr') || [].slice.call(tab.querySelectorAll('tr')).filter(function (r) { return r.querySelector('th'); })[0];
  if (!hr) return null;
  var H = [].slice.call(hr.cells).map(function (c) { return txt(c).toLowerCase(); }), f = function (re) { for (var i = 0; i < H.length; i++) if (re.test(H[i])) return i; return -1; };
  var o = { art: f(/article|d[ée]signation|libell/), pu: f(/prix|p\.?\s*u/), code: f(/^codes?\b|code\s*(bpu|article|prix)/), cot: f(/co-?\s*traitant|entreprise|intervenant/), tva: f(/tva/), lot: f(/^lots?\b/), H: H };
  return (o.code >= 0 || o.cot >= 0 || o.tva >= 0 || o.lot >= 0) ? o : (H.length ? { H: H } : null);
}
function extraOf(doc) {   // article|PU → [code, cotraitant, TVA, lot]
  var X = {}, heads = [];
  [].slice.call(doc.querySelectorAll('table')).forEach(function (tab) {
    var o = colsOf(tab); if (!o) return; if (heads.length < 3) heads.push(o.H.join(' | '));
    if (!(o.code >= 0 || o.cot >= 0 || o.tva >= 0 || o.lot >= 0)) return;
    var ia = o.art >= 0 ? o.art : 0, ip = o.pu >= 0 ? o.pu : 1;
    [].slice.call(tab.querySelectorAll('tbody tr')).forEach(function (tr) { var c = tr.cells; if (!c || c.length <= ia || /Total|Budget|Delta/i.test(txt(tr))) return;
      var g = function (i) { return i >= 0 && c[i] ? txt(c[i]) : ''; }, v = [g(o.code), g(o.cot), tvaN(g(o.tva)), g(o.lot)];
      if (v.join('') === '') return;
      X[nK(g(ia)) + '|' + num(g(ip)).toFixed(2)] = v; X[nK(g(ia))] = X[nK(g(ia))] || v; });
  });
  X.__h = heads; return X;
}
function addX(row, X, c) {   // ajoute [code, cotraitant, TVA, lot] à la ligne lue (sinon colonnes 6 à 9 du tableau si elles existent)
  var v = X[nK(row[0]) + '|' + Number(row[1] || 0).toFixed(2)] || X[nK(row[0])];
  if (!v && c && c.length >= 9) v = [txt(c[5]), txt(c[6]), tvaN(txt(c[7])), txt(c[8])];
  return v && v.join('') !== '' ? row.concat(v) : row;
}
function readVTE(id) {
  return getDoc(BASE + '?module=visualisation_visite&id_ug=' + id).then(function (doc) {
    var H2 = [].slice.call(doc.querySelectorAll('h2'));
    var res = H2.filter(function (h) { return /R[ée]sum[ée] de la commande/i.test(txt(h)); })[0];
    if (!res) return null;
    var X = extraOf(doc); try { if (X.__h.length) localStorage.setItem('evolud_dbg_bdc', X.__h.join(' // ').slice(0, 600)); } catch (e) { }
    var sec = H2.filter(function (h) { return /ligne n°/i.test(txt(h)); }).map(function (h) {
      var n = txt(h).replace(/^.*ligne n°\s*\d+\s*:\s*/i, ''); var el = h.nextElementSibling, tot = 0, com = '', SL = [];
      for (var k = 0; k < 4 && el; k++, el = el.nextElementSibling) { var ta = el.querySelector && el.querySelector('textarea'); if (ta && !com) com = (ta.value || ta.textContent || '').trim().slice(0, 400);
        var trs = el.querySelectorAll ? [].slice.call(el.querySelectorAll('tbody tr')) : [], tr = trs.filter(function (r) { return /Total g[ée]n[ée]ral/i.test(txt(r)); })[0];
        if (tr) { trs.forEach(function (r) { var c = r.cells; if (c.length >= 5 && !/Total|Budget|Delta/i.test(txt(r))) SL.push(addX([txt(c[0]).slice(0, 160), num(txt(c[1])), txt(c[2]), num(txt(c[3])), num(txt(c[4]))], X, c)); }); tot = num(txt(tr.cells[tr.cells.length - 1])); break; } }
      return [n, Math.round(tot * 100) / 100, com, SL];
    });
    var tab = res.nextElementSibling && res.nextElementSibling.querySelector('table');
    var L = [], tot = 0, cible = 0;
    if (tab) [].slice.call(tab.querySelectorAll('tbody tr')).forEach(function (tr) {
      var c = tr.cells, t0 = txt(tr);
      if (/Total g[ée]n[ée]ral/i.test(t0)) tot = num(txt(c[c.length - 1]));
      else if (/Budget cible/i.test(t0)) cible = num(txt(c[c.length - 1]));
      else if (c.length >= 5 && !/Delta/i.test(t0)) L.push(addX([txt(c[0]).slice(0, 160), num(txt(c[1])), txt(c[2]), num(txt(c[3])), num(txt(c[4]))], X, c));
    });
    return { tot: Math.round(tot * 100) / 100, cible: cible, sec: sec, l: L, x: 1 };
  }).catch(function () { return null; });
}
/* v6.18.1 : bon de commande Gamma – index.php?module=visualisation_bdc&id_ug=…&commande=…
   colonnes : ARTICLE (« code - désignation ») | PRIX UNITAIRE | UNITÉ | QTÉ | TOTAL HT | TVA | TOTAL TTC | CEE (+ COTRAITANT / LOT si Gamma les affiche) */
var BST = { noLink: 0, codes: 0 };
/* cotraitants du chantier (Saïd) : VMC → GDS, soufflage → ISOWECK, le reste → BBNE (si Gamma ne l'indique pas) */
function cotrOf(a) { a = String(a || '').toLowerCase(); return /insufflation|soufflage|flocons/.test(a) ? 'ISOWECK' : /vmc|ventilation|entr[ée]es d.air|extracteur|bouche/.test(a) ? 'GDS' : 'BBNE'; }
function mergeBDC(R, M) {   // ajoute [code, cotraitant, TVA, lot, CEE] aux lignes du bon déjà lu
  var put = function (r) { if (r.length > 5 && r.slice(5).join('') !== '') return r; var v = M[nK(r[0]) + '|' + Number(r[1] || 0).toFixed(2)] || M[nK(r[0])]; return v ? r.slice(0, 5).concat(v) : r; };
  R.l = (R.l || []).map(put); (R.sec || []).forEach(function (x) { x[3] = (x[3] || []).map(put); }); R.cmd = M.__cmd; if (M.__ded) { R.ded = M.__ded; R.dedT = M.__dedT; R.dedL = M.__dedL; } return R;
}
/* v6.63 (fait par Saïd) : vraie DATE D'ÉDITION du bon de commande, lue sur la page du bon (visualisation_bdc).
   Priorité : « édité / généré / créé / émis / signé / validé / commandé le JJ/MM/AAAA », puis « Date (de commande / d'édition / …) : JJ/MM/AAAA »,
   puis la 1re date de la page hors tableau des articles. Le texte trouvé est gardé (dedT) pour contrôle. */
function pageDate(d) {
  if (!d || !d.body) return null;
  var T = '', w = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT), n, inTab = '';
  while ((n = w.nextNode())) { var pe = n.parentElement; if (pe && /^(SCRIPT|STYLE|OPTION)$/.test(pe.tagName)) continue; var t = (n.textContent || '').replace(/\s+/g, ' ').trim(); if (!t) continue; T += ' ' + t; if (!(pe && pe.closest && pe.closest('table'))) inTab += ' ' + t; }
  var iso = function (m) { var j = ('0' + m[1]).slice(-2), mo = ('0' + m[2]).slice(-2); return +m[3] > 2015 && +mo >= 1 && +mo <= 12 && +j >= 1 && +j <= 31 ? m[3] + '-' + mo + '-' + j : ''; };
  var R = [/((?:[ée]dit|g[ée]n[ée]r|cr[ée]{1,2}|[ée]mi|sign|valid|command|[ée]tabli)[a-zé]*\s+le\s*:?\s*)(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/i,
           /(date\s*(?:de\s*(?:la\s*|l['’]\s*)?)?(?:commande|[ée]dition|cr[ée]ation|validation|bon|[ée]mission|signature|du bon)?\s*:?\s*)(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/i];
  for (var k = 0; k < R.length; k++) { var m = T.match(R[k]); if (m) { var v = iso([0, m[2], m[3], m[4]]); if (v) return { d: v, t: T.substr(Math.max(0, m.index - 30), 110).trim() }; } }
  var m2 = inTab.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m2) { var v2 = iso(m2); if (v2) return { d: v2, t: '(1re date de la page) ' + inTab.substr(Math.max(0, m2.index - 40), 100).trim() }; }
  try { localStorage.setItem('evolud_dbg_ded', T.slice(0, 600)); } catch (e) { }
  return null;
}
function bdcLinks(doc, raw, id) {
  var S = {}, re = /module=visualisation_bdc[^"'\s<>]*?commande=(\d+)/gi, m;
  [].slice.call(doc ? doc.querySelectorAll('a[href*="visualisation_bdc"],[onclick*="visualisation_bdc"],[data-href*="visualisation_bdc"]') : []).forEach(function (a) { var h = (a.getAttribute('href') || '') + ' ' + (a.getAttribute('onclick') || '') + ' ' + (a.getAttribute('data-href') || ''); var k = h.match(/commande=(\d+)/); if (k) S[k[1]] = 1; });
  while (raw && (m = re.exec(raw))) S[m[1]] = 1;
  return Object.keys(S);
}
function readBDC(id, doc) {
  var cmds = bdcLinks(doc, doc && doc.documentElement ? doc.documentElement.innerHTML : '', id);
  var getCmds = cmds.length ? Promise.resolve(cmds) : fetch(BASE + '?module=dossier&id_ug=' + id, { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (raw) { return bdcLinks(null, raw, id); }).catch(function () { return []; });
  return getCmds.then(function (C) {
    if (!C.length) { BST.noLink++; return null; }
    return Promise.all(C.map(function (c) { return getDoc(BASE + '?module=visualisation_bdc&id_ug=' + id + '&commande=' + c).catch(function () { return null; }); })).then(function (D) {
      var M = { __cmd: C.join(',') }, n = 0, DD = [];
      D.forEach(function (d, k) { if (!d) return; var pd = pageDate(d); if (pd) DD.push([pd.d, C[k], pd.t]);
        [].slice.call(d.querySelectorAll('table')).forEach(function (tab) {
          var o = colsOf(tab); if (!o || !o.H) return; var H = o.H, f = function (re) { for (var i = 0; i < H.length; i++) if (re.test(H[i])) return i; return -1; };
          var iA = f(/article|d[ée]signation/), iP = f(/prix/), iT = f(/tva/), iC = f(/cee/), iCo = f(/co-?\s*traitant|entreprise/), iL = f(/^lots?\b/);
          if (iA < 0 || iP < 0) return;
          try { localStorage.setItem('evolud_dbg_bdc2', H.join(' | ').slice(0, 300)); } catch (e) { }
          var pend = '';
          [].slice.call(tab.querySelectorAll('tbody tr, tr')).forEach(function (tr) { var c = tr.cells; if (!c || !c.length || tr.querySelector('th')) return;
            var g = function (i) { return i >= 0 && c[i] ? txt(c[i]) : ''; }, a = g(iA), pu = g(iP);
            if (c.length <= iP || !pu) { if (/^\d{8,12}\s*-/.test(txt(tr))) pend = txt(tr); return; }   // article seul sur sa ligne : rattaché à la ligne suivante
            if (!/^\d{8,12}\s*-/.test(a) && pend) a = pend; pend = '';
            var mm = a.match(/^(\d{8,12})\s*-\s*(.*)$/); if (!mm) return;
            var v = [mm[1], g(iCo) || cotrOf(mm[2]), tvaN(g(iT)), g(iL), g(iC)];
            M[nK(mm[2]) + '|' + num(pu).toFixed(2)] = v; M[nK(mm[2])] = M[nK(mm[2])] || v; n++; });
        }); });
      if (n) BST.codes++;
      if (DD.length) { DD.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; }); M.__ded = DD[0][0]; M.__dedT = DD[0][2]; M.__dedL = DD.map(function (x) { return x[0] + ' (cde ' + x[1] + ')'; }).join(', '); BST.ded = (BST.ded || 0) + 1; }
      return (n || DD.length) ? M : null;
    });
  }).catch(function () { return null; });
}

/* v5.28 : réserves MOE (page « Réserves » du logement) – reprise du favori « Gamma du jour v5 », étape 3 */
function readReserves(id) {
  return fetch(BASE + '?module=reserve&id_ug=' + id, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('Gamma ' + r.status); return r.text(); }).then(function (h) {
    var d = parser.parseFromString(h, 'text/html'), R = [], cur = null, n;
    var cl = function (t) { return String(t || '').replace(/\s+/g, ' ').trim(); }, dt = function (m) { return m[3] + '-' + m[2] + '-' + m[1]; };
    var w = d.createTreeWalker(d.body || d.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while ((n = w.nextNode())) {
      if (n.nodeType === 1) { if (n.tagName === 'TEXTAREA') { var desc = cl(n.textContent || n.value || ''); if (desc) { cur = [desc.replace(/[;\r\n]+/g, ' ').slice(0, 400), '', '', '']; R.push(cur); } else cur = null; } continue; }
      if (!cur || (n.parentElement && n.parentElement.tagName === 'TEXTAREA')) continue;
      var t = cl(n.textContent); if (!t) continue;
      var m = t.match(/Ajout[ée]+e?\s+le\s+(\d{2})[-\/](\d{2})[-\/](\d{4})/i); if (m && !cur[1]) cur[1] = dt(m);
      m = t.match(/valid[ée]*e?\s+le\s+(\d{2})[-\/](\d{2})[-\/](\d{4})/i);
      if (m && !cur[2]) { cur[2] = dt(m); var p = t.match(/par\s+([A-Za-zÀ-ÿ' -]{2,40}?)(?:\s+Retour|$)/i); cur[3] = p ? cl(p[1]) : ''; }
      else if (cur[2] && !cur[3]) { var p2 = t.match(/^par\s+([A-Za-zÀ-ÿ' -]{2,40}?)(?:\s+Retour|$)/i); if (p2) cur[3] = cl(p2[1]); }
    }
    return R;
  });
}

function pool(items, n, fn, onStep) {
  var i = 0, done = 0, out = {};
  return new Promise(function (ok) {
    if (!items.length) return ok(out);
    function next() {
      if (i >= items.length) return;
      var k = items[i++];
      fn(k).then(function (v) { out[k] = v; }).catch(function () { }).then(function () { done++; onStep(done, items.length); if (done === items.length) ok(out); else next(); });
    }
    for (var j = 0; j < n; j++) next();
  });
}


/* ---------- v6.39 : 🆕 nouveautés depuis le dernier passage (comparaison avec la photo gardée sur cet appareil) – fait par Saïd OUFQIR ---------- */
var NOUV = [];
function diffGamma(L) {
  var KS = 'evolud_gamma_snap_v1', S = null; try { S = JSON.parse(GET(KS) || 'null'); } catch (e) { S = null; }
  var fr = function (d) { d = String(d || ''); return d ? d.slice(0, 10).split('-').reverse().join('/') + (d.length > 10 && d.slice(11, 16) !== '00:00' ? ' ' + d.slice(11, 16) : '') : ''; };
  var ETP = ['Préparation', 'Conception (VTE)', 'Réalisation (travaux)', 'Réception (VTS)'], N = {}, out = [];
  Object.keys(L).forEach(function (ug) { var o = L[ug];
    N[ug] = { p: (o.ph || []).map(function (p) { return p[0] || ''; }), vt: o.vteRdv || '', d: o.deb || '', f: o.fin || '', vs: (o.vts || []).filter(function (d) { return d && d <= TODAY; }).sort().pop() || '', vr: o.vtsRdv || '',
      b: o.bdc && o.bdc.tot ? Math.round(o.bdc.tot) : 0, n: (o.loc || [])[0] || '', t: (o.loc || [])[1] || '' }; });
  if (S && S.u) Object.keys(N).forEach(function (ug) { var a = S.u[ug], b = N[ug], L2 = [];
    if (!a) { out.push('🆕 <b>' + ug + '</b> : nouveau logement dans Gamma'); return; }
    b.p.forEach(function (x, i) { if (x && x !== (a.p || [])[i]) L2.push(ETP[i] + ' → <b>' + x + '</b>'); });
    if (b.vt && b.vt !== a.vt) L2.push('📅 RDV VTE ' + fr(b.vt));
    if ((b.d || b.f) && (b.d !== a.d || b.f !== a.f)) L2.push('🔨 travaux ' + (b.d ? 'du ' + fr(b.d) + ' ' : '') + (b.f ? 'au ' + fr(b.f) : ''));
    if (b.vs && b.vs !== a.vs) L2.push('🏁 <b>VTS faite le ' + fr(b.vs) + '</b>'); else if (b.vr && b.vr !== a.vr && b.vr.slice(0, 10) > TODAY) L2.push('🏁 RDV VTS ' + fr(b.vr));
    if (b.b && b.b !== a.b) L2.push('📄 bon de commande ' + b.b.toLocaleString('fr-FR') + ' €');
    if ((b.n && b.n !== a.n) || (b.t && b.t !== a.t)) L2.push('👤 locataire ' + [b.n, b.t].filter(Boolean).join(' · '));
    if (L2.length) out.push('<b>' + ug + '</b> : ' + L2.join(' · ')); });
  SAVE(KS, JSON.stringify({ at: Date.now(), u: N }));
  NOUV = S && S.u ? out : null;
  return NOUV;
}
function nouvHtml() {
  if (NOUV === null) return '<br><span style="font-size:12px;color:#555">🆕 Première lecture sur cet appareil : les nouveautés s\'afficheront à partir du prochain passage.</span>';
  if (!NOUV.length) return '<br>🆕 <b>Rien de nouveau</b> dans Gamma depuis le dernier passage.';
  return '<br>🆕 <b>' + NOUV.length + ' logement(s) avec du nouveau :</b><div style="max-height:220px;overflow:auto;margin-top:4px;font-size:12px;line-height:1.5;border-top:1px solid #ddd;padding-top:4px">' + NOUV.join('<br>') + '</div>';
}

/* ---------- déroulé ---------- */
var fini, echec, COMPLET = false;   /* v6.83 : COMPLET = bouton « 🔎 Complète » (relit les noms manquants) ; sinon ⚡ rapide = seulement le nouveau */
var fini_, echec_;   /* v6.81 : fin de la mise à jour (réussite / problème), réutilisées par « Réessayer l'envoi » */
function run(complet) {
  COMPLET = complet === true; $btn.innerHTML = '';
  var L, EV, stats = { log: 0, bdc: 0, trav: 0, vte: 0, vts: 0 };
  msg((COMPLET ? '🔎 Mise à jour complète' : '⚡ Mise à jour rapide (seulement le nouveau)') + '<br>1/4 – Lecture de la liste des logements dans Gamma…', 5);
  PRET.then(readCommandes).then(function (x) {   /* v6.82 : on attend la mémoire IndexedDB */
    L = x; stats.log = Object.keys(L).length;
    msg('2/4 – Lecture du planning (travaux, VTE, VTS)… <b>' + stats.log + '</b> logements trouvés', 15);
    return readPlanning();
  }).then(function (ev) {
    EV = Array.isArray(ev) ? ev : (ev && ev.events) || [];
    EV.forEach(function (e) {
      var p = e.extendedProps || {}, ug = String(p.code_ug || (String(e.title || '').match(/\b(\d{6})\b/) || [])[1] || '');
      if (!ug) return; var o = L[ug] = L[ug] || { id: p.id_ug || '' }; if (!o.id && p.id_ug) o.id = String(p.id_ug);
      var t = String(e.title || ''), s = ymd(e.start), f = ymd(e.end) || s;
      if (/travaux/i.test(t)) { if (!o.deb || s < o.deb) o.deb = s; if (!o.fin || f > o.fin) o.fin = f; (o.trav = o.trav || []).push({ deb: s, fin: f }); stats.trav++; }
      else if (/\bVTS\b|r[ée]ception|sortie/i.test(t)) { o.vtsRdv = String(e.start || '').slice(0, 16); (o.vts = o.vts || []).push(s); stats.vts++; }
      else if (/\bVTE\b|entr[ée]e/i.test(t)) { o.vteRdv = String(e.start || '').slice(0, 16); (o.vte = o.vte || []).push({ d: s, h: String(e.start || '').slice(11, 16), f: String(e.end || '').slice(11, 16) }); stats.vte++; }
      else { (o.ev = o.ev || []).push([t.slice(0, 60), s, f]); }
      if (p.tce) o.tce = p.tce; if (p.moe) o.moe = p.moe; if (p.charge) o.charge = p.charge;
    });
    // bons de commande : logements non annulés dont la VTE a eu lieu ou est passée (préparation OK, travaux planifiés ou RDV VTE passé)
    var ids = Object.keys(L).filter(function (ug) {
      var o = L[ug]; if (!o.id) return false;
      var ann = o.ph && o.ph.every(function (p) { return /Annul/i.test(p[0]); }); if (ann) return false;
      var ok = o.ph && o.ph.slice(1).some(function (p) { return /^Ok$/i.test(p[0]); }); // conception validée (VTE faite) ou au-delà
      return ok || o.deb || (o.vteRdv && o.vteRdv.slice(0, 10) <= TODAY) || (C.ugs && C.ugs.indexOf(ug) >= 0);
    });
    // mémoire des bons de commande déjà lus (sur cet appareil) : on ne relit que les nouveaux logements,
    // ceux dont l'étape Gamma a changé, et une petite partie des plus anciens (contrôle tournant)
    var KC = 'evolud_bdc_cache_v3', cache = {}; try { cache = JSON.parse(GET(KC) || '{}') || {}; } catch (e) { cache = {}; }
    var sig = function (o) { return (o.ph || []).map(function (p) { return p[0] + ':' + p[1]; }).join('|') + '#' + o.sc + '#' + o.forf; };
    var now0 = Date.now(), old = [], todo = ids.filter(function (ug) { var c = cache[ug]; if (!c || c.sig !== sig(L[ug])) return true; if (c.bdc && (c.bdc.sec || []).length && !(c.bdc.sec || []).some(function (x) { return x && x[3] && x[3].length; })) return true; /* v5.14 : relire une fois pour avoir le détail des lignes par rubrique */ if (now0 - (c.at || 0) > 14 * 864e5) old.push(ug); return false; });
    old.sort(function (a, b) { return (cache[a].at || 0) - (cache[b].at || 0); }); /* v6.66 : plus de relecture « de contrôle » des bons déjà lus – un bon n'est relu que si son étape Gamma a changé */
    ids.forEach(function (ug) { if (cache[ug] && todo.indexOf(ug) < 0 && cache[ug].bdc) L[ug].bdc = cache[ug].bdc; });
    stats.cache = ids.length - todo.length;
    msg('3/4 – Bons de commande : ' + todo.length + ' à lire' + (stats.cache ? ' (' + stats.cache + ' déjà connus)' : '') + '…', 22);
    return pool(todo, 6, function (ug) { return readVTE(L[ug].id); }, function (d, n) { msg('3/4 – Bons de commande : <b>' + d + ' / ' + n + '</b>' + (stats.cache ? ' · ' + stats.cache + ' déjà connus' : ''), 22 + 58 * d / n); })
      .then(function (B) { Object.keys(B).forEach(function (ug) { cache[ug] = { sig: sig(L[ug]), bdc: B[ug] || null, at: Date.now() }; }); SAVE(KC, JSON.stringify(cache));
        // v6.18.1 : on complète UNIQUEMENT les bons qui n'ont pas encore leurs codes (page « bon de commande »), une seule fois par logement – rien d'autre n'est relu
        var need = ids.filter(function (ug) { var c = cache[ug], b = c && c.bdc; return b && !b.cx && (b.l || []).length && !(b.l || []).some(function (r) { return r.length > 5; }); });
        /* v6.63 : date d'édition des bons déjà connus – cherchée une fois par bon (150 par lancement au maximum, pour ne pas surcharger Gamma) */
        var needD = [];   // v6.65 : la page du bon n'a pas de date (vérifié le 09/12) → la date vient de l'étape 6 du dossier, plus de relecture des bons
        need = need.concat(needD);
        if (!need.length) return B;
        return pool(need, 6, function (ug) { return readBDC(L[ug].id, null).then(function (M) { var b = cache[ug].bdc; b.cx = 1; b.dx = 1; if (M) mergeBDC(b, M); return b; }); }, function (d, n) { msg('3/4 – Codes, TVA et dates des bons de commande : <b>' + d + ' / ' + n + '</b>', 22 + 58 * d / n); })
          .then(function (E) { Object.keys(E).forEach(function (ug) { if (E[ug]) { cache[ug].bdc = E[ug]; L[ug].bdc = E[ug]; } }); SAVE(KC, JSON.stringify(cache)); return B; }); });
  }).then(function (B) {
    Object.keys(B).forEach(function (ug) { if (B[ug]) L[ug].bdc = B[ug]; });
    // v5.24 : coordonnées des locataires (page Dossier) – lues une fois puis gardées en mémoire, contrôle tous les 30 jours
    var KL = 'evolud_loc_cache_v4', lc = {}; try { lc = JSON.parse(GET(KL) || '{}') || {}; } catch (e) { lc = {}; }
    var cand = Object.keys(L).filter(function (ug) { var o = L[ug]; return o.id && (o.bdc || o.deb || o.vteRdv || !(o.ph || []).every(function (p) { return /Annul/i.test(p[0]); })); });   /* v6.39 : tous les logements non annulés (fiches VTE) */
    /* v6.66 : un dossier déjà lu n'est JAMAIS relu, sauf : jamais lu, lecture ratée (après 12 h), ou bon de commande sans date de validation (étape 6) encore */
    var has6 = function (c) { return c && c.v && c.v[3] && (c.v[3].et || []).some(function (x) { return x[0] === 6 && x[3]; }); };
    var sansNom = function (c) { return COMPLET && c && c.v && !c.v[0] && (Date.now() - (c.at || 0)) > ((c.v[3] && c.v[3].nl) ? 7 * 864e5 : 12 * 36e5); };   /* v6.83 : relu SEULEMENT avec le bouton 🔎 Complète (sans rubrique locataire : 1 fois par semaine max) */   /* v6.83 : sans rubrique locataire → relu 1 fois par semaine seulement */   /* v6.82 : nom pas encore saisi dans Gamma lors de la 1re lecture → relu tous les 3 jours (avant : plus jamais relu) */
    var todoL = cand.filter(function (ug) { var c = lc[ug]; if (!c) return true; if (!c.v) return (Date.now() - (c.at || 0)) > 12 * 36e5; if (sansNom(c)) return true; if (has6(c)) return false; return !!L[ug].bdc && (Date.now() - (c.at || 0)) > 20 * 36e5; });
    /* v6.65 : d'abord les logements avec bon de commande sans étapes datées (date de validation), 200 dossiers par passage pour ne pas être bloqué par Gamma */
    var pri = function (ug) { var c = lc[ug]; return L[ug].bdc && !has6(c) ? 0 : sansNom(c) ? (c.v[3] && c.v[3].nl ? 3 : 2) : 1; };   /* v6.82 : jamais lus avant les noms à relire */
    todoL.sort(function (a, b) { return pri(a) - pri(b); }); var t0 = todoL.filter(function (u) { return pri(u) === 0; }); todoL = t0.concat(todoL.slice(t0.length).slice(0, COMPLET ? 700 : 200)); stats.dosLus = todoL.length;   /* v6.76 : TOUS les bons sans date de validation sont lus à chaque passage (plus de limite à 200) */   /* v6.38 : nom manquant relu au plus 1 fois par semaine */
    /* v6.19 : étapes datées – complétées petit à petit (120 dossiers par jour au maximum), rien d'autre n'est relu */
    /* v6.66 : supprimé – plus de relecture des dossiers déjà lus */   // v5.28.3 : relecture des noms manquants et des dossiers sans documents   // v5.24.3 : on relit les dossiers où le nom manque
    cand.forEach(function (ug) { if (lc[ug] && lc[ug].v) { L[ug].loc = lc[ug].v.slice(0, 3); if (lc[ug].v[3]) L[ug].dos = lc[ug].v[3]; } });
    stats.loc = cand.filter(function (u) { return L[u].loc; }).length; stats.nom = cand.filter(function (u) { return L[u].loc && L[u].loc[0]; }).length;
    var bilanNoms = function () { try { var E = {}, nb = 0, nl = 0;   /* v6.82 : à quelle étape Gamma sont les logements sans nom (souvent : nom pas encore saisi dans Gamma) */
      Object.keys(L).forEach(function (u) { var o = L[u]; if (!o.loc || o.loc[0]) return; if (o.dos && o.dos.nl) { nl++; return; } nb++; var ea = ((o.dos && o.dos.et) || []).filter(function (x) { return x[2] === 'étape actuelle'; })[0], k = ea ? 'étape ' + ea[0] + ' ' + String(ea[1] || '').slice(0, 25) : 'étape ?'; E[k] = (E[k] || 0) + 1; });
      stats.sansNomEt = Object.keys(E).sort(function (a, b) { return E[b] - E[a]; }).slice(0, 4).map(function (k) { return k.replace(/[<>]/g, '') + ' ×' + E[k]; }).join(' / ');
      stats.nomRelire = nb; stats.sansFiche = nl; } catch (e) { } };
    bilanNoms();
    if (!todoL.length) return B;
    return pool(todoL, 6, function (ug) { return readDossier(L[ug].id); }, function (d, n) { msg('3/4 – Locataires (page Dossier) : <b>' + d + ' / ' + n + '</b>', 76 + 6 * d / n); })
      .then(function (R) { Object.keys(R).forEach(function (ug) { var old = lc[ug] && lc[ug].v; lc[ug] = { v: R[ug] || old || null, at: Date.now() };   /* v6.82 : une lecture ratée n'efface plus ce qu'on avait déjà */ if (R[ug]) { L[ug].loc = R[ug].slice(0, 3); if (R[ug][3]) L[ug].dos = R[ug][3]; } }); SAVE(KL, JSON.stringify(lc)); stats.loc = Object.keys(L).filter(function (u) { return L[u].loc; }).length; stats.nom = Object.keys(L).filter(function (u) { return L[u].loc && L[u].loc[0]; }).length; bilanNoms(); return B; });
  }).then(function (B) {
    // v5.28 : réserves MOE des logements passés en VTS (relues si VTS récente, réserve encore ouverte ou contrôle tournant)
    var KR = 'evolud_res_cache_v1', rc = {}; try { rc = JSON.parse(GET(KR) || '{}') || {}; } catch (e) { rc = {}; }
    var vtsD = function (o) { return (o.vts || []).filter(function (d) { return d && d <= TODAY; }).sort().pop() || ''; };
    // v5.28.1 : aussi les logements dont l'étape « Réception » est faite dans Gamma (VTS du jour pas toujours dans le planning)
    var recOk = function (o) { var p = (o.ph || [])[3]; if (!p) return false; var t = (String(p[0] || '') + ' ' + String(p[1] || '')).trim();
      return /\bok\b|effectu|valid|r[ée]alis|termin|fait/i.test(t) && !/annul|attente|en cours|à faire|a faire|non/i.test(t); };
    var candR = Object.keys(L).filter(function (ug) { return L[ug].id && (vtsD(L[ug]) || recOk(L[ug])); });
    stats.rec = Object.keys(L).filter(function (ug) { return recOk(L[ug]); }).length; try { var e3 = {}; Object.keys(L).forEach(function (ug) { var p = (L[ug].ph || [])[3]; if (p) { var k = String(p[0]) + ' | ' + String(p[1]); e3[k] = (e3[k] || 0) + 1; } }); stats.ph3 = e3; } catch (e) { }
    // v5.28.1 : VTS faite dans Gamma (étape Réception) mais absente du planning → on lit sa date sur la page Dossier
    var needRec = candR.filter(function (ug) { return recOk(L[ug]) && !vtsD(L[ug]) && !(rc[ug] && rc[ug].rec); });
    var setRec = function (ug, d) { if (!d) return; var o = L[ug]; o.vts = (o.vts || []).concat([d]); if (!o.vtsRdv || o.vtsRdv.slice(0, 10) < d) o.vtsRdv = d + 'T00:00'; stats.vts++; };
    candR.forEach(function (ug) { if (recOk(L[ug]) && !vtsD(L[ug]) && rc[ug] && rc[ug].rec) setRec(ug, rc[ug].rec); });
    var recP = !needRec.length ? Promise.resolve({}) : pool(needRec, 6, function (ug) {
      return getDoc(BASE + '?module=dossier&id_ug=' + L[ug].id).then(function (doc) { var m = txt(doc.body).match(/R[ée]ception\s+effectu[ée]e\s+le\s+(\d{2})\/(\d{2})\/(\d{4})/i); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; }).catch(function () { return ''; });
    }, function (d, n) { msg('3/4 – VTS faites dans Gamma : <b>' + d + ' / ' + n + '</b>', 74); });
    return recP.then(function (RD) {
    Object.keys(RD).forEach(function (ug) { if (RD[ug]) { rc[ug] = Object.assign(rc[ug] || {}, { rec: RD[ug] }); setRec(ug, RD[ug]); } });
    var lim = new Date(MIDNIGHT - 45 * 864e5).toISOString().slice(0, 10), oldR = [];
    var todoR = candR.filter(function (ug) { var c = rc[ug], v = vtsD(L[ug]) || (c && c.vts) || TODAY; if (!c || (c.vts !== v && vtsD(L[ug]))) return true;
      if ((c.r || []).some(function (r) { return !r[2]; }) && (Date.now() - (c.at || 0)) > 3 * 864e5) return true;   /* v6.38 : tous les 3 jours */
      if (v >= lim && (Date.now() - (c.at || 0)) > 3 * 864e5) return true; oldR.push(ug); return false; });
    oldR.sort(function (a, b) { return (rc[a].at || 0) - (rc[b].at || 0); }); /* v6.66 : plus de relecture « de contrôle » des réserves déjà lues (seules les réserves encore ouvertes sont suivies) */
    candR.forEach(function (ug) { if (rc[ug] && rc[ug].r && todoR.indexOf(ug) < 0) { L[ug].res = rc[ug].r || []; L[ug].resVts = rc[ug].vts; } });
    if (!todoR.length) { SAVE(KR, JSON.stringify(rc)); return B; }
    return pool(todoR, 6, function (ug) { return readReserves(L[ug].id); }, function (d, n) { msg('3/4 – Réserves MOE (logements en VTS) : <b>' + d + ' / ' + n + '</b>', 76 + 6 * d / n); })
      .then(function (R) { Object.keys(R).forEach(function (ug) { if (!R[ug]) return; var v = vtsD(L[ug]) || (rc[ug] && rc[ug].vts) || TODAY; rc[ug] = Object.assign(rc[ug] || {}, { r: R[ug], vts: v, at: Date.now() }); L[ug].res = R[ug]; L[ug].resVts = v; });
        SAVE(KR, JSON.stringify(rc)); return B; });
    });
  }).then(function (B) {
    stats.res = 0; stats.resO = 0; Object.keys(L).forEach(function (ug) { (L[ug].res || []).forEach(function (r) { stats.res++; if (!r[2]) stats.resO++; }); });
    stats.bdcLien = BST.codes; stats.bdcDate = 0; Object.keys(L).forEach(function (ug) { if (L[ug].bdc && (L[ug].bdc.ded || ((L[ug].dos || {}).et || []).some(function (x) { return x[0] === 6 && x[3]; }))) stats.bdcDate++; });   /* v6.63 */  stats.bdcSansLien = BST.noLink; Object.keys(L).forEach(function (ug) { if (L[ug].bdc) { stats.bdc++; if ((L[ug].bdc.l || []).some(function (r) { return r.length > 5; })) stats.bdcX = (stats.bdcX || 0) + 1; } });
    try { diffGamma(L); } catch (e) { NOUV = []; }
    /* v6.84 (fait par Saïd) : VTE FAITES comptées par LOGEMENT (pas par RDV : « RDV VTE » compte aussi les RDV à venir, déplacés, annulés).
       Une VTE est faite si : étape « Visite d'entrée » terminée dans le dossier Gamma, OU bon de commande, OU RDV VTE passé.
       Liste téléchargeable (bouton « ⬇️ Liste des VTE ») pour comparer avec la tienne. */
    try { var VL = [], CF = {}, ANN = function (o) { return o.ph && o.ph.every(function (p) { return /Annul/i.test(p[0]); }); };
      Object.keys(L).sort().forEach(function (ug) { var o = L[ug], src = [], d = '';
        var e4 = ((o.dos && o.dos.et) || []).filter(function (x) { return x[3] && /visite\s+d.?entr/i.test(String(x[1]) + ' ' + String(x[2])); }).map(function (x) { return x[3].slice(0, 10); }).sort()[0];
        if (e4) { src.push('étape Gamma'); d = e4; }
        if (o.bdc) src.push('bon de commande');
        var rv = (o.vte || []).map(function (v) { return v.d; }).filter(function (x) { return x && x <= TODAY; }).sort().pop(); if (rv) { src.push('RDV passé'); d = d || rv; }
        var c = String(((o.ph || [])[1] || [])[0] || '?'); CF[c] = (CF[c] || 0) + 1;
        if (src.length) VL.push([ug, d, src.join(' + '), ANN(o) ? 'annulé' : '', c, (o.a || '') + ' ' + (o.v || '')]); });
      /* v6.86 (fait par Saïd) : VTE FAITE = bon de commande OK dans Gamma (conception « Ok »). RDV passé sans bon = pas compté (affiché à part). */
      stats.vteF = VL.filter(function (x) { return !x[3] && /bon de commande/.test(x[2]); }).length; stats.vteAnn = VL.filter(function (x) { return x[3] && /bon de commande/.test(x[2]); }).length;
      stats.vteE4 = VL.filter(function (x) { return !x[3] && /étape/.test(x[2]); }).length; stats.vteRdvSeul = VL.filter(function (x) { return !x[3] && !/bon de commande/.test(x[2]); }).length;
      stats.vteConc = Object.keys(CF).sort(function (a, b) { return CF[b] - CF[a]; }).slice(0, 5).map(function (k) { return k.replace(/[<>]/g, '') + ' ×' + CF[k]; }).join(' / ');
      window.__evoVTE = VL; } catch (e) { }
    msg('4/4 – Envoi vers Évolud…', 82); evoVeille(true);
    /* v6.48 (fait par Saïd OUFQIR) : envoi rapide. Les logements sont rangés dans des « tiroirs » fixes (selon leur n° UG) ;
       seuls les tiroirs qui ont changé depuis le dernier envoi de cet appareil sont renvoyés, 3 envois en parallèle.
       Le format lu par l'appli ne change pas (gammaD1…n mis bout à bout = le même JSON). */
    var s = JSON.stringify(L), KS = 'evolud_gamma_envoi_v1', ST = {}; try { ST = JSON.parse(localStorage.getItem(KS) || '{}') || {}; } catch (e) { ST = {}; }
    var hsh = function (t) { var h = 2166136261; for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = (h * 16777619) >>> 0; } return h.toString(36) + ':' + t.length; };
    var SLOT = 28000, PAR = 2, NB = 200;   /* nombre de tiroirs FIXE : même découpage sur le téléphone et le PC */
    var tir = function (ug) { var h = 0; ug = String(ug); for (var i = 0; i < ug.length; i++) h = (h * 31 + ug.charCodeAt(i)) >>> 0; return h % NB; };
    var B = []; for (var t = 0; t < NB; t++) B.push([]);
    Object.keys(L).sort().forEach(function (ug) { B[tir(ug)].push(ug); });
    var premier = true, slots = ['{'], trop = false;
    B.forEach(function (lst) { var txt = lst.map(function (ug) { var e = (premier ? '' : ',') + JSON.stringify(ug) + ':' + JSON.stringify(L[ug]); premier = false; return e; }).join('');
      for (var k = 0; k < PAR; k++) slots.push(txt.slice(k * SLOT, (k + 1) * SLOT)); if (txt.length > PAR * SLOT) trop = true; });
    slots.push('}');
    if (trop) { slots = []; for (var i2 = 0; i2 < s.length; i2 += SLOT) slots.push(s.slice(i2, i2 + SLOT)); NB = 0; }   /* secours : ancien découpage */
    var now = Date.now(), by = C.n || '', H = slots.map(hsh), tout = true;   /* v6.74 (fait par Saïd) : TOUT est renvoyé à chaque fois. L'envoi « seulement ce qui a changé » pouvait mélanger des morceaux de 2 envois → données illisibles dans l'appli (09/12) */
    /* un tiroir dont un morceau a changé est renvoyé en entier (ses 2 morceaux viennent toujours du même envoi) */
    var garde = slots.map(function (p, k) { if (tout || ST.H[k] !== H[k]) return false; if (NB && k >= 1 && k <= NB * PAR) { var b0 = 1 + Math.floor((k - 1) / PAR) * PAR; for (var q = b0; q < b0 + PAR; q++) if (ST.H[q] !== H[q]) return false; } return true; });
    var recs = []; slots.forEach(function (p, k) { if (garde[k]) return; recs.push({ c: 'params', id: 'gammaD' + (k + 1), updatedAt: now, data: { id: 'gammaD' + (k + 1), v: p, updatedAt: now, by: by, run: now } }); });
    var nAv = Math.max(ST.n || 0, tout ? slots.length + 15 : 0); for (var k2 = slots.length + 1; k2 <= nAv; k2++) recs.push({ c: 'params', id: 'gammaD' + k2, updatedAt: now, data: { id: 'gammaD' + k2, v: '', deleted: true, updatedAt: now, by: by } });
    var meta = { run: now, date: TODAY, heure: HEURE, par: by, n: slots.length, stats: stats, ts: now, envoyes: recs.length, nouv: NOUV === null ? null : (NOUV || []).slice(0, 200).map(function (x) { return x.replace(/<[^>]+>/g, ''); }) };
    var send = [], cur = [], taille = 0; recs.forEach(function (r) { var t = (r.data.v || '').length + 200; if (cur.length && (taille + t > 100000 || cur.length >= 40)) { send.push(cur); cur = []; taille = 0; } cur.push(r); taille += t; }); if (cur.length) send.push(cur);   /* v6.94 : paquets ~100 Ko / 40 morceaux (avant 60 Ko / 25) -> moitié moins de paquets, envoi plus rapide, toujours UN PAR UN. Réversible : remettre 60000 / 25. */
    var fait = 0, total = send.length;
    msg('4/4 – Envoi vers Évolud : ' + (total ? total + ' paquet(s) à envoyer (' + recs.length + ' morceau(x) modifié(s) sur ' + slots.length + ')' : 'rien n\'a changé, envoi express'), 84);
    /* v6.81 (fait par Saïd) : les paquets partent UN PAR UN (avant : 3 en même temps). Le serveur Google les traite un par un :
       en parallèle, le 3e attendait trop longtemps et Safari (iPhone) coupait la connexion → « Load failed ».
       Un paquet qui ne passe pas n'arrête plus tout : on continue, puis on refait les paquets ratés après 15 s.
       S'il en reste, le bouton « Réessayer l'envoi » renvoie SEULEMENT ceux-là, sans relire Gamma. */
    var errE = null;
    var envoyer = function (liste) {
      var ko = [];
      return liste.reduce(function (p, i) { return p.then(function () {
        api.onRetry = function (n, w, e) { msg('4/4 – Envoi vers Évolud : ' + fait + ' / ' + total + '<br><small>Paquet ' + (i + 1) + ' : ' + errTxt(e) + '. Nouvel essai ' + n + '/6 dans ' + w + ' s… Laisse Safari ouvert, écran allumé.</small>', 84 + 14 * fait / Math.max(1, total)); };
        return api({ action: 'sync', since: now, records: send[i] }).then(function () { fait++; msg('4/4 – Envoi vers Évolud : ' + fait + ' / ' + total, 84 + 14 * fait / Math.max(1, total)); }, function (e) { errE = e; ko.push(i); });
      }); }, Promise.resolve()).then(function () { return ko; });
    };
    var finir = function (liste) {
      return envoyer(liste).then(function (ko) {
        if (!ko.length || /jeton|token|autoris/i.test(String(errE && errE.message))) return ko;
        msg('4/4 – ' + ko.length + ' paquet(s) pas encore passé(s) (' + errTxt(errE) + '). Nouvel essai dans 15 s…', 84 + 14 * fait / Math.max(1, total));
        return new Promise(function (ok) { setTimeout(ok, 15000); }).then(function () { return envoyer(ko); });
      }).then(function (ko) {
        if (ko.length) { var e = errE || new Error('envoi incomplet'); e.reste = ko; throw e; }
        try { localStorage.setItem(KS, JSON.stringify({ N: NB, n: slots.length, H: H, plein: tout ? Date.now() : (ST.plein || Date.now()) })); } catch (e) { }
        return api({ action: 'sync', since: now, records: [{ c: 'params', id: 'gammaMaj', updatedAt: Date.now(), data: { id: 'gammaMaj', v: meta, updatedAt: Date.now(), by: by } }] });
      }).then(function () { return stats; })
        .catch(function (e) { e.data = s; e.meta = meta; e.reprise = function () { errE = null; return finir(e.reste || []); }; throw e; });
    };
    return finir(send.map(function (x, i) { return i; }));
  }).then(fini = function (st) {
    evoVeille(false); api.onRetry = null;
    msg('✅ <b>Mise à jour terminée</b> (' + TODAY.split('-').reverse().join('/') + ' à ' + HEURE + ')<br>' + st.log + ' logements · ' + st.bdc + ' bons de commande' + (st.bdc ? ' (' + (st.bdcX || 0) + ' avec codes / cotraitant / TVA / lot · ' + (st.bdcDate || 0) + ' avec date de validation)' : '') + '' + (st.bdc && !st.bdcX ? (function () { var d = ''; try { d = (localStorage.getItem('evolud_dbg_bdc2') || localStorage.getItem('evolud_dbg_bdc') || '') + (BST.noLink ? ' · ' + BST.noLink + ' sans lien vers le bon de commande' : ''); } catch (e) { } return '<br><span style="font-size:11px;color:#a33">Codes / cotraitant / TVA / lot non trouvés sur les bons de commande : fais une capture de ce cadre pour Claude</span><br><code style="font-size:9px;word-break:break-all">' + d.replace(/</g, '‹').slice(0, 400) + '</code>'; })() : '') + ' · ' + st.trav + ' dates de travaux · ' + st.vte + ' RDV VTE' + (st.vteF != null ? '<br><b>📋 VTE faites : ' + st.vteF + ' logements</b> <span style="font-size:12px;color:#56627a">(= bon de commande OK dans Gamma' + (st.vteRdvSeul ? ' · ' + st.vteRdvSeul + ' RDV VTE passé(s) sans bon de commande, non comptés' : '') + (st.vteAnn ? ' · ' + st.vteAnn + ' logement(s) annulé(s) après VTE, non comptés' : '') + ')</span><div style="font-size:10px;color:#888">Conception Gamma : ' + (st.vteConc || '') + '</div>' : '') + (st.vts ? ' · ' + st.vts + ' VTS' : '') + (st.loc ? ' · ' + st.loc + ' locataires' : '') + (st.res ? ' · ' + st.res + ' réserves (' + st.resO + ' non validées)' : '') + '<div style="font-size:11px;color:#888;margin-top:4px">v6.95 · ' + (st.dosLus ? st.dosLus + ' dossiers lus · ' : '') + (window.__evoSaveKO ? '<b style="color:#a33">mémoire du navigateur pleine</b> · ' : '') + (st.rec || 0) + ' logements réceptionnés dans Gamma' + (!st.rec && st.ph3 ? ' – étapes réception lues : ' + Object.keys(st.ph3).slice(0, 6).join(' / ').replace(/[<>]/g, '') : '') + '</div>' + (st.sansFiche ? '<div style="font-size:11px;color:#888">' + st.sansFiche + ' logements sans rubrique locataire dans Gamma (logement pas encore lancé) : normal, rien à faire</div>' : '') + (st.loc && st.nom + (st.sansFiche || 0) < st.loc ? (function () { var d = ''; try { d = (window.__evoDbgNom || []).join(' // '); } catch (e) { } return '<br><span style="font-size:11px;color:#a33">' + (st.loc - (st.nom || 0) - (st.sansFiche || 0)) + ' noms de locataires non trouvés (sur ' + st.loc + ')' + (st.sansNomEt ? ' – étape Gamma de ces logements : ' + st.sansNomEt : '') + (st.nomRelire ? ' · ' + st.nomRelire + ' à relire avec le bouton 🔎 Complète' : '') + ' : fais une capture de ce cadre pour Claude</span><br><code style="font-size:9px;word-break:break-all">' + d.replace(/</g, '‹').slice(0, 400) + '</code>'; })() : '') + '<br><span style="font-size:13px;color:#56627a">L\'appli se met à jour chez tout le monde à la prochaine synchro (⟳). Inutile de refaire aujourd\'hui.</span>' + nouvHtml(), 100);
    btn('Fermer', close, true); if (window.__evoVTE && window.__evoVTE.length) btn('⬇️ Liste des VTE', function () { var rows = [['Code UG', 'Date VTE', 'Source', 'Annulé', 'Conception Gamma', 'Adresse']].concat(window.__evoVTE); var csv = '\ufeff' + rows.map(function (r) { return r.map(function (x) { return '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n'); var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'VTE_Gamma_' + TODAY + '.csv'; document.body.appendChild(a); a.click(); a.remove(); }); if (!COMPLET && (st.nomRelire || 0) > 0) btn('🔎 Relire les noms manquants', function () { run(true); });
  }).catch(echec = function (e) {
    evoVeille(false); api.onRetry = null;
    if (e.message === 'LOGIN') { msg('⚠️ Tu n\'es pas connecté à Gamma. Connecte-toi puis touche à nouveau le bouton.', 100); btn('Fermer', close, true); return; }
    $btn.innerHTML = '';
    msg('⚠️ Problème : ' + errTxt(e) + (e.data ? '<br>Les données Gamma ont bien été lues mais pas toutes envoyées' + (e.reste ? ' (' + e.reste.length + ' paquet(s) restant(s))' : '') + '. Touche <b>🔁 Réessayer l\'envoi</b> (sans relire Gamma). Si ça bloque encore : télécharge le fichier et importe-le dans l\'appli (Plus → 🔄 Bouton Gamma → Importer un fichier).' : ''), 100);
    if (e.reprise) btn('🔁 Réessayer l\'envoi', function () { var f = e.reprise; $btn.innerHTML = ''; msg('4/4 – Nouvel envoi vers Évolud…', 84); f().then(fini).catch(echec); }, true);
    if (e.data) btn('⬇️ Télécharger le fichier', function () { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ meta: e.meta, data: JSON.parse(e.data) })], { type: 'application/json' })); a.download = 'evolud_gamma_' + TODAY + '.json'; document.body.appendChild(a); a.click(); a.remove(); }, true);
    btn('Fermer', close);
  });
}

/* ---------- déjà fait aujourd'hui ? ---------- */
msg('Vérification : la mise à jour du jour a-t-elle déjà été faite ?', 3);
api({ action: 'sync', since: MIDNIGHT, records: [] }).then(function (j) {
  var m = (j.records || []).filter(function (x) { return x.c === 'params' && x.id === 'gammaMaj' && x.data && x.data.v && x.data.v.date === TODAY; })[0];
  if (m) {
    var v = m.data.v;
    msg('✅ La mise à jour Gamma a <b>déjà été faite aujourd\'hui</b> à ' + v.heure + ' par <b>' + (v.par || '?') + '</b>.<br>Inutile de la refaire, sauf si Gamma a changé depuis.', 100);
    btn('Fermer', close, true); btn('⚡ Refaire (rapide)', function () { run(false); }); btn('🔎 Complète', function () { run(true); });
  } else run();
}).catch(function (e) {
  msg('⚠️ Serveur Évolud injoignable (' + (e.message || e) + '). On lit quand même Gamma : un fichier te sera proposé à la fin si l\'envoi échoue.', 3);
  setTimeout(run, 1500);
});
})();

;(function () { try { var u = (document.currentScript && document.currentScript.src) || ''; if (!u) return; var s = document.createElement('script'); s.charset = 'utf-8'; s.src = u.replace(/gamma\.js[^/]*$/, 'gphoto.js?v=' + Date.now()); document.body.appendChild(s); } catch (e) { } })(); /* photos de travaux Gamma - fait par Said OUFQIR */
;(function () { try { var u = (document.currentScript && document.currentScript.src) || ''; if (!u) return; var s = document.createElement('script'); s.charset = 'utf-8'; s.src = u.replace(/gamma\.js[^/]*$/, 'gdiag.js?v=' + Date.now()); document.body.appendChild(s); } catch (e) { } })(); /* v6.35 : diags amiante Gamma - fait par Said OUFQIR */
