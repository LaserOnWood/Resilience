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

interface CoinSceneProps {
  revealed: boolean;
  animate: boolean;
  onFallback: () => void;
}

const EMBLEM_SRC = '/images/branding/embleme-resilience-transparent.png';
const R = 1; // rayon
const T = 0.13; // épaisseur
const HEIGHT = 1.9; // hauteur du lancer
const TOSS = 1.75; // durée du vol (s)
const TOTAL = 2.35; // durée totale (s)

/* ---------- Textures ---------- */

/** Emblème en niveaux de gris éclaircis (équivalent de grayscale + brightness). */
function grayEmblem(img: HTMLImageElement, size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const sc = size / Math.max(img.naturalWidth, img.naturalHeight);
  const w = img.naturalWidth * sc;
  const h = img.naturalHeight * sc;
  g.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
  const d = g.getImageData(0, 0, size, size);
  const a = d.data;
  for (let i = 0; i < a.length; i += 4) {
    const l = Math.min(255, (a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114) * 1.8);
    a[i] = a[i + 1] = a[i + 2] = l;
  }
  g.putImageData(d, 0, 0);
  return c;
}

function drawCoinFace(emblem: HTMLCanvasElement | null, question: boolean) {
  const S = 1024;
  const c = S / 2;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;

  const bg = g.createRadialGradient(c, S * 0.38, 0, c, S * 0.38, S * 0.7);
  bg.addColorStop(0, '#748196');
  bg.addColorStop(0.38, '#384355');
  bg.addColorStop(0.67, '#202938');
  bg.addColorStop(1, '#101621');
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);

  g.strokeStyle = 'rgba(219,228,240,0.16)';
  g.lineWidth = 3;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * 400, c + Math.sin(a) * 400);
    g.lineTo(c + Math.cos(a) * 440, c + Math.sin(a) * 440);
    g.stroke();
  }
  g.strokeStyle = 'rgba(212,222,236,0.6)';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(c, c, 440, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(213,222,235,0.47)';
  g.lineWidth = 3;
  g.setLineDash([14, 10]);
  g.beginPath();
  g.arc(c, c, 380, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);

  if (emblem) g.drawImage(emblem, c - 292, c - 292, 584, 584);

  if (question) {
    g.fillStyle = 'rgba(23,30,43,0.95)';
    g.strokeStyle = 'rgba(219,227,238,0.8)';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(c, c, 169, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = '#f0f3f8';
    g.font = '700 190px Georgia, "Times New Roman", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('?', c, c + 8);
  }

  g.fillStyle = '#e7edf7';
  g.font = '700 60px Georgia, "Times New Roman", serif';
  g.textBaseline = 'middle';
  g.shadowColor = '#000';
  g.shadowBlur = 6;
  fillSpacedText(g, 'RÉSILIENCE', c, 900, 12);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Tranche cannelée. */
function drawEdge() {
  const w = 1024;
  const reeds = 96;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = 8;
  const g = c.getContext('2d')!;
  const cols = ['#e4ebf5', '#596575', '#aeb9c8'];
  const rw = w / reeds;
  for (let i = 0; i < reeds; i++) {
    cols.forEach((col, j) => {
      g.fillStyle = col;
      g.fillRect(i * rw + (j * rw) / 3, 0, rw / 3 + 1, 8);
    });
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ---------- Scène ---------- */

function startCoinScene(
  canvas: HTMLCanvasElement,
  emblemImg: HTMLImageElement | null,
  isRevealed: () => boolean,
  canAnimate: () => boolean,
): () => void {
  const renderer = createRenderer(canvas);
  const scene = new THREE.Scene();
  const envTarget = createEnvironment(renderer, scene);

  // Fenêtre visible : 8 unités de haut, 5,2 de large (canvas 260 % × 400 % du jeton)
  const camera = new THREE.PerspectiveCamera(36.87, 5.2 / 8, 0.1, 60);
  camera.position.set(0, 0, 12);

  const emblem = emblemImg ? grayEmblem(emblemImg, 584) : null;
  const questionTex = drawCoinFace(emblem, true);
  const plainTex = drawCoinFace(emblem, false);

  const silver = new THREE.MeshStandardMaterial({
    color: 0xdfe6ef,
    metalness: 1,
    roughness: 0.28,
    envMapIntensity: 1.25,
  });
  const edgeMat = new THREE.MeshStandardMaterial({
    map: drawEdge(),
    metalness: 1,
    roughness: 0.35,
    envMapIntensity: 1.2,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: questionTex,
    metalness: 0.55,
    roughness: 0.42,
    envMapIntensity: 0.9,
  });

  const coin = new THREE.Group();
  scene.add(coin);

  coin.add(new THREE.Mesh(new THREE.CylinderGeometry(R, R, T, 96, 1).rotateX(Math.PI / 2), edgeMat));

  for (const side of [1, -1] as const) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.955, 0.05, 20, 96), silver);
    rim.position.z = (side * T) / 2;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.915, 96), faceMat);
    disc.position.z = (side * T) / 2 + side * 0.002;
    if (side === -1) disc.rotation.y = Math.PI;
    coin.add(rim, disc);
  }

  scene.add(new THREE.DirectionalLight(0xffffff, 1.2).translateX(2).translateY(3).translateZ(5));

  // Halo et anneaux
  const glowMat = new THREE.SpriteMaterial({
    map: makeRadialTexture([
      [0, 'rgba(200,225,255,0.9)'],
      [0.35, 'rgba(141,185,255,0.35)'],
      [1, 'rgba(0,0,0,0)'],
    ]),
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    opacity: 0,
  });
  const glow = new THREE.Sprite(glowMat);
  glow.scale.setScalar(5);
  scene.add(glow);

  const makeRing = () => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xcbdaf0,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(new THREE.RingGeometry(0.95, 1, 64), mat);
    m.visible = false;
    scene.add(m);
    return m;
  };
  const rings = [makeRing(), makeRing()];

  // Particules
  const N = 36;
  const LIFE = 1.25;
  const pPos = new Float32Array(N * 3);
  const pCol = new Float32Array(N * 3);
  const pVel = new Float32Array(N * 3);
  const pAge = new Float32Array(N).fill(99);
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const points = new THREE.Points(
    pGeo,
    new THREE.PointsMaterial({
      size: 0.14,
      map: makeRadialTexture([
        [0, 'rgba(255,255,255,1)'],
        [0.35, 'rgba(168,208,255,0.8)'],
        [1, 'rgba(168,208,255,0)'],
      ], 64),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  points.frustumCulled = false;
  scene.add(points);

  const spawn = () => {
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.9 + Math.random() * 0.9;
      pPos.set([coin.position.x, coin.position.y, 0.3], i * 3);
      pVel.set([Math.cos(a) * sp, Math.sin(a) * sp, 0], i * 3);
      pAge[i] = -Math.random() * 0.06;
    }
  };

  const updateParticles = (dt: number) => {
    let any = false;
    for (let i = 0; i < N; i++) {
      const a = pAge[i];
      if (a >= LIFE) continue;
      any = true;
      pAge[i] = a + dt;
      if (a < 0) continue;
      pPos[i * 3] += pVel[i * 3] * dt;
      pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
      const f = pAge[i] >= LIFE ? 0 : 1 - a / LIFE;
      pCol[i * 3] = f * 0.75;
      pCol[i * 3 + 1] = f * 0.88;
      pCol[i * 3 + 2] = f;
    }
    if (any) {
      (pGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (pGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
  };

  /* ---- État ---- */
  const swapFace = (revealed: boolean) => {
    faceMat.map = revealed ? plainTex : questionTex;
    faceMat.needsUpdate = true;
  };

  let wasRevealed = isRevealed();
  swapFace(wasRevealed);
  let revealAt: number | null = null;
  let idleW = 1;
  let last = performance.now() / 1000;
  let raf = 0;
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

  const frame = () => {
    raf = requestAnimationFrame(frame);
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, now - last);
    last = now;

    pointer.x += (pointer.tx - pointer.x) * 0.08;
    pointer.y += (pointer.ty - pointer.y) * 0.08;

    const rev = isRevealed();
    if (rev && !wasRevealed) {
      wasRevealed = true;
      swapFace(true);
      if (canAnimate()) {
        revealAt = now;
        pAge.fill(99);
        pCol.fill(0);
      }
    } else if (!rev && wasRevealed) {
      wasRevealed = false;
      swapFace(false);
      revealAt = null;
    }

    const t = revealAt === null ? -1 : now - revealAt;
    const tossing = t >= 0 && t < TOTAL;

    let y = 0;
    let rx = 0;
    let ry = 0;
    let rz = 0;
    let s = 1;

    if (tossing) {
      if (t < TOSS) {
        const u = t / TOSS;
        y = HEIGHT * 4 * u * (1 - u);
        rx = Math.PI * 6 * (1 - (1 - u) * (1 - u)); // 3 tours, ralentis à l'arrivée
        ry = 0.35 * Math.sin(u * Math.PI * 3) * (1 - u);
        rz = 0.3 * Math.sin(u * Math.PI * 2) * (1 - u);
        s = 1 + 0.14 * Math.sin(u * Math.PI);
      } else {
        const v = (t - TOSS) / (TOTAL - TOSS);
        y = 0.22 * (1 - v) * (1 - v) * Math.abs(Math.sin(v * Math.PI * 2));
        rx = 0.14 * Math.sin(v * Math.PI * 3) * (1 - v);
      }
    }

    idleW += ((tossing ? 0 : 1) - idleW) * Math.min(1, dt * 6);
    coin.position.y = y + Math.sin(now * 1.6) * 0.035 * idleW;
    coin.rotation.set(
      rx + pointer.y * 0.3 * idleW,
      ry + (Math.sin(now * 0.8) * 0.14 + pointer.x * 0.5) * idleW,
      rz,
    );
    coin.scale.setScalar(s);

    // Anneaux et halo
    rings.forEach((ring, i) => {
      const u = clamp((t - (0.5 + i * 0.1)) / (1.05 + i * 0.2));
      ring.visible = t >= 0 && u > 0 && u < 1;
      if (!ring.visible) return;
      ring.position.set(coin.position.x, coin.position.y, 0.1);
      ring.scale.setScalar(0.6 + (2 + i * 0.6) * u);
      (ring.material as THREE.MeshBasicMaterial).opacity = (u < 0.18 ? u / 0.18 : 1 - u) * 0.9;
    });
    glow.position.set(coin.position.x, coin.position.y, -0.4);
    glowMat.opacity = t >= 0 ? sampleFrames(t, [[0, 0.1], [0.7, 0.6], [1.4, 0.3], [2.2, 0]]) : 0;

    if (t >= 0.72 && t - dt < 0.72) spawn();
    updateParticles(dt);

    renderer.render(scene, camera);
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

  frame();

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    window.removeEventListener('pointermove', onMove);
    disposeObject(scene);
    questionTex.dispose();
    plainTex.dispose();
    envTarget.dispose();
    renderer.dispose();
  };
}

/* ---------- Composant ---------- */

export default function CoinScene({ revealed, animate, onFallback }: CoinSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const revealedRef = useRef(revealed);
  const animateRef = useRef(animate);
  const fallbackRef = useRef(onFallback);

  useEffect(() => {
    revealedRef.current = revealed;
    animateRef.current = animate;
    fallbackRef.current = onFallback;
  }, [revealed, animate, onFallback]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let teardown: (() => void) | undefined;

    loadImage(EMBLEM_SRC)
      .catch(() => null)
      .then(img => {
        if (disposed) return;
        try {
          teardown = startCoinScene(
            canvas,
            img,
            () => revealedRef.current,
            () => animateRef.current,
          );
        } catch {
          fallbackRef.current();
        }
      });

    return () => {
      disposed = true;
      teardown?.();
    };
  }, []);

  return <canvas ref={canvasRef} />;
}
