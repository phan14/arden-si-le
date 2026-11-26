import React from 'react';
import {
  LayoutDashboard,
  TableProperties,
  Receipt,
  Printer,
  Scissors,
  CheckCircle2,
  Clock,
  Users,
  FileSpreadsheet,
  Layers,
  Lock,
  History,
  Shirt,
  RefreshCw,
} from 'lucide-react';
import { ActiveTab, Order } from '../types/order';

interface SidebarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  orders: Order[];
  customersCount?: number;
  paymentsCount?: number;
  pendingSyncCount?: number;
  onOpenQuickBill: () => void;
  onOpenSheetSync: () => void;
  onOpenQuotation?: () => void;
  onOpenMaintenance?: () => void;
  onOpenCustomCatalog?: () => void;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
}

interface NavGroup {
  title: string;
  items: {
    id: ActiveTab;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  orders,
  customersCount = 2,
  paymentsCount = 0,
  pendingSyncCount = 0,
  onOpenSheetSync,
  onOpenMaintenance,
  onOpenCustomCatalog,
  isOpenMobile = false,
  onCloseMobile,
}) => {
  const inProgressCount = orders.filter((o) => o.autoStatus === 'Đang SX').length;
  const deliveredCount = orders.filter((o) => o.autoStatus === 'Đã giao').length;

  const navGroups: NavGroup[] = [
    {
      title: '1. Tổng quan & Sơ đồ',
      items: [
        {
          id: 'dashboard',
          label: 'Tổng quan & Quy trình',
          subtitle: 'KPI & 5 bước vận hành',
          icon: LayoutDashboard,
        },
      ],
    },
    {
      title: '2. Khách hàng & Sản xuất',
      items: [
        {
          id: 'customers',
          label: 'Khách hàng & Mẫu SP',
          subtitle: 'Phân loại Sỉ/Lẻ & Giá riêng',
          icon: Users,
          badge: customersCount,
        },
        {
          id: 'orders',
          label: 'Sổ quản lý đơn hàng',
          subtitle: 'Đơn lẻ & Nhiều mặt hàng',
          icon: TableProperties,
          badge: orders.length,
        },
        {
          id: 'production',
          label: 'Tiến độ chuyền may',
          subtitle: 'Cọc → May → Giao nhiều đợt',
          icon: Layers,
          badge: inProgressCount,
        },
      ],
    },
    {
      title: '3. Giao hàng, Thu tiền & VAT',
      items: [
        {
          id: 'payments-history',
          label: 'Thu tiền, Đợt giao & Nợ',
          subtitle: 'Phiếu GH, FIFO & Trả trước',
          icon: History,
          badge: paymentsCount,
        },
        {
          id: 'vat-batches',
          label: 'Đợt xuất gộp VAT',
          subtitle: 'Lập & khóa HĐ VAT gộp',
          icon: Receipt,
        },
        {
          id: 'print-docs',
          label: 'Chứng từ & In phiếu',
          subtitle: 'Phiếu giao, tem nhãn, cọc',
          icon: Printer,
        },
      ],
    },
    {
      title: '4. Kết nối & Đối soát',
      items: [
        {
          id: 'sync-manager',
          label: 'Đồng bộ Google Sheets',
          subtitle: 'Hai chiều, Hàng đợi & Đối soát',
          icon: RefreshCw,
          badge: pendingSyncCount > 0 ? pendingSyncCount : undefined,
        },
      ],
    },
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
            <h1 className="text-sm font-semibold tracking-wide text-white uppercase truncate">
              Thời Trang Thiên Ân
            </h1>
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

      {/* Navigation Links grouped by workflow stage */}
      <nav className="p-3 space-y-4 flex-1 overflow-y-auto">
        {navGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-3 pb-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              {group.title}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleSelectTab(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs transition-colors text-left cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`}
                    />
                    <div className="min-w-0">
                      <div className={`truncate ${isActive ? 'font-bold' : 'font-medium'}`}>
                        {item.label}
                      </div>
                      <div
                        className={`text-[10px] truncate ${
                          isActive ? 'text-blue-100' : 'text-slate-500'
                        }`}
                      >
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  {item.badge !== undefined && (
                    <span
                      className={`text-[10px] tabular-nums font-mono px-1.5 py-0.5 rounded shrink-0 ${
                        isActive ? 'bg-blue-700 text-white' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}

        {/* Quick Utilities */}
        <div className="pt-2 px-1 space-y-2 border-t border-slate-800/80">
          <div className="px-2 pt-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            Truy cập nhanh
          </div>
          {onOpenCustomCatalog && (
            <button
              onClick={() => {
                onOpenCustomCatalog();
                if (onCloseMobile) onCloseMobile();
              }}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-emerald-700/80 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <Shirt className="w-4 h-4" />
              <span>Kho Mẫu SP Riêng</span>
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
        </div>

        {/* Quick status breakdown */}
        <div className="p-3 bg-slate-800/60 rounded-lg space-y-2 border border-slate-700/50 text-xs">
          <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            Nhịp xưởng hiện tại
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-slate-300">
              <Clock className="w-3.5 h-3.5 text-blue-400" />
              <span>Đang sản xuất</span>
            </div>
            <span className="font-mono tabular-nums font-semibold text-blue-400">
              {inProgressCount} đơn
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-slate-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Đã giao đủ</span>
            </div>
            <span className="font-mono tabular-nums font-semibold text-emerald-400">
              {deliveredCount} đơn
            </span>
          </div>
        </div>
      </nav>

      {/* Footer system actions */}
      <div className="p-3 border-t border-slate-800 shrink-0 space-y-1">
        {onOpenMaintenance && (
          <button
            type="button"
            onClick={() => {
              onOpenMaintenance();
              if (onCloseMobile) onCloseMobile();
            }}
            title="Mở khu vực bảo trì nâng cao (Sao lưu JSON, nạp demo, làm mới)"
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11px] font-medium text-slate-500 hover:text-slate-300 hover:bg-slate-800/80 rounded-lg transition-colors cursor-pointer"
          >
            <Lock className="w-3 h-3 text-slate-500" />
            <span>Sao lưu & Bảo trì dữ liệu</span>
          </button>
        )}
        <div className="text-center text-[10px] text-slate-500">Thời Trang Thiên Ân v2.0</div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:flex w-64 flex-col shrink-0 border-r border-slate-800 no-print min-h-screen">
        {sidebarContent}
      </aside>

      {isOpenMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs transition-opacity animate-in fade-in"
            onClick={onCloseMobile}
          />
          <div className="relative w-72 max-w-[85vw] h-full shadow-2xl z-10 animate-in slide-in-from-left duration-200">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};
