import type { AdRow, OrderLine, ParseResult, RawRow, SettlementRow } from "./types";
import { num, productKey, statusOf, str, toDate } from "./helpers";

const find = (row: RawRow, prefix: string): unknown => {
  for (const k of Object.keys(row)) if (k.startsWith(prefix)) return row[k];
  return undefined;
};

function lineSeq() {
  const seen = new Map<string, number>();
  return (id: string) => {
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    return n;
  };
}

export function parseShopee(rows: RawRow[], shop: string): ParseResult {
  const seq = lineSeq();
  const lines: OrderLine[] = [];
  const notes: string[] = [];
  for (const r of rows) {
    const id = str(r["หมายเลขคำสั่งซื้อ"]);
    const date = toDate(r["วันที่ทำการสั่งซื้อ"]);
    if (!id || !date) continue;
    const product = str(r["ชื่อสินค้า"]);
    const qty = Math.max(1, Math.round(num(r["จำนวน"])));
    const returned = str(r["สถานะการคืนเงินหรือคืนสินค้า"]) !== "";
    let status = statusOf(str(r["สถานะการสั่งซื้อ"]));
    if (returned && status === "completed") status = "returned";
    lines.push({
      platform: "shopee", shop, order_id: id, line_no: seq(id), order_date: date, product, product_key: productKey(product),
      variant: str(r["ชื่อตัวเลือก"]) || null, qty, gross: num(r["ราคาขาย"]) * qty, net: num(r["ราคาสินค้าที่ชำระโดยผู้ซื้อ (THB)"]),
      status, source: "shopee", needs_review: false,
    });
  }
  if (lines.length === 0) notes.push("ไม่พบแถวออเดอร์ที่อ่านได้");
  return { kind: "shopee", label: "Shopee · คำสั่งซื้อ", lines, ads: [], settlements: [], notes };
}

export function parseLazada(rows: RawRow[], shop: string): ParseResult {
  const seq = lineSeq();
  const lines: OrderLine[] = [];
  for (const r of rows) {
    const id = str(r["orderNumber"]);
    const date = toDate(r["createTime"]);
    if (!id || !date) continue;
    const product = str(r["itemName"]);
    lines.push({
      platform: "lazada", shop, order_id: id, line_no: seq(id), order_date: date, product, product_key: productKey(product),
      variant: str(r["variation"]) || null, qty: 1, gross: num(r["unitPrice"]), net: num(r["paidPrice"]),
      status: statusOf(str(r["status"]).replace(/_/g, " ")), source: "lazada", needs_review: false,
    });
  }
  return { kind: "lazada", label: "Lazada · คำสั่งซื้อ", lines, ads: [], settlements: [], notes: [] };
}

export function parseTikTokOrders(rows: RawRow[], shop: string): ParseResult {
  const seq = lineSeq();
  const lines: OrderLine[] = [];
  for (const r of rows) {
    const id = str(r["Order ID"]);
    const date = toDate(r["Created Time"]);
    if (!id || !/^\d+$/.test(id) || !date) continue; // skips the description row under the header
    const product = str(r["Product Name"]);
    const qty = Math.max(1, Math.round(num(r["Quantity"])));
    lines.push({
      platform: "tiktok", shop, order_id: id, line_no: seq(id), order_date: date, product, product_key: productKey(product),
      variant: str(r["Variation"]) || null, qty, gross: num(r["SKU Subtotal Before Discount"]), net: num(r["SKU Subtotal After Discount"]),
      status: statusOf(str(r["Order Status"])), source: "tiktok_orders", needs_review: false,
    });
  }
  return { kind: "tiktok_orders", label: "TikTok · คำสั่งซื้อ (รายสินค้า)", lines, ads: [], settlements: [], notes: [] };
}

export function parseTikTokIncome(rows: RawRow[], shop: string): ParseResult {
  const out: SettlementRow[] = [];
  for (const r of rows) {
    const id = str(r["หมายเลขคำสั่งซื้อ/การปรับ"]);
    if (!id || str(r["ประเภทธุรกรรม"]) !== "คำสั่งซื้อ") continue;
    out.push({
      platform: "tiktok", shop, order_id: id, order_date: toDate(r["เวลาที่สร้างคำสั่งซื้อ"]),
      gross: num(find(r, "ยอดรวมค่าสินค้าก่อนหักส่วนลด")), discount: num(find(r, "ส่วนลดจากร้านค้า")),
      refund: num(find(r, "ยอดรวมเงินคืนหลังหักส่วนลดจากผู้ขา")), revenue: num(find(r, "รายได้ทั้งหมด")),
      fees_total: num(find(r, "ค่าธรรมเนียมทั้งหมด")), commission: num(find(r, "ค่าคอมมิชชั่น TikTok Shop")),
      affiliate: num(find(r, "ค่าคอมมิชชั่นแอฟฟิลิเอต")), shipping: num(find(r, "ค่าธรรมเนียมการจัดส่งจริง")),
      payout: num(find(r, "ยอดการชำระเงินทั้งหมด")),
    });
  }
  return { kind: "tiktok_income", label: "TikTok · รายได้/ค่าธรรมเนียม", lines: [], ads: [], settlements: out, notes: [] };
}

export function parseFbAds(rows: RawRow[], shop: string): ParseResult {
  const ads: AdRow[] = [];
  for (const r of rows) {
    const date = toDate(r["เริ่มการรายงาน"]);
    const campaign = str(r["ชื่อแคมเปญ"]);
    const spend = num(r["จำนวนเงินที่ใช้จ่ายไป (THB)"]);
    if (!date || !campaign || spend <= 0) continue;
    const roas = num(find(r, "ROAS (ผลตอบแทนจากค่าใช้จ่ายในการโฆษณา) ของการซื้อ"));
    ads.push({
      shop, platform: "facebook", report_date: date, campaign, spend, impressions: Math.round(num(r["อิมเพรสชัน"])),
      clicks: Math.round(num(r["การคลิกลิงก์"])), purchases: num(r["การซื้อ"]), purchase_value: Math.round(roas * spend * 100) / 100,
    });
  }
  // the same campaign can appear on several rows of one day (different ad sets): merge so the upsert key is unique
  const merged = new Map<string, AdRow>();
  for (const a of ads) {
    const k = `${a.report_date}|${a.campaign}`;
    const m = merged.get(k);
    if (!m) merged.set(k, { ...a });
    else {
      m.spend += a.spend;
      m.impressions += a.impressions;
      m.clicks += a.clicks;
      m.purchases += a.purchases;
      m.purchase_value += a.purchase_value;
    }
  }
  return { kind: "fb_ads", label: "Facebook Ads · ผลโฆษณารายวัน", lines: [], ads: [...merged.values()], settlements: [], notes: [] };
}

const SPX_SHOPS: [RegExp, string][] = [
  [/fasonaf/i, "Fasonaf"],
  [/active/i, "Active"],
  [/issa/i, "Issa Apparel"],
];

// Facebook orders = SPX parcel report. Item text is typed by staff, e.g. "Billion wide 30 ดำ รวม 1 ตัว ... ยอดเก็บปลายทาง 1,090 บาท Fasonaf".
// Customer name / phone / address columns are never read. Anything that cannot be read is kept with needs_review = true.
export function parseSpx(rows: RawRow[], fallbackShop: string): ParseResult {
  const lines: OrderLine[] = [];
  const notes: string[] = [];
  let review = 0;
  for (const r of rows) {
    const id = str(r["Tracking No."]);
    const date = toDate(r["Create Time"]);
    if (!id || !date) continue;
    const text = str(r["Delivery Instruction"]);
    const flat = text.replace(/\n/g, " ");
    const shop = SPX_SHOPS.find(([re]) => re.test(flat))?.[1] ?? fallbackShop;
    const qtyM = flat.match(/รวม\s*(\d+)\s*ตัว/) ?? flat.match(/(\d+)\s*ตัว/);
    const qty = qtyM ? Math.max(1, +qtyM[1]) : 1;
    const afterQty = qtyM ? flat.slice((qtyM.index ?? 0) + qtyM[0].length) : flat;
    const amountM =
      afterQty.match(/(?:ยอดเก็บปลายทาง|เก็บปลายทาง)\s*([\d,]{3,6})/) ?? afterQty.match(/([\d,]{3,6})\s*\*{0,2}\s*(?:\/|ปลายทาง)/) ?? afterQty.match(/(\d{3,5}(?:,\d{3})?)/);
    const amount = amountM ? num(amountM[1]) : 0;
    const product = flat.split(/รวม\s*\d+\s*ตัว|\d+\s*ตัว/)[0].replace(/\*\*.*?\*\*/g, "").trim() || text.slice(0, 40);
    const needs = amount === 0 || !qtyM;
    if (needs) review++;
    const status = statusOf(str(r["Tracking Status"]));
    lines.push({
      platform: "facebook", shop, order_id: id, line_no: 1, order_date: date, product: product.slice(0, 120), product_key: productKey(product),
      variant: null, qty, gross: amount, net: amount, status, source: "spx", needs_review: needs,
    });
  }
  if (review > 0) notes.push(`${review} พัสดุอ่านยอด/จำนวนจากข้อความไม่ได้ ระบบทำเครื่องหมายไว้ให้ตรวจเอง`);
  return { kind: "spx", label: "Facebook · ออเดอร์จากพัสดุ SPX", lines, ads: [], settlements: [], notes };
}
