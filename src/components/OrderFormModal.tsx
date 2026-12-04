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
  Info,
  Coins,
  Clock,
  Receipt,
  AlertCircle,
  RefreshCw,
  Image as ImageIcon,
  Upload,
  ZoomIn,
  Banknote,
  CreditCard,
  Copy,
} from 'lucide-react';
import {
  Order,
  Customer,
  CustomerProduct,
  ProductionStage,
  PaymentMethod,
  UserRole,
} from '../types/order';
import {
  calculateDeadlineExcludingSundays,
  formatVND,
  formatWithCommas,
  numberToVietnameseWords,
  recalculateOrder,
  getOrderProductionStage,
} from '../utils/orderCalculations';
import {
  getCustomerProducts,
  getAllFactoryProducts,
  extractCustomersFromOrders,
  getSheetDistinctMetadata,
  generateCustomerProductCode,
} from '../utils/customerProductUtils';
import { compressImageFile } from '../utils/imageCompress';

import { InitialOrderPaymentPayload, OrderDepositPendingError } from '../utils/orderSaveError';
export type { InitialOrderPaymentPayload } from '../utils/orderSaveError';

interface OrderFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (order: Order, initialPayment?: InitialOrderPaymentPayload) => Promise<void>;
  onRetryInitialPayment: (order: Order, payment: InitialOrderPaymentPayload) => Promise<void>;
  orderToEdit?: Order | null;
  operatorRole?: UserRole;
  existingOrdersCount: number;
  customers: Customer[];
  orders: Order[];
  onSaveCustomer?: (customer: Customer) => Promise<void>;
  onSaveCustomerProduct?: (customerId: string, product: CustomerProduct) => Promise<void>;
  onOpenPaymentModal?: (order: Order) => void;
  onSyncFromSheet?: (silent?: boolean) => Promise<Order[] | null>;
  initialCustomerCode?: string;
  initialProductName?: string;
}

function getLocalDatetimeNow(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

function addDaysISO(dateStr: string, days: number): string {
  const d = new Date(dateStr || new Date().toISOString().slice(0, 10));
  if (isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export const OrderFormModal: React.FC<OrderFormModalProps> = ({
  isOpen,
  onClose,
  onSave,
  onRetryInitialPayment,
  orderToEdit,
  operatorRole = 'ADMIN',
  customers = [],
  orders = [],
  onSaveCustomer,
  onSaveCustomerProduct,
  onOpenPaymentModal,
  onSyncFromSheet,
  initialCustomerCode,
  initialProductName,
}) => {
  const isEditing = Boolean(orderToEdit);
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);

  const effectiveCustomers = useMemo(() => {
    return extractCustomersFromOrders(orders, customers);
  }, [orders, customers]);

  const allFactoryTemplates = useMemo(() => {
    return getAllFactoryProducts(orders);
  }, [orders]);

  const sheetMeta = useMemo(() => {
    return getSheetDistinctMetadata(orders);
  }, [orders]);

  // Customer Mode: 'existing' | 'new'
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [newCustTaxCode, setNewCustTaxCode] = useState('');

  const [saveProductToCustomer, setSaveProductToCustomer] = useState(false);
  const [selectedProductFeedback, setSelectedProductFeedback] = useState<string | null>(null);
  const [showCopyFactoryTemplates, setShowCopyFactoryTemplates] = useState(false);
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);

  // Payment choice at order creation
  const [paymentChoice, setPaymentChoice] = useState<'unpaid' | 'partial' | 'full'>('unpaid');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Chuyển khoản');
  const [paymentPaidAt, setPaymentPaidAt] = useState<string>(getLocalDatetimeNow());
  const [paymentNoteInput, setPaymentNoteInput] = useState<string>('');

  // Inline add custom product to customer
  const [showAddProductInline, setShowAddProductInline] = useState(false);
  const [inlineProd, setInlineProd] = useState<{
    productCode: string;
    name: string;
    category: string;
    material: string;
    unitPrice: number;
    defaultColor: string;
    defaultSize: string;
    specs: string;
    imageUrl: string;
  }>({
    productCode: '',
    name: '',
    category: 'Áo',
    material: 'KATE',
    unitPrice: 150000,
    defaultColor: 'Đen',
    defaultSize: 'S, M, L',
    specs: '',
    imageUrl: '',
  });
  const [isSavingInlineProd, setIsSavingInlineProd] = useState(false);

  const { availableBatches, latestBatch, quickBatches } = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      if (o.vatBatch && o.vatBatch.trim()) set.add(o.vatBatch.trim());
    });
    let maxNum = 7;
    set.forEach((b) => {
      const m = b.match(/\d+/);
      if (m) {
        const num = parseInt(m[0], 10);
        if (!isNaN(num) && num > maxNum) maxNum = num;
      }
    });
    for (let i = 1; i <= Math.max(maxNum + 4, 12); i++) set.add(`Đợt ${i}`);
    const sorted = Array.from(set).sort((a, b) => {
      const numA = parseInt(a.replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(b.replace(/\D/g, ''), 10) || 0;
      return numA - numB;
    });
    const quick: string[] = [];
    for (let i = Math.max(1, maxNum - 2); i <= maxNum + 3; i++) quick.push(`Đợt ${i}`);
    return { availableBatches: sorted, latestBatch: `Đợt ${maxNum}`, quickBatches: quick };
  }, [orders]);

  const nextOrderId = useMemo(() => {
    let maxNum = 0;
    orders.forEach((o) => {
      const num = parseInt(String(o.id || '').replace(/\D/g, ''), 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
    });
    return `DN${maxNum + 1}`;
  }, [orders]);

  const [formData, setFormData] = useState<Partial<Order>>({
    id: nextOrderId,
    customerCode: customers[0]?.id || '',
    customerName: customers[0]?.name || '',
    customerType: 'Khách Sỉ',
    orderDate: new Date().toISOString().slice(0, 10),
    startDate: new Date().toISOString().slice(0, 10),
    durationDays: 14,
    deadline: '',
    dueDate: '',
    isConfirmed: false,
    productCode: '',
    productName: '',
    productImage: '',
    vatBatch: 'Đợt 1',
    material: 'KATE',
    category: 'Áo',
    color: 'Đen',
    size: 'S, M, L',
    orderQty: 100,
    deliveredQty: 0,
    unitPrice: 160000,
    newPrice: '',
    vatRate: 0.08,
    notes: '',
    inputStatus: 'Đang SX',
    autoStatus: 'Đang SX',
    deposit: 0,
    paidAmount: 0,
    remainingDebt: 0,
    vatInvoiceStatus: 'Chờ xuất gộp',
  });

  const [unitPriceText, setUnitPriceText] = useState<string>('160,000');
  const [depositText, setDepositText] = useState<string>('0');
  const [inlinePriceText, setInlinePriceText] = useState<string>('150,000');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingDeposit, setPendingDeposit] = useState<OrderDepositPendingError | null>(null);
  const [keepOpenForNextItem, setKeepOpenForNextItem] = useState(false);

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

  // STRICT customer-scoped products (never auto-mixed with other customers!)
  const customerProducts = useMemo(() => {
    return getCustomerProducts(currentCustomer, orders);
  }, [currentCustomer, orders]);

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
        const defaultCust = freshCusts.find((c) => c.id === initialCustomerCode) || freshCusts[0];
        const custProds = getCustomerProducts(defaultCust, freshOrders);
        const topProd = initialProductName
          ? custProds.find((p) => p.name === initialProductName)
          : custProds[0];

        setFormData((prev) => ({
          ...prev,
          id: freshNextId,
          customerCode: prev.customerCode || defaultCust?.id || '',
          customerName: prev.customerName || defaultCust?.name || '',
          customerType: prev.customerType || defaultCust?.customerType || 'Khách Sỉ',
          productCode: prev.productName ? prev.productCode : (topProd?.productCode || ''),
          productName: prev.productName || topProd?.name || '',
          productImage: prev.productName ? prev.productImage : (topProd?.imageUrl || ''),
          material: prev.productName ? prev.material : (topProd?.material || 'KATE'),
          category: prev.productName ? prev.category : (topProd?.category || 'Áo'),
          color: prev.productName ? prev.color : (topProd?.defaultColor || 'Đen'),
          size: prev.productName ? prev.size : (topProd?.defaultSize || 'S, M, L'),
          unitPrice: prev.productName ? prev.unitPrice : (topProd?.unitPrice || 160000),
        }));
        if (topProd?.unitPrice) setUnitPriceText(formatWithCommas(topProd.unitPrice));
        if (!silent) {
          setSelectedProductFeedback(`✓ Đã đồng bộ ${freshOrders.length} đơn & ${freshCusts.length} khách từ Google Sheet!`);
          setTimeout(() => setSelectedProductFeedback(null), 4000);
        }
      }
    } catch (err) {
      console.warn('Auto sync from sheet in OrderFormModal notice:', err);
    } finally {
      setIsSyncingSheet(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setPendingDeposit(null);
    setFormError(null);
    setShowCopyFactoryTemplates(false);
    setZoomedImageUrl(null);
    setPaymentPaidAt(getLocalDatetimeNow());
    setPaymentNoteInput('');

    if (orderToEdit) {
      const paidVal = Number(orderToEdit.paidAmount ?? orderToEdit.deposit ?? 0);
      setFormData({
        ...orderToEdit,
        paidAmount: paidVal,
        deposit: paidVal,
        productionStage: orderToEdit.productionStage || getOrderProductionStage(orderToEdit),
      });
      setUnitPriceText(formatWithCommas(orderToEdit.unitPrice || 0));
      setDepositText(formatWithCommas(paidVal));
      setPaymentMethod(orderToEdit.paymentMethod || 'Chuyển khoản');

      const matchesExisting = effectiveCustomers.some(
        (c) => c.id === orderToEdit.customerCode || c.name === orderToEdit.customerName
      );
      setCustomerMode(matchesExisting ? 'existing' : 'new');
      setSaveProductToCustomer(false);
    } else {
      const today = new Date().toISOString().slice(0, 10);
      const dl = calculateDeadlineExcludingSundays(today, 14);
      const defaultCust =
        effectiveCustomers.find((c) => c.id === initialCustomerCode) || effectiveCustomers[0];
      const custCode = defaultCust?.id || 'KH01';
      const custName = defaultCust?.name || '';
      const custType: 'Khách Sỉ' | 'Khách Lẻ' =
        defaultCust?.customerType === 'Khách Lẻ' ? 'Khách Lẻ' : 'Khách Sỉ';

      const custProds = getCustomerProducts(defaultCust, orders);
      const matchedProd = initialProductName
        ? custProds.find((p) => p.name === initialProductName)
        : custProds[0];

      const initialPrice =
        custType === 'Khách Lẻ'
          ? matchedProd?.retailPrice || matchedProd?.unitPrice || 160000
          : matchedProd?.wholesalePrice || matchedProd?.unitPrice || 160000;

      setUnitPriceText(formatWithCommas(initialPrice));
      setNewCustPhone('');
      setNewCustAddress('');
      setNewCustTaxCode('');
      setCustomerMode(effectiveCustomers.length > 0 ? 'existing' : 'new');
      setSaveProductToCustomer(false);

      // Branch workflow defaults: Khách Lẻ defaults immediate cash/full payment; Khách Sỉ defaults unpaid/credit!
      const defaultQty = custType === 'Khách Lẻ' ? 1 : 100;
      const defaultVatRate = custType === 'Khách Lẻ' ? 0 : 0.08;
      const est = defaultQty * initialPrice;
      const totalWithVatDefault = est + Math.round(est * defaultVatRate);

      if (custType === 'Khách Lẻ') {
        setPaymentChoice('full');
        setPaymentMethod('Tiền mặt');
        setDepositText(formatWithCommas(totalWithVatDefault));
      } else {
        setPaymentChoice('unpaid');
        setPaymentMethod('Chuyển khoản');
        setDepositText('0');
      }

      setFormData({
        id: nextOrderId,
        customerCode: custCode,
        customerName: custName,
        customerType: custType,
        orderDate: today,
        startDate: today,
        durationDays: custType === 'Khách Lẻ' ? 3 : 14,
        deadline: custType === 'Khách Lẻ' ? calculateDeadlineExcludingSundays(today, 3) : dl,
        dueDate: custType === 'Khách Sỉ' ? addDaysISO(today, defaultCust?.paymentTermDays || 15) : today,
        isConfirmed: custType === 'Khách Lẻ',
        productCode: matchedProd?.productCode || '',
        productName: matchedProd?.name || '',
        productImage: matchedProd?.imageUrl || matchedProd?.images?.[0] || '',
        vatBatch: latestBatch || 'Đợt 1',
        material: matchedProd?.material || 'KATE',
        category: matchedProd?.category || 'Áo',
        color: matchedProd?.defaultColor || 'Đen',
        size: matchedProd?.defaultSize || 'S, M, L',
        orderQty: defaultQty,
        deliveredQty: 0,
        unitPrice: initialPrice,
        newPrice: matchedProd?.newPrice || '',
        vatRate: defaultVatRate,
        notes: '',
        inputStatus: 'Đang SX',
        autoStatus: 'Đang SX',
        productionStage: custType === 'Khách Lẻ' ? 'Chưa may' : 'Chưa cọc',
        deposit: custType === 'Khách Lẻ' ? totalWithVatDefault : 0,
        paidAmount: custType === 'Khách Lẻ' ? totalWithVatDefault : 0,
        remainingDebt: custType === 'Khách Lẻ' ? 0 : totalWithVatDefault,
        vatInvoiceStatus: custType === 'Khách Lẻ' ? 'Chưa xuất' : 'Chờ xuất gộp',
      });
    }
    setSelectedProductFeedback(null);
  }, [orderToEdit, isOpen, initialCustomerCode, initialProductName]);

  const applyCustomerTypeWorkflow = (type: 'Khách Sỉ' | 'Khách Lẻ', cust?: Customer) => {
    if (isEditing) {
      setFormData((prev) => ({ ...prev, customerType: type }));
      return;
    }
    const today = formData.orderDate || new Date().toISOString().slice(0, 10);
    if (type === 'Khách Lẻ') {
      setPaymentChoice('full');
      setPaymentMethod('Tiền mặt');
      setFormData((prev) => {
        const q = prev.orderQty === 100 ? 1 : Number(prev.orderQty) || 1;
        const p = Number(prev.unitPrice) || 160000;
        const fullAmt = q * p;
        setDepositText(formatWithCommas(fullAmt));
        return {
          ...prev,
          customerType: 'Khách Lẻ',
          orderQty: q,
          vatRate: 0,
          durationDays: 3,
          dueDate: today,
          deposit: fullAmt,
          paidAmount: fullAmt,
          vatInvoiceStatus: 'Chưa xuất',
        };
      });
    } else {
      setPaymentChoice('unpaid');
      setPaymentMethod('Chuyển khoản');
      setDepositText('0');
      setFormData((prev) => ({
        ...prev,
        customerType: 'Khách Sỉ',
        orderQty: prev.orderQty === 1 ? 100 : prev.orderQty,
        vatRate: prev.vatRate === 0 ? 0.08 : prev.vatRate,
        durationDays: prev.durationDays === 3 ? 14 : prev.durationDays,
        dueDate: addDaysISO(today, cust?.paymentTermDays || 15),
        deposit: 0,
        paidAmount: 0,
        vatInvoiceStatus: 'Chờ xuất gộp',
      }));
    }
  };

  const handleSelectCustomer = (customer: Customer) => {
    const custProds = getCustomerProducts(customer, orders);
    const topProd = custProds[0];
    const type: 'Khách Sỉ' | 'Khách Lẻ' =
      customer.customerType === 'Khách Lẻ' ? 'Khách Lẻ' : 'Khách Sỉ';

    const priceForType = topProd
      ? (type === 'Khách Lẻ' ? topProd.retailPrice : topProd.wholesalePrice) || topProd.unitPrice
      : 150000;

    setUnitPriceText(formatWithCommas(priceForType));
    setFormData((prev) => ({
      ...prev,
      customerCode: customer.id,
      customerName: customer.name,
      customerType: type,
      productCode: topProd?.productCode || '',
      productName: topProd?.name || '',
      productImage: topProd?.imageUrl || topProd?.images?.[0] || '',
      material: topProd?.material || 'KATE',
      category: topProd?.category || 'Áo',
      unitPrice: priceForType,
      newPrice: topProd?.newPrice || '',
      color: topProd?.defaultColor || 'Đen',
      size: topProd?.defaultSize || 'S, M, L',
    }));

    applyCustomerTypeWorkflow(type, customer);

    setSelectedProductFeedback(
      topProd
        ? `✓ Đã chọn "${customer.name}" (${type}) — Hiển thị riêng ${custProds.length} mẫu của khách này.`
        : `✓ Đã chọn "${customer.name}" (${type}). Khách chưa có mẫu riêng, hãy đăng ký hoặc nhập mẫu mới.`
    );
    setTimeout(() => setSelectedProductFeedback(null), 3500);
  };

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

  const handleDepositInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value;
    const numericStr = rawValue.replace(/[^\d]/g, '');
    const num = numericStr ? parseInt(numericStr, 10) : 0;
    setDepositText(formatWithCommas(numericStr));
    setFormData((prev) => ({ ...prev, deposit: num, paidAmount: num }));
  };

  const handleInlineImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 720, 0.72);
      setInlineProd((prev) => ({ ...prev, imageUrl: compressed }));
    } catch {
      setFormError('Không thể xử lý ảnh sản phẩm. Vui lòng thử ảnh khác.');
    }
  };

  const handleOrderImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 720, 0.72);
      setFormData((prev) => ({ ...prev, productImage: compressed }));
    } catch {
      setFormError('Không thể xử lý ảnh sản phẩm.');
    }
  };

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
      const assignedCode =
        inlineProd.productCode.trim() ||
        generateCustomerProductCode(currentCustomer.id, customerProducts);

      const newProductObj: CustomerProduct = {
        productCode: assignedCode,
        customerId: currentCustomer.id,
        name: inlineProd.name.trim(),
        category: inlineProd.category,
        material: inlineProd.material,
        unitPrice: Number(inlineProd.unitPrice) || 0,
        defaultColor: inlineProd.defaultColor,
        defaultSize: inlineProd.defaultSize,
        specs: inlineProd.specs.trim() || undefined,
        imageUrl: inlineProd.imageUrl || undefined,
        images: inlineProd.imageUrl ? [inlineProd.imageUrl] : [],
      };
      await onSaveCustomerProduct(currentCustomer.id, newProductObj);

      setUnitPriceText(formatWithCommas(newProductObj.unitPrice));
      setFormData((prev) => ({
        ...prev,
        productCode: assignedCode,
        productName: newProductObj.name,
        productImage: newProductObj.imageUrl || '',
        category: newProductObj.category,
        material: newProductObj.material,
        unitPrice: newProductObj.unitPrice,
        newPrice: '',
        color: newProductObj.defaultColor || 'Đen',
        size: newProductObj.defaultSize || 'S, M, L',
      }));

      setShowAddProductInline(false);
      setInlineProd({
        productCode: '',
        name: '',
        category: 'Áo',
        material: 'KATE',
        unitPrice: 150000,
        defaultColor: 'Đen',
        defaultSize: 'S, M, L',
        specs: '',
        imageUrl: '',
      });
      setInlinePriceText('150,000');
      setSelectedProductFeedback(`✓ Đã lưu mẫu [${assignedCode}] "${newProductObj.name}" vào riêng khách ${currentCustomer.name}!`);
      setTimeout(() => setSelectedProductFeedback(null), 3500);
    } catch (err) {
      console.error(err);
      setFormError('Không thể lưu sản phẩm mẫu cho khách. Vui lòng thử lại.');
    } finally {
      setIsSavingInlineProd(false);
    }
  };

  const handlePickProduct = (prod: CustomerProduct, isFactoryCopy = false) => {
    const type = formData.customerType || 'Khách Sỉ';
    const price =
      (type === 'Khách Lẻ' ? prod.retailPrice : prod.wholesalePrice) || prod.unitPrice;
    const assignedCode =
      isFactoryCopy && currentCustomer
        ? generateCustomerProductCode(currentCustomer.id, customerProducts)
        : prod.productCode || '';

    setUnitPriceText(formatWithCommas(price));
    setFormData((prev) => ({
      ...prev,
      productCode: assignedCode,
      productName: prod.name,
      productImage: prod.imageUrl || prod.images?.[0] || '',
      category: prod.category,
      material: prod.material,
      unitPrice: price,
      newPrice: prod.newPrice || '',
      color: prod.defaultColor || prev.color || 'Đen',
      size: prod.defaultSize || prev.size || 'S, M, L',
    }));
    if (isFactoryCopy) {
      setSaveProductToCustomer(true);
    }
    setSelectedProductFeedback(
      `✓ Đã chọn mẫu ${assignedCode ? `[${assignedCode}] ` : ''}"${prod.name}": ${formatVND(price)} | ${prod.category} (${prod.material})`
    );
    setTimeout(() => setSelectedProductFeedback(null), 3500);
  };

  // Live financial preview
  const autoCalculations = useMemo(() => {
    const previewPaid = isEditing
      ? Number(formData.paidAmount ?? formData.deposit ?? 0)
      : paymentChoice === 'unpaid'
      ? 0
      : paymentChoice === 'full'
      ? undefined // calculated below after totalWithVat
      : Number(formData.deposit ?? 0);

    const preCalc = recalculateOrder({
      ...formData,
      paidAmount: previewPaid ?? 0,
      deposit: previewPaid ?? 0,
    });

    const contractTotalWithVat = preCalc.estimatedTotalWithVat ?? 0;
    const finalPaid =
      !isEditing && paymentChoice === 'full' ? contractTotalWithVat : (preCalc.paidAmount ?? 0);

    const calc = recalculateOrder({
      ...formData,
      paidAmount: finalPaid,
      deposit: finalPaid,
    });

    return {
      estimatedTotal: calc.estimatedTotal || 0,
      estimatedTotalWithVat: calc.estimatedTotalWithVat || 0,
      actualTotal: calc.actualTotal || 0,
      vatAmount: calc.vatAmount || 0,
      totalWithVat: calc.totalWithVat || 0,
      paidAmount: calc.paidAmount || 0,
      remainingDebt: calc.remainingDebt || 0,
      advanceAmount: calc.advanceAmount || 0,
      paymentStatus: calc.paymentStatus || 'Chưa thanh toán',
      deadline: calc.deadline || '',
    };
  }, [
    formData,
    isEditing,
    paymentChoice,
  ]);

  // Keep depositText synced when paymentChoice === 'full' on new order
  useEffect(() => {
    if (!isOpen || isEditing) return;
    if (paymentChoice === 'full') {
      setDepositText(formatWithCommas(autoCalculations.estimatedTotalWithVat));
    } else if (paymentChoice === 'unpaid') {
      setDepositText('0');
    }
  }, [paymentChoice, autoCalculations.estimatedTotalWithVat, isEditing, isOpen]);

  const formattedDeadlineVN = useMemo(() => {
    if (!autoCalculations.deadline) return 'Chưa xác định';
    try {
      const d = new Date(autoCalculations.deadline);
      const dayNames = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
      return `${dayNames[d.getDay()] || ''}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    } catch {
      return autoCalculations.deadline;
    }
  }, [autoCalculations.deadline]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || pendingDeposit) return;
    setFormError(null);

    const q = Number(formData.orderQty);
    if (!formData.id || !formData.productName || isNaN(q) || q <= 0 || !formData.unitPrice) {
      setFormError('Vui lòng điền đầy đủ: Mã đơn, Tên sản phẩm, Số lượng đặt (> 0) và Đơn giá!');
      return;
    }
    if (customerMode === 'new' && !formData.customerName?.trim()) {
      setFormError('Vui lòng nhập Tên khách hàng mới!');
      return;
    }

    setIsSubmitting(true);
    try {
      const orderDate = formData.orderDate || new Date().toISOString().slice(0, 10);
      const parsedDate = new Date(orderDate);
      const year = isNaN(parsedDate.getFullYear()) ? new Date().getFullYear() : parsedDate.getFullYear();
      const month = isNaN(parsedDate.getMonth()) ? new Date().getMonth() + 1 : parsedDate.getMonth() + 1;
      const finalVatBatch = (formData.vatBatch || '').trim() || latestBatch || 'Đợt 1';

      const cleanCustCode = (formData.customerCode || effectiveCustomers[0]?.id || 'KH01').trim();
      const cleanCustName = (formData.customerName || effectiveCustomers[0]?.name || '').trim();
      const cleanCustType: 'Khách Sỉ' | 'Khách Lẻ' =
        formData.customerType === 'Khách Lẻ' ? 'Khách Lẻ' : 'Khách Sỉ';

      // If creating a NEW customer, persist full customer record first
      if (customerMode === 'new' && onSaveCustomer) {
        await onSaveCustomer({
          id: cleanCustCode,
          name: cleanCustName,
          phone: newCustPhone.trim() || undefined,
          address: newCustAddress.trim() || undefined,
          taxCode: newCustTaxCode.trim() || undefined,
          customerType: cleanCustType,
          createdAt: new Date().toISOString(),
          customProducts: [],
        });
      }

      const paidOnCreate = isEditing
        ? Number(formData.paidAmount ?? formData.deposit ?? 0)
        : paymentChoice === 'unpaid'
        ? 0
        : paymentChoice === 'full'
        ? autoCalculations.estimatedTotalWithVat
        : Number(formData.deposit) || 0;

      const resolvedProductCode =
        formData.productCode?.trim() ||
        (currentCustomer ? generateCustomerProductCode(currentCustomer.id, customerProducts) : undefined);

      const persistedPaidOnEdit = Number(formData.paidAmount ?? formData.deposit ?? 0);

      const draftOrder: Partial<Order> = {
        id: formData.id.trim(),
        customerCode: cleanCustCode,
        customerName: cleanCustName,
        customerType: cleanCustType,
        orderDate,
        startDate: formData.startDate || orderDate,
        durationDays: Number(formData.durationDays) || 14,
        deadline: autoCalculations.deadline,
        dueDate: formData.dueDate || undefined,
        isConfirmed: Boolean(formData.isConfirmed),
        productCode: resolvedProductCode,
        productName: formData.productName.trim(),
        productImage: formData.productImage || undefined,
        items: Array.isArray(formData.items) && formData.items.length > 0 ? formData.items : undefined,
        vatBatch: finalVatBatch,
        vatInvoiceId: formData.vatInvoiceId,
        vatInvoiceNumber: formData.vatInvoiceNumber,
        material: formData.material || 'KATE',
        category: formData.category || 'Áo',
        color: formData.color || 'Đen',
        size: formData.size || 'S, M, L',
        orderQty: q,
        producedQty: formData.producedQty,
        defectQty: formData.defectQty,
        returnedQty: formData.returnedQty,
        productionNote: formData.productionNote,
        deliveredQty: Number(formData.deliveredQty) || 0,
        unitPrice: Number(formData.unitPrice) || 0,
        newPrice: formData.newPrice || '',
        vatRate: Number(formData.vatRate) ?? 0.08,
        notes: formData.notes || '',
        inputStatus: (formData.inputStatus as Order['inputStatus']) || 'Đang SX',
        productionStage:
          formData.productionStage ||
          (paidOnCreate === 0 && cleanCustType === 'Khách Sỉ' ? 'Chưa cọc' : 'Chưa may'),
        // CRITICAL: On new order creation with initialPayment, start at paidAmount = 0 so recordOrderPayment records it ONCE without 2x double-counting
        deposit: isEditing ? persistedPaidOnEdit : 0,
        paidAmount: isEditing ? persistedPaidOnEdit : 0,
        paymentMethod: isEditing ? formData.paymentMethod : undefined,
        lastPaidAt: isEditing ? formData.lastPaidAt : undefined,
        year,
        month,
        vatInvoiceStatus: (formData.vatInvoiceStatus as Order['vatInvoiceStatus']) || 'Chờ xuất gộp',
        fabricSource: formData.fabricSource,
      };

      const finalOrder = recalculateOrder(draftOrder) as Order;

      const initialPayment: InitialOrderPaymentPayload | undefined =
        !isEditing && paidOnCreate > 0
          ? {
              amount: paidOnCreate,
              method: paymentMethod,
              paidAt: paymentPaidAt ? new Date(paymentPaidAt).toISOString() : new Date().toISOString(),
              // A deterministic key makes a retry safe without suppressing a later, separate receipt.
              idempotencyKey: `ORDER-CREATE-${draftOrder.id}-${paidOnCreate}-${paymentPaidAt || 'now'}`,
              note:
                paymentNoteInput.trim() ||
                (paymentChoice === 'full' ? 'Thanh toán đủ khi tạo đơn' : 'Đặt cọc / thanh toán đợt 1 khi tạo đơn'),
            }
          : undefined;

      await onSave(finalOrder, initialPayment);

      // Persist product to customer catalog if requested or new product with image
      const targetCustId = customerMode === 'new' ? cleanCustCode : currentCustomer?.id;
      if ((saveProductToCustomer || customerMode === 'new') && targetCustId && onSaveCustomerProduct) {
        await onSaveCustomerProduct(targetCustId, {
          productCode: resolvedProductCode,
          customerId: targetCustId,
          name: finalOrder.productName,
          category: finalOrder.category,
          material: finalOrder.material,
          unitPrice: finalOrder.unitPrice,
          wholesalePrice: cleanCustType === 'Khách Sỉ' ? finalOrder.unitPrice : undefined,
          retailPrice: cleanCustType === 'Khách Lẻ' ? finalOrder.unitPrice : undefined,
          newPrice: finalOrder.newPrice,
          defaultColor: finalOrder.color,
          defaultSize: finalOrder.size,
          imageUrl: finalOrder.productImage,
          images: finalOrder.productImage ? [finalOrder.productImage] : [],
        });
      }

      if (keepOpenForNextItem && !isEditing) {
        const currentNum = parseInt(finalOrder.id.replace(/\D/g, ''), 10) || 0;
        const nextIdStr = `DN${currentNum + 1}`;
        setSelectedProductFeedback(
          `✓ Đã lưu đơn #${finalOrder.id} (${finalOrder.productName})! Đã mở sẵn mã #${nextIdStr}.`
        );
        setTimeout(() => setSelectedProductFeedback(null), 5000);

        setFormData((prev) => ({
          ...prev,
          id: nextIdStr,
          productCode: '',
          productName: '',
          productImage: '',
          deliveredQty: 0,
          deposit: 0,
          paidAmount: 0,
          newPrice: '',
          notes: '',
        }));
        setPaymentChoice(cleanCustType === 'Khách Lẻ' ? 'full' : 'unpaid');
        setDepositText('0');
      } else {
        onClose();
      }
    } catch (err) {
      console.error(err);
      if (err instanceof OrderDepositPendingError) setPendingDeposit(err);
      setFormError(err instanceof Error ? err.message : 'Có lỗi xảy ra khi lưu đơn hàng. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetryDeposit = async () => {
    if (!pendingDeposit || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onRetryInitialPayment(pendingDeposit.order, pendingDeposit.payment);
      setPendingDeposit(null);
      onClose();
    } catch (error) {
      setFormError('Đã lưu đơn #' + pendingDeposit.order.id + ', chưa xác nhận ghi nhận cọc. ' + (error instanceof Error ? error.message : 'Vui lòng thử lại.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200/80 w-full max-w-4xl overflow-hidden my-4 sm:my-6 max-h-[94vh] flex flex-col">
        {/* MODAL HEADER */}
        <div className="px-6 py-4 border-b border-slate-200 bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center text-blue-200">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-white tracking-tight">
                  {isEditing ? `Cập nhật đơn hàng #${formData.id}` : 'Tạo đơn hàng may mặc mới'}
                </h3>
                <span
                  className={`text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-md border ${
                    formData.customerType === 'Khách Lẻ'
                      ? 'bg-amber-500/25 text-amber-200 border-amber-400/40'
                      : 'bg-blue-500/25 text-blue-200 border-blue-400/40'
                  }`}
                >
                  {formData.customerType || 'Khách Sỉ'}
                </span>
              </div>
              <p className="text-xs text-blue-200/80 mt-0.5">
                Phân luồng nghiệp vụ Khách Sỉ / Khách Lẻ • Danh mục mẫu riêng từng khách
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
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSheet ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isSyncingSheet ? 'Đang lấy...' : 'Đồng bộ GG Sheet'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-white/70 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* BODY FORM */}
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5 text-xs overflow-y-auto flex-1 bg-slate-50/50">
          {/* SECTION 1: CUSTOMER */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold">1</div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Khách Hàng (Khách Sỉ / Khách Lẻ) & Mã Đơn
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Chọn đúng nhóm khách để tự động áp dụng quy trình thanh toán & công nợ phù hợp
                  </p>
                </div>
              </div>

              <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/70 text-[11px]">
                <button
                  type="button"
                  onClick={() => setCustomerMode('existing')}
                  className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                    customerMode === 'existing' ? 'bg-white text-blue-700 shadow-xs font-bold' : 'text-slate-600'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 inline mr-1 text-blue-600" />
                  Khách đã có ({effectiveCustomers.length})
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
                      productCode: '',
                      productName: '',
                      productImage: '',
                    }));
                  }}
                  className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                    customerMode === 'new' ? 'bg-white text-blue-700 shadow-xs font-bold' : 'text-slate-600'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 inline mr-1 text-emerald-600" />
                  + Tạo khách mới
                </button>
              </div>
            </div>

            {customerMode === 'existing' ? (
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Chọn khách hàng *</label>
                  <select
                    value={currentCustomer?.id || formData.customerCode || ''}
                    onChange={(e) => {
                      const cust = effectiveCustomers.find((c) => c.id === e.target.value);
                      if (cust) handleSelectCustomer(cust);
                    }}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900"
                  >
                    {effectiveCustomers.map((c) => {
                      const prodCount = getCustomerProducts(c, orders).length;
                      const labelType = c.customerType === 'Khách Lẻ' ? 'LẺ' : 'SỈ';
                      return (
                        <option key={c.id} value={c.id}>
                          [{labelType}] {c.id} — {c.name} ({prodCount} mẫu riêng)
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Phân loại khách *</label>
                  <select
                    value={formData.customerType || 'Khách Sỉ'}
                    onChange={(e) => applyCustomerTypeWorkflow(e.target.value as 'Khách Sỉ' | 'Khách Lẻ', currentCustomer)}
                    disabled={customerMode === 'existing'}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
                  >
                    <option value="Khách Sỉ">🏢 Khách Sỉ (Công nợ / Đặt lô)</option>
                    <option value="Khách Lẻ">🛍️ Khách Lẻ (Mua trực tiếp)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Mã đơn hàng *</label>
                  <input
                    type="text"
                    required
                    value={formData.id || ''}
                    readOnly
                    title="Mã đơn được hệ thống cấp tự động để tránh ghi đè đơn khác."
                    className="w-full px-3.5 py-2.5 bg-slate-100 border border-slate-300 rounded-xl font-mono text-xs font-bold text-blue-700 cursor-not-allowed"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Mã KH mới *</label>
                  <input
                    type="text"
                    required
                    value={formData.customerCode || ''}
                    onChange={(e) => setFormData({ ...formData, customerCode: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Tên khách hàng mới *</label>
                  <input
                    type="text"
                    required
                    placeholder="Tên shop / công ty / khách lẻ..."
                    value={formData.customerName || ''}
                    onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Loại khách *</label>
                  <select
                    value={formData.customerType || 'Khách Sỉ'}
                    onChange={(e) => applyCustomerTypeWorkflow(e.target.value as 'Khách Sỉ' | 'Khách Lẻ')}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                  >
                    <option value="Khách Sỉ">🏢 Khách Sỉ</option>
                    <option value="Khách Lẻ">🛍️ Khách Lẻ</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Mã đơn hàng *</label>
                  <input
                    type="text"
                    required
                    value={formData.id || ''}
                    readOnly
                    title="Mã đơn được hệ thống cấp tự động để tránh ghi đè đơn khác."
                    className="w-full px-3 py-2 bg-slate-100 border border-slate-300 rounded-xl font-mono text-xs font-bold text-blue-700 cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Số điện thoại</label>
                  <input
                    type="text"
                    placeholder="09xx xxx xxx"
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Địa chỉ giao hàng</label>
                  <input
                    type="text"
                    placeholder="Địa chỉ shop / xưởng / nhà..."
                    value={newCustAddress}
                    onChange={(e) => setNewCustAddress(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Mã số thuế (nếu VAT)</label>
                  <input
                    type="text"
                    placeholder="MST công ty..."
                    value={newCustTaxCode}
                    onChange={(e) => setNewCustTaxCode(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs"
                  />
                </div>
              </div>
            )}

            {/* Confirmation Checkbox & Customer Summary */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex items-center gap-2.5 px-3 py-2 bg-blue-50/70 border border-blue-200 rounded-xl cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(formData.isConfirmed)}
                  onChange={(e) => setFormData({ ...formData, isConfirmed: e.target.checked })}
                  className="w-4 h-4 rounded text-blue-600 cursor-pointer"
                />
                <span className="text-xs font-bold text-slate-900">
                  Chốt đơn sản xuất (✓) {formData.isConfirmed ? '— Đã chốt mẫu' : ''}
                </span>
              </label>

              {currentCustomer && (
                <div className="text-[11px] text-slate-600 flex items-center gap-3">
                  <span>
                    Khách: <strong className="text-slate-900">{currentCustomer.name}</strong>
                  </span>
                  {currentCustomer.phone && (
                    <span className="font-mono">SĐT: {currentCustomer.phone}</span>
                  )}
                  <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-bold">
                    {customerProducts.length} mẫu riêng
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* SECTION 2: CUSTOMER-SCOPED PRODUCT CATALOG WITH IMAGES */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">2</div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Sản Phẩm Mẫu Riêng Của Khách & Hình Ảnh
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Chỉ hiển thị danh mục mẫu thuộc khách "{currentCustomer?.name || formData.customerName || 'hiện tại'}" để tránh nhầm mẫu giữa các khách
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {allFactoryTemplates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowCopyFactoryTemplates(!showCopyFactoryTemplates)}
                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Sao chép mẫu khác</span>
                  </button>
                )}
                {currentCustomer && onSaveCustomerProduct && (
                  <button
                    type="button"
                    onClick={() => {
                      setInlineProd((p) => ({
                        ...p,
                        productCode: generateCustomerProductCode(currentCustomer.id, customerProducts),
                      }));
                      setShowAddProductInline(!showAddProductInline);
                    }}
                    className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-emerald-600" />
                    <span>+ Đăng ký mẫu mới</span>
                  </button>
                )}
              </div>
            </div>

            {/* Inline register new product with photo */}
            {showAddProductInline && currentCustomer && (
              <div className="bg-emerald-50/50 border border-emerald-300 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-emerald-200 pb-2">
                  <h5 className="font-bold text-emerald-950 text-xs flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    Đăng ký mẫu riêng cho khách: <strong>{currentCustomer.name}</strong>
                  </h5>
                  <button
                    type="button"
                    onClick={() => setShowAddProductInline(false)}
                    className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Mã mẫu SP *</label>
                    <input
                      type="text"
                      value={inlineProd.productCode}
                      onChange={(e) => setInlineProd({ ...inlineProd, productCode: e.target.value.toUpperCase() })}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs font-bold"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tên sản phẩm *</label>
                    <input
                      type="text"
                      placeholder="VD: Áo sơ mi KATE cổ đức tay dài..."
                      value={inlineProd.name}
                      onChange={(e) => setInlineProd({ ...inlineProd, name: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Đơn giá (VNĐ)</label>
                    <input
                      type="text"
                      value={inlinePriceText}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/\D/g, '');
                        const num = raw ? parseInt(raw, 10) : 0;
                        setInlinePriceText(formatWithCommas(raw));
                        setInlineProd({ ...inlineProd, unitPrice: num });
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-emerald-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Loại & Chất liệu</label>
                    <div className="flex gap-1.5">
                      <select
                        value={inlineProd.category}
                        onChange={(e) => setInlineProd({ ...inlineProd, category: e.target.value })}
                        className="px-2 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold"
                      >
                        {sheetMeta.categories.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={inlineProd.material}
                        onChange={(e) => setInlineProd({ ...inlineProd, material: e.target.value.toUpperCase() })}
                        className="flex-1 px-2.5 py-2 bg-white border border-slate-300 rounded-xl text-xs uppercase"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Màu & Size mặc định</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        placeholder="Màu"
                        value={inlineProd.defaultColor}
                        onChange={(e) => setInlineProd({ ...inlineProd, defaultColor: e.target.value })}
                        className="w-1/2 px-2.5 py-2 bg-white border border-slate-300 rounded-xl text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Size"
                        value={inlineProd.defaultSize}
                        onChange={(e) => setInlineProd({ ...inlineProd, defaultSize: e.target.value })}
                        className="w-1/2 px-2.5 py-2 bg-white border border-slate-300 rounded-xl text-xs"
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Ảnh mẫu sản phẩm</label>
                    <div className="flex items-center gap-2">
                      {inlineProd.imageUrl && (
                        <img
                          src={inlineProd.imageUrl}
                          alt="Preview"
                          className="w-10 h-10 rounded-lg object-cover border border-slate-300 shrink-0"
                        />
                      )}
                      <label className="flex-1 px-3 py-2 bg-white border border-dashed border-emerald-400 rounded-xl text-xs font-semibold text-emerald-700 flex items-center justify-center gap-1.5 cursor-pointer hover:bg-emerald-50">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{inlineProd.imageUrl ? 'Đổi ảnh mẫu' : 'Tải ảnh mẫu lên'}</span>
                        <input type="file" accept="image/*" onChange={handleInlineImageUpload} className="hidden" />
                      </label>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddProductInline(false)}
                    className="px-3 py-1.5 text-slate-600 hover:bg-white rounded-xl text-xs font-medium cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveInlineProduct}
                    disabled={isSavingInlineProd}
                    className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs cursor-pointer"
                  >
                    {isSavingInlineProd ? 'Đang lưu...' : 'Lưu mẫu cho khách'}
                  </button>
                </div>
              </div>
            )}

            {selectedProductFeedback && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{selectedProductFeedback}</span>
              </div>
            )}

            {/* Strict Customer Product Cards with Thumbnails */}
            {customerProducts.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-600 font-bold uppercase tracking-wider flex items-center gap-1.5">
                    <Shirt className="w-3.5 h-3.5 text-emerald-600" />
                    Mẫu riêng của "{currentCustomer?.name}" ({customerProducts.length} mẫu)
                  </span>
                  <span className="text-[10px] text-slate-400">Bấm thẻ để chọn đúng mẫu & xem ảnh đối chiếu</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto p-1.5 bg-slate-50 rounded-xl border border-slate-200/80">
                  {customerProducts.map((p) => {
                    const thumb = p.imageUrl || p.images?.[0];
                    const isSelected =
                      (formData.productCode && p.productCode && formData.productCode === p.productCode) ||
                      formData.productName === p.name;
                    return (
                      <div
                        key={p.productCode || p.name}
                        onClick={() => handlePickProduct(p)}
                        className={`p-2 rounded-xl border transition-all flex items-center gap-2.5 cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500 shadow-xs'
                            : 'bg-white border-slate-200 hover:border-emerald-300'
                        }`}
                      >
                        <div className="relative w-12 h-12 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                          {thumb ? (
                            <>
                              <img src={thumb} alt={p.name} className="w-full h-full object-cover" />
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  setZoomedImageUrl(thumb);
                                }}
                                className="absolute bottom-0.5 right-0.5 p-0.5 bg-slate-900/70 text-white rounded hover:bg-slate-900"
                                title="Phóng to ảnh mẫu"
                              >
                                <ZoomIn className="w-3 h-3" />
                              </button>
                            </>
                          ) : (
                            <ImageIcon className="w-5 h-5 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {p.productCode && (
                              <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-slate-100 text-slate-700">
                                {p.productCode}
                              </span>
                            )}
                            <span className="text-xs font-bold text-slate-900 truncate">{p.name}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            {p.material} • {p.category} •{' '}
                            <strong className="font-mono text-emerald-700">{formatWithCommas(p.unitPrice)}₫</strong>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="p-3 bg-slate-50 border border-dashed border-slate-300 rounded-xl text-[11px] text-slate-600">
                Khách hàng này chưa có mẫu lưu trong danh mục riêng. Hãy nhập thông tin sản phẩm bên dưới và tích <strong>"Lưu mẫu vào danh mục riêng của khách"</strong>.
              </div>
            )}

            {/* Optional Explicit Copy From Other Factory Templates */}
            {showCopyFactoryTemplates && allFactoryTemplates.length > 0 && (
              <div className="p-3 bg-blue-50/50 border border-blue-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-blue-800">
                  <span>Sao chép thông số từ mẫu có sẵn tại xưởng (Sẽ cấp mã SP mới cho khách hiện tại):</span>
                  <button
                    type="button"
                    onClick={() => setShowCopyFactoryTemplates(false)}
                    className="text-slate-500 hover:text-slate-700 cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {allFactoryTemplates.map((p, idx) => (
                    <button
                      key={`${p.customerId}_${p.name}_${idx}`}
                      type="button"
                      onClick={() => handlePickProduct(p, true)}
                      className="px-2.5 py-1 bg-white hover:bg-blue-100 border border-blue-200 rounded-lg text-[11px] font-medium text-slate-700 cursor-pointer"
                    >
                      {p.name} ({p.material} • {formatWithCommas(p.unitPrice)}₫)
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Product Specifications & Visual Photo on Order */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5 pt-1">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Mã mẫu SP</label>
                <input
                  type="text"
                  value={formData.productCode || ''}
                  onChange={(e) => setFormData({ ...formData, productCode: e.target.value.toUpperCase() })}
                  placeholder="Tự sinh (SP-KH...)"
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs font-bold text-slate-800"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Tên sản phẩm may mặc *</label>
                <input
                  type="text"
                  required
                  value={formData.productName || ''}
                  onChange={(e) => setFormData({ ...formData, productName: e.target.value })}
                  placeholder="VD: Áo sơ mi KATE dài tay, Quần tây 1 ly..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Ảnh mẫu đối chiếu</label>
                <div className="flex items-center gap-2">
                  {formData.productImage && (
                    <button
                      type="button"
                      onClick={() => setZoomedImageUrl(formData.productImage || null)}
                      className="w-10 h-10 rounded-xl overflow-hidden border border-slate-300 shrink-0 cursor-pointer"
                      title="Bấm xem ảnh lớn"
                    >
                      <img src={formData.productImage} alt="Mẫu" className="w-full h-full object-cover" />
                    </button>
                  )}
                  <label className="flex-1 px-3 py-2.5 bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-xl text-[11px] font-semibold text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{formData.productImage ? 'Đổi ảnh' : 'Tải ảnh'}</span>
                    <input type="file" accept="image/*" onChange={handleOrderImageUpload} className="hidden" />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Loại hàng</label>
                <input
                  type="text"
                  list="category-options"
                  value={formData.category || 'Áo'}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                />
                <datalist id="category-options">
                  {sheetMeta.categories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Loại vải</label>
                <input
                  type="text"
                  list="material-options"
                  value={formData.material || 'KATE'}
                  onChange={(e) => setFormData({ ...formData, material: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold uppercase"
                />
                <datalist id="material-options">
                  {sheetMeta.materials.map((mat) => (
                    <option key={mat} value={mat} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Màu sắc</label>
                <input
                  type="text"
                  list="color-options"
                  value={formData.color || ''}
                  onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                  className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs"
                />
                <datalist id="color-options">
                  {sheetMeta.colors.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Kích cỡ / Size</label>
                <input
                  type="text"
                  list="size-options"
                  value={formData.size || 'S, M, L'}
                  onChange={(e) => setFormData({ ...formData, size: e.target.value })}
                  className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs"
                />
                <datalist id="size-options">
                  {sheetMeta.sizes.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>

              <div className="sm:col-span-2 md:col-span-4 flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 font-bold">Nguồn vải:</span>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, fabricSource: 'Vải Khách' })}
                    className={`px-2.5 py-1 rounded-lg font-bold text-[11px] cursor-pointer ${
                      formData.fabricSource === 'Vải Khách'
                        ? 'bg-amber-600 text-white'
                        : 'bg-white text-slate-700 border border-slate-300'
                    }`}
                  >
                    🧵 Vải Khách Cấp
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, fabricSource: 'Vải Xưởng' })}
                    className={`px-2.5 py-1 rounded-lg font-bold text-[11px] cursor-pointer ${
                      formData.fabricSource !== 'Vải Khách'
                        ? 'bg-blue-600 text-white'
                        : 'bg-white text-slate-700 border border-slate-300'
                    }`}
                  >
                    ✂️ Vải Xưởng Mua
                  </button>
                </div>

                {currentCustomer && (
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={saveProductToCustomer}
                      onChange={(e) => setSaveProductToCustomer(e.target.checked)}
                      className="w-4 h-4 text-emerald-600 rounded"
                    />
                    <span>Lưu mẫu này vào danh mục riêng của "{currentCustomer.name}"</span>
                  </label>
                )}
              </div>
            </div>
          </div>

          {/* SECTION 3: PRICING, QUANTITY, VAT & PAYMENT TERMS */}
          <div className="bg-white rounded-2xl border border-blue-200/80 shadow-xs p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">3</div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Đơn Giá, Số Lượng & Thanh Toán / Công Nợ
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Không mặc định đã thu tiền nếu chưa phát sinh giao dịch thực tế
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5">
              <div className="sm:col-span-2">
                <label className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5 mb-1.5">
                  <Coins className="w-3.5 h-3.5 text-blue-600" />
                  Đơn giá (VNĐ) *
                </label>
                {(() => {
                  const isStaffDeliveredLock =
                    isEditing && operatorRole === 'STAFF' && (Number(orderToEdit?.deliveredQty) || 0) > 0;
                  return (
                    <>
                      <div className="relative">
                        <input
                          type="text"
                          required
                          disabled={isStaffDeliveredLock}
                          value={unitPriceText}
                          onChange={handleUnitPriceInputChange}
                          className="w-full pl-3.5 pr-12 py-2.5 bg-white disabled:bg-slate-100 disabled:text-slate-500 border-2 border-blue-300 rounded-xl font-mono text-sm font-bold text-slate-900"
                        />
                        <span className="absolute right-3.5 top-2.5 text-xs font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">VNĐ</span>
                      </div>
                      {isStaffDeliveredLock && (
                        <p className="text-[10px] text-amber-700 font-semibold mt-1">
                          Đơn đã giao — Nhân viên không được sửa đơn giá/SL/VAT (chỉ Quản lý/Admin).
                        </p>
                      )}
                    </>
                  );
                })()}
                <div className="mt-1 text-[11px] text-indigo-900 font-medium">
                  {numberToVietnameseWords(formData.unitPrice || 0)}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  {[120000, 150000, 160000, 185000, 220000].map((p) => (
                    <button
                      key={p}
                      type="button"
                      disabled={isEditing && operatorRole === 'STAFF' && (Number(orderToEdit?.deliveredQty) || 0) > 0}
                      onClick={() => setUnitPriceQuick(p)}
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-mono font-semibold cursor-pointer disabled:opacity-50 ${
                        formData.unitPrice === p ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {formatWithCommas(p)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Số lượng đặt (Cái) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  disabled={isEditing && operatorRole === 'STAFF' && (Number(orderToEdit?.deliveredQty) || 0) > 0}
                  value={formData.orderQty || 0}
                  onChange={(e) => setFormData({ ...formData, orderQty: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 bg-white disabled:bg-slate-100 border border-slate-300 rounded-xl font-mono text-xs font-bold"
                />
                <div className="flex items-center gap-1 mt-1.5">
                  {(formData.customerType === 'Khách Lẻ' ? [1, 2, 5, 10] : [50, 100, 200, 300]).map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={isEditing && operatorRole === 'STAFF' && (Number(orderToEdit?.deliveredQty) || 0) > 0}
                      onClick={() => setFormData({ ...formData, orderQty: q })}
                      className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded text-[10px] font-mono cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">SL giao thực tế</label>
                <input
                  type="number"
                  min={0}
                  disabled={isEditing && operatorRole === 'STAFF' && (Number(orderToEdit?.deliveredQty) || 0) > 0}
                  value={formData.deliveredQty || 0}
                  onChange={(e) => setFormData({ ...formData, deliveredQty: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 bg-white disabled:bg-slate-100 border border-slate-300 rounded-xl font-mono text-xs font-bold text-emerald-700"
                />
                <button
                  type="button"
                  disabled={isEditing && operatorRole === 'STAFF' && (Number(orderToEdit?.deliveredQty) || 0) > 0}
                  onClick={() => setFormData({ ...formData, deliveredQty: Number(formData.orderQty) || 0 })}
                  className="mt-1.5 px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-700 border border-emerald-200 rounded text-[10px] font-bold cursor-pointer"
                >
                  Giao đủ (= {formData.orderQty || 0})
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Thuế suất VAT</label>
                <select
                  disabled={isEditing && operatorRole === 'STAFF' && (Number(orderToEdit?.deliveredQty) || 0) > 0}
                  value={String(formData.vatRate ?? 0.08)}
                  onChange={(e) => setFormData({ ...formData, vatRate: parseFloat(e.target.value) })}
                  className="w-full px-3 py-2.5 bg-white disabled:bg-slate-100 border border-slate-300 rounded-xl text-xs font-bold"
                >
                  <option value="0">0% (Không VAT / Lẻ)</option>
                  <option value="0.08">8% (VAT chuẩn)</option>
                  <option value="0.1">10% (VAT 10%)</option>
                  <option value="0.13">13% (VAT Đợt 1)</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5 mb-1.5">
                  <Layers className="w-3.5 h-3.5 text-indigo-600" />
                  Đợt xuất gộp VAT / Đợt SX
                </label>
                <input
                  type="text"
                  list="vat-batch-datalist"
                  value={formData.vatBatch || ''}
                  onChange={(e) => setFormData({ ...formData, vatBatch: e.target.value })}
                  className="w-full px-3 py-2.5 bg-white border border-indigo-200 rounded-xl text-xs font-medium"
                />
                <datalist id="vat-batch-datalist">
                  {availableBatches.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {quickBatches.map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setFormData({ ...formData, vatBatch: b })}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                        formData.vatBatch === b ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Hạn thanh toán công nợ</label>
                <input
                  type="date"
                  value={formData.dueDate || ''}
                  onChange={(e) => setFormData({ ...formData, dueDate: e.target.value })}
                  className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold"
                />
              </div>
            </div>

            {/* PAYMENT MODE PANEL */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">
                  {isEditing ? 'Tình hình thu tiền thực tế trên đơn' : 'Hình thức thanh toán khi tạo đơn *'}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                    autoCalculations.paymentStatus === 'Đã thanh toán đủ'
                      ? 'bg-emerald-100 text-emerald-800'
                      : autoCalculations.paymentStatus === 'Thanh toán một phần'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {autoCalculations.paymentStatus}
                </span>
              </div>

              {!isEditing ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentChoice('unpaid');
                        setDepositText('0');
                        setFormData((prev) => ({ ...prev, deposit: 0, paidAmount: 0 }));
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        paymentChoice === 'unpaid'
                          ? 'bg-rose-50 border-rose-500 ring-1 ring-rose-500'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="font-bold text-slate-900 text-xs">Chưa thanh toán (Công nợ)</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">Khách thanh toán sau • Ghi nợ 100%</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const suggested = Math.round(autoCalculations.estimatedTotalWithVat * 0.5);
                        setPaymentChoice('partial');
                        setDepositText(formatWithCommas(suggested));
                        setFormData((prev) => ({ ...prev, deposit: suggested, paidAmount: suggested }));
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        paymentChoice === 'partial'
                          ? 'bg-amber-50 border-amber-500 ring-1 ring-amber-500'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="font-bold text-slate-900 text-xs">Thanh toán một phần / Cọc</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">Thu một phần, phần còn lại ghi công nợ</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPaymentChoice('full');
                        setDepositText(formatWithCommas(autoCalculations.estimatedTotalWithVat));
                        setFormData((prev) => ({
                          ...prev,
                          deposit: autoCalculations.estimatedTotalWithVat,
                          paidAmount: autoCalculations.estimatedTotalWithVat,
                        }));
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        paymentChoice === 'full'
                          ? 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="font-bold text-slate-900 text-xs">Đã thanh toán đủ 100%</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">Thu đủ ngay khi tạo đơn (Khách lẻ/trả ngay)</div>
                    </button>
                  </div>

                  {paymentChoice !== 'unpaid' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">Số tiền thực nhận (VNĐ)</label>
                        <input
                          type="text"
                          readOnly={paymentChoice === 'full'}
                          value={depositText}
                          onChange={handleDepositInputChange}
                          className={`w-full px-3 py-2 border border-slate-300 rounded-xl font-mono text-xs font-bold text-emerald-800 ${
                            paymentChoice === 'full' ? 'bg-emerald-50' : 'bg-white'
                          }`}
                        />
                        {paymentChoice === 'partial' && (
                          <div className="flex gap-1 mt-1">
                            {[0.3, 0.5, 0.7].map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => {
                                  const amt = Math.round(autoCalculations.estimatedTotalWithVat * pct);
                                  setDepositText(formatWithCommas(amt));
                                  setFormData((prev) => ({ ...prev, deposit: amt, paidAmount: amt }));
                                }}
                                className="px-2 py-0.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded text-[10px] font-bold cursor-pointer"
                              >
                                {Math.round(pct * 100)}%
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">Phương thức nhận tiền</label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPaymentMethod('Tiền mặt')}
                            className={`py-2 px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                              paymentMethod === 'Tiền mặt'
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            Tiền mặt
                          </button>
                          <button
                            type="button"
                            onClick={() => setPaymentMethod('Chuyển khoản')}
                            className={`py-2 px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                              paymentMethod === 'Chuyển khoản'
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Chuyển khoản
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">Ngày giờ nhận tiền thực tế</label>
                        <input
                          type="datetime-local"
                          value={paymentPaidAt}
                          onChange={(e) => setPaymentPaidAt(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-[11px] font-semibold"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <input
                          type="text"
                          value={paymentNoteInput}
                          onChange={(e) => setPaymentNoteInput(e.target.value)}
                          placeholder="Ghi chú giao dịch thu tiền (VD: Khách CK VCB đặt cọc...)..."
                          className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs"
                        />
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200">
                  <div className="flex items-center gap-5">
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase block">Đã thực thu</span>
                      <strong className="font-mono text-sm text-emerald-700">{formatVND(autoCalculations.paidAmount)}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase block">Còn nợ phải thu</span>
                      <strong className="font-mono text-sm text-rose-600">{formatVND(autoCalculations.remainingDebt)}</strong>
                    </div>
                  </div>
                  {orderToEdit && onOpenPaymentModal && autoCalculations.remainingDebt > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPaymentModal(orderToEdit);
                      }}
                      className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Banknote className="w-4 h-4" />
                      <span>Ghi nhận thanh toán thêm</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* SECTION 4: SCHEDULE */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center font-bold">4</div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">Kế Hoạch Sản Xuất & Bàn Giao</h4>
                  <p className="text-[11px] text-slate-500">Tách bạch Ngày tạo đơn với Ngày nhận tiền thực tế</p>
                </div>
              </div>
              <div className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-3 py-1 rounded-xl flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <span>Hạn giao: <strong className="text-blue-900">{formattedDeadlineVN}</strong></span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Ngày tạo đơn</label>
                <input
                  type="date"
                  value={formData.orderDate || ''}
                  onChange={(e) => setFormData({ ...formData, orderDate: e.target.value })}
                  className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Ngày bắt đầu SX</label>
                <input
                  type="date"
                  value={formData.startDate || ''}
                  onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                  className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Số ngày HT (trừ CN)</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={formData.durationDays || 14}
                  onChange={(e) => setFormData({ ...formData, durationDays: Number(e.target.value) })}
                  className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl font-mono text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Hạn bàn giao (auto)</label>
                <div className="px-3 py-2.5 bg-blue-50/60 border border-blue-200 rounded-xl font-mono font-bold text-blue-900 text-xs flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>{autoCalculations.deadline || 'Chưa xác định'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* LIVE FINANCIAL SUMMARY */}
          <div className="p-4 sm:p-5 bg-gradient-to-br from-slate-900 via-indigo-950 to-blue-950 text-white rounded-2xl shadow-md space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-300 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-emerald-400" />
                Tổng Hợp Tài Chính Đơn Hàng
              </span>
              <span className="text-[10px] font-mono text-blue-200 bg-white/10 px-2.5 py-0.5 rounded-md">
                {formData.orderQty || 0} cái × {formatWithCommas(formData.unitPrice || 0)} ₫
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <div className="bg-white/5 p-2.5 rounded-xl border border-white/10">
                <span className="text-[10px] text-slate-400 block uppercase">Giá trị đặt (+VAT)</span>
                <strong className="font-mono text-white text-sm">{formatVND(autoCalculations.estimatedTotalWithVat)}</strong>
              </div>
              <div className="bg-white/5 p-2.5 rounded-xl border border-white/10">
                <span className="text-[10px] text-emerald-300 block uppercase">Giá trị đã giao</span>
                <strong className="font-mono text-emerald-400 text-sm">{formatVND(autoCalculations.actualTotal)}</strong>
              </div>
              <div className="bg-white/5 p-2.5 rounded-xl border border-white/10">
                <span className="text-[10px] text-slate-400 block uppercase">VAT thực giao ({Math.round((formData.vatRate ?? 0.08) * 100)}%)</span>
                <strong className="font-mono text-blue-200 text-sm">{formatVND(autoCalculations.vatAmount)}</strong>
              </div>
              <div className="bg-white/5 p-2.5 rounded-xl border border-white/10">
                <span className="text-[10px] text-cyan-300 block uppercase">Phải thu đã giao</span>
                <strong className="font-mono text-cyan-300 text-sm">{formatVND(autoCalculations.totalWithVat)}</strong>
              </div>
              <div className="bg-white/5 p-2.5 rounded-xl border border-white/10">
                <span className="text-[10px] text-amber-300 block uppercase">Đã thực thu</span>
                <strong className="font-mono text-amber-300 text-sm">{formatVND(autoCalculations.paidAmount)}</strong>
              </div>
              <div className="bg-white/10 p-2.5 rounded-xl border border-rose-400/30">
                <span className="text-[10px] text-rose-300 block uppercase">
                  {autoCalculations.advanceAmount > 0 ? 'Trả trước / Cọc dư' : 'Nợ thực giao'}
                </span>
                <strong className={`font-mono text-sm ${autoCalculations.advanceAmount > 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {autoCalculations.advanceAmount > 0
                    ? `+${formatVND(autoCalculations.advanceAmount)}`
                    : formatVND(autoCalculations.remainingDebt)}
                </strong>
              </div>
            </div>
          </div>

          {/* SECTION 5: STATUS & NOTES */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Trạng thái đơn</label>
                {(() => {
                  const hasFinancialActivity =
                    isEditing &&
                    ((Number(orderToEdit?.deliveredQty) || 0) > 0 || (Number(orderToEdit?.paidAmount) || 0) > 0);
                  const cancelDisabled = operatorRole === 'STAFF' || hasFinancialActivity;
                  return (
                    <>
                      <select
                        value={formData.inputStatus || 'Đang SX'}
                        onChange={(e) => setFormData({ ...formData, inputStatus: e.target.value as Order['inputStatus'] })}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                      >
                        <option value="Đang SX">Đang SX</option>
                        <option value="Hoàn thành">Hoàn thành</option>
                        <option value="Đã hủy" disabled={cancelDisabled}>
                          Đã hủy {hasFinancialActivity ? '(Dùng "Hủy đơn đồng bộ" trong Chi tiết đơn)' : ''}
                        </option>
                      </select>
                      {hasFinancialActivity && (
                        <p className="text-[10px] text-amber-700 mt-1">
                          Đơn đã giao hoặc có thanh toán: vui lòng dùng nút "Hủy đơn đồng bộ" ở Sổ đơn để xử lý công nợ an toàn.
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Công đoạn sản xuất</label>
                <select
                  value={formData.productionStage || 'Chưa may'}
                  onChange={(e) => setFormData({ ...formData, productionStage: e.target.value as ProductionStage })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                >
                  <option value="Chưa cọc">Chưa cọc</option>
                  <option value="Chưa may">Chưa may</option>
                  <option value="Đang may">Đang may</option>
                  <option value="May xong">May xong</option>
                  <option value="Giao hàng">Giao hàng</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Trạng thái HĐ VAT</label>
                <select
                  value={formData.vatInvoiceStatus || 'Chờ xuất gộp'}
                  onChange={(e) => setFormData({ ...formData, vatInvoiceStatus: e.target.value as Order['vatInvoiceStatus'] })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                >
                  <option value="Chờ xuất gộp">Chờ xuất gộp</option>
                  <option value="Đã xuất gộp">Đã xuất gộp</option>
                  <option value="Chưa xuất">Chưa xuất</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Ghi chú kỹ thuật & giao nhận</label>
                <textarea
                  rows={2}
                  value={formData.notes || ''}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Ghi chú quy cách đường may, đóng gói, địa chỉ giao..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs"
                />
              </div>
            </div>
          </div>

          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-medium flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                <span>{formError}</span>
              </div>
              <button type="button" onClick={() => setFormError(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {pendingDeposit && (
            <div role="status" className="p-3 bg-amber-50 border border-amber-300 rounded-xl space-y-2">
              <p>Đơn #{pendingDeposit.order.id} đã được lưu. Thử lại khoản cọc {formatVND(pendingDeposit.payment.amount)} trên chính đơn này.</p>
              <button type="button" disabled={isSubmitting} onClick={handleRetryDeposit} className="px-4 py-2 bg-blue-600 text-white rounded-lg font-semibold">
                {isSubmitting ? 'Đang ghi nhận cọc...' : 'Thử lại khoản cọc'}
              </button>
            </div>
          )}
          {/* FOOTER */}
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 sticky bottom-0 bg-white/95 backdrop-blur-md p-2 -mx-5 -mb-5 px-6 rounded-b-2xl shadow-lg">
            <span className="text-[11px] text-slate-500 flex items-center gap-1">
              <Info className="w-3.5 h-3.5 text-blue-500" />
              Dữ liệu công nợ & thanh toán được ghi nhận tách bạch
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-100 font-semibold text-xs cursor-pointer"
              >
                Hủy bỏ
              </button>
              {!isEditing && (
                <button
                  type="submit"
                  onClick={() => setKeepOpenForNextItem(true)}
                  disabled={isSubmitting || Boolean(pendingDeposit)}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isSubmitting ? 'Đang lưu...' : 'Lưu & Thêm Mẫu Tiếp'}</span>
                </button>
              )}
              <button
                type="submit"
                onClick={() => setKeepOpenForNextItem(false)}
                disabled={isSubmitting || Boolean(pendingDeposit)}
                className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs flex items-center gap-2 cursor-pointer"
              >
                <Package className="w-4 h-4" />
                <span>{isSubmitting ? 'Đang lưu...' : isEditing ? 'Lưu Cập Nhật' : 'Lưu Đơn Hàng'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Image Lightbox Modal */}
      {zoomedImageUrl && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/85 flex items-center justify-center p-4"
          onClick={() => setZoomedImageUrl(null)}
        >
          <div className="relative max-w-2xl max-h-[85vh] bg-white rounded-2xl p-2 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setZoomedImageUrl(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img src={zoomedImageUrl} alt="Phóng to mẫu sản phẩm" className="max-h-[78vh] w-auto rounded-xl object-contain" />
          </div>
        </div>
      )}
    </div>
  );
};
