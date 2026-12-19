import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canBreakAllowPunctuationAtLineStart,
  getMonacoAllowPunctuationAtLineStartEnabled,
  getMonacoFullWidthPunctuationEnabled,
  MONACO_ALLOW_PUNCTUATION_AT_LINE_START_GLOBAL_KEY,
  MONACO_FULL_WIDTH_PUNCTUATION_GLOBAL_KEY,
  setMonacoAllowPunctuationAtLineStartEnabled,
  setMonacoFullWidthPunctuationEnabled,
  splitTextSegmentsForAnywhereWrap,
} from "./punctuationWrap.ts";

function canBreakBetween(prev: string, curr: string): boolean {
  return canBreakAllowPunctuationAtLineStart(
    prev.charCodeAt(prev.length - 1),
    curr.charCodeAt(0),
  );
}

describe("punctuationWrap runtime flags", () => {
  it("defaults to true and syncs to globalThis", () => {
    assert.equal(getMonacoAllowPunctuationAtLineStartEnabled(), true);
    assert.equal(getMonacoFullWidthPunctuationEnabled(), true);
    const g = globalThis as Record<string, unknown>;
    assert.equal(g[MONACO_ALLOW_PUNCTUATION_AT_LINE_START_GLOBAL_KEY], true);
    assert.equal(g[MONACO_FULL_WIDTH_PUNCTUATION_GLOBAL_KEY], true);

    setMonacoAllowPunctuationAtLineStartEnabled(false);
    setMonacoFullWidthPunctuationEnabled(false);
    assert.equal(getMonacoAllowPunctuationAtLineStartEnabled(), false);
    assert.equal(getMonacoFullWidthPunctuationEnabled(), false);
    assert.equal(g[MONACO_ALLOW_PUNCTUATION_AT_LINE_START_GLOBAL_KEY], false);
    assert.equal(g[MONACO_FULL_WIDTH_PUNCTUATION_GLOBAL_KEY], false);

    // 还原默认状态
    setMonacoAllowPunctuationAtLineStartEnabled(true);
    setMonacoFullWidthPunctuationEnabled(true);
  });
});

describe("canBreakAllowPunctuationAtLineStart", () => {
  it("allows closing punctuation at line start", () => {
    const closingPuncts = "，。！？；：、）】》」』”’—…";
    for (const ch of closingPuncts) {
      assert.equal(
        canBreakBetween("字", ch),
        true,
        `expected break before ${ch}`,
      );
    }
  });

  it("allows opening punctuation to stay at line end", () => {
    const openingPuncts = "（【《「『“‘";
    for (const ch of openingPuncts) {
      assert.equal(
        canBreakBetween(ch, "字"),
        true,
        `expected break after ${ch}`,
      );
    }
  });

  it("allows breaks between adjacent full-width punctuation marks", () => {
    assert.equal(canBreakBetween("。", "”"), true);
    assert.equal(canBreakBetween("）", "，"), true);
    assert.equal(canBreakBetween("！", "》"), true);
    assert.equal(canBreakBetween("”", "“"), true);
    assert.equal(canBreakBetween("—", "—"), true);
  });

  it("keeps English words and contractions/hyphenated words intact", () => {
    assert.equal(canBreakBetween("h", "e"), false);
    assert.equal(canBreakBetween("e", "l"), false);
    assert.equal(canBreakBetween("é", "t"), false);
    assert.equal(canBreakBetween("n", "'"), false);
    assert.equal(canBreakBetween("'", "t"), false);
    assert.equal(canBreakBetween("n", "’"), false);
    assert.equal(canBreakBetween("’", "t"), false);
    assert.equal(canBreakBetween("e", "-"), false);
    assert.equal(canBreakBetween("-", "o"), false);
  });

  it("keeps numbers, decimals, thousands separators, times, and percentages intact", () => {
    assert.equal(canBreakBetween("2", "0"), false);
    assert.equal(canBreakBetween("3", "."), false);
    assert.equal(canBreakBetween(".", "1"), false);
    assert.equal(canBreakBetween("1", ","), false);
    assert.equal(canBreakBetween(",", "0"), false);
    assert.equal(canBreakBetween("2", ":"), false);
    assert.equal(canBreakBetween(":", "3"), false);
    assert.equal(canBreakBetween("9", "%"), false);
  });

  it("allows breaks at CJK/Latin and CJK/digit boundaries", () => {
    assert.equal(canBreakBetween("第", "1"), true);
    assert.equal(canBreakBetween("1", "章"), true);
    assert.equal(canBreakBetween("字", "a"), true);
    assert.equal(canBreakBetween("z", "字"), true);
    assert.equal(canBreakBetween("。", "H"), true);
  });

  it("never breaks inside UTF-16 surrogate pairs or before spaces/combining marks", () => {
    const extChar = "𠀀"; // U+20000
    assert.equal(extChar.length, 2);
    assert.equal(
      canBreakAllowPunctuationAtLineStart(
        extChar.charCodeAt(0),
        extChar.charCodeAt(1),
      ),
      false,
    );
    assert.equal(canBreakBetween("字", " "), false);
    assert.equal(canBreakBetween("字", "\t"), false);
    assert.equal(canBreakBetween("e", "\u0301"), false);
  });
});

describe("splitTextSegmentsForAnywhereWrap", () => {
  it("protects multi-char Latin words and numbers while leaving CJK plain", () => {
    const input = "第2026章：Don't stop，价格3.14元，占比99%！A股";
    const segments = splitTextSegmentsForAnywhereWrap(input);
    assert.deepEqual(segments, [
      { text: "第", keepTogether: false },
      { text: "2026", keepTogether: true },
      { text: "章：", keepTogether: false },
      { text: "Don't", keepTogether: true },
      { text: " ", keepTogether: false },
      { text: "stop", keepTogether: true },
      { text: "，价格", keepTogether: false },
      { text: "3.14", keepTogether: true },
      { text: "元，占比", keepTogether: false },
      { text: "99%", keepTogether: true },
      { text: "！A股", keepTogether: false },
    ]);
  });

  it("handles empty string and pure CJK text", () => {
    assert.deepEqual(splitTextSegmentsForAnywhereWrap(""), []);
    assert.deepEqual(splitTextSegmentsForAnywhereWrap("天地玄黄，宇宙洪荒。"), [
      { text: "天地玄黄，宇宙洪荒。", keepTogether: false },
    ]);
  });
});
