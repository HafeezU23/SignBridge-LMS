/**
 * 3D VRM anime avatar driven by EduPercept's 147-float landmark frames (`holistic-147-v1`),
 * ported from GestureTrainer/electron/renderer/js/avatar.js with continuous quaternion smoothing.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRM, VRMLoaderPlugin, VRMUtils, type VRMHumanBoneName } from "@pixiv/three-vrm";

const POSE_START = 126;
const SHOULDER = { left: 1, right: 2 } as const;
const ELBOW = { left: 3, right: 4 } as const;
const WRIST = { left: 5, right: 6 } as const;
const HAND_START = { left: 0, right: 63 } as const;

type Side = "left" | "right";
type FingerBone = "Metacarpal" | "Proximal" | "Intermediate" | "Distal";

const FINGERS: Record<string, { bones: readonly FingerBone[]; points: readonly [number, number, number, number] }> = {
  Thumb: { bones: ["Metacarpal", "Proximal", "Distal"], points: [1, 2, 3, 4] },
  Index: { bones: ["Proximal", "Intermediate", "Distal"], points: [5, 6, 7, 8] },
  Middle: { bones: ["Proximal", "Intermediate", "Distal"], points: [9, 10, 11, 12] },
  Ring: { bones: ["Proximal", "Intermediate", "Distal"], points: [13, 14, 15, 16] },
  Little: { bones: ["Proximal", "Intermediate", "Distal"], points: [17, 18, 19, 20] },
};

const POSE_DEPTH = 0.6;
const HOLD_FRAMES = 4;
const RELAX_FRAMES = 6;
const RELAXED_CURL: Record<FingerBone, number> = { Proximal: 0.35, Intermediate: 0.45, Distal: 0.3, Metacarpal: 0.1 };
const ARM_DOWN = 1.25;

const SIDES: readonly Side[] = ["left", "right"];
const handBones = (side: Side): VRMHumanBoneName[] => [
  `${side}Hand` as VRMHumanBoneName,
  ...Object.entries(FINGERS).flatMap(([finger, f]) => f.bones.map((b) => `${side}${finger}${b}` as VRMHumanBoneName)),
];
const DRIVEN: VRMHumanBoneName[] = SIDES.flatMap((side) => [
  `${side}UpperArm` as VRMHumanBoneName,
  `${side}LowerArm` as VRMHumanBoneName,
  ...handBones(side),
]);

export type SolvedPose = Record<string, THREE.Quaternion>;

export interface SolveState {
  left?: number;
  right?: number;
  last?: SolvedPose;
}

function basis(main: THREE.Vector3, second: THREE.Vector3): THREE.Quaternion {
  const f = main.clone().normalize();
  const s = second.clone().sub(f.clone().multiplyScalar(second.dot(f))).normalize();
  const n = new THREE.Vector3().crossVectors(f, s);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, s, n));
}

export class SignAvatar {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  private readonly clock: THREE.Clock;
  private vrm: VRM | null = null;
  private restDir: Record<string, THREE.Vector3> = {};
  private restBasis: Record<string, THREE.Quaternion> = {};
  restQuats: SolvedPose = {};
  private currentQuats: SolvedPose = {};
  private awakeFrames = 0;
  private disposed = false;
  onTick: ((delta: number) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, bgColor = "#0f1b33") {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(bgColor);
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(0.5, 1.5, 2);
    this.scene.add(key, new THREE.AmbientLight(0xffffff, 0.95));
    this.clock = new THREE.Clock();
  }

  async load(url = "/avatar/avatar.vrm"): Promise<void> {
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.loadAsync(url);
    if (this.disposed) return;

    const vrm = gltf.userData.vrm as VRM | undefined;
    if (!vrm) throw new Error("Avatar file did not contain a VRM model.");
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.traverse((object) => {
      object.frustumCulled = false;
    });
    this.scene.add(vrm.scene);
    this.vrm = vrm;

    for (const name of DRIVEN) {
      if (!this.bone(name)) throw new Error(`This avatar has no "${name}" bone.`);
    }
    this.measureRestPose();
    this.applyPoseImmediate(this.restQuats);
    this.frameCamera();
    this.resize();
    this.wake(90);
    this.renderer.setAnimationLoop(() => this.render());
  }

  get ready(): boolean {
    return Boolean(this.vrm && !this.disposed);
  }

  private bone(name: VRMHumanBoneName): THREE.Object3D {
    return this.vrm!.humanoid.getNormalizedBoneNode(name)!;
  }

  private measureRestPose(): void {
    const vrm = this.vrm!;
    vrm.humanoid.resetNormalizedPose();
    vrm.scene.updateMatrixWorld(true);
    this.restDir = {};
    this.restBasis = {};
    const child = (name: VRMHumanBoneName) => this.bone(name).children.find((node) => node.position.lengthSq() > 1e-10);
    for (const side of SIDES) {
      this.restDir[`${side}UpperArm`] = this.bone(`${side}LowerArm` as VRMHumanBoneName).position.clone().normalize();
      this.restDir[`${side}LowerArm`] = this.bone(`${side}Hand` as VRMHumanBoneName).position.clone().normalize();
      for (const [finger, f] of Object.entries(FINGERS)) {
        let previous: THREE.Vector3 | null = null;
        f.bones.forEach((b, i) => {
          const name = `${side}${finger}${b}` as VRMHumanBoneName;
          const next = f.bones[i + 1] ? this.bone(`${side}${finger}${f.bones[i + 1]}` as VRMHumanBoneName) : child(name);
          previous = next ? next.position.clone().normalize() : previous;
          if (previous) this.restDir[name] = previous;
        });
      }
      const at = (name: VRMHumanBoneName) => this.bone(name).getWorldPosition(new THREE.Vector3());
      const wrist = at(`${side}Hand` as VRMHumanBoneName);
      this.restBasis[`${side}HandBasis`] = basis(
        at(`${side}MiddleProximal` as VRMHumanBoneName).sub(wrist),
        at(`${side}IndexProximal` as VRMHumanBoneName).sub(at(`${side}LittleProximal` as VRMHumanBoneName))
      ).invert();
      const upper = this.restDir[`${side}UpperArm`]!;
      this.restBasis[`${side}ArmBasis`] = basis(upper, new THREE.Vector3(0, 0, 1)).invert();
    }
    this.restQuats = this.makeRestQuats();
    this.currentQuats = {};
    for (const name of DRIVEN) {
      this.currentQuats[name] = this.restQuats[name]!.clone();
    }
  }

  private makeRestQuats(): SolvedPose {
    const quats: SolvedPose = {};
    DRIVEN.forEach((name) => {
      quats[name] = new THREE.Quaternion();
    });
    for (const side of SIDES) {
      const sign = side === "left" ? -1 : 1;
      quats[`${side}UpperArm`]!.setFromAxisAngle(new THREE.Vector3(0, 0, 1), sign * ARM_DOWN);
      quats[`${side}LowerArm`]!.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -sign * 0.25);
      for (const [finger, f] of Object.entries(FINGERS)) {
        f.bones.forEach((b) => {
          const curl = finger === "Thumb" ? RELAXED_CURL[b] * 0.5 : RELAXED_CURL[b];
          quats[`${side}${finger}${b}`]!.setFromAxisAngle(new THREE.Vector3(0, 0, 1), sign * curl);
        });
      }
    }
    return quats;
  }

  private frameCamera(): void {
    const chest =
      this.vrm!.humanoid.getNormalizedBoneNode("upperChest") ||
      this.vrm!.humanoid.getNormalizedBoneNode("chest") ||
      this.vrm!.humanoid.getNormalizedBoneNode("spine")!;
    const head = this.bone("head").getWorldPosition(new THREE.Vector3());
    const middle = chest.getWorldPosition(new THREE.Vector3()).lerp(head, 0.35);
    this.camera.position.set(0, middle.y, middle.y * 1.48);
    this.camera.lookAt(0, middle.y - 0.04, 0);
  }

  resize(): void {
    if (this.disposed) return;
    const width = this.canvas.clientWidth || 320;
    const height = this.canvas.clientHeight || 320;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.wake(10);
  }

  wake(frames = 60): void {
    this.awakeFrames = Math.max(this.awakeFrames, frames);
  }

  private render(): void {
    if (this.disposed || !this.vrm) return;
    const delta = Math.min(this.clock.getDelta(), 0.1);
    if (this.onTick) this.onTick(delta);
    if (!(this.awakeFrames > 0)) return;
    this.awakeFrames -= 1;
    this.vrm.update(delta);
    this.renderer.render(this.scene, this.camera);
  }

  private point(frame: Float32Array, index: number, aspect: number, depth = 1): THREE.Vector3 {
    return new THREE.Vector3((frame[index] ?? 0) * aspect, -(frame[index + 1] ?? 0), -(frame[index + 2] ?? 0) * aspect * depth);
  }

  private aim(name: VRMHumanBoneName, direction: THREE.Vector3): void {
    if (direction.lengthSq() < 1e-10) return;
    const node = this.bone(name);
    const parent = node.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
    node.quaternion.setFromUnitVectors(this.restDir[name]!, direction.clone().normalize().applyQuaternion(parent));
  }

  private setWorld(name: VRMHumanBoneName, world: THREE.Quaternion): void {
    const node = this.bone(name);
    node.quaternion.copy(node.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
  }

  private solveArm(side: Side, frame: Float32Array, aspect: number): boolean {
    const p = (j: number) => this.point(frame, POSE_START + j * 3, aspect, POSE_DEPTH);
    const shoulder = p(SHOULDER[side]);
    const elbow = p(ELBOW[side]);
    const wrist = p(WRIST[side]);
    const upper = elbow.clone().sub(shoulder);
    const fore = wrist.clone().sub(elbow);
    if (upper.lengthSq() < 1e-8) return false;
    const upperNorm = upper.clone().normalize();
    const bend = fore.clone().sub(upperNorm.multiplyScalar(fore.dot(upperNorm)));
    if (bend.length() > 0.15 * fore.length()) {
      this.setWorld(`${side}UpperArm` as VRMHumanBoneName, basis(upper, bend).multiply(this.restBasis[`${side}ArmBasis`]!));
    } else {
      this.aim(`${side}UpperArm` as VRMHumanBoneName, upper);
    }
    this.aim(`${side}LowerArm` as VRMHumanBoneName, fore);
    return true;
  }

  private solveHand(side: Side, frame: Float32Array, aspect: number): boolean {
    const start = HAND_START[side];
    let present = false;
    for (let i = start; i < start + 63; i += 1) {
      if (frame[i] !== 0) {
        present = true;
        break;
      }
    }
    if (!present) return false;
    const h = (k: number) => this.point(frame, start + k * 3, aspect);
    this.setWorld(`${side}Hand` as VRMHumanBoneName, basis(h(9).sub(h(0)), h(5).sub(h(17))).multiply(this.restBasis[`${side}HandBasis`]!));
    for (const [finger, f] of Object.entries(FINGERS)) {
      f.bones.forEach((b, i) => this.aim(`${side}${finger}${b}` as VRMHumanBoneName, h(f.points[i + 1]!).sub(h(f.points[i]!))));
    }
    return true;
  }

  /** Converts one 147-float frame into bone quaternions, then restores the live displayed pose. */
  solveFrame(frame: Float32Array, aspect: number, state: SolveState = {}): SolvedPose {
    const vrm = this.vrm!;
    vrm.humanoid.resetNormalizedPose();
    const hasPose = frame[POSE_START + 3] !== 0 || frame[POSE_START + 4] !== 0;
    for (const side of SIDES) {
      const armOk = hasPose && this.solveArm(side, frame, aspect);
      if (!armOk) {
        for (const name of [`${side}UpperArm`, `${side}LowerArm`] as VRMHumanBoneName[]) {
          this.bone(name).quaternion.copy(state.last?.[name] || this.restQuats[name]!);
        }
      }
      const handOk = this.solveHand(side, frame, aspect);
      const names = handBones(side);
      if (handOk) {
        state[side] = 0;
      } else {
        state[side] = (state[side] || 0) + 1;
        const amount = Math.min(1, Math.max(0, (state[side]! - HOLD_FRAMES) / RELAX_FRAMES));
        for (const name of names) {
          const held = state.last?.[name] || this.restQuats[name]!;
          this.bone(name).quaternion.copy(held).slerp(this.restQuats[name]!, amount);
        }
      }
    }
    const quats: SolvedPose = {};
    DRIVEN.forEach((name) => {
      quats[name] = this.bone(name).quaternion.clone();
    });
    state.last = quats;

    // Restore currently displayed pose so offline solving doesn't flicker the rendered frame.
    for (const name of DRIVEN) {
      if (this.currentQuats[name]) this.bone(name).quaternion.copy(this.currentQuats[name]!);
    }
    return quats;
  }

  solveSequence(frames: Float32Array[], aspect: number): SolvedPose[] {
    const state: SolveState = {};
    return frames.map((frame) => this.solveFrame(frame, aspect || 1, state));
  }

  private applyPoseImmediate(pose: SolvedPose): void {
    for (const name of DRIVEN) {
      const q = pose[name] ?? this.restQuats[name]!;
      this.currentQuats[name] = q.clone();
      this.bone(name).quaternion.copy(q);
    }
  }

  /**
   * Smoothly blends the avatar toward the interpolated pose between `a` and `b` (`frac` in 0..1).
   * `smoothFactor` in (0..1] controls damping: 1 = immediate, smaller = smoother transitions.
   */
  showBlendedPose(a: SolvedPose, b: SolvedPose | null, frac: number, smoothFactor = 1): void {
    if (!this.vrm || this.disposed) return;
    const tmp = new THREE.Quaternion();
    let moved = false;
    for (const name of DRIVEN) {
      tmp.copy(a[name] ?? this.restQuats[name]!);
      if (b && frac > 0) tmp.slerp(b[name] ?? this.restQuats[name]!, frac);

      const cur = this.currentQuats[name] ?? (this.currentQuats[name] = tmp.clone());
      const dot = Math.abs(cur.dot(tmp));
      if (dot < 0.99999) {
        if (smoothFactor >= 0.999) cur.copy(tmp);
        else cur.slerp(tmp, smoothFactor);
        this.bone(name).quaternion.copy(cur);
        moved = true;
      }
    }
    if (moved) this.wake(30);
  }

  dispose(): void {
    this.disposed = true;
    this.onTick = null;
    this.renderer.setAnimationLoop(null);
    if (this.vrm) {
      VRMUtils.deepDispose(this.vrm.scene);
      this.scene.remove(this.vrm.scene);
      this.vrm = null;
    }
    this.renderer.dispose();
  }
}
