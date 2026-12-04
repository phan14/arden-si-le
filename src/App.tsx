import React, { useState, useEffect } from 'react';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { OrdersTableView } from './components/OrdersTableView';
import { CustomersView } from './components/CustomersView';
import { VatBatchView } from './components/VatBatchView';
import { PrintDocumentsView } from './components/PrintDocumentsView';
import { OrderFormModal, InitialOrderPaymentPayload } from './components/OrderFormModal';
import { OrderDepositPendingError } from './utils/orderSaveError';
import { SimpleBillModal } from './components/SimpleBillModal';
import { PartialDeliveryModal } from './components/PartialDeliveryModal';
import { BulkOrderFormModal } from './components/BulkOrderFormModal';
import { GoogleSheetsSyncModal } from './components/GoogleSheetsSyncModal';
import { SystemMaintenanceModal, SystemBackupPayload } from './components/SystemMaintenanceModal';
import { QuotationModal } from './components/QuotationModal';
import { ProductionKanbanView } from './components/ProductionKanbanView';
import { PaymentModal } from './components/PaymentModal';
import { PaymentHistoryView } from './components/PaymentHistoryView';
import { SyncManagementView } from './components/SyncManagementView';
import {
  INITIAL_DEMO_PAYMENTS,
  INITIAL_DEMO_VAT_INVOICES,
  INITIAL_DEMO_DELIVERIES,
  INITIAL_DEMO_ALLOCATIONS,
  INITIAL_DEMO_ADVANCES,
} from './data/seedDemoExtras';
import {
  ActiveTab,
  Order,
  Customer,
  CustomerProduct,
  CustomerAdvance,
  DeliveryRecord,
  OrderFilterOptions,
  PaymentAllocation,
  PaymentTransaction,
  SalesReturnRecord,
  VatInvoice,
  ValueAdjustmentRecord,
  OperatorSession,
  PaymentMethod,
} from './types/order';
import {
  ORDERS_CACHE_KEY,
  subscribeOrders,
  saveOrder,
  deleteOrder,
  toggleOrderConfirmation,
  batchUpdateVatStatus,
  batchReplaceOrders,
  upsertOrdersToFirestore,
  resetToOriginalSeedData,
  getLocalCachedOrders,
  loadSampleOrders,
  flushOfflineSyncQueue,
  subscribeOfflineQueueCount,
} from './services/orderService';
import {
  getSavedSyncConfig,
  saveSyncConfig,
  getSpreadsheetMetadata,
  pullOrdersFromSheet,
  pullCustomersFromSheet,
  subscribeSyncConfig,
} from './services/googleSheetsService';
import {
  SHEET_TABS,
  SYNC_LOGS_CACHE_KEY,
  SYNC_QUEUE_CACHE_KEY,
  SYNC_ERRORS_CACHE_KEY,
  SYNC_CONFLICTS_CACHE_KEY,
  DATA_AUDIT_CACHE_KEY,
  DATA_VERSIONS_CACHE_KEY,
  enqueueTwoWaySync,
  subscribeTwoWayQueueCount,
  processTwoWaySyncQueue,
  pushAllToGoogleSheets,
  pullAllFromGoogleSheets,
  hydrateTwoWayLedgersFromFirestore,
  getLocalSyncQueue,
} from './services/googleSheetsTwoWayService';
import { getAccessToken } from './services/googleAuthService';
import {
  CUSTOMERS_CACHE_KEY,
  subscribeCustomers,
  saveCustomer,
  deleteCustomer,
  getLocalCachedCustomers,
  batchReplaceCustomers,
  resetToOriginalSeedCustomers,
  loadSampleCustomers,
} from './services/customerService';
import {
  DELIVERIES_CACHE_KEY,
  subscribeDeliveries,
  getLocalCachedDeliveries,
  createDeliveryBatch,
  batchReplaceDeliveries,
  clearAllDeliveries,
  CreateDeliveryLineInput,
} from './services/deliveryService';
import {
  PAYMENTS_CACHE_KEY,
  ALLOCATIONS_CACHE_KEY,
  ADVANCES_CACHE_KEY,
  SALES_RETURNS_CACHE_KEY,
  VALUE_ADJUSTMENTS_CACHE_KEY,
  subscribePayments,
  getLocalCachedPayments,
  subscribePaymentAllocations,
  getLocalCachedPaymentAllocations,
  subscribeCustomerAdvances,
  getLocalCachedCustomerAdvances,
  subscribeSalesReturns,
  subscribeValueAdjustments,
  bootstrapLegacyPaymentsIfNeeded,
  recordAllocatedPayment,
  applyCustomerAdvanceToDeliveries,
  recordOrderPayment,
  recordBatchPayments,
  batchReplacePayments,
  batchReplacePaymentAllocations,
  batchReplaceCustomerAdvances,
  batchReplaceSalesReturns,
  batchReplaceValueAdjustments,
  clearAllPayments,
  clearAllPaymentAllocations,
  clearAllCustomerAdvances,
  clearAllSalesReturns,
  clearAllValueAdjustments,
  reversePaymentTransaction,
  recordSalesReturn,
  cancelOrderSafely,
  getLocalCachedSalesReturns,
  getLocalCachedValueAdjustments,
} from './services/paymentService';
import {
  VAT_CACHE_KEY,
  subscribeVatInvoices,
  getLocalCachedVatInvoices,
  createVatInvoice,
  cancelVatInvoice,
  batchReplaceVatInvoices,
  clearAllVatInvoices,
  CreateVatInvoiceInput,
} from './services/vatInvoiceService';
import {
  getSavedOperatorSession,
  saveOperatorSession,
} from './services/operatorService';
import {
  hydrateCachesFromIndexedDb,
  hasCollectionCache,
} from './utils/localCacheDb';
import { testConnection } from './firebase';
import { extractCustomersFromOrders, orderBelongsToCustomer } from './utils/customerProductUtils';
import { calculateDeadlineExcludingSundays, recalculateOrder } from './utils/orderCalculations';
import { CheckCircle2, LayoutDashboard, TableProperties, Users, Menu as MenuIcon, Layers } from 'lucide-react';

export default function App() {
  const [orders, setOrders] = useState<Order[]>(() => getLocalCachedOrders());
  const [customers, setCustomers] = useState<Customer[]>(() => getLocalCachedCustomers());
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>(() => getLocalCachedDeliveries());
  const [payments, setPayments] = useState<PaymentTransaction[]>(() => getLocalCachedPayments());
  const [paymentAllocations, setPaymentAllocations] = useState<PaymentAllocation[]>(() =>
    getLocalCachedPaymentAllocations()
  );
  const [customerAdvances, setCustomerAdvances] = useState<CustomerAdvance[]>(() =>
    getLocalCachedCustomerAdvances()
  );
  const [vatInvoices, setVatInvoices] = useState<VatInvoice[]>(() => getLocalCachedVatInvoices());
  const [salesReturns, setSalesReturns] = useState<SalesReturnRecord[]>(() =>
    getLocalCachedSalesReturns()
  );
  const [valueAdjustments, setValueAdjustments] = useState<ValueAdjustmentRecord[]>(() =>
    getLocalCachedValueAdjustments()
  );
  const [operator, setOperator] = useState<OperatorSession>(() => getSavedOperatorSession());
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [customersViewMode, setCustomersViewMode] = useState<'customers' | 'catalog'>('customers');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [offlineQueueCount, setOfflineQueueCount] = useState<number>(0);
  const [twoWayQueueCount, setTwoWayQueueCount] = useState<number>(0);
  const pendingOfflineCount = offlineQueueCount + twoWayQueueCount;
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [orderToEdit, setOrderToEdit] = useState<Order | null>(null);
  const [createOrderCustomerCode, setCreateOrderCustomerCode] = useState<string | undefined>(undefined);
  const [createOrderProductName, setCreateOrderProductName] = useState<string | undefined>(undefined);
  const [printOrder, setPrintOrder] = useState<Order | null>(null);
  const [printBatchName, setPrintBatchName] = useState<string | null>(null);
  const [printDocType, setPrintDocType] = useState<'delivery' | 'vat-batch' | 'deposit' | 'shipping-label' | 'quotation'>('delivery');
  const [initialTableFilter, setInitialTableFilter] = useState<Partial<OrderFilterOptions>>({});

  // Toast notification state
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  /**
   * New orders are a credit commitment even before delivery.  Keep this check at
   * the application boundary so every create flow (single, bulk, quotation)
   * follows the same rule.
   */
  const assertCanCreateOrders = (
    newOrders: Order[],
    initialPayments: Array<{ orderId: string; amount: number }> = []
  ) => {
    const normalizedIds = newOrders.map((o) => o.id.trim());
    if (normalizedIds.some((id) => !id)) {
      throw new Error('Mã đơn không hợp lệ. Vui lòng tạo lại đơn để hệ thống cấp mã mới.');
    }
    if (new Set(normalizedIds).size !== normalizedIds.length) {
      throw new Error('Có mã đơn bị lặp trong cùng lần lưu. Hệ thống đã chặn để tránh ghi đè dữ liệu.');
    }

    const existingOrders = getLocalCachedOrders();
    const duplicateId = normalizedIds.find((id) => existingOrders.some((o) => o.id === id));
    if (duplicateId) {
      throw new Error(`Mã đơn #${duplicateId} đã tồn tại. Hệ thống đã chặn để tránh ghi đè đơn cũ.`);
    }

    const paymentsByOrder = new Map<string, number>();
    initialPayments.forEach((p) => {
      paymentsByOrder.set(p.orderId, (paymentsByOrder.get(p.orderId) || 0) + Math.max(0, Number(p.amount) || 0));
    });

    const customersById = new Map(
      [...getLocalCachedCustomers(), ...customers].map((customer) => [customer.id, customer])
    );
    const customerCodes = Array.from(new Set(newOrders.map((o) => o.customerCode)));
    for (const customerCode of customerCodes) {
      const customer = customersById.get(customerCode);
      const creditLimit = Number(customer?.creditLimit) || 0;
      if (!customer || customer.customerType === 'Khách Lẻ' || creditLimit <= 0) continue;

      const currentDebt = existingOrders
        .filter((o) => o.customerCode === customerCode && o.inputStatus !== 'Đã hủy')
        .reduce((sum, o) => sum + Math.max(0, Number(o.remainingDebt) || 0), 0);
      const newExposure = newOrders
        .filter((o) => o.customerCode === customerCode)
        .reduce(
          (sum, o) =>
            sum + Math.max(0, Number(o.estimatedTotalWithVat ?? o.totalWithVat) || 0) -
              Math.min(
                Math.max(0, Number(o.estimatedTotalWithVat ?? o.totalWithVat) || 0),
                paymentsByOrder.get(o.id) || 0
              ),
          0
        );
      if (currentDebt + newExposure > creditLimit) {
        throw new Error(
          `Khách ${customer.name} sẽ vượt hạn mức công nợ: nợ hiện tại ${currentDebt.toLocaleString('vi-VN')}đ + giá trị chưa cọc ${newExposure.toLocaleString('vi-VN')}đ > hạn mức ${creditLimit.toLocaleString('vi-VN')}đ.`
        );
      }
    }
  };

  // Simple Bill Modal state
  const [isBillModalOpen, setIsBillModalOpen] = useState(false);
  const [billOrder, setBillOrder] = useState<Order | null>(null);
  const [billCustomerName, setBillCustomerName] = useState<string | undefined>(undefined);

  // Partial Delivery Batch Modal state
  const [isPartialDeliveryOpen, setIsPartialDeliveryOpen] = useState(false);
  const [partialDeliveryCustomer, setPartialDeliveryCustomer] = useState<string | undefined>(undefined);

  // Bulk Multi-Item Order Form Modal state
  const [isBulkOrderOpen, setIsBulkOrderOpen] = useState(false);

  // Google Sheets Sync Modal state
  const [isSheetSyncOpen, setIsSheetSyncOpen] = useState(false);

  // Quotation Modal state
  const [isQuotationOpen, setIsQuotationOpen] = useState(false);
  const [quotationInitialOrder, setQuotationInitialOrder] = useState<Order | null>(null);
  const [quotationInitialCustomer, setQuotationInitialCustomer] = useState<string | undefined>(undefined);

  const handleOpenQuotation = (order?: Order, customerName?: string) => {
    setQuotationInitialOrder(order || null);
    setQuotationInitialCustomer(customerName || order?.customerName || undefined);
    setIsQuotationOpen(true);
  };

  // System Maintenance Modal
  const [isMaintenanceOpen, setIsMaintenanceOpen] = useState(false);

  // Payment Confirmation Modal state
  const [paymentModalState, setPaymentModalState] = useState<{
    isOpen: boolean;
    order?: Order | null;
    delivery?: DeliveryRecord | null;
    customer?: Customer | null;
    unpaidOrders?: Order[];
  }>({ isOpen: false });

  // In-app Confirmation Dialog (avoiding window.confirm in iframe)
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);

  const buildLatestSyncPools = (
    overrides?: Partial<{
      orders: Order[];
      customers: Customer[];
      deliveries: DeliveryRecord[];
      payments: PaymentTransaction[];
      allocations: PaymentAllocation[];
      advances: CustomerAdvance[];
      salesReturns: SalesReturnRecord[];
      valueAdjustments: ValueAdjustmentRecord[];
      vatInvoices: VatInvoice[];
    }>
  ) => ({
    customers: overrides?.customers ?? getLocalCachedCustomers(),
    orders: overrides?.orders ?? getLocalCachedOrders(),
    deliveries: overrides?.deliveries ?? getLocalCachedDeliveries(),
    payments: overrides?.payments ?? getLocalCachedPayments(),
    allocations: overrides?.allocations ?? getLocalCachedPaymentAllocations(),
    advances: overrides?.advances ?? getLocalCachedCustomerAdvances(),
    salesReturns: overrides?.salesReturns ?? getLocalCachedSalesReturns(),
    valueAdjustments: overrides?.valueAdjustments ?? getLocalCachedValueAdjustments(),
    vatInvoices: overrides?.vatInvoices ?? getLocalCachedVatInvoices(),
    operatorName: operator?.name || 'Nhân viên xưởng',
  });

  const flushTwoWayQueueIfReady = async (silent = true) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const syncConfig = getSavedSyncConfig();
    if (!syncConfig?.spreadsheetId) return;
    const hasPendingTwoWay =
      getLocalSyncQueue().some((q) => q.status === 'pending' || q.status === 'failed') ||
      localStorage.getItem('garment_pending_sheet_push') === 'true';
    if (!hasPendingTwoWay) return;

    try {
      const token = await getAccessToken();
      if (!token) return;
      const pools = buildLatestSyncPools();
      const qCount = getLocalSyncQueue().filter(
        (q) => q.status === 'pending' || q.status === 'failed'
      ).length;
      if (qCount > 0) {
        const res = await processTwoWaySyncQueue(token, syncConfig.spreadsheetId, pools);
        if (res.failed === 0 && res.processed > 0) {
          localStorage.removeItem('garment_pending_sheet_push');
          saveSyncConfig({ ...syncConfig, lastSyncedAt: new Date().toISOString() });
          if (!silent) {
            showToast(`✓ Đã tự động đồng bộ ${res.processed} thay đổi từ hàng đợi lên 18 tab Google Sheets!`);
          }
        }
      } else if (localStorage.getItem('garment_pending_sheet_push') === 'true') {
        const pushRes = await pushAllToGoogleSheets(token, syncConfig.spreadsheetId, pools);
        if (pushRes.errors.length === 0) {
          localStorage.removeItem('garment_pending_sheet_push');
          saveSyncConfig({ ...syncConfig, lastSyncedAt: new Date().toISOString() });
        }
      }
    } catch (err) {
      console.warn('Two-way queue flush notice:', err);
    }
  };

  // Real-time Firestore sync, IndexedDB hydration, offline queue flush & test connection
  useEffect(() => {
    let isMounted = true;
    const unsubscribeQueue = subscribeOfflineQueueCount((cnt) => {
      if (isMounted) setOfflineQueueCount(cnt);
    });
    const unsubscribeTwoWayQueue = subscribeTwoWayQueueCount((cnt) => {
      if (isMounted) setTwoWayQueueCount(cnt);
    });

    testConnection().then((connected) => {
      if (!isMounted) return;
      const effectiveOnline = connected && (typeof navigator === 'undefined' || navigator.onLine !== false);
      setIsOnline(effectiveOnline);
      if (effectiveOnline) {
        flushOfflineSyncQueue()
          .then((res) => {
            if (isMounted && res.synced > 0) {
              showToast(`✓ Đã tự động đồng bộ ${res.synced} thay đổi từ hàng đợi offline!`);
            }
          })
          .catch(() => {});
        void flushTwoWayQueueIfReady(true);
      }
    });

    const handleOnline = () => {
      setIsOnline(true);
      flushOfflineSyncQueue()
        .then((res) => {
          if (res.synced > 0) {
            showToast(`✓ Đã tự động đồng bộ ${res.synced} thay đổi từ hàng đợi offline!`);
          }
        })
        .catch(() => {});
      void flushTwoWayQueueIfReady(false);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const periodicFlushTimer = setInterval(() => {
      const cfg = getSavedSyncConfig();
      if (cfg?.autoSync !== false && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        void flushTwoWayQueueIfReady(true);
      }
    }, 30000);

    (async () => {
      await hydrateCachesFromIndexedDb([
        ORDERS_CACHE_KEY,
        CUSTOMERS_CACHE_KEY,
        DELIVERIES_CACHE_KEY,
        PAYMENTS_CACHE_KEY,
        ALLOCATIONS_CACHE_KEY,
        ADVANCES_CACHE_KEY,
        VAT_CACHE_KEY,
        SALES_RETURNS_CACHE_KEY,
        VALUE_ADJUSTMENTS_CACHE_KEY,
        SYNC_LOGS_CACHE_KEY,
        SYNC_QUEUE_CACHE_KEY,
        SYNC_ERRORS_CACHE_KEY,
        SYNC_CONFLICTS_CACHE_KEY,
        DATA_AUDIT_CACHE_KEY,
        DATA_VERSIONS_CACHE_KEY,
      ]);
      if (!isMounted) return;
      void hydrateTwoWayLedgersFromFirestore();

      // Only seed sample test data on very first visit when neither localStorage nor IndexedDB was initialized
      if (!hasCollectionCache(ORDERS_CACHE_KEY)) {
        localStorage.setItem('arden_demo_arden10_v1', 'true');
        loadSampleOrders().then((seeded) => {
          if (isMounted) setOrders(seeded);
        });
        loadSampleCustomers().then(() => {
          if (isMounted) setCustomers(getLocalCachedCustomers());
        });
        batchReplaceDeliveries(INITIAL_DEMO_DELIVERIES).then((d) => isMounted && setDeliveries(d));
        batchReplacePayments(INITIAL_DEMO_PAYMENTS).then((p) => isMounted && setPayments(p));
        batchReplacePaymentAllocations(INITIAL_DEMO_ALLOCATIONS).then(
          (a) => isMounted && setPaymentAllocations(a)
        );
        batchReplaceCustomerAdvances(INITIAL_DEMO_ADVANCES).then(
          (adv) => isMounted && setCustomerAdvances(adv)
        );
        batchReplaceVatInvoices(INITIAL_DEMO_VAT_INVOICES).then(
          (v) => isMounted && setVatInvoices(v)
        );
      } else {
        const existingCachedOrders = getLocalCachedOrders();
        const existingDeliveries = getLocalCachedDeliveries();
        const oldDemoIds = new Set(['DN1', 'DN2', 'DN3', 'DN4', 'DN5', 'DN6', 'DN7', 'DN8']);
        const isPureOldDemo =
          existingCachedOrders.length <= 8 &&
          existingCachedOrders.every((o) => oldDemoIds.has(o.id)) &&
          !existingCachedOrders.some((o) => o.id === 'DN9');

        if (
          localStorage.getItem('arden_demo_arden10_v1') !== 'true' &&
          existingDeliveries.length === 0 &&
          isPureOldDemo
        ) {
          localStorage.setItem('arden_demo_arden10_v1', 'true');
          loadSampleOrders().then((seeded) => isMounted && setOrders(seeded));
          loadSampleCustomers().then(() => isMounted && setCustomers(getLocalCachedCustomers()));
          batchReplaceDeliveries(INITIAL_DEMO_DELIVERIES).then((d) => isMounted && setDeliveries(d));
          batchReplacePayments(INITIAL_DEMO_PAYMENTS).then((p) => isMounted && setPayments(p));
          batchReplacePaymentAllocations(INITIAL_DEMO_ALLOCATIONS).then(
            (a) => isMounted && setPaymentAllocations(a)
          );
          batchReplaceCustomerAdvances(INITIAL_DEMO_ADVANCES).then(
            (adv) => isMounted && setCustomerAdvances(adv)
          );
          batchReplaceVatInvoices(INITIAL_DEMO_VAT_INVOICES).then(
            (v) => isMounted && setVatInvoices(v)
          );
          showToast(
            '✓ Đã tự động cập nhật bộ Demo mới: đơn nhiều mặt hàng DN9, 5 phiếu giao GH-, phân bổ FIFO & cọc trả trước!'
          );
        } else {
          localStorage.setItem('arden_demo_arden10_v1', 'true');
          bootstrapLegacyPaymentsIfNeeded(existingCachedOrders);
          setOrders(existingCachedOrders);
          setCustomers(getLocalCachedCustomers());
          setDeliveries(existingDeliveries);
          setPayments(getLocalCachedPayments());
          setPaymentAllocations(getLocalCachedPaymentAllocations());
          setCustomerAdvances(getLocalCachedCustomerAdvances());
          setVatInvoices(getLocalCachedVatInvoices());
          setSalesReturns(getLocalCachedSalesReturns());
          setValueAdjustments(getLocalCachedValueAdjustments());
        }
      }
    })();

    const unsubscribeOrders = subscribeOrders(
      (updatedOrders) => {
        setOrders(updatedOrders);
        bootstrapLegacyPaymentsIfNeeded(updatedOrders);
        setPayments(getLocalCachedPayments());
        const currentCusts = getLocalCachedCustomers();
        const mergedCusts = extractCustomersFromOrders(updatedOrders, currentCusts);
        if (mergedCusts.length > currentCusts.length) {
          const existingIds = new Set(currentCusts.map((c) => c.id));
          const addedCusts = mergedCusts.filter((c) => !existingIds.has(c.id));
          addedCusts.forEach((nc) => {
            void saveCustomer(nc);
          });
          setCustomers(mergedCusts);
        }
      },
      (onlineState) => {
        setIsOnline(onlineState && (typeof navigator === 'undefined' || navigator.onLine !== false));
      }
    );

    const unsubscribeCustomers = subscribeCustomers((updatedCustomers) => {
      const currentOrds = getLocalCachedOrders();
      const mergedCusts = extractCustomersFromOrders(currentOrds, updatedCustomers);
      setCustomers(mergedCusts);
    });

    const unsubscribeDeliveries = subscribeDeliveries((updatedDeliveries) => {
      setDeliveries(updatedDeliveries);
    });

    const unsubscribePayments = subscribePayments((updatedPayments) => {
      setPayments(updatedPayments);
    });

    const unsubscribeAllocations = subscribePaymentAllocations((updatedAllocations) => {
      setPaymentAllocations(updatedAllocations);
    });

    const unsubscribeAdvances = subscribeCustomerAdvances((updatedAdvances) => {
      setCustomerAdvances(updatedAdvances);
    });

    const unsubscribeVatInvoices = subscribeVatInvoices((updatedInvoices) => {
      setVatInvoices(updatedInvoices);
    });

    const unsubscribeSalesReturns = subscribeSalesReturns((updatedReturns) => {
      setSalesReturns(updatedReturns);
    });

    const unsubscribeValueAdjustments = subscribeValueAdjustments((updatedAdjustments) => {
      setValueAdjustments(updatedAdjustments);
    });

    const unsubscribeSyncConfig = subscribeSyncConfig(() => {
      // Sync config updated in cloud
    });

    return () => {
      isMounted = false;
      clearInterval(periodicFlushTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsubscribeQueue();
      unsubscribeTwoWayQueue();
      unsubscribeOrders();
      unsubscribeCustomers();
      unsubscribeDeliveries();
      unsubscribePayments();
      unsubscribeAllocations();
      unsubscribeAdvances();
      unsubscribeVatInvoices();
      unsubscribeSalesReturns();
      unsubscribeValueAdjustments();
      unsubscribeSyncConfig();
    };
  }, []);

  // Handlers for orders
  const handleOpenCreateModal = (customerCode?: string, productName?: string) => {
    setOrderToEdit(null);
    setCreateOrderCustomerCode(customerCode);
    setCreateOrderProductName(productName);
    setIsModalOpen(true);
  };

  const handleEditOrder = (order: Order) => {
    setOrderToEdit(order);
    setCreateOrderCustomerCode(undefined);
    setCreateOrderProductName(undefined);
    setIsModalOpen(true);
  };

  const handleSaveCustomerProduct = async (customerId: string, product: CustomerProduct) => {
    const cust = customers.find((c) => c.id === customerId);
    if (cust) {
      const existing = cust.customProducts || [];
      const updated = [...existing, product];
      const nextCustomers = await saveCustomer({ ...cust, customProducts: updated });
      setCustomers(nextCustomers);
      enqueueTwoWaySync('catalog', customerId, 'update', { customerId, productName: product.name });
      showToast(`Đã lưu "${product.name}" vào danh mục riêng của ${cust.name}!`);
      triggerGoogleSheetAutoSync(undefined, nextCustomers);
    }
  };

  const syncTimeoutRef = React.useRef<any>(null);
  const isSyncingRef = React.useRef<boolean>(false);
  const pendingResyncRef = React.useRef<boolean>(false);

  const triggerGoogleSheetAutoSync = (customOrders?: Order[], customCustomers?: Customer[]) => {
    const syncConfig = getSavedSyncConfig();
    localStorage.setItem('garment_pending_sheet_push', 'true');

    if (!syncConfig?.spreadsheetId) {
      showToast('⚠️ Đã lưu trên App & Hàng đợi! Hãy kết nối Google Sheet trong mục Đồng bộ để đẩy lên Sheet.');
      return;
    }

    if (syncConfig.autoSync === false) return;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showToast('⚠️ Mất kết nối mạng — thay đổi đã được đưa vào Hàng đợi (CHỜ ĐỒNG BỘ).');
      return;
    }

    // Debounce Google Sheet auto-push by 1000ms so multiple saves/edits don't hammer the API
    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
    }

    syncTimeoutRef.current = setTimeout(() => {
      if (isSyncingRef.current) {
        pendingResyncRef.current = true;
        return;
      }
      isSyncingRef.current = true;

      getAccessToken()
        .then(async (token) => {
          if (token) {
            const pools = buildLatestSyncPools({
              orders: customOrders,
              customers: customCustomers,
            });
            const pendingCount = getLocalSyncQueue().filter(
              (q) => q.status === 'pending' || q.status === 'failed'
            ).length;

            let hadErrors = false;
            if (pendingCount > 0) {
              const qRes = await processTwoWaySyncQueue(token, syncConfig.spreadsheetId, pools);
              hadErrors = qRes.failed > 0;
            } else {
              const pushRes = await pushAllToGoogleSheets(token, syncConfig.spreadsheetId, pools);
              hadErrors = pushRes.errors.length > 0;
            }

            if (!hadErrors) {
              localStorage.removeItem('garment_pending_sheet_push');
              saveSyncConfig({ ...syncConfig, lastSyncedAt: new Date().toISOString() });
              showToast(
                pools.orders.length === 0 && pools.customers.length === 0
                  ? `✓ Đã đồng bộ xóa sạch toàn bộ dòng trên Google Sheets!`
                  : `✓ Đã tự động đồng bộ 2 chiều (${pools.orders.length} đơn, ${pools.customers.length} khách) lên Google Sheets!`
              );
            } else {
              showToast('⚠️ Đồng bộ Google Sheets có lỗi — mục đã được giữ trong Hàng đợi để thử lại.');
            }
          } else {
            showToast('⚠️ Đã lưu trên App & Hàng đợi! Đăng nhập Google để đẩy lên Google Sheets.');
          }
        })
        .catch((e) => {
          console.warn('Google Sheet auto sync failed:', e);
          showToast(`⚠️ Đồng bộ Google Sheet tạm hoãn (${e.message || 'Chờ thử lại trong Hàng đợi'})`);
        })
        .finally(() => {
          isSyncingRef.current = false;
          if (pendingResyncRef.current) {
            pendingResyncRef.current = false;
            triggerGoogleSheetAutoSync();
          }
        });
    }, 1000);
  };

  // Pull latest orders & customers directly from Google Sheet (preserving multi-item & financial ledgers)
  const handleSyncFromSheet = async (silent = false): Promise<Order[] | null> => {
    const syncConfig = getSavedSyncConfig();
    if (!syncConfig?.spreadsheetId) {
      if (!silent) {
        showToast('⚠️ Chưa kết nối file Google Sheet. Hãy bấm nút "GG Sheet" ở thanh trên cùng để kết nối.');
      }
      return null;
    }

    try {
      const token = await getAccessToken();
      if (!token) {
        if (!silent) {
          showToast('⚠️ Phiên Google đã hết hạn. Hãy bấm nút "GG Sheet" ở góc trên để kết nối lại.');
        }
        return null;
      }

      const pools = buildLatestSyncPools();
      const meta = await getSpreadsheetMetadata(token, syncConfig.spreadsheetId).catch(() => null);
      const hasTwoWaySchema = Boolean(
        meta?.sheetNames.includes(SHEET_TABS.ORDERS) ||
          meta?.sheetNames.includes(SHEET_TABS.CUSTOMERS)
      );

      if (hasTwoWaySchema) {
        const pullRes = await pullAllFromGoogleSheets(token, syncConfig.spreadsheetId, pools);
        if (pullRes.touchedCustomerIds.length > 0) {
          const touchedSet = new Set(pullRes.touchedCustomerIds);
          setCustomers(pullRes.updatedCustomers);
          for (const c of pullRes.updatedCustomers.filter((x) => touchedSet.has(x.id))) {
            await saveCustomer(c);
          }
        }
        if (pullRes.touchedOrderIds.length > 0) {
          const touchedSet = new Set(pullRes.touchedOrderIds);
          const touchedOrders = pullRes.updatedOrders.filter((o) => touchedSet.has(o.id));
          const saved = await upsertOrdersToFirestore(touchedOrders, pullRes.updatedOrders);
          setOrders(saved);
        }
        if (!silent) {
          showToast(
            pullRes.conflicts.length > 0 || pullRes.errors.length > 0
              ? `⚠️ Kéo ${pullRes.pulledCount} cập nhật hợp lệ (có ${pullRes.conflicts.length} xung đột / ${pullRes.errors.length} cảnh báo)`
              : `✓ Đã kiểm tra & đồng bộ ${pullRes.pulledCount} cập nhật hợp lệ từ Google Sheet!`
          );
        }
        return pullRes.updatedOrders;
      }

      // Legacy-only spreadsheet fallback: non-destructive merge that preserves DN9.items & payment ledgers
      const pulledOrders = await pullOrdersFromSheet(
        token,
        syncConfig.spreadsheetId,
        syncConfig.sheetName || 'QuanLyDonHang'
      );

      let pulledCustomers: Customer[] = [];
      try {
        pulledCustomers = await pullCustomersFromSheet(
          token,
          syncConfig.spreadsheetId,
          syncConfig.customerSheetName || 'KhachHang'
        );
      } catch (cErr) {
        console.warn('Pull customers notice:', cErr);
      }

      if (pulledOrders.length > 0 || pulledCustomers.length > 0) {
        const currentOrders = getLocalCachedOrders();
        const existingMap = new Map<string, Order>(currentOrders.map((o) => [o.id, o]));
        const mergedOrders: Order[] = currentOrders.map((o) => ({ ...o }));
        const touchedOrders: Order[] = [];

        for (const imp of pulledOrders) {
          const existing = existingMap.get(imp.id);
          if (existing) {
            const updatedOrder: Order = {
              ...existing,
              customerName: imp.customerName || existing.customerName,
              customerCode: imp.customerCode || existing.customerCode,
              productName: imp.productName || existing.productName,
              dueDate: imp.dueDate || existing.dueDate,
              notes: imp.notes ?? existing.notes,
            };
            if (JSON.stringify(updatedOrder) !== JSON.stringify(existing)) {
              const idx = mergedOrders.findIndex((x) => x.id === imp.id);
              if (idx >= 0) mergedOrders[idx] = updatedOrder;
              touchedOrders.push(updatedOrder);
            }
          } else {
            mergedOrders.unshift(imp);
            touchedOrders.push(imp);
          }
        }

        if (touchedOrders.length > 0) {
          const savedOrders = await upsertOrdersToFirestore(touchedOrders, mergedOrders);
          setOrders(savedOrders);
        }

        const currentCusts = getLocalCachedCustomers();
        const custMap = new Map<string, Customer>(currentCusts.map((c) => [c.id, c]));
        const touchedCusts: Customer[] = [];
        for (const ic of pulledCustomers) {
          const ec = custMap.get(ic.id);
          if (ec) {
            const updatedCust: Customer = {
              ...ec,
              name: ic.name || ec.name,
              phone: ic.phone || ec.phone,
              address: ic.address || ec.address,
              email: ic.email || ec.email,
              contactPerson: ic.contactPerson || ec.contactPerson,
              companyName: ic.companyName || ec.companyName,
              taxCode: ic.taxCode || ec.taxCode,
              notes: ic.notes ?? ec.notes,
            };
            if (JSON.stringify(updatedCust) !== JSON.stringify(ec)) {
              touchedCusts.push(updatedCust);
            }
          } else {
            touchedCusts.push(ic);
          }
        }
        for (const tc of touchedCusts) {
          await saveCustomer(tc);
        }
        if (touchedCusts.length > 0) {
          setCustomers(getLocalCachedCustomers());
        }

        if (!silent) {
          showToast(
            `✓ Đã đồng bộ an toàn ${pulledOrders.length} đơn hàng & ${pulledCustomers.length} khách hàng từ Google Sheet!`
          );
        }
        return mergedOrders;
      } else {
        if (!silent) {
          showToast('Bảng tính Google Sheet hiện chưa có dòng đơn hàng nào.');
        }
        return [];
      }
    } catch (err: any) {
      console.warn('Pull from Google Sheet notice:', err);
      if (!silent) {
        showToast(`⚠️ Không thể lấy dữ liệu từ GG Sheet: ${err?.message || 'Lỗi kết nối'}`);
      }
      return null;
    }
  };

  const handleSaveOrder = async (order: Order, initialPayment?: InitialOrderPaymentPayload) => {
    const now = new Date().toISOString();
    const orderWithTime = { ...order, updatedAt: now };

    if (!orderToEdit) {
      assertCanCreateOrders(
        [orderWithTime],
        initialPayment ? [{ orderId: orderWithTime.id, amount: initialPayment.amount }] : []
      );
    }

    // 1. Save order locally & update React state immediately
    let updatedList = await saveOrder(orderWithTime, { createOnly: !orderToEdit });
    setOrders(updatedList);
    enqueueTwoWaySync('orders', orderWithTime.id, orderToEdit ? 'update' : 'create', { orderId: orderWithTime.id });
    triggerGoogleSheetAutoSync(updatedList, getLocalCachedCustomers());

    // 2. If user recorded an actual immediate payment/deposit on creation, append immutable PaymentTransaction
    if (initialPayment && initialPayment.amount > 0) {
      const savedTarget = updatedList.find((o) => o.id === orderWithTime.id) || orderWithTime;
      try {
        const res = await recordOrderPayment({
          order: savedTarget,
          amount: initialPayment.amount,
          method: initialPayment.method,
          paidAt: initialPayment.paidAt,
          confirmedBy: operator.name,
          role: operator.role,
          note: initialPayment.note,
          idempotencyKey: initialPayment.idempotencyKey,
        });
        setPayments(res.payments);
        setPaymentAllocations(res.allocations);
        setCustomerAdvances(res.advances);
        setDeliveries(res.deliveries);
        updatedList = res.orders;
      } catch (error) {
        throw new OrderDepositPendingError(savedTarget, initialPayment, error);
      }
    }

    setOrders(updatedList);

    // Also sync newly created customer(s) without scanning all existing customer docs
    const existingCusts = getLocalCachedCustomers();
    const existingCustIds = new Set(existingCusts.map((c) => c.id));
    const mergedCusts = extractCustomersFromOrders(updatedList, existingCusts);
    const addedCusts = mergedCusts.filter((c) => !existingCustIds.has(c.id));
    for (const nc of addedCusts) {
      await saveCustomer(nc);
    }
    setCustomers(mergedCusts);

    showToast(
      initialPayment && initialPayment.amount > 0
        ? `✓ Đã lưu đơn ${orderWithTime.id} và ghi nhận giao dịch thu tiền!`
        : `Đã lưu đơn hàng ${orderWithTime.id} thành công!`
    );

    // 3. Enqueue & Google Sheet auto-sync (debounced in background)
    if (initialPayment && initialPayment.amount > 0) {
      enqueueTwoWaySync('payments', orderWithTime.id, 'create', { amount: initialPayment.amount });
    }
    triggerGoogleSheetAutoSync(updatedList, mergedCusts);
  };

  const handleRetryInitialPayment = async (order: Order, payment: InitialOrderPaymentPayload) => {
    const savedOrder = getLocalCachedOrders().find((item) => item.id === order.id) || order;
    const result = await recordOrderPayment({
      order: savedOrder, ...payment, confirmedBy: operator.name, role: operator.role,
    });
    setOrders(result.orders);
    setPayments(result.payments);
    setPaymentAllocations(result.allocations);
    setCustomerAdvances(result.advances);
    setDeliveries(result.deliveries);
    enqueueTwoWaySync('payments', order.id, 'create', { amount: payment.amount });
    triggerGoogleSheetAutoSync(result.orders, getLocalCachedCustomers());
    showToast('Đã ghi nhận cọc cho đơn #' + order.id);
  };

  // Production changes update an existing order independently of the order editor.
  const handleSaveProductionOrder = async (order: Order) => {
    const orderWithTime = { ...order, updatedAt: new Date().toISOString() };
    const updatedList = await saveOrder(orderWithTime, { createOnly: false });
    setOrders(updatedList);
    enqueueTwoWaySync('orders', orderWithTime.id, 'update', {
      orderId: orderWithTime.id,
      customerCode: orderWithTime.customerCode,
    });
    triggerGoogleSheetAutoSync(updatedList, getLocalCachedCustomers());
  };

  const handleSaveBatchOrders = async (
    updatedBatch: Order[],
    paymentEntries?: Array<{ orderId: string } & InitialOrderPaymentPayload>
  ) => {
    const now = new Date().toISOString();
    assertCanCreateOrders(updatedBatch, paymentEntries || []);
    const currentList = [...getLocalCachedOrders()];
    const touchedWithTime: Order[] = [];
    for (const ord of updatedBatch) {
      const orderWithTime = { ...ord, updatedAt: now };
      touchedWithTime.push(orderWithTime);
      const idx = currentList.findIndex((o) => o.id === orderWithTime.id);
      if (idx >= 0) {
        currentList[idx] = orderWithTime;
      } else {
        currentList.unshift(orderWithTime);
      }
    }
    let savedOrders = await upsertOrdersToFirestore(touchedWithTime, currentList, { createOnly: true });

    if (paymentEntries && paymentEntries.length > 0) {
      const res = await recordBatchPayments(
        paymentEntries.map((pe) => ({
          ...pe,
          confirmedBy: operator.name,
          role: operator.role,
        })),
        savedOrders
      );
      setPayments(res.payments);
      setPaymentAllocations(res.allocations);
      setCustomerAdvances(res.advances);
      setDeliveries(res.deliveries);
      savedOrders = res.orders;
    }

    setOrders(savedOrders);

    const existingCusts = getLocalCachedCustomers();
    const existingCustIds = new Set(existingCusts.map((c) => c.id));
    const mergedCusts = extractCustomersFromOrders(savedOrders, existingCusts);
    const addedCusts = mergedCusts.filter((c) => !existingCustIds.has(c.id));
    for (const nc of addedCusts) {
      await saveCustomer(nc);
    }
    setCustomers(mergedCusts);

    touchedWithTime.forEach((o) =>
      enqueueTwoWaySync('orders', o.id, 'update', { orderId: o.id })
    );
    showToast(`Đã lưu ${updatedBatch.length} đơn hàng thành công!`);
    triggerGoogleSheetAutoSync(savedOrders, mergedCusts);
  };

  const handleOpenPaymentModalForOrder = (order: Order) => {
    setPaymentModalState({
      isOpen: true,
      order,
      delivery: null,
      customer: customers.find((c) => orderBelongsToCustomer(order, c)) || null,
      unpaidOrders: [order],
    });
  };

  const handleOpenPaymentModalForDelivery = (delivery: DeliveryRecord) => {
    const matchingCustomer =
      customers.find(
        (c) =>
          (delivery.customerCode && c.id === delivery.customerCode) ||
          c.name.trim().toLowerCase() === delivery.customerName.trim().toLowerCase()
      ) || null;
    const relatedOrders = orders.filter(
      (o) =>
        delivery.orderIds.includes(o.id) ||
        (matchingCustomer ? orderBelongsToCustomer(o, matchingCustomer) : false)
    );
    setPaymentModalState({
      isOpen: true,
      order: null,
      delivery,
      customer: matchingCustomer,
      unpaidOrders: relatedOrders,
    });
  };

  const handleOpenPaymentModalForCustomer = (
    customer: Customer,
    unpaidOrders: Order[],
    specificOrder?: Order
  ) => {
    if (specificOrder) {
      setPaymentModalState({
        isOpen: true,
        order: specificOrder,
        delivery: null,
        customer,
        unpaidOrders: [specificOrder],
      });
    } else {
      setPaymentModalState({
        isOpen: true,
        order: null,
        delivery: null,
        customer,
        unpaidOrders,
      });
    }
  };

  const handleCreateDeliveryBatch = async (payload: {
    idempotencyKey?: string;
    invoiceRequested?: boolean;
    vatRate?: number;
    deliveryDate: string;
    driverName?: string;
    confirmedBy: string;
    note?: string;
    allowOverDelivery?: boolean;
    lines: CreateDeliveryLineInput[];
  }): Promise<DeliveryRecord> => {
    const res = await createDeliveryBatch({
      ...payload,
      ordersPool: orders,
      deliveriesPool: deliveries,
    });
    setDeliveries(res.deliveries);
    setOrders(res.allOrders);
    setPaymentAllocations(res.allocations);
    setCustomerAdvances(res.advances);
    showToast(
      res.delivery.paidAmount > 0
        ? `✓ Đã lập phiếu giao hàng ${res.delivery.deliveryNumber} (${res.delivery.totalQty} SP — tự động cấn trừ ${res.delivery.paidAmount.toLocaleString('vi-VN')}đ tiền cọc)!`
        : `✓ Đã lập phiếu giao hàng ${res.delivery.deliveryNumber} (${res.delivery.totalQty} SP — chưa thu tiền)!`
    );
    enqueueTwoWaySync('deliveries', res.delivery.id, 'create', {
      deliveryNumber: res.delivery.deliveryNumber,
      totalQty: res.delivery.totalQty,
    });
    triggerGoogleSheetAutoSync(res.allOrders);
    return res.delivery;
  };

  const handleConfirmAllocatedPayment = async (payload: {
    customerCode: string;
    customerName: string;
    customerType: 'Khách Sỉ' | 'Khách Lẻ';
    receivedAmount: number;
    method: PaymentMethod;
    paidAt: string;
    note: string;
    allocationMode: 'FIFO' | 'MANUAL';
    allocations: Array<{ deliveryId: string; allocatedAmount: number }>;
    targetDepositOrderId?: string;
    idempotencyKey?: string;
  }) => {
    const res = await recordAllocatedPayment({
      ...payload,
      confirmedBy: operator.name,
      role: operator.role,
      ordersPool: orders,
      deliveriesPool: deliveries,
    });
    setPayments(res.payments);
    setPaymentAllocations(res.allocations);
    setCustomerAdvances(res.advances);
    setDeliveries(res.deliveries);
    setOrders(res.orders);

    if (res.newAllocations.length > 0 && res.newAdvance) {
      showToast(
        `✓ Đã phân bổ ${res.newAllocations.length} phiếu giao & lưu khoản dư ${res.newAdvance.originalAmount.toLocaleString('vi-VN')}đ vào Trả trước!`
      );
    } else if (res.newAllocations.length > 0) {
      showToast(
        `✓ Đã ghi nhận thanh toán (${payload.allocationMode}) cho ${res.newAllocations.length} đợt giao hàng!`
      );
    } else {
      showToast(
        `✓ Đã ghi nhận khoản cọc / trả trước cho ${payload.customerName}!`
      );
    }
    enqueueTwoWaySync('payments', res.payment?.id || payload.customerCode, 'create', {
      amount: payload.receivedAmount,
      allocationMode: payload.allocationMode,
    });
    triggerGoogleSheetAutoSync(res.orders);
  };

  const handleApplyCustomerAdvance = async (payload: {
    advanceId: string;
    allocations: Array<{ deliveryId: string; allocatedAmount: number }>;
    appliedAt: string;
    note: string;
  }) => {
    const res = await applyCustomerAdvanceToDeliveries({
      ...payload,
      confirmedBy: operator.name,
      ordersPool: orders,
      deliveriesPool: deliveries,
      advancesPool: customerAdvances,
    });
    setCustomerAdvances(res.advances);
    setPaymentAllocations(res.allocations);
    setDeliveries(res.deliveries);
    setOrders(res.orders);
    showToast(
      `✓ Đã cấn trừ tiền trả trước vào ${res.newAllocations.length} phiếu giao hàng!`
    );
    enqueueTwoWaySync('customer_advances', payload.advanceId, 'update', {
      allocationsCount: res.newAllocations.length,
    });
    triggerGoogleSheetAutoSync(res.orders);
  };

  const handleRecordSinglePayment = async (payload: {
    order: Order;
    amount: number;
    method: PaymentMethod;
    paidAt: string;
    note: string;
  }) => {
    const res = await recordOrderPayment({
      order: getLocalCachedOrders().find((order) => order.id === payload.order.id) || payload.order,
      amount: payload.amount,
      method: payload.method,
      paidAt: payload.paidAt,
      confirmedBy: operator.name,
      role: operator.role,
      note: payload.note,
      idempotencyKey: `PAY-${payload.order.id}-${Math.round(payload.amount)}-${payload.paidAt}-${payload.method}`,
    });
    setPayments(res.payments);
    setPaymentAllocations(res.allocations);
    setCustomerAdvances(res.advances);
    setDeliveries(res.deliveries);
    setOrders(res.orders);
    showToast(`✓ Đã xác nhận thu tiền cho đơn ${payload.order.id} (${payload.method})!`);
    enqueueTwoWaySync('payments', payload.order.id, 'create', { amount: payload.amount });
    triggerGoogleSheetAutoSync(res.orders);
  };

  const handleRecordMultiPayment = async (
    entries: Array<{
      orderId: string;
      amount: number;
      method: PaymentMethod;
      paidAt: string;
      note: string;
    }>
  ) => {
    const res = await recordBatchPayments(
      entries.map((e) => ({
        ...e,
        confirmedBy: operator.name,
        role: operator.role,
        idempotencyKey: `PAY-${e.orderId}-${Math.round(e.amount)}-${e.paidAt}-${e.method}`,
      })),
      orders
    );
    setPayments(res.payments);
    setPaymentAllocations(res.allocations);
    setCustomerAdvances(res.advances);
    setDeliveries(res.deliveries);
    setOrders(res.orders);
    showToast(`✓ Đã phân bổ thu công nợ thành công cho ${entries.length} đơn hàng!`);
    enqueueTwoWaySync('payments', `MULTI-${Date.now()}`, 'create', { count: entries.length });
    triggerGoogleSheetAutoSync(res.orders);
  };

  const handleQuickConfirmPaymentFromBill = (ordersToSettle: Order[]) => {
    const unpaid = ordersToSettle.filter((o) => o.remainingDebt > 0 && o.inputStatus !== 'Đã hủy');
    if (unpaid.length === 0) {
      showToast('Các đơn hàng đã chọn đều đã thanh toán đủ.');
      return;
    }
    setIsBillModalOpen(false);
    if (unpaid.length === 1) {
      handleOpenPaymentModalForOrder(unpaid[0]);
    } else {
      const cust = customers.find((c) => orderBelongsToCustomer(unpaid[0], c)) || {
        id: unpaid[0].customerCode,
        name: unpaid[0].customerName,
        customerType: unpaid[0].customerType || 'Khách Sỉ',
      };
      setPaymentModalState({
        isOpen: true,
        order: null,
        delivery: null,
        customer: cust,
        unpaidOrders: unpaid,
      });
    }
  };

  const handleCreateVatInvoice = async (input: CreateVatInvoiceInput) => {
    const res = await createVatInvoice(input, vatInvoices);
    setVatInvoices(res.invoices);
    setOrders(res.orders);
    showToast(`✓ Đã lập hóa đơn VAT #${res.invoice.invoiceNumber} (${res.invoice.orderIds.length} đơn)!`);
    enqueueTwoWaySync('vat_invoices', res.invoice.id, 'create', {
      invoiceNumber: res.invoice.invoiceNumber,
    });
    triggerGoogleSheetAutoSync(res.orders);
  };

  const handleCancelVatInvoice = async (invoiceId: string, reason: string) => {
    const res = await cancelVatInvoice(invoiceId, operator.name, operator.role, reason);
    setVatInvoices(res.invoices);
    setOrders(res.orders);
    showToast('✓ Đã hủy hóa đơn VAT và mở khóa trạng thái các đơn hàng liên quan!');
    enqueueTwoWaySync('vat_invoices', invoiceId, 'update', { status: 'Đã hủy', reason });
    triggerGoogleSheetAutoSync(res.orders);
  };

  const handleExportBackup = (): SystemBackupPayload => ({
    exportedAt: new Date().toISOString(),
    version: 4,
    orders,
    customers,
    payments,
    vatInvoices,
    deliveries,
    paymentAllocations,
    customerAdvances,
    salesReturns: salesReturns.length > 0 ? salesReturns : getLocalCachedSalesReturns(),
    valueAdjustments:
      valueAdjustments.length > 0 ? valueAdjustments : getLocalCachedValueAdjustments(),
  });

  const handleRestoreBackup = async (payload: SystemBackupPayload) => {
    const restoredOrders = await batchReplaceOrders(payload.orders || []);
    const restoredCustomers = await batchReplaceCustomers(payload.customers || []);
    const restoredDeliveries = await batchReplaceDeliveries(payload.deliveries || []);
    const restoredPayments = await batchReplacePayments(payload.payments || []);
    const restoredAllocations = await batchReplacePaymentAllocations(
      payload.paymentAllocations || []
    );
    const restoredAdvances = await batchReplaceCustomerAdvances(payload.customerAdvances || []);
    const restoredVat = await batchReplaceVatInvoices(payload.vatInvoices || []);
    const restoredReturns = await batchReplaceSalesReturns(payload.salesReturns || []);
    const restoredAdjustments = await batchReplaceValueAdjustments(payload.valueAdjustments || []);

    setOrders(restoredOrders);
    setCustomers(restoredCustomers);
    setDeliveries(restoredDeliveries);
    setPayments(restoredPayments);
    setPaymentAllocations(restoredAllocations);
    setCustomerAdvances(restoredAdvances);
    setVatInvoices(restoredVat);
    setSalesReturns(restoredReturns);
    setValueAdjustments(restoredAdjustments);
    enqueueTwoWaySync('orders', 'RESTORE_BACKUP', 'update', { ordersCount: restoredOrders.length });
    showToast(
      `✓ Đã khôi phục bản sao lưu (${restoredOrders.length} đơn, ${restoredDeliveries.length} phiếu giao, ${restoredPayments.length} giao dịch)!`
    );
    triggerGoogleSheetAutoSync(restoredOrders, restoredCustomers);
  };

  const handleDeleteOrder = (orderId: string) => {
    const target = orders.find((o) => o.id === orderId);
    const hasActiveDeliveries = deliveries.some((d) => !d.isVoided && d.orderIds.includes(orderId));
    const hasActivePayments = payments.some(
      (p) =>
        !p.isReversed &&
        p.kind !== 'adjustment' &&
        (p.orderId === orderId || (Array.isArray(p.orderIds) && p.orderIds.includes(orderId)))
    );
    if ((target?.deliveredQty || 0) > 0 || hasActiveDeliveries || hasActivePayments) {
      showToast(
        '⚠️ Đơn đã phát sinh giao hàng hoặc thu tiền. Vui lòng dùng nút "Hủy đơn đồng bộ" trong Chi tiết đơn để xử lý công nợ chính xác!'
      );
      return;
    }
    setConfirmDialog({
      title: 'Xác nhận xóa đơn hàng',
      message: `Bạn có chắc chắn muốn xóa đơn hàng ${orderId} không? Đơn hàng sẽ được xóa trên ứng dụng và xóa đồng bộ trên Google Sheet.`,
      onConfirm: async () => {
        const remaining = await deleteOrder(orderId);
        setOrders(remaining);
        enqueueTwoWaySync('orders', orderId, 'delete', { orderId });
        showToast(`Đã xóa đơn hàng ${orderId}!`);

        // Trigger Google Sheet auto sync with remaining orders
        triggerGoogleSheetAutoSync(remaining);
      },
    });
  };

  const handleCancelOrderSafely = async (payload: { orderId: string; reason: string }) => {
    try {
      const res = await cancelOrderSafely({
        orderId: payload.orderId,
        confirmedBy: operator.name,
        role: operator.role,
        reason: payload.reason,
      });
      const convertedAdvance = res.advances.find(
        (a) => !customerAdvances.some((prev) => prev.id === a.id)
      );
      setOrders(res.orders);
      setDeliveries(res.deliveries);
      setCustomerAdvances(res.advances);
      showToast(
        convertedAdvance
          ? `✓ Đã hủy đơn ${payload.orderId} đồng bộ & chuyển ${convertedAdvance.originalAmount.toLocaleString('vi-VN')}đ đã thu sang Khoản Trả Trước (${convertedAdvance.id})!`
          : `✓ Đã hủy đơn hàng ${payload.orderId} và cập nhật công nợ đồng bộ!`
      );
      enqueueTwoWaySync('orders', payload.orderId, 'update', {
        status: 'Đã hủy',
        reason: payload.reason,
      });
      triggerGoogleSheetAutoSync(res.orders);
    } catch (err: any) {
      showToast(`⚠️ ${err?.message || 'Không thể hủy đơn hàng'}`);
      throw err;
    }
  };

  const handleRecordSalesReturn = async (payload: {
    orderId: string;
    orderItemId?: string;
    returnQty: number;
    reason: string;
  }) => {
    try {
      const res = await recordSalesReturn({
        orderId: payload.orderId,
        confirmedBy: operator.name,
        role: operator.role,
        reason: payload.reason,
        lines: [
          {
            orderItemId: payload.orderItemId,
            returnQty: payload.returnQty,
          },
        ],
      });
      setOrders(res.orders);
      setDeliveries(res.deliveries);
      setCustomerAdvances(res.advances);
      setSalesReturns(getLocalCachedSalesReturns());
      enqueueTwoWaySync('sales_returns', res.returnRecord.id, 'create', {
        orderId: payload.orderId,
        returnQty: payload.returnQty,
      });
      showToast(
        res.returnRecord.advanceCreatedAmount > 0
          ? `✓ Đã ghi nhận trả ${payload.returnQty} SP đơn ${payload.orderId} & chuyển ${res.returnRecord.advanceCreatedAmount.toLocaleString('vi-VN')}đ thừa sang Trả trước!`
          : `✓ Đã ghi nhận trả ${payload.returnQty} SP cho đơn ${payload.orderId} & khấu trừ công nợ tương ứng!`
      );
      triggerGoogleSheetAutoSync(res.orders);
    } catch (err: any) {
      showToast(`⚠️ ${err?.message || 'Không thể ghi nhận trả hàng'}`);
      throw err;
    }
  };

  const handleReversePayment = async (payload: { paymentId: string; reason: string }) => {
    try {
      const res = await reversePaymentTransaction({
        paymentId: payload.paymentId,
        reversedBy: operator.name,
        role: operator.role,
        reason: payload.reason,
      });
      setPayments(res.payments);
      setPaymentAllocations(res.allocations);
      setCustomerAdvances(res.advances);
      setDeliveries(res.deliveries);
      setOrders(res.orders);
      enqueueTwoWaySync('payments', payload.paymentId, 'update', {
        reversed: true,
        reason: payload.reason,
      });
      showToast(`✓ Đã điều chỉnh hoàn tác giao dịch ${payload.paymentId} & cập nhật lại công nợ!`);
      triggerGoogleSheetAutoSync(res.orders);
    } catch (err: any) {
      showToast(`⚠️ ${err?.message || 'Không thể điều chỉnh giao dịch'}`);
      throw err;
    }
  };

  const handleToggleConfirm = async (orderId: string, isConfirmed: boolean) => {
    const updated = await toggleOrderConfirmation(orderId, isConfirmed);
    setOrders(updated);
    enqueueTwoWaySync('orders', orderId, 'update', { isConfirmed });
    showToast(isConfirmed ? `✓ Đã chốt đơn hàng ${orderId}!` : `Đã bỏ chốt đơn hàng ${orderId}!`);
    triggerGoogleSheetAutoSync(updated);
  };

  const handleBatchUpdateStatus = async (batchName: string, status: Order['vatInvoiceStatus']) => {
    const updated = await batchUpdateVatStatus(batchName, status);
    setOrders(updated);
    enqueueTwoWaySync('orders', `VAT_BATCH_${batchName}`, 'update', { vatInvoiceStatus: status });
    showToast(`Đã cập nhật trạng thái ${batchName} thành "${status}"!`);
    triggerGoogleSheetAutoSync(updated);
  };

  const handleResetData = () => {
    setConfirmDialog({
      title: 'Xóa toàn bộ dữ liệu (Làm mới)',
      message: 'Bạn có chắc chắn muốn xóa toàn bộ dữ liệu (Đơn hàng, Khách hàng, Phiếu giao, Thanh toán, Hóa đơn VAT) trên App và xóa sạch dữ liệu trên cả 2 sheet Đơn Hàng & Khách Hàng của Google Sheet không? Thao tác này không thể hoàn tác.',
      onConfirm: async () => {
        setOrders([]);
        setCustomers([]);
        setDeliveries([]);
        setPayments([]);
        setPaymentAllocations([]);
        setCustomerAdvances([]);
        setVatInvoices([]);
        setSalesReturns([]);
        setValueAdjustments([]);
        await resetToOriginalSeedData();
        await resetToOriginalSeedCustomers();
        await clearAllDeliveries();
        await clearAllPayments();
        await clearAllPaymentAllocations();
        await clearAllCustomerAdvances();
        await clearAllVatInvoices();
        await clearAllSalesReturns();
        await clearAllValueAdjustments();
        enqueueTwoWaySync('orders', 'RESET_ALL', 'delete', {});
        showToast('Đã xóa dữ liệu trên App và đang đồng bộ xóa sạch cả 2 sheet trên Google Sheet!');
        triggerGoogleSheetAutoSync([], []);
      },
    });
  };

  const handleSaveQuotationAsOrder = async (quote: any) => {
    // 1. Resolve or create Customer preserving real customerType
    const existingCust = customers.find(
      (c) => c.name.toLowerCase() === quote.customerName.toLowerCase()
    );
    const resolvedType: 'Khách Sỉ' | 'Khách Lẻ' =
      existingCust?.customerType ||
      (String(quote.customerType || '').toLowerCase().includes('lẻ') ? 'Khách Lẻ' : 'Khách Sỉ');

    let customerCode = existingCust?.id;
    if (!customerCode) {
      customerCode = `KH${Date.now().toString().slice(-4)}`;
      const newCustomer: Customer = {
        id: customerCode,
        name: quote.customerName,
        phone: quote.customerPhone,
        address: quote.customerAddress,
        customerType: resolvedType,
        customProducts: [],
      };
      await saveCustomer(newCustomer);
      enqueueTwoWaySync('customers', newCustomer.id, 'create', { name: newCustomer.name });
    }

    // 2. Determine sequential DN... IDs based on max existing numeric ID
    const currentOrders = getLocalCachedOrders();
    let maxIdNum = 0;
    currentOrders.forEach((o) => {
      const match = o.id.match(/\d+/);
      if (match) {
        const num = parseInt(match[0], 10);
        if (num > maxIdNum) maxIdNum = num;
      }
    });

    const now = new Date();
    const orderDate = now.toISOString().slice(0, 10);
    const deadline = calculateDeadlineExcludingSundays(orderDate, 14) || orderDate;
    const vatRate = quote.vatRate ?? 0.08;

    const newOrders: Order[] = quote.items.map((item: any, idx: number) => {
      const newIdNum = maxIdNum + idx + 1;
      const orderId = `DN${newIdNum}`;
      const qty = Number(item.qty) || 1;
      const price = Number(item.unitPrice) || 0;

      return recalculateOrder({
        id: orderId,
        customerCode,
        customerName: quote.customerName,
        customerType: resolvedType,
        productName: item.productName || 'Sản phẩm may',
        material: item.material || 'Vải chuẩn',
        color: item.color || 'Đen',
        size: item.size || '1,2',
        orderQty: qty,
        deliveredQty: 0,
        unitPrice: price,
        vatRate,
        paidAmount: 0,
        deposit: 0,
        orderDate,
        startDate: orderDate,
        durationDays: 14,
        deadline,
        vatBatch: 'Đợt 1',
        category: (item.productName || '').toLowerCase().includes('quần') ? 'Quần' : 'Áo',
        inputStatus: 'Đang SX',
        notes: item.notes || quote.notes || '',
        year: now.getFullYear(),
        month: now.getMonth() + 1,
        vatInvoiceStatus: 'Chờ xuất gộp',
        fabricSource: 'Vải Xưởng',
      }) as Order;
    });

    await handleSaveBatchOrders(newOrders);
    showToast(`✓ Đã tạo ${newOrders.length} đơn hàng mới (${newOrders.map((o) => o.id).join(', ')}) ở trạng thái Chưa thanh toán từ Báo Giá!`);
  };

  const handleLoadSampleData = async () => {
    const freshOrders = await loadSampleOrders();
    await loadSampleCustomers();
    const seededDeliveries = await batchReplaceDeliveries(INITIAL_DEMO_DELIVERIES);
    const seededPayments = await batchReplacePayments(INITIAL_DEMO_PAYMENTS);
    const seededAllocations = await batchReplacePaymentAllocations(INITIAL_DEMO_ALLOCATIONS);
    const seededAdvances = await batchReplaceCustomerAdvances(INITIAL_DEMO_ADVANCES);
    const seededVatInvoices = await batchReplaceVatInvoices(INITIAL_DEMO_VAT_INVOICES);
    const freshCustomers = getLocalCachedCustomers();
    setOrders(freshOrders);
    setCustomers(freshCustomers);
    setDeliveries(seededDeliveries);
    setPayments(seededPayments);
    setPaymentAllocations(seededAllocations);
    setCustomerAdvances(seededAdvances);
    setVatInvoices(seededVatInvoices);
    enqueueTwoWaySync('orders', 'LOAD_SAMPLE', 'create', { ordersCount: freshOrders.length });
    showToast(
      `✓ Đã nạp Demo đầy đủ: ${freshCustomers.length} khách, ${freshOrders.length} đơn, ${seededDeliveries.length} phiếu giao, ${seededPayments.length} GD & ${seededAdvances.length} khoản cọc trả trước!`
    );
    triggerGoogleSheetAutoSync(freshOrders, freshCustomers);
  };

  const handleRequestLoadDemoWithConfirm = () => {
    setConfirmDialog({
      title: 'Nạp Bộ Dữ Liệu Demo Test Đầy Đủ',
      message:
        'Hệ thống sẽ nạp 4 Khách hàng (2 Khách Sỉ + 2 Khách Lẻ), 8 mẫu sản phẩm có hình ảnh, 9 đơn hàng (DN1 - DN9, gồm đơn nhiều mặt hàng giao nhiều đợt), 5 phiếu giao hàng GH-, 8 giao dịch thanh toán + 6 phân bổ FIFO, 3 khoản cọc trả trước và 1 hóa đơn VAT mẫu. Dữ liệu hiện tại trên màn hình sẽ được thay bằng bộ Demo. Bạn có muốn tiếp tục?',
      onConfirm: handleLoadSampleData,
    });
  };

  const handleNavigateToOrders = (filterKey?: string, filterValue?: string) => {
    if (filterKey && filterValue) {
      setInitialTableFilter({ [filterKey]: filterValue });
    } else {
      setInitialTableFilter({});
    }
    setActiveTab('orders');
  };

  const handlePrintOrder = (order: Order, docType?: 'delivery' | 'vat-batch' | 'deposit' | 'shipping-label' | 'quotation') => {
    setPrintOrder(order);
    setPrintBatchName(null);
    setPrintDocType(docType || 'delivery');
    setActiveTab('print-docs');
  };

  const handlePrintQuotation = (order: Order) => {
    handleOpenQuotation(order);
  };

  const handlePrintBatch = (batchName: string) => {
    setPrintBatchName(batchName);
    setPrintOrder(null);
    setPrintDocType('vat-batch');
    setActiveTab('print-docs');
  };

  // Handlers for Simple Bill Modal
  const handleOpenQuickBill = (order?: Order, customerName?: string) => {
    setBillOrder(order || null);
    setBillCustomerName(customerName || order?.customerName || undefined);
    setIsBillModalOpen(true);
  };

  // Handlers for Customers
  const handleSaveCustomer = async (cust: Customer) => {
    const savedCusts = await saveCustomer(cust);
    setCustomers(savedCusts);
    enqueueTwoWaySync('customers', cust.id, 'update', { customerId: cust.id, name: cust.name });

    // Also keep customerName & customerType synchronized on any existing orders belonging to this customerCode
    const currentOrders = getLocalCachedOrders();
    const matchingOrders = currentOrders.filter(
      (o) =>
        o.customerCode === cust.id &&
        (o.customerName !== cust.name || (cust.customerType && o.customerType !== cust.customerType))
    );
    if (matchingOrders.length > 0) {
      let latestOrders = currentOrders;
      const now = new Date().toISOString();
      for (const ord of matchingOrders) {
        latestOrders = await saveOrder({
          ...ord,
          customerName: cust.name,
          customerType: cust.customerType || ord.customerType,
          updatedAt: now,
        });
        enqueueTwoWaySync('orders', ord.id, 'update', { customerName: cust.name });
      }
      setOrders(latestOrders);
      showToast(`Đã lưu khách hàng ${cust.name}!`);
      triggerGoogleSheetAutoSync(latestOrders, savedCusts);
      return;
    }

    showToast(`Đã lưu khách hàng ${cust.name}!`);
    triggerGoogleSheetAutoSync(undefined, savedCusts);
  };

  const handleDeleteCustomer = async (customerId: string) => {
    const remaining = await deleteCustomer(customerId);
    setCustomers(remaining);
    enqueueTwoWaySync('customers', customerId, 'delete', { customerId });
    showToast(`Đã xóa khách hàng ${customerId}!`);
    triggerGoogleSheetAutoSync(undefined, remaining);
  };

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900 font-sans antialiased relative">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-lg border border-slate-700 text-xs font-medium flex items-center gap-2 animate-in fade-in slide-in-from-top-2 no-print">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Sidebar Navigation (Desktop persistent + Mobile slide-over drawer) */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={(tab) => {
          if (tab === 'customers') setCustomersViewMode('customers');
          setActiveTab(tab);
        }}
        orders={orders}
        customersCount={customers.length}
        paymentsCount={payments.length}
        pendingSyncCount={twoWayQueueCount}
        onOpenCustomCatalog={() => {
          setCustomersViewMode('catalog');
          setActiveTab('customers');
        }}
        onOpenQuickBill={() => handleOpenQuickBill()}
        onOpenSheetSync={() => setIsSheetSyncOpen(true)}
        onOpenQuotation={() => handleOpenQuotation()}
        onOpenMaintenance={() => setIsMaintenanceOpen(true)}
        isOpenMobile={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden min-w-0">
        {/* Top Header */}
        <TopBar
          activeTab={activeTab}
          orders={orders}
          operator={operator}
          pendingOfflineCount={pendingOfflineCount}
          onChangeOperator={(session) => {
            const saved = saveOperatorSession(session);
            setOperator(saved);
            showToast(`Đã chuyển phiên thao tác: ${saved.name}`);
          }}
          onOpenCreateModal={handleOpenCreateModal}
          onOpenBulkOrderModal={() => setIsBulkOrderOpen(true)}
          onOpenQuickBill={() => handleOpenQuickBill()}
          onOpenPartialDelivery={() => setIsPartialDeliveryOpen(true)}
          onOpenSheetSync={() => setIsSheetSyncOpen(true)}
          onOpenQuotation={() => handleOpenQuotation()}
          onToggleMobileMenu={() => setIsMobileMenuOpen((prev) => !prev)}
          isOnline={isOnline}
        />

        {/* System Maintenance Modal */}
        <SystemMaintenanceModal
          isOpen={isMaintenanceOpen}
          onClose={() => setIsMaintenanceOpen(false)}
          onLoadSampleData={handleLoadSampleData}
          onResetData={handleResetData}
          canResetSystem={true}
          canExportBackup={true}
          ordersCount={orders.length}
          onExportBackup={handleExportBackup}
          onRestoreBackup={handleRestoreBackup}
        />

        {/* Quotation Builder Modal */}
        <QuotationModal
          isOpen={isQuotationOpen}
          onClose={() => {
            setIsQuotationOpen(false);
            setQuotationInitialOrder(null);
            setQuotationInitialCustomer(undefined);
          }}
          onSave={handleSaveQuotationAsOrder}
          orders={orders}
          customers={customers}
          initialOrder={quotationInitialOrder}
          initialCustomerName={quotationInitialCustomer}
        />

        {/* Viewport Content */}
        <main className="flex-1 overflow-y-auto pb-16 lg:pb-0">
          {activeTab === 'dashboard' && (
            <DashboardView
              orders={orders}
              paymentsCount={payments.length}
              customersCount={customers.length}
              deliveriesCount={deliveries.filter((d) => !d.isVoided).length}
              unpaidDeliveriesCount={deliveries.filter((d) => !d.isVoided && d.remainingDebt > 0).length}
              openAdvancesCount={
                customerAdvances.filter((a) => a.status === 'Còn dư' && a.remainingAmount > 0).length
              }
              vatInvoicesCount={vatInvoices.length}
              onSelectOrder={handleEditOrder}
              onNavigateToOrders={handleNavigateToOrders}
              onNavigateToTab={(tab) => setActiveTab(tab)}
              onOpenCustomCatalog={() => {
                setCustomersViewMode('catalog');
                setActiveTab('customers');
              }}
              onOpenPartialDelivery={() => setIsPartialDeliveryOpen(true)}
              onLoadDemoData={handleRequestLoadDemoWithConfirm}
            />
          )}

          {activeTab === 'orders' && (
            <OrdersTableView
              orders={orders}
              customers={customers}
              payments={payments}
              deliveries={deliveries}
              canDeleteOrder={true}
              canCancelOrder={true}
              canRecordReturn={true}
              onEditOrder={handleEditOrder}
              onDeleteOrder={handleDeleteOrder}
              onCancelOrderSafely={handleCancelOrderSafely}
              onRecordSalesReturn={handleRecordSalesReturn}
              onToggleConfirm={handleToggleConfirm}
              onPrintOrder={handlePrintOrder}
              onPrintQuotation={handlePrintQuotation}
              onOpenBill={(o) => handleOpenQuickBill(o)}
              onOpenPaymentModal={handleOpenPaymentModalForOrder}
              onOpenPaymentForDelivery={handleOpenPaymentModalForDelivery}
              onCreateNew={handleOpenCreateModal}
              initialFilter={initialTableFilter}
            />
          )}

          {activeTab === 'production' && (
            <ProductionKanbanView
              orders={orders}
              canOverDeliver={true}
              onSaveOrder={handleSaveProductionOrder}
              onEditOrder={handleEditOrder}
              onOpenQuickBill={(o) => handleOpenQuickBill(o)}
              onOpenPartialDelivery={(custName) => {
                setPartialDeliveryCustomer(custName);
                setIsPartialDeliveryOpen(true);
              }}
              onNavigateToTab={(tab) => setActiveTab(tab)}
              onRecordPayment={handleRecordSinglePayment}
              onOpenPaymentModal={handleOpenPaymentModalForOrder}
              onCreateDeliveryBatch={handleCreateDeliveryBatch}
            />
          )}

          {activeTab === 'customers' && (
            <CustomersView
              customers={customers}
              orders={orders}
              payments={payments}
              customerAdvances={customerAdvances}
              canDeleteCustomer={true}
              initialViewMode={customersViewMode}
              onSaveCustomer={handleSaveCustomer}
              onDeleteCustomer={handleDeleteCustomer}
              onNavigateToCustomerOrders={(custName) => handleNavigateToOrders('customerName', custName)}
              onOpenCustomerBill={(custName) => handleOpenQuickBill(undefined, custName)}
              onOpenPaymentModal={handleOpenPaymentModalForCustomer}
              onCreateOrderForCustomer={(cust, prod) => {
                handleOpenCreateModal(cust.id, prod?.name);
              }}
            />
          )}

          {activeTab === 'payments-history' && (
            <PaymentHistoryView
              payments={payments}
              deliveries={deliveries}
              paymentAllocations={paymentAllocations}
              customerAdvances={customerAdvances}
              orders={orders}
              customers={customers}
              canAdjustPayment={true}
              onReversePayment={handleReversePayment}
              onOpenPaymentForOrder={handleOpenPaymentModalForOrder}
              onOpenPaymentForDelivery={handleOpenPaymentModalForDelivery}
              onOpenPaymentForCustomer={handleOpenPaymentModalForCustomer}
              onSelectOrder={handleEditOrder}
              onLoadDemoData={handleRequestLoadDemoWithConfirm}
            />
          )}

          {activeTab === 'vat-batches' && (
            <VatBatchView
              orders={orders}
              customers={customers}
              vatInvoices={vatInvoices}
              operator={operator}
              canCancelVatInvoice={true}
              onBatchUpdateStatus={handleBatchUpdateStatus}
              onPrintBatch={handlePrintBatch}
              onCreateVatInvoice={handleCreateVatInvoice}
              onCancelVatInvoice={handleCancelVatInvoice}
            />
          )}

          {activeTab === 'print-docs' && (
            <PrintDocumentsView
              orders={orders}
              deliveries={deliveries}
              selectedOrder={printOrder}
              selectedBatchName={printBatchName}
              initialDocType={printDocType}
              onBackToOrders={() => setActiveTab('orders')}
              onOpenQuotationEditor={(order) => handleOpenQuotation(order)}
            />
          )}

          {activeTab === 'sync-manager' && (
            <SyncManagementView
              orders={orders}
              customers={customers}
              deliveries={deliveries}
              payments={payments}
              paymentAllocations={paymentAllocations}
              customerAdvances={customerAdvances}
              salesReturns={salesReturns}
              valueAdjustments={valueAdjustments}
              vatInvoices={vatInvoices}
              isOnline={isOnline}
              onOrdersUpdated={async (ords) => {
                const prevMap = new Map(orders.map((o) => [o.id, o]));
                const touched = ords.filter(
                  (o) => JSON.stringify(prevMap.get(o.id)) !== JSON.stringify(o)
                );
                if (touched.length > 0) {
                  const saved = await upsertOrdersToFirestore(touched, ords);
                  setOrders(saved);
                } else {
                  setOrders(ords);
                }
              }}
              onCustomersUpdated={async (custs) => {
                const prevMap = new Map(customers.map((c) => [c.id, c]));
                const touched = custs.filter(
                  (c) => JSON.stringify(prevMap.get(c.id)) !== JSON.stringify(c)
                );
                setCustomers(custs);
                for (const tc of touched) {
                  await saveCustomer(tc);
                }
              }}
              showToast={showToast}
              operatorName={operator?.name || 'Nhân viên xưởng'}
            />
          )}
        </main>

        {/* Mobile Bottom Navigation Bar (< 1024px) */}
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 py-1.5 flex items-center justify-around shadow-lg no-print">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-xl text-[10px] font-medium transition-all ${
              activeTab === 'dashboard'
                ? 'text-blue-600 font-bold bg-blue-50/80'
                : 'text-slate-500 hover:text-slate-900 active:scale-95'
            }`}
          >
            <LayoutDashboard className="w-4 h-4 mb-0.5" />
            <span>Tổng quan</span>
          </button>

          <button
            onClick={() => setActiveTab('orders')}
            className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-xl text-[10px] font-medium relative transition-all ${
              activeTab === 'orders'
                ? 'text-blue-600 font-bold bg-blue-50/80'
                : 'text-slate-500 hover:text-slate-900 active:scale-95'
            }`}
          >
            <TableProperties className="w-4 h-4 mb-0.5" />
            <span>Sổ đơn</span>
            {orders.length > 0 && (
              <span className="absolute top-1 right-2.5 w-2 h-2 rounded-full bg-blue-600" />
            )}
          </button>

          <button
            onClick={() => setActiveTab('production')}
            className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-xl text-[10px] font-medium transition-all ${
              activeTab === 'production'
                ? 'text-blue-600 font-bold bg-blue-50/80'
                : 'text-slate-500 hover:text-slate-900 active:scale-95'
            }`}
          >
            <Layers className="w-4 h-4 mb-0.5" />
            <span>Chuyền may</span>
          </button>

          <button
            onClick={() => setActiveTab('customers')}
            className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-xl text-[10px] font-medium transition-all ${
              activeTab === 'customers'
                ? 'text-blue-600 font-bold bg-blue-50/80'
                : 'text-slate-500 hover:text-slate-900 active:scale-95'
            }`}
          >
            <Users className="w-4 h-4 mb-0.5" />
            <span>Khách hàng</span>
          </button>

          <button
            onClick={() => setIsMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center py-1 px-2.5 rounded-xl text-[10px] font-medium text-slate-500 hover:text-slate-900 active:scale-95 transition-all"
          >
            <MenuIcon className="w-4 h-4 mb-0.5" />
            <span>Thêm</span>
          </button>
        </nav>
      </div>

      {/* Order Form Modal (Create / Edit) */}
      <OrderFormModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setCreateOrderCustomerCode(undefined);
          setCreateOrderProductName(undefined);
        }}
        onSave={handleSaveOrder}
        onRetryInitialPayment={handleRetryInitialPayment}
        orderToEdit={orderToEdit}
        operatorRole={operator.role}
        existingOrdersCount={orders.length}
        customers={customers}
        orders={orders}
        onSaveCustomer={handleSaveCustomer}
        onSaveCustomerProduct={handleSaveCustomerProduct}
        onOpenPaymentModal={(ord) => {
          setIsModalOpen(false);
          handleOpenPaymentModalForOrder(ord);
        }}
        initialCustomerCode={createOrderCustomerCode}
        initialProductName={createOrderProductName}
        onSyncFromSheet={handleSyncFromSheet}
      />

      {/* Simple Payment Bill Modal */}
      <SimpleBillModal
        deliveries={deliveries}
        isOpen={isBillModalOpen}
        onClose={() => setIsBillModalOpen(false)}
        orders={orders}
        initialSelectedOrder={billOrder}
        customerName={billCustomerName}
        onQuickConfirmPayment={handleQuickConfirmPaymentFromBill}
      />

      {/* Payment Confirmation & Delivery-Level FIFO/Manual Allocation Modal */}
      <PaymentModal
        isOpen={paymentModalState.isOpen}
        onClose={() => setPaymentModalState({ isOpen: false })}
        order={paymentModalState.order}
        delivery={paymentModalState.delivery}
        customer={paymentModalState.customer}
        unpaidOrders={paymentModalState.unpaidOrders}
        deliveries={deliveries}
        customerAdvances={customerAdvances}
        operator={operator}
        existingPayments={payments}
        onConfirmAllocatedPayment={handleConfirmAllocatedPayment}
        onApplyCustomerAdvance={handleApplyCustomerAdvance}
      />

      {/* Partial Delivery Modal for Multi-item & Multi-batch Orders */}
      <PartialDeliveryModal
        isOpen={isPartialDeliveryOpen}
        onClose={() => setIsPartialDeliveryOpen(false)}
        orders={orders}
        deliveries={deliveries}
        operator={operator}
        onCreateDeliveryBatch={handleCreateDeliveryBatch}
        initialCustomerName={partialDeliveryCustomer}
      />

      {/* Bulk Multi-Item Order Form Modal for Wholesale Customers */}
      <BulkOrderFormModal
        isOpen={isBulkOrderOpen}
        onClose={() => setIsBulkOrderOpen(false)}
        onSaveBatch={handleSaveBatchOrders}
        customers={customers}
        existingOrders={orders}
        onSyncFromSheet={handleSyncFromSheet}
      />

      {/* Google Sheets Live 2-Way Sync Modal */}
      {isSheetSyncOpen && (
        <GoogleSheetsSyncModal
          isOpen={isSheetSyncOpen}
          onClose={() => setIsSheetSyncOpen(false)}
          orders={orders}
          customers={customers}
          deliveries={deliveries}
          payments={payments}
          paymentAllocations={paymentAllocations}
          customerAdvances={customerAdvances}
          salesReturns={salesReturns}
          valueAdjustments={valueAdjustments}
          vatInvoices={vatInvoices}
          operatorName={operator?.name || 'Nhân viên xưởng'}
          onOrdersUpdated={async (newOrders) => {
            const prevMap = new Map(orders.map((o) => [o.id, o]));
            const touched = newOrders.filter(
              (o) => JSON.stringify(prevMap.get(o.id)) !== JSON.stringify(o)
            );
            if (touched.length > 0) {
              const saved = await upsertOrdersToFirestore(touched, newOrders);
              setOrders(saved);
            } else {
              setOrders(newOrders);
            }
          }}
          onCustomersUpdated={async (newCustomers) => {
            const prevMap = new Map(customers.map((c) => [c.id, c]));
            const touched = newCustomers.filter(
              (c) => JSON.stringify(prevMap.get(c.id)) !== JSON.stringify(c)
            );
            setCustomers(newCustomers);
            for (const tc of touched) {
              await saveCustomer(tc);
            }
          }}
          onShowToast={showToast}
          onOpenSyncManager={() => setActiveTab('sync-manager')}
        />
      )}

      {/* In-app Confirmation Dialog (avoiding window.confirm) */}
      {confirmDialog && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-slate-200 space-y-3 animate-in zoom-in-95">
            <h4 className="font-bold text-slate-900 text-sm">{confirmDialog.title}</h4>
            <p className="text-xs text-slate-600 leading-relaxed">{confirmDialog.message}</p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs transition-colors"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={async () => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  await action();
                }}
                className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-lg text-xs shadow-xs transition-colors"
              >
                Xác nhận
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
