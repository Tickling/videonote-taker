import { Mic, Sparkles, Square } from 'lucide-react';
import type { VideoType } from '@domain/valueObjects/VideoType';
import type { VideoNote } from '@domain/entities/VideoNote';
import { promptChars } from '@application/services/SummaryEstimate';
import type { RealtimeState, TaskState } from '@infrastructure/messaging/messages';
import { Button, ErrorBanner, LanguageSelect, ProgressBar, VideoTypeSelector } from './components';
import { ModelQuickSwitch } from './ModelQuickSwitch';

interface Props {
  videoType: VideoType;
  onVideoTypeChange: (v: VideoType) => void;
  language: string;
  onLanguageChange: (v: string) => void;
  onCreate: () => void;
  canCreate: boolean;
  hasNote: boolean;
  task: TaskState | null;
  startError: { code: string; message: string } | null;
  realtime?: { state: RealtimeState | null; onStart: () => void; onStop: () => void; available: boolean };
  compact?: boolean;
  /** Прогресс и ошибки показываются снаружи (в окне расширения — внизу, на виду) */
  statusOutside?: boolean;
  /** Длина транскрипта (символов) и видео — для оценки «что быстрее» */
  transcriptChars?: number;
  durationSec?: number;
}

/** Подсказки для оценки времени: длина транскрипта заметки, если он уже есть. */
export function transcriptHints(note: VideoNote | null): { transcriptChars?: number; durationSec?: number } {
  if (!note || note.transcript.segments.length === 0) return {};
  return { transcriptChars: promptChars(note.transcript), ...(note.transcript.totalDuration ? { durationSec: note.transcript.totalDuration } : {}) };
}

/** Общий блок: тип видео, язык, «Создать конспект», прогресс и ошибки. */
export function CreateNoteForm(p: Props) {
  const running = p.task?.status === 'running';
  const recording = p.realtime?.state?.status === 'recording';
  return (
    <div className="space-y-3">
      <VideoTypeSelector value={p.videoType} onChange={p.onVideoTypeChange} {...(p.compact ? { compact: true } : {})} />
      <div className="flex gap-2">
        <LanguageSelect value={p.language} onChange={p.onLanguageChange} className="w-32" />
        <Button variant="primary" className="flex-1" onClick={p.onCreate} disabled={!p.canCreate || running}>
          <Sparkles size={16} /> {p.hasNote ? 'Обновить конспект' : 'Создать конспект'}
        </Button>
      </div>
      <ModelQuickSwitch {...(p.transcriptChars ? { transcriptChars: p.transcriptChars } : {})} {...(p.durationSec ? { durationSec: p.durationSec } : {})} />
      {p.realtime?.available && (
        <Button
          className="w-full"
          variant={recording ? 'danger' : 'secondary'}
          onClick={recording ? p.realtime.onStop : p.realtime.onStart}
          title="Транскрибация звука вкладки в реальном времени через Whisper"
        >
          {recording ? (
            <>
              <Square size={14} /> Остановить запись · {p.realtime.state?.chunks ?? 0} фрагм.
            </>
          ) : (
            <>
              <Mic size={14} /> Запись в реальном времени (Whisper)
            </>
          )}
        </Button>
      )}
      {recording && (
        <p className="flex items-center gap-2 text-xs text-red-600">
          <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" /> Идёт запись — текст появляется на вкладке «Транскрипт» каждые ~15 сек.
        </p>
      )}
      {p.realtime?.state?.error && <ErrorBanner error={{ code: 'REALTIME', message: p.realtime.state.error }} />}
      {!p.statusOutside && <TaskStatus task={p.task} startError={p.startError} onRetry={p.onCreate} />}
    </div>
  );
}

/** Прогресс, переключение нейросети, ошибки и предупреждения задачи. */
export function TaskStatus({ task, startError, onRetry }: { task: TaskState | null; startError: { code: string; message: string } | null; onRetry: () => void }) {
  const running = task?.status === 'running';
  const error = startError ?? (task?.status === 'failed' ? task.error ?? null : null);
  if (!running && !error && !task?.warning && !task?.notice) return null;
  return (
    <div className="space-y-2" data-testid="task-status">
      {running && task && <ProgressBar progress={task.progress} stage={task.stage} {...(task.etaSeconds !== undefined ? { etaSeconds: task.etaSeconds, etaAt: task.updatedAt } : {})} />}
      {task?.notice && task.status !== 'failed' && (
        <p className="flex gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] leading-snug text-amber-800" data-testid="provider-switch">
          <span aria-hidden>🔀</span>
          <span>{task.notice}</span>
        </p>
      )}
      {error && <ErrorBanner error={error} onRetry={onRetry} />}
      {task?.status === 'completed' && task.warning && <ErrorBanner tone="warning" error={task.warning} />}
    </div>
  );
}
