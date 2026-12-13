"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line as RLine, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { createClient } from "@/lib/supabase/client";
import { SHOPS } from "../shops";
import { UploadPanel } from "./UploadPanel";
import {
  PLATFORMS, PLATFORM_COLOR, PLATFORM_LABEL, adsByDay, baht, buildInsights, byCampaign, byDay, byMonth, byProduct, byWeekday, daysInMonth, monthLabel,
  monthOf, pct, shiftMonth, summarize, summarizeSettle, variantsOf, type Ad, type Line, type Platform, type Settle,
} from "./analysis";

interface TargetRow { shop: string; channel: string; month: string; target_amount: number }
interface AiInsight { id: string; month: string; title: string; body: string; created_at: string }

const TABS = [
  { k: "overview", label: "ภาพรวม" },
  { k: "products", label: "สินค้า" },
  { k: "ads", label: "โฆษณา" },
  { k: "fees", label: "ค่าธรรมเนียม" },
  { k: "insights", label: "ข้อคิด & คำแนะนำ" },
  { k: "import", label: "นำเข้าไฟล์" },
] as const;
type Tab = (typeof TABS)[number]["k"];

const CHANNEL_TO_PLATFORM: Record<string, Platform> = { Shopee: "shopee", Lazada: "lazada", TikTok: "tiktok", Facebook: "facebook" };
const TONE: Record<string, string> = {
  good: "border-green-300 bg-green-50 text-green-900",
  warn: "border-amber-300 bg-amber-50 text-amber-900",
  bad: "border-red-300 bg-red-50 text-red-900",
  info: "border-outline-variant bg-white text-on-surface",
};
const TONE_ICON: Record<string, string> = { good: "check_circle", warn: "warning", bad: "error", info: "lightbulb" };

async function fetchAll<T>(supabase: ReturnType<typeof createClient>, table: string, select: string, orgId: string, orderCol: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select(select).eq("org_id", orgId).order(orderCol).order("id").range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as unknown as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-xl border border-outline-variant bg-white p-4 shadow-sm">
      <p className="text-xs text-on-surface-variant">{label}</p>
      <p className={clsx("mt-1 text-xl font-bold", tone === "good" && "text-green-700", tone === "bad" && "text-red-700")}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-on-surface-variant">{sub}</p>}
    </div>
  );
}

const th = "whitespace-nowrap px-3 py-2.5 text-left text-xs font-bold text-on-surface-variant";
const td = "whitespace-nowrap px-3 py-2.5 text-sm";
const tdr = `${td} text-right`;

export function AnalysisClient({ orgId, today }: { orgId: string; today: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [lines, setLines] = useState<Line[]>([]);
  const [ads, setAds] = useState<Ad[]>([]);
  const [settle, setSettle] = useState<Settle[]>([]);
  const [targets, setTargets] = useState<TargetRow[]>([]);
  const [aiRows, setAiRows] = useState<AiInsight[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [monthSel, setMonth] = useState<string>("");
  const [shop, setShop] = useState<string>("all");
  const [platform, setPlatform] = useState<"all" | Platform>("all");
  const [selKey, setSelKey] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [onlyBadAds, setOnlyBadAds] = useState(false);

  const load = useCallback(async () => {
    try {
      const [l, a, s, t, ai] = await Promise.all([
        fetchAll<Line>(supabase, "sales_order_lines", "id, platform, shop, order_id, order_date, product, product_key, variant, qty, gross, net, status", orgId, "order_date"),
        fetchAll<Ad>(supabase, "ad_daily", "id, shop, report_date, campaign, spend, impressions, clicks, purchases, purchase_value", orgId, "report_date"),
        fetchAll<Settle>(supabase, "order_settlements", "id, platform, shop, order_id, order_date, gross, discount, refund, revenue, fees_total, commission, affiliate, shipping, payout", orgId, "order_date"),
        supabase.from("sales_targets").select("shop, channel, month, target_amount").eq("org_id", orgId).order("month", { ascending: false }),
        supabase.from("sales_ai_insights").select("id, month, title, body, created_at").eq("org_id", orgId).order("created_at", { ascending: false }).limit(50),
      ]);
      const num = (v: unknown) => Number(v) || 0;
      setLines(l.map((x) => ({ ...x, qty: num(x.qty), gross: num(x.gross), net: num(x.net) })));
      setAds(a.map((x) => ({ ...x, spend: num(x.spend), impressions: num(x.impressions), clicks: num(x.clicks), purchases: num(x.purchases), purchase_value: num(x.purchase_value) })));
      setSettle(s.map((x) => ({ ...x, gross: num(x.gross), discount: num(x.discount), refund: num(x.refund), revenue: num(x.revenue), fees_total: num(x.fees_total), commission: num(x.commission), affiliate: num(x.affiliate), shipping: num(x.shipping), payout: num(x.payout) })));
      setTargets(((t.data ?? []) as TargetRow[]).map((x) => ({ ...x, month: String(x.month).slice(0, 7), target_amount: num(x.target_amount) })));
      setAiRows((ai.data ?? []) as AiInsight[]);
      setError(null);
    } catch (e) {
      setError(e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "โหลดข้อมูลไม่สำเร็จ");
    }
    setLoaded(true);
  }, [supabase, orgId]);

  useEffect(() => {
    // initial fetch from the database (state is set after the awaits)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const months = useMemo(() => {
    const s = new Set<string>();
    lines.forEach((l) => s.add(monthOf(l.order_date)));
    ads.forEach((a) => s.add(monthOf(a.report_date)));
    settle.forEach((x) => x.order_date && s.add(monthOf(x.order_date)));
    return [...s].sort().reverse();
  }, [lines, ads, settle]);

  const month = monthSel || months[0] || "";

  const inScope = useCallback(
    <T extends { shop: string }>(rows: T[], dateOf: (r: T) => string | null, m: string) =>
      rows.filter((r) => (shop === "all" || r.shop === shop) && (m === "all" || (dateOf(r) ?? "").startsWith(m))),
    [shop]
  );

  const fLines = useMemo(() => inScope(lines, (l) => l.order_date, month || "all").filter((l) => platform === "all" || l.platform === platform), [lines, inScope, month, platform]);
  const prevLines = useMemo(
    () => (month && month !== "all" ? inScope(lines, (l) => l.order_date, shiftMonth(month, -1)).filter((l) => platform === "all" || l.platform === platform) : []),
    [lines, inScope, month, platform]
  );
  const fAds = useMemo(() => inScope(ads, (a) => a.report_date, month || "all"), [ads, inScope, month]);
  const fSettle = useMemo(() => inScope(settle, (s) => s.order_date, month || "all"), [settle, inScope, month]);

  const isCurrent = month === today.slice(0, 7);
  const elapsed = month && month !== "all" ? (isCurrent ? Number(today.slice(8, 10)) : daysInMonth(month)) : 0;

  // monthly targets per platform (latest target set on or before the month, per shop + channel), summed for the shop filter
  const targetByPlatform = useMemo(() => {
    const out: Partial<Record<Platform, number>> = {};
    if (!month || month === "all") return out;
    const seen = new Set<string>();
    for (const t of targets) {
      if (t.month > month) continue;
      const k = `${t.shop}|${t.channel}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (shop !== "all" && t.shop !== shop) continue;
      const p = CHANNEL_TO_PLATFORM[t.channel];
      if (p) out[p] = (out[p] ?? 0) + t.target_amount;
    }
    return out;
  }, [targets, month, shop]);

  const sum = useMemo(() => summarize(fLines), [fLines]);
  const prevSum = useMemo(() => summarize(prevLines), [prevLines]);
  const adTotals = useMemo(() => {
    const spend = fAds.reduce((a, x) => a + x.spend, 0);
    const value = fAds.reduce((a, x) => a + x.purchase_value, 0);
    return { spend, value, roas: spend > 0 ? value / spend : 0 };
  }, [fAds]);
  const insights = useMemo(
    () => buildInsights({ month: (month || "all") as string, isCurrentMonth: isCurrent, elapsedDays: elapsed, lines: fLines, prevLines, ads: fAds, settle: fSettle.filter((s) => platform === "all" || s.platform === platform), targets: targetByPlatform }),
    [month, isCurrent, elapsed, fLines, prevLines, fAds, fSettle, platform, targetByPlatform]
  );

  const products = useMemo(() => byProduct(fLines), [fLines]);
  const selProduct = products.find((p) => p.key === selKey) ?? null;
  const selLines = useMemo(() => (selKey ? fLines.filter((l) => l.product_key === selKey) : []), [fLines, selKey]);

  if (!loaded) return <p className="p-8 text-sm text-on-surface-variant">กำลังโหลดข้อมูล...</p>;

  const hasData = lines.length + ads.length + settle.length > 0;
  const chartDays = byDay(fLines);
  const chartMonths = byMonth(fLines);
  const showMonths = month === "all";

  const Filters = (
    <div className="flex flex-wrap items-center gap-2">
      <select value={month} onChange={(e) => setMonth(e.target.value)} className="h-10 rounded-lg border border-outline-variant bg-white px-3 text-sm">
        <option value="all">ทุกเดือน</option>
        {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
      </select>
      <select value={shop} onChange={(e) => setShop(e.target.value)} className="h-10 rounded-lg border border-outline-variant bg-white px-3 text-sm">
        <option value="all">ทุกร้าน</option>
        {SHOPS.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
      </select>
      <select value={platform} onChange={(e) => setPlatform(e.target.value as "all" | Platform)} className="h-10 rounded-lg border border-outline-variant bg-white px-3 text-sm">
        <option value="all">ทุกช่องทาง</option>
        {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
      </select>
    </div>
  );

  return (
    <div className="space-y-5 p-4 md:p-8">
      {error && <p className="rounded-xl bg-error-container p-3 text-sm text-on-error-container">โหลดข้อมูลไม่สำเร็จ: {error}</p>}

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.k} onClick={() => setTab(t.k)} className={clsx("rounded-full px-4 py-2 text-sm font-bold", tab === t.k ? "bg-primary text-white" : "border border-outline-variant bg-white text-on-surface-variant")}>
            {t.label}
          </button>
        ))}
      </div>

      {tab !== "import" && Filters}

      {!hasData && tab !== "import" && (
        <div className="rounded-xl border border-outline-variant bg-white p-8 text-center">
          <p className="font-bold">ยังไม่มีข้อมูล</p>
          <p className="mt-1 text-sm text-on-surface-variant">ไปที่แท็บ “นำเข้าไฟล์” แล้วอัปโหลดไฟล์คำสั่งซื้อ / แอด Facebook ก่อน</p>
          <button onClick={() => setTab("import")} className="mt-4 h-10 rounded-lg bg-primary px-5 text-sm font-bold text-white">ไปนำเข้าไฟล์</button>
        </div>
      )}

      {tab === "overview" && hasData && (
        <>
          <div className="grid gap-3 md:grid-cols-4">
            <Kpi label="ยอดขายสุทธิ (ไม่รวมยกเลิก/คืน)" value={baht(sum.net)} sub={prevSum.net > 0 ? `เดือนก่อน ${baht(prevSum.net)} (${pct(sum.net / prevSum.net - 1)})` : undefined} />
            <Kpi label="ออเดอร์ / ชิ้น" value={`${sum.orders.toLocaleString("th-TH")} / ${sum.units.toLocaleString("th-TH")}`} sub={`เฉลี่ยต่อออเดอร์ ${baht(sum.aov)}`} />
            <Kpi label="ยกเลิก / คืน (ตามรายการ)" value={`${pct(sum.cancelRate, 1)} / ${pct(sum.returnRate, 1)}`} tone={sum.cancelRate + sum.returnRate > 0.15 ? "bad" : undefined} />
            <Kpi label="โฆษณา FB: ค่าใช้จ่าย / ROAS" value={fAds.length ? `${baht(adTotals.spend)} / ${adTotals.roas.toFixed(2)}` : "-"} tone={fAds.length ? (adTotals.roas >= 2 ? "good" : adTotals.roas < 1 ? "bad" : undefined) : undefined} />
          </div>

          <div className="rounded-xl border border-outline-variant bg-white p-4 shadow-sm">
            <h3 className="mb-3 font-bold">{showMonths ? "ยอดขายรายเดือน แยกช่องทาง" : "ยอดขายรายวัน แยกช่องทาง"}</h3>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={(showMonths ? chartMonths : chartDays) as Record<string, string | number>[]}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey={showMonths ? "month" : "date"} tickFormatter={(v: string) => (showMonths ? monthLabel(v) : v.slice(8))} fontSize={11} />
                  <YAxis fontSize={11} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                  <Tooltip formatter={(v) => baht(Number(v))} labelFormatter={(l) => String(l)} />
                  <Legend />
                  {PLATFORMS.map((p) => <Bar key={p} dataKey={p} name={PLATFORM_LABEL[p]} stackId="a" fill={PLATFORM_COLOR[p]} />)}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-outline-variant bg-white shadow-sm">
            <h3 className="px-4 pt-4 font-bold">แยกตามช่องทาง{month !== "all" ? " เทียบเป้า" : ""}</h3>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-outline-variant bg-surface-container">
                    {["ช่องทาง", "ยอดขาย", "ออเดอร์", "ชิ้น", "ต่อออเดอร์", "ยกเลิก", "เป้า", "% เป้า", "คาดสิ้นเดือน"].map((h, i) => <th key={h} className={clsx(th, i > 0 && "text-right")}>{h}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {PLATFORMS.map((p) => {
                    const ls = fLines.filter((l) => l.platform === p);
                    if (ls.length === 0) return null;
                    const s = summarize(ls);
                    const t = targetByPlatform[p] ?? 0;
                    const dim = month !== "all" ? daysInMonth(month) : 0;
                    const proj = month !== "all" && isCurrent && elapsed > 0 ? (s.net / elapsed) * dim : s.net;
                    return (
                      <tr key={p}>
                        <td className={td}><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: PLATFORM_COLOR[p] }} />{PLATFORM_LABEL[p]}</td>
                        <td className={tdr}>{baht(s.net)}</td>
                        <td className={tdr}>{s.orders.toLocaleString("th-TH")}</td>
                        <td className={tdr}>{s.units.toLocaleString("th-TH")}</td>
                        <td className={tdr}>{baht(s.aov)}</td>
                        <td className={tdr}>{pct(s.cancelRate, 1)}</td>
                        <td className={tdr}>{t > 0 ? baht(t) : "-"}</td>
                        <td className={clsx(tdr, t > 0 && (s.net / t >= 1 ? "text-green-700" : "text-red-700"))}>{t > 0 ? pct(s.net / t) : "-"}</td>
                        <td className={clsx(tdr, t > 0 && month !== "all" && (proj >= t ? "text-green-700" : proj >= t * 0.9 ? "text-amber-700" : "text-red-700"))}>{month !== "all" ? baht(proj) : "-"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-outline-variant bg-white p-4 shadow-sm">
              <h3 className="mb-3 font-bold">ยอดเฉลี่ยต่อวัน แยกตามวันในสัปดาห์</h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={byWeekday(fLines)}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="day" fontSize={12} />
                    <YAxis fontSize={11} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                    <Tooltip formatter={(v) => baht(Number(v))} />
                    <Bar dataKey="net" name="ยอดเฉลี่ย/วัน" fill="#c64a37" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="rounded-xl border border-outline-variant bg-white p-4 shadow-sm">
              <h3 className="mb-3 font-bold">สินค้าขายดี 5 อันดับ</h3>
              <ol className="space-y-2 text-sm">
                {products.slice(0, 5).map((p, i) => (
                  <li key={p.key} className="flex items-center justify-between gap-2">
                    <span className="truncate"><b>{i + 1}.</b> {p.key}</span>
                    <span className="whitespace-nowrap text-on-surface-variant">{baht(p.net)} · {pct(p.share)}</span>
                  </li>
                ))}
              </ol>
              <button onClick={() => setTab("products")} className="mt-3 text-sm font-semibold text-primary">ดูสินค้าทั้งหมด →</button>
            </div>
          </div>
        </>
      )}

      {tab === "products" && hasData && (
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="overflow-hidden rounded-xl border border-outline-variant bg-white shadow-sm lg:col-span-3">
            <div className="flex items-center justify-between gap-2 p-4">
              <h3 className="font-bold">สินค้า ({products.length} รุ่น)</h3>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ค้นหารุ่น" className="h-9 w-40 rounded-lg border border-outline-variant px-3 text-sm" />
            </div>
            <div className="max-h-[640px] overflow-auto">
              <table className="w-full border-collapse">
                <thead className="sticky top-0 bg-surface-container">
                  <tr>{["รุ่น", "ยอดขาย", "ชิ้น", "สัดส่วน", "ยกเลิก+คืน"].map((h, i) => <th key={h} className={clsx(th, i > 0 && "text-right")}>{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {products.filter((p) => !search || p.key.includes(search.toLowerCase()) || p.name.toLowerCase().includes(search.toLowerCase())).slice(0, 200).map((p) => (
                    <tr key={p.key} onClick={() => setSelKey(p.key)} className={clsx("cursor-pointer hover:bg-surface-container", selKey === p.key && "bg-primary-container/10")}>
                      <td className={td}>{p.key}</td>
                      <td className={tdr}>{baht(p.net)}</td>
                      <td className={tdr}>{p.qty.toLocaleString("th-TH")}</td>
                      <td className={tdr}>{pct(p.share, 1)}</td>
                      <td className={clsx(tdr, p.lines >= 10 && p.cancelRate + p.returnRate >= 0.15 && "font-bold text-red-700")}>{pct(p.cancelRate + p.returnRate, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="space-y-4 lg:col-span-2">
            {!selProduct && <div className="rounded-xl border border-outline-variant bg-white p-6 text-sm text-on-surface-variant">กดเลือกรุ่นในตารางเพื่อดูรายละเอียด สี/ไซส์ที่ขายดี และแนวโน้มรายวัน</div>}
            {selProduct && (
              <>
                <div className="rounded-xl border border-outline-variant bg-white p-4 shadow-sm">
                  <h3 className="font-bold">{selProduct.key}</h3>
                  <p className="mt-1 line-clamp-2 text-xs text-on-surface-variant">{selProduct.name}</p>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                    <div><p className="text-on-surface-variant">ยอดขาย</p><p className="font-bold">{baht(selProduct.net)}</p></div>
                    <div><p className="text-on-surface-variant">ชิ้น / ออเดอร์</p><p className="font-bold">{selProduct.qty} / {selProduct.orders}</p></div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    {PLATFORMS.filter((p) => selProduct.platforms[p]).map((p) => <span key={p} className="rounded-full border border-outline-variant px-2.5 py-1"><b style={{ color: PLATFORM_COLOR[p] }}>{PLATFORM_LABEL[p]}</b> {baht(selProduct.platforms[p] ?? 0)}</span>)}
                  </div>
                </div>
                <div className="rounded-xl border border-outline-variant bg-white p-4 shadow-sm">
                  <h4 className="mb-2 text-sm font-bold">สี/ไซส์ที่ขายดี (ตามจำนวนชิ้น)</h4>
                  <ul className="space-y-1.5 text-sm">
                    {variantsOf(selLines).slice(0, 10).map((v) => (
                      <li key={v.variant} className="flex items-center justify-between gap-2"><span className="truncate">{v.variant}</span><span className="whitespace-nowrap text-on-surface-variant">{v.qty} ชิ้น · {baht(v.net)}</span></li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-xl border border-outline-variant bg-white p-4 shadow-sm">
                  <h4 className="mb-2 text-sm font-bold">ยอดรายวัน</h4>
                  <div className="h-44">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={byDay(selLines)}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="date" tickFormatter={(v: string) => v.slice(5)} fontSize={10} />
                        <YAxis fontSize={10} />
                        <Tooltip formatter={(v) => baht(Number(v))} />
                        <RLine type="monotone" dataKey="total" stroke="#c64a37" dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === "ads" && hasData && (
        <>
          {fAds.length === 0 ? (
            <div className="rounded-xl border border-outline-variant bg-white p-6 text-sm text-on-surface-variant">ยังไม่มีข้อมูลแอดในช่วง/ร้านที่เลือก นำเข้าไฟล์ผลโฆษณา Facebook ที่แท็บ “นำเข้าไฟล์”</div>
          ) : (
            <>
              <div className="grid gap-3 md:grid-cols-4">
                <Kpi label="ค่าโฆษณารวม" value={baht(adTotals.spend)} />
                <Kpi label="มูลค่าการซื้อจากแอด" value={baht(adTotals.value)} />
                <Kpi label="ROAS รวม" value={adTotals.roas.toFixed(2)} tone={adTotals.roas >= 2 ? "good" : adTotals.roas < 1 ? "bad" : undefined} sub="ต่ำกว่า 1 = ขาดทุนก่อนต้นทุนสินค้า" />
                <Kpi label="ซื้อ / ต้นทุนต่อซื้อ" value={`${fAds.reduce((a, x) => a + x.purchases, 0).toFixed(0)} / ${baht(fAds.reduce((a, x) => a + x.purchases, 0) > 0 ? adTotals.spend / fAds.reduce((a, x) => a + x.purchases, 0) : 0)}`} />
              </div>
              <div className="rounded-xl border border-outline-variant bg-white p-4 shadow-sm">
                <h3 className="mb-3 font-bold">ค่าโฆษณา เทียบมูลค่าการซื้อ รายวัน</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={adsByDay(fAds)}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="date" tickFormatter={(v: string) => v.slice(5)} fontSize={11} />
                      <YAxis fontSize={11} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                      <Tooltip formatter={(v) => baht(Number(v))} />
                      <Legend />
                      <Bar dataKey="spend" name="ค่าโฆษณา" fill="#9aa0a6" />
                      <RLine type="monotone" dataKey="value" name="มูลค่าการซื้อ" stroke="#1877f2" dot={false} strokeWidth={2} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="overflow-hidden rounded-xl border border-outline-variant bg-white shadow-sm">
                <div className="flex items-center justify-between p-4">
                  <h3 className="font-bold">แคมเปญ</h3>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyBadAds} onChange={(e) => setOnlyBadAds(e.target.checked)} /> เฉพาะ ROAS ต่ำกว่า 1</label>
                </div>
                <div className="max-h-[560px] overflow-auto">
                  <table className="w-full border-collapse">
                    <thead className="sticky top-0 bg-surface-container">
                      <tr>{["แคมเปญ", "ค่าโฆษณา", "ซื้อ", "ต้นทุน/ซื้อ", "มูลค่าซื้อ", "ROAS", "CTR", "CPC"].map((h, i) => <th key={h} className={clsx(th, i > 0 && "text-right")}>{h}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant">
                      {byCampaign(fAds).filter((c) => !onlyBadAds || c.roas < 1).slice(0, 80).map((c) => (
                        <tr key={c.campaign}>
                          <td className={clsx(td, "max-w-[280px] truncate")} title={c.campaign}>{c.campaign}</td>
                          <td className={tdr}>{baht(c.spend)}</td>
                          <td className={tdr}>{c.purchases.toFixed(0)}</td>
                          <td className={tdr}>{c.purchases > 0 ? baht(c.cpa) : "-"}</td>
                          <td className={tdr}>{baht(c.value)}</td>
                          <td className={clsx(tdr, "font-bold", c.roas >= 3 ? "text-green-700" : c.roas < 1 ? "text-red-700" : "")}>{c.roas.toFixed(2)}</td>
                          <td className={tdr}>{pct(c.ctr, 1)}</td>
                          <td className={tdr}>{c.clicks > 0 ? c.cpc.toFixed(1) : "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {tab === "fees" && hasData && (
        <>
          {fSettle.length === 0 ? (
            <div className="rounded-xl border border-outline-variant bg-white p-6 text-sm text-on-surface-variant">ยังไม่มีข้อมูลค่าธรรมเนียมในช่วงที่เลือก นำเข้าไฟล์ “รายได้” ของ TikTok ที่แท็บ “นำเข้าไฟล์”</div>
          ) : (
            (() => {
              const f = summarizeSettle(fSettle);
              return (
                <>
                  <div className="grid gap-3 md:grid-cols-4">
                    <Kpi label="TikTok · ยอดก่อนลด" value={baht(f.gross)} sub={`${f.orders} ออเดอร์`} />
                    <Kpi label="รายได้ (หลังส่วนลด/คืน)" value={baht(f.revenue)} sub={`เงินคืน ${pct(f.refundRate, 1)} ของยอดก่อนลด`} />
                    <Kpi label="ค่าธรรมเนียมรวม" value={baht(-f.fees)} sub={`${pct(f.feeRate, 1)} ของรายได้`} tone={f.feeRate > 0.3 ? "bad" : undefined} />
                    <Kpi label="เงินเข้าจริง" value={baht(f.payout)} sub={f.gross > 0 ? `${pct(f.payout / f.gross, 0)} ของยอดก่อนลด` : undefined} />
                  </div>
                  <div className="rounded-xl border border-outline-variant bg-white p-4 shadow-sm">
                    <h3 className="mb-2 font-bold">รายการค่าธรรมเนียมหลัก</h3>
                    <ul className="space-y-1.5 text-sm">
                      {[["คอมมิชชั่น TikTok Shop", f.commission], ["คอมมิชชั่นแอฟฟิลิเอต", f.affiliate], ["ค่าจัดส่งจริง", f.shipping], ["ส่วนลดจากร้านค้า", f.discount], ["เงินคืนลูกค้า", f.refund]].map(([n, v]) => (
                        <li key={String(n)} className="flex justify-between"><span>{n}</span><b>{baht(Number(v))}</b></li>
                      ))}
                    </ul>
                  </div>
                </>
              );
            })()
          )}
        </>
      )}

      {tab === "insights" && hasData && (
        <div className="space-y-4">
          <div>
            <h3 className="mb-2 font-bold">ข้อคิดจากข้อมูล (คำนวณอัตโนมัติตามตัวกรองด้านบน)</h3>
            <div className="space-y-2">
              {insights.map((i, n) => (
                <div key={n} className={clsx("flex gap-3 rounded-xl border p-4", TONE[i.tone])}>
                  <span className="material-symbols-outlined mt-0.5 text-[20px]">{TONE_ICON[i.tone]}</span>
                  <div><p className="font-bold">{i.title}</p><p className="mt-0.5 text-sm">{i.body}</p></div>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h3 className="mb-2 font-bold">ข้อคิดเชิงลึกจาก Claude</h3>
            {aiRows.filter((r) => month === "all" || r.month === month).length === 0 ? (
              <p className="rounded-xl border border-outline-variant bg-white p-4 text-sm text-on-surface-variant">
                ยังไม่มีบทวิเคราะห์เชิงลึกของเดือนนี้ เมื่อต้องการ ให้สั่ง Claude ในแชทว่า “วิเคราะห์เชิงลึก {month && month !== "all" ? monthLabel(month) : "เดือนนี้"}” แล้วบทวิเคราะห์จะมาขึ้นตรงนี้
              </p>
            ) : (
              aiRows.filter((r) => month === "all" || r.month === month).map((r) => (
                <div key={r.id} className="mb-3 rounded-xl border border-outline-variant bg-white p-5 shadow-sm">
                  <p className="font-bold">{r.title}</p>
                  <p className="text-xs text-on-surface-variant">{monthLabel(r.month)} · {new Date(r.created_at).toLocaleString("th-TH")}</p>
                  <div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{r.body}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "import" && <UploadPanel orgId={orgId} onImported={() => void load()} />}
    </div>
  );
}
