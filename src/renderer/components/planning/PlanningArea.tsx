import { useCallback, useEffect, useRef, useState } from 'react';
import {
  copyCharacterToSeries,
  copyPlotlineToSeries,
  copySeriesCharacterToBook,
  copySeriesPlotlineToBook,
  copySeriesWorldElementToBook,
  copyWorldElementToSeries,
  type BookView
} from '../../api';
import StructureTab from '../structure/StructureTab';
import WorldTab from '../world/WorldTab';
import CharactersTab from '../characters/CharactersTab';
import CopyToBookDialog from '../CopyToBookDialog';
import PlanningTree, { type TreeCopyRequest } from './PlanningTree';
import type { FocusRef } from './xref';

// Фаза 3 «ядро в поток» (план ПЛАН_разработки_UI_UX_поток_28.12.2026.md §4,
// фаза 3; решения №32–№35 от 28.12.2026; рекомендации R2/R6 анализа UI/UX):
// «Структура + Основы мира + Персонажи и связи» — одно связное занятие:
//   • единый контрол области «Книга | Серия» наверху области — вместо радиогрупп,
//     продублированных в «Персонажах» и «Мире» (расхождение M8, рекомендация R6);
//   • постоянная левая панель-дерево (события / персонажи / элементы мира) —
//     навигация «сюжет ↔ герои ↔ мир» без потери контекста (R2, вариант с левой
//     панелью; разделы остаются вкладками — полный merge в master-detail
//     потребовал бы переписывания StructureTab/CharactersTab/WorldTab, что для
//     фазы «среднего риска» слишком дорого; план допускает облегчённый вариант);
//   • кросс-ссылки: имя персонажа в событии → карточка персонажа; карточка
//     персонажа → упоминания в событиях; пункт дерева → карточка элемента мира;
//   • действия «Скопировать в цикл/книгу» — в меню пунктов дерева (одно место).

export type PlanningTab = 'structure' | 'world' | 'characters';

const PLANNING_TABS: { id: PlanningTab; label: string }[] = [
  { id: 'structure', label: 'Структура' },
  { id: 'world', label: 'Основы мира' },
  { id: 'characters', label: 'Персонажи и связи' }
];

interface PlanningAreaProps {
  book: BookView;
  /** Активная вкладка этапа (управляется ProjectScreen — состояние этапа). */
  tab: PlanningTab;
  onTabChange: (tab: PlanningTab) => void;
  /** «Просмотреть текст» сцены — открыть редактор. */
  onOpenScene: (sceneId: number) => void;
  /** Фаза 1: ссылка «Настроить голос → Аудио» с вкладки «Персонажи и связи». */
  onOpenAudio?: () => void;
}

export default function PlanningArea({ book, tab, onTabChange, onOpenScene, onOpenAudio }: PlanningAreaProps) {
  const seriesId = book.series_id ?? null;

  // '[v9] Серийная база знаний': единая область просмотра — книга или серия.
  // Дефолт — книга; контрол один на всю область (M8/R6).
  const [scope, setScope] = useState<'book' | 'series'>('book');
  // Если серию убрали у книги — область сбрасывается на книгу.
  useEffect(() => {
    if (seriesId == null && scope !== 'book') setScope('book');
  }, [seriesId, scope]);

  // Кросс-ссылки/дерево: запрос фокуса карточки в разделе. ts — повторный триггер.
  const [focus, setFocus] = useState<FocusRef | null>(null);
  const focusTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (focusTimer.current) window.clearTimeout(focusTimer.current);
    },
    []
  );

  const requestFocus = (next: Omit<FocusRef, 'ts'>) => {
    if (focusTimer.current) window.clearTimeout(focusTimer.current);
    setFocus({ ...next, ts: Date.now() });
    // Подсветка фокуса временная: через 4 с снимается (раскрытость карточки — нет).
    focusTimer.current = window.setTimeout(() => setFocus(null), 4000);
  };

  const openCharacter = (name: string) => {
    onTabChange('characters');
    requestFocus({ kind: 'character', name });
  };
  const openPlotline = (id: number) => {
    onTabChange('structure');
    requestFocus({ kind: 'plotline', id });
  };
  const openElement = (id: number) => {
    onTabChange('world');
    requestFocus({ kind: 'element', id });
  };

  // Данные разделов меняются — дерево обновляется (версия данных).
  const [dataVersion, setDataVersion] = useState(0);
  const bumpData = useCallback(() => setDataVersion((v) => v + 1), []);

  // --- Копирование карточек из дерева (решение №30; фаза 3, шаг 3) ------------
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copyBookReq, setCopyBookReq] = useState<TreeCopyRequest | null>(null);

  /** Возвращает true при успехе (диалог закрывается только после успешного копирования). */
  const runCopy = async (fn: () => Promise<string>): Promise<boolean> => {
    setBusy(true);
    setActionError(null);
    try {
      const msg = await fn();
      setNotice(msg);
      bumpData();
      return true;
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const onTreeCopyToSeries = (req: TreeCopyRequest) => {
    void runCopy(async () => {
      if (req.kind === 'character') {
        const c = await copyCharacterToSeries(req.id);
        return `Персонаж «${c.name}» скопирован в сквозные данные цикла.`;
      }
      if (req.kind === 'element') {
        const el = await copyWorldElementToSeries(req.id);
        return `Элемент «${el.title}» скопирован в сквозные данные цикла.`;
      }
      const pl = await copyPlotlineToSeries(req.id);
      return `Событие «${pl.name}» скопировано в сквозные данные цикла.`;
    });
  };

  const onTreeCopyToBook = (req: TreeCopyRequest) => {
    setNotice(null);
    setCopyBookReq(req);
  };

  const doCopyToBook = (targetBookId: number) => {
    const req = copyBookReq;
    if (!req) return;
    void runCopy(async () => {
      if (req.kind === 'character') {
        const c = await copySeriesCharacterToBook(req.id, targetBookId);
        return `Персонаж «${c.name}» скопирован в книгу.`;
      }
      if (req.kind === 'element') {
        const el = await copySeriesWorldElementToBook(req.id, targetBookId);
        return `Элемент «${el.title}» скопирован в книгу.`;
      }
      const pl = await copySeriesPlotlineToBook(req.id, targetBookId);
      return `Событие «${pl.name}» скопировано в книгу.`;
    }).then((ok) => {
      if (ok) setCopyBookReq(null);
    });
  };

  const copyDialogTitle =
    copyBookReq?.kind === 'character'
      ? 'Скопировать персонажа в книгу'
      : copyBookReq?.kind === 'element'
        ? 'Скопировать элемент мира в книгу'
        : 'Скопировать событие в книгу';

  return (
    <div className="planning-area">
      {/* Шапка единой области: заголовок + единый контрол «Книга/Серия» (M8/R6). */}
      <div className="planning-head">
        <h2 className="planning-head__title">Планирование</h2>
        <span className="planning-head__hint">
          Сюжет, герои и мир книги — одно занятие. Дерево слева открывает карточки; область
          данных переключается одним контролом.
        </span>
        {seriesId != null && (
          <div className="planning-scope" role="radiogroup" aria-label="Область данных">
            <span className="planning-scope__label">Область:</span>
            <span className="planning-scope__group">
              {(
                [
                  { key: 'book', label: 'Книга' },
                  { key: 'series', label: 'Серия' }
                ] as { key: 'book' | 'series'; label: string }[]
              ).map((s) => (
                <button
                  key={s.key}
                  type="button"
                  role="radio"
                  aria-checked={scope === s.key}
                  className={`planning-scope__btn${scope === s.key ? ' planning-scope__btn--active' : ''}`}
                  title={
                    s.key === 'series'
                      ? `Сквозные данные цикла «${book.series_name ?? ''}»: персонажи, мир и события — общие для всех книг цикла`
                      : `Данные этой книги (персонажи, мир, события)`
                  }
                  onClick={() => setScope(s.key)}
                >
                  {s.label}
                </button>
              ))}
            </span>
          </div>
        )}
      </div>

      {(notice || actionError) && (
        <div className="row project-notice">
          {notice && <span className="status-ok">{notice}</span>}
          {actionError && <span className="status-err">{actionError}</span>}
        </div>
      )}

      <div className="planning-body">
        <PlanningTree
          book={book}
          scope={scope}
          dataVersion={dataVersion}
          onOpenCharacter={openCharacter}
          onOpenPlotline={openPlotline}
          onOpenElement={openElement}
          onCopyToSeries={onTreeCopyToSeries}
          onCopyToBook={onTreeCopyToBook}
        />

        <div className="planning-right">
          <nav className="project-tabs" aria-label={`Разделы этапа «Планирование»`}>
            {PLANNING_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`project-tabs__tab${tab === t.id ? ' project-tabs__tab--active' : ''}`}
                aria-current={tab === t.id ? 'page' : undefined}
                onClick={() => onTabChange(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>

          {tab === 'structure' && (
            <StructureTab
              book={book}
              onOpenScene={onOpenScene}
              scope={scope}
              focus={focus}
              onDataChanged={bumpData}
              onOpenCharacter={openCharacter}
            />
          )}
          {tab === 'world' && <WorldTab book={book} scope={scope} focus={focus} onDataChanged={bumpData} />}
          {tab === 'characters' && (
            <CharactersTab
              book={book}
              onOpenAudio={onOpenAudio}
              scope={scope}
              focus={focus}
              onDataChanged={bumpData}
              onOpenPlotline={openPlotline}
            />
          )}
        </div>
      </div>

      {/* '[v10] Решение №30': выбор книги цикла при копировании карточки из дерева. */}
      {copyBookReq && seriesId != null && (
        <CopyToBookDialog
          title={copyDialogTitle}
          itemName={copyBookReq.title}
          seriesId={seriesId}
          currentBookId={book.id}
          busy={busy}
          onPick={(bid) => doCopyToBook(bid)}
          onClose={() => setCopyBookReq(null)}
        />
      )}
    </div>
  );
}