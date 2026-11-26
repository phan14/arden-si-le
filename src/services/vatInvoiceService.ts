import {
  collection,
  doc,
  setDoc,
  onSnapshot,
  getDocs,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { Customer, Order, UserRole, VatInvoice } from '../types/order';
import { stripUndefined } from '../utils/firestoreSanitize';
import { normalizeCustomerCode } from '../utils/customerProductUtils';
import { chunkArray, recalculateOrder } from '../utils/orderCalculations';
import {
  getLocalCachedOrders,
  upsertOrdersToFirestore,
  enqueueOfflineSync,
  isNavigatorOffline,
} from './orderService';
import {
  getCollectionCacheSync,
  setCollectionCache,
} from '../utils/localCacheDb';

export const VAT_CACHE_KEY = 'garment_vat_invoices_cache_v1';
const VAT_COLLECTION = 'vat_invoices';

export function getLocalCachedVatInvoices(): VatInvoice[] {
  try {
    const parsed = getCollectionCacheSync<VatInvoice[]>(VAT_CACHE_KEY);
    if (Array.isArray(parsed)) {
      return [...parsed].sort((a, b) =>
        (b.issuedAt || b.createdAt).localeCompare(a.issuedAt || a.createdAt)
      );
    }
  } catch (e) {
    console.error('Failed to parse VAT invoices cache', e);
  }
  return [];
}

export function setLocalCachedVatInvoices(invoices: VatInvoice[]) {
  try {
    const sorted = [...invoices].sort((a, b) =>
      (b.issuedAt || b.createdAt).localeCompare(a.issuedAt || a.createdAt)
    );
    setCollectionCache(VAT_CACHE_KEY, sorted);
  } catch (e) {
    console.error('Failed to save VAT invoices cache', e);
  }
}

export function subscribeVatInvoices(
  onUpdated: (invoices: VatInvoice[]) => void
): () => void {
  let unsubscribe = () => {};
  try {
    const colRef = collection(db, VAT_COLLECTION);
    unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const cached = getLocalCachedVatInvoices();
        const map = new Map<string, VatInvoice>();
        cached.forEach((inv) => map.set(inv.id, inv));

        if (!snapshot.empty) {
          snapshot.forEach((docSnap) => {
            const inv = docSnap.data() as VatInvoice;
            if (inv?.id) map.set(inv.id, inv);
          });
        }

        const list = Array.from(map.values()).sort((a, b) =>
          (b.issuedAt || b.createdAt).localeCompare(a.issuedAt || a.createdAt)
        );
        setLocalCachedVatInvoices(list);
        onUpdated(list);
      },
      (err) => {
        console.warn('VAT invoices Firestore listener error:', err);
        onUpdated(getLocalCachedVatInvoices());
      }
    );
  } catch (err) {
    console.warn('Error starting VAT invoices listener:', err);
    onUpdated(getLocalCachedVatInvoices());
  }
  return () => unsubscribe();
}

export interface VatValidationResult {
  valid: boolean;
  errors: string[];
  subtotal: number;
  vatAmount: number;
  totalWithVat: number;
  effectiveVatRate: number;
  customerCode: string;
  customerName: string;
}

/**
 * Validates that selected orders can be merged into a single VAT invoice:
 * - At least 1 order
 * - No cancelled orders
 * - No order already issued in an active VAT invoice
 * - All orders belong to the SAME customer (matching customerCode or normalized name)
 */
export function validateVatMergeOrders(
  selectedOrders: Order[],
  existingInvoices: VatInvoice[] = []
): VatValidationResult {
  const errors: string[] = [];

  if (!selectedOrders || selectedOrders.length === 0) {
    errors.push('Vui lòng chọn ít nhất 1 đơn hàng để gộp xuất VAT.');
    return {
      valid: false,
      errors,
      subtotal: 0,
      vatAmount: 0,
      totalWithVat: 0,
      effectiveVatRate: 0.08,
      customerCode: '',
      customerName: '',
    };
  }

  const cancelled = selectedOrders.filter((o) => o.inputStatus === 'Đã hủy');
  if (cancelled.length > 0) {
    errors.push(`Không thể xuất VAT cho đơn đã hủy: ${cancelled.map((o) => o.id).join(', ')}`);
  }

  // Check duplicate issuance across active invoices or order status
  const activeIssuedOrderIds = new Set<string>();
  existingInvoices
    .filter((inv) => inv.status === 'Đã xuất VAT')
    .forEach((inv) => inv.orderIds.forEach((id) => activeIssuedOrderIds.add(id)));

  const alreadyIssued = selectedOrders.filter(
    (o) => o.vatInvoiceStatus === 'Đã xuất gộp' || activeIssuedOrderIds.has(o.id)
  );
  if (alreadyIssued.length > 0) {
    errors.push(
      `Các đơn sau đã xuất VAT trước đó (chống xuất trùng): ${alreadyIssued.map((o) => o.id).join(', ')}`
    );
  }

  // Single-customer / legal entity consistency validation
  const firstOrder = selectedOrders[0];
  const firstNormCode = normalizeCustomerCode(firstOrder.customerCode);
  const firstLowerName = (firstOrder.customerName || '').trim().toLowerCase();

  const mismatched = selectedOrders.filter((o) => {
    const nCode = normalizeCustomerCode(o.customerCode);
    const lName = (o.customerName || '').trim().toLowerCase();
    if (firstNormCode && nCode) return firstNormCode !== nCode;
    return firstLowerName !== lName;
  });

  if (mismatched.length > 0) {
    errors.push(
      `Các đơn gộp phải thuộc CÙNG MỘT KHÁCH HÀNG / Pháp nhân xuất hóa đơn. Đơn khác khách: ${mismatched.map((o) => `${o.id} (${o.customerName})`).join(', ')}`
    );
  }

  let subtotal = 0;
  let vatAmount = 0;
  selectedOrders.forEach((o) => {
    const sub = o.actualTotal > 0 ? o.actualTotal : o.estimatedTotal;
    subtotal += sub;
    vatAmount += o.vatAmount > 0 ? o.vatAmount : Math.round(sub * (o.vatRate ?? 0.08));
  });

  const totalWithVat = subtotal + vatAmount;
  const effectiveVatRate =
    subtotal > 0 ? Number((vatAmount / subtotal).toFixed(4)) : (firstOrder.vatRate ?? 0.08);

  return {
    valid: errors.length === 0,
    errors,
    subtotal,
    vatAmount,
    totalWithVat,
    effectiveVatRate,
    customerCode: firstOrder.customerCode,
    customerName: firstOrder.customerName,
  };
}

export interface CreateVatInvoiceInput {
  orders: Order[];
  customer?: Customer;
  invoiceNumber: string;
  issuedAt: string;
  vatBatchName?: string;
  notes?: string;
  createdBy: string;
  role: UserRole;
  status?: 'Nháp' | 'Đã xuất VAT';
}

/**
 * Creates a VatInvoice record linking selected orders WITHOUT mutating order payment/debt balances.
 */
export async function createVatInvoice(
  input: CreateVatInvoiceInput,
  existingInvoices: VatInvoice[] = getLocalCachedVatInvoices()
): Promise<{ invoice: VatInvoice; invoices: VatInvoice[]; orders: Order[] }> {
  const validation = validateVatMergeOrders(input.orders, existingInvoices);
  if (!validation.valid) {
    throw new Error(validation.errors[0]);
  }

  const now = new Date().toISOString();
  const status = input.status || 'Đã xuất VAT';
  const invoiceId = `VAT-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

  const invoice: VatInvoice = {
    id: invoiceId,
    invoiceNumber: input.invoiceNumber.trim() || `HDVAT-${new Date().getFullYear()}-${String(existingInvoices.length + 1).padStart(3, '0')}`,
    issuedAt: input.issuedAt || new Date().toISOString().slice(0, 10),
    customerCode: validation.customerCode,
    customerName: validation.customerName,
    customerCompanyName: input.customer?.companyName || validation.customerName,
    customerTaxCode: input.customer?.taxCode || '',
    customerAddress: input.customer?.address || '',
    orderIds: input.orders.map((o) => o.id),
    vatBatchName: input.vatBatchName?.trim() || input.orders[0]?.vatBatch || 'Gộp VAT',
    subtotal: validation.subtotal,
    vatRate: validation.effectiveVatRate,
    vatAmount: validation.vatAmount,
    totalWithVat: validation.totalWithVat,
    status,
    createdBy: input.createdBy,
    notes: input.notes?.trim() || undefined,
    history: [
      {
        action: status === 'Đã xuất VAT' ? 'Lập & phát hành hóa đơn VAT gộp' : 'Lưu nháp hóa đơn VAT gộp',
        by: input.createdBy,
        role: input.role,
        at: now,
        note: `Gộp ${input.orders.length} đơn: ${input.orders.map((o) => o.id).join(', ')}`,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  const nextInvoices = [invoice, ...existingInvoices];
  setLocalCachedVatInvoices(nextInvoices);
  if (isNavigatorOffline()) {
    enqueueOfflineSync(VAT_COLLECTION, invoice.id, invoice, 'set');
  } else {
    try {
      await setDoc(doc(db, VAT_COLLECTION, invoice.id), stripUndefined(invoice));
    } catch (err) {
      enqueueOfflineSync(VAT_COLLECTION, invoice.id, invoice, 'set');
      console.warn('Failed to save VAT invoice to Firestore:', err);
    }
  }

  let latestOrders = getLocalCachedOrders();
  if (status === 'Đã xuất VAT') {
    const touchedIds = new Set(input.orders.map((o) => o.id));
    const touchedOrders: Order[] = [];
    const merged = latestOrders.map((o) => {
      if (touchedIds.has(o.id)) {
        const nextOrd = recalculateOrder({
          ...o,
          vatInvoiceStatus: 'Đã xuất gộp',
          vatInvoiceId: invoice.id,
          vatInvoiceNumber: invoice.invoiceNumber,
          vatBatch: input.vatBatchName?.trim() || o.vatBatch,
          updatedAt: now,
        }) as Order;
        touchedOrders.push(nextOrd);
        return nextOrd;
      }
      return o;
    });
    latestOrders = await upsertOrdersToFirestore(touchedOrders, merged);
  }

  return {
    invoice,
    invoices: nextInvoices,
    orders: latestOrders,
  };
}

export async function cancelVatInvoice(
  invoiceId: string,
  operatorName: string,
  role: UserRole,
  reason: string
): Promise<{ invoices: VatInvoice[]; orders: Order[] }> {
  const invoices = getLocalCachedVatInvoices();
  const target = invoices.find((inv) => inv.id === invoiceId);
  if (!target) throw new Error('Không tìm thấy hóa đơn VAT.');
  if (target.status === 'Đã hủy') return { invoices, orders: getLocalCachedOrders() };

  const now = new Date().toISOString();
  const updatedInvoice: VatInvoice = {
    ...target,
    status: 'Đã hủy',
    updatedAt: now,
    history: [
      ...target.history,
      {
        action: 'Hủy hóa đơn VAT & mở khóa đơn hàng',
        by: operatorName,
        role,
        at: now,
        note: reason || 'Hủy xuất gộp để điều chỉnh',
      },
    ],
  };

  const nextInvoices = invoices.map((inv) => (inv.id === invoiceId ? updatedInvoice : inv));
  setLocalCachedVatInvoices(nextInvoices);
  if (isNavigatorOffline()) {
    enqueueOfflineSync(VAT_COLLECTION, updatedInvoice.id, updatedInvoice, 'set');
  } else {
    try {
      await setDoc(doc(db, VAT_COLLECTION, updatedInvoice.id), stripUndefined(updatedInvoice), {
        merge: true,
      });
    } catch (err) {
      enqueueOfflineSync(VAT_COLLECTION, updatedInvoice.id, updatedInvoice, 'set');
      console.warn('Failed to update cancelled VAT invoice:', err);
    }
  }

  const allOrders = getLocalCachedOrders();
  const targetOrderIds = new Set(target.orderIds);
  const touchedOrders: Order[] = [];
  const mergedOrders = allOrders.map((ord) => {
    if (targetOrderIds.has(ord.id) && ord.vatInvoiceId === invoiceId) {
      const nextOrd = recalculateOrder({
        ...ord,
        vatInvoiceStatus: 'Chờ xuất gộp',
        vatInvoiceId: undefined,
        vatInvoiceNumber: undefined,
        updatedAt: now,
      }) as Order;
      touchedOrders.push(nextOrd);
      return nextOrd;
    }
    return ord;
  });

  const latestOrders = await upsertOrdersToFirestore(touchedOrders, mergedOrders);

  return {
    invoices: nextInvoices,
    orders: latestOrders,
  };
}

export async function batchReplaceVatInvoices(invoices: VatInvoice[]): Promise<VatInvoice[]> {
  setLocalCachedVatInvoices(invoices);
  if (isNavigatorOffline()) {
    invoices.forEach((inv) => enqueueOfflineSync(VAT_COLLECTION, inv.id, inv, 'set'));
    return invoices;
  }
  try {
    const colRef = collection(db, VAT_COLLECTION);
    const snap = await getDocs(colRef);
    const newIds = new Set(invoices.map((inv) => inv.id));
    const deletes = snap.docs
      .filter((d) => !newIds.has(d.id))
      .map((d) => ({ type: 'delete' as const, ref: d.ref }));
    const sets = invoices.map((inv) => ({
      type: 'set' as const,
      ref: doc(db, VAT_COLLECTION, inv.id),
      data: stripUndefined(inv),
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
    console.warn('Batch replace VAT invoices warning:', err);
  }
  return invoices;
}

export async function clearAllVatInvoices(): Promise<void> {
  setLocalCachedVatInvoices([]);
  if (isNavigatorOffline()) return;
  try {
    const colRef = collection(db, VAT_COLLECTION);
    const snap = await getDocs(colRef);
    if (!snap.empty) {
      for (const docsChunk of chunkArray(snap.docs, 400)) {
        const batch = writeBatch(db);
        docsChunk.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
  } catch (err) {
    console.warn('Clear VAT invoices warning:', err);
  }
}
