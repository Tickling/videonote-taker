// Окно расширения: источник, тип, язык, кнопки «Конспект»/«Подкаст» (значок Pro), нейросеть, прогресс внизу,
// история. Для продукта: главная форма.
import { ArrowLeft, Camera, FileText, FolderOpen, Link2, Pencil, ScrollText, Search, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { VideoNote } from '@domain/entities/VideoNote';
import { VIDEO_PLATFORMS, VideoPlatform } from '@domain/valueObjects/VideoPlatform';
import { buildConfig } from '@infrastructure/config';
import { VIDEO_TYPES, type VideoType } from '@domain/valueObjects/VideoType';
import { VideoUrl } from '@domain/valueObjects/VideoUrl';
import { hasAnySummaryKey } from '@domain/valueObjects/UserSettings';
import { PLATFORM_LABELS, VIDEO_TYPE_LABELS } from '@infrastructure/exporters/labels';
import { sendToBackground, type RealtimeState } from '@infrastructure/messaging/messages';
import { openProSettings, startCreateNote, startSummary } from '../shared/actions';
import { Button, cx, GroqOnboarding, Header } from '../shared/components';
import { CreateNoteForm, PodcastStatus, TaskStatus, transcriptHints } from '../shared/CreateNoteForm';
import { useContainer, useNote, useNotesList, usePodcast, useProStatus, useRealtime, useSettings, useTask } from '../shared/hooks';
import { isProActive } from '@domain/valueObjects/License';
import { BriefPanel, ExportBar, NoteMeta, NoteView, type NoteTab } from '../shared/NoteView';

type Screen = 'new' | 'history';

/** В сборке «только YouTube» ссылки Rutube/VK не принимаются. */
function isAllowed(url: VideoUrl): boolean {
  return !buildConfig.youtubeOnly || url.getPlatform() === VideoPlatform.YOUTUBE;
}

function errorPayload(error: unknown): { code: string; message: string } {
  const e = error as Error & { code?: string };
  return { code: e.code ?? 'UNKNOWN', message: e.message };
}

const SECTIONS: Array<{ id: Exclude<NoteTab, 'brief'>; label: string; icon: typeof FileText }> = [
  { id: 'summary', label: 'Конспект', icon: FileText },
  { id: 'transcript', label: 'Транскрипт', icon: ScrollText },
  { id: 'screenshots', label: 'Скриншоты', icon: Camera },
];

/** Источник видео: если окно открыто на видео — компактная плашка вместо поля ссылки. */
function SourceRow({ url, videoUrl, invalid, fromTab, title, onChange }: { url: string; videoUrl: VideoUrl | null; invalid: string | null; fromTab: boolean; title?: string; onChange: (url: string) => void }) {
  const [editing, setEditing] = useState(false);
  if (fromTab && videoUrl && !editing) {
    return (
      <div className="flex items-center gap-2 text-xs" data-testid="source-row">
        <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">✓ {PLATFORM_LABELS[videoUrl.getPlatform()]}</span>
        <span className="min-w-0 flex-1 truncate text-slate-500" title={url}>
          {title ?? url}
        </span>
        <button type="button" onClick={() => setEditing(true)} title="Другая ссылка" className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          <Pencil size={12} />
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-1">
    <label className="relative block">
      <Link2 size={14} className="absolute left-2.5 top-2 text-slate-400" />
      <input
        value={url}
        onChange={(e) => onChange(e.target.value)}
        placeholder={buildConfig.youtubeOnly ? 'Ссылка на видео YouTube' : 'Ссылка на YouTube, Rutube или VK Видео'}
        className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-24 text-xs focus:border-orange-400 focus:outline-none"
      />
      {url && (
        <span className={cx('absolute right-2 top-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium', videoUrl ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600')}>
          {videoUrl ? `✓ ${PLATFORM_LABELS[videoUrl.getPlatform()]}` : invalid}
        </span>
      )}
    </label>
    {title && videoUrl && <p className="truncate px-1 text-xs font-medium text-slate-700" title={title}>{title}</p>}
    </div>
  );
}

function NewNoteScreen() {
  const { settings, loaded } = useSettings();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState<string | undefined>();
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [videoType, setVideoType] = useState<VideoType | null>(null);
  const [language, setLanguage] = useState<string | null>(null);
  const [startError, setStartError] = useState<{ code: string; message: string } | null>(null);
  const [section, setSection] = useState<NoteTab | null>(null);

  // Ссылка из активной вкладки, если это видео
  useEffect(() => {
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      const tabVideo = tab?.url ? VideoUrl.tryCreate(tab.url) : null;
      if (tab?.url && tabVideo && isAllowed(tabVideo)) {
        setUrl(tab.url);
        setTitle(tab.title?.replace(/^\(\d+\)\s*/, '').replace(/\s*[-|—]\s*(YouTube|RUTUBE|VK.*)$/i, ''));
        setActiveTabId(tab.id ?? null);
      }
    });
  }, []);

  const parsedUrl = useMemo(() => VideoUrl.tryCreate(url), [url]);
  const videoUrl = parsedUrl && isAllowed(parsedUrl) ? parsedUrl : null;
  const noteId = videoUrl?.getKey() ?? null;
  const { note } = useNote(noteId);
  const task = useTask(noteId);
  const podcast = usePodcast(noteId);
  const realtimeState: RealtimeState | null = useRealtime(activeTabId);
  const isActiveTabVideo = activeTabId !== null && videoUrl !== null;

  const vt = videoType ?? note?.videoType ?? settings.defaultVideoType;
  const lang = language ?? note?.language ?? settings.defaultLanguage;

  const create = (): void => {
    if (!videoUrl) return;
    setStartError(null);
    startCreateNote({ url: videoUrl.value, language: lang, videoType: vt, ...(title ? { title } : {}) }).catch((e: unknown) => setStartError(errorPayload(e)));
  };
  const proStatus = useProStatus();
  const proLocked = proStatus !== null && !isProActive(proStatus);
  const createPodcast = (): void => {
    if (!videoUrl) return;
    setStartError(null);
    sendToBackground({ type: 'create-podcast', url: videoUrl.value, ...(title ? { title } : {}), ...(isActiveTabVideo && activeTabId !== null ? { tabId: activeTabId } : {}) }).catch(
      (e: unknown) => setStartError(errorPayload(e)),
    );
  };
  const recordPodcast = (): void => {
    if (!videoUrl || activeTabId === null) return;
    setStartError(null);
    sendToBackground({ type: 'podcast-record-start', tabId: activeTabId, url: videoUrl.value, ...(title ? { title } : {}) }).catch((e: unknown) => setStartError(errorPayload(e)));
  };
  const regenerate = (type: VideoType): void => {
    if (!note) return;
    setStartError(null);
    setVideoType(type);
    startSummary({ noteId: note.id, videoType: type, language: lang }).catch((e: unknown) => setStartError(errorPayload(e)));
  };

  if (!loaded) return null;
  const hasContent = note !== null && (note.transcript.segments.length > 0 || note.summary !== undefined || note.screenshots.length > 0);

  // Раздел заметки открыт внутри окна — со стрелкой назад
  if (section && note && hasContent) {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="note-section">
        <div className="flex items-center gap-1 border-b border-slate-100 px-2 py-1.5">
          <Button size="sm" variant="ghost" onClick={() => setSection(null)}>
            <ArrowLeft size={14} /> Назад
          </Button>
          <p className="min-w-0 flex-1 truncate text-xs font-medium text-slate-600" title={note.title}>
            {note.title}
          </p>
        </div>
        <NoteView
          note={note}
          only={['summary', 'transcript', 'screenshots']}
          tab={section}
          onTabChange={setSection}
          summaryBusy={task?.status === 'running'}
          onGenerateSummary={regenerate}
        />
      </div>
    );
  }

  const sections = SECTIONS.filter((s) => settings.popupTabs.includes(s.id));
  const counts: Partial<Record<NoteTab, number>> = note ? { transcript: note.transcript.segments.length, screenshots: note.screenshots.length } : {};
  const showBrief = settings.popupTabs.includes('brief') && note?.summary !== undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {!hasAnySummaryKey(settings) && <GroqOnboarding />}
        <SourceRow
          url={url}
          videoUrl={videoUrl}
          invalid={parsedUrl ? 'пока только YouTube' : 'не поддерживается'}
          fromTab={isActiveTabVideo}
          {...((note?.title ?? title) ? { title: note?.title ?? title } : {})}
          onChange={(value) => {
            setUrl(value);
            setTitle(undefined);
            setActiveTabId(null);
          }}
        />
        <CreateNoteForm
          {...transcriptHints(note)}
          compact
          statusOutside
          mainActions={settings.mainActions}
          podcast={{ state: podcast, onCreate: proLocked ? openProSettings : createPodcast, locked: proLocked }}
          videoType={vt}
          onVideoTypeChange={setVideoType}
          language={lang}
          onLanguageChange={setLanguage}
          onCreate={create}
          canCreate={videoUrl !== null}
          hasNote={note !== null && note.transcript.segments.length > 0}
          task={task}
          startError={startError}
          realtime={{
            available: isActiveTabVideo,
            state: realtimeState,
            onStart: () => {
              if (activeTabId === null || !videoUrl) return;
              setStartError(null);
              sendToBackground({ type: 'realtime-start', tabId: activeTabId, pageUrl: videoUrl.value, title: title ?? '', language: lang, videoType: vt }).catch(
                (e: unknown) => setStartError(errorPayload(e)),
              );
            },
            onStop: () => {
              if (activeTabId !== null) void sendToBackground({ type: 'realtime-stop', tabId: activeTabId });
            },
          }}
        />
        {showBrief && note && (
          <div className="-mx-4 border-t border-slate-100">
            <BriefPanel note={note} />
          </div>
        )}
      </div>
      {/* Нижняя панель: процесс — на виду, разделы заметки и выгрузка */}
      <div className="shrink-0 border-t border-slate-200 bg-white">
        <div className="max-h-48 overflow-y-auto bg-orange-50/50 px-4 py-2.5 empty:hidden">
          <TaskStatus task={task} startError={startError} onRetry={create} />
          {podcast && (
            <div className={cx(task && (task.status === 'running' || task.error || task.warning || task.notice) ? 'mt-2' : '')}>
              <PodcastStatus
                state={podcast}
                onRetry={podcast.method === 'recording' ? recordPodcast : createPodcast}
                {...(isActiveTabVideo ? { onRecord: recordPodcast } : {})}
                onStop={() => {
                  if (podcast.tabId !== undefined) void sendToBackground({ type: 'podcast-record-stop', tabId: podcast.tabId });
                }}
                onDownloadAgain={() => void sendToBackground({ type: 'podcast-download-again', noteId: podcast.noteId })}
              />
            </div>
          )}
        </div>
        {hasContent && note && sections.length > 0 && (
          <div className={cx('grid gap-1.5 border-t border-slate-100 px-4 py-2', sections.length === 1 ? 'grid-cols-1' : sections.length === 2 ? 'grid-cols-2' : 'grid-cols-3')} data-testid="note-sections">
            {sections.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSection(s.id)}
                className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-1 py-1.5 text-xs font-medium text-slate-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700"
              >
                <s.icon size={13} /> {s.label}
                {counts[s.id] ? <span className="rounded-full bg-slate-100 px-1 text-[10px] text-slate-500">{counts[s.id]}</span> : null}
              </button>
            ))}
          </div>
        )}
        {hasContent && note && <ExportBar note={note} />}
      </div>
    </div>
  );
}

function HistoryScreen() {
  const { notes } = useNotesList();
  const { deleteNote } = useContainer();
  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState<VideoPlatform | ''>('');
  const [type, setType] = useState<VideoType | ''>('');
  const [selected, setSelected] = useState<string | null>(null);
  const { note: selectedNote } = useNote(selected);
  const task = useTask(selected);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter(
      (n: VideoNote) =>
        (!platform || n.platform === platform) &&
        (!type || n.videoType === type) &&
        (!q || n.title.toLowerCase().includes(q) || (n.summary?.shortResume.toLowerCase().includes(q) ?? false)),
    );
  }, [notes, query, platform, type]);

  if (selected && selectedNote) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 px-3 pt-2">
          <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
            <ArrowLeft size={14} /> Назад
          </Button>
          <p className="flex-1 truncate text-sm font-semibold" title={selectedNote.title}>
            {selectedNote.title}
          </p>
        </div>
        <div className="px-4 pb-1">
          <NoteMeta note={selectedNote} />
        </div>
        <NoteView
          note={selectedNote}
          summaryBusy={task?.status === 'running'}
          onGenerateSummary={(t) => void startSummary({ noteId: selectedNote.id, videoType: t })}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 p-3">
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по названию и конспекту"
            className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-2 text-sm focus:border-orange-400 focus:outline-none"
          />
        </div>
        <div className="flex gap-2">
          {!buildConfig.youtubeOnly && (
            <select value={platform} onChange={(e) => setPlatform(e.target.value as VideoPlatform | '')} className="flex-1 rounded-lg border border-slate-200 px-2 py-1 text-xs" aria-label="Платформа">
              <option value="">Все платформы</option>
              {VIDEO_PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {PLATFORM_LABELS[p]}
                </option>
              ))}
            </select>
          )}
          <select value={type} onChange={(e) => setType(e.target.value as VideoType | '')} className="flex-1 rounded-lg border border-slate-200 px-2 py-1 text-xs" aria-label="Тип видео">
            <option value="">Все типы</option>
            {VIDEO_TYPES.map((t) => (
              <option key={t} value={t}>
                {VIDEO_TYPE_LABELS[t].emoji} {VIDEO_TYPE_LABELS[t].label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
        {filtered.length === 0 && <li className="p-6 text-center text-sm text-slate-500">{notes.length ? 'Ничего не найдено' : 'Здесь появятся ваши конспекты'}</li>}
        {filtered.map((n) => (
          <li key={n.id} className="group flex items-center gap-2 px-4 py-2.5 hover:bg-slate-50">
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSelected(n.id)}>
              <p className="truncate text-sm font-medium text-slate-900">{n.title}</p>
              <div className="mt-0.5 flex items-center gap-2">
                <NoteMeta note={n} />
                {n.summary ? <span className="text-[11px] text-emerald-600">✓ конспект</span> : <span className="text-[11px] text-slate-400">только транскрипт</span>}
              </div>
            </button>
            <button
              type="button"
              title="Удалить"
              className="text-slate-300 opacity-0 transition hover:text-red-600 group-hover:opacity-100"
              onClick={() => {
                if (confirm(`Удалить конспект «${n.title}»?`)) void deleteNote.execute(n.id);
              }}
            >
              <Trash2 size={16} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Popup() {
  const [screen, setScreen] = useState<Screen>('new');
  const nav: Array<{ id: Screen; label: string; icon: typeof Sparkles }> = [
    { id: 'new', label: 'Новый конспект', icon: Sparkles },
    { id: 'history', label: 'История', icon: FolderOpen },
  ];
  return (
    <div className="flex h-[590px] w-[400px] flex-col overflow-hidden bg-white">
      <Header />
      {screen === 'new' ? <NewNoteScreen /> : <HistoryScreen />}
      <nav className="grid shrink-0 grid-cols-2 border-t border-slate-200 bg-slate-50" role="tablist" aria-label="Разделы">
        {nav.map((n) => (
          <button
            key={n.id}
            type="button"
            role="tab"
            aria-selected={screen === n.id}
            onClick={() => setScreen(n.id)}
            className={cx(
              'flex items-center justify-center gap-1.5 border-t-2 py-2 text-xs font-medium transition',
              screen === n.id ? 'border-orange-500 bg-white text-orange-700' : 'border-transparent text-slate-500 hover:text-slate-800',
            )}
          >
            <n.icon size={14} /> {n.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
