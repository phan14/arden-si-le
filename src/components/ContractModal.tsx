import React, { useState, useMemo, useRef, useEffect } from 'react';
import { toPng } from 'html-to-image';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import {
  X,
  Printer,
  Check,
  Building2,
  FileSignature,
  Share2,
  Camera,
  CheckSquare,
  Square,
  Save,
  ShieldCheck,
  FileText,
  Plus,
  Trash2,
  UserPlus,
  FileDown,
  FileType,
  Scissors,
  PackageCheck,
} from 'lucide-react';
import { Order, Customer, Contract, ContractItem } from '../types/order';
import { formatNumber, numberToVietnameseWords } from '../utils/orderCalculations';
import { WORKSHOP_INFO } from '../data/workshopInfo';
import { printElementSafely } from '../utils/printPdfUtils';

interface ContractModalProps {
  isOpen: boolean;
  onClose: () => void;
  contractToEdit?: Contract | null;
  orders: Order[];
  customers: Customer[];
  onSaveContract: (contract: Contract) => Promise<void>;
  initialCustomerCode?: string;
  initialSelectedOrders?: Order[];
  initialTemplate?: 'HD-02' | 'HD-03';
}

export const ContractModal: React.FC<ContractModalProps> = ({
  isOpen,
  onClose,
  contractToEdit,
  orders,
  customers: rawCustomers,
  onSaveContract,
  initialCustomerCode,
  initialSelectedOrders,
  initialTemplate,
}) => {
  const printRef = useRef<HTMLDivElement>(null);

  // Filter out any legacy/deleted 'Ngọc Việt' customer case-insensitively
  const customers = useMemo(() => {
    return rawCustomers.filter(
      (c) => c.id !== 'KH001' && !c.name?.toLowerCase().includes('ngọc việt')
    );
  }, [rawCustomers]);

  // Resolve contract template type: strictly 'HD-02' or 'HD-03'
  const resolveInitialType = (): 'HD-02' | 'HD-03' => {
    if (contractToEdit) {
      if (
        contractToEdit.contractType === 'HD-03' ||
        contractToEdit.contractNumber?.includes('/TG') ||
        contractToEdit.termsNotes?.includes('HD-03') ||
        contractToEdit.termsNotes?.toUpperCase().includes('TRỌN GÓI')
      ) {
        return 'HD-03';
      }
      return 'HD-02';
    }
    return initialTemplate || 'HD-02';
  };

  const [contractType, setContractType] = useState<'HD-02' | 'HD-03'>(resolveInitialType);

  const documentTitle =
    contractType === 'HD-02' ? 'HỢP ĐỒNG MAY GIA CÔNG' : 'HỢP ĐỒNG SẢN XUẤT TRỌN GÓI';

  const documentBadgeTitle =
    contractType === 'HD-02' ? 'HD-02. HỢP ĐỒNG MAY GIA CÔNG' : 'HD-03. HỢP ĐỒNG SẢN XUẤT TRỌN GÓI';

  // State: New Customer vs Existing Customer
  const [isNewCustomer, setIsNewCustomer] = useState<boolean>(false);

  // Selected existing customer code
  const defaultCustCode = useMemo(() => {
    if (contractToEdit?.customerCode) {
      const match = customers.find(
        (c) => c.id === contractToEdit.customerCode || c.name === contractToEdit.customerName
      );
      if (match) return match.id;
    }
    if (initialCustomerCode) {
      const match = customers.find((c) => c.id === initialCustomerCode || c.name === initialCustomerCode);
      if (match) return match.id;
    }
    if (initialSelectedOrders && initialSelectedOrders.length > 0) {
      const firstCust = initialSelectedOrders[0].customerName || initialSelectedOrders[0].customerCode;
      const match = customers.find((c) => c.id === firstCust || c.name === firstCust);
      if (match) return match.id;
    }
    return customers[0]?.id || '';
  }, [contractToEdit, initialCustomerCode, initialSelectedOrders, customers]);

  const [selectedCustomerCode, setSelectedCustomerCode] = useState<string>(defaultCustCode);

  const selectedCustomer = useMemo(() => {
    return customers.find((c) => c.id === selectedCustomerCode) || customers[0];
  }, [customers, selectedCustomerCode]);

  // Orders EXCLUSIVELY for the selected customer
  const customerOrders = useMemo(() => {
    if (!selectedCustomer) return [];
    return orders.filter(
      (o) =>
        o.customerCode === selectedCustomer.id ||
        (o.customerName && o.customerName.trim().toLowerCase() === selectedCustomer.name.trim().toLowerCase())
    );
  }, [orders, selectedCustomer]);

  // Selected Order IDs inside contract
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>(() => {
    if (contractToEdit && contractToEdit.items) {
      return contractToEdit.items.filter((i) => !i.orderId.startsWith('SP-MỚI-')).map((i) => i.orderId);
    }
    if (initialSelectedOrders && initialSelectedOrders.length > 0) {
      return initialSelectedOrders.map((o) => o.id);
    }
    return customerOrders.map((o) => o.id);
  });

  // Custom Items
  const [customItems, setCustomItems] = useState<ContractItem[]>(() => {
    if (contractToEdit && contractToEdit.items) {
      return contractToEdit.items.filter(
        (i) => i.orderId.startsWith('SP-MỚI-') || !orders.some((o) => o.id === i.orderId)
      );
    }
    return [];
  });

  // Inline inputs for adding a new custom item
  const [newItemName, setNewItemName] = useState('');
  const [newItemMaterial, setNewItemMaterial] = useState('Kaki');
  const [newItemColor, setNewItemColor] = useState('Trắng');
  const [newItemSize, setNewItemSize] = useState('S, M, L');
  const [newItemQty, setNewItemQty] = useState<number>(100);
  const [newItemUnitPrice, setNewItemUnitPrice] = useState<number>(160000);
  const [newItemDeadline, setNewItemDeadline] = useState<string>(new Date().toISOString().slice(0, 10));

  // Contract Header Fields
  const [contractNumber, setContractNumber] = useState<string>(() => {
    if (contractToEdit?.contractNumber) return contractToEdit.contractNumber;
    const year = new Date().getFullYear();
    return resolveInitialType() === 'HD-02' ? `01/${year}/GC` : `01/${year}/TG`;
  });

  const [signingDate, setSigningDate] = useState<string>(() => {
    return contractToEdit?.signingDate || new Date().toISOString().slice(0, 10);
  });

  const [signingCity, setSigningCity] = useState<string>(() => {
    return contractToEdit?.signingLocation || 'TP. Hồ Chí Minh';
  });

  // Party A (BÊN ĐẶT HÀNG/BÊN MUA) fields
  const [companyName, setCompanyName] = useState<string>(() => {
    return contractToEdit?.companyName || (selectedCustomer ? selectedCustomer.name : '');
  });
  const [representative, setRepresentative] = useState<string>(() => {
    return contractToEdit?.representative || selectedCustomer?.contactPerson || selectedCustomer?.name || '';
  });
  const [position, setPosition] = useState<string>(() => {
    return contractToEdit?.position || 'Giám Đốc';
  });
  const [address, setAddress] = useState<string>(() => {
    return contractToEdit?.address || selectedCustomer?.address || '';
  });
  const [phone, setPhone] = useState<string>(() => {
    return contractToEdit?.phone || selectedCustomer?.phone || '';
  });
  const [taxCode, setTaxCode] = useState<string>(() => {
    return contractToEdit?.taxCode || '';
  });
  const [email, setEmail] = useState<string>(() => {
    return contractToEdit?.email || selectedCustomer?.email || '';
  });
  const [bankAccount, setBankAccount] = useState<string>(() => {
    return contractToEdit?.bankAccount || '';
  });
  const [bankName, setBankName] = useState<string>(() => {
    return contractToEdit?.bankName || '';
  });

  // Party B (BÊN NHẬN) fields - Fully editable, defaults to WORKSHOP_INFO
  const [workshopName, setWorkshopName] = useState<string>(
    () => contractToEdit?.workshopName || WORKSHOP_INFO.name
  );
  const [workshopRep, setWorkshopRep] = useState<string>(
    () => contractToEdit?.workshopRep || WORKSHOP_INFO.rep
  );
  const [workshopPosition, setWorkshopPosition] = useState<string>(
    () => contractToEdit?.workshopPosition || WORKSHOP_INFO.position
  );
  const [workshopAddress, setWorkshopAddress] = useState<string>(
    () => contractToEdit?.workshopAddress || WORKSHOP_INFO.address
  );
  const [workshopPhone, setWorkshopPhone] = useState<string>(
    () => contractToEdit?.workshopPhone || WORKSHOP_INFO.phone
  );
  const [workshopEmail, setWorkshopEmail] = useState<string>(
    () => contractToEdit?.workshopEmail || 'thienanfashion@gmail.com'
  );
  const [workshopTaxCode, setWorkshopTaxCode] = useState<string>(
    () => contractToEdit?.workshopTaxCode || WORKSHOP_INFO.taxCode
  );
  const [workshopBankName, setWorkshopBankName] = useState<string>(
    () => contractToEdit?.workshopBankName || WORKSHOP_INFO.bankName
  );
  const [workshopAccNo, setWorkshopAccNo] = useState<string>(
    () => contractToEdit?.workshopAccNo || WORKSHOP_INFO.accNo
  );
  const [workshopAccHolder, setWorkshopAccHolder] = useState<string>(
    () => contractToEdit?.workshopAccHolder || WORKSHOP_INFO.accHolder
  );

  // Calculate default delivery date (signing date + 14 days)
  const calculateDefaultDeliveryDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      d.setDate(d.getDate() + 14);
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      return `${day}/${month}/${year}`;
    } catch {
      return '16/11/2026';
    }
  };

  // Specific Clause Fields for HD-02 (Hợp đồng may gia công)
  const [materialCheckDays, setMaterialCheckDays] = useState<string>(
    () => contractToEdit?.materialCheckDays || '03'
  );
  const [unitPriceSummaryText, setUnitPriceSummaryText] = useState<string>(
    () => contractToEdit?.unitPriceSummaryText || 'Theo Phụ lục/Đơn đặt hàng'
  );
  const [vatInclusiveText, setVatInclusiveText] = useState<'chưa gồm thuế GTGT' | 'đã gồm thuế GTGT'>(
    () => contractToEdit?.vatInclusiveText || 'chưa gồm thuế GTGT'
  );
  const [paymentScheduleText, setPaymentScheduleText] = useState<string>(
    () =>
      contractToEdit?.paymentScheduleText ||
      'Tạm ứng 50% ngay khi ký hợp đồng, thanh toán 50% còn lại sau khi nghiệm thu bàn giao'
  );
  const [inspectionDays, setInspectionDays] = useState<string>(() => contractToEdit?.inspectionDays || '05');

  // Specific Clause Fields for HD-03 (Hợp đồng sản xuất trọn gói)
  const [stage1Percent, setStage1Percent] = useState<number>(() => contractToEdit?.stage1Percent ?? 50);
  const [stage2Percent, setStage2Percent] = useState<number>(() => contractToEdit?.stage2Percent ?? 0);
  const [stage3Percent, setStage3Percent] = useState<number>(() => contractToEdit?.stage3Percent ?? 0);
  const [stage4Percent, setStage4Percent] = useState<number>(() => contractToEdit?.stage4Percent ?? 50);
  const [paymentAfterDeliveryDays, setPaymentAfterDeliveryDays] = useState<string>(
    () => contractToEdit?.paymentAfterDeliveryDays || '07'
  );
  const [productionDaysText, setProductionDaysText] = useState<string>(
    () => contractToEdit?.productionDaysText || '14'
  );
  const [deliveryLocationText, setDeliveryLocationText] = useState<string>(
    () => contractToEdit?.deliveryLocationText || address || 'Kho Bên A'
  );
  const [expectedDeliveryDateText, setExpectedDeliveryDateText] = useState<string>(
    () => contractToEdit?.expectedDeliveryDateText || calculateDefaultDeliveryDate(signingDate)
  );
  const [shippingPayerText, setShippingPayerText] = useState<string>(
    () => contractToEdit?.shippingPayerText || 'Bên A'
  );
  const [warrantyClaimDays, setWarrantyClaimDays] = useState<string>(
    () => contractToEdit?.warrantyClaimDays || '07'
  );
  const [disputeResolutionLocation, setDisputeResolutionLocation] = useState<string>(
    () => contractToEdit?.disputeResolutionLocation || 'Tòa án nhân dân có thẩm quyền tại TP. Hồ Chí Minh'
  );

  // Show/hide Appendix Product Table in contract
  const [showAppendixTable, setShowAppendixTable] = useState<boolean>(
    () => contractToEdit?.showAppendixTable ?? true
  );

  // Financials & Status
  const [vatRate, setVatRate] = useState<number>(() => contractToEdit?.vatRate ?? 0);
  const [depositPercent, setDepositPercent] = useState<number>(() => contractToEdit?.depositPercent ?? 50);
  const [termsNotes, setTermsNotes] = useState<string>(() => contractToEdit?.termsNotes || '');
  const [status, setStatus] = useState<Contract['status']>(() => contractToEdit?.status || 'Đã ký');

  // UI States
  const [activeTab, setActiveTab] = useState<'form' | 'preview'>('preview');
  const [isSaving, setIsSaving] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  // Re-initialize when modal opens or contractToEdit / initialTemplate changes
  useEffect(() => {
    if (!isOpen) return;
    const nextType = resolveInitialType();
    setContractType(nextType);
    const year = new Date().getFullYear();

    if (contractToEdit) {
      setContractNumber(contractToEdit.contractNumber);
      setSigningDate(contractToEdit.signingDate || new Date().toISOString().slice(0, 10));
      setSigningCity(contractToEdit.signingLocation || 'TP. Hồ Chí Minh');
      setCompanyName(contractToEdit.companyName || contractToEdit.customerName || '');
      setRepresentative(contractToEdit.representative || contractToEdit.customerName || '');
      setPosition(contractToEdit.position || 'Giám Đốc');
      setAddress(contractToEdit.address || '');
      setPhone(contractToEdit.phone || '');
      setTaxCode(contractToEdit.taxCode || '');
      setEmail(contractToEdit.email || '');
      setBankAccount(contractToEdit.bankAccount || '');
      setBankName(contractToEdit.bankName || '');

      setWorkshopName(contractToEdit.workshopName || WORKSHOP_INFO.name);
      setWorkshopRep(contractToEdit.workshopRep || WORKSHOP_INFO.rep);
      setWorkshopPosition(contractToEdit.workshopPosition || WORKSHOP_INFO.position);
      setWorkshopAddress(contractToEdit.workshopAddress || WORKSHOP_INFO.address);
      setWorkshopPhone(contractToEdit.workshopPhone || WORKSHOP_INFO.phone);
      setWorkshopEmail(contractToEdit.workshopEmail || 'thienanfashion@gmail.com');
      setWorkshopTaxCode(contractToEdit.workshopTaxCode || WORKSHOP_INFO.taxCode);
      setWorkshopBankName(contractToEdit.workshopBankName || WORKSHOP_INFO.bankName);
      setWorkshopAccNo(contractToEdit.workshopAccNo || WORKSHOP_INFO.accNo);
      setWorkshopAccHolder(contractToEdit.workshopAccHolder || WORKSHOP_INFO.accHolder);

      setMaterialCheckDays(contractToEdit.materialCheckDays || '03');
      setUnitPriceSummaryText(contractToEdit.unitPriceSummaryText || 'Theo Phụ lục/Đơn đặt hàng');
      setVatInclusiveText(contractToEdit.vatInclusiveText || 'chưa gồm thuế GTGT');
      setPaymentScheduleText(
        contractToEdit.paymentScheduleText ||
          `Tạm ứng ${contractToEdit.depositPercent ?? 50}% ngay khi ký hợp đồng, thanh toán phần còn lại sau khi nghiệm thu bàn giao`
      );
      setInspectionDays(contractToEdit.inspectionDays || '05');

      setStage1Percent(contractToEdit.stage1Percent ?? contractToEdit.depositPercent ?? 50);
      setStage2Percent(contractToEdit.stage2Percent ?? 0);
      setStage3Percent(contractToEdit.stage3Percent ?? 0);
      setStage4Percent(contractToEdit.stage4Percent ?? 100 - (contractToEdit.depositPercent ?? 50));
      setPaymentAfterDeliveryDays(contractToEdit.paymentAfterDeliveryDays || '07');
      setProductionDaysText(contractToEdit.productionDaysText || '14');
      setDeliveryLocationText(contractToEdit.deliveryLocationText || contractToEdit.address || 'Kho Bên A');
      setExpectedDeliveryDateText(
        contractToEdit.expectedDeliveryDateText || calculateDefaultDeliveryDate(contractToEdit.signingDate)
      );
      setShippingPayerText(contractToEdit.shippingPayerText || 'Bên A');
      setWarrantyClaimDays(contractToEdit.warrantyClaimDays || '07');
      setDisputeResolutionLocation(
        contractToEdit.disputeResolutionLocation || 'Tòa án nhân dân có thẩm quyền tại TP. Hồ Chí Minh'
      );
      setShowAppendixTable(contractToEdit.showAppendixTable ?? true);
      setVatRate(contractToEdit.vatRate ?? 0);
      setDepositPercent(contractToEdit.depositPercent ?? 50);
      setStatus(contractToEdit.status || 'Đã ký');
    } else {
      setContractNumber(nextType === 'HD-02' ? `01/${year}/GC` : `01/${year}/TG`);
    }
  }, [isOpen, contractToEdit, initialTemplate]);

  // Switch between HD-02 and HD-03
  const handleSwitchContractType = (newType: 'HD-02' | 'HD-03') => {
    setContractType(newType);
    const year = new Date().getFullYear();
    if (newType === 'HD-02') {
      if (contractNumber.includes('/TG') || !contractNumber.includes('/GC')) {
        setContractNumber(
          contractNumber.replace('/TG', '/GC').includes('/GC')
            ? contractNumber.replace('/TG', '/GC')
            : `01/${year}/GC`
        );
      }
    } else {
      if (contractNumber.includes('/GC') || !contractNumber.includes('/TG')) {
        setContractNumber(
          contractNumber.replace('/GC', '/TG').includes('/TG')
            ? contractNumber.replace('/GC', '/TG')
            : `01/${year}/TG`
        );
      }
    }
  };

  // Auto-sync customer fields when existing customer selection changes
  useEffect(() => {
    if (!contractToEdit && !isNewCustomer && selectedCustomer) {
      setCompanyName(selectedCustomer.name);
      setRepresentative(selectedCustomer.contactPerson || selectedCustomer.name);
      setAddress(selectedCustomer.address || '');
      setDeliveryLocationText(selectedCustomer.address || 'Kho Bên A');
      setPhone(selectedCustomer.phone || '');
      setEmail(selectedCustomer.email || '');
      setTaxCode((selectedCustomer as any)?.taxCode || '');
      setBankAccount((selectedCustomer as any)?.bankAccount || '');
      setBankName((selectedCustomer as any)?.bankName || '');

      if (
        initialSelectedOrders &&
        initialSelectedOrders.length > 0 &&
        (initialSelectedOrders[0].customerName === selectedCustomer.name ||
          initialSelectedOrders[0].customerCode === selectedCustomer.id)
      ) {
        setSelectedOrderIds(initialSelectedOrders.map((o) => o.id));
      } else {
        const custOrders = orders.filter(
          (o) =>
            o.customerCode === selectedCustomer.id ||
            (o.customerName && o.customerName.trim().toLowerCase() === selectedCustomer.name.trim().toLowerCase())
        );
        setSelectedOrderIds(custOrders.map((o) => o.id));
      }
    }
  }, [selectedCustomerCode, selectedCustomer, orders, contractToEdit, isNewCustomer, initialSelectedOrders]);

  // Selected System Orders
  const selectedOrders = useMemo(() => {
    return customerOrders.filter((o) => selectedOrderIds.includes(o.id));
  }, [customerOrders, selectedOrderIds]);

  // Add a new custom line item
  const handleAddCustomItem = () => {
    if (!newItemName.trim()) return;
    const itemIndex = customItems.length + 1;
    const newItem: ContractItem = {
      orderId: `SP-MỚI-${itemIndex}`,
      productName: newItemName.trim(),
      material: newItemMaterial.trim() || 'Kaki',
      color: newItemColor.trim() || 'Trắng',
      size: newItemSize.trim() || 'S, M, L',
      orderQty: Number(newItemQty) || 1,
      unitPrice: Number(newItemUnitPrice) || 0,
      totalAmount: (Number(newItemQty) || 1) * (Number(newItemUnitPrice) || 0),
      deliveryDeadline: newItemDeadline,
    };
    setCustomItems([...customItems, newItem]);
    setNewItemName('');
  };

  const handleRemoveCustomItem = (index: number) => {
    setCustomItems(customItems.filter((_, idx) => idx !== index));
  };

  // Contract Financial Calculations
  const contractFinancials = useMemo(() => {
    let subtotal = 0;
    let totalQty = 0;
    const items: ContractItem[] = [];

    selectedOrders.forEach((o) => {
      const qty = o.deliveredQty > 0 ? o.deliveredQty : o.orderQty;
      const amount = o.actualTotal > 0 ? o.actualTotal : o.estimatedTotal;
      subtotal += amount;
      totalQty += qty;
      items.push({
        orderId: o.id,
        productName: o.productName,
        material: o.material || 'Tiêu chuẩn',
        color: o.color || 'Theo mẫu',
        size: o.size || 'Đủ size',
        orderQty: qty,
        unitPrice: o.unitPrice,
        totalAmount: amount,
        deliveryDeadline: o.deadline,
      });
    });

    customItems.forEach((c) => {
      subtotal += c.totalAmount;
      totalQty += c.orderQty;
      items.push(c);
    });

    const vatAmount = Math.round(subtotal * vatRate);
    const grandTotal = subtotal + vatAmount;
    const activeDepositPct = contractType === 'HD-03' ? stage1Percent : depositPercent;
    const depositAmount = Math.round((grandTotal * activeDepositPct) / 100);
    const remainingAmount = Math.max(0, grandTotal - depositAmount);

    const autoUnitPriceText =
      items.length === 1
        ? formatNumber(items[0].unitPrice)
        : items.length > 1
        ? 'Theo Phụ lục/Đơn đặt hàng'
        : unitPriceSummaryText;

    return {
      items,
      totalQty,
      subtotal,
      vatAmount,
      grandTotal,
      depositAmount,
      remainingAmount,
      autoUnitPriceText,
    };
  }, [selectedOrders, customItems, vatRate, depositPercent, stage1Percent, contractType, unitPriceSummaryText]);

  if (!isOpen) return null;

  // Helper date formatting
  const getParsedDateObj = (dateStr: string) => {
    try {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        return { year: parts[0], month: parts[1], day: parts[2] };
      }
      const d = new Date(dateStr);
      return {
        year: String(d.getFullYear()),
        month: String(d.getMonth() + 1).padStart(2, '0'),
        day: String(d.getDate()).padStart(2, '0'),
      };
    } catch {
      return { year: '2026', month: '11', day: '01' };
    }
  };

  const signingDateParsed = getParsedDateObj(signingDate);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const finalContract: Contract = {
        id: contractToEdit?.id || `${contractType}-${Date.now()}`,
        contractType,
        contractNumber,
        signingDate,
        signingLocation: signingCity,
        customerCode: isNewCustomer ? 'KH-MỚI' : selectedCustomerCode,
        customerName: isNewCustomer ? companyName : selectedCustomer?.name || companyName,
        companyName,
        representative,
        position,
        address,
        phone,
        email,
        taxCode,
        bankAccount,
        bankName,

        workshopName,
        workshopRep,
        workshopPosition,
        workshopAddress,
        workshopPhone,
        workshopEmail,
        workshopTaxCode,
        workshopBankName,
        workshopAccNo,
        workshopAccHolder,

        items: contractFinancials.items,
        subtotal: contractFinancials.subtotal,
        vatRate,
        vatAmount: contractFinancials.vatAmount,
        grandTotal: contractFinancials.grandTotal,
        depositAmount: contractFinancials.depositAmount,
        remainingAmount: contractFinancials.remainingAmount,
        depositPercent: contractType === 'HD-03' ? stage1Percent : depositPercent,

        materialCheckDays,
        unitPriceSummaryText,
        vatInclusiveText,
        paymentScheduleText,
        inspectionDays,
        stage1Percent,
        stage2Percent,
        stage3Percent,
        stage4Percent,
        paymentAfterDeliveryDays,
        productionDaysText,
        deliveryLocationText,
        expectedDeliveryDateText,
        shippingPayerText,
        warrantyClaimDays,
        disputeResolutionLocation,
        showAppendixTable,

        termsNotes: `[${documentBadgeTitle}] ${termsNotes}`,
        status,
        createdAt: contractToEdit?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await onSaveContract(finalContract);
      setToastMessage(`✅ Đã lưu ${documentBadgeTitle} vào hệ thống!`);
      setTimeout(() => setToastMessage(''), 3000);
      onClose();
    } catch (err: any) {
      console.error('Lỗi lưu hợp đồng:', err);
      setToastMessage(`❌ Lỗi lưu hợp đồng: ${err.message || 'Không thể ghi dữ liệu'}`);
      setTimeout(() => setToastMessage(''), 3500);
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrint = () => {
    const cleanNum = contractNumber.replace(/[^a-zA-Z0-9]/g, '_');
    const fileName = `${contractType}_${cleanNum}_${signingDate}.pdf`;
    printElementSafely(printRef.current, {
      fileName,
      documentTitle: `${documentBadgeTitle} - ${workshopName}`,
      onFallbackToPdf: () => {
        setToastMessage('Lệnh in trực tiếp bị trình duyệt hạn chế, tự động chuyển sang tải PDF...');
        setTimeout(() => setToastMessage(''), 4000);
      },
    });
  };

  const handleCaptureImage = async () => {
    if (!printRef.current) return;
    setIsCapturing(true);
    setToastMessage(`📸 Đang chụp ảnh ${documentBadgeTitle}...`);
    try {
      const dataUrl = await toPng(printRef.current, {
        cacheBust: true,
        backgroundColor: '#ffffff',
        pixelRatio: 2,
        fontEmbedCSS: '',
        skipFonts: true,
      });

      const link = document.createElement('a');
      const cleanNum = contractNumber.replace(/[^a-zA-Z0-9]/g, '_');
      link.download = `${contractType}_${cleanNum}_${signingDate}.png`;
      link.href = dataUrl;
      link.click();

      setToastMessage('✅ Đã tải file ảnh PNG hợp đồng thành công!');
      setTimeout(() => setToastMessage(''), 4000);
    } catch (err) {
      console.error('Lỗi chụp ảnh hợp đồng:', err);
      setToastMessage('❌ Không thể chụp ảnh. Vui lòng thử lại.');
      setTimeout(() => setToastMessage(''), 3000);
    } finally {
      setIsCapturing(false);
    }
  };

  const handleExportPdf = async () => {
    if (!printRef.current) return;
    setIsExporting(true);
    setToastMessage(`📄 Đang xuất file PDF ${documentBadgeTitle}...`);
    try {
      let imgData: string;
      try {
        imgData = await toPng(printRef.current, {
          cacheBust: true,
          backgroundColor: '#ffffff',
          pixelRatio: 2,
          fontEmbedCSS: '',
          skipFonts: true,
        });
      } catch (pngErr) {
        console.warn('Fallback to html2canvas for PDF export:', pngErr);
        const canvas = await html2canvas(printRef.current, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
        });
        imgData = canvas.toDataURL('image/jpeg', 0.98);
      }

      const img = new Image();
      img.src = imgData;
      await new Promise((resolve) => {
        img.onload = resolve;
      });

      const pdf = new jsPDF('p', 'mm', 'a4');
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();
      const imgWidth = pdfWidth;
      const imgHeight = (img.height * pdfWidth) / img.width;

      let heightLeft = imgHeight;
      let position = 0;

      pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
      heightLeft -= pdfHeight;

      while (heightLeft >= 2) {
        position = heightLeft - imgHeight;
        pdf.addPage();
        pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
        heightLeft -= pdfHeight;
      }

      const cleanNum = contractNumber.replace(/[^a-zA-Z0-9]/g, '_');
      pdf.save(`${contractType}_${cleanNum}_${signingDate}.pdf`);
      setToastMessage('✅ Đã xuất và tải file PDF Hợp Đồng thành công!');
      setTimeout(() => setToastMessage(''), 4000);
    } catch (err: any) {
      console.error('Lỗi xuất PDF:', err);
      setToastMessage('❌ Lỗi xuất PDF: Vui lòng dùng In A4 -> "Lưu dạng PDF"!');
      setTimeout(() => setToastMessage(''), 4000);
    } finally {
      setIsExporting(false);
    }
  };

  // Generate Word (.doc) HTML with proper colgroup 2-column tables for Party A & Party B
  const generateWordHtmlContent = () => {
    const itemsHtml = contractFinancials.items
      .map(
        (item, idx) => `
      <tr>
        <td style="border: 1px solid #000000; padding: 5px 6px; font-size: 11.5pt; text-align: center;">${idx + 1}</td>
        <td style="border: 1px solid #000000; padding: 5px 6px; font-size: 11.5pt;">${item.productName}</td>
        <td style="border: 1px solid #000000; padding: 5px 6px; font-size: 11.5pt; text-align: center;">${item.material}</td>
        <td style="border: 1px solid #000000; padding: 5px 6px; font-size: 11.5pt; text-align: center;">${item.color} / ${item.size}</td>
        <td style="border: 1px solid #000000; padding: 5px 6px; font-size: 11.5pt; text-align: center;">${formatNumber(item.orderQty)}</td>
        <td style="border: 1px solid #000000; padding: 5px 6px; font-size: 11.5pt; text-align: right;">${formatNumber(item.unitPrice)}</td>
        <td style="border: 1px solid #000000; padding: 5px 6px; font-size: 11.5pt; text-align: right; font-weight: bold;">${formatNumber(item.totalAmount)}</td>
      </tr>`
      )
      .join('');

    const appendixTableHtml =
      showAppendixTable && contractFinancials.items.length > 0
        ? `
      <div style="margin-top: 6pt; margin-bottom: 8pt;">
        <table style="width: 100%; border-collapse: collapse; border: 1px solid #000000;">
          <thead>
            <tr style="font-weight: bold; background-color: #f8fafc;">
              <th style="border: 1px solid #000000; padding: 5px 6px; font-size: 11pt; text-align: center; width: 38px;">STT</th>
              <th style="border: 1px solid #000000; padding: 5px 6px; font-size: 11pt; text-align: left;">Mã hàng / Sản phẩm</th>
              <th style="border: 1px solid #000000; padding: 5px 6px; font-size: 11pt; text-align: center;">Chất liệu</th>
              <th style="border: 1px solid #000000; padding: 5px 6px; font-size: 11pt; text-align: center;">Màu / Size</th>
              <th style="border: 1px solid #000000; padding: 5px 6px; font-size: 11pt; text-align: center;">Số lượng</th>
              <th style="border: 1px solid #000000; padding: 5px 6px; font-size: 11pt; text-align: right;">Đơn giá (đồng)</th>
              <th style="border: 1px solid #000000; padding: 5px 6px; font-size: 11pt; text-align: right;">Thành tiền (đồng)</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
            <tr style="font-weight: bold;">
              <td colspan="4" style="border: 1px solid #000000; padding: 5px 6px; font-size: 11.5pt;">TỔNG CỘNG TẠM TÍNH</td>
              <td style="border: 1px solid #000000; padding: 5px 6px; font-size: 11.5pt; text-align: center;">${formatNumber(contractFinancials.totalQty)}</td>
              <td style="border: 1px solid #000000; padding: 5px 6px; font-size: 11.5pt;"></td>
              <td style="border: 1px solid #000000; padding: 5px 6px; font-size: 11.5pt; text-align: right;">${formatNumber(contractFinancials.grandTotal)}</td>
            </tr>
          </tbody>
        </table>
      </div>`
        : '';

    return `<html xmlns:o='urn:schemas-microsoft-com:office:office' 
            xmlns:w='urn:schemas-microsoft-com:office:word' 
            xmlns='http://www.w3.org/TR/REC-html40'>
            <head>
              <meta charset='utf-8'>
              <title>${documentBadgeTitle}</title>
              <!--[if gte mso 9]>
              <xml>
                <w:WordDocument>
                  <w:View>Print</w:View>
                  <w:Zoom>100</w:Zoom>
                  <w:DoNotOptimizeForBrowser/>
                </w:WordDocument>
              </xml>
              <![endif]-->
              <style>
                @page Section1 {
                  size: 595.3pt 841.9pt;
                  margin: 2.0cm 2.0cm 2.0cm 2.0cm;
                }
                div.Section1 { page: Section1; }
                body {
                  font-family: "Times New Roman", Times, serif;
                  font-size: 13pt;
                  line-height: 1.45;
                  color: #000000;
                }
                p {
                  font-family: "Times New Roman", Times, serif;
                  font-size: 13pt;
                  line-height: 1.45;
                  margin-top: 3pt;
                  margin-bottom: 3pt;
                  text-align: justify;
                }
                h2 {
                  font-family: "Times New Roman", Times, serif;
                  font-size: 15.5pt;
                  font-weight: bold;
                  text-align: center;
                  margin: 8pt 0 2pt 0;
                  text-transform: uppercase;
                }
                h3 {
                  font-family: "Times New Roman", Times, serif;
                  font-size: 13pt;
                  font-weight: bold;
                  text-align: center;
                  margin: 0;
                  text-transform: uppercase;
                }
                h4 {
                  font-family: "Times New Roman", Times, serif;
                  font-size: 13pt;
                  font-weight: bold;
                  margin-top: 9pt;
                  margin-bottom: 2pt;
                }
                .party-table {
                  width: 100%;
                  border-collapse: collapse;
                  border: none;
                  margin-bottom: 6pt;
                }
                .party-table td {
                  font-family: "Times New Roman", Times, serif;
                  font-size: 13pt;
                  line-height: 1.4;
                  vertical-align: top;
                  padding: 2pt 8pt 2pt 0;
                  text-align: left;
                  border: none;
                }
              </style>
            </head>
            <body>
              <div class="Section1">
                <div style="text-align: center; margin-bottom: 10pt;">
                  <h3>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</h3>
                  <p style="text-align: center; font-weight: bold; margin: 2pt 0 2pt 0;">Độc lập – Tự do – Hạnh phúc</p>
                  <p style="text-align: center; margin: 0 0 8pt 0;">---o0o---</p>
                  <h2>${documentTitle}</h2>
                  <p style="text-align: center; font-weight: bold; margin: 2pt 0 6pt 0;">Số: ${contractNumber}</p>
                </div>

                <p style="margin-bottom: 8pt; text-align: left;">Hôm nay, ngày ${signingDateParsed.day} tháng ${signingDateParsed.month} năm ${signingDateParsed.year}, tại ${signingCity || '....................'}, chúng tôi gồm:</p>

                <!-- BÊN A -->
                <p style="font-weight: bold; text-align: left; margin-top: 6pt; margin-bottom: 3pt;">
                  BÊN A (BÊN ĐẶT HÀNG/BÊN MUA): ${companyName || representative || '............................................................'}
                </p>
                <table class="party-table">
                  <colgroup>
                    <col style="width: 46%;" />
                    <col style="width: 54%;" />
                  </colgroup>
                  <tbody>
                    <tr>
                      <td style="width: 46%;"><strong>Mã số doanh nghiệp/MST:</strong> ${taxCode || '....................'}</td>
                      <td style="width: 54%;"><strong>Địa chỉ:</strong> ${address || '........................................'}</td>
                    </tr>
                    <tr>
                      <td style="width: 46%;"><strong>Đại diện:</strong> ${representative || '....................'}</td>
                      <td style="width: 54%;"><strong>Chức vụ:</strong> ${position || '....................'}</td>
                    </tr>
                    <tr>
                      <td style="width: 46%;"><strong>Điện thoại:</strong> ${phone || '....................'}</td>
                      <td style="width: 54%;"><strong>Email:</strong> ${email || '....................'}</td>
                    </tr>
                    <tr>
                      <td style="width: 46%;"><strong>Tài khoản:</strong> ${bankAccount || '....................'}</td>
                      <td style="width: 54%;"><strong>Ngân hàng:</strong> ${bankName || '....................'}</td>
                    </tr>
                  </tbody>
                </table>

                <!-- BÊN B -->
                <p style="font-weight: bold; text-align: left; margin-top: 8pt; margin-bottom: 3pt;">
                  BÊN B (BÊN NHẬN): ${workshopName || '............................................................'}
                </p>
                <table class="party-table">
                  <colgroup>
                    <col style="width: 46%;" />
                    <col style="width: 54%;" />
                  </colgroup>
                  <tbody>
                    <tr>
                      <td style="width: 46%;"><strong>Mã số doanh nghiệp/MST:</strong> ${workshopTaxCode || '....................'}</td>
                      <td style="width: 54%;"><strong>Địa chỉ trụ sở:</strong> ${workshopAddress || '........................................'}</td>
                    </tr>
                    <tr>
                      <td style="width: 46%;"><strong>Đại diện:</strong> ${workshopRep || '....................'}</td>
                      <td style="width: 54%;"><strong>Chức vụ:</strong> ${workshopPosition || '....................'}</td>
                    </tr>
                    <tr>
                      <td style="width: 46%;"><strong>Điện thoại:</strong> ${workshopPhone || '....................'}</td>
                      <td style="width: 54%;"><strong>Email:</strong> ${workshopEmail || '....................'}</td>
                    </tr>
                    <tr>
                      <td style="width: 46%;"><strong>Tài khoản:</strong> ${workshopAccNo || '....................'}</td>
                      <td style="width: 54%;"><strong>Ngân hàng:</strong> ${workshopBankName || '....................'}</td>
                    </tr>
                  </tbody>
                </table>

                <p style="margin-top: 6pt; margin-bottom: 6pt; font-style: italic;">Sau khi trao đổi, hai bên thống nhất ký kết với các điều khoản sau:</p>

                ${
                  contractType === 'HD-02'
                    ? `
                <h4>Điều 1. Sản phẩm và công việc</h4>
                <p>Bên A đặt Bên B gia công sản phẩm may mặc theo mẫu, tài liệu kỹ thuật và tiêu chuẩn được duyệt. Danh mục mã hàng, chất liệu, màu, size, số lượng, đơn giá gia công, công đoạn thực hiện và ngày giao được ghi tại Phụ lục/Đơn đặt hàng.</p>
                ${appendixTableHtml}

                <h4>Điều 2. Nguyên phụ liệu do Bên A cung cấp</h4>
                <p>Bên A giao nguyên phụ liệu theo bảng kê, đúng chủng loại, chất lượng, số lượng và thời hạn. Hai bên lập Phiếu giao nhận ghi rõ đơn vị tính, số lượng thực nhận, tình trạng, sai lệch và hình ảnh nếu cần. Bên B chỉ sử dụng vật tư cho đơn hàng; không tự ý chuyển mục đích, bán, cầm cố hoặc giao cho bên thứ ba.</p>

                <h4>Điều 3. Kiểm tra vật tư và định mức</h4>
                <p>Trong vòng <strong>${materialCheckDays || '......'}</strong> ngày từ khi nhận, Bên B thông báo thiếu hụt, sai quy cách hoặc lỗi vật tư có thể nhận biết bằng kiểm tra thông thường. Định mức tiêu hao, tỷ lệ hao hụt được hai bên chốt tại phụ lục. Hao hụt vượt định mức do lỗi quản lý/sản xuất của bên nào thì bên đó chịu trách nhiệm theo biên bản xác minh.</p>

                <h4>Điều 4. Mẫu duyệt và sản xuất</h4>
                <p>Bên A cung cấp mẫu chuẩn hoặc duyệt mẫu đầu chuyền trước sản xuất đại trà. Bên B không chịu trách nhiệm đối với sai lệch bắt nguồn từ mẫu/tài liệu do Bên A cung cấp nếu đã cảnh báo bằng văn bản hoặc sai lệch không thể phát hiện hợp lý. Việc sản xuất đại trà chỉ bắt đầu sau khi mẫu và thông số được xác nhận.</p>

                <h4>Điều 5. Thù lao gia công và thanh toán</h4>
                <p>Đơn giá gia công: <strong>${contractFinancials.autoUnitPriceText || '............'}</strong> đồng/sản phẩm (<strong>${vatInclusiveText}</strong>). Tổng giá trị tạm tính: <strong>${formatNumber(contractFinancials.grandTotal)}</strong> đồng. Lịch thanh toán: <strong>${paymentScheduleText || '............'}</strong>; hồ sơ thanh toán gồm hóa đơn/chứng từ hợp lệ và biên bản giao nhận/nghiệm thu theo thỏa thuận.</p>

                <h4>Điều 6. Kiểm tra, nghiệm thu và hàng lỗi</h4>
                <p>Tiêu chí nghiệm thu gồm ngoại quan, đường may, thông số, màu sắc, phụ liệu, nhãn, đóng gói và tỷ lệ lỗi được quy định tại phụ lục. Bên A kiểm tra trong <strong>${inspectionDays || '......'}</strong> ngày. Hàng lỗi được phân loại: lỗi do gia công; lỗi do vật tư/mẫu/chỉ dẫn; lỗi phát sinh sau bàn giao. Phương án xử lý, thời hạn khắc phục, chi phí vận chuyển và chi phí sửa được xác định theo nguyên nhân và biên bản hai bên.</p>

                <h4>Điều 7. Bàn giao vật tư dư, phế liệu và thành phẩm</h4>
                <p>Sau khi hoàn thành, Bên B bàn giao thành phẩm, vật tư dư, phế liệu, bán thành phẩm, khuôn/rập/tài sản của Bên A theo bảng đối chiếu. Việc xử lý vật tư dư, phế liệu, hàng lỗi và hàng mẫu chỉ được thực hiện theo chỉ dẫn bằng văn bản của chủ sở hữu.</p>

                <h4>Điều 8. Bảo quản và rủi ro</h4>
                <p>Bên B bảo quản vật tư, bán thành phẩm và tài sản nhận từ Bên A với sự cẩn trọng hợp lý. Nếu mất mát/hư hỏng do lỗi của Bên B, Bên B chịu trách nhiệm theo giá trị và phạm vi thiệt hại được chứng minh; trường hợp bất khả kháng xử lý theo pháp luật và thỏa thuận.</p>

                <h4>Điều 9. Bảo mật và sở hữu trí tuệ</h4>
                <p>Bên B không tiết lộ mẫu, rập, thông số, giá, thông tin khách hàng; không sản xuất dư hoặc bán hàng mang nhãn hiệu của Bên A nếu chưa được đồng ý. Bên A bảo đảm quyền sử dụng hợp pháp đối với nhãn hiệu, mẫu và tài liệu cung cấp.</p>

                <h4>Điều 10. Điều khoản chung</h4>
                <p>Các điều khoản về thay đổi đơn hàng, phạt vi phạm, bồi thường, bất khả kháng, tạm ngừng, chấm dứt và giải quyết tranh chấp áp dụng theo Hợp đồng nguyên tắc hoặc được ghi cụ thể tại đây. Hợp đồng có hiệu lực từ ngày ký.</p>
                `
                    : `
                <h4>Điều 1. Phạm vi cung cấp</h4>
                <p>Bên A đặt Bên B tổ chức sản xuất và cung ứng thành phẩm may mặc trọn gói, có thể bao gồm tư vấn vật liệu, mua vải/phụ liệu, giác sơ đồ, cắt, may, hoàn thiện, kiểm tra chất lượng, đóng gói và giao hàng. Phạm vi cụ thể theo phụ lục đơn hàng.</p>
                ${appendixTableHtml}

                <h4>Điều 2. Mô tả hàng hóa và tiêu chuẩn</h4>
                <p>Mỗi mã hàng phải có mô tả, hình ảnh/mẫu chuẩn, bảng thông số và dung sai, chất liệu, định lượng, màu, phụ liệu, nhãn mác, quy cách đóng gói, size breakdown, số lượng và tiêu chí nghiệm thu. Mẫu được hai bên ký/đóng dấu hoặc xác nhận điện tử.</p>

                <h4>Điều 3. Giá trọn gói và điều chỉnh giá</h4>
                <p>Giá được xác định theo đơn giá/sản phẩm hoặc tổng giá trị đơn hàng, ghi rõ đã/chưa bao gồm thuế GTGT, vận chuyển, đóng gói và chi phí khác (Tổng giá trị tạm tính: <strong>${formatNumber(contractFinancials.grandTotal)} đồng</strong> - <strong>${vatInclusiveText}</strong>). Giá vật tư có thể điều chỉnh nếu biến động đầu vào hoặc thay đổi yêu cầu; mọi điều chỉnh phải được Bên A chấp thuận bằng văn bản trước khi thực hiện.</p>

                <h4>Điều 4. Tạm ứng và thanh toán</h4>
                <p>Bên A thanh toán: tạm ứng <strong>${stage1Percent}%</strong> khi xác nhận đơn hàng; đợt <strong>${stage2Percent}%</strong> khi hoàn tất mua vật tư/mẫu; đợt <strong>${stage3Percent}%</strong> khi hoàn thành sản xuất; còn lại <strong>${stage4Percent}%</strong> sau nghiệm thu/giao hàng trong <strong>${paymentAfterDeliveryDays || '......'}</strong> ngày. Bên B xuất hóa đơn theo quy định pháp luật và thời điểm lập hóa đơn phù hợp giao dịch.</p>

                <h4>Điều 5. Tiến độ và điều kiện bắt đầu</h4>
                <p>Thời gian sản xuất dự kiến <strong>${productionDaysText || '......'}</strong> ngày làm việc kể từ khi nhận tạm ứng, chốt mẫu/thông số và các phê duyệt cần thiết. Tiến độ được điều chỉnh tương ứng nếu Bên A chậm duyệt mẫu, thay đổi yêu cầu, chậm thanh toán hoặc có sự kiện miễn trách nhiệm.</p>

                <h4>Điều 6. Kiểm soát chất lượng</h4>
                <p>Bên B kiểm tra vật tư đầu vào, mẫu đầu chuyền, bán thành phẩm và thành phẩm trước giao. Bên A có thể cử người kiểm tra theo lịch đã thống nhất nhưng không làm gián đoạn bất hợp lý hoạt động sản xuất. Tiêu chuẩn nghiệm thu, AQL/tỷ lệ lỗi (nếu áp dụng), dung sai thông số và quy trình xử lý hàng không phù hợp phải ghi tại phụ lục.</p>

                <h4>Điều 7. Giao hàng và chuyển quyền sở hữu/rủi ro</h4>
                <p>Giao tại <strong>${deliveryLocationText || '....................'}</strong>, thời gian dự kiến <strong>${expectedDeliveryDateText || '....................'}</strong>; chi phí vận chuyển do <strong>${shippingPayerText || '............'}</strong> chịu. Quyền sở hữu và rủi ro chuyển giao tại thời điểm nghiệm thu bàn giao. Hai bên ký biên bản giao nhận/phiếu giao hàng, ghi nhận số kiện, số lượng, tình trạng bao bì và sai lệch.</p>

                <h4>Điều 8. Bảo hành/khắc phục</h4>
                <p>Thời hạn tiếp nhận khiếu nại về lỗi sản xuất là <strong>${warrantyClaimDays || '......'}</strong> ngày kể từ ngày giao. Bên A gửi thông báo kèm chứng cứ và giữ nguyên hiện trạng hàng lỗi để xác minh. Bên B sửa chữa, thay thế, giảm giá hoặc hoàn trả phần giá trị tương ứng tùy mức độ và nguyên nhân; không áp dụng cho hao mòn, sử dụng sai hướng dẫn hoặc tác động bên ngoài sau khi giao.</p>

                <h4>Điều 9. Quyền sở hữu trí tuệ và hàng dư</h4>
                <p>Bên A cam kết có quyền hợp pháp đối với nhãn hiệu, thiết kế và nội dung yêu cầu sản xuất. Bên B không được sử dụng hình ảnh, nhãn hiệu hoặc sản xuất vượt số lượng nếu không có chấp thuận. Quyền sở hữu đối với rập, mẫu phát triển, file thiết kế và vật tư mua riêng được ghi tại phụ lục.</p>

                <h4>Điều 10. Chấm dứt và giải quyết tranh chấp</h4>
                <p>Nếu Bên A hủy đơn sau khi Bên B đã mua vật tư hoặc triển khai sản xuất, hai bên đối soát chi phí thực tế hợp lý, hàng dở dang và vật tư đặt riêng; cách xử lý phải tuân thủ thỏa thuận và pháp luật. Tranh chấp ưu tiên thương lượng, sau đó giải quyết tại <strong>${disputeResolutionLocation || '....................'}</strong> theo thỏa thuận.</p>
                `
                }

                <table style="width: 100%; border: none; border-collapse: collapse; margin-top: 28pt; margin-bottom: 20pt;">
                  <tbody>
                    <tr>
                      <td style="width: 50%; text-align: center; vertical-align: top; border: none;">
                        <p style="font-weight: bold; text-transform: uppercase; margin: 0 0 4pt 0; text-align: center;">ĐẠI DIỆN BÊN A</p>
                        <p style="font-size: 11pt; font-style: italic; margin: 0 0 70pt 0; text-align: center;">(Ký, ghi rõ họ tên, chức vụ và đóng dấu nếu có)</p>
                        <p style="font-weight: bold; margin: 0; text-align: center;">${representative}</p>
                      </td>
                      <td style="width: 50%; text-align: center; vertical-align: top; border: none;">
                        <p style="font-weight: bold; text-transform: uppercase; margin: 0 0 4pt 0; text-align: center;">ĐẠI DIỆN BÊN B</p>
                        <p style="font-size: 11pt; font-style: italic; margin: 0 0 70pt 0; text-align: center;">(Ký, ghi rõ họ tên, chức vụ và đóng dấu nếu có)</p>
                        <p style="font-weight: bold; margin: 0; text-align: center;">${workshopRep}</p>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </body>
            </html>`;
  };

  const handleExportWord = () => {
    setIsExporting(true);
    setToastMessage(`📝 Đang xuất file Word (.doc) ${documentBadgeTitle}...`);
    try {
      const html = generateWordHtmlContent();
      const blob = new Blob(['\ufeff', html], {
        type: 'application/msword;charset=utf-8',
      });

      const cleanNum = contractNumber.replace(/[^a-zA-Z0-9]/g, '_');
      const fileName = `${contractType}_${cleanNum}_${signingDate}.doc`;

      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(link.href);

      setToastMessage(`✅ Đã xuất file Word (.doc) ${documentBadgeTitle} thành công!`);
      setTimeout(() => setToastMessage(''), 4000);
    } catch (err: any) {
      console.error('Lỗi xuất Word:', err);
      setToastMessage('❌ Lỗi xuất Word: Vui lòng thử lại.');
      setTimeout(() => setToastMessage(''), 3000);
    } finally {
      setIsExporting(false);
    }
  };

  const generateZaloSummary = () => {
    return `📄 ${documentBadgeTitle}
Số: ${contractNumber} | Ngày ký: ${signingDate} | Tại: ${signingCity}
------------------------------------------
BÊN A (BÊN ĐẶT HÀNG/BÊN MUA): ${companyName || representative}
Đại diện: ${representative} (${position}) | SĐT: ${phone}
BÊN B (BÊN NHẬN): ${workshopName}
Đại diện: ${workshopRep} (${workshopPosition}) | SĐT: ${workshopPhone}
------------------------------------------
DANH MỤC SẢN PHẨM (${contractFinancials.items.length} mã hàng):
${contractFinancials.items
  .map(
    (i, idx) =>
      `${idx + 1}. ${i.productName} (${i.material}, Size ${i.size}) - SL: ${formatNumber(i.orderQty)} SP x ${formatNumber(
        i.unitPrice
      )} đ = ${formatNumber(i.totalAmount)} đ`
  )
  .join('\n')}
------------------------------------------
👉 TỔNG GIÁ TRỊ TẠM TÍNH: ${formatNumber(contractFinancials.grandTotal)} đồng
(Bằng chữ: ${numberToVietnameseWords(contractFinancials.grandTotal)})
👉 Tạm ứng (${contractType === 'HD-03' ? stage1Percent : depositPercent}%): ${formatNumber(contractFinancials.depositAmount)} đồng
👉 Còn lại thanh toán: ${formatNumber(contractFinancials.remainingAmount)} đồng
------------------------------------------
TÀI KHOẢN BÊN B: ${workshopAccNo} (${workshopAccHolder}) - ${workshopBankName}`;
  };

  const handleCopyZalo = async () => {
    const text = generateZaloSummary();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setToastMessage('📋 Đã sao chép nội dung tóm tắt hợp đồng để gửi Zalo!');
      setTimeout(() => setCopied(false), 3000);
      setTimeout(() => setToastMessage(''), 4000);
    } catch {
      setToastMessage('⚠️ Không thể tự động chép tin nhắn.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl max-h-[95vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Toast Alert */}
        {toastMessage && (
          <div className="bg-emerald-600 text-white text-xs py-2 px-4 text-center font-medium shadow-inner animate-in fade-in shrink-0 no-print flex items-center justify-center gap-2">
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Modal Top Control Header */}
        <div className="p-3.5 sm:p-4 bg-slate-900 text-white flex items-center justify-between no-print shrink-0 flex-wrap gap-2.5 border-b border-slate-800">
          <div className="flex items-center gap-3 flex-wrap">
            {/* Instant Template Switcher: HD-02 vs HD-03 */}
            <div className="bg-slate-800 p-1 rounded-xl flex items-center border border-slate-700 text-xs">
              <button
                type="button"
                onClick={() => handleSwitchContractType('HD-02')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  contractType === 'HD-02'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
                }`}
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>HD-02. HỢP ĐỒNG MAY GIA CÔNG</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchContractType('HD-03')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  contractType === 'HD-03'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
                }`}
              >
                <PackageCheck className="w-3.5 h-3.5" />
                <span>HD-03. HỢP ĐỒNG SẢN XUẤT TRỌN GÓI</span>
              </button>
            </div>

            <span className="bg-slate-800 border border-slate-700 text-blue-300 text-xs px-2.5 py-1 rounded-lg font-mono font-bold">
              Số: {contractNumber}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* View Tab Switcher */}
            <div className="bg-slate-800 p-1 rounded-xl flex items-center border border-slate-700 text-xs mr-1">
              <button
                type="button"
                onClick={() => setActiveTab('form')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'form'
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Điền / Sửa thông tin</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'preview'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <FileSignature className="w-3.5 h-3.5" />
                <span>Xem Bản Hợp Đồng A4</span>
              </button>
            </div>

            <button
              onClick={handleExportWord}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
            >
              <FileType className="w-3.5 h-3.5" />
              <span>Xuất Word (.doc)</span>
            </button>

            <button
              onClick={handleExportPdf}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Xuất PDF</span>
            </button>

            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-bold transition-colors border border-slate-700 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>In A4</span>
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors ml-1 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 no-print-scroll bg-slate-100">
          {activeTab === 'form' ? (
            /* FORM EDITOR VIEW - CLEAN 2-COLUMN ALIGNED CARDS MATCHING THE CONTRACT */
            <div className="space-y-5 text-xs font-sans max-w-5xl mx-auto">
              {/* Card 0: Chọn Mẫu Hợp Đồng & Thông Tin Ký Kết */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3.5">
                <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-2.5">
                  <FileText className="w-4 h-4 text-blue-600" />
                  <span>Chọn Mẫu Hợp Đồng & Thông Tin Ký Kết</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Mẫu Hợp Đồng Chuẩn:</label>
                    <select
                      value={contractType}
                      onChange={(e) => handleSwitchContractType(e.target.value as 'HD-02' | 'HD-03')}
                      className="w-full px-3 py-2 border border-blue-300 rounded-xl bg-blue-50/50 font-bold text-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="HD-02">HD-02. HỢP ĐỒNG MAY GIA CÔNG</option>
                      <option value="HD-03">HD-03. HỢP ĐỒNG SẢN XUẤT TRỌN GÓI</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Số Hợp Đồng:</label>
                    <input
                      type="text"
                      value={contractNumber}
                      onChange={(e) => setContractNumber(e.target.value)}
                      placeholder={contractType === 'HD-02' ? '01/2026/GC' : '01/2026/TG'}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono font-bold text-blue-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Ngày Ký Kết:</label>
                    <input
                      type="date"
                      value={signingDate}
                      onChange={(e) => {
                        setSigningDate(e.target.value);
                        setExpectedDeliveryDateText(calculateDefaultDeliveryDate(e.target.value));
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Tại Địa Điểm:</label>
                    <input
                      type="text"
                      value={signingCity}
                      onChange={(e) => setSigningCity(e.target.value)}
                      placeholder="VD: TP. Hồ Chí Minh"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              </div>

              {/* Card 1: BÊN A (BÊN ĐẶT HÀNG/BÊN MUA) */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-blue-600" />
                    <span>1. BÊN A (BÊN ĐẶT HÀNG/BÊN MUA)</span>
                  </h4>

                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setIsNewCustomer(false)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all ${
                        !isNewCustomer ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Chọn khách có sẵn
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsNewCustomer(true);
                        setCompanyName('');
                        setRepresentative('');
                        setAddress('');
                        setPhone('');
                        setTaxCode('');
                        setEmail('');
                        setBankAccount('');
                        setBankName('');
                      }}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 ${
                        isNewCustomer ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Nhập mới / Để trống</span>
                    </button>
                  </div>
                </div>

                {!isNewCustomer && customers.length > 0 && (
                  <div className="bg-blue-50/50 p-3 rounded-xl border border-blue-100 flex items-center gap-3 flex-wrap">
                    <span className="font-bold text-blue-900">Chọn khách hàng (Bên A):</span>
                    <select
                      value={selectedCustomerCode}
                      onChange={(e) => setSelectedCustomerCode(e.target.value)}
                      className="px-3 py-1.5 border border-blue-300 rounded-xl bg-white font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 flex-1 max-w-md"
                    >
                      {customers.map((c, idx) => (
                        <option key={`cust-${c.id}-${idx}`} value={c.id}>
                          {c.name} ({c.id})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Exact 2-Column Form Layout matching the Contract Lines */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3.5">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      BÊN A (BÊN ĐẶT HÀNG/BÊN MUA):
                    </label>
                    <input
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Nhập tên Công ty / Đơn vị / Khách hàng Bên A"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {/* Row 1: MST | Địa chỉ */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Mã số doanh nghiệp/MST:</label>
                    <input
                      type="text"
                      value={taxCode}
                      onChange={(e) => setTaxCode(e.target.value)}
                      placeholder="MST / CCCD"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Địa chỉ:</label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Địa chỉ Bên A"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {/* Row 2: Đại diện | Chức vụ */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Đại diện:</label>
                    <input
                      type="text"
                      value={representative}
                      onChange={(e) => setRepresentative(e.target.value)}
                      placeholder="Họ tên người đại diện"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Chức vụ:</label>
                    <input
                      type="text"
                      value={position}
                      onChange={(e) => setPosition(e.target.value)}
                      placeholder="VD: Giám Đốc"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {/* Row 3: Điện thoại | Email */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Điện thoại:</label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Số điện thoại"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Email:</label>
                    <input
                      type="text"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email liên hệ"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {/* Row 4: Tài khoản | Ngân hàng */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Tài khoản:</label>
                    <input
                      type="text"
                      value={bankAccount}
                      onChange={(e) => setBankAccount(e.target.value)}
                      placeholder="Số tài khoản ngân hàng"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Ngân hàng:</label>
                    <input
                      type="text"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="Tên ngân hàng & Chi nhánh"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              </div>

              {/* Card 2: BÊN B (BÊN NHẬN) */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-indigo-600" />
                    <span>2. BÊN B (BÊN NHẬN)</span>
                  </h4>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setWorkshopName(WORKSHOP_INFO.name);
                        setWorkshopRep(WORKSHOP_INFO.rep);
                        setWorkshopPosition(WORKSHOP_INFO.position);
                        setWorkshopAddress(WORKSHOP_INFO.address);
                        setWorkshopPhone(WORKSHOP_INFO.phone);
                        setWorkshopTaxCode(WORKSHOP_INFO.taxCode);
                        setWorkshopBankName(WORKSHOP_INFO.bankName);
                        setWorkshopAccNo(WORKSHOP_INFO.accNo);
                        setWorkshopAccHolder(WORKSHOP_INFO.accHolder);
                      }}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg"
                    >
                      Mặc định: Thiên Ân
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWorkshopName('CÔNG TY TNHH/CỔ PHẦN ARDEN');
                      }}
                      className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold rounded-lg"
                    >
                      Đặt tên: ARDEN
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3.5">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      BÊN B (BÊN NHẬN):
                    </label>
                    <input
                      type="text"
                      value={workshopName}
                      onChange={(e) => setWorkshopName(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {/* Row 1: MST | Địa chỉ trụ sở */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Mã số doanh nghiệp/MST:</label>
                    <input
                      type="text"
                      value={workshopTaxCode}
                      onChange={(e) => setWorkshopTaxCode(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Địa chỉ trụ sở:</label>
                    <input
                      type="text"
                      value={workshopAddress}
                      onChange={(e) => setWorkshopAddress(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {/* Row 2: Đại diện | Chức vụ */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Đại diện:</label>
                    <input
                      type="text"
                      value={workshopRep}
                      onChange={(e) => setWorkshopRep(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Chức vụ:</label>
                    <input
                      type="text"
                      value={workshopPosition}
                      onChange={(e) => setWorkshopPosition(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {/* Row 3: Điện thoại | Email */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Điện thoại:</label>
                    <input
                      type="text"
                      value={workshopPhone}
                      onChange={(e) => setWorkshopPhone(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Email:</label>
                    <input
                      type="text"
                      value={workshopEmail}
                      onChange={(e) => setWorkshopEmail(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {/* Row 4: Tài khoản | Ngân hàng */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Tài khoản:</label>
                    <input
                      type="text"
                      value={workshopAccNo}
                      onChange={(e) => setWorkshopAccNo(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Ngân hàng:</label>
                    <input
                      type="text"
                      value={workshopBankName}
                      onChange={(e) => setWorkshopBankName(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              </div>

              {/* Card 3: Điền Thông Tin Các Điều Khoản */}
              <div className="bg-white p-5 rounded-2xl border border-blue-200 shadow-xs space-y-4">
                <h4 className="font-bold text-blue-900 text-xs uppercase tracking-wider flex items-center gap-2 border-b border-blue-100 pb-2.5">
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                  <span>3. Điền Thông Tin Các Điều Khoản ({documentBadgeTitle})</span>
                </h4>

                {contractType === 'HD-02' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Điều 3 - Thời hạn kiểm tra vật tư (ngày):
                      </label>
                      <input
                        type="text"
                        value={materialCheckDays}
                        onChange={(e) => setMaterialCheckDays(e.target.value)}
                        placeholder="VD: 03"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Điều 5 - Thuế GTGT:
                      </label>
                      <select
                        value={vatInclusiveText}
                        onChange={(e) => setVatInclusiveText(e.target.value as any)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="chưa gồm thuế GTGT">chưa gồm thuế GTGT</option>
                        <option value="đã gồm thuế GTGT">đã gồm thuế GTGT</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Điều 6 - Thời hạn Bên A kiểm tra hàng (ngày):
                      </label>
                      <input
                        type="text"
                        value={inspectionDays}
                        onChange={(e) => setInspectionDays(e.target.value)}
                        placeholder="VD: 05"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Điều 5 - Tỷ lệ tạm ứng cọc (%):
                      </label>
                      <select
                        value={depositPercent}
                        onChange={(e) => {
                          const pct = Number(e.target.value);
                          setDepositPercent(pct);
                          setPaymentScheduleText(
                            pct > 0
                              ? `Tạm ứng ${pct}% ngay khi ký hợp đồng, thanh toán ${100 - pct}% còn lại sau khi nghiệm thu bàn giao`
                              : 'Thanh toán 100% sau khi nghiệm thu bàn giao'
                          );
                        }}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        <option value={50}>Tạm ứng 50%</option>
                        <option value={30}>Tạm ứng 30%</option>
                        <option value={70}>Tạm ứng 70%</option>
                        <option value={0}>0% (Thanh toán khi giao)</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-slate-700 mb-1">
                        Điều 5 - Nội dung Lịch thanh toán:
                      </label>
                      <input
                        type="text"
                        value={paymentScheduleText}
                        onChange={(e) => setPaymentScheduleText(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-indigo-50/50 p-3.5 rounded-xl border border-indigo-100">
                      <div>
                        <label className="block font-semibold text-indigo-950 mb-1 text-[11px]">
                          Điều 4 - Tạm ứng (%):
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={stage1Percent}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setStage1Percent(v);
                            setDepositPercent(v);
                            setStage4Percent(Math.max(0, 100 - v - stage2Percent - stage3Percent));
                          }}
                          className="w-full px-2.5 py-1.5 border border-indigo-300 rounded-lg bg-white font-bold text-indigo-900"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-indigo-950 mb-1 text-[11px]">
                          Đợt mua vật tư/mẫu (%):
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={stage2Percent}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setStage2Percent(v);
                            setStage4Percent(Math.max(0, 100 - stage1Percent - v - stage3Percent));
                          }}
                          className="w-full px-2.5 py-1.5 border border-indigo-300 rounded-lg bg-white font-bold text-indigo-900"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-indigo-950 mb-1 text-[11px]">
                          Đợt xong SX (%):
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={stage3Percent}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setStage3Percent(v);
                            setStage4Percent(Math.max(0, 100 - stage1Percent - stage2Percent - v));
                          }}
                          className="w-full px-2.5 py-1.5 border border-indigo-300 rounded-lg bg-white font-bold text-indigo-900"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-indigo-950 mb-1 text-[11px]">
                          Còn lại khi giao (%):
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={stage4Percent}
                          onChange={(e) => setStage4Percent(Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 border border-indigo-300 rounded-lg bg-white font-bold text-rose-700"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-indigo-950 mb-1 text-[11px]">
                          Thanh toán trong (ngày):
                        </label>
                        <input
                          type="text"
                          value={paymentAfterDeliveryDays}
                          onChange={(e) => setPaymentAfterDeliveryDays(e.target.value)}
                          placeholder="07"
                          className="w-full px-2.5 py-1.5 border border-indigo-300 rounded-lg bg-white font-bold text-indigo-900"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Điều 5 - Thời gian SX dự kiến (ngày làm việc):
                        </label>
                        <input
                          type="text"
                          value={productionDaysText}
                          onChange={(e) => setProductionDaysText(e.target.value)}
                          placeholder="VD: 14"
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-indigo-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Điều 7 - Thời gian giao dự kiến:
                        </label>
                        <input
                          type="text"
                          value={expectedDeliveryDateText}
                          onChange={(e) => setExpectedDeliveryDateText(e.target.value)}
                          placeholder="VD: 20/11/2026"
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Điều 7 - Chi phí vận chuyển do ai chịu:
                        </label>
                        <input
                          type="text"
                          value={shippingPayerText}
                          onChange={(e) => setShippingPayerText(e.target.value)}
                          placeholder="VD: Bên A"
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-700 mb-1">
                          Điều 7 - Địa điểm giao hàng (Giao tại):
                        </label>
                        <input
                          type="text"
                          value={deliveryLocationText}
                          onChange={(e) => setDeliveryLocationText(e.target.value)}
                          placeholder="Địa chỉ kho nhận hàng"
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Điều 8 - Thời hạn khiếu nại lỗi (ngày):
                        </label>
                        <input
                          type="text"
                          value={warrantyClaimDays}
                          onChange={(e) => setWarrantyClaimDays(e.target.value)}
                          placeholder="VD: 07"
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-indigo-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block font-semibold text-slate-700 mb-1">
                          Điều 10 - Cơ quan giải quyết tranh chấp:
                        </label>
                        <input
                          type="text"
                          value={disputeResolutionLocation}
                          onChange={(e) => setDisputeResolutionLocation(e.target.value)}
                          placeholder="VD: Tòa án nhân dân có thẩm quyền tại TP. Hồ Chí Minh"
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Card 4: Phụ lục / Đơn đặt hàng đính kèm */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-3 flex-wrap">
                    <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                      <CheckSquare className="w-4 h-4 text-blue-600" />
                      <span>4. Phụ Lục / Đơn Đặt Hàng ({contractFinancials.items.length} sản phẩm)</span>
                    </h4>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showAppendixTable}
                        onChange={(e) => setShowAppendixTable(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Hiển thị bảng Phụ lục trong bản in Hợp đồng</span>
                    </label>
                  </div>

                  {!isNewCustomer && customerOrders.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedOrderIds(customerOrders.map((o) => o.id))}
                        className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold rounded-lg border border-blue-200 text-[11px]"
                      >
                        Chọn tất cả ({customerOrders.length} đơn)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedOrderIds([])}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 font-medium rounded-lg text-[11px]"
                      >
                        Bỏ chọn
                      </button>
                    </div>
                  )}
                </div>

                {!isNewCustomer && customerOrders.length > 0 && (
                  <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {customerOrders.map((o, idx) => {
                      const isChecked = selectedOrderIds.includes(o.id);
                      const qty = o.deliveredQty > 0 ? o.deliveredQty : o.orderQty;
                      const amt = o.actualTotal > 0 ? o.actualTotal : o.estimatedTotal;

                      return (
                        <div
                          key={`sys-ord-${o.id}-${idx}`}
                          onClick={() => {
                            if (isChecked) {
                              setSelectedOrderIds(selectedOrderIds.filter((id) => id !== o.id));
                            } else {
                              setSelectedOrderIds([...selectedOrderIds, o.id]);
                            }
                          }}
                          className={`p-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                            isChecked ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            {isChecked ? (
                              <CheckSquare className="w-4 h-4 text-blue-600 shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-300 shrink-0" />
                            )}
                            <div>
                              <span className="font-mono font-bold text-blue-700 mr-2">{o.id}</span>
                              <span className="font-bold text-slate-900">{o.productName}</span>
                              <span className="text-slate-500 ml-2">
                                ({o.material} · Size {o.size})
                              </span>
                            </div>
                          </div>
                          <div className="text-right font-mono">
                            <span className="text-slate-600 mr-3">
                              {formatNumber(qty)} cái x {formatNumber(o.unitPrice)} đ
                            </span>
                            <span className="font-bold text-slate-900">{formatNumber(amt)} VNĐ</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Add Custom Product Row */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 items-end">
                    <div className="col-span-2">
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Tên mã hàng / Sản phẩm
                      </label>
                      <input
                        type="text"
                        placeholder="VD: Áo sơ mi đồng phục"
                        value={newItemName}
                        onChange={(e) => setNewItemName(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Chất liệu</label>
                      <input
                        type="text"
                        placeholder="Kaki / Kate"
                        value={newItemMaterial}
                        onChange={(e) => setNewItemMaterial(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Màu / Size</label>
                      <input
                        type="text"
                        placeholder="Trắng / S,M,L"
                        value={newItemSize}
                        onChange={(e) => setNewItemSize(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Số lượng</label>
                      <input
                        type="number"
                        min={1}
                        value={newItemQty}
                        onChange={(e) => setNewItemQty(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Đơn giá (đ)</label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={newItemUnitPrice}
                        onChange={(e) => setNewItemUnitPrice(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono font-bold text-blue-700"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleAddCustomItem}
                      className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-xs flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Thêm mã hàng vào Phụ lục</span>
                    </button>
                  </div>

                  {customItems.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-200">
                      {customItems.map((c, idx) => (
                        <div
                          key={`custom-${c.orderId}-${idx}`}
                          className="flex items-center justify-between p-2 bg-white rounded-lg border border-blue-200 text-xs"
                        >
                          <div>
                            <span className="font-bold text-slate-900">{c.productName}</span>
                            <span className="text-slate-600 ml-2">
                              ({c.material} - Size: {c.size})
                            </span>
                            <span className="font-mono font-bold text-blue-700 ml-2">
                              {formatNumber(c.orderQty)} SP x {formatNumber(c.unitPrice)} đ ={' '}
                              {formatNumber(c.totalAmount)} đ
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveCustomItem(idx)}
                            className="text-rose-600 hover:text-rose-800 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('preview')}
                  className="px-5 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-xl text-xs transition-colors"
                >
                  Xem Bản Hợp Đồng A4
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving}
                  className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-md transition-colors flex items-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? 'Đang lưu...' : 'Lưu Hợp Đồng'}</span>
                </button>
              </div>
            </div>
          ) : (
            /* OFFICIAL A4 LEGAL CONTRACT PREVIEW - PROPER COLGROUP 2-COLUMN ALIGNED LAYOUT */
            <div className="space-y-4">
              {/* Quick Sub-Toolbar above Paper: Select Customer or Blank Template right from Preview */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-800 bg-white p-3 rounded-xl border border-slate-200 shadow-2xs font-sans max-w-4xl mx-auto">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="flex items-center gap-1.5 uppercase tracking-wide text-blue-900">
                    <FileSignature className="w-4 h-4 text-blue-600" />
                    <span>{documentBadgeTitle}</span>
                  </span>

                  {/* Quick Customer Switcher right on Preview Bar */}
                  <div className="flex items-center gap-1.5 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200">
                    <span className="text-blue-900 font-semibold">Bên A:</span>
                    <select
                      value={isNewCustomer ? '__BLANK__' : selectedCustomerCode}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__BLANK__') {
                          setIsNewCustomer(true);
                          setCompanyName('');
                          setRepresentative('');
                          setAddress('');
                          setPhone('');
                          setTaxCode('');
                          setEmail('');
                          setBankAccount('');
                          setBankName('');
                        } else {
                          setIsNewCustomer(false);
                          setSelectedCustomerCode(val);
                        }
                      }}
                      className="bg-white border border-blue-300 rounded px-2 py-0.5 text-xs font-bold text-slate-900 focus:outline-none"
                    >
                      {customers.map((c, idx) => (
                        <option key={`prev-cust-${c.id}-${idx}`} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                      <option value="__BLANK__">-- Để trống Bên A (In mẫu trắng) --</option>
                    </select>
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showAppendixTable}
                      onChange={(e) => setShowAppendixTable(e.target.checked)}
                      className="rounded text-blue-600"
                    />
                    <span>Kèm bảng Phụ lục</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('form')}
                  className="px-3 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 rounded-lg font-bold flex items-center gap-1 transition-colors cursor-pointer"
                >
                  ✏️ Điền / Sửa chi tiết
                </button>
              </div>

              {/* A4 Paper Container */}
              <div
                ref={printRef}
                style={{
                  fontFamily: '"Times New Roman", Times, serif',
                  fontSize: '13pt',
                  lineHeight: '1.5',
                  backgroundColor: '#ffffff',
                  color: '#000000',
                }}
                className="bg-white p-10 sm:p-14 rounded-2xl border border-slate-300 shadow-md print-container space-y-3 text-black max-w-4xl mx-auto"
              >
                {/* Standard Vietnamese Legal Header */}
                <div className="text-center space-y-1 pb-2">
                  <h3 className="font-bold uppercase text-black" style={{ fontSize: '13pt' }}>
                    CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
                  </h3>
                  <p className="font-bold text-black" style={{ fontSize: '13pt' }}>
                    Độc lập – Tự do – Hạnh phúc
                  </p>
                  <p className="text-black" style={{ fontSize: '12pt' }}>
                    ---o0o---
                  </p>
                  <h2 className="font-bold uppercase text-black pt-3" style={{ fontSize: '16pt' }}>
                    {documentTitle}
                  </h2>
                  <p className="font-bold text-black" style={{ fontSize: '13pt' }}>
                    Số: {contractNumber}
                  </p>
                </div>

                <p className="text-black pt-1" style={{ fontSize: '13pt' }}>
                  Hôm nay, ngày {signingDateParsed.day} tháng {signingDateParsed.month} năm {signingDateParsed.year}, tại{' '}
                  {signingCity || '....................'}, chúng tôi gồm:
                </p>

                {/* BÊN A & BÊN B: Heading <p> OUTSIDE table + <colgroup> inside table so columns NEVER break or duplicate */}
                <div className="space-y-3 text-black pt-1" style={{ fontSize: '13pt' }}>
                  {/* BÊN A */}
                  <div>
                    <p className="font-bold mb-1" style={{ textAlign: 'left' }}>
                      BÊN A (BÊN ĐẶT HÀNG/BÊN MUA):{' '}
                      {companyName || representative || '............................................................'}
                    </p>
                    <table
                      style={{
                        width: '100%',
                        borderCollapse: 'collapse',
                        border: 'none',
                        fontSize: '13pt',
                        lineHeight: '1.45',
                      }}
                    >
                      <colgroup>
                        <col style={{ width: '46%' }} />
                        <col style={{ width: '54%' }} />
                      </colgroup>
                      <tbody>
                        <tr>
                          <td style={{ width: '46%', padding: '2px 12px 2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Mã số doanh nghiệp/MST:</span>{' '}
                            {taxCode || '....................'}
                          </td>
                          <td style={{ width: '54%', padding: '2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Địa chỉ:</span>{' '}
                            {address || '........................................'}
                          </td>
                        </tr>
                        <tr>
                          <td style={{ width: '46%', padding: '2px 12px 2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Đại diện:</span>{' '}
                            {representative || '....................'}
                          </td>
                          <td style={{ width: '54%', padding: '2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Chức vụ:</span>{' '}
                            {position || '....................'}
                          </td>
                        </tr>
                        <tr>
                          <td style={{ width: '46%', padding: '2px 12px 2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Điện thoại:</span>{' '}
                            {phone || '....................'}
                          </td>
                          <td style={{ width: '54%', padding: '2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Email:</span>{' '}
                            {email || '....................'}
                          </td>
                        </tr>
                        <tr>
                          <td style={{ width: '46%', padding: '2px 12px 2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Tài khoản:</span>{' '}
                            {bankAccount || '....................'}
                          </td>
                          <td style={{ width: '54%', padding: '2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Ngân hàng:</span>{' '}
                            {bankName || '....................'}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* BÊN B */}
                  <div className="pt-1">
                    <p className="font-bold mb-1" style={{ textAlign: 'left' }}>
                      BÊN B (BÊN NHẬN): {workshopName || '............................................................'}
                    </p>
                    <table
                      style={{
                        width: '100%',
                        borderCollapse: 'collapse',
                        border: 'none',
                        fontSize: '13pt',
                        lineHeight: '1.45',
                      }}
                    >
                      <colgroup>
                        <col style={{ width: '46%' }} />
                        <col style={{ width: '54%' }} />
                      </colgroup>
                      <tbody>
                        <tr>
                          <td style={{ width: '46%', padding: '2px 12px 2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Mã số doanh nghiệp/MST:</span>{' '}
                            {workshopTaxCode || '....................'}
                          </td>
                          <td style={{ width: '54%', padding: '2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Địa chỉ trụ sở:</span>{' '}
                            {workshopAddress || '........................................'}
                          </td>
                        </tr>
                        <tr>
                          <td style={{ width: '46%', padding: '2px 12px 2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Đại diện:</span>{' '}
                            {workshopRep || '....................'}
                          </td>
                          <td style={{ width: '54%', padding: '2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Chức vụ:</span>{' '}
                            {workshopPosition || '....................'}
                          </td>
                        </tr>
                        <tr>
                          <td style={{ width: '46%', padding: '2px 12px 2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Điện thoại:</span>{' '}
                            {workshopPhone || '....................'}
                          </td>
                          <td style={{ width: '54%', padding: '2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Email:</span>{' '}
                            {workshopEmail || '....................'}
                          </td>
                        </tr>
                        <tr>
                          <td style={{ width: '46%', padding: '2px 12px 2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Tài khoản:</span>{' '}
                            {workshopAccNo || '....................'}
                          </td>
                          <td style={{ width: '54%', padding: '2px 0', textAlign: 'left', verticalAlign: 'top' }}>
                            <span className="font-semibold">Ngân hàng:</span>{' '}
                            {workshopBankName || '....................'}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <p className="text-black pt-1 italic" style={{ fontSize: '13pt' }}>
                  Sau khi trao đổi, hai bên thống nhất ký kết với các điều khoản sau:
                </p>

                {contractType === 'HD-02' ? (
                  /* ==========================================
                     HD-02. HỢP ĐỒNG MAY GIA CÔNG (10 ĐIỀU KHOẢN)
                     ========================================== */
                  <div className="space-y-3 text-black" style={{ fontSize: '13pt', textAlign: 'justify' }}>
                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 1. Sản phẩm và công việc
                      </h4>
                      <p className="mt-0.5">
                        Bên A đặt Bên B gia công sản phẩm may mặc theo mẫu, tài liệu kỹ thuật và tiêu chuẩn được duyệt. Danh mục mã hàng, chất liệu, màu, size, số lượng, đơn giá gia công, công đoạn thực hiện và ngày giao được ghi tại Phụ lục/Đơn đặt hàng.
                      </p>

                      {showAppendixTable && contractFinancials.items.length > 0 && (
                        <div className="my-2.5" style={{ textAlign: 'left' }}>
                          <table
                            className="w-full border-collapse border border-black text-black"
                            style={{ fontSize: '11.5pt', border: '1px solid #000000' }}
                          >
                            <thead>
                              <tr className="font-bold bg-slate-50">
                                <th className="border border-black py-1.5 px-2 text-center w-10">STT</th>
                                <th className="border border-black py-1.5 px-2 text-left">Mã hàng / Sản phẩm</th>
                                <th className="border border-black py-1.5 px-2 text-center">Chất liệu</th>
                                <th className="border border-black py-1.5 px-2 text-center">Màu / Size</th>
                                <th className="border border-black py-1.5 px-2 text-center">Số lượng</th>
                                <th className="border border-black py-1.5 px-2 text-right">Đơn giá (đồng)</th>
                                <th className="border border-black py-1.5 px-2 text-right">Thành tiền (đồng)</th>
                              </tr>
                            </thead>
                            <tbody>
                              {contractFinancials.items.map((item, idx) => (
                                <tr key={`hd02-item-${idx}`}>
                                  <td className="border border-black py-1.5 px-2 text-center">{idx + 1}</td>
                                  <td className="border border-black py-1.5 px-2">{item.productName}</td>
                                  <td className="border border-black py-1.5 px-2 text-center">{item.material}</td>
                                  <td className="border border-black py-1.5 px-2 text-center">
                                    {item.color} / {item.size}
                                  </td>
                                  <td className="border border-black py-1.5 px-2 text-center">
                                    {formatNumber(item.orderQty)}
                                  </td>
                                  <td className="border border-black py-1.5 px-2 text-right">
                                    {formatNumber(item.unitPrice)}
                                  </td>
                                  <td className="border border-black py-1.5 px-2 text-right font-bold">
                                    {formatNumber(item.totalAmount)}
                                  </td>
                                </tr>
                              ))}
                              <tr className="font-bold">
                                <td colSpan={4} className="border border-black py-1.5 px-2 uppercase">
                                  Tổng cộng tạm tính
                                </td>
                                <td className="border border-black py-1.5 px-2 text-center">
                                  {formatNumber(contractFinancials.totalQty)}
                                </td>
                                <td className="border border-black py-1.5 px-2"></td>
                                <td className="border border-black py-1.5 px-2 text-right text-red-700">
                                  {formatNumber(contractFinancials.grandTotal)}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 2. Nguyên phụ liệu do Bên A cung cấp
                      </h4>
                      <p className="mt-0.5">
                        Bên A giao nguyên phụ liệu theo bảng kê, đúng chủng loại, chất lượng, số lượng và thời hạn. Hai bên lập Phiếu giao nhận ghi rõ đơn vị tính, số lượng thực nhận, tình trạng, sai lệch và hình ảnh nếu cần. Bên B chỉ sử dụng vật tư cho đơn hàng; không tự ý chuyển mục đích, bán, cầm cố hoặc giao cho bên thứ ba.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 3. Kiểm tra vật tư và định mức
                      </h4>
                      <p className="mt-0.5">
                        Trong vòng <strong>{materialCheckDays || '......'}</strong> ngày từ khi nhận, Bên B thông báo thiếu hụt, sai quy cách hoặc lỗi vật tư có thể nhận biết bằng kiểm tra thông thường. Định mức tiêu hao, tỷ lệ hao hụt được hai bên chốt tại phụ lục. Hao hụt vượt định mức do lỗi quản lý/sản xuất của bên nào thì bên đó chịu trách nhiệm theo biên bản xác minh.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 4. Mẫu duyệt và sản xuất
                      </h4>
                      <p className="mt-0.5">
                        Bên A cung cấp mẫu chuẩn hoặc duyệt mẫu đầu chuyền trước sản xuất đại trà. Bên B không chịu trách nhiệm đối với sai lệch bắt nguồn từ mẫu/tài liệu do Bên A cung cấp nếu đã cảnh báo bằng văn bản hoặc sai lệch không thể phát hiện hợp lý. Việc sản xuất đại trà chỉ bắt đầu sau khi mẫu và thông số được xác nhận.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 5. Thù lao gia công và thanh toán
                      </h4>
                      <p className="mt-0.5">
                        Đơn giá gia công: <strong>{contractFinancials.autoUnitPriceText || '............'}</strong> đồng/sản phẩm (<strong>{vatInclusiveText}</strong>). Tổng giá trị tạm tính:{' '}
                        <strong>{formatNumber(contractFinancials.grandTotal)}</strong> đồng. Lịch thanh toán:{' '}
                        <strong>{paymentScheduleText || '............'}</strong>; hồ sơ thanh toán gồm hóa đơn/chứng từ hợp lệ và biên bản giao nhận/nghiệm thu theo thỏa thuận.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 6. Kiểm tra, nghiệm thu và hàng lỗi
                      </h4>
                      <p className="mt-0.5">
                        Tiêu chí nghiệm thu gồm ngoại quan, đường may, thông số, màu sắc, phụ liệu, nhãn, đóng gói và tỷ lệ lỗi được quy định tại phụ lục. Bên A kiểm tra trong <strong>{inspectionDays || '......'}</strong> ngày. Hàng lỗi được phân loại: lỗi do gia công; lỗi do vật tư/mẫu/chỉ dẫn; lỗi phát sinh sau bàn giao. Phương án xử lý, thời hạn khắc phục, chi phí vận chuyển và chi phí sửa được xác định theo nguyên nhân và biên bản hai bên.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 7. Bàn giao vật tư dư, phế liệu và thành phẩm
                      </h4>
                      <p className="mt-0.5">
                        Sau khi hoàn thành, Bên B bàn giao thành phẩm, vật tư dư, phế liệu, bán thành phẩm, khuôn/rập/tài sản của Bên A theo bảng đối chiếu. Việc xử lý vật tư dư, phế liệu, hàng lỗi và hàng mẫu chỉ được thực hiện theo chỉ dẫn bằng văn bản của chủ sở hữu.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 8. Bảo quản và rủi ro
                      </h4>
                      <p className="mt-0.5">
                        Bên B bảo quản vật tư, bán thành phẩm và tài sản nhận từ Bên A với sự cẩn trọng hợp lý. Nếu mất mát/hư hỏng do lỗi của Bên B, Bên B chịu trách nhiệm theo giá trị và phạm vi thiệt hại được chứng minh; trường hợp bất khả kháng xử lý theo pháp luật và thỏa thuận.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 9. Bảo mật và sở hữu trí tuệ
                      </h4>
                      <p className="mt-0.5">
                        Bên B không tiết lộ mẫu, rập, thông số, giá, thông tin khách hàng; không sản xuất dư hoặc bán hàng mang nhãn hiệu của Bên A nếu chưa được đồng ý. Bên A bảo đảm quyền sử dụng hợp pháp đối với nhãn hiệu, mẫu và tài liệu cung cấp.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 10. Điều khoản chung
                      </h4>
                      <p className="mt-0.5">
                        Các điều khoản về thay đổi đơn hàng, phạt vi phạm, bồi thường, bất khả kháng, tạm ngừng, chấm dứt và giải quyết tranh chấp áp dụng theo Hợp đồng nguyên tắc hoặc được ghi cụ thể tại đây. Hợp đồng có hiệu lực từ ngày ký.
                      </p>
                    </div>
                  </div>
                ) : (
                  /* ==========================================
                     HD-03. HỢP ĐỒNG SẢN XUẤT TRỌN GÓI (10 ĐIỀU KHOẢN)
                     ========================================== */
                  <div className="space-y-3 text-black" style={{ fontSize: '13pt', textAlign: 'justify' }}>
                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 1. Phạm vi cung cấp
                      </h4>
                      <p className="mt-0.5">
                        Bên A đặt Bên B tổ chức sản xuất và cung ứng thành phẩm may mặc trọn gói, có thể bao gồm tư vấn vật liệu, mua vải/phụ liệu, giác sơ đồ, cắt, may, hoàn thiện, kiểm tra chất lượng, đóng gói và giao hàng. Phạm vi cụ thể theo phụ lục đơn hàng.
                      </p>

                      {showAppendixTable && contractFinancials.items.length > 0 && (
                        <div className="my-2.5" style={{ textAlign: 'left' }}>
                          <table
                            className="w-full border-collapse border border-black text-black"
                            style={{ fontSize: '11.5pt', border: '1px solid #000000' }}
                          >
                            <thead>
                              <tr className="font-bold bg-slate-50">
                                <th className="border border-black py-1.5 px-2 text-center w-10">STT</th>
                                <th className="border border-black py-1.5 px-2 text-left">Mã hàng / Sản phẩm</th>
                                <th className="border border-black py-1.5 px-2 text-center">Chất liệu</th>
                                <th className="border border-black py-1.5 px-2 text-center">Màu / Size</th>
                                <th className="border border-black py-1.5 px-2 text-center">Số lượng</th>
                                <th className="border border-black py-1.5 px-2 text-right">Đơn giá (đồng)</th>
                                <th className="border border-black py-1.5 px-2 text-right">Thành tiền (đồng)</th>
                              </tr>
                            </thead>
                            <tbody>
                              {contractFinancials.items.map((item, idx) => (
                                <tr key={`hd03-item-${idx}`}>
                                  <td className="border border-black py-1.5 px-2 text-center">{idx + 1}</td>
                                  <td className="border border-black py-1.5 px-2">{item.productName}</td>
                                  <td className="border border-black py-1.5 px-2 text-center">{item.material}</td>
                                  <td className="border border-black py-1.5 px-2 text-center">
                                    {item.color} / {item.size}
                                  </td>
                                  <td className="border border-black py-1.5 px-2 text-center">
                                    {formatNumber(item.orderQty)}
                                  </td>
                                  <td className="border border-black py-1.5 px-2 text-right">
                                    {formatNumber(item.unitPrice)}
                                  </td>
                                  <td className="border border-black py-1.5 px-2 text-right font-bold">
                                    {formatNumber(item.totalAmount)}
                                  </td>
                                </tr>
                              ))}
                              <tr className="font-bold">
                                <td colSpan={4} className="border border-black py-1.5 px-2 uppercase">
                                  Tổng giá trị đơn hàng tạm tính
                                </td>
                                <td className="border border-black py-1.5 px-2 text-center">
                                  {formatNumber(contractFinancials.totalQty)}
                                </td>
                                <td className="border border-black py-1.5 px-2"></td>
                                <td className="border border-black py-1.5 px-2 text-right text-red-700">
                                  {formatNumber(contractFinancials.grandTotal)}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 2. Mô tả hàng hóa và tiêu chuẩn
                      </h4>
                      <p className="mt-0.5">
                        Mỗi mã hàng phải có mô tả, hình ảnh/mẫu chuẩn, bảng thông số và dung sai, chất liệu, định lượng, màu, phụ liệu, nhãn mác, quy cách đóng gói, size breakdown, số lượng và tiêu chí nghiệm thu. Mẫu được hai bên ký/đóng dấu hoặc xác nhận điện tử.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 3. Giá trọn gói và điều chỉnh giá
                      </h4>
                      <p className="mt-0.5">
                        Giá được xác định theo đơn giá/sản phẩm hoặc tổng giá trị đơn hàng, ghi rõ đã/chưa bao gồm thuế GTGT, vận chuyển, đóng gói và chi phí khác (Tổng giá trị tạm tính:{' '}
                        <strong>{formatNumber(contractFinancials.grandTotal)} đồng</strong> -{' '}
                        <strong>{vatInclusiveText}</strong>). Giá vật tư có thể điều chỉnh nếu biến động đầu vào hoặc thay đổi yêu cầu; mọi điều chỉnh phải được Bên A chấp thuận bằng văn bản trước khi thực hiện.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 4. Tạm ứng và thanh toán
                      </h4>
                      <p className="mt-0.5">
                        Bên A thanh toán: tạm ứng <strong>{stage1Percent}%</strong> khi xác nhận đơn hàng; đợt{' '}
                        <strong>{stage2Percent}%</strong> khi hoàn tất mua vật tư/mẫu; đợt{' '}
                        <strong>{stage3Percent}%</strong> khi hoàn thành sản xuất; còn lại{' '}
                        <strong>{stage4Percent}%</strong> sau nghiệm thu/giao hàng trong{' '}
                        <strong>{paymentAfterDeliveryDays || '......'}</strong> ngày. Bên B xuất hóa đơn theo quy định pháp luật và thời điểm lập hóa đơn phù hợp giao dịch.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 5. Tiến độ và điều kiện bắt đầu
                      </h4>
                      <p className="mt-0.5">
                        Thời gian sản xuất dự kiến <strong>{productionDaysText || '......'}</strong> ngày làm việc kể từ khi nhận tạm ứng, chốt mẫu/thông số và các phê duyệt cần thiết. Tiến độ được điều chỉnh tương ứng nếu Bên A chậm duyệt mẫu, thay đổi yêu cầu, chậm thanh toán hoặc có sự kiện miễn trách nhiệm.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 6. Kiểm soát chất lượng
                      </h4>
                      <p className="mt-0.5">
                        Bên B kiểm tra vật tư đầu vào, mẫu đầu chuyền, bán thành phẩm và thành phẩm trước giao. Bên A có thể cử người kiểm tra theo lịch đã thống nhất nhưng không làm gián đoạn bất hợp lý hoạt động sản xuất. Tiêu chuẩn nghiệm thu, AQL/tỷ lệ lỗi (nếu áp dụng), dung sai thông số và quy trình xử lý hàng không phù hợp phải ghi tại phụ lục.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 7. Giao hàng và chuyển quyền sở hữu/rủi ro
                      </h4>
                      <p className="mt-0.5">
                        Giao tại <strong>{deliveryLocationText || '....................'}</strong>, thời gian dự kiến{' '}
                        <strong>{expectedDeliveryDateText || '....................'}</strong>; chi phí vận chuyển do{' '}
                        <strong>{shippingPayerText || '............'}</strong> chịu. Quyền sở hữu và rủi ro chuyển giao tại thời điểm nghiệm thu bàn giao. Hai bên ký biên bản giao nhận/phiếu giao hàng, ghi nhận số kiện, số lượng, tình trạng bao bì và sai lệch.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 8. Bảo hành/khắc phục
                      </h4>
                      <p className="mt-0.5">
                        Thời hạn tiếp nhận khiếu nại về lỗi sản xuất là <strong>{warrantyClaimDays || '......'}</strong> ngày kể từ ngày giao. Bên A gửi thông báo kèm chứng cứ và giữ nguyên hiện trạng hàng lỗi để xác minh. Bên B sửa chữa, thay thế, giảm giá hoặc hoàn trả phần giá trị tương ứng tùy mức độ và nguyên nhân; không áp dụng cho hao mòn, sử dụng sai hướng dẫn hoặc tác động bên ngoài sau khi giao.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 9. Quyền sở hữu trí tuệ và hàng dư
                      </h4>
                      <p className="mt-0.5">
                        Bên A cam kết có quyền hợp pháp đối với nhãn hiệu, thiết kế và nội dung yêu cầu sản xuất. Bên B không được sử dụng hình ảnh, nhãn hiệu hoặc sản xuất vượt số lượng nếu không có chấp thuận. Quyền sở hữu đối với rập, mẫu phát triển, file thiết kế và vật tư mua riêng được ghi tại phụ lục.
                      </p>
                    </div>

                    <div>
                      <h4 className="font-bold" style={{ fontSize: '13pt' }}>
                        Điều 10. Chấm dứt và giải quyết tranh chấp
                      </h4>
                      <p className="mt-0.5">
                        Nếu Bên A hủy đơn sau khi Bên B đã mua vật tư hoặc triển khai sản xuất, hai bên đối soát chi phí thực tế hợp lý, hàng dở dang và vật tư đặt riêng; cách xử lý phải tuân thủ thỏa thuận và pháp luật. Tranh chấp ưu tiên thương lượng, sau đó giải quyết tại{' '}
                        <strong>{disputeResolutionLocation || '....................'}</strong> theo thỏa thuận.
                      </p>
                    </div>
                  </div>
                )}

                {/* Signatures Area */}
                <table
                  style={{
                    width: '100%',
                    border: 'none',
                    borderCollapse: 'collapse',
                    marginTop: '32px',
                    marginBottom: '24px',
                    fontFamily: '"Times New Roman", Times, serif',
                    fontSize: '13pt',
                    color: '#000000',
                  }}
                >
                  <tbody>
                    <tr>
                      <td
                        style={{
                          width: '50%',
                          textAlign: 'center',
                          border: 'none',
                          verticalAlign: 'top',
                          padding: '0 10px',
                        }}
                      >
                        <p style={{ fontWeight: 'bold', textTransform: 'uppercase', margin: '0 0 4px 0' }}>
                          ĐẠI DIỆN BÊN A
                        </p>
                        <p style={{ fontSize: '11.5pt', fontStyle: 'italic', margin: '0 0 80px 0' }}>
                          (Ký, ghi rõ họ tên, chức vụ và đóng dấu nếu có)
                        </p>
                        <p style={{ fontWeight: 'bold', margin: '0' }}>{representative}</p>
                      </td>
                      <td
                        style={{
                          width: '50%',
                          textAlign: 'center',
                          border: 'none',
                          verticalAlign: 'top',
                          padding: '0 10px',
                        }}
                      >
                        <p style={{ fontWeight: 'bold', textTransform: 'uppercase', margin: '0 0 4px 0' }}>
                          ĐẠI DIỆN BÊN B
                        </p>
                        <p style={{ fontSize: '11.5pt', fontStyle: 'italic', margin: '0 0 80px 0' }}>
                          (Ký, ghi rõ họ tên, chức vụ và đóng dấu nếu có)
                        </p>
                        <p style={{ fontWeight: 'bold', margin: '0' }}>{workshopRep}</p>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Modal Bottom Actions */}
        <div className="p-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0 no-print">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleExportWord}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-2xs disabled:opacity-50 cursor-pointer"
            >
              <FileType className="w-4 h-4" />
              <span>Xuất File Word (.doc)</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-colors shadow-2xs disabled:opacity-50 cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              <span>Xuất File PDF</span>
            </button>

            <button
              type="button"
              onClick={handleCaptureImage}
              disabled={isCapturing}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-300 rounded-xl hover:bg-emerald-100 transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4 text-emerald-600" />
              <span>Chụp ảnh PNG</span>
            </button>

            <button
              type="button"
              onClick={handleCopyZalo}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Share2 className="w-3.5 h-3.5 text-blue-600" />}
              <span>{copied ? 'Đã chép!' : 'Gửi Zalo'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-100 transition-colors font-semibold cursor-pointer"
            >
              Đóng
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="flex items-center gap-1.5 px-5 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Đang lưu...' : 'Lưu Hợp Đồng'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition-colors shadow-sm cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>In A4</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
