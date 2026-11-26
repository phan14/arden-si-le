import React, { useState, useRef } from 'react';
import {
  AlertTriangle,
  RotateCcw,
  Sparkles,
  X,
  Lock,
  Trash2,
  Download,
  Upload,
  CheckCircle2,
} from 'lucide-react';
import {
  Customer,
  CustomerAdvance,
  DeliveryRecord,
  Order,
  PaymentAllocation,
  PaymentTransaction,
  SalesReturnRecord,
  ValueAdjustmentRecord,
  VatInvoice,
} from '../types/order';

export interface SystemBackupPayload {
  exportedAt: string;
  version: number;
  orders: Order[];
  customers: Customer[];
  payments: PaymentTransaction[];
  vatInvoices: VatInvoice[];
  deliveries?: DeliveryRecord[];
  paymentAllocations?: PaymentAllocation[];
  customerAdvances?: CustomerAdvance[];
  salesReturns?: SalesReturnRecord[];
  valueAdjustments?: ValueAdjustmentRecord[];
}

interface SystemMaintenanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoadSampleData: () => void;
  onResetData: () => void;
  canResetSystem?: boolean;
  canExportBackup?: boolean;
  ordersCount: number;
  onExportBackup?: () => SystemBackupPayload;
  onRestoreBackup?: (payload: SystemBackupPayload) => Promise<void>;
}

export const SystemMaintenanceModal: React.FC<SystemMaintenanceModalProps> = ({
  isOpen,
  onClose,
  onLoadSampleData,
  onResetData,
  canResetSystem = true,
  canExportBackup = true,
  ordersCount,
  onExportBackup,
  onRestoreBackup,
}) => {
  const [confirmText, setConfirmText] = useState('');
  const [agreeReset, setAgreeReset] = useState(false);
  const [agreeSample, setAgreeSample] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleDownloadJsonBackup = () => {
    if (!onExportBackup) return;
    const data = onExportBackup();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ARDEN_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMessage(
      `✓ Đã xuất sao lưu (${data.orders.length} đơn, ${data.customers.length} khách, ${(data.deliveries || []).length} phiếu giao, ${data.payments.length} giao dịch TT, ${(data.paymentAllocations || []).length} phân bổ).`
    );
  };

  const handleFileRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onRestoreBackup) return;
    setIsRestoring(true);
    setBackupMessage(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<SystemBackupPayload>;
      if (!Array.isArray(parsed.orders) || !Array.isArray(parsed.customers)) {
        throw new Error('File JSON không đúng cấu trúc sao lưu của hệ thống.');
      }
      await onRestoreBackup({
        exportedAt: parsed.exportedAt || new Date().toISOString(),
        version: parsed.version || 4,
        orders: parsed.orders,
        customers: parsed.customers,
        payments: Array.isArray(parsed.payments) ? parsed.payments : [],
        vatInvoices: Array.isArray(parsed.vatInvoices) ? parsed.vatInvoices : [],
        deliveries: Array.isArray(parsed.deliveries) ? parsed.deliveries : [],
        paymentAllocations: Array.isArray(parsed.paymentAllocations) ? parsed.paymentAllocations : [],
        customerAdvances: Array.isArray(parsed.customerAdvances) ? parsed.customerAdvances : [],
        salesReturns: Array.isArray(parsed.salesReturns) ? parsed.salesReturns : [],
        valueAdjustments: Array.isArray(parsed.valueAdjustments) ? parsed.valueAdjustments : [],
      });
      setBackupMessage(
        `✓ Đã khôi phục thành công ${parsed.orders.length} đơn hàng, ${(parsed.deliveries || []).length} phiếu giao và ${parsed.customers.length} khách hàng!`
      );
    } catch (err: any) {
      setBackupMessage(`❌ Lỗi khôi phục: ${err?.message || 'File không hợp lệ'}`);
    } finally {
      setIsRestoring(false);
      e.target.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-60 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden animate-in zoom-in-95 my-4">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-white">
                Sao Lưu, Khôi Phục & Bảo Trì Hệ Thống
              </h3>
              <p className="text-[11px] text-slate-400">
                Xuất file JSON dự phòng hoặc khôi phục / thiết lập lại dữ liệu xưởng
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs max-h-[78vh] overflow-y-auto">
          {/* Backup & Restore Section */}
          {(onExportBackup || onRestoreBackup) && (
            <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Sao Lưu & Khôi Phục Toàn Hệ Thống (JSON)
                </span>
                <span className="text-[10px] bg-emerald-100 text-emerald-800 font-semibold px-2 py-0.5 rounded">
                  An toàn dữ liệu
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Xuất toàn bộ Đơn hàng, Khách hàng (bao gồm ảnh mẫu), Phiếu giao, Lịch sử thanh toán và Hóa đơn VAT thành file dự phòng.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {onExportBackup && (
                  <button
                    type="button"
                    disabled={!canExportBackup}
                    onClick={handleDownloadJsonBackup}
                    title={!canExportBackup ? 'Chỉ Quản lý hoặc Admin được xuất sao lưu' : undefined}
                    className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Xuất Backup JSON</span>
                  </button>
                )}
                {onRestoreBackup && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleFileRestore}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={isRestoring || !canResetSystem}
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-2 bg-white border border-emerald-300 hover:bg-emerald-100 disabled:opacity-50 text-emerald-900 rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{isRestoring ? 'Đang khôi phục...' : 'Khôi phục JSON'}</span>
                    </button>
                  </>
                )}
              </div>

              {backupMessage && (
                <p className="text-[11px] font-medium text-emerald-800 bg-white p-2 rounded border border-emerald-200">
                  {backupMessage}
                </p>
              )}
            </div>
          )}

          {/* Action 1: Load Sample Test Data */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-slate-800">
                <Sparkles className="w-4 h-4 text-blue-600" />
                <span>Nạp Bộ Dữ Liệu Demo Đầy Đủ (DN1 - DN8)</span>
              </div>
              <span className="text-[10px] bg-blue-100 text-blue-800 font-semibold px-2 py-0.5 rounded">
                Test mẫu
              </span>
            </div>
            <p className="text-slate-600 text-[11px] leading-relaxed">
              Nạp 4 Khách hàng (Sỉ & Lẻ), 8 mẫu sản phẩm có hình ảnh, 8 đơn hàng đủ trạng thái thanh toán, 8 lịch sử thu tiền và 1 hóa đơn VAT mẫu để kiểm thử toàn bộ chức năng.
            </p>

            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={agreeSample}
                onChange={(e) => setAgreeSample(e.target.checked)}
                className="w-3.5 h-3.5 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
              />
              <span className="text-[11px] font-medium text-slate-700">
                Tôi muốn nạp dữ liệu mẫu thử nghiệm
              </span>
            </label>

            <button
              type="button"
              disabled={!agreeSample}
              onClick={() => {
                onClose();
                onLoadSampleData();
              }}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Xác nhận nạp dữ liệu mẫu</span>
            </button>
          </div>

          {/* Action 2: Reset / Wipe All Data */}
          <div className="p-3.5 bg-rose-50/60 border border-rose-200 rounded-xl space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-rose-800">
                <Trash2 className="w-4 h-4 text-rose-600" />
                <span>Xóa sạch toàn bộ dữ liệu (Khởi tạo trắng)</span>
              </div>
              <span className="text-[10px] bg-rose-100 text-rose-800 font-bold px-2 py-0.5 rounded">
                Chỉ Admin
              </span>
            </div>

            {!canResetSystem ? (
              <div className="p-2.5 bg-white border border-rose-200 rounded-lg text-[11px] text-rose-700 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Tài khoản hiện tại không có quyền ADMIN để xóa sạch hoặc khôi phục dữ liệu hệ thống.</span>
              </div>
            ) : (
              <>
                <p className="text-slate-600 text-[11px] leading-relaxed">
                  Xóa sạch toàn bộ {ordersCount} đơn hàng, khách hàng, phiếu giao, lịch sử thanh toán và hóa đơn VAT trên App và Google Sheet.
                </p>

                <label className="flex items-center gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={agreeReset}
                    onChange={(e) => setAgreeReset(e.target.checked)}
                    className="w-3.5 h-3.5 rounded text-rose-600 focus:ring-rose-500 cursor-pointer"
                  />
                  <span className="text-[11px] font-semibold text-rose-800">
                    Tôi hiểu thao tác này sẽ xóa sạch dữ liệu và không thể hoàn tác
                  </span>
                </label>

                {agreeReset && (
                  <div className="space-y-1.5 animate-in fade-in">
                    <span className="text-[11px] text-slate-600 font-medium block">
                      Nhập chữ <strong className="text-rose-700 font-bold">XÓA</strong> vào ô dưới để mở khóa:
                    </span>
                    <input
                      type="text"
                      value={confirmText}
                      onChange={(e) => setConfirmText(e.target.value)}
                      placeholder="Gõ chữ XÓA"
                      className="w-full px-3 py-1.5 bg-white border border-rose-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                )}

                <button
                  type="button"
                  disabled={!agreeReset || confirmText.trim().toUpperCase() !== 'XÓA'}
                  onClick={() => {
                    onClose();
                    onResetData();
                  }}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed shadow-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Xóa sạch toàn bộ dữ liệu</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-100 border-t border-slate-200 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold rounded-lg text-xs transition-colors cursor-pointer"
          >
            Đóng cửa sổ bảo trì
          </button>
        </div>
      </div>
    </div>
  );
};
