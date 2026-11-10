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
export { INITIAL_CUSTOMERS };

const LOCAL_STORAGE_KEY = 'garment_customers_cache_v1';
const CUSTOMERS_COLLECTION = 'customers';

const DELETED_CUST_IDS_KEY = 'garment_deleted_customer_ids';

const recentlyDeletedCustomerIds: Set<string> = (() => {
  try {
    const raw = sessionStorage.getItem(DELETED_CUST_IDS_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set<string>(arr);
    }
  } catch {}
  return new Set<string>();
})();

function persistDeletedCustomerIds() {
  try {
    sessionStorage.setItem(DELETED_CUST_IDS_KEY, JSON.stringify(Array.from(recentlyDeletedCustomerIds)));
  } catch {}
}

export function getLocalCachedCustomers(): Customer[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return (parsed as Customer[]).filter(
          (c) => c.id !== 'KH001' && !c.name?.toLowerCase().includes('ngọc việt') && !recentlyDeletedCustomerIds.has(c.id)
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
      (c) => c.id !== 'KH001' && !c.name?.toLowerCase().includes('ngọc việt') && !recentlyDeletedCustomerIds.has(c.id)
    );
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(sanitized));
  } catch (e) {
    console.error('Failed to save to localStorage customers cache', e);
  }
}

export async function loadSampleCustomers(): Promise<void> {
  recentlyDeletedCustomerIds.clear();
  persistDeletedCustomerIds();
  setLocalCachedCustomers(INITIAL_CUSTOMERS);
  try {
    const colRef = collection(db, CUSTOMERS_COLLECTION);
    const snap = await getDocs(colRef);
    const batch = writeBatch(db);
    snap.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
    for (const cust of INITIAL_CUSTOMERS) {
      const docRef = doc(db, CUSTOMERS_COLLECTION, cust.id);
      batch.set(docRef, cust);
    }
    await batch.commit();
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
        const cached = getLocalCachedCustomers();
        const map = new Map<string, Customer>();
        cached.forEach((c) => {
          if (!recentlyDeletedCustomerIds.has(c.id) && c.id !== 'KH001' && !c.name?.toLowerCase().includes('ngọc việt')) {
            map.set(c.id, c);
          }
        });

        if (!snapshot.empty) {
          snapshot.forEach((docSnap) => {
            const c = docSnap.data() as Customer;
            if (recentlyDeletedCustomerIds.has(c.id)) {
              deleteDoc(docSnap.ref).catch(() => {});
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
  const updated = idx >= 0
    ? [...current.slice(0, idx), customer, ...current.slice(idx + 1)]
    : [...current, customer];
  setLocalCachedCustomers(updated);

  const docRef = doc(db, CUSTOMERS_COLLECTION, customer.id);
  setDoc(docRef, customer, { merge: true }).catch((err) => {
    console.warn('Failed to sync customer to Firestore:', err);
  });
  return updated;
}

export async function deleteCustomer(customerId: string): Promise<Customer[]> {
  recentlyDeletedCustomerIds.add(customerId);
  persistDeletedCustomerIds();
  const current = getLocalCachedCustomers();
  const remaining = current.filter((c) => c.id !== customerId);
  setLocalCachedCustomers(remaining);

  try {
    const docRef = doc(db, CUSTOMERS_COLLECTION, customerId);
    await deleteDoc(docRef);
  } catch (err) {
    console.warn('Failed to delete customer from Firestore:', err);
  }
  return remaining;
}

export async function batchReplaceCustomers(newCustomers: Customer[]): Promise<Customer[]> {
  newCustomers.forEach((c) => recentlyDeletedCustomerIds.delete(c.id));
  persistDeletedCustomerIds();
  setLocalCachedCustomers(newCustomers);

  // Background Firestore sync - zero latency for UI
  (async () => {
    try {
      const batch = writeBatch(db);
      for (const cust of newCustomers) {
        const docRef = doc(db, CUSTOMERS_COLLECTION, cust.id);
        batch.set(docRef, cust, { merge: true });
      }
      await batch.commit();
    } catch (err) {
      console.warn('Batch replace customers to Firestore failed, local cache updated:', err);
    }
  })();

  return newCustomers;
}

export async function resetToOriginalSeedCustomers(): Promise<void> {
  const current = getLocalCachedCustomers();
  current.forEach((c) => recentlyDeletedCustomerIds.add(c.id));
  INITIAL_CUSTOMERS.forEach((c) => recentlyDeletedCustomerIds.add(c.id));
  persistDeletedCustomerIds();
  setLocalCachedCustomers([]);
  try {
    const colRef = collection(db, CUSTOMERS_COLLECTION);
    const snap = await getDocs(colRef);
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.forEach((docSnap) => {
        recentlyDeletedCustomerIds.add(docSnap.id);
        batch.delete(docSnap.ref);
      });
      persistDeletedCustomerIds();
      await batch.commit();
    }
  } catch (err) {
    console.warn('Reset customers in Firestore failed, local cache cleared:', err);
  }
}



