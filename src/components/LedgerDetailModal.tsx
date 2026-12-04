import React from 'react';
import {
  X,
  Receipt,
  Truck,
  ArrowDownUp,
  Coins,
  Calendar,
  User,
  Building2,
  CreditCard,
  Banknote,
  UserCheck,
  FileText,
  ArrowRight,
  CheckCircle2,
  Printer,
  PackageCheck,
} from 'lucide-react';
import {
  Customer,
  CustomerAdvance,
  DeliveryRecord,
  Order,
  PaymentAllocation,
  PaymentTransaction,
} from '../types/order';
import {
  formatDateDDMMYYYY,
  formatDateTimeVN,
  formatNumber,
  formatVND,
} from '../utils/orderCalculations';
import { normalizeCustomerCode } from '../utils/customerProductUtils';
import { printElementSafely } from '../utils/printPdfUtils';

export type LedgerDetailTarget =
  | { kind: 'payment'; payment: PaymentTransaction }
  | { kind: 'delivery'; delivery: DeliveryRecord }
  | { kind: 'allocation'; allocation: PaymentAllocation }
  | { kind: 'advance'; advance: CustomerAdvance };

interface LedgerDetailModalProps {
  target: LedgerDetailTarget | null;
  onClose: () => void;
  onSelectTarget: (next: LedgerDetailTarget) => void;
  payments: PaymentTransaction[];
  deliveries: DeliveryRecord[];
  paymentAllocations: PaymentAllocation[];
  customerAdvances: CustomerAdvance[];
  orders: Order[];
  customers: Customer[];
  canAdjustPayment?: boolean;
  onReversePayment?: (payload: { paymentId: string; reason: string }) => Promise<void>;
  onOpenOrder?: (order: Order) => void;
  onOpenPaymentForDelivery?: (delivery: DeliveryRecord) => void;
}

export const LedgerDetailModal: React.FC<LedgerDetailModalProps> = ({
  target,
  onClose,
  onSelectTarget,
  payments,
  deliveries,
  paymentAllocations,
  customerAdvances,
  orders,
  customers,
  canAdjustPayment = false,
  onReversePayment,
  onOpenOrder,
  onOpenPaymentForDelivery,
}) => {
  const printRef = React.useRef<HTMLDivElement>(null);
  const [showReverseForm, setShowReverseForm] = React.useState(false);
  const [reverseReason, setReverseReason] = React.useState('');
  const [reverseError, setReverseError] = React.useState<string | null>(null);
  const [isReversing, setIsReversing] = React.useState(false);

  React.useEffect(() => {
    setShowReverseForm(false);
    setReverseReason('');
    setReverseError(null);
    setIsReversing(false);
  }, [target]);

  if (!target) return null;

  const liveTarget: LedgerDetailTarget =
    target.kind === 'payment'
      ? { kind: 'payment', payment: payments.find((p) => p.id === target.payment.id) || target.payment }
      : target.kind === 'delivery'
      ? { kind: 'delivery', delivery: deliveries.find((d) => d.id === target.delivery.id) || target.delivery }
      : target.kind === 'advance'
      ? { kind: 'advance', advance: customerAdvances.find((a) => a.id === target.advance.id) || target.advance }
      : target;

  const findCustomer = (code?: string, name?: string) => {
    const norm = normalizeCustomerCode(code);
    return customers.find(
      (c) =>
        (norm && normalizeCustomerCode(c.id) === norm) ||
        (name && c.name.trim().toLowerCase() === name.trim().toLowerCase())
    );
  };

  const findOrder = (orderId?: string) => {
    if (!orderId) return undefined;
    return orders.find((o) => o.id === orderId.trim());
  };

  const findDelivery = (deliveryIdOrNum?: string) => {
    if (!deliveryIdOrNum) return undefined;
    return deliveries.find(
      (d) => d.id === deliveryIdOrNum || d.deliveryNumber === deliveryIdOrNum
    );
  };

  const findPayment = (paymentId?: string) => {
    if (!paymentId) return undefined;
    return payments.find((p) => p.id === paymentId);
  };

  const handlePrintDetail = () => {
    if (!printRef.current) return;
    printElementSafely(printRef.current, 'Chi Tiet Giao Dich ARDEN');
  };

  const renderOrderChips = (orderIds: string[]) => (
    <div className="flex flex-wrap gap-1.5">
      {orderIds.map((oid) => {
        const cleanId = oid.trim();
        const ordObj = findOrder(cleanId);
        return (
          <button
            key={cleanId}
            type="button"
            disabled={!ordObj || !onOpenOrder}
            onClick={() => {
              if (ordObj && onOpenOrder) {
                onClose();
                onOpenOrder(ordObj);
              }
            }}
            className={`px-2.5 py-1 rounded-lg font-mono text-xs font-bold border transition-colors ${
              ordObj && onOpenOrder
                ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 cursor-pointer'
                : 'bg-slate-100 text-slate-600 border-slate-200 cursor-default'
            }`}
          >
            {cleanId.startsWith('TRẢ') ? cleanId : `#${cleanId}`}
          </button>
        );
      })}
    </div>
  );

  const renderCustomerBlock = (code?: string, name?: string, fallbackType?: string) => {
    const cust = findCustomer(code, name);
    const displayType = cust?.customerType || fallbackType || 'Khách Sỉ';
    return (
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            {displayType === 'Khách Lẻ' ? (
              <User className="w-4 h-4 text-emerald-600" />
            ) : (
              <Building2 className="w-4 h-4 text-blue-600" />
            )}
            Thông Tin Khách Hàng
          </span>
          <span
            className={`px-2 py-0.5 rounded text-xs font-bold ${
              displayType === 'Khách Lẻ'
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-blue-100 text-blue-800'
            }`}
          >
            {displayType}
          </span>
        </div>
        <div className="font-bold text-slate-900 text-base">
          {cust?.companyName || cust?.name || name || '—'}
        </div>
        {cust?.companyName && cust.name !== cust.companyName && (
          <div className="text-xs text-slate-600">Tên gọi / Giao dịch: <strong>{cust.name}</strong></div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-600 pt-1">
          <div>
            Mã KH: <strong className="font-mono text-slate-800">{cust?.id || code || '—'}</strong>
          </div>
          <div>
            Điện thoại: <strong className="text-slate-800">{cust?.phone || 'Chưa cập nhật'}</strong>
          </div>
          {cust?.taxCode && (
            <div>
              Mã số thuế: <strong className="font-mono text-slate-800">{cust.taxCode}</strong>
            </div>
          )}
          {cust?.contactPerson && (
            <div>
              Người liên hệ: <strong className="text-slate-800">{cust.contactPerson}</strong>
            </div>
          )}
          {cust?.address && (
            <div className="sm:col-span-2">
              Địa chỉ: <span className="text-slate-800">{cust.address}</span>
            </div>
          )}
        </div>
      </div>
    );
  };

  // =====================================
  // RENDER BY TARGET KIND
  // =====================================

  const renderPaymentDetail = (tx: PaymentTransaction) => {
    const linkedAllocs = paymentAllocations.filter((a) => a.paymentId === tx.id);
    const receiptDeliveries = tx.kind === 'deposit' ? [] : deliveries.filter((delivery) =>
      !delivery.isVoided && linkedAllocs.some((allocation) => allocation.deliveryId === delivery.id));
    const linkedAdvances = customerAdvances.filter((a) => a.paymentId === tx.id);
    const orderIdsList =
      tx.orderIds && tx.orderIds.length > 0
        ? tx.orderIds
        : tx.orderId
        ? tx.orderId.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
    const allocatedTotal =
      tx.allocatedAmount !== undefined
        ? tx.allocatedAmount
        : linkedAllocs.reduce((s, a) => s + a.allocatedAmount, 0);
    const unallocatedTotal =
      tx.unallocatedAmount !== undefined
        ? tx.unallocatedAmount
        : Math.max(0, tx.amount - allocatedTotal);

    return (
      <div className="space-y-5">
        {tx.isReversed && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-medium space-y-0.5">
            <div className="font-bold uppercase tracking-wider">
              GIAO DỊCH NÀY ĐÃ ĐƯỢC ĐIỀU CHỈNH / HOÀN TÁC
            </div>
            <div>
              Lý do: <strong>{tx.reverseReason || 'Không ghi rõ'}</strong>
              {tx.reversedBy ? ` · Người xử lý: ${tx.reversedBy}` : ''}
            </div>
          </div>
        )}
        {/* Top Banner */}
        <div className={`flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border ${
          tx.isReversed ? 'bg-slate-100 border-slate-300' : 'bg-emerald-50 border-emerald-200'
        }`}>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono font-bold text-sm px-2.5 py-0.5 rounded bg-white text-emerald-800 border border-emerald-300">
                {tx.id}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded text-xs font-bold border ${
                  tx.method === 'Tiền mặt'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : 'bg-blue-100 text-blue-800 border-blue-300'
                }`}
              >
                {tx.method === 'Tiền mặt' ? '💵 Tiền mặt' : '🏦 Chuyển khoản'}
              </span>
              {tx.allocationMode && (
                <span className="px-2.5 py-0.5 rounded text-xs font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                  Chế độ: {tx.allocationMode}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-600 flex items-center gap-1.5 pt-1">
              <Calendar className="w-3.5 h-3.5 text-emerald-700" />
              <span>Thời gian thu thực tế:</span>
              <strong className="font-mono text-slate-900">{formatDateTimeVN(tx.paidAt)}</strong>
            </div>
          </div>

          <div className="text-right">
            <span className="text-xs font-semibold text-emerald-700 uppercase block">
              Số tiền thực nhận
            </span>
            <strong className={`text-2xl font-bold font-mono ${
              tx.amount < 0 ? 'text-rose-600' : tx.isReversed ? 'line-through text-slate-400' : 'text-emerald-700'
            }`}>
              {tx.amount >= 0 ? `+${formatVND(tx.amount)}` : formatVND(tx.amount)}
            </strong>
          </div>
        </div>

        {tx.kind === 'deposit' ? <p className="text-sm text-slate-600">Thu cọc / trả trước — chưa tính VAT. VAT được xác định khi giao hàng theo yêu cầu xuất hóa đơn.</p> : receiptDeliveries.length > 0 && (
          <div className="space-y-3 text-sm" data-testid="receipt-vat-breakdown">
            <h3 className="font-bold">Tiền hàng và VAT của các phiếu giao được thanh toán</h3>
            {receiptDeliveries.map((delivery) => <div key={delivery.id} className="rounded-lg border p-3 space-y-1">
              <div className="font-semibold">{delivery.deliveryNumber}</div>
              <div>Tiền hàng: {formatVND(delivery.subtotal)}</div>
              <div>{delivery.invoiceRequested || delivery.vatAmount > 0 ? `VAT (${Number((delivery.vatRate * 100).toFixed(2))}%): ${formatVND(delivery.vatAmount)}` : 'Không yêu cầu xuất hóa đơn — không cộng VAT'}</div>
              <div className="font-semibold">Tổng phải trả: {formatVND(delivery.totalAmount)}</div>
              <div>Đã thu / cấn cọc: {formatVND(delivery.paidAmount)}</div>
              <div>Còn nợ hiện tại: {formatVND(delivery.remainingDebt)}</div>
            </div>)}
            <p className="text-xs text-slate-500">VAT tính trên tiền hàng giao, không cộng thêm vào số tiền thực nhận của phiếu thu.</p>
          </div>
        )}
        {/* Financial Breakdown Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-xs text-slate-500 block">Thực nhận</span>
            <strong className="text-base font-bold font-mono text-slate-900 mt-1 block">
              {formatVND(tx.amount)}
            </strong>
          </div>
          <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200">
            <span className="text-xs text-blue-700 block">Đã cấn nợ phiếu giao</span>
            <strong className="text-base font-bold font-mono text-blue-800 mt-1 block">
              {formatVND(allocatedTotal)}
            </strong>
          </div>
          <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200">
            <span className="text-xs text-indigo-700 block">Lưu Trả trước / Cọc dư</span>
            <strong className="text-base font-bold font-mono text-indigo-800 mt-1 block">
              {formatVND(unallocatedTotal)}
            </strong>
          </div>
          <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200">
            <span className="text-xs text-rose-700 block">Nợ giao còn sau GD</span>
            <strong
              className={`text-base font-bold font-mono mt-1 block ${
                (tx.remainingDebtAfter || 0) > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {formatVND(tx.remainingDebtAfter || 0)}
            </strong>
          </div>
        </div>

        {/* Customer + Operator Metadata */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {renderCustomerBlock(tx.customerCode, tx.customerName, tx.customerType)}

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-sm">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-emerald-600" />
              Xác Nhận & Tham Chiếu Đơn Hàng
            </span>
            <div className="text-xs text-slate-600 space-y-1.5">
              <div>
                Người xác nhận thu:{' '}
                <strong className="text-slate-900">
                  {tx.confirmedBy} ({tx.role})
                </strong>
              </div>
              <div>
                Loại giao dịch:{' '}
                <strong className="text-slate-900">
                  {tx.kind === 'deposit'
                    ? 'Tiền cọc / Trả trước'
                    : tx.kind === 'adjustment'
                    ? 'Điều chỉnh'
                    : 'Thanh toán công nợ'}
                </strong>
              </div>
              <div>
                Đơn hàng liên quan:
                <div className="mt-1">{renderOrderChips(orderIdsList)}</div>
              </div>
              <div className="text-[11px] text-slate-400">
                Ngày ghi sổ hệ thống: <span className="font-mono">{formatDateTimeVN(tx.createdAt)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Full Notes */}
        <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 text-sm space-y-1">
          <span className="text-xs font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
            <FileText className="w-4 h-4" />
            Nội Dung & Ghi Chú Chi Tiết
          </span>
          <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
            {tx.note || 'Không có ghi chú thêm cho giao dịch này.'}
          </p>
        </div>

        {/* Allocations Table */}
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
            <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <ArrowDownUp className="w-4 h-4 text-indigo-600" />
              Chi Tiết Phân Bổ Vào Từng Phiếu Giao ({linkedAllocs.length} dòng)
            </h5>
          </div>
          {linkedAllocs.length === 0 ? (
            <div className="p-4 text-xs text-slate-500 bg-white">
              Giao dịch này chưa phân bổ trực tiếp vào phiếu giao hàng nào (hoặc được giữ làm khoản cọc / trả trước cho đơn chưa giao).
            </div>
          ) : (
            <div className="overflow-x-auto bg-white">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead className="bg-slate-50 text-slate-600 text-[11px] uppercase border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Mã phân bổ</th>
                    <th className="py-2.5 px-3">Phiếu giao</th>
                    <th className="py-2.5 px-3">Đơn hàng</th>
                    <th className="py-2.5 px-3 text-right">Nợ trước</th>
                    <th className="py-2.5 px-3 text-right">Phân bổ từ GD này</th>
                    <th className="py-2.5 px-3 text-right">Nợ còn sau</th>
                    <th className="py-2.5 px-3 text-center">Kiểu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {linkedAllocs.map((al) => {
                    const delObj = findDelivery(al.deliveryId);
                    return (
                      <tr key={al.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{al.id}</td>
                        <td className="py-2.5 px-3">
                          {delObj ? (
                            <button
                              type="button"
                              onClick={() => onSelectTarget({ kind: 'delivery', delivery: delObj })}
                              className="font-mono font-bold text-blue-700 hover:underline cursor-pointer"
                            >
                              {al.deliveryNumber}
                            </button>
                          ) : (
                            <span className="font-mono font-bold text-slate-800">{al.deliveryNumber}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-700">#{al.orderId}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-500">
                          {formatVND(al.targetDebtBefore)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                          +{formatVND(al.allocatedAmount)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">
                          {al.targetDebtAfter === 0 ? (
                            <span className="text-emerald-700">0 ₫ (Đủ)</span>
                          ) : (
                            <span className="text-rose-600">{formatVND(al.targetDebtAfter)}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold">
                            {al.allocationMode}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Linked Advances */}
        {linkedAdvances.length > 0 && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-2.5">
            <h5 className="text-xs font-bold text-indigo-900 uppercase tracking-wider flex items-center gap-1.5">
              <Coins className="w-4 h-4 text-indigo-600" />
              Khoản Trả Trước / Cọc Dư Được Tạo Từ Giao Dịch Này
            </h5>
            <div className="space-y-2">
              {linkedAdvances.map((adv) => (
                <div
                  key={adv.id}
                  onClick={() => onSelectTarget({ kind: 'advance', advance: adv })}
                  className="p-3 rounded-lg bg-white border border-indigo-200 hover:border-indigo-400 cursor-pointer flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-indigo-700">{adv.id}</span>
                    <span className="text-slate-600 ml-2">
                      {adv.sourceType === 'order_deposit'
                        ? `Cọc đơn #${adv.orderId}`
                        : 'Tiền dư thanh toán'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono">
                    <span>Gốc: <strong>{formatVND(adv.originalAmount)}</strong></span>
                    <span>Còn dư: <strong className="text-indigo-700">{formatVND(adv.remainingAmount)}</strong></span>
                    <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-sans font-bold">
                      {adv.status} →
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderDeliveryDetail = (del: DeliveryRecord) => {
    const linkedAllocs = paymentAllocations.filter((a) => a.deliveryId === del.id);

    return (
      <div className="space-y-5">
        {del.isVoided && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-medium space-y-0.5">
            <div className="font-bold uppercase tracking-wider">PHIẾU GIAO NÀY ĐÃ BỊ HỦY ĐỒNG BỘ</div>
            <div>
              Lý do: <strong>{del.voidReason || 'Hủy đơn hàng liên quan'}</strong>
              {del.voidedBy ? ` · Người hủy: ${del.voidedBy}` : ''}
            </div>
          </div>
        )}
        {/* Top Banner */}
        <div className={`flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border ${
          del.isVoided ? 'bg-slate-100 border-slate-300' : 'bg-blue-50 border-blue-200'
        }`}>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono font-bold text-base px-2.5 py-0.5 rounded bg-white text-blue-800 border border-blue-300">
                {del.deliveryNumber}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded text-xs font-bold border ${
                  del.isVoided
                    ? 'bg-rose-100 text-rose-800 border-rose-300'
                    : del.paymentStatus === 'Đã thanh toán đủ'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : del.paymentStatus === 'Thanh toán một phần'
                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                    : 'bg-rose-100 text-rose-800 border-rose-300'
                }`}
              >
                {del.isVoided ? 'Đã hủy phiếu' : del.paymentStatus}
              </span>
            </div>
            <div className="text-xs text-slate-600 flex items-center gap-1.5 pt-1">
              <Calendar className="w-3.5 h-3.5 text-blue-700" />
              <span>Ngày giao hàng:</span>
              <strong className="font-mono text-slate-900">{formatDateDDMMYYYY(del.deliveryDate)}</strong>
              <span className="text-slate-400">Lập phiếu: {formatDateTimeVN(del.createdAt)}</span>
            </div>
          </div>

          <div className="text-right">
            <span className="text-xs font-semibold text-slate-600 uppercase block">
              Còn nợ đợt giao này
            </span>
            <strong
              className={`text-2xl font-bold font-mono ${
                del.remainingDebt > 0 ? 'text-rose-600' : 'text-emerald-700'
              }`}
            >
              {formatVND(del.remainingDebt)}
            </strong>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-xs text-slate-500 block">Tổng SL giao</span>
            <strong className="text-base font-bold font-mono text-slate-900 mt-1 block">
              {formatNumber(del.totalQty)} SP
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-xs text-slate-500 block">Tiền hàng (trước VAT)</span>
            <strong className="text-base font-bold font-mono text-slate-800 mt-1 block">
              {formatVND(del.subtotal)}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-xs text-slate-500 block">Thuế VAT ({Math.round(del.vatRate * 100)}%)</span>
            <strong className="text-base font-bold font-mono text-slate-800 mt-1 block">
              {formatVND(del.vatAmount)}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200">
            <span className="text-xs text-blue-700 block">Phải thu đợt giao</span>
            <strong className="text-base font-bold font-mono text-blue-900 mt-1 block">
              {formatVND(del.totalAmount)}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
            <span className="text-xs text-emerald-700 block">Đã thu đợt này</span>
            <strong className="text-base font-bold font-mono text-emerald-700 mt-1 block">
              {formatVND(del.paidAmount)}
            </strong>
          </div>
        </div>

        {/* Customer + Transport Info */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {renderCustomerBlock(del.customerCode, del.customerName, del.customerType)}

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-600">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-blue-600" />
              Thông Tin Giao Nhận & Đơn Hàng
            </span>
            <div>
              Người giao / Xe: <strong className="text-slate-900">{del.driverName || 'Chưa ghi rõ'}</strong>
            </div>
            <div>
              Người xác nhận giao: <strong className="text-slate-900">{del.confirmedBy}</strong>
            </div>
            <div>
              Thuộc đơn hàng:
              <div className="mt-1">{renderOrderChips(del.orderIds)}</div>
            </div>
            {del.note && (
              <div className="pt-1 text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200">
                <strong className="text-slate-500 block text-[11px] mb-0.5">Ghi chú phiếu giao:</strong>
                {del.note}
              </div>
            )}
          </div>
        </div>

        {/* Delivered Line Items Table */}
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
            <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <PackageCheck className="w-4 h-4 text-blue-600" />
              Chi Tiết Mặt Hàng Thực Giao Trong Đợt ({del.items.length} dòng)
            </h5>
          </div>
          <div className="overflow-x-auto bg-white">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-600 text-[11px] uppercase border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Đơn</th>
                  <th className="py-2.5 px-3">Sản phẩm & Quy cách</th>
                  <th className="py-2.5 px-3 text-right">Tổng đặt</th>
                  <th className="py-2.5 px-3 text-right">Đã giao trước</th>
                  <th className="py-2.5 px-3 text-right">Giao đợt này</th>
                  <th className="py-2.5 px-3 text-right">Còn lại</th>
                  <th className="py-2.5 px-3 text-right">Đơn giá</th>
                  <th className="py-2.5 px-3 text-right">Thành tiền (+VAT)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {del.items.map((it, idx) => (
                  <tr key={`${it.orderId}-${it.orderItemId || idx}`} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono font-bold text-blue-700">#{it.orderId}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{it.productName}</div>
                      <div className="text-[11px] text-slate-500">
                        {[it.productCode, it.material, it.color, it.size].filter(Boolean).join(' • ')}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                      {formatNumber(it.orderedQty)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-500">
                      {formatNumber(it.deliveredPreviouslyQty)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-700">
                      +{formatNumber(it.deliveredQty)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-amber-700">
                      {formatNumber(it.remainingQtyAfter)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                      {formatVND(it.unitPrice)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                      {formatVND(it.lineTotalWithVat)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Linked Payment Allocations for this Delivery */}
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
            <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <Banknote className="w-4 h-4 text-emerald-600" />
              Lịch Sử Thu Tiền & Cấn Trừ Của Phiếu Này ({linkedAllocs.length} lần)
            </h5>
          </div>
          {linkedAllocs.length === 0 ? (
            <div className="p-4 text-xs text-slate-500 bg-white">
              Phiếu giao này chưa ghi nhận lần thanh toán hoặc cấn trừ nào.
            </div>
          ) : (
            <div className="overflow-x-auto bg-white">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead className="bg-slate-50 text-slate-600 text-[11px] uppercase border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Thời gian</th>
                    <th className="py-2.5 px-3">Mã giao dịch gốc</th>
                    <th className="py-2.5 px-3 text-right">Đã phân bổ</th>
                    <th className="py-2.5 px-3 text-right">Nợ còn sau</th>
                    <th className="py-2.5 px-3">Kiểu & Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {linkedAllocs.map((al) => {
                    const parentPay = findPayment(al.paymentId);
                    return (
                      <tr key={al.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                          {formatDateTimeVN(al.allocatedAt)}
                        </td>
                        <td className="py-2.5 px-3">
                          {parentPay ? (
                            <button
                              type="button"
                              onClick={() => onSelectTarget({ kind: 'payment', payment: parentPay })}
                              className="font-mono font-bold text-blue-700 hover:underline cursor-pointer"
                            >
                              {al.paymentId}
                            </button>
                          ) : (
                            <span className="font-mono font-bold text-slate-800">{al.paymentId}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                          +{formatVND(al.allocatedAmount)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">
                          {al.targetDebtAfter === 0 ? (
                            <span className="text-emerald-700">0 ₫</span>
                          ) : (
                            <span className="text-rose-600">{formatVND(al.targetDebtAfter)}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600">
                          <span className="font-bold text-indigo-700 mr-1.5">[{al.allocationMode}]</span>
                          {al.note || `Xác nhận bởi ${al.createdBy}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderAllocationDetail = (al: PaymentAllocation) => {
    const parentPay = findPayment(al.paymentId);
    const targetDel = findDelivery(al.deliveryId);
    const orderIdsList = (al.orderId || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-indigo-50 border border-indigo-200">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono font-bold text-sm px-2.5 py-0.5 rounded bg-white text-indigo-800 border border-indigo-300">
                {al.id}
              </span>
              <span className="px-2.5 py-0.5 rounded text-xs font-bold bg-indigo-600 text-white">
                {al.allocationMode === 'FIFO'
                  ? 'Phân bổ tự động FIFO (Phiếu cũ trước)'
                  : al.allocationMode === 'ADVANCE_OFFSET'
                  ? 'Cấn trừ từ Trả trước / Cọc dư'
                  : 'Phân bổ thủ công'}
              </span>
            </div>
            <div className="text-xs text-slate-600 flex items-center gap-1.5 pt-1">
              <Calendar className="w-3.5 h-3.5 text-indigo-700" />
              <span>Thời điểm phân bổ:</span>
              <strong className="font-mono text-slate-900">{formatDateTimeVN(al.allocatedAt)}</strong>
            </div>
          </div>

          <div className="text-right">
            <span className="text-xs font-semibold text-indigo-700 uppercase block">
              Số tiền phân bổ
            </span>
            <strong className="text-2xl font-bold font-mono text-emerald-700">
              +{formatVND(al.allocatedAmount)}
            </strong>
          </div>
        </div>

        {/* Before / Allocated / After */}
        <div className="grid grid-cols-3 gap-3">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-xs text-slate-500 block">Nợ phiếu trước phân bổ</span>
            <strong className="text-lg font-bold font-mono text-slate-800 mt-1 block">
              {formatVND(al.targetDebtBefore)}
            </strong>
          </div>
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
            <span className="text-xs text-emerald-700 block">Số tiền trừ nợ</span>
            <strong className="text-lg font-bold font-mono text-emerald-700 mt-1 block">
              -{formatVND(al.allocatedAmount)}
            </strong>
          </div>
          <div className="p-4 rounded-xl bg-rose-50/70 border border-rose-200">
            <span className="text-xs text-rose-700 block">Nợ phiếu còn sau phân bổ</span>
            <strong
              className={`text-lg font-bold font-mono mt-1 block ${
                al.targetDebtAfter > 0 ? 'text-rose-600' : 'text-emerald-700'
              }`}
            >
              {al.targetDebtAfter === 0 ? '0 ₫ (Đã tất toán)' : formatVND(al.targetDebtAfter)}
            </strong>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {renderCustomerBlock(al.customerCode, al.customerName)}

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs text-slate-600">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
              Liên Kết Chứng Từ Gốc
            </span>
            <div>
              Giao dịch thu tiền:{' '}
              {parentPay ? (
                <button
                  type="button"
                  onClick={() => onSelectTarget({ kind: 'payment', payment: parentPay })}
                  className="font-mono font-bold text-blue-700 hover:underline cursor-pointer"
                >
                  {al.paymentId} (Xem biên lai →)
                </button>
              ) : (
                <strong className="font-mono text-slate-800">{al.paymentId}</strong>
              )}
            </div>
            <div>
              Phiếu giao hàng:{' '}
              {targetDel ? (
                <button
                  type="button"
                  onClick={() => onSelectTarget({ kind: 'delivery', delivery: targetDel })}
                  className="font-mono font-bold text-blue-700 hover:underline cursor-pointer"
                >
                  {al.deliveryNumber || al.deliveryId} (Xem phiếu giao →)
                </button>
              ) : (
                <strong className="font-mono text-slate-800">{al.deliveryNumber || al.deliveryId}</strong>
              )}
            </div>
            <div>
              Đơn hàng:
              <div className="mt-1">{renderOrderChips(orderIdsList)}</div>
            </div>
            <div>
              Người thực hiện: <strong className="text-slate-900">{al.createdBy}</strong>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 text-sm">
          <span className="text-xs font-bold uppercase tracking-wider text-amber-800 block mb-1">
            Diễn Giải Chi Tiết
          </span>
          <p className="text-slate-800">{al.note || 'Không có ghi chú thêm.'}</p>
        </div>
      </div>
    );
  };

  const renderAdvanceDetail = (adv: CustomerAdvance) => {
    const parentPay = findPayment(adv.paymentId);
    const usedPercent =
      adv.originalAmount > 0 ? Math.min(100, Math.round((adv.usedAmount / adv.originalAmount) * 100)) : 0;
    const offsetsFromThis = paymentAllocations.filter(
      (a) => a.paymentId === adv.paymentId && a.allocationMode === 'ADVANCE_OFFSET'
    );
    const custUnpaidDel = deliveries.find(
      (d) =>
        !d.isVoided &&
        d.remainingDebt > 0 &&
        ((adv.customerCode &&
          normalizeCustomerCode(d.customerCode) === normalizeCustomerCode(adv.customerCode)) ||
          d.customerName.trim().toLowerCase() === adv.customerName.trim().toLowerCase())
    );

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono font-bold text-sm px-2.5 py-0.5 rounded bg-white text-amber-800 border border-amber-300">
                {adv.id}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded text-xs font-bold ${
                  adv.status === 'Còn dư'
                    ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {adv.status}
              </span>
            </div>
            <div className="text-xs text-slate-600 flex items-center gap-1.5 pt-1">
              <Calendar className="w-3.5 h-3.5 text-amber-700" />
              <span>Ngày nhận cọc / trả dư:</span>
              <strong className="font-mono text-slate-900">{formatDateTimeVN(adv.receivedAt)}</strong>
            </div>
          </div>

          <div className="text-right">
            <span className="text-xs font-semibold text-indigo-700 uppercase block">
              Số dư còn lại có thể cấn trừ
            </span>
            <strong className="text-2xl font-bold font-mono text-indigo-700">
              {formatVND(adv.remainingAmount)}
            </strong>
          </div>
        </div>

        {/* Metrics + Progress */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
          <div className="grid grid-cols-3 gap-3 text-sm">
            <div>
              <span className="text-xs text-slate-500 block">Số tiền ban đầu</span>
              <strong className="text-base font-bold font-mono text-slate-900">
                {formatVND(adv.originalAmount)}
              </strong>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Đã cấn trừ vào phiếu giao</span>
              <strong className="text-base font-bold font-mono text-emerald-700">
                {formatVND(adv.usedAmount)}
              </strong>
            </div>
            <div>
              <span className="text-xs text-indigo-700 block">Còn dư hiện tại</span>
              <strong className="text-base font-bold font-mono text-indigo-700">
                {formatVND(adv.remainingAmount)}
              </strong>
            </div>
          </div>
          <div>
            <div className="flex justify-between text-[11px] text-slate-500 mb-1">
              <span>Tiến độ đã sử dụng cấn trừ</span>
              <span className="font-mono font-bold">{usedPercent}%</span>
            </div>
            <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-600 rounded-full transition-all"
                style={{ width: `${usedPercent}%` }}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {renderCustomerBlock(adv.customerCode, adv.customerName)}

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-600">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
              Nguồn Gốc & Chứng Từ Liên Quan
            </span>
            <div>
              Loại nguồn:{' '}
              <strong className="text-slate-900">
                {adv.sourceType === 'order_deposit'
                  ? `Tiền đặt cọc trước khi giao hàng (Đơn #${adv.orderId || '—'})`
                  : 'Thanh toán thừa / vượt công nợ phiếu giao'}
              </strong>
            </div>
            <div>
              Giao dịch thu tiền gốc:{' '}
              {parentPay ? (
                <button
                  type="button"
                  onClick={() => onSelectTarget({ kind: 'payment', payment: parentPay })}
                  className="font-mono font-bold text-blue-700 hover:underline cursor-pointer"
                >
                  {adv.paymentId} (Xem biên lai →)
                </button>
              ) : (
                <strong className="font-mono">{adv.paymentId}</strong>
              )}
            </div>
            {adv.orderId && (
              <div>
                Đơn đặt hàng gốc: <div className="mt-1">{renderOrderChips([adv.orderId])}</div>
              </div>
            )}
            {adv.note && (
              <div className="p-2.5 rounded-lg bg-white border border-slate-200 text-slate-700">
                {adv.note}
              </div>
            )}
          </div>
        </div>

        {/* History of Offsets */}
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
            <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Lịch Sử Các Lần Đã Cấn Trừ Từ Khoản Này ({offsetsFromThis.length})
            </h5>
          </div>
          {offsetsFromThis.length === 0 ? (
            <div className="p-4 text-xs text-slate-500 bg-white">
              Khoản trả trước này chưa cấn trừ vào phiếu giao nào.
              {custUnpaidDel && onOpenPaymentForDelivery && adv.remainingAmount > 0 && (
                <span className="block mt-1 text-indigo-700 font-semibold">
                  Khách hàng đang có phiếu giao còn nợ ({custUnpaidDel.deliveryNumber}) — bạn có thể bấm nút "Cấn trừ FIFO ngay" bên dưới!
                </span>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto bg-white">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead className="bg-slate-50 text-slate-600 text-[11px] uppercase border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Ngày cấn trừ</th>
                    <th className="py-2.5 px-3">Phiếu giao</th>
                    <th className="py-2.5 px-3 text-right">Số cấn trừ</th>
                    <th className="py-2.5 px-3">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {offsetsFromThis.map((al) => (
                    <tr key={al.id}>
                      <td className="py-2.5 px-3 font-mono">{formatDateTimeVN(al.allocatedAt)}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-blue-700">
                        {al.deliveryNumber}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                        {formatVND(al.allocatedAmount)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{al.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  };

  // Modal Title & Icon
  const headerMeta =
    target.kind === 'payment'
      ? {
          icon: <Receipt className="w-5 h-5 text-emerald-600" />,
          title: `Chi Tiết Giao Dịch Thu Tiền (${target.payment.id})`,
          sub: 'Biên lai thu tiền thực tế & chi tiết phân bổ từng phiếu giao',
        }
      : target.kind === 'delivery'
      ? {
          icon: <Truck className="w-5 h-5 text-blue-600" />,
          title: `Chi Tiết Phiếu Giao Hàng (${target.delivery.deliveryNumber})`,
          sub: 'Chi tiết mặt hàng thực giao, giá trị +VAT và lịch sử thu tiền đợt giao',
        }
      : target.kind === 'allocation'
      ? {
          icon: <ArrowDownUp className="w-5 h-5 text-indigo-600" />,
          title: `Chi Tiết Bản Ghi Phân Bổ (${target.allocation.id})`,
          sub: 'Theo dõi dòng tiền trừ nợ theo FIFO / Thủ công / Cấn trừ cọc',
        }
      : {
          icon: <Coins className="w-5 h-5 text-amber-600" />,
          title: `Chi Tiết Khoản Trả Trước / Cọc Dư (${target.advance.id})`,
          sub: 'Số dư tiền cọc trước giao & lịch sử đối trừ vào các đợt giao hàng',
        };

  return (
    <div
      className="ledger-print-overlay fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="ledger-print-container bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-white border border-slate-200 shadow-2xs shrink-0">
              {headerMeta.icon}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {headerMeta.title}
              </h3>
              <p className="text-xs text-slate-500 truncate">{headerMeta.sub}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div ref={printRef} className="ledger-print-body p-4 sm:p-6 overflow-y-auto flex-1">
          {liveTarget.kind === 'payment' && renderPaymentDetail(liveTarget.payment)}
          {liveTarget.kind === 'delivery' && renderDeliveryDetail(liveTarget.delivery)}
          {liveTarget.kind === 'allocation' && renderAllocationDetail(liveTarget.allocation)}
          {liveTarget.kind === 'advance' && renderAdvanceDetail(liveTarget.advance)}
        </div>

        {/* Inline Reversal Confirmation Box */}
        {showReverseForm && liveTarget.kind === 'payment' && onReversePayment && (
          <div className="px-5 py-3 bg-rose-50 border-t border-rose-200 space-y-2 text-xs shrink-0">
            <div className="font-bold text-rose-900">
              Điều chỉnh / Hủy hoàn tác giao dịch {liveTarget.payment.id} ({formatVND(liveTarget.payment.amount)})
            </div>
            <p className="text-rose-700 text-[11px]">
              Hệ thống sẽ lập bút toán điều chỉnh âm, hoàn lại công nợ các phiếu giao đã trừ và cập nhật lại đơn hàng.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={reverseReason}
                onChange={(e) => {
                  setReverseReason(e.target.value);
                  setReverseError(null);
                }}
                placeholder="Nhập lý do điều chỉnh (VD: Khách chuyển nhầm số tiền / sai tài khoản)..."
                className="flex-1 px-3 py-1.5 bg-white border border-rose-300 rounded-lg text-xs"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isReversing}
                  onClick={async () => {
                    if (!reverseReason.trim()) {
                      setReverseError('Vui lòng nhập lý do điều chỉnh.');
                      return;
                    }
                    setIsReversing(true);
                    setReverseError(null);
                    try {
                      await onReversePayment({
                        paymentId: liveTarget.payment.id,
                        reason: reverseReason.trim(),
                      });
                      setShowReverseForm(false);
                    } catch (err: any) {
                      setReverseError(err?.message || 'Không thể hoàn tác giao dịch.');
                    } finally {
                      setIsReversing(false);
                    }
                  }}
                  className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold rounded-lg cursor-pointer"
                >
                  {isReversing ? 'Đang xử lý...' : 'Xác nhận hoàn tác'}
                </button>
                <button
                  type="button"
                  disabled={isReversing}
                  onClick={() => {
                    setShowReverseForm(false);
                    setReverseError(null);
                  }}
                  className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 font-semibold rounded-lg cursor-pointer"
                >
                  Hủy
                </button>
              </div>
            </div>
            {reverseError && <p className="text-rose-700 font-semibold text-[11px]">{reverseError}</p>}
          </div>
        )}

        {/* Modal Footer Actions */}
        <div className="no-print px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrintDetail}
              className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{liveTarget.kind === 'payment' ? 'In phiếu thu' : 'In phiếu chi tiết'}</span>
            </button>
            {liveTarget.kind === 'payment' &&
              !liveTarget.payment.isReversed &&
              liveTarget.payment.kind !== 'adjustment' &&
              canAdjustPayment &&
              onReversePayment &&
              !showReverseForm && (
                <button
                  type="button"
                  onClick={() => setShowReverseForm(true)}
                  className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 rounded-lg text-xs font-bold cursor-pointer"
                >
                  Điều chỉnh / Hủy GD
                </button>
              )}
          </div>

          <div className="flex items-center gap-2">
            {liveTarget.kind === 'delivery' &&
              !liveTarget.delivery.isVoided &&
              liveTarget.delivery.remainingDebt > 0 &&
              onOpenPaymentForDelivery && (
                <button
                  type="button"
                  onClick={() => {
                    const del = liveTarget.delivery;
                    onClose();
                    onOpenPaymentForDelivery(del);
                  }}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Banknote className="w-4 h-4" />
                  <span>Thu tiền / Cấn trừ phiếu này</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

            {liveTarget.kind === 'advance' &&
              liveTarget.advance.remainingAmount > 0 &&
              onOpenPaymentForDelivery && (() => {
                const custDel = deliveries.find(
                  (d) =>
                    !d.isVoided &&
                    d.remainingDebt > 0 &&
                    ((liveTarget.advance.customerCode &&
                      normalizeCustomerCode(d.customerCode) ===
                        normalizeCustomerCode(liveTarget.advance.customerCode)) ||
                      d.customerName.trim().toLowerCase() ===
                        liveTarget.advance.customerName.trim().toLowerCase())
                );
                if (!custDel) return null;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPaymentForDelivery(custDel);
                    }}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Cấn trừ FIFO vào {custDel.deliveryNumber}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                );
              })()}

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
