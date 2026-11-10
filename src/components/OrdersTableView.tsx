import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Check,
  Edit2,
  Trash2,
  Printer,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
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
} from 'lucide-react';
import { Order, OrderFilterOptions } from '../types/order';
import { formatVND, formatNumber, formatDateDDMMYYYY } from '../utils/orderCalculations';

export const isDeliveredOrder = (order: Order) =>
  order.autoStatus === 'Đã giao' ||
  (order.deliveredQty >= order.orderQty && order.orderQty > 0) ||
  order.inputStatus === 'Hoàn thành';

interface OrdersTableViewProps {
  orders: Order[];
  onEditOrder: (order: Order) => void;
  onDeleteOrder: (orderId: string) => void;
  onToggleConfirm: (orderId: string, isConfirmed: boolean) => void;
  onPrintOrder: (order: Order) => void;
  onPrintQuotation: (order: Order) => void;
  onOpenBill: (order: Order) => void;
  onCreateNew: () => void;
  onOpenCreateContract?: (customerName?: string, initialOrders?: Order[]) => void;
  initialFilter?: Partial<OrderFilterOptions>;
}

export const OrdersTableView: React.FC<OrdersTableViewProps> = ({
  orders,
  onEditOrder,
  onDeleteOrder,
  onToggleConfirm,
  onPrintOrder,
  onPrintQuotation,
  onOpenBill,
  onCreateNew,
  onOpenCreateContract,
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
  // Per-customer page state
  const [customerPages, setCustomerPages] = useState<Record<string, number>>({});

  // Mobile filters collapsible toggle
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Slide-over detail drawer state
  const [selectedDrawerOrder, setSelectedDrawerOrder] = useState<Order | null>(null);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(15);

  const [filters, setFilters] = useState<OrderFilterOptions>({
    searchQuery: initialFilter?.searchQuery || '',
    customerName: initialFilter?.customerName || 'all',
    customerType: initialFilter?.customerType || 'all',
    status: initialFilter?.status || 'all',
    deadlineWarning: initialFilter?.deadlineWarning || 'all',
    vatBatch: initialFilter?.vatBatch || 'all',
    category: initialFilter?.category || 'all',
    month: initialFilter?.month || 'all',
    year: initialFilter?.year || 'all',
    vatInvoiceStatus: initialFilter?.vatInvoiceStatus || 'all',
    sortOrder: initialFilter?.sortOrder || 'desc',
  });

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [filters, pageSize]);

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

  // Pagination calculation
  const totalItems = filteredOrders.length;
  const totalPages = pageSize === -1 ? 1 : Math.max(1, Math.ceil(totalItems / pageSize));
  const validCurrentPage = Math.min(currentPage, totalPages);

  const paginatedOrders = useMemo(() => {
    if (pageSize === -1) return filteredOrders;
    const startIndex = (validCurrentPage - 1) * pageSize;
    return filteredOrders.slice(startIndex, startIndex + pageSize);
  }, [filteredOrders, validCurrentPage, pageSize]);

  // Aggregate sums for filtered results
  const summary = useMemo(() => {
    return filteredOrders.reduce(
      (acc, o) => {
        if (o.inputStatus === 'Đã hủy') return acc;
        acc.orderQty += Number(o.orderQty) || 0;
        acc.deliveredQty += Number(o.deliveredQty) || 0;
        acc.estimatedTotal += Number(o.estimatedTotal) || 0;
        acc.actualTotal += Number(o.actualTotal) || 0;
        acc.vatAmount += Number(o.vatAmount) || 0;
        acc.totalWithVat += Number(o.totalWithVat) || 0;
        acc.deposit += Number(o.deposit) || 0;
        acc.remainingDebt += Number(o.remainingDebt) || 0;
        return acc;
      },
      {
        orderQty: 0,
        deliveredQty: 0,
        estimatedTotal: 0,
        actualTotal: 0,
        vatAmount: 0,
        totalWithVat: 0,
        deposit: 0,
        remainingDebt: 0,
      }
    );
  }, [filteredOrders]);

  const resetFilters = () => {
    setFilters({
      searchQuery: '',
      customerName: 'all',
      customerType: 'all',
      status: 'all',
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
    <div className="px-3 sm:px-4 py-3 bg-white border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
      {/* Page Size Selector */}
      <div className="flex flex-wrap items-center gap-2 text-slate-600">
        <span className="text-[11px] sm:text-xs">Hiển thị:</span>
        <select
          value={pageSize}
          onChange={(e) => setPageSize(Number(e.target.value))}
          className="px-2 py-1 border border-slate-300 rounded-md bg-white text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
        >
          <option value={15}>15 đơn / trang</option>
          <option value={25}>25 đơn / trang</option>
          <option value={50}>50 đơn / trang</option>
          <option value={-1}>Tất cả ({totalItems} đơn)</option>
        </select>
        <span className="text-slate-400">|</span>
        <span className="text-slate-500 text-[11px] sm:text-xs">
          Trang <strong className="font-mono tabular-nums text-slate-900">{validCurrentPage}</strong> / {totalPages}
          {' '}(tổng {totalItems} đơn)
        </span>
      </div>

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex items-center gap-1 self-center sm:self-auto">
          <button
            onClick={() => setCurrentPage(1)}
            disabled={validCurrentPage === 1}
            title="Trang đầu"
            className="p-1.5 rounded-md border border-slate-300 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={validCurrentPage === 1}
            title="Trang trước"
            className="p-1.5 rounded-md border border-slate-300 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          {/* Page Number Buttons */}
          <div className="flex items-center gap-1 mx-1">
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - validCurrentPage) <= 1)
              .map((p, idx, arr) => {
                const prev = arr[idx - 1];
                return (
                  <React.Fragment key={p}>
                    {prev && p - prev > 1 && <span className="px-0.5 text-slate-400">..</span>}
                    <button
                      onClick={() => setCurrentPage(p)}
                      className={`min-w-6 sm:min-w-7 h-6 sm:h-7 px-1.5 sm:px-2 rounded-md font-mono text-xs font-medium transition-colors ${
                        validCurrentPage === p
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'border border-slate-300 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {p}
                    </button>
                  </React.Fragment>
                );
              })}
          </div>

          <button
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={validCurrentPage === totalPages}
            title="Trang tiếp"
            className="p-1.5 rounded-md border border-slate-300 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setCurrentPage(totalPages)}
            disabled={validCurrentPage === totalPages}
            title="Trang cuối"
            className="p-1.5 rounded-md border border-slate-300 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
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
                title="Gộp đơn theo Khách Hàng Sỉ (Giao diện chuyên nghiệp cho xưởng may)"
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-bold transition-colors ${
                  viewMode === 'grouped' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Gộp Khách Sỉ</span>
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
          </div>
        </div>

        {/* Multi-Filter Selects: Collapsible on mobile, grid on md+ */}
        <div className={`grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2 text-xs pt-1 ${showMobileFilters ? 'block' : 'hidden md:grid'}`}>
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
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Trạng thái</label>
            <div className="relative">
              <select
                value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
                className="w-full appearance-none bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 pr-7 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="all">Tất cả trạng thái</option>
                <option value="Đang SX">Đang SX</option>
                <option value="Đã giao">Đã giao</option>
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
                <span>Danh Sách Khách Sỉ ({customers.length} đối tác)</span>
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-slate-600 font-medium">
                Tổng cộng: <strong className="font-mono text-slate-900">{filteredOrders.length}</strong> mẫu SP
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-slate-600 font-medium">
                Công nợ sỉ: <strong className="font-mono text-rose-600">{formatVND(summary.remainingDebt)}</strong>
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
          {customers.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400 text-xs">
              Không tìm thấy khách hàng sỉ nào phù hợp với bộ lọc hiện tại.
            </div>
          ) : (
            customers.map((custName) => {
              const custOrders = filteredOrders.filter((o) => o.customerName === custName);
              if (custOrders.length === 0) return null;

              const isExpanded = expandedCustomers.has(custName);
              const totalQty = custOrders.reduce((sum, o) => sum + (o.orderQty || 0), 0);
              const totalDelivered = custOrders.reduce((sum, o) => sum + (o.deliveredQty || 0), 0);
              const totalValue = custOrders.reduce((sum, o) => sum + (o.totalWithVat || o.estimatedTotal || 0), 0);
              const totalDebt = custOrders.reduce((sum, o) => sum + (o.remainingDebt || 0), 0);
              const custCode = custOrders[0]?.customerCode || 'KH';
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
                        <button
                          type="button"
                          onClick={() => onOpenBill(custOrders[0])}
                          className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-bold transition-all shadow-2xs flex items-center gap-1 cursor-pointer"
                          title="Xuất bill gộp cho khách sỉ này"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span className="hidden xs:inline">Bill Gộp</span>
                        </button>

                        {onOpenCreateContract && (
                          <button
                            type="button"
                            onClick={() => onOpenCreateContract(custName, custOrders)}
                            className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold transition-all shadow-2xs flex items-center gap-1 cursor-pointer"
                            title="Tạo hợp đồng sản xuất"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                            <span className="hidden xs:inline">Hợp Đồng</span>
                          </button>
                        )}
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

                        {/* Customer-level Sub-pagination if > 10 orders */}
                        {custOrders.length > 10 && (
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
                            <span>
                              Trang <strong className="font-mono text-slate-900">{(customerPages[custName] || 1)}</strong> / {Math.ceil(custOrders.length / 10)}
                            </span>
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={(customerPages[custName] || 1) <= 1}
                                onClick={() =>
                                  setCustomerPages((p) => ({ ...p, [custName]: Math.max(1, (p[custName] || 1) - 1) }))
                                }
                                className="px-1.5 py-0.5 bg-white border border-slate-300 hover:bg-slate-100 rounded text-slate-700 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                              >
                                ◄
                              </button>
                              <button
                                type="button"
                                disabled={(customerPages[custName] || 1) >= Math.ceil(custOrders.length / 10)}
                                onClick={() =>
                                  setCustomerPages((p) => ({
                                    ...p,
                                    [custName]: Math.min(Math.ceil(custOrders.length / 10), (p[custName] || 1) + 1),
                                  }))
                                }
                                className="px-1.5 py-0.5 bg-white border border-slate-300 hover:bg-slate-100 rounded text-slate-700 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                              >
                                ►
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Render Order Table or Date-Grouped Sub-tables */}
                      <div className="overflow-x-auto">
                        {(() => {
                          const currentPageNum = customerPages[custName] || 1;
                          const subPageOrders = custOrders.length > 10
                            ? custOrders.slice((currentPageNum - 1) * 10, currentPageNum * 10)
                            : custOrders;

                          // Helper to render a table row for an order
                          const renderRow = (o: Order) => (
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
                                {o.productName}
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
                              <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                                {formatVND(o.totalWithVat)}
                              </td>
                              <td className="py-2 px-3 text-center font-mono text-[11px] whitespace-nowrap">
                                {o.deadline}
                              </td>
                              <td className="py-2 px-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center justify-center gap-1">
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
                                  {isDeliveredOrder(o) ? (
                                    <span className="p-1 text-slate-300 cursor-not-allowed" title="Đã giao - Không thể xóa">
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
                    </div>
                  )}
                </div>
              );
            })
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
              <span className="text-[10px] text-slate-400 block font-medium uppercase">Tổng tiền (+VAT)</span>
              <span className="text-sm sm:text-base font-bold font-mono text-blue-700 truncate block">{formatVND(summary.totalWithVat)}</span>
            </div>
            <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] text-slate-400 block font-medium uppercase">Công nợ còn lại</span>
              <span className="text-sm sm:text-base font-bold font-mono text-rose-600 truncate block">{formatVND(summary.remainingDebt)}</span>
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

                      {/* Product Name & Specifications */}
                      <div className="pt-2">
                        <h4 className="text-xs font-bold text-slate-900 leading-snug">{order.productName}</h4>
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
                          <span className="text-[10px] text-slate-400 block font-sans">Tổng (+VAT):</span>
                          <span className="font-bold text-blue-700">{formatVND(order.totalWithVat)}</span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 block font-sans">Nợ còn lại:</span>
                          <span className={`font-bold ${order.remainingDebt > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                            {formatVND(order.remainingDebt)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div
                      className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded font-mono">
                          {order.vatBatch || 'Đợt -'}
                        </span>
                        {order.vatInvoiceStatus === 'Đã xuất gộp' && (
                          <span className="text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded font-medium">
                            Đã VAT
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {onOpenCreateContract && (
                          <button
                            onClick={() => onOpenCreateContract(order.customerName, [order])}
                            title="Tạo hợp đồng cho đơn này"
                            className="px-2 py-1 text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                            <span>Hợp đồng</span>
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
                        {isDeliveredOrder(order) ? (
                          <button
                            disabled
                            title="Đơn hàng đã giao - Đã khóa nút xóa để tránh bấm nhầm"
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
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Tiền cọc</th>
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
                        <td className="px-3 font-medium text-slate-900 whitespace-nowrap max-w-[180px] truncate" title={order.productName}>
                          {order.productName}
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
                        </td>

                        {/* Deposit */}
                        <td className="px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap text-[11px]">
                          {formatVND(order.deposit)}
                        </td>

                        {/* Status */}
                        <td className="px-3 whitespace-nowrap font-medium text-xs">
                          {isDelivered ? (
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
                            {isDeliveredOrder(order) ? (
                              <button
                                disabled
                                title="Đơn hàng đã giao - Đã khóa nút xóa để tránh bấm nhầm"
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
          <div className="bg-slate-100/70 p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-600" />
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                  Đang Sản Xuất
                </h4>
              </div>
              <span className="font-mono text-xs font-bold px-2 py-0.5 bg-blue-100 text-blue-800 rounded">
                {filteredOrders.filter((o) => o.autoStatus === 'Đang SX').length} đơn
              </span>
            </div>

            <div className="space-y-3 max-h-[700px] overflow-y-auto pr-1">
              {filteredOrders.filter((o) => o.autoStatus === 'Đang SX').map((order) => (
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
              ))}
            </div>
          </div>

          {/* Column 2: Đã giao hàng */}
          <div className="lg:col-span-2 bg-slate-100/70 p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                  Đã Hoàn Thành & Giao Hàng
                </h4>
              </div>
              <span className="font-mono text-xs font-bold px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded">
                {filteredOrders.filter((o) => o.autoStatus === 'Đã giao').length} đơn
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[700px] overflow-y-auto pr-1">
              {filteredOrders.filter((o) => o.autoStatus === 'Đã giao').slice(0, 30).map((order) => (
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
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Slide-over Order Detail Drawer */}
      {selectedDrawerOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex justify-end">
          <div className="bg-white w-full max-w-md h-full shadow-2xl border-l border-slate-200 p-6 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-5">
              {/* Drawer Top Header */}
              <div className="flex items-start justify-between pb-4 border-b border-slate-200">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-base font-bold text-blue-700">{selectedDrawerOrder.id}</span>
                    <span className={`text-xs px-2 py-0.5 rounded font-semibold ${
                      selectedDrawerOrder.autoStatus === 'Đã giao'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-blue-50 text-blue-700'
                    }`}>
                      {selectedDrawerOrder.autoStatus}
                    </span>

                    {/* Interactive Chốt đơn Toggle inside Detail Drawer */}
                    <button
                      type="button"
                      onClick={() => {
                        const nextState = !selectedDrawerOrder.isConfirmed;
                        onToggleConfirm(selectedDrawerOrder.id, nextState);
                        setSelectedDrawerOrder({ ...selectedDrawerOrder, isConfirmed: nextState });
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer ${
                        selectedDrawerOrder.isConfirmed
                          ? 'bg-blue-600 text-white border border-blue-700'
                          : 'bg-slate-100 text-slate-700 border border-slate-300 hover:bg-blue-50 hover:text-blue-700'
                      }`}
                      title="Bấm để thay đổi trạng thái chốt đơn"
                    >
                      <div className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                        selectedDrawerOrder.isConfirmed ? 'bg-white text-blue-600 border-white' : 'border-slate-400 bg-white'
                      }`}>
                        {selectedDrawerOrder.isConfirmed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </div>
                      <span>{selectedDrawerOrder.isConfirmed ? 'Đã chốt (✓)' : 'Chưa chốt'}</span>
                    </button>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 mt-1">{selectedDrawerOrder.productName}</h3>
                  <p className="text-xs text-slate-500">Khách hàng: {selectedDrawerOrder.customerName} ({selectedDrawerOrder.customerCode})</p>
                </div>
                <button
                  onClick={() => setSelectedDrawerOrder(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Specification Card */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2">
                <h4 className="font-semibold text-slate-700 uppercase tracking-wider text-[11px]">Quy Cách Sản Xuất</h4>
                <div className="grid grid-cols-2 gap-2 text-slate-600">
                  <p>Chất liệu: <strong className="text-slate-900">{selectedDrawerOrder.material}</strong></p>
                  <p>Loại hàng: <strong className="text-slate-900">{selectedDrawerOrder.category}</strong></p>
                  <p>Màu sắc: <strong className="text-slate-900">{selectedDrawerOrder.color}</strong></p>
                  <p>Kích cỡ: <strong className="text-slate-900">{selectedDrawerOrder.size}</strong></p>
                  <p>Đợt xuất gộp: <strong className="text-slate-900">{selectedDrawerOrder.vatBatch}</strong></p>
                  <p>Hóa đơn VAT: <strong className="text-slate-900">{selectedDrawerOrder.vatInvoiceStatus}</strong></p>
                </div>
              </div>

              {/* Timeline Card */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2">
                <h4 className="font-semibold text-slate-700 uppercase tracking-wider text-[11px]">Tiến Độ & Thời Hạn</h4>
                <div className="space-y-1.5 text-slate-600">
                  <div className="flex justify-between">
                    <span>Ngày đặt / Bắt đầu:</span>
                    <strong className="font-mono text-slate-800">{selectedDrawerOrder.startDate}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Hạn bàn giao (trừ Chủ Nhật):</span>
                    <strong className="font-mono text-blue-700">{selectedDrawerOrder.deadline}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Cảnh báo tiến độ:</span>
                    <strong className="text-slate-900">{selectedDrawerOrder.deadlineWarning}</strong>
                  </div>
                </div>
              </div>

              {/* Financial Card */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2.5">
                <h4 className="font-semibold text-slate-700 uppercase tracking-wider text-[11px]">Chi Tiết Tài Chính</h4>
                <div className="space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Số lượng đặt may:</span>
                    <strong className="font-mono">{formatNumber(selectedDrawerOrder.orderQty)} cái</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Số lượng giao thực tế:</span>
                    <strong className="font-mono text-emerald-700">{formatNumber(selectedDrawerOrder.deliveredQty)} cái</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Đơn giá:</span>
                    <strong className="font-mono">{formatVND(selectedDrawerOrder.unitPrice)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Doanh thu trước thuế:</span>
                    <strong className="font-mono text-slate-900">{formatVND(selectedDrawerOrder.actualTotal || selectedDrawerOrder.estimatedTotal)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Thuế VAT ({(selectedDrawerOrder.vatRate * 100).toFixed(0)}%):</span>
                    <strong className="font-mono">{formatVND(selectedDrawerOrder.vatAmount)}</strong>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-slate-200 text-sm">
                    <span className="font-bold text-slate-900">Tổng thanh toán:</span>
                    <strong className="font-mono text-blue-800">{formatVND(selectedDrawerOrder.totalWithVat)}</strong>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Tiền cọc đã thu (50%):</span>
                    <strong className="font-mono text-emerald-700">{formatVND(selectedDrawerOrder.deposit)}</strong>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Công nợ còn lại:</span>
                    <strong className="font-mono text-slate-800">{formatVND(selectedDrawerOrder.remainingDebt)}</strong>
                  </div>
                </div>
              </div>

              {selectedDrawerOrder.notes && (
                <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-xs text-amber-900">
                  <strong>Ghi chú:</strong> {selectedDrawerOrder.notes}
                </div>
              )}
            </div>

            {/* Drawer Bottom Actions */}
            <div className="pt-4 border-t border-slate-200 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    onOpenBill(selectedDrawerOrder);
                    setSelectedDrawerOrder(null);
                  }}
                  className="flex items-center justify-center gap-1.5 py-2 px-3 bg-emerald-600 text-white rounded-lg text-xs font-semibold hover:bg-emerald-700 transition-colors shadow-xs"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>Xuất Bill Zalo</span>
                </button>
                <button
                  onClick={() => {
                    onPrintOrder(selectedDrawerOrder);
                    setSelectedDrawerOrder(null);
                  }}
                  className="flex items-center justify-center gap-1.5 py-2 px-3 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800 transition-colors shadow-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>In Phiếu Giao</span>
                </button>
              </div>

              <button
                onClick={() => {
                  onEditOrder(selectedDrawerOrder);
                  setSelectedDrawerOrder(null);
                }}
                className="w-full py-2 px-3 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Chỉnh sửa đơn hàng này
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
