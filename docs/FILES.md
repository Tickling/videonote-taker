# За что отвечает каждый файл

Проект — монорепозиторий из трёх частей (npm workspaces):

- **`extension/`** — расширение Chrome (Manifest V3, React + Tailwind, сборка Vite). Делает всё основное: субтитры, конспект, скриншоты, выгрузку, подкаст, Pro.
- **`backend/`** — необязательный локальный сервер (Fastify). Нужен для Rutube/VK, Whisper по ссылке, подкаста в MP3.
- **`shared/`** — общий код расширения и сервера: промпты, алгоритм конспекта, разбор ответа нейросети.

Расширение устроено по слоям (гексагональная архитектура): `domain` (правила, без Chrome и сети) → `application` (сценарии) → `infrastructure` (Chrome, сеть, файлы) → `ui` (экраны). Тесты (`*.test.ts`) лежат рядом с кодом.

Колонки: **Файл** — путь от корня; **Что делает** — назначение; **Что значит для продукта** — зачем он нужен пользователю или команде.

## Оглавление

- Корень репозитория
- docs/ — документация
- scripts/ — служебные скрипты корня
- shared/src — общий движок конспекта
- extension/ — сборка расширения
- extension/src — корень
- extension/src/domain — правила и интерфейсы
- extension/src/application — сценарии
- extension/src/infrastructure — Chrome, сеть, файлы
- extension/src/background, content, offscreen — фоновые части
- extension/src/ui — экраны
- backend/ — локальный сервер (необязательный)
- e2e/ — сквозная проверка
- deploy/ — сервер в интернете
- release-template/ — архив «полной версии»
- store/ — Chrome Web Store
- design/icons — варианты иконки

## Корень репозитория

Общие настройки монорепозитория (npm workspaces) и документы.

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `package.json` | Корневой манифест npm: workspaces `extension`, `backend`, `shared`; команды `npm test`, `npm run typecheck`, `npm run build`, `npm run e2e` | Точка входа для всех команд сборки и проверки |
| `package-lock.json` | Точные версии всех зависимостей | Одинаковая сборка на любом компьютере; вручную не редактируется |
| `tsconfig.base.json` | Общие настройки TypeScript (strict, ES2022, пути) | Наследуется tsconfig каждой части |
| `README.md` | Подробное описание продукта: возможности, установка, Pro, архитектура, команды | Первое, что читает новый человек |
| `CHANGELOG.md` | История версий: что изменилось в каждой | Источник текста для описаний релизов |
| `PRIVACY.md` | Политика конфиденциальности | Требуется Chrome Web Store |
| `.editorconfig` | Отступы, кодировка, перевод строк | Единый стиль в любом редакторе |
| `.gitattributes` | Правила git для перевода строк и бинарных файлов | Скрипты .ps1/.bat не ломаются на Windows |
| `.gitignore` | Что не попадает в git: сборки, release/, node_modules, *.pem (кроме тестового) | Секретный ключ лицензий никогда не уходит в репозиторий |
| `.dockerignore` | Что не копируется в Docker-образ сервера | Меньше и безопаснее образ |
| `.nvmrc` | Версия Node.js | Подсказка для nvm/fnm |

## docs/ — документация

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `docs/FILES.md` | Этот файл: за что отвечает каждый файл | Карта проекта |
| `docs/VideoNote-Taker-Spec.docx` | Документ Word: дизайн форм, технологии, ТЗ (системный и бизнес-анализ), флоу, use cases, sequence-диаграммы, BPMN | Полное описание продукта для заказчика, аналитика и разработчика |
| `docs/diagrams/*.png` | Картинки диаграмм из документа Word (sequence, BPMN, архитектура, use case) | Можно вставлять в презентации и вики |
| `docs/spec/build-docx.mjs` | Генератор Word-документа на библиотеке docx: разделы, таблицы, содержание со ссылками, картинки, альбомные страницы для широких схем | ТЗ пересобирается одной командой `node docs/spec/build-docx.mjs` |
| `docs/spec/spec-content.mjs` | Весь текст ТЗ: бизнес-анализ, требования, UC, описания форм, технологии, тесты, трассировка | Правится при изменении поведения продукта — документ остаётся правдой |
| `docs/spec/render-diagrams.mjs` | Рисует PNG из .mmd (Mermaid) и BPMN-описаний через Chromium (Playwright) | Диаграммы обновляются одной командой |
| `docs/spec/bpmn.mjs` | Свой SVG-рендер BPMN (дорожки, задачи, шлюзы, события, потоки сообщений) и UML-диаграммы вариантов использования | Схемы процессов без внешних редакторов |
| `docs/spec/bpmn-processes.mjs` | Описание трёх BPMN-процессов (конспект, подкаст, покупка Pro) и диаграммы UC | Процессы бизнеса в виде кода |
| `docs/spec/diagrams/*.mmd` | Mermaid-исходники: архитектура, 6 сиквенсов, состояния задач и Pro, модель данных | Текстовые схемы, видно изменения в git |
| `docs/spec/forms/*.png` | Скриншоты форм (окно, панель, настройки, Pro) из e2e-прогона — для раздела «Дизайн форм» | Иллюстрации экранов в ТЗ и README |

## scripts/ — служебные скрипты корня

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `scripts/make-release.mjs` | Собирает `release/VideoNote-Taker.zip`: расширение + сервер + скрипты запуска | Архив «полной версии» для раздачи |
| `scripts/store-assets.mjs` | Картинки для Chrome Web Store из скриншотов e2e | Обновление витрины магазина |
| `scripts/license.mjs` | Выдача ключей Pro: `month`, `half-year`, `year`, `two-years`, `custom N`, `owner`, `check`, `keygen`. Подпись ECDSA P-256 | Инструмент автора; секретный ключ лежит рядом в `license-private-key.pem` и в git не попадает |

## shared/src — общий движок конспекта

Код без браузерных и серверных API: одинаково работает в расширении и на сервере.

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `shared/package.json` | Пакет `@shared` для workspaces | Подключается через алиас `@shared` |
| `shared/src/summarize.ts` | Главный алгоритм: делит транскрипт на части, пишет их параллельно, объединяет деревом, считает процент и оставшееся время; при «Авто» тип определяется параллельно | Сердце продукта: скорость и качество конспекта |
| `shared/src/detectType.ts` | Автоопределение типа видео по названию и трём фрагментам транскрипта; запасной вариант — по ключевым словам | Режим «Авто» |
| `shared/src/prompts.ts` | Тексты запросов к нейросети для каждого типа видео, частей и объединения | Что именно и как пишет нейросеть |
| `shared/src/summaryContract.ts` | Формат ответа нейросети (JSON) и его разбор с починкой битых ответов | Устойчивость к «кривым» ответам моделей |
| `shared/src/summaryLayout.ts` | Разделы конспекта и их порядок для каждого типа видео | Одинаково на экране, в Word и Markdown |
| `shared/src/summaryMarkdown.ts` | Конспект → Markdown | Экспорт и копирование |
| `shared/src/modelRouter.ts` | Распределение запросов по моделям с учётом лимитов: при 429 модель «отдыхает», запрос уходит в другую | Бесплатные лимиты не обрывают работу |
| `shared/src/modelSelection.ts` | Какие модели провайдера подходят для текста и какие параметры им передавать | Новые и выведенные модели не ломают продукт |
| `shared/src/timecode.ts` | Разбор и форматирование таймкодов `ММ:СС`/`Ч:ММ:СС` | Кликабельные таймкоды |
| `shared/src/videoUrl.ts` | Разбор ссылок YouTube / Rutube / VK Видео | Определение платформы и id видео |
| `shared/src/shared.test.ts` | Тесты алгоритма конспекта, разбора ответа, таймкодов, ссылок | Гарантия, что движок не сломан |
| `shared/src/autoTypeAndTopics.test.ts` | Тесты автоопределения типа и тем | Режим «Авто» |
| `shared/src/modelRouter.test.ts` | Тесты распределения по моделям и обработки лимитов | Поведение при 429 |

## extension/ — сборка расширения

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `extension/package.json` | Зависимости и команды расширения: `build`, `build:e2e`, `build:store`, `test`, `guides` | `build:e2e` включает тестовый ключ лицензий (`VITE_LICENSE_TEST`) |
| `extension/vite.config.ts` | Сборка Vite + crxjs: варианты «полная», «для магазина», «e2e» | Магазинная сборка без localhost и только с YouTube |
| `extension/vitest.config.ts` | Настройки юнит-тестов | — |
| `extension/tsconfig.json` | TypeScript для кода расширения | — |
| `extension/tsconfig.node.json` | TypeScript для файлов сборки | — |
| `extension/tailwind.config.js` | Настройки Tailwind (цвета, шрифты) | Внешний вид всех экранов |
| `extension/postcss.config.js` | PostCSS для Tailwind | — |
| `extension/.env.example` | Пример переменных сборки: адрес сервера, оплата Pro и т. д. | Скопировать в `.env` и заполнить |
| `extension/scripts/build-guides.mjs` | Генерация PDF-инструкций через headless Chromium | `npm run guides -w extension` |
| `extension/scripts/guides-content.mjs` | Тексты PDF-инструкций | Как получить ключ Groq/OpenAI, как поставить локальный Whisper |
| `extension/public/guides/groq-guide.pdf` | Инструкция «Как получить бесплатный ключ Groq» | Открывается кнопкой в настройках |
| `extension/public/guides/openai-guide.pdf` | Инструкция «Как получить ключ OpenAI» | Для Whisper и GPT-4o |
| `extension/public/guides/local-whisper-guide.pdf` | Инструкция по локальному whisper.cpp | Бесплатное распознавание на своём компьютере |
| `extension/public/icons/icon-16.png` | Иконка 16×16 | Панель браузера |
| `extension/public/icons/icon-32.png` | Иконка 32×32 | Windows |
| `extension/public/icons/icon-48.png` | Иконка 48×48 | Страница расширений |
| `extension/public/icons/icon-128.png` | Иконка 128×128 | Установка и магазин |
| `extension/public/icons/icon.svg` | Иконка в векторе | Исходник иконок |

## extension/src — корень

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `extension/src/manifest.json` | Манифест Chrome MV3: версия, права, content scripts (в том числе MAIN world для YouTube), горячая клавиша `Ctrl+Shift+S` | Что расширению разрешено и где оно работает |
| `extension/src/vite-env.d.ts` | Типы переменных сборки (`VITE_*`) | — |

## extension/src/domain — правила и интерфейсы

Слой без Chrome и сети: чистая логика, легко тестируется.

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `extension/src/domain/index.ts` | Общий экспорт слоя | — |
| `extension/src/domain/errors.ts` | Ошибки с кодом и понятным текстом: нет ключа, лимит, провайдер недоступен, `PRO_REQUIRED`… | По коду UI показывает нужную кнопку |
| `extension/src/domain/entities/VideoNote.ts` | Заметка о видео: транскрипт, конспект, скриншоты; id = ключ видео | Главная сущность |
| `extension/src/domain/entities/Transcript.ts` | Транскрипт и поиск фразы по времени | — |
| `extension/src/domain/entities/Segment.ts` | Фраза транскрипта с таймкодом | — |
| `extension/src/domain/entities/Summary.ts` | Конспект: «О чём видео», идеи, цитаты, таймкоды… | — |
| `extension/src/domain/entities/Screenshot.ts` | Скриншот кадра с таймкодом и комментарием | — |
| `extension/src/domain/valueObjects/License.ts` | Pro: тарифы и подарочные месяцы, срок ключа, пробные 7 дней, статус (бесплатно / пробный / Pro / владелец / истёк) | Бизнес-правила монетизации |
| `extension/src/domain/valueObjects/LlmCatalog.ts` | Каталог нейросетей: Groq, Gemini, OpenRouter, Cerebras, Mistral, OpenAI — адрес, бесплатность, лимиты, сброс лимита, модели, скорость | Выбор «что быстрее и бесплатно» |
| `extension/src/domain/valueObjects/UserSettings.ts` | Настройки пользователя и значения по умолчанию (главные кнопки, вкладки окна…) | — |
| `extension/src/domain/valueObjects/Providers.ts` | Провайдеры транскрипции и конспекта | — |
| `extension/src/domain/valueObjects/VideoType.ts` | Типы видео: Авто, Обучающий, Интервью, Развлечение, Фильм | Влияет на структуру конспекта |
| `extension/src/domain/valueObjects/VideoUrl.ts` | Ссылка на видео: платформа, id, ключ заметки | — |
| `extension/src/domain/valueObjects/VideoPlatform.ts` | Платформы: YouTube, Rutube, VK | YouTube бесплатно, остальные — Pro |
| `extension/src/domain/valueObjects/Timestamp.ts` | Таймкод (безопасное создание) | — |
| `extension/src/domain/valueObjects/Language.ts` | Язык конспекта | — |
| `extension/src/domain/ports/IApiKeyValidator.ts` | Интерфейс проверки ключа нейросети | Реализация — `ApiKeyValidator` |
| `extension/src/domain/ports/IBackendClient.ts` | Интерфейс локального сервера: задачи, подкаст, проверка работы | Реализация — `BackendAPIAdapter` |
| `extension/src/domain/ports/IDocumentExporter.ts` | Интерфейс выгрузки (Word, Markdown) | — |
| `extension/src/domain/ports/ILogger.ts` | Интерфейс логгера | — |
| `extension/src/domain/ports/INoteRepository.ts` | Интерфейс хранилища заметок | — |
| `extension/src/domain/ports/IScreenshotService.ts` | Интерфейс снимка кадра | — |
| `extension/src/domain/ports/ISettingsRepository.ts` | Интерфейс хранилища настроек | — |
| `extension/src/domain/ports/ISummaryService.ts` | Интерфейс «написать конспект» с прогрессом и сообщениями | — |
| `extension/src/domain/ports/ITranscriptionService.ts` | Интерфейс «получить транскрипт» | — |
| `extension/src/domain/entities/Transcript.test.ts` | Тесты транскрипта | — |
| `extension/src/domain/valueObjects/License.test.ts` | Тесты тарифов, сроков с подарком, статусов Pro, склонений | — |
| `extension/src/domain/valueObjects/LlmCatalog.test.ts` | Тесты каталога нейросетей | — |
| `extension/src/domain/valueObjects/Language.test.ts` | Тесты языков | — |
| `extension/src/domain/valueObjects/Timestamp.test.ts` | Тесты таймкодов | — |
| `extension/src/domain/valueObjects/VideoUrl.test.ts` | Тесты разбора ссылок | — |

## extension/src/application — сценарии

Сценарии продукта поверх интерфейсов домена.

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `extension/src/application/index.ts` | Общий экспорт слоя | — |
| `extension/src/application/useCases/TranscribeVideoUseCase.ts` | «По ссылке»: получить транскрипт и сохранить заметку | UC «Создать конспект», шаг 1 |
| `extension/src/application/useCases/GenerateSummaryUseCase.ts` | Написать конспект по транскрипту и сохранить | UC «Создать конспект», шаг 2 |
| `extension/src/application/useCases/CaptureScreenshotUseCase.ts` | Скриншот кадра и привязка к фразе | UC «Скриншот» |
| `extension/src/application/useCases/RealtimeTranscriptionUseCase.ts` | Запись звука вкладки в реальном времени → Whisper | UC «Видео без субтитров» |
| `extension/src/application/useCases/ExportUseCases.ts` | Выгрузка в Word и Markdown | UC «Экспорт» |
| `extension/src/application/useCases/NoteUseCases.ts` | Список, сохранение, удаление заметок | UC «История» |
| `extension/src/application/useCases/SaveSettingsUseCase.ts` | Сохранение настроек с проверкой новых ключей | UC «Настроить» |
| `extension/src/application/useCases/useCases.test.ts` | Тесты сценариев | — |
| `extension/src/application/services/SummaryServiceFactory.ts` | Какая нейросеть пишет конспект; при сбое — следующая бесплатная с сообщением пользователю | «Gemini не сработал → пишет Groq» |
| `extension/src/application/services/SummaryEstimate.ts` | Оценка «сколько займёт это видео» у каждой нейросети | Подсказка «что быстрее» |
| `extension/src/application/services/TranscriptionChain.ts` | Порядок способов транскрипции: субтитры → Whisper → локальный Whisper | — |
| `extension/src/application/services/SummaryEstimate.test.ts` | Тесты оценки времени | — |
| `extension/src/application/services/SummaryServiceFactory.test.ts` | Тесты переключения нейросетей | — |
| `extension/src/application/services/TranscriptionChain.test.ts` | Тесты цепочки транскрипции | — |
| `extension/src/application/testing/fakes.ts` | Поддельные реализации интерфейсов для тестов | — |

## extension/src/infrastructure — Chrome, сеть, файлы

Реализации интерфейсов домена.

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `extension/src/infrastructure/container.ts` | Composition root: сборка зависимостей для каждого контекста (background, UI, content) | — |
| `extension/src/infrastructure/config.ts` | Настройки сборки: только YouTube, адрес сервера, страница оплаты Pro (`VITE_PAY_URL`), контакт автора (`VITE_PRO_CONTACT`) | — |
| `extension/src/infrastructure/license/licenseVerifier.ts` | Проверка подписи ключа Pro в браузере (WebCrypto, ECDSA P-256), без сервера | Подделанный ключ не проходит |
| `extension/src/infrastructure/license/licenseStore.ts` | Хранение ключа в `chrome.storage.sync`, пробный период, `requirePro()` для фоновых задач | Pro переезжает с профилем Chrome |
| `extension/src/infrastructure/license/publicKey.ts` | Открытый ключ подписи (и тестовый — только для сборки e2e) | Пара к секретному ключу автора |
| `extension/src/infrastructure/license/license.test.ts` | Тесты: ключ из скрипта автора проходит, подделка нет, пробный и владелец открывают Pro | — |
| `extension/src/infrastructure/providers/llm/OpenAICompatibleSummaryProvider.ts` | Конспект через любую OpenAI-совместимую нейросеть: модели, параллельность, прогресс, ошибки | — |
| `extension/src/infrastructure/providers/llm/GroqProvider.ts` | Создание провайдеров конспекта по каталогу | — |
| `extension/src/infrastructure/providers/llm/OpenAIProvider.ts` | Платный OpenAI GPT-4o | — |
| `extension/src/infrastructure/providers/llm/providerFetch.ts` | Особенности Gemini: ошибки массивом, блокировка по стране, неверный ключ | — |
| `extension/src/infrastructure/providers/llm/geminiErrors.test.ts` | Тесты разбора ошибок Gemini | — |
| `extension/src/infrastructure/providers/transcription/BrowserYouTubeSubtitlesAdapter.ts` | Субтитры YouTube из вкладки браузера (через VPN браузера) | Сервер для YouTube не нужен |
| `extension/src/infrastructure/providers/transcription/youtubeCaptions.ts` | Разбор субтитров YouTube (json3, панель транскрипта) | — |
| `extension/src/infrastructure/providers/transcription/youtubeCaptions.test.ts` | Тесты разбора субтитров | — |
| `extension/src/infrastructure/providers/transcription/SubtitlesExtractorAdapter.ts` | Субтитры через локальный сервер (yt-dlp) | Rutube/VK |
| `extension/src/infrastructure/providers/transcription/BackendJobTranscriber.ts` | Задача на сервере и опрос статуса | — |
| `extension/src/infrastructure/providers/transcription/WhisperAPIAdapter.ts` | OpenAI Whisper (платно) | — |
| `extension/src/infrastructure/providers/transcription/LocalWhisperAdapter.ts` | Локальный whisper.cpp через сервер | — |
| `extension/src/infrastructure/providers/transcription/whisperSegments.ts` | Чистка «галлюцинаций» Whisper на тишине и музыке | — |
| `extension/src/infrastructure/adapters/ChromeStorageAdapter.ts` | Заметки и настройки в `chrome.storage` | — |
| `extension/src/infrastructure/adapters/ChromeStorageAdapter.test.ts` | Тесты хранилища | — |
| `extension/src/infrastructure/adapters/noteMapper.ts` | Заметка ↔ формат хранения | — |
| `extension/src/infrastructure/adapters/LlmResponseCache.ts` | Кэш ответов нейросети на сутки | «Повторить» продолжает с того же места |
| `extension/src/infrastructure/adapters/ApiKeyValidator.ts` | Проверка ключа тестовым запросом | — |
| `extension/src/infrastructure/adapters/BackendAPIAdapter.ts` | HTTP-клиент локального сервера | — |
| `extension/src/infrastructure/adapters/CanvasScreenshotAdapter.ts` | Снимок кадра видео (canvas, запасной — снимок вкладки) | — |
| `extension/src/infrastructure/adapters/returnTab.ts` | Вкладка, с которой открыли настройки | «Отмена» возвращает туда |
| `extension/src/infrastructure/exporters/WordExporter.ts` | Файл Word с кликабельными таймкодами | — |
| `extension/src/infrastructure/exporters/MarkdownExporter.ts` | Файл Markdown со ссылками на моменты видео | — |
| `extension/src/infrastructure/exporters/summaryView.ts` | Конспект → общий формат для экрана и файлов | — |
| `extension/src/infrastructure/exporters/labels.ts` | Подписи типов видео и платформ | — |
| `extension/src/infrastructure/exporters/exporters.test.ts` | Тесты выгрузки | — |
| `extension/src/infrastructure/messaging/messages.ts` | Все сообщения между частями расширения и состояния задач (конспект, подкаст, real-time) в storage | Контракт между background, content и UI |
| `extension/src/infrastructure/messaging/injectContentScripts.ts` | Подключение скриптов к вкладкам, открытым до установки/обновления | — |
| `extension/src/infrastructure/logging/ConsoleLogger.ts` | Структурированные логи | — |
| `extension/src/infrastructure/prompts/index.ts` | Реэкспорт промптов из `shared` | — |

## extension/src/background, content, offscreen — фоновые части

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `extension/src/background/background.ts` | Service worker: принимает команды окон, проверяет Pro (`requirePro`), открывает настройки, скачивает файлы | Единая точка входа команд |
| `extension/src/background/taskRunner.ts` | Фоновые задачи «транскрипт + конспект»: прогресс в storage, окно можно закрыть | — |
| `extension/src/background/realtime.ts` | Запись звука вкладки в реальном времени; общий offscreen-документ | — |
| `extension/src/background/podcast.ts` | Подкаст: браузер → сервер → запись вкладки; перезагрузка старой вкладки; прогресс; «Показать в папке» | — |
| `extension/src/background/podcast.test.ts` | Тесты выбора способа подкаста, таймаутов и запасных путей | — |
| `extension/src/content/content.ts` | Кнопка и боковая панель на странице видео, скриншоты, сохранение подкаста из браузера | — |
| `extension/src/content/youtubeMainWorld.ts` | Внутри страницы YouTube: перехват субтитров плеера и аудио MediaSource для подкаста (скорость 16×) | Работает через VPN браузера |
| `extension/src/content/youtubeCaptions.ts` | Получение субтитров YouTube внутри страницы | — |
| `extension/src/content/videoDetector.ts` | Поиск главного видео на странице | — |
| `extension/src/content/chunkedRecorder.ts` | Нарезка звука на фрагменты | — |
| `extension/src/offscreen/offscreen.ts` | Offscreen-документ: аудиопоток вкладки (фрагменты real-time и целая запись подкаста) | — |
| `extension/src/offscreen/index.html` | Страница offscreen-документа | — |

## extension/src/ui — экраны

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `extension/src/ui/popup/Popup.tsx` | Окно расширения: источник, тип, язык, кнопки «Конспект»/«Подкаст» (значок Pro), нейросеть, прогресс внизу, история | Главная форма |
| `extension/src/ui/popup/index.html` | Страница окна расширения | — |
| `extension/src/ui/popup/main.tsx` | Точка входа окна | — |
| `extension/src/ui/settings/SettingsScreen.tsx` | Настройки: транскрибация, нейросеть, общие, «Сохранить / Вернуться / Отмена» | — |
| `extension/src/ui/settings/ProSection.tsx` | Раздел «⭐ Pro»: статус, что даёт Pro, тарифы с подарками, «Попробовать 7 дней», ввод ключа | — |
| `extension/src/ui/settings/HowToUse.tsx` | «Как пользоваться»: быстрый старт, нейросети, типы видео, форматы, подкаст, Pro | — |
| `extension/src/ui/settings/ModelSettings.tsx` | Карточки нейросетей, выбор модели, «как получить ключ» | — |
| `extension/src/ui/settings/index.html` | Страница настроек | — |
| `extension/src/ui/settings/main.tsx` | Точка входа настроек | — |
| `extension/src/ui/sidebar/Sidebar.tsx` | Боковая панель на странице видео; клик по таймкоду перематывает видео | — |
| `extension/src/ui/sidebar/index.html` | Страница боковой панели (iframe) | — |
| `extension/src/ui/sidebar/main.tsx` | Точка входа панели | — |
| `extension/src/ui/shared/CreateNoteForm.tsx` | Блок создания: тип, язык, кнопки, статус задачи и подкаста | Общий для окна и панели |
| `extension/src/ui/shared/CreateNoteForm.test.tsx` | Тесты выделения кнопок, скрытия типов при подкасте, значка Pro | — |
| `extension/src/ui/shared/ModelQuickSwitch.tsx` | Карточка «Нейросеть»: выбор, время на это видео, лимит | — |
| `extension/src/ui/shared/ProviderAdvice.tsx` | Сравнение нейросетей для этого видео | — |
| `extension/src/ui/shared/NoteView.tsx` | Просмотр заметки: Кратко, Конспект, Транскрипт, Скриншоты, выгрузка | — |
| `extension/src/ui/shared/components.tsx` | Кнопки, вкладки, прогресс, ошибки с действиями (в том числе «⭐ Попробовать Pro») | — |
| `extension/src/ui/shared/hooks.ts` | Подписка экранов на заметки, задачи, подкаст, настройки и статус Pro | — |
| `extension/src/ui/shared/actions.ts` | Действия: запустить конспект, открыть настройки или раздел Pro | — |
| `extension/src/ui/shared/styles.css` | Базовые стили Tailwind | — |

## backend/ — локальный сервер (необязательный)

Fastify-сервер на компьютере пользователя: Rutube/VK, Whisper по ссылке, подкаст в MP3.

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `backend/package.json` | Зависимости и команды сервера | — |
| `backend/tsconfig.json` | TypeScript сервера | — |
| `backend/vitest.config.ts` | Тесты сервера | — |
| `backend/drizzle.config.ts` | Настройки drizzle для SQLite | — |
| `backend/.env.example` | Пример настроек сервера: порт, yt-dlp, прокси, авто-поиск VPN | — |
| `backend/src/server.ts` | Запуск сервера | — |
| `backend/src/app.ts` | Сборка Fastify: маршруты, сервисы, маскировка ключей в логах | — |
| `backend/src/app.test.ts` | Тесты API (задачи, подкаст, ошибки) | — |
| `backend/src/config/env.ts` | Настройки из переменных окружения (по умолчанию только локальный доступ) | — |
| `backend/src/routes/transcribe.ts` | API задач «по ссылке» и real-time фрагментов | — |
| `backend/src/routes/podcast.ts` | API подкаста: создать, статус, скачать файл | — |
| `backend/src/routes/health.ts` | Проверка работы сервера | — |
| `backend/src/routes/schemas.ts` | Схемы запросов (zod) | — |
| `backend/src/application/ProcessVideoJobUseCase.ts` | Задача «по ссылке»: субтитры или аудио → Whisper → конспект | — |
| `backend/src/application/ProcessVideoJobUseCase.test.ts` | Тесты задачи | — |
| `backend/src/application/TranscribeChunkUseCase.ts` | Аудиофрагмент real-time → фразы | — |
| `backend/src/application/PodcastService.ts` | Задачи подкаста: MP3, прогресс, хранение файла час | — |
| `backend/src/domain/errors.ts` | Ошибки сервера с кодами | — |
| `backend/src/domain/ports.ts` | Интерфейсы сервера | — |
| `backend/src/domain/types.ts` | Типы задач и результатов | — |
| `backend/src/infrastructure/adapters/YtDlpAdapter.ts` | yt-dlp: субтитры, аудио, прогресс, авто-прокси VPN | — |
| `backend/src/infrastructure/adapters/YtDlpAdapter.test.ts` | Тесты yt-dlp и авто-прокси | — |
| `backend/src/infrastructure/adapters/proxyDetector.ts` | Поиск прокси VPN-программы (системный прокси Windows, порты v2rayN/Clash/…) | VPN на весь компьютер находится сам |
| `backend/src/infrastructure/adapters/SubtitlesExtractorAdapter.ts` | Субтитры через yt-dlp | — |
| `backend/src/infrastructure/adapters/subtitleParser.ts` | Разбор VTT/SRT и удаление повторов автосубтитров | — |
| `backend/src/infrastructure/adapters/subtitleParser.test.ts` | Тесты разбора субтитров | — |
| `backend/src/infrastructure/adapters/FfmpegAudio.ts` | Нарезка аудио под лимит Whisper | — |
| `backend/src/infrastructure/adapters/WorkDirFactory.ts` | Временные папки задач | — |
| `backend/src/infrastructure/providers/LlmSummarizer.ts` | Конспект через нейросеть на сервере | — |
| `backend/src/infrastructure/providers/WhisperProvider.ts` | OpenAI Whisper | — |
| `backend/src/infrastructure/providers/LocalWhisperProvider.ts` | Локальный whisper.cpp | — |
| `backend/src/infrastructure/providers/SpeechToTextFactory.ts` | Выбор распознавания речи | — |
| `backend/src/infrastructure/providers/whisperFilter.ts` | Чистка «галлюцинаций» Whisper | — |
| `backend/src/infrastructure/queue/InMemoryJobQueue.ts` | Очередь задач с ограничением параллельности | — |
| `backend/src/infrastructure/db/client.ts` | Подключение SQLite, создание схемы при старте | — |
| `backend/src/infrastructure/db/schema.ts` | Схема истории задач | — |
| `backend/src/infrastructure/db/JobRepository.ts` | Сохранение задач; незавершённые после перезапуска помечаются | — |
| `backend/src/infrastructure/process/runCommand.ts` | Безопасный запуск внешних программ с потоковым выводом | — |
| `backend/test/fixtures/fake-yt-dlp.mjs` | Поддельный yt-dlp для тестов и e2e (прогресс, приватные видео, «нужен прокси») | — |
| `backend/test/fixtures/manual.srt` | Субтитры для тестов | — |
| `backend/test/fixtures/youtube-auto.ru.vtt` | Автосубтитры YouTube для тестов | — |

## e2e/ — сквозная проверка

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `e2e/run.mjs` | 54 проверки в настоящем Chromium: окно, настройки, Pro, конспект, подкаст через браузер, экспорт; поддельные нейросеть, сервер и YouTube | Главная приёмочная проверка |
| `e2e/fixtures/lesson.ru.vtt` | Субтитры тестового урока | — |
| `e2e/fixtures/test-license-key.pem` | Секретный ключ ТОЛЬКО для автотестов (пара к тестовому открытому) | В рабочей сборке не принимается |

## deploy/ — сервер в интернете

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `deploy/README.md` | Как развернуть сервер на VPS | — |
| `deploy/Dockerfile` | Образ сервера | — |
| `deploy/docker-compose.yml` | Сервер + Caddy | — |
| `deploy/Caddyfile` | HTTPS и прокси | — |
| `deploy/install.sh` | Установка на чистый сервер | — |
| `deploy/.env.example` | Пример настроек развёртывания | — |

## release-template/ — архив «полной версии»

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `release-template/README.txt` | Инструкция для пользователя архива | — |
| `release-template/start-backend.bat` | Запуск сервера на Windows (двойной клик) | — |
| `release-template/start-backend.ps1` | Логика запуска на Windows: проверка Node, доустановка зависимостей | — |
| `release-template/start-backend.command` | Запуск сервера на macOS | — |

## store/ — Chrome Web Store

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `store/README.md` | Как публиковать в магазине | — |
| `store/listing.md` | Тексты карточки магазина | — |
| `store/review-answers.md` | Ответы на вопросы модерации | — |
| `store/marquee-1400x560.png` | Большой баннер | — |
| `store/promo-440x280.png` | Малый баннер | — |
| `store/screenshots/1-summary.png` | Скриншот: конспект | — |
| `store/screenshots/2-types.png` | Скриншот: типы видео | — |
| `store/screenshots/3-screenshots.png` | Скриншот: скриншоты | — |
| `store/screenshots/4-popup.png` | Скриншот: окно расширения | — |
| `store/screenshots/5-free.png` | Скриншот: бесплатные нейросети | — |

## design/icons — варианты иконки

| Файл | Что делает | Что значит для продукта |
|---|---|---|
| `design/icons/1-note-play.svg` | Вариант иконки 1 | — |
| `design/icons/2-play-pen.svg` | Вариант иконки 2 | — |
| `design/icons/3-timecode-bubble.svg` | Вариант иконки 3 | — |
| `design/icons/4-film-notebook.svg` | Вариант иконки 4 | — |
| `design/icons/5-monogram.svg` | Вариант иконки 5 | — |
| `design/icons/icon-512.png` | Иконка 512×512 | — |
| `design/icons/preview.html` | Страница сравнения вариантов | — |
| `design/icons/preview.png` | Снимок сравнения | — |
