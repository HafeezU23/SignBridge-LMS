// Copied from the womens admin (lib/dpop.ts). DPoP (RFC 9449): every request to the backend carries a fresh proof JWT signed with this browser's own ES256 key, so
// a stolen access token or refresh cookie is useless on another device. The backend binds the session to the key at
// sign-in (its SHA-256 thumbprint, `cnf.jkt`) and checks every proof against it.
//
// The key pair is made once per browser and kept in IndexedDB. The private key is non-extractable: it can sign here,
// but no script (ours included) can read it out. Only the public key leaves, inside each proof's header.

const DB = 'dpop';
const STORE = 'keys';
const KEY_ID = 'device';

/** Server time minus browser time (ms), from each response's Date header; keeps `iat` right on a wrong clock */
let clockOffset = 0;
let device: Promise<{ keys: CryptoKeyPair; jwk: JsonWebKey }> | null = null;

const encoder = new TextEncoder();

const base64url = (bytes: ArrayBuffer | Uint8Array) => {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of view) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const json64 = (value: unknown) => base64url(encoder.encode(JSON.stringify(value)));

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

function openDb() {
  const req = indexedDB.open(DB, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE);
  return request(req);
}

const generate = () =>
  crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']) as Promise<CryptoKeyPair>;

/** The stored key pair, or a new one saved for next time */
async function loadOrCreate(): Promise<CryptoKeyPair> {
  let db: IDBDatabase;
  try {
    db = await openDb();
  } catch {
    // No IndexedDB (e.g. some private windows): a key for this page only, so the sign-in won't survive a reload
    return generate();
  }
  try {
    const read = db.transaction(STORE).objectStore(STORE).get(KEY_ID);
    const saved = (await request(read)) as CryptoKeyPair | undefined;
    if (saved?.privateKey && saved.publicKey) return saved;
    const keys = await generate();
    await request(db.transaction(STORE, 'readwrite').objectStore(STORE).put(keys, KEY_ID));
    return keys;
  } finally {
    db.close();
  }
}

/** One key per browser: the lock stops two tabs opened at once from each making (and saving) their own */
const withLock = (fn: () => Promise<CryptoKeyPair>) =>
  typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('dpop-key', fn).then((k) => k) : fn();

function deviceKey() {
  device ??= withLock(loadOrCreate)
    .then(async (keys) => {
      // Public keys stay exportable even when the pair isn't; the proof header carries only the key itself
      const { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', keys.publicKey);
      return { keys, jwk: { kty, crv, x, y } };
    })
    .catch((e) => {
      device = null;
      throw e;
    });
  return device;
}

/** Only in the browser: server-rendered pages call public routes without a proof */
export const dpopAvailable = () => typeof window !== 'undefined' && !!globalThis.crypto?.subtle;

/**
 * A new proof for one request; never reuse it, not even for a retry. `url` is the full request URL (its query is left
 * out of `htu`). `accessToken` adds `ath`, for requests that send `Authorization: DPoP <token>`.
 */
export async function dpopProof(method: string, url: string, accessToken?: string | null) {
  const { keys, jwk } = await deviceKey();
  const target = new URL(url, window.location.href);
  const payload: Record<string, unknown> = {
    htm: method,
    htu: `${target.origin}${target.pathname}`,
    iat: Math.floor((Date.now() + clockOffset) / 1000),
    jti: crypto.randomUUID(),
  };
  if (accessToken) payload.ath = base64url(await crypto.subtle.digest('SHA-256', encoder.encode(accessToken)));

  const input = `${json64({ typ: 'dpop+jwt', alg: 'ES256', jwk })}.${json64(payload)}`;
  // WebCrypto's ECDSA signature is already the raw r||s form a JWS uses
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, encoder.encode(input));
  return `${input}.${base64url(signature)}`;
}

/** Learns the server's time from a response, so the next proofs are dated by its clock */
export function syncClock(res: Response) {
  const date = Date.parse(res.headers.get('Date') ?? '');
  if (!Number.isNaN(date)) clockOffset = date - Date.now();
}

/** The backend refused a proof only because of its time (this browser's clock is off); worth one retry */
export const isClockRefusal = async (res: Response) =>
  res.status === 401 && (await res.clone().json().catch(() => null))?.details?.code === 'DPOP_IAT_INVALID';

/**
 * `fetch` with DPoP: `Authorization: DPoP <token>` plus a proof (with `ath`) when signed in, a proof alone otherwise.
 * Every response updates the clock; a proof refused for its time is sent again once, with a new proof.
 */
export async function dpopFetch(url: string, init: RequestInit & { headers: Record<string, string> }, accessToken?: string | null) {
  const method = (init.method ?? 'GET').toUpperCase();
  const attempt = async () => {
    const headers = { ...init.headers };
    if (accessToken) headers.Authorization = `DPoP ${accessToken}`;
    if (dpopAvailable()) headers.DPoP = await dpopProof(method, url, accessToken);
    const res = await fetch(url, { ...init, method, headers });
    syncClock(res);
    return res;
  };
  const res = await attempt();
  return (await isClockRefusal(res)) ? attempt() : res;
}
