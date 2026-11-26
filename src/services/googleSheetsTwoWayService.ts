import {
  Customer,
  CustomerAdvance,
  DeliveryRecord,
  Order,
  OrderChangeLogEntry,
  PaymentAllocation,
  PaymentTransaction,
  SalesReturnRecord,
  ValueAdjustmentRecord,
  VatInvoice,
} from '../types/order';
import {
  DataAuditEntry,
  DataVersionEntry,
  ReconciliationSummary,
  SyncCategory,
  SyncConflictEntry,
  SyncErrorEntry,
  SyncLogEntry,
  SyncQueueItem,
} from '../types/sync';
import {
  getSpreadsheetMetadata,
  extractSpreadsheetId,
  getSavedSyncConfig,
  pushOrdersToSheet,
  pushCustomersToSheet,
} from './googleSheetsService';
import { handleTokenExpired } from './googleAuthService';
import { recalculateOrder, chunkArray } from '../utils/orderCalculations';
import { stripUndefined } from '../utils/firestoreSanitize';
import { getCollectionCacheSync, setCollectionCache } from '../utils/localCacheDb';
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  SHEET_TABS,
  SHEET_HEADERS,
  customerToSheetRow,
  catalogToSheetRows,
  orderToSheetRow,
  orderItemsToSheetRows,
  deliveryToSheetRow,
  deliveryItemsToSheetRows,
  paymentToSheetRow,
  allocationToSheetRow,
  advanceToSheetRow,
  returnAdjustmentToSheetRows,
  vatInvoiceToSheetRow,
  activityHistoryToSheetRows,
  reconciliationToSheetRows,
  dataVersionToSheetRow,
  buildUpdatedDataVersions,
  processControlledPull,
  computeComprehensiveReconciliation,
  stableHash,
  buildOrderBaseline,
  buildCustomerBaseline,
} from './twoWaySyncCore';

export {
  SHEET_TABS,
  SHEET_HEADERS,
  customerToSheetRow,
  catalogToSheetRows,
  orderToSheetRow,
  orderItemsToSheetRows,
  deliveryToSheetRow,
  deliveryItemsToSheetRows,
  paymentToSheetRow,
  allocationToSheetRow,
  advanceToSheetRow,
  returnAdjustmentToSheetRows,
  vatInvoiceToSheetRow,
  activityHistoryToSheetRows,
  reconciliationToSheetRows,
  dataVersionToSheetRow,
  buildUpdatedDataVersions,
  processControlledPull,
  computeComprehensiveReconciliation,
};

// Local storage & cache keys
export const SYNC_LOGS_CACHE_KEY = 'arden_sync_logs_v1';
export const SYNC_QUEUE_CACHE_KEY = 'arden_sync_queue_v1';
export const SYNC_ERRORS_CACHE_KEY = 'arden_sync_errors_v1';
export const SYNC_CONFLICTS_CACHE_KEY = 'arden_sync_conflicts_v1';
export const DATA_AUDIT_CACHE_KEY = 'arden_data_audit_v1';
export const DATA_VERSIONS_CACHE_KEY = 'arden_data_versions_v1';
export const PROCESSED_SYNC_IDS_KEY = 'arden_processed_sync_ids_v1';

// Queue subscribers for instant badge updates
type TwoWayQueueListener = (pendingCount: number) => void;
const twoWayQueueListeners = new Set<TwoWayQueueListener>();

function notifyTwoWayQueueListeners(queue: SyncQueueItem[]) {
  const count = queue.filter((q) => q.status === 'pending' || q.status === 'failed').length;
  twoWayQueueListeners.forEach((fn) => {
    try {
      fn(count);
    } catch {}
  });
}

export function subscribeTwoWayQueueCount(listener: TwoWayQueueListener): () => void {
  twoWayQueueListeners.add(listener);
  const current = getLocalSyncQueue();
  listener(current.filter((q) => q.status === 'pending' || q.status === 'failed').length);
  return () => {
    twoWayQueueListeners.delete(listener);
  };
}

// ==========================================
// 1. LOCAL + FIRESTORE LEDGER STATE GETTERS & SETTERS
// ==========================================

export function getLocalSyncLogs(): SyncLogEntry[] {
  try {
    const list = getCollectionCacheSync<SyncLogEntry[]>(SYNC_LOGS_CACHE_KEY);
    if (Array.isArray(list)) return list;
  } catch {}
  return [];
}

export function setLocalSyncLogs(logs: SyncLogEntry[]): void {
  try {
    setCollectionCache(SYNC_LOGS_CACHE_KEY, logs.slice(0, 150));
  } catch {}
}

export function addSyncLogEntry(entry: SyncLogEntry): void {
  const current = getLocalSyncLogs();
  const next = [entry, ...current.filter((l) => l.id !== entry.id)].slice(0, 150);
  setLocalSyncLogs(next);
  void setDoc(doc(db, 'sync_logs', entry.id), stripUndefined(entry), { merge: true }).catch(() => {});
}

export function getLocalSyncQueue(): SyncQueueItem[] {
  try {
    const list = getCollectionCacheSync<SyncQueueItem[]>(SYNC_QUEUE_CACHE_KEY);
    if (Array.isArray(list)) return list;
  } catch {}
  return [];
}

export function setLocalSyncQueue(queue: SyncQueueItem[]): void {
  try {
    setCollectionCache(SYNC_QUEUE_CACHE_KEY, queue.slice(0, 300));
  } catch {}
  notifyTwoWayQueueListeners(queue);
}

export function getProcessedSyncIds(): string[] {
  try {
    const raw = localStorage.getItem(PROCESSED_SYNC_IDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function markSyncIdProcessed(syncId: string): void {
  if (!syncId) return;
  try {
    const current = getProcessedSyncIds();
    if (!current.includes(syncId)) {
      const next = [syncId, ...current].slice(0, 500);
      localStorage.setItem(PROCESSED_SYNC_IDS_KEY, JSON.stringify(next));
    }
  } catch {}
}

export function hasProcessedSyncId(syncId: string): boolean {
  return Boolean(syncId && getProcessedSyncIds().includes(syncId));
}

export function enqueueTwoWaySync(
  entityType: SyncQueueItem['entityType'],
  recordId: string,
  action: 'create' | 'update' | 'delete',
  payload: any,
  explicitSyncId?: string
): SyncQueueItem {
  const current = getLocalSyncQueue();
  const now = new Date().toISOString();
  const syncId = explicitSyncId || `SYNC-${entityType}-${recordId}-${Date.now()}`;
  const existingIndex = current.findIndex(
    (q) =>
      q.entityType === entityType &&
      q.recordId === recordId &&
      (q.status === 'pending' || q.status === 'failed')
  );

  const item: SyncQueueItem = {
    id:
      existingIndex >= 0
        ? current[existingIndex].id
        : `QUEUE-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    syncId,
    entityType,
    recordId,
    action,
    payload,
    status: 'pending',
    createdAt: existingIndex >= 0 ? current[existingIndex].createdAt : now,
    updatedAt: now,
    retryCount: existingIndex >= 0 ? current[existingIndex].retryCount : 0,
  };

  let next: SyncQueueItem[];
  if (existingIndex >= 0) {
    next = [...current];
    next[existingIndex] = item;
  } else {
    next = [item, ...current];
  }
  setLocalSyncQueue(next);
  void setDoc(doc(db, 'sync_queue', item.id), stripUndefined(item), { merge: true }).catch(() => {});
  return item;
}

export function getLocalSyncErrors(): SyncErrorEntry[] {
  try {
    const list = getCollectionCacheSync<SyncErrorEntry[]>(SYNC_ERRORS_CACHE_KEY);
    if (Array.isArray(list)) return list;
  } catch {}
  return [];
}

export function setLocalSyncErrors(errors: SyncErrorEntry[]): void {
  try {
    setCollectionCache(SYNC_ERRORS_CACHE_KEY, errors.slice(0, 200));
  } catch {}
}

export function addSyncErrorEntry(err: SyncErrorEntry): void {
  const current = getLocalSyncErrors();
  const next = [err, ...current.filter((e) => e.id !== err.id)].slice(0, 200);
  setLocalSyncErrors(next);
  void setDoc(doc(db, 'sync_errors', err.id), stripUndefined(err), { merge: true }).catch(() => {});
}

export function resolveSyncErrorEntry(
  errorId: string,
  operatorName: string,
  note?: string,
  status: 'resolved' | 'ignored' = 'resolved'
): void {
  const now = new Date().toISOString();
  const current = getLocalSyncErrors();
  const updated = current.map((e) =>
    e.id === errorId
      ? {
          ...e,
          status,
          resolvedAt: now,
          resolvedBy: operatorName,
          resolutionNote: note || e.resolutionNote,
        }
      : e
  );
  setLocalSyncErrors(updated);
  const found = updated.find((e) => e.id === errorId);
  if (found) {
    void setDoc(doc(db, 'sync_errors', found.id), stripUndefined(found), { merge: true }).catch(
      () => {}
    );
  }
}

export function getLocalSyncConflicts(): SyncConflictEntry[] {
  try {
    const list = getCollectionCacheSync<SyncConflictEntry[]>(SYNC_CONFLICTS_CACHE_KEY);
    if (Array.isArray(list)) return list;
  } catch {}
  return [];
}

export function setLocalSyncConflicts(conflicts: SyncConflictEntry[]): void {
  try {
    setCollectionCache(SYNC_CONFLICTS_CACHE_KEY, conflicts.slice(0, 200));
  } catch {}
}

export function addSyncConflicts(newConflicts: SyncConflictEntry[]): void {
  if (newConflicts.length === 0) return;
  const current = getLocalSyncConflicts();
  const merged = [...current];
  newConflicts.forEach((nc) => {
    const duplicateUnresolved = merged.some(
      (existing) =>
        !existing.resolution &&
        existing.entityType === nc.entityType &&
        existing.recordId === nc.recordId
    );
    if (!duplicateUnresolved) {
      merged.unshift(nc);
      void setDoc(doc(db, 'sync_conflicts', nc.id), stripUndefined(nc), { merge: true }).catch(
        () => {}
      );
    }
  });
  setLocalSyncConflicts(merged);
}

export function getLocalDataAudits(): DataAuditEntry[] {
  try {
    const list = getCollectionCacheSync<DataAuditEntry[]>(DATA_AUDIT_CACHE_KEY);
    if (Array.isArray(list)) return list;
  } catch {}
  return [];
}

export function addDataAuditEntry(entry: DataAuditEntry): void {
  const current = getLocalDataAudits();
  const next = [entry, ...current.filter((a) => a.id !== entry.id)].slice(0, 250);
  setCollectionCache(DATA_AUDIT_CACHE_KEY, next);
  void setDoc(doc(db, 'data_audit', entry.id), stripUndefined(entry), { merge: true }).catch(
    () => {}
  );
}

export function getLocalDataVersions(): DataVersionEntry[] {
  try {
    const list = getCollectionCacheSync<DataVersionEntry[]>(DATA_VERSIONS_CACHE_KEY);
    if (Array.isArray(list)) return list;
  } catch {}
  return [];
}

export function setLocalDataVersions(versions: DataVersionEntry[]): void {
  try {
    setCollectionCache(DATA_VERSIONS_CACHE_KEY, versions);
  } catch {}
}

let activeHydratePromise: Promise<void> | null = null;

export async function hydrateTwoWayLedgersFromFirestore(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (activeHydratePromise) return activeHydratePromise;

  activeHydratePromise = (async () => {
    try {
      const [logSnap, queueSnap, errSnap, confSnap, auditSnap, verSnap] = await Promise.all([
        getDocs(collection(db, 'sync_logs')),
        getDocs(collection(db, 'sync_queue')),
        getDocs(collection(db, 'sync_errors')),
        getDocs(collection(db, 'sync_conflicts')),
        getDocs(collection(db, 'data_audit')),
        getDocs(collection(db, 'data_versions')),
      ]);

      if (!logSnap.empty) {
        const map = new Map(getLocalSyncLogs().map((x) => [x.id, x]));
        logSnap.forEach((d) => {
          const item = d.data() as SyncLogEntry;
          if (item?.id) map.set(item.id, item);
        });
        setLocalSyncLogs(
          Array.from(map.values()).sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
        );
      }

      if (!queueSnap.empty) {
        const map = new Map(getLocalSyncQueue().map((x) => [x.id, x]));
        queueSnap.forEach((d) => {
          const item = d.data() as SyncQueueItem;
          if (item?.id) map.set(item.id, item);
        });
        setLocalSyncQueue(
          Array.from(map.values()).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
        );
      }

      if (!errSnap.empty) {
        const map = new Map(getLocalSyncErrors().map((x) => [x.id, x]));
        errSnap.forEach((d) => {
          const item = d.data() as SyncErrorEntry;
          if (item?.id) {
            const localItem = map.get(item.id);
            if (!localItem || item.status !== 'unresolved' || localItem.status === 'unresolved') {
              map.set(item.id, item);
            }
          }
        });
        setLocalSyncErrors(
          Array.from(map.values()).sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
        );
      }

      if (!confSnap.empty) {
        const map = new Map(getLocalSyncConflicts().map((x) => [x.id, x]));
        confSnap.forEach((d) => {
          const item = d.data() as SyncConflictEntry;
          if (item?.id) map.set(item.id, item);
        });
        setLocalSyncConflicts(Array.from(map.values()));
      }

      if (!auditSnap.empty) {
        const map = new Map(getLocalDataAudits().map((x) => [x.id, x]));
        auditSnap.forEach((d) => {
          const item = d.data() as DataAuditEntry;
          if (item?.id) map.set(item.id, item);
        });
        setCollectionCache(
          DATA_AUDIT_CACHE_KEY,
          Array.from(map.values())
            .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
            .slice(0, 250)
        );
      }

      // data_versions in Firestore is authoritative (pruned cleanly on push)
      const cloudVersions = verSnap.docs
        .map((d) => d.data() as DataVersionEntry)
        .filter((v) => v && v.id);
      if (cloudVersions.length > 0) {
        setLocalDataVersions(cloudVersions);
      }
    } catch (err) {
      console.warn('Hydrate two-way ledgers from Firestore notice:', err);
    }
  })().finally(() => {
    activeHydratePromise = null;
  });

  return activeHydratePromise;
}

// ==========================================
// 2. RESILIENT GOOGLE SHEETS API WRAPPERS (BACKOFF, CHUNKING, CLEAR)
// ==========================================

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchSheetsWithRetry(
  url: string,
  init: RequestInit,
  maxRetries = 3
): Promise<Response> {
  let attempt = 0;
  let lastError: any;

  while (attempt <= maxRetries) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timeoutId);

      if (res.status === 401) {
        handleTokenExpired();
        throw new Error('Phiên đăng nhập Google đã hết hạn. Vui lòng đăng nhập lại.');
      }

      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        const retryAfterHeader = res.headers.get('Retry-After');
        const waitTime = retryAfterHeader
          ? Math.min(10000, Number(retryAfterHeader) * 1000)
          : 400 * Math.pow(2, attempt) + Math.floor(Math.random() * 150);
        await waitMs(waitTime);
        attempt++;
        continue;
      }

      return res;
    } catch (err: any) {
      lastError = err;
      if (err?.message?.includes('hết hạn')) throw err;
      if (attempt < maxRetries) {
        await waitMs(350 * Math.pow(2, attempt));
        attempt++;
        continue;
      }
      throw new Error(
        err?.name === 'AbortError'
          ? 'Kết nối Google Sheets quá hạn (timeout).'
          : err?.message || 'Lỗi kết nối mạng tới Google Sheets'
      );
    }
  }
  throw lastError || new Error('Không thể kết nối Google Sheets');
}

export async function ensureAllArdenSheetsExist(
  accessToken: string,
  spreadsheetId: string
): Promise<string[]> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const metadata = await getSpreadsheetMetadata(accessToken, cleanId, true);
  const existingSheets = new Set(metadata.sheetNames);

  const missingTabs = Object.values(SHEET_TABS).filter((tab) => !existingSheets.has(tab));
  if (missingTabs.length === 0) {
    return metadata.sheetNames;
  }

  const requests = missingTabs.map((tabTitle) => ({
    addSheet: {
      properties: {
        title: tabTitle,
        gridProperties: {
          frozenRowCount: 1,
        },
      },
    },
  }));

  const res = await fetchSheetsWithRetry(
    `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests }),
    }
  );

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(
      errData.error?.message || `Lỗi tạo các trang tính trên Google Sheets (${res.status})`
    );
  }

  const createdData = await res.json().catch(() => ({}));
  const headerData = missingTabs.map((tab) => ({
    range: `'${tab.replace(/'/g, "''")}'!A1`,
    values: [SHEET_HEADERS[tab] || ['ID']],
  }));

  if (headerData.length > 0) {
    await fetchSheetsWithRetry(
      `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: headerData,
        }),
      }
    ).catch((err) => console.warn('Populate headers warning:', err));
  }

  // Add warning-only protections on Column A IDs and Financial ledger sheets for newly added tabs
  const protectedSheetTitles = new Set<string>([
    SHEET_TABS.PAYMENTS,
    SHEET_TABS.ALLOCATIONS,
    SHEET_TABS.DELIVERIES,
    SHEET_TABS.ADVANCES,
    SHEET_TABS.VAT_INVOICES,
    SHEET_TABS.DATA_VERSION,
  ]);
  const replies: any[] = createdData.replies || [];
  const protectionReqs: any[] = [];
  replies.forEach((r) => {
    const props = r?.addSheet?.properties;
    if (!props || typeof props.sheetId !== 'number') return;
    const isFullFinancial = protectedSheetTitles.has(props.title);
    protectionReqs.push({
      addProtectedRange: {
        protectedRange: {
          range: isFullFinancial
            ? { sheetId: props.sheetId }
            : { sheetId: props.sheetId, startColumnIndex: 0, endColumnIndex: 1 },
          description: isFullFinancial
            ? `ARDEN Data Core: Trang tài chính "${props.title}" được bảo vệ. Không sửa trực tiếp số tiền trên Sheet.`
            : `ARDEN Data Core: Cột A là khóa ID duy nhất, không tự ý sửa đổi.`,
          warningOnly: true,
        },
      },
    });
  });

  if (protectionReqs.length > 0) {
    await fetchSheetsWithRetry(
      `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ requests: protectionReqs }),
      }
    ).catch(() => {});
  }

  return [...metadata.sheetNames, ...missingTabs];
}

export async function readSheetTable(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string
): Promise<{ headers: string[]; rows: string[][] }> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const safeRange = `'${sheetName.replace(/'/g, "''")}'!A1:ZZ`;
  const res = await fetchSheetsWithRetry(
    `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(
      safeRange
    )}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!res.ok) {
    return { headers: [], rows: [] };
  }

  const data = await res.json();
  const allRows: any[][] = data.values || [];
  if (allRows.length === 0) return { headers: [], rows: [] };

  const headers = allRows[0].map((h) => String(h || '').trim());
  const rows = allRows.slice(1).map((r) => r.map((c) => String(c ?? '').trim()));
  return { headers, rows };
}

export async function writeSheetTable(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  headers: string[],
  rows: (string | number)[][]
): Promise<void> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const escaped = sheetName.replace(/'/g, "''");

  // 1. Clear full grid first so shrinking row counts do not leave orphan rows on Google Sheets
  const clearRange = `'${escaped}'!A1:ZZ`;
  await fetchSheetsWithRetry(
    `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(
      clearRange
    )}:clear`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
    }
  ).catch(() => {});

  // 2. Write in safe chunks (500 rows per chunk) so 1,000+ rows scale smoothly
  const fullGrid = [headers, ...rows];
  const chunks = chunkArray(fullGrid, 500);
  let startRow = 1;

  for (const chunk of chunks) {
    const chunkRange = `'${escaped}'!A${startRow}`;
    const res = await fetchSheetsWithRetry(
      `https://sheets.googleapis.com/v4/spreadsheets/${cleanId}/values/${encodeURIComponent(
        chunkRange
      )}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          range: chunkRange,
          majorDimension: 'ROWS',
          values: chunk,
        }),
      }
    );

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(
        err.error?.message || `Lỗi ghi dữ liệu trang ${sheetName} (${res.status})`
      );
    }
    startRow += chunk.length;
  }
}

// ==========================================
// 3. PUSH HELPERS (PER-CATEGORY & FULL PUSH)
// ==========================================

export interface SyncPools {
  customers: Customer[];
  orders: Order[];
  deliveries: DeliveryRecord[];
  payments: PaymentTransaction[];
  allocations: PaymentAllocation[];
  advances: CustomerAdvance[];
  salesReturns: SalesReturnRecord[];
  valueAdjustments: ValueAdjustmentRecord[];
  vatInvoices?: VatInvoice[];
  operatorName?: string;
}

async function writeLogsAndSystemTabsToSheet(
  accessToken: string,
  spreadsheetId: string,
  versions: DataVersionEntry[]
): Promise<void> {
  const logRows = getLocalSyncLogs().map((l) => [
    l.id,
    l.syncId || '',
    l.timestamp,
    l.direction,
    l.category,
    l.totalRecords,
    l.syncedCount,
    l.errorCount,
    l.status,
    l.operator,
    l.details,
  ]);
  const queueRows = getLocalSyncQueue().map((q) => [
    q.id,
    q.syncId,
    q.entityType,
    q.recordId,
    q.action,
    JSON.stringify(q.payload || {}).slice(0, 1000),
    q.createdAt,
    q.status,
    q.retryCount,
    q.lastError || '',
  ]);
  const errRows = getLocalSyncErrors().map((e) => [
    e.id,
    e.entityType,
    e.recordId,
    e.errorCode,
    e.errorMessage,
    e.timestamp,
    e.status,
    typeof e.rawAppValue === 'object' ? JSON.stringify(e.rawAppValue) : String(e.rawAppValue ?? ''),
    typeof e.rawSheetValue === 'object' ? JSON.stringify(e.rawSheetValue) : String(e.rawSheetValue ?? ''),
    e.resolutionNote || '',
  ]);
  const auditRows = getLocalDataAudits().map((a) => [
    a.id,
    a.entityType,
    a.recordId,
    a.action,
    a.changedBy,
    a.timestamp,
    a.fieldChanged || '',
    typeof a.oldValue === 'object' ? JSON.stringify(a.oldValue) : String(a.oldValue ?? ''),
    typeof a.newValue === 'object' ? JSON.stringify(a.newValue) : String(a.newValue ?? ''),
    a.note || '',
  ]);
  const verRows = versions.map(dataVersionToSheetRow);

  await Promise.allSettled([
    writeSheetTable(accessToken, spreadsheetId, SHEET_TABS.SYNC_LOG, SHEET_HEADERS[SHEET_TABS.SYNC_LOG], logRows),
    writeSheetTable(accessToken, spreadsheetId, SHEET_TABS.SYNC_QUEUE, SHEET_HEADERS[SHEET_TABS.SYNC_QUEUE], queueRows),
    writeSheetTable(accessToken, spreadsheetId, SHEET_TABS.SYNC_ERRORS, SHEET_HEADERS[SHEET_TABS.SYNC_ERRORS], errRows),
    writeSheetTable(accessToken, spreadsheetId, SHEET_TABS.DATA_AUDIT, SHEET_HEADERS[SHEET_TABS.DATA_AUDIT], auditRows),
    writeSheetTable(accessToken, spreadsheetId, SHEET_TABS.DATA_VERSION, SHEET_HEADERS[SHEET_TABS.DATA_VERSION], verRows),
  ]);
}

export async function pushCategoryToGoogleSheets(
  accessToken: string,
  spreadsheetId: string,
  category: SyncCategory,
  pools: SyncPools
): Promise<{ pushedCount: number; errors: SyncErrorEntry[]; syncId: string }> {
  if (category === 'ALL') {
    return pushAllToGoogleSheets(accessToken, spreadsheetId, pools);
  }

  const now = new Date().toISOString();
  const syncId = `SYNC-CAT-${category}-${Date.now()}`;
  let pushedCount = 0;
  const errors: SyncErrorEntry[] = [];

  const pushTab = async (tab: string, rows: (string | number)[][]) => {
    await writeSheetTable(accessToken, spreadsheetId, tab, SHEET_HEADERS[tab], rows);
    pushedCount += rows.length;
  };

  try {
    await ensureAllArdenSheetsExist(accessToken, spreadsheetId);
    switch (category) {
      case 'CUSTOMERS':
        await pushTab(
          SHEET_TABS.CUSTOMERS,
          pools.customers.map((c) => customerToSheetRow(c, 1))
        );
        break;
      case 'CATALOG':
        await pushTab(SHEET_TABS.CATALOG, pools.customers.flatMap(catalogToSheetRows));
        break;
      case 'ORDERS': {
        await pushTab(
          SHEET_TABS.ORDERS,
          pools.orders.map((o) => orderToSheetRow(o, pools.operatorName))
        );
        await pushTab(SHEET_TABS.ORDER_ITEMS, pools.orders.flatMap(orderItemsToSheetRows));
        const cfg = getSavedSyncConfig();
        if (cfg?.sheetName && cfg.sheetName !== SHEET_TABS.ORDERS) {
          await pushOrdersToSheet(accessToken, spreadsheetId, cfg.sheetName, pools.orders).catch(
            () => {}
          );
        }
        break;
      }
      case 'DELIVERIES':
        await pushTab(SHEET_TABS.DELIVERIES, pools.deliveries.map(deliveryToSheetRow));
        await pushTab(
          SHEET_TABS.DELIVERY_ITEMS,
          pools.deliveries.flatMap(deliveryItemsToSheetRows)
        );
        break;
      case 'PAYMENTS':
        await pushTab(SHEET_TABS.PAYMENTS, pools.payments.map(paymentToSheetRow));
        break;
      case 'ALLOCATIONS':
        await pushTab(SHEET_TABS.ALLOCATIONS, pools.allocations.map(allocationToSheetRow));
        break;
      case 'ADVANCES':
        await pushTab(SHEET_TABS.ADVANCES, pools.advances.map(advanceToSheetRow));
        break;
      case 'RETURNS_ADJUSTMENTS':
        await pushTab(
          SHEET_TABS.RETURNS_ADJUSTMENTS,
          returnAdjustmentToSheetRows(pools.salesReturns, pools.valueAdjustments)
        );
        break;
      case 'VAT_INVOICES':
        await pushTab(
          SHEET_TABS.VAT_INVOICES,
          (pools.vatInvoices || []).map(vatInvoiceToSheetRow)
        );
        break;
      case 'OPERATORS_ACTIVITY':
        await pushTab(
          SHEET_TABS.OPERATORS_ACTIVITY,
          activityHistoryToSheetRows(pools.orders, pools.vatInvoices || [])
        );
        break;
      case 'RECONCILIATION':
        await pushTab(
          SHEET_TABS.RECONCILIATION,
          reconciliationToSheetRows(
            pools.customers,
            pools.orders,
            pools.deliveries,
            pools.payments,
            pools.advances,
            now
          )
        );
        break;
      case 'SYSTEM_LOGS':
        await writeLogsAndSystemTabsToSheet(accessToken, spreadsheetId, getLocalDataVersions());
        break;
    }
  } catch (err: any) {
    const errEntry: SyncErrorEntry = {
      id: `ERR-${category}-${Date.now()}`,
      entityType: category.toLowerCase(),
      recordId: 'CATEGORY_BATCH',
      errorCode: `PUSH_${category}_FAILED`,
      errorMessage: err?.message || `Lỗi đồng bộ nhóm ${category}`,
      timestamp: now,
      status: 'unresolved',
      retryable: true,
    };
    errors.push(errEntry);
    addSyncErrorEntry(errEntry);
  }

  addSyncLogEntry({
    id: `LOG-${Date.now()}`,
    syncId,
    timestamp: now,
    direction: 'APP_TO_SHEETS',
    category,
    totalRecords: pushedCount,
    syncedCount: errors.length === 0 ? pushedCount : 0,
    errorCount: errors.length,
    status: errors.length === 0 ? 'SUCCESS' : 'FAILED',
    operator: pools.operatorName || 'Nhân viên xưởng',
    details:
      errors.length === 0
        ? `Đồng bộ riêng phân hệ ${category}: đã ghi ${pushedCount} dòng lên Google Sheets.`
        : `Đồng bộ phân hệ ${category} thất bại: ${errors[0].errorMessage}`,
  });

  if (errors.length === 0) {
    await writeLogsAndSystemTabsToSheet(accessToken, spreadsheetId, getLocalDataVersions()).catch(
      () => {}
    );
  }

  return { pushedCount, errors, syncId };
}

export async function pushAllToGoogleSheets(
  accessToken: string,
  spreadsheetId: string,
  pools: SyncPools
): Promise<{ pushedCount: number; errors: SyncErrorEntry[]; syncId: string }> {
  await ensureAllArdenSheetsExist(accessToken, spreadsheetId);
  const now = new Date().toISOString();
  const syncId = `SYNC-PUSH-${Date.now()}`;
  let pushedCount = 0;
  const errors: SyncErrorEntry[] = [];

  const nextVersions = buildUpdatedDataVersions(
    {
      customers: pools.customers,
      orders: pools.orders,
      deliveries: pools.deliveries,
      payments: pools.payments,
      vatInvoices: pools.vatInvoices || [],
    },
    getLocalDataVersions(),
    syncId,
    now
  );
  const versionLookup = new Map(nextVersions.map((v) => [v.id, v]));

  // 1. Customers & Catalog
  try {
    const custRows = pools.customers.map((c) =>
      customerToSheetRow(c, versionLookup.get(`customers::${c.id}`)?.appVersion || 1)
    );
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.CUSTOMERS,
      SHEET_HEADERS[SHEET_TABS.CUSTOMERS],
      custRows
    );
    pushedCount += custRows.length;

    const catalogRows = pools.customers.flatMap(catalogToSheetRows);
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.CATALOG,
      SHEET_HEADERS[SHEET_TABS.CATALOG],
      catalogRows
    );
    pushedCount += catalogRows.length;
  } catch (err: any) {
    const e: SyncErrorEntry = {
      id: `ERR-${Date.now()}-CUS`,
      entityType: 'customers',
      recordId: 'ALL',
      errorCode: 'PUSH_CUSTOMERS_FAILED',
      errorMessage: err.message || 'Lỗi ghi danh sách khách hàng lên Sheets',
      timestamp: now,
      status: 'unresolved',
      retryable: true,
    };
    errors.push(e);
    addSyncErrorEntry(e);
  }

  // 2. Orders & Line Items
  try {
    const orderRows = pools.orders.map((o) => orderToSheetRow(o, pools.operatorName));
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.ORDERS,
      SHEET_HEADERS[SHEET_TABS.ORDERS],
      orderRows
    );
    pushedCount += orderRows.length;

    const itemRows = pools.orders.flatMap(orderItemsToSheetRows);
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.ORDER_ITEMS,
      SHEET_HEADERS[SHEET_TABS.ORDER_ITEMS],
      itemRows
    );
    pushedCount += itemRows.length;
  } catch (err: any) {
    const e: SyncErrorEntry = {
      id: `ERR-${Date.now()}-ORD`,
      entityType: 'orders',
      recordId: 'ALL',
      errorCode: 'PUSH_ORDERS_FAILED',
      errorMessage: err.message || 'Lỗi ghi đơn hàng lên Sheets',
      timestamp: now,
      status: 'unresolved',
      retryable: true,
    };
    errors.push(e);
    addSyncErrorEntry(e);
  }

  // 3. Deliveries & Items
  try {
    const delRows = pools.deliveries.map(deliveryToSheetRow);
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.DELIVERIES,
      SHEET_HEADERS[SHEET_TABS.DELIVERIES],
      delRows
    );
    pushedCount += delRows.length;

    const delItemRows = pools.deliveries.flatMap(deliveryItemsToSheetRows);
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.DELIVERY_ITEMS,
      SHEET_HEADERS[SHEET_TABS.DELIVERY_ITEMS],
      delItemRows
    );
    pushedCount += delItemRows.length;
  } catch (err: any) {
    const e: SyncErrorEntry = {
      id: `ERR-${Date.now()}-DEL`,
      entityType: 'deliveries',
      recordId: 'ALL',
      errorCode: 'PUSH_DELIVERIES_FAILED',
      errorMessage: err.message || 'Lỗi ghi phiếu giao hàng lên Sheets',
      timestamp: now,
      status: 'unresolved',
      retryable: true,
    };
    errors.push(e);
    addSyncErrorEntry(e);
  }

  // 4. Payments, Allocations & Advances
  try {
    const payRows = pools.payments.map(paymentToSheetRow);
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.PAYMENTS,
      SHEET_HEADERS[SHEET_TABS.PAYMENTS],
      payRows
    );
    pushedCount += payRows.length;

    const allocRows = pools.allocations.map(allocationToSheetRow);
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.ALLOCATIONS,
      SHEET_HEADERS[SHEET_TABS.ALLOCATIONS],
      allocRows
    );
    pushedCount += allocRows.length;

    const advRows = pools.advances.map(advanceToSheetRow);
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.ADVANCES,
      SHEET_HEADERS[SHEET_TABS.ADVANCES],
      advRows
    );
    pushedCount += advRows.length;
  } catch (err: any) {
    const e: SyncErrorEntry = {
      id: `ERR-${Date.now()}-PAY`,
      entityType: 'payments',
      recordId: 'ALL',
      errorCode: 'PUSH_PAYMENTS_FAILED',
      errorMessage: err.message || 'Lỗi ghi giao dịch thanh toán lên Sheets',
      timestamp: now,
      status: 'unresolved',
      retryable: true,
    };
    errors.push(e);
    addSyncErrorEntry(e);
  }

  // 5. Returns, Adjustments, VAT Invoices & Operators Activity History
  try {
    const retAdjRows = returnAdjustmentToSheetRows(pools.salesReturns, pools.valueAdjustments);
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.RETURNS_ADJUSTMENTS,
      SHEET_HEADERS[SHEET_TABS.RETURNS_ADJUSTMENTS],
      retAdjRows
    );
    pushedCount += retAdjRows.length;

    const vatRows = (pools.vatInvoices || []).map(vatInvoiceToSheetRow);
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.VAT_INVOICES,
      SHEET_HEADERS[SHEET_TABS.VAT_INVOICES],
      vatRows
    );
    pushedCount += vatRows.length;

    const activityRows = activityHistoryToSheetRows(pools.orders, pools.vatInvoices || []);
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.OPERATORS_ACTIVITY,
      SHEET_HEADERS[SHEET_TABS.OPERATORS_ACTIVITY],
      activityRows
    );
    pushedCount += activityRows.length;
  } catch (err: any) {
    const e: SyncErrorEntry = {
      id: `ERR-${Date.now()}-VAT`,
      entityType: 'vat_invoices',
      recordId: 'ALL',
      errorCode: 'PUSH_VAT_ACTIVITY_FAILED',
      errorMessage: err.message || 'Lỗi ghi Hóa đơn VAT / Lịch sử thao tác lên Sheets',
      timestamp: now,
      status: 'unresolved',
      retryable: true,
    };
    errors.push(e);
    addSyncErrorEntry(e);
  }

  // 6. Reconciliation Summary Tab
  try {
    const reconRows = reconciliationToSheetRows(
      pools.customers,
      pools.orders,
      pools.deliveries,
      pools.payments,
      pools.advances,
      now
    );
    await writeSheetTable(
      accessToken,
      spreadsheetId,
      SHEET_TABS.RECONCILIATION,
      SHEET_HEADERS[SHEET_TABS.RECONCILIATION],
      reconRows
    );
  } catch (err: any) {
    console.warn('Push reconciliation tab warning:', err);
  }

  // 7. Backward compatibility with legacy QuanLyDonHang / custom tab name if different from DonHang
  try {
    const cfg = getSavedSyncConfig();
    if (cfg?.sheetName && cfg.sheetName !== SHEET_TABS.ORDERS) {
      await pushOrdersToSheet(accessToken, spreadsheetId, cfg.sheetName, pools.orders);
    }
    if (cfg?.customerSheetName && cfg.customerSheetName !== SHEET_TABS.CUSTOMERS) {
      await pushCustomersToSheet(
        accessToken,
        spreadsheetId,
        pools.customers,
        cfg.customerSheetName
      );
    }
  } catch (legacyErr) {
    console.warn('Legacy sheet compat sync notice:', legacyErr);
  }

  // 8. Persist DATA_VERSION baselines ONLY when core write succeeded without fatal failure
  if (errors.length === 0) {
    const prevVersions = getLocalDataVersions();
    const nextIds = new Set(nextVersions.map((v) => v.id));
    setLocalDataVersions(nextVersions);
    nextVersions.forEach((v) => {
      void setDoc(doc(db, 'data_versions', v.id), stripUndefined(v), { merge: true }).catch(
        () => {}
      );
    });
    // Prune obsolete version baselines (e.g. deleted orders/customers) from Firestore
    prevVersions
      .filter((pv) => pv?.id && !nextIds.has(pv.id))
      .forEach((pv) => {
        void deleteDoc(doc(db, 'data_versions', pv.id)).catch(() => {});
      });

    // Auto-resolve past transient push / missing-row / format errors once clean push succeeds
    const autoResolvedCodes = new Set([
      'VALIDATION_ERROR',
      'MISSING_FINANCIAL_ROW',
      'PUSH_CUSTOMERS_FAILED',
      'PUSH_ORDERS_FAILED',
      'PUSH_DELIVERIES_FAILED',
      'PUSH_PAYMENTS_FAILED',
      'PUSH_VAT_ACTIVITY_FAILED',
    ]);
    const currentErrors = getLocalSyncErrors();
    let changedErrs = false;
    const nextErrors = currentErrors.map((errItem) => {
      if (
        errItem.status === 'unresolved' &&
        (autoResolvedCodes.has(errItem.errorCode) || errItem.errorCode.startsWith('PUSH_'))
      ) {
        changedErrs = true;
        const resolvedItem: SyncErrorEntry = {
          ...errItem,
          status: 'resolved',
          resolvedAt: now,
          resolvedBy: pools.operatorName || 'ARDEN Sync Engine',
          resolutionNote: `Tự động đối chiếu & chuẩn hóa sau lần đẩy đồng bộ sạch ${syncId}`,
        };
        void setDoc(doc(db, 'sync_errors', resolvedItem.id), stripUndefined(resolvedItem), {
          merge: true,
        }).catch(() => {});
        return resolvedItem;
      }
      return errItem;
    });
    if (changedErrs) {
      setLocalSyncErrors(nextErrors);
    }

    markSyncIdProcessed(syncId);
  }

  // 9. Update SYNC_LOG & system tabs on Sheet
  const logEntry: SyncLogEntry = {
    id: `LOG-${Date.now()}`,
    syncId,
    timestamp: now,
    direction: 'APP_TO_SHEETS',
    category: 'ALL',
    totalRecords: pushedCount,
    syncedCount: errors.length === 0 ? pushedCount : Math.max(0, pushedCount - errors.length),
    errorCount: errors.length,
    status: errors.length === 0 ? 'SUCCESS' : pushedCount > 0 ? 'PARTIAL' : 'FAILED',
    operator: pools.operatorName || 'Nhân viên xưởng',
    details: `Đẩy toàn diện ${pushedCount} bản ghi nghiệp vụ sang 18 tab Google Sheets. Lỗi: ${errors.length}`,
  };
  addSyncLogEntry(logEntry);

  await writeLogsAndSystemTabsToSheet(accessToken, spreadsheetId, nextVersions).catch((e) =>
    console.warn('System tabs write warning:', e)
  );

  return { pushedCount, errors, syncId };
}

// ==========================================
// 4. CONTROLLED PULL FROM GOOGLE SHEETS
// ==========================================

export async function pullAllFromGoogleSheets(
  accessToken: string,
  spreadsheetId: string,
  pools: {
    customers: Customer[];
    orders: Order[];
    deliveries: DeliveryRecord[];
    payments: PaymentTransaction[];
    allocations: PaymentAllocation[];
    advances: CustomerAdvance[];
    vatInvoices?: VatInvoice[];
    operatorName?: string;
  }
): Promise<{
  updatedOrders: Order[];
  updatedCustomers: Customer[];
  touchedOrderIds: string[];
  touchedCustomerIds: string[];
  conflicts: SyncConflictEntry[];
  errors: SyncErrorEntry[];
  pulledCount: number;
}> {
  await ensureAllArdenSheetsExist(accessToken, spreadsheetId);
  const now = new Date().toISOString();

  const [
    custTable,
    catalogTable,
    orderTable,
    delTable,
    payTable,
    allocTable,
    advTable,
    verTable,
  ] = await Promise.all([
    readSheetTable(accessToken, spreadsheetId, SHEET_TABS.CUSTOMERS),
    readSheetTable(accessToken, spreadsheetId, SHEET_TABS.CATALOG),
    readSheetTable(accessToken, spreadsheetId, SHEET_TABS.ORDERS),
    readSheetTable(accessToken, spreadsheetId, SHEET_TABS.DELIVERIES),
    readSheetTable(accessToken, spreadsheetId, SHEET_TABS.PAYMENTS),
    readSheetTable(accessToken, spreadsheetId, SHEET_TABS.ALLOCATIONS),
    readSheetTable(accessToken, spreadsheetId, SHEET_TABS.ADVANCES),
    readSheetTable(accessToken, spreadsheetId, SHEET_TABS.DATA_VERSION),
  ]);

  const result = processControlledPull({
    pools,
    tables: {
      customers: custTable,
      catalog: catalogTable,
      orders: orderTable,
      deliveries: delTable,
      payments: payTable,
      allocations: allocTable,
      advances: advTable,
      dataVersions: verTable,
    },
    existingDataVersions: getLocalDataVersions(),
    existingConflicts: getLocalSyncConflicts(),
    operatorName: pools.operatorName || 'Google Sheets Sync',
    nowIso: now,
  });

  // Persist detected errors, conflicts, audits, and versions
  result.errors.forEach((e) => addSyncErrorEntry(e));
  addSyncConflicts(result.conflicts);
  result.audits.forEach((a) => addDataAuditEntry(a));
  setLocalDataVersions(result.updatedDataVersions);
  result.updatedDataVersions.forEach((v) => {
    void setDoc(doc(db, 'data_versions', v.id), stripUndefined(v), { merge: true }).catch(() => {});
  });

  const syncId = `SYNC-PULL-${Date.now()}`;
  addSyncLogEntry({
    id: `LOG-PULL-${Date.now()}`,
    syncId,
    timestamp: now,
    direction: 'SHEETS_TO_APP',
    category: 'ALL',
    totalRecords: result.pulledCount,
    syncedCount: result.pulledCount,
    errorCount: result.errors.length + result.conflicts.length,
    status:
      result.errors.length === 0 && result.conflicts.length === 0 ? 'SUCCESS' : 'PARTIAL',
    operator: pools.operatorName || 'Google Sheets Sync',
    details: `Kéo có kiểm soát Sheets → App: cập nhật ${result.pulledCount} bản ghi hợp lệ. Phát hiện ${result.conflicts.length} xung đột, chặn ${result.errors.length} lỗi/vi phạm tài chính.`,
  });

  await writeLogsAndSystemTabsToSheet(
    accessToken,
    spreadsheetId,
    result.updatedDataVersions
  ).catch(() => {});

  return {
    updatedOrders: result.updatedOrders,
    updatedCustomers: result.updatedCustomers,
    touchedOrderIds: result.touchedOrderIds,
    touchedCustomerIds: result.touchedCustomerIds,
    conflicts: result.conflicts,
    errors: result.errors,
    pulledCount: result.pulledCount,
  };
}

// ==========================================
// 5. OFFLINE QUEUE FLUSHER & ERROR RETRY
// ==========================================

let activeQueueFlush: Promise<{
  processed: number;
  failed: number;
  remaining: number;
}> | null = null;

export async function processTwoWaySyncQueue(
  accessToken: string,
  spreadsheetId: string,
  pools: SyncPools
): Promise<{ processed: number; failed: number; remaining: number }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const q = getLocalSyncQueue();
    return {
      processed: 0,
      failed: 0,
      remaining: q.filter((i) => i.status === 'pending' || i.status === 'failed').length,
    };
  }
  if (activeQueueFlush) return activeQueueFlush;

  activeQueueFlush = (async () => {
    const queue = getLocalSyncQueue();
    const pendingItems = queue.filter((q) => q.status === 'pending' || q.status === 'failed');
    if (pendingItems.length === 0) return { processed: 0, failed: 0, remaining: 0 };

    // Deduplicate by idempotency syncId
    const itemsToProcess = pendingItems.filter((q) => !hasProcessedSyncId(q.syncId));
    const alreadyProcessed = pendingItems.filter((q) => hasProcessedSyncId(q.syncId));

    const now = new Date().toISOString();
    let updatedQueue = queue.map((q) => {
      if (alreadyProcessed.some((ap) => ap.id === q.id)) {
        return { ...q, status: 'synced' as const, updatedAt: now };
      }
      if (itemsToProcess.some((ip) => ip.id === q.id)) {
        return { ...q, status: 'processing' as const, updatedAt: now };
      }
      return q;
    });
    setLocalSyncQueue(updatedQueue);

    if (itemsToProcess.length === 0) {
      return { processed: 0, failed: 0, remaining: 0 };
    }

    try {
      const pushRes = await pushAllToGoogleSheets(accessToken, spreadsheetId, pools);
      const itemMap = new Set(itemsToProcess.map((i) => i.id));

      if (pushRes.errors.length === 0) {
        itemsToProcess.forEach((it) => markSyncIdProcessed(it.syncId));
        updatedQueue = getLocalSyncQueue().map((q) =>
          itemMap.has(q.id) ? { ...q, status: 'synced' as const, updatedAt: now, lastError: undefined } : q
        );
        setLocalSyncQueue(updatedQueue);
        updatedQueue
          .filter((q) => itemMap.has(q.id))
          .forEach((q) => {
            void setDoc(doc(db, 'sync_queue', q.id), stripUndefined(q), { merge: true }).catch(
              () => {}
            );
          });
        return {
          processed: itemsToProcess.length,
          failed: 0,
          remaining: updatedQueue.filter((q) => q.status === 'pending' || q.status === 'failed').length,
        };
      } else {
        const errMsg = pushRes.errors[0].errorMessage;
        updatedQueue = getLocalSyncQueue().map((q) =>
          itemMap.has(q.id)
            ? {
                ...q,
                status: 'failed' as const,
                retryCount: (q.retryCount || 0) + 1,
                lastError: errMsg,
                updatedAt: now,
              }
            : q
        );
        setLocalSyncQueue(updatedQueue);
        return {
          processed: 0,
          failed: itemsToProcess.length,
          remaining: itemsToProcess.length,
        };
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Lỗi mạng khi đẩy hàng đợi đồng bộ';
      const itemMap = new Set(itemsToProcess.map((i) => i.id));
      updatedQueue = getLocalSyncQueue().map((q) =>
        itemMap.has(q.id)
          ? {
              ...q,
              status: 'failed' as const,
              retryCount: (q.retryCount || 0) + 1,
              lastError: errMsg,
              updatedAt: now,
            }
          : q
      );
      setLocalSyncQueue(updatedQueue);
      return {
        processed: 0,
        failed: itemsToProcess.length,
        remaining: itemsToProcess.length,
      };
    }
  })().finally(() => {
    activeQueueFlush = null;
  });

  return activeQueueFlush;
}

export async function retrySyncErrorAction(
  accessToken: string,
  spreadsheetId: string,
  errorEntry: SyncErrorEntry,
  pools: SyncPools
): Promise<{ success: boolean; message: string }> {
  const categoryMap: Record<string, SyncCategory> = {
    customers: 'CUSTOMERS',
    catalog: 'CATALOG',
    orders: 'ORDERS',
    deliveries: 'DELIVERIES',
    payments: 'PAYMENTS',
    payment_allocations: 'ALLOCATIONS',
    customer_advances: 'ADVANCES',
    sales_returns: 'RETURNS_ADJUSTMENTS',
    value_adjustments: 'RETURNS_ADJUSTMENTS',
    vat_invoices: 'VAT_INVOICES',
  };

  const targetCat = categoryMap[errorEntry.entityType] || 'ALL';
  const res = await pushCategoryToGoogleSheets(accessToken, spreadsheetId, targetCat, pools);

  if (res.errors.length === 0) {
    resolveSyncErrorEntry(
      errorEntry.id,
      pools.operatorName || 'Nhân viên xưởng',
      `Đã đồng bộ lại từ App Data Core lên Google Sheets (${res.pushedCount} dòng).`,
      'resolved'
    );
    return {
      success: true,
      message: `✓ Đã đồng bộ lại thành công phân hệ ${targetCat} từ App Data Core!`,
    };
  }
  return {
    success: false,
    message: `✕ Thử lại thất bại: ${res.errors[0].errorMessage}`,
  };
}

// ==========================================
// 6. COMPREHENSIVE RECONCILIATION AUDIT
// ==========================================

export async function runComprehensiveReconciliation(
  accessToken: string,
  spreadsheetId: string,
  pools: {
    customers: Customer[];
    orders: Order[];
    deliveries: DeliveryRecord[];
    payments: PaymentTransaction[];
    allocations: PaymentAllocation[];
    advances: CustomerAdvance[];
    vatInvoices?: VatInvoice[];
  }
): Promise<ReconciliationSummary> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const metadata = await getSpreadsheetMetadata(accessToken, cleanId, true);

  const [custSheet, ordSheet, delSheet, paySheet, allocSheet, advSheet, vatSheet] =
    await Promise.all([
      readSheetTable(accessToken, cleanId, SHEET_TABS.CUSTOMERS),
      readSheetTable(accessToken, cleanId, SHEET_TABS.ORDERS),
      readSheetTable(accessToken, cleanId, SHEET_TABS.DELIVERIES),
      readSheetTable(accessToken, cleanId, SHEET_TABS.PAYMENTS),
      readSheetTable(accessToken, cleanId, SHEET_TABS.ALLOCATIONS),
      readSheetTable(accessToken, cleanId, SHEET_TABS.ADVANCES),
      readSheetTable(accessToken, cleanId, SHEET_TABS.VAT_INVOICES),
    ]);

  return computeComprehensiveReconciliation({
    spreadsheetId: cleanId,
    spreadsheetTitle: metadata.title,
    pools,
    tables: {
      customers: custSheet,
      orders: ordSheet,
      deliveries: delSheet,
      payments: paySheet,
      allocations: allocSheet,
      advances: advSheet,
      vatInvoices: vatSheet,
    },
  });
}

// ==========================================
// 7. CONFLICT RESOLUTION HELPER (WITH ACTUAL DATA APPLICATION)
// ==========================================

export function resolveSyncConflictAction(
  conflict: SyncConflictEntry,
  resolution: 'KEEP_APP' | 'KEEP_SHEET' | 'MANUAL',
  operatorName: string,
  currentPools?: { orders: Order[]; customers: Customer[] },
  manualPatch?: Record<string, any>
): {
  resolvedConflict: SyncConflictEntry;
  updatedOrder?: Order;
  updatedCustomer?: Customer;
} {
  const now = new Date().toISOString();
  const updatedConflict: SyncConflictEntry = {
    ...conflict,
    resolution,
    manualValue: manualPatch,
    resolvedAt: now,
    resolvedBy: operatorName,
  };

  const conflicts = getLocalSyncConflicts().map((c) =>
    c.id === conflict.id ? updatedConflict : c
  );
  setLocalSyncConflicts(conflicts);
  void setDoc(doc(db, 'sync_conflicts', updatedConflict.id), stripUndefined(updatedConflict), {
    merge: true,
  }).catch(() => {});

  addDataAuditEntry({
    id: `AUDIT-RES-${conflict.id}-${Date.now()}`,
    entityType: conflict.entityType,
    recordId: conflict.recordId,
    action: `RESOLVE_CONFLICT_${resolution}`,
    changedBy: operatorName,
    timestamp: now,
    fieldChanged: conflict.fieldName,
    oldValue: resolution === 'KEEP_APP' ? conflict.sheetValue : conflict.appValue,
    newValue:
      resolution === 'MANUAL'
        ? manualPatch
        : resolution === 'KEEP_APP'
        ? conflict.appValue
        : conflict.sheetValue,
    note: `Xử lý xung đột: ${
      resolution === 'KEEP_APP'
        ? 'Giữ bản App'
        : resolution === 'KEEP_SHEET'
        ? 'Áp dụng bản Sheets'
        : 'Nhập thủ công'
    }`,
  });

  let updatedOrder: Order | undefined;
  let updatedCustomer: Customer | undefined;

  if (currentPools && (resolution === 'KEEP_SHEET' || resolution === 'MANUAL')) {
    const patch = resolution === 'MANUAL' ? manualPatch || {} : conflict.sheetSnapshot || conflict.sheetValue || {};
    if (conflict.entityType === 'orders') {
      const target = currentPools.orders.find((o) => o.id === conflict.recordId);
      if (target) {
        const logEntry: OrderChangeLogEntry = {
          id: `LOG-CONF-${Date.now()}-${target.id}`,
          at: now,
          action: `Giải quyết xung đột (${resolution})`,
          field: conflict.fieldName,
          oldValue: JSON.stringify(conflict.appValue),
          newValue: JSON.stringify(patch),
          changedBy: operatorName,
        };
        updatedOrder = recalculateOrder({
          ...target,
          productionStage: patch.productionStage ?? target.productionStage,
          inputStatus: patch.inputStatus ?? target.inputStatus,
          producedQty: patch.producedQty !== undefined ? Number(patch.producedQty) : target.producedQty,
          defectQty: patch.defectQty !== undefined ? Number(patch.defectQty) : target.defectQty,
          deadline: patch.deadline ?? target.deadline,
          notes: patch.notes ?? target.notes,
          version: (target.version || 1) + 1,
          changeHistory: [logEntry, ...(target.changeHistory || [])].slice(0, 80),
          updatedAt: now,
        }) as Order;
      }
    } else if (conflict.entityType === 'customers') {
      const target = currentPools.customers.find((c) => c.id === conflict.recordId);
      if (target) {
        updatedCustomer = {
          ...target,
          name: patch.name ?? target.name,
          customerType: patch.customerType ?? target.customerType,
          phone: patch.phone ?? target.phone,
          address: patch.address ?? target.address,
          taxCode: patch.taxCode ?? target.taxCode,
          creditLimit: patch.creditLimit !== undefined ? Number(patch.creditLimit) : target.creditLimit,
          paymentTermDays:
            patch.paymentTermDays !== undefined ? Number(patch.paymentTermDays) : target.paymentTermDays,
          notes: patch.notes ?? target.notes,
          updatedAt: now,
        };
      }
    }
  }

  // Update DATA_VERSION baseline hash so the resolved state is not re-flagged as conflicting
  const key = `${conflict.entityType}::${conflict.recordId}`;
  let resolvedHash: string | undefined;
  let resolvedVer = conflict.appVersion || 1;
  if (updatedOrder) {
    resolvedHash = stableHash(buildOrderBaseline(updatedOrder));
    resolvedVer = updatedOrder.version || resolvedVer;
  } else if (updatedCustomer) {
    resolvedHash = stableHash(buildCustomerBaseline(updatedCustomer));
  } else if (resolution === 'KEEP_APP' && currentPools) {
    if (conflict.entityType === 'orders') {
      const target = currentPools.orders.find((o) => o.id === conflict.recordId);
      if (target) {
        resolvedHash = stableHash(buildOrderBaseline(target));
        resolvedVer = target.version || resolvedVer;
      }
    } else if (conflict.entityType === 'customers') {
      const target = currentPools.customers.find((c) => c.id === conflict.recordId);
      if (target) resolvedHash = stableHash(buildCustomerBaseline(target));
    }
  }

  if (resolvedHash) {
    const versions = getLocalDataVersions();
    const existingIdx = versions.findIndex((v) => v.id === key);
    const verEntry: DataVersionEntry = {
      id: key,
      entityType: conflict.entityType,
      recordId: conflict.recordId,
      appVersion: resolvedVer,
      sheetVersion: resolution === 'KEEP_SHEET' ? conflict.sheetVersion || resolvedVer : resolvedVer,
      appUpdatedAt: now,
      sheetUpdatedAt: resolution === 'KEEP_SHEET' ? conflict.sheetUpdatedAt : now,
      lastSyncedAt: now,
      lastSyncedHash: resolvedHash,
      syncStatus: resolution === 'KEEP_SHEET' ? 'SYNCED' : 'PENDING',
      lastSyncId: `RES-${conflict.id}`,
    };
    const nextVersions =
      existingIdx >= 0
        ? versions.map((v, idx) => (idx === existingIdx ? verEntry : v))
        : [...versions, verEntry];
    setLocalDataVersions(nextVersions);
    void setDoc(doc(db, 'data_versions', key), stripUndefined(verEntry), { merge: true }).catch(() => {});
  }

  // If App/Manual won, enqueue push so Google Sheets will receive the winning state
  if (resolution === 'KEEP_APP' || resolution === 'MANUAL') {
    enqueueTwoWaySync(conflict.entityType as SyncQueueItem['entityType'], conflict.recordId, 'update', {
      resolvedConflictId: conflict.id,
      resolution,
    });
  }

  return { resolvedConflict: updatedConflict, updatedOrder, updatedCustomer };
}
