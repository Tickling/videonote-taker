// Настройки: транскрибация, нейросеть, общие, «Сохранить / Вернуться / Отмена».
import { ArrowLeft, BookOpen, Brain, Eye, EyeOff, FileText, Globe, Loader2, Save, Server } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { SettingsFieldError } from '@application/useCases/SaveSettingsUseCase';
import type { BackendHealth } from '@domain/ports/IBackendClient';
import { SummaryProvider, TranscriptionProvider } from '@domain/valueObjects/Providers';
import { LLM_CATALOG, providerInfo, providerLabel } from '@domain/valueObjects/LlmCatalog';
import { POPUP_TABS, selectedModel, summaryApiKey, type MainActions, type PopupTab, type UserSettings } from '@domain/valueObjects/UserSettings';
import { buildConfig } from '@infrastructure/config';
import { openGuide } from '../shared/actions';
import { Button, cx, FreeBadge, LanguageSelect, Logo, VideoTypeSelector } from '../shared/components';
import { KeyHowTo, ModelPicker, ProviderOption } from './ModelSettings';
import { HowToUse } from './HowToUse';
import { ProSection } from './ProSection';
import { goBackFromSettings } from '@infrastructure/adapters/returnTab';
import { useContainer, useSettings } from '../shared/hooks';

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
        {icon} {title}
      </h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Current({ children, free }: { children: ReactNode; free: boolean }) {
  return (
    <p className={cx('rounded-lg px-3 py-2 text-sm', free ? 'bg-emerald-50 text-emerald-800' : 'bg-orange-50 text-orange-800')}>
      Текущий: <b>{children}</b> {free ? '✅' : '💳'}
    </p>
  );
}

function Radio({ checked, onChange, title, hint }: { checked: boolean; onChange: () => void; title: string; hint?: string }) {
  return (
    <label className={cx('flex cursor-pointer gap-3 rounded-lg border p-3 transition', checked ? 'border-orange-400 bg-orange-50/60' : 'border-slate-200 hover:bg-slate-50')}>
      <input type="radio" checked={checked} onChange={onChange} className="mt-0.5 accent-orange-500" />
      <span>
        <span className="block text-sm font-medium text-slate-900">{title}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
    </label>
  );
}

function KeyInput({ label, value, onChange, placeholder, error }: { label: string; value: string; onChange: (v: string) => void; placeholder: string; error?: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">🔑 {label}</span>
      <span className="relative block">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          className={cx(
            'w-full rounded-lg border py-2 pl-3 pr-10 font-mono text-sm focus:outline-none',
            error ? 'border-red-300 focus:border-red-400' : 'border-slate-200 focus:border-orange-400',
          )}
        />
        <button type="button" onClick={() => setVisible((v) => !v)} className="absolute right-2 top-2 text-slate-400 hover:text-slate-700" aria-label={visible ? 'Скрыть ключ' : 'Показать ключ'}>
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </span>
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}

function GuideLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 text-sm font-medium text-orange-700 hover:underline">
      <BookOpen size={14} /> {children} <FileText size={12} /> PDF →
    </button>
  );
}

const MAIN_ACTION_OPTIONS: Array<{ id: MainActions; title: string; hint: string }> = [
  { id: 'summary', title: '✨ Создать конспект', hint: 'по умолчанию' },
  { id: 'podcast', title: '🎧 Создать подкаст', hint: 'только аудио: без нейросети, для любого типа видео' },
  { id: 'both', title: '✨ + 🎧 Обе кнопки', hint: 'конспект и подкаст рядом' },
];

const POPUP_TAB_OPTIONS: Array<{ id: PopupTab; title: string; hint: string }> = [
  { id: 'brief', title: '💡 Кратко', hint: 'три главные мысли — прямо в окне' },
  { id: 'summary', title: '📝 Конспект', hint: 'кнопка внизу — открывается внутри окна' },
  { id: 'transcript', title: '📜 Транскрипт', hint: 'кнопка внизу — весь текст видео' },
  { id: 'screenshots', title: '📸 Скриншоты', hint: 'кнопка внизу — кадры с таймкодами' },
];


export function SettingsScreen() {
  const { settings, loaded } = useSettings();
  const { saveSettings } = useContainer();
  const [draft, setDraft] = useState<UserSettings | null>(null);
  const [errors, setErrors] = useState<SettingsFieldError[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [health, setHealth] = useState<BackendHealth | 'checking' | 'down' | null>(null);

  useEffect(() => {
    if (loaded && draft === null) setDraft(settings);
  }, [loaded, settings, draft]);

  if (!draft) return null;
  const set = <K extends keyof UserSettings>(key: K, value: UserSettings[K]): void => {
    setDraft({ ...draft, [key]: value });
    setSaved(false);
  };
  const fieldError = (field: SettingsFieldError['field']): string | undefined => errors.find((e) => e.field === field)?.message;

  const save = async (): Promise<void> => {
    setSaving(true);
    setErrors([]);
    setWarnings([]);
    try {
      const result = await saveSettings.execute(draft);
      if (result.ok) {
        setDraft(result.settings);
        setWarnings(result.warnings);
        setSaved(true);
        setTimeout(() => setSaved(false), 4000);
      } else setErrors(result.errors);
    } finally {
      setSaving(false);
    }
  };

  const checkBackend = async (): Promise<void> => {
    setHealth('checking');
    // Проверяем адрес из черновика, не сохраняя его
    const probe = await fetch(`${draft.backendUrl.replace(/\/+$/, '')}/api/health`, { signal: AbortSignal.timeout(4000) })
      .then((r) => (r.ok ? (r.json() as Promise<BackendHealth>) : null))
      .catch(() => null);
    setHealth(probe ?? 'down');
  };

  const summaryInfo = providerInfo(draft.summaryProvider);
  const summaryKeyValue =
    draft.summaryProvider === SummaryProvider.GROQ
      ? draft.groqApiKey ?? ''
      : draft.summaryProvider === SummaryProvider.OPENAI_GPT4O
        ? draft.openaiApiKey ?? ''
        : draft.extraApiKeys[draft.summaryProvider] ?? '';
  const setSummaryKey = (value: string): void => {
    if (draft.summaryProvider === SummaryProvider.GROQ) set('groqApiKey', value);
    else if (draft.summaryProvider === SummaryProvider.OPENAI_GPT4O) set('openaiApiKey', value);
    else set('extraApiKeys', { ...draft.extraApiKeys, [draft.summaryProvider]: value });
  };
  const summaryKeyError =
    draft.summaryProvider === SummaryProvider.GROQ
      ? fieldError('groqApiKey')
      : draft.summaryProvider === SummaryProvider.OPENAI_GPT4O
        ? fieldError('openaiApiKey')
        : fieldError('extraApiKey');

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <div className="mx-auto max-w-2xl space-y-5 p-6">
        <header className="flex items-center gap-3">
          <Logo size={40} />
          <div>
            <h1 className="text-xl font-semibold text-slate-900">⚙️ Настройки VideoNote Taker</h1>
            <p className="text-sm text-slate-500">Бесплатно по умолчанию, мощно по желанию. Ключи хранятся только в этом браузере.</p>
          </div>
        </header>

        <HowToUse />

        <ProSection />

        <Section icon={<span>📝</span>} title="Транскрибация">
          <Current free={draft.transcriptionProvider !== TranscriptionProvider.OPENAI_WHISPER}>
            {draft.transcriptionProvider === TranscriptionProvider.OPENAI_WHISPER
              ? 'Автосубтитры + OpenAI Whisper (платно, если субтитров нет)'
              : draft.transcriptionProvider === TranscriptionProvider.LOCAL_WHISPER
                ? 'Автосубтитры + локальный Whisper (бесплатно)'
                : 'Автосубтитры (бесплатно)'}
          </Current>
          <div className="space-y-2">
            <Radio
              checked={draft.transcriptionProvider === TranscriptionProvider.SUBTITLES}
              onChange={() => set('transcriptionProvider', TranscriptionProvider.SUBTITLES)}
              title="Только автосубтитры (бесплатно)"
              hint={buildConfig.youtubeOnly ? 'Работает для большинства видео YouTube' : 'Работает для большинства видео YouTube, части Rutube и VK'}
            />
            <Radio
              checked={draft.transcriptionProvider === TranscriptionProvider.OPENAI_WHISPER}
              onChange={() => set('transcriptionProvider', TranscriptionProvider.OPENAI_WHISPER)}
              title="Использовать OpenAI Whisper (если субтитры недоступны)"
              hint={buildConfig.youtubeOnly ? 'Для видео без субтитров — «Запись в реальном времени» распознаёт звук. ≈ 35 ₽ за час видео' : '≈ 35 ₽ за час видео. Нужен для записи в реальном времени'}
            />
            {!buildConfig.youtubeOnly && (
              <Radio
                checked={draft.transcriptionProvider === TranscriptionProvider.LOCAL_WHISPER}
                onChange={() => set('transcriptionProvider', TranscriptionProvider.LOCAL_WHISPER)}
                title="Локальный Whisper (для продвинутых)"
                hint="Бесплатно, распознаёт на вашем компьютере. Нужен whisper.cpp рядом с сервером"
              />
            )}
          </div>
          {draft.transcriptionProvider === TranscriptionProvider.OPENAI_WHISPER && (
            <KeyInput label="API-ключ OpenAI" value={draft.openaiApiKey ?? ''} onChange={(v) => set('openaiApiKey', v)} placeholder="sk-..." {...(fieldError('openaiApiKey') ? { error: fieldError('openaiApiKey') } : {})} />
          )}
          <div className="flex flex-col gap-1">
            <GuideLink onClick={() => openGuide('openai')}>Как получить ключ OpenAI?</GuideLink>
            {!buildConfig.youtubeOnly && <GuideLink onClick={() => openGuide('local-whisper')}>Как настроить локальный Whisper?</GuideLink>}
          </div>
        </Section>

        <Section icon={<Brain size={18} className="text-orange-500" />} title="Нейросеть для конспекта">
          <Current free={summaryInfo.free}>{providerLabel(draft.summaryProvider, selectedModel(draft) ?? undefined)}</Current>
          <p className="text-xs text-slate-500">
            Отмеченные <FreeBadge /> работают бессрочно и без карты, нужен только бесплатный ключ (инструкция появится под выбранным).
            У каждого провайдера указано, сколько он бесплатен и когда обновляется лимит. Можно добавить несколько бесплатных ключей:
            если у одного кончится лимит, конспект продолжит следующий — с места остановки.
          </p>
          <div className="space-y-2">
            {LLM_CATALOG.map((info) => (
              <ProviderOption key={info.id} info={info} checked={draft.summaryProvider === info.id} hasKey={summaryApiKey(draft, info.id) !== null} onChange={() => set('summaryProvider', info.id)} />
            ))}
          </div>

          <ModelPicker
            info={summaryInfo}
            value={draft.summaryModels[draft.summaryProvider] ?? ''}
            onChange={(model) => set('summaryModels', { ...draft.summaryModels, [draft.summaryProvider]: model })}
          />

          <KeyInput
            label={`API-ключ ${summaryInfo.name}${summaryInfo.free ? ' (бесплатный)' : ''}`}
            value={summaryKeyValue}
            onChange={setSummaryKey}
            placeholder={summaryInfo.keyPlaceholder}
            {...(summaryKeyError ? { error: summaryKeyError } : {})}
          />
          <KeyHowTo info={summaryInfo} />
          {draft.summaryProvider === SummaryProvider.GROQ && <GuideLink onClick={() => openGuide('groq')}>Подробная инструкция для Groq</GuideLink>}
          {draft.summaryProvider === SummaryProvider.OPENAI_GPT4O && <GuideLink onClick={() => openGuide('openai')}>Подробная инструкция для OpenAI</GuideLink>}
        </Section>

        <Section icon={<Globe size={18} className="text-orange-500" />} title="Общие">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">Язык конспекта по умолчанию</span>
            <LanguageSelect value={draft.defaultLanguage} onChange={(v) => set('defaultLanguage', v)} className="w-full" />
          </label>
          <div data-testid="popup-tabs">
            <span className="mb-1 block text-sm font-medium text-slate-700">Что показывать внизу окна расширения</span>
            <span className="mb-1.5 block text-xs text-slate-500">Полный конспект всегда есть в Word/Markdown и на боковой панели YouTube.</span>
            <div className="grid grid-cols-2 gap-1.5">
              {POPUP_TAB_OPTIONS.map((o) => {
                const checked = draft.popupTabs.includes(o.id);
                return (
                  <label key={o.id} className={cx('flex cursor-pointer gap-2 rounded-lg border p-2 text-sm', checked ? 'border-orange-400 bg-orange-50/60' : 'border-slate-200 hover:bg-slate-50')}>
                    <input
                      type="checkbox"
                      checked={checked}
                      className="mt-0.5 accent-orange-500"
                      onChange={() => {
                        const next = checked ? draft.popupTabs.filter((t) => t !== o.id) : POPUP_TABS.filter((t) => t === o.id || draft.popupTabs.includes(t));
                        if (next.length > 0) set('popupTabs', next);
                      }}
                    />
                    <span>
                      <span className="block font-medium text-slate-800">{o.title}</span>
                      <span className="block text-xs text-slate-500">{o.hint}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
          <div>
            <span className="mb-1 block text-sm font-medium text-slate-700">Главные кнопки в окне расширения</span>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" data-testid="main-actions">
              {MAIN_ACTION_OPTIONS.map((o) => (
                <label
                  key={o.id}
                  className={cx('flex cursor-pointer gap-2 rounded-lg border p-2 text-sm', draft.mainActions === o.id ? 'border-orange-400 bg-orange-50/60' : 'border-slate-200 hover:bg-slate-50')}
                >
                  <input type="radio" name="main-actions" checked={draft.mainActions === o.id} onChange={() => set('mainActions', o.id)} className="mt-0.5 accent-orange-500" />
                  <span>
                    <span className="block font-medium text-slate-800">{o.title}</span>
                    <span className="block text-xs text-slate-500">{o.hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <span className="mt-1.5 block text-xs text-slate-500">
              🎧 Подкаст — вся аудиодорожка видео одним MP3-файлом в «Загрузки». Быстро — через сервер VideoNote; без сервера можно записать звук вкладки в реальном времени.
            </span>
          </div>
          <div>
            <span className="mb-1 block text-sm font-medium text-slate-700">Тип видео по умолчанию</span>
            <VideoTypeSelector value={draft.defaultVideoType} onChange={(v) => set('defaultVideoType', v)} />
          </div>
          {!buildConfig.youtubeOnly && (
          <label className="block">
            <span className="mb-1 flex items-center gap-1.5 text-sm font-medium text-slate-700">
              <Server size={14} /> Адрес сервера VideoNote
            </span>
            <span className="mb-1.5 block text-xs text-slate-500">Нужен для Rutube, VK Видео и Whisper. Видео YouTube обрабатываются прямо в браузере.</span>
            <span className="flex gap-2">
              <input
                value={draft.backendUrl}
                onChange={(e) => set('backendUrl', e.target.value)}
                className={cx('flex-1 rounded-lg border px-3 py-2 font-mono text-sm focus:outline-none', fieldError('backendUrl') ? 'border-red-300' : 'border-slate-200 focus:border-orange-400')}
              />
              <Button onClick={() => void checkBackend()}>{health === 'checking' ? <Loader2 size={14} className="animate-spin" /> : 'Проверить'}</Button>
            </span>
            {fieldError('backendUrl') && <span className="mt-1 block text-xs text-red-600">{fieldError('backendUrl')}</span>}
            {health === 'down' && <span className="mt-1 block text-xs text-red-600">❌ Сервер не отвечает. Запустите start-backend из папки программы.</span>}
            {health && typeof health === 'object' && (
              <span className="mt-1 block text-xs text-emerald-700">
                ✅ Сервер работает · yt-dlp {health.ytDlp ? '✅' : '❌ не найден'} · ffmpeg {health.ffmpeg ? '✅' : '⚠️ нет (нужен для Whisper)'}
                {health.localWhisper ? ' · локальный Whisper ✅' : ''}
              </span>
            )}
          </label>
          )}
        </Section>
      </div>

      <footer className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center gap-3 p-4">
          <Button variant="primary" onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} {saving ? 'Проверяем ключи…' : 'Сохранить'}
          </Button>
          {saved && (
            <Button onClick={() => void goBackFromSettings(true)}>
              <ArrowLeft size={16} /> Вернуться к видео
            </Button>
          )}
          <Button
            title="Не сохранять изменения и вернуться на вкладку, с которой открыли настройки"
            onClick={() => {
              setDraft(settings);
              setErrors([]);
              setWarnings([]);
              void goBackFromSettings(false);
            }}
          >
            Отмена
          </Button>
          <div className="flex-1 text-sm">
            {saved && (
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-emerald-700">Настройки сохранены ✅</span>
                <span className="text-xs text-slate-500">Эту вкладку можно закрыть — расширение открывается значком на панели.</span>
              </span>
            )}
            {errors.length > 0 && <span className="text-red-600">Исправьте ошибки выше</span>}
            {warnings.map((w) => (
              <span key={w} className="block text-amber-700">
                ⚠️ {w}
              </span>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
}
