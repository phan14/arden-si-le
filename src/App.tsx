import React, { useState, useEffect } from 'react';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { OrdersTableView } from './components/OrdersTableView';
import { CustomersView } from './components/CustomersView';
import { VatBatchView } from './components/VatBatchView';
import { PrintDocumentsView } from './components/PrintDocumentsView';
import { OrderFormModal } from './components/OrderFormModal';
import { SimpleBillModal } from './components/SimpleBillModal';
import { PartialDeliveryModal } from './components/PartialDeliveryModal';
import { BulkOrderFormModal } from './components/BulkOrderFormModal';
import { GoogleSheetsSyncModal } from './components/GoogleSheetsSyncModal';
import { SystemMaintenanceModal } from './components/SystemMaintenanceModal';
import { QuotationModal } from './components/QuotationModal';
import { ContractsView } from './components/ContractsView';
import { ContractModal } from './components/ContractModal';
import { ProductionKanbanView } from './components/ProductionKanbanView';
import { ActiveTab, Order, Customer, CustomerProduct, OrderFilterOptions, Contract } from './types/order';
import {
  subscribeOrders,
  saveOrder,
  deleteOrder,
  toggleOrderConfirmation,
  batchUpdateVatStatus,
  batchReplaceOrders,
  resetToOriginalSeedData,
  getLocalCachedOrders,
  loadSampleOrders,
} from './services/orderService';
import {
  subscribeContracts,
  saveContract,
  deleteContract,
  getLocalCachedContracts,
  resetToOriginalSeedContracts,
  loadSampleContracts,
} from './services/contractService';
import {
  getSavedSyncConfig,
  pushOrdersToSheet,
  pullOrdersFromSheet,
  pushCustomersToSheet,
  pullCustomersFromSheet,
  subscribeSyncConfig,
} from './services/googleSheetsService';
import { getAccessToken } from './services/googleAuthService';
import {
  subscribeCustomers,
  saveCustomer,
  deleteCustomer,
  getLocalCachedCustomers,
  batchReplaceCustomers,
  resetToOriginalSeedCustomers,
  loadSampleCustomers,
} from './services/customerService';
import { testConnection } from './firebase';
import { extractCustomersFromOrders } from './utils/customerProductUtils';
import { CheckCircle2, LayoutDashboard, TableProperties, Users, Receipt, Menu as MenuIcon, FileText, Layers } from 'lucide-react';

export default function App() {
  const [orders, setOrders] = useState<Order[]>(() => getLocalCachedOrders());
  const [customers, setCustomers] = useState<Customer[]>(() => getLocalCachedCustomers());
  const [contracts, setContracts] = useState<Contract[]>(() => getLocalCachedContracts());
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [isOnline, setIsOnline] = useState<boolean>(true);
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

  // Legal Contract Modal state
  const [isContractModalOpen, setIsContractModalOpen] = useState(false);
  const [contractToEdit, setContractToEdit] = useState<Contract | null>(null);
  const [prefillContractData, setPrefillContractData] = useState<{
    customerName?: string;
    initialOrders?: Order[];
    initialTemplate?: 'HD-02' | 'HD-03';
  } | undefined>(undefined);

  // System Maintenance Modal
  const [isMaintenanceOpen, setIsMaintenanceOpen] = useState(false);

  // In-app Confirmation Dialog (avoiding window.confirm in iframe)
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);

  // Sync pending local changes to Google Sheet on startup if access token is available
  useEffect(() => {
    getAccessToken().then(async (token) => {
      if (token && localStorage.getItem('garment_pending_sheet_push') === 'true') {
        const syncConfig = getSavedSyncConfig();
        if (syncConfig?.spreadsheetId) {
          try {
            const currentLocal = getLocalCachedOrders();
            await pushOrdersToSheet(
              token,
              syncConfig.spreadsheetId,
              syncConfig.sheetName || 'Đơn hàng chi tiết',
              currentLocal
            );
            localStorage.removeItem('garment_pending_sheet_push');
          } catch (err) {
            console.warn('Pending push on startup skipped:', err);
          }
        }
      }
    }).catch(() => {});
  }, []);

  // Real-time Firestore sync & test connection
  useEffect(() => {
    testConnection().then((connected) => setIsOnline(connected));

    // Only seed sample test data on very first visit when localStorage has never been initialized
    if (localStorage.getItem('garment_orders_cache_v2') === null) {
      loadSampleOrders().then(() => setOrders(getLocalCachedOrders()));
      loadSampleCustomers().then(() => setCustomers(getLocalCachedCustomers()));
      loadSampleContracts().then(() => setContracts(getLocalCachedContracts()));
    }

    const unsubscribeOrders = subscribeOrders(
      (updatedOrders) => {
        setOrders(updatedOrders);
        // Ensure customers state always includes any customers present in orders
        const currentCusts = getLocalCachedCustomers();
        const mergedCusts = extractCustomersFromOrders(updatedOrders, currentCusts);
        if (mergedCusts.length > currentCusts.length) {
          batchReplaceCustomers(mergedCusts).then(setCustomers);
        }
      },
      (onlineState) => {
        setIsOnline(onlineState);
      }
    );

    const unsubscribeCustomers = subscribeCustomers((updatedCustomers) => {
      const currentOrds = getLocalCachedOrders();
      const mergedCusts = extractCustomersFromOrders(currentOrds, updatedCustomers);
      setCustomers(mergedCusts);
    });

    const unsubscribeContracts = subscribeContracts((updatedContracts) => {
      setContracts(updatedContracts);
    });

    const unsubscribeSyncConfig = subscribeSyncConfig(() => {
      // Sync config updated in cloud
    });

    return () => {
      unsubscribeOrders();
      unsubscribeCustomers();
      unsubscribeContracts();
      unsubscribeSyncConfig();
    };
  }, []);

  // Handlers for Contracts
  const handleOpenCreateContract = (customerName?: string, initialOrders?: Order[], initialTemplate?: 'HD-02' | 'HD-03') => {
    setContractToEdit(null);
    setPrefillContractData({ customerName, initialOrders, initialTemplate });
    setIsContractModalOpen(true);
  };

  const handleEditContract = (contract: Contract) => {
    setContractToEdit(contract);
    setPrefillContractData(undefined);
    setIsContractModalOpen(true);
  };

  const handleSaveContract = async (contract: Contract) => {
    await saveContract(contract);
    showToast(`Đã lưu hợp đồng "${contract.contractNumber}" thành công!`);
  };

  const handleDeleteContract = (contractId: string) => {
    setConfirmDialog({
      title: 'Xóa hợp đồng',
      message: 'Bạn có chắc chắn muốn xóa hợp đồng này khỏi hệ thống? Hành động này không thể hoàn tác.',
      onConfirm: async () => {
        await deleteContract(contractId);
        showToast('Đã xóa hợp đồng thành công!');
      },
    });
  };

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
      await saveCustomer({ ...cust, customProducts: updated });
      showToast(`Đã lưu "${product.name}" vào danh mục riêng của ${cust.name}!`);
    }
  };

  const syncTimeoutRef = React.useRef<any>(null);
  const isSyncingRef = React.useRef<boolean>(false);

  const triggerGoogleSheetAutoSync = (customOrders?: Order[], customCustomers?: Customer[]) => {
    const syncConfig = getSavedSyncConfig();
    localStorage.setItem('garment_pending_sheet_push', 'true');

    if (!syncConfig?.spreadsheetId) {
      showToast('⚠️ Đã lưu trên App! Hãy bấm nút "GG Sheet" ở góc trên để kết nối bảng tính đồng bộ.');
      return;
    }

    if (syncConfig.autoSync === false) return;

    // Debounce Google Sheet auto-push by 1000ms so multiple saves/edits don't hammer the API or freeze buttons
    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
    }

    syncTimeoutRef.current = setTimeout(() => {
      if (isSyncingRef.current) return;
      isSyncingRef.current = true;

      getAccessToken()
        .then(async (token) => {
          if (token) {
            const currentOrdersToPush = customOrders !== undefined ? customOrders : getLocalCachedOrders();
            const currentCustomersToPush = customCustomers !== undefined ? customCustomers : getLocalCachedCustomers();

            // 1. Push orders to Orders sheet
            const resOrders = await pushOrdersToSheet(
              token,
              syncConfig.spreadsheetId,
              syncConfig.sheetName || 'QuanLyDonHang',
              currentOrdersToPush
            );

            // 2. Push customers to Customers sheet
            let resCusts = { updatedRows: 0 };
            try {
              resCusts = await pushCustomersToSheet(
                token,
                syncConfig.spreadsheetId,
                currentCustomersToPush,
                syncConfig.customerSheetName || 'KhachHang'
              );
            } catch (custErr) {
              console.warn('Customer sheet auto push notice:', custErr);
            }

            localStorage.removeItem('garment_pending_sheet_push');
            showToast(
              currentOrdersToPush.length === 0 && currentCustomersToPush.length === 0
                ? `✓ Đã đồng bộ xóa sạch toàn bộ dòng trên cả 2 sheet Đơn Hàng & Khách Hàng!`
                : `✓ Đã tự động đồng bộ ${currentOrdersToPush.length} đơn hàng & ${currentCustomersToPush.length} khách hàng lên Google Sheet!`
            );
          } else {
            showToast(`⚠️ Đã lưu trên App! Hãy bấm nút "GG Sheet" để gia hạn đăng nhập Google và đồng bộ lên Sheet.`);
          }
        })
        .catch((e) => {
          console.warn('Google Sheet auto sync failed:', e);
          showToast(`⚠️ Đồng bộ Google Sheet chưa hoàn tất: ${e.message || 'Hãy bấm nút GG Sheet để đẩy lại'}`);
        })
        .finally(() => {
          isSyncingRef.current = false;
        });
    }, 1000);
  };

  // Pull latest orders & customers directly from Google Sheet (used when user clicks "Lấy dữ liệu từ GG Sheet")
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

      // 1. Pull orders
      const pulledOrders = await pullOrdersFromSheet(
        token,
        syncConfig.spreadsheetId,
        syncConfig.sheetName || 'QuanLyDonHang'
      );

      // 2. Pull customers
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
        if (pulledOrders.length > 0) {
          const savedOrders = await batchReplaceOrders(pulledOrders);
          setOrders(savedOrders);
        }
        const currentCusts = pulledCustomers.length > 0 ? pulledCustomers : getLocalCachedCustomers();
        const mergedCusts = extractCustomersFromOrders(pulledOrders, currentCusts);
        await batchReplaceCustomers(mergedCusts);
        setCustomers(mergedCusts);
        if (!silent) {
          showToast(`✓ Đã lấy ${pulledOrders.length} đơn hàng & ${mergedCusts.length} khách hàng từ Google Sheet!`);
        }
        return pulledOrders;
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

  const handleSaveOrder = async (order: Order) => {
    const now = new Date().toISOString();
    const orderWithTime = { ...order, updatedAt: now };

    // 1. Save order locally & update React state immediately (0ms latency, closes modal instantly)
    const updatedList = await saveOrder(orderWithTime);
    setOrders(updatedList);

    // Also sync customer & product into customers state immediately
    const mergedCusts = extractCustomersFromOrders(updatedList, getLocalCachedCustomers());
    batchReplaceCustomers(mergedCusts);
    setCustomers(mergedCusts);

    showToast(`Đã lưu đơn hàng ${orderWithTime.id} thành công!`);

    // 2. Google Sheet auto-sync (debounced in background)
    triggerGoogleSheetAutoSync(updatedList);
  };

  const handleSaveBatchOrders = async (updatedBatch: Order[]) => {
    const now = new Date().toISOString();
    const currentList = getLocalCachedOrders();
    for (const ord of updatedBatch) {
      const orderWithTime = { ...ord, updatedAt: now };
      const idx = currentList.findIndex((o) => o.id === orderWithTime.id);
      if (idx >= 0) {
        currentList[idx] = orderWithTime;
      } else {
        currentList.unshift(orderWithTime);
      }
    }
    const savedOrders = await batchReplaceOrders(currentList);
    setOrders(savedOrders);

    const mergedCusts = extractCustomersFromOrders(savedOrders, getLocalCachedCustomers());
    batchReplaceCustomers(mergedCusts);
    setCustomers(mergedCusts);

    showToast(`Đã lưu ${updatedBatch.length} đơn hàng thành công!`);
    triggerGoogleSheetAutoSync(savedOrders);
  };

  const handleDeleteOrder = (orderId: string) => {
    setConfirmDialog({
      title: 'Xác nhận xóa đơn hàng',
      message: `Bạn có chắc chắn muốn xóa đơn hàng ${orderId} không? Đơn hàng sẽ được xóa trên ứng dụng và xóa đồng bộ trên Google Sheet.`,
      onConfirm: async () => {
        const remaining = await deleteOrder(orderId);
        setOrders(remaining);
        showToast(`Đã xóa đơn hàng ${orderId}!`);

        // Trigger Google Sheet auto sync with remaining orders
        triggerGoogleSheetAutoSync(remaining);
      },
    });
  };

  const handleToggleConfirm = async (orderId: string, isConfirmed: boolean) => {
    const updated = await toggleOrderConfirmation(orderId, isConfirmed);
    setOrders(updated);
    showToast(isConfirmed ? `✓ Đã chốt đơn hàng ${orderId}!` : `Đã bỏ chốt đơn hàng ${orderId}!`);
    triggerGoogleSheetAutoSync(updated);
  };

  const handleBatchUpdateStatus = async (batchName: string, status: Order['vatInvoiceStatus']) => {
    const updated = await batchUpdateVatStatus(batchName, status);
    setOrders(updated);
    showToast(`Đã cập nhật trạng thái ${batchName} thành "${status}"!`);
    triggerGoogleSheetAutoSync(updated);
  };

  const handleResetData = () => {
    setConfirmDialog({
      title: 'Xóa toàn bộ dữ liệu (Làm mới)',
      message: 'Bạn có chắc chắn muốn xóa toàn bộ dữ liệu (Đơn hàng, Khách hàng, Hợp đồng) trên App và xóa sạch dữ liệu trên cả 2 sheet Đơn Hàng & Khách Hàng của Google Sheet không? Thao tác này không thể hoàn tác.',
      onConfirm: async () => {
        setOrders([]);
        setCustomers([]);
        setContracts([]);
        await resetToOriginalSeedData();
        await resetToOriginalSeedCustomers();
        await resetToOriginalSeedContracts();
        showToast('Đã xóa dữ liệu trên App và đang đồng bộ xóa sạch cả 2 sheet trên Google Sheet!');
        triggerGoogleSheetAutoSync([], []);
      },
    });
  };

  const handleSaveQuotationAsOrder = async (quote: any) => {
    // 1. Resolve or create Customer
    const existingCust = customers.find(
      (c) => c.name.toLowerCase() === quote.customerName.toLowerCase()
    );
    let customerCode = existingCust?.id;
    if (!customerCode) {
      customerCode = `KH${Date.now().toString().slice(-4)}`;
      const newCustomer: Customer = {
        id: customerCode,
        name: quote.customerName,
        phone: quote.customerPhone,
        address: quote.customerAddress,
        customerType: 'Khách Sỉ',
        customProducts: [],
      };
      await saveCustomer(newCustomer);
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
    const vatRate = quote.vatRate ?? 0.08;

    const newOrders: Order[] = quote.items.map((item: any, idx: number) => {
      const newIdNum = maxIdNum + idx + 1;
      const orderId = `DN${newIdNum}`;
      const qty = Number(item.qty) || 1;
      const price = Number(item.unitPrice) || 0;
      const estTotal = qty * price;
      const vatAmt = Math.round(estTotal * vatRate);
      const withVat = estTotal + vatAmt;
      const deposit = Math.round(withVat * 0.5);

      return {
        id: orderId,
        customerCode,
        customerName: quote.customerName,
        customerType: 'Khách Sỉ',
        productName: item.productName || 'Sản phẩm may',
        material: item.material || 'Vải chuẩn',
        color: item.color || 'Đen',
        size: item.size || '1,2',
        orderQty: qty,
        deliveredQty: 0,
        unitPrice: price,
        estimatedTotal: estTotal,
        actualTotal: 0,
        vatRate,
        vatAmount: vatAmt,
        totalWithVat: withVat,
        deposit,
        remainingDebt: withVat - deposit,
        orderDate,
        startDate: orderDate,
        durationDays: 14,
        deadline: orderDate,
        vatBatch: 'Đợt 1',
        category: (item.productName || '').toLowerCase().includes('quần') ? 'Quần' : 'Áo',
        inputStatus: 'Đang SX',
        autoStatus: 'Đang SX',
        deadlineWarning: 'Đúng hạn',
        notes: item.notes || quote.notes || '',
        year: now.getFullYear(),
        month: now.getMonth() + 1,
        vatInvoiceStatus: 'Chờ xuất gộp',
        fabricSource: 'Vải Xưởng',
      };
    });

    await handleSaveBatchOrders(newOrders);
    showToast(`✓ Đã tạo thành công ${newOrders.length} đơn hàng mới (${newOrders.map((o) => o.id).join(', ')}) từ Báo Giá!`);
  };

  const handleLoadSampleData = async () => {
    const freshOrders = await loadSampleOrders();
    await loadSampleCustomers();
    await loadSampleContracts();
    const freshCustomers = getLocalCachedCustomers();
    const freshContracts = getLocalCachedContracts();
    setOrders(freshOrders);
    setCustomers(freshCustomers);
    setContracts(freshContracts);
    showToast('✓ Đã nạp 6 đơn hàng mẫu (DN1 - DN6) & 3 khách hàng mẫu thử nghiệm!');
    triggerGoogleSheetAutoSync(freshOrders);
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
    await saveCustomer(cust);
    setCustomers(getLocalCachedCustomers());

    // Also keep customerName synchronized on any existing orders belonging to this customerCode
    const currentOrders = getLocalCachedOrders();
    const matchingOrders = currentOrders.filter((o) => o.customerCode === cust.id && o.customerName !== cust.name);
    if (matchingOrders.length > 0) {
      let latestOrders = currentOrders;
      const now = new Date().toISOString();
      for (const ord of matchingOrders) {
        latestOrders = await saveOrder({ ...ord, customerName: cust.name, updatedAt: now });
      }
      setOrders(latestOrders);
      triggerGoogleSheetAutoSync(latestOrders);
    }

    showToast(`Đã lưu khách hàng ${cust.name}!`);
    triggerGoogleSheetAutoSync();
  };

  const handleDeleteCustomer = async (customerId: string) => {
    const remaining = await deleteCustomer(customerId);
    setCustomers(remaining);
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
        setActiveTab={setActiveTab}
        orders={orders}
        customersCount={customers.length}
        contractsCount={contracts.length}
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
          ordersCount={orders.length}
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
              onSelectOrder={handleEditOrder}
              onNavigateToOrders={handleNavigateToOrders}
              onNavigateToTab={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'orders' && (
            <OrdersTableView
              orders={orders}
              onEditOrder={handleEditOrder}
              onDeleteOrder={handleDeleteOrder}
              onToggleConfirm={handleToggleConfirm}
              onPrintOrder={handlePrintOrder}
              onPrintQuotation={handlePrintQuotation}
              onOpenBill={(o) => handleOpenQuickBill(o)}
              onCreateNew={handleOpenCreateModal}
              onOpenCreateContract={handleOpenCreateContract}
              initialFilter={initialTableFilter}
            />
          )}

          {activeTab === 'production' && (
            <ProductionKanbanView
              orders={orders}
              onSaveOrder={handleSaveOrder}
              onEditOrder={handleEditOrder}
              onOpenQuickBill={(o) => handleOpenQuickBill(o)}
              onOpenPartialDelivery={(custName) => {
                setPartialDeliveryCustomer(custName);
                setIsPartialDeliveryOpen(true);
              }}
              onNavigateToTab={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'customers' && (
            <CustomersView
              customers={customers}
              orders={orders}
              onSaveCustomer={handleSaveCustomer}
              onDeleteCustomer={handleDeleteCustomer}
              onNavigateToCustomerOrders={(custName) => handleNavigateToOrders('customerName', custName)}
              onOpenCustomerBill={(custName) => handleOpenQuickBill(undefined, custName)}
              onCreateOrderForCustomer={(cust, prod) => {
                handleOpenCreateModal(cust.id, prod?.name);
              }}
              onOpenCreateContract={handleOpenCreateContract}
            />
          )}

          {activeTab === 'contracts' && (
            <ContractsView
              contracts={contracts}
              orders={orders}
              customers={customers}
              onCreateContract={(custCode, initialOrders) => handleOpenCreateContract(custCode, initialOrders)}
              onEditContract={handleEditContract}
              onDeleteContract={handleDeleteContract}
            />
          )}

          {activeTab === 'vat-batches' && (
            <VatBatchView
              orders={orders}
              onBatchUpdateStatus={handleBatchUpdateStatus}
              onPrintBatch={handlePrintBatch}
            />
          )}

          {activeTab === 'print-docs' && (
            <PrintDocumentsView
              orders={orders}
              selectedOrder={printOrder}
              selectedBatchName={printBatchName}
              initialDocType={printDocType}
              onBackToOrders={() => setActiveTab('orders')}
              onOpenQuotationEditor={(order) => handleOpenQuotation(order)}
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
            onClick={() => setActiveTab('contracts')}
            className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-xl text-[10px] font-medium transition-all ${
              activeTab === 'contracts'
                ? 'text-blue-600 font-bold bg-blue-50/80'
                : 'text-slate-500 hover:text-slate-900 active:scale-95'
            }`}
          >
            <FileText className="w-4 h-4 mb-0.5" />
            <span>Hợp đồng</span>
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
        orderToEdit={orderToEdit}
        existingOrdersCount={orders.length}
        customers={customers}
        orders={orders}
        onSaveCustomerProduct={handleSaveCustomerProduct}
        initialCustomerCode={createOrderCustomerCode}
        initialProductName={createOrderProductName}
        onSyncFromSheet={handleSyncFromSheet}
      />

      {/* Simple Payment Bill Modal */}
      <SimpleBillModal
        isOpen={isBillModalOpen}
        onClose={() => setIsBillModalOpen(false)}
        orders={orders}
        initialSelectedOrder={billOrder}
        customerName={billCustomerName}
      />

      {/* Partial Delivery Modal for Wholesale Multi-item Orders */}
      <PartialDeliveryModal
        isOpen={isPartialDeliveryOpen}
        onClose={() => setIsPartialDeliveryOpen(false)}
        orders={orders}
        onUpdateOrderQty={handleSaveBatchOrders}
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

      {/* Official Legal Contract Modal */}
      <ContractModal
        isOpen={isContractModalOpen}
        onClose={() => setIsContractModalOpen(false)}
        onSaveContract={handleSaveContract}
        contractToEdit={contractToEdit}
        orders={orders}
        customers={customers}
        initialCustomerCode={prefillContractData?.customerName}
        initialSelectedOrders={prefillContractData?.initialOrders}
        initialTemplate={prefillContractData?.initialTemplate}
      />

      {/* Google Sheets Live 2-Way Sync Modal */}
      {isSheetSyncOpen && (
        <GoogleSheetsSyncModal
          isOpen={isSheetSyncOpen}
          onClose={() => setIsSheetSyncOpen(false)}
          orders={orders}
          customers={customers}
          onOrdersUpdated={async (newOrders) => {
            const savedOrders = await batchReplaceOrders(newOrders);
            setOrders(savedOrders);
            const mergedCusts = extractCustomersFromOrders(savedOrders, getLocalCachedCustomers());
            const savedCusts = await batchReplaceCustomers(mergedCusts);
            setCustomers(savedCusts);
          }}
          onCustomersUpdated={async (newCustomers) => {
            const savedCusts = await batchReplaceCustomers(newCustomers);
            setCustomers(savedCusts);
          }}
          onShowToast={showToast}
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
