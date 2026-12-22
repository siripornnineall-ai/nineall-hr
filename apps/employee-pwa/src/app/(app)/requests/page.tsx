"use client";

import { formatLeaveDuration } from "@/lib/leaveDuration";
import { useCallback, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useAuth } from "@/lib/AuthContext";
import { createClient } from "@/lib/supabase/client";
import { t, useT } from "@/lib/i18n";

interface RequestRow {
  id: string;
  kind: "leave" | "overtime";
  title: string;
  detail: string;
  status: string;
  stage: string | null;
  createdAt: string;
}

const STATUS_TH: Record<string, string> = { pending: t("รออนุมัติ"), approved: t("อนุมัติแล้ว"), rejected: t("ปฏิเสธ"), cancelled: t("ยกเลิก") };
// Leave is approved in two steps (หัวหน้า -> HR); while pending, say whose turn it is.
function statusLabel(status: string, stage: string | null): string {
  if (status === "pending" && stage === "manager") return t("รอหัวหน้าอนุมัติ");
  if (status === "pending" && stage === "hr") return t("รอ HR อนุมัติ");
  // 2-of-3 vote (migration 0184): stage comes in as "voting:<given>/<required>:<deadline YYYY-MM-DD>"
  if (status === "pending" && stage?.startsWith("voting")) {
    const [, count, deadline] = stage.split(":");
    const by = deadline
      ? ` · ${t("ภายใน")} ${new Date(`${deadline}T00:00:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short" })}`
      : "";
    return `${t("รออนุมัติ")}${count ? ` (${count})` : ""}${by}`;
  }
  // migration 0188: not approved in time -> void
  if (status === "cancelled" && stage === "void") return t("เป็นโมฆะ (อนุมัติไม่ครบ)");
  return STATUS_TH[status] ?? status;
}
const STATUS_CLASS: Record<string, string> = {
  pending: "text-status-warning",
  approved: "text-status-success",
  rejected: "text-status-danger",
  cancelled: "text-on-surface-variant",
};

export default function RequestsPage() {
  const { t } = useT();
  const { profile } = useAuth();
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    if (!profile) return;
    const [{ data: leave }, { data: ot }] = await Promise.all([
      supabase
        .from("leave_requests")
        .select("id, start_date, end_date, total_days, unit, start_time, end_time, status, approval_stage, approvals_given, approvals_required, approval_deadline, cancelled_reason, created_at, leave_types(name_th)")
        .eq("employee_id", profile.employeeId)
        .order("created_at", { ascending: false })
        .limit(30),
      supabase
        .from("overtime_requests")
        .select("id, work_date, requested_hours, status, created_at")
        .eq("employee_id", profile.employeeId)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

    const leaveRows: RequestRow[] = (leave ?? []).map((r) => ({
      id: r.id,
      kind: "leave",
      title: (r.leave_types as unknown as { name_th: string } | null)?.name_th ?? t("ลางาน"),
      detail: `${r.start_date} - ${r.end_date} (${formatLeaveDuration(r.unit as string | null, Number(r.total_days), r.start_time as string | null, r.end_time as string | null)})`,
      status: r.status,
      stage: r.status === "cancelled" && r.cancelled_reason?.startsWith("โมฆะ") ? "void" : r.approval_stage === "voting" ? `voting:${r.approvals_given ?? 0}/${r.approvals_required ?? 2}:${r.approval_deadline ?? ""}` : r.approval_stage,
      createdAt: r.created_at,
    }));
    const otRows: RequestRow[] = (ot ?? []).map((r) => ({
      id: r.id,
      kind: "overtime",
      title: "ทำงานล่วงเวลา (OT)",
      detail: `${new Date(r.work_date).toLocaleDateString("th-TH")} (${r.requested_hours} ${t("ชม.")})`,
      status: r.status,
      stage: null,
      createdAt: r.created_at,
    }));

    setRows([...leaveRows, ...otRows].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)));
    setLoaded(true);
  }, [profile, supabase]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="safe-top space-y-4 px-4 pb-6 pt-4">
      <h1 className="text-lg font-bold text-primary">{t("คำขอทั้งหมด")}</h1>
      {loaded && rows.length === 0 && <p className="text-sm text-on-surface-variant">{t("ยังไม่มีคำขอ")}</p>}
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={`${r.kind}-${r.id}`} className="flex items-center gap-3 rounded-2xl bg-white p-3.5 shadow-[0_4px_20px_rgba(0,0,0,0.05)]">
            <span className="material-symbols-outlined text-[20px] text-on-surface-variant">{r.kind === "leave" ? "event_note" : "timer"}</span>
            <div className="flex-1">
              <p className="font-semibold text-on-surface">{t(r.title)}</p>
              <p className="text-xs text-on-surface-variant">{r.detail}</p>
            </div>
            <span className={clsx("shrink-0 text-xs font-bold", STATUS_CLASS[r.status])}>{t(statusLabel(r.status, r.stage))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
