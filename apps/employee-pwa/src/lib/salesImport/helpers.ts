import type { OrderStatus } from "./types";

export const num = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const n = Number(String(v).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
};

export const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).replace(/ /g, " ").trim());

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, "0");

// Accepts: Date, Excel serial, "2026-08-06 12:18", "2026/11/30", "13/12/2026 15:04:04", "30 Nov 2026 22:00".
export function toDate(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = str(v);
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(+m[1])}`;
  return null;
}

const TYPE_WORDS = new Set([
  "mid", "wide", "slim", "straight", "flare", "skinny", "boot", "loose", "jogger", "skort", "set", "leggings", "legging", "shorts",
  "blouse", "polo", "shirt", "tee", "cargo", "baggy", "tapered", "crop", "bootcut",
]);
const SKIP_WORDS = new Set(["issa", "apparel", "fasonaf", "active", "new", "hot", "sale", "sport"]);

// Groups the long marketplace titles into one product (model): first Latin word that is not the brand, plus the
// following word when it is a cut/type word. "รุ่นขายดี!! ~Pocky mid ~กางเกง..." -> "pocky mid".
export function productKey(name: string): string {
  const words = name.match(/[A-Za-z][A-Za-z'-]{2,}/g) ?? [];
  let i = 0;
  while (i < words.length && SKIP_WORDS.has(words[i].toLowerCase()) && !(words[i].toLowerCase() === "sport" && i > 0)) i++;
  if (i >= words.length) return str(name).slice(0, 30).toLowerCase() || "unknown";
  const first = words[i].toLowerCase();
  const next = words[i + 1]?.toLowerCase();
  if (next && TYPE_WORDS.has(next)) return `${first} ${next}`;
  if (first === "fitty" || first === "slender" || first === "yoga") return next && SKIP_WORDS.has(next) ? `${first} ${next}` : first;
  return first;
}

export const statusOf = (s: string): OrderStatus => {
  const t = s.toLowerCase();
  if (/ยกเลิก|cancel/.test(t)) return "cancelled";
  if (/คืน|return/.test(t)) return "returned";
  if (/สำเร็จ|เสร็จสมบูรณ์|complete|delivered|confirmed|shipped|จัดส่งแล้ว|จัดส่งสำเร็จ/.test(t)) return "completed";
  return "pending";
};
