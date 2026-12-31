import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import type { ChainedCommands } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import * as api from '../api';
import type { BookView, SceneView } from '../api';
import SceneBlock from '../components/editor/SceneBlock';
import VersionsDialog from '../components/VersionsDialog';
import { FormDialog, ConfirmDialog, dialogError } from '../components/structure/StructureDialogs';
import { formatInt, formatK } from '../format';

// Экран «Редактор» (ТЗ 5.1.8, WP3): блоки сцен с автосохранением, навигатор
// по главам/сценам, панель форматирования, «режим рукописи» (решение №10 —
// единый документ для чтения), индикатор позиции и выбор шрифта.
// Фаза 5 «ядро в поток»: проп initialManuscript — открыть сразу в «режиме
// рукописи» (сплошное чтение) с вкладки «Сборка» («Режим рукописи»).

interface EditorScene {
  id: number;
  chapter_id: number;
  title: string;
  synopsis: string | null;
  word_count: number;
  sort_order: number;
  updated_at: string;
  char_count: number;
  preview: string | null;
  contentJson: string | null;
  /** '[v10]' Голос сцены (решение №33): стиль книги (null — не выбран). */
  style_id: number | null;
  style_name: string | null;
}

interface EditorChapter {
  id: number;
  title: string;
  word_count: number;
  char_count: number;
  scenes: EditorScene[];
}

// Шрифты (ТЗ 5.1.8: выбор гарнитуры, по умолчанию Roboto).
const FONTS: { id: string; label: string; css: string }[] = [
  { id: 'roboto', label: 'Roboto', css: "'Roboto', 'Segoe UI', sans-serif" },
  { id: 'georgia', label: 'Georgia', css: "Georgia, 'Times New Roman', serif" },
  { id: 'times', label: 'Times New Roman', css: "'Times New Roman', Times, serif" },
  { id: 'courier', label: 'Courier New', css: "'Courier New', Courier, monospace" },
  { id: 'verdana', label: 'Verdana', css: "Verdana, Geneva, sans-serif" }
];
const FONT_KEY = 'kabir.editor.font';

function initialFontId(): string {
  const saved = localStorage.getItem(FONT_KEY);
  return FONTS.some((f) => f.id === saved) ? (saved as string) : 'roboto';
}

// Ширина текстовой колонки (решение 29.12.2026): сплиттер между документом и
// навигатором, пресеты «Обычно» (880 px ≈ 110 знаков с пробелами) и «Широко»;
// значение хранится в localStorage (тот же паттерн, что у шрифта).
const WIDTH_KEY = 'kabir.editor.docWidth';
const WIDTH_DEFAULT = 880;
const WIDTH_MIN = 360;
const NAV_MIN = 280; // минимум навигатора; остальное место занимает документ
const SPLITTER_W = 7;

function initialDocWidth(): number {
  const saved = Number(localStorage.getItem(WIDTH_KEY));
  return Number.isFinite(saved) && saved >= WIDTH_MIN ? Math.round(saved) : WIDTH_DEFAULT;
}

// «Режим рукописи»: главы становятся заголовками 1-го уровня, сцены —
// содержимым; документ только для чтения, для непрерывного чтения текста.
function buildManuscriptDoc(chapters: EditorChapter[]): object {
  const content: object[] = [];
  for (const ch of chapters) {
    content.push({
      type: 'heading',
      attrs: { level: 1 },
      content: [{ type: 'text', text: ch.title }]
    });
    for (const s of ch.scenes) {
      let children: object[] | null = null;
      try {
        const parsed = s.contentJson ? JSON.parse(s.contentJson) : null;
        if (parsed && parsed.type === 'doc' && Array.isArray(parsed.content)) children = parsed.content;
      } catch {
        children = null;
      }
      if (children && children.length > 0) content.push(...children);
      else content.push({ type: 'paragraph' });
    }
  }
  return { type: 'doc', content };
}

function ManuscriptView({ chapters, font }: { chapters: EditorChapter[]; font: string }) {
  const doc = useMemo(() => buildManuscriptDoc(chapters), [chapters]);
  const editor = useEditor({
    extensions: [StarterKit],
    content: doc,
    editable: false,
    editorProps: {
      attributes: { class: 'editor-manuscript__content', 'aria-label': 'Рукопись книги', spellcheck: 'false' }
    }
  });

  useEffect(() => {
    if (editor) editor.commands.setContent(doc);
  }, [doc, editor]);

  return (
    <div className="editor-manuscript" style={{ fontFamily: font }}>
      <EditorContent editor={editor} />
    </div>
  );
}

type EditorDialog =
  | { kind: 'save-version'; sceneId: number; title: string }
  | { kind: 'history'; sceneId: number; title: string }
  | { kind: 'delete-scene'; sceneId: number; title: string }
  | null;

interface EditorScreenProps {
  book: BookView;
  /** Сцена, на которую открыли редактор (из структуры или «Продолжить»). */
  initialSceneId: number | null;
  /** Фаза 5 «ядро в поток»: открыть сразу в «режиме рукописи» (сплошное
      чтение, решение №10) — с вкладки «Сборка» («Режим рукописи»). */
  initialManuscript?: boolean;
  onBack: () => void;
  /** Вернуться к структуре книги (кнопка «Открыть в структуре»). */
  onOpenStructure: () => void;
}

export default function EditorScreen({
  book,
  initialSceneId,
  initialManuscript,
  onBack,
  onOpenStructure
}: EditorScreenProps) {
  const [chapters, setChapters] = useState<EditorChapter[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeSceneId, setActiveSceneId] = useState<number | null>(null);
  const [manuscript, setManuscript] = useState(!!initialManuscript);
  const [fontId, setFontId] = useState<string>(initialFontId);
  const [docW, setDocW] = useState<number>(initialDocWidth);
  const [splitterDrag, setSplitterDrag] = useState(false);
  const mainRef = useRef<HTMLDivElement | null>(null);
  const docWRef = useRef(docW);
  docWRef.current = docW;
  const [remountKeys, setRemountKeys] = useState<Record<number, number>>({});
  const [dialog, setDialog] = useState<EditorDialog>(null);
  const [collapsedChapters, setCollapsedChapters] = useState<Set<number>>(new Set());
  const [marks, setMarks] = useState({
    bold: false,
    italic: false,
    strike: false,
    bulletList: false,
    orderedList: false,
    blockquote: false
  });

  const editorsRef = useRef(new Map<number, Editor>());
  const initialFocusRef = useRef<number | null>(initialSceneId);
  const activeSceneIdRef = useRef<number | null>(null);
  activeSceneIdRef.current = activeSceneId;

  const font = FONTS.find((f) => f.id === fontId)?.css ?? FONTS[0].css;

  // Загрузка структуры книги с содержимым всех сцен.
  const load = useCallback(
    async (focusSceneId?: number | null) => {
      setLoading(true);
      try {
        const tree = await api.getTree(book.id);
        const result: EditorChapter[] = [];
        for (const pl of tree?.plotlines ?? []) {
          for (const act of pl.acts) {
            for (const ch of act.chapters) {
              const full: SceneView[] = await Promise.all(ch.scenes.map((s) => api.getScene(s.id)));
              result.push({
                id: ch.id,
                title: ch.title,
                word_count: ch.word_count,
                char_count: ch.char_count,
                scenes: full.map((f, i) => ({
                  id: f.id,
                  chapter_id: f.chapter_id,
                  title: f.title,
                  synopsis: f.synopsis,
                  word_count: f.word_count,
                  sort_order: ch.scenes[i].sort_order,
                  updated_at: f.updated_at,
                  char_count: (f.content_text ?? '').length,
                  preview: (f.content_text ?? '').trim().slice(0, 80) || null,
                  contentJson: f.content_json,
                  // '[v10]' Голос сцены (решение №33) — для индикатора в шапке блока.
                  style_id: f.style_id ?? null,
                  style_name: f.style_name ?? null
                }))
              });
            }
          }
        }
        setChapters(result);
        setError(null);

        const all = result.flatMap((c) => c.scenes);
        const wanted = focusSceneId !== undefined ? focusSceneId : initialFocusRef.current;
        initialFocusRef.current = null;
        const prevActive = activeSceneIdRef.current;
        const target =
          wanted != null && all.some((s) => s.id === wanted)
            ? wanted
            : prevActive != null && all.some((s) => s.id === prevActive)
              ? prevActive
              : (all[0]?.id ?? null);
        setActiveSceneId(target);
        if (target != null) {
          requestAnimationFrame(() => {
            document.getElementById(`editor-scene-${target}`)?.scrollIntoView({ block: 'start' });
          });
        }
      } catch (e) {
        setError(dialogError(e));
      } finally {
        setLoading(false);
      }
    },
    // activeSceneId читается внутри, но намеренно не в зависимостях:
    // перезагрузка не должна пересоздавать callback на каждый фокус.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book.id]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const flatScenes = useMemo(() => chapters?.flatMap((c) => c.scenes) ?? [], [chapters]);
  const sceneNumber = useCallback(
    (id: number) => flatScenes.findIndex((s) => s.id === id) + 1,
    [flatScenes]
  );
  const chapterTitleOf = useCallback(
    (id: number) => chapters?.find((c) => c.scenes.some((s) => s.id === id))?.title ?? '',
    [chapters]
  );
  const totalWords = useMemo(() => flatScenes.reduce((a, s) => a + s.word_count, 0), [flatScenes]);
  const totalChars = useMemo(() => flatScenes.reduce((a, s) => a + s.char_count, 0), [flatScenes]);

  // --- Состояния и колбэки -----------------------------------------------

  const registerEditor = useCallback((id: number, editor: Editor | null) => {
    if (editor) editorsRef.current.set(id, editor);
    else editorsRef.current.delete(id);
  }, []);

  const refreshMarks = useCallback(() => {
    const ed = activeSceneId != null ? editorsRef.current.get(activeSceneId) : null;
    if (!ed) {
      setMarks({ bold: false, italic: false, strike: false, bulletList: false, orderedList: false, blockquote: false });
      return;
    }
    setMarks({
      bold: ed.isActive('bold'),
      italic: ed.isActive('italic'),
      strike: ed.isActive('strike'),
      bulletList: ed.isActive('bulletList'),
      orderedList: ed.isActive('orderedList'),
      blockquote: ed.isActive('blockquote')
    });
  }, [activeSceneId]);

  const handleSaved = useCallback((sceneId: number, updated: SceneView) => {
    setChapters((prev) => {
      if (!prev) return prev;
      return prev.map((ch) => {
        if (!ch.scenes.some((s) => s.id === sceneId)) return ch;
        const scenes = ch.scenes.map((s) =>
          s.id === sceneId
            ? {
                ...s,
                word_count: updated.word_count,
                char_count: (updated.content_text ?? '').length,
                preview: (updated.content_text ?? '').trim().slice(0, 80) || null,
                updated_at: updated.updated_at
              }
            : s
        );
        return {
          ...ch,
          scenes,
          word_count: scenes.reduce((a, s) => a + s.word_count, 0),
          char_count: scenes.reduce((a, s) => a + s.char_count, 0)
        };
      });
    });
  }, []);

  // Откат версии: содержимое меняется в БД — обновляем состояние и
  // перемонтируем блок сцены (key), чтобы TipTap перечитал документ.
  const handleRestored = useCallback((scene: SceneView) => {
    setChapters((prev) => {
      if (!prev) return prev;
      return prev.map((ch) => {
        if (!ch.scenes.some((s) => s.id === scene.id)) return ch;
        const scenes = ch.scenes.map((s) =>
          s.id === scene.id
            ? {
                ...s,
                word_count: scene.word_count,
                char_count: (scene.content_text ?? '').length,
                preview: (scene.content_text ?? '').trim().slice(0, 80) || null,
                contentJson: scene.content_json,
                updated_at: scene.updated_at
              }
            : s
        );
        return {
          ...ch,
          scenes,
          word_count: scenes.reduce((a, s) => a + s.word_count, 0),
          char_count: scenes.reduce((a, s) => a + s.char_count, 0)
        };
      });
    });
    setRemountKeys((prev) => ({ ...prev, [scene.id]: (prev[scene.id] ?? 0) + 1 }));
  }, []);

  const gotoScene = useCallback(
    (id: number) => {
      if (manuscript) setManuscript(false);
      setActiveSceneId(id);
      requestAnimationFrame(() => {
        document.getElementById(`editor-scene-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        editorsRef.current.get(id)?.commands.focus();
      });
    },
    [manuscript]
  );

  const addScene = async (chapterId: number) => {
    try {
      const created = await api.createScene(chapterId);
      await load(created.id);
    } catch (e) {
      setError(dialogError(e));
    }
  };

  const deleteScene = async (sceneId: number) => {
    try {
      await api.deleteScene(sceneId);
      await load();
    } catch (e) {
      setError(dialogError(e));
    }
  };

  const toggleChapter = (id: number) => {
    setCollapsedChapters((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const changeFont = (id: string) => {
    setFontId(id);
    localStorage.setItem(FONT_KEY, id);
  };

  // --- Ширина текстовой колонки: клампы, сохранение, перетаскивание -------

  const clampW = useCallback((w: number) => {
    const main = mainRef.current;
    const max = main ? main.clientWidth - NAV_MIN - SPLITTER_W : 1600;
    return Math.max(WIDTH_MIN, Math.min(Math.round(w), max));
  }, []);

  const setWidth = useCallback(
    (w: number) => {
      const clamped = clampW(w);
      setDocW(clamped);
      try {
        localStorage.setItem(WIDTH_KEY, String(clamped));
      } catch {
        /* хранилище недоступно — ширина живёт до конца сессии */
      }
    },
    [clampW]
  );

  // При ресайзе окна (и при монтировании) сохранённая ширина клампится.
  useEffect(() => {
    const onResize = () => setDocW((w) => clampW(w));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampW]);

  const onSplitterDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSplitterDrag(true);
  };

  const onSplitterMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!splitterDrag || !mainRef.current) return;
    // Навигатор слева (31.12.2026): ширина колонки считается от правого края контейнера.
    setDocW(clampW(mainRef.current.getBoundingClientRect().right - e.clientX - SPLITTER_W / 2));
  };

  const onSplitterUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!splitterDrag) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    setSplitterDrag(false);
    try {
      localStorage.setItem(WIDTH_KEY, String(docWRef.current));
    } catch {
      /* игнорируем */
    }
  };

  const onSplitterKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // Навигатор слева (31.12.2026): документ прижат к правому краю, поэтому
    // стрелки зеркальны прежним — ArrowLeft двигает разделитель влево (колонка
    // шире), ArrowRight — вправо (колонка уже). Как и перетаскивание мышью.
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setWidth(docWRef.current + 20);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setWidth(docWRef.current - 20);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setWidth(WIDTH_DEFAULT);
    }
  };

  // Панель форматирования: команды применяются к активному блоку сцены.
  const run = (fn: (chain: ChainedCommands) => void) => {
    const ed = activeSceneId != null ? editorsRef.current.get(activeSceneId) : null;
    if (!ed) return;
    fn(ed.chain().focus());
    refreshMarks();
  };

  const toolbarButtons: { label: string; title: string; active?: boolean; onClick: () => void }[] = [
    { label: 'Ж', title: 'Полужирный (Ctrl+B)', active: marks.bold, onClick: () => run((c) => c.toggleBold()) },
    { label: 'К', title: 'Курсив (Ctrl+I)', active: marks.italic, onClick: () => run((c) => c.toggleItalic()) },
    { label: 'S', title: 'Зачёркнутый', active: marks.strike, onClick: () => run((c) => c.toggleStrike()) },
    { label: '•≡', title: 'Обычный список', active: marks.bulletList, onClick: () => run((c) => c.toggleBulletList()) },
    { label: '1≡', title: 'Нумерованный список', active: marks.orderedList, onClick: () => run((c) => c.toggleOrderedList()) },
    { label: '❝', title: 'Цитата', active: marks.blockquote, onClick: () => run((c) => c.toggleBlockquote()) }
  ];

  // --- Рендер --------------------------------------------------------------

  if (loading && !chapters) {
    return (
      <section className="screen screen--editor">
        <p className="placeholder-note">Загрузка книги…</p>
      </section>
    );
  }

  if (error && !chapters) {
    return (
      <section className="screen screen--editor">
        <div className="card">
          <h1>Редактор</h1>
          <p className="status-err">{error}</p>
          <div className="row">
            <button type="button" className="btn btn--ghost" onClick={onBack}>
              ← Назад
            </button>
            <button type="button" className="btn" onClick={() => void load()}>
              Повторить
            </button>
          </div>
        </div>
      </section>
    );
  }

  const hasScenes = flatScenes.length > 0;

  return (
    <section className="screen screen--editor">
      <div className="editor-topbar">
        <button type="button" className="btn btn--small btn--ghost" onClick={onBack} title="Вернуться к книге">
          ← Структура
        </button>
        <span className="editor-topbar__title" title={book.title}>
          {book.title}
        </span>
        <span className="editor-topbar__position">
          {activeSceneId != null
            ? `Сцена ${sceneNumber(activeSceneId)} из ${flatScenes.length} · ${chapterTitleOf(activeSceneId)}`
            : 'Сцены нет'}
        </span>
        <span className="editor-topbar__spacer" />
        <label className="editor-topbar__font">
          Шрифт
          <select className="input input--small" value={fontId} onChange={(e) => changeFont(e.target.value)}>
            {FONTS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <div className="editor-topbar__width" role="group" aria-label="Ширина текстовой колонки">
          <button
            type="button"
            className={`btn btn--small${docW === WIDTH_DEFAULT ? ' is-on' : ''}`}
            onClick={() => setWidth(WIDTH_DEFAULT)}
            title="Обычно: около 880 px — до 110 знаков с пробелами в строке"
          >
            Обычно
          </button>
          <button
            type="button"
            className="btn btn--small"
            onClick={() => {
              if (mainRef.current) setWidth(mainRef.current.clientWidth - NAV_MIN - SPLITTER_W);
            }}
            title="Широко: текстовая колонка максимально широкая"
          >
            Широко
          </button>
          <span className="editor-topbar__readout">
            {docW} px ≈ {Math.round(docW / 8)} симв.
          </span>
        </div>
        <button
          type="button"
          className={`btn btn--small${manuscript ? ' btn--accent' : ''}`}
          onClick={() => setManuscript((v) => !v)}
          title="Непрерывное чтение текста книги (решение №10)"
        >
          {manuscript ? '← К сценам' : 'Режим рукописи'}
        </button>
      </div>

      {!manuscript && (
        <div className="editor-toolbar" role="toolbar" aria-label="Форматирование текста">
          {toolbarButtons.map((b) => (
            <button
              key={b.title}
              type="button"
              className={`editor-toolbar__btn${b.active ? ' is-active' : ''}`}
              title={b.title}
              onClick={b.onClick}
              disabled={activeSceneId == null}
            >
              {b.label}
            </button>
          ))}
          <span className="editor-toolbar__sep" />
          <button
            type="button"
            className="editor-toolbar__btn"
            title="Отменить (Ctrl+Z)"
            onClick={() => run((c) => c.undo())}
            disabled={activeSceneId == null}
          >
            ↶
          </button>
          <button
            type="button"
            className="editor-toolbar__btn"
            title="Повторить (Ctrl+Shift+Z)"
            onClick={() => run((c) => c.redo())}
            disabled={activeSceneId == null}
          >
            ↷
          </button>
          {error && <span className="editor-toolbar__err">{error}</span>}
        </div>
      )}

      <div className="editor-main" ref={mainRef}>
        {/* Навигатор слева от документа (решение заказчика 31.12.2026). */}
        <aside className="editor-navigator" aria-label="Навигатор по главам и сценам">
          <div className="editor-navigator__head">
            <span>Навигатор</span>
            <span className="editor-navigator__count">
              {flatScenes.length} сц. · {totalWords} сл.
            </span>
          </div>
          <div className="editor-navigator__list">
            {(chapters ?? []).map((ch) => {
              const collapsed = collapsedChapters.has(ch.id);
              return (
                <div key={ch.id} className="editor-navigator__chapter">
                  <button
                    type="button"
                    className="editor-navigator__chapter-head"
                    onClick={() => toggleChapter(ch.id)}
                    aria-expanded={!collapsed}
                  >
                    <span className="editor-navigator__chevron">{collapsed ? '▸' : '▾'}</span>
                    <span className="editor-navigator__chapter-title" title={ch.title}>
                      {ch.title}
                    </span>
                    <span className="editor-navigator__chapter-stats">{ch.scenes.length}</span>
                  </button>
                  {!collapsed && (
                    <>
                      {ch.scenes.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className={`editor-navigator__scene${s.id === activeSceneId ? ' is-active' : ''}`}
                          onClick={() => gotoScene(s.id)}
                          title={s.title}
                        >
                          <span className="editor-navigator__scene-preview">{s.preview || '— пусто —'}</span>
                          <span className="editor-navigator__scene-words">{formatK(s.char_count)} зн.</span>
                        </button>
                      ))}
                      <button type="button" className="editor-navigator__add" onClick={() => void addScene(ch.id)}>
                        + Сцена
                      </button>
                    </>
                  )}
                </div>
              );
            })}
            {(chapters ?? []).length === 0 && (
              <p className="placeholder-note">Структура пуста — добавьте главы в разделе «Структура».</p>
            )}
          </div>
        </aside>

        <div
          className={`editor-splitter${splitterDrag ? ' is-drag' : ''}`}
          role="separator"
          aria-orientation="vertical"
          aria-label="Ширина текстовой колонки: тяните мышью, стрелки — шаг 20 px, Home — сброс"
          tabIndex={0}
          onPointerDown={onSplitterDown}
          onPointerMove={onSplitterMove}
          onPointerUp={onSplitterUp}
          onPointerCancel={onSplitterUp}
          onDoubleClick={() => setWidth(WIDTH_DEFAULT)}
          onKeyDown={onSplitterKey}
        />

        <div className="editor-document" style={{ width: docW }}>
          {!hasScenes ? (
            <div className="card">
              <h2>В книге пока нет сцен</h2>
              <p className="placeholder-note">
                Сначала постройте структуру: события → акты → главы → сцены. Сцены появятся здесь как блоки
                текста.
              </p>
              <div className="row">
                <button type="button" className="btn" onClick={onOpenStructure}>
                  Открыть структуру
                </button>
              </div>
            </div>
          ) : manuscript ? (
            <>
              <div className="editor-manuscript__meta">
                Режим рукописи · {formatInt(totalWords)} слов · {formatK(totalChars)} знаков · {flatScenes.length} сцен ·{' '}
                {chapters?.length ?? 0} глав
              </div>
              <ManuscriptView chapters={chapters ?? []} font={font} />
            </>
          ) : (
            (chapters ?? []).map((ch) => (
              <div key={ch.id} className="editor-chapter-group">
                <h2 className="editor-chapter-heading">
                  {ch.title}
                  <span className="editor-chapter-heading__stats">
                    {ch.scenes.length} сц. · {formatK(ch.char_count)} зн.
                  </span>
                </h2>
                {ch.scenes.map((s) => (
                  <SceneBlock
                    key={`${s.id}:${remountKeys[s.id] ?? 0}`}
                    scene={s}
                    number={sceneNumber(s.id)}
                    font={font}
                    onFocusScene={setActiveSceneId}
                    onSaved={handleSaved}
                    onActivity={refreshMarks}
                    onRegister={registerEditor}
                    onSaveVersion={(sceneId, title) => setDialog({ kind: 'save-version', sceneId, title })}
                    onHistory={(sceneId, title) => setDialog({ kind: 'history', sceneId, title })}
                    onDelete={(sceneId, title) => setDialog({ kind: 'delete-scene', sceneId, title })}
                    onOpenInStructure={onOpenStructure}
                  />
                ))}
                {ch.scenes.length === 0 && (
                  <p className="placeholder-note">В главе нет сцен — добавьте через «+ Сцена» в навигаторе.</p>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {dialog?.kind === 'save-version' && (
        <FormDialog
          title={`Сохранить версию — «${dialog.title}»`}
          submitLabel="Сохранить версию"
          fields={[
            {
              name: 'comment',
              label: 'Комментарий (необязательно)',
              kind: 'text',
              placeholder: 'Например: после правки редактора',
              value: ''
            }
          ]}
          onSubmit={async (values) => {
            await api.saveSceneVersion(dialog.sceneId, values.comment ?? '');
          }}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog?.kind === 'history' && (
        <VersionsDialog
          sceneId={dialog.sceneId}
          sceneTitle={dialog.title}
          onClose={() => setDialog(null)}
          onRestored={(scene) => handleRestored(scene)}
        />
      )}

      {dialog?.kind === 'delete-scene' && (
        <ConfirmDialog
          title="Удалить сцену?"
          message={
            <>
              Сцена «{dialog.title}» будет удалена вместе с историей версий. Это действие нельзя отменить.
            </>
          }
          confirmLabel="Удалить"
          danger
          onConfirm={async () => {
            await deleteScene(dialog.sceneId);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </section>
  );
}