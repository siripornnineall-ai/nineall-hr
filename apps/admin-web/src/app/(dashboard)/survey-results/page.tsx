import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Topbar } from "@/components/Topbar";

// Christmas 2569 anonymous happiness survey answers (migration 0202). get_xmas_survey_results() only answers for
// คุณนัน (employee 90016); it returns the answers in random order with no names and no dates.
interface Row {
  rating: number;
  liked: string | null;
  improve: string | null;
  total_answered: number;
  total_staff: number;
}

export default async function SurveyResultsPage() {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_xmas_survey_results");

  if (error) {
    return (
      <>
        <Topbar title="ผลแบบสอบถามความสุขในการทำงาน 2569" />
        <div className="p-4 md:p-8">
          <p className="rounded-2xl bg-surface-container p-6 text-center text-sm font-semibold text-on-surface-variant">หน้านี้เปิดได้เฉพาะคุณนัน</p>
        </div>
      </>
    );
  }

  const rows = (data ?? []) as Row[];
  const answered = rows.length > 0 ? Number(rows[0].total_answered) : 0;
  const staff = rows.length > 0 ? Number(rows[0].total_staff) : 0;
  const avg = rows.length > 0 ? Math.round((rows.reduce((s, r) => s + Number(r.rating), 0) / rows.length) * 100) / 100 : null;
  const perStar = [5, 4, 3, 2, 1].map((star) => ({ star, count: rows.filter((r) => Number(r.rating) === star).length }));
  const maxCount = Math.max(1, ...perStar.map((p) => p.count));
  const liked = rows.map((r) => r.liked?.trim()).filter((t): t is string => !!t);
  const improve = rows.map((r) => r.improve?.trim()).filter((t): t is string => !!t);

  return (
    <>
      <Topbar title="🎄 ผลแบบสอบถามความสุขในการทำงาน 2569" subtitle="ไม่ระบุตัวตน · ไม่มีชื่อ ไม่มีวันที่ · เรียงแบบสุ่ม" />
      <div className="space-y-6 p-4 md:p-8">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-2xl bg-white p-5 shadow-sm">
            <p className="text-xs text-on-surface-variant">ผู้ตอบ</p>
            <p className="mt-1 text-2xl font-bold text-on-surface">
              ตอบแล้ว {answered} จาก {staff} คน
            </p>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm">
            <p className="text-xs text-on-surface-variant">คะแนนความสุขเฉลี่ย</p>
            <p className="mt-1 text-2xl font-bold" style={{ color: "#b3122e" }}>
              {avg == null ? "-" : `${avg} / 5`}
            </p>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm">
            <p className="mb-2 text-xs text-on-surface-variant">จำนวนคนตามคะแนน</p>
            <ul className="space-y-1">
              {perStar.map((p) => (
                <li key={p.star} className="flex items-center gap-2 text-sm">
                  <span className="w-16 shrink-0 text-amber-500">{"★".repeat(p.star)}</span>
                  <span className="h-2.5 rounded-full" style={{ width: `${(p.count / maxCount) * 100}%`, minWidth: p.count ? 6 : 0, background: "#167a3a" }} />
                  <span className="ml-auto font-semibold text-on-surface">{p.count}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <TextList title="สิ่งที่ชอบ" emoji="💚" items={liked} />
          <TextList title="สิ่งที่อยากให้พัฒนา" emoji="🛠️" items={improve} />
        </div>
      </div>
    </>
  );
}

function TextList({ title, emoji, items }: { title: string; emoji: string; items: string[] }) {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <p className="mb-3 font-bold text-on-surface">
        {emoji} {title} <span className="text-sm font-normal text-on-surface-variant">({items.length})</span>
      </p>
      {items.length === 0 ? (
        <p className="text-sm text-on-surface-variant">ยังไม่มีคำตอบ</p>
      ) : (
        <ul className="space-y-2">
          {items.map((t, i) => (
            <li key={i} className="whitespace-pre-line rounded-xl bg-surface-container p-3 text-sm text-on-surface">
              {t}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
