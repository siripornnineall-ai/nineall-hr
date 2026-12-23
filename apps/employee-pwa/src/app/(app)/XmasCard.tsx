"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/AuthContext";
import { createClient } from "@/lib/supabase/client";

// Christmas 2569 greeting + link to the anonymous happiness survey (migration 0202). Shown only while
// get_my_xmas_survey_status().is_open is true (25 Dec 2569 09:05 – 31 Dec 2569, Bangkok).
export const XMAS_RED = "#b3122e";
export const XMAS_GREEN = "#167a3a";

export function XmasCard() {
  const { profile } = useAuth();
  const supabase = useMemo(() => createClient(), []);
  const [status, setStatus] = useState<{ is_open: boolean; submitted: boolean } | null>(null);

  useEffect(() => {
    if (!profile) return;
    supabase.rpc("get_my_xmas_survey_status").then(({ data }) => {
      const row = (data as { is_open: boolean; submitted: boolean }[] | null)?.[0];
      setStatus(row ?? null);
    });
  }, [profile, supabase]);

  if (!status?.is_open) return null;

  return (
    <div className="overflow-hidden rounded-2xl bg-white shadow-[0_4px_20px_rgba(0,0,0,0.08)]">
      <div className="px-5 pb-5 pt-4 text-white" style={{ background: `linear-gradient(135deg, ${XMAS_RED} 0%, #7a0c1f 100%)` }}>
        <div className="flex items-start justify-between" aria-hidden="true">
          <span className="text-5xl leading-none">🎅</span>
          <span className="flex gap-2 pt-1 text-sm text-white/70">
            <span>❄</span>
            <span className="pt-2">❄</span>
            <span>❄</span>
            <span className="text-lg leading-none text-white">🎄</span>
            <span className="text-lg leading-none text-white">⛄</span>
          </span>
        </div>
        <p className="mt-3 text-xl font-bold">Merry Christmas! 🎄</p>
        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-white/95">
          {"สุขสันต์วันคริสต์มาสนะทุกคน 🎁\nขอบคุณที่ตั้งใจทำงานกันมาตลอดทั้งปี\nขอให้มีความสุข สุขภาพแข็งแรง\nและให้อภัย รักกันนะ\n\nปีหน้าจะยิ่งยาก แต่เราจะสู้ต่อไป ไม่ยอมแพ้\nจนเราจะเป็นแชมป์อีกปี ❤️"}
        </p>
      </div>
      <div className="p-4">
        <p className="text-sm font-bold text-on-surface">🎁 ของขวัญจากคุณถึงบริษัท</p>
        <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
          ใช้เวลาแค่ 2 นาที บอกเราหน่อยว่าทำงานที่นี่มีความสุขแค่ไหน และอยากให้เราปรับอะไรในปีหน้า
        </p>
        {status.submitted ? (
          <p className="mt-3 rounded-xl py-3 text-center text-sm font-bold" style={{ color: XMAS_GREEN, background: "#e8f5ec" }}>
            ขอบคุณที่ตอบแบบสอบถามนะ 🎁
          </p>
        ) : (
          <Link
            href="/survey"
            className="mt-3 block rounded-xl py-3 text-center text-sm font-bold text-white active:scale-[0.98] transition-transform"
            style={{ background: XMAS_GREEN }}
          >
            🎅 ทำแบบสอบถาม
          </Link>
        )}
      </div>
    </div>
  );
}
