// NÚCLEO Core: una esfera de placas grafito con un visor de vidrio negro y dos ojos de luz.
// Geometría original hecha por código (ruta A de la auditoría): no usa modelos de terceros.
import * as THREE from "three";
import { disposeTree, makeEyes, makeVoiceBars, onSphere, type AvatarRig, type RigFrame } from "./parts";

const GAP = 0.02;
/** Parche de esfera entre dos longitudes (0 = frente, positivo hacia la derecha) y dos colatitudes. */
function patch(r: number, lon0: number, lon1: number, th0: number, th1: number): THREE.SphereGeometry {
  // En SphereGeometry el frente (+z) queda en phi = π/2, y sumar longitud lleva hacia +x.
  const span = lon1 - lon0;
  return new THREE.SphereGeometry(r, Math.max(6, Math.round(span * 14)), Math.max(4, Math.round((th1 - th0) * 14)), Math.PI / 2 + lon0, span, th0, th1 - th0);
}

export function buildCore(assets: { glow: THREE.Texture; logo: THREE.Texture | null }): AvatarRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Por dentro: una esfera oscura que brilla apenas por las juntas.
  const innerMat = new THREE.MeshStandardMaterial({ color: 0x04070a, roughness: 0.6, metalness: 0.2, emissive: 0xffffff, emissiveIntensity: 0.05 });
  body.add(new THREE.Mesh(new THREE.SphereGeometry(0.972, 48, 32), innerMat));

  const plate = (shade: number) => new THREE.MeshPhysicalMaterial({ color: shade, metalness: 0.35, roughness: 0.46, clearcoat: 0.35, clearcoatRoughness: 0.4 });
  const dark = plate(0x262e38), mid = plate(0x343e4a), light = plate(0x424e5c);
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material) => { const m = new THREE.Mesh(geo, mat); body.add(m); return m; };
  const TAU = Math.PI * 2;
  const VISOR = 1.22; // media abertura del visor, en radianes de longitud
  const T = [0.5, 1.0, 1.8, 2.46]; // colatitudes donde cambian las hileras de placas

  add(patch(1, -Math.PI, Math.PI, 0, T[0]! - GAP), mid); // casquete de arriba
  // Las placas alternan dos alturas: se ven como una armadura por capas, no como una bola lisa.
  for (let i = 0; i < 5; i++) add(patch(i % 2 ? 0.984 : 1, -Math.PI + (i * TAU) / 5 + GAP, -Math.PI + ((i + 1) * TAU) / 5 - GAP, T[0]!, T[1]! - GAP), i % 2 ? dark : light);
  // Franja del visor: atrás y a los lados van tres placas.
  const back = TAU - 2 * VISOR;
  for (let i = 0; i < 3; i++) add(patch(i === 1 ? 0.984 : 1.006, VISOR + (i * back) / 3 + GAP, VISOR + ((i + 1) * back) / 3 - GAP, T[1]!, T[2]! - GAP), i === 1 ? dark : mid);
  // Abajo van cuatro placas corridas media vuelta: así ninguna junta pasa por el frente, donde va el símbolo.
  for (let i = 0; i < 4; i++) add(patch(i % 2 ? 1 : 0.984, -Math.PI + ((i + 0.5) * TAU) / 4 + GAP, -Math.PI + ((i + 1.5) * TAU) / 4 - GAP, T[2]!, T[3]! - GAP), i % 2 ? light : dark);
  add(patch(1, -Math.PI, Math.PI, T[3]!, Math.PI), mid); // casquete de abajo

  // Visor: vidrio negro, apenas hundido respecto de las placas, con un marco fino.
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x010203, metalness: 0.2, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.8 });
  add(patch(0.992, -VISOR + GAP, VISOR - GAP, T[1]! + 0.01, T[2]! - GAP - 0.01), glass);

  // Líneas de luz en dos juntas, como en la referencia.
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const arc = (th: number, lon0: number, lon1: number) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(Math.sin(th) * 1.003, 0.011, 8, 48, lon1 - lon0), lineMat);
    // El arco nace en el plano XY: se gira dentro del plano hasta su longitud y después se acuesta.
    m.rotation.x = Math.PI / 2;
    m.rotation.z = Math.PI / 2 - lon1;
    m.position.y = Math.cos(th) * 1.003;
    body.add(m);
  };
  arc(T[1]! - GAP / 2, -2.5, -0.9);
  arc(T[2]! - GAP / 2, 0.7, 2.3);

  const eyes = makeEyes({ width: 0.3, height: 0.17, radius: 0.065, glow: 0.62 }, assets.glow);
  body.add(eyes.left, eyes.right);
  const bars = makeVoiceBars(7, 0.03, 0.022, 0.03);
  body.add(bars.group);
  onSphere(bars.group, 1.004, 0, -0.12);

  if (assets.logo) {
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshBasicMaterial({ map: assets.logo, transparent: true, toneMapped: false }));
    onSphere(logo, 1.006, 0, -0.56);
    body.add(logo);
  }

  // Indicador de actividad: un arco que gira alrededor cuando está trabajando.
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, opacity: 0 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.27, 0.012, 8, 72, Math.PI * 0.7), ringMat);
  ring.rotation.x = Math.PI / 2 - 0.32;
  const spin = new THREE.Group();
  spin.add(ring);
  root.add(spin);

  // Resplandor tenue debajo: flota.
  const haloMat = new THREE.MeshBasicMaterial({ map: assets.glow, color: 0xffffff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5), haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = -1.3;
  root.add(halo);

  return {
    root,
    framing: { y: -0.06, distance: 6.0 },
    update(f: RigFrame) {
      body.rotation.set(f.pitch, f.yaw, f.roll);
      body.position.y = f.bob * 0.035;
      // Los ojos se corren un poco para mirar.
      onSphere(eyes.left, 1.012, -0.36 + f.lookX * 0.1, 0.2 + f.lookY * 0.07);
      onSphere(eyes.right, 1.012, 0.36 + f.lookX * 0.1, 0.2 + f.lookY * 0.07);
      eyes.update(f);
      bars.update(f);
      innerMat.emissive.copy(f.color);
      innerMat.emissiveIntensity = 0.03 + 0.04 * f.glow;
      lineMat.color.copy(f.color).multiplyScalar(0.7 + 0.3 * f.glow);
      ringMat.color.copy(f.color);
      ringMat.opacity = f.working * 0.9;
      ring.visible = f.working > 0.02;
      spin.rotation.y = f.t * 2.2;
      haloMat.color.copy(f.color);
      haloMat.opacity = 0.1 + 0.1 * f.glow - f.bob * 0.02;
    },
    dispose() { eyes.dispose(); bars.dispose(); disposeTree(root); },
  };
}
