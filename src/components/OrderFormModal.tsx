import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Calendar,
  Sparkles,
  Shirt,
  Building2,
  Plus,
  CheckCircle2,
  Package,
  Layers,
  ArrowRight,
  Info,
  Coins,
  Clock,
  Receipt,
  FileText,
  Check,
  RotateCcw,
  Tag,
  DollarSign,
  AlertCircle,
  RefreshCw,
  FileSpreadsheet,
} from 'lucide-react';
import { Order, Customer, CustomerProduct, ProductionStage } from '../types/order';
import {
  calculateDeadlineExcludingSundays,
  formatVND,
  parseAdjustedUnitPrice,
  formatWithCommas,
  parseNumberWithCommas,
  numberToVietnameseWords,
  recalculateOrder,
  getOrderProductionStage,
} from '../utils/orderCalculations';
import {
  getCustomerProducts,
  getAllFactoryProducts,
  extractCustomersFromOrders,
  getSheetDistinctMetadata,
} from '../utils/customerProductUtils';

interface OrderFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (order: Order) => Promise<void>;
  orderToEdit?: Order | null;
  existingOrdersCount: number;
  customers: Customer[];
  orders: Order[];
  onSaveCustomerProduct?: (customerId: string, product: CustomerProduct) => Promise<void>;
  onSyncFromSheet?: (silent?: boolean) => Promise<Order[] | null>;
  initialCustomerCode?: string;
  initialProductName?: string;
}

export const OrderFormModal: React.FC<OrderFormModalProps> = ({
  isOpen,
  onClose,
  onSave,
  orderToEdit,
  existingOrdersCount,
  customers = [],
  orders = [],
  onSaveCustomerProduct,
  onSyncFromSheet,
  initialCustomerCode,
  initialProductName,
}) => {
  const isEditing = Boolean(orderToEdit);
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);

  // Merge customers from Customer Directory + all distinct Customers present in Google Sheet orders
  const effectiveCustomers = useMemo(() => {
    return extractCustomersFromOrders(orders, customers);
  }, [orders, customers]);

  // All distinct products & metadata across the Google Sheet
  const allSheetProducts = useMemo(() => {
    return getAllFactoryProducts(orders);
  }, [orders]);

  const sheetMeta = useMemo(() => {
    return getSheetDistinctMetadata(orders);
  }, [orders]);

  // Customer Mode: 'existing' | 'new'
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing');
  const [saveProductToCustomer, setSaveProductToCustomer] = useState(false);
  const [selectedProductFeedback, setSelectedProductFeedback] = useState<string | null>(null);

  // Inline add custom product to customer
  const [showAddProductInline, setShowAddProductInline] = useState(false);
  const [inlineProd, setInlineProd] = useState<{
    name: string;
    category: string;
    material: string;
    unitPrice: number;
    defaultColor: string;
    defaultSize: string;
  }>({
    name: '',
    category: 'Áo',
    material: 'KATE',
    unitPrice: 150000,
    defaultColor: 'Đen',
    defaultSize: '1,2',
  });
  const [isSavingInlineProd, setIsSavingInlineProd] = useState(false);

  // Dynamic computation of existing and upcoming batches
  const { availableBatches, latestBatch, quickBatches } = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      if (o.vatBatch && o.vatBatch.trim()) {
        set.add(o.vatBatch.trim());
      }
    });

    let maxNum = 7;
    set.forEach((b) => {
      const match = b.match(/\d+/);
      if (match) {
        const num = parseInt(match[0], 10);
        if (!isNaN(num) && num > maxNum) maxNum = num;
      }
    });

    // Provide options up to max + 5
    for (let i = 1; i <= Math.max(maxNum + 4, 12); i++) {
      set.add(`Đợt ${i}`);
    }

    const sorted = Array.from(set).sort((a, b) => {
      const numA = parseInt(a.replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(b.replace(/\D/g, ''), 10) || 0;
      return numA - numB;
    });

    // Pick top recent and upcoming for quick pills
    const quick: string[] = [];
    for (let i = Math.max(1, maxNum - 2); i <= maxNum + 3; i++) {
      quick.push(`Đợt ${i}`);
    }

    return {
      availableBatches: sorted,
      latestBatch: `Đợt ${maxNum}`,
      quickBatches: quick,
    };
  }, [orders]);

  // Compute highest numeric ID in order list to avoid ID collisions
  const nextOrderId = useMemo(() => {
    let maxNum = 0;
    orders.forEach((o) => {
      const num = parseInt(String(o.id || '').replace(/\D/g, ''), 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
    });
    return `DN${maxNum + 1}`;
  }, [orders]);

  // Form State
  const [formData, setFormData] = useState<Partial<Order>>({
    id: nextOrderId,
    customerCode: customers[0]?.id || '',
    customerName: customers[0]?.name || '',
    orderDate: new Date().toISOString().slice(0, 10),
    startDate: new Date().toISOString().slice(0, 10),
    durationDays: 14,
    deadline: '',
    isConfirmed: false,
    productName: '',
    vatBatch: 'Đợt 1',
    material: 'JEAN',
    category: 'Quần',
    color: 'Đen',
    size: '1,2',
    orderQty: 100,
    deliveredQty: 0,
    unitPrice: 160000,
    newPrice: '',
    vatRate: 0.08,
    notes: '',
    inputStatus: 'Đang SX',
    autoStatus: 'Đang SX',
    deposit: 0,
    remainingDebt: 0,
    vatInvoiceStatus: 'Chờ xuất gộp',
  });

  // Dedicated formatted text state for inputs with comma separators
  const [unitPriceText, setUnitPriceText] = useState<string>('160,000');
  const [depositText, setDepositText] = useState<string>('0');
  const [inlinePriceText, setInlinePriceText] = useState<string>('150,000');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Find currently selected customer object from effectiveCustomers (Google Sheet + Directory)
  const currentCustomer = useMemo(() => {
    if (customerMode === 'new') return undefined;
    return (
      effectiveCustomers.find(
        (c) =>
          c.id === formData.customerCode ||
          c.name.trim().toLowerCase() === (formData.customerName || '').trim().toLowerCase()
      ) || effectiveCustomers[0]
    );
  }, [effectiveCustomers, formData.customerCode, formData.customerName, customerMode]);

  // Derived customer-specific products
  const customerProducts = useMemo(() => {
    return getCustomerProducts(currentCustomer, orders);
  }, [currentCustomer, orders]);

  // Pull latest orders/customers/products from Google Sheet
  const handlePullLatestFromSheet = async (silent = false) => {
    if (!onSyncFromSheet || isSyncingSheet) return;
    setIsSyncingSheet(true);
    try {
      const freshOrders = await onSyncFromSheet(silent);
      if (freshOrders && freshOrders.length > 0 && !orderToEdit) {
        const freshCusts = extractCustomersFromOrders(freshOrders, customers);
        let maxNum = 0;
        freshOrders.forEach((o) => {
          const num = parseInt(String(o.id || '').replace(/\D/g, ''), 10);
          if (!isNaN(num) && num > maxNum) maxNum = num;
        });
        const freshNextId = `DN${maxNum + 1}`;
        const defaultCust =
          freshCusts.find((c) => c.id === initialCustomerCode) || freshCusts[0];
        const custProds = getCustomerProducts(defaultCust, freshOrders);
        const topProd = initialProductName
          ? custProds.find((p) => p.name === initialProductName)
          : custProds[0] || getAllFactoryProducts(freshOrders)[0];

        setFormData((prev) => ({
          ...prev,
          id: freshNextId,
          customerCode: prev.customerCode || defaultCust?.id || '',
          customerName: prev.customerName || defaultCust?.name || '',
          customerType: prev.customerType || defaultCust?.customerType || 'Khách Sỉ',
          productName: prev.productName || topProd?.name || '',
          material: prev.productName ? prev.material : (topProd?.material || 'KATE'),
          category: prev.productName ? prev.category : (topProd?.category || 'Áo'),
          color: prev.productName ? prev.color : (topProd?.defaultColor || 'Đen'),
          size: prev.productName ? prev.size : (topProd?.defaultSize || 'S, M, L'),
          unitPrice: prev.productName ? prev.unitPrice : (topProd?.unitPrice || 160000),
        }));
        if (topProd?.unitPrice) {
          setUnitPriceText(formatWithCommas(topProd.unitPrice));
        }
        if (!silent) {
          setSelectedProductFeedback(
            `✓ Đã lấy dữ liệu mới nhất từ Google Sheet: ${freshOrders.length} đơn hàng, ${freshCusts.length} khách hàng!`
          );
          setTimeout(() => setSelectedProductFeedback(null), 4000);
        }
      }
    } catch (err) {
      console.warn('Auto sync from sheet in OrderFormModal notice:', err);
    } finally {
      setIsSyncingSheet(false);
    }
  };

  // Reset or populate initial data when modal opens
  useEffect(() => {
    if (!isOpen) return;

    if (orderToEdit) {
      setFormData({
        ...orderToEdit,
        productionStage: orderToEdit.productionStage || getOrderProductionStage(orderToEdit),
      });
      setUnitPriceText(formatWithCommas(orderToEdit.unitPrice || 0));
      setDepositText(formatWithCommas(orderToEdit.deposit || 0));

      const matchesExisting = effectiveCustomers.some(
        (c) => c.id === orderToEdit.customerCode || c.name === orderToEdit.customerName
      );
      setCustomerMode(matchesExisting ? 'existing' : 'new');
      setSaveProductToCustomer(false);
    } else {
      const today = new Date().toISOString().slice(0, 10);
      const dl = calculateDeadlineExcludingSundays(today, 14);

      // Default customer: initialCustomerCode or first customer from Google Sheet / Directory
      const defaultCust =
        effectiveCustomers.find((c) => c.id === initialCustomerCode) || effectiveCustomers[0];

      const custCode = defaultCust?.id || '';
      const custName = defaultCust?.name || '';
      const custType = defaultCust?.customerType || 'Khách Sỉ';

      // Default product for this customer (or first product from Google Sheet)
      const custProds = getCustomerProducts(defaultCust, orders);
      const matchedProd = initialProductName
        ? custProds.find((p) => p.name === initialProductName)
        : custProds[0] || allSheetProducts[0];

      const initialPrice = matchedProd?.unitPrice || 160000;
      setUnitPriceText(formatWithCommas(initialPrice));
      setDepositText('0');

      setCustomerMode(effectiveCustomers.length > 0 ? 'existing' : 'new');
      setSaveProductToCustomer(false);

      setFormData({
        id: nextOrderId,
        customerCode: custCode || 'KH01',
        customerName: custName,
        customerType: custType,
        orderDate: today,
        startDate: today,
        durationDays: 14,
        deadline: dl,
        isConfirmed: false,
        productName: matchedProd?.name || '',
        vatBatch: latestBatch || 'Đợt 1',
        material: matchedProd?.material || 'KATE',
        category: matchedProd?.category || 'Áo',
        color: matchedProd?.defaultColor || 'Trắng, Xanh nhạt',
        size: matchedProd?.defaultSize || 'S, M, L',
        orderQty: 100,
        deliveredQty: 0,
        unitPrice: initialPrice,
        newPrice: matchedProd?.newPrice || '',
        vatRate: 0.08,
        notes: '',
        inputStatus: 'Đang SX',
        autoStatus: 'Đang SX',
        productionStage: 'Chưa cọc',
        deposit: 0,
        remainingDebt: 0,
        vatInvoiceStatus: 'Chờ xuất gộp',
      });
    }
    setSelectedProductFeedback(null);
  }, [orderToEdit, isOpen, initialCustomerCode, initialProductName]);

  // Handle changing customer from dropdown
  const handleSelectCustomer = (customer: Customer) => {
    const custProds = getCustomerProducts(customer, orders);
    const topProd = custProds[0];
    const type = customer.customerType || (customer.name.toLowerCase().includes('khách lẻ') ? 'Khách Lẻ' : 'Khách Sỉ');

    if (topProd) {
      setUnitPriceText(formatWithCommas(topProd.unitPrice));
      setFormData((prev) => ({
        ...prev,
        customerCode: customer.id,
        customerName: customer.name,
        customerType: type,
        productName: topProd.name,
        material: topProd.material,
        category: topProd.category,
        unitPrice: topProd.unitPrice,
        newPrice: topProd.newPrice || '',
        color: topProd.defaultColor || 'Đen',
        size: topProd.defaultSize || '1,2',
      }));
      setSelectedProductFeedback(
        `✓ Đã liên kết "${customer.name}" (${type}) và tải ${custProds.length} sản phẩm riêng!`
      );
    } else {
      setUnitPriceText(formatWithCommas(150000));
      setFormData((prev) => ({
        ...prev,
        customerCode: customer.id,
        customerName: customer.name,
        customerType: type,
        productName: '',
        material: 'KATE',
        category: 'Áo',
        unitPrice: 150000,
        newPrice: '',
        color: 'Đen',
        size: '1,2',
      }));
      setSelectedProductFeedback(
        `✓ Đã chọn "${customer.name}" (${type}). Khách hàng này chưa có sản phẩm mẫu, bạn có thể nhập tên sản phẩm hoặc bấm "+ Thêm sản phẩm mẫu"!`
      );
    }
    setTimeout(() => setSelectedProductFeedback(null), 3500);
  };

  // Handle unit price change with comma formatting
  const handleUnitPriceInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value;
    const numericStr = rawValue.replace(/[^\d]/g, '');
    const num = numericStr ? parseInt(numericStr, 10) : 0;
    setUnitPriceText(formatWithCommas(numericStr));
    setFormData((prev) => ({ ...prev, unitPrice: num }));
  };

  const setUnitPriceQuick = (price: number) => {
    setUnitPriceText(formatWithCommas(price));
    setFormData((prev) => ({ ...prev, unitPrice: price }));
  };

  // Handle deposit change with comma formatting
  const handleDepositInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value;
    const numericStr = rawValue.replace(/[^\d]/g, '');
    const num = numericStr ? parseInt(numericStr, 10) : 0;
    setDepositText(formatWithCommas(numericStr));
    setFormData((prev) => ({ ...prev, deposit: num }));
  };

  const setDepositQuick = (amount: number) => {
    setDepositText(formatWithCommas(amount));
    setFormData((prev) => ({ ...prev, deposit: amount }));
  };

  const [formError, setFormError] = useState<string | null>(null);

  // Handle saving an inline customer product directly inside OrderFormModal
  const handleSaveInlineProduct = async () => {
    if (!inlineProd.name.trim()) {
      setFormError('Vui lòng nhập tên sản phẩm!');
      return;
    }
    if (!currentCustomer || !onSaveCustomerProduct) {
      setFormError('Vui lòng chọn khách hàng có sẵn trước!');
      return;
    }
    setIsSavingInlineProd(true);
    setFormError(null);
    try {
      const newProductObj: CustomerProduct = {
        name: inlineProd.name.trim(),
        category: inlineProd.category,
        material: inlineProd.material,
        unitPrice: Number(inlineProd.unitPrice) || 0,
        defaultColor: inlineProd.defaultColor,
        defaultSize: inlineProd.defaultSize,
      };
      await onSaveCustomerProduct(currentCustomer.id, newProductObj);

      // Auto-apply to current order
      setUnitPriceText(formatWithCommas(newProductObj.unitPrice));
      setFormData((prev) => ({
        ...prev,
        productName: newProductObj.name,
        category: newProductObj.category,
        material: newProductObj.material,
        unitPrice: newProductObj.unitPrice,
        newPrice: '',
        color: newProductObj.defaultColor || 'Đen',
        size: newProductObj.defaultSize || '1,2',
      }));

      setShowAddProductInline(false);
      setInlineProd({
        name: '',
        category: 'Áo',
        material: 'KATE',
        unitPrice: 150000,
        defaultColor: 'Đen',
        defaultSize: '1,2',
      });
      setInlinePriceText('150,000');
      setSelectedProductFeedback(`✓ Đã thêm "${newProductObj.name}" vào danh mục riêng của ${currentCustomer.name}!`);
      setTimeout(() => setSelectedProductFeedback(null), 3500);
    } catch (err) {
      console.error(err);
      setFormError('Không thể lưu sản phẩm mẫu cho khách. Vui lòng thử lại.');
    } finally {
      setIsSavingInlineProd(false);
    }
  };

  // Handle clicking a customer-specific product
  const handlePickProduct = (prod: CustomerProduct) => {
    setUnitPriceText(formatWithCommas(prod.unitPrice));
    setFormData((prev) => ({
      ...prev,
      productName: prod.name,
      category: prod.category,
      material: prod.material,
      unitPrice: prod.unitPrice,
      newPrice: prod.newPrice || '',
      color: prod.defaultColor || prev.color || 'Đen',
      size: prod.defaultSize || prev.size || '1,2',
    }));
    setSelectedProductFeedback(
      `✓ Đã chọn "${prod.name}": Đơn giá ${formatVND(prod.unitPrice)} | ${prod.category} (${prod.material})`
    );
    setTimeout(() => setSelectedProductFeedback(null), 3500);
  };

  // Dynamic automatic calculation of deadline and totals using recalculateOrder
  const autoCalculations = useMemo(() => {
    const q = Number(formData.orderQty) || 0;
    const del = Number(formData.deliveredQty) || 0;
    const price = Number(formData.unitPrice) || 0;
    const rate = Number(formData.vatRate) ?? 0.08;
    const est = q * price;
    const act = del > 0 ? del * price : 0;
    const vat = act > 0 ? Math.round(act * rate) : 0;
    const tot = act > 0 ? act + vat : 0;

    const calc = recalculateOrder({
      ...formData,
      estimatedTotal: est,
      actualTotal: act,
      vatAmount: vat,
      totalWithVat: tot,
    });

    return {
      estimatedTotal: calc.estimatedTotal || est,
      actualTotal: calc.actualTotal || act,
      vatAmount: calc.vatAmount || vat,
      totalWithVat: calc.totalWithVat || tot,
      deadline: calc.deadline || '',
      remainingDebt: calc.remainingDebt || 0,
      autoStatus: calc.autoStatus || 'Đang SX',
      deadlineWarning: calc.deadlineWarning || 'Đúng hạn',
    };
  }, [
    formData.orderQty,
    formData.deliveredQty,
    formData.unitPrice,
    formData.newPrice,
    formData.vatRate,
    formData.startDate,
    formData.durationDays,
    formData.deadline,
    formData.deposit,
    formData.inputStatus,
    formData.notes,
    formData.remainingDebt,
  ]);

  // Helper date formatted with Vietnamese weekday (Hooks must be called unconditionally)
  const formattedDeadlineVN = useMemo(() => {
    if (!autoCalculations.deadline) return 'Chưa xác định';
    try {
      const d = new Date(autoCalculations.deadline);
      const dayNames = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
      const dayName = dayNames[d.getDay()] || '';
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      return `${dayName}, ${day}/${month}/${year}`;
    } catch {
      return autoCalculations.deadline;
    }
  }, [autoCalculations.deadline]);

  const [keepOpenForNextItem, setKeepOpenForNextItem] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const q = Number(formData.orderQty);
    if (!formData.id || !formData.productName || isNaN(q) || q <= 0 || !formData.unitPrice) {
      setFormError('Vui lòng điền đầy đủ thông tin: Mã đơn, Tên sản phẩm, Số lượng đặt (phải > 0) và Đơn giá!');
      return;
    }

    setIsSubmitting(true);
    try {
      const orderDate = formData.orderDate || new Date().toISOString().slice(0, 10);
      const parsedDate = new Date(orderDate);
      const year = isNaN(parsedDate.getFullYear()) ? 2026 : parsedDate.getFullYear();
      const month = isNaN(parsedDate.getMonth()) ? 10 : parsedDate.getMonth() + 1;

      // Ensure batch has a value, defaults to latest batch if empty
      const finalVatBatch = (formData.vatBatch || '').trim() || latestBatch || 'Đợt 1';

      const draftOrder: Partial<Order> = {
        id: formData.id.trim(),
        customerCode: (formData.customerCode || effectiveCustomers[0]?.id || 'KH01').trim(),
        customerName: (formData.customerName || effectiveCustomers[0]?.name || '').trim(),
        customerType: formData.customerType || 'Khách Sỉ',
        orderDate,
        startDate: formData.startDate || orderDate,
        durationDays: Number(formData.durationDays) || 14,
        deadline: autoCalculations.deadline,
        isConfirmed: Boolean(formData.isConfirmed),
        productName: formData.productName.trim(),
        vatBatch: finalVatBatch,
        material: formData.material || 'KATE',
        category: formData.category || 'Áo',
        color: formData.color || 'Đen',
        size: formData.size || 'S, M, L',
        orderQty: q,
        deliveredQty: Number(formData.deliveredQty) || 0,
        unitPrice: Number(formData.unitPrice) || 0,
        newPrice: formData.newPrice || '',
        vatRate: Number(formData.vatRate) ?? 0.08,
        notes: formData.notes || '',
        inputStatus: (formData.inputStatus as Order['inputStatus']) || 'Đang SX',
        deposit: Number(formData.deposit) || 0,
        remainingDebt: formData.remainingDebt,
        year,
        month,
        vatInvoiceStatus: (formData.vatInvoiceStatus as Order['vatInvoiceStatus']) || 'Chờ xuất gộp',
      };

      const finalOrder = recalculateOrder(draftOrder) as Order;

      await onSave(finalOrder);

      // If user chose to save this product to customer profile
      if (saveProductToCustomer && currentCustomer && onSaveCustomerProduct) {
        await onSaveCustomerProduct(currentCustomer.id, {
          name: finalOrder.productName,
          category: finalOrder.category,
          material: finalOrder.material,
          unitPrice: finalOrder.unitPrice,
          newPrice: finalOrder.newPrice,
          defaultColor: finalOrder.color,
          defaultSize: finalOrder.size,
        });
      }

      if (keepOpenForNextItem && !isEditing) {
        const currentNum = parseInt(finalOrder.id.replace(/\D/g, ''), 10) || 0;
        const nextIdStr = `DN${currentNum + 1}`;

        setSelectedProductFeedback(
          `✓ Đã lưu đơn #${finalOrder.id} (${finalOrder.productName}) thành công! Đã mở sẵn mã #${nextIdStr} cho mẫu tiếp theo.`
        );
        setTimeout(() => setSelectedProductFeedback(null), 5000);

        setFormData((prev) => ({
          ...prev,
          id: nextIdStr,
          productName: '',
          orderQty: 100,
          deliveredQty: 0,
          deposit: 0,
          newPrice: '',
          notes: '',
        }));
        setDepositText('0');
      } else {
        onClose();
      }
    } catch (err) {
      console.error(err);
      setFormError('Có lỗi xảy ra khi lưu đơn hàng. Vui lòng kiểm tra lại kết nối mạng.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200/80 w-full max-w-4xl overflow-hidden my-4 sm:my-6 max-h-[94vh] flex flex-col animate-in fade-in zoom-in-95 duration-150">
        
        {/* MODAL HEADER */}
        <div className="px-6 py-4.5 border-b border-slate-200 bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-900 text-white flex items-center justify-between shrink-0 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 backdrop-blur-md border border-white/20 flex items-center justify-center text-blue-300 shadow-inner">
              <Package className="w-5 h-5 text-blue-200" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-white tracking-tight">
                  {isEditing ? `Cập nhật đơn hàng #${formData.id}` : 'Thêm đơn hàng may mặc mới'}
                </h3>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-blue-500/30 text-blue-200 border border-blue-400/30">
                  Thời Trang Thiên Ân
                </span>
              </div>
              <p className="text-xs text-blue-200/80 mt-0.5">
                Đã đồng bộ {effectiveCustomers.length} khách hàng & {allSheetProducts.length} mẫu sản phẩm từ Google Sheet
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onSyncFromSheet && (
              <button
                type="button"
                onClick={() => handlePullLatestFromSheet(false)}
                disabled={isSyncingSheet}
                className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                title="Tải danh sách khách hàng, mẫu sản phẩm và mã đơn mới nhất từ Google Sheet"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSheet ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">
                  {isSyncingSheet ? 'Đang lấy từ GG Sheet...' : 'Lấy dữ liệu từ GG Sheet'}
                </span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="Đóng cửa sổ (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* MODAL BODY FORM */}
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-6 text-xs overflow-y-auto flex-1 bg-slate-50/50">
          
          {/* ======================================================== */}
          {/* SECTION 1: CUSTOMER SELECTION & PARTNER INFO             */}
          {/* ======================================================== */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                  1
                </div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Đối Tác Khách Hàng & Mã Đơn (Từ Google Sheet)
                  </h4>
                  <p className="text-[11px] text-slate-500">Chọn khách hàng đồng bộ từ Google Sheet hoặc tạo khách mới</p>
                </div>
              </div>

              {/* Customer Mode Tabs */}
              <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/70 text-[11px]">
                <button
                  type="button"
                  onClick={() => setCustomerMode('existing')}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                    customerMode === 'existing'
                      ? 'bg-white text-blue-700 shadow-xs font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 inline mr-1 text-blue-600" />
                  Khách hàng trên GG Sheet ({effectiveCustomers.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomerMode('new');
                    let maxNum = 0;
                    effectiveCustomers.forEach((c) => {
                      const num = parseInt(String(c.id || '').replace(/\D/g, ''), 10);
                      if (!isNaN(num) && num > maxNum) maxNum = num;
                    });
                    const nextCode = `KH${String(maxNum + 1).padStart(2, '0')}`;
                    setFormData((prev) => ({
                      ...prev,
                      customerCode: nextCode,
                      customerName: '',
                      customerType: 'Khách Sỉ',
                    }));
                  }}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                    customerMode === 'new'
                      ? 'bg-white text-blue-700 shadow-xs font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 inline mr-1 text-emerald-600" />
                  + Khách hàng mới
                </button>
              </div>
            </div>

            {customerMode === 'existing' ? (
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                    Chọn khách hàng đối tác (Đồng bộ từ GG Sheet):
                  </label>
                  <select
                    value={currentCustomer?.id || formData.customerCode || ''}
                    onChange={(e) => {
                      const cust = effectiveCustomers.find((c) => c.id === e.target.value);
                      if (cust) handleSelectCustomer(cust);
                    }}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs transition-all"
                  >
                    {effectiveCustomers.map((c) => {
                      const prodCount = getCustomerProducts(c, orders).length;
                      return (
                        <option key={c.id} value={c.id}>
                          {c.id} — {c.name} ({prodCount} mẫu trên Sheet) {c.phone ? `• SĐT: ${c.phone}` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                    Loại khách
                  </label>
                  <select
                    value={formData.customerType || 'Khách Sỉ'}
                    onChange={(e) => setFormData({ ...formData, customerType: e.target.value as 'Khách Sỉ' | 'Khách Lẻ' })}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                  >
                    <option value="Khách Sỉ">Khách sỉ</option>
                    <option value="Khách Lẻ">Khách lẻ</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                    Mã đơn hàng *
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      value={formData.id || ''}
                      onChange={(e) => setFormData({ ...formData, id: e.target.value })}
                      placeholder="VD: DN7"
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs font-bold text-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                    />
                    <span className="absolute right-3 top-2.5 text-[10px] font-semibold text-slate-400 uppercase">
                      ID
                    </span>
                  </div>
                </div>

                {/* Prominent Confirmation Checkbox Banner in Section 1 */}
                <div className="md:col-span-3 p-3 bg-blue-50/80 border-2 border-blue-200 rounded-xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      id="isConfirmedModalBanner"
                      checked={Boolean(formData.isConfirmed)}
                      onChange={(e) => setFormData({ ...formData, isConfirmed: e.target.checked })}
                      className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500 cursor-pointer shadow-2xs"
                    />
                    <label htmlFor="isConfirmedModalBanner" className="cursor-pointer">
                      <span className="text-xs font-bold text-slate-900 block">
                        Chốt đơn hàng này (✓) {formData.isConfirmed ? '— ĐÃ CHỐT ĐƠN' : '— BẤM VÀO ĐÂY ĐỂ CHỐT ĐƠN'}
                      </span>
                      <span className="text-[10px] text-slate-500 block">
                        Xác nhận khách hàng đã chốt mẫu & đồng ý sản xuất
                      </span>
                    </label>
                  </div>

                  <span
                    className={`px-3 py-1 rounded-full text-xs font-bold font-mono transition-all ${
                      formData.isConfirmed
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {formData.isConfirmed ? '✓ Đã chốt' : 'Chưa chốt'}
                  </span>
                </div>

                {/* Selected customer card preview */}
                {currentCustomer && (
                  <div className="md:col-span-3 bg-gradient-to-r from-blue-50/70 via-indigo-50/40 to-slate-50 border border-blue-200/70 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-[11px]">
                    <div className="flex flex-wrap items-center gap-4 text-slate-700">
                      <span className="font-bold text-blue-900 flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-blue-600" />
                        {currentCustomer.name} ({currentCustomer.id})
                      </span>
                      {currentCustomer.phone && (
                        <span>
                          SĐT: <strong className="font-mono text-slate-900">{currentCustomer.phone}</strong>
                        </span>
                      )}
                      {currentCustomer.contactPerson && (
                        <span>Liên hệ: <strong className="text-slate-900">{currentCustomer.contactPerson}</strong></span>
                      )}
                      {currentCustomer.address && (
                        <span className="text-slate-500 truncate max-w-xs">{currentCustomer.address}</span>
                      )}
                    </div>
                    <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 border border-blue-200 flex items-center gap-1 shrink-0">
                      <Shirt className="w-3 h-3 text-blue-600" />
                      {customerProducts.length} sản phẩm mẫu riêng
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                    Mã KH mới *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.customerCode || ''}
                    onChange={(e) => setFormData({ ...formData, customerCode: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl font-mono text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                    Tên khách hàng mới *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="VD: Xưởng May Hải Yến, Cty Thời Trang ABC..."
                    value={formData.customerName || ''}
                    onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                    Mã đơn hàng *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.id || ''}
                    onChange={(e) => setFormData({ ...formData, id: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl font-mono text-xs font-bold text-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              </div>
            )}
          </div>

          {/* ======================================================== */}
          {/* SECTION 2: PRODUCT SPECIFICATION & CATALOG               */}
          {/* ======================================================== */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                  2
                </div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Sản Phẩm May Mặc & Quy Cách
                  </h4>
                  <p className="text-[11px] text-slate-500">Tự động chọn từ mẫu đã đặt hoặc nhập mẫu mới</p>
                </div>
              </div>

              {currentCustomer && onSaveCustomerProduct && (
                <button
                  type="button"
                  onClick={() => setShowAddProductInline(!showAddProductInline)}
                  className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-[11px] font-bold flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-600" />
                  <span>+ Đăng ký mẫu mới cho khách này</span>
                </button>
              )}
            </div>

            {/* Inline add custom product to customer */}
            {showAddProductInline && currentCustomer && (
              <div className="bg-gradient-to-r from-emerald-50/60 to-teal-50/40 border border-emerald-300 rounded-2xl p-4 space-y-3 shadow-xs">
                <div className="flex items-center justify-between border-b border-emerald-200/80 pb-2">
                  <h5 className="font-bold text-emerald-950 text-xs flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    Thêm sản phẩm mẫu riêng cho đối tác: <strong className="text-emerald-800">{currentCustomer.name}</strong>
                  </h5>
                  <button
                    type="button"
                    onClick={() => setShowAddProductInline(false)}
                    className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-white/80"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tên sản phẩm *</label>
                    <input
                      type="text"
                      placeholder="VD: Quần short kaki túi hộp, Áo polo..."
                      value={inlineProd.name}
                      onChange={(e) => setInlineProd({ ...inlineProd, name: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Loại & Chất liệu</label>
                    <div className="flex gap-1.5">
                      <select
                        value={inlineProd.category}
                        onChange={(e) => setInlineProd({ ...inlineProd, category: e.target.value as 'Áo' | 'Quần' })}
                        className="px-2.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold"
                      >
                        <option value="Áo">Áo</option>
                        <option value="Quần">Quần</option>
                      </select>
                      <input
                        type="text"
                        placeholder="Vải (JEAN, KATE..)"
                        value={inlineProd.material}
                        onChange={(e) => setInlineProd({ ...inlineProd, material: e.target.value })}
                        className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs uppercase font-medium"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Đơn giá mặc định (VNĐ)</label>
                    <div className="relative">
                      <input
                        type="text"
                        value={inlinePriceText}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/\D/g, '');
                          const num = raw ? parseInt(raw, 10) : 0;
                          setInlinePriceText(formatWithCommas(raw));
                          setInlineProd({ ...inlineProd, unitPrice: num });
                        }}
                        className="w-full pl-3 pr-8 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-emerald-700"
                      />
                      <span className="absolute right-3 top-2 text-[11px] font-bold text-slate-400">₫</span>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAddProductInline(false)}
                    className="px-3 py-1.5 text-slate-600 hover:bg-white rounded-xl text-xs font-medium"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveInlineProduct}
                    disabled={isSavingInlineProd}
                    className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {isSavingInlineProd ? 'Đang lưu...' : 'Lưu vào danh mục'}
                  </button>
                </div>
              </div>
            )}

            {/* Quick Alert Feedback when selecting product */}
            {selectedProductFeedback && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-center gap-2 animate-in fade-in">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{selectedProductFeedback}</span>
              </div>
            )}

            {/* Quick Pills for Customer's Saved Products */}
            {customerProducts.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-600 font-bold uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    Sản phẩm của khách hàng "{currentCustomer?.name}" trên GG Sheet (Bấm để điền nhanh):
                  </span>
                  <span className="text-[10px] text-slate-400">{customerProducts.length} mẫu</span>
                </div>
                <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto p-1.5 bg-slate-50/80 rounded-xl border border-slate-200/70">
                  {customerProducts.map((p) => {
                    const isSelected = formData.productName === p.name;
                    return (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() => handlePickProduct(p)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all flex items-center gap-2 cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-600 text-white shadow-xs font-bold scale-[1.02]'
                            : 'bg-white text-slate-800 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300'
                        }`}
                      >
                        <span>{p.name}</span>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-mono ${isSelected ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-emerald-700 font-bold'}`}>
                          {formatWithCommas(p.unitPrice)} ₫
                        </span>
                        <span className={`text-[10px] opacity-75 ${isSelected ? 'text-emerald-100' : 'text-slate-500'}`}>
                          [{p.material} • {p.category}]
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quick Pills for ALL Products on Google Sheet across all customers */}
            {allSheetProducts.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-blue-700 font-bold uppercase tracking-wider flex items-center gap-1.5">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
                    Tất cả mẫu sản phẩm trên Google Sheet ({allSheetProducts.length} mẫu — bấm chọn để tự động lấy Vải, Màu, Size, Giá):
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-1.5 bg-blue-50/40 rounded-xl border border-blue-200/60">
                  {allSheetProducts.map((p) => {
                    const isSelected = formData.productName === p.name;
                    return (
                      <button
                        key={`all_${p.name}`}
                        type="button"
                        onClick={() => handlePickProduct(p)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                          isSelected
                            ? 'bg-blue-600 text-white shadow-2xs font-bold'
                            : 'bg-white text-slate-700 hover:bg-blue-50 border border-slate-200 hover:border-blue-300'
                        }`}
                      >
                        <span>{p.name}</span>
                        <span className={`text-[10px] px-1 py-0.5 rounded font-mono ${isSelected ? 'bg-blue-700 text-white' : 'bg-slate-100 text-blue-700 font-bold'}`}>
                          {formatWithCommas(p.unitPrice)}₫
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Product Specifications Form */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5 pt-1">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Tên sản phẩm may mặc * (Gõ hoặc chọn mẫu từ GG Sheet)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    required
                    list="product-name-suggestions"
                    value={formData.productName || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const matched = allSheetProducts.find(
                        (p) => p.name.trim().toLowerCase() === val.trim().toLowerCase()
                      );
                      if (matched) {
                        handlePickProduct(matched);
                      } else {
                        setFormData({ ...formData, productName: val });
                      }
                    }}
                    placeholder="VD: Áo sơ mi KATE dài tay, Quần tây 1 ly, Quần Jean ống suông..."
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                  />
                  <datalist id="product-name-suggestions">
                    {allSheetProducts.map((p) => (
                      <option key={p.name} value={p.name}>
                        {`${p.category} • Vải ${p.material} • Giá ${formatWithCommas(p.unitPrice)}₫`}
                      </option>
                    ))}
                    <option value="Áo sơ mi KATE dài tay" />
                    <option value="Quần tây 1 ly" />
                    <option value="Quần Jean ống suông" />
                    <option value="Đồng phục bảo hộ lao động" />
                    <option value="Đầm suông công sở" />
                    <option value="Áo sơ mi OXY FORD" />
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Loại hàng (Từ GG Sheet)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    list="category-options"
                    value={formData.category || 'Áo'}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    placeholder="VD: Áo, Quần, Đầm/Váy, Đồng phục..."
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                  <datalist id="category-options">
                    {sheetMeta.categories.map((cat) => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                </div>
                {/* Fast Category Select Pills */}
                <div className="flex flex-wrap items-center gap-1 mt-1.5">
                  {sheetMeta.categories.slice(0, 6).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setFormData({ ...formData, category: cat })}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                        formData.category === cat
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Loại vải (Từ GG Sheet)</label>
                <div className="relative">
                  <input
                    type="text"
                    list="material-options"
                    value={formData.material || 'KATE'}
                    onChange={(e) => setFormData({ ...formData, material: e.target.value.toUpperCase() })}
                    placeholder="JEAN, KATE..."
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                  <datalist id="material-options">
                    {sheetMeta.materials.map((mat) => (
                      <option key={mat} value={mat} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Fast Material Tags & Fabric Source Selector */}
              <div className="sm:col-span-2 md:col-span-4 flex flex-wrap items-center justify-between gap-2 text-[11px] bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-slate-500 font-bold mr-1">Vải trên Sheet:</span>
                  {sheetMeta.materials.map((mat) => (
                    <button
                      key={mat}
                      type="button"
                      onClick={() => setFormData({ ...formData, material: mat })}
                      className={`px-2 py-0.5 rounded-lg font-medium transition-colors cursor-pointer ${
                        formData.material === mat
                          ? 'bg-slate-800 text-white font-bold'
                          : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {mat}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-slate-500 font-bold">Nguồn vải:</span>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, fabricSource: 'Vải Khách', deposit: 0 })}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      formData.fabricSource === 'Vải Khách'
                        ? 'bg-amber-600 text-white shadow-2xs'
                        : 'bg-white text-slate-700 border border-slate-300 hover:bg-amber-50'
                    }`}
                  >
                    🧵 Vải Khách Cấp
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, fabricSource: 'Vải Xưởng' })}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      formData.fabricSource === 'Vải Xưởng'
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'bg-white text-slate-700 border border-slate-300 hover:bg-blue-50'
                    }`}
                  >
                    ✂️ Vải Xưởng Mua
                  </button>
                </div>
              </div>

              <div className="sm:col-span-1 md:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Màu sắc (Gợi ý từ GG Sheet)</label>
                <input
                  type="text"
                  list="color-options"
                  value={formData.color || ''}
                  onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                  placeholder="VD: Trắng, Xanh nhạt, Đen, Xám chuột..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
                <datalist id="color-options">
                  {sheetMeta.colors.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div className="sm:col-span-1 md:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Kích cỡ / Size (Gợi ý từ GG Sheet)</label>
                <input
                  type="text"
                  list="size-options"
                  value={formData.size || 'S, M, L'}
                  onChange={(e) => setFormData({ ...formData, size: e.target.value })}
                  placeholder="VD: S, M, L hoặc 28, 29, 30, 31..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
                <datalist id="size-options">
                  {sheetMeta.sizes.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>

              {/* Checkbox to save new product into customer catalog */}
              {currentCustomer && (
                <div className="sm:col-span-2 md:col-span-4 p-2.5 bg-emerald-50/50 border border-emerald-200/80 rounded-xl flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    id="saveToCustomerCatalog"
                    checked={saveProductToCustomer}
                    onChange={(e) => setSaveProductToCustomer(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
                  />
                  <label htmlFor="saveToCustomerCatalog" className="text-xs text-slate-700 cursor-pointer font-medium">
                    Lưu sản phẩm này vào <strong className="text-emerald-800">danh mục sản phẩm riêng của khách "{currentCustomer.name}"</strong> để tự động gợi ý cho các lần đặt sau
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* ======================================================== */}
          {/* SECTION 3: PRICING, QUANTITIES, VAT BATCH & FINANCIALS   */}
          {/* ======================================================== */}
          <div className="bg-white rounded-2xl border border-blue-200/80 shadow-xs p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                  3
                </div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Đơn Giá, Số Lượng & Đợt Xuất Gộp
                  </h4>
                  <p className="text-[11px] text-slate-500">Đơn giá có dấu phẩy hàng nghìn, đợt nhập tự do không giới hạn</p>
                </div>
              </div>

              <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                Tính toán số liệu chuẩn xác
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5">
              
              {/* UNIT PRICE WITH COMMA SEPARATOR (KEY USER REQUIREMENT) */}
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                    <Coins className="w-3.5 h-3.5 text-blue-600" />
                    Đơn giá cơ sở (VNĐ) *
                  </label>
                  <span className="text-[10px] text-blue-600 font-semibold bg-blue-50 px-2 py-0.5 rounded-md">
                    Có dấu phẩy theo hàng trăm, hàng nghìn
                  </span>
                </div>

                <div className="relative">
                  <input
                    type="text"
                    required
                    value={unitPriceText}
                    onChange={handleUnitPriceInputChange}
                    placeholder="VD: 160,000"
                    className="w-full pl-3.5 pr-12 py-2.5 bg-white border-2 border-blue-300 rounded-xl font-mono text-sm font-bold text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 shadow-2xs tracking-wide"
                  />
                  <div className="absolute right-3.5 top-2.5 flex items-center pointer-events-none">
                    <span className="text-xs font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">VNĐ</span>
                  </div>
                </div>

                {/* Spelled-out Vietnamese Words Preview */}
                <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-600 font-medium">
                  <span className="text-slate-400">Đọc thành chữ:</span>
                  <span className="font-semibold text-indigo-900 bg-indigo-50/80 px-2 py-0.5 rounded-md border border-indigo-100">
                    {numberToVietnameseWords(formData.unitPrice || 0)}
                  </span>
                </div>

                {/* Quick Price Buttons */}
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className="text-[10px] text-slate-400 font-semibold mr-0.5">Chọn nhanh:</span>
                  {[120000, 150000, 160000, 180000, 220000, 250000].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setUnitPriceQuick(p)}
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-mono font-semibold transition-all cursor-pointer ${
                        formData.unitPrice === p
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {formatWithCommas(p)}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setUnitPriceQuick((Number(formData.unitPrice) || 0) + 10000)}
                    className="px-2 py-0.5 rounded-lg text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 cursor-pointer"
                  >
                    +10k
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnitPriceQuick((Number(formData.unitPrice) || 0) + 50000)}
                    className="px-2 py-0.5 rounded-lg text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 cursor-pointer"
                  >
                    +50k
                  </button>
                </div>
              </div>

              {/* VAT BATCH INPUT (KEY USER REQUIREMENT: FREE INPUT, NO LIMIT TO BATCH 7) */}
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-indigo-600" />
                    Đợt xuất gộp VAT / Đợt sản xuất *
                  </label>
                  <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-md">
                    Nhập tự do (Đợt 8, 9, 10...)
                  </span>
                </div>

                <div className="relative">
                  <input
                    type="text"
                    required
                    list="vat-batch-datalist"
                    value={formData.vatBatch || ''}
                    onChange={(e) => setFormData({ ...formData, vatBatch: e.target.value })}
                    placeholder="VD: Đợt 8, Đợt 9, Đợt 12, Đợt bổ sung..."
                    className="w-full pl-3.5 pr-20 py-2.5 bg-white border-2 border-indigo-200 rounded-xl font-medium text-xs text-slate-900 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 shadow-2xs"
                  />
                  <datalist id="vat-batch-datalist">
                    {availableBatches.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                  <button
                    type="button"
                    onClick={() => {
                      const curNum = parseInt((formData.vatBatch || '').replace(/\D/g, ''), 10) || 7;
                      setFormData({ ...formData, vatBatch: `Đợt ${curNum + 1}` });
                    }}
                    className="absolute right-2 top-2 px-2 py-1 text-[10px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 transition-colors cursor-pointer"
                  >
                    + Đợt kế
                  </button>
                </div>

                {/* Batch Quick Selection Pills */}
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className="text-[10px] text-slate-400 font-semibold mr-0.5">Gợi ý nhanh:</span>
                  {quickBatches.map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setFormData({ ...formData, vatBatch: b })}
                      className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                        formData.vatBatch === b
                          ? 'bg-indigo-600 text-white shadow-2xs font-bold'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, vatBatch: `Đợt ${availableBatches.length + 1}` })}
                    className="px-2 py-0.5 rounded-lg text-[10px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 cursor-pointer"
                  >
                    + Tạo đợt mới
                  </button>
                </div>
              </div>

              {/* ORDER QUANTITY */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Số lượng đặt (Cái) *
                </label>
                <div className="relative">
                  <input
                    type="number"
                    required
                    min={1}
                    value={formData.orderQty || 0}
                    onChange={(e) => setFormData({ ...formData, orderQty: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl font-mono text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                  />
                  <div className="flex items-center gap-1 mt-1.5">
                    {[50, 100, 200].map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setFormData({ ...formData, orderQty: q })}
                        className="px-1.5 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded text-[10px] font-mono cursor-pointer"
                      >
                        {q}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, orderQty: (Number(formData.orderQty) || 0) + 50 })}
                      className="px-1.5 py-0.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded text-[10px] font-bold cursor-pointer"
                    >
                      +50
                    </button>
                  </div>
                </div>
              </div>

              {/* DELIVERED QUANTITY */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  SL giao thực tế (Cái)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    value={formData.deliveredQty || 0}
                    onChange={(e) => setFormData({ ...formData, deliveredQty: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl font-mono text-xs font-bold text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 shadow-2xs"
                  />
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, deliveredQty: Number(formData.orderQty) || 0 })}
                      className="px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded text-[10px] font-bold cursor-pointer"
                    >
                      Giao đủ (= {formData.orderQty || 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, deliveredQty: 0 })}
                      className="px-1.5 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-500 rounded text-[10px] cursor-pointer"
                    >
                      0
                    </button>
                  </div>
                </div>
              </div>

              {/* VAT RATE */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Thuế suất VAT
                </label>
                <select
                  value={String(formData.vatRate)}
                  onChange={(e) => setFormData({ ...formData, vatRate: parseFloat(e.target.value) })}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                >
                  <option value="0.08">8% (VAT Chuẩn xuất gộp)</option>
                  <option value="0.13">13% (VAT May Mặc Đợt 1)</option>
                  <option value="0">0% (Không áp dụng VAT)</option>
                </select>
                <span className="text-[10px] text-slate-400 block mt-1">
                  Tiền thuế: <strong className="font-mono text-slate-700">{formatVND(autoCalculations.vatAmount)}</strong>
                </span>
              </div>

              {/* DEPOSIT WITH COMMA SEPARATORS */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Tiền cọc đã nhận (VNĐ)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={depositText}
                    onChange={handleDepositInputChange}
                    placeholder="VD: 5,000,000"
                    className="w-full pl-3.5 pr-8 py-2.5 bg-white border border-slate-300 rounded-xl font-mono text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                  />
                  <span className="absolute right-3 top-2.5 text-xs font-bold text-slate-400">₫</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  <button
                    type="button"
                    onClick={() => setDepositQuick(0)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      formData.deposit === 0
                        ? 'bg-amber-600 text-white shadow-2xs'
                        : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200'
                    }`}
                    title="Khách không đặt cọc do vải khách tự cấp"
                  >
                    🧵 Cọc 0% (Vải khách)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDepositQuick(Math.round(autoCalculations.estimatedTotal * 0.3))}
                    className="px-2 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-[11px] font-semibold cursor-pointer"
                  >
                    Cọc 30%
                  </button>
                  <button
                    type="button"
                    onClick={() => setDepositQuick(Math.round(autoCalculations.estimatedTotal * 0.5))}
                    className="px-2 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-[11px] font-bold cursor-pointer"
                  >
                    Cọc 50%
                  </button>
                  <button
                    type="button"
                    onClick={() => setDepositQuick(Math.round(autoCalculations.estimatedTotal * 0.7))}
                    className="px-2 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-[11px] font-semibold cursor-pointer"
                  >
                    Cọc 70%
                  </button>
                </div>
              </div>

            </div>
          </div>

          {/* ======================================================== */}
          {/* SECTION 4: PRODUCTION SCHEDULE & DEADLINE                */}
          {/* ======================================================== */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                  4
                </div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Kế Hoạch & Tiến Độ Sản Xuất
                  </h4>
                  <p className="text-[11px] text-slate-500">Tự động tính ngày bàn giao loại trừ các ngày Chủ nhật</p>
                </div>
              </div>

              <div className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-3 py-1 rounded-xl flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <span>Hạn giao: <strong className="text-blue-900">{formattedDeadlineVN}</strong></span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Ngày đặt hàng</label>
                <input
                  type="date"
                  value={formData.orderDate || ''}
                  onChange={(e) => setFormData({ ...formData, orderDate: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Ngày bắt đầu SX</label>
                <input
                  type="date"
                  value={formData.startDate || ''}
                  onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Số ngày HT (trừ CN)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={formData.durationDays || 14}
                    onChange={(e) => setFormData({ ...formData, durationDays: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl font-mono text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                  />
                  <div className="flex gap-1 shrink-0">
                    {[7, 10, 14, 21].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setFormData({ ...formData, durationDays: d })}
                        className={`px-2 py-2 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                          formData.durationDays === d
                            ? 'bg-amber-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Hạn bàn giao (tính tự động)
                </label>
                <div className="px-3.5 py-2.5 bg-blue-50/60 border border-blue-200 rounded-xl font-mono font-bold text-blue-900 text-xs flex items-center justify-between shadow-2xs">
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    {autoCalculations.deadline || 'Chưa xác định'}
                  </span>
                  <span className="text-[10px] bg-blue-200/80 text-blue-900 font-bold px-1.5 py-0.5 rounded">
                    {formData.durationDays || 14} ngày
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* ======================================================== */}
          {/* SECTION 5: LIVE FINANCIAL SUMMARY INVOICE PREVIEW        */}
          {/* ======================================================== */}
          <div className="p-4 sm:p-5 bg-gradient-to-br from-slate-900 via-indigo-950 to-blue-950 text-white rounded-2xl shadow-md border border-slate-800 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-300 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-emerald-400" />
                Bảng Tổng Hợp Tài Chính Đơn Hàng (Thời Gian Thực)
              </span>
              <span className="text-[10px] font-mono text-blue-200/80 bg-white/10 px-2.5 py-0.5 rounded-full">
                {formData.orderQty || 0} sản phẩm × {formatWithCommas(formData.unitPrice || 0)} ₫
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-1">
              <div className="bg-white/5 p-3 rounded-xl border border-white/10">
                <span className="text-[10px] text-slate-400 block uppercase font-semibold">Tạm tính:</span>
                <strong className="font-mono text-white font-bold block text-sm mt-0.5">
                  {formatVND(autoCalculations.estimatedTotal)}
                </strong>
                <span className="text-[9px] text-slate-400">SL đặt × Đơn giá</span>
              </div>

              <div className="bg-white/5 p-3 rounded-xl border border-white/10">
                <span className="text-[10px] text-emerald-300 block uppercase font-semibold">Doanh thu thực:</span>
                <strong className="font-mono text-emerald-400 font-bold block text-sm mt-0.5">
                  {formatVND(autoCalculations.actualTotal)}
                </strong>
                <span className="text-[9px] text-emerald-300/70">{formData.deliveredQty || 0} cái đã giao</span>
              </div>

              <div className="bg-white/5 p-3 rounded-xl border border-white/10">
                <span className="text-[10px] text-slate-400 block uppercase font-semibold">Tiền thuế VAT:</span>
                <strong className="font-mono text-blue-200 font-bold block text-sm mt-0.5">
                  {formatVND(autoCalculations.vatAmount)}
                </strong>
                <span className="text-[9px] text-slate-400">Thuế suất {((formData.vatRate ?? 0.08) * 100).toFixed(0)}%</span>
              </div>

              <div className="bg-white/5 p-3 rounded-xl border border-white/10">
                <span className="text-[10px] text-cyan-300 block uppercase font-semibold">Tổng cộng (+VAT):</span>
                <strong className="font-mono text-cyan-300 font-bold block text-sm mt-0.5">
                  {formatVND(autoCalculations.totalWithVat)}
                </strong>
                <span className="text-[9px] text-cyan-200/70">Cả gốc lẫn thuế</span>
              </div>

              <div className="bg-white/5 p-3 rounded-xl border border-white/10">
                <span className="text-[10px] text-amber-300 block uppercase font-semibold">Tiền cọc nhận:</span>
                <strong className="font-mono text-amber-300 font-bold block text-sm mt-0.5">
                  {formatVND(formData.deposit || 0)}
                </strong>
                <span className="text-[9px] text-amber-200/70">Đã thanh toán</span>
              </div>

              <div className="bg-white/10 p-3 rounded-xl border border-emerald-400/30">
                <span className="text-[10px] text-rose-300 block uppercase font-semibold">Còn nợ phải thu:</span>
                <strong className="font-mono text-rose-300 font-bold block text-sm mt-0.5">
                  {formatVND(autoCalculations.remainingDebt)}
                </strong>
                <span className="text-[9px] text-rose-200/70">Tổng tiền - Cọc</span>
              </div>
            </div>
          </div>

          {/* ======================================================== */}
          {/* SECTION 6: STATUS & PRODUCTION NOTES                     */}
          {/* ======================================================== */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
                  5
                </div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Trạng Thái Đơn Hàng & Ghi Chú May Mặc
                  </h4>
                  <p className="text-[11px] text-slate-500">Tiến độ xưởng may, xuất hóa đơn và yêu cầu kỹ thuật</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Trạng thái sản xuất</label>
                <select
                  value={formData.inputStatus || 'Đang SX'}
                  onChange={(e) =>
                    setFormData({ ...formData, inputStatus: e.target.value as Order['inputStatus'] })
                  }
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                >
                  <option value="Đang SX">⚙️ Đang sản xuất</option>
                  <option value="Hoàn thành">✅ Hoàn thành xuất xưởng</option>
                  <option value="Đã hủy">❌ Hủy đơn hàng</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Công đoạn chuyền may</label>
                <select
                  value={formData.productionStage || 'Chưa cọc'}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      productionStage: e.target.value as ProductionStage,
                    })
                  }
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                >
                  <option value="Chưa cọc">⏳ 1. Chưa cọc</option>
                  <option value="Chưa may">✂️ 2. Chưa may</option>
                  <option value="Đang may">🧵 3. Đang may</option>
                  <option value="May xong">✨ 4. May xong</option>
                  <option value="Giao hàng">🚚 5. Giao hàng</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Trạng thái hóa đơn VAT</label>
                <select
                  value={formData.vatInvoiceStatus || 'Chờ xuất gộp'}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      vatInvoiceStatus: e.target.value as Order['vatInvoiceStatus'],
                    })
                  }
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                >
                  <option value="Chờ xuất gộp">⏳ Chờ xuất gộp theo đợt</option>
                  <option value="Đã xuất gộp">🧾 Đã xuất gộp VAT</option>
                  <option value="Chưa xuất">Chưa xuất hóa đơn</option>
                </select>
              </div>

              <div className="flex items-center pt-2 sm:pt-6">
                <label className="flex items-center gap-3 p-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer transition-colors w-full">
                  <input
                    type="checkbox"
                    checked={Boolean(formData.isConfirmed)}
                    onChange={(e) => setFormData({ ...formData, isConfirmed: e.target.checked })}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-800 block">Chốt đơn hàng (✓)</span>
                    <span className="text-[10px] text-slate-500">Khách đã xác nhận may</span>
                  </div>
                </label>
              </div>

              {/* Order Notes */}
              <div className="sm:col-span-3">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-700">
                    Ghi chú kỹ thuật may & giao nhận:
                  </label>
                  <div className="flex items-center gap-1.5">
                    {['Đã ứng vải', 'Giao làm 2 đợt', 'Đóng gói từng cái', 'In logo ngực'].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => {
                          const cur = formData.notes || '';
                          const next = cur ? `${cur}, ${chip}` : chip;
                          setFormData({ ...formData, notes: next });
                        }}
                        className="px-2 py-0.5 rounded text-[10px] bg-slate-100 hover:bg-slate-200 text-slate-600 font-medium cursor-pointer"
                      >
                        +{chip}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={formData.notes || ''}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Ghi chú quy cách đường may, cúc áo, bao bì, phụ thu, đóng gói, địa chỉ giao nhận..."
                  className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
                />
              </div>
            </div>
          </div>

          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-medium flex items-center justify-between gap-2 animate-in fade-in my-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                <span>{formError}</span>
              </div>
              <button type="button" onClick={() => setFormError(null)} className="text-rose-500 hover:text-rose-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* ======================================================== */}
          {/* MODAL FOOTER ACTIONS                                     */}
          {/* ======================================================== */}
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 sticky bottom-0 bg-white/95 backdrop-blur-md p-2 -mx-5 -mb-5 px-6 rounded-b-2xl shadow-lg">
            <span className="text-[11px] text-slate-500 flex items-center gap-1">
              <Info className="w-3.5 h-3.5 text-blue-500" />
              Đơn hàng sẽ được lưu vào hệ thống Thời Trang Thiên Ân & tự động đồng bộ
            </span>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-100 font-semibold text-xs transition-colors cursor-pointer"
              >
                Hủy bỏ
              </button>

              {!isEditing && (
                <button
                  type="submit"
                  onClick={() => setKeepOpenForNextItem(true)}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition-all shadow-md disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                  title="Lưu mẫu hiện tại và giữ nguyên thông tin khách sỉ để nhập tiếp mẫu khác"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isSubmitting ? 'Đang lưu...' : 'Lưu & Thêm Mẫu Tiếp'}</span>
                </button>
              )}

              <button
                type="submit"
                onClick={() => setKeepOpenForNextItem(false)}
                disabled={isSubmitting}
                className="px-6 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl font-bold text-xs transition-all shadow-md hover:shadow-lg disabled:opacity-50 flex items-center gap-2 cursor-pointer"
              >
                <Package className="w-4 h-4" />
                <span>
                  {isSubmitting ? 'Đang lưu...' : isEditing ? 'Lưu Cập Nhật Đơn Hàng' : 'Lưu & Hoàn Tất'}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
