/* =========================================================================
   匹克球 3D 互動教學館 — 主程式
   Three.js r128 + OrbitControls / Tone.js（延遲載入）/ Web Speech API
   ========================================================================= */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const MQ_MOBILE = window.matchMedia('(max-width: 767.98px)');
  const MQ_COMPACT = window.matchMedia('(max-width: 767.98px), (max-height: 520px)');
  const MQ_REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');
  const IS_COARSE = window.matchMedia('(pointer: coarse)').matches;
  const LOW_POWER = IS_COARSE || Math.min(screen.width, screen.height) < 768 || (navigator.hardwareConcurrency || 8) <= 4;

  // =========================================================================
  // 0. 偏好設定（localStorage，失敗時自動忽略）
  // =========================================================================
  const store = {
    get(key, def) {
      try { const v = localStorage.getItem('pb3d:' + key); return v === null ? def : JSON.parse(v); }
      catch (e) { return def; }
    },
    set(key, val) {
      try { localStorage.setItem('pb3d:' + key, JSON.stringify(val)); } catch (e) { /* 私密模式等 */ }
    }
  };
  const prefs = Object.assign({ sfx: true, tts: true, rate: 1.0, light: 'day' }, store.get('prefs', {}));
  const savePrefs = () => store.set('prefs', prefs);

  // =========================================================================
  // 0.1 提示訊息（供 pwa.js 共用）
  // =========================================================================
  function toast(msg, opts = {}) {
    const host = $('toast-host');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    const text = document.createElement('span');
    text.className = 'flex-1';
    text.textContent = msg;
    el.appendChild(text);
    const close = () => {
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 220);
    };
    if (opts.action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = opts.action;
      btn.addEventListener('click', () => { opts.onAction && opts.onAction(); close(); });
      el.appendChild(btn);
    }
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'toast-close';
    x.setAttribute('aria-label', '關閉提示');
    x.textContent = '✕';
    x.addEventListener('click', close);
    el.appendChild(x);
    host.appendChild(el);
    const duration = opts.duration === undefined ? 3800 : opts.duration;
    if (duration > 0) setTimeout(close, duration);
    return close;
  }
  window.PB3D = { toast };

  // =========================================================================
  // 1. 音效系統（Tone.js 於首次互動時才載入，減少首屏負擔）
  // =========================================================================
  const TONE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js';
  let tonePromise = null;
  let audioReady = false;
  let audioInitStarted = false;
  const synths = {};

  function loadTone() {
    if (window.Tone) return Promise.resolve(window.Tone);
    if (!tonePromise) {
      tonePromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = TONE_URL;
        s.async = true;
        s.crossOrigin = 'anonymous';
        s.onload = () => (window.Tone ? resolve(window.Tone) : reject(new Error('Tone missing')));
        s.onerror = () => { tonePromise = null; reject(new Error('Tone.js 載入失敗')); };
        document.head.appendChild(s);
      });
    }
    return tonePromise;
  }

  function buildSynths(T) {
    synths.pop = new T.MembraneSynth({
      pitchDecay: 0.015, octaves: 3, oscillator: { type: 'triangle' },
      envelope: { attack: 0.001, decay: 0.09, sustain: 0, release: 0.05 }
    }).toDestination();
    synths.pop.volume.value = -4;

    synths.bounce = new T.MembraneSynth({
      pitchDecay: 0.02, octaves: 2, oscillator: { type: 'sine' },
      envelope: { attack: 0.001, decay: 0.07, sustain: 0, release: 0.04 }
    }).toDestination();
    synths.bounce.volume.value = -8;

    synths.whistle1 = new T.Oscillator(2750, 'sine').toDestination();
    synths.whistle2 = new T.Oscillator(2920, 'sine').toDestination();
    synths.whistle1.volume.value = -14;
    synths.whistle2.volume.value = -14;

    synths.ui = new T.PolySynth(T.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.005, decay: 0.12, sustain: 0.05, release: 0.2 }
    }).toDestination();
    synths.ui.volume.value = -12;

    synths.motor = new T.Synth({
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 0.05, decay: 0.25, sustain: 0.1, release: 0.2 }
    }).toDestination();
    synths.motor.volume.value = -20;
  }

  function unlockAudio() {
    if (audioReady || audioInitStarted || !prefs.sfx) return;
    audioInitStarted = true;
    const go = (T) => T.start().then(() => { buildSynths(T); audioReady = true; });
    (window.Tone ? go(window.Tone) : loadTone().then(go)).catch((e) => {
      audioInitStarted = false;
      console.warn('[audio]', e);
    });
  }

  function playSound(type) {
    if (!prefs.sfx || !audioReady) return;
    try {
      const now = window.Tone.now();
      switch (type) {
        case 'pop': synths.pop.triggerAttackRelease('G4', '32n', now); break;
        case 'bounce': synths.bounce.triggerAttackRelease('C3', '32n', now); break;
        case 'whistle':
          synths.whistle1.start(now).stop(now + 0.35);
          synths.whistle2.start(now).stop(now + 0.35);
          break;
        case 'click': synths.ui.triggerAttackRelease('C5', '64n', now); break;
        case 'correct': synths.ui.triggerAttackRelease(['C5', 'E5', 'G5'], '8n', now); break;
        case 'wrong': synths.ui.triggerAttackRelease(['Eb3', 'D3'], '8n', now); break;
        case 'motor': synths.motor.triggerAttackRelease('A2', '8n', now); break;
      }
    } catch (e) { /* 忽略音效錯誤 */ }
  }

  function renderSfxButton() {
    $('sfx-icon').textContent = prefs.sfx ? '🔊' : '🔇';
    $('btn-sfx').setAttribute('aria-pressed', String(prefs.sfx));
  }

  function toggleSfx() {
    prefs.sfx = !prefs.sfx;
    savePrefs();
    renderSfxButton();
    if (prefs.sfx) { unlockAudio(); playSound('click'); }
  }

  // =========================================================================
  // 1.1 語音導覽（Web Speech API，zh-TW）
  // =========================================================================
  const HAS_TTS = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  let zhVoice = null;

  function pickVoice() {
    const voices = window.speechSynthesis.getVoices();
    zhVoice = voices.find((v) => /zh[-_]TW/i.test(v.lang))
      || voices.find((v) => /zh[-_](HK|Hant)/i.test(v.lang))
      || voices.find((v) => /^zh/i.test(v.lang)) || null;
  }
  if (HAS_TTS) {
    pickVoice();
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', pickVoice);
    } else {
      window.speechSynthesis.onvoiceschanged = pickVoice;
    }
  }

  function speak(text) {
    if (!prefs.tts || !HAS_TTS || !text) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-TW';
      utter.rate = prefs.rate;
      if (zhVoice) utter.voice = zhVoice;
      const bar = $('speech-bar');
      utter.onstart = () => { $('speech-subtitle').textContent = text; bar.classList.remove('hidden'); };
      utter.onend = utter.onerror = () => bar.classList.add('hidden');
      window.speechSynthesis.speak(utter);
    } catch (e) {
      console.warn('[tts]', e);
    }
  }

  function stopSpeech() {
    if (HAS_TTS) window.speechSynthesis.cancel();
    $('speech-bar').classList.add('hidden');
  }

  function renderTtsButton() {
    const btn = $('btn-tts');
    $('tts-icon').textContent = prefs.tts ? '🗣️' : '🔕';
    btn.classList.toggle('bg-emerald-600', prefs.tts);
    btn.classList.toggle('bg-slate-600', !prefs.tts);
    btn.setAttribute('aria-pressed', String(prefs.tts));
    $('btn-rate').textContent = Number(prefs.rate).toFixed(1) + 'x';
  }

  function toggleTts() {
    prefs.tts = !prefs.tts;
    savePrefs();
    renderTtsButton();
    if (!prefs.tts) stopSpeech();
    playSound('click');
  }

  function cycleSpeechRate() {
    const rates = [0.8, 1.0, 1.2, 1.4];
    const idx = (rates.indexOf(prefs.rate) + 1) % rates.length;
    prefs.rate = rates[idx];
    savePrefs();
    renderTtsButton();
    playSound('click');
  }

  // =========================================================================
  // 2. 全域 3D 狀態
  // =========================================================================
  let THREE = null;
  let scene, camera, renderer, controls, clock;
  let ambientLight, hemiLight, dirLight;
  const stadiumLights = [];
  const lampEmissives = [];
  const interactiveObjects = [];
  const floatingTags = [];   // { obj, offset, el, onClick, shown }
  let bounceBadges = [];     // { pos, el, shown }
  const courtHighlights = {};
  let activeHighlightKey = null;
  const characters = {};
  const ballMachine = { group: null, head: null, wheels: [], led: null, active: false };
  let radarDish = null, droneGroup = null;
  const droneProps = [];
  const flagMeshes = [];
  let bannerCanvas = null, bannerTex = null;

  const displays = {
    scoreboard: {},
    radar: { speed: 62, angle: 14, status: 'IN', impactX: 0.5, impactZ: 0.5 },
    tactics: { title: '標準球場 44ft × 20ft' },
    env: { shots: 18 }
  };

  const camAnim = { active: false, progress: 0, duration: 0.9 };
  const viewOff = { x: 0, y: 0, tx: 0, ty: 0 };
  const layout = { hdrH: 64, drawerW: 380, sheetH: 0 };

  const TRAIL_MAX = 40;
  const demoState = {
    mode: null, time: 0, ball: null, stepIndex: -1,
    trailLine: null, trailPositions: null, trailCount: 0,
    ripples: [], rippleGeo: null
  };

  let simState = { scoreA: 0, scoreB: 0, servingTeam: 'A', serverNum: 2, elapsedSec: 0, winner: null };
  let drawerOpen = !MQ_MOBILE.matches;

  // =========================================================================
  // 3. Three.js 初始化
  // =========================================================================
  function webglAvailable() {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
    } catch (e) { return false; }
  }

  function initThree() {
    THREE = window.THREE;
    camAnim.startPos = new THREE.Vector3();
    camAnim.endPos = new THREE.Vector3();
    camAnim.startTarget = new THREE.Vector3();
    camAnim.endTarget = new THREE.Vector3();
    clock = new THREE.Clock();

    const canvas = $('three-canvas');
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87ceeb);
    scene.fog = new THREE.FogExp2(0x87ceeb, 0.009);

    camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 180);
    camera.position.set(11.5, 9.2, 13.5);

    renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOW_POWER || window.devicePixelRatio < 2, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, LOW_POWER ? 1.5 : 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding;

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 2.8;
    controls.maxDistance = 34;
    controls.target.set(0, 0.8, 0);
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.addEventListener('start', () => { camAnim.active = false; });

    setupLights();
    buildCourtAndArena();
    buildCharacters();
    buildBallMachine();
    buildMovingProps();
    buildDisplays();
    buildDemoBall();
    setupPointerInteraction();
    setLightingMode(prefs.light, true);

    // 字型載入完成後重繪所有 Canvas 貼圖，避免中文字使用後備字型
    if (document.fonts && document.fonts.load) {
      Promise.all([
        document.fonts.load('900 54px "Noto Sans TC"', '匹克球'),
        document.fonts.load('700 24px "Noto Sans TC"', '匹克球'),
        document.fonts.load('400 20px "Noto Sans TC"', '匹克球')
      ]).then(redrawAllCanvases).catch(() => {});
    }
  }

  function redrawAllCanvases() {
    drawBanner();
    updateScoreboardCanvas();
    updateRadarCanvas();
    updateTacticsCanvas();
    updateEnvCanvas();
  }

  function setupLights() {
    ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
    scene.add(ambientLight);

    hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x3f6212, 0.55);
    hemiLight.position.set(0, 20, 0);
    scene.add(hemiLight);

    dirLight = new THREE.DirectionalLight(0xfffbeb, 1.05);
    dirLight.position.set(14, 22, 12);
    dirLight.castShadow = true;
    const size = LOW_POWER ? 1024 : 2048;
    dirLight.shadow.mapSize.set(size, size);
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 55;
    const d = 16;
    Object.assign(dirLight.shadow.camera, { left: -d, right: d, top: d, bottom: -d });
    dirLight.shadow.bias = -0.0005;
    scene.add(dirLight);
  }

  function setLightingMode(mode, silent) {
    if (!['day', 'sunset', 'night'].includes(mode)) mode = 'day';
    if (!silent) playSound('click');
    prefs.light = mode;
    savePrefs();
    ['day', 'sunset', 'night'].forEach((m) => $('env-' + m).setAttribute('aria-pressed', String(m === mode)));
    if (!scene) return;

    if (mode === 'day') {
      scene.background.setHex(0x87ceeb);
      scene.fog.color.setHex(0x87ceeb); scene.fog.density = 0.009;
      ambientLight.intensity = 0.48;
      hemiLight.color.setHex(0xe0f2fe); hemiLight.groundColor.setHex(0x3f6212); hemiLight.intensity = 0.6;
      dirLight.color.setHex(0xfffbeb); dirLight.intensity = 1.05; dirLight.position.set(14, 22, 12);
      stadiumLights.forEach((l) => (l.intensity = 0));
      lampEmissives.forEach((m) => (m.emissiveIntensity = 0.15));
    } else if (mode === 'sunset') {
      scene.background.setHex(0xfb923c);
      scene.fog.color.setHex(0xfdba74); scene.fog.density = 0.013;
      ambientLight.intensity = 0.38;
      hemiLight.color.setHex(0xfed7aa); hemiLight.groundColor.setHex(0x431407); hemiLight.intensity = 0.5;
      dirLight.color.setHex(0xf97316); dirLight.intensity = 1.15; dirLight.position.set(-18, 9, 8);
      stadiumLights.forEach((l) => (l.intensity = 0.7));
      lampEmissives.forEach((m) => (m.emissiveIntensity = 0.9));
    } else {
      scene.background.setHex(0x0b1120);
      scene.fog.color.setHex(0x0b1120); scene.fog.density = 0.015;
      ambientLight.intensity = 0.25;
      hemiLight.color.setHex(0x1e3a8a); hemiLight.groundColor.setHex(0x0f172a); hemiLight.intensity = 0.35;
      dirLight.color.setHex(0x93c5fd); dirLight.intensity = 0.3;
      stadiumLights.forEach((l) => (l.intensity = 1.65));
      lampEmissives.forEach((m) => (m.emissiveIntensity = 2.0));
    }
    const themeColor = { day: '#0f172a', sunset: '#7c2d12', night: '#0b1120' }[mode];
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', themeColor);
  }

  // =========================================================================
  // 4. 球場與周邊建築
  // =========================================================================
  function buildCourtAndArena() {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 120),
      new THREE.MeshStandardMaterial({ color: 0x3b6e3c, roughness: 0.95 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    ground.receiveShadow = true;
    scene.add(ground);

    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(14.5, 0.06, 22.5),
      new THREE.MeshStandardMaterial({ color: 0x2e7d32, roughness: 0.75 })
    );
    apron.position.y = -0.03;
    apron.receiveShadow = true;
    scene.add(apron);

    const courtW = 6.10, courtL = 13.41, kitchenL = 2.134;
    const mainCourt = new THREE.Mesh(
      new THREE.PlaneGeometry(courtW, courtL),
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.65 })
    );
    mainCourt.rotation.x = -Math.PI / 2;
    mainCourt.position.y = 0.005;
    mainCourt.receiveShadow = true;
    scene.add(mainCourt);

    const kitchenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(courtW, kitchenL * 2),
      new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.6 })
    );
    kitchenMesh.rotation.x = -Math.PI / 2;
    kitchenMesh.position.y = 0.008;
    kitchenMesh.receiveShadow = true;
    scene.add(kitchenMesh);

    // 界線：共用材質
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const addLine = (w, l, x, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), lineMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.012, z);
      scene.add(m);
    };
    const lw = 0.055;
    addLine(courtW + lw, lw, 0, courtL / 2);
    addLine(courtW + lw, lw, 0, -courtL / 2);
    addLine(lw, courtL, -courtW / 2, 0);
    addLine(lw, courtL, courtW / 2, 0);
    addLine(courtW, lw, 0, kitchenL);
    addLine(courtW, lw, 0, -kitchenL);
    const srvLen = courtL / 2 - kitchenL;
    addLine(lw, srvLen, 0, kitchenL + srvLen / 2);
    addLine(lw, srvLen, 0, -(kitchenL + srvLen / 2));

    const makeHighlight = (w, l, x, z, colorHex) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, l),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.022, z);
      m.visible = false;
      scene.add(m);
      return m;
    };
    courtHighlights.court = makeHighlight(courtW + 0.2, courtL + 0.2, 0, 0, 0x38bdf8);
    courtHighlights.kitchen = makeHighlight(courtW, kitchenL * 2, 0, 0, 0xfacc15);
    courtHighlights.serveZone = makeHighlight(courtW / 2, srvLen, courtW / 4, kitchenL + srvLen / 2, 0x4ade80);
    courtHighlights.net = makeHighlight(courtW + 0.6, 0.4, 0, 0, 0xf97316);

    buildNetSystem();
    buildFencesAndBanners();
    buildBleachers();
    buildRestArea();
    [[-6.8, -8.5], [6.8, -8.5], [-6.8, 8.5], [6.8, 8.5]].forEach(([x, z]) => buildStadiumLight(x, z));

    // 盆栽：共用幾何與材質
    const potGeo = new THREE.CylinderGeometry(0.42, 0.32, 0.5, 12);
    const potMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.8 });
    const bushGeo1 = new THREE.SphereGeometry(0.42, 12, 10);
    const bushGeo2 = new THREE.SphereGeometry(0.32, 10, 8);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 });
    [[-6.5, -10.2], [6.5, -10.2], [-6.5, 10.2], [6.5, 10.2], [5.8, 0]].forEach(([x, z]) => {
      const g = new THREE.Group();
      const pot = new THREE.Mesh(potGeo, potMat); pot.position.y = 0.25; g.add(pot);
      const b1 = new THREE.Mesh(bushGeo1, bushMat); b1.position.y = 0.72; g.add(b1);
      const b2 = new THREE.Mesh(bushGeo2, bushMat); b2.position.set(0.22, 0.92, 0.1); g.add(b2);
      g.position.set(x, 0, z);
      scene.add(g);
    });
  }

  function buildNetSystem() {
    const postMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.3 });
    [-3.3, 3.3].forEach((x) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.95, 16), postMat);
      post.position.set(x, 0.475, 0);
      post.castShadow = true;
      scene.add(post);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 12), postMat);
      cap.position.set(x, 0.96, 0);
      scene.add(cap);
    });

    const netCanvas = document.createElement('canvas');
    netCanvas.width = 512;
    netCanvas.height = 128;
    const nctx = netCanvas.getContext('2d');
    nctx.strokeStyle = 'rgba(20, 25, 35, 0.85)';
    nctx.lineWidth = 2;
    nctx.beginPath();
    for (let x = 0; x <= 512; x += 12) { nctx.moveTo(x, 12); nctx.lineTo(x, 128); }
    for (let y = 12; y <= 128; y += 12) { nctx.moveTo(0, y); nctx.lineTo(512, y); }
    nctx.stroke();
    nctx.fillStyle = '#ffffff';
    nctx.fillRect(0, 0, 512, 14);
    const netTex = new THREE.CanvasTexture(netCanvas);
    netTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

    // 微垂弧度：兩側 0.914m，中央 0.864m
    const netGeo = new THREE.PlaneGeometry(6.6, 0.88, 24, 2);
    const posAttr = netGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      if (vy > 0) {
        const t = Math.abs(vx) / 3.3;
        posAttr.setY(i, vy - (1 - t * t) * 0.05);
      }
    }
    netGeo.computeVertexNormals();
    const netMesh = new THREE.Mesh(
      netGeo,
      new THREE.MeshStandardMaterial({ map: netTex, transparent: true, side: THREE.DoubleSide, alphaTest: 0.1 })
    );
    netMesh.position.set(0, 0.47, 0);
    scene.add(netMesh);

    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.864, 0.02),
      new THREE.MeshStandardMaterial({ color: 0xffffff })
    );
    strap.position.set(0, 0.432, 0);
    scene.add(strap);
  }

  function drawBanner() {
    if (!bannerCanvas) return;
    const bctx = bannerCanvas.getContext('2d');
    bctx.fillStyle = '#0f3d2e';
    bctx.fillRect(0, 0, 1024, 256);
    bctx.strokeStyle = '#84cc16';
    bctx.lineWidth = 8;
    bctx.strokeRect(12, 12, 1000, 232);
    bctx.fillStyle = '#ffffff';
    bctx.font = '900 54px "Noto Sans TC", sans-serif';
    bctx.textAlign = 'center';
    bctx.fillText('PICKLEBALL ACADEMY 匹克球教學館', 512, 125);
    bctx.fillStyle = '#a3e635';
    bctx.font = '700 28px "Noto Sans TC", sans-serif';
    bctx.fillText('STANDARD 44FT × 20FT COURT • INTERACTIVE 3D TRAINING', 512, 185);
    if (bannerTex) bannerTex.needsUpdate = true;
  }

  function buildFencesAndBanners() {
    const fencePostMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.4 });
    const windScreenMat = new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.85, side: THREE.DoubleSide });

    bannerCanvas = document.createElement('canvas');
    bannerCanvas.width = 1024;
    bannerCanvas.height = 256;
    bannerTex = new THREE.CanvasTexture(bannerCanvas);
    drawBanner();

    const backWall = new THREE.Mesh(
      new THREE.PlaneGeometry(14.5, 2.8),
      new THREE.MeshStandardMaterial({ map: bannerTex, side: THREE.DoubleSide })
    );
    backWall.position.set(0, 1.4, -11.2);
    scene.add(backWall);

    const postGeo = new THREE.CylinderGeometry(0.05, 0.05, 3.0, 8);
    for (let x = -7.2; x <= 7.21; x += 2.4) {
      const p = new THREE.Mesh(postGeo, fencePostMat);
      p.position.set(x, 1.5, -11.25);
      scene.add(p);
    }
    [-7.25, 7.25].forEach((x) => {
      const sideWall = new THREE.Mesh(new THREE.PlaneGeometry(22.5, 1.15), windScreenMat);
      sideWall.rotation.y = Math.PI / 2;
      sideWall.position.set(x, 0.58, 0);
      scene.add(sideWall);
    });
  }

  function buildBleachers() {
    const group = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.4 });
    const seatGeo = new THREE.BoxGeometry(0.55, 0.08, 7.5);
    for (let i = 0; i < 3; i++) {
      const seat = new THREE.Mesh(seatGeo, woodMat);
      seat.position.set(-i * 0.65, 0.45 + i * 0.42, 0);
      seat.castShadow = true;
      seat.receiveShadow = true;
      group.add(seat);
      const legGeo = new THREE.BoxGeometry(0.5, 0.42 + i * 0.42, 0.1);
      [-3.2, 0, 3.2].forEach((z) => {
        const l = new THREE.Mesh(legGeo, metalMat);
        l.position.set(-i * 0.65, (0.42 + i * 0.42) / 2, z);
        group.add(l);
      });
    }
    group.position.set(-8.2, 0, 0);
    scene.add(group);
  }

  function buildRestArea() {
    const group = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6 });
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.5, 10);
    [[-1.2, -1.6], [1.2, -1.6], [-1.2, 1.6], [1.2, 1.6]].forEach(([x, z]) => {
      const p = new THREE.Mesh(poleGeo, poleMat);
      p.position.set(x, 1.25, z);
      p.castShadow = true;
      group.add(p);
    });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.1, 3.6), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.5 }));
    roof.position.set(0, 2.55, 0);
    roof.rotation.z = -0.08;
    roof.castShadow = true;
    group.add(roof);

    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 2.6), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 }));
    bench.position.set(0, 0.48, 0);
    bench.castShadow = true;
    group.add(bench);

    const cooler = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.55, 16), new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4 }));
    cooler.position.set(0.3, 0.78, 1.2);
    group.add(cooler);
    const coolerLid = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.07, 16), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    coolerLid.position.set(0.3, 1.08, 1.2);
    group.add(coolerLid);

    group.position.set(8.6, 0, 5.2);
    scene.add(group);
  }

  function buildStadiumLight(x, z) {
    const group = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.14, 7.2, 12),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 })
    );
    pole.position.y = 3.6;
    pole.castShadow = true;
    group.add(pole);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 0.45), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
    housing.position.set(x > 0 ? -0.35 : 0.35, 7.2, 0);
    housing.rotation.z = x > 0 ? 0.35 : -0.35;
    group.add(housing);

    const panelMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfffbeb, emissiveIntensity: 0.15 });
    lampEmissives.push(panelMat);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.38), panelMat);
    panel.rotation.x = Math.PI / 2;
    panel.position.y = -0.12;
    housing.add(panel);

    const pLight = new THREE.PointLight(0xfffbeb, 0, 26, 1.4);
    pLight.position.set(x > 0 ? -1.2 : 1.2, 6.8, 0);
    group.add(pLight);
    stadiumLights.push(pLight);

    group.position.set(x, 0, z);
    scene.add(group);
  }

  // =========================================================================
  // 5. 可互動 3D 人物
  // =========================================================================
  function createCharacter(cfg) {
    const root = new THREE.Group();
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xfbd3b6, roughness: 0.6 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: cfg.shirtColor, roughness: 0.55 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: cfg.shortsColor, roughness: 0.7 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const hairMat = new THREE.MeshStandardMaterial({ color: cfg.hairColor || 0x1e1b18, roughness: 0.8 });

    [-0.12, 0.12].forEach((lx) => {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.75, 10), skinMat);
      leg.position.set(lx, 0.42, 0);
      leg.castShadow = true;
      root.add(leg);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.25), shoeMat);
      shoe.position.set(lx, 0.045, 0.05);
      root.add(shoe);
    });

    const hip = new THREE.Mesh(
      cfg.isSkirt ? new THREE.ConeGeometry(0.24, 0.34, 14) : new THREE.CylinderGeometry(0.19, 0.2, 0.32, 12),
      shortsMat
    );
    hip.position.y = 0.85;
    hip.castShadow = true;
    root.add(hip);

    const upper = new THREE.Group();
    upper.position.y = 1.0;
    root.add(upper);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.17, 0.52, 12), shirtMat);
    torso.position.y = 0.26;
    torso.castShadow = true;
    upper.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 14), skinMat);
    head.position.y = 0.68;
    head.castShadow = true;
    upper.add(head);

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    [-0.055, 0.055].forEach((ex) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), eyeMat);
      eye.position.set(ex, 0.69, 0.145);
      upper.add(eye);
    });

    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.168, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), hairMat);
    hair.position.y = 0.7;
    upper.add(hair);

    if (cfg.hasCap) {
      const brim = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.025, 0.16), new THREE.MeshStandardMaterial({ color: cfg.capColor || 0xfacc15 }));
      brim.position.set(0, 0.76, 0.16);
      upper.add(brim);
    }

    const leftArm = new THREE.Group();
    leftArm.position.set(-0.24, 0.46, 0);
    const laMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.042, 0.52, 10), skinMat);
    laMesh.position.y = -0.22;
    leftArm.add(laMesh);
    upper.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.24, 0.46, 0);
    const raMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.042, 0.52, 10), skinMat);
    raMesh.position.y = -0.22;
    rightArm.add(raMesh);

    if (cfg.hasPaddle) {
      const paddleGroup = new THREE.Group();
      paddleGroup.position.set(0, -0.48, 0.08);
      paddleGroup.rotation.x = Math.PI / 3;
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.14, 8), new THREE.MeshStandardMaterial({ color: 0x0f172a }));
      paddleGroup.add(handle);
      const face = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.28, 0.02), new THREE.MeshStandardMaterial({ color: cfg.paddleColor || 0x38bdf8, roughness: 0.35 }));
      face.position.y = 0.18;
      paddleGroup.add(face);
      rightArm.add(paddleGroup);
    }
    if (cfg.hasBoard) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.025), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
      board.position.set(0, -0.42, 0.14);
      board.rotation.x = -0.4;
      rightArm.add(board);
    }
    upper.add(rightArm);

    // 隱形點擊碰撞盒（手機較大，方便點擊）
    const hitR = IS_COARSE ? 0.6 : 0.45;
    const hitBox = new THREE.Mesh(new THREE.CylinderGeometry(hitR, hitR, 1.9, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hitBox.position.y = 0.95;
    hitBox.userData = { interactId: cfg.id, interactType: 'character' };
    root.add(hitBox);
    interactiveObjects.push(hitBox);

    root.position.set(cfg.x, cfg.y || 0, cfg.z);
    root.rotation.y = cfg.rotY || 0;
    scene.add(root);

    characters[cfg.id] = { id: cfg.id, root, upper, rightArm, leftArm, actionTimer: 0 };
    createFloatingTag(root, new THREE.Vector3(0, 2.05, 0), cfg.tagText, cfg.tagColor, () => onInteractCharacter(cfg.id));
  }

  function buildCharacters() {
    createCharacter({
      id: 'coach', x: 4.5, z: 2.4, rotY: -Math.PI * 0.65,
      shirtColor: 0x0284c7, shortsColor: 0x1e293b,
      hasCap: true, capColor: 0x0f172a, hasPaddle: true, paddleColor: 0xfacc15,
      tagText: '👨‍🏫 陳教練', tagColor: 'bg-sky-600'
    });
    createCharacter({
      id: 'yu', x: 1.5, z: 7.05, rotY: Math.PI,
      shirtColor: 0x2563eb, shortsColor: 0x0f172a,
      hasCap: true, capColor: 0x38bdf8, hasPaddle: true, paddleColor: 0x22c55e,
      tagText: '🎾 選手小宇（發球手）', tagColor: 'bg-blue-600'
    });
    createCharacter({
      id: 'qing', x: -1.4, z: 2.55, rotY: Math.PI,
      shirtColor: 0xec4899, shortsColor: 0xffffff, isSkirt: true,
      hasCap: true, capColor: 0xffffff, hasPaddle: true, paddleColor: 0xf43f5e,
      tagText: '🪶 選手小晴（網前）', tagColor: 'bg-pink-600'
    });

    const chair = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.75, 0.9), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 }));
    chair.position.set(-4.3, 0.375, 0);
    chair.castShadow = true;
    scene.add(chair);

    createCharacter({
      id: 'kai', x: -4.3, y: 0.75, z: 0, rotY: Math.PI / 2,
      shirtColor: 0xfacc15, shortsColor: 0x1e293b,
      hasCap: true, capColor: 0x0f172a, hasBoard: true,
      tagText: '⚖️ 裁判阿凱', tagColor: 'bg-amber-600'
    });
  }

  function triggerPlayerAction(id) {
    if (characters[id]) characters[id].actionTimer = 1.2;
  }

  const CHARACTER_INFO = {
    coach: {
      badge: '總教練導覽',
      title: '陳教練（Coach Chen）',
      desc: '歡迎來到匹克球 3D 教學館！匹克球 1965 年誕生於美國西雅圖，結合了網球、羽球與桌球的精華。場地長 44 英尺、寬 20 英尺，球網兩側 36 吋、中央 34 吋，上手容易又極具戰術深度！',
      camPos: [2.0, 2.3, 1.1], camTarget: [4.5, 1.4, 2.4],
      actions: [{ label: '🏟️ 切換球場裝備分頁', fn: () => switchTab('court') }]
    },
    yu: {
      badge: '發球與兩次彈跳',
      title: '選手小宇（底線發球手）',
      desc: '發球必須站在底線後方，以低手由下往上斜線發過網，擊球點低於腰部。別忘了「兩次彈跳規則」：接發球要落地彈一次，發球方回擊前也要等球落地彈一次，之後才能空中截擊！',
      camPos: [4.8, 2.8, 10.6], camTarget: [1.2, 1.1, 6.2],
      actions: [{ label: '▶️ 播放兩次彈跳動畫', fn: () => startDemo('twoBounce') }]
    },
    qing: {
      badge: '廚房區與丁克球',
      title: '選手小晴（網前選手）',
      desc: '我正站在非截擊區，也就是俗稱的「廚房線」後方！只要球還沒落地，雙腳絕不能踩進廚房區或壓線截擊，連擊球後的慣性踩線也算犯規喔。在網前多用柔和的丁克球控制節奏吧！',
      camPos: [-4.6, 2.7, 5.8], camTarget: [-1.2, 1.1, 2.2],
      actions: [{ label: '▶️ 播放丁克球對拉', fn: () => startDemo('dink') }]
    },
    kai: {
      badge: '計分與執法',
      title: '裁判阿凱（Referee Kai）',
      desc: '嗶！雙打報分包含三個數字：發球方分數、接發方分數、以及發球序 1 或 2。每局開局都從「0 比 0，2 號發球手」開始！快到教學面板的雙打計分實驗室實際操作看看吧！',
      camPos: [-7.5, 3.3, 3.2], camTarget: [-4.0, 1.6, 0],
      actions: [{ label: '🔢 開啟計分實驗室', fn: () => switchTab('score') }]
    }
  };

  function onInteractCharacter(id) {
    const data = CHARACTER_INFO[id];
    if (!data) return;
    playSound(id === 'kai' ? 'whistle' : 'click');
    triggerPlayerAction(id);
    showFocusCard(data.badge, data.title, data.desc, [
      ...data.actions,
      { label: '🔊 再聽一次', fn: () => speak(data.desc) }
    ]);
    flyCameraTo(data.camPos, data.camTarget, true);
    speak(data.desc);
  }

  // =========================================================================
  // 6. 發球機與場館動態物件
  // =========================================================================
  function buildBallMachine() {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.45, 0.56), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 }));
    base.position.y = 0.32;
    base.castShadow = true;
    g.add(base);

    const head = new THREE.Group();
    head.position.y = 0.65;
    head.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.36, 0.48), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35 })));

    const wheelMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5 });
    const wheelGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.06, 14);
    [-0.12, 0.12].forEach((wx) => {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0, 0.25);
      head.add(w);
      ballMachine.wheels.push(w);
    });

    const hopper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.18, 0.35, 14, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, side: THREE.DoubleSide, transparent: true, opacity: 0.6 })
    );
    hopper.position.y = 0.35;
    head.add(hopper);

    const ballMat = new THREE.MeshStandardMaterial({ color: 0xd9f99d, roughness: 0.4 });
    const ballGeo = new THREE.SphereGeometry(0.04, 10, 8);
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(ballGeo, ballMat);
      b.position.set(Math.cos(i) * 0.1, 0.28 + (i % 2) * 0.08, Math.sin(i) * 0.1);
      head.add(b);
    }

    const ledMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.8 });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 10), ledMat);
    led.position.set(0.18, 0.12, 0.25);
    head.add(led);
    ballMachine.led = ledMat;

    g.add(head);
    g.position.set(0, 0, -7.8);
    scene.add(g);
    ballMachine.group = g;
    ballMachine.head = head;

    createFloatingTag(g, new THREE.Vector3(0, 1.35, 0), '🤖 自動發球機', 'bg-rose-600', () => toggleBallMachine());
  }

  function buildMovingProps() {
    const radarBase = new THREE.Group();
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 1.1, 10), new THREE.MeshStandardMaterial({ color: 0x334155 }));
    stand.position.y = 0.55;
    radarBase.add(stand);
    radarDish = new THREE.Group();
    radarDish.position.y = 1.15;
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.12, 0.14, 16), new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.4 }));
    dish.rotation.x = Math.PI / 2;
    radarDish.add(dish);
    radarBase.add(radarDish);
    radarBase.position.set(4.1, 0, -1.6);
    scene.add(radarBase);

    droneGroup = new THREE.Group();
    droneGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.35), new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.3 })));
    const camLens = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 10), new THREE.MeshStandardMaterial({ color: 0x0f172a }));
    camLens.position.set(0, -0.09, 0.1);
    droneGroup.add(camLens);
    const propGeo = new THREE.BoxGeometry(0.26, 0.015, 0.035);
    const propMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8 });
    [[-0.28, -0.22], [0.28, -0.22], [-0.28, 0.22], [0.28, 0.22]].forEach(([px, pz]) => {
      const prop = new THREE.Mesh(propGeo, propMat);
      prop.position.set(px, 0.09, pz);
      droneGroup.add(prop);
      droneProps.push(prop);
    });
    droneGroup.position.set(0, 6.2, 0);
    scene.add(droneGroup);

    const flagMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, side: THREE.DoubleSide });
    [[-7.1, -11.0], [7.1, -11.0]].forEach(([fx, fz]) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 4.2, 8), new THREE.MeshStandardMaterial({ color: 0xe2e8f0 }));
      pole.position.set(fx, 2.1, fz);
      scene.add(pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.5, 6, 2), flagMat);
      flag.position.set(fx + 0.45, 3.85, fz);
      scene.add(flag);
      flagMeshes.push(flag);
    });
  }

  // =========================================================================
  // 7. 3D 儀表板（CanvasTexture）
  // =========================================================================
  function createDisplayBoard(id, w, h, pos, rotY, tagText, onInteract) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = Math.round(512 * (h / w));
    const ctx = canvas.getContext('2d');
    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

    const group = new THREE.Group();
    group.add(new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.5, roughness: 0.3 })
    ));
    const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
    screenMesh.position.z = 0.075;
    screenMesh.userData = { interactId: id, interactType: 'display', onInteract };
    group.add(screenMesh);
    interactiveObjects.push(screenMesh);

    if (pos[1] < 2.5) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, pos[1] - h / 2 + 0.1, 8), new THREE.MeshStandardMaterial({ color: 0x334155 }));
      leg.position.y = -(h / 2 + (pos[1] - h / 2) / 2);
      group.add(leg);
    }

    group.position.set(pos[0], pos[1], pos[2]);
    group.rotation.y = rotY;
    scene.add(group);

    createFloatingTag(group, new THREE.Vector3(0, h / 2 + 0.25, 0), tagText, 'bg-slate-800', onInteract);
    return { canvas, ctx, tex, group };
  }

  function buildDisplays() {
    Object.assign(displays.scoreboard, createDisplayBoard('scoreboard', 4.6, 1.9, [0, 4.1, -11.0], 0, '📺 LED 計分板', () => {
      playSound('click');
      flyCameraTo([0, 4.2, -4.5], [0, 4.0, -11.0], true);
      showFocusCard('3D 儀表板', '主場館大型 LED 計分板', '即時顯示雙打三組分數（發球方-接發方-發球序）、發球權指示燈與比賽時間。與教學面板的「雙打計分實驗室」完全同步連動！', [
        { label: '🔢 開啟計分實驗室', fn: () => switchTab('score') }
      ]);
      speak('這是主場館的大型 LED 計分板，會與雙打計分實驗室即時連動顯示分數與發球權。');
    }));

    Object.assign(displays.radar, createDisplayBoard('radar', 2.0, 1.35, [4.6, 1.5, -2.5], -Math.PI / 2.6, '📡 測速雷達', () => {
      playSound('click');
      flyCameraTo([2.2, 1.8, -1.3], [4.6, 1.5, -2.5], true);
      showFocusCard('3D 儀表板', '發球測速與落點雷達儀表板', '即時偵測發球機或演示擊球的球速（公里/小時）、仰角、落點座標與界內界外（IN / OUT / NVZ）判定。', [
        { label: '🤖 啟動發球機測試', fn: () => { if (!ballMachine.active) toggleBallMachine(); } }
      ]);
      speak('這是發球測速與落點雷達儀表板，啟動發球機或演示動畫時，會即時更新球速與落點判定。');
    }));

    Object.assign(displays.tactics, createDisplayBoard('tactics', 2.1, 1.4, [5.1, 1.55, 3.2], -Math.PI / 2.2, '📋 戰術規格白板', () => {
      playSound('click');
      flyCameraTo([2.5, 1.8, 3.6], [5.1, 1.55, 3.2], true);
      showFocusCard('3D 儀表板', '電子戰術與規格白板', '清楚標示標準匹克球場 44×20 英尺、廚房區 7 英尺與網高 36/34 英吋的俯視圖解。', [
        { label: '🏟️ 查看球場規格', fn: () => switchTab('court') }
      ]);
      speak('陳教練身旁的電子戰術白板，繪製了標準匹克球場的精準尺寸與非截擊區位置。');
    }));

    Object.assign(displays.env, createDisplayBoard('env', 1.9, 1.3, [5.6, 1.45, 6.2], -Math.PI / 2.4, '🌡️ 裝備與環境台', () => {
      playSound('click');
      flyCameraTo([3.0, 1.7, 6.8], [5.6, 1.45, 6.2], true);
      showFocusCard('3D 儀表板', '裝備與環境監測儀表台', '監測場館溫濕度、風速、室內 26 孔與室外 40 孔匹克球參數，以及今日練習擊球總數。', []);
      speak('這是裝備與環境監測儀表台，顯示室內 26 孔球與室外 40 孔球的差異，以及場地溫濕度與練習統計。');
    }));

    updateScoreboardCanvas();
    updateRadarCanvas();
    updateTacticsCanvas();
    updateEnvCanvas();
  }

  function updateScoreboardCanvas() {
    const { canvas, ctx, tex } = displays.scoreboard;
    if (!ctx) return;
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 20px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('PICKLEBALL LIVE SCORE', 24, 38);

    const mm = String(Math.floor(simState.elapsedSec / 60)).padStart(2, '0');
    const ss = String(simState.elapsedSec % 60).padStart(2, '0');
    ctx.textAlign = 'right';
    ctx.fillStyle = '#facc15';
    ctx.fillText(`TIME ${mm}:${ss}`, canvas.width - 24, 38);

    const [sFirst, sSecond] = servingScores();
    ctx.textAlign = 'center';
    ctx.fillStyle = simState.winner ? '#facc15' : '#a3e635';
    ctx.font = '900 72px monospace';
    ctx.fillText(`${sFirst} - ${sSecond} - ${simState.serverNum}`, canvas.width / 2, 128);

    ctx.font = 'bold 20px "Noto Sans TC", sans-serif';
    ctx.fillStyle = simState.servingTeam === 'A' ? '#38bdf8' : '#64748b';
    ctx.textAlign = 'left';
    ctx.fillText(`${simState.servingTeam === 'A' ? '● ' : '○ '}藍隊(我方): ${simState.scoreA}`, 28, 182);
    ctx.fillStyle = simState.servingTeam === 'B' ? '#f43f5e' : '#64748b';
    ctx.textAlign = 'right';
    ctx.fillText(`紅隊(對方): ${simState.scoreB}${simState.servingTeam === 'B' ? ' ●' : ' ○'}`, canvas.width - 28, 182);

    tex.needsUpdate = true;
  }

  function updateRadarCanvas() {
    const { canvas, ctx, tex, speed, angle, status, impactX, impactZ } = displays.radar;
    if (!ctx) return;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 24px "Noto Sans TC", sans-serif';
    ctx.fillText('📡 測速與落點雷達', 20, 38);

    ctx.fillStyle = '#facc15';
    ctx.font = '900 68px monospace';
    ctx.fillText(String(speed), 22, 130);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('km/h', 145, 130);

    ctx.font = '20px "Noto Sans TC", sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`擊球仰角：${angle}°`, 22, 178);

    ctx.fillStyle = status === 'IN' ? '#22c55e' : (status === 'NVZ' ? '#06b6d4' : '#ef4444');
    ctx.fillRect(22, 205, 160, 52);
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 26px sans-serif';
    ctx.fillText(`判定: ${status}`, 38, 240);

    const cx = 310, cy = 70, cw = 160, ch = 240;
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(cx, cy, cw, ch);
    ctx.fillStyle = '#06b6d4';
    ctx.fillRect(cx, cy + ch * 0.34, cw, ch * 0.32);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(cx, cy, cw, ch);
    ctx.beginPath(); ctx.moveTo(cx, cy + ch / 2); ctx.lineTo(cx + cw, cy + ch / 2); ctx.stroke();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(cx + impactX * cw, cy + impactZ * ch, 9, 0, Math.PI * 2);
    ctx.fill();

    tex.needsUpdate = true;
  }

  function updateTacticsCanvas() {
    const { canvas, ctx, tex, title } = displays.tactics;
    if (!ctx) return;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 24px "Noto Sans TC", sans-serif';
    ctx.fillText(`📋 ${title}`, 20, 38);

    const x = 40, y = 65, w = 430, h = 210;
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#06b6d4';
    ctx.fillRect(x + w * 0.34, y, w * 0.32, h);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.strokeRect(x, y, w, h);
    ctx.strokeStyle = '#facc15';
    ctx.beginPath(); ctx.moveTo(x + w / 2, y - 8); ctx.lineTo(x + w / 2, y + h + 8); ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 18px "Noto Sans TC", sans-serif';
    ctx.fillText('← 總長 44ft (13.41m) →', 160, 305);
    ctx.fillStyle = '#0e7490';
    ctx.fillText('廚房區 7ft + 7ft', 190, 330);
    tex.needsUpdate = true;
  }

  function updateEnvCanvas() {
    const { canvas, ctx, tex, shots } = displays.env;
    if (!ctx) return;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 24px "Noto Sans TC", sans-serif';
    ctx.fillText('🌡️ 裝備與環境監測台', 20, 40);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '20px "Noto Sans TC", sans-serif';
    ctx.fillText('• 室內球：26 孔（較軟、好控球）', 22, 92);
    ctx.fillText('• 室外球：40 孔（較硬、抗風佳）', 22, 128);
    ctx.fillText('• 場館溫度：24.5°C  濕度：52%', 22, 178);
    ctx.fillText('• 場內風速：1.2 m/s（微風）', 22, 214);

    ctx.fillStyle = '#a3e635';
    ctx.font = 'bold 26px "Noto Sans TC", sans-serif';
    ctx.fillText(`今日累計演示擊球：${shots} 球`, 22, 275);
    tex.needsUpdate = true;
  }

  // =========================================================================
  // 8. 演示球、光軌與物理動畫
  // =========================================================================
  function buildDemoBall() {
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 16, 14),
      new THREE.MeshStandardMaterial({ color: 0xd9f99d, emissive: 0xa3e635, emissiveIntensity: 0.35 })
    );
    ball.visible = false;
    ball.castShadow = true;
    scene.add(ball);
    demoState.ball = ball;

    // 預先配置光軌緩衝區，避免每幀重建幾何
    demoState.trailPositions = new Float32Array(TRAIL_MAX * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(demoState.trailPositions, 3).setUsage(THREE.DynamicDrawUsage));
    trailGeo.setDrawRange(0, 0);
    demoState.trailLine = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xfacc15 }));
    demoState.trailLine.frustumCulled = false;
    scene.add(demoState.trailLine);

    demoState.rippleGeo = new THREE.RingGeometry(0.12, 0.22, 24);
  }

  function resetTrail() {
    demoState.trailCount = 0;
    demoState.trailLine.geometry.setDrawRange(0, 0);
  }

  function pushTrail(p) {
    const arr = demoState.trailPositions;
    if (demoState.trailCount < TRAIL_MAX) {
      demoState.trailCount++;
    } else {
      arr.copyWithin(0, 3);
    }
    const i = (demoState.trailCount - 1) * 3;
    arr[i] = p.x; arr[i + 1] = p.y; arr[i + 2] = p.z;
    const geo = demoState.trailLine.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.setDrawRange(0, demoState.trailCount);
  }

  function spawnRipple(x, z, labelText, colorHex) {
    const ring = new THREE.Mesh(
      demoState.rippleGeo,
      new THREE.MeshBasicMaterial({ color: colorHex || 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.03, z);
    scene.add(ring);
    demoState.ripples.push({ mesh: ring, age: 0 });

    if (labelText) {
      const el = document.createElement('div');
      el.className = 'bounce-badge';
      const inner = document.createElement('span');
      inner.className = 'badge-inner';
      inner.textContent = labelText;
      el.appendChild(inner);
      $('labels-layer').appendChild(el);
      const badge = { pos: new THREE.Vector3(x, 0.35, z), el, shown: null };
      bounceBadges.push(badge);
      setTimeout(() => {
        el.remove();
        bounceBadges = bounceBadges.filter((b) => b !== badge);
      }, 3200);
    }
  }

  function clearDemoVisuals() {
    resetTrail();
    demoState.ball.visible = false;
    demoState.stepIndex = -1;
    bounceBadges.forEach((b) => b.el.remove());
    bounceBadges = [];
  }

  function setDemoDot(cls) {
    $('demo-status-dot').className = 'w-2 h-2 rounded-full ' + cls;
  }

  function startDemo(mode) {
    playSound('click');
    if (ballMachine.active) toggleBallMachine(true);
    clearDemoVisuals();
    demoState.mode = mode;
    demoState.time = 0;
    demoState.ball.visible = true;
    setDemoDot('bg-lime-400 animate-pulse');

    if (mode === 'twoBounce') {
      flyCameraTo([8.5, 6.2, 8.8], [0, 0.5, 0]);
      speak('開始示範兩次彈跳規則！發球方斜線發球，接發方必須等球落地第 1 彈才回擊；接著發球方也必須等回擊球落地第 2 彈才回擊，之後才能空中截擊！');
    } else if (mode === 'dink') {
      flyCameraTo([5.2, 3.2, 4.2], [0, 0.6, 0]);
      setHighlight('kitchen');
      speak('開始示範廚房區丁克球對拉！雙方在非截擊線後方，以柔和低弧度將球輕吊進對手廚房區，耐心尋找進攻空檔。');
    } else if (mode === 'thirdShot') {
      flyCameraTo([8.8, 5.2, 7.5], [0, 0.8, 0]);
      speak('開始示範第三拍輕吊！發球方從底線打出一記高弧度軟球，精準落入對手廚房區，讓自己能安全前進網前搶佔優勢。');
    }
  }

  function stopAllDemos() {
    playSound('click');
    demoState.mode = null;
    if (ballMachine.active) toggleBallMachine(true);
    clearDemoVisuals();
    setDemoDot('bg-slate-500');
    stopSpeech();
  }

  function toggleBallMachine(silent) {
    if (!silent) playSound('motor');
    ballMachine.active = !ballMachine.active;
    const badge = $('machine-badge');
    badge.textContent = ballMachine.active ? 'ON' : 'OFF';
    badge.className = ballMachine.active
      ? 'text-[10px] px-1.5 py-0.5 rounded bg-lime-400 text-slate-950 font-black'
      : 'text-[10px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-300';
    $('btn-machine').setAttribute('aria-pressed', String(ballMachine.active));
    ballMachine.led.color.setHex(ballMachine.active ? 0x22c55e : 0xef4444);
    ballMachine.led.emissive.setHex(ballMachine.active ? 0x22c55e : 0xef4444);

    if (ballMachine.active) {
      clearDemoVisuals();
      demoState.mode = 'machine';
      demoState.time = 0;
      demoState.ball.visible = true;
      setDemoDot('bg-rose-400 animate-pulse');
      flyCameraTo([7.5, 5.5, 9.5], [0, 0.6, -1]);
      speak('自動發球機已啟動！發球機將自動左右擺頭並連續發射匹克球，測速雷達也會即時更新球速與落點。');
    } else if (demoState.mode === 'machine') {
      demoState.mode = null;
      clearDemoVisuals();
      setDemoDot('bg-slate-500');
    }
  }

  // 演示用軌跡端點（預先建立，避免每幀配置記憶體）
  let ARC = null;
  function initArcs() {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    ARC = {
      tb0: [V(1.5, 0.85, 6.7), V(-1.4, 0.06, -4.8), 1.6],
      tb1: [V(-1.4, 0.6, -5.0), V(1.3, 0.06, 5.2), 1.5],
      tb2: [V(1.3, 0.7, 5.3), V(-0.8, 1.15, -2.4), 1.1],
      dk0: [V(-1.2, 0.55, 2.3), V(1.1, 0.06, -1.5), 0.78],
      dk1: [V(1.1, 0.55, -1.7), V(-1.2, 0.06, 1.6), 0.78],
      ts0: [V(1.5, 0.65, 6.4), V(-0.6, 0.06, -1.4), 2.25],
      mStart: V(0, 0.72, -7.5),
      mEnd: V(0, 0.06, 4.6)
    };
  }
  const _ballPos = { x: 0, y: 0, z: 0 };

  function sampleArc(arc, t, out) {
    const [p0, p1, peakY] = arc;
    out.x = p0.x + (p1.x - p0.x) * t;
    out.z = p0.z + (p1.z - p0.z) * t;
    out.y = Math.max(0.055, p0.y + (p1.y - p0.y) * t + Math.sin(t * Math.PI) * peakY);
    return out;
  }

  function enterStep(idx) {
    if (demoState.stepIndex === idx) return false;
    demoState.stepIndex = idx;
    return true;
  }

  function updateDemoPhysics(dt) {
    for (let i = demoState.ripples.length - 1; i >= 0; i--) {
      const r = demoState.ripples[i];
      r.age += dt;
      const s = 1 + r.age * 3.2;
      r.mesh.scale.set(s, s, 1);
      r.mesh.material.opacity = Math.max(0, 0.95 - r.age * 1.1);
      if (r.age > 0.9) {
        scene.remove(r.mesh);
        r.mesh.material.dispose();
        demoState.ripples.splice(i, 1);
      }
    }

    if (!demoState.mode) return;
    demoState.time += dt;
    const p = _ballPos;

    if (demoState.mode === 'twoBounce') {
      const cycle = demoState.time % 4.2;
      if (cycle < 1.3) {
        if (enterStep(0)) { resetTrail(); playSound('pop'); triggerPlayerAction('yu'); }
        sampleArc(ARC.tb0, cycle / 1.3, p);
      } else if (cycle < 2.6) {
        if (enterStep(1)) {
          playSound('bounce');
          spawnRipple(-1.4, -4.8, '第 1 彈（接發方）', 0xfacc15);
          setTimeout(() => playSound('pop'), 120);
          updateShotStats(58, 16, 'IN', 0.28, 0.16);
        }
        sampleArc(ARC.tb1, (cycle - 1.3) / 1.3, p);
      } else if (cycle < 3.8) {
        if (enterStep(2)) {
          playSound('bounce');
          spawnRipple(1.3, 5.2, '第 2 彈（發球方）', 0x4ade80);
          setTimeout(() => playSound('pop'), 120);
          updateShotStats(64, 12, 'IN', 0.72, 0.88);
        }
        sampleArc(ARC.tb2, (cycle - 2.6) / 1.2, p);
      } else {
        if (enterStep(3)) { playSound('pop'); spawnRipple(-0.8, -2.4, '✅ 可空中截擊！', 0x38bdf8); }
        p.x = -0.8; p.y = 1.15; p.z = -2.4;
      }
    } else if (demoState.mode === 'dink') {
      const cycle = demoState.time % 2.4;
      if (cycle < 1.2) {
        if (enterStep(0)) { resetTrail(); playSound('pop'); triggerPlayerAction('qing'); }
        sampleArc(ARC.dk0, cycle / 1.2, p);
      } else {
        if (enterStep(1)) {
          playSound('bounce');
          spawnRipple(1.1, -1.5, '丁克球落點 (NVZ)', 0x06b6d4);
          setTimeout(() => playSound('pop'), 100);
          updateShotStats(28, 26, 'NVZ', 0.68, 0.39);
        }
        sampleArc(ARC.dk1, (cycle - 1.2) / 1.2, p);
      }
    } else if (demoState.mode === 'thirdShot') {
      const cycle = demoState.time % 2.6;
      if (cycle < 1.9) {
        if (enterStep(0)) { resetTrail(); playSound('pop'); triggerPlayerAction('yu'); }
        sampleArc(ARC.ts0, cycle / 1.9, p);
      } else {
        if (enterStep(1)) {
          playSound('bounce');
          spawnRipple(-0.6, -1.4, '🎯 第三拍輕吊進廚房！', 0xf97316);
          updateShotStats(36, 34, 'NVZ', 0.4, 0.4);
        }
        p.x = -0.6; p.y = 0.06; p.z = -1.4;
      }
    } else if (demoState.mode === 'machine') {
      const cycle = demoState.time % 1.8;
      const targetX = Math.sin(demoState.time * 0.7) * 2.1;
      if (cycle < 1.35) {
        if (enterStep(0)) {
          resetTrail();
          playSound('pop');
          updateShotStats(Math.round(55 + Math.random() * 24), Math.round(10 + Math.random() * 8), 'IN', (targetX + 3.05) / 6.1, 0.82);
        }
        ARC.mEnd.x = targetX;
        sampleArc([ARC.mStart, ARC.mEnd, 1.35], cycle / 1.35, p);
      } else {
        if (enterStep(1)) { playSound('bounce'); spawnRipple(targetX, 4.6, '', 0x4ade80); }
        p.x = targetX; p.y = 0.06; p.z = 4.6;
      }
    }

    demoState.ball.position.set(p.x, p.y, p.z);
    pushTrail(p);
  }

  function updateShotStats(speed, angle, status, ix, iz) {
    const clamp = (v) => Math.min(0.92, Math.max(0.08, v));
    Object.assign(displays.radar, { speed, angle, status, impactX: clamp(ix), impactZ: clamp(iz) });
    updateRadarCanvas();
    displays.env.shots += 1;
    updateEnvCanvas();
  }

  // =========================================================================
  // 9. 鏡頭、版面偏移、點擊偵測與浮動標籤
  // =========================================================================

  // 依「可見區域」的長寬比放大鏡頭距離，確保手機直式也看得到完整場景
  function visibleRect() {
    const w = window.innerWidth, h = window.innerHeight;
    let left = 0, right = w, top = layout.hdrH, bottom = h;
    if (drawerOpen) {
      if (MQ_MOBILE.matches) bottom = h - layout.sheetH;
      else right = w - layout.drawerW - 16;
    }
    // 手機上資訊卡位於畫面上方，把焦點移到資訊卡下方
    const card = $('focus-card');
    if (MQ_MOBILE.matches && card && !card.classList.contains('hidden')) {
      top = Math.min(bottom - 120, Math.max(top, card.getBoundingClientRect().bottom));
    }
    return { left, right, top, bottom, w, h };
  }

  // 垂直視角涵蓋整個視窗高度；可見區域越窄或越矮，鏡頭就需要拉得越遠
  function viewScale() {
    const r = visibleRect();
    const visW = Math.max(1, r.right - r.left);
    const visH = Math.max(1, r.bottom - r.top);
    const s = Math.max(r.h / visH, r.h / visW);
    return Math.min(2.3, Math.max(1, s));
  }

  function computeViewOffset() {
    const r = visibleRect();
    viewOff.tx = r.w / 2 - (r.left + r.right) / 2;
    viewOff.ty = r.h / 2 - (r.top + r.bottom) / 2;
  }

  function applyViewOffset(dt) {
    const k = dt === undefined ? 1 : Math.min(1, dt * 7);
    const dx = viewOff.tx - viewOff.x, dy = viewOff.ty - viewOff.y;
    if (Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3 && dt !== undefined) return;
    viewOff.x += dx * k;
    viewOff.y += dy * k;
    const w = window.innerWidth, h = window.innerHeight;
    camera.setViewOffset(w, h, viewOff.x, viewOff.y, w, h);
  }

  // closeUp：特寫鏡頭只小幅拉遠，避免鏡頭穿進周邊建物
  function flyCameraTo(posArr, targetArr, closeUp) {
    if (!camera) return;
    const raw = viewScale();
    const s = closeUp ? 1 + (raw - 1) * 0.3 : raw;
    camAnim.startPos.copy(camera.position);
    camAnim.startTarget.copy(controls.target);
    camAnim.endTarget.set(targetArr[0], targetArr[1], targetArr[2]);
    camAnim.endPos.set(posArr[0], posArr[1], posArr[2]).sub(camAnim.endTarget).multiplyScalar(s).add(camAnim.endTarget);
    controls.maxDistance = Math.max(34, 34 * s);
    camAnim.progress = 0;
    camAnim.duration = MQ_REDUCED.matches ? 0.01 : 0.9;
    camAnim.active = true;
  }

  const CAM_PRESETS = {
    overview: { pos: [11.5, 9.2, 13.5], target: [0, 0.8, 0] },
    kitchen: { pos: [6.5, 4.2, 4.5], target: [0, 0.4, 0] },
    serve: { pos: [4.2, 3.0, 11.2], target: [0.5, 0.9, 2.5] },
    referee: { pos: [-7.8, 4.2, 3.8], target: [0, 2.2, -5.5] },
    top: { pos: [0.01, 19.5, 0.2], target: [0, 0, 0] }
  };

  function flyToPreset(name) {
    playSound('click');
    const p = CAM_PRESETS[name] || CAM_PRESETS.overview;
    flyCameraTo(p.pos, p.target);
  }

  function resetCameraOverview() {
    flyToPreset('overview');
    closeFocusCard();
  }

  function setHighlight(key) {
    Object.values(courtHighlights).forEach((m) => { m.material.opacity = 0; m.visible = false; });
    activeHighlightKey = key;
    if (key && courtHighlights[key]) courtHighlights[key].visible = true;
  }

  const HIGHLIGHT_INFO = {
    court: { cam: [11.5, 9.5, 13.0], target: [0, 0.4, 0], text: '標準匹克球場長 44 英尺、寬 20 英尺，單打與雙打共用同一個場地大小。' },
    kitchen: { cam: [6.2, 4.5, 4.2], target: [0, 0.3, 0], text: '這塊發亮的就是非截擊區，俗稱廚房區，距離球網兩側各 7 英尺，不可在區內空中截擊。' },
    net: { cam: [5.5, 2.2, 3.2], target: [0, 0.6, 0], text: '匹克球網兩側高 36 英吋，中央拉帶下拉至 34 英吋，中央較低 2 英吋。' },
    serveZone: { cam: [6.0, 4.8, 9.5], target: [1.5, 0.3, 4.4], text: '發球必須站在底線後，斜線發進對方的對角發球區內。' }
  };

  function highlightCourtPart(partKey, doSpeak) {
    playSound('click');
    setHighlight(partKey);
    const item = HIGHLIGHT_INFO[partKey];
    if (!item) return;
    flyCameraTo(item.cam, item.target);
    if (doSpeak !== false) speak(item.text);
    if (MQ_MOBILE.matches && drawerOpen) setDrawer(false); // 手機上收起抽屜，讓使用者看到高亮區
  }

  function setupPointerInteraction() {
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const el = renderer.domElement;
    let downX = 0, downY = 0, hoverPending = false, lastMove = null;

    const pick = (clientX, clientY) => {
      const rect = el.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactiveObjects, false);
      return hits.length ? hits[0].object.userData : null;
    };

    el.addEventListener('pointerdown', (e) => { downX = e.clientX; downY = e.clientY; });
    el.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return; // 拖曳不觸發點擊
      const hit = pick(e.clientX, e.clientY);
      if (!hit) return;
      if (hit.interactType === 'character') onInteractCharacter(hit.interactId);
      else if (hit.interactType === 'display' && hit.onInteract) hit.onInteract();
    });

    // 桌機：滑過可互動物件時顯示手指游標（每幀最多偵測一次）
    if (!IS_COARSE) {
      el.addEventListener('pointermove', (e) => {
        lastMove = e;
        if (hoverPending || e.buttons) return;
        hoverPending = true;
        requestAnimationFrame(() => {
          hoverPending = false;
          el.style.cursor = pick(lastMove.clientX, lastMove.clientY) ? 'pointer' : '';
        });
      });
    }
  }

  function createFloatingTag(obj, offset, text, bgClass, onClick) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'floating-tag';
    el.setAttribute('aria-label', text);
    const inner = document.createElement('span');
    inner.className = 'tag-inner ' + bgClass;
    inner.textContent = text;
    el.appendChild(inner);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      unlockAudio();
      onClick();
    });
    $('labels-layer').appendChild(el);
    floatingTags.push({ obj, offset, el, onClick, shown: null });
  }

  function placeLabel(item, worldPos, w, h) {
    const v = item._v || (item._v = new THREE.Vector3());
    v.copy(worldPos).project(camera);
    const visible = v.z < 1 && v.x > -1.15 && v.x < 1.15 && v.y > -1.15 && v.y < 1.25;
    if (visible !== item.shown) {
      item.el.style.visibility = visible ? 'visible' : 'hidden';
      item.shown = visible;
    }
    if (visible) {
      const x = Math.round((v.x * 0.5 + 0.5) * w);
      const y = Math.round((-v.y * 0.5 + 0.5) * h);
      if (x !== item.px || y !== item.py) {
        item.px = x; item.py = y;
        item.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
      }
    }
  }

  const _wp = { v: null };
  function updateFloatingLabels() {
    const w = window.innerWidth, h = window.innerHeight;
    const wp = _wp.v || (_wp.v = new THREE.Vector3());
    for (const item of floatingTags) {
      item.obj.getWorldPosition(wp);
      wp.add(item.offset);
      placeLabel(item, wp, w, h);
    }
    for (const b of bounceBadges) placeLabel(b, b.pos, w, h);
  }

  // =========================================================================
  // 10. UI：抽屜、分頁、資訊卡、演示面板
  // =========================================================================
  function measureLayout() {
    const header = $('app-header');
    const drawer = $('teaching-drawer');
    layout.hdrH = Math.round(header.getBoundingClientRect().bottom);
    layout.drawerW = drawer.offsetWidth;
    layout.sheetH = drawer.offsetHeight;
    const root = document.documentElement.style;
    root.setProperty('--hdr-h', layout.hdrH + 'px');
    root.setProperty('--sheet-h', layout.sheetH + 'px');
    if (camera) computeViewOffset();
  }

  function setDrawer(open, silent) {
    drawerOpen = open;
    if (!silent) playSound('click');
    $('teaching-drawer').classList.toggle('drawer-closed', !open);
    document.body.classList.toggle('drawer-open', open);
    $('drawer-btn-text').textContent = open ? (MQ_MOBILE.matches ? '收合' : '收合教學') : (MQ_MOBILE.matches ? '教學' : '開啟教學');
    $('btn-toggle-drawer').setAttribute('aria-expanded', String(open));
    if (camera) computeViewOffset();
  }

  function toggleDrawer() { setDrawer(!drawerOpen); }

  const TABS = ['court', 'rules', 'score', 'skills', 'quiz'];
  function switchTab(tabName, silent) {
    if (!TABS.includes(tabName)) return;
    if (!silent) playSound('click');
    if (!drawerOpen) setDrawer(true, true);
    if (MQ_MOBILE.matches) closeFocusCard();
    TABS.forEach((t) => {
      const active = t === tabName;
      $('tab-' + t).classList.toggle('hidden', !active);
      const btn = $('tab-btn-' + t);
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
    });
    $('drawer-content').scrollTop = 0;
    $('tab-btn-' + tabName).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function showFocusCard(badge, title, desc, actions) {
    $('focus-badge').textContent = badge;
    $('focus-title').textContent = title;
    $('focus-desc').textContent = desc;
    const actDiv = $('focus-actions');
    actDiv.replaceChildren();
    (actions || []).forEach((a) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'text-xs bg-sky-500 hover:bg-sky-600 text-white font-bold px-3 py-1.5 rounded-xl transition';
      btn.textContent = a.label;
      btn.addEventListener('click', a.fn);
      actDiv.appendChild(btn);
    });
    $('focus-card').classList.remove('hidden');
    if (MQ_COMPACT.matches) setDemoPanel(false);
    if (MQ_MOBILE.matches && drawerOpen) setDrawer(false, true);
    if (camera) computeViewOffset();
  }

  function closeFocusCard() {
    $('focus-card').classList.add('hidden');
    if (camera) computeViewOffset();
  }

  function setDemoPanel(expanded) {
    $('demo-panel').classList.toggle('collapsed', !expanded);
    $('demo-toggle').setAttribute('aria-expanded', String(expanded));
  }

  function toggleDemoPanel() {
    if (!MQ_COMPACT.matches) return;
    setDemoPanel($('demo-panel').classList.contains('collapsed'));
  }

  // =========================================================================
  // 11. 雙打計分實驗室（含 11 分、領先 2 分勝負判定）
  // =========================================================================
  function servingScores() {
    return simState.servingTeam === 'A' ? [simState.scoreA, simState.scoreB] : [simState.scoreB, simState.scoreA];
  }

  function teamName(t) { return t === 'A' ? '藍隊' : '紅隊'; }

  function renderSimUI(logText, speakText) {
    const [sFirst, sSecond] = servingScores();
    $('sim-score-display').textContent = `${sFirst} - ${sSecond} - ${simState.serverNum}`;

    const teamAEl = $('sim-team-a');
    const teamBEl = $('sim-team-b');
    teamAEl.textContent = `我方(藍隊)：${simState.scoreA} 分 ${simState.servingTeam === 'A' ? '[發球]' : ''}`;
    teamBEl.textContent = `對方(紅隊)：${simState.scoreB} 分 ${simState.servingTeam === 'B' ? '[發球]' : ''}`;
    teamAEl.className = simState.servingTeam === 'A' ? 'px-2.5 py-1 rounded-lg bg-sky-600 font-bold' : 'px-2.5 py-1 rounded-lg bg-slate-700 text-slate-300';
    teamBEl.className = simState.servingTeam === 'B' ? 'px-2.5 py-1 rounded-lg bg-rose-600 font-bold' : 'px-2.5 py-1 rounded-lg bg-slate-700 text-slate-300';

    const isEven = sFirst % 2 === 0;
    $('sim-pos-hint').textContent = simState.winner
      ? `🏆 比賽結束：${teamName(simState.winner)}獲勝！按「重置比賽」重新開始`
      : `📍 發球站位：${isEven ? '偶數分' : '奇數分'}（${sFirst}分）→ 由【${isEven ? '右側' : '左側'}發球區】發球`;
    $('sim-log').textContent = logText;

    // 藍隊發球時，同步移動小宇站位（偶數分右側，奇數分左側）
    if (characters.yu && simState.servingTeam === 'A') {
      characters.yu.root.position.x = isEven ? 1.5 : -1.5;
    }
    updateScoreboardCanvas();
    if (speakText) speak(speakText);
  }

  function checkWinner() {
    const { scoreA: a, scoreB: b } = simState;
    if ((a >= 11 || b >= 11) && Math.abs(a - b) >= 2) return a > b ? 'A' : 'B';
    return null;
  }

  function gameOverNotice() {
    playSound('wrong');
    renderSimUI(`比賽已結束（${teamName(simState.winner)}獲勝）。請按「重置比賽」開始新的一局。`, '比賽已經結束囉，請重置比賽。');
  }

  function simScorePoint() {
    if (simState.winner) return gameOverNotice();
    playSound('correct');
    if (simState.servingTeam === 'A') simState.scoreA++; else simState.scoreB++;
    const [s1, s2] = servingScores();
    const winner = checkWinner();
    if (winner) {
      simState.winner = winner;
      playSound('whistle');
      renderSimUI(`🏆 ${teamName(winner)}以 ${Math.max(simState.scoreA, simState.scoreB)} 比 ${Math.min(simState.scoreA, simState.scoreB)} 拿下這局！先得 11 分且領先 2 分即獲勝。`,
        `比賽結束！${teamName(winner)}以 ${s1} 比 ${s2} 獲勝！`);
      return;
    }
    const deuce = simState.scoreA >= 10 && simState.scoreB >= 10 ? '（已進入 10 平後的「領先 2 分」階段）' : '';
    renderSimUI(`${teamName(simState.servingTeam)}得分！發球方兩人左右互換站位，由同一位選手繼續發球。目前報分：${s1} 比 ${s2}，${simState.serverNum} 號發球手。${deuce}`,
      `${s1} 比 ${s2}，${simState.serverNum} 號發球手發球！`);
  }

  function simServeFault() {
    if (simState.winner) return gameOverNotice();
    playSound('whistle');
    if (simState.serverNum === 1) {
      simState.serverNum = 2;
      const [s1, s2] = servingScores();
      renderSimUI(`1 號發球手失誤！發球權交給同隊的 2 號發球手。報分：${s1} 比 ${s2}，2 號發球手。`,
        `換 2 號發球手，${s1} 比 ${s2}，2 號發球手發球！`);
    } else {
      simState.servingTeam = simState.servingTeam === 'A' ? 'B' : 'A';
      simState.serverNum = 1;
      const [s1, s2] = servingScores();
      renderSimUI(`2 號發球手失誤，換邊發球（Side-Out）！改由${teamName(simState.servingTeam)} 1 號發球手發球，報分：${s1} 比 ${s2}，1 號發球手。`,
        `換邊發球！${s1} 比 ${s2}，1 號發球手發球！`);
    }
  }

  function simResetGame() {
    playSound('click');
    simState = { scoreA: 0, scoreB: 0, servingTeam: 'A', serverNum: 2, elapsedSec: 0, winner: null };
    renderSimUI('比賽已重置！開局固定從「0-0-2」開始，由藍隊右側發球區發球。', '比賽重新開始，零比零，二號發球手發球！');
  }

  // =========================================================================
  // 12. 隨堂測驗（8 題，記錄最佳成績）
  // =========================================================================
  const quizData = [
    { q: '雙打比賽開局第一球，裁判應該怎麼報分？', opts: ['0-0-1', '0-0-2', '1-0-1', '0-0-0'], ans: 1,
      exp: '正確答案是 0-0-2！為了平衡先發球優勢，開局第一隊只有 1 次發球機會，直接視為 2 號發球手。' },
    { q: '標準匹克球場的總長與總寬是多少？', opts: ['44 英尺 × 20 英尺', '60 英尺 × 30 英尺', '78 英尺 × 27 英尺', '36 英尺 × 18 英尺'], ans: 0,
      exp: '標準匹克球場長 44 英尺（13.41m）、寬 20 英尺（6.10m），單雙打共用同一個場地。' },
    { q: '發球時，球越過球網後剛好壓在對方的「廚房線（非截擊線）」上，請問如何判定？', opts: ['界內好球（IN）', '重發（Let）', '發球失誤（FAULT）', '直接得分'], ans: 2,
      exp: '發球壓到廚房線直接判定為發球失誤！因為廚房線屬於非截擊區的一部分。' },
    { q: '關於「兩次彈跳規則（Two-Bounce Rule）」，下列敘述何者正確？', opts: ['球在己方場地可以彈兩次再打', '接發球方與發球方各需等球落地彈一次後，才允許空中截擊', '只有發球那球需要落地彈跳', '比賽全程禁止空中截擊'], ans: 1,
      exp: '發球過網後接發方需等球彈一次回擊，發球方也需等回擊球彈一次再打，之後雙方才可空中截擊。' },
    { q: '選手站在廚房線外完成空中截擊，球已落地得分，但選手因慣性跨進廚房區踩線，請問？', opts: ['球已成死球，算得分', '慣性踩線犯規（Momentum Fault），判定失誤', '重打此球', '僅口頭警告'], ans: 1,
      exp: '屬於慣性踩線犯規！即使球已經落地成為死球，只要因截擊慣性踩進廚房區或踩到線，依然算犯規。' },
    { q: '匹克球網的標準高度設計為何？', opts: ['兩側與中央皆為 36 英吋', '兩側 36 英吋、中央 34 英吋', '兩側 34 英吋、中央 36 英吋', '兩側 42 英吋、中央 40 英吋'], ans: 1,
      exp: '球網兩側高 36 英吋（91.4cm），中央拉帶下拉至 34 英吋（86.4cm）。' },
    { q: '室外匹克球與室內匹克球最明顯的結構差異是？', opts: ['室外球通常有 40 個較小的孔、較硬抗風', '室外球只有 12 個孔', '室內球比室外球重一倍', '兩者完全相同'], ans: 0,
      exp: '室外球為 40 個小孔、材質較硬且抗風；室內球則為 26 個大孔、材質較軟好控球。' },
    { q: '當發球方成功得分時，接下來該怎麼做？', opts: ['直接換邊發球', '發球方兩人左右互換站位，由同一人繼續發球', '由同隊另一位隊友發球', '接發球方左右互換站位'], ans: 1,
      exp: '發球方得分後，發球方兩人需左右互換站位，並由同一位選手繼續發球！' }
  ];

  let quizIdx = 0, quizScore = 0, quizAnswered = false;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function renderQuiz() {
    const container = $('quiz-container');
    const total = quizData.length;
    $('quiz-progress').textContent = `第 ${Math.min(quizIdx + 1, total)} / ${total} 題`;
    const pct = quizIdx >= total ? 100 : (quizIdx / total) * 100;
    $('quiz-bar').style.width = pct + '%';
    $('quiz-bar').parentElement.setAttribute('aria-valuenow', String(Math.round(pct)));
    container.replaceChildren();

    if (quizIdx >= total) {
      const best = Math.max(store.get('quizBest', 0), quizScore);
      store.set('quizBest', best);
      const box = el('div', 'p-5 rounded-2xl bg-gradient-to-br from-sky-500 to-emerald-500 text-white text-center space-y-3');
      box.append(
        el('div', 'text-4xl', '🏆'),
        el('div', 'font-black text-xl', '測驗完成！'),
        el('div', 'text-3xl font-black', `${quizScore} / ${total} 題答對`),
        el('p', 'text-xs opacity-90', quizScore >= 7 ? '太強了！你已經具備匹克球專業裁判水準！' : '表現很棒！可以再複習一下核心規則喔！'),
        el('p', 'text-[11px] opacity-80', `個人最佳紀錄：${best} / ${total}`)
      );
      const btn = el('button', 'bg-white text-slate-900 font-bold px-4 py-2 rounded-xl text-xs shadow', '🔄 重新測驗');
      btn.type = 'button';
      btn.dataset.action = 'restartQuiz';
      box.appendChild(btn);
      container.appendChild(box);
      return;
    }

    const item = quizData[quizIdx];
    quizAnswered = false;
    const card = el('div', 'p-3.5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-3');
    card.appendChild(el('div', 'font-bold text-slate-900 leading-snug', `Q${quizIdx + 1}. ${item.q}`));
    const opts = el('div', 'space-y-2');
    opts.setAttribute('role', 'group');
    item.opts.forEach((o, i) => {
      const b = el('button', 'w-full text-left text-xs px-3 py-2.5 rounded-xl bg-slate-50 hover:bg-sky-50 border border-slate-200 transition font-medium', `${String.fromCharCode(65 + i)}. ${o}`);
      b.type = 'button';
      b.id = 'qopt-' + i;
      b.dataset.quizOpt = String(i);
      opts.appendChild(b);
    });
    card.appendChild(opts);
    const fb = el('div', 'hidden p-3 rounded-xl text-xs leading-relaxed');
    fb.id = 'quiz-feedback';
    fb.setAttribute('aria-live', 'polite');
    card.appendChild(fb);
    const next = el('button', 'hidden w-full bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 rounded-xl text-xs transition', quizIdx === total - 1 ? '看成績 🏁' : '下一題 ➜');
    next.type = 'button';
    next.id = 'quiz-next-btn';
    next.dataset.action = 'nextQuiz';
    card.appendChild(next);
    container.appendChild(card);
  }

  function answerQuiz(choice) {
    if (quizAnswered) return;
    quizAnswered = true;
    const item = quizData[quizIdx];
    const isRight = choice === item.ans;
    if (isRight) { quizScore++; playSound('correct'); } else { playSound('wrong'); }

    document.querySelectorAll('[data-quiz-opt]').forEach((b) => { b.disabled = true; b.classList.remove('hover:bg-sky-50'); });
    // 先移除基底色再加上狀態色，避免受 CSS 產生順序影響
    const mark = (btn, ...cls) => { btn.classList.remove('bg-slate-50', 'border-slate-200'); btn.classList.add(...cls); };
    mark($('qopt-' + item.ans), 'bg-emerald-100', 'border-emerald-500', 'text-emerald-900', 'font-bold');
    if (!isRight) mark($('qopt-' + choice), 'bg-rose-100', 'border-rose-500', 'text-rose-900');

    const fb = $('quiz-feedback');
    fb.className = `p-3 rounded-xl text-xs leading-relaxed ${isRight ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'}`;
    fb.replaceChildren(el('b', '', isRight ? '✅ 答對了！' : '❌ 答錯囉！'), document.createTextNode(' ' + item.exp));
    const next = $('quiz-next-btn');
    next.classList.remove('hidden');
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest', behavior: MQ_REDUCED.matches ? 'auto' : 'smooth' });
    speak((isRight ? '答對了！' : '答錯囉！') + item.exp);
  }

  function nextQuiz() { playSound('click'); quizIdx++; renderQuiz(); }
  function restartQuiz() { playSound('click'); quizIdx = 0; quizScore = 0; renderQuiz(); }

  // =========================================================================
  // 13. 事件委派（取代 inline onclick）
  // =========================================================================
  const ACTIONS = {
    resetCamera: resetCameraOverview,
    toggleSfx, toggleTts, cycleSpeechRate, toggleDrawer,
    stopAllDemos, toggleBallMachine: () => toggleBallMachine(),
    closeFocusCard, stopSpeech, toggleDemoPanel,
    simScorePoint, simServeFault, simResetGame,
    nextQuiz, restartQuiz
  };
  const NEEDS_3D = new Set(['resetCamera', 'stopAllDemos', 'toggleBallMachine']);

  function onDelegatedClick(e) {
    const t = e.target.closest('[data-action],[data-cam],[data-light],[data-demo],[data-tab],[data-highlight],[data-speak],[data-player],[data-quiz-opt]');
    if (!t || t.disabled) return;
    const d = t.dataset;
    const ready = !!scene;
    if (d.quizOpt !== undefined) return answerQuiz(Number(d.quizOpt));
    if (d.action && ACTIONS[d.action] && (ready || !NEEDS_3D.has(d.action))) ACTIONS[d.action]();
    if (d.light) setLightingMode(d.light);
    if (d.tab) switchTab(d.tab);
    if (ready) {
      if (d.highlight) highlightCourtPart(d.highlight, !(d.demo || d.speak));
      if (d.cam) flyToPreset(d.cam);
      if (d.player) triggerPlayerAction(d.player);
      if (d.demo) startDemo(d.demo);
    }
    if (d.speak) speak(d.speak);
  }

  function onTabKeydown(e) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const cur = TABS.findIndex((t) => $('tab-btn-' + t).getAttribute('aria-selected') === 'true');
    let next = cur;
    if (e.key === 'ArrowRight') next = (cur + 1) % TABS.length;
    if (e.key === 'ArrowLeft') next = (cur - 1 + TABS.length) % TABS.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = TABS.length - 1;
    e.preventDefault();
    switchTab(TABS[next]);
    $('tab-btn-' + TABS[next]).focus();
  }

  // =========================================================================
  // 14. 主動畫迴圈
  // =========================================================================
  let scoreSecAcc = 0;

  function animate() {
    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;

    if (camAnim.active) {
      camAnim.progress += dt / camAnim.duration;
      const t = Math.min(camAnim.progress, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, ease);
      controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, ease);
      if (t >= 1) camAnim.active = false;
    }
    controls.update();
    applyViewOffset(dt);

    if (activeHighlightKey && courtHighlights[activeHighlightKey]) {
      courtHighlights[activeHighlightKey].material.opacity = 0.25 + Math.sin(elapsed * 4.5) * 0.14;
    }

    let idx = 0;
    for (const id in characters) {
      const c = characters[id];
      c.upper.position.y = 1.0 + Math.sin(elapsed * 2.2 + idx) * 0.015;
      if (c.actionTimer > 0) {
        c.actionTimer -= dt;
        c.rightArm.rotation.x = -Math.sin(c.actionTimer * 8) * 1.1;
      } else {
        c.rightArm.rotation.x += (Math.sin(elapsed * 1.8 + idx) * 0.08 - c.rightArm.rotation.x) * 0.1;
      }
      idx++;
    }

    if (ballMachine.active) {
      ballMachine.wheels.forEach((w) => (w.rotation.z += dt * 18));
      ballMachine.head.rotation.y = Math.sin(elapsed * 1.3) * 0.42;
    }
    if (radarDish) radarDish.rotation.y = Math.sin(elapsed * 1.1) * 0.7;
    if (droneGroup) {
      droneGroup.position.set(Math.cos(elapsed * 0.35) * 5.8, 6.2 + Math.sin(elapsed * 2.0) * 0.22, Math.sin(elapsed * 0.35) * 7.5);
      droneGroup.lookAt(0, 0.8, 0);
      droneProps.forEach((p) => (p.rotation.y += dt * 28));
    }
    flagMeshes.forEach((f, i) => (f.rotation.y = Math.sin(elapsed * 3.0 + i) * 0.22));

    updateDemoPhysics(dt);

    scoreSecAcc += dt;
    if (scoreSecAcc >= 1) {
      scoreSecAcc -= 1;
      simState.elapsedSec++;
      updateScoreboardCanvas();
    }

    updateFloatingLabels();
    renderer.render(scene, camera);
  }

  let resizeRaf = 0;
  function onWindowResize() {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      measureLayout();
      if (!camera) return;
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, LOW_POWER ? 1.5 : 2));
      renderer.setSize(window.innerWidth, window.innerHeight, false);
      computeViewOffset();
      applyViewOffset();
    });
  }

  // =========================================================================
  // 15. 啟動
  // =========================================================================
  function hideLoader() {
    const l = $('loader');
    l.classList.add('is-done');
    setTimeout(() => l.remove(), 600);
  }

  function showLoaderError(msg) {
    const l = $('loader');
    l.classList.add('is-error');
    $('loader-text').textContent = msg;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mt-2 bg-sky-500 hover:bg-sky-400 text-white text-xs font-bold px-4 py-2 rounded-xl';
    btn.textContent = '繼續瀏覽教學內容（無 3D）';
    btn.addEventListener('click', () => { hideLoader(); setDrawer(true, true); });
    l.appendChild(btn);
  }

  function boot() {
    // UI 先行：即使 3D 失敗，教學面板仍可使用
    renderSfxButton();
    renderTtsButton();
    if (!HAS_TTS) $('tts-group').classList.add('hidden');
    setLightingMode(prefs.light, true);
    setDemoPanel(!MQ_COMPACT.matches);
    setDrawer(drawerOpen, true);
    renderQuiz();

    document.addEventListener('click', onDelegatedClick);
    document.querySelector('[role="tablist"]').addEventListener('keydown', onTabKeydown);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeFocusCard(); stopSpeech(); }
    });
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio);
    window.addEventListener('resize', onWindowResize);
    window.addEventListener('orientationchange', onWindowResize);
    MQ_COMPACT.addEventListener && MQ_COMPACT.addEventListener('change', (e) => setDemoPanel(!e.matches));
    MQ_MOBILE.addEventListener && MQ_MOBILE.addEventListener('change', () => setDrawer(drawerOpen, true));
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => measureLayout());
      ro.observe($('app-header'));
      ro.observe($('teaching-drawer'));
    }
    measureLayout();

    // 由網址參數開啟指定單元（PWA 捷徑使用，例如 ?tab=quiz）
    const tab = new URLSearchParams(location.search).get('tab');
    if (tab && TABS.includes(tab)) switchTab(tab, true);

    if (!window.THREE || !window.THREE.OrbitControls) {
      showLoaderError('無法載入 3D 函式庫（Three.js）。請確認網路連線後重新整理；若曾開啟過本站，離線時也能使用快取版本。');
      return;
    }
    if (!webglAvailable()) {
      showLoaderError('您的瀏覽器或裝置不支援 WebGL，無法顯示 3D 球場。');
      return;
    }

    try {
      initThree();
      initArcs();
      computeViewOffset();
      applyViewOffset();
      flyCameraTo(CAM_PRESETS.overview.pos, CAM_PRESETS.overview.target);
      camAnim.progress = 1; // 開場直接就位
      camera.position.copy(camAnim.endPos);
      controls.target.copy(camAnim.endTarget);
      camAnim.active = false;
      renderSimUI($('sim-log').textContent.trim());
    } catch (err) {
      console.error(err);
      showLoaderError('3D 場景初始化失敗：' + (err && err.message ? err.message : err));
      return;
    }

    renderer.setAnimationLoop(animate);
    requestAnimationFrame(() => requestAnimationFrame(hideLoader));

    // 分頁隱藏時暫停渲染，節省電力
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        renderer.setAnimationLoop(null);
      } else {
        clock.getDelta();
        renderer.setAnimationLoop(animate);
      }
    });

    // 閒置時預先抓取 Tone.js（只下載不執行），首次點擊時可立即播放音效
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 2500));
    idle(() => { fetch(TONE_URL, { mode: 'cors' }).catch(() => {}); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
