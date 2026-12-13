import * as XLSX from "xlsx";
import type { FileKind, ParseResult, RawRow } from "./types";
import { detectKind } from "./detect";
import { parseFbAds, parseLazada, parseShopee, parseSpx, parseTikTokIncome, parseTikTokOrders } from "./parsers";

type Matrix = unknown[][];

// Some exports (TikTok) write a wrong sheet dimension, which makes the reader see one column only: rebuild the range from the cells.
function sheetMatrix(ws: XLSX.WorkSheet): Matrix {
  let maxR = 0;
  let maxC = 0;
  for (const k of Object.keys(ws)) {
    if (k[0] === "!") continue;
    const a = XLSX.utils.decode_cell(k);
    if (a.r > maxR) maxR = a.r;
    if (a.c > maxC) maxC = a.c;
  }
  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: maxR, c: maxC } });
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }) as Matrix;
}

function toObjects(m: Matrix, headerRow: number): RawRow[] {
  const header = (m[headerRow] ?? []).map((x) => String(x ?? "").trim());
  const out: RawRow[] = [];
  for (let i = headerRow + 1; i < m.length; i++) {
    const row = m[i];
    if (!row || row.every((c) => c === "" || c === null)) continue;
    const o: RawRow = {};
    header.forEach((h, j) => {
      if (h) o[h] = row[j];
    });
    out.push(o);
  }
  return out;
}

export interface Loaded {
  kind: FileKind;
  rows: RawRow[];
}

// Finds the sheet + header row of a workbook and says what kind of report it is.
export function loadWorkbook(wb: XLSX.WorkBook): Loaded {
  const sheets = wb.SheetNames.map((n) => ({ name: n, m: sheetMatrix(wb.Sheets[n]) }));
  // TikTok income report: the order sheet is called "รายละเอียดคำสั่งซื้อ"
  const pref = [...sheets].sort((a, b) => Number(b.name === "รายละเอียดคำสั่งซื้อ") - Number(a.name === "รายละเอียดคำสั่งซื้อ"));
  for (const s of pref) {
    for (let hr = 0; hr < Math.min(6, s.m.length); hr++) {
      const kind = detectKind((s.m[hr] ?? []).map((x) => String(x ?? "")));
      if (kind !== "unknown") return { kind, rows: toObjects(s.m, hr) };
    }
  }
  return { kind: "unknown", rows: [] };
}

export function loadFromBuffer(buf: ArrayBuffer, name: string): Loaded {
  let wb: XLSX.WorkBook;
  if (/\.csv$/i.test(name)) {
    const text = new TextDecoder("utf-8").decode(buf).replace(/^﻿/, "");
    wb = XLSX.read(text, { type: "string", raw: true });
  } else {
    wb = XLSX.read(buf, { type: "array", cellDates: true });
  }
  return loadWorkbook(wb);
}

export function parseLoaded(loaded: Loaded, shop: string): ParseResult {
  switch (loaded.kind) {
    case "shopee":
      return parseShopee(loaded.rows, shop);
    case "lazada":
      return parseLazada(loaded.rows, shop);
    case "tiktok_orders":
      return parseTikTokOrders(loaded.rows, shop);
    case "tiktok_income":
      return parseTikTokIncome(loaded.rows, shop);
    case "fb_ads":
      return parseFbAds(loaded.rows, shop);
    case "spx":
      return parseSpx(loaded.rows, shop);
    case "tiktok_idonly":
      return { kind: "tiktok_idonly", label: "TikTok · รายการ Order ID", lines: [], ads: [], settlements: [], notes: ["ไฟล์นี้มีแค่เลขออเดอร์ ไม่มีสินค้า/ราคา ใช้วิเคราะห์ไม่ได้ ให้ใช้ไฟล์ CSV คำสั่งซื้อแบบรายละเอียดแทน"] };
    default:
      return { kind: "unknown", label: "ไม่รู้จักรูปแบบไฟล์", lines: [], ads: [], settlements: [], notes: ["อ่านหัวคอลัมน์ไม่ตรงกับรายงานที่รองรับ"] };
  }
}
