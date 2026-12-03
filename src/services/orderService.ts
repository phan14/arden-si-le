import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
  writeBatch,
  runTransaction
} from 'firebase/firestore';
import { db } from '../firebase';
import { Order, OrderChangeLogEntry } from '../types/order';
import { INITIAL_ORDERS } from '../data/seedOrders';
import { stripUndefined } from '../utils/firestoreSanitize';
import { recalculateOrder, chunkArray } from '../utils/orderCalculations';
import {
  getCollectionCacheSync,
  setCollectionCache,
  hasCollectionCache,
} from '../utils/localCacheDb';

export const OFFLINE_QUEUE_KEY = 'arden_offline_sync_queue_v1';
export const ORDERS_CACHE_KEY = 'garment_orders_cache_v2';
const ORDERS_COLLECTION = 'orders';

export interface OfflineSyncQueueItem {
  id: string;
  collection: string;
  docId: string;
  operation: 'set' | 'delete';
  payload?: any;
  seq: number;
  queuedAt: string;
}

type QueueListener = (count: number) => void;
const queueListeners = new Set<QueueListener>();

function notifyQueueListeners(count: number) {
  queueListeners.forEach((fn) => {
    try {
      fn(count);
    } catch {}
  });
}

export function subscribeOfflineQueueCount(listener: QueueListener): () => void {
  queueListeners.add(listener);
  listener(getOfflineSyncQueue().length);
  return () => {
    queueListeners.delete(listener);
  };
}

export function isNavigatorOffline(): boolean {
  try {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  } catch {
    return false;
  }
}

let seqCounter = Date.now();
function nextQueueSeq(): number {
  seqCounter = Math.max(seqCounter + 1, Date.now());
  return seqCounter;
}

export function getOfflineSyncQueue(): OfflineSyncQueueItem[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((item, idx) => ({
          ...item,
          operation: item.operation === 'delete' ? 'delete' : 'set',
          seq: typeof item.seq === 'number' ? item.seq : idx + 1,
        }));
      }
    }
  } catch {}
  return [];
}

function saveOfflineSyncQueue(queue: OfflineSyncQueueItem[]) {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch {}
  notifyQueueListeners(queue.length);
}

export function enqueueOfflineSync(
  collectionName: string,
  docId: string,
  payload: any,
  operation: 'set' | 'delete' = 'set'
) {
  try {
    const current = getOfflineSyncQueue().filter(
      (q) => !(q.collection === collectionName && q.docId === docId)
    );
    current.push({
      id: `SYNC-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      collection: collectionName,
      docId,
      operation,
      payload: operation === 'delete' ? undefined : payload,
      seq: nextQueueSeq(),
      queuedAt: new Date().toISOString(),
    });
    saveOfflineSyncQueue(current);
  } catch {}
}

let activeFlushPromise: Promise<{ synced: number; remaining: number; skipped?: boolean }> | null = null;

export async function flushOfflineSyncQueue(): Promise<{ synced: number; remaining: number; skipped?: boolean }> {
  if (isNavigatorOffline()) {
    const q = getOfflineSyncQueue();
    return { synced: 0, remaining: q.length, skipped: true };
  }
  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  activeFlushPromise = (async () => {
    const queue = getOfflineSyncQueue().sort((a, b) => a.seq - b.seq);
    if (queue.length === 0) return { synced: 0, remaining: 0 };

    const remaining: OfflineSyncQueueItem[] = [];
    let synced = 0;

    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      if (isNavigatorOffline()) {
        // Network dropped mid-flush: keep current and all subsequent items safely intact
        remaining.push(...queue.slice(i));
        break;
      }
      try {
        const ref = doc(db, item.collection, item.docId);
        if (item.operation === 'delete') {
          await deleteDoc(ref);
        } else {
          await setDoc(ref, stripUndefined(item.payload), { merge: true });
        }
        synced++;
      } catch {
        remaining.push(item);
      }
    }

    // Re-read queue in case new offline items were added concurrently during async flush
    const currentQueueIds = new Set(queue.map((q) => `${q.collection}::${q.docId}`));
    const concurrentlyAdded = getOfflineSyncQueue().filter(
      (q) => !currentQueueIds.has(`${q.collection}::${q.docId}`)
    );
    const mergedRemaining = [...remaining, ...concurrentlyAdded].sort((a, b) => a.seq - b.seq);
    saveOfflineSyncQueue(mergedRemaining);

    return { synced, remaining: mergedRemaining.length };
  })().finally(() => {
    activeFlushPromise = null;
  });

  return activeFlushPromise;
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
  };
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {},
    operationType,
    path,
  };
  console.warn('Firestore Error: ', JSON.stringify(errInfo));
}

const DELETED_IDS_STORAGE_KEY = 'garment_deleted_order_ids';

const recentlyDeletedOrderIds: Set<string> = (() => {
  try {
    const raw =
      localStorage.getItem(DELETED_IDS_STORAGE_KEY) ||
      sessionStorage.getItem(DELETED_IDS_STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set<string>(arr);
    }
  } catch {}
  return new Set<string>();
})();

function persistDeletedOrderIds() {
  try {
    localStorage.setItem(
      DELETED_IDS_STORAGE_KEY,
      JSON.stringify(Array.from(recentlyDeletedOrderIds))
    );
  } catch {}
}

export function getLocalCachedOrders(): Order[] {
  try {
    if (hasCollectionCache(ORDERS_CACHE_KEY)) {
      const parsed = getCollectionCacheSync<Order[]>(ORDERS_CACHE_KEY);
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (o) =>
              o.customerCode !== 'KH001' &&
              !o.customerName?.toLowerCase().includes('ngọc việt') &&
              !recentlyDeletedOrderIds.has(o.id)
          )
          .map((o) => recalculateOrder(o) as Order);
      }
    }
  } catch (e) {
    console.error('Failed to parse local orders cache', e);
  }
  return INITIAL_ORDERS;
}

export function setLocalCachedOrders(orders: Order[]) {
  try {
    const sanitized = orders
      .filter(
        (o) =>
          o.customerCode !== 'KH001' &&
          !o.customerName?.toLowerCase().includes('ngọc việt') &&
          !recentlyDeletedOrderIds.has(o.id)
      )
      .map((o) => recalculateOrder(o) as Order);
    setCollectionCache(ORDERS_CACHE_KEY, sanitized);
  } catch (e) {
    console.error('Failed to save orders cache', e);
  }
}

/**
 * Persists only the modified/created subset of orders to Firestore (O(touched) instead of O(10,000))
 * with immediate offline queue fallback if offline or error.
 */
export async function upsertOrdersToFirestore(
  touchedOrders: Order[],
  allOrdersAfter: Order[],
  options?: { createOnly?: boolean }
): Promise<Order[]> {
  const stampedTouched = touchedOrders.map((o) => recalculateOrder(o) as Order);
  const touchedMap = new Map(stampedTouched.map((o) => [o.id, o]));
  const nextAll = allOrdersAfter.map((o) => touchedMap.get(o.id) || o);

  if (stampedTouched.length === 0) {
    setLocalCachedOrders(nextAll);
    return nextAll;
  }

  if (isNavigatorOffline()) {
    setLocalCachedOrders(nextAll);
    stampedTouched.forEach((o) => enqueueOfflineSync(ORDERS_COLLECTION, o.id, o, 'set'));
    return nextAll;
  }

  if (options?.createOnly) {
    try {
      await runTransaction(db, async (transaction) => {
        const refs = stampedTouched.map((o) => doc(db, ORDERS_COLLECTION, o.id));
        const remoteDocs = await Promise.all(refs.map((ref) => transaction.get(ref)));
        const duplicateIndex = remoteDocs.findIndex((snapshot) => snapshot.exists());
        if (duplicateIndex >= 0) {
          throw new Error(`Mã đơn #${stampedTouched[duplicateIndex].id} đã tồn tại. Không thể ghi đè đơn cũ.`);
        }
        stampedTouched.forEach((order, index) => {
          transaction.set(refs[index], stripUndefined(order));
        });
      });
      setLocalCachedOrders(nextAll);
      return nextAll;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, ORDERS_COLLECTION);
      throw error;
    }
  }

  setLocalCachedOrders(nextAll);

  try {
    for (const chunk of chunkArray(stampedTouched, 400)) {
      const batch = writeBatch(db);
      chunk.forEach((o) => {
        batch.set(doc(db, ORDERS_COLLECTION, o.id), stripUndefined(o), { merge: true });
      });
      await batch.commit();
    }
  } catch (error) {
    stampedTouched.forEach((o) => enqueueOfflineSync(ORDERS_COLLECTION, o.id, o, 'set'));
    handleFirestoreError(error, OperationType.WRITE, ORDERS_COLLECTION);
  }

  return nextAll;
}

/**
 * Seed sample orders helper
 */
export async function loadSampleOrders(): Promise<Order[]> {
  recentlyDeletedOrderIds.clear();
  persistDeletedOrderIds();
  const now = new Date().toISOString();
  const stamped = INITIAL_ORDERS.map((o) =>
    recalculateOrder({ ...o, version: o.version || 1, updatedAt: now }) as Order
  );
  setLocalCachedOrders(stamped);
  if (!isNavigatorOffline()) {
    try {
      const colRef = collection(db, ORDERS_COLLECTION);
      const snap = await getDocs(colRef);
      const deletes = snap.docs.map((d) => ({ type: 'delete' as const, ref: d.ref }));
      const sets = stamped.map((order) => ({
        type: 'set' as const,
        ref: doc(db, ORDERS_COLLECTION, order.id),
        data: stripUndefined(order),
      }));
      for (const chunk of chunkArray([...deletes, ...sets], 400)) {
        const batch = writeBatch(db);
        chunk.forEach((op) => {
          if (op.type === 'delete') batch.delete(op.ref);
          else batch.set(op.ref, op.data);
        });
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, ORDERS_COLLECTION);
    }
  }
  return getLocalCachedOrders();
}

/**
 * Real-time listener for orders with proper deletion and local-first handling
 */
export function subscribeOrders(
  onOrdersUpdated: (orders: Order[]) => void,
  onStatusChange?: (isOnline: boolean) => void
): () => void {
  let unsubscribeFirestore = () => {};

  try {
    const colRef = collection(db, ORDERS_COLLECTION);
    unsubscribeFirestore = onSnapshot(
      colRef,
      (snapshot) => {
        // Also ensure any pending offline queue items override stale cloud docs until flushed
        const pendingQueue = getOfflineSyncQueue().filter((q) => q.collection === ORDERS_COLLECTION);
        const pendingDeleteIds = new Set(
          pendingQueue.filter((q) => q.operation === 'delete').map((q) => q.docId)
        );
        const pendingSetIds = new Set(
          pendingQueue.filter((q) => q.operation === 'set').map((q) => q.docId)
        );

        const firestoreList: Order[] = [];
        if (!snapshot.empty) {
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Order;
            if (recentlyDeletedOrderIds.has(raw.id) || pendingDeleteIds.has(raw.id)) {
              if (!isNavigatorOffline()) {
                deleteDoc(docSnap.ref).catch(() => {});
              }
              return;
            }
            if (raw.customerCode !== 'KH001' && !raw.customerName?.toLowerCase().includes('ngọc việt')) {
              firestoreList.push(recalculateOrder(raw) as Order);
            } else {
              deleteDoc(docSnap.ref).catch(() => {});
            }
          });
        }

        const cached = getLocalCachedOrders();
        const map = new Map<string, Order>();

        cached.forEach((o) => {
          if (recentlyDeletedOrderIds.has(o.id) || pendingDeleteIds.has(o.id)) return;
          map.set(o.id, recalculateOrder(o) as Order);
        });

        firestoreList.forEach((fOrder) => {
          if (recentlyDeletedOrderIds.has(fOrder.id) || pendingDeleteIds.has(fOrder.id)) return;
          const localOrder = map.get(fOrder.id);
          const recalculated = recalculateOrder(fOrder) as Order;
          if (localOrder) {
            const fTime = fOrder.updatedAt ? new Date(fOrder.updatedAt).getTime() : 0;
            const lTime = localOrder.updatedAt ? new Date(localOrder.updatedAt).getTime() : 0;
            const preferLocal = pendingSetIds.has(fOrder.id) || lTime >= fTime;
            const mergedVal = preferLocal
              ? { ...recalculated, ...localOrder }
              : { ...localOrder, ...recalculated };
            map.set(fOrder.id, recalculateOrder(mergedVal) as Order);
          } else {
            map.set(fOrder.id, recalculated);
          }
        });

        const merged = Array.from(map.values());
        merged.sort((a, b) => {
          const numA = parseInt(a.id.replace(/\D/g, ''), 10) || 0;
          const numB = parseInt(b.id.replace(/\D/g, ''), 10) || 0;
          return numB - numA;
        });

        setLocalCachedOrders(merged);
        onOrdersUpdated(merged);
        if (onStatusChange) onStatusChange(!isNavigatorOffline());
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, ORDERS_COLLECTION);
        if (onStatusChange) onStatusChange(false);
        const local = getLocalCachedOrders();
        onOrdersUpdated(local);
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, ORDERS_COLLECTION);
    if (onStatusChange) onStatusChange(false);
    const local = getLocalCachedOrders();
    onOrdersUpdated(local);
  }

  return () => {
    unsubscribeFirestore();
  };
}

export interface SaveOrderOptions {
  expectedVersion?: number;
  changeNote?: string;
  operatorName?: string;
  /** Reject an existing ID instead of treating it as an update. */
  createOnly?: boolean;
}

function buildOrderChangeLogs(
  prev: Order | undefined,
  next: Order,
  now: string,
  changeNote?: string,
  operatorName?: string
): OrderChangeLogEntry[] {
  const history: OrderChangeLogEntry[] = Array.isArray(next.changeHistory)
    ? [...next.changeHistory]
    : Array.isArray(prev?.changeHistory)
    ? [...prev!.changeHistory!]
    : [];

  const changedBy = operatorName || 'Quản lý xưởng';

  if (!prev) {
    return [
      {
        id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        at: now,
        action: 'Tạo đơn hàng mới',
        newValue: `${next.orderQty} SP · ${next.unitPrice.toLocaleString('vi-VN')}đ`,
        note: changeNote,
      },
      ...history,
    ];
  }

  const diffs: Array<{ field: string; oldValue: string; newValue: string }> = [];
  if (prev.unitPrice !== next.unitPrice) {
    diffs.push({
      field: 'unitPrice',
      oldValue: `${prev.unitPrice.toLocaleString('vi-VN')}đ`,
      newValue: `${next.unitPrice.toLocaleString('vi-VN')}đ`,
    });
  }
  if (prev.orderQty !== next.orderQty) {
    diffs.push({
      field: 'orderQty',
      oldValue: `${prev.orderQty} SP`,
      newValue: `${next.orderQty} SP`,
    });
  }
  if ((prev.productName || '') !== (next.productName || '')) {
    diffs.push({ field: 'productName', oldValue: prev.productName, newValue: next.productName });
  }
  if ((prev.color || '') !== (next.color || '')) {
    diffs.push({ field: 'color', oldValue: prev.color, newValue: next.color });
  }
  if ((prev.vatRate ?? 0.08) !== (next.vatRate ?? 0.08)) {
    diffs.push({
      field: 'vatRate',
      oldValue: `${Math.round((prev.vatRate ?? 0.08) * 100)}%`,
      newValue: `${Math.round((next.vatRate ?? 0.08) * 100)}%`,
    });
  }
  if ((prev.vatInvoiceNumber || '') !== (next.vatInvoiceNumber || '')) {
    diffs.push({
      field: 'vatInvoiceNumber',
      oldValue: prev.vatInvoiceNumber || 'Chưa xuất',
      newValue: next.vatInvoiceNumber || 'Chưa xuất',
    });
  }
  if ((prev.items?.length || 0) !== (next.items?.length || 0)) {
    diffs.push({
      field: 'items',
      oldValue: `${prev.items?.length || 1} dòng SP`,
      newValue: `${next.items?.length || 1} dòng SP`,
    });
  }

  if (diffs.length > 0 || changeNote) {
    const newEntries: OrderChangeLogEntry[] = diffs.map((d) => ({
      id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      at: now,
      action: 'Cập nhật đơn hàng',
      field: d.field,
      oldValue: d.oldValue,
      newValue: d.newValue,
      note: changeNote,
      changedBy,
    }));
    if (newEntries.length === 0 && changeNote) {
      newEntries.push({
        id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        at: now,
        action: 'Điều chỉnh đơn hàng',
        note: changeNote,
        changedBy,
      });
    }
    return [...newEntries, ...history].slice(0, 80);
  }
  return history;
}

/**
 * Save (create or update) single order with optimistic concurrency & changeHistory audit trail
 */
export async function saveOrder(order: Order, options?: SaveOrderOptions): Promise<Order[]> {
  recentlyDeletedOrderIds.delete(order.id);
  persistDeletedOrderIds();

  const current = getLocalCachedOrders();
  const idx = current.findIndex((o) => o.id === order.id);
  const existing = idx >= 0 ? current[idx] : undefined;

  if (options?.createOnly && existing) {
    throw new Error(
      `Mã đơn #${order.id} đã tồn tại. Hệ thống đã chặn thao tác để tránh ghi đè đơn cũ.`
    );
  }

  if (
    options?.expectedVersion !== undefined &&
    existing &&
    (existing.version || 1) > options.expectedVersion
  ) {
    throw new Error(
      `Xung đột dữ liệu đồng thời trên đơn #${order.id}: Dữ liệu vừa được cập nhật ở thiết bị/tab khác (v${existing.version} > v${options.expectedVersion}). Vui lòng tải lại dữ liệu mới trước khi lưu!`
    );
  }

  const now = order.updatedAt || new Date().toISOString();
  const nextVersion = Math.max(existing?.version || 0, order.version || 0) + 1;
  const preliminary = recalculateOrder({ ...order, updatedAt: now }) as Order;
  const changeHistory = buildOrderChangeLogs(existing, preliminary, now, options?.changeNote, options?.operatorName);

  const orderWithTime: Order = recalculateOrder({
    ...preliminary,
    version: nextVersion,
    changeHistory,
    updatedAt: now,
  }) as Order;

  const updatedList =
    idx >= 0
      ? [...current.slice(0, idx), orderWithTime, ...current.slice(idx + 1)]
      : [orderWithTime, ...current];

  // A local cache check alone cannot protect against two staff members creating
  // an order at the same time. Create-only saves therefore use a Firestore
  // transaction that refuses to overwrite an existing document.
  if (options?.createOnly && !isNavigatorOffline()) {
    const docRef = doc(db, ORDERS_COLLECTION, orderWithTime.id);
    try {
      await runTransaction(db, async (transaction) => {
        const remote = await transaction.get(docRef);
        if (remote.exists()) {
          throw new Error(`Mã đơn #${orderWithTime.id} đã tồn tại. Không thể ghi đè đơn cũ.`);
        }
        transaction.set(docRef, stripUndefined(orderWithTime));
      });
      setLocalCachedOrders(updatedList);
      return getLocalCachedOrders();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${ORDERS_COLLECTION}/${orderWithTime.id}`);
      throw error;
    }
  }
  setLocalCachedOrders(updatedList);

  if (isNavigatorOffline()) {
    enqueueOfflineSync(ORDERS_COLLECTION, orderWithTime.id, orderWithTime, 'set');
    return getLocalCachedOrders();
  }

  const docRef = doc(db, ORDERS_COLLECTION, orderWithTime.id);
  try {
    await setDoc(docRef, stripUndefined(orderWithTime), { merge: true });
  } catch (error) {
    enqueueOfflineSync(ORDERS_COLLECTION, orderWithTime.id, orderWithTime, 'set');
    handleFirestoreError(error, OperationType.WRITE, `${ORDERS_COLLECTION}/${orderWithTime.id}`);
  }

  return getLocalCachedOrders();
}

/**
 * Delete order by id and return remaining order list
 */
export async function deleteOrder(orderId: string): Promise<Order[]> {
  recentlyDeletedOrderIds.add(orderId);
  persistDeletedOrderIds();

  const current = getLocalCachedOrders();
  const remaining = current.filter((o) => o.id !== orderId);
  setLocalCachedOrders(remaining);

  if (isNavigatorOffline()) {
    enqueueOfflineSync(ORDERS_COLLECTION, orderId, undefined, 'delete');
    return remaining;
  }

  try {
    const docRef = doc(db, ORDERS_COLLECTION, orderId);
    await deleteDoc(docRef);
  } catch (error) {
    enqueueOfflineSync(ORDERS_COLLECTION, orderId, undefined, 'delete');
    handleFirestoreError(error, OperationType.DELETE, `${ORDERS_COLLECTION}/${orderId}`);
  }

  return remaining;
}

/**
 * Update confirmation checkmark
 */
export async function toggleOrderConfirmation(orderId: string, isConfirmed: boolean): Promise<Order[]> {
  const current = getLocalCachedOrders();
  const target = current.find((o) => o.id === orderId);
  let updatedOrder: Order | undefined;
  const now = new Date().toISOString();
  if (target) {
    target.isConfirmed = isConfirmed;
    target.updatedAt = now;
    updatedOrder = recalculateOrder({ ...target, isConfirmed, updatedAt: now }) as Order;
    setLocalCachedOrders([...current]);
  }

  const payload = updatedOrder || { id: orderId, isConfirmed, updatedAt: now };
  if (isNavigatorOffline()) {
    enqueueOfflineSync(ORDERS_COLLECTION, orderId, payload, 'set');
    return getLocalCachedOrders();
  }

  const docRef = doc(db, ORDERS_COLLECTION, orderId);
  try {
    await setDoc(docRef, stripUndefined(payload), { merge: true });
  } catch (error) {
    enqueueOfflineSync(ORDERS_COLLECTION, orderId, payload, 'set');
    handleFirestoreError(error, OperationType.UPDATE, `${ORDERS_COLLECTION}/${orderId}`);
  }

  return getLocalCachedOrders();
}

/**
 * Batch update VAT status for all orders in a specific VAT batch (e.g. "Đợt 1")
 */
export async function batchUpdateVatStatus(
  batchName: string,
  status: Order['vatInvoiceStatus']
): Promise<Order[]> {
  const now = new Date().toISOString();
  const current = getLocalCachedOrders();
  const touched: Order[] = [];
  const updated = current.map((o) => {
    if (o.vatBatch === batchName) {
      const nextOrd = recalculateOrder({ ...o, vatInvoiceStatus: status, updatedAt: now }) as Order;
      touched.push(nextOrd);
      return nextOrd;
    }
    return o;
  });
  return upsertOrdersToFirestore(touched, updated);
}

/**
 * Replace all orders with an imported/restored list (awaitable chunked Firestore sync)
 */
export async function batchReplaceOrders(newOrders: Order[]): Promise<Order[]> {
  const current = getLocalCachedOrders();
  const newIds = new Set(newOrders.map((o) => o.id));
  current.forEach((o) => {
    if (!newIds.has(o.id)) {
      recentlyDeletedOrderIds.add(o.id);
    }
  });
  newOrders.forEach((o) => recentlyDeletedOrderIds.delete(o.id));
  persistDeletedOrderIds();

  const now = new Date().toISOString();
  const stamped = newOrders.map(
    (o) => recalculateOrder({ ...o, version: o.version || 1, updatedAt: o.updatedAt || now }) as Order
  );
  setLocalCachedOrders(stamped);

  if (isNavigatorOffline()) {
    stamped.forEach((o) => enqueueOfflineSync(ORDERS_COLLECTION, o.id, o, 'set'));
    return stamped;
  }

  try {
    const colRef = collection(db, ORDERS_COLLECTION);
    const snap = await getDocs(colRef);
    const deletes = snap.docs
      .filter((d) => !newIds.has(d.id))
      .map((d) => ({ type: 'delete' as const, ref: d.ref }));
    const sets = stamped.map((order) => ({
      type: 'set' as const,
      ref: doc(db, ORDERS_COLLECTION, order.id),
      data: stripUndefined(order),
    }));
    for (const chunk of chunkArray([...deletes, ...sets], 400)) {
      const batch = writeBatch(db);
      chunk.forEach((op) => {
        if (op.type === 'delete') batch.delete(op.ref);
        else batch.set(op.ref, op.data);
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, ORDERS_COLLECTION);
  }

  return stamped;
}

/**
 * Reset orders to empty state
 */
export async function resetToOriginalSeedData(): Promise<void> {
  const current = getLocalCachedOrders();
  current.forEach((o) => recentlyDeletedOrderIds.add(o.id));
  INITIAL_ORDERS.forEach((o) => recentlyDeletedOrderIds.add(o.id));
  persistDeletedOrderIds();
  setLocalCachedOrders([]);
  if (isNavigatorOffline()) return;
  try {
    const colRef = collection(db, ORDERS_COLLECTION);
    const snap = await getDocs(colRef);
    if (!snap.empty) {
      for (const docsChunk of chunkArray(snap.docs, 400)) {
        const batch = writeBatch(db);
        docsChunk.forEach((docSnap) => {
          recentlyDeletedOrderIds.add(docSnap.id);
          batch.delete(docSnap.ref);
        });
        await batch.commit();
      }
      persistDeletedOrderIds();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, ORDERS_COLLECTION);
  }
}

