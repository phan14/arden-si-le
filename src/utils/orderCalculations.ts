import * as XLSX from 'xlsx';
import {
  Customer,
  DeliveryRecord,
  Order,
  ProductionStage,
  PaymentStatus,
  DeliveryStatus,
  DebtStatus,
} from '../types/order';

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
    let delay = 0;
    const cur = new Date(deadline);
    while (cur < today) {
      cur.setDate(cur.getDate() + 1);
      if (cur.getDay() !== 0) delay++;
    }
    return { remainingDays: 0, delayDays: delay };
  } else {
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
  const matchIso = clean.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (matchIso) {
    const [, y, m, d] = matchIso;
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
  }
  const matchVn = clean.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (matchVn) {
    const [, d, m, y] = matchVn;
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
  }
  return clean;
}

/**
 * Formats ISO datetime string to DD/MM/YYYY HH:mm
 */
export function formatDateTimeVN(isoStr?: string | null): string {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return formatDateDDMMYYYY(isoStr);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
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
 * Converts a numeric amount to Vietnamese words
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
 * Parses numeric price from newPrice field if it is an explicit numeric price string
 */
export function parseAdjustedUnitPrice(unitPrice: number, newPriceStr?: string): number {
  if (!newPriceStr) return unitPrice;
  const trimmed = newPriceStr.trim();
  if (!trimmed) return unitPrice;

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
 * Recomputes all financial, delivery, payment, and debt metrics for an order.
 * CRITICAL AUDIT RULES:
 * 1. NEVER fabricate a 50% deposit when paidAmount/deposit is 0 or undefined! Unpaid orders stay 0 paid.
 * 2. NEVER auto-zero `remainingDebt` when `inputStatus === 'Hoàn thành'` or `deliveredQty >= orderQty`!
 *    Debt decreases ONLY when real payments are recorded (`paidAmount` / `deposit`).
 * 3. Separate `paymentStatus`, `deliveryStatus`, `debtStatus`, and `autoStatus` cleanly.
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

  const customerType: 'Khách Sỉ' | 'Khách Lẻ' =
    order.customerType && String(order.customerType).toLowerCase().includes('lẻ')
      ? 'Khách Lẻ'
      : 'Khách Sỉ';

  const vatRate =
    order.vatRate !== undefined && order.vatRate !== null && !isNaN(Number(order.vatRate))
      ? Number(order.vatRate)
      : 0.08;

  const hasLineItems = Array.isArray(order.items) && order.items.length > 0;
  const normalizedItems = hasLineItems
    ? order.items!.map((item, idx) => {
        const oq = isCancelled ? 0 : Math.max(0, Number(item.orderQty) || 0);
        const dq = isCancelled ? 0 : Math.max(0, Number(item.deliveredQty) || 0);
        const defq = isCancelled ? 0 : Math.max(0, Number(item.defectQty) || 0);
        const scrapq = isCancelled ? 0 : Math.max(0, Number(item.scrappedQty) || 0);
        const rawPq = Number(item.producedQty);
        const pq = isCancelled
          ? 0
          : !isNaN(rawPq) && rawPq > 0
          ? Math.max(dq + defq, rawPq)
          : dq + defq;
        const passed = isCancelled ? 0 : Math.max(0, pq - defq);
        const sq = isCancelled ? 0 : Math.max(0, oq - passed);
        const overPq = isCancelled ? 0 : Math.max(0, passed - oq);
        return {
          ...item,
          id: item.id || `${order.id || 'ORD'}-${idx + 1}`,
          orderQty: oq,
          producedQty: pq,
          defectQty: defq,
          scrappedQty: scrapq,
          passedQty: passed,
          shortageQty: sq,
          overProducedQty: overPq,
          deliveredQty: dq,
          unitPrice: Math.max(0, Number(item.unitPrice) || 0),
        };
      })
    : undefined;

  const orderQty = isCancelled
    ? 0
    : hasLineItems
    ? normalizedItems!.reduce((s, it) => s + it.orderQty, 0)
    : Math.max(0, Number(order.orderQty) || 0);

  const deliveredQty = isCancelled
    ? 0
    : hasLineItems
    ? normalizedItems!.reduce((s, it) => s + it.deliveredQty, 0)
    : Math.max(0, Number(order.deliveredQty) || 0);

  const defectQty = isCancelled
    ? 0
    : hasLineItems
    ? normalizedItems!.reduce((s, it) => s + (it.defectQty || 0), 0)
    : Math.max(0, Number(order.defectQty) || 0);

  const scrappedQty = isCancelled
    ? 0
    : hasLineItems
    ? normalizedItems!.reduce((s, it) => s + (it.scrappedQty || 0), 0)
    : Math.max(0, Number(order.scrappedQty) || 0);

  const rawProduced = isCancelled
    ? 0
    : hasLineItems
    ? normalizedItems!.reduce((s, it) => s + it.producedQty, 0)
    : Number(order.producedQty);
  const producedQty = isCancelled
    ? 0
    : !isNaN(rawProduced) && rawProduced > 0
    ? Math.max(deliveredQty + defectQty, rawProduced)
    : deliveredQty + defectQty;

  // CRITICAL: Passed quality qty = producedQty - defectQty; Shortage = max(0, orderQty - passedQty)
  const passedQty = isCancelled
    ? 0
    : hasLineItems
    ? normalizedItems!.reduce((s, it) => s + (it.passedQty ?? Math.max(0, it.producedQty - (it.defectQty || 0))), 0)
    : Math.max(0, producedQty - defectQty);

  const shortageQty = isCancelled ? 0 : Math.max(0, orderQty - passedQty);
  const overProducedQty = isCancelled
    ? 0
    : hasLineItems
    ? normalizedItems!.reduce((s, it) => s + (it.overProducedQty || 0), 0)
    : Math.max(0, passedQty - orderQty);

  const remainingDeliveryQty = isCancelled ? 0 : Math.max(0, orderQty - deliveredQty);

  const rawUnitPrice = Math.max(0, Number(order.unitPrice) || 0);
  const effectiveUnitPrice = parseAdjustedUnitPrice(rawUnitPrice, order.newPrice);

  const estimatedTotal = isCancelled
    ? 0
    : hasLineItems
    ? Math.round(normalizedItems!.reduce((s, it) => s + it.orderQty * it.unitPrice, 0))
    : Math.round(orderQty * effectiveUnitPrice);

  const actualTotal = isCancelled
    ? 0
    : hasLineItems
    ? Math.round(normalizedItems!.reduce((s, it) => s + it.deliveredQty * it.unitPrice, 0))
    : deliveredQty > 0
    ? Math.round(deliveredQty * effectiveUnitPrice)
    : 0;

  const unitPrice = hasLineItems
    ? orderQty > 0
      ? Math.round(estimatedTotal / orderQty)
      : rawUnitPrice
    : rawUnitPrice;

  const estimatedVat = 0; // VAT is selected at dispatch, never charged on an order/deposit.
  const estimatedTotalWithVat = isCancelled ? 0 : estimatedTotal + estimatedVat;

  const adjustmentAmount = isCancelled ? 0 : Math.round(Number(order.adjustmentAmount) || 0);

  // SECTION IX PRINCIPLE: ONLY record receivable value & debt for actually delivered goods!
  // Undelivered quantities have 0 delivered receivable and 0 debt until delivered.
  const deliveredVat = isCancelled || deliveredQty <= 0 ? 0
    : order.deliveryVatAmount !== undefined ? Math.max(0, Math.round(order.deliveryVatAmount))
    : Math.round(actualTotal * vatRate); // Preserve existing deliveries until next dispatch.
  const deliveredTotalWithVat =
    isCancelled || deliveredQty <= 0
      ? 0
      : Math.max(0, actualTotal + deliveredVat + adjustmentAmount);

  const vatAmount = deliveredVat;
  const totalWithVat = deliveredTotalWithVat;

  // Actual money collected (NEVER auto-generate 50% deposit when unpaid!)
  const rawPaid =
    order.paidAmount !== undefined && order.paidAmount !== null
      ? Number(order.paidAmount)
      : order.deposit !== undefined && order.deposit !== null
      ? Number(order.deposit)
      : 0;

  const paidAmount = isCancelled ? 0 : Math.max(0, Math.round(isNaN(rawPaid) ? 0 : rawPaid));
  const deposit = paidAmount; // Keep synchronized for Google Sheet / legacy compatibility

  // Remaining debt is strictly delivered receivable minus collected amount
  const remainingDebt = isCancelled ? 0 : Math.max(0, deliveredTotalWithVat - paidAmount);
  // Prepayment / deposit / overpayment exceeding delivered receivable
  const advanceAmount = isCancelled ? 0 : Math.max(0, paidAmount - deliveredTotalWithVat);

  // Unified 3-state Payment Status
  let paymentStatus: PaymentStatus = 'Chưa thanh toán';
  if (!isCancelled) {
    if (deliveredTotalWithVat > 0) {
      if (paidAmount >= deliveredTotalWithVat) {
        paymentStatus = 'Đã thanh toán đủ';
      } else if (paidAmount > 0) {
        paymentStatus = 'Thanh toán một phần';
      } else {
        paymentStatus = 'Chưa thanh toán';
      }
    } else if (paidAmount > 0) {
      paymentStatus =
        estimatedTotalWithVat > 0 && paidAmount >= estimatedTotalWithVat
          ? 'Đã thanh toán đủ'
          : 'Thanh toán một phần';
    } else {
      paymentStatus = 'Chưa thanh toán';
    }
  }

  const debtStatus: DebtStatus = !isCancelled && remainingDebt > 0 ? 'Còn nợ' : 'Không nợ';

  // Unified Delivery Status
  let deliveryStatus: DeliveryStatus = 'Chưa giao';
  if (!isCancelled) {
    const allItemsDelivered = hasLineItems
      ? normalizedItems!.every((it) => it.orderQty === 0 || it.deliveredQty >= it.orderQty) && deliveredQty > 0
      : false;
    if (
      allItemsDelivered ||
      (orderQty > 0 && deliveredQty >= orderQty) ||
      (isCompletedInput && deliveredQty > 0)
    ) {
      deliveryStatus = 'Đã giao đủ';
    } else if (deliveredQty > 0) {
      deliveryStatus = 'Giao một phần';
    } else {
      deliveryStatus = 'Chưa giao';
    }
  }

  // Calculate deadline if startDate provided
  let deadline = order.deadline || '';
  if (order.startDate && (!deadline || order.durationDays)) {
    deadline = calculateDeadlineExcludingSundays(order.startDate, order.durationDays || 14);
  }

  // Legacy autoStatus & deadlineWarning (delivery-focused, separate from paymentStatus!)
  let autoStatus: Order['autoStatus'] = 'Đang SX';
  let deadlineWarning: Order['deadlineWarning'] = 'Đúng hạn';

  if (isCancelled) {
    autoStatus = 'Đang SX';
    deadlineWarning = 'Đúng hạn';
  } else if (deliveryStatus === 'Đã giao đủ') {
    autoStatus = 'Đã giao';
    deadlineWarning = 'Đã giao';
  } else if (deliveredQty > 0) {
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

  const fabricSource: 'Vải Khách' | 'Vải Xưởng' =
    order.fabricSource ||
    (order.notes?.toLowerCase().includes('vải khách') || order.notes?.toLowerCase().includes('vải cấp')
      ? 'Vải Khách'
      : 'Vải Xưởng');

  const orderDate = order.orderDate || new Date().toISOString().slice(0, 10);
  const parsedOrderDate = new Date(orderDate);
  const year = Number(order.year) || (!isNaN(parsedOrderDate.getTime()) ? parsedOrderDate.getFullYear() : new Date().getFullYear());
  const month = Number(order.month) || (!isNaN(parsedOrderDate.getTime()) ? parsedOrderDate.getMonth() + 1 : new Date().getMonth() + 1);

  const result: Partial<Order> = {
    ...order,
    customerCode,
    customerName,
    customerType,
    orderDate,
    year,
    month,
    orderQty: isCancelled ? 0 : orderQty,
    producedQty,
    defectQty,
    scrappedQty,
    passedQty,
    shortageQty,
    overProducedQty,
    deliveredQty,
    remainingDeliveryQty,
    unitPrice,
    vatRate,
    estimatedTotal,
    estimatedTotalWithVat,
    actualTotal,
    adjustmentAmount,
    deliveredTotalWithVat,
    vatAmount,
    totalWithVat,
    deposit,
    paidAmount,
    remainingDebt,
    advanceAmount,
    paymentStatus,
    debtStatus,
    deliveryStatus,
    deadline,
    autoStatus,
    deadlineWarning,
    fabricSource,
  };
  if (normalizedItems) {
    result.items = normalizedItems;
  } else {
    delete result.items;
  }
  return result;
}

export function chunkArray<T>(items: T[], chunkSize = 400): T[][] {
  if (chunkSize <= 0) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

export function applyProductionBatch(
  order: Order,
  input: {
    batchProducedQty: number;
    batchDefectQty?: number;
    lineItemId?: string;
    note?: string;
    at?: string;
  }
): Order {
  const addProd = Math.max(0, Math.round(Number(input.batchProducedQty) || 0));
  const addDef = Math.max(0, Math.round(Number(input.batchDefectQty) || 0));
  if (addDef > addProd && addProd > 0) {
    throw new Error('Số lượng lỗi phát sinh trong đợt không được vượt quá số lượng may trong đợt.');
  }
  const now = input.at || new Date().toISOString();
  const prevHistory = Array.isArray(order.changeHistory) ? [...order.changeHistory] : [];
  const logEntry = {
    id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    at: now,
    action: 'Cập nhật đợt sản xuất',
    field: 'producedQty/defectQty',
    oldValue: `SX ${order.producedQty || 0} (Đạt ${order.passedQty ?? Math.max(0, (order.producedQty || 0) - (order.defectQty || 0))}, Lỗi ${order.defectQty || 0})`,
    newValue: `+${addProd} SX, +${addDef} lỗi`,
    note: input.note,
  };

  if (Array.isArray(order.items) && order.items.length > 0 && input.lineItemId) {
    const nextItems = order.items.map((it) =>
      it.id === input.lineItemId
        ? {
            ...it,
            producedQty: (it.producedQty || 0) + addProd,
            defectQty: (it.defectQty || 0) + addDef,
          }
        : it
    );
    return recalculateOrder({
      ...order,
      items: nextItems,
      productionNote: input.note ? `${order.productionNote ? order.productionNote + ' | ' : ''}${input.note}` : order.productionNote,
      changeHistory: [logEntry, ...prevHistory],
      updatedAt: now,
    }) as Order;
  }

  return recalculateOrder({
    ...order,
    producedQty: (order.producedQty || 0) + addProd,
    defectQty: (order.defectQty || 0) + addDef,
    productionNote: input.note ? `${order.productionNote ? order.productionNote + ' | ' : ''}${input.note}` : order.productionNote,
    changeHistory: [logEntry, ...prevHistory],
    updatedAt: now,
  }) as Order;
}

export function resolveOrderDefects(
  order: Order,
  input: {
    mode: 'repair' | 'scrap_remake';
    qty: number;
    lineItemId?: string;
    note?: string;
    at?: string;
  }
): Order {
  const resolveQty = Math.max(0, Math.round(Number(input.qty) || 0));
  if (resolveQty <= 0) throw new Error('Số lượng xử lý hàng lỗi phải lớn hơn 0.');
  const now = input.at || new Date().toISOString();
  const prevHistory = Array.isArray(order.changeHistory) ? [...order.changeHistory] : [];

  if (Array.isArray(order.items) && order.items.length > 0 && input.lineItemId) {
    const target = order.items.find((it) => it.id === input.lineItemId);
    if (!target) throw new Error('Không tìm thấy mặt hàng cần xử lý lỗi.');
    if (resolveQty > (target.defectQty || 0)) {
      throw new Error(`Số lượng xử lý (${resolveQty}) vượt quá SL lỗi hiện có (${target.defectQty || 0}).`);
    }
    const nextItems = order.items.map((it) => {
      if (it.id !== input.lineItemId) return it;
      if (input.mode === 'repair') {
        return { ...it, defectQty: (it.defectQty || 0) - resolveQty };
      }
      return {
        ...it,
        defectQty: (it.defectQty || 0) - resolveQty,
        producedQty: Math.max(it.deliveredQty || 0, (it.producedQty || 0) - resolveQty),
        scrappedQty: (it.scrappedQty || 0) + resolveQty,
      };
    });
    return recalculateOrder({
      ...order,
      items: nextItems,
      changeHistory: [
        {
          id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          at: now,
          action: input.mode === 'repair' ? 'Sửa hàng lỗi thành đạt chuẩn' : 'Hủy bỏ hàng lỗi & yêu cầu may bù',
          field: 'defectQty',
          oldValue: `Lỗi ${order.defectQty || 0}`,
          newValue: `${input.mode === 'repair' ? 'Sửa đạt' : 'Hủy bù'} ${resolveQty} SP`,
          note: input.note,
        },
        ...prevHistory,
      ],
      updatedAt: now,
    }) as Order;
  }

  const currentDefects = order.defectQty || 0;
  if (resolveQty > currentDefects) {
    throw new Error(`Số lượng xử lý (${resolveQty}) vượt quá SL lỗi hiện có (${currentDefects}).`);
  }

  const nextProduced =
    input.mode === 'repair'
      ? order.producedQty || 0
      : Math.max(order.deliveredQty || 0, (order.producedQty || 0) - resolveQty);
  const nextScrapped =
    input.mode === 'repair'
      ? order.scrappedQty || 0
      : (order.scrappedQty || 0) + resolveQty;

  return recalculateOrder({
    ...order,
    producedQty: nextProduced,
    defectQty: currentDefects - resolveQty,
    scrappedQty: nextScrapped,
    changeHistory: [
      {
        id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        at: now,
        action: input.mode === 'repair' ? 'Sửa hàng lỗi thành đạt chuẩn' : 'Hủy bỏ hàng lỗi & yêu cầu may bù',
        field: 'defectQty',
        oldValue: `Lỗi ${currentDefects}`,
        newValue: `${input.mode === 'repair' ? 'Sửa đạt' : 'Hủy bù'} ${resolveQty} SP`,
        note: input.note,
      },
      ...prevHistory,
    ],
    updatedAt: now,
  }) as Order;
}

export function addCalendarDays(dateStr: string, days: number): string {
  if (!dateStr) return '';
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-').map((n) => parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => isNaN(n))) return '';
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  dt.setUTCDate(dt.getUTCDate() + Math.max(0, Math.round(days)));
  return dt.toISOString().slice(0, 10);
}

export function resolveDeliveryDueDate(
  delivery: DeliveryRecord,
  customer?: Customer,
  orders: Order[] = []
): {
  dueDate: string;
  baseDate: string;
  paymentDueBase: 'delivery_date' | 'vat_invoice_date' | 'order_date';
  paymentTermDays: number;
} {
  const firstOrder = orders.find((o) => delivery.orderIds.includes(o.id));
  const paymentDueBase: 'delivery_date' | 'vat_invoice_date' | 'order_date' =
    delivery.paymentDueBase ||
    firstOrder?.paymentDueBase ||
    (delivery.vatInvoiceDate ? 'vat_invoice_date' : 'delivery_date');

  const paymentTermDays =
    delivery.paymentTermDays ??
    firstOrder?.paymentTermDays ??
    customer?.paymentTermDays ??
    15;

  let baseDate = delivery.deliveryDate;
  if (paymentDueBase === 'vat_invoice_date') {
    baseDate = delivery.vatInvoiceDate || delivery.deliveryDate;
  } else if (paymentDueBase === 'order_date') {
    baseDate = firstOrder?.orderDate || delivery.deliveryDate;
  }

  const dueDate =
    delivery.dueDate ||
    addCalendarDays(baseDate, paymentTermDays);

  return { dueDate, baseDate, paymentDueBase, paymentTermDays };
}

export function evaluateDeliveryOverdue(
  delivery: DeliveryRecord,
  asOfDate: string = new Date().toISOString().slice(0, 10),
  customer?: Customer,
  orders: Order[] = []
): {
  dueDate: string;
  baseDate: string;
  paymentDueBase: 'delivery_date' | 'vat_invoice_date' | 'order_date';
  paymentTermDays: number;
  isOverdue: boolean;
  overdueDays: number;
  overdueAmount: number;
  daysUntilDue: number;
} {
  const { dueDate, baseDate, paymentDueBase, paymentTermDays } = resolveDeliveryDueDate(
    delivery,
    customer,
    orders
  );
  const remDebt = delivery.isVoided ? 0 : Math.max(0, Math.round(delivery.remainingDebt || 0));
  if (remDebt <= 0 || !dueDate) {
    return {
      dueDate,
      baseDate,
      paymentDueBase,
      paymentTermDays,
      isOverdue: false,
      overdueDays: 0,
      overdueAmount: 0,
      daysUntilDue: 0,
    };
  }
  const asOfMs = new Date(`${asOfDate.slice(0, 10)}T00:00:00Z`).getTime();
  const dueMs = new Date(`${dueDate.slice(0, 10)}T00:00:00Z`).getTime();
  const diffDays = Math.round((asOfMs - dueMs) / (1000 * 60 * 60 * 24));
  const isOverdue = diffDays > 0;
  return {
    dueDate,
    baseDate,
    paymentDueBase,
    paymentTermDays,
    isOverdue,
    overdueDays: isOverdue ? diffDays : 0,
    overdueAmount: isOverdue ? remDebt : 0,
    daysUntilDue: isOverdue ? 0 : Math.abs(diffDays),
  };
}

export function summarizeCustomerOverdue(
  deliveries: DeliveryRecord[],
  customer?: Customer,
  orders: Order[] = [],
  asOfDate: string = new Date().toISOString().slice(0, 10)
): {
  totalOpenDebt: number;
  totalOverdueDebt: number;
  totalNotYetDueDebt: number;
  overdueDeliveryCount: number;
  maxOverdueDays: number;
  breakdown: Array<{
    deliveryId: string;
    deliveryNumber: string;
    orderIds: string[];
    deliveryDate: string;
    dueDate: string;
    paymentDueBase: string;
    paymentTermDays: number;
    remainingDebt: number;
    isOverdue: boolean;
    overdueDays: number;
  }>;
} {
  const active = deliveries.filter((d) => !d.isVoided && (d.remainingDebt || 0) > 0);
  let totalOpenDebt = 0;
  let totalOverdueDebt = 0;
  let overdueDeliveryCount = 0;
  let maxOverdueDays = 0;

  const breakdown = active.map((d) => {
    const ev = evaluateDeliveryOverdue(d, asOfDate, customer, orders);
    const debt = Math.max(0, Math.round(d.remainingDebt || 0));
    totalOpenDebt += debt;
    if (ev.isOverdue) {
      totalOverdueDebt += debt;
      overdueDeliveryCount += 1;
      if (ev.overdueDays > maxOverdueDays) maxOverdueDays = ev.overdueDays;
    }
    return {
      deliveryId: d.id,
      deliveryNumber: d.deliveryNumber,
      orderIds: d.orderIds,
      deliveryDate: d.deliveryDate,
      dueDate: ev.dueDate,
      paymentDueBase: ev.paymentDueBase,
      paymentTermDays: ev.paymentTermDays,
      remainingDebt: debt,
      isOverdue: ev.isOverdue,
      overdueDays: ev.overdueDays,
    };
  });

  return {
    totalOpenDebt,
    totalOverdueDebt,
    totalNotYetDueDebt: Math.max(0, totalOpenDebt - totalOverdueDebt),
    overdueDeliveryCount,
    maxOverdueDays,
    breakdown,
  };
}

export function buildOrdersExcelRows(orders: Order[]) {
  return orders.map((o) => {
    const passed = o.passedQty ?? Math.max(0, (o.producedQty || 0) - (o.defectQty || 0));
    const shortage = o.shortageQty ?? Math.max(0, (o.orderQty || 0) - passed);
    return {
      'Mã đơn (Lần đặt SP)': o.id,
      'Mã KH': o.customerCode,
      'Tên KH': o.customerName,
      'Loại khách': o.customerType || 'Khách Sỉ',
      'Ngày đặt': o.orderDate,
      'Ngày bắt đầu': o.startDate,
      'Số ngày HT (không CN)': o.durationDays,
      'Hạn bàn giao (auto)': o.deadline,
      'Hạn thanh toán': o.dueDate || '',
      'Cảnh báo hạn': o.deadlineWarning,
      'Chốt (✓)': o.isConfirmed ? 'TRUE' : 'FALSE',
      'Mã mẫu SP': o.productCode || '',
      'Tên sản phẩm': o.productName,
      'Đợt xuất gộp VAT': o.vatBatch,
      'Số HĐ VAT': o.vatInvoiceNumber || '',
      'Chất liệu': o.material,
      'Loại (Áo/Quần)': o.category,
      'Màu sắc': o.color,
      'Size': o.size,
      'Số lượng đặt': o.orderQty,
      'SL đã SX': o.producedQty || 0,
      'SL hàng đạt': passed,
      'SL hàng lỗi': o.defectQty || 0,
      'SL thiếu đạt chuẩn': shortage,
      'SL dư kho (vượt đơn)': o.overProducedQty ?? Math.max(0, passed - (o.orderQty || 0)),
      'SL giao thực tế': o.deliveredQty,
      'SL khách trả': o.returnedQty || 0,
      'Trạng thái giao': o.deliveryStatus || o.autoStatus,
      'Đơn giá': o.unitPrice,
      'Giá mới': o.newPrice || '',
      'Thành tiền (dự kiến)': o.estimatedTotal,
      'Thành tiền (thực tế)': o.actualTotal,
      'Tiền thuế VAT': o.vatAmount,
      'Điều chỉnh công nợ (+/-)': o.adjustmentAmount || 0,
      'Tổng tiền (+Thuế)': o.totalWithVat,
      'Ghi chú': o.notes || '',
      'Trạng thái (nhập)': o.inputStatus,
      'Trạng thái (auto)': o.autoStatus,
      'Thuế suất': `${(o.vatRate * 100).toFixed(1)}%`,
      'Đã thanh toán': o.paidAmount ?? o.deposit,
      'Công nợ còn lại': o.remainingDebt,
      'Trả trước vượt mức': o.advanceAmount || 0,
      'Trạng thái thanh toán': o.paymentStatus || 'Chưa thanh toán',
      'Năm': o.year,
      'Tháng': o.month,
      'Trạng thái HĐ VAT': o.vatInvoiceStatus,
    };
  });
}

/**
 * Export orders to Excel (.xlsx)
 */
export function exportOrdersToExcel(orders: Order[], fileName = 'Quan_Ly_Don_Hang_May_Mac.xlsx') {
  const exportData = buildOrdersExcelRows(orders);
  const worksheet = XLSX.utils.json_to_sheet(exportData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'QL_Don_Hang');
  XLSX.writeFile(workbook, fileName);
}

/**
 * Imports orders from an uploaded Excel (.xlsx, .xls) or CSV file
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
          const id = String(row['Mã đơn (Lần đặt SP)'] || row['Mã đơn'] || row['ID'] || `DN${idx + 1}`).trim();
          if (!id || id.includes('Tổng') || id === 'FALSE' || id === 'TRUE') return;

          const customerCode = String(row['Mã KH'] || '').trim();
          const customerName = String(row['Tên KH'] || 'Khách hàng').trim();
          const rawCustomerType = String(row['Loại khách'] || 'Khách Sỉ').trim();
          const customerType: 'Khách Sỉ' | 'Khách Lẻ' = rawCustomerType.toLowerCase().includes('lẻ') ? 'Khách Lẻ' : 'Khách Sỉ';
          const orderDate = String(row['Ngày đặt'] || new Date().toISOString().slice(0, 10)).trim();
          const startDate = String(row['Ngày bắt đầu'] || orderDate).trim();
          const durationDays = Number(row['Số ngày HT (không CN)']) || 14;
          const deadline = String(row['Hạn bàn giao (auto)'] || calculateDeadlineExcludingSundays(startDate, durationDays)).trim();
          const isConfirmed = String(row['Chốt (✓)'] || '').toUpperCase() === 'TRUE';
          const productCode = String(row['Mã mẫu SP'] || '').trim();
          const productName = String(row['Tên sản phẩm'] || 'Sản phẩm').trim();
          const vatBatch = String(row['Đợt xuất gộp VAT'] || 'Đợt 1').trim();
          const material = String(row['Chất liệu'] || 'JEAN').trim();
          const category = String(row['Loại (Áo/Quần)'] || 'Áo').trim();
          const color = String(row['Màu sắc'] || 'Đen').trim();
          const size = String(row['Size'] || '1,2').trim();
          const orderQty = Number(String(row['Số lượng đặt']).replace(/\./g, '')) || 0;
          const deliveredQty = Number(String(row['SL giao thực tế']).replace(/\./g, '')) || 0;

          let unitPrice = 0;
          const rawPrice = String(row['Đơn giá'] || '');
          const cleanPrice = rawPrice.replace(/[^0-9]/g, '');
          if (cleanPrice) unitPrice = parseInt(cleanPrice, 10);

          const rawPaid = String(row['Đã thanh toán'] ?? row['Tiền cọc (50%)'] ?? '0').replace(/[^0-9]/g, '');
          const paidAmount = rawPaid ? parseInt(rawPaid, 10) : 0;

          const newPrice = String(row['Giá mới'] || '').trim();
          const notes = String(row['Ghi chú'] || '').trim();
          const inputStatus = (String(row['Trạng thái (nhập)'] || 'Đang SX').trim() as Order['inputStatus']) || 'Đang SX';
          const autoStatus = (String(row['Trạng thái (auto)'] || (deliveredQty >= orderQty && deliveredQty > 0 ? 'Đã giao' : 'Đang SX')).trim() as Order['autoStatus']);

          let vatRate = 0.08;
          const rawVatRate = String(row['Thuế suất'] || '');
          if (rawVatRate.includes('13')) vatRate = 0.13;
          else if (rawVatRate.includes('10')) vatRate = 0.1;
          else if (rawVatRate === '0' || rawVatRate.includes('0%')) vatRate = 0;

          const year = Number(row['Năm']) || new Date(orderDate).getFullYear() || 2026;
          const month = Number(row['Tháng']) || (new Date(orderDate).getMonth() + 1);
          const vatInvoiceStatus = (String(row['Trạng thái HĐ VAT'] || 'Chờ xuất gộp').trim() as Order['vatInvoiceStatus']);

          const initialOrder: Partial<Order> = {
            id,
            customerCode,
            customerName,
            customerType,
            orderDate,
            startDate,
            durationDays,
            deadline,
            isConfirmed,
            productCode: productCode || undefined,
            productName,
            vatBatch,
            material,
            category: category || 'Áo',
            color,
            size,
            orderQty,
            deliveredQty,
            unitPrice,
            newPrice,
            paidAmount,
            deposit: paidAmount,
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
    order.deliveryStatus === 'Đã giao đủ' ||
    (Number(order.deliveredQty) >= Number(order.orderQty) && Number(order.orderQty) > 0) ||
    order.inputStatus === 'Hoàn thành'
  ) {
    return 'Giao hàng';
  }

  if (Number(order.deliveredQty) > 0) {
    return 'May xong';
  }

  const paid = Number(order.paidAmount ?? order.deposit ?? 0);
  const isNoDeposit =
    order.customerType === 'Khách Sỉ' ||
    order.notes?.toLowerCase().includes('k cọc') ||
    order.notes?.toLowerCase().includes('không cọc') ||
    order.notes?.toLowerCase().includes('công nợ');

  if (paid === 0 && !isNoDeposit && (Number(order.estimatedTotal) > 0 || Number(order.unitPrice) > 0)) {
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
