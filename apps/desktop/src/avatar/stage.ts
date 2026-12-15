// Escenario del avatar: un solo motor gráfico para todas las vistas (el botón, la conversación, el
// editor). Cada vista es un lienzo 2D que recibe la imagen ya dibujada, así no se abre un contexto
// gráfico por cada cara en pantalla. Se detiene cuando ninguna vista se ve o la ventana está oculta.
// Este archivo se carga solo cuando hace falta: el ERP parte sin él.
import * as THREE from "three";
import logoUrl from "../assets/simbolo.png";
import { buildCore } from "./models/core";
import { glowTexture, type AvatarRig, type RigFrame } from "./models/parts";
import { buildSentinel } from "./models/sentinel";
import { POSES, blinkAmount, nextBlink, rng, talkLevel, type AvatarState, type AvatarTone, type Blink } from "./state";

export type AvatarModel = "core" | "sentinel";
export interface ViewProps { model: AvatarModel; accent: number; state: AvatarState; speaking: boolean }
export interface ViewHandle { set(p: ViewProps): void; dispose(): void }

/** Colores de acento que puede elegir el negocio. */
export const ACCENTS = ["#22d3ee", "#8b5cf6", "#3b82f6", "#e2e8f0"];
const TONES: Record<Exclude<AvatarTone, "accent">, string> = { warn: "#f59e0b", error: "#ef4444", ok: "#34d399", dim: "#64748b" };

/** Lado máximo, en píxeles, con que se dibuja una vista. */
const MAX_PX = 512;
const FPS = 30;

interface View {
  canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; props: ViewProps;
  scene: THREE.Scene; camera: THREE.PerspectiveCamera; rig: AvatarRig; rim: THREE.PointLight;
  visible: boolean; born: number; rand: () => number; blink: Blink;
  /** Valores suavizados del gesto. */
  cur: { eyeOpen: number; eyeTilt: number; eyeWide: number; glow: number; working: number; lookX: number; lookY: number; talk: number; color: THREE.Color };
  gaze: { x: number; y: number; until: number };
  watch: IntersectionObserver;
}

let renderer: THREE.WebGLRenderer | null = null;
let env: THREE.Texture | null = null;
let glow: THREE.Texture | null = null;
let logo: THREE.Texture | null = null;
const views = new Set<View>();
let raf = 0;
let last = 0;
let lastPulse = -10;
const clock = () => performance.now() / 1000;
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** La voz avisó una palabra: sirve para acompañarla con la boca. */
export function speechPulse(): void { lastPulse = clock(); }

function boot(): THREE.WebGLRenderer {
  if (renderer) return renderer;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  r.setPixelRatio(1);
  r.setSize(MAX_PX, MAX_PX, false);
  r.setClearColor(0x000000, 0);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  const pmrem = new THREE.PMREMGenerator(r);
  env = pmrem.fromScene(studio(), 0.03).texture;
  pmrem.dispose();
  glow = glowTexture();
  logo = new THREE.TextureLoader().load(logoUrl);
  logo.colorSpace = THREE.SRGBColorSpace;
  r.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); stop(); });
  r.domElement.addEventListener("webglcontextrestored", () => start());
  renderer = r;
  return r;
}

/**
 * El entorno que se refleja en los materiales: un estudio oscuro con una sola luz grande arriba a la
 * izquierda, un relleno suave y un rebote frío desde abajo. Hecho aquí: no se carga ninguna imagen.
 */
function studio(): THREE.Scene {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(30, 24, 16), new THREE.MeshBasicMaterial({ color: 0x0b1119, side: THREE.BackSide })));
  const panel = (w: number, h: number, x: number, y: number, z: number, power: number, color = 0xffffff) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(16, 9, -8, 17, 9, 7);
  panel(7, 12, 16, 3, 5, 1.6);
  panel(18, 4, 0, -11, 7, 0.8, 0x59d6ff);
  return s;
}

function makeRig(model: AvatarModel): AvatarRig {
  const assets = { glow: glow!, logo };
  return model === "sentinel" ? buildSentinel(assets) : buildCore(assets);
}

function frame(v: View, camera: THREE.PerspectiveCamera): void {
  camera.position.set(0, v.rig.framing.y + 0.12, v.rig.framing.distance);
  camera.lookAt(0, v.rig.framing.y, 0);
}

export function mount(canvas: HTMLCanvasElement, props: ViewProps): ViewHandle {
  boot();
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("sin lienzo 2D");
  const scene = new THREE.Scene();
  scene.environment = env;
  scene.environmentIntensity = 1;
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(2.2, 3, 4);
  const fill = new THREE.HemisphereLight(0xcfe8ff, 0x0b1220, 0.5);
  const rim = new THREE.PointLight(0xffffff, 26, 14, 2);
  rim.position.set(-3.2, 1.2, -1.6);
  scene.add(key, fill, rim);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 60);
  const rig = makeRig(props.model);
  scene.add(rig.root);
  const born = clock();
  const rand = rng(Math.floor(born * 1000) ^ (views.size + 1) * 7919);
  const v: View = {
    canvas, ctx, props, scene, camera, rig, rim, visible: true, born, rand, blink: nextBlink(0, rand),
    cur: { ...pick(POSES[props.state]), working: 0, lookX: 0, lookY: 0, talk: 0, color: new THREE.Color(toneColor(props)) },
    gaze: { x: 0, y: 0, until: 0 },
    watch: new IntersectionObserver((es) => { v.visible = es.some((e) => e.isIntersecting); if (v.visible) start(); }),
  };
  frame(v, camera);
  v.watch.observe(canvas);
  views.add(v);
  start();
  draw(v, 0); // una imagen de inmediato, aunque el movimiento esté detenido
  return {
    set(p) {
      if (p.model !== v.props.model) {
        scene.remove(v.rig.root); v.rig.dispose();
        v.rig = makeRig(p.model); scene.add(v.rig.root); frame(v, camera);
      }
      v.props = p;
      start();
    },
    dispose() {
      v.watch.disconnect(); views.delete(v); v.rig.dispose();
      if (!views.size) stop();
    },
  };
}

const pick = (p: (typeof POSES)[AvatarState]) => ({ eyeOpen: p.eyeOpen, eyeTilt: p.eyeTilt, eyeWide: p.eyeWide, glow: p.glow });
function toneColor(p: ViewProps): string {
  const tone = POSES[p.state].tone;
  return tone === "accent" ? ACCENTS[p.accent] ?? ACCENTS[0]! : TONES[tone];
}

const target = new THREE.Color();
function draw(v: View, dt: number): void {
  if (!renderer) return;
  const pose = POSES[v.props.state];
  const t = clock() - v.born;
  const still = calm();
  const k = dt <= 0 ? 1 : 1 - Math.exp(-dt * 7); // suavizado: llega al gesto nuevo en unos 300 ms
  const c = v.cur;
  c.eyeOpen += (pose.eyeOpen - c.eyeOpen) * k;
  c.eyeTilt += (pose.eyeTilt - c.eyeTilt) * k;
  c.eyeWide += (pose.eyeWide - c.eyeWide) * k;
  c.glow += (pose.glow - c.glow) * k;
  c.working += ((pose.working ? 1 : 0) - c.working) * k;
  c.color.lerp(target.set(toneColor(v.props)), k);
  // Mirada: al frente con pequeños cambios de foco; recorriendo al trabajar; arriba al pensar.
  if (t > v.gaze.until) {
    const wide = pose.look === "scan" ? 0.9 : 0.28;
    v.gaze = { x: (v.rand() - 0.5) * 2 * wide, y: pose.look === "up" ? 0.55 + v.rand() * 0.3 : (v.rand() - 0.5) * 0.5, until: t + (pose.look === "scan" ? 0.5 + v.rand() * 0.9 : 1.8 + v.rand() * 3.2) };
  }
  const kg = dt <= 0 ? 1 : 1 - Math.exp(-dt * 11);
  c.lookX += ((still ? 0 : v.gaze.x) - c.lookX) * kg;
  c.lookY += ((still ? 0 : v.gaze.y) - c.lookY) * kg;
  if (t > v.blink.at + v.blink.dur) v.blink = nextBlink(t, v.rand);
  const level = talkLevel(clock(), v.props.speaking, lastPulse);
  c.talk += (level - c.talk) * (dt <= 0 ? 1 : 1 - Math.exp(-dt * 22));
  const sway = still ? 0 : pose.sway;
  const f: RigFrame = {
    t, eyeOpen: c.eyeOpen, eyeTilt: c.eyeTilt, eyeWide: c.eyeWide, blink: still ? 0 : blinkAmount(v.blink, t),
    lookX: c.lookX, lookY: c.lookY, talk: c.talk, glow: c.glow, color: c.color,
    // Cabeza: giros chicos (hasta unos 4°) hechos de ondas lentas que no calzan entre sí.
    yaw: sway * (0.045 * Math.sin(t * 0.47) + 0.02 * Math.sin(t * 1.13 + 1)) + c.lookX * 0.05,
    pitch: sway * (0.028 * Math.sin(t * 0.38 + 2) + 0.012 * Math.sin(t * 0.97)) - c.lookY * 0.04 + c.talk * 0.012,
    roll: sway * 0.02 * Math.sin(t * 0.29 + 0.7),
    bob: still ? 0 : Math.sin(t * 1.25),
    working: c.working,
  };
  v.rig.update(f);
  v.rim.color.copy(c.color);
  // Se dibuja en una esquina del motor, al tamaño de la vista, y se copia a su lienzo.
  const size = Math.max(1, Math.min(MAX_PX, v.canvas.width));
  renderer.setViewport(0, 0, size, size);
  renderer.setScissor(0, 0, size, size);
  renderer.setScissorTest(true);
  renderer.clear();
  renderer.render(v.scene, v.camera);
  v.ctx.clearRect(0, 0, v.canvas.width, v.canvas.height);
  v.ctx.drawImage(renderer.domElement, 0, MAX_PX - size, size, size, 0, 0, v.canvas.width, v.canvas.height);
}

function tick(now: number): void {
  raf = 0;
  if (document.hidden || ![...views].some((v) => v.visible)) return; // nadie mira: no se dibuja
  const due = 1000 / (calm() ? 8 : FPS);
  if (now - last >= due - 1) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    for (const v of views) if (v.visible) draw(v, dt);
  }
  raf = requestAnimationFrame(tick);
}
function start(): void { if (!raf && views.size) { last = performance.now(); raf = requestAnimationFrame(tick); } }
function stop(): void { if (raf) cancelAnimationFrame(raf); raf = 0; }
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (!document.hidden) start(); });
