import { describe, expect, it } from 'vitest';
import {
  b64urlDecode, b64urlEncode, encryptPayload, generateVapidJwk, isPushServiceUrl, vapidAuthorization, vapidPublicKey,
} from '../supabase/functions/send-push/webpush';
import { reminderTitle, translateNotificationText } from '../supabase/functions/send-push/text';
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';

describe('push', () => {
  it('телефон расшифровывает сообщение (RFC 8291), независимая реализация на node:crypto', async () => {
    const ua = createECDH('prime256v1');
    const uaPub = ua.generateKeys();
    const auth = randomBytes(16);
    const text = JSON.stringify({ title: 'Шуморо ҳамчун оператор таъин карданд' });
    const msg = Buffer.from(
      await encryptPayload({ endpoint: '', p256dh: b64urlEncode(uaPub), auth: b64urlEncode(auth) }, text)
    );
    const salt = msg.subarray(0, 16);
    expect(msg.readUInt32BE(16)).toBe(4096);
    const asPub = msg.subarray(21, 21 + msg[20]);
    const ikm = hkdfSync('sha256', ua.computeSecret(asPub), auth, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32);
    const cek = Buffer.from(hkdfSync('sha256', Buffer.from(ikm), salt, 'Content-Encoding: aes128gcm\0', 16));
    const nonce = Buffer.from(hkdfSync('sha256', Buffer.from(ikm), salt, 'Content-Encoding: nonce\0', 12));
    const d = createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(msg.subarray(-16));
    const plain = Buffer.concat([d.update(msg.subarray(86, -16)), d.final()]);
    expect(plain.at(-1)).toBe(2);
    expect(plain.subarray(0, -1).toString()).toBe(text);
  });

  it('подпись VAPID проверяется публичным ключом', async () => {
    const jwk = await generateVapidJwk();
    const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/x', jwk, 'https://example.com');
    const [, token, k] = header.match(/^vapid t=(.+), k=(.+)$/)!;
    expect(k).toBe(vapidPublicKey(jwk));
    const [h, p, s] = token.split('.');
    const alg = { name: 'ECDSA', namedCurve: 'P-256' };
    const key = await crypto.subtle.importKey('raw', b64urlDecode(k), alg, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64urlDecode(s), new TextEncoder().encode(`${h}.${p}`));
    expect(ok).toBe(true);
    expect(JSON.parse(atob(p)).aud).toBe('https://fcm.googleapis.com');
  });

  it('отправляет только на настоящие push-службы', () => {
    expect(isPushServiceUrl('https://fcm.googleapis.com/fcm/send/a')).toBe(true);
    expect(isPushServiceUrl('https://web.push.apple.com/a')).toBe(true);
    expect(isPushServiceUrl('https://evilgoogle.com/a')).toBe(false);
    expect(isPushServiceUrl('http://127.0.0.1/a')).toBe(false);
  });

  it('тексты на таджикском', () => {
    expect(translateNotificationText('tg', 'Вас назначили: оператор', '«Тест» · 16.12 в 15:00')).toEqual({
      title: 'Шуморо ҳамчун оператор таъин карданд',
      body: '«Тест» · 16.12 соати 15:00',
    });
    expect(reminderTitle('tg', 120, 'Тест')).toBe('Баъди 2 соат наворбардорӣ: Тест');
  });
});
