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
  Edit2,
  Trash2,
  X,
  Wallet,
  Shirt,
  Share2,
  Printer,
  Building2,
  FileDown,
  Banknote,
  Image as ImageIcon,
  Upload,
  ZoomIn,
  History,
  ShoppingBag,
  CheckCircle2,
  AlertCircle,
  Calendar,
} from 'lucide-react';
import {
  Customer,
  CustomerAdvance,
  Order,
  CustomerProduct,
  PaymentTransaction,
} from '../types/order';
import {
  formatVND,
  formatNumber,
  formatDateDDMMYYYY,
  formatDateTimeVN,
} from '../utils/orderCalculations';
import {
  getCustomerProducts,
  orderBelongsToCustomer,
  normalizeCustomerCode,
  generateCustomerProductCode,
} from '../utils/customerProductUtils';
import { compressImageFile } from '../utils/imageCompress';
import { WORKSHOP_INFO } from '../data/workshopInfo';
import { printElementSafely, exportElementToPdf } from '../utils/printPdfUtils';
import { PaginationBar, paginateItems } from './PaginationBar';

interface CustomersViewProps {
  customers: Customer[];
  orders: Order[];
  payments?: PaymentTransaction[];
  customerAdvances?: CustomerAdvance[];
  canDeleteCustomer?: boolean;
  onSaveCustomer: (customer: Customer) => Promise<void>;
  onDeleteCustomer: (customerId: string) => Promise<void>;
  onNavigateToCustomerOrders: (customerName: string) => void;
  onOpenCustomerBill: (customerName: string) => void;
  onOpenPaymentModal?: (customer: Customer, unpaidOrders: Order[], specificOrder?: Order) => void;
  onCreateOrderForCustomer?: (customer: Customer, product?: CustomerProduct) => void;
  initialViewMode?: 'customers' | 'catalog';
}

type CustomerFilterTab = 'ALL' | 'Khách Sỉ' | 'Khách Lẻ' | 'DEBT';
type DetailTab = 'products' | 'orders' | 'payments';
type CustomersViewMode = 'customers' | 'catalog';

export const CustomersView: React.FC<CustomersViewProps> = ({
  customers,
  orders,
  payments = [],
  customerAdvances = [],
  canDeleteCustomer = true,
  onSaveCustomer,
  onDeleteCustomer,
  onNavigateToCustomerOrders,
  onOpenCustomerBill,
  onOpenPaymentModal,
  onCreateOrderForCustomer,
  initialViewMode = 'customers',
}) => {
  const [viewMode, setViewMode] = useState<CustomersViewMode>(initialViewMode);
  const [catalogCustomerId, setCatalogCustomerId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<CustomerFilterTab>('ALL');
  const [customerSort, setCustomerSort] = useState<'default' | 'name-asc' | 'debt-desc' | 'orders-desc' | 'revenue-desc'>('default');
  const [customersPage, setCustomersPage] = useState(1);
  const [customersPageSize, setCustomersPageSize] = useState<number>(10);

  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogPageSize, setCatalogPageSize] = useState<number>(20);
  const [catalogSort, setCatalogSort] = useState<'customer' | 'name-asc' | 'price-desc'>('customer');

  React.useEffect(() => {
    setViewMode(initialViewMode);
  }, [initialViewMode]);

  React.useEffect(() => {
    setCustomersPage(1);
  }, [searchQuery, filterTab]);

  React.useEffect(() => {
    setCatalogPage(1);
  }, [catalogCustomerId, searchQuery]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [customerToDelete, setCustomerToDelete] = useState<Customer | null>(null);
  const [statementCustomer, setStatementCustomer] = useState<Customer | null>(null);
  const [copiedStatement, setCopiedStatement] = useState(false);
  const [isExportingSOA, setIsExportingSOA] = useState(false);
  const statementPrintRef = useRef<HTMLDivElement>(null);

  // Full Customer Detail Drawer/Modal (3 tabs: Hồ sơ & Mẫu SP | Đơn hàng & Công nợ | Lịch sử thanh toán)
  const [detailCustomerId, setDetailCustomerId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('products');
  const [payFromDate, setPayFromDate] = useState('');
  const [payToDate, setPayToDate] = useState('');
  const [payOrderSearch, setPayOrderSearch] = useState('');
  const [detailProductsPage, setDetailProductsPage] = useState(1);
  const [detailProductsPageSize, setDetailProductsPageSize] = useState<number>(10);
  const [detailOrdersPage, setDetailOrdersPage] = useState(1);
  const [detailOrdersPageSize, setDetailOrdersPageSize] = useState<number>(10);
  const [detailPaymentsPage, setDetailPaymentsPage] = useState(1);
  const [detailPaymentsPageSize, setDetailPaymentsPageSize] = useState<number>(10);

  React.useEffect(() => {
    setDetailProductsPage(1);
    setDetailOrdersPage(1);
    setDetailPaymentsPage(1);
  }, [detailCustomerId]);

  React.useEffect(() => {
    setDetailPaymentsPage(1);
  }, [payFromDate, payToDate, payOrderSearch]);

  // Zoom image lightbox
  const [zoomedImage, setZoomedImage] = useState<{ src: string; title: string } | null>(null);

  // Product Add/Edit Modal for a specific customer
  const [productCustomerTarget, setProductCustomerTarget] = useState<Customer | null>(null);
  const [editingProductKey, setEditingProductKey] = useState<string | null>(null);
  const [isCompressingImage, setIsCompressingImage] = useState(false);
  const [newProdData, setNewProdData] = useState<Partial<CustomerProduct>>({
    productCode: '',
    name: '',
    category: 'Áo',
    material: 'KATE',
    unitPrice: 150000,
    wholesalePrice: 0,
    retailPrice: 0,
    defaultColor: 'Đen',
    defaultSize: 'S, M, L',
    sizeTable: '',
    specs: '',
    notes: '',
    imageUrl: '',
    images: [],
  });

  // Customer Form State
  const [formData, setFormData] = useState<Partial<Customer>>({
    id: '',
    name: '',
    customerType: 'Khách Sỉ',
    phone: '',
    address: '',
    email: '',
    contactPerson: '',
    companyName: '',
    taxCode: '',
    paymentTermDays: 7,
    creditLimit: 0,
    notes: '',
  });

  // O(N + M) per-customer stats keyed by customer.id (scales smoothly to 500 customers x 10,000 orders)
  const statsByCustomerId = useMemo(() => {
    const ordersByNormCode = new Map<string, Order[]>();
    const ordersWithoutCodeByName = new Map<string, Order[]>();
    const allOrdersByName = new Map<string, Order[]>();

    for (const o of orders) {
      const oNormCode = normalizeCustomerCode(o.customerCode);
      const oName = (o.customerName || '').trim().toLowerCase();
      if (oNormCode) {
        const list = ordersByNormCode.get(oNormCode);
        if (list) list.push(o);
        else ordersByNormCode.set(oNormCode, [o]);
      } else if (oName) {
        const list = ordersWithoutCodeByName.get(oName);
        if (list) list.push(o);
        else ordersWithoutCodeByName.set(oName, [o]);
      }
      if (oName) {
        const nameList = allOrdersByName.get(oName);
        if (nameList) nameList.push(o);
        else allOrdersByName.set(oName, [o]);
      }
    }

    const map: Record<
      string,
      {
        orderCount: number;
        deliveredCount: number;
        inProgressCount: number;
        totalOrderQty: number;
        totalDeliveredQty: number;
        totalRevenue: number;
        totalEstimatedWithVat: number;
        totalPaymentWithVat: number;
        totalPaid: number;
        currentDebt: number;
        advanceBalance: number;
        custOrders: Order[];
        unpaidOrders: Order[];
      }
    > = {};

    for (const cust of customers) {
      const targetNormCode = normalizeCustomerCode(cust.id);
      const targetName = (cust.name || '').trim().toLowerCase();

      let custOrders: Order[] = [];
      if (targetNormCode) {
        const byCode = ordersByNormCode.get(targetNormCode) || [];
        const noCodeByName = targetName ? ordersWithoutCodeByName.get(targetName) || [] : [];
        custOrders = noCodeByName.length > 0 ? [...byCode, ...noCodeByName] : byCode;
      } else if (targetName) {
        custOrders = allOrdersByName.get(targetName) || [];
      }

      let deliveredCount = 0;
      let inProgressCount = 0;
      let totalOrderQty = 0;
      let totalDeliveredQty = 0;
      let totalRevenue = 0;
      let totalEstimatedWithVat = 0;
      let totalPaymentWithVat = 0;
      let totalPaid = 0;
      let currentDebt = 0;
      const advanceBalance = customerAdvances
        .filter((advance) => {
          if (advance.status !== 'Còn dư' || (advance.remainingAmount || 0) <= 0) return false;
          const advanceCode = normalizeCustomerCode(advance.customerCode);
          const advanceName = (advance.customerName || '').trim().toLowerCase();
          return targetNormCode
            ? advanceCode === targetNormCode || (!advanceCode && Boolean(targetName) && advanceName === targetName)
            : Boolean(targetName) && advanceName === targetName;
        })
        .reduce((sum, advance) => sum + (Number(advance.remainingAmount) || 0), 0);
      const unpaidOrders: Order[] = [];

      for (const o of custOrders) {
        if (o.inputStatus === 'Đã hủy') continue;
        if (o.autoStatus === 'Đã giao') deliveredCount++;
        else inProgressCount++;

        totalOrderQty += Number(o.orderQty) || 0;
        totalDeliveredQty += Number(o.deliveredQty) || 0;
        totalRevenue += Number(o.actualTotal) || 0;
        totalEstimatedWithVat += Number(o.estimatedTotalWithVat ?? o.totalWithVat ?? 0);
        totalPaymentWithVat += Number(o.totalWithVat) || 0;
        totalPaid += Number(o.paidAmount ?? o.deposit ?? 0);
        const remDebt = Number(o.remainingDebt) || 0;
        currentDebt += remDebt;
        if (remDebt > 0) unpaidOrders.push(o);
      }

      map[cust.id] = {
        orderCount: custOrders.length,
        deliveredCount,
        inProgressCount,
        totalOrderQty,
        totalDeliveredQty,
        totalRevenue,
        totalEstimatedWithVat,
        totalPaymentWithVat,
        totalPaid,
        currentDebt,
        advanceBalance,
        custOrders,
        unpaidOrders,
      };
    }

    return map;
  }, [customers, orders, customerAdvances]);

  // Filtered & sorted customer list
  const filteredCustomers = useMemo(() => {
    const list = customers.filter((c) => {
      const cType = c.customerType || (c.name.toLowerCase().includes('khách lẻ') ? 'Khách Lẻ' : 'Khách Sỉ');
      const st = statsByCustomerId[c.id];
      if (filterTab === 'Khách Sỉ' && cType !== 'Khách Sỉ') return false;
      if (filterTab === 'Khách Lẻ' && cType !== 'Khách Lẻ') return false;
      if (filterTab === 'DEBT' && (!st || st.currentDebt <= 0)) return false;

      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        c.id.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.phone && c.phone.toLowerCase().includes(q)) ||
        (c.address && c.address.toLowerCase().includes(q)) ||
        (c.contactPerson && c.contactPerson.toLowerCase().includes(q)) ||
        (c.taxCode && c.taxCode.toLowerCase().includes(q))
      );
    });

    if (customerSort === 'name-asc') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    }
    if (customerSort === 'debt-desc') {
      return [...list].sort(
        (a, b) => (statsByCustomerId[b.id]?.currentDebt || 0) - (statsByCustomerId[a.id]?.currentDebt || 0)
      );
    }
    if (customerSort === 'orders-desc') {
      return [...list].sort(
        (a, b) => (statsByCustomerId[b.id]?.orderCount || 0) - (statsByCustomerId[a.id]?.orderCount || 0)
      );
    }
    if (customerSort === 'revenue-desc') {
      return [...list].sort(
        (a, b) => (statsByCustomerId[b.id]?.totalPaymentWithVat || 0) - (statsByCustomerId[a.id]?.totalPaymentWithVat || 0)
      );
    }
    return list;
  }, [customers, filterTab, searchQuery, statsByCustomerId, customerSort]);

  const customersSlice = useMemo(
    () => paginateItems(filteredCustomers, customersPage, customersPageSize),
    [filteredCustomers, customersPage, customersPageSize]
  );

  const tabCounts = useMemo(() => {
    let wholesale = 0;
    let retail = 0;
    let withDebt = 0;
    let totalDebt = 0;
    customers.forEach((c) => {
      const cType = c.customerType || (c.name.toLowerCase().includes('khách lẻ') ? 'Khách Lẻ' : 'Khách Sỉ');
      if (cType === 'Khách Lẻ') retail++;
      else wholesale++;
      const debt = statsByCustomerId[c.id]?.currentDebt || 0;
      if (debt > 0) {
        withDebt++;
        totalDebt += debt;
      }
    });
    return { all: customers.length, wholesale, retail, withDebt, totalDebt };
  }, [customers, statsByCustomerId]);

  const detailCustomer = useMemo(
    () => (detailCustomerId ? customers.find((c) => c.id === detailCustomerId) || null : null),
    [detailCustomerId, customers]
  );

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
      customerType: 'Khách Sỉ',
      phone: '',
      address: '',
      email: '',
      contactPerson: '',
      companyName: '',
      taxCode: '',
      paymentTermDays: 7,
      creditLimit: 0,
      notes: '',
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (customer: Customer) => {
    setEditingCustomer(customer);
    setFormData({
      ...customer,
      customerType:
        customer.customerType ||
        (customer.name.toLowerCase().includes('khách lẻ') ? 'Khách Lẻ' : 'Khách Sỉ'),
    });
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.id || !formData.name) return;

    const payload: Customer = {
      id: formData.id.trim(),
      name: formData.name.trim(),
      customerType:
        formData.customerType ||
        (formData.name.toLowerCase().includes('khách lẻ') ? 'Khách Lẻ' : 'Khách Sỉ'),
      phone: formData.phone?.trim() || '',
      address: formData.address?.trim() || '',
      email: formData.email?.trim() || '',
      contactPerson: formData.contactPerson?.trim() || '',
      companyName: formData.companyName?.trim() || '',
      taxCode: formData.taxCode?.trim() || '',
      paymentTermDays: Number(formData.paymentTermDays) || 0,
      creditLimit: Number(formData.creditLimit) || 0,
      notes: formData.notes?.trim() || '',
      customProducts: editingCustomer?.customProducts || [],
      createdAt: editingCustomer?.createdAt || new Date().toISOString().slice(0, 10),
      updatedAt: new Date().toISOString(),
    };

    await onSaveCustomer(payload);
    setIsModalOpen(false);
  };

  const handleConfirmDelete = async () => {
    if (!customerToDelete) return;
    await onDeleteCustomer(customerToDelete.id);
    if (detailCustomerId === customerToDelete.id) setDetailCustomerId(null);
    setCustomerToDelete(null);
  };

  // Product CRUD for a specific customer
  const handleOpenAddProduct = (customer: Customer, existingProduct?: CustomerProduct) => {
    setProductCustomerTarget(customer);
    if (existingProduct) {
      setEditingProductKey(existingProduct.id || existingProduct.name);
      setNewProdData({
        ...existingProduct,
        images: existingProduct.images || (existingProduct.imageUrl ? [existingProduct.imageUrl] : []),
      });
    } else {
      setEditingProductKey(null);
      const existingList = getCustomerProducts(customer, orders);
      const nextCode = generateCustomerProductCode(customer.id, existingList);
      setNewProdData({
        productCode: nextCode,
        name: '',
        category: 'Áo',
        material: 'KATE',
        unitPrice: 150000,
        wholesalePrice: 0,
        retailPrice: 0,
        defaultColor: 'Đen',
        defaultSize: 'S, M, L',
        sizeTable: '',
        specs: '',
        notes: '',
        imageUrl: '',
        images: [],
      });
    }
  };

  const handleProductImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsCompressingImage(true);
    try {
      const compressed: string[] = [];
      for (const file of Array.from(files).slice(0, 5)) {
        const dataUrl = await compressImageFile(file, 720, 0.72);
        compressed.push(dataUrl);
      }
      setNewProdData((prev) => {
        const nextImages = [...(prev.images || []), ...compressed].slice(0, 6);
        return {
          ...prev,
          imageUrl: prev.imageUrl || nextImages[0] || '',
          images: nextImages,
        };
      });
    } finally {
      setIsCompressingImage(false);
      e.target.value = '';
    }
  };

  const handleSaveProductToCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productCustomerTarget || !newProdData.name) return;

    const existingList = getCustomerProducts(productCustomerTarget, orders);
    const assignedCode =
      newProdData.productCode?.trim() ||
      generateCustomerProductCode(productCustomerTarget.id, existingList);

    const imgs = newProdData.images?.length
      ? newProdData.images
      : newProdData.imageUrl
      ? [newProdData.imageUrl]
      : [];

    const savedProd: CustomerProduct = {
      id: editingProductKey || `prod_${productCustomerTarget.id}_${Date.now()}`,
      productCode: assignedCode,
      customerId: productCustomerTarget.id,
      name: newProdData.name.trim(),
      category: newProdData.category || 'Áo',
      material: (newProdData.material || 'KATE').toUpperCase(),
      unitPrice: Number(newProdData.unitPrice) || 0,
      wholesalePrice: Number(newProdData.wholesalePrice) || undefined,
      retailPrice: Number(newProdData.retailPrice) || undefined,
      defaultColor: newProdData.defaultColor || 'Đen',
      defaultSize: newProdData.defaultSize || 'S, M, L',
      sizeTable: newProdData.sizeTable?.trim() || '',
      specs: newProdData.specs?.trim() || '',
      notes: newProdData.notes?.trim() || '',
      imageUrl: newProdData.imageUrl || imgs[0] || '',
      images: imgs,
      orderCount: newProdData.orderCount || 0,
    };

    const currentProds = [...(productCustomerTarget.customProducts || [])];
    const idx = editingProductKey
      ? currentProds.findIndex(
          (p) =>
            (p.id && p.id === editingProductKey) ||
            p.name.trim().toLowerCase() === editingProductKey.trim().toLowerCase()
        )
      : -1;

    if (idx >= 0) {
      currentProds[idx] = savedProd;
    } else {
      currentProds.push(savedProd);
    }

    await onSaveCustomer({
      ...productCustomerTarget,
      customProducts: currentProds,
      updatedAt: new Date().toISOString(),
    });
    setProductCustomerTarget(null);
  };

  const handleDeleteCustomerProduct = async (customer: Customer, prod: CustomerProduct) => {
    const nextProds = (customer.customProducts || []).filter(
      (p) =>
        !(
          (prod.id && p.id === prod.id) ||
          (prod.productCode && p.productCode === prod.productCode) ||
          p.name.trim().toLowerCase() === prod.name.trim().toLowerCase()
        )
    );
    await onSaveCustomer({
      ...customer,
      customProducts: nextProds,
      updatedAt: new Date().toISOString(),
    });
  };

  const openDetailModal = (customer: Customer, initialTab: DetailTab = 'products') => {
    setDetailCustomerId(customer.id);
    setDetailTab(initialTab);
    setPayFromDate('');
    setPayToDate('');
    setPayOrderSearch('');
  };

  const totalCatalogProductsCount = useMemo(
    () => customers.reduce((sum, c) => sum + getCustomerProducts(c, orders).length, 0),
    [customers, orders]
  );

  const txCountByCustomerId = useMemo(() => {
    const map: Record<string, number> = {};
    customers.forEach((cust) => {
      const cNorm = normalizeCustomerCode(cust.id);
      const custOrderIds = new Set((statsByCustomerId[cust.id]?.custOrders || []).map((o) => o.id));
      const cLower = cust.name.trim().toLowerCase();
      map[cust.id] = payments.filter((p) => {
        const pNorm = normalizeCustomerCode(p.customerCode);
        if (cNorm && pNorm) return pNorm === cNorm;
        if (custOrderIds.has(p.orderId)) return true;
        return (p.customerName || '').trim().toLowerCase() === cLower;
      }).length;
    });
    return map;
  }, [customers, payments, statsByCustomerId]);

  return (
    <div className="p-3 sm:p-5 md:p-6 space-y-4 sm:space-y-5 max-w-7xl mx-auto">
      {/* Top Banner Toolbar */}
      <div className="bg-white p-3.5 sm:p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-blue-600 shrink-0" />
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Quản Lý Khách Hàng & Kho Mẫu Sản Phẩm Riêng
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Phân nhóm Khách Sỉ / Khách Lẻ, quản lý hình ảnh & thông số mẫu riêng theo từng khách, công nợ và lịch sử giao dịch.
            </p>
          </div>

          <button
            onClick={handleOpenAdd}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors shadow-xs shrink-0 self-start sm:self-auto cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm khách hàng mới</span>
          </button>
        </div>

        {/* Clear 2-Mode Switch: Customers List vs Custom Product Catalog */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setViewMode('customers')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
              viewMode === 'customers'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Danh Sách Khách Hàng ({customers.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('catalog')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
              viewMode === 'catalog'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
            }`}
          >
            <Shirt className="w-4 h-4" />
            <span>Kho Mẫu Sản Phẩm Riêng Theo Khách ({totalCatalogProductsCount} mẫu)</span>
          </button>
        </div>
      </div>

      {/* MODE B: DEDICATED CUSTOMER-SCOPED PRODUCT CATALOG VIEW */}
      {viewMode === 'catalog' && (() => {
        const targetCustomers =
          catalogCustomerId === 'ALL'
            ? customers
            : customers.filter((c) => c.id === catalogCustomerId);
        const searchLower = searchQuery.toLowerCase().trim();

        const flatCatalogItems: Array<{ customer: Customer; prod: CustomerProduct }> = [];
        targetCustomers.forEach((cust) => {
          const allProds = getCustomerProducts(cust, orders);
          const filteredProds = searchLower
            ? allProds.filter(
                (p) =>
                  p.name.toLowerCase().includes(searchLower) ||
                  (p.productCode || '').toLowerCase().includes(searchLower) ||
                  (p.material || '').toLowerCase().includes(searchLower) ||
                  cust.name.toLowerCase().includes(searchLower)
              )
            : allProds;
          filteredProds.forEach((prod) => {
            flatCatalogItems.push({ customer: cust, prod });
          });
        });

        const sortedCatalogItems =
          catalogSort === 'name-asc'
            ? [...flatCatalogItems].sort((a, b) => a.prod.name.localeCompare(b.prod.name, 'vi'))
            : catalogSort === 'price-desc'
            ? [...flatCatalogItems].sort((a, b) => (b.prod.unitPrice || 0) - (a.prod.unitPrice || 0))
            : flatCatalogItems;

        const catalogSlice = paginateItems(sortedCatalogItems, catalogPage, catalogPageSize);

        // Group current page's products back by customer so the layout stays crisp and grouped
        const pageGroupedByCustomer: Array<{ customer: Customer; products: CustomerProduct[] }> = [];
        const groupMap = new Map<string, { customer: Customer; products: CustomerProduct[] }>();
        catalogSlice.pagedItems.forEach(({ customer, prod }) => {
          let entry = groupMap.get(customer.id);
          if (!entry) {
            entry = { customer, products: [] };
            groupMap.set(customer.id, entry);
            pageGroupedByCustomer.push(entry);
          }
          entry.products.push(prod);
        });

        return (
          <div className="space-y-4">
            <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  Chọn khách hàng để xem & quản lý mẫu sản phẩm riêng:
                </span>
                {customers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const target =
                        customers.find((c) => c.id === catalogCustomerId) || customers[0];
                      handleOpenAddProduct(target);
                    }}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Thêm mẫu SP & tải ảnh</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setCatalogCustomerId('ALL')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    catalogCustomerId === 'ALL'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Tất cả khách ({totalCatalogProductsCount} mẫu)
                </button>
                {customers.map((c) => {
                  const prodsCount = getCustomerProducts(c, orders).length;
                  const active = catalogCustomerId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCatalogCustomerId(c.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 cursor-pointer ${
                        active
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
                      }`}
                    >
                      <span>{c.name}</span>
                      <span className={`font-mono text-[10px] ${active ? 'text-emerald-100' : 'text-slate-400'}`}>
                        ({prodsCount})
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm theo Mã mẫu (VD: SP-KH02-01), Tên sản phẩm, Chất liệu..."
                    className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500 focus:bg-white"
                  />
                </div>
                <select
                  value={catalogSort}
                  onChange={(e) => setCatalogSort(e.target.value as typeof catalogSort)}
                  className="px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                >
                  <option value="customer">Sắp xếp: Nhóm theo khách</option>
                  <option value="name-asc">Sắp xếp: Tên mẫu A → Z</option>
                  <option value="price-desc">Sắp xếp: Đơn giá cao → thấp</option>
                </select>
              </div>
            </div>

            {pageGroupedByCustomer.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-400">
                Không tìm thấy mẫu sản phẩm nào khớp điều kiện.
              </div>
            ) : (
              pageGroupedByCustomer.map(({ customer: cust, products: filteredProds }) => (
                <div
                  key={cust.id}
                  className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden"
                >
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800">
                        {cust.id}
                      </span>
                      <h4 className="text-sm font-bold text-slate-900">{cust.name}</h4>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                          cust.customerType === 'Khách Lẻ'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}
                      >
                        {cust.customerType || 'Khách Sỉ'}
                      </span>
                      <span className="text-xs text-slate-500">({filteredProds.length} mẫu trên trang này)</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenAddProduct(cust)}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Thêm mẫu cho {cust.name}</span>
                    </button>
                  </div>

                  <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {filteredProds.map((prod) => (
                      <div
                        key={prod.id || prod.name}
                        className="rounded-xl border border-slate-200 bg-white p-3.5 flex gap-3 hover:border-emerald-400 transition-colors shadow-2xs"
                      >
                        <div className="shrink-0 space-y-1.5">
                          {prod.imageUrl ? (
                            <button
                              type="button"
                              onClick={() =>
                                setZoomedImage({
                                  src: prod.imageUrl!,
                                  title: `${prod.productCode || ''} - ${prod.name} (${cust.name})`,
                                })
                              }
                              className="relative group block w-24 h-24 rounded-xl overflow-hidden border border-slate-200 cursor-zoom-in"
                            >
                              <img
                                src={prod.imageUrl}
                                alt={prod.name}
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                                <ZoomIn className="w-5 h-5" />
                              </span>
                            </button>
                          ) : (
                            <div className="w-24 h-24 rounded-xl bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-400 text-[10px]">
                              <ImageIcon className="w-5 h-5 mb-1" />
                              <span>Chưa có ảnh</span>
                            </div>
                          )}
                        </div>

                        <div className="flex-1 min-w-0 flex flex-col justify-between text-xs">
                          <div className="space-y-1">
                            <div className="flex items-start justify-between gap-1">
                              <div>
                                <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 inline-block mb-1">
                                  {prod.productCode}
                                </span>
                                <div className="font-bold text-slate-900 leading-snug">{prod.name}</div>
                              </div>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleOpenAddProduct(cust, prod)}
                                  className="p-1 text-slate-400 hover:text-blue-600 rounded cursor-pointer"
                                  title="Sửa mẫu & tải ảnh"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCustomerProduct(cust, prod)}
                                  className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                  title="Xóa mẫu"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="text-[11px] text-slate-600">
                              {prod.category} • <strong>{prod.material}</strong> • {prod.defaultColor || '—'}
                            </div>
                            <div className="font-mono font-bold text-blue-700">
                              {formatVND(prod.unitPrice)}
                            </div>
                            {prod.sizeTable && (
                              <div className="text-[10px] text-slate-500 line-clamp-2">
                                Size: {prod.sizeTable}
                              </div>
                            )}
                            {prod.specs && (
                              <div className="text-[10px] text-slate-500 line-clamp-2">
                                KT: {prod.specs}
                              </div>
                            )}
                          </div>

                          {onCreateOrderForCustomer && (
                            <button
                              type="button"
                              onClick={() => onCreateOrderForCustomer(cust, prod)}
                              className="mt-2 w-full py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                            >
                              + Tạo đơn với mẫu này
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}

            {catalogSlice.totalItems > 0 && (
              <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                <PaginationBar
                  totalItems={catalogSlice.totalItems}
                  currentPage={catalogSlice.validPage}
                  pageSize={catalogPageSize}
                  onPageChange={setCatalogPage}
                  onPageSizeChange={(size) => {
                    setCatalogPageSize(size);
                    setCatalogPage(1);
                  }}
                  itemLabel="mẫu sản phẩm"
                />
              </div>
            )}
          </div>
        );
      })()}

      {viewMode === 'customers' && (
      <>

      {/* Filter Tabs & Search Bar */}
      <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setFilterTab('ALL')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                filterTab === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Tất cả ({tabCounts.all})
            </button>
            <button
              type="button"
              onClick={() => setFilterTab('Khách Sỉ')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1 cursor-pointer ${
                filterTab === 'Khách Sỉ'
                  ? 'bg-blue-600 text-white'
                  : 'bg-blue-50 text-blue-800 hover:bg-blue-100'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Khách Sỉ ({tabCounts.wholesale})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilterTab('Khách Lẻ')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1 cursor-pointer ${
                filterTab === 'Khách Lẻ'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Khách Lẻ ({tabCounts.retail})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilterTab('DEBT')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1 cursor-pointer ${
                filterTab === 'DEBT'
                  ? 'bg-rose-600 text-white'
                  : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>Đang có công nợ ({tabCounts.withDebt})</span>
            </button>
          </div>

          <div className="text-xs text-slate-500">
            Tổng phải thu:{' '}
            <strong className="font-mono text-rose-600">{formatVND(tabCounts.totalDebt)}</strong>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-4">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo Mã KH, Tên khách, Số điện thoại, Mã số thuế, Địa chỉ..."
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
          <div className="flex items-center gap-2.5 shrink-0">
            <select
              value={customerSort}
              onChange={(e) => setCustomerSort(e.target.value as typeof customerSort)}
              className="px-2.5 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="default">Sắp xếp: Mặc định</option>
              <option value="name-asc">Tên A → Z</option>
              <option value="debt-desc">Công nợ cao → thấp</option>
              <option value="revenue-desc">Doanh thu cao → thấp</option>
              <option value="orders-desc">Nhiều đơn nhất</option>
            </select>
            <div className="text-xs text-slate-500 whitespace-nowrap">
              Tìm thấy: <strong className="font-mono tabular-nums text-slate-900">{filteredCustomers.length}</strong> khách hàng
            </div>
          </div>
        </div>
      </div>

      {/* Customer Grid Cards */}
      {customersSlice.pagedItems.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-400">
          Không tìm thấy khách hàng nào khớp bộ lọc hiện tại.
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {customersSlice.pagedItems.map((cust) => {
          const stats = statsByCustomerId[cust.id] || {
            orderCount: 0,
            deliveredCount: 0,
            inProgressCount: 0,
            totalOrderQty: 0,
            totalDeliveredQty: 0,
            totalRevenue: 0,
            totalEstimatedWithVat: 0,
            totalPaymentWithVat: 0,
            totalPaid: 0,
            currentDebt: 0,
            advanceBalance: 0,
            custOrders: [],
            unpaidOrders: [],
          };

          const custProducts = getCustomerProducts(cust, orders);
          const isRetail =
            cust.customerType === 'Khách Lẻ' ||
            (!cust.customerType && cust.name.toLowerCase().includes('khách lẻ'));

          return (
            <div
              key={cust.id}
              className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 flex flex-col justify-between hover:border-blue-300 transition-all space-y-4"
            >
              <div>
                {/* Header: ID, Name, Type, Actions */}
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                        {cust.id}
                      </span>
                      <button
                        type="button"
                        onClick={() => openDetailModal(cust, 'products')}
                        className="text-base font-bold text-slate-900 hover:text-blue-700 text-left cursor-pointer"
                      >
                        {cust.name}
                      </button>
                      {isRetail ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                          <User className="w-3 h-3" />
                          <span>Khách Lẻ</span>
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 flex items-center gap-1">
                          <Building2 className="w-3 h-3" />
                          <span>Khách Sỉ</span>
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px] text-slate-500">
                      {cust.contactPerson && (
                        <span className="flex items-center gap-1">
                          <User className="w-3 h-3 text-slate-400" />
                          {cust.contactPerson}
                        </span>
                      )}
                      {cust.taxCode && (
                        <span className="font-mono text-slate-600">MST: {cust.taxCode}</span>
                      )}
                      {!isRetail && (cust.paymentTermDays || 0) > 0 && (
                        <span className="text-indigo-700 font-medium">
                          Công nợ {cust.paymentTermDays} ngày
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => handleOpenEdit(cust)}
                      title="Sửa thông tin khách hàng"
                      className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    {canDeleteCustomer && (
                      <button
                        onClick={() => setCustomerToDelete(cust)}
                        title="Xóa khách hàng"
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Contact Information */}
                <div className="py-2.5 space-y-1 text-xs text-slate-600">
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
                <div className="my-2 p-3 bg-slate-50 rounded-lg border border-slate-200/80 grid grid-cols-4 gap-2 text-center text-xs">
                  <div>
                    <span className="text-[10px] text-slate-500 block">Số đơn</span>
                    <span className="font-mono font-bold text-slate-900">{stats.orderCount}</span>
                    <span className="text-[10px] text-slate-400 block">{stats.deliveredCount} đã giao</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Phải thu giao</span>
                    <span className="font-mono font-bold text-slate-900 truncate block">
                      {formatVND(stats.totalPaymentWithVat)}
                    </span>
                    <span className="text-[10px] text-slate-400 truncate block">
                      Đặt: {formatVND(stats.totalEstimatedWithVat)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Đã thu</span>
                    <span className="font-mono font-bold text-emerald-700 truncate block">
                      {formatVND(stats.totalPaid)}
                    </span>
                    {stats.advanceBalance > 0 && (
                      <span className="text-[10px] text-indigo-700 font-semibold truncate block">
                        Cọc: {formatVND(stats.advanceBalance)}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Nợ thực giao</span>
                    <span
                      className={`font-mono font-bold truncate block ${
                        stats.currentDebt > 0 ? 'text-rose-600' : 'text-emerald-600'
                      }`}
                    >
                      {stats.currentDebt > 0 ? formatVND(stats.currentDebt) : 'Không nợ'}
                    </span>
                  </div>
                </div>

                {/* Customer-Specific Products Catalog */}
                <div className="pt-2">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                      <Shirt className="w-3.5 h-3.5 text-emerald-600" />
                      Mẫu SP riêng ({custProducts.length})
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => openDetailModal(cust, 'products')}
                        className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        Quản lý mẫu & ảnh
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenAddProduct(cust)}
                        className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Thêm mẫu
                      </button>
                    </div>
                  </div>

                  {custProducts.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto p-1.5 bg-slate-50 rounded-lg border border-slate-200">
                      {custProducts.slice(0, 6).map((prod) => (
                        <div
                          key={prod.id || prod.name}
                          className="p-2 bg-white rounded-lg border border-slate-200 text-xs flex items-center justify-between gap-2 shadow-2xs hover:border-emerald-400 transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {prod.imageUrl ? (
                              <img
                                src={prod.imageUrl}
                                alt={prod.name}
                                onClick={() => setZoomedImage({ src: prod.imageUrl!, title: prod.name })}
                                className="w-9 h-9 rounded object-cover border border-slate-200 shrink-0 cursor-zoom-in"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                                <ImageIcon className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 truncate">{prod.name}</div>
                              <div className="text-[10px] text-slate-500 font-mono truncate">
                                {prod.productCode} • {formatVND(prod.unitPrice)}
                              </div>
                            </div>
                          </div>
                          {onCreateOrderForCustomer && (
                            <button
                              type="button"
                              onClick={() => onCreateOrderForCustomer(cust, prod)}
                              title="Tạo đơn hàng ngay với mẫu này"
                              className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-1 rounded border border-emerald-200 hover:bg-emerald-100 shrink-0 cursor-pointer"
                            >
                              Đặt
                            </button>
                          )}
                        </div>
                      ))}
                      {custProducts.length > 6 && (
                        <button
                          type="button"
                          onClick={() => openDetailModal(cust, 'products')}
                          className="col-span-full text-[11px] text-blue-700 font-semibold py-1 hover:underline cursor-pointer"
                        >
                          Xem tất cả {custProducts.length} mẫu sản phẩm →
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400 italic bg-slate-50 p-2 rounded border border-dashed border-slate-200">
                      Chưa có mẫu sản phẩm riêng. Bấm "Thêm mẫu" để lưu hình ảnh, thông số & bảng giá riêng.
                    </p>
                  )}
                </div>
              </div>

              {/* Card Bottom Actions */}
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openDetailModal(cust, 'products')}
                    className="flex items-center gap-1.5 text-xs text-emerald-800 font-bold py-1.5 px-2.5 rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer"
                  >
                    <Shirt className="w-3.5 h-3.5 text-emerald-600" />
                    <span>SP riêng ({custProducts.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openDetailModal(cust, 'payments')}
                    className="flex items-center gap-1.5 text-xs text-blue-800 font-bold py-1.5 px-2.5 rounded-lg bg-blue-50 border border-blue-200 hover:bg-blue-100 transition-colors cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 text-blue-600" />
                    <span>Lịch sử GD ({txCountByCustomerId[cust.id] || 0})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateToCustomerOrders(cust.name)}
                    className="text-xs text-slate-600 hover:text-slate-900 font-medium py-1.5 px-2 rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    Sổ đơn ({stats.orderCount})
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {stats.currentDebt > 0 && onOpenPaymentModal && (
                    <button
                      type="button"
                      onClick={() => onOpenPaymentModal(cust, stats.unpaidOrders)}
                      className="flex items-center gap-1 px-3 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-bold hover:bg-rose-700 transition-colors shadow-xs cursor-pointer"
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      <span>Thu nợ</span>
                    </button>
                  )}
                  {onCreateOrderForCustomer && (
                    <button
                      type="button"
                      onClick={() => onCreateOrderForCustomer(cust)}
                      className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-semibold hover:bg-emerald-700 transition-colors shadow-xs cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tạo đơn</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setStatementCustomer(cust)}
                    className="flex items-center gap-1 px-2.5 py-1.5 bg-amber-600 text-white rounded-lg text-xs font-semibold hover:bg-amber-700 transition-colors shadow-xs cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>Đối soát</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenCustomerBill(cust.name)}
                    className="flex items-center gap-1 px-2.5 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-semibold hover:bg-blue-700 transition-colors shadow-xs cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Bill</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* Customers Pagination Footer */}
      {customersSlice.totalItems > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <PaginationBar
            totalItems={customersSlice.totalItems}
            currentPage={customersSlice.validPage}
            pageSize={customersPageSize}
            onPageChange={setCustomersPage}
            onPageSizeChange={(size) => {
              setCustomersPageSize(size);
              setCustomersPage(1);
            }}
            itemLabel="khách hàng"
          />
        </div>
      )}
      </>
      )}

      {/* FULL CUSTOMER DETAIL MODAL (3 Tabs: Hồ sơ & Mẫu SP | Đơn hàng & Công nợ | Lịch sử thanh toán) */}
      {detailCustomer && (() => {
        const stats = statsByCustomerId[detailCustomer.id];
        const custProducts = getCustomerProducts(detailCustomer, orders);
        const custOrderIds = new Set((stats?.custOrders || []).map((o) => o.id));
        const targetNormCode = normalizeCustomerCode(detailCustomer.id);
        const targetLowerName = detailCustomer.name.trim().toLowerCase();

        const custPaymentsAll = payments.filter((p) => {
          const pNorm = normalizeCustomerCode(p.customerCode);
          if (targetNormCode && pNorm) return pNorm === targetNormCode;
          if (custOrderIds.has(p.orderId)) return true;
          return (p.customerName || '').trim().toLowerCase() === targetLowerName;
        });

        const filteredPayments = custPaymentsAll.filter((p) => {
          const datePart = (p.paidAt || '').slice(0, 10);
          if (payFromDate && datePart < payFromDate) return false;
          if (payToDate && datePart > payToDate) return false;
          if (payOrderSearch.trim()) {
            const q = payOrderSearch.toLowerCase().trim();
            if (
              !p.orderId.toLowerCase().includes(q) &&
              !(p.note || '').toLowerCase().includes(q) &&
              !(p.confirmedBy || '').toLowerCase().includes(q)
            ) {
              return false;
            }
          }
          return true;
        });

        const totalCashPaid = filteredPayments
          .filter((p) => p.method === 'Tiền mặt')
          .reduce((s, p) => s + p.amount, 0);
        const totalBankPaid = filteredPayments
          .filter((p) => p.method === 'Chuyển khoản')
          .reduce((s, p) => s + p.amount, 0);

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden">
              {/* Top Header */}
              <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 bg-blue-600 rounded">
                      {detailCustomer.id}
                    </span>
                    <h3 className="text-base font-bold truncate">{detailCustomer.name}</h3>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-white/10 font-semibold">
                      {detailCustomer.customerType || 'Khách Sỉ'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 mt-0.5 truncate">
                    SĐT: {detailCustomer.phone || '—'} • MST: {detailCustomer.taxCode || '—'} • Địa chỉ:{' '}
                    {detailCustomer.address || '—'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {(stats?.currentDebt || 0) > 0 && onOpenPaymentModal && (
                    <button
                      type="button"
                      onClick={() => onOpenPaymentModal(detailCustomer, stats.unpaidOrders)}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      <span>Thu công nợ ({formatVND(stats.currentDebt)})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDetailCustomerId(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Financial Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-5 py-3 bg-slate-50 border-b border-slate-200 text-xs shrink-0">
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">Phải thu đã giao (+VAT)</span>
                  <strong className="font-mono text-sm text-slate-900">
                    {formatVND(stats?.totalPaymentWithVat || 0)}
                  </strong>
                  <span className="text-[10px] text-slate-500 block font-mono">
                    Đặt: {formatVND(stats?.totalEstimatedWithVat || 0)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">Tổng đã thu thực tế</span>
                  <strong className="font-mono text-sm text-emerald-700">
                    {formatVND(stats?.totalPaid || 0)}
                  </strong>
                  {(stats?.advanceBalance || 0) > 0 && (
                    <span className="text-[10px] text-indigo-700 font-bold block font-mono">
                      Cọc trước dư: {formatVND(stats?.advanceBalance || 0)}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">Nợ thực giao còn lại</span>
                  <strong
                    className={`font-mono text-sm ${
                      (stats?.currentDebt || 0) > 0 ? 'text-rose-600' : 'text-emerald-600'
                    }`}
                  >
                    {formatVND(stats?.currentDebt || 0)}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">Số giao dịch thu tiền</span>
                  <strong className="font-mono text-sm text-blue-700">{custPaymentsAll.length} lần</strong>
                </div>
              </div>

              {/* Tab Navigation */}
              <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-2 bg-white shrink-0">
                <button
                  type="button"
                  onClick={() => setDetailTab('products')}
                  className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                    detailTab === 'products'
                      ? 'border-blue-600 text-blue-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Shirt className="w-3.5 h-3.5" />
                  <span>Danh Mục Mẫu & Hình Ảnh ({custProducts.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('orders')}
                  className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                    detailTab === 'orders'
                      ? 'border-blue-600 text-blue-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>Đơn Hàng & Công Nợ ({stats?.orderCount || 0})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('payments')}
                  className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                    detailTab === 'payments'
                      ? 'border-emerald-600 text-emerald-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Lịch Sử Thanh Toán ({custPaymentsAll.length})</span>
                </button>
              </div>

              {/* Tab Body */}
              <div className="flex-1 overflow-y-auto p-5 bg-slate-50/40 text-xs">
                {/* TAB 1: Customer-Scoped Product Catalog with Photos */}
                {detailTab === 'products' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="font-bold text-slate-900 text-sm">
                          Danh mục sản phẩm riêng của {detailCustomer.name}
                        </h4>
                        <p className="text-[11px] text-slate-500">
                          Mỗi mẫu có mã định danh, hình ảnh và thông số riêng — tách biệt hoàn toàn giữa các khách hàng.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenAddProduct(detailCustomer)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Thêm mẫu mới</span>
                      </button>
                    </div>

                    {custProducts.length === 0 ? (
                      <div className="bg-white p-10 rounded-xl border border-dashed border-slate-300 text-center text-slate-400">
                        Khách hàng này chưa có mẫu sản phẩm nào được khai báo.
                      </div>
                    ) : (() => {
                      const prodSlice = paginateItems(custProducts, detailProductsPage, detailProductsPageSize);
                      return (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                            {prodSlice.pagedItems.map((prod) => (
                          <div
                            key={prod.id || prod.name}
                            className="bg-white rounded-xl border border-slate-200 p-3.5 flex gap-3 shadow-2xs"
                          >
                            <div className="shrink-0 space-y-1">
                              {prod.imageUrl ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setZoomedImage({ src: prod.imageUrl!, title: `${prod.productCode || ''} - ${prod.name}` })
                                  }
                                  className="relative group block w-20 h-20 rounded-lg overflow-hidden border border-slate-200 cursor-zoom-in"
                                >
                                  <img
                                    src={prod.imageUrl}
                                    alt={prod.name}
                                    className="w-full h-full object-cover"
                                  />
                                  <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                                    <ZoomIn className="w-4 h-4" />
                                  </span>
                                </button>
                              ) : (
                                <div className="w-20 h-20 rounded-lg bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-400 text-[10px]">
                                  <ImageIcon className="w-5 h-5 mb-0.5" />
                                  <span>Chưa ảnh</span>
                                </div>
                              )}
                              {prod.images && prod.images.length > 1 && (
                                <div className="flex gap-1">
                                  {prod.images.slice(1, 4).map((img, i) => (
                                    <img
                                      key={i}
                                      src={img}
                                      alt=""
                                      onClick={() => setZoomedImage({ src: img, title: prod.name })}
                                      className="w-5 h-5 rounded object-cover border border-slate-200 cursor-zoom-in"
                                    />
                                  ))}
                                </div>
                              )}
                            </div>

                            <div className="flex-1 min-w-0 flex flex-col justify-between">
                              <div>
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 mr-1.5">
                                      {prod.productCode}
                                    </span>
                                    <span className="font-bold text-slate-900 text-xs">{prod.name}</span>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenAddProduct(detailCustomer, prod)}
                                      className="p-1 text-slate-400 hover:text-blue-600 rounded cursor-pointer"
                                      title="Chỉnh sửa mẫu & ảnh"
                                    >
                                      <Edit2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteCustomerProduct(detailCustomer, prod)}
                                      className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                      title="Xóa mẫu khỏi danh mục"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                <div className="mt-1 text-[11px] text-slate-600 space-y-0.5">
                                  <div>
                                    {prod.category} • <strong>{prod.material}</strong> • Màu:{' '}
                                    {prod.defaultColor || '—'} • Size: {prod.defaultSize || '—'}
                                  </div>
                                  <div className="font-mono font-bold text-blue-700">
                                    Đơn giá: {formatVND(prod.unitPrice)}
                                    {prod.wholesalePrice ? ` · Sỉ: ${formatVND(prod.wholesalePrice)}` : ''}
                                    {prod.retailPrice ? ` · Lẻ: ${formatVND(prod.retailPrice)}` : ''}
                                  </div>
                                  {prod.sizeTable && (
                                    <div className="text-[10px] text-slate-500">Bảng size: {prod.sizeTable}</div>
                                  )}
                                  {prod.specs && (
                                    <div className="text-[10px] text-slate-500">Kỹ thuật: {prod.specs}</div>
                                  )}
                                </div>
                              </div>

                              <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between">
                                <span className="text-[10px] text-slate-400">
                                  Đã đặt {prod.orderCount || 0} lần
                                </span>
                                {onCreateOrderForCustomer && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDetailCustomerId(null);
                                      onCreateOrderForCustomer(detailCustomer, prod);
                                    }}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-bold cursor-pointer"
                                  >
                                    Tạo đơn với mẫu này
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                        <PaginationBar
                          compact
                          totalItems={prodSlice.totalItems}
                          currentPage={prodSlice.validPage}
                          pageSize={detailProductsPageSize}
                          onPageChange={setDetailProductsPage}
                          onPageSizeChange={(size) => {
                            setDetailProductsPageSize(size);
                            setDetailProductsPage(1);
                          }}
                          itemLabel="mẫu"
                        />
                      </div>
                    </div>
                      );
                    })()}
                  </div>
                )}

                {/* TAB 2: Orders & Debt */}
                {detailTab === 'orders' && (() => {
                  const custOrdersList = stats?.custOrders || [];
                  const custOrdersSlice = paginateItems(custOrdersList, detailOrdersPage, detailOrdersPageSize);
                  return (
                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                          <tr>
                            <th className="py-2.5 px-3">Mã đơn</th>
                            <th className="py-2.5 px-3">Ngày tạo</th>
                            <th className="py-2.5 px-3">Sản phẩm</th>
                            <th className="py-2.5 px-3 text-right">Giao / Đặt</th>
                            <th className="py-2.5 px-3 text-right">Tổng (+VAT)</th>
                            <th className="py-2.5 px-3 text-right">Đã thu</th>
                            <th className="py-2.5 px-3 text-right">Còn nợ</th>
                            <th className="py-2.5 px-3 text-center">TT Thanh toán</th>
                            <th className="py-2.5 px-3 text-center">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {custOrdersSlice.pagedItems.length === 0 ? (
                            <tr>
                              <td colSpan={9} className="py-8 text-center text-slate-400 italic">
                                Khách hàng này chưa có đơn hàng nào.
                              </td>
                            </tr>
                          ) : (
                            custOrdersSlice.pagedItems.map((o) => {
                              const paid = Number(o.paidAmount ?? o.deposit ?? 0);
                              return (
                                <tr key={o.id} className="hover:bg-slate-50">
                                  <td className="py-2.5 px-3 font-mono font-bold text-blue-700">{o.id}</td>
                                  <td className="py-2.5 px-3 font-mono text-slate-600">
                                    {formatDateDDMMYYYY(o.orderDate)}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <div className="flex items-center gap-2">
                                      {o.productImage && (
                                        <img
                                          src={o.productImage}
                                          alt=""
                                          className="w-7 h-7 rounded object-cover border border-slate-200 shrink-0"
                                        />
                                      )}
                                      <div>
                                        <div className="font-semibold text-slate-900">{o.productName}</div>
                                        <div className="text-[10px] text-slate-400">
                                          {o.material} • {o.color} • Sz {o.size}
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono">
                                    {formatNumber(o.deliveredQty)}/{formatNumber(o.orderQty)}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono font-semibold">
                                    <div>{formatVND(o.totalWithVat)}</div>
                                    {o.deliveredQty === 0 && (o.estimatedTotalWithVat || 0) > 0 && (
                                      <div className="text-[10px] font-normal text-slate-400">
                                        Đặt: {formatVND(o.estimatedTotalWithVat)}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700">
                                    <div>{formatVND(paid)}</div>
                                    {(o.advanceAmount || 0) > 0 && (
                                      <div className="text-[10px] text-indigo-700">
                                        Cọc: {formatVND(o.advanceAmount)}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600">
                                    {formatVND(o.remainingDebt)}
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                        o.paymentStatus === 'Đã thanh toán đủ'
                                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                          : o.paymentStatus === 'Thanh toán một phần'
                                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                                      }`}
                                    >
                                      {o.paymentStatus || (o.remainingDebt > 0 ? 'Chưa thanh toán' : 'Đã thanh toán đủ')}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    {o.inputStatus !== 'Đã hủy' && o.remainingDebt > 0 && onOpenPaymentModal && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenPaymentModal(detailCustomer, [o], o)}
                                        className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-bold cursor-pointer"
                                      >
                                        Thu tiền
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                    <PaginationBar
                      compact
                      totalItems={custOrdersSlice.totalItems}
                      currentPage={custOrdersSlice.validPage}
                      pageSize={detailOrdersPageSize}
                      onPageChange={setDetailOrdersPage}
                      onPageSizeChange={(size) => {
                        setDetailOrdersPageSize(size);
                        setDetailOrdersPage(1);
                      }}
                      itemLabel="đơn hàng"
                    />
                  </div>
                  );
                })()}

                {/* TAB 3: Immutable Payment History Ledger */}
                {detailTab === 'payments' && (() => {
                  const detailPaymentsSlice = paginateItems(
                    filteredPayments,
                    detailPaymentsPage,
                    detailPaymentsPageSize
                  );
                  return (
                  <div className="space-y-3.5">
                    {/* Filter Strip */}
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                          <input
                            type="text"
                            value={payOrderSearch}
                            onChange={(e) => setPayOrderSearch(e.target.value)}
                            placeholder="Tìm mã đơn, ghi chú, người thu..."
                            className="pl-8 pr-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          <input
                            type="date"
                            value={payFromDate}
                            onChange={(e) => setPayFromDate(e.target.value)}
                            className="px-2 py-1 border border-slate-300 rounded-lg text-xs font-mono"
                          />
                          <span className="text-slate-400">→</span>
                          <input
                            type="date"
                            value={payToDate}
                            onChange={(e) => setPayToDate(e.target.value)}
                            className="px-2 py-1 border border-slate-300 rounded-lg text-xs font-mono"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
                        <span>
                          Tiền mặt: <strong className="text-emerald-700">{formatVND(totalCashPaid)}</strong>
                        </span>
                        <span>•</span>
                        <span>
                          Chuyển khoản: <strong className="text-blue-700">{formatVND(totalBankPaid)}</strong>
                        </span>
                      </div>
                    </div>

                    {/* Transactions Table */}
                    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                            <tr>
                              <th className="py-2.5 px-3">Ngày giờ nhận tiền</th>
                              <th className="py-2.5 px-3">Mã đơn</th>
                              <th className="py-2.5 px-3 text-right">Tổng đơn</th>
                              <th className="py-2.5 px-3 text-right">Số tiền thanh toán</th>
                              <th className="py-2.5 px-3 text-right">Nợ còn lại sau TT</th>
                              <th className="py-2.5 px-3 text-center">Hình thức</th>
                              <th className="py-2.5 px-3">Người xác nhận</th>
                              <th className="py-2.5 px-3">Ghi chú</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {detailPaymentsSlice.pagedItems.length === 0 ? (
                              <tr>
                                <td colSpan={8} className="py-10 text-center text-slate-400 italic">
                                  Chưa có giao dịch thanh toán nào khớp điều kiện lọc.
                                </td>
                              </tr>
                            ) : (
                              detailPaymentsSlice.pagedItems.map((tx) => (
                                <tr key={tx.id} className={`hover:bg-slate-50 ${tx.isReversed ? 'opacity-60 bg-slate-50/80' : ''}`}>
                                  <td className="py-2.5 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                                    {formatDateTimeVN(tx.paidAt)}
                                    {tx.isReversed && (
                                      <span className="ml-1.5 px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 text-[9px] font-bold">
                                        ĐÃ HỦY
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono font-bold text-blue-700">
                                    #{tx.orderId}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                                    {tx.orderTotalSnapshot !== undefined ? formatVND(tx.orderTotalSnapshot) : '—'}
                                  </td>
                                  <td className={`py-2.5 px-3 text-right font-mono font-bold ${
                                    tx.amount < 0 ? 'text-rose-600' : tx.isReversed ? 'line-through text-slate-400' : 'text-emerald-700'
                                  }`}>
                                    {tx.amount >= 0 ? `+${formatVND(tx.amount)}` : formatVND(tx.amount)}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono font-semibold text-rose-600">
                                    {tx.remainingDebtAfter !== undefined ? formatVND(tx.remainingDebtAfter) : '—'}
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                        tx.method === 'Tiền mặt'
                                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                          : 'bg-blue-50 text-blue-700 border border-blue-200'
                                      }`}
                                    >
                                      {tx.method}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-slate-700">
                                    {tx.confirmedBy}
                                    <span className="text-[10px] text-slate-400 ml-1">({tx.role})</span>
                                  </td>
                                  <td className="py-2.5 px-3 text-slate-600 max-w-xs truncate">
                                    {tx.note || '—'}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                      <PaginationBar
                        compact
                        totalItems={detailPaymentsSlice.totalItems}
                        currentPage={detailPaymentsSlice.validPage}
                        pageSize={detailPaymentsPageSize}
                        onPageChange={setDetailPaymentsPage}
                        onPageSizeChange={(size) => {
                          setDetailPaymentsPageSize(size);
                          setDetailPaymentsPage(1);
                        }}
                        itemLabel="giao dịch"
                      />
                    </div>
                  </div>
                  );
                })()}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal: Add / Edit Custom Product to Customer (with Image Upload, Size Table, Specs) */}
      {productCustomerTarget && (
        <div className="fixed inset-0 z-60 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden my-4">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-emerald-50/70">
              <div className="flex items-center gap-2">
                <Shirt className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  {editingProductKey ? 'Chỉnh sửa mẫu sản phẩm' : 'Thêm mẫu sản phẩm riêng'}: {productCustomerTarget.name}
                </h3>
              </div>
              <button
                onClick={() => setProductCustomerTarget(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProductToCustomer} className="p-5 space-y-3 text-xs max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Mã định danh mẫu</label>
                  <input
                    type="text"
                    value={newProdData.productCode || ''}
                    onChange={(e) => setNewProdData({ ...newProdData, productCode: e.target.value.toUpperCase() })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono font-bold text-blue-700"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tên mẫu sản phẩm *</label>
                  <input
                    type="text"
                    required
                    placeholder="VD: Áo polo cá sấu, Quần jogger..."
                    value={newProdData.name || ''}
                    onChange={(e) => setNewProdData({ ...newProdData, name: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-medium"
                  />
                </div>
              </div>

              {/* Multi-image Upload & Preview */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-slate-700">Hình ảnh mẫu (tối đa 6 ảnh, tự nén nhẹ)</label>
                  <label className="px-2.5 py-1 bg-white border border-slate-300 hover:bg-blue-50 text-blue-700 rounded-lg font-semibold flex items-center gap-1 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isCompressingImage ? 'Đang nén ảnh...' : 'Tải ảnh mẫu'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleProductImagesUpload}
                      className="hidden"
                    />
                  </label>
                </div>
                {(newProdData.images && newProdData.images.length > 0) ? (
                  <div className="flex flex-wrap gap-2">
                    {newProdData.images.map((img, i) => (
                      <div key={i} className="relative group">
                        <img
                          src={img}
                          alt=""
                          onClick={() => setZoomedImage({ src: img, title: newProdData.name || 'Mẫu' })}
                          className={`w-16 h-16 rounded-lg object-cover border-2 cursor-zoom-in ${
                            newProdData.imageUrl === img ? 'border-emerald-500' : 'border-slate-200'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const nextImgs = (newProdData.images || []).filter((_, idx) => idx !== i);
                            setNewProdData({
                              ...newProdData,
                              images: nextImgs,
                              imageUrl: newProdData.imageUrl === img ? (nextImgs[0] || '') : newProdData.imageUrl,
                            });
                          }}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center cursor-pointer"
                        >
                          ×
                        </button>
                        {newProdData.imageUrl !== img && (
                          <button
                            type="button"
                            onClick={() => setNewProdData({ ...newProdData, imageUrl: img })}
                            className="block text-[9px] text-blue-700 font-semibold mt-0.5 hover:underline cursor-pointer"
                          >
                            Đặt ảnh chính
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400 italic">Chưa có hình ảnh nào. Bấm "Tải ảnh mẫu" để đính kèm.</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Loại sản phẩm</label>
                  <select
                    value={newProdData.category || 'Áo'}
                    onChange={(e) => setNewProdData({ ...newProdData, category: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    <option value="Áo">Áo</option>
                    <option value="Quần">Quần</option>
                    <option value="Đầm/Váy">Đầm/Váy</option>
                    <option value="Đồng phục">Đồng phục</option>
                    <option value="Áo khoác">Áo khoác</option>
                    <option value="Sét bộ">Sét bộ</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Chất liệu</label>
                  <input
                    type="text"
                    value={newProdData.material || 'KATE'}
                    onChange={(e) => setNewProdData({ ...newProdData, material: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Đơn giá chuẩn (₫) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step={1000}
                    value={newProdData.unitPrice || 0}
                    onChange={(e) => setNewProdData({ ...newProdData, unitPrice: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Giá Sỉ (tùy chọn)</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={newProdData.wholesalePrice || 0}
                    onChange={(e) => setNewProdData({ ...newProdData, wholesalePrice: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Giá Lẻ (tùy chọn)</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={newProdData.retailPrice || 0}
                    onChange={(e) => setNewProdData({ ...newProdData, retailPrice: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Màu sắc mặc định</label>
                  <input
                    type="text"
                    value={newProdData.defaultColor || ''}
                    onChange={(e) => setNewProdData({ ...newProdData, defaultColor: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Dải Size mặc định</label>
                  <input
                    type="text"
                    value={newProdData.defaultSize || ''}
                    onChange={(e) => setNewProdData({ ...newProdData, defaultSize: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Bảng tỷ lệ size / Thông số đo</label>
                <input
                  type="text"
                  placeholder="VD: S(10) - M(20) - L(20) - XL(10) | Dài áo 68-72cm"
                  value={newProdData.sizeTable || ''}
                  onChange={(e) => setNewProdData({ ...newProdData, sizeTable: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Thông số kỹ thuật may & ghi chú</label>
                <textarea
                  rows={2}
                  placeholder="VD: Cổ dệt bo 2 sọc, may 2 kim móc xích vai, đóng nút đồng..."
                  value={newProdData.specs || ''}
                  onChange={(e) => setNewProdData({ ...newProdData, specs: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setProductCustomerTarget(null)}
                  className="px-3.5 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-emerald-600 text-white font-semibold rounded hover:bg-emerald-700 shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{editingProductKey ? 'Cập nhật mẫu' : 'Lưu mẫu sản phẩm'}</span>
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
                className="p-1 rounded text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-3 text-xs max-h-[82vh] overflow-y-auto">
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
                    placeholder="VD: May mặc An Phú, Chị Lan..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Phân loại</label>
                  <select
                    value={formData.customerType || 'Khách Sỉ'}
                    onChange={(e) => setFormData({ ...formData, customerType: e.target.value as 'Khách Sỉ' | 'Khách Lẻ' })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white font-semibold"
                  >
                    <option value="Khách Sỉ">Khách Sỉ</option>
                    <option value="Khách Lẻ">Khách Lẻ</option>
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Tên công ty (Xuất VAT)</label>
                  <input
                    type="text"
                    value={formData.companyName || ''}
                    onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                    placeholder="Công ty TNHH..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Mã số thuế (MST)</label>
                  <input
                    type="text"
                    value={formData.taxCode || ''}
                    onChange={(e) => setFormData({ ...formData, taxCode: e.target.value })}
                    placeholder="031xxxxxxx"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs font-mono"
                  />
                </div>
              </div>

              {formData.customerType !== 'Khách Lẻ' && (
                <div className="grid grid-cols-2 gap-3 p-2.5 bg-blue-50/70 rounded-lg border border-blue-200">
                  <div>
                    <label className="block text-[11px] font-semibold text-blue-900 mb-1">Số ngày công nợ (Sỉ)</label>
                    <input
                      type="number"
                      min={0}
                      value={formData.paymentTermDays ?? 7}
                      onChange={(e) => setFormData({ ...formData, paymentTermDays: Number(e.target.value) })}
                      className="w-full px-2.5 py-1.5 border border-blue-200 rounded bg-white text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-blue-900 mb-1">Hạn mức nợ (VNĐ)</label>
                    <input
                      type="number"
                      min={0}
                      step={1000000}
                      value={formData.creditLimit ?? 0}
                      onChange={(e) => setFormData({ ...formData, creditLimit: Number(e.target.value) })}
                      className="w-full px-2.5 py-1.5 border border-blue-200 rounded bg-white text-xs font-mono"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Địa chỉ giao hàng / Xuất HĐ</label>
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
                  className="px-3.5 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-blue-600 text-white font-medium rounded hover:bg-blue-700 cursor-pointer"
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
              {((statsByCustomerId[customerToDelete.id]?.orderCount) || 0) > 0 && (
                <span className="block mt-1 text-rose-600 font-medium">
                  ⚠️ Khách hàng này đang có {statsByCustomerId[customerToDelete.id]?.orderCount} đơn hàng trong hệ thống.
                </span>
              )}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCustomerToDelete(null)}
                className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs transition-colors cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-lg text-xs shadow-xs transition-colors cursor-pointer"
              >
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Statement of Accounts (Bảng Đối Soát Công Nợ) Modal */}
      {statementCustomer && (() => {
        const custOrders = orders.filter((o) => orderBelongsToCustomer(o, statementCustomer) && o.inputStatus !== 'Đã hủy');
        const totalQty = custOrders.reduce((sum, o) => sum + (o.orderQty || 0), 0);
        const totalDelivered = custOrders.reduce((sum, o) => sum + (o.deliveredQty || 0), 0);
        const totalVal = custOrders.reduce((sum, o) => sum + (o.totalWithVat || 0), 0);
        const totalPaid = custOrders.reduce((sum, o) => sum + Number(o.paidAmount ?? o.deposit ?? 0), 0);
        const totalDebt = custOrders.reduce((sum, o) => sum + (o.remainingDebt || 0), 0);

        const generateZaloSOA = () => {
          const dateToday = new Date().toLocaleDateString('vi-VN');
          const lines = custOrders
            .map((o, idx) => {
              const qtyStr = `${formatNumber(o.deliveredQty)}/${formatNumber(o.orderQty)} cái`;
              const fabricTag = o.fabricSource === 'Vải Khách' ? '[Vải Khách]' : '[Vải Xưởng]';
              return `${idx + 1}. #${o.id} - ${o.productName} ${fabricTag} (Giao: ${qtyStr}) -> Phải thu giao: ${formatVND(
                o.totalWithVat
              )} | Đã thu: ${formatVND(o.paidAmount ?? o.deposit)} | Nợ: ${formatVND(o.remainingDebt)}`;
            })
            .join('\n');

          return `📊 BẢNG ĐỐI SOÁT CÔNG NỢ - ${WORKSHOP_INFO.name.toUpperCase()}
Khách hàng (${statementCustomer.customerType || 'Khách Sỉ'}): ${statementCustomer.name} (${statementCustomer.id})
Ngày lập đối soát: ${dateToday}
------------------------------------------
DANH SÁCH CHI TIẾT (${custOrders.length} đơn):
${lines}
------------------------------------------
👉 TỔNG GIÁ TRỊ ĐƠN: ${formatVND(totalVal)}
👉 ĐÃ THANH TOÁN THỰC TẾ: -${formatVND(totalPaid)}
👉 CÔNG NỢ CÒN LẠI CẦN THANH TOÁN: ${formatVND(totalDebt)}

THÔNG TIN TÀI KHOẢN BÊN XƯỞNG:
- Chủ TK: ${WORKSHOP_INFO.accHolder}
- STK: ${WORKSHOP_INFO.accNo}
- Ngân hàng: ${WORKSHOP_INFO.bankName}
- Hotline: ${WORKSHOP_INFO.phone}
- Cú pháp: DOI SOAT ${statementCustomer.id}`;
        };

        const handleCopyZaloSOA = async () => {
          try {
            await navigator.clipboard.writeText(generateZaloSOA());
            setCopiedStatement(true);
            setTimeout(() => setCopiedStatement(false), 3000);
          } catch {}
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
              <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
                <div>
                  <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
                    <Wallet className="w-5 h-5 text-amber-400" />
                    <span>Bảng Đối Soát Công Nợ — {statementCustomer.name}</span>
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    {statementCustomer.customerType || 'Khách Sỉ'} | SĐT: {statementCustomer.phone || '—'} | Mã KH: {statementCustomer.id}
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

              <div ref={statementPrintRef} className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs font-sans bg-white">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center font-mono">
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                    <span className="text-[10px] text-slate-400 block font-sans uppercase">SL Giao/Đặt</span>
                    <strong className="text-sm font-bold text-slate-900">{formatNumber(totalDelivered)}/{formatNumber(totalQty)}</strong>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                    <span className="text-[10px] text-slate-400 block font-sans uppercase">Tổng tiền (+VAT)</span>
                    <strong className="text-sm font-bold text-blue-700">{formatVND(totalVal)}</strong>
                  </div>
                  <div className="bg-emerald-50 p-2.5 rounded-xl border border-emerald-200">
                    <span className="text-[10px] text-emerald-700 block font-sans uppercase">Đã thanh toán</span>
                    <strong className="text-sm font-bold text-emerald-700">{formatVND(totalPaid)}</strong>
                  </div>
                  <div className="bg-amber-50 p-2.5 rounded-xl border border-amber-300">
                    <span className="text-[10px] text-amber-800 block font-sans font-bold uppercase">CÔNG NỢ CÒN LẠI</span>
                    <strong className="text-sm font-bold text-rose-600">{formatVND(totalDebt)}</strong>
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                      <tr>
                        <th className="py-2 px-2 text-center">STT</th>
                        <th className="py-2 px-2">Mã Đơn</th>
                        <th className="py-2 px-3">Sản Phẩm</th>
                        <th className="py-2 px-2 text-right">SL Giao/Đặt</th>
                        <th className="py-2 px-2 text-right">Tổng (+VAT)</th>
                        <th className="py-2 px-2 text-right">Đã Thu</th>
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
                            <td className="py-2 px-2 text-right font-mono font-semibold">
                              {formatNumber(o.deliveredQty)}/{formatNumber(o.orderQty)}
                            </td>
                            <td className="py-2 px-2 text-right font-mono font-bold text-slate-900">
                              {formatVND(o.totalWithVat)}
                            </td>
                            <td className="py-2 px-2 text-right font-mono font-semibold text-emerald-700">
                              {formatVND(o.paidAmount ?? o.deposit)}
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

              <div className="p-3 bg-slate-100 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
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

      {/* Image Zoom Lightbox */}
      {zoomedImage && (
        <div
          onClick={() => setZoomedImage(null)}
          className="fixed inset-0 z-70 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 cursor-zoom-out"
        >
          <div className="max-w-2xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between text-xs">
              <span className="font-bold truncate">{zoomedImage.title}</span>
              <button
                type="button"
                onClick={() => setZoomedImage(null)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-100 flex items-center justify-center">
              <img src={zoomedImage.src} alt={zoomedImage.title} className="max-h-[75vh] object-contain rounded-lg" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
