// Фаза 3 «ядро в поток» (план ПЛАН_разработки_UI_UX_поток_28.12.2026.md,
// рекомендация R2): кросс-ссылки единой области «Планирование» —
// «имя персонажа в сюжете → карточка персонажа», «элемент мира → его карточка».
//
// FocusRef — запрос открыть карточку (персонажа / событие / элемент мира) в
// соответствующем разделе этапа. Поле `ts` (метка времени) нужно, чтобы повторный
// клик по той же ссылке/пункту дерева заново запускал эффект фокуса в разделе.
//
// Сопоставление имён: регистронезависимое, с границами слов (кириллица и латиница
// через \p{L}); при пересечениях сохраняется самое длинное совпадение.

export interface FocusRef {
  kind: 'character' | 'plotline' | 'element';
  /** id сущности (событие / элемент мира). */
  id?: number;
  /** имя персонажа (для перехода «сюжет → персонаж»). */
  name?: string;
  /** метка времени запроса — повторный триггер эффекта. */
  ts: number;
}

export interface NameMatch {
  start: number;
  end: number;
  /** Имя персонажа, как в списке (оригинальный регистр). */
  name: string;
}

const isLetter = (ch: string | undefined): boolean => !!ch && /[\p{L}]/u.test(ch);

/** Все вхождения имён персонажей в тексте (границы слов, регистр не важен). */
export function findNameMatches(text: string, names: string[]): NameMatch[] {
  const result: NameMatch[] = [];
  if (!text) return result;
  const lower = text.toLowerCase();
  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    const needle = name.toLowerCase();
    let from = 0;
    for (;;) {
      const idx = lower.indexOf(needle, from);
      if (idx === -1) break;
      const before = idx > 0 ? text[idx - 1] : undefined;
      const after = text[idx + needle.length];
      if (!isLetter(before) && !isLetter(after)) {
        result.push({ start: idx, end: idx + needle.length, name });
      }
      from = idx + Math.max(1, needle.length);
    }
  }
  // Сортировка: по началу, при равенстве — самое длинное первым; перекрывающиеся
  // отбрасываются (сохраняется только самое длинное совпадение в позиции).
  result.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: NameMatch[] = [];
  let lastEnd = -1;
  for (const m of result) {
    if (m.start < lastEnd) continue;
    kept.push(m);
    lastEnd = m.end;
  }
  return kept;
}

export interface TextSegment {
  text: string;
  /** Имя персонажа, если сегмент — совпадение (отрисовывается как ссылка). */
  name?: string;
}

/** Разбивает текст на сегменты: обычный текст + ссылки на имена персонажей. */
export function splitTextByNames(text: string, names: string[]): TextSegment[] {
  const matches = findNameMatches(text, names);
  if (matches.length === 0) return [{ text }];
  const segments: TextSegment[] = [];
  let pos = 0;
  for (const m of matches) {
    if (m.start > pos) segments.push({ text: text.slice(pos, m.start) });
    segments.push({ text: text.slice(m.start, m.end), name: m.name });
    pos = m.end;
  }
  if (pos < text.length) segments.push({ text: text.slice(pos) });
  return segments;
}