"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line as RLine, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAuth } from "@/lib/AuthContext";
import { UploadPanel } from "./UploadPanel";
import { createClient } from "@/lib/supabase/client";
import {
  PLATFORMS, PLATFORM_COLOR, PLATFORM_LABEL, adsByDay, baht, buildInsights, byCampaign, byDay, byMonth, byProduct, byWeekday, daysInMonth, monthLabel,
  monthOf, pct, shiftMonth, summarize, summarizeSettle, variantsOf, type Ad, type Line, type Platform, type Settle,
} from "./analysis";

// Read-only sales analysis for everyone (owner 2026-12-13). Data is imported by admin/HR in the admin web.

const SHOP_NAMES = ["Issa Apparel", "Active", "Fasonaf"];
interface TargetRow { shop: string; channel: string; month: string; target_amount: number }
interface AiInsight { id: string; month: string; title: string; body: string; created_at: string }

const TABS = [
  { k: "overview", label: "ภาพรวม" },
  { k: "products", label: "สินค้า" },
  { k: "ads", label: "โฆษณา" },
  { k: "fees", label: "ค่าธรรมเนียม" },
  { k: "insights", label: "ข้อคิด" },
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
const bangkokToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());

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
    <div className="rounded-2xl bg-white p-3.5 shadow-sm">
      <p className="text-[11px] text-on-surface-variant">{label}</p>
      <p className={clsx("mt-0.5 text-lg font-bold", tone === "good" && "text-green-700", tone === "bad" && "text-red-700")}>{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-on-surface-variant">{sub}</p>}
    </div>
  );
}

const selectCls = "h-10 rounded-xl border border-outline-variant bg-white px-2.5 text-sm";
const axisMoney = (v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v));

export function AnalysisClient() {
  const { profile } = useAuth();
  const supabase = useMemo(() => createClient(), []);
  const today = bangkokToday();
  const [lines, setLines] = useState<Line[]>([]);
  const [ads, setAds] = useState<Ad[]>([]);
  const [settle, setSettle] = useState<Settle[]>([]);
  const [targets, setTargets] = useState<TargetRow[]>([]);
  const [aiRows, setAiRows] = useState<AiInsight[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [monthSel, setMonth] = useState("");
  const [shop, setShop] = useState("all");
  const [platform, setPlatform] = useState<"all" | Platform>("all");
  const [selKey, setSelKey] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const orgId = profile?.orgId;
  const canImport = profile?.role === "super_admin" || profile?.role === "hr"; // the database only lets admin/HR write
  const load = useCallback(async () => {
    if (!orgId) return;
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
    () => buildInsights({ month: month || "all", isCurrentMonth: isCurrent, elapsedDays: elapsed, lines: fLines, prevLines, ads: fAds, settle: fSettle.filter((s) => platform === "all" || s.platform === platform), targets: targetByPlatform }),
    [month, isCurrent, elapsed, fLines, prevLines, fAds, fSettle, platform, targetByPlatform]
  );
  const products = useMemo(() => byProduct(fLines), [fLines]);
  const selProduct = products.find((p) => p.key === selKey) ?? null;
  const selLines = useMemo(() => (selKey ? fLines.filter((l) => l.product_key === selKey) : []), [fLines, selKey]);

  if (!loaded) return <p className="p-5 text-sm text-on-surface-variant">กำลังโหลดข้อมูล...</p>;
  const hasData = lines.length + ads.length + settle.length > 0;
  const showMonths = month === "all";
  const chartData = (showMonths ? byMonth(fLines) : byDay(fLines)) as Record<string, string | number>[];

  return (
    <div className="space-y-4 p-5 pb-28">
      <Link href="/goals/sales-forecast" className="inline-flex items-center gap-1 text-sm font-semibold text-primary">
        <span className="material-symbols-outlined text-[18px]">arrow_back</span> กลับไปพยากรณ์ยอดขาย
      </Link>
      <div>
        <h1 className="text-xl font-bold text-on-surface">วิเคราะห์ยอดขาย</h1>
        <p className="text-xs text-on-surface-variant">สินค้า · โฆษณา · ค่าธรรมเนียม · ข้อคิดเพื่อให้ถึงเป้า</p>
      </div>
      {error && <p className="rounded-xl bg-error-container p-3 text-sm text-on-error-container">โหลดข้อมูลไม่สำเร็จ: {error}</p>}

      <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
        {TABS.filter((t) => t.k !== "import" || canImport).map((t) => (
          <button key={t.k} onClick={() => setTab(t.k)} className={clsx("shrink-0 rounded-full px-4 py-2 text-sm font-bold", tab === t.k ? "bg-primary text-white" : "bg-white text-on-surface-variant shadow-sm")}>
            {t.label}
          </button>
        ))}
      </div>

      {tab !== "import" && <div className="flex flex-wrap gap-2">
        <select value={month} onChange={(e) => setMonth(e.target.value)} className={selectCls}>
          <option value="all">ทุกเดือน</option>
          {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
        <select value={shop} onChange={(e) => setShop(e.target.value)} className={selectCls}>
          <option value="all">ทุกร้าน</option>
          {SHOP_NAMES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select value={platform} onChange={(e) => setPlatform(e.target.value as "all" | Platform)} className={selectCls}>
          <option value="all">ทุกช่องทาง</option>
          {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
        </select>
      </div>}

      {tab === "import" && canImport && orgId && <UploadPanel orgId={orgId} onImported={() => void load()} />}

      {!hasData && tab !== "import" && (
        <div className="rounded-2xl bg-white p-6 text-center shadow-sm">
          <p className="font-bold">ยังไม่มีข้อมูล</p>
          <p className="mt-1 text-sm text-on-surface-variant">{canImport ? "ไปที่แท็บ “นำเข้าไฟล์” แล้วอัปโหลดไฟล์คำสั่งซื้อ / แอด Facebook ก่อน" : "ซุปเปอร์แอดมิน/HR ต้องนำเข้าไฟล์ยอดขายก่อน"}</p>
        </div>
      )}

      {tab === "overview" && hasData && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Kpi label="ยอดขายสุทธิ" value={baht(sum.net)} sub={prevSum.net > 0 ? `เดือนก่อน ${baht(prevSum.net)} (${pct(sum.net / prevSum.net - 1)})` : "ไม่รวมยกเลิก/คืน"} />
            <Kpi label="ออเดอร์ / ชิ้น" value={`${sum.orders.toLocaleString("th-TH")} / ${sum.units.toLocaleString("th-TH")}`} sub={`ต่อออเดอร์ ${baht(sum.aov)}`} />
            <Kpi label="ยกเลิก / คืน" value={`${pct(sum.cancelRate, 1)} / ${pct(sum.returnRate, 1)}`} tone={sum.cancelRate + sum.returnRate > 0.15 ? "bad" : undefined} />
            <Kpi label="แอด FB: ค่าโฆษณา / ROAS" value={fAds.length ? `${baht(adTotals.spend)} / ${adTotals.roas.toFixed(2)}` : "-"} tone={fAds.length ? (adTotals.roas >= 2 ? "good" : adTotals.roas < 1 ? "bad" : undefined) : undefined} />
          </div>

          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-sm font-bold">{showMonths ? "ยอดขายรายเดือน" : "ยอดขายรายวัน"} แยกช่องทาง</h2>
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey={showMonths ? "month" : "date"} tickFormatter={(v: string) => (showMonths ? monthLabel(v) : v.slice(8))} fontSize={10} />
                  <YAxis fontSize={10} tickFormatter={axisMoney} width={34} />
                  <Tooltip formatter={(v) => baht(Number(v))} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {PLATFORMS.map((p) => <Bar key={p} dataKey={p} name={PLATFORM_LABEL[p]} stackId="a" fill={PLATFORM_COLOR[p]} />)}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-bold">แยกตามช่องทาง{month !== "all" ? " เทียบเป้า" : ""}</h2>
            {PLATFORMS.map((p) => {
              const ls = fLines.filter((l) => l.platform === p);
              if (ls.length === 0) return null;
              const s = summarize(ls);
              const t = targetByPlatform[p] ?? 0;
              const dim = month !== "all" ? daysInMonth(month) : 0;
              const proj = month !== "all" && isCurrent && elapsed > 0 ? (s.net / elapsed) * dim : s.net;
              return (
                <div key={p} className="rounded-2xl bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: PLATFORM_COLOR[p] }} />{PLATFORM_LABEL[p]}</span>
                    <span className="text-sm font-bold">{baht(s.net)}</span>
                  </div>
                  {t > 0 && (
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-outline-variant/40">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (s.net / t) * 100)}%` }} />
                    </div>
                  )}
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs text-on-surface-variant">
                    <span>ออเดอร์ <b className="text-on-surface">{s.orders.toLocaleString("th-TH")}</b></span>
                    <span>ต่อออเดอร์ <b className="text-on-surface">{baht(s.aov)}</b></span>
                    <span>ยกเลิก <b className="text-on-surface">{pct(s.cancelRate, 1)}</b></span>
                    {t > 0 && <span>เป้า <b className="text-on-surface">{baht(t)}</b> ({pct(s.net / t)})</span>}
                    {t > 0 && month !== "all" && <span className={clsx("col-span-2", proj >= t ? "text-green-700" : proj >= t * 0.9 ? "text-amber-700" : "text-red-700")}>คาดสิ้นเดือน <b>{baht(proj)}</b></span>}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-sm font-bold">ยอดเฉลี่ยต่อวัน แยกตามวันในสัปดาห์</h2>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byWeekday(fLines)}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="day" fontSize={11} />
                  <YAxis fontSize={10} tickFormatter={axisMoney} width={34} />
                  <Tooltip formatter={(v) => baht(Number(v))} />
                  <Bar dataKey="net" name="ยอดเฉลี่ย/วัน" fill="#c64a37" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}

      {tab === "products" && hasData && (
        <>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ค้นหารุ่น" className="h-10 w-full rounded-xl border border-outline-variant bg-white px-3 text-sm" />
          <div className="space-y-2">
            {products.filter((p) => !search || p.key.includes(search.toLowerCase()) || p.name.toLowerCase().includes(search.toLowerCase())).slice(0, 60).map((p, i) => (
              <div key={p.key} className="rounded-2xl bg-white shadow-sm">
                <button onClick={() => setSelKey(selKey === p.key ? null : p.key)} className="w-full p-3.5 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold">{i + 1}. {p.key}</span>
                    <span className="whitespace-nowrap text-sm font-bold">{baht(p.net)}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-outline-variant/40"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, p.share * 100 * 3)}%` }} /></div>
                  <p className="mt-1.5 text-[11px] text-on-surface-variant">
                    {p.qty.toLocaleString("th-TH")} ชิ้น · สัดส่วน {pct(p.share, 1)} · ยกเลิก+คืน <span className={p.lines >= 10 && p.cancelRate + p.returnRate >= 0.15 ? "font-bold text-red-700" : ""}>{pct(p.cancelRate + p.returnRate, 1)}</span>
                  </p>
                </button>
                {selProduct && selProduct.key === p.key && (
                  <div className="space-y-3 border-t border-outline-variant/60 p-3.5">
                    <p className="text-xs text-on-surface-variant">{selProduct.name}</p>
                    <div className="flex flex-wrap gap-2 text-xs">
                      {PLATFORMS.filter((x) => selProduct.platforms[x]).map((x) => <span key={x} className="rounded-full border border-outline-variant px-2.5 py-1"><b style={{ color: PLATFORM_COLOR[x] }}>{PLATFORM_LABEL[x]}</b> {baht(selProduct.platforms[x] ?? 0)}</span>)}
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-bold">สี/ไซส์ที่ขายดี</p>
                      <ul className="space-y-1 text-xs">
                        {variantsOf(selLines).slice(0, 8).map((v) => <li key={v.variant} className="flex justify-between gap-2"><span className="truncate">{v.variant}</span><span className="whitespace-nowrap text-on-surface-variant">{v.qty} ชิ้น</span></li>)}
                      </ul>
                    </div>
                    <div className="h-36">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={byDay(selLines) as Record<string, string | number>[]}>
                          <XAxis dataKey="date" tickFormatter={(v: string) => v.slice(5)} fontSize={10} />
                          <YAxis fontSize={10} width={34} tickFormatter={axisMoney} />
                          <Tooltip formatter={(v) => baht(Number(v))} />
                          <RLine type="monotone" dataKey="total" stroke="#c64a37" dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {tab === "ads" && hasData && (
        fAds.length === 0 ? (
          <p className="rounded-2xl bg-white p-5 text-sm text-on-surface-variant shadow-sm">ยังไม่มีข้อมูลแอดในช่วง/ร้านที่เลือก</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Kpi label="ค่าโฆษณารวม" value={baht(adTotals.spend)} />
              <Kpi label="มูลค่าการซื้อจากแอด" value={baht(adTotals.value)} />
              <Kpi label="ROAS รวม" value={adTotals.roas.toFixed(2)} tone={adTotals.roas >= 2 ? "good" : adTotals.roas < 1 ? "bad" : undefined} sub="ต่ำกว่า 1 = ขาดทุนก่อนต้นทุนสินค้า" />
              <Kpi label="จำนวนซื้อจากแอด" value={fAds.reduce((a, x) => a + x.purchases, 0).toFixed(0)} />
            </div>
            <div className="rounded-2xl bg-white p-4 shadow-sm">
              <h2 className="mb-2 text-sm font-bold">ค่าโฆษณา เทียบมูลค่าการซื้อ รายวัน</h2>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={adsByDay(fAds)}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={(v: string) => v.slice(5)} fontSize={10} />
                    <YAxis fontSize={10} tickFormatter={axisMoney} width={34} />
                    <Tooltip formatter={(v) => baht(Number(v))} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="spend" name="ค่าโฆษณา" fill="#9aa0a6" />
                    <RLine type="monotone" dataKey="value" name="มูลค่าการซื้อ" stroke="#1877f2" dot={false} strokeWidth={2} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="space-y-2">
              <h2 className="text-sm font-bold">แคมเปญ (เรียงตามค่าโฆษณา)</h2>
              {byCampaign(fAds).slice(0, 30).map((c) => (
                <div key={c.campaign} className="rounded-2xl bg-white p-3.5 shadow-sm">
                  <p className="truncate text-sm font-bold" title={c.campaign}>{c.campaign}</p>
                  <div className="mt-1.5 grid grid-cols-3 gap-2 text-[11px] text-on-surface-variant">
                    <span>ค่าโฆษณา<br /><b className="text-sm text-on-surface">{baht(c.spend)}</b></span>
                    <span>ซื้อ<br /><b className="text-sm text-on-surface">{c.purchases.toFixed(0)}</b></span>
                    <span>ROAS<br /><b className={clsx("text-sm", c.roas >= 3 ? "text-green-700" : c.roas < 1 ? "text-red-700" : "text-on-surface")}>{c.roas.toFixed(2)}</b></span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )
      )}

      {tab === "fees" && hasData && (
        fSettle.length === 0 ? (
          <p className="rounded-2xl bg-white p-5 text-sm text-on-surface-variant shadow-sm">ยังไม่มีข้อมูลค่าธรรมเนียมในช่วงที่เลือก (มีเฉพาะ TikTok)</p>
        ) : (
          (() => {
            const f = summarizeSettle(fSettle);
            return (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Kpi label="TikTok · ยอดก่อนลด" value={baht(f.gross)} sub={`${f.orders} ออเดอร์`} />
                  <Kpi label="รายได้หลังส่วนลด/คืน" value={baht(f.revenue)} sub={`เงินคืน ${pct(f.refundRate, 1)}`} />
                  <Kpi label="ค่าธรรมเนียมรวม" value={baht(-f.fees)} sub={`${pct(f.feeRate, 1)} ของรายได้`} tone={f.feeRate > 0.3 ? "bad" : undefined} />
                  <Kpi label="เงินเข้าจริง" value={baht(f.payout)} sub={f.gross > 0 ? `${pct(f.payout / f.gross)} ของยอดก่อนลด` : undefined} />
                </div>
                <div className="rounded-2xl bg-white p-4 shadow-sm">
                  <h2 className="mb-2 text-sm font-bold">รายการหลัก</h2>
                  <ul className="space-y-1.5 text-sm">
                    {[["คอมมิชชั่น TikTok Shop", f.commission], ["คอมมิชชั่นแอฟฟิลิเอต", f.affiliate], ["ค่าจัดส่งจริง", f.shipping], ["ส่วนลดจากร้านค้า", f.discount], ["เงินคืนลูกค้า", f.refund]].map(([n, v]) => (
                      <li key={String(n)} className="flex justify-between"><span>{n}</span><b>{baht(Number(v))}</b></li>
                    ))}
                  </ul>
                </div>
              </>
            );
          })()
        )
      )}

      {tab === "insights" && hasData && (
        <div className="space-y-4">
          <div className="space-y-2">
            <h2 className="text-sm font-bold">ข้อคิดจากข้อมูล (ตามตัวกรองด้านบน)</h2>
            {insights.map((i, n) => (
              <div key={n} className={clsx("flex gap-3 rounded-2xl border p-3.5", TONE[i.tone])}>
                <span className="material-symbols-outlined mt-0.5 text-[20px]">{TONE_ICON[i.tone]}</span>
                <div><p className="text-sm font-bold">{i.title}</p><p className="mt-0.5 text-xs leading-relaxed">{i.body}</p></div>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <h2 className="text-sm font-bold">ข้อคิดเชิงลึกจาก Claude</h2>
            {aiRows.filter((r) => month === "all" || r.month === month).length === 0 ? (
              <p className="rounded-2xl bg-white p-4 text-sm text-on-surface-variant shadow-sm">ยังไม่มีบทวิเคราะห์เชิงลึกของเดือนนี้</p>
            ) : (
              aiRows.filter((r) => month === "all" || r.month === month).map((r) => (
                <div key={r.id} className="rounded-2xl bg-white p-4 shadow-sm">
                  <p className="text-sm font-bold">{r.title}</p>
                  <p className="text-[11px] text-on-surface-variant">{monthLabel(r.month)} · {new Date(r.created_at).toLocaleString("th-TH")}</p>
                  <div className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{r.body}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
