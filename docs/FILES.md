# За что отвечает каждый файл

Проект состоит из трёх частей (npm workspaces):

- **`extension/`** — расширение Chrome (Manifest V3, React + Tailwind, сборка Vite). Делает всё основное: субтитры, конспект, скриншоты, выгрузку.
- **`backend/`** — необязательный локальный сервер (Fastify). Нужен для Rutube/VK, Whisper по ссылке и локального whisper.cpp.
- **`shared/`** — общий код расширения и сервера: промпты, алгоритм конспекта, разбор ответа нейросети.

Расширение устроено по слоям («гексагональная архитектура»): `domain` (правила и интерфейсы, без Chrome и сети) → `application` (сценарии) → `infrastructure` (Chrome, сеть, файлы) → `ui` (экраны). Тесты лежат рядом с кодом (`*.test.ts`) и в списке не перечислены.

## Корень

| Файл | За что отвечает |
|---|---|
| `package.json` | Workspaces и общие команды: `npm test`, `npm run typecheck`, `npm run build`, `npm run e2e` |
| `tsconfig.base.json` | Общие настройки TypeScript для всех частей |
| `README.md` | Описание, установка, бесплатные нейросети, архитектура |
| `CHANGELOG.md` | Что менялось от версии к версии |
| `scripts/license.mjs` | Выдача ключей Pro (у автора): `node license.mjs year "Имя"`, `owner`, `check`, `keygen`. Секретный ключ — в `license-private-key.pem` рядом, в git не попадает |
| `PRIVACY.md` | Политика конфиденциальности (для Chrome Web Store) |
| `.editorconfig`, `.gitattributes`, `.gitignore`, `.dockerignore`, `.nvmrc` | Оформление кода, git, Docker, версия Node |

## `shared/src` — общий движок конспекта

| Файл | За что отвечает |
|---|---|
| `summarize.ts` | Главный алгоритм: делит транскрипт на части, пишет их параллельно, объединяет деревом, считает процент и оставшееся время. При «Авто» тип видео определяется параллельно с частями |
| `detectType.ts` | Автоопределение типа видео по названию и трём фрагментам транскрипта; запасной вариант — по ключевым словам |
| `prompts.ts` | Тексты запросов к нейросети для каждого типа видео, для частей и для объединения |
| `summaryContract.ts` | Формат ответа нейросети (JSON) и его разбор с починкой битых ответов |
| `summaryLayout.ts` | Какие разделы и в каком порядке у конспекта каждого типа — одинаково для экрана, Word и Markdown |
| `summaryMarkdown.ts` | Конспект → Markdown |
| `modelRouter.ts` | Распределение запросов по моделям с учётом лимитов: при ответе 429 модель «отдыхает», запрос уходит в другую |
| `modelSelection.ts` | Какие модели провайдера подходят для текста (без голосовых, картиночных и т. п.), какие параметры им передавать |
| `timecode.ts` | Разбор и форматирование таймкодов `ММ:СС` |
| `videoUrl.ts` | Разбор ссылок YouTube / Rutube / VK Видео |

## `extension/src` — расширение

### Корень и сборка

| Файл | За что отвечает |
|---|---|
| `manifest.json` | Манифест Chrome: версия, права, горячая клавиша скриншота `Ctrl+Shift+S` |
| `vite-env.d.ts` | Типы переменных окружения сборки |
| `../vite.config.ts` | Сборка; варианты «полная», «для магазина», «e2e» |
| `../tailwind.config.js`, `../postcss.config.js` | Стили |
| `../vitest.config.ts`, `../tsconfig*.json` | Тесты и TypeScript |
| `../scripts/build-guides.mjs`, `../scripts/guides-content.mjs` | PDF-инструкции «как получить ключ» (текст и генерация) |

### `domain/` — правила и интерфейсы

| Файл | За что отвечает |
|---|---|
| `entities/VideoNote.ts` | Заметка о видео: транскрипт, конспект, скриншоты |
| `entities/Transcript.ts`, `entities/Segment.ts` | Транскрипт и его фразы с таймкодами |
| `entities/Summary.ts` | Конспект: «О чём видео», идеи, цитаты, таймкоды и т. д. |
| `valueObjects/License.ts` | Pro: тарифы и подарочные месяцы, срок ключа, пробные 7 дней, статус (бесплатно / пробный / Pro / владелец / истёк) |
| `entities/Screenshot.ts` | Скриншот кадра с таймкодом и комментарием |
| `valueObjects/LlmCatalog.ts` | **Каталог нейросетей**: Groq, Gemini, OpenRouter, Cerebras, Mistral, OpenAI — адрес, бесплатность, лимиты, когда обновляется лимит, модели, скорость |
| `valueObjects/UserSettings.ts` | Настройки пользователя и значения по умолчанию (в том числе что показывать в окне) |
| `valueObjects/Providers.ts` | Список провайдеров транскрипции и конспекта |
| `valueObjects/VideoType.ts` | Типы видео: Авто, Обучающий, Интервью, Развлечение, Фильм |
| `valueObjects/VideoUrl.ts`, `VideoPlatform.ts` | Ссылка на видео и платформа |
| `valueObjects/Timestamp.ts`, `Language.ts` | Таймкод и язык конспекта |
| `errors.ts` | Ошибки с понятным текстом и кодом (нет ключа, лимит, провайдер недоступен…) |
| `ports/*.ts` | Интерфейсы, которые реализует `infrastructure`: хранилище, транскрипция, конспект, экспорт, скриншоты, логгер, проверка ключей, сервер |
| `index.ts` | Общий экспорт слоя |

### `application/` — сценарии

| Файл | За что отвечает |
|---|---|
| `useCases/TranscribeVideoUseCase.ts` | «По ссылке»: получить транскрипт и сохранить заметку |
| `useCases/GenerateSummaryUseCase.ts` | Написать конспект по транскрипту и сохранить |
| `useCases/CaptureScreenshotUseCase.ts` | Скриншот кадра и привязка к фразе |
| `useCases/RealtimeTranscriptionUseCase.ts` | Запись звука вкладки в реальном времени → Whisper |
| `useCases/ExportUseCases.ts` | Выгрузка в Word и Markdown |
| `useCases/NoteUseCases.ts` | Список, сохранение, удаление заметок |
| `useCases/SaveSettingsUseCase.ts` | Сохранение настроек с проверкой новых ключей |
| `services/SummaryServiceFactory.ts` | Какая нейросеть пишет конспект; если выбранная не сработала — переход на следующую бесплатную с сообщением пользователю |
| `services/SummaryEstimate.ts` | Оценка «сколько займёт это видео» у каждой нейросети |
| `services/TranscriptionChain.ts` | Порядок способов транскрипции: субтитры → Whisper → локальный Whisper |
| `testing/fakes.ts` | Поддельные реализации для тестов |

### `infrastructure/` — Chrome, сеть, файлы

| Файл | За что отвечает |
|---|---|
| `container.ts` | Сборка всех зависимостей (composition root) |
| `config.ts` | Настройки сборки: только YouTube или все платформы, адрес сервера, страница оплаты Pro (`VITE_PAY_URL`) и контакт автора (`VITE_PRO_CONTACT`) |
| `license/licenseVerifier.ts` | Проверка подписи ключа Pro прямо в браузере (ECDSA P-256), без сервера |
| `license/licenseStore.ts` | Где хранится ключ (профиль Chrome), пробный период, `requirePro` для фоновых задач |
| `license/publicKey.ts` | Открытый ключ для проверки подписи (и тестовый — только для автотестов) |
| `providers/llm/OpenAICompatibleSummaryProvider.ts` | Конспект через любую OpenAI-совместимую нейросеть: выбор моделей, параллельность, прогресс, понятные ошибки |
| `providers/llm/GroqProvider.ts` | Создание провайдеров конспекта по каталогу |
| `providers/llm/OpenAIProvider.ts` | Платный OpenAI GPT-4o |
| `providers/llm/providerFetch.ts` | Особенности Gemini: ошибки массивом, блокировка по стране, неверный ключ |
| `providers/transcription/BrowserYouTubeSubtitlesAdapter.ts`, `youtubeCaptions.ts` | Субтитры YouTube прямо из браузера |
| `providers/transcription/SubtitlesExtractorAdapter.ts`, `BackendJobTranscriber.ts` | Субтитры и задачи через локальный сервер |
| `providers/transcription/WhisperAPIAdapter.ts`, `LocalWhisperAdapter.ts`, `whisperSegments.ts` | Whisper (OpenAI и локальный) и чистка его «галлюцинаций» |
| `adapters/ChromeStorageAdapter.ts`, `noteMapper.ts` | Хранение заметок и настроек в `chrome.storage` |
| `adapters/LlmResponseCache.ts` | Кэш ответов нейросети на сутки: «Повторить» продолжает с того же места |
| `adapters/ApiKeyValidator.ts` | Проверка ключа тестовым запросом |
| `adapters/BackendAPIAdapter.ts` | HTTP-клиент локального сервера |
| `adapters/CanvasScreenshotAdapter.ts` | Снимок кадра видео |
| `adapters/returnTab.ts` | Запоминает вкладку, с которой открыли настройки; «Отмена» и «Вернуться к видео» возвращают туда |
| `exporters/WordExporter.ts`, `MarkdownExporter.ts` | Файлы Word и Markdown |
| `exporters/summaryView.ts`, `labels.ts` | Разделы конспекта для экрана и подписи (типы видео, платформы) |
| `messaging/messages.ts` | Сообщения между частями расширения и состояние фоновой задачи (прогресс, время, переключение нейросети) |
| `messaging/injectContentScripts.ts` | Подключение скриптов к уже открытым вкладкам YouTube |
| `logging/ConsoleLogger.ts` | Логи |
| `prompts/index.ts` | Реэкспорт промптов из `shared` |

### `background/`, `content/`, `offscreen/`

| Файл | За что отвечает |
|---|---|
| `background/background.ts` | Service worker: принимает команды от окон, открывает настройки и инструкции, скачивание файлов |
| `background/taskRunner.ts` | Фоновые задачи «транскрипт + конспект»: прогресс и сообщения пишутся в storage, окно может быть закрыто |
| `background/realtime.ts` | Запись звука вкладки в реальном времени |
| `background/podcast.ts` | Подкаст: выбор способа (браузер → сервер → запись вкладки), прогресс, запасной путь, сохранение в «Загрузки» |
| `content/content.ts` | Кнопка и боковая панель на странице видео, скриншоты |
| `content/youtubeCaptions.ts`, `content/youtubeMainWorld.ts` | Изнутри страницы YouTube: субтитры, которые загружает плеер, и звук для подкаста (перехват MediaSource, ускоренное проигрывание) |
| `content/videoDetector.ts` | Поиск главного видео на странице |
| `content/chunkedRecorder.ts` | Нарезка звука на фрагменты |
| `offscreen/offscreen.ts` | Держит аудиопоток вкладки: фрагменты для real-time и целая запись для подкаста |

### `ui/` — экраны

| Файл | За что отвечает |
|---|---|
| `popup/Popup.tsx` | **Окно расширения**: источник видео, тип, язык, нейросеть, прогресс внизу, кнопки «Конспект / Транскрипт / Скриншоты» (открываются внутри окна), нижнее меню «Новый конспект / История» |
| `settings/SettingsScreen.tsx` | **Настройки**: транскрибация, нейросеть, общие, что показывать в окне, «Сохранить / Вернуться / Отмена» |
| `settings/ProSection.tsx` | Раздел «⭐ Pro»: статус, что даёт Pro, тарифы, «Попробовать 7 дней», ввод ключа |
| `settings/HowToUse.tsx` | Раздел «Как пользоваться»: быстрый старт, нейросети, типы видео, Word или Markdown |
| `settings/ModelSettings.tsx` | Карточки нейросетей, выбор модели, инструкция «как получить ключ» |
| `sidebar/Sidebar.tsx` | Боковая панель на странице видео; клик по таймкоду перематывает видео |
| `shared/CreateNoteForm.tsx` | Общий блок: тип видео, язык, «Создать конспект», статус задачи |
| `shared/ModelQuickSwitch.tsx` | Карточка «Нейросеть»: выбор, время на это видео, лимит, «Сравнить» |
| `shared/ProviderAdvice.tsx` | Сравнение нейросетей для этого видео и строка «быстрее: …» |
| `shared/NoteView.tsx` | Просмотр заметки: Кратко (3 мысли), Конспект, Транскрипт, Скриншоты, кнопки выгрузки |
| `shared/components.tsx` | Общие элементы: кнопки, вкладки, полоса прогресса, ошибки, значки «Бесплатно», лимиты |
| `shared/hooks.ts` | Подписка экранов на заметки, задачи и настройки |
| `shared/actions.ts` | Действия: запустить конспект, открыть настройки, скачать файл |
| `shared/styles.css` | Базовые стили |
| `*/index.html`, `*/main.tsx` | Точки входа страниц |

## `backend/` — локальный сервер (необязательный)

| Файл | За что отвечает |
|---|---|
| `src/server.ts`, `src/app.ts` | Запуск Fastify, маскировка ключей в логах |
| `src/config/env.ts` | Настройки из переменных окружения (по умолчанию только локальный доступ) |
| `src/routes/transcribe.ts`, `health.ts`, `schemas.ts` | API: задачи по ссылке, real-time фрагменты, проверка работы, схемы запросов |
| `src/application/ProcessVideoJobUseCase.ts` | Задача «по ссылке»: субтитры или аудио → Whisper → конспект |
| `src/application/TranscribeChunkUseCase.ts` | Один аудиофрагмент real-time → фразы |
| `src/application/PodcastService.ts` | Задачи подкаста: вся аудиодорожка в MP3, хранение файла час |
| `src/routes/podcast.ts` | API подкаста: создать, статус, скачать файл |
| `src/domain/*.ts` | Типы, интерфейсы, ошибки сервера |
| `src/infrastructure/adapters/YtDlpAdapter.ts` | Скачивание через yt-dlp (с поддержкой прокси) |
| `src/infrastructure/adapters/proxyDetector.ts` | Поиск прокси VPN-программы на компьютере, если сайт недоступен напрямую |
| `src/infrastructure/adapters/SubtitlesExtractorAdapter.ts`, `subtitleParser.ts` | Субтитры и их чистка от повторов |
| `src/infrastructure/adapters/FfmpegAudio.ts`, `WorkDirFactory.ts` | Нарезка аудио и временные папки |
| `src/infrastructure/providers/*.ts` | Whisper (OpenAI и локальный), конспект через нейросеть |
| `src/infrastructure/queue/InMemoryJobQueue.ts` | Очередь задач |
| `src/infrastructure/db/*.ts`, `drizzle.config.ts` | SQLite: история задач |
| `src/infrastructure/process/runCommand.ts` | Безопасный запуск внешних программ |
| `test/fixtures/*` | Поддельный yt-dlp и субтитры для тестов |

## Прочее

| Папка / файл | За что отвечает |
|---|---|
| `e2e/run.mjs`, `e2e/fixtures/` | Сквозная проверка в настоящем Chromium с поддельными нейросетью и сервером |
| `deploy/` | Docker и Caddy для развёртывания сервера |
| `release-template/` | Скрипты запуска сервера для архива «полной версии» (Windows / macOS) |
| `scripts/make-release.mjs` | Сборка архива для раздачи |
| `scripts/store-assets.mjs` | Картинки для Chrome Web Store из скриншотов e2e |
| `store/` | Тексты для Chrome Web Store |
| `design/icons/` | Превью иконок |
