/* PILOTIS – 🥽 RÉALITÉ AUGMENTÉE : voir le projet sur place, à l'échelle réelle (comme SketchUp sur iPad)
   Conçu et développé par Saïd OUFQIR – fait par Saïd (PILOTIS web v3.3, 18/12/2026)
   - Méthodes › Rotation des banches : bouton « Vue 3D interactive / Voir sur site en RA » : le calepinage (voiles, banches
     colorées par jour de coulage, dalle) est converti en modèle 3D (glTF/GLB, en mètres) puis affiché :
       • à l'écran : rotation, zoom, déplacement ;
       • sur place : réalité augmentée à l'échelle 1 (iPhone/iPad : Quick Look ; Android : WebXR / Scene Viewer).
     Le filtre « Jour » s'applique : seules les banches du jour choisi sont en couleur.
   - « 📂 Ouvrir un modèle 3D » : n'importe quel fichier .glb / .gltf (export SketchUp, Revit, Archicad, Blender…) en RA.
   - Téléchargement du modèle .glb du calepinage. Moteur : <model-viewer> (Google, gratuit), chargé à la demande.
   API : window.PilotisAR.ouvrir(url, titre), .glbRotation(r, jour)
*/
(function () {
  'use strict';
  if (window.PilotisAR) return;
  var MV = 'https://ajax.googleapis.com/ajax/libs/model-viewer/4.0.0/model-viewer.min.js';
  var PAL = ['#4a90d9', '#4caf7d', '#e0a54a', '#9b6bd6', '#e57373', '#48b0a8', '#c98a3a', '#7686c4', '#6abf69', '#d178a8'];
  var col = function (j) { return PAL[(j - 1) % PAL.length]; };

  /* ---------- écriture GLB (glTF 2.0 binaire) à partir de boîtes ---------- */
  function rgb(h) { h = h.replace('#', ''); return [0, 2, 4].map(function (i) { return Math.pow(parseInt(h.substr(i, 2), 16) / 255, 2.2); }); }
  function glb(boxes) {
    var groups = {}; boxes.forEach(function (b) { (groups[b.c + '|' + (b.a || 1)] = groups[b.c + '|' + (b.a || 1)] || []).push(b); });
    var F = [[0, 1, 0, 1, 2], [0, -1, 0, 1, 2], [1, 0, 0, 2, 0], [-1, 0, 0, 2, 0], [0, 0, 1, 0, 1], [0, 0, -1, 0, 1]]; // normale + axes u,v
    var bin = [], views = [], acc = [], meshes = [], mats = [], nodes = [], off = 0;
    var push = function (arr, target) { var buf = arr.buffer.slice(0); var pad = (4 - (buf.byteLength % 4)) % 4; views.push({ buffer: 0, byteOffset: off, byteLength: buf.byteLength, target: target }); bin.push(new Uint8Array(buf)); if (pad) bin.push(new Uint8Array(pad)); off += buf.byteLength + pad; return views.length - 1; };
    Object.keys(groups).forEach(function (k, gi) {
      var P = [], N = [], I = [], vi = 0;
      groups[k].forEach(function (b) {
        var mn = [b.x, b.y, b.z], mx = [b.x + b.sx, b.y + b.sy, b.z + b.sz];
        F.forEach(function (f) {
          var n = [f[0], f[1], f[2]], ax = n[0] ? 0 : n[1] ? 1 : 2, s = n[ax] > 0 ? mx[ax] : mn[ax], u = f[3], v = f[4];
          var q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(function (t) { var p = [0, 0, 0]; p[ax] = s; p[u] = t[0] ? mx[u] : mn[u]; p[v] = t[1] ? mx[v] : mn[v]; return p; });
          q.forEach(function (p) { P.push(p[0], p[1], p[2]); N.push(n[0], n[1], n[2]); });
          var cr = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], cr2 = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
          var cz = [cr[1] * cr2[2] - cr[2] * cr2[1], cr[2] * cr2[0] - cr[0] * cr2[2], cr[0] * cr2[1] - cr[1] * cr2[0]];
          var ok = cz[0] * n[0] + cz[1] * n[1] + cz[2] * n[2] > 0;   // ordre des sommets : face vers l'extérieur
          if (ok) I.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3); else I.push(vi, vi + 2, vi + 1, vi, vi + 3, vi + 2);
          vi += 4;
        });
      });
      var pa = new Float32Array(P), mnP = [1e9, 1e9, 1e9], mxP = [-1e9, -1e9, -1e9];
      for (var i = 0; i < pa.length; i += 3) for (var a = 0; a < 3; a++) { mnP[a] = Math.min(mnP[a], pa[i + a]); mxP[a] = Math.max(mxP[a], pa[i + a]); }
      var vP = push(pa, 34962), vN = push(new Float32Array(N), 34962), vI = push(new Uint32Array(I), 34963);
      acc.push({ bufferView: vP, componentType: 5126, count: pa.length / 3, type: 'VEC3', min: mnP, max: mxP }, { bufferView: vN, componentType: 5126, count: N.length / 3, type: 'VEC3' }, { bufferView: vI, componentType: 5125, count: I.length, type: 'SCALAR' });
      var c = k.split('|'), alpha = +c[1], rc = rgb(c[0]);
      mats.push({ pbrMetallicRoughness: { baseColorFactor: [rc[0], rc[1], rc[2], alpha], metallicFactor: 0, roughnessFactor: 0.85 }, alphaMode: alpha < 1 ? 'BLEND' : 'OPAQUE', doubleSided: true });
      meshes.push({ primitives: [{ attributes: { POSITION: acc.length - 3, NORMAL: acc.length - 2 }, indices: acc.length - 1, material: gi }] });
      nodes.push({ mesh: gi });
    });
    var total = off, json = { asset: { version: '2.0', generator: 'PILOTIS web – fait par Saïd' }, scene: 0, scenes: [{ nodes: nodes.map(function (_, i) { return i; }) }], nodes: nodes, meshes: meshes, materials: mats, accessors: acc, bufferViews: views, buffers: [{ byteLength: total }] };
    var js = new TextEncoder().encode(JSON.stringify(json)), jp = (4 - js.length % 4) % 4, jl = js.length + jp;
    var out = new Uint8Array(12 + 8 + jl + 8 + total), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
    dv.setUint32(12, jl, true); dv.setUint32(16, 0x4E4F534A, true); out.set(js, 20); for (var p = 0; p < jp; p++) out[20 + js.length + p] = 0x20;
    var o2 = 20 + jl; dv.setUint32(o2, total, true); dv.setUint32(o2 + 4, 0x004E4942, true);
    var q = o2 + 8; bin.forEach(function (b) { out.set(b, q); q += b.length; });
    return out.buffer;
  }

  /* ---------- calepinage → boîtes (X = longueur, Z = largeur, Y = hauteur ; centré, en mètres) ---------- */
  function glbRotation(r, jour) {
    var ep = Math.max(0.12, r.ep || 0.2), H = Math.max(0.5, r.haut || 2.7), cx = r.Lx / 2, cz = r.Ly / 2, B = [];
    B.push({ x: -cx - 0.5, y: -0.2, z: -cz - 0.5, sx: r.Lx + 1, sy: 0.2, sz: r.Ly + 1, c: '#b8c2d0' });   // dalle
    (r.banches || []).forEach(function (b) {
      var actif = !jour || b.jour === jour, horiz = Math.abs(b.y2 - b.y1) < 1e-6;
      var x0 = Math.min(b.x1, b.x2), z0 = Math.min(b.y1, b.y2), lx = Math.abs(b.x2 - b.x1), lz = Math.abs(b.y2 - b.y1);
      var box = horiz ? { x: x0 - cx, z: z0 - cz - ep / 2, sx: Math.max(lx - 0.02, 0.02), sz: ep } : { x: x0 - cx - ep / 2, z: z0 - cz, sx: ep, sz: Math.max(lz - 0.02, 0.02) };
      box.y = 0; box.sy = H; box.c = actif ? col(b.jour) : '#d5dbe4'; box.a = actif ? 1 : 0.35; B.push(box);
    });
    return glb(B);
  }

  /* ---------- visionneuse ---------- */
  var charge = null;
  function moteur() { if (customElements.get('model-viewer')) return Promise.resolve(); if (charge) return charge; charge = new Promise(function (ok, ko) { var s = document.createElement('script'); s.type = 'module'; s.src = MV; s.onload = function () { customElements.whenDefined('model-viewer').then(ok); }; s.onerror = function () { charge = null; ko(new Error('Moteur 3D indisponible (connexion internet nécessaire la première fois).')); }; document.head.appendChild(s); }); return charge; }
  function ouvrir(url, titre, nomFichier) {
    fermer(); var d = document.createElement('div'); d.id = 'arDlg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', titre || 'Modèle 3D');
    d.innerHTML = '<div class="ar-box"><div class="ar-h"><b>🥽 ' + (titre || 'Modèle 3D') + '</b><span>' + (nomFichier ? '<a class="ar-b" href="' + url + '" download="' + nomFichier + '">⬇️ .glb</a>' : '') + '<button class="ar-b" id="arX" aria-label="Fermer">✕</button></span></div>' +
      '<div id="arZone"><p class="ar-msg">Chargement du moteur 3D…</p></div><p class="ar-n">Doigt = tourner · 2 doigts = zoom / déplacer. Sur place, touche <b>« Voir sur site »</b> : vise le sol, pose le modèle, il est à l\'échelle réelle (1 m = 1 m). iPhone / iPad : Quick Look · Android : Chrome (ARCore).</p></div>';
    document.body.appendChild(d); document.getElementById('arX').onclick = fermer; d.addEventListener('click', function (e) { if (e.target === d) fermer(); });
    moteur().then(function () {
      var z = document.getElementById('arZone'); if (!z) return;
      z.innerHTML = '<model-viewer id="arMV" src="' + url + '" alt="' + (titre || 'Modèle 3D') + '" ar ar-modes="webxr scene-viewer quick-look" ar-scale="fixed" ar-placement="floor" camera-controls touch-action="pan-y" shadow-intensity="1" exposure="1" style="width:100%;height:100%;background:#eef2f7;border-radius:12px">' +
        '<button slot="ar-button" class="ar-go">📱 Voir sur site (réalité augmentée)</button><div class="ar-err" slot="progress-bar"></div></model-viewer>';
      var mv = document.getElementById('arMV');
      mv.addEventListener('error', function () { z.insertAdjacentHTML('beforeend', '<p class="ar-msg" style="color:#b3261e">Modèle illisible (format attendu : .glb ou .gltf).</p>'); });
      mv.addEventListener('load', function () { if (!mv.canActivateAR) z.insertAdjacentHTML('beforeend', '<p class="ar-pc">Réalité augmentée : ouvre cette page sur ton iPhone, iPad ou téléphone Android. Ici, vue 3D interactive.</p>'); });
    }).catch(function (e) { var z = document.getElementById('arZone'); if (z) z.innerHTML = '<p class="ar-msg">' + e.message + '</p>'; });
  }
  function fermer() { var d = document.getElementById('arDlg'); if (d) d.remove(); }
  function ouvrirFichier(f) { if (!f) return; if (!/\.(glb|gltf)$/i.test(f.name)) { alert('Format attendu : .glb ou .gltf (dans SketchUp : Fichier › Exporter › Modèle 3D › glTF / GLB).'); return; } ouvrir(URL.createObjectURL(f), f.name.replace(/\.(glb|gltf)$/i, ''), null); }

  /* ---------- boutons dans « Vue 3D du calepinage » ---------- */
  function poser() {
    var h = Array.prototype.find.call(document.querySelectorAll('.card h3'), function (x) { return /Vue 3D du calepinage/.test(x.textContent); });
    if (!h || h.parentNode.querySelector('.ar-row')) return;
    var row = document.createElement('div'); row.className = 'ar-row no-print';
    row.innerHTML = '<button class="btn" data-ar="rot">🥽 Vue 3D interactive / voir sur site en RA</button><label class="btn sec" style="cursor:pointer">📂 Ouvrir un modèle 3D (.glb)<input type="file" accept=".glb,.gltf,model/gltf-binary" hidden></label>';
    h.insertAdjacentElement('afterend', row);
    row.querySelector('[data-ar]').onclick = function () {
      var r = (typeof MR !== 'undefined' && MR.rot) || null; if (!r) return;
      var j = (typeof MR !== 'undefined' && MR.rotDay) || 0, url = URL.createObjectURL(new Blob([glbRotation(r, j)], { type: 'model/gltf-binary' }));
      ouvrir(url, 'Calepinage des banches' + (j ? ' – jour ' + j : '') + ' (' + r.Lx + ' × ' + r.Ly + ' m, h ' + r.haut + ' m)', 'PILOTIS_calepinage' + (j ? '_jour' + j : '') + '.glb');
    };
    row.querySelector('input').onchange = function (e) { ouvrirFichier(e.target.files[0]); e.target.value = ''; };
  }
  var CSS = '.ar-row{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 10px}' +
    '#arDlg{position:fixed;inset:0;background:rgba(5,15,30,.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:10px}' +
    '#arDlg .ar-box{background:#fff;color:#12203a;border-radius:16px;width:100%;max-width:1000px;height:min(92vh,820px);display:flex;flex-direction:column;padding:12px}' +
    '.ar-h{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}.ar-h span{display:flex;gap:6px}' +
    '.ar-b{min-height:44px;min-width:44px;display:inline-flex;align-items:center;justify-content:center;padding:0 12px;border:1px solid #c9d2dc;border-radius:10px;background:#f4f7fb;color:#12203a;text-decoration:none;font:inherit;cursor:pointer}' +
    '#arZone{flex:1;position:relative;min-height:260px}.ar-msg{padding:30px;text-align:center;color:#556}.ar-n{font-size:12px;color:#667;margin:8px 0 0}' +
    '.ar-go{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);min-height:52px;padding:0 20px;border:0;border-radius:26px;background:#12203a;color:#fff;font:inherit;font-weight:700;box-shadow:0 4px 14px rgba(0,0,0,.3)}' +
    '.ar-pc{position:absolute;left:10px;right:10px;bottom:10px;margin:0;font-size:12.5px;background:#fff8;border-radius:8px;padding:6px 10px;text-align:center}' +
    '@media (max-width:700px){#arDlg{padding:0}#arDlg .ar-box{height:100%;border-radius:0}}';
  function init() { var s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); poser(); new MutationObserver(function () { poser(); }).observe(document.body, { childList: true, subtree: true }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.PilotisAR = { ouvrir: ouvrir, glbRotation: glbRotation, glb: glb, version: 'pilotis-ar-1.0' };
})();
