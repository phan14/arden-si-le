import {
  Customer,
  CustomerAdvance,
  DeliveryRecord,
  Order,
  PaymentAllocation,
  PaymentTransaction,
  SalesReturnRecord,
  ValueAdjustmentRecord,
  VatInvoice,
} from './order';

export type SyncStatus =
  | 'SYNCED'
  | 'SYNCING'
  | 'PENDING'
  | 'FAILED'
  | 'CONFLICT'
  | 'NEEDS_AUDIT';

export type SyncDirection = 'APP_TO_SHEETS' | 'SHEETS_TO_APP' | 'BIDIRECTIONAL';

export type SyncCategory =
  | 'ALL'
  | 'CUSTOMERS'
  | 'CATALOG'
  | 'ORDERS'
  | 'DELIVERIES'
  | 'PAYMENTS'
  | 'ALLOCATIONS'
  | 'ADVANCES'
  | 'RETURNS_ADJUSTMENTS'
  | 'VAT_INVOICES'
  | 'OPERATORS_ACTIVITY'
  | 'RECONCILIATION'
  | 'SYSTEM_LOGS';

export interface SyncLogEntry {
  id: string; // e.g. "LOG-20260401-001"
  syncId?: string; // Idempotency key for batch sync run
  timestamp: string; // ISO
  direction: SyncDirection;
  category: SyncCategory;
  totalRecords: number;
  syncedCount: number;
  errorCount: number;
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED';
  operator: string;
  details: string;
}

export interface SyncQueueItem {
  id: string; // e.g. "QUEUE-..."
  syncId: string; // Idempotency key
  entityType:
    | 'customers'
    | 'catalog'
    | 'orders'
    | 'deliveries'
    | 'payments'
    | 'payment_allocations'
    | 'customer_advances'
    | 'value_adjustments'
    | 'sales_returns'
    | 'vat_invoices';
  recordId: string;
  action: 'create' | 'update' | 'delete';
  payload: any;
  status: 'pending' | 'processing' | 'failed' | 'synced';
  createdAt: string;
  updatedAt?: string;
  retryCount: number;
  lastError?: string;
}

export interface SyncErrorEntry {
  id: string; // e.g. "ERR-..."
  entityType: string;
  recordId: string;
  errorCode: string;
  errorMessage: string;
  timestamp: string;
  status: 'unresolved' | 'resolved' | 'ignored';
  retryable?: boolean;
  rawAppValue?: any;
  rawSheetValue?: any;
  resolutionNote?: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export interface SyncConflictEntry {
  id: string; // e.g. "CONF-..."
  entityType: 'customers' | 'catalog' | 'orders' | 'deliveries' | 'payments';
  recordId: string;
  recordName: string;
  fieldName: string;
  appValue: any;
  sheetValue: any;
  appSnapshot?: Record<string, any>;
  sheetSnapshot?: Record<string, any>;
  appVersion?: number;
  sheetVersion?: number;
  appUpdatedAt: string;
  sheetUpdatedAt: string;
  operator: string;
  resolution?: 'KEEP_APP' | 'KEEP_SHEET' | 'MANUAL';
  manualValue?: any;
  resolvedAt?: string;
  resolvedBy?: string;
}

export interface DataAuditEntry {
  id: string; // e.g. "AUDIT-..."
  entityType: string;
  recordId: string;
  action: string;
  changedBy: string;
  timestamp: string;
  fieldChanged?: string;
  oldValue?: any;
  newValue?: any;
  note?: string;
}

export interface DataVersionEntry {
  id: string; // `${entityType}::${recordId}`
  entityType: 'customers' | 'catalog' | 'orders' | 'deliveries' | 'payments' | 'vat_invoices';
  recordId: string;
  appVersion: number;
  sheetVersion: number;
  appUpdatedAt: string;
  sheetUpdatedAt: string;
  lastSyncedAt: string;
  lastSyncedHash: string;
  baselineSnapshot?: Record<string, any>;
  syncStatus: SyncStatus;
  lastSyncId: string;
}

export interface ReconciliationItem {
  entityType: 'customer' | 'order' | 'delivery' | 'payment' | 'allocation' | 'advance' | 'vat_invoice';
  id: string;
  name: string;
  appStatus: string;
  sheetStatus: string;
  appValue: number;
  sheetValue: number;
  difference: number;
  isMatch: boolean;
  notes?: string;
}

export interface AccountingInvariantCheck {
  totalOrderValueApp: number;
  totalDeliveredValueApp: number;
  totalPaidApp: number;
  totalAllocatedApp: number;
  totalAdvanceRemainingApp: number;
  totalDebtApp: number;
  paymentAllocationDiff: number;
  deliveryDebtDiff: number;
  isBalanced: boolean;
}

export interface ReconciliationSummary {
  timestamp: string;
  spreadsheetId: string;
  spreadsheetTitle: string;
  totalCustomersApp: number;
  totalCustomersSheet: number;
  totalOrdersApp: number;
  totalOrdersSheet: number;
  totalDeliveriesApp: number;
  totalDeliveriesSheet: number;
  totalPaymentsApp: number;
  totalPaymentsSheet: number;
  totalAllocationsApp: number;
  totalAllocationsSheet: number;
  totalAdvancesApp: number;
  totalAdvancesSheet: number;
  totalVatInvoicesApp: number;
  totalVatInvoicesSheet: number;
  totalOrderValueApp: number;
  totalOrderValueSheet: number;
  totalDeliveredValueApp: number;
  totalDeliveredValueSheet: number;
  totalPaidAmountApp: number;
  totalPaidAmountSheet: number;
  totalRemainingDebtApp: number;
  totalRemainingDebtSheet: number;
  totalAdvanceBalanceApp: number;
  totalAdvanceBalanceSheet: number;
  matchedCount: number;
  mismatchedCount: number;
  matchRatePercent: number;
  invariants: AccountingInvariantCheck;
  items: ReconciliationItem[];
}

export interface TwoWaySyncResult {
  success: boolean;
  timestamp: string;
  syncId: string;
  direction: SyncDirection;
  category: SyncCategory;
  pushedCount: number;
  pulledCount: number;
  conflictCount: number;
  errorCount: number;
  conflicts: SyncConflictEntry[];
  errors: SyncErrorEntry[];
  log: SyncLogEntry;
  updatedOrders?: Order[];
  updatedCustomers?: Customer[];
  updatedDeliveries?: DeliveryRecord[];
  updatedPayments?: PaymentTransaction[];
  updatedAllocations?: PaymentAllocation[];
  updatedAdvances?: CustomerAdvance[];
  updatedVatInvoices?: VatInvoice[];
  reconciliation?: ReconciliationSummary;
}
