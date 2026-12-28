// ============================================================================
// Самопроверка «голос сцены» — Фаза 4 «ядро в поток» (решение №33 от
// 28.12.2026, схема v10): пер-сценный авторский голос (style_id — стиль из
// библиотеки стилей книги) + авторская ремарка (author_note), которые
// сохраняются в сцену и подмешиваются в промпт генерации.
//
// Проверяет ПРОИЗВОДСТВЕННЫЙ код (src/main/structure.js setSceneVoice,
// src/main/ai/generate.js, src/main/styles.js, src/main/bookcopy.js,
// src/main/prompts.js) на временной БД и ЛОКАЛЬНОМ мок-сервере Ollama
// (NDJSON). Сеть наружу не нужна.
//
// Покрыто:
//   • схема v10: у scene есть style_id (FK → style, ON DELETE SET NULL) и
//     author_note;
//   • setSceneVoice: сохранение пары «стиль + ремарка», валидация (чужая
//     книга, лимит ремарки, несуществующие сцена/стиль), снятие голоса ('');
//   • разные голоса разных сцен одной главы; дерево структуры отдаёт
//     style_id/style_name сцены;
//   • генерация: голос сцены (без req.styleId) попадает в системный промпт,
//     авторская ремарка — в задание генерации; req.styleId перекрывает голос
//     сцены; сцена без голоса — без блока стиля и ремарки;
//   • удаление стиля: scene.style_id → NULL (ON DELETE SET NULL), ремарка
//     сохраняется;
//   • копирование книги (bookcopy): авторская ремарка переносится, style_id
//     сцен переносится на стили книги-копии.
//
// Запуск: npm run smoke-scene-voice
// ============================================================================

import http from 'node:http';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kabir-voice-smoke-'));
const results = [];
const check = (name, ok, extra = '') => results.push({ name, ok: !!ok, extra });
const log = (m) => console.error(`[шаг] ${m}`);

// --- Мок-сервер Ollama (NDJSON) ----------------------------------------------
const lastRequests = { chat: null };

const server = http.createServer((req, res) => {
  const url = req.url || '';
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    let json = {};
    try {
      json = body ? JSON.parse(body) : {};
    } catch {
      /* тело не JSON — мок не сломается */
    }
    const sendJson = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    };

    if (url === '/api/tags' && req.method === 'GET') {
      return sendJson(200, { models: [{ name: 'mock-model', size: 1234 }] });
    }
    if (url === '/api/chat' && req.method === 'POST') {
      lastRequests.chat = json;
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      const write = (obj) => res.write(JSON.stringify(obj) + '\n');
      write({ message: { role: 'assistant', content: 'Черновик ' }, done: false });
      write({ message: { role: 'assistant', content: 'сцены готов' }, done: false });
      write({ message: { role: 'assistant', content: '' }, done: true, prompt_eval_count: 40, eval_count: 8 });
      return res.end();
    }

    sendJson(404, { error: 'not found' });
  });
});

// --- Перехват событий окна -----------------------------------------------------
const events = [];
const fakeWin = {
  isDestroyed: () => false,
  webContents: {
    send: (channel, payload) => {
      events.push({ ch: channel, payload });
    }
  }
};

function waitEvent(ch, pred, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const iv = setInterval(() => {
      const ev = events.find((e) => e.ch === ch && pred(e.payload));
      if (ev) {
        clearInterval(iv);
        clearTimeout(t);
        resolve(ev.payload);
      }
    }, 20);
    const t = setTimeout(() => {
      clearInterval(iv);
      reject(new Error(`таймаут ожидания события ${ch}`));
    }, timeoutMs);
  });
}

let dbMod = null;
try {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const mockUrl = `http://127.0.0.1:${server.address().port}`;
  log(`мок-сервер: ${mockUrl}`);

  const dbMod_ = require(path.join(root, 'src', 'main', 'db.js'));
  dbMod = dbMod_;
  const secrets = require(path.join(root, 'src', 'main', 'secrets.js'));
  const aiSettings = require(path.join(root, 'src', 'main', 'ai', 'settings.js'));
  const ai = require(path.join(root, 'src', 'main', 'ai', 'index.js'));
  const contextRepo = require(path.join(root, 'src', 'main', 'context.js'));
  const rag = require(path.join(root, 'src', 'main', 'rag.js'));
  const library = require(path.join(root, 'src', 'main', 'library.js'));
  const structure = require(path.join(root, 'src', 'main', 'structure.js'));
  const stylesMod = require(path.join(root, 'src', 'main', 'styles.js'));
  const genMod = require(path.join(root, 'src', 'main', 'ai', 'generate.js'));
  const promptsMod = require(path.join(root, 'src', 'main', 'prompts.js'));
  const bookcopyMod = require(path.join(root, 'src', 'main', 'bookcopy.js'));

  // ==========================================================================
  // 1. Подготовка БД и модулей
  // ==========================================================================
  dbMod.init(tmpDir);
  log('БД: инициализирована');
  secrets.configure({ userDataDir: tmpDir });
  aiSettings.configure({ db: dbMod.handle() });
  promptsMod.configure({ db: dbMod.handle() });
  contextRepo.configure({ db: dbMod.handle() });
  rag.configure({ db: dbMod.handle() });
  ai.configure({ db: dbMod.handle(), ollamaBaseUrl: mockUrl });
  library.configure({ db: dbMod.handle(), assets: path.join(tmpDir, 'assets') });
  structure.configure({ db: dbMod.handle() });
  stylesMod.configure({ db: dbMod.handle() });
  genMod.configure({ db: dbMod.handle(), windowGetter: () => fakeWin, ollamaBaseUrl: mockUrl });
  bookcopyMod.configure({ db: dbMod.handle(), assets: path.join(tmpDir, 'assets') });
  aiSettings.save({ provider: 'ollama', text_model: 'mock-model' });
  log('модули: настроены');

  // --- 1a. Схема v10 -----------------------------------------------------------
  const st = dbMod.status();
  check('схема v10: db.init создал БД user_version=10', st.userVersion === 10 && st.schemaVersion === '10',
    `userVersion=${st.userVersion}, meta=${st.schemaVersion}`);
  const sceneCols = dbMod.handle().prepare('PRAGMA table_info(scene)').all().map((c) => c.name);
  check('схема v10: у scene есть style_id и author_note',
    sceneCols.includes('style_id') && sceneCols.includes('author_note'), sceneCols.join(', '));

  // --- Фикстуры -----------------------------------------------------------------
  const book = library.createBook({ title: 'Книга голоса', seriesId: null });
  const book2 = library.createBook({ title: 'Другая книга', seriesId: null });
  const pl = structure.createPlotline(book.id, 'Линия');
  const act = structure.createAct(pl.id, 'Акт');
  const ch = structure.createChapter(act.id, 'Глава');
  const sc1 = structure.createScene(ch.id, 'Сцена голоса');
  const sc2 = structure.createScene(ch.id, 'Сцена второго голоса');
  const sc3 = structure.createScene(ch.id, 'Сцена без голоса');

  const styleA = stylesMod.createStyle(book.id, 'Голос героя', { promptBody: 'Первое лицо: голос героя, рубленый синтаксис.' });
  const styleB = stylesMod.createStyle(book.id, 'Всеведающий рассказчик', { promptBody: 'Всеведающий рассказчик, плавный синтаксис.' });
  const styleC = stylesMod.createStyle(book2.id, 'Чужой стиль', { promptBody: 'Стиль другой книги.' });

  // ==========================================================================
  // 2. setSceneVoice: сохранение и валидация
  // ==========================================================================
  log('голос сцены: сохранение');
  const NOTE_1 = 'Интерлюдия от 3-го лица: ограниченный фокал.';
  const v1 = structure.setSceneVoice(sc1.id, styleA.id, NOTE_1);
  check('setSceneVoice: стиль и ремарка сохранены в сцену',
    v1.style_id === styleA.id && v1.style_name === 'Голос героя' && v1.author_note === NOTE_1,
    `style_id=${v1.style_id}, style_name=${v1.style_name}`);
  const v1again = structure.getScene(sc1.id);
  check('getScene: голос сцены читается (style_id, style_name, author_note)',
    v1again.style_id === styleA.id && v1again.style_name === 'Голос героя' && v1again.author_note === NOTE_1);

  // Разные голоса разных сцен одной главы (критерий приёмки Фазы 4).
  structure.setSceneVoice(sc2.id, styleB.id, '');
  const v2 = structure.getScene(sc2.id);
  check('разные сцены одной главы — разные голоса',
    v1again.style_id === styleA.id && v2.style_id === styleB.id && v2.style_name === 'Всеведающий рассказчик');

  // Валидация: чужой стиль.
  let foreignErr = false;
  try {
    structure.setSceneVoice(sc1.id, styleC.id, '');
  } catch (e) {
    foreignErr = /другой книге/.test(e.message);
  }
  check('setSceneVoice: стиль чужой книги отклонён', foreignErr);

  // Валидация: лимит ремарки.
  let longErr = false;
  try {
    structure.setSceneVoice(sc1.id, styleA.id, 'а'.repeat(structure.AUTHOR_NOTE_MAX + 1));
  } catch (e) {
    longErr = /слишком длинная/.test(e.message);
  }
  check('setSceneVoice: ремарка свыше лимита отклонена', longErr,
    `лимит=${structure.AUTHOR_NOTE_MAX}`);

  // Валидация: несуществующие сцена/стиль.
  let noScene = false;
  try {
    structure.setSceneVoice(999999, styleA.id, '');
  } catch (e) {
    noScene = /не найдена/.test(e.message);
  }
  let noStyle = false;
  try {
    structure.setSceneVoice(sc1.id, 999999, '');
  } catch (e) {
    noStyle = /не найден/.test(e.message);
  }
  check('setSceneVoice: несуществующие сцена/стиль отклонены', noScene && noStyle);

  // Снятие голоса ('') — ремарка сохраняется.
  const cleared = structure.setSceneVoice(sc2.id, '', 'Заметка без стиля');
  check('setSceneVoice: "" снимает голос, ремарка сохраняется',
    cleared.style_id === null && cleared.style_name === null && cleared.author_note === 'Заметка без стиля');
  structure.setSceneVoice(sc2.id, styleB.id, ''); // вернуть для генерации

  // ==========================================================================
  // 3. Дерево структуры отдаёт голос сцены (индикатор в «Структуре»)
  // ==========================================================================
  const tree = structure.getBookStructure(book.id);
  const treeScenes = tree.plotlines.flatMap((p) => p.acts.flatMap((a) => a.chapters.flatMap((c) => c.scenes)));
  const t1 = treeScenes.find((s) => s.id === sc1.id);
  const t2 = treeScenes.find((s) => s.id === sc2.id);
  const t3 = treeScenes.find((s) => s.id === sc3.id);
  check('дерево структуры: style_id/style_name у сцен (индикатор голоса)',
    t1 && t1.style_id === styleA.id && t1.style_name === 'Голос героя' &&
    t2 && t2.style_id === styleB.id && t2.style_name === 'Всеведающий рассказчик' &&
    t3 && t3.style_id === null && t3.style_name === null,
    t1 ? `${t1.style_name} / ${t2.style_name} / ${t3.style_name}` : 'сцены не найдены');

  // ==========================================================================
  // 4. Генерация: голос и ремарка сцены доходят до промпта
  // ==========================================================================
  log('генерация: голос сцены без req.styleId');
  const startRes = genMod.startGeneration(null, { sceneId: sc1.id });
  check('генерация: запущена с requestId', startRes.started === true && /^gen-/.test(startRes.requestId));
  const done = await waitEvent('gen:done', (p) => p.requestId === startRes.requestId && p.kind === 'scene_generation');
  check('генерация: текст сохранён в сцену', done.saved === true && structure.getScene(sc1.id).content_text === 'Черновик сцены готов');
  const sys1 = lastRequests.chat.messages[0].content;
  const user1 = lastRequests.chat.messages[1].content;
  check('генерация: голос сцены (стиль из сцены) в системном промпте',
    sys1.includes('## Стиль написания') && sys1.includes('Первое лицо: голос героя'),
    sys1.slice(0, 120));
  check('генерация: авторская ремарка сцены в задании генерации',
    user1.includes('Авторская ремарка к сцене') && user1.includes(NOTE_1),
    user1.slice(-200));

  log('генерация: req.styleId перекрывает голос сцены');
  const startRes2 = genMod.startGeneration(null, { sceneId: sc1.id, styleId: styleB.id });
  await waitEvent('gen:done', (p) => p.requestId === startRes2.requestId && p.kind === 'scene_generation');
  const sys2 = lastRequests.chat.messages[0].content;
  const user2 = lastRequests.chat.messages[1].content;
  check('генерация: req.styleId перекрывает голос сцены (API/тесты)',
    sys2.includes('Всеведающий рассказчик') && !sys2.includes('Первое лицо: голос героя'));
  check('генерация: ремарка сцены попадает в промпт и при переопределении стиля',
    user2.includes(NOTE_1));

  log('генерация: сцена без голоса');
  const startRes3 = genMod.startGeneration(null, { sceneId: sc3.id });
  await waitEvent('gen:done', (p) => p.requestId === startRes3.requestId && p.kind === 'scene_generation');
  const sys3 = lastRequests.chat.messages[0].content;
  const user3 = lastRequests.chat.messages[1].content;
  check('генерация: без голоса — нет блока стиля', !sys3.includes('## Стиль написания'));
  check('генерация: без ремарки — нет авторской ремарки в задании', !user3.includes('Авторская ремарка'));

  // ==========================================================================
  // 5. Копирование книги: ремарка переносится, style_id — на новые стили
  // ==========================================================================
  log('копирование книги: голос сцен');
  const copy = bookcopyMod.copyBook(book.id);
  const copyTree = structure.getBookStructure(copy.id);
  const copyScenes = copyTree.plotlines.flatMap((p) => p.acts.flatMap((a) => a.chapters.flatMap((c) => c.scenes)));
  const c1 = copyScenes.find((s) => s.title === 'Сцена голоса');
  const c2 = copyScenes.find((s) => s.title === 'Сцена второго голоса');
  const c3 = copyScenes.find((s) => s.title === 'Сцена без голоса');
  const c1full = structure.getScene(c1.id);
  check('копия книги: авторская ремарка сцены перенесена', c1full.author_note === NOTE_1,
    `remарка: ${JSON.stringify(c1full.author_note)}`);
  check('копия книги: style_id сцены перенесён на стили копии (имя голоса сохранено)',
    c1.style_name === 'Голос героя' && c1.style_id !== styleA.id &&
    c2.style_name === 'Всеведающий рассказчик' && c2.style_id !== styleB.id &&
    c3.style_id === null,
    `${c1.style_name} / ${c2.style_name} / ${c3.style_name}`);

  // ==========================================================================
  // 6. Удаление стиля: scene.style_id → NULL (ON DELETE SET NULL)
  // ==========================================================================
  log('удаление стиля: SET NULL');
  stylesMod.deleteStyle(styleA.id);
  const afterDel = structure.getScene(sc1.id);
  check('удаление стиля: у сцены style_id → NULL, ремарка сохранена',
    afterDel.style_id === null && afterDel.style_name === null && afterDel.author_note === NOTE_1,
    `style_id=${afterDel.style_id}, remарка=${JSON.stringify(afterDel.author_note)}`);
  const copyAfterDel = structure.getScene(c1.id);
  check('удаление стиля в оригинале: копия книги не тронута',
    copyAfterDel.style_id === c1.style_id && copyAfterDel.style_name === 'Голос героя');

  // ==========================================================================
  // 7. Регресс модели: сцена без голоса после всех операций
  // ==========================================================================
  const finalTree = structure.getBookStructure(book.id);
  const finalScenes = finalTree.plotlines.flatMap((p) => p.acts.flatMap((a) => a.chapters.flatMap((c) => c.scenes)));
  check('модель данных: сцена без голоса остаётся без голоса (NULL)',
    finalScenes.find((s) => s.id === sc3.id)?.style_id === null);
} catch (e) {
  check(`исключение: ${e.message}`, false, e.stack ? e.stack.split('\n')[1]?.trim() : '');
} finally {
  server.close();
  if (dbMod && dbMod.handle) {
    try {
      dbMod.handle().close();
    } catch {
      /* уже закрыта */
    }
  }
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    /* временная папка — не страшно */
  }
}

let failed = 0;
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'} — ${r.name}${r.extra ? ` (${r.extra})` : ''}`);
  if (!r.ok) failed++;
}
console.log(
  failed === 0
    ? `\nВсе проверки пройдены (${results.length}).`
    : `\nПровалено ${failed} из ${results.length} проверок.`
);
process.exit(failed === 0 ? 0 : 1);