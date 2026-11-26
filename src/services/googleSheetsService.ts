import { doc, setDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { Order, Customer } from '../types/order';
import { recalculateOrder } from '../utils/orderCalculations';
import { getLocalCachedOrders } from './orderService';
import { getLocalCachedCustomers, batchReplaceCustomers } from './customerService';
import { extractCustomersFromOrders } from '../utils/customerProductUtils';
import { handleTokenExpired } from './googleAuthService';
import {
  SHEET_TABS,
  SHEET_HEADERS as ARDEN_SHEET_HEADERS,
  customerToSheetRow,
} from './twoWaySyncCore';

export interface SpreadsheetInfo {
  id: string;
  title: string;
  sheetNames: string[];
  url: string;
}

export interface SheetSyncConfig {
  spreadsheetId: string;
  spreadsheetTitle?: string;
  sheetName: string;
  customerSheetName?: string;
  autoSync: boolean;
  lastSyncedAt?: string;
}

const STORAGE_KEY = 'garment_sheet_sync_config';
const SETTINGS_COLLECTION = 'settings';
const SHEET_DOC_ID = 'google_sheets';

const DEMO_READONLY_SHEET_ID = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';

/**
 * Extract spreadsheet ID from either a direct ID or a full Google Sheet URL
 */
export function extractSpreadsheetId(input: string): string {
  if (!input) return '';
  let str = input.trim().replace(/^["']|["']$/g, '');
  if (str.includes(DEMO_READONLY_SHEET_ID)) return '';

  // Case 1: Standard URL matching /spreadsheets/.../d/{id}
  const match = str.match(/\/spreadsheets(?:\/u\/\d+)?\/d\/([a-zA-Z0-9-_]+)/i);
  if (match && match[1]) {
    return match[1] === DEMO_READONLY_SHEET_ID ? '' : match[1];
  }

  // Case 2: Without leading slash or protocol e.g. docs.google.com/spreadsheets/d/{id}
  const matchNoSlash = str.match(/spreadsheets(?:\/u\/\d+)?\/d\/([a-zA-Z0-9-_]+)/i);
  if (matchNoSlash && matchNoSlash[1]) {
    return matchNoSlash[1] === DEMO_READONLY_SHEET_ID ? '' : matchNoSlash[1];
  }

  // Case 3: Google Drive file link e.g. drive.google.com/file/d/{id}
  const matchDrive = str.match(/\/file\/d\/([a-zA-Z0-9-_]+)/i);
  if (matchDrive && matchDrive[1]) {
    return matchDrive[1] === DEMO_READONLY_SHEET_ID ? '' : matchDrive[1];
  }

  // Case 4: Stripping trailing params and paths if pasted like {id}/edit or {id}?usp=sharing
  str = str.split('?')[0].split('#')[0];
  if (str.includes('/')) {
    const parts = str.split('/').filter(Boolean);
    const candidate = parts.find((p) => p.length >= 25 && /^[a-zA-Z0-9-_]+$/.test(p));
    if (candidate) return candidate === DEMO_READONLY_SHEET_ID ? '' : candidate;
    const last = parts[parts.length - 1];
    if (last && /^[a-zA-Z0-9-_]+$/.test(last)) return last === DEMO_READONLY_SHEET_ID ? '' : last;
  }

  const finalId = str.trim();
  return finalId === DEMO_READONLY_SHEET_ID ? '' : finalId;
}

/**
 * Convert 0-indexed column number to Google Sheet Column letters (0 -> A, 25 -> Z, 26 -> AA)
 */
export function colIndexToLetter(colIndex: number): string {
  let temp = colIndex + 1;
  let letter = '';
  while (temp > 0) {
    const mod = (temp - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    temp = Math.floor((temp - mod) / 26);
  }
  return letter;
}

// In-memory cache for metadata and structure to prevent redundant API roundtrips
const metadataCache = new Map<string, { info: SpreadsheetInfo; expiresAt: number }>();
const structureCache = new Map<string, { structure: any; expiresAt: number }>();

/**
 * Fetch spreadsheet metadata to get title and tab names
 */
export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string,
  bypassCache = false
): Promise<SpreadsheetInfo> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  if (!cleanId || cleanId.length < 15 || cleanId.includes('/') || cleanId.includes(' ')) {
    throw new Error(
      'Liên kết hoặc ID Google Sheet không hợp lệ. Vui lòng dán liên kết đầy đủ từ thanh địa chỉ trình duyệt (Ví dụ: https://docs.google.com/spreadsheets/d/1BxiMVs.../edit)'
    );
  }

  const now = Date.now();
  if (!bypassCache && metadataCache.has(cleanId)) {
    const cached = metadataCache.get(cleanId)!;
    if (cached.expiresAt > now) {
      return cached.info;
    }
  }

  let res: Response;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 9000);
    res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
  } catch (netErr: any) {
    if (netErr?.name === 'AbortError') {
      throw new Error('Kết nối Google Sheets quá hạn (timeout). Vui lòng thử lại.');
    }
    throw new Error(`Lỗi kết nối mạng đến Google Sheets: ${netErr.message || 'Không thể gửi yêu cầu'}`);
  }

  if (!res.ok) {
    let errBody: any = {};
    try {
      errBody = await res.json();
    } catch {
      // ignore JSON parse error
    }

    const rawMsg = errBody.error?.message || '';

    if (res.status === 401) {
      handleTokenExpired();
      throw new Error(
        'Phiên đăng nhập Google đã hết hạn (khoảng 1 giờ). Vui lòng bấm vào "GG Sheet" để gia hạn đăng nhập Google.'
      );
    }
    if (res.status === 403) {
      throw new Error(
        'Tài khoản Google hiện tại chưa có quyền truy cập hoặc chỉnh sửa file Google Sheet này. Hãy kiểm tra lại quyền Chia sẻ (Share) của file Sheet hoặc bấm "Tạo mới Sheet trên Drive".'
      );
    }
    if (res.status === 404) {
      throw new Error('Không tìm thấy bảng tính Google Sheet với liên kết này. Hãy kiểm tra lại ID bảng tính.');
    }
    if (res.status === 400) {
      if (rawMsg.includes('not supported for this document')) {
        throw new Error(
          'Tài liệu này không phải là Google Trang tính (Google Sheets). Nếu đây là file Excel (.xlsx) tải lên Google Drive, bạn cần nhấp đúp vào file trên Drive và chọn "Lưu dưới dạng Google Trang tính" để chuyển đổi trước khi kết nối.'
        );
      }
      throw new Error(
        rawMsg ||
          'Liên kết hoặc ID Google Sheet không đúng định dạng chuẩn (Mã 400). Hãy kiểm tra lại liên kết Google Sheet của bạn hoặc dùng nút "Tạo mới Google Sheet tự động".'
      );
    }

    throw new Error(rawMsg || `Lỗi tải bảng tính (${res.status})`);
  }

  const data = await res.json();
  const title = data.properties?.title || 'Không có tiêu đề';
  const sheetNames = (data.sheets || []).map((s: any) => s.properties?.title || 'Sheet1');

  const result: SpreadsheetInfo = {
    id: cleanId,
    title,
    sheetNames,
    url: `https://docs.google.com/spreadsheets/d/${cleanId}`,
  };

  metadataCache.set(cleanId, { info: result, expiresAt: now + 60000 });
  return result;
}

/**
 * Fetch existing header row (row 1) from user spreadsheet
 */
export async function getExistingSheetHeaders(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string
): Promise<string[]> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  try {
    const safeSheet = sheetName.replace(/'/g, "''");
    const range = `'${safeSheet}'!1:1`;
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(range)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (data.values && data.values.length > 0) {
      return data.values[0].map((v: any) => String(v || '').trim());
    }
  } catch (e) {
    console.warn('Failed to fetch existing sheet headers:', e);
  }
  return [];
}

/**
 * Create a new Google Spreadsheet directly in the user's Google Drive
 */
export async function createNewSpreadsheet(
  accessToken: string,
  title: string = 'QuanLyDonHang_ThoiTrangThienAn'
): Promise<SpreadsheetInfo> {
  const res = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title,
      },
      sheets: [
        {
          properties: {
            title: 'QuanLyDonHang',
            gridProperties: {
              frozenRowCount: 1,
            },
          },
        },
        {
          properties: {
            title: 'KhachHang',
            gridProperties: {
              frozenRowCount: 1,
            },
          },
        },
      ],
    }),
  });

  if (!res.ok) {
    if (res.status === 401) {
      handleTokenExpired();
      throw new Error('Phiên đăng nhập Google đã hết hạn (1 giờ). Vui lòng bấm "Gia hạn đăng nhập Google" để tiếp tục.');
    }
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error?.message || 'Không thể tạo bảng tính mới.');
  }

  const data = await res.json();
  const id = data.spreadsheetId;
  const sheetNames = (data.sheets || []).map((s: any) => s.properties?.title || 'Sheet');
  const firstSheet = sheetNames[0] || 'QuanLyDonHang';
  const secondSheet = sheetNames[1] || 'KhachHang';

  // 1. Write standard 29-column headers into Row 1 of Orders Sheet
  try {
    const lastCol = colIndexToLetter(SHEET_HEADERS.length - 1);
    const headerRange = `'${firstSheet.replace(/'/g, "''")}'!A1:${lastCol}1`;
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(headerRange)}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          range: headerRange,
          majorDimension: 'ROWS',
          values: [SHEET_HEADERS],
        }),
      }
    );
  } catch (hErr) {
    console.warn('Initial orders header write notice:', hErr);
  }

  // 2. Write standard 8-column headers into Row 1 of Customers Sheet
  try {
    const lastCustCol = colIndexToLetter(CUSTOMER_SHEET_HEADERS.length - 1);
    const custHeaderRange = `'${secondSheet.replace(/'/g, "''")}'!A1:${lastCustCol}1`;
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(custHeaderRange)}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          range: custHeaderRange,
          majorDimension: 'ROWS',
          values: [CUSTOMER_SHEET_HEADERS],
        }),
      }
    );
  } catch (hErr2) {
    console.warn('Initial customers header write notice:', hErr2);
  }

  return {
    id,
    title: data.properties?.title || title,
    sheetNames,
    url: data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${id}`,
  };
}

/**
 * Standard 8-column headers for Customers sheet
 */
export const CUSTOMER_SHEET_HEADERS = [
  'Mã khách hàng',
  'Tên khách hàng',
  'Số điện thoại',
  'Địa chỉ',
  'Loại khách',
  'Người liên hệ',
  'Ghi chú',
  'Danh mục mẫu may',
];

export function findCustomerSheetName(sheetNames: string[]): string | null {
  return (
    sheetNames.find((s) => {
      const l = s.toLowerCase().trim();
      return (
        l.includes('khách hàng') ||
        l.includes('khach hang') ||
        l.includes('khachhang') ||
        (l.includes('khách') && !l.includes('đơn')) ||
        l.includes('customer')
      );
    }) || null
  );
}

export function findOrderSheetName(sheetNames: string[]): string | null {
  return (
    sheetNames.find((s) => {
      const l = s.toLowerCase().trim();
      return (
        l.includes('đơn hàng') ||
        l.includes('don hang') ||
        l.includes('chi tiết') ||
        l.includes('quanlydonhang') ||
        l.includes('order')
      );
    }) || null
  );
}

export async function ensureCustomerSheetExists(
  accessToken: string,
  spreadsheetId: string,
  targetSheetName: string = 'KhachHang'
): Promise<string> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  try {
    const meta = await getSpreadsheetMetadata(accessToken, cleanId, true);
    const existing = findCustomerSheetName(meta.sheetNames);
    if (existing) return existing;

    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${cleanId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: targetSheetName,
                gridProperties: { frozenRowCount: 1 },
              },
            },
          },
        ],
      }),
    });
    if (res.ok) {
      metadataCache.delete(cleanId);
      return targetSheetName;
    }
  } catch (e) {
    console.warn('ensureCustomerSheetExists notice:', e);
  }
  return targetSheetName;
}

export async function pushCustomersToSheet(
  accessToken: string,
  spreadsheetId: string,
  customers: Customer[],
  customerSheetName?: string
): Promise<{ updatedRows: number; actualSheetName: string }> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  if (!cleanId) return { updatedRows: 0, actualSheetName: '' };

  let meta: SpreadsheetInfo;
  try {
    meta = await getSpreadsheetMetadata(accessToken, cleanId);
  } catch (err) {
    console.warn('Metadata lookup in pushCustomersToSheet:', err);
    return { updatedRows: 0, actualSheetName: '' };
  }

  let targetSheet = customerSheetName || findCustomerSheetName(meta.sheetNames) || 'KhachHang';
  if (!meta.sheetNames.includes(targetSheet)) {
    targetSheet = await ensureCustomerSheetExists(accessToken, cleanId, targetSheet);
  }

  const safeSheet = targetSheet.replace(/'/g, "''");

  // If 0 customers, clear everything below row 1 (Row 2 to 1000)
  if (customers.length === 0) {
    const clearRange = `'${safeSheet}'!A2:ZZ1000`;
    try {
      await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(clearRange)}:clear`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
    } catch (clearErr) {
      console.warn('Clear customers sheet notice:', clearErr);
    }
    return { updatedRows: 0, actualSheetName: targetSheet };
  }

  const isUnifiedArdenCustomerTab = targetSheet === SHEET_TABS.CUSTOMERS;
  const activeHeaders = isUnifiedArdenCustomerTab
    ? ARDEN_SHEET_HEADERS[SHEET_TABS.CUSTOMERS]
    : CUSTOMER_SHEET_HEADERS;

  const rows: any[][] = [
    activeHeaders,
    ...customers.map((c) =>
      isUnifiedArdenCustomerTab
        ? customerToSheetRow(c, 1)
        : [
            c.id,
            c.name,
            c.phone || '',
            c.address || '',
            c.customerType || 'Khách Sỉ',
            c.contactPerson || '',
            c.notes || '',
            (c.customProducts || []).map((p) => p.name).join(', '),
          ]
    ),
  ];

  const lastCol = colIndexToLetter(activeHeaders.length - 1);
  const rangeStr = `'${safeSheet}'!A1:${lastCol}${rows.length}`;

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(rangeStr)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        range: rangeStr,
        majorDimension: 'ROWS',
        values: rows,
      }),
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error?.message || `Lỗi ghi dữ liệu sheet Khách Hàng (${res.status})`);
  }

  // Clear extra trailing rows asynchronously
  const clearStart = rows.length + 1;
  const clearTrailing = `'${safeSheet}'!A${clearStart}:ZZ${clearStart + 100}`;
  fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(clearTrailing)}:clear`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  ).catch(() => {});

  return { updatedRows: customers.length, actualSheetName: targetSheet };
}

export async function pullCustomersFromSheet(
  accessToken: string,
  spreadsheetId: string,
  customerSheetName?: string
): Promise<Customer[]> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  if (!cleanId) return [];

  let meta: SpreadsheetInfo;
  try {
    meta = await getSpreadsheetMetadata(accessToken, cleanId);
  } catch {
    return [];
  }

  const targetSheet = customerSheetName || findCustomerSheetName(meta.sheetNames);
  if (!targetSheet || !meta.sheetNames.includes(targetSheet)) {
    return [];
  }

  const safeSheet = targetSheet.replace(/'/g, "''");
  const rangeStr = `'${safeSheet}'!A1:ZZ500`;

  try {
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(rangeStr)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (!res.ok) return [];

    const data = await res.json();
    const rows: any[][] = data.values || [];
    if (rows.length <= 1) return [];

    const headerRow = rows[0].map((h: any) => String(h || '').trim().toLowerCase());
    const colMap: Record<string, number> = {};
    headerRow.forEach((h: string, idx: number) => {
      if (h.includes('mã') || h === 'id') colMap['id'] = idx;
      else if (h.includes('tên') || h.includes('khách hàng')) colMap['name'] = idx;
      else if (h.includes('thoại') || h.includes('phone') || h.includes('sđt') || h.includes('sdt')) colMap['phone'] = idx;
      else if (h.includes('địa chỉ') || h.includes('address')) colMap['address'] = idx;
      else if (h.includes('loại')) colMap['customerType'] = idx;
      else if (h.includes('liên hệ')) colMap['contactPerson'] = idx;
      else if (h.includes('ghi chú') || h.includes('note')) colMap['notes'] = idx;
    });

    const parsed: Customer[] = [];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.length === 0) continue;
      const name = colMap['name'] !== undefined ? String(row[colMap['name']] || '').trim() : '';
      if (!name || name.toLowerCase() === 'tên khách hàng') continue;

      const id = (colMap['id'] !== undefined && row[colMap['id']])
        ? String(row[colMap['id']]).trim()
        : `KH${String(parsed.length + 1).padStart(3, '0')}`;
      const phone = colMap['phone'] !== undefined ? String(row[colMap['phone']] || '').trim() : '';
      const address = colMap['address'] !== undefined ? String(row[colMap['address']] || '').trim() : '';
      const rawType = colMap['customerType'] !== undefined ? String(row[colMap['customerType']] || '').trim() : '';
      const customerType = rawType.toLowerCase().includes('lẻ') ? 'Khách Lẻ' : 'Khách Sỉ';
      const contactPerson = colMap['contactPerson'] !== undefined ? String(row[colMap['contactPerson']] || '').trim() : '';
      const notes = colMap['notes'] !== undefined ? String(row[colMap['notes']] || '').trim() : '';

      parsed.push({
        id,
        name,
        phone,
        address,
        customerType,
        contactPerson,
        notes,
        customProducts: [],
      });
    }

    return parsed;
  } catch (e) {
    console.warn('pullCustomersFromSheet warning:', e);
    return [];
  }
}

/**
 * Standard 29-column headers matching the user's Vietnamese garment management sheet template
 */
export const SHEET_HEADERS = [
  'Mã đơn hàng',
  'Mã khách hàng',
  'Tên khách hàng',
  'Loại khách',
  'Ngày nhận đơn',
  'Ngày bắt đầu may',
  'Thời gian may (ngày)',
  'Ngày hẹn giao',
  'Đã chốt mẫu',
  'Tên sản phẩm',
  'Số mẫu',
  'Loại vải',
  'Loại hàng',
  'Màu sắc',
  'Size',
  'Số lượng đặt',
  'Số lượng thực may',
  'Đơn giá may',
  'Đơn giá thực tế',
  'Thành tiền dự kiến',
  'Tổng tiền hàng',
  'VAT (%)',
  'Tiền thuế VAT',
  'Tổng sau thuế',
  'Đã thanh toán',
  'Còn lại',
  'Tiến độ',
  'Trạng thái hóa đơn',
  'Ghi chú',
];

export type OrderFieldKey =
  | 'id'
  | 'customerCode'
  | 'customerName'
  | 'customerType'
  | 'orderDate'
  | 'startDate'
  | 'durationDays'
  | 'deadline'
  | 'isConfirmed'
  | 'productName'
  | 'sampleNumber'
  | 'vatBatch'
  | 'material'
  | 'category'
  | 'color'
  | 'size'
  | 'orderQty'
  | 'deliveredQty'
  | 'unitPrice'
  | 'newPrice'
  | 'estimatedTotal'
  | 'actualTotal'
  | 'vatRate'
  | 'vatAmount'
  | 'totalWithVat'
  | 'deposit'
  | 'remainingDebt'
  | 'inputStatus'
  | 'productionStage'
  | 'vatInvoiceStatus'
  | 'notes';

/**
 * Maps header strings to Order model property keys flexibly and accurately
 */
export function mapHeaderToField(headerStr: string): OrderFieldKey | null {
  const h = headerStr.trim().toLowerCase();
  if (!h) return null;

  // 1. Mã đơn hàng / id
  if (h.includes('mã đơn') || h.includes('mã đh') || h.includes('mã dh') || h.includes('madon') || h === 'id' || h === 'stt' || h === 'mã' || h.includes('số đh') || h.includes('sđh')) return 'id';

  // 2. Mã khách hàng
  if (h.includes('mã kh') || h.includes('mã khách') || h.includes('makh') || h.includes('mskh')) return 'customerCode';

  // 3. Loại khách
  if (h.includes('loại khách') || h.includes('phân loại khách')) return 'customerType';

  // 4. Tên khách hàng (avoid 'loại khách')
  if ((h.includes('tên khách') || h.includes('khách hàng') || h.includes('tenkh') || h.includes('customer') || h.includes('đối tác') || h.includes('họ tên') || h.includes('người mua') || h === 'kh') && !h.includes('loại')) return 'customerName';

  // 5. Ngày nhận đơn / Ngày đặt
  if (h.includes('nhận đơn') || h.includes('ngày nhận') || h.includes('ngày đặt') || h.includes('ngaydat') || h.includes('ngày đh') || h.includes('ngày tạo') || h.includes('ngày đơn') || h === 'ngày') return 'orderDate';

  // 6. Ngày bắt đầu may / Bắt đầu
  if (h.includes('bắt đầu') || h.includes('batdau') || h.includes('ngày bd')) return 'startDate';

  // 7. Thời gian may (ngày) / Số ngày
  if (h.includes('thời gian') || h.includes('số ngày') || h.includes('songay') || h.includes('thời hạn') || h.includes('sokien')) return 'durationDays';

  // 8. Ngày hẹn giao / Hạn giao
  if (h.includes('hẹn giao') || h.includes('hạn giao') || h.includes('ngày giao') || h.includes('hangiao') || h.includes('deadline') || h.includes('giao hàng') || h.includes('ngay giao')) return 'deadline';

  // 9. Đã chốt mẫu / Chốt
  if (h.includes('chốt') || h.includes('duyệt') || h.includes('chot') || h.includes('xác nhận')) return 'isConfirmed';

  // 10. Số mẫu
  if (h.includes('số mẫu') || h === 'mẫu số') return 'sampleNumber';

  // 11. Tên sản phẩm / Tên hàng
  if (h.includes('tên sản phẩm') || h.includes('tên hàng') || h.includes('sản phẩm') || h.includes('sanpham') || h.includes('mặt hàng') || h === 'hàng' || h === 'sp' || (h.includes('mẫu') && !h.includes('chốt') && !h.includes('số mẫu'))) return 'productName';

  // 12. Đợt xuất gộp VAT / Đợt
  if (h.includes('đợt') || h.includes('batch')) return 'vatBatch';

  // 13. Loại vải / Chất liệu
  if (h.includes('loại vải') || h.includes('chất liệu') || h.includes('chatlieu') || h.includes('vải')) return 'material';

  // 14. Loại hàng / Loại
  if (h.includes('loại hàng') || h.includes('loại') || h.includes('phân loại') || h.includes('danh mục') || h.includes('category')) return 'category';

  // 15. Màu sắc
  if (h.includes('màu') || h.includes('mausac') || h.includes('color')) return 'color';

  // 16. Size / Kích thước
  if (h.includes('size') || h.includes('kích thước') || h.includes('kichthuoc') || h === 'sz') return 'size';

  // 17. Số lượng thực may / SL giao thực tế (Check BEFORE 'số lượng đặt'!)
  if (h.includes('thực may') || h.includes('sl giao') || h.includes('số lượng giao') || h.includes('thực giao') || h.includes('đã giao') || h.includes('sl thực')) return 'deliveredQty';

  // 18. Số lượng đặt
  if (h.includes('số lượng đặt') || h.includes('sl đặt') || h.includes('số lượng') || h.includes('sldat') || h === 'sl' || h === 'qty' || h === 'soluong') return 'orderQty';

  // 19. Đơn giá thực tế / Giá mới
  if (h.includes('đơn giá thực tế') || h.includes('giá thực tế') || h.includes('giá mới') || h.includes('giamoi')) return 'newPrice';

  // 20. Đơn giá may / Đơn giá
  if (h.includes('đơn giá may') || h.includes('đơn giá') || h.includes('dongia') || h.includes('price') || h === 'giá' || h.includes('giá bán') || h.includes('giá/cái')) return 'unitPrice';

  // 21. Thành tiền dự kiến
  if (h.includes('thành tiền dự kiến') || h.includes('dự kiến') || h === 'thành tiền') return 'estimatedTotal';

  // 22. Tổng tiền hàng / Thành tiền thực tế
  if (h.includes('tổng tiền hàng') || h.includes('thành tiền (thực tế)') || h.includes('thành tiền thực tế') || h.includes('thực thu')) return 'actualTotal';

  // 23. VAT (%) / Thuế suất
  if (h.includes('vat (%)') || h.includes('% vat') || h.includes('thuế suất') || h.includes('vat%') || h === 'vat') return 'vatRate';

  // 24. Tiền thuế VAT
  if (h.includes('tiền thuế') || h.includes('tiền vat') || h.includes('vat amount')) return 'vatAmount';

  // 25. Tổng sau thuế / Tổng tiền (+Thuế)
  if (h.includes('tổng sau thuế') || h.includes('tổng tiền (+thuế)') || h.includes('tổng tiền (+ thuế)') || h.includes('tổng thanh toán') || h.includes('tongtien') || h.includes('tổng cộng') || h.includes('tổng chi phí')) return 'totalWithVat';

  // 26. Đã thanh toán / Tiền cọc
  if (h.includes('đã thanh toán') || h.includes('tiền cọc') || h.includes('đã cọc') || h.includes('cọc') || h.includes('tạm ứng') || h.includes('deposit') || h.includes('đã trả')) return 'deposit';

  // 27. Còn lại / Công nợ còn lại
  if (h.includes('còn lại') || h.includes('công nợ') || h.includes('conlai') || h.includes('nợ') || h.includes('còn thiếu') || h.includes('còn nợ')) return 'remainingDebt';

  // 28. Trạng thái hóa đơn / Hóa đơn VAT
  if (h.includes('hóa đơn') || h.includes('hoá đơn') || h.includes('hđ vat') || h.includes('xuất vat')) return 'vatInvoiceStatus';

  // 29. Tiến độ chuyền may / Công đoạn may (5 bước: Chưa cọc, Chưa may, Đang may, May xong, Giao hàng)
  if (h.includes('chuyền may') || h.includes('tiến độ may') || h.includes('công đoạn') || h.includes('giai đoạn') || h.includes('quy trình may')) return 'productionStage';

  // 30. Tiến độ / Trạng thái
  if (h.includes('tiến độ') || h.includes('trạng thái') || h.includes('trangthai') || h.includes('tình trạng') || h.includes('status')) return 'inputStatus';

  // 31. Ghi chú
  if (h.includes('ghi chú') || h.includes('ghichu') || h.includes('notes') || h.includes('lưu ý') || h.includes('note')) return 'notes';

  return null;
}

/**
 * Gets formatted value for an order property
 */
function getOrderFieldValue(order: Order, field: OrderFieldKey): any {
  switch (field) {
    case 'id': return order.id || '';
    case 'customerCode': return order.customerCode || '';
    case 'customerName': return order.customerName || '';
    case 'customerType': return order.customerType || 'Khách Sỉ';
    case 'orderDate': return order.orderDate || '';
    case 'startDate': return order.startDate || '';
    case 'durationDays': return order.durationDays ?? 14;
    case 'deadline': return order.deadline || '';
    case 'isConfirmed': return order.isConfirmed ? 'Có' : 'Không';
    case 'productName': return order.productName || '';
    case 'sampleNumber': return order.productName || '';
    case 'vatBatch': {
      // Extract numeric batch e.g. "Đợt 1" -> 1 so Google Sheets Number Data Validation passes
      const batchNum = parseInt(String(order.vatBatch || '').replace(/\D/g, ''), 10);
      return batchNum > 0 ? batchNum : (order.vatBatch || 1);
    }
    case 'material': return order.material || '';
    case 'category': return order.category || 'Áo';
    case 'color': return order.color || '';
    case 'size': return order.size || '';
    case 'orderQty': return order.orderQty ?? 0;
    case 'deliveredQty': return order.deliveredQty ?? 0;
    case 'unitPrice': return order.unitPrice ?? 0;
    case 'newPrice': return order.newPrice || '';
    case 'estimatedTotal': return order.estimatedTotal ?? 0;
    case 'actualTotal': return order.actualTotal ?? 0;
    case 'vatRate': return order.vatRate !== undefined ? Math.round(order.vatRate * 100) : 8;
    case 'vatAmount': return order.inputStatus === 'Đã hủy' ? 0 : (order.vatAmount ?? 0);
    case 'totalWithVat': return order.inputStatus === 'Đã hủy' ? 0 : (order.totalWithVat ?? 0);
    case 'deposit': return order.paidAmount ?? order.deposit ?? 0;
    case 'remainingDebt': return order.inputStatus === 'Đã hủy' ? 0 : (order.remainingDebt ?? 0);
    case 'productionStage': return order.productionStage || (order.deliveredQty >= order.orderQty && order.orderQty > 0 ? 'Giao hàng' : ((order.paidAmount ?? order.deposit ?? 0) === 0 && order.customerType !== 'Khách Sỉ' ? 'Chưa cọc' : 'Đang may'));
    case 'inputStatus': return order.productionStage || order.inputStatus || (order.deliveredQty >= order.orderQty && order.orderQty > 0 ? 'Hoàn thành' : 'Đang SX');
    case 'vatInvoiceStatus': return order.vatInvoiceStatus || 'Chờ xuất gộp';
    case 'notes': return order.notes || '';
    default: return '';
  }
}

/**
 * Detect sheet structure: locates header row index and data start row dynamically
 */
export async function detectSheetStructure(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  bypassCache = false
): Promise<{
  actualSheetName: string;
  headerRowIndex: number;
  dataStartRow: number;
  headers: string[];
}> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  let targetSheet = sheetName || 'Đơn hàng chi tiết';
  const cacheKey = `${cleanId}_${targetSheet}`;
  const now = Date.now();

  if (!bypassCache && structureCache.has(cacheKey)) {
    const cached = structureCache.get(cacheKey)!;
    if (cached.expiresAt > now) {
      return cached.structure;
    }
  }

  // 1. Check actual metadata sheet names first to ensure valid tab name
  try {
    const meta = await getSpreadsheetMetadata(accessToken, cleanId);
    if (meta.sheetNames && meta.sheetNames.length > 0) {
      if (meta.sheetNames.includes(sheetName)) {
        targetSheet = sheetName;
      } else {
        const found = meta.sheetNames.find(
          (s) =>
            s.toLowerCase().includes('đơn hàng') ||
            s.toLowerCase().includes('don hang') ||
            s.toLowerCase().includes('chi tiết')
        );
        targetSheet = found || meta.sheetNames[0];
      }
    }
  } catch (err) {
    console.warn('Metadata sheet lookup notice:', err);
  }

  const safeSheet = targetSheet.replace(/'/g, "''");
  const range = `'${safeSheet}'!A1:ZZ15`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 9000);
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(range)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const rows: any[][] = data.values || [];

      let bestRowIdx = -1;
      let maxMatchCount = 0;
      let bestHeaders: string[] = [];

      for (let r = 0; r < rows.length; r++) {
        const row = rows[r] || [];
        let matchCount = 0;

        row.forEach((cellVal) => {
          const field = mapHeaderToField(String(cellVal || ''));
          if (field) matchCount++;
        });

        // Require at least 3 recognized column headers so a data row is never mistaken for a header row
        if (matchCount > maxMatchCount && matchCount >= 3) {
          maxMatchCount = matchCount;
          bestRowIdx = r;
          bestHeaders = row.map((v: any) => String(v || '').trim());
        }
      }

      if (bestRowIdx >= 0 && bestHeaders.length > 0) {
        const result = {
          actualSheetName: targetSheet,
          headerRowIndex: bestRowIdx + 1,
          dataStartRow: bestRowIdx + 2,
          headers: bestHeaders,
        };
        structureCache.set(cacheKey, { structure: result, expiresAt: now + 60000 });
        return result;
      }
    }
  } catch (e) {
    console.warn('detectSheetStructure warning:', e);
  }

  const fallback = {
    actualSheetName: targetSheet,
    headerRowIndex: 1,
    dataStartRow: 2,
    headers: SHEET_HEADERS,
  };
  structureCache.set(cacheKey, { structure: fallback, expiresAt: now + 60000 });
  return fallback;
}

/**
 * Default fallback configuration for Google Sheet sync across accounts
 */
export const DEFAULT_SHEET_SYNC_CONFIG: SheetSyncConfig = {
  spreadsheetId: '',
  spreadsheetTitle: 'Sổ Chi Tiết Đơn Hàng Thiên Ân',
  sheetName: 'QuanLyDonHang',
  customerSheetName: 'KhachHang',
  autoSync: true,
};

/**
 * Copies a formula string from a source row number to a target row number.
 * Updates all cell references that refer to sourceRow to targetRow.
 * Example: copyFormulaToRow("=IF(T2>0, ROUND(T2*(U2/100),0), 0)", 2, 3)
 * Returns: "=IF(T3>0, ROUND(T3*(U3/100),0), 0)"
 */
export function copyFormulaToRow(formula: string, sourceRow: number, targetRow: number): string {
  if (!formula || typeof formula !== 'string' || !formula.startsWith('=')) {
    return formula;
  }
  const regex = new RegExp(`([A-Za-z]+)${sourceRow}\\b`, 'g');
  return formula.replace(regex, `$1${targetRow}`);
}

/**
 * Push all orders from Web App to Google Sheet preserving template titles, headers & formulas
 */
export async function pushOrdersToSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  ordersInput: Order[]
): Promise<{ updatedRows: number; actualSheetName: string; spreadsheetTitle?: string }> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  if (!cleanId) {
    throw new Error('Chưa kết nối file Google Sheet hợp lệ. Vui lòng bấm nút "GG Sheet" để nhập link bảng tính hoặc bấm "Tạo mới Sheet trên Drive".');
  }

  // 1. Resolve sheet tab and title
  let targetSheetName = sheetName || 'QuanLyDonHang';
  let title = 'Google Sheet';
  try {
    const meta = await getSpreadsheetMetadata(accessToken, cleanId);
    title = meta.title || title;
    if (meta.sheetNames && meta.sheetNames.length > 0) {
      if (!meta.sheetNames.includes(targetSheetName)) {
        targetSheetName = meta.sheetNames.find((s) => s.includes('chi tiết') || s.includes('Đơn hàng') || s.includes('QuanLyDonHang')) || meta.sheetNames[0];
      }
    }
  } catch (mErr: any) {
    console.warn('Metadata verification before push:', mErr);
  }

  // Save resolved config
  const cfg = getSavedSyncConfig();
  saveSyncConfig({
    spreadsheetId: cleanId,
    spreadsheetTitle: title,
    sheetName: targetSheetName,
    autoSync: cfg?.autoSync ?? true,
    lastSyncedAt: new Date().toLocaleString('vi-VN'),
  });

  const orders = Array.isArray(ordersInput) ? [...ordersInput] : getLocalCachedOrders();
  orders.sort((a, b) => {
    const numA = parseInt(a.id.replace(/\D/g, ''), 10) || 0;
    const numB = parseInt(b.id.replace(/\D/g, ''), 10) || 0;
    return numA - numB;
  });

  // 2. Detect template structure
  const structure = await detectSheetStructure(accessToken, cleanId, targetSheetName);
  const useHeaders = structure.headers.length >= 3 ? structure.headers : SHEET_HEADERS;
  const lastColLetter = colIndexToLetter(useHeaders.length - 1);
  const headerRowIndex = structure.headerRowIndex || 1;
  const dataStartRow = structure.dataStartRow || 2;

  // Build field -> column letter map for dynamic formula generation
  const colLetterMap: Partial<Record<OrderFieldKey, string>> = {};
  useHeaders.forEach((headerStr, colIdx) => {
    const field = mapHeaderToField(headerStr);
    if (field && !colLetterMap[field]) {
      colLetterMap[field] = colIndexToLetter(colIdx);
    }
  });

  const safeSheet = targetSheetName.replace(/'/g, "''");

  // 3. Build data rows from authoritative App Order objects
  const dataRows: any[][] = [];
  orders.forEach((o, rowIdx) => {
    const r = dataStartRow + rowIdx;
    const row = new Array(useHeaders.length).fill('');

    useHeaders.forEach((headerStr, colIdx) => {
      const field = mapHeaderToField(headerStr);

      const hasMultiItems = Array.isArray(o.items) && o.items.length > 0;
      const isCancelled = o.inputStatus === 'Đã hủy';
      const hasAdj = Boolean(o.adjustmentAmount && o.adjustmentAmount !== 0);

      // Priority 1: Calculated financial columns match Data Core accounting rules ("Giao tới đâu tính nợ tới đó")
      if (field === 'estimatedTotal') {
        const ordQtyCol = colLetterMap['orderQty'];
        const priceCol = colLetterMap['unitPrice'];
        row[colIdx] =
          !hasMultiItems && ordQtyCol && priceCol
            ? `=${ordQtyCol}${r}*${priceCol}${r}`
            : (o.estimatedTotal ?? 0);
      } else if (field === 'actualTotal') {
        if (isCancelled) {
          row[colIdx] = 0;
        } else if (hasMultiItems || hasAdj) {
          row[colIdx] = o.actualTotal ?? 0;
        } else {
          const delQtyCol = colLetterMap['deliveredQty'];
          const priceCol = colLetterMap['unitPrice'];
          const newPriceCol = colLetterMap['newPrice'];
          if (delQtyCol && priceCol) {
            if (newPriceCol && o.newPrice && Number(o.newPrice) > 1000) {
              row[colIdx] = `=IF(${delQtyCol}${r}>0, ${delQtyCol}${r}*${newPriceCol}${r}, 0)`;
            } else {
              row[colIdx] = `=IF(${delQtyCol}${r}>0, ${delQtyCol}${r}*${priceCol}${r}, 0)`;
            }
          } else {
            row[colIdx] = o.actualTotal ?? 0;
          }
        }
      } else if (field === 'vatAmount') {
        if (isCancelled) {
          row[colIdx] = 0;
        } else {
          const actCol = colLetterMap['actualTotal'];
          const rateCol = colLetterMap['vatRate'];
          row[colIdx] =
            actCol && rateCol
              ? `=IF(${actCol}${r}>0, ROUND(${actCol}${r}*IF(${rateCol}${r}>1, ${rateCol}${r}/100, ${rateCol}${r}), 0), 0)`
              : (o.vatAmount ?? 0);
        }
      } else if (field === 'totalWithVat') {
        if (isCancelled) {
          row[colIdx] = 0;
        } else if (hasAdj) {
          const actCol = colLetterMap['actualTotal'];
          const vatCol = colLetterMap['vatAmount'];
          row[colIdx] =
            actCol && vatCol
              ? `=MAX(0, ${actCol}${r}+${vatCol}${r}+(${o.adjustmentAmount || 0}))`
              : (o.totalWithVat ?? 0);
        } else {
          const actCol = colLetterMap['actualTotal'];
          const vatCol = colLetterMap['vatAmount'];
          row[colIdx] =
            actCol && vatCol ? `=IF(${actCol}${r}>0, ${actCol}${r}+${vatCol}${r}, 0)` : (o.totalWithVat ?? 0);
        }
      } else if (field === 'remainingDebt') {
        if (isCancelled) {
          row[colIdx] = 0;
        } else {
          const totCol = colLetterMap['totalWithVat'];
          const depCol = colLetterMap['deposit'];
          row[colIdx] =
            totCol && depCol ? `=MAX(0, ${totCol}${r}-${depCol}${r})` : (o.remainingDebt ?? 0);
        }
      }
      // Priority 2: Standard mapped fields ALWAYS reflect the exact value from the App Order (Create / Edit / Delete)
      else if (field) {
        row[colIdx] = getOrderFieldValue(o, field);
      }
    });
    dataRows.push(row);
  });

  // 4. If all orders were deleted (dataRows.length === 0), clear all data rows below header and return immediately
  if (dataRows.length === 0) {
    const clearAllRange = `'${safeSheet}'!A${dataStartRow}:ZZ2000`;
    try {
      const clearController = new AbortController();
      const clearTimeoutId = setTimeout(() => clearController.abort(), 6000);
      await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(clearAllRange)}:clear`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: clearController.signal,
        }
      );
      clearTimeout(clearTimeoutId);
    } catch (clearErr) {
      console.warn('Clear all notice:', clearErr);
    }

    return {
      updatedRows: 0,
      actualSheetName: targetSheetName,
      spreadsheetTitle: title,
    };
  }

  // 5. Update data (and headers in a single fast write if starting at row 1)
  const isStandardLayout = headerRowIndex === 1 && dataStartRow === 2;
  const payloadRows = isStandardLayout ? [useHeaders, ...dataRows] : dataRows;
  const startRowToWrite = isStandardLayout ? 1 : dataStartRow;
  const endRow = startRowToWrite + payloadRows.length - 1;
  const rangeStr = `'${safeSheet}'!A${startRowToWrite}:${lastColLetter}${endRow}`;

  const putController = new AbortController();
  const putTimeoutId = setTimeout(() => putController.abort(), 10000);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(rangeStr)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        range: rangeStr,
        majorDimension: 'ROWS',
        values: payloadRows,
      }),
      signal: putController.signal,
    }
  );
  clearTimeout(putTimeoutId);

  if (!res.ok) {
    if (res.status === 401) {
      handleTokenExpired();
      throw new Error('Phiên đăng nhập Google Sheets đã hết hạn (1 giờ). Vui lòng bấm "GG Sheet" để gia hạn đăng nhập.');
    }
    if (res.status === 403) {
      throw new Error('Tài khoản Google chưa có quyền chỉnh sửa file Google Sheet này. Hãy kiểm tra quyền Chia sẻ của Sheet.');
    }
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error?.message || `Lỗi cập nhật Google Sheet (${res.status})`);
  }

  // 6. Asynchronously clear any trailing rows in background without blocking response
  const clearStart = endRow + 1;
  const clearRange = `'${safeSheet}'!A${clearStart}:ZZ${clearStart + 150}`;
  fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(clearRange)}:clear`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  ).catch((clearErr) => {
    console.warn('Background clear trailing rows notice:', clearErr);
  });

  const result = await res.json();
  return {
    updatedRows: result.updatedRows || dataRows.length,
    actualSheetName: targetSheetName,
    spreadsheetTitle: title,
  };
}

/**
 * Pull orders from Google Sheet into Web App respecting user's sheet column structure
 */
export async function pullOrdersFromSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string
): Promise<Order[]> {
  const cleanId = extractSpreadsheetId(spreadsheetId);

  // Detect structure to get header row and data start row
  const structure = await detectSheetStructure(accessToken, cleanId, sheetName);
  const dataStartRow = structure.dataStartRow;
  const headerRow = structure.headers;
  const targetSheetName = structure.actualSheetName || sheetName;

  const safeSheet = targetSheetName.replace(/'/g, "''");
  const rangeStr = `'${safeSheet}'!A${dataStartRow}:ZZ1000`;

  const pullController = new AbortController();
  const pullTimeoutId = setTimeout(() => pullController.abort(), 9000);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(rangeStr)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: pullController.signal,
    }
  );
  clearTimeout(pullTimeoutId);

  if (!res.ok) {
    if (res.status === 401) {
      handleTokenExpired();
      throw new Error('Phiên đăng nhập Google Sheets đã hết hạn (1 giờ). Vui lòng bấm "GG Sheet" để gia hạn đăng nhập.');
    }
    if (res.status === 403) {
      throw new Error('Tài khoản Google chưa có quyền đọc file Google Sheet này. Hãy kiểm tra quyền Chia sẻ của Sheet.');
    }
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error?.message || `Lỗi đọc dữ liệu từ Google Sheet (${res.status})`);
  }

  // Save resolved sheetName and spreadsheetId so subsequent Add/Edit/Delete auto-syncs to this exact sheet
  const currentCfg = getSavedSyncConfig();
  saveSyncConfig({
    spreadsheetId: cleanId,
    spreadsheetTitle: currentCfg.spreadsheetTitle || 'Google Sheet',
    sheetName: targetSheetName,
    autoSync: currentCfg.autoSync ?? true,
    lastSyncedAt: new Date().toLocaleString('vi-VN'),
  });

  const data = await res.json();
  const rows: any[][] = data.values || [];

  if (rows.length === 0) {
    throw new Error('Bảng tính không có dữ liệu đơn hàng nào.');
  }

  // Map each field to its column index
  const colMap: Partial<Record<OrderFieldKey, number>> = {};
  headerRow.forEach((h, colIdx) => {
    const field = mapHeaderToField(h);
    if (field && colMap[field] === undefined) {
      colMap[field] = colIdx;
    }
  });

  const parsedOrders: Order[] = [];

  const codeMap: Record<string, string> = {
    'KH02': 'Thời Trang An Phát',
    'KH03': 'Công Ty May Mặc VinaStyle',
    'KH04': 'Boutique Minh Thư',
    'KH002': 'Nhã viên',
    'KH003': 'Bích Hà',
    'KH004': 'Cường Phát',
    'KH005': 'Dương Thành',
    'KH006': 'Đông Nam',
  };

  const nameMap: Record<string, string> = {
    'thời trang an phát': 'KH02',
    'công ty may mặc vinastyle': 'KH03',
    'boutique minh thư': 'KH04',
    'nhã viên': 'KH002',
    'nhavien': 'KH002',
    'nha vien': 'KH002',
    'bích hà': 'KH003',
    'bich ha': 'KH003',
    'cường phát': 'KH004',
    'cuong phat': 'KH004',
    'dương thành': 'KH005',
    'duong thanh': 'KH005',
    'đông nam': 'KH006',
    'dong nam': 'KH006',
  };

  // Also include any existing customers from local cache
  const existingCusts = getLocalCachedCustomers();
  existingCusts.forEach((c) => {
    if (c.id && c.name) {
      codeMap[c.id.toUpperCase()] = c.name;
      nameMap[c.name.trim().toLowerCase()] = c.id;
    }
  });

  const cachedLocalList = getLocalCachedOrders();
  const cachedLocalMap = new Map(cachedLocalList.map((o) => [o.id, o]));

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;

    const idCol = colMap['id'];
    const rawId = idCol !== undefined && idCol < row.length ? String(row[idCol] || '').trim() : '';

    // Skip total/summary rows
    if (rawId.toLowerCase().includes('tổng') || rawId.toLowerCase().includes('total') || rawId.toLowerCase().includes('cộng')) {
      continue;
    }

    // Check if the row contains any meaningful order data
    const hasOrderContent = row.some((val) => {
      const str = String(val || '').trim();
      return str.length > 0 && !str.toLowerCase().includes('tổng');
    });

    if (!hasOrderContent) {
      continue;
    }

    // Auto-generate or normalize ID if rawId is missing or plain number
    let finalId = rawId;
    if (!finalId) {
      const maxNum = parsedOrders.reduce((max, o) => {
        const num = parseInt(o.id.replace(/\D/g, ''), 10) || 0;
        return num > max ? num : max;
      }, 0);
      finalId = `DN${maxNum > 0 ? maxNum + 1 : parsedOrders.length + 1}`;
    } else if (!finalId.toUpperCase().startsWith('DN') && /^\d+$/.test(finalId)) {
      finalId = `DN${finalId}`;
    }

    const getValue = (field: OrderFieldKey, defaultVal: any = '') => {
      const idx = colMap[field];
      if (idx !== undefined && idx < row.length && row[idx] !== undefined && row[idx] !== null) {
        return row[idx];
      }
      return defaultVal;
    };

    const rawCode = String(getValue('customerCode', '')).trim();
    const rawName = String(getValue('customerName', '')).trim();

    let customerCode = rawCode;
    let customerName = rawName;

    // Smart resolution
    if (customerCode && (!customerName || customerName.toLowerCase() === 'khách hàng' || customerName === customerCode)) {
      customerName = codeMap[customerCode.toUpperCase()] || customerCode;
    } else if (customerName && customerName.toLowerCase() !== 'khách hàng' && !customerCode) {
      customerCode = nameMap[customerName.toLowerCase().trim()] || '';
    }

    if (!customerName || customerName.toLowerCase() === 'khách hàng') {
      customerName = customerCode ? (codeMap[customerCode.toUpperCase()] || customerCode) : '';
    }

    let orderDate = String(getValue('orderDate', '')).trim();
    const startDate = String(getValue('startDate', '')).trim();
    if (!orderDate && startDate) {
      orderDate = startDate;
    } else if (!orderDate) {
      orderDate = new Date().toISOString().split('T')[0];
    }

    const durationDays = parseInt(String(getValue('durationDays', '14')).replace(/\D/g, ''), 10) || 14;
    
    let deadline = String(getValue('deadline', '')).trim();
    if (!deadline && startDate) {
      const d = new Date(startDate);
      if (!isNaN(d.getTime())) {
        d.setDate(d.getDate() + durationDays);
        deadline = d.toISOString().split('T')[0];
      }
    }

    const isConfirmedStr = String(getValue('isConfirmed', '')).trim().toLowerCase();
    const isConfirmed =
      isConfirmedStr.includes('có') ||
      isConfirmedStr.includes('co') ||
      isConfirmedStr.includes('✓') ||
      isConfirmedStr.includes('chốt') ||
      isConfirmedStr.includes('true') ||
      isConfirmedStr === '1' ||
      isConfirmedStr === 'x' ||
      isConfirmedStr === 'yes';
    const rawCustomerType = String(getValue('customerType', 'Khách sỉ')).trim();
    const customerType: 'Khách Sỉ' | 'Khách Lẻ' = rawCustomerType.toLowerCase().includes('lẻ') ? 'Khách Lẻ' : 'Khách Sỉ';
    const productName = String(getValue('productName', 'Sản phẩm may mặc')).trim();
    const vatBatchRaw = String(getValue('vatBatch', '1')).trim();
    const vatBatch = vatBatchRaw.includes('Đợt') ? vatBatchRaw : `Đợt ${vatBatchRaw || '1'}`;
    const material = String(getValue('material', 'KATE')).trim() || 'KATE';
    const categoryRaw = String(getValue('category', 'Áo')).trim();
    const category = categoryRaw || 'Áo';
    const color = String(getValue('color', 'Đen')).trim() || 'Đen';
    const size = String(getValue('size', '1,2')).trim() || '1,2';

    const orderQty = Number(String(getValue('orderQty', 0)).replace(/[^0-9]/g, '')) || 0;
    const deliveredQty = Number(String(getValue('deliveredQty', 0)).replace(/[^0-9]/g, '')) || 0;

    let unitPrice = 0;
    const cleanPrice = String(getValue('unitPrice', '')).replace(/[^0-9]/g, '');
    if (cleanPrice) unitPrice = parseInt(cleanPrice, 10);

    let newPrice = String(getValue('newPrice', '')).trim();
    const numNewPrice = Number(newPrice.replace(/[^0-9]/g, '')) || 0;
    // If newPrice in Google Sheet is suspiciously tiny (e.g. <= 1000) or equals deliveredQty while unitPrice > 10000, don't treat it as unit price!
    if (numNewPrice > 0 && numNewPrice <= 1000 && unitPrice > 10000) {
      newPrice = '';
    }

    const rawDeposit = String(getValue('deposit', '0')).replace(/[^0-9]/g, '');
    const deposit = rawDeposit ? parseInt(rawDeposit, 10) : 0;

    const notes = String(getValue('notes', '')).trim();

    let vatRate = 0.08;
    const vText = String(getValue('vatRate', '8%'));
    if (vText.includes('13') || vText.includes('0.13')) vatRate = 0.13;
    if (vText.includes('0%') || vText === '0') vatRate = 0;

    const rawInputStatus = String(getValue('inputStatus', '')).trim();
    const rawStage = String(getValue('productionStage', '')).trim();
    const rawInvoiceStatus = String(getValue('vatInvoiceStatus', '')).trim();

    // Map production stage (5 stages: 'Chưa cọc' | 'Chưa may' | 'Đang may' | 'May xong' | 'Giao hàng')
    let resolvedStage: Order['productionStage'] = undefined;
    const stageCandidate = rawStage || rawInputStatus;
    if (stageCandidate) {
      const lower = stageCandidate.toLowerCase();
      if (lower.includes('chưa cọc') || lower.includes('chua coc')) resolvedStage = 'Chưa cọc';
      else if (lower.includes('chưa may') || lower.includes('chua may') || lower.includes('cắt vải') || lower.includes('cat vai')) resolvedStage = 'Chưa may';
      else if (lower.includes('đang may') || lower.includes('dang may') || lower.includes('lên chuyền') || lower.includes('len chuyen')) resolvedStage = 'Đang may';
      else if (lower.includes('may xong') || lower.includes('kcs') || lower.includes('là ủi') || lower.includes('đóng gói')) resolvedStage = 'May xong';
      else if (lower.includes('giao hàng') || lower.includes('giao hang') || lower.includes('đã xuất xưởng') || lower.includes('hoàn thành')) resolvedStage = 'Giao hàng';
    }

    // Non-destructive check: if local order was ALREADY marked as "Hoàn thành" or "Đã giao" or deliveredQty > 0 in local cache,
    // preserve it so pulling from Google Sheet with empty SL giao thực tế never resets it back to "Trễ hạn"!
    const localMatch = cachedLocalMap.get(finalId);
    if (!resolvedStage && localMatch?.productionStage) {
      resolvedStage = localMatch.productionStage;
    }
    let resolvedDeliveredQty = deliveredQty;
    let resolvedInputStatus: Order['inputStatus'] = ['Hoàn thành', 'Đang SX', 'Đã hủy'].includes(rawInputStatus)
      ? (rawInputStatus as Order['inputStatus'])
      : 'Đang SX';

    if (localMatch) {
      if (localMatch.inputStatus === 'Hoàn thành' || localMatch.autoStatus === 'Đã giao' || localMatch.deliveredQty > 0) {
        if (resolvedDeliveredQty === 0) {
          resolvedDeliveredQty = localMatch.deliveredQty > 0 ? localMatch.deliveredQty : (orderQty || localMatch.orderQty);
        }
        if (resolvedInputStatus !== 'Đã hủy') {
          resolvedInputStatus = 'Hoàn thành';
        }
      }
    }

    // Smart status recognition if Tiến độ column was empty in Google Sheet but Trạng thái hóa đơn or qty indicates completion
    if (!resolvedInputStatus || resolvedInputStatus === 'Đang SX') {
      if (
        rawInvoiceStatus.toLowerCase().includes('hoàn thành') ||
        rawInvoiceStatus.toLowerCase().includes('đã giao') ||
        (resolvedDeliveredQty >= orderQty && orderQty > 0) ||
        resolvedStage === 'Giao hàng'
      ) {
        resolvedInputStatus = 'Hoàn thành';
      }
    }

    const vatInvoiceStatus: Order['vatInvoiceStatus'] = ['Chờ xuất gộp', 'Đã xuất gộp', 'Chưa xuất'].includes(rawInvoiceStatus)
      ? (rawInvoiceStatus as Order['vatInvoiceStatus'])
      : 'Chờ xuất gộp';

    const hasDepositCell = colMap['deposit'] !== undefined && String(getValue('deposit', '')).trim() !== '';
    const effectivePaid = hasDepositCell
      ? deposit
      : (localMatch?.paidAmount ?? localMatch?.deposit ?? 0);

    const nowIso = new Date().toISOString();
    const rawOrder: Partial<Order> = {
      id: finalId,
      customerCode,
      customerName,
      customerType,
      orderDate,
      startDate,
      durationDays,
      deadline,
      dueDate: localMatch?.dueDate,
      isConfirmed: String(getValue('isConfirmed', '')).trim() ? isConfirmed : (localMatch ? localMatch.isConfirmed : isConfirmed),
      productCode: localMatch?.productCode,
      productName,
      productImage: localMatch?.productImage,
      vatBatch,
      vatInvoiceId: localMatch?.vatInvoiceId,
      vatInvoiceNumber: localMatch?.vatInvoiceNumber,
      material,
      category,
      color,
      size,
      orderQty,
      deliveredQty: resolvedDeliveredQty,
      unitPrice,
      newPrice,
      deposit: effectivePaid,
      paidAmount: effectivePaid,
      paymentMethod: localMatch?.paymentMethod,
      lastPaidAt: localMatch?.lastPaidAt,
      paymentNote: localMatch?.paymentNote,
      notes,
      vatRate,
      inputStatus: resolvedInputStatus,
      productionStage: resolvedStage,
      autoStatus: resolvedDeliveredQty >= orderQty && resolvedDeliveredQty > 0 ? 'Đã giao' : (resolvedInputStatus === 'Hoàn thành' ? 'Đã giao' : 'Đang SX'),
      vatInvoiceStatus: localMatch?.vatInvoiceId
        ? 'Đã xuất gộp'
        : ['Chờ xuất gộp', 'Đã xuất gộp', 'Chưa xuất'].includes(vatInvoiceStatus)
        ? vatInvoiceStatus
        : 'Chờ xuất gộp',
      updatedAt: nowIso,
    };

    const recalculated = recalculateOrder(rawOrder) as Order;
    parsedOrders.push(recalculated);
  }

  // Automatically extract & sync customers and their products from pulled Google Sheet rows
  try {
    const mergedCustomers = extractCustomersFromOrders(parsedOrders, getLocalCachedCustomers());
    await batchReplaceCustomers(mergedCustomers);
  } catch (custErr) {
    console.warn('Auto extract customers from Google Sheet notice:', custErr);
  }

  return parsedOrders;
}

/**
 * Get saved sync settings from localStorage with permanent default fallback
 */
export function getSavedSyncConfig(): SheetSyncConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed) {
        const cleanId = extractSpreadsheetId(parsed.spreadsheetId || '');
        return {
          ...DEFAULT_SHEET_SYNC_CONFIG,
          ...parsed,
          spreadsheetId: cleanId,
          sheetName: parsed.sheetName || DEFAULT_SHEET_SYNC_CONFIG.sheetName,
          customerSheetName: parsed.customerSheetName || DEFAULT_SHEET_SYNC_CONFIG.customerSheetName,
          autoSync: parsed.autoSync ?? true,
        };
      }
    }
  } catch {
    // fallback
  }
  return DEFAULT_SHEET_SYNC_CONFIG;
}

/**
 * Save sync settings to localStorage AND Firestore cloud database
 */
export function saveSyncConfig(config: SheetSyncConfig) {
  const cleanId = extractSpreadsheetId(config.spreadsheetId || '');
  const finalConfig: SheetSyncConfig = {
    ...DEFAULT_SHEET_SYNC_CONFIG,
    ...config,
    spreadsheetId: cleanId,
    sheetName: config.sheetName || DEFAULT_SHEET_SYNC_CONFIG.sheetName,
    customerSheetName: config.customerSheetName || DEFAULT_SHEET_SYNC_CONFIG.customerSheetName,
    autoSync: config.autoSync ?? true,
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(finalConfig));
  } catch (e) {
    console.error('Failed to save sheet sync config to localStorage', e);
  }

  // Save to Firestore so ALL users & devices share the exact same Google Sheet link
  if (cleanId) {
    try {
      const docRef = doc(db, SETTINGS_COLLECTION, SHEET_DOC_ID);
      setDoc(docRef, { ...finalConfig, updatedAt: new Date().toISOString() }, { merge: true }).catch((err) => {
        console.warn('Failed to sync Google Sheet config to Firestore:', err);
      });
    } catch (err) {
      console.warn('Error saving sync config to Firestore:', err);
    }
  }
}

/**
 * Real-time listener for Google Sheet sync config across all devices/accounts
 */
export function subscribeSyncConfig(onConfigUpdated: (config: SheetSyncConfig) => void): () => void {
  const initial = getSavedSyncConfig();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
  } catch {}

  let unsubscribe = () => {};
  try {
    const docRef = doc(db, SETTINGS_COLLECTION, SHEET_DOC_ID);
    unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        const localNow = getSavedSyncConfig();
        if (docSnap.exists()) {
          const cloudConfig = docSnap.data() as SheetSyncConfig;
          const cleanCloudId = extractSpreadsheetId(cloudConfig.spreadsheetId || '');
          // Prefer valid cloud ID, or preserve valid local ID if cloud had the old demo ID
          const effectiveId = cleanCloudId || localNow.spreadsheetId || '';
          const merged: SheetSyncConfig = {
            ...DEFAULT_SHEET_SYNC_CONFIG,
            ...cloudConfig,
            spreadsheetId: effectiveId,
            sheetName: cloudConfig.sheetName || localNow.sheetName || DEFAULT_SHEET_SYNC_CONFIG.sheetName,
            customerSheetName: cloudConfig.customerSheetName || localNow.customerSheetName || DEFAULT_SHEET_SYNC_CONFIG.customerSheetName,
            autoSync: cloudConfig.autoSync ?? localNow.autoSync ?? true,
          };
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
          } catch {}
          if (!cleanCloudId && localNow.spreadsheetId) {
            setDoc(docRef, { ...merged, updatedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
          }
          onConfigUpdated(merged);
        } else {
          if (localNow.spreadsheetId) {
            setDoc(docRef, { ...localNow, updatedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
          }
          onConfigUpdated(localNow);
        }
      },
      (err) => {
        console.warn('Firestore sync config listener warning:', err);
        onConfigUpdated(getSavedSyncConfig());
      }
    );
  } catch (err) {
    console.warn('Error starting sync config listener:', err);
    onConfigUpdated(getSavedSyncConfig());
  }

  return () => unsubscribe();
}

const BANK_STORAGE_KEY = 'garment_bank_info';
const BANK_DOC_ID = 'bank_info';

export const DEFAULT_BANK_INFO = {
  bankName: 'ACB',
  accountNumber: '205645729',
  accountHolder: 'CTY TNHH THOI TRANG THIEN AN',
};

export function getSavedBankInfo(): { bankName: string; accountNumber: string; accountHolder: string; qrImageUrl?: string } {
  try {
    const raw = localStorage.getItem(BANK_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        parsed.accountNumber &&
        parsed.accountNumber !== '0988889999' &&
        parsed.accountNumber !== '1029384756'
      ) {
        return parsed;
      }
    }
  } catch {}
  return DEFAULT_BANK_INFO;
}

export function saveBankInfo(config: { bankName: string; accountNumber: string; accountHolder: string; qrImageUrl?: string }) {
  try {
    localStorage.setItem(BANK_STORAGE_KEY, JSON.stringify(config));
  } catch (e) {
    console.error('Failed to save bank info to localStorage', e);
  }

  try {
    const docRef = doc(db, SETTINGS_COLLECTION, BANK_DOC_ID);
    setDoc(docRef, { ...config, updatedAt: new Date().toISOString() }, { merge: true }).catch((err) => {
      console.warn('Failed to sync Bank Info to Firestore:', err);
    });
  } catch (err) {
    console.warn('Error saving Bank Info to Firestore:', err);
  }
}

export function subscribeBankInfo(onBankUpdated: (config: { bankName: string; accountNumber: string; accountHolder: string; qrImageUrl?: string }) => void): () => void {
  let unsubscribe = () => {};
  try {
    const docRef = doc(db, SETTINGS_COLLECTION, BANK_DOC_ID);
    unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const cloudData = docSnap.data() as any;
          if (cloudData && cloudData.accountNumber) {
            try {
              localStorage.setItem(BANK_STORAGE_KEY, JSON.stringify(cloudData));
            } catch {}
            onBankUpdated(cloudData);
            return;
          }
        }
        onBankUpdated(getSavedBankInfo());
      },
      (err) => {
        console.warn('Firestore bank info listener warning:', err);
        onBankUpdated(getSavedBankInfo());
      }
    );
  } catch (err) {
    console.warn('Error starting bank info listener:', err);
    onBankUpdated(getSavedBankInfo());
  }

  return () => unsubscribe();
}
