import { Fragment, useEffect, useRef, useState } from 'react';
import * as api from '../api';
import type { BookView, ExportScope } from '../api';
import ConceptTab from '../components/concept/ConceptTab';
import ChatPanel from '../components/chat/ChatPanel';
import TextTab from '../components/text/TextTab';
import StylesTab from '../components/styles/StylesTab';
import ImportTab from '../components/import/ImportTab';
import AssemblyTab from '../components/assembly/AssemblyTab';
import ExportDialog from '../components/ExportDialog';
import PlanningArea, { type PlanningTab } from '../components/planning/PlanningArea';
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
// Фаза 2 «ядро в поток» (решение №35, Вариант B — степпер этапов): «Проект»
// перестроен из плоского ряда вкладок в 4 этапа авторского пути
// (Замысел → Планирование → Написание → Сборка). Вкладки разложены по этапам:
// Замысел=Концепция; Планирование=Структура+Основы мира+Персонажи и связи;
// Написание=Текст+Стили; Сборка=«Сборка книги» (заглушка, заполняется в
// Фазе 5) + Импорт (решение разработчика для Фазы 2: мастер импорта остаётся
// вкладкой этапа «Сборка» — операция жизненного цикла книги, а не творческого
// потока; канонический вход из «Библиотеки» (меню «Импорт…» пустой книги)
// открывает проект сразу на этом этапе/вкладке — ТЗ план §3.2).
// Фаза 3 «ядро в поток» (план §4, фаза 3; R2/R6): этап «Планирование» — единая
// область PlanningArea: один контрол «Книга/Серия» наверху (вместо радиогрупп в
// вкладках), левое дерево-обзор (события/персонажи/мир), кросс-ссылки и единое
// место действий «Скопировать в цикл/книгу» (меню пунктов дерева).
// Фаза 5 «ядро в поток» (план §4, фаза 5): вкладка «Сборка» этапа «Сборка» —
// представление «Сборка книги» (AssemblyTab): главы, собранные из сцен,
// индикатор готовности (черновик/готово), видимый «режим рукописи» и понятный
// путь к экспорту (вся книга / глава). Заглушка Фазы 2 заменена.

type ProjectTab =
  | 'structure'
  | 'concept'
  | 'world'
  | 'characters'
  | 'text'
  | 'styles'
  | 'import'
  | 'assembly';

type ProjectStage = 'idea' | 'planning' | 'writing' | 'assembly';

interface StageDef {
  id: ProjectStage;
  label: string;
  /** Пояснение этапа (всплывающая подсказка степпера). */
  hint: string;
  tabs: { id: ProjectTab; label: string }[];
}

// Этапы авторского пути (ТЗ план §3.1, Вариант B). Порядок = поток.
const STAGES: StageDef[] = [
  {
    id: 'idea',
    label: 'Замысел',
    hint: 'Концепция книги — 8 полей',
    tabs: [{ id: 'concept', label: 'Концепция' }]
  },
  {
    id: 'planning',
    label: 'Планирование',
    hint: 'Структура, основы мира, персонажи и связи',
    tabs: [
      { id: 'structure', label: 'Структура' },
      { id: 'world', label: 'Основы мира' },
      { id: 'characters', label: 'Персонажи и связи' }
    ]
  },
  {
    id: 'writing',
    label: 'Написание',
    hint: 'Генерация текста сцен и библиотека стилей',
    tabs: [
      { id: 'text', label: 'Текст' },
      { id: 'styles', label: 'Стили' }
    ]
  },
  {
    id: 'assembly',
    label: 'Сборка',
    hint: 'Сборка книги и импорт готовой книги',
    tabs: [
      { id: 'assembly', label: 'Сборка' },
      { id: 'import', label: 'Импорт' }
    ]
  }
];

const stageOfTab = (tab: ProjectTab): ProjectStage =>
  STAGES.find((s) => s.tabs.some((t) => t.id === tab))?.id ?? 'idea';

interface ProjectScreenProps {
  book: BookView | null;
  onBack: () => void;
  /** Открыть редактор на конкретной сцене (из вкладки «Структура»). */
  onOpenScene: (sceneId: number) => void;
  /** Отладка №5: стартовая вкладка (из меню «Импорт…» в библиотеке). */
  initialTab?: ProjectTab;
  /** Фаза 1: ссылка «настроить голос → Аудио» с вкладки «Персонажи и связи». */
  onOpenAudio?: () => void;
  /** Фаза 5: «режим рукописи» с вкладки «Сборка» — редактор на сплошном чтении. */
  onOpenManuscript?: () => void;
}

export default function ProjectScreen({
  book,
  onBack,
  onOpenScene,
  initialTab,
  onOpenAudio,
  onOpenManuscript
}: ProjectScreenProps) {
  // Фаза 2: состояние = этап + вкладка внутри этапа. Дефолт — начало авторского
  // пути («Замысел»); вход из меню «Импорт…» в библиотеке открывает этап
  // «Сборка» с вкладкой «Импорт».
  const [stage, setStage] = useState<ProjectStage>(initialTab ? stageOfTab(initialTab) : 'idea');
  const [tab, setTab] = useState<ProjectTab>(initialTab ?? 'concept');
  const [chatOpen, setChatOpen] = useState(true);
  // WP8 (ТЗ 5.1.12): экспорт книги и создание копии. Фаза 5: диалог экспорта
  // открывается и из топбара (вся книга), и из вкладки «Сборка» (вся книга /
  // конкретная глава — пресет scope/chapterId).
  const [exportState, setExportState] = useState<{ scope: ExportScope; chapterId: number | null } | null>(null);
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

  const activeStage = STAGES.find((s) => s.id === stage) ?? STAGES[0];

  const switchStage = (next: ProjectStage) => {
    const def = STAGES.find((s) => s.id === next);
    if (!def) return;
    setStage(next);
    setTab(def.tabs[0].id);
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
            вход — меню книги в «Библиотеке» + вкладка «Импорт» этапа «Сборка»). */}
        <button
          type="button"
          className="btn btn--small btn--ghost"
          title="Экспорт книги в TXT/MD/FB2/EPUB (вся книга, глава или сцена)"
          onClick={() => {
            setNotice(null);
            setActionError(null);
            setExportState({ scope: 'book', chapterId: null });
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
          {/* Фаза 2 (решение №35, Вариант B): степпер этапов авторского пути.
              Цель — читаемый «поток», а не плоский ряд вкладок. */}
          <nav className="project-stages" aria-label="Этапы авторского пути">
            {STAGES.map((s, i) => (
              <Fragment key={s.id}>
                {i > 0 && (
                  <span className="project-stages__arrow" aria-hidden="true">
                    →
                  </span>
                )}
                <button
                  type="button"
                  className={`project-stage${stage === s.id ? ' project-stage--active' : ''}`}
                  aria-current={stage === s.id ? 'step' : undefined}
                  title={s.hint}
                  onClick={() => switchStage(s.id)}
                >
                  <span className="project-stage__num">{i + 1}</span>
                  <span className="project-stage__label">{s.label}</span>
                </button>
              </Fragment>
            ))}
          </nav>

          {stage === 'planning' ? (
            /* Фаза 3 «ядро в поток» (R2/R6): этап «Планирование» — единая область
               (единый контрол «Книга/Серия», левое дерево-обзор, кросс-ссылки).
               Полоса вкладок этапа рендерится внутри PlanningArea (те же классы и
               подписи — структура вкладок не изменилась). */
            <PlanningArea
              book={book}
              tab={tab as PlanningTab}
              onTabChange={setTab}
              onOpenScene={onOpenScene}
              onOpenAudio={onOpenAudio}
            />
          ) : (
            <>
              <nav className="project-tabs" aria-label={`Разделы этапа «${activeStage.label}»`}>
                {activeStage.tabs.map((t) => (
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
              {tab === 'concept' && <ConceptTab book={book} />}
              {tab === 'text' && <TextTab book={book} onOpenScene={onOpenScene} />}
              {tab === 'styles' && <StylesTab book={book} />}
              {tab === 'import' && <ImportTab book={book} />}
              {tab === 'assembly' && (
                <AssemblyTab
                  book={book}
                  onOpenScene={onOpenScene}
                  onOpenManuscript={() => onOpenManuscript?.()}
                  onExportBook={() => {
                    setNotice(null);
                    setActionError(null);
                    setExportState({ scope: 'book', chapterId: null });
                  }}
                  onExportChapter={(chapterId) => {
                    setNotice(null);
                    setActionError(null);
                    setExportState({ scope: 'chapter', chapterId });
                  }}
                  onGoPlanning={() => switchStage('planning')}
                />
              )}
            </>
          )}
        </div>

        {chatOpen && <ChatPanel book={book} onOpenScene={onOpenScene} />}
      </div>

      {exportState && (
        <ExportDialog
          key={`export:${exportState.scope}:${exportState.chapterId ?? ''}`}
          bookId={book.id}
          bookTitle={book.title}
          initialScope={exportState.scope}
          initialChapterId={exportState.chapterId}
          onClose={() => setExportState(null)}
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