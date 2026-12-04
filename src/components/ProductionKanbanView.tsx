import { DeliveryVatFields } from './DeliveryVatFields';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Layers,
  Scissors,
  Clock,
  Search,
  ArrowRight,
  ArrowLeft,
  Truck,
  Edit3,
  Banknote,
  CreditCard,
  GripVertical,
  Shirt,
  CheckCircle2,
  X,
  RotateCcw,
  ChevronDown,
  AlertCircle,
} from 'lucide-react';
import { DeliveryRecord, Order, PaymentMethod, ProductionStage } from '../types/order';
import {
  formatVND,
  formatNumber,
  PRODUCTION_STAGES,
  getOrderProductionStage,
  getNextProductionStage,
  getPreviousProductionStage,
  recalculateOrder,
} from '../utils/orderCalculations';
import { CreateDeliveryLineInput } from '../services/deliveryService';
import { PaginationBar, paginateItems } from './PaginationBar';

interface ProductionKanbanViewProps {
  orders: Order[];
  canOverDeliver?: boolean;
  onSaveOrder: (order: Order) => Promise<void>;
  onEditOrder: (order: Order) => void;
  onOpenQuickBill: (order: Order) => void;
  onOpenPartialDelivery: (customerName?: string) => void;
  onNavigateToTab: (tab: any) => void;
  onRecordPayment?: (input: {
    order: Order;
    amount: number;
    method: PaymentMethod;
    paidAt: string;
    note: string;
  }) => Promise<void>;
  onOpenPaymentModal?: (order: Order) => void;
  onCreateDeliveryBatch?: (payload: {
    invoiceRequested?: boolean;
    vatRate?: number;
    deliveryDate: string;
    driverName?: string;
    confirmedBy: string;
    note?: string;
    allowOverDelivery?: boolean;
    lines: CreateDeliveryLineInput[];
  }) => Promise<DeliveryRecord | void>;
}

interface TouchDragState {
  orderId: string;
  sourceStage: ProductionStage;
  x: number;
  y: number;
  width: number;
}

export const ProductionKanbanView: React.FC<ProductionKanbanViewProps> = ({
  orders,
  canOverDeliver = false,
  onSaveOrder,
  onEditOrder,
  onOpenPartialDelivery,
  onRecordPayment,
  onOpenPaymentModal,
  onCreateDeliveryBatch,
}) => {
  const [viewMode, setViewMode] = useState<'kanban' | 'timeline'>('kanban');
  const [mobileStageTab, setMobileStageTab] = useState<ProductionStage>('Đang may');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState('ALL');
  const [selectedFabricSource, setSelectedFabricSource] = useState('ALL');
  const [selectedUrgency, setSelectedUrgency] = useState('ALL');
  const [stagePages, setStagePages] = useState<Record<string, number>>({});
  const [stagePageSizes, setStagePageSizes] = useState<Record<string, number>>({});
  const [timelinePages, setTimelinePages] = useState<Record<string, number>>({});
  const [timelinePageSizes, setTimelinePageSizes] = useState<Record<string, number>>({});

  useEffect(() => {
    setStagePages({});
    setTimelinePages({});
  }, [searchQuery, selectedCustomer, selectedFabricSource, selectedUrgency]);

  // Drag & drop states (desktop HTML5 + touch pointer)
  const [draggedOrderId, setDraggedOrderId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<ProductionStage | null>(null);
  const [touchDrag, setTouchDrag] = useState<TouchDragState | null>(null);
  const touchDragRef = useRef<TouchDragState | null>(null);
  const dragOverStageRef = useRef<ProductionStage | null>(null);

  // Optimistic stage cache & in-flight guard to prevent duplicates/jitter
  const [optimisticStages, setOptimisticStages] = useState<Record<string, ProductionStage>>({});
  const [savingOrderIds, setSavingOrderIds] = useState<Record<string, boolean>>({});
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const [stageMenuOrderId, setStageMenuOrderId] = useState<string | null>(null);

  // Quick single-order delivery dialog
  const [invoiceRequested, setInvoiceRequested] = useState(false);
  const [deliveryVatRate, setDeliveryVatRate] = useState(0.08);
  const [quickDeliveryOrder, setQuickDeliveryOrder] = useState<Order | null>(null);
  const [quickDeliverQty, setQuickDeliverQty] = useState<number>(0);
  const [quickDeliveryDate, setQuickDeliveryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [quickDepositAdd, setQuickDepositAdd] = useState<number>(0);
  const [quickPayMethod, setQuickPayMethod] = useState<PaymentMethod>('Chuyển khoản');
  const [quickDeliveryNote, setQuickDeliveryNote] = useState<string>('');
  const [allowQuickOverDelivery, setAllowQuickOverDelivery] = useState<boolean>(false);
  const [quickDeliveryError, setQuickDeliveryError] = useState<string | null>(null);
  const [isSubmittingQuickDelivery, setIsSubmittingQuickDelivery] = useState(false);

  // Production output / defect / shortage modal
  const [prodTrackingOrder, setProdTrackingOrder] = useState<Order | null>(null);
  const [prodCompletedQty, setProdCompletedQty] = useState<number>(0);
  const [prodDefectQty, setProdDefectQty] = useState<number>(0);
  const [prodNoteInput, setProdNoteInput] = useState<string>('');
  const [isSavingProd, setIsSavingProd] = useState(false);

  const showInlineFeedback = (msg: string) => {
    setSyncFeedback(msg);
    window.setTimeout(() => {
      setSyncFeedback((prev) => (prev === msg ? null : prev));
    }, 2800);
  };

  // Close stage quick-move menu on outside click
  useEffect(() => {
    if (!stageMenuOrderId) return;
    const handleOutside = () => setStageMenuOrderId(null);
    window.addEventListener('click', handleOutside);
    return () => window.removeEventListener('click', handleOutside);
  }, [stageMenuOrderId]);

  // Filter out cancelled orders
  const activeOrders = useMemo(
    () => orders.filter((o) => o.inputStatus !== 'Đã hủy'),
    [orders]
  );

  // Distinct customer list for filter
  const customers = useMemo(() => {
    const set = new Set<string>();
    activeOrders.forEach((o) => {
      if (o.customerName) set.add(o.customerName.trim());
    });
    return Array.from(set).sort();
  }, [activeOrders]);

  // Effective stage helper (respects optimistic move before snapshot returns)
  const getEffectiveStage = (order: Order): ProductionStage => {
    return optimisticStages[order.id] || getOrderProductionStage(order);
  };

  // Apply filters
  const filteredOrders = useMemo(() => {
    return activeOrders.filter((order) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchId = (order.id || '').toLowerCase().includes(q);
        const matchCust = (order.customerName || '').toLowerCase().includes(q);
        const matchProd = (order.productName || '').toLowerCase().includes(q);
        const matchMat = (order.material || '').toLowerCase().includes(q);
        if (!matchId && !matchCust && !matchProd && !matchMat) return false;
      }

      if (selectedCustomer !== 'ALL' && order.customerName !== selectedCustomer) {
        return false;
      }

      if (selectedFabricSource !== 'ALL') {
        const src = order.fabricSource || 'Vải Khách';
        if (src !== selectedFabricSource) return false;
      }

      if (selectedUrgency !== 'ALL') {
        if (selectedUrgency === 'Trễ hạn' && order.deadlineWarning !== 'Trễ hạn') return false;
        if (selectedUrgency === 'Sắp tới hạn' && order.deadlineWarning !== 'Sắp tới hạn') return false;
        if (selectedUrgency === 'Đúng hạn' && order.deadlineWarning !== 'Đúng hạn') return false;
      }

      return true;
    });
  }, [activeOrders, searchQuery, selectedCustomer, selectedFabricSource, selectedUrgency]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    selectedCustomer !== 'ALL' ||
    selectedFabricSource !== 'ALL' ||
    selectedUrgency !== 'ALL';

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedCustomer('ALL');
    setSelectedFabricSource('ALL');
    setSelectedUrgency('ALL');
  };

  // Curated station styling (refined contrast, calm structural surfaces)
  const stageMeta: Record<
    ProductionStage,
    {
      indexLabel: string;
      shortTitle: string;
      title: string;
      desc: string;
      dotColor: string;
      accentText: string;
      topBar: string;
      dropRing: string;
      badgeClass: string;
    }
  > = {
    'Chưa cọc': {
      indexLabel: '01',
      shortTitle: 'Chưa cọc',
      title: 'Chưa cọc',
      desc: 'Chờ xác nhận cọc hoặc kế hoạch lên chuyền',
      dotColor: 'bg-amber-500',
      accentText: 'text-amber-700',
      topBar: 'bg-amber-500',
      dropRing: 'ring-2 ring-amber-400 bg-amber-50/50 border-amber-300',
      badgeClass: 'text-amber-700 bg-amber-50',
    },
    'Chưa may': {
      indexLabel: '02',
      shortTitle: 'Chưa may',
      title: 'Chưa may',
      desc: 'Chuẩn bị vải, phụ liệu & cắt rập chờ chuyền',
      dotColor: 'bg-sky-500',
      accentText: 'text-sky-700',
      topBar: 'bg-sky-500',
      dropRing: 'ring-2 ring-sky-400 bg-sky-50/50 border-sky-300',
      badgeClass: 'text-sky-700 bg-sky-50',
    },
    'Đang may': {
      indexLabel: '03',
      shortTitle: 'Đang may',
      title: 'Đang may',
      desc: 'Đang ráp thân, cổ, mí & hoàn thiện tại xưởng',
      dotColor: 'bg-indigo-600',
      accentText: 'text-indigo-700',
      topBar: 'bg-indigo-600',
      dropRing: 'ring-2 ring-indigo-500 bg-indigo-50/50 border-indigo-300',
      badgeClass: 'text-indigo-700 bg-indigo-50',
    },
    'May xong': {
      indexLabel: '04',
      shortTitle: 'May xong',
      title: 'May xong',
      desc: 'Đã may xong, đang KCS, là ủi & đóng bao',
      dotColor: 'bg-violet-600',
      accentText: 'text-violet-700',
      topBar: 'bg-violet-600',
      dropRing: 'ring-2 ring-violet-500 bg-violet-50/50 border-violet-300',
      badgeClass: 'text-violet-700 bg-violet-50',
    },
    'Giao hàng': {
      indexLabel: '05',
      shortTitle: 'Giao hàng',
      title: 'Giao hàng',
      desc: 'Sẵn sàng xuất xe hoặc đã bàn giao cho khách',
      dotColor: 'bg-emerald-600',
      accentText: 'text-emerald-700',
      topBar: 'bg-emerald-600',
      dropRing: 'ring-2 ring-emerald-500 bg-emerald-50/50 border-emerald-300',
      badgeClass: 'text-emerald-700 bg-emerald-50',
    },
  };

  // Group filtered orders by stage
  const stageGroups = useMemo(() => {
    const groups: Record<ProductionStage, Order[]> = {
      'Chưa cọc': [],
      'Chưa may': [],
      'Đang may': [],
      'May xong': [],
      'Giao hàng': [],
    };
    filteredOrders.forEach((o) => {
      const stage = optimisticStages[o.id] || getOrderProductionStage(o);
      groups[stage].push(o);
    });
    return groups;
  }, [filteredOrders, optimisticStages]);

  // Aggregate summary metrics across filtered orders
  const summaryStats = useMemo(() => {
    let totalPieces = 0;
    let overdueCount = 0;
    filteredOrders.forEach((o) => {
      totalPieces += Number(o.orderQty) || 0;
      if (o.deadlineWarning === 'Trễ hạn' && getEffectiveStage(o) !== 'Giao hàng') {
        overdueCount += 1;
      }
    });
    return { totalOrders: filteredOrders.length, totalPieces, overdueCount };
  }, [filteredOrders, optimisticStages]);

  // Core stage move + immediate DB persistence
  const handleMoveStage = async (order: Order, targetStage: ProductionStage) => {
    const currentStage = getEffectiveStage(order);
    if (currentStage === targetStage) return;
    if (savingOrderIds[order.id]) return;

    // 1. Optimistic update immediately (<16ms UI response)
    setOptimisticStages((prev) => ({ ...prev, [order.id]: targetStage }));
    setSavingOrderIds((prev) => ({ ...prev, [order.id]: true }));
    setStageMenuOrderId(null);

    try {
      const draft: Partial<Order> = {
        ...order,
        productionStage: targetStage,
        updatedAt: new Date().toISOString(),
      };

      // Preserve existing deliveredQty & payment numbers accurately; never fabricate unpaid debt!
      if (targetStage === 'Giao hàng') {
        const isFullyDelivered =
          Number(order.orderQty) > 0 && Number(order.deliveredQty) >= Number(order.orderQty);
        draft.autoStatus = isFullyDelivered ? 'Đã giao' : order.autoStatus || 'Đang SX';
        draft.inputStatus = isFullyDelivered ? 'Hoàn thành' : order.inputStatus || 'Đang SX';
      } else {
        draft.autoStatus = 'Đang SX';
        draft.inputStatus = 'Đang SX';
      }

      const updated = recalculateOrder(draft) as Order;
      await onSaveOrder(updated);
      showInlineFeedback(`Đã chuyển #${order.id} sang "${stageMeta[targetStage].title}" & lưu đồng bộ`);
    } catch (err) {
      // Revert optimistic update on unexpected error
      showInlineFeedback(`Không thể lưu chuyển trạm cho #${order.id}. Vui lòng thử lại.`);
    } finally {
      setOptimisticStages((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      setSavingOrderIds((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
    }
  };

  // --- Desktop HTML5 Drag & Drop Handlers ---
  const handleCardDragStart = (e: React.DragEvent<HTMLDivElement>, order: Order) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', order.id);
    setDraggedOrderId(order.id);
    setStageMenuOrderId(null);
  };

  const handleCardDragEnd = () => {
    setDraggedOrderId(null);
    setDragOverStage(null);
  };

  const handleColumnDragOver = (e: React.DragEvent<HTMLElement>, stage: ProductionStage) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverStage !== stage) {
      setDragOverStage(stage);
    }
  };

  const handleColumnDragLeave = (e: React.DragEvent<HTMLElement>, stage: ProductionStage) => {
    const related = e.relatedTarget as Node | null;
    if (related && e.currentTarget.contains(related)) return;
    if (dragOverStage === stage) {
      setDragOverStage(null);
    }
  };

  const handleColumnDrop = async (e: React.DragEvent<HTMLElement>, targetStage: ProductionStage) => {
    e.preventDefault();
    const orderId = e.dataTransfer.getData('text/plain') || draggedOrderId;
    setDraggedOrderId(null);
    setDragOverStage(null);
    if (!orderId) return;
    const order = activeOrders.find((o) => o.id === orderId);
    if (!order) return;
    await handleMoveStage(order, targetStage);
  };

  // --- Mobile & Tablet Touch/Pointer Drag & Drop Handlers ---
  const handleGripPointerDown = (e: React.PointerEvent<HTMLButtonElement>, order: Order) => {
    // Let desktop mouse use native HTML5 drag on the card seamlessly
    if (e.pointerType === 'mouse') return;

    e.preventDefault();
    e.stopPropagation();
    const cardEl = e.currentTarget.closest('[data-kanban-card]') as HTMLElement | null;
    const cardWidth = cardEl ? cardEl.getBoundingClientRect().width : 280;
    const sourceStage = getEffectiveStage(order);

    const initialState: TouchDragState = {
      orderId: order.id,
      sourceStage,
      x: e.clientX,
      y: e.clientY,
      width: Math.min(cardWidth, 320),
    };
    touchDragRef.current = initialState;
    setTouchDrag(initialState);
    setDraggedOrderId(order.id);
    setStageMenuOrderId(null);

    const detectDropStage = (clientX: number, clientY: number): ProductionStage | null => {
      const els = document.elementsFromPoint(clientX, clientY);
      for (const el of els) {
        const attr = (el as HTMLElement).getAttribute?.('data-kanban-stage');
        if (attr && PRODUCTION_STAGES.includes(attr as ProductionStage)) {
          return attr as ProductionStage;
        }
      }
      return null;
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (!touchDragRef.current) return;
      const nextState: TouchDragState = {
        ...touchDragRef.current,
        x: moveEvent.clientX,
        y: moveEvent.clientY,
      };
      touchDragRef.current = nextState;
      setTouchDrag(nextState);

      const hoveredStage = detectDropStage(moveEvent.clientX, moveEvent.clientY);
      if (dragOverStageRef.current !== hoveredStage) {
        dragOverStageRef.current = hoveredStage;
        setDragOverStage(hoveredStage);
      }
    };

    const finishPointerDrag = async (upEvent: PointerEvent) => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishPointerDrag);
      window.removeEventListener('pointercancel', finishPointerDrag);

      const active = touchDragRef.current;
      const dropStage = detectDropStage(upEvent.clientX, upEvent.clientY) || dragOverStageRef.current;

      touchDragRef.current = null;
      dragOverStageRef.current = null;
      setTouchDrag(null);
      setDraggedOrderId(null);
      setDragOverStage(null);

      if (active && dropStage && dropStage !== active.sourceStage) {
        const targetOrder = activeOrders.find((o) => o.id === active.orderId);
        if (targetOrder) {
          // If mobile view is active, switch tab to the destination stage so user sees it land!
          setMobileStageTab(dropStage);
          await handleMoveStage(targetOrder, dropStage);
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', finishPointerDrag);
    window.addEventListener('pointercancel', finishPointerDrag);
  };

  const handleOpenProdTracking = (order: Order) => {
    setProdTrackingOrder(order);
    setProdCompletedQty(Number(order.producedQty ?? order.deliveredQty ?? 0));
    setProdDefectQty(Number(order.defectQty ?? 0));
    setProdNoteInput(order.productionNote || '');
  };

  const handleSaveProdTracking = async () => {
    if (!prodTrackingOrder) return;
    setIsSavingProd(true);
    try {
      const cleanProduced = Math.max(0, Math.round(Number(prodCompletedQty) || 0));
      const cleanDefect = Math.min(cleanProduced, Math.max(0, Math.round(Number(prodDefectQty) || 0)));
      const cleanPassed = Math.max(0, cleanProduced - cleanDefect);
      const cleanShortage = Math.max(0, (Number(prodTrackingOrder.orderQty) || 0) - cleanPassed);
      const updated = recalculateOrder({
        ...prodTrackingOrder,
        producedQty: cleanProduced,
        defectQty: cleanDefect,
        passedQty: cleanPassed,
        shortageQty: cleanShortage,
        productionNote: prodNoteInput.trim(),
        updatedAt: new Date().toISOString(),
      }) as Order;
      await onSaveOrder(updated);
      showInlineFeedback(
        `Đã cập nhật sản lượng #${prodTrackingOrder.id}: May ${cleanProduced}, Đạt ${cleanPassed}, Lỗi ${cleanDefect}, Thiếu ${cleanShortage}`
      );
      setProdTrackingOrder(null);
    } finally {
      setIsSavingProd(false);
    }
  };

  // Quick delivery modal handlers
  const handleOpenQuickDelivery = (order: Order) => {
    if (Array.isArray(order.items) && order.items.length > 0) {
      onOpenPartialDelivery(order.customerName);
      return;
    }
    const remaining = Math.max(0, (order.orderQty || 0) - (order.deliveredQty || 0));
    setQuickDeliveryOrder(order);
    setInvoiceRequested(false);
    setDeliveryVatRate(0.08);
    setQuickDeliverQty(remaining > 0 ? remaining : 0);
    setQuickDepositAdd(0);
    setQuickPayMethod(order.customerType === 'Khách Lẻ' ? 'Tiền mặt' : 'Chuyển khoản');
    setQuickDeliveryNote('');
    setAllowQuickOverDelivery(false);
    setQuickDeliveryError(null);
  };

  const handleConfirmQuickDelivery = async () => {
    if (!quickDeliveryOrder) return;
    const deliverNow = Number(quickDeliverQty) || 0;
    const remainingAllowed = Math.max(
      0,
      (Number(quickDeliveryOrder.orderQty) || 0) - (Number(quickDeliveryOrder.deliveredQty) || 0)
    );
    if (deliverNow <= 0) {
      setQuickDeliveryError('Vui lòng nhập số lượng xuất đợt này lớn hơn 0.');
      return;
    }
    if (deliverNow > remainingAllowed && !allowQuickOverDelivery) {
      setQuickDeliveryError(
        `Không thể giao ${deliverNow} cái (vượt SL còn lại ${remainingAllowed} cái). Nếu khách đặt bổ sung hoặc lấy hàng dư kho, hãy tick xác nhận bên dưới!`
      );
      return;
    }

    setQuickDeliveryError(null);
    setIsSubmittingQuickDelivery(true);
    try {
      const prevDelivered = Number(quickDeliveryOrder.deliveredQty) || 0;
      const newDelivered = prevDelivered + deliverNow;
      const isCompleted = newDelivered >= quickDeliveryOrder.orderQty;
      const refreshedOrder = recalculateOrder({
        ...quickDeliveryOrder,
        deliveredQty: newDelivered,
        autoStatus: isCompleted ? 'Đã giao' : 'Đang SX',
        inputStatus: isCompleted ? 'Hoàn thành' : quickDeliveryOrder.inputStatus,
        productionStage: isCompleted ? 'Giao hàng' : 'May xong',
      }) as Order;

      if (
        onCreateDeliveryBatch &&
        deliverNow > 0 &&
        !(Array.isArray(quickDeliveryOrder.items) && quickDeliveryOrder.items.length > 0)
      ) {
        await onCreateDeliveryBatch({
          deliveryDate: quickDeliveryDate,
          invoiceRequested,
          vatRate: deliveryVatRate,
          confirmedBy: 'Quản lý chuyền',
          note: quickDeliveryNote || `Xuất nhanh từ Kanban (${deliverNow} cái)`,
          allowOverDelivery: allowQuickOverDelivery && deliverNow > remainingAllowed,
          lines: [{ orderId: quickDeliveryOrder.id, deliverQty: deliverNow }],
        });

        if (quickDepositAdd > 0 && onRecordPayment) {
          await onRecordPayment({
            order: refreshedOrder,
            amount: Number(quickDepositAdd),
            method: quickPayMethod,
            paidAt: new Date().toISOString(),
            note: quickDeliveryNote
              ? `Thu tiền khi xuất hàng (${deliverNow} cái): ${quickDeliveryNote}`
              : `Thu tiền khi xuất hàng (${deliverNow} cái)`,
          });
        }
        setQuickDeliveryOrder(null);
        return;
      }

      const updated = recalculateOrder({
        ...refreshedOrder,
        notes: quickDeliveryNote
          ? `${quickDeliveryOrder.notes || ''} [Giao ${deliverNow}c: ${quickDeliveryNote}]`.trim()
          : quickDeliveryOrder.notes,
        updatedAt: new Date().toISOString(),
      }) as Order;

      await onSaveOrder(updated);
      if (quickDepositAdd > 0 && onRecordPayment) {
        await onRecordPayment({
          order: updated,
          amount: Number(quickDepositAdd),
          method: quickPayMethod,
          paidAt: new Date().toISOString(),
          note: quickDeliveryNote
            ? `Thu tiền khi xuất hàng (${deliverNow} cái): ${quickDeliveryNote}`
            : `Thu tiền khi xuất hàng (${deliverNow} cái)`,
        });
      }
      setQuickDeliveryOrder(null);
    } catch (err: any) {
      setQuickDeliveryError(err?.message || 'Không thể ghi nhận đợt xuất hàng.');
    } finally {
      setIsSubmittingQuickDelivery(false);
    }
  };

  // Timeline grouping
  const timelineGroups = useMemo(() => {
    const overdue: Order[] = [];
    const dueTodayTomorrow: Order[] = [];
    const dueThisWeek: Order[] = [];
    const upcoming: Order[] = [];
    const completed: Order[] = [];

    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

    filteredOrders.forEach((o) => {
      const stage = getEffectiveStage(o);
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
        title: 'Ưu tiên gấp: Đang trễ hạn',
        accent: 'text-rose-700',
        surface: 'bg-rose-50/50 border-rose-200',
        orders: overdue,
      },
      {
        id: 'urgent',
        title: 'Hạn giao Hôm nay & Ngày mai',
        accent: 'text-amber-700',
        surface: 'bg-amber-50/50 border-amber-200',
        orders: dueTodayTomorrow,
      },
      {
        id: 'thisWeek',
        title: 'Hạn giao Trong tuần này',
        accent: 'text-blue-700',
        surface: 'bg-blue-50/40 border-blue-200',
        orders: dueThisWeek,
      },
      {
        id: 'upcoming',
        title: 'Kế hoạch Tuần tới & Đang may',
        accent: 'text-slate-700',
        surface: 'bg-slate-50 border-slate-200',
        orders: upcoming,
      },
      {
        id: 'completed',
        title: 'Đã hoàn thành & Giao hàng',
        accent: 'text-emerald-700',
        surface: 'bg-emerald-50/40 border-emerald-200',
        orders: completed,
      },
    ];
  }, [filteredOrders, optimisticStages]);

  const touchDraggedOrder = touchDrag ? activeOrders.find((o) => o.id === touchDrag.orderId) : null;

  const renderOrderCard = (order: Order, stage: ProductionStage) => {
    const nextStage = getNextProductionStage(stage);
    const prevStage = getPreviousProductionStage(stage);
    const isDragged = draggedOrderId === order.id;
    const isSaving = Boolean(savingOrderIds[order.id]);
    const isUrgent = order.deadlineWarning === 'Trễ hạn' && stage !== 'Giao hàng';
    const isUpcoming = order.deadlineWarning === 'Sắp tới hạn' && stage !== 'Giao hàng';

    const percentDelivered =
      order.orderQty > 0
        ? Math.min(100, Math.round((Number(order.deliveredQty) / Number(order.orderQty)) * 100))
        : 0;
    const isStageMenuOpen = stageMenuOrderId === order.id;

    return (
      <div
        key={order.id}
        data-kanban-card={order.id}
        draggable={!isSaving}
        onDragStart={(e) => handleCardDragStart(e, order)}
        onDragEnd={handleCardDragEnd}
        className={`relative bg-white rounded-xl border p-3 space-y-2.5 select-none transition-all duration-150 ${
          isDragged
            ? 'opacity-40 scale-[0.98] border-blue-400 shadow-none ring-2 ring-blue-300/60'
            : 'border-slate-200/90 hover:border-slate-300 hover:shadow-md cursor-grab active:cursor-grabbing'
        } ${isSaving ? 'opacity-75' : ''}`}
      >
        {/* Top Row: Drag Grip + Order ID / Customer + Deadline */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-1.5 min-w-0">
            <button
              type="button"
              onPointerDown={(e) => handleGripPointerDown(e, order)}
              title="Kéo để chuyển công đoạn (hỗ trợ cảm ứng & chuột)"
              aria-label={`Kéo thẻ đơn ${order.id}`}
              className="mt-0.5 p-1 -ml-1 rounded text-slate-300 hover:text-slate-600 hover:bg-slate-100 touch-none cursor-grab active:cursor-grabbing shrink-0"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs leading-tight">
                <span className="font-mono font-bold text-blue-700 tabular-nums shrink-0">
                  #{order.id}
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="font-semibold text-slate-900 truncate">
                  {order.customerName}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5 truncate">
                <span>{order.customerType || 'Khách Sỉ'}</span>
                <span aria-hidden="true">·</span>
                <span>{order.fabricSource === 'Vải Xưởng' ? 'Vải Xưởng' : 'Vải Khách'}</span>
              </div>
            </div>
          </div>

          <span
            className={`text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${
              isUrgent
                ? 'text-rose-600 font-bold'
                : isUpcoming
                ? 'text-amber-600 font-semibold'
                : 'text-slate-400'
            }`}
          >
            {isUrgent ? 'Trễ hạn' : order.deadline ? order.deadline.slice(5).split('-').reverse().join('/') : '—'}
          </span>
        </div>

        {/* Product Info Row */}
        <div className="flex items-center gap-2.5">
          {order.productImage ? (
            <img
              src={order.productImage}
              alt={order.productName}
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-50"
            />
          ) : (
            <div className="w-11 h-11 rounded-lg bg-slate-100 border border-slate-200/80 text-slate-400 flex items-center justify-center shrink-0">
              <Shirt className="w-5 h-5" />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <h4 className="text-[13px] font-semibold text-slate-900 leading-snug line-clamp-2">
              {order.productName}
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              {order.material || 'Vải chuẩn'}
              <span className="mx-1" aria-hidden="true">·</span>
              Sz {order.size || 'Free'}
            </p>
          </div>
        </div>

        {/* Delivery Progress & Debt Line */}
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-[11px] tabular-nums">
            <span className="text-slate-500">
              Giao <strong className="font-mono text-slate-800">{formatNumber(order.deliveredQty)}</strong>/{formatNumber(order.orderQty)} cái
            </span>
            {order.remainingDebt > 0 ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenPaymentModal?.(order);
                }}
                className="font-mono font-semibold text-rose-600 hover:text-rose-700 hover:underline cursor-pointer"
                title="Bấm để thu tiền đơn này"
              >
                Nợ {formatVND(order.remainingDebt)}
              </button>
            ) : (
              <span className="text-[11px] font-medium text-emerald-700">
                {Number(order.deliveredQty) > 0 ? 'Đã thu đủ' : 'Chưa phát sinh nợ'}
              </span>
            )}
          </div>

          <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                percentDelivered >= 100
                  ? 'bg-emerald-500'
                  : percentDelivered > 0
                  ? 'bg-blue-600'
                  : 'bg-slate-200'
              }`}
              style={{ width: `${Math.max(percentDelivered > 0 ? 6 : 0, percentDelivered)}%` }}
            />
          </div>

          {((order.producedQty || 0) > 0 || (order.defectQty || 0) > 0) && (() => {
            const passed = order.passedQty ?? Math.max(0, (order.producedQty || 0) - (order.defectQty || 0));
            const shortage = order.shortageQty ?? Math.max(0, (order.orderQty || 0) - passed);
            const excess = order.overProducedQty ?? Math.max(0, passed - (order.orderQty || 0));
            return (
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono tabular-nums text-slate-600 pt-0.5">
                <span>Đạt: <strong className="text-indigo-700">{formatNumber(passed)}</strong>/{formatNumber(order.producedQty || 0)}</span>
                <span>Lỗi: <strong className={(order.defectQty || 0) > 0 ? 'text-rose-600' : 'text-slate-600'}>{formatNumber(order.defectQty || 0)}</strong></span>
                {excess > 0 ? (
                  <span>Dư kho: <strong className="text-teal-700">+{formatNumber(excess)}</strong></span>
                ) : (
                  <span>Thiếu: <strong className="text-amber-700">{formatNumber(shortage)}</strong></span>
                )}
              </div>
            );
          })()}
        </div>

        {/* Footer Action Bar */}
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            {prevStage && (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => handleMoveStage(order, prevStage)}
                title={`Lùi về: ${prevStage}`}
                className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-40"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Quick Stage Selector Dropdown (great for Mobile & jumping across non-adjacent columns) */}
            <div className="relative">
              <button
                type="button"
                disabled={isSaving}
                onClick={(e) => {
                  e.stopPropagation();
                  setStageMenuOrderId(isStageMenuOpen ? null : order.id);
                }}
                title="Chọn nhanh công đoạn chuyển tới"
                className="h-7 px-2 rounded-lg text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Chuyển</span>
                <ChevronDown className="w-3 h-3 text-slate-500" />
              </button>

              {isStageMenuOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute left-0 bottom-full mb-1.5 w-44 bg-white rounded-xl shadow-xl border border-slate-200 py-1 z-40 text-xs animate-in fade-in zoom-in-95 duration-100"
                >
                  <div className="px-2.5 py-1 text-[10px] font-semibold text-slate-400 border-b border-slate-100">
                    Chuyển #{order.id} sang:
                  </div>
                  {PRODUCTION_STAGES.map((st) => {
                    const isCurrent = st === stage;
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={isCurrent}
                        onClick={() => handleMoveStage(order, st)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 text-left transition-colors ${
                          isCurrent
                            ? 'bg-blue-50 text-blue-700 font-semibold cursor-default'
                            : 'text-slate-700 hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${stageMeta[st].dotColor}`} />
                          <span>{stageMeta[st].indexLabel}. {stageMeta[st].title}</span>
                        </span>
                        {isCurrent && <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleOpenQuickDelivery(order)}
              title="Xuất hàng đợt này"
              className="h-7 px-2 rounded-lg text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Truck className="w-3 h-3" />
              <span>Xuất</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleOpenProdTracking(order)}
              title="Cập nhật SL hoàn thành SX, hàng lỗi & thiếu"
              className="h-7 px-2 rounded-lg text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Scissors className="w-3 h-3" />
              <span>SX</span>
            </button>
            <button
              type="button"
              onClick={() => onEditOrder(order)}
              title="Xem & sửa chi tiết đơn"
              className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>

            {nextStage && (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => handleMoveStage(order, nextStage)}
                title={`Chuyển tiếp sang: ${nextStage}`}
                className="h-7 px-2.5 rounded-lg text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-white inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40"
              >
                <span>Tiếp</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="p-3 sm:p-5 lg:p-6 space-y-4 max-w-[1600px] mx-auto">
      {/* Unified Header & Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Tiến Độ Chuyền May & Công Đoạn
                </h1>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5 tabular-nums">
                  <span>
                    <strong className="font-mono text-slate-800">{summaryStats.totalOrders}</strong> đơn đang theo dõi
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    <strong className="font-mono text-slate-800">{formatNumber(summaryStats.totalPieces)}</strong> sản phẩm
                  </span>
                  {summaryStats.overdueCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-rose-600 font-semibold inline-flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5" />
                        {summaryStats.overdueCount} đơn trễ hạn
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {syncFeedback && (
              <div className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium inline-flex items-center gap-1.5 animate-in fade-in">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>{syncFeedback}</span>
              </div>
            )}

            <div className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200/80">
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  viewMode === 'kanban'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Bảng Kéo Thả
              </button>
              <button
                type="button"
                onClick={() => setViewMode('timeline')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  viewMode === 'timeline'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Lịch Hạn Giao
              </button>
            </div>

            <button
              type="button"
              onClick={() => onOpenPartialDelivery()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Truck className="w-3.5 h-3.5" />
              <span>Xuất Hàng Đợt Lẻ</span>
            </button>
          </div>
        </div>

        {/* Compact Filter Row + Drag & Drop Guide */}
        <div className="pt-3 border-t border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 flex-1">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Tìm mã đơn, tên mẫu, khách..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-slate-50 focus:bg-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={selectedCustomer}
              onChange={(e) => setSelectedCustomer(e.target.value)}
              className="w-full py-1.5 px-2.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-slate-50 focus:bg-white"
            >
              <option value="ALL">Tất cả khách hàng ({customers.length})</option>
              {customers.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={selectedFabricSource}
              onChange={(e) => setSelectedFabricSource(e.target.value)}
              className="w-full py-1.5 px-2.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-slate-50 focus:bg-white"
            >
              <option value="ALL">Nguồn vải: Tất cả</option>
              <option value="Vải Khách">Vải Khách Cung Cấp</option>
              <option value="Vải Xưởng">Vải Xưởng Tự Mua</option>
            </select>

            <div className="flex items-center gap-1.5">
              <select
                value={selectedUrgency}
                onChange={(e) => setSelectedUrgency(e.target.value)}
                className="w-full py-1.5 px-2.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-slate-50 focus:bg-white"
              >
                <option value="ALL">Tiến độ: Tất cả</option>
                <option value="Trễ hạn">Đang trễ hạn</option>
                <option value="Sắp tới hạn">Sắp tới hạn</option>
                <option value="Đúng hạn">Đúng hạn</option>
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  title="Xóa bộ lọc"
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 shrink-0">
            <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>Kéo thả thẻ giữa 5 cột để cập nhật & tự động lưu ngay</span>
          </div>
        </div>
      </div>

      {/* Main Board */}
      {viewMode === 'kanban' ? (
        <>
          {/* Mobile Stage Switcher & Touch Drop Targets (< 768px) */}
          <div className="md:hidden sticky top-0 z-20 bg-slate-50/95 backdrop-blur-sm py-1.5 -mx-3 px-3 border-b border-slate-200/80">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {PRODUCTION_STAGES.map((stage) => {
                const meta = stageMeta[stage];
                const count = stageGroups[stage].length;
                const isSelected = mobileStageTab === stage;
                const isDropHovered = dragOverStage === stage;

                return (
                  <button
                    key={stage}
                    type="button"
                    data-kanban-stage={stage}
                    onClick={() => setMobileStageTab(stage)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 border transition-all cursor-pointer ${
                      isDropHovered
                        ? 'bg-blue-600 text-white border-blue-600 scale-105 shadow-md'
                        : isSelected
                        ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isDropHovered || isSelected ? 'bg-white' : meta.dotColor
                      }`}
                    />
                    <span>{meta.shortTitle}</span>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        isDropHovered || isSelected ? 'text-slate-200' : 'text-slate-400'
                      }`}
                    >
                      ({count})
                    </span>
                  </button>
                );
              })}
            </div>
            {touchDrag && (
              <div className="text-[11px] font-medium text-blue-700 text-center pt-1">
                Kéo tới tên trạm phía trên rồi thả tay để chuyển công đoạn
              </div>
            )}
          </div>

          {/* Mobile Single Active Column (< 768px) */}
          <div className="md:hidden">
            {(() => {
              const stage = mobileStageTab;
              const meta = stageMeta[stage];
              const stageOrders = stageGroups[stage];
              const stagePieces = stageOrders.reduce((s, o) => s + (Number(o.orderQty) || 0), 0);
              const isDropTarget = dragOverStage === stage && draggedOrderId !== null;

              return (
                <div
                  data-kanban-stage={stage}
                  onDragOver={(e) => handleColumnDragOver(e, stage)}
                  onDragLeave={(e) => handleColumnDragLeave(e, stage)}
                  onDrop={(e) => handleColumnDrop(e, stage)}
                  className={`rounded-2xl border transition-all overflow-hidden ${
                    isDropTarget
                      ? meta.dropRing
                      : 'bg-slate-100/80 border-slate-200/90'
                  }`}
                >
                  <div className={`h-1 w-full ${meta.topBar}`} />
                  <div className="p-3.5 bg-white/80 border-b border-slate-200/80 flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-slate-400">
                          {meta.indexLabel}
                        </span>
                        <h3 className={`text-sm font-bold ${meta.accentText}`}>{meta.title}</h3>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{meta.desc}</p>
                    </div>
                    <div className="text-right font-mono tabular-nums text-xs">
                      <div className="font-bold text-slate-900">{stageOrders.length} đơn</div>
                      <div className="text-[11px] text-slate-500">{formatNumber(stagePieces)} cái</div>
                    </div>
                  </div>

                  <div className="p-2.5 space-y-2.5 min-h-[260px]">
                    {stageOrders.length === 0 ? (
                      <div className="py-12 text-center text-slate-400 text-xs flex flex-col items-center justify-center gap-2 border border-dashed border-slate-300 rounded-xl bg-white/50">
                        <Scissors className="w-5 h-5 opacity-40" />
                        <span>Chưa có đơn hàng ở công đoạn này</span>
                      </div>
                    ) : (
                      paginateItems(
                        stageOrders,
                        stagePages[stage] || 1,
                        stagePageSizes[stage] || 20
                      ).pagedItems.map((order) => renderOrderCard(order, stage))
                    )}
                  </div>
                  {stageOrders.length > 10 && (
                    <PaginationBar
                      compact
                      totalItems={stageOrders.length}
                      currentPage={
                        paginateItems(
                          stageOrders,
                          stagePages[stage] || 1,
                          stagePageSizes[stage] || 20
                        ).validPage
                      }
                      pageSize={stagePageSizes[stage] || 20}
                      onPageChange={(page) => setStagePages((p) => ({ ...p, [stage]: page }))}
                      onPageSizeChange={(size) => {
                        setStagePageSizes((s) => ({ ...s, [stage]: size }));
                        setStagePages((p) => ({ ...p, [stage]: 1 }));
                      }}
                      itemLabel="đơn"
                    />
                  )}
                </div>
              );
            })()}
          </div>

          {/* Tablet & Desktop Multi-Column Kanban Board (>= 768px) */}
          <div className="hidden md:flex xl:grid xl:grid-cols-5 gap-3.5 overflow-x-auto xl:overflow-visible pb-3 snap-x snap-mandatory items-start">
            {PRODUCTION_STAGES.map((stage) => {
              const meta = stageMeta[stage];
              const stageOrders = stageGroups[stage];
              const stagePieces = stageOrders.reduce((s, o) => s + (Number(o.orderQty) || 0), 0);
              const draggedOrder = draggedOrderId
                ? activeOrders.find((o) => o.id === draggedOrderId)
                : null;
              const isFromDifferentStage =
                draggedOrder && getEffectiveStage(draggedOrder) !== stage;
              const isDropActive = dragOverStage === stage && isFromDifferentStage;

              return (
                <section
                  key={stage}
                  data-kanban-stage={stage}
                  onDragOver={(e) => handleColumnDragOver(e, stage)}
                  onDragLeave={(e) => handleColumnDragLeave(e, stage)}
                  onDrop={(e) => handleColumnDrop(e, stage)}
                  className={`min-w-[272px] xl:min-w-0 flex-1 snap-start rounded-2xl border flex flex-col transition-all duration-150 overflow-hidden ${
                    isDropActive
                      ? meta.dropRing
                      : isFromDifferentStage
                      ? 'bg-slate-100/90 border-dashed border-slate-300'
                      : 'bg-slate-100/75 border-slate-200/90'
                  }`}
                >
                  {/* Slim Stage Indicator Bar */}
                  <div className={`h-1 w-full ${meta.topBar}`} />

                  {/* Column Header */}
                  <div className="px-3.5 py-3 bg-white/85 border-b border-slate-200/80">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[11px] font-bold text-slate-400 shrink-0">
                          {meta.indexLabel}
                        </span>
                        <h3 className={`text-[13px] font-bold truncate ${meta.accentText}`}>
                          {meta.title}
                        </h3>
                      </div>
                      <span className="font-mono text-xs font-bold tabular-nums text-slate-700 shrink-0">
                        {stageOrders.length}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-slate-500">
                      <span className="truncate">{meta.desc}</span>
                      <span className="font-mono tabular-nums shrink-0 text-slate-600">
                        {formatNumber(stagePieces)}c
                      </span>
                    </div>
                  </div>

                  {/* Drop Target Visual Indicator */}
                  {isDropActive && (
                    <div className="mx-2.5 mt-2.5 py-2 px-3 rounded-xl border border-dashed border-blue-400 bg-blue-50 text-blue-700 text-xs font-semibold text-center animate-in fade-in duration-100">
                      Thả đơn #{draggedOrder?.id} vào "{meta.title}"
                    </div>
                  )}

                  {/* Cards List */}
                  <div className="p-2.5 space-y-2.5 flex-1 min-h-[460px] max-h-[calc(100vh-290px)] overflow-y-auto">
                    {stageOrders.length === 0 ? (
                      <div
                        className={`h-44 rounded-xl border border-dashed flex flex-col items-center justify-center gap-1.5 text-xs transition-colors ${
                          isDropActive
                            ? 'border-blue-400 bg-blue-50/60 text-blue-700 font-medium'
                            : 'border-slate-300/80 bg-white/40 text-slate-400'
                        }`}
                      >
                        <Scissors className="w-4 h-4 opacity-40" />
                        <span>{isDropActive ? 'Thả thẻ vào đây' : 'Trống'}</span>
                      </div>
                    ) : (
                      paginateItems(
                        stageOrders,
                        stagePages[stage] || 1,
                        stagePageSizes[stage] || 20
                      ).pagedItems.map((order) => renderOrderCard(order, stage))
                    )}
                  </div>
                  {stageOrders.length > 10 && (
                    <PaginationBar
                      compact
                      totalItems={stageOrders.length}
                      currentPage={
                        paginateItems(
                          stageOrders,
                          stagePages[stage] || 1,
                          stagePageSizes[stage] || 20
                        ).validPage
                      }
                      pageSize={stagePageSizes[stage] || 20}
                      onPageChange={(page) => setStagePages((p) => ({ ...p, [stage]: page }))}
                      onPageSizeChange={(size) => {
                        setStagePageSizes((s) => ({ ...s, [stage]: size }));
                        setStagePages((p) => ({ ...p, [stage]: 1 }));
                      }}
                      itemLabel="đơn"
                    />
                  )}
                </section>
              );
            })}
          </div>
        </>
      ) : (
        /* Timeline View Mode */
        <div className="space-y-4">
          {timelineGroups.map((group) => (
            <div
              key={group.id}
              className={`rounded-2xl border p-4 sm:p-5 ${group.surface}`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <span className={group.accent}>{group.title}</span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {group.orders.length} đơn
                  </span>
                </div>
              </div>

              {group.orders.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">Không có đơn hàng nào trong nhóm này</p>
              ) : (() => {
                const tlSize = timelinePageSizes[group.id] || 10;
                const tlSlice = paginateItems(group.orders, timelinePages[group.id] || 1, tlSize);
                return (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {tlSlice.pagedItems.map((order) => {
                      const stage = getEffectiveStage(order);
                      const meta = stageMeta[stage];
                      const percentDelivered =
                        order.orderQty > 0
                          ? Math.min(100, Math.round((order.deliveredQty / order.orderQty) * 100))
                          : 0;

                      return (
                        <div
                          key={order.id}
                          className="bg-white rounded-xl border border-slate-200/90 p-3.5 space-y-2.5 hover:border-slate-300 transition-all"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-xs">
                                <span className="font-mono font-bold text-blue-700">#{order.id}</span>
                                <span className="text-slate-300" aria-hidden="true">·</span>
                                <span className="font-semibold text-slate-900 truncate">{order.customerName}</span>
                              </div>
                            </div>
                            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md shrink-0 ${meta.badgeClass}`}>
                              {meta.indexLabel}. {stage}
                            </span>
                          </div>

                          <div>
                            <div className="text-[13px] font-semibold text-slate-900 truncate">{order.productName}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                              Đặt <strong className="font-mono text-slate-800">{formatNumber(order.orderQty)}</strong> cái
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              Đã giao <strong className="font-mono text-emerald-700">{formatNumber(order.deliveredQty)}</strong> ({percentDelivered}%)
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[11px] pt-2 border-t border-slate-100">
                            <span className="text-slate-500 flex items-center gap-1 font-mono tabular-nums">
                              <Clock className="w-3.5 h-3.5 text-slate-400" />
                              <span>Hạn: {order.deadline || '—'}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => handleOpenQuickDelivery(order)}
                              className="text-xs font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Truck className="w-3.5 h-3.5" />
                              <span>Xuất hàng</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {tlSlice.totalItems > 10 && (
                    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                      <PaginationBar
                        compact
                        totalItems={tlSlice.totalItems}
                        currentPage={tlSlice.validPage}
                        pageSize={tlSize}
                        onPageChange={(page) => setTimelinePages((p) => ({ ...p, [group.id]: page }))}
                        onPageSizeChange={(size) => {
                          setTimelinePageSizes((s) => ({ ...s, [group.id]: size }));
                          setTimelinePages((p) => ({ ...p, [group.id]: 1 }));
                        }}
                        itemLabel="đơn hàng"
                      />
                    </div>
                  )}
                </div>
                );
              })()}
            </div>
          ))}
        </div>
      )}

      {/* Floating Touch Drag Ghost Preview (for Mobile/Tablet touchscreen dragging) */}
      {touchDrag && touchDraggedOrder && (
        <div
          className="fixed z-50 pointer-events-none bg-white rounded-xl border-2 border-blue-500 shadow-2xl p-3 space-y-1.5 opacity-95"
          style={{
            left: Math.max(12, Math.min(window.innerWidth - touchDrag.width - 12, touchDrag.x - touchDrag.width / 2)),
            top: Math.max(12, touchDrag.y - 42),
            width: touchDrag.width,
          }}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono font-bold text-blue-700">#{touchDraggedOrder.id}</span>
            <span className="font-semibold text-slate-700 truncate max-w-[160px]">
              {touchDraggedOrder.customerName}
            </span>
          </div>
          <div className="text-xs font-semibold text-slate-900 truncate">
            {touchDraggedOrder.productName}
          </div>
          {dragOverStage && dragOverStage !== touchDrag.sourceStage && (
            <div className="text-[11px] font-semibold text-blue-700 pt-1 border-t border-slate-100">
              → Thả để chuyển sang: {stageMeta[dragOverStage].title}
            </div>
          )}
        </div>
      )}

      {/* Quick Single-Order Delivery & Debt Modal */}
      {quickDeliveryOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Ghi Nhận Xuất Hàng Nhanh
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Đơn #{quickDeliveryOrder.id} · {quickDeliveryOrder.customerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickDeliveryOrder(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 space-y-1.5 tabular-nums">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Sản phẩm:</span>
                  <span className="font-semibold text-slate-900 text-right">{quickDeliveryOrder.productName}</span>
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
                <div className="flex justify-between pt-1.5 border-t border-slate-200">
                  <span className="text-slate-700 font-medium">Còn lại cần giao:</span>
                  <span className="font-mono font-bold text-blue-700">
                    {formatNumber(Math.max(0, quickDeliveryOrder.orderQty - quickDeliveryOrder.deliveredQty))} cái
                  </span>
                </div>
                {(quickDeliveryOrder.overProducedQty || 0) > 0 && (
                  <div className="flex justify-between text-teal-700 font-semibold">
                    <span>Hàng dư kho riêng (không tính công nợ):</span>
                    <span className="font-mono">+{formatNumber(quickDeliveryOrder.overProducedQty)} cái</span>
                  </div>
                )}
              </div>

              <DeliveryVatFields requested={invoiceRequested} rate={deliveryVatRate} onRequestedChange={setInvoiceRequested} onRateChange={setDeliveryVatRate} />
              <div className="text-sm rounded-lg border p-3 space-y-1">
                <p>Tiền hàng đợt này: {formatVND(quickDeliverQty * quickDeliveryOrder.unitPrice)}</p>
                {invoiceRequested && <p>VAT ({deliveryVatRate * 100}%): {formatVND(Math.round(quickDeliverQty * quickDeliveryOrder.unitPrice * deliveryVatRate))}</p>}
                <p className="font-bold">Tổng đợt giao: {formatVND(quickDeliverQty * quickDeliveryOrder.unitPrice + (invoiceRequested ? Math.round(quickDeliverQty * quickDeliveryOrder.unitPrice * deliveryVatRate) : 0))}</p>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Ngày giao hàng:
                </label>
                <input
                  type="date"
                  aria-label="Ngày giao hàng"
                  value={quickDeliveryDate}
                  onChange={(e) => setQuickDeliveryDate(e.target.value)}
                  className="w-full px-3 py-2 mb-3 rounded-lg border border-slate-300 font-mono text-sm"
                />
                <label className="block font-semibold text-slate-700 mb-1">
                  Số lượng xuất xưởng đợt này (cái):
                </label>
                <input
                  type="number"
                  min={0}
                  value={quickDeliverQty}
                  onChange={(e) => {
                    setQuickDeliverQty(Number(e.target.value) || 0);
                    setQuickDeliveryError(null);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
                {quickDeliverQty > Math.max(0, quickDeliveryOrder.orderQty - quickDeliveryOrder.deliveredQty) && (
                  <label className="mt-2 flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowQuickOverDelivery}
                      onChange={(e) => {
                        setAllowQuickOverDelivery(e.target.checked);
                        setQuickDeliveryError(null);
                      }}
                      className="mt-0.5 rounded text-amber-600"
                    />
                    <span>
                      Xác nhận khách đặt bổ sung / xuất thêm{' '}
                      {formatNumber(
                        quickDeliverQty - Math.max(0, quickDeliveryOrder.orderQty - quickDeliveryOrder.deliveredQty)
                      )}{' '}
                      cái từ hàng dư kho (nếu không tick, hệ thống chặn giao vượt đơn).
                    </span>
                  </label>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Thu thêm tiền đợt này (VNĐ - để 0 nếu giao ghi nợ):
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
                <span className="text-[11px] text-slate-500 mt-1 block tabular-nums">
                  Đã thu: {formatVND(quickDeliveryOrder.paidAmount ?? quickDeliveryOrder.deposit ?? 0)} · Còn nợ:{' '}
                  <strong className="text-rose-600">{formatVND(quickDeliveryOrder.remainingDebt || 0)}</strong>
                </span>

                {quickDepositAdd > 0 && (
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => setQuickPayMethod('Tiền mặt')}
                      className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                        quickPayMethod === 'Tiền mặt'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      Tiền mặt
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickPayMethod('Chuyển khoản')}
                      className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                        quickPayMethod === 'Chuyển khoản'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      Chuyển khoản
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Ghi chú đợt xuất (tùy chọn):
                </label>
                <input
                  type="text"
                  placeholder="Ví dụ: Giao đợt 1 xe tải, khách đã ký nhận..."
                  value={quickDeliveryNote}
                  onChange={(e) => setQuickDeliveryNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              {quickDeliveryError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
                  {quickDeliveryError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setQuickDeliveryOrder(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isSubmittingQuickDelivery}
                onClick={handleConfirmQuickDelivery}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isSubmittingQuickDelivery ? 'Đang cập nhật...' : 'Xác Nhận Xuất Đợt'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Production Tracking Modal (Completed / Defect / Shortage Qty) */}
      {prodTrackingOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Cập Nhật Sản Lượng & Hàng Lỗi SX
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Đơn #{prodTrackingOrder.id} · {prodTrackingOrder.customerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProdTrackingOrder(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200 font-mono">
                <div>
                  <span className="text-[10px] font-sans text-slate-500 block">SL Đặt</span>
                  <strong className="text-slate-900">{formatNumber(prodTrackingOrder.orderQty)}</strong>
                </div>
                <div>
                  <span className="text-[10px] font-sans text-indigo-600 block">Hàng đạt chuẩn</span>
                  <strong className="text-indigo-700">
                    {formatNumber(Math.max(0, (Number(prodCompletedQty) || 0) - (Number(prodDefectQty) || 0)))}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] font-sans text-slate-500 block">Đã giao</span>
                  <strong className="text-emerald-700">{formatNumber(prodTrackingOrder.deliveredQty)}</strong>
                </div>
                <div>
                  <span className="text-[10px] font-sans text-amber-700 block">
                    {Math.max(0, (Number(prodCompletedQty) || 0) - (Number(prodDefectQty) || 0)) > prodTrackingOrder.orderQty
                      ? 'Dư kho riêng'
                      : 'Thiếu đạt chuẩn'}
                  </span>
                  <strong
                    className={
                      Math.max(0, (Number(prodCompletedQty) || 0) - (Number(prodDefectQty) || 0)) > prodTrackingOrder.orderQty
                        ? 'text-teal-700'
                        : 'text-amber-700'
                    }
                  >
                    {(() => {
                      const livePassed = Math.max(0, (Number(prodCompletedQty) || 0) - (Number(prodDefectQty) || 0));
                      if (livePassed > prodTrackingOrder.orderQty) {
                        return `+${formatNumber(livePassed - prodTrackingOrder.orderQty)}`;
                      }
                      return formatNumber(Math.max(0, prodTrackingOrder.orderQty - livePassed));
                    })()}
                  </strong>
                </div>
              </div>

              {(() => {
                const livePassed = Math.max(0, (Number(prodCompletedQty) || 0) - (Number(prodDefectQty) || 0));
                const liveExcess = Math.max(0, livePassed - prodTrackingOrder.orderQty);
                if (liveExcess <= 0) return null;
                return (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-medium flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Cảnh báo sản xuất vượt <strong>+{formatNumber(liveExcess)} SP</strong> so với đơn đặt ({formatNumber(prodTrackingOrder.orderQty)} SP)! Hệ thống vẫn giữ nguyên SL đặt & công nợ, và đưa <strong>{formatNumber(liveExcess)} SP</strong> vào theo dõi hàng dư kho riêng.
                    </span>
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Tổng SL đã may lên chuyền (cái):
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={prodCompletedQty}
                    onChange={(e) => setProdCompletedQty(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-sm font-bold text-indigo-700"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    SL hàng lỗi KCS (cái):
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={prodDefectQty}
                    onChange={(e) => setProdDefectQty(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-sm font-bold text-rose-600"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Ghi chú chuyền may / lỗi kỹ thuật:
                </label>
                <textarea
                  rows={2}
                  value={prodNoteInput}
                  onChange={(e) => setProdNoteInput(e.target.value)}
                  placeholder="VD: Chuyền 2 đã may xong cổ áo, 3 cái lỗi đường chỉ cần sửa lại..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setProdTrackingOrder(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isSavingProd}
                onClick={handleSaveProdTracking}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 cursor-pointer"
              >
                {isSavingProd ? 'Đang lưu...' : 'Lưu Sản Lượng'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
