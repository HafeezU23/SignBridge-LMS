/**
 * Makes the signer's hands easy to read: every finger, hand and arm is its own region, with a slightly
 * different tone and a dark line wherever one region passes in front of another (or two fingers touch).
 * Lines come from a region + depth picture of the avatar, so they also show when the skin colour is the same.
 */
import * as THREE from "three";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/** Region numbers. The left side is 1-7, the right side 11-17: thumb..little, hand, forearm + upper arm. */
const HAND_REGION = 6;
const ARM_REGION = 7;
const RIGHT = 10;
const BODY_REGION = 21;
const HEAD_REGION = 22;
/** Skin of the face and neck. */
const FACE_REGION = 23;

/** Neighbouring fingers get different tones; the two hands differ as well, so crossed hands stay apart. */
const FINGER_TONE = [0.96, 1, 0.91, 1, 0.91, 0.95, 0.95];
const LEFT_SKIN = [0.98, 0.9, 0.82] as const;
const RIGHT_SKIN = [0.88, 0.74, 0.64] as const;
const FACE_SKIN = [0.97, 0.87, 0.78] as const;
/** Plain dark clothes, as sign language interpreters wear, so the hands stand out. */
const TOP_COLOR = new THREE.Color("#34507c");
const TOP_SHADE = new THREE.Color("#263d63");

const FINGER_NAMES = ["Thumb", "Index", "Middle", "Ring", "Little"];

function regionOfBone(name: string): number {
  const side = name.startsWith("left") ? 0 : name.startsWith("right") ? RIGHT : -1;
  if (side >= 0) {
    const finger = FINGER_NAMES.findIndex((f) => name.includes(f));
    if (finger >= 0) return side + finger + 1;
    if (name.endsWith("Hand")) return side + HAND_REGION;
    if (name.endsWith("Arm")) return side + ARM_REGION;
  }
  return name === "head" || name === "jaw" || name.endsWith("Eye") ? HEAD_REGION : BODY_REGION;
}

/** Front surface of the body (chest, clothes, hair, face) as a grid of z values, to keep hands outside it. */
export class BodyFront {
  private static readonly CELL = 0.02;
  private readonly cells = new Map<number, number>();

  private key(ix: number, iy: number): number {
    return (iy + 500) * 1000 + ix + 500;
  }

  add(p: THREE.Vector3): void {
    const ix = Math.round(p.x / BodyFront.CELL);
    const iy = Math.round(p.y / BodyFront.CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const k = this.key(ix + dx, iy + dy);
        this.cells.set(k, Math.max(this.cells.get(k) ?? -Infinity, p.z));
      }
    }
  }

  /** Body surface z at a point (blended between cells so hands do not jump), or null beside the body. */
  at(x: number, y: number): number | null {
    const gx = x / BodyFront.CELL;
    const gy = y / BodyFront.CELL;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    let sum = 0;
    let weight = 0;
    for (const [dx, wx] of [[0, 1 - (gx - ix)], [1, gx - ix]] as const) {
      for (const [dy, wy] of [[0, 1 - (gy - iy)], [1, gy - iy]] as const) {
        const z = this.cells.get(this.key(ix + dx, iy + dy));
        if (z === undefined) continue;
        sum += z * wx * wy;
        weight += wx * wy;
      }
    }
    return weight > 0.01 ? sum / weight : null;
  }
}

/** Display tone by region number (white = unchanged). */
const TONES = Array.from({ length: FACE_REGION + 1 }, (_, region) => {
  if (region === FACE_REGION) return new THREE.Vector3(...FACE_SKIN);
  const tone = FINGER_TONE[(region % RIGHT) - 1];
  if (tone === undefined || region >= BODY_REGION) return new THREE.Vector3(1, 1, 1);
  const [r, g, b] = region > RIGHT ? RIGHT_SKIN : LEFT_SKIN;
  return new THREE.Vector3(r * tone, g * tone, b * tone);
});

/** Gives every vertex its region, recolours the top, and measures the body surface. */
export function prepareAvatar(vrm: VRM): BodyFront {
  const front = new BodyFront();
  const regions = new Map<THREE.Object3D, number>();
  for (const name of Object.keys(vrm.humanoid.humanBones) as VRMHumanBoneName[]) {
    const node = vrm.humanoid.getRawBoneNode(name);
    if (node) regions.set(node, regionOfBone(name));
  }
  const regionOf = (bone: THREE.Object3D): number => {
    for (let node: THREE.Object3D | null = bone; node; node = node.parent) {
      const region = regions.get(node);
      if (region !== undefined) return region;
    }
    return BODY_REGION;
  };

  const painted = new Set<THREE.Material>();
  const p = new THREE.Vector3();
  vrm.scene.updateMatrixWorld(true);
  vrm.scene.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const geometry = mesh.geometry;
    const count = geometry.attributes.position!.count;
    const skinIndex = geometry.attributes.skinIndex!;
    const skinWeight = geometry.attributes.skinWeight!;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const isClothes = materials.some((m) => /cloth/i.test(m.name));
    const isSkin = materials.some((m) => /skin/i.test(m.name));
    const boneRegions = mesh.skeleton.bones.map(regionOf);
    const region = new Float32Array(count);
    for (let v = 0; v < count; v++) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(v, k) > skinWeight.getComponent(v, best)) best = k;
      const r = boneRegions[skinIndex.getComponent(v, best)] ?? BODY_REGION;
      // A sleeve moves with the arm but is not skin.
      region[v] = isClothes ? BODY_REGION : isSkin && r >= BODY_REGION ? FACE_REGION : r;
      if (r >= BODY_REGION) {
        mesh.getVertexPosition(v, p).applyMatrix4(mesh.matrixWorld);
        front.add(p);
      }
    }
    geometry.setAttribute("region", new THREE.BufferAttribute(region, 1));
    for (const material of materials) {
      if (painted.has(material)) continue;
      painted.add(material);
      if (/tops/i.test(material.name)) {
        const top = material as THREE.Material & { color?: THREE.Color; shadeColorFactor?: THREE.Color };
        top.color?.copy(TOP_COLOR);
        top.shadeColorFactor?.copy(TOP_SHADE);
      }
    }
  });
  return front;
}

const LINE_PX = 0.9;

/** Tones the hands and draws the region lines over the finished picture. */
export class RegionLines {
  private readonly target: THREE.WebGLRenderTarget;
  private readonly regionMaterial: THREE.ShaderMaterial;
  private readonly lineMaterial: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
    this.regionMaterial = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        #include <common>
        #include <skinning_pars_vertex>
        attribute float region;
        flat varying float vRegion;
        varying float vDepth;
        void main() {
          #include <skinbase_vertex>
          #include <begin_vertex>
          #include <skinning_vertex>
          #include <project_vertex>
          vRegion = region;
          vDepth = -mvPosition.z;
        }`,
      fragmentShader: /* glsl */ `
        flat varying float vRegion;
        varying float vDepth;
        void main() { gl_FragColor = vec4(vRegion, vDepth, 0.0, 1.0); }`,
    });
    this.lineMaterial = new THREE.ShaderMaterial({
      transparent: true,
      // Multiplies the finished picture, so the avatar's own shading stays visible.
      blending: THREE.CustomBlending,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
      uniforms: { map: { value: this.target.texture }, texel: { value: new THREE.Vector2() }, tones: { value: TONES } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        uniform vec2 texel;
        uniform vec3 tones[${TONES.length}];
        varying vec2 vUv;

        bool isArm(float r) { return r > 0.5 && r < 20.0; }
        bool isHand(float r) { return isArm(r) && mod(r, 10.0) < 6.5; }
        // Parts of one limb that grow out of each other: no line unless one passes in front of the other.
        bool joined(float a, float b) {
          if (isArm(a) != isArm(b)) return !isHand(a) && !isHand(b);
          if (!isArm(a)) return true;
          return floor(a / 10.0) == floor(b / 10.0) && max(mod(a, 10.0), mod(b, 10.0)) > 5.5;
        }

        void main() {
          vec2 here = texture2D(map, vUv).xy;
          float line = 0.0;
          for (int i = 0; i < 8; i++) {
            float angle = float(i) * 0.7853982;
            vec2 step = vec2(cos(angle), sin(angle)) * texel;
            vec2 a = texture2D(map, vUv + step).xy;
            vec2 b = texture2D(map, vUv - step).xy;
            if (!isArm(here.x) && !isArm(a.x)) continue;
            bool hand = isHand(here.x) || isHand(a.x);
            bool edge = false;
            if (here.x < 0.5 || a.x < 0.5) edge = here.x != a.x;
            else if (here.x != a.x && !joined(here.x, a.x)) edge = true;
            // A fold or overlap: depth leaves the slope of the surface (flat and tilted skin both give ~0).
            else if (b.x > 0.5) edge = abs(a.y + b.y - 2.0 * here.y) > (hand ? 0.008 : 0.03);
            if (edge) line += hand ? 1.0 : 0.6;
          }
          vec3 tone = tones[int(here.x + 0.5)];
          gl_FragColor = vec4(mix(tone, vec3(0.16, 0.08, 0.07), smoothstep(0.0, 3.0, line)), 1.0);
        }`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.lineMaterial);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  resize(renderer: THREE.WebGLRenderer): void {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target.setSize(Math.max(1, size.x), Math.max(1, size.y));
    const width = LINE_PX * renderer.getPixelRatio();
    (this.lineMaterial.uniforms.texel!.value as THREE.Vector2).set(width / Math.max(1, size.x), width / Math.max(1, size.y));
  }

  /** Call right after the normal render of `scene`. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const background = scene.background;
    scene.background = null;
    scene.overrideMaterial = this.regionMaterial;
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    scene.overrideMaterial = null;
    scene.background = background;

    renderer.autoClear = false;
    renderer.render(this.quadScene, this.quadCamera);
    renderer.autoClear = true;
  }

  dispose(): void {
    this.target.dispose();
    this.regionMaterial.dispose();
    this.lineMaterial.dispose();
    this.quad.geometry.dispose();
  }
}
