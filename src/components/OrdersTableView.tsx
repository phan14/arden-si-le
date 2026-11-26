import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Check,
  Edit2,
  Trash2,
  Printer,
  ChevronDown,
  ChevronRight,
  X,
  FileSpreadsheet,
  Receipt,
  LayoutGrid,
  List,
  Eye,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  Layers,
  ArrowRight,
  SlidersHorizontal,
  LayoutList,
  Lock,
  Building2,
  FileText,
  Banknote,
  History,
  Image as ImageIcon,
  Truck,
} from 'lucide-react';
import {
  Customer,
  DeliveryRecord,
  Order,
  OrderFilterOptions,
  PaymentStatus,
  PaymentTransaction,
} from '../types/order';
import { formatVND, formatNumber, formatDateDDMMYYYY, formatDateTimeVN, exportOrdersToExcel } from '../utils/orderCalculations';
import { resolveOrderProductImage } from '../utils/customerProductUtils';
import { PaginationBar, paginateItems } from './PaginationBar';

export const isDeliveredOrder = (order: Order) =>
  order.autoStatus === 'Đã giao' ||
  (order.deliveredQty >= order.orderQty && order.orderQty > 0) ||
  order.inputStatus === 'Hoàn thành';

export const resolveOrderPaymentStatus = (order: Order): PaymentStatus => {
  if (order.paymentStatus) return order.paymentStatus;
  const paid = Number(order.paidAmount ?? order.deposit ?? 0);
  if (paid > 0 && (order.remainingDebt || 0) <= 0) return 'Đã thanh toán đủ';
  if (paid > 0) return 'Thanh toán một phần';
  return 'Chưa thanh toán';
};

interface OrdersTableViewProps {
  orders: Order[];
  customers?: Customer[];
  payments?: PaymentTransaction[];
  deliveries?: DeliveryRecord[];
  canDeleteOrder?: boolean;
  canCancelOrder?: boolean;
  canRecordReturn?: boolean;
  onEditOrder: (order: Order) => void;
  onDeleteOrder: (orderId: string) => void;
  onCancelOrderSafely?: (payload: { orderId: string; reason: string }) => Promise<void>;
  onRecordSalesReturn?: (payload: {
    orderId: string;
    orderItemId?: string;
    returnQty: number;
    reason: string;
  }) => Promise<void>;
  onToggleConfirm: (orderId: string, isConfirmed: boolean) => void;
  onPrintOrder: (order: Order) => void;
  onPrintQuotation: (order: Order) => void;
  onOpenBill: (order: Order) => void;
  onOpenPaymentModal?: (order: Order) => void;
  onOpenPaymentForDelivery?: (delivery: DeliveryRecord) => void;
  onCreateNew: () => void;
  initialFilter?: Partial<OrderFilterOptions>;
}

export const OrdersTableView: React.FC<OrdersTableViewProps> = ({
  orders,
  customers: customerProfiles = [],
  payments = [],
  deliveries = [],
  canDeleteOrder = true,
  canCancelOrder = true,
  canRecordReturn = true,
  onEditOrder,
  onDeleteOrder,
  onCancelOrderSafely,
  onRecordSalesReturn,
  onToggleConfirm,
  onPrintOrder,
  onPrintQuotation,
  onOpenBill,
  onOpenPaymentModal,
  onOpenPaymentForDelivery,
  onCreateNew,
  initialFilter,
}) => {
  // View mode: 'grouped' (grouped by wholesale customer), 'cards', 'table', or 'kanban'
  const [viewMode, setViewMode] = useState<'grouped' | 'cards' | 'table' | 'kanban'>('grouped');

  // Expanded customer accordion groups state (stores customer names that are expanded)
  const [expandedCustomers, setExpandedCustomers] = useState<Set<string>>(() => new Set());

  const toggleExpandCustomer = (custName: string) => {
    setExpandedCustomers((prev) => {
      const next = new Set(prev);
      if (next.has(custName)) {
        next.delete(custName);
      } else {
        next.add(custName);
      }
      return next;
    });
  };

  const expandAllCustomers = () => {
    setExpandedCustomers(new Set(customers));
  };

  const collapseAllCustomers = () => {
    setExpandedCustomers(new Set());
  };

  // Customer detail sub-view mode: 'by-date' (Group by Order Session/Date) or 'flat' (All items)
  const [customerSubViewMode, setCustomerSubViewMode] = useState<'by-date' | 'flat'>('by-date');
  // Per-customer page & page-size state
  const [customerPages, setCustomerPages] = useState<Record<string, number>>({});
  const [customerPageSizes, setCustomerPageSizes] = useState<Record<string, number>>({});

  // Mobile filters collapsible toggle
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Centered order detail modal state
  const [selectedDrawerOrder, setSelectedDrawerOrder] = useState<Order | null>(null);
  // Sales return & Safe cancel modal states
  const [returnTargetOrder, setReturnTargetOrder] = useState<Order | null>(null);
  const [returnItemId, setReturnItemId] = useState<string>('');
  const [returnQty, setReturnQty] = useState<number>(1);
  const [returnReason, setReturnReason] = useState<string>('');
  const [returnError, setReturnError] = useState<string | null>(null);
  const [isSubmittingReturn, setIsSubmittingReturn] = useState(false);

  const [cancelTargetOrder, setCancelTargetOrder] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isSubmittingCancel, setIsSubmittingCancel] = useState(false);

  useEffect(() => {
    if (!selectedDrawerOrder) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedDrawerOrder(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedDrawerOrder]);

  // Pagination state (10, 20, 50, 100)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(20);
  const [groupedPage, setGroupedPage] = useState(1);
  const [groupedPageSize, setGroupedPageSize] = useState<number>(10);
  const [kanbanInProdPage, setKanbanInProdPage] = useState(1);
  const [kanbanInProdPageSize, setKanbanInProdPageSize] = useState<number>(10);
  const [kanbanDeliveredPage, setKanbanDeliveredPage] = useState(1);
  const [kanbanDeliveredPageSize, setKanbanDeliveredPageSize] = useState<number>(10);

  const [filters, setFilters] = useState<OrderFilterOptions>({
    searchQuery: initialFilter?.searchQuery || '',
    customerName: initialFilter?.customerName || 'all',
    customerType: initialFilter?.customerType || 'all',
    status: initialFilter?.status || 'all',
    paymentStatus: initialFilter?.paymentStatus || 'all',
    deadlineWarning: initialFilter?.deadlineWarning || 'all',
    vatBatch: initialFilter?.vatBatch || 'all',
    category: initialFilter?.category || 'all',
    month: initialFilter?.month || 'all',
    year: initialFilter?.year || 'all',
    vatInvoiceStatus: initialFilter?.vatInvoiceStatus || 'all',
    sortOrder: initialFilter?.sortOrder || 'desc',
  });

  // Reset page when search/filter criteria change (preserving pageSize and sortOrder continuity via clamping)
  useEffect(() => {
    setCurrentPage(1);
    setGroupedPage(1);
    setKanbanInProdPage(1);
    setKanbanDeliveredPage(1);
  }, [
    filters.searchQuery,
    filters.customerName,
    filters.customerType,
    filters.status,
    filters.paymentStatus,
    filters.deadlineWarning,
    filters.vatBatch,
    filters.category,
    filters.month,
    filters.year,
    filters.vatInvoiceStatus,
  ]);

  // Distinct lists
  const customers = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      if (o.customerName) set.add(o.customerName);
    });
    return Array.from(set).sort();
  }, [orders]);

  const vatBatches = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      if (o.vatBatch) set.add(o.vatBatch);
    });
    return Array.from(set).sort((a, b) => {
      const numA = parseInt(a.replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(b.replace(/\D/g, ''), 10) || 0;
      return numA - numB;
    });
  }, [orders]);

  const months = useMemo(() => {
    const set = new Set<number>();
    orders.forEach((o) => {
      if (o.month) set.add(o.month);
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [orders]);

  // Filtered orders
  const filteredOrders = useMemo(() => {
    const list = orders.filter((o) => {
      const query = filters.searchQuery.toLowerCase().trim();
      const isOrderIdSearch = query.length >= 2 && o.id.toLowerCase().includes(query);

      if (filters.searchQuery) {
        const matchId = o.id.toLowerCase().includes(query);
        const matchCustomer = o.customerName.toLowerCase().includes(query);
        const matchProduct = o.productName.toLowerCase().includes(query);
        const matchMaterial = (o.material || '').toLowerCase().includes(query);
        const matchColor = (o.color || '').toLowerCase().includes(query);
        const matchNotes = (o.notes || '').toLowerCase().includes(query);
        if (!matchId && !matchCustomer && !matchProduct && !matchMaterial && !matchColor && !matchNotes) {
          return false;
        }
      }

      // If user is searching specifically by order ID (e.g. "DN56"), bypass status/batch filters so it is NEVER hidden!
      if (!isOrderIdSearch) {
        if (filters.customerName !== 'all' && o.customerName !== filters.customerName) return false;
        if (filters.customerType && filters.customerType !== 'all') {
          const actualType = o.customerType || (o.customerName.toLowerCase().includes('khách lẻ') ? 'Khách Lẻ' : 'Khách Sỉ');
          if (actualType !== filters.customerType) return false;
        }
        if (filters.status !== 'all' && o.autoStatus !== filters.status) return false;
        if (filters.paymentStatus && filters.paymentStatus !== 'all' && resolveOrderPaymentStatus(o) !== filters.paymentStatus) return false;
        if (filters.deadlineWarning !== 'all' && o.deadlineWarning !== filters.deadlineWarning) return false;
        if (filters.vatBatch !== 'all' && o.vatBatch !== filters.vatBatch) return false;
        if (filters.category !== 'all' && o.category !== filters.category) return false;
        if (filters.month !== 'all' && String(o.month) !== filters.month) return false;
        if (filters.vatInvoiceStatus !== 'all' && o.vatInvoiceStatus !== filters.vatInvoiceStatus) return false;
      }

      return true;
    });

    // Sort by numerical ID (descending for newest first by default, ascending for DN1 first)
    return list.sort((a, b) => {
      const numA = parseInt(a.id.replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(b.id.replace(/\D/g, ''), 10) || 0;
      if (filters.sortOrder === 'asc') {
        if (numA !== numB) return numA - numB;
        return (a.orderDate || '').localeCompare(b.orderDate || '');
      } else {
        if (numA !== numB) return numB - numA;
        return (b.orderDate || '').localeCompare(a.orderDate || '');
      }
    });
  }, [orders, filters]);

  // Pagination calculation (safe clamped slice)
  const {
    pagedItems: paginatedOrders,
    totalItems,
    validPage: validCurrentPage,
  } = useMemo(
    () => paginateItems(filteredOrders, currentPage, pageSize),
    [filteredOrders, currentPage, pageSize]
  );

  // Customer groups built only from filteredOrders so grouped pagination is exact
  const groupedCustomerEntries = useMemo(() => {
    const map = new Map<string, Order[]>();
    filteredOrders.forEach((o) => {
      const key = o.customerName || 'Khách lẻ';
      const arr = map.get(key) || [];
      arr.push(o);
      map.set(key, arr);
    });
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0], 'vi'));
  }, [filteredOrders]);

  const {
    pagedItems: paginatedCustomerGroups,
    totalItems: totalGroupedCustomers,
    validPage: validGroupedPage,
  } = useMemo(
    () => paginateItems(groupedCustomerEntries, groupedPage, groupedPageSize),
    [groupedCustomerEntries, groupedPage, groupedPageSize]
  );

  const kanbanInProdList = useMemo(
    () => filteredOrders.filter((o) => o.autoStatus === 'Đang SX'),
    [filteredOrders]
  );
  const kanbanDeliveredList = useMemo(
    () => filteredOrders.filter((o) => o.autoStatus === 'Đã giao'),
    [filteredOrders]
  );
  const kanbanInProdSlice = useMemo(
    () => paginateItems(kanbanInProdList, kanbanInProdPage, kanbanInProdPageSize),
    [kanbanInProdList, kanbanInProdPage, kanbanInProdPageSize]
  );
  const kanbanDeliveredSlice = useMemo(
    () => paginateItems(kanbanDeliveredList, kanbanDeliveredPage, kanbanDeliveredPageSize),
    [kanbanDeliveredList, kanbanDeliveredPage, kanbanDeliveredPageSize]
  );

  // Aggregate sums for filtered results
  const summary = useMemo(() => {
    return filteredOrders.reduce(
      (acc, o) => {
        if (o.inputStatus === 'Đã hủy') return acc;
        acc.orderQty += Number(o.orderQty) || 0;
        acc.deliveredQty += Number(o.deliveredQty) || 0;
        acc.estimatedTotal += Number(o.estimatedTotal) || 0;
        acc.estimatedTotalWithVat += Number(o.estimatedTotalWithVat ?? o.totalWithVat) || 0;
        acc.actualTotal += Number(o.actualTotal) || 0;
        acc.vatAmount += Number(o.vatAmount) || 0;
        acc.totalWithVat += Number(o.totalWithVat) || 0;
        acc.deposit += Number(o.paidAmount ?? o.deposit) || 0;
        acc.remainingDebt += Number(o.remainingDebt) || 0;
        acc.advanceAmount += Number(o.advanceAmount) || 0;
        return acc;
      },
      {
        orderQty: 0,
        deliveredQty: 0,
        estimatedTotal: 0,
        estimatedTotalWithVat: 0,
        actualTotal: 0,
        vatAmount: 0,
        totalWithVat: 0,
        deposit: 0,
        remainingDebt: 0,
        advanceAmount: 0,
      }
    );
  }, [filteredOrders]);

  const resetFilters = () => {
    setFilters({
      searchQuery: '',
      customerName: 'all',
      customerType: 'all',
      status: 'all',
      paymentStatus: 'all',
      deadlineWarning: 'all',
      vatBatch: 'all',
      category: 'all',
      month: 'all',
      year: 'all',
      vatInvoiceStatus: 'all',
      sortOrder: 'desc',
    });
  };

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.searchQuery) count++;
    if (filters.customerName !== 'all') count++;
    if (filters.customerType && filters.customerType !== 'all') count++;
    if (filters.status !== 'all') count++;
    if (filters.paymentStatus && filters.paymentStatus !== 'all') count++;
    if (filters.deadlineWarning !== 'all') count++;
    if (filters.vatBatch !== 'all') count++;
    if (filters.category !== 'all') count++;
    if (filters.month !== 'all') count++;
    if (filters.vatInvoiceStatus !== 'all') count++;
    if (filters.sortOrder && filters.sortOrder !== 'desc') count++;
    return count;
  }, [filters]);

  const hasActiveFilters = activeFilterCount > 0;

  // Material badge style helper
  const getMaterialBadgeStyle = (mat: string) => {
    const m = (mat || '').trim().toUpperCase();
    if (m.includes('JEAN')) return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    if (m.includes('KATE')) return 'bg-blue-50 text-blue-700 border-blue-200';
    if (m.includes('OXY')) return 'bg-amber-50 text-amber-800 border-amber-200';
    if (m.includes('TÂY')) return 'bg-slate-100 text-slate-700 border-slate-300';
    if (m.includes('KAKI')) return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    if (m.includes('LINEN')) return 'bg-violet-50 text-violet-700 border-violet-200';
    return 'bg-slate-50 text-slate-700 border-slate-200';
  };

  // Reusable pagination footer
  const renderPaginationFooter = () => (
    <PaginationBar
      totalItems={totalItems}
      currentPage={validCurrentPage}
      pageSize={pageSize}
      onPageChange={setCurrentPage}
      onPageSizeChange={(size) => {
        setPageSize(size);
        setCurrentPage(1);
      }}
      itemLabel="đơn hàng"
    />
  );

  return (
    <div className="p-3 sm:p-4 md:p-6 space-y-3 sm:space-y-4 max-w-[1700px] mx-auto">
      {/* Search & Filter Toolbar */}
      <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3">
          {/* Search Bar */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={filters.searchQuery}
              onChange={(e) => setFilters((f) => ({ ...f, searchQuery: e.target.value }))}
              placeholder="Tìm theo Mã đơn (DN...), Tên SP, Khách, Chất liệu..."
              className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white text-slate-900 placeholder:text-slate-400"
            />
            {filters.searchQuery && (
              <button
                onClick={() => setFilters((f) => ({ ...f, searchQuery: '' }))}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* View Mode Switcher, Mobile Filter Button & Quick Counts */}
          <div className="flex items-center justify-between sm:justify-end gap-2 text-xs flex-wrap">
            {/* Mobile Filter Toggle Button */}
            <button
              onClick={() => setShowMobileFilters(!showMobileFilters)}
              className={`md:hidden flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                showMobileFilters || activeFilterCount > 0
                  ? 'bg-blue-50 text-blue-700 border-blue-300'
                  : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Bộ lọc</span>
              {activeFilterCount > 0 && (
                <span className="bg-blue-600 text-white rounded-full text-[10px] w-4 h-4 flex items-center justify-center font-bold">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {/* View Mode Switch: Grouped Wholesale vs Cards vs Table vs Kanban */}
            <div className="flex items-center bg-slate-100 p-1 rounded-lg border border-slate-200">
              <button
                onClick={() => setViewMode('grouped')}
                title="Gộp đơn theo Khách Hàng (Sỉ & Lẻ)"
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-bold transition-colors ${
                  viewMode === 'grouped' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Gộp theo Khách</span>
              </button>
              <button
                onClick={() => setViewMode('cards')}
                title="Chế độ thẻ (tối ưu cho điện thoại & tablet)"
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
                  viewMode === 'cards' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">Dạng thẻ</span>
              </button>
              <button
                onClick={() => setViewMode('table')}
                title="Chế độ bảng tính chi tiết 22 cột"
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
                  viewMode === 'table' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">Bảng tính</span>
              </button>
              <button
                onClick={() => setViewMode('kanban')}
                title="Chế độ quy trình sản xuất Kanban"
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
                  viewMode === 'kanban' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Kanban</span>
              </button>
            </div>

            {hasActiveFilters && (
              <button
                onClick={resetFilters}
                className="px-2 py-1 text-xs text-rose-600 hover:bg-rose-50 rounded-md font-medium transition-colors"
              >
                Xóa lọc
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                exportOrdersToExcel(
                  filteredOrders,
                  `ARDEN_DonHang_${new Date().toISOString().slice(0, 10)}.xlsx`
                )
              }
              title="Xuất file Excel đúng với dữ liệu đang lọc trên màn hình"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Xuất Excel ({filteredOrders.length})</span>
            </button>
          </div>
        </div>

        {/* Multi-Filter Selects: Collapsible on mobile, grid on md+ */}
        <div className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-9 gap-2 text-xs pt-1 ${showMobileFilters ? 'block' : 'hidden md:grid'}`}>
          {/* Customer filter */}
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Khách hàng</label>
            <div className="relative">
              <select
                value={filters.customerName}
                onChange={(e) => setFilters((f) => ({ ...f, customerName: e.target.value }))}
                className="w-full appearance-none bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 pr-7 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="all">Tất cả khách hàng</option>
                {customers.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>
          </div>

          {/* Customer Type filter */}
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Phân loại Khách</label>
            <div className="relative">
              <select
                value={filters.customerType || 'all'}
                onChange={(e) => setFilters((f) => ({ ...f, customerType: e.target.value }))}
                className="w-full appearance-none bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 pr-7 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="all">Tất cả (Sỉ & Lẻ)</option>
                <option value="Khách Sỉ">🏢 Khách Sỉ</option>
                <option value="Khách Lẻ">👤 Khách Lẻ</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>
          </div>

          {/* Status filter */}
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Giao hàng</label>
            <div className="relative">
              <select
                value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
                className="w-full appearance-none bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 pr-7 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="all">Tất cả giao hàng</option>
                <option value="Đang SX">Đang SX</option>
                <option value="Đã giao">Đã giao</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>
          </div>

          {/* Payment Status filter */}
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Thanh toán</label>
            <div className="relative">
              <select
                value={filters.paymentStatus || 'all'}
                onChange={(e) => setFilters((f) => ({ ...f, paymentStatus: e.target.value }))}
                className="w-full appearance-none bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 pr-7 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="all">Tất cả thanh toán</option>
                <option value="Chưa thanh toán">Chưa thanh toán</option>
                <option value="Thanh toán một phần">Thanh toán một phần</option>
                <option value="Đã thanh toán đủ">Đã thanh toán đủ</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>
          </div>

          {/* Deadline Warning filter */}
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Cảnh báo hạn</label>
            <div className="relative">
              <select
                value={filters.deadlineWarning}
                onChange={(e) => setFilters((f) => ({ ...f, deadlineWarning: e.target.value }))}
                className="w-full appearance-none bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 pr-7 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="all">Tất cả cảnh báo</option>
                <option value="Đã giao">Đã giao</option>
                <option value="Đúng hạn">Đúng hạn</option>
                <option value="Sắp tới hạn">Sắp tới hạn</option>
                <option value="Trễ hạn">Trễ hạn</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>
          </div>

          {/* VAT Batch filter */}
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Đợt xuất gộp VAT</label>
            <div className="relative">
              <select
                value={filters.vatBatch}
                onChange={(e) => setFilters((f) => ({ ...f, vatBatch: e.target.value }))}
                className="w-full appearance-none bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 pr-7 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="all">Tất cả đợt</option>
                {vatBatches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>
          </div>

          {/* Month filter */}
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Tháng đặt hàng</label>
            <div className="relative">
              <select
                value={filters.month}
                onChange={(e) => setFilters((f) => ({ ...f, month: e.target.value }))}
                className="w-full appearance-none bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 pr-7 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="all">Tất cả tháng</option>
                {months.map((m) => (
                  <option key={m} value={String(m)}>
                    Tháng {m}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>
          </div>

          {/* VAT invoice status filter */}
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Trạng thái HĐ VAT</label>
            <div className="relative">
              <select
                value={filters.vatInvoiceStatus}
                onChange={(e) => setFilters((f) => ({ ...f, vatInvoiceStatus: e.target.value }))}
                className="w-full appearance-none bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 pr-7 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="all">Tất cả trạng thái HĐ</option>
                <option value="Chờ xuất gộp">Chờ xuất gộp</option>
                <option value="Đã xuất gộp">Đã xuất gộp</option>
                <option value="Chưa xuất">Chưa xuất</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>
          </div>

          {/* Sort Order filter */}
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Thứ tự Mã đơn</label>
            <div className="relative">
              <select
                value={filters.sortOrder || 'desc'}
                onChange={(e) => setFilters((f) => ({ ...f, sortOrder: e.target.value as 'desc' | 'asc' }))}
                className="w-full appearance-none bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1.5 text-xs text-blue-900 font-semibold pr-7 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="desc">⬇ Mới nhất (DN65 → DN1)</option>
                <option value="asc">⬆ Cũ nhất (DN1 → DN65)</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-blue-600 pointer-events-none" />
            </div>
          </div>
        </div>
      </div>

      {/* MODE 0: GROUPED BY WHOLESALE CUSTOMER (ULTRA-COMPACT COLLAPSIBLE ACCORDION) */}
      {viewMode === 'grouped' && (
        <div className="space-y-3">
          {/* Top Control Bar for Grouped Wholesale View */}
          <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wide text-[11px]">
                <Building2 className="w-4 h-4 text-blue-600" />
                <span>Danh Sách Khách Hàng (Sỉ & Lẻ) — {totalGroupedCustomers} đối tác</span>
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-slate-600 font-medium">
                Tổng cộng: <strong className="font-mono text-slate-900">{filteredOrders.length}</strong> mẫu SP
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-slate-600 font-medium">
                Tổng công nợ: <strong className="font-mono text-rose-600">{formatVND(summary.remainingDebt)}</strong>
              </span>
            </div>

            {/* Master Expand / Collapse All Controls */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={expandAllCustomers}
                className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-bold transition-colors flex items-center gap-1 cursor-pointer"
                title="Mở rộng bảng chi tiết tất cả các khách sỉ"
              >
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Mở rộng tất cả</span>
              </button>
              <button
                type="button"
                onClick={collapseAllCustomers}
                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg text-[11px] font-bold transition-colors flex items-center gap-1 cursor-pointer"
                title="Thu gọn tất cả về dạng 1 dòng siêu ngăn nắp"
              >
                <ChevronRight className="w-3.5 h-3.5" />
                <span>Thu gọn tất cả</span>
              </button>
            </div>
          </div>

          {/* Collapsible Customer Accordion List */}
          {paginatedCustomerGroups.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400 text-xs">
              Không tìm thấy khách hàng nào phù hợp với bộ lọc hiện tại.
            </div>
          ) : (
            paginatedCustomerGroups.map(([custName, custOrders]) => {

              const isExpanded = expandedCustomers.has(custName);
              const totalQty = custOrders.reduce((sum, o) => sum + (o.orderQty || 0), 0);
              const totalDelivered = custOrders.reduce((sum, o) => sum + (o.deliveredQty || 0), 0);
              const totalValue = custOrders.reduce((sum, o) => sum + (o.estimatedTotalWithVat ?? o.totalWithVat ?? 0), 0);
              const totalDebt = custOrders.reduce((sum, o) => sum + (o.remainingDebt || 0), 0);
              const custCode = custOrders[0]?.customerCode || 'KH';
              const custType = custOrders[0]?.customerType === 'Khách Lẻ' ? 'Khách Lẻ' : 'Khách Sỉ';
              const progressPercent = totalQty > 0 ? Math.round((totalDelivered / totalQty) * 100) : 0;

              return (
                <div
                  key={custName}
                  className={`bg-white rounded-xl border transition-all overflow-hidden ${
                    isExpanded
                      ? 'border-blue-300 shadow-md ring-1 ring-blue-500/20'
                      : 'border-slate-200 hover:border-blue-300 shadow-2xs'
                  }`}
                >
                  {/* Compact Header Summary Row (Single Line ~48px) */}
                  <div
                    onClick={() => toggleExpandCustomer(custName)}
                    className={`px-3.5 py-2.5 cursor-pointer flex flex-wrap items-center justify-between gap-3 select-none transition-colors ${
                      isExpanded
                        ? 'bg-slate-900 text-white'
                        : 'bg-gradient-to-r from-slate-50 via-white to-blue-50/40 hover:bg-blue-50/60 text-slate-900'
                    }`}
                  >
                    {/* Left: Collapse Icon, Code, Name, Item Count */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`p-1 rounded-md transition-transform duration-200 ${
                          isExpanded ? 'bg-white/20 text-white rotate-90' : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        <ChevronRight className="w-4 h-4" />
                      </div>

                      <span className={`font-mono text-xs font-bold px-2 py-0.5 rounded-md ${
                        isExpanded ? 'bg-blue-600 text-white' : 'bg-blue-100 text-blue-800'
                      }`}>
                        {custCode}
                      </span>

                      <h3 className={`text-xs sm:text-sm font-bold truncate ${isExpanded ? 'text-white' : 'text-slate-900'}`}>
                        {custName}
                      </h3>

                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold border ${
                        custType === 'Khách Lẻ'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                      }`}>
                        {custType}
                      </span>

                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold border ${
                        isExpanded
                          ? 'bg-blue-500/30 text-blue-200 border-blue-400/30'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}>
                        {custOrders.length} mẫu SP
                      </span>
                    </div>

                    {/* Middle: Progress Bar */}
                    <div className="hidden md:flex items-center gap-2 text-xs">
                      <div className="w-24 bg-slate-200 h-1.5 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all ${progressPercent >= 100 ? 'bg-emerald-500' : 'bg-blue-600'}`}
                          style={{ width: `${Math.min(100, progressPercent)}%` }}
                        />
                      </div>
                      <span className={`text-[11px] font-mono font-medium ${isExpanded ? 'text-blue-200' : 'text-slate-600'}`}>
                        {formatNumber(totalDelivered)}/{formatNumber(totalQty)} cái ({progressPercent}%)
                      </span>
                    </div>

                    {/* Right: Totals & Quick Action Buttons */}
                    <div className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
                      <div className="text-right font-mono text-xs">
                        <strong className={`block text-xs font-bold ${isExpanded ? 'text-white' : 'text-slate-900'}`}>
                          {formatVND(totalValue)}
                        </strong>
                        {totalDebt > 0 && (
                          <span className={`text-[10px] block font-semibold ${isExpanded ? 'text-rose-300' : 'text-rose-600'}`}>
                            Nợ: {formatVND(totalDebt)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {totalDebt > 0 && onOpenPaymentModal && (
                          <button
                            type="button"
                            onClick={() => onOpenPaymentModal(custOrders.find((o) => o.remainingDebt > 0) || custOrders[0])}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold transition-all shadow-2xs flex items-center gap-1 cursor-pointer"
                            title="Xác nhận thu tiền / thu nợ"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span className="hidden xs:inline">Thu tiền</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenBill(custOrders[0])}
                          className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-bold transition-all shadow-2xs flex items-center gap-1 cursor-pointer"
                          title="Xuất bill gộp cho khách hàng này"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span className="hidden xs:inline">Bill Gộp</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Product Lines Sub-table */}
                  {isExpanded && (
                    <div className="border-t border-slate-200 bg-white animate-in fade-in duration-150">
                      {/* Sub-toolbar: Date Session Grouping Toggle & Sub-Pagination */}
                      <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-semibold text-slate-500">Chế độ xem mẫu:</span>
                          <div className="flex items-center bg-slate-200/70 p-0.5 rounded-lg text-[11px]">
                            <button
                              type="button"
                              onClick={() => setCustomerSubViewMode('by-date')}
                              className={`px-2 py-0.5 rounded-md font-bold transition-all cursor-pointer ${
                                customerSubViewMode === 'by-date'
                                  ? 'bg-blue-600 text-white shadow-2xs'
                                  : 'text-slate-700 hover:text-slate-900'
                              }`}
                            >
                              <Calendar className="w-3 h-3 inline mr-1" />
                              <span>Phân theo Ngày / Lần Đặt</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setCustomerSubViewMode('flat')}
                              className={`px-2 py-0.5 rounded-md font-bold transition-all cursor-pointer ${
                                customerSubViewMode === 'flat'
                                  ? 'bg-blue-600 text-white shadow-2xs'
                                  : 'text-slate-700 hover:text-slate-900'
                              }`}
                            >
                              <List className="w-3 h-3 inline mr-1" />
                              <span>Tất cả mẫu ({custOrders.length})</span>
                            </button>
                          </div>
                        </div>

                        {/* Customer-level Sub-pagination summary if > 10 orders */}
                        {custOrders.length > 10 && (() => {
                          const subSize = customerPageSizes[custName] || 10;
                          const subSlice = paginateItems(custOrders, customerPages[custName] || 1, subSize);
                          return (
                            <div className="text-[11px] font-mono text-slate-500">
                              Đang xem {subSlice.startItem}–{subSlice.endItem} / {custOrders.length} mẫu
                            </div>
                          );
                        })()}
                      </div>

                      {/* Render Order Table or Date-Grouped Sub-tables */}
                      <div className="overflow-x-auto">
                        {(() => {
                          const subSize = customerPageSizes[custName] || 10;
                          const { pagedItems: subPageOrders, validPage: validSubPage } = paginateItems(
                            custOrders,
                            customerPages[custName] || 1,
                            subSize
                          );

                          // Helper to render a table row for an order
                          const renderRow = (o: Order) => {
                            const thumb = resolveOrderProductImage(o, customerProfiles);
                            const pStatus = resolveOrderPaymentStatus(o);
                            return (
                              <tr
                                key={o.id}
                                className="hover:bg-blue-50/50 transition-colors cursor-pointer"
                                onClick={() => setSelectedDrawerOrder(o)}
                              >
                                <td
                                  className="py-2 px-3 text-center cursor-pointer"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleConfirm(o.id, !o.isConfirmed);
                                  }}
                                >
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onToggleConfirm(o.id, !o.isConfirmed);
                                    }}
                                    className={`w-4 h-4 mx-auto rounded flex items-center justify-center transition-all border cursor-pointer ${
                                      o.isConfirmed
                                        ? 'bg-blue-600 border-blue-600 text-white shadow-2xs'
                                        : 'border-slate-300 hover:border-blue-500 bg-white'
                                    }`}
                                  >
                                    {o.isConfirmed && <Check className="w-3 h-3 stroke-[3]" />}
                                  </button>
                                </td>
                                <td className="py-2 px-3 font-mono font-bold text-blue-700 whitespace-nowrap">
                                  {o.id}
                                </td>
                                <td className="py-2 px-3 font-bold text-slate-900 whitespace-nowrap">
                                  <div className="flex items-center gap-2">
                                    {thumb ? (
                                      <img
                                        src={thumb}
                                        alt={o.productName}
                                        className="w-8 h-8 rounded object-cover border border-slate-200 shrink-0"
                                      />
                                    ) : (
                                      <div className="w-8 h-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-300 shrink-0">
                                        <ImageIcon className="w-3.5 h-3.5" />
                                      </div>
                                    )}
                                      <div>
                                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                          <span>{o.productName}</span>
                                          {Array.isArray(o.items) && o.items.length > 1 && (
                                            <span className="px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 text-[10px] font-bold">
                                              {o.items.length} mặt hàng
                                            </span>
                                          )}
                                        </div>
                                        {o.productCode && (
                                          <span className="text-[10px] font-mono text-slate-500">{o.productCode}</span>
                                        )}
                                      </div>
                                  </div>
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap text-slate-600">
                                  <span className="font-semibold text-slate-800">{o.material || 'Vải'}</span> · {o.color || 'Đen'} · Sz {o.size || '1,2'}
                                  {o.fabricSource === 'Vải Khách' ? (
                                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[10px] border border-amber-300">
                                      🧵 Vải Khách
                                    </span>
                                  ) : (
                                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium text-[10px] border border-slate-200">
                                      ✂️ Vải Xưởng
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-semibold whitespace-nowrap">
                                  {formatNumber(o.orderQty)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                                  {formatNumber(o.deliveredQty)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono whitespace-nowrap">
                                  {formatVND(o.unitPrice)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono whitespace-nowrap">
                                  <div className="font-bold text-slate-900">
                                    {formatVND(o.deliveredQty > 0 ? o.totalWithVat : (o.estimatedTotalWithVat ?? o.totalWithVat))}
                                  </div>
                                  {o.deliveredQty === 0 && (
                                    <div className="text-[10px] text-slate-500 font-sans">Đặt (chưa giao · nợ 0đ)</div>
                                  )}
                                  <div className={`text-[10px] font-sans font-semibold ${
                                    pStatus === 'Đã thanh toán đủ'
                                      ? 'text-emerald-700'
                                      : pStatus === 'Thanh toán một phần'
                                      ? 'text-amber-700'
                                      : (o.remainingDebt || 0) > 0
                                      ? 'text-rose-600'
                                      : 'text-slate-500'
                                  }`}>
                                    {pStatus === 'Đã thanh toán đủ'
                                      ? 'Đã thu đủ'
                                      : (o.advanceAmount || 0) > 0
                                      ? `Cọc trước: ${formatVND(o.advanceAmount)}`
                                      : (o.remainingDebt || 0) > 0
                                      ? `Nợ thực giao: ${formatVND(o.remainingDebt)}`
                                      : 'Chưa phát sinh nợ'}
                                  </div>
                                </td>
                                <td className="py-2 px-3 text-center font-mono text-[11px] whitespace-nowrap">
                                  {o.deadline}
                                </td>
                                <td className="py-2 px-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                  <div className="flex items-center justify-center gap-1">
                                    {o.remainingDebt > 0 && onOpenPaymentModal && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenPaymentModal(o)}
                                        className="p-1 text-emerald-600 hover:bg-emerald-50 rounded"
                                        title="Thu tiền đơn hàng"
                                      >
                                        <Banknote className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => onEditOrder(o)}
                                      className="p-1 text-blue-600 hover:bg-blue-50 rounded"
                                      title="Sửa"
                                    >
                                      <Edit2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onPrintOrder(o)}
                                      className="p-1 text-slate-600 hover:bg-slate-100 rounded"
                                      title="In phiếu"
                                    >
                                      <Printer className="w-3.5 h-3.5" />
                                    </button>
                                    {isDeliveredOrder(o) || !canDeleteOrder ? (
                                      <span
                                        className="p-1 text-slate-300 cursor-not-allowed"
                                        title={!canDeleteOrder ? 'Chỉ Quản lý/Admin được xóa' : 'Đã giao - Không thể xóa'}
                                      >
                                        <Lock className="w-3.5 h-3.5" />
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => onDeleteOrder(o.id)}
                                        className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                                        title="Xóa"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          };

                          if (customerSubViewMode === 'by-date') {
                            // Group orders by orderDate / startDate
                            const dateGroups: Record<string, Order[]> = {};
                            subPageOrders.forEach((o) => {
                              const d = o.orderDate || o.startDate || 'Chưa phân ngày';
                              if (!dateGroups[d]) dateGroups[d] = [];
                              dateGroups[d].push(o);
                            });

                            return (
                              <table className="w-full text-left text-xs border-collapse">
                                <thead className="bg-slate-100 text-slate-700 font-bold text-[11px] uppercase border-b border-slate-200">
                                  <tr>
                                    <th className="py-2 px-3 w-10 text-center">Chốt</th>
                                    <th className="py-2 px-3 whitespace-nowrap">Mã Đơn</th>
                                    <th className="py-2 px-3 whitespace-nowrap">Tên Mẫu Sản Phẩm</th>
                                    <th className="py-2 px-3 whitespace-nowrap">Quy Cách (Vải/Màu/Size)</th>
                                    <th className="py-2 px-3 text-right whitespace-nowrap">SL Đặt</th>
                                    <th className="py-2 px-3 text-right whitespace-nowrap">SL Giao</th>
                                    <th className="py-2 px-3 text-right whitespace-nowrap">Đơn Giá</th>
                                    <th className="py-2 px-3 text-right whitespace-nowrap">Thành Tiền (+VAT)</th>
                                    <th className="py-2 px-3 text-center whitespace-nowrap">Hạn Giao</th>
                                    <th className="py-2 px-3 text-center whitespace-nowrap">Thao Tác</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200 font-normal">
                                  {Object.entries(dateGroups).map(([dateStr, items]) => {
                                    const groupQty = items.reduce((s, i) => s + (i.orderQty || 0), 0);
                                    const groupDelivered = items.reduce((s, i) => s + (i.deliveredQty || 0), 0);
                                    const groupVal = items.reduce((s, i) => s + (i.totalWithVat || i.estimatedTotal || 0), 0);

                                    return (
                                      <React.Fragment key={dateStr}>
                                        {/* Date Session Banner Header */}
                                        <tr className="bg-blue-50/90 border-t-2 border-b border-blue-200 text-blue-900 font-bold">
                                          <td colSpan={10} className="py-2 px-3.5">
                                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                              <div className="flex items-center gap-2">
                                                <Calendar className="w-3.5 h-3.5 text-blue-700" />
                                                <span className="uppercase tracking-wide font-extrabold text-[11px]">
                                                  ĐỢT ĐẶT HÀNG NGÀY {formatDateDDMMYYYY(dateStr)}
                                                </span>
                                                <span className="bg-blue-600 text-white font-mono px-2 py-0.5 rounded-full text-[10px]">
                                                  {items.length} mẫu SP
                                                </span>
                                              </div>
                                              <div className="flex items-center gap-3 font-mono text-[11px] font-semibold text-blue-900">
                                                <span>Giao: <strong>{formatNumber(groupDelivered)}/{formatNumber(groupQty)}</strong> cái</span>
                                                <span>·</span>
                                                <span>Giá trị đợt: <strong className="text-blue-700">{formatVND(groupVal)}</strong></span>
                                              </div>
                                            </div>
                                          </td>
                                        </tr>
                                        {items.map(renderRow)}
                                      </React.Fragment>
                                    );
                                  })}
                                </tbody>
                              </table>
                            );
                          }

                          // Flat View
                          return (
                            <table className="w-full text-left text-xs border-collapse">
                              <thead className="bg-slate-100 text-slate-700 font-bold text-[11px] uppercase border-b border-slate-200">
                                <tr>
                                  <th className="py-2 px-3 w-10 text-center">Chốt</th>
                                  <th className="py-2 px-3 whitespace-nowrap">Mã Đơn</th>
                                  <th className="py-2 px-3 whitespace-nowrap">Tên Mẫu Sản Phẩm</th>
                                  <th className="py-2 px-3 whitespace-nowrap">Quy Cách (Vải/Màu/Size)</th>
                                  <th className="py-2 px-3 text-right whitespace-nowrap">SL Đặt</th>
                                  <th className="py-2 px-3 text-right whitespace-nowrap">SL Giao</th>
                                  <th className="py-2 px-3 text-right whitespace-nowrap">Đơn Giá</th>
                                  <th className="py-2 px-3 text-right whitespace-nowrap">Thành Tiền (+VAT)</th>
                                  <th className="py-2 px-3 text-center whitespace-nowrap">Hạn Giao</th>
                                  <th className="py-2 px-3 text-center whitespace-nowrap">Thao Tác</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200 font-normal">
                                {subPageOrders.map(renderRow)}
                              </tbody>
                            </table>
                          );
                        })()}
                      </div>
                      {custOrders.length > 10 && (
                        <PaginationBar
                          compact
                          totalItems={custOrders.length}
                          currentPage={customerPages[custName] || 1}
                          pageSize={customerPageSizes[custName] || 10}
                          onPageChange={(page) =>
                            setCustomerPages((p) => ({ ...p, [custName]: page }))
                          }
                          onPageSizeChange={(size) => {
                            setCustomerPageSizes((s) => ({ ...s, [custName]: size }));
                            setCustomerPages((p) => ({ ...p, [custName]: 1 }));
                          }}
                          itemLabel="mẫu"
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {/* Pagination for Grouped Customer List */}
          {totalGroupedCustomers > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <PaginationBar
                totalItems={totalGroupedCustomers}
                currentPage={validGroupedPage}
                pageSize={groupedPageSize}
                onPageChange={setGroupedPage}
                onPageSizeChange={(size) => {
                  setGroupedPageSize(size);
                  setGroupedPage(1);
                }}
                itemLabel="khách hàng"
              />
            </div>
          )}
        </div>
      )}

      {/* MODE 1: MOBILE-FIRST CARDS VIEW */}
      {viewMode === 'cards' && (
        <div className="space-y-3.5">
          {/* Quick Aggregate Stats Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] text-slate-400 block font-medium uppercase">Tổng lọc được</span>
              <span className="text-sm sm:text-base font-bold font-mono text-slate-800">{filteredOrders.length}</span>
              <span className="text-[10px] text-slate-500 ml-1">/ {orders.length} đơn</span>
            </div>
            <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] text-slate-400 block font-medium uppercase">SL Giao / Đặt</span>
              <span className="text-sm sm:text-base font-bold font-mono text-emerald-700">{formatNumber(summary.deliveredQty)}</span>
              <span className="text-[10px] text-slate-500 ml-1">/{formatNumber(summary.orderQty)} cái</span>
            </div>
            <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] text-slate-400 block font-medium uppercase">Phải thu đã giao (+VAT)</span>
              <span className="text-sm sm:text-base font-bold font-mono text-blue-700 truncate block">{formatVND(summary.totalWithVat)}</span>
              <span className="text-[10px] text-slate-400 block truncate">Đặt: {formatVND(summary.estimatedTotalWithVat)}</span>
            </div>
            <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] text-slate-400 block font-medium uppercase">Nợ thực giao còn lại</span>
              <span className="text-sm sm:text-base font-bold font-mono text-rose-600 truncate block">{formatVND(summary.remainingDebt)}</span>
              {summary.advanceAmount > 0 && (
                <span className="text-[10px] text-indigo-700 font-semibold block truncate">Cọc trước: {formatVND(summary.advanceAmount)}</span>
              )}
            </div>
          </div>

          {/* Cards Grid */}
          {paginatedOrders.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
              <FileSpreadsheet className="w-8 h-8 mx-auto text-slate-300 mb-2" />
              Không tìm thấy đơn hàng nào phù hợp với bộ lọc hiện tại.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {paginatedOrders.map((order) => {
                const isDelivered = order.autoStatus === 'Đã giao';
                const progressPercent = order.orderQty > 0 ? Math.round((order.deliveredQty / order.orderQty) * 100) : 0;
                const thumb = resolveOrderProductImage(order, customerProfiles);
                const pStatus = resolveOrderPaymentStatus(order);

                return (
                  <div
                    key={order.id}
                    onClick={() => setSelectedDrawerOrder(order)}
                    className="bg-white rounded-xl border border-slate-200 hover:border-blue-400 hover:shadow-md transition-all p-3.5 sm:p-4 space-y-3 flex flex-col justify-between cursor-pointer"
                  >
                    <div>
                      {/* Card Header: Confirm Checkbox, ID, Customer & Status */}
                      <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2 min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleConfirm(order.id, !order.isConfirmed);
                            }}
                            className={`w-5 h-5 rounded-md shrink-0 flex items-center justify-center transition-all border cursor-pointer ${
                              order.isConfirmed
                                ? 'bg-blue-600 border-blue-600 text-white shadow-2xs'
                                : 'border-slate-300 hover:border-blue-500 hover:bg-blue-50 bg-white'
                            }`}
                            title={order.isConfirmed ? 'Đã chốt đơn - Nhấp để bỏ chốt' : 'Chưa chốt đơn - Nhấp để chốt đơn'}
                          >
                            {order.isConfirmed && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </button>
                          <span className="font-mono text-xs font-bold text-blue-700 shrink-0">{order.id}</span>
                          <span className="text-slate-300">·</span>
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {order.customerName}
                          </span>
                          <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                            order.customerType === 'Khách Lẻ' ? 'bg-emerald-50 text-emerald-700' : 'bg-indigo-50 text-indigo-700'
                          }`}>
                            {order.customerType === 'Khách Lẻ' ? 'Lẻ' : 'Sỉ'}
                          </span>
                        </div>

                        {/* Status Chip */}
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 flex items-center gap-1 ${
                          isDelivered
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}>
                          {isDelivered ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : <Clock className="w-3 h-3 text-blue-600" />}
                          <span>{order.autoStatus}</span>
                        </span>
                      </div>

                      {/* Product Name & Thumbnail & Specifications */}
                      <div className="pt-2 flex items-start gap-2.5">
                        {thumb && (
                          <img
                            src={thumb}
                            alt={order.productName}
                            className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <h4 className="text-xs font-bold text-slate-900 leading-snug truncate">
                            {order.productName}
                            {Array.isArray(order.items) && order.items.length > 1 && (
                              <span className="ml-1.5 px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 text-[10px] font-bold">
                                {order.items.length} SP
                              </span>
                            )}
                          </h4>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                              {order.category}
                            </span>
                            {order.material && (
                              <span className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${getMaterialBadgeStyle(order.material)}`}>
                                {order.material}
                              </span>
                            )}
                            {order.color && (
                              <span className="text-slate-500">Màu: <strong className="text-slate-700">{order.color}</strong></span>
                            )}
                            {order.size && (
                              <span className="text-slate-500">Size: <strong className="text-slate-700">{order.size}</strong></span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Quantities & Progress Bar */}
                      <div className="mt-2.5 p-2 bg-slate-50 rounded-lg space-y-1 border border-slate-100">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-500 text-[11px]">Tiến độ giao hàng:</span>
                          <span className="font-mono tabular-nums font-bold text-slate-800">
                            {formatNumber(order.deliveredQty)} / {formatNumber(order.orderQty)} cái
                            <span className={`text-[10px] ml-1 font-semibold ${progressPercent >= 100 ? 'text-emerald-600' : 'text-blue-600'}`}>
                              ({progressPercent}%)
                            </span>
                          </span>
                        </div>
                        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-300 ${
                              progressPercent >= 100 ? 'bg-emerald-500' : 'bg-blue-600'
                            }`}
                            style={{ width: `${Math.min(100, progressPercent)}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                          <span>Đơn giá: <strong className="font-mono text-slate-800">{formatVND(order.unitPrice)}</strong></span>
                          <span>Hạn: <strong className="font-mono text-slate-700">{order.deadline}</strong></span>
                        </div>
                      </div>

                      {/* Financial info */}
                      <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-mono">
                        <div>
                          <span className="text-[10px] text-slate-400 block font-sans">
                            {order.deliveredQty > 0 ? 'Phải thu đã giao (+VAT):' : 'Giá trị đặt (+VAT):'}
                          </span>
                          <span className="font-bold text-blue-700">
                            {formatVND(order.deliveredQty > 0 ? order.totalWithVat : (order.estimatedTotalWithVat ?? order.totalWithVat))}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 block font-sans">
                            {(order.advanceAmount || 0) > 0 ? 'Trả trước / Cọc:' : 'Nợ thực giao:'}
                          </span>
                          {(order.advanceAmount || 0) > 0 ? (
                            <span className="font-bold text-indigo-700">{formatVND(order.advanceAmount)}</span>
                          ) : (
                            <span className={`font-bold ${order.remainingDebt > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                              {formatVND(order.remainingDebt)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                      {/* Action Buttons */}
                    <div
                      className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                          pStatus === 'Đã thanh toán đủ'
                            ? 'bg-emerald-50 text-emerald-700'
                            : pStatus === 'Thanh toán một phần'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}>
                          {pStatus}
                        </span>
                        {order.vatInvoiceStatus === 'Đã xuất gộp' && (
                          <span className="text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded font-medium">
                            {order.vatInvoiceNumber ? `VAT #${order.vatInvoiceNumber}` : 'Đã VAT'}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {order.remainingDebt > 0 && onOpenPaymentModal && (
                          <button
                            onClick={() => onOpenPaymentModal(order)}
                            title="Thu tiền đơn hàng"
                            className="px-2 py-1 text-white bg-emerald-600 hover:bg-emerald-700 rounded-md text-[11px] font-bold flex items-center gap-1 transition-colors"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>Thu</span>
                          </button>
                        )}
                        <button
                          onClick={() => onOpenBill(order)}
                          title="Xuất bill thanh toán"
                          className="px-2 py-1 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>Bill</span>
                        </button>
                        <button
                          onClick={() => onPrintOrder(order)}
                          title="In phiếu giao hàng"
                          className="p-1 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onEditOrder(order)}
                          title="Chỉnh sửa đơn hàng"
                          className="p-1 text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        {isDeliveredOrder(order) || !canDeleteOrder ? (
                          <button
                            disabled
                            title={!canDeleteOrder ? 'Chỉ Quản lý/Admin được xóa' : 'Đơn hàng đã giao - Đã khóa nút xóa'}
                            className="p-1 text-slate-300 bg-slate-100 rounded-md cursor-not-allowed opacity-60"
                          >
                            <Lock className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            onClick={() => onDeleteOrder(order.id)}
                            title="Xóa đơn hàng"
                            className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-md transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination for Card View */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            {renderPaginationFooter()}
          </div>
        </div>
      )}

      {/* MODE 2: SPREADSHEET TABLE VIEW */}
      {viewMode === 'table' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
          {/* Mobile swipe hint banner */}
          <div className="lg:hidden px-3 py-1.5 bg-blue-50/80 border-b border-blue-100 text-[11px] text-blue-700 flex items-center justify-between">
            <span>↔ Vuốt ngang màn hình để xem đầy đủ 22 cột</span>
            <span className="text-[10px] font-bold text-blue-800">Cố định Mã & Thao tác</span>
          </div>

          <div className="overflow-x-auto max-h-[700px] relative">
            <table className="w-full text-left text-xs border-collapse">
              {/* Table Header */}
              <thead className="bg-slate-100 text-slate-700 sticky top-0 z-20 border-b border-slate-300 text-[11px] uppercase font-semibold">
                <tr>
                  <th className="py-2.5 px-3 w-10 text-center sticky left-0 bg-slate-100 z-30 shadow-xs">Chốt</th>
                  <th className="py-2.5 px-3 whitespace-nowrap sticky left-10 bg-slate-100 z-30 shadow-xs border-r border-slate-300">Mã đơn</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Khách hàng</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Ngày bắt đầu</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Hạn bàn giao</th>
                  <th className="py-2.5 px-3 whitespace-nowrap text-center">Cảnh báo</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Tên sản phẩm</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Đợt VAT</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Chất liệu</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Loại</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Màu / Size</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">SL Đặt</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">SL Giao</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Đơn giá</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Thành tiền TT</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Thuế VAT</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Tổng (+Thuế)</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Đã thu / Nợ</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Trạng thái</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">HĐ VAT</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Ghi chú</th>
                  <th className="py-2.5 px-3 text-center sticky right-0 bg-slate-100 z-30 shadow-xs border-l border-slate-300">Thao tác</th>
                </tr>
              </thead>

              {/* Table Body */}
              <tbody className="divide-y divide-slate-200 font-normal">
                {paginatedOrders.length === 0 ? (
                  <tr>
                    <td colSpan={22} className="py-16 text-center text-slate-400">
                      <FileSpreadsheet className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                      Không tìm thấy đơn hàng nào phù hợp với bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  paginatedOrders.map((order) => {
                    const isDelivered = order.autoStatus === 'Đã giao';
                    const progressPercent = order.orderQty > 0 ? Math.round((order.deliveredQty / order.orderQty) * 100) : 0;

                    return (
                      <tr
                        key={order.id}
                        className="hover:bg-blue-50/50 transition-colors group h-10 cursor-pointer"
                        onClick={() => setSelectedDrawerOrder(order)}
                      >
                        {/* Confirmation Checkbox - Sticky Left 1 */}
                        <td
                          className="px-3 text-center sticky left-0 bg-white group-hover:bg-blue-50/90 z-10 shadow-xs cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleConfirm(order.id, !order.isConfirmed);
                          }}
                          title={order.isConfirmed ? 'Đã chốt đơn - Nhấp để bỏ chốt' : 'Chưa chốt đơn - Nhấp để chốt đơn'}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleConfirm(order.id, !order.isConfirmed);
                            }}
                            className={`w-5 h-5 mx-auto rounded-md flex items-center justify-center transition-all border cursor-pointer ${
                              order.isConfirmed
                                ? 'bg-blue-600 border-blue-600 text-white shadow-2xs'
                                : 'border-slate-300 hover:border-blue-500 hover:bg-blue-50 bg-white'
                            }`}
                          >
                            {order.isConfirmed && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </button>
                        </td>

                        {/* Order Code - Sticky Left 2 */}
                        <td className="px-3 font-mono tabular-nums font-semibold text-blue-700 whitespace-nowrap sticky left-10 bg-white group-hover:bg-blue-50/90 z-10 shadow-xs border-r border-slate-200">
                          {order.id}
                        </td>

                        {/* Customer */}
                        <td className="px-3 whitespace-nowrap">
                          <span className="font-semibold text-slate-900">{order.customerName}</span>
                          <span className="text-[10px] text-slate-400 ml-1">({order.customerCode})</span>
                        </td>

                        {/* Start Date */}
                        <td className="px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap text-[11px]">
                          {order.startDate}
                        </td>

                        {/* Deadline */}
                        <td className="px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap text-[11px]">
                          {order.deadline}
                        </td>

                        {/* Deadline Warning (Clean Typography) */}
                        <td className="px-3 text-center whitespace-nowrap text-xs">
                          {order.deadlineWarning === 'Đã giao' && (
                            <span className="text-emerald-700 font-semibold">Đã giao</span>
                          )}
                          {order.deadlineWarning === 'Đúng hạn' && (
                            <span className="text-blue-700 font-semibold">Đúng hạn</span>
                          )}
                          {order.deadlineWarning === 'Sắp tới hạn' && (
                            <span className="text-amber-700 font-semibold">Sắp tới hạn</span>
                          )}
                          {order.deadlineWarning === 'Trễ hạn' && (
                            <span className="text-rose-700 font-semibold">Trễ hạn</span>
                          )}
                        </td>

                        {/* Product Name */}
                        <td className="px-3 font-medium text-slate-900 whitespace-nowrap max-w-[200px] truncate" title={order.productName}>
                          {order.productName}
                          {Array.isArray(order.items) && order.items.length > 1 && (
                            <span className="ml-1.5 px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 text-[10px] font-bold">
                              {order.items.length} SP
                            </span>
                          )}
                        </td>

                        {/* VAT Batch */}
                        <td className="px-3 whitespace-nowrap text-slate-600 font-medium text-[11px]">
                          {order.vatBatch}
                        </td>

                        {/* Material badge */}
                        <td className="px-3 whitespace-nowrap text-[11px]">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-medium border ${getMaterialBadgeStyle(order.material)}`}>
                            {order.material}
                          </span>
                        </td>

                        {/* Category */}
                        <td className="px-3 whitespace-nowrap text-slate-600 text-xs">
                          {order.category}
                        </td>

                        {/* Color & Size */}
                        <td className="px-3 whitespace-nowrap text-slate-600 text-[11px]">
                          {order.color} · Size {order.size}
                        </td>

                        {/* Order Qty */}
                        <td className="px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatNumber(order.orderQty)}
                        </td>

                        {/* Delivered Qty with Progress bar */}
                        <td className="px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <span className={order.deliveredQty > order.orderQty ? 'text-emerald-700 font-bold' : 'text-slate-800'}>
                              {formatNumber(order.deliveredQty)}
                            </span>
                            {order.deliveredQty > 0 && (
                              <span className="text-[10px] text-slate-400 font-normal">
                                ({progressPercent}%)
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Unit Price */}
                        <td className="px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatVND(order.unitPrice)}
                          {order.newPrice && (
                            <span className="block text-[10px] text-amber-700">{order.newPrice}</span>
                          )}
                        </td>

                        {/* Actual Total */}
                        <td className="px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {formatVND(order.actualTotal)}
                        </td>

                        {/* VAT Amount */}
                        <td className="px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap text-[11px]">
                          {formatVND(order.vatAmount)}
                        </td>

                        {/* Total with VAT */}
                        <td className="px-3 text-right font-mono tabular-nums font-bold text-blue-800 whitespace-nowrap">
                          {formatVND(order.totalWithVat)}
                          {order.deliveredQty === 0 && (order.estimatedTotalWithVat || 0) > 0 && (
                            <span className="block text-[10px] font-normal text-slate-400">
                              Đặt: {formatVND(order.estimatedTotalWithVat)}
                            </span>
                          )}
                        </td>

                        {/* Paid / Remaining Debt */}
                        <td className="px-3 text-right font-mono tabular-nums whitespace-nowrap text-[11px]">
                          <div className="font-semibold text-emerald-700">{formatVND(order.paidAmount ?? order.deposit)}</div>
                          {order.remainingDebt > 0 && (
                            <div className="text-[10px] text-rose-600 font-bold">Nợ: {formatVND(order.remainingDebt)}</div>
                          )}
                          {(order.advanceAmount || 0) > 0 && (
                            <div className="text-[10px] text-indigo-700 font-bold">Cọc: {formatVND(order.advanceAmount)}</div>
                          )}
                        </td>

                        {/* Status */}
                        <td className="px-3 whitespace-nowrap font-medium text-xs">
                          {order.inputStatus === 'Đã hủy' ? (
                            <span className="text-rose-700 font-bold flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                              <span>Đã hủy</span>
                            </span>
                          ) : isDelivered ? (
                            <span className="text-emerald-700 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Đã giao</span>
                            </span>
                          ) : (
                            <span className="text-blue-700 flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-blue-600" />
                              <span>Đang SX</span>
                            </span>
                          )}
                        </td>

                        {/* VAT Invoice Status */}
                        <td className="px-3 whitespace-nowrap text-[11px]">
                          {order.vatInvoiceStatus === 'Đã xuất gộp' && (
                            <span className="text-emerald-700 font-medium">Đã xuất gộp</span>
                          )}
                          {order.vatInvoiceStatus === 'Chờ xuất gộp' && (
                            <span className="text-amber-700 font-medium">Chờ xuất gộp</span>
                          )}
                          {order.vatInvoiceStatus === 'Chưa xuất' && (
                            <span className="text-slate-500 font-medium">Chưa xuất</span>
                          )}
                        </td>

                        {/* Notes */}
                        <td className="px-3 text-slate-500 text-[11px] max-w-[140px] truncate" title={order.notes}>
                          {order.notes || '-'}
                        </td>

                        {/* Actions Sticky Column */}
                        <td
                          className="px-3 text-center whitespace-nowrap sticky right-0 bg-white group-hover:bg-blue-50/90 shadow-xs border-l border-slate-200"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-center gap-1">
                            {order.remainingDebt > 0 && onOpenPaymentModal && (
                              <button
                                onClick={() => onOpenPaymentModal(order)}
                                title="Xác nhận thu tiền đơn này"
                                className="p-1 rounded text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 transition-colors"
                              >
                                <Banknote className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              onClick={() => onOpenBill(order)}
                              title="Xuất bill thanh toán gửi khách hàng"
                              className="p-1 rounded text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 transition-colors"
                            >
                              <Receipt className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onPrintOrder(order)}
                              title="In phiếu giao hàng đơn này"
                              className="p-1 rounded text-slate-500 hover:text-blue-600 hover:bg-slate-100 transition-colors"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onPrintQuotation(order)}
                              title="In bảng báo giá"
                              className="p-1 rounded text-slate-500 hover:text-indigo-600 hover:bg-slate-100 transition-colors"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onEditOrder(order)}
                              title="Sửa chi tiết đơn hàng"
                              className="p-1 rounded text-slate-500 hover:text-blue-600 hover:bg-slate-100 transition-colors"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            {isDeliveredOrder(order) || !canDeleteOrder ? (
                              <button
                                disabled
                                title={!canDeleteOrder ? 'Chỉ Quản lý/Admin được xóa' : 'Đơn hàng đã giao - Đã khóa nút xóa để tránh bấm nhầm'}
                                className="p-1 rounded text-slate-300 bg-slate-50 cursor-not-allowed"
                              >
                                <Lock className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <button
                                onClick={() => onDeleteOrder(order.id)}
                                title="Xóa đơn hàng"
                                className="p-1 rounded text-slate-500 hover:text-rose-600 hover:bg-slate-100 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>

              {/* Pinned Summary Row */}
              {filteredOrders.length > 0 && (
                <tfoot className="bg-slate-100 text-slate-900 font-bold border-t-2 border-slate-300 text-xs sticky bottom-0 z-10">
                  <tr>
                    <td colSpan={11} className="py-2.5 px-3 text-right uppercase tracking-wider text-[11px]">
                      Tổng cộng toàn bộ ({filteredOrders.length} đơn):
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums">
                      {formatNumber(summary.orderQty)}
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums text-emerald-700">
                      {formatNumber(summary.deliveredQty)}
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums text-slate-400">-</td>
                    <td className="px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {formatVND(summary.actualTotal)}
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatVND(summary.vatAmount)}
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums text-blue-800 whitespace-nowrap">
                      {formatVND(summary.totalWithVat)}
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {formatVND(summary.deposit)}
                    </td>
                    <td colSpan={3} className="px-3"></td>
                    <td className="px-3 sticky right-0 bg-slate-100 shadow-xs border-l border-slate-200"></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {/* Reusable Pagination Footer */}
          {renderPaginationFooter()}
        </div>
      )}

      {/* MODE 2: KANBAN PRODUCTION BOARD */}
      {viewMode === 'kanban' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {/* Column 1: Đang sản xuất */}
          <div className="bg-slate-100/70 rounded-xl border border-slate-200 overflow-hidden flex flex-col">
            <div className="p-4 pb-3 space-y-3 flex-1">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-blue-600" />
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                    Đang Sản Xuất
                  </h4>
                </div>
                <span className="font-mono text-xs font-bold px-2 py-0.5 bg-blue-100 text-blue-800 rounded">
                  {kanbanInProdList.length} đơn
                </span>
              </div>

              <div className="space-y-3 max-h-[650px] overflow-y-auto pr-1">
                {kanbanInProdSlice.pagedItems.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-8 italic">Không có đơn hàng đang sản xuất.</p>
                ) : (
                  kanbanInProdSlice.pagedItems.map((order) => (
                    <div
                      key={order.id}
                      onClick={() => setSelectedDrawerOrder(order)}
                      className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs hover:border-blue-400 hover:shadow-sm transition-all cursor-pointer space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-blue-700">{order.id}</span>
                        <span className="text-[11px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded font-medium">
                          {order.deadlineWarning}
                        </span>
                      </div>

                      <div>
                        <h5 className="text-xs font-bold text-slate-900">{order.productName}</h5>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Khách: <strong className="text-slate-800">{order.customerName}</strong>
                        </p>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-600 pt-1 border-t border-slate-100">
                        <span>Chất liệu: <strong>{order.material}</strong></span>
                        <span>SL: <strong className="font-mono text-slate-900">{order.orderQty} cái</strong></span>
                      </div>

                      <div className="flex items-center justify-between text-xs pt-1">
                        <span className="text-[11px] text-slate-500 font-mono">Hạn: {order.deadline}</span>
                        <span className="font-mono font-bold text-blue-700">{formatVND(order.estimatedTotal)}</span>
                      </div>

                      <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => onOpenBill(order)}
                          className="px-2.5 py-1 text-[11px] bg-emerald-50 text-emerald-700 rounded font-medium hover:bg-emerald-100 flex items-center gap-1"
                        >
                          <Receipt className="w-3 h-3" />
                          <span>Xuất bill</span>
                        </button>
                        <button
                          onClick={() => onEditOrder(order)}
                          className="px-2.5 py-1 text-[11px] bg-slate-100 text-slate-700 rounded font-medium hover:bg-slate-200"
                        >
                          Cập nhật SL giao
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
            <PaginationBar
              compact
              totalItems={kanbanInProdSlice.totalItems}
              currentPage={kanbanInProdSlice.validPage}
              pageSize={kanbanInProdPageSize}
              onPageChange={setKanbanInProdPage}
              onPageSizeChange={(size) => {
                setKanbanInProdPageSize(size);
                setKanbanInProdPage(1);
              }}
              itemLabel="đơn"
            />
          </div>

          {/* Column 2: Đã giao hàng */}
          <div className="lg:col-span-2 bg-slate-100/70 rounded-xl border border-slate-200 overflow-hidden flex flex-col">
            <div className="p-4 pb-3 space-y-3 flex-1">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                    Đã Hoàn Thành & Giao Hàng
                  </h4>
                </div>
                <span className="font-mono text-xs font-bold px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded">
                  {kanbanDeliveredList.length} đơn
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[650px] overflow-y-auto pr-1">
                {kanbanDeliveredSlice.pagedItems.length === 0 ? (
                  <p className="col-span-2 text-xs text-slate-400 text-center py-8 italic">Chưa có đơn hàng nào đã giao.</p>
                ) : (
                  kanbanDeliveredSlice.pagedItems.map((order) => (
                    <div
                      key={order.id}
                      onClick={() => setSelectedDrawerOrder(order)}
                      className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs hover:border-slate-300 transition-all cursor-pointer space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-slate-900">{order.id}</span>
                        <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-1.5 py-0.5 rounded">
                          Đã giao
                        </span>
                      </div>

                      <div>
                        <h5 className="text-xs font-semibold text-slate-900 truncate">{order.productName}</h5>
                        <p className="text-[11px] text-slate-500">
                          {order.customerName} · {order.vatBatch}
                        </p>
                      </div>

                      <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100 text-slate-600">
                        <span>Đã giao: <strong className="font-mono text-emerald-700">{order.deliveredQty} cái</strong></span>
                        <span className="font-mono font-bold text-slate-900">{formatVND(order.actualTotal)}</span>
                      </div>

                      <div className="flex items-center justify-between pt-1 text-[11px]" onClick={(e) => e.stopPropagation()}>
                        <span className="text-[10px] text-slate-400">{order.vatInvoiceStatus}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => onOpenBill(order)}
                            className="text-emerald-600 hover:text-emerald-700 p-1"
                            title="Xuất bill thanh toán"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onPrintOrder(order)}
                            className="text-slate-500 hover:text-blue-600 p-1"
                            title="In phiếu giao hàng"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
            <PaginationBar
              compact
              totalItems={kanbanDeliveredSlice.totalItems}
              currentPage={kanbanDeliveredSlice.validPage}
              pageSize={kanbanDeliveredPageSize}
              onPageChange={setKanbanDeliveredPage}
              onPageSizeChange={(size) => {
                setKanbanDeliveredPageSize(size);
                setKanbanDeliveredPage(1);
              }}
              itemLabel="đơn đã giao"
            />
          </div>
        </div>
      )}

      {/* Centered Order Detail Modal */}
      {selectedDrawerOrder && (() => {
        const activeDrawerOrder = orders.find((o) => o.id === selectedDrawerOrder.id) || selectedDrawerOrder;
        const drawerThumb = resolveOrderProductImage(activeDrawerOrder, customerProfiles);
        const drawerPaymentStatus = resolveOrderPaymentStatus(activeDrawerOrder);
        const drawerPayments = payments.filter(
          (p) =>
            p.orderId === activeDrawerOrder.id ||
            (Array.isArray(p.orderIds) && p.orderIds.includes(activeDrawerOrder.id))
        );
        const drawerDeliveries = deliveries.filter((d) =>
          d.orderIds.includes(activeDrawerOrder.id)
        );
        const hasLineItems =
          Array.isArray(activeDrawerOrder.items) && activeDrawerOrder.items.length > 0;
        const remainDeliverQty =
          activeDrawerOrder.remainingDeliveryQty ??
          Math.max(0, activeDrawerOrder.orderQty - activeDrawerOrder.deliveredQty);

        return (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedDrawerOrder(null);
            }}
            className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
          >
            <div className="bg-white w-full max-w-4xl max-h-[90vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden my-auto">
              {/* Sticky Top Header */}
              <div className="px-5 sm:px-6 py-4 border-b border-slate-200 bg-white flex items-start justify-between gap-4 shrink-0">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-base sm:text-lg font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-lg border border-blue-200">
                      {activeDrawerOrder.id}
                    </span>
                    <span className={`text-xs px-2.5 py-1 rounded-lg font-semibold ${
                      activeDrawerOrder.inputStatus === 'Đã hủy'
                        ? 'bg-rose-100 text-rose-800 border border-rose-300'
                        : activeDrawerOrder.autoStatus === 'Đã giao'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-blue-50 text-blue-700 border border-blue-200'
                    }`}>
                      {activeDrawerOrder.inputStatus === 'Đã hủy'
                        ? 'ĐÃ HỦY ĐƠN'
                        : activeDrawerOrder.deliveryStatus || activeDrawerOrder.autoStatus}
                    </span>
                    <span className={`text-xs px-2.5 py-1 rounded-lg font-semibold ${
                      drawerPaymentStatus === 'Đã thanh toán đủ'
                        ? 'bg-emerald-100 text-emerald-800'
                        : drawerPaymentStatus === 'Thanh toán một phần'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}>
                      {drawerPaymentStatus}
                    </span>

                    {/* Interactive Chốt đơn Toggle inside Detail Modal */}
                    <button
                      type="button"
                      onClick={() => {
                        const nextState = !activeDrawerOrder.isConfirmed;
                        onToggleConfirm(activeDrawerOrder.id, nextState);
                        setSelectedDrawerOrder({ ...activeDrawerOrder, isConfirmed: nextState });
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer ${
                        activeDrawerOrder.isConfirmed
                          ? 'bg-blue-600 text-white border border-blue-700'
                          : 'bg-slate-100 text-slate-700 border border-slate-300 hover:bg-blue-50 hover:text-blue-700'
                      }`}
                      title="Bấm để thay đổi trạng thái chốt đơn"
                    >
                      <div className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                        activeDrawerOrder.isConfirmed ? 'bg-white text-blue-600 border-white' : 'border-slate-400 bg-white'
                      }`}>
                        {activeDrawerOrder.isConfirmed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </div>
                      <span>{activeDrawerOrder.isConfirmed ? 'Đã chốt (✓)' : 'Chưa chốt'}</span>
                    </button>
                  </div>

                  <h3 className="text-base sm:text-lg font-bold text-slate-900 mt-2 truncate">
                    {activeDrawerOrder.productName}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                    <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-semibold text-slate-800">{activeDrawerOrder.customerName}</span>
                    <span className="font-mono text-slate-400">({activeDrawerOrder.customerCode})</span>
                    <span>·</span>
                    <strong className="text-slate-700">{activeDrawerOrder.customerType || 'Khách Sỉ'}</strong>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedDrawerOrder(null)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
                  title="Đóng (Esc)"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-slate-50/60">
                {/* Quick Summary KPI Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                      Sản Lượng (Đặt / Giao)
                    </span>
                    <div className="mt-1 font-mono tabular-nums text-sm sm:text-base font-bold text-slate-900">
                      {formatNumber(activeDrawerOrder.orderQty)} /{' '}
                      <span className="text-emerald-700">{formatNumber(activeDrawerOrder.deliveredQty)}</span>
                      <span className="text-xs font-sans font-normal text-slate-500 ml-1">cái</span>
                    </div>
                    <div className="text-[11px] text-amber-700 font-medium mt-0.5 font-mono">
                      Còn giao: {formatNumber(remainDeliverQty)} cái
                      {(activeDrawerOrder.overProducedQty || 0) > 0 && (
                        <span className="block text-[10px] text-teal-700 font-bold mt-0.5">
                          Dư kho riêng: +{formatNumber(activeDrawerOrder.overProducedQty)} cái (không tính công nợ)
                        </span>
                      )}
                      {((activeDrawerOrder.producedQty || 0) > 0 || (activeDrawerOrder.defectQty || 0) > 0 || (activeDrawerOrder.returnedQty || 0) > 0) && (() => {
                        const passed = activeDrawerOrder.passedQty ?? Math.max(0, (activeDrawerOrder.producedQty || 0) - (activeDrawerOrder.defectQty || 0));
                        const shortage = activeDrawerOrder.shortageQty ?? Math.max(0, (activeDrawerOrder.orderQty || 0) - passed);
                        return (
                          <span className="block text-[10px] text-slate-600 mt-0.5">
                            SX: {formatNumber(activeDrawerOrder.producedQty || 0)} · Đạt:{' '}
                            <strong className="text-indigo-700">{formatNumber(passed)}</strong> · Lỗi:{' '}
                            <strong className="text-rose-600">{formatNumber(activeDrawerOrder.defectQty || 0)}</strong> · Cần bù:{' '}
                            <strong className="text-amber-700">{formatNumber(shortage)}</strong>
                            {(activeDrawerOrder.returnedQty || 0) > 0 ? ` · Trả: ${formatNumber(activeDrawerOrder.returnedQty || 0)}` : ''}
                          </span>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                      Phải Thu Đã Giao (+VAT)
                    </span>
                    <div className="mt-1 font-mono tabular-nums text-sm sm:text-base font-bold text-blue-800">
                      {formatVND(activeDrawerOrder.totalWithVat)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                      HĐ đặt: {formatVND(activeDrawerOrder.estimatedTotalWithVat ?? activeDrawerOrder.totalWithVat)}
                    </div>
                  </div>

                  <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                      Đã Thanh Toán Thực Tế
                    </span>
                    <div className="mt-1 font-mono tabular-nums text-sm sm:text-base font-bold text-emerald-700">
                      {formatVND(activeDrawerOrder.paidAmount ?? activeDrawerOrder.deposit)}
                    </div>
                    {(activeDrawerOrder.advanceAmount || 0) > 0 && (
                      <div className="text-[11px] text-indigo-700 font-semibold mt-0.5 font-mono">
                        Cọc dư: {formatVND(activeDrawerOrder.advanceAmount)}
                      </div>
                    )}
                  </div>

                  <div className={`p-3.5 rounded-xl border shadow-2xs ${
                    activeDrawerOrder.remainingDebt > 0
                      ? 'bg-rose-50/70 border-rose-200'
                      : 'bg-emerald-50/70 border-emerald-200'
                  }`}>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
                      Nợ Phải Thu Thực Giao
                    </span>
                    <div className={`mt-1 font-mono tabular-nums text-sm sm:text-base font-bold ${
                      activeDrawerOrder.remainingDebt > 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}>
                      {formatVND(activeDrawerOrder.remainingDebt)}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      Hạn giao: <strong className="font-mono">{formatDateDDMMYYYY(activeDrawerOrder.deadline)}</strong>
                    </div>
                  </div>
                </div>

                {/* 2-Column Main Content Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                  {/* Left Column: Product, Items, Specs & Notes */}
                  <div className="space-y-4">
                    {/* Product Image Preview */}
                    {drawerThumb && (
                      <div className="rounded-xl overflow-hidden border border-slate-200 bg-white flex items-center gap-3.5 p-3 shadow-2xs">
                        <img
                          src={drawerThumb}
                          alt={activeDrawerOrder.productName}
                          className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0"
                        />
                        <div className="text-xs min-w-0">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Ảnh mẫu sản phẩm</span>
                          <div className="font-bold text-sm text-slate-900 mt-0.5 truncate">{activeDrawerOrder.productName}</div>
                          {activeDrawerOrder.productCode && (
                            <span className="font-mono text-xs text-blue-700 font-semibold block mt-0.5">
                              Mã mẫu: {activeDrawerOrder.productCode}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Multi-Item Breakdown inside Detail Modal */}
                    {hasLineItems && (
                      <div className="p-4 bg-blue-50/70 rounded-xl border border-blue-200 text-xs space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="font-bold text-blue-900 uppercase tracking-wider text-[11px]">
                            Chi Tiết {activeDrawerOrder.items!.length} Mặt Hàng Trong Đơn
                          </h4>
                          <span className="font-mono text-[11px] font-bold text-blue-700">
                            {formatNumber(activeDrawerOrder.deliveredQty)}/{formatNumber(activeDrawerOrder.orderQty)} đã giao
                          </span>
                        </div>
                        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                          {activeDrawerOrder.items!.map((it) => {
                            const pct =
                              it.orderQty > 0
                                ? Math.min(100, Math.round(((it.deliveredQty || 0) / it.orderQty) * 100))
                                : 0;
                            const remain = Math.max(0, it.orderQty - (it.deliveredQty || 0));
                            return (
                              <div key={it.id} className="bg-white p-2.5 rounded-lg border border-blue-100 space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-slate-900">{it.productName}</span>
                                  <span className="font-mono text-[11px] font-bold text-blue-700 shrink-0">
                                    {formatVND(it.unitPrice)}/cái
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {it.material} · Màu {it.color} · Sz {it.size}
                                </div>
                                <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono bg-slate-50 p-1.5 rounded">
                                  <div>
                                    <span className="text-slate-400 font-sans block text-[10px]">Đặt</span>
                                    <strong className="text-slate-800">{formatNumber(it.orderQty)}</strong>
                                  </div>
                                  <div>
                                    <span className="text-slate-400 font-sans block text-[10px]">Đã giao</span>
                                    <strong className="text-emerald-700">{formatNumber(it.deliveredQty)}</strong>
                                  </div>
                                  <div>
                                    <span className="text-slate-400 font-sans block text-[10px]">Còn giao</span>
                                    <strong className={remain > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                                      {formatNumber(remain)}
                                    </strong>
                                  </div>
                                </div>
                                <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full ${pct >= 100 ? 'bg-emerald-500' : 'bg-blue-600'}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Specification Card */}
                    <div className="p-4 bg-white rounded-xl border border-slate-200 text-xs space-y-2.5 shadow-2xs">
                      <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[11px]">
                        Quy Cách Sản Xuất & VAT
                      </h4>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-slate-600">
                        <p>Chất liệu: <strong className="text-slate-900">{activeDrawerOrder.material}</strong></p>
                        <p>Loại hàng: <strong className="text-slate-900">{activeDrawerOrder.category}</strong></p>
                        <p>Màu sắc: <strong className="text-slate-900">{activeDrawerOrder.color}</strong></p>
                        <p>Kích cỡ: <strong className="text-slate-900">{activeDrawerOrder.size}</strong></p>
                        <p>Đơn giá: <strong className="font-mono text-slate-900">{formatVND(activeDrawerOrder.unitPrice)}</strong></p>
                        <p>Đợt xuất gộp: <strong className="text-slate-900">{activeDrawerOrder.vatBatch}</strong></p>
                        <p className="col-span-2">
                          Hóa đơn VAT:{' '}
                          <strong className="text-slate-900">
                            {activeDrawerOrder.vatInvoiceStatus}
                            {activeDrawerOrder.vatInvoiceNumber ? ` (#${activeDrawerOrder.vatInvoiceNumber})` : ''}
                          </strong>
                        </p>
                      </div>
                    </div>

                    {/* Timeline Card */}
                    <div className="p-4 bg-white rounded-xl border border-slate-200 text-xs space-y-2.5 shadow-2xs">
                      <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[11px]">
                        Tiến Độ & Thời Hạn
                      </h4>
                      <div className="space-y-1.5 text-slate-600">
                        <div className="flex justify-between">
                          <span>Ngày tạo đơn:</span>
                          <strong className="font-mono text-slate-800">{formatDateDDMMYYYY(activeDrawerOrder.orderDate)}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span>Hạn bàn giao (trừ Chủ Nhật):</span>
                          <strong className="font-mono text-blue-700">{formatDateDDMMYYYY(activeDrawerOrder.deadline)}</strong>
                        </div>
                        {activeDrawerOrder.dueDate && (
                          <div className="flex justify-between">
                            <span>Hạn thanh toán công nợ:</span>
                            <strong className="font-mono text-amber-700">{formatDateDDMMYYYY(activeDrawerOrder.dueDate)}</strong>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span>Cảnh báo tiến độ:</span>
                          <strong className="text-slate-900">{activeDrawerOrder.deadlineWarning}</strong>
                        </div>
                      </div>
                    </div>

                    {activeDrawerOrder.notes && (
                      <div className="p-3.5 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900">
                        <strong className="block mb-0.5">Ghi chú đơn hàng:</strong>
                        {activeDrawerOrder.notes}
                      </div>
                    )}
                  </div>

                  {/* Right Column: Financial Breakdown, Delivery History & Payment Ledger */}
                  <div className="space-y-4">
                    {/* Financial Card */}
                    <div className="p-4 bg-white rounded-xl border border-slate-200 text-xs space-y-2.5 shadow-2xs">
                      <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[11px]">
                        Chi Tiết Tài Chính & Công Nợ
                      </h4>
                      <div className="space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Đặt / Đã giao / Còn giao:</span>
                          <strong className="font-mono">
                            {formatNumber(activeDrawerOrder.orderQty)} /{' '}
                            <span className="text-emerald-700">{formatNumber(activeDrawerOrder.deliveredQty)}</span> /{' '}
                            <span className="text-amber-700">{formatNumber(remainDeliverQty)}</span> cái
                          </strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Giá trị hợp đồng đặt (+VAT):</span>
                          <strong className="font-mono text-slate-800">
                            {formatVND(activeDrawerOrder.estimatedTotalWithVat ?? activeDrawerOrder.totalWithVat)}
                          </strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Doanh thu đã giao (trước thuế):</span>
                          <strong className="font-mono text-slate-900">{formatVND(activeDrawerOrder.actualTotal)}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">VAT hàng đã giao ({(activeDrawerOrder.vatRate * 100).toFixed(0)}%):</span>
                          <strong className="font-mono">{formatVND(activeDrawerOrder.vatAmount)}</strong>
                        </div>
                        {(activeDrawerOrder.adjustmentAmount || 0) !== 0 && (
                          <div className="flex justify-between">
                            <span className="text-slate-500">Điều chỉnh giá trị (+/-):</span>
                            <strong className={`font-mono ${(activeDrawerOrder.adjustmentAmount || 0) < 0 ? 'text-rose-600' : 'text-blue-700'}`}>
                              {(activeDrawerOrder.adjustmentAmount || 0) > 0 ? '+' : ''}
                              {formatVND(activeDrawerOrder.adjustmentAmount || 0)}
                            </strong>
                          </div>
                        )}
                        <div className="flex justify-between pt-2 border-t border-slate-200 text-sm">
                          <span className="font-bold text-slate-900">Phải thu đã giao (+VAT):</span>
                          <strong className="font-mono text-blue-800">{formatVND(activeDrawerOrder.totalWithVat)}</strong>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Đã thanh toán thực tế:</span>
                          <strong className="font-mono text-emerald-700">{formatVND(activeDrawerOrder.paidAmount ?? activeDrawerOrder.deposit)}</strong>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Nợ phải thu thực giao:</span>
                          <strong className={`font-mono ${activeDrawerOrder.remainingDebt > 0 ? 'text-rose-600 font-bold' : 'text-emerald-700'}`}>
                            {formatVND(activeDrawerOrder.remainingDebt)}
                          </strong>
                        </div>
                        {(activeDrawerOrder.advanceAmount || 0) > 0 && (
                          <div className="flex justify-between text-indigo-700">
                            <span>Khách trả trước / Cọc dư:</span>
                            <strong className="font-mono font-bold">
                              {formatVND(activeDrawerOrder.advanceAmount)}
                            </strong>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Delivery History Card */}
                    <div className="p-4 bg-white rounded-xl border border-slate-200 text-xs space-y-2.5 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5 text-blue-600" />
                          <span>Lịch Sử Giao Hàng ({drawerDeliveries.length} đợt)</span>
                        </h4>
                      </div>
                      {drawerDeliveries.length === 0 ? (
                        <p className="text-[11px] text-slate-400 italic">Đơn hàng chưa có đợt xuất giao nào.</p>
                      ) : (
                        <div className="divide-y divide-slate-100 max-h-52 overflow-y-auto pr-1">
                          {drawerDeliveries.map((del) => {
                            const orderLines = del.items.filter((it) => it.orderId === activeDrawerOrder.id);
                            const qtyThisOrd = orderLines.reduce((s, it) => s + it.deliveredQty, 0);
                            return (
                              <div key={del.id} className={`py-2 space-y-1 text-[11px] ${del.isVoided ? 'opacity-60' : ''}`}>
                                <div className="flex items-center justify-between">
                                  <span className="font-mono font-bold text-blue-700 flex items-center gap-1.5">
                                    <span>{del.deliveryNumber}</span>
                                    {del.isVoided && (
                                      <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 text-[9px] font-bold">
                                        ĐÃ HỦY
                                      </span>
                                    )}
                                  </span>
                                  <span className="font-mono text-slate-500">{formatDateDDMMYYYY(del.deliveryDate)}</span>
                                </div>
                                <div className="text-slate-600">
                                  Giao <strong className="font-mono">{formatNumber(qtyThisOrd || del.totalQty)}</strong> sp ·{' '}
                                  <span className="text-slate-500">Xác nhận: {del.confirmedBy}</span>
                                  {del.driverName ? ` · Xe: ${del.driverName}` : ''}
                                </div>
                                <div className="flex items-center justify-between pt-0.5">
                                  <span className="font-mono text-slate-700">
                                    Tổng: {formatVND(del.totalAmount)} · Nợ:{' '}
                                    <strong className={del.isVoided ? 'text-slate-400 line-through' : del.remainingDebt > 0 ? 'text-rose-600' : 'text-emerald-700'}>
                                      {formatVND(del.remainingDebt)}
                                    </strong>
                                  </span>
                                  {!del.isVoided && del.remainingDebt > 0 && onOpenPaymentForDelivery && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenPaymentForDelivery(del)}
                                      className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold cursor-pointer"
                                    >
                                      Thu phiếu này
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Order Payment Ledger */}
                    <div className="p-4 bg-white rounded-xl border border-slate-200 text-xs space-y-2.5 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                          <History className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Lịch Sử Thanh Toán ({drawerPayments.length})</span>
                        </h4>
                      </div>
                      {drawerPayments.length === 0 ? (
                        <p className="text-[11px] text-slate-400 italic">Chưa có giao dịch thanh toán thực tế nào được ghi nhận.</p>
                      ) : (
                        <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto pr-1">
                          {drawerPayments.map((tx) => (
                            <div key={tx.id} className={`py-2 flex items-start justify-between gap-2 text-[11px] ${tx.isReversed ? 'opacity-60' : ''}`}>
                              <div>
                                <div className="font-mono font-semibold text-slate-800 flex items-center gap-1.5">
                                  <span>{formatDateTimeVN(tx.paidAt)}</span>
                                  {tx.isReversed && (
                                    <span className="px-1 py-0.2 rounded bg-rose-100 text-rose-700 text-[9px] font-bold">
                                      ĐÃ HỦY
                                    </span>
                                  )}
                                </div>
                                <div className="text-slate-500">
                                  {tx.method} · Xác nhận: {tx.confirmedBy}
                                </div>
                                {tx.note && <div className="text-[10px] text-slate-400">{tx.note}</div>}
                              </div>
                              <div className="text-right shrink-0">
                                <span className={`font-mono font-bold ${
                                  tx.amount < 0 ? 'text-rose-600' : tx.isReversed ? 'line-through text-slate-400' : 'text-emerald-700'
                                }`}>
                                  {tx.amount >= 0 ? `+${formatVND(tx.amount)}` : formatVND(tx.amount)}
                                </span>
                                {tx.remainingDebtAfter !== undefined && (
                                  <span className="block text-[10px] font-mono text-slate-400">
                                    Nợ sau: {formatVND(tx.remainingDebtAfter)}
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    {/* Order Change History Card */}
                    {Array.isArray(activeDrawerOrder.changeHistory) && activeDrawerOrder.changeHistory.length > 0 && (
                      <div className="p-4 bg-white rounded-xl border border-slate-200 text-xs space-y-2 shadow-2xs">
                        <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                          <History className="w-3.5 h-3.5 text-indigo-600" />
                          <span>Lịch Sử Chỉnh Sửa Đơn ({activeDrawerOrder.changeHistory.length})</span>
                        </h4>
                        <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto pr-1">
                          {activeDrawerOrder.changeHistory.map((log) => (
                            <div key={log.id} className="py-1.5 text-[11px] space-y-0.5">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-slate-800">{log.action}</span>
                                <span className="font-mono text-[10px] text-slate-400">{formatDateTimeVN(log.at)}</span>
                              </div>
                              <div className="text-slate-600 font-mono text-[10px]">
                                {log.oldValue} → <strong className="text-blue-700">{log.newValue}</strong>
                              </div>
                              {log.note && <div className="text-[10px] text-slate-500">{log.note}</div>}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Sticky Bottom Actions Footer */}
              <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onEditOrder(activeDrawerOrder);
                      setSelectedDrawerOrder(null);
                    }}
                    className="flex items-center gap-1.5 py-2 px-3.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Chỉnh sửa đơn</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenBill(activeDrawerOrder);
                      setSelectedDrawerOrder(null);
                    }}
                    className="flex items-center gap-1.5 py-2 px-3.5 bg-blue-600 text-white rounded-lg text-xs font-semibold hover:bg-blue-700 transition-colors shadow-xs cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Xuất Bill Zalo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onPrintOrder(activeDrawerOrder);
                      setSelectedDrawerOrder(null);
                    }}
                    className="flex items-center gap-1.5 py-2 px-3.5 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800 transition-colors shadow-xs cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>In Phiếu Giao</span>
                  </button>
                  {activeDrawerOrder.inputStatus !== 'Đã hủy' &&
                    (activeDrawerOrder.deliveredQty || 0) > 0 &&
                    canRecordReturn &&
                    onRecordSalesReturn && (
                      <button
                        type="button"
                        onClick={() => {
                          setReturnTargetOrder(activeDrawerOrder);
                          setReturnItemId(
                            Array.isArray(activeDrawerOrder.items) && activeDrawerOrder.items.length > 0
                              ? activeDrawerOrder.items[0].id
                              : ''
                          );
                          setReturnQty(1);
                          setReturnReason('');
                          setReturnError(null);
                        }}
                        className="flex items-center gap-1.5 py-2 px-3 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg text-xs font-bold cursor-pointer"
                      >
                        <span>Trả hàng / Lỗi</span>
                      </button>
                    )}
                  {activeDrawerOrder.inputStatus !== 'Đã hủy' &&
                    canCancelOrder &&
                    onCancelOrderSafely && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelTargetOrder(activeDrawerOrder);
                          setCancelReason('');
                          setCancelError(null);
                        }}
                        className="flex items-center gap-1.5 py-2 px-3 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 rounded-lg text-xs font-bold cursor-pointer"
                      >
                        <span>Hủy đơn đồng bộ</span>
                      </button>
                    )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  {activeDrawerOrder.inputStatus !== 'Đã hủy' &&
                    activeDrawerOrder.remainingDebt > 0 &&
                    onOpenPaymentModal && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPaymentModal(activeDrawerOrder);
                      }}
                      className="flex items-center gap-1.5 py-2 px-4 bg-emerald-600 text-white rounded-lg text-xs font-bold hover:bg-emerald-700 transition-colors shadow-xs cursor-pointer"
                    >
                      <Banknote className="w-4 h-4" />
                      <span>Xác Nhận Thu Tiền ({formatVND(activeDrawerOrder.remainingDebt)})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedDrawerOrder(null)}
                    className="py-2 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Sales Return Modal */}
      {returnTargetOrder && onRecordSalesReturn && (
        <div className="fixed inset-0 z-[60] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Ghi Nhận Trả Hàng / Hàng Lỗi · #{returnTargetOrder.id}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Khấu trừ SL thực giao, giảm trừ công nợ & tự động hoàn dư sang Trả trước nếu thu thừa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReturnTargetOrder(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {Array.isArray(returnTargetOrder.items) && returnTargetOrder.items.length > 0 && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Chọn mặt hàng trả lại</label>
                  <select
                    value={returnItemId}
                    onChange={(e) => setReturnItemId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                  >
                    {returnTargetOrder.items.map((it) => (
                      <option key={it.id} value={it.id} disabled={(it.deliveredQty || 0) <= 0}>
                        {it.productName} ({it.color} · {it.size}) — Đã giao: {it.deliveredQty || 0}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Số lượng trả lại (cái) *</label>
                <input
                  type="number"
                  min={1}
                  max={
                    Array.isArray(returnTargetOrder.items) && returnTargetOrder.items.length > 0
                      ? returnTargetOrder.items.find((it) => it.id === returnItemId)?.deliveredQty || 1
                      : returnTargetOrder.deliveredQty || 1
                  }
                  value={returnQty}
                  onChange={(e) => {
                    setReturnQty(Math.max(1, Number(e.target.value) || 1));
                    setReturnError(null);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono font-bold"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Lý do trả hàng / lỗi *</label>
                <textarea
                  rows={2}
                  value={returnReason}
                  onChange={(e) => {
                    setReturnReason(e.target.value);
                    setReturnError(null);
                  }}
                  placeholder="VD: Khách trả lại 5 áo lỗi đường may / sai size..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>

              {returnError && (
                <p className="text-rose-600 font-semibold text-[11px] bg-rose-50 p-2 rounded-lg border border-rose-200">
                  {returnError}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setReturnTargetOrder(null)}
                className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isSubmittingReturn}
                onClick={async () => {
                  if (!returnReason.trim()) {
                    setReturnError('Vui lòng nhập lý do trả hàng.');
                    return;
                  }
                  setIsSubmittingReturn(true);
                  setReturnError(null);
                  try {
                    await onRecordSalesReturn({
                      orderId: returnTargetOrder.id,
                      orderItemId: returnItemId || undefined,
                      returnQty,
                      reason: returnReason.trim(),
                    });
                    setReturnTargetOrder(null);
                  } catch (err: any) {
                    setReturnError(err?.message || 'Không thể ghi nhận trả hàng.');
                  } finally {
                    setIsSubmittingReturn(false);
                  }
                }}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {isSubmittingReturn ? 'Đang xử lý...' : 'Xác Nhận Trả Hàng'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Safe Cancel Order Modal */}
      {cancelTargetOrder && onCancelOrderSafely && (
        <div className="fixed inset-0 z-[60] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-sm font-bold text-rose-700">
                  Hủy Đơn Hàng Đồng Bộ · #{cancelTargetOrder.id}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Hủy đồng thời phiếu giao chưa xuất hóa đơn và chuyển tiền đã thu (nếu có) sang Khoản Trả Trước.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancelTargetOrder(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {cancelTargetOrder.vatInvoiceStatus === 'Đã xuất gộp' && cancelTargetOrder.vatInvoiceId && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 font-semibold">
                  ⚠️ Đơn này đã nằm trong Hóa đơn VAT (#{cancelTargetOrder.vatInvoiceNumber || cancelTargetOrder.vatInvoiceId}). Bạn cần hủy Hóa đơn VAT trước khi hủy đơn hàng!
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Lý do hủy đơn *</label>
                <textarea
                  rows={2}
                  value={cancelReason}
                  onChange={(e) => {
                    setCancelReason(e.target.value);
                    setCancelError(null);
                  }}
                  placeholder="VD: Khách thay đổi mẫu / Hủy đặt gia công..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              {cancelError && (
                <p className="text-rose-600 font-semibold text-[11px] bg-rose-50 p-2 rounded-lg border border-rose-200">
                  {cancelError}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCancelTargetOrder(null)}
                className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={
                  isSubmittingCancel ||
                  (cancelTargetOrder.vatInvoiceStatus === 'Đã xuất gộp' && Boolean(cancelTargetOrder.vatInvoiceId))
                }
                onClick={async () => {
                  if (!cancelReason.trim()) {
                    setCancelError('Vui lòng nhập lý do hủy đơn.');
                    return;
                  }
                  setIsSubmittingCancel(true);
                  setCancelError(null);
                  try {
                    await onCancelOrderSafely({
                      orderId: cancelTargetOrder.id,
                      reason: cancelReason.trim(),
                    });
                    setCancelTargetOrder(null);
                    setSelectedDrawerOrder(null);
                  } catch (err: any) {
                    setCancelError(err?.message || 'Không thể hủy đơn hàng.');
                  } finally {
                    setIsSubmittingCancel(false);
                  }
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {isSubmittingCancel ? 'Đang xử lý...' : 'Xác Nhận Hủy Đơn'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
