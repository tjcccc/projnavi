// markdownlint custom rule: punctuation follows the script of the nearest preceding text.
// Han and kana take full-width marks; Latin, Hangul, and other scripts take half-width marks
// followed by a space. An opening parenthesis follows the first text inside it, its closing
// parenthesis matches it, and a mark right after a closing parenthesis follows that parenthesis.
// Code spans and URLs count as Latin text; code blocks, HTML, and link targets are not checked.
'use strict';

const FULL_TO_HALF = { '，': ',', '、': ',', '。': '.', '：': ':', '；': ';', '！': '!', '？': '?' };
const HALF_TO_FULL = { ',': '，', '.': '。', ':': '：', ';': '；', '!': '！', '?': '？' };
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3001-\u303f]/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HALF_SCRIPT = /[\p{Script=Latin}\p{Script=Hangul}\p{Script=Greek}\p{Script=Cyrillic}]/u;
const OPEN = { '(': 'half', '（': 'cjk' };
const CLOSE = { ')': 'half', '）': 'cjk' };
const PAREN = { half: ['(', ')'], cjk: ['（', '）'] };
const DIGIT = /[0-9]/;
const SPACE = /\s/;
const CLOSING = /[)\]}"'”’»]/;
const SKIP = new Set([
  'codeFenced',
  'codeIndented',
  'htmlFlow',
  'htmlText',
  'resourceDestination',
  'definition',
  'mathFlow',
  'mathText',
]);
const LATIN_LEAF = new Set(['codeText', 'literalAutolink', 'autolink']);
const BLOCK = new Set(['paragraph', 'atxHeadingText', 'setextHeadingText', 'tableData', 'tableHeader']);

function script(ch) {
  if (CJK.test(ch)) {
    return 'cjk';
  }
  if (HALF_SCRIPT.test(ch)) {
    return 'half';
  }
  return null;
}

// Script of the first text after an opening parenthesis, before its closing parenthesis.
function inside(rest) {
  for (const ch of rest) {
    if (ch === '`') {
      return 'half';
    }
    if (ch in CLOSE) {
      return null;
    }
    const found = script(ch);
    if (found) {
      return found;
    }
  }
  return null;
}

function widthName(width) {
  return width === 'half' ? 'half-width' : 'full-width';
}

module.exports = {
  names: ['CJK001', 'cjk-punctuation'],
  description: 'Punctuation width follows the nearest preceding text',
  tags: ['cjk', 'punctuation'],
  parser: 'micromark',
  function: (params, onError) => {
    let context = null;
    let parens = [];
    const check = (token) => {
      const line = params.lines[token.startLine - 1];
      const hasKana = KANA.test(line);
      // Columns count UTF-16 units, so astral characters such as emoji advance by two.
      let offset = 0;
      for (const ch of token.text) {
        const column = token.startColumn + offset;
        offset += ch.length;
        const prev = line[column - 2] ?? '';
        const next = line[column] ?? '';
        const report = (detail, fixInfo) => {
          onError({ lineNumber: token.startLine, detail, context: line.trim(), range: [column, 1], fixInfo });
        };
        if (ch in OPEN) {
          const width = inside(line.slice(column)) ?? OPEN[ch];
          parens.push(width);
          if (width !== OPEN[ch]) {
            const before = width === 'half' && prev && !SPACE.test(prev) && !(prev in OPEN) ? ' ' : '';
            report(`Use ${widthName(width)} "${PAREN[width][0]}" to match the text inside`, {
              editColumn: column,
              deleteCount: 1,
              insertText: before + PAREN[width][0],
            });
          }
          context = width;
          continue;
        }
        if (ch in CLOSE) {
          const width = parens.pop() ?? CLOSE[ch];
          if (width !== CLOSE[ch]) {
            const mark = next in FULL_TO_HALF || next in HALF_TO_FULL || next in CLOSE;
            const after = width === 'half' && next && !SPACE.test(next) && !CLOSING.test(next) && !mark ? ' ' : '';
            report(`Use ${widthName(width)} "${PAREN[width][1]}" to match its opening parenthesis`, {
              editColumn: column,
              deleteCount: 1,
              insertText: PAREN[width][1] + after,
            });
          }
          context = width;
          continue;
        }
        if (ch in FULL_TO_HALF && context === 'half') {
          const spacer = next && !SPACE.test(next) && !CLOSING.test(next) ? ' ' : '';
          report(`Use half-width "${FULL_TO_HALF[ch]}" after Latin or Korean text`, {
            editColumn: column,
            deleteCount: 1,
            insertText: FULL_TO_HALF[ch] + spacer,
          });
        } else if (ch === '.' && CJK.test(prev) && /[A-Za-z]/.test(next)) {
          report('Add a space between Chinese or Japanese text and a Latin word');
        } else if (ch in HALF_TO_FULL && context === 'cjk') {
          const numeric = DIGIT.test(prev) && DIGIT.test(next);
          const url = ch === ':' && line.startsWith('//', column);
          const dotted = ch === '.' && (prev === '.' || (next && !SPACE.test(next) && !CJK.test(next)));
          if (!numeric && !url && !dotted) {
            const trailing = line.slice(column).match(/^[ \t]*/)[0].length;
            const atEnd = column + trailing >= line.length;
            const fixable = !(ch === ',' && hasKana);
            report(
              `Use full-width "${ch === ',' && hasKana ? '、 or ，' : HALF_TO_FULL[ch]}" after Chinese or Japanese text`,
              fixable
                ? { editColumn: column, deleteCount: 1 + (atEnd ? 0 : trailing), insertText: HALF_TO_FULL[ch] }
                : undefined,
            );
          }
        } else if (ch in HALF_TO_FULL && context === 'half' && CJK.test(next) && !SPACE.test(prev)) {
          report(`Add a space after "${ch}"`, { editColumn: column + 1, insertText: ' ' });
        }
        context = script(ch) ?? context;
      }
    };
    const walk = (tokens) => {
      for (const token of tokens) {
        if (BLOCK.has(token.type)) {
          context = null;
          parens = [];
        }
        if (SKIP.has(token.type)) {
          continue;
        }
        if (LATIN_LEAF.has(token.type)) {
          context = 'half';
        } else if (token.type === 'data') {
          check(token);
        } else {
          walk(token.children);
        }
      }
    };
    walk(params.parsers.micromark.tokens);
  },
};
