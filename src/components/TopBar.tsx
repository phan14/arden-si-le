import React, { useState, useRef, useEffect } from 'react';
import {
  Plus,
  Download,
  CloudCheck,
  CloudOff,
  Receipt,
  FileSpreadsheet,
  Menu,
  MoreVertical,
  Scissors,
  Truck,
  Layers,
  FileText,
  UserCheck,
  ChevronDown,
} from 'lucide-react';
import { ActiveTab, OperatorSession, Order } from '../types/order';
import { exportOrdersToExcel } from '../utils/orderCalculations';

interface TopBarProps {
  activeTab: ActiveTab;
  orders: Order[];
  operator?: OperatorSession;
  pendingOfflineCount?: number;
  onChangeOperator?: (session: OperatorSession) => void;
  onOpenCreateModal: () => void;
  onOpenBulkOrderModal: () => void;
  onOpenQuickBill: () => void;
  onOpenPartialDelivery: () => void;
  onOpenSheetSync: () => void;
  onOpenQuotation: () => void;
  onToggleMobileMenu?: () => void;
  isOnline: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  orders,
  operator,
  pendingOfflineCount = 0,
  onChangeOperator,
  onOpenCreateModal,
  onOpenBulkOrderModal,
  onOpenQuickBill,
  onOpenPartialDelivery,
  onOpenSheetSync,
  onOpenQuotation,
  onToggleMobileMenu,
  isOnline,
}) => {
  const [showMobileActions, setShowMobileActions] = useState(false);
  const [showDesktopTools, setShowDesktopTools] = useState(false);
  const [showOperatorPopover, setShowOperatorPopover] = useState(false);
  const [draftOpName, setDraftOpName] = useState(operator?.name || 'Nhân viên xưởng');
  const dropdownRef = useRef<HTMLDivElement>(null);
  const desktopToolsRef = useRef<HTMLDivElement>(null);
  const opPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowMobileActions(false);
      }
      if (desktopToolsRef.current && !desktopToolsRef.current.contains(event.target as Node)) {
        setShowDesktopTools(false);
      }
      if (opPopoverRef.current && !opPopoverRef.current.contains(event.target as Node)) {
        setShowOperatorPopover(false);
      }
    };
    if (showMobileActions || showDesktopTools || showOperatorPopover) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showMobileActions, showDesktopTools, showOperatorPopover]);

  const getBreadcrumbTitle = () => {
    switch (activeTab) {
      case 'dashboard':
        return 'Tổng Quan & Sơ Đồ Quy Trình';
      case 'orders':
        return 'Sổ Quản Lý Đơn Hàng';
      case 'production':
        return 'Tiến Độ Chuyền May & Công Đoạn';
      case 'customers':
        return 'Khách Hàng & Kho Mẫu SP Riêng';
      case 'payments-history':
        return 'Thu Tiền, Đợt Giao (GH-) & Công Nợ';
      case 'vat-batches':
        return 'Đợt Xuất Gộp Hóa Đơn VAT';
      case 'print-docs':
        return 'Chứng Từ & In Phiếu';
      case 'sync-manager':
        return 'Quản Lý Đồng Bộ Google Sheets (Hai Chiều)';
      default:
        return 'Quản lý đơn hàng';
    }
  };

  const handleExport = () => {
    exportOrdersToExcel(orders, `Don_Hang_May_Mac_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <header className="h-14 sm:h-16 px-3 sm:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-2 sm:gap-4 shrink-0 no-print z-20">
      {/* Zone 1: Mobile Hamburger & Contextual Title */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {onToggleMobileMenu && (
          <button
            onClick={onToggleMobileMenu}
            className="lg:hidden p-2 -ml-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
            title="Mở menu quản lý"
            aria-label="Mở menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        )}

        <div className="lg:hidden w-7 h-7 rounded-md bg-blue-600 flex items-center justify-center text-white shrink-0">
          <Scissors className="w-3.5 h-3.5" />
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider hidden sm:inline">
            ARDEN
          </span>
          <span className="text-slate-300 hidden sm:inline">/</span>
          <h2 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
            {getBreadcrumbTitle()}
          </h2>
        </div>
      </div>

      {/* Zone 2: Sync Status & Operator Switcher */}
      <div className="hidden xl:flex items-center gap-3 text-xs text-slate-500 whitespace-nowrap shrink-0">
        <div className="flex items-center gap-1.5">
          {isOnline ? (
            <>
              <CloudCheck className="w-4 h-4 text-emerald-600" />
              <span className="text-emerald-700 font-medium">
                {pendingOfflineCount > 0
                  ? `Đám mây online (đang đồng bộ ${pendingOfflineCount})`
                  : 'Đám mây online'}
              </span>
            </>
          ) : (
            <>
              <CloudOff className="w-4 h-4 text-amber-600" />
              <span className="text-amber-700 font-medium">
                {pendingOfflineCount > 0
                  ? `Mất mạng — chờ đồng bộ (${pendingOfflineCount})`
                  : 'Lưu cục bộ (mất mạng)'}
              </span>
            </>
          )}
        </div>
        <span className="text-slate-300">|</span>
        <span>
          <strong className="font-mono tabular-nums text-slate-800">{orders.length}</strong> đơn
        </span>

        {operator && onChangeOperator && (
          <>
            <span className="text-slate-300">|</span>
            <div className="relative" ref={opPopoverRef}>
              <button
                type="button"
                onClick={() => {
                  setDraftOpName(operator.name);
                  setShowOperatorPopover((v) => !v);
                }}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold transition-colors cursor-pointer"
                title="Đổi tên nhân sự ghi nhận thao tác"
              >
                <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                <span className="max-w-[120px] truncate">{operator.name}</span>
              </button>

              {showOperatorPopover && (
                <div className="absolute right-0 top-full mt-2 w-64 bg-white rounded-xl shadow-xl border border-slate-200 p-3.5 z-50 space-y-2.5 text-xs">
                  <div className="font-bold text-slate-900 border-b border-slate-100 pb-2">
                    Nhân sự ghi nhận thao tác
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Tên người thao tác
                    </label>
                    <input
                      type="text"
                      value={draftOpName}
                      onChange={(e) => setDraftOpName(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeOperator({ name: draftOpName, role: operator.role });
                      setShowOperatorPopover(false);
                    }}
                    className="w-full py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold cursor-pointer"
                  >
                    Cập nhật tên nhân sự
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Zone 3: Clean Action Groups */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* Desktop Grouped Utilities */}
        <div className="hidden md:flex items-center gap-2">
          {/* Utilities Dropdown (Báo giá, Xuất Bill, Xuất Excel) */}
          <div className="relative" ref={desktopToolsRef}>
            <button
              type="button"
              onClick={() => setShowDesktopTools((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Receipt className="w-3.5 h-3.5 text-blue-600" />
              <span>Báo giá / Bill / Excel</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {showDesktopTools && (
              <div className="absolute right-0 top-full mt-1.5 w-60 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 text-xs animate-in fade-in zoom-in-95 duration-100">
                <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100">
                  Chứng từ & Tiện ích nhanh
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowDesktopTools(false);
                    onOpenQuotation();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 text-slate-700 hover:bg-blue-50 hover:text-blue-700 font-semibold text-left transition-colors cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                  <div>
                    <div>Lập Bảng Báo Giá Mới</div>
                    <div className="text-[10px] font-normal text-slate-400">
                      Báo giá sỉ/lẻ & chuyển thành đơn hàng
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDesktopTools(false);
                    onOpenQuickBill();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 text-slate-700 hover:bg-blue-50 hover:text-blue-700 font-semibold text-left transition-colors cursor-pointer"
                >
                  <Receipt className="w-4 h-4 text-indigo-600 shrink-0" />
                  <div>
                    <div>Xuất Bill Thanh Toán (Zalo)</div>
                    <div className="text-[10px] font-normal text-slate-400">
                      Gửi bảng kê công nợ nhanh cho khách
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDesktopTools(false);
                    handleExport();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 text-slate-700 hover:bg-slate-50 font-semibold text-left transition-colors border-t border-slate-100 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-slate-500 shrink-0" />
                  <div>
                    <div>Xuất Danh Sách Excel (.xlsx)</div>
                    <div className="text-[10px] font-normal text-slate-400">
                      Tải về toàn bộ sổ đơn hàng hiện tại
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>

          <button
            onClick={onOpenSheetSync}
            title="Đồng bộ 2 chiều dữ liệu đơn hàng với Google Sheet gốc"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-300 rounded-lg hover:bg-emerald-100 transition-colors shadow-2xs cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>GG Sheet</span>
          </button>

          <button
            onClick={onOpenPartialDelivery}
            title="Lập phiếu giao hàng nhiều lần (GH-) cho 1 hoặc nhiều mặt hàng"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-bold text-indigo-900 bg-indigo-50 border border-indigo-300 rounded-lg hover:bg-indigo-100 transition-colors shadow-2xs cursor-pointer"
          >
            <Truck className="w-3.5 h-3.5 text-indigo-600" />
            <span>Giao Nhiều Lần</span>
          </button>
        </div>

        {/* Mobile More Actions Dropdown (< 768px) */}
        <div className="relative md:hidden" ref={dropdownRef}>
          <button
            onClick={() => setShowMobileActions(!showMobileActions)}
            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors"
            title="Tiện ích & Đồng bộ"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {showMobileActions && (
            <div className="absolute right-0 top-full mt-1.5 w-56 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 text-xs animate-in fade-in zoom-in-95 duration-100">
              <div className="px-3 py-1.5 text-[10px] font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-100">
                Thao tác mở rộng
              </div>
              <button
                onClick={() => {
                  setShowMobileActions(false);
                  onOpenPartialDelivery();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 font-medium text-left transition-colors"
              >
                <Truck className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>Giao Nhiều Lần (Phiếu GH-)</span>
              </button>
              <button
                onClick={() => {
                  setShowMobileActions(false);
                  onOpenBulkOrderModal();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 text-left transition-colors font-bold"
              >
                <Layers className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Đơn Nhiều Mẫu / Bảng Sỉ</span>
              </button>
              <button
                onClick={() => {
                  setShowMobileActions(false);
                  onOpenQuotation();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-blue-50 hover:text-blue-700 font-medium text-left transition-colors"
              >
                <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                <span>Lập Báo Giá Mới</span>
              </button>
              <button
                onClick={() => {
                  setShowMobileActions(false);
                  onOpenQuickBill();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-blue-50 hover:text-blue-700 font-medium text-left transition-colors"
              >
                <Receipt className="w-4 h-4 text-blue-600 shrink-0" />
                <span>Xuất Bill Gửi Khách (Zalo)</span>
              </button>
              <button
                onClick={() => {
                  setShowMobileActions(false);
                  onOpenSheetSync();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 font-medium text-left transition-colors"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Đồng bộ Google Sheet</span>
              </button>
              <button
                onClick={() => {
                  setShowMobileActions(false);
                  handleExport();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-slate-50 font-medium text-left transition-colors border-t border-slate-100 mt-1"
              >
                <Download className="w-4 h-4 text-slate-500 shrink-0" />
                <span>Tải Excel danh sách đơn</span>
              </button>
            </div>
          )}
        </div>

        {/* Primary Order Creation Actions */}
        <button
          onClick={onOpenBulkOrderModal}
          title="Tạo đơn gồm nhiều mặt hàng (VD: Áo + Set bộ + Quần) hoặc nhập hàng loạt"
          className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-bold text-emerald-900 bg-emerald-100 border border-emerald-300 hover:bg-emerald-200/80 rounded-lg transition-all shadow-2xs cursor-pointer"
        >
          <Layers className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span className="inline">Đơn</span>
          <span className="hidden sm:inline">Nhiều Mẫu</span>
        </button>

        <button
          onClick={onOpenCreateModal}
          className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 active:scale-98 transition-all shadow-xs cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span className="inline">Thêm đơn</span>
        </button>
      </div>
    </header>
  );
};
