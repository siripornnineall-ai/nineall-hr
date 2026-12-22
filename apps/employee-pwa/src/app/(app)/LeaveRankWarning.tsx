"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { createClient } from "@/lib/supabase/client";

interface MyLeaveRank {
  rank: number;
  per_month: number;
  company_avg: number;
}

// Private warning for someone in the company's top 5 leave takers this year (ลาป่วย + ลากิจ + ลาพักร้อน per month
// worked; migration 0201). Only the person themself sees it; nobody else's name or rank is shown. It disappears on
// its own once they drop out of the top 5.
export function LeaveRankWarning({ compact = false }: { compact?: boolean }) {
  const { profile } = useAuth();
  const supabase = useMemo(() => createClient(), []);
  const [me, setMe] = useState<MyLeaveRank | null>(null);

  useEffect(() => {
    if (!profile) return;
    supabase.rpc("get_my_leave_rank").then(({ data }) => {
      const row = (data as MyLeaveRank[] | null)?.[0];
      setMe(row ? { rank: Number(row.rank), per_month: Number(row.per_month), company_avg: Number(row.company_avg) } : null);
    });
  }, [profile, supabase]);

  if (!me) return null;
  const times = me.company_avg > 0 ? Math.round((me.per_month / me.company_avg) * 10) / 10 : null;

  return (
    <div className={`rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-900 ${compact ? "" : "mx-4 mt-4"}`}>
      <p className="flex items-center gap-1.5 text-sm font-bold">
        <span className="material-symbols-outlined text-[20px]">warning</span>
        คุณอยู่ในกลุ่ม 5 คนที่ลางานมากที่สุดของบริษัท
      </p>
      <p className="mt-1 text-xs leading-relaxed">
        ปีนี้คุณลาเฉลี่ย <b>{me.per_month} วัน/เดือน</b> ค่าเฉลี่ยของบริษัทคือ {me.company_avg} วัน/เดือน
        {times && times >= 1.1 ? ` (มากกว่า ${times} เท่า)` : ""}
      </p>
      <p className="mt-1 text-xs leading-relaxed">
        {compact
          ? "กรุณาพิจารณาความจำเป็นก่อนยื่นลา การลาบ่อยส่งผลต่องานของทีมและการประเมินผลงาน"
          : "การลาบ่อยส่งผลต่องานของทีมและการประเมินผลงาน หากมีปัญหาสุขภาพหรือเรื่องส่วนตัว คุยกับหัวหน้าหรือ HR ได้เลย"}
      </p>
      <p className="mt-1 text-[11px] text-amber-800/80">นับลาป่วย ลากิจ และลาพักร้อน (ไม่นับลาไม่รับค่าจ้าง) · ข้อความนี้เห็นเฉพาะคุณ</p>
    </div>
  );
}
