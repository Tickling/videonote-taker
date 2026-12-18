// Сквозная проверка в настоящем Chromium с загруженным расширением.
// Backend настоящий; yt-dlp и Groq — поддельные (доступа к YouTube/Groq из CI нет).
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'e2e', 'output');
const CHROME = process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
// E2E_STORE=1 — проверка версии для Chrome Web Store (только YouTube, без сервера)
const STORE = process.env.E2E_STORE === '1';
const LLM_PORT = 4010;
const BACKEND_PORT = 3000;
mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'vnt-e2e-'));
const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok });
  console.log(`${ok ? '✅' : '❌'} ${name}${extra ? ` — ${extra}` : ''}`);
};

// ---------- поддельный Groq (OpenAI-совместимый) ----------
const SUMMARY = {
  ideas: [
    '**Переменная** — имя, ссылающееся на значение; тип определяется автоматически',
    '**Отступы** — часть синтаксиса Python',
    'Хорошая функция делает **одну вещь** и имеет понятное имя',
  ],
  shortResume: 'Вводный урок по Python: **переменные, типы данных, списки**, условия, циклы и функции.\n\nГлавная мысль — **пишите понятный код**, ведь его читают чаще, чем пишут.',
  topics: [
    { title: 'Переменные и типы данных', timestamp: 3.5, text: 'Переменная — **имя для значения**. Тип Python определяет сам: **int, float, str, bool**.' },
    { title: 'Списки, условия и циклы', timestamp: 24.5, text: 'Индексы списков **начинаются с нуля**. Блоки кода задаются **отступами**.' },
    { title: 'Функции', timestamp: 42, text: 'Хорошая функция **делает одну вещь** и называется понятно.' },
  ],
  timecodes: [
    { text: 'Переменные', timestamp: 3.5 },
    { text: 'Типы данных: int, float, str, bool', timestamp: 14 },
    { text: 'Списки и индексы с нуля', timestamp: 24.5 },
    { text: 'Условия и отступы', timestamp: 28 },
    { text: 'Циклы for и while', timestamp: 35 },
    { text: 'Функции', timestamp: 42 },
  ],
  furtherReading: [
    { title: 'Марк Лутц «Изучаем Python»', why: 'подробно про типы и функции' },
    { title: 'docs.python.org/3/tutorial', why: 'официальный учебник' },
  ],
  example: 'Функция, которая считает сумму списка:\n```python\ndef total(items):\n    return sum(items)\n\nprint(total([1, 2, 3]))  # 6\n```',
};
const INTERVIEW = {
  ideas: ['Понятный код важнее короткого: его читают чаще, чем пишут', 'Начинать стоит с переменных, списков и функций', 'Ошибки новичков — от невнимания к отступам'],
  quotes: [{ text: 'Код читают чаще, чем пишут', timestamp: 49 }],
  conclusions: ['Пишите код так, чтобы его понял коллега', 'Учите основы на маленьких примерах'],
  timecodes: SUMMARY.timecodes,
  shortResume: 'Беседа о Python',
};
const llmCalls = [];
const llm = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? '*');
  if (req.method === 'OPTIONS') return res.end();
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    llmCalls.push({ path: req.url, auth: req.headers.authorization });
    res.setHeader('Content-Type', 'application/json');
    // Как в октябре 2026: llama-3.3-70b-versatile отключена, gpt-oss-120b «недоступна» для этого ключа
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({ object: 'list', data: ['whisper-large-v3', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'].map((id) => ({ id, object: 'model' })) }));
    if (req.url.endsWith('/chat/completions')) {
      const model = JSON.parse(body || '{}').model;
      llmCalls.push({ path: 'model', auth: model });
      if (model !== 'openai/gpt-oss-20b') {
        res.statusCode = 404;
        return res.end(JSON.stringify({ error: { message: `The model \`${model}\` does not exist or you do not have access to it.`, type: 'invalid_request_error', code: 'model_not_found' } }));
      }
      // Автоопределение типа: отдельный маленький запрос до конспекта
      if (body.includes('определяешь жанр видео')) {
        llmCalls.push({ path: 'detect-type', auth: null });
        return res.end(JSON.stringify({ id: 'd', object: 'chat.completion', created: 0, model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: '{"type":"educational","reason":"урок программирования"}' } }] }));
      }
      const isInterview = body.includes('ИНТЕРВЬЮ');
      return res.end(JSON.stringify({ id: 'c', object: 'chat.completion', created: 0, model: 'llama-3.3-70b-versatile', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(isInterview ? INTERVIEW : SUMMARY) } }] }));
    }
    res.statusCode = 404;
    res.end('{}');
  });
});
await new Promise((r) => llm.listen(LLM_PORT, '127.0.0.1', r));

// ---------- тестовое видео ----------
const video = join(tmp, 'video.webm');
// Кадр «урока» (для скриншотов магазина); без шрифтов DejaVu — тестовая таблица
const BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const MONO = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf';
const lessonFilter = [
  'drawbox=x=0:y=0:w=1280:h=8:color=0xf97316:t=fill',
  `drawtext=fontfile=${BOLD}:text='Основы Python':fontcolor=white:fontsize=72:x=80:y=120`,
  `drawtext=fontfile=${BOLD}:text='Урок 1 · Переменные и функции':fontcolor=0x94a3b8:fontsize=36:x=80:y=220`,
  'drawbox=x=80:y=320:w=760:h=260:color=0x1e293b:t=fill',
  `drawtext=fontfile=${MONO}:text='def total(items)\\:':fontcolor=0xfbbf24:fontsize=36:x=120:y=360`,
  `drawtext=fontfile=${MONO}:text='return sum(items)':fontcolor=0xe2e8f0:fontsize=36:x=210:y=420`,
  `drawtext=fontfile=${MONO}:text='print(total([1, 2, 3]))  # 6':fontcolor=0x86efac:fontsize=36:x=120:y=480`,
  "drawtext=fontfile=" + MONO + ":text='%{pts\\:hms}':fontcolor=0x475569:fontsize=24:x=1100:y=670",
].join(',');
const videoSource = existsSync(BOLD) ? ['-f', 'lavfi', '-i', 'color=c=0x0f172a:s=1280x720:r=10:d=60', '-vf', lessonFilter] : ['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=60'];
execFileSync('ffmpeg', ['-loglevel', 'error', ...videoSource.slice(0, 4), '-f', 'lavfi', '-i', 'sine=frequency=330:duration=60', ...videoSource.slice(4), '-c:v', 'libvpx', '-b:v', '300k', '-c:a', 'libopus', '-shortest', video]);
const audio = join(tmp, 'audio.mp3');
// Аудиодорожка для поддельного плеера YouTube, который грузит звук через MediaSource (как настоящий)
const audioWebm = join(tmp, 'audio.webm');
execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=520:duration=30', '-c:a', 'libopus', '-b:a', '48k', '-f', 'webm', audioWebm]);
execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', audio]);

// ---------- backend ----------
const backend = spawn(process.execPath, [join(root, 'backend', 'dist', 'server.js')], {
  env: {
    ...process.env,
    PORT: String(BACKEND_PORT),
    LOG_LEVEL: 'warn',
    DATABASE_PATH: join(tmp, 'db.sqlite'),
    TMP_DIR: join(tmp, 'work'),
    YTDLP_PATH: join(root, 'backend', 'test', 'fixtures', 'fake-yt-dlp.mjs'),
    FAKE_VTT_FILE: join(root, 'e2e', 'fixtures', 'lesson.ru.vtt'),
    FAKE_TITLE: 'Основы Python за 10 минут',
    FAKE_DURATION: '60',
    FAKE_AUDIO_FILE: audio,
  },
  stdio: ['ignore', 'inherit', 'inherit'],
});
for (let i = 0; i < 50; i += 1) {
  try {
    if ((await fetch(`http://localhost:${BACKEND_PORT}/api/health`)).ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 200));
}

// ---------- браузер с расширением ----------
const extPath = join(root, 'extension', STORE ? 'dist-store-e2e' : 'dist-e2e');
if (!existsSync(join(extPath, 'manifest.json'))) throw new Error(`Соберите e2e-версию: npm run ${STORE ? 'build:store-e2e' : 'build:e2e'} -w extension`);
const context = await chromium.launchPersistentContext(join(tmp, 'profile'), {
  executablePath: CHROME,
  // chrome.downloads недоступен в headless — запускаем с экраном (xvfb-run в CI)
  headless: !process.env.DISPLAY,
  env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
  viewport: { width: 1280, height: 800 },
  acceptDownloads: true,
  args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`, '--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];
const watch = (page) => page.on('console', (m) => m.type() === 'error' && errors.push(`${page.url().slice(0, 60)}: ${m.text()}`));

// ---------- поддельный YouTube: страница, данные плеера, панель «Расшифровка», субтитры ----------
const lessonLines = readFileSync(join(root, 'e2e', 'fixtures', 'lesson.ru.vtt'), 'utf8')
  .split('\n\n')
  .map((b) => b.split('\n'))
  .filter((l) => l[0]?.includes('-->'))
  .map((l, i) => ({ start: i * 3.5, text: i === 0 ? 'Привет из браузера! Сегодня разберём основы Python.' : l[1] }));
const ytCalls = [];
function playerResponse(id, withCaptions) {
  return {
    videoDetails: { videoId: id, title: id === 'capture0001' ? 'Списки и словари в Python' : 'Основы Python за 10 минут', lengthSeconds: '60' },
    ...(withCaptions
      ? { captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: `https://www.youtube.com/api/timedtext?v=${id}&lang=ru`, languageCode: 'ru', name: { simpleText: 'Русский' } }] } } }
      : {}),
  };
}
function msePlayerPage(id) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Подкаст через браузер - YouTube</title></head>
<body style="background:#0f0f0f;color:#fff"><div id="movie_player" class="html5-video-player"><video class="html5-main-video" muted autoplay style="width:640px"></video></div>
<h1>Подкаст через браузер</h1>
<script>
const player = document.getElementById('movie_player');
const v = player.querySelector('video');
let bytes = null;
window.__loads = 0;
function load() {
  window.__loads += 1;
  const ms = new MediaSource();
  v.src = URL.createObjectURL(ms);
  ms.addEventListener('sourceopen', () => {
    const sb = ms.addSourceBuffer('audio/webm; codecs="opus"');
    ms0 = ms; sb0 = sb;
    let off = 0;
    const step = () => {
      if (sb !== sb0 || window.__loads > 1 && reuse) return;
      if (off >= bytes.byteLength) { ms.endOfStream(); return; }
      const end = Math.min(off + 8192, bytes.byteLength);
      sb.appendBuffer(new Uint8Array(bytes, off, end - off));
      off = end;
    };
    sb.addEventListener('updateend', step);
    step();
  }, { once: true });
  v.play().catch(() => {});
}
player.getVideoData = () => ({ video_id: '${id}' });
// «reuse»: как плеер, который при перезапуске оставляет свой буфер и не присылает заголовок потока заново
let ms0 = null, sb0 = null;
const reuse = '${id}'.includes('reuse');
player.loadVideoById = () => {
  if (!reuse || !sb0) return load();
  window.__loads += 1;
  const u8 = new Uint8Array(bytes);
  let off = 0;
  for (let i = 0; i < u8.length - 3; i += 1) if (u8[i] === 0x1f && u8[i + 1] === 0x43 && u8[i + 2] === 0xb6 && u8[i + 3] === 0x75) { off = i; break; }
  sb0.remove(0, Infinity);
  sb0.addEventListener('updateend', function step() {
    if (off >= bytes.byteLength) { sb0.removeEventListener('updateend', step); if (ms0.readyState === 'open') ms0.endOfStream(); return; }
    const end = Math.min(off + 8192, bytes.byteLength);
    sb0.appendBuffer(new Uint8Array(bytes, off, end - off));
    off = end;
  });
  v.currentTime = 0;
  v.play().catch(() => {});
};
player.setPlaybackQualityRange = () => {};
player.pauseVideo = () => v.pause();
fetch('/e2e-audio.webm').then((r) => r.arrayBuffer()).then((b) => { bytes = b; load(); });
</script></body></html>`;
}

function watchPage(id) {
  if (id.startsWith('msepod')) return msePlayerPage(id);
  const withCaptions = !/^(nosubs|nocaps)/.test(id);
  const known = id === 'lesson0001' || id === 'capture0001' || /^(nosubs|nocaps|broken)/.test(id);
  const data = withCaptions ? { engagementPanels: [{ x: { getTranscriptEndpoint: { params: `P_${id}` } } }] } : {};
  const title = id === 'capture0001' ? 'Списки и словари в Python' : 'Основы Python за 10 минут';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title} - YouTube</title>
<style>body{margin:0;background:#0f0f0f;color:#fff;font-family:Roboto,Arial,sans-serif}header{height:56px;display:flex;align-items:center;padding:0 24px;font-weight:bold;font-size:20px}
header span{color:#f00}main{padding:0 24px}video{width:820px;border-radius:12px;background:#000}h1{font-size:20px}.ytp-subtitles-button{margin:8px 0;padding:4px 10px}</style>
<script>var ytcfg={"INNERTUBE_API_KEY":"FAKEKEY","INNERTUBE_CLIENT_VERSION":"2.20260101.00.00"};</script>
${known ? `<script>var ytInitialPlayerResponse = ${JSON.stringify(playerResponse(id, withCaptions))};</script><script>var ytInitialData = ${JSON.stringify(data)};</script>` : ''}
</head><body><header><span>▶</span>&nbsp;YouTube</header><main><video controls autoplay muted loop></video>
<div><button class="ytp-subtitles-button" aria-pressed="false">CC</button></div><h1>${title}</h1><p style="color:#aaa">Канал «Код с нуля» · 120 тыс. просмотров</p></main>
<script>
fetch("/e2e-video.webm").then(r=>r.blob()).then(b=>{document.querySelector("video").src=URL.createObjectURL(b)});
// как настоящий плеер: при включении субтитров сам загружает их (с подписью pot)
document.querySelector('.ytp-subtitles-button').addEventListener('click', (e) => {
  const on = e.target.getAttribute('aria-pressed') !== 'true';
  e.target.setAttribute('aria-pressed', String(on));
  if (on && !'${id}'.startsWith('broken')) { const x = new XMLHttpRequest(); x.open('GET', '/api/timedtext?v=${id}&lang=ru&fmt=json3&pot=SIGNED'); x.send(); }
});
</script></body></html>`;
}
await context.route('https://www.youtube.com/**', async (route) => {
  const url = new URL(route.request().url());
  const id = url.searchParams.get('v') ?? '';
  if (url.pathname === '/e2e-audio.webm') return route.fulfill({ status: 200, contentType: 'audio/webm', body: readFileSync(audioWebm) });
  if (url.pathname === '/e2e-video.webm') return route.fulfill({ status: 200, contentType: 'video/webm', body: readFileSync(video) });
  if (url.pathname === '/youtubei/v1/get_transcript') {
    const params = JSON.parse(route.request().postData() ?? '{}').params ?? '';
    ytCalls.push(`get_transcript ${params}`);
    if (params !== 'P_lesson0001') return route.fulfill({ status: 403, body: '{}' });
    const initialSegments = lessonLines.map((l) => ({ transcriptSegmentRenderer: { startMs: String(l.start * 1000), endMs: String(l.start * 1000 + 3400), snippet: { runs: [{ text: l.text }] } } }));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ actions: [{ updateEngagementPanelAction: { content: { transcriptRenderer: { content: { transcriptSearchPanelRenderer: { body: { transcriptSegmentListRenderer: { initialSegments } } } } } } } }] }) });
  }
  if (url.pathname === '/api/timedtext') {
    ytCalls.push(`timedtext ${url.search}`);
    // без подписи pot YouTube отдаёт пустой ответ — как в реальности
    if (!url.searchParams.get('pot')) return route.fulfill({ status: 200, body: '' });
    const events = ['Перехвачено у плеера: первая фраза', 'вторая фраза про функции'].map((t, i) => ({ tStartMs: i * 4000, dDurationMs: 3500, segs: [{ utf8: t }] }));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ events }) });
  }
  return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: watchPage(id) });
});

let sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
// Перехватываем chrome.downloads.download в service worker, чтобы видеть запрошенное имя файла
await sw.evaluate(() => {
  const original = chrome.downloads.download.bind(chrome.downloads);
  globalThis.__downloads = [];
  chrome.downloads.download = (options) => {
    const entry = { name: options.filename, id: null };
    globalThis.__downloads.push(entry);
    return original(options).then((id) => ((entry.id = id), id));
  };
});
async function nextDownload(trigger) {
  const worker = context.serviceWorkers()[0];
  const before = await worker.evaluate(() => globalThis.__downloads.length);
  await trigger();
  for (let i = 0; i < 100; i += 1) {
    const item = await worker.evaluate(async (n) => {
      const entry = globalThis.__downloads[n];
      if (!entry || entry.id === null) return null;
      const [item] = await chrome.downloads.search({ id: entry.id });
      return item?.state === 'complete' ? { path: item.filename, name: entry.name } : null;
    }, before);
    if (item) return item;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('download did not complete');
}
const extId = new URL(sw.url()).host;
check('расширение загружено', Boolean(extId), extId);

// 1. Настройки (открываются сами при установке)
await new Promise((r) => setTimeout(r, 1000));
let settings = context.pages().find((p) => p.url().includes('settings'));
check('при установке открылись настройки', Boolean(settings));
settings ??= await context.newPage();
watch(settings);
await settings.goto(`chrome-extension://${extId}/src/ui/settings/index.html`);
await settings.setViewportSize({ width: 900, height: 1300 });
await settings.getByText('Текущий: ').first().waitFor();
await settings.screenshot({ path: join(out, '1-settings.png'), fullPage: true });
if (STORE) {
  check('магазин: в настройках нет сервера и локального Whisper', (await settings.getByText('Адрес сервера VideoNote').count()) === 0 && (await settings.getByText('Локальный Whisper').count()) === 0);
} else {
  await settings.getByRole('button', { name: 'Проверить' }).click();
  await settings.getByText('Сервер работает').waitFor({ timeout: 10000 });
  check('настройки: проверка сервера', true);
}
await settings.getByPlaceholder('gsk_...').fill('gsk_e2e_test_key');
await settings.getByRole('button', { name: 'Сохранить' }).click();
await settings.getByText('Настройки сохранены ✅').waitFor({ timeout: 10000 });
check('настройки: после сохранения — «Вернуться к видео» и подсказка, что вкладку можно закрыть', (await settings.getByRole('button', { name: /Вернуться к видео/ }).count()) === 1 && (await settings.getByText('Эту вкладку можно закрыть').count()) === 1);
{
  const how = settings.getByTestId('how-to-use');
  await how.getByText('Word, Markdown или «Копировать»').click();
  await how.getByText('Типы видео — что попадёт в конспект').click();
  const text = (await how.textContent()) ?? '';
  await how.screenshot({ path: join(out, '2c-settings-how-to-use.png') });
  check('настройки: раздел «Как пользоваться» — нейросети, типы видео, Word vs Markdown', text.includes('Зачем нейросети') && text.includes('Обучающий') && text.includes('Obsidian') && text.includes('Google Gemini'));
  check('настройки: «Отмена» подсказывает возврат на прежнюю вкладку', ((await settings.getByRole('button', { name: 'Отмена' }).getAttribute('title')) ?? '').includes('вернуться на вкладку'));
  await how.getByText('Word, Markdown или «Копировать»').click();
  await how.getByText('Типы видео — что попадёт в конспект').click();
}
check('настройки: главные кнопки — конспект / подкаст / обе (по умолчанию конспект)', (await settings.getByTestId('main-actions').locator('input').count()) === 3 && (await settings.getByTestId('main-actions').locator('input').first().isChecked()));
check('настройки: выбор, что показывать в окне расширения (по умолчанию всё)', (await settings.getByTestId('popup-tabs').locator('input:checked').count()) === 4);
check('настройки: ключ Groq проверен и сохранён', llmCalls.some((c) => c.path.endsWith('/models') && c.auth === 'Bearer gsk_e2e_test_key'));
await settings.screenshot({ path: join(out, '2-settings-saved.png'), fullPage: true });
{
  const free = await settings.getByText('Бесплатно', { exact: true }).count();
  const names = await Promise.all(['Google Gemini', 'OpenRouter', 'Cerebras', 'Mistral'].map((n) => settings.locator(`[data-provider] >> text=${n}`).count()));
  const options = await settings.getByTestId('model-select').locator('option').allTextContents();
  check(
    'настройки: бесплатные нейросети из коробки, модели с пометкой «бесплатно»',
    free >= 4 && (await settings.getByText('Пробно $5', { exact: true }).count()) - (await settings.getByTestId('how-to-use').getByText('Пробно $5', { exact: true }).count()) === 1 && (await settings.getByTestId('reset-info').count()) >= 6 && names.every((n) => n > 0) && options.some((o) => o.includes('GPT-OSS 120B') && o.includes('бесплатно')) && options[0].includes('Авто'),
    `бесплатных: ${free}, моделей Groq: ${options.length - 2}`,
  );
  // Переключение на Gemini: появляется его инструкция и модели
  await settings.locator('[data-provider="gemini"]').click();
  await settings.getByText('Как получить бесплатный ключ Google Gemini').waitFor();
  const geminiOptions = await settings.getByTestId('model-select').locator('option').allTextContents();
  const resetLine = (await settings.getByText(/следующее в \d\d:\d\d \(через/).first().textContent()) ?? '';
  check('настройки: у Gemini свои модели, инструкция, срок и время обновления лимита', geminiOptions.some((o) => o.includes('Gemini 2.5 Flash')) && (await settings.getByText('aistudio.google.com/apikey', { exact: false }).count()) > 0 && (await settings.getByText('Бессрочно, без карты').count()) > 0 && resetLine.length > 0, resetLine.slice(resetLine.indexOf('следующее')));
  await settings.getByRole('button', { name: 'Сохранить' }).click();
  await settings.getByText('нужен ключ — инструкция ниже').waitFor();
  check('настройки: без ключа Gemini сохранить нельзя — подсказка', true);
  await settings.screenshot({ path: join(out, '2b-settings-gemini.png'), fullPage: true });
  await settings.getByRole('button', { name: 'Отмена' }).click();
}

// Неверный формат адреса сервера → ошибка
if (!STORE) {
  await settings.locator('input.font-mono').last().fill('localhost:3000');
  await settings.getByRole('button', { name: 'Сохранить' }).click();
  await settings.getByText('должен начинаться с http').waitFor();
  check('настройки: валидация адреса сервера', true);
  await settings.getByRole('button', { name: 'Отмена' }).click();
}

// 2. Страница видео → sidebar → конспект
const page = await context.newPage();
watch(page);
await page.goto('https://www.youtube.com/watch?v=lesson0001');
await page.bringToFront();
await page.locator('video').evaluate((v) => new Promise((r) => (v.readyState >= 2 ? r() : v.addEventListener('loadeddata', r, { once: true }))));
const launcher = page.locator('#videonote-taker-root .launcher');
await launcher.waitFor({ state: 'visible', timeout: 10000 });
check('кнопка расширения на странице видео', true);
await launcher.click();
const sidebar = page.frameLocator('#videonote-taker-root iframe.panel');
await sidebar.getByRole('button', { name: /Создать конспект/ }).first().click();
await sidebar.getByText('Помощь от ИИ: что почитать по теме', { exact: true }).waitFor({ timeout: 30000 });
check('конспект создан (субтитры YouTube из браузера + Groq)', ytCalls.includes('get_transcript P_lesson0001'), ytCalls.join(' | '));
const triedModels = llmCalls.filter((c) => c.path === 'model').map((c) => c.auth);
check('отключённая модель Groq → автоматически выбрана доступная', triedModels[0] === 'openai/gpt-oss-120b' && triedModels.includes('openai/gpt-oss-20b'), [...new Set(triedModels)].join(' → '));
await page.screenshot({ path: join(out, '3-sidebar-summary.png') });
check(
  'тип видео определён автоматически («Авто» по умолчанию)',
  llmCalls.some((c) => c.path === 'detect-type') && (await sidebar.getByText(/определён автоматически/).count()) > 0,
);
check(
  'читаемый конспект: «Подробно по темам» и главное жирным',
  (await sidebar.getByText('Подробно по темам', { exact: true }).count()) === 1 && (await sidebar.locator('section strong').count()) >= 5,
  `жирных фрагментов: ${await sidebar.locator('section strong').count()}`,
);

// Клик по таймкоду перематывает видео
await sidebar.getByRole('link', { name: '00:42' }).first().click();
await page.waitForTimeout(400);
const t = await page.locator('video').evaluate((v) => v.currentTime);
check('клик по таймкоду перематывает видео', t >= 41 && t < 46, `currentTime=${t.toFixed(1)}`);

// Скриншот кадра кнопкой 📷 и «горячей клавишей» (команда из background)
await sidebar.getByTitle('Скриншот кадра (Ctrl+Shift+S)').click();
await sidebar.getByAltText(/Скриншот \d\d:\d\d/).first().waitFor({ timeout: 10000 });
check('скриншот кадра по кнопке', true);
sw = context.serviceWorkers()[0];
await sw.evaluate(async () => {
  // Как в обработчике chrome.commands: активная вкладка
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  await chrome.tabs.sendMessage(tab.id, { type: 'take-screenshot' });
});
await page.waitForTimeout(1500);
const shots = await sidebar.getByAltText(/Скриншот \d\d:\d\d/).count();
check('скриншот по команде Ctrl+Shift+S (обработчик content script)', shots === 2, `${shots} шт.`);
await sidebar.getByPlaceholder('Комментарий…').first().fill('Схема переменных');
await sidebar.getByPlaceholder('Комментарий…').first().blur();
await page.waitForTimeout(300);
await page.screenshot({ path: join(out, '4-sidebar-screenshots.png') });

await sidebar.getByRole('tab', { name: /Транскрипт/ }).click();
await sidebar.getByText('Начнём с переменных').waitFor();
check('транскрипт получен через браузер (панель «Расшифровка»)', await sidebar.getByText('Привет из браузера!').count() > 0);
await page.screenshot({ path: join(out, '5-sidebar-transcript.png') });

// Экспорт в Word и Markdown
const { path: docxPath, name: docxName } = await nextDownload(() => sidebar.getByRole('button', { name: 'Word' }).click());
const zip = await JSZip.loadAsync(readFileSync(docxPath));
const xml = await zip.file('word/document.xml').async('string');
// одинаковые кадры Word хранит одним файлом — считаем вставленные картинки в тексте
const media = (xml.match(/<w:drawing>/g) ?? []).length;
check('экспорт Word: темы, жирное главное, отметка автоопределения', xml.includes('Подробно по темам') && xml.includes('определён автоматически') && /<w:b\/>[\s\S]{0,200}пишите понятный код/.test(xml));
check('экспорт Word: разделы обучающего видео, скриншоты, без транскрипта', xml.includes('Основы Python') && xml.includes('Помощь от ИИ: пример') && !xml.includes('Начнём с переменных') && media === 2 && docxName === 'Основы Python за 10 минут.docx', `${docxName}, картинок: ${media}`);
copyFileSync(docxPath, join(out, 'example.docx'));
const { path: mdPath, name: mdName } = await nextDownload(() => sidebar.getByRole('button', { name: 'Markdown' }).click());
const md = readFileSync(mdPath, 'utf8');
check('экспорт Markdown со ссылками на таймкоды', mdName.endsWith('.md') && md.includes('](https://www.youtube.com/watch?v=lesson0001&t=42s)') && md.includes('Схема переменных'), mdName);
copyFileSync(mdPath, join(out, 'example.md'));

// Пересоздать конспект как «Интервью»
await sidebar.getByRole('tab', { name: 'Конспект' }).click();
await sidebar.getByLabel('Тип видео для пересоздания').selectOption('interview');
await sidebar.getByRole('button', { name: /Пересоздать/ }).click();
await sidebar.getByText('Понятный код важнее короткого: его читают чаще, чем пишут').waitFor({ timeout: 15000 });
check('пересоздание как «Интервью»: идеи, цитаты, выводы, таймкоды', (await sidebar.getByText('Выводы', { exact: true }).count()) === 1 && (await sidebar.getByText('Главные цитаты', { exact: true }).count()) === 1);
await page.screenshot({ path: join(out, '3b-sidebar-interview.png') });

// Real-time без Whisper → понятное объяснение
await sidebar.getByRole('button', { name: /Запись в реальном времени/ }).click();
await sidebar.getByText(/Для записи в реальном времени нужен Whisper/).waitFor({ timeout: 10000 });
check('real-time без ключа OpenAI → понятная подсказка', true);

// Видео, где работают только субтитры самого плеера (как при защите pot)
const capturePage = await context.newPage();
watch(capturePage);
await capturePage.goto('https://www.youtube.com/watch?v=capture0001');
await capturePage.bringToFront();
await capturePage.locator('#videonote-taker-root .launcher').click();
const captureSidebar = capturePage.frameLocator('#videonote-taker-root iframe.panel');
await captureSidebar.getByRole('button', { name: /Создать конспект/ }).first().click();
await captureSidebar.getByText('Таймкоды', { exact: true }).waitFor({ timeout: 30000 });
await captureSidebar.getByRole('tab', { name: /Транскрипт/ }).click();
await captureSidebar.getByText('Перехвачено у плеера: первая фраза').waitFor({ timeout: 10000 });
const ccState = await capturePage.locator('.ytp-subtitles-button').getAttribute('aria-pressed');
check('субтитры перехвачены у плеера, кнопка CC вернулась в исходное состояние', ccState === 'false', `aria-pressed=${ccState}`);
await capturePage.close();

// YouTube, где не сработал ни один способ: быстрая понятная ошибка с причинами, сервер не вызывается
const brokenPage = await context.newPage();
watch(brokenPage);
await brokenPage.goto('https://www.youtube.com/watch?v=broken0001');
await brokenPage.bringToFront();
await brokenPage.locator('#videonote-taker-root .launcher').click();
const brokenSidebar = brokenPage.frameLocator('#videonote-taker-root iframe.panel');
const brokenStarted = Date.now();
await brokenSidebar.getByRole('button', { name: /Создать конспект/ }).first().click();
const brokenError = brokenSidebar.getByText(/Не удалось получить субтитры YouTube/);
await brokenError.waitFor({ timeout: 30000 });
// Длинная ошибка свёрнута: раскрываем, как сделал бы пользователь
const more = brokenSidebar.getByRole('alert').filter({ hasText: /Не удалось получить субтитры YouTube/ }).getByRole('button', { name: /Подробнее|Показать полностью/ });
const collapsed = (await more.count()) > 0;
if (collapsed) await more.click();
const brokenText = (await brokenError.textContent()) ?? '';
check('YouTube без доступных субтитров → быстрая ошибка с причинами, без зависания', Date.now() - brokenStarted < 25000 && brokenText.includes('панель') && brokenText.includes('плеер') && collapsed, brokenText.slice(brokenText.indexOf('строку:') + 8, brokenText.indexOf('строку:') + 160));
await brokenPage.screenshot({ path: join(out, '9-youtube-error.png') });
await brokenPage.close();

// 3. Popup: видео без субтитров, история
const popup = await context.newPage();
watch(popup);
await popup.setViewportSize({ width: 400, height: 590 });
await popup.goto(`chrome-extension://${extId}/src/ui/popup/index.html`);
await popup.getByPlaceholder(/YouTube/).fill('https://www.youtube.com/watch?v=nosubs0001');
await popup.getByText('✓ YouTube').waitFor();
await popup.getByRole('button', { name: /Создать конспект/ }).click();
await popup.getByText(/нет автосубтитров/).waitFor({ timeout: 15000 });
check('popup: видео без субтитров → подсказка добавить ключ', true);
await popup.screenshot({ path: join(out, '6-popup-no-subtitles.png') });

await popup.getByPlaceholder(/YouTube/).fill('https://rutube.ru/video/c6cc4d620b1d4338901770a44b3e82f4/');
if (STORE) {
  await popup.getByText('пока только YouTube').waitFor();
  check('магазин: ссылка Rutube → «пока только YouTube», кнопка неактивна', await popup.getByRole('button', { name: /Создать конспект/ }).isDisabled());
} else {
  await popup.getByText('✓ Rutube').waitFor();
  check('popup: автоопределение платформы Rutube', true);
  await popup.getByPlaceholder(/YouTube/).fill('https://vk.com/video-999_1');
  await popup.getByRole('button', { name: /Создать конспект/ }).click();
  await popup.getByText(/функция Pro/).waitFor({ timeout: 15000 });
  check('popup: VK без Pro → объяснение и кнопка «Попробовать Pro»', (await popup.getByRole('button', { name: /Попробовать Pro/ }).count()) === 1);
}

// Pro: тарифы, пробный период, ввод ключа (ключ выпускает тот же скрипт, что у автора, тестовой подписью)
{
  const blocked = await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'create-podcast', url: 'https://www.youtube.com/watch?v=lesson0001' }));
  check('без Pro подкаст не запускается и в обход кнопки', blocked?.ok === false && blocked.error?.code === 'PRO_REQUIRED', JSON.stringify(blocked?.error?.code));
  await settings.bringToFront();
  await settings.reload();
  const section = settings.getByTestId('pro-section');
  await section.waitFor();
  const tariffs = await section.getByTestId('tariff').count();
  const gifts = await section.getByText(/в подарок/).count();
  check('настройки: раздел Pro — 4 тарифа, у «1 год» и «2 года» подарочные месяцы', tariffs === 4 && gifts === 2, `${tariffs} тарифов, подарков: ${gifts}`);
  await section.getByTestId('start-trial').click();
  await section.getByTestId('pro-status').getByText('Пробный Pro').waitFor();
  check('настройки: «Попробовать 7 дней бесплатно» включает пробный Pro', (await section.getByTestId('start-trial').count()) === 0);
  await section.getByTestId('pro-key').fill('VNT1-ZmFrZQ.ZmFrZQ');
  await section.getByTestId('pro-activate').click();
  await section.getByText(/не подходит|повреждён/).waitFor();
  const { issueKey, makePayload } = await import(pathToFileURL(join(root, 'scripts', 'license.mjs')).href);
  const ownerKey = issueKey(readFileSync(join(root, 'e2e', 'fixtures', 'test-license-key.pem'), 'utf8'), makePayload('owner', { name: 'Автор' }));
  await section.getByTestId('pro-key').fill(ownerKey);
  await section.getByTestId('pro-activate').click();
  await section.getByTestId('pro-status').getByText('Ключ владельца').waitFor();
  await section.screenshot({ path: join(out, '1b-settings-pro.png') });
  check('настройки: поддельный ключ отклонён, ключ владельца включает Pro навсегда', (await section.getByTestId('tariff').count()) === 0);
  await popup.bringToFront();
}
if (!STORE) {
  await popup.getByPlaceholder(/YouTube/).fill('https://vk.com/video-999_1');
  await popup.getByRole('button', { name: /Создать конспект/ }).click();
  await popup.getByText(/приватное/).waitFor({ timeout: 15000 });
  check('popup: с Pro — приватное видео VK (через сервер) → понятная ошибка', true);
}

await popup.getByPlaceholder(/YouTube/).fill('https://youtu.be/lesson0001');
await popup.getByText('Основы Python за 10 минут').first().waitFor();
await popup.waitForTimeout(500);
await popup.screenshot({ path: join(out, '7-popup-note.png') });
check('popup: показывает готовый конспект по ссылке', true);
{
  const brief = await popup.getByTestId('brief').locator('li').count();
  const buttons = popup.getByTestId('note-sections').getByRole('button');
  check(
    'popup: «Кратко» (3 мысли) в окне, внизу кнопки «Конспект», «Транскрипт», «Скриншоты» и нижнее меню',
    brief === 3 && (await buttons.count()) === 3 && (await popup.getByRole('tab', { name: /Новый конспект/ }).count()) === 1,
    `мыслей: ${brief}, кнопок: ${await buttons.count()}`,
  );
  await buttons.filter({ hasText: 'Конспект' }).click();
  await popup.getByTestId('note-section').waitFor();
  await popup.waitForTimeout(300);
  await popup.screenshot({ path: join(out, '7a-popup-section.png') });
  const opened = (await popup.getByRole('tab', { name: /^Конспект$/ }).getAttribute('aria-selected')) === 'true';
  await popup.getByRole('button', { name: /Назад/ }).click();
  check('popup: раздел «Конспект» открывается внутри окна, «Назад» возвращает', opened && (await popup.getByTestId('note-sections').count()) === 1);
}
{
  const speed = (await popup.getByTestId('speed-line').textContent()) ?? '';
  check('popup: под «Нейросеть» сразу видно время на это видео', /(≈|<) ?\d+ мин/.test(speed), speed);
  const advice = popup.getByTestId('provider-advice');
  await popup.getByTestId('compare-toggle').click();
  await popup.screenshot({ path: join(out, '7b-popup-advice.png') });
  const adviceText = (await advice.textContent()) ?? '';
  check('popup: подсказка «что быстрее для этого видео» с оценкой времени', adviceText.includes('Google Gemini') && adviceText.includes('быстрее всех бесплатных') && /мин/.test(adviceText));
  await popup.getByTestId('compare-toggle').click();
  const sw = popup.getByTestId('model-quick-switch');
  const labels = await sw.locator('option').allTextContents();
  await sw.selectOption('groq|openai/gpt-oss-20b');
  await settings.reload();
  await settings.getByText('Текущий: ').first().waitFor();
  const current = await settings.getByText('Текущий: ').nth(1).textContent();
  check('popup: быстрое переключение модели сохраняется в настройках', labels.some((l) => l.includes('(бесплатно)')) && current.includes('GPT-OSS 20B'), current);
  await sw.selectOption('groq|');
}
const { name: popupDocx } = await nextDownload(() => popup.getByRole('button', { name: 'Word' }).click());
check('popup: экспорт Word с правильным именем файла', popupDocx === 'Основы Python за 10 минут.docx', popupDocx);

// Подкаст: по умолчанию кнопки нет; включаем «обе кнопки» и скачиваем аудиодорожку через сервер
{
  const hiddenByDefault = (await popup.getByTestId('create-podcast').count()) === 0;
  await popup.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...settings, mainActions: 'both' } });
  });
  await popup.getByTestId('create-podcast').waitFor();
  const bothShown = (await popup.getByRole('button', { name: /Конспект$/ }).count()) >= 1;
  const { name: podcastFile } = await nextDownload(() => popup.getByTestId('create-podcast').click());
  await popup.getByText('Подкаст сохранён').waitFor({ timeout: 15000 });
  await popup.screenshot({ path: join(out, '7c-popup-podcast.png') });
  check('popup: «Создать подкаст» включается в настройках, по умолчанию только конспект', hiddenByDefault && bothShown);
  check('popup: после готового подкаста кнопку можно нажать снова', await popup.getByTestId('create-podcast').isEnabled());
  check('popup: подкаст — вся аудиодорожка в MP3 скачана с названием видео', podcastFile === 'Основы Python за 10 минут.mp3', podcastFile);
  // Сервер не видит YouTube (VPN только в браузере) — понятное объяснение, что делать
  await popup.getByPlaceholder(/YouTube/).fill('https://www.youtube.com/watch?v=netfail0001');
  await popup.getByTestId('create-podcast').click();
  await popup.getByText(/VPN включён только в браузере/).waitFor({ timeout: 20000 });
  check('popup: подкаст без доступа сервера к YouTube → объяснение про VPN в браузере', true);
  await popup.getByPlaceholder(/YouTube/).fill('https://youtu.be/lesson0001');
  await popup.getByText('Основы Python за 10 минут').first().waitFor();
  await popup.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...settings, mainActions: 'summary' } });
  });

  // Подкаст через браузер: плеер YouTube сам грузит звук (через VPN браузера), сервер не участвует
  for (const podId of ['msepod0001', 'msepodreuse']) {
  const yt = await context.newPage();
  watch(yt);
  await yt.goto(`https://www.youtube.com/watch?v=${podId}`);
  await yt.waitForFunction(() => window.__loads >= 1 && document.querySelector('video').readyState >= 1);
  await yt.bringToFront();
  const browserStarted = Date.now();
  const download = yt.waitForEvent('download', { timeout: 40000 });
  await popup.evaluate(async (id) => {
    const tabs = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
    const tab = tabs.find((t) => t.url.endsWith(id));
    await chrome.runtime.sendMessage({ type: 'create-podcast', url: tab.url, title: 'Подкаст через браузер', tabId: tab.id });
  }, podId);
  const saved = await download;
  const savedBytes = readFileSync(await saved.path());
  let podcastState = null;
  for (let i = 0; i < 50 && podcastState?.status !== 'completed'; i += 1) {
    podcastState = await popup.evaluate(async (key) => (await chrome.storage.local.get(key))[key], `podcast:youtube_${podId}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  const restored = await yt.evaluate(() => ({ rate: document.querySelector('video').playbackRate, loads: window.__loads }));
  check(
    podId === 'msepod0001' ? 'подкаст через браузер: звук плеера YouTube сохранён целиком (байт в байт), быстрее длины видео, без сервера' : 'подкаст через браузер: плеер не прислал заголовок заново — файл всё равно целый',
    saved.suggestedFilename() === 'Подкаст через браузер.webm' && savedBytes.equals(readFileSync(audioWebm)) && podcastState?.method === 'browser' && podcastState?.status === 'completed' && Date.now() - browserStarted < 30000,
    `${saved.suggestedFilename()} ${savedBytes.length}/${readFileSync(audioWebm).length} ${podcastState?.method}/${podcastState?.status} ${Date.now() - browserStarted}ms`,
  );
  if (podId === 'msepod0001') check('подкаст через браузер: после скачивания скорость видео вернулась, плеер перезапускался с начала', restored.rate === 1 && restored.loads === 2, JSON.stringify(restored));
  await yt.close();
  }
  await popup.bringToFront();
}

await popup.getByRole('tab', { name: /История/ }).click();
await popup.getByText('Основы Python за 10 минут').first().waitFor();
await popup.screenshot({ path: join(out, '8-popup-history.png') });
await popup.getByPlaceholder('Поиск по названию и конспекту').fill('нет такого');
await popup.getByText('Ничего не найдено').waitFor();
check('popup: история с поиском', true);

// 4. Гайды открываются
const [guide] = await Promise.all([context.waitForEvent('page'), settings.getByRole('button', { name: /Подробная инструкция для Groq/ }).click()]);
await guide.waitForLoadState();
check('кнопка «Как получить ключ» открывает PDF', guide.url().endsWith('/guides/groq-guide.pdf'), guide.url());

const relevantErrors = errors.filter((e) => !e.includes('favicon') && !/net::ERR|Failed to load resource/.test(e));
check('нет ошибок в консоли расширения', relevantErrors.length === 0, relevantErrors.slice(0, 3).join(' | '));

await context.close();
backend.kill();
llm.close();
rmSync(tmp, { recursive: true, force: true });
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} проверок прошло`);
process.exit(failed ? 1 : 0);
