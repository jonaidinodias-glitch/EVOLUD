/* Évolud – ☢️ moteur d'analyse des diags amiante, version autonome pour le bouton Gamma (gdiag.js) · fait par Saïd OUFQIR
 * COPIE EXACTE du moteur de diagam.js (bloc « analyse des rapports de repérage amiante ») : à recopier si le moteur change. */
if (!window.EvoludDiagCore) {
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
  if (T.murFroid) { if (!has('mur')) items.push(T.trap ? 'Murs : aucun mur sondé (mur froid, trappes 30×30)' : 'Murs : aucun mur sondé (mur froid)'); else if (T.trap) items.push('Murs de façade des trappes 30×30 : vérifier sur plan qu\'ils sont sondés'); }
  else if (!has('mur') && T.trap) items.push('Murs : aucun sondé (nécessaire si trappes 30×30)');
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
}
