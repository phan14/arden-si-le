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
import { Contract } from '../types/order';
import { INITIAL_SAMPLE_CONTRACTS } from '../data/seedContracts';
export { INITIAL_SAMPLE_CONTRACTS };

const CONTRACTS_STORAGE_KEY = 'garment_contracts_cache_v1';
const CONTRACTS_COLLECTION = 'contracts';

export function getLocalCachedContracts(): Contract[] {
  try {
    const raw = localStorage.getItem(CONTRACTS_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return (parsed as Contract[]).filter(
          (c) => c.customerCode !== 'KH001' && !c.customerName?.toLowerCase().includes('ngọc việt') && !c.companyName?.toLowerCase().includes('ngọc việt')
        );
      }
    }
  } catch (e) {
    console.error('Failed to parse local contract cache', e);
  }
  return INITIAL_SAMPLE_CONTRACTS;
}

export function setLocalCachedContracts(contracts: Contract[]) {
  try {
    const sanitized = contracts.filter(
      (c) => c.customerCode !== 'KH001' && !c.customerName?.toLowerCase().includes('ngọc việt') && !c.companyName?.toLowerCase().includes('ngọc việt')
    );
    localStorage.setItem(CONTRACTS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch (e) {
    console.error('Failed to set local contract cache', e);
  }
}

export async function saveContract(contract: Contract): Promise<void> {
  const now = new Date().toISOString();
  const updatedContract: Contract = {
    ...contract,
    updatedAt: now,
    createdAt: contract.createdAt || now,
  };

  // Update local cache immediately
  const existing = getLocalCachedContracts();
  const idx = existing.findIndex((c) => c.id === updatedContract.id);
  let newList: Contract[];
  if (idx >= 0) {
    newList = [...existing.slice(0, idx), updatedContract, ...existing.slice(idx + 1)];
  } else {
    newList = [updatedContract, ...existing];
  }
  setLocalCachedContracts(newList);

  // Firestore write
  try {
    const docRef = doc(db, CONTRACTS_COLLECTION, updatedContract.id);
    await setDoc(docRef, updatedContract, { merge: true });
  } catch (err) {
    console.warn('Failed to save contract to Firestore:', err);
  }
}

export async function deleteContract(contractId: string): Promise<void> {
  const existing = getLocalCachedContracts();
  const filtered = existing.filter((c) => c.id !== contractId);
  setLocalCachedContracts(filtered);

  try {
    const docRef = doc(db, CONTRACTS_COLLECTION, contractId);
    await deleteDoc(docRef);
  } catch (err) {
    console.warn('Failed to delete contract from Firestore:', err);
  }
}

export function subscribeContracts(onContractsUpdated: (contracts: Contract[]) => void): () => void {
  const initial = getLocalCachedContracts();
  setLocalCachedContracts(initial);
  onContractsUpdated(initial);

  let unsubscribe = () => {};
  try {
    const colRef = collection(db, CONTRACTS_COLLECTION);
    unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        if (!snapshot.empty) {
          const cloudContracts: Contract[] = [];
          snapshot.forEach((docSnap) => {
            const c = docSnap.data() as Contract;
            if (c.customerCode !== 'KH001' && !c.customerName?.toLowerCase().includes('ngọc việt') && !c.companyName?.toLowerCase().includes('ngọc việt')) {
              cloudContracts.push(c);
            } else {
              deleteDoc(docSnap.ref).catch(() => {});
            }
          });

          // Sort by creation date
          cloudContracts.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setLocalCachedContracts(cloudContracts);
          onContractsUpdated(cloudContracts);
        } else {
          onContractsUpdated(getLocalCachedContracts());
        }
      },
      (err) => {
        console.warn('Contracts snapshot listener notice:', err);
        onContractsUpdated(getLocalCachedContracts());
      }
    );
  } catch (err) {
    console.warn('Subscribe contracts error:', err);
    onContractsUpdated(getLocalCachedContracts());
  }

  return () => unsubscribe();
}

export async function loadSampleContracts(): Promise<void> {
  setLocalCachedContracts(INITIAL_SAMPLE_CONTRACTS);
  try {
    const colRef = collection(db, CONTRACTS_COLLECTION);
    const snap = await getDocs(colRef);
    const batch = writeBatch(db);
    snap.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
    for (const contract of INITIAL_SAMPLE_CONTRACTS) {
      const docRef = doc(db, CONTRACTS_COLLECTION, contract.id);
      batch.set(docRef, contract);
    }
    await batch.commit();
  } catch (e) {
    console.warn('Failed to save sample contracts to Firestore', e);
  }
}

export async function resetToOriginalSeedContracts(): Promise<void> {
  setLocalCachedContracts([]);
  try {
    const colRef = collection(db, CONTRACTS_COLLECTION);
    const snap = await getDocs(colRef);
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
    }
  } catch (e) {
    console.warn('Reset sample contracts error:', e);
  }
}


