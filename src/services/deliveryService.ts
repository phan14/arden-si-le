import {
  collection,
  doc,
  setDoc,
  onSnapshot,
  getDocs,
  writeBatch,
} from 'firebase/firestore';
import { db, testConnection } from '../firebase';
import { commitFinancialMutation, FinancialWrite } from './financialTransaction';
import {
  Customer,
  CustomerAdvance,
  DeliveryLineItem,
  DeliveryRecord,
  Order,
  OrderLineItem,
} from '../types/order';
import { addCalendarDays, chunkArray, recalculateOrder } from '../utils/orderCalculations';
import { stripUndefined } from '../utils/firestoreSanitize';
import {
  getLocalCachedOrders,
  setLocalCachedOrders,
  upsertOrdersToFirestore,
  enqueueOfflineSync,
  isNavigatorOffline,
} from './orderService';
import {
  getCollectionCacheSync,
  setCollectionCache,
} from '../utils/localCacheDb';

export const DELIVERIES_CACHE_KEY = 'garment_deliveries_cache_v1';
const DELIVERIES_COLLECTION = 'deliveries';

async function assertOnlineForDeliveryDebtMutation(action: string) {
  if (isNavigatorOffline() || !(await testConnection())) {
    throw new Error(
      `Không thể ${action} khi đang offline. Vui lòng kết nối mạng và làm mới dữ liệu trước khi thao tác để tránh lệch công nợ.`
    );
  }
}

export function getLocalCachedDeliveries(): DeliveryRecord[] {
  try {
    const parsed = getCollectionCacheSync<DeliveryRecord[]>(DELIVERIES_CACHE_KEY);
    if (Array.isArray(parsed)) {
      return [...parsed].sort((a, b) =>
        (b.deliveredAt || b.deliveryDate || b.createdAt).localeCompare(
          a.deliveredAt || a.deliveryDate || a.createdAt
        )
      );
    }
  } catch (e) {
    console.error('Failed to parse deliveries cache', e);
  }
  return [];
}

export function setLocalCachedDeliveries(deliveries: DeliveryRecord[]) {
  try {
    const sorted = [...deliveries].sort((a, b) =>
      (b.deliveredAt || b.deliveryDate || b.createdAt).localeCompare(
        a.deliveredAt || a.deliveryDate || a.createdAt
      )
    );
    setCollectionCache(DELIVERIES_CACHE_KEY, sorted);
  } catch (e) {
    console.error('Failed to save deliveries cache', e);
  }
}

export function subscribeDeliveries(
  onUpdated: (deliveries: DeliveryRecord[]) => void
): () => void {
  let unsubscribe = () => {};
  try {
    const colRef = collection(db, DELIVERIES_COLLECTION);
    unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const cached = getLocalCachedDeliveries();
        const map = new Map<string, DeliveryRecord>();
        cached.forEach((d) => map.set(d.id, d));

        if (!snapshot.empty) {
          snapshot.forEach((docSnap) => {
            const d = docSnap.data() as DeliveryRecord;
            if (d?.id) map.set(d.id, d);
          });
        }

        const list = Array.from(map.values()).sort((a, b) =>
          (b.deliveredAt || b.deliveryDate || b.createdAt).localeCompare(
            a.deliveredAt || a.deliveryDate || a.createdAt
          )
        );
        setLocalCachedDeliveries(list);
        onUpdated(list);
      },
      (err) => {
        console.warn('Deliveries Firestore listener error:', err);
        onUpdated(getLocalCachedDeliveries());
      }
    );
  } catch (err) {
    console.warn('Error starting deliveries listener:', err);
    onUpdated(getLocalCachedDeliveries());
  }
  return () => unsubscribe();
}

export function generateNextDeliveryNumber(
  deliveryDate: string,
  existing: DeliveryRecord[] = getLocalCachedDeliveries()
): string {
  const dateCompact = (deliveryDate || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
  const prefix = `GH-${dateCompact}-`;
  let maxSeq = 0;
  existing.forEach((d) => {
    if (d.deliveryNumber && d.deliveryNumber.startsWith(prefix)) {
      const seq = parseInt(d.deliveryNumber.slice(prefix.length), 10);
      if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  });
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export interface CreateDeliveryLineInput {
  orderId: string;
  orderItemId?: string;
  deliverQty: number;
}

export interface CreateDeliveryBatchInput {
  invoiceRequested?: boolean;
  vatRate?: number;
  deliveryDate: string;
  deliveredAt?: string;
  driverName?: string;
  confirmedBy: string;
  note?: string;
  allowOverDelivery?: boolean;
  paymentTermDays?: number;
  paymentDueBase?: 'delivery_date' | 'vat_invoice_date' | 'order_date';
  vatInvoiceDate?: string;
  idempotencyKey?: string;
  customer?: Customer;
  lines: CreateDeliveryLineInput[];
  ordersPool?: Order[];
  deliveriesPool?: DeliveryRecord[];
}

const ALLOCATIONS_STORAGE_KEY_SHARED = 'garment_payment_allocations_cache_v1';
const ADVANCES_STORAGE_KEY_SHARED = 'garment_customer_advances_cache_v1';

/**
 * Records a multi-item or multi-order delivery dispatch cleanly:
 * - Supports multiple deliveries per Order and per OrderLineItem
 * - Prevents duplicate creation via idempotencyKey
 * - Computes payment dueDate strictly from agreed base (delivery_date or vat_invoice_date)
 * - Automatically offsets matching pre-delivery order_deposit CustomerAdvances (ADVANCE_OFFSET)
 */
export async function createDeliveryBatch(input: CreateDeliveryBatchInput): Promise<{
  delivery: DeliveryRecord;
  deliveries: DeliveryRecord[];
  updatedOrders: Order[];
  allOrders: Order[];
  allocations: any[];
  advances: any[];
  deduplicated?: boolean;
}> {
  await assertOnlineForDeliveryDebtMutation('lập phiếu giao hàng');
  const existingDeliveries = input.deliveriesPool
    ? [...input.deliveriesPool]
    : getLocalCachedDeliveries();

  if (input.idempotencyKey) {
    const dup = existingDeliveries.find(
      (d) => !d.isVoided && d.idempotencyKey === input.idempotencyKey
    );
    if (dup) {
      const currentOrders = input.ordersPool ? [...input.ordersPool] : getLocalCachedOrders();
      const currentAdvances = getCollectionCacheSync<any[]>(ADVANCES_STORAGE_KEY_SHARED) || [];
      const currentAllocations = getCollectionCacheSync<any[]>(ALLOCATIONS_STORAGE_KEY_SHARED) || [];
      return {
        delivery: dup,
        deliveries: existingDeliveries,
        updatedOrders: [],
        allOrders: currentOrders,
        allocations: currentAllocations,
        advances: currentAdvances,
        deduplicated: true,
      };
    }
  }

  const validLines = input.lines.filter((l) => Number(l.deliverQty) > 0);
  if (validLines.length === 0) {
    throw new Error('Vui lòng nhập số lượng giao lớn hơn 0 cho ít nhất 1 mặt hàng.');
  }

  for (const line of input.lines) {
    if (Number(line.deliverQty) < 0) {
      throw new Error('Số lượng giao hàng không được nhỏ hơn 0.');
    }
  }

  const allOrders = input.ordersPool ? [...input.ordersPool] : getLocalCachedOrders();
  const orderMap = new Map(allOrders.map((o) => [o.id, { ...o }]));

  const deliveryItems: DeliveryLineItem[] = [];
  const touchedOrderIds = new Set<string>();
  let totalQty = 0;
  let subtotal = 0;
  let vatAmountTotal = 0;
  let primaryCustomerCode = '';
  let primaryCustomerName = '';
  let primaryCustomerType: 'Khách Sỉ' | 'Khách Lẻ' = 'Khách Sỉ';

  // Clone items arrays on orders we mutate
  const clonedOrderItems = new Map<string, OrderLineItem[]>();

  for (const line of validLines) {
    const ord = orderMap.get(line.orderId);
    if (!ord) {
      throw new Error(`Không tìm thấy đơn hàng ${line.orderId}.`);
    }
    if (ord.inputStatus === 'Đã hủy') {
      throw new Error(`Đơn hàng ${ord.id} đã hủy, không thể giao hàng.`);
    }

    if (!primaryCustomerName) {
      primaryCustomerCode = ord.customerCode;
      primaryCustomerName = ord.customerName;
      primaryCustomerType = ord.customerType === 'Khách Lẻ' ? 'Khách Lẻ' : 'Khách Sỉ';
    }

    const deliverNow = Math.round(Number(line.deliverQty) || 0);
    const vatRate = input.invoiceRequested ? Number(input.vatRate ?? 0.08) : 0;
    if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 1) {
      throw new Error('Thuế suất VAT không hợp lệ.');
    }

    if (Array.isArray(ord.items) && ord.items.length > 0 && line.orderItemId) {
      let itemsList = clonedOrderItems.get(ord.id);
      if (!itemsList) {
        itemsList = ord.items.map((it) => ({ ...it }));
        clonedOrderItems.set(ord.id, itemsList);
      }
      const targetIdx = itemsList.findIndex((it) => it.id === line.orderItemId);
      if (targetIdx < 0) {
        throw new Error(`Không tìm thấy mặt hàng ${line.orderItemId} trong đơn ${ord.id}.`);
      }
      const item = itemsList[targetIdx];
      const prevDelivered = item.deliveredQty || 0;
      const remaining = Math.max(0, item.orderQty - prevDelivered);

      if (!input.allowOverDelivery && deliverNow > remaining) {
        throw new Error(
          `Sản phẩm "${item.productName}" (#${ord.id}) chỉ còn ${remaining} cái cần giao, không thể giao ${deliverNow} cái!`
        );
      }

      const newDelivered = prevDelivered + deliverNow;
      itemsList[targetIdx] = {
        ...item,
        deliveredQty: newDelivered,
        producedQty: Math.max(item.producedQty || 0, newDelivered),
      };

      const lineSubtotal = Math.round(deliverNow * item.unitPrice);
      const lineVat = Math.round(lineSubtotal * vatRate);
      subtotal += lineSubtotal;
      vatAmountTotal += lineVat;
      totalQty += deliverNow;

      deliveryItems.push({
        orderId: ord.id,
        orderItemId: item.id,
        productCode: item.productCode,
        productName: item.productName,
        color: item.color,
        size: item.size,
        material: item.material,
        orderedQty: item.orderQty,
        deliveredPreviouslyQty: prevDelivered,
        deliveredQty: deliverNow,
        remainingQtyAfter: Math.max(0, item.orderQty - newDelivered),
        unitPrice: item.unitPrice,
        vatRate,
        lineSubtotal,
        lineTotalWithVat: lineSubtotal + lineVat,
      });
      touchedOrderIds.add(ord.id);
    } else {
      const prevDelivered = ord.deliveredQty || 0;
      const remaining = Math.max(0, ord.orderQty - prevDelivered);

      if (!input.allowOverDelivery && deliverNow > remaining) {
        throw new Error(
          `Đơn #${ord.id} (${ord.productName}) chỉ còn ${remaining} cái cần giao, không thể giao ${deliverNow} cái!`
        );
      }

      const newDelivered = prevDelivered + deliverNow;
      ord.deliveredQty = newDelivered;
      ord.producedQty = Math.max(ord.producedQty || 0, newDelivered);

      const lineSubtotal = Math.round(deliverNow * ord.unitPrice);
      const lineVat = Math.round(lineSubtotal * vatRate);
      subtotal += lineSubtotal;
      vatAmountTotal += lineVat;
      totalQty += deliverNow;

      deliveryItems.push({
        orderId: ord.id,
        productCode: ord.productCode,
        productName: ord.productName,
        color: ord.color,
        size: ord.size,
        material: ord.material,
        orderedQty: ord.orderQty,
        deliveredPreviouslyQty: prevDelivered,
        deliveredQty: deliverNow,
        remainingQtyAfter: Math.max(0, ord.orderQty - newDelivered),
        unitPrice: ord.unitPrice,
        vatRate,
        lineSubtotal,
        lineTotalWithVat: lineSubtotal + lineVat,
      });
      touchedOrderIds.add(ord.id);
    }
  }

  const now = new Date().toISOString();
  const deliveryDate = input.deliveryDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate || '') ||
      Number.isNaN(Date.parse(deliveryDate)) || new Date(deliveryDate).toISOString().slice(0, 10) !== deliveryDate) {
    throw new Error('Ngày giao hàng không hợp lệ. Vui lòng chọn lại ngày trước khi lưu.');
  }
  const deliveredAt = input.deliveredAt || new Date(deliveryDate + 'T12:00:00').toISOString();
  const deliveryNumber = generateNextDeliveryNumber(deliveryDate, existingDeliveries);
  const totalAmount = subtotal + vatAmountTotal;
  const effectiveVatRate =
    input.invoiceRequested ? Number(input.vatRate ?? 0.08) : 0;

  const firstOrder = orderMap.get(Array.from(touchedOrderIds)[0] || '');
  const paymentDueBase: 'delivery_date' | 'vat_invoice_date' | 'order_date' =
    input.paymentDueBase ||
    firstOrder?.paymentDueBase ||
    (input.vatInvoiceDate ? 'vat_invoice_date' : 'delivery_date');
  const paymentTermDays =
    input.paymentTermDays ??
    firstOrder?.paymentTermDays ??
    input.customer?.paymentTermDays ??
    15;
  const dueBaseDate =
    paymentDueBase === 'vat_invoice_date'
      ? input.vatInvoiceDate || deliveryDate
      : paymentDueBase === 'order_date'
      ? firstOrder?.orderDate || deliveryDate
      : deliveryDate;
  const computedDueDate = addCalendarDays(dueBaseDate, paymentTermDays);

  const deliveryRecord: DeliveryRecord = {
    id: `DEL-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    deliveryNumber,
    customerCode: primaryCustomerCode,
    customerName: primaryCustomerName,
    customerType: primaryCustomerType,
    orderIds: Array.from(touchedOrderIds),
    deliveryDate,
    deliveredAt,
    driverName: input.driverName?.trim() || undefined,
    confirmedBy: input.confirmedBy.trim() || 'Nhân viên kho',
    note: input.note?.trim() || undefined,
    items: deliveryItems,
    totalQty,
    subtotal,
    vatRate: effectiveVatRate,
    invoiceRequested: Boolean(input.invoiceRequested),
    vatAmount: vatAmountTotal,
    totalAmount,
    originalTotalAmount: totalAmount,
    adjustmentAmount: 0,
    paidAmount: 0,
    remainingDebt: totalAmount,
    paymentStatus: totalAmount > 0 ? 'Chưa thanh toán' : 'Đã thanh toán đủ',
    paymentTermDays,
    paymentDueBase,
    vatInvoiceDate: input.vatInvoiceDate,
    dueDate: computedDueDate,
    idempotencyKey: input.idempotencyKey,
    createdAt: now,
    updatedAt: now,
  };

  // Auto-offset matching order_deposit CustomerAdvances onto this newly delivered DeliveryRecord!
  const originalAdvances: any[] = [...(getCollectionCacheSync<any[]>(ADVANCES_STORAGE_KEY_SHARED) || [])];
  let currentAdvances = [...originalAdvances];
  let currentAllocations: any[] = [...(getCollectionCacheSync<any[]>(ALLOCATIONS_STORAGE_KEY_SHARED) || [])];

  const orderValueByOid = new Map<string, number>();
  deliveryItems.forEach((di) => {
    orderValueByOid.set(di.orderId, (orderValueByOid.get(di.orderId) || 0) + di.lineTotalWithVat);
  });

  const newAutoAllocs: any[] = [];
  const mutatedAdvances: any[] = [];

  currentAdvances = currentAdvances.map((adv) => {
    if (
      adv.status === 'Còn dư' &&
      (adv.remainingAmount || 0) > 0 &&
      adv.sourceType === 'order_deposit' &&
      adv.orderId &&
      touchedOrderIds.has(adv.orderId) &&
      deliveryRecord.remainingDebt > 0
    ) {
      const capForOrder = Math.min(
        orderValueByOid.get(adv.orderId) ?? 0,
        deliveryRecord.remainingDebt
      );
      const offsetAmt = Math.min(adv.remainingAmount, capForOrder);
      if (offsetAmt > 0) {
        const debtBefore = deliveryRecord.remainingDebt;
        deliveryRecord.paidAmount += offsetAmt;
        deliveryRecord.remainingDebt = Math.max(0, deliveryRecord.totalAmount - deliveryRecord.paidAmount);
        deliveryRecord.paymentStatus =
          deliveryRecord.remainingDebt === 0
            ? 'Đã thanh toán đủ'
            : 'Thanh toán một phần';

        orderValueByOid.set(adv.orderId, Math.max(0, (orderValueByOid.get(adv.orderId) || 0) - offsetAmt));
        const nextUsed = (adv.usedAmount || 0) + offsetAmt;
        const nextRem = Math.max(0, adv.originalAmount - nextUsed);
        const updatedAdv = {
          ...adv,
          usedAmount: nextUsed,
          remainingAmount: nextRem,
          status: nextRem === 0 ? 'Đã cấn trừ hết' : 'Còn dư',
          updatedAt: now,
        };
        mutatedAdvances.push(updatedAdv);

        const autoAlloc = {
          id: `ALLOC-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          paymentId: adv.paymentId,
          customerCode: deliveryRecord.customerCode,
          customerName: deliveryRecord.customerName,
          deliveryId: deliveryRecord.id,
          deliveryNumber: deliveryRecord.deliveryNumber,
          orderId: adv.orderId,
          allocatedAmount: offsetAmt,
          targetDebtBefore: debtBefore,
          targetDebtAfter: deliveryRecord.remainingDebt,
          allocationMode: 'ADVANCE_OFFSET',
          allocatedAt: deliveredAt,
          createdBy: input.confirmedBy.trim() || 'Hệ thống',
          note: `Tự động cấn trừ tiền cọc đơn #${adv.orderId} (${adv.id}) khi xuất giao`,
          createdAt: now,
        };
        newAutoAllocs.push(autoAlloc);
        return updatedAdv;
      }
    }
    return adv;
  });

  currentAllocations = [...newAutoAllocs, ...currentAllocations];

  // Recalculate every touched Order WITHOUT touching paidAmount (delivery !== payment!)
  const updatedOrders: Order[] = [];
  for (const oid of touchedOrderIds) {
    const rawOrd = orderMap.get(oid)!;
    const mutatedItems = clonedOrderItems.get(oid);
    const provisionalOrder = recalculateOrder({
      ...rawOrd,
      vatInvoiceStatus: input.invoiceRequested ? 'Chờ xuất gộp' : rawOrd.vatInvoiceStatus,
      deliveryVatAmount: (allOrders.find((o) => o.id === oid)?.deliveryVatAmount
        ?? allOrders.find((o) => o.id === oid)?.vatAmount ?? 0)
        + deliveryItems.filter((item) => item.orderId === oid)
          .reduce((sum, item) => sum + item.lineTotalWithVat - item.lineSubtotal, 0),
      items: mutatedItems || rawOrd.items,
      notes: rawOrd.notes
        ? `${rawOrd.notes} | [${deliveryNumber}: giao ${
            deliveryItems
              .filter((di) => di.orderId === oid)
              .reduce((s, di) => s + di.deliveredQty, 0)
          }c ngày ${deliveryDate}]`
        : `[${deliveryNumber}: giao ${
            deliveryItems
              .filter((di) => di.orderId === oid)
              .reduce((s, di) => s + di.deliveredQty, 0)
          }c ngày ${deliveryDate}]`,
      updatedAt: now,
    }) as Order;

    const allDelivered = provisionalOrder.deliveryStatus === 'Đã giao đủ';
    const finalizedOrder = recalculateOrder({
      ...provisionalOrder,
      inputStatus: allDelivered ? 'Hoàn thành' : 'Đang SX',
      productionStage: allDelivered ? 'Giao hàng' : 'May xong',
    }) as Order;

    orderMap.set(oid, finalizedOrder);
    updatedOrders.push(finalizedOrder);
  }

  const writes: FinancialWrite[] = [
    { collection: DELIVERIES_COLLECTION, id: deliveryRecord.id, data: deliveryRecord },
    ...updatedOrders.map((data) => ({ collection: 'orders', id: data.id, data, expected: allOrders.find((o) => o.id === data.id) })),
    ...mutatedAdvances.map((data) => ({ collection: 'customer_advances', id: data.id, data, expected: originalAdvances.find((a) => a.id === data.id) })),
    ...newAutoAllocs.map((data) => ({ collection: 'payment_allocations', id: data.id, data })),
  ];
  await commitFinancialMutation(writes);
  const nextDeliveries = [deliveryRecord, ...existingDeliveries];
  const persistedOrders = allOrders.map((o) => orderMap.get(o.id) || o);
  setLocalCachedDeliveries(nextDeliveries);
  setLocalCachedOrders(persistedOrders);
  setCollectionCache(ADVANCES_STORAGE_KEY_SHARED, currentAdvances);
  setCollectionCache(ALLOCATIONS_STORAGE_KEY_SHARED, currentAllocations);

  return {
    delivery: deliveryRecord,
    deliveries: nextDeliveries,
    updatedOrders,
    allOrders: persistedOrders,
    allocations: currentAllocations,
    advances: currentAdvances,
  };
}

/**
 * Adjusts delivered line quantities on an existing DeliveryRecord OR voids it completely.
 * Safely keeps Order.deliveredQty, DeliveryRecord totals, and paid/advance balances 100% synchronized.
 */
export async function adjustOrVoidDeliveryBatch(input: {
  deliveryId: string;
  mode: 'adjust' | 'void';
  confirmedBy: string;
  reason: string;
  adjustedLines?: Array<{ orderId: string; orderItemId?: string; newDeliverQty: number }>;
}): Promise<{
  delivery: DeliveryRecord;
  deliveries: DeliveryRecord[];
  orders: Order[];
  advances: CustomerAdvance[];
  surplusAdvance?: CustomerAdvance;
}> {
  await assertOnlineForDeliveryDebtMutation(input.mode === 'void' ? 'hủy phiếu giao hàng' : 'điều chỉnh phiếu giao hàng');
  const allDeliveries = getLocalCachedDeliveries();
  const targetIdx = allDeliveries.findIndex((d) => d.id === input.deliveryId);
  if (targetIdx < 0) throw new Error(`Không tìm thấy phiếu giao ${input.deliveryId}.`);
  const targetDel = { ...allDeliveries[targetIdx] };
  if (targetDel.isVoided) throw new Error(`Phiếu giao ${targetDel.deliveryNumber} đã hủy trước đó.`);

  const allOrders = getLocalCachedOrders();
  const orderMap = new Map(allOrders.map((o) => [o.id, { ...o }]));
  const now = new Date().toISOString();

  let newTotalQty = 0;
  let newSubtotal = 0;
  let newVat = 0;
  const updatedItems: DeliveryLineItem[] = [];

  for (const item of targetDel.items) {
    const newQty =
      input.mode === 'void'
        ? 0
        : (() => {
            const found = input.adjustedLines?.find(
              (l) =>
                l.orderId === item.orderId &&
                ((!l.orderItemId && !item.orderItemId) || l.orderItemId === item.orderItemId)
            );
            return found ? Math.max(0, Math.round(found.newDeliverQty)) : item.deliveredQty;
          })();

    const qtyDelta = newQty - item.deliveredQty;
    const ord = orderMap.get(item.orderId);
    if (ord) {
      if (Array.isArray(ord.items) && ord.items.length > 0 && item.orderItemId) {
        const nextOrdItems = ord.items.map((oi) =>
          oi.id === item.orderItemId
            ? { ...oi, deliveredQty: Math.max(0, (oi.deliveredQty || 0) + qtyDelta) }
            : oi
        );
        orderMap.set(
          ord.id,
          recalculateOrder({
            ...ord,
            items: nextOrdItems,
            updatedAt: now,
          }) as Order
        );
      } else {
        orderMap.set(
          ord.id,
          recalculateOrder({
            ...ord,
            deliveredQty: Math.max(0, (ord.deliveredQty || 0) + qtyDelta),
            updatedAt: now,
          }) as Order
        );
      }
    }

    const lineSub = Math.round(newQty * item.unitPrice);
    const lineVat = Math.round(lineSub * (item.vatRate ?? targetDel.vatRate ?? 0.08));
    newTotalQty += newQty;
    newSubtotal += lineSub;
    newVat += lineVat;

    updatedItems.push({
      ...item,
      deliveredQty: newQty,
      remainingQtyAfter: Math.max(0, item.orderedQty - (item.deliveredPreviouslyQty + newQty)),
      lineSubtotal: lineSub,
      lineTotalWithVat: lineSub + lineVat,
    });
  }

  const newTotalAmount = newSubtotal + newVat;
  const isVoidNow = input.mode === 'void' || newTotalQty === 0;
  let nextPaid = targetDel.paidAmount || 0;
  let surplusAdvanceAmt = 0;

  if (isVoidNow) {
    surplusAdvanceAmt = nextPaid;
    nextPaid = 0;
  } else if (nextPaid > newTotalAmount) {
    surplusAdvanceAmt = nextPaid - newTotalAmount;
    nextPaid = newTotalAmount;
  }

  const nextRemainingDebt = isVoidNow ? 0 : Math.max(0, newTotalAmount - nextPaid);
  const updatedDel: DeliveryRecord = {
    ...targetDel,
    items: updatedItems,
    totalQty: isVoidNow ? 0 : newTotalQty,
    subtotal: isVoidNow ? 0 : newSubtotal,
    vatAmount: isVoidNow ? 0 : newVat,
    totalAmount: isVoidNow ? 0 : newTotalAmount,
    paidAmount: nextPaid,
    remainingDebt: nextRemainingDebt,
    paymentStatus:
      isVoidNow || (newTotalAmount > 0 && nextPaid >= newTotalAmount)
        ? 'Đã thanh toán đủ'
        : nextPaid > 0
        ? 'Thanh toán một phần'
        : 'Chưa thanh toán',
    isVoided: isVoidNow,
    voidReason: isVoidNow ? input.reason : targetDel.voidReason,
    voidedAt: isVoidNow ? now : targetDel.voidedAt,
    voidedBy: isVoidNow ? input.confirmedBy : targetDel.voidedBy,
    note: `${targetDel.note ? targetDel.note + ' | ' : ''}[${isVoidNow ? 'Hủy phiếu giao' : 'Điều chỉnh SL giao'}: ${input.reason}]`,
    updatedAt: now,
  };

  let currentAdvances: CustomerAdvance[] = [
    ...(getCollectionCacheSync<CustomerAdvance[]>(ADVANCES_STORAGE_KEY_SHARED) || []),
  ];

  let surplusAdvance: CustomerAdvance | undefined;
  if (surplusAdvanceAmt > 0) {
    // Reduce paidAmount on linked orders by surplus moved to unallocated CustomerAdvance
    const orderShares = new Map<string, number>();
    targetDel.items.forEach((it) => {
      orderShares.set(it.orderId, (orderShares.get(it.orderId) || 0) + (it.lineTotalWithVat || 0));
    });
    const shareEntries = Array.from(orderShares.entries());
    const totalW = shareEntries.reduce((s, [, w]) => s + w, 0) || shareEntries.length || 1;
    let rem = surplusAdvanceAmt;
    shareEntries.forEach(([oid, w], idx) => {
      const share = idx === shareEntries.length - 1 ? rem : Math.round((surplusAdvanceAmt * w) / totalW);
      rem = Math.max(0, rem - share);
      const ord = orderMap.get(oid);
      if (ord && share > 0) {
        const reduced = Math.max(0, Number(ord.paidAmount ?? ord.deposit ?? 0) - share);
        orderMap.set(
          oid,
          recalculateOrder({
            ...ord,
            paidAmount: reduced,
            deposit: reduced,
            updatedAt: now,
          }) as Order
        );
      }
    });

    surplusAdvance = {
      id: `ADV-DEL-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      paymentId: `DEL-ADJ-${targetDel.id}`,
      customerCode: targetDel.customerCode,
      customerName: targetDel.customerName,
      originalAmount: surplusAdvanceAmt,
      usedAmount: 0,
      remainingAmount: surplusAdvanceAmt,
      sourceType: 'overpayment',
      status: 'Còn dư',
      receivedAt: now,
      note: `Hoàn dư tiền đã thu từ ${isVoidNow ? 'hủy' : 'điều chỉnh'} phiếu ${targetDel.deliveryNumber} (${input.reason})`,
      createdAt: now,
      updatedAt: now,
    };
    currentAdvances = [surplusAdvance, ...currentAdvances];
    setCollectionCache(ADVANCES_STORAGE_KEY_SHARED, currentAdvances);
    if (isNavigatorOffline()) {
      enqueueOfflineSync('customer_advances', surplusAdvance.id, surplusAdvance, 'set');
    } else {
      try {
        await setDoc(doc(db, 'customer_advances', surplusAdvance.id), stripUndefined(surplusAdvance));
      } catch {
        enqueueOfflineSync('customer_advances', surplusAdvance.id, surplusAdvance, 'set');
      }
    }
  }

  // Re-evaluate inputStatus/productionStage on affected orders
  const touchedOrdersList: Order[] = [];
  targetDel.orderIds.forEach((oid) => {
    const o = orderMap.get(oid);
    if (!o) return;
    const allDel = o.deliveryStatus === 'Đã giao đủ';
    const finalized = recalculateOrder({
      ...o,
      deliveryVatAmount: Math.max(0, (allOrders.find((order) => order.id === oid)?.deliveryVatAmount
        ?? allOrders.find((order) => order.id === oid)?.vatAmount ?? 0)
        - targetDel.items.filter((item) => item.orderId === oid).reduce((sum, item) => sum + item.lineTotalWithVat - item.lineSubtotal, 0)
        + (isVoidNow ? 0 : updatedItems.filter((item) => item.orderId === oid).reduce((sum, item) => sum + item.lineTotalWithVat - item.lineSubtotal, 0))),
      inputStatus: allDel ? 'Hoàn thành' : 'Đang SX',
      productionStage: allDel ? 'Giao hàng' : o.deliveredQty > 0 ? 'May xong' : 'Chưa may',
    }) as Order;
    orderMap.set(oid, finalized);
    touchedOrdersList.push(finalized);
  });

  const nextDeliveries = allDeliveries.map((d) => (d.id === updatedDel.id ? updatedDel : d));
  setLocalCachedDeliveries(nextDeliveries);
  if (isNavigatorOffline()) {
    enqueueOfflineSync(DELIVERIES_COLLECTION, updatedDel.id, updatedDel, 'set');
  } else {
    try {
      await setDoc(doc(db, DELIVERIES_COLLECTION, updatedDel.id), stripUndefined(updatedDel), { merge: true });
    } catch {
      enqueueOfflineSync(DELIVERIES_COLLECTION, updatedDel.id, updatedDel, 'set');
    }
  }

  const mergedOrders = allOrders.map((o) => orderMap.get(o.id) || o);
  const persistedOrders = await upsertOrdersToFirestore(touchedOrdersList, mergedOrders);

  return {
    delivery: updatedDel,
    deliveries: nextDeliveries,
    orders: persistedOrders,
    advances: currentAdvances,
    surplusAdvance,
  };
}

export async function updateDeliveryRecord(record: DeliveryRecord): Promise<DeliveryRecord[]> {
  const current = getLocalCachedDeliveries();
  const next = current.map((d) => (d.id === record.id ? record : d));
  if (!next.some((d) => d.id === record.id)) {
    next.unshift(record);
  }
  setLocalCachedDeliveries(next);
  if (isNavigatorOffline()) {
    enqueueOfflineSync(DELIVERIES_COLLECTION, record.id, record, 'set');
    return next;
  }
  try {
    await setDoc(doc(db, DELIVERIES_COLLECTION, record.id), stripUndefined(record), { merge: true });
  } catch (err) {
    enqueueOfflineSync(DELIVERIES_COLLECTION, record.id, record, 'set');
    console.warn('Update delivery record warning:', err);
  }
  return next;
}

export async function batchReplaceDeliveries(
  deliveries: DeliveryRecord[]
): Promise<DeliveryRecord[]> {
  setLocalCachedDeliveries(deliveries);
  if (isNavigatorOffline()) {
    deliveries.forEach((del) => enqueueOfflineSync(DELIVERIES_COLLECTION, del.id, del, 'set'));
    return deliveries;
  }
  try {
    const colRef = collection(db, DELIVERIES_COLLECTION);
    const snap = await getDocs(colRef);
    const newIds = new Set(deliveries.map((d) => d.id));
    const deletes = snap.docs
      .filter((d) => !newIds.has(d.id))
      .map((d) => ({ type: 'delete' as const, ref: d.ref }));
    const sets = deliveries.map((del) => ({
      type: 'set' as const,
      ref: doc(db, DELIVERIES_COLLECTION, del.id),
      data: stripUndefined(del),
    }));
    for (const chunk of chunkArray([...deletes, ...sets], 400)) {
      const batch = writeBatch(db);
      chunk.forEach((op) => {
        if (op.type === 'delete') batch.delete(op.ref);
        else batch.set(op.ref, op.data);
      });
      await batch.commit();
    }
  } catch (err) {
    console.warn('Batch replace deliveries warning:', err);
  }
  return deliveries;
}

export async function clearAllDeliveries(): Promise<void> {
  setLocalCachedDeliveries([]);
  if (isNavigatorOffline()) return;
  try {
    const colRef = collection(db, DELIVERIES_COLLECTION);
    const snap = await getDocs(colRef);
    if (!snap.empty) {
      for (const docsChunk of chunkArray(snap.docs, 400)) {
        const batch = writeBatch(db);
        docsChunk.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
  } catch (err) {
    console.warn('Clear deliveries warning:', err);
  }
}
