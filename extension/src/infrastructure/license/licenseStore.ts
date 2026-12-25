// Где хранится лицензия: chrome.storage.sync — переезжает вместе с профилем браузера на другой компьютер.
import { ProRequiredError } from '@domain/errors';
import { computeProStatus, isoDay, isProActive, type ProFeature, type ProStatus } from '@domain/valueObjects/License';
import { verifyLicenseKey, normalizeKey } from './licenseVerifier';

export const LICENSE_STORAGE_KEY = 'license';

export interface StoredLicense {
  key?: string;
  /** Начало пробного периода, YYYY-MM-DD */
  trialStart?: string;
}

async function read(): Promise<StoredLicense> {
  return ((await chrome.storage.sync.get(LICENSE_STORAGE_KEY))[LICENSE_STORAGE_KEY] as StoredLicense | undefined) ?? {};
}

async function write(value: StoredLicense): Promise<void> {
  await chrome.storage.sync.set({ [LICENSE_STORAGE_KEY]: value });
}

export async function getProStatus(today = isoDay(new Date())): Promise<ProStatus> {
  const stored = await read();
  const verified = stored.key ? await verifyLicenseKey(stored.key) : null;
  return computeProStatus({ license: verified?.ok ? verified.payload : null, trialStart: stored.trialStart ?? null, today });
}

/** Сохранить ключ, если подпись верна. */
export async function activateLicense(key: string): Promise<{ ok: true; status: ProStatus } | { ok: false; reason: string }> {
  const verified = await verifyLicenseKey(key);
  if (!verified.ok) return verified;
  await write({ ...(await read()), key: normalizeKey(key) });
  return { ok: true, status: await getProStatus() };
}

export async function removeLicense(): Promise<void> {
  const { key: _removed, ...rest } = await read();
  await write(rest);
}

/** 7 дней Pro бесплатно — один раз. */
export async function startTrial(today = isoDay(new Date())): Promise<ProStatus> {
  const stored = await read();
  if (!stored.trialStart) await write({ ...stored, trialStart: today });
  return getProStatus(today);
}

const FEATURE_NAMES: Record<ProFeature, string> = {
  podcast: 'Подкаст',
  'other-platforms': 'Конспекты Rutube и VK Видео',
};

/** Для фоновых задач: бросает ProRequiredError, если Pro не активен. */
export async function requirePro(feature: ProFeature): Promise<void> {
  if (!isProActive(await getProStatus())) throw new ProRequiredError(FEATURE_NAMES[feature]);
}
