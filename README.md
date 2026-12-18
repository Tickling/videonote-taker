# VideoNote Taker

Расширение Chrome + локальный сервер: транскрибация видео (YouTube, Rutube, VK Видео) и структурированные конспекты с таймкодами, скриншотами и экспортом в Word.

**Бесплатно по умолчанию** — автосубтитры через `yt-dlp` + Groq (`openai/gpt-oss-120b`; модель выбирается автоматически из доступных).
**Мощно по желанию** — OpenAI Whisper и GPT-4o по собственному ключу или локальный whisper.cpp.

## Установка из Chrome Web Store

**[Установить VideoNote Taker](https://chromewebstore.google.com/detail/videonote-taker/ciifgegjlgafhdijaalnkdkmghninjgl)** — в один клик, для YouTube. Сервер не нужен: достаточно бесплатного ключа Groq (инструкция встроена в расширение).

## Полная версия (YouTube, Rutube, VK Видео + локальный сервер)

Готовый архив собирается командой `npm run release` → `release/VideoNote-Taker.zip`.
Внутри — `README.txt` с пошаговой инструкцией:

1. Установить [Node.js LTS](https://nodejs.org).
2. Запустить `start-backend.bat` (Windows) или `start-backend.command` (macOS/Linux). Скрипт сам поставит `yt-dlp` и `ffmpeg`.
3. `chrome://extensions` → «Режим разработчика» → «Загрузить распакованное» → папка `extension`.
4. В открывшихся настройках вставить бесплатный ключ Groq (инструкция — кнопка «📖 Как получить ключ Groq?»).

## Возможности

| Сценарий | Как работает |
|---|---|
| Конспект по ссылке | popup → ссылка → backend скачивает субтитры (`yt-dlp --write-auto-sub --skip-download`) → бесплатная нейросеть (Groq, Gemini, OpenRouter, Cerebras, Mistral) или GPT-4o пишет конспект |
| YouTube через VPN браузера | субтитры YouTube берутся прямо в браузере (панель «Расшифровка» → дорожка субтитров → перехват у плеера), поэтому работают VPN-расширения вроде Browsec; сервер — запасной путь |
| Конспект на странице видео | оранжевая кнопка справа внизу → sidebar с вкладками «Конспект / Транскрипт / Скриншоты», клик по таймкоду перематывает видео |
| Нет субтитров | Whisper (OpenAI, ключ в настройках) или локальный whisper.cpp; файлы > 24 МБ режутся на части |
| Real-time | `chrome.tabCapture` → offscreen-документ режет звук на фрагменты по 15 с → Whisper; если tabCapture недоступен — захват звука из `<video>` |
| Скриншоты | `Ctrl+Shift+S` или 📷 — кадр с таймкодом, привязка к фразе транскрипта, комментарий |
| Экспорт | Word (`docx`: конспект, ссылки на таймкоды, скриншоты, транскрипт) и Markdown |
| История | все конспекты в `chrome.storage.local`, поиск и фильтры по платформе и типу |
| 4 типа видео + 🪄 «Авто» | 🎓 обучающий · 🎙️ интервью · 🎬 развлечение · 🎞️ фильм — свой промпт для каждого. «Авто» (по умолчанию): ИИ сам определяет тип по названию и трём фрагментам транскрипта (начало, середина, конец), в конспекте помечено «определён автоматически» |
| Читаемый конспект | короткие абзацы, главное выделено **жирным**, раздел «Подробно по темам» с таймкодом каждой темы; рекламные вставки отбрасываются. Длинные видео объединяются группами по 6 частей, поэтому даже многочасовой ролик не превращается в один сплошной абзац |

## Бесплатные нейросети для конспекта

Встроены «из коробки» — достаточно вставить ключ. Бесплатные помечены зелёным «Бесплатно», пробные — «Пробно $5», платные — «Платно».

| Провайдер | Чем хорош | Сколько бесплатно | Лимит | Когда обновляется лимит | Где взять ключ |
|---|---|---|---|---|---|
| **Groq** (по умолчанию) | Быстрый, ключ за 2 минуты | ✅ Бессрочно, без карты | ~30 запросов/мин, ~1000 в день, свои у каждой модели | Минутный — через минуту; дневной — постепенно за сутки (скользящее окно) | [console.groq.com/keys](https://console.groq.com/keys) |
| **Google Gemini** | Длинное видео за 1–2 запроса | ✅ Бессрочно, без карты | ~10 запросов/мин, 250–1000 в день; в некоторых странах — только через VPN | Дневной — в полночь по тихоокеанскому времени (зимой 11:00 МСК, летом 10:00) | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| **OpenRouter** | Десятки моделей `:free` по одному ключу | ✅ Бессрочно, без карты | 20 запросов/мин, 50 в день (1000 — после разового пополнения на $10) | Дневной — в 00:00 UTC (03:00 МСК) | [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys) |
| Cerebras | Очень быстрая генерация | 🟡 Пробно: кредит $5 на 30 дней, нужна карта (бесплатный тариф закрыт в июле 2026) | Пока есть кредит | Не обновляется | [cloud.cerebras.ai](https://cloud.cerebras.ai) |
| Mistral | Хорошо пишет по-русски | 💳 Платно: бесплатный режим не даёт API (ошибка 402) | По предоплате | Не обновляется | [console.mistral.ai/api-keys](https://console.mistral.ai/api-keys) |
| OpenAI | Качественнее на сложных темах | 💳 Платно | ≈ 10 ₽ за час видео | Не обновляется | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |

В настройках у каждого провайдера показано, сколько он бесплатен и когда обновится лимит, с обратным отсчётом по вашему времени («обновится в 11:00, через 5 ч»). Условия бесплатных тарифов меняются; актуальные цифры — на страницах провайдеров (данные на декабрь 2026).

**Как добавить и переключаться:**

1. ⚙️ Настройки → «Нейросеть для конспекта» → выберите провайдера. Под ним появится пошаговая инструкция «Как получить бесплатный ключ» со ссылкой.
2. Вставьте ключ и нажмите «Сохранить» — ключ проверяется тестовым запросом.
3. Модель: «🪄 Авто» (лучшая доступная, при лимите переключается сама), любая из списка или «✏️ Своя модель», если провайдер выпустил новую.
4. Переключаться можно и прямо в окне расширения: строка **«Нейросеть»** под кнопкой «Создать конспект» — там все провайдеры, для которых добавлен ключ, и их модели.

Можно добавить несколько ключей: если у выбранного провайдера кончился лимит, конспект продолжит следующий **бесплатный** провайдер с ключом (пробный кредит и платные без спроса не тратятся). Готовые части длинного видео кэшируются на сутки, поэтому «Повторить» продолжает с места остановки, а не начинает заново.

**Добавить провайдера в код:** одна запись в `extension/src/domain/valueObjects/LlmCatalog.ts` (адрес OpenAI-совместимого API, модели, лимиты, инструкция) и домен API в `host_permissions` файла `extension/src/manifest.json`.

## Архитектура

Подробно, за что отвечает каждый файл: [`docs/FILES.md`](docs/FILES.md). История изменений: [`CHANGELOG.md`](CHANGELOG.md).

Гексагональная (порты и адаптеры). Domain не зависит от инфраструктуры; зависимости собираются в composition root (`extension/src/infrastructure/container.ts`, `backend/src/app.ts`).

```
shared/src/            общий код: промпты по типам видео, map-reduce саммаризация, разбор ответа LLM, URL видео
extension/src/
  domain/              Timestamp, VideoUrl, Language, UserSettings, сущности, порты, ошибки
  application/         TranscriptionChain, SummaryServiceFactory, use cases
  infrastructure/      ChromeStorage, BackendAPI, Whisper/Groq/OpenAI, Canvas-скриншоты, Word/Markdown
  ui/                  popup, sidebar, settings (React + Tailwind)
  content/ background/ offscreen/
backend/src/
  domain/ application/ ProcessVideoJobUseCase, TranscribeChunkUseCase
  infrastructure/      YtDlpAdapter, SubtitlesExtractor (VTT/SRT), Whisper, LocalWhisper, LlmSummarizer, очередь, SQLite
  routes/              POST /api/transcribe-by-url, GET /api/jobs/:id, POST /api/transcribe-chunk, GET /api/health
```

**Ключи API** хранятся только в `chrome.storage.local`. Groq/GPT-4o и real-time Whisper вызываются из расширения напрямую. На backend ключ уходит (в заголовке `X-OpenAI-Api-Key`) только когда backend сам скачивает аудио для Whisper; в логах заголовки маскируются.

## Публикация
- **Chrome Web Store** — пошагово в [`store/README.md`](store/README.md): тексты, скриншоты, ответы для проверки, пакет `npm run store:package`.
- **Сервер в интернете** (для Rutube/VK) — [`deploy/README.md`](deploy/README.md): установка на VPS одной командой (Docker + HTTPS).
- [Политика конфиденциальности](PRIVACY.md)

## Разработка

```bash
npm install
npm run build          # extension/dist + backend/dist
npm test               # Vitest: domain, application, адаптеры, HTTP API
npm run typecheck
npm run e2e            # Chromium с расширением + backend + поддельные yt-dlp и Groq
npm run guides         # пересобрать PDF-инструкции (нужен Chrome/Chromium)
npm run release        # release/VideoNote-Taker.zip
```

Запуск в режиме разработки: `npm run dev:backend` и `npm run dev:extension` (затем загрузить `extension/dist` в Chrome).

Требования: Node.js 20+, `yt-dlp` и `ffmpeg` в `PATH` (для YouTube yt-dlp использует Node как JS-движок).
