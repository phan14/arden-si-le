import * as XLSX from 'xlsx';
import { Order, ProductionStage } from '../types/order';

/**
 * Calculates deadline date by adding working days excluding Sundays
 * @param startDateStr YYYY-MM-DD
 * @param workingDays number of working days (e.g. 14)
 */
export function calculateDeadlineExcludingSundays(startDateStr: string, workingDays: number = 14): string {
  if (!startDateStr) return '';
  const date = new Date(startDateStr);
  if (isNaN(date.getTime())) return '';

  let daysAdded = 0;
  const current = new Date(date);

  while (daysAdded < workingDays) {
    current.setDate(current.getDate() + 1);
    // 0 is Sunday in JavaScript Date
    if (current.getDay() !== 0) {
      daysAdded++;
    }
  }

  const y = current.getFullYear();
  const m = String(current.getMonth() + 1).padStart(2, '0');
  const d = String(current.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Calculates remaining working days excluding Sundays from today to deadline
 */
export function calculateRemainingWorkingDays(deadlineStr: string): { remainingDays: number; delayDays: number } {
  if (!deadlineStr) return { remainingDays: 0, delayDays: 0 };
  const deadline = new Date(deadlineStr);
  deadline.setHours(23, 59, 59, 999);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (deadline < today) {
    // Overdue: calculate delay days
    let delay = 0;
    const cur = new Date(deadline);
    while (cur < today) {
      cur.setDate(cur.getDate() + 1);
      if (cur.getDay() !== 0) delay++;
    }
    return { remainingDays: 0, delayDays: delay };
  } else {
    // In progress: calculate remaining days
    let remaining = 0;
    const cur = new Date(today);
    while (cur <= deadline) {
      if (cur.getDay() !== 0) remaining++;
      cur.setDate(cur.getDate() + 1);
    }
    return { remainingDays: remaining, delayDays: 0 };
  }
}

/**
 * Formats date string (YYYY-MM-DD, ISO, etc.) to DD/MM/YYYY format
 */
export function formatDateDDMMYYYY(dateStr?: string | null): string {
  if (!dateStr || dateStr.trim() === '') return 'Chưa phân ngày';
  const clean = dateStr.trim();
  // Check YYYY-MM-DD or YYYY/MM/DD
  const matchIso = clean.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (matchIso) {
    const [, y, m, d] = matchIso;
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
  }
  // Check DD-MM-YYYY or DD/MM/YYYY
  const matchVn = clean.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (matchVn) {
    const [, d, m, y] = matchVn;
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
  }
  return clean;
}

/**
 * Formats a number to Vietnamese Dong currency format: 29.000.000 ₫
 */
export function formatVND(amount: number | null | undefined): string {
  if (amount === undefined || amount === null || isNaN(amount)) return '0 ₫';
  const rounded = Math.round(amount);
  return `${rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} ₫`;
}

/**
 * Formats a number with dot separator: 4.650
 */
export function formatNumber(val: number | null | undefined): string {
  if (val === undefined || val === null || isNaN(val)) return '0';
  return val.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Formats a number or string with comma thousands separator: 160,000
 */
export function formatWithCommas(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === '') return '';
  const str = typeof val === 'number' ? Math.round(val).toString() : String(val).replace(/[^\d]/g, '');
  if (!str) return '';
  return str.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Parses string with comma or dot separators back to numeric integer
 */
export function parseNumberWithCommas(val: string | number | null | undefined): number {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (!val) return 0;
  const cleaned = String(val).replace(/[^\d]/g, '');
  const parsed = parseInt(cleaned, 10);
  return isNaN(parsed) ? 0 : parsed;
}

/**
 * Converts a numeric amount to Vietnamese words, e.g. 160000 -> "Một trăm sáu mươi nghìn đồng"
 */
export function numberToVietnameseWords(n: number | null | undefined): string {
  if (n === null || n === undefined || isNaN(n) || n === 0) return 'Không đồng';
  const num = Math.abs(Math.round(n));
  if (num === 0) return 'Không đồng';

  const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];
  const digits = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];

  function readGroupOfThree(group: number, showZeroHundred: boolean): string {
    const h = Math.floor(group / 100);
    const t = Math.floor((group % 100) / 10);
    const u = group % 10;
    let res = '';

    if (h > 0 || showZeroHundred) {
      res += digits[h] + ' trăm ';
    }

    if (t > 1) {
      res += digits[t] + ' mươi ';
      if (u === 1) res += 'mốt ';
      else if (u === 5) res += 'lăm ';
      else if (u > 0) res += digits[u] + ' ';
    } else if (t === 1) {
      res += 'mười ';
      if (u === 5) res += 'lăm ';
      else if (u > 0) res += digits[u] + ' ';
    } else if (t === 0 && u > 0) {
      if (h > 0 || showZeroHundred) res += 'lẻ ';
      res += digits[u] + ' ';
    }

    return res.trim();
  }

  const groups: number[] = [];
  let temp = num;
  while (temp > 0) {
    groups.push(temp % 1000);
    temp = Math.floor(temp / 1000);
  }

  let words = '';
  for (let i = groups.length - 1; i >= 0; i--) {
    const grp = groups[i];
    if (grp > 0) {
      const showZero = i < groups.length - 1;
      const grpWords = readGroupOfThree(grp, showZero);
      words += grpWords + ' ' + (units[i] ? units[i] + ' ' : '');
    }
  }

  words = words.trim();
  if (!words) return 'Không đồng';
  return words.charAt(0).toUpperCase() + words.slice(1) + ' đồng';
}

/**
 * Parses numeric price from newPrice field if it is a explicit price string like "193000", "128000.", "165,000", "165k"
 * Guards against strings containing arbitrary words like "Năm 2026" or "Áp dụng đợt 2"
 */
export function parseAdjustedUnitPrice(unitPrice: number, newPriceStr?: string): number {
  if (!newPriceStr) return unitPrice;
  const trimmed = newPriceStr.trim();
  if (!trimmed) return unitPrice;

  // Ignore notes that contain explanatory text like "năm", "đợt", "giá cũ", "khách", "ghi chú"
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('năm') ||
    lower.includes('đợt') ||
    lower.includes('khách') ||
    lower.includes('áp dụng') ||
    lower.includes('mới') ||
    lower.includes('cũ') ||
    lower.includes('ghi chú')
  ) {
    return unitPrice;
  }

  // Support "165k" -> 165000
  if (/^\d+(\.\d+)?k$/i.test(trimmed)) {
    const kVal = parseFloat(trimmed.replace(/k/i, ''));
    if (!isNaN(kVal) && kVal > 0) return Math.round(kVal * 1000);
  }

  const cleaned = trimmed.replace(/[^0-9]/g, '');
  if (cleaned.length >= 4) {
    const parsed = parseInt(cleaned, 10);
    if (!isNaN(parsed) && parsed > 0 && parsed >= 1000) return parsed;
  }
  return unitPrice;
}

/**
 * Recomputes all financial metrics for an order
 */
export function recalculateOrder(order: Partial<Order>): Partial<Order> {
  const isCancelled = order.inputStatus === 'Đã hủy';
  const isCompletedInput = order.inputStatus === 'Hoàn thành';

  const CODE_TO_NAME_MAP: Record<string, string> = {
    KH002: 'Nhã viên',
    KH003: 'Bích Hà',
  };

  let customerCode = (order.customerCode || '').trim();
  let customerName = (order.customerName || '').trim();

  if (!customerName || customerName.toLowerCase() === 'khách hàng' || customerName === customerCode) {
    customerName = customerCode ? (CODE_TO_NAME_MAP[customerCode.toUpperCase()] || customerCode) : '';
  }

  const orderQty = Number(order.orderQty) || 0;
  const deliveredQty = isCancelled ? 0 : Number(order.deliveredQty) || 0;
  const unitPrice = Number(order.unitPrice) || 0;
  const vatRate = Number(order.vatRate) ?? 0.08;

  const effectiveUnitPrice = parseAdjustedUnitPrice(unitPrice, order.newPrice);

  const estimatedTotal = isCancelled ? 0 : orderQty * effectiveUnitPrice;

  const actualTotal = isCancelled
    ? 0
    : deliveredQty > 0
    ? deliveredQty * effectiveUnitPrice
    : Number(order.actualTotal) > 0
    ? Number(order.actualTotal)
    : 0;

  const vatAmount = isCancelled
    ? 0
    : actualTotal > 0
    ? Math.round(actualTotal * vatRate)
    : Number(order.vatAmount) > 0
    ? Number(order.vatAmount)
    : 0;

  const totalWithVat = isCancelled
    ? 0
    : actualTotal > 0
    ? actualTotal + vatAmount
    : Number(order.totalWithVat) > 0
    ? Number(order.totalWithVat)
    : 0;

  // Deposit calculation
  const isNoDeposit =
    isCancelled ||
    order.notes?.toLowerCase().includes('k cọc') ||
    order.notes?.toLowerCase().includes('không cọc');

  const deposit = isNoDeposit
    ? 0
    : order.deposit !== undefined
    ? Math.max(0, Number(order.deposit))
    : Math.round(estimatedTotal * 0.5);

  // Debt calculation logic:
  // If cancelled or fully paid, remainingDebt is 0; otherwise baseTotal minus deposit
  let remainingDebt = 0;
  const isFullyPaid =
    isCompletedInput ||
    order.notes?.toLowerCase().includes('hết nợ') ||
    order.notes?.toLowerCase().includes('đã thanh toán');

  if (isCancelled || isFullyPaid) {
    remainingDebt = 0;
  } else {
    const baseTotal = totalWithVat > 0 ? totalWithVat : estimatedTotal;
    remainingDebt = Math.max(0, baseTotal - deposit);
  }

  // Calculate deadline if startDate provided
  let deadline = order.deadline;
  if (order.startDate && (!deadline || order.durationDays)) {
    deadline = calculateDeadlineExcludingSundays(order.startDate, order.durationDays || 14);
  }

  // Warning & Status logic
  let autoStatus = order.autoStatus || 'Đang SX';
  let deadlineWarning = order.deadlineWarning || 'Đúng hạn';

  if (isCancelled) {
    autoStatus = 'Đang SX';
    deadlineWarning = 'Đúng hạn';
  } else if (isCompletedInput || (deliveredQty >= orderQty && deliveredQty > 0)) {
    autoStatus = 'Đã giao';
    deadlineWarning = 'Đã giao';
  } else if (deliveredQty > 0 && deliveredQty < orderQty) {
    autoStatus = 'Đang SX';
  }

  if (autoStatus !== 'Đã giao' && !isCancelled && deadline) {
    const { remainingDays, delayDays } = calculateRemainingWorkingDays(deadline);
    if (delayDays > 0) {
      deadlineWarning = 'Trễ hạn';
    } else if (remainingDays <= 3) {
      deadlineWarning = 'Sắp tới hạn';
    } else {
      deadlineWarning = 'Đúng hạn';
    }
  }

  const fabricSource =
    order.fabricSource ||
    (deposit === 0 || order.notes?.toLowerCase().includes('vải khách') || order.notes?.toLowerCase().includes('vải cấp')
      ? 'Vải Khách'
      : 'Vải Xưởng');

  return {
    ...order,
    customerCode,
    customerName,
    orderQty: isCancelled ? 0 : orderQty,
    deliveredQty,
    estimatedTotal,
    actualTotal,
    vatAmount,
    totalWithVat,
    deposit,
    remainingDebt,
    deadline,
    autoStatus,
    deadlineWarning,
    fabricSource,
  };
}

/**
 * Export orders to Excel (.xlsx) file matching the Google Sheet structure
 */
export function exportOrdersToExcel(orders: Order[], fileName = 'Quan_Ly_Don_Hang_May_Mac.xlsx') {
  const exportData = orders.map((o) => ({
    'Mã đơn (Lần đặt SP)': o.id,
    'Mã KH': o.customerCode,
    'Tên KH': o.customerName,
    'Ngày đặt': o.orderDate,
    'Ngày bắt đầu': o.startDate,
    'Số ngày HT (không CN)': o.durationDays,
    'Hạn bàn giao (auto)': o.deadline,
    'Cảnh báo hạn': o.deadlineWarning,
    'Chốt (✓)': o.isConfirmed ? 'TRUE' : 'FALSE',
    'Tên sản phẩm': o.productName,
    'Đợt xuất gộp VAT': o.vatBatch,
    'Chất liệu': o.material,
    'Loại (Áo/Quần)': o.category,
    'Màu sắc': o.color,
    'Size': o.size,
    'Số lượng đặt': o.orderQty,
    'SL giao thực tế': o.deliveredQty,
    'Đơn giá': o.unitPrice,
    'Giá mới': o.newPrice || '',
    'Thành tiền (dự kiến)': o.estimatedTotal,
    'Thành tiền (thực tế)': o.actualTotal,
    'Tiền thuế VAT': o.vatAmount,
    'Tổng tiền (+Thuế)': o.totalWithVat,
    'Ghi chú': o.notes || '',
    'Trạng thái (nhập)': o.inputStatus,
    'Trạng thái (auto)': o.autoStatus,
    'Thuế suất': `${(o.vatRate * 100).toFixed(1)}%`,
    'Tiền cọc (50%)': o.deposit,
    'Công nợ còn lại': o.remainingDebt,
    'Năm': o.year,
    'Tháng': o.month,
    'Trạng thái HĐ VAT': o.vatInvoiceStatus,
  }));

  const worksheet = XLSX.utils.json_to_sheet(exportData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'QL_Don_Hang');
  XLSX.writeFile(workbook, fileName);
}

/**
 * Imports orders from an uploaded Excel (.xlsx, .xls) or CSV file downloaded from Google Sheet
 */
export async function importOrdersFromExcel(file: File): Promise<Order[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const jsonRows: any[] = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

        if (!jsonRows || jsonRows.length === 0) {
          throw new Error('File không có dữ liệu đơn hàng');
        }

        const importedOrders: Order[] = [];

        jsonRows.forEach((row, idx) => {
          // Identify ID column (DN1, DN2...)
          const id = String(row['Mã đơn (Lần đặt SP)'] || row['Mã đơn'] || row['ID'] || `DN${idx + 1}`).trim();
          if (!id || id.includes('Tổng') || id === 'FALSE' || id === 'TRUE') return;

          const customerCode = String(row['Mã KH'] || '').trim();
          const customerName = String(row['Tên KH'] || 'Khách hàng').trim();
          const orderDate = String(row['Ngày đặt'] || new Date().toISOString().slice(0, 10)).trim();
          const startDate = String(row['Ngày bắt đầu'] || orderDate).trim();
          const durationDays = Number(row['Số ngày HT (không CN)']) || 14;
          const deadline = String(row['Hạn bàn giao (auto)'] || calculateDeadlineExcludingSundays(startDate, durationDays)).trim();
          const isConfirmed = String(row['Chốt (✓)'] || '').toUpperCase() === 'TRUE';
          const productName = String(row['Tên sản phẩm'] || 'Sản phẩm').trim();
          const vatBatch = String(row['Đợt xuất gộp VAT'] || 'Đợt 1').trim();
          const material = String(row['Chất liệu'] || 'JEAN').trim();
          const category = String(row['Loại (Áo/Quần)'] || 'Áo').trim() as 'Áo' | 'Quần';
          const color = String(row['Màu sắc'] || 'Đen').trim();
          const size = String(row['Size'] || '1,2').trim();
          const orderQty = Number(String(row['Số lượng đặt']).replace(/\./g, '')) || 0;
          const deliveredQty = Number(String(row['SL giao thực tế']).replace(/\./g, '')) || 0;

          // Parse unit price
          let unitPrice = 0;
          const rawPrice = String(row['Đơn giá'] || '');
          const cleanPrice = rawPrice.replace(/[^0-9]/g, '');
          if (cleanPrice) unitPrice = parseInt(cleanPrice, 10);

          const newPrice = String(row['Giá mới'] || '').trim();
          const notes = String(row['Ghi chú'] || '').trim();
          const inputStatus = (String(row['Trạng thái (nhập)'] || 'Đang SX').trim() as Order['inputStatus']) || 'Đang SX';
          const autoStatus = (String(row['Trạng thái (auto)'] || (deliveredQty >= orderQty && deliveredQty > 0 ? 'Đã giao' : 'Đang SX')).trim() as Order['autoStatus']);

          let vatRate = 0.08;
          const rawVatRate = String(row['Thuế suất'] || '');
          if (rawVatRate.includes('13')) vatRate = 0.13;

          const year = Number(row['Năm']) || 2026;
          const month = Number(row['Tháng']) || (new Date(orderDate).getMonth() + 1);
          const vatInvoiceStatus = (String(row['Trạng thái HĐ VAT'] || 'Chờ xuất gộp').trim() as Order['vatInvoiceStatus']);

          const initialOrder: Partial<Order> = {
            id,
            customerCode,
            customerName,
            orderDate,
            startDate,
            durationDays,
            deadline,
            isConfirmed,
            productName,
            vatBatch,
            material,
            category: category === 'Quần' ? 'Quần' : 'Áo',
            color,
            size,
            orderQty,
            deliveredQty,
            unitPrice,
            newPrice,
            notes,
            inputStatus,
            autoStatus,
            vatRate,
            year,
            month,
            vatInvoiceStatus,
          };

          const calculated = recalculateOrder(initialOrder) as Order;
          importedOrders.push(calculated);
        });

        resolve(importedOrders);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = (err) => reject(err);
    reader.readAsArrayBuffer(file);
  });
}

export const PRODUCTION_STAGES: ProductionStage[] = [
  'Chưa cọc',
  'Chưa may',
  'Đang may',
  'May xong',
  'Giao hàng',
];

export function getOrderProductionStage(order: Order): ProductionStage {
  if (order.productionStage) {
    const legacy = String(order.productionStage);
    if (legacy === 'Cắt vải') return 'Chưa may';
    if (legacy === 'Lên chuyền may') return 'Đang may';
    if (legacy === 'KCS & Là ủi' || legacy === 'Đóng gói') return 'May xong';
    if (legacy === 'Đã xuất xưởng') return 'Giao hàng';
    return order.productionStage;
  }

  if (
    order.autoStatus === 'Đã giao' ||
    (Number(order.deliveredQty) >= Number(order.orderQty) && Number(order.orderQty) > 0) ||
    order.inputStatus === 'Hoàn thành'
  ) {
    return 'Giao hàng';
  }

  if (Number(order.deliveredQty) > 0) {
    return 'May xong';
  }

  const isNoDeposit =
    order.notes?.toLowerCase().includes('k cọc') ||
    order.notes?.toLowerCase().includes('không cọc');

  if (Number(order.deposit) === 0 && !isNoDeposit && (Number(order.estimatedTotal) > 0 || Number(order.unitPrice) > 0)) {
    return 'Chưa cọc';
  }

  if (order.inputStatus === 'Đang SX') {
    return 'Đang may';
  }

  return 'Chưa may';
}

export function getNextProductionStage(current: ProductionStage): ProductionStage | null {
  const idx = PRODUCTION_STAGES.indexOf(current);
  if (idx >= 0 && idx < PRODUCTION_STAGES.length - 1) {
    return PRODUCTION_STAGES[idx + 1];
  }
  return null;
}

export function getPreviousProductionStage(current: ProductionStage): ProductionStage | null {
  const idx = PRODUCTION_STAGES.indexOf(current);
  if (idx > 0) {
    return PRODUCTION_STAGES[idx - 1];
  }
  return null;
}

