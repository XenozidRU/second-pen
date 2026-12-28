'use strict';
// ============================================================================
// Сквозная самопроверка Фазы 1 «ядро в поток» («Чистка и разгрузка», план
// ПЛАН_разработки_UI_UX_поток_28.12.2026.md, решения №32–№35 от 28.12.2026).
// Запускает приложение с ВРЕМЕННОЙ библиотекой (userData переопределён до
// готовности приложения), проверяет критерии приёмки Фазы 1:
//   1) «Проект»: ровно 7 вкладок (без «Озвучки»), в топбаре НЕТ кнопки
//      «Импорт» (дубль вкладки убран; канонический вход — меню книги в
//      «Библиотеке» + вкладка «Импорт»);
//   2) вкладка «Персонажи и связи»: кнопка «Настроить голос → Аудио»
//      (дедупликация голосов: панель VoicesPanel убрана, управление голосами
//      только на экране «Аудио»), кнопка ведёт на экран «Аудио».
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

  // 1. Топбар «Проекта»: нет кнопки «Импорт»; вкладок ровно 7, «Озвучки» нет.
  const topbar = await evalIn(`(() => {
    // Кнопки топбара — вне .project-tabs (там кнопки вкладок).
    const btns = [...document.querySelectorAll('.screen button')]
      .filter((b) => !b.closest('.project-tabs'))
      .map((b) => b.textContent.trim());
    const tabs = [...document.querySelectorAll('.project-tabs__tab')].map((b) => b.textContent.trim());
    return {
      importBtn: btns.includes('Импорт'),
      tabs,
      tabCount: tabs.length,
      narrationTab: tabs.includes('Озвучка')
    };
  })()`);
  check('Фаза 1: в топбаре «Проекта» нет кнопки «Импорт»', topbar.importBtn === false, JSON.stringify(topbar.tabs));
  check('Фаза 1: вкладок ровно 7, «Озвучки» нет',
    topbar.tabCount === 7 && !topbar.narrationTab &&
    ['Структура', 'Концепция', 'Основы мира', 'Персонажи и связи', 'Текст', 'Стили', 'Импорт'].every((t) => topbar.tabs.includes(t)),
    JSON.stringify(topbar.tabs));

  // 2. Вкладка «Персонажи и связи»: ссылка «Настроить голос → Аудио».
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