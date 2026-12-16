/**
 * Checks the R2 storage code against the real bucket: presigned PUT of a tiny file, size check,
 * presigned GET (download name), delete. Leaves nothing behind. Run: npx tsx scripts/check-r2.ts
 */
import "dotenv/config";
import { getStorage } from "../src/shared/storage/index.js";

const storage = getStorage();
const key = `edupercept-check/${Date.now()}.txt`;
const body = "EduPercept storage check";
const put = await storage.presignPut(key, "text/plain", 120);
const upload = await fetch(put.url, { method: "PUT", headers: put.headers, body });
console.log("PUT", upload.status);
console.log("size", await storage.sizeOf(key), "expected", Buffer.byteLength(body));
const get = await storage.presignGet(key, 120, "Check file.txt");
const download = await fetch(get.url);
console.log("GET", download.status, JSON.stringify(await download.text()), download.headers.get("content-disposition"));
await storage.deleteObject(key);
console.log("after delete", await storage.sizeOf(key));
