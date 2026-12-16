import { copyFile, mkdir, access, writeFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wasmSrc = path.join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const wasmDst = path.join(root, "public", "mediapipe", "wasm");
const modelsDst = path.join(root, "public", "mediapipe", "models");

const MODELS = [
  {
    name: "hand_landmarker.task",
    url: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
  },
  {
    name: "pose_landmarker_lite.task",
    url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
  },
];

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

await mkdir(wasmDst, { recursive: true });
await mkdir(modelsDst, { recursive: true });

for (const file of readdirSync(wasmSrc)) {
  await copyFile(path.join(wasmSrc, file), path.join(wasmDst, file));
}
console.log(`Copied WASM runtime files to ${wasmDst}`);

for (const model of MODELS) {
  const dest = path.join(modelsDst, model.name);
  if (await exists(dest)) {
    console.log(`Already present: ${model.name}`);
    continue;
  }
  console.log(`Downloading ${model.name}...`);
  const res = await fetch(model.url);
  if (!res.ok) throw new Error(`Failed to download ${model.url}: ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  await writeFile(dest, bytes);
  console.log(`Saved ${model.name} (${(bytes.length / (1024 * 1024)).toFixed(1)} MB)`);
}
