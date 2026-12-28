'use strict';
// ============================================================================
// Сквозная самопроверка Фазы 1 «ядро в поток» («Чистка и разгрузка», план
// ПЛАН_разработки_UI_UX_поток_28.12.2026.md, решения №32–№35 от 28.12.2026).
// Запускает приложение с ВРЕМЕННОЙ библиотекой (userData переопределён до
// готовности приложения), проверяет критерии приёмки Фазы 1:
//   1) «Проект»: в топбаре НЕТ кнопки «Импорт» (дубль вкладки убран;
//      канонический вход — меню книги в «Библиотеке»); все 7 разделов книги
//      достижимы, вкладки «Озвучка» нет нигде;
//   2) вкладка «Персонажи и связи»: кнопка «Настроить голос → Аудио»
//      (дедупликация голосов: панель VoicesPanel убрана, управление голосами
//      только на экране «Аудио»), кнопка ведёт на экран «Аудио».
// Адаптация Фазы 2 (28.12.2026): «Проект» перестроен в степпер из 4 этапов
// (Замысел → Планирование → Написание → Сборка, решение №35, Вариант B);
// вкладки живут внутри этапов, поэтому проверка «7 вкладок» заменена на
// «4 этапа + все 7 разделов достижимы по этапам». Структура этапов
// подробно проверяется в scripts/check-stages.js.
// Навигация (пункты «Обложки»/«Аудио», отсутствие переключателя «Режим»)
// проверяется в scripts/check-phase2.js; экран «Аудио» и вкладка «Подготовка»
// — в scripts/check-audio.js.
// Запуск: npm run check-phase1 — требуется предварительный npm run build
// (окно грузит dist/renderer/index.html). Временная БД удаляется после проверки.
// ============================================================================

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow } = require('electron');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kabir-phase1-tmp-'));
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
    await window.api.library.createBook({ title: 'E2E-книга Phase1', seriesId: null });
  })()`);
  await win.webContents.reload();
  await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
  await sleep(800);

  // Открыть книгу из библиотеки.
  const opened = await evalIn(`(() => {
    const title = [...document.querySelectorAll('.book-card__title')]
      .find((b) => b.textContent.includes('E2E-книга Phase1'));
    if (!title) return false;
    title.click();
    return true;
  })()`);
  check('книга открывается из библиотеки', opened);
  await sleep(500);

  // Клик по этапу степпера; возвращает список вкладок этапа.
  const clickStage = (label) => evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-stage')].find((x) => x.textContent.trim().includes(${JSON.stringify(label)}));
    if (!b) return null;
    b.click();
    return true;
  })()`);
  const readTabs = () => evalIn(`[...document.querySelectorAll('.project-tabs__tab')].map((b) => b.textContent.trim())`);

  // 1. Топбар «Проекта»: нет кнопки «Импорт» (кнопки степпера — не топбар).
  const topbar = await evalIn(`(() => {
    // Кнопки топбара — вне .project-tabs (вкладки) и вне .project-stages (степпер).
    const btns = [...document.querySelectorAll('.screen button')]
      .filter((b) => !b.closest('.project-tabs') && !b.closest('.project-stages'))
      .map((b) => b.textContent.trim());
    return { importBtn: btns.includes('Импорт') };
  })()`);
  check('Фаза 1: в топбаре «Проекта» нет кнопки «Импорт»', topbar.importBtn === false);

  // 2. Все 7 разделов книги достижимы по этапам; «Озвучки» нет нигде.
  const stageTabs = {};
  for (const stage of ['Замысел', 'Планирование', 'Написание', 'Сборка']) {
    const clicked = await clickStage(stage);
    if (!clicked) { stageTabs[stage] = null; continue; }
    await sleep(250);
    stageTabs[stage] = await readTabs();
  }
  const allTabs = Object.values(stageTabs).flat();
  const expected = ['Структура', 'Концепция', 'Основы мира', 'Персонажи и связи', 'Текст', 'Стили', 'Импорт'];
  check('Фаза 1 (адаптация Фазы 2): все 7 разделов достижимы по этапам, «Озвучки» нет',
    Object.values(stageTabs).every((t) => Array.isArray(t)) &&
    expected.every((t) => allTabs.includes(t)) && !allTabs.includes('Озвучка'),
    JSON.stringify(stageTabs));

  // 3. Вкладка «Персонажи и связи» (этап «Планирование»): ссылка «Настроить голос → Аудио».
  await clickStage('Планирование');
  await sleep(250);
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.project-tabs__tab')].find((x) => x.textContent.trim() === 'Персонажи и связи');
    if (b) b.click();
  })()`);
  await sleep(500);
  const charsUi = await evalIn(`(() => {
    const btns = [...document.querySelectorAll('.screen button')].map((b) => b.textContent.trim());
    return {
      link: btns.includes('Настроить голос → Аудио'),
      oldVoicesBtn: btns.includes('Голоса озвучки')
    };
  })()`);
  check('Фаза 1: на вкладке «Персонажи» есть ссылка «Настроить голос → Аудио», старой кнопки «Голоса озвучки» нет',
    charsUi.link && !charsUi.oldVoicesBtn, JSON.stringify(charsUi));

  // Клик по ссылке → экран «Аудио».
  await evalIn(`(() => {
    const b = [...document.querySelectorAll('.screen button')].find((x) => x.textContent.trim() === 'Настроить голос → Аудио');
    if (b) b.click();
  })()`);
  await sleep(600);
  const audioScreen = await evalIn(`(() => {
    const h1 = document.querySelector('.screen h1');
    return { h1: h1 ? h1.textContent.trim() : null };
  })()`);
  check('Фаза 1: ссылка «Настроить голос → Аудио» открывает экран «Аудио»',
    audioScreen.h1 === 'Аудио', JSON.stringify(audioScreen));

  // Удаление книги (чистота).
  await evalIn(`(async () => {
    const lib = await window.api.library.list();
    const b = lib.books.find((x) => x.title === 'E2E-книга Phase1');
    if (b) await window.api.library.deleteBook(b.id);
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