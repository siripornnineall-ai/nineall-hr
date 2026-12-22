"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/Badge";
import { Avatar } from "@/components/Avatar";
import { decideLeaveRequest, deleteLeaveRequestAction, updateLeaveRequestAction } from "./actions";

const ROLE_TH: Record<string, string> = { manager: "หัวหน้า", hr: "HR", super_admin: "ผู้บริหาร" };
const VOTE_TH: Record<string, string> = { approved: "✓", rejected: "✗", pending: "รอ", cancelled: "–" };

const STATUS_BADGE: Record<string, { tone: "success" | "warning" | "danger" | "neutral"; label: string }> = {
  pending: { tone: "warning", label: "รออนุมัติ" },
  approved: { tone: "success", label: "อนุมัติแล้ว" },
  rejected: { tone: "danger", label: "ปฏิเสธ" },
  cancelled: { tone: "neutral", label: "ยกเลิก" },
};

interface LeaveRowData {
  id: string;
  leaveTypeId: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  durationLabel: string;
  status: string;
  approvalStage: string;
  approvalsGiven?: number;
  deadline?: string | null;
  voided?: boolean;
  cancelledReason?: string | null;
  approvalsRequired?: number | null;
  votes?: { name: string; role: string; status: string }[];
  myVote?: string | null;
  managerName: string | null;
  managerDecision: string | null;
  managerComment: string | null;
  reason: string | null;
  delegateName?: string | null;
  employeeCode: string;
  employeeName: string;
  employeePhotoUrl: string | null;
}

export function LeaveRow({ row, leaveTypes }: { row: LeaveRowData; leaveTypes: { id: string; name_th: string }[] }) {
  const [editing, setEditing] = useState(false);
  const [leaveTypeId, setLeaveTypeId] = useState(row.leaveTypeId);
  const [startDate, setStartDate] = useState(row.startDate);
  const [endDate, setEndDate] = useState(row.endDate);
  const [totalDays, setTotalDays] = useState(String(row.totalDays));
  const [reason, setReason] = useState(row.reason ?? "");
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [isPending, startTransition] = useTransition();

  function confirmDelete() {
    setError(null);
    startTransition(async () => {
      const result = await deleteLeaveRequestAction(row.id);
      if (result?.error) {
        setError(result.error);
        setConfirmingDelete(false);
      }
    });
  }
  // While pending, the badge says whose turn it is in the two-step flow.
  const waitingOnManager = row.status === "pending" && row.approvalStage === "manager";
  const voting = row.status === "pending" && row.approvalStage === "voting";
  const alreadyVoted = voting && !!row.myVote && row.myVote !== "pending";
  const notAVoter = voting && !row.myVote;
  const badge =
    row.status === "pending"
      ? {
          tone: "warning" as const,
          label: voting ? `รออนุมัติ ${row.approvalsGiven ?? 0}/${row.approvalsRequired ?? 2}` : waitingOnManager ? "รอหัวหน้าอนุมัติ" : "รอ HR อนุมัติ",
        }
      : row.voided
        ? { tone: "neutral" as const, label: "โมฆะ (อนุมัติไม่ครบ)" }
        : (STATUS_BADGE[row.status] ?? { tone: "neutral" as const, label: row.status });

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateLeaveRequestAction(row.id, { leaveTypeId, startDate, endDate, totalDays, reason });
      if (result?.error) setError(result.error);
      else setEditing(false);
    });
  }

  function decide(decision: "approved" | "rejected") {
    setError(null);
    startTransition(async () => {
      const result = await decideLeaveRequest(row.id, decision);
      if (result?.error) setError(result.error);
    });
  }

  if (editing) {
    return (
      <tr>
        <td className="px-4 py-3" colSpan={7}>
          <div className="space-y-2">
            <p className="text-xs font-bold text-on-surface-variant">
              {row.employeeName} ({row.employeeCode})
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-on-surface-variant">ประเภทลา</label>
                <select value={leaveTypeId} onChange={(e) => setLeaveTypeId(e.target.value)} className="h-9 rounded-lg border border-outline-variant px-2 text-sm">
                  {leaveTypes.map((lt) => (
                    <option key={lt.id} value={lt.id}>
                      {lt.name_th}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-on-surface-variant">วันที่เริ่ม</label>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-9 rounded-lg border border-outline-variant px-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-on-surface-variant">วันที่สิ้นสุด</label>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-9 rounded-lg border border-outline-variant px-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-on-surface-variant">จำนวนวัน</label>
                <input
                  type="number"
                  step="0.5"
                  value={totalDays}
                  onChange={(e) => setTotalDays(e.target.value)}
                  className="h-9 w-20 rounded-lg border border-outline-variant px-2 text-sm"
                />
              </div>
              <div className="flex-1">
                <label className="mb-1 block text-xs font-semibold text-on-surface-variant">เหตุผล</label>
                <input value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 w-full rounded-lg border border-outline-variant px-2 text-sm" />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={save} disabled={isPending} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60">
                {isPending ? "กำลังบันทึก..." : "บันทึก"}
              </button>
              <button onClick={() => setEditing(false)} disabled={isPending} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-on-surface-variant">
                ยกเลิก
              </button>
              {error && <span className="text-xs font-semibold text-status-danger">{error}</span>}
            </div>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td className="px-4 py-3 font-semibold">
        <div className="flex items-center gap-2">
          <Avatar url={row.employeePhotoUrl} size={28} />
          <div>
            {row.employeeName}
            <div className="text-xs font-normal text-on-surface-variant">{row.employeeCode}</div>
          </div>
        </div>
      </td>
      <td className="px-4 py-3">{row.leaveTypeName}</td>
      <td className="px-4 py-3">
        {new Date(row.startDate).toLocaleDateString("th-TH")} - {new Date(row.endDate).toLocaleDateString("th-TH")}
      </td>
      <td className="px-4 py-3">{row.durationLabel}</td>
      <td className="max-w-[220px] truncate px-4 py-3" title={row.reason ?? ""}>
        {row.reason ?? "-"}
        {row.delegateName && <div className="mt-0.5 text-[11px] text-on-surface-variant">แทน: {row.delegateName}</div>}
      </td>
      <td className="px-4 py-3">
        <Badge tone={badge.tone}>{badge.label}</Badge>
        {row.status === "pending" && row.deadline && (
          <div className="mt-1 text-[11px] font-semibold text-status-warning">
            ภายใน {new Date(`${row.deadline}T00:00:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short" })} ไม่งั้นเป็นโมฆะ
          </div>
        )}
        {row.voided && row.cancelledReason && <div className="mt-1 text-[11px] text-on-surface-variant">{row.cancelledReason}</div>}
        {voting && (row.votes ?? []).length > 0 && (
          <div className="mt-1 space-y-0.5 text-[11px] text-on-surface-variant">
            {(row.votes ?? []).map((v, i) => (
              <div key={i} className={v.status === "approved" ? "text-status-success" : v.status === "rejected" ? "text-status-danger" : undefined}>
                {ROLE_TH[v.role] ?? v.role} {v.name}: {VOTE_TH[v.status] ?? v.status}
              </div>
            ))}
          </div>
        )}
        {waitingOnManager && row.managerName && <div className="mt-1 text-[11px] text-on-surface-variant">หัวหน้า: {row.managerName}</div>}
        {!voting && row.managerDecision === "approved" && (
          <div className="mt-1 text-[11px] text-status-success" title={row.managerComment ?? undefined}>
            หัวหน้า{row.managerName ? ` (${row.managerName})` : ""} อนุมัติแล้ว
          </div>
        )}
        {!voting && row.managerDecision === "rejected" && (
          <div className="mt-1 text-[11px] text-status-danger" title={row.managerComment ?? undefined}>
            หัวหน้า{row.managerName ? ` (${row.managerName})` : ""} ปฏิเสธ{row.managerComment ? `: ${row.managerComment}` : ""}
          </div>
        )}
      </td>
      <td className="px-4 py-3">
        <div className="flex justify-end gap-2">
          <button
            onClick={() => setEditing(true)}
            disabled={isPending}
            className="rounded-lg border border-outline-variant px-3 py-1.5 text-xs font-bold text-on-surface hover:bg-surface-variant/20 disabled:opacity-60"
          >
            แก้ไข
          </button>
          {voting && alreadyVoted && <span className="self-center text-xs font-semibold text-on-surface-variant">คุณลงความเห็นแล้ว</span>}
          {voting && notAVoter && <span className="self-center text-xs font-semibold text-on-surface-variant">ไม่ได้เป็นผู้อนุมัติ</span>}
          {row.status === "pending" && !alreadyVoted && !notAVoter && (
            <>
              <button onClick={() => decide("approved")} disabled={isPending} className="rounded-lg bg-green-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60">
                {waitingOnManager ? "อนุมัติแทนหัวหน้า" : "อนุมัติ"}
              </button>
              <button
                onClick={() => decide("rejected")}
                disabled={isPending}
                className="rounded-lg border border-red-600 px-3 py-1.5 text-xs font-bold text-red-600 disabled:opacity-60"
              >
                ปฏิเสธ
              </button>
            </>
          )}
          {confirmingDelete ? (
            <>
              <span className="self-center text-xs font-semibold text-status-danger">ลบใบลานี้?</span>
              <button onClick={confirmDelete} disabled={isPending} className="rounded-lg bg-status-danger px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60">
                {isPending ? "กำลังลบ..." : "ยืนยันลบ"}
              </button>
              <button onClick={() => setConfirmingDelete(false)} disabled={isPending} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-on-surface-variant">
                ยกเลิก
              </button>
            </>
          ) : (
            <button
              onClick={() => setConfirmingDelete(true)}
              disabled={isPending}
              className="rounded-lg border border-status-danger px-3 py-1.5 text-xs font-bold text-status-danger hover:bg-error-container/20 disabled:opacity-60"
            >
              ลบ
            </button>
          )}
        </div>
        {error && <p className="mt-1 text-right text-xs font-semibold text-status-danger">{error}</p>}
      </td>
    </tr>
  );
}
