'use strict';
// ============================================================================
// Сквозная самопроверка Фазы 4 «ядро в поток» («Ядро: Написание + голос
// сцены», план ПЛАН_разработки_UI_UX_поток_28.12.2026.md, решение №33 от
// 28.12.2026, схема v10). Запускает приложение с ВРЕМЕННОЙ библиотекой
// (userData переопределён до готовности приложения), проверяет критерии
// приёмки Фазы 4 в реальном UI:
//   1) вкладка «Текст» (этап «Написание»): контрол «Голос сцены» (выбор из
//      библиотеки стилей книги) загружает голос СЦЕНЫ (не сбрасывает) и
//      показывает строку «Голос сцены: …»;
//   2) поле «Авторская ремарка к сцене»: значение сцены загружается, правка
//      в UI сохраняется в сцену (автосохранение) и индикатор показывает
//      состояние;
//   3) смена голоса в UI сохраняется в сцену;
//   4) разные сцены одной главы имеют разные голоса (переключение сцены
//      загружает её голос/ремарку; сцена без голоса — «не выбран»);
//   5) ссылка «Текст ↔ Редактор»: кнопка «Открыть в редакторе» ведёт в
//      редактор, где у сцен с голосом виден индикатор (бейдж стиля);
//   6) вкладка «Структура»: у сцен с голосом виден бейдж стиля.
// Механизм голоса — выбор из библиотеки стилей книги (пресеты POV не
// сеются, решение №33). Соседние проверки: критерии Фазы 3 — check-phase3;
// серверная часть голоса — scripts/smoke-scene-voice.mjs.
// Запуск: npm run check-phase4 — требуется предварительный npm run build
// (окно грузит dist/renderer/index.html). Временная БД удаляется после
// проверки.
// ============================================================================

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow } = require('electron');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kabir-phase4-tmp-'));
require('../src/main/main.js');
app.setPath('userData', tmpDir);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => results.push({ name, ok: !!ok, extra });

// Перевод на этап/вкладку «Проекта».
async function gotoStageTab(evalIn, stageLabel, tabLabel) {
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-stage')].find((x) => x.textContent.trim().includes(${JSON.stringify(stageLabel)}));
    if (b) b.click();
  })()`);
  await sleep(400);
  await evalIn(`(() => {
    const t = [...document.querySelectorAll('.project-tabs__tab')].find((x) => x.textContent.trim() === ${JSON.stringify(tabLabel)});
    if (t) t.click();
  })()`);
  await sleep(500);
}

async function main() {
  let win = null;
  for (let i = 0; i < 100 && !win; i++) {
    win = BrowserWindow.getAllWindows()[0] || null;
    if (!win) await sleep(100);
  }
  if (!win) throw new Error('окно приложения не открылось');
  await new Promise((resolve) => {
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
    else resolve();
  });
  await sleep(800);

  const evalIn = (code) => win.webContents.executeJavaScript(code);

  // 1. Фикстуры через API: книга, структура, стили, голоса сцен.
  const fx = await evalIn(`(async () => {
    const book = await window.api.library.createBook({ title: 'E2E-книга Phase4', seriesId: null });
    const pl = await window.api.structure.createPlotline(book.id, 'Линия Phase4');
    const act = await window.api.structure.createAct(pl.id, 'Акт Phase4');
    const ch = await window.api.structure.createChapter(act.id, 'Глава Phase4');
    const sc1 = await window.api.structure.createScene(ch.id, 'Сцена голоса');
    const sc2 = await window.api.structure.createScene(ch.id, 'Сцена второго голоса');
    const sc3 = await window.api.structure.createScene(ch.id, 'Сцена без голоса');
    const styleA = await window.api.styles.create(book.id, 'Голос героя', { promptBody: 'Первое лицо: голос героя.' });
    const styleB = await window.api.styles.create(book.id, 'Всеведающий рассказчик', { promptBody: 'Всеведающий рассказчик.' });
    const NOTE = 'Интерлюдия от 3-го лица: ограниченный фокал.';
    await window.api.structure.setSceneVoice(sc1.id, styleA.id, NOTE);
    await window.api.structure.setSceneVoice(sc2.id, styleB.id, '');
    return { bookId: book.id, sc1: sc1.id, sc2: sc2.id, sc3: sc3.id, styleA: styleA.id, styleB: styleB.id, NOTE };
  })()`);
  check('фикстуры Phase4: книга, 3 сцены, 2 стиля, голоса заданы',
    fx.bookId > 0 && fx.sc1 > 0 && fx.styleA > 0, JSON.stringify(fx));

  await win.webContents.reload();
  await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
  await sleep(800);

  // Открыть книгу из библиотеки.
  const opened = await evalIn(`(() => {
    const title = [...document.querySelectorAll('.book-card__title')]
      .find((b) => b.textContent.includes('E2E-книга Phase4'));
    if (!title) return false;
    title.click();
    return true;
  })()`);
  check('книга открывается из библиотеки', opened);
  await sleep(500);

  // Этап «Написание», вкладка «Текст».
  await gotoStageTab(evalIn, 'Написание', 'Текст');

  // 2. Контрол «Голос сцены» загружает голос сцены (первая сцена — со стилем A
  // и ремаркой); строка-индикатор видна.
  const voiceUi = await evalIn(`(() => {
    const sel = document.querySelector('.gen__style-select select');
    const label = document.querySelector('.gen__style-select .field__label');
    const voice = document.querySelector('.gen__voice');
    return {
      select: !!sel,
      label: label ? label.textContent.trim() : null,
      value: sel ? sel.value : null,
      options: sel ? [...sel.options].map((o) => o.textContent.trim()) : [],
      voiceText: voice ? voice.textContent.trim() : null
    };
  })()`);
  check(
    'Фаза 4: вкладка «Текст» — контрол «Голос сцены» загружает голос сцены (не сбрасывает)',
    voiceUi.select && voiceUi.label === 'Голос сцены' &&
    voiceUi.value === String(fx.styleA) &&
    voiceUi.options.includes('Голос героя') && voiceUi.options.includes('Всеведающий рассказчик'),
    JSON.stringify(voiceUi)
  );
  check(
    'Фаза 4: строка «Голос сцены: …» показывает голос и наличие ремарки',
    !!voiceUi.voiceText &&
    voiceUi.voiceText.includes('Голос сцены:') &&
    voiceUi.voiceText.includes('Голос героя') &&
    voiceUi.voiceText.includes('авторская ремарка есть'),
    JSON.stringify(voiceUi.voiceText)
  );

  // 3. Поле авторской ремарки: значение сцены загружено.
  const noteValue = await evalIn(`(() => {
    const f = [...document.querySelectorAll('.gen__run .field')]
      .find((l) => l.querySelector('.field__label')?.textContent.includes('Авторская ремарка'));
    const ta = f ? f.querySelector('textarea') : null;
    return ta ? ta.value : null;
  })()`);
  check('Фаза 4: поле «Авторская ремарка к сцене» загружает ремарку сцены',
    noteValue === fx.NOTE, JSON.stringify(noteValue));

  // 4. Правка ремарки в UI сохраняется в сцену (автосохранение, дебаунс 800 мс).
  const noteEdit = await evalIn(`(async () => {
    const NEW = 'Новая ремарка из UI-теста Phase4.';
    const f = [...document.querySelectorAll('.gen__run .field')]
      .find((l) => l.querySelector('.field__label')?.textContent.includes('Авторская ремарка'));
    const ta = f.querySelector('textarea');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, NEW);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 1700));
    const sc = await window.api.structure.getScene(${fx.sc1});
    const indicator = document.querySelector('.gen__note-state');
    return { persisted: sc.author_note === NEW, indicator: indicator ? indicator.textContent.trim() : null };
  })()`);
  check('Фаза 4: правка ремарки в UI сохраняется в сцену', noteEdit.persisted,
    `индикатор: ${JSON.stringify(noteEdit.indicator)}`);
  check(
    'Фаза 4: индикатор сохранения ремарки показывает «Сохранено»',
    noteEdit.indicator === 'Сохранено',
    JSON.stringify(noteEdit.indicator)
  );

  // 5. Смена голоса в UI сохраняется в сцену.
  const voiceChange = await evalIn(`(async () => {
    const sel = document.querySelector('.gen__style-select select');
    const opt = [...sel.options].find((o) => o.textContent.includes('Всеведающий'));
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    setter.call(sel, opt.value);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 500));
    const sc = await window.api.structure.getScene(${fx.sc1});
    const voice = document.querySelector('.gen__voice');
    return { styleId: sc.style_id, voiceText: voice ? voice.textContent.trim() : null };
  })()`);
  check(
    'Фаза 4: смена голоса в UI сохраняется в сцену и обновляет индикатор',
    voiceChange.styleId === fx.styleB &&
    !!voiceChange.voiceText && voiceChange.voiceText.includes('Всеведающий рассказчик'),
    JSON.stringify(voiceChange)
  );

  // Вернуть сцене 1 голос A (через API) — для проверки «Структуры»/редактора.
  await evalIn(`window.api.structure.setSceneVoice(${fx.sc1}, ${fx.styleA}, 'Новая ремарка из UI-теста Phase4.')`);

  // 6. Переключение сцены: сцена 2 — свой голос и пустая ремарка; сцена 3 —
  // «не выбран», без ремарки (разные голоса одной главы, загрузка не сбрасывает).
  const sceneSwitch = await evalIn(`(async () => {
    const field = [...document.querySelectorAll('.gen__picker-row .field')]
      .find((l) => l.querySelector('.field__label')?.textContent.trim() === 'Сцена');
    const sel = field.querySelector('select');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    const out = {};
    const pick = async (titlePart) => {
      const opt = [...sel.options].find((o) => o.textContent.includes(titlePart));
      setter.call(sel, opt.value);
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 600));
      const voiceSel = document.querySelector('.gen__style-select select');
      const voice = document.querySelector('.gen__voice');
      const f = [...document.querySelectorAll('.gen__run .field')]
        .find((l) => l.querySelector('.field__label')?.textContent.includes('Авторская ремарка'));
      return {
        styleValue: voiceSel ? voiceSel.value : null,
        voiceText: voice ? voice.textContent.trim() : null,
        note: f ? f.querySelector('textarea').value : null
      };
    };
    out.sc2 = await pick('Сцена второго голоса');
    out.sc3 = await pick('Сцена без голоса');
    return out;
  })()`);
  check(
    'Фаза 4: сцена 2 загружает свой голос (стиль B) и пустую ремарку',
    sceneSwitch.sc2.styleValue === String(fx.styleB) &&
    !!sceneSwitch.sc2.voiceText && sceneSwitch.sc2.voiceText.includes('Всеведающий рассказчик') &&
    sceneSwitch.sc2.voiceText.includes('без ремарки') &&
    sceneSwitch.sc2.note === '',
    JSON.stringify(sceneSwitch.sc2)
  );
  check(
    'Фаза 4: сцена 3 — «не выбран», без ремарки (голос не навязывается)',
    sceneSwitch.sc3.styleValue === '' &&
    !!sceneSwitch.sc3.voiceText && sceneSwitch.sc3.voiceText.includes('не выбран') &&
    sceneSwitch.sc3.note === '',
    JSON.stringify(sceneSwitch.sc3)
  );

  // 7. Ссылка «Текст ↔ Редактор»: кнопка «Открыть в редакторе» на вкладке.
  const pickerBtn = await evalIn(`(() => {
    const b = [...document.querySelectorAll('.gen__picker-row button')].find((x) => x.textContent.trim() === 'Открыть в редакторе');
    return !!b;
  })()`);
  check('Фаза 4: вкладка «Текст» — кнопка «Открыть в редакторе» присутствует', pickerBtn);

  // 8. Вкладка «Структура»: бейджи голоса у сцен.
  await gotoStageTab(evalIn, 'Планирование', 'Структура');
  const structUi = await evalIn(`(async () => {
    const expand = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Развернуть всё');
    if (expand) expand.click();
    await new Promise((r) => setTimeout(r, 400));
    return [...document.querySelectorAll('.tree-row--scene')].map((r) => ({
      text: r.textContent.trim().slice(0, 80),
      voice: r.querySelector('.badge--voice')?.textContent.trim() || null
    }));
  })()`);
  const s1 = structUi.find((r) => r.text.includes('Сцена голоса'));
  const s2 = structUi.find((r) => r.text.includes('Сцена второго голоса'));
  const s3 = structUi.find((r) => r.text.includes('Сцена без голоса'));
  check(
    'Фаза 4: «Структура» — у сцен с голосом виден бейдж стиля',
    !!s1 && s1.voice === 'Голос героя' && !!s2 && s2.voice === 'Всеведающий рассказчик' &&
    !!s3 && s3.voice === null,
    JSON.stringify(structUi)
  );

  // 9. «Открыть в редакторе» → редактор: бейджи голоса у сцен.
  await gotoStageTab(evalIn, 'Написание', 'Текст');
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.gen__picker-row button')].find((x) => x.textContent.trim() === 'Открыть в редакторе');
    if (b) b.click();
  })()`);
  await sleep(1200);
  const editorUi = await evalIn(`(() => ({
    editor: !!document.querySelector('.screen--editor'),
    badges: [...document.querySelectorAll('.editor-scene__head .badge--voice')].map((b) => b.textContent.trim())
  }))()`);
  check(
    'Фаза 4: «Открыть в редакторе» ведёт в редактор, бейджи голоса видны',
    editorUi.editor &&
    editorUi.badges.length === 2 &&
    editorUi.badges.includes('Голос героя') &&
    editorUi.badges.includes('Всеведающий рассказчик'),
    JSON.stringify(editorUi)
  );
  // Возврат из редактора (кнопка топбара).
  await evalIn(`(() => {
    const b = document.querySelector('.editor-topbar button[title="Вернуться к книге"]');
    if (b) b.click();
  })()`);
  await sleep(500);

  // 10. Удаление тестовых данных (чистота).
  await evalIn(`(async () => {
    const lib = await window.api.library.list();
    for (const b of lib.books) {
      if (b.title.startsWith('E2E-книга Phase4')) await window.api.library.deleteBook(b.id);
    }
  })()`);
}

app.whenReady().then(async () => {
  try {
    await main();
  } catch (e) {
    check(`исключение: ${e.message}`, false);
  }
  let failed = 0;
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'} — ${r.name}${r.extra ? ` (${r.extra})` : ''}`);
    if (!r.ok) failed++;
  }
  console.log(failed === 0 ? `\nВсе проверки пройдены (${results.length}).` : `\nПровалено ${failed} из ${results.length} проверок.`);
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch {
    /* временная папка — не страшно */
  }
  app.exit(failed === 0 ? 0 : 1);
});