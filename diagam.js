/* Évolud – 🧠 garde-mémoire (v1.0) · conçu et développé par Saïd OUFQIR
 * Sur iPhone, la mémoire locale d'un site (localStorage) est limitée à ~5 Mo : quand elle est pleine, plus rien ne s'enregistre
 * (« mémoire du téléphone saturée »), même s'il reste de la place sur le téléphone.
 * Ce garde : 1) demande à Safari de ne jamais effacer les données de l'appli ; 2) au démarrage et à chaque blocage,
 * retire les miniatures (aperçus) des photos gardées en mémoire — les vraies photos restent dans le Drive — puis réessaie l'enregistrement.
 * Rien d'autre n'est touché : cotes, VTE, tâches, photos en attente d'envoi sont conservées.
 */
(function () {
'use strict';
if (window.__evGarde) return; window.__evGarde = 1;
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
var LS; try { LS = window.localStorage; } catch (e) { return; } if (!LS || typeof Storage === 'undefined') return;
var orig = Storage.prototype.setItem;
var reThumb = /"thumb"\s*:\s*"data:image\/[^"]*"/g;
var estQuota = function (e) { return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014 || /quota|exceeded/i.test(String(e.message || ''))); };
var taille = function () { var t = 0; try { for (var i = 0; i < LS.length; i++) { var k = LS.key(i), v = LS.getItem(k) || ''; t += k.length + v.length; } } catch (e) { } return t * 2; };
function compacter(sauf) {
  var gain = 0, K = [];
  try { for (var i = 0; i < LS.length; i++) K.push(LS.key(i)); } catch (e) { }
  K.forEach(function (k) { if (k === sauf) return; var v; try { v = LS.getItem(k); } catch (e) { return; }
    if (!v || v.length < 1000 || v.indexOf('data:image') < 0) return;
    var n = v.replace(reThumb, '"thumb":""'); if (n.length >= v.length) return;
    try { orig.call(LS, k, n); gain += (v.length - n.length) * 2; } catch (e) { } });
  return gain;
}
var dire = function (m) { try { if (typeof toast === 'function') { toast(m, 4000); return; } } catch (e) { } console.log(m); };
Storage.prototype.setItem = function (k, v) {
  try { return orig.call(this, k, v); }
  catch (e) {
    if (this !== LS || !estQuota(e)) throw e;
    var g = compacter(k);
    try { var r = orig.call(this, k, v); dire('🧠 Mémoire libérée (' + Math.round(g / 1024) + ' Ko d\'aperçus photos) : enregistré ✔'); return r; }
    catch (e2) {
      var s = String(v), s2 = s.replace(reThumb, '"thumb":""');   // dernier recours : enregistrer sans l'aperçu
      if (s2.length < s.length) { var r2 = orig.call(this, k, s2); dire('🧠 Mémoire pleine : enregistré sans aperçu (la photo est dans le Drive)'); return r2; }
      throw e2;
    }
  }
};
/* au démarrage : si la mémoire dépasse ~3,5 Mo, on fait le ménage tout de suite */
try { if (taille() > 3.5 * 1024 * 1024) { var g0 = compacter(null); if (g0 > 0) console.log('garde-mémoire : ' + Math.round(g0 / 1024) + ' Ko libérés'); } } catch (e) { }
window.EvoludGarde = { taille: taille, compacter: compacter };
})();

/* Évolud – ☢️ analyse des rapports de repérage amiante (moteur, sans interface)
 * Conçu et développé par Saïd OUFQIR
 * Lit le PDF (pdf.js), retrouve chaque sondage (pièce, matériau, prélèvement / homogénéité / décision),
 * le résultat (présence ou non d'amiante), le scénario de travaux, et dit si un diag complémentaire est nécessaire.
 */
(function (root) {
'use strict';

/* ---------- 1. texte du PDF avec positions ---------- */
async function lirePdf(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p), vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
    const W = [];
    tc.items.forEach(it => {
      const s = it.str || ''; if (!s.trim()) return;
      const x0 = it.transform[4], y = vp.height - it.transform[5], cw = (it.width || 0) / Math.max(1, s.length);
      let i = 0; s.split(/(\s+)/).forEach(part => { if (part && !/^\s+$/.test(part)) W.push({ t: part, x: x0 + i * cw, y, p }); i += part.length; });
    });
    pages.push(W);
    pg.cleanup && pg.cleanup();
  }
  doc.destroy && doc.destroy();
  return pages;
}
function lignes(W) {   // regroupe les mots d'une page en lignes
  const s = W.slice().sort((a, b) => a.y - b.y || a.x - b.x), L = [];
  s.forEach(w => { const l = L[L.length - 1]; if (l && Math.abs(l.y - w.y) <= 2.2) l.w.push(w); else L.push({ y: w.y, w: [w] }); });
  L.forEach(l => { l.w.sort((a, b) => a.x - b.x); l.t = l.w.map(w => w.t).join(' '); });
  return L;
}

/* ---------- 2. familles de matériaux et pièces ---------- */
const nrm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function famille(titre, ligne) {
  const c = nrm(titre), l = nrm(ligne);
  if (/radiateur|tresse/.test(c)) return 'tresse';
  if (/pare.?vapeur/.test(c)) return 'pv';
  if (/plinthe/.test(c)) return 'plinthe';
  if (/colle de carrelage/.test(c)) return 'carrelage';
  if (/faience/.test(c)) return 'faience';
  if (/appuis? de fen/.test(c)) return 'appui';
  if (/glasal|allege|imposte/.test(c)) return /allege/.test(l) ? 'allege' : /imposte/.test(l) ? 'imposte' : /allege/.test(c) ? 'allege' : 'imposte';
  if (/linteau/.test(c)) return 'linteau';
  if (/seuil/.test(c)) return 'seuil';
  if (/joint de vitre/.test(c)) return 'mastic';
  if (/^porte/.test(c) || (/joint/.test(c) && /\bporte\b/.test(l) && !/fenetre/.test(l))) return 'portemaco';
  if (/joint d.?assemblage/.test(c)) return 'jointDO';
  if (/dormant|maconnerie/.test(c)) return 'jointMaco';
  if (/lambris/.test(c)) return 'lambris';
  if (/^plafond/.test(c)) return (/n.?\s?2\b|plafond 2\b/.test(c) || /plafond n.?\s?2/.test(l)) ? 'plafond2' : 'plafond';
  if (/^mur|joint de brique/.test(c)) return 'mur';
  if (/bois|parquet|revetement de sol/.test(c)) return 'bois';
  if (/conduit|gaine|ventilation|vmc/.test(c)) return 'vmc';
  if (/couverture|toiture|ardoise|tuile|sous.?toiture/.test(c)) return 'toiture';
  return 'autre';
}
function piece(r) {
  r = nrm(r).replace(/\b(rdc|1er ss|1er|2eme|ss)\b/g, '').replace(/\s+/g, ' ').trim();
  const M = [[/^chambre n.?\s?1|^chambre 1/, 'CH1'], [/^chambre n.?\s?2|^chambre 2/, 'CH2'], [/^chambre n.?\s?3|^chambre 3/, 'CH3'], [/^chambre/, 'CH1'],
    [/salle de bain|salle d.?eau|^sdb/, 'SDB'], [/esc.* r\s?\+\s?1|escalier.*etage/, 'ESC1'], [/esc.*(r\s?-\s?1|sous.?sol)|cave/, 'ESC0'], [/^esc/, 'ESC1'],
    [/degagement n.?\s?2/, 'DGT2'], [/^degagement|^couloir/, 'DGT'], [/^salon|^sejour|^salle a manger/, 'SEJ'], [/^cuisine/, 'CUI'], [/^wc|toilette/, 'WC'],
    [/^palier/, 'PAL'], [/^exterieur/, 'EXT'], [/^comble/, 'COMB'], [/^entree|^hall/, 'ENT'], [/^facade/, 'EXT'], [/^sous.?sol|^cave/, 'CAVE'], [/^garage/, 'GAR'], [/^cave/, 'CAVE']];
  for (const [re, k] of M) if (re.test(r)) return k;
  return r.toUpperCase().slice(0, 12) || '?';
}
const NOMP = { CH1: 'Chambre 1', CH2: 'Chambre 2', CH3: 'Chambre 3', SDB: 'SDB', ESC1: 'Escalier', ESC0: 'Escalier cave', DGT: 'Dégagement', DGT2: 'Dégagement 2', SEJ: 'Séjour', CUI: 'Cuisine', WC: 'WC', PAL: 'Palier', EXT: 'Extérieur', COMB: 'Combles', ENT: 'Entrée', GAR: 'Garage', CAVE: 'Cave' };
const NOMF = { tresse: 'Tresses de radiateur', pv: 'Pare-vapeur combles', plinthe: 'Colle de plinthes', carrelage: 'Colle de carrelage', faience: 'Colle de faïence', appui: 'Appui de fenêtre', allege: 'Allège Glasal', imposte: 'Imposte Glasal', linteau: 'Linteau', seuil: 'Seuil', mastic: 'Mastic de vitrage', portemaco: 'Joint de porte', jointDO: "Joint d'assemblage fenêtre", jointMaco: 'Joint dormant / maçonnerie', lambris: 'Lambris', plafond: 'Plafond', plafond2: 'Plafond (2ᵉ couche)', mur: 'Mur (enduit)', bois: 'Sol bois', vmc: 'Conduit ventilation', toiture: 'Couverture', solsouple: 'Sol souple', autre: 'Autre' };

/* ---------- 3. lecture du rapport ---------- */
function analyser(pages) {
  if (estETI(pages)) return analyserETI(pages);
  const LP = pages.map(lignes), all = [].concat(...LP.map((L, i) => L.map(l => Object.assign({ p: i }, l))));
  const txt = all.map(l => l.t).join('\n');
  const R = { ug: '', adr: '', ville: '', date: '', desc: '', scen: '', sondages: [], posZ: [], titres: {}, aucun: false };
  // en-tête
  const p1 = LP[0] ? LP[0].map(l => l.t) : [];
  for (let i = 0; i < p1.length; i++) { const m = p1[i].match(/\bUG\s*:?\s*(\d{6})\b\s*(.*)$/i); if (m) { R.ug = m[1]; R.adr = m[2].replace(/^[-–\s]+/, '').trim(); for (let k = i + 1; k < Math.min(p1.length, i + 4); k++) { const v = p1[k].match(/^\s*(\d{5})\s+(.+)$/); if (v) { R.ville = v[2].trim(); break; } if (!R.adr && p1[k].trim()) R.adr = p1[k].trim(); } break; } }
  if (!R.ug) { const m = txt.match(/\b(1[0-3]\d{4})\b/); if (m) R.ug = m[1]; }
  let m = txt.match(/Date du rep[ée]rage\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i); if (m) R.date = m[1];
  m = txt.match(/Description succincte[^\n]*?:?\s*([^\n]*)/i); if (m) R.desc = m[1].replace(/^[:\s]+/, '').trim();
  if (!R.desc) { const i = all.findIndex(l => /Description succincte/i.test(l.t)); if (i >= 0 && all[i + 1]) R.desc = all[i + 1].t.trim(); }
  m = (R.desc + ' ' + txt).match(/simulation\s*n?°?\s*(\d{1,2})/i); if (m) R.scen = m[1];
  // conclusion : ZPSO avec amiante
  const iC = all.findIndex(l => /a [ée]t[ée] rep[ée]r[ée] des mat[ée]riaux|contenant de l.amiante\s*:/i.test(l.t));
  R.aucun = /il n.a pas [ée]t[ée] rep[ée]r[ée] de mat[ée]riaux/i.test(txt);
  if (iC >= 0 && !R.aucun) for (let i = iC; i < Math.min(all.length, iC + 120); i++) { if (/CONDITIONS DE R[ÉE]ALISATION|Locaux.{0,20}non visit/i.test(all[i].t) && i > iC + 2) break; (all[i].t.match(/\bZ\d{3}\b/g) || []).forEach(z => { if (R.posZ.indexOf(z) < 0) R.posZ.push(z); }); }
  // blocs ZPSO et sondages, page par page
  const vus = {}; let modePos = false, curZ = null, curT = '', carry = null, started = false;
  LP.forEach((L, p) => {
    const W = pages[p], ev = [];
    L.forEach(l => { const t = l.t.match(/\b(Z\d{3})\s*-\s*(.+?)\s*-\s*\(?\s*Zone continue/i); if (t) ev.push({ y: l.y, k: 'Z', z: t[1], t: t[2] });
      else if (/similitudes d.ouvrage avec pr[ée]sence/i.test(l.t)) ev.push({ y: l.y, k: 'M', pos: true }); else if (/similitudes d.ouvrage sans pr[ée]sence/i.test(l.t)) ev.push({ y: l.y, k: 'M', pos: false }); });
    W.forEach(w => { if (/^S\d{3}$/.test(w.t)) ev.push({ y: w.y, k: 'S', w }); });
    ev.sort((a, b) => a.y - b.y || (a.k === 'Z' ? -1 : 1));
    // segments (un par ZPSO sur la page)
    const segs = []; let cur = started ? { z: curZ, t: curT, y0: 0, S: [] } : null;
    ev.forEach(e => {
      if (e.k === 'M') { modePos = e.pos; return; }
      if (e.k === 'Z') { if (modePos && R.posZ.indexOf(e.z) < 0) R.posZ.push(e.z); if (cur) { cur.y1 = e.y; segs.push(cur); } started = true; curZ = e.z; curT = e.t; R.titres[e.z] = e.t; cur = { z: e.z, t: e.t, y0: e.y, S: [], neuf: true }; carry = null; }
      else if (cur && !vus[e.w.t]) { vus[e.w.t] = 1; cur.S.push(e.w); }
    });
    if (cur) { cur.y1 = 1e9; segs.push(cur); }
    segs.forEach(sg => {
      if (!sg.S.length) return;
      const xs = Math.min(...sg.S.map(w => w.x));
      // étiquettes de pièce : « 13 Chambre n°1 » dans la colonne de gauche
      const labs = [];
      L.forEach(l => { if (l.y <= sg.y0 + 1 || l.y >= sg.y1) return; const f = l.w[0]; if (!f || !/^\d{1,2}$/.test(f.t) || f.x > xs - 40 || f.x > 120) return;
        const nm = l.w.slice(1).filter(w => w.x < f.x + 175 && !/^(RDC|1er|2ème|SS|X)$/i.test(w.t)).map(w => w.t).join(' ').trim(); if (/[a-zé]/i.test(nm)) labs.push({ y: l.y, n: nm }); });
      const S = sg.S.slice().sort((a, b) => a.y - b.y);
      const asg = assigner(S.map(w => w.y), labs.map(l => l.y), !!carry && !sg.neuf);
      S.forEach((w, i) => {
        const a = asg[i], room = a === -1 ? carry : (labs[a] ? labs[a].n : carry) || '?';
        const ln = W.filter(v => Math.abs(v.y - w.y) <= 9);
        const lineTxt = ln.filter(v => v.x < w.x).map(v => v.t).join(' ');
        const pre = W.filter(v => v.x > w.x && Math.abs(v.y - w.y) <= 9 && /P[TR][DA]\d+|^ZPSO$/.test(v.t)).sort((a, b) => Math.abs(a.y - w.y) - Math.abs(b.y - w.y));
        const tok = pre.map(v => v.t).join(' ');
        const meth = /ZPSO|P[TR][DA]\d+-\s*$/.test(tok) || (pre[0] && /-$/.test(pre[0].t)) ? 'H' : /P[TR][DA]\d+/.test(tok) ? 'P' : 'D';
        R.sondages.push({ s: w.t, z: sg.z, piece: room, k: piece(room), fam: famille(sg.t, lineTxt), m: meth });
      });
      if (labs.length) carry = labs[labs.length - 1].n; else if (S.length) carry = carry || null;
    });
  });
  R.sondages.forEach(s => { s.pos = R.posZ.indexOf(s.z) >= 0; });
  return R;
}
/* ---------- 3 bis. rapports ETI-DIAG (et logiciels du même type) : un tableau par ZPSO, localisations multiples ---------- */
function estETI(pages) { return pages.some(W => W.some(w => /^ZPSO-\d{3}/.test(w.t))); }
function analyserETI(pages) {
  const LP = pages.map(lignes), all = [].concat(...LP.map((L, i) => L.map(l => Object.assign({ p: i }, l))));
  const txt = all.map(l => l.t).join('\n');
  const R = { ug: '', adr: '', ville: '', date: '', desc: '', scen: '', sondages: [], posZ: [], titres: {}, aucun: false, fmt: 'ETI' };
  let m = txt.match(/Rue\s*:\s*\.*\s*([^\n]+)/i); if (m) R.adr = m[1].replace(/^\.+\s*/, '').trim();
  m = txt.match(/Code postal, ville\s*:\s*\.*\s*\d{5}\s+([^\n(]+)/i); if (m) R.ville = m[1].trim();
  m = txt.match(/Date du rep[ée]rage\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i); if (m) R.date = m[1];
  const iD = all.findIndex(l => /Descriptif des travaux/i.test(l.t));
  if (iD >= 0) { const d = []; for (let i = iD + 1; i < Math.min(all.length, iD + 12); i++) { const t = all[i].t.trim(); if (!t || /^\d+(\.\d+)*\s+[A-ZÉ]/.test(t) || /Rapport DDT|Rep[ée]rage Amiante/.test(t)) { if (d.length) break; else continue; } d.push(t); } R.desc = d.join(' ').replace(/\s+/g, ' ').trim(); }
  m = (R.desc + ' ' + txt).match(/simulation\s*n?°?\s*(\d{1,2})/i); if (m) R.scen = m[1];
  // zone du tableau 5.0 (liste complète)
  let on = false; const rows = [], blocs = []; let xId = null;
  LP.forEach((L, p) => {
    L.forEach(l => {
      if (/^\s*5\.0\b|Liste des mat[ée]riaux reconnus visuellement/i.test(l.t)) { on = true; return; }
      if (on && /^\s*5\.1\b|Liste des mat[ée]riaux ou produits contenant de l.amiante,/i.test(l.t)) { on = false; return; }
      if (!on || /Rapport DDT|ETI-DIAG|RCS\s*:|Rep[ée]rage Amiante - Travaux|Localisation\s+Identifiant/i.test(l.t)) return;
      const id = l.w.findIndex(w => /^Identifiant:?$/.test(w.t) || /^ZPSO-\d{3}/.test(w.t));
      const k = id >= 0 ? l.w.findIndex(w => /^ZPSO-\d{3}/.test(w.t)) : -1;
      if (k >= 0) { const w = l.w[k]; if (xId == null || w.x < xId + 60) xId = Math.min(xId == null ? 1e9 : xId, l.w[id].x);
        const rest = l.w.slice(k).map(x => x.t).join(' ');
        rows.push({ p, y: l.y, z: w.t.slice(0, 8), ids: rest, desc: '', com: l.t, gauche: l.w.slice(0, id).map(x => x.t).join(' ') }); }
      else {
        const r = rows[rows.length - 1];
        const dI = l.w.findIndex(w => /^Description:?$/.test(w.t));
        if (dI >= 0 && r) { r.desc = l.w.slice(dI + 1).map(x => x.t).join(' ').replace(/\s*(Absence|Pr[ée]sence|Mat[ée]riau ou produit|\(Apr[èe]s|\(Sur ).*$/i, '').trim(); if (r.p === p) r.yd = l.y; r.com += ' ' + l.t;
          const g = l.w.slice(0, dI).map(x => x.t).join(' '); if (g) blocs.push({ p, y: l.y, t: g }); }
        else { if (r) r.com += ' ' + l.t; const lim = xId != null ? xId - 4 : 200; const g = l.w.filter(w => w.x < lim).map(x => x.t).join(' '); if (g && /[a-z]/i.test(g)) blocs.push({ p, y: l.y, t: g }); }
      }
      const r = rows[rows.length - 1]; if (r && r.gauche) { blocs.push({ p: r.p, y: r.y, t: r.gauche }); r.gauche = ''; }
    });
  });
  // regroupe les lignes de localisation qui se suivent (« ...; Rez-de-chaussée » + « - Salon; ... »)
  const B = []; blocs.sort((a, b) => a.p - b.p || a.y - b.y).forEach(b => { const q = B[B.length - 1];
    if (q && q.p === b.p && b.y - q.y1 < 16 && (/^[-–]/.test(b.t) || /[;\-–]\s*$/.test(q.t) || /(Rez-de-chauss[ée]e|[ée]tage|Sous-?Sol|Sous)\s*$/i.test(q.t) || /^(chauss[ée]e|Sol|sol)\b/.test(b.t))) { q.t += ' ' + b.t; q.y1 = b.y; q.n++; }
    else B.push({ p: b.p, y0: b.y, y1: b.y, t: b.t, n: 1 }); });
  // chaque bloc va à la ligne ZPSO la plus proche ; les lignes sans bloc héritent du précédent
  rows.forEach(r => { r.ym = r.yd ? (r.y + r.yd) / 2 : r.y; r.loc = null; });
  B.forEach(b => { const c = (b.y0 + b.y1) / 2, near = f => { let best = null, d = 1e9; rows.forEach(r => { if (r.p !== b.p || !f(r)) return; const e = Math.abs(r.ym - c); if (e < d) { d = e; best = r; } }); return [best, d]; };
    let [best, d] = near(r => !r.loc); if (!best || d > 40) best = near(() => true)[0];
    const t = b.t.replace(/\s+/g, ' ').replace(/\s*-\s*$/, ''); if (best && !best.loc) best.loc = t; else if (best) best.loc += '; ' + t; });
  let cur = '';
  rows.forEach(r => { if (r.loc) cur = r.loc; const loc = r.loc || cur, c = nrm(r.com);
    const pos = /presence d.amiante/.test(c) && !/absence d.amiante/.test(c.replace(/presence d.amiante.*$/, ''));
    if (pos && R.posZ.indexOf(r.z) < 0) R.posZ.push(r.z); R.titres[r.z] = r.desc;
    const P = (r.ids.match(/\bP\d{3}\b/g) || []);
    const pieces = loc.split(/;\s*/).map(x => x.replace(/^.*?\s[-–]\s/, '').replace(/^[-–]\s*/, '').trim()).filter(Boolean);
    const nat = /par nature|justificatif/.test(c);
    (pieces.length ? pieces : ['?']).forEach((pc, i) => R.sondages.push({ s: r.z + (pieces.length > 1 ? '/' + (i + 1) : ''), z: r.z, piece: pc, k: piece(pc), fam: familleETI(r.desc, pc), m: nat || !P.length ? 'D' : (i === 0 ? 'P' : 'H'), pos }));
  });
  R.aucun = !R.posZ.length;
  return R;
}
function familleETI(desc, pc) {
  const d = nrm(desc), p = nrm(pc);
  if (/entre fen.*structure|fenetres? et (la )?structure|dormant/.test(d)) return 'jointMaco';
  if (/entre porte.*structure|porte/.test(d)) return 'portemaco';
  if (/joint d.?assemblage/.test(d)) return 'jointDO';
  if (/joint de vitrage|mastic/.test(d)) return 'mastic';
  if (/appuis? de fen/.test(d)) return 'appui';
  if (/allege|glasal/.test(d)) return 'allege';
  if (/linteau/.test(d)) return 'linteau';
  if (/seuil/.test(d)) return 'seuil';
  if (/colle de carrelage/.test(d)) return 'carrelage';
  if (/colle de plinthe/.test(d)) return 'plinthe';
  if (/faience/.test(d)) return 'faience';
  if (/tresse|radiateur/.test(d)) return 'tresse';
  if (/pare.?vapeur|comble/.test(d)) return 'pv';
  if (/conduit|gaine|ventilation/.test(d)) return 'vmc';
  if (/tuile|ardoise|couverture|toiture|plaque.*fibre/.test(d)) return 'toiture';
  if (/calicot|plafond|faux.?plafond/.test(d)) return 'plafond';
  if (/enduit|peinture|plaques? de platre/.test(d)) return /facade|exterieur/.test(p) ? 'mur' : 'mur';
  if (/revetement souple|dalle.*sol|sol souple|sous-couche/.test(d)) return 'solsouple';
  return 'autre';
}
/* étiquettes de pièce fusionnées sur plusieurs lignes : l'étiquette est au milieu de son groupe de sondages */
function assigner(sy, ly, carry) {
  const n = sy.length, k = ly.length, INF = 1e12;
  if (!k) return sy.map(() => -1);
  // f[i][j] : coût minimal pour les i premiers sondages avec les j premières étiquettes ; option : groupe de tête hérité (page précédente)
  const f = Array.from({ length: n + 1 }, () => new Array(k + 1).fill(INF)), b = Array.from({ length: n + 1 }, () => new Array(k + 1).fill(null));
  f[0][0] = 0;
  if (carry) for (let i = 1; i <= n; i++) { const c = 25 + Math.max(0, sy[i - 1] - ly[0]); if (c < f[i][0]) { f[i][0] = c; b[i][0] = [0, 0, 'c']; } }
  for (let j = 1; j <= k; j++) for (let i = 0; i <= n; i++) {
    if (f[i][j - 1] + 400 < f[i][j]) { f[i][j] = f[i][j - 1] + 400; b[i][j] = [i, j - 1, 's']; }   // étiquette sans sondage
    for (let s = 0; s < i; s++) { if (f[s][j - 1] >= INF) continue; const mid = (sy[s] + sy[i - 1]) / 2, c = f[s][j - 1] + Math.abs(ly[j - 1] - mid) + (ly[j - 1] < sy[s] - 14 || ly[j - 1] > sy[i - 1] + 14 ? 60 : 0);
      if (c < f[i][j]) { f[i][j] = c; b[i][j] = [s, j - 1, 'g']; } }
  }
  const out = new Array(n).fill(-1); let i = n, j = k;
  while (i > 0 && b[i][j]) { const [s, jj, t] = b[i][j]; if (t === 'g') for (let q = s; q < i; q++) out[q] = j - 1; i = s; j = jj; if (t === 'c') break; }
  return out;
}

/* ---------- 4. colonnes du tableau « Synt. Logements allégés » ---------- */
const MAP = {
  carrelage: { ENT: 'AA', CUI: 'U', SDB: 'V', SEJ: 'W', CH1: 'X', DGT: 'Y', DGT2: 'Z', WC: 'AC', ESC1: 'AB' },
  plinthe: { ENT: 'BJ', SEJ: 'AY', DGT: 'AZ', DGT2: 'BA', WC: 'BB', CH1: 'BC', CH2: 'BD', CH3: 'BE', CUI: 'BF', ESC1: 'BH', SDB: 'BK' },
  mur: { DGT: 'AE', DGT2: 'AF', SEJ: 'AG', CH1: 'AH', CH2: 'AI', CH3: 'AJ', CUI: 'AL', SDB: 'AM', WC: 'AN', EXT: 'AO', ESC0: 'AP', ESC1: 'AQ', PAL: 'AS', COMB: 'AT' },
  faience: { CUI: 'AU', SDB: 'AV', DGT: 'AW', WC: 'AX' },
  plafond: { ENT: 'BL', DGT: 'BM', DGT2: 'BN', SEJ: 'BQ', CH1: 'BR', CH2: 'BS', CH3: 'BT', CUI: 'BV', SDB: 'BW', WC: 'BX', ESC1: 'BY', PAL: 'CA', COMB: 'CB' },
  plafond2: { CUI: 'CC', SDB: 'CD', WC: 'CE', DGT: 'CF', DGT2: 'CF', ESC1: 'CG', PAL: 'CH', CH1: 'CI', CH2: 'CJ', CH3: 'CK' },
  mastic: { DGT: 'CW', SEJ: 'CZ', CH1: 'DC', CH2: 'DD', CH3: 'DE', CUI: 'DM', SDB: 'DP', WC: 'DQ', EXT: 'DR' },
  jointDO: { DGT: 'DW', SEJ: 'EA', CH1: 'EB', CH2: 'EC', CH3: 'ED', CUI: 'EG', SDB: 'EH', WC: 'EI' },
  portemaco: { SEJ: 'EO', CUI: 'EW', DGT: 'EM' },
  appui: { CUI: 'FQ', CH1: 'FS', CH2: 'FT', SDB: 'FV', WC: 'FW', SEJ: 'FZ' },
  allege: { CUI: 'GF', WC: 'GG', SDB: 'GH' },
  seuil: { CUI: 'GT', SEJ: 'GX' },
  linteau: { CUI: 'GK', WC: 'GR', SDB: 'GS' }
};
const RANG = { Pp: 6, Hp: 5, Dp: 4, Pn: 3, Hn: 2, Dn: 1 };
function colonnes(R) {
  const out = {}, hors = [];
  R.sondages.forEach(s => {
    const code = s.m + (s.pos ? 'p' : 'n');
    const col = s.fam === 'tresse' ? 'HL' : s.fam === 'pv' ? 'HO' : (MAP[s.fam] || {})[s.k];
    if (!col) { hors.push(Object.assign({ code }, s)); return; }
    if (!out[col] || RANG[code] > RANG[out[col]]) out[col] = code;
  });
  return { out, hors };
}

/* ---------- 5. travaux du scénario → diag complémentaire ---------- */
function travauxTexte(txt, sc) {
  const d = nrm(txt); sc = +sc || 0;
  const T = { combles: /comble/.test(d), rampants: /rampant/.test(d), vmc: /\bvmc\b|ventilation/.test(d), portes: /porte/.test(d), baies: /baie|fenetre|menuiserie/.test(d), murFroid: /mur.{0,3}froid/.test(d) };
  if (sc === 13 || sc === 14) T.murFroid = true;
  return T;
}
function travaux(R) { return travauxTexte(R.desc, R.scen); }
/* travaux d'après les tâches / prestations du logement dans Évolud */
function travauxTaches(noms) {
  const T = { combles: false, rampants: false, vmc: false, portes: false, baies: false, murFroid: false }, n = noms.map(nrm).join(' | ');
  if (/souffl|trappe.*(bp|bs)|creation trappe|comble|plafond droit/.test(n)) T.combles = true;
  if (/rampant/.test(n)) T.rampants = true;
  if (/vmc|vmr|ventil/.test(n)) T.vmc = true;
  if (/\bpe\b|porte d.?entree|porte bs|porte/.test(n)) T.portes = true;
  if (/mext|menuiserie|fenetre|chassis|baie/.test(n)) T.baies = true;
  if (/mur.{0,3}froid/.test(n)) T.murFroid = true;
  return T;
}
function complement(R, Tx) {
  const T = Tx || travaux(R), S = R.sondages, has = (f, k) => S.some(s => s.fam === f && (!k || s.k === k));
  const items = [], impacts = [];
  const pieces = {}; S.forEach(s => { pieces[s.k] = 1; });
  if (T.baies) {
    const fen = ['SEJ', 'CUI', 'SDB', 'CH1', 'CH2', 'CH3'].filter(k => pieces[k]);
    const parFacade = S.some(s => s.k === 'EXT' && ['mastic', 'jointDO', 'jointMaco', 'appui', 'allege', 'imposte'].indexOf(s.fam) >= 0);   // rapports qui sondent les fenêtres côté façade
    const sansFen = parFacade ? [] : fen.filter(k => !S.some(s => s.k === k && ['mastic', 'jointDO', 'appui', 'allege', 'imposte', 'linteau'].indexOf(s.fam) >= 0));
    if (sansFen.length) items.push('Fenêtres non sondées : ' + sansFen.map(k => NOMP[k] || k).join(', ') + ' (mastic, joints, appui)');
    if (!has('jointMaco')) items.push('Joints dormant / maçonnerie des fenêtres');
    const fenAvec = fen.filter(k => sansFen.indexOf(k) < 0);
    const sansAppui = parFacade ? [] : fenAvec.filter(k => !S.some(s => s.k === k && (s.fam === 'appui' || s.fam === 'allege')) && ['CH1', 'CH2', 'CH3', 'SEJ'].indexOf(k) >= 0);
    if (sansAppui.length) items.push('Appui de fenêtre : ' + sansAppui.map(k => NOMP[k] || k).join(', '));
    if (!has('linteau')) items.push('Linteaux');
    if (!has('jointDO')) items.push("Joints d'assemblage des fenêtres");
  }
  if (T.portes) { const np = S.filter(s => s.fam === 'portemaco').length; if (np < 2) items.push(np ? 'Porte BS / porte d\'entrée (une seule porte sondée) + seuils' : 'Portes (entrée, BS) : joints et seuils'); else if (!has('seuil')) items.push('Seuils des portes'); }
  if (T.vmc && !has('vmc') && !has('toiture')) items.push('VMC : conduits existants et sortie en toiture');
  if (T.combles || T.rampants) { if (!has('pv')) items.push('Combles : pare-vapeur / isolant'); if (!has('plafond') && !has('plafond2')) items.push('Plafonds sous combles'); }
  // v6.19 (fait par Saïd) : les trappes 30×30 ne sont citées que pour les logements concernés (T.trap, voir v6.js)
  // v6.45 (fait par Saïd) : trappes 30×30 → on regarde les murs de la pièce indiquée dans la VTE ; endroit pas indiqué = pas de complément demandé, on demande de le préciser
  if (T.murFroid && !has('mur')) items.push('Murs : aucun mur sondé (mur froid)');
  if (T.trap) {
    const ouT = (T.trapOu || []).filter(Boolean);
    if (!ouT.length) impacts.push('📍 Trappes 30×30 : pièce pas indiquée dans la VTE → pas de diag complémentaire demandé tant qu\'elle n\'est pas précisée');
    else if (!S.some(s => s.fam === 'mur' && ouT.indexOf(s.k) >= 0)) items.push('Murs des trappes 30×30 (' + ouT.map(k => NOMP[k] || k).join(', ') + ') : pas sondés' + (S.some(s => s.fam === 'mur' && s.k === 'EXT') ? ' (seulement côté façade extérieure : vérifier)' : ''));
  }
  // impacts des matériaux amiantés sur les travaux
  const P = S.filter(s => s.pos), fams = {}; P.forEach(s => { (fams[s.fam] = fams[s.fam] || []).push(s.k); });
  Object.keys(fams).forEach(f => {
    const ou = [...new Set(fams[f])].map(k => NOMP[k] || k).join(', ');
    const tr = (['appui', 'allege', 'imposte', 'mastic', 'jointDO', 'linteau', 'jointMaco'].indexOf(f) >= 0 && T.baies) ? 'touché par le changement des baies : retrait SS3 ou intervention SS4 avec mode opératoire'
      : (f === 'tresse' && T.murFroid) ? 'dépose des radiateurs pour les murs froids = intervention SS4'
      : (['plafond', 'plafond2', 'pv'].indexOf(f) >= 0 && (T.combles || T.rampants || T.vmc)) ? 'touché par les travaux combles / VMC'
      : (f === 'portemaco' || f === 'seuil') && T.portes ? 'touché par le changement des portes' : 'à protéger, ne pas dégrader';
    impacts.push((NOMF[f] || f) + ' (' + ou + ') : ' + tr);
  });
  const besoin = items.filter(t => !/^Murs : aucun sondé \(nécessaire si/.test(t) && !/vérifier sur plan/.test(t)).length > 0;
  return { T, items, impacts, besoin: besoin ? 'OUI' : (items.length ? 'À VÉRIFIER' : 'NON') };
}

/* ---------- 6. résumé compact (stocké dans la fiche du logement) ---------- */
function resume(R) {
  const c = complement(R), col = colonnes(R);
  const amiante = R.sondages.filter(s => s.pos);
  const ou = {}; amiante.forEach(s => { const f = NOMF[s.fam] || s.fam; (ou[f] = ou[f] || []).push(NOMP[s.k] || s.k); });
  return { v: 1, ug: R.ug, adr: R.adr, ville: R.ville, date: R.date, desc: R.desc, scen: R.scen, n: R.sondages.length,
    am: amiante.length ? 'OUI' : 'NON', ou: Object.keys(ou).map(f => f + ' : ' + [...new Set(ou[f])].join(', ')),
    compl: c.besoin, items: c.items, impacts: c.impacts, cols: col.out, at: Date.now(),
    S: R.sondages.map(s => [s.z, s.k, s.fam, s.m, s.pos ? 1 : 0]) };
}

function reanalyser(r, Tx) {   // refait l'analyse depuis le résumé stocké (sans le PDF), avec les travaux actuels du logement
  const R = { desc: r.desc || '', scen: r.scen || '', sondages: (r.S || []).map(x => ({ z: x[0], k: x[1], fam: x[2], m: x[3], pos: !!x[4] })) };
  if (!R.sondages.length) return { items: r.items || [], impacts: r.impacts || [], besoin: r.compl, T: null };
  return complement(R, Tx);
}
const API = { reanalyser, travauxTexte, travauxTaches, lirePdf, analyser, colonnes, complement, resume, famille, piece, NOMP, NOMF, MAP };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.EvoludDiagCore = API;
})(typeof window !== 'undefined' ? window : globalThis);

/* Évolud – ☢️ module Diag amiante (interface) · conçu et développé par Saïd OUFQIR
 * v1.1 : le diag amiante est affiché dans CHAQUE VTE ouverte (en haut), sans exception ; s'il manque, alerte rouge ;
 *        s'il existe en ligne mais n'est pas analysé, il est analysé automatiquement ; analyse selon le scénario validé.
 * v1.0 : carte « Diag amiante » dans la fiche logement (ouvrir / télécharger le rapport, analyse, diag complémentaire),
 *        page #/diagam (import de plusieurs PDF, liste, filtres, export Excel au format « Synt. Logements allégés »).
 * Module ajouté par-dessus l'existant (comme scen.js) : aucune fonction d'origine n'est modifiée.
 * L'analyse (petit résumé) est rangée dans la fiche du logement (setLog → synchronisée pour toute l'équipe) ;
 * le PDF est gardé sur le téléphone qui l'a importé (et le lien en ligne du rapport, s'il existe, reste disponible).
 */
(function () {
'use strict';
if (window.__evDiagam) return; window.__evDiagam = 1;
var C = window.EvoludDiagCore; if (!C) return;
var BASE = (function () { try { return new URL('.', document.currentScript.src).href; } catch (e) { return location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, ''); } })();
var HDR = ["", "Numéro", "Rue", "Ville", "UG", "Diagnostic complémentaire", "Scénario prévu", "Séjour Séjour_Sol souple", "Chambres Chambres 1_Sol souple", "Chambres 2_Sol souple", "Chambres 3_Sol souple", "Chambres 4_Sol souple", "SDB SDB_Sol souple", "Wc Wc_Sol souple", "Escalier Escalier_Sol souple", "Palier R+1 Palier R+1_Sol souple", "1er - Comble BS 1er - Comble BS Laine minérale_Sol souple", "Sol Porte d'entrée Sol Porte d'entrée_Dalle de sol", "Plancher comble", "Sol Porte sur cour Sol Porte sur cour_Dalle de sol", "Cuisine Cuisine 1_Carrelage", "SDB SDB_Carrelage", "Séjour Séjour_Carrelage", "Chambres Chambres 1_Carrelage", "Dégagement Dégagement_Carrelage", "Dégagement 2 Dégagement 2_Carrelage", "Entrée Entrée_Carrelage", "Escalier Escalier_Carrelage", "WC WC_Carrelage", "Entrée Entrée_Autre", "Dégagement Dégagement_Peinture - Plâtre - Enduit", "Dégagement 2 Dégagement 2_Peinture - Plâtre - Enduit", "Séjour Séjour_Peinture - Plâtre - Enduit", "Chambres Chambres 1_Peinture - Plâtre - Enduit", "Chambres 2_Peinture - Plâtre - Enduit", "Chambres 3_Peinture - Plâtre - Enduit", "Chambres 4_Peinture - Plâtre - Enduit", "Cuisine Cuisine 1_Peinture - Plâtre - Enduit", "SDB SDB_Peinture - Plâtre - Enduit", "Wc Wc_Peinture - Plâtre - Enduit", "Extérieur maison Extérieur maison_Peinture - Plâtre - Enduit", "Escalier 0 Escalier 0_Peinture - Plâtre - Enduit", "Escalier 1 Escalier 1_Peinture - Plâtre - Enduit", "Escalier 2 Escalier 2_Peinture - Plâtre - Enduit", "Palier R+1 Palier R+1_Peinture - Plâtre - Enduit", "Combles Combles 1_Peinture - Plâtre - Enduit", "Cuisine Cuisine 1_Faïence des murs", "SDB SDB_Faïence des murs", "Dégagement Dégagement_Faïence des murs", "WC WC_Faïence des murs", "Séjour Séjour_Colle plinthe", "Dégagement Dégagement_Colle plinthe", "Dégagement 2 Dégagement 2_Colle plinthe", "WC WC_Colle plinthe", "Chambre Chambre 1_Colle plinthe", "Chambre 2_Colle plinthe", "Chambre 3_Colle plinthe", "Cuisine Cuisine 1_Colle plinthe", "Cuisine 2_Colle plinthe", "Escalier Escalier_Colle plinthe", "Accès cave Accès cave_Colle plinthe", "Entrée Entrée_Colle plinthe", "SDB SDB_Colle plinthe", "Entrée Entrée_Enduit et peinture", "Dégagement Dégagement_Enduit et peinture", "Dégagement 2 Dégagement 2_Enduit et peinture", "Salle à manger Salle à manger_Enduit et peinture", "Salon Salon_Enduit et peinture", "Séjour Séjour_Enduit et peinture", "Chambres Chambres 1_Enduit et peinture", "Chambres 2_Enduit et peinture", "Chambres 3_Enduit et peinture", "Chambres 4_Enduit et peinture", "Cuisine Cuisine 1_Enduit et peinture", "SDB SDB_Enduit et peinture", "Wc Wc_Enduit et peinture", "Escalier 1 Escalier 1_Enduit et peinture", "Escalier 2 Escalier 2_Enduit et peinture", "Palier R+1 Palier R+1_Enduit et peinture", "Combles Combles 1_Enduit et peinture", "Cuisine", "SDB", "WC", "DGT", "ESCR+1", "Palier R+1", "Chambres", "", "", "Cuisine", "SDB", "WC", "DGT", "ESCR+1", "Palier R+1", "Chambres", "", "", "Entrée Entrée Fenêtre_Mastic de vitrage", "Entrée Porte_Mastic de vitrage", "Dégagement Dégagement Fenêtre_Mastic de vitrage", "Dégagement Porte_Mastic de vitrage", "Salle à manger Salle à manger Fenêtre_Mastic de vitrage", "Séjour Séjour Fenêtre_Mastic de vitrage", "Séjour Porte_Mastic de vitrage", "Séjour Volet_Mastic de vitrage", "Chambres Chambres 1_Mastic de vitrage", "Chambres 2_Mastic de vitrage", "Chambres 3_Mastic de vitrage", "Chambres 4_Mastic de vitrage", "Chambres (Porte) Chambres (Porte) 1_Mastic de vitrage", "Chambres (Porte) 2_Mastic de vitrage", "Chambres (Porte) 3_Mastic de vitrage", "Chambres (Volet) Chambres (Volet) 1_Mastic de vitrage", "Chambres (Volet) 2_Mastic de vitrage", "Chambres (Volet) 3_Mastic de vitrage", "Cuisine Cuisine Fenêtre_Mastic de vitrage", "Cuisine Porte_Mastic de vitrage", "Cuisine Volet_Mastic de vitrage", "SDB SDB_Mastic de vitrage", "Wc Wc_Mastic de vitrage", "Extérieur Extérieur Fenêtre_Mastic de vitrage", "Extérieur Porte_Mastic de vitrage", "Entrée Entrée Fenêtre_Joint d'étanchéité Entre dormant et ouvrant", "Entrée Porte_Joint d'étanchéité Entre dormant et ouvrant", "Entrée 2 Entrée 2 Porte_Joint d'étanchéité Entre dormant et ouvrant", "Dégagement Dégagement Fenêtre_Joint d'étanchéité Entre dormant et ouvrant", "Dégagement Porte_Joint d'étanchéité Entre dormant et ouvrant", "Salle à manger Salle à manger_Joint d'étanchéité Entre dormant et ouvrant", "Séjour Séjour Porte_Joint d'étanchéité Entre dormant et ouvrant", "Séjour Fenêtre_Joint d'étanchéité Entre dormant et ouvrant", "Chambres Chambres 1_Joint d'étanchéité Entre dormant et ouvrant", "Chambres 2_Joint d'étanchéité Entre dormant et ouvrant", "Chambres 3_Joint d'étanchéité Entre dormant et ouvrant", "Chambres 4_Joint d'étanchéité Entre dormant et ouvrant", "Cuisine Cuisine Porte_Joint d'étanchéité Entre dormant et ouvrant", "Cuisine fenêtre_Joint d'étanchéité Entre dormant et ouvrant", "SDB SDB_Joint d'étanchéité Entre dormant et ouvrant", "Wc Wc_Joint d'étanchéité Entre dormant et ouvrant", "Entrée Entrée_Joint d'étanchéité Entre dormant et maçonnerie", "Entrée porte Entrée porte_Joint d'étanchéité Entre dormant et maçonnerie", "Dégagement Dégagement_Joint d'étanchéité Entre dormant et maçonnerie", "Dégagement porte_Joint d'étanchéité Entre dormant et maçonnerie", "Salle à manger Salle à manger_Joint d'étanchéité Entre dormant et maçonnerie", "Séjour Séjour Porte _Joint d'étanchéité Entre dormant et maçonnerie", "Séjour Fenêtre_Joint d'étanchéité Entre dormant et maçonnerie", "Chambres Chambres 1_Joint d'étanchéité Entre dormant et maçonnerie", "Chambres 2_Joint d'étanchéité Entre dormant et maçonnerie", "Chambres 3_Joint d'étanchéité Entre dormant et maçonnerie", "Chambres 4_Joint d'étanchéité Entre dormant et maçonnerie", "Chambres porte Chambres porte 1_Joint d'étanchéité Entre dormant et maçonnerie", "Chambres porte 2_Joint d'étanchéité Entre dormant et maçonnerie", "Cuisine Cuisine Porte_Joint d'étanchéité Entre dormant et maçonnerie", "Cuisine Fenêtre_Joint d'étanchéité Entre dormant et maçonnerie", "SDB SDB_Joint d'étanchéité Entre dormant et maçonnerie", "SDB porte_Joint d'étanchéité Entre dormant et maçonnerie", "Escalier porte Escalier porte_Joint d'étanchéité Entre dormant et maçonnerie", "Wc Wc_Joint d'étanchéité Entre dormant et maçonnerie", "WC porte_Joint d'étanchéité Entre dormant et maçonnerie", "Extérieur Extérieur_Joint d'étanchéité Entre dormant et maçonnerie", "Extérieur porte Extérieur porte_Joint d'étanchéité Entre dormant et maçonnerie", "Entrée Entrée_Joint entre dormant pose réno et ancien dormant", "Dégagement Dégagement_Joint entre dormant pose réno et ancien dormant", "Salle à manger Salle à manger_Joint entre dormant pose réno et ancien dormant", "Séjour Séjour_Joint entre dormant pose réno et ancien dormant", "Chambres Chambres 1_Joint entre dormant pose réno et ancien dormant", "Chambres 2_Joint entre dormant pose réno et ancien dormant", "Chambres 3_Joint entre dormant pose réno et ancien dormant", "Cuisine Cuisine_Joint entre dormant pose réno et ancien dormant", "SDB SDB_Joint entre dormant pose réno et ancien dormant", "Wc Wc_Joint entre dormant pose réno et ancien dormant", "Chambre Chambre_Porte fenête Glasal", "Cuisine Cuisine _Appui de fenêtre", "Cuisine 2 Cuisine _Appui de fenêtre N2", "Chambre Chambre 1_Appui de fenêtre", "Chambre 2_Appui de fenêtre", "", "SDB SDB_Appui de fenêtre", "WC WC_Appui de fenêtre", "Volume Ajouté Volume Ajouté_Appui de fenêtre", "Salle à manger Salle à manger_Appui de fenêtre", "Séjour Séjour_Appui de fenêtre", "_Sous évier (cuisine)", "_Sous baignoire (SDB)", "Mur éxtérieurs Mur éxtérieurs Cuisine_Façade", "Mur éxtérieurs Séjour_Façade", "Mur éxtérieurs Dégagement_Façade", "Cuisine Cuisine_Allège fenêtre", "WC WC_Allège fenêtre", "SDB SDB_Allège fenêtre", "Séjour Séjour_Joint O/D porte", "Dégagement Dégagement_Joint O/D porte", "Cuisine Cuisine_Linteau Extérieur", "Entrée", "Salle à manger Salle à manger_Linteau Extérieur", "Chambre", "", "DGT", "Séjour", "WC WC_Linteau Extérieur", "SDB SDB_Linteau Extérieur", "Cuisine Cuisine_Seuil Extérieur", "SDB", "WC", "DGT", "Séjour Séjour_Seuil Extérieur", "Séjour Séjour_Bloc porte", "Cuisine Cuisine_Bloc porte", "Séjour Séjour_Porte d'entrée", "Dégagement Dégagement_Porte d'entrée", "Entrée", "Cuisine Cuisine_Porte d'entrée", "1er SS - Cage d'escalier 1er SS - Cage d'escalier_Marches", "Marche béton Marche béton_Marches", "1er  - Cage d'escalier n°2 1er  - Cage d'escalier n°2_Marches", "Lavabo Lavabo_Joint d'étanchéité", "Evier Evier_Joint d'étanchéité", "Cuisine Cuisine_Joint en péripherie des équipements sanitaires", "SDB SDB_Joint en péripherie des équipements sanitaires", "toute zone", "degagement", "wc", "Cuisine Cuisine_Pare-vapeur", "", "", "", "", "", "", "", "", "", "", "", "", "", ""];

/* ---------- utilitaires ---------- */
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var Q = function (s, r) { return (r || document).querySelector(s); };
var T = function (m, ms) { try { if (typeof toast === 'function') return toast(m, ms); } catch (e) { } console.log(m); };
var hasApp = function () { try { return typeof routes !== 'undefined' && typeof log === 'function' && typeof setLog === 'function'; } catch (e) { return false; } };
var pill = function (t, fg, bg) { return '<span class="pill" style="background:' + bg + ';color:' + fg + ';white-space:nowrap">' + t + '</span>'; };

var PJ = null;
function polyfills() {   // iPhone (Safari) : ReadableStream n'est pas « itérable » → pdf.js plante (« undefined is not a function »)
  try { if (typeof ReadableStream !== 'undefined' && !ReadableStream.prototype[Symbol.asyncIterator]) ReadableStream.prototype[Symbol.asyncIterator] = async function* () { var r = this.getReader(); try { for (;;) { var x = await r.read(); if (x.done) return; yield x.value; } } finally { try { r.releaseLock(); } catch (e) { } } }; } catch (e) { }
  try { if (!Promise.withResolvers) Promise.withResolvers = function () { var a, b, p = new Promise(function (x, y) { a = x; b = y; }); return { promise: p, resolve: a, reject: b }; }; } catch (e) { }
}
function pdfjs() {   // lecteur PDF : à la racine du site (ou dossier pdfjs/) ; tourne dans la page (pas de « worker ») pour profiter des correctifs iPhone
  if (PJ) return Promise.resolve(PJ);
  polyfills();
  var go = function (d) { return import(BASE + d + 'pdf.worker.min.mjs').then(function () { return import(BASE + d + 'pdf.min.mjs'); }).then(function (m) { m.GlobalWorkerOptions.workerSrc = BASE + d + 'pdf.worker.min.mjs'; PJ = m; return m; }); };
  return go('').catch(function () { return go('pdfjs/'); });
}

/* ---------- PDF gardés sur le téléphone ---------- */
function idb() { return new Promise(function (ok, ko) { var r = indexedDB.open('evolud_diagam', 1); r.onupgradeneeded = function () { r.result.createObjectStore('pdf'); }; r.onsuccess = function () { ok(r.result); }; r.onerror = function () { ko(r.error); }; }); }
function putPdf(ug, blob, name) { return idb().then(function (db) { return new Promise(function (ok) { var tx = db.transaction('pdf', 'readwrite'); tx.objectStore('pdf').put({ blob: blob, name: name, at: Date.now() }, String(ug)); tx.oncomplete = tx.onerror = function () { db.close(); ok(); }; }); }).catch(function () { }); }
function getPdf(ug) { return idb().then(function (db) { return new Promise(function (ok) { var g = db.transaction('pdf').objectStore('pdf').get(String(ug)); g.onsuccess = function () { db.close(); ok(g.result || null); }; g.onerror = function () { db.close(); ok(null); }; }); }).catch(function () { return null; }); }
function delPdf(ug) { return idb().then(function (db) { return new Promise(function (ok) { var tx = db.transaction('pdf', 'readwrite'); tx.objectStore('pdf').delete(String(ug)); tx.oncomplete = tx.onerror = function () { db.close(); ok(); }; }); }).catch(function () { }); }
/* ménage : un PDF déjà rangé dans le Drive n'a pas besoin de rester sur le téléphone */
function menagePdf() { return keysPdf().then(function (K) { return Promise.all(K.map(function (ug) { var r = resOf(ug); return r && r.url ? delPdf(ug) : null; })); }); }
function keysPdf() { return idb().then(function (db) { return new Promise(function (ok) { var g = db.transaction('pdf').objectStore('pdf').getAllKeys(); g.onsuccess = function () { db.close(); ok(g.result || []); }; g.onerror = function () { db.close(); ok([]); }; }); }).catch(function () { return []; }); }

/* ---------- résultats d'analyse ---------- */
var KL = 'evolud_diagam_res_v1';
function local() { try { return JSON.parse(localStorage.getItem(KL) || '{}') || {}; } catch (e) { return {}; } }
function resOf(ug) { var r = null; try { if (hasApp()) r = (log(ug) || {}).dga || null; } catch (e) { } return r || local()[ug] || null; }
function saveRes(ug, r) {
  var L = local(); L[ug] = r; try { localStorage.setItem(KL, JSON.stringify(L)); } catch (e) { }
  try { if (hasApp() && typeof SEEDMAP !== 'undefined' && SEEDMAP[ug]) setLog(ug, { dga: r }); } catch (e) { console.warn('diagam setLog', e); }
}
function allUgs() { var s = {}; try { if (window.mergeExtra) mergeExtra(); } catch (e) { } Object.keys(local()).forEach(function (u) { try { if (hasApp() && typeof SEEDMAP !== 'undefined' && !SEEDMAP[u]) return; } catch (e) { } s[u] = 1; });   /* v6.44 : seulement les logements d'Évolud (pas ceux d'une autre appli lus dans Gamma) – fait par Saïd OUFQIR */ try { if (typeof SEED !== 'undefined') (SEED.logements || []).forEach(function (x) { var d = (log(x.ug) || {}).dga; if (d) s[x.ug] = 1; }); } catch (e) { } return Object.keys(s).sort(); }
function lienEnLigne(ug) { try { var d = ((window.EVOLUD_DIAGS || {}).diags || {})[ug]; return (d && d.docs && d.docs.amiante) || []; } catch (e) { return []; } }
function infoLog(ug) { try { if (typeof SEEDMAP !== 'undefined' && SEEDMAP[ug]) { var s = SEEDMAP[ug], l = log(ug) || {}; return { a: l.a || s.a || s.adresse || '', v: l.v || s.v || s.ville || '', sc: l.sc || s.sc || s.scen || '' }; } } catch (e) { } return {}; }

/* ---------- serveur Évolud : envoi du PDF dans le Drive (dossier du logement) ---------- */
function conf() {
  var o = { url: '', token: '', device: '', user: '' }, seen = 0;
  var scan = function (v, d) { if (d > 3 || v == null || seen > 4000) return; seen++;
    if (typeof v === 'string') { if (!o.url && /^https:\/\/script\.google(usercontent)?\.com\/.+\/exec/.test(v)) o.url = v; else if (!o.token && /^EVD-[A-Za-z0-9]{3,}-/.test(v) && !/^EVD-QR-/.test(v)) o.token = v; else if (!o.device && /^dev-[a-z0-9]{6,}$/i.test(v)) o.device = v;
      else if (d === 0 && /^[\[{]/.test(v) && v.length < 20000) { try { scan(JSON.parse(v), 1); } catch (e) { } } return; }
    if (typeof v === 'object') Object.keys(v).slice(0, 60).forEach(function (k) { scan(v[k], d + 1); }); };
  try { if (typeof cfg === 'function') scan(cfg(), 1); } catch (e) { }
  try { for (var i = 0; i < localStorage.length && !(o.url && o.token && o.device); i++) { var v = localStorage.getItem(localStorage.key(i)); if (v && v.length < 20000) scan(v, 0); } } catch (e) { }
  try { o.user = (typeof ME !== 'undefined' && ME && ME.nom) || ''; } catch (e) { }
  return o;
}
function b64(ab) { var u = new Uint8Array(ab), s = '', k = 0x8000; for (var i = 0; i < u.length; i += k) s += String.fromCharCode.apply(null, u.subarray(i, i + k)); return btoa(s); }
function versDrive(ug, ab, name, adr) {
  var c = conf(); if (!c.url || !c.token) return Promise.reject(new Error('serveur non trouvé'));
  var nom = 'DIAG_AMIANTE_' + ug + '_' + String(name || 'diag.pdf').replace(/[^\w.-]+/g, '_').replace(/(\.pdf)?$/i, '.pdf');
  return fetch(c.url, { method: 'POST', body: JSON.stringify({ token: c.token, device: c.device, user: c.user, action: 'photo', ug: String(ug), name: nom, mime: 'application/pdf', kind: 'DIAG', b64: b64(ab), meta: { adresse: adr || '', ts: Date.now(), comment: 'Diag amiante' } }) })
    .then(function (r) { return r.json(); }).then(function (j) { if (!j.ok || !j.url) throw new Error(j.error || 'envoi refusé'); return j.url; });
}

/* ---------- travaux actuels du logement (tâches / VTE / scénario Gamma) ---------- */
var KS = 'evolud_diagam_scen_v1';
function scMap() { var M = {}; try { M = JSON.parse(localStorage.getItem(KS) || '{}') || {}; } catch (e) { }
  allUgs().forEach(function (u) { var r = resOf(u); if (r && r.scen && r.desc && !M[r.scen]) M[r.scen] = r.desc; }); return M; }
function apprendre(r) { if (!r || !r.scen || !r.desc) return; try { var M = JSON.parse(localStorage.getItem(KS) || '{}') || {}; M[r.scen] = r.desc; localStorage.setItem(KS, JSON.stringify(M)); } catch (e) { } }
function scenActuel(ug) { var v = '';
  try { var l0 = log(ug) || {}, g0 = (window.GAMMA && window.GAMMA[ug]) || {}; v = l0.scValide || l0.scv || l0.scenValide || g0.scValide || g0.scv || ''; } catch (e) { }   // scénario validé en priorité
  try { var g = window.GAMMA && window.GAMMA[ug]; if (!v && g && g.sc) v = g.sc; } catch (e) { } try { if (!v) { var l = log(ug) || {}; v = l.sc || l.scen || ''; } } catch (e) { } try { if (!v && typeof SEEDMAP !== 'undefined' && SEEDMAP[ug]) v = SEEDMAP[ug].sc || SEEDMAP[ug].scen || ''; } catch (e) { } return String(v || ''); }
function nomsTaches(ug) { var N = [];
  try { if (typeof tachesOf === 'function') (tachesOf(ug) || []).forEach(function (t) { if (t && !t.deleted && t.prest) N.push(t.prest); }); } catch (e) { }
  try { if (typeof vteOf === 'function') { var v = vteOf(ug); if (v && v.prest) Object.keys(v.prest).forEach(function (k) { if (!/^(np|non|annul)/i.test(String(v.prest[k]))) N.push(k); }); } } catch (e) { }
  return N; }
function travauxActuels(ug, r) {
  var sc = scenActuel(ug), N = nomsTaches(ug), M = scMap(), T = null, src = '';
  if (N.length) { T = C.travauxTaches(N); src = 'tâches du logement'; }
  if (sc && M[sc]) { var T2 = C.travauxTexte(M[sc], sc); if (T) Object.keys(T2).forEach(function (k) { T[k] = T[k] || T2[k]; }); else T = T2; src = (src ? src + ' + ' : '') + 'scénario validé ' + sc; }
  else if (sc && (+sc === 13 || +sc === 14) && T) { T.murFroid = true; }
  if (!T) { T = C.travauxTexte((r && r.desc) || '', (r && r.scen) || ''); src = 'travaux écrits dans le diag'; }
  try { T.trap = typeof window.EV_TRAP30 === 'function' ? !!window.EV_TRAP30(ug) : false; } catch (e) { T.trap = false; }   // v6.19
  try { if (!T.trap && N.some(function (x) { return /30\s*[x*×]?\s*30/i.test(x); })) T.trap = true; T.trapOu = window.EvoludOu30 ? EvoludOu30.get(ug) : []; } catch (e) { }   // v6.45
  return { T: T, src: src, sc: sc };
}
function analyseActuelle(ug, r) { var w = travauxActuels(ug, r), a = C.reanalyser(r, w.T); return { items: a.items, impacts: a.impacts, compl: a.besoin, src: w.src, sc: w.sc, change: !!(w.sc && r.scen && String(w.sc) !== String(r.scen)), T: w.T }; }
var NOMT = { combles: 'combles', rampants: 'rampants', vmc: 'VMC', portes: 'portes', baies: 'fenêtres', murFroid: 'mur(s) froid(s)' };

/* ---------- analyse d'un fichier ---------- */
function analyseFichier(file, ugHint, onEtape) {
  return file.arrayBuffer().then(function (ab) {
    return pdfjs().then(function (pj) { return C.lirePdf(pj, new Uint8Array(ab.slice(0))); }).then(function (pages) {
      var R = C.analyser(pages);
      var fromName = (String(file.name).match(/(?:^|[^\d])(1\d{5})(?:[^\d]|$)/) || [])[1];
      if (ugHint && R.ug && R.ug !== String(ugHint) && !confirm('Ce rapport concerne l\'UG ' + R.ug + ', pas ' + ugHint + '. Le ranger quand même dans ' + ugHint + ' ?')) throw new Error('annulé');
      var ug = String(ugHint || R.ug || fromName || ''); if (!ug) { ug = prompt('UG non trouvée dans le rapport « ' + file.name + ' ». Numéro d\'UG ?') || ''; }
      if (!/^\d{5,7}$/.test(ug)) throw new Error('UG inconnue pour ' + file.name);
      R.ug = ug; if (!R.adr || !R.ville) { var il = infoLog(ug); R.adr = R.adr || il.a || ''; R.ville = R.ville || il.v || ''; } var res = C.resume(R); res.file = file.name;
      var old = resOf(ug); if (old && old.url) res.url = old.url;
      apprendre(res); saveRes(ug, res);
      return putPdf(ug, new Blob([ab], { type: 'application/pdf' }), file.name).then(function () {
        if (typeof onEtape === 'function') onEtape('☁️ Envoi du PDF dans le Drive…');
        return versDrive(ug, ab, file.name, res.adr).then(function (u) { res.url = u; saveRes(ug, res); res._drive = 'ok'; return delPdf(ug).then(function () { return res; }); })
          .catch(function (e) { res._drive = e.message || String(e); return res; });
      });
    });
  });
}

/* ---------- carte dans la fiche logement ---------- */
function carte(ug) {
  var r0 = resOf(ug), on = lienEnLigne(ug), A = r0 ? analyseActuelle(ug, r0) : null, r = r0 ? Object.assign({}, r0, { items: A.items, impacts: A.impacts, compl: A.compl }) : null;
  if (r0 && r0.url && on.indexOf(r0.url) < 0) on = [r0.url].concat(on);
  var tete = !r ? pill('non analysé', '#555', '#eceff3') : (r.am === 'OUI' ? pill('☣️ Amiante présent', '#C00000', '#fbe0e0') : pill('✔ Pas d\'amiante', '#1b5e20', '#dff3e0')) + ' ' +
    (r.compl === 'OUI' ? pill('Diag complémentaire : OUI', '#a34a00', '#fde9d7') : r.compl === 'NON' ? pill('Diag complet', '#1b5e20', '#dff3e0') : pill('Complément à vérifier', '#7a5b00', '#fff3c4'));
  if (!r) tete = on.length ? pill('⏳ analyse automatique…', '#7a5b00', '#fff3c4') : pill('⛔ DIAG MANQUANT', '#fff', '#C00000');
  var h = '<div class="card" id="dgaC" style="border-left:5px solid ' + (!r ? (on.length ? '#e8792b' : '#C00000') : r.am === 'OUI' ? 'var(--red,#C00000)' : r.compl === 'OUI' ? 'var(--orange,#e8792b)' : 'var(--green,#2e7d32)') + '">' +
    '<div class="row" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><h3 class="grow" style="margin:0;flex:1">☢️ Diag amiante</h3>' + tete + '</div>';
  if (r) {
    h += '<div class="small mut" style="margin:6px 0">Repérage du ' + E(r.date || '?') + (r.scen ? ' · scénario ' + E(r.scen) : '') + ' · ' + r.n + ' sondages' + (r.file ? ' · ' + E(r.file) : '') + '</div>';
    if (r.desc) h += '<div class="small"><b>Travaux écrits dans le diag :</b> ' + E(r.desc) + '</div>';
    h += '<div class="small" style="margin-top:4px"><b>Analyse faite selon :</b> ' + E(A.src) + ' → ' + Object.keys(NOMT).filter(function (k) { return A.T && A.T[k]; }).map(function (k) { return NOMT[k]; }).join(', ') + '</div>';
    if (!A.sc) h += '<div class="small" style="margin-top:6px;padding:6px 8px;border-radius:8px;background:#fde9d7;color:#a34a00"><b>⚠️ Scénario validé introuvable</b> pour ce logement : l\'analyse se base sur ' + E(A.src) + '. Renseigne le scénario pour une analyse fiable.</div>';
    if (A.change) h += '<div class="small" style="margin-top:6px;padding:6px 8px;border-radius:8px;background:#fff3c4;color:#7a5b00"><b>⚠️ Scénario changé :</b> le diag a été fait pour le scénario ' + E(r0.scen) + ', le logement est maintenant en scénario ' + E(A.sc) + '. L\'analyse ci-dessous est refaite pour le scénario ' + E(A.sc) + '.</div>';
    if (r.ou && r.ou.length) h += '<div class="small" style="margin-top:6px;color:#C00000"><b>Amiante :</b><br>' + r.ou.map(E).join('<br>') + '</div>';
    if (r.impacts && r.impacts.length) h += '<div class="small" style="margin-top:6px"><b>Impact sur les travaux :</b><ul style="margin:4px 0 0 18px;padding:0">' + r.impacts.map(function (t) { return '<li>' + E(t) + '</li>'; }).join('') + '</ul></div>';
    if (r.items && r.items.length) h += '<div class="small" style="margin-top:6px"><b>Diag complémentaire (' + E(r.compl) + ') – à faire sonder :</b><ul style="margin:4px 0 0 18px;padding:0">' + r.items.map(function (t) { return '<li>' + E(t) + '</li>'; }).join('') + '</ul></div>';
  } else if (on.length) h += '<div class="small" style="margin:6px 0">Le diag existe en ligne : analyse automatique en cours selon le scénario validé…</div>';
  else h += '<div class="small" style="margin:6px 0;padding:8px;border-radius:8px;background:#fbe0e0;color:#C00000"><b>⛔ Aucun diag amiante pour ce logement.</b> Pas de VTE ni de travaux sans diag : récupère le rapport et importe-le ci-dessous.</div>';
  h += '<div class="row" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' +
    '<button class="btn sm" data-dga="open" style="display:none">📄 Ouvrir le diag (téléphone)</button><button class="btn sm sec" data-dga="dl" style="display:none">⬇️ Télécharger</button>' +
    on.map(function (u, i) { return '<a class="btn sm sec" href="' + E(u) + '" target="_blank" rel="noopener">' + (r0 && u === r0.url ? '📄 Diag (Drive)' : '🌐 Rapport en ligne' + (on.length > 1 ? ' ' + i : '')) + '</a>'; }).join('') +
    '<label class="btn sm sec" style="cursor:pointer;margin:0">📥 ' + (r ? 'Remplacer le PDF' : 'Importer le PDF du diag') + '<input type="file" accept="application/pdf,.pdf" data-dga="imp" style="display:none"></label>' +
    '<a class="btn sm sec" href="#/diagam">📊 Tous les diags</a></div><div class="small mut" data-dga="msg" style="margin-top:6px"></div></div>';
  return h;
}
function lierCarte(ug) {
  var c = Q('#dgaC'); if (!c) return;
  var msg = Q('[data-dga="msg"]', c);
  getPdf(ug).then(function (p) { if (!p) return; var u = URL.createObjectURL(p.blob);
    var o = Q('[data-dga="open"]', c), d = Q('[data-dga="dl"]', c); o.style.display = d.style.display = '';
    o.onclick = function () { window.open(u, '_blank'); };
    d.onclick = function () { var a = document.createElement('a'); a.href = u; a.download = p.name || ('Diag_amiante_' + ug + '.pdf'); document.body.appendChild(a); a.click(); a.remove(); }; });
  var inp = Q('[data-dga="imp"]', c);
  inp.onchange = function () { var f = inp.files && inp.files[0]; if (!f) return; msg.textContent = '⏳ Lecture du rapport…';
    analyseFichier(f, ug, function (m) { msg.textContent = m; }).then(function (r) { T('☢️ Diag analysé : amiante ' + r.am + (r._drive === 'ok' ? ' · rangé dans le Drive' : ' · Drive : ' + r._drive)); var n = document.createElement('div'); n.innerHTML = carte(ug); n.firstElementChild.dataset.top = c.dataset.top || '0'; c.replaceWith(n.firstElementChild); lierCarte(ug); })
      .catch(function (e) { msg.textContent = e.message === 'annulé' ? '' : '⚠️ ' + (e.message || e); }); };
}
/* diag pas encore analysé mais disponible en ligne : on le récupère et on l'analyse tout seul (une fois par UG et par session) */
var AUTO = {};
function autoAnalyse(ug) {
  if (AUTO[ug] || resOf(ug)) return; var on = lienEnLigne(ug); if (!on.length) return; AUTO[ug] = 1;
  fetch(on[0]).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
    .then(function (b) { var f = new File([b], 'Diag_amiante_' + ug + '.pdf', { type: 'application/pdf' }); return analyseFichier(f, ug); })
    .then(function () { var c = Q('#dgaC'); if (c) { var top = c.dataset.top === '1'; c.remove(); poserCarte(ug, top); } })
    .catch(function (e) { var m = Q('#dgaC [data-dga="msg"]'); if (m) m.textContent = '⚠️ Analyse automatique impossible (' + (e.message || e) + ') : ouvre le rapport en ligne et importe-le.'; });
}
function poserCarte(ug, enHaut) {
  if (!ug || Q('#dgaC')) return; var app = Q('#app'); if (!app) return;
  var h = carte(ug);
  if (enHaut) app.insertAdjacentHTML('afterbegin', h);   // VTE : le diag est la première chose qu'on voit
  else { var ref = Q('#tmc') || Q('#m6c') || Q('#qrc') || Q('#planbox'); if (ref) ref.insertAdjacentHTML('beforebegin', h); else app.insertAdjacentHTML('beforeend', h); }
  var c = Q('#dgaC'); if (c) c.dataset.top = enHaut ? '1' : '0';
  lierCarte(ug); autoAnalyse(ug);
}
/* ---------- VTE : le diag dans chaque VTE ouverte, sans exception ---------- */
var reVTE = /vte|visite/i;
function ugDuHash() { var m = String(location.hash).match(/(?:^|[^\d])(\d{5,7})(?:[^\d]|$)/); return m ? m[1] : ''; }
function surVTE() { try { if (!reVTE.test(location.hash)) return; var ug = ugDuHash(); if (ug) poserCarte(ug, true); } catch (e) { } }
function brancherVTE() {
  try { Object.keys(routes).forEach(function (k) { var f = routes[k]; if (!reVTE.test(k) || typeof f !== 'function' || f.__dga) return;
    var w = function () { var o = f.apply(this, arguments); setTimeout(surVTE, 0); return o; }; w.__dga = 1; routes[k] = w; }); } catch (e) { }
}
function surveiller() {
  window.addEventListener('hashchange', function () { brancherVTE(); setTimeout(surVTE, 150); });
  var t = null; try { new MutationObserver(function () { if (t) return; t = setTimeout(function () { t = null; brancherVTE(); surVTE(); }, 250); }).observe(document.body, { childList: true, subtree: true }); } catch (e) { }
  surVTE();
}

/* ---------- page #/diagam ---------- */
var F = { q: '', f: '' };
function page() {
  var app = Q('#app'); if (!app) return;
  var U = allUgs(), R = U.map(function (u) { var r0 = resOf(u); if (!r0) return null; var A = analyseActuelle(u, r0); return { ug: u, r: Object.assign({}, r0, { items: A.items, impacts: A.impacts, compl: A.compl }), A: A }; }).filter(Boolean);
  /* v6.45 (fait par Saïd OUFQIR) : le besoin de diag complémentaire vient aussi de la VTE (tâche par tâche), et un logement dont la VTE est faite sans diag apparaît aussi */
  try { if (window.__evApresVte) R = window.__evApresVte(R); } catch (e) { console.warn('diags après VTE', e); }
  var nA = R.filter(function (x) { return x.r.am === 'OUI'; }).length, nC = R.filter(function (x) { return x.r.compl === 'OUI'; }).length;
  app.innerHTML = '<div class="card"><h2 style="margin:0 0 6px">☢️ Diags amiante</h2><div class="small mut">' + R.length + ' rapport(s) analysé(s) · <b style="color:#C00000">' + nA + ' avec amiante</b> · <b style="color:#a34a00">' + nC + ' diag(s) complémentaire(s) à demander</b></div>' +
    '<div class="row" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px"><label class="btn" style="cursor:pointer;margin:0">📥 Importer des PDF de diags<input id="dgaF" type="file" accept="application/pdf,.pdf" multiple style="display:none"></label>' +
    '<button class="btn sec" id="dgaX">📊 Excel (Synt. Logements allégés + compléments)</button></div><div id="dgaP" class="small" style="margin-top:8px"></div>' +
    '<div class="small mut" style="margin-top:6px">L\'UG est lue dans le rapport (sinon dans le nom du fichier). Le PDF est rangé dans le Drive (dossier du logement) : toute l\'équipe peut l\'ouvrir. L\'analyse suit le scénario actuel du logement et se refait seule s\'il change.</div></div>' +
    '<div class="card"><input id="dgaQ" placeholder="🔎 UG, adresse, matériau…" value="' + E(F.q) + '" style="width:100%"><div class="seg" style="margin-top:8px">' + [['', 'Tous'], ['am', '☣️ Amiante'], ['co', '📝 Complément'], ['ok', '✔ OK']].map(function (x) { return '<button type="button" data-ff="' + x[0] + '" class="' + (F.f === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div></div><div id="dgaL"></div>';
  liste(R);
  Q('#dgaQ').oninput = function () { F.q = this.value; liste(R); };
  [].slice.call(app.querySelectorAll('[data-ff]')).forEach(function (b) { b.onclick = function () { F.f = b.dataset.ff; page(); }; });
  Q('#dgaX').onclick = function () { excel(R); };
  Q('#dgaF').onchange = function () {
    var fs = [].slice.call(this.files || []), P = Q('#dgaP'), ok = 0, ko = [];
    fs.reduce(function (p, f, i) { return p.then(function () { P.innerHTML = '⏳ ' + (i + 1) + ' / ' + fs.length + ' : ' + E(f.name); return analyseFichier(f, null, function (m) { P.innerHTML = '⏳ ' + (i + 1) + ' / ' + fs.length + ' : ' + E(f.name) + ' – ' + E(m); }).then(function (r) { ok++; if (r._drive !== 'ok') ko.push(f.name + ' (analysé, mais pas rangé dans le Drive : ' + r._drive + ')'); }).catch(function (e) { ko.push(f.name + ' (' + (e.message || e) + ')'); }); }); }, Promise.resolve())
      .then(function () { T('☢️ ' + ok + ' diag(s) analysé(s)'); page(); if (ko.length) Q('#dgaP').innerHTML = '⚠️ À vérifier : ' + ko.map(E).join(', '); });
  };
}
function liste(R) {
  var q = String(F.q || '').toLowerCase();
  var L = R.filter(function (x) { var r = x.r; if (F.f === 'am' && r.am !== 'OUI') return false; if (F.f === 'co' && r.compl !== 'OUI') return false; if (F.f === 'ok' && (r.am === 'OUI' || r.compl === 'OUI')) return false;
    if (!q) return true;   /* v6.45 : recherche sans accents ni espaces, mot par mot (« 17 beau séjour » trouve « 17 Rue Beauséjour ») – fait par Saïd OUFQIR */
    var nz = function (t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ''); };
    var la = ''; try { var l0 = log(x.ug) || {}; la = (l0.a || '') + ' ' + (l0.v || ''); } catch (e) { }
    var hay = nz(x.ug + ' ' + r.adr + ' ' + r.ville + ' ' + la + ' ' + (r.ou || []).join(' ') + ' ' + (r.items || []).join(' '));
    return q.split(/\s+/).map(nz).filter(Boolean).every(function (w) { return hay.indexOf(w) >= 0; }); });
  Q('#dgaL').innerHTML = L.map(function (x) { var r = x.r;
    return '<div class="card" style="border-left:5px solid ' + (r.am === 'OUI' ? '#C00000' : r.compl === 'OUI' ? '#e8792b' : '#2e7d32') + '"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><b style="flex:1">' + E(x.ug) + ' – ' + E(r.adr) + (r.ville ? ', ' + E(r.ville) : '') + '</b>' +
      (r.am === 'OUI' ? pill('☣️ Amiante', '#C00000', '#fbe0e0') : pill('✔ Sans amiante', '#1b5e20', '#dff3e0')) + (r.compl === 'OUI' ? pill('Complément', '#a34a00', '#fde9d7') : '') + '</div>' +
      '<div class="small mut">' + E(r.date) + (r.scen ? ' · scén. diag ' + E(r.scen) : '') + (x.A && x.A.sc ? ' · scén. actuel ' + E(x.A.sc) : '') + ' · analyse selon ' + E(x.A ? x.A.src : '') + '</div>' + (x.A && x.A.change ? '<div class="small" style="color:#7a5b00">⚠️ Scénario changé depuis le diag : analyse refaite</div>' : '') +
      (r.ou && r.ou.length ? '<div class="small" style="color:#C00000;margin-top:4px">' + r.ou.map(E).join(' · ') + '</div>' : '') +
      (r.items && r.items.length ? '<div class="small" style="margin-top:4px"><b>À sonder :</b> ' + r.items.map(E).join(' ; ') + '</div>' : '') +
      '<div style="margin-top:6px"><a class="btn sm sec" href="#/logement/' + E(x.ug) + '">🏠 Logement</a> <button class="btn sm sec" data-op="' + E(x.ug) + '">📄 Diag</button></div></div>'; }).join('') || '<div class="card small mut">Aucun diag pour ce filtre.</div>';
  [].slice.call(document.querySelectorAll('[data-op]')).forEach(function (b) { b.onclick = function () { getPdf(b.dataset.op).then(function (p) { if (p) window.open(URL.createObjectURL(p.blob), '_blank'); else { var rr = resOf(b.dataset.op), on = (rr && rr.url ? [rr.url] : []).concat(lienEnLigne(b.dataset.op)); if (on.length) window.open(on[0], '_blank'); else T('PDF non présent sur ce téléphone'); } }); }; });
}

/* ---------- export Excel (sans bibliothèque) ---------- */
function colIdx(L) { var n = 0; for (var i = 0; i < L.length; i++) n = n * 26 + L.charCodeAt(i) - 64; return n; }
function colLet(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
var crcT = (function () { var t = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc(u) { var c = 0xFFFFFFFF; for (var i = 0; i < u.length; i++) c = crcT[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zip(files) {
  var enc = new TextEncoder(), parts = [], cd = [], off = 0;
  var le = function (v, n) { var a = []; for (var i = 0; i < n; i++) { a.push(v & 255); v >>>= 8; } return a; };
  files.forEach(function (f) { var nm = enc.encode(f[0]), d = enc.encode(f[1]), c = crc(d);
    var h = [].concat(le(0x04034b50, 4), le(20, 2), le(0x0800, 2), le(0, 2), le(0, 4), le(c, 4), le(d.length, 4), le(d.length, 4), le(nm.length, 2), le(0, 2));
    parts.push(new Uint8Array(h), nm, d);
    cd.push(new Uint8Array([].concat(le(0x02014b50, 4), le(20, 2), le(20, 2), le(0x0800, 2), le(0, 2), le(0, 4), le(c, 4), le(d.length, 4), le(d.length, 4), le(nm.length, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(off, 4))), nm);
    off += h.length + nm.length + d.length; });
  var cdl = cd.reduce(function (t, x) { return t + x.length; }, 0);
  return new Blob(parts.concat(cd, [new Uint8Array([].concat(le(0x06054b50, 4), le(0, 2), le(0, 2), le(files.length, 2), le(files.length, 2), le(cdl, 4), le(off, 4), le(0, 2)))]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
var X = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''); };
function sheet(rows, widths) {
  var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols><sheetData>';
  rows.forEach(function (r, ri) { x += '<row r="' + (ri + 1) + '">'; r.forEach(function (v, ci) { if (v === '' || v == null) return; var ref = colLet(ci + 1) + (ri + 1), st = ri === 0 ? ' s="1"' : '';
    x += typeof v === 'number' && isFinite(v) ? '<c r="' + ref + '"' + st + '><v>' + v + '</v></c>' : '<c r="' + ref + '" t="inlineStr"' + st + '><is><t xml:space="preserve">' + X(v) + '</t></is></c>'; }); x += '</row>'; });
  return x + '</sheetData></worksheet>';
}
function xlsx(sheets) {
  var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>';
  var wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheets.map(function (s, i) { return '<sheet name="' + X(s[0]) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>';
  var wbr = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  var sty = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF23355F"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf></cellXfs></styleSheet>';
  var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  return zip([['[Content_Types].xml', ct], ['_rels/.rels', rels], ['xl/workbook.xml', wb], ['xl/_rels/workbook.xml.rels', wbr], ['xl/styles.xml', sty]].concat(sheets.map(function (s, i) { return ['xl/worksheets/sheet' + (i + 1) + '.xml', sheet(s[1], s[2])]; })));
}
function lignesExcel(R) {
  var nc = HDR.length, rows = [HDR.slice()], rec = [['UG', 'Adresse', 'Ville', 'Date repérage', 'Scénario', 'Travaux prévus', 'Amiante', 'Où', 'Impact travaux', 'Diag complémentaire', 'À faire sonder']];
  R.forEach(function (x) { var r = x.r, row = new Array(nc).fill(''), m = String(r.adr || '').match(/^\s*(\d+\s*(?:bis|ter)?)\s+(.*)$/i);
    row[1] = m ? (isNaN(+m[1]) ? m[1] : +m[1]) : ''; row[2] = m ? m[2] : r.adr || ''; row[3] = r.ville || ''; row[4] = +x.ug || x.ug;
    row[5] = r.compl + (r.items && r.items.length ? ' : ' + r.items.join(' ; ') : ''); row[6] = r.scen ? +r.scen : (r.desc || '');
    Object.keys(r.cols || {}).forEach(function (L) { var i = colIdx(L) - 1; if (i < nc) row[i] = r.cols[L]; });
    var hp = colIdx('HP') - 1; if (hp < nc) row[hp] = (r.am === 'OUI' ? 'AMIANTE : ' + (r.ou || []).join(' ; ') : 'Aucun amiante') + '. Repérage ' + (r.date || '');
    rows.push(row);
    rec.push([+x.ug || x.ug, r.adr || '', r.ville || '', r.date || '', r.scen || '', r.desc || '', r.am, (r.ou || []).join(' ; '), (r.impacts || []).join(' ; '), r.compl, (r.items || []).join(' ; ')]); });
  return { rows: rows, rec: rec };
}
function excel(R) {
  if (!R.length) return T('Aucun diag analysé');
  var o = lignesExcel(R), w = o.rows[0].map(function (h, i) { return i < 7 ? [4, 8, 22, 18, 10, 40, 14][i] : 9; });
  var b = xlsx([['Synt. Logements allégés', o.rows, w], ['Diags complémentaires', o.rec, [10, 26, 18, 12, 9, 40, 9, 40, 50, 12, 70]]]);
  var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'Diags_amiante_' + new Date().toISOString().slice(0, 10) + '.xlsx'; document.body.appendChild(a); a.click(); a.remove();
}

/* ---------- branchement dans l'appli ---------- */
function brancher() {
  if (window.__evDiagamOn) return true;
  if (!hasApp()) return false;
  window.__evDiagamOn = 1;
  routes.diagam = function () { page(); };
  var lg0 = routes.logement; if (lg0) routes.logement = function () { var a = arguments, o = lg0.apply(this, a); try { var ug = (a[0] && a[0][0]) || a[0] || (location.hash.split('/')[2] || '').split('?')[0]; if (Array.isArray(ug)) ug = ug[0]; poserCarte(String(ug)); } catch (e) { console.warn('diagam', e); } return o; };
  var pl0 = routes.plus; if (pl0) routes.plus = function () { var o = pl0.apply(this, arguments); try { if (!Q('#dgaPlus')) Q('#app').insertAdjacentHTML('afterbegin', '<a class="card" id="dgaPlus" href="#/diagam" style="display:flex;gap:10px;align-items:center;text-decoration:none;color:inherit"><span style="font-size:26px">☢️</span><span><b>Diags amiante</b><br><span class="small mut">Analyse des rapports, diags complémentaires, export Excel</span></span></a>'); } catch (e) { } return o; };
  brancherVTE(); surveiller();
  try { var h = location.hash; if (/^#\/(logement|diagam|plus)\b/.test(h) && typeof render === 'function') render(); } catch (e) { }
  return true;
}
/* iPhone : après le sélecteur de fichiers ou le clavier, Safari laisse parfois la barre du bas « flotter » au milieu de l'écran.
   On force Safari à recaler l'affichage (aucun effet ailleurs). */
(function () {
  var recale = function () { setTimeout(function () { try { var y = window.scrollY; window.scrollTo(window.scrollX, y + 1); window.scrollTo(window.scrollX, y); } catch (e) { } }, 60); };
  ['focusout', 'change'].forEach(function (ev) { document.addEventListener(ev, recale, true); });
  window.addEventListener('focus', recale); window.addEventListener('pageshow', recale); document.addEventListener('visibilitychange', function () { if (!document.hidden) recale(); });
  if (window.visualViewport) { var h0 = window.visualViewport.height; window.visualViewport.addEventListener('resize', function () { var h = window.visualViewport.height; if (h > h0 - 2) recale(); h0 = h; }); }
})();
window.EvoludDiag = { analyseFichier: analyseFichier, resOf: resOf, page: page, getPdf: getPdf, carte: carte, poserCarte: poserCarte };
(window.EVX_READY || Promise.resolve()).then(function () { var n = 0; (function t() { if (brancher() || ++n > 120) { setTimeout(menagePdf, 3000); return; } setTimeout(t, 500); })(); });
})();

/* Évolud – ⏱️ délais réels (v1.0) · conçu et développé par Saïd OUFQIR
 * Accueil « Délai en danger » : les jours couverts par une période neutralisée (attente diag client, arrêt double plafond,
 * locataire absent/refus, attente validation du bon de commande…) ne comptent plus comme retard Bouygues.
 * Chaque carte affiche le retard réel + les jours neutralisés avec leurs motifs et dates (preuve face au client).
 * + nouveau motif d'arrêt : « Attente validation bon de commande client ».
 * v1.1 : logements « Annulé » du planning Excel retirés des priorités ; motif « bloquant » du planning affiché sur la carte.
 */
(function () {
'use strict';
if (window.__evDelais) return; window.__evDelais = 1;
var iso = function (d) { return d.toISOString().slice(0, 10); };
var moins = function (j, n) { var d = new Date(j + 'T12:00:00'); d.setDate(d.getDate() - n); return iso(d); };
var fr = function (j) { return j ? String(j).slice(0, 10).split('-').reverse().join('/') : ''; };
var jour = function () { try { if (typeof today === 'function') return today(); } catch (e) { } return iso(new Date()); };
function motifs(ug, a, b) {
  var G = []; try { G = window.gelsOf ? gelsOf(ug) : []; } catch (e) { }
  var M = {}; G.forEach(function (g) { if (!g || !g[0]) return; var x = g[0], y = g[1] || b; if (y <= a || x >= b) return; var k = g[2] || 'période neutralisée'; (M[k] = M[k] || []).push(fr(x) + '→' + fr(y)); });
  return Object.keys(M).map(function (k) { return k + ' ' + M[k].join(', '); }).join(' ; ') || 'période neutralisée';
}
function brancherDelais() {
  var R0 = window.EVO_RISQUE; if (!R0) return false; if (R0.__dl) return true;
  var w = function (ug) {
    var X = window.EVO_XLD || {};
    try { if ((X.A || []).indexOf(String(ug)) >= 0 || /^annul/i.test(((X.D || {})[ug] || [])[0] || '')) return null; } catch (e) { }   // logement annulé (planning Excel) : jamais en priorité
    var r = R0(ug); if (!r || !r.R) return r;
    try { var q = (X.Q || {})[ug], bl = q && q[0]; if (bl && r.R.length && String(r.R[r.R.length > 1 ? 1 : 0]).indexOf('bloquant Excel') < 0) { var i = r.R.length > 1 ? 1 : 0; r.R[i] = r.R[i] + ' · bloquant Excel : ' + String(bl).slice(0, 90); } } catch (e) { }   // motif noté dans le planning (ex. dératisation débloquée le…)
    if (typeof window.gelDays !== 'function') return r;
    try {
      var td = jour(), s = r.s, R = [];
      r.R.forEach(function (t) {
        var m = String(t).match(/^(limite de démarrage|fin Gamma) dépassée de (\d+) j/); if (!m) { R.push(t); return; }
        var n = +m[2], a = moins(td, n), gel = Math.min(n, Math.max(0, gelDays(ug, a, td) || 0)), reel = n - gel, pen = /^limite/.test(m[1]) ? ' (pénalités)' : '';
        if (!gel) { R.push(t); return; }
        if (reel <= 0) { s -= 35; R.push(m[1] + ' : ' + n + ' j de retard, tous neutralisés (' + motifs(ug, a, td) + ')'); }
        else R.push(m[1] + ' dépassée de ' + reel + ' j réels' + pen + ' · ' + gel + ' j neutralisés : ' + motifs(ug, a, td));
      });
      r.R = R; r.s = Math.max(0, Math.min(100, s));
    } catch (e) { console.warn('délais réels', e); }
    return r.s ? r : null;
  };
  w.__dl = 1; window.EVO_RISQUE = w; return true;
}
/* motif d'arrêt supplémentaire dans la carte « Arrêt de chantier » de la fiche logement */
var MOTIF = 'Attente validation bon de commande client';
function ajoutMotif() { try { var s = document.getElementById('armo'); if (s && ![].some.call(s.options, function (o) { return o.text === MOTIF; })) { var o = document.createElement('option'); o.text = MOTIF; s.appendChild(o); } } catch (e) { } }
var n = 0; (function t() { var ok = brancherDelais(); if (!ok && ++n < 240) return setTimeout(t, 500); try { if (ok && /^#\/(home)?$/.test(location.hash || '#/home') && typeof render === 'function') render(); } catch (e) { } })();
try { var tm = null; new MutationObserver(function () { if (tm) return; tm = setTimeout(function () { tm = null; ajoutMotif(); }, 300); }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) { }
})();

/* Évolud – ✅ tâches au réel (v1.0) · conçu et développé par Saïd OUFQIR
 * Les tâches notées « oui » dans le planning Excel (ou logement en VTS SR / VTS AR) sont clôturées automatiquement,
 * sans clic : elles passent en « déposée Gamma » (déjà faites et déclarées), donc elles ne remplissent pas le SAS Gamma.
 * Trace dans l'historique de la tâche (date de réalisation d'après l'Excel). Seul un conducteur le déclenche (évite les doublons).
 */
(function () {
'use strict';
if (window.__evReel) return; window.__evReel = 1;
var enCours = false;
function cloturer() {
  if (enCours) return; enCours = true;
  try {
    var f = window.EVO_XLDONE; if (typeof f !== 'function' || typeof upsert !== 'function' || typeof ME === 'undefined' || !ME) return;
    if (typeof can === 'function' && !can('conducteur')) return;
    var X = f() || []; if (!X.length) return;
    var fd = function (d) { return d ? d.split('-').reverse().join('/') : ''; }, n = 0;
    X.forEach(function (p) { var t = p[0], d = p[1];
      if (!t || ['terminee', 'gamma'].indexOf(t.statut) >= 0) return;
      t.statut = 'gamma'; t.motif = ''; t.doneSrc = 'xl'; t.doneAt = d ? new Date(d + 'T12:00:00').getTime() : Date.now(); t.gammaAt = t.gammaAt || t.doneAt; t.doneBy = ME.id;
      t.rdvLog = (t.rdvLog || []).concat([{ ts: Date.now(), par: ME.id, type: 'cloture', txt: 'Clôturée automatiquement : réalisée d\'après le planning Excel' + (d ? ' (le ' + fd(d) + ')' : '') }]);
      upsert('taches', t); n++; });
    if (!n) return;
    try { if (typeof toast === 'function') toast('✅ ' + n + ' tâche(s) clôturée(s) d\'après le planning Excel', 5000); } catch (e) { }
    try { if (typeof render === 'function') render(); } catch (e) { }
  } catch (e) { console.warn('tâches au réel', e); }
  finally { enCours = false; }
}
setTimeout(cloturer, 8000); setInterval(cloturer, 120000);
window.addEventListener('hashchange', function () { setTimeout(cloturer, 1500); });
window.EvoludReel = { cloturer: cloturer };
})();


/* Évolud – 🧑‍💼 Chief of staff (v1.0) · conçu et développé par Saïd OUFQIR
 * Carte de l'accueil (conducteur / chef / direction) : 3 décisions du jour, relances prêtes à copier,
 * ce qui a bougé en 24 h, risques des 7 prochains jours, point hebdo prêt à copier.
 * Lecture seule : ne modifie aucune donnée. Insérée uniquement au rendu de l'accueil (pas d'observateur permanent).
 */
(function () {
'use strict';
if (window.__evCos) return; window.__evCos = 1;
var H = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
var iso = function (d) { return d.toISOString().slice(0, 10); };
var jour = function () { try { if (typeof today === 'function') return today(); } catch (e) { } return iso(new Date()); };
var plus = function (j, n) { var d = new Date(j + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
var fr = function (j) { return j ? String(j).slice(0, 10).split('-').reverse().join('/') : ''; };
var adr = function (ug) { try { return (log(ug) || {}).a || ''; } catch (e) { return ''; } };
var annule = function (ug) { try { var X = window.EVO_XLD || {}; return (X.A || []).indexOf(String(ug)) >= 0 || /^annul/i.test(((X.D || {})[ug] || [])[0] || ''); } catch (e) { return false; } };
var dansCh = function (ug) { try { return typeof inCh === 'function' ? inCh(ug) : true; } catch (e) { return true; } };
var ouverte = function (t) { return t && !t.deleted && ['terminee', 'gamma'].indexOf(t.statut) < 0; };
function taches() { try { return Object.values((typeof DB !== 'undefined' && DB.taches) || {}).filter(function (t) { return t && !t.deleted && t.ug && dansCh(t.ug) && !annule(t.ug); }); } catch (e) { return []; } }
function vtes() { try { return Object.values((typeof DB !== 'undefined' && DB.vtes) || {}).filter(function (v) { return v && !v.deleted && v.ug && dansCh(v.ug) && !annule(v.ug); }); } catch (e) { return []; } }
function vteDe(ug) { try { if (typeof vteOf === 'function') return vteOf(ug); } catch (e) { } return null; }
var cache = { t: 0, d: null };
/* calculs lourds (score de risque + limite de démarrage de chaque logement) : faits par petits paquets,
   sans bloquer l'écran, puis gardés 5 min */
var lourd = { t: 0, pen: [], r7: [], nR: 0, enCours: false };
function calculLourd(fini) {
  if (lourd.enCours) return; lourd.enCours = true;
  var td = jour(), vu = {}, U = [];
  taches().forEach(function (t) { if (ouverte(t) && !vu[t.ug]) { vu[t.ug] = 1; U.push(t.ug); } });
  var pen = [], r7 = [], nR = 0, i = 0;
  (function paquet() {
    var fin = Math.min(U.length, i + 25);
    for (; i < fin; i++) { var ug = U[i];
      try { if (typeof window.EVO_RISQUE === 'function') { var r = window.EVO_RISQUE(ug); if (r) nR++; if (r && r.R && r.R.some(function (x) { return /pénalit/i.test(x); })) pen.push({ ug: ug, s: r.s || 0 }); } } catch (e) { }
      try { if (typeof window.finOf === 'function') { var f = window.finOf(ug) || {}, l = String(f.limDem || '').slice(0, 10); if (l && l >= td && l <= plus(td, 7)) r7.push({ ug: ug, l: l }); } } catch (e) { } }
    if (i < U.length) return setTimeout(paquet, 0);
    pen.sort(function (a, b) { return b.s - a.s; }); r7.sort(function (a, b) { return a.l.localeCompare(b.l); });
    lourd = { t: Date.now(), pen: pen, r7: r7, nR: nR, enCours: false }; cache.t = 0;
    try { fini && fini(); } catch (e) { }
  })();
}
function donnees() {
  if (cache.d && Date.now() - cache.t < 5000) return cache.d;
  var td = jour(), T = taches(), V = vtes(), now = Date.now(), J1 = now - 864e5, J7 = now - 7 * 864e5, d = {};
  // 1) décisions
  var dec = [];
  var dg = [];
  T.filter(function (t) { return t.statut === 'bloquee' && /diag/i.test(t.motif || ''); }).forEach(function (t) {
    var v = vteDe(t.ug), r = v && v.diag && v.diag.recu; if (r && dg.indexOf(t.ug) < 0) dg.push(t.ug); });
  if (dg.length) dec.push({ p: 3, ug: dg[0], ugs: dg, court: (dg.length > 1 ? dg.length + ' logements ont reçu leur diag mais leur tâche reste bloquée en attente de diag' : '1 logement a reçu son diag mais sa tâche reste bloquée en attente de diag') + ' : à débloquer.' });
  var pen = lourd.pen.filter(function (x) { return T.some(function (t) { return t.ug === x.ug && ouverte(t); }); });
  pen.sort(function (a, b) { return b.s - a.s; });
  if (pen.length) dec.push({ p: 2, ug: pen[0].ug, ugs: pen.map(function (x) { return x.ug; }), court: (pen.length > 1 ? pen.length + ' logements sont' : '1 logement est') + ' en pénalités de démarrage, du plus urgent au moins urgent.' });
  var vieux = T.filter(function (t) { return t.statut === 'bloquee' && (t.updatedAt || now) < now - 30 * 864e5; });
  if (vieux.length) { var vu3 = []; vieux.forEach(function (t) { if (vu3.indexOf(t.ug) < 0) vu3.push(t.ug); }); dec.push({ p: 1, ug: vieux[0].ug, ugs: vu3, court: (vieux.length > 1 ? vieux.length + ' tâches sont bloquées' : '1 tâche est bloquée') + ' depuis plus de 30 jours : relancer ou annuler.' }); }
  dec.sort(function (a, b) { return b.p - a.p; }); d.dec = dec.slice(0, 3); d.nDec = dec.length; d.pen = pen.length;
  // 2) relances diag complémentaire
  d.rel = V.filter(function (v) { var g = v.diag || {}; return String(g.compl || '').trim() && !g.recu; })
    .sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')); })
    .map(function (v) { return { ug: v.ug, a: adr(v.ug), o: String(v.diag.compl).replace(/\s+/g, ' ').trim(), dt: v.date || '' }; });
  // 3) depuis 24 h
  var fin = function (t) { return t.gammaAt || t.doneAt || 0; };
  d.h = { t: T.filter(function (t) { return !ouverte(t) && fin(t) >= J1; }).length,
          v: V.filter(function (v) { return v.date === td || v.date === plus(td, -1); }).length,
          p: (function () { try { return Object.values(DB.photos || {}).filter(function (p) { return p && !p.deleted && (p.ts || 0) >= J1; }).length; } catch (e) { return 0; } })() };
  // 4) risques 7 jours : limite de démarrage qui tombe dans la semaine
  d.r7 = lourd.r7.slice(); d.pret = lourd.t > 0;
  d.r7.sort(function (a, b) { return a.l.localeCompare(b.l); });
  // 5) semaine
  d.s = { t: T.filter(function (t) { return !ouverte(t) && fin(t) >= J7; }).length, v: V.filter(function (v) { return v.date && v.date >= plus(td, -7) && v.date <= td; }).length, o: T.filter(ouverte).length };
  cache = { t: Date.now(), d: d }; return d;
}
function copier(txt, ok) {
  var fin = function () { try { if (typeof toast === 'function') toast(ok || '📋 Copié'); } catch (e) { } };
  try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt).then(fin, function () { secours(); }); return; } } catch (e) { }
  secours();
  function secours() { try { var a = document.createElement('textarea'); a.value = txt; a.setAttribute('readonly', ''); a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); fin(); } catch (e) { } }
}
function texteRelance(L) {
  return 'Bonjour,\n\nPourriez-vous nous transmettre les diagnostics amiante complémentaires pour les logements suivants :\n\n' +
    L.map(function (r) { return '- UG ' + r.ug + (r.a ? ' – ' + r.a : '') + ' : ' + r.o + (r.dt ? ' (VTE du ' + fr(r.dt) + ')' : ''); }).join('\n') +
    '\n\nCes diagnostics conditionnent le démarrage des travaux. Merci par avance.\n\nCordialement,\n' + ((typeof ME !== 'undefined' && ME && ME.nom) || '');
}
function textePoint(d) {
  return 'Point de la semaine au ' + fr(jour()) + '\n\n' +
    '- Tâches soldées sur 7 jours : ' + d.s.t + '\n- VTE réalisées sur 7 jours : ' + d.s.v + '\n- Tâches restantes : ' + d.s.o +
    '\n- Logements en pénalités de démarrage : ' + d.pen + '\n- Diags complémentaires en attente : ' + d.rel.length +
    '\n- Démarrages à engager dans les 7 jours : ' + d.r7.length + (d.r7.length ? ' (' + d.r7.slice(0, 8).map(function (r) { return r.ug; }).join(', ') + ')' : '') + '\n';
}
var CSS = '#cosHome{border-left:0;padding:14px 16px}' +
  '#cosHome .cos-t{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin:0 0 10px}' +
  '#cosHome .cos-t h3{margin:0;font-size:17px;color:#1F3864;letter-spacing:-.01em}' +
  '#cosHome .cos-t span{font-size:13px;color:#5b6675}' +
  '#cosHome .cos-sec{border-top:1px solid #e3e7ee;padding:10px 0}' +
  '#cosHome .cos-sec:first-of-type{border-top:0;padding-top:0}' +
  '#cosHome .cos-h{font-size:13px;font-weight:700;color:#1F3864;margin:0 0 6px}' +
  '#cosHome .cos-d{border-left:3px solid #E8792B;padding:2px 0 2px 10px;margin:0 0 10px;font-size:14px;line-height:1.4;color:#1d2530}' +
  '#cosHome .cos-d:last-child{margin-bottom:0}' +
  '#cosHome .cos-d.calme{border-left-color:#9aa5b4}' +
  '#cosHome .cos-ug{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}' +
  '#cosHome .cos-ug a{font-size:13px;font-variant-numeric:tabular-nums;color:#1F3864;text-decoration:none;border:1px solid #c9d3e3;border-radius:6px;padding:3px 8px;background:#f5f8fc}' +
  '#cosHome .cos-ug a:focus-visible,#cosHome button:focus-visible{outline:2px solid #2F5597;outline-offset:2px}' +
  '#cosHome .cos-l{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:14px;line-height:1.4;color:#1d2530;margin:4px 0}' +
  '#cosHome .cos-l b{font-variant-numeric:tabular-nums}' +
  '#cosHome .cos-m{color:#5b6675}' + '#cosHome .cos-l button{white-space:nowrap;flex:none}' +
  '#cosHome .cos-f{border-top:1px solid #e3e7ee;padding-top:10px}';
function styles() { if (document.getElementById('cosCss')) return; var st = document.createElement('style'); st.id = 'cosCss'; st.textContent = CSS; document.head.appendChild(st); }
function jourFr() { try { return new Date(jour() + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); } catch (e) { return fr(jour()); } }
function puces(L) { return '<div class="cos-ug">' + L.slice(0, 6).map(function (ug) { return '<a href="#/logement/' + encodeURIComponent(ug) + '">' + H(ug) + '</a>'; }).join('') + (L.length > 6 ? '<span class="cos-m" style="font-size:13px;align-self:center">et ' + (L.length - 6) + ' autre(s)</span>' : '') + '</div>'; }
function pl(n, un, plus) { return '<b>' + n + '</b> ' + (n > 1 ? plus : un); }
function carte() {
  var d = donnees();
  var dec = d.dec.length ? d.dec.map(function (x) { return '<div class="cos-d">' + H(x.court) + puces(x.ugs) + '</div>'; }).join('') : '<div class="cos-d calme">Rien à trancher aujourd\'hui.</div>';
  var r7 = !d.pret ? '<span class="cos-m">Limites de démarrage : calcul en cours</span>' :
    d.r7.length ? '<span>' + pl(d.r7.length, 'logement arrive', 'logements arrivent') + ' à sa limite de démarrage dans les 7 jours</span>' : '<span class="cos-m">Aucune limite de démarrage dans les 7 jours</span>';
  return '<div class="card" id="cosHome">' +
    '<div class="cos-t"><h3>Chief of staff</h3><span>' + H(jourFr()) + '</span></div>' +
    '<div class="cos-sec"><div class="cos-h">À trancher</div>' + dec + '</div>' +
    '<div class="cos-sec"><div class="cos-h">À suivre</div>' +
      '<div class="cos-l"><span>' + (d.rel.length ? pl(d.rel.length, 'diag complémentaire', 'diags complémentaires') + ' demandé' + (d.rel.length > 1 ? 's' : '') + ', pas encore reçu' + (d.rel.length > 1 ? 's' : '') : '<span class="cos-m">Aucun diag complémentaire en attente</span>') + '</span>' +
        (d.rel.length ? '<button class="btn sm" id="cosRel">Copier la relance</button>' : '') + '</div>' +
      '<div class="cos-l">' + r7 + '</div>' + (d.pret && d.r7.length ? puces(d.r7.map(function (r) { return r.ug; })) : '') + '</div>' +
    '<div class="cos-sec"><div class="cos-h">Depuis hier</div>' +
      '<div class="cos-l"><span>' + pl(d.h.t, 'tâche soldée', 'tâches soldées') + ', ' + pl(d.h.v, 'VTE', 'VTE') + ', ' + pl(d.h.p, 'photo', 'photos') + '</span></div></div>' +
    '<div class="cos-f" style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn sm" href="#/cockpit">Ouvrir le cockpit</a><button class="btn sm sec" id="cosPt">Copier le point de la semaine</button></div></div>';
}
function poser() {
  try {
    if (!/^#\/(home)?$/.test(location.hash || '#/home') || document.getElementById('cosHome')) return;
    if (typeof ME === 'undefined' || !ME || ME.role === 'ouvrier') return;
    var app = document.getElementById('app'); if (!app) return;
    var ref = document.getElementById('pilHome') || document.getElementById('cpHome');
    styles(); var h = carte(); if (ref) ref.insertAdjacentHTML('afterend', h); else app.insertAdjacentHTML('afterbegin', h);
    var d = donnees(), b1 = document.getElementById('cosRel'), b2 = document.getElementById('cosPt');
    if (b1) b1.onclick = function () { copier(texteRelance(d.rel), 'Relance copiée : ' + d.rel.length + ' logement' + (d.rel.length > 1 ? 's' : '') + ', à coller dans ton mail'); };
    if (b2) b2.onclick = function () { copier(textePoint(d), 'Point de la semaine copié'); };
    if (Date.now() - lourd.t > 300000) calculLourd(function () { var c = document.getElementById('cosHome'); if (c) { c.remove(); poser(); } });
  } catch (e) { console.warn('chief of staff', e); }
}
function brancher() {
  try { if (typeof routes === 'undefined' || !routes.home) return false; var h0 = routes.home; if (h0.__cos) return true;
    var w = function () { var o = h0.apply(this, arguments); [60, 500].forEach(function (ms) { setTimeout(poser, ms); }); return o; }; w.__cos = 1; routes.home = w; return true; } catch (e) { return false; }
}
(window.EVX_READY || Promise.resolve()).then(function () { var n = 0; (function t() { if (brancher()) { setTimeout(poser, 600); return; } if (++n < 120) setTimeout(t, 500); })(); });

/* ---------- 📊 Cockpit (écran #/cockpit, style verre) · fait par Saïd OUFQIR ---------- */
var CSS_TDB = '.tdb{margin:-4px -4px 90px;padding:18px 14px 22px;border-radius:22px;color:#fff;background:radial-gradient(420px 320px at 90% 0%,rgba(110,180,255,.5),transparent 70%),radial-gradient(380px 300px at 0% 80%,rgba(232,121,43,.35),transparent 70%),linear-gradient(165deg,#13243f 0%,#1F3864 42%,#2F5597 100%)}' +
  '.tdb-h{display:flex;justify-content:space-between;align-items:baseline;gap:8px;padding:0 4px 4px}.tdb-h h2{margin:0;font-size:22px;letter-spacing:-.02em;color:#fff}.tdb-h span{font-size:13px;color:rgba(255,255,255,.72)}' +
  '.tdb-g{background:rgba(255,255,255,.10);-webkit-backdrop-filter:blur(18px) saturate(150%);backdrop-filter:blur(18px) saturate(150%);border:1px solid rgba(255,255,255,.22);border-radius:18px;padding:14px 16px;margin-top:12px}' +
  '.tdb-l{font-size:13px;color:rgba(255,255,255,.75)}.tdb-fin{display:flex;justify-content:space-between;gap:10px}.tdb-fin .v{font-size:24px;font-weight:800;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.tdb-fin .v.r{color:#ffb37a}.tdb-fin .v.ok{color:#9be7a6}' +
  '.tdb-bar{height:8px;border-radius:6px;background:rgba(255,255,255,.18);margin:12px 0 6px;overflow:hidden}.tdb-bar i{display:block;height:100%;background:linear-gradient(90deg,#8fd0ff,#fff)}' +
  '.tdb-k{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}.tdb-k a{display:block;text-decoration:none;color:#fff;margin:0}.tdb-k .n{font-size:24px;font-weight:800;font-variant-numeric:tabular-nums}' +
  '.tdb h3{font-size:14px;margin:0 0 6px;color:#fff}.tdb-r{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid rgba(255,255,255,.15);font-size:14px}.tdb-r:first-of-type{border-top:0}.tdb-r b{font-variant-numeric:tabular-nums;white-space:nowrap}' +
  '.tdb-al{border-left:3px solid #ffb37a}.tdb a:focus-visible{outline:2px solid #fff;outline-offset:2px}';
var eur = function (v) { v = +v || 0; return v >= 10000 ? Math.round(v / 1000).toLocaleString('fr-FR') + ' k€' : Math.round(v).toLocaleString('fr-FR') + ' €'; };
var nb = function (v) { return (+v || 0).toLocaleString('fr-FR'); };
/* calcul lourd du tableau de bord, par paquets de 25 logements (même règle que FIN.agg de fin.js) */
var tdbL = { t: 0, lim: '', pen: 0, nPen: 0, att: 0, nAtt: 0, enCours: false };
function calculTdb(fini) {
  if (tdbL.enCours) return; tdbL.enCours = true;
  var L = []; try { L = (typeof SEED !== 'undefined' && SEED.logements) ? SEED.logements.map(function (x) { return x.ug; }) : []; } catch (e) { }
  var ouv = {}; taches().forEach(function (t) { if (ouverte(t)) ouv[t.ug] = 1; });
  var o = { lim: '', pen: 0, nPen: 0, att: 0, nAtt: 0 }, i = 0;
  (function paquet() {
    var n = Math.min(L.length, i + 25);
    for (; i < n; i++) { var ug = L[i];
      try { if (window.chOk && !window.chOk(ug)) continue; var r = window.finOf ? window.finOf(ug) || {} : {};
        if (r.cat !== 'hors') { o.pen += r.pen || 0; o.att += r.att || 0; if (r.pen) o.nPen++; if (r.att) o.nAtt++; }
        if (ouv[ug]) { var l = String(r.limVTS || '').slice(0, 10); if (l > o.lim) o.lim = l; } } catch (e) { } }
    if (i < L.length) return setTimeout(paquet, 0);
    o.t = Date.now(); o.enCours = false; tdbL = o; try { fini && fini(); } catch (e) { }
  })();
}
function chiffres() {
  var td = jour(), T = taches(), V = vtes(), now = Date.now(), J7 = now - 7 * 864e5, z = {};
  var doneTs = function (t) { return t.doneSrc === 'xl' ? (t.doneAt || 0) : (t.doneAt || t.gammaAt || t.updatedAt || 0); };
  var fin4 = T.filter(function (t) { return !ouverte(t) && doneTs(t) >= now - 28 * 864e5; }).length;
  z.rythme = fin4 / 4; z.rest = T.filter(ouverte).length;
  z.proj = z.rythme ? plus(td, Math.ceil(z.rest / z.rythme * 7)) : '';
  var lim = tdbL.lim;
  z.lim = lim; z.besoin = lim && lim > td ? z.rest / Math.max(1, (new Date(lim) - new Date(td)) / (7 * 864e5)) : 0;
  z.vte = V.filter(function (v) { return v.date && v.date <= td; }).length;
  z.diag = V.filter(function (v) { var g = v.diag || {}; return String(g.compl || '').trim() && !g.recu; }).length;
  z.s7 = T.filter(function (t) { return !ouverte(t) && doneTs(t) >= J7; }).length;
  z.v7 = V.filter(function (v) { return v.date && v.date >= plus(td, -7) && v.date <= td; }).length;
  z.p7 = (function () { try { return Object.values(DB.photos || {}).filter(function (p) { return p && !p.deleted && (p.ts || 0) >= J7; }).length; } catch (e) { return 0; } })();
  z.pret = tdbL.t > 0; z.pen = tdbL.pen; z.nPen = tdbL.nPen; z.att = tdbL.att; z.nAtt = tdbL.nAtt;
  return z;
}
function ecranTdb() {
  if (typeof ME === 'undefined' || !ME || ME.role === 'ouvrier') { try { go('#/home'); } catch (e) { } return; }
  try { title('Cockpit'); } catch (e) { }
  if (!document.getElementById('tdbCss')) { var st = document.createElement('style'); st.id = 'tdbCss'; st.textContent = CSS_TDB; document.head.appendChild(st); }
  var z = chiffres(), retard = z.proj && z.lim && z.proj > z.lim, pc = z.besoin ? Math.max(3, Math.min(100, Math.round(z.rythme / z.besoin * 100))) : 100;
  var k = function (href, l, n) { return '<a class="tdb-g" href="' + href + '"><div class="tdb-l">' + l + '</div><div class="n">' + n + '</div></a>'; };
  var r = function (l, v) { return '<div class="tdb-r"><span>' + l + '</span><b>' + v + '</b></div>'; };
  document.getElementById('app').innerHTML = '<div class="tdb">' +
    '<div class="tdb-h"><h2>Cockpit</h2><span>' + H(jourFr()) + '</span></div>' +
    '<div class="tdb-g"><div class="tdb-fin"><div><div class="tdb-l">Fin probable au rythme actuel</div><div class="v ' + (retard ? 'r' : 'ok') + '">' + (z.proj ? fr(z.proj) : '–') + '</div></div>' +
      '<div style="text-align:right"><div class="tdb-l">Dernière limite VTS</div><div class="v">' + (z.lim ? fr(z.lim) : (z.pret ? '–' : '…')) + '</div></div></div>' +
      '<div class="tdb-bar" role="img" aria-label="Rythme actuel : ' + pc + ' % du rythme nécessaire"><i style="width:' + pc + '%"></i></div>' +
      '<div class="tdb-l">' + (z.besoin ? 'Il faut ' + Math.round(z.besoin) + ' tâches soldées par semaine, le rythme actuel est de ' + Math.round(z.rythme) + '.' : 'Rythme actuel : ' + Math.round(z.rythme) + ' tâches soldées par semaine.') + '</div></div>' +
    '<div class="tdb-k">' + k('#/taches', 'Tâches restantes', nb(z.rest)) + k('#/logements', 'VTE faites', nb(z.vte)) + k('#/home', 'Diags compl. en attente', nb(z.diag)) + k('#/previsions', 'Logements à risque', lourd.t ? nb(lourd.nR) : '…') + '</div>' +
    '<div class="tdb-g tdb-al"><h3>Pénalités</h3>' + (z.pret ? r('Pénalités calculées', eur(z.pen)) + r('Logements concernés', nb(z.nPen)) + r('Retards dus au client, à faire neutraliser', eur(z.att)) + r('Logements en attente client', nb(z.nAtt)) : '<div class="tdb-l">Calcul en cours…</div>') + '</div>' +
    '<div class="tdb-g"><h3>7 derniers jours</h3>' + r('Tâches soldées', nb(z.s7)) + r('VTE réalisées', nb(z.v7)) + r('Photos prises', nb(z.p7)) + '</div>' +
    '</div>';
  var ici = function () { if (/^#\/(tdb|cockpit)/.test(location.hash)) ecranTdb(); };
  if (Date.now() - lourd.t > 300000) calculLourd(ici);
  if (Date.now() - tdbL.t > 300000) calculTdb(ici);
}
function brancherTdb() { try { if (typeof routes === 'undefined') return false; if (!routes.cockpit) routes.cockpit = ecranTdb; if (!routes.tdb) routes.tdb = ecranTdb; return true; } catch (e) { return false; } }
(window.EVX_READY || Promise.resolve()).then(function () { var n = 0; (function t() { if (brancherTdb()) { try { if (/^#\/(tdb|cockpit)/.test(location.hash) && typeof render === 'function') render(); } catch (e) { } return; } if (++n < 120) setTimeout(t, 500); })(); });
window.EvoludCos = { donnees: donnees, texteRelance: texteRelance, textePoint: textePoint, chiffres: chiffres };
})();

/* Évolud – 📊 partage du planning Excel entre appareils (v1.0) · fait par Saïd OUFQIR
 * La version en ligne n'envoyait plus le planning importé sur le PC, et les téléphones n'allaient plus le chercher.
 * Même fonctionnement que la v6.22 : le PC (conducteur / chef / direction) découpe le planning en morceaux de 30 000 caractères
 * dans params (xldD1…xldDn + xldMeta) ; chaque appareil recharge le planning du serveur s'il est plus récent que le sien.
 */
(function () {
'use strict';
if (window.__evXlPartage) return; window.__evXlPartage = 1;
var XK = 'evo_xld_planning';
var brut0 = null, lu0 = null;   /* v6.91 : le planning n'est redécodé que s'il a changé */
var local = function () { try { var b = localStorage.getItem(XK); if (b === brut0) return lu0; lu0 = JSON.parse(b || 'null'); brut0 = b; return lu0; } catch (e) { return null; } };
var meta = function () { try { var m = DB.params && DB.params.xldMeta; return m && !m.deleted && m.v ? m.v : null; } catch (e) { return null; } };
var peut = function () { try { return typeof ME !== 'undefined' && ME && typeof can === 'function' && can('conducteur', 'chef', 'direction'); } catch (e) { return false; } };
var dit = function (m) { try { if (typeof toast === 'function') toast(m); } catch (e) { } };
var applique = '';
function envoyer() {
  try { if (typeof DB === 'undefined' || typeof upsert !== 'function' || !peut()) return; var o = local(); if (!o || !o.X || !o.le) return; var m = meta();
    if (m && String(m.le) >= String(o.le)) return;
    var s = JSON.stringify({ X: o.X, nom: o.nom, le: o.le, par: o.par || ME.nom }), SZ = 30000, n = Math.ceil(s.length / SZ);
    for (var i = 0; i < n; i++) upsert('params', { id: 'xldD' + (i + 1), v: s.slice(i * SZ, (i + 1) * SZ) }, true);
    upsert('params', { id: 'xldMeta', v: { le: o.le, nom: o.nom, par: o.par || ME.nom, n: n } });
    dit('📊 Planning Excel envoyé à tous les appareils'); } catch (e) { console.warn('planning envoi', e); }
}
function recevoir() {
  try { if (typeof DB === 'undefined') return; var m = meta(); if (!m || !m.n) return; var o = local(); if (o && String(o.le) >= String(m.le)) return; if (applique === m.le) return;
    var s = ''; for (var i = 1; i <= m.n; i++) { var p = DB.params['xldD' + i]; if (!p || p.deleted || typeof p.v !== 'string') return; s += p.v; }
    var d = JSON.parse(s); if (!d.X || !d.X.R) return; applique = m.le;
    if (window.EVO_XLD) Object.assign(window.EVO_XLD, d.X); window.__xldSrc = d;
    try { localStorage.setItem(XK, JSON.stringify(d)); } catch (e) { console.warn('planning gardé en mémoire seulement', e); }
    dit('📊 Planning Excel mis à jour : ' + (d.nom || '') + ' (importé par ' + (d.par || '?') + ')');
    if (typeof render === 'function') setTimeout(render, 200); } catch (e) { console.warn('planning réception', e); }
}
(window.EVX_READY || Promise.resolve()).then(function () { setTimeout(function () { recevoir(); envoyer(); }, 3000); setInterval(function () { recevoir(); envoyer(); }, 8000); });
window.EvoludPartage = { envoyer: envoyer, recevoir: recevoir };
})();

/* Évolud – 📷 tâches prouvées par les photos Gamma (v1.0) · fait par Saïd OUFQIR
 * Le bouton « 🔄 Gamma → Évolud » lit aussi la page « Travaux » de chaque logement (gphoto.js) et l'envoie au serveur
 * (params gphD1…gphDn + gphMeta). Ici, l'appli relie ces photos aux tâches :
 *  - une photo « après travaux » dont le commentaire désigne une prestation (ex. « Trappe posée en BP » → Création trappes BP) ;
 *  - une ligne de travaux validée « (Terminé) » dans Gamma : toutes les prestations qu'elle cite (commentaire VTE, photos, articles).
 * La tâche passe en « déposée Gamma » (comme une photo déjà déclarée), avec la preuve dans son historique.
 * Prudent : chaque ligne Gamma ne peut clôturer que les prestations de sa famille (combles, VMC, menuiseries…),
 * et si le côté (BP / BS) ou la variante reste incertain, on ne clôture que s'il n'y a qu'une seule tâche possible.
 * Seul un conducteur déclenche la clôture (évite les doublons).
 */
(function () {
'use strict';
if (window.__evGph) return; window.__evGph = 1;
var N = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ').replace(/\s+/g, ' '); };
var cote = function (t) { var bp = /\bbp\b|batiment principal|bat princ/.test(t), bs = /\bbs\b|batiment second|bat sec|cuisine|annexe/.test(t); return bp && !bs ? 'BP' : bs && !bp ? 'BS' : ''; };
var VMC = ['Instal VMC', 'Rempl VMC', 'Instal VMR'];
// règles : [famille, motif, prestations possibles (fonction du texte et du côté connu)]
var R = [
  ['combles', /trappe/, function (t, c) { c = cote(t) || c; return c ? ['Création trappes ' + c] : ['Création trappes BP', 'Création trappes BS']; }],
  ['combles', /rampant/, function (t, c, art) { return art ? ['Rampant escalier', 'Rampant comble'] : /rampant.{0,25}escalier|escalier.{0,25}rampant/.test(t) ? ['Rampant escalier'] : /rampant.{0,25}comble|comble.{0,25}rampant/.test(t) ? ['Rampant comble'] : ['Rampant escalier', 'Rampant comble']; }],
  ['combles', /comble|souffl|insuffl|flocon/, function (t, c) { if (/rampant|trappe/.test(t) && !/souffl|insuffl|flocon/.test(t)) return []; c = cote(t) || c; return c ? ['Soufflage ' + c] : ['Soufflage BP', 'Soufflage BS']; }],
  ['combles', /degagement/, function (t) { return /piece|sejour|salon|chambre/.test(t) ? [] : ['Dégagement']; }],
  ['combles', /plafond droit/, function () { return ['Plafond droit BS']; }],
  ['combles', /(plafond.*(sdb|salle de bain))|((sdb|salle de bain).*plafond)/, function () { return ['Plafond sdb']; }],
  ['combles', /debarras/, function () { return ['Débarras combles']; }],
  ['combles', /mur.{0,15}froid|doublage/, function () { return ['Murs froids']; }],
  ['combles', /plancher/, function () { return ['Réfection plancher']; }],
  ['vmc', /\bvmc\b|\bvmr\b|bouche|extracteur|caisson/, function (t) { return /\bvmr\b/.test(t) ? ['Instal VMR'] : VMC; }],
  ['vmc', /detalonn/, function () { return ['Détalonnage']; }],
  ['vmc', /bouchement|reboucher|rebouchage/, function () { return ['Bouchement maç. ventilation']; }],
  ['menuis', /porte.?fenetre/, function () { return ['PORTE FENETRE']; }],
  ['menuis', /porte d.?entree|\bpe\b/, function () { return ['PE']; }],
  ['menuis', /porte (bs|de service|arriere)/, function () { return ['PORTE BS']; }],
  ['menuis', /velux|fenetre de toit/, function () { return ['VELUX']; }],
  ['menuis', /menuiser|chassis|fenetre posee|pose fenetre/, function () { return ['MEXT']; }],
  ['autre', /plomberie/, function () { return ['Plomberie']; }],
  ['autre', /main courante/, function () { return ['Main courante escalier']; }],
  ['autre', /garde.?corps/, function () { return ['Garde-corps intérieur']; }]
];
var famille = function (titre) { var t = N(titre);
  if (/comble|isolation|rampant|plafond/.test(t)) return ['combles', 'autre'];
  if (/vmc|ventil/.test(t)) return ['vmc'];
  if (/menuiser|fenetre|porte|velux/.test(t)) return ['menuis'];
  return null; };   // ligne inconnue : toutes les familles
// prestations désignées par un texte (dans la famille de la ligne)
function prestations(texte, fam, coteLigne, art) {
  var t = N(texte), out = [];
  R.forEach(function (r) { if (fam && fam.indexOf(r[0]) < 0) return; if (!r[1].test(t)) return; var p = r[2](t, coteLigne, art); if (p.length) out.push(p); });
  return out;
}
var PAS_FAIT = /environ|existant|avant travaux|ouverture|a faire|a reprendre|reprise|manque|non (fait|pose|posee|realise|termine)|pas (fait|pose|posee|realise|termine|possible|accessible)/;
// blocages : la prestation citée n'est PAS finie (double plafond, amiante, attente…) – jamais de clôture pour elle sur cette ligne
var BLOQUE = /double plafond|2e plafond|second plafond|presence|amiante|plomb|bloqu|impossible|attente|refus|absent|report|suspendu|arret|stop|probleme|reserve|danger|sondage|diag/;

var donnees = null, donneesLe = null;
function lire() {
  try { if (typeof DB === 'undefined' || !DB.params) return null; var m = DB.params.gphMeta; m = m && !m.deleted && m.v; if (!m || !m.n) return null;
    if (donneesLe === m.le) return donnees;
    var s = ''; for (var i = 1; i <= m.n; i++) { var p = DB.params['gphD' + i]; if (!p || p.deleted || typeof p.v !== 'string') return null; s += p.v; }
    var d = JSON.parse(s); if (!d || !d.ug) return null; donnees = d; donneesLe = m.le; d.le = m.le; return d;
  } catch (e) { console.warn('photos Gamma : lecture', e); return null; }
}
// liste des preuves pour un logement : [{prest:[...], src:'photo'|'ligne', txt, photo, ligne}]
function preuves(ug) {
  var d = lire(); if (!d || !d.ug[ug]) return [];
  var out = [];
  d.ug[ug].l.forEach(function (l) {
    var titre = l[0], etat = l[1], visite = l[2], arts = l[3] || [], pend = l[4] || [], apres = l[5] || [];
    var fam = famille(titre), cl = cote(N(visite));
    // prestations bloquées sur cette ligne : un commentaire de photo (pendant ou après travaux) parle de double plafond, amiante, attente…
    // (le commentaire de la VTE n'est pas pris : il date d'avant le diag)
    var bloq = {};
    pend.map(function (x) { return x[1]; }).concat(apres.map(function (x) { return x[1]; })).join(' \n ').split(/\n/).forEach(function (b) {
      var n = N(b); if (!BLOQUE.test(n)) return;
      var P = prestations(b, fam, cl); if (!P.length) bloq['*'] = 1;   // blocage sans prestation nommée (« présence double plafond ») : toute la ligne
      P.forEach(function (p) { p.forEach(function (x) { bloq[x] = 1; }); }); });
    var libre = function (p) { return !bloq['*'] && !p.some(function (x) { return bloq[x]; }); };
    apres.forEach(function (ph) { var c = ph[1] || '', n = N(c); if (!c || PAS_FAIT.test(n) || BLOQUE.test(n)) return;
      prestations(c, fam, cl).forEach(function (p) { if (libre(p)) out.push({ prest: p, src: 'photo', txt: c, photo: ph[0], ligne: titre }); }); });
    if (/termin/i.test(etat)) {
      var tout = [visite].concat(pend.map(function (x) { return x[1]; }), apres.map(function (x) { return x[1]; })).join(' \n ').split(/\n/).map(function (b) { return [b, 0]; })
        .concat(arts.map(function (a) { return [a[0], 1]; }));   // articles du bon de commande : libellés génériques, traités avec prudence
      // chaque morceau de texte séparément, pour garder le bon côté (BP / BS) de chaque phrase
      tout.forEach(function (x) { var bout = x[0]; if (!bout.trim() || PAS_FAIT.test(N(bout)) || BLOQUE.test(N(bout))) return; prestations(bout, fam, cl, x[1]).forEach(function (p) { if (libre(p)) out.push({ prest: p, src: 'ligne', txt: bout.trim().slice(0, 80), ligne: titre }); }); });
    }
  });
  return out;
}
var ouverte = function (t) { return t && !t.deleted && ['terminee', 'gamma'].indexOf(t.statut) < 0; };
var tachesDe = function (ug) { try { return typeof tachesOf === 'function' ? tachesOf(ug) : Object.values(DB.taches).filter(function (t) { return t.ug === ug && !t.deleted; }); } catch (e) { return []; } };
// tâches à clôturer : [[tâche, preuve]]
function aCloturer() {
  var d = lire(); if (!d) return [];
  var res = [], vu = {};
  Object.keys(d.ug).forEach(function (ug) {
    var T = tachesDe(ug).filter(ouverte); if (!T.length) return;
    preuves(ug).forEach(function (p) {
      var cand = T.filter(function (t) { return p.prest.indexOf(t.prest) >= 0 && !vu[t.id]; });
      if (!cand.length) return;
      if (p.prest.length > 1) { var noms = {}; cand.forEach(function (t) { noms[t.prest] = 1; }); if (Object.keys(noms).length > 1) return; }   // incertain : plusieurs possibilités ouvertes
      cand.forEach(function (t) { vu[t.id] = 1; res.push([t, p]); });
    });
  });
  return res;
}
var enCours = false;
function cloturer() {
  if (enCours) return; enCours = true;
  try {
    if (typeof upsert !== 'function' || typeof ME === 'undefined' || !ME) return;
    if (typeof can === 'function' && !can('conducteur')) return;
    var d = lire(); if (!d) return;
    var X = aCloturer(); if (!X.length) return;
    X.forEach(function (x) { var t = x[0], p = x[1];
      t.statut = 'gamma'; t.motif = ''; t.doneSrc = 'gph'; t.doneAt = t.doneAt || d.le || Date.now(); t.gammaAt = t.gammaAt || t.doneAt; t.doneBy = ME.id;
      if (p.photo) t.gphPhoto = (d.base || '') + p.photo;
      t.rdvLog = (t.rdvLog || []).concat([{ ts: Date.now(), par: ME.id, type: 'cloture', txt: 'Clôturée automatiquement : ' + (p.src === 'photo' ? 'photo après travaux dans Gamma « ' + p.txt + ' »' : 'ligne « ' + p.ligne + ' » terminée dans Gamma (« ' + p.txt + ' »)') }]);
      upsert('taches', t); });
    try { if (typeof toast === 'function') toast('📷 ' + X.length + ' tâche(s) clôturée(s) d\'après les photos Gamma', 5000); } catch (e) { }
    // l'écran n'est redessiné que s'il montre un logement ou une tâche concernés (le redessin complet de l'accueil coûte plusieurs secondes)
    try { var h = location.hash || ''; if (typeof render === 'function' && X.some(function (x) { return h.indexOf(x[0].id) >= 0 || h.indexOf(x[0].ug) >= 0; })) setTimeout(render, 50); } catch (e) { }
  } catch (e) { console.warn('photos Gamma', e); }
  finally { enCours = false; }
}
setTimeout(cloturer, 9000); setInterval(cloturer, 120000);
window.addEventListener('hashchange', function () { setTimeout(cloturer, 1800); });
window.EvoludPhotosGamma = { preuves: preuves, aCloturer: aCloturer, cloturer: cloturer, lire: lire };
})();

/* Évolud – 📅 déclarer une période passée (v1.0) · fait par Saïd OUFQIR
 * Dans la fiche logement, sous la carte « ⛔ Arrêt de chantier », un bouton permet d'enregistrer une période
 * DÉJÀ TERMINÉE (du … au …, motif) pendant laquelle le chantier était bloqué côté client (locataire absent ou
 * hospitalisé, refus d'accès, attente bailleur…). Elle est rangée avec les arrêts (log.arrets, avec deb ET fin) :
 * gelsOf / gelDays la retirent donc du calcul des délais, comme un arrêt normal, sans bloquer les tâches.
 * Réservé au conducteur, au chef et à la direction. Une période passée peut être supprimée en cas d'erreur.
 */
(function () {
'use strict';
if (window.__evPassee) return; window.__evPassee = 1;
var MOTIFS = ['Locataire absent / injoignable', 'Locataire hospitalisé', 'Refus d\'accès du locataire', 'Attente décision bailleur', 'Attente diag complémentaire', 'Double plafond découvert', 'Autre aléa client'];
var fr = function (s) { return s ? s.split('-').reverse().join('/') : ''; };
var jours = function (a, b) { return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5); };
var aujourdhui = function () { try { return today(); } catch (e) { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); } };
var esc_ = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var peut = function () { try { return typeof ME !== 'undefined' && ME && typeof can === 'function' && can('conducteur', 'chef', 'direction'); } catch (e) { return false; } };
var ugCourant = function () { var m = (location.hash || '').match(/^#\/logement\/(\w+)/); return m ? m[1] : null; };

function carte(ug) {
  var A = ((log(ug) || {}).arrets || []).filter(function (a) { return a.passee; });
  return '<div id="pp-box" style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--line,#ddd)">' +
    '<div class="row" style="align-items:center;gap:8px"><b class="grow">📅 Période passée (déjà terminée)</b>' +
    (peut() ? '<button type="button" class="btn sm sec" id="pp-ouvrir">＋ Déclarer une période passée</button>' : '') + '</div>' +
    '<div class="small mut" style="margin-top:4px">Pour retirer du délai des jours déjà écoulés où le chantier était bloqué côté client. Les tâches ne sont pas bloquées.</div>' +
    '<div id="pp-form"></div>' +
    (A.length ? '<table class="t small" style="margin-top:8px"><tr><th>Du</th><th>Au</th><th>Motif</th><th>Jours</th><th></th></tr>' + A.map(function (a) {
      return '<tr><td>' + fr(a.deb) + '</td><td>' + fr(a.fin) + '</td><td>' + esc_(a.motif) + (a.note ? '<div class="mut">' + esc_(a.note) + '</div>' : '') + '</td><td>' + jours(a.deb, a.fin) + '</td><td>' +
        (peut() ? '<button type="button" class="btn sm sec" data-ppdel="' + esc_(a.id) + '" title="Supprimer">🗑</button>' : '') + '</td></tr>';
    }).join('') + '</table>' : '') + '</div>';
}
function formulaire(ug) {
  var f = document.getElementById('pp-form'); if (!f) return;
  var t = aujourdhui();
  f.innerHTML = '<div style="border:1px solid var(--line,#ddd);border-radius:10px;padding:9px;margin-top:8px">' +
    '<div class="row"><div class="grow"><label>Du</label><input type="date" id="pp-deb" max="' + t + '"></div><div class="grow"><label>Au</label><input type="date" id="pp-fin" max="' + t + '"></div></div>' +
    '<label>Motif</label><select id="pp-mot">' + MOTIFS.map(function (m) { return '<option>' + esc_(m) + '</option>'; }).join('') + '</select>' +
    '<label>Justificatif (obligatoire)</label><input id="pp-note" placeholder="Ex. mail du bailleur du 03/10, locataire hospitalisé (fille au tél.)">' +
    '<div class="row" style="margin-top:8px"><button type="button" class="btn sm green" id="pp-ok">Enregistrer la période</button><button type="button" class="btn sm sec" id="pp-x">Annuler</button></div></div>';
  document.getElementById('pp-x').onclick = function () { f.innerHTML = ''; };
  document.getElementById('pp-ok').onclick = function () {
    var a = document.getElementById('pp-deb').value, b = document.getElementById('pp-fin').value, m = document.getElementById('pp-mot').value, n = document.getElementById('pp-note').value.trim();
    if (!a || !b) { alert('Indique la date de début et la date de fin.'); return; }
    if (n.length < 5) { alert('Précise la preuve (mail, appel, constat…) : sans justificatif, la période ne tiendra pas face au client.'); return; }
    if (b <= a) { alert('La date de fin doit être après la date de début.'); return; }
    if (b > aujourdhui()) { alert('Cette période n\'est pas terminée : utilise plutôt le bouton « ARRÊT » (arrêt en cours).'); return; }
    var L = (log(ug) || {}).arrets || [];
    if (L.some(function (x) { return x.deb < b && (x.fin || aujourdhui()) > a; }) && !confirm('Cette période chevauche un arrêt déjà déclaré. Les jours communs ne seront comptés qu\'une fois. Continuer ?')) return;
    if (!confirm('Retirer du délai la période du ' + fr(a) + ' au ' + fr(b) + ' (' + jours(a, b) + ' j) – « ' + m + ' » ?')) return;
    setLog(ug, { arrets: L.concat({ id: 'pp' + Date.now().toString(36), deb: a, fin: b, motif: m, note: n, passee: true, par: ME.id, ts: Date.now() }) });
    try { toast('📅 Période du ' + fr(a) + ' au ' + fr(b) + ' retirée du délai'); } catch (e) { }
    try { render(); } catch (e) { }
  };
}
function brancher() {
  var ug = ugCourant(); if (!ug || typeof log !== 'function') return;
  var h = [].slice.call(document.querySelectorAll('#app h3')).filter(function (x) { return /Arrêt de chantier/.test(x.textContent); })[0];
  if (!h) return;
  var c = h.closest('.card'); if (!c || c.querySelector('#pp-box')) return;
  c.insertAdjacentHTML('beforeend', carte(ug));
  var o = document.getElementById('pp-ouvrir'); if (o) o.onclick = function () { formulaire(ug); };
  [].slice.call(c.querySelectorAll('[data-ppdel]')).forEach(function (b) {
    b.onclick = function () {
      if (!confirm('Supprimer cette période passée ? Les jours seront de nouveau comptés dans le délai.')) return;
      var id = b.getAttribute('data-ppdel');
      setLog(ug, { arrets: ((log(ug) || {}).arrets || []).filter(function (x) { return x.id !== id; }) });
      try { toast('Période supprimée'); } catch (e) { }
      try { render(); } catch (e) { }
    };
  });
}
var t0 = null;
function planifier() { clearTimeout(t0); t0 = setTimeout(function () { try { brancher(); } catch (e) { console.warn('période passée', e); } }, 80); }
window.addEventListener('hashchange', planifier);
(function attendre() { var app = document.getElementById('app'); if (!app) return setTimeout(attendre, 500);
  new MutationObserver(function () { if (/^#\/logement\//.test(location.hash || '')) planifier(); }).observe(app, { childList: true }); planifier(); })();
window.EvoludPeriodePassee = { brancher: brancher };
})();

/* Évolud – 📄 dossier de neutralisation des pénalités + ✉️ mail de demande de diag complémentaire (v1.0) · fait par Saïd OUFQIR
 * 1) Fiche logement, carte « ⛔ Arrêt de chantier » : bouton « 📄 Dossier pénalités (PDF) ». Il assemble, pour le client :
 *    délais contractuels (finOf), jours de retard bruts / neutralisés / imputables et montants, périodes neutralisées
 *    (gelsOf : attente diag client, arrêts, périodes passées, absences / refus prouvés) avec leurs justificatifs et
 *    liens photo, puis ouvre l'impression (sur iPhone : « Enregistrer en PDF » ou partager).
 * 2) Carte « ☢️ Diag amiante » d'une VTE / d'un logement : quand un complément est nécessaire (ou le diag manque),
 *    bouton « ✉️ Mail de demande de diag » : mail prêt (UG, adresse, scénario, zones à sonder lues sur la carte).
 * Lecture seule : ne modifie aucune donnée.
 */
(function () {
'use strict';
if (window.__evDossier) return; window.__evDossier = 1;
var fr = function (s) { return s ? String(s).slice(0, 10).split('-').reverse().join('/') : '—'; };
var e_ = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var eur = function (n) { n = Math.round(+n || 0); return n.toLocaleString('fr-FR') + ' €'; };
var jours = function (a, b) { return Math.max(0, Math.round((new Date(String(b).slice(0, 10) + 'T12:00:00') - new Date(String(a).slice(0, 10) + 'T12:00:00')) / 864e5)); };
var peut = function () { try { return typeof ME !== 'undefined' && ME && typeof can === 'function' && can('conducteur', 'chef', 'direction'); } catch (e) { return false; } };
var ugDuHash = function () { var m = String(location.hash).match(/(?:^|[^\d])(\d{5,7})(?:[^\d]|$)/); return m ? m[1] : ''; };
var photoUrl = function (id) { try { var p = DB.photos[id]; return p && (p.url || p.folderUrl) || ''; } catch (e) { return ''; } };
var aujourdhui = function () { try { return today(); } catch (e) { return new Date().toISOString().slice(0, 10); } };

/* ---------- 1. dossier pénalités ---------- */
function justificatifs(ug) {
  var l = log(ug) || {}, J = [];
  if (l.dg && l.dg.dp) J.push({ deb: l.dg.dp, fin: l.dg.recu || aujourdhui(), motif: 'Attente diag complémentaire client', just: 'Diag complémentaire demandé le ' + fr(l.dg.dp) + (l.dg.recu ? ', reçu le ' + fr(l.dg.recu) : ', non reçu à ce jour'), lien: '' });
  (l.arrets || []).forEach(function (a) { J.push({ deb: a.deb, fin: a.fin || aujourdhui(), motif: (a.passee ? 'Période déclarée : ' : 'Arrêt de chantier : ') + (a.motif || ''), just: a.note || (a.fin ? '' : 'arrêt en cours'), lien: a.photo ? photoUrl(a.photo) : '' }); });
  var L = (l.journal || []).slice().sort(function (a, b) { return (a.date || '').localeCompare(b.date || ''); });
  L.forEach(function (e, i) {
    if (!(e.type === 'absent' || e.type === 'refus') || !e.preuve) return;
    var nx = L.slice(i + 1).filter(function (x) { return x.type === 'venu' || ((x.type === 'rdv2' || x.type === 'rdv1') && x.rdv && x.rdv > e.date); })[0];
    J.push({ deb: e.date, fin: nx ? (nx.rdv || nx.date) : aujourdhui(), motif: e.type === 'absent' ? 'Locataire absent le jour J' : 'Refus d\'accès du locataire', just: 'Constat du ' + fr(e.date) + (e.heure ? ' à ' + e.heure : '') + (e.note ? ' – ' + e.note : '') + ' (photo géolocalisée)', lien: photoUrl(e.preuve) });
  });
  return J.sort(function (a, b) { return String(a.deb).localeCompare(String(b.deb)); });
}
function html(ug) {
  var l = log(ug) || {}, f = {}, R = null;
  try { f = window.finOf ? finOf(ug) || {} : {}; } catch (e) { }
  try { R = window.EVO_RISQUE ? EVO_RISQUE(ug) : null; } catch (e) { }
  var J = justificatifs(ug), tot = J.reduce(function (s, x) { return s + jours(x.deb, x.fin); }, 0);
  var lignes = [
    ['Démarrage des travaux', f.limDem, f.deb, (f.jDem || 0) + (f.cDem || 0), f.cDem || 0, f.jDem || 0, f.penD],
    ['Durée des travaux (délai plafond)', f.limPlaf, f.deb ? (window.travDates ? '' : '') : '', (f.jPlaf || 0) + (f.cPlaf || 0), f.cPlaf || 0, f.jPlaf || 0, f.penP],
    ['Délai global (VTS)', f.limVTS, f.vts, (f.jGlob || 0) + (f.cGlob || 0), f.cGlob || 0, f.jGlob || 0, f.penG]
  ];
  var css = 'body{font:12px/1.45 -apple-system,Segoe UI,Arial,sans-serif;color:#1d2733;margin:24px}h1{font-size:18px;margin:0 0 4px}h2{font-size:14px;margin:18px 0 6px;color:#1f3a5f;border-bottom:2px solid #1f3a5f;padding-bottom:3px}' +
    'table{border-collapse:collapse;width:100%}th,td{border:1px solid #c9d1dc;padding:5px 6px;text-align:left;vertical-align:top}th{background:#eef1f5}.n{text-align:right;white-space:nowrap}.mut{color:#66717f}.tot{font-weight:700;background:#f6f8fb}a{color:#1c4d9b;word-break:break-all}@page{margin:14mm}';
  var h = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Dossier pénalités ' + e_(ug) + '</title><style>' + css + '</style></head><body>' +
    '<h1>Dossier de neutralisation des pénalités – UG ' + e_(ug) + '</h1>' +
    '<div class="mut">' + e_(l.a || '') + (l.v ? ', ' + e_(l.v) : '') + ' · scénario ' + e_(f.s || l.s || '?') + ' · établi le ' + fr(aujourdhui()) + (typeof ME !== 'undefined' && ME ? ' par ' + e_(ME.nom || '') : '') + ' – Bouygues Bâtiment Nord-Est</div>' +
    '<h2>1. Point de départ et délais contractuels</h2><table><tr><th>Départ retenu</th><td>' + e_(f.depart || ('VTE du ' + fr(f.vte))) + '</td></tr>' +
    '<tr><th>Démarrage limite</th><td>' + fr(f.limDem) + ' · démarrage réel : ' + fr(f.deb) + '</td></tr><tr><th>Fin des travaux limite</th><td>' + fr(f.limPlaf) + '</td></tr>' +
    '<tr><th>VTS limite</th><td>' + fr(f.limVTS) + ' · VTS : ' + fr(f.vts) + '</td></tr></table>' +
    '<h2>2. Retards : jours bruts, neutralisés et imputables</h2><table><tr><th>Délai</th><th>Limite</th><th class="n">Jours de dépassement</th><th class="n">Dont neutralisés (client / aléa)</th><th class="n">Jours imputables</th><th class="n">Pénalité imputable</th></tr>' +
    lignes.map(function (x) { return '<tr><td>' + x[0] + '</td><td>' + fr(x[1]) + '</td><td class="n">' + x[3] + ' j</td><td class="n">' + x[4] + ' j</td><td class="n">' + x[5] + ' j</td><td class="n">' + eur(x[6]) + '</td></tr>'; }).join('') +
    '<tr class="tot"><td colspan="5">Montant des pénalités à neutraliser (jours non imputables à Bouygues)</td><td class="n">' + eur(f.penC) + '</td></tr></table>' +
    '<h2>3. Périodes neutralisées et justificatifs (' + J.length + ' période(s), ' + tot + ' j au total avant fusion des chevauchements)</h2>' +
    (J.length ? '<table><tr><th>Du</th><th>Au</th><th class="n">Jours</th><th>Motif</th><th>Justificatif</th></tr>' + J.map(function (x) {
      return '<tr><td>' + fr(x.deb) + '</td><td>' + fr(x.fin) + '</td><td class="n">' + jours(x.deb, x.fin) + '</td><td>' + e_(x.motif) + '</td><td>' + e_(x.just || '') + (x.lien ? '<br><a href="' + e_(x.lien) + '">' + e_(x.lien) + '</a>' : '') + '</td></tr>';
    }).join('') + '</table>' : '<div class="mut">Aucune période neutralisée enregistrée pour ce logement.</div>') +
    '<h2>4. Échanges avec le locataire</h2>' + journalHtml(l) +
    '<div class="mut" style="margin-top:22px">Les jours d\'une période sont comptés une seule fois quand plusieurs périodes se chevauchent. Document généré par Évolud Chantier – fait par Saïd OUFQIR.</div></body></html>';
  return h;
}
function journalHtml(l) {
  var L = (l.journal || []).slice().sort(function (a, b) { return (a.date || '').localeCompare(b.date || ''); });
  var T = { appel: 'Appel', sms: 'SMS', rdv1: 'RDV 1 (VT)', rdv2: 'RDV 2 (travaux)', absent: 'Absent le jour J', refus: 'Refus d\'accès', venu: 'RDV honoré' };
  if (!L.length) return '<div class="mut">Aucun échange tracé.</div>';
  return '<table><tr><th>Date</th><th>Événement</th><th>Résultat / note</th><th>Preuve</th></tr>' + L.map(function (e) {
    var u = e.preuve ? photoUrl(e.preuve) : '';
    return '<tr><td>' + fr(e.date) + ' ' + e_(e.heure || '') + '</td><td>' + e_(T[e.type] || e.type) + (e.rdv ? ' → ' + fr(e.rdv) : '') + '</td><td>' + e_(e.res || '') + (e.note ? ' – ' + e_(e.note) : '') + '</td><td>' + (u ? '<a href="' + e_(u) + '">photo</a>' : (e.preuve ? 'photo (sur le téléphone)' : '')) + '</td></tr>';
  }).join('') + '</table>';
}
function imprimer(ug) {
  var h = html(ug), fr_ = document.getElementById('evDossierFrame');
  if (fr_) fr_.remove();
  fr_ = document.createElement('iframe'); fr_.id = 'evDossierFrame';
  fr_.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(fr_);
  var d = fr_.contentWindow.document; d.open(); d.write(h); d.close();
  setTimeout(function () { try { fr_.contentWindow.focus(); fr_.contentWindow.print(); } catch (e) { var w = window.open('', '_blank'); if (w) { w.document.write(h); w.document.close(); w.print(); } } }, 300);
}
function brancherDossier() {
  if (!/^#\/logement\//.test(location.hash || '') || !peut()) return;
  var ug = ugDuHash(); if (!ug) return;
  var h = [].slice.call(document.querySelectorAll('#app h3')).filter(function (x) { return /Arrêt de chantier/.test(x.textContent); })[0];
  var c = h && h.closest('.card'); if (!c || c.querySelector('#evDossierBtn')) return;
  c.insertAdjacentHTML('beforeend', '<div style="margin-top:10px"><button type="button" class="btn sm" id="evDossierBtn">📄 Dossier pénalités (PDF)</button>' +
    '<div class="small mut" style="margin-top:4px">Délais, jours neutralisés, justificatifs et preuves, prêts à envoyer au client pour faire retirer les pénalités qui ne sont pas de notre fait.</div></div>');
  document.getElementById('evDossierBtn').onclick = function () { imprimer(ug); };
}

/* ---------- 2. mail de demande de diag complémentaire ---------- */
function brancherMail() {
  var c = document.getElementById('dgaC'); if (!c || c.querySelector('#evMailDiag')) return;
  var t = c.textContent || '', manque = /DIAG MANQUANT|Aucun diag amiante/.test(t), compl = /Diag complémentaire : OUI|Complément à vérifier/.test(t);
  if (!manque && !compl) return;
  var ug = ugDuHash(); if (!ug) return;
  var items = [];
  [].slice.call(c.querySelectorAll('b')).forEach(function (b) { if (/à faire sonder/.test(b.textContent)) { var ul = b.parentNode.querySelector('ul'); if (ul) items = [].slice.call(ul.querySelectorAll('li')).map(function (li) { return li.textContent.trim(); }); } });
  var l = {}; try { l = log(ug) || {}; } catch (e) { }
  var sc = ''; try { sc = (window.finOf && finOf(ug) || {}).s || l.s || ''; } catch (e) { }
  var tv = ''; var m = t.match(/Analyse faite selon : [^→]*→\s*([^\n]*?)(Diag complémentaire|Amiante :|Impact|📄|$)/); if (m) tv = m[1].trim();
  var objet = (manque ? 'Demande de repérage amiante avant travaux' : 'Demande de diag amiante complémentaire') + ' – UG ' + ug + (l.a ? ' – ' + l.a : '');
  var corps = 'Bonjour,\n\n' + (manque ? 'Aucun repérage amiante avant travaux n\'est disponible pour le logement ci-dessous. Merci de réaliser un diagnostic complet.' :
    'Après analyse du rapport amiante au regard des travaux prévus, le repérage du logement ci-dessous est à compléter.') +
    '\n\nUG ' + ug + (l.a ? ' – ' + l.a : '') + (l.v ? ', ' + l.v : '') + (sc ? '\nScénario : ' + sc : '') + (tv ? '\nTravaux prévus : ' + tv : '') +
    (items.length ? '\n\nZones à sonder :\n- ' + items.join('\n- ') : '') +
    '\n\nMerci de nous indiquer vos disponibilités et de nous transmettre le rapport dès qu\'il est prêt, afin de lancer les travaux.\n\nCordialement,\n\n' + (typeof ME !== 'undefined' && ME && ME.nom ? ME.nom : '') + '\nBouygues Bâtiment Nord-Est';
  var zone = c.querySelector('[data-dga="msg"]') || c;
  zone.insertAdjacentHTML('beforebegin', '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap"><a class="btn sm" id="evMailDiag" href="mailto:?subject=' + encodeURIComponent(objet) + '&body=' + encodeURIComponent(corps) + '">✉️ Mail de demande de diag</a>' +
    '<button type="button" class="btn sm sec" id="evMailCopie">📋 Copier le texte</button></div>');
  document.getElementById('evMailCopie').onclick = function () {
    var txt = 'Objet : ' + objet + '\n\n' + corps;
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { try { toast('Texte du mail copié'); } catch (e) { } }, function () { prompt('Copie ce texte :', txt); });
  };
}
var t0 = null;
function planifier() { clearTimeout(t0); t0 = setTimeout(function () { try { brancherDossier(); } catch (e) { console.warn('dossier pénalités', e); } try { brancherMail(); } catch (e) { console.warn('mail diag', e); } }, 120); }
window.addEventListener('hashchange', planifier);
(function attendre() { var app = document.getElementById('app'); if (!app) return setTimeout(attendre, 500);
  new MutationObserver(function () { if (/logement|vte|visite/i.test(location.hash || '')) planifier(); }).observe(app, { childList: true, subtree: true }); planifier(); })();
window.EvoludDossier = { html: html, imprimer: imprimer, justificatifs: justificatifs };
})();

/* Évolud – 💶 facturation du mois (à la VTS) (v1.0) · fait par Saïd OUFQIR
 * Règle donnée par Saïd : un logement est facturé quand sa VTS est faite.
 * Écran #/facturation (lien dans le Cockpit) : pour le mois choisi, les logements dont la VTS tombe dans le mois
 * (faites et programmées), avec le montant de commande (finOf : mt + sa source), les pénalités imputables à date
 * (finOf.pen) et le net. Calcul par paquets (l'écran reste fluide). Export Excel. Lecture seule.
 */
(function () {
'use strict';
if (window.__evFact) return; window.__evFact = 1;
var fr = function (s) { return s ? String(s).slice(0, 10).split('-').reverse().join('/') : ''; };
var e_ = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var eur = function (n) { return Math.round(+n || 0).toLocaleString('fr-FR') + ' €'; };
var auj = function () { try { return today(); } catch (e) { return new Date().toISOString().slice(0, 10); } };
var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
var nomMois = function (m) { var p = m.split('-'); return MOIS[+p[1] - 1] + ' ' + p[0]; };
var decal = function (m, k) { var p = m.split('-').map(Number), d = new Date(p[0], p[1] - 1 + k, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
var annule = function (ug) { try { var X = window.EVO_XLD && EVO_XLD.D && EVO_XLD.D[ug]; if (X && /^annul/i.test(String(X[0] || ''))) return true; var l = log(ug) || {}; return /annul/i.test(String(l.statutApp || l.st || '')); } catch (e) { return false; } };
var cache = { t: 0, L: null }, enCalcul = false, moisVu = null;

function tousUgs() {
  var s = {};
  try { (SEED.logements || []).forEach(function (x) { s[x.ug] = 1; }); } catch (e) { }
  try { Object.keys(DB.logements || {}).forEach(function (u) { s[u] = 1; }); } catch (e) { }
  return Object.keys(s).filter(function (u) { try { return (typeof inCh !== 'function' || inCh(u)) && !annule(u); } catch (e) { return true; } });
}
function calculer(fini) {
  if (enCalcul) return; enCalcul = true;
  var U = tousUgs(), i = 0, L = [];
  (function paquet() {
    var fin = Math.min(i + 25, U.length);
    for (; i < fin; i++) {
      var ug = U[i];
      try { var f = finOf(ug) || {}; if (!f.vts) continue; var l = log(ug) || {};
        L.push({ ug: ug, a: l.a || '', v: l.v || '', vts: String(f.vts).slice(0, 10), mt: +f.mt || 0, src: f.src || '', pen: +f.pen || 0, att: +f.att || 0, s: f.s || l.s || '' });
      } catch (e) { }
    }
    if (i < U.length) return setTimeout(paquet, 0);
    cache = { t: Date.now(), L: L }; enCalcul = false; if (fini) fini();
  })();
}
function lignesDuMois(m) { return (cache.L || []).filter(function (x) { return x.vts.slice(0, 7) === m; }).sort(function (a, b) { return a.vts.localeCompare(b.vts) || a.ug.localeCompare(b.ug); }); }
function ecran() {
  if (typeof ME === 'undefined' || !ME || (typeof can === 'function' && !can('conducteur', 'chef', 'direction'))) { try { go('#/home'); } catch (e) { } return; }
  try { title('💶 Facturation'); } catch (e) { }
  var m = moisVu || auj().slice(0, 7), app = document.getElementById('app');
  if (!cache.L || Date.now() - cache.t > 300000) {
    app.innerHTML = '<div class="card"><h3>💶 Facturation – ' + e_(nomMois(m)) + '</h3><div class="mut small">Calcul en cours sur tous les logements…</div></div>';
    calculer(function () { if (/^#\/facturation/.test(location.hash)) ecran(); });
    return;
  }
  var A = lignesDuMois(m), t = auj(), faites = A.filter(function (x) { return x.vts <= t; }), prog = A.filter(function (x) { return x.vts > t; });
  var som = function (X, k) { return X.reduce(function (s, x) { return s + (x[k] || 0); }, 0); };
  var tab = function (X, titre) {
    if (!X.length) return '<div class="card"><h3>' + titre + '</h3><div class="mut small">Aucun logement.</div></div>';
    return '<div class="card"><h3>' + titre + ' (' + X.length + ')</h3><div style="overflow:auto"><table class="t small"><tr><th>UG</th><th>Adresse</th><th>VTS</th><th>Sc.</th><th style="text-align:right">Commande</th><th style="text-align:right">Pénalités</th><th style="text-align:right">Net</th></tr>' +
      X.map(function (x) { return '<tr><td><a href="#/logement/' + e_(x.ug) + '">' + e_(x.ug) + '</a></td><td>' + e_(x.a) + '</td><td>' + fr(x.vts) + '</td><td>' + e_(x.s) + '</td><td style="text-align:right;white-space:nowrap">' + eur(x.mt) + (/commande/.test(x.src) ? '' : '<div class="mut">' + e_(x.src) + '</div>') + '</td><td style="text-align:right;white-space:nowrap">' + (x.pen ? '<span style="color:#C00000">− ' + eur(x.pen) + '</span>' : '0 €') + '</td><td style="text-align:right;white-space:nowrap"><b>' + eur(x.mt - x.pen) + '</b></td></tr>'; }).join('') +
      '<tr><td colspan="4"><b>Total</b></td><td style="text-align:right;white-space:nowrap"><b>' + eur(som(X, 'mt')) + '</b></td><td style="text-align:right;white-space:nowrap">− ' + eur(som(X, 'pen')) + '</td><td style="text-align:right;white-space:nowrap"><b>' + eur(som(X, 'mt') - som(X, 'pen')) + '</b></td></tr></table></div></div>';
  };
  var estim = A.filter(function (x) { return !/commande/.test(x.src); }).length;
  app.innerHTML = '<div class="card"><div class="row" style="display:flex;align-items:center;gap:8px"><button class="btn sm sec" id="fcP">◀</button><h3 class="grow" style="margin:0;flex:1;text-align:center">💶 ' + e_(nomMois(m)) + '</h3><button class="btn sm sec" id="fcN">▶</button></div>' +
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">' +
    '<div><div class="mut small">VTS faites – à facturer</div><div style="font-size:22px;font-weight:800">' + eur(som(faites, 'mt') - som(faites, 'pen')) + '</div><div class="mut small">' + faites.length + ' logement(s)</div></div>' +
    '<div><div class="mut small">VTS programmées ce mois</div><div style="font-size:22px;font-weight:800">' + eur(som(prog, 'mt') - som(prog, 'pen')) + '</div><div class="mut small">' + prog.length + ' logement(s)</div></div></div>' +
    '<div class="small mut" style="margin-top:8px">Règle : un logement est facturé à sa VTS. Montant = commande Gamma (ou estimation si la commande n\'est pas connue' + (estim ? ' : ' + estim + ' logement(s) estimé(s)' : '') + ') moins les pénalités imputables calculées à date.</div>' +
    '<div class="row" style="margin-top:8px"><button class="btn sm" id="fcX">⬇️ Excel du mois</button></div></div>' +
    tab(faites, '✅ VTS faites') + tab(prog, '📅 VTS programmées');
  document.getElementById('fcP').onclick = function () { moisVu = decal(m, -1); ecran(); };
  document.getElementById('fcN').onclick = function () { moisVu = decal(m, 1); ecran(); };
  document.getElementById('fcX').onclick = function () {
    var H = ['UG', 'Adresse', 'Ville', 'Date VTS', 'Statut', 'Scénario', 'Montant commande', 'Source du montant', 'Pénalités imputables', 'Net à facturer'];
    var rows = A.map(function (x) { return [x.ug, x.a, x.v, fr(x.vts), x.vts <= t ? 'VTS faite' : 'VTS programmée', x.s, Math.round(x.mt), x.src, Math.round(x.pen), Math.round(x.mt - x.pen)]; });
    rows.push(['TOTAL', '', '', '', '', '', Math.round(som(A, 'mt')), '', Math.round(som(A, 'pen')), Math.round(som(A, 'mt') - som(A, 'pen'))]);
    var nom = 'Evolud_facturation_' + m + '.xlsx';
    try { if (typeof xlsx === 'function' && typeof download === 'function') return download(xlsx([{ name: 'Facturation ' + m, rows: [H].concat(rows), widths: [9, 28, 18, 11, 15, 9, 14, 18, 14, 14] }]), nom); } catch (e) { }
    var csv = [H].concat(rows).map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = nom.replace('.xlsx', '.csv'); document.body.appendChild(a); a.click(); a.remove();
  };
}
function brancher() { try { if (typeof routes === 'undefined') return false; routes.facturation = ecran; return true; } catch (e) { return false; } }
(function essai(n) { if (!brancher() && n < 40) setTimeout(function () { essai(n + 1); }, 250); })(0);
// lien dans le Cockpit
function lienCockpit() {
  if (!/^#\/(cockpit|tdb)/.test(location.hash || '')) return;
  var t = document.querySelector('#app .tdb'); if (!t || t.querySelector('#fcLien')) return;
  t.insertAdjacentHTML('beforeend', '<a class="tdb-g" id="fcLien" href="#/facturation" style="display:block;text-decoration:none;color:inherit"><div class="tdb-l">Facturation à la VTS</div><div class="n" style="font-size:18px">💶 Ouvrir la facturation du mois</div></a>');
}
var t0 = null;
window.addEventListener('hashchange', function () { clearTimeout(t0); t0 = setTimeout(lienCockpit, 200); });
(function attendre() { var app = document.getElementById('app'); if (!app) return setTimeout(attendre, 500);
  new MutationObserver(function () { if (/^#\/(cockpit|tdb)/.test(location.hash || '')) { clearTimeout(t0); t0 = setTimeout(lienCockpit, 150); } }).observe(app, { childList: true }); })();
window.EvoludFacturation = { ecran: ecran, calculer: calculer, mois: lignesDuMois };
})();

/* Évolud – 📋 avancement du programme, calé sur le planning d'Alexandre (v1.0) · fait par Saïd OUFQIR
 * Saïd : « le nombre de logements est bien celui mis par Alexandre, cale-toi sur ses chiffres ».
 * Bloc en haut du Cockpit : mêmes catégories que l'onglet « Tableau de bord » du planning Excel, calculées
 * sur le planning partagé (EVO_XLD : A = annulés, D = commande initiale, N = logements complémentaires NEW),
 * colonne « Statut logement » : commande = tous les logements non annulés (un UG en double dans l'Excel n'est compté qu'une fois) ; VTS (SR / AR / programmé) ; VTE (MOE) ;
 * bloqués ; demande amiante (DIAG INI + DIAG COMPL) ; en travaux. Statuts inconnus et logements suivis dans l'appli
 * mais absents du planning sont signalés. Lecture seule.
 */
(function () {
'use strict';
if (window.__evProg) return; window.__evProg = 1;
var nb = function (n) { return (+n || 0).toLocaleString('fr-FR'); };
function compter() {
  var X = window.EVO_XLD || {}, D = X.D || {}, N = X.N || {}, A = X.A || [];
  var c = { cmd: 0, annul: A.length, vtsSR: 0, vtsAR: 0, vtsProg: 0, vte: 0, bloq: 0, ini: 0, compl: 0, trav: 0, autres: {}, nNew: 0 };
  var statut = function (s) {
    s = String(s || '').trim(); var n = s.toLowerCase(); c.cmd++;
    if (/^vts\s*sr/.test(n)) c.vtsSR++; else if (/^vts\s*ar/.test(n)) c.vtsAR++; else if (/^vts\s*progr/.test(n)) c.vtsProg++;
    else if (/^moe/.test(n)) c.vte++; else if (/^bloquant/.test(n)) c.bloq++; else if (/^diag\s*ini/.test(n)) c.ini++;
    else if (/^diag\s*compl/.test(n)) c.compl++; else if (/^travaux/.test(n)) c.trav++; else c.autres[s || '(vide)'] = (c.autres[s || '(vide)'] || 0) + 1;
  };
  Object.keys(D).forEach(function (u) { statut((D[u] || [])[0]); });
  Object.keys(N).forEach(function (u) { c.nNew++; statut((N[u] || [])[1]); });
  c.vts = c.vtsSR + c.vtsAR + c.vtsProg; c.amiante = c.ini + c.compl;
  // logements suivis dans l'appli mais absents du planning
  var P = {}; Object.keys(D).concat(Object.keys(N), A).forEach(function (u) { P[u] = 1; });
  var hors = [];
  try { var U = {}; (SEED.logements || []).forEach(function (x) { U[x.ug] = 1; }); Object.keys((typeof DB !== 'undefined' && DB.logements) || {}).forEach(function (u) { U[u] = 1; });
    Object.keys(U).forEach(function (u) { if (P[u]) return; try { if (typeof inCh === 'function' && !inCh(u)) return; } catch (e) { } hors.push(u); }); } catch (e) { }
  c.hors = hors; c.le = (X.R && X.R.le) || ''; c.nom = (window.__xldSrc && window.__xldSrc.nom) || '';
  return c;
}
function bloc() {
  var c = compter(); if (!c.cmd) return '';
  var tot = c.vts + c.vte + c.bloq + c.amiante + c.trav, nAutres = Object.keys(c.autres).reduce(function (s, k) { return s + c.autres[k]; }, 0);
  var seg = [['VTS', c.vts, '#5b8c3a'], ['VTE', c.vte, '#3f7fbf'], ['Bloqués', c.bloq, '#6b5ca5'], ['Amiante', c.amiante, '#8e2a2a'], ['Travaux', c.trav, '#c98a1b']];
  var pct = function (n) { return c.cmd ? Math.round(n / c.cmd * 100) : 0; };
  var lig = function (l, n, d) { return '<div class="tdb-r"><span>' + l + (d ? ' <span style="opacity:.7;font-size:12px">' + d + '</span>' : '') + '</span><b>' + nb(n) + '</b></div>'; };
  return '<div class="tdb-g" id="prgBloc"><h3>Programme – ' + nb(c.cmd) + ' logements en commande</h3>' +
    '<div style="display:flex;height:22px;border-radius:6px;overflow:hidden;margin:6px 0 8px" role="img" aria-label="Répartition des logements par étape">' +
    seg.map(function (s) { return s[1] ? '<div title="' + s[0] + ' ' + s[1] + '" style="flex:' + s[1] + ';background:' + s[2] + ';color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;min-width:16px">' + s[1] + '</div>' : ''; }).join('') + '</div>' +
    lig('VTS', c.vts, c.vtsSR + ' sans réserve · ' + c.vtsAR + ' avec réserves · ' + c.vtsProg + ' programmées') +
    lig('VTE faite (MOE)', c.vte, pct(c.vte) + ' %') + lig('Bloqués', c.bloq, 'VTE faite, travaux suspendus') +
    lig('Demande amiante', c.amiante, c.ini + ' initiales · ' + c.compl + ' complémentaires') + lig('En travaux', c.trav, '') +
    lig('Annulés (hors commande)', c.annul, '') + lig('dont logements complémentaires (NEW)', c.nNew, '') +
    (tot !== c.cmd || nAutres ? '<div class="tdb-l" style="margin-top:6px;color:#ffd7a8">⚠️ ' + nAutres + ' logement(s) avec un statut inconnu : ' + Object.keys(c.autres).map(function (k) { return k + ' (' + c.autres[k] + ')'; }).join(', ') + '</div>' : '<div class="tdb-l" style="margin-top:6px">✔ Toutes les catégories font bien ' + nb(c.cmd) + ' logements.</div>') +
    '<div class="tdb-l" style="margin-top:4px">Source : planning Excel' + (c.nom ? ' « ' + c.nom + ' »' : '') + (c.le ? ' importé le ' + String(c.le).slice(0, 10).split('-').reverse().join('/') : '') + ' – colonne « Statut logement », comme le tableau de bord d\'Alexandre.</div></div>';
}
function poser() {
  if (!/^#\/(cockpit|tdb)/.test(location.hash || '')) return;
  var t = document.querySelector('#app .tdb'); if (!t || t.querySelector('#prgBloc')) return;
  var h = bloc(); if (!h) return;
  var tete = t.querySelector('.tdb-h'); if (tete) tete.insertAdjacentHTML('afterend', h); else t.insertAdjacentHTML('afterbegin', h);
}
var t0 = null;
window.addEventListener('hashchange', function () { clearTimeout(t0); t0 = setTimeout(poser, 200); });
(function attendre() { var app = document.getElementById('app'); if (!app) return setTimeout(attendre, 500);
  new MutationObserver(function () { if (/^#\/(cockpit|tdb)/.test(location.hash || '')) { clearTimeout(t0); t0 = setTimeout(poser, 150); } }).observe(app, { childList: true }); })();
window.EvoludProgramme = { compter: compter };
})();

/* Évolud – 📈 gain des VTE : budget cible / bon de commande (v1.0) · fait par Saïd OUFQIR
 * Saïd : « savoir à quel stade nous en sommes financièrement d'après toutes les VTE faites : le réel et le bon de
 * commande, le gain, tout ce qui est en vert ». Même règle que Gamma (« Delta budget – total », vert si ≥ 0) :
 *   gain = budget cible de l'UG − total du bon de commande.
 * Les forfaits Gamma par scénario sont gonflés (jamais obtenus) : la référence est la médiane des bons de commande
 *   réellement obtenus pour le même scénario final (log.s). Gain = bon de commande de la VTE − référence réaliste :
 *   vert = la VTE a rapporté plus qu'un logement habituel du même scénario.
 * Bon de commande : total Gamma relevé (log.bdc.tot), sinon la commande validée (EVOLUD_MT.ug[ug].m).
 * Écran #/gain (lien dans le Cockpit) : période (30 j, 3 mois, depuis le début), totaux, gains en vert, pertes en rouge,
 * détail par mois de VTE et par logement, export Excel. Hors logements annulés. Lecture seule.
 */
(function () {
'use strict';
if (window.__evGain) return; window.__evGain = 1;
var fr = function (s) { return s ? String(s).slice(0, 10).split('-').reverse().join('/') : ''; };
var e_ = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var eur = function (n) { return Math.round(+n || 0).toLocaleString('fr-FR') + ' €'; };
var sg = function (n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + eur(Math.abs(n)); };
var auj = function () { try { return today(); } catch (e) { return new Date().toISOString().slice(0, 10); } };
var moins = function (d, j) { var x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() - j); return x.toISOString().slice(0, 10); };
var MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
var num = function (v) { if (v === '' || v == null) return null; var n = +String(v).replace(/\s/g, '').replace(',', '.'); return isNaN(n) ? null : n; };
var periode = '90';
function annule(ug) { try { if ((window.EVO_XLD && EVO_XLD.A || []).indexOf(ug) >= 0) return true; var D = window.EVO_XLD && EVO_XLD.D && EVO_XLD.D[ug]; if (D && /^annul/i.test(String(D[0] || ''))) return true; } catch (e) { } return false; }
function dateVTE(ug) {
  try { var v = typeof vteOf === 'function' ? vteOf(ug) : null; if (v && v.date && !v.deleted) return String(v.date).slice(0, 10); } catch (e) { }
  try { var l = log(ug) || {}; if (l.vte) return String(l.vte).slice(0, 10); } catch (e) { }
  try { var N = window.EVO_XLD && EVO_XLD.N && EVO_XLD.N[ug]; if (N && N[0]) return String(N[0]).slice(0, 10); } catch (e) { }
  return '';
}
// Référence réaliste par scénario : les forfaits Gamma sont gonflés (Saïd : « on n'a jamais eu ces montants »).
// On prend la MÉDIANE des bons de commande réellement obtenus pour le même scénario (au moins 5 logements),
// sinon le forfait × le ratio global commandes / forfaits constaté sur tout le chantier.
function commande(ug, M) { var l = log(ug) || {}, b = l.bdc || {}, g = (M.ug || {})[ug] || {}; var t = num(b.tot), src = 'bon de commande Gamma'; if (t === null && num(g.m) !== null) { t = num(g.m); src = 'commande validée'; } return [t, src]; }
function references(U, M) {
  var P = {}, sf = 0, sc = 0;
  U.forEach(function (ug) { var l = log(ug) || {}, s = +l.s || 0, c = commande(ug, M)[0]; if (!s || c === null || c <= 0) return; (P[s] = P[s] || []).push(c); if (M.sc && M.sc[s]) { sf += +M.sc[s]; sc += c; } });
  var ratio = sf ? sc / sf : 1, R = {};
  Object.keys(M.sc || {}).concat(Object.keys(P)).forEach(function (s) {
    var X = (P[s] || []).slice().sort(function (a, b) { return a - b; });
    if (X.length >= 5) { var m = X.length >> 1; R[s] = { v: X.length % 2 ? X[m] : (X[m - 1] + X[m]) / 2, n: X.length, src: 'médiane de ' + X.length + ' commandes du scénario ' + s }; }
    else if (M.sc && M.sc[s]) R[s] = { v: +M.sc[s] * ratio, n: X.length, src: 'forfait × ' + Math.round(ratio * 100) + ' % (ratio constaté)' };
  });
  return { R: R, ratio: ratio };
}
var refsCache = null;
function lignes() {
  var M = window.EVOLUD_MT || { sc: {}, ug: {} }, U = {}, out = [];
  try { (SEED.logements || []).forEach(function (x) { U[x.ug] = 1; }); } catch (e) { }
  try { Object.keys(DB.logements || {}).forEach(function (u) { U[u] = 1; }); } catch (e) { }
  var L = Object.keys(U).filter(function (ug) { try { if (typeof inCh === 'function' && !inCh(ug)) return false; } catch (e) { } return !annule(ug); });
  var RF = references(L, M); refsCache = RF;
  L.forEach(function (ug) {
    var d = dateVTE(ug); if (!d || d > auj()) return;
    var l = log(ug) || {}, s = +l.s || 0, s0 = +l.s0 || s, cm = commande(ug, M), tot = cm[0], r = RF.R[s] || null;
    var ref = r ? r.v : null;
    out.push({ ug: ug, a: l.a || '', v: l.v || '', d: d, s: s, s0: s0, bud: ref, srcB: r ? r.src : 'scénario inconnu', forf: (M.sc && M.sc[s]) ? +M.sc[s] : null, tot: tot, srcC: cm[1], delta: (ref !== null && tot !== null) ? tot - ref : null });
  });
  return out.sort(function (a, b) { return b.d.localeCompare(a.d) || a.ug.localeCompare(b.ug); });
}
function ecran() {
  if (typeof ME === 'undefined' || !ME || (typeof can === 'function' && !can('conducteur', 'chef', 'direction'))) { try { go('#/home'); } catch (e) { } return; }
  try { title('📈 Gain des VTE'); } catch (e) { }
  var T = lignes(), t = auj(), deb = periode === 'tout' ? '' : moins(t, +periode);
  var P = T.filter(function (x) { return !deb || x.d >= deb; }), C = P.filter(function (x) { return x.delta !== null; }), sans = P.length - C.length;
  var som = function (X, f) { return X.reduce(function (s, x) { return s + (f(x) || 0); }, 0); };
  var gain = som(C, function (x) { return x.delta > 0 ? x.delta : 0; }), perte = som(C, function (x) { return x.delta < 0 ? -x.delta : 0; });
  var bud = som(C, function (x) { return x.bud; }), tot = som(C, function (x) { return x.tot; }), net = tot - bud;
  var nG = C.filter(function (x) { return x.delta > 0; }).length, nP = C.filter(function (x) { return x.delta < 0; }).length;
  var parMois = {}; C.forEach(function (x) { var k = x.d.slice(0, 7); var o = parMois[k] = parMois[k] || { n: 0, bud: 0, tot: 0 }; o.n++; o.bud += x.bud; o.tot += x.tot; });
  var vert = 'var(--green,#2e7d32)', rouge = 'var(--red,#C00000)';
  var btn = function (k, l) { return '<button class="btn sm ' + (periode === k ? '' : 'sec') + '" data-gp="' + k + '">' + l + '</button>'; };
  var h = '<div class="card"><h3>📈 Gain des VTE : bon de commande − commande habituelle du scénario</h3>' +
    '<div class="row" style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0">' + btn('30', '30 jours') + btn('90', '3 mois') + btn('tout', 'Depuis le début') + '</div>' +
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:6px">' +
    '<div><div class="mut small">Gain net</div><div style="font-size:24px;font-weight:800;color:' + (net >= 0 ? vert : rouge) + '">' + sg(net) + '</div><div class="mut small">' + (bud ? (net >= 0 ? '+' : '') + Math.round(net / bud * 1000) / 10 : 0) + ' % par rapport à l\'habituel</div></div>' +
    '<div><div class="mut small">VTE avec bon de commande</div><div style="font-size:24px;font-weight:800">' + C.length + '</div><div class="mut small">' + (sans ? sans + ' VTE sans commande connue' : 'toutes ont un montant') + '</div></div>' +
    '<div><div class="mut small">En vert (mieux que d\'habitude)</div><div style="font-size:18px;font-weight:800;color:' + vert + '">' + sg(gain) + '</div><div class="mut small">' + nG + ' logement(s)</div></div>' +
    '<div><div class="mut small">En rouge (moins que d\'habitude)</div><div style="font-size:18px;font-weight:800;color:' + rouge + '">' + (perte ? '−' + eur(perte) : '0 €') + '</div><div class="mut small">' + nP + ' logement(s)</div></div></div>' +
    '<div class="small" style="margin-top:8px">Bons de commande obtenus : <b>' + eur(tot) + '</b> · Référence habituelle : <b>' + eur(bud) + '</b>' + (refsCache ? ' · ratio réel commandes / forfaits Gamma : <b>' + Math.round(refsCache.ratio * 100) + ' %</b>' : '') + '</div>' +
    '<div class="small mut" style="margin-top:4px">Les forfaits Gamma par scénario sont gonflés : la référence est la commande habituellement obtenue pour le même scénario final (médiane des bons de commande réels). Vert = la VTE a rapporté plus que d\'habitude, rouge = moins. Scénario initial entre parenthèses s\'il a changé.</div>' +
    '<div class="row" style="margin-top:8px"><button class="btn sm" id="gnX">⬇️ Excel</button></div></div>';
  var mk = Object.keys(parMois).sort().reverse();
  if (mk.length) h += '<div class="card"><h3>Par mois de VTE</h3><table class="t small"><tr><th>Mois</th><th>VTE</th><th style="text-align:right">Habituel</th><th style="text-align:right">Commandé</th><th style="text-align:right">Gain</th></tr>' +
    mk.map(function (k) { var o = parMois[k], d = o.tot - o.bud; return '<tr><td>' + MOIS[+k.slice(5) - 1] + ' ' + k.slice(0, 4) + '</td><td>' + o.n + '</td><td style="text-align:right;white-space:nowrap">' + eur(o.bud) + '</td><td style="text-align:right;white-space:nowrap">' + eur(o.tot) + '</td><td style="text-align:right;white-space:nowrap;font-weight:700;color:' + (d >= 0 ? vert : rouge) + '">' + sg(d) + '</td></tr>'; }).join('') + '</table></div>';
  h += '<div class="card"><h3>Par logement (' + P.length + ')</h3><div style="overflow:auto"><table class="t small"><tr><th>UG</th><th>VTE</th><th>Sc.</th><th style="text-align:right">Commande</th><th style="text-align:right">Habituel</th><th style="text-align:right">Gain</th></tr>' +
    P.map(function (x) { return '<tr><td><a href="#/logement/' + e_(x.ug) + '">' + e_(x.ug) + '</a><div class="mut">' + e_(x.a) + '</div></td><td>' + fr(x.d) + '</td><td>' + (x.s || '') + (x.s0 && x.s0 !== x.s ? ' <span class="mut">(' + x.s0 + ')</span>' : '') + '</td><td style="text-align:right;white-space:nowrap">' + (x.tot !== null ? eur(x.tot) : '<span class="mut">à relever</span>') + '</td><td style="text-align:right;white-space:nowrap">' + (x.bud !== null ? eur(x.bud) : '–') + '</td><td style="text-align:right;white-space:nowrap;font-weight:700;color:' + (x.delta === null ? 'inherit' : x.delta >= 0 ? vert : rouge) + '">' + (x.delta === null ? '–' : sg(x.delta)) + '</td></tr>'; }).join('') + '</table></div></div>';
  document.getElementById('app').innerHTML = h;
  [].slice.call(document.querySelectorAll('[data-gp]')).forEach(function (b) { b.onclick = function () { periode = b.getAttribute('data-gp'); ecran(); }; });
  document.getElementById('gnX').onclick = function () {
    var H = ['UG', 'Adresse', 'Ville', 'Date VTE', 'Scénario initial', 'Scénario final', 'Bon de commande €', 'Source commande', 'Commande habituelle du scénario €', 'Calcul de la référence', 'Gain (commande − habituel) €', 'Forfait Gamma (info) €'];
    var R = P.map(function (x) { return [x.ug, x.a, x.v, fr(x.d), x.s0 || '', x.s || '', x.tot !== null ? Math.round(x.tot) : '', x.tot !== null ? x.srcC : '', x.bud !== null ? Math.round(x.bud) : '', x.srcB, x.delta !== null ? Math.round(x.delta) : '', x.forf !== null ? x.forf : '']; });
    R.push([]); R.push(['TOTAL (VTE avec commande)', '', '', '', '', '', Math.round(tot), '', Math.round(bud), '', Math.round(net), '']);
    var nom = 'Evolud_gain_VTE_' + t + '.xlsx';
    try { if (typeof xlsx === 'function' && typeof download === 'function') return download(xlsx([{ name: 'Gain VTE', rows: [H].concat(R), widths: [9, 28, 18, 11, 9, 9, 14, 20, 16, 34, 14, 13] }]), nom); } catch (e) { }
    var csv = [H].concat(R).map(function (r) { return r.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = nom.replace('.xlsx', '.csv'); document.body.appendChild(a); a.click(); a.remove();
  };
}
function brancher() { try { if (typeof routes === 'undefined') return false; routes.gain = ecran; return true; } catch (e) { return false; } }
(function essai(n) { if (!brancher() && n < 40) setTimeout(function () { essai(n + 1); }, 250); })(0);
function lienCockpit() {
  if (!/^#\/(cockpit|tdb)/.test(location.hash || '')) return;
  var t = document.querySelector('#app .tdb'); if (!t || t.querySelector('#gnLien')) return;
  var C = lignes().filter(function (x) { return x.delta !== null && x.d >= moins(auj(), 90); }), net = C.reduce(function (s, x) { return s + x.delta; }, 0);
  var h = '<a class="tdb-g" id="gnLien" href="#/gain" style="display:block;text-decoration:none;color:inherit"><div class="tdb-l">Gain des VTE des 3 derniers mois (commande − habituel du scénario, ' + C.length + ' VTE)</div><div class="n" style="font-size:22px">' + sg(net) + '</div></a>';
  var p = t.querySelector('#prgBloc'); if (p) p.insertAdjacentHTML('afterend', h); else t.insertAdjacentHTML('beforeend', h);
}
var t0 = null;
window.addEventListener('hashchange', function () { clearTimeout(t0); t0 = setTimeout(lienCockpit, 250); });
(function attendre() { var app = document.getElementById('app'); if (!app) return setTimeout(attendre, 500);
  new MutationObserver(function () { if (/^#\/(cockpit|tdb)/.test(location.hash || '')) { clearTimeout(t0); t0 = setTimeout(lienCockpit, 250); } }).observe(app, { childList: true }); })();
window.EvoludGain = { lignes: lignes, ecran: ecran };
})();

/* Évolud – 🔬 analyse amiante TÂCHE PAR TÂCHE + 📤 diags complémentaires du jour (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « dès que la VTE est faite, analyse le diag amiante pour CHAQUE tâche : est-ce qu'on a bien un diag
 * à l'endroit où on intervient (ex. bloc porte / isolant bas / cave : a-t-on un diag des murs à cet endroit ?) ;
 * un bouton dans chaque VTE avec l'analyse ; un bouton qui extrait l'analyse en fin de journée pour l'envoyer au client ».
 * 1) Carte « ☢️ Diag amiante » (en haut de chaque VTE et dans la fiche logement) : ligne de synthèse + bouton
 *    « 🔬 Analyse par tâche ». Pour chaque tâche du logement, les zones qu'elle touche et, pour chaque zone :
 *      ✔ diagnostiquée sans amiante · ☣️ amiante présent (mode opératoire) · 🔴 non diagnostiquée → diag complémentaire
 *      · 🟠 à vérifier · ⚪ tâche sans règle (à me signaler).
 * 2) Dès qu'une VTE est faite (date de VTE ≤ aujourd'hui, 7 derniers jours), l'analyse est faite toute seule et gardée
 *    dans la fiche du logement (log.dgt : date de la 1re analyse, résultat) ; refaite si les tâches ou le diag changent.
 * 3) Bouton « 📤 Diags complémentaires du jour » (accueil + page ☢️ Diags amiante + carte diag) : pour une date de VTE,
 *    Excel (demandes au client + analyse complète), PDF à envoyer au client, texte du mail à copier.
 * Lit les sondages du résumé du diag (r.S) rangés par le module ☢️ : aucune fonction d'origine n'est modifiée.
 */
(function () {
'use strict';
if (window.__evDgt) return; window.__evDgt = 1;
var C = window.EvoludDiagCore; if (!C) return;
var NOMP = C.NOMP || {}, NOMF = C.NOMF || {};
var nrm = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); };
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var Q = function (s, r) { return (r || document).querySelector(s); };
var iso = function (d) { var x = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return x.toISOString().slice(0, 10); };
var auj = function () { try { if (typeof today === 'function') return today(); } catch (e) { } return iso(new Date()); };
var moins = function (j, n) { var d = new Date(j + 'T12:00:00'); d.setDate(d.getDate() - n); return iso(d); };
var fr = function (s) { return s ? String(s).slice(0, 10).split('-').reverse().join('/') : ''; };
var dit = function (m, ms) { try { if (typeof toast === 'function') return toast(m, ms); } catch (e) { } console.log(m); };
var hasApp = function () { try { return typeof log === 'function' && typeof setLog === 'function'; } catch (e) { return false; } };
var peut = function () { try { return typeof ME !== 'undefined' && ME && typeof can === 'function' && can('conducteur', 'chef', 'direction'); } catch (e) { return false; } };
var resOf = function (ug) { try { return window.EvoludDiag && window.EvoludDiag.resOf ? window.EvoludDiag.resOf(ug) : null; } catch (e) { return null; } };
var annule = function (ug) { try { var X = window.EVO_XLD || {}; return (X.A || []).indexOf(String(ug)) >= 0 || /^annul/i.test(((X.D || {})[ug] || [])[0] || ''); } catch (e) { return false; } };
var dansCh = function (ug) { try { return typeof inCh === 'function' ? inCh(ug) : true; } catch (e) { return true; } };

/* ---------- 1. règles : ce que chaque tâche touche ---------- */
var BP = ['ENT', 'SEJ', 'DGT', 'DGT2', 'CH1', 'CH2', 'CH3', 'ESC1', 'PAL', 'COMB'], BS = ['CUI', 'SDB', 'WC'];
var PLAF = ['plafond', 'plafond2'], HUM = ['CUI', 'SDB', 'WC'], ESC = ['ESC1', 'PAL'], CAVE = ['CAVE', 'ESC0', 'GAR'];
var PORTE = ['portemaco', 'jointMaco'];
function cote(n) { var bp = /\bbp\b/.test(n), bs = /\bbs\b/.test(n); return bp && !bs ? 'BP' : bs && !bp ? 'BS' : ''; }
function pcsCote(c) { return c === 'BP' ? BP : c === 'BS' ? BS : BP.concat(BS); }
function P(lib, fams, pcs, niv, ext) { return { lib: lib, fams: fams, pcs: pcs || null, niv: niv || 'req', ext: !!ext }; }
var FEN = function () { return [P('Mastic de vitrage et joints d\'ouvrant des fenêtres', ['mastic', 'jointDO']), P('Joints entre dormant et maçonnerie', ['jointMaco']),
  P('Appuis, allèges, impostes', ['appui', 'allege', 'imposte']), P('Linteaux', ['linteau'], null, 'conseil')].map(function (p) { p.fix = true; return p; }); };
/* [motif sur le nom de la tâche, zones touchées] : la 1re règle qui correspond s'applique (l'ordre compte) */
var REGLES = [
  /* v6.45 (fait par Saïd) : la trappe 30×30 dépend de la pièce indiquée dans la VTE ; pas indiquée → « 📍 à préciser », pas de diag complémentaire */
  [/30\s*[x*×]?\s*30|trappe.{0,20}(visite|mur|isolation|controle)/, function (n, ou) { if (ou && ou.length) return [P('Mur où la trappe 30×30 est ouverte : ' + ou.map(function (k) { return NOMP[k] || k; }).join(', ') + ' (enduit, doublage, colle)', ['mur'], ou, 'req', true)];
    return [P('Trappe 30×30 : pièce pas indiquée dans la VTE', ['mur'], null, 'loc')]; }],
  [/trappe/, function (n) { var c = cote(n); return [P('Plafond où la trappe est créée' + (c ? ' (' + c + ')' : ''), PLAF, pcsCote(c)), P('Combles : pare-vapeur / isolant en place', ['pv'])]; }],
  [/souffl|insuffl|flocon/, function (n) { var c = cote(n); return [P('Combles' + (c ? ' ' + c : '') + ' : pare-vapeur / isolant en place', ['pv']), P('Plafonds sous les combles' + (c ? ' ' + c : ''), PLAF, pcsCote(c))]; }],
  [/rampant.{0,25}escalier|escalier.{0,25}rampant/, function () { return [P('Rampant / plafond de la cage d\'escalier', PLAF.concat(['mur']), ESC), P('Murs de la cage d\'escalier', ['mur'], ESC, 'conseil')]; }],
  [/rampant/, function () { return [P('Rampants sous combles (plafond)', PLAF, ['COMB', 'CH1', 'CH2', 'CH3', 'PAL']), P('Combles : pare-vapeur / isolant', ['pv'])]; }],
  [/plafond.{0,12}(sdb|salle de bain|salle d.eau)|(sdb|salle de bain|salle d.eau).{0,12}plafond/, function () { return [P('Plafond de la SDB (1re et 2e couche)', PLAF, ['SDB'])]; }],
  [/plafond/, function (n) { var c = cote(n); return [P('Plafonds' + (c ? ' ' + c : '') + ' (1re et 2e couche)', PLAF, pcsCote(c))]; }],
  [/debarras/, function () { return [P('Combles / débarras : pare-vapeur, isolant', ['pv']), P('Plafond sous le débarras', PLAF, ['COMB', 'PAL', 'CH1', 'CH2', 'CH3'], 'conseil')]; }],
  [/degagement/, function () { return [P('Plafond du dégagement', PLAF, ['DGT', 'DGT2'])]; }],
  [/mur.{0,3}froid|doublage/, function () { return [P('Murs à doubler (enduit, peinture, plâtre)', ['mur']), P('Tresses des radiateurs (dépose des radiateurs)', ['tresse'], null, 'conseil'), P('Colle des plinthes', ['plinthe'], null, 'conseil')]; }],
  [/isolant bas|plancher bas|\bcave\b|sous.?sol/, function () { return [P('Murs de la cave / de l\'accès cave', ['mur'], CAVE), P('Plafond de la cave (sous-face du plancher bas, isolant)', PLAF.concat(['pv']), CAVE), P('Bloc porte de cave (joints, huisserie, seuil)', PORTE.concat(['seuil']), CAVE)]; }],
  [/plancher|parquet|revetement de sol|\bsol\b/, function () { return [P('Revêtements de sol (dalles, colle, parquet)', ['solsouple', 'carrelage', 'bois']), P('Colle des plinthes', ['plinthe'], null, 'conseil')]; }],
  [/bouchement|rebouch/, function () { return [P('Murs des grilles de ventilation à reboucher', ['mur'], HUM.concat(['SEJ', 'CH1', 'CH2', 'CH3']))]; }],
  [/\bvmc\b|\bvmr\b|ventil|extracteur|bouche/, function () { return [P('Conduits de ventilation existants', ['vmc']), P('Plafonds des pièces humides (bouches)', PLAF, HUM), P('Sortie en toiture', ['toiture'], null, 'conseil')]; }],
  [/detalonn/, function () { return [P('Portes intérieures (bas de porte, huisserie)', ['portemaco', 'bois'], null, 'conseil')]; }],
  [/porte.?fenetre/, function () { return FEN().concat([P('Seuil de la porte-fenêtre', ['seuil'])]); }],
  [/porte bs|porte de service|porte arriere|porte (de |sur )?cour/, function () { return [P('Porte BS : joints dormant / maçonnerie', PORTE, BS), P('Seuil de la porte BS', ['seuil'], BS)]; }],
  [/\bpe\b|porte d.?entree/, function () { return [P('Porte d\'entrée : joints dormant / maçonnerie', PORTE, ['ENT', 'SEJ', 'DGT']), P('Seuil de la porte d\'entrée', ['seuil'], ['ENT', 'SEJ', 'DGT'])]; }],
  [/bloc.?porte|porte/, function () { return [P('Bloc porte : joints dormant / maçonnerie', PORTE), P('Seuil', ['seuil'], null, 'conseil')]; }],
  [/velux|fenetre de toit|tabatiere/, function () { return [P('Couverture autour du Velux', ['toiture']), P('Plafond / rampant sous combles', PLAF.concat(['pv']), ['COMB', 'CH1', 'CH2', 'CH3', 'PAL'])]; }],
  [/mext|menuiser|fenetre|chassis|baie|volet/, FEN],
  /* v6.45 (fait par Saïd) : té / robinet thermostatique, radiateur, chauffage → tresses et joints des raccords, mur derrière le radiateur */
  [/\bte\b.{0,15}thermo|thermostat|robinet.{0,12}radiat|radiateur|chauffage|purgeur|\bteth?\b/, function () { return [P('Tresses / joints des raccords du radiateur (té ou robinet thermostatique)', ['tresse']), P('Mur derrière le radiateur (fixations)', ['mur'], null, 'conseil')]; }],
  [/plomberie|evier|lavabo|baignoire|douche|sanitaire/, function () { return [P('Faïence, carrelage et murs autour des sanitaires', ['faience', 'carrelage', 'mur'], HUM, 'conseil')]; }],
  [/main courante|garde.?corps|escalier/, function () { return [P('Murs de l\'escalier / du palier (fixations)', ['mur'], ESC, 'conseil')]; }]
];
function regle(nom, ou) { var n = nrm(nom); for (var i = 0; i < REGLES.length; i++) if (REGLES[i][0].test(n)) return REGLES[i][1](n, ou); return null; }

/* ---------- 2. une zone : est-elle dans le diag ? ---------- */
function ou(L) { var v = {}, o = []; L.forEach(function (s) { var t = (NOMF[s.fam] || s.fam) + ' – ' + (NOMP[s.k] || s.k) + (s.z ? ' (' + s.z + ')' : ''); if (!v[t]) { v[t] = 1; o.push(t); } }); return o.slice(0, 6).join(' ; ') + (o.length > 6 ? ' ; +' + (o.length - 6) : ''); }
function evaluer(pt, S) {
  if (pt.niv === 'loc') return { st: 'PREC', txt: 'Indique dans la VTE la pièce où la trappe 30×30 sera ouverte : l\'appli dira alors s\'il faut un diag complémentaire' };
  var M = S.filter(function (s) { return pt.fams.indexOf(s.fam) >= 0 && (!pt.pcs || pt.pcs.indexOf(s.k) >= 0); }), ext = false;
  if (!M.length && pt.ext) { M = S.filter(function (s) { return pt.fams.indexOf(s.fam) >= 0 && s.k === 'EXT'; }); ext = M.length > 0; }
  var pos = M.filter(function (s) { return s.pos; });
  if (pos.length) return { st: 'AM', txt: 'Amiante présent : ' + ou(pos) + ' → mode opératoire (intervention SS4 ou retrait SS3) avant travaux' };
  if (M.length && !ext) return { st: 'OK', txt: 'Diagnostiqué, sans amiante : ' + ou(M) };
  if (ext) return { st: 'VERIF', txt: 'Sondé seulement côté façade extérieure (' + ou(M) + ') : vérifier sur plan que ce mur est bien celui de la trappe' };
  return pt.niv === 'req' ? { st: 'NON', txt: 'Aucun sondage à cet endroit dans le diag → diag complémentaire à demander' } : { st: 'VERIF', txt: 'Aucun sondage à cet endroit : à vérifier sur place' };
}
var RANG = { NON: 4, AM: 3, VERIF: 2, PREC: 2, OK: 1, REGLE: 0 };
var LIB = { NON: '🔴 Non diagnostiqué', AM: '☣️ Amiante', VERIF: '🟠 À vérifier', PREC: '📍 Pièce à préciser', OK: '✔ Couvert', REGLE: '⚪ Sans règle' };
var COUL = { NON: ['#C00000', '#fbe0e0'], AM: ['#8e2a2a', '#f6d5d5'], VERIF: ['#7a5b00', '#fff3c4'], PREC: ['#1F3864', '#e3ecf8'], OK: ['#1b5e20', '#dff3e0'], REGLE: ['#555', '#eceff3'] };

/* ---------- 3. tâches du logement et analyse complète ---------- */
function tachesLog(ug) {
  var N = {}, ordre = [];
  var ajoute = function (nom, n) { var k = String(nom || '').trim(); if (!k) return; if (!N[k]) { N[k] = { nom: k, n: 0 }; ordre.push(k); } N[k].n += n; };
  try { if (typeof tachesOf === 'function') (tachesOf(ug) || []).forEach(function (t) { if (t && !t.deleted && t.prest) ajoute(t.prest, 1); }); } catch (e) { }
  try { var v = typeof vteOf === 'function' ? vteOf(ug) : null; if (v && v.prest) Object.keys(v.prest).forEach(function (k) { var x = v.prest[k]; if (!x || /^(np|non|annul|false|0$)/i.test(String(x)) || N[k]) return; ajoute(k, +x > 0 ? +x : 1); }); } catch (e) { }
  /* v6.45 : emplacement saisi dans la VTE pour chaque tâche (pièces + support) */
  return ordre.map(function (k) { var t = N[k]; try { var L = window.EvoludOu ? EvoludOu.get(ug, k) : null; if (L) { t.loc = L; t.ou = L.p || []; } } catch (e) { } return t; });
}
function vteDe(ug) { try { var v = typeof vteOf === 'function' ? vteOf(ug) : null; return v && !v.deleted ? v : null; } catch (e) { return null; } }
function info(ug) { var l = {}; try { l = (typeof log === 'function' ? log(ug) : null) || {}; } catch (e) { } return { a: l.a || '', v: l.v || '', s: l.s || l.sc || '' }; }
function sondages(r) { return ((r && r.S) || []).map(function (x) { return { z: x[0], k: x[1], fam: x[2], m: x[3], pos: !!x[4] }; }); }
/* v6.45 (fait par Saïd OUFQIR) : « à chaque tâche, demande à quel endroit on la met (mur, plafond…) et regarde en fonction s'il faut un diag ».
   t.loc = { p: [pièces], s: [supports] } saisi dans la VTE. Les zones de la règle sont ramenées aux pièces indiquées ;
   un support indiqué que la règle ne prévoit pas est ajouté ; une tâche sans règle devient analysable grâce au support. */
var SUPF = { mur: ['mur'], plafond: ['plafond', 'plafond2'], sol: ['solsouple', 'carrelage', 'bois'], menuiserie: ['portemaco', 'jointMaco', 'mastic', 'jointDO', 'appui', 'linteau', 'seuil'], radiateur: ['tresse'], faience: ['faience'], plinthe: ['plinthe'], combles: ['pv'] };
var SUPN = { mur: 'mur', plafond: 'plafond', sol: 'sol', menuiserie: 'menuiserie / porte', radiateur: 'radiateur / tuyauterie', faience: 'faïence', plinthe: 'plinthes', combles: 'combles' };
var LIEU = ['plafond', 'plafond2', 'mur', 'solsouple', 'carrelage', 'bois', 'portemaco', 'jointMaco', 'mastic', 'jointDO', 'appui', 'allege', 'imposte', 'linteau', 'seuil', 'tresse', 'faience', 'plinthe'];
function localiser(pts, t) {
  var L = t && t.loc; if (!L || (!(L.p || []).length && !(L.s || []).length)) return pts;
  var pcs = (L.p || []).length ? L.p.slice() : null, sup = L.s || [], out = [];
  var famSup = []; sup.forEach(function (x) { famSup = famSup.concat(SUPF[x] || []); });
  (pts || []).forEach(function (pt) {
    var lieu = pt.fams.some(function (f) { return LIEU.indexOf(f) >= 0; });
    if (lieu && famSup.length && !pt.fams.some(function (f) { return famSup.indexOf(f) >= 0; })) return;   // support non concerné à cet endroit
    var nomsP = pcs ? pcs.map(function (k) { return NOMP[k] || k; }).join(', ') : ''; out.push(lieu && pcs ? Object.assign({}, pt, { pcs: pcs, lib: pt.lib.indexOf(nomsP) >= 0 ? pt.lib : pt.lib + ' – ' + nomsP, fix: true }) : Object.assign({}, pt, { fix: true }));
  });
  sup.forEach(function (x) { var F = SUPF[x] || []; if (!F.length || out.some(function (pt) { return pt.fams.some(function (f) { return F.indexOf(f) >= 0; }); })) return;
    out.push(Object.assign(P(String(t.nom) + ' : ' + (SUPN[x] || x) + (pcs ? ' – ' + pcs.map(function (k) { return NOMP[k] || k; }).join(', ') : ''), F, pcs, 'req', x === 'mur'), { fix: true })); });
  return out.length ? out : pts;
}
/* analyse pure (testable) : noms de tâches + résumé du diag */
function analyserTaches(T, r) {
  var out = { taches: [], nb: { NON: 0, AM: 0, VERIF: 0, PREC: 0, OK: 0, REGLE: 0 }, global: [], manque: !r, vieux: false };
  if (!r) return out;
  var S = sondages(r); out.vieux = !S.length;
  T.forEach(function (t) {
    var pts = localiser(regle(t.nom, t.ou), t), L = !pts ? [] : pts.map(function (pt) { var ev = S.length ? evaluer(pt, S) : { st: 'VERIF', txt: 'Détail des sondages absent (ancienne analyse) : réimporte le PDF du diag' };
      /* v6.45 : sans emplacement saisi, une zone « non diagnostiquée » n'est pas une demande de complément : on demande d'abord où on intervient */
      if (ev.st === 'NON' && !t.loc && !pt.fix && (!pt.pcs || pt.pcs.length > 3)) ev = { st: 'PREC', txt: 'Indique dans la VTE où se fait la tâche (pièce + mur / plafond / sol…) : l\'appli dira alors s\'il faut un diag complémentaire' };
      return { lib: pt.lib, st: ev.st, txt: ev.txt }; });
    var st = L.length ? L.reduce(function (a, p) { return RANG[p.st] > RANG[a] ? p.st : a; }, 'OK') : 'REGLE';
    out.nb[st]++; out.taches.push({ nom: t.nom, n: t.n, st: st, pts: L });
  });
  try { if (S.length && T.length) { var g = C.reanalyser(r, C.travauxTaches(T.map(function (t) { return t.nom; }))); out.global = (g.items || []).filter(function (x) { return /^(Fenêtres non sondées|Appui de fenêtre :)/.test(x); }); } } catch (e) { }
  out.nbNon = out.taches.reduce(function (s, t) { return s + t.pts.filter(function (p) { return p.st === 'NON'; }).length; }, 0) + out.global.length;
  return out;
}
function analyse(ug) {
  var r = resOf(ug), T = tachesLog(ug), a = analyserTaches(T, r), i = info(ug), v = vteDe(ug);
  a.ug = String(ug); a.a = i.a; a.v = i.v; a.s = i.s; a.vte = v && v.date ? String(v.date).slice(0, 10) : ''; a.diag = r ? (r.date || '') : ''; a.am = r ? r.am : ''; a.vide = !T.length;
  return a;
}

/* ---------- 4. dès que la VTE est faite : analyse gardée dans la fiche du logement ---------- */
function sig(a) { return a.manque ? 'manque' : a.taches.map(function (t) { return t.nom + ':' + t.pts.map(function (p) { return p.st; }).join(''); }).join('|') + '#' + a.global.length + '#' + a.diag; }
var enCours = false;
function memoriser() {
  if (enCours || !hasApp() || !peut()) return; enCours = true;
  try {
    var td = auj(), d7 = moins(td, 7), V = []; try { V = Object.values((typeof DB !== 'undefined' && DB.vtes) || {}); } catch (e) { }
    var vu = {}, nouv = [];
    V.forEach(function (v) {
      if (!v || v.deleted || !v.ug || vu[v.ug]) return; var d = String(v.date || '').slice(0, 10); if (!d || d > td || d < d7) return; vu[v.ug] = 1;
      if (annule(v.ug) || !dansCh(v.ug)) return;
      var a = analyse(v.ug); if (a.vide) return; var s = sig(a), l = log(v.ug) || {}, o = l.dgt || {};
      if (o.sig === s) return;
      setLog(v.ug, { dgt: { sig: s, at0: o.at0 || Date.now(), at: Date.now(), vte: a.vte, non: a.nbNon, am: a.nb.AM, manque: a.manque, L: a.taches.map(function (t) { return [t.nom, t.st]; }) } });
      if (a.manque || a.nbNon) nouv.push(v.ug + (a.manque ? ' (diag manquant)' : ' (' + a.nbNon + ' zone' + (a.nbNon > 1 ? 's' : '') + ')'));
    });
    if (nouv.length) dit('☢️ Diag complémentaire à demander : UG ' + nouv.slice(0, 4).join(', ') + (nouv.length > 4 ? ' et ' + (nouv.length - 4) + ' autre(s)' : ''), 6000);
  } catch (e) { console.warn('analyse par tâche', e); }
  finally { enCours = false; }
}

/* ---------- 5. panneau dans la carte « ☢️ Diag amiante » ---------- */
var pill = function (st, t) { var c = COUL[st] || COUL.REGLE; return '<span class="pill" style="background:' + c[1] + ';color:' + c[0] + ';white-space:nowrap">' + (t || LIB[st]) + '</span>'; };
function synthese(a) {
  if (a.manque) return '<b>🔬 Analyse par tâche :</b> impossible, aucun diag analysé pour ce logement.';
  if (a.vide) return '<b>🔬 Analyse par tâche :</b> aucune tâche pour l\'instant (elle se fait dès que les tâches de la VTE sont créées).';
  return '<b>🔬 Analyse par tâche :</b> ' + a.taches.length + ' tâche(s) · ' + (a.nbNon ? '<b style="color:#C00000">' + a.nbNon + ' zone(s) à faire diagnostiquer</b>' : 'aucune zone à compléter') + (a.nb.AM ? ' · <b style="color:#8e2a2a">' + a.nb.AM + ' tâche(s) touchant de l\'amiante</b>' : '') + (a.nb.REGLE ? ' · ' + a.nb.REGLE + ' sans règle' : '');
}
function detail(a) {
  if (a.manque || a.vide) return '';
  var h = a.vieux ? '<div class="small" style="padding:6px 8px;border-radius:8px;background:#fff3c4;color:#7a5b00;margin-bottom:6px">⚠️ Cette analyse du diag est ancienne (pas de détail des sondages) : réimporte le PDF pour une analyse par tâche fiable.</div>' : '';
  h += a.taches.map(function (t) {
    return '<div style="border-top:1px solid var(--line,#e3e7ee);padding:6px 0"><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><b style="flex:1">' + E(t.nom) + (t.n > 1 ? ' ×' + t.n : '') + '</b>' + pill(t.st) + '</div>' +
      (t.pts.length ? '<ul style="margin:4px 0 0 18px;padding:0">' + t.pts.map(function (p) { return '<li class="small"><b>' + E(p.lib) + '</b> : ' + pill(p.st) + ' ' + E(p.txt) + '</li>'; }).join('') + '</ul>'
        : '<div class="small mut">Pas encore de règle pour cette tâche : dis à Saïd ce qu\'elle touche (murs, plafond, sol, menuiserie…).</div>') + '</div>';
  }).join('');
  if (a.global.length) h += '<div style="border-top:1px solid var(--line,#e3e7ee);padding:6px 0"><b>Contrôle pièce par pièce</b><ul style="margin:4px 0 0 18px;padding:0">' + a.global.map(function (x) { return '<li class="small">' + pill('NON') + ' ' + E(x) + '</li>'; }).join('') + '</ul></div>';
  var o = {}; try { o = (log(a.ug) || {}).dgt || {}; } catch (e) { }
  if (o.at0) h += '<div class="small mut" style="margin-top:4px">1re analyse après VTE : ' + new Date(o.at0).toLocaleString('fr-FR') + (o.at && o.at !== o.at0 ? ' · mise à jour : ' + new Date(o.at).toLocaleString('fr-FR') : '') + '</div>';
  return h;
}
var ouvert = {};
var ugDuHash = function () { var m = String(location.hash).match(/(?:^|[^\d])(\d{5,7})(?:[^\d]|$)/); return m ? m[1] : ''; };
function brancherCarte() {
  var c = document.getElementById('dgaC'); if (!c || c.querySelector('#dgtS')) return;
  var ug = ugDuHash(); if (!ug) return;
  var a = analyse(ug), zone = c.querySelector('[data-dga="msg"]') || null;
  var h = '<div id="dgtS" class="small" style="margin-top:8px;padding:8px;border-radius:8px;background:' + (a.nbNon || a.manque ? '#fde9d7' : '#f5f8fc') + '">' + synthese(a) +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' + (a.manque || a.vide ? '' : '<button type="button" class="btn sm" id="dgtB">' + (ouvert[ug] ? '▲ Masquer l\'analyse' : '🔬 Analyse par tâche') + '</button>') +
    '<button type="button" class="btn sm sec" id="dgtJ">📤 Diags complémentaires du jour</button></div><div id="dgtD" style="margin-top:6px;display:' + (ouvert[ug] ? 'block' : 'none') + '">' + detail(a) + '</div><div id="dgtX"></div></div>';
  if (zone) zone.insertAdjacentHTML('beforebegin', h); else c.insertAdjacentHTML('beforeend', h);
  var b = document.getElementById('dgtB'); if (b) b.onclick = function () { ouvert[ug] = !ouvert[ug]; var d = document.getElementById('dgtD'); d.style.display = ouvert[ug] ? 'block' : 'none'; b.textContent = ouvert[ug] ? '▲ Masquer l\'analyse' : '🔬 Analyse par tâche'; };
  document.getElementById('dgtJ').onclick = function () { formExport(document.getElementById('dgtX'), (vteDe(ug) || {}).date); };
}

/* ---------- 6. extraction de fin de journée ---------- */
function logementsDuJour(j) {
  var V = []; try { V = Object.values((typeof DB !== 'undefined' && DB.vtes) || {}); } catch (e) { }
  var vu = {}, U = [];
  V.forEach(function (v) { if (!v || v.deleted || !v.ug || vu[v.ug]) return; if (String(v.date || '').slice(0, 10) !== j) return; vu[v.ug] = 1; if (annule(v.ug) || !dansCh(v.ug)) return; U.push(String(v.ug)); });
  return U.sort().map(analyse);
}
function demandes(A) {   // lignes à envoyer au client : zones non diagnostiquées (+ diag manquant)
  var R = [];
  A.forEach(function (a) {
    if (a.manque) { R.push({ a: a, t: 'tous travaux', z: 'Repérage amiante avant travaux complet', m: 'Aucun diag amiante pour ce logement' }); return; }
    a.taches.forEach(function (t) { t.pts.forEach(function (p) { if (p.st === 'NON') R.push({ a: a, t: t.nom + (t.n > 1 ? ' ×' + t.n : ''), z: p.lib, m: 'Zone non sondée dans le repérage du ' + (a.diag || '?') }); }); });
    a.global.forEach(function (x) { R.push({ a: a, t: 'Menuiseries', z: x, m: 'Pièce non sondée dans le repérage du ' + (a.diag || '?') }); });
  });
  return R;
}
/* Excel sans bibliothèque (même principe que l'export du module ☢️) */
var crcT = (function () { var t = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc(u) { var c = 0xFFFFFFFF; for (var i = 0; i < u.length; i++) c = crcT[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zip(files) {
  var enc = new TextEncoder(), parts = [], cd = [], off = 0, le = function (v, n) { var a = []; for (var i = 0; i < n; i++) { a.push(v & 255); v >>>= 8; } return a; };
  files.forEach(function (f) { var nm = enc.encode(f[0]), d = enc.encode(f[1]), c = crc(d);
    var h = [].concat(le(0x04034b50, 4), le(20, 2), le(0x0800, 2), le(0, 2), le(0, 4), le(c, 4), le(d.length, 4), le(d.length, 4), le(nm.length, 2), le(0, 2));
    parts.push(new Uint8Array(h), nm, d);
    cd.push(new Uint8Array([].concat(le(0x02014b50, 4), le(20, 2), le(20, 2), le(0x0800, 2), le(0, 2), le(0, 4), le(c, 4), le(d.length, 4), le(d.length, 4), le(nm.length, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(off, 4))), nm);
    off += h.length + nm.length + d.length; });
  var cdl = cd.reduce(function (t, x) { return t + x.length; }, 0);
  return new Blob(parts.concat(cd, [new Uint8Array([].concat(le(0x06054b50, 4), le(0, 2), le(0, 2), le(files.length, 2), le(files.length, 2), le(cdl, 4), le(off, 4), le(0, 2)))]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
var X = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''); };
function colLet(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
function feuille(rows, w) {
  var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + w.map(function (v, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + v + '" customWidth="1"/>'; }).join('') + '</cols><sheetData>';
  rows.forEach(function (r, ri) { x += '<row r="' + (ri + 1) + '">'; r.forEach(function (v, ci) { if (v === '' || v == null) return; var ref = colLet(ci + 1) + (ri + 1), st = ri === 0 ? ' s="1"' : ' s="2"';
    x += typeof v === 'number' && isFinite(v) ? '<c r="' + ref + '"' + st + '><v>' + v + '</v></c>' : '<c r="' + ref + '" t="inlineStr"' + st + '><is><t xml:space="preserve">' + X(v) + '</t></is></c>'; }); x += '</row>'; });
  return x + '</sheetData></worksheet>';
}
function classeur(S) {
  var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + S.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>';
  var wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + S.map(function (s, i) { return '<sheet name="' + X(s[0]) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>';
  var wbr = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + S.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  var sty = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF23355F"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs></styleSheet>';
  var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  return zip([['[Content_Types].xml', ct], ['_rels/.rels', rels], ['xl/workbook.xml', wb], ['xl/_rels/workbook.xml.rels', wbr], ['xl/styles.xml', sty]].concat(S.map(function (s, i) { return ['xl/worksheets/sheet' + (i + 1) + '.xml', feuille(s[1], s[2])]; })));
}
function lignesExcel(A, j) {
  var D = [['Date VTE', 'UG', 'Adresse', 'Ville', 'Scénario', 'Tâche prévue', 'Zone à diagnostiquer', 'Motif']];
  demandes(A).forEach(function (x) { D.push([fr(j), +x.a.ug || x.a.ug, x.a.a, x.a.v, x.a.s ? (+x.a.s || x.a.s) : '', x.t, x.z, x.m]); });
  var T = [['Date VTE', 'UG', 'Adresse', 'Repérage du', 'Tâche', 'Quantité', 'Zone touchée', 'Résultat', 'Détail']];
  A.forEach(function (a) {
    if (a.manque) { T.push([fr(j), +a.ug || a.ug, a.a, '', '(toutes)', '', '', 'DIAG MANQUANT', 'Aucun diag amiante analysé pour ce logement']); return; }
    if (a.vide) { T.push([fr(j), +a.ug || a.ug, a.a, a.diag, '(aucune tâche)', '', '', '', 'Tâches pas encore créées']); return; }
    a.taches.forEach(function (t) { if (!t.pts.length) T.push([fr(j), +a.ug || a.ug, a.a, a.diag, t.nom, t.n, '', 'SANS RÈGLE', 'Tâche sans règle d\'analyse']);
      t.pts.forEach(function (p) { T.push([fr(j), +a.ug || a.ug, a.a, a.diag, t.nom, t.n, p.lib, LIB[p.st].replace(/^\S+\s/, ''), p.txt]); }); });
    a.global.forEach(function (x) { T.push([fr(j), +a.ug || a.ug, a.a, a.diag, 'Contrôle pièce par pièce', '', x, 'Non diagnostiqué', 'Pièce non sondée']); });
  });
  return { D: D, T: T };
}
function excel(A, j) {
  var o = lignesExcel(A, j), b = classeur([['Demandes diag compl', o.D, [11, 9, 28, 18, 9, 24, 50, 34]], ['Analyse complète', o.T, [11, 9, 28, 11, 24, 9, 44, 16, 70]]]);
  var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'Diags_complementaires_VTE_' + j + '.xlsx'; document.body.appendChild(a); a.click(); a.remove();
}
function signature() { try { return (typeof ME !== 'undefined' && ME && ME.nom) || ''; } catch (e) { return ''; } }
function pdf(A, j) {
  var R = demandes(A), G = {}; R.forEach(function (x) { (G[x.a.ug] = G[x.a.ug] || { a: x.a, L: [] }).L.push(x); });
  var ok = A.filter(function (a) { return !G[a.ug] && !a.vide; });
  var css = 'body{font:12px/1.45 -apple-system,Segoe UI,Arial,sans-serif;color:#1d2733;margin:24px}h1{font-size:18px;margin:0 0 4px}h2{font-size:14px;margin:16px 0 6px;color:#1f3a5f;border-bottom:2px solid #1f3a5f;padding-bottom:3px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #c9d1dc;padding:5px 6px;text-align:left;vertical-align:top}th{background:#eef1f5}.mut{color:#66717f}@page{margin:14mm}';
  var h = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Diags complémentaires – VTE du ' + fr(j) + '</title><style>' + css + '</style></head><body>' +
    '<h1>Demande de diagnostics amiante complémentaires</h1><div class="mut">VTE du ' + fr(j) + ' · établi le ' + fr(auj()) + (signature() ? ' par ' + E(signature()) : '') + ' – Bouygues Bâtiment Nord-Est</div>' +
    '<p>Après analyse des rapports de repérage amiante au regard des travaux relevés en VTE, les zones ci-dessous ne sont pas couvertes par le repérage existant. Merci de faire réaliser les sondages complémentaires avant le démarrage des travaux.</p>' +
    (Object.keys(G).length ? Object.keys(G).sort().map(function (ug) { var g = G[ug], a = g.a;
      return '<h2>UG ' + E(ug) + ' – ' + E(a.a) + (a.v ? ', ' + E(a.v) : '') + '</h2><div class="mut">' + (a.s ? 'Scénario ' + E(a.s) + ' · ' : '') + (a.manque ? 'aucun repérage disponible' : 'repérage du ' + E(a.diag || '?')) + '</div>' +
        '<table style="margin-top:6px"><tr><th style="width:28%">Travaux prévus</th><th>Zone à diagnostiquer</th></tr>' + g.L.map(function (x) { return '<tr><td>' + E(x.t) + '</td><td>' + E(x.z) + '</td></tr>'; }).join('') + '</table>'; }).join('')
      : '<p><b>Aucun diagnostic complémentaire nécessaire pour les VTE de ce jour.</b></p>') +
    (ok.length ? '<h2>Logements visités ce jour sans complément nécessaire</h2><div>' + ok.map(function (a) { return 'UG ' + E(a.ug) + (a.a ? ' – ' + E(a.a) : ''); }).join(' · ') + '</div>' : '') +
    '<div class="mut" style="margin-top:22px">Analyse générée par Évolud Chantier d\'après les rapports de repérage amiante – fait par Saïd OUFQIR.</div></body></html>';
  var f = document.getElementById('dgtFrame'); if (f) f.remove();
  f = document.createElement('iframe'); f.id = 'dgtFrame'; f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(f);
  var d = f.contentWindow.document; d.open(); d.write(h); d.close();
  setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { var w = window.open('', '_blank'); if (w) { w.document.write(h); w.document.close(); w.print(); } } }, 300);
}
function texteMail(A, j) {
  var R = demandes(A), G = {}; R.forEach(function (x) { (G[x.a.ug] = G[x.a.ug] || { a: x.a, L: [] }).L.push(x); });
  if (!R.length) return 'Bonjour,\n\nAprès analyse des repérages amiante, aucun diagnostic complémentaire n\'est nécessaire pour les VTE du ' + fr(j) + '.\n\nCordialement,\n' + signature();
  return 'Bonjour,\n\nAprès analyse des repérages amiante au regard des travaux relevés lors des VTE du ' + fr(j) + ', merci de faire réaliser les diagnostics complémentaires suivants :\n\n' +
    Object.keys(G).sort().map(function (ug) { var g = G[ug]; return 'UG ' + ug + (g.a.a ? ' – ' + g.a.a : '') + (g.a.v ? ', ' + g.a.v : '') + '\n' + g.L.map(function (x) { return '  - ' + x.z + ' (' + x.t + ')'; }).join('\n'); }).join('\n\n') +
    '\n\nCes diagnostics conditionnent le démarrage des travaux. Le détail est joint (PDF / Excel).\n\nCordialement,\n' + signature() + '\nBouygues Bâtiment Nord-Est';
}
function copier(t) { try { if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).then(function () { dit('📋 Texte du mail copié'); }, function () { prompt('Copie ce texte :', t); }); } catch (e) { } prompt('Copie ce texte :', t); }
function formExport(box, jour0) {
  if (!box) return; var j0 = String(jour0 || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(j0) || j0 > auj()) j0 = auj();
  box.innerHTML = '<div style="border:1px solid var(--line,#ddd);border-radius:10px;padding:9px;margin-top:8px;background:#fff">' +
    '<label class="small"><b>VTE du</b></label> <input type="date" id="dgtJour" value="' + j0 + '" max="' + auj() + '"><div id="dgtRes" class="small" style="margin:6px 0"></div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="btn sm" id="dgtXl">⬇️ Excel</button><button type="button" class="btn sm" id="dgtPdf">📄 PDF pour le client</button><button type="button" class="btn sm sec" id="dgtMail">📋 Copier le mail</button><button type="button" class="btn sm sec" id="dgtFerme">✕</button></div></div>';
  var cur = null, maj = function () { var j = document.getElementById('dgtJour').value || auj(), A = logementsDuJour(j), R = demandes(A), n = {}; R.forEach(function (x) { n[x.a.ug] = 1; });
    cur = { A: A, j: j }; document.getElementById('dgtRes').innerHTML = A.length ? A.length + ' logement(s) en VTE ce jour · <b style="color:' + (R.length ? '#C00000' : '#1b5e20') + '">' + Object.keys(n).length + ' logement(s) à compléter, ' + R.length + ' zone(s)</b>' : 'Aucune VTE trouvée à cette date.'; };
  maj(); document.getElementById('dgtJour').onchange = maj;
  document.getElementById('dgtXl').onclick = function () { if (!cur.A.length) return dit('Aucune VTE à cette date'); excel(cur.A, cur.j); };
  document.getElementById('dgtPdf').onclick = function () { if (!cur.A.length) return dit('Aucune VTE à cette date'); pdf(cur.A, cur.j); };
  document.getElementById('dgtMail').onclick = function () { if (!cur.A.length) return dit('Aucune VTE à cette date'); copier(texteMail(cur.A, cur.j)); };
  document.getElementById('dgtFerme').onclick = function () { box.innerHTML = ''; };
}
/* bouton sur l'accueil et sur la page ☢️ Diags amiante */
function brancherAccueil() {
  if (!peut()) return;
  var h = location.hash || '#/home';
  if (/^#\/(home)?$/.test(h) && !document.getElementById('dgtHome')) {
    var app = document.getElementById('app'); if (!app || !app.firstElementChild) return;
    var A = logementsDuJour(auj()), R = demandes(A), n = {}; R.forEach(function (x) { n[x.a.ug] = 1; });
    var html = '<div class="card" id="dgtHome"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="flex:1">☢️ Diags complémentaires – VTE du jour</b>' +
      '<span class="small">' + (A.length ? A.length + ' VTE · <b style="color:' + (R.length ? '#C00000' : '#1b5e20') + '">' + Object.keys(n).length + ' logement(s) à compléter</b>' : 'aucune VTE aujourd\'hui') + '</span>' +
      '<button type="button" class="btn sm" id="dgtHB">📤 Extraire</button></div><div id="dgtHX"></div></div>';
    var ref = document.getElementById('cosHome'); if (ref) ref.insertAdjacentHTML('afterend', html); else app.insertAdjacentHTML('afterbegin', html);
    document.getElementById('dgtHB').onclick = function () { formExport(document.getElementById('dgtHX'), auj()); };
  }
  if (/^#\/diagam/.test(h) && document.getElementById('dgaX') && !document.getElementById('dgtPB')) {
    document.getElementById('dgaX').insertAdjacentHTML('afterend', '<button type="button" class="btn" id="dgtPB">📤 Diags complémentaires du jour</button>');
    var bx = document.createElement('div'); bx.id = 'dgtPX'; var p = document.getElementById('dgaP'); if (p) p.parentNode.insertBefore(bx, p);
    document.getElementById('dgtPB').onclick = function () { formExport(document.getElementById('dgtPX'), auj()); };
  }
}

/* ---------- 7. branchement ---------- */
var t0 = null;
function planifier() { clearTimeout(t0); t0 = setTimeout(function () { try { brancherCarte(); } catch (e) { console.warn('analyse par tâche', e); } try { brancherAccueil(); } catch (e) { console.warn('diags du jour', e); } }, 200); }
window.addEventListener('hashchange', function () { planifier(); setTimeout(memoriser, 2500); });
(window.EVX_READY || Promise.resolve()).then(function () {
  (function attendre() { var app = document.getElementById('app'); if (!app) return setTimeout(attendre, 500);
    new MutationObserver(function () { planifier(); }).observe(app, { childList: true, subtree: true }); planifier(); })();
  setTimeout(memoriser, 10000); setInterval(memoriser, 60000);
});
window.EvoludDiagTaches = { resOf: resOf, analyse: analyse, analyserTaches: analyserTaches, regle: regle, logementsDuJour: logementsDuJour, demandes: demandes, memoriser: memoriser, texteMail: texteMail, lignesExcel: lignesExcel, classeur: classeur };
})();

/* Évolud – 📊 « Infos Dossiers » du planning Excel : toutes les tâches de VTE reportées (v1.0) · fait par Saïd OUFQIR
 * Le bouton « 🔄 Synchroniser mon planning Excel » (outils.js) écrit déjà dans l'onglet Infos Dossiers la date de VTE
 * et chaque prestation : « non » = à faire, « oui » = faite (« non » → « oui » quand la tâche est terminée, rien n'est écrasé).
 * Ajouts (par-dessus, sans toucher à outils.js) :
 *  - colonne « Pose trappe 30*30 +mesure » ← tâche « Trappes 30x30 » ;
 *  - colonne « Murs froids » ← tâches « Mur froid RDC / étage / rampants / montée escalier » (non tant qu'une n'est pas finie) ;
 *  - rappel sous le bouton : nombre de VTE faites depuis la dernière synchro (à reporter dans le fichier).
 * Le fichier est sur SharePoint (Bouygues) : l'appli ne peut pas l'écrire toute seule, il faut le bouton (règle de sécurité).
 */
(function () {
'use strict';
if (window.__evXlT) return; window.__evXlT = 1;
var ouverte = function (t) { try { if (typeof OPEN === 'function') return OPEN(t); } catch (e) { } return t && !t.deleted && ['terminee', 'gamma'].indexOf(t.statut) < 0; };
var tachesDe = function (ug) { try { if (typeof tOf === 'function') return tOf(ug) || []; } catch (e) { } try { return (typeof tachesOf === 'function' ? tachesOf(ug) : []) || []; } catch (e) { return []; } };
function brancher() {
  try {
    if (typeof XMAP === 'undefined' || typeof xlFromApp !== 'function') return false;
    if (xlFromApp.__xlt) return true;
    if (!XMAP.posetrappe3030mesure) XMAP.posetrappe3030mesure = 'Trappes 30x30';
    var f0 = xlFromApp;
    var w = function (ug) {
      var A = f0.apply(this, arguments);
      try {
        var MF = tachesDe(ug).filter(function (t) { return t && !t.deleted && /^Mur froid/i.test(String(t.prest || '')); });
        if (MF.length) { if (!A) { var v = typeof vteOf === 'function' ? vteOf(ug) : null; A = { date: String((v && v.date) || '').slice(0, 10), P: {} }; }
          if (A.P['Murs froids'] !== 'oui') A.P['Murs froids'] = MF.some(ouverte) ? 'non' : 'oui'; }
      } catch (e) { console.warn('Excel murs froids', e); }
      return A;
    };
    w.__xlt = 1; window.xlFromApp = w;
    return true;
  } catch (e) { return false; }
}
/* rappel : VTE faites depuis la dernière synchro du fichier */
function depuis() { try { var o = window.__xldSrc; if (o && o.le) return String(o.le).slice(0, 10); var R = (window.EVO_XLD || {}).R; return R && R.le ? String(R.le).slice(0, 10) : ''; } catch (e) { return ''; } }
function rappel() {
  var s = document.getElementById('xldS'); if (!s || document.getElementById('xltN')) return;
  var d0 = depuis(), td = (function () { try { return today(); } catch (e) { return new Date().toISOString().slice(0, 10); } })(), n = 0, vu = {};
  try { Object.values((typeof DB !== 'undefined' && DB.vtes) || {}).forEach(function (v) { if (!v || v.deleted || !v.ug || vu[v.ug]) return; var d = String(v.date || '').slice(0, 10); if (d && d <= td && (!d0 || d >= d0)) { vu[v.ug] = 1; n++; } }); } catch (e) { }
  var box = s.closest('.row') || s.parentNode; if (!box) return;
  box.insertAdjacentHTML('afterend', '<div id="xltN" class="small" style="margin-top:4px;padding:6px 8px;border-radius:8px;background:' + (n ? '#fde9d7;color:#a34a00' : '#dff3e0;color:#1b5e20') + '">' +
    (n ? '📝 <b>' + n + ' VTE</b> faite(s) depuis la dernière synchro' + (d0 ? ' (' + d0.split('-').reverse().join('/') + ')' : '') + ' : appuie sur « 🔄 Synchroniser mon planning Excel » pour écrire leurs tâches (« non ») dans Infos Dossiers.'
      : '✔ Infos Dossiers à jour des VTE de l\'appli.') + ' Les trappes 30×30 et les murs froids sont aussi reportés.</div>');
}
var n = 0; (function t() { if (brancher() || ++n > 120) return; setTimeout(t, 500); })();
var t0 = null; window.addEventListener('hashchange', function () { brancher(); });
(function attendre() { var app = document.getElementById('app'); if (!app) return setTimeout(attendre, 500);
  new MutationObserver(function () { clearTimeout(t0); t0 = setTimeout(function () { try { rappel(); } catch (e) { } }, 250); }).observe(app, { childList: true, subtree: true }); })();
window.EvoludXlTaches = { brancher: brancher, rappel: rappel };
})();

/* Évolud – ☢️ diags amiante reçus du bouton Gamma (v1.0) · fait par Saïd OUFQIR
 * Le bouton « 🔄 Gamma → Évolud » (gdiag.js) analyse chaque nouveau rapport amiante déposé dans Gamma et envoie les résumés
 * au serveur (params gdaD1…gdaDn + gdaMeta). Ici, l'appli les range dans la fiche de chaque logement (log.dga, comme un PDF
 * importé à la main) : ils apparaissent dans la carte ☢️, l'analyse par tâche, les diags complémentaires du jour et le tableau
 * « Synt. Logements allégés » (codes Pp / Hn…). Un rapport déjà rangé (même fichier) n'est jamais réécrit.
 * Seuls conducteur / chef / direction rangent (évite les doublons). Rien d'autre n'est modifié.
 */
(function () {
'use strict';
if (window.__evGda) return; window.__evGda = 1;
var KL = 'evolud_diagam_res_v1', KA = 'evolud_gda_le';
var peut = function () { try { return typeof ME !== 'undefined' && ME && typeof can === 'function' && can('conducteur', 'chef', 'direction'); } catch (e) { return false; } };
var local = function () { try { return JSON.parse(localStorage.getItem(KL) || '{}') || {}; } catch (e) { return {}; } };
var resOf = function (ug) { try { if (window.EvoludDiag && EvoludDiag.resOf) return EvoludDiag.resOf(ug); } catch (e) { } return local()[ug] || null; };
function meta() { try { var m = DB.params && DB.params.gdaMeta; return m && !m.deleted && m.v && m.v.n ? m.v : null; } catch (e) { return null; } }
function lire(m) {
  try { var s = ''; for (var i = 1; i <= m.n; i++) { var p = DB.params['gdaD' + i]; if (!p || p.deleted || typeof p.v !== 'string') return null; s += p.v; }
    var d = JSON.parse(s); return d && d.r ? d : null; } catch (e) { console.warn('diags Gamma : lecture', e); return null; }
}
var enCours = false;
function ranger() {
  if (enCours || !peut() || typeof setLog !== 'function') return; enCours = true;
  try {
    var m = meta(); if (!m) return; var deja = ''; try { deja = localStorage.getItem(KA) || ''; } catch (e) { }
    if (deja === String(m.le)) return;
    var d = lire(m); if (!d) return;
    var L = local(), n = [], am = 0, co = 0;
    Object.keys(d.r).forEach(function (ug) {
      try { if (typeof SEEDMAP !== 'undefined' && !SEEDMAP[ug]) return; } catch (e) { }   /* v6.44 : logement hors Évolud ignoré */
      var r = d.r[ug], old = resOf(ug); if (!r || !r.v) return;
      if (old && (old.gk === r.gk || (old.file && old.file === r.file) || ((old.at || 0) > (r.at || 0) && !old.gk))) return;   // même rapport, ou import manuel plus récent
      L[ug] = r;
      try { if (typeof SEEDMAP === 'undefined' || SEEDMAP[ug]) setLog(ug, { dga: r }); } catch (e) { console.warn('diags Gamma : rangement ' + ug, e); }
      n.push(ug); if (r.am === 'OUI') am++; if (r.compl === 'OUI') co++;
    });
    try { localStorage.setItem(KL, JSON.stringify(L)); } catch (e) { }
    try { localStorage.setItem(KA, String(m.le)); } catch (e) { }
    if (n.length) {
      try { if (typeof toast === 'function') toast('☢️ ' + n.length + ' nouveau(x) diag(s) amiante reçu(s) de Gamma' + (am ? ' · ' + am + ' avec amiante' : '') + (co ? ' · ' + co + ' complément(s) à demander' : ''), 6000); } catch (e) { }
      try { if (window.EvoludDiagTaches && EvoludDiagTaches.memoriser) setTimeout(EvoludDiagTaches.memoriser, 1500); } catch (e) { }
      try { var h = location.hash || ''; if (typeof render === 'function' && (/diagam/.test(h) || n.some(function (u) { return h.indexOf(u) >= 0; }))) setTimeout(render, 300); } catch (e) { }
    }
  } catch (e) { console.warn('diags Gamma', e); }
  finally { enCours = false; }
}
(window.EVX_READY || Promise.resolve()).then(function () { setTimeout(ranger, 9000); setInterval(ranger, 60000); });
window.addEventListener('hashchange', function () { setTimeout(ranger, 2000); });
window.EvoludDiagGamma = { ranger: ranger, meta: meta };
})();

/* Évolud – 🏁 VTS : faites / programmées / à programmer / projection (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « savoir quels logements sont faits en VTS et lesquels sont projetés en VTS ; chaque jour, avec le bouton
 * Gamma déjà existant, remonter les logements terminés (donc à faire en VTS, en projection), séparés de ceux faits en VTS ».
 * Lit uniquement ce que le bouton « 🔄 Gamma → Évolud » rapporte déjà chaque jour (window.GAMMA : dates de VTS, RDV VTS,
 * fin de travaux, étapes Réalisation / Réception, réserves), plus les dates saisies dans l'appli, le planning Excel importé
 * (statut VTS SR / AR) et les tâches. Rien n'est écrit. Écran #/vtsx + carte sur l'accueil + Excel.
 *  1) ✅ VTS faites (date, avec / sans réserves)
 *  2) 📅 VTS programmées (RDV VTS à venir dans Gamma)
 *  3) 🏁 Travaux terminés → VTS à programmer (date projetée = fin des travaux + 5 jours ouvrés, jamais avant aujourd'hui)
 *  4) 🔨 Projection : travaux en cours ou planifiés → VTS prévue (fin des travaux + 5 jours ouvrés)
 */
(function () {
'use strict';
if (window.__evVts) return; window.__evVts = 1;
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var iso = function (d) { var x = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return x.toISOString().slice(0, 10); };
var auj = function () { try { if (typeof today === 'function') return today(); } catch (e) { } return iso(new Date()); };
var fr = function (s) { return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10).split('-').reverse().join('/') : (s || ''); };
var d10 = function (s) { s = String(s || ''); var m = s.match(/^(\d{4}-\d{2}-\d{2})/); if (m) return m[1]; m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
function ouvres(d, n) { var x = new Date(d + 'T12:00:00'); while (n > 0) { x.setDate(x.getDate() + 1); var w = x.getDay(); if (w && w !== 6) n--; } return iso(x); }
var okPh = function (p) { if (!p) return false; var t = (String(p[0] || '') + ' ' + String(p[1] || '')).trim(); return /\bok\b|effectu|valid|r[ée]alis|termin|fait/i.test(t) && !/annul|attente|en cours|à faire|a faire|non/i.test(t); };
var annule = function (ug) { try { var X = window.EVO_XLD || {}; return (X.A || []).indexOf(String(ug)) >= 0 || /^annul/i.test(((X.D || {})[ug] || [])[0] || ''); } catch (e) { return false; } };
var dansCh = function (ug) { try { return typeof inCh === 'function' ? inCh(ug) : true; } catch (e) { return true; } };
var chDe = function (ug) { try { return window.PDC && PDC.chOf ? PDC.chOf(ug) : ''; } catch (e) { return ''; } };
var CHN = { E1: 'Évolud 1', E2: 'Évolud 2', E3: 'Évolud 3', P: '2027-28' };
function tousUg() { try { return (SEED.logements || []).map(function (s) { return String(s.ug); }); } catch (e) { return Object.keys(window.GAMMA || {}); } }
function finRows() { try { var R = {}; FIN.previsions(FIN.agg()).rows.forEach(function (r) { R[r.ug] = r; }); return R; } catch (e) { return {}; } }

function classer() {
  var td = auj(), G = window.GAMMA || {}, R = finRows(), X = (window.EVO_XLD || {}).D || {}, out = { faite: [], prog: [], aprog: [], proj: [], att: [] };
  tousUg().forEach(function (ug) {
    if (annule(ug) || !dansCh(ug)) return;
    var g = G[ug] || {}, l = {}, mt = {}; try { l = log(ug) || {}; } catch (e) { } try { mt = (window.MT && MT.ug && MT.ug[ug]) || {}; } catch (e) { }
    var xs = String((X[ug] || [])[0] || ''), r = R[ug] || {};
    var vtsG = (g.vts || []).map(d10).filter(function (d) { return d && d <= td; }).sort().pop() || '';
    var dV = d10(l.vts) || d10(mt.vts) || vtsG;
    var rec = okPh((g.ph || [])[3]) || /^VTS\s*(SR|AR|r[ée]alis)/i.test(xs) || /^VTS réalisée/i.test(l.statutApp || l.st || '');
    var base = { ug: ug, a: l.a || g.a || '', v: l.v || g.v || '', ch: chDe(ug), mt: r.mt || 0, lim: r.limVTS || '', s: l.s || r.s || '' };
    if (dV || rec) {
      var resO = (g.res || []).filter(function (x) { return x && !(x.levee || x.ok || /lev[ée]e|sold[ée]e|clos/i.test(String(x.st || x.etat || ''))); }).length;
      var ar = /^VTS\s*AR/i.test(xs) || resO > 0;
      out.faite.push(Object.assign(base, { d: dV, ar: ar, nRes: resO, src: dV ? (l.vts ? 'appli' : vtsG ? 'Gamma' : 'Gamma') : (xs ? 'planning Excel' : 'Gamma (étape Réception)') }));
      return;
    }
    var rdv = d10(g.vtsRdv);
    if (rdv && rdv > td) { out.prog.push(Object.assign(base, { d: rdv, h: String(g.vtsRdv || '').slice(11, 16) })); return; }
    /* v6.43 (fait par Saïd OUFQIR) : commande officielle + PGC pas reçus → aucune date (ni travaux, ni VTS projetée, ni limite) */
    var cvA = null; try { cvA = window.cmdVal ? cmdVal(ug) : null; } catch (e) { }
    if (cvA && cvA.wait) { out.att.push(Object.assign(base, { lim: '', d: '', pq: cvA.src || 'commande non validée' })); return; }
    /* v6.42 (fait par Saïd OUFQIR) : règle stricte — une VTS ne se déclenche que quand TOUS les travaux prévus sont finis.
       Preuve affichée pour chaque logement. La date de fin prévue dans Gamma ne suffit plus. */
    var fin = d10(g.fin) || d10(mt.fin), T = []; try { T = (typeof tachesOf === 'function' ? tachesOf(ug) : []).filter(function (t) { return t && !t.deleted; }); } catch (e) { }
    var nF = T.filter(function (t) { return ['terminee', 'gamma'].indexOf(t.statut) >= 0; }).length, nT = T.length;
    var pR = (g.ph || [])[2], txR = String((pR && pR[0]) || '').trim();
    var realOk = /^ok$|^termin|^valid|^effectu|^r[ée]alis[ée]/i.test(txR) && !/annul|attente|cours|faire|non/i.test(txR);
    var preuve = [];
    if (txR) preuve.push('Gamma Réalisation : « ' + txR + ' »'); else preuve.push('Gamma Réalisation : non lue');
    preuve.push(nT ? 'tâches Évolud : ' + nF + '/' + nT + ' terminées' : 'aucune tâche dans Évolud');
    if (fin) preuve.push('fin prévue ' + fr(fin));
    var finis = nT ? nF === nT : realOk;   /* tâches Évolud toutes finies, ou (sans tâche) étape Réalisation OK dans Gamma */
    if (nT && nF < nT) finis = false;                            /* une seule tâche ouverte = travaux pas finis */
    if (finis) {
      var proj = fin && fin <= td ? ouvres(fin, 5) : ouvres(td, 5); if (proj < td) proj = ouvres(td, 2);
      out.aprog.push(Object.assign(base, { fin: fin, d: proj, pq: preuve.join(' · ') }));
      return;
    }
    if (fin || nT || txR) {
      var dP = fin && fin > td ? ouvres(fin, 5) : '';
      out.proj.push(Object.assign(base, { fin: fin, d: dP, deb: d10(g.deb), pq: preuve.join(' · '), depasse: !!(fin && fin <= td) }));
    }
  });
  var tri = function (k) { return function (a, b) { return (a[k] || '9').localeCompare(b[k] || '9') || a.ug.localeCompare(b.ug); }; };
  out.faite.sort(function (a, b) { return (b.d || '').localeCompare(a.d || '') || a.ug.localeCompare(b.ug); });
  out.prog.sort(tri('d')); out.aprog.sort(tri('d')); out.proj.sort(tri('d')); out.att.sort(function (x, y) { return x.ug.localeCompare(y.ug); });
  return out;
}
var kE = function (n) { return n ? (Math.round(n / 100) / 10).toLocaleString('fr-FR') + ' k€' : '–'; };
var som = function (L) { return L.reduce(function (s, x) { return s + (x.mt || 0); }, 0); };
function table(L, cols) {
  if (!L.length) return '<div class="mut small">Aucun logement.</div>';
  return '<div style="overflow:auto"><table class="t small"><tr>' + cols.map(function (c) { return '<th>' + c[0] + '</th>'; }).join('') + '</tr>' +
    L.map(function (o) { return '<tr>' + cols.map(function (c) { return '<td>' + c[1](o) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table></div>';
}
var cUg = ['UG', function (o) { return '<a href="#/logement/' + encodeURIComponent(o.ug) + '">' + E(o.ug) + '</a>' + (o.ch ? '<br><span class="mut">' + (CHN[o.ch] || o.ch) + '</span>' : ''); }];
var cAd = ['Adresse', function (o) { return E(o.a) + (o.v ? '<br><span class="mut">' + E(o.v) + '</span>' : ''); }];
var cMt = ['Montant', function (o) { return kE(o.mt); }];
var cLim = ['VTS au plus tard', function (o) { return o.lim ? '<span style="color:' + (o.d && o.d > o.lim ? 'var(--red,#C00000)' : 'inherit') + '">' + fr(o.lim) + '</span>' : '–'; }];
var ouvert = { faite: false, prog: true, aprog: true, proj: true, att: false };
function pageVts() {
  if (typeof ME === 'undefined' || !ME || ME.role === 'ouvrier') return go('#/home');
  try { title('🏁 VTS faites / à faire'); } catch (e) { }
  var C = classer(), td = auj(), retard = C.aprog.concat(C.prog, C.proj).filter(function (o) { return o.lim && o.d && o.d > o.lim; }).length;
  var sec = function (k, ic, t, sous, L, cols, coul) {
    return '<div class="card" style="border-left:5px solid ' + coul + '"><div class="row" style="cursor:pointer" data-vx="' + k + '"><h3 class="grow" style="margin:0">' + ic + ' ' + t + ' (' + L.length + ')</h3><span class="small">' + kE(som(L)) + ' ' + (ouvert[k] ? '▲' : '▼') + '</span></div><div class="small mut">' + sous + '</div>' +
      '<div style="margin-top:6px;display:' + (ouvert[k] ? 'block' : 'none') + '">' + table(L, cols) + '</div></div>';
  };
  var G = window.GAMMA || {}, maj = ''; try { var m = DB.params.gammaMaj && DB.params.gammaMaj.v; maj = m && (m.le || m.at || m.date) ? ' · données Gamma du ' + (typeof m.le === 'number' ? new Date(m.le).toLocaleString('fr-FR') : fr(String(m.le || m.at || m.date))) : ''; } catch (e) { }
  $('#app').innerHTML = '<div class="card" style="background:linear-gradient(135deg,#1F3864,#2F5597);color:#fff;border:0"><div class="row"><b class="grow" style="font-size:18px">🏁 VTS faites / à faire</b><span class="small" style="opacity:.85">au ' + fr(td) + E(maj) + '</span></div>' +
    '<div class="kpis" style="margin-top:8px"><div class="kpi g"><div class="v">' + C.faite.length + '</div><div class="l">✅ VTS faites</div></div><div class="kpi"><div class="v">' + C.prog.length + '</div><div class="l">📅 programmées</div></div><div class="kpi o"><div class="v">' + C.aprog.length + '</div><div class="l">🏁 terminés, VTS à programmer</div></div><div class="kpi"><div class="v">' + C.proj.length + '</div><div class="l">🔨 travaux pas finis</div></div>' + (C.att.length ? '<div class="kpi"><div class="v">' + C.att.length + '</div><div class="l">⏸️ attente commande + PGC</div></div>' : '') + (retard ? '<div class="kpi r"><div class="v">' + retard + '</div><div class="l">⚠️ VTS prévue après la limite</div></div>' : '') + '</div>' +
    '<div class="small" style="opacity:.9;margin-top:6px">Mis à jour chaque jour par le bouton « 🔄 Gamma → Évolud » (dates de VTS, RDV, fin de travaux, étapes Réalisation / Réception).</div>' +
    '<div class="row noprint" style="margin-top:8px"><button type="button" class="btn sm" id="vxXl" style="background:#fff;color:#1F3864">⬇️ Excel</button><a class="btn sm sec" href="#/avts">🏁 Terminés (tâches de l\'appli)</a></div></div>' +
    sec('aprog', '🏁', 'Travaux terminés → VTS à programmer', 'Uniquement les logements dont TOUS les travaux prévus sont finis (toutes les tâches Évolud terminées ; sans tâche : étape Réalisation « Ok » dans Gamma). VTS ni faite ni programmée. La colonne Preuve dit pourquoi.', C.aprog,
      [cUg, cAd, ['Fin des travaux', function (o) { return fr(o.fin) || '–'; }], ['VTS projetée', function (o) { return '<b>' + fr(o.d) + '</b>'; }], cLim, ['Preuve', function (o) { return '<span class="mut">' + E(o.pq) + '</span>'; }], cMt], 'var(--orange,#e8892b)') +
    sec('prog', '📅', 'VTS programmées', 'RDV de VTS à venir dans le planning Gamma.', C.prog, [cUg, cAd, ['RDV VTS', function (o) { return '<b>' + fr(o.d) + '</b>' + (o.h && o.h !== '00:00' ? ' ' + E(o.h) : ''); }], cLim, cMt], 'var(--blue,#2F5597)') +
    sec('proj', '🔨', 'Travaux pas encore finis', 'Au moins une tâche encore ouverte (ou Réalisation pas « Ok » dans Gamma). VTS projetée = fin prévue + 5 jours ouvrés ; « fin dépassée » = la date prévue est passée mais les travaux ne sont pas finis.', C.proj, [cUg, cAd, ['Travaux', function (o) { return (o.deb ? fr(o.deb) + ' → ' : '→ ') + (fr(o.fin) || '?') + (o.depasse ? '<br><b style="color:var(--red,#C00000)">fin dépassée</b>' : ''); }], ['VTS projetée', function (o) { return o.d ? '<b>' + fr(o.d) + '</b>' : '<span class="mut">à recaler</span>'; }], cLim, ['Preuve', function (o) { return '<span class="mut">' + E(o.pq) + '</span>'; }], cMt], '#8a96a8') +
    (C.att.length ? sec('att', '⏸️', 'En attente commande officielle + PGC', 'VTE faites, mais le client n\'a pas encore envoyé la commande officielle ni le PGC : on ne déclenche pas les travaux, donc aucune date n\'est calculée. Date de réception à saisir dans 🧰 Options → « Commande + PGC ».', C.att, [cUg, cAd, ['Pourquoi', function (o) { return '<span class="mut">' + E(o.pq) + '</span>'; }], cMt], '#b0892b') : '') +
    sec('faite', '✅', 'VTS faites', 'Date de VTS (appli, Gamma ou planning Excel). AR = avec réserves.', C.faite, [cUg, cAd, ['VTS le', function (o) { return o.d ? '<b>' + fr(o.d) + '</b>' : '<span class="mut">date non connue</span>'; }], ['Réserves', function (o) { return o.ar ? '<span style="color:var(--orange,#e8892b)">AR' + (o.nRes ? ' · ' + o.nRes + ' ouverte(s)' : '') + '</span>' : 'SR'; }], ['Source', function (o) { return '<span class="mut">' + E(o.src) + '</span>'; }], cMt], 'var(--green,#2e7d32)');
  document.querySelectorAll('[data-vx]').forEach(function (h) { h.onclick = function () { ouvert[h.dataset.vx] = !ouvert[h.dataset.vx]; pageVts(); }; });
  document.getElementById('vxXl').onclick = function () { excel(C); };
}
function excel(C) {
  var W = window.EvoludDiagTaches && EvoludDiagTaches.classeur; if (!W) { try { toast('Export indisponible'); } catch (e) { } return; }
  var L = function (k, lib, L0) { return L0.map(function (o) { return [lib, CHN[o.ch] || o.ch || '', +o.ug || o.ug, o.a, o.v, o.fin ? fr(o.fin) : '', o.d ? fr(o.d) : '', o.lim ? fr(o.lim) : '', k === 'faite' ? (o.ar ? 'AR' : 'SR') : '', o.pq || o.src || '', Math.round((o.mt || 0) * 100) / 100]; }); };
  var H = [['Catégorie', 'Chantier', 'UG', 'Adresse', 'Ville', 'Fin des travaux', 'Date VTS (faite / RDV / projetée)', 'VTS au plus tard', 'Réserves', 'Détail', 'Montant €']];
  var rows = H.concat(L('aprog', 'Terminé → VTS à programmer', C.aprog), L('prog', 'VTS programmée', C.prog), L('proj', 'Travaux pas finis', C.proj), L('att', 'Attente commande + PGC', C.att), L('faite', 'VTS faite', C.faite));
  var b = W([['VTS', rows, [24, 10, 9, 28, 20, 13, 18, 14, 9, 30, 11]]]);
  var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'VTS_faites_et_a_faire_' + auj() + '.xlsx'; document.body.appendChild(a); a.click(); a.remove();
}
/* carte sur l'accueil */
function carteAccueil() {
  try {
    if (typeof ME === 'undefined' || !ME || ME.role === 'ouvrier') return;
    if (!/^#\/(home)?$/.test(location.hash || '#/home') || document.getElementById('vxHome')) return;
    var app = document.getElementById('app'); if (!app || !app.firstElementChild) return;
    var C = classer();
    var h = '<div class="card" id="vxHome" style="cursor:pointer" onclick="location.hash=\'#/vtsx\'"><div class="row"><b class="grow">🏁 VTS</b><span class="small">✅ <b>' + C.faite.length + '</b> faites · 📅 <b>' + C.prog.length + '</b> programmées · <b style="color:var(--orange,#e8892b)">🏁 ' + C.aprog.length + ' à programmer</b> · 🔨 ' + C.proj.length + ' travaux pas finis ›</span></div></div>';
    var ref = document.getElementById('dgtHome') || document.getElementById('cosHome'); if (ref) ref.insertAdjacentHTML('afterend', h); else app.insertAdjacentHTML('afterbegin', h);
  } catch (e) { console.warn('carte VTS', e); }
}
var t0 = null;
(window.EVX_READY || Promise.resolve()).then(function () {
  (function reg() { if (typeof routes === 'undefined') return setTimeout(reg, 300); routes.vtsx = pageVts; if (/^#\/vtsx/.test(location.hash) && typeof render === 'function') render(); })();
  (function attendre() { var app = document.getElementById('app'); if (!app) return setTimeout(attendre, 500);
    new MutationObserver(function () { clearTimeout(t0); t0 = setTimeout(carteAccueil, 300); }).observe(app, { childList: true, subtree: true }); carteAccueil(); })();
  try { if (window.ACTIONS && ACTIONS.unshift) ACTIONS.unshift(['VTS faites / à faire (projection)', '#/vtsx', '🏁']); } catch (e) { }
});
window.EvoludVTS = { classer: classer };
})();

/* Évolud – 👤 locataire de Gamma dans la fiche VTE + 🆕 nouveautés Gamma du jour (v1.0) · fait par Saïd OUFQIR
 * 1) Fiche VTE (#/vte/UG) : si « Locataire » ou « Téléphone » est vide, on le remplit avec ce que le bouton Gamma a lu sur la page
 *    Dossier (nom, prénom, téléphone). Une petite mention « repris de Gamma » s'affiche ; rien n'est écrasé, et c'est enregistré
 *    avec la VTE (brouillon ou validation), comme une saisie à la main.
 * 2) Accueil : carte « 🆕 Nouveautés Gamma » = ce que le dernier passage du bouton Gamma a trouvé de nouveau (étapes, RDV VTE,
 *    travaux, VTS, bons de commande, locataires), d'après gammaMaj.v.nouv.
 */
(function () {
'use strict';
if (window.__evLoc) return; window.__evLoc = 1;
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var telFr = function (t) { t = String(t || '').replace(/[^\d+]/g, ''); if (/^33\d{9}$/.test(t)) t = '0' + t.slice(2); if (/^\+33\d{9}$/.test(t)) t = '0' + t.slice(3); return /^0\d{9}$/.test(t) ? t.replace(/(\d{2})(?=\d)/g, '$1 ').trim() : t; };
function locGamma(ug) { try { var g = (window.GAMMA || {})[ug], L = g && g.loc; if (!L) return null; return { nom: String(L[0] || '').trim(), tel: telFr(L[1]), mail: String(L[2] || '').trim() }; } catch (e) { return null; } }
function remplirVte() {
  var m = String(location.hash).match(/^#\/vte\/(\d{5,7})/); if (!m) return;
  var ln = document.getElementById('ln'), lt = document.getElementById('lt'); if (!ln || !lt || ln.dataset.gl) return;
  ln.dataset.gl = '1';
  var g = locGamma(m[1]); if (!g || (!g.nom && !g.tel)) return;
  var mis = [];
  if (!ln.value.trim() && g.nom) { ln.value = g.nom; mis.push('nom'); }
  if (!lt.value.trim() && g.tel) { lt.value = g.tel; mis.push('téléphone'); }
  if (!mis.length) return;
  var p = ln.closest('.row') || ln.parentNode;
  if (p) p.insertAdjacentHTML('afterend', '<div class="small" id="glNote" style="margin:4px 0;padding:5px 8px;border-radius:8px;background:#e8f0fb;color:#1F3864">👤 ' + mis.join(' et ') + ' du locataire repris de Gamma' + (g.mail ? ' · ✉️ ' + E(g.mail) : '') + ' : vérifie avec le locataire, c\'est enregistré avec la VTE.</div>');
}
function carteNouv() {
  try {
    if (typeof ME === 'undefined' || !ME || ME.role === 'ouvrier') return;
    if (!/^#\/(home)?$/.test(location.hash || '#/home') || document.getElementById('gnHome')) return;
    var app = document.getElementById('app'); if (!app || !app.firstElementChild) return;
    var v = DB.params && DB.params.gammaMaj && DB.params.gammaMaj.v; if (!v || !Array.isArray(v.nouv)) return;
    var N = v.nouv, quand = (v.date ? v.date.split('-').reverse().join('/') : '') + (v.heure ? ' à ' + v.heure : '');
    var h = '<div class="card" id="gnHome"><div class="row" style="cursor:pointer" id="gnT"><b class="grow">🆕 Nouveautés Gamma</b><span class="small">' + (N.length ? '<b>' + N.length + '</b> logement(s) · ' : 'rien de nouveau · ') + E(quand) + (N.length ? ' ▼' : '') + '</span></div>' +
      (N.length ? '<div id="gnL" class="small" style="display:none;max-height:300px;overflow:auto;margin-top:6px;line-height:1.55">' + N.map(function (x) { var u = (x.match(/^(?:🆕\s*)?(\d{5,7})/) || [])[1]; return u ? '<a href="#/logement/' + u + '">' + E(x) + '</a>' : E(x); }).join('<br>') + '</div>' : '') + '</div>';
    var ref = document.getElementById('vxHome') || document.getElementById('dgtHome') || document.getElementById('cosHome'); if (ref) ref.insertAdjacentHTML('afterend', h); else app.insertAdjacentHTML('afterbegin', h);
    var t = document.getElementById('gnT'), l = document.getElementById('gnL'); if (t && l) t.onclick = function () { l.style.display = l.style.display === 'none' ? 'block' : 'none'; };
  } catch (e) { console.warn('nouveautés Gamma', e); }
}
var t0 = null;
(window.EVX_READY || Promise.resolve()).then(function () {
  (function attendre() { var app = document.getElementById('app'); if (!app) return setTimeout(attendre, 500);
    new MutationObserver(function () { clearTimeout(t0); t0 = setTimeout(function () { remplirVte(); carteNouv(); }, 250); }).observe(app, { childList: true, subtree: true }); remplirVte(); carteNouv(); })();
});
window.EvoludLocGamma = { locGamma: locGamma };
})();

/* Évolud – 💡 VTE assistée : prestations habituelles des logements similaires + ⚡ saisie rapide en une phrase (v1.0) · fait par Saïd OUFQIR
 * Idées reprises (en vrai) d'une maquette concurrente : dans la fiche VTE (#/vte/UG), au-dessus de « Prestations à réaliser » :
 *  1) 💡 Logements similaires : à partir des VTE déjà faites dans Évolud, même scénario (sinon même ville), on affiche les
 *     prestations relevées le plus souvent (x / n logements) et la quantité habituelle (médiane) pour les tâches à quantité.
 *     Bouton « Cocher les habituelles » : met « À faire » sur ces prestations si elles sont encore vides (rien n'est décoché).
 *     Les quantités habituelles s'affichent en gris dans les cases vides (indication seulement, rien n'est rempli à ta place).
 *  2) ⚡ Saisie rapide : « 2 trappes BP, mur froid RDC 14 m², VMC, rampant escalier » (clavier ou dictée 🎤 de l'iPhone) →
 *     coche les prestations reconnues et remplit les quantités (m², ml, u) ; ce qui n'est pas compris est listé.
 * Ne fait qu'appuyer sur les boutons existants de la fiche et remplir ses cases : l'enregistrement reste celui de la VTE.
 */
(function () {
'use strict';
if (window.__evVtePlus) return; window.__evVtePlus = 1;
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var nrm = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9²]+/g, ' ').trim(); };
var fr = function (v) { return String(Math.round(v * 100) / 100).replace('.', ','); };
var ACTIF = /^(a_faire|fait|dp)$/;
function prests() { try { return (SEED.prestations || []).map(function (p) { return p.n; }); } catch (e) { return []; } }
function unite(pr) { try { var N = window.EVO_V623 && EVO_V623.NP; var p = N && N.filter(function (x) { return x.n === pr; })[0]; return p ? p.u : ''; } catch (e) { return ''; } }
function med(a) { a = a.filter(function (x) { return x != null && isFinite(x); }).sort(function (x, y) { return x - y; }); if (!a.length) return null; var m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }

/* ---------- 1) logements similaires ---------- */
function similaires(ug) {
  var l = {}; try { l = log(ug) || {}; } catch (e) { }
  var V = []; try { V = Object.values(DB.vtes || {}).filter(function (v) { return v && !v.deleted && v.ug && String(v.ug) !== String(ug) && v.prest && Object.keys(v.prest).some(function (k) { return ACTIF.test(v.prest[k]); }); }); } catch (e) { }
  var sc = String(l.s || ''), ville = nrm(l.v), base = 'même scénario ' + sc;
  var S = sc ? V.filter(function (v) { var x = {}; try { x = log(v.ug) || {}; } catch (e) { } return String(x.s || '') === sc; }) : [];
  if (S.length < 3 && ville) { S = V.filter(function (v) { var x = {}; try { x = log(v.ug) || {}; } catch (e) { } return nrm(x.v) === ville; }); base = 'même ville'; }
  if (S.length < 3) return null;
  var C = {}, Q = {};
  S.forEach(function (v) { var vq = {}; try { vq = (log(v.ug) || {}).vq || {}; } catch (e) { }
    Object.keys(v.prest).forEach(function (k) { if (!ACTIF.test(v.prest[k])) return; C[k] = (C[k] || 0) + 1; if (vq[k] && vq[k].q != null) (Q[k] = Q[k] || []).push(+vq[k].q); }); });
  var L = Object.keys(C).map(function (k) { return { n: k, c: C[k], q: Q[k] ? med(Q[k]) : null, u: unite(k) }; }).filter(function (x) { return x.c / S.length >= 0.4; }).sort(function (a, b) { return b.c - a.c; });
  return { n: S.length, base: base, L: L };
}
function seg(pr) { try { return document.querySelector('.seg[data-n="' + CSS.escape(pr) + '"]'); } catch (e) { return null; } }
function cocher(pr) { var s = seg(pr); if (!s) return false; if (s.querySelector('button.on[data-v]:not([data-v=""])')) return false; var b = s.querySelector('button[data-v="a_faire"]'); if (!b) return false; b.click(); return true; }
function qte(pr, v) { try { var box = document.querySelector('[data-vq="' + CSS.escape(pr) + '"]'), i = box && box.querySelector('[data-vqq]'); if (!i) return false; i.value = fr(v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return true; } catch (e) { return false; } }

/* ---------- 2) saisie rapide ---------- */
var SYN = [[/30\s*[x*]?\s*30/, '30x30'], [/\brempl|remplac/, 'rempl'], [/\bvmc\b/, 'vmc'], [/\bvmr\b/, 'vmr'], [/\bsdb\b|salle de bain/, 'sdb'], [/\bpe\b|porte d entree/, 'pe'], [/porte fenetre|\bpf\b/, 'porte fenetre'], [/menuiseries?\b/, 'mext'],
  [/murs? froids?/, 'mur froid'], [/\brdc\b|bas\b/, 'rdc'], [/etage|haut\b/, 'etage'], [/radiateurs?/, 'radiateurs'], [/devoiement|devoyer/, 'devoiement'], [/trappes?/, 'trappes'], [/soufflage|souffler|insuffl/, 'soufflage'], [/rampants?/, 'rampant'], [/detalonn/, 'detalonnage'], [/combles?/, 'combles'], [/plancher/, 'plancher'], [/main courante/, 'main courante'], [/garde corps/, 'garde corps']];
function reconnaitre(seg0, P) {
  var t = ' ' + nrm(seg0) + ' ', mots = [];
  SYN.forEach(function (s) { if (s[0].test(t)) mots.push(s[1]); });
  t.split(' ').filter(function (w) { return w.length >= 3 && !/^\d/.test(w) && ['les', 'des', 'une', 'pour', 'avec', 'dans', 'sur', 'faire', 'creation'].indexOf(w) < 0; }).forEach(function (w) { mots.push(w); });
  var best = null, bs = 0;
  P.forEach(function (p) { var n = ' ' + nrm(p) + ' ', sc = 0; mots.forEach(function (m) { if (n.indexOf(' ' + m + ' ') >= 0 || n.indexOf(' ' + m) >= 0) sc += m.length; });
    if (/\bbp\b/.test(t) && /\bbp\b/.test(n)) sc += 3; if (/\bbs\b/.test(t) && /\bbs\b/.test(n)) sc += 3; if (/\bbp\b/.test(t) && /\bbs\b/.test(n) && !/\bbp\b/.test(n)) sc -= 5; if (/\bbs\b/.test(t) && /\bbp\b/.test(n) && !/\bbs\b/.test(n)) sc -= 5;
    if (sc > bs) { bs = sc; best = p; } });
  return bs >= 4 ? best : null;
}
function rapide(txt) {
  var P = prests().filter(function (p) { return seg(p); }), ok = [], ko = [];
  String(txt || '').split(/[,;\n]+|\s+et\s+|\s+puis\s+/i).map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (s) {
    var pr = reconnaitre(s, P); if (!pr) { ko.push(s); return; }
    var m = s.replace(/(\d+)[,.](\d+)/g, '$1.$2').match(/(\d+(?:\.\d+)?)\s*(m²|m2|ml|m\b|u\b)?/i), q = m ? +m[1] : null, u = unite(pr), info = '';
    cocher(pr);
    if (q != null && u) { if (qte(pr, q)) info = ' = ' + fr(q) + ' ' + u; }
    else if (q != null && q > 1) info = ' (×' + q + ' : à noter dans les quantités / remarques)';
    ok.push((window.prestLabel ? prestLabel(pr) : pr) + info);
  });
  return { ok: ok, ko: ko };
}

/* ---------- carte dans la fiche VTE ---------- */
function brancher() {
  var m = String(location.hash).match(/^#\/vte\/(\d{5,7})/); if (!m || document.getElementById('vpBox')) return;
  var h3 = [].slice.call(document.querySelectorAll('#app .card h3')).filter(function (x) { return /Prestations à réaliser/.test(x.textContent); })[0]; if (!h3) return;
  var ug = m[1], S = similaires(ug), card = h3.closest('.card');
  var html = '<div class="card" id="vpBox" style="border-left:5px solid #2F5597"><h3>⚡ VTE assistée</h3>' +
    '<label>Saisie rapide (tape ou dicte avec le 🎤 du clavier)</label><textarea id="vpTxt" rows="2" placeholder="ex. 2 trappes BP, mur froid RDC 14 m², VMC, rampant escalier, radiateurs 3"></textarea>' +
    '<div class="row" style="margin-top:6px"><button type="button" class="btn sm" id="vpGo">⚡ Appliquer</button></div><div id="vpRes" class="small" style="margin-top:6px"></div>';
  if (S && S.L.length) {
    html += '<div style="margin-top:10px;border-top:1px solid var(--line,#e3e7ee);padding-top:8px"><b>💡 Habituel sur les logements similaires</b> <span class="small mut">(' + S.n + ' VTE, ' + E(S.base) + ')</span><div class="small" style="margin-top:4px;line-height:1.6">' +
      S.L.map(function (x) { return '• ' + E(window.prestLabel ? prestLabel(x.n) : x.n) + ' <span class="mut">' + x.c + '/' + S.n + '</span>' + (x.q != null && x.u ? ' · <b>≈ ' + fr(x.q) + ' ' + x.u + '</b>' : ''); }).join('<br>') +
      '</div><div class="row" style="margin-top:6px"><button type="button" class="btn sm sec" id="vpHab">✔ Cocher les habituelles</button></div><div class="small mut">Seules les prestations encore vides sont mises « À faire ». Vérifie sur place.</div></div>';
  } else html += '<div class="small mut" style="margin-top:8px">💡 Pas encore assez de VTE similaires pour proposer les prestations habituelles.</div>';
  card.insertAdjacentHTML('beforebegin', html + '</div>');
  document.getElementById('vpGo').onclick = function () { var r = rapide(document.getElementById('vpTxt').value);
    document.getElementById('vpRes').innerHTML = (r.ok.length ? '✔ ' + r.ok.map(E).join(' · ') : '') + (r.ko.length ? '<br><span style="color:var(--orange,#e8892b)">❓ pas compris : ' + r.ko.map(E).join(' · ') + '</span>' : '') || 'Rien de reconnu.';
    if (r.ok.length) document.getElementById('vpTxt').value = r.ko.join(', '); };
  var hb = document.getElementById('vpHab'); if (hb) hb.onclick = function () { var n = 0; S.L.forEach(function (x) { if (cocher(x.n)) n++; }); try { toast(n ? n + ' prestation(s) cochée(s) « À faire »' : 'Elles étaient déjà renseignées'); } catch (e) { } };
  if (S) S.L.forEach(function (x) { if (x.q == null || !x.u) return; try { var i = document.querySelector('[data-vq="' + CSS.escape(x.n) + '"] [data-vqq]'); if (i && !i.value) i.placeholder = 'habituel ≈ ' + fr(x.q); } catch (e) { } });
}
var t0 = null;
(window.EVX_READY || Promise.resolve()).then(function () {
  (function attendre() { var app = document.getElementById('app'); if (!app) return setTimeout(attendre, 500);
    new MutationObserver(function () { clearTimeout(t0); t0 = setTimeout(function () { try { brancher(); } catch (e) { console.warn('VTE assistée', e); } }, 250); }).observe(app, { childList: true, subtree: true }); })();
});
window.EvoludVtePlus = { similaires: similaires, reconnaitre: reconnaitre, rapide: rapide };
})();

/* Évolud – 🧰 Options : une fonction = une option, doublons masqués, accueil à la carte, 📨 Relances, 📊 Rapport de la semaine (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « ajoute d'autres fonctionnalités et rebalaye ce qui est inutile, ça se répète pour rien » ; « toutes ces fonctionnalités,
 * mais pas tout sur la même page : ce doit être des options » ; nettoyage = masquer les doublons (réversible, aucun code supprimé).
 *  - #/options : toutes les fonctions rangées par thème, chacune ouvre son propre écran.
 *  - Doublons masqués (redirigés vers l'écran de référence) : Terminés → VTS et Projection VTS → 🏁 VTS faites / à faire ;
 *    Diags amiante & plomb (ancien) et Nouveaux diags Gamma (scan manuel, remplacé par le bouton Gamma) → ☢️ Diags amiante ;
 *    anciennes versions du Planning général et de la Carte → versions actuelles. Le menu « Plus » ne propose plus ces doublons.
 *  - Accueil à la carte : les cartes ☢️ diags du jour / 🏁 VTS / 🆕 nouveautés Gamma sont remplacées par une ligne de boutons ;
 *    dans Options → « Personnaliser l'accueil », chaque carte de l'accueil peut être masquée ou réaffichée (mémorisé sur l'appareil).
 *  - Nouveaux écrans : #/relances (client : bons de commande non validés, diags complémentaires ; locataires : liens SMS) et
 *    #/hebdo (rapport de la semaine pour la direction, imprimable en PDF). Le PV de VTS signé existant (#/signer/UG) est accessible
 *    depuis les lignes de l'écran 🏁 VTS.
 */
(function () {
'use strict';
if (window.__evOpt) return; window.__evOpt = 1;
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var iso = function (d) { var x = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return x.toISOString().slice(0, 10); };
var auj = function () { try { if (typeof today === 'function') return today(); } catch (e) { } return iso(new Date()); };
var fr = function (s) { return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10).split('-').reverse().join('/') : (s || ''); };
var kE = function (n) { return n ? (Math.round(n / 100) / 10).toLocaleString('fr-FR') + ' k€' : '0 k€'; };
var peut = function () { try { return typeof ME !== 'undefined' && ME && ME.role !== 'ouvrier'; } catch (e) { return false; } };
var annule = function (ug) { try { var X = window.EVO_XLD || {}; return (X.A || []).indexOf(String(ug)) >= 0 || /^annul/i.test(((X.D || {})[ug] || [])[0] || ''); } catch (e) { return false; } };
var dansCh = function (ug) { try { return typeof inCh === 'function' ? inCh(ug) : true; } catch (e) { return true; } };
var ugsCh = function () { try { return (SEED.logements || []).map(function (s) { return String(s.ug); }).filter(function (u) { return !annule(u) && dansCh(u); }); } catch (e) { return []; } };
var lg = function (ug) { try { return log(ug) || {}; } catch (e) { return {}; } };

/* ---------- 1. doublons masqués ---------- */
var REDIR = { avts: '#/vtsx', finvts: '#/vtsx', diags18: '#/diagam', diagscan: '#/diagam', plangen_old: '#/plangen', carte_old: '#/carte' };
function masquer() {
  if (typeof routes === 'undefined') return false;
  Object.keys(REDIR).forEach(function (r) { if (routes[r] && !routes[r].__redir) { var f = function () { location.hash = REDIR[r]; }; f.__redir = 1; routes[r] = f; } });
  try { if (window.ACTIONS && ACTIONS.length) for (var i = ACTIONS.length - 1; i >= 0; i--) { var h = String((ACTIONS[i] || [])[1] || ''); if (Object.keys(REDIR).some(function (r) { return h === '#/' + r || h.indexOf('#/' + r + '?') === 0 || h.indexOf('#/' + r + '/') === 0; })) ACTIONS.splice(i, 1); } } catch (e) { }
  try { if (window.ACTIONS && !ACTIONS.some(function (a) { return a && a[1] === '#/options'; })) ACTIONS.unshift(['🧰 Options : toutes les fonctions', '#/options', '🧰']); } catch (e) { }
  return true;
}

/* ---------- 2. le menu Options ---------- */
var GROUPES = [
  ['☀️ Ma journée', [['#/journee', '📋', 'Ma journée', 'mes tâches et RDV du jour'], ['#/brief', '☀️', 'Brief du matin', 'interventions du jour par équipe'], ['#/agenda', '📅', 'Agenda des équipes', 'jours libres'], ['#/planning', '🗓️', 'Planning des RDV', '']]],
  ['🏗️ VTE', [['#/prets', '✅', 'Prêts à démarrer', 'état des lieux'], ['#/vtejour', '📅', 'VTE par jour', ''], ['#/prepvte', '🗂️', 'VTE préparées', ''], ['#/vtex', '🔎', 'Extraction des VTE', ''], ['#/mext', '🪟', 'Plan MEXT', 'menuiseries, fabricants']]],
  ['🏁 VTS & facturation', [['#/vtsx', '🏁', 'VTS faites / à faire', 'faites, programmées, à programmer, projection · ✍️ PV signé'], ['#/reserves', '🔧', 'Réserves & levées', ''], ['#/finances', '💶', 'Finances & pénalités', ''], ['#/bdc', '📄', 'Bons de commande', 'tout voir / télécharger']]],
  ['☢️ Diags amiante', [['#/diagam', '☢️', 'Diags amiante', 'analyses, tableau Synt. Logements allégés'], ['#/dgmanq', '📋', 'Diags manquants', 'VTE faites sans diag'], ['#/tmur', '🛡️', 'Trappes isolation & amiante', '']]],
  ['📨 Relances & locataires', [['#/relances', '📨', 'Relances', 'client : bons de commande, diags complémentaires'], ['#/smsauto', '📲', 'SMS automatiques', ''], ['#/rdvloc', '📲', 'RDV locataire en 1 SMS', ''], ['#/locataires', '📞', 'Suivi locataires', ''], ['#/courriers', '✉️', 'Courriers types', '']]],
  ['📊 Pilotage & direction', [['#/hebdo', '📊', 'Rapport de la semaine', 'PDF pour la direction'], ['#/direction', '🏢', 'Vue direction', 'avancement, problèmes, chiffres'], ['#/etat', '📈', 'État du chantier', ''], ['#/radar', '📈', 'Radar de rentabilité', ''], ['#/marge', '💰', 'Chasseur de marge', ''], ['#/previsions', '🔮', 'Prévisions & risques', ''], ['#/pland', '🗺️', 'Plan dynamique', '']]],
  ['🗓️ Planning', [['#/plangen', '📊', 'Planning général', ''], ['#/geotemp', '🚆', 'Planning chemin de fer', 'synchro planning Excel'], ['#/charge', '👷', 'Plan de charge', ''], ['#/carte', '🗺️', 'Carte vivante', '']]],
  ['🔎 Suivi & preuves', [['#/histo', '🕓', 'Historique & preuves', ''], ['#/cr', '📄', 'Compte rendu de chantier', ''], ['#/messages', '📣', 'Messages', ''], ['#/gammabtn', '🔄', 'Bouton Gamma', ''], ['#/exports', '⬇️', 'Exports', '']]]
];
function pageOptions(a, q) {
  if (!peut()) return go('#/home');
  try { title('🧰 Options'); } catch (e) { }
  var ok = function (h) { var r = h.slice(2).split(/[/?]/)[0]; return typeof routes !== 'undefined' && routes[r]; };
  var html = '<div class="card" style="border-left:5px solid #2F5597"><h3>🧰 Options</h3><div class="small mut">Chaque fonction a son propre écran. Les anciens doublons sont masqués.</div>' +
    '<div class="row noprint" style="margin-top:6px"><a class="btn sm sec" href="#/options?perso=1">⚙️ Personnaliser l\'accueil</a></div></div>';
  if (q && q.perso) html += persoHtml();
  GROUPES.forEach(function (g) {
    var L = g[1].filter(function (x) { return ok(x[0]); }); if (!L.length) return;
    html += '<div class="card"><h3>' + g[0] + '</h3><div class="list">' + L.map(function (x) { return '<a class="item" href="' + x[0] + '" style="display:flex;gap:10px;align-items:center;padding:9px 4px;border-top:1px solid var(--line,#eef1f5);text-decoration:none;color:inherit"><span style="font-size:20px">' + x[1] + '</span><span class="grow"><b>' + E(x[2]) + '</b>' + (x[3] ? '<br><span class="small mut">' + E(x[3]) + '</span>' : '') + '</span><span class="mut">›</span></a>'; }).join('') + '</div></div>';
  });
  $('#app').innerHTML = html;
  bindPerso();
}

/* ---------- 3. accueil à la carte ---------- */
var KH = 'evolud_home_masque_v1';
var masques = function () { try { return JSON.parse(localStorage.getItem(KH) || '[]') || []; } catch (e) { return []; } };
var cleCarte = function (c) { var h = c.querySelector('h3,b,strong'); return (c.id ? '#' + c.id : '') || (h ? String(h.textContent || '').replace(/[\d\s.,:·–-]+/g, ' ').trim().slice(0, 40) : ''); };
var nomCarte = function (c) { var h = c.querySelector('h3,b,strong'); return h ? String(h.textContent || '').trim().slice(0, 60) : (c.id || 'carte'); };
function cartesAccueil() { var app = document.getElementById('app'); if (!app) return []; return [].slice.call(app.children).filter(function (c) { return c.classList && c.classList.contains('card') && c.id !== 'optHome'; }); }
var DERNIERES = [];
function accueil() {
  if (!/^#\/(home)?$/.test(location.hash || '#/home') || !peut()) return;
  var app = document.getElementById('app'); if (!app || !app.firstElementChild) return;
  var M = masques();
  ['dgtHome', 'vxHome', 'gnHome'].forEach(function (id) { var c = document.getElementById(id); if (c && c.style.display !== 'none') c.style.display = 'none'; });   // remplacées par les boutons
  var C = cartesAccueil(); DERNIERES = C.map(function (c) { return [cleCarte(c), nomCarte(c)]; }).filter(function (x) { return x[0]; });
  C.forEach(function (c) { var k = cleCarte(c); if (k && M.indexOf(k) >= 0 && c.style.display !== 'none') c.style.display = 'none'; });
  if (!document.getElementById('optHome')) {
    var n = '', v = '', d = '';
    try { var V = window.EvoludVTS && EvoludVTS.classer(); if (V) v = ' <b style="color:var(--orange,#e8892b)">' + V.aprog.length + '</b>'; } catch (e) { }
    try { var G = DB.params.gammaMaj && DB.params.gammaMaj.v; if (G && Array.isArray(G.nouv) && G.nouv.length) n = ' <b>' + G.nouv.length + '</b>'; } catch (e) { }
    var h = '<div class="card noprint" id="optHome" style="padding:8px 10px"><div class="row" style="gap:6px;flex-wrap:wrap">' +
      '<a class="btn sm" href="#/options">🧰 Options</a><a class="btn sm sec" href="#/journee">☀️ Ma journée</a><a class="btn sm sec" href="#/vtsx">🏁 VTS' + v + '</a>' +
      '<a class="btn sm sec" href="#/diagam">☢️ Diags</a><a class="btn sm sec" href="#/relances">📨 Relances</a><a class="btn sm sec" href="#/hebdo">📊 Semaine</a>' + (n ? '<a class="btn sm sec" href="#/options?nouv=1" id="optNouv">🆕 Gamma' + n + '</a>' : '') + '</div></div>';
    var first = app.querySelector('.card'); if (first) first.insertAdjacentHTML('afterend', h); else app.insertAdjacentHTML('afterbegin', h);
    var nb = document.getElementById('optNouv'); if (nb) nb.onclick = function (e) { e.preventDefault(); var g = document.getElementById('gnHome'); if (g) { g.style.display = g.style.display === 'none' ? '' : 'none'; var l = document.getElementById('gnL'); if (l) l.style.display = 'block'; } };
  }
}
function persoHtml() {
  var M = masques(), L = DERNIERES.length ? DERNIERES : M.map(function (k) { return [k, k]; });
  return '<div class="card" style="border-left:5px solid var(--orange,#e8892b)"><h3>⚙️ Personnaliser l\'accueil</h3><div class="small mut">Décoche les cartes que tu ne veux plus voir sur l\'accueil (sur cet appareil). ' + (DERNIERES.length ? '' : 'Ouvre d\'abord l\'accueil une fois pour que la liste se remplisse.') + '</div>' +
    L.map(function (x, i) { return '<label class="row" style="gap:8px;align-items:center;margin-top:6px"><input type="checkbox" data-hk="' + E(x[0]) + '" ' + (M.indexOf(x[0]) < 0 ? 'checked' : '') + ' style="width:auto"> ' + E(x[1]) + '</label>'; }).join('') +
    '<div class="row" style="margin-top:8px"><a class="btn sm sec" href="#/home">‹ Voir l\'accueil</a></div></div>';
}
function bindPerso() { document.querySelectorAll('[data-hk]').forEach(function (c) { c.onchange = function () { var M = masques(), k = c.dataset.hk, i = M.indexOf(k); if (c.checked && i >= 0) M.splice(i, 1); if (!c.checked && i < 0) M.push(k); try { localStorage.setItem(KH, JSON.stringify(M)); } catch (e) { } try { toast(c.checked ? 'Carte réaffichée' : 'Carte masquée'); } catch (e) { } }; }); }

/* ---------- 4. 📨 Relances ---------- */
function relancesData() {
  var td = auj(), B = [], D = [], A = [];
  ugsCh().forEach(function (ug) {
    var l = lg(ug), v = null; try { v = vteOf(ug); } catch (e) { }
    if (!(v && v.date && String(v.date).slice(0, 10) <= td) && !l.vte) return;
    try { var cv = window.cmdVal && cmdVal(ug); if (cv && cv.wait) B.push({ ug: ug, a: l.a, v: l.v, d: String((v && v.date) || l.vte || '').slice(0, 10) }); } catch (e) { }
    var dg = Object.assign({}, l.dg || {}, (v && v.diag) || {}, l.dgc || {});
    if (dg.dp && !dg.recu) D.push({ ug: ug, a: l.a, v: l.v, d: String(dg.dp).slice(0, 10), z: dg.dpZone || '' });
    else { var o = l.dgt || {}; if ((o.non || o.manque) && !dg.dp) A.push({ ug: ug, a: l.a, v: l.v, d: o.vte || '', n: o.manque ? 'diag absent' : o.non + ' zone(s) non diagnostiquée(s)' }); }
  });
  var age = function (d) { return d ? Math.round((new Date(td) - new Date(d)) / 864e5) : 0; };
  [B, D, A].forEach(function (L) { L.forEach(function (x) { x.j = age(x.d); }); L.sort(function (a, b) { return b.j - a.j; }); });
  return { B: B, D: D, A: A };
}
function mailTxt(titre, intro, L, fmt) {
  var sig = ''; try { sig = (ME && ME.nom) || ''; } catch (e) { }
  return { s: titre, b: 'Bonjour,\n\n' + intro + '\n\n' + L.map(fmt).join('\n') + '\n\nMerci de votre retour rapide : ces points conditionnent le démarrage des travaux et les délais du marché.\n\nCordialement,\n' + sig + '\nBouygues Bâtiment Nord-Est' };
}
function pageRelances() {
  if (!peut()) return go('#/home'); try { title('📨 Relances'); } catch (e) { }
  var R = relancesData();
  var bloc = function (id, ic, t, sous, L, col, m) {
    return '<div class="card"><h3>' + ic + ' ' + t + ' (' + L.length + ')</h3><div class="small mut">' + sous + '</div>' + (L.length ? '<table class="t small" style="margin-top:6px"><tr><th>UG</th><th>Adresse</th><th>' + col + '</th><th>Attente</th></tr>' +
      L.map(function (x) { return '<tr><td><a href="#/logement/' + x.ug + '">' + x.ug + '</a></td><td>' + E(x.a || '') + (x.v ? '<br><span class="mut">' + E(x.v) + '</span>' : '') + '</td><td>' + (x.n ? E(x.n) : fr(x.d)) + (x.z ? ' · ' + E(x.z) : '') + '</td><td><b style="color:' + (x.j > 14 ? 'var(--red,#C00000)' : 'inherit') + '">' + x.j + ' j</b></td></tr>'; }).join('') + '</table>' +
      '<div class="row noprint" style="margin-top:6px"><button type="button" class="btn sm" data-rl="' + id + '">📋 Copier le mail de relance</button><a class="btn sm sec" href="mailto:?subject=' + encodeURIComponent(m.s) + '&body=' + encodeURIComponent(m.b) + '">✉️ Ouvrir dans la messagerie</a></div>' : '<div class="small" style="margin-top:6px;color:var(--green,#2e7d32)">✔ Rien à relancer.</div>') + '</div>';
  };
  var MB = mailTxt('Évolud – bons de commande à valider', 'Les bons de commande des logements suivants, visités en VTE, sont en attente de validation :', R.B, function (x) { return '- UG ' + x.ug + ' – ' + (x.a || '') + ' (VTE du ' + fr(x.d) + ', en attente depuis ' + x.j + ' j)'; });
  var MD = mailTxt('Évolud – diagnostics amiante complémentaires en attente', 'Les diagnostics amiante complémentaires suivants ont été demandés et ne nous sont pas encore parvenus :', R.D, function (x) { return '- UG ' + x.ug + ' – ' + (x.a || '') + (x.z ? ' (' + x.z + ')' : '') + ' : demandé le ' + fr(x.d) + ', soit ' + x.j + ' j'; });
  var MA = mailTxt('Évolud – diagnostics amiante complémentaires à réaliser', 'Après analyse des repérages amiante au regard des travaux relevés en VTE, merci de faire réaliser un diagnostic complémentaire pour :', R.A, function (x) { return '- UG ' + x.ug + ' – ' + (x.a || '') + ' : ' + x.n; });
  $('#app').innerHTML = '<div class="card" style="border-left:5px solid #2F5597"><h3>📨 Relances</h3><div class="small mut">Ce qui attend le client ou un tiers, du plus ancien au plus récent, avec le mail prêt à envoyer. Locataires : <a href="#/smsauto">📲 SMS automatiques</a> · <a href="#/rdvloc">📲 RDV en 1 SMS</a>.</div></div>' +
    bloc('B', '📄', 'Bons de commande à valider par le client', 'VTE faite, commande pas encore validée : le délai de démarrage ne court pas.', R.B, 'VTE du', MB) +
    bloc('D', '⏳', 'Diags complémentaires demandés, non reçus', 'Demande faite, rapport pas encore arrivé.', R.D, 'Demandé le', MD) +
    bloc('A', '☢️', 'Diags complémentaires à demander', 'D\'après l\'analyse par tâche des VTE (zones non diagnostiquées), pas encore demandés. Détail : <a href="#/diagam">☢️ Diags amiante</a> → 📤 diags complémentaires du jour.', R.A, 'Motif', MA);
  var M = { B: MB, D: MD, A: MA };
  document.querySelectorAll('[data-rl]').forEach(function (b) { b.onclick = function () { var m = M[b.dataset.rl], t = m.s + '\n\n' + m.b; try { navigator.clipboard.writeText(t).then(function () { toast('📋 Mail copié'); }, function () { prompt('Copie ce texte :', t); }); } catch (e) { prompt('Copie ce texte :', t); } }; });
}

/* ---------- 5. 📊 Rapport de la semaine ---------- */
function lundi(d) { var x = new Date(d + 'T12:00:00'), w = (x.getDay() + 6) % 7; x.setDate(x.getDate() - w); return iso(x); }
function plus(d, n) { var x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return iso(x); }
function pageHebdo(a, q) {
  if (!peut()) return go('#/home'); try { title('📊 Rapport de la semaine'); } catch (e) { }
  var td = auj(), l0 = (q && q.s) || lundi(td), d0 = l0, d1 = plus(l0, 6), dans = function (d) { d = String(d || '').slice(0, 10); return d && d >= d0 && d <= d1; };
  var U = ugsCh(), vteS = [], vtsS = [], C = null, R = {}, pen = 0;
  try { Object.values(DB.vtes || {}).forEach(function (v) { if (v && !v.deleted && v.ug && U.indexOf(String(v.ug)) >= 0 && dans(v.date)) vteS.push(v.ug); }); } catch (e) { }
  try { C = window.EvoludVTS && EvoludVTS.classer(); } catch (e) { }
  if (C) C.faite.forEach(function (o) { if (dans(o.d)) vtsS.push(o); });
  try { FIN.previsions(FIN.agg()).rows.forEach(function (r) { R[r.ug] = r; if (U.indexOf(String(r.ug)) >= 0) pen += r.pen || 0; }); } catch (e) { }
  var fact = vtsS.reduce(function (s, o) { return s + (o.mt || 0); }, 0);
  var prochS = C ? C.prog.concat(C.aprog).filter(function (o) { return o.d && o.d > d1 && o.d <= plus(d1, 14); }) : [];
  var retard = C ? C.aprog.concat(C.prog).filter(function (o) { return o.lim && o.d > o.lim; }) : [];
  var R2 = relancesData();
  var li = function (L, f) { return L.length ? '<ul style="margin:4px 0 0 18px;padding:0">' + L.slice(0, 40).map(function (x) { return '<li class="small">' + f(x) + '</li>'; }).join('') + (L.length > 40 ? '<li class="small mut">… +' + (L.length - 40) + '</li>' : '') + '</ul>' : '<div class="small mut">–</div>'; };
  var adr = function (ug) { var l = lg(ug); return E(ug) + (l.a ? ' – ' + E(l.a) : ''); };
  var kpi = function (v, t, c) { return '<div class="kpi ' + (c || '') + '"><div class="v">' + v + '</div><div class="l">' + t + '</div></div>'; };
  $('#app').innerHTML = '<div class="card" style="background:linear-gradient(135deg,#1F3864,#2F5597);color:#fff;border:0"><div class="row"><b class="grow" style="font-size:18px">📊 Rapport de la semaine – chantier Évolud</b><span class="small" style="opacity:.85">du ' + fr(d0) + ' au ' + fr(d1) + '</span></div>' +
    '<div class="kpis" style="margin-top:8px">' + kpi(vteS.length, 'VTE faites') + kpi(vtsS.length, 'VTS faites', 'g') + kpi(kE(fact), 'facturable (VTS de la semaine)', 'g') + kpi(C ? C.aprog.length : '–', 'terminés, VTS à programmer', 'o') + kpi(kE(pen), 'pénalités encourues (cumul)', pen ? 'r' : '') + kpi(R2.B.length + R2.D.length, 'en attente client', (R2.B.length + R2.D.length) ? 'o' : '') + '</div>' +
    '<div class="row noprint" style="margin-top:8px"><a class="btn sm" style="background:#fff;color:#1F3864" href="#/hebdo?s=' + plus(l0, -7) + '">‹ Semaine précédente</a>' + (l0 < lundi(td) ? '<a class="btn sm" style="background:#fff;color:#1F3864" href="#/hebdo?s=' + plus(l0, 7) + '">Semaine suivante ›</a>' : '') + '<button type="button" class="btn sm" style="background:#fff;color:#1F3864" onclick="window.print()">📄 PDF / imprimer</button></div></div>' +
    '<div class="card"><h3>✅ VTS faites cette semaine (' + vtsS.length + ')</h3>' + li(vtsS, function (o) { return adr(o.ug) + ' · ' + fr(o.d) + ' · ' + (o.ar ? 'AR' : 'SR') + ' · ' + kE(o.mt); }) + '</div>' +
    '<div class="card"><h3>🏗️ VTE faites cette semaine (' + vteS.length + ')</h3>' + li(vteS, adr) + '</div>' +
    '<div class="card"><h3>📅 VTS prévues les 2 semaines suivantes (' + prochS.length + ')</h3>' + li(prochS, function (o) { return adr(o.ug) + ' · ' + fr(o.d) + (o.lim && o.d > o.lim ? ' · <b style="color:var(--red,#C00000)">après la limite du ' + fr(o.lim) + '</b>' : ''); }) + '</div>' +
    '<div class="card"><h3>⚠️ Points d\'attention</h3>' + li([].concat(retard.length ? ['<b>' + retard.length + '</b> VTS prévue(s) après la date limite'] : [], R2.B.length ? ['<b>' + R2.B.length + '</b> bon(s) de commande à valider par le client (le plus ancien : ' + R2.B[0].j + ' j)'] : [], R2.D.length ? ['<b>' + R2.D.length + '</b> diag(s) complémentaire(s) demandé(s) non reçu(s) (le plus ancien : ' + R2.D[0].j + ' j)'] : [], R2.A.length ? ['<b>' + R2.A.length + '</b> diag(s) complémentaire(s) à demander'] : []), function (x) { return x; }) + '</div>' +
    '<div class="small mut" style="margin:8px 4px">Établi le ' + fr(td) + ' par Évolud Chantier – fait par Saïd OUFQIR.</div>';
}

/* ---------- 6. ✍️ PV depuis l'écran VTS ---------- */
function pvLiens() {
  if (!/^#\/vtsx/.test(location.hash) || typeof routes === 'undefined' || !routes.signer) return;
  document.querySelectorAll('#app table.t tr').forEach(function (tr) { if (tr.dataset.pv) return; var a = tr.querySelector('td a[href^="#/logement/"]'); if (!a) return; tr.dataset.pv = 1;
    var ug = a.getAttribute('href').split('/').pop(); a.insertAdjacentHTML('afterend', ' <a href="#/signer/' + encodeURIComponent(ug) + '" title="PV de VTS signé" style="text-decoration:none">✍️</a>'); });
}

/* ---------- branchement ---------- */
var t0 = null;
(window.EVX_READY || Promise.resolve()).then(function () {
  (function reg() { if (typeof routes === 'undefined') return setTimeout(reg, 300); routes.options = pageOptions; routes.relances = pageRelances; routes.hebdo = pageHebdo; masquer();
    if (/^#\/(options|relances|hebdo)/.test(location.hash) && typeof render === 'function') render(); })();
  setTimeout(masquer, 3000); setTimeout(masquer, 10000);
  (function attendre() { var app = document.getElementById('app'); if (!app) return setTimeout(attendre, 500);
    new MutationObserver(function () { clearTimeout(t0); t0 = setTimeout(function () { try { accueil(); } catch (e) { console.warn('options accueil', e); } try { pvLiens(); } catch (e) { } }, 300); }).observe(app, { childList: true, subtree: true }); })();
});
window.EvoludOptions = { relancesData: relancesData, masquer: masquer, REDIR: REDIR, GROUPES: GROUPES };
})();

/* Évolud – v6.43 · ⏸️ Commande officielle + PGC, et ✨ 5 fonctions « démo direction » (v1.0) · fait par Saïd OUFQIR
 * 1) ⏸️ Règle de Saïd : « toutes les VTE faites depuis début novembre : pas encore reçu le PGC ni la commande officielle du client ;
 *    on ne déclenche pas de travaux tant que la commande et le PGC ne sont pas envoyés ; ne pas déclencher de date tant que je ne la donne pas ».
 *    → cmdVal(ug) renvoie « en attente » pour toute VTE faite à partir du 01/11/2026 (réglable) sans date saisie sur le logement :
 *      pas de délai de démarrage, pas de VTS limite, pas de pénalité, pas de planification (plan de charge), pas de VTS projetée.
 *    → Écran #/cmddce : saisir la date de réception de la commande + PGC (un seul champ pour tous) ; les délais partent de cette date.
 *      Une date saisie sur un logement (fiche logement, « Commande validée par le client le ») reste prioritaire.
 * 2) ✨ #/demo : mode présentation, 5 écrans :
 *    💶 #/risque  Compteur de pénalités en direct (on cale une VTS, le compteur descend)
 *    🎙️ VTE en 90 s (dans la fiche VTE : dictée mains libres + contrôle amiante en direct)
 *    ⏪ #/temps   Machine à remonter le temps d'un logement (historique + photos Gamma, lecture automatique, dossier PDF)
 *    🔮 #/simu    Simulateur « Et si… » (décalage / accélération : pénalités et facturable avant / après)
 *    ☕ #/brief60 Brief de 60 secondes lu à voix haute, avec 3 décisions à 1 bouton
 * Rien n'est enregistré par les écrans de démo (simulations), sauf la date commande + PGC (#/cmddce).
 */
(function () {
'use strict';
if (window.__evInnov) return; window.__evInnov = 1;
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var iso = function (d) { var x = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return x.toISOString().slice(0, 10); };
var auj = function () { try { if (typeof today === 'function') return today(); } catch (e) { } return iso(new Date()); };
var fr = function (s) { return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10).split('-').reverse().join('/') : (s || ''); };
var d10 = function (s) { s = String(s || ''); var m = s.match(/^(\d{4}-\d{2}-\d{2})/); if (m) return m[1]; m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
var plusJ = function (d, n) { var x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return iso(x); };
var diffJ = function (a, b) { return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5); };
function ouvres(d, n) { var x = new Date(d + 'T12:00:00'); while (n > 0) { x.setDate(x.getDate() + 1); var w = x.getDay(); if (w && w !== 6) n--; } return iso(x); }
var kE = function (n) { n = Math.round(n || 0); return n >= 1000 ? (Math.round(n / 100) / 10).toLocaleString('fr-FR') + ' k€' : n.toLocaleString('fr-FR') + ' €'; };
var eur = function (n) { return Math.round(n || 0).toLocaleString('fr-FR') + ' €'; };
var peut = function () { try { return typeof ME !== 'undefined' && ME && (typeof can === 'function' ? can('conducteur', 'chef', 'direction') : ME.role !== 'ouvrier'); } catch (e) { return false; } };
var edite = function () { try { return typeof can === 'function' ? can('conducteur', 'chef') : false; } catch (e) { return false; } };
var titre = function (t) { try { title(t); } catch (e) { } };
var app = function () { return document.getElementById('app'); };
var toastS = function (t) { try { toast(t, 3000); } catch (e) { } };
var lg = function (ug) { try { return log(ug) || {}; } catch (e) { return {}; } };
var tousUg = function () { try { return (SEED.logements || []).map(function (s) { return String(s.ug); }); } catch (e) { return []; } };
var dansCh = function (ug) { try { return typeof inCh === 'function' ? inCh(ug) : true; } catch (e) { return true; } };

/* style commun (animations de la démo) */
function style() {
  if (document.getElementById('evInnovCss')) return;
  var s = document.createElement('style'); s.id = 'evInnovCss';
  s.textContent = '.ixHero{background:radial-gradient(120% 140% at 0% 0%,#2F5597 0%,#1F3864 55%,#101c33 100%);color:#fff;border:0;border-radius:18px;padding:18px 16px;position:relative;overflow:hidden}' +
    '.ixHero:after{content:"";position:absolute;right:-60px;top:-60px;width:180px;height:180px;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.18),transparent 70%)}' +
    '.ixBig{font-size:44px;font-weight:900;letter-spacing:-1px;line-height:1.05;font-variant-numeric:tabular-nums}' +
    '.ixSub{opacity:.85;font-size:13px}' +
    '.ixGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:6px}' +
    '.ixTile{border-radius:12px;padding:8px 7px;color:#fff;font-size:12px;cursor:pointer;transition:transform .25s,background .5s,opacity .5s;position:relative;user-select:none}' +
    '.ixTile:active{transform:scale(.94)}.ixTile b{display:block;font-size:14px}.ixTile.ok{background:#2e7d32!important}' +
    '.ixPulse{animation:ixP 1.6s ease-in-out infinite}@keyframes ixP{0%,100%{box-shadow:0 0 0 0 rgba(192,0,0,.55)}50%{box-shadow:0 0 0 7px rgba(192,0,0,0)}}' +
    '.ixIn{animation:ixI .45s ease both}@keyframes ixI{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}' +
    '.ixBar{height:14px;border-radius:7px;transition:width .6s cubic-bezier(.2,.8,.2,1)}' +
    '.ixCard{background:#fff;border-radius:16px;padding:14px;margin:10px 0;box-shadow:0 2px 10px rgba(31,56,100,.08)}' +
    '.ixDemo a{display:block;text-decoration:none;color:inherit}' +
    '.ixRange{width:100%;accent-color:#e8892b}' +
    '.ixDot{width:10px;height:10px;border-radius:50%;display:inline-block;margin-right:6px;vertical-align:middle}' +
    '.ixPh{width:84px;height:84px;object-fit:cover;border-radius:10px;background:#e9edf3}';
  document.head.appendChild(s);
}

/* ======================================================================
   1) ⏸️ COMMANDE OFFICIELLE + PGC
   ====================================================================== */
var DEF = { depuis: '2026-11-01', recu: '', mode: 'cmd', pgcDel: false }; /* v6.53 (Saïd 04/12) : commande du client reçue, seul le PGC manque → délais comptés comme commande reçue */
function P() { try { var r = DB.params.cmdDce; return Object.assign({}, DEF, r && !r.deleted ? r.v : {}); } catch (e) { return Object.assign({}, DEF); } }
function vteD(ug) {
  try { var v = vteOf(ug); if (v && !v.deleted && v.date) return String(v.date).slice(0, 10); } catch (e) { }
  var l = lg(ug); return d10(l.vte) || '';
}
function concerne(ug) { var p = P(), d = vteD(ug); if (!d || d < p.depuis) return false; return !lg(ug).cmdV; }
function brancherCmd() {
  if (typeof window.cmdVal !== 'function') return setTimeout(brancherCmd, 400);
  if (!window.cmdVal.__dce) {
    var c0 = window.cmdVal;
    var f = function (ug) {
      var r = c0(ug);
      try { if (!concerne(ug)) return r; var p = P(), d = vteD(ug);
        if (p.recu && (p.mode !== 'cmd' || p.pgcDel)) return { date: p.recu > d ? p.recu : d, src: 'commande + PGC reçus le ' + fr(p.recu) + (p.mode === 'cmd' ? ' (délais repartis de la réception du PGC)' : '') };
        if (p.mode === 'cmd') { var base = r && !r.wait && r.date ? r : { date: d }; return Object.assign({}, base, { src: p.recu ? 'commande reçue · PGC reçu le ' + fr(p.recu) : 'commande reçue · 📄 PGC pas encore reçu', pgc: !p.recu }); }
        return { wait: true, src: 'VTE du ' + fr(d) + ' : commande officielle + PGC pas encore reçus' }; } catch (e) { return r; }
    };
    f.__dce = 1; window.cmdVal = f;
  }
  (function pdc() {
    if (!window.PDC || typeof PDC.info !== 'function') return setTimeout(pdc, 600);
    if (PDC.info.__dce) return;
    var i0 = PDC.info, g = function (ug, draft) { var r = i0(ug, draft); try { if (r && r.waitCmd) return Object.assign({}, r, { ok: false, limDem: '', limVTS: '', attCmd: true }); } catch (e) { } return r; };
    g.__dce = 1; PDC.info = g;
  })();
}
function enAttente() { return tousUg().filter(function (ug) { if (!dansCh(ug)) return false; try { var c = window.cmdVal && cmdVal(ug); return !!(c && c.wait); } catch (e) { return false; } }); }
function concernes() { return tousUg().filter(function (ug) { return dansCh(ug) && concerne(ug); }); }
function pageCmd() {
  if (!peut()) return go('#/home');
  titre('⏸️ Commande + PGC'); style();
  var p = P(), L = concernes(), W = enAttente();
  if (p.mode === 'cmd') return pageCmd2(p, L);
  var h = '<div class="ixHero"><div class="ixSub">Règle chantier</div><div style="font-size:20px;font-weight:800;margin:4px 0">⏸️ Pas de travaux sans commande officielle + PGC</div>' +
    '<div class="ixSub">VTE faites à partir du <b>' + fr(p.depuis) + '</b> : tant que la date de réception n\'est pas saisie, Évolud ne calcule <b>aucune date</b> (démarrage, travaux, VTS, limite) et <b>aucune pénalité</b>.</div>' +
    '<div class="ixBig" style="margin-top:10px">' + (p.recu ? L.length : W.length) + '</div><div class="ixSub">' + (p.recu ? 'logements débloqués : délais comptés depuis le ' + fr(p.recu) : 'logements en attente, sans aucune date') + '</div></div>';
  h += '<div class="card"><h3>📅 Réglage</h3>' +
    '<label>VTE concernées : faites à partir du</label><input type="date" id="cdD" value="' + E(p.depuis) + '"' + (edite() ? '' : ' disabled') + '>' +
    '<label style="margin-top:8px">Commande officielle + PGC reçus le <span class="mut small">(laisser vide tant que ce n\'est pas reçu)</span></label><input type="date" id="cdR" value="' + E(p.recu) + '"' + (edite() ? '' : ' disabled') + '>' +
    (edite() ? '<div class="row" style="margin-top:8px;gap:6px"><button class="btn" id="cdS">Enregistrer</button>' + (p.recu ? '<button class="btn sec" id="cdX">Effacer la date de réception</button>' : '') + '</div>' : '<div class="small mut">Seul un conducteur ou un chef peut modifier.</div>') +
    '<div class="small mut" style="margin-top:6px">Une date saisie sur un logement (fiche logement → « Commande validée par le client le ») reste prioritaire. ' + (p.le ? 'Dernière modification le ' + new Date(p.le).toLocaleString('fr-FR') + (p.par ? ' par ' + E(p.par) : '') + '.' : '') + '</div></div>';
  h += '<div class="card"><h3>🏠 Logements concernés (' + L.length + ')</h3>' + (L.length ? '<div style="overflow:auto"><table class="t small"><tr><th>UG</th><th>Adresse</th><th>VTE</th></tr>' +
    L.sort(function (a, b) { return vteD(a).localeCompare(vteD(b)); }).map(function (ug) { var l = lg(ug); return '<tr><td><a href="#/logement/' + E(ug) + '">' + E(ug) + '</a></td><td>' + E(l.a || '') + '<br><span class="mut">' + E(l.v || '') + '</span></td><td>' + fr(vteD(ug)) + '</td></tr>'; }).join('') + '</table></div>' : '<div class="mut small">Aucun.</div>') + '</div>';
  app().innerHTML = h;
  var s = document.getElementById('cdS'); if (s) s.onclick = function () {
    var d = document.getElementById('cdD').value || DEF.depuis, r = document.getElementById('cdR').value || '';
    if (r && !confirm('Confirmer : commande officielle + PGC reçus le ' + fr(r) + ' ?\nLes délais (démarrage, VTS limite, pénalités) partiront de cette date pour ' + concernes().length + ' logement(s).')) return;
    upsert('params', { id: 'cmdDce', v: { depuis: d, recu: r, le: Date.now(), par: (ME && ME.nom) || '' } }); toastS(r ? 'Date enregistrée : délais recalculés' : 'Enregistré : aucune date tant que la commande + PGC ne sont pas reçus'); pageCmd(); };
  var x = document.getElementById('cdX'); if (x) x.onclick = function () { if (!confirm('Effacer la date de réception ? Les logements repasseront « en attente », sans date.')) return; upsert('params', { id: 'cmdDce', v: Object.assign({}, P(), { recu: '', le: Date.now(), par: (ME && ME.nom) || '' }) }); pageCmd(); };
}
/* v6.53 : écran quand la commande est reçue et que seul le PGC manque */
function enregistrer(v, msg) { upsert('params', { id: 'cmdDce', v: Object.assign({}, P(), v, { le: Date.now(), par: (ME && ME.nom) || '' }) }); try { if (window.PDC && PDC.reset) PDC.reset(); } catch (e) { } try { window.__ordo = null; window.__x30 = null; } catch (e) { } toastS(msg); pageCmd(); }
function pageCmd2(p, L) {
  var ed = edite(), pgc = !p.recu;
  var h = '<div class="ixHero"><div class="ixSub">Commande client reçue</div><div style="font-size:20px;font-weight:800;margin:4px 0">' + (pgc ? '📄 PGC pas encore reçu' : '✅ PGC reçu le ' + fr(p.recu)) + '</div>' +
    '<div class="ixSub">VTE faites à partir du <b>' + fr(p.depuis) + '</b> : les logements sont <b>traités comme commande reçue</b> (délais, VTS limite, retards et pénalités calculés normalement, même s\'il y a déjà des retards).' + (p.recu && p.pgcDel ? ' <b>Délais repartis de la réception du PGC.</b>' : '') + '</div>' +
    '<div class="ixBig" style="margin-top:10px">' + L.length + '</div><div class="ixSub">logement(s) concerné(s)' + (pgc ? ', PGC à réclamer au client' : '') + '</div></div>';
  h += '<div class="card"><h3>📄 Réception du PGC</h3>' +
    '<label>PGC reçu le <span class="mut small">(laisser vide tant que ce n\'est pas reçu)</span></label><input type="date" id="pgR" value="' + E(p.recu) + '"' + (ed ? '' : ' disabled') + '>' +
    '<label style="display:flex;gap:8px;align-items:flex-start;margin-top:8px;font-weight:400"><input type="checkbox" id="pgD"' + (p.pgcDel ? ' checked' : '') + (ed ? '' : ' disabled') + ' style="width:auto;margin-top:3px"><span>Faire repartir les délais de la date de réception du PGC <span class="mut small">(sinon les délais restent comptés comme aujourd\'hui, commande reçue)</span></span></label>' +
    (ed ? '<div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap"><button class="btn" id="pgS">Enregistrer</button>' + (p.recu ? '<button class="btn sec" id="pgX">Effacer la date PGC</button>' : '') + '</div>' : '<div class="small mut">Seul un conducteur ou un chef peut modifier.</div>') +
    '<details style="margin-top:10px"><summary class="small">Réglages avancés</summary><label>VTE concernées : faites à partir du</label><input type="date" id="pgDep" value="' + E(p.depuis) + '"' + (ed ? '' : ' disabled') + '>' +
    (ed ? '<button class="btn sec sm" id="pgOld" style="margin-top:8px">⏸️ Revenir à l\'ancienne règle (rien de daté tant que commande + PGC pas reçus)</button>' : '') + '</details>' +
    '<div class="small mut" style="margin-top:6px">Une date de commande saisie sur un logement reste prioritaire. ' + (p.le ? 'Dernière modification le ' + new Date(p.le).toLocaleString('fr-FR') + (p.par ? ' par ' + E(p.par) : '') + '.' : '') + '</div></div>';
  h += '<div class="card"><h3>🏠 Logements concernés (' + L.length + ')</h3>' + (L.length ? '<div style="overflow:auto"><table class="t small"><tr><th>UG</th><th>Adresse</th><th>VTE</th><th>VTS limite</th></tr>' +
    L.sort(function (a, b) { return vteD(a).localeCompare(vteD(b)); }).map(function (ug) { var l = lg(ug), lim = ''; try { var i = PDC.info(ug); lim = i && i.limVTS || ''; } catch (e) { }
      var ret = lim && lim < auj(); return '<tr><td><a href="#/logement/' + E(ug) + '">' + E(ug) + '</a>' + (pgc ? ' <span title="PGC pas reçu">📄</span>' : '') + '</td><td>' + E(l.a || '') + '<br><span class="mut">' + E(l.v || '') + '</span></td><td>' + fr(vteD(ug)) + '</td><td' + (ret ? ' style="color:#C00000;font-weight:700"' : '') + '>' + (lim ? fr(lim) + (ret ? ' ⚠️ retard' : '') : '—') + '</td></tr>'; }).join('') + '</table></div>' : '<div class="mut small">Aucun.</div>') + '</div>';
  app().innerHTML = h;
  var s = document.getElementById('pgS'); if (s) s.onclick = function () {
    var r = document.getElementById('pgR').value || '', dl = document.getElementById('pgD').checked, dep = document.getElementById('pgDep').value || p.depuis;
    if (r && !confirm('Confirmer : PGC reçu le ' + fr(r) + ' ?\n' + (dl ? 'Les délais (VTS limite, retards, pénalités) repartiront de cette date' : 'Les délais restent comptés comme commande reçue') + ' pour ' + concernes().length + ' logement(s).')) return;
    enregistrer({ mode: 'cmd', recu: r, pgcDel: dl, depuis: dep }, r ? 'PGC enregistré : retards recalculés' : 'Enregistré'); };
  var x = document.getElementById('pgX'); if (x) x.onclick = function () { if (!confirm('Effacer la date de réception du PGC ? Les logements restent traités comme commande reçue.')) return; enregistrer({ recu: '', pgcDel: false }, 'Date PGC effacée'); };
  var o = document.getElementById('pgOld'); if (o) o.onclick = function () { if (!confirm('Revenir à l\'ancienne règle ? Les ' + concernes().length + ' logement(s) repasseront « en attente », sans aucune date ni retard.')) return; enregistrer({ mode: 'att', recu: '', pgcDel: false }, 'Ancienne règle rétablie'); };
}
/* plan de charge : ces logements ne sont pas « scénario inconnu » mais en attente */
function patchCharge() {
  try {
    if (!/^#\/charge/.test(location.hash) || document.getElementById('ixChg')) return;
    var W = enAttente(); if (!W.length) return;
    var a = app(); if (!a || !a.firstElementChild) return;
    a.insertAdjacentHTML('afterbegin', '<div class="card" id="ixChg" style="border-left:5px solid #b0892b"><b>⏸️ ' + W.length + ' logement(s) en attente de la commande officielle + PGC</b><div class="small mut">Ils ne sont pas planifiés : aucune date tant que la commande et le PGC ne sont pas reçus. <a href="#/cmddce">Saisir la date de réception ›</a></div></div>');
    [].slice.call(a.querySelectorAll('a.it[href^="#/vte/"]')).forEach(function (x) { var u = (x.getAttribute('href').match(/\d{5,7}/) || [])[0]; if (u && W.indexOf(u) >= 0) x.innerHTML = x.innerHTML.replace('scénario inconnu', '⏸️ attente commande + PGC'); });
  } catch (e) { console.warn('cmd PGC charge', e); }
}

/* ======================================================================
   2) 💶 COMPTEUR DE PÉNALITÉS EN DIRECT
   ====================================================================== */
function risques() {
  var C = window.EvoludVTS ? EvoludVTS.classer() : { aprog: [], prog: [], proj: [], att: [] }, td = auj(), p = {}, R = {};
  try { p = FIN.PF(); FIN.previsions(FIN.agg()).rows.forEach(function (r) { R[r.ug] = r; }); } catch (e) { }
  var penG = +p.penGlob || 3000, capP = +p.cap || 10;
  var L = C.aprog.concat(C.prog, C.proj).map(function (o) {
    var r = R[o.ug] || {}, mt = o.mt || r.mt || 0, cap = mt ? mt * capP / 100 : Infinity, acq = Math.min(r.pen || 0, cap);
    var de = o.lim ? (o.lim > td ? o.lim : td) : '';
    var fut = function (d) { return o.lim && d && d > de && mt ? diffJ(de, d) * mt / penG : 0; };
    var tot = Math.min(acq + fut(o.d), cap), tot2 = Math.min(acq + fut(o.lim && o.lim > td ? o.lim : ouvres(td, 2)), cap);
    return { ug: o.ug, a: o.a, v: o.v, d: o.d, lim: o.lim, mt: mt, acq: acq, tot: tot, mieux: tot2, cale: o.lim && o.lim > td ? o.lim : ouvres(td, 2), cat: C.prog.indexOf(o) >= 0 ? 'prog' : C.proj.indexOf(o) >= 0 ? 'proj' : 'aprog' };
  }).filter(function (x) { return x.tot > 0.5; }).sort(function (a, b) { return b.tot - a.tot; });
  return { L: L, att: (C.att || []).length };
}
function compter(el, de, a, ms) {
  if (!el) return; var t0 = null; ms = ms || 900;
  var f = function (t) { if (!t0) t0 = t; var k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = eur(de + (a - de) * e); if (k < 1) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}
var RS = {};
function pageRisque() {
  if (!peut()) return go('#/home');
  titre('💶 Pénalités en direct'); style();
  var X = risques(), L = X.L;
  var tot = function () { return L.reduce(function (s, x) { return s + (RS[x.ug] ? x.mieux : x.tot); }, 0); };
  var acq = L.reduce(function (s, x) { return s + x.acq; }, 0), evit = L.reduce(function (s, x) { return s + (x.tot - x.mieux); }, 0);
  var coul = function (x) { var k = Math.min(1, x.tot / (L[0] ? L[0].tot : 1)); return 'rgb(' + Math.round(150 + 90 * k) + ',' + Math.round(110 - 90 * k) + ',' + Math.round(60 - 40 * k) + ')'; };
  var h = '<div class="ixHero"><div class="ixSub">Si on ne fait rien, les pénalités atteindront</div><div class="ixBig" id="rkT">0 €</div>' +
    '<div class="ixSub" style="margin-top:6px">dont <b>' + eur(acq) + '</b> déjà acquis · <b style="color:#ffd28a">' + eur(evit) + '</b> encore évitables en calant les VTS au plus tôt</div>' +
    '<div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap"><button class="btn sm" id="rkAll" style="background:#e8892b;border:0">⚡ Tout caler au plus tôt</button><button class="btn sm" id="rkRaz" style="background:rgba(255,255,255,.15);border:0;color:#fff">↺ Réinitialiser</button></div></div>' +
    '<div class="small mut" style="margin:8px 2px">Touche un logement pour simuler « VTS calée au plus tôt » : le compteur descend. Simulation seulement, rien n\'est enregistré. Estimation d\'après le délai global (montant ÷ ' + E(String((function () { try { return FIN.PF().penGlob; } catch (e) { return 3000; } })())) + ' par jour) et les pénalités déjà calculées par Évolud.' +
    (X.att ? ' <b>⏸️ ' + X.att + ' logement(s) en attente commande + PGC</b> : aucune pénalité ne court.' : '') + '</div>' +
    (L.length ? '<div class="ixGrid" id="rkG">' + L.map(function (x) { return '<div class="ixTile ixIn' + (RS[x.ug] ? ' ok' : x.tot > x.mieux ? ' ixPulse' : '') + '" data-ug="' + E(x.ug) + '" style="background:' + coul(x) + '"><b>' + E(x.ug) + '</b>' + kE(RS[x.ug] ? x.mieux : x.tot) + '<div style="opacity:.85;font-size:10px">' + (RS[x.ug] ? '✔ calée ' + fr(x.cale) : 'VTS ' + fr(x.d)) + '</div></div>'; }).join('') + '</div>' : '<div class="card">✅ Aucune pénalité prévue sur les logements suivis.</div>') +
    '<div id="rkD"></div>';
  app().innerHTML = h;
  var T = document.getElementById('rkT'); compter(T, 0, tot(), 1100);
  var maj = function (avant) { compter(T, avant, tot(), 700); };
  [].slice.call(document.querySelectorAll('#rkG .ixTile')).forEach(function (t) {
    t.onclick = function () { var x = L.filter(function (y) { return y.ug === t.dataset.ug; })[0]; if (!x) return; var av = tot(); RS[x.ug] = !RS[x.ug];
      t.classList.toggle('ok', !!RS[x.ug]); t.classList.toggle('ixPulse', !RS[x.ug] && x.tot > x.mieux);
      t.innerHTML = '<b>' + E(x.ug) + '</b>' + kE(RS[x.ug] ? x.mieux : x.tot) + '<div style="opacity:.85;font-size:10px">' + (RS[x.ug] ? '✔ calée ' + fr(x.cale) : 'VTS ' + fr(x.d)) + '</div>'; maj(av);
      document.getElementById('rkD').innerHTML = '<div class="card ixIn"><b>' + E(x.ug) + '</b> ' + E(x.a || '') + ' <span class="mut">' + E(x.v || '') + '</span><div class="small" style="margin-top:4px">VTS prévue ' + fr(x.d) + ' · limite ' + (fr(x.lim) || '–') + ' · montant ' + kE(x.mt) + '<br>Pénalités : <b>' + eur(x.tot) + '</b> si rien ne bouge → <b style="color:#2e7d32">' + eur(x.mieux) + '</b> avec VTS le ' + fr(x.cale) + ' (déjà acquis : ' + eur(x.acq) + ')</div><div class="row" style="margin-top:6px"><a class="btn sm sec" href="#/logement/' + E(x.ug) + '">Ouvrir le logement</a></div></div>'; };
  });
  document.getElementById('rkAll').onclick = function () { var av = tot(); L.forEach(function (x) { RS[x.ug] = true; }); pageRisque(); compter(document.getElementById('rkT'), av, tot(), 1400); };
  document.getElementById('rkRaz').onclick = function () { RS = {}; pageRisque(); };
}

/* ======================================================================
   3) 🎙️ VTE EN 90 SECONDES (fiche VTE) : dictée mains libres + contrôle amiante en direct
   ====================================================================== */
var REC = null;
function diagDe(ug) { try { var r = lg(ug).dga; if (r) return r; } catch (e) { } try { return (JSON.parse(localStorage.getItem('evolud_diagam_res_v1') || '{}') || {})[ug] || null; } catch (e) { return null; } }
function cochees(ug) { var o30 = []; try { o30 = window.EvoludOu30 ? EvoludOu30.get(ug) : []; } catch (e) { } return [].slice.call(document.querySelectorAll('.seg[data-n]')).filter(function (s) { return s.querySelector('button.on[data-v="a_faire"],button.on[data-v="dp"]'); }).map(function (s) { var n = s.getAttribute('data-n'); return /30\s*[x*×]?\s*30/i.test(n) ? { nom: n, n: 1, ou: o30 } : { nom: n, n: 1 }; }); }
var LIBA = { NON: ['🔴', 'pas de diag à cet endroit', '#C00000'], AM: ['☣️', 'amiante repérée', '#8e2a2a'], VERIF: ['🟠', 'à vérifier', '#7a5b00'], PREC: ['📍', 'indique la pièce de la trappe (boutons sous la prestation)', '#1F3864'] };
function controleAmiante(ug) {
  var box = document.getElementById('ixAm'); if (!box) return;
  var T = cochees(ug); if (!T.length) { box.innerHTML = '<span class="mut">Coche ou dicte des prestations : le contrôle amiante se fait au fur et à mesure.</span>'; return; }
  var r = diagDe(ug);
  if (!r) { box.innerHTML = '<b style="color:#C00000">⚠️ Aucun diag amiante pour ce logement</b> : à demander avant de lancer les travaux (' + T.length + ' prestation(s) cochée(s)).'; return; }
  var a = null; try { a = window.EvoludDiagTaches && EvoludDiagTaches.analyserTaches(T, r); } catch (e) { a = null; }
  if (!a) { box.innerHTML = '<span class="mut">Analyse indisponible.</span>'; return; }
  var pb = []; a.taches.forEach(function (t) { t.pts.forEach(function (pt) { if (LIBA[pt.st]) pb.push({ t: t.nom, pt: pt }); }); });
  (a.global || []).forEach(function (g) { pb.push({ t: 'Fenêtres', pt: { st: 'NON', lib: g, txt: '' } }); });
  if (!pb.length) { box.innerHTML = '<b style="color:#2e7d32">✔ Diag OK</b> pour les ' + T.length + ' prestation(s) cochée(s)' + (a.nb.REGLE ? ' <span class="mut">(' + a.nb.REGLE + ' sans règle de contrôle)</span>' : '') + '.'; return; }
  box.innerHTML = '<b style="color:#C00000">⚠️ ' + pb.length + ' point(s) amiante à traiter</b>' + pb.slice(0, 8).map(function (x) { var L = LIBA[x.pt.st]; return '<div class="ixIn" style="margin-top:4px;border-left:4px solid ' + L[2] + ';padding-left:8px">' + L[0] + ' <b>' + E(window.prestLabel ? prestLabel(x.t) : x.t) + '</b> · ' + E(x.pt.lib) + ' : ' + L[1] + (x.pt.txt ? '<div class="small mut">' + E(x.pt.txt) + '</div>' : '') + '</div>'; }).join('') +
    '<div class="row" style="margin-top:6px"><button type="button" class="btn sm sec" id="ixAmC">📋 Copier la demande de diag complémentaire</button></div>';
  document.getElementById('ixAmC').onclick = function () {
    var l = lg(ug), txt = 'Bonjour,\n\nSuite à la VTE du logement ' + ug + ' (' + (l.a || '') + (l.v ? ', ' + l.v : '') + '), merci de faire réaliser un diagnostic amiante complémentaire avant travaux sur :\n' +
      pb.filter(function (x) { return x.pt.st !== 'AM' && x.pt.st !== 'PREC'; }).map(function (x) { return '- ' + (window.prestLabel ? prestLabel(x.t) : x.t) + ' : ' + x.pt.lib; }).join('\n') + '\n\nCordialement,\n' + ((ME && ME.nom) || '');
    try { navigator.clipboard.writeText(txt).then(function () { toastS('Demande copiée'); }); } catch (e) { prompt('Copie le texte :', txt); }
  };
}
function brancherVte() {
  var m = String(location.hash).match(/^#\/vte\/(\d{5,7})/); if (!m) { if (REC) { try { REC.stop(); } catch (e) { } REC = null; } return; }
  var box = document.getElementById('vpBox'); if (!box || document.getElementById('ixVte')) return;
  var ug = m[1], SR = null; style();   /* v6.47 : plus de micro */
  box.insertAdjacentHTML('beforeend', '<div id="ixVte" style="margin-top:10px;border-top:1px solid var(--line,#e3e7ee);padding-top:8px">' +
    '<div class="row" style="gap:6px;align-items:center;flex-wrap:wrap"><b class="grow">☢️ Contrôle amiante</b>' + '' + '</div>' +
    '<div id="ixLive" class="small mut" style="margin-top:4px"></div>' +
    '<div style="margin-top:8px"><b>☢️ Contrôle amiante en direct</b><div id="ixAm" class="small" style="margin-top:4px"></div></div></div>');
  controleAmiante(ug);
  var t1 = null; app().addEventListener('click', function (ev) { if (!document.getElementById('ixAm')) return; if (ev.target.closest && (ev.target.closest('.seg') || ev.target.id === 'vpGo' || ev.target.id === 'vpHab')) { clearTimeout(t1); t1 = setTimeout(function () { controleAmiante(ug); }, 250); } });
  var mic = document.getElementById('ixMic'); if (!mic) return;
  mic.onclick = function () {
    if (REC) { try { REC.stop(); } catch (e) { } return; }
    var r = new SR(); r.lang = 'fr-FR'; r.continuous = true; r.interimResults = true; REC = r;
    var live = document.getElementById('ixLive'), fin = '';
    r.onresult = function (e) { var inter = ''; for (var i = e.resultIndex; i < e.results.length; i++) { var t = e.results[i][0].transcript; if (e.results[i].isFinal) { fin += t + ', '; var ta = document.getElementById('vpTxt'), go = document.getElementById('vpGo'); if (ta && go) { ta.value = t; go.click(); setTimeout(function () { controleAmiante(ug); }, 300); } } else inter += t; }
      live.innerHTML = '🔴 J\'écoute… <i>' + E(inter) + '</i>' + (fin ? '<br>✔ ' + E(fin.replace(/,\s*$/, '')) : ''); };
    r.onerror = function (e) { live.textContent = 'Micro : ' + (e.error === 'not-allowed' ? 'autorise le micro pour ce site' : e.error); };
    r.onend = function () { REC = null; mic.textContent = '🎙️ Dicter mains libres'; mic.classList.remove('ixPulse'); };
    try { r.start(); mic.textContent = '⏹️ Arrêter'; mic.classList.add('ixPulse'); live.textContent = '🔴 J\'écoute… parle naturellement : « deux trappes BP, mur froid RDC 14 m², VMC »'; } catch (e) { live.textContent = 'Dictée impossible sur cet appareil.'; REC = null; }
  };
}

/* ======================================================================
   4) ⏪ MACHINE À REMONTER LE TEMPS
   ====================================================================== */
var PHOTOS = null, PHLE = null;
function photosGamma(ug) {
  try { var m = DB.params.gphMeta; m = m && !m.deleted && m.v; if (!m || !m.n) return null;
    if (PHLE !== m.le) { var s = ''; for (var i = 1; i <= m.n; i++) { var p = DB.params['gphD' + i]; if (!p || p.deleted || typeof p.v !== 'string') return null; s += p.v; } PHOTOS = JSON.parse(s); PHLE = m.le; }
    var d = PHOTOS && PHOTOS.ug && PHOTOS.ug[ug]; if (!d) return null;
    var out = []; (d.l || []).forEach(function (l) { (l[5] || []).forEach(function (f) { out.push({ url: PHOTOS.base + f[0], c: f[1] || l[0], t: l[0], st: l[1] }); }); });
    return out;
  } catch (e) { return null; }
}
var CATI = { diag: '🧪', vte: '📝', vts: '🏁', travaux: '🛠️', commande: '📄', etape: '📌', tache: '✅', photo: '📷', reserve: '🔧', scenario: '🔀', doc: '📎', note: '🗒️' };
var JOUE = null;
function pageTemps(a, q) {
  if (!peut()) return go('#/home');
  titre('⏪ Remonter le temps'); style();
  q = q || {}; var ug = String(q.ug || '').replace(/\D/g, '');
  var h = '<div class="ixHero"><div style="font-size:20px;font-weight:800">⏪ Machine à remonter le temps</div><div class="ixSub">Toute la vie d\'un logement en un geste : diag, VTE, commande, travaux, photos, VTS. La preuve horodatée, prête à montrer.</div>' +
    '<div class="row" style="gap:6px;margin-top:10px"><input id="tmU" inputmode="numeric" placeholder="N° UG" value="' + E(ug) + '" style="max-width:140px;color:#000"><button class="btn sm" id="tmGo" style="background:#e8892b;border:0">Voir</button></div></div>';
  if (!ug) { app().innerHTML = h; bindU(); return; }
  var ev = []; try { ev = (window.EVO_HISTO ? EVO_HISTO.events(ug) : []) || []; } catch (e) { ev = []; }
  ev = ev.filter(function (e) { return e && e.d; }).sort(function (x, y) { return String(x.d).localeCompare(String(y.d)); });
  var l = lg(ug), ph = photosGamma(ug) || [];
  h += '<div class="card"><b>' + E(ug) + '</b> ' + E(l.a || '') + ' <span class="mut">' + E(l.v || '') + '</span></div>';
  if (!ev.length) { app().innerHTML = h + '<div class="card mut">Aucun événement connu pour ce logement.</div>'; bindU(); return; }
  h += '<div class="ixCard"><div class="row" style="align-items:center"><div class="grow"><div class="small mut">État au</div><div id="tmD" style="font-size:22px;font-weight:900">–</div></div><button class="btn sm" id="tmP">▶️ Lecture</button></div>' +
    '<input type="range" class="ixRange" id="tmR" min="0" max="' + (ev.length - 1) + '" value="' + (ev.length - 1) + '" style="margin-top:10px">' +
    '<div class="row small mut"><span class="grow">' + fr(String(ev[0].d).slice(0, 10)) + '</span><span>' + fr(String(ev[ev.length - 1].d).slice(0, 10)) + '</span></div>' +
    '<div id="tmPh" style="margin-top:8px"></div><div id="tmE" class="ixIn" style="margin-top:8px"></div>' +
    '<div class="row noprint" style="margin-top:8px;gap:6px"><button class="btn sm sec" id="tmPdf">🖨️ Dossier de preuve (PDF)</button><a class="btn sm sec" href="#/histo?ug=' + E(ug) + '">🕓 Historique complet</a></div></div>';
  app().innerHTML = h; bindU();
  var R = document.getElementById('tmR');
  var aff = function () {
    var k = +R.value, e = ev[k], d = String(e.d).slice(0, 10), V = ev.slice(0, k + 1);
    document.getElementById('tmD').textContent = new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
    var travaux = V.some(function (x) { return /travaux|tache|photo|vts/.test(x.cat); });
    document.getElementById('tmPh').innerHTML = travaux && ph.length ? '<div class="small mut">📷 Photos après travaux (Gamma)</div><div class="row" style="gap:6px;overflow:auto;flex-wrap:nowrap;margin-top:4px">' + ph.slice(0, 12).map(function (p) { return '<a href="' + E(p.url) + '" target="_blank" rel="noopener" title="' + E(p.c) + '"><img class="ixPh" loading="lazy" src="' + E(p.url) + '" alt="' + E(p.c) + '" onerror="this.replaceWith(Object.assign(document.createElement(\'span\'),{className:\'ixPh small\',textContent:\'📷 ouvrir\',style:\'display:inline-flex;align-items:center;justify-content:center\'}))"></a>'; }).join('') + '</div>' : '';
    document.getElementById('tmE').innerHTML = V.slice().reverse().slice(0, 12).map(function (x, i) { return '<div style="padding:6px 0;border-top:1px solid #eef1f5;' + (i ? 'opacity:.75' : 'font-weight:700') + '"><span class="mut small" style="display:inline-block;width:78px">' + fr(String(x.d).slice(0, 10)) + '</span>' + (CATI[x.cat] || '•') + ' ' + E(x.txt) + (x.proof ? '<div class="small mut" style="margin-left:78px">🔒 ' + E(x.proof) + '</div>' : '') + '</div>'; }).join('');
  };
  R.oninput = aff; aff();
  var bp = document.getElementById('tmP');
  bp.onclick = function () { if (JOUE) { clearInterval(JOUE); JOUE = null; bp.textContent = '▶️ Lecture'; return; } if (+R.value >= ev.length - 1) R.value = 0; aff(); bp.textContent = '⏸️ Pause';
    JOUE = setInterval(function () { if (!document.getElementById('tmR')) { clearInterval(JOUE); JOUE = null; return; } if (+R.value >= ev.length - 1) { clearInterval(JOUE); JOUE = null; bp.textContent = '▶️ Lecture'; return; } R.value = +R.value + 1; aff(); }, Math.max(350, Math.min(1200, 12000 / ev.length))); };
  document.getElementById('tmPdf').onclick = function () {
    var w = window.open('', '_blank'); if (!w) return toastS('Autorise les fenêtres pour imprimer');
    w.document.write('<html><head><meta charset="utf-8"><title>Dossier ' + E(ug) + '</title><style>body{font:12px system-ui;margin:24px;color:#1F3864}h1{font-size:18px;margin:0}td{border-bottom:1px solid #ddd;padding:5px;vertical-align:top}.m{color:#666;font-size:11px}img{width:120px;height:90px;object-fit:cover;margin:3px;border-radius:6px}</style></head><body><h1>Dossier de preuve – logement ' + E(ug) + '</h1><div class="m">' + E(l.a || '') + ' ' + E(l.v || '') + ' · édité le ' + new Date().toLocaleString('fr-FR') + ' · Évolud Chantier</div><table style="border-collapse:collapse;width:100%;margin-top:12px">' +
      ev.map(function (x) { return '<tr><td style="white-space:nowrap">' + fr(String(x.d).slice(0, 10)) + '</td><td>' + (CATI[x.cat] || '') + ' ' + E(x.txt) + (x.by ? ' – ' + E(x.by) : '') + (x.proof ? '<div class="m">Preuve : ' + E(x.proof) + '</div>' : '') + '</td><td class="m">' + E(x.src || '') + '</td></tr>'; }).join('') + '</table>' +
      (ph.length ? '<h3>Photos après travaux (Gamma)</h3>' + ph.map(function (p) { return '<img src="' + E(p.url) + '" alt="">'; }).join('') : '') + '</body></html>');
    w.document.close(); setTimeout(function () { w.print(); }, 600);
  };
}
function bindU() { var b = document.getElementById('tmGo'), i = document.getElementById('tmU'); if (!b) return; var f = function () { go('#/temps?ug=' + encodeURIComponent(i.value.trim())); }; b.onclick = f; i.onkeydown = function (e) { if (e.key === 'Enter') f(); }; }

/* ======================================================================
   5) 🔮 SIMULATEUR « ET SI… »
   ====================================================================== */
var SIM = { dec: 0, acc: 0 };
function scenario(C, p, R, dec, acc) {
  var td = auj(), penG = +p.penGlob || 3000, capP = +p.cap || 10, mois = {}, pen = 0, hors = 0, n = 0;
  var bouge = function (o, k) { if (!o.d) return ''; if (k === 'prog') return o.d; var d = plusJ(o.d, dec * 7); if (acc) { var g = Math.round(diffJ(td, d) * acc / 100); d = plusJ(d, -g); } return d < td ? ouvres(td, 2) : d; };
  [['aprog', C.aprog], ['prog', C.prog], ['proj', C.proj]].forEach(function (z) {
    z[1].forEach(function (o) { var d = bouge(o, z[0]); if (!d) return; n++; var r = R[o.ug] || {}, mt = o.mt || r.mt || 0, cap = mt ? mt * capP / 100 : Infinity, acq = Math.min(r.pen || 0, cap);
      var de = o.lim ? (o.lim > td ? o.lim : td) : '', f = o.lim && d > de && mt ? diffJ(de, d) * mt / penG : 0; pen += Math.min(acq + f, cap); if (o.lim && d > o.lim) hors++;
      var m = d.slice(0, 7); mois[m] = (mois[m] || 0) + mt; });
  });
  return { mois: mois, pen: pen, hors: hors, n: n };
}
function pageSimu() {
  if (!peut()) return go('#/home');
  titre('🔮 Et si…'); style();
  var C = window.EvoludVTS ? EvoludVTS.classer() : { aprog: [], prog: [], proj: [], att: [] }, p = {}, R = {};
  try { p = FIN.PF(); FIN.previsions(FIN.agg()).rows.forEach(function (r) { R[r.ug] = r; }); } catch (e) { }
  var h = '<div class="ixHero"><div style="font-size:20px;font-weight:800">🔮 Simulateur « Et si… »</div><div class="ixSub">Bouge le planning, vois tout de suite l\'effet sur les pénalités et le facturable. Simulation seulement, rien n\'est modifié.</div></div>' +
    '<div class="ixCard"><b>Décaler les travaux et VTS non programmées</b> <span id="smDv" class="mut"></span><input type="range" class="ixRange" id="smDec" min="-4" max="6" step="1" value="' + SIM.dec + '">' +
    '<b style="display:block;margin-top:10px">Accélérer (renfort d\'équipes)</b> <span id="smAv" class="mut"></span><input type="range" class="ixRange" id="smAcc" min="0" max="50" step="5" value="' + SIM.acc + '">' +
    '<div class="small mut">Les VTS déjà programmées dans Gamma ne bougent pas. ' + ((C.att || []).length ? '⏸️ ' + C.att.length + ' logement(s) en attente commande + PGC ne sont pas comptés (aucune date).' : '') + '</div></div>' +
    '<div id="smOut"></div>';
  app().innerHTML = h;
  var A = scenario(C, p, R, 0, 0);
  var rendu = function () {
    SIM.dec = +document.getElementById('smDec').value; SIM.acc = +document.getElementById('smAcc').value;
    document.getElementById('smDv').textContent = SIM.dec ? (SIM.dec > 0 ? '+' : '') + SIM.dec + ' semaine(s)' : 'aucun';
    document.getElementById('smAv').textContent = SIM.acc ? '−' + SIM.acc + ' % sur les délais restants' : 'aucune';
    var B = scenario(C, p, R, SIM.dec, SIM.acc), td = auj(), M = [];
    for (var i = 0; i < 5; i++) { var x = new Date(td.slice(0, 7) + '-15T12:00:00'); x.setMonth(x.getMonth() + i); M.push(iso(x).slice(0, 7)); }
    var mx = Math.max.apply(null, M.map(function (m) { return Math.max(A.mois[m] || 0, B.mois[m] || 0); }).concat([1]));
    var dP = B.pen - A.pen;
    document.getElementById('smOut').innerHTML = '<div class="kpis"><div class="kpi ' + (dP > 0 ? 'r' : dP < 0 ? 'g' : '') + '"><div class="v">' + (dP > 0 ? '+' : '') + kE(dP) + '</div><div class="l">pénalités (' + kE(A.pen) + ' → ' + kE(B.pen) + ')</div></div><div class="kpi ' + (B.hors > A.hors ? 'r' : B.hors < A.hors ? 'g' : '') + '"><div class="v">' + A.hors + ' → ' + B.hors + '</div><div class="l">VTS après la limite</div></div></div>' +
      '<div class="ixCard"><b>💶 Facturable par mois (VTS)</b><div class="small mut"><span class="ixDot" style="background:#9fb3d1"></span>actuel <span class="ixDot" style="background:#e8892b;margin-left:8px"></span>scénario</div>' +
      M.map(function (m) { var a = A.mois[m] || 0, b = B.mois[m] || 0; return '<div style="margin-top:8px"><div class="row small"><b class="grow" style="text-transform:capitalize">' + new Date(m + '-15T12:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) + '</b><span>' + kE(a) + ' → <b>' + kE(b) + '</b></span></div><div class="ixBar" style="background:#9fb3d1;width:' + (a / mx * 100) + '%"></div><div class="ixBar" style="background:#e8892b;margin-top:3px;width:' + (b / mx * 100) + '%"></div></div>'; }).join('') + '</div>';
  };
  document.getElementById('smDec').oninput = rendu; document.getElementById('smAcc').oninput = rendu; rendu();
}

/* ======================================================================
   6) ☕ BRIEF DE 60 SECONDES (lu à voix haute)
   ====================================================================== */
function briefData() {
  var C = { aprog: [], prog: [], proj: [], att: [] }; try { C = EvoludVTS.classer(); } catch (e) { }
  var td = auj(), s7 = plusJ(td, 7), G = null; try { G = DB.params.gammaMaj && DB.params.gammaMaj.v; } catch (e) { }
  var nouv = G && Array.isArray(G.nouv) ? G.nouv : [], Rl = { B: [], D: [], A: [] }; try { Rl = EvoludOptions.relancesData(); } catch (e) { }
  var retard = C.aprog.concat(C.prog, C.proj).filter(function (o) { return o.lim && o.d && o.d > o.lim; });
  var sem = C.prog.filter(function (o) { return o.d && o.d <= s7; });
  var pen = 0; try { pen = FIN.agg().pen; } catch (e) { }
  var dec = [];
  if (retard.length) dec.push(['⚠️', 'Caler les VTS des ' + retard.length + ' logement(s) qui dépassent la limite', '#/risque', 'Voir le risque']);
  if (C.aprog.length) dec.push(['🏁', 'Programmer ' + C.aprog.length + ' VTS : travaux entièrement finis', '#/vtsx', 'Programmer']);
  if (Rl.B.length + Rl.D.length) dec.push(['📨', 'Relancer le client : ' + (Rl.B.length + Rl.D.length) + ' dossier(s) en attente', '#/relances', 'Relancer']);
  if ((C.att || []).length && !P().recu) dec.push(['⏸️', C.att.length + ' VTE en attente commande officielle + PGC : à réclamer au client', '#/cmddce', 'Voir']);
  if (Rl.A.length) dec.push(['☢️', 'Demander ' + Rl.A.length + ' diag(s) amiante complémentaire(s)', '#/relances', 'Demander']);
  return { td: td, nouv: nouv, G: G, C: C, sem: sem, retard: retard, pen: pen, dec: dec.slice(0, 3) };
}
function briefTexte(b) {
  var j = new Date(b.td + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  var t = ['Bonjour' + (typeof ME !== 'undefined' && ME && ME.nom ? ' ' + String(ME.nom).split(' ')[0] : '') + '. Point chantier du ' + j + '.'];
  t.push(b.nouv.length ? 'Gamma : ' + b.nouv.length + ' logement' + (b.nouv.length > 1 ? 's ont' : ' a') + ' bougé depuis la dernière lecture.' : 'Gamma : rien de nouveau depuis la dernière lecture.');
  t.push(b.sem.length ? b.sem.length + ' VTS programmée' + (b.sem.length > 1 ? 's' : '') + ' dans les 7 prochains jours.' : 'Aucune VTS programmée cette semaine.');
  t.push(b.C.aprog.length + ' logement' + (b.C.aprog.length > 1 ? 's' : '') + ' aux travaux entièrement finis attend' + (b.C.aprog.length > 1 ? 'ent leur' : ' sa') + ' VTS.');
  if (b.retard.length) t.push('Attention : ' + b.retard.length + ' VTS prévue' + (b.retard.length > 1 ? 's' : '') + ' après la date limite.');
  if ((b.C.att || []).length) t.push(b.C.att.length + ' VTE restent en attente de la commande officielle et du PGC : aucune date n\'est déclenchée.');
  if (b.pen) t.push('Pénalités calculées à ce jour : ' + Math.round(b.pen).toLocaleString('fr-FR') + ' euros.');
  if (b.dec.length) t.push('Vos ' + b.dec.length + ' décision' + (b.dec.length > 1 ? 's' : '') + ' du jour : ' + b.dec.map(function (d, i) { return (i + 1) + ', ' + d[1]; }).join('. ') + '.');
  t.push('Bonne journée.');
  return t;
}
var VOIX = null;
function pageBrief() {
  if (!peut()) return go('#/home');
  titre('☕ Brief 60 s'); style();
  var b = briefData(), T = briefTexte(b);
  var h = '<div class="ixHero"><div class="ixSub">' + new Date(b.td + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + '</div><div style="font-size:22px;font-weight:900;margin:2px 0 8px">☕ Le brief de 60 secondes</div>' +
    '<div class="row" style="gap:6px"><button class="btn" id="bfPlay" style="background:#e8892b;border:0">▶️ Écouter</button><span class="ixSub" id="bfEtat">Tout ce qui a changé, et 3 décisions.</span></div></div>' +
    '<div class="kpis" style="margin-top:8px"><div class="kpi"><div class="v">' + b.nouv.length + '</div><div class="l">🆕 bougés dans Gamma</div></div><div class="kpi"><div class="v">' + b.sem.length + '</div><div class="l">📅 VTS sous 7 jours</div></div><div class="kpi o"><div class="v">' + b.C.aprog.length + '</div><div class="l">🏁 VTS à programmer</div></div><div class="kpi ' + (b.retard.length ? 'r' : 'g') + '"><div class="v">' + b.retard.length + '</div><div class="l">⚠️ après la limite</div></div></div>' +
    '<div id="bfL">' + T.map(function (x, i) { return '<div class="ixCard" data-i="' + i + '" style="padding:10px 14px;transition:all .3s">' + E(x) + '</div>'; }).join('') + '</div>' +
    (b.dec.length ? '<h3 style="margin:14px 2px 4px">🎯 Décisions du jour</h3>' + b.dec.map(function (d) { return '<div class="ixCard ixIn row" style="align-items:center;gap:10px"><span style="font-size:24px">' + d[0] + '</span><div class="grow">' + E(d[1]) + '</div><a class="btn sm" href="' + d[2] + '">' + E(d[3]) + '</a></div>'; }).join('') : '') +
    (b.nouv.length ? '<details class="card"><summary><b>🆕 Ce qui a bougé dans Gamma (' + b.nouv.length + ')</b></summary><div class="small" style="line-height:1.55;margin-top:6px">' + b.nouv.slice(0, 60).map(function (x) { var u = (String(x).match(/(\d{5,7})/) || [])[1]; return u ? '<a href="#/logement/' + u + '">' + E(x) + '</a>' : E(x); }).join('<br>') + '</div></details>' : '');
  app().innerHTML = h;
  var bt = document.getElementById('bfPlay'), et = document.getElementById('bfEtat');
  var surligne = function (i) { [].slice.call(document.querySelectorAll('#bfL [data-i]')).forEach(function (c) { var on = +c.dataset.i === i; c.style.background = on ? '#fff4e6' : ''; c.style.transform = on ? 'scale(1.02)' : ''; c.style.borderLeft = on ? '5px solid #e8892b' : ''; if (on) c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }); };
  bt.onclick = function () {
    var S = window.speechSynthesis; if (!S) { et.textContent = 'Lecture vocale indisponible sur cet appareil.'; return; }
    if (VOIX) { S.cancel(); VOIX = null; bt.textContent = '▶️ Écouter'; surligne(-1); return; }
    S.cancel(); VOIX = 1; bt.textContent = '⏹️ Arrêter'; var v = (S.getVoices() || []).filter(function (x) { return /^fr/i.test(x.lang); })[0];
    T.forEach(function (x, i) { var u = new SpeechSynthesisUtterance(x); u.lang = 'fr-FR'; if (v) u.voice = v; u.rate = 1.05; u.onstart = function () { surligne(i); }; if (i === T.length - 1) u.onend = function () { VOIX = null; bt.textContent = '▶️ Réécouter'; surligne(-1); }; S.speak(u); });
  };
}

/* ======================================================================
   7) ✨ MODE PRÉSENTATION (#/demo)
   ====================================================================== */
function pageDemo() {
  if (!peut()) return go('#/home');
  titre('✨ Démo direction'); style();
  var X = [['#/risque', '💶', 'Compteur de pénalités en direct', 'Le risque financier en euros. On cale une VTS, le compteur descend.'],
    ['#/logements', '☢️', 'Contrôle amiante en direct', 'Dans une fiche VTE : chaque prestation cochée est vérifiée avec le diag, au moment où on la coche.'],
    ['#/temps', '⏪', 'Machine à remonter le temps', 'Toute la vie d\'un logement, photos comprises : la preuve en 30 secondes.'],
    ['#/simu', '🔮', 'Simulateur « Et si… »', 'On bouge le planning, on voit les pénalités et le facturable changer.'],
    ['#/brief60', '☕', 'Brief de 60 secondes', 'Lu à voix haute chaque matin, avec 3 décisions à un bouton.'],
    ['#/cmddce', '📄', 'Commande + PGC', 'Commande reçue : délais comptés ; saisir ici la date de réception du PGC.']];
  app().innerHTML = '<div class="ixHero"><div class="ixSub">Évolud Chantier</div><div style="font-size:24px;font-weight:900;margin:2px 0">✨ Mode présentation</div><div class="ixSub">Le chantier qui se pilote tout seul : données Gamma lues chaque jour, contrôles automatiques, décisions chiffrées.</div></div>' +
    '<div class="ixDemo">' + X.map(function (x, i) { return '<a href="' + x[0] + '" class="ixCard ixIn" style="animation-delay:' + (i * 70) + 'ms"><div class="row" style="align-items:center;gap:12px"><span style="font-size:30px">' + x[1] + '</span><div class="grow"><b>' + E(x[2]) + '</b><div class="small mut">' + E(x[3]) + '</div></div><span class="mut">›</span></div></a>'; }).join('') + '</div>' +
    '<div class="small mut" style="margin:6px 2px">Contrôle amiante en direct : ouvre une fiche VTE (Logements → un logement → VTE), il est dans la carte « ⚡ VTE assistée ».</div>';
}

/* ======================================================================
   branchements
   ====================================================================== */
var t0 = null;
(window.EVX_READY || Promise.resolve()).then(function () {
  brancherCmd();
  (function reg() {
    if (typeof routes === 'undefined') return setTimeout(reg, 300);
    routes.cmddce = pageCmd; routes.risque = pageRisque; routes.temps = pageTemps; routes.simu = pageSimu; routes.brief60 = pageBrief; routes.demo = pageDemo;
    if (/^#\/(cmddce|risque|temps|simu|brief60|demo)\b/.test(location.hash) && typeof render === 'function') render();
  })();
  try { if (window.ACTIONS && ACTIONS.unshift) { ACTIONS.unshift(['⏸️ Commande officielle + PGC (dates bloquées)', '#/cmddce', '⏸️']); ACTIONS.unshift(['✨ Démo direction (mode présentation)', '#/demo', '✨']); } } catch (e) { }
  (function grp() {
    var O = window.EvoludOptions; if (!O || !O.GROUPES) return setTimeout(grp, 500);
    if (O.GROUPES.__ix) return; O.GROUPES.__ix = 1;
    O.GROUPES.unshift(['✨ Démo direction', [['#/demo', '✨', 'Mode présentation', 'les 5 écrans « waouh »'], ['#/risque', '💶', 'Pénalités en direct', 'compteur en euros, simulation'], ['#/temps', '⏪', 'Remonter le temps', 'vie d\'un logement, preuves, photos'], ['#/simu', '🔮', 'Simulateur « Et si… »', 'décaler, accélérer'], ['#/brief60', '☕', 'Brief 60 secondes', 'lu à voix haute, 3 décisions']]]);
    O.GROUPES.forEach(function (g) { if (/VTS/.test(g[0]) && !g[1].some(function (x) { return x[0] === '#/cmddce'; })) g[1].unshift(['#/cmddce', '⏸️', 'Commande + PGC', 'aucune date tant que ce n\'est pas reçu']); });
  })();
  (function attendre() {
    var a = app(); if (!a) return setTimeout(attendre, 500);
    new MutationObserver(function () { clearTimeout(t0); t0 = setTimeout(function () {
      try { brancherVte(); } catch (e) { console.warn('VTE 90 s', e); }
      patchCharge();
      try { var oh = document.getElementById('optHome'); if (oh && !document.getElementById('ixDemoB')) { var b = oh.querySelector('a,button'); var html = '<a class="btn sm" id="ixDemoB" href="#/demo" style="background:linear-gradient(135deg,#e8892b,#c0392b);border:0;color:#fff">✨ Démo</a>'; if (b && b.parentNode) b.parentNode.insertAdjacentHTML('afterbegin', html); else oh.insertAdjacentHTML('afterbegin', html); } } catch (e) { }
    }, 280); }).observe(a, { childList: true, subtree: true });
  })();
});
window.EvoludInnovCtrl = controleAmiante;
window.EvoludInnov = { P: P, concerne: concerne, risques: risques, scenario: scenario, briefData: briefData, briefTexte: briefTexte };
})();

/* Évolud – v6.44 · 📌 La fiche VTE reste à l'endroit où l'on remplit (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « quand je remplis et valide un champ, l'appli remonte en haut et je dois redescendre à chaque fois ;
 * quand je prends une photo, la page ne doit pas remonter : elle doit rester figée à l'endroit que je remplis ».
 * Sur #/vte/UG : on retient le champ en cours (et sa position à l'écran). Si la page saute en haut sans que l'on ait
 * fait défiler soi-même (nouvel affichage, clavier qui se ferme, retour de l'appareil photo, rechargement de la page),
 * on revient tout de suite au même champ, à la même hauteur. Mémorisé aussi en cas de rechargement (retour photo sur iPhone).
 */
(function () {
'use strict';
if (window.__evStay) return; window.__evStay = 1;
var K = 'evolud_vte_pos_v1', A = null, touche = 0, garde = 0;
var surVte = function () { return /^#\/vte\/\d{5,7}/.test(location.hash); };
function cle(el) {
  if (!el || !el.getAttribute) return '';
  if (el.dataset && el.dataset.mi != null && el.dataset.mk) return '[data-mi="' + el.dataset.mi + '"][data-mk="' + el.dataset.mk + '"]';
  if (el.dataset && el.dataset.n) return '.seg[data-n="' + String(el.dataset.n).replace(/"/g, '\\"') + '"]';
  if (el.id) return '#' + el.id;
  return '';
}
function retenir(el, duree) {
  if (!surVte()) return;
  var cible = el && el.closest ? (el.closest('[data-mi][data-mk],.seg[data-n],.seg[data-mi],[id]:not(#app)') || el) : el;
  if (cible && cible.closest && cible.closest('.seg[data-mi]')) cible = cible.closest('.seg[data-mi]');
  var c = cle(cible); if (!c) { var p = cible && cible.closest && cible.closest('div[style*="border"]'); var i = p && p.querySelector('[data-mi][data-mk]'); if (i) { cible = i; c = cle(i); } }
  var r = cible && cible.getBoundingClientRect ? cible.getBoundingClientRect() : null;
  A = { h: location.hash, c: c, top: r ? r.top : 120, y: window.scrollY, t: Date.now() };
  garde = Date.now() + (duree || 4000);
  try { sessionStorage.setItem(K, JSON.stringify(A)); } catch (e) { }
}
function remettre() {
  if (!A || A.h !== location.hash) return false;
  var el = null; try { el = A.c ? document.querySelector(A.c) : null; } catch (e) { el = null; }
  if (el) { var r = el.getBoundingClientRect(); window.scrollTo(0, window.scrollY + r.top - A.top); }
  else window.scrollTo(0, A.y);
  return true;
}
var sautPossible = function () { return surVte() && A && A.h === location.hash && Date.now() < garde && Date.now() - touche > 700 && A.y > 250; };
document.addEventListener('touchstart', function () { touche = Date.now(); }, { passive: true });
document.addEventListener('touchmove', function () { touche = Date.now(); garde = 0; }, { passive: true });
document.addEventListener('wheel', function () { touche = Date.now(); garde = 0; }, { passive: true });
document.addEventListener('focusin', function (e) { if (surVte()) retenir(e.target, 6000); }, true);
document.addEventListener('input', function (e) { if (surVte()) retenir(e.target, 6000); }, true);
document.addEventListener('click', function (e) { if (!surVte()) return; var b = e.target.closest && e.target.closest('button,label,.seg'); if (b) setTimeout(function () { retenir(e.target, 5000); }, 0); }, true);
document.addEventListener('change', function (e) { if (!surVte()) return; if (e.target && e.target.type === 'file') { retenir(e.target, 20000); [300, 900, 1800, 3000].forEach(function (ms) { setTimeout(function () { if (sautPossible() || (A && Math.abs(window.scrollY - A.y) > 400 && Date.now() - touche > 700)) remettre(); }, ms); }); } else retenir(e.target, 6000); }, true);
document.addEventListener('focusout', function () { if (!surVte()) return; garde = Math.max(garde, Date.now() + 2500); setTimeout(function () { if (sautPossible() && window.scrollY < 120) remettre(); }, 350); }, true);
var tS = null;
window.addEventListener('scroll', function () { if (!sautPossible()) return; if (window.scrollY < 120) { clearTimeout(tS); tS = setTimeout(function () { if (sautPossible() && window.scrollY < 120) remettre(); }, 60); } }, { passive: true });
/* nouvel affichage de la fiche (ou rechargement après la photo) : on revient au champ */
function apresAffichage() {
  if (!surVte()) return;
  if (!A) { try { var s = JSON.parse(sessionStorage.getItem(K) || 'null'); if (s && s.h === location.hash && Date.now() - s.t < 10 * 60e3) { A = s; garde = Date.now() + 5000; } } catch (e) { } }
  if (A && A.h === location.hash && Date.now() < garde && window.scrollY < 120 && A.y > 250) remettre();
}
var tR = null;
(function attendre() {
  var a = document.getElementById('app'); if (!a) return setTimeout(attendre, 400);
  new MutationObserver(function () { clearTimeout(tR); tR = setTimeout(apresAffichage, 120); }).observe(a, { childList: true, subtree: false });
  setTimeout(apresAffichage, 900);
})();
window.addEventListener('pageshow', function () { setTimeout(apresAffichage, 700); });
window.addEventListener('hashchange', function () { if (!surVte()) { A = null; garde = 0; } });
window.EvoludStay = { retenir: retenir, remettre: remettre };
})();

/* Évolud – v6.44 · 📌 Barre du bas fixe (Accueil, Logements, Tâches…) (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « la bande doit rester en bas, elle bouge encore ».
 *  - plus d'effet élastique de la page (c'est lui qui faisait bouger la barre en tirant l'écran) ;
 *  - la barre est dessinée sur son propre calque (elle ne tremble plus au défilement) ;
 *  - quand le clavier est ouvert, la barre est cachée (sur iPhone elle remontait au milieu de l'écran), puis réapparaît en bas.
 */
(function () {
'use strict';
if (window.__evBarre) return; window.__evBarre = 1;
var st = document.createElement('style'); st.id = 'evBarreCss';
st.textContent = 'html,body{overscroll-behavior-y:none}' +
  'nav.tabs,.zone-badge{transform:translate3d(0,0,0);-webkit-transform:translate3d(0,0,0);will-change:transform;backface-visibility:hidden;-webkit-backface-visibility:hidden}' +
  'body.evKb nav.tabs,body.evKb .zone-badge{display:none!important}';
(document.head || document.documentElement).appendChild(st);
var champ = function (el) { return el && (/^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !/^(button|submit|checkbox|radio|file|range|color|date|time|datetime-local|month|week)$/i.test(el.type || ''))); };
var tactile = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
function maj() {
  var vv = window.visualViewport, kb = false;
  if (vv) kb = vv.height < window.innerHeight * 0.75;
  if (!kb && tactile && champ(document.activeElement)) kb = true;
  document.body && document.body.classList.toggle('evKb', kb);
}
document.addEventListener('focusin', function () { setTimeout(maj, 50); }, true);
document.addEventListener('focusout', function () { setTimeout(maj, 120); }, true);
if (window.visualViewport) { visualViewport.addEventListener('resize', maj); }
window.addEventListener('orientationchange', function () { setTimeout(maj, 300); });
})();

/* Évolud – v6.44 · 🎙️ Dictée de la VTE : chaque chose dans son champ (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « quand je dicte, tout se remplit dans les champs prévus, même les menuiseries ; pas dans un bloc :
 * chaque prestation dite à l'oral doit se remplir dans son champ, y compris les quantités ».
 * S'appuie sur la dictée existante (« 🎙️ Dicter la VT », parseVT de v55) et la complète :
 *  - plus rien n'est versé en vrac dans « Observations » : ce qui n'est pas compris est listé à part (bouton pour l'y mettre si on veut) ;
 *  - les morceaux non compris sont repassés dans la reconnaissance de la VTE assistée (33 prestations, synonymes) ;
 *  - quantités : « mur froid séjour 14 m² », « 3 radiateurs », « rampant 4,5 ml », « 3,2 par 2,5 » → case quantité de la prestation ;
 *  - menuiseries : pièce (« chambre un » → Chambre 1), largeur, hauteur, sens, et aussi volet (« sans volet »), entrée d'air,
 *    vitrage (« brouillé », « feuilleté », « clair »), vantaux (« deux vantaux », « fixe ») dans leurs boutons ;
 *  - le bouton 🎙️ « Dicter mains libres » de la VTE assistée passe par le même chemin.
 */
(function () {
'use strict';
return;   /* v6.47 : dictée champ par champ supprimée à la demande de Saïd */
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var N = function (s) { return ' ' + String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ').replace(/[-–]/g, ' ').replace(/\s+/g, ' ') + ' '; };
var NUM = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };
var LAST = null;
function segments(txt) { return String(txt || '').split(/\s*[.;\n]\s*|\s*,\s*(?!\d)|\s+et\s+|\s+puis\s+|\s+ensuite\s+/i).map(function (c) { return c.trim(); }).filter(Boolean); }
function prestList() { try { return (SEED.prestations || []).map(function (p) { return p.n; }); } catch (e) { return []; } }
function unite(pr) { try { var p = (window.EVO_V623 && EVO_V623.NP || []).filter(function (x) { return x.n === pr; })[0]; return p ? p.u : ''; } catch (e) { return ''; } }
/* quantité dite dans un morceau de phrase */
function quantite(seg, u) {
  var s = ' ' + String(seg || '').replace(/(\d)\s+(\d{3})\b/g, '$1$2') + ' ', n = N(s);
  Object.keys(NUM).forEach(function (w) { n = n.replace(new RegExp(' ' + w + ' (?=(trappes?|radiateurs?|grilles?|bouches?|portes?|fenetres?|velux|m2|metres?|ml|unites?|fois))', 'g'), ' ' + NUM[w] + ' '); });
  if (u === 'm²') { var d = n.match(/ (\d+(?:[.,]\d+)?) ?(?:m )?(?:par|x|sur|fois) ?(\d+(?:[.,]\d+)?)/); if (d && +d[1].replace(',', '.') < 30 && +d[2].replace(',', '.') < 30) return d[1] + 'x' + d[2]; }
  var m = n.match(/ (\d+(?:[.,]\d+)?) ?(m2|m²|metres? carres?|ml|metres? lineaires?|metres?|m|u|unites?)? /);
  if (!m) return null; var v = m[1].replace('.', ','); if (+v.replace(',', '.') > 500) return null; return v;
}
function mettreQte(pr, v) {
  try { var box = document.querySelector('[data-vq="' + CSS.escape(pr) + '"]'), i = box && box.querySelector('[data-vqq]'); if (!i) return false;
    i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return true; } catch (e) { return false; }
}
var piece = function (p) { return String(p || '').replace(/\b(un|une)\b/i, '1').replace(/\bdeux\b/i, '2').replace(/\btrois\b/i, '3').replace(/\bquatre\b/i, '4').replace(/\bsejour\b/i, 'Séjour').replace(/\bsdb\b/i, 'Salle de bain').replace(/\bwc\b/i, 'WC').replace(/^\w/, function (x) { return x.toUpperCase(); }); };
/* options de menuiserie dites dans le même morceau */
function optsMen(seg) {
  var n = N(seg), o = {};
  if (/ (sans volet|pas de volet|volet non|sans vr)/.test(n)) o.volet = 'Non'; else if (/ (avec volet|volet roulant|volet oui)/.test(n)) o.volet = 'Oui';
  if (/ (sans entree d air|pas d entree d air|entree d air non|sans grille)/.test(n)) o.air = 'Non'; else if (/ (avec entree d air|entree d air oui)/.test(n)) o.air = 'Oui';
  if (/ brouille.{0,20}feuillete|feuillete.{0,20}brouille/.test(n)) o.vitrage = 'Brouillé + feuilleté anti-effraction'; else if (/ feuillete| anti effraction/.test(n)) o.vitrage = 'Feuilleté anti-effraction'; else if (/ brouille| opaque| depoli/.test(n)) o.vitrage = 'Brouillé'; else if (/ vitrage clair| clair /.test(n)) o.vitrage = 'Clair'; else if (/ plein /.test(n)) o.vitrage = 'Plein';
  if (/ (2|deux) vantaux| double vantail/.test(n)) o.vantaux = '2'; else if (/ (1|un) vantail| simple vantail/.test(n)) o.vantaux = '1'; else if (/ fixe /.test(n)) o.vantaux = 'Fixe';
  return o;
}
function segMenuiseries(txt) {
  return segments(txt).filter(function (c) { var n = N(c); return /(fenetre|menuiserie|chassis|baie|porte)/.test(n) && /\d+\s*(?:mm|cm)?\s*(?:par|x|sur|fois)\s*\d+|largeur|hauteur|de large/.test(n); });
}
function cliquerSeg(i, k, val) {
  var sg = document.querySelector('.seg[data-mi="' + i + '"][data-mk="' + k + '"]'); if (!sg) return false;
  var b = [].slice.call(sg.querySelectorAll('button')).filter(function (x) { return x.textContent.trim() === val; })[0];
  if (!b || b.classList.contains('on')) return false; b.click(); return true;
}
function brancher() {
  if (typeof window.parseVT !== 'function') return setTimeout(brancher, 500);
  if (window.parseVT.__ev) return;
  var p0 = window.parseVT;
  var f = function (txt) {
    var r = p0(txt), P = prestList().filter(function (p) { return document.querySelector('.seg[data-n="' + CSS.escape(p) + '"]'); }), Q = [], ko = [];
    var nMen0 = document.querySelectorAll('input[data-mi][data-mk="piece"]').length;
    /* morceaux non compris : seconde reconnaissance (VTE assistée) */
    (r.reste || []).forEach(function (c) {
      var pr = window.EvoludVtePlus && P.length ? EvoludVtePlus.reconnaitre(c, P) : null;
      if (pr) { if (!r.prest[pr]) r.prest[pr] = 'a_faire'; r.where = r.where || {}; if (!r.where[pr]) r.where[pr] = c; } else ko.push(c);
    });
    r.reste = [];   /* plus rien en vrac dans « Observations » */
    /* quantités */
    Object.keys(r.prest).forEach(function (pr) { var u = unite(pr), seg = (r.where || {})[pr]; if (!u || !seg || r.prest[pr] === 'annule' || r.prest[pr] === 'fait') return; var q = quantite(seg, u); if (q != null) Q.push([pr, q, u]); });
    /* menuiseries : pièce propre + options */
    var SM = segMenuiseries(txt);
    (r.mens || []).forEach(function (m, k) { m.piece = piece(m.piece); m._o = optsMen(SM[k] || ''); if (m.rq && Object.keys(m._o).length && !/(imposte|allege|seuil|oscillo|coulissant)/i.test(m.rq)) m.rq = ''; });
    LAST = { Q: Q, ko: ko, mens: r.mens || [], n0: nMen0, t: Date.now() };
    apres(LAST);
    return r;
  };
  f.__ev = 1; window.parseVT = f;
}
function apres(L) {
  var essais = 0;
  (function attendre() {
    if (LAST !== L) return;
    var n = document.querySelectorAll('input[data-mi][data-mk="piece"]').length;
    if (n < L.n0 + L.mens.length && essais++ < 60) return setTimeout(attendre, 120);
    setTimeout(function () {
      var done = [];
      L.Q.forEach(function (x) { if (mettreQte(x[0], x[1])) done.push((window.prestLabel ? prestLabel(x[0]) : x[0]) + ' = ' + x[1] + ' ' + x[2]); });
      L.mens.forEach(function (m, k) { var i = L.n0 + k; Object.keys(m._o || {}).forEach(function (key) { if (cliquerSeg(i, key, m._o[key])) done.push('M' + (i + 1) + ' ' + (key === 'air' ? 'entrée d\'air' : key) + ' : ' + m._o[key]); }); });
      var res = document.getElementById('dres'); if (!res) return;
      var h = '';
      if (done.length) h += '<div style="margin-top:6px;color:var(--green)"><b>✔ Aussi rempli :</b> ' + done.map(E).join(' · ') + '</div>';
      if (L.ko.length) h += '<div style="margin-top:6px;color:var(--orange,#e8892b)"><b>❓ Pas compris (' + L.ko.length + ')</b> : ' + L.ko.map(E).join(' · ') + '<div class="row" style="margin-top:4px"><button type="button" class="btn sm sec" id="dkoObs">➕ Mettre en observations</button></div></div>';
      var z = document.getElementById('dres2'); if (!z) { res.insertAdjacentHTML('afterend', '<div id="dres2" class="small"></div>'); z = document.getElementById('dres2'); }
      z.innerHTML = h;
      var b = document.getElementById('dkoObs'); if (b) b.onclick = function () { var ob = document.getElementById('ob'); if (ob) { ob.value = (ob.value ? ob.value + '\n' : '') + L.ko.join(' · '); b.disabled = true; b.textContent = '✔ Ajouté aux observations'; } };
    }, 350);
  })();
}
/* le micro de la VTE assistée passe par la même dictée complète */
function relierMicro() {
  if (!/^#\/vte\//.test(location.hash)) return;
  var vg = document.getElementById('vpGo'), tx = document.getElementById('dtx'), go = document.getElementById('dgo');
  if (!vg || !tx || !go || vg.dataset.ev) return; vg.dataset.ev = 1;
  vg.addEventListener('click', function (e) {
    var t = document.getElementById('vpTxt'); if (!t || !t.value.trim()) return;
    e.stopImmediatePropagation(); e.preventDefault();
    tx.value = (tx.value ? tx.value.replace(/\s*$/, '') + '. ' : '') + t.value.trim(); t.value = '';
    go.click();
    var r = document.getElementById('vpRes'); if (r) r.innerHTML = '✔ Envoyé à la dictée complète : voir le résultat dans « 🎙️ Dicter la VT ».';
  }, true);
}
var t0 = null;
(window.EVX_READY || Promise.resolve()).then(function () {
  brancher();
  (function attendre() { var a = document.getElementById('app'); if (!a) return setTimeout(attendre, 500);
    new MutationObserver(function () { clearTimeout(t0); t0 = setTimeout(relierMicro, 300); }).observe(a, { childList: true, subtree: true }); })();
});
window.EvoludDicte = { quantite: quantite, optsMen: optsMen, piece: piece };
})();

/* Évolud – v6.44 · MEXT sans le nom Grosfilex (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « enlève juste le nom Grosfilex et laisse MEXT ». Affichage seulement : les données internes (code entreprise)
 * et les colonnes de l'Excel planning restent identiques, pour ne rien casser.
 */
(function () {
'use strict';
if (window.__evMext) return; window.__evMext = 1;
var RE = /gros\s*fil+l?ex/i;
function propre(t) {
  return t.replace(/MEXT\s*[–—-]\s*GROS\s*FIL+L?EX/gi, 'MEXT').replace(/GROS\s*FIL+L?EX\s*[–—-]\s*MEXT/gi, 'MEXT')
    .replace(/GROS\s*FIL+L?EX\s*\(menuiseries ext\.?\)/gi, 'MEXT (menuiseries ext.)').replace(/GROS\s*FIL+L?EX/gi, 'MEXT').replace(/\bMEXT(\s*[\/·,]?\s*MEXT)+\b/g, 'MEXT');
}
function nettoie(racine) {
  if (!racine) return;
  if (racine.nodeType === 3) { if (RE.test(racine.nodeValue)) racine.nodeValue = propre(racine.nodeValue); return; }
  if (racine.nodeType !== 1 || /^(SCRIPT|STYLE|TEXTAREA|INPUT)$/.test(racine.tagName)) return;
  if (!RE.test(racine.textContent || '')) return;
  var w = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT, null), n, L = [];
  while ((n = w.nextNode())) if (RE.test(n.nodeValue) && !(n.parentNode && /^(SCRIPT|STYLE|TEXTAREA)$/.test(n.parentNode.tagName))) L.push(n);
  L.forEach(function (x) { x.nodeValue = propre(x.nodeValue); });
}
function go() {
  if (!document.body) return setTimeout(go, 200);
  nettoie(document.body);
  new MutationObserver(function (M) { M.forEach(function (m) { if (m.type === 'characterData') nettoie(m.target); else m.addedNodes.forEach(nettoie); }); })
    .observe(document.body, { childList: true, subtree: true, characterData: true });
}
go();
window.EvoludMext = { propre: propre };
})();

/* Évolud – v6.45 · ⏸️ Planning chemin de fer : pas de date sans commande officielle + PGC (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd (03/12) : « tout ça c'est pas bon, on n'a pas reçu la commande ni le PGC du client, donc ces dates sont à supprimer ».
 *  - la replanification (planning VERSION D) ne planifie plus les logements dont la VTE est faite depuis le 01/11 tant que la date
 *    de réception commande + PGC n'est pas saisie (#/cmddce) : ils sortent de « 🆕 NEW réalisables vite » et de « Partie 1 à finir » ;
 *  - une carte « ⏸️ En attente commande officielle + PGC » les liste, sans date ;
 *  - bouton 🧹 pour retirer les dates déjà inscrites sur leurs tâches par « ✅ Inscrire les dates dans les tâches »
 *    (les RDV pris avec le locataire ou à la main ne sont pas touchés). Confirmation demandée avant.
 */
(function () {
'use strict';
if (window.__evX30 && 1) return; window.__evX30 = 1;
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var fr = function (s) { return s ? String(s).slice(0, 10).split('-').reverse().join('/') : ''; };
function vteXl(ug) { try { var X = typeof XLD !== 'undefined' ? XLD : (window.XLD || {}), n = (X.N || {})[ug], v = n && n[0]; if (!v) return ''; if (typeof v === 'number') return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10); var m = String(v).match(/^(\d{4}-\d{2}-\d{2})/) || String(v).match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? (m[3] ? m[3] + '-' + m[2] + '-' + m[1] : m[1]) : ''; } catch (e) { return ''; } }
function bloque(ug) { try { var I = window.EvoludInnov; if (!I || I.P().recu || I.P().mode === 'cmd') return false; if (I.concerne(ug)) return true;
  var d = vteXl(ug); return !!(d && d >= I.P().depuis && !((log(ug) || {}).cmdV)); } catch (e) { return false; } }
function brancher() {
  if (typeof window.x30cls !== 'function') return setTimeout(brancher, 500);
  if (window.x30cls.__dce) return;
  var x0 = window.x30cls;
  var f = function (ug, P) { var r = x0(ug, P); try { if (r && !/^(annul|vts|rien)$/.test(r.k) && bloque(ug)) { r.k = 'bloq'; r.why = '⏸️ Commande officielle + PGC pas reçus'; r.attCmd = true; } } catch (e) { } return r; };
  f.__dce = 1; window.x30cls = f;
}
function tachesDatees() {
  var out = []; try {
    Object.values(DB.taches || {}).forEach(function (t) {
      if (!t || t.deleted || !t.rdv || !t.rdv.date || ['terminee', 'gamma'].indexOf(t.statut) >= 0 || !bloque(String(t.ug))) return;
      var L = t.rdvLog || [], d = L[L.length - 1];
      if (d && d.type === 'planning' && /Replanification planning VERSION D/.test(d.txt || '') && d.rdv === t.rdv.date) out.push(t);
    });
  } catch (e) { }
  return out;
}
function carte() {
  if (!/^#\/geotemp/.test(location.hash) || document.getElementById('x45C')) return;
  var c = document.getElementById('x30C'); if (!c) return;
  var U = []; try { var X = typeof XLD !== 'undefined' ? XLD : (window.XLD || {}); U = Object.keys(X.N || {}).concat(Object.keys(X.D || {})).filter(function (u, i, a) { return a.indexOf(u) === i && bloque(u); }); } catch (e) { }
  if (!U.length && !tachesDatees().length) return;
  var T = tachesDatees(), adr = function (u) { try { return (log(u) || {}).a || ''; } catch (e) { return ''; } };
  c.insertAdjacentHTML('afterbegin', '<div id="x45C" style="margin-bottom:10px;padding:10px;border-radius:10px;background:#fbf3e2;border-left:5px solid #b0892b">' +
    '<b>⏸️ En attente commande officielle + PGC (' + U.length + ' logement' + (U.length > 1 ? 's' : '') + ')</b>' +
    '<div class="small mut">VTE faites depuis le ' + fr((window.EvoludInnov && EvoludInnov.P().depuis) || '2026-11-01') + ' : pas de travaux ni de date tant que la commande et le PGC ne sont pas reçus. Ils ne sont plus planifiés ci-dessous. <a href="#/cmddce">Saisir la date de réception ›</a></div>' +
    (U.length ? '<details style="margin-top:4px"><summary class="small">Voir la liste</summary><div class="small" style="line-height:1.6">' + U.map(function (u) { return '<a href="#/logement/' + E(u) + '">' + E(u) + '</a> ' + E(adr(u)); }).join('<br>') + '</div></details>' : '') +
    (T.length ? '<div style="margin-top:6px"><button class="btn sm" id="x45R" style="background:#b0892b;border:0">🧹 Retirer les ' + T.length + ' date(s) déjà inscrite(s) sur leurs tâches</button><div class="small mut">Seulement les dates mises par « ✅ Inscrire les dates dans les tâches ». Les RDV pris avec le locataire ne bougent pas.</div></div>' : '') + '</div>');
  var b = document.getElementById('x45R'); if (b) b.onclick = function () {
    var L = tachesDatees(); if (!L.length) return;
    if (!confirm('Retirer la date de ' + L.length + ' tâche(s) sur ' + new Set(L.map(function (t) { return t.ug; })).size + ' logement(s) en attente commande + PGC ?\nElles repassent « à planifier », sans date.')) return;
    L.forEach(function (t) { var d = t.rdv.date; t.rdv = Object.assign({}, t.rdv, { date: '' }); t.statut = t.assignee ? 'affectee' : 'a_planifier';
      t.rdvLog = (t.rdvLog || []).concat([{ ts: Date.now(), par: (window.ME && ME.id) || '', type: 'planning', txt: 'Date du ' + fr(d) + ' retirée : commande officielle + PGC pas reçus', rdv: '' }]); upsert('taches', t); });
    try { if (window._pc) _pc.t = 0; } catch (e) { }
    try { toast('🧹 ' + L.length + ' date(s) retirée(s)'); } catch (e) { }
    try { window.__ordo = null; window.__x30 = null; } catch (e) { }
    if (typeof render === 'function') render();
  };
}
var t0 = null;
(window.EVX_READY || Promise.resolve()).then(function () {
  brancher();
  (function attendre() { var a = document.getElementById('app'); if (!a) return setTimeout(attendre, 500);
    new MutationObserver(function () { clearTimeout(t0); t0 = setTimeout(carte, 250); }).observe(a, { childList: true, subtree: true }); })();
});
window.EvoludX30 = { bloque: bloque, tachesDatees: tachesDatees };
})();

/* Évolud – v6.45 · 🔢 Nombre de tâches restant à faire, toujours visible (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « combien de tâches restent à faire ? je veux un chiffre visible ».
 *  - pastille rouge avec le nombre sur l'onglet 🛠️ Tâches de la barre du bas (visible partout) ;
 *  - bandeau en haut de l'Accueil et de l'écran Tâches : total, détail par entreprise, et combien sont en attente commande + PGC.
 * Tâche restante = tâche non supprimée, ni terminée, ni close par Gamma, sur un logement d'Évolud non annulé.
 */
(function () {
'use strict';
if (window.__evNbT) return; window.__evNbT = 1;
var ENT = function (p) { try { return (typeof PREST_ENT !== 'undefined' && PREST_ENT[p]) || 'BBNE'; } catch (e) { return 'BBNE'; } };
var nomE = function (e) { return /grosfil/i.test(e) ? 'MEXT' : e; };
function annule(ug) { try { var A = (typeof XLD !== 'undefined' && XLD.A) || []; if (A.indexOf(ug) >= 0) return true; var x = window.EVO_XLD && EVO_XLD.A; return !!(x && x.indexOf && x.indexOf(ug) >= 0); } catch (e) { return false; } }
function compter() {
  var r = { n: 0, att: 0, lg: {}, e: {}, fut: 0, futAtt: 0 }, vus = {};
  var garde = function (ug) { if (typeof SEEDMAP !== 'undefined' && !SEEDMAP[ug]) return false; if (annule(ug)) return false; try { if (typeof inCh === 'function' && !inCh(ug)) return false; } catch (e) { } return true; };
  var bloq = function (ug) { try { return !!(window.EvoludX30 && EvoludX30.bloque(ug)); } catch (e) { return false; } };
  var ajoute = function (ug, prest, futur) { r.n++; r.lg[ug] = 1; var e = nomE(ENT(prest)); r.e[e] = (r.e[e] || 0) + 1; var b = bloq(ug); if (b) r.att++; if (futur) { r.fut++; if (b) r.futAtt++; } };
  try {
    /* 1) tâches de l'appli encore ouvertes */
    Object.values(DB.taches || {}).forEach(function (t) {
      if (!t || t.deleted || !t.ug) return; var ug = String(t.ug);
      (vus[ug] = vus[ug] || {})[String(t.prest || '').toLowerCase()] = 1;
      if (['terminee', 'gamma'].indexOf(t.statut) >= 0 || !garde(ug)) return;
      ajoute(ug, t.prest, false);
    });
    /* 2) v6.45 : travaux prévus mais pas encore en tâche (VTE de l'appli, puis « non » du planning Excel), dont les logements en attente commande + PGC */
    var deja = function (ug, p) { return !!(vus[ug] && vus[ug][String(p || '').toLowerCase()]); };
    var marque = function (ug, p) { (vus[ug] = vus[ug] || {})[String(p || '').toLowerCase()] = 1; };
    Object.values(DB.vtes || {}).forEach(function (v) {
      if (!v || v.deleted || !v.ug || !(v.date || v.validee)) return; var ug = String(v.ug); if (!garde(ug)) return;
      Object.keys(v.prest || {}).forEach(function (p) { var st = String(v.prest[p] || '').toLowerCase(); if (!/^(a_faire|dp|non)$/.test(st) || deja(ug, p)) return; marque(ug, p); ajoute(ug, p, true); });
    });
    var X = typeof XLD !== 'undefined' ? XLD : (window.XLD || {});
    var todoXl = function (ug) { var nw = (X.N || {})[ug], K = (X.K || {})[ug]; var L = nw ? (nw[4] || []).concat(nw[5] || []) : K ? (K[0] || []).concat(K[1] || []) : []; var done = ((X.D || {})[ug] || [])[2] || []; return L.filter(function (p) { return done.indexOf(p) < 0; }); };
    Object.keys(X.N || {}).concat(Object.keys(X.D || {})).forEach(function (ug, i, A) {
      if (A.indexOf(ug) !== i || !garde(ug)) return;
      try { var st = ((X.D || {})[ug] || [])[0] || ((X.N || {})[ug] || [])[1] || ''; if (/^VTS/i.test(String(st))) return; } catch (e) { }
      todoXl(ug).forEach(function (p) { if (deja(ug, p)) return; marque(ug, p); ajoute(ug, p, true); });
    });
  } catch (e) { console.warn('nb tâches', e); }
  r.nl = Object.keys(r.lg).length; return r;
}
function css() {
  if (document.getElementById('nbtCss')) return;
  var s = document.createElement('style'); s.id = 'nbtCss';
  s.textContent = 'nav.tabs a{position:relative}.nbtPill{position:absolute;top:2px;left:50%;margin-left:6px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#C00000;color:#fff;font-size:11px;font-weight:800;line-height:18px;text-align:center;box-shadow:0 0 0 2px #fff}' +
    '#nbtBan{display:flex;align-items:center;gap:12px;background:linear-gradient(135deg,#1F3864,#2F5597);color:#fff;border-radius:14px;padding:12px 14px;margin:8px 0;text-decoration:none}#nbtBan .v{font-size:34px;font-weight:900;line-height:1}#nbtBan .s{font-size:12px;opacity:.9}';
  document.head.appendChild(s);
}
function maj() {
  css(); var r = compter();
  [].slice.call(document.querySelectorAll('nav.tabs a[href="#/taches"]')).forEach(function (a) {
    var p = a.querySelector('.nbtPill'); if (!p) { p = document.createElement('span'); p.className = 'nbtPill'; a.appendChild(p); }
    var tx = r.n > 999 ? '999+' : String(r.n); if (p.textContent !== tx) p.textContent = tx; var dsp = r.n ? '' : 'none'; if (p.style.display !== dsp) p.style.display = dsp;
  });
  if (!/^#\/(home|taches)?(\?|$)/.test(location.hash || '#/home') && location.hash) return;
  var app = document.getElementById('app'); if (!app || !app.firstElementChild) return;
  var det = Object.keys(r.e).sort(function (a, b) { return r.e[b] - r.e[a]; }).map(function (e) { return e + ' ' + r.e[e]; }).join(' · ');
  var html = '<div class="v">' + r.n + '</div><div><b>tâche' + (r.n > 1 ? 's' : '') + ' restant à faire</b> sur ' + r.nl + ' logement' + (r.nl > 1 ? 's' : '') +
    '<div class="s">' + det + (r.fut ? '<br>📋 dont ' + r.fut + ' prévue' + (r.fut > 1 ? 's' : '') + ' (VTE / planning Excel) pas encore créée' + (r.fut > 1 ? 's' : '') + ' en tâche' : '') + (r.att ? '<br>⏸️ dont ' + r.att + ' en attente commande + PGC (pas de date)' : '') + '</div></div>';
  var b = document.getElementById('nbtBan');
  if (!b) { app.insertAdjacentHTML('afterbegin', '<a id="nbtBan" href="#/taches">' + html + '</a>'); }
  else if (b.innerHTML !== html) b.innerHTML = html;
}
var t0 = null;
(window.EVX_READY || Promise.resolve()).then(function () {
  (function attendre() { var a = document.getElementById('app'), n = document.getElementById('tabs'); if (!a) return setTimeout(attendre, 500);
    var ob = new MutationObserver(function (M) { if (M.every(function (m) { return m.target.closest && m.target.closest('#nbtBan,.nbtPill'); })) return; clearTimeout(t0); t0 = setTimeout(maj, 300); });
    ob.observe(a, { childList: true, subtree: true }); if (n) ob.observe(n, { childList: true, subtree: true });
    setTimeout(maj, 800); setInterval(maj, 30000); })();
});
window.EvoludNbTaches = { compter: compter };
})();

/* Évolud – v6.45 · 🖱️ La page ne remonte plus toute seule (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « quand je descends avec la molette pour regarder la fiche d'un logement ou autre, systématiquement l'appli
 * remonte la page ; on ne peut pas finir d'analyser chaque ligne ».
 * Cause : la synchronisation automatique (toutes les 2 minutes et après chaque enregistrement) redessine l'écran et le remet en haut.
 * Correctif : quand l'écran est redessiné SANS changer de page, on garde la position (on ne remonte en haut que si l'on change de page).
 * Si l'on fait défiler soi-même pendant le redessin, on n'intervient pas.
 */
(function () {
'use strict';
if (window.__evGardePos) return; window.__evGardePos = 1;
var dernier = null, bouge = 0;
['wheel', 'touchmove', 'keydown', 'mousedown'].forEach(function (ev) { window.addEventListener(ev, function () { bouge = Date.now(); }, { passive: true, capture: true }); });
function remettre(y, t0) {
  var aller = function () { if (bouge > t0) return; var max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight); window.scrollTo(0, Math.min(y, max)); };
  aller(); requestAnimationFrame(aller); [60, 200, 500, 1000, 1800].forEach(function (ms) { setTimeout(aller, ms); });
}
function brancher() {
  if (typeof window.render !== 'function') return setTimeout(brancher, 300);
  if (window.render.__pos) return;
  var r0 = window.render;
  var f = function () {
    var h = location.hash, meme = h === dernier, y = window.scrollY, t0 = Date.now();
    var out = r0.apply(this, arguments);
    dernier = location.hash;
    if (meme && y > 40 && location.hash === h) remettre(y, t0);
    return out;
  };
  f.__pos = 1; window.render = f;
}
(window.EVX_READY || Promise.resolve()).then(function () { brancher(); setTimeout(brancher, 2000); setTimeout(brancher, 6000); });
window.addEventListener('hashchange', function () { setTimeout(function () { dernier = location.hash; }, 0); });
})();

/* Évolud – v6.45 · ☢️ Diags : le complément demandé par la VTE apparaît aussi dans la liste (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « pourquoi je ne trouve pas le 17 Beauséjour alors qu'on a besoin d'un diag complémentaire ? ».
 * Avant : la liste ☢️ Diags ne montrait que la lecture du rapport ; le besoin né de la VTE (tâche par tâche) n'y était pas,
 * et l'analyse VTE n'était gardée que pour les VTE des 7 derniers jours. Maintenant, pour chaque logement dont la VTE est faite :
 *  - zones non couvertes par le diag → « Complément » + ligne « Après VTE : tâche → zone à sonder » ;
 *  - VTE faite mais aucun diag dans l'appli → le logement apparaît avec « Diag amiante manquant ».
 */
(function () {
'use strict';
var vteFaite = function (ug) { try { var v = vteOf(ug); return !!(v && !v.deleted && (v.date || v.validee)); } catch (e) { return false; } };
var lab = function (n) { try { return window.prestLabel ? prestLabel(n) : n; } catch (e) { return n; } };
window.__evApresVte = function (R) {
  var D = window.EvoludDiagTaches; if (!D || typeof D.analyse !== 'function') return R;
  var par = {}; R.forEach(function (x) { par[x.ug] = x; });
  var U = []; try { var vu = {}; Object.values(DB.vtes || {}).forEach(function (v) { if (v && v.ug && !vu[v.ug]) { vu[v.ug] = 1; U.push(String(v.ug)); } }); } catch (e) { }
  U.forEach(function (ug) {
    try {
      if (typeof SEEDMAP !== 'undefined' && !SEEDMAP[ug]) return; if (!vteFaite(ug)) return;
      var a = D.analyse(ug); if (!a || a.vide) return;
      var pts = []; (a.taches || []).forEach(function (t) { (t.pts || []).forEach(function (pt) { if (pt.st === 'NON') pts.push('Après VTE : ' + lab(t.nom) + ' → ' + pt.lib); }); });
      (a.global || []).forEach(function (g) { pts.push('Après VTE : ' + g); });
      var x = par[ug];
      if (!x) {
        if (!a.manque) return;
        var l = {}; try { l = log(ug) || {}; } catch (e) { }
        x = { ug: ug, r: { adr: l.a || a.a || '', ville: l.v || a.v || '', date: 'VTE du ' + String(a.vte || '').split('-').reverse().join('/'), am: '', compl: 'OUI', items: ['Diag amiante manquant : à demander avant travaux'], ou: [] }, A: { src: 'VTE (aucun diag dans l\'appli)' } };
        R.push(x); par[ug] = x; return;
      }
      if (pts.length) { x.r = Object.assign({}, x.r, { compl: 'OUI', items: (x.r.items || []).concat(pts.filter(function (p) { return (x.r.items || []).indexOf(p) < 0; })) }); }
    } catch (e) { }
  });
  return R;
};
})();

/* Évolud – v6.45 · 📍 Pour chaque tâche de la VTE : où ? (pièce + mur / plafond / sol…) → analyse amiante précise (v1.0) · fait par Saïd OUFQIR
 * Demande de la direction (via Saïd) : « pour la trappe 30×30 tu marques diag complémentaire alors que je n'ai pas dit où on la met ;
 * à chaque tâche, demande à quel endroit on la met, mur ou plafond, et regarde en fonction s'il faut un diag (ex. té thermostatique) ».
 *  - sous chaque prestation cochée dans la VTE : « 📍 Où ? » → pièces (Séjour, Chambre 1…) + support (mur, plafond, sol, menuiserie,
 *    radiateur / tuyauterie, faïence, plinthes, combles). Enregistré tout de suite dans la fiche du logement (log.ouT).
 *  - tant que ce n'est pas indiqué : « 📍 Pièce à préciser » au lieu de « diag complémentaire » (sauf tâches dont l'endroit est évident :
 *    fenêtres, porte BS, porte d'entrée, SDB, escalier, cave…) ; une fois indiqué : analyse sur ces murs / plafonds / sols-là.
 *  - la dictée comprend aussi l'endroit : « té thermostatique chambre 1 », « trappe 30 30 mur séjour ».
 */
(function () {
'use strict';
if (window.__evOu) return; window.__evOu = 1;
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var nz = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ''); };
var PCS = [['ENT', 'Entrée'], ['SEJ', 'Séjour'], ['CUI', 'Cuisine'], ['CH1', 'Ch. 1'], ['CH2', 'Ch. 2'], ['CH3', 'Ch. 3'], ['SDB', 'SDB'], ['WC', 'WC'], ['DGT', 'Dégagement'], ['PAL', 'Palier'], ['ESC1', 'Escalier'], ['COMB', 'Combles'], ['CAVE', 'Cave'], ['GAR', 'Garage'], ['EXT', 'Extérieur']];
var SUP = [['mur', 'Mur'], ['plafond', 'Plafond'], ['sol', 'Sol'], ['menuiserie', 'Menuiserie / porte'], ['radiateur', 'Radiateur / tuyauterie'], ['faience', 'Faïence'], ['plinthe', 'Plinthes'], ['combles', 'Combles']];
var lg = function (ug) { try { return log(ug) || {}; } catch (e) { return {}; } };
function tout(ug) { var o = lg(ug).ouT; return o && typeof o === 'object' ? o : {}; }
function get(ug, prest) { var o = tout(ug)[nz(prest)]; return o && ((o.p || []).length || (o.s || []).length) ? o : null; }
function set(ug, prest, v) { var o = Object.assign({}, tout(ug)); if (v && ((v.p || []).length || (v.s || []).length)) o[nz(prest)] = { n: prest, p: v.p || [], s: v.s || [], at: Date.now() }; else delete o[nz(prest)]; try { setLog(ug, { ouT: o }); } catch (e) { console.warn('emplacement', e); } }
window.EvoludOu = { get: get, set: set, tout: tout, PCS: PCS, SUP: SUP };
window.EvoludOu30 = { get: function (ug) { var o = tout(ug), k = Object.keys(o).filter(function (x) { return /30x?30/.test(x); })[0]; return k ? (o[k].p || []) : []; } };

/* ---------- dans la VTE ---------- */
function css() {
  if (document.getElementById('ouCss')) return; var s = document.createElement('style'); s.id = 'ouCss';
  s.textContent = '.ouRow{margin:4px 0 10px;padding:6px 8px;border-radius:8px;font-size:12px}.ouRow.vide{background:#fff4e6;border-left:4px solid #e8892b}.ouRow.ok{background:#eef3fa;border-left:4px solid #2F5597}' +
    '.ouRow button.ouT{border:0;background:none;color:#1F3864;font-weight:700;padding:2px 0;cursor:pointer;font-size:12px;text-align:left}.ouCh{display:inline-block;margin:2px 3px 2px 0;padding:4px 8px;border-radius:14px;border:1px solid #c9d3e3;background:#fff;font-size:12px;cursor:pointer}.ouCh.on{background:#2F5597;color:#fff;border-color:#2F5597}';
  document.head.appendChild(s);
}
var OUVERT = {};
function resume(L) { if (!L) return ''; var a = (L.s || []).map(function (k) { return (SUP.filter(function (x) { return x[0] === k; })[0] || [0, k])[1]; }), b = (L.p || []).map(function (k) { return (PCS.filter(function (x) { return x[0] === k; })[0] || [0, k])[1]; }); return a.concat(b.length ? [b.join(', ')] : []).join(' · '); }
function ligne(ug, n) {
  var L = get(ug, n), o = !!OUVERT[ug + '|' + n];
  var h = '<button type="button" class="ouT" data-ouo="' + E(n) + '">' + (L ? '📍 ' + E(resume(L)) + ' ✏️' : '📍 Où ? <span style="font-weight:400">(pièce + mur / plafond / sol…) : à préciser pour l\'analyse amiante</span>') + '</button>';
  if (o) {
    var cur = L || { p: [], s: [] };
    h += '<div style="margin-top:4px"><b>Support :</b><br>' + SUP.map(function (x) { return '<span class="ouCh' + (cur.s.indexOf(x[0]) >= 0 ? ' on' : '') + '" data-ous="' + x[0] + '">' + x[1] + '</span>'; }).join('') + '</div>' +
      '<div style="margin-top:4px"><b>Pièce(s) :</b><br>' + PCS.map(function (x) { return '<span class="ouCh' + (cur.p.indexOf(x[0]) >= 0 ? ' on' : '') + '" data-oup="' + x[0] + '">' + x[1] + '</span>'; }).join('') + '</div>' +
      '<div style="margin-top:4px"><button type="button" class="btn sm" data-ouf="1">✔ OK</button></div>';
  }
  return h;
}
function poser(ug) {
  css();
  [].slice.call(document.querySelectorAll('.seg[data-n]')).forEach(function (sg) {
    var n = sg.getAttribute('data-n'), on = !!sg.querySelector('button.on[data-v="a_faire"],button.on[data-v="dp"]');
    var row = sg.nextElementSibling && sg.nextElementSibling.classList && sg.nextElementSibling.classList.contains('ouRow') ? sg.nextElementSibling : null;
    if (!on) { if (row) row.remove(); return; }
    if (!row) { row = document.createElement('div'); row.className = 'ouRow'; row.dataset.ouN = n; sg.insertAdjacentElement('afterend', row); }
    var L = get(ug, n), cls = 'ouRow ' + (L ? 'ok' : 'vide'), html = ligne(ug, n);
    if (row.className !== cls) row.className = cls;
    if (row.innerHTML !== html) row.innerHTML = html;
  });
}
function clic(ug, e) {
  var row = e.target.closest && e.target.closest('.ouRow'); if (!row) return; var n = row.dataset.ouN; e.preventDefault(); e.stopPropagation();
  var k = ug + '|' + n, L = get(ug, n) || { p: [], s: [] };
  if (e.target.closest('[data-ouo]')) { OUVERT[k] = !OUVERT[k]; }
  else if (e.target.dataset.ous) { var a = L.s.slice(), i = a.indexOf(e.target.dataset.ous); if (i >= 0) a.splice(i, 1); else a.push(e.target.dataset.ous); set(ug, n, { p: L.p, s: a }); }
  else if (e.target.dataset.oup) { var b = L.p.slice(), j = b.indexOf(e.target.dataset.oup); if (j >= 0) b.splice(j, 1); else b.push(e.target.dataset.oup); set(ug, n, { p: b, s: L.s }); }
  else if (e.target.closest('[data-ouf]')) { OUVERT[k] = false; }
  poser(ug);
  try { var am = document.getElementById('ixAm'); if (am && window.EvoludInnovCtrl) EvoludInnovCtrl(ug); } catch (x) { }
}
var lie = null;
function brancherVte() {
  var m = String(location.hash).match(/^#\/vte\/(\d{5,7})/); if (!m) return;
  var ug = m[1], app = document.getElementById('app'); if (!app) return;
  if (lie !== app) { lie = app; app.addEventListener('click', function (e) { var mm = String(location.hash).match(/^#\/vte\/(\d{5,7})/); if (!mm) return; if (e.target.closest && e.target.closest('.ouRow')) return clic(mm[1], e); if (e.target.closest && e.target.closest('.seg[data-n]')) setTimeout(function () { poser(mm[1]); }, 80); }, true); }
  poser(ug);
}
/* ---------- dictée : l'endroit dit à l'oral ---------- */
var MOTS_P = [[/\bentree\b/, 'ENT'], [/\b(sejour|salon|salle a manger)\b/, 'SEJ'], [/\bcuisine\b/, 'CUI'], [/\bchambre (1|un|une)\b/, 'CH1'], [/\bchambre (2|deux)\b/, 'CH2'], [/\bchambre (3|trois)\b/, 'CH3'], [/\b(sdb|salle de bains?|salle d eau)\b/, 'SDB'], [/\b(wc|toilettes?)\b/, 'WC'], [/\bdegagement\b/, 'DGT'], [/\bpalier\b/, 'PAL'], [/\bescalier\b/, 'ESC1'], [/\bcombles?\b/, 'COMB'], [/\bcave\b/, 'CAVE'], [/\bgarage\b/, 'GAR'], [/\b(exterieur|facade)\b/, 'EXT']];
var MOTS_S = [[/\bmurs?\b/, 'mur'], [/\bplafonds?\b/, 'plafond'], [/\b(sol|plancher)\b/, 'sol'], [/\b(radiateurs?|tuyau\w*|canalisation)\b/, 'radiateur'], [/\bfaience\b/, 'faience'], [/\bplinthes?\b/, 'plinthe']];
function lireOu(txt) { var n = ' ' + String(txt || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'-]/g, ' ') + ' ', p = [], s = [];
  MOTS_P.forEach(function (x) { if (x[0].test(n) && p.indexOf(x[1]) < 0) p.push(x[1]); }); MOTS_S.forEach(function (x) { if (x[0].test(n) && s.indexOf(x[1]) < 0) s.push(x[1]); });
  return p.length || s.length ? { p: p, s: s } : null; }
function brancherDictee() {
  if (typeof window.parseVT !== 'function' || !window.parseVT.__ev) return setTimeout(brancherDictee, 600);
  if (window.parseVT.__ou) return; var p0 = window.parseVT;
  var f = function (txt) { var r = p0(txt); try { var m = String(location.hash).match(/^#\/vte\/(\d{5,7})/); if (m) Object.keys(r.where || {}).forEach(function (pr) { var o = lireOu(r.where[pr]); if (o && !/^(MEXT|PE|PORTE BS|PORTE FENETRE)$/.test(pr)) { var L = get(m[1], pr) || { p: [], s: [] }; set(m[1], pr, { p: L.p.concat(o.p.filter(function (x) { return L.p.indexOf(x) < 0; })), s: L.s.concat(o.s.filter(function (x) { return L.s.indexOf(x) < 0; })) }); } }); setTimeout(function () { if (m) poser(m[1]); }, 900); } catch (e) { console.warn('dictée endroit', e); } return r; };
  f.__ev = 1; f.__ou = 1; window.parseVT = f;
}
var t0 = null;
(window.EVX_READY || Promise.resolve()).then(function () {
  /* v6.47 : plus de dictée (brancherDictee retiré) */
  (function attendre() { var a = document.getElementById('app'); if (!a) return setTimeout(attendre, 500);
    new MutationObserver(function (M) { if (M.every(function (m) { return m.target.closest && m.target.closest('.ouRow'); })) return; clearTimeout(t0); t0 = setTimeout(brancherVte, 200); }).observe(a, { childList: true, subtree: true }); })();
});
window.EvoludOuLire = lireOu;
})();

/* Évolud – v6.46 · 🧹 Plus aucune prestation ajoutée « par défaut » : retrait des trappes 30×30 automatiques (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « supprime les trappes 30×30 systématiques dans tous les logements (scénario 13) ; je préfère rajouter les
 * prestations moi-même, et c'est valable pour toutes les tâches ».
 *  - v6.js : plus de logement « concerné » d'office, plus de création automatique de la tâche à l'ouverture de la fiche ;
 *  - ici : bandeau (Accueil, Tâches, Trappes & amiante) pour supprimer en une fois les tâches « Trappes 30x30 » créées
 *    automatiquement et pas commencées (aucune trappe posée, pas de RDV, pas mises par Saïd dans la VTE). Confirmation demandée.
 *  - écran 30×30 : les logements activés d'office ne le sont plus (rien n'est effacé dans les murs déjà saisis).
 */
(function () {
'use strict';
if (window.__evSans30) return; window.__evSans30 = 1;
var R30 = /30\s*[x*×]?\s*30/i;
function dansVte(ug) { try { var v = vteOf(ug); return !!(v && v.prest && Object.keys(v.prest).some(function (k) { return R30.test(k) && /^(a_faire|dp|fait)$/i.test(String(v.prest[k] || '')); })); } catch (e) { return false; } }
function posees(ug) { try { var t = (log(ug) || {}).tm || {}; return Object.keys(t).some(function (k) { return t[k] && (t[k].st === 'posee' || t[k].am); }); } catch (e) { return false; } }
function aRetirer() {
  var out = []; try {
    Object.values(DB.taches || {}).forEach(function (t) {
      if (!t || t.deleted || !R30.test(t.prest || '') || t.source !== 'trappes30') return;
      if (['terminee', 'gamma', 'en_cours', 'rdv'].indexOf(t.statut) >= 0 || (t.rdv && t.rdv.date)) return;
      if (dansVte(String(t.ug)) || posees(String(t.ug))) return;
      out.push(t);
    });
  } catch (e) { }
  return out;
}
function bandeau() {
  if (!/^#\/(home|taches|tmur)?(\?|$)/.test(location.hash || '#/home') && location.hash) return;
  try { if (!(typeof can === 'function' && can('conducteur', 'chef'))) return; } catch (e) { return; }
  var app = document.getElementById('app'); if (!app || !app.firstElementChild) return;
  var L = aRetirer(), b = document.getElementById('s30B');
  if (!L.length) { if (b) b.remove(); return; }
  var nl = {}; L.forEach(function (t) { nl[t.ug] = 1; });
  var html = '<b>🧹 ' + L.length + ' tâche(s) « Trappes 30×30 » ajoutée(s) automatiquement</b> sur ' + Object.keys(nl).length + ' logement(s) (scénario 13, mur froid…). Pas commencées, pas dans tes VTE.' +
    '<div class="row" style="margin-top:6px"><button class="btn sm" id="s30X" style="background:#b0892b;border:0">Supprimer ces tâches</button></div><div class="small mut">Tu ajoutes toi-même la prestation dans la VTE quand il en faut une.</div>';
  if (!b) { app.insertAdjacentHTML('afterbegin', '<div class="card" id="s30B" style="border-left:5px solid #b0892b">' + html + '</div>'); b = document.getElementById('s30B'); }
  else if (b.innerHTML !== html) b.innerHTML = html;
  var x = document.getElementById('s30X'); if (x) x.onclick = function () {
    var T = aRetirer(); if (!T.length) return;
    if (!confirm('Supprimer ' + T.length + ' tâche(s) « Trappes 30×30 » ajoutée(s) automatiquement ?\nSeulement celles pas commencées (aucune trappe posée, pas de RDV) et absentes de tes VTE.')) return;
    T.forEach(function (t) { upsert('taches', Object.assign({}, t, { deleted: true, delBy: (window.ME && ME.id) || '', delAt: Date.now(), motif: 'Trappe 30×30 ajoutée automatiquement : retirée à la demande de Saïd (prestation ajoutée à la main si besoin)' })); });
    try { toast('🧹 ' + T.length + ' tâche(s) supprimée(s)'); } catch (e) { }
    if (typeof render === 'function') render();
  };
}
var t0 = null;
(window.EVX_READY || Promise.resolve()).then(function () {
  (function attendre() { var a = document.getElementById('app'); if (!a) return setTimeout(attendre, 500);
    new MutationObserver(function (M) { if (M.every(function (m) { return m.target.closest && m.target.closest('#s30B'); })) return; clearTimeout(t0); t0 = setTimeout(bandeau, 350); }).observe(a, { childList: true, subtree: true }); })();
});
window.EvoludSans30 = { aRetirer: aRetirer };
})();

/* Évolud – v6.46 · 🎙️ Bouton violet de dictée toujours visible sur la VTE (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « le bouton pour dicter la VTE doit être mis en évidence, toujours sur l'écran, il se balade, en violet ».
 * Bouton rond violet qui suit l'écran (au-dessus de la barre du bas) : un appui = j'écoute, un 2e appui = j'arrête.
 * Il pilote la dictée « 🎙️ Dicter la VT » : les champs se remplissent au fur et à mesure (prestations, quantités, menuiseries, endroits).
 * Une bulle montre ce qui est entendu. Le micro de la carte « VTE assistée » est masqué (doublon).
 */
(function () {
'use strict';
return;   /* v6.47 : bouton violet de dictée supprimé à la demande de Saïd */
var st = document.createElement('style'); st.id = 'micvCss';
st.textContent = '#micV{position:fixed;right:16px;bottom:calc(200px + env(safe-area-inset-bottom));z-index:65;width:66px;height:66px;border-radius:50%;border:0;background:linear-gradient(135deg,#8e44ad,#6c2bd9);color:#fff;font-size:30px;box-shadow:0 6px 18px rgba(108,43,217,.45);cursor:pointer}' +
  '#micV.on{background:linear-gradient(135deg,#e74c3c,#c0392b);animation:micP 1.2s ease-in-out infinite}@keyframes micP{0%,100%{box-shadow:0 0 0 0 rgba(231,76,60,.6)}50%{box-shadow:0 0 0 14px rgba(231,76,60,0)}}' +
  '#micVb{position:fixed;right:90px;bottom:calc(206px + env(safe-area-inset-bottom));z-index:65;max-width:60vw;background:#2b1a4a;color:#fff;font-size:12px;padding:8px 10px;border-radius:12px;box-shadow:0 4px 12px rgba(0,0,0,.25);display:none}' +
  '#ixMic{display:none!important}@media print{#micV,#micVb{display:none!important}}';
document.head.appendChild(st);
var surVte = function () { return /^#\/vte\/\d{5,7}/.test(location.hash); };
function maj() {
  var b = document.getElementById('micV'), bulle = document.getElementById('micVb'), dm = document.getElementById('dmic'), tx = document.getElementById('dtx');
  if (!surVte() || !dm) { if (b) b.remove(); if (bulle) bulle.remove(); return; }
  if (!b) { b = document.createElement('button'); b.id = 'micV'; b.type = 'button'; b.title = 'Dicter la VTE'; document.body.appendChild(b);
    b.onclick = function () { var d = document.getElementById('dmic'); if (d) d.click(); setTimeout(maj, 100); }; }
  if (!bulle) { bulle = document.createElement('div'); bulle.id = 'micVb'; document.body.appendChild(bulle); }
  var on = /Arrêter/.test(dm.textContent || '');
  b.classList.toggle('on', on); var ic = on ? '⏹️' : '🎙️'; if (b.textContent !== ic) b.textContent = ic;
  var t = tx ? String(tx.value || '').trim() : '';
  if (on) { bulle.style.display = 'block'; var s = '🔴 J\'écoute…' + (t ? '<br><i>' + t.slice(-120).replace(/[<>&]/g, '') + '</i>' : '<br><span style="opacity:.8">ex. « trappe BP, mur froid séjour 14 m², té thermostatique chambre 1 »</span>'); if (bulle.innerHTML !== s) bulle.innerHTML = s; }
  else bulle.style.display = 'none';
}
setInterval(maj, 500);
window.addEventListener('hashchange', function () { setTimeout(maj, 300); });
})();

/* Évolud – v6.46 · 🖱️ Gardien de position : la page ne saute plus jamais en haut toute seule (v2) · fait par Saïd OUFQIR
 * Retour de Saïd (03/12, v6.45 en ligne) : « quand on regarde les lignes, la page remonte toute seule à chaque fois ».
 * La v6.45 ne remettait la position qu'après un redessin complet, et abandonnait si l'on faisait défiler à la molette au même moment
 * (justement le cas : on lit en tournant la molette). Certains écrans se redessinent aussi tout seuls sans passer par là.
 * Gardien général : on retient la position choisie par l'utilisateur (molette, doigt, clavier, barre de défilement) ;
 * si la page remonte d'un coup sans qu'il l'ait demandé (même écran), on la remet à sa place, y compris pendant que le contenu
 * se recharge. Changer d'écran ramène toujours en haut, comme avant.
 */
(function () {
'use strict';
if (window.__evGardien) return; window.__evGardien = 1;
return;   /* v6.56 : remplacé par le module « stable & rapide » (fin de fichier) */
var pos = { h: location.hash, y: window.scrollY }, main = 0, nav = 0, cible = null, essais = 0, prevY = window.scrollY, quoi = '';
var bloque = function () { return /^#\/vte\//.test(location.hash) && window.EvoludStay; };   // la VTE a déjà son propre gardien (champ en cours)
['wheel', 'touchstart', 'touchmove', 'keydown', 'mousedown', 'pointerdown'].forEach(function (ev) { window.addEventListener(ev, function (e) { main = Date.now(); cible = null; quoi = ev === 'keydown' ? 'k:' + (e.key || '') : ev; }, { passive: true, capture: true }); });
window.addEventListener('hashchange', function () { nav = Date.now(); pos = { h: location.hash, y: 0 }; cible = null; });
var pose = -1;
function remettre() {
  if (cible == null || location.hash !== pos.h) { cible = null; return; }
  var y = window.scrollY;
  if (essais > 0 && y > 60 && Math.abs(y - pose) > 120) { cible = null; return; }   // l'utilisateur a vraiment bougé la page ailleurs : on le laisse
  var max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  window.scrollTo(0, Math.min(cible, max)); pose = window.scrollY; prevY = pose;
  if (++essais < 40 && Math.abs(window.scrollY - cible) > 4) setTimeout(remettre, 80); else { pos.y = window.scrollY; cible = null; }
}
window.addEventListener('scroll', function () {
  var y = window.scrollY, h = location.hash, saut = prevY - y; prevY = y;
  if (h !== pos.h) { pos = { h: h, y: y }; return; }
  if (Date.now() - nav < 600) { pos.y = y; return; }
  /* une molette ou un doigt ne font pas remonter de 600 px d'un coup jusqu'en haut : ce saut-là vient de l'appli, même si l'on était en train de tourner la molette */
  var brutal = saut > 600 && y < 60 && !/^k:(Home|PageUp)$/.test(quoi) && quoi !== 'mousedown';
  var parMoi = Date.now() - main < 700 && !brutal;
  if (parMoi) { if (cible == null) pos.y = y; return; }
  if (cible != null) return;
  if (y < pos.y - 150 && pos.y > 120 && !bloque()) { cible = pos.y; essais = 0; requestAnimationFrame(remettre); return; }   // saut vers le haut non demandé → on remet
  if (y > pos.y) pos.y = y;   // descente faite par l'appli (ex. aller à une ligne) : on la garde
}, { passive: true });
window.EvoludGardien = { pos: function () { return pos; } };
})();

/* Évolud – v6.46 · 🖱️ La page ET les tableaux restent là où l'on regarde (v2) · fait par Saïd OUFQIR
 * Saïd : « quand on regarde les lignes, la page remonte toute seule ; on doit rester sur la ligne qu'on regarde ».
 * La v6.45 gardait la position de la page entière, mais pas celle des tableaux qui défilent à l'intérieur (listes .pw de 70 % de
 * l'écran, où la molette fait défiler le tableau et non la page), ni les écrans redessinés sans passer par render().
 * Ici : on retient en continu la position de la page et de chaque tableau défilant. Dès que l'écran est redessiné (quelle qu'en soit
 * la cause) et qu'une position a sauté vers le haut sans geste de l'utilisateur, on la remet aussitôt.
 */
(function () {
'use strict';
if (window.__evGarde2) return; window.__evGarde2 = 1;
return;   /* v6.56 : remplacé par le module « stable & rapide » (fin de fichier) */
var geste = 0, H = location.hash, W = 0, C = {}, enCours = false;
['wheel', 'touchstart', 'touchmove', 'keydown', 'mousedown'].forEach(function (ev) { window.addEventListener(ev, function () { geste = Date.now(); }, { passive: true, capture: true }); });
function defile(el) { if (!el || el === document.body || el === document.documentElement) return false; var s = getComputedStyle(el); return /(auto|scroll)/.test(s.overflowY + s.overflow) && el.scrollHeight > el.clientHeight + 4; }
function cle(el) { if (el.id) return '#' + el.id; var app = document.getElementById('app'); if (!app) return ''; var c = String(el.className || '').trim(); var L = [].slice.call(app.querySelectorAll(c ? '.' + c.split(/\s+/).map(CSS.escape).join('.') : el.tagName)); return el.tagName + '.' + c + ':' + L.indexOf(el); }
function trouver(k) { if (k.charAt(0) === '#') return document.getElementById(k.slice(1)); var m = k.match(/^([A-Z0-9]+)\.(.*):(-?\d+)$/); if (!m) return null; var app = document.getElementById('app'); if (!app) return null; var L = [].slice.call(app.querySelectorAll(m[2] ? '.' + m[2].split(/\s+/).map(CSS.escape).join('.') : m[1])); return L[+m[3]] || null; }
/* positions retenues : page + tableaux qui défilent */
window.addEventListener('scroll', function (e) {
  if (enCours) return;
  if (location.hash !== H) { H = location.hash; W = 0; C = {}; return; }
  var t = e.target;
  if (t === document || t === window) { if (Date.now() - geste < 1500 || window.scrollY > W) W = window.scrollY; return; }
  if (t && t.closest && t.closest('#app') && defile(t)) { var k = cle(t); if (k && (Date.now() - geste < 1500 || t.scrollTop > (C[k] || 0))) C[k] = t.scrollTop; }
}, { passive: true, capture: true });
function remettre() {
  if (location.hash !== H || Date.now() - geste < 250) return;
  enCours = true;
  try {
    if (W > 60 && window.scrollY < W - 80) { var max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight); window.scrollTo(0, Math.min(W, max)); }
    Object.keys(C).forEach(function (k) { var el = trouver(k); if (el && C[k] > 30 && el.scrollTop < C[k] - 40) el.scrollTop = C[k]; });
  } catch (e) { }
  setTimeout(function () { enCours = false; }, 60);
}
var t0 = null;
(function attendre() { var a = document.getElementById('app'); if (!a) return setTimeout(attendre, 400);
  new MutationObserver(function () { if (location.hash !== H) return; clearTimeout(t0); remettre(); t0 = setTimeout(remettre, 120); setTimeout(remettre, 450); setTimeout(remettre, 1200); })
    .observe(a, { childList: true, subtree: true }); })();
window.addEventListener('hashchange', function () { H = location.hash; W = 0; C = {}; });
window.EvoludGarde = { etat: function () { return { H: H, W: W, C: C }; } };
})();

/* Évolud – v6.46 · 🎙️ Dictée → une tâche par phrase, placée sur le plan, affectée (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « quand je dis "trappe BP création salle de bain", il doit mettre un point sur le plan, remplir le champ, créer la tâche
 * et l'affecter à la personne que je veux ; "trappe BS cuisine en remplacement" : un autre point et une autre tâche ; autant que je veux ;
 * et je dois les retrouver dans les tâches en dessous ».
 *  - chaque phrase dictée = une tâche (même prestation plusieurs fois = plusieurs tâches), avec la précision « Création – Salle de bain »,
 *    la quantité, l'endroit (pièce + support) et l'intervenant dit (« pour Christopher », « affecté à … ») sinon l'affectation habituelle ;
 *  - le plan : le plan est une image, l'appli ne sait pas d'elle-même où est la salle de bain ; elle demande donc UN toucher par tâche
 *    (bandeau « 📍 Touchez le plan : … »). Une fois une pièce touchée sur ce plan, les tâches suivantes dans la même pièce s'y placent toutes seules ;
 *  - carte « 🎙️ Tâches dictées » sous la dictée : n°, tâche, précision, intervenant, placée ou « 📍 placer ».
 */
(function () {
'use strict';
return;   /* v6.47 : dictée → tâches supprimée à la demande de Saïd */
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var nz = function (s) { return ' ' + String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'-]/g, ' ').replace(/\s+/g, ' ') + ' '; };
var NOMP = { ENT: 'Entrée', SEJ: 'Séjour', CUI: 'Cuisine', CH1: 'Chambre 1', CH2: 'Chambre 2', CH3: 'Chambre 3', SDB: 'Salle de bain', WC: 'WC', DGT: 'Dégagement', PAL: 'Palier', ESC1: 'Escalier', COMB: 'Combles', CAVE: 'Cave', GAR: 'Garage', EXT: 'Extérieur' };
var SUPN = { mur: 'mur', plafond: 'plafond', sol: 'sol', radiateur: 'radiateur', faience: 'faïence', plinthe: 'plinthes' };
var MEN = /^(MEXT|PE|PORTE BS|PORTE FENETRE)$/;
var ugVte = function () { var m = String(location.hash).match(/^#\/vte\/(\d{5,7})/); return m ? m[1] : ''; };
function segments(txt) { return String(txt || '').split(/\s*[.;\n]\s*|\s*,\s*(?!\d)|\s+et\s+|\s+puis\s+|\s+ensuite\s+|\s+aussi\s+/i).map(function (c) { return c.trim(); }).filter(Boolean); }
function prestsVte() { return [].slice.call(document.querySelectorAll('.seg[data-n]')).map(function (s) { return s.getAttribute('data-n'); }); }
function mode(n) { return /\b(creation|creer|nouvelle?|a creer)\b/.test(n) ? 'Création' : /\b(remplac\w*|changer|changement)\b/.test(n) ? 'Remplacement' : /\b(repar\w*|reprise|reprendre)\b/.test(n) ? 'Réparation' : /\bdepose\b/.test(n) ? 'Dépose' : ''; }
function intervenant(n) {
  try { var U = users().filter(function (u) { return u && u.nom && u.role !== 'direction'; }), best = null;
    U.forEach(function (u) { var mots = nz(u.nom).trim().split(' ').filter(function (w) { return w.length >= 3; }); if (mots.some(function (w) { return n.indexOf(' ' + w + ' ') >= 0; })) { if (!best || mots.length > best[1]) best = [u.id, mots.length]; } });
    return best ? best[0] : ''; } catch (e) { return ''; }
}
/* v6.46 : ce que la prestation sous-entend (Saïd : « rampant escalier étage = plafond de l'escalier à l'étage ; tête thermostatique = tous
   les radiateurs du logement ; dégagement RDC = plafonds du WC et du petit dégagement du RDC ; trappe BP plafond cuisine = tout pris en compte »).
   On complète ce qui a été dit, sans jamais retirer ce qui a été dit. */
var TOUTES = ['ENT', 'SEJ', 'CUI', 'CH1', 'CH2', 'CH3', 'SDB', 'WC', 'DGT'];
function completer(pr, n, o) {
  var p = o.p.slice(), s = o.s.slice(), pn = nz(pr), add = function (L, x) { (Array.isArray(x) ? x : [x]).forEach(function (v) { if (L.indexOf(v) < 0) L.push(v); }); };
  var etage = /\b(etage|haut|1er|premier)\b/.test(n), rdc = /\b(rdc|rez de chaussee|bas)\b/.test(n);
  if (/thermostat|radiateur|chauffage|purgeur/.test(pn + n)) { add(s, 'radiateur'); if (!p.length) add(p, TOUTES); }
  else if (/rampant/.test(pn) && /escalier/.test(pn + n)) { add(s, 'plafond'); if (!p.length) add(p, etage ? ['ESC1', 'PAL'] : ['ESC1']); }
  else if (/rampant/.test(pn)) { add(s, 'plafond'); if (!p.length) add(p, ['COMB']); }
  else if (/degagement/.test(pn)) { add(s, 'plafond'); var hors = p.filter(function (k) { return k !== 'DGT'; }); if (!hors.length) { p = []; add(p, etage && !rdc ? ['DGT2', 'PAL'] : ['DGT', 'WC']); } }
  else if (/plafond.{0,6}(sdb|salle)/.test(pn)) { add(s, 'plafond'); add(p, 'SDB'); }
  else if (/plafond droit/.test(pn)) { add(s, 'plafond'); if (!p.length) add(p, /\bbs\b/.test(pn) ? ['CUI', 'SDB', 'WC'] : ['SEJ', 'CH1', 'CH2', 'CH3']); }
  else if (/\bvm[cr]\b/.test(pn)) { add(s, 'plafond'); if (!p.length) add(p, ['CUI', 'SDB', 'WC']); }
  else if (/detalonn/.test(pn)) { add(s, 'menuiserie'); }
  else if (/30\s*[x*×]?\s*30/.test(pn)) { add(s, 'mur'); }
  else if (/mur.{0,3}froid/.test(pn)) { add(s, 'mur'); }
  else if (/trappe|souffl/.test(pn)) { add(s, 'plafond'); }
  else if (/bouch/.test(pn)) { add(s, 'mur'); }
  else if (/plancher|sol/.test(pn)) { add(s, 'sol'); }
  if (etage && p.indexOf('ESC1') >= 0 && p.indexOf('PAL') < 0 && /escalier/.test(n)) p.push('PAL');
  return { p: p, s: s };
}
function occurrences(txt) {
  var P = prestsVte(), out = [];
  segments(txt).forEach(function (seg) {
    var n = nz(seg), pr = null;
    try { pr = window.EvoludVtePlus && P.length ? EvoludVtePlus.reconnaitre(seg, P) : null; } catch (e) { pr = null; }
    if (!pr || MEN.test(pr)) return;
    if (/ (pas de|pas d|sans|annul|deja fait|existant|en bon etat) /.test(n) && !/ sans (volet|entree)/.test(n)) return;
    var o = completer(pr, n, (window.EvoludOuLire ? EvoludOuLire(seg) : null) || { p: [], s: [] });
    var q = null; try { var u = (window.EVO_V623 && EVO_V623.NP || []).filter(function (x) { return x.n === pr; })[0]; q = window.EvoludDicte ? EvoludDicte.quantite(seg, u ? u.u : 'u') : null; } catch (e) { }
    out.push({ pr: pr, seg: seg, mode: mode(n), p: o.p, s: o.s, q: q, w: intervenant(n), dp: / (double plafond|\bdp\b) /.test(n) });
  });
  return out;
}
/* mémoire des pièces touchées sur chaque plan de ce logement */
var KP = 'evolud_plan_pieces_v1';
function memo() { try { return JSON.parse(localStorage.getItem(KP) || '{}') || {}; } catch (e) { return {}; } }
function retenirPiece(ug, pos, pieces) { if (!pos || !pos.p || !pieces || !pieces.length) return; var M = memo(); M[ug] = M[ug] || {}; M[ug][pos.p] = M[ug][pos.p] || {}; pieces.forEach(function (k) { M[ug][pos.p][k] = { x: pos.x, y: pos.y }; }); try { localStorage.setItem(KP, JSON.stringify(M)); } catch (e) { } }
function posConnue(ug, pieces) { if (!pieces || !pieces.length || pieces.length > 2) return null; var M = memo()[ug] || {}; for (var pl in M) for (var i = 0; i < (pieces || []).length; i++) if (M[pl][pieces[i]]) return { p: pl, x: M[pl][pieces[i]].x, y: M[pl][pieces[i]].y }; return null; }
function decale(ug, pos) { var n = 0; try { n = tachesOf(ug).filter(function (t) { return t.pos && t.pos.p === pos.p && Math.abs(t.pos.x - pos.x) < 4 && Math.abs(t.pos.y - pos.y) < 4; }).length; } catch (e) { } return { p: pos.p, x: Math.min(98, +(pos.x + n * 2.5).toFixed(2)), y: Math.min(98, +(pos.y + n * 2.5).toFixed(2)) }; }
/* file des tâches à placer */
var FILE = [];
function suivante() { while (FILE.length && !(DB.taches[FILE[0]] && !(DB.taches[FILE[0]].pos && DB.taches[FILE[0]].pos.p))) FILE.shift(); try { PV.place = FILE[0] || null; PV.pend = null; } catch (e) { } }
function creer(ug, oc, groupe) {
  var ent = (typeof PREST_ENT !== 'undefined' && PREST_ENT[oc.pr]) || 'BBNE', w = oc.w || (window.autoAssignee ? autoAssignee(oc.pr) : '') || '';
  var prec = [oc.mode, oc.s.map(function (k) { return SUPN[k] || k; }).join(', '), oc.p.map(function (k) { return NOMP[k] || k; }).join(', ')].filter(Boolean).join(' – ');
  var T = tachesOf(ug), libre = groupe === 1 ? T.filter(function (t) { return t.prest === oc.pr && !t.deleted && ['terminee', 'gamma'].indexOf(t.statut) < 0 && !(t.pos && t.pos.p) && !t.precision; })[0] : null;
  var t = libre || { id: uid('T'), ug: ug, prest: oc.pr, ent: ent, statut: 'a_planifier', motif: '', assignee: '', rdv: {}, comment: '', createdAt: Date.now(), source: 'dictee' };
  t.precision = prec || oc.seg; t.desc = (t.desc ? t.desc + '\n' : '') + '🎙️ ' + oc.seg; if (oc.q != null && +String(oc.q).replace(',', '.') > 0) t.nb = +String(oc.q).replace(',', '.') || t.nb;
  t.piece = oc.p; t.n = t.n || nextN(ug);
  if (oc.dp) { t.statut = 'bloquee'; t.motif = 'Double plafond – attente diag'; }
  else if (w) { t.assignee = w; if (t.statut === 'a_planifier') t.statut = 'affectee'; t.autoAff = oc.w ? '' : (typeof userName === 'function' ? userName(w) : ''); }
  var pc = posConnue(ug, oc.p); if (pc && !(t.pos && t.pos.p)) t.pos = decale(ug, pc);
  upsert('taches', t);
  if (!(t.pos && t.pos.p)) FILE.push(t.id);
  try { if (window.EvoludOu && (oc.p.length || oc.s.length)) { var L = EvoludOu.get(ug, oc.pr) || { p: [], s: [] }; EvoludOu.set(ug, oc.pr, { p: L.p.concat(oc.p.filter(function (x) { return L.p.indexOf(x) < 0; })), s: L.s.concat(oc.s.filter(function (x) { return L.s.indexOf(x) < 0; })) }); } } catch (e) { }
  return t;
}
function brancher() {
  if (typeof window.parseVT !== 'function' || !window.parseVT.__ou) return setTimeout(brancher, 600);
  if (window.parseVT.__dicT) return; var p0 = window.parseVT;
  var f = function (txt) {
    var r = p0(txt), ug = ugVte();
    try { if (ug && typeof can === 'function' && can('conducteur', 'chef')) {
      var O = occurrences(txt), cpt = {}; O.forEach(function (o) { cpt[o.pr] = (cpt[o.pr] || 0) + 1; });
      var faites = O.map(function (o) { if (!r.prest[o.pr]) r.prest[o.pr] = o.dp ? 'dp' : 'a_faire'; return creer(ug, o, cpt[o.pr]); });
      if (faites.length) { suivante(); setTimeout(function () { try { refreshPlan(); var b = document.getElementById('planbox'); if (b && PV.place) b.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { } carte(); }, 700);
        try { toast('🎙️ ' + faites.length + ' tâche(s) créée(s)' + (FILE.length ? ' · touchez le plan pour ' + FILE.length + ' d\'entre elles' : ' et placées sur le plan')); } catch (e) { } }
    } } catch (e) { console.warn('dictée → tâches', e); }
    return r;
  };
  f.__ev = 1; f.__ou = 1; f.__dicT = 1; window.parseVT = f;
  window.startPlaceQueue = function () { };   /* l'ancienne file (un toucher par prestation) est remplacée par celle-ci (une par tâche) */
}
/* bandeau sur le plan + passage à la tâche suivante après chaque toucher */
function brancherPlan() {
  if (typeof window.planInner !== 'function') return setTimeout(brancherPlan, 600);
  if (window.planInner.__dicT) return; var pi = window.planInner;
  var g = function () { var h = pi.apply(this, arguments); try { var t = PV.place && DB.taches[PV.place]; if (t && FILE.indexOf(t.id) >= 0) { var i = FILE.indexOf(t.id) + 1, lab = (window.prestLabel ? prestLabel(t.prest) : t.prest);
      h = h.replace(/<div class="banner" style="margin-top:8px">📍 Touchez le plan[\s\S]*?<\/div>/, '<div class="banner" style="margin-top:8px;border-left:5px solid #8e44ad"><b>📍 ' + i + '/' + FILE.length + ' – Touchez le plan à l\'endroit de : n° ' + (t.n || '') + ' « ' + E(lab) + ' »</b>' + (t.precision ? '<div class="small">' + E(t.precision) + (t.assignee && typeof userName === 'function' ? ' → ' + E(userName(t.assignee)) : '') + '</div>' : '') + '<div class="row" style="margin-top:4px"><button class="btn sm sec" data-dqs="1">Passer</button><button class="btn sm sec" data-dqx="1">Arrêter le placement</button></div></div>'); } } catch (e) { } return h; };
  g.__dicT = 1; window.planInner = g;
}
document.addEventListener('click', function (e) {
  if (e.target.closest && e.target.closest('[data-dqs]')) { e.preventDefault(); e.stopPropagation(); FILE.shift(); suivante(); refreshPlan(); return; }
  if (e.target.closest && e.target.closest('[data-dqx]')) { e.preventDefault(); e.stopPropagation(); FILE = []; try { PV.place = null; } catch (x) { } refreshPlan(); return; }
  if (!(e.target.closest && e.target.closest('#plimg')) || !FILE.length) return;
  var id = FILE[0]; setTimeout(function () { var t = DB.taches[id]; if (t && t.pos && t.pos.p) { retenirPiece(t.ug, t.pos, t.piece); FILE.shift();
    /* les autres tâches de la même pièce se placent toutes seules */
    FILE.slice().forEach(function (k) { var u = DB.taches[k]; var pc = u && posConnue(u.ug, u.piece); if (pc) { u.pos = decale(u.ug, pc); upsert('taches', u); FILE.splice(FILE.indexOf(k), 1); } });
    suivante(); refreshPlan(); carte(); if (!FILE.length) try { toast('✔ Toutes les tâches dictées sont placées sur le plan'); } catch (x) { } } }, 60);
}, false);
/* carte « Tâches dictées » */
function carte() {
  var ug = ugVte(); if (!ug) return; var res = document.getElementById('dres2') || document.getElementById('dres'); if (!res) return;
  var T = []; try { T = tachesOf(ug).filter(function (t) { return t && !t.deleted && t.source === 'dictee'; }).sort(function (a, b) { return (a.n || 0) - (b.n || 0); }); } catch (e) { }
  var c = document.getElementById('dicT');
  if (!T.length) { if (c) c.remove(); return; }
  var html = '<b>🎙️ Tâches dictées (' + T.length + ')</b>' + T.map(function (t) { var pl = t.pos && t.pos.p;
    return '<div style="display:flex;gap:8px;align-items:center;padding:5px 0;border-top:1px solid #eee"><span class="pin st" style="position:static;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;color:#fff;font-size:11px;background:' + (pl ? '#7030A0' : '#9aa3b2') + '">' + (t.n || '•') + '</span><div style="flex:1"><a href="#/tache/' + E(t.id) + '"><b>' + E(window.prestLabel ? prestLabel(t.prest) : t.prest) + '</b></a>' + (t.nb ? ' × ' + t.nb : '') +
      '<div class="small mut">' + E(t.precision || '') + (t.assignee && typeof userName === 'function' ? ' → ' + E(userName(t.assignee)) : ' → non affectée') + '</div></div>' + (pl ? '<span class="small" style="color:#2e7d32">📍 placée</span>' : '<button type="button" class="btn sm" data-dqp="' + E(t.id) + '" style="background:#8e44ad;border:0">📍 Placer</button>') + '</div>'; }).join('');
  if (!c) { res.insertAdjacentHTML('afterend', '<div id="dicT" class="small" style="margin-top:8px;padding:8px;border-radius:10px;background:#f6f0fb">' + html + '</div>'); c = document.getElementById('dicT'); }
  else if (c.innerHTML !== html) c.innerHTML = html;
  [].slice.call(c.querySelectorAll('[data-dqp]')).forEach(function (b) { b.onclick = function () { var id = b.dataset.dqp; FILE = [id].concat(FILE.filter(function (x) { return x !== id; })); suivante(); refreshPlan(); var pb = document.getElementById('planbox'); if (pb) pb.scrollIntoView({ behavior: 'smooth', block: 'start' }); }; });
}
var t0 = null;
(window.EVX_READY || Promise.resolve()).then(function () {
  brancher(); brancherPlan();
  (function attendre() { var a = document.getElementById('app'); if (!a) return setTimeout(attendre, 500);
    new MutationObserver(function (M) { if (M.every(function (m) { return m.target.closest && m.target.closest('#dicT'); })) return; clearTimeout(t0); t0 = setTimeout(carte, 400); }).observe(a, { childList: true, subtree: true }); })();
});
window.addEventListener('hashchange', function () { if (!ugVte()) FILE = []; });
window.EvoludDicteTaches = { occurrences: occurrences, file: function () { return FILE.slice(); } };
})();

/* Évolud – v6.46 · 💶 Réel des VTE ↔ bons de commande : historique financier (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « un visuel sur le financier des postes réels que je remplis dans les VTE depuis le début ;
 * un historique des réels remplis comparé aux bons de commande ».
 * Écran #/reelbdc (🧰 Options → Pilotage) :
 *  - pour chaque logement dont la VTE est faite : quantité réelle relevée (surfaces 📏, quantités sous les prestations, menuiseries de la
 *    prise de cotes) et quantité du bon de commande Gamma, poste par poste, valorisées au prix unitaire du bon de commande ;
 *  - courbes cumulées « commandé » / « réel » mois par mois (date de VTE), écart du mois en barres ;
 *  - tableaux par mois, par poste, par logement (plus gros écarts d'abord) ; export Excel (CSV).
 *  Écart € = (réel − commandé) × prix : positif = on fait plus que ce qui est commandé (à faire avenanter), négatif = commandé > réel.
 */
(function () {
'use strict';
if (window.__evReelBdc) return; window.__evReelBdc = 1;
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var r2 = function (v) { return Math.round(v * 100) / 100; };
var f = function (v) { return v == null ? '–' : String(r2(v)).replace('.', ','); };
var eur = function (n) { return Math.round(n || 0).toLocaleString('fr-FR') + ' €'; };
var kE = function (n) { n = Math.round(n || 0); return Math.abs(n) >= 1000 ? (Math.round(n / 100) / 10).toLocaleString('fr-FR') + ' k€' : n.toLocaleString('fr-FR') + ' €'; };
var num = function (x) { var v = parseFloat(String(x == null ? '' : x).replace(/\s/g, '').replace(',', '.')); return isNaN(v) ? null : v; };
var lg = function (ug) { try { return log(ug) || {}; } catch (e) { return {}; } };
var POSTES = [['sBP', 'Soufflage BP', 'm²'], ['sBS', 'Soufflage BS', 'm²'], ['rEsc', 'Rampant escalier', 'm²'], ['rCom', 'Rampant combles', 'm²'], ['plan', 'Réfection plancher', 'm²'], ['men', 'Fenêtres', 'm²'], ['Porte BS', 'Porte BS', 'm²'], ['mur', 'Murs froids', 'm²'], ['rad', 'Radiateurs', 'u'], ['sof', 'Soffite / gaine technique', 'ml']];   // v6.60 : soffite (VTE) = « gaine technique d'angle non démontable » (BdC, lot VMC, ml)
var NOM = {}; POSTES.forEach(function (p) { NOM[p[0]] = p; });
/* lignes du bon de commande */
function lignesBdc(ug) {
  var G = (window.GAMMA || {})[ug], B = G && G.bdc, out = [];
  if (B && (B.sec || []).some(function (s) { return (s[3] || []).length; })) { (B.sec || []).forEach(function (s) { (s[3] || []).forEach(function (r) { out.push({ a: r[0], u: String(r[2] || ''), q: +r[3] || 0, e: +r[4] || 0, c: (s[0] || '') + ' ' + (s[2] || '') }); }); }); return out; }
  var rows = (B && B.l) || ((lg(ug).bdc || {}).rows || []).map(function (r) { return [r[0], num(r[1]), r[2], num(r[3]), num(r[4])]; });
  var ctx = ((B && B.sec) || []).map(function (s) { return s[0] + ' ' + (s[2] || ''); }).join(' ');
  rows.forEach(function (r) { out.push({ a: r[0], u: String(r[2] || ''), q: +r[3] || 0, e: +r[4] || 0, c: ctx }); });
  return out;
}
function classe(l) {
  var m2 = /^m\s*2|m²/i.test(l.u.trim()), u = /^(u|ens|pce|pièce|unit)/i.test(l.u.trim());
  if (m2) { try { var k = window.EVO_M6 && EVO_M6.classify(l.a, l.c); if (k) return k; } catch (e) { } if (/mur|doublage|iti\b|isolation.{0,20}(int|paroi|mur)/i.test(l.a) && !/d[ée]pose/i.test(l.a)) return 'mur'; return null; }
  if (u && /radiateur/i.test(l.a) && !/d[ée]pose|purge/i.test(l.a)) return 'rad';
  if (/^m\s*l\b|^ml$|^m\.?l\.?$|mètre lin|metre lin/i.test(l.u.trim()) && /gaine technique|sof+ite|coffrage.{0,30}(gaine|vmc|r[ée]seau|conduit)/i.test(l.a) && !/d[ée]pose/i.test(l.a)) return 'sof';   // v6.60
  return null;
}
function commande(ug) { var L = lignesBdc(ug); if (!L.length) return null; var o = {}; L.forEach(function (l) { var k = classe(l); if (!k) return; var x = o[k] = o[k] || { q: 0, e: 0 }; x.q = r2(x.q + l.q); x.e += l.e; }); return o; }
/* réel relevé */
function menAuto(ug, bs) { var v = null; try { v = vteOf(ug); } catch (e) { } var s = 0, n = 0; ((v && v.menuiseries) || []).forEach(function (m) { var l = num(m.l), h = num(m.h); if (!l || !h) return; var t = [m.type, m.piece, m.rq].join(' '); if (/porte/i.test(t) !== !!bs) return; var k = l > 400 || h > 400 ? 1e6 : 1e4; s += l * h / k; n++; }); return n ? r2(s) : null; }
function reel(ug) {
  var R = ((lg(ug).m6 || {}).v) || {}, V = lg(ug).vq || {}, o = {};
  ['sBP', 'sBS', 'rEsc', 'rCom', 'plan', 'men', 'Porte BS'].forEach(function (k) { if (R[k] != null) o[k] = +R[k]; });
  if (o.men == null) { var a = menAuto(ug, false); if (a != null) o.men = a; } if (o['Porte BS'] == null) { var b = menAuto(ug, true); if (b != null) o['Porte BS'] = b; }
  var mur = 0, nm = 0; Object.keys(V).forEach(function (p) { if (/^murs? froids?/i.test(p) && V[p] && V[p].q != null) { mur += +V[p].q; nm++; } }); if (nm) o.mur = r2(mur);
  Object.keys(V).forEach(function (p) { if (/radiateur/i.test(p) && V[p] && V[p].q != null) o.rad = (o.rad || 0) + +V[p].q; });
  Object.keys(V).forEach(function (p) { if (/sof+ite|gaine technique/i.test(p) && V[p] && V[p].q != null) o.sof = r2((o.sof || 0) + +V[p].q); });   // v6.60
  if (o.rEsc == null && V['Rampant escalier'] && V['Rampant escalier'].q != null && /m/.test(V['Rampant escalier'].u || 'm²')) { }
  return o;
}
function vteDate(ug) { try { var v = vteOf(ug); if (v && !v.deleted && v.date) return String(v.date).slice(0, 10); } catch (e) { } return ''; }
function dateRef(ug) { var d = vteDate(ug); if (d) return { d: d, src: 'VTE' }; try { var g = (window.GAMMA || {})[ug] || {}, x = String(g.deb || g.fin || (g.vts || [])[0] || '').slice(0, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(x)) return { d: x, src: 'travaux' }; } catch (e) { } return { d: '', src: '' }; }
/* v6.46 : logements sans relevé → même logique que les logements faits de la même typologie (type de plan, sinon même rue) */
function typos(ug) { var o = []; try { var P = (typeof PLANS !== 'undefined' && PLANS[ug]) || null, m = P && P.mod ? String(P.mod).trim() : ''; if (m) o.push({ k: 'mod|' + m.split(' - ')[0], n: 'type ' + m }); } catch (e) { }
  var l = lg(ug), a = String(l.a || '').toLowerCase().replace(/^\s*\d+\s*(bis|ter)?\s*/, '').trim(); if (a) o.push({ k: 'rue|' + a + '|' + String(l.v || '').toLowerCase(), n: 'même rue' }); return o; }
var IDX = null, IDXt = 0;
function index() { if (IDX && Date.now() - IDXt < 5000) return IDX; IDX = {}; IDXt = Date.now();
  (SEED.logements || []).forEach(function (s) { var ug = String(s.ug), R = reel(ug), T = typos(ug); Object.keys(R).forEach(function (k) { if (!(R[k] > 0)) return; T.forEach(function (t) { (IDX[t.k + '§' + k] = IDX[t.k + '§' + k] || []).push({ ug: ug, v: R[k] }); }); }); });
  return IDX; }
function estime(ug, k) {
  try { if (window.EVO_M6AUTO && ['sBP', 'sBS', 'rEsc', 'rCom', 'plan', 'men', 'Porte BS'].indexOf(k) >= 0) { var a = EVO_M6AUTO.autoOf(ug, k); if (a && a.q > 0) return { q: a.q, n: a.n, t: a.t }; } } catch (e) { }
  var T = typos(ug); for (var i = 0; i < T.length; i++) { var L = (index()[T[i].k + '§' + k] || []).filter(function (x) { return x.ug !== ug; }); if (L.length) { var v = L.map(function (x) { return x.v; }).sort(function (x, y) { return x - y; }), m = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2; return { q: r2(m), n: L.length, t: T[i].n }; } }
  return null;
}
var VOIR = 'tout';
function donnees() {
  var L = []; (SEED.logements || []).forEach(function (s) { var ug = String(s.ug); try { if (typeof inCh === 'function' && !inCh(ug)) return; } catch (e) { }
    try { var X = typeof XLD !== 'undefined' ? XLD : {}; if ((X.A || []).indexOf(ug) >= 0) return; } catch (e) { }
    var R = reel(ug), C = commande(ug); if (!C && !Object.keys(R).length) return;
    var dr = dateRef(ug), P = [], ks = {}; Object.keys(R).forEach(function (k) { ks[k] = 1; }); if (C) Object.keys(C).forEach(function (k) { ks[k] = 1; });
    Object.keys(ks).forEach(function (k) { if (!NOM[k]) return; var c = C && C[k], pu = c && c.q ? c.e / c.q : 0, r = R[k] != null ? R[k] : null, est = null;
      if (r == null && c && VOIR === 'tout') { est = estime(ug, k); if (est) r = est.q; }
      P.push({ k: k, r: r, est: est, g: c ? c.q : null, pu: pu, eR: pu && r != null ? r * pu : null, eG: c ? c.e : null, ec: pu && c && r != null ? (r - c.q) * pu : null }); });
    if (!P.length) return; var l = lg(ug);
    L.push({ ug: ug, a: l.a || '', v: l.v || '', d: dr.d, ds: dr.src, bdc: !!C, P: P, nEst: P.filter(function (p) { return p.est && p.ec != null; }).length,
      ec: P.reduce(function (s, p) { return s + (p.ec || 0); }, 0), eG: P.reduce(function (s, p) { return s + (p.ec != null ? p.eG : 0); }, 0), eR: P.reduce(function (s, p) { return s + (p.ec != null ? p.eR : 0); }, 0) }); });
  L.sort(function (a, b) { return (a.d || '9').localeCompare(b.d || '9'); });
  var M = {}; L.forEach(function (x) { if (!x.d) return; var m = x.d.slice(0, 7), o = M[m] = M[m] || { m: m, n: 0, eG: 0, eR: 0, ec: 0 }; o.n++; o.eG += x.eG; o.eR += x.eR; o.ec += x.ec; });
  var mois = Object.keys(M).sort().map(function (k) { return M[k]; }), cG = 0, cR = 0; mois.forEach(function (o) { cG += o.eG; cR += o.eR; o.cG = cG; o.cR = cR; });
  var sd = L.filter(function (x) { return !x.d; }), sansDate = { n: sd.length, eG: sd.reduce(function (s, x) { return s + x.eG; }, 0), eR: sd.reduce(function (s, x) { return s + x.eR; }, 0) }; sansDate.ec = sansDate.eR - sansDate.eG;
  var S = {}; POSTES.forEach(function (p) { S[p[0]] = { k: p[0], n: 0, nE: 0, r: 0, g: 0, eG: 0, eR: 0, ec: 0 }; });
  L.forEach(function (x) { x.P.forEach(function (p) { if (p.ec == null) return; var s = S[p.k]; s.n++; if (p.est) s.nE++; s.r += p.r; s.g += p.g; s.eG += p.eG; s.eR += p.eR; s.ec += p.ec; }); });
  return { L: L, mois: mois, S: S, sansDate: sansDate };
}
function courbe(mois) {
  if (!mois.length) return '';
  var W = 640, H = 220, pg = 44, pd = 34, ph = 14, pb = 34, mx = Math.max.apply(null, mois.map(function (o) { return Math.max(o.cG, o.cR); }).concat([1])), mE = Math.max.apply(null, mois.map(function (o) { return Math.abs(o.ec); }).concat([1]));
  var X = function (i) { return pg + (mois.length === 1 ? (W - pg - pd) / 2 : i * (W - pg - pd) / (mois.length - 1)); }, Y = function (v) { return ph + (H - ph - pb) * (1 - v / mx); };
  var lig = function (key, col) { return '<polyline fill="none" stroke="' + col + '" stroke-width="3" points="' + mois.map(function (o, i) { return X(i).toFixed(1) + ',' + Y(o[key]).toFixed(1); }).join(' ') + '"/>' + mois.map(function (o, i) { return '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(o[key]).toFixed(1) + '" r="3.5" fill="' + col + '"><title>' + o.m + ' : ' + eur(o[key]) + '</title></circle>'; }).join(''); };
  var bw = Math.max(6, Math.min(28, (W - pg - pd) / mois.length * 0.35)), y0 = H - pb + 0, bh = 26;
  var bars = mois.map(function (o, i) { var h = Math.abs(o.ec) / mE * bh; return '<rect x="' + (X(i) - bw / 2).toFixed(1) + '" y="' + (o.ec >= 0 ? y0 - h : y0).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1, h).toFixed(1) + '" fill="' + (o.ec > 0 ? '#e8892b' : '#2e7d32') + '" opacity=".75"><title>Écart ' + o.m + ' : ' + eur(o.ec) + '</title></rect>'; }).join('');
  var lab = mois.map(function (o, i) { return '<text x="' + X(i).toFixed(1) + '" y="' + (H - 6) + '" font-size="11" text-anchor="middle" fill="#5b6475">' + new Date(o.m + '-15T12:00:00').toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }) + '</text>'; }).join('');
  var ax = [0, .5, 1].map(function (t) { var v = mx * t; return '<line x1="' + pg + '" x2="' + (W - pd) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="#e6eaf1"/><text x="' + (pg - 4) + '" y="' + (Y(v) + 4).toFixed(1) + '" font-size="10" text-anchor="end" fill="#8a93a3">' + kE(v) + '</text>'; }).join('');
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block">' + ax + bars + lig('cG', '#2F5597') + lig('cR', '#C00000') + lab + '</svg>' +
    '<div class="small" style="display:flex;gap:14px;flex-wrap:wrap;margin-top:4px"><span><b style="color:#2F5597">━</b> cumul commandé (bons de commande)</span><span><b style="color:#C00000">━</b> cumul réel valorisé (VTE)</span><span><b style="color:#e8892b">▮</b> mois où le réel dépasse le commandé</span><span><b style="color:#2e7d32">▮</b> commandé &gt; réel</span></div>';
}
function csv(D) {
  var L = [['UG', 'Adresse', 'Ville', 'Date (VTE ou travaux)', 'Poste', 'Unité', 'Réel', 'Source du réel', 'Commandé', 'Prix unitaire', 'Réel €', 'Commandé €', 'Écart € (réel − commandé)']];
  D.L.forEach(function (x) { x.P.forEach(function (p) { L.push([x.ug, x.a, x.v, x.d ? x.d.split('-').reverse().join('/') : '', NOM[p.k][1], NOM[p.k][2], p.r == null ? '' : f(p.r), p.est ? 'estimé (' + p.est.t + ', ' + p.est.n + ' logt)' : (p.r == null ? '' : 'relevé'), p.g == null ? '' : f(p.g), p.pu ? f(p.pu) : '', p.eR == null ? '' : Math.round(p.eR), p.eG == null ? '' : Math.round(p.eG), p.ec == null ? '' : Math.round(p.ec)]); }); });
  var t = '﻿' + L.map(function (r) { return r.map(function (c) { c = String(c); return /[;"\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(';'); }).join('\r\n');
  var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/csv;charset=utf-8' })); a.download = 'Evolud_reel_VTE_vs_bons_de_commande_' + new Date().toISOString().slice(0, 10) + '.csv'; document.body.appendChild(a); a.click(); a.remove();
}
var TRI = 'ec';
function page() {
  try { if (!(typeof can === 'function' && can('conducteur', 'chef', 'direction'))) return go('#/home'); } catch (e) { }
  try { title('💶 Réel VTE ↔ commandes'); } catch (e) { }
  var D = donnees(), L = D.L, comp = L.filter(function (x) { return x.bdc && x.P.some(function (p) { return p.ec != null; }); });
  var tG = comp.reduce(function (s, x) { return s + x.eG; }, 0), tR = comp.reduce(function (s, x) { return s + x.eR; }, 0), tE = tR - tG;
  var h = '<div class="card" style="background:linear-gradient(135deg,#1F3864,#2F5597);color:#fff;border:0"><div style="font-size:20px;font-weight:800">💶 Réel des VTE ↔ bons de commande</div>' +
    '<div class="small" style="opacity:.9">Tous les logements (anciens compris) · ' + comp.length + ' logement(s) comparé(s) à leur bon de commande · valorisé au prix du bon de commande' + (VOIR === 'tout' ? ' · <b>≈ ' + comp.filter(function (x) { return x.nEst; }).length + ' logement(s) avec au moins un poste estimé</b> d\'après les logements relevés de la même typologie (type de plan, sinon même rue)' : ' · relevés seulement') + '</div>' +
    '<div class="row" style="gap:6px;margin-top:8px"><button class="btn sm" data-rbv="tout" style="' + (VOIR === 'tout' ? 'background:#e8892b;border:0' : 'background:rgba(255,255,255,.15);border:0') + '">Relevé + estimé par typologie</button><button class="btn sm" data-rbv="releve" style="' + (VOIR === 'releve' ? 'background:#e8892b;border:0' : 'background:rgba(255,255,255,.15);border:0') + '">Relevés seulement</button></div>' +
    '<div class="kpis" style="margin-top:10px"><div class="kpi"><div class="v">' + kE(tG) + '</div><div class="l">commandé (postes comparés)</div></div><div class="kpi"><div class="v">' + kE(tR) + '</div><div class="l">réel valorisé</div></div>' +
    '<div class="kpi ' + (tE > 0 ? 'o' : 'g') + '"><div class="v">' + (tE > 0 ? '+' : '') + kE(tE) + '</div><div class="l">' + (tE > 0 ? 'réel au-dessus du commandé' : 'commandé au-dessus du réel') + '</div></div></div></div>' +
    '<div class="card"><h3>📈 Historique (cumul par mois de VTE)</h3>' + (D.mois.length ? courbe(D.mois) : '<div class="mut small">Pas encore de réel saisi.</div>') + '</div>';
  h += '<div class="card"><h3>🗓️ Par mois</h3><div style="overflow:auto"><table class="t"><tr><th>Mois</th><th>Logts</th><th>Commandé</th><th>Réel</th><th>Écart</th><th>Cumul écart</th></tr>' +
    D.mois.map(function (o) { return '<tr><td style="text-transform:capitalize">' + new Date(o.m + '-15T12:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) + '</td><td>' + o.n + '</td><td>' + eur(o.eG) + '</td><td>' + eur(o.eR) + '</td><td style="color:' + (o.ec > 0 ? '#c0581b' : '#2e7d32') + '"><b>' + (o.ec > 0 ? '+' : '') + eur(o.ec) + '</b></td><td>' + eur(o.cR - o.cG) + '</td></tr>'; }).join('') +
    (D.sansDate.n ? '<tr><td>Sans date (ni VTE ni travaux connus)</td><td>' + D.sansDate.n + '</td><td>' + eur(D.sansDate.eG) + '</td><td>' + eur(D.sansDate.eR) + '</td><td><b>' + (D.sansDate.ec > 0 ? '+' : '') + eur(D.sansDate.ec) + '</b></td><td></td></tr>' : '') + '</table></div><div class="small mut">Mois = date de VTE, sinon date des travaux Gamma pour les anciens logements.</div></div>';
  h += '<div class="card"><h3>🧱 Par poste</h3><div style="overflow:auto"><table class="t"><tr><th>Poste</th><th>Logts</th><th>Réel</th><th>Commandé</th><th>Écart</th><th>Écart €</th></tr>' +
    POSTES.map(function (p) { var s = D.S[p[0]]; if (!s.n) return ''; return '<tr><td>' + p[1] + '</td><td>' + s.n + (s.nE ? '<div class="small mut">dont ≈ ' + s.nE + ' estimés</div>' : '') + '</td><td>' + f(s.r) + ' ' + p[2] + '</td><td>' + f(s.g) + ' ' + p[2] + '</td><td>' + (s.g ? (s.r - s.g > 0 ? '+' : '') + Math.round((s.r - s.g) / s.g * 100) + ' %' : '–') + '</td><td style="color:' + (s.ec > 0 ? '#c0581b' : '#2e7d32') + '"><b>' + (s.ec > 0 ? '+' : '') + eur(s.ec) + '</b></td></tr>'; }).join('') + '</table></div>' +
    '<div class="small mut">≈ = réel estimé : médiane des logements relevés du même type de plan (sinon de la même rue). Postes suivis : soufflage BP / BS, rampants, plancher, fenêtres, porte BS (m²), murs froids (m²), radiateurs (u), soffite = gaine technique d\'angle (ml). Un poste sans ligne correspondante dans le bon de commande n\'est pas valorisé.</div></div>';
  var Ls = comp.slice().sort(function (a, b) { return TRI === 'd' ? String(b.d).localeCompare(String(a.d)) : Math.abs(b.ec) - Math.abs(a.ec); });
  h += '<div class="card"><div class="row" style="align-items:center"><h3 class="grow" style="margin:0">🏠 Par logement</h3><button class="btn sm sec" id="rbT">' + (TRI === 'd' ? 'Trier : plus gros écarts' : 'Trier : VTE récentes') + '</button><button class="btn sm" id="rbX">⬇️ Excel</button></div>' +
    '<div style="overflow:auto;margin-top:6px"><table class="t small"><tr><th>UG</th><th>Adresse</th><th>VTE</th><th>Postes (réel / commandé)</th><th>Écart €</th></tr>' +
    Ls.slice(0, 1500).map(function (x) { return '<tr><td><a href="#/logement/' + E(x.ug) + '">' + E(x.ug) + '</a></td><td>' + E(x.a) + '<br><span class="mut">' + E(x.v) + '</span></td><td>' + (x.d ? x.d.split('-').reverse().join('/') + (x.ds === 'travaux' ? '<div class="small mut">travaux</div>' : '') : '–') + '</td><td>' +
      x.P.map(function (p) { return NOM[p.k][1] + ' ' + (p.est ? '<i title="estimé : ' + E(p.est.t) + ', ' + p.est.n + ' logement(s)">≈ ' + f(p.r) + '</i>' : f(p.r)) + ' / ' + f(p.g) + ' ' + NOM[p.k][2] + (p.ec != null ? ' <span style="color:' + (p.ec > 0 ? '#c0581b' : '#2e7d32') + '">(' + (p.r - p.g > 0 ? '+' : '') + f(p.r - p.g) + ')</span>' : ''); }).join('<br>') + '</td><td style="color:' + (x.ec > 0 ? '#c0581b' : '#2e7d32') + '"><b>' + (x.ec > 0 ? '+' : '') + eur(x.ec) + '</b></td></tr>'; }).join('') + '</table></div>' +
    (L.length > comp.length ? '<div class="small mut" style="margin-top:6px">' + (L.length - comp.length) + ' logement(s) avec du réel saisi mais sans bon de commande lu (lancer le bouton Gamma) ou sans poste correspondant.</div>' : '') + '</div>';
  document.getElementById('app').innerHTML = h;
  document.getElementById('rbX').onclick = function () { csv(D); };
  document.getElementById('rbT').onclick = function () { TRI = TRI === 'd' ? 'ec' : 'd'; page(); };
  [].slice.call(document.querySelectorAll('[data-rbv]')).forEach(function (b) { b.onclick = function () { VOIR = b.dataset.rbv; page(); }; });
}
(window.EVX_READY || Promise.resolve()).then(function () {
  (function reg() { if (typeof routes === 'undefined') return setTimeout(reg, 300); routes.reelbdc = page; if (/^#\/reelbdc/.test(location.hash) && typeof render === 'function') render(); })();
  try { if (window.ACTIONS && ACTIONS.unshift) ACTIONS.push(['💶 Réel VTE ↔ bons de commande (historique)', '#/reelbdc', '💶']); } catch (e) { }
  (function grp() { var O = window.EvoludOptions; if (!O || !O.GROUPES) return setTimeout(grp, 500); if (O.GROUPES.__rb) return; O.GROUPES.__rb = 1;
    var g = O.GROUPES.filter(function (x) { return /Pilotage|VTS/.test(x[0]); })[0] || O.GROUPES[0]; g[1].unshift(['#/reelbdc', '💶', 'Réel VTE ↔ bons de commande', 'historique financier des postes réels']); })();
});
window.EvoludReelBdc = { donnees: donnees, commande: commande, reel: reel };
})();

/* Évolud – v6.46 · 🗑️ Supprimer une tâche depuis la VTE (plan + listes) (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd : « dans les VTE, je dois pouvoir supprimer une tâche, la retirer du plan et des tâches, avec un bouton supprimer ».
 * Sur #/vte : un bouton 🗑️ à côté de chaque tâche (liste sous le plan, carte « 🎙️ Tâches dictées », autres listes de tâches de la page).
 * Confirmation demandée. La tâche est retirée (supprimée, gardée dans l'historique) et son point disparaît du plan.
 * Si c'était la dernière tâche ouverte de cette prestation, la prestation est aussi décochée dans la VTE (sinon elle serait recréée
 * à la validation de la VTE).
 */
(function () {
'use strict';
if (window.__evSupT) return; window.__evSupT = 1;
var surVte = function () { return /^#\/vte\/\d{5,7}/.test(location.hash); };
function supprimer(id) {
  var t = DB.taches && DB.taches[id]; if (!t || t.deleted) return;
  var lab = (window.prestLabel ? prestLabel(t.prest) : t.prest) + (t.precision ? ' – ' + t.precision : '');
  if (!confirm('Supprimer la tâche ' + (t.n ? 'n° ' + t.n + ' ' : '') + '« ' + lab + ' » ?\nElle sera retirée du plan et des tâches.')) return;
  upsert('taches', Object.assign({}, t, { deleted: true, delBy: (window.ME && ME.id) || '', delAt: Date.now(), motif: 'Supprimée depuis la VTE' }));
  var reste = []; try { reste = tachesOf(t.ug).filter(function (x) { return x && !x.deleted && x.id !== id && x.prest === t.prest && ['terminee', 'gamma'].indexOf(x.statut) < 0; }); } catch (e) { }
  if (!reste.length) { var sg = [].slice.call(document.querySelectorAll('.seg[data-n]')).filter(function (s) { return s.getAttribute('data-n') === t.prest; })[0]; var b = sg && sg.querySelector('button[data-v=""]'); if (b && !b.classList.contains('on')) b.click(); }
  try { if (window.PV && PV.place === id) PV.place = null; } catch (e) { }
  try { refreshPlan(); } catch (e) { }
  try { toast('🗑️ Tâche supprimée' + (!reste.length ? ' · prestation décochée dans la VTE' : '')); } catch (e) { }
}
function poser() {
  if (!surVte()) return;
  [].slice.call(document.querySelectorAll('#app a[href^="#/tache/"]:not(.pin)')).forEach(function (a) {
    var id = decodeURIComponent(a.getAttribute('href').split('/')[2] || ''); if (!id || !(DB.taches && DB.taches[id])) return;
    var dedans = a.classList.contains('it'), deja = dedans ? a.querySelector('[data-supt]') : (a.nextElementSibling && a.nextElementSibling.dataset && a.nextElementSibling.dataset.supt);
    if (deja) return;
    var b = document.createElement('button'); b.type = 'button'; b.dataset.supt = id; b.title = 'Supprimer la tâche'; b.textContent = '🗑️';
    b.style.cssText = 'border:1px solid #f0c2c2;background:#fff5f5;color:#C00000;border-radius:8px;padding:2px 7px;margin-left:6px;cursor:pointer;font-size:14px;flex:0 0 auto';
    if (dedans) a.appendChild(b); else a.insertAdjacentElement('afterend', b);
  });
}
document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-supt]'); if (!b) return; e.preventDefault(); e.stopPropagation(); supprimer(b.dataset.supt); }, true);
var t0 = null;
(function attendre() { var a = document.getElementById('app'); if (!a) return setTimeout(attendre, 500);
  new MutationObserver(function (M) { if (!surVte()) return; if (M.every(function (m) { return [].slice.call(m.addedNodes).every(function (n) { return n.dataset && n.dataset.supt; }); })) return; clearTimeout(t0); t0 = setTimeout(poser, 200); }).observe(a, { childList: true, subtree: true }); })();
window.addEventListener('hashchange', function () { setTimeout(poser, 600); });
window.EvoludSuppTache = { supprimer: supprimer };
})();

/* Évolud – v6.47 · 🧭 Préparation de visite automatique (agent « avant d'arriver sur site ») (v1.0) · fait par Saïd OUFQIR
 * Palier 2 de la feuille de route « cerveau de chantier » : la veille, l'appli prépare chaque VTE sans IA externe, avec ce qu'elle sait déjà.
 * Écran #/prepa : visites à venir (RDV VTE Gamma des 7 prochains jours) + n'importe quel logement (?ug=).
 * Pour chaque logement, une fiche en 6 blocs, chacun tenu par un « expert » :
 *  👤 Accès (locataire, téléphone, RDV) · 🏠 Typologie & mémoire collective (prestations habituelles et quantités médianes des logements
 *  du même type / scénario) · 💶 Quantités (bon de commande + écarts constatés sur les logements du même type → « à mesurer en priorité »)
 *  · ☢️ Amiante (diag, amiante repérée, zones non sondées, rappel : pas d'intervention sur une zone non diagnostiquée)
 *  · ⚖️ Délais & droit d'intervenir (commande + PGC, VTS limite, pénalités) · ✅ Liste « à faire sur place ».
 * Rien n'est rempli dans la VTE : la fiche propose, Saïd décide. Impression / PDF d'une fiche ou de toutes les visites.
 */
(function () {
'use strict';
if (window.__evPrepa) return; window.__evPrepa = 1;
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var fr = function (s) { return s ? String(s).slice(0, 10).split('-').reverse().join('/') : ''; };
var r2 = function (v) { return Math.round(v * 100) / 100; };
var f = function (v) { return v == null ? '–' : String(r2(v)).replace('.', ','); };
var eur = function (n) { return Math.round(n || 0).toLocaleString('fr-FR') + ' €'; };
var lg = function (ug) { try { return log(ug) || {}; } catch (e) { return {}; } };
var G = function (ug) { return (window.GAMMA || {})[ug] || {}; };
var auj = function () { try { return today(); } catch (e) { return new Date().toISOString().slice(0, 10); } };
var plusJ = function (d, n) { var x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
var lab = function (n) { try { return window.prestLabel ? prestLabel(n) : n; } catch (e) { return n; } };
function visites(nj) {
  var td = auj(), fin = plusJ(td, nj || 7), L = [];
  Object.keys(window.GAMMA || {}).forEach(function (ug) { var g = G(ug), d = String(g.vteRdv || '').slice(0, 10); if (!d || d < td || d > fin) return; if (typeof SEEDMAP !== 'undefined' && !SEEDMAP[ug]) return; try { var v = vteOf(ug); if (v && !v.deleted && v.date) return; } catch (e) { } L.push({ ug: ug, d: d, h: String(g.vteRdv || '').slice(11, 16) }); });
  return L.sort(function (a, b) { return (a.d + a.h).localeCompare(b.d + b.h); });
}
function diag(ug) { try { var r = lg(ug).dga; if (r) return r; } catch (e) { } try { return (JSON.parse(localStorage.getItem('evolud_diagam_res_v1') || '{}') || {})[ug] || null; } catch (e) { return null; } }
var NOMP = { ENT: 'Entrée', SEJ: 'Séjour', CUI: 'Cuisine', CH1: 'Chambre 1', CH2: 'Chambre 2', CH3: 'Chambre 3', SDB: 'SDB', WC: 'WC', DGT: 'Dégagement', DGT2: 'Dégagement 2', PAL: 'Palier', ESC1: 'Escalier', COMB: 'Combles', CAVE: 'Cave', GAR: 'Garage', EXT: 'Extérieur' };
var NOMF = { plafond: 'plafonds', mur: 'murs', solsouple: 'sols souples', carrelage: 'carrelage', mastic: 'mastics', jointMaco: 'joints de menuiseries', jointDO: 'joints d\'ouvrants', appui: 'appuis', linteau: 'linteaux', pv: 'pare-vapeur', tresse: 'tresses', conduit: 'conduits', faience: 'faïence', plinthe: 'plinthes' };
/* mémoire collective : écarts réel / commandé des logements du même type */
function ecartsType(ug) {
  var R = window.EvoludReelBdc; if (!R) return {};
  var T = []; try { var P = (typeof PLANS !== 'undefined' && PLANS[ug]) || null, m = P && P.mod ? String(P.mod).split(' - ')[0].trim() : ''; if (m) T = (SEED.logements || []).map(function (s) { return String(s.ug); }).filter(function (u) { var Q = PLANS[u]; return u !== ug && Q && Q.mod && String(Q.mod).split(' - ')[0].trim() === m; }); } catch (e) { }
  var out = {}; T.forEach(function (u) { var re = R.reel(u), c = R.commande(u); if (!c) return; Object.keys(re).forEach(function (k) { if (!c[k] || !c[k].q) return; var o = out[k] = out[k] || { n: 0, s: 0 }; o.n++; o.s += (re[k] - c[k].q) / c[k].q * 100; }); });
  Object.keys(out).forEach(function (k) { out[k].moy = out[k].s / out[k].n; }); return out;
}
var NOMQ = { sBP: 'Soufflage BP', sBS: 'Soufflage BS', rEsc: 'Rampant escalier', rCom: 'Rampant combles', plan: 'Réfection plancher', men: 'Fenêtres', 'Porte BS': 'Porte BS', mur: 'Murs froids', rad: 'Radiateurs', sof: 'Soffite / gaine technique' };
function fiche(ug, rdv) {
  var l = lg(ug), g = G(ug), loc = g.loc || [], h = '', todo = [];
  var P = null; try { P = (typeof PLANS !== 'undefined' && PLANS[ug]) || null; } catch (e) { }
  var bloc = function (ic, t, c, col) { return '<div style="margin-top:10px;padding:10px 12px;border-radius:12px;background:#fff;border-left:5px solid ' + (col || '#2F5597') + '"><b>' + ic + ' ' + t + '</b><div class="small" style="margin-top:4px;line-height:1.55">' + c + '</div></div>'; };
  h += '<div style="padding:12px 14px;border-radius:14px;background:linear-gradient(135deg,#1F3864,#2F5597);color:#fff"><div style="font-size:18px;font-weight:800">' + E(ug) + ' · ' + E(l.a || '') + '</div><div class="small" style="opacity:.9">' + E(l.v || '') + (rdv ? ' · VTE le ' + fr(rdv.d) + (rdv.h ? ' à ' + rdv.h : '') : '') + (l.s ? ' · scénario ' + E(l.s) : '') + (P && P.mod ? ' · type ' + E(P.mod) : '') + '</div></div>';
  /* 👤 accès */
  h += bloc('👤', 'Accès', (loc[0] ? '<b>' + E(loc[0]) + '</b>' : '<span class="mut">locataire non lu dans Gamma</span>') + (loc[1] ? ' · 📞 <a href="tel:' + E(String(loc[1]).replace(/\s/g, '')) + '">' + E(loc[1]) + '</a>' : '') + (loc[2] ? ' · ' + E(loc[2]) : '') + (P && P.lv ? '<br>Plans disponibles : ' + P.lv.length + ' niveau(x)' : '<br><span class="mut">pas de plan dans l\'appli</span>'), '#5b6b8c');
  if (!loc[1]) todo.push('Trouver le téléphone du locataire avant de partir');
  /* 🏠 typologie / mémoire collective */
  var S = null; try { S = window.EvoludVtePlus ? EvoludVtePlus.similaires(ug) : null; } catch (e) { }
  h += bloc('🏠', 'Ce qu\'on trouve d\'habitude (mémoire des chantiers)', S ? S.n + ' logements (' + E(S.base) + ') :<br>' + S.L.slice(0, 12).map(function (x) { return '• ' + E(lab(x.n)) + ' <span class="mut">(' + Math.round(x.c / S.n * 100) + ' %' + (x.q != null ? ', ~' + f(x.q) + ' ' + E(x.u || '') : '') + ')</span>'; }).join('<br>') : '<span class="mut">Pas encore assez de VTE comparables (il en faut 3).</span>', '#2e7d32');
  /* 💶 quantités */
  var C = null, Ec = {}; try { C = window.EvoludReelBdc ? EvoludReelBdc.commande(ug) : null; Ec = ecartsType(ug); } catch (e) { }
  var q = C ? Object.keys(C).map(function (k) { var e = Ec[k], alerte = e && Math.abs(e.moy) >= 10; if (alerte) todo.push('Mesurer précisément : ' + NOMQ[k] + ' (écart moyen ' + (e.moy > 0 ? '+' : '') + Math.round(e.moy) + ' % sur ce type)');
    return '• ' + E(NOMQ[k] || k) + ' : <b>' + f(C[k].q) + '</b> commandé (' + eur(C[k].e) + ')' + (e ? ' <span style="color:' + (alerte ? '#c0581b' : '#5b6475') + '">→ sur ce type, le réel fait en moyenne ' + (e.moy > 0 ? '+' : '') + Math.round(e.moy) + ' % (' + e.n + ' logt)</span>' : ''); }).join('<br>') : '<span class="mut">Bon de commande pas encore lu (bouton Gamma).</span>';
  h += bloc('💶', 'Quantités du bon de commande', q, '#e8892b');
  /* ☢️ amiante */
  var r = diag(ug), am = '';
  if (!r) { am = '<b style="color:#C00000">Aucun diag amiante dans l\'appli</b> : le demander avant toute intervention.'; todo.unshift('⚠️ Pas de diag amiante : ne rien toucher, le demander au client'); }
  else {
    var S2 = r.S || [], pres = S2.filter(function (s) { return s[4] || /oui|pr[ée]sen/i.test(String(s[4] || '')); }), z = {}; S2.forEach(function (s) { (z[s[2]] = z[s[2]] || []).push(NOMP[s[1]] || s[0]); });
    am = 'Diag du ' + fr(r.date) + ' · amiante : <b style="color:' + (/oui|pr[ée]sen/i.test(String(r.am || '')) ? '#C00000' : '#2e7d32') + '">' + E(r.am || '?') + '</b>';
    if (pres.length) am += '<br>☣️ Repéré : ' + pres.map(function (s) { return E((NOMF[s[2]] || s[2]) + ' – ' + (NOMP[s[1]] || s[0])); }).join(', ');
    if (Object.keys(z).length) am += '<br>Sondé : ' + Object.keys(z).map(function (k) { return E(NOMF[k] || k) + ' (' + E(z[k].slice(0, 4).join(', ')) + (z[k].length > 4 ? '…' : '') + ')'; }).join(' · ');
    var it = (r.items || []).filter(Boolean); if (it.length) { am += '<br><b>À sonder / à vérifier :</b> ' + it.map(E).join(' · '); it.slice(0, 4).forEach(function (x) { todo.push('Amiante : repérer « ' + x + ' » avant d\'y intervenir'); }); }
    am += '<div class="mut" style="margin-top:4px">Règle : pas d\'intervention sur une zone non diagnostiquée. Indique pour chaque tâche « 📍 Où ? » dans la VTE : l\'appli dira s\'il faut un complément.</div>';
  }
  h += bloc('☢️', 'Amiante – droit d\'intervenir', am, '#C00000');
  /* ⚖️ délais */
  var J = [];
  try { var I = window.EvoludInnov; if (I) { var p = I.P(); J.push(p.recu ? 'Commande officielle + PGC reçus le ' + fr(p.recu) : '⏸️ Commande officielle + PGC <b>pas reçus</b> : la VTE se fait, mais aucun travaux ni date tant qu\'ils ne sont pas là'); } } catch (e) { }
  try { var R0 = FIN.previsions(FIN.agg()).rows.filter(function (x) { return x.ug === ug; })[0]; if (R0) { if (R0.limVTS) J.push('VTS limite : <b>' + fr(R0.limVTS) + '</b>'); if (R0.pen) J.push('Pénalités déjà calculées : <b style="color:#C00000">' + eur(R0.pen) + '</b>'); } } catch (e) { }
  try { var cv = window.cmdVal ? cmdVal(ug) : null; if (cv && cv.src) J.push(E(cv.src)); } catch (e) { }
  h += bloc('⚖️', 'Délais & conditions', J.length ? J.join('<br>') : '<span class="mut">Rien de particulier.</span>', '#7030A0');
  /* ✅ à faire sur place */
  if (C && (C.men || C['Porte BS'])) todo.push('Prise de cotes des menuiseries (3 largeurs, 3 hauteurs, 2 diagonales)');
  if (C && (C.sBP || C.sBS || C.rCom || C.rEsc || C.plan)) todo.push('Relever les surfaces 📏 (soufflage, rampants, plancher)');
  todo.push('Photos : chaque zone de travaux + chaque zone amiante à sonder');
  todo.push('Pour chaque tâche cochée : remplir « 📍 Où ? » (pièce + mur / plafond / sol)');
  h += bloc('✅', 'À faire sur place', todo.map(function (t) { return '☐ ' + t; }).join('<br>'), '#1F3864');
  return '<div class="prepaF" style="margin:12px 0;padding:10px;border-radius:16px;background:#eef2f8">' + h + '<div class="row noprint" style="gap:6px;margin-top:10px"><a class="btn sm" href="#/vte/' + E(ug) + '">📝 Ouvrir la VTE</a><a class="btn sm sec" href="#/logement/' + E(ug) + '">🏠 Fiche logement</a></div></div>';
}
function imprimer(html) {
  var w = window.open('', '_blank'); if (!w) { try { toast('Autorise les fenêtres pour imprimer'); } catch (e) { } return; }
  w.document.write('<html><head><meta charset="utf-8"><title>Préparation de visite</title><style>body{font:12px system-ui;margin:18px;color:#1F3864}.noprint{display:none}.prepaF{page-break-after:always}a{color:#1F3864}</style></head><body>' + html + '</body></html>'); w.document.close(); setTimeout(function () { w.print(); }, 500);
}
function page(a, q) {
  try { if (!(typeof can === 'function' && can('conducteur', 'chef', 'direction'))) return go('#/home'); } catch (e) { }
  try { title('🧭 Préparation de visite'); } catch (e) { }
  q = q || {}; var ug = String(q.ug || '').replace(/\D/g, ''), V = visites(7), h = '';
  h += '<div class="card" style="background:linear-gradient(135deg,#101c33,#1F3864);color:#fff;border:0"><div style="font-size:20px;font-weight:800">🧭 Préparation de visite</div><div class="small" style="opacity:.9">Tout ce qu\'il faut savoir avant d\'arriver : accès, habitudes du type de logement, quantités, amiante, délais, et la liste de ce qu\'il faut faire sur place.</div>' +
    '<div class="row" style="gap:6px;margin-top:10px"><input id="ppU" inputmode="numeric" placeholder="N° UG" value="' + E(ug) + '" style="max-width:130px;color:#000"><button class="btn sm" id="ppGo" style="background:#e8892b;border:0">Préparer</button>' + (V.length ? '<button class="btn sm" id="ppAll" style="background:rgba(255,255,255,.15);border:0">🖨️ Toutes les visites (' + V.length + ')</button>' : '') + '</div></div>';
  if (ug) h += fiche(ug, V.filter(function (v) { return v.ug === ug; })[0]) + '<div class="noprint"><button class="btn sm sec" id="ppOne">🖨️ Imprimer cette fiche</button></div>';
  h += '<div class="card"><h3>📅 VTE des 7 prochains jours (' + V.length + ')</h3>' + (V.length ? V.map(function (v) { var l = lg(v.ug); return '<a class="it" href="#/prepa?ug=' + E(v.ug) + '" style="display:flex;gap:10px;align-items:center"><b style="min-width:92px">' + fr(v.d) + (v.h ? ' ' + v.h : '') + '</b><div class="grow">' + E(v.ug) + ' · ' + E(l.a || '') + '<div class="small mut">' + E(l.v || '') + '</div></div><span>›</span></a>'; }).join('') : '<div class="small mut">Aucun RDV VTE lu dans Gamma pour les 7 prochains jours. Tape un n° UG ci-dessus pour préparer n\'importe quel logement.</div>') + '</div>';
  document.getElementById('app').innerHTML = h;
  var go1 = function () { location.hash = '#/prepa?ug=' + encodeURIComponent(document.getElementById('ppU').value.trim()); };
  document.getElementById('ppGo').onclick = go1; document.getElementById('ppU').onkeydown = function (e) { if (e.key === 'Enter') go1(); };
  var b1 = document.getElementById('ppOne'); if (b1) b1.onclick = function () { imprimer(fiche(ug, V.filter(function (v) { return v.ug === ug; })[0])); };
  var b2 = document.getElementById('ppAll'); if (b2) b2.onclick = function () { imprimer(V.map(function (v) { return fiche(v.ug, v); }).join('')); };
}
(window.EVX_READY || Promise.resolve()).then(function () {
  (function reg() { if (typeof routes === 'undefined') return setTimeout(reg, 300); routes.prepa = page; if (/^#\/prepa/.test(location.hash) && typeof render === 'function') render(); })();
  try { if (window.ACTIONS && ACTIONS.unshift) ACTIONS.unshift(['🧭 Préparation de visite (VTE à venir)', '#/prepa', '🧭']); } catch (e) { }
  (function grp() { var O = window.EvoludOptions; if (!O || !O.GROUPES) return setTimeout(grp, 500); if (O.GROUPES.__pp) return; O.GROUPES.__pp = 1;
    var g = O.GROUPES.filter(function (x) { return /VTE/.test(x[0]); })[0] || O.GROUPES[0]; g[1].unshift(['#/prepa', '🧭', 'Préparation de visite', 'la fiche avant d\'arriver sur site']); })();
  /* bouton sur l'accueil (ligne de boutons) + sur la fiche logement */
  (function attendre() { var a = document.getElementById('app'); if (!a) return setTimeout(attendre, 500);
    var t0 = null; new MutationObserver(function () { clearTimeout(t0); t0 = setTimeout(function () {
      var oh = document.getElementById('optHome'); if (oh && !document.getElementById('ppHome')) { var n = visites(1).length; var b = oh.querySelector('a,button'); var html = '<a class="btn sm" id="ppHome" href="#/prepa" style="background:#101c33;border:0;color:#fff">🧭 Préparer' + (n ? ' (' + n + ')' : '') + '</a>'; if (b && b.parentNode) b.parentNode.insertAdjacentHTML('afterbegin', html); }
      var m = String(location.hash).match(/^#\/logement\/(\d{5,7})/); if (m && !document.getElementById('ppLog')) { var c = a.querySelector('.card'); if (c) c.insertAdjacentHTML('afterend', '<a id="ppLog" class="btn block sec" href="#/prepa?ug=' + m[1] + '" style="margin:8px 0">🧭 Préparer la visite de ce logement</a>'); }
    }, 300); }).observe(a, { childList: true, subtree: true }); })();
});
window.EvoludPrepa = { fiche: fiche, visites: visites };
})();



/* Évolud – v6.48 · 🗺️ Carte des logements en travaux + 🚛 site de gestion des déchets (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd (04/12) : carte de toutes les adresses Gamma, points proportionnels au nombre de logements en travaux,
 * géocodage sans deviner (adresses non localisées listées à part), légende ; puis recommandation pour la gestion des déchets
 * (site de Bruay existant + éventuel point complémentaire), tableau comparatif, flux de déchets, hypothèses et vérifications.
 * Écran #/dechets. Rien n'est inventé :
 *  - géocodage par la Base Adresse Nationale (api-adresse.data.gouv.fr, service public), fait dans le navigateur, gardé en mémoire
 *    (localStorage + params « geoB* » partagés) ; résultat refusé si score < 0,6 ; « rue seulement » signalé ;
 *  - temps / distances routières : moteur OSRM (serveur public de démonstration OpenStreetMap), affichés « indicatifs » ;
 *    s'il ne répond pas, seules les distances à vol d'oiseau sont montrées, et marquées comme telles ;
 *  - site de Bruay : aucune donnée dans l'appli → adresse, flux acceptés et capacité saisis par Saïd (« non confirmé » sinon).
 */
(function () {
'use strict';
if (window.__evDechets) return; window.__evDechets = 1;
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var nz = function (s) { return String(s || '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); };
var lg = function (ug) { try { return log(ug) || {}; } catch (e) { return {}; } };
var G = function (ug) { return (window.GAMMA || {})[ug] || {}; };
var auj = function () { try { return today(); } catch (e) { return new Date().toISOString().slice(0, 10); } };
var KG = 'evolud_geo_ban_v1', GEO = {}; try { GEO = JSON.parse(localStorage.getItem(KG) || '{}') || {}; } catch (e) { GEO = {}; }
var commune = function (v) { var n = nz(v); if (/^bruay/.test(n)) return 'Bruay-la-Buissière'; if (/^marles/.test(n)) return 'Marles-les-Mines'; if (/^noeux/.test(n)) return 'Nœux-les-Mines'; if (/^hersin/.test(n)) return 'Hersin-Coupigny'; return String(v || '').trim(); };
/* ---------- statut « en travaux » ---------- */
function statut(ug) {
  var g = G(ug), td = auj(), l = lg(ug), seed = (typeof SEEDMAP !== 'undefined' && SEEDMAP[ug]) || {};
  var X = typeof XLD !== 'undefined' ? XLD : (window.EVO_XLD || {}), ann = (X.A || []).indexOf(ug) >= 0, st = String(((X.D || {})[ug] || [])[0] || seed.st || '');
  if (ann) return { t: false, r: 'annulé (planning)', c: 'ann' };
  var vtsFaite = (g.vts || []).some(function (d) { return d && d <= td; }) || /VTS r[ée]alis/i.test(st);
  if (vtsFaite) return { t: false, r: 'VTS faite (travaux terminés)', c: 'fini' };
  var reali = String(((g.ph || [])[2] || [])[0] || '');
  if (/cours|d[ée]marr/i.test(reali)) return { t: true, r: 'Gamma – étape Réalisation « ' + reali + ' »', c: 'gam' };
  if (/travaux en cours/i.test(st)) return { t: true, r: 'Statut « Travaux en cours » (planning)', c: 'pla' };
  var deb = String(g.deb || '').slice(0, 10), fin = String(g.fin || '').slice(0, 10);
  if (deb && deb <= td && (!fin || fin >= td)) return { t: true, r: 'Travaux planifiés en cours dans Gamma (' + deb.split('-').reverse().join('/') + ' → ' + (fin ? fin.split('-').reverse().join('/') : '?') + ')', c: 'dat' };
  return { t: false, r: st || 'pas de travaux en cours', c: 'non' };
}
/* ---------- adresses regroupées ---------- */
function adresses() {
  try { if (window.mergeExtra) mergeExtra(); } catch (e) { }
  var U = {}; (SEED.logements || []).forEach(function (s) { U[String(s.ug)] = 1; }); Object.keys(window.GAMMA || {}).forEach(function (u) { if (/^\d{5,7}$/.test(u)) U[u] = 1; });
  var A = {}, sansAdr = [];
  Object.keys(U).forEach(function (ug) { var l = lg(ug), a = String(l.a || '').trim(), v = commune(l.v); if (!a) { sansAdr.push(ug); return; }
    var k = nz(a).replace(/\b(rue|r|avenue|av|place|pl|chemin|ch|impasse|imp|cite|allee|bd|boulevard|residence|res)\b/g, function (m) { return { r: 'rue', av: 'avenue', pl: 'place', ch: 'chemin', imp: 'impasse', bd: 'boulevard', res: 'residence' }[m] || m; }) + '|' + nz(v);
    var o = A[k] = A[k] || { k: k, a: a, v: v, ugs: [], tr: [], raisons: {} }; var s = statut(ug); o.ugs.push(ug); if (s.t) { o.tr.push(ug); o.raisons[s.c] = (o.raisons[s.c] || 0) + 1; } });
  return { L: Object.keys(A).map(function (k) { return A[k]; }), sansAdr: sansAdr, nUg: Object.keys(U).length };
}
/* ---------- géocodage BAN (une seule fois par adresse) ---------- */
function chargerGeoPartage() { try { var m = DB.params.geoBanMeta; m = m && !m.deleted && m.v; if (!m || !m.n) return; var s = ''; for (var i = 1; i <= m.n; i++) { var p = DB.params['geoB' + i]; if (!p || p.deleted || typeof p.v !== 'string') return; s += p.v; } var o = JSON.parse(s); Object.keys(o).forEach(function (k) { if (!GEO[k]) GEO[k] = o[k]; }); } catch (e) { } }
function partager() { try { localStorage.setItem(KG, JSON.stringify(GEO)); } catch (e) { } try { var s = JSON.stringify(GEO), n = 0; for (var i = 0; i < s.length; i += 28000) { n++; upsert('params', { id: 'geoB' + n, v: s.slice(i, i + 28000) }); } upsert('params', { id: 'geoBanMeta', v: { n: n, le: Date.now(), nb: Object.keys(GEO).length } }); } catch (e) { } }
function geocode1(o) {
  var q = o.a + ' ' + o.v; return fetch('https://api-adresse.data.gouv.fr/search/?limit=1&q=' + encodeURIComponent(q)).then(function (r) { if (!r.ok) throw new Error('BAN ' + r.status); return r.json(); }).then(function (j) {
    var f = j.features && j.features[0]; if (!f) return { ok: false, why: 'introuvable' };
    var p = f.properties || {}, c = f.geometry.coordinates; if (p.score < 0.6) return { ok: false, why: 'score trop faible (' + Math.round(p.score * 100) + ' %) : ' + p.label };
    if (nz(p.city).slice(0, 5) !== nz(o.v).slice(0, 5)) return { ok: false, why: 'commune différente : ' + p.label };
    return { ok: true, la: +c[1].toFixed(6), lo: +c[0].toFixed(6), s: +p.score.toFixed(2), ty: p.type, lab: p.label };
  });
}
function geocoder(L, prog) {
  var todo = L.filter(function (o) { return !GEO[o.k]; }), i = 0, fait = 0, erreurs = 0;
  return new Promise(function (ok) { if (!todo.length) return ok({ n: 0, e: 0 });
    function next() { if (i >= todo.length) return; var o = todo[i++];
      geocode1(o).then(function (r) { GEO[o.k] = r; }).catch(function () { erreurs++; }).then(function () { fait++; prog(fait, todo.length); if (fait % 50 === 0) try { localStorage.setItem(KG, JSON.stringify(GEO)); } catch (e) { } if (fait === todo.length) { partager(); ok({ n: fait, e: erreurs }); } else setTimeout(next, 30); }); }
    for (var j = 0; j < 4; j++) next(); });
}
/* ---------- outils géo ---------- */
function dist(a, b) { var R = 6371, t = Math.PI / 180, dLa = (b.la - a.la) * t, dLo = (b.lo - a.lo) * t, x = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(a.la * t) * Math.cos(b.la * t) * Math.sin(dLo / 2) * Math.sin(dLo / 2); return 2 * R * Math.asin(Math.sqrt(x)); }
function osrm(src, dst) {
  var pts = [src].concat(dst), url = 'https://router.project-osrm.org/table/v1/driving/' + pts.map(function (p) { return p.lo + ',' + p.la; }).join(';') + '?sources=0&annotations=duration,distance';
  return fetch(url).then(function (r) { if (!r.ok) throw new Error('OSRM ' + r.status); return r.json(); }).then(function (j) { if (j.code !== 'Ok') throw new Error(j.code); return dst.map(function (d, i) { return { min: j.durations[0][i + 1] / 60, km: j.distances[0][i + 1] / 1000 }; }); });
}
function kmeans2(P) {
  if (P.length < 4) return null; var c = [P[0], P.reduce(function (m, p) { return dist(p, P[0]) > dist(m, P[0]) ? p : m; }, P[0])], g = [];
  for (var it = 0; it < 20; it++) { g = [[], []]; P.forEach(function (p) { g[dist(p, c[0]) <= dist(p, c[1]) ? 0 : 1].push(p); }); c = g.map(function (L, i) { if (!L.length) return c[i]; var w = L.reduce(function (s, p) { return s + p.w; }, 0); return { la: L.reduce(function (s, p) { return s + p.la * p.w; }, 0) / w, lo: L.reduce(function (s, p) { return s + p.lo * p.w; }, 0) / w }; }); }
  return { c: c, g: g };
}
/* ---------- site de Bruay (saisi) ---------- */
var FLUX = [['inertes', 'Inertes (béton, briques, tuiles, céramiques)'], ['terres', 'Terres excavées'], ['bois', 'Bois'], ['metaux', 'Métaux'], ['platre', 'Plâtre'], ['plastiques', 'Plastiques'], ['carton', 'Papier / carton'], ['verre', 'Verre (menuiseries)'], ['isolants', 'Isolants (laines, PSE…)'], ['dib', 'Déchets résiduels en mélange'], ['dd', 'Déchets dangereux (peintures, colles, emballages souillés…)'], ['deee', 'DEEE (VMC, radiateurs électriques, lampes, piles)'], ['amiante', 'Amiante (conditionné)']];
var SITE0 = { adr: '76 rue du Canada, 62700 Bruay-la-Buissière', flux: {}, cap: '', role: 'Base vie (adresse donnée par Saïd le 04/12)', geo: null };
function site() { try { var p = DB.params.siteDechets; return Object.assign({}, SITE0, p && !p.deleted ? p.v : {}); } catch (e) { return { adr: '', flux: {}, cap: '', role: '', geo: null }; } }
/* ---------- flux de déchets selon les travaux réellement prévus ---------- */
function besoins(actifs) {
  var C = {}, am = 0;
  actifs.forEach(function (ug) { var s = (typeof SEEDMAP !== 'undefined' && SEEDMAP[ug]) || {}, pr = Object.assign({}, s.pr || {});
    try { var v = vteOf(ug); if (v && v.prest) Object.keys(v.prest).forEach(function (k) { if (/a_faire|dp|fait/.test(v.prest[k])) pr[k] = v.prest[k]; }); } catch (e) { }
    Object.keys(pr).forEach(function (k) { if (pr[k] && !/annul/.test(pr[k])) C[k] = (C[k] || 0) + 1; });
    var r = null; try { r = window.EvoludDiag ? EvoludDiag.resOf(ug) : lg(ug).dga; } catch (e) { } if ((r && r.am === 'OUI') || (s.dg && String(s.dg.am || '').trim())) am++; });
  var has = function (re) { return Object.keys(C).filter(function (k) { return re.test(k); }).reduce(function (s, k) { return s + C[k]; }, 0); };
  return { C: C, am: am, men: has(/MEXT|PE$|PORTE|FENETRE/i), plat: has(/plafond|trappe|doublage|GC|plat/i), iso: has(/souffl|rampant|isol|mur.?froid|comble/i), vmc: has(/vmc|vmr/i), rad: has(/radiat|thermo/i), gc: has(/^GC$|ma[çc]onn|bouch|planch/i), bois: has(/d[ée]talon|plancher|porte/i) };
}
/* ---------- page ---------- */
var CARTE = null, ROUTE = null;
function chargerLeaflet() { if (window.L && L.map) return Promise.resolve(); return new Promise(function (ok, ko) { var c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(c); var s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.onload = ok; s.onerror = function () { ko(new Error('Leaflet')); }; document.head.appendChild(s); }); }
function page() {
  try { if (!(typeof can === 'function' && can('conducteur', 'chef', 'direction'))) return go('#/home'); } catch (e) { }
  try { title('🗺️ Chantiers & déchets'); } catch (e) { }
  chargerGeoPartage();
  var D = adresses(), L = D.L, S = site(), nTr = L.reduce(function (s, o) { return s + o.tr.length; }, 0), aTr = L.filter(function (o) { return o.tr.length; }).length;
  var geo = L.filter(function (o) { return GEO[o.k] && GEO[o.k].ok; }), non = L.filter(function (o) { return GEO[o.k] && !GEO[o.k].ok; }), reste = L.filter(function (o) { return !GEO[o.k]; });
  var raisons = {}; L.forEach(function (o) { Object.keys(o.raisons).forEach(function (c) { raisons[c] = (raisons[c] || 0) + o.raisons[c]; }); });
  var h = '<div class="card" style="background:linear-gradient(135deg,#1F3864,#2F5597);color:#fff;border:0"><div style="font-size:20px;font-weight:800">🗺️ Logements en travaux & gestion des déchets</div>' +
    '<div class="kpis" style="margin-top:10px"><div class="kpi"><div class="v">' + L.length + '</div><div class="l">adresses Gamma (' + D.nUg + ' logements)</div></div><div class="kpi o"><div class="v">' + nTr + '</div><div class="l">logements en travaux sur ' + aTr + ' adresses</div></div><div class="kpi"><div class="v">' + geo.length + '</div><div class="l">adresses localisées</div></div><div class="kpi ' + (non.length ? 'r' : '') + '"><div class="v">' + (non.length + D.sansAdr.length) + '</div><div class="l">non localisées</div></div></div>' +
    (reste.length ? '<div style="margin-top:8px"><button class="btn sm" id="dcGeo" style="background:#e8892b;border:0">📍 Localiser ' + reste.length + ' adresse(s) (Base Adresse Nationale)</button> <span class="small" style="opacity:.85">une seule fois, puis gardé en mémoire</span><div id="dcProg" class="small"></div></div>' : '') + '</div>';
  h += '<div class="card"><div id="dcMap" style="height:62vh;min-height:360px;border-radius:12px;background:#e9edf3"></div>' +
    '<div class="small" style="display:flex;gap:14px;flex-wrap:wrap;margin-top:6px"><b>Légende</b><span><svg width="34" height="20"><circle cx="10" cy="10" r="6" fill="#C00000" fill-opacity=".55" stroke="#C00000"/></svg>1 logement en travaux</span><span><svg width="34" height="24"><circle cx="12" cy="12" r="10" fill="#C00000" fill-opacity=".55" stroke="#C00000"/></svg>3</span><span><svg width="40" height="30"><circle cx="15" cy="15" r="14" fill="#C00000" fill-opacity=".55" stroke="#C00000"/></svg>6 (surface ∝ nombre)</span><span><svg width="20" height="20"><circle cx="10" cy="10" r="3" fill="#fff" stroke="#8a93a3"/></svg>aucun logement en travaux</span><span>■ site de Bruay (saisi)</span><span>✚ centre de gravité des travaux</span></div></div>';
  h += '<details class="card"><summary><b>Comment les logements « en travaux » sont comptés</b></summary><div class="small" style="line-height:1.6">Un logement compte s\'il n\'est ni annulé ni déjà en VTS faite, et si l\'un de ces critères est vrai (dans cet ordre) :<br>1. Gamma, étape « Réalisation » à « En cours / démarré » : <b>' + (raisons.gam || 0) + '</b><br>2. Statut « Travaux en cours » du planning : <b>' + (raisons.pla || 0) + '</b><br>3. Dates de travaux Gamma qui encadrent aujourd\'hui : <b>' + (raisons.dat || 0) + '</b><br>Les lignes sont regroupées par adresse (numéro + voie + commune, accents et abréviations unifiés : « R » = « rue », « Bruay La Buissiere » = « Bruay-la-Buissière »).</div></details>';
  h += '<div class="card"><h3>🏭 Site de Bruay</h3><div class="small mut">Aucune information sur ce site dans Évolud : saisis ce que tu sais. Tant que ce n\'est pas confirmé, l\'analyse le marque « non confirmé ».</div>' +
    '<label>Adresse du site</label><input id="dcAdr" value="' + E(S.adr) + '" placeholder="ex. n°, rue, Bruay-la-Buissière">' +
    '<label style="margin-top:6px">Rôle actuel</label><input id="dcRole" value="' + E(S.role) + '" placeholder="ex. base vie + bennes de regroupement">' +
    '<label style="margin-top:6px">Capacité / surface connue</label><input id="dcCap" value="' + E(S.cap) + '" placeholder="laisser vide si inconnu">' +
    '<div style="margin-top:6px"><b class="small">Flux acceptés (confirmés)</b><br>' + FLUX.map(function (f) { return '<label class="small" style="display:inline-flex;gap:4px;margin:3px 10px 3px 0"><input type="checkbox" data-fl="' + f[0] + '"' + (S.flux[f[0]] ? ' checked' : '') + '>' + E(f[1]) + '</label>'; }).join('') + '</div>' +
    '<button class="btn sm" id="dcSite" style="margin-top:6px">Enregistrer et localiser</button> <span class="small" id="dcSiteM">' + (S.geo ? '📍 ' + E(S.geo.lab) : (S.adr ? '⚠️ pas encore localisé' : '')) + '</span></div>';
  h += '<div class="card" id="dcAna"><h3>📊 Analyse et recommandation</h3><div class="small mut">' + (geo.length ? 'Calcul en cours…' : 'Localise d\'abord les adresses.') + '</div></div>';
  var B = besoins([].concat.apply([], L.map(function (o) { return o.tr; })));
  h += fluxHtml(B);
  h += '<div class="card"><h3>📍 Adresses non localisées (' + (non.length + D.sansAdr.length) + ')</h3>' + (non.length + D.sansAdr.length ? '<div class="small" style="max-height:240px;overflow:auto;line-height:1.6">' + non.map(function (o) { return E(o.a + ', ' + o.v) + ' <span class="mut">(' + o.ugs.length + ' logt, ' + o.tr.length + ' en travaux) – ' + E(GEO[o.k].why) + '</span>'; }).join('<br>') + (D.sansAdr.length ? '<br><b>Sans adresse dans Évolud :</b> ' + D.sansAdr.map(E).join(', ') : '') + '</div>' : '<div class="small mut">Aucune.</div>') + (reste.length ? '<div class="small mut">' + reste.length + ' adresse(s) pas encore traitée(s).</div>' : '') + '</div>';
  h += sourcesHtml();
  document.getElementById('app').innerHTML = h;
  var bg = document.getElementById('dcGeo'); if (bg) bg.onclick = function () { bg.disabled = true; geocoder(L, function (d, n) { var p = document.getElementById('dcProg'); if (p) p.textContent = 'Localisation : ' + d + ' / ' + n; }).then(function (r) { try { toast('📍 ' + r.n + ' adresse(s) traitée(s)' + (r.e ? ', ' + r.e + ' erreur(s) réseau' : '')); } catch (e) { } page(); }); };
  document.getElementById('dcSite').onclick = function () {
    var adr = document.getElementById('dcAdr').value.trim(), fl = {}; [].slice.call(document.querySelectorAll('[data-fl]')).forEach(function (c) { if (c.checked) fl[c.dataset.fl] = 1; });
    var v = { adr: adr, role: document.getElementById('dcRole').value.trim(), cap: document.getElementById('dcCap').value.trim(), flux: fl, geo: null, le: Date.now() };
    var fin = function () { upsert('params', { id: 'siteDechets', v: v }); page(); };
    if (!adr) return fin();
    geocode1({ a: adr, v: (adr.match(/bruay/i) ? 'Bruay-la-Buissière' : '') || adr.split(',').pop() }).then(function (r) { if (r.ok) v.geo = { la: r.la, lo: r.lo, lab: r.lab }; else document.getElementById('dcSiteM').textContent = '⚠️ ' + r.why; fin(); }).catch(function () { fin(); });
  };
  if (S.adr && !S.geo && !window.__dcTry) { window.__dcTry = 1; geocode1({ a: S.adr, v: 'Bruay-la-Buissière' }).then(function (r) { var m = document.getElementById('dcSiteM'); if (!r.ok) { if (m) m.textContent = '⚠️ ' + r.why; return; } upsert('params', { id: 'siteDechets', v: Object.assign({}, S, { geo: { la: r.la, lo: r.lo, lab: r.lab }, le: Date.now() }) }); page(); }).catch(function () { var m = document.getElementById('dcSiteM'); if (m) m.textContent = '⚠️ site non localisé (pas de réseau ?)'; }); }
  dessiner(L, S, geo);
}
function dessiner(L, S, geo) {
  chargerLeaflet().then(function () {
    var el = document.getElementById('dcMap'); if (!el) return;
    if (CARTE) { try { CARTE.remove(); } catch (e) { } CARTE = null; }
    CARTE = window.L.map(el, { preferCanvas: true });
    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(CARTE);
    var bounds = [], pts = [];
    geo.filter(function (o) { return !o.tr.length; }).forEach(function (o) { var g = GEO[o.k]; window.L.circleMarker([g.la, g.lo], { radius: 3, color: '#8a93a3', weight: 1, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(E(o.a + ', ' + o.v) + '<br>0 logement en travaux (' + o.ugs.length + ' logement(s) Gamma)').addTo(CARTE); bounds.push([g.la, g.lo]); });
    geo.filter(function (o) { return o.tr.length; }).sort(function (a, b) { return b.tr.length - a.tr.length; }).forEach(function (o) { var g = GEO[o.k], n = o.tr.length; pts.push({ la: g.la, lo: g.lo, w: n, v: o.v, a: o.a });
      window.L.circleMarker([g.la, g.lo], { radius: Math.min(26, 6 * Math.sqrt(n)), color: '#C00000', weight: 1, fillColor: '#C00000', fillOpacity: .55 }).bindTooltip('<b>' + E(o.a + ', ' + o.v) + '</b><br>' + n + ' logement(s) en travaux' + (o.ugs.length > n ? ' sur ' + o.ugs.length : '') + '<br>UG ' + E(o.tr.join(', ')) + (g.ty === 'street' ? '<br><i>position = rue (numéro non trouvé)</i>' : '')).addTo(CARTE); bounds.push([g.la, g.lo]); });
    if (S.geo) { window.L.marker([S.geo.la, S.geo.lo], { icon: window.L.divIcon({ html: '<div style="width:18px;height:18px;background:#1F3864;border:2px solid #fff;box-shadow:0 0 0 2px #1F3864"></div>', className: '', iconSize: [18, 18] }) }).bindTooltip('<b>Site de Bruay</b><br>' + E(S.geo.lab) + (S.role ? '<br>' + E(S.role) : '')).addTo(CARTE); bounds.push([S.geo.la, S.geo.lo]); }
    var W = pts.reduce(function (s, p) { return s + p.w; }, 0);
    if (W) { var cg = { la: pts.reduce(function (s, p) { return s + p.la * p.w; }, 0) / W, lo: pts.reduce(function (s, p) { return s + p.lo * p.w; }, 0) / W }; window.L.marker([cg.la, cg.lo], { icon: window.L.divIcon({ html: '<div style="font:900 22px system-ui;color:#7030A0;text-shadow:0 0 3px #fff">✚</div>', className: '', iconSize: [22, 22] }) }).bindTooltip('Centre de gravité des logements en travaux (pondéré)').addTo(CARTE); }
    if (bounds.length) CARTE.fitBounds(bounds, { padding: [20, 20] }); else CARTE.setView([50.48, 2.55], 11);
    analyser(pts, S);
  }).catch(function () { var el = document.getElementById('dcMap'); if (el) el.innerHTML = '<div class="small" style="padding:14px">Fond de carte indisponible (pas de réseau ?). Les chiffres ci-dessous restent valables.</div>'; });
}
/* ---------- v6.49b · couverture « 10 min max » (demande de Saïd 04/12 : « max distance de 10 min ») ---------- */
var SEUIL_K = 'evolud_dechets_seuil_v1';
function seuil() { var v = 10; try { v = +(localStorage.getItem(SEUIL_K) || 10); } catch (e) { } return v > 0 && v < 120 ? v : 10; }
function osrmMat(srcs, dsts) {
  var P = srcs.concat(dsts), url = 'https://router.project-osrm.org/table/v1/driving/' + P.map(function (p) { return p.lo.toFixed(6) + ',' + p.la.toFixed(6); }).join(';') +
    '?sources=' + srcs.map(function (x, i) { return i; }).join(';') + '&destinations=' + dsts.map(function (x, i) { return srcs.length + i; }).join(';') + '&annotations=duration';
  return fetch(url).then(function (r) { if (!r.ok) throw new Error('OSRM ' + r.status); return r.json(); }).then(function (j) { if (j.code !== 'Ok') throw new Error(j.code); return j.durations.map(function (l) { return l.map(function (d) { return d == null ? Infinity : d / 60; }); }); });
}
function enMorceaux(srcs, dsts) { /* le serveur public limite le nombre de points par requête : 80 au plus */
  var out = srcs.map(function () { return []; }), jobs = [], S = Math.max(1, Math.min(srcs.length, 20)), D = 80 - S;
  for (var i = 0; i < srcs.length; i += S) for (var j = 0; j < dsts.length; j += D) jobs.push([i, j]);
  return jobs.reduce(function (pr, jb) { return pr.then(function () { return osrmMat(srcs.slice(jb[0], jb[0] + S), dsts.slice(jb[1], jb[1] + D)).then(function (M) { M.forEach(function (l, a) { l.forEach(function (d, b) { out[jb[0] + a][jb[1] + b] = d; }); }); }); }); }, Promise.resolve()).then(function () { return out; });
}
var COUCHE = null;
function couverture(pts, S) {
  var box = document.getElementById('dcAna'); if (!box || !pts.length) return;
  var T = seuil(), W = pts.reduce(function (s, p) { return s + p.w; }, 0), div = document.createElement('div');
  div.id = 'dcCouv'; div.style.cssText = 'margin-top:12px;border-top:2px solid #1F3864;padding-top:10px';
  div.innerHTML = '<h3>⏱️ Règle : chaque chantier à ' + T + ' min maximum d\'un point déchets</h3><label class="small">Temps max (min) <input id="dcSeuil" type="number" min="3" max="60" value="' + T + '" style="width:70px"></label> <button class="btn sm" id="dcSeuilOk">Recalculer</button><div id="dcCouvR" class="small" style="margin-top:8px">Calcul des temps de route adresse par adresse…</div>';
  box.appendChild(div);
  document.getElementById('dcSeuilOk').onclick = function () { try { localStorage.setItem(SEUIL_K, String(+document.getElementById('dcSeuil').value || 10)); } catch (e) { } page(); };
  var R = document.getElementById('dcCouvR');
  if (!S.geo) { R.innerHTML = '⚠️ Base vie de Bruay non localisée : calcul impossible.'; return; }
  enMorceaux([S.geo], pts).then(function (M) {
    var dB = M[0], ok = [], hors = [];
    pts.forEach(function (p, i) { p.tB = dB[i]; (dB[i] <= T ? ok : hors).push(p); });
    var wOk = ok.reduce(function (s, p) { return s + p.w; }, 0);
    if (!hors.length) return fin([], ok, hors, wOk);
    var cand = hors.slice().sort(function (a, b) { return b.w - a.w; }).slice(0, 60);   /* points candidats = les chantiers hors zone eux-mêmes (zones de recherche) */
    return enMorceaux(cand, hors).then(function (C) {
      var reste = hors.map(function (p, i) { return i; }), choix = [];
      while (reste.length && choix.length < 5) {
        var best = null;
        cand.forEach(function (c, ci) { if (choix.some(function (x) { return x.ci === ci; })) return; var cov = reste.filter(function (i) { return C[ci][i] <= T; }), w = cov.reduce(function (s, i) { return s + hors[i].w; }, 0); if (!best || w > best.w) best = { ci: ci, c: c, cov: cov, w: w }; });
        if (!best || !best.w) break; choix.push(best); reste = reste.filter(function (i) { return best.cov.indexOf(i) < 0; });
      }
      choix.forEach(function (x) { x.cov.forEach(function (i) { hors[i].par = x; hors[i].tP = C[x.ci][i]; }); });
      fin(choix, ok, hors, wOk, reste.map(function (i) { return hors[i]; }), cand.length < hors.length);
    });
  }).catch(function (e) { R.innerHTML = '⚠️ Temps de route non disponibles (' + E(e.message) + ') : je ne remplace pas par une estimation. Réessaie avec du réseau.'; });
  function fin(choix, ok, hors, wOk, nonCouv, tronque) {
    nonCouv = nonCouv || [];
    var wHors = W - wOk, h = '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px"><div class="kpi" style="flex:1;min-width:120px;background:#e2f3e6"><div class="v" style="color:#1d7a35">' + wOk + '</div><div class="l">logts à ≤ ' + T + ' min de Bruay (' + Math.round(wOk / W * 100) + ' %)</div></div><div class="kpi" style="flex:1;min-width:120px;background:#fdecdc"><div class="v" style="color:#c0581b">' + wHors + '</div><div class="l">logts au-delà de ' + T + ' min</div></div><div class="kpi" style="flex:1;min-width:120px;background:#efe3f7"><div class="v" style="color:#7030A0">' + choix.length + '</div><div class="l">point(s) complémentaire(s) nécessaire(s)</div></div></div>';
    if (!hors.length) h += '<b style="color:#1d7a35">✅ La base vie de Bruay suffit : tous les logements en travaux sont à ' + T + ' min ou moins.</b>';
    else {
      h += '<b>Points complémentaires proposés</b> (méthode : on retient d\'abord l\'emplacement qui ramène le plus de logements sous ' + T + ' min, puis le suivant…). Chaque point est l\'adresse d\'un chantier prise comme <b>centre de la zone de recherche</b>, pas une parcelle :';
      h += '<table class="t small" style="margin-top:6px"><tr><th>#</th><th>Zone autour de</th><th>Logts ramenés sous ' + T + ' min</th><th>Temps depuis Bruay</th></tr>' + choix.map(function (x, k) { return '<tr><td><b>P' + (k + 1) + '</b></td><td>' + E(x.c.a + ', ' + x.c.v) + '</td><td>' + x.w + '</td><td>' + Math.round(x.c.tB) + ' min</td></tr>'; }).join('') + '</table>';
      if (nonCouv.length) h += '<div style="color:#C00000;margin-top:6px">⚠️ ' + nonCouv.length + ' adresse(s) restent au-delà de ' + T + ' min même avec 5 points : ' + nonCouv.map(function (p) { return E(p.a + ', ' + p.v); }).join(' ; ') + '</div>';
      if (tronque) h += '<div class="mut">Seuls les 60 chantiers les plus gros ont servi de points candidats.</div>';
    }
    h += '<details style="margin-top:8px"><summary>Détail adresse par adresse</summary><table class="t small"><tr><th>Adresse</th><th>Logts</th><th>Bruay</th><th>Point le plus proche</th></tr>' + pts.slice().sort(function (a, b) { return b.tB - a.tB; }).map(function (p) { var k = p.par ? choix.indexOf(p.par) + 1 : 0; return '<tr><td>' + E(p.a + ', ' + p.v) + '</td><td>' + p.w + '</td><td style="color:' + (p.tB <= T ? '#1d7a35' : '#c0581b') + '">' + (isFinite(p.tB) ? Math.round(p.tB) + ' min' : '?') + '</td><td>' + (p.tB <= T ? 'Bruay' : k ? 'P' + k + ' · ' + Math.round(p.tP) + ' min' : '<span style="color:#C00000">aucun</span>') + '</td></tr>'; }).join('') + '</table></details>';
    h += '<div class="mut" style="margin-top:6px">Temps de route calculés par OSRM (OpenStreetMap), sans trafic ni restriction poids lourds : un camion benne mettra plus longtemps. Garde une marge (ex. viser 8 min) ou vérifie sur place aux heures de chantier.</div>';
    R.innerHTML = h;
    try { if (CARTE && window.L) { if (COUCHE) CARTE.removeLayer(COUCHE); COUCHE = window.L.layerGroup().addTo(CARTE);
      pts.forEach(function (p) { var col = p.tB <= T ? '#1d7a35' : p.par ? '#7030A0' : '#C00000'; window.L.circleMarker([p.la, p.lo], { radius: 3, color: col, weight: 2, fill: false }).addTo(COUCHE); });
      choix.forEach(function (x, k) { window.L.marker([x.c.la, x.c.lo], { icon: window.L.divIcon({ html: '<div style="background:#7030A0;color:#fff;font:800 11px system-ui;border-radius:10px;padding:2px 6px;border:2px solid #fff">P' + (k + 1) + '</div>', className: '', iconSize: [30, 18] }) }).bindTooltip('Zone de recherche P' + (k + 1) + ' : ' + x.w + ' logement(s) ramené(s) sous ' + T + ' min').addTo(COUCHE); });
    } } catch (e) { }
    var lg = document.querySelector('#dcMap + .small'); if (lg && !lg.dataset.cv) { lg.dataset.cv = 1; lg.insertAdjacentHTML('beforeend', '<span>contour <b style="color:#1d7a35">vert</b> ≤ ' + T + ' min de Bruay · <b style="color:#7030A0">violet</b> couvert par un point P · <b style="color:#C00000">rouge</b> non couvert</span>'); }
  }
}
function analyser(pts, S) {
  var box = document.getElementById('dcAna'); if (!box) return;
  if (!pts.length) { box.innerHTML = '<h3>📊 Analyse et recommandation</h3><div class="small mut">Aucun logement en travaux localisé.</div>'; return; }
  var W = pts.reduce(function (s, p) { return s + p.w; }, 0), parC = {};
  pts.forEach(function (p) { var o = parC[p.v] = parC[p.v] || { v: p.v, w: 0, la: 0, lo: 0 }; o.w += p.w; o.la += p.la * p.w; o.lo += p.lo * p.w; });
  var C = Object.keys(parC).map(function (k) { var o = parC[k]; return { v: o.v, w: o.w, la: o.la / o.w, lo: o.lo / o.w }; }).sort(function (a, b) { return b.w - a.w; });
  var K = kmeans2(pts), h = '<h3>📊 Analyse et recommandation</h3>';
  h += '<div style="overflow:auto"><table class="t small"><tr><th>Commune</th><th>Logts en travaux</th><th>Part</th><th>Bruay → commune<br>vol d\'oiseau</th><th>Route (indicatif)</th></tr>' + C.map(function (c, i) { return '<tr><td>' + E(c.v) + '</td><td>' + c.w + '</td><td>' + Math.round(c.w / W * 100) + ' %</td><td>' + (S.geo ? dist(S.geo, c).toFixed(1).replace('.', ',') + ' km' : '–') + '</td><td id="dcR' + i + '">' + (S.geo ? '…' : '–') + '</td></tr>'; }).join('') + '</table></div>';
  if (!S.geo) h += '<div class="small" style="color:#c0581b;margin-top:6px">⚠️ Adresse du site de Bruay non saisie ou non localisée : la comparaison avec Bruay ne peut pas être calculée.</div>';
  h += '<div id="dcReco" class="small" style="margin-top:10px;line-height:1.6"></div>';
  box.innerHTML = h;
  var reco = function (rt) {
    var r = document.getElementById('dcReco'); if (!r) return;
    var moyB = null, txt = [], cand = null, gainOk = false;
    if (S.geo && rt) moyB = C.reduce(function (s, c, i) { return s + rt[i].min * c.w; }, 0) / W;
    if (K && S.geo) { var far = K.c.map(function (c, i) { return { c: c, i: i, d: dist(S.geo, c), w: K.g[i].reduce(function (s, p) { return s + p.w; }, 0) }; }).sort(function (a, b) { return b.d - a.d; })[0];
      if (far.w / W >= 0.2 && far.d >= 8) { cand = far; gainOk = true; } }
    var flux = Object.keys(S.flux || {}).length;
    txt.push('<b>Recommandation provisoire</b> (à confirmer par les vérifications ci-dessous) :');
    if (!S.geo) txt.push('Impossible de trancher sans l\'adresse du site de Bruay. Saisis-la ci-dessus.');
    else if (gainOk) txt.push('Garder <b>Bruay comme site principal</b> et <b>étudier un point de regroupement complémentaire</b> autour du groupe de chantiers le plus éloigné (centre ≈ ' + cand.c.la.toFixed(4) + ', ' + cand.c.lo.toFixed(4) + ', à ' + cand.d.toFixed(1).replace('.', ',') + ' km de Bruay à vol d\'oiseau, ' + Math.round(cand.w / W * 100) + ' % des logements en travaux). Ce n\'est qu\'une zone de recherche, pas une parcelle : foncier, urbanisme, ICPE et accès poids lourds sont à vérifier.');
    else txt.push('Les logements en travaux sont assez groupés autour de Bruay : <b>conserver Bruay seul et optimiser son organisation</b> (tri par flux sur les chantiers, rotations planifiées par secteur, bennes pleines avant enlèvement).');
    if (moyB != null) txt.push('Temps de route moyen pondéré Bruay → chantiers : <b>' + Math.round(moyB) + ' min</b> (OSRM, indicatif, sans trafic).');
    if (S.geo && !flux) txt.push('⚠️ Flux acceptés par Bruay non renseignés : ne pas considérer qu\'il prend tous les déchets.');
    if (!S.cap) txt.push('⚠️ Capacité de Bruay inconnue : à confirmer avant d\'y regrouper plus de volume.');
    var opt = [['Bruay seul (actuel)', S.geo ? 'site existant, pas de démarche nouvelle' : '–', 'capacité et flux acceptés ' + (S.cap ? 'renseignés' : 'non confirmés'), 'adresse, flux, capacité, horaires'],
      ['Bruay optimisé', 'pas de foncier à trouver ; gains par tri à la source et tournées', 'reste loin des chantiers éloignés', 'volumes par flux, fréquence des rotations'],
      ['Bruay + point complémentaire', cand ? 'rapproche ' + Math.round(cand.w / W * 100) + ' % des logements en travaux' : 'peu utile vu la répartition actuelle', 'foncier, autorisation (ICPE selon volumes), surveillance, coût de location', 'parcelle, urbanisme, accès PL, voisinage'],
      ['Autre zone unique', 'centrée sur le centre de gravité ✚', 'abandon de l\'existant, démarches complètes', 'tout reste à vérifier']];
    r.innerHTML = txt.join('<br>') + '<div style="overflow:auto;margin-top:8px"><table class="t small"><tr><th>Option</th><th>Avantages</th><th>Limites</th><th>Infos manquantes</th></tr>' + opt.map(function (o) { return '<tr>' + o.map(function (x, i) { return i ? '<td>' + E(x) + '</td>' : '<td><b>' + E(x) + '</b></td>'; }).join('') + '</tr>'; }).join('') + '</table></div>';
  };
  couverture(pts, S);
  if (!S.geo) return reco(null);
  osrm(S.geo, C).then(function (rt) { rt.forEach(function (x, i) { var td = document.getElementById('dcR' + i); if (td) td.textContent = Math.round(x.min) + ' min · ' + x.km.toFixed(1).replace('.', ',') + ' km'; }); reco(rt); })
    .catch(function () { C.forEach(function (c, i) { var td = document.getElementById('dcR' + i); if (td) td.textContent = 'non disponible'; }); reco(null); });
}
function fluxHtml(B) {
  var L = [
    ['Inertes', 'Gravats de GC, bouchements, briques', B.gc, 'Benne dédiée, pas de plâtre ni bois dedans', 'Plate-forme de recyclage d\'inertes ou ISDI (aucun déchet amianté accepté en ISDI)'],
    ['Plâtre', 'Plafonds, trappes, doublages', B.plat, 'Benne ou big-bag fermé à l\'abri de la pluie ; toujours séparé', 'Filière de recyclage du plâtre (trier même en cas de dérogation)'],
    ['Isolants', 'Soufflage, rampants, murs froids', B.iso, 'Big-bags fermés (volumineux, légers)', 'Point de reprise REP PMCB ou centre de tri : vérifier les laines acceptées'],
    ['Bois', 'Portes, plinthes, détalonnage, plancher', B.bois, 'Benne bois (classe A / B à distinguer si possible)', 'Centre de tri / valorisation bois'],
    ['Verre et menuiseries', 'Fenêtres et portes remplacées (MEXT, PE, porte BS)', B.men, 'Menuiseries entières sur racks ou benne dédiée ; mastics et joints à vérifier dans le diag avant dépose', 'Filière menuiseries / verre plat (REP PMCB) – à confirmer'],
    ['Métaux', 'VMC, conduits, radiateurs, quincaillerie', B.vmc + B.rad, 'Benne ferraille', 'Ferrailleur / recycleur métaux'],
    ['DEEE', 'Moteurs VMC, radiateurs électriques, lampes, piles', B.vmc + B.rad, 'Bac fermé à l\'abri, pas de broyage', 'Éco-organisme DEEE / point de collecte agréé'],
    ['Dangereux (hors amiante)', 'Peintures, colles, mastics, emballages souillés', null, 'Bacs étanches étiquetés sur rétention ; Trackdéchets (BSDD)', 'Installation autorisée pour déchets dangereux'],
    ['Amiante', B.am ? B.am + ' logement(s) en travaux avec amiante signalée au diag' : 'Aucun signalé sur les logements en travaux (à revérifier à chaque diag)', B.am, 'Jamais mélangé : double emballage étanche, étiquetage « amiante », zone séparée, BSDA sur Trackdéchets, certificat d\'acceptation préalable', 'ISDD ou vitrification ; ISDND seulement pour certains déchets d\'amiante lié – à confirmer avec l\'exutoire'],
    ['Papier / carton, plastiques', 'Emballages des fournitures', null, 'Bennes ou sacs séparés (tri 7 flux)', 'Centre de tri']];
  return '<div class="card"><h3>♻️ Flux de déchets à prévoir (d\'après les travaux des logements en travaux)</h3><div style="overflow:auto"><table class="t small"><tr><th>Flux</th><th>Origine</th><th>Logts concernés</th><th>Tri / stockage</th><th>Filière à vérifier</th></tr>' +
    L.map(function (x) { return '<tr><td><b>' + E(x[0]) + '</b></td><td>' + E(x[1]) + '</td><td>' + (x[2] == null ? '<span class="mut">non suivi dans les données</span>' : x[2]) + '</td><td>' + E(x[3]) + '</td><td>' + E(x[4]) + '</td></tr>'; }).join('') + '</table></div>' +
    '<div class="small mut">Volumes en m³ / tonnes : non disponibles dans les données (aucune estimation inventée). Compte = logements en travaux dont la VTE ou le planning prévoit ce type de travaux.</div></div>';
}
function sourcesHtml() {
  var S = [['Obligations confirmées', [['Tri à la source « 7 flux » des déchets de chantier (papier/carton, métal, plastique, verre, bois, fraction minérale, plâtre ; textile en plus depuis 2025) – décret n° 2021-950, art. D.543-278 et s. du Code de l\'environnement ; exemptions (moins de 40 m² de stockage disponible ou moins de 10 m³ de déchets sur tout le chantier), le plâtre restant toujours séparé', 'https://aida.ineris.fr/reglementation/decret-ndeg-2021-950-160721-relatif-tri-dechets-papier-metal-plastique-verre'],
      ['Traçabilité obligatoire des déchets dangereux et de l\'amiante sur Trackdéchets (BSDD, BSDA)', 'https://entreprendre.service-public.gouv.fr/vosdroits/R66705'],
      ['Déchets amiantés : double emballage étanche étiqueté « amiante », transport ADR, certificat d\'acceptation préalable de l\'installation, aucun dépôt en ISDI', 'https://www.inrs.fr/metiers/environnement/filieres-dechets/dechet-amiante.html']]],
    ['Points à valider avec les autorités / opérateurs', [['Un site de transit, regroupement ou tri de déchets venant de plusieurs chantiers peut relever des ICPE (rubriques 2716, 2517 pour les inertes, 2718 dès le premier kilo de déchets dangereux dont l\'amiante) : régime à vérifier avec la DREAL selon les volumes', 'https://aida.ineris.fr/reglementation/2716-transit-regroupement-tri-preparation-vue-reutilisation-dechets-non-dangereux'],
      ['Reprise sans frais des déchets triés (REP Bâtiment / PMCB) : filière en refondation en 2026, conditions à vérifier au moment de la décision', 'https://www.ffbatiment.fr/gestion-entreprise/organiser-mon-chantier/dechets-de-chantier-bonnes-pratiques-environnementales/dossier/reprise-gratuite-des-dechets-de-chantier-modalites-et-conditions']]],
    ['Bonnes pratiques', [['Benne plâtre et benne inertes séparées ; big-bags pour isolants ; zone amiante fermée, signalée et éloignée des autres déchets ; enlèvement quand la benne est pleine ; tournées par secteur', '']]]];
  return '<div class="card"><h3>⚖️ Règles et vérifications</h3>' + S.map(function (g) { return '<b>' + E(g[0]) + '</b><ul class="small" style="margin:4px 0 10px 18px;padding:0;line-height:1.5">' + g[1].map(function (x) { return '<li>' + E(x[0]) + (x[1] ? ' – <a href="' + E(x[1]) + '" target="_blank" rel="noopener">source</a>' : '') + '</li>'; }).join('') + '</ul>'; }).join('') +
    '<b>Avant toute décision</b><ul class="small" style="margin:4px 0 0 18px;padding:0;line-height:1.5"><li>Adresse, rôle, flux acceptés, capacité et autorisations réelles du site de Bruay.</li><li>Volumes par flux (bons d\'enlèvement des derniers mois).</li><li>Accès poids lourds et manœuvre des camions bennes au site et sur la zone candidate ; voisinage (bruit, horaires).</li><li>Exutoires autorisés les plus proches pour chaque flux (plâtre, inertes, amiante).</li><li>Régime ICPE et urbanisme de toute zone de regroupement (DREAL, mairie).</li><li>Temps de route réels aux heures de travail (les temps OSRM sont sans trafic).</li></ul></div>';
}
(window.EVX_READY || Promise.resolve()).then(function () {
  (function reg() { if (typeof routes === 'undefined') return setTimeout(reg, 300); routes.dechetsv1 = page; if (/^#\/dechetsv1/.test(location.hash) && typeof render === 'function') render(); })();
  try { if (window.ACTIONS && ACTIONS.unshift) ACTIONS.unshift(['🗺️ Carte chantiers & déchets', '#/dechets', '🗺️']); } catch (e) { }
  (function grp() { var O = window.EvoludOptions; if (!O || !O.GROUPES) return setTimeout(grp, 500); if (O.GROUPES.__dc) return; O.GROUPES.__dc = 1;
    var g = O.GROUPES.filter(function (x) { return /Pilotage/.test(x[0]); })[0] || O.GROUPES[0]; g[1].unshift(['#/dechets', '🗺️', 'Carte chantiers & déchets', 'logements en travaux, site de Bruay, flux']); })();
});
window.EvoludDechets = { adresses: adresses, statut: statut, besoins: besoins, GEO: function () { return GEO; } };
})();



/* Évolud – v6.50 · 🛰️ Carte vivante des chantiers & bases déchets (v2.0) · fait par Saïd OUFQIR
 * Demande de Saïd (04/12) : « tout intégré à l'appli, ça doit fluctuer en fonction de l'avancement du chantier, des VTE et des VTS,
 * magnifique » ; tous les logements Évolud ; base déchets de Bruay + une base complémentaire placée stratégiquement à 10–15 min.
 * Écran #/dechets (remplace la v1, gardée en #/dechetsv1 pour la fiche du site de Bruay, les flux et les règles).
 * Données VIVANTES à chaque ouverture : statut de chaque logement recalculé (annulé, VTS faite, VTS programmée, en travaux,
 *   bloquant, attente diag, VTE à faire) depuis Gamma + VTE Évolud + planning Excel ; montant = bon de commande Gamma
 *   sinon commande validée ; amiante = diag. Adresses localisées par l'IGN (Géoplateforme, repli BAN), une fois, gardées
 *   (localStorage + params partagés geoC*). Temps de route : OSRM. Rien n'est inventé : adresse douteuse = non placée et listée.
 * Base complémentaire : Bruay conservée ; maillage de la zone puis affinage ; chaque logement va à la base la plus proche
 *   par la route ; critère = le plus de logements ≤ seuil, puis temps max, puis temps moyen. Calcul sur les logements qui
 *   produiront encore des déchets (VTS faite exclue par défaut) → la position bouge avec l'avancement.
 */
(function () {
'use strict';
if (window.__evCarte2) return; window.__evCarte2 = 1;
var PRE = {"151 rue de colombie|bruay-la-buissière": [50.472107, 2.547278, ""], "46 rue franchet d'esperey|houdain": [50.460947, 2.546431, ""], "92 rue franchet d'esperey|houdain": [50.462906, 2.548833, ""], "64 rue du maréchal lyautey|houdain": [50.464842, 2.555023, ""], "23 rue du soudan|bruay-la-buissière": [50.470675, 2.558653, ""], "85 rue de kita|bruay-la-buissière": [50.472357, 2.5619, ""], "69 rue du général castelnau|houdain": [50.457122, 2.54851, ""], "172 rue du chili|bruay-la-buissière": [50.472223, 2.549017, ""], "98 rue de colombie|bruay-la-buissière": [50.47236, 2.546631, ""], "48 rue franchet d'esperey|houdain": [50.460983, 2.546472, ""], "69 rue franchet d'esperey|houdain": [50.461554, 2.547041, ""], "54 rue de colombie|bruay-la-buissière": [50.472632, 2.54616, ""], "12 rue franchet d'esperey|houdain": [50.459108, 2.54526, ""], "54 rue franchet d'esperey|houdain": [50.461367, 2.546944, ""], "282 rue kléber carpentier|bruay-la-buissière": [50.473248, 2.559892, ""], "19 rue du brésil|bruay-la-buissière": [50.472535, 2.549943, ""], "223 rue du brésil|bruay-la-buissière": [50.471346, 2.551676, ""], "22 rue du général galliéni|houdain": [50.46081, 2.552992, "interprété : Rue du Maréchal Gallieni"], "52 rue de panama|bruay-la-buissière": [50.473684, 2.547199, ""], "70 rue du chili|bruay-la-buissière": [50.472904, 2.549916, ""], "20 rue franchet d'esperey|houdain": [50.459355, 2.545319, ""], "247 rue du sénégal|bruay-la-buissière": [50.470867, 2.558275, ""], "6 rue du général de mitry|houdain": [50.456647, 2.549771, ""], "11 rue de pau|houdain": [50.458657, 2.548504, "interprété : Rue du Général Pau"], "43 rue franchet d'esperey|houdain": [50.46068, 2.545956, ""], "291 rue kléber carpentier|bruay-la-buissière": [50.47326, 2.560096, ""], "90 rue du sénégal|bruay-la-buissière": [50.471654, 2.556464, ""], "57 rue du général castelnau|houdain": [50.45746, 2.548266, ""], "245 rue du brésil|bruay-la-buissière": [50.471212, 2.551916, ""], "60 rue du soudan|bruay-la-buissière": [50.470389, 2.559003, ""], "49a rue du général de mitry|houdain": [50.458888, 2.552287, "position = rue (numéro 49A non trouvé)"], "73 rue de kita|bruay-la-buissière": [50.472431, 2.561754, ""], "318 rue de colombie|bruay-la-buissière": [50.471052, 2.548889, ""], "53 rue du sénégal|bruay-la-buissière": [50.471939, 2.556118, ""], "12 rue du mississipi|bruay-la-buissière": [50.473281, 2.551597, ""], "34 rue du mississipi|bruay-la-buissière": [50.473463, 2.551765, ""], "77 rue de l'uruguay|bruay-la-buissière": [50.474094, 2.551268, ""], "35 rue du maréchal fayolle|houdain": [50.45878, 2.550109, ""], "6 rue de kita|bruay-la-buissière": [50.47273, 2.560939, ""], "175 rue du brésil|bruay-la-buissière": [50.471617, 2.551194, ""], "210 rue de dakar|bruay-la-buissière": [50.472598, 2.558991, ""], "51 rue de mauritanie|bruay-la-buissière": [50.471191, 2.559822, ""], "181 rue du sénégal|bruay-la-buissière": [50.471247, 2.557503, ""], "76 rue du maréchal lyautey|houdain": [50.464608, 2.555479, ""], "295 rue des etats unis|bruay-la-buissière": [50.471918, 2.554116, ""], "48 rue de kita|bruay-la-buissière": [50.472504, 2.561381, ""], "221 rue de l'argentine|bruay-la-buissière": [50.470629, 2.551069, ""], "8 rue du soudan|bruay-la-buissière": [50.470688, 2.558398, ""], "41 rue du sénégal|bruay-la-buissière": [50.471989, 2.556017, ""], "33 rue de kita|bruay-la-buissière": [50.472652, 2.561314, ""], "40 franchet d'esperey|houdain": [50.460558, 2.545946, ""]};
var BASE0 = { la: 50.474372, lo: 2.548136, lab: '76 Rue du Canada 62700 Bruay-la-Buissière' };
var CP = { 'bruay': '62700', 'houdain': '62150', 'marles': '62540', 'divion': '62460', 'noeux': '62290', 'nœux': '62290', 'hersin': '62530', 'annequin': '62149', 'vermelles': '62980', 'douvrin': '62138', 'mazingarbe': '62670',
  /* v6.54 : communes du parc Gamma complet */ 'barlin': '62620', 'auchel': '62260', 'maisnil': '62620', 'haisnes': '62138', 'cauchy': '62260', 'bethune': '62400', 'annezin': '62232', 'lozinghem': '62540', 'gosnay': '62199', 'labourse': '62113', 'noyelles': '62980', 'calonne': '62470', 'haillicourt': '62940', 'sailly': '62113', 'beuvry': '62660', 'violaines': '62138' };
var ST = [['tr', 'En travaux', '#ff3b3b'], ['vtp', 'VTS programmée', '#4cc9f0'], ['att', 'VTE faite – attente diag / analyse', '#ffb35c'], ['blq', 'Bloquant locataire', '#c77dff'], ['av', 'VTE à faire', '#6f7f9c'], ['fut', 'Programme à venir (Gamma, rien de démarré)', '#2c3e66'], ['vts', 'VTS faite / réceptionné', '#3ddc7a']];
var COL = {}; ST.forEach(function (s) { COL[s[0]] = s[2]; });
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var nz = function (s) { return String(s || '').toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); };
var eur = function (v) { return Math.round(+v || 0).toLocaleString('fr-FR') + ' €'; };
var auj = function () { try { return today(); } catch (e) { return new Date().toISOString().slice(0, 10); } };
var fr = function (d) { return d ? String(d).slice(0, 10).split('-').reverse().join('/') : ''; };
var lg = function (ug) { try { return log(ug) || {}; } catch (e) { return {}; } };
var num = function (v) { if (v === '' || v == null) return null; var n = +String(v).replace(/[\s€]/g, '').replace(',', '.'); return isNaN(n) ? null : n; };
var cpOf = function (v) { var n = nz(v).split(' ')[0]; return CP[n] || ''; };
var VILLES = { 'bruay la buissiere': 'Bruay-la-Buissière', 'marles les mines': 'Marles-les-Mines', 'noeux les mines': 'Nœux-les-Mines', 'hersin coupigny': 'Hersin-Coupigny', 'maisnil les ruitz': 'Maisnil-lès-Ruitz', 'cauchy a la tour': 'Cauchy-à-la-Tour', 'bethune': 'Béthune', 'noyelles les vermelles': 'Noyelles-lès-Vermelles', 'calonne ricouart': 'Calonne-Ricouart', 'sailly labourse': 'Sailly-Labourse' };
var commune = function (v) { var n = nz(v); if (/^bruay/.test(n)) return 'Bruay-la-Buissière'; if (/^marles/.test(n)) return 'Marles-les-Mines'; if (/^noeux/.test(n)) return 'Nœux-les-Mines'; if (/^hersin/.test(n)) return 'Hersin-Coupigny'; if (VILLES[n]) return VILLES[n]; var t = String(v || '').trim(); return /^[A-Z\s'-]+$/.test(t) ? t.toLowerCase().replace(/(^|[\s-])\S/g, function (c) { return c.toUpperCase(); }) : t; };
/* ---------- géocodage (cache local + partagé) ---------- */
var KC = 'evolud_geo_carte_v2', GEO = {};
try { GEO = JSON.parse(localStorage.getItem(KC) || '{}') || {}; } catch (e) { GEO = {}; }
Object.keys(PRE).forEach(function (k) { if (!GEO[k]) GEO[k] = { la: PRE[k][0], lo: PRE[k][1], n: PRE[k][2] || '' }; });
function geoPartage() { try { var m = DB.params.geoCMeta; m = m && !m.deleted && m.v; if (!m || !m.n) return; var s = ''; for (var i = 1; i <= m.n; i++) { var p = DB.params['geoC' + i]; if (!p || p.deleted || typeof p.v !== 'string') return; s += p.v; } var o = JSON.parse(s); Object.keys(o).forEach(function (k) { if (!GEO[k] || (GEO[k].ko && o[k].la)) GEO[k] = o[k]; }); } catch (e) { } }
function geoSave(partage) { try { localStorage.setItem(KC, JSON.stringify(GEO)); } catch (e) { } if (!partage) return; try { var s = JSON.stringify(GEO), n = 0; for (var i = 0; i < s.length; i += 28000) { n++; upsert('params', { id: 'geoC' + n, v: s.slice(i, i + 28000) }); } upsert('params', { id: 'geoCMeta', v: { n: n, le: Date.now(), nb: Object.keys(GEO).length } }); } catch (e) { } }
var keyOf = function (l) { return (l.a + '|' + l.v).toLowerCase(); };
function accepte(l, j) {
  var f = j && j.features && j.features[0]; if (!f) return { ko: 'introuvable' };
  var p = f.properties || {}, c = f.geometry.coordinates, cp = cpOf(l.v);
  if (p.score < 0.5) return { ko: 'score ' + Math.round(p.score * 100) + ' % : ' + p.label };
  if (cp && p.postcode && p.postcode !== cp) return { ko: 'autre commune : ' + p.label };
  return { la: +c[1].toFixed(6), lo: +c[0].toFixed(6), n: p.type === 'street' ? 'position = rue (numéro non trouvé)' : (p.score < 0.7 ? 'trouvé : ' + p.label : '') };
}
function geocode(l) {
  var a = l.a.replace(/^(\d+\s*[A-Za-z]?)\s+(?!rue|r\.|avenue|av\b|place|chemin|impasse|all|cit|bd|boulevard|route|sentier|square|r[ée]sid)/i, '$1 Rue ');
  var q = encodeURIComponent(a + ' ' + cpOf(l.v) + ' ' + l.v), U = ['https://data.geopf.fr/geocodage/search?limit=1&q=', 'https://api-adresse.data.gouv.fr/search/?limit=1&q='];
  var essai = function (i) { if (i >= U.length) return Promise.reject(new Error('réseau')); return fetch(U[i] + q).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) { return accepte(l, j); }).catch(function () { return essai(i + 1); }); };
  return essai(0);
}
/* ---------- données vivantes ---------- */
function dateVTE(ug, l, s) { try { var v = vteOf(ug); if (v && v.date && !v.deleted) return String(v.date).slice(0, 10); } catch (e) { } if (l.vte) return String(l.vte).slice(0, 10); if (s.vte) return s.vte; try { var X = typeof XLD !== 'undefined' ? XLD : window.EVO_XLD; var n = X && X.N && X.N[ug]; if (n && n[0]) return String(n[0]).slice(0, 10); } catch (e) { } return ''; }
function etat(ug, l, s, vte) {
  var g = (window.GAMMA || {})[ug] || {}, td = auj(), X = typeof XLD !== 'undefined' ? XLD : (window.EVO_XLD || {});
  if ((X.A || []).indexOf(ug) >= 0) return 'ann';
  var st = String(((X.D || {})[ug] || [])[0] || s.st || '');
  if (/^annul/i.test(st)) return 'ann';
  var vts = (g.vts || []).filter(Boolean).sort();
  if (vts.some(function (d) { return d <= td; }) || /VTS r[ée]alis/i.test(st)) return 'vts';
  if (vts.some(function (d) { return d > td; }) || /VTS programm/i.test(st)) return 'vtp';
  var tr = false; try { tr = window.EvoludDechets && EvoludDechets.statut(ug).t; } catch (e) { }
  if (tr || /travaux en cours/i.test(st)) return 'tr';
  if (/bloquant/i.test(st) || l.bq) return 'blq';
  if (vte && vte <= td) return 'att';
  return 'av';
}
function donnees() {
  try { if (window.mergeExtra) mergeExtra(); } catch (e) { }
  var U = {}, M = (window.EVOLUD_MT && EVOLUD_MT.ug) || {};
  (SEED.logements || []).forEach(function (s) { U[String(s.ug)] = 1; });
  Object.keys(window.GAMMA || {}).forEach(function (u) { if (/^\d{5,7}$/.test(u) && (typeof SEEDMAP === 'undefined' || SEEDMAP[u])) U[u] = 1; });
  var L = [];
  Object.keys(U).forEach(function (ug) {
    var l = lg(ug), s = (typeof SEEDMAP !== 'undefined' && SEEDMAP[ug]) || {}, a = String(l.a || s.a || '').trim(); if (!a) return;
    var vte = dateVTE(ug, l, s), st = etat(ug, l, s, vte); if (st === 'ann') return;
    var pr = Object.assign({}, s.pr || {}); try { var v = vteOf(ug); if (v && v.prest) Object.keys(v.prest).forEach(function (k) { pr[k] = v.prest[k]; }); } catch (e) { }
    var prs = Object.keys(pr).filter(function (k) { return pr[k] && !/annul|^non$/.test(pr[k]); });
    var r = null; try { r = window.EvoludDiag ? EvoludDiag.resOf(ug) : l.dga; } catch (e) { }
    var am = (r && r.am === 'OUI') ? 'amiante au diag' : String((s.dg && s.dg.am) || '').trim();
    var m = num((l.bdc || {}).tot); if (m === null) m = num((M[ug] || {}).m);
    var g = (window.GAMMA || {})[ug] || {}, vts = (g.vts || []).filter(Boolean).sort()[0] || s.vts || '';
    L.push({ ug: ug, a: a, v: commune(l.v || s.v), s: st, p: String(s.p || l.p || ''), vte: vte, vts: vts, pr: prs, am: am, m: m || 0 });
  });
  /* v6.54 : parc complet Gamma (export du 04/12/2026, module gall) : logements hors Évolud ajoutés avec leur statut Gamma */
  try { var GA = window.EVOLUD_GALL && EVOLUD_GALL.L; if (GA) { var vu = {}; L.forEach(function (x) { vu[x.ug] = x; });
    GA.forEach(function (r) { var ug = r[0], ph = [r[7], r[8], r[9], r[10]].map(function (x) { return String(x || ''); });
      if (vu[ug]) { if (!vu[ug].p && r[5]) vu[ug].p = String(r[5]); if (r[11]) vu[ug].sc = r[11]; return; }
      if (/annul/i.test(ph.join(' ')) || !r[1]) return;
      var st = /^ok/i.test(ph[3]) ? 'vts' : /\d{2}\/\d{2}\/\d{4}/.test(ph[2]) ? 'tr' : /^ok/i.test(ph[1]) ? 'att' : /^ok/i.test(ph[0]) ? 'av' : 'fut';
      L.push({ ug: ug, a: r[1], v: commune(r[2]), s: st, p: String(r[5] || ''), vte: '', vts: '', pr: [], am: '', m: 0, sc: r[11] || 0, gam: { cite: r[3], ant: r[4], cl: r[6], ph: ph } }); }); } } catch (e) { console.warn('parc Gamma', e); }
  return L;
}
/* ---------- écran ---------- */
var CARTE = null, G = { L: [], T: {}, curD: null, opt: null, heat: null };
function chargerLeaflet() {
  var js = function (src) { return new Promise(function (ok, ko) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { ko(new Error(src)); }; document.head.appendChild(s); }); };
  if (window.L && L.map) return (L.heatLayer ? Promise.resolve() : js('https://unpkg.com/leaflet.heat@0.2.0/dist/leaflet-heat.js').catch(function () { }));
  var c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(c);
  return js('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js').then(function () { return js('https://unpkg.com/leaflet.heat@0.2.0/dist/leaflet-heat.js').catch(function () { }); });
}
var CSS = '#dcx{--bg:#0b1426;--pn:#14223f;--mu:#8fa2c4;color:#e8edf6;background:var(--bg);border-radius:16px;overflow:hidden;margin:-4px 0 10px}' +
 '#dcx .hd{padding:14px 16px;background:linear-gradient(135deg,#0b1426,#1F3864)}#dcx h1{font-size:19px;margin:0}#dcx .sub{font-size:12px;color:var(--mu);margin-top:2px}' +
 '#dcx .kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:6px;margin-top:10px}#dcx .k{background:#ffffff10;border-radius:10px;padding:8px}#dcx .k b{display:block;font-size:19px}#dcx .k span{font-size:10.5px;color:var(--mu)}' +
 '#dcx .lay{display:grid;grid-template-columns:320px 1fr}#dcx .sd{padding:12px 14px;max-height:72vh;overflow:auto;border-right:1px solid #1c2d52}#dcx #dcM{height:72vh;background:var(--bg)}' +
 '@media(max-width:900px){#dcx .lay{grid-template-columns:1fr}#dcx #dcM{height:62vh;order:-1}#dcx .sd{max-height:none;border:0}}' +
 '#dcx h2{font-size:11px;text-transform:uppercase;letter-spacing:.07em;color:var(--mu);margin:14px 0 6px}#dcx .st{display:flex;align-items:center;gap:8px;padding:4px 6px;border-radius:7px;cursor:pointer;font-size:13px}#dcx .st:hover,#dcx .rw:hover{background:var(--pn)}#dcx .st b{margin-left:auto}' +
 '#dcx .dot{width:12px;height:12px;border-radius:50%;flex:none;display:inline-block}#dcx .tg{display:flex;align-items:center;gap:8px;padding:3px 0;font-size:13px}#dcx input[type=checkbox]{accent-color:#5b8def}' +
 '#dcx .rw{display:flex;justify-content:space-between;gap:6px;padding:5px 6px;border-radius:7px;cursor:pointer;font-size:12.5px}#dcx .bar{height:5px;border-radius:3px;margin-top:3px;display:flex;overflow:hidden;background:#1c2d52}' +
 '#dcx button{background:#5b8def;color:#fff;border:0;border-radius:8px;padding:7px 12px;font-weight:700}#dcx .gold{background:#ffd60a;color:#0b1426}#dcx .nt{font-size:11px;color:var(--mu);line-height:1.5}#dcx .pg{height:5px;background:#1c2d52;border-radius:3px;overflow:hidden;margin-top:6px}#dcx .pg div{height:100%;width:0;background:linear-gradient(90deg,#5b8def,#3ddc7a)}' +
 '#dcx .res td{padding:3px 6px;border-bottom:1px solid #1c2d52;font-size:12px}#dcx a{color:#9cc1ff}' +
 '.dcNuit{filter:invert(1) hue-rotate(185deg) brightness(.75) contrast(1.15) saturate(.5)}' +
 '@keyframes dcFlow{to{stroke-dashoffset:-40}}.dcFlow{stroke-dasharray:6 8;animation:dcFlow 1.4s linear infinite}' +
 '@keyframes dcGlow{0%,100%{box-shadow:0 0 0 3px #1d7a35,0 0 12px 4px #1d7a3599}50%{box-shadow:0 0 0 3px #1d7a35,0 0 30px 14px #3ddc7aaa}}' +
 '.dcBase{background:#1d7a35;color:#fff;border:3px solid #fff;border-radius:8px;font:800 11px system-ui;padding:4px 7px;white-space:nowrap;animation:dcGlow 2.4s infinite}' +
 '.dcStar{background:#ffd60a;color:#0b1426;border:3px solid #fff;border-radius:10px;font:900 11px system-ui;padding:4px 8px;white-space:nowrap;box-shadow:0 0 22px 8px #ffd60a88}' +
 '@keyframes dcPul{0%{transform:scale(1);opacity:.7}100%{transform:scale(1.9);opacity:0}}.dcDo{position:relative}.dcDo .rg{position:absolute;inset:0;border-radius:50%;border:3px solid #ff3b3b;animation:dcPul 2s ease-out infinite}';
function base() { try { var p = DB.params.siteDechets; var g = p && !p.deleted && p.v && p.v.geo; if (g && g.la) return { la: g.la, lo: g.lo, lab: g.lab || BASE0.lab }; } catch (e) { } return BASE0; }
function page() {
  try { if (!(typeof can === 'function' && can('conducteur', 'chef', 'direction'))) return go('#/home'); } catch (e) { }
  try { title('🛰️ Carte vivante des chantiers'); } catch (e) { }
  geoPartage();
  G.L = donnees(); G.T = {}; G.curD = null; G.opt = null;
  var app = document.getElementById('app'); if (!app) return;
  if (!document.getElementById('dcxCss')) { var st = document.createElement('style'); st.id = 'dcxCss'; st.textContent = CSS; document.head.appendChild(st); }
  var d0 = G.L.map(function (l) { return l.vte; }).filter(Boolean).sort()[0] || auj();
  app.innerHTML = '<div id="dcx"><div class="hd"><h1>🛰️ Chantiers & bases déchets — en direct</h1><div class="sub">' + (window.EVOLUD_GALL ? 'Parc complet Gamma (' + EVOLUD_GALL.L.length + ' logements, export du ' + fr(EVOLUD_GALL.genere) + ') + ' : '') + 'tous les logements Évolud · statuts recalculés à l\'ouverture (Gamma, VTE, VTS, planning) · ' + fr(auj()) + '</div>' +
    '<div class="kp"><div class="k"><b id="dkN"></b><span>logements affichés</span></div><div class="k"><b id="dkT" style="color:#ff6b6b"></b><span>en travaux</span></div><div class="k"><b id="dkV" style="color:#3ddc7a"></b><span>VTS faites</span></div><div class="k"><b id="dk10" style="color:#ffd60a">…</b><span>à ≤ <span class="dtv">10</span> min d\'une base</span></div><div class="k"><b id="dkM" style="color:#ffb35c"></b><span>commandes</span></div><div class="k"><b id="dkX"></b><span>non localisés</span></div></div>' +
    '<div class="nt" id="dgs" style="margin-top:8px"></div><div class="pg"><div id="dpg"></div></div></div>' +
    '<div class="lay"><div class="sd">' +
    '<h2>★ Base déchets complémentaire</h2><div class="tg">Temps max <input id="dSe" type="range" min="5" max="20" value="10" style="flex:1"><b><span class="dtv">10</span> min</b></div>' +
    '<button class="gold" id="dOpt">★ Recalculer</button> <span class="nt">sur les logements cochés ci-dessous</span><div id="dOR" class="nt" style="color:#cbd6ea;margin-top:6px">Calcul automatique après la localisation.</div>' +
    '<h2>Statuts</h2><div id="dSt"></div><h2>Programme</h2><div id="dPg"></div>' +
    '<h2>Affichage</h2><label class="tg"><input type="checkbox" id="dH" checked>Densité des travaux (chaleur)</label><label class="tg"><input type="checkbox" id="dR" checked>Flux logements → base la plus proche</label>' +
    '<h2>Film du chantier (date de VTE)</h2><div style="display:flex;gap:8px;align-items:center"><button id="dPl">▶ Lecture</button><span id="dTd" style="color:#ffb35c;font-weight:700">aujourd\'hui</span></div><input type="range" id="dTl" min="0" max="100" value="100" style="width:100%;accent-color:#ffb35c">' +
    '<h2>Rues (clic = zoom)</h2><div id="dRu"></div><h2>Non localisés</h2><div id="dNl" class="nt"></div>' +
    '<div class="nt" style="margin-top:12px">Cercles : taille = nombre de logements, couleurs = statuts, pulsation = chantiers en travaux. Temps de route OSRM sans trafic ni contrainte poids lourds. L\'étoile est le centre d\'une zone de recherche (~800 m), pas une parcelle. <a href="#/dechetsv1">Fiche du site de Bruay, flux de déchets et règles →</a></div>' +
    '</div><div id="dcM"></div></div></div>';
  var P = {}; G.L.forEach(function (l) { if (l.p) P[l.p] = 1; });
  document.getElementById('dSt').innerHTML = ST.map(function (s) { return '<label class="st"><input type="checkbox" class="dSf" value="' + s[0] + '"' + (s[0] === 'vts' ? '' : ' checked') + '><span class="dot" style="background:' + s[2] + '"></span>' + E(s[1]) + '<b id="dc_' + s[0] + '"></b></label>'; }).join('');
  document.getElementById('dPg').innerHTML = Object.keys(P).sort().map(function (p) { return '<label class="tg"><input type="checkbox" class="dPf" value="' + p + '" checked>Programme ' + E(p) + '</label>'; }).join('');
  var W0 = Date.parse(d0), W1 = Date.parse(auj());
  chargerLeaflet().then(function () { carte(W0, W1); }).catch(function () { document.getElementById('dcM').innerHTML = '<div style="padding:20px" class="nt">Fond de carte indisponible (réseau ou blocage du site unpkg.com). Les chiffres restent valables.</div>'; });
}
function carte(W0, W1) {
  var el = document.getElementById('dcM'); if (!el) return;
  if (CARTE) { try { CARTE.remove(); } catch (e) { } CARTE = null; }
  var LL = window.L, B = base(), $ = function (i) { return document.getElementById(i); };
  CARTE = LL.map(el, { zoomControl: true }).setView([B.la, B.lo], 12);
  var IGN = function (l) { return 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=' + l + '&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT='; };
  var F = { 'Nuit (plan IGN)': LL.tileLayer(IGN('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2') + 'image/png', { maxZoom: 19, attribution: '© IGN', className: 'dcNuit' }), 'Plan IGN': LL.tileLayer(IGN('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2') + 'image/png', { maxZoom: 19, attribution: '© IGN' }), 'Photo aérienne IGN': LL.tileLayer(IGN('ORTHOIMAGERY.ORTHOPHOTOS') + 'image/jpeg', { maxZoom: 19, attribution: '© IGN' }) };
  F['Nuit (plan IGN)'].addTo(CARTE); LL.control.layers(F, null, { position: 'topright' }).addTo(CARTE); LL.control.scale({ imperial: false }).addTo(CARTE);
  var gC = LL.layerGroup().addTo(CARTE), gR = LL.layerGroup().addTo(CARTE), gO = LL.layerGroup().addTo(CARTE);
  LL.marker([B.la, B.lo], { zIndexOffset: 2000, icon: LL.divIcon({ className: '', html: '<div class="dcBase">♻ BASE BRUAY</div>', iconSize: [0, 0], iconAnchor: [50, 14] }) }).addTo(CARTE).bindTooltip('<b>Base vie / déchets existante</b><br>' + E(B.lab));
  var seuil = function () { return +$('dSe').value; };
  var sel = function () {
    var S = [].map.call(document.querySelectorAll('.dSf:checked'), function (x) { return x.value; }), P = [].map.call(document.querySelectorAll('.dPf:checked'), function (x) { return x.value; });
    return G.L.filter(function (l) { return S.indexOf(l.s) >= 0 && (!l.p || P.indexOf(l.p) >= 0) && (!G.curD || (l.vte && Date.parse(l.vte) <= G.curD)); });
  };
  var gp = function (l) { var g = GEO[keyOf(l)]; return g && g.la ? g : null; };
  function donut(ls, r) {
    var n = ls.length, c = {}, a = 0, segs = '', R = r - 4, C = 2 * Math.PI * R; ls.forEach(function (l) { c[l.s] = (c[l.s] || 0) + 1; });
    ST.forEach(function (s) { var k = c[s[0]]; if (!k) return; var f = k / n; segs += '<circle r="' + R + '" cx="' + r + '" cy="' + r + '" fill="none" stroke="' + s[2] + '" stroke-width="8" stroke-dasharray="' + (f * C) + ' ' + C + '" stroke-dashoffset="' + (-a * C) + '" transform="rotate(-90 ' + r + ' ' + r + ')"/>'; a += f; });
    return '<div class="dcDo" style="width:' + 2 * r + 'px;height:' + 2 * r + 'px">' + (c.tr ? '<div class="rg"></div>' : '') + '<svg width="' + 2 * r + '" height="' + 2 * r + '"><circle r="' + (R - 4) + '" cx="' + r + '" cy="' + r + '" fill="#0b1426" fill-opacity=".85"/>' + segs + '<text x="' + r + '" y="' + (r + 4) + '" text-anchor="middle" font-size="' + Math.max(10, Math.min(15, r / 2)) + '" font-weight="800" fill="#fff">' + n + '</text></svg></div>';
  }
  function tip(l) { var t = G.T[l.ug], g = gp(l); return '<b>' + E(l.a + ', ' + l.v) + '</b><br>UG ' + E(l.ug) + (l.p ? ' · programme ' + E(l.p) : '') + '<br><span style="color:' + COL[l.s] + '">●</span> ' + E(ST.filter(function (s) { return s[0] === l.s; })[0][1]) + (l.vte ? '<br>VTE ' + fr(l.vte) : '') + (l.vts ? ' · VTS ' + fr(l.vts) : '') + (l.pr.length ? '<br>' + E(l.pr.join(', ')) : '') + (l.am ? '<br>☢️ <b style="color:#ff6b6b">' + E(l.am) + '</b>' : '') + (l.m ? '<br>Commande : <b>' + eur(l.m) + '</b>' : '') + (!l.m && l.sc ? '<br>Montant scénario Gamma : <b>' + eur(l.sc) + '</b>' : '') + (l.gam ? '<br><span style="color:#8fa2c4">Parc Gamma · ' + E(l.gam.cite || '') + ' · antenne ' + E(l.gam.ant || '') + (l.gam.cl ? ' · classe ' + E(l.gam.cl) : '') + '</span>' : '') + (t ? '<br>Route vers la base la plus proche : <b>' + Math.round(t) + ' min</b>' : '') + (g && g.n ? '<br><i>' + E(g.n) + '</i>' : ''); }
  function draw() {
    if (!$('dcM')) return;
    gC.clearLayers(); gR.clearLayers(); if (G.heat) { CARTE.removeLayer(G.heat); G.heat = null; }
    var S = sel(), Gs = S.filter(gp), z = CARTE.getZoom(), px = z >= 18 ? 1 : z >= 16 ? 26 : z >= 14 ? 40 : 56, cell = {};
    Gs.forEach(function (l) { var g = gp(l), p = CARTE.latLngToLayerPoint([g.la, g.lo]), k = Math.floor(p.x / px) + ':' + Math.floor(p.y / px); (cell[k] = cell[k] || []).push(l); });
    Object.keys(cell).forEach(function (k) {
      var ls = cell[k], n = ls.length, la = 0, lo = 0, c = {}; ls.forEach(function (l) { var g = gp(l); la += g.la; lo += g.lo; c[l.s] = (c[l.s] || 0) + 1; }); la /= n; lo /= n;
      var r = Math.round(Math.min(44, 11 + 6 * Math.sqrt(n)));
      var m = LL.marker([la, lo], { icon: LL.divIcon({ className: '', html: donut(ls, r), iconSize: [2 * r, 2 * r], iconAnchor: [r, r] }), zIndexOffset: (c.tr || 0) * 10 }).addTo(gC);
      m.bindTooltip(n === 1 ? tip(ls[0]) : '<b>' + n + ' logements</b><br>' + ST.filter(function (s) { return c[s[0]]; }).map(function (s) { return '<span style="color:' + s[2] + '">●</span> ' + E(s[1]) + ' : <b>' + c[s[0]] + '</b>'; }).join('<br>') + '<br>Commandes : <b>' + eur(ls.reduce(function (a, l) { return a + (l.m || 0); }, 0)) + '</b>' + (ls.some(function (l) { return l.am; }) ? '<br>☢️ ' + ls.filter(function (l) { return l.am; }).length + ' avec amiante' : '') + '<br><i>toucher = zoom</i>', { sticky: true, direction: 'top' });
      m.on('click', function () { CARTE.flyTo([la, lo], Math.min(19, z + 2)); });
    });
    var TR = Gs.filter(function (l) { return l.s === 'tr'; });
    if ($('dH').checked && LL.heatLayer && TR.length) G.heat = LL.heatLayer(TR.map(function (l) { var g = gp(l); return [g.la, g.lo, 1]; }), { radius: 36, blur: 28, maxZoom: 15, minOpacity: .3, gradient: { .2: '#3b82f6', .5: '#facc15', .85: '#ef4444' } }).addTo(CARTE);
    if ($('dR').checked && G.opt) Gs.forEach(function (l) { var g = gp(l), d = G.opt.aff[keyOf(l)]; if (!d) return; var to = d.b ? G.opt.c : B; LL.polyline([[g.la, g.lo], [to.la, to.lo]], { color: d.t > seuil() ? '#ff3b3b' : d.b ? '#ffd60a' : '#3ddc7a', weight: 1.2, opacity: .45, className: 'dcFlow', interactive: false }).addTo(gR); });
    $('dkN').textContent = S.length; $('dkX').textContent = S.length - Gs.length; $('dkT').textContent = G.L.filter(function (l) { return l.s === 'tr'; }).length; $('dkV').textContent = G.L.filter(function (l) { return l.s === 'vts'; }).length;
    $('dkM').textContent = eur(S.reduce(function (a, l) { return a + (l.m || 0); }, 0));
    [].forEach.call(document.querySelectorAll('.dtv'), function (e) { e.textContent = seuil(); });
    ST.forEach(function (s) { $('dc_' + s[0]).textContent = G.L.filter(function (l) { return l.s === s[0]; }).length; });
    if (G.opt) { var ok = 0, tt = 0; Gs.forEach(function (l) { var d = G.opt.aff[keyOf(l)]; if (d) { tt++; if (d.t <= seuil()) ok++; } }); $('dk10').textContent = tt ? Math.round(ok / tt * 100) + ' %' : '–'; }
    var R = {}; S.forEach(function (l) { var k = l.a.replace(/^\s*\S+\s+/, '') + '|' + l.v; (R[k] = R[k] || []).push(l); });
    var RL = Object.keys(R).map(function (k) { return [k, R[k]]; }).sort(function (a, b) { return b[1].length - a[1].length; }).slice(0, 40), mx = RL[0] ? RL[0][1].length : 1;
    $('dRu').innerHTML = RL.map(function (x, i) { var p = x[0].split('|'), c = {}; x[1].forEach(function (l) { c[l.s] = (c[l.s] || 0) + 1; }); return '<div class="rw" data-i="' + i + '"><div style="flex:1">' + E(p[0]) + ' <span style="color:#8fa2c4">· ' + E(p[1].replace('Bruay-la-Buissière', 'Bruay')) + '</span><div class="bar" style="width:' + (x[1].length / mx * 100) + '%">' + ST.filter(function (s) { return c[s[0]]; }).map(function (s) { return '<div style="flex:' + c[s[0]] + ';background:' + s[2] + '"></div>'; }).join('') + '</div></div><b>' + x[1].length + '</b></div>'; }).join('');
    [].forEach.call(document.querySelectorAll('#dRu .rw'), function (e) { e.onclick = function () { var g = RL[+e.dataset.i][1].filter(gp); if (g.length) CARTE.flyToBounds(LL.latLngBounds(g.map(function (l) { var p = gp(l); return [p.la, p.lo]; })).pad(.5), { maxZoom: 18 }); }; });
    var NL = S.filter(function (l) { var g = GEO[keyOf(l)]; return g && g.ko; });
    $('dNl').innerHTML = NL.length ? NL.map(function (l) { return E(l.a + ', ' + l.v) + ' <span style="color:#8fa2c4">(UG ' + E(l.ug) + ' – ' + E(GEO[keyOf(l)].ko) + ')</span>'; }).join('<br>') : 'Aucun.';
  }
  /* ---- base complémentaire ---- */
  function mat(src, dst) {
    var out = src.map(function () { return []; }), jobs = [];
    for (var i = 0; i < src.length; i += 20) for (var j = 0; j < dst.length; j += 60) jobs.push([i, j]);
    return jobs.reduce(function (pr, jb) { return pr.then(function () {
      var s = src.slice(jb[0], jb[0] + 20), d = dst.slice(jb[1], jb[1] + 60);
      var u = 'https://router.project-osrm.org/table/v1/driving/' + s.concat(d).map(function (p) { return p.lo.toFixed(5) + ',' + p.la.toFixed(5); }).join(';') + '?sources=' + s.map(function (x, k) { return k; }).join(';') + '&destinations=' + d.map(function (x, k) { return s.length + k; }).join(';') + '&annotations=duration';
      return fetch(u).then(function (r) { return r.json(); }).then(function (js) { if (js.code !== 'Ok') throw new Error(js.code); js.durations.forEach(function (row, a) { row.forEach(function (v, b) { out[jb[0] + a][jb[1] + b] = v == null ? 1e9 : v / 60; }); }); });
    }); }, Promise.resolve()).then(function () { return out; });
  }
  function optimiser() {
    var T = seuil(), R = $('dOR'), Ls = sel().filter(gp); if (!Ls.length) { R.textContent = 'Aucun logement coché.'; return; }
    var c = {}; Ls.forEach(function (l) { var g = gp(l), k = Math.round(g.la / .008) + ':' + Math.round(g.lo / .012); var o = c[k] = c[k] || { la: 0, lo: 0, w: 0, v: {}, ks: [] }; o.la += g.la; o.lo += g.lo; o.w++; o.v[l.v] = 1; o.ks.push(keyOf(l)); });
    var D = Object.keys(c).map(function (k) { var o = c[k]; return { la: o.la / o.w, lo: o.lo / o.w, w: o.w, v: Object.keys(o.v).join(', '), ks: o.ks }; });
    var la = D.map(function (d) { return d.la; }), lo = D.map(function (d) { return d.lo; }), bb = { a: Math.min.apply(0, la) - .01, b: Math.max.apply(0, la) + .01, c: Math.min.apply(0, lo) - .015, d: Math.max.apply(0, lo) + .015 }, C = [{ la: B.la, lo: B.lo }];
    for (var y = bb.a; y <= bb.b; y += .016) for (var x = bb.c; x <= bb.d; x += .024) C.push({ la: y, lo: x });
    var eva = function (rB, row) { var ok = 0, okB = 0, mx = 0, st = 0, sw = 0; D.forEach(function (d, i) { var t = Math.min(rB[i], row[i]); sw += d.w; st += t * d.w; mx = Math.max(mx, t); if (t <= T) ok += d.w; if (rB[i] <= T) okB += d.w; }); return { ok: ok, okB: okB, mx: mx, moy: st / sw, tot: sw }; };
    var tri = function (p, q) { return q.e.ok - p.e.ok || p.e.mx - q.e.mx || p.e.moy - q.e.moy; };
    R.textContent = '★ Passe 1 / 2 : ' + (C.length - 1) + ' emplacements testés…'; gO.clearLayers();
    mat(C, D).then(function (M) {
      var rB = M[0], sc = C.slice(1).map(function (c0, i) { return { c: c0, row: M[i + 1], e: eva(rB, M[i + 1]) }; }).sort(tri), b0 = sc[0].c, C2 = [];
      for (var yy = -2; yy <= 2; yy++) for (var xx = -2; xx <= 2; xx++) C2.push({ la: b0.la + yy * .004, lo: b0.lo + xx * .006 });
      R.textContent = '★ Passe 2 / 2 : affinage…';
      return mat(C2, D).then(function (M2) {
        var op = C2.map(function (c0, i) { return { c: c0, row: M2[i], e: eva(rB, M2[i]) }; }).concat([sc[0]]).sort(tri)[0], e = op.e, aff = {}, nB = [0, 0];
        D.forEach(function (d, i) { var b = op.row[i] < rB[i], t = Math.min(rB[i], op.row[i]); nB[b ? 1 : 0] += d.w; d.ks.forEach(function (k) { aff[k] = { b: b, t: t }; }); });
        G.opt = { c: op.c, aff: aff };
        Ls.forEach(function (l) { var d = aff[keyOf(l)]; if (d) G.T[l.ug] = d.t; });
        return fetch('https://data.geopf.fr/geocodage/reverse?limit=1&lon=' + op.c.lo + '&lat=' + op.c.la).then(function (r) { return r.json(); }).then(function (js) { return js.features[0].properties.label; }).catch(function () { return op.c.la.toFixed(5) + ', ' + op.c.lo.toFixed(5); }).then(function (adr) {
          LL.circle([op.c.la, op.c.lo], { radius: 800, color: '#ffd60a', weight: 2, dashArray: '6 6', fillOpacity: .06 }).addTo(gO);
          LL.marker([op.c.la, op.c.lo], { zIndexOffset: 3000, icon: LL.divIcon({ className: '', html: '<div class="dcStar">★ NOUVELLE BASE DÉCHETS</div>', iconSize: [0, 0], iconAnchor: [80, 14] }) }).bindTooltip('<b>Base déchets complémentaire (calculée)</b><br>près de : ' + E(adr) + '<br>Zone de recherche ≈ 800 m : foncier, urbanisme, accès PL, ICPE à vérifier').addTo(gO);
          var pc = function (x) { return Math.round(x / e.tot * 100) + ' %'; }, rest = D.filter(function (d, i) { return Math.min(rB[i], op.row[i]) > T; });
          var mB = Math.round(Math.max.apply(0, rB.filter(function (v) { return v < 1e8; }))), moyB = Math.round(D.reduce(function (s, d, i) { return s + rB[i] * d.w; }, 0) / e.tot);
          R.innerHTML = '<b style="color:#ffd60a">★ Nouvelle base : près de ' + E(adr) + '</b><table class="res" style="border-collapse:collapse;margin-top:6px"><tr><td></td><td><b>Bruay seule</b></td><td><b>Bruay + ★</b></td></tr><tr><td>Logts ≤ ' + T + ' min</td><td>' + e.okB + ' (' + pc(e.okB) + ')</td><td><b style="color:#3ddc7a">' + e.ok + ' (' + pc(e.ok) + ')</b></td></tr><tr><td>Temps max</td><td>' + mB + ' min</td><td>' + Math.round(e.mx) + ' min</td></tr><tr><td>Temps moyen</td><td>' + moyB + ' min</td><td>' + Math.round(e.moy) + ' min</td></tr></table>' +
            '<div style="margin-top:6px">' + nB[0] + ' logements vers Bruay (vert), ' + nB[1] + ' vers la nouvelle base (jaune).</div>' +
            (rest.length ? '<div style="color:#ff6b6b;margin-top:4px">' + (e.tot - e.ok) + ' logement(s) au-delà de ' + T + ' min (rouge) : ' + E(Array.from(new Set([].concat.apply([], rest.map(function (d) { return d.v.split(', '); })))).join(', ')) + '.</div>' : '<div style="color:#3ddc7a;margin-top:4px">✔ 100 % des logements cochés à ≤ ' + T + ' min d\'une base.</div>') +
            '<div class="nt" style="margin-top:4px">' + (C.length - 1) + ' + 25 emplacements testés, ' + D.length + ' secteurs pondérés par le nombre de logements, temps OSRM. Recalcul à chaque ouverture : la position suit l\'avancement (VTS faites exclues par défaut).</div>';
          try { upsert('params', { id: 'baseDechets2', v: { la: op.c.la, lo: op.c.lo, adr: adr, seuil: T, ok: e.ok, tot: e.tot, le: Date.now() } }); } catch (x2) { }
          draw();
        });
      });
    }).catch(function (x) { R.textContent = 'Calcul impossible (temps de route indisponibles : ' + (x && x.message) + '). Réessaie plus tard.'; });
  }
  /* ---- interactions ---- */
  [].forEach.call(document.querySelectorAll('.dSf,.dPf'), function (e) { e.onchange = function () { draw(); clearTimeout(G.to); G.to = setTimeout(optimiser, 700); }; });
  $('dH').onchange = draw; $('dR').onchange = draw; $('dSe').oninput = draw; $('dSe').onchange = optimiser; $('dOpt').onclick = optimiser;
  CARTE.on('zoomend', draw);
  var tl = $('dTl'), setT = function (v) { G.curD = v >= 100 ? null : W0 + (W1 - W0) * v / 100; $('dTd').textContent = v >= 100 ? 'aujourd\'hui' : 'VTE faites au ' + new Date(G.curD).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }); draw(); };
  tl.oninput = function () { setT(+tl.value); };
  $('dPl').onclick = function () { if (G.tm) { clearInterval(G.tm); G.tm = null; $('dPl').textContent = '▶ Lecture'; return; } if (+tl.value >= 100) tl.value = 0; $('dPl').textContent = '⏸ Pause'; G.tm = setInterval(function () { if (!$('dTl')) { clearInterval(G.tm); G.tm = null; return; } tl.value = Math.min(100, +tl.value + 1); setT(+tl.value); if (+tl.value >= 100) { clearInterval(G.tm); G.tm = null; $('dPl').textContent = '▶ Lecture'; } }, 140); };
  draw();
  var Gs0 = G.L.filter(gp); if (Gs0.length) CARTE.fitBounds(LL.latLngBounds(Gs0.map(function (l) { var g = gp(l); return [g.la, g.lo]; }).concat([[B.la, B.lo]])).pad(.05));
  /* ---- localisation des adresses manquantes ---- */
  var vus = {}, todo = G.L.filter(function (l) { var k = keyOf(l); if (GEO[k] || vus[k]) return false; vus[k] = 1; return true; }), fait = 0, err = 0, tot = todo.length, i = 0;
  var maj = function () { if (!$('dgs')) return; $('dgs').textContent = tot ? 'Localisation des adresses (IGN) : ' + fait + ' / ' + tot + (err ? ' · ' + err + ' erreur(s) réseau' : '') : 'Adresses déjà localisées (mémoire).'; $('dpg').style.width = (tot ? fait / tot * 100 : 100) + '%'; };
  maj();
  var w = function () { if (i >= todo.length || !$('dcM')) return Promise.resolve(); var l = todo[i++]; return geocode(l).then(function (r) { GEO[keyOf(l)] = r; }).catch(function () { err++; }).then(function () { fait++; if (fait % 30 === 0) { geoSave(false); maj(); } if (fait % 300 === 0) draw(); return w(); }); };
  Promise.all([w(), w(), w(), w(), w(), w(), w(), w()]).then(function () { if (!$('dcM')) return; geoSave(tot > 0); maj(); var Gs = G.L.filter(gp); if (tot && Gs.length) CARTE.fitBounds(LL.latLngBounds(Gs.map(function (l) { var g = gp(l); return [g.la, g.lo]; }).concat([[B.la, B.lo]])).pad(.05)); draw(); optimiser(); });
}
(window.EVX_READY || Promise.resolve()).then(function () {
  (function reg() { if (typeof routes === 'undefined') return setTimeout(reg, 300); routes.dechets = page; if (/^#\/dechets$/.test(location.hash) && typeof render === 'function') render(); })();
});
window.EvoludCarte = { donnees: donnees, GEO: function () { return GEO; }, page: page };
})();


/* Évolud – v6.51 · 📈 Graphiques vivants VTE / VTS / travaux (v1.0) · fait par Saïd OUFQIR
 * Demande de Saïd (04/12) : « tous ces graphes doivent être intégrés à l'appli, qu'ils bougent chaque jour en fonction des VTE,
 * des VTS et des travaux effectués ». Écran #/graphes, recalculé à chaque ouverture (et toutes les 5 min s'il reste ouvert).
 * Sources, par ordre de priorité (rien n'est inventé ; un montant estimé est toujours signalé) :
 *  - date VTE : planning Excel synchronisé (nouveau champ X.V, voir plus bas) → VTE saisie dans Évolud → planning (NEW) → relevé SEED ;
 *  - date VTS : planning Excel (X.D) → Gamma (dates VTS passées) → relevé SEED ;
 *  - MEXT : prestation MEXT renseignée dans le planning (« oui » fait ou « non » prévu), dans la VTE Évolud ou le relevé ;
 *  - montant : bon de commande Gamma (log.bdc.tot) → colonne « Montant Commande » du planning (nouveau champ X.M) → commandes validées (EVOLUD_MT)
 *    → v6.57 (demande d'Alexandre, 07/12) : PLUS AUCUNE ESTIMATION. Un logement sans montant est exclu de la moyenne et listé sous le graphe
 *      (l'estimation d'après les prestations sous-évaluait le bouquet d'environ 13 % : S49 9,3 k€ au lieu de 10,7 k€) ;
 *  - travaux : Gamma (dates début / fin) et planning (lots passés X.L) ; terminé = VTS.
 * Le planning Excel est enrichi à l'import (wrapper de xldFromBook) : X.V = date VTE de chaque logement, X.Y = prestations, X.M = montant commande.
 * Il faut donc ré-importer une fois le planning (bouton « 🔄 Synchroniser mon planning Excel ») pour avoir les 392 VTE à jour.
 * v6.58 : si l'import de l'appli n'a pas gardé les dates VTE, bouton « 📂 Charger le planning Excel » sur l'écran : lecture directe du .xlsx.
 *   Planning chargé = référence (comme pour Alexandre) : date VTE et MEXT du planning uniquement ; montants = bons de commande Gamma.
 */
(function () {
'use strict';
if (window.__evGraphes) return; window.__evGraphes = 1;
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var auj = function () { try { return today(); } catch (e) { return new Date().toISOString().slice(0, 10); } };
var lg = function (ug) { try { return log(ug) || {}; } catch (e) { return {}; } };
var num = function (v) { if (v === '' || v == null) return null; if (typeof v === 'number') return v; var n = +String(v).replace(/[\s€ ]/g, '').replace(',', '.'); return isNaN(n) ? null : n; };
var eu = function (v) { return Math.round(v).toLocaleString('fr-FR') + ' €'; };
var ke = function (v) { return (v / 1000).toFixed(1).replace('.', ',') + ' k€'; };
var isoW = function (d) { var t = new Date(d + 'T12:00:00Z'), j = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - j + 3); var y = t.getUTCFullYear(), f = new Date(Date.UTC(y, 0, 4)); return [y, 1 + Math.round(((t - f) / 864e5 - 3 + ((f.getUTCDay() + 6) % 7)) / 7)]; };
var lundi = function (d) { var t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - (t.getUTCDay() + 6) % 7); return t.toISOString().slice(0, 10); };
var addJ = function (d, n) { var t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
var XL0 = function () { return typeof XLD !== 'undefined' ? XLD : (window.EVO_XLD || {}); };
/* v6.58 : l'écran lit lui-même le planning Excel (bouton 📥) quand l'import de l'appli n'a pas gardé les dates VTE – fait par Saïd */
var KPL = 'evo_graph_planning_v1', PLC = null;
var PL = function () { if (PLC) return PLC; try { PLC = JSON.parse(localStorage.getItem(KPL) || 'null'); } catch (e) { PLC = null; } return PLC; };
/* v6.71 (fait par Saïd) : les 2 plannings chargés (bouton 📥 des Graphiques et import de l'appli) sont FUSIONNÉS au lieu de se remplacer :
   pour chaque logement, la date du planning le plus récent ; sinon celle de l'autre. Avant, selon le dernier chargé, l'accueil passait de 414 à 392 VTE. */
var XL = function () { var X = XL0(), p = PL(); if (!(p && p.V)) return X; if (!X.V || !Object.keys(X.V).length) { var o0 = Object.assign({}, X); o0.V = p.V; o0.Y = p.Y; o0.M = p.M; return o0; }
  var pNew = String(p.le || '') >= String((window.__xldSrc || {}).le || ''), o = Object.assign({}, X), m = function (a, b) { return Object.assign({}, a || {}, b || {}); };
  o.V = pNew ? m(X.V, p.V) : m(p.V, X.V); o.Y = pNew ? m(X.Y, p.Y) : m(p.Y, X.Y); o.M = pNew ? m(X.M, p.M) : m(p.M, X.M); return o; };
var PREST = ['PE', 'PORTE BS', 'PORTE FENETRE', 'MEXT', 'VELUX', 'Création trappes BP', 'Création trappes BS', 'Rampant escalier', 'Rampant comble', 'Dégagement', 'Plafond sdb', 'Détalonnage', 'GC', 'Plafond droit BS', 'Murs froids', 'Instal VMR', 'Instal VMC', 'Rempl VMC', 'Soufflage BP', 'Soufflage BS', 'Réfection plancher', 'Débarras des combles', 'Main courante escalier'];
var nzk = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, ''); };
var PK = {}; PREST.forEach(function (p) { PK[nzk(p)] = p; });
/* ---------- 1. planning Excel : garder aussi date VTE, prestations et montant de commande ---------- */
function enrichir(B, X) {
  try {
    var xS = function (v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); };
    var xsd = function (v) { if (typeof v === 'number' && v > 30000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10); var m = xS(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : (/^\d{4}-\d\d-\d\d/.test(xS(v)) ? xS(v).slice(0, 10) : ''); };
    var sh = function (re) { var k = Object.keys(B).filter(function (n) { return re.test(n); })[0]; return k ? B[k] : null; };
    var ID = sh(/infos\s*dossiers/i); X.V = {}; X.Y = {}; X.M = {};
    if (ID) {
      var hr = -1; ID.some(function (r, i) { if (r && r.some(function (v) { return nzk(v) === 'codeug'; })) { hr = i; return true; } return false; });
      if (hr >= 0) { var H = ID[hr].map(nzk), cU = H.indexOf('codeug'), cV = H.findIndex(function (h) { return h && h.indexOf('datevte') === 0; }), TC = [];
        H.forEach(function (h, i) { var k = Object.keys(PK).filter(function (p) { return h && h.indexOf(p) === 0; })[0]; if (k) TC.push([i, PK[k]]); });
        for (var r = hr + 1; r < ID.length; r++) { var R = ID[r]; if (!R) continue; var ug = xS(R[cU]).split('.')[0]; if (!/^\d{5,7}$/.test(ug)) continue;
          var v = xsd(R[cV]); if (v) X.V[ug] = v; var p = TC.filter(function (t) { var s = xS(R[t[0]]); return s && s !== '?'; }).map(function (t) { return t[1]; }); if (p.length) X.Y[ug] = p; } }
    }
    var CO = sh(/coordon/i);
    if (CO && CO[0]) { var h = CO[0].map(nzk), cu = h.indexOf('codeug'), cm = h.findIndex(function (x) { return x.indexOf('montantcommande') === 0; });
      if (cu >= 0 && cm >= 0) CO.slice(1).forEach(function (R) { if (!R) return; var ug = xS(R[cu]).split('.')[0], m = num(R[cm]); if (/^\d{5,7}$/.test(ug) && m > 0) X.M[ug] = m; }); }
  } catch (e) { console.warn('graphes : enrichissement planning', e); }
  return X;
}
(function brancher() {
  if (typeof window.xldFromBook !== 'function') return setTimeout(brancher, 600);
  if (window.xldFromBook.__g) return; var o = window.xldFromBook;
  window.xldFromBook = function (B) { return enrichir(B, o.apply(this, arguments)); }; window.xldFromBook.__g = 1;
})();
/* ---------- 2. données vivantes ---------- */
/* v6.85 (fait par Saïd) : une VTE est FAITE dès que le bon de commande est dans Gamma (rapporté par le bouton « 🔄 Gamma → Évolud »),
   même si le planning Excel ne l'a pas encore. Date de la VTE : étape « Visite d'entrée » terminée dans Gamma, sinon étape 6
   (validation de commande), sinon dernier RDV VTE passé, sinon aujourd'hui. Logement annulé dans Gamma = jamais compté. */
function vteGamma(g, td) {
  try { if (!g || !g.bdc) return ''; if (g.ph && g.ph.length && g.ph.every(function (p) { return /annul/i.test(p && p[0] || ''); })) return '';
    var et = (g.dos && g.dos.et) || [], pick = function (f) { return et.filter(function (x) { return x && x[3] && f(x); }).map(function (x) { return String(x[3]).slice(0, 10); }).sort()[0] || ''; };
    var d = pick(function (x) { return /visite\s+d.?entr/i.test(String(x[1]) + ' ' + String(x[2])); }) || pick(function (x) { return x[0] === 6; });
    if (!d) d = (g.vte || []).map(function (v) { return v && v.d; }).filter(function (x) { return x && x <= td; }).sort().pop() || '';
    if (!d && g.vteRdv && String(g.vteRdv).slice(0, 10) <= td) d = String(g.vteRdv).slice(0, 10);
    return d && d <= td ? d : td; } catch (e) { return ''; } }
function annule(ug) { var X = XL(); return (X.A || []).indexOf(ug) >= 0 || /^annul/i.test(((X.D || {})[ug] || [])[0] || ''); }
function donnees() {
  try { if (window.mergeExtra) mergeExtra(); } catch (e) { }
  var X = XL(), td = auj(), U = {}, MT = (window.EVOLUD_MT && EVOLUD_MT.ug) || {};
  (SEED.logements || []).forEach(function (s) { U[String(s.ug)] = 1; });
  ['V', 'D', 'N'].forEach(function (k) { Object.keys(X[k] || {}).forEach(function (u) { U[u] = 1; }); });
  try { var GG = window.GAMMA || {}; Object.keys(GG).forEach(function (u) { if (vteGamma(GG[u], td)) U[u] = 1; }); } catch (e) { }   /* v6.85 : logements avec bon de commande Gamma */
  var L = [];
  Object.keys(U).forEach(function (ug) {
    if (annule(ug)) return;
    var s = (typeof SEEDMAP !== 'undefined' && SEEDMAP[ug]) || {}, l = lg(ug), g = (window.GAMMA || {})[ug] || {}, v = null;
    try { v = vteOf(ug); } catch (e) { }
    var refV = X.V && Object.keys(X.V).length > 50;   // v6.58 : planning chargé = référence (comme le planning d'Alexandre) pour la date VTE et le MEXT
    var vte = refV ? ((X.V || {})[ug] || '') : ((X.V || {})[ug] || (v && !v.deleted && v.date ? String(v.date).slice(0, 10) : '') || ((X.N || {})[ug] || [])[0] || s.vte || '');
    var vts = ((X.D || {})[ug] || [])[1] || (g.vts || []).filter(function (d) { return d && d <= td; }).sort()[0] || s.vts || '';
    if (vte > td) vte = ''; if (vts > td) vts = '';
    var vtG = vte ? '' : vteGamma(g, td); if (vtG) vte = vtG;   /* v6.85 : bon de commande OK dans Gamma = VTE faite */
    var pr = {}; ((X.Y || {})[ug] || []).forEach(function (p) { pr[p] = 1; }); Object.keys(s.pr || {}).forEach(function (p) { if (s.pr[p] && !/annul/.test(s.pr[p])) pr[p] = 1; });
    if (v && v.prest && !(refV && (X.V || {})[ug])) Object.keys(v.prest).forEach(function (p) { if (/a_faire|dp|fait|oui/.test(v.prest[p])) pr[p] = 1; });
    if (refV && (X.V || {})[ug]) { pr = {}; ((X.Y || {})[ug] || []).forEach(function (p) { pr[p] = 1; }); }
    var m = num((l.bdc || {}).tot); if (!(m > 0)) m = (X.M || {})[ug] || num((MT[ug] || {}).m); if (!(m > 0)) m = null;
    var deb = String(g.deb || '').slice(0, 10), fin = String(g.fin || '').slice(0, 10), lots = (X.L || {})[ug] || {};
    var dl = Object.keys(lots).map(function (k) { return lots[k]; }).sort(); if (!deb && dl.length) deb = dl[0];
    L.push({ ug: ug, vte: vte, vteSrc: vtG ? 'gamma' : (vte ? 'planning/appli' : ''), vts: vts, pr: Object.keys(pr), mext: !!pr.MEXT, m: m, deb: deb && deb <= td ? deb : '', fin: fin, trv: /^travaux/i.test(((X.D || {})[ug] || [])[0] || '') });
  });
  /* chiffrage des logements sans commande : moindres carrés positifs (descente par coordonnées) sur les logements commandés */
  var A = L.filter(function (o) { return o.m && o.pr.length; }), P = PREST, coef = P.map(function () { return 0; });
  if (A.length >= 30) {
    var Xm = A.map(function (o) { return P.map(function (p) { return o.pr.indexOf(p) >= 0 ? 1 : 0; }); }), y = A.map(function (o) { return o.m; }), res = y.slice();
    for (var it = 0; it < 60; it++) P.forEach(function (p, j) { var nu = 0, de = 0; Xm.forEach(function (r, i) { if (r[j]) { nu += res[i] + coef[j]; de++; } }); if (!de) return; var nv = Math.max(0, nu / de); if (nv !== coef[j]) { var d = nv - coef[j]; Xm.forEach(function (r, i) { if (r[j]) res[i] -= d; }); coef[j] = nv; } });
    var mae = res.reduce(function (s, r) { return s + Math.abs(r); }, 0) / res.length;
  }
  L.forEach(function (o) { if (!o.m && A.length >= 30 && o.pr.length) { o.est = P.reduce(function (s, p, j) { return s + (o.pr.indexOf(p) >= 0 ? coef[j] : 0); }, 0); if (!(o.est > 0)) o.est = null; } });
  return { L: L, mae: mae || 0, nCmd: A.length };
}
/* ---------- 3. dessin SVG ---------- */
var COLM = function (p) { var c = [[0, [246, 195, 139]], [.35, [232, 137, 43]], [.7, [192, 57, 43]], [1, [123, 29, 29]]], i = 1; while (i < c.length - 1 && p > c[i][0]) i++; var a = c[i - 1], b = c[i], t = Math.max(0, Math.min(1, (p - a[0]) / (b[0] - a[0]))); return 'rgb(' + a[1].map(function (v, k) { return Math.round(v + (b[1][k] - v) * t); }).join(',') + ')'; };
function semaines(d0, td) { var W = [], d = lundi(d0); while (d <= td) { W.push(d); d = addJ(d, 7); } return W; }
function graphe(o) {
  var W = o.W, n = o.n, w = 1100, h = 470, x0 = 54, x1 = w - (o.mext ? 60 : 20), y0 = 70, y1 = h - 66, bw = (x1 - x0) / W.length, mx = Math.max.apply(0, n.concat([1])) * 1.35;
  var X = function (i) { return x0 + bw * (i + .5); }, Y = function (v) { return y1 - (v / mx) * (y1 - y0); }, s = '';
  var tot = n.reduce(function (a, b) { return a + b; }, 0), moy = tot / W.length;
  for (var g = 0; g <= 4; g++) { var gv = Math.round(mx / 4 * g); s += '<line x1="' + x0 + '" x2="' + x1 + '" y1="' + Y(gv) + '" y2="' + Y(gv) + '" stroke="#e6e9ef"/><text x="' + (x0 - 6) + '" y="' + (Y(gv) + 4) + '" font-size="11" text-anchor="end" fill="#667">' + gv + '</text>'; }
  var s2 = '';
  if (o.mext) { var xs = [], bwk = 2.6, ks = function (t) { var a = 0, b = 0; n.forEach(function (c, i) { var k = c * Math.exp(-.5 * Math.pow((i - t) / bwk, 2)); a += k * (c ? o.me[i] / c : 0); b += k; }); return b ? 100 * a / b : null; };
    for (var t = 0; t <= W.length - 1; t += .1) xs.push([t, ks(t)]);
    var Yp = function (p) { return y1 - p / 130 * (y1 - y0); }, pts = xs.filter(function (p) { return p[1] != null; }).map(function (p) { return (x0 + bw * (p[0] + .5)).toFixed(1) + ',' + Yp(p[1]).toFixed(1); });
    if (pts.length) { s += '<polygon points="' + (x0 + bw * .5) + ',' + y1 + ' ' + pts.join(' ') + ' ' + (x0 + bw * (W.length - .5)) + ',' + y1 + '" fill="#c0392b" fill-opacity=".08"/>';
      s += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#c0392b" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>';
      var a0 = ks(0), a1 = ks(W.length - 1);
      s2 += '<g font-size="12" font-weight="700" fill="#c0392b"><rect x="' + (X(0) + 6) + '" y="' + (Yp(a0) - 34) + '" width="122" height="20" rx="5" fill="#fff" stroke="#c0392b"/><text x="' + (X(0) + 12) + '" y="' + (Yp(a0) - 20) + '">≈ ' + Math.round(a0) + ' % de MEXT</text>';
      s2 += '<rect x="' + (X(W.length - 1) - 128) + '" y="' + (Yp(a1) - 34) + '" width="122" height="20" rx="5" fill="#fff" stroke="#c0392b"/><text x="' + (X(W.length - 1) - 122) + '" y="' + (Yp(a1) - 20) + '">≈ ' + Math.round(a1) + ' % de MEXT</text></g>';
      for (var q = 0; q <= 100; q += 25) s += '<text x="' + (x1 + 6) + '" y="' + (Yp(q) + 4) + '" font-size="11" fill="#c0392b">' + q + ' %</text>'; } }
  W.forEach(function (d, i) {
    var c = n[i], bx = X(i) - bw * .36, bwid = bw * .72;
    if (c) { s += '<rect x="' + bx + '" y="' + Y(c) + '" width="' + bwid + '" height="' + (y1 - Y(c)) + '" fill="' + (o.mext ? '#dfe4ec' : o.col) + '" stroke="#9aa3b2" stroke-width=".6"><title>S' + isoW(d)[1] + ' (' + d.split('-').reverse().slice(0, 2).join('/') + ') : ' + c + ' ' + o.nom + (o.mext ? ', dont ' + o.me[i] + ' avec MEXT' : '') + (o.bq[i] ? ', bouquet moyen ' + eu(o.bq[i]) + (o.es[i] ? ' (dont logements chiffrés d\'après la VTE)' : '') : '') + '</title></rect>';
      if (o.mext && o.me[i]) { var p = o.me[i] / c; s += '<rect x="' + bx + '" y="' + Y(o.me[i]) + '" width="' + bwid + '" height="' + (y1 - Y(o.me[i])) + '" fill="' + COLM(p) + '" stroke="#9aa3b2" stroke-width=".6"/>';
        if (y1 - Y(o.me[i]) > 26) s += '<text transform="translate(' + X(i) + ',' + ((Y(o.me[i]) + y1) / 2) + ') rotate(-90)" text-anchor="middle" dy="4" font-size="10" font-weight="700" fill="' + (p > .45 ? '#fff' : '#5a2b00') + '">' + Math.round(p * 100) + '%</text>'; }
      s += '<text transform="translate(' + (X(i) + 3) + ',' + (Y(c) - 5) + ') rotate(-90)" font-size="10" font-weight="700" fill="#1F3864">' + (o.bq[i] ? ke(o.bq[i]) : '–') + '</text>'; }
    if (W.length <= 40 || i % 2 === 0) s += '<text x="' + X(i) + '" y="' + (y1 + 16) + '" font-size="10" text-anchor="middle" fill="#445">S' + isoW(d)[1] + '</text><text x="' + X(i) + '" y="' + (y1 + 28) + '" font-size="9" text-anchor="middle" fill="#889">' + d.slice(8, 10) + '/' + d.slice(5, 7) + '</text>';
  });
  if (o.moy !== false) s += '<line x1="' + x0 + '" x2="' + x1 + '" y1="' + Y(moy) + '" y2="' + Y(moy) + '" stroke="#2F5597" stroke-width="2" stroke-dasharray="7 5"/><text x="' + (x0 + 6) + '" y="' + (Y(moy) - 6) + '" font-size="12" font-weight="700" fill="#2F5597">Moyenne : ' + moy.toFixed(1).replace('.', ',') + ' ' + o.nom + '/semaine</text>';
  s += '<line x1="' + x0 + '" x2="' + x1 + '" y1="' + y1 + '" y2="' + y1 + '" stroke="#556"/>' + s2;
  var leg = '<g font-size="12" fill="#334">' + (o.mext ? '<rect x="' + x0 + '" y="36" width="14" height="12" fill="#dfe4ec" stroke="#9aa3b2"/><text x="' + (x0 + 20) + '" y="46">' + o.nom + ' sans MEXT</text><rect x="' + (x0 + 140) + '" y="36" width="14" height="12" fill="' + COLM(.6) + '"/><text x="' + (x0 + 160) + '" y="46">avec MEXT (couleur = % de la semaine)</text><line x1="' + (x0 + 420) + '" x2="' + (x0 + 450) + '" y1="42" y2="42" stroke="#c0392b" stroke-width="3"/><text x="' + (x0 + 456) + '" y="46">tendance % MEXT (lissée)</text>' : '<rect x="' + x0 + '" y="36" width="14" height="12" fill="' + o.col + '"/><text x="' + (x0 + 20) + '" y="46">' + (o.leg || (o.nom + ' réalisées par semaine')) + '</text>') + '<text x="' + x1 + '" y="46" text-anchor="end" fill="#1F3864" font-weight="700">au-dessus des barres : bouquet moyen de la semaine</text></g>';
  return '<svg class="grSvg" viewBox="0 0 ' + w + ' ' + h + '" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,Segoe UI,Arial" style="background:#fff;border-radius:12px"><text x="' + x0 + '" y="24" font-size="18" font-weight="800" fill="#1F3864">' + E(o.titre) + '</text>' + leg + s + '</svg>';
}
function serie(L, key, td) {
  var Ls = L.filter(function (o) { return o[key]; }); if (!Ls.length) return null;
  var d0 = Ls.map(function (o) { return o[key]; }).sort()[0], W = semaines(d0, td), idx = {}; W.forEach(function (d, i) { idx[d] = i; });
  var n = W.map(function () { return 0; }), me = n.slice(), sm = n.slice(), sn = n.slice(), es = n.slice(), tot = 0, cmd = 0, nC = 0, nE = 0, est = 0;
  Ls.forEach(function (o) { var i = idx[lundi(o[key])]; if (i == null) return; n[i]++; if (o.mext) me[i]++; var v = o.m; if (v) { sm[i] += v; sn[i]++; } if (o.m) { cmd += o.m; nC++; } else { nE++; } });   // v6.57 : plus aucune estimation, logement sans BdC exclu de la moyenne – fait par Saïd
  return { W: W, n: n, me: me, bq: sm.map(function (v, i) { return sn[i] ? v / sn[i] : null; }), es: es, tot: Ls.length, cmd: cmd, nC: nC, est: est, nE: nE };
}
/* ---------- 4. écran ---------- */
var TIMER = null;
function page() {
  try { title('📈 Graphiques VTE / VTS'); } catch (e) { }
  var app = document.getElementById('app'); if (!app) return;
  var D = donnees(), L = D.L, td = auj(), A = serie(L, 'vte', td), B = serie(L, 'vts', td), X = XL();
  var trW = A ? A.W : semaines(addJ(td, -180), td), enc = trW.map(function (d, i) { var plus = i === trW.length - 1 ? L.filter(function (o) { return o.trv && !o.deb && !o.vts; }).length : 0; return plus + (function () { var f = addJ(d, 6); return L.filter(function (o) { return o.deb && o.deb <= f && (!o.vts || o.vts >= d) && (!o.fin || o.fin >= d || !o.vts); }).length; })(); }), finis = B ? B.n : [];
  var bqA = A && A.nC ? A.cmd / A.nC : 0, bqB = B && B.nC ? B.cmd / B.nC : 0;   // v6.57 : moyenne sur les seuls logements avec bon de commande
  var majX = (window.__xldSrc && window.__xldSrc.le) ? new Date(window.__xldSrc.le).toLocaleDateString('fr-FR') : '–', sansV = !X.V;
  var h = '<div class="card" style="background:linear-gradient(135deg,#1F3864,#2F5597);color:#fff;border:0"><div style="font-size:20px;font-weight:800">📈 Graphiques vivants – au ' + td.split('-').reverse().join('/') + '</div><div class="small" style="opacity:.85">Recalculés à chaque ouverture depuis le planning Excel (importé le ' + majX + '), les VTE et VTS d\'Évolud et Gamma.</div>' +
    '<div class="kpis" style="margin-top:10px"><div class="kpi"><div class="v">' + (A ? A.tot : 0) + '</div><div class="l">VTE réalisées</div></div><div class="kpi"><div class="v">' + (B ? B.tot : 0) + '</div><div class="l">VTS réalisées</div></div><div class="kpi o"><div class="v">' + (bqA ? eu(bqA) : '–') + '</div><div class="l">bouquet moyen VTE HT (' + (A ? A.nC : 0) + ' logts chiffrés)</div></div><div class="kpi"><div class="v">' + (enc.length ? enc[enc.length - 1] : 0) + '</div><div class="l">logements en travaux cette semaine</div></div></div>' +
    (sansV ? '<div class="small" style="margin-top:8px;background:#fff3;padding:6px 8px;border-radius:8px">⚠️ Dates VTE du planning absentes : touche « 📂 Charger le planning Excel » ci-dessous et choisis le dernier planning.</div>' : '') +
    '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap"><button class="btn sm" id="grPng" style="background:#e8892b;border:0">📥 Télécharger les graphiques (PNG)</button><button class="btn sm" id="grPl" style="background:#fff;color:#1F3864;border:0">📂 Charger le planning Excel</button><input type="file" id="grPlF" accept=".xlsx" style="display:none"></div>' + (PL() && PL().V ? '<div class="small" style="margin-top:6px;opacity:.85">Planning lu par les graphiques : ' + E(PL().nom || '') + ' · ' + Object.keys(PL().V).length + ' dates VTE · chargé le ' + new Date(PL().le).toLocaleString('fr-FR') + '</div>' : '') + '</div>';
  if (A) h += '<div class="card">' + graphe({ titre: A.tot + ' VTE réalisées au ' + td.split('-').reverse().join('/') + ' · bouquet moyen ' + eu(bqA) + ' HT / logement · ' + A.nC + ' logts chiffrés', nom: 'VTE', W: A.W, n: A.n, me: A.me, bq: A.bq, es: A.es, mext: true }) +
    '<div class="small mut" style="margin-top:6px">Bouquet HT : ' + A.nC + ' logements avec bon de commande Gamma ou commande validée (' + eu(A.cmd) + ')' + (A.nE ? ' · ' + A.nE + ' logement(s) sans bon de commande exclus de la moyenne (aucune estimation) : ' + L.filter(function (o) { return o.vte && !o.m; }).map(function (o) { return o.ug; }).join(', ') : '') + '. MEXT = prestation MEXT faite ou prévue.</div></div>';
  if (B) h += '<div class="card">' + graphe({ titre: B.tot + ' VTS réalisées au ' + td.split('-').reverse().join('/') + ' · bouquet moyen ' + eu(bqB) + ' / logement', nom: 'VTS', W: B.W, n: B.n, me: B.me, bq: B.bq, es: B.es, mext: false, col: '#9fcfac' }) + '</div>';
  h += '<div class="card">' + graphe({ titre: 'Logements en travaux par semaine (au ' + td.split('-').reverse().join('/') + ')', nom: 'logts', W: trW, n: enc, me: [], bq: trW.map(function () { return null; }), es: [], mext: false, col: '#f2b77a', moy: false, leg: 'logements en travaux pendant la semaine' }).replace(/au-dessus des barres : bouquet moyen de la semaine/, 'travaux démarrés, VTS pas encore faite').replace(/>–</g, '><') + '<div class="small mut">En travaux = début de travaux (Gamma ou premier lot passé du planning) atteint et VTS pas encore faite.</div></div>';
  app.innerHTML = h;
  var bt = document.getElementById('grPng'); if (bt) bt.onclick = telecharger;
  var bp = document.getElementById('grPl'), fi = document.getElementById('grPlF'); if (bp && fi) { bp.onclick = function () { fi.click(); }; fi.onchange = function () { var f = fi.files && fi.files[0]; if (f) chargerPlanning(f); }; }
  clearInterval(TIMER); TIMER = setInterval(function () { if (/^#\/graphes/.test(location.hash)) page(); else clearInterval(TIMER); }, 300000);
}
/* v6.58 : lecture directe du planning .xlsx (zip + XML), sans dépendre de l'import de l'appli – fait par Saïd */
function lireXlsx(buf) {
  var u8 = new Uint8Array(buf), dv = new DataView(buf), td = new TextDecoder('utf-8'), e = -1;
  for (var i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) return Promise.reject(new Error('fichier non reconnu (pas un .xlsx)'));
  var n = dv.getUint16(e + 10, true), p = dv.getUint32(e + 16, true), F = {};
  for (var k = 0; k < n; k++) { var cm = dv.getUint16(p + 10, true), cs = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    F[td.decode(u8.subarray(p + 46, p + 46 + nl))] = { cm: cm, cs: cs, lo: lo }; p += 46 + nl + xl + cl; }
  var lire = function (nom) { var f = F[nom]; if (!f) return Promise.resolve(''); var ln = dv.getUint16(f.lo + 26, true), lx = dv.getUint16(f.lo + 28, true), d = u8.subarray(f.lo + 30 + ln + lx, f.lo + 30 + ln + lx + f.cs);
    if (f.cm === 0) return Promise.resolve(td.decode(d));
    return new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); };
  var xml = function (t) { return new DOMParser().parseFromString(t, 'application/xml'); };
  var tags = function (n, t) { return n.getElementsByTagNameNS('*', t); };
  return Promise.all([lire('xl/workbook.xml'), lire('xl/_rels/workbook.xml.rels'), lire('xl/sharedStrings.xml')]).then(function (r) {
    var wb = xml(r[0]), rel = xml(r[1]), SS = [], RL = {}, B = {};
    if (r[2]) [].forEach.call(tags(xml(r[2]), 'si'), function (si) { SS.push([].map.call(tags(si, 't'), function (t) { return t.textContent; }).join('')); });
    [].forEach.call(tags(rel, 'Relationship'), function (x) { RL[x.getAttribute('Id')] = x.getAttribute('Target'); });
    var S = [].map.call(tags(wb, 'sheet'), function (x) { var id = x.getAttribute('r:id') || x.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'), t = RL[id] || ''; return [x.getAttribute('name'), t.replace(/^\/?(xl\/)?/, 'xl/')]; })
      .filter(function (x) { return /infos\s*dossiers|coordon/i.test(x[0]); });
    return Promise.all(S.map(function (x) { return lire(x[1]); })).then(function (T) {
      T.forEach(function (t, j) { var R = []; [].forEach.call(tags(xml(t), 'row'), function (row) { var ri = +row.getAttribute('r') - 1, a = [];
          [].forEach.call(tags(row, 'c'), function (c) { var ref = c.getAttribute('r') || '', col = 0; ref.replace(/^[A-Z]+/, function (l) { for (var q = 0; q < l.length; q++) col = col * 26 + l.charCodeAt(q) - 64; return l; }); col--;
            var ty = c.getAttribute('t'), vn = tags(c, 'v')[0], v = vn ? vn.textContent : null;
            if (ty === 's') v = SS[+v]; else if (ty === 'inlineStr') v = [].map.call(tags(c, 't'), function (x) { return x.textContent; }).join(''); else if (ty !== 'str' && ty !== 'e' && ty !== 'b' && v != null && v !== '' && !isNaN(+v)) v = +v;
            if (col >= 0) a[col] = v; });
          R[ri] = a; });
        B[S[j][0]] = R; });
      return B; }); });
}
/* v6.68 (fait par Saïd) : le planning lu ici (bouton 📥 de l'écran Graphiques) est PARTAGÉ par le serveur avec tous les appareils.
   Avant, il restait sur l'appareil qui l'avait chargé → l'accueil comptait 414 VTE sur le PC et 392 sur le téléphone. */
var plMeta = function () { try { var m = (DB.params || {}).xlgMeta; return m && !m.deleted && m.v ? m.v : null; } catch (e) { return null; } };
function plPush() { try { if (typeof ME === 'undefined' || !ME || typeof upsert !== 'function') return; var o = PL(); if (!o || !o.V || !o.le) return; var m = plMeta(); if (m && String(m.le) >= String(o.le)) return;
  var st = JSON.stringify({ V: o.V, Y: o.Y, M: o.M, nom: o.nom, le: o.le, par: (ME && ME.nom) || '' }), SZ = 30000, n = Math.ceil(st.length / SZ);
  for (var i = 0; i < n; i++) upsert('params', { id: 'xlgD' + (i + 1), v: st.slice(i * SZ, (i + 1) * SZ) }, true);
  upsert('params', { id: 'xlgMeta', v: { le: o.le, nom: o.nom, par: (ME && ME.nom) || '', n: n } });
  try { if (typeof sync === 'function') sync(); } catch (e) { } } catch (e) { console.warn('plPush', e); } }
var plVu = '';
function plPull() { try { var m = plMeta(); if (!m || !m.n || plVu === m.le) return; var o = PL(); if (o && String(o.le || '') >= String(m.le)) { plVu = m.le; return; }
  var st = ''; for (var i = 1; i <= m.n; i++) { var r = (DB.params || {})['xlgD' + i]; if (!r || r.deleted || typeof r.v !== 'string') return; st += r.v; }
  var d = JSON.parse(st); if (!d || !d.V) return; plVu = m.le; PLC = d; try { localStorage.setItem(KPL, st); } catch (e) { }
  try { toast('📊 Planning partagé reçu : ' + (d.nom || '') + (d.par ? ' (chargé par ' + d.par + ')' : '')); } catch (e) { }
  try { if (typeof render === 'function') setTimeout(render, 300); } catch (e) { } } catch (e) { console.warn('plPull', e); } }
setTimeout(function () { plPull(); plPush(); }, 3000); setInterval(function () { plPull(); plPush(); }, 8000);
/* v6.72 : contrôle visible dans Plus – quel planning a cet appareil (à comparer PC / téléphone) + reprise forcée du planning du serveur */
function plInfo() { var X = XL0(), p = PL(), m = plMeta(), n = function (o) { return o ? Object.keys(o).length : 0; }, f = function (d) { return d ? String(d).slice(0, 16).replace('T', ' ') : '—'; };
  var vte = 0; try { vte = donnees().L.filter(function (o) { return o.vte; }).length; } catch (e) { }
  return '<div id="v672" class="card small" style="margin-top:10px"><b>📊 Planning de cet appareil</b> · VTE comptées : <b>' + vte + '</b><br>Graphiques : ' + n(p && p.V) + ' dates (' + ((p && p.nom) || '—') + ', ' + f(p && p.le) + ')<br>Import appli : ' + n(X.V) + ' dates (' + (((window.__xldSrc || {}).nom) || 'intégré') + ', ' + f((window.__xldSrc || {}).le) + ')<br>Serveur : ' + (m ? (m.nom || '') + ', ' + f(m.le) + ' (par ' + (m.par || '?') + ')' : 'rien') + '<br><button class="btn sm sec" id="v672b" style="margin-top:6px">🔁 Reprendre le planning du serveur</button></div>'; }
function plPlus() { try { if (!/^#\/plus/.test(location.hash || '')) return; var a = document.getElementById('app'); if (!a || document.getElementById('v672')) return; a.insertAdjacentHTML('beforeend', plInfo());
  document.getElementById('v672b').onclick = function () { if (!plMeta()) { try { toast('Aucun planning sur le serveur : charge-le depuis l\'écran Graphiques (📥)'); } catch (e) { } return; } try { localStorage.removeItem(KPL); } catch (e) { } PLC = null; plVu = ''; plPull(); setTimeout(function () { try { var x = document.getElementById('v672'); if (x) x.remove(); plPlus(); toast('Planning repris du serveur'); } catch (e) { } }, 800); }; } catch (e) { } }
window.addEventListener('hashchange', function () { setTimeout(plPlus, 600); }); setInterval(plPlus, 2000);
setTimeout(function () { try { if (typeof routes !== 'undefined' && routes.plus && !routes.plus.__v672) { var pl0 = routes.plus; routes.plus = function () { var o = pl0.apply(this, arguments); try { var x = document.getElementById('v672'); if (x) x.remove(); plPlus(); } catch (e) { } return o; }; routes.plus.__v672 = 1; } } catch (e) { } }, 1500);
function chargerPlanning(f) {
  var dit = function (m) { try { toast(m); } catch (e) { alert(m); } };
  if (typeof DecompressionStream === 'undefined') return dit('Ce téléphone est trop ancien pour lire le fichier ici : charge-le depuis le PC.');
  dit('📂 Lecture du planning…');
  f.arrayBuffer().then(lireXlsx).then(function (B) {
    var X = enrichir(B, {}), n = Object.keys(X.V || {}).length;
    if (n < 50) throw new Error('onglet « Infos Dossiers » ou colonne « Date VTE » introuvable (' + n + ' dates)');
    var o = { V: X.V, Y: X.Y, M: X.M, nom: f.name, le: new Date().toISOString() }; PLC = o;
    try { localStorage.setItem(KPL, JSON.stringify(o)); } catch (e) { dit('Planning gardé jusqu\'à la fermeture de l\'appli seulement (mémoire pleine)'); }
    dit('✅ Planning lu : ' + n + ' dates VTE – partagé avec tous les appareils'); plPush(); page();
  }).catch(function (e) { console.warn('graphes : lecture planning', e); dit('Lecture impossible : ' + (e && e.message || e)); });
}
function telecharger() {
  [].forEach.call(document.querySelectorAll('.grSvg'), function (svg, i) {
    var s = new XMLSerializer().serializeToString(svg), img = new Image(), c = document.createElement('canvas'); c.width = 2200; c.height = 940;
    img.onload = function () { var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(function (b) { var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = ['Graphique_VTE', 'Graphique_VTS', 'Graphique_travaux'][i] + '_' + auj() + '.png'; document.body.appendChild(a); a.click(); setTimeout(function () { a.remove(); }, 500); }, 'image/png'); };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
  });
}
(window.EVX_READY || Promise.resolve()).then(function () {
  (function reg() { if (typeof routes === 'undefined') return setTimeout(reg, 300); routes.graphes = page; if (/^#\/graphes/.test(location.hash) && typeof render === 'function') render(); })();
  try { if (window.ACTIONS && ACTIONS.unshift) ACTIONS.unshift(['📈 Graphiques VTE / VTS', '#/graphes', '📈']); } catch (e) { }
  (function grp() { var O = window.EvoludOptions; if (!O || !O.GROUPES) return setTimeout(grp, 500); if (O.GROUPES.__gr) return; O.GROUPES.__gr = 1;
    var g = O.GROUPES.filter(function (x) { return /Pilotage/.test(x[0]); })[0] || O.GROUPES[0]; g[1].unshift(['#/graphes', '📈', 'Graphiques VTE / VTS', 'vivants, mis à jour chaque jour']); })();
});
window.EvoludGraphes = { donnees: donnees, enrichir: enrichir, serie: serie };
})();



/* Évolud – v6.52 · 🚆 Planification (logiciel sur mesure intégré) · conçu et développé par Saïd OUFQIR
 * Demande de Saïd (04/12) : intégrer le module « EVOLUD Planification » (moteur sous contraintes, chemin de fer, vue Direction,
 * équipes, simulateur, mix produit, réglages) comme onglet de l'appli, branché sur les logements d'Évolud, sans saisie en double.
 * - Le module tourne dans un cadre isolé (iframe srcdoc) : son style ne touche pas celui de l'appli, et inversement.
 * - Pont window.EvoludPlanif : charger() fabrique les logements depuis Évolud / Gamma / planning Excel (via EvoludGraphes.donnees),
 *   sauver() garde réglages, équipes, absences, épinglages et corrections manuelles dans params « planifV1 » (synchronisés).
 *   Une correction manuelle n'est appliquée que tant que la donnée de l'appli n'a pas changé (sinon l'appli fait foi).
 * - Échéance = VTS au plus tard calculée par l'appli (scénario + amiante, PDC.info) ; scénarios repris de l'onglet « Données Scénarios ».
 * - Bloqués : attente commande + PGC (cmdVal), diag complémentaire non reçu, bloquant locataire (planning).
 * - Simulateur, Réglages et montants : mêmes droits que la Balance (okOps).
 * - Un seul planning : #/planif (ancien « Planning travaux ») renvoie ici ; l'ancien chemin de fer #/geotemp reste pour la synchro Excel.
 */
(function () {
'use strict';
if (window.__evPlanif2) return; window.__evPlanif2 = 1;
var HTML = "<!DOCTYPE html>\n<html lang=\"fr\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cut\">\n<meta name=\"theme-color\" content=\"#0B1C2E\">\n<meta name=\"author\" content=\"Sa\u00efd OUFQIR\">\n<title>EVOLUD \u00b7 Planification \u2014 con\u00e7u par Sa\u00efd OUFQIR</title>\n<style>\n:root{--navy:#0B1C2E;--navy2:#12253A;--navy3:#1A334D;--gold:#C9A227;--gold2:#E8D5A3;--blue:#3B82F6;--green:#22C55E;--red:#EF4444;--amber:#F59E0B;--bg:#0F172A;--s1:#1E293B;--s2:#273449;--line:#334155;--tx:#F1F5F9;--mu:#94A3B8;--r:10px;--mono:ui-monospace,\"SF Mono\",Menlo,Consolas,monospace}\n*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--tx);font:14px/1.45 system-ui,-apple-system,\"Segoe UI\",Roboto,sans-serif;-webkit-font-smoothing:antialiased}\nbutton,input,select,textarea{font:inherit;color:inherit}\n.bar{position:sticky;top:0;z-index:30;background:linear-gradient(90deg,var(--navy),var(--navy3));border-bottom:1px solid var(--line);padding:10px 16px calc(0px);padding-top:max(10px,env(safe-area-inset-top))}\n.brand{display:flex;align-items:center;gap:12px}.mark{width:38px;height:38px;border-radius:9px;background:var(--gold);color:var(--navy);display:grid;place-items:center;font-weight:900;font-size:20px;box-shadow:0 0 18px rgba(201,162,39,.45)}\n.brand b{letter-spacing:.14em;font-size:15px}.brand small{display:block;color:var(--gold2);font-size:11px;letter-spacing:.12em;text-transform:uppercase}\n.live{margin-left:auto;display:flex;align-items:center;gap:8px;font-size:12px;color:var(--mu);font-family:var(--mono)}.dot{width:8px;height:8px;border-radius:50%;background:var(--green);box-shadow:0 0 10px var(--green);animation:p 2s infinite}@keyframes p{50%{opacity:.35}}\nnav{display:flex;gap:4px;overflow-x:auto;margin:10px -16px 0;padding:0 12px;scrollbar-width:none}nav::-webkit-scrollbar{display:none}\nnav button{background:none;border:0;border-bottom:3px solid transparent;color:var(--mu);padding:9px 12px;white-space:nowrap;cursor:pointer;font-weight:600}nav button.on{color:var(--tx);border-bottom-color:var(--gold)}\nmain{max-width:1400px;margin:0 auto;padding:16px}\nh1{font-size:22px;margin:0}h2{font-size:15px;margin:0 0 10px;letter-spacing:.02em}.sub{color:var(--mu);font-size:13px;margin:2px 0 14px}\n.vh{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;justify-content:space-between;margin-bottom:12px}\n.card{background:var(--s1);border:1px solid var(--line);border-radius:var(--r);padding:14px;margin-bottom:14px}\n.g2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:14px}.g2>.card{margin:0}\n.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(128px,1fr));gap:10px;margin-bottom:14px}\n.k{background:var(--s1);border:1px solid var(--line);border-top:3px solid var(--blue);border-radius:var(--r);padding:12px}.k b{display:block;font:700 24px/1.1 var(--mono)}.k span{font-size:12px;color:var(--mu)}\n.k.g{border-top-color:var(--green)}.k.r{border-top-color:var(--red)}.k.r b{color:#FCA5A5}.k.a{border-top-color:var(--amber)}.k.o{border-top-color:var(--gold)}.k.o b{color:var(--gold2)}\n.btn{background:var(--s2);border:1px solid var(--line);border-radius:8px;padding:8px 13px;cursor:pointer;font-weight:600;min-height:38px}.btn:hover{border-color:var(--mu)}\n.btn.p{background:var(--gold);color:var(--navy);border-color:var(--gold)}.btn.d{color:#FCA5A5}.btn.s{padding:4px 9px;min-height:30px;font-size:12.5px}\n.tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center}\ninput,select,textarea{background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px 10px;min-height:38px;width:100%}input[type=checkbox]{width:auto;min-height:0;accent-color:var(--gold)}input[type=color]{padding:2px;width:46px}\nlabel{display:block;font-size:12px;color:var(--mu)}label>input,label>select,label>textarea{margin-top:3px;color:var(--tx);font-size:14px}\n.form{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}\ntable{width:100%;border-collapse:collapse;font-size:13px}th{text-align:left;color:var(--mu);font-weight:600;font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;padding:8px;border-bottom:1px solid var(--line);white-space:nowrap}td{padding:8px;border-bottom:1px solid #26344a;vertical-align:top}tr.cl{cursor:pointer}tr.cl:hover td{background:var(--s2)}\n.sc{overflow-x:auto;-webkit-overflow-scrolling:touch}.num{text-align:right;font-family:var(--mono);white-space:nowrap}\n.bd{display:inline-block;padding:2px 8px;border-radius:99px;font-size:11.5px;font-weight:700;white-space:nowrap}\n.b-fini{background:#14532d;color:#86efac}.b-cours{background:#1e3a8a;color:#93c5fd}.b-pret{background:#334155;color:#e2e8f0}.b-attente{background:#3b2f0b;color:#fcd34d}.b-bloque{background:#7f1d1d;color:#fecaca}\n.mg-r{color:#FCA5A5;font-weight:700}.mg-a{color:#FCD34D;font-weight:700}.mg-g{color:#86EFAC}\n.risk{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:start;padding:9px 0;border-bottom:1px solid #26344a;cursor:pointer}.risk:last-child{border:0}.sev{width:10px;height:10px;border-radius:50%;margin-top:5px}.sev.r{background:var(--red);box-shadow:0 0 8px var(--red)}.sev.a{background:var(--amber)}.sev.b{background:var(--blue)}\n.risk small{color:var(--mu);display:block}\n/* planning des équipes */\n.rail{position:relative;overflow-x:auto;border:1px solid var(--line);border-radius:var(--r);background:var(--bg)}\n.rg{position:relative}.rh{display:flex;position:sticky;top:0;background:var(--navy2);z-index:3}\n.rl{position:sticky;left:0;z-index:4;background:var(--navy2);width:150px;min-width:150px;border-right:1px solid var(--line);padding:6px 8px;font-size:12px}\n.rw{display:flex;border-bottom:1px solid #26344a}.rw .rl{background:var(--s1)}\n.days{position:relative;flex:none}.dc{position:absolute;top:0;bottom:0;border-left:1px solid #1f2b3e}.dc.mon{border-left:1px solid #3b4b63}.dc.td{background:rgba(201,162,39,.12);border-left:2px solid var(--gold)}\n.wk{position:absolute;top:2px;font-size:11px;font-weight:700;color:var(--gold2);white-space:nowrap}.dl{position:absolute;bottom:2px;font-size:10px;color:var(--mu);width:28px;text-align:center}\n.bar2{position:absolute;top:6px;height:30px;border-radius:6px;padding:2px 6px;font-size:11px;line-height:13px;overflow:hidden;white-space:nowrap;cursor:pointer;border:1px solid rgba(255,255,255,.25);color:#fff;box-shadow:0 2px 6px rgba(0,0,0,.35)}\n.bar2{animation:gr .5s ease-out both;transform-origin:left}@keyframes gr{from{transform:scaleX(0)}to{transform:scaleX(1)}}.k{animation:up .45s ease-out both}@keyframes up{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}.risk:hover b{color:var(--gold2)}\n.bar2.late{outline:2px solid var(--red);outline-offset:1px}.bar2.pin{background-image:repeating-linear-gradient(45deg,rgba(255,255,255,.12) 0 6px,transparent 6px 12px)}.bar2.fix{opacity:.75}\n.cnt{position:absolute;top:8px;width:26px;height:24px;border-radius:5px;display:grid;place-items:center;font:700 11px var(--mono)}\n.hm{display:grid;gap:3px}.hc{height:28px;border-radius:5px;display:grid;place-items:center;font:600 11px var(--mono)}\n.modal{position:fixed;inset:0;background:rgba(2,6,23,.72);z-index:50;display:none;align-items:flex-start;justify-content:center;overflow-y:auto;padding:max(16px,env(safe-area-inset-top)) 10px 40px}.modal.on{display:flex}\n.mbox{background:var(--s1);border:1px solid var(--line);border-radius:14px;width:min(760px,100%);padding:16px;box-shadow:0 20px 60px rgba(0,0,0,.6)}\n.mt{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px}\n.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:12px 0}.fact{background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px 10px}.fact span{display:block;font-size:11px;color:var(--mu)}.fact b{font-family:var(--mono)}\n.chk{display:flex;flex-wrap:wrap;gap:14px;margin:6px 0}.chk label{display:flex;gap:6px;align-items:center;color:var(--tx);font-size:14px}\n#toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:var(--gold);color:var(--navy);padding:10px 16px;border-radius:10px;font-weight:700;display:none;z-index:60}\n.note{color:var(--mu);font-size:12.5px}.demo{background:#3b2f0b;border:1px solid #7c5e10;color:#fcd34d;border-radius:8px;padding:8px 12px;margin-bottom:12px;font-size:13px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}\n.gauge{display:flex;align-items:center;gap:14px}.gauge svg{flex:none}\n.cmp td:nth-child(2),.cmp td:nth-child(3){font-family:var(--mono);text-align:right}.up{color:#86EFAC}.dn{color:#FCA5A5}\n.verdict{border-left:4px solid var(--gold);background:var(--bg);padding:10px 12px;border-radius:6px;margin-top:10px}\n.leg{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:var(--mu);margin-top:8px}.leg i{display:inline-block;width:12px;height:12px;border-radius:3px;vertical-align:-2px;margin-right:4px}\nfooter{text-align:center;color:var(--mu);font-size:12px;padding:20px 10px 40px}footer b{color:var(--gold2)}\n@media(max-width:640px){main{padding:12px}.k b{font-size:20px}.rl{width:110px;min-width:110px}}\n@media print{.bar,nav,.tools,.btn,#toast{display:none!important}body,main{background:#fff;color:#000}.card,.k{background:#fff;border-color:#bbb;color:#000}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}\n</style>\n</head>\n<body>\n<header class=\"bar\">\n <div class=\"brand\"><div class=\"mark\">\u00c9</div><div><b>EVOLUD</b><small>Planification \u00b7 Command Center</small></div>\n  <div class=\"live\"><span class=\"dot\"></span><span id=\"clock\"></span></div></div>\n <nav id=\"nav\"></nav>\n</header>\n<main id=\"main\"></main>\n<div class=\"modal\" id=\"modal\"><div class=\"mbox\" id=\"mbox\"></div></div>\n<div id=\"toast\"></div>\n<footer>\u00c9volud Planification \u00b7 <b>con\u00e7u et d\u00e9velopp\u00e9 par Sa\u00efd OUFQIR</b> \u00b7 logiciel sur mesure int\u00e9gr\u00e9 \u00e0 \u00c9volud</footer>\n<script>\n'use strict';\n/* =====================================================================\n   EVOLUD PLANIFICATION \u2014 con\u00e7u et d\u00e9velopp\u00e9 par Sa\u00efd OUFQIR\n   Moteur de planification sous contraintes propre au chantier EVOLUD\n   ===================================================================== */\nconst $=id=>document.getElementById(id);\nconst esc=s=>String(s??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));\nconst pad=n=>String(n).padStart(2,'0');\nconst iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());\nconst D=s=>{const [y,m,d]=String(s).slice(0,10).split('-').map(Number);return new Date(y,m-1,d,12)};\nconst addD=(s,n)=>{const d=D(s);d.setDate(d.getDate()+n);return iso(d)};\nconst TODAY=iso(new Date());\nconst fd=s=>s?D(s).toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'2-digit'}):'\u2014';\nconst fdl=s=>s?D(s).toLocaleDateString('fr-FR',{weekday:'short',day:'numeric',month:'short'}):'\u2014';\nconst fmy=s=>s?D(s).toLocaleDateString('fr-FR',{day:'numeric',month:'long',year:'numeric'}):'\u2014';\nconst FIN=(()=>{try{return !!(parent.EvoludPlanif&&parent.EvoludPlanif.fin())}catch(e){return true}})();\nconst eur=n=>FIN?Math.round(n).toLocaleString('fr-FR')+' \u20ac':'\ud83d\udd12';\nconst weekN=s=>{const x=D(s);x.setDate(x.getDate()+3-((x.getDay()+6)%7));const y=new Date(x.getFullYear(),0,4,12);return 1+Math.round(((x-y)/864e5-3+((y.getDay()+6)%7))/7)};\nconst monday=s=>{const d=D(s);d.setDate(d.getDate()-((d.getDay()+6)%7));return iso(d)};\nconst toast=m=>{const t=$('toast');t.textContent=m;t.style.display='block';clearTimeout(toast.h);toast.h=setTimeout(()=>t.style.display='none',2200)};\nconst uid=()=>Math.random().toString(36).slice(2,9);\nconst ST={attente:'VTE \u00e0 faire',pret:'Pr\u00eat \u00e0 planifier',cours:'En cours',fini:'Termin\u00e9',bloque:'Bloqu\u00e9'};\nconst HJ=[0,7.75,7.75,7.75,7.75,7,0];\n\n/* ---------- calendrier ouvr\u00e9 (f\u00e9ri\u00e9s FR + fermetures) ---------- */\nfunction easter(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mo=Math.floor((h+l-7*m+114)/31),da=((h+l-7*m+114)%31)+1;return iso(new Date(y,mo-1,da,12))}\nconst HOL={};function holidays(y){if(HOL[y])return HOL[y];const e=easter(y);return HOL[y]=new Set([`${y}-01-01`,`${y}-05-01`,`${y}-05-08`,`${y}-07-14`,`${y}-08-15`,`${y}-11-01`,`${y}-11-11`,`${y}-12-25`,addD(e,1),addD(e,39),addD(e,50)])}\nlet WD=[],WI={};\nfunction buildWD(){WD=[];WI={};const F=S.cfg.ferm||[];let s=addD(TODAY,-500);const end=addD(TODAY,1200);\n while(s<=end){const w=D(s).getDay();if(w>0&&w<6&&!holidays(+s.slice(0,4)).has(s)&&!F.some(f=>f.du&&f.au&&s>=f.du&&s<=f.au)){WI[s]=WD.length;WD.push(s)}s=addD(s,1)}}\nfunction wIdx(s){if(!s)return 0;if(s<WD[0])return 0;let x=s;for(let k=0;k<40;k++){if(WI[x]!==undefined)return WI[x];x=addD(x,1)}return WD.length-1}\nconst addW=(s,n)=>WD[Math.max(0,Math.min(WD.length-1,wIdx(s)+n))];\n\n/* ---------- \u00e9tat & stockage ---------- */\nconst LSK='evolud_planification_v1';\nconst defCfg=()=>({nom:'EVOLUD',sous:'Bruay-la-Buissi\u00e8re \u00b7 Houdain',penJour:100,reserve:30,prioLot:'\u00c9volud 2',menSem:6,cmdJ:5,menPose:1,vmcCap:3,soufCap:3,regroup:true,ferm:[],vue:12});\nconst defScen=()=>[\n {id:'S1',nom:'S\u00e9curit\u00e9 \u00e9lectrique',delai:25,duree:2,men:false},\n {id:'S4',nom:'\u00c9lectricit\u00e9 + plomberie',delai:35,duree:3,men:false},\n {id:'S7',nom:'Pi\u00e8ces humides',delai:45,duree:4,men:false},\n {id:'S10',nom:'R\u00e9novation compl\u00e8te',delai:60,duree:6,men:false},\n {id:'S13',nom:'Compl\u00e8te + menuiseries',delai:80,duree:8,men:true}];\nconst defTeams=()=>[\n {id:'E1',nom:'\u00c9quipe 1',eff:3,comp:'TCE',type:'Interne',coul:'#3B82F6',actif:true},\n {id:'E2',nom:'\u00c9quipe 2',eff:3,comp:'TCE',type:'Interne',coul:'#8B5CF6',actif:true},\n {id:'E3',nom:'\u00c9quipe 3',eff:2,comp:'TCE',type:'Interne',coul:'#0EA5E9',actif:true},\n {id:'E4',nom:'\u00c9quipe 4',eff:3,comp:'TCE',type:'Interne',coul:'#10B981',actif:true},\n {id:'E5',nom:'\u00c9quipe 5',eff:2,comp:'TCE',type:'Int\u00e9rim',coul:'#EC4899',actif:true},\n {id:'M1',nom:'Menuiserie A',eff:2,comp:'MEN',type:'Interne',coul:'#B8901A',actif:true},\n {id:'M2',nom:'Menuiserie ST',eff:2,comp:'MEN',type:'Sous-traitant',coul:'#D97706',actif:true}];\nlet S;\nfunction demo(){const addWk=(x,n)=>{let d=x,k=0;const st=n<0?-1:1;while(k<Math.abs(n)){d=addD(d,st);const w=D(d).getDay();if(w>0&&w<6)k++}return d};const R=()=>Math.random(),pick=a=>a[Math.floor(R()*a.length)];\n const rues={'Bruay-la-Buissi\u00e8re':['Rue du Soudan','Rue Jules Guesde','Rue Pasteur','Rue Victor Hugo','Rue \u00c9mile Zola','Cit\u00e9 des \u00c9lectriciens'],'Houdain':['Rue Jean Jaur\u00e8s','Rue Roger Salengro','Rue de la Gare','Rue Anatole France']};\n const L=[];let ug=107300;\n for(let i=0;i<120;i++){const com=R()<.62?'Bruay-la-Buissi\u00e8re':'Houdain',rue=pick(rues[com]),sc=pick(['S1','S4','S4','S7','S7','S10','S13','S13']),men=sc==='S13'||R()<.12;\n  const l={id:uid(),ug:String(ug+=1+Math.floor(R()*9)),num:String(1+Math.floor(R()*120)),rue,com,lot:R()<.45?'\u00c9volud 2':'\u00c9volud 1',sc,men,mext:R()<.35,vmc:R()<.7,souf:R()<.55,porte:R()<.4,vte:'',rdv:'',cmd:'',dr:'',fr:'',eq:'',bloq:'',menOK:false,note:''};\n  const r=R();\n  if(r<.3){l.st='fini';l.vte=addD(TODAY,-150+Math.floor(R()*80));l.dr=addWk(l.vte,10+Math.floor(R()*10));l.fr=addWk(l.dr,(sc==='S13'?10:4));l.menOK=true;l.cmd=men?addWk(l.vte,4):''}\n  else if(r<.36){l.st='cours';l.vte=addD(TODAY,-60+Math.floor(R()*20));l.dr=addWk(TODAY,-1-Math.floor(R()*2));l.eq=pick(['E1','E2','E3','E4','E5']);l.cmd=men?addWk(l.vte,5):''}\n  else if(r<.6){l.st='attente';l.rdv=addD(TODAY,-3+Math.floor(R()*24))}\n  else if(r<.64){l.st='bloque';l.vte=addD(TODAY,-40+Math.floor(R()*30));l.bloq=pick(['Diag amiante compl\u00e9mentaire','Locataire absent / refus','Double plafond d\u00e9couvert'])}\n  else{l.st='pret';l.vte=addD(TODAY,-28+Math.floor(R()*28));if(men&&R()<.6)l.cmd=addWk(l.vte,3+Math.floor(R()*12))}\n  L.push(l)}\n // un seul logement en cours par \u00e9quipe\n const seen={};L.filter(l=>l.st==='cours').forEach(l=>{if(seen[l.eq]){l.st='pret';l.dr='';l.eq=''}else seen[l.eq]=1});\n return L}\n/* \u00c9volud : les logements viennent de l'appli (pont EvoludPlanif), plus de donn\u00e9es de d\u00e9monstration \u2013 fait par Sa\u00efd OUFQIR */\nconst BR=(()=>{try{return parent.EvoludPlanif}catch(e){return null}})();\nfunction load(){const x=BR&&BR.charger();if(x){S=x;S.cfg={...defCfg(),...(x.cfg||{})};S.abs=S.abs||[];S.teams=S.teams&&S.teams.length?S.teams:defTeams();S.scen=S.scen&&S.scen.length?S.scen:defScen();S.demo=false;S.view=S.view||'dir';return}\n S={cfg:defCfg(),scen:defScen(),teams:defTeams(),logs:[],abs:[],demo:false,view:'dir'}}\nfunction save(){try{if(BR)BR.sauver(S)}catch(e){}}\n\n/* =====================================================================\n   MOTEUR DE PLANIFICATION SOUS CONTRAINTES\n   1. r\u00e9serve les logements en cours et les indisponibilit\u00e9s\n   2. trie : hors d\u00e9lai d'abord, lot prioritaire, \u00e9ch\u00e9ance, rue (tourn\u00e9e)\n   3. place chaque logement sur l'\u00e9quipe qui finit le plus t\u00f4t, en\n      respectant capacit\u00e9 VMC (jour du d\u00e9marrage), soufflage (apr\u00e8s VMC),\n      r\u00e9serve de rattrapage, livraison menuiseries + pose\n   ===================================================================== */\nfunction plan(st){/* auto-correction : les logements qui finiraient en retard sont promus prioritaires, puis on replanifie (4 passes max) et on garde le meilleur plan */\n const fc=new Set();let best=null;for(let i=0;i<4;i++){const r=plan1(st,fc);if(!best||r.pen<best.pen||(r.pen===best.pen&&r.fin<best.fin))best=r;const add=Object.entries(r.R).filter(([id,x])=>x.late>0&&!x.crit&&!x.fix).map(([id])=>id);if(!add.length)break;add.forEach(id=>fc.add(id))}best.passes=fc.size;return best}\nfunction plan1(st,fc){\n const cfg=st.cfg,SC=Object.fromEntries(st.scen.map(s=>[s.id,s])),T=st.teams.filter(t=>t.actif);\n const TCE=T.filter(t=>t.comp!=='MEN'),MEN=T.filter(t=>t.comp==='MEN'),H=WD.length,t0=wIdx(TODAY);\n const busy={};T.forEach(t=>busy[t.id]=new Uint8Array(H));\n const nonCrit=new Uint8Array(H),vmcN=new Uint8Array(H),soufN=new Uint8Array(H);\n const capNC=Math.max(1,Math.round(TCE.length*(1-(+cfg.reserve||0)/100)));\n const R={},last={},warn=[];\n (st.abs||[]).forEach(a=>{if(!busy[a.t]||!a.du||!a.au)return;for(let k=wIdx(a.du);k<H&&WD[k]<=a.au;k++)busy[a.t][k]=2});\n const dur=l=>Math.max(1,parseInt((SC[l.sc]||{}).duree)||3);\n const dlOf=l=>l.lim?l.lim:(l.vte?addW(l.vte,parseInt((SC[l.sc]||{}).delai)||30):null);\n const livOf=l=>{if(!l.men)return null;const c=l.cmd||(l.vte?addW(l.vte,+cfg.cmdJ||0):null);return c?addW(addD(c,(+cfg.menSem||6)*7),0):null};\n const fits=(id,s,d)=>{const b=busy[id];if(!b||s+d>H)return false;for(let k=s;k<s+d;k++)if(b[k])return false;return true};\n const mark=(id,s,d)=>{for(let k=s;k<s+d&&k<H;k++)busy[id][k]=1};\n const placeMen=(l,from,r)=>{if(!l.men||l.menOK)return;const pd=Math.max(1,+cfg.menPose||1),lv=livOf(l);let e0=Math.max(from,t0,lv?wIdx(lv):t0);\n  const pool=MEN.length?MEN:TCE;let best=null;\n  for(const t of pool){let s=e0;while(s<H&&!fits(t.id,s,pd))s++;if(s<H&&(!best||s<best.s))best={t:t.id,s}}\n  if(best){mark(best.t,best.s,pd);r.men={t:best.t,s:best.s,e:best.s+pd-1}}else warn.push('Pas de cr\u00e9neau menuiseries pour '+l.ug)};\n // 1. fig\u00e9s : termin\u00e9s et en cours\n st.logs.forEach(l=>{const dl=dlOf(l),lv=livOf(l);\n  if(l.st==='fini'&&l.dr){const s=wIdx(l.dr),e=wIdx(l.fr||l.dr);R[l.id]={fix:1,t:l.eq||'',s,e,dl,lv,end:e}}\n  else if(l.st==='cours'&&l.dr){const s=wIdx(l.dr),d=dur(l),e=Math.max(s+d-1,t0);const r={fix:1,t:l.eq||'',s,e,dl,lv};if(busy[l.eq])mark(l.eq,s,e-s+1);if(l.vmc){vmcN[s]++;r.vmc=s}if(l.souf){let s2=s+1;while(s2<H-1&&soufN[s2]>=cfg.soufCap)s2++;soufN[s2]++;r.souf=s2}R[l.id]=r}});\n st.logs.filter(l=>l.st==='cours').forEach(l=>{const r=R[l.id];if(r){placeMen(l,r.s,r);r.end=Math.max(r.e,r.men?r.men.e:0)}});\n // 2. tri des logements \u00e0 planifier\n const J=st.logs.filter(l=>l.st==='pret'&&l.vte).map(l=>{const d=dur(l),dl=dlOf(l),e0=Math.max(t0,wIdx(l.vte)+1),slack=wIdx(dl)-(e0+d-1);return {l,d,dl,e0,slack,crit:slack<0||fc.has(l.id),prio:l.lot===cfg.prioLot?1:0}});\n J.sort((a,b)=>(b.crit-a.crit)||(b.prio-a.prio)||(weekN(a.dl)+(+a.dl.slice(0,4))*60)-(weekN(b.dl)+(+b.dl.slice(0,4))*60)||(cfg.regroup?String(a.l.com+a.l.rue).localeCompare(b.l.com+b.l.rue):0)||a.dl.localeCompare(b.dl));\n // 3. placement\n for(const j of J){const l=j.l;let best=null;\n  const pin=l.pin&&l.pin.t&&busy[l.pin.t]?{t:l.pin.t,s:wIdx(l.pin.d)}:null;\n  if(pin){best=pin;if(!fits(pin.t,pin.s,j.d))warn.push('\u00c9pinglage en conflit : '+l.ug)}\n  else for(const t of TCE){let s=j.e0;\n   while(s<H){if(fits(t.id,s,j.d)&&(!l.vmc||vmcN[s]<cfg.vmcCap)){let ok=true;if(!j.crit)for(let k=s;k<s+j.d;k++)if(nonCrit[k]>=capNC){ok=false;break}if(ok)break}s++}\n   if(s>=H)continue;const score=s-(cfg.regroup&&last[t.id]===l.com+l.rue?2:0);\n   if(!best||score<best.score)best={t:t.id,s,score}}\n  if(!best){warn.push('Aucune \u00e9quipe disponible pour '+l.ug);continue}\n  mark(best.t,best.s,j.d);last[best.t]=l.com+l.rue;if(!j.crit)for(let k=best.s;k<best.s+j.d;k++)nonCrit[k]++;\n  const r={t:best.t,s:best.s,e:best.s+j.d-1,dl:j.dl,lv:livOf(l),crit:j.crit,pin:!!pin};\n  if(l.vmc){vmcN[best.s]++;r.vmc=best.s}\n  if(l.souf){let s2=best.s+1;while(s2<H-1&&soufN[s2]>=cfg.soufCap)s2++;soufN[s2]++;r.souf=s2}\n  placeMen(l,best.s,r);r.end=Math.max(r.e,r.men?r.men.e:0);R[l.id]=r}\n // 4. indicateurs\n let fin=t0,late=0,lateD=0,pen=0;\n Object.entries(R).forEach(([id,r])=>{const l=st.logs.find(x=>x.id===id);if(!r.dl){r.late=0;return}\n  const end=l.st==='fini'?r.e:r.end;r.marge=wIdx(r.dl)-end;r.late=Math.max(0,-r.marge);\n  if(l.st!=='fini'){fin=Math.max(fin,end);if(r.late>0){late++;lateD+=r.late;pen+=r.late*(+cfg.penJour||0)}}});\n const occ=w=>{let n=0,c=0;TCE.forEach(t=>{for(let k=w;k<w+5&&k<H;k++){c++;if(busy[t.id][k]===1)n++}});return c?n/c:0};\n const charge=[];for(let w=0;w<12;w++)charge.push(occ(t0+w*5));\n return {R,busy,vmcN,soufN,fin:WD[fin],late,lateD,pen,warn,charge,capNC,T,t0,dlOf,livOf}}\n\n/* ---------- rendu ---------- */\nlet P=null;\nconst recalc=()=>{P=plan(S);save()};\nconst L=()=>S.logs;\nconst team=id=>S.teams.find(t=>t.id===id);\nconst lName=l=>(l.num?l.num+' ':'')+(l.rue||'')+(l.com?' \u00b7 '+l.com.replace('Bruay-la-Buissi\u00e8re','Bruay'):'');\nconst VIEWS=[['dir','\ud83d\udef0 Vue Direction'],['rail','\ud83d\udcc5 Planning \u00e9quipes'],['logs','\ud83c\udfe0 Logements'],['teams','\ud83d\udc77 \u00c9quipes'],['sim','\ud83e\uddea Simulateur'],['mix','\ud83d\udcca Mix produit'],['set','\u2699\ufe0f R\u00e9glages']].filter(v=>FIN||!['sim','set'].includes(v[0]));\nfunction render(){if(!FIN&&['sim','set'].includes(S.view))S.view='dir';$('nav').innerHTML=VIEWS.map(([k,n])=>`<button data-v=\"${k}\" class=\"${S.view===k?'on':''}\">${n}</button>`).join('');\n const f={dir:vDir,rail:vRail,logs:vLogs,teams:vTeams,sim:vSim,mix:vMix,set:vSet}[S.view]||vDir;\n $('main').innerHTML=(S.demo?`<div class=\"demo\"><span>\u26a0\ufe0f Donn\u00e9es de d\u00e9monstration : importez vos logements dans <b>R\u00e9glages \u2192 Import</b>.</span><button class=\"btn s\" data-a=\"nodemo\">Vider la d\u00e9mo</button></div>`:'')+f();\n if(S.view!==lastView){lastView=S.view;if(S.view==='dir')countUp()}\n if(S.view==='rail'){const r=document.querySelector('.rail');const td=document.querySelector('.dc.td');if(r&&td)r.scrollLeft=Math.max(0,td.offsetLeft-170)}}\nfunction margeHtml(r){if(!r||r.marge===undefined)return '\u2014';const m=r.marge;return `<span class=\"${m<0?'mg-r':m<=3?'mg-a':'mg-g'}\">${m<0?'\u2212'+(-m)+' j':'+'+m+' j'}</span>`}\n\n/* ---------- radar des risques ---------- */\nfunction risks(){const out=[],sc=Object.fromEntries(S.scen.map(s=>[s.id,s]));\n L().forEach(l=>{const r=P.R[l.id];\n  if(l.st==='bloque'){const dl=P.dlOf(l);out.push({sv:'r',w:90,l,t:'Bloqu\u00e9 : '+(l.bloq||'motif non renseign\u00e9'),d:dl?'\u00c9ch\u00e9ance contractuelle '+fd(dl)+(dl<TODAY?' \u2014 d\u00e9j\u00e0 d\u00e9pass\u00e9e':''):'Sans VTE'})}\n  if(l.st==='attente'&&l.rdv&&l.rdv<TODAY)out.push({sv:'a',w:50,l,t:'VTE non faite',d:'RDV pr\u00e9vu le '+fd(l.rdv)});\n  if(l.st==='attente'&&!l.rdv)out.push({sv:'b',w:20,l,t:'VTE \u00e0 programmer',d:'Aucun RDV'});\n  if(!r||l.st==='fini')return;\n  if(r.late>0)out.push({sv:'r',w:100+r.late,l,t:`Hors d\u00e9lai pr\u00e9vu : ${r.late} j ouvr\u00e9(s)`,d:`Fin pr\u00e9vue ${fd(WD[r.end])} \u00b7 \u00e9ch\u00e9ance ${fd(r.dl)} \u00b7 p\u00e9nalit\u00e9 estim\u00e9e ${eur(r.late*S.cfg.penJour)}`});\n  else if(r.marge<=3)out.push({sv:'a',w:60-r.marge,l,t:'Marge faible : '+r.marge+' j',d:'Fin pr\u00e9vue '+fd(WD[r.end])+' \u00b7 \u00e9ch\u00e9ance '+fd(r.dl)});\n  if(l.men&&!l.menOK){const lv=r.lv;if(!l.cmd){const lim=addD(addW(r.dl,-(+S.cfg.menPose||1)),-(+S.cfg.menSem)*7);out.push({sv:lim<TODAY?'r':'a',w:lim<TODAY?95:70,l,t:'Menuiseries non command\u00e9es',d:'Commander au plus tard le '+fd(lim)+(lim<TODAY?' (d\u00e9pass\u00e9)':'')})}\n   else if(lv&&lv>r.dl)out.push({sv:'r',w:92,l,t:'Menuiseries livr\u00e9es apr\u00e8s l\\'\u00e9ch\u00e9ance',d:'Livraison '+fd(lv)+' \u00b7 \u00e9ch\u00e9ance '+fd(r.dl)})}});\n return out.sort((a,b)=>b.w-a.w)}\n\n\n/* ---------- intelligence : r\u00e9cit et actions recommand\u00e9es ---------- */\nfunction recos(){const out=[],A=L();\n if(P.late>0&&S.teams.some(t=>t.actif&&t.comp!=='MEN')){const st=JSON.parse(JSON.stringify(S));st.teams.push({id:'RX',nom:'Renfort',eff:3,comp:'TCE',type:'Int\u00e9rim',coul:'#64748B',actif:true});const b=plan(st),dj=Math.round((D(P.fin)-D(b.fin))/864e5);\n  if(b.pen<P.pen)out.push({ic:'\ud83d\udc77',t:`Renforcer d'une \u00e9quipe TCE`,d:`${P.late>b.late?(P.late-b.late)+' logement(s) remis dans les d\u00e9lais, ':''}${eur(P.pen-b.pen)} de p\u00e9nalit\u00e9s \u00e9vit\u00e9es${dj>0?', fin avanc\u00e9e de '+dj+' jours':''}. \u00c0 comparer au co\u00fbt d'une \u00e9quipe sur la p\u00e9riode.`,go:'sim'})}\n const mc=risks().filter(x=>/non command\u00e9es/.test(x.t));if(mc.length)out.push({ic:'\ud83e\ude9f',t:`Commander les menuiseries de ${mc.length} logement(s)`,d:mc[0].d+' pour le plus urgent ('+lName(mc[0].l)+').',o:mc[0].l.id});\n const bl=A.filter(l=>l.st==='bloque');if(bl.length){const m={};bl.forEach(l=>{const k=l.bloq||'Sans motif';m[k]=(m[k]||0)+1});const top=Object.entries(m).sort((a,b)=>b[1]-a[1])[0];out.push({ic:'\ud83d\udd13',t:`D\u00e9bloquer ${bl.length} logement(s)`,d:`Motif principal : ${top[0]} (${top[1]}). \u00c0 porter au ma\u00eetre d'ouvrage en r\u00e9union.`,go:'logs',f:'bloque'})}\n const vr=A.filter(l=>l.st==='attente'&&l.rdv&&l.rdv<TODAY);if(vr.length)out.push({ic:'\ud83d\udcc5',t:`Reprogrammer ${vr.length} VTE dont le RDV est pass\u00e9`,d:'Sans VTE, le moteur ne peut pas planifier ces logements.',go:'logs',f:'attente'});\n const low=P.charge.slice(0,6).findIndex(c=>c<.5);if(low>=0)out.push({ic:'\ud83d\udcc9',t:`Sous-charge d\u00e8s la semaine ${weekN(WD[P.t0+low*5])}`,d:`Charge \u00e0 ${Math.round(P.charge[low]*100)} % : avancer des VTE pour alimenter les \u00e9quipes.`,go:'teams'});\n const sat=P.vmcN.slice(P.t0,P.t0+20).filter(n=>n>=S.cfg.vmcCap).length;if(sat)out.push({ic:'\ud83c\udf00',t:`VMC satur\u00e9e ${sat} jour(s) sur 4 semaines`,d:`Le cotraitant VMC est au maximum (${S.cfg.vmcCap}/jour) : pr\u00e9venir et lui envoyer la liste.`,a:'cot'});\n return out.slice(0,5)}\nfunction recit(){const A=L(),fin=A.filter(l=>l.st==='fini').length,rest=A.length-fin;\n return `Au rythme planifi\u00e9, les <b>${rest}</b> logements restants seront termin\u00e9s le <b>${fmy(P.fin)}</b>. `+(P.late?`<b class=\"mg-r\">${P.late} logement(s)</b> d\u00e9passeraient leur d\u00e9lai contractuel (risque estim\u00e9 : <b>${eur(P.pen)}</b>).`:`<b class=\"mg-g\">Tous les logements planifi\u00e9s respectent leur d\u00e9lai contractuel.</b>`)+` Charge des \u00e9quipes sur 8 semaines : <b>${Math.round(P.charge.slice(0,8).reduce((a,b)=>a+b,0)/8*100)} %</b>.`}\nlet lastView='';\nfunction countUp(){document.querySelectorAll('[data-cu]').forEach(el=>{const tgt=+el.dataset.cu,suf=el.dataset.suf||'',t0=performance.now();const f=now=>{const k=Math.min(1,(now-t0)/700),v=Math.round(tgt*(1-Math.pow(1-k,3)));el.textContent=(el.dataset.eur?(FIN?v.toLocaleString('fr-FR')+' \u20ac':'\ud83d\udd12'):v+suf);if(k<1)requestAnimationFrame(f)};requestAnimationFrame(f)})}\n/* ---------- vue direction ---------- */\nfunction vDir(){const A=L(),n=s=>A.filter(l=>l.st===s).length,fin=n('fini'),tot=A.length;\n const rk=risks(),red=rk.filter(x=>x.sv==='r').length;\n const ch=P.charge.slice(0,8),chM=ch.length?Math.round(ch.reduce((a,b)=>a+b,0)/ch.length*100):0;\n const active=A.filter(l=>l.st!=='fini'),hs=active.length?active.filter(l=>P.R[l.id]&&P.R[l.id].late>0).length/active.length:0,bl=active.length?n('bloque')/active.length:0;\n const health=Math.max(0,Math.round(100-hs*120-bl*80-Math.max(0,chM-90)*.8-(chM<50?(50-chM)*.4:0)));\n const hc=health>=75?'#22C55E':health>=50?'#F59E0B':'#EF4444';\n const gauge=`<svg width=\"96\" height=\"96\" viewBox=\"0 0 96 96\"><circle cx=\"48\" cy=\"48\" r=\"40\" fill=\"none\" stroke=\"#273449\" stroke-width=\"10\"/><circle cx=\"48\" cy=\"48\" r=\"40\" fill=\"none\" stroke=\"${hc}\" stroke-width=\"10\" stroke-linecap=\"round\" stroke-dasharray=\"${2.513*health} 999\" transform=\"rotate(-90 48 48)\"/><text x=\"48\" y=\"54\" text-anchor=\"middle\" font-size=\"22\" font-weight=\"800\" fill=\"#F1F5F9\" font-family=\"ui-monospace,monospace\">${health}</text></svg>`;\n const nxt=A.filter(l=>{const r=P.R[l.id];return r&&!r.fix&&r.s>=P.t0&&r.s<P.t0+10}).sort((a,b)=>P.R[a.id].s-P.R[b.id].s);\n return `<div class=\"vh\"><div><h1>Vue Direction</h1><p class=\"sub\">${esc(S.cfg.nom)} \u00b7 ${esc(S.cfg.sous)} \u00b7 semaine ${weekN(TODAY)} \u00b7 calcul\u00e9 en direct, aucun chiffre saisi \u00e0 la main</p></div><div class=\"tools\"><button class=\"btn\" data-a=\"brief\">\ud83d\udccb Ordre de marche S+1</button><button class=\"btn p\" data-a=\"print\">\ud83d\udda8 PDF</button></div></div>\n <div class=\"kpis\">\n  <div class=\"k o\"><b>${fd(P.fin)}</b><span>fin pr\u00e9vue des travaux</span></div>\n  <div class=\"k g\"><b><span data-cu=\"${fin}\">${fin}</span>/${tot}</b><span>logements termin\u00e9s (${tot?Math.round(fin/tot*100):0} %)</span></div>\n  <div class=\"k\"><b>${n('cours')}</b><span>en cours</span></div>\n  <div class=\"k\"><b data-cu=\"${n('pret')}\">${n('pret')}</b><span>planifi\u00e9s automatiquement</span></div>\n  <div class=\"k ${P.late?'r':'g'}\"><b data-cu=\"${P.late}\">${P.late}</b><span>hors d\u00e9lai pr\u00e9vus (${P.lateD} j cumul\u00e9s)</span></div>\n  <div class=\"k ${P.pen?'r':'g'}\"><b data-cu=\"${Math.round(P.pen)}\" data-eur=\"1\">${eur(P.pen)}</b><span>risque p\u00e9nalit\u00e9s estim\u00e9</span></div>\n  <div class=\"k a\"><b>${n('bloque')}</b><span>bloqu\u00e9s</span></div>\n  <div class=\"k a\"><b>${n('attente')}</b><span>VTE \u00e0 faire</span></div>\n  <div class=\"k ${chM>95?'r':chM<55?'a':'g'}\"><b data-cu=\"${chM}\" data-suf=\" %\">${chM} %</b><span>charge \u00e9quipes TCE \u00b7 8 semaines</span></div>\n </div>\n <div class=\"card\" style=\"border-left:4px solid var(--gold)\"><h2>\ud83d\udef0 Situation en une phrase</h2><p style=\"margin:0;font-size:15px\">${recit()}</p></div>\n ${(()=>{const R2=recos();return R2.length?`<div class=\"card\"><h2>\ud83c\udfaf Actions recommand\u00e9es par le moteur</h2>${R2.map((r,i)=>`<div class=\"risk\" ${r.o?`data-o=\"${r.o}\"`:r.go?`data-go=\"${r.go}\" data-f=\"${r.f||''}\"`:r.a?`data-a=\"${r.a}\"`:''}><span style=\"font-size:20px\">${r.ic}</span><span><b>${i+1}. ${esc(r.t)}</b><small>${esc(r.d)}</small></span><span class=\"note\">\u203a</span></div>`).join('')}</div>`:''})()}\n <div class=\"g2\">\n  <div class=\"card\"><h2>Indice de sant\u00e9 du chantier</h2><div class=\"gauge\">${gauge}<div><b style=\"font-size:16px\">${health>=75?'Sous contr\u00f4le':health>=50?'Sous tension':'Situation critique'}</b><p class=\"note\">Calcul\u00e9 \u00e0 partir des logements hors d\u00e9lai, des blocages et de l'\u00e9quilibre de charge des \u00e9quipes. ${red} risque(s) rouge(s) au radar.</p></div></div></div>\n  <div class=\"card\"><h2>Charge des \u00e9quipes TCE \u00b7 12 semaines</h2>${chargeBars()}</div>\n </div>\n <div class=\"card\" style=\"margin-top:14px\"><h2>Courbe d'avancement \u00b7 r\u00e9el, pr\u00e9vu et exig\u00e9 par le contrat</h2>${scurve()}</div>\n <div class=\"g2\">\n  <div class=\"card\"><h2>\ud83d\udce1 Radar des risques (${rk.length})</h2>${rk.length?rk.slice(0,14).map(x=>`<div class=\"risk\" data-o=\"${x.l.id}\"><span class=\"sev ${x.sv}\"></span><span><b>${esc(x.t)}</b><small>${esc(lName(x.l))} \u00b7 UG ${esc(x.l.ug)} \u00b7 ${esc(x.d)}</small></span><span class=\"bd b-${x.l.st}\">${ST[x.l.st]}</span></div>`).join('')+(rk.length>14?`<p class=\"note\">+ ${rk.length-14} autre(s) risque(s)</p>`:''):'<p class=\"note\">Aucun risque d\u00e9tect\u00e9.</p>'}</div>\n  <div class=\"card\"><h2>\ud83d\ude80 D\u00e9marrages des 2 prochaines semaines (${nxt.length})</h2>${nxt.length?`<div class=\"sc\"><table><thead><tr><th>Date</th><th>Logement</th><th>\u00c9quipe</th><th>Marge</th></tr></thead><tbody>${nxt.slice(0,16).map(l=>{const r=P.R[l.id],t=team(r.t);return `<tr class=\"cl\" data-o=\"${l.id}\"><td>${fdl(WD[r.s])}</td><td>${esc(lName(l))}<br><small class=\"note\">UG ${esc(l.ug)} \u00b7 ${esc(l.sc)}${l.vmc?' \u00b7 VMC':''}${l.souf?' \u00b7 souffl.':''}</small></td><td><span style=\"color:${t?t.coul:'#fff'}\">\u25cf</span> ${esc(t?t.nom:'?')}</td><td>${margeHtml(r)}</td></tr>`}).join('')}</tbody></table></div>`:'<p class=\"note\">Aucun d\u00e9marrage planifi\u00e9.</p>'}</div>\n </div>`}\nfunction chargeBars(){const W=12,h=110;return `<svg viewBox=\"0 -16 ${W*44} ${h+40}\" style=\"width:100%;height:auto\">${P.charge.map((c,i)=>{const v=Math.round(c*100),bh=Math.max(2,c*h),col=v>95?'#EF4444':v>=70?'#22C55E':v>=45?'#F59E0B':'#64748B';return `<rect x=\"${i*44+6}\" y=\"${h-bh}\" width=\"32\" height=\"${bh}\" rx=\"4\" fill=\"${col}\"/><text x=\"${i*44+22}\" y=\"${h-bh-4}\" text-anchor=\"middle\" font-size=\"11\" fill=\"#cbd5e1\" font-family=\"ui-monospace,monospace\">${v}</text><text x=\"${i*44+22}\" y=\"${h+16}\" text-anchor=\"middle\" font-size=\"11\" fill=\"#94A3B8\">S${weekN(WD[Math.min(WD.length-1,P.t0+i*5)])}</text>`}).join('')}<line x1=\"0\" x2=\"${W*44}\" y1=\"${h-h*.85}\" y2=\"${h-h*.85}\" stroke=\"#C9A227\" stroke-dasharray=\"5 5\"/></svg><p class=\"note\">Pourcentage des jours-\u00e9quipe occup\u00e9s. Ligne dor\u00e9e = 85 % (charge id\u00e9ale). Rouge = surcharge, gris = sous-charge.</p>`}\nfunction scurve(){const A=L().filter(l=>l.vte||l.dr);if(!A.length)return '<p class=\"note\">Pas de donn\u00e9es.</p>';\n const ends=A.map(l=>{const r=P.R[l.id];return {real:l.st==='fini'?(l.fr||l.dr):null,prev:l.st==='fini'?(l.fr||l.dr):r?WD[r.end]:null,dl:P.dlOf(l)}});\n const all=ends.flatMap(e=>[e.real,e.prev,e.dl]).filter(Boolean).sort();if(!all.length)return '';\n const w0=monday(all[0]),wN=monday(all[all.length-1]),weeks=[];for(let w=w0;w<=wN;w=addD(w,7))weeks.push(w);\n const cum=k=>weeks.map(w=>ends.filter(e=>e[k]&&e[k]<addD(w,7)).length);\n const re=cum('real'),pr=cum('prev'),dl=cum('dl'),mx=Math.max(1,...pr,...dl),Wd=820,Ht=220,px=i=>40+i*(Wd-60)/Math.max(1,weeks.length-1),py=v=>Ht-26-v*(Ht-46)/mx;\n const ti=weeks.findIndex(w=>w>monday(TODAY));const tw=ti<0?weeks.length-1:Math.max(0,ti-1);\n const line=(a,c,dash,upto)=>`<polyline fill=\"none\" stroke=\"${c}\" stroke-width=\"${dash?2:3.5}\" ${dash?'stroke-dasharray=\"7 6\"':''} points=\"${a.slice(0,upto===undefined?a.length:upto+1).map((v,i)=>px(i)+','+py(v)).join(' ')}\"/>`;\n const step=Math.max(1,Math.ceil(weeks.length/10));\n return `<svg viewBox=\"0 0 ${Wd} ${Ht}\" style=\"width:100%;height:auto\">${[0,.25,.5,.75,1].map(f=>`<line x1=\"40\" x2=\"${Wd-20}\" y1=\"${py(mx*f)}\" y2=\"${py(mx*f)}\" stroke=\"#26344a\"/><text x=\"34\" y=\"${py(mx*f)+4}\" text-anchor=\"end\" font-size=\"11\" fill=\"#94A3B8\">${Math.round(mx*f)}</text>`).join('')}\n ${weeks.map((w,i)=>i%step?'':`<text x=\"${px(i)}\" y=\"${Ht-8}\" text-anchor=\"middle\" font-size=\"11\" fill=\"#94A3B8\">S${weekN(w)}</text>`).join('')}\n <line x1=\"${px(tw)}\" x2=\"${px(tw)}\" y1=\"10\" y2=\"${Ht-26}\" stroke=\"#C9A227\" stroke-width=\"2\"/><text x=\"${px(tw)+4}\" y=\"20\" font-size=\"11\" fill=\"#E8D5A3\">aujourd'hui</text>\n ${line(dl,'#EF4444',true)}${line(pr,'#3B82F6',false)}${line(re,'#22C55E',false,tw)}</svg>\n <div class=\"leg\"><span><i style=\"background:#22C55E\"></i>R\u00e9el (termin\u00e9s)</span><span><i style=\"background:#3B82F6\"></i>Pr\u00e9vu par le moteur</span><span><i style=\"background:#EF4444\"></i>Exig\u00e9 par les d\u00e9lais contractuels</span><span>Bleu sous le rouge = logements livr\u00e9s apr\u00e8s l'\u00e9ch\u00e9ance</span></div>`}\n\n/* ---------- planning des équipes ---------- */\nfunction vRail(){const nW=+S.cfg.vue||12,start=wIdx(monday(addD(TODAY,-7))),end=Math.min(WD.length-1,start+nW*5),CW=30,days=[];for(let k=start;k<end;k++)days.push(k);\n const width=days.length*CW,T=S.teams.filter(t=>t.actif),A=L();\n const grid=days.map((k,i)=>{const d=WD[k],mon=D(d).getDay()===1||i===0;return `<div class=\"dc${mon?' mon':''}${d===TODAY?' td':''}\" style=\"left:${i*CW}px;width:${CW}px\"></div>`}).join('');\n const head=days.map((k,i)=>{const d=WD[k],mon=D(d).getDay()===1||i===0;return (mon?`<span class=\"wk\" style=\"left:${i*CW+3}px\">S${weekN(d)} \u00b7 ${D(d).getDate()}/${D(d).getMonth()+1}</span>`:'')+`<span class=\"dl\" style=\"left:${i*CW}px\">${'dlmmjvs'[D(d).getDay()]}</span>`}).join('');\n const bar=(l,s,e,col,lbl,cls)=>{const a=Math.max(s,start),b=Math.min(e,end-1);if(b<a)return '';return `<div class=\"bar2 ${cls}\" data-o=\"${l.id}\" style=\"left:${(a-start)*CW+1}px;width:${(b-a+1)*CW-2}px;background:${col}\" title=\"${esc(lName(l))} \u00b7 UG ${esc(l.ug)}\">${esc(lbl)}<br><span style=\"opacity:.8\">${esc(l.ug)}</span></div>`};\n const rows=T.map(t=>{const bars=A.map(l=>{const r=P.R[l.id];if(!r)return '';let h='';\n   if(r.t===t.id&&l.st!=='fini')h+=bar(l,r.s,r.e,l.lot===S.cfg.prioLot?t.coul:t.coul+'BB',(l.num||'')+' '+(l.rue||'').replace(/^Rue (du |de la |de |des )?/,''),(r.late>0?'late ':'')+(r.pin?'pin ':'')+(r.fix?'fix':''));\n   if(r.men&&r.men.t===t.id)h+=bar(l,r.men.s,r.men.e,'#92400E','\ud83e\ude9f '+(l.num||''),r.late>0?'late':'');return h}).join('');\n  const ab=(S.abs||[]).filter(a=>a.t===t.id).map(a=>{const s=wIdx(a.du),e=wIdx(a.au);const x=Math.max(s,start),y=Math.min(e,end-1);return y<x?'':`<div class=\"bar2\" style=\"left:${(x-start)*CW+1}px;width:${(y-x+1)*CW-2}px;background:#475569\">\u26d4 ${esc(a.motif||'Indispo')}</div>`}).join('');\n  return `<div class=\"rw\"><div class=\"rl\"><b style=\"color:${t.coul}\">\u25cf</b> ${esc(t.nom)}<br><span class=\"note\">${t.comp==='MEN'?'Menuiseries':'TCE'} \u00b7 ${t.eff} pers.</span></div><div class=\"days\" style=\"width:${width}px;height:44px\">${grid}${ab}${bars}</div></div>`}).join('');\n const cRow=(lab,arr,cap,col)=>`<div class=\"rw\"><div class=\"rl\">${lab}<br><span class=\"note\">max ${cap}/jour</span></div><div class=\"days\" style=\"width:${width}px;height:40px\">${grid}${days.map((k,i)=>arr[k]?`<div class=\"cnt\" style=\"left:${i*CW+2}px;background:${arr[k]>=cap?'#7f1d1d':col}\">${arr[k]}</div>`:'').join('')}</div></div>`;\n return `<div class=\"vh\"><div><h1>Planning des \u00e9quipes</h1><p class=\"sub\">Qui est o\u00f9, chaque jour ouvr\u00e9. Contour rouge = hors d\u00e9lai \u00b7 hachur\u00e9 = \u00e9pingl\u00e9 \u00e0 la main \u00b7 \ud83e\ude9f = pose menuiseries.</p></div>\n <div class=\"tools\"><select id=\"vue\" style=\"width:auto\">${[6,12,26,52].map(w=>`<option value=\"${w}\" ${+S.cfg.vue===w?'selected':''}>${w} semaines</option>`).join('')}</select><button class=\"btn\" data-a=\"brief\">\ud83d\udccb Ordre de marche S+1</button><button class=\"btn\" data-a=\"cot\">\u2709\ufe0f Liste cotraitants</button></div></div>\n <div class=\"rail\"><div class=\"rg\"><div class=\"rh\"><div class=\"rl\"><b>\u00c9quipes</b></div><div class=\"days\" style=\"width:${width}px;height:34px\">${head}</div></div>${rows}${cRow('\ud83c\udf00 VMC (cotraitant)',P.vmcN,S.cfg.vmcCap,'#0e7490')}${cRow('\ud83e\uddf6 Soufflage',P.soufN,S.cfg.soufCap,'#6d28d9')}</div></div>\n ${P.warn.length?`<div class=\"card\" style=\"margin-top:12px\"><h2>\u26a0\ufe0f Alertes du moteur</h2>${P.warn.slice(0,10).map(w=>`<div class=\"note\">\u2022 ${esc(w)}</div>`).join('')}</div>`:''}`}\n\n/* ---------- logements ---------- */\nlet F={q:'',st:'',com:'',lot:'',r:''};\nfunction vLogs(){const q=F.q.toLowerCase();let A=L().filter(l=>(!F.st||l.st===F.st)&&(!F.com||l.com===F.com)&&(!F.lot||l.lot===F.lot)&&(!q||(l.ug+' '+l.num+' '+l.rue+' '+l.com).toLowerCase().includes(q)));\n if(F.r==='late')A=A.filter(l=>P.R[l.id]&&P.R[l.id].late>0);if(F.r==='low')A=A.filter(l=>P.R[l.id]&&P.R[l.id].marge>=0&&P.R[l.id].marge<=3);\n A.sort((a,b)=>{const ra=P.R[a.id],rb=P.R[b.id];return (ra?ra.s:1e9)-(rb?rb.s:1e9)});\n const coms=[...new Set(L().map(l=>l.com).filter(Boolean))],lots=[...new Set(L().map(l=>l.lot).filter(Boolean))];\n return `<div class=\"vh\"><div><h1>Logements</h1><p class=\"sub\">${A.length} / ${L().length} logements \u00b7 tri\u00e9s par date de d\u00e9marrage pr\u00e9vue</p></div><div class=\"tools\"><button class=\"btn p\" data-a=\"new\">+ Logement</button><button class=\"btn\" data-a=\"csv\">\u2b07 Export Excel (CSV)</button></div></div>\n <div class=\"card\"><div class=\"form\"><label>Recherche<input id=\"fq\" value=\"${esc(F.q)}\" placeholder=\"UG, rue, n\u00b0\u2026\"></label>\n <label>Statut<select id=\"fst\"><option value=\"\">Tous</option>${Object.entries(ST).map(([k,v])=>`<option value=\"${k}\" ${F.st===k?'selected':''}>${v}</option>`).join('')}</select></label>\n <label>Commune<select id=\"fcom\"><option value=\"\">Toutes</option>${coms.map(c=>`<option ${F.com===c?'selected':''}>${esc(c)}</option>`).join('')}</select></label>\n <label>Lot<select id=\"flot\"><option value=\"\">Tous</option>${lots.map(c=>`<option ${F.lot===c?'selected':''}>${esc(c)}</option>`).join('')}</select></label>\n <label>Risque<select id=\"fr\"><option value=\"\">Tous</option><option value=\"late\" ${F.r==='late'?'selected':''}>Hors d\u00e9lai pr\u00e9vu</option><option value=\"low\" ${F.r==='low'?'selected':''}>Marge \u2264 3 j</option></select></label></div></div>\n <div class=\"card sc\"><table><thead><tr><th>UG</th><th>Logement</th><th>Lot</th><th>Sc\u00e9n.</th><th>VTE</th><th>\u00c9ch\u00e9ance</th><th>D\u00e9but pr\u00e9vu</th><th>Fin pr\u00e9vue</th><th>\u00c9quipe</th><th>Marge</th><th>Statut</th></tr></thead><tbody>\n ${A.map(l=>{const r=P.R[l.id],t=r&&team(r.t);return `<tr class=\"cl\" data-o=\"${l.id}\"><td class=\"num\">${esc(l.ug)}</td><td>${esc(lName(l))}<br><small class=\"note\">${[l.men&&'\ud83e\ude9f menuis.',l.mext&&'MEXT',l.vmc&&'VMC',l.souf&&'souffl.',l.porte&&'porte'].filter(Boolean).join(' \u00b7 ')}</small></td><td>${esc(l.lot)}</td><td>${esc(l.sc)}</td><td>${fd(l.vte||l.rdv)}</td><td>${fd(r?r.dl:P.dlOf(l))}</td><td>${r?fd(WD[r.s]):'\u2014'}</td><td>${r?fd(WD[l.st==='fini'?r.e:r.end]):'\u2014'}</td><td>${t?`<span style=\"color:${t.coul}\">\u25cf</span> ${esc(t.nom)}`:'\u2014'}</td><td>${l.st==='fini'?'\u2014':margeHtml(r)}</td><td><span class=\"bd b-${l.st}\">${ST[l.st]}</span>${l.st==='bloque'?`<br><small class=\"note\">${esc(l.bloq)}</small>`:''}</td></tr>`}).join('')}</tbody></table></div>`}\nfunction fiche(id){const isNew=!id,l=isNew?{id:uid(),ug:'',num:'',rue:'',com:'Bruay-la-Buissi\u00e8re',lot:'\u00c9volud 1',sc:S.scen[0]?.id||'',men:false,mext:false,vmc:true,souf:false,porte:false,vte:'',rdv:'',cmd:'',dr:'',fr:'',eq:'',bloq:'',menOK:false,note:'',st:'pret'}:L().find(x=>x.id===id);if(!l)return;\n const r=P.R[l.id],t=r&&team(r.t);\n $('mbox').innerHTML=`<div class=\"mt\"><h2 style=\"margin:0\">${isNew?'Nouveau logement':esc(lName(l))+' \u00b7 UG '+esc(l.ug)}</h2><button class=\"btn\" data-a=\"close\">Fermer</button></div>\n ${r?`<div class=\"facts\"><div class=\"fact\"><span>\u00c9quipe</span><b>${esc(t?t.nom:'\u2014')}</b></div><div class=\"fact\"><span>D\u00e9marrage</span><b>${fd(WD[r.s])}</b></div><div class=\"fact\"><span>Fin</span><b>${fd(WD[l.st==='fini'?r.e:r.end])}</b></div><div class=\"fact\"><span>\u00c9ch\u00e9ance contractuelle</span><b>${fd(r.dl)}</b></div><div class=\"fact\"><span>Marge</span><b>${margeHtml(r)}</b></div>${r.vmc!==undefined?`<div class=\"fact\"><span>VMC (cotraitant)</span><b>${fd(WD[r.vmc])}</b></div>`:''}${r.souf!==undefined?`<div class=\"fact\"><span>Soufflage</span><b>${fd(WD[r.souf])}</b></div>`:''}${r.lv?`<div class=\"fact\"><span>Livraison menuiseries</span><b>${fd(r.lv)}</b></div>`:''}${r.men?`<div class=\"fact\"><span>Pose menuiseries</span><b>${fd(WD[r.men.s])}</b></div>`:''}${r.late>0?`<div class=\"fact\" style=\"border-color:var(--red)\"><span>P\u00e9nalit\u00e9 estim\u00e9e</span><b class=\"mg-r\">${eur(r.late*S.cfg.penJour)}</b></div>`:''}</div>`:''}\n <div class=\"form\"><label>UG<input id=\"f_ug\" value=\"${esc(l.ug)}\"></label><label>N\u00b0<input id=\"f_num\" value=\"${esc(l.num)}\"></label><label>Rue<input id=\"f_rue\" value=\"${esc(l.rue)}\"></label><label>Commune<input id=\"f_com\" value=\"${esc(l.com)}\" list=\"dlcom\"></label>\n <label>Lot<select id=\"f_lot\">${['\u00c9volud 1','\u00c9volud 2'].map(x=>`<option ${l.lot===x?'selected':''}>${x}</option>`).join('')}</select></label>\n <label>Sc\u00e9nario<select id=\"f_sc\">${S.scen.map(s=>`<option value=\"${esc(s.id)}\" ${l.sc===s.id?'selected':''}>${esc(s.id+' \u00b7 '+s.nom)}</option>`).join('')}</select></label>\n <label>Statut<select id=\"f_st\">${Object.entries(ST).map(([k,v])=>`<option value=\"${k}\" ${l.st===k?'selected':''}>${v}</option>`).join('')}</select></label>\n <label>RDV VTE pr\u00e9vu<input type=\"date\" id=\"f_rdv\" value=\"${esc(l.rdv)}\"></label><label>VTE faite le<input type=\"date\" id=\"f_vte\" value=\"${esc(l.vte)}\"></label>\n <label>Commande menuiseries<input type=\"date\" id=\"f_cmd\" value=\"${esc(l.cmd)}\"></label><label>D\u00e9but r\u00e9el<input type=\"date\" id=\"f_dr\" value=\"${esc(l.dr)}\"></label><label>Fin r\u00e9elle<input type=\"date\" id=\"f_fr\" value=\"${esc(l.fr)}\"></label>\n <label>\u00c9quipe (si en cours)<select id=\"f_eq\"><option value=\"\">\u2014</option>${S.teams.map(t=>`<option value=\"${t.id}\" ${l.eq===t.id?'selected':''}>${esc(t.nom)}</option>`).join('')}</select></label>\n <label>Motif de blocage<input id=\"f_bloq\" value=\"${esc(l.bloq)}\" placeholder=\"Diag amiante, refus locataire\u2026\"></label></div>\n <datalist id=\"dlcom\"><option>Bruay-la-Buissi\u00e8re</option><option>Houdain</option></datalist>\n <div class=\"chk\">${[['men','\ud83e\ude9f Menuiseries'],['mext','MEXT'],['vmc','VMC'],['souf','Soufflage'],['porte','Porte BS'],['menOK','Menuiseries d\u00e9j\u00e0 pos\u00e9es']].map(([k,n])=>`<label><input type=\"checkbox\" id=\"f_${k}\" ${l[k]?'checked':''}> ${n}</label>`).join('')}</div>\n <label>Note<textarea id=\"f_note\" rows=\"2\">${esc(l.note)}</textarea></label>\n <div class=\"card\" style=\"margin:12px 0 0;background:var(--bg)\"><h2>\ud83d\udccc \u00c9pingler (forcer \u00e9quipe et date)</h2><div class=\"form\"><label>\u00c9quipe<select id=\"p_t\"><option value=\"\">\u2014 automatique \u2014</option>${S.teams.filter(t=>t.comp!=='MEN').map(t=>`<option value=\"${t.id}\" ${l.pin&&l.pin.t===t.id?'selected':''}>${esc(t.nom)}</option>`).join('')}</select></label><label>Date de d\u00e9marrage<input type=\"date\" id=\"p_d\" value=\"${esc(l.pin?l.pin.d:'')}\"></label></div><p class=\"note\">Laisser \u00ab automatique \u00bb pour que le moteur d\u00e9cide.</p></div>\n <div class=\"tools\" style=\"margin-top:14px\"><button class=\"btn p\" data-a=\"fsave\" data-id=\"${l.id}\" data-new=\"${isNew?1:''}\">Enregistrer</button>${isNew?'':`<button class=\"btn d\" data-a=\"fdel\" data-id=\"${l.id}\">Supprimer</button>`}</div>`;\n $('modal').classList.add('on');$('mbox').scrollIntoView({block:'start'})}\nfunction fsave(id,isNew){const g=k=>$('f_'+k);const l=isNew?{id}:L().find(x=>x.id===id);\n ['ug','num','rue','com','lot','sc','st','rdv','vte','cmd','dr','fr','eq','bloq','note'].forEach(k=>l[k]=g(k).value.trim());\n ['men','mext','vmc','souf','porte','menOK'].forEach(k=>l[k]=g(k).checked);\n const pt=$('p_t').value,pd=$('p_d').value;l.pin=pt&&pd?{t:pt,d:pd}:null;\n if(l.st==='pret'&&!l.vte){toast('Indiquez la date de VTE');return}\n if(l.st==='cours'&&(!l.dr||!l.eq)){toast('En cours : d\u00e9but r\u00e9el et \u00e9quipe obligatoires');return}\n if(l.st==='fini'&&!l.dr){l.dr=l.fr||TODAY}if(l.st==='fini'&&!l.fr)l.fr=TODAY;\n if(isNew)S.logs.push(l);closeM();recalc();render();toast('Enregistr\u00e9 \u00b7 planning recalcul\u00e9')}\nconst closeM=()=>$('modal').classList.remove('on');\n\n/* ---------- \u00e9quipes ---------- */\nfunction vTeams(){const T=S.teams,t0=P.t0;\n const hm=T.filter(t=>t.actif).map(t=>`<div style=\"display:grid;grid-template-columns:130px repeat(12,1fr);gap:3px;align-items:center\"><span style=\"font-size:12px\"><b style=\"color:${t.coul}\">\u25cf</b> ${esc(t.nom)}</span>${Array.from({length:12},(_,w)=>{let n=0,c=0;for(let k=t0+w*5;k<t0+w*5+5&&k<WD.length;k++){c++;if(P.busy[t.id][k]===1)n++}const v=c?Math.round(n/c*100):0;return `<div class=\"hc\" style=\"background:${v>95?'#7f1d1d':v>=60?'#14532d':v>0?'#3b2f0b':'#1e293b'}\">${v}</div>`}).join('')}</div>`).join('');\n const hours=T.filter(t=>t.actif).reduce((s,t)=>s+t.eff*HJ.reduce((a,b)=>a+b,0),0);\n return `<div class=\"vh\"><div><h1>\u00c9quipes & ressources</h1><p class=\"sub\">Capacit\u00e9 : ${hours.toLocaleString('fr-FR')} h / semaine (7,75 h du lundi au jeudi, 7 h le vendredi)</p></div><div class=\"tools\"><button class=\"btn p\" data-a=\"tadd\">+ \u00c9quipe</button></div></div>\n <div class=\"card\"><h2>Taux d'occupation par semaine (%)</h2><div class=\"hm\"><div style=\"display:grid;grid-template-columns:130px repeat(12,1fr);gap:3px\"><span></span>${Array.from({length:12},(_,w)=>`<span class=\"note\" style=\"text-align:center\">S${weekN(WD[Math.min(WD.length-1,t0+w*5)])}</span>`).join('')}</div>${hm}</div></div>\n <div class=\"card sc\"><table><thead><tr><th>Actif</th><th>Nom</th><th>M\u00e9tier</th><th>Statut</th><th>Effectif</th><th>Couleur</th><th></th></tr></thead><tbody>${T.map(t=>`<tr><td><input type=\"checkbox\" data-tf=\"actif\" data-id=\"${t.id}\" ${t.actif?'checked':''}></td><td><input data-tf=\"nom\" data-id=\"${t.id}\" value=\"${esc(t.nom)}\"></td><td><select data-tf=\"comp\" data-id=\"${t.id}\"><option value=\"TCE\" ${t.comp==='TCE'?'selected':''}>TCE</option><option value=\"MEN\" ${t.comp==='MEN'?'selected':''}>Menuiseries</option></select></td><td><select data-tf=\"type\" data-id=\"${t.id}\">${['Interne','Sous-traitant','Int\u00e9rim'].map(x=>`<option ${t.type===x?'selected':''}>${x}</option>`).join('')}</select></td><td><input type=\"number\" min=\"1\" data-tf=\"eff\" data-id=\"${t.id}\" value=\"${t.eff}\" style=\"width:80px\"></td><td><input type=\"color\" data-tf=\"coul\" data-id=\"${t.id}\" value=\"${esc(t.coul)}\"></td><td><button class=\"btn s d\" data-a=\"tdel\" data-id=\"${t.id}\">\u2715</button></td></tr>`).join('')}</tbody></table></div>\n <div class=\"card\"><h2>\u26d4 Indisponibilit\u00e9s (cong\u00e9s, formation, autre chantier)</h2>${(S.abs||[]).map(a=>`<div class=\"risk\" style=\"cursor:default\"><span class=\"sev b\"></span><span><b>${esc((team(a.t)||{}).nom||a.t)}</b> \u00b7 du ${fd(a.du)} au ${fd(a.au)}<small>${esc(a.motif)}</small></span><button class=\"btn s d\" data-a=\"adel\" data-id=\"${a.id}\">\u2715</button></div>`).join('')||'<p class=\"note\">Aucune.</p>'}\n <div class=\"form\" style=\"margin-top:10px\"><label>\u00c9quipe<select id=\"a_t\">${T.map(t=>`<option value=\"${t.id}\">${esc(t.nom)}</option>`).join('')}</select></label><label>Du<input type=\"date\" id=\"a_du\"></label><label>Au<input type=\"date\" id=\"a_au\"></label><label>Motif<input id=\"a_m\" placeholder=\"Cong\u00e9s, formation SS4\u2026\"></label></div><div class=\"tools\" style=\"margin-top:10px\"><button class=\"btn\" data-a=\"aadd\">Ajouter l'indisponibilit\u00e9</button></div></div>`}\n\n/* ---------- simulateur ---------- */\nlet SIM={tce:0,men:0,menSem:null,reserve:null,abs:'',du:'',au:'',pen:null,res:null};\nfunction vSim(){const c=S.cfg,v=k=>SIM[k]===null?c[k==='pen'?'penJour':k]:SIM[k];\n const res=SIM.res;\n const row=(lab,a,b,good,fmt)=>{const d=fmt===fd?Math.round((D(b)-D(a))/864e5):b-a;return `<tr><td>${lab}</td><td>${fmt(a)}</td><td>${fmt(b)}</td><td class=\"${d===0?'':((d<0)===good?'up':'dn')}\">${d===0?'=':(d>0?'+':'')+(fmt===eur?eur(d):fmt===fd?d+' j':d)}</td></tr>`};\n return `<div class=\"vh\"><div><h1>Simulateur \u00ab et si\u2026 \u00bb</h1><p class=\"sub\">Testez une d\u00e9cision avant de la prendre : le moteur recalcule tout le chantier en une fraction de seconde.</p></div></div>\n <div class=\"g2\"><div class=\"card\"><h2>Hypoth\u00e8ses</h2><div class=\"form\">\n <label>\u00c9quipes TCE en plus / en moins<input type=\"number\" id=\"s_tce\" value=\"${SIM.tce}\" min=\"-5\" max=\"10\"></label>\n <label>\u00c9quipes menuiseries en plus / en moins<input type=\"number\" id=\"s_men\" value=\"${SIM.men}\" min=\"-5\" max=\"10\"></label>\n <label>D\u00e9lai de livraison menuiseries (semaines)<input type=\"number\" id=\"s_menSem\" value=\"${v('menSem')}\" min=\"1\" max=\"20\"></label>\n <label>Effectif r\u00e9serv\u00e9 au rattrapage (%)<input type=\"number\" id=\"s_reserve\" value=\"${v('reserve')}\" min=\"0\" max=\"80\"></label>\n <label>P\u00e9nalit\u00e9 par jour de retard (\u20ac)<input type=\"number\" id=\"s_pen\" value=\"${v('pen')}\" min=\"0\"></label>\n <label>\u00c9quipe absente<select id=\"s_abs\"><option value=\"\">Aucune</option>${S.teams.filter(t=>t.actif).map(t=>`<option value=\"${t.id}\" ${SIM.abs===t.id?'selected':''}>${esc(t.nom)}</option>`).join('')}</select></label>\n <label>Absente du<input type=\"date\" id=\"s_du\" value=\"${esc(SIM.du)}\"></label><label>au<input type=\"date\" id=\"s_au\" value=\"${esc(SIM.au)}\"></label></div>\n <div class=\"tools\" style=\"margin-top:12px\"><button class=\"btn p\" data-a=\"simrun\">\u25b6 Lancer la simulation</button><button class=\"btn\" data-a=\"simreset\">R\u00e9initialiser</button>${res?'<button class=\"btn\" data-a=\"simapply\">\u2705 Appliquer au planning r\u00e9el</button>':''}</div></div>\n <div class=\"card\"><h2>R\u00e9sultat</h2>${res?`<div class=\"sc\"><table class=\"cmp\"><thead><tr><th>Indicateur</th><th>Actuel</th><th>Simul\u00e9</th><th>\u00c9cart</th></tr></thead><tbody>\n ${row('Fin pr\u00e9vue des travaux',res.a.fin,res.b.fin,true,fd)}${row('Logements hors d\u00e9lai',res.a.late,res.b.late,true,x=>x)}${row('Jours de retard cumul\u00e9s',res.a.lateD,res.b.lateD,true,x=>x)}${row('P\u00e9nalit\u00e9s estim\u00e9es',res.a.pen,res.b.pen,true,eur)}${row('Charge moyenne 12 sem. (%)',res.a.ch,res.b.ch,false,x=>x)}</tbody></table></div>\n <div class=\"verdict\">${res.txt}</div>`:'<p class=\"note\">R\u00e9glez les hypoth\u00e8ses puis lancez la simulation.</p>'}</div></div>\n <div class=\"card\"><h2>Id\u00e9es de simulations</h2><p class=\"note\">\u2022 Combien de p\u00e9nalit\u00e9s \u00e9vite une \u00e9quipe TCE de plus ? \u00b7 \u2022 Que se passe-t-il si le fournisseur passe \u00e0 8 semaines ? \u00b7 \u2022 Peut-on se passer d'une \u00e9quipe pendant les cong\u00e9s ? \u00b7 \u2022 Faut-il garder 30 % de l'effectif pour le rattrapage ?</p></div>`}\nfunction simRun(){const g=id=>$(id).value;SIM.tce=+g('s_tce')||0;SIM.men=+g('s_men')||0;SIM.menSem=+g('s_menSem');SIM.reserve=+g('s_reserve');SIM.pen=+g('s_pen');SIM.abs=g('s_abs');SIM.du=g('s_du');SIM.au=g('s_au');\n const st=JSON.parse(JSON.stringify(S));st.cfg.menSem=SIM.menSem;st.cfg.reserve=SIM.reserve;st.cfg.penJour=SIM.pen;\n const addT=(comp,n)=>{if(n>0)for(let i=0;i<n;i++)st.teams.push({id:'SIM'+comp+i,nom:'Renfort '+(comp==='MEN'?'menuiseries ':'TCE ')+(i+1),eff:3,comp,type:'Int\u00e9rim',coul:comp==='MEN'?'#A16207':'#64748B',actif:true});\n  else if(n<0){let k=-n;for(let i=st.teams.length-1;i>=0&&k>0;i--)if(st.teams[i].actif&&st.teams[i].comp===comp){st.teams[i].actif=false;k--}}};\n addT('TCE',SIM.tce);addT('MEN',SIM.men);if(SIM.abs&&SIM.du&&SIM.au)st.abs=[...(st.abs||[]),{id:'sim',t:SIM.abs,du:SIM.du,au:SIM.au,motif:'Simulation'}];\n const base=plan({...S,cfg:{...S.cfg,penJour:SIM.pen}}),b=plan(st),avg=a=>Math.round(a.reduce((x,y)=>x+y,0)/a.length*100);\n const A={fin:base.fin,late:base.late,lateD:base.lateD,pen:base.pen,ch:avg(base.charge)},B={fin:b.fin,late:b.late,lateD:b.lateD,pen:b.pen,ch:avg(b.charge)};\n const dj=Math.round((D(B.fin)-D(A.fin))/864e5),dp=B.pen-A.pen;\n let txt=`<b>Verdict :</b> fin ${dj<0?'avanc\u00e9e de '+(-dj)+' jours':dj>0?'retard\u00e9e de '+dj+' jours':'inchang\u00e9e'}, ${B.late-A.late<0?(A.late-B.late)+' logement(s) remis dans les d\u00e9lais':B.late>A.late?(B.late-A.late)+' logement(s) suppl\u00e9mentaire(s) hors d\u00e9lai':'m\u00eame nombre de logements hors d\u00e9lai'}, p\u00e9nalit\u00e9s ${dp<0?'r\u00e9duites de '+eur(-dp):dp>0?'augment\u00e9es de '+eur(dp):'identiques'}.`;\n if(SIM.tce>0&&dp<0)txt+=` Chaque \u00e9quipe ajout\u00e9e \u00e9vite environ <b>${eur(-dp/SIM.tce)}</b> de p\u00e9nalit\u00e9s : \u00e0 comparer au co\u00fbt d'une \u00e9quipe sur la p\u00e9riode.`;\n if(B.ch<55)txt+=' \u26a0\ufe0f Charge faible : risque de sous-activit\u00e9 des \u00e9quipes.';if(B.ch>95)txt+=' \u26a0\ufe0f Surcharge : planning tendu, aucune marge pour les al\u00e9as.';\n SIM.res={a:A,b:B,txt,st};render()}\nfunction simApply(){const st=SIM.res&&SIM.res.st;if(!st)return;if(!confirm('Appliquer ces hypoth\u00e8ses au planning r\u00e9el ?'))return;\n S.cfg.menSem=st.cfg.menSem;S.cfg.reserve=st.cfg.reserve;S.cfg.penJour=st.cfg.penJour;\n S.teams=st.teams.map(t=>t.id.startsWith('SIM')?{...t,id:'T'+uid()}:t);SIM={tce:0,men:0,menSem:null,reserve:null,abs:'',du:'',au:'',pen:null,res:null};recalc();S.view='rail';render();toast('Appliqu\u00e9')}\n\n/* ---------- mix produit ---------- */\nfunction vMix(){const A=L().filter(l=>l.vte),sc=Object.fromEntries(S.scen.map(s=>[s.id,s]));\n const byS=S.scen.map(s=>({s,n:A.filter(l=>l.sc===s.id).length})),mx=Math.max(1,...byS.map(x=>x.n));\n const months=[...new Set(A.map(l=>l.vte.slice(0,7)))].sort().slice(-8);\n const P2=[['men','Menuiseries','#C9A227'],['mext','MEXT','#F97316'],['vmc','VMC','#06B6D4'],['souf','Soufflage','#8B5CF6'],['porte','Porte BS','#22C55E']];\n const rest=L().filter(l=>l.st!=='fini'),jEq=rest.reduce((s,l)=>s+(+(sc[l.sc]||{}).duree||3),0),nT=S.teams.filter(t=>t.actif&&t.comp!=='MEN').length,sem=nT?Math.ceil(jEq/(nT*5)):0;\n return `<div class=\"vh\"><div><h1>Mix produit</h1><p class=\"sub\">Composition du panier de travaux et charge restante</p></div></div>\n <div class=\"kpis\"><div class=\"k o\"><b>${jEq}</b><span>jours-\u00e9quipe restants</span></div><div class=\"k\"><b>${nT}</b><span>\u00e9quipes TCE actives</span></div><div class=\"k ${sem>20?'a':'g'}\"><b>${sem} sem.</b><span>de travail au rythme actuel</span></div><div class=\"k\"><b>${A.length?(A.reduce((s,l)=>s+(+(sc[l.sc]||{}).duree||3),0)/A.length).toFixed(1).replace('.',','):0} j</b><span>dur\u00e9e moyenne par logement</span></div></div>\n <div class=\"g2\"><div class=\"card\"><h2>R\u00e9partition par sc\u00e9nario</h2>${byS.map(x=>`<div style=\"display:grid;grid-template-columns:150px 1fr 40px;gap:8px;align-items:center;margin:6px 0\"><span style=\"font-size:12.5px\">${esc(x.s.id+' \u00b7 '+x.s.nom)}</span><div style=\"background:var(--bg);border-radius:5px;height:18px\"><div style=\"width:${x.n/mx*100}%;height:100%;border-radius:5px;background:${x.s.men?'#C9A227':'#3B82F6'}\"></div></div><b class=\"num\">${x.n}</b></div>`).join('')}</div>\n <div class=\"card\"><h2>Part des prestations par mois de VTE</h2><div class=\"sc\"><table><thead><tr><th>Mois</th><th>VTE</th>${P2.map(p=>`<th>${p[1]}</th>`).join('')}</tr></thead><tbody>${months.map(m=>{const M=A.filter(l=>l.vte.startsWith(m));return `<tr><td>${D(m+'-15').toLocaleDateString('fr-FR',{month:'short',year:'2-digit'})}</td><td class=\"num\">${M.length}</td>${P2.map(p=>{const v=M.length?Math.round(M.filter(l=>l[p[0]]).length/M.length*100):0;return `<td><div style=\"display:flex;align-items:center;gap:6px\"><div style=\"width:${v*.6}px;height:10px;border-radius:3px;background:${p[2]}\"></div><span class=\"num\">${v}%</span></div></td>`}).join('')}</tr>`}).join('')}</tbody></table></div></div></div>`}\n\n/* ---------- r\u00e9glages, import, export ---------- */\nfunction vSet(){const c=S.cfg;\n return `<div class=\"vh\"><div><h1>R\u00e9glages</h1><p class=\"sub\">Contraintes du chantier : tout changement recalcule le planning.</p></div></div>\n <div class=\"card\"><h2>Chantier & contraintes</h2><div class=\"form\">\n ${[['nom','Nom du chantier','text'],['sous','Sous-titre','text'],['prioLot','Lot prioritaire','text'],['reserve','Effectif r\u00e9serv\u00e9 au rattrapage (%)','number'],['penJour','P\u00e9nalit\u00e9 par jour de retard (\u20ac)','number'],['menSem','D\u00e9lai de fabrication menuiseries (semaines)','number'],['cmdJ','Commande menuiseries apr\u00e8s la VTE (jours ouvr\u00e9s)','number'],['menPose','Dur\u00e9e de pose menuiseries (jours)','number'],['vmcCap','Capacit\u00e9 VMC (logements / jour)','number'],['soufCap','Capacit\u00e9 soufflage (logements / jour)','number']].map(([k,n,t])=>`<label>${n}<input type=\"${t}\" data-cfg=\"${k}\" value=\"${esc(c[k])}\"></label>`).join('')}\n </div><div class=\"chk\" style=\"margin-top:10px\"><label><input type=\"checkbox\" data-cfg=\"regroup\" ${c.regroup?'checked':''}> Regrouper les logements par rue (tourn\u00e9es)</label></div></div>\n <div class=\"card\"><h2>Sc\u00e9narios (d\u00e9lais contractuels et dur\u00e9es)</h2><p class=\"note\">D\u00e9lai = jours ouvr\u00e9s entre la VTE et la fin exig\u00e9e. Dur\u00e9e = jours de travail d'une \u00e9quipe TCE. \u00c0 caler sur votre onglet \u00ab Donn\u00e9es Sc\u00e9narios \u00bb.</p><div class=\"sc\"><table><thead><tr><th>Code</th><th>Nom</th><th>D\u00e9lai (j ouvr\u00e9s)</th><th>Dur\u00e9e (j)</th><th>Menuiseries</th><th></th></tr></thead><tbody>${S.scen.map((s,i)=>`<tr><td><input data-sc=\"id\" data-i=\"${i}\" value=\"${esc(s.id)}\" style=\"width:80px\"></td><td><input data-sc=\"nom\" data-i=\"${i}\" value=\"${esc(s.nom)}\"></td><td><input type=\"number\" data-sc=\"delai\" data-i=\"${i}\" value=\"${s.delai}\" style=\"width:90px\"></td><td><input type=\"number\" data-sc=\"duree\" data-i=\"${i}\" value=\"${s.duree}\" style=\"width:80px\"></td><td><input type=\"checkbox\" data-sc=\"men\" data-i=\"${i}\" ${s.men?'checked':''}></td><td><button class=\"btn s d\" data-a=\"scdel\" data-i=\"${i}\">\u2715</button></td></tr>`).join('')}</tbody></table></div><div class=\"tools\" style=\"margin-top:8px\"><button class=\"btn\" data-a=\"scadd\">+ Sc\u00e9nario</button></div></div>\n <div class=\"card\"><h2>Fermetures du chantier (cong\u00e9s collectifs)</h2>${(c.ferm||[]).map((f,i)=>`<div class=\"note\">\u2022 ${fd(f.du)} \u2192 ${fd(f.au)} ${esc(f.lib||'')} <button class=\"btn s d\" data-a=\"fdelc\" data-i=\"${i}\">\u2715</button></div>`).join('')||'<p class=\"note\">Aucune. Les jours f\u00e9ri\u00e9s fran\u00e7ais sont d\u00e9j\u00e0 exclus automatiquement.</p>'}\n <div class=\"form\" style=\"margin-top:8px\"><label>Du<input type=\"date\" id=\"c_du\"></label><label>Au<input type=\"date\" id=\"c_au\"></label><label>Libell\u00e9<input id=\"c_lib\" placeholder=\"Cong\u00e9s de No\u00ebl\"></label></div><div class=\"tools\" style=\"margin-top:8px\"><button class=\"btn\" data-a=\"faddc\">Ajouter</button></div></div>\n <div class=\"card\"><h2>\ud83d\udd04 Donn\u00e9es</h2><p class=\"note\">Les logements, VTE, VTS, sc\u00e9narios, dates limites et blocages (diag, commande + PGC, locataire) viennent directement d'\u00c9volud et de Gamma, synchronis\u00e9s avec le serveur. Aucune saisie en double. Vos r\u00e9glages, \u00e9quipes, absences et \u00e9pinglages sont partag\u00e9s avec tous les appareils.</p><div class=\"tools\"><button class=\"btn\" data-a=\"csv\">\u2b07 Export planning (CSV)</button></div></div>`}\nconst norm=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');\nconst pDate=s=>{s=String(s||'').trim();let m=s.match(/^(\\d{1,2})[\\/.-](\\d{1,2})[\\/.-](\\d{2,4})/);if(m){const y=m[3].length===2?'20'+m[3]:m[3];return `${y}-${pad(m[2])}-${pad(m[1])}`}m=s.match(/^(\\d{4})-(\\d{2})-(\\d{2})/);if(m)return m[0];if(/^\\d{5}$/.test(s)){const d=new Date(Date.UTC(1899,11,30)+(+s)*864e5);return iso(new Date(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),12))}return ''};\nconst pBool=s=>/^(oui|o|x|1|true|vrai|yes|ok)$/i.test(String(s||'').trim());\nfunction doImport(mode){const txt=$('imp').value.trim();if(!txt)return toast('Rien \u00e0 importer');\n const lines=txt.split(/\\r?\\n/).filter(x=>x.trim()),sep=lines[0].includes('\\t')?'\\t':lines[0].includes(';')?';':',';\n const H=lines[0].split(sep).map(norm);\n const MAP={ug:['ug','codeug','logement','numug'],num:['n','no','numero','num'],rue:['rue','adresse','voie'],com:['commune','ville'],lot:['lot','tranche','evolud'],sc:['scenario','scen','sc'],vte:['vte','datevte','vtefaite','datevtefaite'],rdv:['rdvvte','rdv','datervdvte'],cmd:['commandemenuiseries','commande','cmdmenuiseries','datecommande'],men:['menuiseries','menuiserie','men'],mext:['mext'],vmc:['vmc','vmr'],souf:['soufflage','souf'],porte:['porte','portebs'],st:['statut','etat'],dr:['debutreel','debut','demarrage'],fr:['finreelle','fin','reception'],eq:['equipe'],bloq:['blocage','motifblocage','bloque']};\n const col={};Object.entries(MAP).forEach(([k,a])=>{const i=H.findIndex(h=>a.includes(h));if(i>=0)col[k]=i});\n if(col.ug===undefined)return toast('Colonne \u00ab UG \u00bb introuvable');\n const stMap=v=>{v=norm(v);if(/termin|fini|recep|livr/.test(v))return 'fini';if(/cours/.test(v))return 'cours';if(/bloq/.test(v))return 'bloque';if(/attente|afaire|prevue/.test(v))return 'attente';return ''};\n let n=0,u=0;const out=mode==='rep'?[]:S.logs;\n lines.slice(1).forEach(line=>{const c=line.split(sep),g=k=>col[k]!==undefined?(c[col[k]]||'').trim():'';const ug=g('ug');if(!ug)return;\n  let l=out.find(x=>x.ug===ug);const isN=!l;if(isN)l={id:uid(),ug,num:'',rue:'',com:'',lot:'\u00c9volud 1',sc:S.scen[0]?.id||'',men:false,mext:false,vmc:false,souf:false,porte:false,vte:'',rdv:'',cmd:'',dr:'',fr:'',eq:'',bloq:'',menOK:false,note:'',st:'attente'};\n  ['num','rue','com','bloq'].forEach(k=>{if(col[k]!==undefined)l[k]=g(k)});\n  if(col.lot!==undefined){const v=g('lot');l.lot=/2/.test(v)?'\u00c9volud 2':'\u00c9volud 1'}\n  if(col.sc!==undefined){const v=g('sc').toUpperCase().replace(/^SC(ENARIO)?\\s*/,'S').replace(/^(\\d)/,'S$1');l.sc=v}\n  ['vte','rdv','cmd','dr','fr'].forEach(k=>{if(col[k]!==undefined)l[k]=pDate(g(k))});\n  ['men','mext','vmc','souf','porte'].forEach(k=>{if(col[k]!==undefined)l[k]=pBool(g(k))});\n  if(col.eq!==undefined){const v=norm(g('eq'));const t=S.teams.find(t=>norm(t.nom)===v||norm(t.id)===v);if(t)l.eq=t.id}\n  const s=col.st!==undefined?stMap(g('st')):'';l.st=s||(l.fr?'fini':l.dr&&l.eq?'cours':l.bloq?'bloque':l.vte?'pret':'attente');\n  if(l.st==='cours'&&(!l.dr||!l.eq))l.st=l.vte?'pret':'attente';if(l.st==='pret'&&!l.vte)l.st='attente';\n  if(l.sc&&!S.scen.some(x=>x.id===l.sc))S.scen.push({id:l.sc,nom:'Sc\u00e9nario '+l.sc+' (\u00e0 compl\u00e9ter)',delai:30,duree:4,men:l.men});\n  if(isN){out.push(l);n++}else u++});\n S.logs=out;S.demo=false;$('imp').value='';recalc();render();toast(`${n} ajout\u00e9(s), ${u} mis \u00e0 jour`)}\nfunction dl(name,data,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}\nfunction csv(){const q=v=>'\"'+String(v??'').replace(/\"/g,'\"\"')+'\"';\n const rows=[['UG','N\u00b0','Rue','Commune','Lot','Sc\u00e9nario','Statut','VTE','\u00c9ch\u00e9ance','D\u00e9but pr\u00e9vu','Fin pr\u00e9vue','\u00c9quipe','Marge (j)','Retard (j)','P\u00e9nalit\u00e9 estim\u00e9e','VMC','Soufflage','Livraison menuiseries','Pose menuiseries','Blocage']];\n L().forEach(l=>{const r=P.R[l.id]||{},t=team(r.t);rows.push([l.ug,l.num,l.rue,l.com,l.lot,l.sc,ST[l.st],fd(l.vte),fd(r.dl||P.dlOf(l)),r.s!==undefined?fd(WD[r.s]):'',r.s!==undefined?fd(WD[l.st==='fini'?r.e:r.end]):'',t?t.nom:'',l.st==='fini'?'':(r.marge??''),r.late||'',r.late?Math.round(r.late*S.cfg.penJour):'',r.vmc!==undefined?fd(WD[r.vmc]):'',r.souf!==undefined?fd(WD[r.souf]):'',r.lv?fd(r.lv):'',r.men?fd(WD[r.men.s]):'',l.bloq])});\n dl('EVOLUD_planning_'+TODAY+'.csv','\ufeff'+rows.map(r=>r.map(q).join(';')).join('\\r\\n'),'text/csv;charset=utf-8');toast('Export t\u00e9l\u00e9charg\u00e9')}\nfunction textModal(title,txt){$('mbox').innerHTML=`<div class=\"mt\"><h2 style=\"margin:0\">${esc(title)}</h2><button class=\"btn\" data-a=\"close\">Fermer</button></div><textarea id=\"tm\" rows=\"18\" style=\"font-family:var(--mono);font-size:12.5px\">${esc(txt)}</textarea><div class=\"tools\" style=\"margin-top:10px\"><button class=\"btn p\" data-a=\"copy\">Copier</button>${navigator.share?'<button class=\"btn\" data-a=\"share\">Partager (mail, WhatsApp\u2026)</button>':''}</div>`;$('modal').classList.add('on')}\nfunction brief(){const w0=wIdx(monday(addD(TODAY,7))),w1=w0+5,T=S.teams.filter(t=>t.actif);\n let t=`ORDRE DE MARCHE \u2014 SEMAINE ${weekN(WD[w0])} (du ${fd(WD[w0])} au ${fd(WD[w1-1])})\\n${S.cfg.nom} \u00b7 ${S.cfg.sous}\\n\\n`;\n T.forEach(tm=>{const J=L().filter(l=>{const r=P.R[l.id];return r&&l.st!=='fini'&&((r.t===tm.id&&r.s<w1&&r.e>=w0)||(r.men&&r.men.t===tm.id&&r.men.s<w1&&r.men.e>=w0))});\n  t+=`\u25b6 ${tm.nom.toUpperCase()} (${tm.eff} pers.)\\n`+(J.length?J.sort((a,b)=>P.R[a.id].s-P.R[b.id].s).map(l=>{const r=P.R[l.id],isM=r.men&&r.men.t===tm.id;return `  \u2022 ${isM?fdl(WD[r.men.s])+' : POSE MENUISERIES':fdl(WD[Math.max(r.s,w0)])+' \u2192 '+fdl(WD[Math.min(r.e,w1-1)])} \u00b7 ${lName(l)} (UG ${l.ug}) \u00b7 ${l.sc}${!isM&&l.vmc?' \u00b7 VMC le '+fdl(WD[r.vmc]):''}`}).join('\\n'):'  \u2022 Disponible')+'\\n\\n'});\n return t+`Con\u00e7u et d\u00e9velopp\u00e9 par Sa\u00efd OUFQIR \u2014 EVOLUD Planification`}\nfunction cot(){const w0=wIdx(monday(addD(TODAY,7))),w1=w0+10;const V=L().filter(l=>{const r=P.R[l.id];return r&&r.vmc!==undefined&&r.vmc>=P.t0&&r.vmc<w1&&l.st!=='fini'}).sort((a,b)=>P.R[a.id].vmc-P.R[b.id].vmc);\n const Sf=L().filter(l=>{const r=P.R[l.id];return r&&r.souf!==undefined&&r.souf>=P.t0&&r.souf<w1&&l.st!=='fini'}).sort((a,b)=>P.R[a.id].souf-P.R[b.id].souf);\n return `PLANNING COTRAITANTS \u2014 ${S.cfg.nom}\\n\u00c9dit\u00e9 le ${fd(TODAY)} \u00b7 p\u00e9riode jusqu'au ${fd(WD[w1-1])}\\n\\nVMC (intervention le jour du d\u00e9marrage)\\n${V.map(l=>`  \u2022 ${fdl(WD[P.R[l.id].vmc])} \u00b7 ${lName(l)} \u00b7 UG ${l.ug}`).join('\\n')||'  \u2022 Aucune'}\\n\\nSOUFFLAGE (toujours apr\u00e8s la VMC \u2014 RDV locataire \u00e0 prendre par le souffleur)\\n${Sf.map(l=>`  \u2022 \u00e0 partir du ${fdl(WD[P.R[l.id].souf])} \u00b7 ${lName(l)} \u00b7 UG ${l.ug}`).join('\\n')||'  \u2022 Aucun'}\\n\\nCon\u00e7u et d\u00e9velopp\u00e9 par Sa\u00efd OUFQIR \u2014 EVOLUD Planification`}\n\n/* ---------- \u00e9v\u00e9nements ---------- */\ndocument.addEventListener('click',e=>{const v=e.target.closest('[data-v]');if(v){S.view=v.dataset.v;save();render();scrollTo(0,0);return}\n const g=e.target.closest('[data-go]');if(g){S.view=g.dataset.go;if(g.dataset.f)F={q:'',st:g.dataset.f,com:'',lot:'',r:''};save();render();scrollTo(0,0);return}\n const o=e.target.closest('[data-o]');if(o&&!e.target.closest('[data-a]')){fiche(o.dataset.o);return}\n if(e.target.id==='modal'){closeM();return}\n const b=e.target.closest('[data-a]');if(!b)return;const a=b.dataset.a,id=b.dataset.id;\n const act={close:closeM,new:()=>fiche(null),fsave:()=>fsave(id,!!b.dataset.new),\n  fdel:()=>{if(!confirm('Supprimer ce logement ?'))return;S.logs=S.logs.filter(l=>l.id!==id);closeM();recalc();render()},\n  csv,print:()=>window.print(),brief:()=>textModal('Ordre de marche \u2014 semaine prochaine',brief()),cot:()=>textModal('Planning cotraitants (VMC / soufflage)',cot()),\n  copy:async()=>{const v=$('tm').value;try{await navigator.clipboard.writeText(v);toast('Copi\u00e9')}catch(x){$('tm').select();document.execCommand('copy');toast('Copi\u00e9')}},\n  share:async()=>{try{await navigator.share({text:$('tm').value})}catch(x){}},\n  nodemo:()=>{if(!confirm('Vider les logements de d\u00e9monstration ?'))return;S.logs=[];S.demo=false;recalc();S.view='set';render()},\n  reset:()=>{if(!confirm('Tout effacer et recharger la d\u00e9mo ?'))return;try{localStorage.removeItem(LSK)}catch(x){}load();buildWD();recalc();render()},\n  tadd:()=>{S.teams.push({id:'T'+uid(),nom:'Nouvelle \u00e9quipe',eff:2,comp:'TCE',type:'Interne',coul:'#14B8A6',actif:true});recalc();render()},\n  tdel:()=>{if(!confirm('Supprimer cette \u00e9quipe ?'))return;S.teams=S.teams.filter(t=>t.id!==id);recalc();render()},\n  aadd:()=>{const du=$('a_du').value,au=$('a_au').value;if(!du||!au||au<du)return toast('Dates invalides');S.abs.push({id:uid(),t:$('a_t').value,du,au,motif:$('a_m').value});recalc();render()},\n  adel:()=>{S.abs=S.abs.filter(x=>x.id!==id);recalc();render()},\n  scadd:()=>{S.scen.push({id:'S'+(S.scen.length+1),nom:'Nouveau sc\u00e9nario',delai:30,duree:4,men:false});recalc();render()},\n  scdel:()=>{S.scen.splice(+b.dataset.i,1);recalc();render()},\n  faddc:()=>{const du=$('c_du').value,au=$('c_au').value;if(!du||!au||au<du)return toast('Dates invalides');S.cfg.ferm.push({du,au,lib:$('c_lib').value});buildWD();recalc();render()},\n  fdelc:()=>{S.cfg.ferm.splice(+b.dataset.i,1);buildWD();recalc();render()},\n  imp:()=>{if(b.dataset.m==='rep'&&!confirm('Remplacer TOUS les logements par ceux coll\u00e9s ?'))return;doImport(b.dataset.m)},\n  bak:()=>dl('EVOLUD_planification_sauvegarde_'+TODAY+'.json',JSON.stringify(S),'application/json'),\n  simrun:simRun,simapply:simApply,simreset:()=>{SIM={tce:0,men:0,menSem:null,reserve:null,abs:'',du:'',au:'',pen:null,res:null};render()}};\n if(act[a])act[a]()});\ndocument.addEventListener('change',e=>{const t=e.target;\n if(t.dataset.cfg){const k=t.dataset.cfg;S.cfg[k]=t.type==='checkbox'?t.checked:t.type==='number'?(+t.value||0):t.value;recalc();render();toast('Planning recalcul\u00e9')}\n else if(t.dataset.tf){const tm=team(t.dataset.id);if(!tm)return;const k=t.dataset.tf;tm[k]=t.type==='checkbox'?t.checked:k==='eff'?Math.max(1,+t.value||1):t.value;recalc();render()}\n else if(t.dataset.sc){const s=S.scen[+t.dataset.i],k=t.dataset.sc;const old=s.id;s[k]=t.type==='checkbox'?t.checked:t.type==='number'?(+t.value||0):t.value.trim();if(k==='id')S.logs.forEach(l=>{if(l.sc===old)l.sc=s.id});recalc();render()}\n else if(t.id==='vue'){S.cfg.vue=+t.value;save();render()}\n else if(['fst','fcom','flot','fr'].includes(t.id)){F[{fst:'st',fcom:'com',flot:'lot',fr:'r'}[t.id]]=t.value;render()}\n else if(t.id==='rst'&&t.files[0]){const r=new FileReader();r.onload=()=>{try{const x=JSON.parse(r.result);if(!x.logs)throw 0;S=x;S.cfg={...defCfg(),...x.cfg};S.abs=S.abs||[];buildWD();recalc();render();toast('Sauvegarde restaur\u00e9e')}catch(err){toast('Fichier invalide')}};r.readAsText(t.files[0])}});\ndocument.addEventListener('input',e=>{if(e.target.id==='fq'){F.q=e.target.value;const p=e.target.selectionStart;render();const n=$('fq');n.focus();n.setSelectionRange(p,p)}});\ndocument.addEventListener('keydown',e=>{if(e.key==='Escape')closeM()});\nfunction tick(){$('clock').textContent=new Date().toLocaleString('fr-FR',{weekday:'short',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})+' \u00b7 S'+weekN(TODAY)}\nload();buildWD();recalc();render();tick();setInterval(tick,30000);\n</script>\n</body>\n</html>\n";
/* onglet « Données Scénarios » du planning (04/12/2026) : [combles, murs, portes, baies, VMC, rempl. VMC, appro sans A/P, appro avec, travaux de base, global sans, global avec] */
var SCX = { 1: [1,0,0,0,1,0,14,35,13,44,65], 2: [1,0,1,0,1,0,60,60,11,88,88], 3: [1,0,1,1,1,0,60,60,20,97,97], 4: [1,0,0,0,0,0,14,35,3,34,55], 5: [1,0,1,0,0,0,60,60,7,84,84], 6: [1,0,1,1,0,0,60,60,11,88,88], 7: [0,0,0,0,1,0,14,35,7,38,59], 8: [0,0,1,0,1,0,60,60,7,84,84], 9: [0,0,1,1,1,0,60,60,12,89,89], 10: [0,0,0,0,0,1,14,35,2,33,54], 11: [0,0,1,0,0,1,60,60,7,84,84], 12: [0,0,1,1,0,1,60,60,10,87,87], 13: [1,1,1,1,1,0,60,60,24,101,101], 14: [1,1,1,1,1,0,60,60,26,103,103], 15: [1,0,0,0,0,1,14,35,5,36,57] };
var NOMS = ['Combles', 'Murs', 'Portes', 'Baies', 'VMC', 'Rempl. VMC'];
var K = ['lot', 'sc', 'st', 'rdv', 'vte', 'cmd', 'dr', 'fr', 'eq', 'bloq', 'note', 'men', 'mext', 'vmc', 'souf', 'porte', 'menOK', 'pin', 'num', 'rue', 'com'];
var BASE = {}, DERN = '', TMS = null;
var lg = function (ug) { try { return log(ug) || {}; } catch (e) { return {}; } };
var XL = function () { return typeof XLD !== 'undefined' ? XLD : (window.EVO_XLD || {}); };
var auj = function () { try { return today(); } catch (e) { return new Date().toISOString().slice(0, 10); } };
var etat = function () { try { var p = DB.params.planifV1; return p && !p.deleted && p.v ? p.v : {}; } catch (e) { return {}; } };
var commune = function (v) { var n = String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); if (/^\s*\d*\s*bruay/.test(n) || /bruay/.test(n)) return 'Bruay-la-Buissière'; if (/houdain/.test(n)) return 'Houdain'; if (/marles/.test(n)) return 'Marles-les-Mines'; if (/noeux|nœux/.test(n)) return 'Nœux-les-Mines'; return String(v || '').replace(/^\d{5}\s*/, '').trim(); };
function scenarios() {
  var ov = etat().scen || {};
  return Object.keys(SCX).map(function (n) { var x = SCX[n], nom = NOMS.filter(function (k, i) { return x[i]; }).join(' + ') || 'Scénario ' + n, o = ov['S' + n] || {};
    return { id: 'S' + n, nom: o.nom || nom, delai: o.delai != null ? o.delai : Math.round(x[9] * 5 / 7), duree: o.duree != null ? o.duree : Math.max(1, x[8]), men: o.men != null ? o.men : !!x[3] }; });
}
function construire() {
  var G = (window.EvoludGraphes && EvoludGraphes.donnees().L) || [], X = XL(), td = auj();
  return G.map(function (o) {
    var ug = o.ug, l = lg(ug), s = (typeof SEEDMAP !== 'undefined' && SEEDMAP[ug]) || {}, g = (window.GAMMA || {})[ug] || {};
    var a = String(l.a || s.a || g.a || '').trim(), m = a.match(/^(\d+\s*[A-Za-z]?(?:\s*(?:bis|ter))?)\s+(.*)$/i);
    var sc = +(l.s || g.sc || 0), lim = '';
    try { var inf = (window.PDC && PDC.info) ? PDC.info(ug) : null; if (inf && inf.limVTS) lim = inf.limVTS; } catch (e) { }
    var pr = o.pr || [], has = function (re) { return pr.some(function (p) { return re.test(p); }); };
    var xd = (X.D || {})[ug] || [], stx = String(xd[0] || ''), done = xd[2] || [];
    var b = { id: 'u' + ug, ug: ug, num: m ? m[1] : '', rue: m ? m[2] : a, com: commune(l.v || s.v || g.v), lot: String(s.p || l.p || '') === '2027' ? 'Évolud 2' : 'Évolud 1', sc: sc ? 'S' + sc : '',
      st: 'attente', rdv: String(g.vteRdv || '').slice(0, 10), vte: o.vte || '', cmd: '', dr: '', fr: '', eq: '', bloq: '', note: '', pin: null, lim: lim,
      men: has(/^(MEXT|PE|PORTE FENETRE|VELUX)$/), mext: has(/^MEXT$/), vmc: has(/VMC|VMR/), souf: has(/Soufflage/), porte: has(/^(PORTE BS|PE)$/), menOK: done.indexOf('MEXT') >= 0 };
    var wait = false, pgc = false; try { var cv = window.cmdVal && cmdVal(ug); wait = !!(cv && cv.wait); pgc = !!(cv && cv.pgc); } catch (e) { }
    if (o.vts) { b.st = 'fini'; b.dr = o.deb || o.vts; b.fr = o.vts; }
    else if (o.vte && wait) { b.st = 'bloque'; b.bloq = 'Attente commande + PGC du client'; }
    else if (o.vte && /bloquant/i.test(stx)) { b.st = 'bloque'; b.bloq = 'Bloquant locataire'; }
    else if (o.vte && /diag/i.test(stx) && !(X.G || {})[ug]) { b.st = 'bloque'; b.bloq = /ini/i.test(stx) ? 'Attente diag initial' : 'Attente diag complémentaire'; }
    else if (o.deb || o.trv) { b.st = 'cours'; b.dr = o.deb || td; if (!o.deb) b.note = 'Début de travaux non daté dans Gamma (pris = aujourd\'hui)'; }
    else if (o.vte) b.st = 'pret';
    if (pgc && !b.note) b.note = '📄 PGC pas encore reçu (commande reçue)';
    return b;
  });
}
function charger() {
  var E = etat(), ov = E.ov || {}, L = construire(); BASE = {};
  L.forEach(function (b) {
    BASE[b.ug] = JSON.parse(JSON.stringify(b)); var o = ov[b.ug];
    if (o && o.f) Object.keys(o.f).forEach(function (k) { if (K.indexOf(k) < 0) return; if (JSON.stringify(o.b && o.b[k]) === JSON.stringify(BASE[b.ug][k])) b[k] = o.f[k]; });
  });
  (E.extra || []).forEach(function (x) { if (x && x.ug && !BASE[x.ug]) L.push(x); });
  return { cfg: E.cfg || null, teams: E.teams || null, abs: E.abs || [], view: E.view || 'dir', scen: scenarios(), logs: L };
}
function sauver(S) {
  try {
    var ov = {}, extra = [], scen = {};
    (S.logs || []).forEach(function (l) { var b = BASE[l.ug]; if (!b) { extra.push(l); return; } var f = {}, bb = {}, n = 0;
      K.forEach(function (k) { if (JSON.stringify(l[k] == null ? '' : l[k]) !== JSON.stringify(b[k] == null ? '' : b[k])) { f[k] = l[k]; bb[k] = b[k]; n++; } }); if (n) ov[l.ug] = { f: f, b: bb }; });
    var S0 = scenarios(); (S.scen || []).forEach(function (s) { var d = S0.filter(function (x) { return x.id === s.id; })[0]; if (!d || d.nom !== s.nom || +d.delai !== +s.delai || +d.duree !== +s.duree || !!d.men !== !!s.men) scen[s.id] = { nom: s.nom, delai: +s.delai, duree: +s.duree, men: !!s.men }; });
    var v = { cfg: S.cfg, teams: S.teams, abs: S.abs || [], view: S.view, ov: ov, extra: extra, scen: scen }, j = JSON.stringify(v);
    if (j === DERN) return; DERN = j;
    clearTimeout(TMS); TMS = setTimeout(function () { try { v.le = Date.now(); v.par = (window.ME && ME.nom) || ''; upsert('params', { id: 'planifV1', v: v }); } catch (e) { console.warn('planification : sauvegarde', e); } }, 1500);
  } catch (e) { console.warn('planification', e); }
}
function fin() { try { return typeof window.okOps === 'function' ? !!okOps() : can('direction'); } catch (e) { return false; } }
window.EvoludPlanif = { charger: charger, sauver: sauver, fin: fin, construire: construire, scenarios: scenarios };
/* ---------- écran ---------- */
function page() {
  try { if (!(typeof can === 'function' && can('conducteur', 'chef', 'direction'))) return go('#/home'); } catch (e) { }
  try { title('🗓️ Planification'); } catch (e) { }
  var app = document.getElementById('app'); if (!app) return;
  app.innerHTML = '<div id="plxWrap" style="margin:-8px -8px 0;border-radius:14px;overflow:hidden;background:#0F172A"><iframe id="plxF" title="Évolud Planification" style="width:100%;border:0;display:block;background:#0F172A"></iframe></div>';
  var f = document.getElementById('plxF'), taille = function () { if (!document.body.contains(f)) { window.removeEventListener('resize', taille); return; } var t = f.getBoundingClientRect().top, nav = document.querySelector('nav.bottom,.bnav,#bnav,.tabbar'); var nh = nav ? nav.getBoundingClientRect().height : 64; f.style.height = Math.max(420, window.innerHeight - Math.max(0, t) - nh - 6) + 'px'; };
  f.srcdoc = HTML; taille(); window.addEventListener('resize', taille); setTimeout(taille, 300);
}
(window.EVX_READY || Promise.resolve()).then(function () {
  (function reg() { if (typeof routes === 'undefined') return setTimeout(reg, 300);
    routes.planification = page;
    if (routes.planif && !routes.planifv1) { routes.planifv1 = routes.planif; routes.planif = function () { go('#/planification'); }; }
    var gt = routes.geotemp; if (gt && !gt.__plx) { routes.geotemp = function () { var r = gt.apply(this, arguments); try { var a = document.getElementById('app'); if (a && !document.getElementById('plxBan')) a.insertAdjacentHTML('afterbegin', '<div class="card" id="plxBan" style="border-left:5px solid #C9A227"><b>🚆 Le planning de référence est désormais « Planification »</b><div class="small mut">Ce chemin de fer reste disponible pour la synchronisation du planning Excel.</div><a class="btn sm" href="#/planification" style="margin-top:6px">Ouvrir 🗓️ Planification</a></div>'); } catch (e) { } return r; }; routes.geotemp.__plx = 1; }
    if (/^#\/planification/.test(location.hash) && typeof render === 'function') render(); })();
  try { if (window.ACTIONS && ACTIONS.unshift) ACTIONS.unshift(['🗓️ Planification', '#/planification', '🗓️']); } catch (e) { }
  (function grp() { var O = window.EvoludOptions; if (!O || !O.GROUPES) return setTimeout(grp, 500); if (O.GROUPES.__plx) return; O.GROUPES.__plx = 1;
    var g = O.GROUPES.filter(function (x) { return /Pilotage/.test(x[0]); })[0] || O.GROUPES[0]; g[1].unshift(['#/planification', '🗓️', 'Planification', 'logiciel de planification sur mesure : équipes, délais, simulateur']); })();
});
})();

/* Évolud – v6.55 · 🚫 Planning chemin de fer retiré (Saïd 04/12 : « ça sert à rien ») · fait par Saïd OUFQIR
 * - #/geotemp (et les anciens #/planif, #/plangen, #/charge, #/finvts qui y menaient) renvoient vers 🚆 Planification (#/planification).
 * - La synchro du planning Excel, qui était sur cet écran, a maintenant son propre écran : #/syncxl (mêmes boutons, même code outils.js).
 * - Les liens « 🚆 Chemin de fer » sont retirés des écrans ; l'entrée du menu Options est remplacée par « 🔄 Synchroniser le planning Excel ».
 * Le code du chemin de fer reste dans outils.js (rien n'est supprimé), il n'est simplement plus affiché.
 */
(function () {
'use strict';
if (window.__evSansCdf) return; window.__evSansCdf = 1;
function pageSync() {
  try { title('🔄 Planning Excel'); } catch (e) { }
  var box = ''; try { box = typeof xldBox === 'function' ? xldBox() : ''; } catch (e) { box = ''; }
  var app = document.getElementById('app'); if (!app) return;
  app.innerHTML = '<div class="card" style="border-left:5px solid #2e7d32"><h3>🔄 Synchroniser le planning Excel</h3>' +
    '<div class="small mut">Le planning se fait dans <a href="#/monplanning">🗓️ Planification</a>. ' +
    'La synchro du fichier Excel (VTE de l\'appli → fichier, puis fichier → appli) reste ici.</div>' +
    (box || '<div class="small" style="color:#c0581b;margin-top:8px">Module de synchro indisponible : rouvre l\'appli.</div>') + '</div>';
  try { if (typeof xldBind === 'function') xldBind(); } catch (e) { }
}
function nettoie() { try { [].forEach.call(document.querySelectorAll('a[href^="#/geotemp"]'), function (a) { a.remove(); }); } catch (e) { } }
(window.EVX_READY || Promise.resolve()).then(function () {
  var t = 0;
  (function reg() {
    if (typeof routes === 'undefined' || (!routes.planification && t++ < 40)) return setTimeout(reg, 300);
    routes.syncxl = pageSync;
    if (routes.planification) routes.monplanning = routes.planification;   /* outils.js (planNet) efface tout lien commençant par « #/planif » : c'est pour ça que 🚆 Planification n'apparaissait pas. Les liens passent par #/monplanning. */
    var vers = function () { return go(routes.planification ? '#/planification' : '#/syncxl'); };
    routes.geotemp = vers; ['planif', 'plangen', 'charge', 'finvts'].forEach(function (r) { routes[r] = vers; });
    if (/^#\/(geotemp|syncxl|planif|plangen|charge|finvts)\b/.test(location.hash) && typeof render === 'function') render();
  })();
  (function grp() { var O = window.EvoludOptions; if (!O || !O.GROUPES) return setTimeout(grp, 500); if (O.GROUPES.__cdf) return; O.GROUPES.__cdf = 1;
    O.GROUPES.forEach(function (g) { g[1].forEach(function (x, i) { if (x[0] === '#/geotemp') g[1][i] = ['#/syncxl', '🔄', 'Synchroniser le planning Excel', 'import et mise à jour du fichier']; });
      for (var i = g[1].length - 1; i >= 0; i--) if (/^#\/(plangen|planif|charge|finvts)$/.test(g[1][i][0])) g[1].splice(i, 1);
      if (/Planning/.test(g[0]) && !g[1].some(function (x) { return x[0] === '#/planification'; })) g[1].unshift(['#/planification', '🗓️', 'Planification', 'mon logiciel de planning : équipes, délais, simulateur']);
      g[1].forEach(function (x, i) { if (x[0] === '#/planification') g[1][i] = ['#/monplanning'].concat(x.slice(1)); }); }); })();
  try { if (window.ACTIONS) for (var i = ACTIONS.length - 1; i >= 0; i--) if (ACTIONS[i] && /^#\/geotemp/.test(ACTIONS[i][1] || '')) ACTIONS.splice(i, 1); } catch (e) { }
  try { var mo = new MutationObserver(function () { if (document.querySelector('a[href^="#/geotemp"]')) nettoie(); }); var a = document.getElementById('app'); if (a) mo.observe(a, { childList: true, subtree: true }); } catch (e) { }
});
window.EvoludSansCdf = { pageSync: pageSync };
})();

/* Évolud – v6.56 · ⚡ Appli stable et rapide + accueil épuré · fait par Saïd OUFQIR
 * Saïd (04/12) : « la page remonte seule, ça m'énerve… je veux quelque chose de stable et rapide ; quand je reviens en arrière ça doit être
 * instantané ; supprime le micro ; la page d'accueil, il y a trop d'infos qui servent à rien ».
 * Cause des remontées : la synchro automatique (toutes les minutes et toutes les 2 min) redessinait l'écran ouvert et le remettait en haut.
 * 1. Synchro automatique : elle met les données à jour SANS redessiner l'écran. S'il y a du nouveau, une pastille
 *    « 🔄 Nouvelles données » apparaît : on touche quand on veut. La synchro manuelle (⟳) redessine comme avant.
 * 2. Retour arrière instantané : l'écran quitté est gardé tel quel (10 min max, tant qu'aucune donnée n'a changé) et remis
 *    d'un coup, à la même position. Sinon l'écran est recalculé et on revient à la position où l'on était.
 *    Pas gardés : VTE, fiches tâches, Planification, carte (ils se recalculent).
 * 3. Les deux anciens « gardiens de position » v6.46 sont coupés (ils se battaient avec la page).
 * 4. Micro flottant retiré. 5. Accueil épuré : raccourcis essentiels seulement (le reste reste dans 🧰 Options et Plus).
 */
(function () {
'use strict';
if (window.__evRapide) return; window.__evRapide = 1;
var VER = 1, CACHE = {}, Y = {}, HIST = [location.hash || '#/home'], ONE = null, geste = 0;
var st = document.createElement('style');
st.textContent = '#v6mic{display:none!important}' +
  'body.evH #app>*:not(#evHome){display:none!important}' +
  '#evHome{padding:2px 0 18px}' +
  '#evHome .hero{position:relative;overflow:hidden;border-radius:20px;padding:18px 16px 14px;margin:2px 0 14px;color:#fff;background:#0B1C2E;box-shadow:0 12px 30px rgba(11,28,46,.35)}' +
  '#evHome .aur{position:absolute;border-radius:50%;filter:blur(38px);opacity:.75;animation:evFl 14s ease-in-out infinite alternate}' +
  '#evHome .a1{width:230px;height:230px;background:#2F5597;top:-90px;left:-60px}#evHome .a2{width:200px;height:200px;background:#C9A227;bottom:-110px;right:-40px;opacity:.45;animation-duration:18s}' +
  '#evHome .a3{width:160px;height:160px;background:#1ABC9C;top:30%;left:45%;opacity:.28;animation-duration:22s}' +
  '@keyframes evFl{0%{transform:translate(0,0) scale(1)}50%{transform:translate(30px,18px) scale(1.15)}100%{transform:translate(-20px,10px) scale(.95)}}' +
  '#evHome .grain{position:absolute;inset:0;background:linear-gradient(120deg,transparent 30%,rgba(255,255,255,.14) 45%,transparent 60%);background-size:250% 100%;background-position:150% 0}' +
  '#evHome.wow .grain{animation:evSh 1.6s .5s ease-out both}@keyframes evSh{to{background-position:-60% 0}}' +
  '#evHome .top,#evHome .kp,#evHome .sig{position:relative}#evHome .top{display:flex;justify-content:space-between;align-items:center;gap:10px}' +
  '#evHome .sal{font-size:22px;font-weight:800;letter-spacing:.2px}#evHome .dt{font-size:13px;opacity:.8;margin-top:3px;text-transform:capitalize}' +
  '#evHome .ring{position:relative;width:84px;height:84px;flex:none}#evHome .ring svg{width:84px;height:84px;transform:rotate(-90deg)}' +
  '#evHome .rb{fill:none;stroke:rgba(255,255,255,.15);stroke-width:7}#evHome .rf{fill:none;stroke:#E8C547;stroke-width:7;stroke-linecap:round;transition:stroke-dashoffset 1.6s cubic-bezier(.2,.8,.2,1);filter:drop-shadow(0 0 6px rgba(232,197,71,.7))}' +
  '#evHome .rv{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1}#evHome .rv b{font-size:22px}#evHome .rv small{font-size:9.5px;opacity:.8;margin-top:2px}' +
  '#evHome .kp{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:14px}' +
  '#evHome .k{background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.14);border-radius:12px;padding:8px 6px;text-align:center;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}' +
  '#evHome .k i{font-style:normal;font-size:16px;display:block}#evHome .k b{display:block;font-size:20px;font-weight:800;margin-top:2px;font-variant-numeric:tabular-nums}#evHome .k span{font-size:10.5px;opacity:.82}' +
  '#evHome .sig{margin-top:10px;font-size:10px;letter-spacing:.22em;opacity:.55;text-align:right}' +
  '#evHome .gr{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}@media(min-width:760px){#evHome .gr{grid-template-columns:repeat(4,1fr)}#evHome .kp{gap:12px}}' +
  '#evHome a.t{position:relative;display:flex;flex-direction:column;gap:4px;background:#fff;border-radius:16px;padding:14px;text-decoration:none;color:#1F3864;box-shadow:0 2px 10px rgba(31,56,100,.10);min-height:86px;overflow:hidden;transition:transform .15s,box-shadow .15s}' +
  '#evHome a.t:before{content:"";position:absolute;left:0;top:0;bottom:0;width:5px;background:linear-gradient(#2F5597,#C9A227)}' +
  '#evHome a.t i{font-style:normal;font-size:28px;line-height:1}#evHome a.t b{font-size:15px}#evHome a.t small{color:#667;font-size:12px}#evHome a.t:active{transform:scale(.96)}@media(hover:hover){#evHome a.t:hover{transform:translateY(-3px);box-shadow:0 8px 20px rgba(31,56,100,.18)}}' +
  '#evHome.wow .hero{animation:evIn .7s cubic-bezier(.2,.8,.2,1) both}#evHome.wow .top{animation:evUp .6s .15s both}#evHome.wow .k{animation:evUp .5s both;animation-delay:calc(.3s + var(--i)*.08s)}' +
  '#evHome.wow a.t{animation:evUp .5s both;animation-delay:calc(.45s + var(--i)*.06s)}' +
  '@keyframes evIn{from{opacity:0;transform:scale(.94) translateY(12px)}to{opacity:1;transform:none}}@keyframes evUp{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}' +
  '@media(prefers-reduced-motion:reduce){#evHome *{animation:none!important;transition:none!important}}' +
  '#evNew{position:fixed;left:50%;transform:translateX(-50%);top:calc(70px + env(safe-area-inset-top));z-index:95;background:#1F3864;color:#fff;border:0;border-radius:99px;padding:9px 16px;font-weight:700;box-shadow:0 4px 14px rgba(0,0,0,.3);display:none}';
document.head.appendChild(st);
['touchstart', 'wheel', 'keydown', 'mousedown'].forEach(function (e) { window.addEventListener(e, function () { geste = Date.now(); }, { passive: true, capture: true }); });
var action = 0; ['click', 'change', 'input'].forEach(function (e) { document.addEventListener(e, function (ev) { var t = ev.target; if (!(t && t.closest && t.closest('a[href^="#/"]'))) action = Date.now(); }, true); });
var appEl = function () { return document.getElementById('app'); };
var cle = function (h) { return String(h || '#/home').split('?')[0] === '#/' ? '#/home' : (h || '#/home'); };

/* ---------- 1. synchro automatique sans redessin ---------- */
function sig() { var n = 0, m = 0; try { Object.keys(DB).forEach(function (c) { if (c === 'meta') return; var o = DB[c] || {}; for (var k in o) { if (c === 'params' && k.indexOf('pres_') === 0) continue; n++; var u = o[k] && o[k].updatedAt || 0; if (u > m) m = u; } }); } catch (e) { } return n + ':' + m; }
function pastille() { var b = document.getElementById('evNew'); if (!b) { b = document.createElement('button'); b.id = 'evNew'; b.textContent = '🔄 Nouvelles données · toucher pour afficher'; document.body.appendChild(b);
  b.onclick = function () { b.style.display = 'none'; CACHE = {}; try { render(); } catch (e) { } }; } b.style.display = 'block'; }
function brancherSync() {
  if (typeof window.sync !== 'function' || window.sync.__ev) return;
  var s0 = window.sync, w = function (manuel) { try { if (!document.hidden && window.EvoludPresence) EvoludPresence.signaler(false); } catch (e) { } var a = sig(), self = this, args = arguments;
    return Promise.resolve(s0.apply(self, args)).then(function (r) { if (sig() !== a) { VER++; if (!manuel) pastille(); } if (manuel) { var b = document.getElementById('evNew'); if (b) b.style.display = 'none'; } return r; }); };
  w.__ev = 1; window.sync = w;
  try { window.editing = function () { return true; }; } catch (e) { }   // la synchro auto ne redessine plus jamais l'écran ouvert
  if (typeof window.upsert === 'function' && !window.upsert.__ev) { var u0 = window.upsert; window.upsert = function () { if (Date.now() - action < 3000) VER++; return u0.apply(this, arguments); };   /* seules les modifs faites par l'utilisateur périment les écrans gardés */ window.upsert.__ev = 1; }
}

/* ---------- 2. retour arrière instantané ---------- */
var gardable = function (h) { var a = appEl(); return a && a.firstChild && !/^#\/(vte|tache|setup|planification|monplanning|dechets|options\?perso)/.test(h) && !a.querySelector('iframe,.leaflet-container,input:focus,textarea:focus'); };
window.addEventListener('popstate', function () {
  var prev = HIST[HIST.length - 1], next = cle(location.hash);
  if (prev === next) return;
  Y[prev] = window.scrollY;
  var a = appEl();
  if (a && gardable(prev)) { var f = document.createDocumentFragment(); while (a.firstChild) f.appendChild(a.firstChild);
    [].forEach.call(f.querySelectorAll('.signature'), function (x) { x.remove(); });
    var t = document.getElementById('title'); CACHE[prev] = { f: f, t: t ? t.textContent : '', d: Date.now(), v: VER };
    var K = Object.keys(CACHE); if (K.length > 10) K.sort(function (x, y) { return CACHE[x].d - CACHE[y].d; }).slice(0, K.length - 10).forEach(function (k) { delete CACHE[k]; }); }
  var retour = HIST.length > 1 && HIST[HIST.length - 2] === next;
  if (retour) HIST.pop(); else { HIST.push(next); if (HIST.length > 40) HIST.shift(); }
  window.__evRetour = retour ? next : null;
  var c = CACHE[next];
  if (retour && c && c.v === VER && Date.now() - c.d < 600000 && typeof routes !== 'undefined') {
    var p0 = next.slice(2).split(/[/?]/)[0], k = routes[p0] ? p0 : 'home', orig = routes[k];
    if (typeof orig === 'function') { ONE = { k: k, o: orig };
      routes[k] = function () { routes[k] = orig; ONE = null; var a2 = appEl(); if (a2) a2.appendChild(c.f); delete CACHE[next];
        try { if (c.t) title(c.t); } catch (e) { } }; }
  } else if (c) delete CACHE[next];
}, true);
window.addEventListener('hashchange', function () {
  if (ONE) { routes[ONE.k] = ONE.o; ONE = null; }
  var h = cle(location.hash); accueil();
  if (window.__evRetour === h && Y[h] > 0) { var y = Y[h], t0 = Date.now(), n = 0;
    (function poser() { if (geste > t0 || location.hash !== h && cle(location.hash) !== h) return; var max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo(0, Math.min(y, max)); if (Math.abs(window.scrollY - y) > 4 && ++n < 25) setTimeout(poser, 60); })();
  }
  window.__evRetour = null;
});

/* ---------- 5. accueil épuré ---------- */
var TUILES = [['#/logements', '🏘️', 'Logements', 'fiches, VTE, statut'], ['#/taches', '🛠️', 'Tâches', ''], ['#/monplanning', '🗓️', 'Planification', 'mon planning'],
  ['#/gamma', '📤', 'Gamma', 'dépôts'], ['#/graphes', '📈', 'Graphiques', 'VTE / VTS'], ['#/dechets', '🗺️', 'Carte', 'chantiers & déchets'],
  ['#/os', '🧭', 'Évolud OS', 'mode direction'], ['#/options', '🧰', 'Tout le reste', 'Options']];
var surAccueil = function () { return /^#\/(home)?(\?|$)/.test(location.hash || '#/home'); };
var roleOk = function () { try { return ME && ME.role !== 'ouvrier' && ME.role !== 'direction'; } catch (e) { return false; } };
function chiffres() {
  var r = { tot: 0, vte: 0, cours: 0, vts: 0, tch: 0 };
  try { var L = (window.EvoludGraphes && EvoludGraphes.donnees().L) || []; r.tot = L.length;
    L.forEach(function (o) { if (o.vte) r.vte++; if (o.vts) r.vts++; else if (o.deb || o.trv) r.cours++; }); } catch (e) { }
  try { var t = window.EvoludNbTaches && EvoludNbTaches.compter(); if (t) r.tch = t.n; } catch (e) { }
  return r;
}
var DEJA = false; try { DEJA = sessionStorage.getItem('evWow') === '1'; } catch (e) { }
function compter(el, fin, ms) { if (!el) return; if (!ms || fin < 2) { el.textContent = fin.toLocaleString('fr-FR'); return; } var t0 = performance.now();
  (function pas(t) { var k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(fin * e).toLocaleString('fr-FR'); if (k < 1) requestAnimationFrame(pas); })(t0); }
function accueil() {
  var on = surAccueil() && roleOk(); document.body.classList.toggle('evH', !!on);
  if (!on) return; var a = appEl(); if (!a || document.getElementById('evHome')) return;
  var nom = ''; try { nom = ME.nom.split(' ')[0]; } catch (e) { }
  var h = new Date().getHours(), salut = h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir', ic = h < 7 || h >= 20 ? '🌙' : h < 12 ? '🌅' : h < 18 ? '☀️' : '🌇';
  var d = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  var c = chiffres(), pct = c.tot ? Math.round(c.vts * 100 / c.tot) : 0, R = 34, P = 2 * Math.PI * R;
  var reduit = false; try { reduit = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { }
  var anim = !DEJA && !reduit;
  var K = [['vte', '📋', 'VTE faites', c.vte], ['cours', '🛠️', 'En travaux', c.cours], ['vts', '🏁', 'VTS faites', c.vts], ['tch', '⏳', 'Tâches', c.tch]];
  a.insertAdjacentHTML('afterbegin', '<div id="evHome" class="' + (anim ? 'wow' : 'calme') + '">' +
    '<div class="hero"><div class="aur a1"></div><div class="aur a2"></div><div class="aur a3"></div><div class="grain"></div>' +
      '<div class="top"><div><div class="sal">' + ic + ' ' + salut + (nom ? ' ' + nom : '') + '</div><div class="dt">' + d + ' · <span id="evClk"></span></div></div>' +
        '<div class="ring"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="' + R + '" class="rb"/><circle cx="40" cy="40" r="' + R + '" class="rf" style="stroke-dasharray:' + P + ';stroke-dashoffset:' + (anim ? P : P * (1 - pct / 100)) + '" data-off="' + (P * (1 - pct / 100)) + '"/></svg><div class="rv"><b id="evPct">' + (anim ? 0 : pct) + '</b><small>% livrés</small></div></div></div>' +
      '<div class="kp">' + K.map(function (k, i) { return '<div class="k" style="--i:' + i + '"><i>' + k[1] + '</i><b data-n="' + k[3] + '">' + (anim ? 0 : k[3].toLocaleString('fr-FR')) + '</b><span>' + k[2] + '</span></div>'; }).join('') + '</div>' +
      '<div class="sig">ÉVOLUD · ' + (c.tot ? c.tot.toLocaleString('fr-FR') + ' logements suivis' : 'chantier') + '</div></div>' +
    '<div class="gr">' + TUILES.map(function (x, i) { return '<a class="t" style="--i:' + i + '" href="' + x[0] + '"><i>' + x[1] + '</i><b>' + x[2] + '</b><small>' + (x[0] === '#/taches' ? c.tch.toLocaleString('fr-FR') + ' à faire' : x[3]) + '</small></a>'; }).join('') + '</div></div>');
  var clk = function () { var e = document.getElementById('evClk'); if (!e) return; e.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); setTimeout(clk, 20000); }; clk();
  if (anim) { DEJA = true; try { sessionStorage.setItem('evWow', '1'); } catch (e) { }
    setTimeout(function () { var e = document.getElementById('evHome'); if (e) e.className = 'calme'; }, 2800);
    setTimeout(function () { var f = document.querySelector('#evHome .rf'); if (f) f.style.strokeDashoffset = f.getAttribute('data-off'); compter(document.getElementById('evPct'), pct, 1600);
      [].forEach.call(document.querySelectorAll('#evHome .k b'), function (b, i) { setTimeout(function () { compter(b, +b.getAttribute('data-n'), 1300); }, i * 120); }); }, 350); }
}
(window.EVX_READY || Promise.resolve()).then(function () {
  brancherSync(); setTimeout(brancherSync, 3000); setTimeout(brancherSync, 9000);
  accueil(); setTimeout(accueil, 800);
  (function obs() { var a = appEl(); if (!a) return setTimeout(obs, 400); new MutationObserver(function () { if (surAccueil() && !document.getElementById('evHome')) accueil(); }).observe(a, { childList: true }); })();
});
/* ---------- 6. doublons (Saïd : « vérifie dans toute l'appli les doublons et supprime-les ») ----------
 * Menus Plus et Options : un même écran n'apparaît plus qu'une fois (le 1er lien est gardé, les suivants retirés ;
 * une carte qui ne contenait que ce lien est retirée aussi). Menu Options : même chose dans la liste des groupes. */
var dbT = null;
function dedoublonner() {
  if (!/^#\/(plus|options)(\?|$)/.test(location.hash)) return; var a = appEl(); if (!a) return; var vu = {}, n = 0;
  [].forEach.call(a.querySelectorAll('a[href^="#/"]'), function (x) { if (x.closest('table')) return; var h = cle(x.getAttribute('href').split('?')[0]); if (h === '#/home' || h === '#/plus') return;
    if (!vu[h]) { vu[h] = 1; return; } var c = x.closest('.card'); if (c && c !== a && c.querySelectorAll('a[href^="#/"]').length === 1 && !c.querySelector('h3')) c.remove(); else x.remove(); n++; });
  if (n) a.setAttribute('data-doublons', n);
}
(function grp() { var O = window.EvoludOptions; if (!O || !O.GROUPES) return setTimeout(grp, 700); setTimeout(function () { var vu = {};
  O.GROUPES.forEach(function (g) { for (var i = 0; i < g[1].length; i++) { var h = g[1][i][0].split('?')[0]; if (vu[h]) { g[1].splice(i, 1); i--; } else vu[h] = 1; } }); }, 2500); })();
(function obs2() { var a = appEl(); if (!a) return setTimeout(obs2, 400); new MutationObserver(function () { clearTimeout(dbT); dbT = setTimeout(dedoublonner, 120); }).observe(a, { childList: true, subtree: true }); })();
window.addEventListener('hashchange', function () { setTimeout(dedoublonner, 200); });
window.EvoludRapide = { dedoublonner: dedoublonner, cache: function () { return Object.keys(CACHE); }, ver: function () { return VER; } };
})();

/* Évolud – v6.56 · 👥 Qui se connecte à l'appli · fait par Saïd OUFQIR
 * Saïd (04/12) : « je souhaiterais savoir qui se connecte sur l'appli ».
 * Chaque téléphone / PC connecté envoie, par la synchro habituelle (params « pres_<utilisateur> », rien à changer côté serveur) :
 * nom, rôle, code de l'appareil, type d'appareil, dernière activité, écran ouvert, version, et l'historique de ses 30 dernières ouvertures.
 * Écran #/connexions (conducteur / direction modification) : en ligne maintenant, aujourd'hui, plus ancien.
 * Ne remonte que pour les appareils qui ont la v6.56 ; hors réseau, l'info part à la synchro suivante.
 */
(function () {
'use strict';
if (window.__evPres) return; window.__evPres = 1;
var DER = 0;
var appareil = function () { var u = navigator.userAgent || ''; return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'PC Windows' : /Mac/.test(u) ? 'Mac' : 'Autre'; };
var ecran = function () { return String(location.hash || '#/home').split('?')[0].replace(/\/\d{5,}.*$/, '/…'); };
function signaler(force) {
  try {
    if (typeof ME === 'undefined' || !ME || !ME.id || typeof upsert !== 'function' || !DB.params) return;
    var now = Date.now(); if (!force && now - DER < 600000) return; DER = now;   /* v6.91 : 10 min au lieu de 2 (évite « 1 en attente » permanent) */
    var id = 'pres_' + ME.id, old = (DB.params[id] && DB.params[id].v) || {}, h = Array.isArray(old.h) ? old.h.slice() : [];
    var dev = ''; try { dev = devCode(); } catch (e) { }
    var nouvelle = !old.t || now - old.t > 30 * 60000 || old.d !== dev;
    if (nouvelle) { h.unshift([now, dev, appareil()]); h = h.slice(0, 30); }
    var ver = ''; try { ver = typeof APPVER !== 'undefined' ? APPVER : ''; } catch (e) { }
    upsert('params', { id: id, v: { n: ME.nom || '', r: ME.role || '', d: dev, a: appareil(), t: now, s: ecran(), ver: ver, h: h } }, !force);   // silencieux : part avec la synchro suivante (pas de synchro en plus), sauf à l'ouverture
  } catch (e) { }
}
var fmt = function (t) { var d = new Date(t), j = new Date(); var hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === j.toDateString()) return 'aujourd\'hui ' + hm; var hier = new Date(j - 864e5); if (d.toDateString() === hier.toDateString()) return 'hier ' + hm;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ' ' + hm; };
var depuis = function (t) { var m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'à l\'instant' : m < 60 ? 'il y a ' + m + ' min' : m < 1440 ? 'il y a ' + Math.round(m / 60) + ' h' : 'il y a ' + Math.round(m / 1440) + ' j'; };
var e = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
function page() {
  try { if (!(typeof can === 'function' && can('conducteur'))) return go('#/home'); } catch (x) { }
  try { title('👥 Connexions'); } catch (x) { }
  signaler(true);
  var L = []; try { Object.keys(DB.params).forEach(function (k) { var p = DB.params[k]; if (/^pres_/.test(k) && p && !p.deleted && p.v && p.v.t) L.push(p.v); }); } catch (x) { }
  L.sort(function (a, b) { return b.t - a.t; });
  var now = Date.now(), en = L.filter(function (x) { return now - x.t < 15 * 60000; }), auj = L.filter(function (x) { return now - x.t >= 15 * 60000 && new Date(x.t).toDateString() === new Date().toDateString(); }), av = L.filter(function (x) { return en.indexOf(x) < 0 && auj.indexOf(x) < 0; });
  var R = (typeof ROLES !== 'undefined' && ROLES) || {};
  var sem = function (x) { return (x.h || []).filter(function (s) { return now - s[0] < 7 * 864e5; }).length; };
  var ligne = function (x, pt) { return '<details style="border-top:1px solid #eee;padding:8px 2px"><summary style="cursor:pointer;list-style:none;display:flex;gap:10px;align-items:center">' +
    '<span style="font-size:13px">' + pt + '</span><span style="flex:1"><b>' + e(x.n) + '</b> <span class="small mut">' + e(R[x.r] || x.r) + '</span><br><span class="small mut">' + e(x.a || '') + (x.d ? ' · appareil ' + e(x.d) : '') + ' · ' + depuis(x.t) + ' · écran ' + e(x.s || '') + '</span></span>' +
    '<span class="small" style="white-space:nowrap">' + sem(x) + ' ouv. / 7 j</span></summary>' +
    '<div class="small" style="margin:6px 0 0 24px">' + ((x.h || []).length ? (x.h || []).map(function (s) { return '• ' + fmt(s[0]) + ' — ' + e(s[2] || '') + (s[1] ? ' (' + e(s[1]) + ')' : ''); }).join('<br>') : 'pas encore d\'historique') + '</div></details>'; };
  var bloc = function (t, A, pt) { return A.length ? '<div class="card"><h3>' + t + ' (' + A.length + ')</h3>' + A.map(function (x) { return ligne(x, pt); }).join('') + '</div>' : ''; };
  var app = document.getElementById('app'); if (!app) return;
  app.innerHTML = '<div class="card" style="border-left:5px solid #2F5597"><h3>👥 Qui se connecte à l\'appli</h3><div class="small mut">Chaque personne apparaît dès qu\'elle ouvre l\'appli (version 6.56 ou plus récente). « En ligne » = actif depuis moins de 15 minutes. Touchez une ligne pour voir ses dernières ouvertures. Mise à jour à chaque synchro.</div></div>' +
    (L.length ? bloc('🟢 En ligne maintenant', en, '🟢') + bloc('🟡 Aujourd\'hui', auj, '🟡') + bloc('⚪ Avant aujourd\'hui', av, '⚪') : '<div class="card small mut">Personne n\'a encore été vu : la liste se remplit dès que chacun aura ouvert la nouvelle version.</div>');
}
(window.EVX_READY || Promise.resolve()).then(function () {
  (function reg() { if (typeof routes === 'undefined') return setTimeout(reg, 300); routes.connexions = page; if (/^#\/connexions/.test(location.hash) && typeof render === 'function') render(); })();
  setTimeout(function () { signaler(true); }, 4000);
  /* v6.91 : plus de minuterie ici – le signal est ajouté juste avant une synchro (voir brancherSync), il ne reste donc plus en attente */
  (function grp() { var O = window.EvoludOptions; if (!O || !O.GROUPES) return setTimeout(grp, 500); if (O.GROUPES.__pres) return; O.GROUPES.__pres = 1;
    var g = O.GROUPES.filter(function (x) { return /Pilotage/.test(x[0]); })[0] || O.GROUPES[0]; g[1].push(['#/connexions', '👥', 'Qui se connecte', 'en ligne, aujourd\'hui, historique']); })();
});
window.EvoludPresence = { signaler: signaler };
})();

/* Évolud – v6.57 · 🛰️ PLANIFICATION « Mission Control » (v2) · fait par Saïd OUFQIR
 * Demande de Saïd (04/12) : « planning pas assez pertinent ; on ne sait pas comment il marche ; pas de visibilité jour / mois / année ;
 * pas assez interactif ; on doit pouvoir appeler les locataires pour planifier, prendre les RDV pendant les VTE ; placer toutes les tâches
 * restantes d'Évolud 1 avec 2 équipes + 1 équipe menuiserie BBNE et savoir comment ne pas dériver ; digne de la NASA ».
 * Enchaînement d'un logement (règle de Saïd) :
 *   J0 BBNE démarre (trappes, rampants, dégagement, GC…) · VMC GDS pendant l'intervention BBNE (même jour) ·
 *   soufflage ISOWECK le surlendemain (J+2, sinon J+3…) · menuiseries dans la foulée (BBNE PE / portes + GROSFILEX MEXT le même jour).
 * Données : planning Excel synchronisé (XLD : statut, prestations restantes « non », RDV déjà posés dans l'onglet Planning, contacts locataires),
 * délais de l'appli (finOf / PDC.info), cadences de l'onglet « Cadence » (jours par prestation).
 * Ce qui est déjà posé dans l'Excel et les RDV confirmés dans l'appli sont FIGÉS ; le moteur place le reste autour.
 * Les logements en attente de diag et ceux sans VTE sont « projetés » au rythme réglé (diags reçus / semaine, VTE / semaine).
 * Réglages, RDV confirmés, appels : params « plan2 » (partagés par la synchro). Ancienne version : #/planifclassique.
 */
(function () {
'use strict';
if (window.__evPlan2) return; window.__evPlan2 = 1;

/* ================= outils ================= */
var pad = function (n) { return (n < 10 ? '0' : '') + n; };
var iso = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
var D = function (s) { var p = String(s).slice(0, 10).split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 12); };
var addD = function (s, n) { var d = D(s); d.setDate(d.getDate() + n); return iso(d); };
var TODAY = function () { return iso(new Date()); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var JS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'], MS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'], ML = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
var fd = function (s) { if (!s) return '—'; var d = D(s); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1); };
var fdl = function (s) { if (!s) return '—'; var d = D(s); return JS[d.getDay()] + ' ' + d.getDate() + ' ' + MS[d.getMonth()]; };
var fdy = function (s) { if (!s) return '—'; var d = D(s); return d.getDate() + ' ' + ML[d.getMonth()] + ' ' + d.getFullYear(); };
function paques(y) { var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1; return iso(new Date(y, mo - 1, da, 12)); }
var FER = {}; function feries(y) { if (FER[y]) return FER[y]; var e = paques(y), s = {}; [y + '-01-01', y + '-05-01', y + '-05-08', y + '-07-14', y + '-08-15', y + '-11-01', y + '-11-11', y + '-12-25', addD(e, 1), addD(e, 39), addD(e, 50)].forEach(function (x) { s[x] = 1; }); return FER[y] = s; }

/* ================= réglages partagés ================= */
var DEF = { tce: 2, men: 1, vmcCap: 3, soufCap: 3, mextCap: 2, diagSem: 8, vteSem: 5, apTce: 14, apMen: 60, ferm: [['2026-12-24', '2027-01-01']], penJour: 0 };
var P = function () { try { var p = DB.params.plan2; return p && !p.deleted && p.v ? p.v : {}; } catch (e) { return {}; } };
var CFG = function () { var c = Object.assign({}, DEF, P().cfg || {}); return c; };
var PINS = function () { return P().pins || {}; };
var CALLS = function () { return P().calls || {}; };
function sauver(patch, msg) {
  var v = Object.assign({}, P(), patch, { le: Date.now(), par: (window.ME && ME.nom) || '' });
  try { upsert('params', { id: 'plan2', v: v }); } catch (e) { }
  if (msg) toastP(msg); CACHE = null;
}
var SIM = null;   // réglages du simulateur (non enregistrés)

/* ================= cadences & familles (onglet « Cadence » du planning) ================= */
var CAD = { 'PE': 1, 'MEXT': 2, 'Création trappes BP': .125, 'Création trappes BS': .125, 'Rampant escalier': .75, 'Rampant comble': .75, 'Dégagement': .25, 'Plafond droit BS': .5, 'Murs froids': .5,
  'Détalonnage': .0625, 'GC': .0625, 'Instal VMR': .25, 'Instal VMC': .25, 'Rempl VMC': .25, 'Soufflage BP': .25, 'Soufflage BS': .25, 'PORTE BS': .5, 'PORTE FENETRE': 1, 'VELUX': 1 };
var fam = function (p) { var s = String(p || ''); if (/souffl/i.test(s)) return 'souf'; if (/\bvm[cr]\b/i.test(s)) return 'vmc'; if (/^\s*mext\s*$/i.test(s)) return 'mext'; if (/velux/i.test(s)) return 'velux';
  if (/^(PE|PORTE BS|PORTE FENETRE)$/i.test(s.trim())) return 'men'; return 'bbne'; };
var cad = function (p) { return CAD[p] != null ? CAD[p] : (/main courante|porte int|garde corps|plomberie|d[ée]barras/i.test(p) ? .25 : /plafond|plancher/i.test(p) ? .5 : .125); };
var FAMN = { bbne: 'BBNE travaux', vmc: 'VMC · GDS', souf: 'Soufflage · ISOWECK', men: 'Menuiserie BBNE', mext: 'MEXT · GROSFILEX', velux: 'Velux · ATS', autre: 'Autre entreprise' };
var FAMC = { bbne: '#3B82F6', vmc: '#22C55E', souf: '#F59E0B', men: '#C9A227', mext: '#A855F7', velux: '#64748B', autre: '#64748B' };
var lab2fam = function (l) { var s = String(l || '').toUpperCase(); if (/ISOWECK|ISOPLAST/.test(s)) return 'souf'; if (/GDS/.test(s)) return 'vmc'; if (/GROSFILEX/.test(s)) return 'mext'; if (/BBNE (PORTE|MEXT)/.test(s)) return 'men'; if (/BBNE/.test(s)) return 'bbne'; return 'autre'; };

/* ================= données logement ================= */
var X = function () { return typeof XLD !== 'undefined' ? XLD : (window.EVO_XLD || {}); };
var lg = function (ug) { try { return log(ug) || {}; } catch (e) { return {}; } };
function adresse(ug) { var l = lg(ug), s = (typeof SEEDMAP !== 'undefined' && SEEDMAP[ug]) || {}, g = (window.GAMMA || {})[ug] || {}; var a = String(l.a || s.a || g.a || '').trim(), v = String(l.v || s.v || g.v || '').replace(/^\d+\s*/, '').trim();
  v = /bruay/i.test(v) ? 'Bruay' : /houdain/i.test(v) ? 'Houdain' : v.toLowerCase().replace(/(^|[\s-])\S/g, function (m) { return m.toUpperCase(); }); return { a: a, v: v, rue: a.replace(/^\d+\s*[A-Za-z]?\s*(bis|ter)?\s+/i, '').toLowerCase() }; }
function vteDe(ug) { try { var M = window.__p2vte; if (!M || Date.now() - M.t > 60000) { M = { t: Date.now(), m: {} }; ((window.EvoludGraphes && EvoludGraphes.donnees().L) || []).forEach(function (o) { M.m[o.ug] = o.vte || ''; }); window.__p2vte = M; } return M.m[ug] || ''; } catch (e) { return ''; } }
function delais(ug) { var r = {}; try { var i = window.PDC && PDC.info ? PDC.info(ug) : {}; r.limDem = i.limDem; r.limVTS = i.limVTS; } catch (e) { } try { var f = window.finOf ? finOf(ug) : {}; if (f.limVTS) { r.limDem = f.limDem; r.limVTS = f.limVTS; } r.waitDiag = !!f.waitDiag; } catch (e) { } return r; }

function logements() {
  var XX = X(), L = [], td = TODAY();
  var add = function (ug, st, vte, todo, dp, bl, neu) {
    var ad = adresse(ug), c = (XX.C || {})[ug] || [], dl = delais(ug), pf = (XX.P || {})[ug] || {}, fam0 = { bbne: [], vmc: [], souf: [], men: [], mext: [], velux: [] };
    (todo || []).forEach(function (p) { fam0[fam(p)].push(p); });
    var s = String(st || '').toUpperCase(), cat;
    if (/^VTS/.test(s) || /VTS/.test(s) && !/PROG/.test(s)) cat = 'fini';
    else if (/VTS.*PROG|PROGRAMM/.test(s)) cat = 'vts';
    else if (/BLOQU/.test(s)) cat = 'bloque';
    else if (!vte) cat = 'sansvte';
    else if (/DIAG/.test(s) && !(XX.G || {})[ug]) cat = 'diag';
    else if (!(todo || []).length && !(dp || []).length) cat = 'recep';
    else cat = 'pret';
    L.push({ ug: ug, a: ad.a, v: ad.v, rue: ad.rue, nom: c[0] || '', tel: c[1] || '', st: st || (vte ? '' : 'VTE à faire'), cat: cat, vte: vte, todo: todo || [], dp: dp || [], bl: bl || '', f: fam0,
      lim: dl.limVTS || (vte ? addD(vte, 65) : ''), limDem: dl.limDem || '', fix: (pf.f || []).filter(function (x) { return x[0] >= td; }), demarre: !!pf.p, neu: !!neu });
  };
  Object.keys(XX.D || {}).forEach(function (ug) { var d = XX.D[ug], k = (XX.K || {})[ug] || [[], []], q = (XX.Q || {})[ug] || []; add(ug, d[0], vteDe(ug), k[0], k[1], q[0], 0); });
  Object.keys(XX.N || {}).forEach(function (ug) { if ((XX.D || {})[ug]) return; var n = XX.N[ug]; add(ug, n[1], n[0] || vteDe(ug), n[4], n[5], n[7], 1); });
  return L;
}

/* ================= moteur ================= */
function moteur(cfgIn) {
  var C = Object.assign({}, CFG(), cfgIn || {}), td = TODAY(), PIN = PINS();
  var WD = [], WI = {}, d = td, fin = addD(td, 1100), ferm = C.ferm || [];
  while (d <= fin) { var w = D(d).getDay(); if (w > 0 && w < 6 && !feries(+d.slice(0, 4))[d] && !ferm.some(function (f) { return d >= f[0] && d <= f[1]; })) { WI[d] = WD.length; WD.push(d); } d = addD(d, 1); }
  var H = WD.length, idx = function (s) { if (!s || s <= WD[0]) return 0; var x = s; for (var k = 0; k < 12; k++) { if (WI[x] != null) return WI[x]; x = addD(x, 1); } return H - 1; };
  var T = [], M = []; for (var i = 1; i <= C.tce; i++) T.push('Équipe ' + i); for (i = 1; i <= C.men; i++) M.push('Menuiserie ' + i);
  var busy = {}; T.concat(M).forEach(function (t) { busy[t] = new Array(H); });
  /* v6.57 : absences / congés des équipes (réglages) → jours bloqués */
  (C.abs || []).forEach(function (a) { if (!busy[a[0]]) return; for (var k = idx(a[1]); k < H && WD[k] <= a[2]; k++) busy[a[0]][k] = 'ABS'; });
  var cnt = { vmc: new Uint8Array(H), souf: new Uint8Array(H), mext: new Uint8Array(H) };
  var L = logements(), J = [], warn = [];
  var free = function (t, s, n) { var b = busy[t]; if (s + n > H) return false; for (var k = s; k < s + n; k++) if (b[k]) return false; return true; };
  var mark = function (t, s, n, ug) { for (var k = s; k < s + n && k < H; k++) busy[t][k] = ug; };
  var dur = function (P0) { var x = 0; P0.forEach(function (p) { x += cad(p); }); return x ? Math.max(1, Math.ceil(x - 0.01)) : 0; };
  /* projections : diags et VTE au rythme réglé */
  var diagQ = L.filter(function (l) { return l.cat === 'diag'; }).sort(function (a, b) { return String(a.vte).localeCompare(String(b.vte)); });
  diagQ.forEach(function (l, i) { l.proj = WD[Math.min(H - 1, Math.floor(i / Math.max(.5, C.diagSem)) * 5 + 5)]; l.projTxt = 'diag projeté reçu le ' + fd(l.proj) + ' (rythme ' + C.diagSem + '/sem.)'; });
  var vteQ = L.filter(function (l) { return l.cat === 'sansvte'; }).sort(function (a, b) { return String(a.ug).localeCompare(String(b.ug)); });
  vteQ.forEach(function (l, i) { l.proj = WD[Math.min(H - 1, Math.floor(i / Math.max(.5, C.vteSem)) * 5 + 3)]; l.projTxt = 'VTE projetée le ' + fd(l.proj) + ' (rythme ' + C.vteSem + '/sem.)'; l.lim = addD(l.proj, 65); });
  var moy = { bbne: ['Création trappes BP', 'Création trappes BS', 'Rampant escalier'], vmc: ['Instal VMC'], souf: ['Soufflage BP'], men: ['PE'], mext: [] };
  L.forEach(function (l) {
    if (l.cat === 'fini' || l.cat === 'vts') return;
    var j = { l: l, ug: l.ug, steps: [], why: [], cat: l.cat, projete: l.cat === 'diag' || l.cat === 'sansvte' };
    var F = l.cat === 'sansvte' && !l.todo.length ? moy : l.f;
    j.dB = dur(F.bbne || []); j.vmc = (F.vmc || []).length > 0; j.souf = (F.souf || []).length > 0; j.dM = dur(F.men || []); j.mext = (F.mext || []).length > 0;
    if (l.cat === 'sansvte' && !l.todo.length) j.why.push('Prestations pas encore connues (VTE à faire) : estimées sur un logement type (1 j BBNE + VMC + soufflage + PE).');
    var base = l.cat === 'pret' ? td : l.proj || td;
    j.e0 = idx(addD(base, 1)); if (l.vte && l.cat === 'pret') { var ap = idx(addD(l.vte, C.apTce)); if (ap > j.e0) { j.e0 = ap; j.why.push('Approvisionnement BBNE : pas avant le ' + fd(WD[ap]) + ' (VTE + ' + C.apTce + ' j).'); } }
    if (l.cat === 'diag' || l.cat === 'sansvte') j.why.push('Projection : ' + l.projTxt + '.');
    if (l.cat === 'bloque') { j.e0 = idx(addD(td, 20)); j.why.push('Bloqué (' + (l.bl || l.st) + ') : placé au plus tôt dans 4 semaines, à débloquer.'); }
    j.eMen = idx(addD(l.vte || l.proj || td, C.apMen));
    j.lim = l.lim; j.limI = l.lim ? idx(l.lim) : H - 1;
    j.pin = PIN[l.ug] || null;
    J.push(j);
  });
  /* 1. le figé : RDV de l'Excel + RDV confirmés dans l'appli */
  J.forEach(function (j) {
    var fx = j.l.fix || [];
    fx.forEach(function (x) { var f = lab2fam(x[1]), k = idx(x[0]); if (WD[k] !== x[0]) return;
      if (f === 'bbne') { var t = T.filter(function (t0) { return !busy[t0][k]; })[0]; if (!t) { warn.push('📅 Excel ' + fd(x[0]) + ' : plus de RDV BBNE que d\'équipes (' + j.l.a + ')'); t = T[0]; } busy[t][k] = j.ug; j.steps.push({ f: 'bbne', t: t, s: k, e: k, fx: 'excel', lab: x[1] }); }
      else if (f === 'men') { var t2 = M.filter(function (t0) { return !busy[t0][k]; })[0]; if (!t2 && M.length) { warn.push('📅 Excel ' + fd(x[0]) + ' : 2 poses menuiserie le même jour (' + j.l.a + ')'); t2 = M[0]; } if (t2) busy[t2][k] = j.ug; j.steps.push({ f: 'men', t: t2 || 'Menuiserie', s: k, e: k, fx: 'excel', lab: x[1] }); }
      else { if (cnt[f]) cnt[f][k]++; j.steps.push({ f: f, s: k, e: k, fx: 'excel', lab: x[1] }); } });
    if (fx.length) j.why.push('RDV déjà posés dans le planning Excel : ' + fx.map(function (x) { return x[1] + ' le ' + fd(x[0]); }).join(', ') + ' → figés.');
  });
  /* 2. ordre : figés d'abord, puis échéance la plus proche, puis regroupement par rue */
  J.sort(function (a, b) { var pa = a.pin ? 0 : 1, pb = b.pin ? 0 : 1; if (pa !== pb) return pa - pb; var ca = a.projete ? 1 : 0, cb = b.projete ? 1 : 0;
    var wa = Math.floor(a.limI / 5), wb = Math.floor(b.limI / 5); if (wa !== wb) return wa - wb; if (ca !== cb) return ca - cb; return (a.l.v + a.l.rue).localeCompare(b.l.v + b.l.rue); });
  var dernier = {};
  J.forEach(function (j) {
    var has = function (f) { return j.steps.some(function (s) { return s.f === f; }); };
    var sB = -1, eB = -1, team = '';
    /* BBNE travaux */
    if (has('bbne')) { var bs = j.steps.filter(function (s) { return s.f === 'bbne'; }); sB = bs[0].s; eB = bs[bs.length - 1].e; team = bs[0].t; }
    else if (j.dB) {
      var best = null, s0 = j.e0;
      if (j.pin && j.pin.d) { var pk = idx(j.pin.d), pt = j.pin.t && busy[j.pin.t] ? j.pin.t : T[0]; best = { t: pt, s: pk }; if (!free(pt, pk, j.dB)) warn.push('📌 RDV confirmé en conflit : ' + j.l.a + ' le ' + fd(j.pin.d)); j.why.push('RDV ' + (j.pin.c ? 'confirmé avec le locataire' : 'fixé') + ' le ' + fd(j.pin.d) + ' (' + pt + ').'); }
      else T.forEach(function (t) { var s = s0; while (s < H && !(free(t, s, j.dB) && (!j.vmc || cnt.vmc[s] < C.vmcCap))) s++; if (s >= H) return;
        var sc = s - (dernier[t] && dernier[t] === j.l.v + j.l.rue ? 1.5 : 0); if (!best || sc < best.sc) best = { t: t, s: s, sc: sc }; });
      if (best) { mark(best.t, best.s, j.dB, j.ug); dernier[best.t] = j.l.v + j.l.rue; sB = best.s; eB = best.s + j.dB - 1; team = best.t;
        j.steps.push({ f: 'bbne', t: best.t, s: sB, e: eB, prest: j.l.f.bbne });
        if (!j.pin) { var raisons = []; if (best.s > s0) raisons.push('les équipes sont prises avant'); j.why.push('BBNE : ' + best.t + ' du ' + fd(WD[sB]) + (j.dB > 1 ? ' au ' + fd(WD[eB]) : '') + ' (' + j.dB + ' j selon cadence)' + (raisons.length ? ' — ' + raisons.join(', ') : ' — 1er créneau libre') + (best.sc < best.s ? ', même rue que le logement précédent de l\'équipe' : '') + '.'); } }
      else warn.push('Aucune équipe disponible pour ' + j.l.a);
    }
    var ref = sB >= 0 ? sB : j.e0;
    /* VMC pendant l'intervention BBNE */
    if (j.vmc && !has('vmc')) { var v = ref; if (sB >= 0) { while (v <= eB && cnt.vmc[v] >= C.vmcCap) v++; if (v > eB) { v = eB + 1; while (v < H && cnt.vmc[v] >= C.vmcCap) v++; } } else while (v < H && cnt.vmc[v] >= C.vmcCap) v++;
      cnt.vmc[v]++; j.steps.push({ f: 'vmc', s: v, e: v }); j.why.push('VMC GDS le ' + fd(WD[v]) + (sB >= 0 && v <= eB ? ' pendant l\'intervention BBNE' : ' (GDS complet les jours BBNE)') + '.'); }
    var vm = j.steps.filter(function (s) { return s.f === 'vmc'; })[0];
    /* soufflage J+2 (après VMC) */
    if (j.souf && !has('souf')) { var u = Math.max(ref + 2, eB + 1, vm ? vm.s + 1 : 0); var u0 = u; while (u < H && cnt.souf[u] >= C.soufCap) u++; cnt.souf[u]++; j.steps.push({ f: 'souf', s: u, e: u });
      j.why.push('Soufflage ISOWECK le ' + fd(WD[u]) + (u === u0 ? ' (J+2 après le démarrage BBNE' + (vm ? ', VMC faite)' : ')') : ' (ISOWECK complet avant)') + '.'); }
    var so = j.steps.filter(function (s) { return s.f === 'souf'; })[0], apres = Math.max(so ? so.s + 1 : 0, eB + 1, ref);
    /* menuiseries dans la foulée */
    var mS = -1;
    if (j.dM && !has('men') && M.length) { var m0 = Math.max(apres, j.eMen), bm = null; M.forEach(function (t) { var s = m0; while (s < H && !free(t, s, j.dM)) s++; if (s < H && (!bm || s < bm.s)) bm = { t: t, s: s }; });
      if (bm) { mark(bm.t, bm.s, j.dM, j.ug); mS = bm.s; j.steps.push({ f: 'men', t: bm.t, s: bm.s, e: bm.s + j.dM - 1, prest: j.l.f.men });
        var r2 = []; if (j.eMen > apres) r2.push('livraison des menuiseries attendue vers le ' + fd(WD[j.eMen]) + ' (VTE + ' + C.apMen + ' j)'); if (bm.s > m0) r2.push('équipe menuiserie occupée jusque-là (file d\'attente)');
        j.why.push('Menuiserie BBNE (' + j.l.f.men.join(', ') + ') : ' + bm.t + ' le ' + fd(WD[bm.s]) + (r2.length ? ' — ' + r2.join(' ; ') : ' — dans la foulée du soufflage') + '.'); j.attMen = bm.s - apres; } }
    else if (j.dM && !M.length) j.why.push('⚠️ Aucune équipe menuiserie réglée : PE / portes non planifiées.');
    if (j.mext && !has('mext')) { var x0 = mS >= 0 ? mS : Math.max(apres, j.eMen), x = x0; while (x < H && cnt.mext[x] >= C.mextCap) x++; cnt.mext[x]++; j.steps.push({ f: 'mext', s: x, e: x });
      j.why.push('MEXT GROSFILEX le ' + fd(WD[x]) + (x === mS ? ' (même jour que la menuiserie BBNE)' : '') + '.'); }
    j.steps.sort(function (a, b) { return a.s - b.s; });
    j.s = j.steps.length ? j.steps[0].s : -1; j.e = j.steps.reduce(function (m, s) { return Math.max(m, s.e); }, -1); j.team = team;
    j.fin = j.e >= 0 ? WD[j.e] : ''; j.vtsDes = j.e >= 0 ? WD[Math.min(H - 1, j.e + 2)] : '';
    j.retard = j.lim && j.vtsDes > j.lim ? Math.round((D(j.vtsDes) - D(j.lim)) / 864e5) : 0;
    if (j.lim) j.why.push(j.retard ? '⛔ VTS possible le ' + fd(j.vtsDes) + ' : ' + j.retard + ' j après la limite du ' + fd(j.lim) + '.' : '✅ VTS possible le ' + fd(j.vtsDes) + ', limite le ' + fd(j.lim) + ' (marge ' + Math.round((D(j.lim) - D(j.vtsDes)) / 864e5) + ' j).');
  });
  /* indicateurs */
  var R = { C: C, WD: WD, WI: WI, idx: idx, T: T, M: M, J: J, busy: busy, cnt: cnt, warn: warn, L: L, H: H };
  R.fin = J.reduce(function (m, j) { return j.vtsDes > m ? j.vtsDes : m; }, td);
  R.finReel = J.filter(function (j) { return !j.projete; }).reduce(function (m, j) { return j.vtsDes > m ? j.vtsDes : m; }, td);
  R.retard = J.filter(function (j) { return j.retard > 0; }); R.retardReel = R.retard.filter(function (j) { return !j.projete; });
  R.n = { fini: 0, vts: 0, pret: 0, diag: 0, sansvte: 0, bloque: 0, recep: 0 }; L.forEach(function (l) { R.n[l.cat] = (R.n[l.cat] || 0) + 1; });
  var occ = function (Ts, w) { var n = 0, c = 0; Ts.forEach(function (t) { for (var k = w; k < w + 5 && k < H; k++) { c++; if (busy[t][k]) n++; } }); return c ? n / c : 0; };
  R.charge = []; for (var wk = 0; wk < 26; wk++) R.charge.push({ d: WD[wk * 5], tce: occ(T, wk * 5), men: occ(M, wk * 5) });
  /* file d'attente menuiserie : logements soufflés qui attendent leur pose */
  R.fileMen = []; for (var w2 = 0; w2 < 52; w2++) { var k2 = w2 * 5; if (k2 >= H) break; R.fileMen.push({ d: WD[k2], n: J.filter(function (j) { var so2 = j.steps.filter(function (s) { return s.f === 'souf'; })[0], me = j.steps.filter(function (s) { return s.f === 'men'; })[0]; return so2 && me && so2.s <= k2 && me.s > k2; }).length }); }
  R.finTce = T.reduce(function (m, t) { for (var k = H - 1; k >= 0; k--) if (busy[t][k]) return Math.max(m, k); return m; }, 0);
  R.finMen = M.reduce(function (m, t) { for (var k = H - 1; k >= 0; k--) if (busy[t][k]) return Math.max(m, k); return m; }, 0);
  R.goulot = M.length && R.finMen > R.finTce + 20 ? 'men' : R.finTce > R.finMen + 20 ? 'tce' : '';
  return R;
}
var CACHE = null;
function plan() { if (!CACHE || Date.now() - CACHE.t > 45000) CACHE = { t: Date.now(), R: moteur(SIM) }; return CACHE.R; }

/* ================= interface ================= */
var VUE = 'barres', JOUR = null, MOIS = null, FILTRE = '';
var CSS = '#p2{--n:#0B1C2E;--n2:#12253A;--n3:#1A334D;--g:#C9A227;--g2:#E8D5A3;--bg:#0F172A;--s1:#1E293B;--s2:#273449;--l:#334155;--tx:#F1F5F9;--mu:#94A3B8;background:var(--bg);color:var(--tx);margin:-8px -8px 0;border-radius:14px;min-height:80vh;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding-bottom:30px}' +
  '#p2 *{box-sizing:border-box}#p2 a{color:var(--g2)}#p2 .hd{position:sticky;top:0;z-index:20;background:linear-gradient(90deg,var(--n),var(--n3));border-bottom:1px solid var(--l);padding:12px 14px 0;border-radius:14px 14px 0 0}' +
  '#p2 .br{display:flex;align-items:center;gap:10px}#p2 .mk{width:36px;height:36px;border-radius:9px;background:var(--g);color:var(--n);display:grid;place-items:center;font-weight:900;font-size:19px;box-shadow:0 0 18px rgba(201,162,39,.45)}' +
  '#p2 .br b{letter-spacing:.14em}#p2 .br small{display:block;color:var(--g2);font-size:10.5px;letter-spacing:.12em;text-transform:uppercase}#p2 .live{margin-left:auto;font:12px ui-monospace,Menlo,monospace;color:var(--mu);display:flex;gap:6px;align-items:center}' +
  '#p2 .dot{width:8px;height:8px;border-radius:50%;background:#22C55E;box-shadow:0 0 10px #22C55E;animation:p2p 2s infinite}@keyframes p2p{50%{opacity:.35}}' +
  '#p2 nav{display:flex;gap:2px;overflow-x:auto;margin:10px -14px 0;padding:0 8px;scrollbar-width:none}#p2 nav::-webkit-scrollbar{display:none}' +
  '#p2 nav button{background:none;border:0;border-bottom:3px solid transparent;color:var(--mu);padding:9px 11px;white-space:nowrap;font-weight:700;cursor:pointer;font-size:13.5px}#p2 nav button.on{color:var(--tx);border-bottom-color:var(--g)}' +
  '#p2 main{padding:14px}#p2 h2,#p2 h3{font-size:15px;margin:0 0 10px;color:var(--tx)!important;background:none}#p2 .sub{color:var(--mu);font-size:12.5px;margin:-6px 0 12px}' +
  '#p2 .card{background:var(--s1);border:1px solid var(--l);border-radius:12px;padding:13px;margin-bottom:12px}#p2 .g2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:12px}#p2 .g2>.card{margin:0}' +
  '#p2 .kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:9px;margin-bottom:12px}#p2 .k{background:var(--s1);border:1px solid var(--l);border-top:3px solid #3B82F6;border-radius:11px;padding:10px;animation:p2u .4s ease-out both}' +
  '#p2 .k b{display:block;font:800 22px/1.1 ui-monospace,Menlo,monospace}#p2 .k span{font-size:11.5px;color:var(--mu)}#p2 .k.r{border-top-color:#EF4444}#p2 .k.r b{color:#FCA5A5}#p2 .k.a{border-top-color:#F59E0B}#p2 .k.g{border-top-color:#22C55E}#p2 .k.o{border-top-color:var(--g)}#p2 .k.o b{color:var(--g2)}' +
  '@keyframes p2u{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}' +
  '#p2 .hero{position:relative;overflow:hidden;border-radius:14px;padding:16px;background:radial-gradient(120% 140% at 0% 0%,#1d3b66 0%,#0B1C2E 55%),#0B1C2E;border:1px solid #23406a;margin-bottom:12px}' +
  '#p2 .hero:after{content:"";position:absolute;right:-80px;top:-80px;width:260px;height:260px;border-radius:50%;background:radial-gradient(circle,rgba(201,162,39,.35),transparent 65%)}' +
  '#p2 .cd{font:800 34px/1 ui-monospace,Menlo,monospace;color:var(--g2);letter-spacing:.02em}#p2 .cdl{font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--mu)}' +
  '#p2 .btn{background:var(--s2);border:1px solid var(--l);color:var(--tx);border-radius:9px;padding:7px 12px;font-weight:700;cursor:pointer;min-height:36px;font-size:13px;text-decoration:none;display:inline-flex;align-items:center;gap:5px}#p2 .btn.p{background:var(--g);color:var(--n);border-color:var(--g)}#p2 .btn.s{min-height:30px;padding:4px 9px;font-size:12px}#p2 .btn.v{background:#14532d;border-color:#1f7a44;color:#bbf7d0}' +
  '#p2 .tools{display:flex;flex-wrap:wrap;gap:7px;align-items:center;margin-bottom:10px}#p2 input,#p2 select{background:var(--bg);color:var(--tx);border:1px solid var(--l);border-radius:8px;padding:6px 9px;min-height:34px;font:inherit}' +
  '#p2 .lane{display:grid;grid-template-columns:118px 1fr;gap:8px;border-top:1px solid #26344a;padding:8px 0}#p2 .ln{font-size:12px;font-weight:800;color:var(--g2)}#p2 .ln small{display:block;color:var(--mu);font-weight:500}' +
  '#p2 .jobs{display:flex;flex-wrap:wrap;gap:7px}#p2 .job{background:var(--s2);border:1px solid var(--l);border-left:4px solid #3B82F6;border-radius:9px;padding:7px 9px;min-width:180px;flex:1 1 200px;cursor:pointer}#p2 .job:hover{border-color:var(--mu)}' +
  '#p2 .job b{font-size:13px}#p2 .job small{display:block;color:var(--mu);font-size:11.5px}#p2 .tg{display:inline-block;font-size:10.5px;font-weight:800;padding:1px 6px;border-radius:99px;margin-right:3px}' +
  '#p2 .tx{background:#3b2f0b;color:#fcd34d}#p2 .tc{background:#14532d;color:#86efac}#p2 .tp{background:#1e3a8a;color:#93c5fd}#p2 .tr{background:#7f1d1d;color:#fecaca}' +
  '#p2 .cal{display:grid;grid-template-columns:repeat(5,1fr);gap:5px}#p2 .cal .h{font-size:11px;color:var(--mu);text-align:center;font-weight:700}#p2 .cl{background:var(--s1);border:1px solid var(--l);border-radius:9px;min-height:74px;padding:5px;cursor:pointer;font-size:11px;position:relative}' +
  '#p2 .cl:hover{border-color:var(--g)}#p2 .cl .n{font-weight:800;font-size:12px}#p2 .cl.td{outline:2px solid var(--g)}#p2 .cl.off{opacity:.35;cursor:default}#p2 .cl .bar{height:4px;border-radius:2px;margin-top:3px}#p2 .cl i{font-style:normal;display:block;line-height:1.35}' +
  '#p2 table{width:100%;border-collapse:collapse;font-size:12.5px}#p2 th{text-align:left;color:var(--mu);font-size:11px;text-transform:uppercase;letter-spacing:.04em;padding:6px;border-bottom:1px solid var(--l)}#p2 td{padding:6px;border-bottom:1px solid #26344a;vertical-align:top}#p2 tr.cl2{cursor:pointer}#p2 tr.cl2:hover td{background:var(--s2)}' +
  '#p2 .sc{overflow-x:auto}#p2 .mut{color:var(--mu)}#p2 .rec{display:grid;grid-template-columns:30px 1fr;gap:8px;padding:9px 0;border-top:1px solid #26344a}#p2 .rec:first-child{border:0}#p2 .rec i{font-style:normal;font-size:20px}' +
  '#p2 .chain{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}#p2 .st{flex:1 1 120px;background:var(--bg);border:1px solid var(--l);border-top:4px solid #3B82F6;border-radius:9px;padding:8px}#p2 .st b{display:block;font-size:12.5px}#p2 .st small{color:var(--mu)}' +
  '#p2 .why{margin:8px 0 0;padding-left:18px;font-size:12.8px}#p2 .why li{margin:3px 0}#p2 .mod{position:fixed;inset:0;background:rgba(2,6,23,.75);z-index:9999;display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;padding:max(14px,env(safe-area-inset-top)) 10px 40px}' +
  '#p2 .mb{background:var(--s1);border:1px solid var(--l);border-radius:14px;width:min(720px,100%);padding:15px;box-shadow:0 20px 60px rgba(0,0,0,.6)}#p2 .sl{display:grid;grid-template-columns:1fr auto;gap:4px 10px;align-items:center;margin:8px 0}#p2 .sl input[type=range]{width:100%;accent-color:#C9A227}' +
  '#p2 .vs{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:9px}#p2 .vs .k b{font-size:18px}#p2 svg text{font-family:system-ui,sans-serif}#p2 .lg{display:flex;flex-wrap:wrap;gap:10px;font-size:11.5px;color:var(--mu);margin-top:6px}#p2 .lg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:4px;vertical-align:-1px}' +
  '#p2 .gt{overflow-x:auto;-webkit-overflow-scrolling:touch;background:var(--bg)}#p2 .gh{display:flex;position:sticky;top:0;z-index:3;background:var(--n2);border-bottom:1px solid var(--l)}' +
  '#p2 .gl{position:sticky;left:0;z-index:4;flex:none;background:var(--n2);border-right:1px solid var(--l);padding:6px 8px;font-size:12px;overflow:hidden}#p2 .gr2 .gl{background:var(--s1)}#p2 .gl b{display:block;color:var(--g2)}#p2 .gl small{display:block;color:var(--mu);font-size:10.5px;line-height:1.3}' +
  '#p2 .gd{flex:none;text-align:center;font-size:10px;color:var(--mu);padding:3px 0;border-left:1px solid #1f2b3e}#p2 .gd b{display:block;color:var(--g2);font-size:10.5px;text-align:left;padding-left:3px;white-space:nowrap}#p2 .gd.mo{border-left:1px solid #3b4b63}#p2 .gd.td{background:rgba(201,162,39,.18);color:var(--tx)}' +
  '#p2 .gr2{display:flex;border-bottom:1px solid #26344a}#p2 .gz{position:relative;flex:none}#p2 .gc{position:absolute;top:0;bottom:0;border-left:1px solid #1a2638}#p2 .gc.mo{border-left-color:#33445c}#p2 .gc.td{background:rgba(201,162,39,.10);border-left:2px solid var(--g)}' +
  '#p2 .gb{position:absolute;height:28px;border-radius:6px;padding:2px 6px;font-size:11px;line-height:24px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;border:1px solid rgba(255,255,255,.25);box-shadow:0 2px 6px rgba(0,0,0,.35);font-weight:600;animation:p2g .45s ease-out both;transform-origin:left}' +
  '#p2 .gb:hover{filter:brightness(1.15);z-index:2}@keyframes p2g{from{transform:scaleX(0)}to{transform:scaleX(1)}}#p2 .gb.fx{background-image:repeating-linear-gradient(45deg,rgba(255,255,255,.18) 0 6px,transparent 6px 12px)!important}' +
  '#p2 .gb.dg{cursor:grab;touch-action:pan-y}#p2 .gghost{position:fixed;z-index:10001;pointer-events:none;opacity:.9;transform:scale(1.05);box-shadow:0 10px 30px rgba(0,0,0,.6)}#p2 .gz.drop{background:rgba(201,162,39,.12)}#p2 .gb.pn{border:2px solid #86efac}#p2 .gb.lt{box-shadow:inset 0 -4px 0 #EF4444,0 2px 6px rgba(0,0,0,.35)}#p2 .gb.pj{opacity:.6;border-style:dashed}' +
  '#p2toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#C9A227;color:#0B1C2E;padding:10px 16px;border-radius:10px;font-weight:800;z-index:10000;display:none}' +
  '@media print{body *{visibility:hidden}#p2print,#p2print *{visibility:visible}#p2print{position:absolute;left:0;top:0;width:100%;color:#000;background:#fff}#p2print .job{border:1px solid #999!important;background:#fff!important;color:#000!important}#p2print small{color:#333!important}}';
function toastP(m) { var t = document.getElementById('p2toast'); if (!t) { t = document.createElement('div'); t.id = 'p2toast'; document.body.appendChild(t); } t.textContent = m; t.style.display = 'block'; clearTimeout(toastP.h); toastP.h = setTimeout(function () { t.style.display = 'none'; }, 2400); }
var okFin = function () { try { return typeof window.okOps === 'function' ? !!okOps() : can('conducteur'); } catch (e) { return false; } };
var VUES = [['mission', '🛰️ Mission'], ['barres', '📊 Planning équipes'], ['jour', '📋 Jour'], ['mois', '🗓️ Mois'], ['annee', '📈 Année'], ['appels', '📞 À appeler'], ['liste', '🏠 Logements'], ['sim', '🧪 Simulateur'], ['classique', '🎛️ Command Center'], ['regles', '❓ Comment ça marche']];
var TAGC = { pret: ['tp', 'Prêt'], diag: ['tx', 'Diag attendu'], sansvte: ['tx', 'VTE à faire'], bloque: ['tr', 'Bloqué'], recep: ['tc', 'À réceptionner'] };
function jobDuJour(R, k, lane) { var out = []; R.J.forEach(function (j) { j.steps.forEach(function (s) { if (k >= s.s && k <= s.e && (lane ? (s.t === lane) : true)) out.push({ j: j, s: s }); }); }); return out; }
function tags(j) { var t = ''; if (j.steps.some(function (s) { return s.fx; })) t += '<span class="tg tx">📅 Excel</span>'; if (j.pin) t += '<span class="tg tc">' + (j.pin.c ? '✅ RDV confirmé' : '📌 fixé') + (j.pin.cr ? ' · ' + (CRN[j.pin.cr] || CRN.M)[0] : '') + '</span>'; if (j.projete) t += '<span class="tg tp">projeté</span>'; if (j.retard) t += '<span class="tg tr">+' + j.retard + ' j</span>'; return t; }
function carte(j, s) { var c = FAMC[s.f] || '#3B82F6'; var pr = s.prest && s.prest.length ? s.prest.join(', ') : FAMN[s.f]; return '<div class="job" data-ug="' + j.ug + '" style="border-left-color:' + c + '"><b>' + esc(j.l.a || j.ug) + '</b> <span class="mut" style="font-size:11px">' + esc(j.l.v) + '</span>' +
  '<small>' + esc(pr) + (s.e > s.s ? ' · ' + (s.e - s.s + 1) + ' j' : '') + '</small><small>' + (j.l.nom ? '👤 ' + esc(j.l.nom) + ' ' : '') + (j.l.tel ? '· 📞 ' + esc(j.l.tel) : '') + '</small><div style="margin-top:3px">' + tags(j) + '</div></div>'; }

function vMission(R) {
  var td = TODAY(), j0 = Math.max(0, Math.round((D(R.fin) - D(td)) / 864e5)), jr = Math.max(0, Math.round((D(R.finReel) - D(td)) / 864e5));
  var reste = R.J.length, pret = R.n.pret || 0;
  var semaine = R.J.filter(function (j) { return j.s >= 0 && j.s < 5; }).length;
  var html = '<div class="hero"><div style="position:relative;z-index:1;display:flex;flex-wrap:wrap;gap:18px;align-items:flex-end;justify-content:space-between">' +
    '<div><div class="cdl">Fin projetée du chantier Évolud 1</div><div class="cd">J − ' + j0 + '</div><div style="margin-top:4px;font-weight:700">' + fdy(R.fin) + '</div><div class="mut" style="font-size:12px">dont logements déjà visités et débloqués : fin le ' + fdy(R.finReel) + ' (J − ' + jr + ')</div></div>' +
    '<div style="text-align:right"><div class="cdl">Moyens</div><div style="font-weight:800">' + R.T.length + ' équipe' + (R.T.length > 1 ? 's' : '') + ' BBNE · ' + R.M.length + ' menuiserie</div><div class="mut" style="font-size:12px">GDS ' + R.C.vmcCap + '/j · ISOWECK ' + R.C.soufCap + '/j · GROSFILEX ' + R.C.mextCap + '/j</div></div></div></div>';
  var age = ageExcel(), arep = aReporter(), sansTel = R.J.filter(function (j) { return j.s >= 0 && j.s < 15 && !j.projete && !j.l.tel; }).length;
  if (age != null && age >= 2 || arep) html += '<div class="card" style="border-color:#C9A227;background:#2a2410;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between"><div>' +
    (age != null && age >= 2 ? '📄 Planning Excel importé il y a <b>' + age + ' jour(s)</b> : les données peuvent être anciennes. ' : '') + (arep ? '📅 <b>' + arep + ' RDV confirmé(s)</b> dans l\'appli à écrire dans l\'Excel.' : '') + '</div><a class="btn s p" href="#/syncxl">🔄 Synchroniser l\'Excel</a></div>';
  html += '<div class="kp"><div class="k o"><b>' + reste + '</b><span>logements à terminer</span></div><div class="k g"><b>' + pret + '</b><span>prêts à démarrer</span></div><div class="k a"><b>' + (R.n.diag || 0) + '</b><span>attendent un diag</span></div>' +
    '<div class="k a"><b>' + (R.n.sansvte || 0) + '</b><span>VTE à faire</span></div><div class="k r"><b>' + R.retardReel.length + '</b><span>hors délai (logements réels)</span></div><div class="k"><b>' + semaine + '</b><span>démarrages cette semaine</span></div></div>';
  /* recommandations */
  var rec = [];
  if (R.goulot === 'men') { var alt = moteur(Object.assign({}, SIM || {}, { men: R.M.length + 1 })); rec.push(['🚪', '<b>La menuiserie est le goulot.</b> Les ' + R.T.length + ' équipes BBNE finissent le ' + fd(R.WD[R.finTce]) + ', la menuiserie le ' + fd(R.WD[R.finMen]) + '. Avec <b>une équipe menuiserie de plus</b> : fin le <b>' + fd(alt.fin) + '</b> au lieu du ' + fd(R.fin) + ', ' + alt.retardReel.length + ' logement(s) hors délai au lieu de ' + R.retardReel.length + '.']); }
  if (R.goulot === 'tce') { var alt2 = moteur(Object.assign({}, SIM || {}, { tce: R.T.length + 1 })); rec.push(['👷', '<b>Les équipes BBNE sont le goulot.</b> Avec <b>une équipe de plus</b> : fin le <b>' + fd(alt2.fin) + '</b> au lieu du ' + fd(R.fin) + '.']); }
  var c4 = R.charge.slice(0, 4), vide = c4.findIndex(function (c) { return c.tce < .6; });
  if (vide >= 0) rec.push(['📉', '<b>Équipes BBNE pas pleines</b> la semaine du ' + fd(c4[vide].d) + ' (' + Math.round(c4[vide].tce * 100) + ' %). Il manque des logements prêts : relancer les diags (' + (R.n.diag || 0) + ' en attente) et faire des VTE.']);
  rec.push(['☢️', 'Pour ne jamais arrêter les équipes, il faut recevoir au moins <b>' + Math.ceil(R.T.length * 5 / 1.3) + ' diags conformes par semaine</b> (rythme réglé : ' + R.C.diagSem + '/sem.).']);
  var aApp = appels(R).length; if (aApp) rec.push(['📞', '<b>' + aApp + ' locataire(s) à appeler</b> pour confirmer les démarrages des 15 prochains jours.', 'appels']);
  if (sansTel) rec.push(['📵', '<b>' + sansTel + ' logement(s)</b> à démarrer sous 15 jours sans téléphone locataire dans l\'Excel (onglet coordonnées) : à compléter pour pouvoir appeler.', 'liste']);
  if (R.warn.length) rec.push(['⚠️', R.warn.slice(0, 4).map(esc).join('<br>') + (R.warn.length > 4 ? '<br>… et ' + (R.warn.length - 4) + ' autre(s)' : '')]);
  html += '<div class="g2"><div class="card"><h2>🧠 Ce qu\'il faut faire</h2>' + rec.map(function (r) { return '<div class="rec"><i>' + r[0] + '</i><div>' + r[1] + (r[2] ? ' <button class="btn s" data-v="' + r[2] + '">Ouvrir</button>' : '') + '</div></div>'; }).join('') + '</div>';
  /* charge 12 semaines */
  var W = 340, Hh = 140, n = 12, bw = W / n;
  var svg = '<svg viewBox="0 0 ' + W + ' ' + (Hh + 22) + '" style="width:100%;height:auto">' + [0, .5, 1].map(function (y) { return '<line x1="0" x2="' + W + '" y1="' + (Hh - y * Hh) + '" y2="' + (Hh - y * Hh) + '" stroke="#26344a"/>'; }).join('') +
    R.charge.slice(0, n).map(function (c, i) { var h1 = c.tce * Hh, h2 = c.men * Hh; return '<rect x="' + (i * bw + 3) + '" y="' + (Hh - h1) + '" width="' + (bw / 2 - 3) + '" height="' + h1 + '" rx="2" fill="#3B82F6"><title>BBNE ' + Math.round(c.tce * 100) + ' %</title></rect><rect x="' + (i * bw + bw / 2) + '" y="' + (Hh - h2) + '" width="' + (bw / 2 - 3) + '" height="' + h2 + '" rx="2" fill="#C9A227"><title>Menuiserie ' + Math.round(c.men * 100) + ' %</title></rect><text x="' + (i * bw + bw / 2) + '" y="' + (Hh + 14) + '" font-size="9" fill="#94A3B8" text-anchor="middle">' + fd(c.d) + '</text>'; }).join('') + '</svg>';
  html += '<div class="card"><h2>📊 Charge des 12 prochaines semaines</h2>' + svg + '<div class="lg"><span><i style="background:#3B82F6"></i>Équipes BBNE</span><span><i style="background:#C9A227"></i>Menuiserie</span><span>100 % = toutes les équipes occupées</span></div></div></div>';
  /* file d'attente menuiserie */
  var F = R.fileMen.slice(0, 40), mx = Math.max(5, Math.max.apply(null, F.map(function (x) { return x.n; }))), W2 = 340, H2 = 110;
  var pts = F.map(function (x, i) { return (i * W2 / (F.length - 1 || 1)).toFixed(1) + ',' + (H2 - x.n / mx * H2).toFixed(1); }).join(' ');
  html += '<div class="g2"><div class="card"><h2>🚪 File d\'attente menuiserie</h2><div class="sub" style="margin:0 0 8px">Logements soufflés qui attendent leur pose (ils restent « ouverts » et consomment leur délai).</div><svg viewBox="0 0 ' + W2 + ' ' + (H2 + 18) + '" style="width:100%;height:auto"><polyline points="0,' + H2 + ' ' + pts + ' ' + W2 + ',' + H2 + '" fill="rgba(201,162,39,.18)" stroke="none"/><polyline points="' + pts + '" fill="none" stroke="#C9A227" stroke-width="2"/>' +
    [0, Math.floor(F.length / 2), F.length - 1].map(function (i) { return F[i] ? '<text x="' + Math.min(W2 - 30, i * W2 / (F.length - 1 || 1)) + '" y="' + (H2 + 14) + '" font-size="9" fill="#94A3B8">' + fd(F[i].d) + '</text>' : ''; }).join('') + '<text x="4" y="12" font-size="10" fill="#E8D5A3">max ' + Math.max.apply(null, F.map(function (x) { return x.n; })) + ' logements</text></svg></div>';
  /* prochains démarrages */
  var nx = R.J.filter(function (j) { return j.s >= 0 && j.s < 10; }).sort(function (a, b) { return a.s - b.s; }).slice(0, 12);
  html += '<div class="card"><h2>🚀 Prochains démarrages</h2><table><tr><th>Date</th><th>Logement</th><th>Équipe</th><th></th></tr>' + nx.map(function (j) { return '<tr class="cl2" data-ug="' + j.ug + '"><td>' + fdl(R.WD[j.s]) + '</td><td>' + esc(j.l.a) + ' <span class="mut">' + esc(j.l.v) + '</span></td><td>' + esc(j.team || (j.steps[0] ? FAMN[j.steps[0].f] : '—')) + '</td><td>' + tags(j) + '</td></tr>'; }).join('') + '</table></div></div>';
  return html;
}
var GZ = 30, GOFF = 0;
function vBarres(R) {   /* Saïd 04/12 : « il n'y a pas de barres comme la 1re version, c'était mieux » → planning à barres par équipe */
  var N = GZ, w = N <= 10 ? 66 : N <= 30 ? 38 : 22, off = Math.max(0, Math.min(GOFF, R.H - N)), LW = 116, W = N * w;
  var rows = [];
  R.T.forEach(function (t) { rows.push({ n: t, sub: 'BBNE travaux', f: function (s) { return s.t === t; } }); });
  [['vmc', 'GDS', 'VMC'], ['souf', 'ISOWECK', 'soufflage']].forEach(function (x) { rows.push({ n: x[1], sub: x[2], cum: x[0], f: function (s) { return s.f === x[0]; } }); });
  R.M.forEach(function (t) { rows.push({ n: t, sub: 'PE · portes BBNE', f: function (s) { return s.t === t; } }); });
  [['mext', 'GROSFILEX', 'MEXT'], ['autre', 'Autres', 'DB, Dussart, Phenix…']].forEach(function (x) { rows.push({ n: x[1], sub: x[2], cum: x[0], f: function (s) { return s.f === x[0]; } }); });
  var head = '<div class="gh" style="width:' + (LW + W) + 'px"><div class="gl" style="width:' + LW + 'px"></div>';
  for (var k = off; k < off + N; k++) { var d = R.WD[k], dd = D(d), lun = dd.getDay() === 1 || k === off;
    head += '<div class="gd' + (d === TODAY() ? ' td' : '') + (dd.getDay() === 1 ? ' mo' : '') + '" style="width:' + w + 'px">' + (lun ? '<b>' + (k === off || dd.getDay() === 1 ? 'S' + semaine(d) : '') + '</b>' : '<b>&nbsp;</b>') + '<span>' + (w >= 30 ? JS[dd.getDay()].slice(0, 2) + ' ' : '') + dd.getDate() + '</span></div>'; }
  head += '</div>';
  var body = rows.map(function (r) {
    var bars = [];
    R.J.forEach(function (j) { j.steps.forEach(function (s) { if (r.f(s) && s.e >= off && s.s < off + N) bars.push({ j: j, s: s }); }); });
    bars.sort(function (a, b) { return a.s.s - b.s.s; });
    var lanes = [];   // empilement (ressources à plusieurs interventions / jour)
    bars.forEach(function (b) { var L = 0; while (lanes[L] != null && lanes[L] >= b.s.s) L++; lanes[L] = b.s.e; b.L = L; });
    var nl = Math.max(1, lanes.length), hh = Math.max(56, nl * 34 + 6);
    var grid = ''; for (var k2 = 0; k2 < N; k2++) { var d2 = R.WD[off + k2]; grid += '<div class="gc' + (d2 === TODAY() ? ' td' : '') + (D(d2).getDay() === 1 ? ' mo' : '') + '" style="left:' + (k2 * w) + 'px;width:' + w + 'px"></div>'; }
    var html = bars.map(function (b, i) { var s0 = Math.max(b.s.s, off), e0 = Math.min(b.s.e, off + N - 1), c = FAMC[b.s.f] || '#3B82F6';
      var lab = (b.j.l.a || b.j.ug).replace(/^(\d+\s*[A-Za-z]?)\s+(rue|avenue|av\.|place|cité|chemin|allée|impasse|boulevard|bd)\s+(de la |du |des |de l'|d'|de )?/i, '$1 ');
      return '<div data-f="' + b.s.f + '" class="gb' + (b.s.f === 'bbne' && !b.s.fx ? ' dg' : '') + (b.s.fx ? ' fx' : '') + (b.j.pin ? ' pn' : '') + (b.j.retard ? ' lt' : '') + (b.j.projete ? ' pj' : '') + '" data-ug="' + b.j.ug + '" title="' + esc(b.j.l.a + ' · ' + b.j.l.v + ' · ' + FAMN[b.s.f] + ' · ' + fdl(R.WD[b.s.s]) + (b.s.e > b.s.s ? ' → ' + fdl(R.WD[b.s.e]) : '') + (b.j.retard ? ' · +' + b.j.retard + ' j' : '')) + '" style="left:' + ((s0 - off) * w + 1) + 'px;width:' + ((e0 - s0 + 1) * w - 2) + 'px;top:' + (b.L * 34 + 4) + 'px;background:' + c + ';animation-delay:' + Math.min(i * 12, 600) + 'ms">' + (w * (e0 - s0 + 1) >= 34 ? esc(lab) : '') + '</div>'; }).join('');
    return '<div class="gr2" style="width:' + (LW + W) + 'px"><div class="gl" style="width:' + LW + 'px;height:' + hh + 'px"><b>' + esc(r.n) + '</b><small>' + esc(r.sub) + '</small><small>' + bars.length + ' interv.</small></div><div class="gz"' + (r.cum ? '' : ' data-lane="' + esc(r.n) + '"') + ' data-off="' + off + '" data-w="' + w + '" style="width:' + W + 'px;height:' + hh + 'px">' + grid + html + '</div></div>';
  }).join('');
  var tools = '<div class="tools"><button class="btn s" data-g="-1">◀</button><button class="btn s" data-g="0">Aujourd\'hui</button><button class="btn s" data-g="1">▶</button>' +
    [[10, '2 sem.'], [30, '6 sem.'], [60, '3 mois']].map(function (z) { return '<button class="btn s' + (GZ === z[0] ? ' p' : '') + '" data-gz="' + z[0] + '">' + z[1] + '</button>'; }).join('') +
    '<span class="mut" style="font-size:12px">du ' + fd(R.WD[off]) + ' au ' + fd(R.WD[off + N - 1]) + ' · touchez une barre pour le détail</span></div>';
  return tools + '<div class="card" style="padding:0;overflow:hidden"><div class="gt">' + head + body + '</div></div>' +
    '<div class="lg">' + ['bbne', 'vmc', 'souf', 'men', 'mext'].map(function (f) { return '<span><i style="background:' + FAMC[f] + '"></i>' + FAMN[f] + '</span>'; }).join('') + '<span>▨ RDV Excel</span><span>✅ bord vert = RDV confirmé</span><span>pointillés = projeté</span><span>trait rouge en bas = hors délai</span><span>✋ glissez une barre BBNE (appui long sur téléphone) pour la déplacer</span></div>';
}
var semaine = function (s) { var x = D(s); x.setDate(x.getDate() + 3 - ((x.getDay() + 6) % 7)); var y = new Date(x.getFullYear(), 0, 4, 12); return 1 + Math.round(((x - y) / 864e5 - 3 + ((y.getDay() + 6) % 7)) / 7); };
function vJour(R) {
  var k = JOUR; if (k == null) { k = 0; while (k < 30 && !jobDuJour(R, k).length) k++; if (k >= 30) k = 0; } if (k >= R.H) k = R.H - 1; JOUR = k; var d = R.WD[k];
  var html = '<div class="tools"><button class="btn s" data-j="-1">◀</button><b style="font-size:16px">' + fdl(d) + ' ' + D(d).getFullYear() + '</b><button class="btn s" data-j="1">▶</button><button class="btn s" data-j="0">Aujourd\'hui</button><button class="btn s" data-j="d">Demain</button><input type="date" id="p2d" value="' + d + '"><button class="btn s" id="p2pr">🖨️ Feuille de route</button></div>';
  var lanes = R.T.map(function (t) { return [t, 'BBNE travaux', function (x) { return x.s.t === t; }]; }).concat([['GDS', 'VMC', function (x) { return x.s.f === 'vmc'; }], ['ISOWECK', 'soufflage', function (x) { return x.s.f === 'souf'; }]])
    .concat(R.M.map(function (t) { return [t, 'PE · portes BBNE', function (x) { return x.s.t === t; }]; })).concat([['GROSFILEX', 'MEXT', function (x) { return x.s.f === 'mext'; }], ['Autres', 'DB, Dussart, Phenix…', function (x) { return x.s.f === 'autre'; }]]);
  var all = jobDuJour(R, k);
  html += '<div class="card" id="p2print"><h2>📋 ' + fdl(d) + ' — ' + all.length + ' intervention(s)</h2>' + lanes.map(function (L) { var A = all.filter(L[2]); return '<div class="lane"><div class="ln">' + esc(L[0]) + '<small>' + esc(L[1]) + '</small></div><div class="jobs">' + (A.length ? A.map(function (x) { return carte(x.j, x.s); }).join('') : R.busy[L[0]] && R.busy[L[0]][k] === 'ABS' ? '<span style="font-size:12px;color:#fcd34d">🏖️ Absente</span>' : '<span class="mut" style="font-size:12px">— libre —</span>') + '</div></div>'; }).join('') + '</div>';
  return html;
}
function vMois(R) {
  var d0 = MOIS || TODAY().slice(0, 7), y = +d0.slice(0, 4), m = +d0.slice(5, 7) - 1, first = new Date(y, m, 1, 12), last = new Date(y, m + 1, 0, 12);
  var html = '<div class="tools"><button class="btn s" data-m="-1">◀</button><b style="font-size:16px">' + ML[m] + ' ' + y + '</b><button class="btn s" data-m="1">▶</button><button class="btn s" data-m="0">Ce mois-ci</button></div>';
  html += '<div class="cal">' + ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven'].map(function (x) { return '<div class="h">' + x + '</div>'; }).join('');
  var lead = (first.getDay() + 6) % 7; if (lead > 4) lead = 0; for (var i = 0; i < lead; i++) html += '<div></div>';
  var capJ = R.T.length;
  for (var dd = new Date(first); dd <= last; dd.setDate(dd.getDate() + 1)) { var w = dd.getDay(); if (w === 0 || w === 6) continue; var s = iso(dd), k = R.WI[s];
    if (k == null) { html += '<div class="cl off"><div class="n">' + dd.getDate() + '</div><i class="mut">' + (s < TODAY() ? '' : 'fermé / férié') + '</i></div>'; continue; }
    var A = jobDuJour(R, k), nb = A.filter(function (x) { return x.s.f === 'bbne' && x.s.s === k; }).length, nT = A.filter(function (x) { return x.s.f === 'bbne'; }).length, nv = A.filter(function (x) { return x.s.f === 'vmc'; }).length, ns = A.filter(function (x) { return x.s.f === 'souf'; }).length, nm = A.filter(function (x) { return x.s.f === 'men' || x.s.f === 'mext'; }).length, fx = A.filter(function (x) { return x.s.fx; }).length;
    var ch = capJ ? nT / capJ : 0, col = ch >= 1 ? '#22C55E' : ch >= .5 ? '#F59E0B' : '#EF4444';
    html += '<div class="cl' + (s === TODAY() ? ' td' : '') + '" data-k="' + k + '"><div class="n">' + dd.getDate() + (fx ? ' <span class="tg tx" style="font-size:9px">📅' + fx + '</span>' : '') + '</div>' +
      (nb ? '<i>🚀 ' + nb + ' démarrage' + (nb > 1 ? 's' : '') + '</i>' : '') + (nv ? '<i>🌀 ' + nv + ' VMC</i>' : '') + (ns ? '<i>🧶 ' + ns + ' souffl.</i>' : '') + (nm ? '<i>🚪 ' + nm + ' menuis.</i>' : '') + '<div class="bar" style="background:' + col + ';width:' + Math.min(100, Math.round(ch * 100)) + '%"></div></div>'; }
  html += '</div><div class="lg"><span><i style="background:#22C55E"></i>équipes BBNE pleines</span><span><i style="background:#F59E0B"></i>à moitié</span><span><i style="background:#EF4444"></i>sous-chargées</span><span>📅 = RDV posés dans l\'Excel · touchez un jour pour le détail</span></div>';
  return html;
}
function vAnnee(R) {
  var td = TODAY(), mois = [], y = +td.slice(0, 4), m = +td.slice(5, 7) - 1, fin = R.fin;
  for (var i = 0; i < 24; i++) { var mm = (m + i) % 12, yy = y + Math.floor((m + i) / 12), key = yy + '-' + pad(mm + 1); mois.push({ k: key, l: MS[mm] + ' ' + String(yy).slice(2), d: 0, f: 0, r: 0 }); if (key >= fin.slice(0, 7) && i >= 11) break; }
  var M = {}; mois.forEach(function (x) { M[x.k] = x; });
  R.J.forEach(function (j) { if (j.s >= 0) { var a = M[R.WD[j.s].slice(0, 7)]; if (a) a.d++; } if (j.vtsDes) { var b = M[j.vtsDes.slice(0, 7)]; if (b) { b.f++; if (j.retard) b.r++; } } });
  var tot = R.J.length, cum = 0, W = 360, H = 170, n = mois.length, bw = W / n, mx = Math.max(5, Math.max.apply(null, mois.map(function (x) { return Math.max(x.d, x.f); })));
  var pts = mois.map(function (x, i) { cum += x.f; x.c = cum; return (i * bw + bw / 2).toFixed(1) + ',' + (H - cum / Math.max(1, tot) * H).toFixed(1); }).join(' ');
  var svg = '<svg viewBox="0 0 ' + W + ' ' + (H + 24) + '" style="width:100%;height:auto">' + [0, .25, .5, .75, 1].map(function (q) { return '<line x1="0" x2="' + W + '" y1="' + (H - q * H) + '" y2="' + (H - q * H) + '" stroke="#26344a"/><text x="' + (W - 2) + '" y="' + (H - q * H - 2) + '" font-size="8" fill="#64748B" text-anchor="end">' + Math.round(q * 100) + ' %</text>'; }).join('') +
    mois.map(function (x, i) { var h1 = x.d / mx * H * .9, h2 = x.f / mx * H * .9, hr = x.r / mx * H * .9; return '<rect x="' + (i * bw + 2) + '" y="' + (H - h1) + '" width="' + (bw / 2 - 2) + '" height="' + h1 + '" fill="#3B82F6" rx="2"><title>' + x.l + ' : ' + x.d + ' démarrages</title></rect><rect x="' + (i * bw + bw / 2) + '" y="' + (H - h2) + '" width="' + (bw / 2 - 2) + '" height="' + h2 + '" fill="#22C55E" rx="2"><title>' + x.l + ' : ' + x.f + ' VTS possibles (' + x.r + ' en retard)</title></rect>' + (hr ? '<rect x="' + (i * bw + bw / 2) + '" y="' + (H - hr) + '" width="' + (bw / 2 - 2) + '" height="' + hr + '" fill="#EF4444" rx="2"/>' : '') + (i % 2 ? '' : '<text x="' + (i * bw + bw / 2) + '" y="' + (H + 12) + '" font-size="8" fill="#94A3B8" text-anchor="middle">' + x.l + '</text>'); }).join('') +
    '<polyline points="' + pts + '" fill="none" stroke="#C9A227" stroke-width="2.2"/></svg>';
  var html = '<div class="card"><h2>📈 Trajectoire jusqu\'à la fin du chantier</h2><div class="sub" style="margin:0 0 8px">Barres : démarrages (bleu) et VTS possibles (vert, rouge = hors délai) par mois · courbe or : % du reste à faire terminé.</div>' + svg + '</div>';
  html += '<div class="card"><h2>🗓️ Mois par mois</h2><div class="sc"><table><tr><th>Mois</th><th>Démarrages</th><th>VTS possibles</th><th>dont hors délai</th><th>Cumul</th></tr>' + mois.map(function (x) { return '<tr class="cl2" data-mo="' + x.k + '"><td><b>' + x.l + '</b></td><td>' + x.d + '</td><td>' + x.f + '</td><td>' + (x.r ? '<span style="color:#FCA5A5">' + x.r + '</span>' : '0') + '</td><td>' + Math.round(x.c / Math.max(1, tot) * 100) + ' %</td></tr>'; }).join('') + '</table></div></div>';
  return html;
}
function appels(R) { var C0 = CALLS(), td = TODAY(); return R.J.filter(function (j) { return j.s >= 0 && j.s < 15 && !j.pin && !j.projete && !j.steps.some(function (s) { return s.fx; }); }).map(function (j) { var c = C0[j.ug] || []; j.ap = c; return j; }).sort(function (a, b) { return a.s - b.s; }); }
var CRN = { M: ['🌅 Matin', 'à 8h'], A: ['🌇 Après-midi', 'à 13h30'], J: ['☀️ Journée', 'à 8h (journée)'] };
function creneauTxt(j) { var c = j.pin && j.pin.cr; return (CRN[c] || CRN.M)[1]; }
function dispoLoc(ug) { try { var v = typeof vteOf === 'function' ? vteOf(ug) : null, l = (typeof log === 'function' ? log(ug) : null) || {}; return String((v && v.loc && v.loc.dispo) || (l.loc && l.loc.dispo) || '').trim(); } catch (e) { return ''; } }
function rdvExcel() {   /* RDV confirmés dans l'appli à écrire dans l'onglet Planning de l'Excel (outils.js xldWriteBack) */
  var R = plan(), P = PINS(), td = TODAY(), LAB = { bbne: 'BBNE PLACO', vmc: 'GDS', souf: 'ISOWECK' }, out = [];
  R.J.forEach(function (j) { var p = P[j.ug]; if (!p || !p.c) return; j.steps.forEach(function (s) { if (s.fx || !LAB[s.f]) return; for (var k = s.s; k <= s.e; k++) if (R.WD[k] >= td) out.push([j.ug, R.WD[k], LAB[s.f]]); }); });
  return out;
}
function aReporter() { var R = plan(), P = PINS(); return R.J.filter(function (j) { return P[j.ug] && P[j.ug].c && !j.steps.some(function (s) { return s.fx; }); }).length; }
function ageExcel() { try { var o = window.__xldSrc, le = o && o.le ? o.le : (typeof XLD !== 'undefined' && XLD.R ? XLD.R.le : ''); return le ? Math.floor((Date.now() - new Date(le).getTime()) / 864e5) : null; } catch (e) { return null; } }
function smsTxt(j, R) { var d = R.WD[j.s], so = j.steps.filter(function (s) { return s.f === 'souf'; })[0], vm = j.steps.filter(function (s) { return s.f === 'vmc'; })[0];
  return 'Bonjour' + (j.l.nom ? ' ' + j.l.nom : '') + ', BBNE pour les travaux Évolud au ' + j.l.a + '. Nous vous proposons de démarrer le ' + fdl(d) + ' ' + creneauTxt(j) + (vm ? ' (VMC le même jour' : '') + (so ? (vm ? ', isolation le ' : ' (isolation le ') + fdl(R.WD[so.s]) + ')' : vm ? ')' : '') + '. Merci de nous confirmer par retour de SMS. Bonne journée.'; }
function vAppels(R) {
  var A = appels(R);
  var html = '<div class="card"><h2>📞 Locataires à appeler — démarrages des 15 prochains jours</h2><div class="sub" style="margin:0 0 8px">Les dates sont proposées par le moteur. Appelez, puis notez le résultat : « RDV confirmé » fige la date dans le planning.</div>';
  if (!A.length) return html + '<div class="mut">Rien à appeler : tous les démarrages proches sont confirmés ou viennent de l\'Excel.</div></div>';
  html += A.map(function (j) { var tel = j.l.tel, last = j.ap[j.ap.length - 1], relance = last && last[1] === 'nr' ? addD(new Date(last[0]).toISOString().slice(0, 10), 2) : '';
    return '<div class="card" style="background:var(--s2);margin-bottom:8px"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px"><div><b>' + esc(j.l.a) + '</b> <span class="mut">' + esc(j.l.v) + ' · UG ' + j.ug + '</span><br>' +
      '<span>👤 ' + esc(j.l.nom || 'locataire') + ' · ' + (tel ? '📞 ' + esc(tel) : '<span style="color:#FCA5A5">pas de téléphone dans l\'Excel</span>') + '</span>' + (dispoLoc(j.ug) ? '<br><span style="font-size:12px;color:#86efac">🕑 Dispo locataire (VTE) : ' + esc(dispoLoc(j.ug)) + '</span>' : '') + '<br><span class="mut" style="font-size:12px">Proposé : <b style="color:#E8D5A3">' + fdl(R.WD[j.s]) + '</b> · ' + esc(j.team) + (j.ap.length ? ' · ' + j.ap.length + ' appel(s), dernier ' + (last[1] === 'nr' ? 'sans réponse' : last[1] === 'rep' ? 'à reporter' : 'ok') + (relance ? ' → relance le ' + fd(relance) : '') : '') + '</span></div>' +
      '<div class="tools" style="margin:0">' + (tel ? '<a class="btn s p" href="tel:' + esc(tel) + '">📞 Appeler</a><a class="btn s" href="sms:' + esc(tel) + '?&body=' + encodeURIComponent(smsTxt(j, R)) + '">💬 SMS</a>' : '') +
      '<select data-cr="' + j.ug + '" style="min-height:30px;padding:2px 6px"><option value="M">🌅 Matin</option><option value="A">🌇 Après-midi</option><option value="J">☀️ Journée</option></select><button class="btn s v" data-ok="' + j.ug + '">✅ RDV confirmé</button><button class="btn s" data-nr="' + j.ug + '">📵 Pas de réponse</button><button class="btn s" data-ug="' + j.ug + '">🔎 Détail</button></div></div></div>'; }).join('');
  return html + '</div>';
}
function vListe(R) {
  var f = FILTRE.toLowerCase(), L = R.J.filter(function (j) { return !f || (j.l.a + ' ' + j.l.v + ' ' + j.ug + ' ' + j.l.nom + ' ' + j.team).toLowerCase().indexOf(f) >= 0 || (f === 'retard' && j.retard) || (f === 'diag' && j.cat === 'diag'); });
  L.sort(function (a, b) { return (a.s < 0 ? 1e6 : a.s) - (b.s < 0 ? 1e6 : b.s); });
  return '<div class="tools"><input id="p2f" placeholder="🔎 adresse, UG, équipe, « retard », « diag »…" value="' + esc(FILTRE) + '" style="flex:1;min-width:200px"><span class="mut">' + L.length + ' logement(s)</span></div><div class="card sc"><table><tr><th>Démarrage</th><th>Logement</th><th>État</th><th>Équipe</th><th>VTS possible</th><th>Limite</th><th></th></tr>' +
    L.slice(0, 400).map(function (j) { var t = TAGC[j.cat] || ['tp', j.cat]; return '<tr class="cl2" data-ug="' + j.ug + '"><td>' + (j.s >= 0 ? fd(R.WD[j.s]) : '—') + '</td><td><b>' + esc(j.l.a) + '</b><br><span class="mut">' + esc(j.l.v) + ' · ' + j.ug + '</span></td><td><span class="tg ' + t[0] + '">' + t[1] + '</span></td><td>' + esc(j.team || '—') + '</td><td>' + fd(j.vtsDes) + '</td><td>' + fd(j.lim) + '</td><td>' + tags(j) + '</td></tr>'; }).join('') + '</table></div>';
}
function absEditor(R) {
  var A = (CFG().abs || []);
  return '<h2 style="margin-top:14px">🏖️ Absences / congés des équipes</h2><div class="sub" style="margin:0 0 6px">Les jours d\'absence sont bloqués : le moteur replace les logements ailleurs.</div>' +
    (A.length ? A.map(function (a, i) { return '<div class="tools" style="margin:0 0 4px"><span><b>' + esc(a[0]) + '</b> du ' + fd(a[1]) + ' au ' + fd(a[2]) + (a[3] ? ' · ' + esc(a[3]) : '') + '</span><button class="btn s" data-absdel="' + i + '">✕</button></div>'; }).join('') : '<div class="mut" style="font-size:12px;margin-bottom:6px">Aucune absence saisie.</div>') +
    '<div class="tools"><select id="p2at">' + R.T.concat(R.M).map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('') + '</select><input type="date" id="p2a1" value="' + TODAY() + '"><input type="date" id="p2a2" value="' + TODAY() + '"><input id="p2am" placeholder="motif" style="width:110px"><button class="btn s p" id="p2aadd">＋ Ajouter</button></div>';
}
function vSim(R) {
  var C = R.C, base = moteur(null), sl = function (k, lab, min, max, st) { return '<div class="sl"><label>' + lab + ' : <b id="p2v_' + k + '">' + C[k] + '</b></label><span></span><input type="range" min="' + min + '" max="' + max + '" step="' + (st || 1) + '" value="' + C[k] + '" data-sim="' + k + '" style="grid-column:1/3"></div>'; };
  var html = '<div class="g2"><div class="card"><h2>🧪 Et si… ?</h2><div class="sub" style="margin:0 0 6px">Bougez les curseurs : tout le planning se recalcule en direct. Rien n\'est enregistré tant que vous n\'appliquez pas.</div>' +
    sl('tce', '👷 Équipes BBNE travaux', 1, 6) + sl('men', '🚪 Équipes menuiserie BBNE', 0, 4) + sl('diagSem', '☢️ Diags conformes reçus / semaine', 1, 25) + sl('vteSem', '📋 VTE faites / semaine', 0, 20) + sl('vmcCap', '🌀 VMC GDS / jour', 1, 6) + sl('soufCap', '🧶 Soufflages ISOWECK / jour', 1, 6) + sl('mextCap', '🪟 MEXT GROSFILEX / jour', 1, 5) +
    absEditor(R) + '<div class="tools" style="margin-top:10px">' + (okFin() ? '<button class="btn p" id="p2apply">💾 Appliquer ces moyens au planning</button>' : '') + '<button class="btn" id="p2reset">↺ Revenir au réglage enregistré</button></div></div>';
  var dj = Math.round((D(base.fin) - D(R.fin)) / 864e5);
  html += '<div class="card"><h2>📊 Résultat</h2><div class="vs"><div class="k o"><b>' + fd(R.fin) + '</b><span>fin projetée' + (SIM ? ' (réglage enregistré : ' + fd(base.fin) + ')' : '') + '</span></div>' +
    '<div class="k ' + (dj > 0 ? 'g' : dj < 0 ? 'r' : '') + '"><b>' + (dj > 0 ? '−' + dj : dj < 0 ? '+' + (-dj) : '0') + ' j</b><span>vs réglage enregistré</span></div><div class="k r"><b>' + R.retardReel.length + '</b><span>logements réels hors délai (' + base.retardReel.length + ' aujourd\'hui)</span></div>' +
    '<div class="k"><b>' + fd(R.WD[R.finTce]) + '</b><span>fin des équipes BBNE</span></div><div class="k a"><b>' + (R.M.length ? fd(R.WD[R.finMen]) : '—') + '</b><span>fin de la menuiserie</span></div><div class="k"><b>' + Math.max.apply(null, R.fileMen.map(function (x) { return x.n; })) + '</b><span>file d\'attente menuiserie max</span></div></div>' +
    '<div class="sub" style="margin:10px 0 0">' + (R.goulot === 'men' ? '🔴 Goulot : <b>menuiserie</b>' : R.goulot === 'tce' ? '🔴 Goulot : <b>équipes BBNE</b>' : '🟢 Équipes BBNE et menuiserie équilibrées') + '</div></div></div>';
  return html;
}
function vRegles(R) {
  return '<div class="card"><h2>❓ Comment le planning décide</h2><ol class="why" style="font-size:13.5px">' +
    '<li><b>Il part de votre planning Excel</b> (synchronisé) : statut de chaque logement, prestations restantes (« non »), RDV déjà posés dans l\'onglet Planning, téléphones des locataires.</li>' +
    '<li><b>Ce qui est déjà posé ne bouge pas</b> : les RDV de l\'Excel (📅) et les RDV confirmés dans l\'appli (✅) sont figés. Le moteur place le reste autour.</li>' +
    '<li><b>Ordre de passage</b> : d\'abord la date limite de VTS la plus proche (calculée par l\'appli : scénario + amiante), puis les logements d\'une même rue à la suite pour limiter les trajets.</li>' +
    '<li><b>Enchaînement d\'un logement</b> : J0 BBNE démarre (trappes, rampants, dégagement, GC…) → VMC GDS pendant l\'intervention BBNE → soufflage ISOWECK à J+2 (ou dès que possible après) → menuiseries dans la foulée (PE / portes BBNE et MEXT GROSFILEX le même jour), si les menuiseries sont livrées (VTE + ' + R.C.apMen + ' j).</li>' +
    '<li><b>Durées</b> : onglet « Cadence » (ex. trappe BP 1/8 j, rampant 3/4 j, PE 1 j, porte BS 1/2 j), arrondies au jour.</li>' +
    '<li><b>Capacités</b> : ' + R.T.length + ' équipe(s) BBNE, ' + R.M.length + ' équipe(s) menuiserie, GDS ' + R.C.vmcCap + ' VMC/jour, ISOWECK ' + R.C.soufCap + ' soufflages/jour, GROSFILEX ' + R.C.mextCap + ' poses/jour. Jours fériés et fermetures exclus.</li>' +
    '<li><b>Ce qui n\'est pas encore possible est projeté</b> : logements en attente de diag (au rythme de ' + R.C.diagSem + ' diags reçus / semaine) et logements sans VTE (' + R.C.vteSem + ' VTE / semaine). Ils apparaissent en « projeté ».</li>' +
    '<li><b>Chaque logement explique sa place</b> : touchez-le, la rubrique « Pourquoi ici ? » donne toutes les raisons.</li>' +
    '<li><b>Vous gardez la main</b> : déplacer, fixer, confirmer un RDV avec le locataire ; tout se recalcule.</li></ol>' +
    '<div class="mut" style="font-size:12px">Planification Command Center : <a href="#/cmdcenter">ouvrir</a> · Moteur Évolud — conçu et développé par Saïd OUFQIR.</div></div>';
}
function modal(R, ug) {
  var j = R.J.filter(function (x) { return x.ug === ug; })[0]; if (!j) return;
  var chain = j.steps.map(function (s) { return '<div class="st" style="border-top-color:' + FAMC[s.f] + '"><b>' + FAMN[s.f] + '</b><small>' + fdl(R.WD[s.s]) + (s.e > s.s ? ' → ' + fdl(R.WD[s.e]) : '') + (s.t ? ' · ' + esc(s.t) : '') + (s.fx ? ' · 📅 Excel' : '') + '</small>' + (s.prest && s.prest.length ? '<small style="display:block">' + esc(s.prest.join(', ')) + '</small>' : '') + '</div>'; }).join('');
  var tel = j.l.tel, opts = R.T.map(function (t) { return '<option' + (t === j.team ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('');
  var m = document.createElement('div'); m.className = 'mod'; m.innerHTML = '<div class="mb"><div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start"><div><h2 style="margin:0">' + esc(j.l.a) + '</h2><div class="mut">' + esc(j.l.v) + ' · UG ' + j.ug + ' · ' + esc(j.l.st || '') + (j.l.vte ? ' · VTE ' + fd(j.l.vte) : '') + '</div><div style="margin-top:4px">' + tags(j) + '</div></div><button class="btn s" data-x="1">✕</button></div>' +
    '<div class="chain">' + (chain || '<span class="mut">Rien à planifier.</span>') + '</div>' +
    (dispoLoc(j.ug) ? '<div style="margin:4px 0;color:#86efac">🕑 Dispo locataire (VTE) : ' + esc(dispoLoc(j.ug)) + '</div>' : '') + '<h2 style="margin-top:6px">🤔 Pourquoi ici ?</h2><ul class="why">' + j.why.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>' +
    (j.l.todo.length ? '<div class="mut" style="font-size:12px;margin-top:6px">Prestations restantes (Excel) : ' + esc(j.l.todo.join(', ')) + (j.l.dp.length ? ' · en attente diag : ' + esc(j.l.dp.join(', ')) : '') + '</div>' : '') +
    '<h2 style="margin-top:12px">✋ Je change</h2><div class="tools"><input type="date" id="p2md" value="' + (j.s >= 0 ? R.WD[j.s] : TODAY()) + '"><select id="p2mt">' + opts + '</select><button class="btn p" data-pin="' + j.ug + '">📌 Fixer le démarrage</button>' + (j.pin ? '<button class="btn" data-unpin="' + j.ug + '">↺ Laisser le moteur choisir</button>' : '') + '</div>' +
    '<div class="tools">' + (tel ? '<a class="btn" href="tel:' + esc(tel) + '">📞 ' + esc(j.l.nom || 'Locataire') + '</a><a class="btn" href="sms:' + esc(tel) + '?&body=' + encodeURIComponent(smsTxt(j, R)) + '">💬 SMS de proposition</a>' : '<span class="mut">Pas de téléphone dans l\'Excel (onglet coordonnées locataire).</span>') + '<select data-cr="' + j.ug + '" style="min-height:36px"><option value="M">🌅 Matin</option><option value="A">🌇 Après-midi</option><option value="J">☀️ Journée</option></select><button class="btn v" data-ok="' + j.ug + '">✅ RDV confirmé à la date proposée</button><a class="btn" href="#/logement/' + j.ug + '">🏠 Fiche logement</a></div></div>';
  var root = document.getElementById('p2'); root.appendChild(m);
  m.onclick = function (e) { if (e.target === m || e.target.getAttribute('data-x')) m.remove(); };
}
function rendre() {
  var root = document.getElementById('p2'); if (!root) return;
  var R = plan(), f = { mission: vMission, barres: vBarres, jour: vJour, mois: vMois, annee: vAnnee, appels: vAppels, liste: vListe, sim: vSim, regles: vRegles }[VUE] || vMission;
  root.querySelector('nav').innerHTML = VUES.map(function (v) { return '<button data-v="' + v[0] + '" class="' + (VUE === v[0] ? 'on' : '') + '">' + v[1] + (v[0] === 'appels' ? ' <span class="tg tr" style="font-size:10px">' + appels(R).length + '</span>' : '') + '</button>'; }).join('');
  var y = window.scrollY; root.querySelector('main').innerHTML = (SIM ? '<div class="card" style="border-color:#C9A227;background:#3b2f0b;color:#fcd34d;padding:8px 12px">🧪 Simulation en cours (non enregistrée) — <button class="btn s" id="p2reset2">Revenir au réel</button></div>' : '') + f(R);
  if (Math.abs(window.scrollY - y) > 5) window.scrollTo(0, y);
}
function confirmer(ug, d, t, cr) { var R = plan(), j = R.J.filter(function (x) { return x.ug === ug; })[0]; var pins = Object.assign({}, PINS()); pins[ug] = { d: d || (j && j.s >= 0 ? R.WD[j.s] : TODAY()), t: t || (j && j.team) || '', c: 1, cr: cr || 'M', le: Date.now(), par: (window.ME && ME.nom) || '' };
  var calls = Object.assign({}, CALLS()); calls[ug] = (calls[ug] || []).concat([[Date.now(), 'ok']]); sauver({ pins: pins, calls: calls }, '✅ RDV confirmé : ' + fd(pins[ug].d) + ' · planning recalculé'); }
function brancher(root) {
  root.onclick = function (e) {
    if (Date.now() - SANSCLIC < 400) return;
    var b = e.target.closest('#p2aadd,[data-absdel],[data-v],[data-ug],[data-gz],[data-g],[data-j],[data-m],[data-k],[data-ok],[data-nr],[data-pin],[data-unpin],[data-mo],#p2apply,#p2reset,#p2reset2,#p2pr'); if (!b || !root.contains(b)) return;
    var a = function (n) { return b.getAttribute(n); };
    if (b.id === 'p2pr') { window.print(); return; }
    if (b.id === 'p2aadd') { var t1 = root.querySelector('#p2at').value, d1 = root.querySelector('#p2a1').value, d2 = root.querySelector('#p2a2').value, mo = root.querySelector('#p2am').value; if (!d1 || !d2 || d2 < d1) { toastP('Dates invalides'); return; }
      var c0 = Object.assign({}, P().cfg || {}); c0.abs = (c0.abs || []).concat([[t1, d1, d2, mo]]); sauver({ cfg: c0 }, '🏖️ Absence ajoutée · planning recalculé'); rendre(); return; }
    if (a('data-absdel') != null) { var c1 = Object.assign({}, P().cfg || {}); c1.abs = (c1.abs || []).slice(); c1.abs.splice(+a('data-absdel'), 1); sauver({ cfg: c1 }, 'Absence retirée'); rendre(); return; }
    if (b.id === 'p2apply') { var c = Object.assign({}, P().cfg || {}, SIM || {}); SIM = null; sauver({ cfg: c }, '💾 Moyens enregistrés'); rendre(); return; }
    if (b.id === 'p2reset' || b.id === 'p2reset2') { SIM = null; CACHE = null; rendre(); return; }
    if (a('data-v') === 'classique') { go('#/cmdcenter'); return; }
    if (a('data-gz')) { GZ = +a('data-gz'); rendre(); return; }
    if (a('data-g')) { var gv = +a('data-g'); GOFF = gv ? Math.max(0, GOFF + gv * Math.max(5, Math.round(GZ / 2))) : 0; rendre(); return; }
    if (a('data-v')) { VUE = a('data-v'); rendre(); window.scrollTo(0, 0); return; }
    if (a('data-j')) { var v = a('data-j'), R = plan(); JOUR = v === '0' ? 0 : v === 'd' ? 1 : Math.max(0, (JOUR || 0) + (+v)); rendre(); return; }
    if (a('data-m')) { var mv = +a('data-m'), cur = MOIS || TODAY().slice(0, 7); if (!mv) MOIS = null; else { var dd = D(cur + '-15'); dd.setMonth(dd.getMonth() + mv); MOIS = iso(dd).slice(0, 7); } rendre(); return; }
    if (a('data-k')) { JOUR = +a('data-k'); VUE = 'jour'; rendre(); window.scrollTo(0, 0); return; }
    if (a('data-mo')) { MOIS = a('data-mo'); VUE = 'mois'; rendre(); window.scrollTo(0, 0); return; }
    if (a('data-ok')) { var crs = root.querySelector('[data-cr="' + a('data-ok') + '"]'); confirmer(a('data-ok'), null, null, crs ? crs.value : 'M'); var md = root.querySelector('.mod'); if (md) md.remove(); rendre(); return; }
    if (a('data-nr')) { var calls = Object.assign({}, CALLS()), u = a('data-nr'); calls[u] = (calls[u] || []).concat([[Date.now(), 'nr']]); sauver({ calls: calls }, '📵 Noté — relance dans 2 jours'); rendre(); return; }
    if (a('data-pin')) { var u2 = a('data-pin'), d2 = (root.querySelector('#p2md') || {}).value, t2 = (root.querySelector('#p2mt') || {}).value; var pins = Object.assign({}, PINS()); pins[u2] = { d: d2, t: t2, c: 0, le: Date.now(), par: (window.ME && ME.nom) || '' }; sauver({ pins: pins }, '📌 Démarrage fixé au ' + fd(d2)); var m2 = root.querySelector('.mod'); if (m2) m2.remove(); rendre(); return; }
    if (a('data-unpin')) { var p3 = Object.assign({}, PINS()); delete p3[a('data-unpin')]; sauver({ pins: p3 }, '↺ Le moteur reprend la main'); var m3 = root.querySelector('.mod'); if (m3) m3.remove(); rendre(); return; }
    if (a('data-ug')) { modal(plan(), a('data-ug')); return; }
  };
  root.oninput = function (e) { var t = e.target;
    if (t.getAttribute('data-sim')) { var k = t.getAttribute('data-sim'); SIM = Object.assign({}, SIM || {}); SIM[k] = +t.value; var l = document.getElementById('p2v_' + k); if (l) l.textContent = t.value; clearTimeout(brancher.t); brancher.t = setTimeout(function () { CACHE = null; rendre(); }, 250); }
    if (t.id === 'p2f') { FILTRE = t.value; clearTimeout(brancher.f); brancher.f = setTimeout(function () { rendre(); var i = document.getElementById('p2f'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 300); } };
  root.onchange = function (e) { if (e.target.id === 'p2d') { var R = plan(), k = R.idx(e.target.value); JOUR = k; rendre(); } };
}
/* v6.57 : glisser-déposer une barre BBNE sur un autre jour / une autre équipe (souris : glisser ; doigt : appui long) */
var DRAG = null, SANSCLIC = 0;
function glisser(root) {
  var fin = function (ev) { if (!DRAG) return; var d = DRAG; DRAG = null; clearTimeout(d.lp); if (d.gh) d.gh.remove(); [].forEach.call(root.querySelectorAll('.gz.drop'), function (z) { z.classList.remove('drop'); });
    if (!d.on) return; SANSCLIC = Date.now(); var el = document.elementFromPoint(ev.clientX, ev.clientY), gz = el && el.closest && el.closest('.gz[data-lane]'); if (!gz) { toastP('Déposez sur une ligne d\'équipe BBNE'); return; }
    var R = plan(), lane = gz.getAttribute('data-lane'); if (R.T.indexOf(lane) < 0) { toastP('Les travaux BBNE vont sur une équipe BBNE'); return; }
    var rc = gz.getBoundingClientRect(), k = +gz.getAttribute('data-off') + Math.floor((ev.clientX - rc.left) / +gz.getAttribute('data-w')); k = Math.max(0, Math.min(R.H - 1, k));
    var pins = Object.assign({}, PINS()); pins[d.ug] = { d: R.WD[k], t: lane, c: 0, le: Date.now(), par: (window.ME && ME.nom) || '' }; sauver({ pins: pins }, '📌 Démarrage déplacé au ' + fdl(R.WD[k]) + ' · ' + lane + ' — planning recalculé'); rendre(); };
  root.addEventListener('pointerdown', function (e) { var b = e.target.closest && e.target.closest('.gb.dg'); if (!b) return;
    DRAG = { b: b, ug: b.getAttribute('data-ug'), x: e.clientX, y: e.clientY, on: false, touch: e.pointerType === 'touch' };
    var demarrer = function (ev) { if (!DRAG || DRAG.on) return; DRAG.on = true; var r = b.getBoundingClientRect(), g = b.cloneNode(true); g.classList.add('gghost'); g.style.width = r.width + 'px'; g.style.left = (ev.clientX - r.width / 2) + 'px'; g.style.top = (ev.clientY - 14) + 'px'; root.appendChild(g); DRAG.gh = g; try { b.setPointerCapture(e.pointerId); } catch (x) { } if (navigator.vibrate) try { navigator.vibrate(15); } catch (x) { } };
    if (DRAG.touch) DRAG.lp = setTimeout(function () { if (DRAG) demarrer({ clientX: DRAG.x, clientY: DRAG.y }); }, 380); DRAG.dem = demarrer; });
  root.addEventListener('pointermove', function (e) { if (!DRAG) return; var dx = e.clientX - DRAG.x, dy = e.clientY - DRAG.y;
    if (!DRAG.on) { if (DRAG.touch) { if (Math.abs(dx) + Math.abs(dy) > 10) { clearTimeout(DRAG.lp); DRAG = null; } return; } if (Math.abs(dx) + Math.abs(dy) > 6) DRAG.dem(e); else return; }
    e.preventDefault(); DRAG.gh.style.left = (e.clientX - DRAG.gh.offsetWidth / 2) + 'px'; DRAG.gh.style.top = (e.clientY - 14) + 'px';
    [].forEach.call(root.querySelectorAll('.gz.drop'), function (z) { z.classList.remove('drop'); }); var el = document.elementFromPoint(e.clientX, e.clientY), gz = el && el.closest && el.closest('.gz[data-lane]'); if (gz) gz.classList.add('drop'); }, { passive: false });
  root.addEventListener('pointerup', fin); root.addEventListener('pointercancel', function () { if (DRAG) { clearTimeout(DRAG.lp); if (DRAG.gh) DRAG.gh.remove(); DRAG = null; } });
  root.addEventListener('touchmove', function (e) { if (DRAG && DRAG.on) e.preventDefault(); }, { passive: false });
}
function page(a, q) {
  try { if (q && q.v && VUES.some(function (v) { return v[0] === q.v; })) VUE = q.v; } catch (e) { }
  try { if (!(typeof can === 'function' && can('conducteur', 'chef', 'direction'))) return go('#/home'); } catch (e) { }
  try { title('🗓️ Planification'); } catch (e) { }
  if (!document.getElementById('p2css')) { var st = document.createElement('style'); st.id = 'p2css'; st.textContent = CSS; document.head.appendChild(st); }
  var app = document.getElementById('app'); if (!app) return;
  app.innerHTML = '<div id="p2"><div class="hd"><div class="br"><div class="mk">É</div><div><b>ÉVOLUD</b><small>Planification · Mission Control</small></div><div class="live"><span class="dot"></span><span id="p2clk"></span></div></div><nav></nav></div><main><div class="mut" style="padding:20px">⏳ Calcul du planning…</div></main></div>';
  var root = document.getElementById('p2'); brancher(root); glisser(root);
  var clk = function () { var c = document.getElementById('p2clk'); if (!c) return; c.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); setTimeout(clk, 1000); }; clk();
  setTimeout(function () { try { rendre(); } catch (e) { root.querySelector('main').innerHTML = '<div class="card">Erreur de calcul : ' + esc(e.message) + '</div>'; console.warn(e); } }, 30);
}

/* ================= RDV pris pendant la VTE (v6.57) =================
 * Saïd (05/12) : « via la VTE que je remplis, en fonction du scénario, tu me donnes la date de démarrage possible ; sauf avec des MEXT
 * (on l'apprendra plus tard) ; sans MEXT je dois pouvoir prendre RDV le jour de la VTE ».
 * La carte lit les prestations cochées dans le formulaire EN DIRECT : durée BBNE (cadences), VMC, soufflage, portes ;
 * diag : prestation en « DP » ou zone non sondée → pas de RDV avant le diag ; amiante présent → appro 35 j au lieu de 14 ;
 * MEXT → RDV après commande (réservation BBNE possible quand même) ; propose les 4 premiers créneaux libres (équipe + VMC + soufflage J+2),
 * ou vérifie la date souhaitée par le locataire ; « ✅ Le locataire est d'accord » = RDV confirmé (créneau matin / après-midi / journée). */
var VTEK = '';
function selVTE() { var out = { all: [], dp: [] }; [].forEach.call(document.querySelectorAll('.seg[data-n]'), function (sg) { var n = sg.getAttribute('data-n'); if (sg.querySelector('button.on[data-v="a_faire"]')) out.all.push(n); else if (sg.querySelector('button.on[data-v="dp"]')) { out.all.push(n); out.dp.push(n); } }); return out; }
function creneauxVTE(ug, P, R, apJ, depuis) {
  var C = R.C, dB = 0, vmc = false, souf = false, dM = 0;
  P.forEach(function (p) { var f = fam(p); if (f === 'bbne') dB += cad(p); else if (f === 'vmc') vmc = true; else if (f === 'souf') souf = true; else if (f === 'men') dM += cad(p); });
  dB = dB ? Math.max(1, Math.ceil(dB - .01)) : 0;
  /* les logements seulement « projetés » (diag attendu, VTE pas faite) ne bloquent pas un vrai RDV pris aujourd'hui : ils seront décalés */
  var PJ = {}; R.J.forEach(function (j) { if (j.projete) PJ[j.ug] = 1; });
  var cR = { vmc: new Uint8Array(R.H), souf: new Uint8Array(R.H) }; R.J.forEach(function (j) { if (j.projete || j.ug === ug) return; j.steps.forEach(function (st) { if (cR[st.f]) for (var x = st.s; x <= st.e && x < R.H; x++) cR[st.f][x]++; }); });
  R = Object.assign({}, R, { cnt: cR });
  var libre = function (t, k, n) { for (var x = k; x < k + n; x++) { if (x >= R.H) return false; var b = R.busy[t][x]; if (b && b !== ug && !PJ[b]) return false; } return true; };
  var start = R.idx(addD(depuis || TODAY(), apJ)), out = [];
  for (var k = start; k < R.H && out.length < 4; k++) {
    if (dB) { var t = R.T.filter(function (t0) { return libre(t0, k, dB); })[0]; if (!t) continue; if (vmc && R.cnt.vmc[k] >= C.vmcCap) continue;
      var so = -1; if (souf) { so = Math.max(k + 2, k + dB); while (so < R.H && R.cnt.souf[so] >= C.soufCap) so++; }
      out.push({ k: k, t: t, d: R.WD[k], fin: R.WD[k + dB - 1], vmc: vmc ? R.WD[k] : '', souf: so >= 0 ? R.WD[so] : '', dB: dB, dM: dM }); k += 0; }
    else if (souf || vmc) { if (vmc && R.cnt.vmc[k] >= C.vmcCap) continue; var so2 = souf ? k + (vmc ? 1 : 0) : -1; if (souf) while (so2 < R.H && R.cnt.souf[so2] >= C.soufCap) so2++; out.push({ k: k, t: '', d: R.WD[k], vmc: vmc ? R.WD[k] : '', souf: so2 >= 0 ? R.WD[so2] : '', dB: 0, dM: dM }); }
    else if (dM) { var tm = R.M.filter(function (t1) { return libre(t1, k, Math.ceil(dM)); })[0]; if (!tm) continue; out.push({ k: k, t: tm, d: R.WD[k], dB: 0, dM: dM, men: 1 }); }
    else break;
  }
  return out;
}
function carteVTE(force) {
  var m = /^#\/vte\/(\d{5,7})/.exec(location.hash); if (!m) return; var ug = m[1], app = document.getElementById('app'); if (!app) return;
  var S = selVTE(), pin = PINS()[ug], key = ug + '|' + S.all.join(',') + '|' + S.dp.join(',') + '|' + JSON.stringify(pin || {}) + '|' + (window.__p2vd || '');
  var old = document.getElementById('p2vte'); if (old && key === VTEK && !force) return; VTEK = key;
  var R; try { R = plan(); } catch (e) { return; }
  var h = '<h3>📅 RDV travaux à prendre pendant la VTE</h3>';
  var mext = S.all.some(function (p) { return fam(p) === 'mext'; }), velux = S.all.some(function (p) { return fam(p) === 'velux'; });
  var non = [], am = false, manque = false; S.all.forEach(function (p) { try { var v = window.EvoludVivant && EvoludVivant.verdict(ug, p); if (v && v.manque) manque = true; else if (v && v.st === 'NON') non.push(p); if (v && v.st === 'AM') am = true; } catch (e) { } });
  var dl = function (s) { return fdl(s) + ' ' + D(s).getFullYear(); };
  if (pin && pin.c) {
    h += '<div style="font-size:15px">✅ RDV confirmé : <b>' + fdl(pin.d) + '</b> ' + (CRN[pin.cr] || CRN.M)[0] + (pin.t ? ' · ' + esc(pin.t) : '') + '</div><div class="small mut">Il sera écrit dans l\'onglet Planning de l\'Excel à la prochaine 🔄 synchro.</div><div class="row" style="margin-top:6px"><button class="btn sm sec" id="p2vx">↺ Annuler ce RDV</button><a class="btn sm sec" href="#/planification">🗓️ Planning</a></div>';
  } else if (!S.all.length) {
    h += '<div class="small mut">Coche les prestations « À faire » : la date de démarrage possible s\'affiche ici, en direct.</div>';
  } else if (S.dp.length || non.length) {
    h += '<div style="color:#C00000;font-weight:700">☢️ Pas de RDV aujourd\'hui : diag amiante complémentaire nécessaire avant de démarrer</div><div class="small">' + esc((S.dp.length ? 'En double plafond (DP) : ' + S.dp.join(', ') + '. ' : '') + (non.length ? 'Zone non sondée : ' + non.join(', ') + '.' : '')) + '</div><div class="small mut">Le logement apparaîtra dans « 📞 À appeler » dès réception du diag.</div>';
  } else {
    var ap = am ? 35 : R.C.apTce, depuis = window.__p2vd || '';
    var Cx = creneauxVTE(ug, S.all.filter(function (p) { return fam(p) !== 'mext' && fam(p) !== 'velux'; }), R, depuis ? 0 : ap, depuis || '');
    if (depuis && Cx.length && Cx[0].d !== depuis) h += '<div class="small" style="color:#a34a00">⚠️ Le ' + fdl(depuis) + ' n\'est pas libre : voici les dates possibles les plus proches.</div>';
    if (mext) h += '<div style="padding:6px 8px;border-radius:8px;background:#fff3c4;color:#7a5b00;font-size:12.5px;margin-bottom:6px">🪟 Scénario avec <b>MEXT</b> : la pose des fenêtres (GROSFILEX) se cale après la commande et le délai fournisseur. Tu peux quand même réserver ci-dessous les travaux BBNE / VMC / soufflage.</div>';
    if (manque) h += '<div style="padding:6px 8px;border-radius:8px;background:#fbe0e0;color:#C00000;font-size:12.5px;margin-bottom:6px">⚠️ Aucun diag amiante importé dans l\'appli pour ce logement : vérifie le diag avant de confirmer la date au locataire.</div>';
    if (am) h += '<div class="small" style="color:#8e2a2a">☣️ Amiante repérée : approvisionnement / mode opératoire SS4, démarrage à J+35 au plus tôt.</div>';
    if (!Cx.length) h += '<div class="small mut">Aucun créneau libre trouvé dans l\'horizon du planning.</div>';
    else {
      var c0 = Cx[0];
      h += '<div class="small mut">Au plus tôt le ' + fdl(addD(TODAY(), depuis ? 0 : ap)) + ' (' + (depuis ? 'date souhaitée' : 'appro ' + ap + ' j') + ') · ' + (c0.dB ? c0.dB + ' j BBNE' : '') + (c0.vmc ? ' · VMC' : '') + (c0.souf ? ' · soufflage' : '') + (c0.dM ? ' · portes ' + c0.dM + ' j' : '') + '</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0">' + Cx.map(function (c, i) { return '<label style="flex:1 1 150px;border:2px solid ' + (i ? '#d9e1ee' : '#2F5597') + ';border-radius:10px;padding:7px 9px;cursor:pointer;background:' + (i ? '#fff' : '#eef3fa') + '"><input type="radio" name="p2vc" value="' + i + '"' + (i ? '' : ' checked') + ' style="margin-right:5px"><b>' + dl(c.d) + '</b><div class="small mut">' + (c.t ? esc(c.t) : 'co-traitants') + (c.vmc ? ' · VMC le même jour' : '') + (c.souf ? ' · soufflage ' + fdl(c.souf) : '') + '</div></label>'; }).join('') + '</div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center"><span class="small">Le locataire préfère une autre date :</span><input type="date" id="p2vd" value="' + esc(depuis) + '" style="max-width:160px"><button class="btn sm sec" id="p2vdv">Vérifier</button></div>' +
        '<div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap"><select id="p2vcr" style="max-width:150px"><option value="M">🌅 Matin (8h)</option><option value="A">🌇 Après-midi (13h30)</option><option value="J">☀️ Journée</option></select><button class="btn" id="p2vok" style="background:#2e7d32;color:#fff">✅ Le locataire est d\'accord</button></div>';
      window.__p2vC = Cx;
    }
  }
  var ad = adresse(ug), vois = R.L.filter(function (l) { return l.cat === 'sansvte' && l.rue && l.rue === ad.rue && l.ug !== ug; }).slice(0, 6);
  if (vois.length) h += '<div class="small" style="margin-top:8px">👥 Voisins de la même rue sans VTE : ' + vois.map(function (l) { return '<b>' + esc(l.a) + '</b>' + (l.tel ? ' <a href="tel:' + esc(l.tel) + '">📞</a>' : ''); }).join(' · ') + ' — propose-leur la VTE pendant que tu es sur place.</div>';
  var box = old; if (!box) { box = document.createElement('div'); box.className = 'card'; box.id = 'p2vte'; box.style.borderLeft = '5px solid #C9A227';
    var dict = document.getElementById('vvDict'), cards = [].slice.call(app.querySelectorAll('.card')), pc = cards.filter(function (k) { var hh = k.querySelector('h3'); return hh && /Prestations à réaliser/.test(hh.textContent); })[0];
    if (pc && pc.parentNode) pc.parentNode.insertBefore(box, pc.nextSibling); else app.insertBefore(box, app.firstChild); }
  box.innerHTML = h;
  var ok = document.getElementById('p2vok'); if (ok) ok.onclick = function () { var r = document.querySelector('input[name="p2vc"]:checked'), c = (window.__p2vC || [])[r ? +r.value : 0]; if (!c) return; var pins = Object.assign({}, PINS());
    pins[ug] = { d: c.d, t: c.t, c: 1, cr: (document.getElementById('p2vcr') || {}).value || 'M', vte: 1, le: Date.now(), par: (window.ME && ME.nom) || '' }; sauver({ pins: pins }, '✅ RDV travaux réservé le ' + fdl(c.d) + (c.t ? ' · ' + c.t : '')); window.__p2vd = ''; carteVTE(true); };
  var vv = document.getElementById('p2vdv'); if (vv) vv.onclick = function () { window.__p2vd = (document.getElementById('p2vd') || {}).value || ''; carteVTE(true); };
  var vx = document.getElementById('p2vx'); if (vx) vx.onclick = function () { var p3 = Object.assign({}, PINS()); delete p3[ug]; sauver({ pins: p3 }, 'RDV annulé'); carteVTE(true); };
}
(window.EVX_READY || Promise.resolve()).then(function () {
  (function reg() { if (typeof routes === 'undefined' || !routes.planification) return setTimeout(reg, 300);
    if (!routes.planifclassique) routes.planifclassique = routes.planification;
    routes.cmdcenter = routes.planifclassique;   /* lien sans « #/planif… » (outils.js planNet efface ces liens) */
    routes.planification = page; routes.monplanning = page;
    (function grp2() { var O = window.EvoludOptions; if (!O || !O.GROUPES) return setTimeout(grp2, 500); if (O.GROUPES.__p2c) return; O.GROUPES.__p2c = 1;   /* Saïd 04/12 : « le planning de tout à l'heure était bien, il faut l'ajouter » */
      var g = O.GROUPES.filter(function (x) { return /Planning/.test(x[0]); })[0] || O.GROUPES[0]; var i = g[1].findIndex(function (x) { return x[0] === '#/monplanning' || x[0] === '#/planification'; });
      g[1].splice(i + 1, 0, ['#/cmdcenter', '🎛️', 'Planification · Command Center', 'vue direction, planning équipes, simulateur']); })();
    if (/^#\/(planification|monplanning)/.test(location.hash) && typeof render === 'function') render(); })();
  window.addEventListener('hashchange', function () { window.__p2vd = ''; VTEK = ''; setTimeout(carteVTE, 250); }); setTimeout(carteVTE, 1500);
  setInterval(function () { if (/^#\/vte\/\d/.test(location.hash) && !document.hidden) carteVTE(); }, 800);
});
/* v6.57 · ménage (Saïd 05/12 : « il faut supprimer dans l'appli ce qui ne sert à rien en termes de planification ») :
 * les anciens écrans de planning remplacés par la Planification renvoient vers l'onglet équivalent et disparaissent des menus.
 * Les ouvriers gardent leurs écrans (ils n'ont pas accès à la Planification). */
var REMPL = { agenda: 'barres', planning: 'jour', prets: 'appels', rdvloc: 'appels', charge: 'mission', simu: 'sim', plangen: 'barres', planif: 'barres', finvts: 'liste' };
function menage() {
  var peut = function () { try { return can('conducteur', 'chef', 'direction'); } catch (e) { return false; } };
  Object.keys(REMPL).forEach(function (k) { var o = routes[k]; if (o && o.__p2r) return; var w = function (a, q) { if (peut()) return go('#/planification?v=' + REMPL[k]); return o ? o.apply(this, arguments) : go('#/home'); }; w.__p2r = 1; routes[k] = w; });
  var O = window.EvoludOptions; if (O && O.GROUPES && !O.GROUPES.__men) { O.GROUPES.__men = 1; O.GROUPES.forEach(function (g) { for (var i = g[1].length - 1; i >= 0; i--) { var h = g[1][i][0].replace(/^#\//, '').split('?')[0]; if (REMPL[h] || h === 'cmdcenter') g[1].splice(i, 1); } }); }
  if (/^#\/(plus|options|outils)(\?|$)/.test(location.hash)) [].forEach.call(document.querySelectorAll('#app a[href^="#/"]'), function (x) { var h = x.getAttribute('href').replace(/^#\//, '').split('?')[0]; if (REMPL[h] || h === 'cmdcenter') { var c = x.closest('.card'); if (c && c.querySelectorAll('a[href^="#/"]').length === 1 && !c.querySelector('h3')) c.remove(); else x.remove(); } });
}
(window.EVX_READY || Promise.resolve()).then(function () { var n = 0; (function t() { if (typeof routes === 'undefined' || !window.EvoludOptions) { if (n++ < 60) return setTimeout(t, 400); } try { menage(); } catch (e) { } })(); setTimeout(function () { try { menage(); } catch (e) { } }, 6000);
  window.addEventListener('hashchange', function () { setTimeout(function () { try { menage(); } catch (e) { } }, 350); }); });
window.EvoludPlan2 = { moteur: moteur, plan: function () { CACHE = null; return plan(); }, logements: logements, cad: cad, fam: fam, CFG: CFG, rdvExcel: function () { CACHE = null; return rdvExcel(); } };
})();

/* Évolud – v6.57 · 🧾 QR travaux VIVANT + 📍 VTE : « où ? » dit à la voix, diag complémentaire détecté tout de suite · fait par Saïd OUFQIR
 * Saïd (04/12) : « dans les QR codes des logements je veux tous les travaux et qu'il se mette à jour dès que les tâches sont faites ; il doit être
 * vivant : il te dit reste telles tâches. Pour les VTE : quand je mets une tâche, il me demande à quel endroit, pour savoir si besoin d'un diag
 * complémentaire ; tu dois détecter instantanément si cet endroit a été sondé. Si je dis en vocal « trappe BP dgt étage », il met dans le
 * formulaire trappe BP, dégagement, étage ».
 * 1. #/qrvivant/<UG> : état en direct (synchro à l'ouverture puis chaque minute) : avancement, RESTE À FAIRE par entreprise avec l'endroit,
 *    fait, bloqué, prochaines interventions (planification), alertes amiante. Le QR imprimé (t.html) ouvre cet écran si l'appli est
 *    connectée sur le téléphone ; sinon il montre la fiche imprimée (inchangée). Pas besoin de réimprimer : l'adresse du QR ne change pas.
 * 2. VTE : sous chaque prestation cochée, en plus du « 📍 Où ? » (v6.45) : niveau RDC / Étage, verdict amiante IMMÉDIAT
 *    (✅ sondé · 🔴 non sondé → diag complémentaire · ☣️ amiante · 🟠 à vérifier) et 🎙️ pour dire l'endroit.
 *    En haut des prestations : « 🎙️ Dicter une tâche » (« trappe BP dégagement étage », « soufflage BS », « tête thermo chambre 2 radiateur ») :
 *    coche la prestation, remplit l'endroit, affiche le verdict. Champ texte en secours (et dictée du clavier du téléphone).
 * 3. L'endroit est recopié dans la précision de la tâche créée à la validation de la VTE (visible sur la tâche, le QR, la planification).
 */
(function () {
'use strict';
if (window.__evVivant) return; window.__evVivant = 1;
var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var nz = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ''); };
var nt = function (s) { return ' ' + String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'\-+]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' '; };
var lg = function (ug) { try { return log(ug) || {}; } catch (e) { return {}; } };
var NIV = [['RDC', 'RDC'], ['ETG', 'Étage']];
function niveaux(ug) { var o = lg(ug).ouN; return o && typeof o === 'object' ? o : {}; }
function setNiv(ug, prest, v) { var o = Object.assign({}, niveaux(ug)); if (v && v.length) o[nz(prest)] = v; else delete o[nz(prest)]; try { setLog(ug, { ouN: o }); } catch (e) { } }
function lib(code, liste) { return ((liste || []).filter(function (x) { return x[0] === code; })[0] || [0, code])[1]; }
function endroit(ug, prest) {   // « Dégagement · Étage · Plafond »
  var O = window.EvoludOu; if (!O) return ''; var L = O.get(ug, prest), n = niveaux(ug)[nz(prest)] || [];
  if (!L && !n.length) return '';
  var p = ((L && L.p) || []).map(function (k) { return lib(k, O.PCS); }), s = ((L && L.s) || []).map(function (k) { return lib(k, O.SUP); }), nv = n.map(function (k) { return lib(k, NIV); });
  return p.concat(nv).concat(s).join(' · ');
}
window.EvoludEndroit = endroit;

/* ---------- verdict amiante instantané ---------- */
var VERD = { OK: ['✅', 'Zone sondée par le diag : pas de complément', '#1b5e20', '#dff3e0'], NON: ['🔴', 'Zone NON sondée → diag complémentaire à demander', '#C00000', '#fbe0e0'],
  AM: ['☣️', 'Amiante repérée à cet endroit : mode opératoire SS4', '#8e2a2a', '#f8d7d7'], VERIF: ['🟠', 'À vérifier', '#7a5b00', '#fff3c4'], PREC: ['📍', 'Indique l\'endroit pour l\'analyse', '#1F3864', '#eef3fa'], REGLE: ['⚪', 'Pas de risque amiante connu pour cette tâche', '#475569', '#f1f5f9'] };
function verdict(ug, prest) {
  var D = window.EvoludDiagTaches, O = window.EvoludOu; if (!D || !D.analyserTaches || !D.resOf) return null;
  var r = null; try { r = D.resOf(ug); } catch (e) { }
  if (!r) return { st: 'NON', manque: 1, txt: 'Aucun diag amiante dans l\'appli pour ce logement : à demander (ou importer le PDF) avant travaux', pts: [] };
  var L = O ? O.get(ug, prest) : null;
  try { var a = D.analyserTaches([{ nom: prest, n: 1, loc: L || undefined, ou: L ? L.p || [] : undefined }], r), t = a.taches[0]; if (!t) return null;
    return { st: t.st, pts: t.pts || [], diag: r.date || '' }; } catch (e) { return null; }
}
function verdictHtml(v) {
  if (!v) return ''; var c = VERD[v.st] || VERD.REGLE;
  var det = (v.pts || []).filter(function (p) { return p.st === v.st || v.st === 'OK'; }).slice(0, 3).map(function (p) { return E(p.lib) + (p.txt && v.st !== 'OK' ? ' : ' + E(String(p.txt).slice(0, 90)) : ''); }).join(' · ');
  return '<div class="vvV" style="margin-top:4px;padding:5px 8px;border-radius:8px;background:' + c[3] + ';color:' + c[2] + ';font-weight:700;font-size:12px">' + c[0] + ' ' + (v.txt ? E(v.txt) : c[1]) + (v.diag && v.st === 'OK' ? ' (diag du ' + E(String(v.diag).split('-').reverse().join('/')) + ')' : '') + (det ? '<div style="font-weight:500;margin-top:2px">' + det + '</div>' : '') + '</div>';
}

/* ---------- lecture d'une phrase dictée ---------- */
var PSYN = [
  [/ trappes? (?:de )?(?:visite )?(?:bp|b p|bas de pente|bpe) /, 'Création trappes BP'], [/ trappes? (?:de )?(?:visite )?(?:bs|b s|bas de soupente|soupente) /, 'Création trappes BS'],
  [/ trappes? (?:de )?(?:controle )?30 ?(?:x|par|sur)? ?30 /, '#30'], [/ soufflage (?:bp|b p|bas de pente) /, 'Soufflage BP'], [/ soufflage (?:bs|b s|soupente) /, 'Soufflage BS'],
  [/ rampants? (?:d )?escaliers? /, 'Rampant escalier'], [/ rampants? (?:de )?combles? /, 'Rampant comble'], [/ plafond (?:de la )?(?:sdb|salle de bains?) /, 'Plafond sdb'],
  [/ plafond droit /, 'Plafond droit BS'], [/ murs? froids? /, 'Murs froids'], [/ detalonnage /, 'Détalonnage'], [/ (?:remplacement|rempl) (?:de la )?vmc /, 'Rempl VMC'],
  [/ (?:instal\w* )?vmr /, 'Instal VMR'], [/ (?:instal\w* )?vmc /, 'Instal VMC'], [/ (?:pe|porte d entree|porte entree) /, 'PE'], [/ porte (?:bs|b s|de service|arriere|de derriere) /, 'PORTE BS'],
  [/ porte fenetre /, 'PORTE FENETRE'], [/ (?:mext|fenetres?|menuiseries? exterieures?) /, 'MEXT'], [/ velux /, 'VELUX'], [/ main courante /, 'Main courante escalier'], [/ garde corps /, 'Garde-corps intérieur'],
  [/ bouchement /, 'Bouchement maç. ventilation'], [/ plomberie /, 'Plomberie'], [/ debarras /, 'Débarras combles'], [/ (?:refection )?plancher /, 'Réfection plancher'],
  [/ tetes? (?:thermo\w*)|robinets? thermo\w*|te thermo\w* /, '#thermo'], [/ gc /, 'GC'], [/ degagement /, 'Dégagement']];
var PLIEU = [[/ (?:dgt|degagement|couloir) /, 'DGT'], [/ entree /, 'ENT'], [/ (?:sejour|salon|salle a manger) /, 'SEJ'], [/ cuisine /, 'CUI'], [/ chambre (?:1|un|une) /, 'CH1'], [/ chambre (?:2|deux) /, 'CH2'], [/ chambre (?:3|trois) /, 'CH3'],
  [/ (?:sdb|salle de bains?|salle d eau) /, 'SDB'], [/ (?:wc|toilettes?) /, 'WC'], [/ palier /, 'PAL'], [/ escaliers? /, 'ESC1'], [/ combles? /, 'COMB'], [/ (?:cave|sous sol) /, 'CAVE'], [/ (?:cellier|buanderie) /, 'CEL'], [/ garage /, 'GAR']];
var PSUP = [[/ murs? /, 'mur'], [/ plafonds? /, 'plafond'], [/ (?:sol|plancher) /, 'sol'], [/ (?:radiateurs?|tuyau\w*|canalisation\w*) /, 'radiateur'], [/ faience /, 'faience'], [/ plinthes? /, 'plinthe']];
var PNIV = [[/ (?:etage|r 1|1er|premier|en haut|haut) /, 'ETG'], [/ (?:rdc|rez de chaussee|rez|en bas) /, 'RDC']];
function prestsDuForm() { return [].slice.call(document.querySelectorAll('.seg[data-n]')).map(function (s) { return s.getAttribute('data-n'); }); }
function trouverPrest(code, noms) { if (code.charAt(0) !== '#') return noms.indexOf(code) >= 0 ? code : null; var k = code.slice(1); return noms.filter(function (n) { return nz(n).indexOf(k) >= 0; })[0] || null; }
function lirePhrase(txt) {
  var t = nt(txt), noms = prestsDuForm(), out = [];
  t.split(/ (?:et puis|puis|ensuite|aussi|et une?|et des|et) (?=(?:une? |des |la |le )?(?:trappe|soufflage|rampant|plafond|murs?|detalonnage|vmc|vmr|remplacement|pe |porte|mext|fenetre|velux|main|garde|bouchement|plomberie|debarras|tete|robinet|gc |degagement))| ?[.;,] ?/).forEach(function (c) {
    c = ' ' + c.trim() + ' '; if (c.trim().length < 2) return; var best = null;
    PSYN.forEach(function (x) { var m = x[0].exec(c); if (m && (!best || m.index < best.i || (m.index === best.i && m[0].length > best.len))) { var n = trouverPrest(x[1], noms); if (n) best = { n: n, i: m.index, len: m[0].length }; } });
    if (!best) noms.forEach(function (n) { var k = nt(n); var i = c.indexOf(k); if (i >= 0 && (!best || i < best.i)) best = { n: n, i: i, len: k.length }; });
    if (!best) return;
    var rest = ' ' + (c.slice(0, best.i) + ' ' + c.slice(best.i + best.len)).trim() + ' ', p = [], s = [], nv = [];
    PLIEU.forEach(function (x) { if (x[0].test(rest) && p.indexOf(x[1]) < 0) p.push(x[1]); }); PSUP.forEach(function (x) { if (x[0].test(rest) && s.indexOf(x[1]) < 0) s.push(x[1]); }); PNIV.forEach(function (x) { if (x[0].test(rest) && nv.indexOf(x[1]) < 0) nv.push(x[1]); });
    out.push({ n: best.n, st: / (?:double plafond|dp) /.test(c) ? 'dp' : / (?:deja fait|fait) /.test(c) ? 'fait' : 'a_faire', p: p, s: s, nv: nv, txt: c.trim() });
  });
  return out;
}
function appliquer(ug, items) {
  var O = window.EvoludOu, msgs = [];
  items.forEach(function (it) {
    var sg = [].slice.call(document.querySelectorAll('.seg[data-n]')).filter(function (s) { return s.getAttribute('data-n') === it.n; })[0];
    if (sg) { var b = sg.querySelector('button[data-v="' + it.st + '"]'); if (b && !b.classList.contains('on')) b.click(); }
    if (O && (it.p.length || it.s.length)) { var L = O.get(ug, it.n) || { p: [], s: [] }; O.set(ug, it.n, { p: L.p.concat(it.p.filter(function (x) { return L.p.indexOf(x) < 0; })), s: L.s.concat(it.s.filter(function (x) { return L.s.indexOf(x) < 0; })) }); }
    if (it.nv.length) setNiv(ug, it.n, it.nv);
    var v = verdict(ug, it.n); msgs.push('<div style="margin-top:6px"><b>' + E(window.prestLabel ? prestLabel(it.n) : it.n) + '</b>' + (endroit(ug, it.n) ? ' · 📍 ' + E(endroit(ug, it.n)) : ' · <span style="color:#a34a00">📍 endroit non compris</span>') + verdictHtml(v) + '</div>');
    if (sg) setTimeout(function () { try { sg.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { } }, 50);
  });
  return msgs.join('');
}

/* ---------- reconnaissance vocale (navigateur) ---------- */
var SRC = window.SpeechRecognition || window.webkitSpeechRecognition;
function ecouter(cb, btn) {
  if (!SRC) return false; var r = new SRC(); r.lang = 'fr-FR'; r.interimResults = false; r.maxAlternatives = 1; r.continuous = false;
  if (btn) { btn.dataset.t0 = btn.textContent; btn.textContent = '🔴 J\'écoute…'; }
  r.onresult = function (e) { var t = e.results[0][0].transcript; cb(t); };
  r.onend = function () { if (btn) btn.textContent = btn.dataset.t0 || '🎙️'; };
  r.onerror = function (e) { if (btn) btn.textContent = btn.dataset.t0 || '🎙️'; if (e.error === 'not-allowed') try { toast('Autorise le micro pour Évolud dans les réglages du téléphone'); } catch (x) { } };
  try { r.start(); } catch (e) { return false; } return true;
}

/* ---------- carte « Dicter une tâche » + lignes niveau / verdict ---------- */
function cssV() { if (document.getElementById('vvCss')) return; var s = document.createElement('style'); s.id = 'vvCss';
  s.textContent = '#vvDict{border-left:5px solid #2F5597}#vvDict .row{gap:6px;flex-wrap:nowrap}#vvDict input{flex:1}#vvRes{font-size:13px}.vvX{margin:-6px 0 10px;padding:4px 8px;font-size:12px}.vvX .ouCh{display:inline-block;margin:2px 3px 2px 0;padding:3px 9px;border-radius:14px;border:1px solid #c9d3e3;background:#fff;font-size:12px;cursor:pointer}.vvX .ouCh.on{background:#2F5597;color:#fff;border-color:#2F5597}.vvX .mic{border:0;background:#eef3fa;border-radius:14px;padding:3px 9px;font-size:12px;cursor:pointer;margin-left:4px}';
  document.head.appendChild(s); }
function lignes(ug) {
  [].slice.call(document.querySelectorAll('.seg[data-n]')).forEach(function (sg) {
    var n = sg.getAttribute('data-n'), on = !!sg.querySelector('button.on[data-v="a_faire"],button.on[data-v="dp"]');
    var ou = sg.nextElementSibling && sg.nextElementSibling.classList && sg.nextElementSibling.classList.contains('ouRow') ? sg.nextElementSibling : null;
    var anc = ou || sg, x = anc.nextElementSibling && anc.nextElementSibling.classList && anc.nextElementSibling.classList.contains('vvX') ? anc.nextElementSibling : null;
    if (!on) { if (x) x.remove(); return; }
    if (!x) { x = document.createElement('div'); x.className = 'vvX'; x.dataset.n = n; anc.insertAdjacentElement('afterend', x); }
    var nv = niveaux(ug)[nz(n)] || [], v = verdict(ug, n);
    var h = '<span class="small mut">Niveau :</span> ' + NIV.map(function (k) { return '<span class="ouCh' + (nv.indexOf(k[0]) >= 0 ? ' on' : '') + '" data-vvn="' + k[0] + '">' + k[1] + '</span>'; }).join('') + (SRC ? '<button type="button" class="mic" data-vvm="1">🎙️ dire l\'endroit</button>' : '') + verdictHtml(v);
    if (x.dataset.h !== h) { x.dataset.h = h; x.innerHTML = h; }
  });
}
function carte(ug) {
  if (document.getElementById('vvDict')) return; var cards = [].slice.call(document.querySelectorAll('#app .card')), c = cards.filter(function (k) { var h = k.querySelector('h3'); return h && /Prestations à réaliser/.test(h.textContent); })[0]; if (!c) return;
  c.insertAdjacentHTML('beforebegin', '<div class="card" id="vvDict"><h3>🎙️ Dicter une tâche et son endroit</h3><div class="small mut">Ex. « trappe BP dégagement étage », « soufflage BS », « tête thermo chambre 2 radiateur », « murs froids séjour RDC ». L\'appli coche la prestation, remplit l\'endroit et dit tout de suite si la zone a été sondée par le diag.</div>' +
    '<div class="row" style="margin-top:6px">' + (SRC ? '<button type="button" class="btn" id="vvMic">🎙️ Parler</button>' : '') + '<input id="vvTxt" placeholder="ou tape / dicte au clavier : trappe BP dgt étage"><button type="button" class="btn sec" id="vvGo">OK</button></div><div id="vvRes"></div></div>');
  var go = function (t) { var it = lirePhrase(t), r = document.getElementById('vvRes'); if (!r) return; if (!it.length) { r.innerHTML = '<div style="margin-top:6px;color:#a34a00">❔ Tâche non reconnue dans « ' + E(t) + ' ». Essaie « trappe BP », « soufflage BS », « VMC », « PE »…</div>'; return; }
    r.innerHTML = '<div class="small mut" style="margin-top:6px">« ' + E(t) + ' »</div>' + appliquer(ug, it); var i = document.getElementById('vvTxt'); if (i) i.value = ''; setTimeout(function () { lignes(ug); }, 120); };
  var b = document.getElementById('vvGo'), i = document.getElementById('vvTxt'), m = document.getElementById('vvMic');
  b.onclick = function () { if (i.value.trim()) go(i.value); }; i.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); if (i.value.trim()) go(i.value); } };
  if (m) m.onclick = function () { ecouter(go, m); };
}
var lieV = null;
function vte() {
  var mm = String(location.hash).match(/^#\/vte\/(\d{5,7})/); if (!mm) return; var ug = mm[1], app = document.getElementById('app'); if (!app) return; cssV(); carte(ug); lignes(ug);
  if (lieV !== app) { lieV = app; app.addEventListener('click', function (e) { var m2 = String(location.hash).match(/^#\/vte\/(\d{5,7})/); if (!m2) return; var x = e.target.closest && e.target.closest('.vvX'); if (!x) return; e.preventDefault(); e.stopPropagation(); var n = x.dataset.n;
    if (e.target.dataset.vvn) { var cur = (niveaux(m2[1])[nz(n)] || []).slice(), k = e.target.dataset.vvn, j = cur.indexOf(k); if (j >= 0) cur.splice(j, 1); else cur.push(k); setNiv(m2[1], n, cur); lignes(m2[1]); }
    else if (e.target.dataset.vvm) { ecouter(function (t) { var it = lirePhrase(n + ' ' + t); if (it.length) { it[0].n = n; appliquer(m2[1], [it[0]]); } lignes(m2[1]); }, e.target); } }, true); }
}

/* ---------- l'endroit passe dans la précision des tâches créées ---------- */
function brancherUpsert() {
  if (typeof window.upsert !== 'function' || window.upsert.__vv) return; var u0 = window.upsert;
  var w = function (coll, rec) { try { if (coll === 'taches' && rec && rec.ug && rec.prest && !rec.precision && !rec.deleted) { var e = endroit(rec.ug, rec.prest); if (e) rec.precision = e; } } catch (x) { } return u0.apply(this, arguments); };
  Object.keys(u0).forEach(function (k) { w[k] = u0[k]; }); w.__vv = 1; window.upsert = w;
}

/* ---------- 🧾 QR vivant ---------- */
var FAIT = { terminee: 1, gamma: 1 }, LIBST = { a_planifier: 'À planifier', affectee: 'Affectée', rdv: 'RDV pris', en_cours: 'En cours', bloquee: '⛔ Bloquée', terminee: '✔ Fait', gamma: '✔ Fait' };
var ORD = ['BBNE', 'GDS', 'ISOWECK', 'GROSFILEX', 'ATS'];
function travauxVivants(ug) {
  var T = []; try { T = (typeof tachesOf === 'function' ? tachesOf(ug) : []).filter(function (t) { return t && !t.deleted; }); } catch (e) { }
  var L = T.map(function (t) { return { n: t.prest || '', e: t.ent || 'Autres', st: t.statut || 'a_planifier', pr: t.precision || endroit(ug, t.prest) || '', rdv: (t.rdv || {}).date || '', motif: t.motif || '', id: t.id }; });
  var X = typeof XLD !== 'undefined' ? XLD : (window.EVO_XLD || {}), dx = (X.D || {})[ug] || [], kx = (X.K || {})[ug] || [[], []], ent = function (p) { try { return (typeof PREST_ENT !== 'undefined' && PREST_ENT[p]) || 'BBNE'; } catch (e) { return 'BBNE'; } };
  var vu = {}; L.forEach(function (x) { vu[nz(x.n)] = 1; });
  (dx[2] || []).forEach(function (p) { if (!vu[nz(p)]) { vu[nz(p)] = 1; L.push({ n: p, e: ent(p), st: 'terminee', pr: '', src: 'Excel' }); } });
  (kx[0] || []).forEach(function (p) { if (!vu[nz(p)]) { vu[nz(p)] = 1; L.push({ n: p, e: ent(p), st: 'a_planifier', pr: endroit(ug, p), src: 'Excel' }); } });
  (kx[1] || []).forEach(function (p) { if (!vu[nz(p)]) { vu[nz(p)] = 1; L.push({ n: p, e: ent(p), st: 'bloquee', pr: '', motif: 'attente diag (double plafond)', src: 'Excel' }); } });
  return L;
}
var QT = null;
function pageQR(a) {
  var ug = decodeURIComponent((a && a[0]) || ''); if (!ug) return go('#/home');
  try { title('🧾 Travaux · UG ' + ug); } catch (e) { }
  var app = document.getElementById('app'); if (!app) return;
  var l = lg(ug), L = travauxVivants(ug), reste = L.filter(function (x) { return !FAIT[x.st]; }), fait = L.filter(function (x) { return FAIT[x.st]; }), tot = L.length, pc = tot ? Math.round(fait.length * 100 / tot) : 0;
  var grp = function (A) { var G = {}; A.forEach(function (x) { (G[x.e] = G[x.e] || []).push(x); }); return Object.keys(G).sort(function (p, q) { return ((ORD.indexOf(p) + 1) || 99) - ((ORD.indexOf(q) + 1) || 99); }).map(function (e) { return [e, G[e]]; }); };
  var prochains = []; try { var R = window.EvoludPlan2 && EvoludPlan2.plan(), j = R && R.J.filter(function (x) { return x.ug === ug; })[0]; if (j) prochains = j.steps.map(function (s) { return [R.WD[s.s], { bbne: 'BBNE travaux', vmc: 'VMC · GDS', souf: 'Soufflage · ISOWECK', men: 'Menuiserie BBNE', mext: 'MEXT · GROSFILEX', autre: 'Autre entreprise' }[s.f] || s.f, s.t || '', s.fx ? 'RDV Excel' : j.pin ? 'RDV confirmé' : 'prévu']; }); } catch (e) { }
  var am = ''; try { var D = window.EvoludDiagTaches, an = D && D.analyse(ug); if (an && an.manque) am = 'Aucun diag amiante dans l\'appli : ne rien démolir avant le diag.'; else if (an && an.nbNon) am = an.nbNon + ' zone(s) non sondée(s) par le diag : diag complémentaire avant d\'y intervenir.'; else if (an && an.nb && an.nb.AM) am = 'Amiante repérée sur ' + an.nb.AM + ' tâche(s) : mode opératoire SS4.'; } catch (e) { }
  var C = { pb: '#1F3864' };
  app.innerHTML = '<div class="card" style="background:linear-gradient(135deg,#0B1C2E,#1F3864);color:#fff;border:0"><div style="font-size:12px;opacity:.8;letter-spacing:.06em">ÉVOLUD · UG ' + E(ug) + ' · <span style="color:#86efac">● EN DIRECT</span></div>' +
    '<div style="font-size:20px;font-weight:800;margin-top:2px">' + E(l.a || 'Logement ' + ug) + '</div><div style="opacity:.8">' + E(l.v || '') + '</div>' +
    '<div style="display:flex;align-items:center;gap:12px;margin-top:10px"><div style="flex:1;height:10px;border-radius:6px;background:rgba(255,255,255,.18);overflow:hidden"><i style="display:block;height:100%;width:' + pc + '%;background:linear-gradient(90deg,#22C55E,#86efac)"></i></div><b style="font-size:18px">' + pc + ' %</b></div>' +
    '<div style="margin-top:6px;font-size:13px"><b>' + reste.length + '</b> tâche(s) restante(s) · <b>' + fait.length + '</b> faite(s) · mis à jour à <span id="qvT">' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + '</span></div></div>' +
    (am ? '<div class="card" style="background:#fbe0e0;color:#C00000;font-weight:700;border-left:5px solid #C00000">⚠️ ' + E(am) + '</div>' : '') +
    '<div class="card" style="border-left:5px solid #e8892b"><h3>🛠️ Reste à faire (' + reste.length + ')</h3>' + (reste.length ? grp(reste).map(function (g) { return '<div style="margin-top:6px"><b class="e-' + E(g[0]) + '">' + E(g[0]) + '</b>' + g[1].map(function (x) { return '<div style="display:flex;gap:8px;justify-content:space-between;border-top:1px solid #eef1f6;padding:6px 0"><div><b>' + E(window.prestLabel ? prestLabel(x.n) : x.n) + '</b>' + (x.pr ? '<div class="small mut">📍 ' + E(x.pr) + '</div>' : '') + (x.motif && x.st === 'bloquee' ? '<div class="small" style="color:#C00000">' + E(x.motif) + '</div>' : '') + '</div><span class="small" style="white-space:nowrap;font-weight:700;color:' + (x.st === 'bloquee' ? '#C00000' : x.st === 'rdv' || x.st === 'en_cours' ? '#1F3864' : '#a34a00') + '">' + (LIBST[x.st] || x.st) + (x.rdv ? ' ' + E(String(x.rdv).split('-').reverse().slice(0, 2).join('/')) : '') + '</span></div>'; }).join('') + '</div>'; }).join('') : '<div style="color:#1b5e20;font-weight:700">🎉 Plus rien à faire dans ce logement.</div>') + '</div>' +
    (prochains.length ? '<div class="card"><h3>🗓️ Prochaines interventions</h3>' + prochains.map(function (p) { return '<div class="small" style="padding:3px 0">• <b>' + E(String(p[0]).split('-').reverse().slice(0, 2).join('/')) + '</b> — ' + E(p[1]) + (p[2] ? ' (' + E(p[2]) + ')' : '') + ' <span class="mut">· ' + E(p[3]) + '</span></div>'; }).join('') + '</div>' : '') +
    '<details class="card"><summary><b>✔ Déjà fait (' + fait.length + ')</b></summary>' + grp(fait).map(function (g) { return '<div style="margin-top:6px"><b>' + E(g[0]) + '</b> : <span class="small">' + g[1].map(function (x) { return E(window.prestLabel ? prestLabel(x.n) : x.n); }).join(' · ') + '</span></div>'; }).join('') + '</details>' +
    '<div class="row noprint"><a class="btn sec" href="#/logement/' + encodeURIComponent(ug) + '">🏠 Fiche logement</a><a class="btn sec" href="#/qrtrav/' + encodeURIComponent(ug) + '">🧾 Étiquette QR</a><button class="btn sec" id="qvS">🔄 Actualiser</button></div>';
  var s = document.getElementById('qvS'); if (s) s.onclick = function () { try { Promise.resolve(window.sync && sync(true)).then(function () { pageQR(a); }); } catch (e) { pageQR(a); } };
  clearTimeout(QT); QT = setTimeout(function () { if (location.hash.indexOf('#/qrvivant/') === 0) { try { Promise.resolve(window.sync && sync()).then(function () { if (location.hash.indexOf('#/qrvivant/') === 0) pageQR(a); }); } catch (e) { } } }, 60000);
}
var premier = {};
function routeQR(a, q) { var ug = (a && a[0]) || ''; if (!premier[ug] && window.sync && navigator.onLine) { premier[ug] = 1; pageQR(a); try { Promise.resolve(sync()).then(function () { if (location.hash.indexOf('#/qrvivant/') === 0) pageQR(a); }); } catch (e) { } return; } pageQR(a); }

/* ---------- écran « QR travaux » : le texte dit maintenant que le QR est vivant ---------- */
function retoucheQR() {
  if (!/^#\/qrtrav/.test(location.hash)) return; var app = document.getElementById('app'); if (!app) return;
  [].slice.call(app.querySelectorAll('.card .small.mut')).forEach(function (d) { if (/figée à la date d'impression/.test(d.innerHTML) && !d.dataset.vv) { d.dataset.vv = 1; d.innerHTML = d.innerHTML.replace(/La liste est figée à la date d'impression : réimprimez après la VTE ou un changement\./, '<b>QR vivant</b> : scanné par un téléphone où l\'appli Évolud est connectée, il ouvre l\'état <b>en direct</b> (tâches faites et restantes). Sur un autre téléphone, il montre la liste à la date d\'impression.'); } });
  var m = location.hash.match(/^#\/qrtrav\/([^?]+)/); if (m && !document.getElementById('qvBtn')) { var r = app.querySelector('.card .row'); if (r) r.insertAdjacentHTML('beforeend', '<a class="btn sm" id="qvBtn" href="#/qrvivant/' + m[1] + '">🟢 Voir en direct</a>'); }
}
(window.EVX_READY || Promise.resolve()).then(function () {
  (function reg() { if (typeof routes === 'undefined') return setTimeout(reg, 300); routes.qrvivant = routeQR; if (/^#\/qrvivant/.test(location.hash) && typeof render === 'function') render(); })();
  brancherUpsert(); setTimeout(brancherUpsert, 3000); setTimeout(brancherUpsert, 9000);
  window.addEventListener('hashchange', function () { setTimeout(vte, 300); setTimeout(retoucheQR, 300); }); setTimeout(vte, 1200); setTimeout(retoucheQR, 1200);
  setInterval(function () { if (/^#\/vte\/\d/.test(location.hash) && !document.hidden) vte(); }, 700);
});
window.EvoludVivant = { lirePhrase: lirePhrase, verdict: verdict, endroit: endroit, travaux: travauxVivants };
})();

/* Évolud – v6.57 · 🧭 ÉVOLUD OS · Mode Direction (données réelles) · fait par Saïd OUFQIR
 * Saïd (05/12) : « l'idée est magnifique, le rendu est beau ; adapte-le avec tous les éléments que tu as, avec les vraies valeurs ».
 * Habillage « Évolud OS » (maquette fournie par Saïd) conservé à l'identique ; tout le contenu est calculé en direct :
 *   VTE / VTS par semaine (dates réelles), tendance (régression sur 8 semaines), mix menuiseries / portes (prestations du planning Excel),
 *   bons de commande (€), moteur de planification (charge des équipes, goulot, file menuiserie, hors délai, scénarios recalculés),
 *   cadences de l'onglet « Cadence » (durées par profil), délais de l'appli (limite VTS).
 * Écran #/os (conducteurs, direction). Export PDF = impression des 7 onglets.
 */
(function () {
'use strict';
if (window.__evOS) return; window.__evOS = 1;
var CSS = "/* ═══════════════════════════════════════════════════════════════\n   ÉVOLUD OS — Chantier\n   Interface hors normes · Mission Control\n   ═══════════════════════════════════════════════════════════════ */\n\n:root {\n  --bg:          #070D16;\n  --surface:     #0F1A27;\n  --surface-2:   #162433;\n  --border:      #1E2F42;\n  --border-2:    #2A3F55;\n  --text:        #E8EEF5;\n  --muted:       #7A8FA6;\n  --gold:        #D4AF37;\n  --gold-dim:    #A68B2C;\n  --blue:        #3B82F6;\n  --blue-dim:    #1E4A8C;\n  --green:       #22C55E;\n  --red:         #EF4444;\n  --amber:       #F59E0B;\n  --purple:      #A78BFA;\n  --font:        'IBM Plex Sans', system-ui, sans-serif;\n  --display:     'Space Grotesk', system-ui, sans-serif;\n  --mono:        'IBM Plex Mono', ui-monospace, monospace;\n}\n\n*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }\n\nhtml, body {\n  height: 100%;\n  background: var(--bg);\n  color: var(--text);\n  font-family: var(--font);\n  font-size: 14px;\n  line-height: 1.45;\n  -webkit-font-smoothing: antialiased;\n}\n\n#os {\n  min-height: 100vh;\n  display: flex;\n  flex-direction: column;\n}\n\n/* ─── Mission Bar ───────────────────────────────────────────── */\n.mission-bar {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  height: 58px;\n  padding: 0 24px;\n  background: var(--surface);\n  border-bottom: 1px solid var(--border);\n  position: sticky;\n  top: 0;\n  z-index: 50;\n}\n\n.mission-left { display: flex; align-items: center; gap: 14px; }\n\n.os-mark {\n  width: 36px;\n  height: 36px;\n  background: var(--gold);\n  color: var(--bg);\n  font-family: var(--display);\n  font-weight: 700;\n  font-size: 14px;\n  display: grid;\n  place-items: center;\n  border-radius: 7px;\n  letter-spacing: -0.5px;\n}\n\n.os-identity { line-height: 1.15; }\n.os-name {\n  font-family: var(--display);\n  font-weight: 600;\n  font-size: 15px;\n  letter-spacing: 0.3px;\n}\n.os-mode {\n  font-size: 10px;\n  color: var(--gold-dim);\n  letter-spacing: 1.2px;\n  text-transform: uppercase;\n  margin-top: 1px;\n}\n\n.mission-nav {\n  display: flex;\n  gap: 2px;\n  background: var(--bg);\n  padding: 3px;\n  border-radius: 8px;\n  border: 1px solid var(--border);\n}\n\n.m-nav {\n  background: transparent;\n  border: none;\n  color: var(--muted);\n  font-family: var(--font);\n  font-size: 12.5px;\n  font-weight: 500;\n  padding: 7px 14px;\n  border-radius: 6px;\n  cursor: pointer;\n  transition: all 0.15s;\n}\n.m-nav:hover { color: var(--text); }\n.m-nav.active {\n  background: var(--surface-2);\n  color: var(--text);\n  box-shadow: 0 0 0 1px var(--border-2);\n}\n\n.mission-right { display: flex; align-items: center; gap: 18px; }\n\n.live-indicator {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  font-size: 11px;\n  color: var(--muted);\n  letter-spacing: 0.5px;\n}\n.pulse {\n  width: 8px;\n  height: 8px;\n  background: var(--green);\n  border-radius: 50%;\n  box-shadow: 0 0 0 3px rgba(34,197,94,0.25);\n  animation: pulse 2s infinite;\n}\n@keyframes pulse {\n  0%, 100% { opacity: 1; }\n  50% { opacity: 0.5; }\n}\n\n.threat-level {\n  display: flex;\n  flex-direction: column;\n  align-items: flex-end;\n  gap: 2px;\n}\n.threat-level .label {\n  font-size: 9px;\n  letter-spacing: 1px;\n  color: var(--muted);\n  text-transform: uppercase;\n}\n.threat-level .level {\n  font-family: var(--mono);\n  font-size: 12px;\n  font-weight: 600;\n  letter-spacing: 0.5px;\n}\n.threat-level .level.medium { color: var(--amber); }\n.threat-level .level.high { color: var(--red); }\n.threat-level .level.low { color: var(--green); }\n\n/* ─── Stage ─────────────────────────────────────────────────── */\n#stage {\n  flex: 1;\n  padding: 28px 32px 48px;\n  max-width: 1480px;\n  margin: 0 auto;\n  width: 100%;\n}\n\n.panel { display: none; }\n.panel.active { display: block; }\n\n.panel-top {\n  display: flex;\n  justify-content: space-between;\n  align-items: flex-start;\n  margin-bottom: 28px;\n}\n.panel-top h1 {\n  font-family: var(--display);\n  font-size: 26px;\n  font-weight: 600;\n  letter-spacing: -0.4px;\n}\n.tagline {\n  color: var(--muted);\n  font-size: 13px;\n  margin-top: 4px;\n}\n\n.top-metrics {\n  display: flex;\n  gap: 28px;\n}\n.tm { text-align: right; }\n.tm-val {\n  display: block;\n  font-family: var(--mono);\n  font-size: 22px;\n  font-weight: 600;\n  letter-spacing: -0.5px;\n}\n.tm-val.neg { color: var(--red); }\n.tm-val.pos { color: var(--green); }\n.tm-val.warn { color: var(--amber); }\n.tm-lab {\n  font-size: 11px;\n  color: var(--muted);\n  letter-spacing: 0.3px;\n}\n\n/* ─── Cards ─────────────────────────────────────────────────── */\n.card {\n  background: var(--surface);\n  border: 1px solid var(--border);\n  border-radius: 10px;\n  padding: 20px 22px;\n}\n.card.wide { grid-column: 1 / -1; }\n\n.card-head {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  margin-bottom: 18px;\n}\n.card-head h2 {\n  font-size: 14px;\n  font-weight: 600;\n  letter-spacing: 0.2px;\n}\n.subtle {\n  font-size: 11px;\n  color: var(--muted);\n}\n.badge-live {\n  font-size: 10px;\n  letter-spacing: 0.8px;\n  color: var(--green);\n  background: rgba(34,197,94,0.12);\n  padding: 3px 8px;\n  border-radius: 4px;\n  font-weight: 600;\n}\n\n/* ─── Control Grid ──────────────────────────────────────────── */\n.control-grid {\n  display: grid;\n  grid-template-columns: 1.5fr 1fr;\n  gap: 16px;\n}\n\n.signal-board { grid-row: span 2; }\n\n.signals { display: flex; flex-direction: column; gap: 12px; }\n\n.signal {\n  display: grid;\n  grid-template-columns: 36px 1fr 42px;\n  gap: 14px;\n  padding: 14px 16px;\n  background: var(--surface-2);\n  border-radius: 8px;\n  border-left: 3px solid;\n}\n.signal.critical { border-color: var(--red); }\n.signal.warning  { border-color: var(--amber); }\n.signal.positive { border-color: var(--green); }\n.signal.info     { border-color: var(--blue); }\n\n.sig-icon {\n  width: 32px;\n  height: 32px;\n  border-radius: 50%;\n  display: grid;\n  place-items: center;\n  font-size: 14px;\n  font-weight: 600;\n}\n.critical .sig-icon { background: rgba(239,68,68,0.15); color: var(--red); }\n.warning  .sig-icon { background: rgba(245,158,11,0.15); color: var(--amber); }\n.positive .sig-icon { background: rgba(34,197,94,0.15); color: var(--green); }\n.info     .sig-icon { background: rgba(59,130,246,0.15); color: var(--blue); }\n\n.sig-title { font-weight: 600; font-size: 13.5px; margin-bottom: 3px; }\n.sig-desc  { font-size: 12.5px; color: var(--muted); margin-bottom: 6px; }\n.sig-action {\n  font-size: 12px;\n  color: var(--gold);\n  font-weight: 500;\n}\n.sig-score {\n  font-family: var(--mono);\n  font-size: 18px;\n  font-weight: 600;\n  color: var(--muted);\n  align-self: center;\n  text-align: right;\n}\n\n/* Predictive */\n.predictive-list { display: flex; flex-direction: column; gap: 8px; }\n.pred-row {\n  display: grid;\n  grid-template-columns: 48px 1fr 70px;\n  align-items: center;\n  gap: 12px;\n}\n.pred-week {\n  font-family: var(--mono);\n  font-size: 12px;\n  color: var(--muted);\n}\n.pred-bar {\n  height: 11px;\n  background: var(--bg);\n  border-radius: 4px;\n  overflow: hidden;\n}\n.pred-bar .fill {\n  height: 100%;\n  border-radius: 4px;\n  background: var(--blue);\n}\n.pred-bar .fill.warn { background: var(--amber); }\n.pred-bar .fill.low  { background: var(--muted); }\n.pred-val {\n  font-family: var(--mono);\n  font-size: 12px;\n  text-align: right;\n  color: var(--muted);\n}\n.predict-note {\n  margin-top: 14px;\n  font-size: 12px;\n  color: var(--muted);\n  line-height: 1.5;\n}\n\n/* Decisions */\n.decisions { display: flex; flex-direction: column; gap: 10px; }\n.decision {\n  display: grid;\n  grid-template-columns: 36px 1fr auto;\n  gap: 14px;\n  padding: 12px 14px;\n  background: var(--surface-2);\n  border-radius: 8px;\n  align-items: start;\n}\n.dec-rank {\n  font-family: var(--mono);\n  font-size: 16px;\n  font-weight: 600;\n  color: var(--gold);\n}\n.dec-content strong { display: block; font-size: 13.5px; margin-bottom: 3px; }\n.dec-content p { font-size: 12.5px; color: var(--muted); }\n.dec-impact {\n  font-size: 10px;\n  font-weight: 600;\n  letter-spacing: 0.5px;\n  padding: 4px 8px;\n  border-radius: 4px;\n  white-space: nowrap;\n}\n.dec-impact.high { background: rgba(239,68,68,0.12); color: var(--red); }\n.dec-impact.med  { background: rgba(245,158,11,0.12); color: var(--amber); }\n\n/* ─── Flux ──────────────────────────────────────────────────── */\n.flux-layout {\n  display: grid;\n  grid-template-columns: 1.2fr 1fr;\n  gap: 16px;\n}\n\n.constraint-matrix { margin-top: 8px; }\n.cm-header, .cm-row {\n  display: grid;\n  grid-template-columns: 110px 1fr 1fr 1fr;\n  gap: 8px;\n  margin-bottom: 8px;\n}\n.cm-header > div {\n  font-size: 11px;\n  color: var(--muted);\n  text-align: center;\n  padding: 6px;\n}\n.cm-label {\n  font-size: 12px;\n  color: var(--muted);\n  display: flex;\n  align-items: center;\n}\n.cm-cell {\n  padding: 14px 10px;\n  border-radius: 6px;\n  text-align: center;\n  font-size: 12.5px;\n  font-weight: 500;\n}\n.cm-cell.low  { background: rgba(34,197,94,0.1); color: var(--green); }\n.cm-cell.med  { background: rgba(245,158,11,0.12); color: var(--amber); }\n.cm-cell.high { background: rgba(239,68,68,0.12); color: var(--red); }\n\n.matrix-note {\n  margin-top: 16px;\n  font-size: 13px;\n  color: var(--muted);\n  line-height: 1.55;\n}\n\n.prio-rules { display: flex; flex-direction: column; gap: 14px; }\n.rule {\n  display: flex;\n  gap: 14px;\n  align-items: flex-start;\n}\n.rule-num {\n  width: 28px;\n  height: 28px;\n  background: var(--gold);\n  color: var(--bg);\n  font-family: var(--mono);\n  font-weight: 600;\n  font-size: 13px;\n  display: grid;\n  place-items: center;\n  border-radius: 6px;\n  flex-shrink: 0;\n}\n.rule strong { display: block; font-size: 13.5px; margin-bottom: 3px; }\n.rule p { font-size: 12.5px; color: var(--muted); }\n\n/* ─── Anticipation ──────────────────────────────────────────── */\n.anticipation-grid {\n  display: grid;\n  grid-template-columns: 1.4fr 1fr;\n  gap: 16px;\n}\n\n.projection-chart {\n  height: 220px;\n  background: var(--bg);\n  border-radius: 8px;\n  display: flex;\n  align-items: flex-end;\n  gap: 10px;\n  padding: 20px 16px 16px;\n}\n\n.proj-bar {\n  flex: 1;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  justify-content: flex-end;\n  height: 100%;\n  gap: 6px;\n}\n.proj-fill {\n  width: 100%;\n  max-width: 36px;\n  border-radius: 4px 4px 0 0;\n  background: var(--blue);\n  transition: height 0.4s;\n}\n.proj-fill.warn { background: var(--amber); }\n.proj-fill.low  { background: var(--muted); }\n.proj-label {\n  font-family: var(--mono);\n  font-size: 11px;\n  color: var(--muted);\n}\n.proj-val {\n  font-family: var(--mono);\n  font-size: 11px;\n  color: var(--text);\n}\n\n.scenarios { display: flex; flex-direction: column; gap: 12px; }\n.scenario {\n  padding: 12px 14px;\n  background: var(--surface-2);\n  border-radius: 7px;\n}\n.sc-title { font-size: 13px; font-weight: 500; margin-bottom: 4px; }\n.sc-result { font-size: 12.5px; color: var(--muted); }\n.sc-result.neg { color: var(--red); }\n.sc-result.pos { color: var(--green); }\n\n.early-warnings { display: flex; flex-direction: column; gap: 10px; }\n.ew {\n  display: flex;\n  gap: 14px;\n  align-items: center;\n  padding: 10px 12px;\n  background: var(--surface-2);\n  border-radius: 6px;\n}\n.ew-week {\n  font-family: var(--mono);\n  font-size: 13px;\n  font-weight: 600;\n  color: var(--amber);\n  min-width: 36px;\n}\n.ew-msg { font-size: 13px; color: var(--muted); }\n\n/* ─── Valeur ────────────────────────────────────────────────── */\n.valeur-hero {\n  display: flex;\n  align-items: center;\n  gap: 20px;\n  margin-bottom: 20px;\n}\n\n.vh-card {\n  flex: 1;\n  background: var(--surface);\n  border: 1px solid var(--border);\n  border-radius: 10px;\n  overflow: hidden;\n}\n.vh-period {\n  padding: 12px 20px;\n  font-size: 12px;\n  font-weight: 500;\n  letter-spacing: 0.4px;\n  background: var(--surface-2);\n  border-bottom: 1px solid var(--border);\n}\n.vh-card.after .vh-period {\n  background: rgba(34,197,94,0.12);\n  color: var(--green);\n}\n.vh-numbers {\n  display: flex;\n  gap: 40px;\n  padding: 28px 24px 16px;\n}\n.vh-big {\n  font-family: var(--mono);\n  font-size: 42px;\n  font-weight: 600;\n  color: var(--blue);\n  line-height: 1;\n}\n.vh-big.amber { color: var(--amber); }\n.vh-lab {\n  font-size: 13px;\n  color: var(--muted);\n  margin-top: 6px;\n}\n.vh-lab span {\n  color: var(--green);\n  font-weight: 500;\n  margin-left: 4px;\n}\n.vh-note {\n  padding: 0 24px 20px;\n  font-size: 12.5px;\n  color: var(--muted);\n}\n\n.vh-arrow {\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  gap: 6px;\n  color: var(--gold);\n}\n.arrow-line {\n  width: 2px;\n  height: 18px;\n  background: var(--border-2);\n}\n.arrow-label {\n  font-size: 10px;\n  letter-spacing: 1px;\n  font-weight: 600;\n  writing-mode: vertical-rl;\n  transform: rotate(180deg);\n}\n\n.consequences {\n  display: grid;\n  grid-template-columns: 1fr 1fr;\n  gap: 16px;\n}\n.cons strong { display: block; font-size: 13.5px; margin-bottom: 4px; }\n.cons p { font-size: 13px; color: var(--muted); line-height: 1.5; }\n\n/* ─── Équipes ───────────────────────────────────────────────── */\n.equipes-grid {\n  display: grid;\n  grid-template-columns: repeat(2, 1fr);\n  gap: 16px;\n}\n.equipe-card {\n  background: var(--surface);\n  border: 1px solid var(--border);\n  border-radius: 10px;\n  padding: 18px 20px;\n}\n.eq-head {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  margin-bottom: 12px;\n}\n.eq-name {\n  font-weight: 600;\n  font-size: 15px;\n}\n.eq-load {\n  font-family: var(--mono);\n  font-size: 18px;\n  font-weight: 600;\n}\n.eq-load.high { color: var(--red); }\n.eq-load.med  { color: var(--amber); }\n.eq-load.ok   { color: var(--green); }\n\n.eq-meta {\n  font-size: 12.5px;\n  color: var(--muted);\n  margin-bottom: 12px;\n}\n.eq-bar {\n  height: 8px;\n  background: var(--bg);\n  border-radius: 4px;\n  overflow: hidden;\n  margin-bottom: 12px;\n}\n.eq-bar .fill {\n  height: 100%;\n  border-radius: 4px;\n}\n.eq-insight {\n  font-size: 12.5px;\n  color: var(--muted);\n  line-height: 1.45;\n  padding-top: 10px;\n  border-top: 1px solid var(--border);\n}\n\n/* ─── Responsive ────────────────────────────────────────────── */\n@media (max-width: 1100px) {\n  .control-grid,\n  .flux-layout,\n  .anticipation-grid,\n  .equipes-grid,\n  .consequences {\n    grid-template-columns: 1fr;\n  }\n  .signal-board { grid-row: auto; }\n  .top-metrics { display: none; }\n  .mission-nav { display: none; }\n}\n\n/* ─── Moteur de Contraintes ─────────────────────────────────── */\n.moteur-grid {\n  display: grid;\n  grid-template-columns: 1.4fr 1fr;\n  gap: 16px;\n}\n\n.duration-engine { margin-top: 4px; }\n.de-formula {\n  background: var(--bg);\n  border-radius: 8px;\n  padding: 18px;\n  margin-bottom: 18px;\n}\n.de-title {\n  font-size: 12px;\n  color: var(--muted);\n  margin-bottom: 12px;\n  letter-spacing: 0.3px;\n}\n.de-eq {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  flex-wrap: wrap;\n  font-family: var(--mono);\n  font-size: 14px;\n}\n.de-eq .base { color: var(--blue); }\n.de-eq .add { color: var(--amber); }\n.de-eq .op { color: var(--muted); }\n.de-eq .result { color: var(--gold); font-weight: 600; }\n\n.de-table { display: flex; flex-direction: column; gap: 4px; }\n.de-row {\n  display: grid;\n  grid-template-columns: 1.2fr 0.8fr 0.7fr 0.7fr 0.8fr;\n  gap: 8px;\n  padding: 10px 12px;\n  border-radius: 6px;\n  font-size: 13px;\n  align-items: center;\n}\n.de-row.head {\n  font-size: 11px;\n  color: var(--muted);\n  text-transform: uppercase;\n  letter-spacing: 0.4px;\n  padding-bottom: 6px;\n}\n.de-row.highlight {\n  background: rgba(212,175,55,0.08);\n  border: 1px solid rgba(212,175,55,0.2);\n}\n.de-row .mono { font-family: var(--mono); font-weight: 600; }\n.de-row .ok { color: var(--green); }\n.de-row .warn { color: var(--amber); }\n.de-row .crit { color: var(--red); font-weight: 600; }\n\n.engine-note {\n  margin-top: 16px;\n  font-size: 13px;\n  color: var(--muted);\n  line-height: 1.55;\n}\n\n.sim-controls { display: flex; flex-direction: column; gap: 20px; }\n.sim-group label {\n  display: block;\n  font-size: 12px;\n  color: var(--muted);\n  margin-bottom: 8px;\n}\n.sim-group input[type=\"range\"] {\n  width: 100%;\n  accent-color: var(--gold);\n}\n.sim-val {\n  font-family: var(--mono);\n  font-size: 14px;\n  font-weight: 600;\n  color: var(--text);\n  margin-top: 4px;\n  display: inline-block;\n}\n.sim-result {\n  background: var(--bg);\n  border-radius: 8px;\n  padding: 18px;\n  text-align: center;\n}\n.sr-label { font-size: 12px; color: var(--muted); margin-bottom: 6px; }\n.sr-value {\n  font-family: var(--mono);\n  font-size: 32px;\n  font-weight: 600;\n  color: var(--gold);\n}\n.sr-sub { font-size: 12px; color: var(--muted); margin-top: 4px; }\n\n/* ─── Priorisation ──────────────────────────────────────────── */\n.prio-layout {\n  display: grid;\n  grid-template-columns: 1.8fr 1fr;\n  gap: 16px;\n}\n\n.prio-table {\n  width: 100%;\n  border-collapse: collapse;\n  font-size: 13px;\n}\n.prio-table th {\n  text-align: left;\n  padding: 10px 12px;\n  font-size: 11px;\n  text-transform: uppercase;\n  letter-spacing: 0.4px;\n  color: var(--muted);\n  border-bottom: 1px solid var(--border);\n}\n.prio-table td {\n  padding: 11px 12px;\n  border-bottom: 1px solid var(--border);\n  vertical-align: middle;\n}\n.prio-table tr:hover td { background: rgba(255,255,255,0.02); }\n.prio-score {\n  font-family: var(--mono);\n  font-weight: 600;\n  color: var(--gold);\n}\n.prio-rec {\n  font-size: 12px;\n  color: var(--green);\n  font-weight: 500;\n}\n\n.score-rules { display: flex; flex-direction: column; gap: 14px; }\n.srule {\n  padding: 12px 14px;\n  background: var(--surface-2);\n  border-radius: 7px;\n}\n.srule-title { font-weight: 600; font-size: 13.5px; margin-bottom: 3px; }\n.srule-desc { font-size: 12.5px; color: var(--muted); }\n\n/* ─── Scénarios ─────────────────────────────────────────────── */\n.scenarios-grid {\n  display: grid;\n  grid-template-columns: repeat(4, 1fr);\n  gap: 14px;\n  margin-bottom: 16px;\n}\n\n.scenario-card {\n  background: var(--surface);\n  border: 1px solid var(--border);\n  border-radius: 10px;\n  padding: 16px;\n  cursor: pointer;\n  transition: all 0.15s;\n}\n.scenario-card:hover {\n  border-color: var(--border-2);\n  background: var(--surface-2);\n}\n.scenario-card.recommended {\n  border-color: rgba(34,197,94,0.35);\n}\n.scenario-card.active {\n  border-color: var(--gold);\n  box-shadow: 0 0 0 1px var(--gold);\n}\n\n.sc-head {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  margin-bottom: 10px;\n}\n.sc-name { font-weight: 600; font-size: 14px; }\n.sc-tag {\n  font-size: 9px;\n  letter-spacing: 0.6px;\n  font-weight: 600;\n  padding: 3px 7px;\n  border-radius: 4px;\n  background: var(--surface-2);\n  color: var(--muted);\n}\n.sc-tag.reco {\n  background: rgba(34,197,94,0.15);\n  color: var(--green);\n}\n\n.sc-body p {\n  font-size: 12.5px;\n  color: var(--muted);\n  margin-bottom: 12px;\n  line-height: 1.45;\n}\n.sc-metrics {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  font-size: 12.5px;\n}\n.sm-val {\n  font-family: var(--mono);\n  font-weight: 600;\n  margin-right: 6px;\n}\n.sm-val.pos { color: var(--green); }\n.sm-val.neg { color: var(--red); }\n.sm-val.warn { color: var(--amber); }\n\n.scenario-detail { margin-top: 4px; }\n\n/* ─── Actions ───────────────────────────────────────────────── */\n.actions-list { display: flex; flex-direction: column; gap: 10px; }\n.action-item {\n  display: flex;\n  gap: 12px;\n  padding: 12px 14px;\n  background: var(--surface-2);\n  border-radius: 7px;\n  border-left: 3px solid var(--gold);\n}\n.action-num {\n  font-family: var(--mono);\n  font-weight: 600;\n  color: var(--gold);\n  font-size: 14px;\n}\n.action-body strong { display: block; font-size: 13px; margin-bottom: 2px; }\n.action-body p { font-size: 12.5px; color: var(--muted); }\n\n@media (max-width: 1200px) {\n  .moteur-grid,\n  .prio-layout,\n  .scenarios-grid {\n    grid-template-columns: 1fr;\n  }\n}\n\n.btn-export {\n  background: transparent;\n  border: 1px solid var(--border);\n  color: var(--text);\n  font-family: var(--font);\n  font-size: 12px;\n  font-weight: 500;\n  padding: 6px 12px;\n  border-radius: 6px;\n  cursor: pointer;\n  margin-right: 8px;\n}\n.btn-export:hover { background: var(--surface-2); border-color: var(--gold); color: var(--gold); }\n\n.scenario-chart {\n  margin-top: 16px;\n  height: 160px;\n  display: flex;\n  align-items: flex-end;\n  gap: 8px;\n  padding: 12px;\n  background: var(--bg);\n  border-radius: 8px;\n}\n.sc-bar {\n  flex: 1;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  justify-content: flex-end;\n  height: 100%;\n  gap: 4px;\n}\n.sc-fill {\n  width: 100%;\n  max-width: 28px;\n  border-radius: 3px 3px 0 0;\n  background: var(--blue);\n}\n.sc-fill.pos { background: var(--green); }\n.sc-fill.warn { background: var(--amber); }\n.sc-fill.neg { background: var(--red); }\n.sc-lab { font-family: var(--mono); font-size: 10px; color: var(--muted); }\n.sc-num { font-family: var(--mono); font-size: 10px; color: var(--text); }\n\n.muted { color: var(--muted); }\n\nhtml,body{height:auto!important;min-height:0!important}#os{min-height:0!important}\n.de-row{grid-template-columns:1.3fr .8fr .9fr .9fr .8fr!important}\n@media (max-width:1100px){.mission-bar{flex-wrap:wrap;height:auto;padding:10px 12px;gap:8px}.mission-nav{display:flex!important;order:3;width:100%;overflow-x:auto;scrollbar-width:none}.mission-nav::-webkit-scrollbar{display:none}.m-nav{white-space:nowrap;padding:8px 11px}.top-metrics{display:grid!important;grid-template-columns:repeat(4,1fr);gap:10px;width:100%}#mix-evo .pred-week{min-width:64px;white-space:nowrap}.panel-top{flex-direction:column;align-items:flex-start;gap:12px}.mission-right{gap:8px;flex-wrap:wrap}}\n@media (max-width:700px){.top-metrics{grid-template-columns:repeat(2,1fr)!important}#stage{padding:12px!important}.prio-table{font-size:12px}.de-row{font-size:11.5px}.cm-header,.cm-row{font-size:11px}.threat-level .label{display:none}.os-mode{display:none}.projection-chart,.scenario-chart{gap:4px!important}.proj-label,.sc-lab{font-size:9px!important}}\n@media print{.mission-nav,.mission-right button{display:none!important}.panel{display:block!important;page-break-after:always}body,#os{background:#070D16!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}}\n", BODY = "<div id=\"os\">\n<header class=\"mission-bar\">\n  <div class=\"mission-left\"><div class=\"os-mark\">ÉOS</div><div class=\"os-identity\"><div class=\"os-name\">Évolud OS</div><div class=\"os-mode\">Chantier · Mode Direction</div></div></div>\n  <nav class=\"mission-nav\">\n    <button class=\"m-nav active\" data-panel=\"control\">Mission Control</button><button class=\"m-nav\" data-panel=\"moteur\">Moteur Contraintes</button><button class=\"m-nav\" data-panel=\"priorisation\">Priorisation</button><button class=\"m-nav\" data-panel=\"scenarios\">Scénarios</button><button class=\"m-nav\" data-panel=\"anticipation\">Anticipation</button><button class=\"m-nav\" data-panel=\"equipes\">Équipes</button><button class=\"m-nav\" data-panel=\"flux\">Flux</button>\n  </nav>\n  <div class=\"mission-right\"><button class=\"btn-export\" id=\"btn-plan\">🗓️ Planification</button><button class=\"btn-export\" id=\"btn-export\">Exporter PDF</button><div class=\"live-indicator\"><span class=\"pulse\"></span> <span id=\"live\">LIVE</span></div>\n    <div class=\"threat-level\"><span class=\"label\">NIVEAU DE RISQUE</span><span class=\"level medium\" id=\"risk-level\">—</span></div></div>\n</header>\n<main id=\"stage\">\n<section id=\"panel-control\" class=\"panel active\">\n  <div class=\"panel-top\"><div><h1>Mission Control</h1><p class=\"tagline\">Pilotage par signal · Pas par volume · données réelles Évolud</p></div><div class=\"top-metrics\" id=\"tm\"></div></div>\n  <div class=\"control-grid\">\n    <div class=\"card signal-board\"><div class=\"card-head\"><h2>Tableau de Signaux</h2><span class=\"badge-live\">TEMPS RÉEL</span></div><div class=\"signals\" id=\"signals\"></div></div>\n    <div class=\"card\"><div class=\"card-head\"><h2>Charge Prédictive · équipes BBNE</h2><span class=\"subtle\" id=\"pred-sub\"></span></div><div class=\"predictive-list\" id=\"predictive-list\"></div><div class=\"predict-note\" id=\"pred-note\"></div></div>\n    <div class=\"card decision-stack\"><div class=\"card-head\"><h2>Pile de Décisions</h2><span class=\"subtle\">Par impact système</span></div><div class=\"decisions\" id=\"decisions\"></div></div>\n  </div>\n</section>\n<section id=\"panel-moteur\" class=\"panel\">\n  <div class=\"panel-top\"><div><h1>Moteur de Contraintes</h1><p class=\"tagline\">La durée d'intervention dépend du mix — calculée sur vos cadences réelles</p></div></div>\n  <div class=\"moteur-grid\">\n    <div class=\"card\"><div class=\"card-head\"><h2>Règle de durée</h2></div><div class=\"duration-engine\">\n      <div class=\"de-formula\"><div class=\"de-title\">Charge réelle d'un logement (jours-équipe BBNE, onglet « Cadence »)</div><div class=\"de-eq\"><span class=\"base\">Travaux BBNE</span><span class=\"op\">+</span><span class=\"add\">Menuiseries</span><span class=\"op\">+</span><span class=\"add\">Portes</span><span class=\"op\">=</span><span class=\"result\">Charge réelle</span></div></div>\n      <div class=\"de-table\" id=\"de-rows\"></div></div><p class=\"engine-note\" id=\"engine-note\"></p></div>\n    <div class=\"card\"><div class=\"card-head\"><h2>Simulateur de charge hebdomadaire</h2></div><div class=\"sim-controls\">\n      <div class=\"sim-group\"><label>Logements démarrés / semaine</label><input type=\"range\" id=\"sim-vte\" min=\"0\" max=\"25\" value=\"8\"><span id=\"sim-vte-val\" class=\"sim-val\">8</span></div>\n      <div class=\"sim-group\"><label>% Haut mix (Menuiserie + Porte)</label><input type=\"range\" id=\"sim-mix\" min=\"0\" max=\"100\" value=\"50\"><span id=\"sim-mix-val\" class=\"sim-val\">50 %</span></div>\n      <div class=\"sim-result\"><div class=\"sr-label\">Charge réelle estimée</div><div class=\"sr-value\" id=\"sim-result\">—</div><div class=\"sr-sub\" id=\"sim-sub\"></div></div></div></div>\n  </div>\n</section>\n<section id=\"panel-priorisation\" class=\"panel\">\n  <div class=\"panel-top\"><div><h1>Priorisation</h1><p class=\"tagline\">Délai d'abord (zéro pénalité), puis valeur du panier, mix et ancienneté</p></div></div>\n  <div class=\"prio-layout\">\n    <div class=\"card\"><div class=\"card-head\"><h2>File de priorité intelligente</h2><span class=\"subtle\" id=\"prio-count\"></span></div><div style=\"overflow-x:auto\"><table class=\"prio-table\"><thead><tr><th>#</th><th>Logement</th><th>Marge</th><th>Bouquet</th><th>Mix</th><th>État</th><th>Score</th><th>Recommandation</th></tr></thead><tbody id=\"prio-body\"></tbody></table></div></div>\n    <div class=\"card\"><div class=\"card-head\"><h2>Règles de scoring</h2></div><div class=\"score-rules\">\n      <div class=\"srule\"><div class=\"srule-title\">1 · Urgence délai (poids fort)</div><div class=\"srule-desc\">Jours restants avant la limite VTS calculée par l'appli (scénario + amiante). Hors délai = en tête.</div></div>\n      <div class=\"srule\"><div class=\"srule-title\">2 · Valeur du panier</div><div class=\"srule-desc\">Montant du bon de commande (ou nombre de prestations si pas de commande).</div></div>\n      <div class=\"srule\"><div class=\"srule-title\">3 · Bonus Haut Mix</div><div class=\"srule-desc\">+40 % si menuiseries + porte : plus long, à lancer tôt.</div></div>\n      <div class=\"srule\"><div class=\"srule-title\">4 · Ancienneté de VTE</div><div class=\"srule-desc\">Les VTE anciennes sans VTS remontent.</div></div>\n      <div class=\"srule\"><div class=\"srule-title\">Touchez une ligne</div><div class=\"srule-desc\">pour ouvrir la fiche du logement.</div></div></div></div>\n  </div>\n</section>\n<section id=\"panel-scenarios\" class=\"panel\">\n  <div class=\"panel-top\"><div><h1>Simulateur de Scénarios</h1><p class=\"tagline\">Recalculés par le moteur de planification sur vos vraies données</p></div></div>\n  <div class=\"scenarios-grid\" id=\"sc-grid\"></div>\n  <div class=\"card scenario-detail\"><div class=\"card-head\"><h2>Projection : VTS possibles par semaine (8 semaines)</h2></div><div id=\"scenario-content\"></div><div id=\"scenario-chart\" class=\"scenario-chart\"></div></div>\n</section>\n<section id=\"panel-anticipation\" class=\"panel\">\n  <div class=\"panel-top\"><div><h1>Anticipation</h1><p class=\"tagline\">Voir la charge avant qu'elle n'arrive</p></div></div>\n  <div class=\"anticipation-grid\">\n    <div class=\"card wide\"><div class=\"card-head\"><h2>VTE par semaine : 6 dernières + 8 projetées (*)</h2><span class=\"subtle\" id=\"proj-sub\"></span></div><div class=\"projection-chart\" id=\"projection-chart\"></div></div>\n    <div class=\"card\"><div class=\"card-head\"><h2>Alertes anticipées</h2></div><div class=\"early-warnings\" id=\"early-warnings\"></div></div>\n    <div class=\"card\"><div class=\"card-head\"><h2>Actions recommandées</h2></div><div class=\"actions-list\" id=\"actions-list\"></div></div>\n  </div>\n</section>\n<section id=\"panel-equipes\" class=\"panel\">\n  <div class=\"panel-top\"><div><h1>Équipes & Capacité Réelle</h1><p class=\"tagline\">Occupation sur les 4 prochaines semaines · moteur de planification</p></div></div>\n  <div class=\"equipes-grid\" id=\"equipes-grid\"></div>\n</section>\n<section id=\"panel-flux\" class=\"panel\">\n  <div class=\"panel-top\"><div><h1>Flux & Contraintes</h1><p class=\"tagline\">Matrice Volume × Mix · semaines réelles depuis le début du chantier</p></div></div>\n  <div class=\"flux-layout\">\n    <div class=\"card\"><div class=\"card-head\"><h2>Matrice de Contrainte</h2></div><div class=\"constraint-matrix\" id=\"cm\"></div><p class=\"matrix-note\" id=\"matrix-note\"></p></div>\n    <div class=\"card\"><div class=\"card-head\"><h2>Évolution du haut mix par mois</h2></div><div class=\"predictive-list\" id=\"mix-evo\"></div>\n      <div class=\"prio-rules\" style=\"margin-top:14px\"><div class=\"rule\"><div class=\"rule-num\">1</div><div><strong>Délai d'abord</strong><p>Zéro pénalité : la date limite décide de l'ordre.</p></div></div><div class=\"rule\"><div class=\"rule-num\">2</div><div><strong>Continuité de flux</strong><p>Éviter les semaines à zéro : VTE et diags réguliers.</p></div></div><div class=\"rule\"><div class=\"rule-num\">3</div><div><strong>Conversion VTS</strong><p>Travaux finis sans VTS = valeur bloquée.</p></div></div><div class=\"rule\"><div class=\"rule-num\">4</div><div><strong>Capacité réelle</strong><p>Le mix allonge les interventions : la menuiserie devient le goulot.</p></div></div></div></div>\n  </div>\n</section>\n</main>\n<footer style=\"padding:14px 24px;color:var(--muted);font-size:11px;border-top:1px solid var(--border)\">Évolud OS · données réelles de l'appli Évolud (planning Excel synchronisé, VTE, VTS, bons de commande, moteur de planification) · conçu et développé par Saïd OUFQIR</footer>\n</div>\n", DOCJS = "/* contenu du document Évolud OS (rendu dans l'iframe) — données réelles passées par l'appli dans window.D */\n(function () {\nvar D = window.D, $ = function (id) { return document.getElementById(id); };\nvar esc = function (s) { return String(s == null ? '' : s).replace(/[&<>\"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]; }); };\nvar nf = function (x, d) { return Number(x || 0).toLocaleString('fr-FR', { maximumFractionDigits: d == null ? 0 : d, minimumFractionDigits: d || 0 }); };\nvar sg = function (x, d) { return (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x), d); };\nvar ouvrir = function (h) { try { parent.location.hash = h; } catch (e) { } };\nfunction nav() {\n  [].forEach.call(document.querySelectorAll('.m-nav'), function (b) { b.onclick = function () {\n    [].forEach.call(document.querySelectorAll('.m-nav'), function (x) { x.classList.remove('active'); }); [].forEach.call(document.querySelectorAll('.panel'), function (p) { p.classList.remove('active'); });\n    b.classList.add('active'); var p = $('panel-' + b.dataset.panel); if (p) p.classList.add('active'); try { parent.EvoludOS.taille(); parent.scrollTo(0, 0); } catch (e) { } }; });\n}\nfunction header() {\n  $('live').textContent = 'LIVE · ' + D.date; var r = $('risk-level'); r.textContent = D.risque.l; r.className = 'level ' + D.risque.c;\n  $('tm').innerHTML = [[sg(D.k.pente, 2), D.k.pente < -0.1 ? 'neg' : D.k.pente > 0.1 ? 'pos' : '', 'Tendance VTE/sem (8 sem.)'], [nf(D.k.vte), '', 'VTE cumulées'], [nf(D.k.vts), D.k.vts / Math.max(1, D.k.vte) < .35 ? 'warn' : '', 'VTS cumulées'],\n    [sg(D.k.dMen) + '/' + sg(D.k.dPor), D.k.dMen > 0 ? 'pos' : '', 'Mix pts menuis./portes (2e moitié)']].map(function (x) { return '<div class=\"tm\"><span class=\"tm-val ' + x[1] + '\">' + x[0] + '</span><span class=\"tm-lab\">' + x[2] + '</span></div>'; }).join('');\n}\nfunction signaux() {\n  $('signals').innerHTML = D.signaux.map(function (s) { return '<div class=\"signal ' + s.type + '\"><div class=\"sig-icon\">' + s.icon + '</div><div class=\"sig-body\"><div class=\"sig-title\">' + esc(s.title) + '</div><div class=\"sig-desc\">' + esc(s.desc) + '</div><div class=\"sig-action\">Action : ' + esc(s.action) + '</div></div><div class=\"sig-score\">' + s.score + '</div></div>'; }).join('');\n  $('decisions').innerHTML = D.decisions.map(function (d, i) { return '<div class=\"decision\"><div class=\"dec-rank\">' + (i < 9 ? '0' : '') + (i + 1) + '</div><div class=\"dec-content\"><strong>' + esc(d.title) + '</strong><p>' + esc(d.body) + '</p></div><div class=\"dec-impact ' + d.impact + '\">' + (d.impact === 'high' ? 'IMPACT ÉLEVÉ' : d.impact === 'med' ? 'IMPACT MOYEN' : 'IMPACT FAIBLE') + '</div></div>'; }).join('');\n  $('pred-sub').textContent = D.pred[0].w + ' → ' + D.pred[D.pred.length - 1].w;\n  $('predictive-list').innerHTML = D.pred.map(function (p) { var cls = p.tce < .5 ? 'low' : p.tce < .8 ? 'warn' : ''; return '<div class=\"pred-row\"><span class=\"pred-week\">' + p.w + '</span><div class=\"pred-bar\"><div class=\"fill ' + cls + '\" style=\"width:' + Math.round(Math.min(1, p.tce) * 100) + '%\"></div></div><span class=\"pred-val\">' + Math.round(p.tce * 100) + ' % · ~' + nf(p.vte, 1) + ' VTE</span></div>'; }).join('');\n  $('pred-note').textContent = D.predNote;\n}\nfunction moteur() {\n  $('de-rows').innerHTML = '<div class=\"de-row head\"><div>Profil</div><div>Logements</div><div>Jours BBNE</div><div>Coefficient</div><div>Impact</div></div>' + D.profils.map(function (p) {\n    var im = p.coef <= 1.05 ? ['ok', 'Standard'] : p.coef < 1.5 ? ['warn', '+' + Math.round((p.coef - 1) * 100) + ' %'] : ['crit', '+' + Math.round((p.coef - 1) * 100) + ' %'];\n    return '<div class=\"de-row' + (p.k === 'haut' ? ' highlight' : '') + '\"><div>' + p.l + '</div><div class=\"mono\">' + p.n + '</div><div class=\"mono\">' + nf(p.j, 2) + ' j</div><div class=\"mono\">' + nf(p.coef, 2) + '×</div><div class=\"' + im[0] + '\">' + im[1] + '</div></div>'; }).join('');\n  $('engine-note').textContent = D.moteurNote;\n  var v = $('sim-vte'), m = $('sim-mix'); v.value = Math.round(D.sim.vte); m.value = Math.round(D.sim.mix);\n  var up = function () { var n = +v.value, x = +m.value / 100; $('sim-vte-val').textContent = n; $('sim-mix-val').textContent = Math.round(x * 100) + ' %';\n    var j = n * ((1 - x) * D.sim.jSimple + x * D.sim.jHaut), cap = D.sim.cap, occ = j / cap;\n    $('sim-result').textContent = nf(j, 1) + ' j-équipe / sem.'; $('sim-sub').innerHTML = 'Capacité BBNE : ' + nf(cap, 0) + ' j-équipe / sem. → <b style=\"color:' + (occ > 1 ? 'var(--red)' : occ > .8 ? 'var(--amber)' : 'var(--green)') + '\">occupation ' + Math.round(occ * 100) + ' %</b>' + (occ > 1 ? ' · il manque ' + nf(j - cap, 1) + ' j/sem.' : '') + '<br>Volume seul (sans le mix) : ' + nf(n * D.sim.jSimple, 1) + ' j → sous-estimation de ' + Math.round((j / Math.max(.01, n * D.sim.jSimple) - 1) * 100) + ' %'; };\n  v.oninput = m.oninput = up; up();\n}\nfunction prio() {\n  $('prio-body').innerHTML = D.prio.map(function (l, i) { return '<tr data-ug=\"' + l.ug + '\" style=\"cursor:pointer\"><td style=\"font-family:var(--mono);color:var(--muted)\">' + (i + 1) + '</td><td><strong>' + esc(l.a) + '</strong><div style=\"font-size:11px;color:var(--muted)\">UG ' + l.ug + ' · ' + esc(l.v) + '</div></td>' +\n    '<td style=\"font-family:var(--mono);color:' + (l.marge < 0 ? 'var(--red)' : l.marge < 15 ? 'var(--amber)' : 'var(--text)') + '\">' + (l.lim ? (l.marge < 0 ? '−' + Math.abs(l.marge) : l.marge) + ' j' : '—') + '</td><td style=\"font-family:var(--mono)\">' + (l.eur ? nf(l.eur) + ' €' : l.np + ' prest.') + '</td><td>' + l.mix + '</td><td>' + esc(l.etat) + '</td><td class=\"prio-score\">' + nf(l.score, 0) + '</td><td class=\"prio-rec\">' + esc(l.rec) + '</td></tr>'; }).join('');\n  [].forEach.call(document.querySelectorAll('#prio-body tr'), function (tr) { tr.onclick = function () { ouvrir('#/logement/' + tr.dataset.ug); }; });\n  $('prio-count').textContent = D.prioTot + ' logements ouverts · top ' + D.prio.length;\n}\nfunction scenarios() {\n  $('sc-grid').innerHTML = D.scen.map(function (s, i) { return '<div class=\"scenario-card' + (s.reco ? ' recommended' : '') + '\" data-i=\"' + i + '\"><div class=\"sc-head\"><div class=\"sc-name\">' + esc(s.nom) + '</div><div class=\"sc-tag' + (s.reco ? ' reco' : '') + '\">' + esc(s.tag) + '</div></div><div class=\"sc-body\"><p>' + esc(s.desc) + '</p><div class=\"sc-metrics\">' +\n    '<div><span class=\"sm-val ' + (s.dj > 0 ? 'pos' : s.dj < 0 ? 'neg' : '') + '\">' + esc(s.fin) + '</span> fin projetée' + (s.dj ? ' (' + (s.dj > 0 ? '−' : '+') + Math.abs(s.dj) + ' j)' : '') + '</div><div><span class=\"sm-val ' + (s.ret ? 'neg' : 'pos') + '\">' + s.ret + '</span> logements hors délai</div><div><span class=\"sm-val\">' + nf(s.vts8) + '</span> VTS possibles sur 8 sem.</div></div></div></div>'; }).join('');\n  var montrer = function (i) { var s = D.scen[i]; [].forEach.call(document.querySelectorAll('.scenario-card'), function (c) { c.classList.toggle('active', +c.dataset.i === i); });\n    $('scenario-content').innerHTML = '<p><strong>' + esc(s.nom) + '</strong> — ' + esc(s.desc) + '</p><ul style=\"margin:10px 0 0 18px;color:var(--muted);font-size:13.5px;line-height:1.6\">' + s.pts.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';\n    var mx = Math.max(4, Math.max.apply(null, D.scen.map(function (z) { return Math.max.apply(null, z.serie); })));\n    $('scenario-chart').innerHTML = s.serie.map(function (v, k) { return '<div class=\"sc-bar\"><span class=\"sc-num\">' + v + '</span><div class=\"sc-fill ' + (i === 0 ? 'warn' : 'pos') + '\" style=\"height:' + Math.round(v / mx * 100) + '%\"></div><span class=\"sc-lab\">' + D.sem8[k] + '</span></div>'; }).join('');\n    try { parent.EvoludOS.taille(); } catch (e) { } };\n  [].forEach.call(document.querySelectorAll('.scenario-card'), function (c) { c.onclick = function () { montrer(+c.dataset.i); }; });\n  montrer(Math.max(0, D.scen.findIndex(function (s) { return s.reco; })));\n}\nfunction anticipation() {\n  $('proj-sub').textContent = 'Tendance réelle ' + sg(D.k.pente, 2) + ' VTE / semaine';\n  var mx = Math.max(4, Math.max.apply(null, D.proj.map(function (p) { return p.v; })) * 1.2);\n  $('projection-chart').innerHTML = D.proj.map(function (p) { var cls = p.passe ? '' : p.v < D.k.cible * .6 ? 'low' : p.v < D.k.cible ? 'warn' : ''; return '<div class=\"proj-bar\"' + (p.passe ? ' style=\"opacity:.55\"' : '') + '><span class=\"proj-val\">' + nf(p.v, p.passe ? 0 : 1) + '</span><div class=\"proj-fill ' + cls + '\" style=\"height:' + Math.round(p.v / mx * 100) + '%\"></div><span class=\"proj-label\">' + p.w + (p.passe ? '' : '*') + '</span></div>'; }).join('');\n  $('early-warnings').innerHTML = D.alertes.length ? D.alertes.map(function (x) { return '<div class=\"ew\"><span class=\"ew-week\">' + esc(x.w) + '</span><span class=\"ew-msg\">' + esc(x.m) + '</span></div>'; }).join('') : '<div class=\"ew\"><span class=\"ew-week\">OK</span><span class=\"ew-msg\">Aucune alerte sur les 8 prochaines semaines.</span></div>';\n  $('actions-list').innerHTML = D.actions.map(function (a, i) { return '<div class=\"action-item\"><div class=\"action-num\">' + (i + 1) + '</div><div class=\"action-body\"><strong>' + esc(a.t) + '</strong><p>' + esc(a.b) + '</p></div></div>'; }).join('');\n}\nfunction equipes() {\n  $('equipes-grid').innerHTML = D.equipes.map(function (t) { var cls = 'ok', col = 'var(--green)'; if (t.load >= 90) { cls = 'high'; col = 'var(--red)'; } else if (t.load >= 70) { cls = 'med'; col = 'var(--amber)'; } else if (t.load < 50) { col = 'var(--blue)'; }\n    return '<div class=\"equipe-card\"><div class=\"eq-head\"><span class=\"eq-name\">' + esc(t.name) + '</span><span class=\"eq-load ' + cls + '\">' + t.load + '%</span></div><div class=\"eq-meta\">' + esc(t.meta) + '</div><div class=\"eq-bar\"><div class=\"fill\" style=\"width:' + Math.min(100, t.load) + '%;background:' + col + '\"></div></div><div class=\"eq-insight\">' + esc(t.insight) + '</div></div>'; }).join('');\n}\nfunction flux() {\n  var V = ['haut', 'moyen', 'faible'], M = ['faible', 'moyen', 'haut'], LAB = { haut: 'Volume élevé', moyen: 'Volume moyen', faible: 'Volume faible' };\n  var TX = { haut: { faible: ['low', 'Charge simple'], moyen: ['med', 'Coordination'], haut: ['high', 'Zone critique'] }, moyen: { faible: ['low', 'Standard'], moyen: ['med', 'Attention'], haut: ['high', 'Surcharge risque'] }, faible: { faible: ['low', 'Sous-charge'], moyen: ['low', 'Sous-charge'], haut: ['med', 'Opportunité'] } };\n  $('cm').innerHTML = '<div class=\"cm-header\"><div></div><div>Faible mix<br><small>&lt; ' + D.flux.s1 + ' %</small></div><div>Mix moyen</div><div>Haut mix<br><small>(Menu+Porte) &gt; ' + D.flux.s2 + ' %</small></div></div>' + V.map(function (v) { return '<div class=\"cm-row\"><div class=\"cm-label\">' + LAB[v] + '<br><small style=\"color:var(--muted)\">' + D.flux.lv[v] + '</small></div>' + M.map(function (m) { var t = TX[v][m], n = D.flux.c[v + '|' + m] || 0, cur = D.flux.cur === v + '|' + m;\n    return '<div class=\"cm-cell ' + t[0] + '\"' + (cur ? ' style=\"outline:2px solid var(--gold);outline-offset:-2px\"' : '') + '>' + t[1] + '<br><b style=\"font-family:var(--mono)\">' + n + ' sem.</b>' + (cur ? '<br><small>◉ semaine en cours</small>' : '') + '</div>'; }).join('') + '</div>'; }).join('');\n  $('matrix-note').textContent = D.flux.note;\n  $('mix-evo').innerHTML = D.mixSerie.map(function (x) { return '<div class=\"pred-row\"><span class=\"pred-week\">' + x.w + '</span><div class=\"pred-bar\"><div class=\"fill\" style=\"width:' + x.h + '%;background:var(--gold)\"></div></div><span class=\"pred-val\">' + x.h + ' % haut mix · ' + x.n + ' VTE</span></div>'; }).join('');\n}\ndocument.addEventListener('DOMContentLoaded', function () {\n  nav(); header(); signaux(); moteur(); prio(); scenarios(); anticipation(); equipes(); flux();\n  $('btn-export').onclick = function () { window.print(); };\n  $('btn-plan').onclick = function () { ouvrir('#/planification'); };\n  try { parent.EvoludOS.taille(); } catch (e) { }\n});\n})();\n";
var pad = function (n) { return (n < 10 ? '0' : '') + n; };
var iso = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
var D0 = function (s) { var p = String(s).slice(0, 10).split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 12); };
var MS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
var fd = function (s) { if (!s) return '—'; var d = D0(s); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1); };
var fdy = function (s) { if (!s) return '—'; var d = D0(s); return d.getDate() + ' ' + MS[d.getMonth()] + ' ' + d.getFullYear(); };
var fda = function (s) { if (!s) return '—'; var d = D0(s); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + String(d.getFullYear()).slice(2); };
function lundi(s) { var d = D0(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); }
function semN(s) { var x = D0(s); x.setDate(x.getDate() + 3 - ((x.getDay() + 6) % 7)); var y = new Date(x.getFullYear(), 0, 4, 12); return 1 + Math.round(((x - y) / 864e5 - 3 + ((y.getDay() + 6) % 7)) / 7); }
var nzs = function (s) { return String(s || '').toUpperCase().trim(); };
var clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); };
function pente(Y) { var n = Y.length; if (n < 2) return 0; var mx = (n - 1) / 2, my = Y.reduce(function (a, b) { return a + b; }, 0) / n, num = 0, den = 0; Y.forEach(function (y, i) { num += (i - mx) * (y - my); den += (i - mx) * (i - mx); }); return den ? num / den : 0; }

function calcul() {
  var td = iso(new Date()), P2 = window.EvoludPlan2, R = P2 ? P2.plan() : null, C = R ? R.C : { tce: 2, men: 1, vmcCap: 3, soufCap: 3, mextCap: 2, diagSem: 8, vteSem: 5 };
  var cad = P2 ? P2.cad : function () { return .25; }, fam = P2 ? P2.fam : function () { return 'bbne'; };
  var X = typeof XLD !== 'undefined' ? XLD : (window.EVO_XLD || {});
  var G = []; try { G = window.EvoludGraphes ? EvoludGraphes.donnees().L : []; } catch (e) { }
  var EUR = {}; G.forEach(function (o) { if (o.m) EUR[o.ug] = o.m; });
  var PR = function (ug, o) { var s = {}; ((o && o.pr) || []).forEach(function (p) { s[p] = 1; }); var d = (X.D || {})[ug], k = (X.K || {})[ug], n = (X.N || {})[ug];
    if (d) (d[2] || []).forEach(function (p) { s[p] = 1; }); if (k) (k[0] || []).concat(k[1] || []).forEach(function (p) { s[p] = 1; }); if (n) (n[4] || []).concat(n[5] || []).forEach(function (p) { s[p] = 1; }); return Object.keys(s); };
  var isMen = function (P) { return P.some(function (p) { return nzs(p) === 'MEXT'; }); }, isPor = function (P) { return P.some(function (p) { return /^(PE|PORTE BS|PORTE FENETRE)$/.test(nzs(p)); }); };
  var jB = function (P) { return P.reduce(function (a, p) { var f = fam(p); return a + (f === 'bbne' || f === 'men' ? cad(p) : 0); }, 0); };
  /* ---- séries hebdomadaires réelles ---- */
  var W = {}, info = {};
  G.forEach(function (o) { if (o.vte && o.vte <= td) { var w = lundi(o.vte), P = PR(o.ug, o), m = isMen(P), p = isPor(P); (W[w] = W[w] || { vte: 0, vts: 0, men: 0, por: 0, haut: 0, np: 0 }); W[w].vte++; if (P.length) { W[w].np++; if (m) W[w].men++; if (p) W[w].por++; if (m && p) W[w].haut++; } info[o.ug] = { P: P, m: m, p: p }; }
    if (o.vts && o.vts <= td) { var w2 = lundi(o.vts); (W[w2] = W[w2] || { vte: 0, vts: 0, men: 0, por: 0, haut: 0, np: 0 }); W[w2].vts++; } });
  var ks = Object.keys(W).sort(), first = ks[0] || lundi(td), cur = lundi(td), weeks = [];
  for (var w = first; w <= cur; w = iso(new Date(D0(w).getTime() + 7 * 864e5))) weeks.push(Object.assign({ w: w, s: 'S' + semN(w) }, W[w] || { vte: 0, vts: 0, men: 0, por: 0, haut: 0, np: 0 }));
  var comp = weeks.filter(function (x) { return x.w < cur; }), last8 = comp.slice(-8), sl = pente(last8.map(function (x) { return x.vte; })), moy8 = last8.reduce(function (a, x) { return a + x.vte; }, 0) / Math.max(1, last8.length);
  var totVte = G.filter(function (o) { return o.vte && o.vte <= td; }).length, totVts = G.filter(function (o) { return o.vts && o.vts <= td; }).length;
  var half = Math.floor(comp.length / 2), A = comp.slice(0, half), B = comp.slice(half), pc = function (L, k) { var n = L.reduce(function (a, x) { return a + x.np; }, 0); return n ? L.reduce(function (a, x) { return a + x[k]; }, 0) / n * 100 : 0; };
  var men1 = pc(A, 'men'), men2 = pc(B, 'men'), por1 = pc(A, 'por'), por2 = pc(B, 'por'), haut2 = pc(B, 'haut');
  var pic = comp.reduce(function (m, x) { return x.vte > m.vte ? x : m; }, { vte: 0, s: '—' });
  var vides = comp.slice(-16).filter(function (x) { return !x.vte; }).length;
  /* ---- profils de charge (cadences réelles) ---- */
  var PF = { simple: [], menu: [], porte: [], haut: [] };
  Object.keys(info).forEach(function (ug) { var i = info[ug]; if (!i.P.length) return; PF[i.m && i.p ? 'haut' : i.m ? 'menu' : i.p ? 'porte' : 'simple'].push(jB(i.P)); });
  var avg = function (L) { return L.length ? L.reduce(function (a, b) { return a + b; }, 0) / L.length : 0; }, jS = avg(PF.simple) || 1;
  var profils = [['simple', 'Simple'], ['menu', 'Menuiseries ext. seules'], ['porte', 'Porte seule'], ['haut', 'Haut mix (Menu + Porte)']].map(function (x) { var j = avg(PF[x[0]]); return { k: x[0], l: x[1], n: PF[x[0]].length, j: j, coef: j / jS }; });
  var jH = avg(PF.haut) || jS * 1.5, nTot = Object.keys(info).filter(function (u) { return info[u].P.length; }).length;
  var cible = Math.max(1, Math.round(C.tce * 5 * .9 / Math.max(.5, avg([].concat(PF.simple, PF.menu, PF.porte, PF.haut).map(function (x) { return x; })) || 1.5)));   // logements / sem. pour remplir les équipes BBNE
  /* ---- planification ---- */
  var J = R ? R.J : [], n = R ? R.n : {}, ret = R ? R.retardReel : [], fin = R ? R.fin : td;
  var lim7 = J.filter(function (j) { return j.lim && j.lim >= td && j.lim <= iso(new Date(Date.now() + 7 * 864e5)) && !j.projete; }).length;
  var charge = R ? R.charge : [], sousW = charge.slice(0, 8).filter(function (c) { return c.tce < .6; });
  var alt = function (cfg) { try { return P2.moteur(cfg); } catch (e) { return null; } };
  /* ---- signaux ---- */
  var S = [];
  S.push(sl < -.15 ? { type: 'critical', icon: '↓', title: 'Déclin des VTE', score: Math.round(clamp(60 + -sl * 60 + (moy8 < cible ? 12 : 0), 0, 99)) } : sl < 0 ? { type: 'warning', icon: '↘', title: 'VTE en légère baisse', score: Math.round(clamp(50 + -sl * 60, 0, 99)) } : sl > .15 ? { type: 'positive', icon: '↑', title: 'VTE en hausse', score: Math.round(clamp(55 + sl * 40, 0, 99)) } : { type: 'info', icon: '→', title: 'VTE stables', score: 50 });
  S[0].desc = 'Pente ' + (sl >= 0 ? '+' : '−') + Math.abs(sl).toFixed(2).replace('.', ',') + ' VTE/sem. sur 8 semaines · moyenne ' + moy8.toFixed(1).replace('.', ',') + '/sem. · pic ' + pic.s + ' (' + pic.vte + '). Cible pour remplir ' + C.tce + ' équipes : ~' + cible + '/sem.';
  S[0].action = moy8 < cible ? 'Relancer les prises de RDV VTE : viser ' + cible + '/sem.' : 'Maintenir le rythme des VTE';
  var aRec = (n.recep || 0) + (n.vts || 0), ratio = totVts / Math.max(1, totVte);
  S.push({ type: ratio < .35 ? 'warning' : 'info', icon: '!', title: ratio < .35 ? 'VTS structurellement faibles' : 'Conversion VTS', score: Math.round(clamp(45 + (0.5 - ratio) * 80 + aRec / 3, 0, 99)), desc: totVts + ' VTS pour ' + totVte + ' VTE (' + Math.round(ratio * 100) + ' %). ' + aRec + ' logement(s) ont fini leurs travaux sans VTS.', action: aRec ? 'Déclencher les VTS des ' + aRec + ' logements terminés' : 'Suivre la conversion VTE → VTS' });
  if (men2 - men1 > 8 || por2 - por1 > 8) S.push({ type: 'positive', icon: '↑', title: 'Densification du panier', score: Math.round(clamp(60 + (men2 - men1 + por2 - por1) / 2, 0, 99)), desc: 'Menuiseries ' + Math.round(men1) + ' % → ' + Math.round(men2) + ' % · Portes ' + Math.round(por1) + ' % → ' + Math.round(por2) + ' % (2e moitié du chantier). Le chantier a changé de nature.', action: 'Adapter les durées et la capacité menuiserie' });
  if (R && R.goulot === 'men') { var a1 = alt(Object.assign({}, C, { men: C.men + 1 })); S.push({ type: 'critical', icon: '⧗', title: 'Goulot : menuiserie', score: 88, desc: 'Équipes BBNE finies le ' + fda(R.WD[R.finTce]) + ', menuiserie le ' + fda(R.WD[R.finMen]) + '. File d\'attente max : ' + Math.max.apply(null, R.fileMen.map(function (x) { return x.n; })) + ' logements soufflés en attente de pose.', action: a1 ? '+1 équipe menuiserie : fin le ' + fda(a1.fin) + ' au lieu du ' + fda(fin) : '+1 équipe menuiserie' }); }
  if (R && R.goulot === 'tce') S.push({ type: 'critical', icon: '⧗', title: 'Goulot : équipes BBNE', score: 84, desc: 'Les équipes BBNE finissent après la menuiserie.', action: '+1 équipe BBNE ou lisser les démarrages' });
  if (ret.length) S.push({ type: 'critical', icon: '€', title: 'Logements hors délai', score: Math.round(clamp(70 + ret.length / 3, 0, 99)), desc: ret.length + ' logement(s) réels finiraient après leur limite VTS (pénalités).' + (lim7 ? ' ' + lim7 + ' atteignent leur limite dans les 7 jours.' : ''), action: 'Traiter la file « Priorisation » par marge croissante' });
  if (n.diag) S.push({ type: 'warning', icon: '☢', title: 'Diags en attente', score: Math.round(clamp(50 + n.diag / 5, 0, 95)), desc: n.diag + ' logement(s) bloqués en attente de diag amiante. Rythme réglé : ' + C.diagSem + ' reçus / semaine.', action: 'Relancer les diagnostiqueurs : ≥ ' + Math.ceil(C.tce * 5 / 1.3) + ' diags conformes / sem.' });
  if (vides) S.push({ type: 'info', icon: '◇', title: 'Semaines creuses', score: Math.round(clamp(45 + vides * 5, 0, 90)), desc: vides + ' semaine(s) sans VTE sur les 16 dernières. Rupture de flux pour les équipes.', action: 'Lisser : planifier les VTE 2 semaines à l\'avance' });
  if (sousW.length) S.push({ type: 'warning', icon: '▁', title: 'Sous-charge BBNE à venir', score: Math.round(clamp(55 + sousW.length * 5, 0, 95)), desc: sousW.length + ' semaine(s) sur 8 à moins de 60 % de charge (dès S' + semN(sousW[0].d) + ').', action: 'Rendre des logements « prêts » : diags + VTE' });
  S.sort(function (a, b) { return b.score - a.score; });
  var dec = S.filter(function (s) { return s.type !== 'positive' && s.type !== 'info'; }).slice(0, 4).map(function (s) { return { title: s.action, body: s.title + ' — ' + s.desc.split('. ')[0] + '.', impact: s.score >= 75 ? 'high' : s.score >= 55 ? 'med' : 'low' }; });
  if (dec.length < 4) S.filter(function (s) { return s.type === 'positive' || s.type === 'info'; }).slice(0, 4 - dec.length).forEach(function (s) { dec.push({ title: s.action, body: s.title + ' — ' + s.desc.split('. ')[0] + '.', impact: s.score >= 75 ? 'high' : 'med' }); });
  /* ---- prédiction 7 semaines ---- */
  var pred = charge.slice(0, 7).map(function (c, i) { return { w: 'S' + semN(c.d), tce: c.tce, vte: Math.max(0, moy8 + sl * (i + 1)) }; });
  if (!pred.length) pred = [{ w: 'S' + semN(td), tce: 0, vte: moy8 }];
  var predNote = sousW.length ? 'Sous-charge des équipes BBNE prévue en S' + semN(sousW[0].d) + ' (' + Math.round(sousW[0].tce * 100) + ' %) : il manque des logements prêts.' : 'Équipes BBNE chargées à plus de 60 % sur les 7 prochaines semaines.';
  /* ---- priorisation ---- */
  var LB = { pret: 'Prêt', diag: 'Attente diag', bloque: 'Bloqué', recep: 'Travaux finis', sansvte: 'VTE à faire' };
  var O = J.filter(function (j) { return j.cat !== 'sansvte'; }).map(function (j) { var l = j.l, marge = j.lim ? Math.round((D0(j.lim) - D0(td)) / 864e5) : null, i = info[j.ug] || { P: l.todo, m: false, p: false }, eur = EUR[j.ug] || 0, haut = i.m && i.p;
    var u = marge == null ? 10 : clamp(80 - marge, 0, 160), v = eur ? Math.min(30, eur / 400) : (i.P.length || l.todo.length) * 2, age = l.vte ? clamp((D0(td) - D0(l.vte)) / 864e5 / 14, 0, 15) : 0;
    var rec = j.cat === 'recep' ? 'Déclencher la VTS' : j.cat === 'diag' ? 'Relancer le diag amiante' : j.cat === 'bloque' ? 'Débloquer : ' + (l.bl || l.st || 'bloquant') : j.s >= 0 && R ? 'Démarrer le ' + fd(R.WD[j.s]) + (j.team ? ' · ' + j.team : '') : 'À planifier';
    if (marge != null && marge < 0) rec = '⚠ Hors délai · ' + rec;
    return { ug: j.ug, a: l.a || j.ug, v: l.v, lim: j.lim, marge: marge, eur: eur, np: i.P.length || l.todo.length, mix: haut ? 'Haut' : (i.m || i.p) ? 'Partiel' : 'Simple', etat: LB[j.cat] || j.cat, score: u + v * (haut ? 1.4 : 1) + age, rec: rec }; }).sort(function (a, b) { return b.score - a.score; });
  /* ---- scénarios (moteur réel) ---- */
  var sem8 = [], s8 = []; for (var k = 0; k < 8; k++) { var dd = iso(new Date(D0(lundi(td)).getTime() + (k + 1) * 7 * 864e5)); s8.push(dd); sem8.push('S' + semN(dd)); }
  var serie = function (Rx) { return s8.map(function (d0) { var d1 = iso(new Date(D0(d0).getTime() + 7 * 864e5)); return Rx ? Rx.J.filter(function (j) { return j.vtsDes >= d0 && j.vtsDes < d1; }).length : 0; }); };
  var occ4 = function (Rx) { return Rx ? Math.round(Rx.charge.slice(0, 4).reduce(function (a, c) { return a + c.tce; }, 0) / 4 * 100) : 0; };
  var SC = [['Scénario actuel', 'BASE', 'Moyens et rythmes actuels (' + C.tce + ' équipes BBNE, ' + C.men + ' menuiserie, ' + C.diagSem + ' diags/sem., ' + C.vteSem + ' VTE/sem.).', {}],
    ['+1 équipe menuiserie', 'LEVIER FORT', 'Ajouter une équipe menuiserie BBNE (ou un sous-traitant PE / portes).', { men: C.men + 1 }],
    ['Diags accélérés', 'DÉBLOCAGE', 'Recevoir ' + (C.diagSem + 6) + ' diags conformes / semaine au lieu de ' + C.diagSem + '.', { diagSem: C.diagSem + 6 }],
    ['Plan combiné', 'COMBO', '+1 menuiserie, diags à ' + (C.diagSem + 6) + '/sem. et VTE à ' + Math.max(C.vteSem, cible) + '/sem.', { men: C.men + 1, diagSem: C.diagSem + 6, vteSem: Math.max(C.vteSem, cible) }]];
  var base = R, scen = SC.map(function (x, i) { var Rx = i ? alt(Object.assign({}, C, x[3])) : base, se = serie(Rx), dj = Rx && base ? Math.round((D0(base.fin) - D0(Rx.fin)) / 864e5) : 0;
    return { nom: x[0], tag: x[1], desc: x[2], fin: Rx ? fda(Rx.fin) : '—', finL: Rx ? fdy(Rx.fin) : '—', dj: dj, ret: Rx ? Rx.retardReel.length : 0, serie: se, vts8: se.reduce(function (a, b) { return a + b; }, 0), occ: occ4(Rx), gl: Rx ? Rx.goulot : '',
      pts: Rx ? ['Fin projetée : ' + fdy(Rx.fin) + (dj ? ' (' + (dj > 0 ? dj + ' j plus tôt' : -dj + ' j plus tard') + ')' : ''), 'Logements réels hors délai : ' + Rx.retardReel.length, 'Goulot : ' + (Rx.goulot === 'men' ? 'menuiserie' : Rx.goulot === 'tce' ? 'équipes BBNE' : 'aucun (équilibré)'), 'Charge BBNE moyenne sur 4 semaines : ' + occ4(Rx) + ' %', 'VTS possibles sur 8 semaines : ' + se.reduce(function (a, b) { return a + b; }, 0)] : ['Moteur de planification indisponible'] }; });
  var best = scen.slice(1).reduce(function (b, s, i) { var sc = s.ret * 30 - s.dj; return !b || sc < b.sc ? { i: i + 1, sc: sc } : b; }, null); if (best) scen[best.i].reco = 1, scen[best.i].tag = 'RECOMMANDÉ';
  /* ---- anticipation ---- */
  var proj = comp.slice(-6).map(function (x) { return { w: x.s, v: x.vte, passe: 1 }; }).concat(s8.map(function (d, i) { return { w: 'S' + semN(d), v: Math.max(0, Math.round((moy8 + sl * (i + 1)) * 10) / 10) }; }));
  var al = []; sousW.forEach(function (c) { al.push({ w: 'S' + semN(c.d), m: 'Équipes BBNE chargées à ' + Math.round(c.tce * 100) + ' % : sous-charge' }); });
  if (R) { var fm = R.fileMen.slice(0, 8).reduce(function (m, x) { return x.n > m.n ? x : m; }, { n: 0 }); if (fm.n >= 5) al.push({ w: 'S' + semN(fm.d), m: fm.n + ' logements soufflés attendent la menuiserie' }); }
  if (lim7) al.push({ w: '7 j', m: lim7 + ' logement(s) atteignent leur limite VTS' });
  proj.filter(function (p) { return !p.passe && p.v < cible * .6; }).slice(0, 1).forEach(function (p) { al.push({ w: p.w, m: 'VTE projetées sous ' + Math.round(cible * .6) + '/sem. si la tendance continue' }); });
  (C.ferm || []).forEach(function (f) { if (f[1] >= td) al.push({ w: fd(f[0]), m: 'Fermeture du ' + fd(f[0]) + ' au ' + fd(f[1]) + ' : 0 intervention' }); });
  var actions = dec.slice(0, 4).map(function (d) { return { t: d.title, b: d.body }; });
  /* ---- équipes ---- */
  var EQ = [];
  if (R) { var occT = function (t) { var c = 0; for (var k2 = 0; k2 < 20 && k2 < R.H; k2++) if (R.busy[t][k2]) c++; return Math.round(c / 20 * 100); }, derT = function (t) { for (var k3 = R.H - 1; k3 >= 0; k3--) if (R.busy[t][k3]) return R.WD[k3]; return ''; };
    R.T.forEach(function (t) { var o = occT(t); EQ.push({ name: t + ' · BBNE', load: o, meta: 'Travaux BBNE : trappes, rampants, dégagement, GC, murs froids…', insight: (o < 50 ? 'Sous-utilisée : il manque des logements prêts (diags, VTE). ' : o >= 90 ? 'Saturée sur 4 semaines. ' : 'Charge correcte. ') + 'Dernière intervention planifiée : ' + fd(derT(t)) + '.' }); });
    R.M.forEach(function (t) { var o = occT(t); EQ.push({ name: t + ' · BBNE', load: o, meta: 'PE, portes BS, portes-fenêtres (après soufflage)', insight: (R.goulot === 'men' ? 'Goulot du chantier : ' : '') + 'dernière pose planifiée le ' + fd(derT(t)) + '.' }); });
    [['vmc', 'GDS · VMC', C.vmcCap], ['souf', 'ISOWECK · soufflage', C.soufCap], ['mext', 'GROSFILEX · MEXT', C.mextCap]].forEach(function (x) { var u = 0; for (var k4 = 0; k4 < 20 && k4 < R.H; k4++) u += R.cnt[x[0]][k4]; var o = Math.round(u / (x[2] * 20) * 100);
      EQ.push({ name: x[1], load: o, meta: 'Co-traitant · ' + x[2] + ' intervention(s) / jour', insight: u + ' intervention(s) prévue(s) sur 4 semaines.' + (o >= 90 ? ' Capacité à négocier.' : '') }); }); }
  /* ---- flux ---- */
  var lvl = function (v) { return v >= cible ? 'haut' : v >= cible * .6 ? 'moyen' : 'faible'; }, mlv = function (x) { var h = x.np ? x.haut / x.np * 100 : 0; return h > 60 ? 'haut' : h >= 30 ? 'moyen' : 'faible'; };
  var cnt = {}; comp.forEach(function (x) { if (!x.vte) return; var k5 = lvl(x.vte) + '|' + mlv(x); cnt[k5] = (cnt[k5] || 0) + 1; });
  var lastW = comp[comp.length - 1], curC = lastW && lastW.vte ? lvl(lastW.vte) + '|' + mlv(lastW) : '';
  var MO = {}; G.forEach(function (o) { if (!o.vte || o.vte > td || !info[o.ug] || !info[o.ug].P.length) return; var k6 = o.vte.slice(0, 7); (MO[k6] = MO[k6] || { n: 0, h: 0 }); MO[k6].n++; if (info[o.ug].m && info[o.ug].p) MO[k6].h++; });
  var mixSerie = Object.keys(MO).sort().slice(-9).map(function (k7) { return { w: MS[+k7.slice(5) - 1] + ' ' + k7.slice(2, 4), h: Math.round(MO[k7].h / MO[k7].n * 100), n: MO[k7].n }; });
  var hautW = comp.filter(function (x) { return x.vte && mlv(x) === 'haut'; }).length;
  /* ---- risque global ---- */
  var rs = (ret.length > 20 ? 2 : ret.length ? 1 : 0) + (R && R.goulot ? 1 : 0) + (sl < -.15 ? 1 : 0) + (sousW.length > 2 ? 1 : 0);
  return { date: new Date().toLocaleDateString('fr-FR') + ' ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }), risque: rs >= 3 ? { l: 'ÉLEVÉ', c: 'high' } : rs >= 1 ? { l: 'MOYEN', c: 'medium' } : { l: 'FAIBLE', c: 'low' },
    k: { pente: sl, vte: totVte, vts: totVts, dMen: Math.round(men2 - men1), dPor: Math.round(por2 - por1), cible: cible },
    signaux: S.slice(0, 6), decisions: dec, pred: pred, predNote: predNote, profils: profils,
    moteurNote: 'Sur ' + nTot + ' logements visités : ' + Math.round(haut2) + ' % en haut mix sur la 2e moitié du chantier. Les MEXT (GROSFILEX) n\'alourdissent pas BBNE mais rallongent le logement ; PE et portes BBNE ajoutent ~' + (Math.max(0, (avg(PF.porte) || jS) - jS)).toFixed(1).replace('.', ',') + ' j par logement à l\'équipe menuiserie. Planifier au volume seul sous-estime la charge.',
    sim: { vte: Math.max(1, Math.round(moy8)), mix: Math.round(haut2), jSimple: jS, jHaut: jH, cap: (C.tce + C.men) * 5 * .9 },
    prio: O.slice(0, 30), prioTot: O.length, scen: scen, sem8: sem8, proj: proj, alertes: al.slice(0, 6), actions: actions, equipes: EQ,
    flux: { c: cnt, cur: curC, s1: 30, s2: 60, lv: { haut: '≥ ' + cible + ' VTE/sem.', moyen: Math.ceil(cible * .6) + '–' + (cible - 1), faible: '< ' + Math.ceil(cible * .6) }, note: hautW + ' semaine(s) sur ' + comp.filter(function (x) { return x.vte; }).length + ' en haut mix (plus de 60 % de logements avec menuiseries + porte). La charge est devenue plus longue et plus multi-entreprises.' },
    mixSerie: mixSerie };
}
function doc(D) {
  return '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + CSS + '</style></head><body>' + BODY +
    '<script>window.D=' + JSON.stringify(D).replace(/</g, '\\u003c') + ';<\/script><script>' + DOCJS + '<\/script></body></html>';
}
function taille() { var f = document.getElementById('osF'); if (!f) return; try { var d = f.contentDocument; var h = Math.max(d.body.scrollHeight, d.documentElement.scrollHeight); f.style.height = (h + 4) + 'px'; } catch (e) { } }
function page() {
  try { if (!(typeof can === 'function' && can('conducteur', 'direction'))) return go('#/home'); } catch (e) { }
  try { title('🧭 Évolud OS'); } catch (e) { }
  var app = document.getElementById('app'); if (!app) return;
  app.innerHTML = '<div style="margin:-8px -8px 0;border-radius:14px;overflow:hidden;background:#070D16;min-height:70vh"><div id="osWait" style="color:#7A8FA6;padding:30px;font:14px system-ui">⏳ Évolud OS calcule les signaux…</div><iframe id="osF" title="Évolud OS" style="width:100%;border:0;display:block;height:900px;background:#070D16"></iframe></div>';
  setTimeout(function () { var f = document.getElementById('osF'); if (!f) return; var D; try { D = calcul(); } catch (e) { console.warn(e); var w = document.getElementById('osWait'); if (w) w.textContent = 'Erreur de calcul : ' + e.message; return; }
    f.onload = function () { var w = document.getElementById('osWait'); if (w) w.remove(); taille(); setTimeout(taille, 400); }; f.srcdoc = doc(D); }, 30);
}
window.EvoludOS = { taille: taille, calcul: calcul };
(window.EVX_READY || Promise.resolve()).then(function () {
  (function reg() { if (typeof routes === 'undefined') return setTimeout(reg, 300); routes.os = page; if (/^#\/os(\?|$)/.test(location.hash) && typeof render === 'function') render(); })();
  (function grp() { var O = window.EvoludOptions; if (!O || !O.GROUPES) return setTimeout(grp, 500); if (O.GROUPES.__os) return; O.GROUPES.__os = 1; var g = O.GROUPES.filter(function (x) { return /Pilotage/.test(x[0]); })[0] || O.GROUPES[0]; g[1].unshift(['#/os', '🧭', 'Évolud OS · Mode Direction', 'signaux, décisions, scénarios, équipes — en direct']); })();
  window.addEventListener('resize', function () { if (/^#\/os/.test(location.hash)) taille(); });
});
})();
