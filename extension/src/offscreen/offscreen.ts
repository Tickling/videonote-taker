// Offscreen-документ: держит аудиопоток вкладки (tabCapture) и режет его на фрагменты.
import type { OffscreenCommand, OffscreenEvent } from '@infrastructure/messaging/messages';
import { ChunkedRecorder } from '../content/chunkedRecorder';

interface ChromeTabConstraints {
  mandatory: { chromeMediaSource: 'tab'; chromeMediaSourceId: string };
}

const recorders = new Map<number, { recorder: ChunkedRecorder; stream: MediaStream; ctx: AudioContext }>();

function emit(event: OffscreenEvent): void {
  void chrome.runtime.sendMessage(event);
}

async function start(tabId: number, streamId: string, chunkSeconds: number): Promise<void> {
  const constraints: ChromeTabConstraints = { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } };
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: constraints as unknown as MediaTrackConstraints,
    video: false,
  });
  // tabCapture глушит вкладку — возвращаем звук пользователю
  const ctx = new AudioContext();
  ctx.createMediaStreamSource(stream).connect(ctx.destination);

  const recorder = new ChunkedRecorder(stream, chunkSeconds, {
    onChunkStart: (seq) => emit({ type: 'realtime-chunk-start', tabId, seq }),
    onChunk: (chunk) => emit({ type: 'realtime-chunk', tabId, videoTime: null, ...chunk }),
    onError: (message) => emit({ type: 'realtime-error', tabId, message }),
  });
  recorders.set(tabId, { recorder, stream, ctx });
  recorder.start();
}

function stop(tabId: number): void {
  const entry = recorders.get(tabId);
  if (!entry) return;
  entry.recorder.stop();
  entry.stream.getTracks().forEach((t) => t.stop());
  void entry.ctx.close();
  recorders.delete(tabId);
}

// ---- Подкаст: вся дорожка одним файлом ----
const fullRecorders = new Map<number, { recorder: MediaRecorder; stream: MediaStream; ctx: AudioContext; chunks: Blob[]; noteId: string; fileName: string }>();

async function startFull(tabId: number, streamId: string, noteId: string, fileName: string): Promise<void> {
  const constraints: ChromeTabConstraints = { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } };
  const stream = await navigator.mediaDevices.getUserMedia({ audio: constraints as unknown as MediaTrackConstraints, video: false });
  const ctx = new AudioContext();
  ctx.createMediaStreamSource(stream).connect(ctx.destination); // звук остаётся слышен
  const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
  const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 128_000 });
  const entry = { recorder, stream, ctx, chunks: [] as Blob[], noteId, fileName };
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) entry.chunks.push(e.data);
  };
  recorder.onstop = () => {
    const blob = new Blob(entry.chunks, { type: 'audio/webm' });
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
    fullRecorders.delete(tabId);
    const url = URL.createObjectURL(blob);
    emit({ type: 'podcast-recorded', tabId, noteId, url, fileName, size: blob.size });
    // Ссылка нужна, пока идёт скачивание
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
  };
  recorder.start(10_000);
  fullRecorders.set(tabId, entry);
}

chrome.runtime.onMessage.addListener((message: unknown) => {
  const cmd = message as Partial<OffscreenCommand>;
  if (cmd.target !== 'offscreen' || cmd.tabId === undefined) return false;
  if (cmd.type === 'start-recording' && cmd.streamId && cmd.chunkSeconds) {
    start(cmd.tabId, cmd.streamId, cmd.chunkSeconds).catch((error: unknown) =>
      emit({ type: 'realtime-error', tabId: cmd.tabId ?? -1, message: `Не удалось захватить звук вкладки: ${String(error)}` }),
    );
  } else if (cmd.type === 'stop-recording') {
    stop(cmd.tabId);
  } else if (cmd.type === 'start-full-recording' && cmd.streamId && cmd.noteId && cmd.fileName) {
    const { tabId, noteId } = cmd;
    startFull(tabId, cmd.streamId, noteId, cmd.fileName).catch((error: unknown) =>
      emit({ type: 'podcast-record-error', tabId, noteId, message: `Не удалось захватить звук вкладки: ${String(error)}` }),
    );
  } else if (cmd.type === 'stop-full-recording') {
    const entry = fullRecorders.get(cmd.tabId);
    if (entry && entry.recorder.state !== 'inactive') entry.recorder.stop();
  }
  return false;
});
