import React, { useState, useMemo } from 'react';
import {
  Layers,
  Scissors,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Search,
  Filter,
  ArrowRight,
  ArrowLeft,
  Calendar,
  Truck,
  Plus,
  RefreshCw,
  Sparkles,
  ChevronRight,
  Check,
  Package,
  Eye,
  Edit,
  DollarSign,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { Order, ProductionStage } from '../types/order';
import {
  formatVND,
  formatNumber,
  PRODUCTION_STAGES,
  getOrderProductionStage,
  getNextProductionStage,
  getPreviousProductionStage,
} from '../utils/orderCalculations';

interface ProductionKanbanViewProps {
  orders: Order[];
  onSaveOrder: (order: Order) => Promise<void>;
  onEditOrder: (order: Order) => void;
  onOpenQuickBill: (order: Order) => void;
  onOpenPartialDelivery: (customerName?: string) => void;
  onNavigateToTab: (tab: any) => void;
}

export const ProductionKanbanView: React.FC<ProductionKanbanViewProps> = ({
  orders,
  onSaveOrder,
  onEditOrder,
  onOpenQuickBill,
  onOpenPartialDelivery,
  onNavigateToTab,
}) => {
  const [viewMode, setViewMode] = useState<'kanban' | 'timeline'>('kanban');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedFabricSource, setSelectedFabricSource] = useState('ALL');
  const [selectedUrgency, setSelectedUrgency] = useState('ALL');

  // Quick single-order delivery popover/dialog
  const [quickDeliveryOrder, setQuickDeliveryOrder] = useState<Order | null>(null);
  const [quickDeliverQty, setQuickDeliverQty] = useState<number>(0);
  const [quickDepositAdd, setQuickDepositAdd] = useState<number>(0);
  const [quickDeliveryNote, setQuickDeliveryNote] = useState<string>('');
  const [isSubmittingQuickDelivery, setIsSubmittingQuickDelivery] = useState(false);

  // Filter out cancelled orders
  const activeOrders = useMemo(
    () => orders.filter((o) => o.inputStatus !== 'Đã hủy'),
    [orders]
  );

  // Distinct lists for filters
  const customers = useMemo(() => {
    const set = new Set<string>();
    activeOrders.forEach((o) => {
      if (o.customerName) set.add(o.customerName.trim());
    });
    return Array.from(set).sort();
  }, [activeOrders]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    activeOrders.forEach((o) => {
      if (o.category) set.add(o.category.trim());
    });
    return Array.from(set).sort();
  }, [activeOrders]);

  // Apply filters
  const filteredOrders = useMemo(() => {
    return activeOrders.filter((order) => {
      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchId = (order.id || '').toLowerCase().includes(q);
        const matchCust = (order.customerName || '').toLowerCase().includes(q);
        const matchProd = (order.productName || '').toLowerCase().includes(q);
        const matchMat = (order.material || '').toLowerCase().includes(q);
        if (!matchId && !matchCust && !matchProd && !matchMat) return false;
      }

      // Customer
      if (selectedCustomer !== 'ALL' && order.customerName !== selectedCustomer) {
        return false;
      }

      // Category
      if (selectedCategory !== 'ALL' && order.category !== selectedCategory) {
        return false;
      }

      // Fabric Source
      if (selectedFabricSource !== 'ALL') {
        const src = order.fabricSource || 'Vải Khách';
        if (src !== selectedFabricSource) return false;
      }

      // Urgency
      if (selectedUrgency !== 'ALL') {
        if (selectedUrgency === 'Trễ hạn' && order.deadlineWarning !== 'Trễ hạn') return false;
        if (selectedUrgency === 'Sắp tới hạn' && order.deadlineWarning !== 'Sắp tới hạn') return false;
        if (selectedUrgency === 'Đúng hạn' && order.deadlineWarning !== 'Đúng hạn') return false;
      }

      return true;
    });
  }, [activeOrders, searchQuery, selectedCustomer, selectedCategory, selectedFabricSource, selectedUrgency]);

  // Stage configuration styling & details
  const stageMeta: Record<
    ProductionStage,
    {
      title: string;
      desc: string;
      color: string;
      badgeBg: string;
      borderColor: string;
      headerBg: string;
      stepNum: number;
    }
  > = {
    'Chưa cọc': {
      title: '1. Chưa cọc',
      desc: 'Chờ khách cọc 50% trước khi lên chuyền may',
      color: 'text-amber-600',
      badgeBg: 'bg-amber-50 text-amber-700 border-amber-200',
      borderColor: 'border-amber-300',
      headerBg: 'bg-amber-50/70',
      stepNum: 1,
    },
    'Chưa may': {
      title: '2. Chưa may',
      desc: 'Đã cọc, chuẩn bị vải, phụ liệu & rập chờ may',
      color: 'text-sky-600',
      badgeBg: 'bg-sky-50 text-sky-700 border-sky-200',
      borderColor: 'border-sky-300',
      headerBg: 'bg-sky-50/70',
      stepNum: 2,
    },
    'Đang may': {
      title: '3. Đang may',
      desc: 'Đang may ráp thân, cổ, mí, hoàn thiện trên chuyền',
      color: 'text-indigo-600',
      badgeBg: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      borderColor: 'border-indigo-300',
      headerBg: 'bg-indigo-50/70',
      stepNum: 3,
    },
    'May xong': {
      title: '4. May xong',
      desc: 'Đã may xong, KCS là ủi, đóng gói sẵn sàng xuất',
      color: 'text-purple-600',
      badgeBg: 'bg-purple-50 text-purple-700 border-purple-200',
      borderColor: 'border-purple-300',
      headerBg: 'bg-purple-50/70',
      stepNum: 4,
    },
    'Giao hàng': {
      title: '5. Giao hàng',
      desc: 'Đang giao xe hoặc đã giao hàng hoàn tất cho khách',
      color: 'text-emerald-600',
      badgeBg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      borderColor: 'border-emerald-300',
      headerBg: 'bg-emerald-50/70',
      stepNum: 5,
    },
  };

  // Group orders by current stage
  const stageGroups = useMemo(() => {
    const groups: Record<ProductionStage, Order[]> = {
      'Chưa cọc': [],
      'Chưa may': [],
      'Đang may': [],
      'May xong': [],
      'Giao hàng': [],
    };

    filteredOrders.forEach((o) => {
      const stage = getOrderProductionStage(o);
      groups[stage].push(o);
    });

    return groups;
  }, [filteredOrders]);

  // Aggregate pieces by stage across all active orders
  const stageCounts = useMemo(() => {
    const res: Record<ProductionStage, { orders: number; pieces: number }> = {
      'Chưa cọc': { orders: 0, pieces: 0 },
      'Chưa may': { orders: 0, pieces: 0 },
      'Đang may': { orders: 0, pieces: 0 },
      'May xong': { orders: 0, pieces: 0 },
      'Giao hàng': { orders: 0, pieces: 0 },
    };

    activeOrders.forEach((o) => {
      const st = getOrderProductionStage(o);
      res[st].orders += 1;
      const unDelivered = Math.max(0, (o.orderQty || 0) - (o.deliveredQty || 0));
      res[st].pieces += st === 'Giao hàng' ? o.deliveredQty || o.orderQty || 0 : unDelivered || o.orderQty || 0;
    });

    return res;
  }, [activeOrders]);

  // Move stage handler
  const handleMoveStage = async (order: Order, targetStage: ProductionStage) => {
    const updated: Order = {
      ...order,
      productionStage: targetStage,
      updatedAt: new Date().toISOString(),
    };

    // If moved to completed/shipped, sync status if appropriate
    if (targetStage === 'Giao hàng') {
      if (updated.deliveredQty < updated.orderQty && updated.deliveredQty === 0) {
        updated.deliveredQty = updated.orderQty;
      }
      updated.autoStatus = 'Đã giao';
      updated.inputStatus = 'Hoàn thành';
    } else if (targetStage === 'Chưa cọc' || targetStage === 'Chưa may' || targetStage === 'Đang may') {
      updated.autoStatus = 'Đang SX';
      updated.inputStatus = 'Đang SX';
    }

    await onSaveOrder(updated);
  };

  // Open quick delivery dialog
  const handleOpenQuickDelivery = (order: Order) => {
    const remaining = Math.max(0, (order.orderQty || 0) - (order.deliveredQty || 0));
    setQuickDeliveryOrder(order);
    setQuickDeliverQty(remaining > 0 ? remaining : 0);
    setQuickDepositAdd(0);
    setQuickDeliveryNote('');
  };

  const handleConfirmQuickDelivery = async () => {
    if (!quickDeliveryOrder) return;
    setIsSubmittingQuickDelivery(true);
    try {
      const prevDelivered = Number(quickDeliveryOrder.deliveredQty) || 0;
      const newDelivered = prevDelivered + Number(quickDeliverQty);
      const prevDeposit = Number(quickDeliveryOrder.deposit) || 0;
      const newDeposit = prevDeposit + Number(quickDepositAdd);

      const effectiveUnitPrice = quickDeliveryOrder.unitPrice || 0;
      const actualTotal = newDelivered * effectiveUnitPrice;
      const vatAmount = Math.round(actualTotal * (quickDeliveryOrder.vatRate || 0.08));
      const totalWithVat = actualTotal + vatAmount;
      const remainingDebt = Math.max(0, totalWithVat - newDeposit);

      const isCompleted = newDelivered >= quickDeliveryOrder.orderQty;

      const updated: Order = {
        ...quickDeliveryOrder,
        deliveredQty: newDelivered,
        actualTotal,
        vatAmount,
        totalWithVat,
        deposit: newDeposit,
        remainingDebt,
        autoStatus: isCompleted ? 'Đã giao' : 'Đang SX',
        inputStatus: isCompleted ? 'Hoàn thành' : quickDeliveryOrder.inputStatus,
        productionStage: isCompleted ? 'Giao hàng' : 'May xong',
        notes: quickDeliveryNote
          ? `${quickDeliveryOrder.notes || ''} [Giao ${quickDeliverQty}c: ${quickDeliveryNote}]`.trim()
          : quickDeliveryOrder.notes,
        updatedAt: new Date().toISOString(),
      };

      await onSaveOrder(updated);
      setQuickDeliveryOrder(null);
    } finally {
      setIsSubmittingQuickDelivery(false);
    }
  };

  // Group for Timeline view
  const timelineGroups = useMemo(() => {
    const overdue: Order[] = [];
    const dueTodayTomorrow: Order[] = [];
    const dueThisWeek: Order[] = [];
    const upcoming: Order[] = [];
    const completed: Order[] = [];

    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

    filteredOrders.forEach((o) => {
      const stage = getOrderProductionStage(o);
      if (stage === 'Giao hàng' || o.autoStatus === 'Đã giao') {
        completed.push(o);
        return;
      }

      if (o.deadlineWarning === 'Trễ hạn' || (o.deadline && o.deadline < today)) {
        overdue.push(o);
      } else if (o.deadline === today || o.deadline === tomorrow || o.deadlineWarning === 'Sắp tới hạn') {
        dueTodayTomorrow.push(o);
      } else if (o.remainingDays !== undefined && o.remainingDays <= 7) {
        dueThisWeek.push(o);
      } else {
        upcoming.push(o);
      }
    });

    return [
      {
        id: 'overdue',
        title: 'Cần ưu tiên gấp: Trễ hạn',
        color: 'text-rose-600',
        bg: 'bg-rose-50 border-rose-200',
        badgeBg: 'bg-rose-600 text-white',
        orders: overdue,
      },
      {
        id: 'urgent',
        title: 'Hạn giao Hôm nay & Ngày mai',
        color: 'text-amber-600',
        bg: 'bg-amber-50 border-amber-200',
        badgeBg: 'bg-amber-500 text-white',
        orders: dueTodayTomorrow,
      },
      {
        id: 'thisWeek',
        title: 'Hạn giao Trong tuần này',
        color: 'text-blue-600',
        bg: 'bg-blue-50 border-blue-200',
        badgeBg: 'bg-blue-600 text-white',
        orders: dueThisWeek,
      },
      {
        id: 'upcoming',
        title: 'Kế hoạch Tuần tới & Đang may',
        color: 'text-slate-700',
        bg: 'bg-slate-50 border-slate-200',
        badgeBg: 'bg-slate-600 text-white',
        orders: upcoming,
      },
      {
        id: 'completed',
        title: 'Đã hoàn thành & Đã xuất xưởng',
        color: 'text-emerald-600',
        bg: 'bg-emerald-50 border-emerald-200',
        badgeBg: 'bg-emerald-600 text-white',
        orders: completed,
      },
    ];
  }, [filteredOrders]);

  return (
    <div className="p-3 sm:p-5 md:p-6 space-y-5 max-w-7xl mx-auto">
      {/* Header bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
                Tiến Độ Xưởng & Chuyền May
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
                  {filteredOrders.length} đơn
                </span>
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Quản lý công đoạn: Chưa cọc → Chưa may → Đang may → May xong → Giao hàng
              </p>
            </div>
          </div>
        </div>

        {/* View Mode Toggle & Primary Actions */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200">
            <button
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                viewMode === 'kanban'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bảng Chuyền May (Kanban)
            </button>
            <button
              onClick={() => setViewMode('timeline')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                viewMode === 'timeline'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tiến Độ Hạn Chót (Lịch)
            </button>
          </div>

          <button
            onClick={() => onOpenPartialDelivery()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors"
          >
            <Truck className="w-3.5 h-3.5" />
            <span>Xuất Hàng Đợt Lẻ</span>
          </button>
        </div>
      </div>

      {/* Production Stage Metric Cards (5 stations) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
        {PRODUCTION_STAGES.map((stage) => {
          const meta = stageMeta[stage];
          const info = stageCounts[stage];
          return (
            <div
              key={stage}
              className="bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200/90 shadow-2xs hover:border-slate-300 transition-all flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <span className={`text-[11px] font-bold uppercase tracking-wider ${meta.color}`}>
                  {meta.title}
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600">
                  {info.orders} đơn
                </span>
              </div>
              <div className="flex items-baseline justify-between mt-1">
                <span className="text-xl sm:text-2xl font-bold font-mono text-slate-800 tracking-tight">
                  {formatNumber(info.pieces)}
                </span>
                <span className="text-[11px] text-slate-500 font-medium">sản phẩm</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200/90 shadow-2xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {/* Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Tìm mã đơn, tên sản phẩm, khách..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-slate-50/50"
            />
          </div>

          {/* Customer Filter */}
          <div>
            <select
              value={selectedCustomer}
              onChange={(e) => setSelectedCustomer(e.target.value)}
              className="w-full py-2 px-3 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-slate-50/50"
            >
              <option value="ALL">Tất cả khách hàng ({customers.length})</option>
              {customers.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {/* Fabric Source Filter */}
          <div>
            <select
              value={selectedFabricSource}
              onChange={(e) => setSelectedFabricSource(e.target.value)}
              className="w-full py-2 px-3 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-slate-50/50"
            >
              <option value="ALL">Nguồn vải: Tất cả</option>
              <option value="Vải Khách">Vải Khách Cung Cấp</option>
              <option value="Vải Xưởng">Vải Xưởng Tự Mua</option>
            </select>
          </div>

          {/* Urgency Filter */}
          <div>
            <select
              value={selectedUrgency}
              onChange={(e) => setSelectedUrgency(e.target.value)}
              className="w-full py-2 px-3 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-slate-50/50"
            >
              <option value="ALL">Mức độ ưu tiên: Tất cả</option>
              <option value="Trễ hạn">🚨 Đang trễ hạn</option>
              <option value="Sắp tới hạn">⚡ Sắp tới hạn</option>
              <option value="Đúng hạn">✓ Đúng hạn tiến độ</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main View: Kanban or Timeline */}
      {viewMode === 'kanban' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3.5 items-start">
          {PRODUCTION_STAGES.map((stage) => {
            const meta = stageMeta[stage];
            const stageOrders = stageGroups[stage];
            const nextStage = getNextProductionStage(stage);
            const prevStage = getPreviousProductionStage(stage);

            return (
              <div
                key={stage}
                className="bg-slate-50/80 rounded-2xl border border-slate-200/90 flex flex-col min-h-[550px] shadow-2xs overflow-hidden"
              >
                {/* Column Header */}
                <div className={`p-3.5 border-b border-slate-200 ${meta.headerBg}`}>
                  <div className="flex items-center justify-between mb-1">
                    <h3 className={`text-xs font-bold uppercase tracking-wider ${meta.color}`}>
                      {meta.title}
                    </h3>
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200/80 text-slate-700 shadow-2xs">
                      {stageOrders.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">{meta.desc}</p>
                </div>

                {/* Cards Container */}
                <div className="p-2.5 space-y-2.5 flex-1 overflow-y-auto max-h-[750px]">
                  {stageOrders.length === 0 ? (
                    <div className="py-10 text-center text-slate-400 text-xs flex flex-col items-center justify-center gap-1.5">
                      <Scissors className="w-5 h-5 opacity-30 stroke-[1.5]" />
                      <span>Không có đơn ở công đoạn này</span>
                    </div>
                  ) : (
                    stageOrders.map((order) => {
                      const percentDelivered =
                        order.orderQty > 0
                          ? Math.min(100, Math.round((order.deliveredQty / order.orderQty) * 100))
                          : 0;

                      const isUrgent = order.deadlineWarning === 'Trễ hạn';
                      const isUpcoming = order.deadlineWarning === 'Sắp tới hạn';

                      return (
                        <div
                          key={order.id}
                          className="bg-white rounded-xl border border-slate-200/90 hover:border-blue-400 shadow-2xs hover:shadow-xs transition-all p-3 space-y-2.5 group"
                        >
                          {/* Card Header: ID, Customer, Fabric Source */}
                          <div className="flex items-start justify-between gap-1.5">
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono font-bold text-xs text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200/80">
                                  {order.id}
                                </span>
                                <span className="text-[11px] font-semibold text-slate-800 truncate max-w-[120px]">
                                  {order.customerName}
                                </span>
                              </div>
                            </div>

                            {/* Fabric source badge */}
                            <span
                              className={`text-[10px] font-medium px-1.5 py-0.5 rounded-sm border ${
                                order.fabricSource === 'Vải Xưởng'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                              title={order.fabricSource || 'Vải Khách'}
                            >
                              {order.fabricSource === 'Vải Xưởng' ? 'Vải Xưởng' : 'Vải Khách'}
                            </span>
                          </div>

                          {/* Product Details */}
                          <div>
                            <h4 className="text-xs font-bold text-slate-900 leading-snug">
                              {order.productName}
                            </h4>
                            <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                              <span>Chất liệu: <strong className="text-slate-700">{order.material || 'KATE'}</strong></span>
                              <span>•</span>
                              <span>Size: <strong className="text-slate-700">{order.size || 'Freesize'}</strong></span>
                            </div>
                          </div>

                          {/* Progress bar: Delivered vs Ordered */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-500">Tiến độ giao:</span>
                              <span className="font-mono font-semibold text-slate-800">
                                {formatNumber(order.deliveredQty)} / {formatNumber(order.orderQty)} cái ({percentDelivered}%)
                              </span>
                            </div>
                            <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  percentDelivered >= 100
                                    ? 'bg-emerald-500'
                                    : percentDelivered > 50
                                    ? 'bg-blue-500'
                                    : 'bg-amber-500'
                                }`}
                                style={{ width: `${percentDelivered}%` }}
                              />
                            </div>
                          </div>

                          {/* Deadline Urgency & Debt */}
                          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100">
                            <div className="flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-slate-400" />
                              <span
                                className={`font-medium ${
                                  isUrgent
                                    ? 'text-rose-600 font-bold'
                                    : isUpcoming
                                    ? 'text-amber-600 font-semibold'
                                    : 'text-slate-600'
                                }`}
                              >
                                {order.deadline || 'Chưa định hạn'}
                                {isUrgent && ' (Trễ!)'}
                              </span>
                            </div>

                            {order.remainingDebt > 0 && (
                              <span className="text-slate-500 font-mono text-[10px]">
                                Nợ: <strong className="text-rose-600">{formatVND(order.remainingDebt)}</strong>
                              </span>
                            )}
                          </div>

                          {/* Card Action Controls: Advance/Return stage & Quick delivery */}
                          <div className="pt-2 flex items-center justify-between gap-1 border-t border-slate-100">
                            <div className="flex items-center gap-1">
                              {prevStage && (
                                <button
                                  onClick={() => handleMoveStage(order, prevStage)}
                                  title={`Quay lại công đoạn ${prevStage}`}
                                  className="p-1 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
                                >
                                  <ArrowLeft className="w-3.5 h-3.5" />
                                </button>
                              )}

                              <button
                                onClick={() => handleOpenQuickDelivery(order)}
                                title="Ghi nhận xuất đợt / Thu cọc"
                                className="px-2 py-1 rounded-md text-[11px] font-semibold bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors flex items-center gap-1"
                              >
                                <Truck className="w-3 h-3" />
                                <span>Xuất đợt</span>
                              </button>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => onEditOrder(order)}
                                title="Chỉnh sửa chi tiết đơn"
                                className="p-1 rounded-md text-slate-400 hover:text-blue-600 hover:bg-slate-100 transition-colors"
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>

                              {nextStage && (
                                <button
                                  onClick={() => handleMoveStage(order, nextStage)}
                                  title={`Chuyển tiếp sang ${nextStage}`}
                                  className="px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-900 text-white hover:bg-slate-800 transition-colors flex items-center gap-1 shadow-2xs"
                                >
                                  <span>Tiếp</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Timeline View Mode */
        <div className="space-y-4">
          {timelineGroups.map((group) => (
            <div
              key={group.id}
              className={`rounded-2xl border p-4 sm:p-5 ${group.bg} shadow-2xs`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-bold uppercase tracking-wider ${group.color}`}>
                    {group.title}
                  </span>
                  <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded-full ${group.badgeBg}`}>
                    {group.orders.length} đơn
                  </span>
                </div>
              </div>

              {group.orders.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">Không có đơn hàng nào trong nhóm này</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {group.orders.map((order) => {
                    const stage = getOrderProductionStage(order);
                    const meta = stageMeta[stage];
                    const percentDelivered =
                      order.orderQty > 0
                        ? Math.min(100, Math.round((order.deliveredQty / order.orderQty) * 100))
                        : 0;

                    return (
                      <div
                        key={order.id}
                        className="bg-white rounded-xl border border-slate-200/90 p-3.5 shadow-2xs space-y-2 hover:border-slate-300 transition-all"
                      >
                        <div className="flex items-start justify-between">
                          <div>
                            <span className="font-mono font-bold text-xs text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                              {order.id}
                            </span>
                            <span className="ml-1.5 text-xs font-bold text-slate-800">
                              {order.customerName}
                            </span>
                          </div>
                          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${meta.badgeBg}`}>
                            {stage}
                          </span>
                        </div>

                        <div>
                          <div className="text-xs font-bold text-slate-900">{order.productName}</div>
                          <div className="text-[11px] text-slate-500">
                            Số lượng: <strong className="text-slate-800 font-mono">{formatNumber(order.orderQty)}</strong> cái • Đã giao:{' '}
                            <strong className="text-emerald-700 font-mono">{formatNumber(order.deliveredQty)}</strong> cái ({percentDelivered}%)
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-100">
                          <span className="text-slate-500">
                            Hạn giao: <strong className="text-slate-800">{order.deadline || 'N/A'}</strong>
                          </span>
                          <button
                            onClick={() => handleOpenQuickDelivery(order)}
                            className="text-xs font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            <span>Giao hàng</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Quick Single-Order Delivery & Debt Modal */}
      {quickDeliveryOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Ghi Nhận Xuất Hàng & Cọc Nhanh
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Đơn {quickDeliveryOrder.id} - {quickDeliveryOrder.customerName}
                </p>
              </div>
              <button
                onClick={() => setQuickDeliveryOrder(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Sản phẩm:</span>
                  <span className="font-semibold text-slate-900">{quickDeliveryOrder.productName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Tổng đặt:</span>
                  <span className="font-mono font-semibold text-slate-800">
                    {formatNumber(quickDeliveryOrder.orderQty)} cái
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Đã giao trước đó:</span>
                  <span className="font-mono font-semibold text-emerald-700">
                    {formatNumber(quickDeliveryOrder.deliveredQty)} cái
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-200">
                  <span className="text-slate-600 font-medium">Còn lại cần giao:</span>
                  <span className="font-mono font-bold text-blue-700">
                    {formatNumber(Math.max(0, quickDeliveryOrder.orderQty - quickDeliveryOrder.deliveredQty))} cái
                  </span>
                </div>
              </div>

              {/* Number of garments delivering now */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Số lượng xuất xưởng đợt này (cái):
                </label>
                <input
                  type="number"
                  min={0}
                  value={quickDeliverQty}
                  onChange={(e) => setQuickDeliverQty(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              {/* Deposit / Cash collection */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Thu thêm tiền / cọc đợt này (VNĐ):
                </label>
                <input
                  type="number"
                  min={0}
                  step={50000}
                  value={quickDepositAdd}
                  onChange={(e) => setQuickDepositAdd(Number(e.target.value) || 0)}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  Hiện tại đã cọc: {formatVND(quickDeliveryOrder.deposit || 0)} • Còn nợ:{' '}
                  {formatVND(quickDeliveryOrder.remainingDebt || 0)}
                </span>
              </div>

              {/* Notes */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Ghi chú đợt xuất (tùy chọn):
                </label>
                <input
                  type="text"
                  placeholder="Ví dụ: Giao đợt 1 xe grab, khách đã nhận đủ..."
                  value={quickDeliveryNote}
                  onChange={(e) => setQuickDeliveryNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setQuickDeliveryOrder(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isSubmittingQuickDelivery}
                onClick={handleConfirmQuickDelivery}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors disabled:opacity-50"
              >
                {isSubmittingQuickDelivery ? 'Đang cập nhật...' : 'Xác Nhận Xuất Đợt'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
