// Pure calculations for the sales analysis dashboard (no UI). All money is THB.

export type Platform = "shopee" | "lazada" | "tiktok" | "facebook";
export const PLATFORMS: Platform[] = ["shopee", "lazada", "tiktok", "facebook"];
export const PLATFORM_LABEL: Record<Platform, string> = { shopee: "Shopee", lazada: "Lazada", tiktok: "TikTok", facebook: "Facebook" };
export const PLATFORM_COLOR: Record<Platform, string> = { shopee: "#ee4d2d", lazada: "#2b3a9f", tiktok: "#111111", facebook: "#1877f2" };

export interface Line {
  platform: Platform;
  shop: string;
  order_id: string;
  order_date: string;
  product: string;
  product_key: string;
  variant: string | null;
  qty: number;
  gross: number;
  net: number;
  status: "completed" | "cancelled" | "returned" | "pending";
}
export interface Ad {
  shop: string;
  report_date: string;
  campaign: string;
  spend: number;
  impressions: number;
  clicks: number;
  purchases: number;
  purchase_value: number;
}
export interface Settle {
  platform: Platform;
  shop: string;
  order_id: string;
  order_date: string | null;
  gross: number;
  discount: number;
  refund: number;
  revenue: number;
  fees_total: number;
  commission: number;
  affiliate: number;
  shipping: number;
  payout: number;
}

export const isSale = (l: Line) => l.status !== "cancelled" && l.status !== "returned";
export const baht = (n: number) => Math.round(n).toLocaleString("th-TH");
export const pct = (n: number, d = 0) => `${(n * 100).toFixed(d)}%`;
export const monthOf = (d: string) => d.slice(0, 7);
export const shiftMonth = (k: string, d: number) => {
  const [y, m] = k.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1 + d, 1));
  return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, "0")}`;
};
export const monthLabel = (k: string) => {
  const [y, m] = k.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("th-TH", { month: "short", year: "numeric", timeZone: "UTC" });
};
export const daysInMonth = (k: string) => {
  const [y, m] = k.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

export interface Summary {
  net: number;
  gross: number;
  lines: number;
  orders: number;
  units: number;
  cancelledLines: number;
  returnedLines: number;
  aov: number;
  cancelRate: number;
  returnRate: number;
}

export function summarize(lines: Line[]): Summary {
  const sale = lines.filter(isSale);
  const orders = new Set(sale.map((l) => `${l.platform}|${l.order_id}`)).size;
  const net = sale.reduce((a, l) => a + l.net, 0);
  const cancelled = lines.filter((l) => l.status === "cancelled").length;
  const returned = lines.filter((l) => l.status === "returned").length;
  return {
    net,
    gross: sale.reduce((a, l) => a + l.gross, 0),
    lines: lines.length,
    orders,
    units: sale.reduce((a, l) => a + l.qty, 0),
    cancelledLines: cancelled,
    returnedLines: returned,
    aov: orders > 0 ? net / orders : 0,
    cancelRate: lines.length ? cancelled / lines.length : 0,
    returnRate: lines.length ? returned / lines.length : 0,
  };
}

export function byDay(lines: Line[]): { date: string; total: number; [p: string]: number | string }[] {
  const m = new Map<string, Record<string, number>>();
  for (const l of lines.filter(isSale)) {
    const r = m.get(l.order_date) ?? {};
    r[l.platform] = (r[l.platform] ?? 0) + l.net;
    m.set(l.order_date, r);
  }
  return [...m.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, r]) => ({ date, total: Object.values(r).reduce((a, b) => a + b, 0), ...r }));
}

export function byMonth(lines: Line[]): { month: string; total: number; [p: string]: number | string }[] {
  const m = new Map<string, Record<string, number>>();
  for (const l of lines.filter(isSale)) {
    const k = monthOf(l.order_date);
    const r = m.get(k) ?? {};
    r[l.platform] = (r[l.platform] ?? 0) + l.net;
    m.set(k, r);
  }
  return [...m.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, r]) => ({ month, total: Object.values(r).reduce((a, b) => a + b, 0), ...r }));
}

export interface ProductRow {
  key: string;
  name: string;
  net: number;
  qty: number;
  orders: number;
  lines: number;
  cancelRate: number;
  returnRate: number;
  share: number;
  platforms: Partial<Record<Platform, number>>;
}

export function byProduct(lines: Line[]): ProductRow[] {
  const groups = new Map<string, Line[]>();
  for (const l of lines) groups.set(l.product_key, [...(groups.get(l.product_key) ?? []), l]);
  const total = lines.filter(isSale).reduce((a, l) => a + l.net, 0);
  const rows: ProductRow[] = [];
  for (const [key, ls] of groups) {
    const s = summarize(ls);
    const names = new Map<string, number>();
    ls.forEach((l) => names.set(l.product, (names.get(l.product) ?? 0) + 1));
    const name = [...names.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const platforms: Partial<Record<Platform, number>> = {};
    ls.filter(isSale).forEach((l) => (platforms[l.platform] = (platforms[l.platform] ?? 0) + l.net));
    rows.push({ key, name, net: s.net, qty: s.units, orders: s.orders, lines: s.lines, cancelRate: s.cancelRate, returnRate: s.returnRate, share: total > 0 ? s.net / total : 0, platforms });
  }
  return rows.sort((a, b) => b.net - a.net);
}

export function variantsOf(lines: Line[]): { variant: string; qty: number; net: number }[] {
  const m = new Map<string, { qty: number; net: number }>();
  for (const l of lines.filter(isSale)) {
    const v = (l.variant ?? "ไม่ระบุ").replace(/\s+/g, " ").trim() || "ไม่ระบุ";
    const r = m.get(v) ?? { qty: 0, net: 0 };
    r.qty += l.qty;
    r.net += l.net;
    m.set(v, r);
  }
  return [...m.entries()].map(([variant, r]) => ({ variant, ...r })).sort((a, b) => b.qty - a.qty);
}

export interface CampaignRow {
  campaign: string;
  spend: number;
  impressions: number;
  clicks: number;
  purchases: number;
  value: number;
  roas: number;
  cpa: number;
  ctr: number;
  cpc: number;
  days: number;
}

export function byCampaign(ads: Ad[]): CampaignRow[] {
  const m = new Map<string, { a: Ad[] }>();
  for (const a of ads) m.set(a.campaign, { a: [...(m.get(a.campaign)?.a ?? []), a] });
  const rows: CampaignRow[] = [];
  for (const [campaign, { a }] of m) {
    const spend = a.reduce((x, r) => x + r.spend, 0);
    const impressions = a.reduce((x, r) => x + r.impressions, 0);
    const clicks = a.reduce((x, r) => x + r.clicks, 0);
    const purchases = a.reduce((x, r) => x + r.purchases, 0);
    const value = a.reduce((x, r) => x + r.purchase_value, 0);
    rows.push({
      campaign, spend, impressions, clicks, purchases, value,
      roas: spend > 0 ? value / spend : 0, cpa: purchases > 0 ? spend / purchases : 0,
      ctr: impressions > 0 ? clicks / impressions : 0, cpc: clicks > 0 ? spend / clicks : 0, days: new Set(a.map((r) => r.report_date)).size,
    });
  }
  return rows.sort((a, b) => b.spend - a.spend);
}

export function adsByDay(ads: Ad[]): { date: string; spend: number; value: number }[] {
  const m = new Map<string, { spend: number; value: number }>();
  for (const a of ads) {
    const r = m.get(a.report_date) ?? { spend: 0, value: 0 };
    r.spend += a.spend;
    r.value += a.purchase_value;
    m.set(a.report_date, r);
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, r]) => ({ date, ...r }));
}

export interface SettleSummary {
  orders: number;
  gross: number;
  discount: number;
  refund: number;
  revenue: number;
  fees: number;
  commission: number;
  affiliate: number;
  shipping: number;
  payout: number;
  feeRate: number;
  refundRate: number;
}
export function summarizeSettle(s: Settle[]): SettleSummary {
  const sum = (f: (x: Settle) => number) => s.reduce((a, x) => a + f(x), 0);
  const revenue = sum((x) => x.revenue);
  const gross = sum((x) => x.gross);
  return {
    orders: s.length, gross, discount: sum((x) => x.discount), refund: sum((x) => x.refund), revenue,
    fees: sum((x) => x.fees_total), commission: sum((x) => x.commission), affiliate: sum((x) => x.affiliate), shipping: sum((x) => x.shipping), payout: sum((x) => x.payout),
    feeRate: revenue > 0 ? -sum((x) => x.fees_total) / revenue : 0, refundRate: gross > 0 ? -sum((x) => x.refund) / gross : 0,
  };
}

export function byWeekday(lines: Line[]): { day: string; net: number; orders: number }[] {
  const names = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
  const acc = names.map((day) => ({ day, net: 0, ids: new Set<string>(), dates: new Set<string>() }));
  for (const l of lines.filter(isSale)) {
    const d = new Date(`${l.order_date}T00:00:00Z`).getUTCDay();
    acc[d].net += l.net;
    acc[d].ids.add(`${l.platform}|${l.order_id}`);
    acc[d].dates.add(l.order_date);
  }
  // average per calendar day of that weekday, so months with 5 Fridays are not inflated
  return acc.map((a) => ({ day: a.day, net: a.dates.size ? a.net / a.dates.size : 0, orders: a.dates.size ? a.ids.size / a.dates.size : 0 }));
}

export interface Insight {
  tone: "good" | "warn" | "bad" | "info";
  title: string;
  body: string;
}

export interface InsightInput {
  month: string | "all";
  isCurrentMonth: boolean;
  elapsedDays: number;
  lines: Line[];
  prevLines: Line[];
  ads: Ad[];
  settle: Settle[];
  targets: Partial<Record<Platform, number>>; // monthly target per platform (already summed for the shop filter)
}

export function buildInsights(x: InsightInput): Insight[] {
  const out: Insight[] = [];
  const s = summarize(x.lines);
  if (s.lines === 0) return [{ tone: "info", title: "ยังไม่มีข้อมูลในช่วงที่เลือก", body: "นำเข้าไฟล์คำสั่งซื้อก่อน หรือเปลี่ยนเดือน/ร้านที่เลือก" }];

  // 1) Channel vs target
  if (x.month !== "all") {
    const dim = daysInMonth(x.month);
    for (const p of PLATFORMS) {
      const t = x.targets[p] ?? 0;
      if (t <= 0) continue;
      const actual = summarize(x.lines.filter((l) => l.platform === p)).net;
      const elapsed = x.isCurrentMonth ? Math.max(1, x.elapsedDays) : dim;
      const projected = (actual / elapsed) * dim;
      const remaining = dim - elapsed;
      if (x.isCurrentMonth && remaining > 0) {
        const need = Math.max(0, t - actual) / remaining;
        const pace = actual / elapsed;
        if (projected >= t) out.push({ tone: "good", title: `${PLATFORM_LABEL[p]}: คาดว่าถึงเป้า`, body: `ยอดสะสม ${baht(actual)} จากเป้า ${baht(t)} (${pct(actual / t)}) ความเร็วตอนนี้ ${baht(pace)}/วัน คาดสิ้นเดือน ${baht(projected)} รักษาจังหวะนี้ไว้` });
        else out.push({
          tone: projected >= t * 0.9 ? "warn" : "bad",
          title: `${PLATFORM_LABEL[p]}: คาดว่า${projected >= t * 0.9 ? "เฉียดเป้า" : "ไม่ถึงเป้า"}`,
          body: `ยอดสะสม ${baht(actual)} จากเป้า ${baht(t)} (${pct(actual / t)}) คาดสิ้นเดือน ${baht(projected)} ขาดอีก ${baht(t - projected)} ต้องขายให้ได้วันละ ${baht(need)} ใน ${remaining} วันที่เหลือ (ตอนนี้ ${baht(pace)}/วัน เพิ่มขึ้น ${pace > 0 ? pct(need / pace - 1) : "-"})`,
        });
      } else if (!x.isCurrentMonth) {
        out.push({ tone: actual >= t ? "good" : actual >= t * 0.9 ? "warn" : "bad", title: `${PLATFORM_LABEL[p]}: ${actual >= t ? "ถึงเป้า" : "ไม่ถึงเป้า"}`, body: `ยอด ${baht(actual)} จากเป้า ${baht(t)} (${pct(actual / t)})` });
      }
    }
  }

  // 2) Product concentration
  const prods = byProduct(x.lines);
  if (prods.length >= 3) {
    const top3 = prods.slice(0, 3).reduce((a, p) => a + p.share, 0);
    if (top3 >= 0.6) out.push({ tone: "warn", title: "ยอดกระจุกอยู่กับสินค้าไม่กี่รุ่น", body: `3 รุ่นแรก (${prods.slice(0, 3).map((p) => p.key).join(", ")}) คิดเป็น ${pct(top3)} ของยอดขาย ถ้ารุ่นเหล่านี้ของขาดหรือคนเริ่มเบื่อ ยอดจะตกแรง ควรดันรุ่นอันดับ 4–8 ให้ขึ้นมาเสริมและสต็อกรุ่นหลักให้พอ` });
    else out.push({ tone: "good", title: "ยอดกระจายหลายรุ่นดี", body: `3 รุ่นแรกคิดเป็น ${pct(top3)} ของยอด ไม่พึ่งรุ่นเดียวมากเกินไป` });
  }

  // 3) High cancel / return products
  const risky = prods.filter((p) => p.lines >= 10 && p.cancelRate + p.returnRate >= 0.15).slice(0, 3);
  for (const p of risky) out.push({ tone: "bad", title: `${p.key}: ยกเลิก/คืนสูง`, body: `ยกเลิก ${pct(p.cancelRate)} คืน ${pct(p.returnRate)} จาก ${p.lines} รายการ ตรวจสาเหตุ (ไซส์ไม่ตรง รูปไม่ตรงปก ส่งช้า) แล้วแก้คำอธิบายหรือตารางไซส์` });

  // 4) Trend vs previous month (products)
  if (x.prevLines.length > 0) {
    const prev = new Map(byProduct(x.prevLines).map((p) => [p.key, p]));
    const drops = prods
      .map((p) => ({ p, pr: prev.get(p.key) }))
      .filter((r) => r.pr && r.pr.lines >= 10 && r.pr.net > 0 && r.p.net < r.pr.net * 0.6)
      .slice(0, 3);
    for (const { p, pr } of drops) out.push({ tone: "warn", title: `${p.key}: ยอดตกจากเดือนก่อน`, body: `จาก ${baht(pr!.net)} เหลือ ${baht(p.net)} (${pct(p.net / pr!.net - 1)}) ดูว่าสต็อกไซส์หลักหมดไหม ราคาหรือโปรเปลี่ยนไหม หรือคู่แข่งลดราคา` });
    const rises = prods
      .map((p) => ({ p, pr: prev.get(p.key) }))
      .filter((r) => r.pr && r.pr.lines >= 10 && r.p.net > r.pr.net * 1.5)
      .slice(0, 2);
    for (const { p, pr } of rises) out.push({ tone: "good", title: `${p.key}: ยอดกำลังโต`, body: `จาก ${baht(pr!.net)} เป็น ${baht(p.net)} (+${pct(p.net / pr!.net - 1)}) เหมาะกับการเพิ่มงบโฆษณาและสต็อก` });
  }

  // 5) Ads
  if (x.ads.length > 0) {
    const camps = byCampaign(x.ads);
    const spend = camps.reduce((a, c) => a + c.spend, 0);
    const value = camps.reduce((a, c) => a + c.value, 0);
    const roas = spend > 0 ? value / spend : 0;
    out.push({ tone: roas >= 2 ? "good" : roas >= 1 ? "warn" : "bad", title: `โฆษณา Facebook: ROAS รวม ${roas.toFixed(2)}`, body: `ใช้จ่าย ${baht(spend)} ได้มูลค่าซื้อ ${baht(value)} ${roas < 1 ? "ขาดทุนก่อนหักต้นทุนสินค้า ต้องรีบลดแคมเปญที่ไม่คุ้ม" : roas < 2 ? "ยังไม่เหลือพอหักต้นทุนสินค้า/ค่าธรรมเนียม ควรตัดแคมเปญแย่และย้ายงบไปแคมเปญที่ ROAS สูง" : "อยู่ในเกณฑ์ดี"}` });
    const bad = camps.filter((c) => c.spend >= spend * 0.03 && c.roas < 1).slice(0, 4);
    for (const c of bad) out.push({ tone: "bad", title: `ลดงบ/ปิด: ${c.campaign.slice(0, 40)}`, body: `ใช้ ${baht(c.spend)} ได้ ROAS ${c.roas.toFixed(2)} (ซื้อ ${c.purchases.toFixed(0)} ครั้ง, ต้นทุนต่อซื้อ ${baht(c.cpa)}) ปรับครีเอทีฟ/กลุ่มเป้าหมาย หรือหยุดและย้ายงบ` });
    const best = camps.filter((c) => c.spend >= spend * 0.02 && c.roas >= 3).slice(0, 3);
    for (const c of best) out.push({ tone: "good", title: `เพิ่มงบ: ${c.campaign.slice(0, 40)}`, body: `ROAS ${c.roas.toFixed(2)} ใช้เพียง ${baht(c.spend)} ค่อยๆ เพิ่มงบครั้งละไม่เกิน 20–30% และดู ROAS ว่าไม่ตก` });
  }

  // 6) Platform fees (TikTok settlement)
  if (x.settle.length > 0) {
    const f = summarizeSettle(x.settle);
    out.push({ tone: f.feeRate > 0.3 ? "bad" : f.feeRate > 0.2 ? "warn" : "info", title: `TikTok: ค่าธรรมเนียมรวม ${pct(f.feeRate, 1)} ของรายได้`, body: `คอมมิชชั่น ${baht(-f.commission)}, แอฟฟิลิเอต ${baht(-f.affiliate)}, ค่าส่ง ${baht(-f.shipping)} เงินเข้าจริง ${baht(f.payout)} จากรายได้ ${baht(f.revenue)} เงินคืน/ยกเลิก ${pct(f.refundRate, 1)} ของยอดก่อนลด ตรวจว่าโปรแกรมที่เข้าร่วม (แฟลชเซล แบรนด์ดัง) คุ้มค่าธรรมเนียมหรือไม่` });
  }

  // 7) Weekday pattern
  const wd = byWeekday(x.lines);
  const days = wd.filter((d) => d.net > 0);
  if (days.length >= 5) {
    const best = [...days].sort((a, b) => b.net - a.net)[0];
    const worst = [...days].sort((a, b) => a.net - b.net)[0];
    out.push({ tone: "info", title: `วัน${best.day} ขายดีสุด, วัน${worst.day} ขายต่ำสุด`, body: `เฉลี่ยต่อวัน ${baht(best.net)} เทียบ ${baht(worst.net)} ลงคอนเทนต์/โปรโมชั่นและเพิ่มงบแอดในวันที่ขายดี และทำแฟลชเซลเสริมในวันที่ขายต่ำ` });
  }

  const rank: Record<Insight["tone"], number> = { bad: 0, warn: 1, good: 2, info: 3 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}
