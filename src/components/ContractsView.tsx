import React, { useState, useMemo } from 'react';
import {
  FileSignature,
  Plus,
  Search,
  Filter,
  Printer,
  Edit2,
  Trash2,
  Building2,
  Calendar,
  DollarSign,
  FileCheck2,
  FileText,
  Clock,
  Scissors,
  PackageCheck,
} from 'lucide-react';
import { Order, Customer, Contract } from '../types/order';
import { formatVND, formatNumber } from '../utils/orderCalculations';

interface ContractsViewProps {
  contracts: Contract[];
  orders: Order[];
  customers: Customer[];
  onCreateContract: (customerCode?: string, orders?: Order[], initialTemplate?: 'HD-02' | 'HD-03') => void;
  onEditContract: (contract: Contract) => void;
  onDeleteContract: (contractId: string) => void;
}

export const ContractsView: React.FC<ContractsViewProps> = ({
  contracts,
  onCreateContract,
  onEditContract,
  onDeleteContract,
}) => {
  const [filterTemplate, setFilterTemplate] = useState<'ALL' | 'HD-02' | 'HD-03'>('ALL');
  const [filterCustomer, setFilterCustomer] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Delete confirmation modal state
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Resolve contract template type ('HD-02' or 'HD-03')
  const getContractTemplateType = (c: Contract): 'HD-02' | 'HD-03' => {
    if (c.contractType === 'HD-03') return 'HD-03';
    if (c.contractType === 'HD-02') return 'HD-02';
    if (
      c.contractNumber?.includes('/TG') ||
      c.termsNotes?.includes('HD-03') ||
      c.termsNotes?.toUpperCase().includes('TRỌN GÓI')
    ) {
      return 'HD-03';
    }
    return 'HD-02';
  };

  // Distinct customer list
  const customerList = useMemo(() => {
    const set = new Set<string>();
    contracts.forEach((c) => {
      if (c.customerName) set.add(c.customerName);
    });
    return Array.from(set).sort();
  }, [contracts]);

  // Filtered Contracts
  const filteredContracts = useMemo(() => {
    return contracts.filter((c) => {
      const tpl = getContractTemplateType(c);
      if (filterTemplate !== 'ALL' && tpl !== filterTemplate) {
        return false;
      }
      if (filterCustomer !== 'ALL' && c.customerName !== filterCustomer && c.customerCode !== filterCustomer) {
        return false;
      }
      if (filterStatus !== 'ALL' && c.status !== filterStatus) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchNum = c.contractNumber.toLowerCase().includes(q);
        const matchCust = c.customerName.toLowerCase().includes(q);
        const matchCompany = (c.companyName || '').toLowerCase().includes(q);
        const matchItems = c.items.some(
          (i) => i.orderId.toLowerCase().includes(q) || i.productName.toLowerCase().includes(q)
        );
        if (!matchNum && !matchCust && !matchCompany && !matchItems) {
          return false;
        }
      }
      return true;
    });
  }, [contracts, filterTemplate, filterCustomer, filterStatus, searchQuery]);

  // KPI Metrics
  const kpiMetrics = useMemo(() => {
    const totalCount = filteredContracts.length;
    const hd02Count = filteredContracts.filter((c) => getContractTemplateType(c) === 'HD-02').length;
    const hd03Count = filteredContracts.filter((c) => getContractTemplateType(c) === 'HD-03').length;
    const totalGrandValue = filteredContracts.reduce((sum, c) => sum + (c.grandTotal || 0), 0);
    const totalDeposit = filteredContracts.reduce((sum, c) => sum + (c.depositAmount || 0), 0);
    const totalRemaining = filteredContracts.reduce((sum, c) => sum + (c.remainingAmount || 0), 0);

    return {
      totalCount,
      hd02Count,
      hd03Count,
      totalGrandValue,
      totalDeposit,
      totalRemaining,
    };
  }, [filteredContracts]);

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto text-slate-900">
      {/* View Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold shadow-md shadow-blue-600/30">
            <FileSignature className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2 flex-wrap">
              <span>Quản Lý Hợp Đồng (HD-02 May Gia Công & HD-03 Sản Xuất Trọn Gói)</span>
              <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
                {contracts.length} hợp đồng
              </span>
            </h2>
            <p className="text-xs text-slate-500">
              2 mẫu hợp đồng chuẩn 10 điều khoản: <strong>HD-02. Hợp đồng may gia công (.../2026/GC)</strong> và{' '}
              <strong>HD-03. Hợp đồng sản xuất trọn gói (.../2026/TG)</strong>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => onCreateContract(undefined, undefined, 'HD-02')}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-sm transition-all cursor-pointer"
          >
            <Scissors className="w-4 h-4" />
            <span>+ Lập HD-02: Hợp Đồng May Gia Công</span>
          </button>

          <button
            type="button"
            onClick={() => onCreateContract(undefined, undefined, 'HD-03')}
            className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-sm transition-all cursor-pointer"
          >
            <PackageCheck className="w-4 h-4" />
            <span>+ Lập HD-03: Hợp Đồng Sản Xuất Trọn Gói</span>
          </button>
        </div>
      </div>

      {/* Template Quick Filter Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div
          onClick={() => setFilterTemplate(filterTemplate === 'HD-02' ? 'ALL' : 'HD-02')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer flex items-start justify-between gap-3 ${
            filterTemplate === 'HD-02'
              ? 'bg-blue-50/80 border-blue-500 ring-2 ring-blue-500/20'
              : 'bg-white border-slate-200 hover:border-blue-300'
          }`}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-blue-600 text-white font-mono font-bold text-[11px]">
                Mẫu HD-02
              </span>
              <h3 className="font-bold text-slate-900 text-sm">HD-02. HỢP ĐỒNG MAY GIA CÔNG</h3>
            </div>
            <p className="text-xs text-slate-600">
              Số: <strong>……/2026/GC</strong> · Bên A cấp nguyên phụ liệu, Bên B gia công theo mẫu & định mức (10 điều khoản chuẩn).
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCreateContract(undefined, undefined, 'HD-02');
            }}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shrink-0"
          >
            + Soạn HD-02
          </button>
        </div>

        <div
          onClick={() => setFilterTemplate(filterTemplate === 'HD-03' ? 'ALL' : 'HD-03')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer flex items-start justify-between gap-3 ${
            filterTemplate === 'HD-03'
              ? 'bg-indigo-50/80 border-indigo-500 ring-2 ring-indigo-500/20'
              : 'bg-white border-slate-200 hover:border-indigo-300'
          }`}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white font-mono font-bold text-[11px]">
                Mẫu HD-03
              </span>
              <h3 className="font-bold text-slate-900 text-sm">HD-03. HỢP ĐỒNG SẢN XUẤT TRỌN GÓI</h3>
            </div>
            <p className="text-xs text-slate-600">
              Số: <strong>……/2026/TG</strong> · Bên B tổ chức sản xuất & cung ứng thành phẩm may mặc trọn gói (10 điều khoản chuẩn).
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCreateContract(undefined, undefined, 'HD-03');
            }}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shrink-0"
          >
            + Soạn HD-03
          </button>
        </div>
      </div>

      {/* KPI Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Tổng Hợp Đồng</p>
            <p className="text-lg font-bold font-mono text-slate-900">
              {kpiMetrics.totalCount}{' '}
              <span className="text-xs font-normal text-slate-500">
                ({kpiMetrics.hd02Count} GC · {kpiMetrics.hd03Count} TG)
              </span>
            </p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <DollarSign className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Giá Trị Hợp Đồng</p>
            <p className="text-lg font-bold font-mono text-emerald-700">{formatVND(kpiMetrics.totalGrandValue)}</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
            <FileCheck2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Đã Tạm Ứng Cọc</p>
            <p className="text-lg font-bold font-mono text-indigo-700">{formatVND(kpiMetrics.totalDeposit)}</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-800 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Còn Phải Thu</p>
            <p className="text-lg font-bold font-mono text-amber-800">{formatVND(kpiMetrics.totalRemaining)}</p>
          </div>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          {/* Template Filter */}
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="font-bold text-slate-700 shrink-0">Mẫu HĐ:</span>
            <select
              value={filterTemplate}
              onChange={(e) => setFilterTemplate(e.target.value as 'ALL' | 'HD-02' | 'HD-03')}
              className="px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 text-xs"
            >
              <option value="ALL">Tất cả (HD-02 & HD-03)</option>
              <option value="HD-02">HD-02. Hợp đồng may gia công</option>
              <option value="HD-03">HD-03. Hợp đồng sản xuất trọn gói</option>
            </select>
          </div>

          {/* Customer Filter */}
          <div className="flex items-center gap-2 flex-1 min-w-[180px]">
            <span className="font-bold text-slate-700 shrink-0">Bên A:</span>
            <select
              value={filterCustomer}
              onChange={(e) => setFilterCustomer(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 text-xs flex-1 max-w-xs"
            >
              <option value="ALL">-- Tất cả khách hàng --</option>
              {customerList.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-700 shrink-0">Trạng thái:</span>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 text-xs"
            >
              <option value="ALL">-- Tất cả --</option>
              <option value="Đã ký">Đã ký</option>
              <option value="Dự thảo">Dự thảo</option>
              <option value="Hoàn thành">Hoàn thành</option>
              <option value="Đã hủy">Đã hủy</option>
            </select>
          </div>

          {/* Quick Search */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Tìm số HĐ (.../2026/GC, .../2026/TG), tên Bên A..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
            />
          </div>
        </div>
      </div>

      {/* Contracts List / Cards */}
      {filteredContracts.length === 0 ? (
        <div className="bg-white p-12 text-center rounded-2xl border border-slate-200 space-y-4">
          <FileSignature className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-700">Chưa có hợp đồng nào phù hợp</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Chọn một trong hai mẫu hợp đồng chuẩn dưới đây để bắt đầu lập hợp đồng mới:
          </p>
          <div className="flex items-center justify-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => onCreateContract(undefined, undefined, 'HD-02')}
              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs inline-flex items-center gap-2 shadow-xs transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Lập HD-02. Hợp Đồng May Gia Công</span>
            </button>
            <button
              type="button"
              onClick={() => onCreateContract(undefined, undefined, 'HD-03')}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs inline-flex items-center gap-2 shadow-xs transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Lập HD-03. Hợp Đồng Sản Xuất Trọn Gói</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredContracts.map((c) => {
            const tplType = getContractTemplateType(c);
            const statusBadgeColor =
              c.status === 'Đã ký'
                ? 'bg-blue-100 text-blue-800 border-blue-200'
                : c.status === 'Hoàn thành'
                ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                : c.status === 'Đã hủy'
                ? 'bg-rose-100 text-rose-800 border-rose-200'
                : 'bg-amber-100 text-amber-800 border-amber-200';

            return (
              <div
                key={c.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 hover:shadow-md transition-all space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  {/* Top Row: Template Type, Number & Status */}
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg text-white ${
                          tplType === 'HD-02' ? 'bg-blue-600' : 'bg-indigo-600'
                        }`}
                      >
                        {tplType === 'HD-02' ? 'HD-02. MAY GIA CÔNG' : 'HD-03. SẢN XUẤT TRỌN GÓI'}
                      </span>
                      <span className="font-mono font-bold text-xs text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                        Số: {c.contractNumber}
                      </span>
                    </div>
                    <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${statusBadgeColor}`}>
                      {c.status}
                    </span>
                  </div>

                  {/* Customer / Company Info (Bên A & Bên B) */}
                  <div className="space-y-1 text-xs">
                    <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-blue-600 shrink-0" />
                      <span>BÊN A: {c.companyName || c.customerName}</span>
                    </h3>
                    <p className="text-slate-600">
                      Đại diện: <strong>{c.representative || c.customerName}</strong> ({c.position || 'Đại diện'}) · SĐT:{' '}
                      {c.phone || '---'}
                    </p>
                    <p className="text-slate-600">
                      BÊN B: <strong>{c.workshopName}</strong> (Đại diện: {c.workshopRep})
                    </p>
                    <p className="text-slate-500 flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        Ngày ký: {c.signingDate} · Tại: {c.signingLocation || 'TP. Hồ Chí Minh'}
                      </span>
                    </p>
                  </div>

                  {/* Order Items Summary */}
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1.5 text-xs">
                    <p className="font-bold text-slate-800 flex items-center justify-between">
                      <span>Phụ lục / Đơn đặt hàng ({c.items.length} mã hàng):</span>
                      <span className="font-mono font-bold text-blue-700">
                        {c.items.map((i) => i.orderId).join(', ')}
                      </span>
                    </p>
                    <div className="space-y-1 max-h-20 overflow-y-auto pr-1">
                      {c.items.map((item, idx) => (
                        <div
                          key={item.orderId + idx}
                          className="flex items-center justify-between text-[11px] text-slate-600 border-b border-slate-200/50 pb-1"
                        >
                          <span className="truncate max-w-[200px]">
                            • {item.productName} ({item.material}, Size {item.size})
                          </span>
                          <span className="font-mono font-semibold">
                            {formatNumber(item.orderQty)} SP x {formatVND(item.unitPrice)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Financial Breakdown */}
                  <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                    <div className="bg-emerald-50/70 p-2.5 rounded-xl border border-emerald-200">
                      <p className="text-[10px] uppercase font-bold text-emerald-800">Tổng Giá Trị Tạm Tính</p>
                      <p className="text-sm font-bold font-mono text-emerald-900 mt-0.5">{formatVND(c.grandTotal)}</p>
                    </div>

                    <div className="bg-amber-50/70 p-2.5 rounded-xl border border-amber-200">
                      <p className="text-[10px] uppercase font-bold text-amber-800">
                        Tạm Ứng ({c.depositPercent}%) / Còn Lại
                      </p>
                      <p className="text-xs font-bold font-mono text-amber-900 mt-0.5">
                        {formatVND(c.depositAmount)} / <span className="text-rose-700">{formatVND(c.remainingAmount)}</span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Card Bottom Actions */}
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onEditContract(c)}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Xem / Xuất Word & PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditContract(c)}
                      className="px-2.5 py-1.5 text-slate-700 hover:text-blue-600 bg-slate-100 hover:bg-slate-200 rounded-lg font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                      title="Sửa hợp đồng"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Điền / Sửa</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDeleteConfirmId(c.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                    title="Xóa hợp đồng"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-slate-200 space-y-3">
            <h4 className="font-bold text-slate-900 text-sm">Xác nhận xóa Hợp Đồng</h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              Bạn có chắc chắn muốn xóa hợp đồng{' '}
              <strong className="font-mono text-blue-700">{deleteConfirmId}</strong> không? Dữ liệu hợp đồng sẽ bị gỡ
              khỏi hệ thống.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-3.5 py-1.5 bg-slate-100 text-slate-700 font-semibold rounded-lg text-xs"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = deleteConfirmId;
                  setDeleteConfirmId(null);
                  onDeleteContract(id);
                }}
                className="px-3.5 py-1.5 bg-rose-600 text-white font-bold rounded-lg text-xs shadow-xs"
              >
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
