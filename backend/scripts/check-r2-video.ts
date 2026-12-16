/**
 * Checks the lesson-video storage code against the real bucket, the way the desktop app uses it:
 * multipart upload in 2 parts through presigned part links (5 MB minimum part size), resume (list
 * the stored parts), complete, server download, put / get, and a 5-minute part link that a plain
 * fetch can read. Also an abandoned upload is aborted. Leaves nothing behind.
 * Run: npx tsx scripts/check-r2-video.ts
 */
import "dotenv/config";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getStorage } from "../src/shared/storage/index.js";

const storage = getStorage();
const folder = `edupercept-check/video-${Date.now()}/`;
const key = `${folder}original.mp4`;
const MB = 1024 * 1024;
const part1 = Buffer.alloc(5 * MB, 1);
const part2 = Buffer.alloc(MB, 2);

const uploadId = await storage.startMultipart(key, "video/mp4");
const put1 = await fetch(await storage.presignPart(key, uploadId, 1, 600), { method: "PUT", body: part1 });
console.log("part 1 PUT", put1.status);
const stored = await storage.listParts(key, uploadId);
console.log("resume: stored parts", stored.map((p) => `${p.partNumber}:${p.size}`).join(", "));
const put2 = await fetch(await storage.presignPart(key, uploadId, 2, 600), { method: "PUT", body: part2 });
console.log("part 2 PUT", put2.status);
await storage.completeMultipart(key, uploadId, await storage.listParts(key, uploadId));
console.log("complete: size", await storage.sizeOf(key), "expected", part1.length + part2.length);

const dir = await mkdtemp(join(tmpdir(), "ep-r2-"));
await storage.downloadToFile(key, join(dir, "copy.mp4"));
const copy = await readFile(join(dir, "copy.mp4"));
console.log("download to file: same bytes", copy.equals(Buffer.concat([part1, part2])));
await rm(dir, { recursive: true, force: true });

const segKey = `${folder}v1/seg_000.ts`;
await storage.putObject(segKey, Buffer.from("segment"), "video/mp2t");
console.log("putObject/getObject", (await storage.getObject(segKey)).toString());
const link = await storage.presignGet(segKey, 300);
const seg = await fetch(link.url);
console.log("5-minute part link", seg.status, new URL(link.url).hostname.endsWith(".r2.cloudflarestorage.com"));

const abandoned = await storage.startMultipart(`${folder}abandoned.mp4`, "video/mp4");
await storage.abortMultipart(`${folder}abandoned.mp4`, abandoned);
console.log("abort: no parts left", (await storage.listParts(`${folder}abandoned.mp4`, abandoned).catch(() => [])).length === 0);

await storage.deleteMany(await storage.listKeys(folder));
console.log("after clean-up", (await storage.listKeys(folder)).length, "keys");
