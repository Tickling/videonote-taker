import type { VideoType } from '@domain/valueObjects/VideoType';

/** Состояние фоновой задачи по заметке (хранится в chrome.storage.local под ключом task:<noteId>). */
export interface TaskState {
  noteId: string;
  kind: 'create' | 'summary';
  status: 'running' | 'completed' | 'failed';
  progress: number;
  stage: string;
  /** Сколько примерно осталось, сек — на момент updatedAt */
  etaSeconds?: number;
  error?: { code: string; message: string };
  /** Предупреждение при частичном успехе (например, транскрипт есть, ключа Groq нет) */
  warning?: { code: string; message: string };
  /** Что пошло не по плану, но работа продолжается (переключились на другую нейросеть) */
  notice?: string;
  updatedAt: number;
}

export interface RealtimeState {
  tabId: number;
  noteId: string;
  status: 'recording' | 'stopped' | 'error';
  method?: 'tabCapture' | 'videoElement';
  chunks: number;
  error?: string;
  updatedAt: number;
}

/** Сообщения в background service worker. */
export type BackgroundRequest =
  | { type: 'create-note'; url: string; language: string; videoType: VideoType; title?: string }
  | { type: 'generate-summary'; noteId: string; videoType?: VideoType; language?: string }
  | { type: 'capture-visible-tab' }
  | { type: 'get-tab-id' }
  | { type: 'realtime-start'; tabId: number; pageUrl: string; title: string; language: string; videoType: VideoType }
  | { type: 'realtime-stop'; tabId: number }
  | { type: 'open-guide'; guide: GuideName }
  | { type: 'open-settings'; section?: 'pro' }
  | { type: 'download'; dataUrl: string; filename: string }
  | { type: 'create-podcast'; url: string; title?: string; tabId?: number }
  | { type: 'podcast-record-start'; tabId: number; url: string; title?: string }
  | { type: 'podcast-record-stop'; tabId: number }
  | { type: 'podcast-download-again'; noteId: string };

/** Подкаст — вся аудиодорожка видео одним файлом (ключ podcast:<noteId>). */
export interface PodcastState {
  noteId: string;
  status: 'running' | 'recording' | 'completed' | 'failed';
  /** browser — звук скачивает сам плеер YouTube (через VPN браузера); server — локальный сервер (MP3);
   *  recording — запись звука вкладки в реальном времени */
  method: 'browser' | 'server' | 'recording';
  progress: number;
  stage: string;
  etaSeconds?: number;
  fileName?: string;
  downloadId?: number;
  serverJobId?: string;
  tabId?: number;
  /** Можно предложить запись звука вкладки (сервер недоступен) */
  canRecord?: boolean;
  error?: { code: string; message: string };
  updatedAt: number;
}

export type GuideName = 'groq' | 'openai' | 'local-whisper';

/** Сообщения из offscreen-документа / content script с аудио. */
export type AudioChunkMessage = {
  type: 'realtime-chunk';
  tabId: number;
  audioBase64: string;
  mimeType: string;
  /** Позиция видео в начале фрагмента; null — узнать у content script */
  videoTime: number | null;
  seq: number;
};

export type OffscreenEvent =
  | AudioChunkMessage
  | { type: 'realtime-chunk-start'; tabId: number; seq: number }
  | { type: 'realtime-error'; tabId: number; message: string }
  | { type: 'podcast-recorded'; tabId: number; noteId: string; url: string; fileName: string; size: number }
  | { type: 'podcast-record-error'; tabId: number; noteId: string; message: string }
  | { type: 'podcast-video-ended' }
  | { type: 'podcast-browser-progress'; noteId: string; currentTime: number; duration: number; bytes: number }
  | { type: 'podcast-browser-done'; noteId: string; fileName: string; size: number }
  | { type: 'podcast-browser-error'; noteId: string; message: string; code?: string };

/** Команды для offscreen-документа. */
export type OffscreenCommand =
  | { target: 'offscreen'; type: 'start-recording'; tabId: number; streamId: string; chunkSeconds: number }
  | { target: 'offscreen'; type: 'stop-recording'; tabId: number }
  | { target: 'offscreen'; type: 'start-full-recording'; tabId: number; streamId: string; noteId: string; fileName: string }
  | { target: 'offscreen'; type: 'stop-full-recording'; tabId: number };

/** Команды для content script вкладки. */
export type ContentCommand =
  | { type: 'take-screenshot' }
  | { type: 'toggle-sidebar' }
  | { type: 'get-video-state' }
  | { type: 'start-element-recording'; chunkSeconds: number }
  | { type: 'stop-element-recording' }
  | { type: 'extract-youtube-captions'; videoId: string; language: string }
  | { type: 'podcast-play-from-start' }
  | { type: 'podcast-capture-start'; noteId: string; fileBase: string }
  | { type: 'podcast-capture-stop'; noteId: string }
  | { type: 'podcast-capture-download-again'; noteId: string };

export interface VideoState {
  url: string;
  title: string;
  currentTime: number;
  paused: boolean;
  duration: number;
  hasVideo: boolean;
}

export type BackgroundResponse<T = unknown> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

export const STORAGE_KEYS = {
  settings: 'settings',
  notePrefix: 'note:',
  taskPrefix: 'task:',
  realtimePrefix: 'realtime:',
  podcastPrefix: 'podcast:',
} as const;

export function noteKey(id: string): string {
  return `${STORAGE_KEYS.notePrefix}${id}`;
}
export function taskKey(noteId: string): string {
  return `${STORAGE_KEYS.taskPrefix}${noteId}`;
}
export function podcastKey(noteId: string): string {
  return `${STORAGE_KEYS.podcastPrefix}${noteId}`;
}
export function realtimeKey(tabId: number): string {
  return `${STORAGE_KEYS.realtimePrefix}${tabId}`;
}

export async function sendToBackground<T>(message: BackgroundRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(message)) as BackgroundResponse<T> | undefined;
  if (!response) throw new Error('Фоновый процесс расширения не ответил');
  if (!response.ok) {
    const error = new Error(response.error.message);
    (error as Error & { code?: string }).code = response.error.code;
    throw error;
  }
  return response.data;
}
