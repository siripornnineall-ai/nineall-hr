"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/Badge";
import { Avatar } from "@/components/Avatar";
import { SwapEditForm } from "@/components/SwapEditForm";
import { decideDayOffSwapRequest, deleteDayOffSwapRequestAction, updateDayOffSwapRequestAction } from "./actions";

const STATUS_BADGE: Record<string, { tone: "success" | "warning" | "danger" | "neutral"; label: string }> = {
  pending: { tone: "warning", label: "รออนุมัติ" },
  approved: { tone: "success", label: "อนุมัติแล้ว" },
  rejected: { tone: "danger", label: "ปฏิเสธ" },
};

interface RowData {
  id: string;
  employeeCode: string;
  employeeName: string;
  employeePhotoUrl: string | null;
  originalDate: string | null;
  substituteDate: string;
  unit: string;
  period: string | null;
  reason: string | null;
  status: string;
}

const PERIOD_TH: Record<string, string> = { morning: "เช้า", afternoon: "บ่าย" };

export function DayOffSwapRow({ row }: { row: RowData }) {
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [isPending, startTransition] = useTransition();
  const badge = STATUS_BADGE[row.status] ?? { tone: "neutral" as const, label: row.status };

  function decide(decision: "approved" | "rejected") {
    setError(null);
    startTransition(async () => {
      try {
        await decideDayOffSwapRequest(row.id, decision);
      } catch (e) {
        setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
      }
    });
  }

  function confirmDelete() {
    setError(null);
    startTransition(async () => {
      const result = await deleteDayOffSwapRequestAction(row.id);
      if (result?.error) setError(result.error);
      else setConfirmingDelete(false);
    });
  }

  const fmt = (d: string) => new Date(d).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
  const half = row.unit === "half_day" && row.period ? `ครึ่งวัน${PERIOD_TH[row.period]}` : null;
  const accent = row.status === "pending" ? "border-l-amber-400" : row.status === "approved" ? "border-l-green-500" : "border-l-red-400";

  return (
    <>
    <div className={`rounded-2xl border border-outline-variant border-l-4 ${accent} bg-white p-4 shadow-sm transition hover:shadow-md`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Avatar url={row.employeePhotoUrl} size={44} />
          <div>
            <div className="font-bold text-on-surface">{row.employeeName}</div>
            <div className="text-xs text-on-surface-variant">รหัส {row.employeeCode}</div>
          </div>
        </div>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </div>

      <div className="mt-4 grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr]">
        <div className="rounded-xl bg-surface-container-low p-3">
          <div className="text-xs font-semibold text-on-surface-variant">ทำงานแทนในวันหยุดเดิม</div>
          {row.originalDate ? (
            <>
              <div className="mt-1 text-base font-bold">{fmt(row.originalDate)}</div>
              {half && <div className="text-xs text-on-surface-variant">{half}</div>}
            </>
          ) : (
            <div className="mt-1 text-sm text-on-surface-variant">ไม่มี (ขอวันหยุดตรง)</div>
          )}
        </div>
        <div className="flex items-center justify-center text-2xl text-on-surface-variant">
          <span className="material-symbols-outlined rotate-90 md:rotate-0">arrow_forward</span>
        </div>
        <div className="rounded-xl bg-primary/5 p-3">
          <div className="text-xs font-semibold text-primary">วันหยุดใหม่</div>
          <div className="mt-1 text-base font-bold">{fmt(row.substituteDate)}</div>
          {half && <div className="text-xs text-on-surface-variant">หยุดช่วง{PERIOD_TH[row.period!]} (มาทำงานอีกครึ่งวันตามปกติ)</div>}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-on-surface-variant">
          <span className="font-semibold">เหตุผล:</span> {row.reason ?? "-"}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          {row.status === "pending" && (
            <>
              <button onClick={() => decide("approved")} disabled={isPending} className="rounded-lg bg-green-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-green-700 disabled:opacity-60">
                อนุมัติ
              </button>
              <button
                onClick={() => decide("rejected")}
                disabled={isPending}
                className="rounded-lg border border-red-600 px-4 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-60"
              >
                ปฏิเสธ
              </button>
            </>
          )}
          {confirmingDelete ? (
            <>
              <span className="self-center text-xs font-semibold text-status-danger">
                {row.status === "approved" ? "ลบและคืนตารางวันหยุด/วันทำงาน?" : "ลบคำขอนี้?"}
              </span>
              <button onClick={confirmDelete} disabled={isPending} className="rounded-lg bg-status-danger px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60">
                {isPending ? "กำลังลบ..." : "ยืนยันลบ"}
              </button>
              <button onClick={() => setConfirmingDelete(false)} disabled={isPending} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-on-surface-variant">
                ยกเลิก
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => setEditing(true)}
                disabled={isPending || editing}
                className="rounded-lg border border-outline-variant px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/10 disabled:opacity-60"
              >
                แก้ไข
              </button>
              <button
                onClick={() => setConfirmingDelete(true)}
                disabled={isPending}
                className="rounded-lg border border-outline-variant px-3 py-1.5 text-xs font-bold text-status-danger hover:bg-status-danger/10 disabled:opacity-60"
              >
                ลบ
              </button>
            </>
          )}
        </div>
      </div>
      {error && <p className="mt-2 text-right text-xs font-semibold text-status-danger">{error}</p>}
    </div>
    {editing && (
      <div className="-mt-2 rounded-2xl border border-outline-variant bg-white p-4">
          <SwapEditForm
            firstLabel="วันหยุดเดิมที่ทำงานแทน"
            firstOptional
            substituteLabel="วันที่หยุดแทน"
            approved={row.status === "approved"}
            initial={{
              firstDate: row.originalDate ?? "",
              substituteDate: row.substituteDate,
              unit: row.unit === "half_day" ? "half_day" : "full_day",
              period: row.period === "morning" || row.period === "afternoon" ? row.period : null,
              reason: row.reason ?? "",
            }}
            onSave={async (v) => {
              const result = await updateDayOffSwapRequestAction(row.id, v);
              if (!result?.error) setEditing(false);
              return result;
            }}
            onCancel={() => setEditing(false)}
          />
      </div>
    )}
    </>
  );
}
