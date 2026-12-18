// Выполняется в контексте страницы YouTube (world: MAIN): ловит субтитры, которые загружает сам плеер,
// и передаёт их content script расширения. Плеер подписывает такие запросы сам — их YouTube не блокирует.
export {};

const SOURCE = 'vnt-main';
const FLAG = '__videonoteTimedtextHook';
const already = (window as unknown as Record<string, unknown>)[FLAG] === true;
(window as unknown as Record<string, unknown>)[FLAG] = true;

function report(url: string, body: string): void {
  if (!body) return;
  window.postMessage({ source: SOURCE, type: 'timedtext', url, body }, window.location.origin);
}

function isTimedText(url: string): boolean {
  return url.includes('/api/timedtext');
}

const originalFetch = window.fetch;
if (!already) window.fetch = async function patchedFetch(this: typeof window, ...args: Parameters<typeof fetch>): Promise<Response> {
  const response = await originalFetch.apply(this, args);
  try {
    const input = args[0];
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (isTimedText(url) && response.ok) {
      void response
        .clone()
        .text()
        .then((body) => report(url, body))
        .catch(() => undefined);
    }
  } catch {
    // перехват не должен ломать страницу
  }
  return response;
};

const originalOpen = XMLHttpRequest.prototype.open;
if (!already) XMLHttpRequest.prototype.open = function patchedOpen(this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]): void {
  const href = typeof url === 'string' ? url : url.href;
  if (isTimedText(href)) {
    this.addEventListener('load', () => {
      try {
        if (this.status !== 200) return;
        if (this.responseType === '' || this.responseType === 'text') report(href, this.responseText);
        else if (this.responseType === 'json') report(href, JSON.stringify(this.response));
        else if (this.responseType === 'arraybuffer' && this.response instanceof ArrayBuffer) report(href, new TextDecoder().decode(this.response));
      } catch {
        // ignore
      }
    });
  }
  // @ts-expect-error — пробрасываем оригинальные необязательные аргументы (async, user, password)
  return originalOpen.call(this, method, url, ...rest);
};

// ---------- Подкаст через браузер ----------
// Плеер YouTube сам скачивает аудио (через VPN браузера, если он включён) и кладёт куски в MediaSource.
// Мы копируем эти куски: видео проигрывается с начала без звука на скорости 16×, по окончании куски
// склеиваются в один аудиофайл. Сервер и системный VPN для этого не нужны.
interface CaptureCommand {
  source: 'vnt-content';
  type: 'podcast-capture-start' | 'podcast-capture-stop';
  id: string;
}

interface YouTubePlayer extends HTMLElement {
  getVideoData?: () => { video_id?: string };
  loadVideoById?: (options: { videoId: string; startSeconds: number }) => void;
  setPlaybackQualityRange?: (min: string, max: string) => void;
  pauseVideo?: () => void;
}

interface AudioCapture {
  id: string;
  videoId: string;
  buffer: SourceBuffer | null;
  mime: string;
  chunks: ArrayBuffer[];
  bytes: number;
  sawInit: boolean;
  timer: ReturnType<typeof setInterval>;
  video: HTMLVideoElement;
  wasMuted: boolean;
  cleanup: () => void;
}

const CAPTURE_RATE = 16;
// Своя метка: если во вкладке остался скрипт прошлой версии, перехват звука всё равно подключится
const CAPTURE_FLAG = '__videonoteAudioCaptureV2';
const captureAlready = (window as unknown as Record<string, unknown>)[CAPTURE_FLAG] === true;
(window as unknown as Record<string, unknown>)[CAPTURE_FLAG] = true;
/** Скрипт подключён до плеера (при загрузке страницы) — значит, видим все его аудиобуферы. */
const hookedEarly = document.readyState === 'loading';
const audioBuffers = new WeakMap<SourceBuffer, string>();
/** Последний начальный кусок (заголовок) каждого аудиобуфера — без него файл не откроется. */
const initSegments = new WeakMap<SourceBuffer, ArrayBuffer>();
let capture: AudioCapture | null = null;

function indexOf(bytes: Uint8Array, pattern: number[], from = 0): number {
  outer: for (let i = from; i <= bytes.length - pattern.length; i += 1) {
    for (let j = 0; j < pattern.length; j += 1) if (bytes[i + j] !== pattern[j]) continue outer;
    return i;
  }
  return -1;
}

/** Только заголовок, без начала звука: WebM — до первого Cluster, MP4 — до первого moof. */
function headerOnly(bytes: Uint8Array): ArrayBuffer {
  const webm = bytes[0] === 0x1a;
  const at = webm ? indexOf(bytes, [0x1f, 0x43, 0xb6, 0x75]) : indexOf(bytes, [0x6d, 0x6f, 0x6f, 0x66]) - 4;
  return (at > 0 ? bytes.slice(0, at) : bytes.slice()).buffer;
}

/** Начальный кусок потока: WebM начинается с EBML-заголовка, MP4 — с ftyp. */
function isInitSegment(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return true;
  return bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
}

function post(message: Record<string, unknown>, transfer: Transferable[] = []): void {
  window.postMessage({ source: SOURCE, ...message }, window.location.origin, transfer);
}

function player(): YouTubePlayer | null {
  return document.getElementById('movie_player') as YouTubePlayer | null;
}

function adShowing(): boolean {
  return player()?.classList.contains('ad-showing') === true;
}

function mainVideo(): HTMLVideoElement | null {
  return (player()?.querySelector('video') ?? document.querySelector('video.html5-main-video') ?? document.querySelector('video')) as HTMLVideoElement | null;
}

if (!captureAlready && typeof MediaSource !== 'undefined') {
  const originalAdd = MediaSource.prototype.addSourceBuffer;
  MediaSource.prototype.addSourceBuffer = function patchedAdd(this: MediaSource, type: string): SourceBuffer {
    const buffer = originalAdd.call(this, type);
    try {
      if (/^audio\//i.test(type)) audioBuffers.set(buffer, type);
    } catch {
      // ignore
    }
    return buffer;
  };
  const originalAppend = SourceBuffer.prototype.appendBuffer;
  SourceBuffer.prototype.appendBuffer = function patchedAppend(this: SourceBuffer, data: BufferSource): void {
    try {
      const mime = audioBuffers.get(this);
      if (mime) {
        const view = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        const init = isInitSegment(view);
        if (init) initSegments.set(this, headerOnly(view));
        // Цепляемся к первому аудиобуферу основного видео; остальные (реклама) пропускаем
        if (capture && !adShowing()) {
          if (!capture.buffer) {
            capture.buffer = this;
            capture.mime = mime;
          }
          if (capture.buffer === this) {
            // Плеер не прислал заголовок заново — подставляем сохранённый
            if (!capture.sawInit && !init) {
              const saved = initSegments.get(this);
              if (saved) {
                capture.chunks.push(saved.slice(0));
                capture.bytes += saved.byteLength;
              }
            }
            capture.sawInit = true;
            const copy = view.slice().buffer;
            capture.chunks.push(copy);
            capture.bytes += copy.byteLength;
          }
        }
      }
    } catch {
      // перехват не должен ломать плеер
    }
    originalAppend.call(this, data);
  };
}

function finishCapture(ok: boolean, error?: string): void {
  const current = capture;
  if (!current) return;
  capture = null;
  current.cleanup();
  if (!ok) {
    post({ type: 'podcast-capture-error', id: current.id, message: error ?? 'Не удалось скачать звук.' });
    return;
  }
  post({ type: 'podcast-capture-done', id: current.id, mime: current.mime, chunks: current.chunks, bytes: current.bytes }, current.chunks);
}

function startCapture(id: string): void {
  if (capture) finishCapture(false, 'Начат новый подкаст.');
  const yt = player();
  const video = mainVideo();
  const videoId = yt?.getVideoData?.().video_id;
  if (!yt || !video || !videoId || !yt.loadVideoById) {
    post({ type: 'podcast-capture-error', id, message: 'Плеер YouTube не найден на странице.' });
    return;
  }
  if (!hookedEarly) {
    // Скрипт подключён к уже открытой вкладке (после установки/обновления) — плеер создан без нас
    post({ type: 'podcast-capture-error', id, code: 'RELOAD', message: 'Страницу нужно перезагрузить.' });
    return;
  }
  const wasMuted = video.muted;
  const enforce = (): void => {
    const v = mainVideo();
    if (!v || !capture) return;
    if (!v.muted) v.muted = true;
    if (v.playbackRate !== CAPTURE_RATE) v.playbackRate = CAPTURE_RATE;
    if (adShowing()) (document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern') as HTMLElement | null)?.click();
    if (v.paused && !v.ended) void v.play().catch(() => undefined);
  };
  const onEnded = (): void => {
    if (!capture || adShowing()) return;
    const v = mainVideo();
    if (capture.bytes === 0) finishCapture(false, 'Плеер не отдал звук.');
    else if (v && Number.isFinite(v.duration) && v.currentTime < v.duration - 2) return;
    else {
      player()?.pauseVideo?.();
      finishCapture(true);
    }
  };
  const tick = (): void => {
    if (!capture) return;
    const currentId = player()?.getVideoData?.().video_id;
    if (currentId && currentId !== capture.videoId) {
      finishCapture(false, 'Во время скачивания открылось другое видео.');
      return;
    }
    enforce();
    const v = mainVideo();
    post({
      type: 'podcast-capture-progress',
      id: capture.id,
      currentTime: v?.currentTime ?? 0,
      duration: v && Number.isFinite(v.duration) ? v.duration : 0,
      bytes: capture.bytes,
    });
  };
  document.addEventListener('ratechange', enforce, true);
  document.addEventListener('ended', onEnded, true);
  capture = {
    id,
    videoId,
    buffer: null,
    mime: '',
    chunks: [],
    bytes: 0,
    sawInit: false,
    video,
    wasMuted,
    timer: setInterval(tick, 1000),
    cleanup: () => {
      clearInterval(current.timer);
      document.removeEventListener('ratechange', enforce, true);
      document.removeEventListener('ended', onEnded, true);
      const v = mainVideo();
      if (v) {
        v.playbackRate = 1;
        v.muted = current.wasMuted;
      }
      try {
        player()?.setPlaybackQualityRange?.('auto', 'auto');
      } catch {
        // ignore
      }
    },
  };
  const current = capture;
  try {
    // Самое низкое качество картинки — меньше трафика; загрузка заново с 0, чтобы плеер скачал звук целиком
    yt.setPlaybackQualityRange?.('tiny', 'tiny');
    yt.loadVideoById({ videoId, startSeconds: 0 });
  } catch (error) {
    finishCapture(false, `Плеер не перезапустился: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  enforce();
}

if (!captureAlready) window.addEventListener('message', (event: MessageEvent<CaptureCommand>) => {
  if (event.source !== window || event.data?.source !== 'vnt-content') return;
  if (event.data.type === 'podcast-capture-start') startCapture(event.data.id);
  else if (event.data.type === 'podcast-capture-stop' && capture?.id === event.data.id) finishCapture(false, 'Остановлено.');
});
