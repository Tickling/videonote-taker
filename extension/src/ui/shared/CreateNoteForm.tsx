// Блок создания: тип, язык, кнопки, статус задачи и подкаста. Для продукта: общий для окна и панели.
import { FolderOpen, Headphones, Loader2, Mic, Sparkles, Square } from 'lucide-react';
import type { MainActions } from '@domain/valueObjects/UserSettings';
import type { VideoType } from '@domain/valueObjects/VideoType';
import type { VideoNote } from '@domain/entities/VideoNote';
import { promptChars } from '@application/services/SummaryEstimate';
import type { PodcastState, RealtimeState, TaskState } from '@infrastructure/messaging/messages';
import { Button, cx, ErrorBanner, LanguageSelect, ProgressBar, VideoTypeSelector } from './components';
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
  /** Какие главные кнопки показывать: конспект, подкаст или обе */
  mainActions?: MainActions;
  /** locked — подкаст в Pro, а Pro не активен: на кнопке значок «Pro», нажатие открывает тарифы */
  podcast?: { state: PodcastState | null; onCreate: () => void; locked?: boolean };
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
  const actions: MainActions = p.podcast ? (p.mainActions ?? 'summary') : 'summary';
  const showSummary = actions !== 'podcast';
  const podcastBusy = p.podcast?.state?.status === 'running' || p.podcast?.state?.status === 'recording';
  // Выделена та кнопка, чья работа идёт сейчас; в покое — конспект (действие по умолчанию)
  const highlight: 'summary' | 'podcast' = actions === 'podcast' || (podcastBusy && !running) ? 'podcast' : 'summary';
  const onPodcast = p.podcast?.onCreate;
  const podcastButton = p.podcast && (
    <Button
      data-testid="create-podcast"
      variant={highlight === 'podcast' ? 'primary' : 'secondary'}
      className={cx('flex-1', podcastBusy && 'cursor-wait')}
      onClick={() => {
        if (!podcastBusy) onPodcast?.();
      }}
      disabled={!p.canCreate}
      title="Вся аудиодорожка видео одним файлом — слушать как подкаст. Не зависит от типа видео и нейросети"
    >
      {podcastBusy ? <Loader2 size={16} className="animate-spin" /> : <Headphones size={16} />} {actions === 'both' ? (podcastBusy ? 'Подкаст…' : 'Подкаст') : podcastBusy ? 'Делаем подкаст…' : 'Создать подкаст'}
      {p.podcast.locked && !podcastBusy && (
        <span className="rounded bg-amber-400 px-1 py-px text-[9px] font-bold uppercase leading-none text-amber-950" data-testid="pro-badge">
          Pro
        </span>
      )}
    </Button>
  );
  return (
    <div className="space-y-3">
      {/* Тип видео нужен только конспекту: пока делается подкаст, иконки скрыты */}
      {showSummary && !(podcastBusy && !running) && <VideoTypeSelector value={p.videoType} onChange={p.onVideoTypeChange} {...(p.compact ? { compact: true } : {})} />}
      <div className="flex gap-2">
        {showSummary && <LanguageSelect value={p.language} onChange={p.onLanguageChange} className={actions === 'both' ? 'w-24' : 'w-32'} />}
        {showSummary && (
          <Button
            variant={highlight === 'summary' ? 'primary' : 'secondary'}
            className={cx('flex-1', running && 'cursor-wait')}
            onClick={() => {
              if (!running) p.onCreate();
            }}
            disabled={!p.canCreate}
          >
            {running ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}{' '}
            {actions === 'both' ? (running ? 'Конспект…' : 'Конспект') : running ? 'Пишем конспект…' : p.hasNote ? 'Обновить конспект' : 'Создать конспект'}
          </Button>
        )}
        {actions !== 'summary' && podcastButton}
      </div>
      {showSummary && <ModelQuickSwitch {...(p.transcriptChars ? { transcriptChars: p.transcriptChars } : {})} {...(p.durationSec ? { durationSec: p.durationSec } : {})} />}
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

/** Статус подкаста: прогресс, запись звука, готовый файл или ошибка с вариантами. */
export function PodcastStatus({ state, onRetry, onRecord, onStop, onDownloadAgain }: { state: PodcastState | null; onRetry: () => void; onRecord?: () => void; onStop: () => void; onDownloadAgain: () => void }) {
  if (!state) return null;
  if (state.status === 'running' || state.status === 'recording') {
    return (
      <div className="space-y-1.5" data-testid="podcast-status">
        <ProgressBar
          progress={state.progress}
          stage={`🎧 ${state.stage}`}
          {...(state.etaSeconds !== undefined ? { etaSeconds: state.etaSeconds, etaAt: state.updatedAt } : {})}
        />
        {state.status === 'recording' && (
          <div className="flex items-center gap-2">
            <p className="flex-1 text-[11px] leading-snug text-slate-500">Не перематывайте и не закрывайте вкладку с видео. Запись остановится сама в конце.</p>
            <Button size="sm" variant="danger" onClick={onStop}>
              <Square size={12} /> Остановить и сохранить
            </Button>
          </div>
        )}
      </div>
    );
  }
  if (state.status === 'completed') {
    return (
      <div className="space-y-1.5 rounded-lg bg-emerald-50 px-2.5 py-2 text-xs text-emerald-900" data-testid="podcast-status">
        <p>
          🎧 <b>Подкаст сохранён</b> в «Загрузки»
        </p>
        <p className="truncate font-medium" title={state.fileName}>
          {state.fileName}
        </p>
        <div className="flex gap-1.5">
          {state.downloadId !== undefined && (
            <Button size="sm" onClick={() => chrome.downloads.show(state.downloadId!)}>
              <FolderOpen size={12} /> Показать в папке
            </Button>
          )}
          {state.method !== 'recording' && (
            <Button size="sm" variant="ghost" onClick={onDownloadAgain}>
              Скачать ещё раз
            </Button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-1.5" data-testid="podcast-status">
      {/* Кнопка — над текстом ошибки, чтобы была видна без прокрутки */}
      {state.canRecord && onRecord && (
        <Button className="w-full" variant="primary" onClick={onRecord} data-testid="podcast-record">
          <Mic size={14} /> Записать звук вкладки
        </Button>
      )}
      {state.error && <ErrorBanner error={state.error} onRetry={onRetry} />}
    </div>
  );
}
