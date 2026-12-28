import { useEffect, useState } from 'react';
import {
  getSeriesWorld,
  getTree,
  getWorld,
  listCharacters,
  listSeriesCharacters,
  listSeriesPlotlines,
  type BookView,
  type CharacterView,
  type PlotlineLeaf,
  type SeriesPlotlineView,
  type WorldElementView
} from '../../api';
import RowMenu from '../RowMenu';

// Фаза 3 «ядро в поток» (план §4, фаза 3, шаг 1; рекомендации R2/R6 анализа
// UI/UX): постоянная левая панель-дерево единой области «Планирование» —
// события (сюжетные линии) / персонажи / элементы мира в текущей области
// («Книга» или «Серия» — единый контрол наверху области). Клик по пункту открывает
// карточку в соответствующем разделе справа (кросс-ссылочная навигация «сюжет ↔
// герои ↔ мир» без потери контекста). Меню «⋮» каждого пункта собирает действия
// «Скопировать в цикл» / «Скопировать в книгу…» — одно discoverable место для
// всех действий копирования карточек планирования (план, фаза 3, шаг 3; R6).

export type TreeCopyRequest =
  | { kind: 'character'; id: number; title: string }
  | { kind: 'element'; id: number; title: string }
  | { kind: 'plotline'; id: number; title: string };

interface PlanningTreeProps {
  book: BookView;
  /** Область данных — единый контрол «Книга/Серия» (M8/R6). */
  scope: 'book' | 'series';
  /** Версия данных: увеличивается при изменениях в разделах — дерево перезагружается. */
  dataVersion: number;
  onOpenCharacter: (name: string) => void;
  onOpenPlotline: (id: number) => void;
  onOpenElement: (id: number) => void;
  /** Книжная карточка → копирование в цикл (цель не выбирается). */
  onCopyToSeries: (req: TreeCopyRequest) => void;
  /** Карточка цикла → копирование в книгу (диалог выбора книги). */
  onCopyToBook: (req: TreeCopyRequest) => void;
}

export default function PlanningTree({
  book,
  scope,
  dataVersion,
  onOpenCharacter,
  onOpenPlotline,
  onOpenElement,
  onCopyToSeries,
  onCopyToBook
}: PlanningTreeProps) {
  const [plotlines, setPlotlines] = useState<PlotlineLeaf[]>([]);
  const [seriesPlotlines, setSeriesPlotlines] = useState<SeriesPlotlineView[]>([]);
  const [characters, setCharacters] = useState<CharacterView[]>([]);
  const [elements, setElements] = useState<WorldElementView[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const seriesId = book.series_id ?? null;

  // '[v9] Серийная база знаний': дерево показывает сущности текущей области.
  useEffect(() => {
    let alive = true;
    setLoading(true);
    void (async () => {
      try {
        if (scope === 'series' && seriesId != null) {
          const [pls, chars, world] = await Promise.all([
            listSeriesPlotlines(seriesId),
            listSeriesCharacters(seriesId),
            getSeriesWorld(seriesId)
          ]);
          if (!alive) return;
          setPlotlines([]);
          setSeriesPlotlines(pls);
          setCharacters(chars);
          setElements(world.elements);
        } else {
          const [tree, chars, world] = await Promise.all([
            getTree(book.id),
            listCharacters(book.id),
            getWorld(book.id)
          ]);
          if (!alive) return;
          setPlotlines(tree?.plotlines ?? []);
          setSeriesPlotlines([]);
          setCharacters(chars);
          setElements(world.elements);
        }
        setLoadError(null);
      } catch (e) {
        if (alive) setLoadError(e instanceof Error ? e.message : String(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, scope, seriesId, dataVersion]);

  if (loadError) {
    return (
      <aside className="planning-tree" aria-label="Обзор планирования">
        <p className="library-error">Не удалось загрузить обзор: {loadError}</p>
      </aside>
    );
  }

  // Пункты меню копирования: книжные карточки → в цикл; карточки цикла → в книгу.
  // (Одно discoverable место для всех действий копирования — план, фаза 3, шаг 3.)
  const copyItems = (req: TreeCopyRequest) => {
    if (scope === 'book' && seriesId != null) {
      return [{ label: 'Скопировать в цикл', onClick: () => onCopyToSeries(req) }];
    }
    if (scope === 'series') {
      return [{ label: 'Скопировать в книгу…', onClick: () => onCopyToBook(req) }];
    }
    return [];
  };

  const renderGroup = (
    title: string,
    count: number,
    emptyText: string,
    items: React.ReactNode
  ) => (
    <div className="planning-tree__group">
      <div className="planning-tree__group-title">
        {title}
        <span className="planning-tree__count">{count}</span>
      </div>
      {loading ? (
        <p className="planning-tree__empty">Загрузка…</p>
      ) : count === 0 ? (
        <p className="planning-tree__empty">{emptyText}</p>
      ) : (
        items
      )}
    </div>
  );

  const plotlineItems =
    scope === 'series'
      ? seriesPlotlines.map((pl) => (
          <div className="planning-tree__item" key={`s-pl-${pl.id}`}>
            <button
              type="button"
              className="planning-tree__btn"
              title={pl.description || pl.name}
              onClick={() => onOpenPlotline(pl.id)}
            >
              <span className="planning-tree__name">{pl.name}</span>
              <span className="planning-tree__badge">цикл</span>
            </button>
            {copyItems({ kind: 'plotline', id: pl.id, title: pl.name }).length > 0 && (
              <RowMenu label={`Событие цикла: ${pl.name}`} items={copyItems({ kind: 'plotline', id: pl.id, title: pl.name })} />
            )}
          </div>
        ))
      : plotlines.map((pl) => (
          <div className="planning-tree__item" key={`pl-${pl.id}`}>
            <button
              type="button"
              className="planning-tree__btn"
              title={pl.description || pl.name}
              onClick={() => onOpenPlotline(pl.id)}
            >
              <span className="planning-tree__name">{pl.name}</span>
              {pl.acts.reduce((n, a) => n + a.chapters.length, 0) > 0 && (
                <span className="planning-tree__badge">
                  {pl.acts.reduce((n, a) => n + a.chapters.length, 0)} гл.
                </span>
              )}
            </button>
            {copyItems({ kind: 'plotline', id: pl.id, title: pl.name }).length > 0 && (
              <RowMenu label={`Событие: ${pl.name}`} items={copyItems({ kind: 'plotline', id: pl.id, title: pl.name })} />
            )}
          </div>
        ));

  const characterItems = characters.map((c) => (
    <div className="planning-tree__item" key={`ch-${c.id}`}>
      <button
        type="button"
        className="planning-tree__btn"
        title={c.role || c.name}
        onClick={() => onOpenCharacter(c.name)}
      >
        <span className="planning-tree__name">{c.name}</span>
      </button>
      {copyItems({ kind: 'character', id: c.id, title: c.name }).length > 0 && (
        <RowMenu label={`Персонаж: ${c.name}`} items={copyItems({ kind: 'character', id: c.id, title: c.name })} />
      )}
    </div>
  ));

  const elementItems = elements.map((el) => (
    <div className="planning-tree__item" key={`el-${el.id}`}>
      <button
        type="button"
        className="planning-tree__btn"
        title={el.category_name ? `Категория: ${el.category_name}` : el.title}
        onClick={() => onOpenElement(el.id)}
      >
        <span className="planning-tree__name">{el.title || 'Без названия'}</span>
        {el.category_name && <span className="planning-tree__badge">{el.category_name}</span>}
      </button>
      {copyItems({ kind: 'element', id: el.id, title: el.title || 'Без названия' }).length > 0 && (
        <RowMenu
          label={`Элемент мира: ${el.title}`}
          items={copyItems({ kind: 'element', id: el.id, title: el.title || 'Без названия' })}
        />
      )}
    </div>
  ));

  const scopeLabel = scope === 'series' ? `серии «${book.series_name ?? ''}»` : 'книги';

  return (
    <aside className="planning-tree" aria-label={`Обзор планирования — ${scopeLabel}`}>
      {renderGroup(
        'События',
        scope === 'series' ? seriesPlotlines.length : plotlines.length,
        'Событий пока нет — создайте в разделе «Структура».',
        plotlineItems
      )}
      {renderGroup(
        'Персонажи',
        characters.length,
        'Персонажей пока нет — создайте в разделе «Персонажи и связи».',
        characterItems
      )}
      {renderGroup(
        'Мир',
        elements.length,
        'Элементов мира пока нет — создайте в разделе «Основы мира».',
        elementItems
      )}
    </aside>
  );
}