"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { useAuth } from "@/lib/AuthContext";
import { createClient } from "@/lib/supabase/client";

// OT roster board (owner 2026-12-16): weekly template of who does OT in the lunch (12-13) and evening (18-20) slots,
// plus swap requests between colleagues. The partner accepts or rejects; accepted swaps change the board for that date only.
// This board is a schedule only — OT pay still comes from the real clock-out (auto OT) as before.

type Slot = "lunch" | "evening";
const SLOT_LABEL: Record<Slot, string> = { lunch: "12:00–13:00", evening: "18:00–20:00" };
const SLOT_NAME: Record<Slot, string> = { lunch: "พักเที่ยง", evening: "เย็น" };
const SLOTS: Slot[] = ["lunch", "evening"];
const DOW_TH = ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"];

interface SlotRow { weekday: number; slot: Slot; employee_id: string }
interface Swap {
  id: string;
  requester_id: string;
  partner_id: string;
  req_date: string;
  req_slot: Slot;
  partner_date: string | null;
  partner_slot: Slot | null;
  note: string | null;
  status: "pending" | "accepted" | "rejected" | "cancelled";
  decided_at: string | null;
  created_at: string;
}
interface Person { id: string; name: string }

const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const fromIso = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => toIso(new Date(fromIso(s).getTime() + n * 86400000));
const isoDow = (s: string) => ((fromIso(s).getUTCDay() + 6) % 7) + 1; // Mon = 1 ... Sun = 7
const mondayOf = (s: string) => addDays(s, 1 - isoDow(s));
const bangkokToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
const fmtShort = (s: string) => fromIso(s).toLocaleDateString("th-TH", { day: "numeric", month: "short", timeZone: "UTC" });

// Effective roster = template, then accepted swaps in the order they were accepted.
function buildRoster(template: SlotRow[], swaps: Swap[]) {
  const base = new Map<string, Set<string>>();
  const get = (date: string, slot: Slot) => {
    const k = `${date}|${slot}`;
    let s = base.get(k);
    if (!s) {
      s = new Set(template.filter((t) => t.weekday === isoDow(date) && t.slot === slot).map((t) => t.employee_id));
      base.set(k, s);
    }
    return s;
  };
  const covered = new Map<string, Map<string, string>>(); // key -> (new person -> replaced person)
  const accepted = swaps.filter((s) => s.status === "accepted").sort((a, b) => (a.decided_at ?? "").localeCompare(b.decided_at ?? ""));
  const note = (k: string, who: string, from: string) => {
    const m = covered.get(k) ?? new Map<string, string>();
    m.set(who, from);
    covered.set(k, m);
  };
  for (const s of accepted) {
    const a = get(s.req_date, s.req_slot);
    a.delete(s.requester_id);
    a.add(s.partner_id);
    note(`${s.req_date}|${s.req_slot}`, s.partner_id, s.requester_id);
    if (s.partner_date && s.partner_slot) {
      const b = get(s.partner_date, s.partner_slot);
      b.delete(s.partner_id);
      b.add(s.requester_id);
      note(`${s.partner_date}|${s.partner_slot}`, s.requester_id, s.partner_id);
    }
  }
  return { people: (date: string, slot: Slot) => [...get(date, slot)], via: (date: string, slot: Slot) => covered.get(`${date}|${slot}`) ?? new Map<string, string>() };
}

export default function OtRosterPage() {
  const { profile } = useAuth();
  const supabase = useMemo(() => createClient(), []);
  const today = bangkokToday();
  const [template, setTemplate] = useState<SlotRow[]>([]);
  const [swaps, setSwaps] = useState<Swap[]>([]);
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [weekStart, setWeekStart] = useState(mondayOf(today));
  const [pick, setPick] = useState<{ date: string; slot: Slot } | null>(null);
  const [busy, setBusy] = useState(false);

  const me = profile?.employeeId;
  const orgId = profile?.orgId;
  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!orgId) return;
    let cancelled = false;
    (async () => {
      const [{ data: t, error: e1 }, { data: s, error: e2 }] = await Promise.all([
        supabase.from("ot_roster_slots").select("weekday, slot, employee_id").eq("org_id", orgId),
        supabase.from("ot_roster_swaps").select("id, requester_id, partner_id, req_date, req_slot, partner_date, partner_slot, note, status, decided_at, created_at").eq("org_id", orgId).order("created_at", { ascending: false }).limit(300),
      ]);
      if (cancelled) return;
      if (e1 || e2) {
        setError((e1 ?? e2)?.message ?? "โหลดข้อมูลไม่สำเร็จ");
        setLoaded(true);
        return;
      }
      const ids = new Set<string>();
      (t ?? []).forEach((x) => ids.add(x.employee_id));
      (s ?? []).forEach((x) => {
        ids.add(x.requester_id);
        ids.add(x.partner_id);
      });
      // names of colleagues come from the directory function (employees rows of other people are not readable directly)
      const { data: emps } = await supabase.rpc("get_colleague_directory");
      if (cancelled) return;
      const map: Record<string, Person> = {};
      (emps ?? []).forEach((e: { employee_id: string; nickname: string | null; first_name: string }) => {
        if (ids.has(e.employee_id)) map[e.employee_id] = { id: e.employee_id, name: e.nickname || e.first_name };
      });
      setPeople(map);
      setTemplate((t ?? []) as SlotRow[]);
      setSwaps((s ?? []) as Swap[]);
      setError(null);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, orgId, tick]);

  const roster = useMemo(() => buildRoster(template, swaps), [template, swaps]);
  const nm = useCallback((id: string) => people[id]?.name ?? "?", [people]);
  const team = useMemo(() => [...new Set(template.map((t) => t.employee_id))].map((id) => ({ id, name: nm(id) })).sort((a, b) => a.name.localeCompare(b.name, "th")), [template, nm]);

  const incoming = swaps.filter((s) => s.status === "pending" && s.partner_id === me);
  const outgoing = swaps.filter((s) => s.status === "pending" && s.requester_id === me);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const weekSwaps = swaps.filter((s) => s.status === "accepted" && days.some((d) => d === s.req_date || d === s.partner_date));

  async function answer(id: string, status: "accepted" | "rejected" | "cancelled") {
    setBusy(true);
    const { error: e } = await supabase.from("ot_roster_swaps").update({ status }).eq("id", id);
    setBusy(false);
    if (e) setError(e.message);
    else load();
  }

  const slotLabel = (d: string, s: Slot) => `${fmtShort(d)} ${SLOT_LABEL[s]}`;

  return (
    <div className="space-y-4 p-5 pb-28">
      <Link href="/" className="inline-flex items-center gap-1 text-sm font-semibold text-primary">
        <span className="material-symbols-outlined text-[18px]">arrow_back</span> กลับหน้าแรก
      </Link>
      <div>
        <h1 className="text-xl font-bold text-on-surface">บอร์ดเวร OT</h1>
        <p className="text-xs text-on-surface-variant">ใครทำ OT วันไหน ช่วงไหน กดชื่อตัวเองในวันที่ยังไม่ผ่านมาเพื่อขอสลับกับเพื่อน เพื่อนตอบรับแล้วบอร์ดจะเปลี่ยนให้ (บอร์ดนี้เป็นตารางเวร ค่า OT คิดจากเวลาออกงานจริงเหมือนเดิม)</p>
      </div>
      {error && <p className="rounded-xl bg-error-container p-3 text-sm text-on-error-container">{error}</p>}
      {!loaded && <p className="text-sm text-on-surface-variant">กำลังโหลด...</p>}

      {incoming.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <h2 className="text-sm font-bold text-amber-900">มีคนขอสลับกับคุณ ({incoming.length})</h2>
          {incoming.map((s) => (
            <div key={s.id} className="rounded-xl bg-white p-3 text-sm">
              <p><b>{nm(s.requester_id)}</b> ขอให้คุณทำแทน <b>{slotLabel(s.req_date, s.req_slot)}</b></p>
              {s.partner_date && s.partner_slot ? <p className="mt-0.5 text-on-surface-variant">แลกกับ: เขาจะไปทำแทนคุณ <b>{slotLabel(s.partner_date, s.partner_slot)}</b></p> : <p className="mt-0.5 text-on-surface-variant">ไม่มีการแลกวันกลับ (ทำแทนอย่างเดียว)</p>}
              {s.note && <p className="mt-0.5 text-xs text-on-surface-variant">หมายเหตุ: {s.note}</p>}
              <div className="mt-2 flex gap-2">
                <button disabled={busy} onClick={() => answer(s.id, "accepted")} className="h-10 flex-1 rounded-xl bg-green-600 text-sm font-bold text-white disabled:opacity-50">ตอบรับ</button>
                <button disabled={busy} onClick={() => answer(s.id, "rejected")} className="h-10 flex-1 rounded-xl border border-outline-variant text-sm font-semibold disabled:opacity-50">ปฏิเสธ</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {outgoing.length > 0 && (
        <div className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold">คำขอของคุณที่รอเพื่อนตอบ</h2>
          {outgoing.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-2 rounded-xl bg-surface-container p-3 text-sm">
              <span>ให้ <b>{nm(s.partner_id)}</b> ทำแทน {slotLabel(s.req_date, s.req_slot)}{s.partner_date && s.partner_slot ? ` · แลก ${slotLabel(s.partner_date, s.partner_slot)}` : ""}</span>
              <button disabled={busy} onClick={() => answer(s.id, "cancelled")} className="shrink-0 rounded-lg border border-outline-variant px-3 py-1.5 text-xs font-semibold">ยกเลิก</button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <button onClick={() => setWeekStart(addDays(weekStart, -7))} className="rounded-lg border border-outline-variant bg-white px-3 py-1.5 text-sm font-semibold">‹ สัปดาห์ก่อน</button>
        <button onClick={() => setWeekStart(mondayOf(today))} className="text-sm font-bold">{fmtShort(weekStart)} – {fmtShort(addDays(weekStart, 6))}</button>
        <button onClick={() => setWeekStart(addDays(weekStart, 7))} className="rounded-lg border border-outline-variant bg-white px-3 py-1.5 text-sm font-semibold">สัปดาห์หน้า ›</button>
      </div>

      <div className="space-y-3">
        {days.map((d) => {
          const isToday = d === today;
          return (
            <div key={d} className={clsx("rounded-2xl bg-white p-4 shadow-sm", isToday && "ring-2 ring-primary")}>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-bold">วัน{DOW_TH[isoDow(d) - 1]} {fmtShort(d)}</h2>
                {isToday && <span className="rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-bold text-white">วันนี้</span>}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {SLOTS.map((s) => {
                  const via = roster.via(d, s);
                  const list = roster.people(d, s);
                  return (
                    <div key={s} className="rounded-xl bg-surface-container p-2.5">
                      <p className="text-[11px] font-bold text-on-surface-variant">{SLOT_NAME[s]} {SLOT_LABEL[s]}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {list.length === 0 && <span className="text-xs text-on-surface-variant">ไม่มี</span>}
                        {list.map((id) => {
                          const mine = id === me;
                          const canSwap = mine && d >= today;
                          const replaced = via.get(id);
                          return (
                            <button
                              key={id}
                              disabled={!canSwap}
                              onClick={() => canSwap && setPick({ date: d, slot: s })}
                              className={clsx("rounded-full border px-2.5 py-1 text-xs font-semibold", mine ? "border-primary bg-primary/10 text-primary" : "border-outline-variant bg-white", !canSwap && "cursor-default")}
                              title={replaced ? `ทำแทน ${nm(replaced)}` : undefined}
                            >
                              {nm(id)}{replaced ? " ↺" : ""}{canSwap ? " ⇄" : ""}
                            </button>
                          );
                        })}
                      </div>
                      {via.size > 0 && <p className="mt-1.5 text-[10px] text-on-surface-variant">↺ = สลับมาแล้ว ({[...via.entries()].map(([w, f]) => `${nm(w)} แทน ${nm(f)}`).join(", ")})</p>}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {weekSwaps.length > 0 && (
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-sm font-bold">การสลับที่ตอบรับแล้วในสัปดาห์นี้</h2>
          <ul className="space-y-1.5 text-xs">
            {weekSwaps.map((s) => (
              <li key={s.id}>
                <b>{nm(s.partner_id)}</b> ทำแทน <b>{nm(s.requester_id)}</b> · {slotLabel(s.req_date, s.req_slot)}
                {s.partner_date && s.partner_slot ? <> · และ <b>{nm(s.requester_id)}</b> ทำแทน <b>{nm(s.partner_id)}</b> · {slotLabel(s.partner_date, s.partner_slot)}</> : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      {pick && me && profile && (
        <SwapSheet
          date={pick.date}
          slot={pick.slot}
          me={me}
          orgId={profile.orgId}
          team={team.filter((t) => t.id !== me)}
          roster={roster}
          today={today}
          nm={nm}
          onClose={() => setPick(null)}
          onDone={() => {
            setPick(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function SwapSheet({ date, slot, me, orgId, team, roster, today, nm, onClose, onDone }: {
  date: string;
  slot: Slot;
  me: string;
  orgId: string;
  team: Person[];
  roster: ReturnType<typeof buildRoster>;
  today: string;
  nm: (id: string) => string;
  onClose: () => void;
  onDone: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [partner, setPartner] = useState("");
  const [ret, setRet] = useState(""); // "date|slot" the partner's slot I take in return
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const returnOptions = useMemo(() => {
    if (!partner) return [];
    const out: { key: string; label: string }[] = [];
    for (let i = 0; i < 28; i++) {
      const d = addDays(today, i);
      for (const s of SLOTS) {
        if (d === date && s === slot) continue;
        if (roster.people(d, s).includes(partner) && !roster.people(d, s).includes(me)) out.push({ key: `${d}|${s}`, label: `วัน${DOW_TH[isoDow(d) - 1]} ${fmtShort(d)} ${SLOT_LABEL[s]}` });
      }
    }
    return out;
  }, [partner, roster, today, date, slot, me]);

  async function submit() {
    if (!partner) return setErr("เลือกเพื่อนที่จะสลับด้วย");
    setSaving(true);
    setErr(null);
    const [pd, ps] = ret ? ret.split("|") : [null, null];
    const { error } = await supabase.from("ot_roster_swaps").insert({
      org_id: orgId, requester_id: me, partner_id: partner, req_date: date, req_slot: slot,
      partner_date: pd, partner_slot: ps, note: note.trim() || null, status: "pending",
    });
    setSaving(false);
    if (error) return setErr(error.message);
    onDone();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={onClose}>
      <div className="max-h-[88vh] w-full space-y-3 overflow-y-auto rounded-t-3xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold">ขอสลับเวร OT</h2>
            <p className="text-sm text-on-surface-variant">วัน{DOW_TH[isoDow(date) - 1]} {fmtShort(date)} · {SLOT_NAME[slot]} {SLOT_LABEL[slot]}</p>
          </div>
          <button onClick={onClose} className="text-sm font-semibold text-on-surface-variant">ปิด</button>
        </div>
        {err && <p className="rounded-xl bg-error-container p-3 text-sm text-on-error-container">{err}</p>}
        <label className="block text-sm">
          <span className="font-semibold">ให้ใครทำแทนคุณ</span>
          <select value={partner} onChange={(e) => { setPartner(e.target.value); setRet(""); }} className="mt-1 h-11 w-full rounded-xl border border-outline-variant px-3">
            <option value="">เลือกเพื่อน</option>
            {team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        {partner && (
          <label className="block text-sm">
            <span className="font-semibold">แลกกลับ: คุณไปทำแทนเขาวันไหน (ไม่บังคับ)</span>
            <select value={ret} onChange={(e) => setRet(e.target.value)} className="mt-1 h-11 w-full rounded-xl border border-outline-variant px-3">
              <option value="">ไม่แลกกลับ (ให้เขาทำแทนอย่างเดียว)</option>
              {returnOptions.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
            <span className="mt-1 block text-xs text-on-surface-variant">แสดงเวรของ {nm(partner)} ใน 28 วันข้างหน้า</span>
          </label>
        )}
        <label className="block text-sm">
          <span className="font-semibold">หมายเหตุ (ไม่บังคับ)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น ติดธุระ" className="mt-1 h-11 w-full rounded-xl border border-outline-variant px-3" />
        </label>
        <button onClick={submit} disabled={saving} className="h-12 w-full rounded-xl bg-primary text-sm font-bold text-white disabled:opacity-50">{saving ? "กำลังส่ง..." : "ส่งคำขอสลับ"}</button>
        <p className="text-center text-xs text-on-surface-variant">เพื่อนจะได้รับแจ้งเตือน และต้องกดตอบรับก่อน บอร์ดถึงจะเปลี่ยน</p>
      </div>
    </div>
  );
}
