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
  Sparkles
} from 'lucide-react';
import { Order, ProductionStage } from '../types/order';
import {
  formatVND,
  formatNumber,
  getOrderProductionStage,
  PRODUCTION_STAGES,
} from '../utils/orderCalculations';

interface DashboardViewProps {
  orders: Order[];
  onSelectOrder: (order: Order) => void;
  onNavigateToOrders: (filterKey?: string, filterValue?: string) => void;
  onNavigateToTab?: (tab: any) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  orders,
  onSelectOrder,
  onNavigateToOrders,
  onNavigateToTab,
}) => {
  // Active (non-cancelled) orders for valid financial and production statistics
  const activeValidOrders = useMemo(() => orders.filter((o: Order) => o.inputStatus !== 'Đã hủy'), [orders]);

  // Aggregate KPI metrics
  const totalOrders = activeValidOrders.length;
  const totalOrderQty = activeValidOrders.reduce((sum: number, o: Order) => sum + (Number(o.orderQty) || 0), 0);
  const totalDeliveredQty = activeValidOrders.reduce((sum: number, o: Order) => sum + (Number(o.deliveredQty) || 0), 0);
  const totalActualRevenue = activeValidOrders.reduce((sum: number, o: Order) => sum + (Number(o.actualTotal) || 0), 0);
  const totalPaymentWithVat = activeValidOrders.reduce((sum: number, o: Order) => sum + (Number(o.totalWithVat) || 0), 0);
  const totalDepositCollected = activeValidOrders.reduce((sum: number, o: Order) => sum + (Number(o.deposit) || 0), 0);
  const totalRemainingDebt = activeValidOrders.reduce((sum: number, o: Order) => sum + (Number(o.remainingDebt) || 0), 0);

  // Operational metrics
  const deliveredOrders = activeValidOrders.filter((o: Order) => o.autoStatus === 'Đã giao');
  const onTimeCount = activeValidOrders.filter((o: Order) => o.deadlineWarning === 'Đúng hạn' || o.deadlineWarning === 'Đã giao').length;
  const onTimeRate = totalOrders > 0 ? ((onTimeCount / totalOrders) * 100).toFixed(1) : '100';
  const avgOrderQty = totalOrders > 0 ? Math.round(totalDeliveredQty / totalOrders) : 0;
  const avgUnitPrice = totalOrders > 0 ? Math.round(activeValidOrders.reduce((s: number, o: Order) => s + o.unitPrice, 0) / totalOrders) : 0;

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

  // Monthly breakdown
  const monthlyData = React.useMemo(() => {
    const map: { [m: number]: { count: number; qty: number; revenue: number } } = {};
    for (let m = 3; m <= 10; m++) {
      map[m] = { count: 0, qty: 0, revenue: 0 };
    }
    activeValidOrders.forEach((o: Order) => {
      const m = o.month || 3;
      if (!map[m]) map[m] = { count: 0, qty: 0, revenue: 0 };
      map[m].count += 1;
      map[m].qty += o.deliveredQty || o.orderQty || 0;
      map[m].revenue += o.actualTotal || o.estimatedTotal || 0;
    });

    const maxRev = Math.max(...Object.values(map).map((v) => v.revenue), 1);
    return Object.entries(map).map(([m, data]) => ({
      month: Number(m),
      monthLabel: `Tháng ${m}`,
      ...data,
      heightPercent: Math.round((data.revenue / maxRev) * 100),
    }));
  }, [activeValidOrders]);

  // Group by material
  const materialMap: { [key: string]: { count: number; qty: number; revenue: number } } = {};
  activeValidOrders.forEach((o: Order) => {
    const mat = (o.material || 'KHÁC').trim().toUpperCase();
    if (!materialMap[mat]) {
      materialMap[mat] = { count: 0, qty: 0, revenue: 0 };
    }
    materialMap[mat].count += 1;
    materialMap[mat].qty += o.deliveredQty || o.orderQty || 0;
    materialMap[mat].revenue += o.actualTotal || 0;
  });

  const materials = Object.entries(materialMap).sort((a, b) => b[1].revenue - a[1].revenue);

  // Group by category (Áo vs Quần)
  const shirtsCount = activeValidOrders.filter((o: Order) => o.category === 'Áo').length;
  const pantsCount = activeValidOrders.filter((o: Order) => o.category === 'Quần').length;

  // Urgent or Active orders
  const activeOrders = activeValidOrders.filter((o: Order) => o.autoStatus === 'Đang SX');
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
          <div className="mt-1.5 text-[10px] sm:text-[11px] text-emerald-700 font-medium truncate">
            +{(totalDeliveredQty - totalOrderQty)} dư may thêm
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
            <span className="text-[11px] sm:text-xs">Tổng thanh toán</span>
            <Wallet className="w-4 h-4 text-blue-600 shrink-0" />
          </div>
          <div className="mt-1.5 sm:mt-2">
            <span className="text-sm sm:text-base lg:text-lg font-bold font-mono tabular-nums text-blue-700 truncate block">
              {formatVND(totalPaymentWithVat)}
            </span>
          </div>
          <div className="mt-1.5 text-[10px] sm:text-[11px] text-slate-500 truncate" title="Đơn Đang SX chưa tính VAT để tránh sai lệch công nợ & hóa đơn khi xuất gộp do dung sai may dư/thiếu">
            Gồm VAT (Chỉ đơn đã giao)
          </div>
        </div>

        <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span className="text-[11px] sm:text-xs">Cọc đã thu</span>
            <Coins className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <div className="mt-1.5 sm:mt-2">
            <span className="text-sm sm:text-base lg:text-lg font-bold font-mono tabular-nums text-slate-900 truncate block">
              {formatVND(totalDepositCollected)}
            </span>
          </div>
          <div className="mt-1.5 text-[10px] sm:text-[11px] text-slate-500 flex items-center justify-between">
            <span>Nợ:</span>
            <strong className="font-mono tabular-nums text-emerald-600 truncate">{formatVND(totalRemainingDebt)}</strong>
          </div>
        </div>
      </div>

      {/* Production Health & Efficiency Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Tỷ lệ giao đúng hạn:</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">{onTimeRate}%</span>
            <span className="text-[11px] text-slate-400 block">{totalOrders} / {totalOrders} đơn kiểm soát tiến độ tốt</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Target className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Sản lượng trung bình / đơn:</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">{avgOrderQty} sản phẩm</span>
            <span className="text-[11px] text-slate-400 block">Quy mô đơn hàng xưởng vừa & lớn</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Đơn giá may trung bình:</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">{formatVND(avgUnitPrice)}</span>
            <span className="text-[11px] text-slate-400 block">Chủ yếu áo sơ mi kate, jean, oxford</span>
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
            <h3 className="text-sm font-bold text-slate-900">Diễn Biến Doanh Thu & Sản Lượng May Theo Tháng (2026)</h3>
            <p className="text-xs text-slate-500 mt-0.5">Thống kê thực tế từ Tháng 3 đến Tháng 10 năm 2026</p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-blue-600" />
              <span>Doanh thu (VND)</span>
            </span>
          </div>
        </div>

        {/* Bar Chart Container (Scrollable on small mobile screens) */}
        <div className="overflow-x-auto pb-1">
          <div className="grid grid-cols-8 gap-2 pt-6 pb-2 items-end min-h-[180px] min-w-[440px]">
            {monthlyData.map((d) => (
              <div
                key={d.month}
                onClick={() => onNavigateToOrders('month', String(d.month))}
                className="flex flex-col items-center gap-2 group cursor-pointer"
              >
                <div className="text-[10px] font-mono tabular-nums text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                  {formatVND(d.revenue)}
                </div>
                <div className="w-full max-w-[48px] bg-slate-100 rounded-t-md h-32 flex items-end overflow-hidden p-1">
                  <div
                    className="w-full bg-blue-600 group-hover:bg-blue-700 rounded-t transition-all duration-500"
                    style={{ height: `${Math.max(8, d.heightPercent)}%` }}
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
              <div className="space-y-2.5">
                {activeOrders.map((o) => (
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
