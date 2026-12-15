// Web Push на чистом WebCrypto: шифрование (RFC 8291, aes128gcm) и подпись VAPID (RFC 8292).
// Без зависимостей — одинаково работает в Supabase Edge Functions и в тестах.

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

type Bytes = Uint8Array<ArrayBuffer>;

const enc = new TextEncoder();
const EC = { name: 'ECDH', namedCurve: 'P-256' } as const;
const ES = { name: 'ECDSA', namedCurve: 'P-256' } as const;

export function b64urlEncode(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(text: string): Bytes {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8)
  );
}

/** Новая пара ключей VAPID в виде JWK (секрет, хранится только в Vault). */
export async function generateVapidJwk(): Promise<JsonWebKey> {
  const pair = await crypto.subtle.generateKey(ES, true, ['sign', 'verify']);
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { kty, crv, x, y, d };
}

/** Публичный ключ в формате applicationServerKey. */
export function vapidPublicKey(jwk: JsonWebKey): string {
  return b64urlEncode(concat(new Uint8Array([4]), b64urlDecode(jwk.x!), b64urlDecode(jwk.y!)));
}

export async function vapidAuthorization(endpoint: string, jwk: JsonWebKey, subject: string): Promise<string> {
  const part = (o: unknown) => b64urlEncode(enc.encode(JSON.stringify(o)));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp, sub: subject })}`;
  const key = await crypto.subtle.importKey('jwk', jwk, ES, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned));
  return `vapid t=${unsigned}.${b64urlEncode(new Uint8Array(sig))}, k=${vapidPublicKey(jwk)}`;
}

export async function encryptPayload(target: PushTarget, payload: string): Promise<Bytes> {
  const uaPublic = b64urlDecode(target.p256dh);
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, EC, false, []);
  const local = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256)
  );
  const ikm = await hkdf(
    b64urlDecode(target.auth),
    shared,
    concat(enc.encode('WebPush: info\0'), uaPublic, asPublic),
    32
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, concat(enc.encode('Content-Encoding: aes128gcm\0')), 16);
  const nonce = await hkdf(salt, ikm, concat(enc.encode('Content-Encoding: nonce\0')), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(enc.encode(payload), new Uint8Array([2])))
  );
  // Заголовок: salt(16) | размер записи 4096 | длина ключа 65 | ключ отправителя
  return concat(salt, new Uint8Array([0, 0, 16, 0, 65]), asPublic, body);
}

/** Шлём только на серверы настоящих push-служб — адрес подписки приходит от клиента. */
export function isPushServiceUrl(endpoint: string): boolean {
  try {
    const { protocol, hostname, port } = new URL(endpoint);
    return (
      protocol === 'https:' &&
      !port &&
      /(^|\.)(googleapis\.com|google\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(hostname)
    );
  } catch {
    return false;
  }
}

export async function sendWebPush(
  target: PushTarget,
  payload: string,
  jwk: JsonWebKey,
  subject: string,
  ttlSeconds: number
): Promise<number> {
  const body = await encryptPayload(target, payload);
  const headers = {
    authorization: await vapidAuthorization(target.endpoint, jwk, subject),
    'content-encoding': 'aes128gcm',
    'content-type': 'application/octet-stream',
    ttl: String(ttlSeconds),
    urgency: 'high', // иначе Android в режиме сна откладывает доставку
  };
  for (let attempt = 0; ; attempt++) {
    let status = 0;
    try {
      const res = await fetch(target.endpoint, {
        method: 'POST',
        headers,
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      await res.body?.cancel();
      status = res.status;
    } catch {
      // сеть: статус 0, пробуем ещё раз
    }
    if ((status !== 0 && status !== 429 && status < 500) || attempt >= 2) return status;
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
  }
}
