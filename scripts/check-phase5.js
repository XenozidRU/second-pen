'use strict';
// ============================================================================
// Сквозная самопроверка Фазы 5 «ядро в поток» («Сборка книги», план
// ПЛАН_разработки_UI_UX_поток_28.12.2026.md, §4 фаза 5). Запускает
// приложение с ВРЕМЕННОЙ библиотекой (userData переопределён до готовности
// приложения), проверяет критерии приёмки Фазы 5 в реальном UI:
//   1) вкладка «Сборка» (этап «Сборка») показывает представление «Сборка
//      книги»: главы, собранные из сцен (список глав со сценами);
//   2) индикатор готовности: глава со всеми заполненными сценами — «Готово»,
//      с пустыми — «Черновик», без сцен — «Без сцен»; сводка книги
//      («N из M глав готовы», счётчики глав/сцен/слов/знаков);
//   3) экспорт доступен из «Сборки»: «Экспорт книги» (вся книга) и
//      «Экспорт главы…» (область «Глава» с выбранной главой) открывают
//      диалог экспорта (форматы TXT/MD/FB2/EPUB);
//   4) «Режим рукописи» виден из «Сборки»: кнопка открывает редактор в
//      режиме рукописи (сплошное чтение, решение №10);
//   5) клик по сцене открывает редактор на этой сцене;
//   6) пустая книга (без структуры) — подсказка «Книга ещё не собрана»
//      и переход к «Планированию».
// Соседние проверки: состав вкладок этапа — check-stages; голос сцены —
// check-phase4/smoke-scene-voice; экспорт (рендереры) — smoke-wp8.
// Запуск: npm run check-phase5 — требуется предварительный npm run build
// (окно грузит dist/renderer/index.html). Временная БД удаляется после
// проверки.
// ============================================================================

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow } = require('electron');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kabir-phase5-tmp-'));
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
  await sleep(600);
}

// Открыть книгу из библиотеки по ТОЧНОМУ названию (в фикстурах две книги с
// общим префиксом «E2E-книга Phase5», includes() нашёл бы не ту).
async function openBookByTitle(evalIn, title) {
  return evalIn(`(() => {
    const el = [...document.querySelectorAll('.book-card__title')]
      .find((b) => b.textContent.trim() === ${JSON.stringify(title)});
    if (!el) return false;
    el.click();
    return true;
  })()`);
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

  // 1. Фикстуры через API: книга со структурой (готовая/черновая/пустая главы)
  //    и вторая пустая книга (для подсказки «Книга ещё не собрана»).
  const fx = await evalIn(`(async () => {
    const book = await window.api.library.createBook({ title: 'E2E-книга Phase5', seriesId: null });
    const empty = await window.api.library.createBook({ title: 'E2E-книга Phase5-пустая', seriesId: null });
    const pl = await window.api.structure.createPlotline(book.id, 'Линия Phase5');
    const act = await window.api.structure.createAct(pl.id, 'Акт Phase5');
    const ch1 = await window.api.structure.createChapter(act.id, 'Глава готовая');
    const ch2 = await window.api.structure.createChapter(act.id, 'Глава черновик');
    await window.api.structure.createChapter(act.id, 'Глава пустая');
    const s1 = await window.api.structure.createScene(ch1.id, 'Сцена первая');
    const s2 = await window.api.structure.createScene(ch1.id, 'Сцена вторая');
    const s3 = await window.api.structure.createScene(ch2.id, 'Сцена с текстом');
    const s4 = await window.api.structure.createScene(ch2.id, 'Сцена пустая');
    await window.api.structure.saveScene(s1.id, '', 'Первый текст сцены для проверки готовности главы. Здесь есть слова.');
    await window.api.structure.saveScene(s2.id, '', 'Второй текст сцены для проверки готовности главы. Здесь тоже есть слова.');
    await window.api.structure.saveScene(s3.id, '', 'Текст одной сцены черновой главы. Вторая сцена остаётся пустой.');
    return { bookId: book.id, emptyId: empty.id, ch1: ch1.id, ch2: ch2.id, s1: s1.id };
  })()`);
  check('фикстуры Phase5: книга со структурой и пустая книга созданы',
    fx.bookId > 0 && fx.emptyId > 0 && fx.ch1 > 0 && fx.ch2 > 0, JSON.stringify(fx));

  await win.webContents.reload();
  await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
  await sleep(800);

  const opened = await openBookByTitle(evalIn, 'E2E-книга Phase5');
  check('книга открывается из библиотеки', opened);
  await sleep(500);

  // Этап «Сборка», вкладка «Сборка».
  await gotoStageTab(evalIn, 'Сборка', 'Сборка');

  // 2. Представление «Сборка книги»: главы, собранные из сцен.
  const view = await evalIn(`(() => {
    const t = document.body.innerText;
    return {
      h2: t.includes('Сборка книги'),
      chapters: [...document.querySelectorAll('.assembly-chapter')].map((c) => ({
        title: c.querySelector('.assembly-chapter__title')?.textContent.trim() ?? '',
        no: c.querySelector('.assembly-chapter__no')?.textContent.trim() ?? '',
        status: c.querySelector('.assembly-badge')?.textContent.trim() ?? ''
      })),
      stats: t.match(/\\d+\\s*глав[\\s\\S]*?\\d+\\s*сцен/) !== null
    };
  })()`);
  check(
    'Фаза 5: вкладка «Сборка» — главы, собранные из сцен (3 главы в порядке потока)',
    view.h2 &&
      view.chapters.length === 3 &&
      view.chapters[0].no === 'Глава 1' && view.chapters[0].title === 'Глава готовая' &&
      view.chapters[1].no === 'Глава 2' && view.chapters[1].title === 'Глава черновик' &&
      view.chapters[2].no === 'Глава 3' && view.chapters[2].title === 'Глава пустая',
    JSON.stringify(view.chapters)
  );

  // 3. Индикатор готовности глав: Готово / Черновик / Без сцен.
  check(
    'Фаза 5: индикатор готовности — «Готово» / «Черновик» / «Без сцен»',
    view.chapters[0].status === 'Готово' &&
      view.chapters[1].status === 'Черновик' &&
      view.chapters[2].status === 'Без сцен',
    JSON.stringify(view.chapters.map((c) => c.status))
  );

  // 4. Сводка книги: готовность и счётчики.
  const summary = await evalIn(`(() => {
    const t = document.body.innerText;
    const ready = document.querySelector('.assembly__readiness-text')?.textContent.trim() ?? '';
    const stats = document.querySelector('.assembly__stats')?.textContent.replace(/\\s+/g, ' ').trim() ?? '';
    const progress = document.querySelector('.assembly__progress');
    return { ready, stats, progress: !!progress, value: progress?.getAttribute('aria-valuenow') ?? '' };
  })()`);
  check(
    'Фаза 5: сводка готовности — «Готовность: 1 из 3 глав (33%)», без текста 1 сцена',
    summary.ready.includes('Готовность: 1 из 3 глав (33%)') &&
      summary.ready.includes('без текста: 1 сцена') &&
      summary.progress && summary.value === '33',
    JSON.stringify(summary)
  );
  check(
    'Фаза 5: счётчики книги — 3 главы, 4 сцены, слова > 0',
    /3\s*глав/.test(summary.stats) && /4\s*сцен/.test(summary.stats) &&
      /[1-9]\d*\s*слов/.test(summary.stats),
    JSON.stringify(summary.stats)
  );

  // 5. Разворачивание глав: сцены с бейджами «Есть текст»/«Пусто».
  const scenes = await evalIn(`(async () => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Развернуть все');
    if (!b) return null;
    b.click();
    await new Promise((r) => setTimeout(r, 400));
    return [...document.querySelectorAll('.assembly-chapter')].map((c) => ({
      title: c.querySelector('.assembly-chapter__title')?.textContent.trim() ?? '',
      scenes: [...c.querySelectorAll('.assembly-scene')].map((s) => ({
        title: s.querySelector('.assembly-scene__title')?.textContent.trim() ?? '',
        badge: s.querySelector('.assembly-badge')?.textContent.trim() ?? ''
      }))
    }));
  })()`);
  check(
    'Фаза 5: сцены главы разворачиваются — «Есть текст»/«Пусто»',
    Array.isArray(scenes) &&
      scenes[0].scenes.length === 2 && scenes[0].scenes.every((s) => s.badge === 'Есть текст') &&
      scenes[1].scenes.length === 2 &&
      scenes[1].scenes[0].badge === 'Есть текст' && scenes[1].scenes[1].badge === 'Пусто' &&
      scenes[2].scenes.length === 0,
    JSON.stringify(scenes)
  );

  // 6. Экспорт из «Сборки»: «Экспорт книги» — диалог, вся книга, 4 формата.
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.assembly__actions button')].find((x) => x.textContent.trim() === 'Экспорт книги');
    if (b) b.click();
  })()`);
  await sleep(600);
  const exportBookDlg = await evalIn(`(() => {
    const dlg = document.querySelector('.modal');
    if (!dlg) return null;
    const title = dlg.querySelector('.modal__title')?.textContent.trim() ?? '';
    const sels = [...dlg.querySelectorAll('select')];
    const format = sels[0];
    const scope = sels[1];
    return {
      title,
      formats: format ? [...format.options].map((o) => o.textContent.trim()) : [],
      scope: scope ? scope.value : null
    };
  })()`);
  check(
    'Фаза 5: «Экспорт книги» из «Сборки» — диалог экспорта (вся книга, TXT/MD/FB2/EPUB)',
    !!exportBookDlg && exportBookDlg.title.includes('Экспорт') &&
      exportBookDlg.formats.length === 4 &&
      exportBookDlg.formats.some((f) => f.includes('TXT')) &&
      exportBookDlg.formats.some((f) => f.includes('MD')) &&
      exportBookDlg.formats.some((f) => f.includes('FB2')) &&
      exportBookDlg.formats.some((f) => f.includes('EPUB')) &&
      exportBookDlg.scope === 'book',
    JSON.stringify(exportBookDlg)
  );
  // Закрыть диалог (Escape).
  await evalIn(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  await sleep(300);

  // 7. «Экспорт главы…» — диалог с областью «Глава» и выбранной главой 1.
  await evalIn(`(() => {
    const row = [...document.querySelectorAll('.assembly-chapter')].find((c) =>
      c.querySelector('.assembly-chapter__title')?.textContent.trim() === 'Глава готовая');
    const b = row ? [...row.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Экспорт главы…') : null;
    if (b) b.click();
  })()`);
  await sleep(700);
  const exportChDlg = await evalIn(`(() => {
    const dlg = document.querySelector('.modal');
    if (!dlg) return null;
    const sels = [...dlg.querySelectorAll('select')];
    const scope = sels[1];
    const chapter = sels[2];
    return {
      scope: scope ? scope.value : null,
      chapterValue: chapter ? chapter.value : null,
      chapterSelected: chapter ? chapter.options[chapter.selectedIndex]?.textContent.trim() ?? '' : ''
    };
  })()`);
  check(
    'Фаза 5: «Экспорт главы…» — область «Глава», глава 1 выбрана',
    !!exportChDlg && exportChDlg.scope === 'chapter' &&
      exportChDlg.chapterValue === String(fx.ch1) &&
      exportChDlg.chapterSelected.includes('Глава готовая'),
    JSON.stringify(exportChDlg)
  );
  await evalIn(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  await sleep(300);

  // 8. «Режим рукописи» из «Сборки» — редактор на сплошном чтении.
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.assembly__actions button')].find((x) => x.textContent.trim() === 'Режим рукописи');
    if (b) b.click();
  })()`);
  await sleep(1500);
  const msUi = await evalIn(`(() => ({
    editor: !!document.querySelector('.screen--editor'),
    manuscript: !!document.querySelector('.editor-manuscript'),
    toggle: [...document.querySelectorAll('.editor-topbar button')].some((b) => b.textContent.trim() === '← К сценам')
  }))()`);
  check(
    'Фаза 5: «Режим рукописи» из «Сборки» открывает редактор на сплошном чтении',
    msUi.editor && msUi.manuscript && msUi.toggle,
    JSON.stringify(msUi)
  );
  // Возврат в проект.
  await evalIn(`(() => {
    const b = document.querySelector('.editor-topbar button[title="Вернуться к книге"]');
    if (b) b.click();
  })()`);
  await sleep(600);

  // 9. Клик по сцене в «Сборке» — редактор на этой сцене (не рукопись).
  await gotoStageTab(evalIn, 'Сборка', 'Сборка');
  await evalIn(`(async () => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Развернуть все');
    if (b) b.click();
    await new Promise((r) => setTimeout(r, 400));
    const row = [...document.querySelectorAll('.assembly-chapter')].find((c) =>
      c.querySelector('.assembly-chapter__title')?.textContent.trim() === 'Глава готовая');
    const sc = row ? row.querySelector('.assembly-scene') : null;
    if (sc) sc.click();
  })()`);
  await sleep(1500);
  const sceneUi = await evalIn(`(() => ({
    editor: !!document.querySelector('.screen--editor'),
    manuscript: !!document.querySelector('.editor-manuscript'),
    toggleVisible: [...document.querySelectorAll('.editor-topbar button')].some((b) => b.textContent.trim() === 'Режим рукописи')
  }))()`);
  check(
    'Фаза 5: клик по сцене открывает редактор на сцене (блоки сцен, не рукопись)',
    sceneUi.editor && !sceneUi.manuscript && sceneUi.toggleVisible,
    JSON.stringify(sceneUi)
  );
  await evalIn(`(() => {
    const b = document.querySelector('.editor-topbar button[title="Вернуться к книге"]');
    if (b) b.click();
  })()`);
  await sleep(600);

  // 10. Пустая книга (без структуры): подсказка и переход к «Планированию».
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-topbar button')].find((x) => x.textContent.trim() === '← Библиотека');
    if (b) b.click();
  })()`);
  await sleep(800);
  const openedEmpty = await openBookByTitle(evalIn, 'E2E-книга Phase5-пустая');
  check('пустая книга открывается из библиотеки', openedEmpty);
  await sleep(500);
  await gotoStageTab(evalIn, 'Сборка', 'Сборка');
  const emptyUi = await evalIn(`(() => {
    const t = document.body.innerText;
    return {
      hint: t.includes('Книга ещё не собрана'),
      goPlanning: [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Перейти к «Планированию»')
    };
  })()`);
  check(
    'Фаза 5: пустая книга — «Книга ещё не собрана» и переход к «Планированию»',
    emptyUi.hint && emptyUi.goPlanning,
    JSON.stringify(emptyUi)
  );
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Перейти к «Планированию»');
    if (b) b.click();
  })()`);
  await sleep(500);
  const planningActive = await evalIn(`(() => {
    const b = document.querySelector('.project-stage[aria-current="step"]');
    return b ? b.textContent.trim() : null;
  })()`);
  check(
    'Фаза 5: «Перейти к «Планированию»» открывает этап «Планирование»',
    planningActive !== null && planningActive.includes('Планирование'),
    JSON.stringify(planningActive)
  );

  // 11. Удаление тестовых данных (чистота).
  await evalIn(`(async () => {
    const lib = await window.api.library.list();
    for (const b of lib.books) {
      if (b.title.startsWith('E2E-книга Phase5')) await window.api.library.deleteBook(b.id);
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