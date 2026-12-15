// Piezas que comparten los modelos hechos por código: ojos luminosos, barras de voz y resplandores.
// Todo es geometría y texturas generadas aquí: no se carga ningún archivo de terceros.
import * as THREE from "three";

/** Lo que el modelo recibe en cada cuadro, ya suavizado por el escenario. */
export interface RigFrame {
  /** Segundos desde que se montó. */
  t: number;
  eyeOpen: number; eyeTilt: number; eyeWide: number;
  /** 0 abierto, 1 cerrado. */
  blink: number;
  /** Mirada: −1 a 1 en cada eje. */
  lookX: number; lookY: number;
  /** Nivel de voz, 0 a 1. */
  talk: number;
  glow: number;
  color: THREE.Color;
  /** Giro de la cabeza en radianes. */
  yaw: number; pitch: number; roll: number;
  /** Subir y bajar suave (respiración o flotar), −1 a 1. */
  bob: number;
  /** 0 a 1: el indicador de actividad está encendido. */
  working: number;
}

export interface AvatarRig {
  root: THREE.Group;
  /** Dónde mira la cámara y desde qué distancia. */
  framing: { y: number; distance: number };
  update(f: RigFrame): void;
  dispose(): void;
}

export function roundedRect(w: number, h: number, r: number): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2, k = Math.min(r, w / 2, h / 2);
  s.moveTo(x + k, y); s.lineTo(x + w - k, y); s.quadraticCurveTo(x + w, y, x + w, y + k);
  s.lineTo(x + w, y + h - k); s.quadraticCurveTo(x + w, y + h, x + w - k, y + h);
  s.lineTo(x + k, y + h); s.quadraticCurveTo(x, y + h, x, y + h - k);
  s.lineTo(x, y + k); s.quadraticCurveTo(x, y, x + k, y);
  return new THREE.ShapeGeometry(s, 10);
}

/** Resplandor redondo que se desvanece hacia el borde. */
export function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)"); grad.addColorStop(0.35, "rgba(255,255,255,.42)"); grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface EyeSpec { width: number; height: number; radius: number; glow: number }
export interface Eyes {
  /** Un grupo por ojo: el modelo lo ubica y lo orienta sobre su visor. */
  left: THREE.Group; right: THREE.Group;
  update(f: RigFrame): void;
  dispose(): void;
}

/** Dos ojos luminosos. La expresión sale de su abertura, su ancho y su inclinación. */
export function makeEyes(spec: EyeSpec, glow: THREE.Texture): Eyes {
  const geo = roundedRect(spec.width, spec.height, spec.radius);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const halo = new THREE.SpriteMaterial({ map: glow, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0.4 });
  const one = () => {
    const g = new THREE.Group();
    const m = new THREE.Mesh(geo, mat);
    const s = new THREE.Sprite(halo);
    s.scale.set(spec.glow, spec.glow * 0.7, 1);
    s.position.z = 0.004; // por delante del ojo: es luz, no tapa
    g.add(s, m);
    return { g, m, s };
  };
  const l = one(), r = one();
  return {
    left: l.g, right: r.g,
    update(f) {
      // Al hablar la luz acompaña a la voz, apenas.
      mat.color.copy(f.color).multiplyScalar(Math.min(1.6, 0.85 + 0.25 * f.glow + 0.2 * f.talk));
      halo.color.copy(f.color);
      halo.opacity = Math.min(0.75, 0.3 * f.glow + 0.12 * f.talk);
      const open = Math.max(0.06, f.eyeOpen * (1 - 0.94 * f.blink));
      for (const [e, side] of [[l, 1], [r, -1]] as const) {
        e.m.scale.set(f.eyeWide, open, 1);
        e.m.rotation.z = side * f.eyeTilt;
        e.s.scale.set(spec.glow * f.eyeWide, spec.glow * 0.7 * (0.5 + 0.5 * open), 1);
      }
    },
    dispose() { geo.dispose(); mat.dispose(); halo.dispose(); },
  };
}

export interface VoiceBars { group: THREE.Group; update(f: RigFrame): void; dispose(): void }

/** Barras finas que suben con la voz: hacen de boca en los modelos que no tienen una. */
export function makeVoiceBars(count: number, width: number, gap: number, height: number): VoiceBars {
  const geo = roundedRect(width, height, width / 2);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, opacity: 0 });
  const group = new THREE.Group();
  const bars: THREE.Mesh[] = [];
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(geo, mat);
    m.position.x = (i - (count - 1) / 2) * (width + gap);
    group.add(m); bars.push(m);
  }
  return {
    group,
    update(f) {
      mat.color.copy(f.color);
      mat.opacity = Math.min(1, f.talk * 3);
      group.visible = mat.opacity > 0.02;
      bars.forEach((b, i) => {
        const mid = 1 - Math.abs(i - (count - 1) / 2) / count;
        const wave = 0.55 + 0.45 * Math.sin(f.t * (11 + i * 2.3) + i * 1.7);
        b.scale.y = 0.25 + f.talk * mid * (1.2 + 2.6 * wave);
      });
    },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}

/** Pone un objeto sobre una esfera (convención de three: el frente es +z) mirando hacia afuera. */
export function onSphere(obj: THREE.Object3D, r: number, lon: number, lat: number): void {
  obj.position.set(r * Math.sin(lon) * Math.cos(lat), r * Math.sin(lat), r * Math.cos(lon) * Math.cos(lat));
  obj.lookAt(obj.position.clone().multiplyScalar(2));
}

export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
  });
}
