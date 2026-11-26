import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
  writeBatch
} from 'firebase/firestore';
import { db } from '../firebase';
import { Customer } from '../types/order';
import { INITIAL_CUSTOMERS } from '../data/seedCustomers';
import { stripUndefined } from '../utils/firestoreSanitize';
import { chunkArray } from '../utils/orderCalculations';
import {
  enqueueOfflineSync,
  getOfflineSyncQueue,
  isNavigatorOffline,
} from './orderService';
import {
  getCollectionCacheSync,
  setCollectionCache,
  hasCollectionCache,
} from '../utils/localCacheDb';
export { INITIAL_CUSTOMERS };

export const CUSTOMERS_CACHE_KEY = 'garment_customers_cache_v1';
const CUSTOMERS_COLLECTION = 'customers';

const DELETED_CUST_IDS_KEY = 'garment_deleted_customer_ids';

const recentlyDeletedCustomerIds: Set<string> = (() => {
  try {
    const raw =
      localStorage.getItem(DELETED_CUST_IDS_KEY) ||
      sessionStorage.getItem(DELETED_CUST_IDS_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set<string>(arr);
    }
  } catch {}
  return new Set<string>();
})();

function persistDeletedCustomerIds() {
  try {
    localStorage.setItem(
      DELETED_CUST_IDS_KEY,
      JSON.stringify(Array.from(recentlyDeletedCustomerIds))
    );
  } catch {}
}

export function getLocalCachedCustomers(): Customer[] {
  try {
    if (hasCollectionCache(CUSTOMERS_CACHE_KEY)) {
      const parsed = getCollectionCacheSync<Customer[]>(CUSTOMERS_CACHE_KEY);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (c) =>
            c.id !== 'KH001' &&
            !c.name?.toLowerCase().includes('ngọc việt') &&
            !recentlyDeletedCustomerIds.has(c.id)
        );
      }
    }
  } catch (e) {
    console.error('Failed to parse localStorage customers cache', e);
  }
  return INITIAL_CUSTOMERS;
}

export function setLocalCachedCustomers(customers: Customer[]) {
  try {
    const sanitized = customers.filter(
      (c) =>
        c.id !== 'KH001' &&
        !c.name?.toLowerCase().includes('ngọc việt') &&
        !recentlyDeletedCustomerIds.has(c.id)
    );
    setCollectionCache(CUSTOMERS_CACHE_KEY, sanitized);
  } catch (e) {
    console.error('Failed to save to localStorage customers cache', e);
  }
}

export async function loadSampleCustomers(): Promise<void> {
  recentlyDeletedCustomerIds.clear();
  persistDeletedCustomerIds();
  setLocalCachedCustomers(INITIAL_CUSTOMERS);
  if (isNavigatorOffline()) return;
  try {
    const colRef = collection(db, CUSTOMERS_COLLECTION);
    const snap = await getDocs(colRef);
    const deletes = snap.docs.map((d) => ({ type: 'delete' as const, ref: d.ref }));
    const sets = INITIAL_CUSTOMERS.map((cust) => ({
      type: 'set' as const,
      ref: doc(db, CUSTOMERS_COLLECTION, cust.id),
      data: stripUndefined(cust),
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
    console.warn('Failed to save sample customers to Firestore', error);
  }
}

export function subscribeCustomers(onCustomersUpdated: (customers: Customer[]) => void): () => void {
  let unsubscribe = () => {};
  try {
    const colRef = collection(db, CUSTOMERS_COLLECTION);
    unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const pendingDeleteIds = new Set(
          getOfflineSyncQueue()
            .filter((q) => q.collection === CUSTOMERS_COLLECTION && q.operation === 'delete')
            .map((q) => q.docId)
        );
        const cached = getLocalCachedCustomers();
        const map = new Map<string, Customer>();
        cached.forEach((c) => {
          if (
            !recentlyDeletedCustomerIds.has(c.id) &&
            !pendingDeleteIds.has(c.id) &&
            c.id !== 'KH001' &&
            !c.name?.toLowerCase().includes('ngọc việt')
          ) {
            map.set(c.id, c);
          }
        });

        if (!snapshot.empty) {
          snapshot.forEach((docSnap) => {
            const c = docSnap.data() as Customer;
            if (recentlyDeletedCustomerIds.has(c.id) || pendingDeleteIds.has(c.id)) {
              if (!isNavigatorOffline()) deleteDoc(docSnap.ref).catch(() => {});
              return;
            }
            if (c.id !== 'KH001' && !c.name?.toLowerCase().includes('ngọc việt')) {
              map.set(c.id, c);
            } else {
              deleteDoc(docSnap.ref).catch(() => {});
            }
          });
        }
        const list = Array.from(map.values()).sort((a, b) => a.id.localeCompare(b.id));
        setLocalCachedCustomers(list);
        onCustomersUpdated(list);
      },
      (err) => {
        console.warn('Customers Firestore listener error:', err);
        onCustomersUpdated(getLocalCachedCustomers());
      }
    );
  } catch (err) {
    console.warn('Error starting customer listener:', err);
    onCustomersUpdated(getLocalCachedCustomers());
  }

  return () => {
    unsubscribe();
  };
}

export async function saveCustomer(customer: Customer): Promise<Customer[]> {
  recentlyDeletedCustomerIds.delete(customer.id);
  persistDeletedCustomerIds();
  const current = getLocalCachedCustomers();
  const idx = current.findIndex((c) => c.id === customer.id);
  const updated =
    idx >= 0
      ? [...current.slice(0, idx), customer, ...current.slice(idx + 1)]
      : [...current, customer];
  setLocalCachedCustomers(updated);

  if (isNavigatorOffline()) {
    enqueueOfflineSync(CUSTOMERS_COLLECTION, customer.id, customer, 'set');
    return updated;
  }

  const docRef = doc(db, CUSTOMERS_COLLECTION, customer.id);
  try {
    await setDoc(docRef, stripUndefined(customer), { merge: true });
  } catch (err) {
    enqueueOfflineSync(CUSTOMERS_COLLECTION, customer.id, customer, 'set');
    console.warn('Failed to sync customer to Firestore:', err);
  }
  return updated;
}

export async function deleteCustomer(customerId: string): Promise<Customer[]> {
  recentlyDeletedCustomerIds.add(customerId);
  persistDeletedCustomerIds();
  const current = getLocalCachedCustomers();
  const remaining = current.filter((c) => c.id !== customerId);
  setLocalCachedCustomers(remaining);

  if (isNavigatorOffline()) {
    enqueueOfflineSync(CUSTOMERS_COLLECTION, customerId, undefined, 'delete');
    return remaining;
  }

  try {
    const docRef = doc(db, CUSTOMERS_COLLECTION, customerId);
    await deleteDoc(docRef);
  } catch (err) {
    enqueueOfflineSync(CUSTOMERS_COLLECTION, customerId, undefined, 'delete');
    console.warn('Failed to delete customer from Firestore:', err);
  }
  return remaining;
}

export async function batchReplaceCustomers(newCustomers: Customer[]): Promise<Customer[]> {
  newCustomers.forEach((c) => recentlyDeletedCustomerIds.delete(c.id));
  persistDeletedCustomerIds();
  setLocalCachedCustomers(newCustomers);

  if (isNavigatorOffline()) {
    newCustomers.forEach((c) => enqueueOfflineSync(CUSTOMERS_COLLECTION, c.id, c, 'set'));
    return newCustomers;
  }

  try {
    const colRef = collection(db, CUSTOMERS_COLLECTION);
    const snap = await getDocs(colRef);
    const newIds = new Set(newCustomers.map((c) => c.id));
    const deletes = snap.docs
      .filter((d) => !newIds.has(d.id))
      .map((d) => ({ type: 'delete' as const, ref: d.ref }));
    const sets = newCustomers.map((cust) => ({
      type: 'set' as const,
      ref: doc(db, CUSTOMERS_COLLECTION, cust.id),
      data: stripUndefined(cust),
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
    console.warn('Batch replace customers to Firestore failed, local cache updated:', err);
  }

  return newCustomers;
}

export async function resetToOriginalSeedCustomers(): Promise<void> {
  const current = getLocalCachedCustomers();
  current.forEach((c) => recentlyDeletedCustomerIds.add(c.id));
  INITIAL_CUSTOMERS.forEach((c) => recentlyDeletedCustomerIds.add(c.id));
  persistDeletedCustomerIds();
  setLocalCachedCustomers([]);
  if (isNavigatorOffline()) return;
  try {
    const colRef = collection(db, CUSTOMERS_COLLECTION);
    const snap = await getDocs(colRef);
    if (!snap.empty) {
      for (const docsChunk of chunkArray(snap.docs, 400)) {
        const batch = writeBatch(db);
        docsChunk.forEach((docSnap) => {
          recentlyDeletedCustomerIds.add(docSnap.id);
          batch.delete(docSnap.ref);
        });
        await batch.commit();
      }
      persistDeletedCustomerIds();
    }
  } catch (err) {
    console.warn('Reset customers in Firestore failed, local cache cleared:', err);
  }
}



