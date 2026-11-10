import React from 'react';
import {
  LayoutDashboard,
  TableProperties,
  Receipt,
  Printer,
  RotateCcw,
  Scissors,
  CheckCircle2,
  Clock,
  Users,
  FileSpreadsheet,
  Zap,
  FileText,
  Layers,
  Sparkles,
  Lock,
} from 'lucide-react';
import { ActiveTab, Order, Customer } from '../types/order';

interface SidebarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  orders: Order[];
  customersCount?: number;
  contractsCount?: number;
  onOpenQuickBill: () => void;
  onOpenSheetSync: () => void;
  onOpenQuotation?: () => void;
  onOpenMaintenance?: () => void;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  orders,
  customersCount = 2,
  contractsCount = 0,
  onOpenQuickBill,
  onOpenSheetSync,
  onOpenQuotation,
  onOpenMaintenance,
  isOpenMobile = false,
  onCloseMobile,
}) => {
  const inProgressCount = orders.filter((o) => o.autoStatus === 'Đang SX').length;
  const deliveredCount = orders.filter((o) => o.autoStatus === 'Đã giao').length;

  const navItems: { id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { id: 'dashboard', label: 'Tổng quan & KPI', icon: LayoutDashboard },
    { id: 'orders', label: 'Sổ quản lý đơn hàng', icon: TableProperties, badge: orders.length },
    { id: 'production', label: 'Tiến độ chuyền may', icon: Layers, badge: inProgressCount },
    { id: 'customers', label: 'Danh sách khách hàng', icon: Users, badge: customersCount },
    { id: 'contracts', label: 'Hợp đồng sản xuất', icon: FileText, badge: contractsCount },
    { id: 'vat-batches', label: 'Đợt xuất gộp VAT', icon: Receipt },
    { id: 'print-docs', label: 'Chứng từ & In phiếu', icon: Printer },
  ];

  const handleSelectTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    if (onCloseMobile) onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-900 text-slate-300">
      {/* Brand logo & header */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-3 overflow-hidden">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-sm shrink-0">
            <Scissors className="w-4 h-4" />
          </div>
          <div className="overflow-hidden">
            <h1 className="text-sm font-semibold tracking-wide text-white uppercase truncate">Thời Trang Thiên Ân</h1>
            <p className="text-[11px] text-slate-400 truncate">Quản lý xưởng may</p>
          </div>
        </div>
        {onCloseMobile && (
          <button
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Đóng menu"
          >
            <span className="text-lg leading-none font-bold">✕</span>
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <nav className="p-3 space-y-1 flex-1 overflow-y-auto">
        <div className="px-3 pt-2 pb-1.5 text-[11px] font-medium text-slate-400 uppercase tracking-wider">
          Phân hệ chính
        </div>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => handleSelectTab(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium transition-colors text-left ${
                isActive
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </div>
              {item.badge !== undefined && (
                <span className={`text-[10px] tabular-nums font-mono px-1.5 py-0.5 rounded ${isActive ? 'bg-blue-700 text-white' : 'bg-slate-800 text-slate-400'}`}>
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        {/* Quick Buttons */}
        <div className="pt-4 px-2 space-y-2">
          {onOpenQuotation && (
            <button
              onClick={() => {
                onOpenQuotation();
                if (onCloseMobile) onCloseMobile();
              }}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-indigo-600/90 hover:bg-indigo-600 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>Bảng Báo Giá Mới</span>
            </button>
          )}

          <button
            onClick={() => {
              onOpenSheetSync();
              if (onCloseMobile) onCloseMobile();
            }}
            className="w-full flex items-center justify-between px-3 py-2 bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 text-xs font-semibold rounded-lg border border-emerald-700/60 shadow-xs transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              <span>Đồng bộ GG Sheet</span>
            </div>
            <span className="text-[10px] font-bold text-emerald-300 bg-emerald-900/80 px-1.5 py-0.5 rounded">
              Live
            </span>
          </button>

          <button
            onClick={() => {
              onOpenQuickBill();
              if (onCloseMobile) onCloseMobile();
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors cursor-pointer"
          >
            <Receipt className="w-4 h-4" />
            <span>Xuất Bill Gửi Khách</span>
          </button>
        </div>

        {/* Quick status breakdown */}
        <div className="pt-5 px-3 pb-1.5 text-[11px] font-medium text-slate-400 uppercase tracking-wider">
          Tiến độ xưởng
        </div>
        <div className="p-3 bg-slate-800/60 rounded-lg space-y-2.5 border border-slate-700/50 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-slate-300">
              <Clock className="w-3.5 h-3.5 text-blue-400" />
              <span>Đang sản xuất</span>
            </div>
            <span className="font-mono tabular-nums font-semibold text-blue-400">{inProgressCount} đơn</span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-slate-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Đã giao hàng</span>
            </div>
            <span className="font-mono tabular-nums font-semibold text-emerald-400">{deliveredCount} đơn</span>
          </div>
        </div>
      </nav>

      {/* Footer system actions - clean, discrete and safe */}
      <div className="p-3 border-t border-slate-800 shrink-0 space-y-1">
        {onOpenMaintenance && (
          <button
            type="button"
            onClick={() => {
              onOpenMaintenance();
              if (onCloseMobile) onCloseMobile();
            }}
            title="Mở khu vực bảo trì nâng cao (Đã khóa an toàn để tránh bấm nhầm)"
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11px] font-medium text-slate-500 hover:text-slate-300 hover:bg-slate-800/80 rounded-lg transition-colors cursor-pointer"
          >
            <Lock className="w-3 h-3 text-slate-500" />
            <span>Cài đặt bảo trì dữ liệu</span>
          </button>
        )}
        <div className="text-center text-[10px] text-slate-500">
          Thời Trang Thiên Ân v2.0
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar (>= 1024px) */}
      <aside className="hidden lg:flex w-64 flex-col shrink-0 border-r border-slate-800 no-print min-h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay (< 1024px) */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs transition-opacity animate-in fade-in"
            onClick={onCloseMobile}
          />
          {/* Sliding Panel */}
          <div className="relative w-72 max-w-[85vw] h-full shadow-2xl z-10 animate-in slide-in-from-left duration-200">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};

