import { runtimeVersionPattern } from "./version.ts";
// Wire contract shared by the desktop app and the standalone relay. No runtime dependencies.
export const categories = [
  "bug",
  "ux",
  "quality",
  "feature",
  "question",
  "other",
] as const;
export const pages = [
  "home",
  "source",
  "plan",
  "script",
  "delivery",
  "settings",
] as const;
export type Category = (typeof categories)[number];
export type Context = {
  page: (typeof pages)[number];
  episode?: number;
  failed?: boolean;
  confirmed?: boolean;
};
export type Intake = {
  id: string;
  summary: string;
  category: Category;
  context: Context;
  version: string;
  image?: { mimeType: "image/jpeg"; data: string };
  diagnostics?: unknown;
};

// Conservative filtering for known credentials and company screenplay syntax.
// Free text and screenshots still require review by the person submitting them.
export function cleanSummary(text: string) {
  return text
    .replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
      "[已隐藏密钥]",
    )
    .replace(
      /^[^\r\n]*(?:@[\p{Script=Han}]|@[^\r\n{}]{1,80}(?:[{｛]|[-－—（(]\s*(?:白天|夜晚|日|夜|晨|昏|傍晚))|^\s*[@＠]|^[^\r\n{}]{1,30}[{｛].*[}｝])[^\r\n]*/gmu,
      "[已省略剧本内容]",
    )
    .replace(
      /["']?(?:authorization|proxy-authorization|cookie|api[-_ ]?key|access[-_ ]?token|token|password|secret|密钥|密码)["']?\s*[:=：][^\r\n]*/gi,
      "[已隐藏凭据]",
    )
    .replace(/Bearer\s+[^\s"',，。；;]+/gi, "[已隐藏凭据]")
    .replace(
      /(?:sk-[\w-]{6,}|gh[pousr]_[a-zA-Z0-9_]{6,}|github_pat_[a-zA-Z0-9_]{6,})/g,
      "[已隐藏凭据]",
    )
    .trim();
}
function only(x: unknown, keys: string[]): x is Record<string, unknown> {
  return (
    !!x &&
    typeof x === "object" &&
    !Array.isArray(x) &&
    Object.keys(x).every((k) => keys.includes(k))
  );
}
export function isIntake(x: unknown): x is Intake {
  if (
    !only(x, [
      "id",
      "summary",
      "category",
      "context",
      "version",
      "image",
      "diagnostics",
    ])
  )
    return false;
  const c = x.context,
    img = x.image;
  return (
    typeof x.id === "string" &&
    /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(x.id) &&
    typeof x.summary === "string" &&
    x.summary.length > 0 &&
    x.summary.length <= 4000 &&
    x.summary === cleanSummary(x.summary) &&
    typeof x.version === "string" &&
    runtimeVersionPattern.test(x.version) &&
    categories.some((v) => v === x.category) &&
    only(c, ["page", "episode", "failed", "confirmed"]) &&
    pages.some((v) => v === c.page) &&
    (c.episode === undefined ||
      (typeof c.episode === "number" &&
        Number.isSafeInteger(c.episode) &&
        c.episode > 0)) &&
    (c.failed === undefined || typeof c.failed === "boolean") &&
    (c.confirmed === undefined || typeof c.confirmed === "boolean") &&
    (img === undefined ||
      (only(img, ["mimeType", "data"]) &&
        img.mimeType === "image/jpeg" &&
        typeof img.data === "string" &&
        img.data.length <= 4194304 &&
        img.data.length % 4 === 0 &&
        /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(img.data)))
  );
}
