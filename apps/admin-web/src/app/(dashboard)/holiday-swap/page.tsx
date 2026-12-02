import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Topbar } from "@/components/Topbar";
import { signAvatarUrls } from "@/lib/avatars";
import { HolidaySwapRow } from "./HolidaySwapRow";

export default async function HolidaySwapPage() {
  const user = await requireUser();
  const supabase = await createClient();

  const [{ data }, { data: holidays }] = await Promise.all([
    supabase
      .from("holiday_swap_requests")
      .select(
        "id, holiday_date, substitute_date, unit, period, reason, status, employees!holiday_swap_requests_employee_id_fkey(employee_code, first_name, last_name, photo_url)"
      )
      .eq("org_id", user.orgId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("company_holidays").select("holiday_date, name").eq("org_id", user.orgId),
  ]);

  const holidayNameByDate = new Map((holidays ?? []).map((h) => [h.holiday_date, h.name]));

  const signedByPath = await signAvatarUrls(
    supabase,
    (data ?? []).map((r) => (r.employees as unknown as { photo_url: string | null } | null)?.photo_url)
  );

  const rows = (data ?? []).map((r) => {
    const emp = r.employees as unknown as { employee_code: string; first_name: string; last_name: string; photo_url: string | null } | null;
    return {
      id: r.id,
      employeeCode: emp?.employee_code ?? "-",
      employeeName: emp ? `${emp.first_name} ${emp.last_name}` : "-",
      employeePhotoUrl: emp?.photo_url ? (signedByPath.get(emp.photo_url) ?? null) : null,
      holidayDate: r.holiday_date,
      holidayName: holidayNameByDate.get(r.holiday_date) ?? null,
      substituteDate: r.substitute_date,
      unit: r.unit,
      period: r.period,
      reason: r.reason,
      status: r.status,
    };
  });

  return (
    <>
      <Topbar title="สลับวันหยุดนักขัตฤกษ์" subtitle="คำขอสลับวันหยุดนักขัตฤกษ์ทั้งหมด" />
      <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "รออนุมัติ", n: rows.filter((r) => r.status === "pending").length, cls: "text-amber-600 bg-amber-50" },
            { label: "อนุมัติแล้ว", n: rows.filter((r) => r.status === "approved").length, cls: "text-green-700 bg-green-50" },
            { label: "ปฏิเสธ", n: rows.filter((r) => r.status === "rejected").length, cls: "text-red-600 bg-red-50" },
          ].map((c) => (
            <div key={c.label} className={`rounded-2xl p-4 ${c.cls}`}>
              <div className="text-2xl font-extrabold">{c.n}</div>
              <div className="text-xs font-semibold">{c.label}</div>
            </div>
          ))}
        </div>
        {rows.length === 0 && (
          <div className="rounded-2xl border border-outline-variant bg-white py-12 text-center text-on-surface-variant">ยังไม่มีคำขอสลับวันหยุดนักขัตฤกษ์</div>
        )}
        <div className="space-y-3">
          {rows.map((r) => (
            <HolidaySwapRow key={r.id} row={r} />
          ))}
        </div>
      </div>
    </>
  );
}
