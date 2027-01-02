/**
 * 3D VRM anime avatar driven by EduPercept's 147-float landmark frames (`holistic-147-v1`),
 * ported from GestureTrainer/electron/renderer/js/avatar.js with continuous quaternion smoothing.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRM, VRMLoaderPlugin, VRMUtils, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { BodyFront, prepareAvatar, RegionLines } from "./signClarity";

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

/** Gap kept between the hand's joints and the body surface, in metres. */
const BODY_GAP = 0.022;
/** Joints of the two hands closer than this would pass through each other. */
const FINGER_GAP = 0.02;
const MAX_HAND_SPLIT = 0.05;
/** Hands nearer than this (in shoulder widths) are placed relative to each other as in the recording. */
const NEAR_HANDS = 0.9;
/** Largest change of that correction per frame, so losing sight of a hand does not make it jump. */
const MAX_SHIFT_STEP = 0.015;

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
  /** Current correction of the distance between the two hands. */
  shift?: THREE.Vector3;
}

/** How far each hand is moved towards the viewer, in metres. */
type Push = Record<Side, number>;

/** Spreads the forward moves over the neighbouring frames, so a hand comes forward early and smoothly. */
function smoothPushes(pushes: Push[]): Push[] {
  const ease = (values: number[]) => {
    const near = (i: number) => values[Math.min(values.length - 1, Math.max(0, i))]!;
    const widened = values.map((_, i) => Math.max(...[-3, -2, -1, 0, 1, 2, 3].map((d) => near(i + d))));
    const at = (i: number) => widened[Math.min(widened.length - 1, Math.max(0, i))]!;
    return widened.map((_, i) => [-3, -2, -1, 0, 1, 2, 3].reduce((sum, d) => sum + at(i + d) * (4 - Math.abs(d)), 0) / 16);
  };
  const left = ease(pushes.map((p) => p.left));
  const right = ease(pushes.map((p) => p.right));
  return pushes.map((_, i) => ({ left: left[i]!, right: right[i]! }));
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
  private bodyFront = new BodyFront();
  private lines: RegionLines | null = null;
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
    vrm.humanoid.update();
    this.bodyFront = prepareAvatar(vrm);
    this.lines = new RegionLines();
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
    this.camera.position.set(0, middle.y, middle.y * 1.28);
    this.camera.lookAt(0, middle.y - 0.05, 0);
  }

  resize(): void {
    if (this.disposed) return;
    const width = this.canvas.clientWidth || 320;
    const height = this.canvas.clientHeight || 320;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.lines?.resize(this.renderer);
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
    this.lines?.render(this.renderer, this.scene, this.camera);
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

  private at(name: string): THREE.Vector3 {
    return this.bone(name as VRMHumanBoneName).getWorldPosition(new THREE.Vector3());
  }

  /** World positions of the hand's joints and fingertips. */
  private handPoints(side: Side): THREE.Vector3[] {
    const points = [this.at(`${side}Hand`)];
    for (const [finger, f] of Object.entries(FINGERS)) {
      for (const b of f.bones) points.push(this.at(`${side}${finger}${b}`));
      const last = this.bone(`${side}${finger}Distal` as VRMHumanBoneName);
      points.push(last.localToWorld(this.restDir[`${side}${finger}Distal`]!.clone().multiplyScalar(0.02)));
    }
    return points;
  }

  /** Moves the wrist by `offset` with the two arm bones; the hand keeps its direction. */
  private moveWrist(side: Side, offset: THREE.Vector3): void {
    if (offset.lengthSq() < 1e-8) return;
    const upperName = `${side}UpperArm` as VRMHumanBoneName;
    const lowerName = `${side}LowerArm` as VRMHumanBoneName;
    const handName = `${side}Hand` as VRMHumanBoneName;
    const shoulder = this.at(upperName);
    const elbow = this.at(lowerName);
    const wrist = this.at(handName);
    const handWorld = this.bone(handName).getWorldQuaternion(new THREE.Quaternion());
    const upper = elbow.distanceTo(shoulder);
    const fore = wrist.distanceTo(elbow);

    const reach = wrist.clone().add(offset).sub(shoulder);
    const distance = Math.min((upper + fore) * 0.999, Math.max(Math.abs(upper - fore) * 1.05, reach.length()));
    const direction = reach.normalize();
    const pole = elbow.clone().sub(shoulder);
    pole.addScaledVector(direction, -pole.dot(direction));
    if (pole.lengthSq() < 1e-8) pole.set(0, -1, 0).addScaledVector(direction, direction.y);
    pole.normalize();
    const along = (upper * upper + distance * distance - fore * fore) / (2 * distance);
    const out = Math.sqrt(Math.max(0, upper * upper - along * along));
    const newElbow = shoulder.clone().addScaledVector(direction, along).addScaledVector(pole, out);
    const newWrist = shoulder.clone().addScaledVector(direction, distance);

    const turn = (name: VRMHumanBoneName, from: THREE.Vector3, to: THREE.Vector3) => {
      const world = this.bone(name).getWorldQuaternion(new THREE.Quaternion());
      this.setWorld(name, new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize()).multiply(world));
    };
    turn(upperName, elbow.clone().sub(shoulder), newElbow.clone().sub(shoulder));
    turn(lowerName, this.at(handName).sub(this.at(lowerName)), newWrist.sub(newElbow));
    this.setWorld(handName, handWorld);
  }

  /** The avatar's arms are not the signer's: how far each wrist must move to put close hands at the recorded distance. */
  private handDistanceError(frame: Float32Array, aspect: number): THREE.Vector3 {
    const recorded = (side: Side, k: number) => this.point(frame, HAND_START[side] + k * 3, aspect);
    const gap = recorded("left", 0).sub(recorded("right", 0)).setZ(0);
    const weight = Math.min(1, Math.max(0, (NEAR_HANDS - gap.length()) / (NEAR_HANDS * 0.4)));
    if (weight <= 0) return new THREE.Vector3();
    const size = (recorded("left", 9).distanceTo(recorded("left", 0)) + recorded("right", 9).distanceTo(recorded("right", 0))) / 2;
    if (size < 1e-3) return new THREE.Vector3();
    const scale = this.at("leftMiddleProximal").distanceTo(this.at("leftHand")) / size;
    const error = gap.multiplyScalar(scale).sub(this.at("leftHand").sub(this.at("rightHand")).setZ(0));
    return error.multiplyScalar(weight / 2).clampLength(0, 0.12);
  }

  /** Brings a hand that sank into the chest, clothes, hair or face back in front of it. */
  private keepOutsideBody(side: Side): number {
    let push = 0;
    const check = (p: THREE.Vector3, share: number) => {
      const surface = this.bodyFront.at(p.x, p.y);
      if (surface !== null) push = Math.max(push, (surface + BODY_GAP - p.z) / share);
    };
    for (const p of this.handPoints(side)) check(p, 1);
    // The forearm turns around the elbow, so a point half way moves half as far as the wrist.
    const elbow = this.at(`${side}LowerArm`);
    const wrist = this.at(`${side}Hand`);
    for (const share of [0.5, 0.75]) check(elbow.clone().lerp(wrist, share), share);
    push = Math.min(0.35, push);
    this.moveWrist(side, new THREE.Vector3(0, 0, push));
    return push;
  }

  /** Two hands that pass through each other: the front one moves forward until no fingers are hidden inside. */
  private separateHands(): { side: Side; push: number } {
    const left = this.handPoints("left");
    const right = this.handPoints("right");
    const depth = (points: THREE.Vector3[]) => points.reduce((sum, p) => sum + p.z, 0) / points.length;
    const [front, back, side] = depth(left) > depth(right) ? [left, right, "left" as const] : [right, left, "right" as const];
    let push = 0;
    for (const a of front) {
      for (const b of back) {
        const flat = Math.hypot(a.x - b.x, a.y - b.y);
        if (flat < FINGER_GAP) push = Math.max(push, Math.sqrt(FINGER_GAP ** 2 - flat ** 2) - (a.z - b.z));
      }
    }
    push = Math.min(MAX_HAND_SPLIT, push);
    this.moveWrist(side, new THREE.Vector3(0, 0, push));
    return { side, push };
  }

  /**
   * Converts one 147-float frame into bone quaternions, then restores the live displayed pose.
   * `planned` uses these forward moves instead of working them out; `found` receives the worked out ones.
   */
  solveFrame(frame: Float32Array, aspect: number, state: SolveState = {}, planned?: Push, found?: Push): SolvedPose {
    const vrm = this.vrm!;
    vrm.humanoid.resetNormalizedPose();
    const hasPose = frame[POSE_START + 3] !== 0 || frame[POSE_START + 4] !== 0;
    const placed: Side[] = [];
    let hands = 0;
    for (const side of SIDES) {
      const armOk = hasPose && this.solveArm(side, frame, aspect);
      if (!armOk) {
        for (const name of [`${side}UpperArm`, `${side}LowerArm`] as VRMHumanBoneName[]) {
          this.bone(name).quaternion.copy(state.last?.[name] || this.restQuats[name]!);
        }
      }
      // Also when tracking lost the hand for a moment: the arm still moves, and must stay outside the body.
      if (armOk) placed.push(side);
      const handOk = this.solveHand(side, frame, aspect);
      const names = handBones(side);
      if (handOk) {
        state[side] = 0;
        if (armOk) hands += 1;
      } else {
        state[side] = (state[side] || 0) + 1;
        const amount = Math.min(1, Math.max(0, (state[side]! - HOLD_FRAMES) / RELAX_FRAMES));
        for (const name of names) {
          const held = state.last?.[name] || this.restQuats[name]!;
          this.bone(name).quaternion.copy(held).slerp(this.restQuats[name]!, amount);
        }
      }
    }
    const wanted = hands === 2 ? this.handDistanceError(frame, aspect) : new THREE.Vector3();
    state.shift = state.shift ? state.shift.clone().add(wanted.sub(state.shift).clampLength(0, MAX_SHIFT_STEP)) : wanted;
    if (placed.length === 2) {
      this.moveWrist("left", state.shift);
      this.moveWrist("right", state.shift.clone().negate());
    }
    if (planned) {
      for (const side of placed) this.moveWrist(side, new THREE.Vector3(0, 0, planned[side]));
    } else {
      const push: Push = found ?? { left: 0, right: 0 };
      for (const side of placed) push[side] = this.keepOutsideBody(side);
      if (placed.length === 2) {
        const split = this.separateHands();
        push[split.side] += split.push;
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
    const first: SolveState = {};
    const pushes = frames.map((frame) => {
      const found: Push = { left: 0, right: 0 };
      this.solveFrame(frame, aspect || 1, first, undefined, found);
      return found;
    });
    const smooth = smoothPushes(pushes);
    const state: SolveState = {};
    return frames.map((frame, i) => this.solveFrame(frame, aspect || 1, state, smooth[i]!));
  }

  /** Copy of the pose on screen now. */
  shownPose(): SolvedPose {
    return Object.fromEntries(Object.entries(this.currentQuats).map(([name, q]) => [name, q.clone()]));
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
   * `from` + `into` (0..1) glide out of an earlier pose at the start of a sign.
   */
  showBlendedPose(a: SolvedPose, b: SolvedPose | null, frac: number, smoothFactor = 1, from: SolvedPose | null = null, into = 1): void {
    if (!this.vrm || this.disposed) return;
    const tmp = new THREE.Quaternion();
    let moved = false;
    for (const name of DRIVEN) {
      tmp.copy(a[name] ?? this.restQuats[name]!);
      if (b && frac > 0) tmp.slerp(b[name] ?? this.restQuats[name]!, frac);
      if (from?.[name] && into < 1) tmp.slerpQuaternions(from[name]!, tmp.clone(), into);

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
    this.lines?.dispose();
    this.renderer.dispose();
  }
}
