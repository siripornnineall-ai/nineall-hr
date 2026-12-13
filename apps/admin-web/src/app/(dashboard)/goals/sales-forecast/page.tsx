import Link from "next/link";
import { requireRole, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Topbar } from "@/components/Topbar";
import { Badge } from "@/components/Badge";
import { DailySalesForm, TargetsForm } from "./SalesForms";
import { SHOPS } from "./shops";

// Month-end forecast per shop / channel: actual so far ÷ days elapsed × days in month, compared with the monthly target.
// The target of a channel carries over from the latest earlier month that has one.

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
  paceNow: number;
}

function calc(target: number, actual: number, elapsed: number, daysInMonth: number): Calc {
  const remaining = daysInMonth - elapsed;
  return {
    target,
    actual,
    projected: elapsed > 0 ? (actual / elapsed) * daysInMonth : 0,
    needPerDay: remaining > 0 ? Math.max(0, target - actual) / remaining : null,
    paceNow: elapsed > 0 ? actual / elapsed : 0,
  };
}

function status(c: Calc, elapsed: number): { tone: "success" | "warning" | "danger" | "neutral"; label: string } {
  if (c.target <= 0) return { tone: "neutral", label: "ไม่มีเป้า" };
  if (c.actual >= c.target) return { tone: "success", label: "ถึงเป้าแล้ว" };
  if (elapsed === 0) return { tone: "neutral", label: "ยังไม่เริ่ม" };
  const ratio = c.projected / c.target;
  if (ratio >= 1) return { tone: "success", label: "คาดว่าถึงเป้า" };
  if (ratio >= 0.9) return { tone: "warning", label: "เฉียดเป้า" };
  return { tone: "danger", label: "คาดว่าไม่ถึง" };
}

export default async function SalesForecastPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireUser();
  requireRole(user, ["super_admin", "hr"]);
  const sp = await searchParams;
  const today = bangkokToday();
  const thisMonth = today.slice(0, 7);
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? (sp.month as string) : thisMonth;
  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const start = `${month}-01`;
  const end = `${month}-${String(daysInMonth).padStart(2, "0")}`;
  const elapsed = month < thisMonth ? daysInMonth : month === thisMonth ? Number(today.slice(8, 10)) : 0;

  const supabase = await createClient();
  const [{ data: targetRows }, { data: salesRows }] = await Promise.all([
    supabase.from("sales_targets").select("shop, channel, month, target_amount").eq("org_id", user.orgId).lte("month", start).order("month", { ascending: false }),
    supabase.from("daily_sales").select("shop, channel, sale_date, amount").eq("org_id", user.orgId).gte("sale_date", start).lte("sale_date", end).limit(2000),
  ]);

  const targetOf: Record<string, number> = {};
  const targetMonth: Record<string, string> = {};
  for (const r of targetRows ?? []) {
    const k = `${r.shop}|${r.channel}`;
    if (!(k in targetOf)) {
      targetOf[k] = Number(r.target_amount);
      targetMonth[k] = String(r.month).slice(0, 7);
    }
  }
  const actualOf: Record<string, number> = {};
  for (const r of salesRows ?? []) {
    const k = `${r.shop}|${r.channel}`;
    actualOf[k] = (actualOf[k] ?? 0) + Number(r.amount);
  }
  const carried = Object.values(targetMonth).some((tm) => tm !== month);

  const shopBlocks = SHOPS.map((s) => {
    const rows = s.channels.map((c) => ({ channel: c, c: calc(targetOf[`${s.name}|${c}`] ?? 0, actualOf[`${s.name}|${c}`] ?? 0, elapsed, daysInMonth) }));
    const total = calc(
      rows.reduce((a, r) => a + r.c.target, 0),
      rows.reduce((a, r) => a + r.c.actual, 0),
      elapsed,
      daysInMonth
    );
    return { name: s.name, logo: s.logo, rows, total };
  });
  const grand = calc(
    shopBlocks.reduce((a, s) => a + s.total.target, 0),
    shopBlocks.reduce((a, s) => a + s.total.actual, 0),
    elapsed,
    daysInMonth
  );

  const Row = ({ label, c, bold }: { label: string; c: Calc; bold?: boolean }) => {
    const st = status(c, elapsed);
    const pct = c.target > 0 ? (c.actual / c.target) * 100 : 0;
    return (
      <tr className={bold ? "bg-surface-container font-bold" : ""}>
        <td className="whitespace-nowrap px-4 py-3">{label}</td>
        <td className="whitespace-nowrap px-4 py-3 text-right">{baht(c.target)}</td>
        <td className="whitespace-nowrap px-4 py-3 text-right">{baht(c.actual)}</td>
        <td className="whitespace-nowrap px-4 py-3 text-right">{pct.toFixed(0)}%</td>
        <td className="whitespace-nowrap px-4 py-3 text-right">{elapsed > 0 ? baht(c.projected) : "-"}</td>
        <td className="whitespace-nowrap px-4 py-3 text-right">{c.needPerDay === null ? "-" : baht(c.needPerDay)}</td>
        <td className="whitespace-nowrap px-4 py-3 text-right">{elapsed > 0 ? baht(c.paceNow) : "-"}</td>
        <td className="px-4 py-3"><Badge tone={st.tone}>{st.label}</Badge></td>
      </tr>
    );
  };

  const head = ["ช่องทาง", "เป้า (บาท)", "ยอดสะสม", "% เป้า", "คาดการณ์สิ้นเดือน", "ต้องขาย/วัน (ที่เหลือ)", "ขายได้เฉลี่ย/วัน", "สถานะ"];

  return (
    <>
      <Topbar title="พยากรณ์ยอดขาย" subtitle="ยอดสะสมเทียบเป้า และคาดการณ์ยอดสิ้นเดือนของแต่ละร้าน" />
      <div className="space-y-5 p-4 md:p-8">
        <Link href="/goals" className="inline-flex items-center gap-1 text-sm font-semibold text-primary">
          <span className="material-symbols-outlined text-[18px]">arrow_back</span> กลับไปหน้าบอร์ดงาน & KPI
        </Link>
        <Link
          href="/goals/sales-forecast/analysis"
          className="flex items-center justify-between rounded-xl border border-outline-variant bg-white px-5 py-4 shadow-sm transition-colors hover:bg-surface-container"
        >
          <span className="flex items-center gap-3">
            <span className="material-symbols-outlined text-primary">insights</span>
            <span>
              <span className="block text-sm font-bold">วิเคราะห์ยอดขายเชิงลึก</span>
              <span className="block text-xs text-on-surface-variant">นำเข้าไฟล์ Shopee / Lazada / TikTok / แอด Facebook แล้วดูสินค้า โฆษณา ค่าธรรมเนียม และข้อคิดเพื่อให้ถึงเป้า</span>
            </span>
          </span>
          <span className="material-symbols-outlined text-on-surface-variant">chevron_right</span>
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <Link href={`/goals/sales-forecast?month=${shiftMonth(month, -1)}`} className="rounded-lg border border-outline-variant bg-white px-3 py-1.5 text-sm font-semibold">‹</Link>
          <span className="min-w-[9rem] text-center text-base font-bold">{monthLabel(month)}</span>
          <Link href={`/goals/sales-forecast?month=${shiftMonth(month, 1)}`} className="rounded-lg border border-outline-variant bg-white px-3 py-1.5 text-sm font-semibold">›</Link>
          <span className="text-sm text-on-surface-variant">
            ผ่านมา {elapsed} จาก {daysInMonth} วัน · คาดการณ์ = ยอดสะสม ÷ จำนวนวันที่ผ่านมา × {daysInMonth}
          </span>
        </div>
        {carried && <p className="text-xs text-on-surface-variant">บางช่องทางยังไม่ได้ตั้งเป้าเดือนนี้ ระบบใช้เป้าของเดือนล่าสุดที่ตั้งไว้ (แก้ได้ที่ “ตั้งเป้าเดือนนี้”)</p>}

        <div className="rounded-xl border border-outline-variant bg-white p-5 shadow-sm">
          <p className="text-sm text-on-surface-variant">รวมทั้ง 3 ร้าน</p>
          <div className="mt-2 grid gap-4 text-sm md:grid-cols-4">
            <div><p className="text-on-surface-variant">เป้ารวม</p><p className="text-xl font-bold">{baht(grand.target)}</p></div>
            <div><p className="text-on-surface-variant">ยอดสะสม</p><p className="text-xl font-bold">{baht(grand.actual)} <span className="text-sm font-semibold text-on-surface-variant">({grand.target > 0 ? ((grand.actual / grand.target) * 100).toFixed(0) : 0}%)</span></p></div>
            <div><p className="text-on-surface-variant">คาดการณ์สิ้นเดือน</p><p className="text-xl font-bold">{elapsed > 0 ? baht(grand.projected) : "-"}</p></div>
            <div><p className="text-on-surface-variant">สถานะ</p><div className="mt-1"><Badge tone={status(grand, elapsed).tone}>{status(grand, elapsed).label}</Badge></div></div>
          </div>
        </div>

        {shopBlocks.map((s) => (
          <div key={s.name} className="overflow-hidden rounded-xl border border-outline-variant bg-white shadow-sm">
            <div className="flex items-center gap-3 px-4 pt-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.logo} alt={s.name} title={s.name} className="h-12 w-12 rounded-xl object-cover" />
              <h3 className="sr-only">{s.name}</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-outline-variant bg-surface-container">
                    {head.map((h, i) => (
                      <th key={h} className={`whitespace-nowrap px-4 py-3 font-bold text-on-surface-variant ${i > 0 && i < 7 ? "text-right" : ""}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {s.rows.map((r) => <Row key={r.channel} label={r.channel} c={r.c} />)}
                  <Row label="รวมทั้งร้าน" c={s.total} bold />
                </tbody>
              </table>
            </div>
          </div>
        ))}

        <DailySalesForm today={today} />
        <TargetsForm month={month} targets={targetOf} />
      </div>
    </>
  );
}
