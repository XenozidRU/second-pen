import { useEffect, useRef, useState } from 'react';
import * as api from '../api';
import type { BookView } from '../api';
import StructureTab from '../components/structure/StructureTab';
import ConceptTab from '../components/concept/ConceptTab';
import WorldTab from '../components/world/WorldTab';
import CharactersTab from '../components/characters/CharactersTab';
import ChatPanel from '../components/chat/ChatPanel';
import TextTab from '../components/text/TextTab';
import StylesTab from '../components/styles/StylesTab';
import ImportTab from '../components/import/ImportTab';
import ExportDialog from '../components/ExportDialog';
import { ConfirmDialog, dialogError } from '../components/structure/StructureDialogs';

// Рабочая область книги (ТЗ 5.1.2–5.1.8). WP3: вкладка «Структура».
// WP4: вкладки «Концепция» (ТЗ 5.1.2), «Основы мира» (ТЗ 5.1.3) и
// «Персонажи и связи» (ТЗ 5.1.4, включая дашборд «Карта связей»).
// WP5: правая колонка «ИИ-чат» (ТЗ 7.3, 5.1.10) — сворачивается кнопкой
// в верхнем панели.
// WP6: вкладка «Текст» — генерация сцены (ТЗ 5.1.6) и вкладка «Стили» —
// библиотека стилей + анализ стиля (ТЗ 5.1.7).
// WP11: вкладка «Импорт» — мастер импорта книги (ТЗ 5.2, 7.3): три
// последовательных шага (решение №31 от 27.12.2026), журнал и предпросмотр
// с подтверждением автора.
// Фаза 1 «ядро в поток» (решения №32–№35 от 28.12.2026): вкладка «Озвучка»
// убрана — работа с озвучкой только на экране «Аудио» (мастер подготовки
// переехал туда, вкладка «Подготовка»); кнопка «Импорт» в топбаре убрана как
// дубль вкладки «Импорт» (канонический вход — меню книги в «Библиотеке»).

type ProjectTab =
  | 'structure'
  | 'concept'
  | 'world'
  | 'characters'
  | 'text'
  | 'styles'
  | 'import';

const TABS: { id: ProjectTab; label: string }[] = [
  { id: 'structure', label: 'Структура' },
  { id: 'concept', label: 'Концепция' },
  { id: 'world', label: 'Основы мира' },
  { id: 'characters', label: 'Персонажи и связи' },
  { id: 'text', label: 'Текст' },
  { id: 'styles', label: 'Стили' },
  { id: 'import', label: 'Импорт' }
];

interface ProjectScreenProps {
  book: BookView | null;
  onBack: () => void;
  /** Открыть редактор на конкретной сцене (из вкладки «Структура»). */
  onOpenScene: (sceneId: number) => void;
  /** Отладка №5: стартовая вкладка (из меню «Импорт…» в библиотеке). */
  initialTab?: ProjectTab;
  /** Фаза 1: ссылка «настроить голос → Аудио» с вкладки «Персонажи и связи». */
  onOpenAudio?: () => void;
}

export default function ProjectScreen({ book, onBack, onOpenScene, initialTab, onOpenAudio }: ProjectScreenProps) {
  const [tab, setTab] = useState<ProjectTab>(initialTab ?? 'structure');
  const [chatOpen, setChatOpen] = useState(true);
  // WP8 (ТЗ 5.1.12): экспорт книги и создание копии.
  const [exportOpen, setExportOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    []
  );

  if (!book) {
    return (
      <section className="screen">
        <h1>Проект</h1>
        <p className="screen__subtitle">Рабочая область книги</p>
        <div className="card">
          <p className="placeholder-note">
            Книга не выбрана. Откройте книгу на экране «Библиотека» — она появится здесь.
          </p>
          <div className="row">
            <button type="button" className="btn" onClick={onBack}>
              Перейти к библиотеке
            </button>
          </div>
        </div>
      </section>
    );
  }

  // WP8: создание копии книги; после успеха — короткое уведомление и возврат
  // в библиотеку (она перезагружается при монтировании и покажет копию).
  const doCopy = async () => {
    setActionError(null);
    try {
      const copy = await api.copyBook(book.id);
      setNotice(`Копия создана: «${copy.title}». Открываю библиотеку…`);
      copyTimer.current = window.setTimeout(onBack, 1200);
    } catch (e) {
      setActionError(dialogError(e));
    }
  };

  return (
    <section className="screen screen--project">
      <div className="project-topbar">
        <button type="button" className="btn btn--small btn--ghost" onClick={onBack}>
          ← Библиотека
        </button>
        <h1 className="project-topbar__title" title={book.title}>
          {book.title}
        </h1>
        {book.series_name && <span className="badge">Серия: {book.series_name}</span>}
        {/* Фаза 1: кнопка «Импорт» убрана как дубль вкладки «Импорт» (канонический
            вход — меню книги в «Библиотеке» + вкладка «Импорт» здесь). */}
        <button
          type="button"
          className="btn btn--small btn--ghost"
          title="Экспорт книги в TXT/MD/FB2/EPUB (вся книга, глава или сцена)"
          onClick={() => {
            setNotice(null);
            setActionError(null);
            setExportOpen(true);
          }}
        >
          Экспорт
        </button>
        <button
          type="button"
          className="btn btn--small btn--ghost"
          title="Создать копию книги вместе со структурой и данными"
          onClick={() => {
            setNotice(null);
            setActionError(null);
            setCopyOpen(true);
          }}
        >
          Создать копию
        </button>
        <button
          type="button"
          className={`btn btn--small${chatOpen ? ' btn--accent' : ' btn--ghost'}`}
          aria-pressed={chatOpen}
          title="Показать/скрыть правую колонку «ИИ-чат»"
          onClick={() => setChatOpen((v) => !v)}
        >
          ИИ-чат
        </button>
      </div>

      {(notice || actionError) && (
        <div className="row project-notice">
          {notice && <span className="status-ok">{notice}</span>}
          {actionError && <span className="status-err">{actionError}</span>}
        </div>
      )}

      <div className="project-body">
        <div className="project-main">
          <nav className="project-tabs" aria-label="Разделы книги">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`project-tabs__tab${tab === t.id ? ' project-tabs__tab--active' : ''}`}
                aria-current={tab === t.id ? 'page' : undefined}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>

          {tab === 'structure' && <StructureTab book={book} onOpenScene={onOpenScene} />}
          {tab === 'concept' && <ConceptTab book={book} />}
          {tab === 'world' && <WorldTab book={book} />}
          {tab === 'characters' && <CharactersTab book={book} onOpenAudio={onOpenAudio} />}
          {tab === 'text' && <TextTab book={book} onOpenScene={onOpenScene} />}
          {tab === 'styles' && <StylesTab book={book} />}
          {tab === 'import' && <ImportTab book={book} />}
        </div>

        {chatOpen && <ChatPanel book={book} onOpenScene={onOpenScene} />}
      </div>

      {exportOpen && (
        <ExportDialog
          bookId={book.id}
          bookTitle={book.title}
          onClose={() => setExportOpen(false)}
          onDone={(msg) => setNotice(msg)}
        />
      )}
      {copyOpen && (
        <ConfirmDialog
          title="Создать копию книги"
          message={
            <>
              Будет создана копия книги «{book.title}» вместе со структурой и данными (без истории чатов).
              Копия появится в библиотеке.
            </>
          }
          confirmLabel="Создать копию"
          onConfirm={doCopy}
          onClose={() => setCopyOpen(false)}
        />
      )}
    </section>
  );
}