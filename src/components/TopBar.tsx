import React, { useState, useRef, useEffect } from 'react';
import {
  Plus,
  Download,
  CloudCheck,
  CloudOff,
  Receipt,
  FileSpreadsheet,
  Zap,
  Menu,
  MoreVertical,
  Scissors,
  Truck,
  Layers,
  FileText
} from 'lucide-react';
import { ActiveTab, Order } from '../types/order';
import { exportOrdersToExcel } from '../utils/orderCalculations';

interface TopBarProps {
  activeTab: ActiveTab;
  orders: Order[];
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
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowMobileActions(false);
      }
    };
    if (showMobileActions) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showMobileActions]);

  const getBreadcrumbTitle = () => {
    switch (activeTab) {
      case 'dashboard':
        return 'Tổng quan & KPI';
      case 'orders':
        return 'Sổ Quản Lý Đơn Hàng';
      case 'production':
        return 'Tiến Độ Chuyền May & Công Đoạn';
      case 'customers':
        return 'Khách Hàng & Đối Tác';
      case 'contracts':
        return 'Quản Lý Hợp Đồng Sản Xuất';
      case 'vat-batches':
        return 'Đợt Xuất Gộp VAT';
      case 'print-docs':
        return 'Chứng Từ & In Phiếu';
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

        {/* Brand Icon for mobile when sidebar is hidden */}
        <div className="lg:hidden w-7 h-7 rounded-md bg-blue-600 flex items-center justify-center text-white shrink-0">
          <Scissors className="w-3.5 h-3.5" />
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider hidden sm:inline">
            Hệ thống
          </span>
          <span className="text-slate-300 hidden sm:inline">/</span>
          <h2 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
            {getBreadcrumbTitle()}
          </h2>
        </div>
      </div>

      {/* Zone 2: Sync Status & Total Count (Hidden on small mobile screens) */}
      <div className="hidden md:flex items-center gap-3 text-xs text-slate-500 whitespace-nowrap shrink-0">
        <div className="flex items-center gap-1.5">
          {isOnline ? (
            <>
              <CloudCheck className="w-4 h-4 text-emerald-600" />
              <span className="text-emerald-700 font-medium">Đám mây online</span>
            </>
          ) : (
            <>
              <CloudOff className="w-4 h-4 text-amber-600" />
              <span className="text-amber-700 font-medium">Lưu trữ cục bộ</span>
            </>
          )}
        </div>
        <span className="text-slate-300">|</span>
        <span>
          <strong className="font-mono tabular-nums text-slate-800">{orders.length}</strong> đơn
        </span>
      </div>

      {/* Zone 3: Actions - Responsive with Desktop full buttons & Mobile dropdown */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* Desktop / Tablet Full Actions (>= 768px) */}
        <div className="hidden md:flex items-center gap-2">
          <button
            onClick={onOpenQuotation}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-300 rounded-lg hover:bg-blue-100 transition-colors shadow-2xs"
          >
            <FileText className="w-3.5 h-3.5 text-blue-600" />
            <span className="hidden xl:inline">Báo Giá Mới</span>
          </button>
          <button
            onClick={onOpenSheetSync}
            title="Đồng bộ 2 chiều dữ liệu đơn hàng với Google Sheet gốc"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-300 rounded-lg hover:bg-emerald-100 transition-colors shadow-2xs"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>GG Sheet</span>
          </button>

          <button
            onClick={onOpenPartialDelivery}
            title="Quản lý giao hàng từng đợt (lấy vài cái mỗi mẫu)"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-300 rounded-lg hover:bg-emerald-100 transition-colors shadow-2xs"
          >
            <Truck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Giao Đợt Lẻ</span>
          </button>

          <button
            onClick={onOpenQuickBill}
            title="Xuất bill thanh toán nhanh gửi khách hàng"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
          >
            <Receipt className="w-3.5 h-3.5 text-blue-600" />
            <span>Xuất Bill</span>
          </button>

          <button
            onClick={handleExport}
            title="Tải về file Excel chứa đầy đủ đơn hàng"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span className="hidden lg:inline">Xuất Excel</span>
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
                className="w-full flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 font-medium text-left transition-colors"
              >
                <Truck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Giao Đợt Lẻ (Từng phần)</span>
              </button>
              <button
                onClick={() => {
                  setShowMobileActions(false);
                  onOpenBulkOrderModal();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 font-medium text-left transition-colors font-bold"
              >
                <Layers className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>📋 Nhập Bảng Đơn Hàng Nhiều Mẫu</span>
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
              <div className="px-3 py-2 text-[10px] text-slate-400 border-t border-slate-100 mt-1 flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                <span>{isOnline ? 'Online Firestore' : 'Cục bộ offline'}</span>
              </div>
            </div>
          )}
        </div>

        {/* Action Button 1: "📋 Bảng Nhiều Mẫu" */}
        <button
          onClick={onOpenBulkOrderModal}
          title="Nhập bảng đơn hàng hàng loạt gồm nhiều mẫu sản phẩm cho 1 khách sỉ"
          className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-bold text-emerald-900 bg-emerald-100 border border-emerald-300 hover:bg-emerald-200/80 rounded-lg transition-all shadow-2xs"
        >
          <Layers className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span className="inline">Bảng</span>
          <span className="hidden sm:inline">Nhiều Mẫu</span>
        </button>

        {/* Action Button 2: "+ Thêm đơn lẻ" */}
        <button
          onClick={onOpenCreateModal}
          className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 active:scale-98 transition-all shadow-xs"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span className="inline">Thêm đơn</span>
          <span className="hidden sm:inline">lẻ</span>
        </button>
      </div>
    </header>
  );
};
