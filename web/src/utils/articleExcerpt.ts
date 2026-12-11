import { marked, type MarkedToken, type Token } from "marked";

import type { Article } from "../api/articles";

const fullDate = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});
const englishMonth = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" });
const chineseMonth = new Intl.DateTimeFormat("zh-CN-u-nu-hanidec", { month: "long", timeZone: "UTC" });
const categoryColors = ["#87d2c7", "#f0c162", "#f29a85", "#8ec5e8"];

export function articleCategoryColor(name: string) {
  let hash = 2166136261;
  for (const character of name.trim().normalize("NFC")) {
    hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 16777619);
  }
  return categoryColors[(hash >>> 0) % categoryColors.length];
}

export function articleNumber(id: number) {
  return String(id).padStart(4, "0");
}

function plainToken(value: Token): string {
  const token = value as MarkedToken;
  switch (token.type) {
    case "code":
    case "image":
    case "hr":
    case "def":
      return " ";
    case "html":
      return token.text
        .replace(/<!--[\s\S]*?(?:-->|$)|<(script|style|pre)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
        .replace(/<\/?[a-z][^>]*>/gi, " ");
    case "list":
      return token.items.map(plainToken).join(" ");
    case "table":
      return [token.header, ...token.rows]
        .flatMap((row) => row.map((cell) => cell.tokens.map(plainToken).join("")))
        .join(" ");
    case "blockquote":
    case "list_item":
      return token.tokens.map(plainToken).join(" ");
    case "heading":
    case "paragraph":
    case "link":
    case "strong":
    case "em":
    case "del":
    case "text":
      return token.tokens?.map(plainToken).join("") ?? token.text;
    case "codespan":
    case "escape":
      return token.text;
    default:
      return " ";
  }
}

const namedEntities: Record<string, string> = {
  amp: "&", apos: "'", gt: ">", lt: "<", nbsp: " ", quot: '"',
};

function cleanText(text: string) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    if (!name.startsWith("#")) return namedEntities[name.toLowerCase()] ?? entity;
    const hex = name[1]?.toLowerCase() === "x";
    const point = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
  }).replace(/\s+/g, " ").trim();
}

export function getArticlePreview(article: Pick<Article, "title" | "summary" | "content_markdown">, excerptLength = 120) {
  const title = article.title.trim();
  const summary = cleanText(article.summary ?? "");
  const blocks = marked.lexer(article.content_markdown ?? "")
    .map((token) => cleanText(plainToken(token)))
    .filter(Boolean);
  if (blocks[0] === title) blocks.shift();
  const body = blocks.join(" ");
  const characters = Array.from(summary && summary !== title ? summary : body);
  let excerpt = characters.slice(0, excerptLength).join("").trimEnd();
  if (characters.length > excerptLength) {
    if (/[a-z\d]$/i.test(excerpt) && /^[a-z\d]/i.test(characters[excerptLength])) {
      const beforeWord = excerpt.replace(/[a-z\d'-]+$/i, "").trimEnd();
      if (beforeWord) excerpt = beforeWord;
    }
    excerpt += "…";
  }

  const readingText = body || excerpt;
  const cjk = readingText.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0;
  const words = readingText.match(/[\p{Script=Latin}\d]+(?:[-'][\p{Script=Latin}\d]+)*/gu)?.length ?? 0;
  return { excerpt, readingMinutes: Math.max(1, Math.ceil(cjk / 350 + words / 200)) };
}

export function articleDate(article: Pick<Article, "published_at" | "created_at">) {
  return article.published_at || article.created_at || "";
}

export function parseCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) return date;
}

export function formatArticleDate(value: string) {
  // 与接口月份统计使用同一个日历日期，避免时区转换让月初记录落到上一个月。
  const date = parseCalendarDate(value.slice(0, 10));
  return date ? fullDate.format(date) : "时间待定";
}

export function formatArticleMonth(key: string) {
  return key ? `${key.slice(0, 4)}年${Number(key.slice(5, 7))}月` : "日期待定";
}

export function articleMonthStamp(key: string) {
  const date = parseCalendarDate(`${key}-01`);
  return date
    ? { year: key.slice(0, 4), month: chineseMonth.format(date), short: englishMonth.format(date).toUpperCase() }
    : { year: "", month: "日期待定", short: "" };
}
