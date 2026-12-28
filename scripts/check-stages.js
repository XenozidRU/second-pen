'use strict';
// ============================================================================
// Сквозная самопроверка Фазы 2 «ядро в поток» («Поток: структура этапов»,
// план ПЛАН_разработки_UI_UX_поток_28.12.2026.md, решение №35 от 28.12.2026,
// Вариант B — степпер этапов). Запускает приложение с ВРЕМЕННОЙ библиотекой
// (userData переопределён до готовности приложения), проверяет критерии
// приёмки Фазы 2:
//   1) «Проект» подаёт авторский путь: степпер из 4 этапов в порядке потока
//      (Замысел → Планирование → Написание → Сборка), дефолт — «Замысел»;
//   2) вкладки разложены по этапам: Замысел=Концепция; Планирование=Структура+
//      Основы мира+Персонажи и связи; Написание=Текст+Стили; Сборка=Сборка+
//      Импорт; переключение этапов работает;
//   3) вся функциональность достижима (ничего не потеряно): вкладка «Концепция»
//      рендерит 8 полей, «Текст» — панель генерации, «Импорт» — 3 шага
//      мастера, «Сборка» — представление «Сборка книги» (Фаза 5: главы из
//      сцен с индикатором готовности; критерии Фазы 5 — check-phase5.js);
//   4) топбар Фазы 1 сохранён: нет кнопки «Импорт», есть «Экспорт»/«Создать
//      копию»/«ИИ-чат»;
//   5) канонический вход из «Библиотеки»: меню «Импорт…» пустой книги открывает
//      проект сразу на этапе «Сборка», вкладка «Импорт» (ТЗ план §3.2).
// Соседние проверки: критерии Фазы 1 — scripts/check-phase1.js; вкладки
// «Проекта» в IPC-цепочках — scripts/check-wp4.js; мастер импорта —
// scripts/check-phase2.js (WP11).
// Запуск: npm run check-stages — требуется предварительный npm run build
// (окно грузит dist/renderer/index.html). Временная БД удаляется после проверки.
// ============================================================================

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow } = require('electron');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kabir-stages-tmp-'));
require('../src/main/main.js');
app.setPath('userData', tmpDir);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => results.push({ name, ok: !!ok, extra });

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

  // Книга через API.
  await evalIn(`(async () => {
    await window.api.library.createBook({ title: 'E2E-книга Stages', seriesId: null });
  })()`);
  await win.webContents.reload();
  await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
  await sleep(800);

  // Открыть книгу из библиотеки.
  const opened = await evalIn(`(() => {
    const title = [...document.querySelectorAll('.book-card__title')]
      .find((b) => b.textContent.includes('E2E-книга Stages'));
    if (!title) return false;
    title.click();
    return true;
  })()`);
  check('книга открывается из библиотеки', opened);
  await sleep(500);

  const clickStage = (label) => evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-stage')].find((x) => x.textContent.trim().includes(${JSON.stringify(label)}));
    if (!b) return false;
    b.click();
    return true;
  })()`);
  const readTabs = () => evalIn(`[...document.querySelectorAll('.project-tabs__tab')].map((b) => b.textContent.trim())`);
  const readActiveStage = () => evalIn(`(() => {
    const b = document.querySelector('.project-stage[aria-current="step"]');
    return b ? b.textContent.trim() : null;
  })()`);
  const readActiveTab = () => evalIn(`(() => {
    const b = document.querySelector('.project-tabs__tab--active');
    return b ? b.textContent.trim() : null;
  })()`);

  // 1. Степпер: 4 этапа в порядке потока; дефолт — «Замысел» + вкладка «Концепция».
  const stages = await evalIn(`[...document.querySelectorAll('.project-stage')].map((b) => b.textContent.trim())`);
  check('Фаза 2: степпер из 4 этапов в порядке потока',
    stages.length === 4 &&
      stages[0].includes('Замысел') && stages[1].includes('Планирование') &&
      stages[2].includes('Написание') && stages[3].includes('Сборка'),
    stages.join(' · '));
  const defStage = await readActiveStage();
  const defTab = await readActiveTab();
  check('Фаза 2: дефолтный этап — «Замысел», вкладка — «Концепция»',
    defStage !== null && defStage.includes('Замысел') && defTab === 'Концепция',
    JSON.stringify({ defStage, defTab }));

  // 2. Вкладки по этапам (точный состав).
  const expected = {
    'Замысел': ['Концепция'],
    'Планирование': ['Структура', 'Основы мира', 'Персонажи и связи'],
    'Написание': ['Текст', 'Стили'],
    'Сборка': ['Сборка', 'Импорт']
  };
  const stageTabs = {};
  for (const label of Object.keys(expected)) {
    if (!(await clickStage(label))) { stageTabs[label] = null; continue; }
    await sleep(250);
    stageTabs[label] = await readTabs();
  }
  check('Фаза 2: состав вкладок этапов точный',
    Object.keys(expected).every((label) => {
      const got = stageTabs[label];
      const want = expected[label];
      return Array.isArray(got) && got.length === want.length && want.every((t, i) => got[i] === t);
    }),
    JSON.stringify(stageTabs));

  // 3. Переключение этапов: активный этап меняется, вкладка — первая в этапе.
  await clickStage('Написание');
  await sleep(300);
  const swStage = await readActiveStage();
  const swTab = await readActiveTab();
  check('Фаза 2: переключение этапа «Написание» активно, вкладка «Текст» — первая',
    swStage !== null && swStage.includes('Написание') && swTab === 'Текст',
    JSON.stringify({ swStage, swTab }));

  // 4. Функциональность достижима (ничего не потеряно).
  // 4a. «Текст» (этап «Написание»): панель генерации. Пустая книга показывает
  // вместо панели подсказку «В книге пока нет сцен…» — создаём сцену через API
  // и перезаходим в этап (TextTab монтируется заново и подхватывает данные).
  await evalIn(`(async () => {
    const lib = await window.api.library.list();
    const book = lib.books.find((x) => x.title === 'E2E-книга Stages');
    const pl = await window.api.structure.createPlotline(book.id, 'Линия A');
    const act = await window.api.structure.createAct(pl.id, 'Акт 1');
    const ch = await window.api.structure.createChapter(act.id, 'Глава 1');
    await window.api.structure.createScene(ch.id, 'Сцена 1');
  })()`);
  await clickStage('Замысел');
  await sleep(250);
  await clickStage('Написание');
  await sleep(600);
  const textUi = await evalIn(`(() => {
    const t = document.body.innerText;
    return {
      picker: !!document.querySelector('.gen__picker'),
      generate: [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Сгенерировать текст'),
      emptyHint: t.includes('В книге пока нет сцен')
    };
  })()`);
  check('Фаза 2: вкладка «Текст» — панель генерации на месте',
    textUi.picker && textUi.generate && !textUi.emptyHint, JSON.stringify(textUi));

  // 4b. «Стили» (этап «Написание»).
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-tabs__tab')].find((x) => x.textContent.trim() === 'Стили');
    if (b) b.click();
  })()`);
  await sleep(300);
  check('Фаза 2: вкладка «Стили» — библиотека стилей на месте',
    await evalIn(`document.body.innerText.includes('Стили')`));

  // 4c. «Концепция» (этап «Замысел»): 8 полей.
  await clickStage('Замысел');
  await sleep(300);
  check('Фаза 2: вкладка «Концепция» — 8 полей',
    await evalIn(`document.querySelectorAll('.concept-field__input').length === 8`));

  // 4d. «Сборка» (представление Фазы 5: главы из сцен с готовностью).
  await clickStage('Сборка');
  await sleep(250);
  const asmTabClicked = await evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-tabs__tab')].find((x) => x.textContent.trim() === 'Сборка');
    if (!b) return false;
    b.click();
    return true;
  })()`);
  await sleep(500);
  const asmUi = await evalIn(`(() => {
    const t = document.body.innerText;
    // Фикстура книги: 1 глава, 1 сцена без текста → статус «Черновик».
    return {
      h2: t.includes('Сборка книги'),
      chapter: !!document.querySelector('.assembly-chapter__title'),
      draft: !!document.querySelector('.assembly-badge--draft'),
      exportBtn: [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Экспорт книги'),
      manuscriptBtn: [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Режим рукописи')
    };
  })()`);
  check('Фаза 2: вкладка «Сборка» — представление «Сборка книги» (главы из сцен, готовность, экспорт)',
    asmTabClicked && asmUi.h2 && asmUi.chapter && asmUi.draft && asmUi.exportBtn && asmUi.manuscriptBtn,
    JSON.stringify(asmUi));

  // 4e. «Импорт» (этап «Сборка»): 3 шага мастера.
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-tabs__tab')].find((x) => x.textContent.trim() === 'Импорт');
    if (b) b.click();
  })()`);
  await sleep(400);
  const impUi = await evalIn(`(() => {
    const t = document.body.innerText;
    return {
      s1: t.includes('Шаг 1. Импортируйте текст книги'),
      s2: t.includes('Шаг 2. Проанализируйте книгу'),
      s3: t.includes('Шаг 3. Разбейте текст на главы и сцены')
    };
  })()`);
  check('Фаза 2: вкладка «Импорт» — 3 шага мастера на месте',
    impUi.s1 && impUi.s2 && impUi.s3, JSON.stringify(impUi));

  // 5. Топбар Фазы 1 сохранён: нет «Импорт», есть «Экспорт»/«Создать копию»/«ИИ-чат».
  const topbar = await evalIn(`(() => {
    const btns = [...document.querySelectorAll('.project-topbar button')].map((b) => b.textContent.trim());
    return {
      importBtn: btns.includes('Импорт'),
      has: ['Экспорт', 'Создать копию', 'ИИ-чат'].every((x) => btns.includes(x))
    };
  })()`);
  check('Фаза 2: топбар без кнопки «Импорт», с «Экспорт»/«Создать копию»/«ИИ-чат»',
    topbar.importBtn === false && topbar.has, JSON.stringify(topbar));

  // 6. Канонический вход из «Библиотеки»: «Импорт…» → этап «Сборка», вкладка
  // «Импорт» (ТЗ план §3.2). Пункт «Импорт…» виден только у пустой книги, а
  // первая книга уже получила структуру (проверка 4a) — заводим вторую, пустую.
  await evalIn(`(async () => {
    await window.api.library.createBook({ title: 'E2E-книга Stages 2', seriesId: null });
  })()`);
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-topbar button')].find((x) => x.textContent.trim() === '← Библиотека');
    if (b) b.click();
  })()`);
  await sleep(700);
  const menuOpened = await evalIn(`(() => {
    const card = [...document.querySelectorAll('.book-card')].find((c) =>
      c.querySelector('.book-card__title')?.textContent.includes('E2E-книга Stages 2'));
    if (!card) return false;
    const btn = card.querySelector('.book-card__menu-btn');
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  check('библиотека: меню книги «⋮» открывается', menuOpened);
  await sleep(300);
  const importClicked = await evalIn(`(() => {
    const b = [...document.querySelectorAll('.book-card__menu [role="menuitem"]')]
      .find((x) => x.textContent.trim() === 'Импорт…');
    if (!b) return false;
    b.click();
    return true;
  })()`);
  check('библиотека: пункт «Импорт…» пустой книги найден', importClicked);
  await sleep(700);
  const entryStage = await readActiveStage();
  const entryTab = await readActiveTab();
  const entrySteps = await evalIn(`(() => {
    const t = document.body.innerText;
    return t.includes('Шаг 1. Импортируйте текст книги') && t.includes('Шаг 3. Разбейте текст на главы и сцены');
  })()`);
  check('Фаза 2: «Импорт…» из библиотеки открывает этап «Сборка», вкладку «Импорт» (3 шага)',
    entryStage !== null && entryStage.includes('Сборка') && entryTab === 'Импорт' && entrySteps,
    JSON.stringify({ entryStage, entryTab, entrySteps }));

  // Удаление книг (чистота).
  await evalIn(`(async () => {
    const lib = await window.api.library.list();
    for (const b of lib.books) {
      if (b.title.startsWith('E2E-книга Stages')) await window.api.library.deleteBook(b.id);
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