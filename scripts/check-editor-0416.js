'use strict';
// ============================================================================
// Живая проверка релиза 0.4.16 в Electron (решения №36–39 ТЗ v2.0). Запускает
// приложение с ВРЕМЕННОЙ библиотекой (userData переопределён до готовности
// приложения) и проверяет в реальном UI:
//   1) решение №39 — навигатор СЛЕВА от документа (порядок в .editor-main,
//      граница у навигатора справа);
//   2) решение №36 — сплиттер (role=separator), пресеты «Обычно»/«Широко» и
//      счётчик «px ≈ симв.» на верхней панели; ширина по умолчанию 880 px,
//      «Широко» = максимум колонки, «Обычно» = сброс 880; сохранение в
//      localStorage `kabir.editor.docWidth`; стрелки сплиттера (±20 px) и
//      двойной клик (сброс);
//   3) решение №36 — «режим рукописи» в обоих режимах: карточка рукописи
//      заполняет колонку (max-width: 100%), сплиттер и пресеты работают и в
//      рукописи (ширина колонки подчиняется сплиттеру);
//   4) решение №37 — автозамена «--» → «— » (тире диалога + пробел) при наборе
//      текста в сцене (реальные события ввода; запасной путь — прямой вызов
//      handleTextInput плагина inputRules);
//   5) решение №38 — «Удалить сцену…» отключена у сцены с текстом (с пояснением
//      в title) и активна у пустой сцены (бэкенд-отклонение непустых глав/сцен
//      покрыто smoke-structure/smoke-ai/smoke-rag).
// Запуск: npm run check-editor-0416 — требуется предварительный npm run build
// (окно грузит dist/renderer/index.html). Временная БД удаляется после проверки.
// ============================================================================

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow } = require('electron');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kabir-editor0416-tmp-'));
require('../src/main/main.js');
app.setPath('userData', tmpDir);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => results.push({ name, ok: !!ok, extra });

// Перевод на этап/вкладку «Проекта» (как в check-phase5).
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

// Открыть книгу из библиотеки по ТОЧНОМУ названию.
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
  // Дефолтное окно 1280 px слишком узко для пресета «Обычно» (880 px): колонка
  // клампится до ~689 px. Разворачиваем окно, чтобы проверить неклампленный путь.
  win.setSize(1600, 900);
  await new Promise((resolve) => {
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
    else resolve();
  });
  await sleep(800);

  const evalIn = (code) => win.webContents.executeJavaScript(code);

  // 1. Фикстуры через API: книга с двумя главами — сцена с текстом и пустая
  //    сцена (для меню удаления и для проверки автозамены в сценах).
  const fx = await evalIn(`(async () => {
    const book = await window.api.library.createBook({ title: 'E2E-check-0.4.16', seriesId: null });
    const pl = await window.api.structure.createPlotline(book.id, 'Линия 0416');
    const act = await window.api.structure.createAct(pl.id, 'Акт 0416');
    const ch1 = await window.api.structure.createChapter(act.id, 'Глава с текстом');
    const ch2 = await window.api.structure.createChapter(act.id, 'Глава пустая');
    const s1 = await window.api.structure.createScene(ch1.id, 'Сцена с текстом');
    const s2 = await window.api.structure.createScene(ch2.id, 'Сцена пустая');
    await window.api.structure.saveScene(s1.id, '', 'Текст сцены для живой проверки релиза 0.4.16.');
    return { bookId: book.id, ch1: ch1.id, ch2: ch2.id, s1: s1.id, s2: s2.id };
  })()`);
  check('фикстуры 0.4.16: книга с двумя главами и сценами создана',
    fx.bookId > 0 && fx.ch1 > 0 && fx.ch2 > 0 && fx.s1 > 0 && fx.s2 > 0, JSON.stringify(fx));

  await win.webContents.reload();
  await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
  await sleep(800);

  const opened = await openBookByTitle(evalIn, 'E2E-check-0.4.16');
  check('книга открывается из библиотеки', opened);
  await sleep(500);

  // Открыть редактор: этап «Сборка» → клик по сцене (проверенный путь check-phase5).
  await gotoStageTab(evalIn, 'Сборка', 'Сборка');
  await evalIn(`(async () => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Развернуть все');
    if (b) b.click();
    await new Promise((r) => setTimeout(r, 400));
    const sc = document.querySelector('.assembly-scene');
    if (sc) sc.click();
  })()`);
  await sleep(1500);
  const inEditor = await evalIn(`!!document.querySelector('.screen--editor')`);
  check('редактор открыт (блоки сцен)', inEditor);

  // 2. Решение №39: навигатор СЛЕВА от документа.
  const layout = await evalIn(`(() => {
    const main = document.querySelector('.editor-main');
    if (!main) return null;
    const kids = [...main.children].map((el) => el.className.toString().split(' ')[0]);
    const nav = document.querySelector('.editor-navigator');
    const cs = nav ? getComputedStyle(nav) : null;
    return {
      kids,
      navBorderRight: cs ? cs.borderRightWidth : null,
      navBorderLeft: cs ? cs.borderLeftWidth : null
    };
  })()`);
  check(
    'решение №39: навигатор слева (порядок: навигатор → сплиттер → документ; граница справа)',
    layout &&
      layout.kids[0] === 'editor-navigator' &&
      layout.kids[1] === 'editor-splitter' &&
      layout.kids[2] === 'editor-document' &&
      parseFloat(layout.navBorderRight) > 0 &&
      parseFloat(layout.navBorderLeft) === 0,
    JSON.stringify(layout)
  );

  // 3. Решение №36: сплиттер, пресеты, счётчик, ширина по умолчанию 880 px.
  const topbar = await evalIn(`(() => {
    const sp = document.querySelector('.editor-splitter');
    const grp = document.querySelector('.editor-topbar__width');
    const btns = grp ? [...grp.querySelectorAll('button')].map((b) => ({ t: b.textContent.trim(), on: b.classList.contains('is-on') })) : [];
    const readout = document.querySelector('.editor-topbar__readout');
    const doc = document.querySelector('.editor-document');
    return {
      splitter: sp ? { role: sp.getAttribute('role'), tabindex: sp.getAttribute('tabindex') } : null,
      btns,
      readout: readout ? readout.textContent.trim().replace(/\\s+/g, ' ') : null,
      docWidth: doc ? doc.style.width : null
    };
  })()`);
  check(
    'решение №36: сплиттер (role=separator), пресеты «Обычно»/«Широко», счётчик «880 px ≈ 110 симв.»',
    topbar.splitter && topbar.splitter.role === 'separator' &&
      topbar.btns.length === 2 &&
      topbar.btns[0].t === 'Обычно' && topbar.btns[0].on === true &&
      topbar.btns[1].t === 'Широко' &&
      topbar.readout === '880 px ≈ 110 симв.' &&
      topbar.docWidth === '880px',
    JSON.stringify(topbar)
  );

  // 4. Пресет «Широко»: колонка максимально широкая; localStorage обновлён.
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.editor-topbar__width button')].find((x) => x.textContent.trim() === 'Широко');
    if (b) b.click();
  })()`);
  await sleep(300);
  const wide = await evalIn(`(() => {
    const doc = document.querySelector('.editor-document');
    const main = document.querySelector('.editor-main');
    const readout = document.querySelector('.editor-topbar__readout').textContent.trim().replace(/\\s+/g, ' ');
    return {
      w: parseInt(doc.style.width, 10),
      expect: Math.max(360, main.clientWidth - 287),
      readout,
      ls: localStorage.getItem('kabir.editor.docWidth')
    };
  })()`);
  check(
    'решение №36: «Широко» — колонка максимум (ширина окна − навигатор 280 − сплиттер 7), счётчик и localStorage обновлены',
    wide.w === wide.expect && wide.w > 880 &&
      wide.readout === `${wide.w} px ≈ ${Math.round(wide.w / 8)} симв.` &&
      wide.ls === String(wide.w),
    JSON.stringify(wide)
  );

  // 5. Пресет «Обычно»: сброс к 880 px.
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.editor-topbar__width button')].find((x) => x.textContent.trim() === 'Обычно');
    if (b) b.click();
  })()`);
  await sleep(300);
  const normal = await evalIn(`(() => {
    const doc = document.querySelector('.editor-document');
    const on = [...document.querySelectorAll('.editor-topbar__width button')].find((x) => x.textContent.trim() === 'Обычно').classList.contains('is-on');
    return { w: parseInt(doc.style.width, 10), on, ls: localStorage.getItem('kabir.editor.docWidth') };
  })()`);
  check(
    'решение №36: «Обычно» — сброс к 880 px, кнопка подсвечена, localStorage сохранён',
    normal.w === 880 && normal.on === true && normal.ls === '880',
    JSON.stringify(normal)
  );

  // 6. Сплиттер с клавиатуры: ArrowLeft — колонка шире (+20), двойной клик — сброс.
  await evalIn(`(() => {
    const sp = document.querySelector('.editor-splitter');
    sp.focus();
    sp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  })()`);
  await sleep(250);
  const kbd = await evalIn(`parseInt(document.querySelector('.editor-document').style.width, 10)`);
  check('решение №36: стрелка Left на сплиттере — колонка шире на 20 px (900)', kbd === 900, String(kbd));

  await evalIn(`(() => {
    const sp = document.querySelector('.editor-splitter');
    sp.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  })()`);
  await sleep(250);
  const dbl = await evalIn(`(() => ({
    w: parseInt(document.querySelector('.editor-document').style.width, 10),
    ls: localStorage.getItem('kabir.editor.docWidth')
  }))()`);
  check('решение №36: двойной клик по сплиттеру — сброс к 880 px и сохранение',
    dbl.w === 880 && dbl.ls === '880', JSON.stringify(dbl));

  // 7. Решение №37: автозамена «--» → «— ». Реальные события ввода (char);
  //    запасной путь — прямой вызов handleTextInput плагина inputRules.
  const focused = await evalIn(`(() => {
    const pm = document.querySelector('.editor-scene .ProseMirror');
    if (!pm) return false;
    pm.focus();
    return document.activeElement === pm;
  })()`);
  let sent = false;
  try {
    win.webContents.sendInputEvent({ type: 'char', keyCode: '-', text: '-' });
    await sleep(150);
    win.webContents.sendInputEvent({ type: 'char', keyCode: '-', text: '-' });
    sent = true;
  } catch {
    sent = false; // события не приняты — проверяем правило прямым вызовом ниже
  }
  await sleep(500);
  let dashTxt = await evalIn(`document.querySelector('.editor-scene .ProseMirror').textContent`);
  let dashVia = sent && focused && dashTxt.includes('— ') ? 'sendInputEvent' : null;
  if (!dashVia) {
    dashVia = await evalIn(`(() => {
      const pm = document.querySelector('.editor-scene .ProseMirror');
      const view = pm.pmViewDesc;
      if (!view) return null;
      let pos = null;
      view.state.doc.forEach((node, offset) => {
        if (pos === null && node.isTextblock) pos = offset + node.content.size;
      });
      if (pos === null) return null;
      return view.someProp('handleTextInput', (f) => f(view, pos, pos, '--', () => false)) === true ? 'handleTextInput' : null;
    })()`);
    await sleep(400);
    if (dashVia) dashTxt = await evalIn(`document.querySelector('.editor-scene .ProseMirror').textContent`);
  }
  check(
    `решение №37: «--» заменяется на «— » (путь: ${dashVia || 'не сработало'})`,
    !!dashVia && dashTxt.includes('— '),
    dashTxt.slice(-60)
  );

  // 8. Решение №38: меню сцены — «Удалить сцену…» отключена у сцены с текстом.
  await evalIn(`(() => {
    const btn = document.querySelector('.editor-scene .editor-scene__head .tree-menu__btn');
    if (btn) btn.click();
  })()`);
  await sleep(300);
  const menuText = await evalIn(`(() => {
    const del = [...document.querySelectorAll('.menu [role=menuitem]')].find((b) => b.textContent.trim().startsWith('Удалить сцену'));
    return del ? { disabled: del.disabled, title: del.title || '' } : null;
  })()`);
  check(
    'решение №38: «Удалить сцену…» отключена у сцены с текстом (есть пояснение)',
    menuText && menuText.disabled === true && menuText.title.length > 0,
    JSON.stringify(menuText)
  );
  await evalIn(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  await sleep(250);

  // 9. Решение №38: у пустой сцены пункт активен.
  await evalIn(`(() => {
    const heads = document.querySelectorAll('.editor-scene .editor-scene__head');
    const btn = heads[1] ? heads[1].querySelector('.tree-menu__btn') : null;
    if (btn) btn.click();
  })()`);
  await sleep(300);
  const menuEmpty = await evalIn(`(() => {
    const del = [...document.querySelectorAll('.menu [role=menuitem]')].find((b) => b.textContent.trim().startsWith('Удалить сцену'));
    return del ? { disabled: del.disabled } : null;
  })()`);
  check('решение №38: «Удалить сцену…» активна у пустой сцены',
    menuEmpty && menuEmpty.disabled === false, JSON.stringify(menuEmpty));
  await evalIn(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  await sleep(250);

  // 10. Решение №36 в «режиме рукописи»: карточка заполняет колонку, сплиттер
  //     и пресеты работают (ширина колонки подчиняется сплиттеру в обоих режимах).
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.editor-topbar button')].find((x) => x.textContent.trim() === 'Режим рукописи');
    if (b) b.click();
  })()`);
  await sleep(1200);
  const ms = await evalIn(`(() => {
    const card = document.querySelector('.editor-manuscript');
    const doc = document.querySelector('.editor-document');
    return {
      hasCard: !!card,
      maxWidth: card ? getComputedStyle(card).maxWidth : null,
      docWidth: doc ? parseInt(doc.style.width, 10) : null,
      splitter: !!document.querySelector('.editor-splitter')
    };
  })()`);
  check(
    'решение №36: «режим рукописи» — карточка заполняет колонку (max-width: 100%), сплиттер на месте',
    ms.hasCard && ms.maxWidth === '100%' && ms.splitter && ms.docWidth === 880,
    JSON.stringify(ms)
  );

  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.editor-topbar__width button')].find((x) => x.textContent.trim() === 'Широко');
    if (b) b.click();
  })()`);
  await sleep(300);
  const msWide = await evalIn(`(() => {
    const doc = document.querySelector('.editor-document');
    const card = document.querySelector('.editor-manuscript');
    return {
      docWidth: doc ? parseInt(doc.style.width, 10) : null,
      cardWidth: card ? card.getBoundingClientRect().width : null,
      docInner: doc ? doc.clientWidth : null
    };
  })()`);
  check(
    'решение №36: в рукописи «Широко» — колонка расширилась, карточка следует за ней',
    msWide.docWidth !== null && msWide.docWidth > 880 &&
      msWide.cardWidth !== null && msWide.cardWidth > 0 &&
      Math.abs(msWide.cardWidth - (msWide.docInner - 56)) < 8,
    JSON.stringify(msWide)
  );
  // Возврат к сценам.
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.editor-topbar button')].find((x) => x.textContent.trim() === '← К сценам');
    if (b) b.click();
  })()`);
  await sleep(600);

  // 11. Удаление тестовых данных (чистота).
  await evalIn(`(async () => {
    const lib = await window.api.library.list();
    for (const b of lib.books) {
      if (b.title.startsWith('E2E-check-0.4.16')) await window.api.library.deleteBook(b.id);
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