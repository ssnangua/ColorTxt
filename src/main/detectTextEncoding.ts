import { open } from "node:fs/promises";
import iconv from "iconv-lite";
import jschardet from "jschardet";

const SAMPLE_BYTES = 64 * 1024;
/** 短样本上 chardet 统计不可靠，需结合字节结构启发式 */
const SHORT_SAMPLE_BYTES = 512;
const CHARDET_CONFIDENCE_MIN = 0.7;

const WESTERN_CHARDET_ENCODINGS = new Set([
  "ascii",
  "iso-8859-1",
  "iso-8859-2",
  "iso-8859-15",
  "windows-1250",
  "windows-1252",
  "latin1",
  "latin-1",
  "cp1252",
]);

/**
 * UI / 保存用的规范名。GB2312 / GBK / GB18030 分开保留，避免底栏与另存一律变成 GB18030。
 * 仅做别名归一（如 gb-2312 → gb2312）。
 */
export function normalizeEncodingName(raw: string): string {
  const u = raw.trim().toLowerCase().replace(/\s+/g, "").replace(/_/g, "-");
  if (!u) return "utf8";
  if (u === "utf-8" || u === "utf8") return "utf8";
  if (u === "gb2312" || u === "gb-2312" || u === "csgb2312") return "gb2312";
  if (u === "gbk" || u === "cp936" || u === "windows-936" || u === "ms936") {
    return "gbk";
  }
  if (u === "gb18030") return "gb18030";
  if (u === "utf-16le" || u === "utf16le" || u === "utf-16-le") return "utf16le";
  if (u === "utf-16be" || u === "utf16be" || u === "utf-16-be") return "utf16be";
  return raw.trim();
}

/** 解码用：中文 ANSI 族用 GB18030 超集，扩展汉字不易解失败；与展示/保存名解耦 */
export function encodingForIconvDecode(raw: string): string {
  const n = normalizeEncodingName(raw);
  if (n === "gb2312" || n === "gbk") return "gb18030";
  return n;
}

function encodingFromBom(sample: Buffer): string | null {
  if (
    sample.length >= 3 &&
    sample[0] === 0xef &&
    sample[1] === 0xbb &&
    sample[2] === 0xbf
  ) {
    return "utf8";
  }
  if (sample.length >= 2) {
    if (sample[0] === 0xff && sample[1] === 0xfe) return "utf16le";
    if (sample[0] === 0xfe && sample[1] === 0xff) return "utf16be";
  }
  return null;
}

function isBmpTextCodeUnit(code: number): boolean {
  return (
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0d ||
    (code >= 0x20 && code <= 0x7e) ||
    (code >= 0xa0 && code <= 0x2ff) ||
    (code >= 0x370 && code <= 0x52f) ||
    (code >= 0x1e00 && code <= 0x1fff) ||
    (code >= 0x2000 && code <= 0x206f) ||
    (code >= 0x3000 && code <= 0x303f) ||
    (code >= 0x3040 && code <= 0x30ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef)
  );
}

/**
 * 无 BOM 的 UTF-16：须在 ASCII/UTF-8 捷径之前判断。
 * - 西欧文本：奇数（LE）/偶数（BE）位大量 0x00
 * - 中日韩等 BMP：双字节均可落在 <0x80，会被误判为 ASCII；用码元可打印率区分
 */
function encodingFromUtf16WithoutBom(sample: Buffer): string | null {
  // 至少 4 个码元；过短时 NUL/CJK 统计不稳
  if (sample.length < 8) return null;
  const n = sample.length - (sample.length % 2);
  if (n < 8) return null;
  const units = n / 2;

  let nullOdd = 0;
  let nullEven = 0;
  let textLe = 0;
  let textBe = 0;
  let badLe = 0;
  let badBe = 0;
  let cjkLe = 0;
  let cjkBe = 0;

  for (let i = 0; i < n; i += 2) {
    const lo = sample[i]!;
    const hi = sample[i + 1]!;
    if (lo === 0) nullEven++;
    if (hi === 0) nullOdd++;

    const le = lo | (hi << 8);
    const be = (lo << 8) | hi;
    if (le === 0) {
      /* skip */
    } else if (isBmpTextCodeUnit(le)) {
      textLe++;
      if (le >= 0x4e00 && le <= 0x9fff) cjkLe++;
    } else if (le < 0xd800 || le > 0xdfff) {
      badLe++;
    }
    if (be === 0) {
      /* skip */
    } else if (isBmpTextCodeUnit(be)) {
      textBe++;
      if (be >= 0x4e00 && be <= 0x9fff) cjkBe++;
    } else if (be < 0xd800 || be > 0xdfff) {
      badBe++;
    }
  }

  // ASCII/拉丁 UTF-16：一半码元高字节为 0（对合法 UTF-8/ASCII 也安全）
  if (nullOdd / units >= 0.3 && nullEven / units <= 0.08) return "utf16le";
  if (nullEven / units >= 0.3 && nullOdd / units <= 0.08) return "utf16be";

  // 英文 UTF-8 误配对会刷出大量「伪 CJK」；无 NUL 信号时不对合法 UTF-8/纯 ASCII 猜 UTF-16
  // （纯 BMP 且双字节均 <0x80 的无 BOM 中文 UTF-16 与 ASCII 不可可靠区分；保存路径会写回 BOM）
  if (isAsciiOnly(sample) || isValidUtf8(sample)) return null;

  const leOk = textLe / units >= 0.85 && badLe / units <= 0.08;
  const beOk = textBe / units >= 0.85 && badBe / units <= 0.08;
  if (!leOk && !beOk) return null;

  // 含 >=U+8000 等时会出现高字节，UTF-8 非法；用 CJK 占比在 LE/BE 间破平
  const strongCjkLe = cjkLe / units >= 0.25;
  const strongCjkBe = cjkBe / units >= 0.25;
  if (strongCjkLe || strongCjkBe) {
    if (cjkLe > cjkBe && leOk) return "utf16le";
    if (cjkBe > cjkLe && beOk) return "utf16be";
    if (cjkLe === cjkBe) {
      if (nullOdd > nullEven && leOk) return "utf16le";
      if (nullEven > nullOdd && beOk) return "utf16be";
      if (leOk) return "utf16le";
    }
  }

  if (leOk && textLe >= textBe + Math.max(2, units * 0.05)) return "utf16le";
  if (beOk && textBe >= textLe + Math.max(2, units * 0.05)) return "utf16be";
  return null;
}

/** 写出文本文件字节：UTF-16 始终带 BOM（iconv 编码本身不写 BOM，解码会吃掉 U+FEFF） */
export function encodeTextFileBuffer(content: string, encodingRaw: string): Buffer {
  const encoding = normalizeEncodingName(encodingRaw);
  // 「保存为 ANSI (GBK)」：会话/底栏仍记 gbk；字节用 GB18030（常用字与 GBK 同长，生僻字可落盘）
  const encodeAs = encoding === "gbk" ? "gb18030" : encoding;
  const text = content.startsWith("\uFEFF") ? content.slice(1) : content;
  if (!iconv.encodingExists(encodeAs)) {
    throw new Error(`不支持的编码: ${encodingRaw}`);
  }
  const body = iconv.encode(text, encodeAs);
  if (encoding === "utf16le") {
    return Buffer.concat([Buffer.from([0xff, 0xfe]), body]);
  }
  if (encoding === "utf16be") {
    return Buffer.concat([Buffer.from([0xfe, 0xff]), body]);
  }
  return body;
}

function isAsciiOnly(sample: Buffer): boolean {
  for (let i = 0; i < sample.length; i++) {
    if (sample[i]! >= 0x80) return false;
  }
  return true;
}

function isValidUtf8(sample: Buffer): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(sample);
    return true;
  } catch {
    return false;
  }
}

function isGbkLead(byte: number): boolean {
  return byte >= 0x81 && byte <= 0xfe;
}

function isGbkTrail(byte: number): boolean {
  return (byte >= 0x40 && byte <= 0x7e) || (byte >= 0x80 && byte <= 0xfe);
}

/** 非 ASCII 字节是否均可按 GBK/GB18030 双字节序列解析（含尾部不完整时仍视为可能为中文 ANSI） */
function looksLikeGbkFamily(sample: Buffer): boolean {
  let i = 0;
  let hasHighByte = false;
  while (i < sample.length) {
    const b = sample[i]!;
    if (b < 0x80) {
      i++;
      continue;
    }
    hasHighByte = true;
    if (!isGbkLead(b)) return false;
    if (i + 1 >= sample.length) return true;
    if (!isGbkTrail(sample[i + 1]!)) return false;
    i += 2;
  }
  return hasHighByte;
}

function isChineseLocale(locale: string | undefined): boolean {
  const l = (locale ?? "").toLowerCase();
  return l.startsWith("zh");
}

function shouldPreferGbkFamily(
  sample: Buffer,
  chardetEncoding: string | undefined,
  confidence: number,
  locale: string | undefined,
): boolean {
  if (!looksLikeGbkFamily(sample) || isValidUtf8(sample)) return false;

  const enc = (chardetEncoding ?? "").toLowerCase().replace(/\s+/g, "");
  if (sample.length < SHORT_SAMPLE_BYTES) return true;
  if (confidence < CHARDET_CONFIDENCE_MIN) return true;
  if (enc && WESTERN_CHARDET_ENCODINGS.has(enc)) return true;
  if (isChineseLocale(locale) && enc !== "gb18030" && enc !== "gb2312" && enc !== "gbk") {
    return confidence < 0.9;
  }
  return false;
}

/**
 * 根据文件头字节推断文本编码（供 iconv-lite 解码）。
 * @param locale 可选，如 Electron `app.getLocale()`（`zh-CN`），用于低置信度时的中文 ANSI 回退。
 */
export function detectEncodingFromSample(
  sample: Buffer,
  locale?: string,
): string {
  if (sample.length === 0) return "utf8";

  const bom = encodingFromBom(sample);
  if (bom) return bom;
  // 须在 ASCII/UTF-8 捷径前：无 BOM 的 UTF-16LE 中文双字节常全部 <0x80，会被误判为 ASCII/UTF-8
  const utf16 = encodingFromUtf16WithoutBom(sample);
  if (utf16) return utf16;
  if (isAsciiOnly(sample)) return "utf8";
  if (isValidUtf8(sample)) return "utf8";

  const detected = jschardet.detect(sample);
  const chardetEnc =
    typeof detected?.encoding === "string" ? detected.encoding.trim() : "";
  const confidence =
    typeof detected?.confidence === "number" ? detected.confidence : 0;

  if (
    shouldPreferGbkFamily(sample, chardetEnc || undefined, confidence, locale)
  ) {
    // 启发式分不出 GB2312/GBK/GB18030；Windows 中文 TXT 习惯称 GBK
    return "gbk";
  }

  if (chardetEnc && confidence >= CHARDET_CONFIDENCE_MIN) {
    const normalized = normalizeEncodingName(chardetEnc);
    if (iconv.encodingExists(normalized)) return normalized;
  }

  if (chardetEnc) {
    const normalized = normalizeEncodingName(chardetEnc);
    if (iconv.encodingExists(normalized)) return normalized;
  }

  if (looksLikeGbkFamily(sample)) return "gbk";
  return "utf8";
}

export async function detectTextFileEncoding(
  filePath: string,
  locale?: string,
): Promise<string> {
  const fd = await open(filePath, "r");
  const header = Buffer.alloc(SAMPLE_BYTES);
  const { bytesRead } = await fd.read(header, 0, header.length, 0);
  await fd.close();
  if (bytesRead === 0) return "utf8";
  return detectEncodingFromSample(header.subarray(0, bytesRead), locale);
}

function isUtf8RequestCharset(charset?: string): boolean {
  const cs = charset?.trim().toLowerCase();
  return !cs || cs === "utf-8" || cs === "utf8";
}

function decodeWithEncoding(raw: Buffer, encoding: string): string | undefined {
  const codec = encodingForIconvDecode(encoding);
  if (!iconv.encodingExists(codec)) return undefined;
  try {
    return iconv.decode(raw, codec);
  } catch {
    return undefined;
  }
}

/** 从 HTML 头部 meta 标签解析 charset（书源站点常见 gbk 但未写 Content-Type charset） */
function parseHtmlCharsetFromSample(sample: Buffer): string | undefined {
  const head = sample.subarray(0, Math.min(sample.length, 8192)).toString("latin1");
  const meta =
    head.match(/<meta[^>]+charset=["']?\s*([a-z0-9_-]+)/i) ??
    head.match(/charset\s*=\s*["']?\s*([a-z0-9_-]+)/i);
  const enc = meta?.[1]?.trim();
  if (!enc) return undefined;
  const normalized = normalizeEncodingName(enc);
  return iconv.encodingExists(normalized) ? normalized : enc;
}

export type DecodeHttpResponseBodyOptions = {
  /** 书源 URL 选项或 searchUrl 内嵌 JSON 指定的 charset */
  charset?: string;
  contentType?: string | null;
  locale?: string;
};

/**
 * 解码书源 HTTP 响应体：Content-Type charset → 请求 charset → HTML meta → 字节探测。
 */
export function decodeHttpResponseBody(
  raw: Buffer,
  opts: DecodeHttpResponseBodyOptions = {},
): string {
  const ctCharset = opts.contentType?.match(/charset=([^;]+)/i)?.[1]?.trim();
  if (ctCharset) {
    const decoded = decodeWithEncoding(raw, ctCharset);
    if (decoded != null) return decoded;
  }

  const reqCharset = opts.charset?.trim();
  if (reqCharset && !isUtf8RequestCharset(reqCharset)) {
    const decoded = decodeWithEncoding(raw, reqCharset);
    if (decoded != null) return decoded;
  }

  const metaCharset = parseHtmlCharsetFromSample(raw);
  if (metaCharset) {
    const decoded = decodeWithEncoding(raw, metaCharset);
    if (decoded != null) return decoded;
  }

  if (!reqCharset || isUtf8RequestCharset(reqCharset)) {
    if (!isValidUtf8(raw)) {
      const detected = detectEncodingFromSample(raw, opts.locale ?? "zh-CN");
      if (detected !== "utf8") {
        const decoded = decodeWithEncoding(raw, detected);
        if (decoded != null) return decoded;
      }
    }
    return raw.toString("utf8");
  }

  const decoded = decodeWithEncoding(raw, reqCharset);
  return decoded ?? raw.toString("utf8");
}
