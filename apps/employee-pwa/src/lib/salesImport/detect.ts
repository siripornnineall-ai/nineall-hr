import type { FileKind } from "./types";

export function detectKind(headers: string[]): FileKind {
  const h = new Set(headers.map((x) => String(x ?? "").trim()));
  const has = (s: string) => [...h].some((x) => x.startsWith(s));
  if (h.has("หมายเลขคำสั่งซื้อ") && h.has("ชื่อสินค้า") && h.has("ชื่อตัวเลือก")) return "shopee";
  if (h.has("orderNumber") && h.has("itemName") && h.has("paidPrice")) return "lazada";
  if (h.has("Order ID") && h.has("Product Name") && h.has("SKU Subtotal After Discount")) return "tiktok_orders";
  if (h.has("หมายเลขคำสั่งซื้อ/การปรับ") && has("ค่าคอมมิชชั่น TikTok Shop")) return "tiktok_income";
  if (h.has("ชื่อแคมเปญ") && h.has("เริ่มการรายงาน") && has("จำนวนเงินที่ใช้จ่ายไป")) return "fb_ads";
  if (h.has("Tracking No.") && h.has("Delivery Instruction")) return "spx";
  if (h.size === 1 && h.has("Order ID")) return "tiktok_idonly";
  return "unknown";
}
