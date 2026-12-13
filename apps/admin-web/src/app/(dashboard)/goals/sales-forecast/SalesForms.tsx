"use client";

import { useActionState, useState } from "react";
import { saveDailySalesAction, saveSalesTargetsAction, type SalesActionState } from "./actions";
import { SHOPS } from "./shops";

const initial: SalesActionState = {};
const inputCls = "h-11 rounded-lg border border-outline-variant px-3 text-sm";

function Msg({ state }: { state: SalesActionState }) {
  if (state.error) return <div className="rounded-lg bg-error-container px-4 py-2 text-sm text-on-error-container">{state.error}</div>;
  if (state.ok) return <div className="rounded-lg bg-green-50 px-4 py-2 text-sm text-green-800">{state.ok}</div>;
  return null;
}

export function DailySalesForm({ today }: { today: string }) {
  const [state, action, pending] = useActionState(saveDailySalesAction, initial);
  const [shop, setShop] = useState(SHOPS[0].name);
  const channels = SHOPS.find((s) => s.name === shop)?.channels ?? [];
  return (
    <form action={action} className="space-y-3 rounded-xl border border-outline-variant bg-white p-5 shadow-sm">
      <h3 className="font-bold">กรอกยอดขายรายวัน</h3>
      <p className="text-xs text-on-surface-variant">กรอกซ้ำวันเดิมของร้านและช่องทางเดิม ระบบจะเขียนทับยอดเดิม</p>
      <Msg state={state} />
      <div className="flex flex-wrap items-end gap-3">
        <input type="date" name="date" defaultValue={today} required className={inputCls} />
        <select name="shop" value={shop} onChange={(e) => setShop(e.target.value)} className={inputCls}>
          {SHOPS.map((s) => <option key={s.name}>{s.name}</option>)}
        </select>
        <select name="channel" key={shop} className={inputCls}>
          {channels.map((c) => <option key={c}>{c}</option>)}
        </select>
        <input name="amount" inputMode="decimal" required placeholder="ยอดขาย (บาท)" className={`${inputCls} w-44`} />
        <button type="submit" disabled={pending} className="h-11 rounded-lg bg-primary px-6 text-sm font-bold text-white disabled:opacity-50">
          {pending ? "กำลังบันทึก..." : "บันทึก"}
        </button>
      </div>
    </form>
  );
}

export function TargetsForm({ month, targets }: { month: string; targets: Record<string, number> }) {
  const [state, action, pending] = useActionState(saveSalesTargetsAction, initial);
  return (
    <details className="rounded-xl border border-outline-variant bg-white p-5 shadow-sm">
      <summary className="cursor-pointer font-bold">ตั้งเป้าเดือนนี้ (แก้ไข)</summary>
      <form action={action} className="mt-4 space-y-4">
        <input type="hidden" name="month" value={month} />
        <Msg state={state} />
        <div className="grid gap-4 md:grid-cols-3">
          {SHOPS.map((s) => (
            <div key={s.name} className="space-y-2">
              <p className="text-sm font-bold">{s.name}</p>
              {s.channels.map((c) => (
                <label key={c} className="flex items-center justify-between gap-2 text-sm">
                  <span className="w-20 text-on-surface-variant">{c}</span>
                  <input name={`t|${s.name}|${c}`} inputMode="decimal" defaultValue={targets[`${s.name}|${c}`] ?? ""} className="h-10 w-full rounded-lg border border-outline-variant px-3 text-right text-sm" />
                </label>
              ))}
            </div>
          ))}
        </div>
        <button type="submit" disabled={pending} className="h-11 rounded-lg bg-primary px-6 text-sm font-bold text-white disabled:opacity-50">
          {pending ? "กำลังบันทึก..." : "บันทึกเป้า"}
        </button>
      </form>
    </details>
  );
}
