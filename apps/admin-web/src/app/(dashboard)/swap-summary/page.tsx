import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Topbar } from "@/components/Topbar";
import { Badge } from "@/components/Badge";

// Read-only overview of who swapped which day off (both holiday swaps and regular day-off swaps),
// per calendar month. A request shows in a month if either of its two dates falls in it.

const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("th-TH", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function currentMonthKey(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date()).slice(0, 7);
}
function shiftMonthKey(k: string, delta: number): string {
  const [y, m] = k.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
function monthLabel(k: string): string {
  const [y, m] = k.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("th-TH", { month: "long", year: "numeric", timeZone: "UTC" });
}

const STATUS_BADGE: Record<string, { tone: "success" | "warning" | "danger" | "neutral"; label: string }> = {
  pending: { tone: "warning", label: "รออนุมัติ" },
  approved: { tone: "success", label: "อนุมัติแล้ว" },
  rejected: { tone: "danger", label: "ปฏิเสธ" },
};
const PERIOD_TH: Record<string, string> = { morning: "เช้า", afternoon: "บ่าย" };

interface Emp { employee_code: string; first_name: string; last_name: string }
interface Item {
  id: string;
  kind: "holiday" | "dayoff";
  emp: string;
  code: string;
  workDate: string;
  newOffDate: string;
  note: string | null;
  half: string | null;
  status: string;
}

export default async function SwapSummaryPage({ searchParams }: { searchParams: Promise<{ month?: string; all?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? (sp.month as string) : currentMonthKey();
  const showRejected = sp.all === "1";
  const [y, m] = month.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

  const supabase = await createClient();
  const [{ data: hs }, { data: ds }, { data: holidays }] = await Promise.all([
    supabase
      .from("holiday_swap_requests")
      .select("id, holiday_date, substitute_date, unit, period, status, employees!holiday_swap_requests_employee_id_fkey(employee_code, first_name, last_name)")
      .eq("org_id", user.orgId)
      .or(`and(holiday_date.gte.${start},holiday_date.lte.${end}),and(substitute_date.gte.${start},substitute_date.lte.${end})`)
      .limit(1000),
    supabase
      .from("day_off_swap_requests")
      .select("id, original_date, substitute_date, unit, period, status, employees!day_off_swap_requests_employee_id_fkey(employee_code, first_name, last_name)")
      .eq("org_id", user.orgId)
      .or(`and(original_date.gte.${start},original_date.lte.${end}),and(substitute_date.gte.${start},substitute_date.lte.${end})`)
      .limit(1000),
    supabase.from("company_holidays").select("holiday_date, name").eq("org_id", user.orgId),
  ]);
  const holidayName = new Map((holidays ?? []).map((h) => [h.holiday_date, h.name]));

  const items: Item[] = [
    ...(hs ?? []).map((r) => {
      const e = r.employees as unknown as Emp | null;
      return {
        id: r.id, kind: "holiday" as const, emp: e ? `${e.first_name} ${e.last_name}` : "-", code: e?.employee_code ?? "-",
        workDate: r.holiday_date, newOffDate: r.substitute_date, note: holidayName.get(r.holiday_date) ?? null,
        half: r.unit === "half_day" && r.period ? PERIOD_TH[r.period] : null, status: r.status,
      };
    }),
    ...(ds ?? []).map((r) => {
      const e = r.employees as unknown as Emp | null;
      return {
        id: r.id, kind: "dayoff" as const, emp: e ? `${e.first_name} ${e.last_name}` : "-", code: e?.employee_code ?? "-",
        workDate: r.original_date, newOffDate: r.substitute_date, note: null,
        half: r.unit === "half_day" && r.period ? PERIOD_TH[r.period] : null, status: r.status,
      };
    }),
  ]
    .filter((i) => showRejected || i.status !== "rejected")
    .sort((a, b) => a.workDate.localeCompare(b.workDate) || a.emp.localeCompare(b.emp, "th"));

  const approved = items.filter((i) => i.status === "approved").length;
  const pending = items.filter((i) => i.status === "pending").length;
  const q = (mo: string, all = showRejected) => `/swap-summary?month=${mo}${all ? "&all=1" : ""}`;

  return (
    <>
      <Topbar title="สรุปการสลับวันหยุด" subtitle="ใครสลับวันหยุดวันไหนบ้าง (วันหยุดนักขัตฤกษ์ + วันหยุดประจำ)" />
      <div className="space-y-4 p-4 md:p-8">
        <div className="flex flex-wrap items-center gap-3">
          <Link href={q(shiftMonthKey(month, -1))} className="rounded-lg border border-outline-variant bg-white px-3 py-1.5 text-sm font-semibold">‹</Link>
          <span className="min-w-[9rem] text-center text-base font-bold">{monthLabel(month)}</span>
          <Link href={q(shiftMonthKey(month, 1))} className="rounded-lg border border-outline-variant bg-white px-3 py-1.5 text-sm font-semibold">›</Link>
          <Link href={q(month, !showRejected)} className="ml-auto rounded-lg border border-outline-variant bg-white px-3 py-1.5 text-xs font-semibold">
            {showRejected ? "ซ่อนที่ปฏิเสธ" : "แสดงที่ปฏิเสธด้วย"}
          </Link>
        </div>
        <p className="text-sm text-on-surface-variant">
          ทั้งหมด {items.length} รายการ · อนุมัติแล้ว {approved} · รออนุมัติ {pending}
        </p>
        <div className="overflow-hidden rounded-xl border border-outline-variant bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container">
                  {["พนักงาน", "ประเภท", "วันที่มาทำงาน (แทน)", "วันหยุดใหม่", "สถานะ"].map((h) => (
                    <th key={h} className="whitespace-nowrap px-4 py-3 font-bold text-on-surface-variant">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {items.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-10 text-center text-on-surface-variant">เดือนนี้ไม่มีการสลับวันหยุด</td></tr>
                )}
                {items.map((i) => {
                  const b = STATUS_BADGE[i.status] ?? { tone: "neutral" as const, label: i.status };
                  return (
                    <tr key={`${i.kind}-${i.id}`}>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold">
                        {i.emp}
                        <div className="text-xs font-normal text-on-surface-variant">{i.code}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{i.kind === "holiday" ? "วันหยุดนักขัตฤกษ์" : "วันหยุดประจำ"}</td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {fmtDate(i.workDate)}
                        {i.note && <div className="text-xs text-on-surface-variant">{i.note}</div>}
                        {i.half && <div className="text-xs text-on-surface-variant">ครึ่งวัน ({i.half})</div>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{fmtDate(i.newOffDate)}</td>
                      <td className="px-4 py-3"><Badge tone={b.tone}>{b.label}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
