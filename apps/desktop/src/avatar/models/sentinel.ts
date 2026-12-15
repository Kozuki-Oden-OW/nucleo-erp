// NÚCLEO Sentinel: busto de un robot de placas blancas con visor negro y dos barras de luz por ojos.
// Geometría original hecha por código (ruta A de la auditoría): no usa modelos de terceros.
import * as THREE from "three";
import { disposeTree, makeEyes, makeVoiceBars, type AvatarRig, type RigFrame } from "./parts";

export function buildSentinel(assets: { glow: THREE.Texture; logo: THREE.Texture | null }): AvatarRig {
  const root = new THREE.Group();
  const white = new THREE.MeshPhysicalMaterial({ color: 0xe8ecf1, metalness: 0.08, roughness: 0.3, clearcoat: 0.85, clearcoatRoughness: 0.18 });
  const graphite = new THREE.MeshPhysicalMaterial({ color: 0x161b22, metalness: 0.55, roughness: 0.42, clearcoat: 0.4 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x010203, metalness: 0.3, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.04 });
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D) => { const m = new THREE.Mesh(geo, mat); parent.add(m); return m; };

  /* ── Cabeza: gira sobre el cuello ── */
  const head = new THREE.Group();
  head.position.y = -0.95; // el pivote está en la base del cráneo
  root.add(head);
  const skull = new THREE.Group();
  skull.position.y = 0.95;
  head.add(skull);

  mesh(new THREE.SphereGeometry(1, 72, 52), white, skull).scale.set(0.94, 1.05, 1);
  // Cara: un óvalo de vidrio negro, plano, hundido en el frente del casco y con un marco grafito.
  const FACE = { c: new THREE.Vector3(0, -0.06, 0.64), r: new THREE.Vector3(0.7, 0.8, 0.44) };
  const face = mesh(new THREE.SphereGeometry(1, 64, 48), glass, skull);
  face.position.copy(FACE.c); face.scale.copy(FACE.r);
  const rim = mesh(new THREE.TorusGeometry(1, 0.06, 16, 96), graphite, skull);
  rim.scale.set(0.63, 0.73, 0.7); rim.position.set(0, -0.06, 0.775);
  /** Pone un objeto sobre la cara, mirando hacia afuera. */
  const onFace = (obj: THREE.Object3D, x: number, y: number, lift = 0.012) => {
    const z = FACE.r.z * Math.sqrt(Math.max(0, 1 - (x / FACE.r.x) ** 2 - (y / FACE.r.y) ** 2));
    const n = new THREE.Vector3(x / FACE.r.x ** 2, y / FACE.r.y ** 2, z / FACE.r.z ** 2).normalize();
    obj.position.set(FACE.c.x + x, FACE.c.y + y, FACE.c.z + z).addScaledVector(n, lift);
    obj.lookAt(obj.position.clone().add(n));
  };

  const eyes = makeEyes({ width: 0.27, height: 0.06, radius: 0.03, glow: 0.5 }, assets.glow);
  skull.add(eyes.left, eyes.right);
  const bars = makeVoiceBars(7, 0.026, 0.02, 0.026);
  skull.add(bars.group);
  onFace(bars.group, 0, -0.3);

  // Discos laterales con su aro de luz.
  for (const side of [-1, 1]) {
    const ear = new THREE.Group();
    ear.position.set(side * 0.93, -0.04, 0.02);
    ear.rotation.z = Math.PI / 2;
    skull.add(ear);
    mesh(new THREE.CylinderGeometry(0.3, 0.33, 0.12, 40), white, ear);
    const cap = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.04, 32), graphite, ear);
    cap.position.y = -side * 0.07;
    const ringGlow = mesh(new THREE.TorusGeometry(0.235, 0.02, 10, 40), lineMat, ear);
    ringGlow.rotation.x = Math.PI / 2;
    ringGlow.position.y = -side * 0.065;
  }
  /* ── Cuello y hombros ── */
  mesh(new THREE.CylinderGeometry(0.34, 0.44, 0.62, 36), graphite, root).position.y = -1.2;
  for (const y of [-1.06, -1.2, -1.34]) {
    const r = mesh(new THREE.TorusGeometry(0.4 + (y + 1.06) * -0.16, 0.022, 8, 40), graphite, root);
    r.rotation.x = Math.PI / 2; r.position.y = y;
  }
  // Torso: un perfil de armadura (cuello, hombros anchos, pecho) girado y aplanado de adelante a atrás.
  const torso = new THREE.Group();
  torso.position.y = -2.38;
  root.add(torso);
  const profile = [[0.5, 0.86], [0.66, 0.84], [1.3, 0.62], [1.72, 0.3], [1.8, 0.02], [1.7, -0.3], [1.5, -0.75], [1.36, -1.5]].map(([r, y]) => new THREE.Vector2(r!, y!));
  const shell = mesh(new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(40), 72), white, torso);
  shell.scale.z = 0.56;
  const collar = mesh(new THREE.TorusGeometry(0.56, 0.085, 14, 48), graphite, root);
  collar.rotation.x = Math.PI / 2; collar.position.y = -1.54;
  // Una junta de luz a cada lado del pecho.
  for (const side of [-1, 1]) {
    const seam = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.62, 8), lineMat, torso);
    seam.position.set(side * 0.86, -0.18, 0.92); seam.rotation.set(-0.2, 0, side * 0.5);
  }
  // Placa oscura del pecho, con el símbolo.
  const chest = mesh(new THREE.SphereGeometry(1, 48, 32), graphite, torso);
  chest.scale.set(0.5, 0.36, 0.2); chest.position.set(0, -0.12, 0.9);
  if (assets.logo) {
    const logo = mesh(new THREE.PlaneGeometry(0.4, 0.4), new THREE.MeshBasicMaterial({ map: assets.logo, transparent: true, toneMapped: false }), torso);
    logo.position.set(0, -0.12, 1.105);
  }

  return {
    root,
    framing: { y: -0.78, distance: 8.6 },
    update(f: RigFrame) {
      head.rotation.set(f.pitch, f.yaw, f.roll);
      torso.scale.setScalar(1 + f.bob * 0.006);
      onFace(eyes.left, -0.25 + f.lookX * 0.06, 0.1 + f.lookY * 0.05);
      onFace(eyes.right, 0.25 + f.lookX * 0.06, 0.1 + f.lookY * 0.05);
      eyes.update(f);
      bars.update(f);
      lineMat.color.copy(f.color).multiplyScalar(0.6 + 0.4 * f.glow + 0.5 * f.working * (0.5 + 0.5 * Math.sin(f.t * 6)));
    },
    dispose() { eyes.dispose(); bars.dispose(); disposeTree(root); },
  };
}
