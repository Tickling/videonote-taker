// Проверка ключа лицензии прямо в браузере, без сервера: подпись ECDSA P-256 (WebCrypto).
import type { LicensePayload } from '@domain/valueObjects/License';
import { LICENSE_PUBLIC_KEY, TEST_LICENSE_PUBLIC_KEY } from './publicKey';

const KEY_RE = /^VNT1-([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/;

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Ключ без пробелов и переносов (при копировании из письма они бывают). */
export function normalizeKey(key: string): string {
  return key.replace(/\s+/g, '');
}

export function defaultPublicKey(): JsonWebKey {
  return import.meta.env.VITE_LICENSE_TEST === 'true' ? TEST_LICENSE_PUBLIC_KEY : LICENSE_PUBLIC_KEY;
}

function isPayload(value: unknown): value is LicensePayload {
  const p = value as Partial<LicensePayload> | null;
  return (
    typeof p === 'object' &&
    p !== null &&
    p.v === 1 &&
    typeof p.id === 'string' &&
    typeof p.plan === 'string' &&
    typeof p.iat === 'string' &&
    (p.exp === null || (typeof p.exp === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.exp)))
  );
}

export type VerifyResult = { ok: true; payload: LicensePayload } | { ok: false; reason: string };

export async function verifyLicenseKey(key: string, publicKey: JsonWebKey = defaultPublicKey()): Promise<VerifyResult> {
  const match = KEY_RE.exec(normalizeKey(key));
  if (!match) return { ok: false, reason: 'Это не ключ VideoNote: он начинается с VNT1- и состоит из букв, цифр, точки и дефисов.' };
  const [, body, signature] = match as unknown as [string, string, string];
  try {
    const cryptoKey = await crypto.subtle.importKey('jwk', { ...publicKey, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, cryptoKey, fromBase64Url(signature), new TextEncoder().encode(body));
    if (!valid) return { ok: false, reason: 'Ключ не подходит: подпись неверна. Проверьте, что скопировали его целиком.' };
    const payload: unknown = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
    if (!isPayload(payload)) return { ok: false, reason: 'Ключ повреждён: не удалось прочитать срок действия.' };
    return { ok: true, payload };
  } catch {
    return { ok: false, reason: 'Ключ повреждён. Проверьте, что скопировали его целиком.' };
  }
}
