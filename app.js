(() => {
  'use strict';

  /* ==========================================================================
   * CONFIGURACIÓN GENERAL Y LÍMITES ESTRICTOS DE RENDIMIENTO
   * ========================================================================== */
  const CONFIG = {
    maxDpr: 1.5,            // Límite estricto de devicePixelRatio para HiDPI
    maxDt: 0.05,            // Clamping de delta time (s)
    treeParticles: 4600,    // <= 5000 partículas para el árbol pseudo-3D
    sparkPoolSize: 1500,    // Pool fijo (1200–1800) para chispas y fuegos artificiales
    twinkleStars: 46,       // Estrellas con titileo suave sobre el fondo pre-renderizado
    stableFps: 30,          // Cadencia relajada en estado final estable (bajo consumo)

    // Cronología exacta (en segundos) — termina en estado estable sin escenas extra
    tTreeEnd: 5.1,          // Fin de formación del árbol
    tStarStart: 4.35,       // Aparición de la estrella en la punta
    tStarEnd: 5.25,
    tGiftsStart: 5.05,      // Aparición escalonada de regalos
    tGiftsEnd: 7.45,
    tAscentStart: 7.55,     // Ascenso de la luz hacia el centro superior
    tAscentEnd: 9.15,
    tMainBurst: 9.15,       // Detonación principal
    tMessageStart: 9.65,    // Revelación limpia de "Feliz Navidad mi amor"
    tMessageEnd: 12.2,
    tEnvelopeAppear: 15.3,  // Aparición del sobre sellado al culminar las explosiones
    tStableStart: 16.0      // Entrada al estado estable de bajo consumo
  };

  // Paleta de sprites pre-renderizados (sin ctx.shadowBlur en tiempo real)
  const SPRITE_COLORS = [
    { name: 'pineDark',   core: '#8bf0b8', mid: '#1e8a56', edge: 'rgba(14, 92, 56, 0)' },      // 0
    { name: 'pineBright', core: '#d9ffe8', mid: '#34b876', edge: 'rgba(26, 138, 86, 0)' },     // 1
    { name: 'gold',       core: '#fff9e0', mid: '#f6c453', edge: 'rgba(235, 168, 42, 0)' },    // 2
    { name: 'champagne',  core: '#ffffff', mid: '#ffe4b5', edge: 'rgba(255, 206, 130, 0)' },   // 3
    { name: 'ruby',       core: '#ffd6dd', mid: '#e84158', edge: 'rgba(210, 32, 62, 0)' },     // 4
    { name: 'iceBlue',    core: '#eef8ff', mid: '#7ac7ff', edge: 'rgba(84, 172, 245, 0)' },    // 5
    { name: 'rose',       core: '#fff0f4', mid: '#ff87a8', edge: 'rgba(245, 92, 140, 0)' },    // 6
    { name: 'amber',      core: '#fff3d6', mid: '#ff9d42', edge: 'rgba(240, 118, 28, 0)' }     // 7
  ];

  // Colores planos para estelas cortas de chispas (cero asignaciones de string por frame)
  const TRAIL_HEX = [
    '#78e8ae', // 0
    '#aafcd2', // 1
    '#ffd876', // 2 gold
    '#ffeec6', // 3 champagne
    '#ff6c80', // 4 ruby
    '#9cdaff', // 5 iceBlue
    '#ffa4c2', // 6 rose
    '#ffb866'  // 7 amber
  ];

  /* ==========================================================================
   * UTILIDADES MATEMÁTICAS (SIN ASIGNACIONES)
   * ========================================================================== */
  const TAU = Math.PI * 2;

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function easeOutCubic(t) {
    const inv = 1 - t;
    return 1 - inv * inv * inv;
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) * 0.5;
  }

  function easeOutBack(t) {
    const c1 = 1.65;
    const c3 = c1 + 1;
    const x = t - 1;
    return 1 + c3 * x * x * x + c1 * x * x;
  }

  // PRNG determinista ligero para resultados consistentes en el fondo y el árbol
  function createRng(seed) {
    let s = seed >>> 0;
    return function next() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ==========================================================================
   * GENERADOR DE SPRITES OFF-SCREEN (CERO shadowBlur EN TIEMPO REAL)
   * ========================================================================== */
  function createGlowSprite(size, coreColor, midColor, edgeColor) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const half = size * 0.5;

    const grad = g.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, coreColor);
    grad.addColorStop(0.24, coreColor);
    grad.addColorStop(0.48, midColor);
    grad.addColorStop(1.0, edgeColor);

    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function createGlyphSprite(size, coreColor, midColor, edgeColor) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const half = size * 0.5;

    // Halo suave de base
    const grad = g.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, midColor);
    grad.addColorStop(0.55, edgeColor);
    grad.addColorStop(1.0, edgeColor);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);

    // Glifo en forma de destello de 4 puntas (✦)
    const rOut = half * 0.86;
    const rIn = half * 0.2;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) * 0.25;
      const rad = i % 2 === 0 ? rOut : rIn;
      const x = half + Math.cos(ang) * rad;
      const y = half + Math.sin(ang) * rad;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fillStyle = coreColor;
    g.fill();
    return c;
  }

  function createStarburstSprite(size) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const half = size * 0.5;

    // Halo radial cálido
    const halo = g.createRadialGradient(half, half, 0, half, half, half);
    halo.addColorStop(0.0, 'rgba(255, 253, 240, 1)');
    halo.addColorStop(0.14, 'rgba(255, 236, 175, 0.92)');
    halo.addColorStop(0.38, 'rgba(255, 198, 92, 0.35)');
    halo.addColorStop(0.72, 'rgba(255, 176, 66, 0.08)');
    halo.addColorStop(1.0, 'rgba(255, 165, 50, 0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, size, size);

    // Rayos principales (cruz)
    g.save();
    g.translate(half, half);
    const drawRay = (len, width, alpha) => {
      const rg = g.createLinearGradient(-len, 0, len, 0);
      rg.addColorStop(0, 'rgba(255, 240, 196, 0)');
      rg.addColorStop(0.5, `rgba(255, 252, 232, ${alpha})`);
      rg.addColorStop(1, 'rgba(255, 240, 196, 0)');
      g.fillStyle = rg;
      g.beginPath();
      g.ellipse(0, 0, len, width, 0, 0, TAU);
      g.fill();
    };

    drawRay(half * 0.92, half * 0.045, 0.95);
    g.rotate(Math.PI * 0.5);
    drawRay(half * 0.92, half * 0.045, 0.95);
    g.rotate(Math.PI * 0.25);
    drawRay(half * 0.56, half * 0.03, 0.65);
    g.rotate(Math.PI * 0.5);
    drawRay(half * 0.56, half * 0.03, 0.65);
    g.restore();

    return c;
  }

  function createFlashSprite(size, inner, mid) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const half = size * 0.5;
    const grad = g.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, inner);
    grad.addColorStop(0.35, mid);
    grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  /* ==========================================================================
   * INICIALIZACIÓN DEL CANVAS Y ESTADO PRINCIPAL
   * ========================================================================== */
  const canvas = document.getElementById('scene');
  const ctx = canvas.getContext('2d', { alpha: false });
  const replayBtn = document.getElementById('replayBtn');
  const openLetterCornerBtn = document.getElementById('openLetterCornerBtn');
  const envelopeLayer = document.getElementById('envelopeLayer');
  const envelopeBtn = document.getElementById('envelopeBtn');
  const letterModal = document.getElementById('letterModal');
  const letterBackdrop = document.getElementById('letterBackdrop');
  const closeLetterBtn = document.getElementById('closeLetterBtn');

  let viewW = 1280;
  let viewH = 720;
  let dpr = 1;

  // Geometría responsiva de la escena (recalculada solo en resize)
  const layout = {
    cx: 640,
    horizonY: 612,
    treeBaseY: 608,
    treeTipY: 266,
    treeHeight: 342,
    treeRadius: 124,
    focal: 680,
    burstCenterX: 640,
    burstCenterY: 168
  };

  // Sprites cacheados una sola vez
  const sprites = {
    dots: SPRITE_COLORS.map((c) => createGlowSprite(24, c.core, c.mid, c.edge)),
    glyphs: SPRITE_COLORS.map((c) => createGlyphSprite(28, c.core, c.mid, c.edge)),
    starburst: createStarburstSprite(144),
    flashGold: createFlashSprite(128, 'rgba(255, 248, 224, 0.85)', 'rgba(255, 198, 102, 0.28)'),
    flashRose: createFlashSprite(128, 'rgba(255, 236, 244, 0.80)', 'rgba(255, 130, 168, 0.25)'),
    treeGlow: createFlashSprite(160, 'rgba(255, 214, 138, 0.24)', 'rgba(42, 132, 92, 0.12)')
  };

  // Capas offscreen (se regeneran SOLO al redimensionar)
  const bgCanvas = document.createElement('canvas');
  const bgCtx = bgCanvas.getContext('2d', { alpha: false });

  const textCanvas = document.createElement('canvas');
  const textCtx = textCanvas.getContext('2d');
  let textLogicalW = 600;
  let textLogicalH = 190;

  /* ==========================================================================
   * 1. ESTRELLAS TITILANTES (ARRAYS PLANOS)
   * ========================================================================== */
  const twinkleX = new Float32Array(CONFIG.twinkleStars);
  const twinkleY = new Float32Array(CONFIG.twinkleStars);
  const twinkleSize = new Float32Array(CONFIG.twinkleStars);
  const twinklePhase = new Float32Array(CONFIG.twinkleStars);
  const twinkleSpeed = new Float32Array(CONFIG.twinkleStars);
  const twinkleColor = new Uint8Array(CONFIG.twinkleStars);

  function initTwinkleStars() {
    const rng = createRng(20261224);
    for (let i = 0; i < CONFIG.twinkleStars; i++) {
      twinkleX[i] = rng();
      twinkleY[i] = 0.03 + rng() * 0.64;
      twinkleSize[i] = 5 + rng() * 8;
      twinklePhase[i] = rng() * TAU;
      twinkleSpeed[i] = 1.1 + rng() * 2.1;
      twinkleColor[i] = rng() < 0.72 ? 3 : rng() < 0.88 ? 5 : 2;
    }
  }

  /* ==========================================================================
   * 2. ÁRBOL NAVIDEÑO DE PARTÍCULAS/GLIFOS (ARRAYS PLANOS <= 5000)
   * ========================================================================== */
  const N_TREE = CONFIG.treeParticles;
  const treeYNorm = new Float32Array(N_TREE);     // 0 (base) -> 1 (punta)
  const treeRadNorm = new Float32Array(N_TREE);   // radio relativo al radio base
  const treeAngle = new Float32Array(N_TREE);     // ángulo cilíndrico inicial
  const treeSize = new Float32Array(N_TREE);      // tamaño base en px lógicos
  const treePhase = new Float32Array(N_TREE);     // fase de destello
  const treeReveal = new Float32Array(N_TREE);    // instante (s) en que nace la partícula
  const treeColor = new Uint8Array(N_TREE);       // índice en SPRITE_COLORS
  const treeKind = new Uint8Array(N_TREE);        // 0 = punto suave, 1 = glifo destello, 2 = esfera/adorno

  function initTreeParticles() {
    const rng = createRng(12252026);
    const tiers = 7.0;

    for (let i = 0; i < N_TREE; i++) {
      const p = i / N_TREE;
      let yNorm;
      let rNorm;
      let angle;
      let size;
      let color;
      let kind;

      if (p < 0.64) {
        // Capa principal: follaje cónico escalonado con ramas orgánicas
        // Distribución más densa hacia la base para mantener volumen uniforme
        yNorm = 1 - Math.sqrt(1 - rng());
        const cone = Math.pow(1 - yNorm, 0.94);
        const tierWave = 0.86 + 0.19 * Math.abs(Math.sin(yNorm * tiers * Math.PI));
        const radialShell = 0.25 + 0.75 * Math.pow(rng(), 0.42);
        rNorm = cone * tierWave * radialShell;
        angle = rng() * TAU;
        size = 3.2 + rng() * 3.8;
        color = rng() < 0.56 ? 0 : rng() < 0.88 ? 1 : 3;
        kind = rng() < 0.14 ? 1 : 0;
      } else if (p < 0.82) {
        // Guirnalda doble en espiral dorada / champán
        const t = (p - 0.64) / 0.18;
        const strand = i & 1;
        yNorm = clamp01(t + (rng() - 0.5) * 0.018);
        const cone = Math.pow(1 - yNorm, 0.94);
        const tierWave = 0.92 + 0.12 * Math.abs(Math.sin(yNorm * tiers * Math.PI));
        rNorm = cone * tierWave * (0.97 + (rng() - 0.5) * 0.08);
        angle = yNorm * 6.5 * TAU + strand * Math.PI + (rng() - 0.5) * 0.24;
        size = 4.2 + rng() * 4.4;
        color = rng() < 0.68 ? 2 : 3;
        kind = rng() < 0.42 ? 1 : 0;
      } else if (p < 0.92) {
        // Adornos luminosos (esferas rubí, doradas, azul hielo y perla)
        yNorm = 0.04 + (1 - Math.sqrt(1 - rng())) * 0.88;
        const cone = Math.pow(1 - yNorm, 0.94);
        const tierWave = 0.92 + 0.14 * Math.abs(Math.sin(yNorm * tiers * Math.PI));
        rNorm = cone * tierWave * (0.94 + rng() * 0.1);
        angle = rng() * TAU;
        size = 7.2 + rng() * 4.6;
        const cRoll = rng();
        color = cRoll < 0.36 ? 4 : cRoll < 0.68 ? 2 : cRoll < 0.86 ? 3 : 5;
        kind = 2;
      } else {
        // Glifos destellantes y nieve fina alrededor de la silueta
        yNorm = rng() * 0.98;
        const cone = Math.pow(1 - yNorm, 0.94);
        rNorm = cone * (0.85 + rng() * 0.34);
        angle = rng() * TAU;
        size = 5.4 + rng() * 5.0;
        color = rng() < 0.55 ? 3 : rng() < 0.82 ? 2 : 5;
        kind = 1;
      }

      treeYNorm[i] = yNorm;
      treeRadNorm[i] = rNorm;
      treeAngle[i] = angle;
      treeSize[i] = size;
      treePhase[i] = rng() * TAU;
      treeColor[i] = color;
      treeKind[i] = kind;

      // Construcción ascendente en espiral suave (de base a punta)
      const spiralDelay = ((angle % TAU + TAU) % TAU) / TAU * 0.36;
      const baseTime = 0.18 + yNorm * 4.05 + spiralDelay + (rng() - 0.5) * 0.25;
      treeReveal[i] = Math.max(0.08, Math.min(CONFIG.tTreeEnd - 0.35, baseTime));
    }
  }

  /* ==========================================================================
   * 3. REGALOS ESCALONADOS ALREDEDOR DE LA BASE DEL ÁRBOL
   * ========================================================================== */
  const gifts = [
    // Fila trasera ligeramente desplazada para sensación de profundidad
    { xOff: -0.96, yOff: -0.02, w: 34, h: 28, d: 11, body: '#1f4b7a', shade: '#143357', lid: '#2a5f96', ribbon: '#f3cf7a', start: 5.10, popped: false },
    { xOff:  0.94, yOff: -0.03, w: 36, h: 30, d: 12, body: '#7c1f35', shade: '#541222', lid: '#992842', ribbon: '#f7d98c', start: 5.38, popped: false },
    { xOff: -0.48, yOff: -0.05, w: 30, h: 32, d: 10, body: '#185e46', shade: '#0f3f2f', lid: '#207558', ribbon: '#f2c86b', start: 5.66, popped: false },
    { xOff:  0.48, yOff: -0.05, w: 32, h: 26, d: 10, body: '#b33043', shade: '#7d1e2d', lid: '#cc3b50', ribbon: '#ffe8b8', start: 5.94, popped: false },
    // Fila delantera protagonista
    { xOff: -0.72, yOff:  0.04, w: 42, h: 34, d: 13, body: '#a82336', shade: '#731624', lid: '#c42e44', ribbon: '#f8d47c', start: 6.20, popped: false },
    { xOff:  0.70, yOff:  0.04, w: 40, h: 32, d: 13, body: '#1e6b52', shade: '#124a38', lid: '#278265', ribbon: '#ffd88a', start: 6.46, popped: false },
    { xOff: -0.18, yOff:  0.07, w: 46, h: 35, d: 14, body: '#c48d2c', shade: '#8c6118', lid: '#dba33d', ribbon: '#9e1c30', start: 6.72, popped: false },
    { xOff:  0.24, yOff:  0.06, w: 36, h: 28, d: 11, body: '#efe3cd', shade: '#c2b298', lid: '#fff6e6', ribbon: '#b8253a', start: 6.96, popped: false }
  ];

  /* ==========================================================================
   * 4. POOL REUTILIZABLE DE CHISPAS Y FUEGOS ARTIFICIALES (CERO GC)
   * ========================================================================== */
  const MAX_SPARKS = CONFIG.sparkPoolSize;
  const spActive = new Uint8Array(MAX_SPARKS);
  const spX = new Float32Array(MAX_SPARKS);
  const spY = new Float32Array(MAX_SPARKS);
  const spPx = new Float32Array(MAX_SPARKS);
  const spPy = new Float32Array(MAX_SPARKS);
  const spVx = new Float32Array(MAX_SPARKS);
  const spVy = new Float32Array(MAX_SPARKS);
  const spLife = new Float32Array(MAX_SPARKS);
  const spMaxLife = new Float32Array(MAX_SPARKS);
  const spDrag = new Float32Array(MAX_SPARKS);
  const spGravity = new Float32Array(MAX_SPARKS);
  const spSize = new Float32Array(MAX_SPARKS);
  const spColor = new Uint8Array(MAX_SPARKS);
  const spTwinkle = new Uint8Array(MAX_SPARKS);
  let spCursor = 0;

  // Destellos radiales de detonación (pool fijo muy pequeño)
  const MAX_FLASHES = 10;
  const flActive = new Uint8Array(MAX_FLASHES);
  const flX = new Float32Array(MAX_FLASHES);
  const flY = new Float32Array(MAX_FLASHES);
  const flAge = new Float32Array(MAX_FLASHES);
  const flDuration = new Float32Array(MAX_FLASHES);
  const flRadius = new Float32Array(MAX_FLASHES);
  const flKind = new Uint8Array(MAX_FLASHES); // 0 = gold, 1 = rose

  // Coreografía de explosiones radiales (solo durante la fase de fuegos artificiales)
  const fireworkSchedule = [
    { time: 9.15,  rx:  0.00, ry:  0.00, count: 230, speed: 1.08, colors: [2, 3, 6],    flashKind: 0, fired: false }, // Detonación central principal
    { time: 9.85,  rx: -0.24, ry: -0.04, count: 155, speed: 0.90, colors: [6, 3, 2],    flashKind: 1, fired: false },
    { time: 10.45, rx:  0.25, ry: -0.03, count: 155, speed: 0.92, colors: [2, 7, 3],    flashKind: 0, fired: false },
    { time: 11.20, rx: -0.14, ry: -0.09, count: 145, speed: 0.86, colors: [3, 5, 2],    flashKind: 0, fired: false },
    { time: 11.85, rx:  0.15, ry: -0.09, count: 145, speed: 0.86, colors: [4, 6, 3],    flashKind: 1, fired: false },
    { time: 12.60, rx: -0.31, ry:  0.04, count: 135, speed: 0.82, colors: [2, 3, 7],    flashKind: 0, fired: false },
    { time: 13.30, rx:  0.30, ry:  0.03, count: 145, speed: 0.84, colors: [6, 2, 3],    flashKind: 1, fired: false }
  ];

  function spawnSpark(x, y, vx, vy, maxLife, colorIdx, size, drag, gravity, twinkle) {
    // Busca una ranura libre sin asignar memoria
    for (let tries = 0; tries < MAX_SPARKS; tries++) {
      const idx = spCursor;
      spCursor = (spCursor + 1) % MAX_SPARKS;
      if (spActive[idx] === 0) {
        spActive[idx] = 1;
        spX[idx] = x;
        spY[idx] = y;
        spPx[idx] = x;
        spPy[idx] = y;
        spVx[idx] = vx;
        spVy[idx] = vy;
        spLife[idx] = 0;
        spMaxLife[idx] = maxLife;
        spDrag[idx] = drag;
        spGravity[idx] = gravity;
        spSize[idx] = size;
        spColor[idx] = colorIdx;
        spTwinkle[idx] = twinkle;
        return;
      }
    }
    // Si el pool está lleno, recicla el cursor actual para mantener el límite estricto
    const idx = spCursor;
    spCursor = (spCursor + 1) % MAX_SPARKS;
    spActive[idx] = 1;
    spX[idx] = x;
    spY[idx] = y;
    spPx[idx] = x;
    spPy[idx] = y;
    spVx[idx] = vx;
    spVy[idx] = vy;
    spLife[idx] = 0;
    spMaxLife[idx] = maxLife;
    spDrag[idx] = drag;
    spGravity[idx] = gravity;
    spSize[idx] = size;
    spColor[idx] = colorIdx;
    spTwinkle[idx] = twinkle;
  }

  function spawnFlash(x, y, radius, duration, kind) {
    for (let i = 0; i < MAX_FLASHES; i++) {
      if (flActive[i] === 0) {
        flActive[i] = 1;
        flX[i] = x;
        flY[i] = y;
        flAge[i] = 0;
        flDuration[i] = duration;
        flRadius[i] = radius;
        flKind[i] = kind;
        return;
      }
    }
  }

  function triggerFireworkBurst(x, y, count, speedScale, colors, flashKind) {
    const baseVel = Math.min(viewW, viewH) * 0.30 * speedScale;
    spawnFlash(x, y, Math.min(viewW, viewH) * 0.28 * speedScale, 0.55, flashKind);

    for (let i = 0; i < count; i++) {
      // Distribución radial con doble corona (anillo exterior brillante + núcleo cálido)
      const isInner = i >= count * 0.68;
      const angle = (i / (isInner ? count * 0.32 : count * 0.68)) * TAU + (Math.random() - 0.5) * 0.14;
      const speedJitter = isInner ? (0.34 + Math.random() * 0.32) : (0.68 + Math.random() * 0.42);
      const speed = baseVel * speedJitter;
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed;
      const maxLife = isInner ? (0.85 + Math.random() * 0.55) : (1.15 + Math.random() * 0.72);
      const col = colors[i % colors.length];
      const size = isInner ? (4.5 + Math.random() * 3.0) : (5.5 + Math.random() * 3.6);
      const drag = isInner ? 2.4 : 1.95;
      const grav = 68 + Math.random() * 34;
      const twinkle = Math.random() < 0.45 ? 1 : 0;

      spawnSpark(x, y, vx, vy, maxLife, col, size, drag, grav, twinkle);
    }
  }

  function triggerMiniSparkle(x, y, count, colorIdx) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const spd = 28 + Math.random() * 75;
      spawnSpark(
        x,
        y,
        Math.cos(a) * spd,
        Math.sin(a) * spd - 30,
        0.55 + Math.random() * 0.45,
        colorIdx,
        4.2 + Math.random() * 3.0,
        2.5,
        85,
        1
      );
    }
  }

  // Efectos de partículas para la aparición, rotura del sello y apertura de la carta
  function triggerEnvelopeEffect(x, y, style) {
    if (style === 'appear') {
      spawnFlash(x, y, 125, 0.55, 0);
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * TAU + (Math.random() - 0.5) * 0.2;
        const spd = 45 + Math.random() * 110;
        spawnSpark(
          x + (Math.random() - 0.5) * 40,
          y + (Math.random() - 0.5) * 20,
          Math.cos(a) * spd,
          Math.sin(a) * spd - 22,
          0.75 + Math.random() * 0.55,
          i % 3 === 0 ? 3 : 2,
          4.5 + Math.random() * 3.2,
          2.2,
          42,
          1
        );
      }
      return;
    }

    if (style === 'tear') {
      // Estallido nítido al romperse el sello de lacre y rasgarse el sobre
      spawnFlash(x, y, 155, 0.48, 1);
      for (let i = 0; i < 92; i++) {
        const a = Math.random() * TAU;
        const spd = 75 + Math.random() * 210;
        const col = i % 5 === 0 ? 4 : i % 3 === 0 ? 6 : i % 2 === 0 ? 2 : 3;
        spawnSpark(
          x + (Math.random() - 0.5) * 24,
          y + (Math.random() - 0.5) * 14,
          Math.cos(a) * spd,
          Math.sin(a) * spd - 45,
          0.65 + Math.random() * 0.65,
          col,
          4.6 + Math.random() * 3.8,
          2.05,
          115,
          1
        );
      }
      return;
    }

    if (style === 'emerge') {
      // Cascada dorada ascendente mientras sale la carta del sobre
      spawnFlash(x, y - 24, 185, 0.62, 0);
      for (let i = 0; i < 72; i++) {
        const spreadAngle = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.45;
        const spd = 90 + Math.random() * 175;
        spawnSpark(
          x + (Math.random() - 0.5) * 65,
          y - 10,
          Math.cos(spreadAngle) * spd,
          Math.sin(spreadAngle) * spd,
          0.85 + Math.random() * 0.72,
          i % 4 === 0 ? 6 : i % 2 === 0 ? 2 : 3,
          4.8 + Math.random() * 3.4,
          1.85,
          62,
          1
        );
      }
      return;
    }

    // Destello envolvente al aparecer la carta en el centro
    spawnFlash(x, y, Math.min(viewW, viewH) * 0.34, 0.7, 0);
    for (let i = 0; i < 84; i++) {
      const a = (i / 84) * TAU + (Math.random() - 0.5) * 0.14;
      const spd = 90 + Math.random() * 165;
      spawnSpark(
        x,
        y,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        0.9 + Math.random() * 0.65,
        i % 3 === 0 ? 6 : i % 2 === 0 ? 2 : 3,
        4.6 + Math.random() * 3.2,
        2.15,
        36,
        1
      );
    }
  }

  /* ==========================================================================
   * PRE-RENDER DEL FONDO NOCTURNO (CIELO, ESTRELLAS, LUNA Y HORIZONTE URBANO)
   * ========================================================================== */
  function renderStaticBackground() {
    bgCanvas.width = Math.round(viewW * dpr);
    bgCanvas.height = Math.round(viewH * dpr);
    bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = viewW;
    const h = viewH;
    const horizonY = layout.horizonY;

    // 1. Degradado nocturno profundo con suave bruma cálida cerca del horizonte
    const sky = bgCtx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0.0, '#020510');
    sky.addColorStop(0.32, '#060f24');
    sky.addColorStop(0.66, '#0d1b38');
    sky.addColorStop(0.84, '#182848');
    sky.addColorStop(1.0, '#070c18');
    bgCtx.fillStyle = sky;
    bgCtx.fillRect(0, 0, w, h);

    // Resplandor atmosférico sutil detrás de la silueta urbana
    const haze = bgCtx.createRadialGradient(
      layout.cx, horizonY, 10,
      layout.cx, horizonY, Math.max(w * 0.56, 360)
    );
    haze.addColorStop(0.0, 'rgba(54, 84, 134, 0.22)');
    haze.addColorStop(0.55, 'rgba(26, 44, 78, 0.10)');
    haze.addColorStop(1.0, 'rgba(8, 16, 34, 0)');
    bgCtx.fillStyle = haze;
    bgCtx.fillRect(0, 0, w, h);

    // 2. Campo estelar estático (muchas estrellas diminutas con costo cero por frame)
    const rng = createRng(987654321);
    const starCount = Math.min(240, Math.max(120, Math.round((w * h) / 6200)));
    for (let i = 0; i < starCount; i++) {
      const sx = rng() * w;
      const sy = rng() * (horizonY * 0.88);
      const sr = 0.45 + rng() * 1.15;
      const alpha = (0.22 + rng() * 0.65) * (1 - (sy / horizonY) * 0.45);
      const tint = rng();
      if (tint < 0.72) bgCtx.fillStyle = `rgba(232, 240, 255, ${alpha.toFixed(3)})`;
      else if (tint < 0.88) bgCtx.fillStyle = `rgba(255, 236, 200, ${alpha.toFixed(3)})`;
      else bgCtx.fillStyle = `rgba(186, 220, 255, ${alpha.toFixed(3)})`;
      bgCtx.beginPath();
      bgCtx.arc(sx, sy, sr, 0, TAU);
      bgCtx.fill();
    }

    // 3. Luna suave con halo atmosférico en el cuadrante superior izquierdo
    const moonX = w * (w < 640 ? 0.15 : 0.13);
    const moonY = h * (w < 640 ? 0.095 : 0.145);
    const moonR = Math.max(18, Math.min(34, Math.min(w, h) * 0.042));

    const moonHalo = bgCtx.createRadialGradient(moonX, moonY, moonR * 0.4, moonX, moonY, moonR * 4.4);
    moonHalo.addColorStop(0.0, 'rgba(255, 245, 214, 0.34)');
    moonHalo.addColorStop(0.28, 'rgba(225, 234, 255, 0.14)');
    moonHalo.addColorStop(0.65, 'rgba(140, 174, 230, 0.04)');
    moonHalo.addColorStop(1.0, 'rgba(140, 174, 230, 0)');
    bgCtx.fillStyle = moonHalo;
    bgCtx.beginPath();
    bgCtx.arc(moonX, moonY, moonR * 4.4, 0, TAU);
    bgCtx.fill();

    // Disco lunar suave
    const moonDisc = bgCtx.createRadialGradient(
      moonX - moonR * 0.25, moonY - moonR * 0.22, moonR * 0.1,
      moonX, moonY, moonR
    );
    moonDisc.addColorStop(0.0, '#fffdf5');
    moonDisc.addColorStop(0.7, '#f7ebd1');
    moonDisc.addColorStop(1.0, '#d8cba8');
    bgCtx.fillStyle = moonDisc;
    bgCtx.beginPath();
    bgCtx.arc(moonX, moonY, moonR, 0, TAU);
    bgCtx.fill();

    // Sutiles marcas lunares (cráteres muy suaves)
    bgCtx.fillStyle = 'rgba(180, 168, 144, 0.16)';
    bgCtx.beginPath();
    bgCtx.arc(moonX + moonR * 0.24, moonY - moonR * 0.12, moonR * 0.24, 0, TAU);
    bgCtx.arc(moonX - moonR * 0.18, moonY + moonR * 0.26, moonR * 0.18, 0, TAU);
    bgCtx.arc(moonX + moonR * 0.05, moonY + moonR * 0.10, moonR * 0.12, 0, TAU);
    bgCtx.fill();

    // 4. Silueta urbana minimalista en dos planos de profundidad
    const cityRng = createRng(424242);

    // Plano lejano (colinas / edificios suaves)
    bgCtx.fillStyle = '#0a152b';
    bgCtx.beginPath();
    bgCtx.moveTo(0, horizonY);
    let x = 0;
    while (x < w) {
      const bw = 28 + cityRng() * 58;
      // Deja el centro ligeramente más bajo para enmarcar mejor el árbol
      const distCenter = Math.abs((x + bw * 0.5) - layout.cx) / (w * 0.5);
      const maxH = (26 + distCenter * 46) * (h / 720);
      const bh = 14 + cityRng() * maxH;
      bgCtx.rect(x, horizonY - bh, bw + 1, bh);
      x += bw + cityRng() * 6;
    }
    bgCtx.fill();

    // Plano cercano minimalista + diminutas ventanas cálidas lejanas
    bgCtx.fillStyle = '#050b18';
    x = -8;
    const windows = [];
    while (x < w + 8) {
      const bw = 22 + cityRng() * 44;
      const distCenter = Math.abs((x + bw * 0.5) - layout.cx) / (w * 0.5);
      const maxH = (18 + distCenter * 38) * (h / 720);
      const bh = 10 + cityRng() * maxH;
      const topY = horizonY - bh;

      bgCtx.fillRect(x, topY, bw + 1, bh + 2);

      // Pequeños tejados inclinados ocasionales para toque acogedor
      if (cityRng() < 0.25 && bw < 42) {
        bgCtx.beginPath();
        bgCtx.moveTo(x, topY);
        bgCtx.lineTo(x + bw * 0.5, topY - 7);
        bgCtx.lineTo(x + bw, topY);
        bgCtx.closePath();
        bgCtx.fill();
      }

      // Ventanas cálidas muy discretas
      if (bh > 20 && cityRng() < 0.65) {
        const cols = Math.max(1, Math.floor((bw - 8) / 9));
        const rows = Math.max(1, Math.floor((bh - 10) / 10));
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (cityRng() < 0.24) {
              windows.push(x + 5 + c * 9, topY + 6 + r * 10);
            }
          }
        }
      }
      x += bw + 1 + cityRng() * 5;
    }

    bgCtx.fillStyle = 'rgba(255, 214, 146, 0.36)';
    for (let i = 0; i < windows.length; i += 2) {
      bgCtx.fillRect(windows[i], windows[i + 1], 2.2, 3.2);
    }

    // 5. Plano inferior nevado / reflectante sutil bajo el horizonte
    const ground = bgCtx.createLinearGradient(0, horizonY, 0, h);
    ground.addColorStop(0.0, '#0a1428');
    ground.addColorStop(0.18, '#081020');
    ground.addColorStop(1.0, '#03060e');
    bgCtx.fillStyle = ground;
    bgCtx.fillRect(0, horizonY, w, h - horizonY);

    // Línea fina de horizonte suavemente iluminada
    const horizonGlow = bgCtx.createLinearGradient(0, horizonY - 1, 0, horizonY + 8);
    horizonGlow.addColorStop(0, 'rgba(170, 206, 255, 0.16)');
    horizonGlow.addColorStop(1, 'rgba(170, 206, 255, 0)');
    bgCtx.fillStyle = horizonGlow;
    bgCtx.fillRect(0, horizonY - 1, w, 9);
  }

  /* ==========================================================================
   * PRE-RENDER DEL TEXTO CENTRAL: "Feliz Navidad mi amor" (SIN shadowBlur)
   * ========================================================================== */
  function renderMessageCanvas() {
    // Tamaño tipográfico adaptable y siempre legible en escritorio y móvil
    const mainSize = Math.round(Math.max(28, Math.min(64, viewW * 0.072, viewH * 0.086)));
    const subSize = Math.round(mainSize * 0.64);

    textLogicalW = Math.min(viewW * 0.94, Math.max(320, mainSize * 12.2));
    textLogicalH = Math.round(mainSize * 3.15);

    textCanvas.width = Math.round(textLogicalW * dpr);
    textCanvas.height = Math.round(textLogicalH * dpr);
    textCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    textCtx.clearRect(0, 0, textLogicalW, textLogicalH);

    const cx = textLogicalW * 0.5;
    const maxTextW = textLogicalW * 0.9;
    const line1Y = textLogicalH * 0.40;
    const line2Y = line1Y + mainSize * 0.90;

    // Resplandor ambiental cálido de respaldo (mejora contraste sin bordes duros)
    const backGlow = textCtx.createRadialGradient(
      cx, textLogicalH * 0.50, mainSize * 0.15,
      cx, textLogicalH * 0.50, textLogicalW * 0.46
    );
    backGlow.addColorStop(0.0, 'rgba(255, 212, 134, 0.22)');
    backGlow.addColorStop(0.45, 'rgba(255, 168, 128, 0.09)');
    backGlow.addColorStop(1.0, 'rgba(12, 22, 44, 0)');
    textCtx.fillStyle = backGlow;
    textCtx.fillRect(0, 0, textLogicalW, textLogicalH);

    // Tipografía elegante y cálida con fallbacks locales/sistema (sin red)
    const mainFont = `600 ${mainSize}px "Playfair Display", "Didot", "Bodoni MT", "Palatino Linotype", "Book Antiqua", Georgia, serif`;
    const subFont = `italic 400 ${subSize}px "Palatino Linotype", "Book Antiqua", "Apple Chancery", Georgia, serif`;

    textCtx.textAlign = 'center';
    textCtx.textBaseline = 'middle';
    textCtx.lineJoin = 'round';
    textCtx.lineCap = 'round';

    // Función auxiliar que simula resplandor suave con trazos translúcidos concéntricos
    const drawSoftGlowingText = (text, font, x, y, fillGrad, strokeTint) => {
      textCtx.font = font;

      // Capas suaves de halo (cero shadowBlur)
      const passes = [
        { width: mainSize * 0.34, alpha: 0.035 },
        { width: mainSize * 0.22, alpha: 0.055 },
        { width: mainSize * 0.12, alpha: 0.095 },
        { width: mainSize * 0.055, alpha: 0.15 }
      ];
      for (let i = 0; i < passes.length; i++) {
        textCtx.lineWidth = passes[i].width;
        textCtx.strokeStyle = `rgba(${strokeTint}, ${passes[i].alpha})`;
        textCtx.strokeText(text, x, y, maxTextW);
      }

      // Contorno oscuro muy fino para legibilidad impecable sobre las chispas
      textCtx.lineWidth = Math.max(1.2, mainSize * 0.032);
      textCtx.strokeStyle = 'rgba(24, 14, 8, 0.52)';
      textCtx.strokeText(text, x, y, maxTextW);

      // Relleno dorado cálido principal
      textCtx.fillStyle = fillGrad;
      textCtx.fillText(text, x, y, maxTextW);
    };

    const gradMain = textCtx.createLinearGradient(0, line1Y - mainSize * 0.55, 0, line1Y + mainSize * 0.55);
    gradMain.addColorStop(0.0, '#fffdf5');
    gradMain.addColorStop(0.45, '#ffe7b3');
    gradMain.addColorStop(1.0, '#f0be65');

    const gradSub = textCtx.createLinearGradient(0, line2Y - subSize * 0.5, 0, line2Y + subSize * 0.5);
    gradSub.addColorStop(0.0, '#fff7f2');
    gradSub.addColorStop(0.55, '#ffd7c2');
    gradSub.addColorStop(1.0, '#f3b29a');

    drawSoftGlowingText('Feliz Navidad', mainFont, cx, line1Y, gradMain, '255, 206, 118');

    // Detalle ornamental fino entre ambas líneas
    const divY = line1Y + mainSize * 0.52;
    const divHalf = Math.min(textLogicalW * 0.22, mainSize * 2.1);
    const divGrad = textCtx.createLinearGradient(cx - divHalf, divY, cx + divHalf, divY);
    divGrad.addColorStop(0.0, 'rgba(255, 224, 160, 0)');
    divGrad.addColorStop(0.5, 'rgba(255, 232, 182, 0.65)');
    divGrad.addColorStop(1.0, 'rgba(255, 224, 160, 0)');
    textCtx.strokeStyle = divGrad;
    textCtx.lineWidth = 1.1;
    textCtx.beginPath();
    textCtx.moveTo(cx - divHalf, divY);
    textCtx.lineTo(cx + divHalf, divY);
    textCtx.stroke();

    // Rombo diminuto central
    textCtx.fillStyle = '#ffebc0';
    textCtx.beginPath();
    textCtx.moveTo(cx, divY - 3.5);
    textCtx.lineTo(cx + 3.5, divY);
    textCtx.lineTo(cx, divY + 3.5);
    textCtx.lineTo(cx - 3.5, divY);
    textCtx.closePath();
    textCtx.fill();

    drawSoftGlowingText('mi amor', subFont, cx, line2Y, gradSub, '255, 174, 152');
  }

  /* ==========================================================================
   * DIMENSIONADO RESPONSIVO (CON LÍMITE DPR <= 1.5)
   * ========================================================================== */
  function handleResize() {
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, CONFIG.maxDpr);

    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Distribución armónica: cielo superior amplio para explosiones y mensaje,
    // árbol y regalos centrados en la mitad inferior
    layout.cx = viewW * 0.5;
    layout.horizonY = Math.round(viewH * 0.875);
    layout.treeBaseY = layout.horizonY + Math.min(8, viewH * 0.01);

    const maxTreeH = Math.min(viewH * 0.45, viewW * 0.82);
    layout.treeHeight = Math.max(185, maxTreeH);
    layout.treeTipY = layout.treeBaseY - layout.treeHeight;
    layout.treeRadius = Math.min(layout.treeHeight * 0.37, viewW * 0.28);
    layout.focal = Math.max(460, layout.treeRadius * 5.2);

    layout.burstCenterX = layout.cx;
    layout.burstCenterY = Math.max(viewH * 0.19, Math.min(layout.treeTipY * 0.50, viewH * 0.24));

    renderStaticBackground();
    renderMessageCanvas();
  }

  /* ==========================================================================
   * ESTADO DE LA SECUENCIA Y REINICIO LIMPIO
   * ========================================================================== */
  const state = {
    elapsed: 0,
    treeRot: 0,
    starBurstDone: false,
    ascentTrailAcc: 0,
    inStablePhase: false,
    stableDrawAcc: 0,
    effectUntil: 0,
    envelopeShown: false,
    letterStage: 'hidden' // 'hidden' | 'sealed' | 'tearing' | 'open' | 'closed'
  };

  let letterTimer1 = 0;
  let letterTimer2 = 0;

  function clearLetterTimers() {
    if (letterTimer1) {
      window.clearTimeout(letterTimer1);
      letterTimer1 = 0;
    }
    if (letterTimer2) {
      window.clearTimeout(letterTimer2);
      letterTimer2 = 0;
    }
  }

  function wakeCanvasForEffect(durationSec) {
    state.inStablePhase = false;
    state.stableDrawAcc = 0;
    state.effectUntil = Math.max(state.effectUntil, state.elapsed + durationSec);
  }

  function getEnvelopeScreenCenter() {
    const rect = envelopeBtn.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.44 };
    }
    return { x: layout.cx, y: viewH * 0.78 };
  }

  function showSealedEnvelope() {
    if (state.envelopeShown) return;
    state.envelopeShown = true;
    state.letterStage = 'sealed';
    envelopeLayer.classList.remove('is-tearing', 'is-opened');
    envelopeLayer.classList.add('is-visible');
    envelopeLayer.setAttribute('aria-hidden', 'false');

    wakeCanvasForEffect(1.8);
    triggerEnvelopeEffect(layout.cx, viewH * 0.78, 'appear');
  }

  function openLetterCard(withCenterSparkles) {
    state.letterStage = 'open';
    letterModal.classList.add('is-open');
    letterModal.setAttribute('aria-hidden', 'false');
    openLetterCornerBtn.classList.remove('is-visible');

    if (withCenterSparkles) {
      wakeCanvasForEffect(2.0);
      triggerEnvelopeEffect(layout.cx, viewH * 0.5, 'center');
    }
  }

  function closeLetterCard() {
    if (state.letterStage !== 'open') return;
    state.letterStage = 'closed';
    letterModal.classList.remove('is-open');
    letterModal.setAttribute('aria-hidden', 'true');
    openLetterCornerBtn.classList.add('is-visible');
  }

  function handleEnvelopeSelect() {
    if (state.letterStage !== 'sealed') return;
    state.letterStage = 'tearing';
    clearLetterTimers();

    const pos = getEnvelopeScreenCenter();
    envelopeLayer.classList.add('is-tearing');

    // 1. Chispas al fracturarse el lacre y rasgarse el sobre
    wakeCanvasForEffect(3.1);
    triggerEnvelopeEffect(pos.x, pos.y, 'tear');

    // 2. Destello cálido mientras emerge la carta del sobre abierto
    letterTimer1 = window.setTimeout(() => {
      letterTimer1 = 0;
      if (state.letterStage !== 'tearing') return;
      triggerEnvelopeEffect(pos.x, pos.y, 'emerge');
    }, 460);

    // 3. Desvanecer el sobre roto y mostrar la carta en el centro
    letterTimer2 = window.setTimeout(() => {
      letterTimer2 = 0;
      if (state.letterStage !== 'tearing') return;
      envelopeLayer.classList.add('is-opened');
      envelopeLayer.setAttribute('aria-hidden', 'true');
      openLetterCard(true);
    }, 1060);
  }

  function resetLetterUI() {
    clearLetterTimers();
    state.envelopeShown = false;
    state.letterStage = 'hidden';
    envelopeLayer.classList.remove('is-visible', 'is-tearing', 'is-opened');
    envelopeLayer.setAttribute('aria-hidden', 'true');
    letterModal.classList.remove('is-open');
    letterModal.setAttribute('aria-hidden', 'true');
    openLetterCornerBtn.classList.remove('is-visible');
  }

  function resetSequence() {
    state.elapsed = 0;
    state.treeRot = 0;
    state.starBurstDone = false;
    state.ascentTrailAcc = 0;
    state.inStablePhase = false;
    state.stableDrawAcc = 0;
    state.effectUntil = 0;

    resetLetterUI();

    // Limpia pools en sitio (sin nuevas asignaciones)
    spActive.fill(0);
    flActive.fill(0);
    spCursor = 0;

    for (let i = 0; i < gifts.length; i++) {
      gifts[i].popped = false;
    }
    for (let i = 0; i < fireworkSchedule.length; i++) {
      fireworkSchedule[i].fired = false;
    }
  }

  /* ==========================================================================
   * ACTUALIZACIÓN DE LÓGICA Y FÍSICA (CON dt CLAMPEADO)
   * ========================================================================== */
  function getAscentPosition(progress) {
    const p = easeInOutCubic(progress);
    const startX = layout.cx;
    const startY = layout.treeTipY;
    const endX = layout.burstCenterX;
    const endY = layout.burstCenterY;
    // Leve curvatura elegante al subir
    const sway = Math.sin(p * Math.PI) * Math.min(28, viewW * 0.03);
    return {
      x: startX + (endX - startX) * p + sway,
      y: startY + (endY - startY) * p
    };
  }

  function update(dt) {
    state.elapsed += dt;
    const t = state.elapsed;

    // Rotación suave del árbol: se desacelera con serenidad al llegar al estado estable
    const stableBlend = clamp01((t - (CONFIG.tStableStart - 1.5)) / 2.2);
    const rotSpeed = 0.26 * (1 - stableBlend) + 0.075 * stableBlend;
    state.treeRot = (state.treeRot + dt * rotSpeed) % TAU;

    // Pequeño destello al culminar la estrella de la punta
    if (!state.starBurstDone && t >= CONFIG.tStarStart + 0.15) {
      state.starBurstDone = true;
      triggerMiniSparkle(layout.cx, layout.treeTipY, 26, 2);
    }

    // Chispas sutiles cuando aparece cada regalo alrededor de la base
    const giftSpread = layout.treeRadius * 1.18;
    const giftScale = Math.max(0.68, Math.min(1.08, layout.treeRadius / 130));
    for (let i = 0; i < gifts.length; i++) {
      const g = gifts[i];
      if (!g.popped && t >= g.start + 0.04) {
        g.popped = true;
        const gx = layout.cx + g.xOff * giftSpread;
        const gy = layout.treeBaseY + g.yOff * layout.treeHeight - g.h * giftScale * 0.5;
        triggerMiniSparkle(gx, gy, 12, i % 2 === 0 ? 2 : 3);
      }
    }

    // Estela luminosa de la luz ascendente hacia el centro superior
    if (t >= CONFIG.tAscentStart && t <= CONFIG.tAscentEnd) {
      const progress = clamp01((t - CONFIG.tAscentStart) / (CONFIG.tAscentEnd - CONFIG.tAscentStart));
      const pos = getAscentPosition(progress);
      state.ascentTrailAcc += dt;
      while (state.ascentTrailAcc >= 0.014) {
        state.ascentTrailAcc -= 0.014;
        spawnSpark(
          pos.x + (Math.random() - 0.5) * 4,
          pos.y + (Math.random() - 0.5) * 4,
          (Math.random() - 0.5) * 34,
          28 + Math.random() * 48,
          0.42 + Math.random() * 0.34,
          Math.random() < 0.65 ? 2 : 3,
          4.2 + Math.random() * 3.0,
          2.1,
          55,
          1
        );
      }
    }

    // Disparo programado de fuegos artificiales (solo en su ventana, sin bucle infinito)
    if (t >= CONFIG.tMainBurst && t < CONFIG.tStableStart) {
      const spreadX = Math.min(viewW * 0.82, 920);
      const spreadY = Math.min(viewH * 0.42, 260);
      for (let i = 0; i < fireworkSchedule.length; i++) {
        const fw = fireworkSchedule[i];
        if (!fw.fired && t >= fw.time) {
          fw.fired = true;
          const bx = layout.burstCenterX + fw.rx * spreadX;
          const by = layout.burstCenterY + fw.ry * spreadY;
          triggerFireworkBurst(bx, by, fw.count, fw.speed, fw.colors, fw.flashKind);
        }
      }
    }

    // Aparición del sobre sellado al finalizar el ciclo de explosiones
    if (!state.envelopeShown && t >= CONFIG.tEnvelopeAppear) {
      showSealedEnvelope();
    }

    // Actualización de chispas activas (se omite por completo en el estado estable)
    if (!state.inStablePhase) {
      let anySparkAlive = false;
      for (let i = 0; i < MAX_SPARKS; i++) {
        if (spActive[i] === 0) continue;
        spLife[i] += dt;
        if (spLife[i] >= spMaxLife[i]) {
          spActive[i] = 0;
          continue;
        }
        anySparkAlive = true;
        spPx[i] = spX[i];
        spPy[i] = spY[i];

        const damp = Math.exp(-spDrag[i] * dt);
        spVx[i] *= damp;
        spVy[i] = spVy[i] * damp + spGravity[i] * dt;
        spX[i] += spVx[i] * dt;
        spY[i] += spVy[i] * dt;
      }

      // Actualización de destellos de explosión
      let anyFlashAlive = false;
      for (let i = 0; i < MAX_FLASHES; i++) {
        if (flActive[i] === 0) continue;
        flAge[i] += dt;
        if (flAge[i] >= flDuration[i]) {
          flActive[i] = 0;
        } else {
          anyFlashAlive = true;
        }
      }

      // Transición al estado estable de bajo consumo cuando terminan las explosiones y efectos
      if (t >= CONFIG.tStableStart && t >= state.effectUntil && !anySparkAlive && !anyFlashAlive) {
        state.inStablePhase = true;
      }
    }
  }

  /* ==========================================================================
   * RENDERIZADO POR CAPAS EN UN ÚNICO <canvas>
   * ========================================================================== */
  function drawTwinkleStars(t) {
    const hSky = layout.horizonY;
    const dotSprites = sprites.dots;
    const glyphSprites = sprites.glyphs;

    for (let i = 0; i < CONFIG.twinkleStars; i++) {
      const wave = 0.5 + 0.5 * Math.sin(t * twinkleSpeed[i] + twinklePhase[i]);
      const alpha = 0.18 + wave * 0.72;
      const sz = twinkleSize[i] * (0.75 + wave * 0.35);
      const x = twinkleX[i] * viewW - sz * 0.5;
      const y = twinkleY[i] * hSky - sz * 0.5;
      const spr = (i & 3) === 0 ? glyphSprites[twinkleColor[i]] : dotSprites[twinkleColor[i]];

      ctx.globalAlpha = alpha;
      ctx.drawImage(spr, x, y, sz, sz);
    }
  }

  function drawTree(t) {
    const cx = layout.cx;
    const baseY = layout.treeBaseY;
    const treeH = layout.treeHeight;
    const treeR = layout.treeRadius;
    const focal = layout.focal;
    const rot = state.treeRot;

    // Resplandor ambiental cálido en el suelo bajo el árbol (sin shadowBlur)
    const treeProgress = clamp01(t / 2.2);
    if (treeProgress > 0) {
      const glowW = treeR * 2.8;
      const glowH = treeR * 0.85;
      ctx.globalAlpha = 0.65 * easeOutCubic(treeProgress);
      ctx.drawImage(sprites.treeGlow, cx - glowW * 0.5, baseY - glowH * 0.45, glowW, glowH);
    }

    // Tronco sutil en la base del árbol (aparece suavemente al inicio)
    if (t > 0.15) {
      const trunkAlpha = clamp01((t - 0.15) / 0.8);
      const tw = Math.max(10, treeR * 0.13);
      const th = Math.max(18, treeH * 0.085);
      ctx.globalAlpha = trunkAlpha * 0.9;
      ctx.fillStyle = '#2d1c14';
      ctx.fillRect(cx - tw * 0.5, baseY - th * 0.72, tw, th);
    }

    // Dibujamos en dos pasadas (mitad trasera z > 0, mitad delantera z <= 0)
    // para profundidad pseudo-3D limpia sin ordenar 4600 elementos cada frame
    const dotSprites = sprites.dots;
    const glyphSprites = sprites.glyphs;

    ctx.globalCompositeOperation = 'lighter';

    for (let pass = 0; pass < 2; pass++) {
      const drawFront = pass === 1;

      for (let i = 0; i < N_TREE; i++) {
        const revealAt = treeReveal[i];
        if (t < revealAt) continue;

        const age = t - revealAt;
        const pop = age < 0.42 ? easeOutCubic(age / 0.42) : 1;

        const ang = treeAngle[i] + rot;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);

        const r = treeRadNorm[i] * treeR * (0.65 + 0.35 * pop);
        const z = sinA * r;

        if (drawFront ? z > 0 : z <= 0) continue;

        const x3d = cosA * r;
        const y3d = baseY - treeYNorm[i] * treeH - z * 0.075 + (1 - pop) * 14;

        const perspective = focal / (focal + z);
        const sx = cx + x3d * perspective;
        const sy = y3d;

        // Atenuación por profundidad + destello orgánico suave
        const depthFactor = clamp01(0.46 + (1 - (z / (treeR + 1))) * 0.32);
        const kind = treeKind[i];
        const shimmer = 0.78 + 0.22 * Math.sin(t * (kind === 1 ? 3.2 : 1.9) + treePhase[i]);

        const sz = treeSize[i] * perspective * (kind === 2 ? (0.9 + 0.16 * shimmer) : 1);
        const alpha = pop * depthFactor * shimmer * (kind === 0 ? 0.76 : 0.96);

        const spr = kind === 1 ? glyphSprites[treeColor[i]] : dotSprites[treeColor[i]];
        ctx.globalAlpha = alpha;
        ctx.drawImage(spr, sx - sz * 0.5, sy - sz * 0.5, sz, sz);
      }
    }

    // Estrella luminosa en la punta del árbol
    if (t >= CONFIG.tStarStart) {
      const p = clamp01((t - CONFIG.tStarStart) / (CONFIG.tStarEnd - CONFIG.tStarStart));
      const scale = easeOutBack(p);
      const pulse = 0.93 + 0.07 * Math.sin(t * 2.2);
      const starSize = Math.max(44, treeR * 0.46) * scale * pulse;

      ctx.globalAlpha = clamp01(p * 1.35);
      ctx.drawImage(
        sprites.starburst,
        cx - starSize * 0.5,
        layout.treeTipY - starSize * 0.5,
        starSize,
        starSize
      );
    }

    ctx.globalCompositeOperation = 'source-over';
  }

  function drawSingleGift(g, t, spread, scale) {
    if (t < g.start) return;
    const p = clamp01((t - g.start) / 0.58);
    const popScale = easeOutBack(p);
    const alpha = clamp01(p * 1.8);

    const w = g.w * scale;
    const h = g.h * scale;
    const d = g.d * scale;

    const x = layout.cx + g.xOff * spread;
    const baseY = layout.treeBaseY + g.yOff * layout.treeHeight;
    const dropOffset = (1 - easeOutCubic(p)) * 22;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Sombra suave en el suelo
    ctx.fillStyle = 'rgba(2, 5, 14, 0.52)';
    ctx.beginPath();
    ctx.ellipse(x + d * 0.22, baseY + 2, (w * 0.56) * Math.min(1, popScale), 4.5 * scale, 0, 0, TAU);
    ctx.fill();

    // Transformación de aparición con rebote sutil desde la base
    ctx.translate(x, baseY - dropOffset);
    ctx.scale(popScale, popScale);

    const halfW = w * 0.5;
    const topY = -h;

    // Cara lateral derecha (profundidad pseudo-3D)
    ctx.fillStyle = g.shade;
    ctx.beginPath();
    ctx.moveTo(halfW, topY);
    ctx.lineTo(halfW + d, topY - d * 0.45);
    ctx.lineTo(halfW + d, -d * 0.45);
    ctx.lineTo(halfW, 0);
    ctx.closePath();
    ctx.fill();

    // Cara frontal
    ctx.fillStyle = g.body;
    ctx.fillRect(-halfW, topY, w, h);

    // Tapa superior en perspectiva
    const lidH = Math.max(5, h * 0.22);
    const lidOver = 2.2 * scale;
    ctx.fillStyle = g.lid;
    ctx.beginPath();
    ctx.moveTo(-halfW - lidOver, topY);
    ctx.lineTo(-halfW - lidOver + d, topY - d * 0.45);
    ctx.lineTo(halfW + lidOver + d, topY - d * 0.45);
    ctx.lineTo(halfW + lidOver, topY);
    ctx.closePath();
    ctx.fill();

    // Frente de la tapa
    ctx.fillRect(-halfW - lidOver, topY, w + lidOver * 2, lidH);

    // Sutil línea de sombra bajo la tapa
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(-halfW, topY + lidH, w, 2 * scale);

    // Cinta vertical frontal y superior
    const ribW = Math.max(4, w * 0.16);
    ctx.fillStyle = g.ribbon;
    ctx.fillRect(-ribW * 0.5, topY, ribW, h);

    // Cinta cruzando la parte superior
    ctx.beginPath();
    ctx.moveTo(-ribW * 0.5, topY);
    ctx.lineTo(-ribW * 0.5 + d, topY - d * 0.45);
    ctx.lineTo(ribW * 0.5 + d, topY - d * 0.45);
    ctx.lineTo(ribW * 0.5, topY);
    ctx.closePath();
    ctx.fill();

    // Cinta lateral (horizontal sutil)
    ctx.fillStyle = g.ribbon;
    ctx.globalAlpha = alpha * 0.72;
    ctx.beginPath();
    ctx.moveTo(halfW, topY + h * 0.46);
    ctx.lineTo(halfW + d, topY + h * 0.46 - d * 0.45);
    ctx.lineTo(halfW + d, topY + h * 0.46 + ribW * 0.75 - d * 0.45);
    ctx.lineTo(halfW, topY + h * 0.46 + ribW * 0.75);
    ctx.closePath();
    ctx.fill();

    // Lazo superior (dos lazos suaves)
    ctx.globalAlpha = alpha;
    const bowX = d * 0.45;
    const bowY = topY - d * 0.22;
    ctx.strokeStyle = g.ribbon;
    ctx.lineWidth = Math.max(2, 2.4 * scale);
    ctx.beginPath();
    ctx.ellipse(bowX - 6 * scale, bowY - 3.5 * scale, 6.2 * scale, 3.6 * scale, -0.32, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(bowX + 6 * scale, bowY - 3.5 * scale, 6.2 * scale, 3.6 * scale, 0.32, 0, TAU);
    ctx.stroke();

    ctx.fillStyle = g.ribbon;
    ctx.beginPath();
    ctx.arc(bowX, bowY - 2 * scale, 2.8 * scale, 0, TAU);
    ctx.fill();

    ctx.restore();
  }

  function drawGifts(t) {
    if (t < CONFIG.tGiftsStart) return;
    const spread = layout.treeRadius * 1.18;
    const scale = Math.max(0.68, Math.min(1.08, layout.treeRadius / 130));
    for (let i = 0; i < gifts.length; i++) {
      drawSingleGift(gifts[i], t, spread, scale);
    }
  }

  function drawAscendingStar(t) {
    if (t < CONFIG.tAscentStart || t > CONFIG.tAscentEnd) return;
    const progress = clamp01((t - CONFIG.tAscentStart) / (CONFIG.tAscentEnd - CONFIG.tAscentStart));
    const pos = getAscentPosition(progress);

    ctx.globalCompositeOperation = 'lighter';
    const orbSize = (36 + 26 * Math.sin(progress * Math.PI)) * Math.min(1.15, viewW / 900 + 0.45);
    ctx.globalAlpha = 0.95;
    ctx.drawImage(sprites.starburst, pos.x - orbSize * 0.5, pos.y - orbSize * 0.5, orbSize, orbSize);
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawFireworks(t) {
    if (state.inStablePhase) return;
    ctx.globalCompositeOperation = 'lighter';

    // 1. Destellos de impacto al detonar cada fuego artificial
    for (let i = 0; i < MAX_FLASHES; i++) {
      if (flActive[i] === 0) continue;
      const p = flAge[i] / flDuration[i];
      const alpha = (1 - p) * (1 - p) * 0.85;
      const rad = flRadius[i] * (0.45 + 0.75 * easeOutCubic(p));
      const spr = flKind[i] === 0 ? sprites.flashGold : sprites.flashRose;
      ctx.globalAlpha = alpha;
      ctx.drawImage(spr, flX[i] - rad, flY[i] - rad, rad * 2, rad * 2);
    }

    // 2. Chispas radiales con estela corta + cabeza luminosa pre-renderizada
    const dotSprites = sprites.dots;
    ctx.lineCap = 'round';

    for (let i = 0; i < MAX_SPARKS; i++) {
      if (spActive[i] === 0) continue;

      const lifeRatio = spLife[i] / spMaxLife[i];
      const invLife = 1 - lifeRatio;
      let alpha = invLife * invLife;

      if (spTwinkle[i] === 1 && lifeRatio > 0.35) {
        alpha *= 0.6 + 0.4 * Math.sin(t * 22 + i * 1.7);
      }
      if (alpha <= 0.015) continue;

      const x = spX[i];
      const y = spY[i];
      // Estela corta proporcional a la velocidad (suave y nítida)
      const tailX = x - (x - spPx[i]) * 2.6;
      const tailY = y - (y - spPy[i]) * 2.6;

      ctx.globalAlpha = alpha * 0.62;
      ctx.lineWidth = Math.max(1.0, spSize[i] * 0.24 * invLife);
      ctx.strokeStyle = TRAIL_HEX[spColor[i]];
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(x, y);
      ctx.stroke();

      const headSize = spSize[i] * (0.55 + 0.65 * invLife);
      ctx.globalAlpha = alpha;
      ctx.drawImage(dotSprites[spColor[i]], x - headSize * 0.5, y - headSize * 0.5, headSize, headSize);
    }

    ctx.globalCompositeOperation = 'source-over';
  }

  function drawCentralMessage(t) {
    if (t < CONFIG.tMessageStart) return;
    const p = clamp01((t - CONFIG.tMessageStart) / (CONFIG.tMessageEnd - CONFIG.tMessageStart));
    const eased = easeOutCubic(p);

    // Respiración luminosa muy sutil (sin parpadeos agresivos)
    const gentleGlow = 0.96 + 0.04 * Math.sin((t - CONFIG.tMessageStart) * 1.45);
    const scale = 0.93 + 0.07 * eased;
    const drawW = textLogicalW * scale;
    const drawH = textLogicalH * scale;
    const x = layout.burstCenterX - drawW * 0.5;
    const y = layout.burstCenterY - drawH * 0.5;

    // Resplandor ambiental suave detrás del texto
    ctx.globalCompositeOperation = 'lighter';
    const auraW = drawW * 0.92;
    const auraH = drawH * 1.25;
    ctx.globalAlpha = eased * 0.24 * gentleGlow;
    ctx.drawImage(
      sprites.flashGold,
      layout.burstCenterX - auraW * 0.5,
      layout.burstCenterY - auraH * 0.5,
      auraW,
      auraH
    );
    ctx.globalCompositeOperation = 'source-over';

    // Texto pre-renderizado nítido y legible
    ctx.globalAlpha = eased * gentleGlow;
    ctx.drawImage(textCanvas, x, y, drawW, drawH);
  }

  function render() {
    const t = state.elapsed;

    // 1. Fondo nocturno pre-renderizado (1 sola llamada drawImage)
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(bgCanvas, 0, 0, viewW, viewH);

    // 2. Titileo suave de estrellas
    drawTwinkleStars(t);

    // 3. Árbol navideño de partículas/glifos + estrella en la punta
    drawTree(t);

    // 4. Regalos alrededor de la base
    drawGifts(t);

    // 5. Luz ascendente hacia el centro superior
    drawAscendingStar(t);

    // 6. Explosiones radiales de fuegos artificiales
    drawFireworks(t);

    // 7. Mensaje central "Feliz Navidad mi amor" (encima para máxima legibilidad)
    drawCentralMessage(t);

    ctx.globalAlpha = 1;
  }

  /* ==========================================================================
   * BUCLE PRINCIPAL requestAnimationFrame CON AHORRO EN ESTADO ESTABLE
   * ========================================================================== */
  let lastTime = 0;
  let rafId = 0;

  function frame(now) {
    rafId = requestAnimationFrame(frame);

    if (document.hidden) {
      lastTime = now;
      return;
    }

    if (lastTime === 0) {
      lastTime = now;
      render();
      return;
    }

    const rawDt = (now - lastTime) * 0.001;
    lastTime = now;
    const dt = rawDt > 0 ? Math.min(rawDt, CONFIG.maxDt) : 0;

    // En la fase estable final, limitamos los redibujos a ~30 FPS para bajo consumo
    if (state.inStablePhase) {
      state.stableDrawAcc += dt;
      const step = 1 / CONFIG.stableFps;
      if (state.stableDrawAcc < step) return;
      const clampedStep = Math.min(state.stableDrawAcc, CONFIG.maxDt);
      state.stableDrawAcc = 0;
      update(clampedStep);
      render();
      return;
    }

    update(dt);
    render();
  }

  /* ==========================================================================
   * EVENTOS Y ARRANQUE
   * ========================================================================== */
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      handleResize();
      render();
    }, 110);
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      lastTime = performance.now();
    }
  });

  replayBtn.addEventListener('click', () => {
    resetSequence();
    lastTime = performance.now();
    render();
  });

  envelopeBtn.addEventListener('click', handleEnvelopeSelect);

  closeLetterBtn.addEventListener('click', closeLetterCard);
  letterBackdrop.addEventListener('click', closeLetterCard);

  openLetterCornerBtn.addEventListener('click', () => {
    if (state.letterStage === 'closed') {
      openLetterCard(true);
    }
  });

  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && state.letterStage === 'open') {
      closeLetterCard();
    }
  });

  // Inicialización única
  initTwinkleStars();
  initTreeParticles();
  handleResize();
  resetSequence();
  rafId = requestAnimationFrame(frame);

  // Limpieza defensiva al descargar la página
  window.addEventListener('beforeunload', () => {
    clearLetterTimers();
    if (rafId) cancelAnimationFrame(rafId);
  });
})();
