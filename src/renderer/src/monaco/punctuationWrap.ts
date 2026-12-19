/**
 * 标点全宽与允许标点出现在行首（解除行首/行尾标点禁则）的运行时开关及纯逻辑函数。
 * 供 ReaderMain、FindBookReaderPanel 与 electron.vite.config.ts 注入的 Monaco 补丁共用。
 */

export const MONACO_ALLOW_PUNCTUATION_AT_LINE_START_GLOBAL_KEY =
  "__colortxtMonacoAllowPunctuationAtLineStart";
export const MONACO_FULL_WIDTH_PUNCTUATION_GLOBAL_KEY =
  "__colortxtMonacoFullWidthPunctuation";

type GlobalWithPunctuationFlags = typeof globalThis & {
  [MONACO_ALLOW_PUNCTUATION_AT_LINE_START_GLOBAL_KEY]?: boolean;
  [MONACO_FULL_WIDTH_PUNCTUATION_GLOBAL_KEY]?: boolean;
};

let allowPunctuationAtLineStartEnabled = true;
let fullWidthPunctuationEnabled = true;

function syncGlobalFlags(): void {
  const g = globalThis as GlobalWithPunctuationFlags;
  g[MONACO_ALLOW_PUNCTUATION_AT_LINE_START_GLOBAL_KEY] =
    allowPunctuationAtLineStartEnabled;
  g[MONACO_FULL_WIDTH_PUNCTUATION_GLOBAL_KEY] = fullWidthPunctuationEnabled;
}

// 模块初始化即写入默认值，避免 Monaco 补丁早于 App 挂载读取到 undefined
syncGlobalFlags();

export function setMonacoAllowPunctuationAtLineStartEnabled(
  enabled: boolean,
): void {
  allowPunctuationAtLineStartEnabled = Boolean(enabled);
  (globalThis as GlobalWithPunctuationFlags)[
    MONACO_ALLOW_PUNCTUATION_AT_LINE_START_GLOBAL_KEY
  ] = allowPunctuationAtLineStartEnabled;
}

export function getMonacoAllowPunctuationAtLineStartEnabled(): boolean {
  const g = globalThis as GlobalWithPunctuationFlags;
  if (typeof g[MONACO_ALLOW_PUNCTUATION_AT_LINE_START_GLOBAL_KEY] === "boolean") {
    return g[MONACO_ALLOW_PUNCTUATION_AT_LINE_START_GLOBAL_KEY];
  }
  return allowPunctuationAtLineStartEnabled;
}

export function setMonacoFullWidthPunctuationEnabled(enabled: boolean): void {
  fullWidthPunctuationEnabled = Boolean(enabled);
  (globalThis as GlobalWithPunctuationFlags)[
    MONACO_FULL_WIDTH_PUNCTUATION_GLOBAL_KEY
  ] = fullWidthPunctuationEnabled;
}

export function getMonacoFullWidthPunctuationEnabled(): boolean {
  const g = globalThis as GlobalWithPunctuationFlags;
  if (typeof g[MONACO_FULL_WIDTH_PUNCTUATION_GLOBAL_KEY] === "boolean") {
    return g[MONACO_FULL_WIDTH_PUNCTUATION_GLOBAL_KEY];
  }
  return fullWidthPunctuationEnabled;
}

function isHighSurrogateCode(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogateCode(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function isCombiningOrJoinerCode(code: number): boolean {
  return (
    (code >= 0x0300 && code <= 0x036f) ||
    (code >= 0xfe00 && code <= 0xfe0f) ||
    code === 0x200d
  );
}

function isLatinWordCode(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5a) || // A-Z
    (code >= 0x61 && code <= 0x7a) || // a-z
    code === 0x5f || // _
    (code >= 0x00c0 && code <= 0x024f) // 扩展拉丁字母
  );
}

function isAsciiDigitCode(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

function isWordJoinPunctCode(code: number): boolean {
  return code === 0x27 || code === 0x2019 || code === 0x2d; // ' ’ -
}

function isNumberJoinPunctCode(code: number): boolean {
  return code === 0x2e || code === 0x2c || code === 0x3a; // . , :
}

/**
 * 简单换行模式下「允许标点出现在行首/行尾」的断行判定：
 * - 解除中文行首/行尾标点避头尾禁则，所有全角标点前后及汉字之间均允许断行；
 * - 保留英文单词（含扩展拉丁字母与词内撇号/连字符）、连续数字（含小数点/千分位/冒号/百分号）、
 *   UTF-16 代理对、组合附标与空格/Tab 前不断开。
 */
export function canBreakAllowPunctuationAtLineStart(
  prevCharCode: number,
  charCode: number,
): boolean {
  // 1. UTF-16 高低代理对之间不断
  if (isHighSurrogateCode(prevCharCode) && isLowSurrogateCode(charCode)) {
    return false;
  }
  // 2. 组合附标 / 变体选择符 / ZWJ 不断
  if (isCombiningOrJoinerCode(charCode) || prevCharCode === 0x200d) {
    return false;
  }
  // 3. 空白符（空格 / Tab）前不断
  if (charCode === 0x20 || charCode === 0x09) {
    return false;
  }
  const prevIsLatin = isLatinWordCode(prevCharCode);
  const currIsLatin = isLatinWordCode(charCode);
  const prevIsDigit = isAsciiDigitCode(prevCharCode);
  const currIsDigit = isAsciiDigitCode(charCode);

  // 4. 连续英文字母之间不断
  if (prevIsLatin && currIsLatin) {
    return false;
  }
  // 5. 英文单词内撇号/连字符衔接（如 don't、state-of-the-art），注意不包含全角破折号 — (U+2014)
  if (
    (prevIsLatin && isWordJoinPunctCode(charCode)) ||
    (isWordJoinPunctCode(prevCharCode) && currIsLatin)
  ) {
    return false;
  }
  // 6. 连续数字以及小数/千分位/时间冒号/百分号衔接（如 2026、3.14、1,000、12:30、50%）
  if (prevIsDigit && currIsDigit) {
    return false;
  }
  if (
    (prevIsDigit &&
      (isNumberJoinPunctCode(charCode) || charCode === 0x25)) ||
    (isNumberJoinPunctCode(prevCharCode) && currIsDigit)
  ) {
    return false;
  }
  // 7. 英数混合词（如 v2、ES6、3D）不断
  if ((prevIsLatin && currIsDigit) || (prevIsDigit && currIsLatin)) {
    return false;
  }
  return true;
}

export type WrapTextSegment = {
  text: string;
  /** true 表示不可拆分英数词片段（高级换行时用 normal line-break span 包裹） */
  keepTogether: boolean;
};

const LATIN_OR_NUMBER_TOKEN_RE =
  /[A-Za-z\u00C0-\u024F0-9]+(?:['’.\-,:][A-Za-z\u00C0-\u024F0-9]+)*%?/g;

/**
 * 将一行文本切分为普通文本片段与不可拆分英数词片段，
 * 供高级换行 `domLineBreaksComputer.js` 在启用 `line-break: anywhere` 时保护英文单词与连续数字。
 */
export function splitTextSegmentsForAnywhereWrap(
  text: string,
): WrapTextSegment[] {
  if (!text) return [];
  const segments: WrapTextSegment[] = [];
  let lastIndex = 0;
  LATIN_OR_NUMBER_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LATIN_OR_NUMBER_TOKEN_RE.exec(text)) !== null) {
    const start = match.index;
    const token = match[0];
    // 单个 ASCII 字符无需额外包裹 span，减少离屏 DOM 节点数
    if (token.length < 2) continue;
    if (start > lastIndex) {
      segments.push({ text: text.slice(lastIndex, start), keepTogether: false });
    }
    segments.push({ text: token, keepTogether: true });
    lastIndex = start + token.length;
  }
  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), keepTogether: false });
  }
  return segments;
}
