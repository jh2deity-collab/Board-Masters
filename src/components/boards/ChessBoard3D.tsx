import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ChessCoord, ChessPieceType, ChessState } from '../../engines/chess';
import { ChessBoard, PromotionPicker } from './ChessBoard';
import { PromotionPiece, useChessInteraction } from './useChessInteraction';
import type { Hint } from '../game/hint';

interface Props {
  state: ChessState;
  disabled: boolean;
  showCoordinates: boolean;
  onMove: (from: ChessCoord, to: ChessCoord, promotion?: PromotionPiece) => void;
  /** Suggested move (힌트): origin square tinted, target ringed. */
  hint?: Hint | null;
}

/* ================================================================== */
/* Geometry & materials                                               */
/* ================================================================== */

const FRAME = 9.4; // board incl. border, in square units
const FILES = 'abcdefgh';

const sq = (row: number, col: number) => new THREE.Vector3(col - 3.5, 0, row - 3.5);

function lathe(points: [number, number][], segments = 56): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)),
    segments
  );
}

function arc(cy: number, r: number, from: number, to: number, steps = 10): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps;
    out.push([Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

const BASE: [number, number][] = [
  [0, 0],
  [0.36, 0],
  [0.375, 0.025],
  [0.37, 0.06],
  [0.33, 0.085],
  [0.3, 0.1],
  [0.3, 0.12],
  [0.32, 0.135],
  [0.29, 0.16],
];

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false)!;
  merged.computeVertexNormals();
  return merged;
}

function buildPieceGeometries(): Record<ChessPieceType, THREE.BufferGeometry> {
  const pawn = lathe([
    ...BASE.map(([r, y]) => [r * 0.88, y] as [number, number]),
    [0.2, 0.19],
    [0.15, 0.3],
    [0.115, 0.39],
    [0.18, 0.405],
    [0.18, 0.43],
    [0.1, 0.445],
    ...arc(0.53, 0.115, -1.05, Math.PI / 2),
  ]);

  const rookBody = lathe([
    ...BASE,
    [0.25, 0.19],
    [0.215, 0.46],
    [0.25, 0.5],
    [0.265, 0.53],
    [0.265, 0.62],
    [0.2, 0.62],
    [0.2, 0.585],
    [0, 0.585],
  ]);
  const merlons: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const m = new THREE.BoxGeometry(0.11, 0.09, 0.07);
    m.translate(0, 0.665, 0.232);
    m.rotateY(a);
    merlons.push(m);
  }
  const rook = merge([rookBody, ...merlons]);

  const bishop = lathe([
    ...BASE,
    [0.21, 0.19],
    [0.13, 0.42],
    [0.1, 0.5],
    [0.175, 0.52],
    [0.175, 0.55],
    [0.09, 0.565],
    [0.12, 0.61],
    [0.145, 0.68],
    [0.13, 0.76],
    [0.085, 0.83],
    [0.035, 0.865],
    ...arc(0.905, 0.045, -Math.PI / 2, Math.PI / 2, 8),
  ]);

  const queenBody = lathe([
    ...BASE.map(([r, y]) => [r * 1.04, y] as [number, number]),
    [0.23, 0.19],
    [0.14, 0.48],
    [0.115, 0.64],
    [0.19, 0.665],
    [0.19, 0.7],
    [0.115, 0.715],
    [0.15, 0.79],
    [0.205, 0.9],
    [0.17, 0.915],
    [0.08, 0.92],
    ...arc(0.975, 0.055, -Math.PI / 2, Math.PI / 2, 8),
  ]);
  const crown: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ball = new THREE.SphereGeometry(0.032, 12, 8);
    ball.translate(Math.cos(a) * 0.19, 0.92, Math.sin(a) * 0.19);
    crown.push(ball);
  }
  const queen = merge([queenBody, ...crown]);

  const kingBody = lathe([
    ...BASE.map(([r, y]) => [r * 1.05, y] as [number, number]),
    [0.235, 0.19],
    [0.145, 0.5],
    [0.12, 0.67],
    [0.195, 0.695],
    [0.195, 0.73],
    [0.12, 0.745],
    [0.16, 0.83],
    [0.18, 0.9],
    [0.13, 0.95],
    [0.06, 0.975],
    [0, 0.98],
  ]);
  const crossV = new THREE.BoxGeometry(0.06, 0.22, 0.06);
  crossV.translate(0, 1.08, 0);
  const crossH = new THREE.BoxGeometry(0.17, 0.06, 0.06);
  crossH.translate(0, 1.1, 0);
  const king = merge([kingBody, crossV, crossH]);

  // Knight: turned base + carved horse head (profile extruded)
  const knightBase = lathe([...BASE, [0.27, 0.2], [0, 0.2]]);
  const s = new THREE.Shape();
  s.moveTo(0.2, 0.18);
  s.quadraticCurveTo(0.26, 0.42, 0.17, 0.6);
  s.quadraticCurveTo(0.12, 0.72, 0.04, 0.8);
  s.lineTo(0.0, 0.86);
  s.lineTo(-0.04, 0.77);
  s.quadraticCurveTo(-0.14, 0.72, -0.22, 0.6);
  s.quadraticCurveTo(-0.3, 0.52, -0.27, 0.47);
  s.quadraticCurveTo(-0.22, 0.43, -0.12, 0.47);
  s.quadraticCurveTo(-0.05, 0.44, -0.08, 0.38);
  s.quadraticCurveTo(-0.2, 0.28, -0.2, 0.18);
  s.lineTo(0.2, 0.18);
  const head = new THREE.ExtrudeGeometry(s, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.035,
    bevelSegments: 4,
    curveSegments: 14,
  });
  head.translate(0, 0, -0.08);
  const knight = merge([knightBase, head]);

  return { p: pawn, r: rook, n: knight, b: bishop, q: queen, k: king };
}

/* ------------------------------------------------------------------ */
/* Procedural wood textures                                            */
/* ------------------------------------------------------------------ */

function rand(seed: number) {
  let t = seed;
  return () => {
    t = (t * 9301 + 49297) % 233280;
    return t / 233280;
  };
}

function grain(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  lines: number,
  r: () => number,
  vertical = false
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = color;
  for (let i = 0; i < lines; i++) {
    ctx.globalAlpha = 0.25 + r() * 0.75;
    ctx.lineWidth = 0.6 + r() * 1.6;
    ctx.beginPath();
    const off = r() * (vertical ? w : h);
    const amp = 1 + r() * 3;
    const freq = 0.01 + r() * 0.02;
    for (let t = 0; t <= (vertical ? h : w); t += 6) {
      const d = off + Math.sin(t * freq + i) * amp;
      if (vertical) ctx.lineTo(x + d, y + t);
      else ctx.lineTo(x + t, y + d);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function squaresTexture(): THREE.CanvasTexture {
  const size = 1024;
  const cell = size / 8;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d')!;
  const r = rand(7);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const light = (row + col) % 2 === 0;
      const x = col * cell;
      const y = row * cell;
      const g = ctx.createLinearGradient(x, y, x + cell, y + cell);
      if (light) {
        g.addColorStop(0, '#ecdcba');
        g.addColorStop(1, '#dfc89f');
      } else {
        g.addColorStop(0, '#a97a4e');
        g.addColorStop(1, '#93653c');
      }
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cell, cell);
      grain(ctx, x, y, cell, cell, light ? 'rgba(150,105,55,0.10)' : 'rgba(55,30,12,0.16)', 26, r, (row + col) % 4 < 2);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function frameTexture(showCoordinates: boolean): THREE.CanvasTexture {
  const size = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, '#4a321d');
  g.addColorStop(1, '#2e1f12');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  grain(ctx, 0, 0, size, size, 'rgba(0,0,0,0.22)', 140, rand(3));
  grain(ctx, 0, 0, size, size, 'rgba(255,210,150,0.05)', 60, rand(11));

  const margin = (size * (FRAME - 8)) / 2 / FRAME;
  // brass inlay line
  ctx.strokeStyle = 'rgba(214,180,110,0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(margin - 9, margin - 9, size - 2 * margin + 18, size - 2 * margin + 18);

  if (showCoordinates) {
    const cell = (size - 2 * margin) / 8;
    ctx.fillStyle = 'rgba(232,212,170,0.85)';
    ctx.font = '600 30px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 8; i++) {
      const cx = margin + cell * (i + 0.5);
      ctx.fillText(FILES[i], cx, size - margin / 2 + 2);
      ctx.fillText(String(8 - i), margin / 2, cx);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function radialTexture(inner: string, outer: string): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ================================================================== */
/* Scene                                                              */
/* ================================================================== */

interface SceneCtx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  pieces: THREE.Group;
  overlays: THREE.Group;
  squares: THREE.Mesh;
  frameMat: THREE.MeshStandardMaterial;
  geos: Record<ChessPieceType, THREE.BufferGeometry>;
  mats: { w: THREE.MeshPhysicalMaterial; b: THREE.MeshPhysicalMaterial };
  overlayMats: Record<string, THREE.Material>;
  overlayGeos: Record<string, THREE.BufferGeometry>;
  dirty: boolean;
  anims: { mesh: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; start: number; dur: number; lift: number }[];
  lifted: THREE.Object3D | null;
  dispose: () => void;
}

function createScene(container: HTMLDivElement): SceneCtx {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.4;

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 15.4, 13.6);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, -0.2, 0.35);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.rotateSpeed = 0.55;
  controls.minPolarAngle = 0.18;
  controls.maxPolarAngle = 1.02;
  controls.minAzimuthAngle = -0.6;
  controls.maxAzimuthAngle = 0.6;
  controls.minDistance = 17;
  controls.maxDistance = 25;
  controls.update();
  controls.saveState();

  // Lights: warm key with soft shadows, cool fill, gentle sky
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x2a1d10, 0.3));
  const key = new THREE.DirectionalLight(0xffe2b8, 2.6);
  key.position.set(-6, 10, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -9;
  key.shadow.camera.right = 9;
  key.shadow.camera.top = 9;
  key.shadow.camera.bottom = -9;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 30;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 5;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xc9d6ff, 0.6);
  rim.position.set(6, 5, -7);
  scene.add(rim);

  // Board
  const frameMat = new THREE.MeshStandardMaterial({ map: frameTexture(true), roughness: 0.55, metalness: 0 });
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x24170c, roughness: 0.6 });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(FRAME, 0.5, FRAME), [
    sideMat,
    sideMat,
    frameMat,
    sideMat,
    sideMat,
    sideMat,
  ]);
  frame.position.y = -0.25;
  frame.receiveShadow = true;
  frame.castShadow = true;
  scene.add(frame);

  const squares = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8),
    new THREE.MeshPhysicalMaterial({
      map: squaresTexture(),
      roughness: 0.48,
      clearcoat: 0.35,
      clearcoatRoughness: 0.4,
    })
  );
  squares.rotation.x = -Math.PI / 2;
  squares.position.y = 0.002;
  squares.receiveShadow = true;
  scene.add(squares);

  // Soft shadow of the whole board on the (transparent) table
  const table = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.5 }));
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.5;
  table.receiveShadow = true;
  scene.add(table);

  const geos = buildPieceGeometries();
  const mats = {
    w: new THREE.MeshPhysicalMaterial({
      color: 0xd9bb85,
      roughness: 0.42,
      clearcoat: 0.5,
      clearcoatRoughness: 0.32,
      sheen: 0.15,
      sheenColor: new THREE.Color(0xfff2d8),
    }),
    b: new THREE.MeshPhysicalMaterial({
      color: 0x2a211b,
      roughness: 0.3,
      clearcoat: 0.9,
      clearcoatRoughness: 0.18,
    }),
  };

  const overlayMats: Record<string, THREE.Material> = {
    last: new THREE.MeshBasicMaterial({ color: 0xe0b84a, transparent: true, opacity: 0.38, depthWrite: false }),
    selected: new THREE.MeshBasicMaterial({ color: 0xf0c75a, transparent: true, opacity: 0.55, depthWrite: false }),
    hint: new THREE.MeshBasicMaterial({ color: 0x2f7a5c, transparent: true, opacity: 0.5, depthWrite: false }),
    hintRing: new THREE.MeshBasicMaterial({ color: 0x2f7a5c, transparent: true, opacity: 0.95, depthWrite: false }),
    hover: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, depthWrite: false }),
    dot: new THREE.MeshBasicMaterial({ color: 0x1b120a, transparent: true, opacity: 0.38, depthWrite: false }),
    ring: new THREE.MeshBasicMaterial({ color: 0x1b120a, transparent: true, opacity: 0.42, depthWrite: false }),
    check: new THREE.MeshBasicMaterial({
      map: radialTexture('rgba(235,60,45,0.95)', 'rgba(235,60,45,0)'),
      transparent: true,
      depthWrite: false,
    }),
  };
  const overlayGeos: Record<string, THREE.BufferGeometry> = {
    square: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    dot: new THREE.CircleGeometry(0.14, 32).rotateX(-Math.PI / 2),
    ring: new THREE.RingGeometry(0.38, 0.47, 48).rotateX(-Math.PI / 2),
    glow: new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2),
  };

  const pieces = new THREE.Group();
  const overlays = new THREE.Group();
  scene.add(overlays, pieces);

  const ctx: SceneCtx = {
    renderer,
    scene,
    camera,
    controls,
    pieces,
    overlays,
    squares,
    frameMat,
    geos,
    mats,
    overlayMats,
    overlayGeos,
    dirty: true,
    anims: [],
    lifted: null,
    dispose: () => {},
  };

  // A turned board is wider on screen: zoom out just enough to keep every corner in frame.
  const fitToAngle = () => {
    const a = Math.abs(controls.getAzimuthalAngle());
    const zoom = 1 / (Math.cos(a) + Math.sin(a) * 0.85);
    if (Math.abs(camera.zoom - zoom) > 1e-4) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
  };
  controls.addEventListener('change', () => {
    fitToAngle();
    ctx.dirty = true;
  });

  // Render loop — only draws when something changed
  let raf = 0;
  const loop = (t: number) => {
    raf = requestAnimationFrame(loop);
    const damping = controls.update();
    if (ctx.anims.length) {
      ctx.dirty = true;
      ctx.anims = ctx.anims.filter((a) => {
        const k = Math.min(1, (t - a.start) / a.dur);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        a.mesh.position.lerpVectors(a.from, a.to, e);
        a.mesh.position.y = a.to.y + Math.sin(Math.PI * e) * a.lift;
        return k < 1;
      });
    }
    if (ctx.dirty || damping) {
      ctx.dirty = false;
      renderer.render(scene, camera);
    }
  };
  raf = requestAnimationFrame(loop);

  const ro = new ResizeObserver(() => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    ctx.dirty = true;
  });
  ro.observe(container);

  ctx.dispose = () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    controls.dispose();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        if (!Object.values(geos).includes(m.geometry) && !Object.values(overlayGeos).includes(m.geometry)) m.geometry.dispose();
      }
    });
    Object.values(geos).forEach((g) => g.dispose());
    Object.values(overlayGeos).forEach((g) => g.dispose());
    [mats.w, mats.b, frameMat, sideMat, squares.material as THREE.Material, ...Object.values(overlayMats)].forEach((m) => {
      const mm = m as THREE.MeshStandardMaterial;
      mm.map?.dispose();
      m.dispose();
    });
    envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };

  return ctx;
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/* ================================================================== */
/* Component                                                          */
/* ================================================================== */

export const ChessBoard3D: React.FC<Props> = (props) => {
  const { state, disabled, showCoordinates, onMove, hint } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SceneCtx | null>(null);
  const [supported] = useState(hasWebGL);
  const [hover, setHover] = useState<ChessCoord | null>(null);
  const prevLogLen = useRef(state.moveLog.length);

  const ui = useChessInteraction(state, disabled, onMove);
  const clickRef = useRef(ui.handleSquareClick);
  clickRef.current = ui.handleSquareClick;

  // ---------------------------------------------------------------- mount
  useEffect(() => {
    if (!supported || !containerRef.current) return;
    const ctx = createScene(containerRef.current);
    sceneRef.current = ctx;
    const el = ctx.renderer.domElement;
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    const pick = (e: PointerEvent): ChessCoord | null => {
      const rect = el.getBoundingClientRect();
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(ndc, ctx.camera);
      const hit = ray.intersectObject(ctx.squares)[0];
      if (!hit?.uv) return null;
      const col = Math.min(7, Math.floor(hit.uv.x * 8));
      const row = Math.min(7, Math.floor((1 - hit.uv.y) * 8));
      return { row, col };
    };

    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 6) return; // that was a camera drag
      const sqr = pick(e);
      if (sqr) clickRef.current(sqr.row, sqr.col);
    };
    const onMoveEvt = (e: PointerEvent) => {
      if (down) return;
      const sqr = pick(e);
      setHover((prev) => (prev?.row === sqr?.row && prev?.col === sqr?.col ? prev : sqr));
    };
    const onLeave = () => setHover(null);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointermove', onMoveEvt);
    el.addEventListener('pointerleave', onLeave);

    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointermove', onMoveEvt);
      el.removeEventListener('pointerleave', onLeave);
      ctx.dispose();
      sceneRef.current = null;
    };
  }, [supported]);

  // ---------------------------------------------------------------- coordinates
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    ctx.frameMat.map?.dispose();
    ctx.frameMat.map = frameTexture(showCoordinates);
    ctx.frameMat.needsUpdate = true;
    ctx.dirty = true;
  }, [showCoordinates, supported]);

  // ---------------------------------------------------------------- pieces
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    ctx.pieces.clear();
    ctx.anims = [];
    ctx.lifted = null;

    const advanced = state.moveLog.length > prevLogLen.current;
    prevLogLen.current = state.moveLog.length;
    const lm = state.lastMove;

    state.board.forEach((rowArr, r) =>
      rowArr.forEach((piece, c) => {
        if (!piece) return;
        const mesh = new THREE.Mesh(ctx.geos[piece.type], ctx.mats[piece.color]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.position.copy(sq(r, c));
        // knights show their carved profile to the player; the two sides face each other
        if (piece.type === 'n') mesh.rotation.y = piece.color === 'w' ? 0.18 : Math.PI - 0.18;
        else mesh.rotation.y = (r * 7 + c * 3) * 0.37; // vary grain highlights
        mesh.userData = { row: r, col: c };
        ctx.pieces.add(mesh);

        if (advanced && lm && lm.to.row === r && lm.to.col === c) {
          const from = sq(lm.from.row, lm.from.col);
          mesh.position.copy(from);
          ctx.anims.push({
            mesh,
            from,
            to: sq(r, c),
            start: performance.now(),
            dur: piece.type === 'n' ? 420 : 340,
            lift: piece.type === 'n' ? 0.55 : 0.12,
          });
        }
      })
    );
    ctx.dirty = true;
  }, [state.board, state.lastMove, state.moveLog.length, supported]);

  // ---------------------------------------------------------------- overlays
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    const { overlays, overlayGeos: G, overlayMats: M } = ctx;
    overlays.clear();
    const add = (geo: string, mat: string, r: number, c: number, y = 0.006) => {
      const m = new THREE.Mesh(G[geo], M[mat]);
      m.position.copy(sq(r, c));
      m.position.y = y;
      m.renderOrder = 1;
      overlays.add(m);
    };

    if (state.lastMove) {
      add('square', 'last', state.lastMove.from.row, state.lastMove.from.col);
      add('square', 'last', state.lastMove.to.row, state.lastMove.to.col);
    }
    if (hint?.kind === 'move') {
      add('square', 'hint', hint.from.row, hint.from.col, 0.0065);
      add('square', 'hint', hint.to.row, hint.to.col, 0.0065);
      add('ring', 'hintRing', hint.to.row, hint.to.col, 0.0095);
    }
    if (ui.checkedKing) add('glow', 'check', ui.checkedKing.row, ui.checkedKing.col, 0.008);
    if (ui.selected) add('square', 'selected', ui.selected.row, ui.selected.col, 0.007);
    ui.legalTargetMap.forEach((_m, key) => {
      const [r, c] = key.split(',').map(Number);
      add(state.board[r][c] ? 'ring' : 'dot', state.board[r][c] ? 'ring' : 'dot', r, c, 0.009);
    });

    const canAct = !disabled && state.status === 'playing' && state.turn === 'w';
    const hoverActionable =
      hover &&
      canAct &&
      (state.board[hover.row][hover.col]?.color === 'w' || ui.legalTargetMap.has(`${hover.row},${hover.col}`));
    if (hover && hoverActionable) add('square', 'hover', hover.row, hover.col, 0.008);
    ctx.renderer.domElement.style.cursor = hoverActionable ? 'pointer' : 'grab';

    // lift the selected piece a little
    ctx.pieces.children.forEach((p) => {
      const isSel = ui.selected && p.userData.row === ui.selected.row && p.userData.col === ui.selected.col;
      if (!ctx.anims.some((a) => a.mesh === p)) p.position.y = isSel ? 0.14 : 0;
    });
    ctx.dirty = true;
  }, [state, ui.selected, ui.legalTargetMap, ui.checkedKing, hover, disabled, supported, hint]);

  if (!supported) return <ChessBoard {...props} />;

  return (
    <div className="relative w-full mx-auto select-none aspect-square">
      <div ref={containerRef} className="absolute inset-0" aria-label="3D 체스판" role="application" />

      <button
        type="button"
        onClick={() => {
          sceneRef.current?.controls.reset();
          if (sceneRef.current) sceneRef.current.dirty = true;
        }}
        className="absolute top-2 right-2 z-10 px-3 py-1.5 rounded-full bg-[#141311]/70 backdrop-blur border border-white/[0.08] text-[11px] font-medium text-slate-300 hover:text-slate-50 hover:border-white/20 transition-colors cursor-pointer"
        title="카메라 시점을 처음 위치로 되돌립니다"
      >
        시점 초기화
      </button>
      <p className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[11px] text-slate-500 pointer-events-none whitespace-nowrap">
        드래그로 회전 · 휠로 확대
      </p>

      {ui.pendingPromo && <PromotionPicker onChoose={ui.handleChoosePromo} onCancel={ui.cancelPromo} />}
    </div>
  );
};

export default ChessBoard3D;
