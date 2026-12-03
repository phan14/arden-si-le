import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Banknote,
  CheckCircle2,
  Clock,
  AlertCircle,
  CreditCard,
  Receipt,
  UserCheck,
  Sparkles,
  Truck,
  ArrowDownUp,
  Coins,
} from 'lucide-react';
import {
  Customer,
  CustomerAdvance,
  DeliveryRecord,
  OperatorSession,
  Order,
  PaymentMethod,
  PaymentTransaction,
} from '../types/order';
import {
  formatDateDDMMYYYY,
  formatDateTimeVN,
  formatNumber,
  formatVND,
  formatWithCommas,
} from '../utils/orderCalculations';
import { computeFifoDeliveryAllocations } from '../services/paymentService';
import { PaginationBar, paginateItems } from './PaginationBar';

interface PaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  order?: Order | null;
  delivery?: DeliveryRecord | null;
  customer?: Customer | null;
  unpaidOrders?: Order[];
  deliveries?: DeliveryRecord[];
  customerAdvances?: CustomerAdvance[];
  operator: OperatorSession;
  existingPayments?: PaymentTransaction[];
  onConfirmAllocatedPayment: (payload: {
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
  }) => Promise<void>;
  onApplyCustomerAdvance?: (payload: {
    advanceId: string;
    allocations: Array<{ deliveryId: string; allocatedAmount: number }>;
    appliedAt: string;
    note: string;
  }) => Promise<void>;
}

function getLocalDatetimeInputValue(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  isOpen,
  onClose,
  order,
  delivery,
  customer,
  unpaidOrders = [],
  deliveries = [],
  customerAdvances = [],
  operator,
  existingPayments = [],
  onConfirmAllocatedPayment,
  onApplyCustomerAdvance,
}) => {
  const displayCustomerCode =
    delivery?.customerCode ||
    order?.customerCode ||
    customer?.id ||
    unpaidOrders[0]?.customerCode ||
    '';
  const displayCustomerName =
    delivery?.customerName ||
    order?.customerName ||
    customer?.name ||
    unpaidOrders[0]?.customerName ||
    'Khách hàng';
  const displayCustomerType: 'Khách Sỉ' | 'Khách Lẻ' =
    delivery?.customerType ||
    order?.customerType ||
    customer?.customerType ||
    'Khách Sỉ';

  // Unpaid deliveries belonging to this customer (sorted oldest-first for FIFO!)
  const customerUnpaidDeliveries = useMemo(() => {
    const filtered = deliveries.filter((d) => {
      if (d.isVoided || (d.remainingDebt || 0) <= 0) return false;
      if (delivery && d.id === delivery.id) return true;
      const sameCode =
        displayCustomerCode &&
        d.customerCode &&
        d.customerCode.trim().toLowerCase() === displayCustomerCode.trim().toLowerCase();
      const sameName =
        d.customerName.trim().toLowerCase() === displayCustomerName.trim().toLowerCase();
      return sameCode || sameName;
    });
    return filtered.sort((a, b) =>
      (a.deliveryDate || a.deliveredAt || a.createdAt).localeCompare(
        b.deliveryDate || b.deliveredAt || b.createdAt
      )
    );
  }, [deliveries, delivery, displayCustomerCode, displayCustomerName]);

  // Open advance / prepayment balances of this customer
  const openAdvances = useMemo(() => {
    return customerAdvances.filter((a) => {
      if ((a.remainingAmount || 0) <= 0) return false;
      const sameCode =
        displayCustomerCode &&
        a.customerCode &&
        a.customerCode.trim().toLowerCase() === displayCustomerCode.trim().toLowerCase();
      const sameName =
        a.customerName.trim().toLowerCase() === displayCustomerName.trim().toLowerCase();
      return sameCode || sameName;
    });
  }, [customerAdvances, displayCustomerCode, displayCustomerName]);

  const [paymentIntent, setPaymentIntent] = useState<'delivery_debt' | 'order_deposit'>(
    'delivery_debt'
  );
  const [allocationMode, setAllocationMode] = useState<'FIFO' | 'MANUAL'>('MANUAL');
  const [amountText, setAmountText] = useState<string>('');
  const [amount, setAmount] = useState<number>(0);
  const [manualMap, setManualMap] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<PaymentMethod>('Chuyển khoản');
  const [paidAt, setPaidAt] = useState<string>(getLocalDatetimeInputValue());
  const [note, setNote] = useState<string>('');
  const [selectedDepositOrderId, setSelectedDepositOrderId] = useState<string>('');
  const [selectedAdvanceId, setSelectedAdvanceId] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [delivPage, setDelivPage] = useState(1);
  const [delivPageSize, setDelivPageSize] = useState<number>(10);

  useEffect(() => {
    if (!isOpen) return;
    setDelivPage(1);
    setError(null);
    setPaidAt(getLocalDatetimeInputValue());
    setNote('');
    setMethod(displayCustomerType === 'Khách Lẻ' ? 'Tiền mặt' : 'Chuyển khoản');
    setAllocationMode('MANUAL');

    if (delivery) {
      setPaymentIntent('delivery_debt');
      const debt = Math.max(0, Math.round(delivery.remainingDebt || 0));
      setAmount(debt);
      setAmountText(formatWithCommas(debt));
      setManualMap({ [delivery.id]: 0 }); // Default to 0 manual allocation (no auto-allocation)
    } else if (customerUnpaidDeliveries.length > 0 && (!order || (order.deliveredQty || 0) > 0)) {
      setPaymentIntent('delivery_debt');
      const orderDeliveries = order
        ? customerUnpaidDeliveries.filter((d) => d.orderIds.includes(order.id))
        : customerUnpaidDeliveries;
      const targetList = orderDeliveries.length > 0 ? orderDeliveries : customerUnpaidDeliveries;
      const totalDebt = targetList.reduce((s, d) => s + (d.remainingDebt || 0), 0);
      setAmount(totalDebt);
      setAmountText(formatWithCommas(totalDebt));
      const nextManual: Record<string, number> = {};
      targetList.forEach((d) => {
        nextManual[d.id] = 0; // Default to 0 manual allocation (no auto-allocation)
      });
      setManualMap(nextManual);
    } else {
      // Order deposit / prepayment mode (no unpaid delivered debts yet)
      setPaymentIntent('order_deposit');
      const targetOrd = order || unpaidOrders[0];
      setSelectedDepositOrderId(targetOrd?.id || '');
      const contractRem = targetOrd
        ? Math.max(
            0,
            (targetOrd.estimatedTotalWithVat ?? 0) -
              Number(targetOrd.paidAmount ?? targetOrd.deposit ?? 0)
          )
        : 0;
      const suggested = contractRem > 0 ? Math.round(contractRem * 0.5) : 0;
      setAmount(suggested);
      setAmountText(formatWithCommas(suggested));
      setManualMap({});
    }

    setSelectedAdvanceId(openAdvances[0]?.id || '');
  }, [isOpen, delivery, order, customerUnpaidDeliveries.length, displayCustomerType]);

  // FIFO auto calculation preview
  const fifoResult = useMemo(() => {
    return computeFifoDeliveryAllocations(amount, customerUnpaidDeliveries);
  }, [amount, customerUnpaidDeliveries]);

  const effectiveAllocations = useMemo(() => {
    if (paymentIntent === 'order_deposit') return [];
    if (allocationMode === 'FIFO') {
      return fifoResult.suggestions.map((s) => ({
        deliveryId: s.deliveryId,
        allocatedAmount: s.allocatedAmount,
      }));
    }
    return customerUnpaidDeliveries.map((d) => ({
      deliveryId: d.id,
      allocatedAmount: Math.max(0, Math.round(manualMap[d.id] || 0)),
    }));
  }, [paymentIntent, allocationMode, fifoResult, customerUnpaidDeliveries, manualMap]);

  const totalAllocated = useMemo(
    () => effectiveAllocations.reduce((s, a) => s + a.allocatedAmount, 0),
    [effectiveAllocations]
  );

  const excessOverAllocated = Math.max(0, amount - totalAllocated);
  const totalCustomerDeliveryDebt = useMemo(
    () => customerUnpaidDeliveries.reduce((s, d) => s + (d.remainingDebt || 0), 0),
    [customerUnpaidDeliveries]
  );

  const manualViolation = useMemo(() => {
    if (paymentIntent === 'order_deposit') return null;
    if (totalAllocated > amount) {
      return `Tổng tiền phân bổ (${formatVND(totalAllocated)}) đang vượt quá số tiền thực nhận (${formatVND(amount)})!`;
    }
    for (const a of effectiveAllocations) {
      const del = customerUnpaidDeliveries.find((d) => d.id === a.deliveryId);
      if (del && a.allocatedAmount > del.remainingDebt) {
        return `Phiếu ${del.deliveryNumber} chỉ còn nợ ${formatVND(del.remainingDebt)}, không thể phân bổ ${formatVND(a.allocatedAmount)}!`;
      }
    }
    return null;
  }, [paymentIntent, totalAllocated, amount, effectiveAllocations, customerUnpaidDeliveries]);

  const orderPaymentHistory = useMemo(() => {
    if (!order) return [];
    return existingPayments.filter(
      (p) => p.orderId === order.id || (p.orderIds && p.orderIds.includes(order.id))
    );
  }, [order, existingPayments]);

  if (!isOpen) return null;

  const handleAmountChange = (val: string) => {
    const numericStr = val.replace(/[^\d]/g, '');
    const num = numericStr ? parseInt(numericStr, 10) : 0;
    setAmount(num);
    setAmountText(formatWithCommas(numericStr));
  };

  const handleManualAllocChange = (del: DeliveryRecord, rawVal: string) => {
    const numericStr = rawVal.replace(/[^\d]/g, '');
    const num = numericStr ? parseInt(numericStr, 10) : 0;
    setManualMap((prev) => ({
      ...prev,
      [del.id]: Math.min(del.remainingDebt, Math.max(0, num)),
    }));
  };

  const handleApplyAdvanceNow = async () => {
    if (isSaving || !onApplyCustomerAdvance || !selectedAdvanceId || customerUnpaidDeliveries.length === 0)
      return;
    const adv = openAdvances.find((a) => a.id === selectedAdvanceId);
    if (!adv) return;
    setError(null);
    setIsSaving(true);
    try {
      let validAllocs: Array<{ deliveryId: string; allocatedAmount: number }> = [];
      if (allocationMode === 'MANUAL') {
        validAllocs = effectiveAllocations
          .filter((a) => a.allocatedAmount > 0)
          .map((a) => ({ deliveryId: a.deliveryId, allocatedAmount: a.allocatedAmount }));
        const sumAlloc = validAllocs.reduce((s, a) => s + a.allocatedAmount, 0);
        if (sumAlloc > adv.remainingAmount) {
          setError(`Số tiền cấn trừ (${formatVND(sumAlloc)}) vượt quá số dư trả trước (${formatVND(adv.remainingAmount)})!`);
          setIsSaving(false);
          return;
        }
      } else {
        const fifoAdv = computeFifoDeliveryAllocations(adv.remainingAmount, customerUnpaidDeliveries);
        validAllocs = fifoAdv.suggestions
          .filter((s) => s.allocatedAmount > 0)
          .map((s) => ({ deliveryId: s.deliveryId, allocatedAmount: s.allocatedAmount }));
      }

      if (validAllocs.length === 0) {
        setError('Không có phiếu giao hàng nào được chọn để cấn trừ.');
        setIsSaving(false);
        return;
      }
      await onApplyCustomerAdvance({
        advanceId: adv.id,
        allocations: validAllocs,
        appliedAt: paidAt ? new Date(paidAt).toISOString() : new Date().toISOString(),
        note: note.trim() || `Cấn trừ (${allocationMode}) từ khoản trả trước ${adv.id}`,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Không thể cấn trừ khoản trả trước.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError(null);

    if (!amount || amount <= 0) {
      setError('Số tiền thực nhận phải lớn hơn 0.');
      return;
    }
    if (manualViolation) {
      setError(manualViolation);
      return;
    }

    const isoPaidAt = paidAt ? new Date(paidAt).toISOString() : new Date().toISOString();
    const allocationFingerprint = effectiveAllocations
      .filter((a) => a.allocatedAmount > 0)
      .sort((a, b) => a.deliveryId.localeCompare(b.deliveryId))
      .map((a) => `${a.deliveryId}:${a.allocatedAmount}`)
      .join('|');
    setIsSaving(true);
    try {
      await onConfirmAllocatedPayment({
        customerCode: displayCustomerCode,
        customerName: displayCustomerName,
        customerType: displayCustomerType,
        receivedAmount: amount,
        method,
        paidAt: isoPaidAt,
        note: note.trim(),
        allocationMode: paymentIntent === 'order_deposit' ? 'FIFO' : allocationMode,
        allocations:
          paymentIntent === 'order_deposit'
            ? []
            : effectiveAllocations.filter((a) => a.allocatedAmount > 0),
        targetDepositOrderId:
          paymentIntent === 'order_deposit'
            ? selectedDepositOrderId || order?.id
            : undefined,
        // Remains unchanged when the same form submission is retried after a timeout.
        idempotencyKey: `PAY-${displayCustomerCode}-${amount}-${isoPaidAt}-${paymentIntent}-${allocationFingerprint}`,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Không thể ghi nhận giao dịch thanh toán.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden my-3 max-h-[95vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
              <Banknote className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold tracking-tight">
                {delivery
                  ? `Thu Tiền Đợt Giao ${delivery.deliveryNumber}`
                  : order
                  ? `Thu Tiền & Phân Bổ Công Nợ (#${order.id})`
                  : `Thu Tiền & Phân Bổ Công Nợ: ${displayCustomerName}`}
              </h3>
              <p className="text-[11px] text-slate-300 mt-0.5 flex items-center gap-2">
                <span>{displayCustomerName}</span>
                <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-semibold">
                  {displayCustomerType}
                </span>
                {totalCustomerDeliveryDebt > 0 && (
                  <span className="text-rose-300 font-mono font-bold">
                    · Nợ giao hàng: {formatVND(totalCustomerDeliveryDebt)}
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs overflow-y-auto flex-1 bg-slate-50/60">
          {/* Open Customer Advance Offset Panel */}
          {openAdvances.length > 0 && customerUnpaidDeliveries.length > 0 && onApplyCustomerAdvance && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-300 rounded-xl flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                  <Coins className="w-4 h-4 text-emerald-600" />
                  <span>
                    Khách đang có {openAdvances.length} khoản Tiền Trả Trước / Cọc Dư:{' '}
                    <span className="font-mono">
                      {formatVND(openAdvances.reduce((s, a) => s + a.remainingAmount, 0))}
                    </span>
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    value={selectedAdvanceId}
                    onChange={(e) => setSelectedAdvanceId(e.target.value)}
                    className="px-2 py-1 bg-white border border-emerald-300 rounded-lg text-[11px] font-semibold text-emerald-900"
                  >
                    {openAdvances.map((adv) => (
                      <option key={adv.id} value={adv.id}>
                        {adv.id} — Còn dư {formatVND(adv.remainingAmount)} (
                        {adv.sourceType === 'order_deposit'
                          ? `Cọc đơn #${adv.orderId}`
                          : 'Trả dư trước đó'}
                        )
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleApplyAdvanceNow}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Cấn trừ tự động (FIFO)</span>
              </button>
            </div>
          )}

          {/* Mode Toggle: Pay Delivered Receivables vs Order Pre-Delivery Deposit */}
          <div className="flex flex-wrap gap-2 bg-white p-2 rounded-xl border border-slate-200">
            <button
              type="button"
              disabled={customerUnpaidDeliveries.length === 0}
              onClick={() => setPaymentIntent('delivery_debt')}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                paymentIntent === 'delivery_debt'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Truck className="w-3.5 h-3.5" />
              <span>Thu nợ Đợt Giao Hàng ({customerUnpaidDeliveries.length} phiếu)</span>
            </button>
            <button
              type="button"
              onClick={() => setPaymentIntent('order_deposit')}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                paymentIntent === 'order_deposit'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>Thu Cọc / Khách Trả Trước</span>
            </button>
          </div>

          {/* SECTION A: DELIVERY DEBT ALLOCATION TABLE */}
          {paymentIntent === 'delivery_debt' && customerUnpaidDeliveries.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-3.5 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-800 text-[11px] uppercase">
                    Phân Bổ Công Nợ Theo Từng Lần Giao (Cũ Nhất Trước)
                  </span>
                </div>
                <div className="flex items-center bg-white rounded-lg p-0.5 border border-slate-300 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAllocationMode('FIFO')}
                    className={`px-2.5 py-1 rounded font-bold cursor-pointer flex items-center gap-1 ${
                      allocationMode === 'FIFO'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <ArrowDownUp className="w-3 h-3" />
                    <span>Tự động FIFO</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAllocationMode('MANUAL');
                      const seeded: Record<string, number> = {};
                      fifoResult.suggestions.forEach((s) => {
                        seeded[s.deliveryId] = s.allocatedAmount;
                      });
                      setManualMap(seeded);
                    }}
                    className={`px-2.5 py-1 rounded font-bold cursor-pointer ${
                      allocationMode === 'MANUAL'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Tự chọn phiếu
                  </button>
                </div>
              </div>
              <div className="px-3.5 py-1.5 bg-blue-50/50 border-b border-slate-200 text-[11px] text-slate-600">
                {allocationMode === 'FIFO' ? (
                  <span>
                    💡 <strong>Tự động FIFO:</strong> Tiền thu vào sẽ tự động trả hết phiếu giao <strong>cũ nhất trước</strong>, còn dư mới chuyển sang phiếu mới hơn.
                  </span>
                ) : (
                  <span>
                    💡 <strong>Tự chọn phiếu:</strong> Tự gõ số tiền muốn trừ vào từng phiếu giao bên dưới theo đúng chỉ định của khách hàng.
                  </span>
                )}
              </div>

              <div className="overflow-x-auto max-h-60 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold text-[10px] uppercase border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Phiếu Giao / Ngày</th>
                      <th className="py-2 px-3">Đơn / SL</th>
                      <th className="py-2 px-3 text-right">Còn Nợ</th>
                      <th className="py-2 px-3 text-right w-40">Phân Bổ Lần Này</th>
                      <th className="py-2 px-3 text-right">Nợ Sau Thu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginateItems(customerUnpaidDeliveries, delivPage, delivPageSize).pagedItems.map((del) => {
                      const allocEntry = effectiveAllocations.find((a) => a.deliveryId === del.id);
                      const allocAmt = allocEntry?.allocatedAmount || 0;
                      const debtAfter = Math.max(0, del.remainingDebt - allocAmt);

                      return (
                        <tr
                          key={del.id}
                          className={allocAmt > 0 ? 'bg-emerald-50/40' : 'hover:bg-slate-50'}
                        >
                          <td className="py-2 px-3">
                            <div className="font-mono font-bold text-blue-700">{del.deliveryNumber}</div>
                            <div className="text-[10px] text-slate-500">
                              {formatDateDDMMYYYY(del.deliveryDate)}
                            </div>
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-semibold text-slate-800">
                              Đơn {del.orderIds.join(', ')} ({formatNumber(del.totalQty)} SP)
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Tổng giao: {formatVND(del.totalAmount)} · Đã trả: {formatVND(del.paidAmount)}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-rose-600">
                            {formatVND(del.remainingDebt)}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {allocationMode === 'FIFO' ? (
                              <span
                                className={`font-mono font-bold ${
                                  allocAmt > 0 ? 'text-emerald-700' : 'text-slate-400'
                                }`}
                              >
                                {allocAmt > 0 ? `+${formatVND(allocAmt)}` : '0 ₫'}
                              </span>
                            ) : (
                              <div className="flex items-center justify-end gap-1">
                                <input
                                  type="text"
                                  value={allocAmt > 0 ? formatWithCommas(allocAmt) : ''}
                                  onChange={(e) => handleManualAllocChange(del, e.target.value)}
                                  placeholder="0"
                                  className="w-28 px-2 py-1 border border-blue-300 rounded-lg text-right font-mono font-bold text-blue-900 bg-white"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setManualMap((prev) => ({
                                      ...prev,
                                      [del.id]: del.remainingDebt,
                                    }))
                                  }
                                  className="px-1.5 py-1 bg-blue-100 hover:bg-blue-200 text-blue-800 rounded text-[10px] font-bold cursor-pointer"
                                  title="Điền đủ nợ phiếu này"
                                >
                                  Đủ
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-semibold">
                            {debtAfter === 0 ? (
                              <span className="text-emerald-600 font-bold">Hết nợ</span>
                            ) : (
                              <span className="text-amber-700">{formatVND(debtAfter)}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {customerUnpaidDeliveries.length > 10 && (
                <PaginationBar
                  compact
                  totalItems={customerUnpaidDeliveries.length}
                  currentPage={paginateItems(customerUnpaidDeliveries, delivPage, delivPageSize).validPage}
                  pageSize={delivPageSize}
                  onPageChange={setDelivPage}
                  onPageSizeChange={(size) => {
                    setDelivPageSize(size);
                    setDelivPage(1);
                  }}
                  itemLabel="phiếu nợ"
                />
              )}
            </div>
          )}

          {/* SECTION B: ORDER DEPOSIT / ADVANCE TARGET */}
          {paymentIntent === 'order_deposit' && (
            <div className="bg-blue-50/70 p-3.5 rounded-xl border border-blue-200 space-y-2">
              <div className="font-bold text-blue-900 text-xs">
                Thu Tiền Cọc / Khách Trả Trước (Lưu thành Khoản Trả Trước & Cấn Trừ Sau Khi Giao Hàng)
              </div>
              {unpaidOrders.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Gắn với đơn hàng đang đặt (tùy chọn):
                  </label>
                  <select
                    value={selectedDepositOrderId}
                    onChange={(e) => setSelectedDepositOrderId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-blue-300 rounded-xl text-xs font-semibold"
                  >
                    <option value="">-- Khoản trả trước chung của khách hàng --</option>
                    {unpaidOrders.map((o) => (
                      <option key={o.id} value={o.id}>
                        #{o.id} — {o.productName} (Giá trị đặt: {formatVND(o.estimatedTotalWithVat || o.estimatedTotal)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Amount & Receipt Details */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1.5 flex-wrap gap-2">
                <label className="font-bold text-slate-800 text-xs">
                  Số tiền thực nhận kỳ này (VNĐ) *
                </label>
                {paymentIntent === 'delivery_debt' && totalCustomerDeliveryDebt > 0 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAmountChange(String(Math.round(totalCustomerDeliveryDebt * 0.5)))}
                      className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[10px] font-semibold cursor-pointer"
                    >
                      50% ({formatWithCommas(Math.round(totalCustomerDeliveryDebt * 0.5))})
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAmountChange(String(totalCustomerDeliveryDebt))}
                      className="px-2 py-0.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded text-[10px] font-bold cursor-pointer"
                    >
                      Trả đủ nợ ({formatWithCommas(totalCustomerDeliveryDebt)})
                    </button>
                  </div>
                )}
              </div>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={amountText}
                  onChange={(e) => handleAmountChange(e.target.value)}
                  placeholder="Nhập số tiền thực nhận..."
                  className="w-full pl-3.5 pr-12 py-2.5 bg-white border-2 border-emerald-300 rounded-xl font-mono text-base font-bold text-emerald-800 focus:outline-none focus:border-emerald-600"
                />
                <span className="absolute right-3.5 top-3 text-xs font-bold text-emerald-700">VNĐ</span>
              </div>

              {paymentIntent === 'delivery_debt' && (
                <div className="mt-2 grid grid-cols-3 gap-2 p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-[11px] font-mono">
                  <div>
                    <span className="text-slate-500 font-sans block text-[10px]">Đã phân bổ vào nợ</span>
                    <strong className="text-blue-700">{formatVND(totalAllocated)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 font-sans block text-[10px]">Nợ giao hàng còn lại</span>
                    <strong className="text-rose-600">
                      {formatVND(Math.max(0, totalCustomerDeliveryDebt - totalAllocated))}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 font-sans block text-[10px]">Tiền dư -&gt; Trả trước</span>
                    <strong className={excessOverAllocated > 0 ? 'text-emerald-700' : 'text-slate-400'}>
                      {formatVND(excessOverAllocated)}
                    </strong>
                  </div>
                </div>
              )}

              {paymentIntent === 'delivery_debt' && excessOverAllocated > 0 && (
                <div className="mt-2 p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 font-medium">
                  💡 Số tiền thực nhận dư <strong>{formatVND(excessOverAllocated)}</strong> sẽ không bị mất — hệ thống tự động ghi nhận vào{' '}
                  <strong>Khoản Khách Trả Trước (CustomerAdvance)</strong> để cấn trừ cho các lần giao hàng tiếp theo!
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Hình thức thanh toán *</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMethod('Tiền mặt')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                      method === 'Tiền mặt'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Banknote className="w-4 h-4" />
                    Tiền mặt
                  </button>
                  <button
                    type="button"
                    onClick={() => setMethod('Chuyển khoản')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                      method === 'Chuyển khoản'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <CreditCard className="w-4 h-4" />
                    Chuyển khoản
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  Ngày giờ thực tế nhận tiền *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={paidAt}
                  onChange={(e) => setPaidAt(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs font-semibold text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Ghi chú giao dịch / Số bút toán</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="VD: Khách CK Techcombank thanh toán phiếu GH-..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Người xác nhận</label>
                <div className="px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">{operator.name}</span>
                </div>
              </div>
            </div>
          </div>

          {order && orderPaymentHistory.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="text-[11px] font-bold uppercase text-slate-600 flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-blue-600" />
                Lịch sử giao dịch liên quan đơn #{order.id} ({orderPaymentHistory.length} lần)
              </div>
              <div className="max-h-28 overflow-y-auto divide-y divide-slate-100 text-[11px]">
                {orderPaymentHistory.map((tx) => (
                  <div key={tx.id} className="py-1.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-slate-700 font-semibold">{formatDateTimeVN(tx.paidAt)}</span>
                      <span className="mx-1.5 text-slate-400">•</span>
                      <span className="text-slate-600">{tx.method}</span>
                      <span className="mx-1.5 text-slate-400">•</span>
                      <span className="text-slate-500">{tx.confirmedBy}</span>
                    </div>
                    <span className="font-mono font-bold text-emerald-700 shrink-0">+{formatVND(tx.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(error || manualViolation) && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-center gap-2 text-xs font-medium">
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
              <span>{error || manualViolation}</span>
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={isSaving || amount <= 0 || Boolean(manualViolation)}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSaving ? 'Đang ghi nhận...' : 'Xác Nhận Thu & Phân Bổ Tiền'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
