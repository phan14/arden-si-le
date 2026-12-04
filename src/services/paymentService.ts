import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
  getDocFromServer,
  writeBatch,
} from 'firebase/firestore';
import { db, testConnection } from '../firebase';
import { commitFinancialMutation, FinancialWrite } from './financialTransaction';
import {
  CustomerAdvance,
  DeliveryRecord,
  Order,
  PaymentAllocation,
  PaymentAllocationMode,
  PaymentMethod,
  PaymentStatus,
  PaymentTransaction,
  SalesReturnRecord,
  UserRole,
  ValueAdjustmentRecord,
} from '../types/order';
import { chunkArray, recalculateOrder } from '../utils/orderCalculations';
import { stripUndefined } from '../utils/firestoreSanitize';
import {
  getLocalCachedOrders,
  setLocalCachedOrders,
  upsertOrdersToFirestore,
  enqueueOfflineSync,
  getOfflineSyncQueue,
  isNavigatorOffline,
} from './orderService';
import {
  getLocalCachedDeliveries,
  setLocalCachedDeliveries,
} from './deliveryService';
import {
  getCollectionCacheSync,
  setCollectionCache,
} from '../utils/localCacheDb';

export const VALUE_ADJUSTMENTS_CACHE_KEY = 'garment_value_adjustments_cache_v1';
const VALUE_ADJUSTMENTS_COLLECTION = 'value_adjustments';

export const SALES_RETURNS_CACHE_KEY = 'garment_sales_returns_cache_v1';
const SALES_RETURNS_COLLECTION = 'sales_returns';

export const PAYMENTS_CACHE_KEY = 'garment_payments_cache_v1';
const PAYMENTS_BOOTSTRAPPED_KEY = 'garment_payments_bootstrapped_v1';
const PAYMENTS_COLLECTION = 'payments';


export const ALLOCATIONS_CACHE_KEY = 'garment_payment_allocations_cache_v1';
const ALLOCATIONS_COLLECTION = 'payment_allocations';

export const ADVANCES_CACHE_KEY = 'garment_customer_advances_cache_v1';
const ADVANCES_COLLECTION = 'customer_advances';

async function assertOnlineForFinancialMutation(action: string) {
  if (isNavigatorOffline() || !(await testConnection())) {
    throw new Error(
      `Không thể ${action} khi đang offline. Vui lòng kết nối mạng và làm mới dữ liệu trước khi thao tác để tránh lệch công nợ.`
    );
  }
}

async function refreshFinancialCaches(): Promise<void> {
  const names = ['orders', 'deliveries', PAYMENTS_COLLECTION, ALLOCATIONS_COLLECTION, ADVANCES_COLLECTION];
  const snapshots = await Promise.all(names.map((name) => getDocs(collection(db, name))));
  const records = snapshots.map((snapshot) => snapshot.docs.map((item) => item.data()));
  setLocalCachedOrders(records[0] as Order[]);
  setLocalCachedDeliveries(records[1] as DeliveryRecord[]);
  setLocalCachedPayments(records[2] as PaymentTransaction[]);
  setLocalCachedPaymentAllocations(records[3] as PaymentAllocation[]);
  setLocalCachedCustomerAdvances(records[4] as CustomerAdvance[]);
}

async function refreshCompletedPayment(key: string): Promise<boolean> {
  const ref = doc(db, 'payment_idempotency', encodeURIComponent(key));
  try {
    const snapshot = await getDocFromServer(ref);
    if (!snapshot.exists()) return false;
    if (snapshot.data().status !== 'completed') {
      throw new Error('Giao dịch cũ chưa hoàn tất. Cần đối soát phiếu thu trước khi thử lại.');
    }
    await refreshFinancialCaches();
    if (!getLocalCachedPayments().some((p) => p.idempotencyKey === key && !p.isReversed)) {
      throw new Error('Khóa đã hoàn tất nhưng phiếu thu không còn hợp lệ. Cần đối soát trước khi thu lại.');
    }
    return true;
  } catch (error: any) {
    if (error?.code === 'permission-denied') {
      throw new Error(`Không có quyền đọc giao dịch tại ${ref.path}. Chưa ghi nhận khoản thu. Kiểm tra quy tắc Firestore đang triển khai.`, { cause: error });
    }
    throw error;
  }
}

async function persistDocSafe(
  collectionName: string,
  docId: string,
  payload: any,
  merge = false
): Promise<void> {
  if (isNavigatorOffline()) {
    enqueueOfflineSync(collectionName, docId, payload, 'set');
    return;
  }
  try {
    await setDoc(doc(db, collectionName, docId), stripUndefined(payload), { merge });
  } catch {
    enqueueOfflineSync(collectionName, docId, payload, 'set');
  }
}

async function deleteDocSafe(collectionName: string, docId: string): Promise<void> {
  if (isNavigatorOffline()) {
    enqueueOfflineSync(collectionName, docId, undefined, 'delete');
    return;
  }
  try {
    await deleteDoc(doc(db, collectionName, docId));
  } catch {
    enqueueOfflineSync(collectionName, docId, undefined, 'delete');
  }
}

// ==========================================
// 1. PAYMENT TRANSACTIONS LEDGER
// ==========================================

export function getLocalCachedPayments(): PaymentTransaction[] {
  try {
    const parsed = getCollectionCacheSync<PaymentTransaction[]>(PAYMENTS_CACHE_KEY);
    if (Array.isArray(parsed)) {
      return [...parsed].sort((a, b) =>
        (b.paidAt || b.createdAt).localeCompare(a.paidAt || a.createdAt)
      );
    }
  } catch (e) {
    console.error('Failed to parse local payments cache', e);
  }
  return [];
}

export function setLocalCachedPayments(payments: PaymentTransaction[]) {
  try {
    const sorted = [...payments].sort((a, b) =>
      (b.paidAt || b.createdAt).localeCompare(a.paidAt || a.createdAt)
    );
    setCollectionCache(PAYMENTS_CACHE_KEY, sorted);
  } catch (e) {
    console.error('Failed to save payments cache', e);
  }
}

export function subscribePayments(
  onUpdated: (payments: PaymentTransaction[]) => void
): () => void {
  let unsubscribe = () => {};
  try {
    const colRef = collection(db, PAYMENTS_COLLECTION);
    unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const pendingDeletes = new Set(
          getOfflineSyncQueue()
            .filter((q) => q.collection === PAYMENTS_COLLECTION && q.operation === 'delete')
            .map((q) => q.docId)
        );
        const cached = getLocalCachedPayments();
        const map = new Map<string, PaymentTransaction>();
        cached.forEach((p) => {
          if (!pendingDeletes.has(p.id)) map.set(p.id, p);
        });

        if (!snapshot.empty) {
          snapshot.forEach((docSnap) => {
            const p = docSnap.data() as PaymentTransaction;
            if (p?.id && !pendingDeletes.has(p.id)) map.set(p.id, p);
          });
        }

        const list = Array.from(map.values()).sort((a, b) =>
          (b.paidAt || b.createdAt).localeCompare(a.paidAt || a.createdAt)
        );
        setLocalCachedPayments(list);
        onUpdated(list);
      },
      (err) => {
        console.warn('Payments Firestore listener error:', err);
        onUpdated(getLocalCachedPayments());
      }
    );
  } catch (err) {
    console.warn('Error starting payments listener:', err);
    onUpdated(getLocalCachedPayments());
  }
  return () => unsubscribe();
}

// ==========================================
// 2. PAYMENT ALLOCATIONS LEDGER
// ==========================================

export function getLocalCachedPaymentAllocations(): PaymentAllocation[] {
  try {
    const parsed = getCollectionCacheSync<PaymentAllocation[]>(ALLOCATIONS_CACHE_KEY);
    if (Array.isArray(parsed)) {
      return [...parsed].sort((a, b) =>
        (b.allocatedAt || b.createdAt).localeCompare(a.allocatedAt || a.createdAt)
      );
    }
  } catch (e) {
    console.error('Failed to parse payment allocations cache', e);
  }
  return [];
}

export function setLocalCachedPaymentAllocations(allocations: PaymentAllocation[]) {
  try {
    const sorted = [...allocations].sort((a, b) =>
      (b.allocatedAt || b.createdAt).localeCompare(a.allocatedAt || a.createdAt)
    );
    setCollectionCache(ALLOCATIONS_CACHE_KEY, sorted);
  } catch (e) {
    console.error('Failed to save payment allocations cache', e);
  }
}

export function subscribePaymentAllocations(
  onUpdated: (allocations: PaymentAllocation[]) => void
): () => void {
  let unsubscribe = () => {};
  try {
    const colRef = collection(db, ALLOCATIONS_COLLECTION);
    unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const pendingDeletes = new Set(
          getOfflineSyncQueue()
            .filter((q) => q.collection === ALLOCATIONS_COLLECTION && q.operation === 'delete')
            .map((q) => q.docId)
        );
        const cached = getLocalCachedPaymentAllocations();
        const map = new Map<string, PaymentAllocation>();
        cached.forEach((a) => {
          if (!pendingDeletes.has(a.id)) map.set(a.id, a);
        });

        if (!snapshot.empty) {
          snapshot.forEach((docSnap) => {
            const a = docSnap.data() as PaymentAllocation;
            if (a?.id && !pendingDeletes.has(a.id)) map.set(a.id, a);
          });
        }

        const list = Array.from(map.values()).sort((a, b) =>
          (b.allocatedAt || b.createdAt).localeCompare(a.allocatedAt || a.createdAt)
        );
        setLocalCachedPaymentAllocations(list);
        onUpdated(list);
      },
      (err) => {
        console.warn('Allocations Firestore listener error:', err);
        onUpdated(getLocalCachedPaymentAllocations());
      }
    );
  } catch (err) {
    console.warn('Error starting allocations listener:', err);
    onUpdated(getLocalCachedPaymentAllocations());
  }
  return () => unsubscribe();
}

// ==========================================
// 3. CUSTOMER ADVANCES / OVERPAYMENTS LEDGER
// ==========================================

export function getLocalCachedCustomerAdvances(): CustomerAdvance[] {
  try {
    const parsed = getCollectionCacheSync<CustomerAdvance[]>(ADVANCES_CACHE_KEY);
    if (Array.isArray(parsed)) {
      return [...parsed].sort((a, b) =>
        (b.receivedAt || b.createdAt).localeCompare(a.receivedAt || a.createdAt)
      );
    }
  } catch (e) {
    console.error('Failed to parse customer advances cache', e);
  }
  return [];
}

export function setLocalCachedCustomerAdvances(advances: CustomerAdvance[]) {
  try {
    const sorted = [...advances].sort((a, b) =>
      (b.receivedAt || b.createdAt).localeCompare(a.receivedAt || a.createdAt)
    );
    setCollectionCache(ADVANCES_CACHE_KEY, sorted);
  } catch (e) {
    console.error('Failed to save customer advances cache', e);
  }
}

export function subscribeCustomerAdvances(
  onUpdated: (advances: CustomerAdvance[]) => void
): () => void {
  let unsubscribe = () => {};
  try {
    const colRef = collection(db, ADVANCES_COLLECTION);
    unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const pendingDeletes = new Set(
          getOfflineSyncQueue()
            .filter((q) => q.collection === ADVANCES_COLLECTION && q.operation === 'delete')
            .map((q) => q.docId)
        );
        const cached = getLocalCachedCustomerAdvances();
        const map = new Map<string, CustomerAdvance>();
        cached.forEach((a) => {
          if (!pendingDeletes.has(a.id)) map.set(a.id, a);
        });

        if (!snapshot.empty) {
          snapshot.forEach((docSnap) => {
            const a = docSnap.data() as CustomerAdvance;
            if (a?.id && !pendingDeletes.has(a.id)) map.set(a.id, a);
          });
        }

        const list = Array.from(map.values()).sort((a, b) =>
          (b.receivedAt || b.createdAt).localeCompare(a.receivedAt || a.createdAt)
        );
        setLocalCachedCustomerAdvances(list);
        onUpdated(list);
      },
      (err) => {
        console.warn('Advances Firestore listener error:', err);
        onUpdated(getLocalCachedCustomerAdvances());
      }
    );
  } catch (err) {
    console.warn('Error starting advances listener:', err);
    onUpdated(getLocalCachedCustomerAdvances());
  }
  return () => unsubscribe();
}

// ==========================================
// 4. FIFO & ALLOCATION BUSINESS LOGIC (ARDEN 10 RULES)
// ==========================================

export interface FifoDeliverySuggestion {
  deliveryId: string;
  deliveryNumber: string;
  orderIds: string[];
  deliveryDate: string;
  remainingBefore: number;
  allocatedAmount: number;
  remainingAfter: number;
}

export function computeFifoDeliveryAllocations(
  receivedAmount: number,
  unpaidDeliveries: DeliveryRecord[]
): {
  suggestions: FifoDeliverySuggestion[];
  totalAllocated: number;
  unallocatedAmount: number;
} {
  const cleanReceived = Math.max(0, Math.round(Number(receivedAmount) || 0));
  const sortedOldestFirst = [...unpaidDeliveries]
    .filter((d) => !d.isVoided && (d.remainingDebt || 0) > 0)
    .sort((a, b) =>
      (a.deliveryDate || a.deliveredAt || a.createdAt).localeCompare(
        b.deliveryDate || b.deliveredAt || b.createdAt
      )
    );

  let pool = cleanReceived;
  let totalAllocated = 0;

  const suggestions: FifoDeliverySuggestion[] = sortedOldestFirst.map((d) => {
    const debt = Math.max(0, Math.round(d.remainingDebt || 0));
    const alloc = Math.min(pool, debt);
    pool = Math.max(0, pool - alloc);
    totalAllocated += alloc;
    return {
      deliveryId: d.id,
      deliveryNumber: d.deliveryNumber,
      orderIds: d.orderIds,
      deliveryDate: d.deliveryDate,
      remainingBefore: debt,
      allocatedAmount: alloc,
      remainingAfter: Math.max(0, debt - alloc),
    };
  });

  return {
    suggestions,
    totalAllocated,
    unallocatedAmount: Math.max(0, cleanReceived - totalAllocated),
  };
}

/**
 * Helper to propagate a delivery-level payment amount down to the parent Order(s) in that delivery.
 */
function applyPaymentAmountToDeliveryOrders(
  delivery: DeliveryRecord,
  amountForDelivery: number,
  orderMap: Map<string, Order>,
  paymentMethod: PaymentMethod | undefined,
  paidAt: string,
  now: string
) {
  if (amountForDelivery <= 0) return;

  // Group delivery line value by orderId
  const orderValueMap = new Map<string, number>();
  delivery.items.forEach((it) => {
    orderValueMap.set(it.orderId, (orderValueMap.get(it.orderId) || 0) + (it.lineTotalWithVat || 0));
  });

  const orderEntries = Array.from(orderValueMap.entries());
  if (orderEntries.length === 0 && delivery.orderIds.length > 0) {
    delivery.orderIds.forEach((oid) => orderEntries.push([oid, 1]));
  }
  if (orderEntries.length === 0) return;

  const totalWeight = orderEntries.reduce((s, [, w]) => s + w, 0) || orderEntries.length;
  let remainingToSplit = amountForDelivery;

  orderEntries.forEach(([oid, weight], idx) => {
    const share =
      idx === orderEntries.length - 1
        ? remainingToSplit
        : Math.round((amountForDelivery * weight) / totalWeight);
    remainingToSplit = Math.max(0, remainingToSplit - share);

    const existing = orderMap.get(oid);
    if (!existing || share <= 0) return;

    const prevPaid = Number(existing.paidAmount ?? existing.deposit ?? 0);
    const nextPaid = prevPaid + share;
    const recalced = recalculateOrder({
      ...existing,
      paidAmount: nextPaid,
      deposit: nextPaid,
      paymentMethod: paymentMethod || existing.paymentMethod,
      lastPaidAt: paidAt,
      updatedAt: now,
    }) as Order;
    orderMap.set(oid, recalced);
  });
}

function resolveDeliveryPaymentStatus(paidAmount: number, totalAmount: number): PaymentStatus {
  if (totalAmount > 0 && paidAmount >= totalAmount) return 'Đã thanh toán đủ';
  if (paidAmount > 0) return 'Thanh toán một phần';
  return 'Chưa thanh toán';
}

export interface RecordAllocatedPaymentInput {
  customerCode: string;
  customerName: string;
  customerType: 'Khách Sỉ' | 'Khách Lẻ';
  receivedAmount: number;
  method: PaymentMethod;
  paidAt: string;
  confirmedBy: string;
  role: UserRole;
  note?: string;
  allocationMode: 'FIFO' | 'MANUAL';
  allocations: Array<{ deliveryId: string; allocatedAmount: number }>;
  targetDepositOrderId?: string; // Used when customer prepays/deposits on an undelivered order
  idempotencyKey?: string;
  ordersPool?: Order[];
  deliveriesPool?: DeliveryRecord[];
}

/**
 * ARDEN Core Payment Allocation Engine (Rules 1 - 10):
 * - Validates idempotencyKey to prevent duplicate receipts on double-click/retry
 * - Validates allocation sums <= receivedAmount and each allocation <= delivery.remainingDebt
 * - Creates 1 immutable PaymentTransaction + N immutable PaymentAllocation records
 * - Updates each affected DeliveryRecord's paidAmount, remainingDebt & paymentStatus
 * - Syncs affected Order.paidAmount cleanly
 * - Records any excess / overpayment / pre-delivery deposit as an immutable CustomerAdvance!
 */
export async function recordAllocatedPayment(input: RecordAllocatedPaymentInput): Promise<{
  payment: PaymentTransaction;
  payments: PaymentTransaction[];
  newAllocations: PaymentAllocation[];
  allocations: PaymentAllocation[];
  newAdvance?: CustomerAdvance;
  advances: CustomerAdvance[];
  deliveries: DeliveryRecord[];
  orders: Order[];
  deduplicated?: boolean;
}> {
  await assertOnlineForFinancialMutation('ghi nhận thu tiền');
  const idempotencyKey =
    input.idempotencyKey?.trim() ||
    `PAY-${input.customerCode}-${Math.round(Number(input.receivedAmount) || 0)}-${input.paidAt}-${input.allocationMode}-${input.allocations
      .filter((a) => Number(a.allocatedAmount) > 0)
      .sort((a, b) => a.deliveryId.localeCompare(b.deliveryId))
      .map((a) => `${a.deliveryId}:${Math.round(Number(a.allocatedAmount) || 0)}`)
      .join('|')}`;
  const confirmedOnServer = await refreshCompletedPayment(idempotencyKey);
  const existingPayments = getLocalCachedPayments();
  if (idempotencyKey) {
    const dupTx = existingPayments.find(
      (p) => !p.isReversed && p.idempotencyKey === idempotencyKey
    );
    if (dupTx) {
      if (!confirmedOnServer) throw new Error('Phiếu thu cục bộ chưa có khóa xác nhận trên máy chủ. Cần đối soát trước khi thu lại.');
      return {
        payment: dupTx,
        payments: existingPayments,
        newAllocations: [],
        allocations: getLocalCachedPaymentAllocations(),
        advances: getLocalCachedCustomerAdvances(),
        deliveries: input.deliveriesPool ? [...input.deliveriesPool] : getLocalCachedDeliveries(),
        orders: input.ordersPool ? [...input.ordersPool] : getLocalCachedOrders(),
        deduplicated: true,
      };
    }
  }

  const receivedAmount = Math.round(Number(input.receivedAmount) || 0);
  if (receivedAmount <= 0) {
    throw new Error('Số tiền thực nhận phải lớn hơn 0.');
  }

  const allDeliveries = input.deliveriesPool
    ? [...input.deliveriesPool]
    : getLocalCachedDeliveries();
  const deliveryMap = new Map(allDeliveries.map((d) => [d.id, { ...d }]));

  const allOrders = input.ordersPool ? [...input.ordersPool] : getLocalCachedOrders();
  const orderMap = new Map(allOrders.map((o) => [o.id, { ...o }]));

  // Normalize & validate requested allocations strictly
  const cleanAllocs = input.allocations
    .map((a) => ({
      deliveryId: a.deliveryId,
      allocatedAmount: Math.round(Number(a.allocatedAmount) || 0),
    }))
    .filter((a) => a.allocatedAmount !== 0);

  if (new Set(cleanAllocs.map((a) => a.deliveryId)).size !== cleanAllocs.length) {
    throw new Error('Không được phân bổ trùng một phiếu giao trong cùng khoản thu.');
  }

  let totalAllocated = 0;
  for (const alloc of cleanAllocs) {
    if (alloc.allocatedAmount < 0) {
      throw new Error('Số tiền phân bổ không được âm.');
    }
    const targetDel = deliveryMap.get(alloc.deliveryId);
    if (!targetDel) {
      throw new Error(`Không tìm thấy phiếu giao hàng ${alloc.deliveryId} để phân bổ.`);
    }
    if (targetDel.isVoided || targetDel.customerCode !== input.customerCode) {
      throw new Error('Phiếu giao đã hủy hoặc không thuộc khách hàng đang thu tiền.');
    }
    if (alloc.allocatedAmount > targetDel.remainingDebt) {
      throw new Error(
        `Số tiền phân bổ (${alloc.allocatedAmount.toLocaleString()}đ) vượt quá công nợ còn lại của phiếu ${targetDel.deliveryNumber} (${targetDel.remainingDebt.toLocaleString()}đ).`
      );
    }
    totalAllocated += alloc.allocatedAmount;
  }

  if (totalAllocated > receivedAmount) {
    throw new Error(
      `Tổng tiền phân bổ (${totalAllocated.toLocaleString()}đ) không được vượt quá số tiền thực nhận (${receivedAmount.toLocaleString()}đ).`
    );
  }

  const now = new Date().toISOString();
  const unallocatedAmount = Math.max(0, receivedAmount - totalAllocated);
  const txId = `PAY-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;


  const createdAllocations: PaymentAllocation[] = [];
  const touchedDeliveryIds: string[] = [];
  const touchedOrderIds = new Set<string>();

  for (const alloc of cleanAllocs) {
    const del = deliveryMap.get(alloc.deliveryId)!;
    const debtBefore = Math.max(0, Math.round(del.remainingDebt));
    const nextPaid = del.paidAmount + alloc.allocatedAmount;
    const debtAfter = Math.max(0, del.totalAmount - nextPaid);

    const updatedDel: DeliveryRecord = {
      ...del,
      paidAmount: nextPaid,
      remainingDebt: debtAfter,
      paymentStatus: resolveDeliveryPaymentStatus(nextPaid, del.totalAmount),
      updatedAt: now,
    };
    deliveryMap.set(del.id, updatedDel);
    touchedDeliveryIds.push(del.id);
    del.orderIds.forEach((oid) => touchedOrderIds.add(oid));

    applyPaymentAmountToDeliveryOrders(
      updatedDel,
      alloc.allocatedAmount,
      orderMap,
      input.method,
      input.paidAt,
      now
    );

    const allocRec: PaymentAllocation = {
      id: `ALLOC-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      paymentId: txId,
      customerCode: input.customerCode,
      customerName: input.customerName,
      deliveryId: del.id,
      deliveryNumber: del.deliveryNumber,
      orderId: del.orderIds.join(', '),
      allocatedAmount: alloc.allocatedAmount,
      targetDebtBefore: debtBefore,
      targetDebtAfter: debtAfter,
      allocationMode: input.allocationMode,
      allocatedAt: input.paidAt,
      createdBy: input.confirmedBy.trim() || 'Nhân viên',
      note: input.note?.trim() || undefined,
      createdAt: now,
    };
    createdAllocations.push(allocRec);
  }

  // Handle excess / unallocated / pre-delivery deposit via CustomerAdvance
  let createdAdvance: CustomerAdvance | undefined;
  const existingAdvances = getLocalCachedCustomerAdvances();
  const nextAdvances = [...existingAdvances];

  if (unallocatedAmount > 0) {
    const isOrderDeposit = Boolean(input.targetDepositOrderId && totalAllocated === 0);
    if (input.targetDepositOrderId) {
      touchedOrderIds.add(input.targetDepositOrderId);
      const depOrd = orderMap.get(input.targetDepositOrderId);
      if (depOrd) {
        const prevPaid = Number(depOrd.paidAmount ?? depOrd.deposit ?? 0);
        const nextPaid = prevPaid + unallocatedAmount;
        orderMap.set(
          depOrd.id,
          recalculateOrder({
            ...depOrd,
            paidAmount: nextPaid,
            deposit: nextPaid,
            paymentMethod: input.method,
            lastPaidAt: input.paidAt,
            updatedAt: now,
          }) as Order
        );
      }
    }

    createdAdvance = {
      id: `ADV-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      paymentId: txId,
      customerCode: input.customerCode,
      customerName: input.customerName,
      originalAmount: unallocatedAmount,
      usedAmount: 0,
      remainingAmount: unallocatedAmount,
      sourceType: isOrderDeposit ? 'order_deposit' : 'overpayment',
      orderId: input.targetDepositOrderId,
      status: 'Còn dư',
      receivedAt: input.paidAt,
      note:
        input.note?.trim() ||
        (isOrderDeposit
          ? `Đặt cọc trước cho đơn #${input.targetDepositOrderId}`
          : 'Khách thanh toán dư — lưu vào khoản trả trước để cấn trừ lần sau'),
      createdAt: now,
      updatedAt: now,
    };
    nextAdvances.unshift(createdAdvance);
  }

  const nextDeliveries = allDeliveries.map((d) => deliveryMap.get(d.id) || d);
  const customerRemainingDeliveryDebtAfter = nextDeliveries
    .filter(
      (d) =>
        !d.isVoided &&
        ((input.customerCode && d.customerCode === input.customerCode) ||
          d.customerName.trim().toLowerCase() === input.customerName.trim().toLowerCase())
    )
    .reduce((s, d) => s + (d.remainingDebt || 0), 0);

  const orderIdList = Array.from(touchedOrderIds);
  const tx: PaymentTransaction = {
    id: txId,
    orderId: orderIdList.length > 0 ? orderIdList.join(', ') : 'TRẢ TRƯỚC',
    orderIds: orderIdList,
    deliveryIds: touchedDeliveryIds,
    customerCode: input.customerCode,
    customerName: input.customerName,
    customerType: input.customerType,
    amount: receivedAmount,
    allocatedAmount: totalAllocated,
    unallocatedAmount,
    allocationMode:
      totalAllocated === 0 ? 'ADVANCE' : input.allocationMode,
    remainingDebtAfter: customerRemainingDeliveryDebtAfter,
    method: input.method,
    paidAt: input.paidAt,
    confirmedBy: input.confirmedBy.trim() || 'Nhân viên',
    role: input.role,
    note: input.note?.trim() || undefined,
    kind: totalAllocated === 0 ? 'deposit' : 'payment',
    idempotencyKey,
    createdAt: now,
  };

  const touchedOrdersList = Array.from(touchedOrderIds)
    .map((oid) => orderMap.get(oid)).filter(Boolean) as Order[];
  const writes: FinancialWrite[] = [
    { collection: PAYMENTS_COLLECTION, id: tx.id, data: tx },
    ...createdAllocations.map((data) => ({ collection: ALLOCATIONS_COLLECTION, id: data.id, data })),
    ...touchedDeliveryIds.map((id) => ({ collection: 'deliveries', id, data: deliveryMap.get(id), expected: allDeliveries.find((d) => d.id === id) })),
    ...touchedOrdersList.map((data) => ({ collection: 'orders', id: data.id, data, expected: allOrders.find((o) => o.id === data.id) })),
  ];
  if (createdAdvance) writes.push({ collection: ADVANCES_COLLECTION, id: createdAdvance.id, data: createdAdvance });
  const committed = await commitFinancialMutation(idempotencyKey, tx.id, writes);
  if (committed.deduplicated) {
    await refreshFinancialCaches();
    if (!getLocalCachedPayments().some((p) => p.idempotencyKey === idempotencyKey && !p.isReversed)) {
      throw new Error('Khóa giao dịch đã hoàn tất nhưng không tìm thấy phiếu thu hợp lệ. Cần đối soát trước khi thu lại.');
    }
    return recordAllocatedPayment({ ...input, ordersPool: undefined, deliveriesPool: undefined });
  }
  const nextPayments = [tx, ...getLocalCachedPayments()];
  const nextAllocations = [...createdAllocations, ...getLocalCachedPaymentAllocations()];
  const persistedOrders = allOrders.map((o) => orderMap.get(o.id) || o);
  setLocalCachedPayments(nextPayments);
  setLocalCachedPaymentAllocations(nextAllocations);
  setLocalCachedCustomerAdvances(nextAdvances);
  setLocalCachedDeliveries(nextDeliveries);
  setLocalCachedOrders(persistedOrders);

  return {
    payment: tx,
    payments: nextPayments,
    newAllocations: createdAllocations,
    allocations: nextAllocations,
    newAdvance: createdAdvance,
    advances: nextAdvances,
    deliveries: nextDeliveries,
    orders: persistedOrders,
  };
}

/**
 * Applies an existing CustomerAdvance credit balance onto unpaid DeliveryRecords (ADVANCE_OFFSET).
 */
export async function applyCustomerAdvanceToDeliveries(input: {
  advanceId: string;
  allocations: Array<{ deliveryId: string; allocatedAmount: number }>;
  appliedAt: string;
  confirmedBy: string;
  note?: string;
  ordersPool?: Order[];
  deliveriesPool?: DeliveryRecord[];
  advancesPool?: CustomerAdvance[];
}): Promise<{
  advance: CustomerAdvance;
  advances: CustomerAdvance[];
  newAllocations: PaymentAllocation[];
  allocations: PaymentAllocation[];
  deliveries: DeliveryRecord[];
  orders: Order[];
}> {
  await assertOnlineForFinancialMutation('cấn trừ tiền trả trước');
  const allAdvances = input.advancesPool
    ? [...input.advancesPool]
    : getLocalCachedCustomerAdvances();
  const targetAdvance = allAdvances.find((a) => a.id === input.advanceId);
  if (!targetAdvance) {
    throw new Error('Không tìm thấy khoản tiền trả trước để cấn trừ.');
  }

  const cleanAllocs = input.allocations
    .map((a) => ({
      deliveryId: a.deliveryId,
      allocatedAmount: Math.round(Number(a.allocatedAmount) || 0),
    }))
    .filter((a) => a.allocatedAmount > 0);

  if (cleanAllocs.length === 0) {
    throw new Error('Vui lòng chọn ít nhất 1 đợt giao hàng với số tiền cấn trừ > 0.');
  }

  const allDeliveries = input.deliveriesPool
    ? [...input.deliveriesPool]
    : getLocalCachedDeliveries();
  const deliveryMap = new Map(allDeliveries.map((d) => [d.id, { ...d }]));
  const allOrders = input.ordersPool ? [...input.ordersPool] : getLocalCachedOrders();
  const orderMap = new Map(allOrders.map((o) => [o.id, { ...o }]));

  let totalToApply = 0;
  for (const alloc of cleanAllocs) {
    const del = deliveryMap.get(alloc.deliveryId);
    if (!del) throw new Error(`Không tìm thấy phiếu giao ${alloc.deliveryId}.`);
    if (alloc.allocatedAmount > del.remainingDebt) {
      throw new Error(
        `Số tiền cấn trừ vượt quá nợ còn lại của phiếu ${del.deliveryNumber}.`
      );
    }
    totalToApply += alloc.allocatedAmount;
  }

  if (totalToApply > targetAdvance.remainingAmount) {
    throw new Error(
      `Số tiền cấn trừ (${totalToApply.toLocaleString()}đ) vượt quá số dư trả trước còn lại (${targetAdvance.remainingAmount.toLocaleString()}đ).`
    );
  }

  const now = new Date().toISOString();
  const newAllocations: PaymentAllocation[] = [];
  const touchedDeliveryIds: string[] = [];

  for (const alloc of cleanAllocs) {
    const del = deliveryMap.get(alloc.deliveryId)!;
    const debtBefore = del.remainingDebt;
    const nextPaid = del.paidAmount + alloc.allocatedAmount;
    const debtAfter = Math.max(0, del.totalAmount - nextPaid);

    const updatedDel: DeliveryRecord = {
      ...del,
      paidAmount: nextPaid,
      remainingDebt: debtAfter,
      paymentStatus: resolveDeliveryPaymentStatus(nextPaid, del.totalAmount),
      updatedAt: now,
    };
    deliveryMap.set(del.id, updatedDel);
    touchedDeliveryIds.push(del.id);

    // Sync Order.paidAmount without double counting pre-recorded order deposits
    const alreadyCountedOnTargetOrder =
      targetAdvance.sourceType === 'order_deposit' &&
      targetAdvance.orderId &&
      del.orderIds.includes(targetAdvance.orderId);

    if (!alreadyCountedOnTargetOrder) {
      if (targetAdvance.sourceType === 'order_deposit' && targetAdvance.orderId) {
        // Transfer credit from source undelivered order to delivered order
        const srcOrd = orderMap.get(targetAdvance.orderId);
        if (srcOrd) {
          const reducedPaid = Math.max(
            0,
            Number(srcOrd.paidAmount ?? srcOrd.deposit ?? 0) - alloc.allocatedAmount
          );
          orderMap.set(
            srcOrd.id,
            recalculateOrder({
              ...srcOrd,
              paidAmount: reducedPaid,
              deposit: reducedPaid,
              updatedAt: now,
            }) as Order
          );
        }
      }
      applyPaymentAmountToDeliveryOrders(
        updatedDel,
        alloc.allocatedAmount,
        orderMap,
        undefined,
        input.appliedAt,
        now
      );
    }

    newAllocations.push({
      id: `ALLOC-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      paymentId: targetAdvance.paymentId,
      customerCode: targetAdvance.customerCode,
      customerName: targetAdvance.customerName,
      deliveryId: del.id,
      deliveryNumber: del.deliveryNumber,
      orderId: del.orderIds.join(', '),
      allocatedAmount: alloc.allocatedAmount,
      targetDebtBefore: debtBefore,
      targetDebtAfter: debtAfter,
      allocationMode: 'ADVANCE_OFFSET',
      allocatedAt: input.appliedAt,
      createdBy: input.confirmedBy.trim() || 'Nhân viên',
      note:
        input.note?.trim() ||
        `Cấn trừ từ khoản trả trước ${targetAdvance.id} (${targetAdvance.paymentId})`,
      createdAt: now,
    });
  }

  const nextUsed = targetAdvance.usedAmount + totalToApply;
  const nextRemaining = Math.max(0, targetAdvance.originalAmount - nextUsed);
  const updatedAdvance: CustomerAdvance = {
    ...targetAdvance,
    usedAmount: nextUsed,
    remainingAmount: nextRemaining,
    status: nextRemaining === 0 ? 'Đã cấn trừ hết' : 'Còn dư',
    updatedAt: now,
  };

  const nextAdvances = allAdvances.map((a) =>
    a.id === updatedAdvance.id ? updatedAdvance : a
  );
  setLocalCachedCustomerAdvances(nextAdvances);
  await persistDocSafe(ADVANCES_COLLECTION, updatedAdvance.id, updatedAdvance, true);

  const nextAllocations = [...newAllocations, ...getLocalCachedPaymentAllocations()];
  setLocalCachedPaymentAllocations(nextAllocations);
  for (const a of newAllocations) {
    await persistDocSafe(ALLOCATIONS_COLLECTION, a.id, a);
  }

  const nextDeliveries = allDeliveries.map((d) => deliveryMap.get(d.id) || d);
  setLocalCachedDeliveries(nextDeliveries);
  for (const did of touchedDeliveryIds) {
    const d = deliveryMap.get(did);
    if (d) {
      await persistDocSafe('deliveries', d.id, d, true);
    }
  }

  const touchedOrdIds = new Set<string>();
  if (targetAdvance.orderId) touchedOrdIds.add(targetAdvance.orderId);
  touchedDeliveryIds.forEach((did) => {
    deliveryMap.get(did)?.orderIds.forEach((oid) => touchedOrdIds.add(oid));
  });
  const touchedOrdersList = Array.from(touchedOrdIds)
    .map((oid) => orderMap.get(oid))
    .filter(Boolean) as Order[];

  const mergedOrders = allOrders.map((o) => orderMap.get(o.id) || o);
  const persistedOrders = await upsertOrdersToFirestore(touchedOrdersList, mergedOrders);

  return {
    advance: updatedAdvance,
    advances: nextAdvances,
    newAllocations,
    allocations: nextAllocations,
    deliveries: nextDeliveries,
    orders: persistedOrders,
  };
}

// ==========================================
// 5. LEGACY / SINGLE-ORDER COMPATIBLE HELPERS
// ==========================================

export function bootstrapLegacyPaymentsIfNeeded(orders: Order[]): PaymentTransaction[] {
  const existing = getLocalCachedPayments();
  const alreadyBootstrapped = localStorage.getItem(PAYMENTS_BOOTSTRAPPED_KEY) === 'true';
  if (alreadyBootstrapped || existing.length > 0) return existing;

  const created: PaymentTransaction[] = [];
  orders.forEach((o) => {
    const paid = Number(o.paidAmount ?? o.deposit ?? 0);
    if (paid > 0 && o.inputStatus !== 'Đã hủy') {
      const txId = `PAY-LEGACY-${o.id}`;
      created.push({
        id: txId,
        orderId: o.id,
        orderIds: [o.id],
        customerCode: o.customerCode,
        customerName: o.customerName,
        customerType: o.customerType === 'Khách Lẻ' ? 'Khách Lẻ' : 'Khách Sỉ',
        amount: Math.round(paid),
        allocatedAmount: Math.round(paid),
        unallocatedAmount: 0,
        orderTotalSnapshot: o.totalWithVat,
        remainingDebtAfter: o.remainingDebt,
        method: o.paymentMethod || 'Chuyển khoản',
        paidAt: o.lastPaidAt || `${o.orderDate || new Date().toISOString().slice(0, 10)}T09:00:00`,
        confirmedBy: 'Hệ thống (Dữ liệu đầu kỳ)',
        role: 'ADMIN',
        note: 'Ghi nhận tiền đã thu trước khi bật sổ chi tiết thanh toán',
        kind: paid < (o.totalWithVat || 0) ? 'deposit' : 'payment',
        createdAt: new Date().toISOString(),
      });
    }
  });

  localStorage.setItem(PAYMENTS_BOOTSTRAPPED_KEY, 'true');
  if (created.length > 0) {
    setLocalCachedPayments(created);
    (async () => {
      try {
        const batch = writeBatch(db);
        created.forEach((p) => {
          batch.set(doc(db, PAYMENTS_COLLECTION, p.id), stripUndefined(p));
        });
        await batch.commit();
      } catch (err) {
        console.warn('Bootstrap legacy payments Firestore sync warning:', err);
      }
    })();
  }
  return created;
}

export interface RecordPaymentInput {
  order: Order;
  amount: number;
  method: PaymentMethod;
  paidAt: string;
  confirmedBy: string;
  role: UserRole;
  note?: string;
  kind?: 'payment' | 'deposit' | 'adjustment';
  idempotencyKey?: string;
}

export async function recordOrderPayment(input: RecordPaymentInput): Promise<{
  payments: PaymentTransaction[];
  updatedOrder: Order;
  orders: Order[];
  allocations: PaymentAllocation[];
  advances: CustomerAdvance[];
  deliveries: DeliveryRecord[];
  deduplicated?: boolean;
}> {
  await assertOnlineForFinancialMutation('ghi nhận thu tiền');
  const { order, method, paidAt, confirmedBy, role, note } = input;
  const idempotencyKey =
    input.idempotencyKey?.trim() ||
    `PAY-${order.id}-${Math.round(Number(input.amount) || 0)}-${paidAt}-${method}`;
  const confirmedOnServer = await refreshCompletedPayment(idempotencyKey);
  if (idempotencyKey) {
    const existingPayments = getLocalCachedPayments();
    const dup = existingPayments.find((p) => !p.isReversed && p.idempotencyKey === idempotencyKey);
    if (dup) {
      if (!confirmedOnServer) throw new Error('Phiếu thu cục bộ chưa có khóa xác nhận trên máy chủ. Cần đối soát trước khi thu lại.');
      return {
        payments: existingPayments,
        updatedOrder: getLocalCachedOrders().find((o) => o.id === order.id) || order,
        orders: getLocalCachedOrders(),
        allocations: getLocalCachedPaymentAllocations(),
        advances: getLocalCachedCustomerAdvances(),
        deliveries: getLocalCachedDeliveries(),
        deduplicated: true,
      };
    }
  }
  const cleanAmount = Math.max(0, Math.round(Number(input.amount) || 0));
  if (cleanAmount <= 0) {
    throw new Error('Số tiền thanh toán phải lớn hơn 0.');
  }

  // Check if this order has unpaid active DeliveryRecords; if yes, allocate FIFO across them!
  const allDeliveries = getLocalCachedDeliveries();
  const orderUnpaidDeliveries = allDeliveries.filter(
    (d) => !d.isVoided && d.orderIds.includes(order.id) && d.remainingDebt > 0
  );

  if (orderUnpaidDeliveries.length > 0) {
    const fifo = computeFifoDeliveryAllocations(cleanAmount, orderUnpaidDeliveries);
    const res = await recordAllocatedPayment({
      customerCode: order.customerCode,
      customerName: order.customerName,
      customerType: order.customerType === 'Khách Lẻ' ? 'Khách Lẻ' : 'Khách Sỉ',
      receivedAmount: cleanAmount,
      method,
      paidAt,
      confirmedBy,
      role,
      note,
      allocationMode: 'FIFO',
      idempotencyKey,
      allocations: fifo.suggestions
        .filter((s) => s.allocatedAmount > 0)
        .map((s) => ({ deliveryId: s.deliveryId, allocatedAmount: s.allocatedAmount })),
    });
    const updatedOrder = res.orders.find((o) => o.id === order.id) || order;
    return {
      payments: res.payments,
      updatedOrder,
      orders: res.orders,
      allocations: res.allocations,
      advances: res.advances,
      deliveries: res.deliveries,
    };
  }

  // No delivered receivables yet -> record order deposit / prepayment as CustomerAdvance + PaymentTransaction
  const prevPaid = Number(order.paidAmount ?? order.deposit ?? 0);
  const newPaidTotal = prevPaid + cleanAmount;
  const updatedOrder = recalculateOrder({
    ...order,
    paidAmount: newPaidTotal,
    deposit: newPaidTotal,
    paymentMethod: method,
    lastPaidAt: paidAt,
    updatedAt: new Date().toISOString(),
  }) as Order;

  const now = new Date().toISOString();
  const txId = `PAY-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  const isPreDelivery = (updatedOrder.deliveredQty || 0) <= 0;

  const tx: PaymentTransaction = {
    id: txId,
    orderId: order.id,
    orderIds: [order.id],
    customerCode: order.customerCode,
    customerName: order.customerName,
    customerType: order.customerType === 'Khách Lẻ' ? 'Khách Lẻ' : 'Khách Sỉ',
    amount: cleanAmount,
    allocatedAmount: isPreDelivery ? 0 : cleanAmount,
    unallocatedAmount: isPreDelivery ? cleanAmount : 0,
    allocationMode: isPreDelivery ? 'ADVANCE' : 'FIFO',
    orderTotalSnapshot: updatedOrder.estimatedTotalWithVat ?? updatedOrder.totalWithVat,
    remainingDebtAfter: updatedOrder.remainingDebt,
    method,
    paidAt,
    confirmedBy: confirmedBy.trim() || 'Nhân viên',
    role,
    note: note?.trim() || undefined,
    kind: input.kind || (isPreDelivery ? 'deposit' : 'payment'),
    idempotencyKey,
    createdAt: now,
  };

  const nextPayments = [tx, ...getLocalCachedPayments()];


  // Also track pre-delivery deposit in CustomerAdvance so it can be offset once delivered
  let nextAdvances = getLocalCachedCustomerAdvances();
  let createdAdvance: CustomerAdvance | undefined;
  if (isPreDelivery || (updatedOrder.advanceAmount || 0) > 0) {
    const advAmt = isPreDelivery ? cleanAmount : Math.min(cleanAmount, updatedOrder.advanceAmount || 0);
    if (advAmt > 0) {
      const adv: CustomerAdvance = {
        id: `ADV-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        paymentId: txId,
        customerCode: order.customerCode,
        customerName: order.customerName,
        originalAmount: advAmt,
        usedAmount: 0,
        remainingAmount: advAmt,
        sourceType: 'order_deposit',
        orderId: order.id,
        status: 'Còn dư',
        receivedAt: paidAt,
        note: note?.trim() || `Tiền cọc / trả trước cho đơn #${order.id} (chưa giao hàng)`,
        createdAt: now,
        updatedAt: now,
      };
      nextAdvances = [adv, ...nextAdvances];
      createdAdvance = adv;
    }
  }

  const cachedOrders = getLocalCachedOrders();
  const exists = cachedOrders.some((o) => o.id === updatedOrder.id);
  const nextOrdersList = exists
    ? cachedOrders.map((o) => (o.id === updatedOrder.id ? updatedOrder : o))
    : [updatedOrder, ...cachedOrders];
  const writes: FinancialWrite[] = [
    { collection: PAYMENTS_COLLECTION, id: tx.id, data: tx },
    { collection: 'orders', id: updatedOrder.id, data: updatedOrder, expected: order },
  ];
  if (createdAdvance) writes.push({ collection: ADVANCES_COLLECTION, id: createdAdvance.id, data: createdAdvance });
  const committed = await commitFinancialMutation(idempotencyKey, tx.id, writes);
  if (committed.deduplicated) {
    await refreshFinancialCaches();
    if (!getLocalCachedPayments().some((p) => p.idempotencyKey === idempotencyKey && !p.isReversed)) {
      throw new Error('Khóa giao dịch đã hoàn tất nhưng không tìm thấy phiếu thu hợp lệ. Cần đối soát trước khi thu lại.');
    }
    return recordOrderPayment(input);
  }
  const orders = nextOrdersList;
  setLocalCachedPayments(nextPayments);
  setLocalCachedCustomerAdvances(nextAdvances);
  setLocalCachedOrders(orders);
  return {
    payments: nextPayments,
    updatedOrder,
    orders,
    allocations: getLocalCachedPaymentAllocations(),
    advances: nextAdvances,
    deliveries: allDeliveries,
  };
}

export async function recordBatchPayments(
  entries: Array<{
    orderId: string;
    amount: number;
    method: PaymentMethod;
    paidAt: string;
    confirmedBy: string;
    role: UserRole;
    note?: string;
    kind?: 'payment' | 'deposit' | 'adjustment';
    idempotencyKey?: string;
  }>,
  ordersPool?: Order[]
): Promise<{
  payments: PaymentTransaction[];
  orders: Order[];
  allocations: PaymentAllocation[];
  advances: CustomerAdvance[];
  deliveries: DeliveryRecord[];
}> {
  let latestOrders = ordersPool ? [...ordersPool] : getLocalCachedOrders();
  let latestPayments = getLocalCachedPayments();
  let latestAllocations = getLocalCachedPaymentAllocations();
  let latestAdvances = getLocalCachedCustomerAdvances();
  let latestDeliveries = getLocalCachedDeliveries();

  for (const item of entries) {
    const order = latestOrders.find((o) => o.id === item.orderId);
    const cleanAmount = Math.max(0, Math.round(Number(item.amount) || 0));
    if (!order || cleanAmount <= 0) continue;

    const res = await recordOrderPayment({
      order,
      amount: cleanAmount,
      method: item.method,
      paidAt: item.paidAt,
      confirmedBy: item.confirmedBy,
      role: item.role,
      note: item.note,
      kind: item.kind,
      idempotencyKey: item.idempotencyKey,
    });
    latestOrders = res.orders;
    latestPayments = res.payments;
    latestAllocations = res.allocations;
    latestAdvances = res.advances;
    latestDeliveries = res.deliveries;
  }

  return {
    payments: latestPayments,
    orders: latestOrders,
    allocations: latestAllocations,
    advances: latestAdvances,
    deliveries: latestDeliveries,
  };
}

export async function batchReplacePayments(payments: PaymentTransaction[]): Promise<PaymentTransaction[]> {
  setLocalCachedPayments(payments);
  localStorage.setItem(PAYMENTS_BOOTSTRAPPED_KEY, 'true');
  if (isNavigatorOffline()) {
    payments.forEach((p) => enqueueOfflineSync(PAYMENTS_COLLECTION, p.id, p, 'set'));
    return payments;
  }
  try {
    const colRef = collection(db, PAYMENTS_COLLECTION);
    const snap = await getDocs(colRef);
    const newIds = new Set(payments.map((p) => p.id));
    const deletes = snap.docs
      .filter((d) => !newIds.has(d.id))
      .map((d) => ({ type: 'delete' as const, ref: d.ref }));
    const sets = payments.map((p) => ({
      type: 'set' as const,
      ref: doc(db, PAYMENTS_COLLECTION, p.id),
      data: stripUndefined(p),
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
    console.warn('Batch replace payments warning:', err);
  }
  return payments;
}

export async function batchReplacePaymentAllocations(
  allocations: PaymentAllocation[]
): Promise<PaymentAllocation[]> {
  setLocalCachedPaymentAllocations(allocations);
  if (isNavigatorOffline()) {
    allocations.forEach((a) => enqueueOfflineSync(ALLOCATIONS_COLLECTION, a.id, a, 'set'));
    return allocations;
  }
  try {
    const colRef = collection(db, ALLOCATIONS_COLLECTION);
    const snap = await getDocs(colRef);
    const newIds = new Set(allocations.map((a) => a.id));
    const deletes = snap.docs
      .filter((d) => !newIds.has(d.id))
      .map((d) => ({ type: 'delete' as const, ref: d.ref }));
    const sets = allocations.map((a) => ({
      type: 'set' as const,
      ref: doc(db, ALLOCATIONS_COLLECTION, a.id),
      data: stripUndefined(a),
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
    console.warn('Batch replace allocations warning:', err);
  }
  return allocations;
}

export async function batchReplaceCustomerAdvances(
  advances: CustomerAdvance[]
): Promise<CustomerAdvance[]> {
  setLocalCachedCustomerAdvances(advances);
  if (isNavigatorOffline()) {
    advances.forEach((a) => enqueueOfflineSync(ADVANCES_COLLECTION, a.id, a, 'set'));
    return advances;
  }
  try {
    const colRef = collection(db, ADVANCES_COLLECTION);
    const snap = await getDocs(colRef);
    const newIds = new Set(advances.map((a) => a.id));
    const deletes = snap.docs
      .filter((d) => !newIds.has(d.id))
      .map((d) => ({ type: 'delete' as const, ref: d.ref }));
    const sets = advances.map((a) => ({
      type: 'set' as const,
      ref: doc(db, ADVANCES_COLLECTION, a.id),
      data: stripUndefined(a),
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
    console.warn('Batch replace advances warning:', err);
  }
  return advances;
}

export async function clearAllPayments(): Promise<void> {
  const cached = getLocalCachedPayments();
  setLocalCachedPayments([]);
  localStorage.setItem(PAYMENTS_BOOTSTRAPPED_KEY, 'true');
  if (isNavigatorOffline()) {
    cached.forEach((p) => enqueueOfflineSync(PAYMENTS_COLLECTION, p.id, undefined, 'delete'));
    return;
  }
  try {
    const colRef = collection(db, PAYMENTS_COLLECTION);
    const snap = await getDocs(colRef);
    for (const chunk of chunkArray(snap.docs, 400)) {
      const batch = writeBatch(db);
      chunk.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    console.warn('Clear payments warning:', err);
  }
}

export async function clearAllPaymentAllocations(): Promise<void> {
  const cached = getLocalCachedPaymentAllocations();
  setLocalCachedPaymentAllocations([]);
  if (isNavigatorOffline()) {
    cached.forEach((a) => enqueueOfflineSync(ALLOCATIONS_COLLECTION, a.id, undefined, 'delete'));
    return;
  }
  try {
    const colRef = collection(db, ALLOCATIONS_COLLECTION);
    const snap = await getDocs(colRef);
    for (const chunk of chunkArray(snap.docs, 400)) {
      const batch = writeBatch(db);
      chunk.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    console.warn('Clear allocations warning:', err);
  }
}

export async function clearAllCustomerAdvances(): Promise<void> {
  const cached = getLocalCachedCustomerAdvances();
  setLocalCachedCustomerAdvances([]);
  if (isNavigatorOffline()) {
    cached.forEach((a) => enqueueOfflineSync(ADVANCES_COLLECTION, a.id, undefined, 'delete'));
    return;
  }
  try {
    const colRef = collection(db, ADVANCES_COLLECTION);
    const snap = await getDocs(colRef);
    for (const chunk of chunkArray(snap.docs, 400)) {
      const batch = writeBatch(db);
      chunk.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    console.warn('Clear advances warning:', err);
  }
}

export async function deletePaymentTransaction(txId: string): Promise<PaymentTransaction[]> {
  const current = getLocalCachedPayments();
  const next = current.filter((p) => p.id !== txId);
  setLocalCachedPayments(next);
  await deleteDocSafe(PAYMENTS_COLLECTION, txId);
  return next;
}

// ==========================================
// 6. SALES RETURNS, PAYMENT REVERSAL & SAFE ORDER CANCELLATION
// ==========================================

export function getLocalCachedSalesReturns(): SalesReturnRecord[] {
  try {
    const parsed = getCollectionCacheSync<SalesReturnRecord[]>(SALES_RETURNS_CACHE_KEY);
    if (Array.isArray(parsed)) {
      return [...parsed].sort((a, b) =>
        (b.returnedAt || b.createdAt).localeCompare(a.returnedAt || a.createdAt)
      );
    }
  } catch {}
  return [];
}

export function setLocalCachedSalesReturns(returnsList: SalesReturnRecord[]) {
  try {
    const sorted = [...returnsList].sort((a, b) =>
      (b.returnedAt || b.createdAt).localeCompare(a.returnedAt || a.createdAt)
    );
    setCollectionCache(SALES_RETURNS_CACHE_KEY, sorted);
  } catch {}
}

export function subscribeSalesReturns(
  onUpdated: (returnsList: SalesReturnRecord[]) => void
): () => void {
  let unsubscribe = () => {};
  try {
    const colRef = collection(db, SALES_RETURNS_COLLECTION);
    unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const pendingDeletes = new Set(
          getOfflineSyncQueue()
            .filter((q) => q.collection === SALES_RETURNS_COLLECTION && q.operation === 'delete')
            .map((q) => q.docId)
        );
        const cached = getLocalCachedSalesReturns();
        const map = new Map<string, SalesReturnRecord>();
        cached.forEach((r) => {
          if (!pendingDeletes.has(r.id)) map.set(r.id, r);
        });
        if (!snapshot.empty) {
          snapshot.forEach((docSnap) => {
            const r = docSnap.data() as SalesReturnRecord;
            if (r?.id && !pendingDeletes.has(r.id)) map.set(r.id, r);
          });
        }
        const list = Array.from(map.values()).sort((a, b) =>
          (b.returnedAt || b.createdAt).localeCompare(a.returnedAt || a.createdAt)
        );
        setLocalCachedSalesReturns(list);
        onUpdated(list);
      },
      (err) => {
        console.warn('SalesReturns Firestore listener error:', err);
        onUpdated(getLocalCachedSalesReturns());
      }
    );
  } catch {
    onUpdated(getLocalCachedSalesReturns());
  }
  return () => unsubscribe();
}

export async function batchReplaceSalesReturns(
  returnsList: SalesReturnRecord[]
): Promise<SalesReturnRecord[]> {
  setLocalCachedSalesReturns(returnsList);
  if (isNavigatorOffline()) {
    returnsList.forEach((r) => enqueueOfflineSync(SALES_RETURNS_COLLECTION, r.id, r, 'set'));
    return returnsList;
  }
  try {
    const colRef = collection(db, SALES_RETURNS_COLLECTION);
    const snap = await getDocs(colRef);
    const newIds = new Set(returnsList.map((r) => r.id));
    const deletes = snap.docs
      .filter((d) => !newIds.has(d.id))
      .map((d) => ({ type: 'delete' as const, ref: d.ref }));
    const sets = returnsList.map((r) => ({
      type: 'set' as const,
      ref: doc(db, SALES_RETURNS_COLLECTION, r.id),
      data: stripUndefined(r),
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
    console.warn('Batch replace sales returns warning:', err);
  }
  return returnsList;
}

export async function clearAllSalesReturns(): Promise<void> {
  const cached = getLocalCachedSalesReturns();
  setLocalCachedSalesReturns([]);
  if (isNavigatorOffline()) {
    cached.forEach((r) => enqueueOfflineSync(SALES_RETURNS_COLLECTION, r.id, undefined, 'delete'));
    return;
  }
  try {
    const colRef = collection(db, SALES_RETURNS_COLLECTION);
    const snap = await getDocs(colRef);
    for (const chunk of chunkArray(snap.docs, 400)) {
      const batch = writeBatch(db);
      chunk.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    console.warn('Clear sales returns warning:', err);
  }
}

/**
 * Reverses / adjusts a mistakenly recorded PaymentTransaction safely:
 * - Blocks if CustomerAdvance generated by this payment has already been used
 * - Restores DeliveryRecord.paidAmount & remainingDebt + Order.paidAmount proportionally
 *   (and absorbs any shortfall caused by subsequent returns/adjustments via unused customer surplus advances)
 * - Keeps Order.remainingDebt and DeliveryRecord.remainingDebt 100% synchronized (discrepancy === 0)
 * - Marks original tx as reversed & appends immutable adjustment audit entry
 */
export async function reversePaymentTransaction(input: {
  paymentId: string;
  reversedBy: string;
  role: UserRole;
  reason: string;
}): Promise<{
  payments: PaymentTransaction[];
  allocations: PaymentAllocation[];
  advances: CustomerAdvance[];
  deliveries: DeliveryRecord[];
  orders: Order[];
}> {
  await assertOnlineForFinancialMutation('hủy giao dịch thu tiền');
  const payments = getLocalCachedPayments();
  const targetTx = payments.find((p) => p.id === input.paymentId);
  if (!targetTx) throw new Error('Không tìm thấy giao dịch thanh toán cần điều chỉnh.');
  if (targetTx.isReversed) throw new Error('Giao dịch này đã được hủy / điều chỉnh trước đó.');
  if (targetTx.kind === 'adjustment') {
    throw new Error('Không thể hủy ngược lại một bút toán điều chỉnh.');
  }

  let workingAdvances = getLocalCachedCustomerAdvances().map((a) => ({ ...a }));
  const linkedAdvances = workingAdvances.filter((a) => a.paymentId === targetTx.id);
  const usedAdvance = linkedAdvances.find((a) => (a.usedAmount || 0) > 0);
  if (usedAdvance) {
    throw new Error(
      `Khoản trả trước ${usedAdvance.id} từ giao dịch này đã được cấn trừ ${usedAdvance.usedAmount.toLocaleString('vi-VN')}đ vào phiếu giao. Không thể hủy trực tiếp!`
    );
  }

  const now = new Date().toISOString();
  const allAllocations = getLocalCachedPaymentAllocations();
  const txAllocs = allAllocations.filter(
    (a) => a.paymentId === targetTx.id && a.allocationMode !== 'ADVANCE_OFFSET'
  );
  const allDeliveries = getLocalCachedDeliveries();
  const deliveryMap = new Map(allDeliveries.map((d) => [d.id, { ...d }]));
  const allOrders = getLocalCachedOrders();
  const orderMap = new Map(allOrders.map((o) => [o.id, { ...o }]));

  // 1. Reverse delivery allocations & subtract actual reversible amount proportionally from Order
  const touchedDeliveryIds = new Set<string>();
  const touchedOrderIds = new Set<string>();
  let totalShortfallFromPriorReturns = 0;

  for (const alloc of txAllocs) {
    if (alloc.deliveryId) {
      const del = deliveryMap.get(alloc.deliveryId);
      if (del) {
        const currentDelPaid = del.paidAmount || 0;
        const actualFromDel = Math.min(currentDelPaid, alloc.allocatedAmount);
        const shortfall = Math.max(0, alloc.allocatedAmount - actualFromDel);
        totalShortfallFromPriorReturns += shortfall;

        const nextPaid = Math.max(0, currentDelPaid - actualFromDel);
        const nextDebt = del.isVoided ? 0 : Math.max(0, del.totalAmount - nextPaid);
        const updatedDel: DeliveryRecord = {
          ...del,
          paidAmount: nextPaid,
          remainingDebt: nextDebt,
          paymentStatus: resolveDeliveryPaymentStatus(nextPaid, del.totalAmount),
          updatedAt: now,
        };
        deliveryMap.set(del.id, updatedDel);
        touchedDeliveryIds.add(del.id);

        // Deduct actualFromDel proportionally from delivery orders so Order & Delivery stay 100% synced
        if (actualFromDel > 0) {
          const orderValueMap = new Map<string, number>();
          del.items.forEach((it) => {
            orderValueMap.set(it.orderId, (orderValueMap.get(it.orderId) || 0) + (it.lineTotalWithVat || 0));
          });
          const entries = Array.from(orderValueMap.entries());
          if (entries.length === 0 && del.orderIds.length > 0) {
            del.orderIds.forEach((oid) => entries.push([oid, 1]));
          }
          const totalW = entries.reduce((s, [, w]) => s + w, 0) || entries.length || 1;
          let rem = actualFromDel;
          entries.forEach(([oid, w], idx) => {
            const share = idx === entries.length - 1 ? rem : Math.round((actualFromDel * w) / totalW);
            rem = Math.max(0, rem - share);
            const ord = orderMap.get(oid);
            if (ord && share > 0) {
              const nextOrdPaid = Math.max(0, Number(ord.paidAmount ?? ord.deposit ?? 0) - share);
              const prevHistory = Array.isArray(ord.changeHistory) ? ord.changeHistory : [];
              orderMap.set(
                oid,
                recalculateOrder({
                  ...ord,
                  paidAmount: nextOrdPaid,
                  deposit: nextOrdPaid,
                  changeHistory: [
                    {
                      id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
                      at: now,
                      action: 'Hủy / hoàn tác giao dịch thu tiền',
                      field: 'paidAmount',
                      oldValue: `${Number(ord.paidAmount ?? ord.deposit ?? 0).toLocaleString('vi-VN')}đ`,
                      newValue: `${nextOrdPaid.toLocaleString('vi-VN')}đ`,
                      note: `Hoàn tác GD ${targetTx.id}: ${input.reason}`,
                    },
                    ...prevHistory,
                  ],
                  updatedAt: now,
                }) as Order
              );
              touchedOrderIds.add(oid);
            }
          });
        }
      }
    }
  }

  // Reconcile any shortfall caused by subsequent returns / value reductions on this delivery
  // against unused surplus CustomerAdvances (e.g., ADV-RET-*, ADV-ADJ-*, overpayment) for the same customer.
  const modifiedAdvancesToPersist: CustomerAdvance[] = [];
  if (totalShortfallFromPriorReturns > 0) {
    const custCodeNorm = (targetTx.customerCode || '').trim().toUpperCase();
    const custNameNorm = (targetTx.customerName || '').trim().toLowerCase();
    const openSurplusAdvances = workingAdvances.filter(
      (a) =>
        a.paymentId !== targetTx.id &&
        a.status === 'Còn dư' &&
        a.remainingAmount > 0 &&
        (a.sourceType === 'overpayment' || a.paymentId.startsWith('RET-') || a.paymentId.startsWith('ADJ-VAL-')) &&
        ((custCodeNorm && (a.customerCode || '').trim().toUpperCase() === custCodeNorm) ||
          (custNameNorm && (a.customerName || '').trim().toLowerCase() === custNameNorm))
    );
    const totalAvailableSurplus = openSurplusAdvances.reduce((s, a) => s + a.remainingAmount, 0);
    if (totalAvailableSurplus < totalShortfallFromPriorReturns) {
      throw new Error(
        `Phần tiền dư sau trả hàng/điều chỉnh (${totalShortfallFromPriorReturns.toLocaleString('vi-VN')}đ) của giao dịch ${targetTx.id} đã được cấn trừ sang phiếu khác. Không thể hoàn tác trực tiếp!`
      );
    }
    let remShortfall = totalShortfallFromPriorReturns;
    for (const adv of openSurplusAdvances) {
      if (remShortfall <= 0) break;
      const take = Math.min(adv.remainingAmount, remShortfall);
      adv.usedAmount = (adv.usedAmount || 0) + take;
      adv.remainingAmount = Math.max(0, adv.remainingAmount - take);
      adv.status = adv.remainingAmount === 0 ? 'Đã cấn trừ hết' : 'Còn dư';
      adv.note = `${adv.note ? adv.note + ' | ' : ''}[Khấu trừ ${take.toLocaleString('vi-VN')}đ do hủy GD gốc ${targetTx.id}]`;
      adv.updatedAt = now;
      modifiedAdvancesToPersist.push(adv);
      remShortfall -= take;
    }
  }

  // 2. If pre-delivery deposit (unallocated > 0 / no allocations), deduct from target Order(s)
  const unallocatedPortion =
    txAllocs.length === 0 ? targetTx.amount : Math.max(0, targetTx.unallocatedAmount || 0);
  if (unallocatedPortion > 0) {
    const depOrderIds =
      linkedAdvances.map((a) => a.orderId).filter(Boolean) as string[];
    const fallbackIds = depOrderIds.length > 0 ? depOrderIds : targetTx.orderIds || (targetTx.orderId ? [targetTx.orderId] : []);
    if (fallbackIds.length > 0) {
      const targetOrd = orderMap.get(fallbackIds[0]);
      if (targetOrd) {
        const nextOrdPaid = Math.max(0, Number(targetOrd.paidAmount ?? targetOrd.deposit ?? 0) - unallocatedPortion);
        const prevHistory = Array.isArray(targetOrd.changeHistory) ? targetOrd.changeHistory : [];
        orderMap.set(
          targetOrd.id,
          recalculateOrder({
            ...targetOrd,
            paidAmount: nextOrdPaid,
            deposit: nextOrdPaid,
            changeHistory: [
              {
                id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
                at: now,
                action: 'Hủy / hoàn tác tiền cọc',
                field: 'paidAmount',
                oldValue: `${Number(targetOrd.paidAmount ?? targetOrd.deposit ?? 0).toLocaleString('vi-VN')}đ`,
                newValue: `${nextOrdPaid.toLocaleString('vi-VN')}đ`,
                note: `Hoàn tác GD ${targetTx.id}: ${input.reason}`,
              },
              ...prevHistory,
            ],
            updatedAt: now,
          }) as Order
        );
        touchedOrderIds.add(targetOrd.id);
      }
    }
  }

  // 3. Remove unused linked advances & allocations of this payment (both locally and in Firestore)
  const removedAllocIds = allAllocations
    .filter((a) => a.paymentId === targetTx.id && a.allocationMode !== 'ADVANCE_OFFSET')
    .map((a) => a.id);
  const removedAdvanceIds = linkedAdvances.map((a) => a.id);

  const nextAdvances = workingAdvances.filter((a) => a.paymentId !== targetTx.id);
  const nextAllocations = allAllocations.filter(
    (a) => !(a.paymentId === targetTx.id && a.allocationMode !== 'ADVANCE_OFFSET')
  );

  // 4. Mark original tx reversed + append immutable audit adjustment entry
  const adjTx: PaymentTransaction = {
    id: `ADJ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    orderId: targetTx.orderId,
    orderIds: targetTx.orderIds,
    deliveryIds: targetTx.deliveryIds,
    customerCode: targetTx.customerCode,
    customerName: targetTx.customerName,
    customerType: targetTx.customerType,
    amount: -Math.abs(targetTx.amount),
    allocatedAmount: 0,
    unallocatedAmount: 0,
    allocationMode: targetTx.allocationMode,
    method: targetTx.method,
    paidAt: now,
    confirmedBy: input.reversedBy.trim() || 'Nhân viên',
    role: input.role,
    note: `Điều chỉnh hủy GD ${targetTx.id}: ${input.reason.trim() || 'Nhập nhầm số tiền / hoàn trả'}`,
    kind: 'adjustment',
    createdAt: now,
  };

  const nextPayments = [
    adjTx,
    ...payments.map((p) =>
      p.id === targetTx.id
        ? {
            ...p,
            isReversed: true,
            reversedAt: now,
            reversedBy: input.reversedBy,
            reverseReason: input.reason.trim() || 'Hủy điều chỉnh giao dịch',
          }
        : p
    ),
  ];

  setLocalCachedPayments(nextPayments);
  setLocalCachedPaymentAllocations(nextAllocations);
  setLocalCachedCustomerAdvances(nextAdvances);
  const nextDeliveries = allDeliveries.map((d) => deliveryMap.get(d.id) || d);
  setLocalCachedDeliveries(nextDeliveries);

  await persistDocSafe(PAYMENTS_COLLECTION, adjTx.id, adjTx);
  const updatedOrig = nextPayments.find((p) => p.id === targetTx.id);
  if (updatedOrig) {
    await persistDocSafe(PAYMENTS_COLLECTION, updatedOrig.id, updatedOrig, true);
  }
  for (const advId of removedAdvanceIds) {
    await deleteDocSafe(ADVANCES_COLLECTION, advId);
  }
  for (const modAdv of modifiedAdvancesToPersist) {
    await persistDocSafe(ADVANCES_COLLECTION, modAdv.id, modAdv, true);
  }
  for (const allocId of removedAllocIds) {
    await deleteDocSafe(ALLOCATIONS_COLLECTION, allocId);
  }
  for (const did of touchedDeliveryIds) {
    const d = deliveryMap.get(did);
    if (d) {
      await persistDocSafe('deliveries', d.id, d, true);
    }
  }

  const touchedOrdersList = Array.from(touchedOrderIds)
    .map((oid) => orderMap.get(oid))
    .filter(Boolean) as Order[];
  const mergedOrders = allOrders.map((o) => orderMap.get(o.id) || o);
  const persistedOrders = await upsertOrdersToFirestore(touchedOrdersList, mergedOrders);

  return {
    payments: nextPayments,
    allocations: nextAllocations,
    advances: nextAdvances,
    deliveries: nextDeliveries,
    orders: persistedOrders,
  };
}

/**
 * Records a Sales Return (Trả hàng / Hàng lỗi trả lại) on an Order:
 * - Decreases Order.deliveredQty & item deliveredQty cleanly, increments returnedQty
 * - Updates linked DeliveryRecord.items, totalAmount & remainingDebt proportionally & persists to Firestore
 * - If paidAmount exceeds post-return delivered value, moves surplus to CustomerAdvance (credit balance)
 *   so Order.remainingDebt and DeliveryRecord.remainingDebt ALWAYS remain 100% synchronized!
 */
export async function recordSalesReturn(input: {
  orderId: string;
  returnedAt?: string;
  confirmedBy: string;
  role: UserRole;
  reason: string;
  lines: Array<{ orderItemId?: string; returnQty: number }>;
}): Promise<{
  returnRecord: SalesReturnRecord;
  orders: Order[];
  deliveries: DeliveryRecord[];
  advances: CustomerAdvance[];
  payments: PaymentTransaction[];
}> {
  await assertOnlineForFinancialMutation('ghi nhận trả hàng');
  const cleanLines = input.lines
    .map((l) => ({ ...l, returnQty: Math.round(Number(l.returnQty) || 0) }))
    .filter((l) => l.returnQty > 0);
  if (cleanLines.length === 0) {
    throw new Error('Vui lòng nhập số lượng trả lớn hơn 0.');
  }

  const allOrders = getLocalCachedOrders();
  const orderIdx = allOrders.findIndex((o) => o.id === input.orderId);
  if (orderIdx < 0) throw new Error(`Không tìm thấy đơn hàng ${input.orderId}.`);
  const ord = { ...allOrders[orderIdx] };
  if (ord.inputStatus === 'Đã hủy') {
    throw new Error(`Đơn hàng ${ord.id} đã hủy.`);
  }

  const now = new Date().toISOString();
  const returnedAt = input.returnedAt || now;
  const vatRate = ord.vatRate ?? 0.08;
  const returnItemsSummary: SalesReturnRecord['items'] = [];
  let totalReturnedQty = 0;
  let returnedSubtotal = 0;
  let returnedVat = 0;
  const qtyLeftByOrderItem = new Map<string, number>();

  if (Array.isArray(ord.items) && ord.items.length > 0) {
    const nextItems = ord.items.map((it) => ({ ...it }));
    for (const line of cleanLines) {
      const idx = nextItems.findIndex((it) => it.id === line.orderItemId);
      if (idx < 0) throw new Error(`Không tìm thấy mặt hàng ${line.orderItemId} trong đơn ${ord.id}.`);
      const targetItem = nextItems[idx];
      if (line.returnQty > (targetItem.deliveredQty || 0)) {
        throw new Error(
          `SL trả (${line.returnQty}) vượt quá SL đã giao (${targetItem.deliveredQty}) của "${targetItem.productName}".`
        );
      }
      nextItems[idx] = {
        ...targetItem,
        deliveredQty: targetItem.deliveredQty - line.returnQty,
      };
      qtyLeftByOrderItem.set(
        targetItem.id,
        (qtyLeftByOrderItem.get(targetItem.id) || 0) + line.returnQty
      );
      const lineSub = Math.round(line.returnQty * targetItem.unitPrice);
      const lineVat = Math.round(lineSub * vatRate);
      returnedSubtotal += lineSub;
      returnedVat += lineVat;
      totalReturnedQty += line.returnQty;
      returnItemsSummary.push({
        orderItemId: targetItem.id,
        productName: targetItem.productName,
        returnQty: line.returnQty,
        unitPrice: targetItem.unitPrice,
        lineValueWithVat: lineSub + lineVat,
      });
    }
    ord.items = nextItems;
  } else {
    const rQty = cleanLines.reduce((s, l) => s + l.returnQty, 0);
    if (rQty > (ord.deliveredQty || 0)) {
      throw new Error(`SL trả (${rQty}) vượt quá SL đã giao (${ord.deliveredQty}) của đơn #${ord.id}.`);
    }
    ord.deliveredQty = (ord.deliveredQty || 0) - rQty;
    returnedSubtotal = Math.round(rQty * ord.unitPrice);
    returnedVat = Math.round(returnedSubtotal * vatRate);
    totalReturnedQty = rQty;
    returnItemsSummary.push({
      productName: ord.productName,
      returnQty: rQty,
      unitPrice: ord.unitPrice,
      lineValueWithVat: returnedSubtotal + returnedVat,
    });
  }

  const returnedValueWithVat = returnedSubtotal + returnedVat;
  ord.returnedQty = (ord.returnedQty || 0) + totalReturnedQty;

  // Reduce active DeliveryRecords (and their items!) belonging to this order newest-first so partial returns remain exact
  let allDeliveries = getLocalCachedDeliveries();
  const orderDeliveries = allDeliveries
    .filter((d) => !d.isVoided && d.orderIds.includes(ord.id) && d.totalQty > 0)
    .sort((a, b) => (b.deliveryDate || b.createdAt).localeCompare(a.deliveryDate || a.createdAt));

  let qtyLeftToDeduct = totalReturnedQty;
  let valueLeftToDeduct = returnedValueWithVat;
  let debtReduced = 0;
  let excessPaidSurplus = 0;
  const deliveryMap = new Map(allDeliveries.map((d) => [d.id, { ...d }]));
  const touchedDeliveryIds: string[] = [];
  const primaryDel: DeliveryRecord | undefined = orderDeliveries[0];

  for (const del of orderDeliveries) {
    if (qtyLeftToDeduct <= 0 && valueLeftToDeduct <= 0) break;
    const delVatRate = del.vatRate ?? vatRate;
    let delDeductQty = 0;

    const updatedDelItems = del.items.map((it) => {
      if (it.orderId !== ord.id || it.deliveredQty <= 0) return it;
      let deductItemQty = 0;
      if (it.orderItemId && qtyLeftByOrderItem.has(it.orderItemId)) {
        const want = qtyLeftByOrderItem.get(it.orderItemId) || 0;
        deductItemQty = Math.min(it.deliveredQty, want);
        qtyLeftByOrderItem.set(it.orderItemId, want - deductItemQty);
      } else if (qtyLeftByOrderItem.size === 0 && qtyLeftToDeduct > 0) {
        deductItemQty = Math.min(it.deliveredQty, qtyLeftToDeduct);
      }
      if (deductItemQty <= 0) return it;

      delDeductQty += deductItemQty;
      qtyLeftToDeduct = Math.max(0, qtyLeftToDeduct - deductItemQty);
      const nextLineQty = Math.max(0, it.deliveredQty - deductItemQty);
      const nextLineSub = Math.round(nextLineQty * it.unitPrice);
      const nextLineVat = Math.round(nextLineSub * delVatRate);
      return {
        ...it,
        deliveredQty: nextLineQty,
        remainingQtyAfter: (it.remainingQtyAfter || 0) + deductItemQty,
        lineSubtotal: nextLineSub,
        lineTotalWithVat: nextLineSub + nextLineVat,
      };
    });

    const itemsBasedDeduction = delDeductQty > 0;
    const newTotalQty = itemsBasedDeduction
      ? updatedDelItems.reduce((s, it) => s + (it.deliveredQty || 0), 0)
      : Math.max(0, del.totalQty - Math.min(del.totalQty, qtyLeftToDeduct));
    if (!itemsBasedDeduction) {
      const flatDeductQty = Math.min(del.totalQty, qtyLeftToDeduct);
      delDeductQty = flatDeductQty;
      qtyLeftToDeduct = Math.max(0, qtyLeftToDeduct - flatDeductQty);
    }

    const orderLinesValBefore = del.items
      .filter((it) => it.orderId === ord.id)
      .reduce((s, it) => s + it.lineTotalWithVat, 0);
    const maxDeductVal = itemsBasedDeduction
      ? Math.max(
          0,
          del.items.reduce((s, it) => s + it.lineTotalWithVat, 0) -
            updatedDelItems.reduce((s, it) => s + it.lineTotalWithVat, 0)
        )
      : Math.min(del.totalAmount, orderLinesValBefore || del.totalAmount, valueLeftToDeduct);
    valueLeftToDeduct = Math.max(0, valueLeftToDeduct - maxDeductVal);

    const newSub = itemsBasedDeduction
      ? updatedDelItems.reduce((s, it) => s + (it.lineSubtotal || 0), 0)
      : Math.round(Math.max(0, del.totalAmount - maxDeductVal) / (1 + delVatRate));
    const newItemsTotalWithVat = itemsBasedDeduction
      ? updatedDelItems.reduce((s, it) => s + (it.lineTotalWithVat || 0), 0)
      : Math.max(0, del.totalAmount - maxDeductVal);
    const newTotalAmt = Math.max(0, newItemsTotalWithVat + (itemsBasedDeduction ? del.adjustmentAmount || 0 : 0));
    const newVat = Math.max(0, newItemsTotalWithVat - newSub);

    const prevDebt = del.remainingDebt;
    let nextPaidOnDel = del.paidAmount;
    if (nextPaidOnDel > newTotalAmt) {
      excessPaidSurplus += nextPaidOnDel - newTotalAmt;
      nextPaidOnDel = newTotalAmt;
    }
    const nextDebt = Math.max(0, newTotalAmt - nextPaidOnDel);
    debtReduced += Math.max(0, prevDebt - nextDebt);

    const updatedDel: DeliveryRecord = {
      ...del,
      items: updatedDelItems,
      totalQty: newTotalQty,
      subtotal: newSub,
      vatAmount: newVat,
      totalAmount: newTotalAmt,
      paidAmount: nextPaidOnDel,
      remainingDebt: nextDebt,
      returnedQty: (del.returnedQty || 0) + delDeductQty,
      paymentStatus: resolveDeliveryPaymentStatus(nextPaidOnDel, newTotalAmt),
      note: `${del.note ? del.note + ' | ' : ''}[Trả hàng -${delDeductQty} SP: ${input.reason}]`,
      updatedAt: now,
    };
    deliveryMap.set(del.id, updatedDel);
    touchedDeliveryIds.push(del.id);
  }

  allDeliveries = allDeliveries.map((d) => deliveryMap.get(d.id) || d);
  setLocalCachedDeliveries(allDeliveries);
  for (const did of touchedDeliveryIds) {
    const d = deliveryMap.get(did);
    if (d) {
      await persistDocSafe('deliveries', d.id, d, true);
    }
  }

  // If paid on order exceeds remaining delivered value, convert surplus into general CustomerAdvance & reduce order.paidAmount
  let nextAdvances = getLocalCachedCustomerAdvances();
  const nextPayments = getLocalCachedPayments();
  if (excessPaidSurplus > 0) {
    const newOrdPaid = Math.max(0, Number(ord.paidAmount ?? ord.deposit ?? 0) - excessPaidSurplus);
    ord.paidAmount = newOrdPaid;
    ord.deposit = newOrdPaid;

    const adv: CustomerAdvance = {
      id: `ADV-RET-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      paymentId: `RET-${ord.id}`,
      customerCode: ord.customerCode,
      customerName: ord.customerName,
      originalAmount: excessPaidSurplus,
      usedAmount: 0,
      remainingAmount: excessPaidSurplus,
      sourceType: 'overpayment',
      status: 'Còn dư',
      receivedAt: returnedAt,
      note: `Tiền dư chuyển trả trước do khách trả ${totalReturnedQty} SP đơn #${ord.id} (${input.reason})`,
      createdAt: now,
      updatedAt: now,
    };
    nextAdvances = [adv, ...nextAdvances];
    setLocalCachedCustomerAdvances(nextAdvances);
    await persistDocSafe(ADVANCES_COLLECTION, adv.id, adv);
  }

  const prevOrdDelivered = Array.isArray(ord.items) && ord.items.length > 0
    ? ord.items.reduce((s, it) => s + (it.deliveredQty || 0), 0)
    : (ord.deliveredQty || 0);
  const prevHistory = Array.isArray(ord.changeHistory) ? ord.changeHistory : [];

  const recalcedOrd = recalculateOrder({
    ...ord,
    inputStatus: prevOrdDelivered >= ord.orderQty ? 'Hoàn thành' : 'Đang SX',
    productionStage: prevOrdDelivered > 0 ? 'May xong' : ord.productionStage,
    notes: `${ord.notes ? ord.notes + ' | ' : ''}[Trả hàng ${totalReturnedQty} SP ngày ${returnedAt.slice(0, 10)}: ${input.reason}]`,
    changeHistory: [
      {
        id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        at: now,
        action: 'Khách trả hàng / hàng lỗi',
        field: 'returnedQty',
        oldValue: `${(ord.returnedQty || 0) - totalReturnedQty} SP`,
        newValue: `${ord.returnedQty || 0} SP (-${returnedValueWithVat.toLocaleString('vi-VN')}đ)`,
        note: input.reason,
      },
      ...prevHistory,
    ],
    updatedAt: now,
  }) as Order;

  const nextOrders = allOrders.map((o) => (o.id === recalcedOrd.id ? recalcedOrd : o));
  const persistedOrders = await upsertOrdersToFirestore([recalcedOrd], nextOrders);

  const returnRecord: SalesReturnRecord = {
    id: `RET-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    orderId: ord.id,
    deliveryId: primaryDel?.id,
    deliveryNumber: primaryDel?.deliveryNumber,
    customerCode: ord.customerCode,
    customerName: ord.customerName,
    returnedAt,
    confirmedBy: input.confirmedBy.trim() || 'Nhân viên',
    reason: input.reason.trim() || 'Khách trả hàng / lỗi sản xuất',
    totalReturnedQty,
    returnedValueWithVat,
    debtReduced,
    advanceCreatedAmount: excessPaidSurplus,
    items: returnItemsSummary,
    createdAt: now,
  };
  const nextReturns = [returnRecord, ...getLocalCachedSalesReturns()];
  setLocalCachedSalesReturns(nextReturns);
  await persistDocSafe(SALES_RETURNS_COLLECTION, returnRecord.id, returnRecord);

  return {
    returnRecord,
    orders: persistedOrders,
    deliveries: allDeliveries,
    advances: nextAdvances,
    payments: nextPayments,
  };
}

/**
 * Safely cancels an Order and synchronizes linked Deliveries, Advances & Debt 100%:
 * - Prevents silent cross-module debt drift!
 */
export async function cancelOrderSafely(input: {
  orderId: string;
  confirmedBy: string;
  role: UserRole;
  reason?: string;
}): Promise<{
  orders: Order[];
  deliveries: DeliveryRecord[];
  advances: CustomerAdvance[];
  payments: PaymentTransaction[];
}> {
  await assertOnlineForFinancialMutation('hủy đơn hàng');
  const allOrders = getLocalCachedOrders();
  const targetOrd = allOrders.find((o) => o.id === input.orderId);
  if (!targetOrd) throw new Error(`Không tìm thấy đơn hàng ${input.orderId}.`);
  if (targetOrd.vatInvoiceId && targetOrd.vatInvoiceStatus === 'Đã xuất gộp') {
    throw new Error(
      `Đơn #${targetOrd.id} đã xuất hóa đơn VAT (#${targetOrd.vatInvoiceNumber}). Hãy hủy hóa đơn VAT trước khi hủy đơn.`
    );
  }

  const now = new Date().toISOString();
  let allDeliveries = getLocalCachedDeliveries();
  let nextAdvances = getLocalCachedCustomerAdvances();
  const nextPayments = getLocalCachedPayments();
  const deliveriesToPersist: DeliveryRecord[] = [];

  // Handle deliveries linked to this order
  let totalRefundToCredit = 0;
  allDeliveries = allDeliveries.map((del) => {
    if (del.isVoided || !del.orderIds.includes(targetOrd.id)) return del;

    if (del.orderIds.length <= 1) {
      if (del.paidAmount > 0) {
        totalRefundToCredit += del.paidAmount;
      }
      const voided: DeliveryRecord = {
        ...del,
        paidAmount: 0,
        remainingDebt: 0,
        paymentStatus: 'Đã thanh toán đủ',
        isVoided: true,
        voidReason: input.reason || `Hủy đơn #${targetOrd.id}`,
        voidedAt: now,
        voidedBy: input.confirmedBy,
        updatedAt: now,
      };
      deliveriesToPersist.push(voided);
      return voided;
    } else {
      const removedValue = del.items
        .filter((it) => it.orderId === targetOrd.id)
        .reduce((s, it) => s + it.lineTotalWithVat, 0);
      const keptItems = del.items.filter((it) => it.orderId !== targetOrd.id);
      const nextSub = keptItems.reduce((s, it) => s + it.lineSubtotal, 0);
      const nextTotal = keptItems.reduce((s, it) => s + it.lineTotalWithVat, 0);
      const nextQty = keptItems.reduce((s, it) => s + it.deliveredQty, 0);
      let nextPaid = del.paidAmount;
      if (nextPaid > nextTotal) {
        totalRefundToCredit += nextPaid - nextTotal;
        nextPaid = nextTotal;
      }
      const nextDebt = Math.max(0, nextTotal - nextPaid);
      const updated: DeliveryRecord = {
        ...del,
        orderIds: del.orderIds.filter((oid) => oid !== targetOrd.id),
        items: keptItems,
        totalQty: nextQty,
        subtotal: nextSub,
        vatAmount: Math.max(0, nextTotal - nextSub),
        totalAmount: nextTotal,
        paidAmount: nextPaid,
        remainingDebt: nextDebt,
        paymentStatus: resolveDeliveryPaymentStatus(nextPaid, nextTotal),
        note: `${del.note ? del.note + ' | ' : ''}[Hủy đơn #${targetOrd.id}: -${removedValue.toLocaleString('vi-VN')}đ]`,
        updatedAt: now,
      };
      deliveriesToPersist.push(updated);
      return updated;
    }
  });
  setLocalCachedDeliveries(allDeliveries);
  for (const d of deliveriesToPersist) {
    await persistDocSafe('deliveries', d.id, d, true);
  }

  // Convert any unused deposit on this cancelled order into a general customer advance
  const preDeliveryUnusedPaid = Math.max(0, Number(targetOrd.paidAmount ?? targetOrd.deposit ?? 0) - totalRefundToCredit);
  const existingOrderAdv = nextAdvances.find(
    (a) => a.orderId === targetOrd.id && a.status === 'Còn dư' && a.remainingAmount > 0
  );
  let advanceToPersist: CustomerAdvance | undefined;
  if (existingOrderAdv) {
    nextAdvances = nextAdvances.map((a) => {
      if (a.id !== existingOrderAdv.id) return a;
      const updatedAdv: CustomerAdvance = {
        ...a,
        sourceType: 'overpayment',
        orderId: undefined,
        note: `${a.note || ''} (Chuyển thành số dư chung do hủy đơn #${targetOrd.id})`.trim(),
        updatedAt: now,
      };
      advanceToPersist = updatedAdv;
      return updatedAdv;
    });
  } else if (totalRefundToCredit + preDeliveryUnusedPaid > 0) {
    const creditAmt = totalRefundToCredit + preDeliveryUnusedPaid;
    const adv: CustomerAdvance = {
      id: `ADV-CXL-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      paymentId: `CXL-${targetOrd.id}`,
      customerCode: targetOrd.customerCode,
      customerName: targetOrd.customerName,
      originalAmount: creditAmt,
      usedAmount: 0,
      remainingAmount: creditAmt,
      sourceType: 'overpayment',
      status: 'Còn dư',
      receivedAt: now,
      note: `Tiền đã thu chuyển thành trả trước do hủy đơn #${targetOrd.id} (${input.reason || 'Khách hủy'})`,
      createdAt: now,
      updatedAt: now,
    };
    advanceToPersist = adv;
    nextAdvances = [adv, ...nextAdvances];
  }
  setLocalCachedCustomerAdvances(nextAdvances);
  if (advanceToPersist) {
    await persistDocSafe(ADVANCES_COLLECTION, advanceToPersist.id, advanceToPersist, true);
  }

  const prevHistory = Array.isArray(targetOrd.changeHistory) ? targetOrd.changeHistory : [];
  const cancelledOrder = recalculateOrder({
    ...targetOrd,
    inputStatus: 'Đã hủy',
    notes: `${targetOrd.notes ? targetOrd.notes + ' | ' : ''}[ĐÃ HỦY: ${input.reason || 'Hủy đơn'}]`,
    changeHistory: [
      {
        id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        at: now,
        action: 'Hủy đơn hàng an toàn',
        field: 'inputStatus',
        oldValue: targetOrd.inputStatus,
        newValue: 'Đã hủy',
        note: input.reason || 'Hủy đơn hàng',
      },
      ...prevHistory,
    ],
    updatedAt: now,
  }) as Order;

  const nextOrders = allOrders.map((o) => (o.id === cancelledOrder.id ? cancelledOrder : o));
  const persistedOrders = await upsertOrdersToFirestore([cancelledOrder], nextOrders);

  return {
    orders: persistedOrders,
    deliveries: allDeliveries,
    advances: nextAdvances,
    payments: nextPayments,
  };
}

// ==========================================
// 7. VALUE ADJUSTMENTS, CREDIT TRANSFER & CUSTOMER RECONCILIATION LEDGER
// ==========================================

export function getLocalCachedValueAdjustments(): ValueAdjustmentRecord[] {
  try {
    const parsed = getCollectionCacheSync<ValueAdjustmentRecord[]>(VALUE_ADJUSTMENTS_CACHE_KEY);
    if (Array.isArray(parsed)) {
      return [...parsed].sort((a, b) =>
        (b.adjustedAt || b.createdAt).localeCompare(a.adjustedAt || a.createdAt)
      );
    }
  } catch {}
  return [];
}

export function setLocalCachedValueAdjustments(list: ValueAdjustmentRecord[]) {
  try {
    const sorted = [...list].sort((a, b) =>
      (b.adjustedAt || b.createdAt).localeCompare(a.adjustedAt || a.createdAt)
    );
    setCollectionCache(VALUE_ADJUSTMENTS_CACHE_KEY, sorted);
  } catch {}
}

export function subscribeValueAdjustments(
  onUpdated: (list: ValueAdjustmentRecord[]) => void
): () => void {
  let unsubscribe = () => {};
  try {
    const colRef = collection(db, VALUE_ADJUSTMENTS_COLLECTION);
    unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const pendingDeletes = new Set(
          getOfflineSyncQueue()
            .filter((q) => q.collection === VALUE_ADJUSTMENTS_COLLECTION && q.operation === 'delete')
            .map((q) => q.docId)
        );
        const cached = getLocalCachedValueAdjustments();
        const map = new Map<string, ValueAdjustmentRecord>();
        cached.forEach((a) => {
          if (!pendingDeletes.has(a.id)) map.set(a.id, a);
        });
        if (!snapshot.empty) {
          snapshot.forEach((docSnap) => {
            const a = docSnap.data() as ValueAdjustmentRecord;
            if (a?.id && !pendingDeletes.has(a.id)) map.set(a.id, a);
          });
        }
        const list = Array.from(map.values()).sort((a, b) =>
          (b.adjustedAt || b.createdAt).localeCompare(a.adjustedAt || a.createdAt)
        );
        setLocalCachedValueAdjustments(list);
        onUpdated(list);
      },
      (err) => {
        console.warn('ValueAdjustments Firestore listener error:', err);
        onUpdated(getLocalCachedValueAdjustments());
      }
    );
  } catch {
    onUpdated(getLocalCachedValueAdjustments());
  }
  return () => unsubscribe();
}

export async function batchReplaceValueAdjustments(
  list: ValueAdjustmentRecord[]
): Promise<ValueAdjustmentRecord[]> {
  setLocalCachedValueAdjustments(list);
  if (isNavigatorOffline()) {
    list.forEach((a) => enqueueOfflineSync(VALUE_ADJUSTMENTS_COLLECTION, a.id, a, 'set'));
    return list;
  }
  try {
    const colRef = collection(db, VALUE_ADJUSTMENTS_COLLECTION);
    const snap = await getDocs(colRef);
    const newIds = new Set(list.map((a) => a.id));
    const deletes = snap.docs
      .filter((d) => !newIds.has(d.id))
      .map((d) => ({ type: 'delete' as const, ref: d.ref }));
    const sets = list.map((a) => ({
      type: 'set' as const,
      ref: doc(db, VALUE_ADJUSTMENTS_COLLECTION, a.id),
      data: stripUndefined(a),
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
    console.warn('Batch replace value adjustments warning:', err);
  }
  return list;
}

export async function clearAllValueAdjustments(): Promise<void> {
  const cached = getLocalCachedValueAdjustments();
  setLocalCachedValueAdjustments([]);
  if (isNavigatorOffline()) {
    cached.forEach((a) => enqueueOfflineSync(VALUE_ADJUSTMENTS_COLLECTION, a.id, undefined, 'delete'));
    return;
  }
  try {
    const colRef = collection(db, VALUE_ADJUSTMENTS_COLLECTION);
    const snap = await getDocs(colRef);
    for (const chunk of chunkArray(snap.docs, 400)) {
      const batch = writeBatch(db);
      chunk.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    console.warn('Clear value adjustments warning:', err);
  }
}

/**
 * Adjusts value (discount or surcharge) on an already-delivered Order/DeliveryRecord
 * cleanly with full audit log and overpayment conversion to CustomerAdvance.
 */
export async function recordValueAdjustment(input: {
  orderId: string;
  deliveryId?: string;
  amountDelta: number; // negative = reduction/discount, positive = surcharge
  reason: string;
  confirmedBy: string;
  adjustedAt?: string;
}): Promise<{
  adjustment: ValueAdjustmentRecord;
  orders: Order[];
  deliveries: DeliveryRecord[];
  advances: CustomerAdvance[];
  surplusAdvance?: CustomerAdvance;
}> {
  await assertOnlineForFinancialMutation('điều chỉnh giá trị công nợ');
  const delta = Math.round(Number(input.amountDelta) || 0);
  if (delta === 0) throw new Error('Số tiền điều chỉnh phải khác 0.');

  const allOrders = getLocalCachedOrders();
  const targetOrd = allOrders.find((o) => o.id === input.orderId);
  if (!targetOrd) throw new Error(`Không tìm thấy đơn hàng ${input.orderId}.`);
  if ((targetOrd.deliveredQty || 0) <= 0) {
    throw new Error(`Đơn #${targetOrd.id} chưa giao hàng, hãy sửa đơn giá trực tiếp trên đơn.`);
  }

  const now = new Date().toISOString();
  const adjustedAt = input.adjustedAt || now;
  const prevTotal = targetOrd.totalWithVat;

  let allDeliveries = getLocalCachedDeliveries();
  const matchingDeliveries = allDeliveries
    .filter((d) => !d.isVoided && d.orderIds.includes(targetOrd.id))
    .sort((a, b) => (b.deliveryDate || b.createdAt).localeCompare(a.deliveryDate || a.createdAt));

  const targetDelivery = input.deliveryId
    ? matchingDeliveries.find((d) => d.id === input.deliveryId)
    : matchingDeliveries[0];

  let nextAdvances = getLocalCachedCustomerAdvances();
  let surplusAdvanceAmt = 0;
  let surplusAdvance: CustomerAdvance | undefined;

  if (targetDelivery) {
    const newDelTotal = Math.max(0, targetDelivery.totalAmount + delta);
    let nextPaidOnDel = targetDelivery.paidAmount;
    if (nextPaidOnDel > newDelTotal) {
      surplusAdvanceAmt = nextPaidOnDel - newDelTotal;
      nextPaidOnDel = newDelTotal;
    }
    const nextDebt = Math.max(0, newDelTotal - nextPaidOnDel);
    const updatedDel: DeliveryRecord = {
      ...targetDelivery,
      adjustmentAmount: (targetDelivery.adjustmentAmount || 0) + delta,
      totalAmount: newDelTotal,
      paidAmount: nextPaidOnDel,
      remainingDebt: nextDebt,
      paymentStatus: resolveDeliveryPaymentStatus(nextPaidOnDel, newDelTotal),
      note: `${targetDelivery.note ? targetDelivery.note + ' | ' : ''}[Điều chỉnh ${delta >= 0 ? '+' : ''}${delta.toLocaleString('vi-VN')}đ: ${input.reason}]`,
      updatedAt: now,
    };
    allDeliveries = allDeliveries.map((d) => (d.id === updatedDel.id ? updatedDel : d));
    setLocalCachedDeliveries(allDeliveries);
    await persistDocSafe('deliveries', updatedDel.id, updatedDel, true);
  }

  let nextOrdPaid = Number(targetOrd.paidAmount ?? targetOrd.deposit ?? 0);
  if (surplusAdvanceAmt === 0 && delta < 0) {
    const projectedTotal = Math.max(0, targetOrd.totalWithVat + delta);
    if (nextOrdPaid > projectedTotal) {
      surplusAdvanceAmt = nextOrdPaid - projectedTotal;
    }
  }

  if (surplusAdvanceAmt > 0) {
    nextOrdPaid = Math.max(0, nextOrdPaid - surplusAdvanceAmt);
    surplusAdvance = {
      id: `ADV-ADJ-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      paymentId: `ADJ-VAL-${targetOrd.id}`,
      customerCode: targetOrd.customerCode,
      customerName: targetOrd.customerName,
      originalAmount: surplusAdvanceAmt,
      usedAmount: 0,
      remainingAmount: surplusAdvanceAmt,
      sourceType: 'overpayment',
      status: 'Còn dư',
      receivedAt: adjustedAt,
      note: `Tiền dư chuyển thành Trả trước do giảm trừ đơn #${targetOrd.id} (${input.reason})`,
      createdAt: now,
      updatedAt: now,
    };
    nextAdvances = [surplusAdvance, ...nextAdvances];
    setLocalCachedCustomerAdvances(nextAdvances);
    await persistDocSafe(ADVANCES_COLLECTION, surplusAdvance.id, surplusAdvance);
  }

  const prevHistory = Array.isArray(targetOrd.changeHistory) ? targetOrd.changeHistory : [];
  const updatedOrd = recalculateOrder({
    ...targetOrd,
    adjustmentAmount: (targetOrd.adjustmentAmount || 0) + delta,
    paidAmount: nextOrdPaid,
    deposit: nextOrdPaid,
    changeHistory: [
      {
        id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        at: now,
        action: 'Điều chỉnh giá trị sau giao hàng',
        field: 'adjustmentAmount',
        oldValue: `${prevTotal.toLocaleString('vi-VN')}đ`,
        newValue: `${Math.max(0, prevTotal + delta).toLocaleString('vi-VN')}đ (${delta >= 0 ? '+' : ''}${delta.toLocaleString('vi-VN')}đ)`,
        note: input.reason,
      },
      ...prevHistory,
    ],
    updatedAt: now,
  }) as Order;

  const nextOrders = allOrders.map((o) => (o.id === updatedOrd.id ? updatedOrd : o));
  const persistedOrders = await upsertOrdersToFirestore([updatedOrd], nextOrders);

  const adjRecord: ValueAdjustmentRecord = {
    id: `VADJ-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    orderId: targetOrd.id,
    deliveryId: targetDelivery?.id,
    deliveryNumber: targetDelivery?.deliveryNumber,
    customerCode: targetOrd.customerCode,
    customerName: targetOrd.customerName,
    amountDelta: delta,
    reason: input.reason,
    adjustedAt,
    confirmedBy: input.confirmedBy,
    previousTotalWithVat: prevTotal,
    newTotalWithVat: updatedOrd.totalWithVat,
    surplusAdvanceCreated: surplusAdvanceAmt,
    createdAt: now,
  };
  const nextAdjList = [adjRecord, ...getLocalCachedValueAdjustments()];
  setLocalCachedValueAdjustments(nextAdjList);
  await persistDocSafe(VALUE_ADJUSTMENTS_COLLECTION, adjRecord.id, adjRecord);

  return {
    adjustment: adjRecord,
    orders: persistedOrders,
    deliveries: allDeliveries,
    advances: nextAdvances,
    surplusAdvance,
  };
}

/**
 * Transfers previously paid/deposited credit from Source Order (or its open CustomerAdvance)
 * to a Target Order or Target DeliveryRecord without fabricating or duplicating cash receipts!
 */
export async function transferOrderCredit(input: {
  sourceOrderId: string;
  targetOrderId: string;
  targetDeliveryId?: string;
  amount: number;
  confirmedBy: string;
  note?: string;
}): Promise<{
  orders: Order[];
  deliveries: DeliveryRecord[];
  advances: CustomerAdvance[];
  allocations: PaymentAllocation[];
}> {
  await assertOnlineForFinancialMutation('chuyển tiền cọc giữa các đơn');
  const transferAmt = Math.round(Number(input.amount) || 0);
  if (transferAmt <= 0) throw new Error('Số tiền luân chuyển phải lớn hơn 0.');
  if (input.sourceOrderId === input.targetOrderId) {
    throw new Error('Đơn nguồn và đơn đích không được trùng nhau.');
  }

  const allOrders = getLocalCachedOrders();
  const orderMap = new Map(allOrders.map((o) => [o.id, { ...o }]));
  const srcOrder = orderMap.get(input.sourceOrderId);
  const tgtOrder = orderMap.get(input.targetOrderId);
  if (!srcOrder) throw new Error(`Không tìm thấy đơn nguồn ${input.sourceOrderId}.`);
  if (!tgtOrder) throw new Error(`Không tìm thấy đơn đích ${input.targetOrderId}.`);

  const srcPaid = Number(srcOrder.paidAmount ?? srcOrder.deposit ?? 0);
  if (transferAmt > srcPaid) {
    throw new Error(
      `Số tiền chuyển (${transferAmt.toLocaleString('vi-VN')}đ) vượt quá số tiền đã thu trên đơn #${srcOrder.id} (${srcPaid.toLocaleString('vi-VN')}đ).`
    );
  }

  const now = new Date().toISOString();
  let allDeliveries = getLocalCachedDeliveries();
  const deliveryMap = new Map(allDeliveries.map((d) => [d.id, { ...d }]));
  const allAdvances = getLocalCachedCustomerAdvances();
  const allAllocations = getLocalCachedPaymentAllocations();
  const touchedDeliveryIds = new Set<string>();
  const modifiedAdvances: CustomerAdvance[] = [];
  const createdAllocations: PaymentAllocation[] = [];

  // Check if sourceOrder has an open order_deposit CustomerAdvance
  const srcAdvIdx = allAdvances.findIndex(
    (a) => a.orderId === srcOrder.id && a.status === 'Còn dư' && a.remainingAmount > 0
  );
  if (srcAdvIdx >= 0) {
    const srcAdv = allAdvances[srcAdvIdx];
    const deductFromAdv = Math.min(transferAmt, srcAdv.remainingAmount);
    const nextAdvRem = Math.max(0, srcAdv.remainingAmount - deductFromAdv);
    const updatedSrcAdv: CustomerAdvance = {
      ...srcAdv,
      usedAmount: (srcAdv.usedAmount || 0) + deductFromAdv,
      remainingAmount: nextAdvRem,
      status: nextAdvRem === 0 ? 'Đã cấn trừ hết' : 'Còn dư',
      updatedAt: now,
    };
    allAdvances[srcAdvIdx] = updatedSrcAdv;
    modifiedAdvances.push(updatedSrcAdv);
  }

  // Deduct from Source Order
  const nextSrcPaid = Math.max(0, srcPaid - transferAmt);
  const srcPrevHistory = Array.isArray(srcOrder.changeHistory) ? srcOrder.changeHistory : [];
  const updatedSrcOrder = recalculateOrder({
    ...srcOrder,
    paidAmount: nextSrcPaid,
    deposit: nextSrcPaid,
    notes: `${srcOrder.notes ? srcOrder.notes + ' | ' : ''}[Chuyển ${transferAmt.toLocaleString('vi-VN')}đ sang đơn #${tgtOrder.id}]`,
    changeHistory: [
      {
        id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        at: now,
        action: 'Luân chuyển tiền cọc/đã thu đi',
        field: 'paidAmount',
        oldValue: `${srcPaid.toLocaleString('vi-VN')}đ`,
        newValue: `${nextSrcPaid.toLocaleString('vi-VN')}đ`,
        note: input.note || `Chuyển ${transferAmt.toLocaleString('vi-VN')}đ sang đơn #${tgtOrder.id}`,
      },
      ...srcPrevHistory,
    ],
    updatedAt: now,
  }) as Order;
  orderMap.set(srcOrder.id, updatedSrcOrder);

  // If Source Order had deliveries, reverse from newest paid deliveries on Source Order
  let srcToDeductFromDel = transferAmt;
  const srcDels = allDeliveries
    .filter((d) => !d.isVoided && d.orderIds.includes(srcOrder.id) && d.paidAmount > 0)
    .sort((a, b) => (b.deliveryDate || b.createdAt).localeCompare(a.deliveryDate || a.createdAt));
  for (const d of srcDels) {
    if (srcToDeductFromDel <= 0) break;
    const takeBack = Math.min(d.paidAmount, srcToDeductFromDel);
    const nextDelPaid = Math.max(0, d.paidAmount - takeBack);
    deliveryMap.set(d.id, {
      ...d,
      paidAmount: nextDelPaid,
      remainingDebt: Math.max(0, d.totalAmount - nextDelPaid),
      paymentStatus: resolveDeliveryPaymentStatus(nextDelPaid, d.totalAmount),
      updatedAt: now,
    });
    touchedDeliveryIds.add(d.id);
    srcToDeductFromDel -= takeBack;
  }

  // Apply to Target Order and/or Target Deliveries (FIFO if targetOrder has open deliveries)
  const tgtDels = allDeliveries
    .filter(
      (d) =>
        !d.isVoided &&
        d.remainingDebt > 0 &&
        (input.targetDeliveryId ? d.id === input.targetDeliveryId : d.orderIds.includes(tgtOrder.id))
    )
    .sort((a, b) => (a.deliveryDate || a.createdAt).localeCompare(b.deliveryDate || b.createdAt));

  let remToApply = transferAmt;
  for (const d of tgtDels) {
    if (remToApply <= 0) break;
    const curDel = deliveryMap.get(d.id) || d;
    const allocAmt = Math.min(curDel.remainingDebt, remToApply);
    if (allocAmt > 0) {
      const debtBefore = curDel.remainingDebt;
      const nextPaid = curDel.paidAmount + allocAmt;
      const debtAfter = Math.max(0, curDel.totalAmount - nextPaid);
      deliveryMap.set(curDel.id, {
        ...curDel,
        paidAmount: nextPaid,
        remainingDebt: debtAfter,
        paymentStatus: resolveDeliveryPaymentStatus(nextPaid, curDel.totalAmount),
        updatedAt: now,
      });
      touchedDeliveryIds.add(curDel.id);
      const newAlloc: PaymentAllocation = {
        id: `ALLOC-XFER-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        paymentId: `XFER-${srcOrder.id}-TO-${tgtOrder.id}`,
        customerCode: tgtOrder.customerCode,
        customerName: tgtOrder.customerName,
        deliveryId: curDel.id,
        deliveryNumber: curDel.deliveryNumber,
        orderId: tgtOrder.id,
        allocatedAmount: allocAmt,
        targetDebtBefore: debtBefore,
        targetDebtAfter: debtAfter,
        allocationMode: 'ADVANCE_OFFSET',
        allocatedAt: now,
        createdBy: input.confirmedBy,
        note: input.note || `Chuyển tiền từ đơn #${srcOrder.id} sang đơn #${tgtOrder.id}`,
        createdAt: now,
      };
      allAllocations.unshift(newAlloc);
      createdAllocations.push(newAlloc);
      remToApply -= allocAmt;
    }
  }

  // Update Target Order paidAmount cleanly & record changeHistory
  const freshTgtOrder = orderMap.get(tgtOrder.id) || tgtOrder;
  const prevTgtPaid = Number(freshTgtOrder.paidAmount ?? freshTgtOrder.deposit ?? 0);
  const tgtPrevHistory = Array.isArray(freshTgtOrder.changeHistory) ? freshTgtOrder.changeHistory : [];
  const updatedTgtOrder = recalculateOrder({
    ...freshTgtOrder,
    paidAmount: prevTgtPaid + transferAmt,
    deposit: prevTgtPaid + transferAmt,
    notes: `${freshTgtOrder.notes ? freshTgtOrder.notes + ' | ' : ''}[Nhận chuyển ${transferAmt.toLocaleString('vi-VN')}đ từ đơn #${srcOrder.id}]`,
    changeHistory: [
      {
        id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        at: now,
        action: 'Nhận luân chuyển tiền từ đơn khác',
        field: 'paidAmount',
        oldValue: `${prevTgtPaid.toLocaleString('vi-VN')}đ`,
        newValue: `${(prevTgtPaid + transferAmt).toLocaleString('vi-VN')}đ`,
        note: input.note || `Nhận chuyển ${transferAmt.toLocaleString('vi-VN')}đ từ đơn #${srcOrder.id}`,
      },
      ...tgtPrevHistory,
    ],
    updatedAt: now,
  }) as Order;
  orderMap.set(tgtOrder.id, updatedTgtOrder);

  if (remToApply > 0) {
    const newAdv: CustomerAdvance = {
      id: `ADV-XFER-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      paymentId: `XFER-${srcOrder.id}-TO-${tgtOrder.id}`,
      customerCode: tgtOrder.customerCode,
      customerName: tgtOrder.customerName,
      originalAmount: remToApply,
      usedAmount: 0,
      remainingAmount: remToApply,
      sourceType: updatedTgtOrder.deliveredQty > 0 ? 'overpayment' : 'order_deposit',
      orderId: updatedTgtOrder.deliveredQty > 0 ? undefined : tgtOrder.id,
      status: 'Còn dư',
      receivedAt: now,
      note: input.note || `Khoản chuyển từ đơn #${srcOrder.id} sang đơn #${tgtOrder.id}`,
      createdAt: now,
      updatedAt: now,
    };
    allAdvances.unshift(newAdv);
    modifiedAdvances.push(newAdv);
  }

  allDeliveries = allDeliveries.map((d) => deliveryMap.get(d.id) || d);
  setLocalCachedDeliveries(allDeliveries);
  setLocalCachedCustomerAdvances(allAdvances);
  setLocalCachedPaymentAllocations(allAllocations);

  for (const did of touchedDeliveryIds) {
    const d = deliveryMap.get(did);
    if (d) {
      await persistDocSafe('deliveries', d.id, d, true);
    }
  }
  for (const adv of modifiedAdvances) {
    await persistDocSafe(ADVANCES_COLLECTION, adv.id, adv, true);
  }
  for (const alloc of createdAllocations) {
    await persistDocSafe(ALLOCATIONS_COLLECTION, alloc.id, alloc);
  }

  const mergedOrders = allOrders.map((o) => orderMap.get(o.id) || o);
  const persistedOrders = await upsertOrdersToFirestore([updatedSrcOrder, updatedTgtOrder], mergedOrders);

  return {
    orders: persistedOrders,
    deliveries: allDeliveries,
    advances: allAdvances,
    allocations: allAllocations,
  };
}

export interface CustomerReconciliationLedger {
  customerCode: string;
  customerName: string;
  orderCount: number;
  undeliveredOrdersValue: number;
  totalDeliveredGross: number; // Tổng tiền hàng thực giao ban đầu (+VAT) trước trả hàng & điều chỉnh
  totalReturned: number; // Tổng tiền hàng trả lại
  totalAdjustmentIncrease: number; // Điều chỉnh tăng
  totalAdjustmentDecrease: number; // Điều chỉnh giảm (dương để hiển thị dễ đọc)
  totalDeliveredNet: number; // Tiền hàng giao ròng phải thu sau trả & điều chỉnh
  totalCashPaid: number; // Tổng thực thu qua sổ thu tiền (không tính bút toán đảo âm tách riêng)
  totalUnallocatedAdvance: number; // Tổng tiền trả trước / cọc chưa phân bổ còn dư
  remainingReceivableOnOrders: number;
  remainingReceivableOnDeliveries: number;
  discrepancy: number;
}

export function getCustomerReconciliationLedger(params: {
  customerCode: string;
  customerName?: string;
  orders?: Order[];
  deliveries?: DeliveryRecord[];
  payments?: PaymentTransaction[];
  advances?: CustomerAdvance[];
  returns?: SalesReturnRecord[];
  adjustments?: ValueAdjustmentRecord[];
}): CustomerReconciliationLedger {
  const orders = (params.orders ?? getLocalCachedOrders()).filter(
    (o) =>
      o.inputStatus !== 'Đã hủy' &&
      (o.customerCode === params.customerCode ||
        (params.customerName && o.customerName.trim().toLowerCase() === params.customerName.trim().toLowerCase()))
  );
  const deliveries = (params.deliveries ?? getLocalCachedDeliveries()).filter(
    (d) =>
      !d.isVoided &&
      (d.customerCode === params.customerCode ||
        (params.customerName && d.customerName.trim().toLowerCase() === params.customerName.trim().toLowerCase()))
  );
  const advances = (params.advances ?? getLocalCachedCustomerAdvances()).filter(
    (a) =>
      a.status === 'Còn dư' &&
      a.remainingAmount > 0 &&
      (a.customerCode === params.customerCode ||
        (params.customerName && a.customerName.trim().toLowerCase() === params.customerName.trim().toLowerCase()))
  );
  const returns = (params.returns ?? getLocalCachedSalesReturns()).filter(
    (r) =>
      r.customerCode === params.customerCode ||
      (params.customerName && r.customerName.trim().toLowerCase() === params.customerName.trim().toLowerCase())
  );
  const adjustments = (params.adjustments ?? getLocalCachedValueAdjustments()).filter(
    (adj) =>
      adj.customerCode === params.customerCode ||
      (params.customerName && adj.customerName.trim().toLowerCase() === params.customerName.trim().toLowerCase())
  );

  const totalReturned = returns.reduce((s, r) => s + (r.returnedValueWithVat || 0), 0);
  const totalAdjustmentIncrease = adjustments
    .filter((a) => a.amountDelta > 0)
    .reduce((s, a) => s + a.amountDelta, 0);
  const totalAdjustmentDecrease = adjustments
    .filter((a) => a.amountDelta < 0)
    .reduce((s, a) => s + Math.abs(a.amountDelta), 0);

  const totalDeliveredNet = orders.reduce((s, o) => s + (o.totalWithVat || 0), 0);
  const totalDeliveredGross =
    totalDeliveredNet + totalReturned + totalAdjustmentDecrease - totalAdjustmentIncrease;

  const undeliveredOrdersValue = orders
    .filter((o) => (o.deliveredQty || 0) === 0)
    .reduce((s, o) => s + (o.estimatedTotalWithVat ?? o.totalWithVat ?? 0), 0);

  const openOverpaymentAdvances = advances
    .filter((a) => a.sourceType === 'overpayment')
    .reduce((s, a) => s + (a.remainingAmount || 0), 0);
  const totalCashPaid =
    orders.reduce((s, o) => s + Number(o.paidAmount ?? o.deposit ?? 0), 0) +
    openOverpaymentAdvances;
  const totalUnallocatedAdvance = advances.reduce((s, a) => s + (a.remainingAmount || 0), 0);
  const remainingReceivableOnOrders = orders.reduce((s, o) => s + (o.remainingDebt || 0), 0);
  const remainingReceivableOnDeliveries = deliveries.reduce((s, d) => s + (d.remainingDebt || 0), 0);

  return {
    customerCode: params.customerCode,
    customerName: params.customerName || orders[0]?.customerName || '',
    orderCount: orders.length,
    undeliveredOrdersValue,
    totalDeliveredGross,
    totalReturned,
    totalAdjustmentIncrease,
    totalAdjustmentDecrease,
    totalDeliveredNet,
    totalCashPaid,
    totalUnallocatedAdvance,
    remainingReceivableOnOrders,
    remainingReceivableOnDeliveries,
    discrepancy: remainingReceivableOnOrders - remainingReceivableOnDeliveries,
  };
}
