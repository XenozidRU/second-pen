import { useCallback, useEffect, useMemo, useState } from 'react';
import * as api from '../../api';
import type { BookView, StructureTree } from '../../api';
import { formatInt, formatK } from '../../format';
import {
  buildAssembly,
  CHAPTER_STATUS_HINT,
  CHAPTER_STATUS_LABEL,
  type AssemblyChapter
} from './assemblyModel';

// Русские склонения числительных: 1 глава / 2 главы / 5 глав.
function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

// Вкладка «Сборка» (Фаза 5 плана «ядро в поток», ТЗ 5.1.12; этап «Сборка»
// степпера авторского пути, решение №35). Представление «Сборка книги»:
// главы, собранные из сцен, с индикатором готовности (черновик/готово),
// видимый «режим рукописи» (сплошное чтение — решение №10) и понятный путь
// к экспорту (вся книга / глава). Готовность вычисляется из текста сцен
// (см. assemblyModel.ts); модель данных не расширяется.

interface AssemblyTabProps {
  book: BookView;
  /** Открыть редактор на сцене (клик по сцене). */
  onOpenScene: (sceneId: number) => void;
  /** Открыть редактор в «режиме рукописи» (сплошное чтение). */
  onOpenManuscript: () => void;
  /** Открыть диалог экспорта (вся книга). */
  onExportBook: () => void;
  /** Открыть диалог экспорта с выбранной главой. */
  onExportChapter: (chapterId: number) => void;
  /** Перейти на этап «Планирование» (пустая книга — построить структуру). */
  onGoPlanning: () => void;
}

export default function AssemblyTab({
  book,
  onOpenScene,
  onOpenManuscript,
  onExportBook,
  onExportChapter,
  onGoPlanning
}: AssemblyTabProps) {
  const [tree, setTree] = useState<StructureTree | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Развёрнутые главы (по умолчанию все свёрнуты — обзор книги целиком).
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const t = await api.getTree(book.id);
      setTree(t);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [book.id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const model = useMemo(() => buildAssembly(tree), [tree]);
  const { groups, chapters, summary } = model;

  const allExpanded = chapters.length > 0 && expanded.size === chapters.length;
  const toggleAll = () => {
    setExpanded(allExpanded ? new Set() : new Set(chapters.map((c) => c.id)));
  };
  const toggleChapter = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Многословность заголовков групп: заголовок линии показываем, только если
  // линий несколько (иначе — шум); заголовок акта — если он непустой.
  const multiPlotline = groups.filter((g) => g.plotlineName).length > 1;

  if (loading && !tree) {
    return (
      <div className="card">
        <p className="placeholder-note">Загрузка структуры книги…</p>
      </div>
    );
  }

  if (error && !tree) {
    return (
      <div className="card">
        <h2>Сборка книги</h2>
        <p className="status-err">Не удалось загрузить структуру: {error}</p>
        <div className="row">
          <button type="button" className="btn" onClick={() => void reload()}>
            Повторить
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="assembly">
      {/* Шапка: сводка книги, готовность и два пути — рукопись и экспорт. */}
      <div className="card assembly__head">
        <div className="assembly__head-row">
          <div>
            <h2>Сборка книги</h2>
            <p className="assembly__hint">
              Книга как собранный документ: главы из сцен, готовность и экспорт.
            </p>
          </div>
          <div className="row assembly__actions">
            <button
              type="button"
              className="btn"
              title="Читать книгу сплошным текстом — «режим рукописи» в редакторе (решение №10)"
              onClick={onOpenManuscript}
            >
              Режим рукописи
            </button>
            <button
              type="button"
              className="btn btn--accent"
              title="Экспорт книги в TXT/MD/FB2/EPUB (вся книга, глава или сцена)"
              onClick={onExportBook}
            >
              Экспорт книги
            </button>
          </div>
        </div>

        {chapters.length > 0 && (
          <>
            <div className="assembly__stats">
              <span className="assembly__stat">
                <b>{formatInt(summary.chapters)}</b>{' '}
                {plural(summary.chapters, 'глава', 'главы', 'глав')}
              </span>
              <span className="assembly__stat">
                <b>{formatInt(summary.scenes)}</b>{' '}
                {plural(summary.scenes, 'сцена', 'сцены', 'сцен')}
              </span>
              <span className="assembly__stat">
                <b>{formatInt(summary.words)}</b>{' '}
                {plural(summary.words, 'слово', 'слова', 'слов')}
              </span>
              <span className="assembly__stat">
                <b>{formatK(summary.chars)}</b>{' '}
                {plural(summary.chars, 'знак', 'знака', 'знаков')}
              </span>
            </div>
            <div className="assembly__readiness" title="Глава готова, если во всех её сценах есть текст">
              <div
                className="assembly__progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={summary.percent}
                aria-label={`Готовность книги: ${summary.readyChapters} из ${summary.chapters} глав`}
              >
                <div className="assembly__progress-fill" style={{ width: `${summary.percent}%` }} />
              </div>
              <span className="assembly__readiness-text">
                {summary.chapters === 1
                  ? summary.readyChapters === 1
                    ? 'Глава готова (100%)'
                    : 'Глава — черновик (0%)'
                  : `Готовность: ${summary.readyChapters} из ${formatInt(summary.chapters)} глав (${summary.percent}%)`}
                {summary.emptyScenes > 0 &&
                  ` · без текста: ${formatInt(summary.emptyScenes)} ${plural(summary.emptyScenes, 'сцена', 'сцены', 'сцен')}`}
              </span>
            </div>
          </>
        )}
      </div>

      {chapters.length === 0 ? (
        <div className="card">
          <h2>Книга ещё не собрана</h2>
          <p className="placeholder-note">
            Сначала постройте структуру: события → акты → главы → сцены (этап «Планирование»). Затем книга
            появится здесь как собранный документ — главы из сцен с индикатором готовности, режим рукописи и
            экспорт.
          </p>
          <div className="row">
            <button type="button" className="btn" onClick={onGoPlanning}>
              Перейти к «Планированию»
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="row assembly__list-head">
            <span className="assembly__list-title">Главы книги</span>
            <button type="button" className="btn btn--small btn--ghost" onClick={toggleAll}>
              {allExpanded ? 'Свернуть все' : 'Развернуть все'}
            </button>
          </div>

          <div className="assembly__chapters">
            {groups.map((g, gi) => (
              <div key={`pl-${gi}`} className="assembly-group">
                {multiPlotline && g.plotlineName && (
                  <h3 className="assembly-group__title">{g.plotlineName}</h3>
                )}
                {g.acts.map((a, ai) => (
                  <div key={`act-${gi}-${ai}`} className="assembly-act">
                    {a.actName && <h4 className="assembly-act__title">{a.actName}</h4>}
                    {a.chapters.map((ch) => (
                      <ChapterRow
                        key={ch.id}
                        chapter={ch}
                        expanded={expanded.has(ch.id)}
                        onToggle={() => toggleChapter(ch.id)}
                        onOpenScene={onOpenScene}
                        onExportChapter={onExportChapter}
                      />
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

interface ChapterRowProps {
  chapter: AssemblyChapter;
  expanded: boolean;
  onToggle: () => void;
  onOpenScene: (sceneId: number) => void;
  onExportChapter: (chapterId: number) => void;
}

function ChapterRow({ chapter, expanded, onToggle, onOpenScene, onExportChapter }: ChapterRowProps) {
  const written = chapter.scenes.filter((s) => s.hasText).length;
  const firstSceneId = chapter.scenes[0]?.id ?? null;

  return (
    <div className="assembly-chapter">
      <div className="assembly-chapter__head">
        <button
          type="button"
          className="assembly-chapter__expander"
          aria-expanded={expanded}
          title={expanded ? 'Свернуть сцены' : 'Показать сцены главы'}
          onClick={onToggle}
        >
          {expanded ? '▾' : '▸'}
        </button>
        <span className="assembly-chapter__no">Глава {chapter.no}</span>
        <span className="assembly-chapter__title" title={chapter.title}>
          {chapter.title || 'Без названия'}
        </span>
        <span
          className={`badge badge--small assembly-badge assembly-badge--${chapter.status}`}
          title={CHAPTER_STATUS_HINT[chapter.status]}
        >
          {CHAPTER_STATUS_LABEL[chapter.status]}
        </span>
        <span className="assembly-chapter__stats">
          {chapter.scenes.length} сц.
          {chapter.scenes.length > 0 && ` · с текстом ${written}/${chapter.scenes.length}`} ·{' '}
          {formatInt(chapter.wordCount)} сл. · {formatK(chapter.charCount)} зн.
        </span>
        <span className="row assembly-chapter__actions">
          {firstSceneId != null && (
            <button
              type="button"
              className="btn btn--small btn--ghost"
              title="Открыть главу в редакторе"
              onClick={() => onOpenScene(firstSceneId)}
            >
              В редактор
            </button>
          )}
          <button
            type="button"
            className="btn btn--small btn--ghost"
            title={`Экспортировать главу «${chapter.title || chapter.no}»`}
            onClick={() => onExportChapter(chapter.id)}
          >
            Экспорт главы…
          </button>
        </span>
      </div>

      {expanded && (
        <div className="assembly-chapter__scenes">
          {chapter.scenes.length === 0 ? (
            <p className="placeholder-note">
              В главе нет сцен — добавьте сцены в «Структуре» (этап «Планирование»).
            </p>
          ) : (
            chapter.scenes.map((s, i) => (
              <button
                key={s.id}
                type="button"
                className="assembly-scene"
                title="Открыть сцену в редакторе"
                onClick={() => onOpenScene(s.id)}
              >
                <span className="assembly-scene__no">{i + 1}</span>
                <span className="assembly-scene__title" title={s.title}>
                  {s.title || `Сцена ${i + 1}`}
                </span>
                <span
                  className={`badge badge--small assembly-badge assembly-badge--${s.hasText ? 'written' : 'empty'}`}
                  title={s.hasText ? 'Текст сцены есть' : 'Сцена пуста — нет текста'}
                >
                  {s.hasText ? 'Есть текст' : 'Пусто'}
                </span>
                {s.styleName && (
                  <span className="badge badge--small badge--voice" title="Голос сцены (стиль из библиотеки)">
                    {s.styleName}
                  </span>
                )}
                <span className="assembly-scene__preview">{s.preview || '— пусто —'}</span>
                <span className="assembly-scene__words">{formatK(s.charCount)} зн.</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}