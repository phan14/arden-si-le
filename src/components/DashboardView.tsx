import React, { useMemo } from 'react';
import {
  PackageCheck,
  TrendingUp,
  Receipt,
  Wallet,
  Coins,
  Layers,
  ArrowRight,
  Clock,
  Shirt,
  CalendarDays,
  Target,
  BarChart3,
  Award,
  Sparkles,
  Users,
  Truck,
  FileCheck2,
  Lightbulb
} from 'lucide-react';
import { Order, ProductionStage } from '../types/order';
import {
  formatVND,
  formatNumber,
  getOrderProductionStage,
  PRODUCTION_STAGES,
} from '../utils/orderCalculations';
import { PaginationBar, paginateItems } from './PaginationBar';

interface DashboardViewProps {
  orders: Order[];
  paymentsCount?: number;
  customersCount?: number;
  deliveriesCount?: number;
  unpaidDeliveriesCount?: number;
  openAdvancesCount?: number;
  vatInvoicesCount?: number;
  onSelectOrder: (order: Order) => void;
  onNavigateToOrders: (filterKey?: string, filterValue?: string) => void;
  onNavigateToTab?: (tab: any) => void;
  onOpenCustomCatalog?: () => void;
  onOpenPartialDelivery?: () => void;
  onLoadDemoData?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  orders,
  paymentsCount = 0,
  customersCount = 0,
  deliveriesCount = 0,
  unpaidDeliveriesCount = 0,
  openAdvancesCount = 0,
  vatInvoicesCount = 0,
  onSelectOrder,
  onNavigateToOrders,
  onNavigateToTab,
  onOpenCustomCatalog,
  onOpenPartialDelivery,
  onLoadDemoData,
}) => {
  const [showGuide, setShowGuide] = React.useState<boolean>(() => {
    return localStorage.getItem('arden_hide_demo_guide') !== 'true';
  });

  const handleToggleGuide = (val: boolean) => {
    setShowGuide(val);
    if (val) localStorage.removeItem('arden_hide_demo_guide');
    else localStorage.setItem('arden_hide_demo_guide', 'true');
  };
  // Active (non-cancelled) orders for valid financial and production statistics
  const activeValidOrders = useMemo(() => orders.filter((o: Order) => o.inputStatus !== 'Đã hủy'), [orders]);

  // Aggregate KPI metrics
  const totalOrders = activeValidOrders.length;
  const totalOrderQty = activeValidOrders.reduce((sum: number, o: Order) => sum + (Number(o.orderQty) || 0), 0);
  const totalDeliveredQty = activeValidOrders.reduce((sum: number, o: Order) => sum + (Number(o.deliveredQty) || 0), 0);
  const totalActualRevenue = activeValidOrders.reduce((sum: number, o: Order) => sum + (Number(o.actualTotal) || 0), 0);
  const totalPaymentWithVat = activeValidOrders.reduce((sum: number, o: Order) => sum + (Number(o.totalWithVat) || 0), 0);
  const totalEstimatedWithVat = activeValidOrders.reduce(
    (sum: number, o: Order) => sum + Number(o.estimatedTotalWithVat ?? o.totalWithVat ?? 0),
    0
  );
  // Operational metrics
  const totalDepositCollected = activeValidOrders.reduce(
    (sum: number, o: Order) => sum + Number(o.paidAmount ?? o.deposit ?? 0),
    0
  );
  const totalRemainingDebt = activeValidOrders.reduce(
    (sum: number, o: Order) => sum + (Number(o.remainingDebt) || 0),
    0
  );
  const totalAdvanceAmount = activeValidOrders.reduce(
    (sum: number, o: Order) => sum + (Number(o.advanceAmount) || 0),
    0
  );
  const wholesaleOrders = activeValidOrders.filter((o) => o.customerType !== 'Khách Lẻ');
  const retailOrders = activeValidOrders.filter((o) => o.customerType === 'Khách Lẻ');
  const wholesaleRevenue = wholesaleOrders.reduce(
    (s, o) => s + Number(o.estimatedTotalWithVat ?? o.totalWithVat ?? 0),
    0
  );
  const retailRevenue = retailOrders.reduce(
    (s, o) => s + Number(o.estimatedTotalWithVat ?? o.totalWithVat ?? 0),
    0
  );

  const deliveredOrders = activeValidOrders.filter((o: Order) => o.autoStatus === 'Đã giao');
  const onTimeCount = activeValidOrders.filter((o: Order) => o.deadlineWarning === 'Đúng hạn' || o.deadlineWarning === 'Đã giao').length;
  const onTimeRate = totalOrders > 0 ? ((onTimeCount / totalOrders) * 100).toFixed(1) : '100';
  const avgOrderQty = totalOrders > 0 ? Math.round(totalDeliveredQty / totalOrders) : 0;
  const avgUnitPrice = totalOrders > 0 ? Math.round(activeValidOrders.reduce((s: number, o: Order) => s + o.unitPrice, 0) / totalOrders) : 0;

  // Dynamic available years & selected year for chart
  const availableYears = useMemo(() => {
    const years = new Set<number>([new Date().getFullYear()]);
    activeValidOrders.forEach((o) => {
      if (o.year) years.add(o.year);
      else if (o.orderDate) {
        const y = parseInt(o.orderDate.slice(0, 4), 10);
        if (!isNaN(y)) years.add(y);
      }
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [activeValidOrders]);

  const [selectedYear, setSelectedYear] = React.useState<number>(() => availableYears[0] || new Date().getFullYear());

  // Production stage metrics (5 chuyền may: Chưa cọc, Chưa may, Đang may, May xong, Giao hàng)
  const stageStats = useMemo(() => {
    const stats: Record<ProductionStage, { orders: number; pieces: number }> = {
      'Chưa cọc': { orders: 0, pieces: 0 },
      'Chưa may': { orders: 0, pieces: 0 },
      'Đang may': { orders: 0, pieces: 0 },
      'May xong': { orders: 0, pieces: 0 },
      'Giao hàng': { orders: 0, pieces: 0 },
    };

    activeValidOrders.forEach((o) => {
      const st = getOrderProductionStage(o);
      stats[st].orders += 1;
      const unDelivered = Math.max(0, (o.orderQty || 0) - (o.deliveredQty || 0));
      stats[st].pieces += st === 'Giao hàng' ? o.deliveredQty || o.orderQty || 0 : unDelivered || o.orderQty || 0;
    });

    return stats;
  }, [activeValidOrders]);

  // Dynamic 12-month breakdown for selectedYear
  const monthlyData = React.useMemo(() => {
    const map: { [m: number]: { count: number; qty: number; revenue: number } } = {};
    for (let m = 1; m <= 12; m++) {
      map[m] = { count: 0, qty: 0, revenue: 0 };
    }
    activeValidOrders.forEach((o: Order) => {
      const orderYear = o.year || (o.orderDate ? parseInt(o.orderDate.slice(0, 4), 10) : selectedYear);
      if (orderYear !== selectedYear) return;
      const m = o.month || (o.orderDate ? parseInt(o.orderDate.slice(5, 7), 10) : 1);
      if (!map[m]) map[m] = { count: 0, qty: 0, revenue: 0 };
      map[m].count += 1;
      map[m].qty += o.deliveredQty || 0;
      map[m].revenue += o.actualTotal || 0;
    });

    const maxRev = Math.max(...Object.values(map).map((v) => v.revenue), 1);
    return Object.entries(map).map(([m, data]) => ({
      month: Number(m),
      monthLabel: `Tháng ${m}`,
      ...data,
      heightPercent: data.revenue > 0 ? Math.round((data.revenue / maxRev) * 100) : 0,
    }));
  }, [activeValidOrders, selectedYear]);

  // Group by material
  const materialMap: { [key: string]: { count: number; qty: number; revenue: number } } = {};
  activeValidOrders.forEach((o: Order) => {
    const mat = (o.material || 'KHÁC').trim().toUpperCase();
    if (!materialMap[mat]) {
      materialMap[mat] = { count: 0, qty: 0, revenue: 0 };
    }
    materialMap[mat].count += 1;
    materialMap[mat].qty += o.deliveredQty || 0;
    materialMap[mat].revenue += o.actualTotal || 0;
  });

  const materials = Object.entries(materialMap).sort((a, b) => b[1].revenue - a[1].revenue);

  // Group by category (Áo vs Quần)
  const shirtsCount = activeValidOrders.filter((o: Order) => o.category === 'Áo').length;
  const pantsCount = activeValidOrders.filter((o: Order) => o.category === 'Quần').length;

  // Urgent or Active orders
  const activeOrders = useMemo(
    () => activeValidOrders.filter((o: Order) => o.autoStatus === 'Đang SX'),
    [activeValidOrders]
  );
  const [activeOrdersPage, setActiveOrdersPage] = React.useState<number>(1);
  const [activeOrdersPageSize, setActiveOrdersPageSize] = React.useState<number>(10);
  const activeOrdersPaged = useMemo(
    () => paginateItems(activeOrders, activeOrdersPage, activeOrdersPageSize),
    [activeOrders, activeOrdersPage, activeOrdersPageSize]
  );
  const recentOrders = [...activeValidOrders].slice(-6).reverse();

  // Find latest batch dynamically
  let highestBatchNum = 0;
  let latestBatchName = orders.length > 0 && orders[orders.length - 1]?.vatBatch ? orders[orders.length - 1].vatBatch! : 'Đợt 1';
  orders.forEach((o) => {
    if (o.vatBatch) {
      const match = o.vatBatch.match(/\d+/);
      if (match) {
        const num = parseInt(match[0], 10);
        if (!isNaN(num) && num > highestBatchNum) {
          highestBatchNum = num;
          latestBatchName = o.vatBatch;
        }
      }
    }
  });

  return (
    <div className="p-3 sm:p-5 md:p-6 space-y-4 sm:space-y-6 max-w-7xl mx-auto">
      {/* Visual 5-Step Workshop Workflow Map & Onboarding Guide */}
      {showGuide ? (
        <div className="bg-slate-900 text-white rounded-2xl border border-slate-800 p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold">
                  Sơ Đồ Quy Trình 5 Bước Xưởng May ARDEN (Từ Báo Giá → Thu Tiền)
                </h3>
              </div>
              <p className="text-xs text-slate-300 mt-1">
                Bấm thẳng vào từng bước bên dưới để mở đúng màn hình thao tác. Mọi số liệu công nợ, tiến độ may & cọc đều tự động nối với nhau.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onLoadDemoData && (
                <button
                  type="button"
                  onClick={onLoadDemoData}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Nạp Dữ Liệu Demo Test</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleToggleGuide(false)}
                className="px-2.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-medium cursor-pointer"
              >
                Ẩn sơ đồ
              </button>
            </div>
          </div>

          {/* 5 Connected Steps Pipeline */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => (onOpenCustomCatalog ? onOpenCustomCatalog() : onNavigateToTab?.('customers'))}
              className="p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-emerald-500/60 text-left transition-all cursor-pointer group flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between text-emerald-400 font-bold mb-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    Bước 1: Khách & Mẫu
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Phân loại Khách Sỉ / Lẻ, lưu ảnh mẫu riêng, bảng size & giá theo từng khách.
                </p>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-700/80 text-[11px] font-mono text-emerald-300">
                {customersCount} khách hàng đã lưu
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateToOrders()}
              className="p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-sky-500/60 text-left transition-all cursor-pointer group flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between text-sky-400 font-bold mb-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    Bước 2: Đặt & May SX
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Tạo đơn lẻ hoặc đơn nhiều mẫu (VD: DN9), theo dõi 5 khâu chuyền may.
                </p>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-700/80 text-[11px] font-mono text-sky-300">
                {totalOrders} đơn ({formatNumber(Math.max(0, totalOrderQty - totalDeliveredQty))} SP chờ giao)
              </div>
            </button>

            <button
              type="button"
              onClick={() => (onOpenPartialDelivery ? onOpenPartialDelivery() : onNavigateToTab?.('payments-history'))}
              className="p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-blue-400/60 text-left transition-all cursor-pointer group flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between text-blue-400 font-bold mb-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 shrink-0" />
                    Bước 3: Giao Nhiều Lần
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Xuất phiếu giao hàng (GH-...) theo số lượng thực giao từng đợt.
                </p>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-700/80 text-[11px] font-mono text-blue-300">
                {deliveriesCount} phiếu • {unpaidDeliveriesCount} đang nợ
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateToTab?.('payments-history')}
              className="p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-amber-400/60 text-left transition-all cursor-pointer group flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between text-amber-400 font-bold mb-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Wallet className="w-3.5 h-3.5 shrink-0" />
                    Bước 4: Thu & Trừ Nợ
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Thu tiền theo phiếu GH-, tự trừ cũ trước (FIFO) hoặc giữ tiền cọc (ADV-).
                </p>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-700/80 text-[11px] font-mono text-amber-300">
                {paymentsCount} GD • {openAdvancesCount} khoản cọc dư
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateToTab?.('vat-batches')}
              className="p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-indigo-400/60 text-left transition-all cursor-pointer group flex flex-col justify-between sm:col-span-2 lg:col-span-1"
            >
              <div>
                <div className="flex items-center justify-between text-indigo-400 font-bold mb-1">
                  <span className="inline-flex items-center gap-1.5">
                    <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                    Bước 5: Gộp VAT & In
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Gộp nhiều đơn của 1 khách xuất Hóa đơn VAT, in phiếu giao & gửi bill Zalo.
                </p>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-700/80 text-[11px] font-mono text-indigo-300">
                {vatInvoicesCount} HĐ VAT đã phát hành
              </div>
            </button>
          </div>

          {/* 3 Golden Rules Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-1">
            <div className="rounded-xl bg-slate-800/50 border border-slate-700/80 px-3 py-2.5 text-[11px] flex items-start gap-2">
              <Lightbulb className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <strong className="text-white block">1. Giao tới đâu, tính nợ tới đó</strong>
                <span className="text-slate-300">Hàng chưa giao công nợ = 0 ₫. Chỉ khi xuất phiếu giao (GH-) mới phát sinh số tiền phải thu.</span>
              </div>
            </div>
            <div className="rounded-xl bg-slate-800/50 border border-slate-700/80 px-3 py-2.5 text-[11px] flex items-start gap-2">
              <Lightbulb className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <strong className="text-white block">2. Tiền cọc giữ ở mục Trả Trước (ADV-)</strong>
                <span className="text-slate-300">Khách đặt cọc trước khi nhận hàng được ghi nhận riêng, sau đó dùng cấn trừ vào phiếu giao.</span>
              </div>
            </div>
            <div className="rounded-xl bg-slate-800/50 border border-slate-700/80 px-3 py-2.5 text-[11px] flex items-start gap-2">
              <Lightbulb className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div>
                <strong className="text-white block">3. Trừ cũ trước (FIFO) hay Tự chọn phiếu</strong>
                <span className="text-slate-300">Khách trả một cục tiền: chọn FIFO để máy tự gạch nợ phiếu giao cũ nhất trước, không sợ sót.</span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-end gap-2">
          {onLoadDemoData && (
            <button
              type="button"
              onClick={onLoadDemoData}
              className="px-3 py-1.5 bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
              <span>Nạp Dữ Liệu Demo Test</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => handleToggleGuide(true)}
            className="px-3 py-1.5 bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 rounded-lg text-xs font-medium cursor-pointer"
          >
            Hiện sơ đồ quy trình 5 bước
          </button>
        </div>
      )}

      {/* Quick Filter Shortcuts Strip */}
      <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-500 font-medium">
          <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
          <span className="whitespace-nowrap">Lối tắt lọc:</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            onClick={() => onNavigateToOrders('status', 'Đang SX')}
            className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-medium transition-colors border border-blue-200"
          >
            Đang sản xuất ({activeOrders.length})
          </button>
          <button
            onClick={() => onNavigateToOrders('status', 'Đã giao')}
            className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-medium transition-colors border border-emerald-200"
          >
            Đã giao hàng ({deliveredOrders.length})
          </button>
          <button
            onClick={() => onNavigateToOrders('vatBatch', latestBatchName)}
            className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium transition-colors"
          >
            {latestBatchName} mới nhất
          </button>
          {Array.from(new Set(orders.map((o) => o.customerName).filter(Boolean)))
            .slice(0, 3)
            .map((custName) => (
              <button
                key={custName}
                onClick={() => onNavigateToOrders('customerName', custName)}
                className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium transition-colors"
              >
                {custName} ({orders.filter((o) => o.customerName === custName).length})
              </button>
            ))}
        </div>
      </div>

      {/* 6 Core Financial & Production KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3.5">
        <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span className="text-[11px] sm:text-xs">Tổng số đơn</span>
            <Layers className="w-4 h-4 text-slate-400 shrink-0" />
          </div>
          <div className="mt-1.5 sm:mt-2">
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">{totalOrders}</span>
            <span className="text-[11px] sm:text-xs text-slate-500 ml-1">đơn</span>
          </div>
          <div className="mt-1.5 text-[10px] sm:text-[11px] text-slate-500 truncate">
            {activeOrders.length} đơn đang may
          </div>
        </div>

        <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span className="text-[11px] sm:text-xs">Tổng SL đặt</span>
            <PackageCheck className="w-4 h-4 text-blue-500 shrink-0" />
          </div>
          <div className="mt-1.5 sm:mt-2">
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">{formatNumber(totalOrderQty)}</span>
            <span className="text-[11px] sm:text-xs text-slate-500 ml-1">cái</span>
          </div>
          <div className="mt-1.5 text-[10px] sm:text-[11px] text-slate-500 truncate">
            Hợp đồng ban đầu
          </div>
        </div>

        <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span className="text-[11px] sm:text-xs">Tổng SL giao</span>
            <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="mt-1.5 sm:mt-2">
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-600">{formatNumber(totalDeliveredQty)}</span>
            <span className="text-[11px] sm:text-xs text-slate-500 ml-1">cái</span>
          </div>
          <div className={`mt-1.5 text-[10px] sm:text-[11px] font-medium truncate ${totalDeliveredQty >= totalOrderQty ? 'text-emerald-700' : 'text-blue-700'}`}>
            {totalDeliveredQty >= totalOrderQty
              ? `+${formatNumber(totalDeliveredQty - totalOrderQty)} dư may thêm`
              : `Còn ${formatNumber(totalOrderQty - totalDeliveredQty)} chưa giao`}
          </div>
        </div>

        <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span className="text-[11px] sm:text-xs">Doanh thu TT</span>
            <Receipt className="w-4 h-4 text-indigo-500 shrink-0" />
          </div>
          <div className="mt-1.5 sm:mt-2">
            <span className="text-sm sm:text-base lg:text-lg font-bold font-mono tabular-nums text-slate-900 truncate block">
              {formatVND(totalActualRevenue)}
            </span>
          </div>
          <div className="mt-1.5 text-[10px] sm:text-[11px] text-slate-500 truncate" title="Chỉ tính trên SL giao thực tế của đơn đã hoàn thành (Chưa gồm VAT)">
            Chốt SL giao thực tế
          </div>
        </div>

        <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span className="text-[11px] sm:text-xs">Phải thu đã giao</span>
            <Wallet className="w-4 h-4 text-blue-600 shrink-0" />
          </div>
          <div className="mt-1.5 sm:mt-2">
            <span className="text-sm sm:text-base lg:text-lg font-bold font-mono tabular-nums text-blue-700 truncate block">
              {formatVND(totalPaymentWithVat)}
            </span>
          </div>
          <div className="mt-1.5 text-[10px] sm:text-[11px] text-slate-500 truncate" title="Giá trị hợp đồng đặt dự kiến sau VAT">
            Đặt (+VAT): {formatVND(totalEstimatedWithVat)}
          </div>
        </div>

        <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span className="text-[11px] sm:text-xs">Thực thu / Nợ giao</span>
            <Coins className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <div className="mt-1.5 sm:mt-2">
            <span className="text-sm sm:text-base lg:text-lg font-bold font-mono tabular-nums text-emerald-700 truncate block">
              {formatVND(totalDepositCollected)}
            </span>
          </div>
          <div className="mt-1.5 text-[10px] sm:text-[11px] text-slate-500 flex items-center justify-between gap-1">
            <span>Nợ thực giao:</span>
            <strong className="font-mono tabular-nums text-rose-600 truncate">{formatVND(totalRemainingDebt)}</strong>
          </div>
          {totalAdvanceAmount > 0 && (
            <div className="text-[10px] text-indigo-700 font-semibold truncate">
              Cọc trước: {formatVND(totalAdvanceAmount)}
            </div>
          )}
        </div>
      </div>

      {/* Production Health & Efficiency Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Tỷ lệ giao đúng hạn:</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">{onTimeRate}%</span>
            <span className="text-[11px] text-slate-400 block">{onTimeCount} / {totalOrders} đơn đúng hạn</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Target className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Sản lượng TB / đơn:</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">{avgOrderQty} cái</span>
            <span className="text-[11px] text-slate-400 block">Quy mô đơn hàng xưởng</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Đơn giá TB:</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">{formatVND(avgUnitPrice)}</span>
            <span className="text-[11px] text-slate-400 block">Theo sổ đơn hiện hành</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-center">
          <span className="text-[11px] text-slate-500 block mb-1">Cơ cấu Khách Sỉ vs Khách Lẻ:</span>
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-blue-700">Sỉ ({wholesaleOrders.length}):</span>
            <strong className="font-mono text-slate-900">{formatVND(wholesaleRevenue)}</strong>
          </div>
          <div className="flex items-center justify-between text-xs mt-0.5">
            <span className="font-semibold text-emerald-700">Lẻ ({retailOrders.length}):</span>
            <strong className="font-mono text-slate-900">{formatVND(retailRevenue)}</strong>
          </div>
        </div>
      </div>

      {/* Production Stages Pipeline Overview */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-600" />
              Tình Trạng 5 Khâu Sản Xuất Chuyền May
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Phân bổ số lượng đơn và sản phẩm đang thực hiện qua từng trạm xưởng
            </p>
          </div>
          {onNavigateToTab && (
            <button
              onClick={() => onNavigateToTab('production')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 hover:underline"
            >
              <span>Xem Bảng Kanban Chuyền May</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {PRODUCTION_STAGES.map((st, idx) => {
            const data = stageStats[st];
            const colors = [
              'border-sky-200 bg-sky-50/50 text-sky-700',
              'border-indigo-200 bg-indigo-50/50 text-indigo-700',
              'border-amber-200 bg-amber-50/50 text-amber-700',
              'border-purple-200 bg-purple-50/50 text-purple-700',
              'border-emerald-200 bg-emerald-50/50 text-emerald-700',
            ][idx % 5];

            return (
              <div
                key={st}
                onClick={() => onNavigateToTab?.('production')}
                className={`p-3 rounded-xl border ${colors} cursor-pointer hover:shadow-xs transition-all flex flex-col justify-between`}
              >
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider">{idx + 1}. {st}</span>
                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-white/80">
                    {data.orders} đơn
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
                    {formatNumber(data.pieces)}
                  </span>
                  <span className="text-[11px] text-slate-500">cái</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Monthly Revenue & Production Visual Bar Chart */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Diễn Biến Doanh Thu & Sản Lượng May 12 Tháng ({selectedYear})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Thống kê thực tế từ Tháng 1 đến Tháng 12 năm {selectedYear}
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="px-2.5 py-1 border border-slate-300 rounded-lg bg-slate-50 font-mono font-bold text-slate-800"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  Năm {y}
                </option>
              ))}
            </select>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-blue-600" />
              <span>Doanh thu (VND)</span>
            </span>
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="grid grid-cols-12 gap-2 pt-6 pb-2 items-end min-h-[180px] min-w-[640px]">
            {monthlyData.map((d) => (
              <div
                key={d.month}
                onClick={() => onNavigateToOrders('month', String(d.month))}
                className="flex flex-col items-center gap-2 group cursor-pointer"
              >
                <div className="text-[10px] font-mono tabular-nums text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                  {formatVND(d.revenue)}
                </div>
                <div className="w-full max-w-[42px] bg-slate-100 rounded-t-md h-32 flex items-end overflow-hidden p-1">
                  <div
                    className={`w-full rounded-t transition-all duration-500 ${
                      d.revenue > 0 ? 'bg-blue-600 group-hover:bg-blue-700' : 'bg-slate-200'
                    }`}
                    style={{ height: `${d.revenue > 0 ? Math.max(8, d.heightPercent) : 4}%` }}
                  />
                </div>
                <div className="text-center">
                  <span className="text-xs font-semibold text-slate-800 block">T{d.month}</span>
                  <span className="text-[10px] text-slate-400 font-mono block">{d.count} đơn</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Main Breakdown Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Production by Fabric Material & Types */}
        <div className="lg:col-span-2 space-y-6">
          {/* Material breakdown card */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Cơ cấu Sản phẩm theo Chất liệu Vải</h3>
                <p className="text-xs text-slate-500 mt-0.5">Thống kê số lượng đơn và doanh thu thực tế</p>
              </div>
              <button
                onClick={() => onNavigateToOrders()}
                className="text-xs text-blue-600 hover:text-blue-700 font-medium flex items-center gap-1"
              >
                <span>Xem chi tiết sổ đơn</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-3">
              {materials.map(([mat, data]) => {
                const percent = totalActualRevenue > 0 ? (data.revenue / totalActualRevenue) * 100 : 0;
                return (
                  <div key={mat} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-800">{mat}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500">{data.count} đơn</span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono tabular-nums text-slate-600">{formatNumber(data.qty)} cái</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono tabular-nums font-semibold text-slate-800">{formatVND(data.revenue)}</span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-400 w-12 text-right">{percent.toFixed(1)}%</span>
                      </div>
                    </div>
                    {/* Linear progress bar */}
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 rounded-full transition-all duration-300"
                        style={{ width: `${Math.max(4, percent)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Product Category & Production timeline */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Shirt className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-slate-900">Phân loại Sản phẩm</h4>
                  <div className="text-xs text-slate-500 mt-1 flex items-center gap-3">
                    <span>Áo: <strong className="font-mono tabular-nums text-slate-800">{shirtsCount}</strong> đơn</span>
                    <span>·</span>
                    <span>Quần: <strong className="font-mono tabular-nums text-slate-800">{pantsCount}</strong> đơn</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <CalendarDays className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-slate-900">Quy tắc Ngày Bàn Giao</h4>
                  <p className="text-xs text-slate-500 mt-1">
                    Chu kỳ 14 ngày làm việc <span className="text-slate-400">(Tự động loại trừ Chủ Nhật)</span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Col: Active Orders & Important Notes */}
        <div className="space-y-6">
          {/* Active Orders Panel */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-semibold text-slate-900">Đơn hàng Đang Sản Xuất</h3>
              </div>
              <span className="text-xs font-mono tabular-nums font-semibold px-2 py-0.5 bg-blue-50 text-blue-700 rounded-md">
                {activeOrders.length} đơn
              </span>
            </div>

            {activeOrders.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Tất cả đơn hàng hiện tại đã hoàn thành giao hàng!
              </div>
            ) : (
              <>
                <div className="space-y-2.5">
                  {activeOrdersPaged.pagedItems.map((o) => (
                    <div
                      key={o.id}
                      onClick={() => onSelectOrder(o)}
                      className="p-3 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums font-semibold text-blue-600 text-xs">{o.id}</span>
                          <span className="text-xs font-medium text-slate-800">{o.customerName}</span>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500">
                          Hạn: {o.deadline}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-600 truncate">
                        {o.productName} ({o.material}) - {o.orderQty} cái
                      </div>
                      {o.notes && (
                        <div className="mt-1 text-[11px] text-amber-700 font-medium">
                          * {o.notes}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {activeOrders.length > 10 && (
                  <div className="mt-3 pt-2 border-t border-slate-100">
                    <PaginationBar
                      compact
                      totalItems={activeOrders.length}
                      currentPage={activeOrdersPaged.validPage}
                      pageSize={activeOrdersPageSize}
                      onPageChange={setActiveOrdersPage}
                      onPageSizeChange={(size) => {
                        setActiveOrdersPageSize(size);
                        setActiveOrdersPage(1);
                      }}
                    />
                  </div>
                )}
              </>
            )}
          </div>

          {/* Recent Orders List */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between mb-3.5">
              <h3 className="text-sm font-semibold text-slate-900">Giao dịch gần đây</h3>
              <button
                onClick={() => onNavigateToOrders()}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Xem tất cả
              </button>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              {recentOrders.map((o) => (
                <div
                  key={o.id}
                  onClick={() => onSelectOrder(o)}
                  className="py-2.5 flex items-center justify-between hover:bg-slate-50 px-1 rounded transition-colors cursor-pointer"
                >
                  <div className="truncate pr-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono tabular-nums font-medium text-slate-900">{o.id}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-700 truncate">{o.productName}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {o.customerName} · {o.vatBatch}
                    </div>
                  </div>
                  <div className="text-right whitespace-nowrap shrink-0">
                    <div className="font-mono tabular-nums font-medium text-slate-900">
                      {formatVND(o.actualTotal || o.estimatedTotal)}
                    </div>
                    <div className={`text-[10px] font-medium mt-0.5 ${o.autoStatus === 'Đã giao' ? 'text-emerald-600' : 'text-blue-600'}`}>
                      {o.autoStatus}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
