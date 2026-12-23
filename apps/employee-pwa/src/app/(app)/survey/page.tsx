"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/AuthContext";
import { createClient } from "@/lib/supabase/client";
import { XMAS_GREEN, XMAS_RED } from "../XmasCard";

// Anonymous Christmas 2569 happiness survey (migration 0202). One answer per person; the answer is stored without
// any link to who sent it, and only คุณนัน can read the answers (admin web /survey-results).
const OPENS_AT = new Date("2026-12-25T09:05:00+07:00");

type View = "loading" | "before" | "closed" | "form" | "thanks";

export default function SurveyPage() {
  const { profile } = useAuth();
  const supabase = useMemo(() => createClient(), []);
  const [view, setView] = useState<View>("loading");
  const [rating, setRating] = useState(0);
  const [liked, setLiked] = useState("");
  const [improve, setImprove] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    supabase.rpc("get_my_xmas_survey_status").then(({ data }) => {
      const row = (data as { is_open: boolean; submitted: boolean }[] | null)?.[0];
      if (row?.submitted) setView("thanks");
      else if (row?.is_open) setView("form");
      else setView(new Date() < OPENS_AT ? "before" : "closed");
    });
  }, [profile, supabase]);

  async function submit() {
    if (rating < 1) {
      setError("กรุณาให้คะแนน 1-5");
      return;
    }
    setError(null);
    setSending(true);
    const { error: err } = await supabase.rpc("submit_xmas_survey", { p_rating: rating, p_liked: liked, p_improve: improve });
    setSending(false);
    if (err) {
      setError(err.message);
      return;
    }
    setView("thanks");
  }

  return (
    <div>
      <header className="safe-top rounded-b-3xl px-5 pb-6 pt-4 text-white" style={{ background: `linear-gradient(135deg, ${XMAS_RED} 0%, #7a0c1f 100%)` }}>
        <div className="flex items-center gap-3">
          <Link href="/" className="material-symbols-outlined text-[24px] text-white" aria-label="กลับ">
            arrow_back
          </Link>
          <div className="flex-1">
            <h1 className="text-lg font-bold leading-snug">🎄 แบบสอบถามความสุขในการทำงาน 2569</h1>
            <p className="mt-0.5 text-xs text-white/85">ตอบได้คนละ 1 ครั้ง · ถึง 31 ธ.ค. 2569</p>
          </div>
          <span className="text-4xl leading-none" aria-hidden="true">
            🎅
          </span>
        </div>
        <p className="mt-2 flex justify-end gap-3 text-xs text-white/60" aria-hidden="true">
          <span>❄</span>
          <span>❄</span>
          <span>❄</span>
        </p>
      </header>

      <div className="space-y-4 p-4">
        {view === "loading" && (
          <div className="flex justify-center py-10">
            <span className="material-symbols-outlined animate-spin text-4xl" style={{ color: XMAS_RED }}>
              progress_activity
            </span>
          </div>
        )}

        {view === "before" && <Message emoji="⛄" text="แบบสอบถามจะเปิดวันที่ 25 ธ.ค. 2569 เวลา 09:05" />}
        {view === "closed" && <Message emoji="🎄" text="แบบสอบถามปิดแล้ว ขอบคุณทุกคนนะ" />}
        {view === "thanks" && <Message emoji="🎁" text="ขอบคุณที่ตอบแบบสอบถามนะ 🎁" />}

        {view === "form" && (
          <>
            <div className="rounded-2xl border p-4 text-sm leading-relaxed" style={{ borderColor: "#b7dfc3", background: "#e8f5ec", color: XMAS_GREEN }}>
              🔒 คำตอบของคุณไม่ระบุตัวตน ระบบไม่บันทึกว่าใครตอบอะไร คุณนันเท่านั้นที่จะเห็นคำตอบ (แบบรวม ไม่มีชื่อ) กล้าแสดงความคิดเห็นได้เต็มที่เลยนะ 💬
            </div>

            <div className="rounded-2xl bg-white p-4 shadow-[0_4px_20px_rgba(0,0,0,0.05)]">
              <p className="text-sm font-bold text-on-surface">1. คุณมีความสุขในการทำงานที่นี่แค่ไหน? *</p>
              <div className="mt-3 flex justify-center gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    aria-label={`${n} ดาว`}
                    className="text-4xl leading-none transition-transform active:scale-90"
                    style={{ color: n <= rating ? "#f5b301" : "#d4d4d4" }}
                  >
                    ★
                  </button>
                ))}
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-on-surface-variant">
                <span>1 = ไม่มีความสุขเลย</span>
                <span>5 = มีความสุขมาก</span>
              </div>
            </div>

            <div className="rounded-2xl bg-white p-4 shadow-[0_4px_20px_rgba(0,0,0,0.05)]">
              <p className="text-sm font-bold text-on-surface">2. สิ่งที่คุณชอบในการทำงานที่นี่ 💚</p>
              <textarea
                value={liked}
                onChange={(e) => setLiked(e.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="เช่น เพื่อนร่วมงาน หัวหน้า บรรยากาศ สวัสดิการ งานที่ได้ทำ…"
                className="mt-2 w-full rounded-xl border border-outline-variant p-3 text-sm outline-none focus:border-primary"
              />
            </div>

            <div className="rounded-2xl bg-white p-4 shadow-[0_4px_20px_rgba(0,0,0,0.05)]">
              <p className="text-sm font-bold text-on-surface">3. สิ่งที่อยากให้บริษัทนำไปพัฒนาต่อ 🛠️</p>
              <textarea
                value={improve}
                onChange={(e) => setImprove(e.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="เช่น ระบบการทำงาน การสื่อสาร เครื่องมือ สวัสดิการ ฯลฯ"
                className="mt-2 w-full rounded-xl border border-outline-variant p-3 text-sm outline-none focus:border-primary"
              />
            </div>

            {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-status-danger">{error}</p>}

            <button
              type="button"
              onClick={submit}
              disabled={sending}
              className="w-full rounded-2xl py-4 text-base font-bold text-white disabled:opacity-60"
              style={{ background: XMAS_RED }}
            >
              {sending ? "กำลังส่ง…" : "ส่งคำตอบ 🎁"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function Message({ emoji, text }: { emoji: string; text: string }) {
  return (
    <div className="rounded-2xl bg-white p-8 text-center shadow-[0_4px_20px_rgba(0,0,0,0.05)]">
      <p className="text-5xl" aria-hidden="true">
        {emoji}
      </p>
      <p className="mt-3 text-base font-bold" style={{ color: XMAS_GREEN }}>
        {text}
      </p>
      <Link href="/" className="mt-4 inline-block text-sm font-semibold text-primary">
        กลับหน้าหลัก
      </Link>
    </div>
  );
}
