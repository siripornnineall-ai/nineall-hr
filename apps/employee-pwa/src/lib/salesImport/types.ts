export type Platform = "shopee" | "lazada" | "tiktok" | "facebook";
export type OrderStatus = "completed" | "cancelled" | "returned" | "pending";

export interface OrderLine {
  platform: Platform;
  shop: string;
  order_id: string;
  line_no: number;
  order_date: string; // YYYY-MM-DD
  product: string;
  product_key: string;
  variant: string | null;
  qty: number;
  gross: number;
  net: number;
  status: OrderStatus;
  source: string;
  needs_review: boolean;
}

export interface AdRow {
  shop: string;
  platform: "facebook";
  report_date: string;
  campaign: string;
  spend: number;
  impressions: number;
  clicks: number;
  purchases: number;
  purchase_value: number;
}

export interface SettlementRow {
  platform: Platform;
  shop: string;
  order_id: string;
  order_date: string | null;
  gross: number;
  discount: number;
  refund: number;
  revenue: number;
  fees_total: number;
  commission: number;
  affiliate: number;
  shipping: number;
  payout: number;
}

export type FileKind = "shopee" | "lazada" | "tiktok_orders" | "tiktok_income" | "fb_ads" | "spx" | "tiktok_idonly" | "unknown";

export interface ParseResult {
  kind: FileKind;
  label: string;
  lines: OrderLine[];
  ads: AdRow[];
  settlements: SettlementRow[];
  notes: string[]; // human readable warnings (e.g. rows that need a manual check)
}

export type RawRow = Record<string, unknown>;
