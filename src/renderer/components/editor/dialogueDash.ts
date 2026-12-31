import { Extension } from '@tiptap/core';
import { inputRules, InputRule } from '@tiptap/pm/inputrules';

// Автозамена «--» типографским тире диалога (решение 29.12.2026): в русской
// типографике реплика оформляется длинным тире (U+2014) с пробелом после него.
// Правило срабатывает на втором дефисе подряд (ProseMirror input rule проверяет
// текст перед курсором вместе с напечатанным символом). Встроенное правило
// emDash пакета prosemirror-inputrules ставит тире без пробела, поэтому своё.
// В инлайн-коде и кодовых блоках не срабатывает (inCodeMark/inCode = false).
const DIALOGUE_DASH = '— ';

export const DialogueDashExtension = Extension.create({
  name: 'dialogueDash',

  addProseMirrorPlugins() {
    return [
      inputRules({
        rules: [new InputRule(/--$/, DIALOGUE_DASH, { inCodeMark: false })]
      })
    ];
  }
});