import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  RefreshCw,
  ArrowUpRight,
  ArrowDownLeft,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  FileSpreadsheet,
  Database,
  ExternalLink,
  ShieldCheck,
  Clock,
  History,
  AlertCircle,
  Download,
  RotateCcw,
  Play,
  Layers,
  Edit3,
  Check,
} from 'lucide-react';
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
  SyncStatus,
} from '../types/sync';
import {
  pushAllToGoogleSheets,
  pushCategoryToGoogleSheets,
  pullAllFromGoogleSheets,
  processTwoWaySyncQueue,
  retrySyncErrorAction,
  runComprehensiveReconciliation,
  getLocalSyncLogs,
  getLocalSyncQueue,
  getLocalSyncErrors,
  getLocalSyncConflicts,
  getLocalDataAudits,
  getLocalDataVersions,
  resolveSyncConflictAction,
  resolveSyncErrorEntry,
  hydrateTwoWayLedgersFromFirestore,
  SHEET_TABS,
} from '../services/googleSheetsTwoWayService';
import {
  getSavedSyncConfig,
  saveSyncConfig,
  extractSpreadsheetId,
  SheetSyncConfig,
} from '../services/googleSheetsService';
import {
  getAccessToken,
  googleSignIn,
  isTokenExpired,
  getStoredGoogleUser,
  GoogleUserInfo,
} from '../services/googleAuthService';

interface SyncManagementViewProps {
  orders: Order[];
  customers: Customer[];
  deliveries: DeliveryRecord[];
  payments: PaymentTransaction[];
  paymentAllocations: PaymentAllocation[];
  customerAdvances: CustomerAdvance[];
  salesReturns: SalesReturnRecord[];
  valueAdjustments: ValueAdjustmentRecord[];
  vatInvoices?: VatInvoice[];
  isOnline?: boolean;
  onOrdersUpdated: (orders: Order[]) => Promise<void> | void;
  onCustomersUpdated: (customers: Customer[]) => Promise<void> | void;
  showToast: (msg: string) => void;
  operatorName?: string;
}

const STATUS_BADGE_MAP: Record<SyncStatus, { label: string; cls: string }> = {
  SYNCED: {
    label: 'ĐÃ ĐỒNG BỘ',
    cls: 'bg-emerald-950 text-emerald-400 border-emerald-700/60',
  },
  SYNCING: {
    label: 'ĐANG ĐỒNG BỘ',
    cls: 'bg-blue-950 text-blue-300 border-blue-700/60',
  },
  PENDING: {
    label: 'CHỜ ĐỒNG BỘ',
    cls: 'bg-amber-950 text-amber-300 border-amber-700/60',
  },
  FAILED: {
    label: 'ĐỒNG BỘ THẤT BẠI',
    cls: 'bg-rose-950 text-rose-300 border-rose-700/60',
  },
  CONFLICT: {
    label: 'XUNG ĐỘT DỮ LIỆU',
    cls: 'bg-purple-950 text-purple-300 border-purple-700/60',
  },
  NEEDS_AUDIT: {
    label: 'CẦN KIỂM TRA',
    cls: 'bg-orange-950 text-orange-300 border-orange-700/60',
  },
};

const CATEGORY_ACTIONS: Array<{ id: SyncCategory; label: string }> = [
  { id: 'CUSTOMERS', label: 'Khách hàng' },
  { id: 'CATALOG', label: 'Bảng giá SP' },
  { id: 'ORDERS', label: 'Đơn hàng' },
  { id: 'DELIVERIES', label: 'Phiếu giao (GH-)' },
  { id: 'PAYMENTS', label: 'Phiếu thu' },
  { id: 'ALLOCATIONS', label: 'Phân bổ' },
  { id: 'ADVANCES', label: 'Trả trước ADV' },
  { id: 'RETURNS_ADJUSTMENTS', label: 'Trả hàng & ĐC giá' },
  { id: 'VAT_INVOICES', label: 'Hóa đơn VAT' },
  { id: 'RECONCILIATION', label: 'Công nợ đối soát' },
];

export const SyncManagementView: React.FC<SyncManagementViewProps> = ({
  orders,
  customers,
  deliveries,
  payments,
  paymentAllocations,
  customerAdvances,
  salesReturns,
  valueAdjustments,
  vatInvoices = [],
  isOnline = true,
  onOrdersUpdated,
  onCustomersUpdated,
  showToast,
  operatorName = 'Nhân viên xưởng',
}) => {
  const [config, setConfig] = useState<SheetSyncConfig>(() => getSavedSyncConfig());
  const [spreadsheetInput, setSpreadsheetInput] = useState<string>(config.spreadsheetId || '');
  const [googleUser, setGoogleUser] = useState<GoogleUserInfo | null>(() => getStoredGoogleUser());
  const [accessToken, setAccessToken] = useState<string | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<
    'reconciliation' | 'queue' | 'errors' | 'history' | 'settings'
  >('reconciliation');
  const [historySubMode, setHistorySubMode] = useState<'logs' | 'audit' | 'versions'>('logs');

  // Sync ledger state
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>(() => getLocalSyncLogs());
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>(() => getLocalSyncQueue());
  const [syncErrors, setSyncErrors] = useState<SyncErrorEntry[]>(() => getLocalSyncErrors());
  const [syncConflicts, setSyncConflicts] = useState<SyncConflictEntry[]>(() =>
    getLocalSyncConflicts()
  );
  const [dataAudits, setDataAudits] = useState<DataAuditEntry[]>(() => getLocalDataAudits());
  const [dataVersions, setDataVersions] = useState<DataVersionEntry[]>(() =>
    getLocalDataVersions()
  );
  const [reconciliation, setReconciliation] = useState<ReconciliationSummary | null>(null);
  const [reconciliationFilter, setReconciliationFilter] = useState<
    'all' | 'mismatched' | 'matched'
  >('all');

  // Manual conflict edit modal state
  const [manualConflict, setManualConflict] = useState<SyncConflictEntry | null>(null);
  const [manualFormJson, setManualFormJson] = useState<string>('');

  // Explicit Workspace mutation confirmation modal state
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const refreshLedgers = useCallback(() => {
    setSyncLogs(getLocalSyncLogs());
    setSyncQueue(getLocalSyncQueue());
    setSyncErrors(getLocalSyncErrors());
    setSyncConflicts(getLocalSyncConflicts());
    setDataAudits(getLocalDataAudits());
    setDataVersions(getLocalDataVersions());
  }, []);

  const unresolvedErrorsCount = syncErrors.filter((e) => e.status === 'unresolved').length;
  const unresolvedConflictsCount = syncConflicts.filter((c) => !c.resolution).length;
  const pendingQueueCount = syncQueue.filter(
    (q) => q.status === 'pending' || q.status === 'failed'
  ).length;
  const failedQueueCount = syncQueue.filter((q) => q.status === 'failed').length;

  const computedSyncStatus: SyncStatus = isSyncing
    ? 'SYNCING'
    : unresolvedConflictsCount > 0
    ? 'CONFLICT'
    : failedQueueCount > 0
    ? 'FAILED'
    : unresolvedErrorsCount > 0 || (reconciliation && reconciliation.mismatchedCount > 0)
    ? 'NEEDS_AUDIT'
    : pendingQueueCount > 0
    ? 'PENDING'
    : 'SYNCED';

  const autoReconcileTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    void hydrateTwoWayLedgersFromFirestore().then(() => {
      refreshLedgers();
    });
    getAccessToken().then((token) => {
      setAccessToken(token);
      if (token && isTokenExpired()) {
        setAccessToken(null);
      }
    });
    const timer = setInterval(refreshLedgers, 3000);
    return () => clearInterval(timer);
  }, [refreshLedgers]);

  useEffect(() => {
    const cleanId = extractSpreadsheetId(config.spreadsheetId || spreadsheetInput);
    if (
      cleanId &&
      accessToken &&
      isOnline &&
      reconciliation === null &&
      !autoReconcileTriggeredRef.current
    ) {
      autoReconcileTriggeredRef.current = true;
      void handleRunReconciliation();
    }
  }, [accessToken, config.spreadsheetId, spreadsheetInput, isOnline, reconciliation]);

  const totalAppRecords =
    customers.length +
    orders.length +
    deliveries.length +
    payments.length +
    paymentAllocations.length +
    customerAdvances.length +
    vatInvoices.length;

  const totalSheetRecords = reconciliation
    ? reconciliation.totalCustomersSheet +
      reconciliation.totalOrdersSheet +
      reconciliation.totalDeliveriesSheet +
      reconciliation.totalPaymentsSheet +
      reconciliation.totalAllocationsSheet +
      reconciliation.totalAdvancesSheet +
      reconciliation.totalVatInvoicesSheet
    : totalAppRecords;

  const handleConnectGoogle = async () => {
    try {
      const res = await googleSignIn();
      if (res) {
        setGoogleUser(res.user);
        setAccessToken(res.accessToken);
        showToast('✓ Kết nối tài khoản Google thành công!');
      }
    } catch (err: any) {
      showToast(`✕ Lỗi kết nối Google: ${err.message}`);
    }
  };

  const handleSaveConfig = () => {
    const cleanId = extractSpreadsheetId(spreadsheetInput);
    if (!cleanId) {
      showToast('✕ Vui lòng nhập link hoặc ID Google Sheet hợp lệ');
      return;
    }
    const nextConfig: SheetSyncConfig = {
      ...config,
      spreadsheetId: cleanId,
      autoSync: true,
      lastSyncedAt: config.lastSyncedAt,
    };
    saveSyncConfig(nextConfig);
    setConfig(nextConfig);
    showToast('✓ Đã lưu cấu hình Google Sheet!');
  };

  const validateReady = async (): Promise<{ cleanId: string; token: string } | null> => {
    const cleanId = extractSpreadsheetId(config.spreadsheetId || spreadsheetInput);
    if (!cleanId) {
      showToast('✕ Vui lòng cấu hình ID Google Sheet trước khi đồng bộ.');
      return null;
    }
    if (!isOnline) {
      showToast('⚠️ Đang mất kết nối mạng. Các thay đổi được giữ an toàn trong Hàng đợi (CHỜ ĐỒNG BỘ).');
      return null;
    }
    const token = await getAccessToken();
    if (!token) {
      showToast('✕ Cần đăng nhập tài khoản Google để thực hiện.');
      return null;
    }
    return { cleanId, token };
  };

  const handleRunReconciliation = async (explicitOrders?: Order[], explicitCustomers?: Customer[]) => {
    const cleanId = extractSpreadsheetId(config.spreadsheetId || spreadsheetInput);
    if (!cleanId) return;
    const token = await getAccessToken();
    if (!token) return;

    try {
      const summary = await runComprehensiveReconciliation(token, cleanId, {
        customers: explicitCustomers || customers,
        orders: explicitOrders || orders,
        deliveries,
        payments,
        allocations: paymentAllocations,
        advances: customerAdvances,
        vatInvoices,
      });
      setReconciliation(summary);
    } catch (err) {
      console.warn('Reconciliation run warning:', err);
    }
  };

  // 1. Push All App -> Sheets (with explicit confirmation)
  const executePushAll = async () => {
    const ready = await validateReady();
    if (!ready) return;

    setIsSyncing(true);
    try {
      const result = await pushAllToGoogleSheets(ready.token, ready.cleanId, {
        customers,
        orders,
        deliveries,
        payments,
        allocations: paymentAllocations,
        advances: customerAdvances,
        salesReturns,
        valueAdjustments,
        vatInvoices,
        operatorName,
      });

      const updatedCfg = { ...config, spreadsheetId: ready.cleanId, lastSyncedAt: new Date().toISOString() };
      saveSyncConfig(updatedCfg);
      setConfig(updatedCfg);
      refreshLedgers();

      if (result.errors.length > 0) {
        showToast(`⚠️ Đẩy dữ liệu hoàn tất một phần (${result.pushedCount} dòng), có ${result.errors.length} lỗi cần kiểm tra.`);
      } else {
        showToast(`✓ Đã đẩy thành công ${result.pushedCount} bản ghi lên 18 tab Google Sheets!`);
      }
      await handleRunReconciliation();
    } catch (err: any) {
      refreshLedgers();
      showToast(`✕ Lỗi đẩy dữ liệu: ${err.message}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const requestPushAll = () => {
    setPendingConfirm({
      title: 'Xác nhận Đẩy toàn bộ Data Core → Google Sheets',
      description: `Hệ thống sẽ ghi ${orders.length} đơn hàng, ${customers.length} khách hàng, ${deliveries.length} phiếu giao, ${payments.length} phiếu thu và toàn bộ bảng đối soát lên 18 tab Google Sheets. Dữ liệu sai lệch trên Sheets sẽ được chuẩn hóa theo Data Core.`,
      confirmLabel: 'Xác nhận đẩy lên Sheets',
      onConfirm: executePushAll,
    });
  };

  // 2. Pull All Sheets -> App with Financial Guard & Conflict Detection
  const handlePullAll = async () => {
    const ready = await validateReady();
    if (!ready) return;

    setIsSyncing(true);
    try {
      const result = await pullAllFromGoogleSheets(ready.token, ready.cleanId, {
        customers,
        orders,
        deliveries,
        payments,
        allocations: paymentAllocations,
        advances: customerAdvances,
        vatInvoices,
        operatorName,
      });

      if (result.touchedCustomerIds.length > 0) {
        await onCustomersUpdated(result.updatedCustomers);
      }
      if (result.touchedOrderIds.length > 0) {
        await onOrdersUpdated(result.updatedOrders);
      }

      refreshLedgers();
      if (result.conflicts.length > 0 || result.errors.length > 0) {
        setActiveSubTab('errors');
        showToast(
          `⚠️ Kéo ${result.pulledCount} bản ghi hợp lệ. Phát hiện ${result.conflicts.length} xung đột & chặn ${result.errors.length} lỗi!`
        );
      } else {
        showToast(`✓ Đã kéo và đồng bộ ${result.pulledCount} bản ghi hợp lệ từ Google Sheets về App!`);
      }
      await handleRunReconciliation(
        result.touchedOrderIds.length > 0 ? result.updatedOrders : orders,
        result.touchedCustomerIds.length > 0 ? result.updatedCustomers : customers
      );
    } catch (err: any) {
      showToast(`✕ Lỗi kéo dữ liệu: ${err.message}`);
    } finally {
      setIsSyncing(false);
    }
  };

  // 3. Full Two-Way Sync (with confirmation)
  const executeTwoWaySync = async () => {
    const ready = await validateReady();
    if (!ready) return;

    setIsSyncing(true);
    try {
      const pullRes = await pullAllFromGoogleSheets(ready.token, ready.cleanId, {
        customers,
        orders,
        deliveries,
        payments,
        allocations: paymentAllocations,
        advances: customerAdvances,
        vatInvoices,
        operatorName,
      });

      const effectiveCustomers =
        pullRes.touchedCustomerIds.length > 0 ? pullRes.updatedCustomers : customers;
      const effectiveOrders =
        pullRes.touchedOrderIds.length > 0 ? pullRes.updatedOrders : orders;

      if (pullRes.touchedCustomerIds.length > 0) await onCustomersUpdated(effectiveCustomers);
      if (pullRes.touchedOrderIds.length > 0) await onOrdersUpdated(effectiveOrders);

      const pushRes = await pushAllToGoogleSheets(ready.token, ready.cleanId, {
        customers: effectiveCustomers,
        orders: effectiveOrders,
        deliveries,
        payments,
        allocations: paymentAllocations,
        advances: customerAdvances,
        salesReturns,
        valueAdjustments,
        vatInvoices,
        operatorName,
      });

      await processTwoWaySyncQueue(ready.token, ready.cleanId, {
        customers: effectiveCustomers,
        orders: effectiveOrders,
        deliveries,
        payments,
        allocations: paymentAllocations,
        advances: customerAdvances,
        salesReturns,
        valueAdjustments,
        vatInvoices,
        operatorName,
      });

      const updatedCfg = { ...config, spreadsheetId: ready.cleanId, lastSyncedAt: new Date().toISOString() };
      saveSyncConfig(updatedCfg);
      setConfig(updatedCfg);
      refreshLedgers();

      if (pullRes.conflicts.length > 0 || pullRes.errors.length > 0 || pushRes.errors.length > 0) {
        setActiveSubTab('errors');
        showToast(
          `⚠️ Đồng bộ 2 chiều xong (Đẩy: ${pushRes.pushedCount}, Kéo: ${pullRes.pulledCount}) — Có ${pullRes.conflicts.length} xung đột / ${pullRes.errors.length + pushRes.errors.length} lỗi cần xử lý!`
        );
      } else {
        showToast(
          `✓ Đồng bộ 2 chiều hoàn tất 100%! Đẩy: ${pushRes.pushedCount} | Kéo: ${pullRes.pulledCount}`
        );
      }
      await handleRunReconciliation(effectiveOrders, effectiveCustomers);
    } catch (err: any) {
      refreshLedgers();
      showToast(`✕ Đồng bộ thất bại: ${err.message}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const requestTwoWaySync = () => {
    setPendingConfirm({
      title: 'Xác nhận Đồng bộ Hai chiều ARDEN ↔ Google Sheets',
      description: `Hệ thống sẽ kiểm tra cập nhật hợp lệ từ Google Sheets (bảo vệ giao dịch tài chính & phát hiện xung đột phiên bản), sau đó cập nhật đồng nhất ${totalAppRecords} bản ghi trên 18 tab Google Sheets.`,
      confirmLabel: 'Bắt đầu Đồng bộ 2 chiều',
      onConfirm: executeTwoWaySync,
    });
  };

  // 4. Per-category Sync
  const requestSyncCategory = (category: SyncCategory, label: string) => {
    setPendingConfirm({
      title: `Xác nhận đồng bộ riêng phân hệ: ${label}`,
      description: `Đẩy dữ liệu chuẩn từ ARDEN Data Core cho phân hệ "${label}" lên Google Sheets.`,
      confirmLabel: `Đồng bộ ${label}`,
      onConfirm: async () => {
        const ready = await validateReady();
        if (!ready) return;
        setIsSyncing(true);
        try {
          const res = await pushCategoryToGoogleSheets(ready.token, ready.cleanId, category, {
            customers,
            orders,
            deliveries,
            payments,
            allocations: paymentAllocations,
            advances: customerAdvances,
            salesReturns,
            valueAdjustments,
            vatInvoices,
            operatorName,
          });
          refreshLedgers();
          if (res.errors.length === 0) {
            showToast(`✓ Đã đồng bộ phân hệ "${label}" (${res.pushedCount} dòng) lên Google Sheets!`);
          } else {
            showToast(`✕ Đồng bộ "${label}" thất bại: ${res.errors[0].errorMessage}`);
          }
        } catch (err: any) {
          refreshLedgers();
          showToast(`✕ Đồng bộ "${label}" thất bại: ${err?.message || 'Lỗi kết nối Google Sheets'}`);
        } finally {
          setIsSyncing(false);
        }
      },
    });
  };

  // 5. Flush Queue
  const handleFlushQueue = async () => {
    const ready = await validateReady();
    if (!ready) return;
    setIsSyncing(true);
    try {
      const res = await processTwoWaySyncQueue(ready.token, ready.cleanId, {
        customers,
        orders,
        deliveries,
        payments,
        allocations: paymentAllocations,
        advances: customerAdvances,
        salesReturns,
        valueAdjustments,
        vatInvoices,
        operatorName,
      });
      refreshLedgers();
      if (res.failed > 0) {
        showToast(`⚠️ Đã xử lý ${res.processed} mục hàng đợi, còn ${res.failed} mục lỗi.`);
      } else {
        showToast(`✓ Đã đẩy xong ${res.processed} mục từ Hàng đợi lên Google Sheets!`);
      }
    } catch (err: any) {
      refreshLedgers();
      showToast(`✕ Lỗi xử lý hàng đợi: ${err?.message || 'Lỗi kết nối Google Sheets'}`);
    } finally {
      setIsSyncing(false);
    }
  };

  // 6. Retry Individual Error
  const handleRetryError = async (errEntry: SyncErrorEntry) => {
    const ready = await validateReady();
    if (!ready) return;
    setIsSyncing(true);
    try {
      const res = await retrySyncErrorAction(ready.token, ready.cleanId, errEntry, {
        customers,
        orders,
        deliveries,
        payments,
        allocations: paymentAllocations,
        advances: customerAdvances,
        salesReturns,
        valueAdjustments,
        vatInvoices,
        operatorName,
      });
      refreshLedgers();
      showToast(res.message);
      if (res.success) await handleRunReconciliation();
    } catch (err: any) {
      refreshLedgers();
      showToast(`✕ Lỗi thử lại: ${err?.message || 'Lỗi kết nối Google Sheets'}`);
    } finally {
      setIsSyncing(false);
    }
  };

  // 7. Resolve Conflict (with actual App + Firestore persistence & Sheet sync)
  const handleResolveConflict = async (
    conflict: SyncConflictEntry,
    resolution: 'KEEP_APP' | 'KEEP_SHEET' | 'MANUAL',
    manualPatch?: Record<string, any>
  ) => {
    const res = resolveSyncConflictAction(
      conflict,
      resolution,
      operatorName,
      { orders, customers },
      manualPatch
    );

    if (res.updatedOrder) {
      const nextOrders = orders.map((o) => (o.id === res.updatedOrder!.id ? res.updatedOrder! : o));
      await onOrdersUpdated(nextOrders);
    }
    if (res.updatedCustomer) {
      const nextCusts = customers.map((c) =>
        c.id === res.updatedCustomer!.id ? res.updatedCustomer! : c
      );
      await onCustomersUpdated(nextCusts);
    }

    refreshLedgers();
    showToast(
      `✓ Đã giải quyết xung đột ${conflict.recordId}: ${
        resolution === 'KEEP_APP'
          ? 'Giữ dữ liệu App'
          : resolution === 'KEEP_SHEET'
          ? 'Áp dụng dữ liệu Sheets & lưu Firestore'
          : 'Áp dụng chỉnh sửa thủ công'
      }`
    );
  };

  const handleExportReconciliationReport = () => {
    if (!reconciliation) {
      showToast('✕ Chưa có dữ liệu đối soát. Vui lòng bấm "Đối soát sai lệch".');
      return;
    }
    const blob = new Blob([JSON.stringify(reconciliation, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ARDEN_DoiSoat_App_Sheets_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('✓ Đã xuất báo cáo đối soát JSON!');
  };

  const filteredReconciliationItems = (reconciliation?.items || []).filter((item) => {
    if (reconciliationFilter === 'mismatched') return !item.isMatch;
    if (reconciliationFilter === 'matched') return item.isMatch;
    return true;
  });

  const badgeInfo = STATUS_BADGE_MAP[computedSyncStatus];

  return (
    <div className="space-y-6 max-w-7xl mx-auto p-4 sm:p-6 pb-12">
      {/* Top Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-white shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 flex items-center justify-center text-white shadow-md shrink-0">
              <RefreshCw className={`w-5 h-5 ${isSyncing ? 'animate-spin' : ''}`} />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold flex flex-wrap items-center gap-2">
                <span>Quản Lý Đồng Bộ Dữ Liệu Hai Chiều</span>
                <span
                  data-testid="sync-status-badge"
                  className={`text-[11px] px-2.5 py-0.5 rounded-full border font-mono font-semibold ${badgeInfo.cls}`}
                >
                  {badgeInfo.label}
                </span>
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                ARDEN DATA CORE ↔ 18 Tab Google Sheets • Đối soát theo ID duy nhất •{' '}
                {config.lastSyncedAt
                  ? `Đồng bộ cuối: ${
                      Number.isNaN(new Date(config.lastSyncedAt).getTime())
                        ? config.lastSyncedAt
                        : new Date(config.lastSyncedAt).toLocaleString('vi-VN')
                    }`
                  : 'Chưa đồng bộ lần nào'}
              </p>
            </div>
          </div>
        </div>

        {/* Global Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={requestTwoWaySync}
            disabled={isSyncing}
            className="flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md transition-all cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>Đồng bộ 2 chiều toàn bộ</span>
          </button>

          <button
            type="button"
            onClick={requestPushAll}
            disabled={isSyncing}
            className="flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-medium border border-slate-700 transition-colors cursor-pointer disabled:opacity-50"
          >
            <ArrowUpRight className="w-4 h-4 text-emerald-400" />
            <span>Đẩy App → Sheets</span>
          </button>

          <button
            type="button"
            onClick={handlePullAll}
            disabled={isSyncing}
            className="flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-medium border border-slate-700 transition-colors cursor-pointer disabled:opacity-50"
          >
            <ArrowDownLeft className="w-4 h-4 text-blue-400" />
            <span>Kéo Sheets → App</span>
          </button>

          <button
            type="button"
            onClick={() => handleRunReconciliation()}
            disabled={isSyncing}
            className="flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-medium border border-slate-700 transition-colors cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4 text-amber-400" />
            <span>Đối soát sai lệch</span>
          </button>
        </div>
      </div>

      {/* 6 Key Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Bản ghi App</span>
            <Database className="w-4 h-4 text-blue-500" />
          </div>
          <div className="text-xl font-bold text-slate-800 mt-2 font-mono">{totalAppRecords}</div>
          <div className="text-[11px] text-slate-500 mt-1">Data Core chuẩn</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Bản ghi Sheets</span>
            <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-xl font-bold text-slate-800 mt-2 font-mono">{totalSheetRecords}</div>
          <div className="text-[11px] text-slate-500 mt-1">18 tab đồng bộ</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Tỷ lệ khớp ID</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl font-bold text-emerald-600 mt-2 font-mono">
            {reconciliation ? reconciliation.matchedCount : totalAppRecords}
          </div>
          <div className="text-[11px] text-emerald-600 font-semibold mt-1">
            {reconciliation ? `${reconciliation.matchRatePercent}% khớp ID` : 'Chờ đối soát'}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Hàng đợi (Queue)</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-xl font-bold text-amber-600 mt-2 font-mono">{pendingQueueCount}</div>
          <div className="text-[11px] text-slate-500 mt-1">
            {isOnline ? 'Chờ đẩy lên Sheets' : 'Offline — đang giữ'}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Lỗi đồng bộ</span>
            <XCircle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-xl font-bold text-rose-600 mt-2 font-mono">
            {unresolvedErrorsCount}
          </div>
          <div className="text-[11px] text-rose-500 mt-1">Chặn vi phạm tài chính</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Xung đột (Conflicts)</span>
            <AlertTriangle className="w-4 h-4 text-purple-500" />
          </div>
          <div className="text-xl font-bold text-purple-600 mt-2 font-mono">
            {unresolvedConflictsCount}
          </div>
          <div className="text-[11px] text-purple-600 mt-1">Cần người duyệt</div>
        </div>
      </div>

      {/* Per-Category Quick Sync Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <Layers className="w-4 h-4 text-emerald-600" />
            <span>Đồng Bộ Riêng Từng Phân Hệ (APP → SHEETS)</span>
          </div>
          <span className="text-[11px] text-slate-400">
            Cập nhật cục bộ 1 bảng dữ liệu mà không cần đẩy lại toàn bộ
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {CATEGORY_ACTIONS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              disabled={isSyncing}
              onClick={() => requestSyncCategory(cat.id, cat.label)}
              className="px-2.5 py-1.5 bg-slate-50 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Connection Bar & Quick Configuration */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3 w-full md:w-auto">
          <div
            className={`w-3 h-3 rounded-full shrink-0 ${
              !isOnline
                ? 'bg-amber-500'
                : accessToken
                ? 'bg-emerald-500 animate-pulse'
                : 'bg-rose-500'
            }`}
          />
          <div className="text-xs">
            <span className="font-semibold text-slate-700">Trạng thái Google: </span>
            {!isOnline ? (
              <span className="text-amber-700 font-medium">Mất kết nối mạng (Đang giữ hàng đợi offline)</span>
            ) : accessToken ? (
              <span className="text-emerald-700 font-medium">
                Đã kết nối ({googleUser?.email || 'Tài khoản Google'})
              </span>
            ) : (
              <span className="text-rose-600 font-medium">Chưa kết nối hoặc hết hạn token</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          {!accessToken && (
            <button
              type="button"
              onClick={handleConnectGoogle}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-medium transition-colors cursor-pointer shrink-0"
            >
              Đăng nhập Google
            </button>
          )}

          <div className="flex items-center gap-1.5 flex-1 md:w-96">
            <input
              type="text"
              value={spreadsheetInput}
              onChange={(e) => setSpreadsheetInput(e.target.value)}
              placeholder="Dán link hoặc ID Google Sheet tại đây..."
              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="button"
              onClick={handleSaveConfig}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-medium shrink-0 cursor-pointer"
            >
              Lưu
            </button>
          </div>

          {config.spreadsheetId && (
            <a
              href={`https://docs.google.com/spreadsheets/d/${config.spreadsheetId}`}
              target="_blank"
              rel="noreferrer"
              className="p-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 rounded-lg text-xs flex items-center justify-center shrink-0 cursor-pointer"
              title="Mở Google Sheet trên tab mới"
            >
              <ExternalLink className="w-4 h-4 text-emerald-600" />
            </a>
          )}
        </div>
      </div>

      {/* Sub Tabs Navigation */}
      <div className="flex flex-wrap border-b border-slate-200 gap-2">
        <button
          type="button"
          onClick={() => setActiveSubTab('reconciliation')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer ${
            activeSubTab === 'reconciliation'
              ? 'border-emerald-600 text-emerald-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Bảng Đối Soát Chi Tiết</span>
          {reconciliation && (
            <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-600 font-mono">
              {reconciliation.items.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('queue')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer ${
            activeSubTab === 'queue'
              ? 'border-emerald-600 text-emerald-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Clock className="w-4 h-4" />
          <span>Hàng Đợi Đồng Bộ</span>
          <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-amber-100 text-amber-700 font-mono">
            {pendingQueueCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('errors')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer ${
            activeSubTab === 'errors'
              ? 'border-emerald-600 text-emerald-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <AlertCircle className="w-4 h-4" />
          <span>Lỗi & Xung Đột Dữ Liệu</span>
          {(unresolvedErrorsCount > 0 || unresolvedConflictsCount > 0) && (
            <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-rose-100 text-rose-700 font-mono">
              {unresolvedErrorsCount + unresolvedConflictsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('history')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer ${
            activeSubTab === 'history'
              ? 'border-emerald-600 text-emerald-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <History className="w-4 h-4" />
          <span>Nhật Ký & Phiên Bản (SYNC_LOG / AUDIT)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('settings')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer ${
            activeSubTab === 'settings'
              ? 'border-emerald-600 text-emerald-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>Cấu Trúc 18 Tab Google Sheets</span>
        </button>
      </div>

      {/* Sub Tab 1: Reconciliation View */}
      {activeSubTab === 'reconciliation' && (
        <div className="space-y-4">
          {/* Accounting Invariant Balance Box */}
          {reconciliation && (
            <div
              className={`p-4 rounded-xl border text-xs grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 ${
                reconciliation.invariants.isBalanced
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : 'bg-rose-50/70 border-rose-200'
              }`}
            >
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Giá trị đặt hàng</div>
                <div className="font-mono font-bold text-slate-800 mt-0.5">
                  {reconciliation.invariants.totalOrderValueApp.toLocaleString()}đ
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Giá trị đã giao</div>
                <div className="font-mono font-bold text-slate-800 mt-0.5">
                  {reconciliation.invariants.totalDeliveredValueApp.toLocaleString()}đ
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Tổng tiền đã thu</div>
                <div className="font-mono font-bold text-emerald-700 mt-0.5">
                  {reconciliation.invariants.totalPaidApp.toLocaleString()}đ
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Đã phân bổ Bill</div>
                <div className="font-mono font-bold text-blue-700 mt-0.5">
                  {reconciliation.invariants.totalAllocatedApp.toLocaleString()}đ
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Tiền đặt trước ADV</div>
                <div className="font-mono font-bold text-indigo-700 mt-0.5">
                  {reconciliation.invariants.totalAdvanceRemainingApp.toLocaleString()}đ
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Công nợ còn lại</div>
                <div className="font-mono font-bold text-rose-700 mt-0.5">
                  {reconciliation.invariants.totalDebtApp.toLocaleString()}đ
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Cân đối kế toán</div>
                <div
                  className={`font-bold mt-0.5 ${
                    reconciliation.invariants.isBalanced ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {reconciliation.invariants.isBalanced
                    ? '✓ CÂN BẰNG 100%'
                    : `✕ Lệch ${reconciliation.invariants.deliveryDebtDiff.toLocaleString()}đ`}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-600">Lọc kết quả:</span>
              <div className="flex gap-1">
                {(['all', 'mismatched', 'matched'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setReconciliationFilter(mode)}
                    className={`px-2.5 py-1 text-xs rounded-lg transition-colors cursor-pointer ${
                      reconciliationFilter === mode
                        ? 'bg-slate-800 text-white font-medium'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {mode === 'all'
                      ? 'Tất cả'
                      : mode === 'mismatched'
                      ? 'Lệch cần xử lý'
                      : 'Khớp 100%'}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleExportReconciliationReport}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất Báo Cáo Đối Soát JSON</span>
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 font-semibold">
                  <tr>
                    <th className="px-4 py-3">Phân hệ</th>
                    <th className="px-4 py-3">Mã ID (Khóa chính)</th>
                    <th className="px-4 py-3">Tên Đối Tượng / Nghiệp Vụ</th>
                    <th className="px-4 py-3 text-right">Giá trị App (Data Core)</th>
                    <th className="px-4 py-3 text-right">Giá trị Sheets</th>
                    <th className="px-4 py-3 text-right">Chênh lệch</th>
                    <th className="px-4 py-3 text-center">Trạng thái</th>
                    <th className="px-4 py-3">Ghi chú đối chiếu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredReconciliationItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        {reconciliation
                          ? 'Không có bản ghi phù hợp với bộ lọc.'
                          : 'Chưa chạy đối soát. Bấm "Đối soát sai lệch" ở thanh công cụ phía trên để so sánh từng ID giữa App và Sheets.'}
                      </td>
                    </tr>
                  ) : (
                    filteredReconciliationItems.map((item, idx) => (
                      <tr key={`${item.entityType}-${item.id}-${idx}`} className="hover:bg-slate-50/80">
                        <td className="px-4 py-2.5 font-medium text-slate-500 uppercase text-[10px]">
                          {item.entityType}
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-800">{item.id}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-700">{item.name}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                          {item.appValue.toLocaleString()}đ
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                          {item.sheetValue.toLocaleString()}đ
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {item.difference === 0 ? (
                            <span className="text-slate-400">0đ</span>
                          ) : (
                            <span className="text-rose-600 font-bold">
                              {item.difference > 0 ? '+' : ''}
                              {item.difference.toLocaleString()}đ
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {item.isMatch ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3" />
                              Khớp
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                              <AlertTriangle className="w-3 h-3" />
                              Lệch
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-500 text-[11px]">{item.notes}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Sub Tab 2: Queue View */}
      {activeSubTab === 'queue' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-800">
                Hàng Đợi Đồng Bộ & Chống Trùng Lặp (SYNC_QUEUE)
              </h3>
              <p className="text-xs text-slate-500">
                Ghi nhận khi mất mạng hoặc chờ đẩy — chỉ đánh dấu hoàn tất sau khi Google Sheets phản hồi HTTP 200 OK
              </p>
            </div>
            <button
              type="button"
              onClick={handleFlushQueue}
              disabled={isSyncing || pendingQueueCount === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-lg text-xs font-semibold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Đẩy hàng đợi ngay ({pendingQueueCount})</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Mã Hàng Đợi / Sync ID</th>
                  <th className="px-4 py-3">Phân hệ</th>
                  <th className="px-4 py-3">Mã Bản Ghi</th>
                  <th className="px-4 py-3">Hành Động</th>
                  <th className="px-4 py-3">Lần Thử</th>
                  <th className="px-4 py-3">Thời Gian Tạo</th>
                  <th className="px-4 py-3">Trạng Thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {syncQueue.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      Hàng đợi trống. Toàn bộ thay đổi đã được đồng bộ.
                    </td>
                  </tr>
                ) : (
                  syncQueue.map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                        <div>{q.id}</div>
                        <div className="text-[10px] text-slate-400">{q.syncId}</div>
                      </td>
                      <td className="px-4 py-2.5 uppercase font-medium">{q.entityType}</td>
                      <td className="px-4 py-2.5 font-mono font-bold text-slate-800">{q.recordId}</td>
                      <td className="px-4 py-2.5 font-semibold text-blue-600">{q.action}</td>
                      <td className="px-4 py-2.5 font-mono">{q.retryCount}</td>
                      <td className="px-4 py-2.5 text-slate-500 font-mono text-[11px]">
                        {q.createdAt.slice(0, 19).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                            q.status === 'synced'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : q.status === 'failed'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          {q.status === 'synced'
                            ? 'ĐÃ ĐỒNG BỘ'
                            : q.status === 'failed'
                            ? 'THẤT BẠI'
                            : 'CHỜ ĐỒNG BỘ'}
                        </span>
                        {q.lastError && (
                          <div className="text-[10px] text-rose-600 mt-0.5 max-w-xs truncate">
                            {q.lastError}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub Tab 3: Errors & Conflicts */}
      {activeSubTab === 'errors' && (
        <div className="space-y-6">
          {/* Conflicts Resolution Box */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200 bg-purple-50/50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-purple-600" />
                <h3 className="text-sm font-bold text-slate-800">
                  Xung Đột Dữ Liệu Phát Hiện Khi Sửa Đồng Thời (App ↔ Sheets)
                </h3>
              </div>
              <span className="text-xs text-purple-700 font-medium">
                {unresolvedConflictsCount} xung đột cần giải quyết
              </span>
            </div>

            <div className="p-4 divide-y divide-slate-100">
              {syncConflicts.filter((c) => !c.resolution).length === 0 ? (
                <div className="py-6 text-center text-slate-400 text-xs">
                  Không có xung đột dữ liệu nào đang tồn đọng.
                </div>
              ) : (
                syncConflicts
                  .filter((c) => !c.resolution)
                  .map((conf) => (
                    <div key={conf.id} className="py-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-slate-800 text-xs flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-800 uppercase text-[10px]">
                            {conf.entityType}
                          </span>
                          <span>Mã: {conf.recordId}</span>
                          <span className="text-slate-500 font-normal">({conf.recordName})</span>
                        </div>
                        <span className="text-[11px] text-slate-500 font-mono">
                          Trường lệch: {conf.fieldName}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                        <div>
                          <div className="flex items-center justify-between text-[11px] font-bold text-blue-700 mb-1">
                            <span>Bản trên App (Data Core) v{conf.appVersion || 1}</span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {conf.appUpdatedAt.slice(0, 19).replace('T', ' ')}
                            </span>
                          </div>
                          <pre className="p-2 bg-white rounded border border-blue-200 font-mono text-[11px] text-slate-800 whitespace-pre-wrap">
                            {typeof conf.appValue === 'object'
                              ? JSON.stringify(conf.appValue, null, 2)
                              : String(conf.appValue)}
                          </pre>
                        </div>
                        <div>
                          <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700 mb-1">
                            <span>Bản trên Google Sheets v{conf.sheetVersion || 1}</span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {conf.sheetUpdatedAt.slice(0, 19).replace('T', ' ')}
                            </span>
                          </div>
                          <pre className="p-2 bg-white rounded border border-emerald-200 font-mono text-[11px] text-slate-800 whitespace-pre-wrap">
                            {typeof conf.sheetValue === 'object'
                              ? JSON.stringify(conf.sheetValue, null, 2)
                              : String(conf.sheetValue)}
                          </pre>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleResolveConflict(conf, 'KEEP_APP')}
                          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          Giữ bản App (Ưu tiên App)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResolveConflict(conf, 'KEEP_SHEET')}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          Áp dụng bản Sheets → App
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setManualConflict(conf);
                            setManualFormJson(
                              JSON.stringify(conf.appValue || conf.sheetValue || {}, null, 2)
                            );
                          }}
                          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Sửa thủ công</span>
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>

          {/* Sync Errors & Financial Protection Log */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200 bg-rose-50/50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-800">
                  Lỗi Ràng Buộc, Validation & Bảo Vệ Giao Dịch Tài Chính (SYNC_ERRORS)
                </h3>
              </div>
              <span className="text-xs text-rose-700 font-medium">
                {unresolvedErrorsCount} lỗi chưa xử lý / {syncErrors.length} tổng
              </span>
            </div>

            <div className="p-4 space-y-3">
              {syncErrors.length === 0 ? (
                <div className="py-6 text-center text-slate-400 text-xs">
                  Không có lỗi đồng bộ nào. Toàn bộ ràng buộc dữ liệu được tuân thủ nghiêm ngặt.
                </div>
              ) : (
                syncErrors.map((err) => (
                  <div
                    key={err.id}
                    className={`p-3 rounded-lg border text-xs flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                      err.status === 'resolved'
                        ? 'bg-slate-50 border-slate-200 opacity-75'
                        : 'bg-rose-50/40 border-rose-200'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 bg-rose-100 text-rose-800 font-mono font-bold rounded text-[10px]">
                          {err.errorCode}
                        </span>
                        <span className="font-bold text-slate-800">
                          {err.entityType} • {err.recordId}
                        </span>
                        <span className="text-slate-400 font-mono text-[11px]">
                          ({err.timestamp.slice(0, 19).replace('T', ' ')})
                        </span>
                        {err.status === 'resolved' && (
                          <span className="px-2 py-0.5 bg-emerald-100 text-emerald-700 rounded text-[10px] font-bold">
                            ĐÃ XỬ LÝ
                          </span>
                        )}
                      </div>
                      <div className="text-rose-700 font-medium">{err.errorMessage}</div>
                      {err.resolutionNote && (
                        <div className="text-[11px] text-emerald-700">✓ {err.resolutionNote}</div>
                      )}
                    </div>

                    {err.status === 'unresolved' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isSyncing}
                          onClick={() => handleRetryError(err)}
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Đồng bộ lại từ Data Core</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            resolveSyncErrorEntry(err.id, operatorName, 'Đã kiểm tra & xác nhận');
                            refreshLedgers();
                          }}
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-[11px] font-semibold cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          <span>Đóng lỗi</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sub Tab 4: Sync History, Audit & Versions */}
      {activeSubTab === 'history' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-800">
              Nhật Ký Đồng Bộ, Kiểm Toán Dữ Liệu & Phiên Bản (DATA_VERSION)
            </h3>
            <div className="flex gap-1">
              {[
                { id: 'logs', label: `SYNC_LOG (${syncLogs.length})` },
                { id: 'audit', label: `DATA_AUDIT (${dataAudits.length})` },
                { id: 'versions', label: `DATA_VERSION (${dataVersions.length})` },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setHistorySubMode(m.id as any)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    historySubMode === m.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {historySubMode === 'logs' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Mã Log / Sync ID</th>
                    <th className="px-4 py-3">Thời Gian</th>
                    <th className="px-4 py-3">Hướng Đồng Bộ</th>
                    <th className="px-4 py-3">Nhóm Dữ Liệu</th>
                    <th className="px-4 py-3 text-right">Bản Ghi</th>
                    <th className="px-4 py-3 text-center">Trạng Thái</th>
                    <th className="px-4 py-3">Người Thao Tác</th>
                    <th className="px-4 py-3">Chi Tiết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {syncLogs.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        Chưa có nhật ký đồng bộ.
                      </td>
                    </tr>
                  ) : (
                    syncLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-2.5 font-mono text-slate-600 text-[11px]">
                          <div className="font-semibold">{log.id}</div>
                          {log.syncId && <div className="text-[10px] text-slate-400">{log.syncId}</div>}
                        </td>
                        <td className="px-4 py-2.5 text-slate-500 font-mono text-[11px]">
                          {log.timestamp.slice(0, 19).replace('T', ' ')}
                        </td>
                        <td className="px-4 py-2.5 font-medium">
                          {log.direction === 'APP_TO_SHEETS' ? (
                            <span className="text-emerald-700 flex items-center gap-1 font-semibold">
                              <ArrowUpRight className="w-3.5 h-3.5" />
                              App → Sheets
                            </span>
                          ) : log.direction === 'SHEETS_TO_APP' ? (
                            <span className="text-blue-700 flex items-center gap-1 font-semibold">
                              <ArrowDownLeft className="w-3.5 h-3.5" />
                              Sheets → App
                            </span>
                          ) : (
                            <span className="text-purple-700 flex items-center gap-1 font-semibold">
                              <RefreshCw className="w-3.5 h-3.5" />
                              Hai Chiều
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 uppercase font-medium text-slate-700">
                          {log.category}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                          {log.totalRecords}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              log.status === 'SUCCESS'
                                ? 'bg-emerald-100 text-emerald-800'
                                : log.status === 'PARTIAL'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-700">{log.operator}</td>
                        <td className="px-4 py-2.5 text-slate-500 text-[11px] max-w-xs truncate">
                          {log.details}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {historySubMode === 'audit' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">AUDIT_ID</th>
                    <th className="px-4 py-3">Thời Gian</th>
                    <th className="px-4 py-3">Phân Hệ / ID</th>
                    <th className="px-4 py-3">Thao Tác</th>
                    <th className="px-4 py-3">Người Sửa</th>
                    <th className="px-4 py-3">Trường</th>
                    <th className="px-4 py-3">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dataAudits.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        Chưa có bản ghi kiểm toán DATA_AUDIT.
                      </td>
                    </tr>
                  ) : (
                    dataAudits.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">{a.id}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                          {a.timestamp.slice(0, 19).replace('T', ' ')}
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-800">
                          {a.entityType} / {a.recordId}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-blue-700">{a.action}</td>
                        <td className="px-4 py-2.5">{a.changedBy}</td>
                        <td className="px-4 py-2.5 text-slate-600">{a.fieldChanged || '-'}</td>
                        <td className="px-4 py-2.5 text-slate-500">{a.note || '-'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {historySubMode === 'versions' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">ENTITY_KEY</th>
                    <th className="px-4 py-3">App Ver</th>
                    <th className="px-4 py-3">Sheet Ver</th>
                    <th className="px-4 py-3">Đồng bộ cuối</th>
                    <th className="px-4 py-3">Hash</th>
                    <th className="px-4 py-3">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dataVersions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        Chưa có bảng phiên bản DATA_VERSION (sẽ tự động tạo sau lần đồng bộ đầu tiên).
                      </td>
                    </tr>
                  ) : (
                    dataVersions.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-800">{v.id}</td>
                        <td className="px-4 py-2.5 font-mono">v{v.appVersion}</td>
                        <td className="px-4 py-2.5 font-mono">v{v.sheetVersion}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                          {v.lastSyncedAt.slice(0, 19).replace('T', ' ')}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                          {v.lastSyncedHash}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                            {v.syncStatus}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Sub Tab 5: Structure & Security Principles */}
      {activeSubTab === 'settings' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6 shadow-xs">
          <div>
            <h3 className="text-base font-bold text-slate-800">
              Cấu Trúc 18 Tab Google Sheets Đồng Bộ Toàn Diện
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Tất cả tab dùng Cột A làm khóa định danh duy nhất (không phụ thuộc số dòng), tự động bảo vệ cảnh báo cột ID & trang tài chính:
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {Object.entries(SHEET_TABS).map(([key, name]) => (
              <div key={key} className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>Tab: {name}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Định danh chính: <span className="font-mono font-bold text-slate-700">Cột A (ID duy nhất)</span>
                </div>
              </div>
            ))}
          </div>

          <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-800 space-y-2">
            <div className="font-bold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-600" />
              <span>Nguyên Tắc An Toàn Dữ Liệu & Ràng Buộc Tài Chính:</span>
            </div>
            <ul className="list-disc list-inside space-y-1 text-[11px] pl-1">
              <li>ARDEN DATA CORE (Cloud Firestore) là nguồn dữ liệu chuẩn cao nhất.</li>
              <li>Không cho phép sửa hoặc xóa trực tiếp phiếu thu, phân bổ, bill đã khóa, hay tiền đặt trước ADV từ Google Sheets.</li>
              <li>Mọi sửa đổi đồng thời trên App & Sheets đều được phát hiện qua DATA_VERSION và đưa ra giao diện để người dùng quyết định.</li>
              <li>Mọi thao tác đồng bộ đều có SYNC_ID chống ghi đè trùng lặp và lưu lịch sử kiểm toán DATA_AUDIT.</li>
            </ul>
          </div>
        </div>
      )}

      {/* Workspace Mutation Confirmation Modal */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <h4 className="text-sm font-bold text-slate-900">{pendingConfirm.title}</h4>
            <p className="text-xs text-slate-600 leading-relaxed">{pendingConfirm.description}</p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = pendingConfirm.onConfirm;
                  setPendingConfirm(null);
                  await fn();
                }}
                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold cursor-pointer"
              >
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Conflict Resolution Modal */}
      {manualConflict && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl border border-slate-200 space-y-3">
            <h4 className="text-sm font-bold text-slate-900">
              Nhập giá trị hợp nhất thủ công ({manualConflict.recordId})
            </h4>
            <p className="text-xs text-slate-500">
              Chỉnh sửa JSON các trường cần giữ cho bản ghi {manualConflict.recordName}:
            </p>
            <textarea
              rows={8}
              value={manualFormJson}
              onChange={(e) => setManualFormJson(e.target.value)}
              className="w-full p-3 font-mono text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setManualConflict(null)}
                className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const parsed = JSON.parse(manualFormJson);
                    const target = manualConflict;
                    setManualConflict(null);
                    await handleResolveConflict(target, 'MANUAL', parsed);
                  } catch {
                    showToast('✕ JSON không hợp lệ, vui lòng kiểm tra lại dấu ngoặc.');
                  }
                }}
                className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold cursor-pointer"
              >
                Áp dụng giá trị thủ công
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
