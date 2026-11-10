import React, { useState } from 'react';
import {
  ShieldAlert,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  X,
  Lock,
  Trash2,
  CheckCircle2,
} from 'lucide-react';

interface SystemMaintenanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoadSampleData: () => void;
  onResetData: () => void;
  ordersCount: number;
}

export const SystemMaintenanceModal: React.FC<SystemMaintenanceModalProps> = ({
  isOpen,
  onClose,
  onLoadSampleData,
  onResetData,
  ordersCount,
}) => {
  const [confirmText, setConfirmText] = useState('');
  const [agreeReset, setAgreeReset] = useState(false);
  const [agreeSample, setAgreeSample] = useState(false);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-60 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden animate-in zoom-in-95">
        
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-white flex items-center gap-2">
                Bảo Trì Dữ Liệu & Khôi Phục Hệ Thống
              </h3>
              <p className="text-[11px] text-slate-400">
                Khu vực kỹ thuật nâng cao — Đã khóa để tránh bấm nhầm mất dữ liệu
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          {/* Warning Banner */}
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span className="font-bold text-[11px] uppercase tracking-wide block">
                Cảnh báo quan trọng:
              </span>
              <p className="text-[11px] leading-relaxed">
                Các chức năng tại đây sẽ <strong>ghi đè</strong> hoặc <strong>xóa vĩnh viễn</strong> dữ liệu đơn hàng thực tế của xưởng trên ứng dụng và Google Sheet. Vui lòng chỉ sử dụng khi bạn thực sự muốn thiết lập lại từ đầu.
              </p>
            </div>
          </div>

          {/* Action 1: Load Sample Test Data */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-slate-800">
                <Sparkles className="w-4 h-4 text-blue-600" />
                <span>Nạp 6 đơn hàng mẫu thử nghiệm (DN1 - DN6)</span>
              </div>
              <span className="text-[10px] bg-blue-100 text-blue-800 font-semibold px-2 py-0.5 rounded-full">
                Test mẫu
              </span>
            </div>
            <p className="text-slate-600 text-[11px] leading-relaxed">
              Dùng để đưa 6 đơn hàng may mặc mẫu của Thiên Ân vào app nhằm mục đích kiểm tra tính năng tính tiền, in ấn và biểu đồ.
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
              <span className="text-[10px] bg-rose-100 text-rose-800 font-bold px-2 py-0.5 rounded-full">
                Nguy hiểm
              </span>
            </div>
            <p className="text-slate-600 text-[11px] leading-relaxed">
              Xóa sạch toàn bộ {ordersCount} đơn hàng, toàn bộ danh sách khách hàng và hợp đồng trên App lẫn cả 2 sheet (Đơn Hàng & Khách Hàng) trên Google Sheet về 0 dòng.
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
