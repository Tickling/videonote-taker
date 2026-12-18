import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyLicenseKey } from './licenseVerifier';
import { activateLicense, getProStatus, requirePro, startTrial } from './licenseStore';

// Ключи выпускает тот же скрипт, что у автора (scripts/license.mjs), подписью тестовой пары
interface Tool {
  issueKey: (pem: string, payload: object) => string;
  makePayload: (plan: string, options?: { name?: string; months?: number; from?: string }) => { exp: string | null };
  generateKeys: () => { privatePem: string };
}
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const toolPath = `${root}scripts/license.mjs`;
const testPem = readFileSync(`${root}e2e/fixtures/test-license-key.pem`, 'utf8');
const tool = (await import(/* @vite-ignore */ toolPath)) as Tool;

let sync: Record<string, unknown>;
beforeEach(() => {
  vi.stubEnv('VITE_LICENSE_TEST', 'true');
  sync = {};
  vi.stubGlobal('chrome', {
    storage: {
      sync: {
        get: vi.fn(async (k: string) => ({ [k]: sync[k] })),
        set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(sync, items)),
      },
    },
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('ключи лицензий', () => {
  it('ключ из скрипта автора проходит проверку в расширении', async () => {
    const key = tool.issueKey(testPem, tool.makePayload('year', { name: 'Иван', from: '2026-12-18' }));
    const result = await verifyLicenseKey(key);
    expect(result).toMatchObject({ ok: true, payload: { plan: 'year', name: 'Иван', exp: '2028-02-17' } });
    // пробелы и переносы при копировании не мешают
    expect((await verifyLicenseKey(`  ${key.slice(0, 40)}\n${key.slice(40)} `)).ok).toBe(true);
  });

  it('подделка не проходит: изменённый срок и чужая подпись', async () => {
    const key = tool.issueKey(testPem, tool.makePayload('month', { from: '2026-12-18' }));
    const [body, sig] = key.slice(5).split('.') as [string, string];
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString()) as Record<string, unknown>;
    const forged = `VNT1-${Buffer.from(JSON.stringify({ ...payload, exp: null, plan: 'owner' })).toString('base64url')}.${sig}`;
    expect((await verifyLicenseKey(forged)).ok).toBe(false);
    const stranger = tool.issueKey(tool.generateKeys().privatePem, tool.makePayload('owner'));
    expect((await verifyLicenseKey(stranger)).ok).toBe(false);
    expect((await verifyLicenseKey('привет')).ok).toBe(false);
  });

  it('без Pro функция закрыта; пробный период и ключ владельца её открывают', async () => {
    await expect(requirePro('podcast')).rejects.toMatchObject({ code: 'PRO_REQUIRED' });
    await startTrial();
    await expect(requirePro('podcast')).resolves.toBeUndefined();

    sync = {};
    const result = await activateLicense(tool.issueKey(testPem, tool.makePayload('owner', { name: 'Автор' })));
    expect(result).toMatchObject({ ok: true, status: { kind: 'owner', name: 'Автор' } });
    await expect(requirePro('other-platforms')).resolves.toBeUndefined();
  });

  it('истёкший ключ сохраняется, но Pro не включает', async () => {
    await activateLicense(tool.issueKey(testPem, tool.makePayload('month', { from: '2020-01-01' })));
    expect((await getProStatus()).kind).toBe('expired');
    await expect(requirePro('podcast')).rejects.toMatchObject({ code: 'PRO_REQUIRED' });
  });
});
