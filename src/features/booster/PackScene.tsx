import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  clamp,
  createEnvironment,
  createRenderer,
  disposeObject,
  fillSpacedText,
  loadImage,
  makeRadialTexture,
  sampleFrames,
} from '../../lib/three/utils';

interface PackSceneProps {
  opening: boolean;
  onOpeningComplete: () => void;
  onFallback: () => void;
}

const EMBLEM_SRC = '/images/branding/embleme-resilience-transparent.png';

// Dimensions (190 × 270 px d'origine → 1,9 × 2,7 unités)
const W = 1.9;
const H = 2.7;
const DEPTH = 0.2; // bombé du sachet
const SEAL = 0.2; // hauteur des soudures
const YC = H / 2 - SEAL; // limite corps / soudure haute
const THICK = 0.012;
const DURATION = 2.4;

/* ---------- Textures ---------- */

function drawPackTexture(emblem: HTMLImageElement | null, edition: string) {
  const w = 512;
  const h = Math.round((w * H) / W);
  const u = w / 190; // 1 px CSS d'origine
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;

  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#59172c');
  bg.addColorStop(0.35, '#260d19');
  bg.addColorStop(0.62, '#491326');
  bg.addColorStop(1, '#170b13');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);

  const sheen = g.createLinearGradient(0, h * 0.1, w, h * 0.55);
  sheen.addColorStop(0.15, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.35, 'rgba(255,255,255,0.09)');
  sheen.addColorStop(0.6, 'rgba(255,255,255,0)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, w, h);

  g.strokeStyle = '#c7a66b';
  g.lineWidth = 5;
  g.strokeRect(3, 3, w - 6, h - 6);
  g.strokeStyle = 'rgba(199,166,107,0.45)';
  g.lineWidth = 2;
  g.strokeRect(20, 20, w - 40, h - 40);

  // Soudures
  const seal = Math.round((h * SEAL) / H);
  const colors = ['#a77b45', '#f0d8a0', '#46232b', '#a77b45'];
  for (const y0 of [0, h - seal]) {
    for (let x = 0, i = 0; x < w; x += 3, i++) {
      g.fillStyle = colors[i % 4];
      g.fillRect(x, y0, 3, seal);
    }
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.fillRect(0, y0 === 0 ? seal - 3 : y0, w, 3);
  }

  // Emblème, marque, édition
  const cx = w / 2;
  const ey = h * 0.37;
  const er = 29 * u;
  g.strokeStyle = '#c7a66b';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(cx, ey, er, 0, Math.PI * 2);
  g.stroke();
  if (emblem) {
    const s = er * 2 * 0.9;
    g.drawImage(emblem, cx - s / 2, ey - s / 2, s, s);
  }

  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,0.6)';
  g.shadowBlur = 8;
  g.fillStyle = '#f3e7d5';
  g.font = `700 ${20 * u}px Georgia, "Times New Roman", serif`;
  fillSpacedText(g, 'RÉSILIENCE', cx, h * 0.57, 0.13 * 20 * u);
  g.shadowBlur = 0;

  g.fillStyle = '#f0d8a0';
  g.font = `700 ${9.3 * u}px Inter, system-ui, sans-serif`;
  const ty = h * 0.69;
  const tw = fillSpacedText(g, edition, cx, ty, 0.16 * 9.3 * u);
  g.strokeStyle = '#c7a66b';
  g.lineWidth = 2;
  for (const dy of [-8 * u, 8 * u]) {
    g.beginPath();
    g.moveTo(cx - tw / 2 - 7 * u, ty + dy);
    g.lineTo(cx + tw / 2 + 7 * u, ty + dy);
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Relief : crans des soudures + froissements discrets. */
function drawPackBump() {
  const w = 512;
  const h = Math.round((w * H) / W);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#808080';
  g.fillRect(0, 0, w, h);

  const seal = Math.round((h * SEAL) / H);
  for (const y0 of [0, h - seal]) {
    for (let x = 0, i = 0; x < w; x += 3, i++) {
      g.fillStyle = i % 2 ? '#d0d0d0' : '#303030';
      g.fillRect(x, y0, 3, seal);
    }
  }

  g.lineCap = 'round';
  for (let i = 0; i < 22; i++) {
    const x = Math.random() * w;
    const y = seal + Math.random() * (h - seal * 2);
    const a = ((Math.random() > 0.5 ? 1 : -1) * (20 + Math.random() * 50) * Math.PI) / 180;
    const len = 100 + Math.random() * 160;
    for (const [off, col] of [[0, 'rgba(255,255,255,0.18)'], [3, 'rgba(0,0,0,0.18)']] as const) {
      g.strokeStyle = col;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x + off, y);
      g.lineTo(x + off + Math.cos(a) * len, y + Math.sin(a) * len);
      g.stroke();
    }
  }
  return new THREE.CanvasTexture(c);
}

function makePackMaterial(map: THREE.Texture, bumpMap: THREE.Texture) {
  return new THREE.MeshPhysicalMaterial({
    map,
    bumpMap,
    bumpScale: 1.5,
    metalness: 0.75,
    roughness: 0.34,
    clearcoat: 0.7,
    clearcoatRoughness: 0.25,
    envMapIntensity: 1.1,
    side: THREE.DoubleSide,
  });
}

/* ---------- Géométrie ---------- */

interface Panel {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  base: Float32Array;
  weight: Float32Array;
  side: 1 | -1;
}

function bulge(x: number, y: number) {
  const nx = Math.min(1, Math.abs(x) / (W / 2));
  const ty = Math.min(1, Math.abs(y) / YC);
  return DEPTH * Math.sqrt(1 - nx * nx) * (1 - ty ** 3);
}

function buildPanel(
  yMin: number,
  yMax: number,
  side: 1 | -1,
  material: THREE.Material,
  pivotY = 0,
): Panel {
  const segY = Math.max(2, Math.round(((yMax - yMin) / H) * 64));
  const geometry = new THREE.PlaneGeometry(W, yMax - yMin, 32, segY);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  const base = new Float32Array(pos.count);
  const weight = new Float32Array(pos.count);
  const centre = (yMin + yMax) / 2;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i) + centre;
    const z = side * (THICK + bulge(x, y));
    const nx = Math.abs(x) / (W / 2);
    const f = clamp((y - (YC - 0.6)) / 0.6);

    pos.setXYZ(i, x, y - pivotY, z);
    uv.setXY(i, side === 1 ? (x + W / 2) / W : 1 - (x + W / 2) / W, (y + H / 2) / H);
    base[i] = z;
    weight[i] = f * f * Math.pow(1 - nx * nx, 0.7); // poids de l'ouverture (haut du corps)
  }

  if (side === -1) {
    const idx = geometry.index!;
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i);
      const c = idx.getX(i + 2);
      idx.setX(i, c);
      idx.setX(i + 2, a);
    }
    idx.needsUpdate = true;
  }
  geometry.computeVertexNormals();

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return { mesh, geometry, base, weight, side };
}

function setOpen(panel: Panel, amount: number) {
  const pos = panel.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    pos.setZ(i, panel.base[i] + panel.side * amount * panel.weight[i]);
  }
  pos.needsUpdate = true;
  panel.geometry.computeVertexNormals();
}

/* ---------- Scène ---------- */

function startPackScene(
  canvas: HTMLCanvasElement,
  emblem: HTMLImageElement | null,
  isOpening: () => boolean,
  onComplete: () => void,
): () => void {
  const renderer = createRenderer(canvas);
  const scene = new THREE.Scene();
  const envTarget = createEnvironment(renderer, scene);

  // Fenêtre visible : 4 unités de haut (fov = 2·atan(2/10))
  const camera = new THREE.PerspectiveCamera(22.62, 3 / 4, 0.1, 50);
  camera.position.set(0, 0, 10);

  const bump = drawPackBump();
  const frontMat = makePackMaterial(drawPackTexture(emblem, 'ÉDITION COLLECTOR'), bump);
  const backMat = makePackMaterial(drawPackTexture(emblem, 'CONSENTEMENT AVANT TOUT'), bump);
  const stripFrontMat = frontMat.clone();
  const stripBackMat = backMat.clone();
  stripFrontMat.transparent = true;
  stripBackMat.transparent = true;

  const pack = new THREE.Group();
  scene.add(pack);

  const bodyFront = buildPanel(-H / 2, YC, 1, frontMat);
  const bodyBack = buildPanel(-H / 2, YC, -1, backMat);
  pack.add(bodyFront.mesh, bodyBack.mesh);

  // Soudure supérieure : pièce séparée, arrachée à l'ouverture
  const stripCenter = (YC + H / 2) / 2;
  const strip = new THREE.Group();
  strip.position.set(0, stripCenter, 0);
  strip.add(
    buildPanel(YC, H / 2, 1, stripFrontMat, stripCenter).mesh,
    buildPanel(YC, H / 2, -1, stripBackMat, stripCenter).mesh,
  );
  pack.add(strip);

  // Ligne de déchirure
  const tearW = W * 0.95;
  const tearGeo = new THREE.PlaneGeometry(tearW, 0.035);
  tearGeo.translate(tearW / 2, 0, 0);
  const tearMat = new THREE.MeshBasicMaterial({
    color: 0xfff3c4,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tear = new THREE.Mesh(tearGeo, tearMat);
  tear.position.set(-tearW / 2, YC, 0.05);
  tear.visible = false;
  pack.add(tear);

  // Lumière qui s'échappe
  const glowMat = new THREE.SpriteMaterial({
    map: makeRadialTexture([
      [0, 'rgba(255,248,217,1)'],
      [0.18, 'rgba(240,216,160,0.8)'],
      [0.42, 'rgba(199,166,107,0.33)'],
      [1, 'rgba(0,0,0,0)'],
    ]),
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    opacity: 0,
  });
  const glow = new THREE.Sprite(glowMat);
  glow.position.set(0, YC + 0.05, 0.4);
  pack.add(glow);

  const inner = new THREE.PointLight(0xffd9a0, 0, 6, 2);
  inner.position.set(0, YC - 0.05, 0.05);
  pack.add(inner);

  const key = new THREE.DirectionalLight(0xfff0d8, 1.4);
  key.position.set(2.5, 3, 4);
  const rim = new THREE.DirectionalLight(0xa3284b, 1.2);
  rim.position.set(-3, -1, -2);
  scene.add(key, rim);

  // Étincelles
  const N = 46;
  const LIFE = 1.3;
  const sparkPos = new Float32Array(N * 3);
  const sparkCol = new Float32Array(N * 3);
  const sparkVel = new Float32Array(N * 3);
  const sparkAge = new Float32Array(N).fill(99);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
  const sparks = new THREE.Points(
    sparkGeo,
    new THREE.PointsMaterial({
      size: 0.16,
      map: makeRadialTexture([
        [0, 'rgba(255,255,255,1)'],
        [0.3, 'rgba(255,230,170,0.8)'],
        [1, 'rgba(255,220,150,0)'],
      ], 64),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  sparks.frustumCulled = false;
  scene.add(sparks);

  const spawnSparks = () => {
    pack.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      v.set((Math.random() - 0.5) * W * 0.9, YC, 0.05);
      pack.localToWorld(v);
      sparkPos.set([v.x, v.y, v.z], i * 3);
      sparkVel.set(
        [(Math.random() - 0.5) * 1.6, 0.8 + Math.random() * 1.6, (Math.random() - 0.2) * 1.0],
        i * 3,
      );
      sparkAge[i] = -Math.random() * 0.5;
    }
  };

  const updateSparks = (dt: number) => {
    let any = false;
    for (let i = 0; i < N; i++) {
      const a = sparkAge[i];
      if (a >= LIFE) continue;
      any = true;
      sparkAge[i] = a + dt;
      if (a < 0) continue;
      sparkVel[i * 3 + 1] -= 0.7 * dt;
      for (let j = 0; j < 3; j++) sparkPos[i * 3 + j] += sparkVel[i * 3 + j] * dt;
      const f = sparkAge[i] >= LIFE ? 0 : 1 - a / LIFE;
      sparkCol[i * 3] = f;
      sparkCol[i * 3 + 1] = f * 0.86;
      sparkCol[i * 3 + 2] = f * 0.55;
    }
    if (any) {
      (sparkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (sparkGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
  };

  /* ---- État d'animation ---- */
  let lastOpen = 0;
  let burst = false;
  let startedAt: number | null = null;
  let done = false;
  let last = performance.now() / 1000;
  let raf = 0;
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

  const reset = () => {
    pack.scale.setScalar(1);
    pack.rotation.z = 0;
    renderer.toneMappingExposure = 1;
    if (lastOpen !== 0) {
      setOpen(bodyFront, 0);
      setOpen(bodyBack, 0);
      lastOpen = 0;
    }
    tear.visible = false;
    strip.position.set(0, stripCenter, 0);
    strip.rotation.set(0, 0, 0);
    stripFrontMat.opacity = 1;
    stripBackMat.opacity = 1;
    inner.intensity = 0;
    glowMat.opacity = 0;
    canvas.style.opacity = '1';
    burst = false;
    sparkAge.fill(99);
    sparkCol.fill(0);
    (sparkGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  };

  const animateOpening = (p: number) => {
    const k = (a: number, b: number) => clamp((p - a) / (b - a));

    pack.scale.setScalar(
      sampleFrames(p, [[0, 1], [0.15, 1.035], [0.3, 1.05], [0.43, 1.08], [0.6, 1.12], [0.78, 1.16], [0.9, 1.22], [1, 0.8]]),
    );
    pack.rotation.z = Math.sin(p * 38) * 0.045 * clamp(p / 0.15) * (1 - k(0.43, 0.6));
    renderer.toneMappingExposure = sampleFrames(p, [[0, 1], [0.43, 1.4], [0.6, 1.7], [0.78, 2.1], [1, 2.4]]);

    // Le sachet s'entrouvre
    const open = 0.34 * k(0.43, 0.82);
    if (Math.abs(open - lastOpen) > 1e-4) {
      setOpen(bodyFront, open);
      setOpen(bodyBack, open);
      lastOpen = open;
    }

    // Déchirure
    tear.visible = p > 0.29 && p < 0.88;
    tear.scale.x = Math.max(0.001, k(0.29, 0.46));
    tearMat.opacity = 1 - k(0.65, 0.86);

    // Soudure arrachée
    const s = k(0.45, 1);
    strip.position.set(
      0.7 * Math.pow(s, 1.2),
      stripCenter + 1.3 * Math.pow(s, 0.9) - 0.5 * s * s,
      0.6 * s,
    );
    strip.rotation.set(0.8 * s, 0, -0.96 * s);
    const stripOpacity = 1 - k(0.7, 1);
    stripFrontMat.opacity = stripOpacity;
    stripBackMat.opacity = stripOpacity;

    // Lumière
    inner.intensity = 14 * sampleFrames(p, [[0, 0], [0.43, 0], [0.55, 0.6], [0.75, 1], [0.9, 0.8], [1, 0.2]]);
    glowMat.opacity = sampleFrames(p, [[0, 0], [0.43, 0], [0.55, 0.8], [0.75, 1], [0.9, 0.9], [1, 0]]);
    glow.scale.setScalar(0.6 + 3.4 * k(0.43, 1));

    if (!burst && p >= 0.43) {
      burst = true;
      spawnSparks();
    }
    canvas.style.opacity = String(1 - k(0.8, 1));
  };

  const frame = () => {
    raf = requestAnimationFrame(frame);
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, now - last);
    last = now;

    pointer.x += (pointer.tx - pointer.x) * 0.06;
    pointer.y += (pointer.ty - pointer.y) * 0.06;

    const wantOpen = isOpening();
    if (wantOpen && startedAt === null) startedAt = now;
    if (!wantOpen && startedAt !== null) {
      startedAt = null;
      done = false;
      reset();
    }

    const p = startedAt === null ? 0 : Math.min(1, (now - startedAt) / DURATION);
    const idle = 1 - clamp(p / 0.2);
    pack.position.y = Math.sin(now * 1.3) * 0.05 * idle;
    pack.rotation.y = (Math.sin(now * 0.7) * 0.18 + pointer.x * 0.4) * idle;
    pack.rotation.x = (pointer.y * 0.25 + Math.sin(now * 0.9) * 0.03) * idle;
    key.position.x = Math.sin(now * 0.8) * 3; // le reflet glisse sur la feuille

    if (startedAt !== null) animateOpening(p);
    updateSparks(dt);
    renderer.render(scene, camera);

    if (p >= 1 && !done) {
      done = true;
      onComplete();
    }
  };

  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.tx = clamp(((e.clientX - (r.left + r.width / 2)) / window.innerWidth) * 2, -1, 1);
    pointer.ty = clamp(((e.clientY - (r.top + r.height / 2)) / window.innerHeight) * 2, -1, 1);
  };
  window.addEventListener('pointermove', onMove, { passive: true });

  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  reset();
  frame();

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    window.removeEventListener('pointermove', onMove);
    disposeObject(scene);
    envTarget.dispose();
    renderer.dispose();
  };
}

/* ---------- Composant ---------- */

export default function PackScene({ opening, onOpeningComplete, onFallback }: PackSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const openingRef = useRef(opening);
  const completeRef = useRef(onOpeningComplete);
  const fallbackRef = useRef(onFallback);

  useEffect(() => {
    openingRef.current = opening;
    completeRef.current = onOpeningComplete;
    fallbackRef.current = onFallback;
  }, [opening, onOpeningComplete, onFallback]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let teardown: (() => void) | undefined;

    loadImage(EMBLEM_SRC)
      .catch(() => null)
      .then(emblem => {
        if (disposed) return;
        try {
          teardown = startPackScene(
            canvas,
            emblem,
            () => openingRef.current,
            () => completeRef.current(),
          );
        } catch {
          fallbackRef.current(); // WebGL indisponible : retour au rendu CSS
        }
      });

    return () => {
      disposed = true;
      teardown?.();
    };
  }, []);

  return <canvas ref={canvasRef} />;
}
