#!/usr/bin/env node
// Ключи лицензий VideoNote Pro. Нужен только Node.js, без установки пакетов.
//
//   node license.mjs year "Иван Петров"     — ключ на год (+2 месяца в подарок)
//   node license.mjs month                   — на месяц; half-year — 6 месяцев; two-years — 2 года (+6 в подарок)
//   node license.mjs custom 3 "Тестировщик"  — на любое число месяцев
//   node license.mjs owner "Автор"           — бессрочный ключ владельца
//   node license.mjs check VNT1-...          — проверить ключ и показать, что в нём
//   node license.mjs keygen                  — новая пара ключей (только при утечке секретного ключа!)
//
// Секретный ключ берётся из файла license-private-key.pem рядом со скриптом
// (или из пути в переменной VNT_LICENSE_PRIVATE_KEY). Никому его не передавайте.
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Те же тарифы, что в extension/src/domain/valueObjects/License.ts
export const PLAN_MONTHS = { month: 1, 'half-year': 6, year: 12 + 2, 'two-years': 24 + 6 };

const b64url = (buf) => Buffer.from(buf).toString('base64url');

export function today() {
  return new Date().toISOString().slice(0, 10);
}

/** Последний день действия: from + months, минус один день (как licenseEnd в расширении). */
export function licenseEnd(from, months) {
  const [y, m, d] = from.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay) - 1);
  return target.toISOString().slice(0, 10);
}

export function generateKeys() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }), publicJwk: publicKey.export({ format: 'jwk' }) };
}

/** Подписанный ключ: VNT1-<данные>.<подпись> (ECDSA P-256, SHA-256). */
export function issueKey(privatePem, payload) {
  const body = b64url(JSON.stringify({ v: 1, ...payload }));
  const signature = sign('sha256', Buffer.from(body), { key: createPrivateKey(privatePem), dsaEncoding: 'ieee-p1363' });
  return `VNT1-${body}.${b64url(signature)}`;
}

export function readKey(privatePem, key) {
  const match = /^VNT1-([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(key.replace(/\s+/g, ''));
  if (!match) return null;
  const ok = verify('sha256', Buffer.from(match[1]), { key: createPublicKey(createPrivateKey(privatePem)), dsaEncoding: 'ieee-p1363' }, Buffer.from(match[2], 'base64url'));
  return { ok, payload: JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8')) };
}

export function makePayload(plan, { name, months, from = today() } = {}) {
  const id = randomBytes(4).toString('hex');
  if (plan === 'owner') return { id, plan, iat: from, exp: null, ...(name ? { name } : {}) };
  const total = plan === 'custom' ? months : PLAN_MONTHS[plan];
  if (!Number.isInteger(total) || total < 1) throw new Error(`Неизвестный тариф или срок: ${plan} ${months ?? ''}`);
  return { id, plan, iat: from, exp: licenseEnd(from, total), ...(name ? { name } : {}) };
}

function main(argv) {
  const here = dirname(fileURLToPath(import.meta.url));
  const keyPath = process.env.VNT_LICENSE_PRIVATE_KEY || join(here, 'license-private-key.pem');
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help') {
    console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 12).join('\n').replace(/^\/\/ ?/gm, ''));
    return;
  }
  if (command === 'keygen') {
    if (existsSync(keyPath)) throw new Error(`Файл ${keyPath} уже есть. Старые ключи клиентов перестанут работать — удалите файл сами, если уверены.`);
    const { privatePem, publicJwk } = generateKeys();
    writeFileSync(keyPath, privatePem, { mode: 0o600 });
    console.log(`Секретный ключ: ${keyPath}\nОткрытый ключ (вставить в extension/src/infrastructure/license/publicKey.ts):\n${JSON.stringify({ kty: 'EC', crv: 'P-256', x: publicJwk.x, y: publicJwk.y })}`);
    return;
  }
  if (!existsSync(keyPath)) throw new Error(`Нет файла секретного ключа: ${keyPath}`);
  const privatePem = readFileSync(keyPath, 'utf8');
  if (command === 'check') {
    const result = readKey(privatePem, rest.join(''));
    if (!result) throw new Error('Это не ключ VideoNote (должен начинаться с VNT1-).');
    console.log(result.ok ? '✅ Подпись верна' : '❌ Подпись НЕ верна — ключ поддельный или от другой пары');
    console.log(result.payload);
    return;
  }
  const months = command === 'custom' ? Number(rest.shift()) : undefined;
  const name = rest.join(' ').trim() || undefined;
  const payload = makePayload(command, { name, months });
  const key = issueKey(privatePem, payload);
  console.log(`Тариф: ${payload.plan}${payload.exp ? `, действует по ${payload.exp.split('-').reverse().join('.')} включительно` : ', бессрочно'}${name ? `, для: ${name}` : ''}, № ${payload.id}\n\n${key}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`Ошибка: ${error.message}`);
    process.exit(1);
  }
}
