"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { useAuth } from "@/lib/AuthContext";
import { createClient } from "@/lib/supabase/client";

// Month-end sales forecast (owner 2026-12-13: everyone can see it and enter daily sales; only admin/HR edit targets). Numbers are entered by admin/HR in the
// admin web; forecast = actual so far ÷ days elapsed × days in month. A channel's target carries over from the latest
// earlier month that has one.

const SHOPS: { name: string; logo: string; channels: string[] }[] = [
  { name: "Issa Apparel", logo: "/shop-issa-apparel.png", channels: ["Shopee", "Facebook", "Lazada", "TikTok"] },
  { name: "Active", logo: "/shop-active.png", channels: ["Shopee", "Facebook"] },
  { name: "Fasonaf", logo: "/shop-fasonaf.png", channels: ["Shopee", "Facebook"] },
];

const baht = (n: number) => Math.round(n).toLocaleString("th-TH");
const bangkokToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
const shiftMonth = (k: string, d: number) => {
  const [y, m] = k.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1 + d, 1));
  return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, "0")}`;
};
const monthLabel = (k: string) => {
  const [y, m] = k.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("th-TH", { month: "long", year: "numeric", timeZone: "UTC" });
};

interface Calc {
  target: number;
  actual: number;
  projected: number;
  needPerDay: number | null;
}

function calc(target: number, actual: number, elapsed: number, daysInMonth: number): Calc {
  const remaining = daysInMonth - elapsed;
  return {
    target,
    actual,
    projected: elapsed > 0 ? (actual / elapsed) * daysInMonth : 0,
    needPerDay: remaining > 0 ? Math.max(0, target - actual) / remaining : null,
  };
}

function status(c: Calc, elapsed: number): { cls: string; label: string } {
  if (c.target <= 0) return { cls: "bg-surface-container text-on-surface-variant", label: "ไม่มีเป้า" };
  if (c.actual >= c.target) return { cls: "bg-green-100 text-green-800", label: "ถึงเป้าแล้ว" };
  if (elapsed === 0) return { cls: "bg-surface-container text-on-surface-variant", label: "ยังไม่เริ่ม" };
  const ratio = c.projected / c.target;
  if (ratio >= 1) return { cls: "bg-green-100 text-green-800", label: "คาดว่าถึงเป้า" };
  if (ratio >= 0.9) return { cls: "bg-amber-100 text-amber-800", label: "เฉียดเป้า" };
  return { cls: "bg-red-100 text-red-800", label: "คาดว่าไม่ถึง" };
}

function Badge({ c, elapsed }: { c: Calc; elapsed: number }) {
  const s = status(c, elapsed);
  return <span className={clsx("rounded-full px-2.5 py-0.5 text-[11px] font-bold", s.cls)}>{s.label}</span>;
}

function Line({ label, c, elapsed, bold }: { label: string; c: Calc; elapsed: number; bold?: boolean }) {
  const pct = c.target > 0 ? Math.round((c.actual / c.target) * 100) : 0;
  return (
    <div className={clsx("space-y-1.5 py-3", bold && "bg-surface-container/50 px-3 -mx-3 rounded-xl")}>
      <div className="flex items-center justify-between gap-2">
        <span className={clsx("text-sm", bold ? "font-bold" : "font-semibold")}>{label}</span>
        <Badge c={c} elapsed={elapsed} />
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-outline-variant/40">
        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs text-on-surface-variant">
        <span>เป้า <b className="text-on-surface">{baht(c.target)}</b></span>
        <span>ยอดสะสม <b className="text-on-surface">{baht(c.actual)}</b> ({pct}%)</span>
        <span>คาดสิ้นเดือน <b className="text-on-surface">{elapsed > 0 ? baht(c.projected) : "-"}</b></span>
        <span>ต้องขาย/วัน <b className="text-on-surface">{c.needPerDay === null ? "-" : baht(c.needPerDay)}</b></span>
      </div>
    </div>
  );
}

function inputCls() {
  return "h-11 w-full rounded-xl border border-outline-variant bg-white px-3 text-sm";
}

// Daily sales: everyone can enter (owner 2026-12-13). Targets: only super_admin / hr (the database enforces both).
function DailyForm({ orgId, today, onSaved }: { orgId: string; today: string; onSaved: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [date, setDate] = useState(today);
  const [shop, setShop] = useState(SHOPS[0].name);
  const [channel, setChannel] = useState(SHOPS[0].channels[0]);
  const [amount, setAmount] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const channels = SHOPS.find((x) => x.name === shop)?.channels ?? [];

  async function save() {
    const n = Number(amount.replace(/,/g, ""));
    if (!Number.isFinite(n) || n < 0 || amount.trim() === "") return setMsg({ ok: false, text: "ใส่ยอดขายเป็นตัวเลข" });
    setSaving(true);
    const { error } = await supabase.from("daily_sales").upsert({ org_id: orgId, shop, channel, sale_date: date, amount: n }, { onConflict: "org_id,shop,channel,sale_date" });
    setSaving(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({ ok: true, text: `บันทึกแล้ว: ${shop} · ${channel} · ${date} = ${baht(n)}` });
    setAmount("");
    onSaved();
  }

  return (
    <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="text-base font-bold">กรอกยอดขายรายวัน</h2>
      <p className="text-xs text-on-surface-variant">กรอกซ้ำวันเดิม ร้านเดิม ช่องทางเดิม ระบบจะเขียนทับยอดเดิม</p>
      {msg && <p className={clsx("rounded-xl p-3 text-sm", msg.ok ? "bg-green-50 text-green-800" : "bg-error-container text-on-error-container")}>{msg.text}</p>}
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls()} />
      <div className="grid grid-cols-2 gap-2">
        <select
          value={shop}
          onChange={(e) => {
            setShop(e.target.value);
            setChannel(SHOPS.find((x) => x.name === e.target.value)?.channels[0] ?? "");
          }}
          className={inputCls()}
        >
          {SHOPS.map((x) => <option key={x.name}>{x.name}</option>)}
        </select>
        <select value={channel} onChange={(e) => setChannel(e.target.value)} className={inputCls()}>
          {channels.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="ยอดขาย (บาท)" className={inputCls()} />
      <button onClick={save} disabled={saving} className="h-11 w-full rounded-xl bg-primary text-sm font-bold text-white disabled:opacity-50">
        {saving ? "กำลังบันทึก..." : "บันทึกยอดขาย"}
      </button>
    </div>
  );
}

// "Total so far this month": the owner already has a running total per channel and does not want to key in every day.
// The total is stored on day 1 of the month (= entered total minus what is already entered for days 2..selected date),
// so month total / forecast come out right; daily entries after that date simply add on top.
function CumulativeForm({ orgId, today, onSaved }: { orgId: string; today: string; onSaved: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [date, setDate] = useState(today);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    const monthKey = date.slice(0, 7);
    const first = `${monthKey}-01`;
    const entries: { shop: string; channel: string; total: number }[] = [];
    for (const sh of SHOPS) {
      for (const c of sh.channels) {
        const raw = (vals[`${sh.name}|${c}`] ?? "").replace(/,/g, "").trim();
        if (raw === "") continue;
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0) return setMsg({ ok: false, text: `ยอดของ ${sh.name} · ${c} ไม่ถูกต้อง` });
        entries.push({ shop: sh.name, channel: c, total: n });
      }
    }
    if (entries.length === 0) return setMsg({ ok: false, text: "ยังไม่ได้กรอกยอดช่องไหนเลย" });
    setSaving(true);
    const day2 = `${monthKey}-02`;
    const { data: others, error: e1 } =
      date > first
        ? await supabase.from("daily_sales").select("shop, channel, amount").eq("org_id", orgId).gte("sale_date", day2).lte("sale_date", date).limit(2000)
        : { data: [], error: null };
    if (e1) {
      setSaving(false);
      return setMsg({ ok: false, text: e1.message });
    }
    const sumOthers: Record<string, number> = {};
    for (const r of others ?? []) sumOthers[`${r.shop}|${r.channel}`] = (sumOthers[`${r.shop}|${r.channel}`] ?? 0) + Number(r.amount);
    const rows: { org_id: string; shop: string; channel: string; sale_date: string; amount: number }[] = [];
    for (const e of entries) {
      const rest = sumOthers[`${e.shop}|${e.channel}`] ?? 0;
      if (e.total < rest) {
        setSaving(false);
        return setMsg({ ok: false, text: `${e.shop} · ${e.channel}: ยอดสะสม ${baht(e.total)} น้อยกว่ายอดรายวันที่กรอกไว้แล้ว (${baht(rest)}) ตรวจตัวเลขอีกครั้ง` });
      }
      rows.push({ org_id: orgId, shop: e.shop, channel: e.channel, sale_date: first, amount: e.total - rest });
    }
    const { error } = await supabase.from("daily_sales").upsert(rows, { onConflict: "org_id,shop,channel,sale_date" });
    setSaving(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({ ok: true, text: `บันทึกยอดสะสมถึงวันที่ ${date} แล้ว ${rows.length} ช่องทาง` });
    setVals({});
    onSaved();
  }

  return (
    <details className="rounded-2xl bg-white p-4 shadow-sm">
      <summary className="cursor-pointer text-base font-bold">กรอกยอดสะสมตั้งแต่ต้นเดือน (ใส่ทีเดียว)</summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-on-surface-variant">
          ใส่ยอดรวมตั้งแต่วันที่ 1 ถึงวันที่เลือก ของแต่ละช่องทาง (ไม่ต้องกรอกทีละวัน) ช่องที่ไม่ใส่จะไม่เปลี่ยน หลังจากนั้นกรอกยอดรายวันต่อได้ตามปกติ
        </p>
        {msg && <p className={clsx("rounded-xl p-3 text-sm", msg.ok ? "bg-green-50 text-green-800" : "bg-error-container text-on-error-container")}>{msg.text}</p>}
        <label className="block text-sm">
          <span className="text-on-surface-variant">ยอดสะสมถึงวันที่</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls()} />
        </label>
        {SHOPS.map((sh) => (
          <div key={sh.name} className="space-y-2">
            <p className="text-sm font-bold">{sh.name}</p>
            {sh.channels.map((c) => {
              const k = `${sh.name}|${c}`;
              return (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <span className="w-20 shrink-0 text-on-surface-variant">{c}</span>
                  <input inputMode="decimal" value={vals[k] ?? ""} onChange={(e) => setVals((v) => ({ ...v, [k]: e.target.value }))} placeholder="ยอดสะสม" className="h-10 w-full rounded-xl border border-outline-variant px-3 text-right text-sm" />
                </label>
              );
            })}
          </div>
        ))}
        <button onClick={save} disabled={saving} className="h-11 w-full rounded-xl bg-primary text-sm font-bold text-white disabled:opacity-50">
          {saving ? "กำลังบันทึก..." : "บันทึกยอดสะสม"}
        </button>
      </div>
    </details>
  );
}

function TargetsForm({ orgId, month, targets, onSaved }: { orgId: string; month: string; targets: Record<string, number>; onSaved: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    const rows: { org_id: string; shop: string; channel: string; month: string; target_amount: number }[] = [];
    for (const sh of SHOPS) {
      for (const c of sh.channels) {
        const k = `${sh.name}|${c}`;
        const raw = (vals[k] ?? "").replace(/,/g, "").trim();
        if (raw === "") continue;
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0) return setMsg({ ok: false, text: `เป้าของ ${sh.name} · ${c} ไม่ถูกต้อง` });
        rows.push({ org_id: orgId, shop: sh.name, channel: c, month: `${month}-01`, target_amount: n });
      }
    }
    if (rows.length === 0) return setMsg({ ok: false, text: "ยังไม่ได้แก้ตัวเลขช่องไหน" });
    setSaving(true);
    const { error } = await supabase.from("sales_targets").upsert(rows, { onConflict: "org_id,shop,channel,month" });
    setSaving(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({ ok: true, text: "บันทึกเป้าแล้ว" });
    setVals({});
    onSaved();
  }

  return (
    <details className="rounded-2xl bg-white p-4 shadow-sm">
      <summary className="cursor-pointer text-base font-bold">ตั้งเป้าเดือนนี้ (แก้ไข)</summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-on-surface-variant">ช่องที่ไม่แก้จะคงเป้าเดิม</p>
        {msg && <p className={clsx("rounded-xl p-3 text-sm", msg.ok ? "bg-green-50 text-green-800" : "bg-error-container text-on-error-container")}>{msg.text}</p>}
        {SHOPS.map((sh) => (
          <div key={sh.name} className="space-y-2">
            <p className="text-sm font-bold">{sh.name}</p>
            {sh.channels.map((c) => {
              const k = `${sh.name}|${c}`;
              return (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <span className="w-20 shrink-0 text-on-surface-variant">{c}</span>
                  <input inputMode="decimal" value={vals[k] ?? String(targets[k] ?? "")} onChange={(e) => setVals((v) => ({ ...v, [k]: e.target.value }))} className="h-10 w-full rounded-xl border border-outline-variant px-3 text-right text-sm" />
                </label>
              );
            })}
          </div>
        ))}
        <button onClick={save} disabled={saving} className="h-11 w-full rounded-xl bg-primary text-sm font-bold text-white disabled:opacity-50">
          {saving ? "กำลังบันทึก..." : "บันทึกเป้า"}
        </button>
      </div>
    </details>
  );
}

export default function SalesForecastPage() {
  const { profile } = useAuth();
  const supabase = useMemo(() => createClient(), []);
  const today = bangkokToday();
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [targetOf, setTargetOf] = useState<Record<string, number>>({});
  const [actualOf, setActualOf] = useState<Record<string, number>>({});
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const canEdit = profile?.role === "super_admin" || profile?.role === "hr";

  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const elapsed = month < thisMonth ? daysInMonth : month === thisMonth ? Number(today.slice(8, 10)) : 0;

  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    (async () => {
      setLoaded(false);
      const start = `${month}-01`;
      const end = `${month}-${String(daysInMonth).padStart(2, "0")}`;
      const [t, s] = await Promise.all([
        supabase.from("sales_targets").select("shop, channel, month, target_amount").eq("org_id", profile.orgId).lte("month", start).order("month", { ascending: false }),
        supabase.from("daily_sales").select("shop, channel, amount").eq("org_id", profile.orgId).gte("sale_date", start).lte("sale_date", end).limit(2000),
      ]);
      if (cancelled) return;
      if (t.error || s.error) {
        setError("โหลดข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง");
        setLoaded(true);
        return;
      }
      setError(null);
      const tg: Record<string, number> = {};
      for (const r of t.data ?? []) {
        const k = `${r.shop}|${r.channel}`;
        if (!(k in tg)) tg[k] = Number(r.target_amount);
      }
      const ac: Record<string, number> = {};
      for (const r of s.data ?? []) {
        const k = `${r.shop}|${r.channel}`;
        ac[k] = (ac[k] ?? 0) + Number(r.amount);
      }
      setTargetOf(tg);
      setActualOf(ac);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [profile, supabase, month, daysInMonth, refresh]);

  const blocks = SHOPS.map((s) => {
    const rows = s.channels.map((c) => ({ channel: c, c: calc(targetOf[`${s.name}|${c}`] ?? 0, actualOf[`${s.name}|${c}`] ?? 0, elapsed, daysInMonth) }));
    return { name: s.name, logo: s.logo, rows, total: calc(rows.reduce((a, r) => a + r.c.target, 0), rows.reduce((a, r) => a + r.c.actual, 0), elapsed, daysInMonth) };
  });
  const grand = calc(blocks.reduce((a, b) => a + b.total.target, 0), blocks.reduce((a, b) => a + b.total.actual, 0), elapsed, daysInMonth);

  return (
    <div className="space-y-4 p-5 pb-28">
      <Link href="/goals" className="inline-flex items-center gap-1 text-sm font-semibold text-primary">
        <span className="material-symbols-outlined text-[18px]">arrow_back</span> กลับไปบอร์ดงาน & KPI
      </Link>
      <div>
        <h1 className="text-xl font-bold text-on-surface">พยากรณ์ยอดขาย</h1>
        <p className="text-xs text-on-surface-variant">ยอดสะสมเทียบเป้า และคาดการณ์ยอดสิ้นเดือนของแต่ละร้าน</p>
      </div>

      <Link href="/goals/sales-forecast/analysis" className="flex items-center justify-between rounded-2xl bg-white p-4 shadow-sm">
        <span className="flex items-center gap-3">
          <span className="material-symbols-outlined text-primary">insights</span>
          <span>
            <span className="block text-sm font-bold">วิเคราะห์ยอดขายเชิงลึก</span>
            <span className="block text-xs text-on-surface-variant">สินค้าขายดี โฆษณา ค่าธรรมเนียม และข้อคิดเพื่อให้ถึงเป้า</span>
          </span>
        </span>
        <span className="material-symbols-outlined text-on-surface-variant">chevron_right</span>
      </Link>

      <div className="flex items-center justify-center gap-3">
        <button onClick={() => setMonth(shiftMonth(month, -1))} className="rounded-lg border border-outline-variant bg-white px-3 py-1.5 text-sm font-semibold">‹</button>
        <span className="min-w-[8rem] text-center text-base font-bold">{monthLabel(month)}</span>
        <button onClick={() => setMonth(shiftMonth(month, 1))} className="rounded-lg border border-outline-variant bg-white px-3 py-1.5 text-sm font-semibold">›</button>
      </div>
      <p className="text-center text-xs text-on-surface-variant">
        ผ่านมา {elapsed} จาก {daysInMonth} วัน · คาดการณ์ = ยอดสะสม ÷ วันที่ผ่านมา × {daysInMonth}
      </p>

      {error && <p className="rounded-xl bg-error-container p-3 text-sm text-on-error-container">{error}</p>}
      {!loaded && !error && <p className="text-center text-sm text-on-surface-variant">กำลังโหลด...</p>}

      {loaded && !error && (
        <>
          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <Line label="รวมทั้ง 3 ร้าน" c={grand} elapsed={elapsed} bold />
          </div>
          {blocks.map((b) => (
            <div key={b.name} className="rounded-2xl bg-white p-4 shadow-sm">
              <div className="mb-1 flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={b.logo} alt={b.name} title={b.name} className="h-12 w-12 rounded-xl object-cover" />
                <h2 className="sr-only">{b.name}</h2>
              </div>
              <div className="divide-y divide-outline-variant/50">
                {b.rows.map((r) => (
                  <Line key={r.channel} label={r.channel} c={r.c} elapsed={elapsed} />
                ))}
                <Line label="รวมทั้งร้าน" c={b.total} elapsed={elapsed} bold />
              </div>
            </div>
          ))}
        </>
      )}

      {profile && <CumulativeForm orgId={profile.orgId} today={today} onSaved={() => setRefresh((n) => n + 1)} />}
      {profile && <DailyForm orgId={profile.orgId} today={today} onSaved={() => setRefresh((n) => n + 1)} />}
      {canEdit && profile && (
        <TargetsForm key={`${month}-${refresh}`} orgId={profile.orgId} month={month} targets={targetOf} onSaved={() => setRefresh((n) => n + 1)} />
      )}
    </div>
  );
}
