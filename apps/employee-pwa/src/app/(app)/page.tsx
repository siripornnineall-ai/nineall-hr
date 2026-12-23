"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/AuthContext";
import { createClient } from "@/lib/supabase/client";
import { countsTowardLeaveQuota } from "@/lib/leaveTypes";
import { LateLeaderboardCard, CookieLeaderboardCard } from "./LeaderboardCards";
import { NotesRow } from "./NotesRow";
import { AnnouncementBanner } from "./AnnouncementBanner";
import { BirthdayBanner } from "./BirthdayBanner";
import { LeaveRankWarning } from "./LeaveRankWarning";
import { XmasCard } from "./XmasCard";
import { NotificationBell } from "@/components/NotificationBell";
import { useT } from "@/lib/i18n";
import { currentOtCutoffMonthKey, getOtWindowFor } from "@/lib/otCutoff";

interface HomeStats {
  leaveDaysRemaining: number;
  otHoursThisMonth: number;
  pendingRequests: number;
  todayStatus: string | null;
  todayLateCovered: boolean;
  todayClockIn: string | null;
}

interface Holiday {
  id: string;
  name: string;
  holiday_date: string;
}

const STATUS_TH: Record<string, string> = {
  on_time: "ตรงเวลา",
  late: "มาสาย",
  early_leave: "ออกก่อนเวลา",
  absent: "ขาดงาน",
  holiday: "วันหยุด",
  leave: "ลา",
  work_from_home: "Work From Home",
  off_site: "นอกสถานที่",
  pending_offline: "รอซิงค์ข้อมูล",
};

export default function HomePage() {
  const { t } = useT();
  const { profile, signOut, loading: authLoading } = useAuth();
  const supabase = useMemo(() => createClient(), []);
  const [stats, setStats] = useState<HomeStats | null>(null);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [now, setNow] = useState(new Date());
  // หัวหน้างาน are ordinary 'employee' logins — whether someone reports to them is the only
  // thing that makes them an approver, so ask the database rather than checking the role.
  const [isLineManager, setIsLineManager] = useState(false);
  const [isOtApprover, setIsOtApprover] = useState(false);

  useEffect(() => {
    if (!profile) return;
    supabase.rpc("is_line_manager").then(({ data }) => setIsLineManager(data === true));
    supabase.rpc("is_ot_approver").then(({ data }) => setIsOtApprover(data === true));
  }, [profile, supabase]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const loadStats = useCallback(async () => {
    if (!profile) return;
    const today = new Date().toISOString().slice(0, 10);
    const year = new Date().getFullYear();
    // OT counts per the payroll cutoff (26th to 25th), net of un-made-up lateness.
    const otCycle = getOtWindowFor(profile.otCalendarMonth, currentOtCutoffMonthKey());

    const [balances, ot, leaveReq, otReq, todayAttendance, lateCycle] = await Promise.all([
      supabase.from("leave_balances").select("entitled_days, carried_over_days, used_days, pending_days, leave_types(code)").eq("employee_id", profile.employeeId).eq("year", year),
      supabase.from("overtime_requests").select("approved_hours").eq("employee_id", profile.employeeId).eq("status", "approved").gte("work_date", otCycle.start).lte("work_date", otCycle.end),
      supabase.from("leave_requests").select("id", { count: "exact", head: true }).eq("employee_id", profile.employeeId).eq("status", "pending"),
      supabase.from("overtime_requests").select("id", { count: "exact", head: true }).eq("employee_id", profile.employeeId).eq("status", "pending"),
      supabase.from("attendance_records").select("status, clock_in_server_at").eq("employee_id", profile.employeeId).eq("work_date", today).maybeSingle(),
      supabase.from("attendance_records").select("late_minutes").eq("employee_id", profile.employeeId).eq("status", "late").gt("late_minutes", 0).gte("work_date", otCycle.start).lte("work_date", otCycle.end),
    ]);

    // "Late" is shown as on time only when approved OT covers it (staff on that rule).
    let todayLateCovered = false;
    if (profile.hideLateStatus && todayAttendance.data?.status === "late") {
      const { data: covered } = await supabase.rpc("late_covered_dates", { p_employee_id: profile.employeeId, p_from: today, p_to: today });
      todayLateCovered = (covered ?? []).length > 0;
    }

    const leaveDaysRemaining = (balances.data ?? [])
      .filter((b) => countsTowardLeaveQuota((b.leave_types as unknown as { code: string } | null)?.code))
      .reduce((sum, b) => sum + Number(b.entitled_days) + Number(b.carried_over_days) - Number(b.used_days) - Number(b.pending_days), 0);
    const otGross = (ot.data ?? []).reduce((sum, o) => sum + Number(o.approved_hours ?? 0), 0);
    const lateMinutes = (lateCycle.data ?? []).reduce((sum, r) => sum + (r.late_minutes ?? 0), 0);
    const otHours = Math.max(0, Math.round((otGross - lateMinutes / 60) * 100) / 100);

    setStats({
      leaveDaysRemaining: Math.round(leaveDaysRemaining * 100) / 100,
      otHoursThisMonth: otHours,
      pendingRequests: (leaveReq.count ?? 0) + (otReq.count ?? 0),
      todayStatus: todayAttendance.data?.status ?? null,
      todayLateCovered,
      todayClockIn: todayAttendance.data?.clock_in_server_at ?? null,
    });
  }, [profile, supabase]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    if (!profile) return;
    supabase
      .from("company_holidays")
      .select("id, name, holiday_date")
      .eq("org_id", profile.orgId)
      .gte("holiday_date", new Date().toISOString().slice(0, 10))
      .order("holiday_date")
      .limit(5)
      .then(({ data }) => setHolidays(data ?? []));
  }, [profile, supabase]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <span className="material-symbols-outlined animate-spin text-4xl text-primary">progress_activity</span>
      </div>
    );
  }

  return (
    <div>
      <BirthdayBanner />
      <AnnouncementBanner />
      <header className="safe-top rounded-b-3xl bg-primary-container px-5 pb-7 pt-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/20">
              {profile?.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={profile.photoUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="material-symbols-outlined text-[24px] text-white">person</span>
              )}
            </span>
            <div>
              <p className="text-lg font-bold text-white">{profile?.fullName ?? "-"}</p>
              <p className="text-xs text-white/85">{profile?.jobTitle ?? ""}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="text-2xl font-bold text-white">{now.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false })}</p>
              <p className="text-xs text-white/80">{now.toLocaleDateString("th-TH")}</p>
            </div>
            <NotificationBell />
          </div>
        </div>
      </header>
      <LeaveRankWarning />

      <div className="-mt-4 space-y-4 px-4">
        <NotesRow />

        <XmasCard />

        <div className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-[0_4px_20px_rgba(0,0,0,0.05)]">
          <span
            className="material-symbols-outlined text-[24px]"
            style={{ color: stats?.todayClockIn ? "var(--color-status-success)" : "var(--color-on-surface-variant)" }}
          >
            {stats?.todayClockIn ? "check_circle" : "schedule"}
          </span>
          <div className="flex-1">
            <p className="text-sm font-semibold text-on-surface">
              {stats?.todayClockIn
                ? `${t("เข้างานวันนี้:")} ${new Date(stats.todayClockIn).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" })}`
                : t("ยังไม่ลงเวลาเข้างานวันนี้")}
            </p>
            {stats?.todayStatus && <p className="mt-0.5 text-sm font-bold text-status-success">{t(STATUS_TH[stats.todayStatus === "late" && stats.todayLateCovered ? "on_time" : stats.todayStatus] ?? stats.todayStatus)}</p>}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <StatCard href="/leave/balances" icon="event_available" color="var(--color-tertiary)" label={t("วันลาคงเหลือ")} value={`${stats?.leaveDaysRemaining ?? "-"} ${t("วัน")}`} />
          <StatCard href="/overtime" icon="timer" color="var(--color-secondary)" label={t("OT เดือนนี้")} value={`${stats?.otHoursThisMonth ?? 0} ${t("ชม.")}`} />
          <StatCard href="/requests" icon="pending_actions" color="var(--color-status-warning)" label={t("คำขอรออนุมัติ")} value={`${stats?.pendingRequests ?? 0} ${t("รายการ")}`} />
        </div>

        <div className="flex gap-3">
          <Link href="/attendance" className="flex flex-1 flex-col items-center gap-1 rounded-2xl bg-primary py-4 text-white">
            <span className="material-symbols-outlined text-[22px]">fingerprint</span>
            <span className="text-xs font-bold">{t("ลงเวลาเข้า-ออก")}</span>
          </Link>
          <Link href="/leave" className="flex flex-1 flex-col items-center gap-1 rounded-2xl bg-secondary py-4 text-white">
            <span className="material-symbols-outlined text-[22px]">event_note</span>
            <span className="text-xs font-bold">{t("ขอลางาน")}</span>
          </Link>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <QuickLink href="/reimbursement" icon="receipt_long" label={t("เบิกเงิน")} />
          <QuickLink href="/shift-swap" icon="swap_horiz" label={t("สลับกะ")} />
          <QuickLink href="/holiday-swap" icon="event_repeat" label={t("สลับวันหยุด นขต.")} />
          <QuickLink href="/day-off-swap" icon="published_with_changes" label={t("สลับวันหยุดประจำ")} />
          <QuickLink href="/ot-roster" icon="event_available" label={t("บอร์ดเวร OT")} />
          <QuickLink href="/calendar" icon="calendar_month" label={t("ปฏิทิน")} />
          <QuickLink href="/certificate" icon="workspace_premium" label={t("ใบรับรอง")} />
          <QuickLink href="/colleagues" icon="groups" label={t("เพื่อนร่วมงาน")} />
          <QuickLink href="/goals" icon="flag" label={t("เป้าหมาย & KPI")} />
          {(profile?.role === "super_admin" || profile?.role === "hr" || isLineManager) && (
            <QuickLink href="/leave-approvals" icon="assignment_turned_in" label={t("อนุมัติการลา")} />
          )}
          {(profile?.role === "super_admin" || profile?.role === "hr" || isOtApprover) && <QuickLink href="/ot-approvals" icon="timer" label={t("อนุมัติ OT")} />}
        </div>

        <LateLeaderboardCard />
        <CookieLeaderboardCard />

        {holidays.length > 0 && (
          <div className="rounded-2xl bg-white p-4 shadow-[0_4px_20px_rgba(0,0,0,0.05)]">
            <p className="mb-3 text-sm font-bold text-on-surface">{t("วันหยุดที่กำลังจะมาถึง")}</p>
            <ul className="space-y-3">
              {holidays.map((h) => {
                const d = new Date(h.holiday_date);
                return (
                  <li key={h.id} className="flex items-center gap-3">
                    <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-full bg-primary-container text-white">
                      <span className="text-xl font-bold leading-none">{d.getDate()}</span>
                      <span className="mt-0.5 text-[11px] font-semibold leading-none">{d.toLocaleDateString("th-TH", { month: "short" })}</span>
                    </div>
                    <div>
                      <p className="text-sm text-on-surface">{h.name}</p>
                      <p className="text-xs text-on-surface-variant">
                        {d.toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" })}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button onClick={() => signOut()} className="text-xs font-semibold text-status-danger">
            {t("ออกจากระบบ")}
          </button>
        </div>
      </div>
    </div>
  );
}

function StatCard({ href, icon, color, label, value }: { href: string; icon: string; color: string; label: string; value: string }) {
  return (
    <Link href={href} className="block rounded-2xl bg-white p-3 shadow-[0_4px_20px_rgba(0,0,0,0.05)] active:scale-95 transition-transform">
      <span className="material-symbols-outlined text-[18px]" style={{ color }}>
        {icon}
      </span>
      <p className="mt-1.5 text-[10px] leading-tight text-on-surface-variant">{label}</p>
      <p className="mt-0.5 text-sm font-bold leading-tight text-on-surface">{value}</p>
    </Link>
  );
}

function QuickLink({ href, icon, label }: { href: string; icon: string; label: string }) {
  return (
    <Link
      href={href}
      className="flex flex-col items-center gap-1 rounded-2xl bg-white py-3 text-on-surface shadow-[0_4px_20px_rgba(0,0,0,0.05)] active:scale-95 transition-transform"
    >
      <span className="material-symbols-outlined text-[20px] text-primary">{icon}</span>
      <span className="text-[10px] font-bold">{label}</span>
    </Link>
  );
}
