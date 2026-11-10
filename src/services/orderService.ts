import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  onSnapshot,
  getDocs,
  writeBatch
} from 'firebase/firestore';
import { db } from '../firebase';
import { Order } from '../types/order';
import { INITIAL_ORDERS } from '../data/seedOrders';

const LOCAL_STORAGE_KEY = 'garment_orders_cache_v2';
const ORDERS_COLLECTION = 'orders';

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

import { recalculateOrder } from '../utils/orderCalculations';

const DELETED_IDS_STORAGE_KEY = 'garment_deleted_order_ids';

const recentlyDeletedOrderIds: Set<string> = (() => {
  try {
    const raw = sessionStorage.getItem(DELETED_IDS_STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set<string>(arr);
    }
  } catch {}
  return new Set<string>();
})();

function persistDeletedOrderIds() {
  try {
    sessionStorage.setItem(DELETED_IDS_STORAGE_KEY, JSON.stringify(Array.from(recentlyDeletedOrderIds)));
  } catch {}
}

export function getLocalCachedOrders(): Order[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return (parsed as Order[])
          .filter((o) => o.customerCode !== 'KH001' && !o.customerName?.toLowerCase().includes('ngọc việt') && !recentlyDeletedOrderIds.has(o.id))
          .map((o) => recalculateOrder(o) as Order);
      }
    }
  } catch (e) {
    console.error('Failed to parse localStorage cache', e);
  }
  return INITIAL_ORDERS;
}

export function setLocalCachedOrders(orders: Order[]) {
  try {
    const sanitized = orders
      .filter((o) => o.customerCode !== 'KH001' && !o.customerName?.toLowerCase().includes('ngọc việt') && !recentlyDeletedOrderIds.has(o.id))
      .map((o) => recalculateOrder(o) as Order);
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(sanitized));
  } catch (e) {
    console.error('Failed to save to localStorage cache', e);
  }
}

/**
 * Seed sample orders helper
 */
export async function loadSampleOrders(): Promise<Order[]> {
  recentlyDeletedOrderIds.clear();
  persistDeletedOrderIds();
  const now = new Date().toISOString();
  const stamped = INITIAL_ORDERS.map((o) => recalculateOrder({ ...o, updatedAt: now }) as Order);
  setLocalCachedOrders(stamped);
  try {
    const colRef = collection(db, ORDERS_COLLECTION);
    const snap = await getDocs(colRef);
    const batch = writeBatch(db);
    snap.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
    for (const order of stamped) {
      const docRef = doc(db, ORDERS_COLLECTION, order.id);
      batch.set(docRef, order);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, ORDERS_COLLECTION);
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
        const firestoreList: Order[] = [];
        if (!snapshot.empty) {
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Order;
            if (recentlyDeletedOrderIds.has(raw.id)) {
              deleteDoc(docSnap.ref).catch(() => {});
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

        // Keep all valid cached orders that have not been deleted
        cached.forEach((o) => {
          if (recentlyDeletedOrderIds.has(o.id)) return;
          map.set(o.id, recalculateOrder(o) as Order);
        });

        // Overlay Firestore orders, respecting newest updatedAt timestamp
        firestoreList.forEach((fOrder) => {
          if (recentlyDeletedOrderIds.has(fOrder.id)) return;
          const localOrder = map.get(fOrder.id);
          const recalculated = recalculateOrder(fOrder) as Order;
          if (localOrder) {
            const fTime = fOrder.updatedAt ? new Date(fOrder.updatedAt).getTime() : 0;
            const lTime = localOrder.updatedAt ? new Date(localOrder.updatedAt).getTime() : 0;
            const preferLocal = lTime >= fTime;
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
        if (onStatusChange) onStatusChange(true);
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

/**
 * Save (create or update) single order and return updated order list
 */
export async function saveOrder(order: Order): Promise<Order[]> {
  recentlyDeletedOrderIds.delete(order.id);
  persistDeletedOrderIds();

  const now = order.updatedAt || new Date().toISOString();
  const orderWithTime: Order = recalculateOrder({ ...order, updatedAt: now }) as Order;

  // Update local cache immediately for zero latency
  const current = getLocalCachedOrders();
  const idx = current.findIndex((o) => o.id === orderWithTime.id);
  const updatedList = idx >= 0
    ? [...current.slice(0, idx), orderWithTime, ...current.slice(idx + 1)]
    : [orderWithTime, ...current];
  setLocalCachedOrders(updatedList);

  // Sync to Firestore
  const docRef = doc(db, ORDERS_COLLECTION, orderWithTime.id);
  setDoc(docRef, orderWithTime, { merge: true }).catch((error) => {
    handleFirestoreError(error, OperationType.WRITE, `${ORDERS_COLLECTION}/${orderWithTime.id}`);
  });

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

  try {
    const docRef = doc(db, ORDERS_COLLECTION, orderId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${ORDERS_COLLECTION}/${orderId}`);
  }

  return remaining;
}

/**
 * Update confirmation checkmark - uses setDoc with merge:true to guarantee creation if document doesn't exist yet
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

  const docRef = doc(db, ORDERS_COLLECTION, orderId);
  setDoc(docRef, { ...(updatedOrder || {}), isConfirmed, updatedAt: now }, { merge: true }).catch((error) => {
    handleFirestoreError(error, OperationType.UPDATE, `${ORDERS_COLLECTION}/${orderId}`);
  });

  return getLocalCachedOrders();
}

/**
 * Batch update VAT status for all orders in a specific VAT batch (e.g. "Đợt 1")
 */
export async function batchUpdateVatStatus(batchName: string, status: Order['vatInvoiceStatus']): Promise<Order[]> {
  const now = new Date().toISOString();
  const current = getLocalCachedOrders();
  const updated = current.map((o) => {
    if (o.vatBatch === batchName) {
      return recalculateOrder({ ...o, vatInvoiceStatus: status, updatedAt: now }) as Order;
    }
    return o;
  });
  setLocalCachedOrders(updated);

  try {
    const colRef = collection(db, ORDERS_COLLECTION);
    const snap = await getDocs(colRef);
    const batch = writeBatch(db);
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Order;
      if (data.vatBatch === batchName) {
        batch.update(docSnap.ref, { vatInvoiceStatus: status, updatedAt: now });
      }
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ORDERS_COLLECTION);
  }

  return getLocalCachedOrders();
}

/**
 * Replace all orders with an imported list (e.g. from Google Sheet sync)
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
  const stamped = newOrders.map((o) => recalculateOrder({ ...o, updatedAt: o.updatedAt || now }) as Order);
  setLocalCachedOrders(stamped);

  // Background Firestore sync - zero latency for UI
  (async () => {
    try {
      const colRef = collection(db, ORDERS_COLLECTION);
      const snap = await getDocs(colRef);
      const batch = writeBatch(db);
      snap.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      for (const order of stamped) {
        const docRef = doc(db, ORDERS_COLLECTION, order.id);
        batch.set(docRef, order);
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, ORDERS_COLLECTION);
    }
  })();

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
  try {
    const colRef = collection(db, ORDERS_COLLECTION);
    const snap = await getDocs(colRef);
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.forEach((docSnap) => {
        recentlyDeletedOrderIds.add(docSnap.id);
        batch.delete(docSnap.ref);
      });
      persistDeletedOrderIds();
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, ORDERS_COLLECTION);
  }
}

