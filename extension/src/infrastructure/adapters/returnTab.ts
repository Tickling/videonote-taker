/**
 * С какой вкладки открыли настройки: «Отмена» и «Вернуться к видео» возвращают туда.
 * Хранится в chrome.storage.session (только до закрытия браузера).
 */
const KEY = 'settingsReturnTab';

export async function rememberReturnTab(): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    // Сама страница настроек — не цель для возврата
    if (tab?.id !== undefined && !tab.url?.startsWith(chrome.runtime.getURL(''))) {
      await chrome.storage.session.set({ [KEY]: { tabId: tab.id, windowId: tab.windowId } });
    }
  } catch {
    // нет доступа к вкладкам — вернёмся по openerTabId
  }
}

/** Вкладка для возврата: запомненная при открытии настроек, иначе та, что открыла эту. */
export async function returnTabId(): Promise<{ tabId: number; windowId?: number } | null> {
  try {
    const stored = (await chrome.storage.session.get(KEY))[KEY] as { tabId: number; windowId?: number } | undefined;
    if (stored && (await chrome.tabs.get(stored.tabId).catch(() => null))) return stored;
  } catch {
    // storage.session недоступен
  }
  const current = await chrome.tabs.getCurrent();
  return current?.openerTabId !== undefined ? { tabId: current.openerTabId } : null;
}

/** Перейти на вкладку, с которой открыли настройки, и закрыть настройки. false — возвращаться некуда. */
export async function goBackFromSettings(closeIfNowhere: boolean): Promise<boolean> {
  const target = await returnTabId();
  if (!target && !closeIfNowhere) return false;
  if (target) {
    await chrome.tabs.update(target.tabId, { active: true }).catch(() => undefined);
    if (target.windowId !== undefined) await chrome.windows.update(target.windowId, { focused: true }).catch(() => undefined);
  }
  await chrome.storage.session.remove(KEY).catch(() => undefined);
  const current = await chrome.tabs.getCurrent();
  if (current?.id !== undefined) await chrome.tabs.remove(current.id);
  else window.close();
  return true;
}
