import Link from "next/link";
import { requireRole, requireUser } from "@/lib/auth";
import { Topbar } from "@/components/Topbar";
import { AnalysisClient } from "./AnalysisClient";

// Sales analysis dashboard (owner 2026-12-13): upload marketplace / ads exports, then explore sales, products, ads and fees.
// Admin / HR only — ad spend, product and fee data are not shown to ordinary employees.
export default async function SalesAnalysisPage() {
  const user = await requireUser();
  requireRole(user, ["super_admin", "hr"]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  return (
    <>
      <Topbar title="วิเคราะห์ยอดขาย" subtitle="สินค้า · โฆษณา · ค่าธรรมเนียม · ข้อคิดเพื่อให้ถึงเป้า" />
      <div className="px-4 pt-4 md:px-8 md:pt-6">
        <Link href="/goals/sales-forecast" className="inline-flex items-center gap-1 text-sm font-semibold text-primary">
          <span className="material-symbols-outlined text-[18px]">arrow_back</span> กลับไปพยากรณ์ยอดขาย
        </Link>
      </div>
      <AnalysisClient orgId={user.orgId} today={today} />
    </>
  );
}
