/**
 * File storage: Cloudflare R2 only (owner rule, no local files), the same bucket as HunarHubApp.
 * Files never pass through this server: the desktop app uploads with a short-lived presigned PUT,
 * people download with a short-lived presigned GET. Tests swap in `useMemoryStorage()`.
 */
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { config } from "../config/index.js";

export interface PresignedRequest {
  url: string;
  method: "PUT" | "GET";
  headers: Record<string, string>;
  expiresAt: string;
}

export interface Storage {
  presignPut(key: string, contentType: string, expiresInSec?: number): Promise<PresignedRequest>;
  presignGet(key: string, expiresInSec?: number, downloadName?: string): Promise<PresignedRequest>;
  /** Bytes stored under the key, or null when nothing is there (upload not finished). */
  sizeOf(key: string): Promise<number | null>;
  deleteObject(key: string): Promise<void>;
  /** Every key under a folder ("lectures/<id>/"). */
  listKeys(prefix: string): Promise<string[]>;
  deleteMany(keys: string[]): Promise<void>;
  // ---- server side (worker) and big uploads in parts (lesson videos, resumable) ----
  putObject(key: string, body: Buffer, contentType: string): Promise<void>;
  getObject(key: string): Promise<Buffer>;
  downloadToFile(key: string, filePath: string): Promise<void>;
  startMultipart(key: string, contentType: string): Promise<string>;
  presignPart(key: string, uploadId: string, partNumber: number, expiresInSec: number): Promise<string>;
  listParts(key: string, uploadId: string): Promise<StoredPart[]>;
  completeMultipart(key: string, uploadId: string, parts: StoredPart[]): Promise<void>;
  abortMultipart(key: string, uploadId: string): Promise<void>;
}

export interface StoredPart {
  partNumber: number;
  etag: string;
  size: number;
}

/** Keys look like "materials/<id>/file.pdf": no "..", no absolute paths, no backslashes. */
export const assertSafeKey = (key: string): void => {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._\-/]*$/.test(key) || key.includes("..") || key.includes("//")) throw new Error(`Unsafe storage key: ${key}`);
};

const at = (sec: number) => new Date(Date.now() + sec * 1000).toISOString();
/** Quotes and non-ASCII safely for Content-Disposition. */
const disposition = (name: string) => `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`;

const makeR2Storage = (): Storage => {
  const { accountId, accessKeyId, secretAccessKey, bucket } = config.r2;
  if (!accountId || !accessKeyId || !secretAccessKey) throw new Error("R2 is not set up: add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY to backend/.env.");
  const client = new S3Client({ region: "auto", endpoint: `https://${accountId}.r2.cloudflarestorage.com`, credentials: { accessKeyId, secretAccessKey } });
  return {
    async presignPut(key, contentType, expiresInSec = 3600) {
      assertSafeKey(key);
      const url = await getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }), { expiresIn: expiresInSec });
      return { url, method: "PUT", headers: { "Content-Type": contentType }, expiresAt: at(expiresInSec) };
    },
    async presignGet(key, expiresInSec = 900, downloadName) {
      assertSafeKey(key);
      const command = new GetObjectCommand({ Bucket: bucket, Key: key, ...(downloadName ? { ResponseContentDisposition: disposition(downloadName) } : {}) });
      return { url: await getSignedUrl(client, command, { expiresIn: expiresInSec }), method: "GET", headers: {}, expiresAt: at(expiresInSec) };
    },
    async sizeOf(key) {
      assertSafeKey(key);
      try {
        return (await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))).ContentLength ?? 0;
      } catch (err: any) {
        if (err?.$metadata?.httpStatusCode === 404 || err?.name === "NotFound") return null;
        throw err;
      }
    },
    async deleteObject(key) {
      assertSafeKey(key);
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async listKeys(prefix) {
      assertSafeKey(prefix);
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
        keys.push(...(page.Contents ?? []).map((o) => o.Key!).filter(Boolean));
        token = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (token);
      return keys;
    },
    async deleteMany(keys) {
      for (let i = 0; i < keys.length; i += 1000) {
        const batch = keys.slice(i, i + 1000);
        batch.forEach(assertSafeKey);
        if (batch.length) await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true } }));
      }
    },
    async putObject(key, body, contentType) {
      assertSafeKey(key);
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
    },
    async getObject(key) {
      assertSafeKey(key);
      const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return Buffer.from(await res.Body!.transformToByteArray());
    },
    async downloadToFile(key, filePath) {
      assertSafeKey(key);
      const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      await pipeline(res.Body as Readable, createWriteStream(filePath));
    },
    async startMultipart(key, contentType) {
      assertSafeKey(key);
      const res = await client.send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }));
      return res.UploadId!;
    },
    async presignPart(key, uploadId, partNumber, expiresInSec) {
      assertSafeKey(key);
      return getSignedUrl(client, new UploadPartCommand({ Bucket: bucket, Key: key, UploadId: uploadId, PartNumber: partNumber }), { expiresIn: expiresInSec });
    },
    async listParts(key, uploadId) {
      assertSafeKey(key);
      const parts: StoredPart[] = [];
      let marker: string | undefined;
      do {
        const page = await client.send(new ListPartsCommand({ Bucket: bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker }));
        parts.push(...(page.Parts ?? []).map((p) => ({ partNumber: p.PartNumber!, etag: p.ETag!, size: p.Size ?? 0 })));
        marker = page.IsTruncated ? page.NextPartNumberMarker : undefined;
      } while (marker);
      return parts;
    },
    async completeMultipart(key, uploadId, parts) {
      assertSafeKey(key);
      const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber).map((p) => ({ PartNumber: p.partNumber, ETag: p.etag }));
      await client.send(new CompleteMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId, MultipartUpload: { Parts: sorted } }));
    },
    async abortMultipart(key, uploadId) {
      assertSafeKey(key);
      await client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }));
    },
  };
};

/** In-memory double for tests: presigned URLs point at a fake host, `putForTests` stands in for the upload. */
export const makeMemoryStorage = () => {
  const objects = new Map<string, number>();
  const bodies = new Map<string, Buffer>();
  const uploads = new Map<string, { key: string; parts: Map<number, number> }>();
  let nextUpload = 1;
  const storage: Storage & {
    putForTests(key: string, size: number): void;
    putPartForTests(uploadId: string, partNumber: number, size: number): void;
    has(key: string): boolean;
  } = {
    async presignPut(key, contentType) {
      assertSafeKey(key);
      return { url: `https://memory.test/${key}?put`, method: "PUT", headers: { "Content-Type": contentType }, expiresAt: at(3600) };
    },
    async presignGet(key) {
      assertSafeKey(key);
      return { url: `https://memory.test/${key}?get`, method: "GET", headers: {}, expiresAt: at(900) };
    },
    async sizeOf(key) {
      return objects.get(key) ?? null;
    },
    async deleteObject(key) {
      objects.delete(key);
      bodies.delete(key);
    },
    async listKeys(prefix) {
      return [...objects.keys()].filter((k) => k.startsWith(prefix));
    },
    async deleteMany(keys) {
      keys.forEach((k) => objects.delete(k));
    },
    async putObject(key, body) {
      assertSafeKey(key);
      objects.set(key, body.length);
      bodies.set(key, body);
    },
    async getObject(key) {
      const body = bodies.get(key);
      if (!body) throw new Error(`No object ${key}`);
      return body;
    },
    async downloadToFile(key, filePath) {
      const { writeFile } = await import("node:fs/promises");
      await writeFile(filePath, await storage.getObject(key));
    },
    async startMultipart(key) {
      assertSafeKey(key);
      const id = `upload-${nextUpload++}`;
      uploads.set(id, { key, parts: new Map() });
      return id;
    },
    async presignPart(key, uploadId, partNumber) {
      return `https://memory.test/${key}?uploadId=${uploadId}&partNumber=${partNumber}`;
    },
    async listParts(_key, uploadId) {
      const upload = uploads.get(uploadId);
      if (!upload) throw new Error("NoSuchUpload");
      return [...upload.parts].map(([partNumber, size]) => ({ partNumber, etag: `"e${partNumber}"`, size }));
    },
    async completeMultipart(key, uploadId, parts) {
      const upload = uploads.get(uploadId);
      if (!upload) throw new Error("NoSuchUpload");
      objects.set(key, parts.reduce((n, p) => n + p.size, 0));
      uploads.delete(uploadId);
    },
    async abortMultipart(_key, uploadId) {
      uploads.delete(uploadId);
    },
    putForTests: (key, size) => void objects.set(key, size),
    putPartForTests: (uploadId, partNumber, size) => void uploads.get(uploadId)?.parts.set(partNumber, size),
    has: (key) => objects.has(key),
  };
  return storage;
};

let current: Storage | null = null;
/** The storage in use (R2 made on first use). */
export const getStorage = (): Storage => (current ??= makeR2Storage());
/** Tests only. */
export const useStorage = (s: Storage): void => {
  current = s;
};
