import React, { useState, useMemo, useRef } from 'react';
import {
  Users,
  Search,
  Plus,
  Phone,
  MapPin,
  Mail,
  User,
  Receipt,
  FileText,
  Edit2,
  Trash2,
  X,
  ExternalLink,
  Wallet,
  Shirt,
  Sparkles,
  PackagePlus,
  CheckCircle2,
  ChevronRight,
  Share2,
  Printer,
  Building2,
  FileDown,
} from 'lucide-react';
import { Customer, Order, CustomerProduct } from '../types/order';
import { formatVND, formatNumber } from '../utils/orderCalculations';
import { getCustomerProducts } from '../utils/customerProductUtils';
import { WORKSHOP_INFO } from '../data/workshopInfo';
import { printElementSafely, exportElementToPdf } from '../utils/printPdfUtils';

interface CustomersViewProps {
  customers: Customer[];
  orders: Order[];
  onSaveCustomer: (customer: Customer) => Promise<void>;
  onDeleteCustomer: (customerId: string) => Promise<void>;
  onNavigateToCustomerOrders: (customerName: string) => void;
  onOpenCustomerBill: (customerName: string) => void;
  onCreateOrderForCustomer?: (customer: Customer, product?: CustomerProduct) => void;
  onOpenCreateContract?: (customerName?: string) => void;
}

export const CustomersView: React.FC<CustomersViewProps> = ({
  customers,
  orders,
  onSaveCustomer,
  onDeleteCustomer,
  onNavigateToCustomerOrders,
  onOpenCustomerBill,
  onCreateOrderForCustomer,
  onOpenCreateContract,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [customerToDelete, setCustomerToDelete] = useState<Customer | null>(null);
  const [statementCustomer, setStatementCustomer] = useState<Customer | null>(null);
  const [copiedStatement, setCopiedStatement] = useState(false);
  const [isExportingSOA, setIsExportingSOA] = useState(false);
  const statementPrintRef = useRef<HTMLDivElement>(null);

  // Modal to add custom product to a specific customer
  const [productCustomerTarget, setProductCustomerTarget] = useState<Customer | null>(null);
  const [newProdData, setNewProdData] = useState<Partial<CustomerProduct>>({
    name: '',
    category: 'Áo',
    material: 'KATE',
    unitPrice: 150000,
    defaultColor: 'Đen',
    defaultSize: '1,2',
  });

  // Customer Form State
  const [formData, setFormData] = useState<Partial<Customer>>({
    id: '',
    name: '',
    phone: '',
    address: '',
    email: '',
    contactPerson: '',
    notes: '',
  });

  // Calculate statistics per customer
  const customerStats = useMemo(() => {
    const statsMap: {
      [customerName: string]: {
        orderCount: number;
        deliveredCount: number;
        inProgressCount: number;
        totalOrderQty: number;
        totalDeliveredQty: number;
        totalRevenue: number;
        totalPaymentWithVat: number;
        totalDeposit: number;
        currentDebt: number;
      };
    } = {};

    orders.forEach((o) => {
      const name = o.customerName || 'Không tên';
      if (!statsMap[name]) {
        statsMap[name] = {
          orderCount: 0,
          deliveredCount: 0,
          inProgressCount: 0,
          totalOrderQty: 0,
          totalDeliveredQty: 0,
          totalRevenue: 0,
          totalPaymentWithVat: 0,
          totalDeposit: 0,
          currentDebt: 0,
        };
      }
      statsMap[name].orderCount += 1;
      if (o.inputStatus === 'Đã hủy') {
        // Cancelled orders do not add to revenue, delivered quantity, or debt
        return;
      }
      if (o.autoStatus === 'Đã giao') {
        statsMap[name].deliveredCount += 1;
      } else {
        statsMap[name].inProgressCount += 1;
      }
      statsMap[name].totalOrderQty += Number(o.orderQty) || 0;
      statsMap[name].totalDeliveredQty += Number(o.deliveredQty) || 0;
      statsMap[name].totalRevenue += Number(o.actualTotal || o.estimatedTotal) || 0;
      statsMap[name].totalPaymentWithVat += Number(o.totalWithVat) || 0;
      statsMap[name].totalDeposit += Number(o.deposit) || 0;
      statsMap[name].currentDebt += Number(o.remainingDebt) || 0;
    });

    return statsMap;
  }, [orders]);

  // Filtered customer list
  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        c.id.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.phone && c.phone.toLowerCase().includes(q)) ||
        (c.address && c.address.toLowerCase().includes(q)) ||
        (c.contactPerson && c.contactPerson.toLowerCase().includes(q))
      );
    });
  }, [customers, searchQuery]);

  const handleOpenAdd = () => {
    let maxNum = 0;
    customers.forEach((c) => {
      const num = parseInt(String(c.id || '').replace(/\D/g, ''), 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
    });
    const nextId = `KH${String(maxNum + 1).padStart(2, '0')}`;
    setEditingCustomer(null);
    setFormData({
      id: nextId,
      name: '',
      phone: '',
      address: '',
      email: '',
      contactPerson: '',
      notes: '',
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (customer: Customer) => {
    setEditingCustomer(customer);
    setFormData({ ...customer });
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.id || !formData.name) {
      return;
    }

    const payload: Customer = {
      id: formData.id.trim(),
      name: formData.name.trim(),
      customerType: formData.customerType || (formData.name.toLowerCase().includes('khách lẻ') ? 'Khách Lẻ' : 'Khách Sỉ'),
      phone: formData.phone?.trim() || '',
      address: formData.address?.trim() || '',
      email: formData.email?.trim() || '',
      contactPerson: formData.contactPerson?.trim() || '',
      notes: formData.notes?.trim() || '',
      customProducts: editingCustomer?.customProducts || [],
      createdAt: editingCustomer?.createdAt || new Date().toISOString().slice(0, 10),
    };

    await onSaveCustomer(payload);
    setIsModalOpen(false);
  };

  const handleDelete = (customer: Customer) => {
    setCustomerToDelete(customer);
  };

  const handleConfirmDelete = async () => {
    if (!customerToDelete) return;
    await onDeleteCustomer(customerToDelete.id);
    setCustomerToDelete(null);
  };

  // Handle adding new custom product to customer
  const handleOpenAddProduct = (customer: Customer) => {
    setProductCustomerTarget(customer);
    setNewProdData({
      name: '',
      category: 'Áo',
      material: 'KATE',
      unitPrice: 150000,
      defaultColor: 'Đen',
      defaultSize: '1,2',
    });
  };

  const handleSaveProductToCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productCustomerTarget || !newProdData.name || !newProdData.unitPrice) {
      return;
    }

    const newProd: CustomerProduct = {
      id: `prod_${Date.now()}`,
      name: newProdData.name.trim(),
      category: newProdData.category || 'Áo',
      material: newProdData.material || 'KATE',
      unitPrice: Number(newProdData.unitPrice) || 0,
      defaultColor: newProdData.defaultColor || 'Đen',
      defaultSize: newProdData.defaultSize || '1,2',
      orderCount: 0,
    };

    const existingProds = productCustomerTarget.customProducts || [];
    const updatedCustomer: Customer = {
      ...productCustomerTarget,
      customProducts: [...existingProds, newProd],
    };

    await onSaveCustomer(updatedCustomer);
    setProductCustomerTarget(null);
  };

  return (
    <div className="p-3 sm:p-5 md:p-6 space-y-4 sm:space-y-6 max-w-7xl mx-auto">
      {/* Top Banner Toolbar */}
      <div className="bg-white p-3.5 sm:p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-blue-600 shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900">Danh Sách Đối Tác & Khách Hàng</h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Quản lý hồ sơ đối tác may mặc, sản phẩm riêng của từng khách, công nợ và xuất bill thanh toán.
          </p>
        </div>

        <button
          onClick={handleOpenAdd}
          className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors shadow-xs shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Thêm khách hàng mới</span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-4">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo Mã KH, Tên khách, Số điện thoại, Địa chỉ..."
            className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white text-slate-900"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="text-xs text-slate-500">
          Tổng cộng: <strong className="font-mono tabular-nums text-slate-900">{filteredCustomers.length}</strong> khách hàng
        </div>
      </div>

      {/* Customer Grid Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {filteredCustomers.map((cust) => {
          const stats = customerStats[cust.name] || {
            orderCount: 0,
            deliveredCount: 0,
            inProgressCount: 0,
            totalOrderQty: 0,
            totalDeliveredQty: 0,
            totalRevenue: 0,
            totalPaymentWithVat: 0,
            totalDeposit: 0,
            currentDebt: 0,
          };

          const custProducts = getCustomerProducts(cust, orders);

          return (
            <div
              key={cust.id}
              className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 flex flex-col justify-between hover:border-blue-300 transition-all space-y-4"
            >
              <div>
                {/* Header: ID, Name, Actions */}
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                        {cust.id}
                      </span>
                      <h4 className="text-base font-bold text-slate-900">{cust.name}</h4>
                      {(cust.customerType === 'Khách Lẻ' || cust.name.includes('Khách Lẻ')) ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                          <User className="w-3 h-3" />
                          <span>Khách Lẻ</span>
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-300 flex items-center gap-1">
                          <Building2 className="w-3 h-3" />
                          <span>Khách Sỉ</span>
                        </span>
                      )}
                    </div>
                    {cust.contactPerson && (
                      <p className="text-xs text-slate-500 flex items-center gap-1 mt-1">
                        <User className="w-3 h-3 text-slate-400" />
                        <span>Người liên hệ: {cust.contactPerson}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleOpenEdit(cust)}
                      title="Sửa thông tin khách hàng"
                      className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-slate-100 rounded-lg transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDelete(cust)}
                      title="Xóa khách hàng"
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-slate-100 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Contact Information */}
                <div className="py-2.5 space-y-1.5 text-xs text-slate-600">
                  {cust.phone && (
                    <div className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-mono font-medium text-slate-800">{cust.phone}</span>
                    </div>
                  )}
                  {cust.address && (
                    <div className="flex items-start gap-2">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <span className="truncate">{cust.address}</span>
                    </div>
                  )}
                  {cust.email && (
                    <div className="flex items-center gap-2">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{cust.email}</span>
                    </div>
                  )}
                </div>

                {/* Business Stats Strip */}
                <div className="my-2.5 p-3 bg-slate-50 rounded-lg border border-slate-200/80 grid grid-cols-3 gap-2 text-center text-xs">
                  <div>
                    <span className="text-[11px] text-slate-400 block">Tổng đơn:</span>
                    <span className="font-mono font-bold text-slate-900">{stats.orderCount} đơn</span>
                    <span className="text-[10px] text-slate-500 block">
                      ({stats.deliveredCount} đã giao)
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-400 block">Tổng số lượng:</span>
                    <span className="font-mono font-bold text-slate-900">
                      {formatNumber(stats.totalDeliveredQty || stats.totalOrderQty)}
                    </span>
                    <span className="text-[10px] text-slate-500 block">cái đã may</span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-400 block">Doanh số:</span>
                    <span className="font-mono font-bold text-blue-700 truncate block">
                      {formatVND(stats.totalRevenue)}
                    </span>
                    <span className="text-[10px] text-emerald-600 block">
                      Nợ: {formatVND(stats.currentDebt)}
                    </span>
                  </div>
                </div>

                {/* Customer-Specific Products Catalog */}
                <div className="pt-2">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                      <Shirt className="w-3.5 h-3.5 text-emerald-600" />
                      Sản phẩm riêng của {cust.name} ({custProducts.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => handleOpenAddProduct(cust)}
                      className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 hover:underline"
                    >
                      <Plus className="w-3 h-3" />
                      Thêm sản phẩm
                    </button>
                  </div>

                  {custProducts.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1.5 bg-slate-50 rounded-lg border border-slate-200">
                      {custProducts.slice(0, 8).map((prod) => (
                        <div
                          key={prod.name}
                          className="px-2.5 py-1 bg-white rounded border border-slate-200 text-xs flex items-center justify-between gap-2 shadow-2xs hover:border-emerald-400 transition-colors"
                        >
                          <div>
                            <span className="font-semibold text-slate-900">{prod.name}</span>
                            <span className="text-[10px] text-slate-400 ml-1.5">
                              [{prod.material} • {formatVND(prod.unitPrice)}]
                            </span>
                          </div>
                          {onCreateOrderForCustomer && (
                            <button
                              type="button"
                              onClick={() => onCreateOrderForCustomer(cust, prod)}
                              title="Tạo đơn hàng ngay với sản phẩm này"
                              className="text-[10px] font-bold text-emerald-700 hover:text-emerald-900 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 hover:bg-emerald-100 transition-colors"
                            >
                              Tạo đơn
                            </button>
                          )}
                        </div>
                      ))}
                      {custProducts.length > 8 && (
                        <span className="text-[10px] text-slate-400 self-center pl-1">
                          +{custProducts.length - 8} sản phẩm khác
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400 italic bg-slate-50 p-2 rounded border border-dashed border-slate-200">
                      Chưa có sản phẩm riêng. Bấm "Thêm sản phẩm" để khai báo cho khách hàng này.
                    </p>
                  )}
                </div>
              </div>

              {/* Card Bottom Actions */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                <button
                  onClick={() => onNavigateToCustomerOrders(cust.name)}
                  className="flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900 font-medium py-1 px-2 rounded-lg hover:bg-slate-100 transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-400" />
                  <span>Xem {stats.orderCount} đơn hàng</span>
                </button>

                <div className="flex items-center gap-2">
                  {onCreateOrderForCustomer && (
                    <button
                      onClick={() => onCreateOrderForCustomer(cust)}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-semibold hover:bg-emerald-700 transition-colors shadow-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tạo đơn mới</span>
                    </button>
                  )}
                  {onOpenCreateContract && (
                    <button
                      onClick={() => onOpenCreateContract(cust.name)}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-semibold hover:bg-indigo-700 transition-colors shadow-xs"
                      title="Tạo hợp đồng may mặc cho khách hàng này"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Lập Hợp đồng</span>
                    </button>
                  )}
                  <button
                    onClick={() => setStatementCustomer(cust)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 text-white rounded-lg text-xs font-semibold hover:bg-amber-700 transition-colors shadow-xs"
                    title="Mở Bảng đối soát công nợ & copy gửi Zalo"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>Đối soát nợ</span>
                  </button>
                  <button
                    onClick={() => onOpenCustomerBill(cust.name)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-semibold hover:bg-blue-700 transition-colors shadow-xs"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Xuất bill</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal: Add Custom Product to Customer */}
      {productCustomerTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-emerald-50/60">
              <div className="flex items-center gap-2">
                <Shirt className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Thêm sản phẩm cho: {productCustomerTarget.name}
                </h3>
              </div>
              <button
                onClick={() => setProductCustomerTarget(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProductToCustomer} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Tên sản phẩm *
                </label>
                <input
                  type="text"
                  required
                  placeholder="VD: Áo polo cá sấu, Quần jogger thun..."
                  value={newProdData.name || ''}
                  onChange={(e) => setNewProdData({ ...newProdData, name: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Loại</label>
                  <select
                    value={newProdData.category || 'Áo'}
                    onChange={(e) =>
                      setNewProdData({ ...newProdData, category: e.target.value as 'Áo' | 'Quần' })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
                  >
                    <option value="Áo">Áo</option>
                    <option value="Quần">Quần</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Chất liệu</label>
                  <input
                    type="text"
                    placeholder="KATE, JEAN, THUN..."
                    value={newProdData.material || 'KATE'}
                    onChange={(e) => setNewProdData({ ...newProdData, material: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Đơn giá chuẩn (₫) *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    step={1000}
                    value={newProdData.unitPrice || 0}
                    onChange={(e) =>
                      setNewProdData({ ...newProdData, unitPrice: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Màu sắc mặc định
                  </label>
                  <input
                    type="text"
                    placeholder="Đen, Trắng..."
                    value={newProdData.defaultColor || ''}
                    onChange={(e) =>
                      setNewProdData({ ...newProdData, defaultColor: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setProductCustomerTarget(null)}
                  className="px-3.5 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-100"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-emerald-600 text-white font-semibold rounded hover:bg-emerald-700 shadow-xs flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Lưu sản phẩm riêng</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Customer Profile Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-bold text-slate-900">
                {editingCustomer ? `Sửa thông tin khách hàng: ${formData.id}` : 'Thêm khách hàng mới'}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Mã KH *</label>
                  <input
                    type="text"
                    required
                    value={formData.id || ''}
                    onChange={(e) => setFormData({ ...formData, id: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono font-semibold text-blue-700"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Tên khách hàng *</label>
                  <input
                    type="text"
                    required
                    value={formData.name || ''}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="VD: May mặc An Phú, Thời Trang Ánh Dương..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Phân loại</label>
                  <select
                    value={formData.customerType || 'Khách Sỉ'}
                    onChange={(e) => setFormData({ ...formData, customerType: e.target.value as 'Khách Sỉ' | 'Khách Lẻ' })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white font-medium"
                  >
                    <option value="Khách Sỉ">🏢 Khách Sỉ</option>
                    <option value="Khách Lẻ">👤 Khách Lẻ</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Số điện thoại / Zalo</label>
                  <input
                    type="text"
                    value={formData.phone || ''}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="0912.xxx.xxx"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Người liên hệ</label>
                  <input
                    type="text"
                    value={formData.contactPerson || ''}
                    onChange={(e) => setFormData({ ...formData, contactPerson: e.target.value })}
                    placeholder="Anh / Chị..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Địa chỉ giao hàng</label>
                <input
                  type="text"
                  value={formData.address || ''}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="Khu công nghiệp, Quận, TP..."
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Email hóa đơn (nếu có)</label>
                <input
                  type="email"
                  value={formData.email || ''}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="ketoan@gmail.com"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Ghi chú đối tác</label>
                <textarea
                  rows={2}
                  value={formData.notes || ''}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Lưu ý chất liệu vải, hình thức giao nhận..."
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3.5 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-100"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-blue-600 text-white font-medium rounded hover:bg-blue-700"
                >
                  {editingCustomer ? 'Lưu thay đổi' : 'Thêm khách hàng'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Customer Confirmation Dialog */}
      {customerToDelete && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-slate-200 space-y-3 animate-in zoom-in-95">
            <h4 className="font-bold text-slate-900 text-sm">Xác nhận xóa khách hàng</h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              Bạn có chắc chắn muốn xóa khách hàng <strong>{customerToDelete.name}</strong> ({customerToDelete.id}) không?
              {((customerStats[customerToDelete.name]?.orderCount) || 0) > 0 && (
                <span className="block mt-1 text-rose-600 font-medium">
                  ⚠️ Khách hàng này đang có {customerStats[customerToDelete.name]?.orderCount} đơn hàng trong hệ thống.
                </span>
              )}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCustomerToDelete(null)}
                className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs transition-colors"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-lg text-xs shadow-xs transition-colors"
              >
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Statement of Accounts (Bảng Đối Soát Công Nợ) Modal */}
      {statementCustomer && (() => {
        const custOrders = orders.filter(
          (o) =>
            o.customerCode === statementCustomer.id ||
            (o.customerName && o.customerName.trim().toLowerCase() === statementCustomer.name.trim().toLowerCase())
        );

        const totalQty = custOrders.reduce((sum, o) => sum + (o.orderQty || 0), 0);
        const totalDelivered = custOrders.reduce((sum, o) => sum + (o.deliveredQty || 0), 0);
        const totalVal = custOrders.reduce((sum, o) => sum + (o.totalWithVat || o.estimatedTotal || 0), 0);
        const totalDep = custOrders.reduce((sum, o) => sum + (o.deposit || 0), 0);
        const totalDebt = custOrders.reduce((sum, o) => sum + (o.remainingDebt || 0), 0);

        const generateZaloSOA = () => {
          const dateToday = new Date().toLocaleDateString('vi-VN');
          const lines = custOrders.map((o, idx) => {
            const qtyStr = `${formatNumber(o.deliveredQty)}/${formatNumber(o.orderQty)} cái`;
            const fabricTag = o.fabricSource === 'Vải Khách' ? '[Vải Khách]' : '[Vải Xưởng]';
            return `${idx + 1}. #${o.id} - ${o.productName} ${fabricTag} (Giao: ${qtyStr}) -> Tổng: ${formatVND(
              o.totalWithVat
            )} | Nợ: ${formatVND(o.remainingDebt)}`;
          }).join('\n');

          return `📊 BẢNG ĐỐI SOÁT CÔNG NỢ KHÁCH SỈ - ${WORKSHOP_INFO.name.toUpperCase()}
Đối tác: ${statementCustomer.name} (${statementCustomer.id})
Ngày lập đối soát: ${dateToday}
------------------------------------------
DANH SÁCH CHI TIẾT (${custOrders.length} mẫu SP):
${lines}
------------------------------------------
👉 TỔNG GIÁ TRỊ ĐƠN: ${formatVND(totalVal)}
👉 ĐÃ ĐẶT CỌC TRƯỚC: -${formatVND(totalDep)}
👉 TỔNG CÔNG NỢ CẦN THANH TOÁN: ${formatVND(totalDebt)}

THÔNG TIN TÀI KHOẢN BÊN XƯỞNG:
- Chủ TK: ${WORKSHOP_INFO.accHolder}
- STK: ${WORKSHOP_INFO.accNo}
- Ngân hàng: ${WORKSHOP_INFO.bankName}
- Hotline: ${WORKSHOP_INFO.phone}
- Cú pháp: DOI SOAT ${statementCustomer.id}`;
        };

        const handleCopyZaloSOA = async () => {
          const text = generateZaloSOA();
          try {
            await navigator.clipboard.writeText(text);
            setCopiedStatement(true);
            setTimeout(() => setCopiedStatement(false), 3000);
          } catch {
            console.warn('Cannot copy automatically');
          }
        };

        const handleExportSOAPdf = async () => {
          if (!statementPrintRef.current) return;
          setIsExportingSOA(true);
          const safeName = (statementCustomer.name || 'KhachHang').replace(/[^a-zA-Z0-9_\u00C0-\u1EF9-]/g, '_');
          await exportElementToPdf(statementPrintRef.current, {
            fileName: `Bang_Doi_Soat_Cong_No_${safeName}.pdf`,
            documentTitle: `BẢNG ĐỐI SOÁT CÔNG NỢ - ${statementCustomer.name}`,
          });
          setIsExportingSOA(false);
        };

        const handlePrintSOA = () => {
          const safeName = (statementCustomer.name || 'KhachHang').replace(/[^a-zA-Z0-9_\u00C0-\u1EF9-]/g, '_');
          printElementSafely(statementPrintRef.current, {
            fileName: `Bang_Doi_Soat_Cong_No_${safeName}.pdf`,
            documentTitle: `BẢNG ĐỐI SOÁT CÔNG NỢ - ${statementCustomer.name}`,
          });
        };

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
              {/* Header */}
              <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
                <div>
                  <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
                    <Wallet className="w-5 h-5 text-amber-400" />
                    <span>Bảng Đối Soát Công Nợ — {statementCustomer.name}</span>
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    SĐT: {statementCustomer.phone || 'Chưa cập nhật'} | Mã KH: {statementCustomer.id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStatementCustomer(null)}
                  className="p-1 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Content */}
              <div ref={statementPrintRef} className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs font-sans bg-white">
                {/* Metrics Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center font-mono">
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                    <span className="text-[10px] text-slate-400 block font-sans uppercase">Tổng mẫu SP</span>
                    <strong className="text-sm font-bold text-slate-900">{custOrders.length} mẫu</strong>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                    <span className="text-[10px] text-slate-400 block font-sans uppercase">SL Giao/Đặt</span>
                    <strong className="text-sm font-bold text-emerald-700">{formatNumber(totalDelivered)}/{formatNumber(totalQty)}</strong>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                    <span className="text-[10px] text-slate-400 block font-sans uppercase">Tổng tiền hàng</span>
                    <strong className="text-sm font-bold text-blue-700">{formatVND(totalVal)}</strong>
                  </div>
                  <div className="bg-amber-50 p-2.5 rounded-xl border border-amber-300">
                    <span className="text-[10px] text-amber-800 block font-sans font-bold uppercase">CÔNG NỢ CÒN LẠI</span>
                    <strong className="text-sm font-bold text-rose-600">{formatVND(totalDebt)}</strong>
                  </div>
                </div>

                {/* Orders Table */}
                <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                      <tr>
                        <th className="py-2 px-2 text-center">STT</th>
                        <th className="py-2 px-2">Mã Đơn</th>
                        <th className="py-2 px-3">Sản Phẩm</th>
                        <th className="py-2 px-2 text-center">Nguồn Vải</th>
                        <th className="py-2 px-2 text-right">SL Giao/Đặt</th>
                        <th className="py-2 px-2 text-right">Thành Tiền</th>
                        <th className="py-2 px-2 text-right">Còn Nợ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-normal">
                      {custOrders.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-400 italic">
                            Khách hàng này chưa có đơn hàng nào trong hệ thống.
                          </td>
                        </tr>
                      ) : (
                        custOrders.map((o, idx) => (
                          <tr key={o.id} className="hover:bg-slate-50">
                            <td className="py-2 px-2 text-center font-mono text-slate-400">{idx + 1}</td>
                            <td className="py-2 px-2 font-mono font-bold text-blue-700">{o.id}</td>
                            <td className="py-2 px-3 font-semibold text-slate-900">{o.productName}</td>
                            <td className="py-2 px-2 text-center">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                o.fabricSource === 'Vải Khách' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'
                              }`}>
                                {o.fabricSource || 'Vải Khách'}
                              </span>
                            </td>
                            <td className="py-2 px-2 text-right font-mono font-semibold">
                              {formatNumber(o.deliveredQty)}/{formatNumber(o.orderQty)} cái
                            </td>
                            <td className="py-2 px-2 text-right font-mono font-bold text-slate-900">
                              {formatVND(o.totalWithVat)}
                            </td>
                            <td className="py-2 px-2 text-right font-mono font-bold text-rose-600">
                              {formatVND(o.remainingDebt)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Bank Transfer Info Box */}
                <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-xl flex items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-bold text-blue-900 block">Thông tin tài khoản nhận chuyển khoản:</span>
                    <span className="text-slate-700 block">
                      <strong>{WORKSHOP_INFO.accHolder}</strong> — STK: <strong className="font-mono text-blue-800">{WORKSHOP_INFO.accNo}</strong> (Ngân hàng {WORKSHOP_INFO.bankName})
                    </span>
                  </div>
                  <span className="bg-blue-600 text-white font-mono text-[11px] font-bold px-2.5 py-1 rounded-lg shrink-0">
                    Cú pháp: DOI SOAT {statementCustomer.id}
                  </span>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="p-3 bg-slate-100 border-t border-slate-200 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleCopyZaloSOA}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-xs"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{copiedStatement ? '✓ Đã chép văn bản Zalo!' : 'Chép bảng đối soát gửi Zalo'}</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportSOAPdf}
                    disabled={isExportingSOA}
                    className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    title="Tải bảng đối soát dạng file PDF"
                  >
                    <FileDown className="w-4 h-4" />
                    <span>{isExportingSOA ? 'Đang xuất PDF...' : 'Xuất File PDF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintSOA}
                    className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>In A4</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatementCustomer(null)}
                    className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
