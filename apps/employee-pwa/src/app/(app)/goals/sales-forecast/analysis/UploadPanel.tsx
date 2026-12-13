"use client";

import { useMemo, useState } from "react";
import clsx from "clsx";
import { createClient } from "@/lib/supabase/client";
import { loadFromBuffer, parseLoaded, type Loaded } from "@/lib/salesImport/readFile";
import type { ParseResult } from "@/lib/salesImport/types";
import { baht } from "./analysis";

const SHOPS = [{ name: "Issa Apparel" }, { name: "Active" }, { name: "Fasonaf" }];

interface Item {
  id: string;
  name: string;
  loaded: Loaded;
  shop: string;
  result: ParseResult;
  state: "ready" | "importing" | "done" | "error";
  msg: string;
}

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, (i + 1) * n));

export function UploadPanel({ orgId, onImported }: { orgId: string; onImported: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);

  async function onFiles(files: FileList | null) {
    if (!files) return;
    setBusy(true);
    const next: Item[] = [];
    for (const f of Array.from(files)) {
      try {
        const loaded = loadFromBuffer(await f.arrayBuffer(), f.name);
        const shop = "Issa Apparel";
        next.push({ id: `${f.name}-${f.size}-${Math.random()}`, name: f.name, loaded, shop, result: parseLoaded(loaded, shop), state: "ready", msg: "" });
      } catch (e) {
        next.push({
          id: `${f.name}-${Math.random()}`, name: f.name, loaded: { kind: "unknown", rows: [] }, shop: "Issa Apparel",
          result: { kind: "unknown", label: "อ่านไฟล์ไม่ได้", lines: [], ads: [], settlements: [], notes: [e instanceof Error ? e.message : "อ่านไฟล์ไม่สำเร็จ"] },
          state: "error", msg: "อ่านไฟล์ไม่สำเร็จ",
        });
      }
    }
    setItems((cur) => [...cur, ...next]);
    setBusy(false);
  }

  function setShop(id: string, shop: string) {
    setItems((cur) => cur.map((it) => (it.id === id ? { ...it, shop, result: parseLoaded(it.loaded, shop) } : it)));
  }

  async function importOne(it: Item) {
    const { lines, ads, settlements } = it.result;
    setItems((cur) => cur.map((x) => (x.id === it.id ? { ...x, state: "importing", msg: "กำลังนำเข้า..." } : x)));
    try {
      for (const c of chunk(lines, 500)) {
        const { error } = await supabase.from("sales_order_lines").upsert(c.map((l) => ({ ...l, org_id: orgId })), { onConflict: "org_id,platform,order_id,line_no" });
        if (error) throw error;
      }
      for (const c of chunk(ads, 500)) {
        const { error } = await supabase.from("ad_daily").upsert(c.map((a) => ({ ...a, org_id: orgId })), { onConflict: "org_id,shop,platform,report_date,campaign" });
        if (error) throw error;
      }
      for (const c of chunk(settlements, 500)) {
        const { error } = await supabase.from("order_settlements").upsert(c.map((s) => ({ ...s, org_id: orgId })), { onConflict: "org_id,platform,order_id" });
        if (error) throw error;
      }
      setItems((cur) => cur.map((x) => (x.id === it.id ? { ...x, state: "done", msg: `นำเข้าแล้ว ${lines.length + ads.length + settlements.length} แถว` } : x)));
      onImported();
    } catch (e) {
      const m = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "นำเข้าไม่สำเร็จ";
      setItems((cur) => cur.map((x) => (x.id === it.id ? { ...x, state: "error", msg: m } : x)));
    }
  }

  const range = (r: ParseResult) => {
    const ds = [...r.lines.map((l) => l.order_date), ...r.ads.map((a) => a.report_date), ...r.settlements.map((s) => s.order_date ?? "")].filter(Boolean).sort();
    return ds.length ? `${ds[0]} ถึง ${ds[ds.length - 1]}` : "-";
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-outline-variant bg-white p-5 shadow-sm">
        <h3 className="font-bold">นำเข้าไฟล์</h3>
        <p className="mt-1 text-sm text-on-surface-variant">
          เลือกไฟล์ได้หลายไฟล์พร้อมกัน ระบบดูหัวคอลัมน์แล้วรู้เองว่าเป็นไฟล์อะไร (Shopee / Lazada / TikTok / แอด Facebook / พัสดุ SPX) นำเข้าซ้ำไฟล์เดิมได้ ไม่ซ้ำซ้อน
        </p>
        <p className="mt-1 text-xs text-on-surface-variant">
          ชื่อ เบอร์โทร ที่อยู่ของลูกค้าในไฟล์จะไม่ถูกอ่านและไม่ถูกบันทึก เก็บเฉพาะสินค้า ราคา จำนวน วันที่ สถานะ และค่าธรรมเนียม
        </p>
        <input
          type="file"
          multiple
          accept=".xlsx,.xls,.csv"
          onChange={(e) => {
            void onFiles(e.target.files);
            e.target.value = "";
          }}
          className="mt-3 block w-full text-sm"
        />
        {busy && <p className="mt-2 text-sm text-on-surface-variant">กำลังอ่านไฟล์...</p>}
      </div>

      {items.map((it) => {
        const r = it.result;
        const known = r.kind !== "unknown" && r.kind !== "tiktok_idonly";
        const rows = r.lines.length + r.ads.length + r.settlements.length;
        return (
          <div key={it.id} className="rounded-xl border border-outline-variant bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{it.name}</p>
                <p className="text-sm">{r.label}</p>
              </div>
              <span className={clsx("rounded-full px-3 py-1 text-xs font-bold", it.state === "done" ? "bg-green-100 text-green-800" : it.state === "error" ? "bg-red-100 text-red-800" : "bg-surface-container text-on-surface-variant")}>
                {it.state === "done" ? "นำเข้าแล้ว" : it.state === "error" ? "ผิดพลาด" : it.state === "importing" ? "กำลังนำเข้า" : known ? "พร้อมนำเข้า" : "นำเข้าไม่ได้"}
              </span>
            </div>
            {known && (
              <div className="mt-3 grid gap-3 text-sm md:grid-cols-4">
                <div><p className="text-on-surface-variant">จำนวนแถว</p><p className="font-bold">{rows.toLocaleString("th-TH")}</p></div>
                <div><p className="text-on-surface-variant">ช่วงวันที่</p><p className="font-bold">{range(r)}</p></div>
                {r.lines.length > 0 && <div><p className="text-on-surface-variant">ยอดขายรวม (ไม่รวมยกเลิก)</p><p className="font-bold">{baht(r.lines.filter((l) => l.status !== "cancelled" && l.status !== "returned").reduce((a, l) => a + l.net, 0))}</p></div>}
                {r.ads.length > 0 && <div><p className="text-on-surface-variant">ค่าโฆษณารวม</p><p className="font-bold">{baht(r.ads.reduce((a, x) => a + x.spend, 0))}</p></div>}
                {r.settlements.length > 0 && <div><p className="text-on-surface-variant">เงินเข้าจริงรวม</p><p className="font-bold">{baht(r.settlements.reduce((a, x) => a + x.payout, 0))}</p></div>}
                <label className="text-sm">
                  <span className="text-on-surface-variant">ร้าน</span>
                  <select value={it.shop} onChange={(e) => setShop(it.id, e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-outline-variant px-2">
                    {SHOPS.map((s) => <option key={s.name}>{s.name}</option>)}
                  </select>
                </label>
              </div>
            )}
            {r.notes.map((n) => <p key={n} className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{n}</p>)}
            {it.msg && it.state !== "ready" && <p className="mt-2 text-xs text-on-surface-variant">{it.msg}</p>}
            <div className="mt-3 flex gap-2">
              {known && it.state !== "done" && (
                <button onClick={() => void importOne(it)} disabled={it.state === "importing" || rows === 0} className="h-10 rounded-lg bg-primary px-5 text-sm font-bold text-white disabled:opacity-50">
                  นำเข้า {rows.toLocaleString("th-TH")} แถว
                </button>
              )}
              <button onClick={() => setItems((cur) => cur.filter((x) => x.id !== it.id))} className="h-10 rounded-lg border border-outline-variant px-4 text-sm font-semibold">เอาออกจากรายการ</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
