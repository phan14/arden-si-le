import React, { useState, useMemo } from 'react';
import {
  Receipt,
  CheckCircle,
  Clock,
  Printer,
  ChevronDown,
  ChevronRight,
  Sparkles
} from 'lucide-react';
import { Order } from '../types/order';
import { formatVND, formatNumber } from '../utils/orderCalculations';

interface VatBatchViewProps {
  orders: Order[];
  onBatchUpdateStatus: (batchName: string, status: Order['vatInvoiceStatus']) => Promise<void>;
  onPrintBatch: (batchName: string, batchOrders: Order[]) => void;
}

export const VatBatchView: React.FC<VatBatchViewProps> = ({
  orders,
  onBatchUpdateStatus,
  onPrintBatch,
}) => {
  // Group orders by VAT Batch
  const batchSummaries = useMemo(() => {
    const map: { [key: string]: Order[] } = {};
    orders.forEach((o) => {
      const batch = o.vatBatch || 'Chưa phân đợt';
      if (!map[batch]) map[batch] = [];
      map[batch].push(o);
    });

    const entries = Object.entries(map);
    // Sort batches naturally (Đợt 1, Đợt 2... Đợt 7, Đợt 8...)
    entries.sort((a, b) => {
      const numA = parseInt(a[0].replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(b[0].replace(/\D/g, ''), 10) || 0;
      return numA - numB;
    });

    return entries.map(([batchName, batchOrders]) => {
      const orderCount = batchOrders.length;
      const totalOrderQty = batchOrders.reduce((sum, o) => sum + (Number(o.orderQty) || 0), 0);
      const totalDeliveredQty = batchOrders.reduce((sum, o) => sum + (Number(o.deliveredQty) || 0), 0);
      const totalActual = batchOrders.reduce((sum, o) => sum + (Number(o.actualTotal) || 0), 0);
      const totalVat = batchOrders.reduce((sum, o) => sum + (Number(o.vatAmount) || 0), 0);
      const totalWithVat = batchOrders.reduce((sum, o) => sum + (Number(o.totalWithVat) || 0), 0);

      // Determine majority status
      const exportedCount = batchOrders.filter((o) => o.vatInvoiceStatus === 'Đã xuất gộp').length;
      const isAllExported = exportedCount === orderCount;
      const isPartial = exportedCount > 0 && exportedCount < orderCount;

      const customerNames = Array.from(new Set(batchOrders.map((o) => o.customerName))).join(', ');
      const rates = Array.from(new Set(batchOrders.map((o) => `${(o.vatRate * 100).toFixed(0)}%`))).join(', ');

      return {
        batchName,
        orders: batchOrders,
        orderCount,
        customerNames,
        rates,
        totalOrderQty,
        totalDeliveredQty,
        totalActual,
        totalVat,
        totalWithVat,
        isAllExported,
        isPartial,
        exportedCount,
      };
    });
  }, [orders]);

  const latestBatchFromSummaries = batchSummaries.length > 0 ? batchSummaries[batchSummaries.length - 1].batchName : null;
  const [expandedBatch, setExpandedBatch] = useState<string | null>(latestBatchFromSummaries);
  const [updatingBatch, setUpdatingBatch] = useState<string | null>(null);

  const handleToggleBatchStatus = async (batchName: string, currentExported: boolean) => {
    setUpdatingBatch(batchName);
    try {
      const newStatus = currentExported ? 'Chờ xuất gộp' : 'Đã xuất gộp';
      await onBatchUpdateStatus(batchName, newStatus);
    } catch (e) {
      console.error('Failed to update VAT batch status:', e);
    } finally {
      setUpdatingBatch(null);
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* View Header */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-blue-600" />
            <h3 className="text-base font-bold text-slate-900">Quản Lý & Gom Đợt Xuất Hóa Đơn VAT</h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Gom nhóm các đơn hàng may mặc theo từng đợt để tính tổng thuế VAT, xuất bảng kê thanh toán và cập nhật trạng thái hóa đơn đỏ.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500">
            Tổng số đợt: <strong className="font-mono tabular-nums text-slate-900">{batchSummaries.length}</strong> đợt
          </span>
        </div>
      </div>

      {/* Batch Cards List */}
      <div className="space-y-4">
        {batchSummaries.map((b) => {
          const isExpanded = expandedBatch === b.batchName;
          const isUpdating = updatingBatch === b.batchName;

          return (
            <div
              key={b.batchName}
              className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden transition-all"
            >
              {/* Batch Card Header Summary */}
              <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 bg-slate-50/50 hover:bg-slate-50 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setExpandedBatch(isExpanded ? null : b.batchName)}
                    className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
                  >
                    {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  </button>

                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-bold text-slate-900">{b.batchName}</h4>
                      <span className="text-slate-300">·</span>
                      <span className="text-xs text-slate-600 font-medium">{b.customerNames}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-xs font-mono tabular-nums text-slate-500">{b.orderCount} đơn hàng</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Thuế suất áp dụng: <strong className="font-mono text-slate-600">{b.rates}</strong>
                    </div>
                  </div>
                </div>

                {/* Financial Totals Strip */}
                <div className="flex items-center gap-6 text-xs font-mono tabular-nums">
                  <div className="text-right hidden sm:block">
                    <span className="text-[11px] text-slate-400 block font-sans">Tổng SL giao:</span>
                    <span className="font-semibold text-slate-800">{formatNumber(b.totalDeliveredQty)} cái</span>
                  </div>

                  <div className="text-right">
                    <span className="text-[11px] text-slate-400 block font-sans">Tiền trước thuế:</span>
                    <span className="font-semibold text-slate-800">{formatVND(b.totalActual)}</span>
                  </div>

                  <div className="text-right">
                    <span className="text-[11px] text-slate-400 block font-sans">Thuế VAT:</span>
                    <span className="font-semibold text-slate-600">{formatVND(b.totalVat)}</span>
                  </div>

                  <div className="text-right">
                    <span className="text-[11px] text-slate-400 block font-sans">Tổng (+Thuế):</span>
                    <span className="font-bold text-blue-700 text-sm">{formatVND(b.totalWithVat)}</span>
                  </div>
                </div>

                {/* Actions: Print & Toggle Status */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onPrintBatch(b.batchName, b.orders)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-500" />
                    <span>In bảng kê</span>
                  </button>

                  <button
                    disabled={isUpdating}
                    onClick={() => handleToggleBatchStatus(b.batchName, b.isAllExported)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors shadow-xs ${
                      b.isAllExported
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-300 hover:bg-emerald-100'
                        : 'bg-blue-600 text-white hover:bg-blue-700'
                    }`}
                  >
                    {b.isAllExported ? (
                      <>
                        <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Đã xuất gộp HĐ</span>
                      </>
                    ) : (
                      <>
                        <Clock className="w-3.5 h-3.5" />
                        <span>Chốt xuất gộp</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Collapsible Order Items Table */}
              {isExpanded && (
                <div className="p-4 bg-white overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-[11px] text-slate-500 uppercase font-semibold border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">Mã đơn</th>
                        <th className="py-2 px-3">Tên sản phẩm</th>
                        <th className="py-2 px-3">Chất liệu</th>
                        <th className="py-2 px-3">Màu</th>
                        <th className="py-2 px-3">Size</th>
                        <th className="py-2 px-3 text-right">SL đặt</th>
                        <th className="py-2 px-3 text-right">SL giao</th>
                        <th className="py-2 px-3 text-right">Đơn giá</th>
                        <th className="py-2 px-3 text-right">Thành tiền</th>
                        <th className="py-2 px-3 text-right">Tiền thuế VAT</th>
                        <th className="py-2 px-3 text-right">Tổng (+Thuế)</th>
                        <th className="py-2 px-3 text-center">Trạng thái HĐ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {b.orders.map((order) => (
                        <tr key={order.id} className="hover:bg-slate-50/80">
                          <td className="py-2 px-3 font-mono font-medium text-blue-600">{order.id}</td>
                          <td className="py-2 px-3 font-medium text-slate-900">{order.productName}</td>
                          <td className="py-2 px-3 text-slate-600">{order.material}</td>
                          <td className="py-2 px-3 text-slate-600">{order.color}</td>
                          <td className="py-2 px-3 font-mono text-slate-600">{order.size}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatNumber(order.orderQty)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                            {formatNumber(order.deliveredQty)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                            {formatVND(order.unitPrice)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatVND(order.actualTotal)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                            {formatVND(order.vatAmount)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-blue-700">
                            {formatVND(order.totalWithVat)}
                          </td>
                          <td className="py-2 px-3 text-center">
                            <span
                              className={`text-[11px] font-medium ${
                                order.vatInvoiceStatus === 'Đã xuất gộp'
                                  ? 'text-emerald-700'
                                  : order.vatInvoiceStatus === 'Chờ xuất gộp'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {order.vatInvoiceStatus}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
