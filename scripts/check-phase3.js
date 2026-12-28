'use strict';
// ============================================================================
// Сквозная самопроверка Фазы 3 «ядро в поток» («Ядро: Планирование», план
// ПЛАН_разработки_UI_UX_поток_28.12.2026.md, решения №32–№35 от 28.12.2026,
// рекомендации R2/R6 анализа UI/UX). Запускает приложение с ВРЕМЕННОЙ
// библиотекой (userData переопределён до готовности приложения), проверяет
// критерии приёмки Фазы 3:
//   1) единая область «Планирования»: шапка с заголовком и ОДНИМ контролом
//      «Книга/Серия» (вместо радиогрупп в «Персонажах» и «Мире» — M8/R6);
//   2) постоянная левая панель-дерево (события / персонажи / элементы мира);
//   3) кросс-ссылки работают: имя персонажа в событии → карточка персонажа;
//      карточка персонажа → упоминания в событиях; пункт дерева → карточка
//      элемента мира;
//   4) действия «Скопировать в цикл/книгу» — в меню пунктов дерева (одно
//      discoverable место, R6);
//   5) структура вкладок этапа не изменилась: «Структура», «Основы мира»,
//      «Персонажи и связи» (регресс Фазы 2).
// Соседние проверки: критерии Фазы 2 — scripts/check-stages.js; вкладки
// «Проекта» в IPC-цепочках — scripts/check-wp4.js.
// Запуск: npm run check-phase3 — требуется предварительный npm run build
// (окно грузит dist/renderer/index.html). Временная БД удаляется после проверки.
// ============================================================================

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow } = require('electron');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kabir-phase3-tmp-'));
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

  // Серия и книга через API.
  await evalIn(`(async () => {
    const s = await window.api.library.createSeries('E2E-цикл Phase3');
    await window.api.library.createBook({ title: 'E2E-книга Phase3', seriesId: s.id });
  })()`);
  await win.webContents.reload();
  await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
  await sleep(800);

  // Открыть книгу из библиотеки.
  const opened = await evalIn(`(() => {
    const title = [...document.querySelectorAll('.book-card__title')]
      .find((b) => b.textContent.includes('E2E-книга Phase3'));
    if (!title) return false;
    title.click();
    return true;
  })()`);
  check('книга открывается из библиотеки', opened);
  await sleep(500);

  // Этап «Планирование».
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-stage')].find((x) => x.textContent.trim().includes('Планирование'));
    if (b) b.click();
  })()`);
  await sleep(500);

  // 1. Структура вкладок этапа не изменилась (регресс Фазы 2).
  const tabs = await evalIn(`[...document.querySelectorAll('.project-tabs__tab')].map((b) => b.textContent.trim())`);
  check(
    'Фаза 3: вкладки этапа «Планирование» не изменились (Структура / Основы мира / Персонажи и связи)',
    JSON.stringify(tabs) === JSON.stringify(['Структура', 'Основы мира', 'Персонажи и связи']),
    JSON.stringify(tabs)
  );

  // 2. Единый контрол «Книга/Серия» наверху области (M8/R6).
  const scopeUi = await evalIn(`(() => {
    const head = document.querySelector('.planning-head');
    const scope = document.querySelector('.planning-scope');
    const btns = scope ? [...scope.querySelectorAll('.planning-scope__btn')].map((b) => b.textContent.trim()) : [];
    // Радиогруппы «Область персонажей»/«Область мира» внутри вкладок убраны.
    const oldGroups = [...document.querySelectorAll('[role="radiogroup"]')]
      .map((g) => g.getAttribute('aria-label'))
      .filter((l) => l === 'Область персонажей' || l === 'Область мира');
    return {
      head: !!head,
      headTitle: head ? head.querySelector('.planning-head__title')?.textContent.trim() : null,
      scope: !!scope,
      btns,
      oldGroups,
      scopeCount: document.querySelectorAll('.planning-scope').length
    };
  })()`);
  check(
    'Фаза 3: единый контрол «Книга/Серия» наверху области «Планирование»',
    scopeUi.head && scopeUi.headTitle === 'Планирование' && scopeUi.scope &&
    JSON.stringify(scopeUi.btns) === JSON.stringify(['Книга', 'Серия']) && scopeUi.scopeCount === 1,
    JSON.stringify(scopeUi)
  );
  check(
    'Фаза 3 (M8/R6): радиогруппы «Область персонажей»/«Область мира» во вкладках убраны',
    scopeUi.oldGroups.length === 0,
    JSON.stringify(scopeUi.oldGroups)
  );

  // 3. Левая панель-дерево присутствует.
  const treeUi = await evalIn(`(() => {
    const tree = document.querySelector('.planning-tree');
    if (!tree) return { tree: false };
    const groups = [...tree.querySelectorAll('.planning-tree__group-title')].map((g) => g.textContent.trim());
    return { tree: true, groups };
  })()`);
  check(
    'Фаза 3: левая панель-дерево «Планирования» с группами События/Персонажи/Мир',
    treeUi.tree && ['События', 'Персонажи', 'Мир'].every((g) => (treeUi.groups || []).some((x) => x.startsWith(g))),
    JSON.stringify(treeUi)
  );

  // Данные для проверок: событие с именем персонажа в описании, персонаж, элемент мира.
  // Создаются через API (в обход UI), поэтому после создания — перезагрузка окна,
  // чтобы разделы и дерево-обзор перечитали данные (в живом приложении данные
  // создаются через UI разделов, и дерево обновляется через onDataChanged).
  await evalIn(`(async () => {
    const lib = await window.api.library.list();
    const book = lib.books.find((b) => b.title === 'E2E-книга Phase3');
    window.__p3book = book;
    await window.api.structure.createPlotline(book.id, 'Линия А', 'Иван Кольцов ведёт отряд в город.');
    await window.api.characters.create(book.id, 'Иван Кольцов');
    const cat = await window.api.world.createCategory(book.id, 'Локации');
    await window.api.world.createElement(book.id, cat.id);
  })()`);
  await win.webContents.reload();
  await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
  await sleep(800);
  await evalIn(`(() => {
    const title = [...document.querySelectorAll('.book-card__title')]
      .find((b) => b.textContent.includes('E2E-книга Phase3'));
    if (title) title.click();
  })()`);
  await sleep(500);
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-stage')].find((x) => x.textContent.trim().includes('Планирование'));
    if (b) b.click();
  })()`);
  await sleep(700);
  const treeItems = await evalIn(`(() => {
    const tree = document.querySelector('.planning-tree');
    const names = tree ? [...tree.querySelectorAll('.planning-tree__name')].map((n) => n.textContent.trim()) : [];
    return names;
  })()`);
  check(
    'Фаза 3: дерево показывает событие, персонажа и элемент мира',
    treeItems.some((n) => n === 'Линия А') && treeItems.some((n) => n === 'Иван Кольцов') && treeItems.length >= 3,
    JSON.stringify(treeItems)
  );

  // 4. Кросс-ссылка «имя персонажа в событии → карточка персонажа» (Структура).
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-tabs__tab')].find((x) => x.textContent.trim() === 'Структура');
    if (b) b.click();
  })()`);
  await sleep(600);
  const xrefUi = await evalIn(`(() => {
    const links = [...document.querySelectorAll('.structure .tree-row--plotline .xref')].map((b) => b.textContent.trim());
    return links;
  })()`);
  check(
    'Фаза 3: в событии «Структуры» имя персонажа — кликабельная кросс-ссылка',
    xrefUi.includes('Иван Кольцов'),
    JSON.stringify(xrefUi)
  );
  // Клик по ссылке → вкладка «Персонажи и связи», персонаж выбран.
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.structure .tree-row--plotline .xref')].find((x) => x.textContent.trim() === 'Иван Кольцов');
    if (b) b.click();
  })()`);
  await sleep(800);
  const afterXref = await evalIn(`(() => {
    const active = document.querySelector('.project-tabs__tab--active')?.textContent.trim();
    const cardName = document.querySelector('.character-card__name')?.textContent.trim() ?? null;
    const selected = document.querySelector('.characters-list__item--active .characters-list__name')?.textContent.trim();
    return { active, cardName, selected };
  })()`);
  check(
    'Фаза 3: клик по имени персонажа в событии открывает его карточку («Персонажи и связи»)',
    afterXref.active === 'Персонажи и связи' &&
    (afterXref.cardName === 'Иван Кольцов' || afterXref.selected === 'Иван Кольцов'),
    JSON.stringify(afterXref)
  );

  // 5. Блок «Упоминается в событиях» в карточке персонажа → событие в «Структуре».
  const mentionsUi = await evalIn(`(() => {
    const block = document.querySelector('.char-mentions');
    const chips = block ? [...block.querySelectorAll('.xref')].map((b) => b.textContent.trim()) : [];
    return { block: !!block, chips };
  })()`);
  check(
    'Фаза 3: карточка персонажа показывает «Упоминается в событиях»',
    mentionsUi.block && mentionsUi.chips.some((c) => c.includes('Линия А')),
    JSON.stringify(mentionsUi)
  );
  await evalIn(`(() => {
    const b = document.querySelector('.char-mentions .xref');
    if (b) b.click();
  })()`);
  await sleep(800);
  const afterMention = await evalIn(`(() => {
    const active = document.querySelector('.project-tabs__tab--active')?.textContent.trim();
    const focused = document.querySelector('.tree-row--focus');
    return { active, focused: !!focused };
  })()`);
  check(
    'Фаза 3: упоминание в событиях открывает «Структуру» с подсвеченным событием',
    afterMention.active === 'Структура' && afterMention.focused,
    JSON.stringify(afterMention)
  );

  // 6. Дерево: клик по элементу мира → «Основы мира», элемент развёрнут/подсвечен.
  await evalIn(`(() => {
    const tree = document.querySelector('.planning-tree');
    const btn = tree ? [...tree.querySelectorAll('.planning-tree__btn')].find((b) => b.textContent.includes('Элемент 1')) : null;
    if (btn) btn.click();
  })()`);
  await sleep(800);
  const afterTreeEl = await evalIn(`(() => {
    const active = document.querySelector('.project-tabs__tab--active')?.textContent.trim();
    const focused = document.querySelector('.world-element--focus');
    const expanded = focused ? focused.classList.contains('world-element--expanded') : false;
    return { active, focused: !!focused, expanded };
  })()`);
  check(
    'Фаза 3: пункт дерева «Мир» открывает карточку элемента («Основы мира»)',
    afterTreeEl.active === 'Основы мира' && afterTreeEl.focused && afterTreeEl.expanded,
    JSON.stringify(afterTreeEl)
  );

  // 7. Переключение области «Серия»: единый контрол меняет данные персонажей.
  await evalIn(`(async () => {
    const s = await window.api.library.list();
    const series = s.series.find((x) => x.name === 'E2E-цикл Phase3');
    await window.api.characters.createSeries(series.id, 'Серийный герой');
  })()`);
  await evalIn(`(() => {
    const btn = [...document.querySelectorAll('.planning-scope__btn')].find((b) => b.textContent.trim() === 'Серия');
    if (btn) btn.click();
  })()`);
  await sleep(500);
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-tabs__tab')].find((x) => x.textContent.trim() === 'Персонажи и связи');
    if (b) b.click();
  })()`);
  await sleep(700);
  const seriesScope = await evalIn(`(() => {
    const names = [...document.querySelectorAll('.characters-list__name')].map((n) => n.textContent.trim());
    // В «Структуре» при области «Серия» блок событий цикла — сверху.
    return names;
  })()`);
  check(
    'Фаза 3: контрол «Серия» показывает серийных персонажей (книжные — скрыты)',
    seriesScope.includes('Серийный герой') && !seriesScope.includes('Иван Кольцов'),
    JSON.stringify(seriesScope)
  );
  // Возврат в область «Книга».
  await evalIn(`(() => {
    const btn = [...document.querySelectorAll('.planning-scope__btn')].find((b) => b.textContent.trim() === 'Книга');
    if (btn) btn.click();
  })()`);
  await sleep(500);

  // 8. Копирование из дерева: меню книжного персонажа — «Скопировать в цикл».
  const copyUi = await evalIn(`(async () => {
    const tree = document.querySelector('.planning-tree');
    const item = tree ? [...tree.querySelectorAll('.planning-tree__item')].find((it) => it.textContent.includes('Иван Кольцов')) : null;
    if (!item) return { item: false };
    const menuBtn = item.querySelector('.tree-menu__btn');
    if (!menuBtn) return { item: true, menu: false };
    menuBtn.click();
    await new Promise((r) => setTimeout(r, 200));
    const items = [...(item.querySelectorAll('.menu__item, .menu button, [role="menuitem"]'))].map((b) => b.textContent.trim());
    return { item: true, menu: true, items };
  })()`);
  check(
    'Фаза 3: меню пункта дерева содержит «Скопировать в цикл» (одно место действий копирования)',
    copyUi.item && copyUi.menu && copyUi.items.some((i) => i === 'Скопировать в цикл'),
    JSON.stringify(copyUi)
  );
  // Клик по «Скопировать в цикл» — уведомление об успехе.
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('[role="menuitem"], .menu button')].find((x) => x.textContent.trim() === 'Скопировать в цикл');
    if (b) b.click();
  })()`);
  await sleep(700);
  const copyNotice = await evalIn(`(() => {
    const ok = document.querySelector('.status-ok');
    return ok ? ok.textContent.trim() : null;
  })()`);
  check(
    'Фаза 3: копирование персонажа в цикл из дерева завершается уведомлением',
    !!copyNotice && copyNotice.includes('скопирован'),
    JSON.stringify(copyNotice)
  );

  // 9. Удаление тестовых данных (чистота).
  await evalIn(`(async () => {
    const lib = await window.api.library.list();
    for (const b of lib.books) {
      if (b.title.startsWith('E2E-книга Phase3')) await window.api.library.deleteBook(b.id);
    }
    const s = await window.api.library.list();
    for (const x of s.series) {
      if (x.name.startsWith('E2E-цикл Phase3')) await window.api.library.deleteSeries(x.id);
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