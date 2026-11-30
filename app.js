(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var DEMO = params.has('demo');            // ?demo=1 -> sense càmera, per provar a l'ordinador
  var CFG = window.CONFIG;
  var BOOKS = window.BOOKS;
  var U = 1 / CFG.sheet.widthCm;            // 1 unitat de MindAR = amplada del paper

  var ESTATS = {
    lliure:   { text: 'Lliure per agafar',                 color: '#27ae60' },
    pendent:  { text: 'Escollit (pendent de confirmació)', color: '#e67e22' },
    escollit: { text: 'Escollit',                          color: '#c0392b' }
  };

  var estats = {};
  BOOKS.forEach(function (b) { estats[b.id] = 'lliure'; });
  var bookEls = {};
  var doors = [];
  var currentId = null;
  var doorsOpen = false;
  // anchorEl: marcador de MindAR (només es llegeix). rootEl: on penja l'armari.
  var sceneEl, rootEl, anchorEl;

  // Estat d'ancoratge en RA (l'armari és a #root; el marcador de MindAR a #anchor):
  // 'scanning' -> buscant cartell
  // 'settling' -> armari visible, suavitzant i comprovant que surti sencer
  // 'locked'   -> s'ignora el marcador; només es compensa el gir del mòbil amb els sensors
  var anchorState = DEMO ? 'locked' : 'scanning';
  var targetCurrentlyVisible = false;
  var goodFrameStreakMs = 0;
  var frameGuideMesh = null;
  var frameGuideMat = null;

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, parent) {
    var e = document.createElement(tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  // ------------------------------------------------------------------
  //  UI D'ESTAT D'ESCANEIG / FIXACIÓ
  // ------------------------------------------------------------------
  function ensureHintUI() {
    var hint = $('hint');
    if (!hint) return;
    if (!$('hint-dot')) {
      var dot = hint.querySelector('.scan-pulse');
      if (dot) dot.id = 'hint-dot';
    }
    if (!$('hint-text')) {
      var spans = hint.querySelectorAll('span');
      if (spans.length > 1) spans[1].id = 'hint-text';
    }
    if (!$('lock-now-btn')) {
      var lockBtn = document.createElement('button');
      lockBtn.id = 'lock-now-btn';
      lockBtn.type = 'button';
      lockBtn.className = 'hint-btn hint-btn-ok hidden';
      lockBtn.textContent = 'Fixar ara';
      hint.appendChild(lockBtn);
    }
    if (!$('rescan-btn')) {
      var btn = document.createElement('button');
      btn.id = 'rescan-btn';
      btn.type = 'button';
      btn.className = 'hint-btn hidden';
      btn.textContent = 'Re-escanejar';
      hint.appendChild(btn);
    }
  }

  function updateGuideVisual(visible, isReady) {
    if (!frameGuideMesh || !frameGuideMat) return;
    frameGuideMesh.visible = !!visible && !DEMO;
    if (visible) {
      frameGuideMat.color.setHex(isReady ? 0x2ecc71 : 0xf39c12);
    }
  }

  function setAnchorState(next) {
    anchorState = next;
    ensureHintUI();
    var dot = $('hint-dot');
    var txt = $('hint-text');
    var lockBtn = $('lock-now-btn');
    var rescanBtn = $('rescan-btn');

    if (DEMO) return;

    var comp = rootEl && rootEl.components && rootEl.components['sticky-target'];

    if (next === 'scanning') {
      goodFrameStreakMs = 0;
      closePanel();
      closeDoors();
      if (comp) comp.resetLock();
      if (rootEl) rootEl.object3D.visible = false;
      updateGuideVisual(false, false);
      if (dot) { dot.classList.remove('locked'); dot.classList.remove('warn'); }
      if (txt) txt.textContent = "Apunta la càmera al cartell de l'armari";
      if (lockBtn) lockBtn.classList.add('hidden');
      if (rescanBtn) rescanBtn.classList.add('hidden');

      if (targetCurrentlyVisible) {
        setAnchorState('settling');
      }
    } else if (next === 'settling') {
      goodFrameStreakMs = 0;
      if (comp) comp.resetLock();
      updateGuideVisual(true, false);
      if (dot) { dot.classList.remove('locked'); dot.classList.add('warn'); }
      if (txt) txt.textContent = "Enquadra l'armari i prem Fixar ara";
      if (lockBtn) lockBtn.classList.remove('hidden');
      if (rescanBtn) rescanBtn.classList.add('hidden');
    } else if (next === 'locked') {
      updateGuideVisual(false, true);
      if (dot) { dot.classList.remove('warn'); dot.classList.add('locked'); }
      if (txt) {
        txt.textContent = deviceRot.active
          ? "Armari fixat · Toca un llibre"
          : "Fixat sense sensor de moviment · Toca un llibre";
      }
      if (lockBtn) lockBtn.classList.add('hidden');
      if (rescanBtn) rescanBtn.classList.remove('hidden');
      openDoors();
    }
  }

  // ------------------------------------------------------------------
  //  TEXTURES METÀL·LIQUES DEL MOBLE (generades en canvas lleuger 256x256)
  // ------------------------------------------------------------------
  var CAB_TEX = null;

  function seededRand(seed) {
    var s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function makeMetalTex(opts) {
    var S = 256;
    var cv = document.createElement('canvas');
    cv.width = S;
    cv.height = S;
    var ctx = cv.getContext('2d');
    var rnd = seededRand(opts.seed || 101);

    ctx.fillStyle = opts.base;
    ctx.fillRect(0, 0, S, S);

    for (var i = 0; i < (opts.clouds || 22); i++) {
      var cx = rnd() * S, cy = rnd() * S;
      var rad = (0.15 + rnd() * 0.3) * S;
      var g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
      g.addColorStop(0, rnd() > 0.45 ? opts.lightTint : opts.darkTint);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    }

    for (var p = 0; p < 1400; p++) {
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(20,16,12,0.065)';
      ctx.fillRect(rnd() * S, rnd() * S, 1.4, 1.4);
    }

    ctx.lineWidth = 1;
    for (var sc = 0; sc < (opts.scratches || 24); sc++) {
      var x1 = rnd() * S, y1 = rnd() * S;
      var ang = rnd() * Math.PI * 2;
      var len = 8 + rnd() * 32;
      ctx.strokeStyle = rnd() > 0.4 ? 'rgba(255,248,235,0.075)' : 'rgba(25,20,16,0.075)';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len);
      ctx.stroke();
    }

    for (var r = 0; r < (opts.rust || 0); r++) {
      ctx.fillStyle = 'rgba(112, 74, 42, 0.24)';
      ctx.beginPath();
      ctx.arc(rnd() * S, rnd() * S, 1 + rnd() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (opts.ribs) {
      for (var rb = 0; rb < opts.ribs.length; rb++) {
        var rxPos = opts.ribs[rb] * S;
        var grad = ctx.createLinearGradient(rxPos - 7, 0, rxPos + 7, 0);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.35, 'rgba(25,20,15,0.2)');
        grad.addColorStop(0.5, 'rgba(255,252,244,0.18)');
        grad.addColorStop(0.65, 'rgba(25,20,15,0.2)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(rxPos - 7, 0, 14, S);
      }
    }

    return cv.toDataURL('image/png');
  }

  function getCabTextures() {
    if (CAB_TEX) return CAB_TEX;
    var col = CFG.cabinet.colors;
    try {
      CAB_TEX = {
        door:   'src: url(' + makeMetalTex({ seed: 17, base: col.door, lightTint: 'rgba(225,215,202,0.15)', darkTint: 'rgba(38,30,24,0.17)', clouds: 26, scratches: 30 }) + '); roughness: 0.78; metalness: 0.14; npot: true',
        body:   'src: url(' + makeMetalTex({ seed: 42, base: col.body, lightTint: 'rgba(255,250,232,0.15)', darkTint: 'rgba(92,82,58,0.17)', clouds: 22, scratches: 24, rust: 28 }) + '); roughness: 0.80; metalness: 0.12; npot: true',
        inside: 'src: url(' + makeMetalTex({ seed: 73, base: col.inside, lightTint: 'rgba(245,238,218,0.11)', darkTint: 'rgba(55,50,42,0.19)', clouds: 18, scratches: 18, ribs: [0.22, 0.5, 0.78] }) + '); roughness: 0.85; metalness: 0.08; npot: true',
        shelf:  'src: url(' + makeMetalTex({ seed: 91, base: col.shelf, lightTint: 'rgba(235,244,250,0.16)', darkTint: 'rgba(52,64,74,0.16)', clouds: 16, scratches: 32 }) + '); roughness: 0.65; metalness: 0.20; npot: true',
        handle: 'roughness: 0.28; metalness: 0.55'
      };
    } catch (e) {
      console.warn('Textures fallback:', e);
      CAB_TEX = {};
    }
    return CAB_TEX;
  }

  function box(w, h, d, x, y, z, color, parent, matKey) {
    var attrs = { width: w, height: h, depth: d, position: x + ' ' + y + ' ' + z };
    var tex = matKey ? getCabTextures()[matKey] : null;
    if (tex) {
      attrs.material = tex;
      if (matKey === 'handle') attrs.color = color;
    } else {
      attrs.color = color;
    }
    return el('a-box', attrs, parent);
  }

  // ------------------------------------------------------------------
  //  TEXTURES I MATERIALS DELS LLIBRES (tapa de tela/cartró + fulls + portada)
  // ------------------------------------------------------------------
  var BOOK_SHARED = null;
  var BOOK_MAT_REGISTRY = {};
  var BOOK_MAT_SEQ = 0;

  function getBookSharedAssets() {
    if (BOOK_SHARED) return BOOK_SHARED;
    var THREE = window.AFRAME && AFRAME.THREE;
    if (!THREE) return null;
    var rnd = seededRand(303);

    var coverBumpCv = document.createElement('canvas');
    coverBumpCv.width = 256;
    coverBumpCv.height = 256;
    var bctx = coverBumpCv.getContext('2d');
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 256, 256);

    for (var y = 0; y < 256; y += 2) {
      for (var x = 0; x < 256; x += 2) {
        var v = 120 + Math.floor(rnd() * 18) + (((x + y) % 4 === 0) ? 5 : -4);
        bctx.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
        bctx.fillRect(x, y, 2, 2);
      }
    }
    var crease = bctx.createLinearGradient(14, 0, 28, 0);
    crease.addColorStop(0, 'rgba(70,70,70,0)');
    crease.addColorStop(0.5, 'rgba(45,45,45,0.65)');
    crease.addColorStop(1, 'rgba(70,70,70,0)');
    bctx.fillStyle = crease;
    bctx.fillRect(14, 0, 14, 256);

    var coverBump = new THREE.CanvasTexture(coverBumpCv);
    coverBump.wrapS = coverBump.wrapT = THREE.RepeatWrapping;

    var pagesCv = document.createElement('canvas');
    pagesCv.width = 128;
    pagesCv.height = 256;
    var pctx = pagesCv.getContext('2d');
    pctx.fillStyle = '#f3ede0';
    pctx.fillRect(0, 0, 128, 256);
    for (var px = 0; px < 128; px += 2) {
      var shade = 224 + Math.floor(rnd() * 24);
      pctx.fillStyle = 'rgb(' + shade + ',' + (shade - 6) + ',' + (shade - 18) + ')';
      pctx.fillRect(px, 0, 1, 256);
    }
    for (var py = 0; py < 256; py += 3) {
      pctx.fillStyle = rnd() > 0.5 ? 'rgba(140,120,90,0.14)' : 'rgba(255,252,245,0.2)';
      pctx.fillRect(0, py, 128, 1);
    }

    var pagesMap = new THREE.CanvasTexture(pagesCv);
    if (THREE.SRGBColorSpace) pagesMap.colorSpace = THREE.SRGBColorSpace;
    pagesMap.wrapS = pagesMap.wrapT = THREE.RepeatWrapping;

    var pagesMat = new THREE.MeshStandardMaterial({
      map: pagesMap,
      bumpMap: pagesMap,
      bumpScale: 0.008,
      roughness: 0.88,
      metalness: 0.02
    });

    BOOK_SHARED = { coverBump: coverBump, pagesMat: pagesMat };
    return BOOK_SHARED;
  }

  function registerBookPartComponent() {
    if (!window.AFRAME || AFRAME.components['book-part']) return;
    AFRAME.registerComponent('book-part', {
      schema: { type: 'string', default: '' },
      dependencies: ['geometry', 'material'],
      init: function () { this.applyMat(); },
      update: function () { this.applyMat(); },
      applyMat: function () {
        var mat = BOOK_MAT_REGISTRY[this.data];
        var mesh = this.el.getObject3D('mesh');
        if (mat && mesh) {
          mesh.material = mat;
        }
      }
    });
  }

  function registerMat(mat) {
    var key = 'bm_' + (++BOOK_MAT_SEQ);
    BOOK_MAT_REGISTRY[key] = mat;
    return key;
  }

  function makeCoverBaseMaterial(b) {
    var THREE = window.AFRAME && AFRAME.THREE;
    var shared = getBookSharedAssets();
    if (!THREE || !shared) return null;
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(b.color),
      bumpMap: shared.coverBump,
      bumpScale: 0.007,
      roughness: b.metallic ? 0.36 : 0.72,
      metalness: b.metallic ? 0.48 : 0.06
    });
  }

  function makeCoverFrontMaterial(b, img) {
    var THREE = window.AFRAME && AFRAME.THREE;
    if (!THREE || !img) return makeCoverBaseMaterial(b);
    var shared = getBookSharedAssets();
    var tex = new THREE.Texture(img);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return new THREE.MeshStandardMaterial({
      map: tex,
      color: 0xffffff,
      bumpMap: shared.coverBump,
      bumpScale: 0.003,
      roughness: 0.68,
      metalness: 0.04
    });
  }

  function isLightHex(hex) {
    var c = (hex || '').replace('#', '');
    if (c.length !== 6) return false;
    var r = parseInt(c.substr(0, 2), 16);
    var g = parseInt(c.substr(2, 2), 16);
    var b = parseInt(c.substr(4, 2), 16);
    return (r * 299 + g * 587 + b * 114) / 1000 > 165;
  }

  function buildBookMesh(parent, b, w, h, d, clickable, coverImg) {
    registerBookPartComponent();
    var shared = getBookSharedAssets();
    var baseMat = shared ? makeCoverBaseMaterial(b) : null;
    var frontMat = shared ? makeCoverFrontMaterial(b, coverImg) : null;
    var pagesMat = shared ? shared.pagesMat : null;

    var frontKey = (baseMat && frontMat)
      ? registerMat([baseMat, baseMat, baseMat, baseMat, frontMat, baseMat])
      : '';
    var baseKey = baseMat ? registerMat(baseMat) : '';
    var pagesKey = pagesMat ? registerMat(pagesMat) : '';

    var coverThick = d * 0.12;
    var pageInset = Math.min(w * 0.035, h * 0.025);
    var pageH = h - pageInset * 1.6;
    var pageW = w - pageInset;
    var pageD = d - coverThick * 2;

    var pagesAttrs = {
      width: pageW,
      height: pageH,
      depth: pageD,
      position: (pageInset * 0.35) + ' 0 0',
      color: '#f4efe4'
    };
    if (pagesKey) pagesAttrs['book-part'] = pagesKey;

    var frontAttrs = {
      width: w,
      height: h,
      depth: coverThick,
      position: '0 0 ' + (d / 2 - coverThick / 2),
      color: b.color
    };
    if (frontKey) frontAttrs['book-part'] = frontKey;

    var backAttrs = {
      width: w,
      height: h,
      depth: coverThick,
      position: '0 0 ' + (-d / 2 + coverThick / 2),
      color: b.color
    };
    if (baseKey) backAttrs['book-part'] = baseKey;

    var spineAttrs = {
      width: coverThick * 1.15,
      height: h,
      depth: Math.max(pageD, d - coverThick * 0.4),
      position: (-w / 2 + coverThick * 0.5) + ' 0 0',
      color: b.color
    };
    if (baseKey) spineAttrs['book-part'] = baseKey;

    if (clickable) {
      pagesAttrs['class'] = 'clickable';
      pagesAttrs['data-id'] = b.id;
      frontAttrs['class'] = 'clickable';
      frontAttrs['data-id'] = b.id;
      backAttrs['class'] = 'clickable';
      backAttrs['data-id'] = b.id;
      spineAttrs['class'] = 'clickable';
      spineAttrs['data-id'] = b.id;
    }

    var pages = el('a-box', pagesAttrs, parent);
    var front = el('a-box', frontAttrs, parent);
    var back = el('a-box', backAttrs, parent);
    var spine = el('a-box', spineAttrs, parent);

    return {
      front: front,
      back: back,
      spine: spine,
      pages: pages,
      coverThick: coverThick,
      mats: { baseMat: baseMat, frontMat: frontMat, pagesMat: pagesMat }
    };
  }

  // ------------------------------------------------------------------
  //  ORIENTACIÓ DEL MÒBIL (deviceorientation: mateix criteri a iOS i Android)
  // ------------------------------------------------------------------
  var deviceRot = {
    active: false,
    listening: false,
    alpha: 0,
    beta: 0,
    gamma: 0
  };

  function startOrientationListener() {
    if (deviceRot.listening) return;
    deviceRot.listening = true;
    window.addEventListener('deviceorientation', function (ev) {
      if (!ev || typeof ev.alpha !== 'number' || typeof ev.beta !== 'number' ||
          typeof ev.gamma !== 'number') return;
      deviceRot.alpha = ev.alpha;
      deviceRot.beta = ev.beta;
      deviceRot.gamma = ev.gamma;
      deviceRot.active = true;
    }, true);
  }

  // S'ha de cridar directament des d'un clic (requisit d'iOS)
  function requestSensorPermissionIfNeeded() {
    startOrientationListener();
    function denied() {
      toast("Sense permís de moviment: l'armari no es podrà quedar quiet en girar el mòbil.");
    }
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' &&
          typeof DeviceOrientationEvent.requestPermission === 'function') {
        DeviceOrientationEvent.requestPermission().then(function (state) {
          if (state !== 'granted') denied();
        }).catch(denied);
      }
    } catch (e) {
      denied();
    }
  }

  function screenAngleDeg() {
    if (window.screen && screen.orientation && typeof screen.orientation.angle === 'number') {
      return screen.orientation.angle;
    }
    return typeof window.orientation === 'number' ? window.orientation : 0;
  }

  // ------------------------------------------------------------------
  //  COMPONENT D'ANCORATGE
  //  La posició de l'armari es guarda en coordenades "del món" (segons el sensor),
  //  i a cada fotograma es torna a passar a coordenades de càmera.
  //  Només compensa girs del mòbil, NO desplaçaments caminant.
  // ------------------------------------------------------------------
  function registerStickyTargetComponent() {
    if (!window.AFRAME || AFRAME.components['sticky-target']) return;
    var THREE = AFRAME.THREE;
    var tmpPos = new THREE.Vector3();
    var tmpQuat = new THREE.Quaternion();
    var tmpScale = new THREE.Vector3();
    var normalVec = new THREE.Vector3();
    var toCamVec = new THREE.Vector3();
    var cornerVec = new THREE.Vector3();
    var upVec = new THREE.Vector3();
    var fwdVec = new THREE.Vector3();
    var rightVec = new THREE.Vector3();
    var basis = new THREE.Matrix4();
    var euler = new THREE.Euler();
    var rawDevQuat = new THREE.Quaternion();
    var invDevQuat = new THREE.Quaternion();
    var screenQuat = new THREE.Quaternion();
    var backCamQuat = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2); // -90° en X
    var zAxis = new THREE.Vector3(0, 0, 1);

    // Llindars de suavitzat (ajustables)
    var DEAD_POS = 0.004;                       // fracció de la distància (2 m -> 8 mm)
    var DEAD_ANG = THREE.MathUtils.degToRad(0.7);

    var c = CFG.cabinet;
    var x0 = -CFG.sheet.fromLeftCm * U;
    var x1 = (c.widthCm - CFG.sheet.fromLeftCm) * U;
    var y0 = -CFG.sheet.fromBottomCm * U;
    var y1 = (c.heightCm - CFG.sheet.fromBottomCm) * U;
    var z0 = 0;
    var z1 = -c.depthCm * U;
    var CAB_CORNERS = [
      new THREE.Vector3(x0, y0, z0),
      new THREE.Vector3(x1, y0, z0),
      new THREE.Vector3(x0, y1, z0),
      new THREE.Vector3(x1, y1, z0),
      new THREE.Vector3(x0, y0, z1),
      new THREE.Vector3(x1, y0, z1),
      new THREE.Vector3(x0, y1, z1),
      new THREE.Vector3(x1, y1, z1)
    ];

    function evaluateFraming(rootObj) {
      var camEl = document.querySelector('a-camera');
      var camObj = camEl && camEl.getObject3D('camera');
      if (!camObj) return { ok: true, msg: "Llest · Prem Fixar ara" };

      rootObj.matrix.decompose(tmpPos, tmpQuat, tmpScale);

      normalVec.set(0, 0, 1).applyQuaternion(tmpQuat).normalize();
      toCamVec.copy(tmpPos).multiplyScalar(-1).normalize();
      var dotAngle = Math.max(-1, Math.min(1, normalVec.dot(toCamVec)));
      var angleDeg = THREE.MathUtils.radToDeg(Math.acos(dotAngle));
      if (angleDeg > 42) {
        return { ok: false, msg: "Posa't més de front · o prem Fixar ara" };
      }

      camObj.updateMatrixWorld(true);
      var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      var behind = false;
      for (var i = 0; i < CAB_CORNERS.length; i++) {
        cornerVec.copy(CAB_CORNERS[i]).applyMatrix4(rootObj.matrix);
        cornerVec.project(camObj);
        if (cornerVec.z >= 1) behind = true;
        if (cornerVec.x < minX) minX = cornerVec.x;
        if (cornerVec.x > maxX) maxX = cornerVec.x;
        if (cornerVec.y < minY) minY = cornerVec.y;
        if (cornerVec.y > maxY) maxY = cornerVec.y;
      }

      var margin = 1.08;
      if (behind || (maxY - minY) > margin * 2 || (maxX - minX) > margin * 2) {
        return { ok: false, msg: "Fes un pas enrere · o prem Fixar ara" };
      }
      if (minY < -margin && maxY <= margin) {
        return { ok: false, msg: "Apunta més avall · o prem Fixar ara" };
      }
      if (maxY > margin && minY >= -margin) {
        return { ok: false, msg: "Apunta més amunt · o prem Fixar ara" };
      }
      if (minX < -margin || maxX > margin || minY < -margin || maxY > margin) {
        return { ok: false, msg: "Enquadra l'armari · o prem Fixar ara" };
      }

      return { ok: true, msg: "Armari sencer · Prem Fixar ara" };
    }

    // Armari vertical: "amunt" ve de la gravetat i "endavant" de la normal del cartell.
    // outQuat entra amb la rotació del marcador i surt corregit (coordenades de càmera).
    function makeUpright(camPos, outQuat, devQuat) {
      upVec.set(0, 1, 0).applyQuaternion(invDevQuat.copy(devQuat).invert());
      fwdVec.set(0, 0, 1).applyQuaternion(outQuat);
      fwdVec.addScaledVector(upVec, -fwdVec.dot(upVec));
      if (fwdVec.lengthSq() < 0.06) {
        // Normal gairebé vertical (lectura dolenta): mirem cap a la càmera
        fwdVec.copy(camPos).negate();
        fwdVec.addScaledVector(upVec, -fwdVec.dot(upVec));
        if (fwdVec.lengthSq() < 1e-6) return;
      }
      fwdVec.normalize();
      rightVec.crossVectors(upVec, fwdVec).normalize();
      basis.makeBasis(rightVec, upVec, fwdVec);
      outQuat.setFromRotationMatrix(basis);
    }

    AFRAME.registerComponent('sticky-target', {
      init: function () {
        this.worldPos = new THREE.Vector3();
        this.worldQuat = new THREE.Quaternion();
        this.scale = new THREE.Vector3(1, 1, 1);
        this.devQuat = new THREE.Quaternion();
        this.lastRaw = new Float32Array(16);
        if (!DEMO) {
          this.el.object3D.matrixAutoUpdate = false;
          this.el.object3D.visible = false;
        }
        this.resetLock();
      },
      resetLock: function () {
        this.hasPose = false;
        this.lastSampleMs = 0;
        this.lastHintMsg = '';
        this.lastRaw.fill(0);
      },
      updateDeviceQuat: function (dt) {
        if (!deviceRot.active) {
          this.devQuat.identity();
          this.devReady = false;
          return;
        }
        var d = THREE.MathUtils.degToRad;
        euler.set(d(deviceRot.beta), d(deviceRot.alpha), -d(deviceRot.gamma), 'YXZ');
        rawDevQuat.setFromEuler(euler)
          .multiply(backCamQuat)
          .multiply(screenQuat.setFromAxisAngle(zAxis, -d(screenAngleDeg())));
        if (!this.devReady) {
          // Primera lectura del sensor: la pose guardada passa a coordenades del món
          if (this.hasPose) {
            this.worldPos.applyQuaternion(rawDevQuat);
            this.worldQuat.premultiply(rawDevQuat);
          }
          this.devQuat.copy(rawDevQuat);
          this.devReady = true;
        } else {
          this.devQuat.slerp(rawDevQuat, 1 - Math.exp(-25 * dt));
        }
      },
      // Incorpora una lectura NOVA del marcador (cada lectura es filtra un sol cop)
      readMarker: function (now) {
        var anchor = anchorEl && anchorEl.object3D;
        if (!targetCurrentlyVisible || !anchor || !anchor.visible) return;
        var m = anchor.matrix.elements;
        var isNew = false;
        for (var i = 0; i < 16; i++) {
          if (Math.fround(m[i]) !== this.lastRaw[i]) { isNew = true; break; }
        }
        if (!isNew) return;
        this.lastRaw.set(m);

        anchor.matrix.decompose(tmpPos, tmpQuat, tmpScale);
        if (!(Math.abs(tmpScale.x) > 1e-6) || !(tmpPos.lengthSq() > 0)) return;

        if (deviceRot.active) makeUpright(tmpPos, tmpQuat, this.devQuat);
        tmpPos.applyQuaternion(this.devQuat);
        tmpQuat.premultiply(this.devQuat);

        var dt = Math.min((now - this.lastSampleMs) / 1000, 0.1);
        this.lastSampleMs = now;

        if (!this.hasPose) {
          this.worldPos.copy(tmpPos);
          this.worldQuat.copy(tmpQuat);
          this.scale.copy(tmpScale);
          this.hasPose = true;
          return;
        }

        // Zona morta + suavitzat: lent si el canvi és petit, ràpid si és gran
        var err = this.worldPos.distanceTo(tmpPos) / tmpPos.length();
        if (err > DEAD_POS) {
          var posSpeed = Math.min(12, 2 + (err - DEAD_POS) * 150);
          this.worldPos.lerp(tmpPos, 1 - Math.exp(-posSpeed * dt));
        }
        var ang = this.worldQuat.angleTo(tmpQuat);
        if (ang > DEAD_ANG) {
          var angSpeed = Math.min(10, 1.5 + (ang - DEAD_ANG) * 40);
          this.worldQuat.slerp(tmpQuat, 1 - Math.exp(-angSpeed * dt));
        }
        this.scale.lerp(tmpScale, 1 - Math.exp(-4 * dt));
      },
      applyPose: function () {
        var obj = this.el.object3D;
        invDevQuat.copy(this.devQuat).invert();
        tmpPos.copy(this.worldPos).applyQuaternion(invDevQuat);
        tmpQuat.copy(invDevQuat).multiply(this.worldQuat);
        obj.matrix.compose(tmpPos, tmpQuat, this.scale);
        obj.matrixWorldNeedsUpdate = true;
        obj.visible = true;
      },
      tick: function (time, timeDelta) {
        if (DEMO) return;
        var dt = Math.min((timeDelta || 16) / 1000, 0.1);
        this.updateDeviceQuat(dt);

        if (anchorState === 'scanning') {
          if (!targetCurrentlyVisible) return;
          setAnchorState('settling');
        }

        if (anchorState === 'settling') this.readMarker(time);
        if (!this.hasPose) return;
        this.applyPose();
        if (anchorState === 'locked') return;

        var txt = $('hint-text');
        var msg = "Apunta al cartell o prem Fixar ara";
        if (targetCurrentlyVisible) {
          var check = evaluateFraming(this.el.object3D);
          updateGuideVisual(true, check.ok);
          msg = check.msg;
        }
        if (txt && this.lastHintMsg !== msg) {
          this.lastHintMsg = msg;
          txt.textContent = msg;
        }
      }
    });
  }

  // ------------------------------------------------------------------
  //  LLIBRE OBERT: fons enfosquit amb fade i llibre sempre per sobre
  // ------------------------------------------------------------------
  var DIM_OPACITY = 0.3;      // 30% de foscor sobre càmera i armari
  var DIM_FADE_MS = 400;
  var DIM_ORDER = 900;        // ordre de dibuix: fons fosc i, després, el llibre

  function registerBookOverlayComponent() {
    if (!window.AFRAME || AFRAME.components['book-overlay']) return;
    var THREE = AFRAME.THREE;

    AFRAME.registerComponent('book-overlay', {
      init: function () {
        var self = this;
        this.progress = 0;
        this.copies = new Map(); // material original -> còpia per al llibre obert
        this.owner = null;

        var mat = new THREE.ShaderMaterial({
          uniforms: { opacity: { value: 0 } },
          vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
          fragmentShader: 'uniform float opacity; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, opacity); }',
          transparent: true,
          depthTest: false,
          depthWrite: false
        });
        this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = DIM_ORDER;
        this.mesh.visible = false;
        // Esborrem la profunditat just abans del llibre: l'armari ja no el pot tapar
        this.mesh.onAfterRender = function (renderer) {
          if (self.owner) renderer.clearDepth();
        };
        this.el.setObject3D('mesh', this.mesh);
      },
      bringToFront: function (root) {
        var copies = this.copies;
        function onTop(m) {
          // El text ja té material propi i transparent
          if (m.isShaderMaterial || m.userData.onTop) return m;
          var copy = copies.get(m);
          if (!copy) {
            copy = m.clone();
            copy.transparent = true;
            copy.opacity = 1;
            copy.userData.onTop = true;
            copies.set(m, copy);
          }
          return copy;
        }
        root.traverse(function (o) {
          if (!o.isMesh) return;
          var isText = !Array.isArray(o.material) && o.material.isShaderMaterial;
          o.renderOrder = DIM_ORDER + (isText ? 2 : 1);
          o.material = Array.isArray(o.material) ? o.material.map(onTop) : onTop(o.material);
        });
      },
      tick: function (time, timeDelta) {
        var current = viewerEl;
        var renderer = this.el.sceneEl.renderer;
        if (renderer) renderer.sortObjects = true; // cal per respectar renderOrder
        if (this.owner !== current) {
          this.copies.forEach(function (m) { m.dispose(); });
          this.copies.clear();
          this.owner = current;
        }
        if (current) this.bringToFront(current.object3D);

        var target = (current && !closingBook) ? 1 : 0;
        var step = Math.min(timeDelta || 16, 100) / DIM_FADE_MS;
        this.progress = target > this.progress
          ? Math.min(target, this.progress + step)
          : Math.max(target, this.progress - step);
        var t = this.progress;
        this.mesh.material.uniforms.opacity.value = DIM_OPACITY * t * t * (3 - 2 * t);
        this.mesh.visible = !!current || t > 0;
      }
    });
  }

  // ------------------------------------------------------------------
  //  ESCENA
  // ------------------------------------------------------------------
  function buildScene() {
    registerStickyTargetComponent();
    registerBookOverlayComponent();

    var arAttr = DEMO ? '' :
      'mindar-image="imageTargetSrc: ' + CFG.targetFile +
      '; autoStart: false; uiLoading: no; uiScanning: no; uiError: no; warmupTolerance: 4; missTolerance: 15; filterMinCF: 0.0001; filterBeta: 10;"';
    var camAttr = DEMO ? 'position="0 0 12"' : 'position="0 0 0" look-controls="enabled: false"';
    var rootAttr = DEMO ? '' : 'sticky-target';
    var anchorHtml = DEMO ? '' : '<a-entity id="anchor" mindar-image-target="targetIndex: 0"></a-entity>';

    document.body.insertAdjacentHTML('afterbegin',
      '<a-scene id="scene" ' + arAttr + ' color-space="sRGB" renderer="colorManagement: true; alpha: true" ' +
      'vr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">' +
        (DEMO
          ? '<a-entity id="cam-rig" demo-vertical-move><a-camera ' + camAttr + ' cursor="fuse: false; rayOrigin: mouse" raycaster="far: 10000; objects: .clickable"></a-camera></a-entity>'
          : '<a-camera ' + camAttr + ' cursor="fuse: false; rayOrigin: mouse" raycaster="far: 10000; objects: .clickable"></a-camera>') +
        '<a-entity light="type: ambient; intensity: 1.15"></a-entity>' +
        '<a-entity light="type: directional; intensity: 0.95" position="1 2 3"></a-entity>' +
        anchorHtml +
        '<a-entity id="root" ' + rootAttr + '></a-entity>' +
        '<a-entity book-overlay></a-entity>' +
      '</a-scene>');

    sceneEl = $('scene');
    rootEl = $('root');
    anchorEl = $('anchor');

    if (DEMO) document.body.classList.add('demo-mode');

    sceneEl.addEventListener('loaded', function () {
      if (!DEMO && sceneEl.renderer) {
        sceneEl.renderer.setClearColor(0x000000, 0);
      }
      var canvas = sceneEl.canvas;
      if (!canvas || !window.AFRAME) return;

      var tapStart = null;
      var lastTouchEndMs = 0;

      function handleTapAt(clientX, clientY) {
        if (!doorsOpen || currentId || !$('panel').classList.contains('panel-closed')) return;
        if (rootEl && rootEl.object3D && !rootEl.object3D.visible) return;
        var camEl = document.querySelector('a-camera');
        var camObj = camEl && camEl.getObject3D('camera');
        if (!camObj) return;

        var rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        var ndc = new AFRAME.THREE.Vector2(
          ((clientX - rect.left) / rect.width) * 2 - 1,
          -((clientY - rect.top) / rect.height) * 2 + 1
        );
        var ray = new AFRAME.THREE.Raycaster();
        ray.setFromCamera(ndc, camObj);

        var targets = [];
        var meshToId = new Map();
        for (var id in bookEls) {
          var rec = bookEls[id];
          if (!rec || !rec.g || !rec.g.object3D || !rec.g.object3D.visible) continue;
          rec.g.object3D.traverse(function (obj) {
            if (obj.isMesh) {
              targets.push(obj);
              meshToId.set(obj, id);
            }
          });
        }
        if (!targets.length) return;
        var hits = ray.intersectObjects(targets, false);
        if (hits.length > 0) {
          var hitId = meshToId.get(hits[0].object);
          if (hitId) openPanel(hitId);
        }
      }

      canvas.addEventListener('touchstart', function (ev) {
        if (ev.touches && ev.touches.length === 1) {
          tapStart = { x: ev.touches[0].clientX, y: ev.touches[0].clientY, t: Date.now() };
        } else {
          tapStart = null;
        }
      }, { passive: true });

      canvas.addEventListener('touchend', function (ev) {
        if (!tapStart || !ev.changedTouches || !ev.changedTouches.length) return;
        var touch = ev.changedTouches[0];
        var dx = touch.clientX - tapStart.x;
        var dy = touch.clientY - tapStart.y;
        var dt = Date.now() - tapStart.t;
        tapStart = null;
        if (Math.hypot(dx, dy) < 18 && dt < 500) {
          lastTouchEndMs = Date.now();
          handleTapAt(touch.clientX, touch.clientY);
        }
      }, { passive: true });

      canvas.addEventListener('click', function (ev) {
        if (Date.now() - lastTouchEndMs < 650) return;
        handleTapAt(ev.clientX, ev.clientY);
      });
    }, { once: true });
  }

  // ------------------------------------------------------------------
  //  ARMARI 3D (es construeix en cm i s'escala al tamany del paper)
  // ------------------------------------------------------------------
  function buildCabinet() {
    var c = CFG.cabinet, col = c.colors;
    var W = c.widthCm, H = c.heightCm, D = c.depthCm, T = c.wallCm;
    var fs = c.frame.sideCm, ft = c.frame.topCm, fb = c.frame.bottomCm;
    var st = c.shelfThicknessCm;
    var FD = 3;

    var group = el('a-entity', {
      id: 'cabinet',
      position: (-CFG.sheet.fromLeftCm * U) + ' ' + (-CFG.sheet.fromBottomCm * U) + ' 0',
      scale: U + ' ' + U + ' ' + U
    }, rootEl);

    box(T, H, D, T / 2, H / 2, -D / 2, col.body, group, 'body');
    box(T, H, D, W - T / 2, H / 2, -D / 2, col.body, group, 'body');
    box(W, T, D, W / 2, H - T / 2, -D / 2, col.body, group, 'body');
    box(W, T, D, W / 2, T / 2, -D / 2, col.body, group, 'body');
    box(W, H, T, W / 2, H / 2, -D + T / 2, col.inside, group, 'inside');

    box(W + 1.2, ft, FD + 0.8, W / 2, H - ft / 2, -FD / 2 + 0.4, col.body, group, 'body');
    box(W, fb, FD, W / 2, fb / 2, -FD / 2, col.body, group, 'body');
    box(fs, H, FD, fs / 2, H / 2, -FD / 2, col.body, group, 'body');
    box(fs, H, FD, W - fs / 2, H / 2, -FD / 2, col.body, group, 'body');

    [T + 0.6, W - T - 0.6].forEach(function (gx) {
      [-(FD + 4), -(D - T - 4)].forEach(function (gz) {
        box(1.2, H - ft - fb, 0.8, gx, H / 2, gz, col.inside, group, 'inside');
      });
    });

    var depthIn = D - T - FD;
    var zc = -(FD + depthIn / 2);
    var ys = [fb].concat(c.shelvesFromBottomCm).concat([H - ft]);
    box(W - 2 * T, st, depthIn, W / 2, fb - st / 2, zc, col.shelf, group, 'shelf');
    for (var s = 1; s < ys.length - 1; s++) {
      box(W - 2 * T, st, depthIn, W / 2, ys[s], zc, col.shelf, group, 'shelf');
    }

    var dw = (W - 2 * fs - 0.6) / 2, dh = H - ft - fb - 0.6;
    var handleY = 81 - fb;
    [-1, 1].forEach(function (side) {
      var hingeX = side === 1 ? W - fs : fs;
      var pivot = el('a-entity', { position: hingeX + ' ' + (fb + 0.3) + ' -1.2' }, group);

      box(dw, dh, 1.8, -side * (dw / 2 + 0.15), dh / 2, 0, col.door, pivot, 'door');

      [-dw * 0.32, -dw * 0.68].forEach(function (ribOffset) {
        box(2.2, dh - 8, 0.5, side * ribOffset, dh / 2, -1.05, col.door, pivot, 'door');
      });

      [14, dh - 14].forEach(function (hy) {
        el('a-cylinder', {
          radius: 0.7, height: 6.5,
          position: hingeX + ' ' + (fb + hy) + ' 0.3',
          color: col.handle,
          material: getCabTextures().handle || ''
        }, group);
      });

      var hx = -side * (dw - 5.2);
      box(1.6, 13.5, 1.5, hx, handleY, 3.0, col.handle, pivot, 'handle');
      box(2.2, 2.6, 2.8, hx, handleY + 6.2, 1.7, col.handle, pivot, 'handle');
      box(2.2, 2.6, 2.8, hx, handleY - 6.2, 1.7, col.handle, pivot, 'handle');

      if (side === 1) {
        box(5.6, 4.2, 1.5, -dw + 1.8, 97 - fb, 1.6, col.handle, pivot, 'handle');
        box(4.2, 1.2, 1.8, -dw + 0.4, 97 - fb, 2.2, col.handle, pivot, 'handle');
      }
      doors.push({ pivot: pivot, deg: side * CFG.doorOpenDeg });
    });

    // Marc guia 3D per comprovar visualment que tot l'armari cap dins la pantalla abans de fixar-lo
    if (!DEMO && window.AFRAME) {
      var THREE = AFRAME.THREE;
      var boxGeo = new THREE.BoxGeometry(W + 1.5, H + 1.5, D + 1.5);
      var edgesGeo = new THREE.EdgesGeometry(boxGeo);
      frameGuideMat = new THREE.LineBasicMaterial({ color: 0xf39c12, transparent: true, opacity: 0.92 });
      frameGuideMesh = new THREE.LineSegments(edgesGeo, frameGuideMat);
      frameGuideMesh.position.set(W / 2, H / 2, -D / 2);
      frameGuideMesh.visible = false;
      group.object3D.add(frameGuideMesh);
    }

    var rows = ys.length - 1;
    var idx = 0;
    for (var r = 0; r < rows; r++) {
      var j = rows - 1 - r;
      var base = (j === 0) ? ys[0] : ys[j] + st / 2;
      var top = (j === rows - 1) ? ys[rows] : ys[j + 1] - st / 2;
      var n = c.booksPerRow[r] || 0;
      var slotW = (W - 2 * T) / Math.max(n, 1);
      var bh = Math.min(c.bookMaxHeightCm, top - base - 3);
      var bd = 3.2;
      for (var k = 0; k < n && idx < BOOKS.length; k++, idx++) {
        var bw = Math.min(c.bookMaxWidthCm, bh * 0.72, slotW * 0.8);
        var x = T + slotW * (k + 0.5);
        var y = base + bh / 2 + 1;
        var z = -(FD + c.bookInsetCm + bd / 2);
        addBook(group, BOOKS[idx], idx, x, y, z, bw, bh, bd, Math.min(c.bookMaxWidthCm, slotW * 0.8));
      }
    }
  }

  // ------------------------------------------------------------------
  //  LLIBRES FLOTANT amb ombra a sota
  // ------------------------------------------------------------------
  var FLOAT_CM = 2.0;          // quant puja (més de 2 pot tocar el prestatge de dalt)
  var FLOAT_TILT_DEG = 10;     // balanceig a cada costat
  var SHADOW_OPACITY = 0.85;   // foscor de l'ombra amb el llibre a baix
  var shadowTex = null;

  function makeShadow(parent) {
    var THREE = AFRAME.THREE;
    if (!shadowTex) {
      var cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      var ctx = cv.getContext('2d');
      var g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.85)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      shadowTex = new THREE.CanvasTexture(cv);
    }
    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
    );
    // Una mica inclinada cap a l'usuari perquè es vegi també als prestatges alts
    mesh.rotation.x = -72 * Math.PI / 180;
    parent.object3D.add(mesh);
    return mesh;
  }

  function registerBookFloatComponent() {
    if (!window.AFRAME || AFRAME.components['book-float']) return;
    AFRAME.registerComponent('book-float', {
      tick: function (time, timeDelta) {
        var rec = this.el.floatRec;
        if (!rec) return;
        var dur = 1500 + (rec.i * 173) % 600;      // cada llibre al seu ritme
        var phase = time / dur * Math.PI + rec.i * 1.7;
        var lift = (1 - Math.cos(phase)) / 2;      // 0 = a baix, 1 = a dalt
        var obj = this.el.object3D;
        obj.position.set(rec.x, rec.yBottom + rec.h / 2 + FLOAT_CM * lift, rec.z + 0.6 * lift);
        obj.rotation.set(0, FLOAT_TILT_DEG * Math.PI / 180 * Math.sin(phase * 0.7), 0);

        var size = 1 - 0.28 * lift;
        rec.shadow.visible = obj.visible;          // s'amaga mentre el llibre està obert
        rec.shadow.scale.set(rec.w * 1.35 * size, 8 * size, 1);
        // En tornar el llibre, l'ombra i el punt d'estat apareixen a poc a poc
        if (rec.appear === undefined) rec.appear = 1;
        rec.appear = obj.visible ? Math.min(1, rec.appear + (timeDelta || 16) / 350) : 0;
        rec.shadow.material.opacity = SHADOW_OPACITY * (1 - 0.4 * lift) * rec.appear;
        if (rec.badge && rec.badge.object3D) rec.badge.object3D.scale.setScalar(Math.max(rec.appear, 0.001));
      }
    });
  }

  function startIdleFloat(rec) {
    registerBookFloatComponent();
    // yBottom és 1 cm per sobre del prestatge
    if (!rec.shadow) rec.shadow = makeShadow(rec.group);
    rec.shadow.position.set(rec.x, rec.yBottom + 0.25, rec.z + 0.8);
    rec.g.floatRec = rec;
    rec.g.setAttribute('position', rec.x + ' ' + (rec.yBottom + rec.h / 2) + ' ' + rec.z);
    rec.g.setAttribute('book-float', '');
  }

  function addBook(group, b, i, x, y, z, bw, bh, bd, maxW) {
    var g = el('a-entity', { position: x + ' ' + y + ' ' + z }, group);

    var parts = buildBookMesh(g, b, bw, bh, bd, true, null);

    var label = el('a-text', {
      value: b.curt || b.titol, align: 'center',
      color: isLightHex(b.color) ? '#231912' : '#ffffff',
      width: bw * 0.88, 'wrap-count': 10,
      position: '0 0 ' + (bd / 2 + 0.12)
    }, g);

    var badge = el('a-sphere', {
      radius: 1.65, color: ESTATS.lliure.color,
      position: (bw / 2 - 1.5) + ' ' + (bh / 2 - 1.5) + ' ' + (bd / 2 + 0.65)
    }, g);

    var rec = {
      g: g, group: group, parts: parts, cover: parts.front, label: label, badge: badge,
      coverImg: null,
      w: bw, h: bh, d: bd, maxH: bh, maxW: maxW,
      x: x, z: z, yBottom: y - bh / 2, i: i
    };
    bookEls[b.id] = rec;
    startIdleFloat(rec);

    parts.front.addEventListener('click', function () { openPanel(b.id); });

    if (b.portada) loadCover(b, rec);
  }

  function loadCover(b, rec) {
    var img = new Image();
    img.onload = function () {
      if (!img.naturalWidth || !img.naturalHeight) return;
      var r = img.naturalWidth / img.naturalHeight;
      var h = rec.maxH, w = h * r;
      if (w > rec.maxW) { w = rec.maxW; h = w / r; }
      rec.w = w; rec.h = h;
      rec.coverImg = img;

      while (rec.g.firstChild) rec.g.removeChild(rec.g.firstChild);
      var parts = buildBookMesh(rec.g, b, w, h, rec.d, true, img);
      rec.parts = parts;
      rec.cover = parts.front;
      parts.front.addEventListener('click', function () { openPanel(b.id); });

      rec.badge = el('a-sphere', {
        radius: 1.65, color: ESTATS.lliure.color,
        position: (w / 2 - 1.5) + ' ' + (h / 2 - 1.5) + ' ' + (rec.d / 2 + 0.65)
      }, rec.g);

      startIdleFloat(rec);
      paint(b.id);
    };
    img.src = b.portada;
  }

  // ------------------------------------------------------------------
  //  VISOR 3D: el llibre surt de l'armari, gira i torna suaument al tancar
  // ------------------------------------------------------------------
  var viewerEl = null;
  var shownId = null;
  var closingBook = false;

  function clearViewerImmediate() {
    if (viewerEl && viewerEl.parentNode) viewerEl.parentNode.removeChild(viewerEl);
    viewerEl = null;
    if (shownId && bookEls[shownId]) bookEls[shownId].g.setAttribute('visible', true);
    shownId = null;
    closingBook = false;
  }

  var OPEN_MS = 900;
  var CLOSE_MS = 800;

  // Posició, gir i mida ACTUALS del llibre de la balda, vistos des de la càmera
  function getShelfTransformInCamera(rec, camEl) {
    var THREE = AFRAME.THREE;
    var out = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: new THREE.Vector3() };
    rec.g.object3D.updateWorldMatrix(true, false);
    camEl.object3D.updateWorldMatrix(true, false);
    new THREE.Matrix4().copy(camEl.object3D.matrixWorld).invert()
      .multiply(rec.g.object3D.matrixWorld)
      .decompose(out.pos, out.quat, out.scale);
    return out;
  }

  function easeInOut(t) { // quíntica: arrenca i frena sense cops
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  // Un sol component mou el llibre obert, fotograma a fotograma, sense salts entre fases
  function registerViewerMotionComponent() {
    if (!window.AFRAME || AFRAME.components['viewer-motion']) return;
    var THREE = AFRAME.THREE;
    var spin = new THREE.Quaternion();
    var euler = new THREE.Euler();
    var yAxis = new THREE.Vector3(0, 1, 0);

    AFRAME.registerComponent('viewer-motion', {
      tick: function (time, timeDelta) {
        var m = this.el.motion;
        if (!m || viewerEl !== this.el) return;
        var obj = this.el.object3D;
        var dt = Math.min(timeDelta || 16, 34); // una estrebada no se salta l'animació

        if (m.phase === 'wait') {
          // No amaguem el llibre de la balda fins que la còpia està construïda
          m.t += dt;
          var ready = Array.prototype.every.call(this.el.children, function (ch) { return ch.hasLoaded; });
          if (!ready && m.t < 400) return;
          m.phase = 'open';
          m.t = 0;
          dt = 0;
          obj.visible = true;
          m.rec.g.setAttribute('visible', false);
        }
        m.t += dt;

        if (m.phase === 'idle') {
          var sec = m.t / 1000;
          var ramp = easeInOut(Math.min(1, sec / 1.2));
          obj.position.copy(m.endPos);
          obj.position.y += m.bob * (1 - Math.cos(sec * 1.5));
          euler.set(m.endEuler.x, m.endEuler.y + 0.14 * ramp * Math.sin(sec), 0);
          obj.quaternion.setFromEuler(euler);
          return;
        }

        var opening = m.phase === 'open';
        var p = Math.min(1, m.t / (opening ? OPEN_MS : CLOSE_MS));
        var e = easeInOut(p);
        var shelf = getShelfTransformInCamera(m.rec, m.camEl); // destí viu: el llibre flota
        var s = m.rec.h * shelf.scale.y / m.viewH;
        var shelfScale = new THREE.Vector3(s, s, s * m.depthRatio);

        if (opening) {
          obj.position.lerpVectors(shelf.pos, m.endPos, e);
          obj.scale.lerpVectors(shelfScale, m.endScale, e);
          obj.quaternion.slerpQuaternions(shelf.quat, m.endQuat, e);
        } else {
          obj.position.lerpVectors(m.fromPos, shelf.pos, e);
          obj.scale.lerpVectors(m.fromScale, shelfScale, e);
          obj.quaternion.slerpQuaternions(m.fromQuat, shelf.quat, e);
        }
        // Una volta sencera: comença i acaba exactament a l'orientació correcta
        obj.quaternion.multiply(spin.setFromAxisAngle(yAxis, e * Math.PI * 2));

        if (p < 1) return;
        if (opening) {
          m.phase = 'idle';
          m.t = 0;
        } else {
          clearViewerImmediate();
        }
      }
    });
  }

  function flyBackViewer() {
    if (!viewerEl || !shownId || closingBook) return;
    var m = viewerEl.motion;
    if (!m || m.phase === 'wait') { clearViewerImmediate(); return; }
    closingBook = true;
    m.fromPos.copy(viewerEl.object3D.position);
    m.fromQuat.copy(viewerEl.object3D.quaternion);
    m.fromScale.copy(viewerEl.object3D.scale);
    m.phase = 'close';
    m.t = 0;
  }

  function showViewer(id) {
    clearViewerImmediate();
    registerViewerMotionComponent();
    var THREE = AFRAME.THREE;
    var rec = bookEls[id];
    var b = BOOKS.filter(function (x) { return x.id === id; })[0];
    var camEl = document.querySelector('a-camera');
    if (!rec || !camEl) return;

    var p = getShelfTransformInCamera(rec, camEl).pos;

    var VH = 0.62, VW = VH * (rec.w / rec.h), D = VH * 0.085;

    var camObj = camEl.getObject3D('camera');
    var dist = Math.max(Math.abs(p.z), 1.5);
    var targetDist = dist * 0.62;
    var projY = camObj && camObj.projectionMatrix && camObj.projectionMatrix.elements && camObj.projectionMatrix.elements[5];
    var tanHalfFov = (projY && projY > 0.1)
      ? (1 / projY)
      : Math.tan(THREE.MathUtils.degToRad((camObj && camObj.fov) ? camObj.fov : 65) / 2);
    var visibleHeight = 2 * targetDist * tanHalfFov;
    var targetScale = visibleHeight * 0.36 / VH;

    var v = el('a-entity', {}, camEl);
    v.object3D.visible = false;

    buildBookMesh(v, b, VW, VH, D, false, rec.coverImg);

    if (!rec.coverImg) {
      el('a-text', {
        value: b.curt || b.titol, align: 'center',
        color: isLightHex(b.color) ? '#231912' : '#ffffff',
        width: VW * 0.88, 'wrap-count': 10, position: '0 0 ' + (D / 2 + 0.005)
      }, v);
    }

    var endEuler = new THREE.Euler(THREE.MathUtils.degToRad(2), THREE.MathUtils.degToRad(-6), 0);
    v.motion = {
      phase: 'wait', t: 0, rec: rec, camEl: camEl, viewH: VH,
      depthRatio: (rec.d / rec.h) / (D / VH), // mateix gruix que a la balda
      endPos: new THREE.Vector3(0, visibleHeight * 0.14, -targetDist),
      endScale: new THREE.Vector3(targetScale, targetScale, targetScale),
      endEuler: endEuler,
      endQuat: new THREE.Quaternion().setFromEuler(endEuler),
      bob: visibleHeight * 0.009,
      fromPos: new THREE.Vector3(), fromQuat: new THREE.Quaternion(), fromScale: new THREE.Vector3()
    };
    v.setAttribute('viewer-motion', '');

    viewerEl = v;
    shownId = id;
  }

  function openDoors() {
    if (doorsOpen) return;
    doorsOpen = true;
    doors.forEach(function (d) {
      d.pivot.setAttribute('animation__open',
        'property: rotation; to: 0 ' + d.deg + ' 0; dur: 1650; delay: 300; easing: easeInOutCubic');
    });
  }

  function closeDoors() {
    doorsOpen = false;
    doors.forEach(function (d) {
      d.pivot.removeAttribute('animation__open');
      d.pivot.setAttribute('rotation', '0 0 0');
    });
  }

  // ------------------------------------------------------------------
  //  ESTATS DELS LLIBRES
  // ------------------------------------------------------------------
  function paint(id) {
    var e = bookEls[id];
    if (!e) return;
    var s = ESTATS[estats[id]] || ESTATS.lliure;
    e.badge.setAttribute('color', s.color);
    var taken = estats[id] === 'escollit';
    var op = taken ? 0.45 : 1;
    if (e.parts && e.parts.mats) {
      [e.parts.mats.baseMat, e.parts.mats.frontMat, e.parts.mats.pagesMat].forEach(function (mat) {
        if (!mat) return;
        mat.transparent = taken;
        mat.opacity = op;
        mat.needsUpdate = true;
      });
    }
  }

  function updateSplashStats() {
    var freeCount = 0;
    BOOKS.forEach(function (b) {
      if ((estats[b.id] || 'lliure') === 'lliure') freeCount++;
    });
    var elCount = $('splash-count');
    if (elCount) {
      elCount.textContent = freeCount + ' de ' + BOOKS.length + ' llibres disponibles ara mateix';
    }
  }

  function applyStates(map) {
    BOOKS.forEach(function (b) {
      var s = map && map[b.id];
      estats[b.id] = ESTATS[s] ? s : 'lliure';
      paint(b.id);
    });
    updateSplashStats();
    renderPanel();
  }

  // ------------------------------------------------------------------
  //  FITXA
  // ------------------------------------------------------------------
  function openPanel(id) {
    if (currentId === id) return;
    currentId = id;
    $('p-msg').textContent = '';
    renderPanel();
    $('panel').classList.add('panel-closed');
    $('panel').setAttribute('aria-hidden', 'true');
    showViewer(id);
    clearTimeout(openPanel._t);
    openPanel._t = setTimeout(function () {
      if (currentId === id) {
        $('panel').classList.remove('panel-closed');
        $('panel').setAttribute('aria-hidden', 'false');
      }
    }, 560);
  }

  function closePanel() {
    clearTimeout(openPanel._t);
    $('panel').classList.add('panel-closed');
    $('panel').setAttribute('aria-hidden', 'true');
    currentId = null;
    flyBackViewer();
  }

  function renderPanel() {
    if (!currentId) return;
    var b = BOOKS.filter(function (x) { return x.id === currentId; })[0];
    var est = estats[currentId];
    var s = ESTATS[est];
    $('p-title').textContent = b.titol;
    $('p-author').textContent = [b.autor, b.editorial].filter(Boolean).join(' · ');
    $('p-summary').textContent = b.resum;
    var chip = $('p-status');
    chip.textContent = s.text;
    chip.style.background = s.color;
    $('p-pick').classList.toggle('hidden', est !== 'lliure');
    $('p-pick').disabled = false;
    if (est === 'pendent') {
      $('p-msg').textContent = "Algú ja l'ha escollit. L'administrador ha de confirmar-ho.";
    } else if (est === 'escollit') {
      $('p-msg').textContent = 'Aquest llibre ja no està disponible.';
    } else {
      $('p-msg').textContent = '';
    }
  }

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.add('hidden'); }, 3500);
  }

  function pickCurrent() {
    var id = currentId;
    $('p-pick').disabled = true;
    window.Data.pick(id).then(function () {
      toast('Fet! El llibre queda pendent de confirmació.');
    }).catch(function (err) {
      if (err && err.message === 'no-lliure') {
        toast("Ho sento, algú l'ha escollit just abans.");
      } else {
        console.error(err);
        toast("No s'ha pogut guardar. Torna-ho a provar.");
      }
      renderPanel();
    });
  }

  // ------------------------------------------------------------------
  //  ARRENCADA
  // ------------------------------------------------------------------
  function showError(msg) {
    clearTimeout(hideSplashSmooth._t);
    var m = $('splash-msg');
    if (m) {
      m.textContent = msg;
      m.classList.remove('hidden');
    }
    var sp = $('splash');
    if (sp) {
      sp.classList.remove('hidden');
      sp.classList.remove('splash-exit');
    }
    if ($('hint')) $('hint').classList.add('hidden');
  }

  function hideSplashSmooth() {
    var sp = $('splash');
    if (!sp) return;
    clearTimeout(hideSplashSmooth._t);
    sp.classList.add('splash-exit');
    hideSplashSmooth._t = setTimeout(function () { sp.classList.add('hidden'); }, 450);
  }

  var CAMERA_ERROR_MSG = "No s'ha pogut obrir la càmera. Revisa els permisos del navegador (o obre l'enllaç amb Safari o Chrome) i recarrega la pàgina.";

  async function startAR() {
    if ($('splash-msg')) $('splash-msg').classList.add('hidden');

    if (DEMO) {
      hideSplashSmooth();
      openDoors();
      return;
    }

    requestSensorPermissionIfNeeded();

    if (!window.AFRAME || !sceneEl) {
      showError("No s'ha carregat el motor 3D (A-Frame). Comprova la connexió a internet o prova la vista 3D sense càmera.");
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showError("El navegador bloqueja la càmera en aquesta adreça (cal HTTPS o localhost). Fes servir l'enllaç de sota per provar la vista 3D.");
      return;
    }

    hideSplashSmooth();
    $('hint').classList.remove('hidden');
    setAnchorState('scanning');

    try {
      if (!sceneEl.hasLoaded) {
        await Promise.race([
          new Promise(function (r) { sceneEl.addEventListener('loaded', r, { once: true }); }),
          new Promise(function (_, rej) { setTimeout(function () { rej(new Error('scene-timeout')); }, 7000); })
        ]);
      }
      var mindar = sceneEl.systems && sceneEl.systems['mindar-image-system'];
      if (!mindar) {
        throw new Error('mindar-missing');
      }
      await mindar.start();
    } catch (e) {
      console.error('Error iniciant RA:', e);
      var msg = "No s'ha pogut obrir la càmera. Revisa els permisos o prova la vista 3D sense càmera.";
      if (e && (e.message === 'mindar-missing' || String(e).indexOf('targets') !== -1 || String(e).indexOf('fetch') !== -1)) {
        msg = "Falta el fitxer targets.mind a la carpeta del projecte (o s'ha obert sense servidor web). Prova la vista 3D sense càmera de sota.";
      } else if (e && e.name === 'NotAllowedError') {
        msg = "Has denegat el permís de la càmera al navegador. Activa'l i torna-ho a provar.";
      } else if (e && e.name === 'NotFoundError') {
        msg = "No s'ha trobat cap càmera en aquest dispositiu. Fes servir 'O prova la vista 3D sense càmera'.";
      }
      showError(msg);
    }
  }

  function init() {
    ensureHintUI();
    if ($('start')) $('start').addEventListener('click', startAR);
    if ($('close')) $('close').addEventListener('click', closePanel);
    if ($('p-pick')) $('p-pick').addEventListener('click', pickCurrent);
    if ($('lock-now-btn')) {
      $('lock-now-btn').addEventListener('click', function (ev) {
        ev.stopPropagation();
        var comp = rootEl && rootEl.components && rootEl.components['sticky-target'];
        if (anchorState !== 'locked' && comp && comp.hasPose) setAnchorState('locked');
      });
    }
    if ($('rescan-btn')) {
      $('rescan-btn').addEventListener('click', function (ev) {
        ev.stopPropagation();
        setAnchorState('scanning');
      });
    }

    if (DEMO && $('demo-btn')) {
      $('demo-btn').textContent = 'Estàs en mode vista 3D (sense càmera)';
      $('demo-btn').removeAttribute('href');
    }

    if (DEMO) {
      if (window.AFRAME && !AFRAME.components['demo-vertical-move']) {
        var keysPressed = {};
        function isQE(ev) {
          var c = ev.code || '';
          var k = (ev.key || '').toLowerCase();
          if (c === 'KeyQ' || k === 'q') return 'q';
          if (c === 'KeyE' || k === 'e') return 'e';
          return '';
        }
        document.addEventListener('keydown', function (ev) {
          if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA')) return;
          var key = isQE(ev);
          if (key) {
            keysPressed[key] = true;
            ev.preventDefault();
          }
        }, true);
        document.addEventListener('keyup', function (ev) {
          var key = isQE(ev);
          if (key) keysPressed[key] = false;
        }, true);
        window.addEventListener('blur', function () { keysPressed = {}; });

        AFRAME.registerComponent('demo-vertical-move', {
          tick: function (time, timeDelta) {
            var dir = (keysPressed.e ? 1 : 0) - (keysPressed.q ? 1 : 0);
            if (!dir) return;
            var dt = Math.min((timeDelta || 16) / 1000, 0.1);
            this.el.object3D.position.y += dir * 6.5 * dt;
          }
        });
      }
    }

    updateSplashStats();

    try {
      buildScene();
      buildCabinet();

      if (!DEMO && anchorEl) {
        // MindAR no llança cap excepció si falla la càmera: emet 'arError'
        sceneEl.addEventListener('arError', function (ev) {
          console.error('Error de MindAR:', ev && ev.detail);
          showError(CAMERA_ERROR_MSG);
        });
        anchorEl.addEventListener('targetFound', function () {
          targetCurrentlyVisible = true;
          if (anchorState === 'scanning') {
            setAnchorState('settling');
          }
        });
        anchorEl.addEventListener('targetLost', function () {
          targetCurrentlyVisible = false;
        });
      }
    } catch (err) {
      console.error('Error muntant escena 3D:', err);
      showError("Error carregant l'escena 3D: " + (err && err.message ? err.message : err));
    }

    if (window.Data && window.Data.mode === 'local') {
      var tag = $('mode-tag');
      if (tag) {
        tag.textContent = 'Mode prova (sense base de dades)';
        tag.classList.remove('hidden');
      }
    }
    if (window.Data) {
      window.Data.start(applyStates, function () {
        toast("No es pot connectar amb la base de dades.");
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
