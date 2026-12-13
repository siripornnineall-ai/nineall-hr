import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Topbar } from "@/components/Topbar";
import { TaskBoardAdmin } from "./TaskBoardAdmin";

// Department task boards + performance % (owner 2026-11-13). HR / admin choose each department's head, see every
// board and the scores of all departments; only the department head approves cards (enforced in the database).
export default async function GoalsPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const canManage = ["super_admin", "hr"].includes(user.role);

  const [{ data: departments }, { data: employees }, { data: me }, { data: extraDepts }] = await Promise.all([
    supabase.from("departments").select("id, name, head_employee_id").eq("org_id", user.orgId).is("deleted_at", null).order("name"),
    supabase
      .from("employees")
      .select("id, employee_code, first_name, last_name, nickname, department_id")
      .eq("org_id", user.orgId)
      .is("deleted_at", null)
      .in("employment_status", ["active", "probation"])
      .order("employee_code"),
    // the reviewer (checks every card in every department) — see migration 0159
    user.employeeId ? supabase.from("employees").select("task_reviewer").eq("id", user.employeeId).maybeSingle() : Promise.resolve({ data: null }),
    // people who also work in another department (e.g. HR + accounting)
    supabase.from("employee_departments").select("employee_id, department_id").eq("org_id", user.orgId),
  ]);

  return (
    <>
      <Topbar title="บอร์ดงาน & KPI" subtitle="งานของแต่ละแผนกแบบ Trello · หัวหน้าแผนกเป็นผู้อนุมัติ · คะแนนผลงานเป็น %" />
      <div className="space-y-4 p-4 md:p-8">
        {canManage && (
          <Link
            href="/goals/sales-forecast"
            className="flex items-center justify-between rounded-xl border border-outline-variant bg-white px-5 py-4 shadow-sm transition-colors hover:bg-surface-container"
          >
            <span className="flex items-center gap-3">
              <span className="material-symbols-outlined text-primary">trending_up</span>
              <span>
                <span className="block text-sm font-bold">พยากรณ์ยอดขาย</span>
                <span className="block text-xs text-on-surface-variant">เป้ายอดขายรายเดือนของ 3 ร้าน เทียบยอดสะสม และคาดการณ์สิ้นเดือน</span>
              </span>
            </span>
            <span className="material-symbols-outlined text-on-surface-variant">chevron_right</span>
          </Link>
        )}
        <TaskBoardAdmin
          orgId={user.orgId}
          myEmployeeId={user.employeeId}
          canManage={canManage}
          isReviewer={!!(me as { task_reviewer?: boolean } | null)?.task_reviewer}
          departments={departments ?? []}
          employees={employees ?? []}
          extraDepts={extraDepts ?? []}
        />
      </div>
    </>
  );
}
