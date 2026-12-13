"use server";

import { revalidatePath } from "next/cache";
import { requireRole, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SHOPS } from "./shops";

export interface SalesActionState {
  error?: string;
  ok?: string;
}

function validPair(shop: string, channel: string): boolean {
  return SHOPS.some((s) => s.name === shop && s.channels.includes(channel));
}

// Saves (replaces) one day's sales for one shop + channel.
export async function saveDailySalesAction(_prev: SalesActionState, formData: FormData): Promise<SalesActionState> {
  const user = await requireUser();
  requireRole(user, ["super_admin", "hr"]);

  const shop = String(formData.get("shop") ?? "");
  const channel = String(formData.get("channel") ?? "");
  const date = String(formData.get("date") ?? "");
  const amount = Number(String(formData.get("amount") ?? "").replace(/,/g, ""));
  if (!validPair(shop, channel)) return { error: "เลือกร้านและช่องทางให้ถูกต้อง" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "เลือกวันที่" };
  if (!Number.isFinite(amount) || amount < 0) return { error: "ยอดขายต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป" };

  const supabase = await createClient();
  const { error } = await supabase
    .from("daily_sales")
    .upsert({ org_id: user.orgId, shop, channel, sale_date: date, amount }, { onConflict: "org_id,shop,channel,sale_date" });
  if (error) return { error: error.message };

  revalidatePath("/goals/sales-forecast");
  return { ok: `บันทึกแล้ว: ${shop} · ${channel} · ${date}` };
}

// Saves the monthly targets of every shop + channel at once (form fields are named "t|<shop>|<channel>").
export async function saveSalesTargetsAction(_prev: SalesActionState, formData: FormData): Promise<SalesActionState> {
  const user = await requireUser();
  requireRole(user, ["super_admin", "hr"]);

  const month = String(formData.get("month") ?? "");
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "เดือนไม่ถูกต้อง" };

  const rows: { org_id: string; shop: string; channel: string; month: string; target_amount: number }[] = [];
  for (const s of SHOPS) {
    for (const c of s.channels) {
      const raw = String(formData.get(`t|${s.name}|${c}`) ?? "").replace(/,/g, "").trim();
      if (raw === "") continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) return { error: `เป้าของ ${s.name} · ${c} ไม่ถูกต้อง` };
      rows.push({ org_id: user.orgId, shop: s.name, channel: c, month: `${month}-01`, target_amount: n });
    }
  }
  if (rows.length === 0) return { error: "ยังไม่ได้กรอกเป้า" };

  const supabase = await createClient();
  const { error } = await supabase.from("sales_targets").upsert(rows, { onConflict: "org_id,shop,channel,month" });
  if (error) return { error: error.message };

  revalidatePath("/goals/sales-forecast");
  return { ok: "บันทึกเป้าแล้ว" };
}
