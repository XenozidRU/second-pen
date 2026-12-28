// Модель представления «Сборка книги» (Фаза 5 плана «ядро в поток»,
// ПЛАН_разработки_UI_UX_поток_28.12.2026.md §4: «главы, собранные из сцен,
// с индикатором готовности (черновик/готово)»).
//
// Источник данных — дерево структуры книги (api.getTree, IPC structure:tree):
// сюжетная линия → акт → глава → сцена. Готовность вычисляется из наличия
// текста у сцен (word_count > 0): отдельного поля статуса в БД нет, и модель
// данных не расширяется (план §6 — «не трогать модель данных»; статусы
// «Черновик/Готово» у элементов мира/атрибутов — отдельный механизм, здесь
// готовность книги — производная от текста сцен).
//
// Чистые функции — без React и electron; порядок глав = порядок экспорта
// (exporter.forEachSection: plotline → act → chapter, сквозная нумерация).

import type { StructureTree } from '../../api';

/** Статус готовности главы: все сцены с текстом / есть пустые / глав нет сцен. */
export type AssemblyChapterStatus = 'ready' | 'draft' | 'empty';

export const CHAPTER_STATUS_LABEL: Record<AssemblyChapterStatus, string> = {
  ready: 'Готово',
  draft: 'Черновик',
  empty: 'Без сцен'
};

/** Пояснение статуса (всплывающая подсказка бейджа). */
export const CHAPTER_STATUS_HINT: Record<AssemblyChapterStatus, string> = {
  ready: 'Во всех сценах главы есть текст',
  draft: 'Не все сцены главы заполнены текстом',
  empty: 'В главе пока нет сцен — добавьте их в «Структуре»'
};

export interface AssemblyScene {
  id: number;
  title: string;
  wordCount: number;
  charCount: number;
  preview: string | null;
  /** '[v10]' Голос сцены (решение №33): название стиля или null. */
  styleName: string | null;
  hasText: boolean;
}

export interface AssemblyChapter {
  id: number;
  /** Номер главы по книге (сквозная нумерация, как в экспорте). */
  no: number;
  title: string;
  plotlineName: string;
  actName: string;
  wordCount: number;
  charCount: number;
  status: AssemblyChapterStatus;
  scenes: AssemblyScene[];
}

export interface AssemblyActGroup {
  actName: string;
  chapters: AssemblyChapter[];
}

export interface AssemblyPlotlineGroup {
  plotlineName: string;
  acts: AssemblyActGroup[];
}

export interface AssemblySummary {
  chapters: number;
  scenes: number;
  words: number;
  chars: number;
  /** Глав, где все сцены заполнены текстом. */
  readyChapters: number;
  /** Процент готовых глав (0–100). */
  percent: number;
  /** Сцен без текста (для подсказки «что дописать»). */
  emptyScenes: number;
}

export interface AssemblyModel {
  /** Группы для рендера: сюжетная линия → акт → главы. */
  groups: AssemblyPlotlineGroup[];
  /** Плоский список глав (порядок = экспорт). */
  chapters: AssemblyChapter[];
  summary: AssemblySummary;
}

/** Собирает модель «Сборки» из дерева структуры. */
export function buildAssembly(tree: StructureTree | null | undefined): AssemblyModel {
  const groups: AssemblyPlotlineGroup[] = [];
  const chapters: AssemblyChapter[] = [];
  let no = 0;

  for (const pl of tree?.plotlines ?? []) {
    let group = groups.find((g) => g.plotlineName === (pl.name || ''));
    if (!group) {
      group = { plotlineName: pl.name || '', acts: [] };
      groups.push(group);
    }
    for (const act of pl.acts) {
      let actGroup = group.acts.find((a) => a.actName === (act.name || ''));
      if (!actGroup) {
        actGroup = { actName: act.name || '', chapters: [] };
        group.acts.push(actGroup);
      }
      for (const ch of act.chapters) {
        no += 1;
        const scenes: AssemblyScene[] = ch.scenes.map((s) => ({
          id: s.id,
          title: s.title || '',
          wordCount: s.word_count ?? 0,
          charCount: s.char_count ?? 0,
          preview: s.preview ?? null,
          styleName: s.style_name ?? null,
          hasText: (s.word_count ?? 0) > 0
        }));
        const status: AssemblyChapterStatus =
          scenes.length === 0 ? 'empty' : scenes.every((s) => s.hasText) ? 'ready' : 'draft';
        const chapter: AssemblyChapter = {
          id: ch.id,
          no,
          title: ch.title || '',
          plotlineName: pl.name || '',
          actName: act.name || '',
          wordCount: ch.word_count ?? 0,
          charCount: ch.char_count ?? 0,
          status,
          scenes
        };
        chapters.push(chapter);
        actGroup.chapters.push(chapter);
      }
    }
  }

  const readyChapters = chapters.filter((c) => c.status === 'ready').length;
  const summary: AssemblySummary = {
    chapters: chapters.length,
    scenes: chapters.reduce((a, c) => a + c.scenes.length, 0),
    words: chapters.reduce((a, c) => a + c.wordCount, 0),
    chars: chapters.reduce((a, c) => a + c.charCount, 0),
    readyChapters,
    percent: chapters.length === 0 ? 0 : Math.round((readyChapters / chapters.length) * 100),
    emptyScenes: chapters.reduce((a, c) => a + c.scenes.filter((s) => !s.hasText).length, 0)
  };
  return { groups, chapters, summary };
}