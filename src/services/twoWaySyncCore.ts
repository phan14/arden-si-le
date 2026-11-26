import {
  Customer,
  CustomerAdvance,
  CustomerProduct,
  DeliveryRecord,
  Order,
  OrderChangeLogEntry,
  PaymentAllocation,
  PaymentTransaction,
  ProductionStage,
  SalesReturnRecord,
  ValueAdjustmentRecord,
  VatInvoice,
} from '../types/order';
import {
  AccountingInvariantCheck,
  DataAuditEntry,
  DataVersionEntry,
  ReconciliationItem,
  ReconciliationSummary,
  SyncConflictEntry,
  SyncErrorEntry,
} from '../types/sync';
import { recalculateOrder } from '../utils/orderCalculations';

// ==========================================
// 1. SHEET TAB DEFINITIONS & HEADERS (18 TABS COVERING ALL 19 DATA CATEGORIES)
// ==========================================

export const SHEET_TABS = {
  CUSTOMERS: 'KhachHang',
  CATALOG: 'SanPham_BangGia',
  ORDERS: 'DonHang',
  ORDER_ITEMS: 'ChiTietDonHang',
  DELIVERIES: 'PhieuGiaoHang',
  DELIVERY_ITEMS: 'ChiTietGiaoHang',
  PAYMENTS: 'PhieuThu_ThanhToan',
  ALLOCATIONS: 'PhanBoThanhToan',
  ADVANCES: 'TienUngTruoc_ADV',
  RETURNS_ADJUSTMENTS: 'TraHang_DieuChinh',
  VAT_INVOICES: 'HoaDonVAT',
  OPERATORS_ACTIVITY: 'NhanVien_HoatDong',
  RECONCILIATION: 'CongNo_DoiSoat',
  SYNC_LOG: 'SYNC_LOG',
  SYNC_QUEUE: 'SYNC_QUEUE',
  SYNC_ERRORS: 'SYNC_ERRORS',
  DATA_AUDIT: 'DATA_AUDIT',
  DATA_VERSION: 'DATA_VERSION',
} as const;

export const ALLOWED_PRODUCTION_STAGES: ProductionStage[] = [
  'Chưa cọc',
  'Chưa may',
  'Đang may',
  'May xong',
  'Giao hàng',
];

export const ALLOWED_ORDER_INPUT_STATUSES: Order['inputStatus'][] = [
  'Đang SX',
  'Hoàn thành',
  'Đã hủy',
];

export const SHEET_HEADERS: Record<string, string[]> = {
  [SHEET_TABS.CUSTOMERS]: [
    'MaKH',
    'TenKhachHang',
    'LoaiKhach',
    'SoDienThoai',
    'DiaChi',
    'Email',
    'NguoiLienHe',
    'TenCongTyVAT',
    'MaSoThue',
    'HanMucNo',
    'HanThanhToanNgay',
    'GhiChu',
    'SoLuongMauSP',
    'PhienBan',
    'ThoiGianCapNhat',
    'TrangThaiDongBo',
  ],
  [SHEET_TABS.CATALOG]: [
    'MaSP',
    'MaKH',
    'TenKhachHang',
    'MaMauSP',
    'TenSanPham',
    'TheLoai',
    'ChatLieu',
    'DonGiaChuan',
    'GiaSi',
    'GiaLe',
    'MauMacDinh',
    'SizeMacDinh',
    'NguonVai',
    'GhiChu',
    'ThoiGianCapNhat',
  ],
  [SHEET_TABS.ORDERS]: [
    'MaDonHang',
    'MaKH',
    'TenKhachHang',
    'LoaiKhach',
    'NgayDat',
    'HanGiaoHang',
    'SanPhamChinh',
    'TongSoLuongDat',
    'TienDoSanXuat',
    'TrangThaiDonHang',
    'SL_DaMay',
    'SL_Loi',
    'SL_ConThieu',
    'SL_DaGiao',
    'GiaTriDatChuaVAT',
    'GiaTriDaGiaoChuaVAT',
    'ThueVAT',
    'TongTienCoVAT',
    'DaThanhToan',
    'TienDatTruocConLai',
    'CongNoDonHang',
    'GhiChu',
    'PhienBan',
    'ThoiGianCapNhat',
    'NguoiCapNhat',
    'TrangThaiDongBo',
  ],
  [SHEET_TABS.ORDER_ITEMS]: [
    'ITEM_ID',
    'MaDonHang',
    'MaMauSP',
    'TenSanPham',
    'MauSac',
    'KichThuoc',
    'ChatLieu',
    'SoLuongDat',
    'SL_DaMay',
    'SL_Loi',
    'SL_DaGiao',
    'DonGia',
    'ThanhTien',
  ],
  [SHEET_TABS.DELIVERIES]: [
    'DELIVERY_ID',
    'SoPhieuGH',
    'MaKH',
    'TenKhachHang',
    'LoaiKhach',
    'DanhSachDonHang',
    'NgayGiaoHang',
    'NguoiGiao',
    'NguoiNhan',
    'TongSLGiao',
    'GiaTriGiaoCoVAT',
    'DaPhanBoThanhToan',
    'CongNoConLai',
    'TrangThaiThanhToan',
    'MocTinhHan',
    'SoNgayHanThanhToan',
    'NgayDenHanThanhToan',
    'TrangThaiHuy',
    'GhiChu',
    'ThoiGianCapNhat',
  ],
  [SHEET_TABS.DELIVERY_ITEMS]: [
    'DEL_ITEM_ID',
    'DELIVERY_ID',
    'SoPhieuGH',
    'MaDonHang',
    'ORDER_ITEM_ID',
    'TenSanPham',
    'MauSac',
    'KichThuoc',
    'SL_ThucGiao',
    'DonGia',
    'ThanhTienCoVAT',
  ],
  [SHEET_TABS.PAYMENTS]: [
    'PAYMENT_ID',
    'MaKH',
    'TenKhachHang',
    'LoaiKhach',
    'DanhSachDonHang',
    'DanhSachPhieuGH',
    'SoTienThu',
    'SoTienDaPhanBo',
    'SoTienChuaPhanBo_ADV',
    'CheDoPhanBo',
    'PhuongThuc',
    'NgayThu',
    'NguoiThu',
    'LoaiGiaoDich',
    'IdempotencyKey',
    'TrangThaiHuy',
    'GhiChu',
    'ThoiGianTao',
  ],
  [SHEET_TABS.ALLOCATIONS]: [
    'ALLOC_ID',
    'PAYMENT_ID',
    'DELIVERY_ID',
    'SoPhieuGH',
    'MaDonHang',
    'MaKH',
    'TenKhachHang',
    'SoTienPhanBo',
    'NoTruocPhanBo',
    'NoSauPhanBo',
    'CheDoPhanBo',
    'NgayPhanBo',
    'NguoiThucHien',
    'GhiChu',
  ],
  [SHEET_TABS.ADVANCES]: [
    'ADV_ID',
    'PAYMENT_ID',
    'MaKH',
    'TenKhachHang',
    'SoTienBanDau',
    'SoTienDaSuDung',
    'SoTienConLai',
    'NguonTien',
    'MaDonHangLienQuan',
    'TrangThai',
    'NgayGhiNhan',
    'GhiChu',
    'ThoiGianCapNhat',
  ],
  [SHEET_TABS.RETURNS_ADJUSTMENTS]: [
    'RECORD_ID',
    'LoaiNghiepVu',
    'MaDonHang',
    'DELIVERY_ID',
    'SoPhieuGH',
    'MaKH',
    'TenKhachHang',
    'SL_Tra',
    'GiaTriBienDong',
    'LyDo',
    'NgayGhiNhan',
    'NguoiXacNhan',
    'GhiChu',
  ],
  [SHEET_TABS.VAT_INVOICES]: [
    'VAT_ID',
    'SoHoaDonVAT',
    'NgayXuat',
    'MaKH',
    'TenKhachHang',
    'MaSoThue',
    'DanhSachDonHang',
    'DotVAT',
    'TienTruocThue',
    'ThueSuat',
    'TienThueVAT',
    'TongThanhToan',
    'TrangThai',
    'NguoiLap',
    'ThoiGianCapNhat',
  ],
  [SHEET_TABS.OPERATORS_ACTIVITY]: [
    'HIST_ID',
    'PhanHe',
    'RecordID',
    'ThaoTac',
    'TruongThayDoi',
    'GiaTriCu',
    'GiaTriMoi',
    'NguoiThaoTac',
    'ThoiGian',
    'GhiChu',
  ],
  [SHEET_TABS.RECONCILIATION]: [
    'MaKH',
    'TenKhachHang',
    'LoaiKhach',
    'TongGiaTriDon',
    'TongGiaTriGiao',
    'TongTienDaThu',
    'TongTienDaPhanBo',
    'TienUngTruocConLai',
    'CongNoHienTai',
    'HanMucNo',
    'TrangThaiCongNo',
    'NgayDoiSoat',
    'TrangThaiDoiSoat',
  ],
  [SHEET_TABS.SYNC_LOG]: [
    'LOG_ID',
    'SYNC_ID',
    'ThoiGian',
    'HuongDongBo',
    'NhomDuLieu',
    'SoBanGhiXuLy',
    'SoBanGhiThanhCong',
    'SoBanGhiLoi',
    'TrangThai',
    'NguoiThucHien',
    'ChiTiet',
  ],
  [SHEET_TABS.SYNC_QUEUE]: [
    'QUEUE_ID',
    'SYNC_ID',
    'NhomDuLieu',
    'BanGhiID',
    'HanhDong',
    'PayloadJSON',
    'ThoiGianTao',
    'TrangThai',
    'SoLanThu',
    'LoiCuoiCung',
  ],
  [SHEET_TABS.SYNC_ERRORS]: [
    'ERROR_ID',
    'NhomDuLieu',
    'BanGhiID',
    'MaLoi',
    'NoiDungLoi',
    'ThoiGian',
    'TrangThaiXuLy',
    'GiaTriApp',
    'GiaTriSheet',
    'GhiChuXuLy',
  ],
  [SHEET_TABS.DATA_AUDIT]: [
    'AUDIT_ID',
    'NhomDuLieu',
    'BanGhiID',
    'ThaoTac',
    'NguoiSua',
    'ThoiGian',
    'TruongThayDoi',
    'GiaTriCu',
    'GiaTriMoi',
    'QuyetDinhXungDot',
  ],
  [SHEET_TABS.DATA_VERSION]: [
    'ENTITY_KEY',
    'PhanHe',
    'RecordID',
    'AppVersion',
    'SheetVersion',
    'AppUpdatedAt',
    'SheetUpdatedAt',
    'LastSyncedAt',
    'LastSyncedHash',
    'SyncStatus',
    'LastSyncId',
  ],
};

// ==========================================
// 2. ROW TRANSFORMERS
// ==========================================

export function customerToSheetRow(c: Customer, version = 1): (string | number)[] {
  return [
    c.id,
    c.name || '',
    c.customerType || 'Khách Sỉ',
    c.phone || '',
    c.address || '',
    c.email || '',
    c.contactPerson || '',
    c.companyName || '',
    c.taxCode || '',
    c.creditLimit || 0,
    c.paymentTermDays || 0,
    c.notes || '',
    c.customProducts?.length || 0,
    version,
    c.updatedAt || c.createdAt || new Date().toISOString(),
    'ĐÃ ĐỒNG BỘ',
  ];
}

export function catalogToSheetRows(c: Customer): (string | number)[][] {
  if (!c.customProducts || c.customProducts.length === 0) return [];
  return c.customProducts.map((p, idx) => [
    p.id || `${c.id}-SP-${idx + 1}`,
    c.id,
    c.name,
    p.productCode || '',
    p.name,
    p.category || '',
    p.material || '',
    p.unitPrice || 0,
    p.wholesalePrice ?? p.unitPrice ?? 0,
    p.retailPrice ?? p.unitPrice ?? 0,
    p.defaultColor || '',
    p.defaultSize || '',
    p.fabricSource || '',
    p.notes || '',
    c.updatedAt || new Date().toISOString(),
  ]);
}

export function orderToSheetRow(o: Order, operatorName = 'Nhân viên xưởng'): (string | number)[] {
  const lineItems = o.items || [];
  const primaryName = o.productName || lineItems[0]?.productName || 'Đơn hàng may mặc';
  const lastLog = o.changeHistory?.[0];
  return [
    o.id,
    o.customerCode,
    o.customerName,
    o.customerType || 'Khách Sỉ',
    o.orderDate || '',
    o.deadline || '',
    primaryName,
    o.orderQty || 0,
    o.productionStage || 'Chưa cọc',
    o.inputStatus || 'Đang SX',
    o.producedQty || 0,
    o.defectQty || 0,
    o.shortageQty || 0,
    o.deliveredQty || 0,
    o.estimatedTotal || 0,
    o.inputStatus === 'Đã hủy' ? 0 : (o.actualTotal || 0),
    o.vatRate ? `${Math.round(o.vatRate * 100)}%` : '0%',
    o.inputStatus === 'Đã hủy' ? 0 : (o.totalWithVat || 0),
    o.paidAmount ?? o.deposit ?? 0,
    o.advanceAmount || 0,
    o.inputStatus === 'Đã hủy' ? 0 : (o.remainingDebt || 0),
    o.notes || o.paymentNote || '',
    o.version || 1,
    o.updatedAt || o.createdAt || new Date().toISOString(),
    lastLog?.changedBy || operatorName,
    'ĐÃ ĐỒNG BỘ',
  ];
}

export function orderItemsToSheetRows(o: Order): (string | number)[][] {
  if (!o.items || o.items.length === 0) {
    return [
      [
        `ITEM-${o.id}-01`,
        o.id,
        o.productCode || '',
        o.productName || 'Sản phẩm may',
        o.color || '',
        o.size || '',
        o.material || '',
        o.orderQty || 0,
        o.producedQty || 0,
        o.defectQty || 0,
        o.deliveredQty || 0,
        o.unitPrice || 0,
        o.estimatedTotal || (o.orderQty || 0) * (o.unitPrice || 0),
      ],
    ];
  }
  return o.items.map((it, idx) => [
    it.id || `ITEM-${o.id}-${idx + 1}`,
    o.id,
    it.productCode || '',
    it.productName,
    it.color || '',
    it.size || '',
    it.material || '',
    it.orderQty || 0,
    it.producedQty || 0,
    it.defectQty || 0,
    it.deliveredQty || 0,
    it.unitPrice || 0,
    (it.orderQty || 0) * (it.unitPrice || 0),
  ]);
}

export function deliveryToSheetRow(d: DeliveryRecord): (string | number)[] {
  return [
    d.id,
    d.deliveryNumber,
    d.customerCode,
    d.customerName,
    d.customerType || 'Khách Sỉ',
    d.orderIds.join(', '),
    d.deliveryDate || (d.deliveredAt || '').slice(0, 10),
    d.driverName || '',
    d.confirmedBy || '',
    d.totalQty || 0,
    d.totalAmount || 0,
    d.paidAmount || 0,
    d.remainingDebt || 0,
    d.paymentStatus,
    d.paymentDueBase || 'delivery_date',
    d.paymentTermDays || 0,
    d.dueDate || '',
    d.isVoided ? 'ĐÃ HỦY' : 'HOẠT ĐỘNG',
    d.note || '',
    d.updatedAt || d.createdAt || new Date().toISOString(),
  ];
}

export function deliveryItemsToSheetRows(d: DeliveryRecord): (string | number)[][] {
  return (d.items || []).map((it, idx) => [
    `DELITEM-${d.id}-${idx + 1}`,
    d.id,
    d.deliveryNumber,
    it.orderId,
    it.orderItemId || '',
    it.productName,
    it.color || '',
    it.size || '',
    it.deliveredQty || 0,
    it.unitPrice || 0,
    it.lineTotalWithVat || 0,
  ]);
}

export function paymentToSheetRow(p: PaymentTransaction): (string | number)[] {
  return [
    p.id,
    p.customerCode,
    p.customerName,
    p.customerType,
    p.orderIds?.join(', ') || p.orderId || '',
    p.deliveryIds?.join(', ') || '',
    p.amount,
    p.allocatedAmount || 0,
    p.unallocatedAmount || 0,
    p.allocationMode || 'FIFO',
    p.method,
    p.paidAt,
    p.confirmedBy,
    p.kind,
    p.idempotencyKey || '',
    p.isReversed ? 'ĐÃ HOÀN TRẢ/HỦY' : 'HỢP LỆ',
    p.note || '',
    p.createdAt,
  ];
}

export function allocationToSheetRow(a: PaymentAllocation): (string | number)[] {
  return [
    a.id,
    a.paymentId,
    a.deliveryId || '',
    a.deliveryNumber || '',
    a.orderId,
    a.customerCode,
    a.customerName,
    a.allocatedAmount,
    a.targetDebtBefore,
    a.targetDebtAfter,
    a.allocationMode,
    a.allocatedAt,
    a.createdBy,
    a.note || '',
  ];
}

export function advanceToSheetRow(adv: CustomerAdvance): (string | number)[] {
  return [
    adv.id,
    adv.paymentId,
    adv.customerCode,
    adv.customerName,
    adv.originalAmount,
    adv.usedAmount,
    adv.remainingAmount,
    adv.sourceType === 'order_deposit' ? 'Tiền cọc đơn hàng' : 'Thanh toán dư',
    adv.orderId || '',
    adv.status,
    adv.receivedAt,
    adv.note || '',
    adv.updatedAt || adv.createdAt,
  ];
}

export function returnAdjustmentToSheetRows(
  returns: SalesReturnRecord[],
  adjustments: ValueAdjustmentRecord[]
): (string | number)[][] {
  const rows: (string | number)[][] = [];
  returns.forEach((r) => {
    rows.push([
      r.id,
      'TRẢ HÀNG',
      r.orderId,
      r.deliveryId || '',
      r.deliveryNumber || '',
      r.customerCode,
      r.customerName,
      r.totalReturnedQty,
      -r.returnedValueWithVat,
      r.reason || 'Trả hàng lỗi',
      r.returnedAt,
      r.confirmedBy,
      `Giảm nợ: ${r.debtReduced.toLocaleString()}đ`,
    ]);
  });
  adjustments.forEach((adj) => {
    rows.push([
      adj.id,
      'ĐIỀU CHỈNH GIÁ',
      adj.orderId,
      adj.deliveryId || '',
      adj.deliveryNumber || '',
      adj.customerCode,
      adj.customerName,
      0,
      adj.amountDelta,
      adj.reason || 'Chiết khấu/phụ thu',
      adj.adjustedAt,
      adj.confirmedBy,
      `Chênh lệch: ${adj.amountDelta.toLocaleString()}đ`,
    ]);
  });
  return rows;
}

export function vatInvoiceToSheetRow(v: VatInvoice): (string | number)[] {
  return [
    v.id,
    v.invoiceNumber,
    v.issuedAt,
    v.customerCode,
    v.customerName,
    v.customerTaxCode || '',
    (v.orderIds || []).join(', '),
    v.vatBatchName || '',
    v.subtotal || 0,
    `${Math.round((v.vatRate || 0) * 100)}%`,
    v.vatAmount || 0,
    v.totalWithVat || 0,
    v.status,
    v.createdBy,
    v.updatedAt || v.createdAt,
  ];
}

export function activityHistoryToSheetRows(
  orders: Order[],
  vatInvoices: VatInvoice[]
): (string | number)[][] {
  const rows: (string | number)[][] = [];
  orders.forEach((o) => {
    (o.changeHistory || []).forEach((h) => {
      rows.push([
        h.id,
        'DON_HANG',
        o.id,
        h.action,
        h.field || '',
        h.oldValue || '',
        h.newValue || '',
        h.changedBy || 'Nhân viên xưởng',
        h.at,
        h.note || '',
      ]);
    });
  });
  vatInvoices.forEach((v) => {
    (v.history || []).forEach((h, idx) => {
      rows.push([
        `VATHIST-${v.id}-${idx + 1}`,
        'HOA_DON_VAT',
        v.id,
        h.action,
        'status',
        '',
        v.status,
        h.by,
        h.at,
        h.note || '',
      ]);
    });
  });
  return rows.sort((a, b) => String(b[8] || '').localeCompare(String(a[8] || '')));
}

export function reconciliationToSheetRows(
  customers: Customer[],
  orders: Order[],
  deliveries: DeliveryRecord[],
  payments: PaymentTransaction[],
  advances: CustomerAdvance[],
  nowIso: string
): (string | number)[][] {
  const rows: (string | number)[][] = customers.map((c) => {
    const cOrders = orders.filter(
      (o) =>
        o.inputStatus !== 'Đã hủy' &&
        ((c.id && o.customerCode === c.id) ||
          o.customerName.trim().toLowerCase() === c.name.trim().toLowerCase())
    );
    const cDeliveries = deliveries.filter(
      (d) =>
        !d.isVoided &&
        ((c.id && d.customerCode === c.id) ||
          d.customerName.trim().toLowerCase() === c.name.trim().toLowerCase())
    );
    const cPayments = payments.filter(
      (p) =>
        !p.isReversed &&
        ((c.id && p.customerCode === c.id) ||
          p.customerName.trim().toLowerCase() === c.name.trim().toLowerCase())
    );
    const cAdvances = advances.filter(
      (adv) =>
        (c.id && adv.customerCode === c.id) ||
        adv.customerName.trim().toLowerCase() === c.name.trim().toLowerCase()
    );

    const totalOrderVal = cOrders.reduce((s, o) => s + (o.totalWithVat || 0), 0);
    const totalDelVal = cDeliveries.reduce((s, d) => s + (d.totalAmount || 0), 0);
    const totalPaid = cPayments.reduce((s, p) => s + (p.amount || 0), 0);
    const totalAlloc = cDeliveries.reduce((s, d) => s + (d.paidAmount || 0), 0);
    const advRemaining = cAdvances.reduce((s, a) => s + (a.remainingAmount || 0), 0);
    const currentDebt = cDeliveries.reduce((s, d) => s + (d.remainingDebt || 0), 0);

    const isOverLimit = Boolean(c.creditLimit && currentDebt > c.creditLimit);
    const debtStatus = isOverLimit ? 'VƯỢT HẠN MỨC' : currentDebt > 0 ? 'CÒN NỢ' : 'HẾT NỢ';

    return [
      c.id,
      c.name,
      c.customerType || 'Khách Sỉ',
      totalOrderVal,
      totalDelVal,
      totalPaid,
      totalAlloc,
      advRemaining,
      currentDebt,
      c.creditLimit || 0,
      debtStatus,
      nowIso.slice(0, 10),
      'KHỚP DATA CORE',
    ];
  });

  if (rows.length > 0) {
    const endRow = rows.length + 1;
    rows.push([
      'TONG_CONG',
      `Tổng (${rows.length} khách hàng)`,
      'TẤT CẢ',
      `=SUM(D2:D${endRow})`,
      `=SUM(E2:E${endRow})`,
      `=SUM(F2:F${endRow})`,
      `=SUM(G2:G${endRow})`,
      `=SUM(H2:H${endRow})`,
      `=SUM(I2:I${endRow})`,
      `=SUM(J2:J${endRow})`,
      'CÔNG THỨC TỰ ĐỘNG',
      nowIso.slice(0, 10),
      '=IF(ABS((E' + (endRow + 1) + '-G' + (endRow + 1) + ')-I' + (endRow + 1) + ')<100,"CÂN BẰNG 100%","KIỂM TRA LỆCH")',
    ]);
  }
  return rows;
}

export function dataVersionToSheetRow(v: DataVersionEntry): (string | number)[] {
  return [
    v.id,
    v.entityType,
    v.recordId,
    v.appVersion,
    v.sheetVersion,
    v.appUpdatedAt,
    v.sheetUpdatedAt,
    v.lastSyncedAt,
    v.lastSyncedHash,
    v.syncStatus,
    v.lastSyncId,
  ];
}

// ==========================================
// 3. BASELINE SNAPSHOTS, HASHING & VERSION TRACKING
// ==========================================

export function stableHash(obj: Record<string, any>): string {
  const keys = Object.keys(obj).sort();
  const normalized = keys.map((k) => `${k}:${JSON.stringify(obj[k] ?? '')}`).join('|');
  // Simple fast FNV-1a 32-bit hex hash (zero Node crypto dependency, safe in browser & Node)
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildCustomerBaseline(c: Customer): Record<string, any> {
  return {
    name: (c.name || '').trim(),
    customerType: c.customerType || 'Khách Sỉ',
    phone: (c.phone || '').trim(),
    address: (c.address || '').trim(),
    email: (c.email || '').trim(),
    contactPerson: (c.contactPerson || '').trim(),
    companyName: (c.companyName || '').trim(),
    taxCode: (c.taxCode || '').trim(),
    creditLimit: Number(c.creditLimit || 0),
    paymentTermDays: Number(c.paymentTermDays || 0),
    notes: (c.notes || '').trim(),
  };
}

export function buildOrderBaseline(o: Order): Record<string, any> {
  return {
    productionStage: o.productionStage || 'Chưa cọc',
    inputStatus: o.inputStatus || 'Đang SX',
    producedQty: Number(o.producedQty || 0),
    defectQty: Number(o.defectQty || 0),
    deadline: (o.deadline || '').trim(),
    notes: (o.notes || o.paymentNote || '').trim(),
  };
}

export function buildUpdatedDataVersions(
  pools: {
    customers: Customer[];
    orders: Order[];
    deliveries: DeliveryRecord[];
    payments: PaymentTransaction[];
    vatInvoices: VatInvoice[];
  },
  existingVersions: DataVersionEntry[],
  syncId: string,
  nowIso: string
): DataVersionEntry[] {
  const prevMap = new Map<string, DataVersionEntry>(existingVersions.map((v) => [v.id, { ...v }]));
  const map = new Map<string, DataVersionEntry>();

  pools.customers.forEach((c) => {
    const id = `customers::${c.id}`;
    const snap = buildCustomerBaseline(c);
    const hash = stableHash(snap);
    const prev = prevMap.get(id);
    const nextAppVer = prev ? (prev.lastSyncedHash !== hash ? prev.appVersion + 1 : prev.appVersion) : 1;
    map.set(id, {
      id,
      entityType: 'customers',
      recordId: c.id,
      appVersion: nextAppVer,
      sheetVersion: nextAppVer,
      appUpdatedAt: c.updatedAt || c.createdAt || nowIso,
      sheetUpdatedAt: c.updatedAt || c.createdAt || nowIso,
      lastSyncedAt: nowIso,
      lastSyncedHash: hash,
      baselineSnapshot: snap,
      syncStatus: 'SYNCED',
      lastSyncId: syncId,
    });
  });

  pools.orders.forEach((o) => {
    const id = `orders::${o.id}`;
    const snap = buildOrderBaseline(o);
    const hash = stableHash(snap);
    const prev = prevMap.get(id);
    const appVer = o.version || prev?.appVersion || 1;
    map.set(id, {
      id,
      entityType: 'orders',
      recordId: o.id,
      appVersion: appVer,
      sheetVersion: appVer,
      appUpdatedAt: o.updatedAt || o.createdAt || nowIso,
      sheetUpdatedAt: o.updatedAt || o.createdAt || nowIso,
      lastSyncedAt: nowIso,
      lastSyncedHash: hash,
      baselineSnapshot: snap,
      syncStatus: 'SYNCED',
      lastSyncId: syncId,
    });
  });

  pools.deliveries.forEach((d) => {
    const id = `deliveries::${d.id}`;
    const snap = {
      totalAmount: d.totalAmount,
      paidAmount: d.paidAmount,
      remainingDebt: d.remainingDebt,
      isVoided: Boolean(d.isVoided),
    };
    map.set(id, {
      id,
      entityType: 'deliveries',
      recordId: d.id,
      appVersion: 1,
      sheetVersion: 1,
      appUpdatedAt: d.updatedAt || d.createdAt || nowIso,
      sheetUpdatedAt: d.updatedAt || d.createdAt || nowIso,
      lastSyncedAt: nowIso,
      lastSyncedHash: stableHash(snap),
      baselineSnapshot: snap,
      syncStatus: 'SYNCED',
      lastSyncId: syncId,
    });
  });

  pools.payments.forEach((p) => {
    const id = `payments::${p.id}`;
    const snap = {
      amount: p.amount,
      allocatedAmount: p.allocatedAmount || 0,
      isReversed: Boolean(p.isReversed),
    };
    map.set(id, {
      id,
      entityType: 'payments',
      recordId: p.id,
      appVersion: 1,
      sheetVersion: 1,
      appUpdatedAt: p.createdAt || nowIso,
      sheetUpdatedAt: p.createdAt || nowIso,
      lastSyncedAt: nowIso,
      lastSyncedHash: stableHash(snap),
      baselineSnapshot: snap,
      syncStatus: 'SYNCED',
      lastSyncId: syncId,
    });
  });

  pools.vatInvoices.forEach((v) => {
    const id = `vat_invoices::${v.id}`;
    const snap = { totalWithVat: v.totalWithVat, status: v.status };
    map.set(id, {
      id,
      entityType: 'vat_invoices',
      recordId: v.id,
      appVersion: 1,
      sheetVersion: 1,
      appUpdatedAt: v.updatedAt || v.createdAt || nowIso,
      sheetUpdatedAt: v.updatedAt || v.createdAt || nowIso,
      lastSyncedAt: nowIso,
      lastSyncedHash: stableHash(snap),
      baselineSnapshot: snap,
      syncStatus: 'SYNCED',
      lastSyncId: syncId,
    });
  });

  return Array.from(map.values());
}

// ==========================================
// 4. CONTROLLED PULL, CONFLICT DETECTION & FINANCIAL INTEGRITY GUARDS
// ==========================================

export interface SheetTableData {
  headers: string[];
  rows: string[][];
}

function getColIndex(headers: string[], candidates: string[], fallbackIndex: number): number {
  const lowerHeaders = headers.map((h) => h.trim().toLowerCase());
  for (const name of candidates) {
    const idx = lowerHeaders.indexOf(name.toLowerCase());
    if (idx >= 0) return idx;
  }
  return fallbackIndex;
}

function readCell(row: string[], idx: number): string {
  return idx >= 0 && idx < row.length ? String(row[idx] ?? '').trim() : '';
}

export function parseSheetNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  const str = String(raw ?? '').trim();
  if (!str) return NaN;

  let cleaned = str
    .replace(/[₫đĐ]/gi, '')
    .replace(/\bvnd\b/gi, '')
    .replace(/[\s\u00A0]+/g, '')
    .trim();
  if (!cleaned) return NaN;
  if (!/^[+-]?[\d.,]+$/.test(cleaned)) return NaN;

  const commaCount = (cleaned.match(/,/g) || []).length;
  const dotCount = (cleaned.match(/\./g) || []).length;

  if (commaCount > 0 && dotCount > 0) {
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    if (lastComma > lastDot) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (commaCount > 1) {
    cleaned = cleaned.replace(/,/g, '');
  } else if (dotCount > 1) {
    cleaned = cleaned.replace(/\./g, '');
  } else if (commaCount === 1) {
    const parts = cleaned.split(',');
    const absInt = parts[0].replace(/^[+-]/, '');
    if (parts[1].length === 3 && absInt.length >= 1 && /^\d+$/.test(absInt)) {
      cleaned = parts[0] + parts[1];
    } else {
      cleaned = parts[0] + '.' + parts[1];
    }
  } else if (dotCount === 1) {
    const parts = cleaned.split('.');
    const absInt = parts[0].replace(/^[+-]/, '');
    if (parts[1].length === 3 && absInt !== '0' && absInt.length >= 1 && /^\d+$/.test(absInt)) {
      cleaned = parts[0] + parts[1];
    }
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function isValidDateString(val: string): boolean {
  if (!val) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const d = new Date(val + 'T00:00:00Z');
  return !isNaN(d.getTime());
}

export interface PullProcessorInput {
  pools: {
    customers: Customer[];
    orders: Order[];
    deliveries: DeliveryRecord[];
    payments: PaymentTransaction[];
    allocations: PaymentAllocation[];
    advances: CustomerAdvance[];
    vatInvoices?: VatInvoice[];
  };
  tables: {
    customers?: SheetTableData;
    catalog?: SheetTableData;
    orders?: SheetTableData;
    deliveries?: SheetTableData;
    payments?: SheetTableData;
    allocations?: SheetTableData;
    advances?: SheetTableData;
    dataVersions?: SheetTableData;
  };
  existingDataVersions: DataVersionEntry[];
  existingConflicts: SyncConflictEntry[];
  operatorName: string;
  nowIso?: string;
}

export interface PullProcessorOutput {
  updatedOrders: Order[];
  updatedCustomers: Customer[];
  touchedOrderIds: string[];
  touchedCustomerIds: string[];
  conflicts: SyncConflictEntry[];
  errors: SyncErrorEntry[];
  audits: DataAuditEntry[];
  pulledCount: number;
  updatedDataVersions: DataVersionEntry[];
}

export function processControlledPull(input: PullProcessorInput): PullProcessorOutput {
  const now = input.nowIso || new Date().toISOString();
  const customerMap = new Map(input.pools.customers.map((c) => [c.id, { ...c }]));
  const orderMap = new Map(input.pools.orders.map((o) => [o.id, { ...o }]));
  const versionMap = new Map(input.existingDataVersions.map((v) => [v.id, { ...v }]));

  const conflicts: SyncConflictEntry[] = [];
  const errors: SyncErrorEntry[] = [];
  const audits: DataAuditEntry[] = [];
  const touchedOrderIds = new Set<string>();
  const touchedCustomerIds = new Set<string>();
  let pulledCount = 0;

  // Merge Sheet DATA_VERSION rows if local version map doesn't have baseline
  if (input.tables.dataVersions && input.tables.dataVersions.rows.length > 0) {
    const h = input.tables.dataVersions.headers;
    const iKey = getColIndex(h, ['ENTITY_KEY'], 0);
    const iType = getColIndex(h, ['PhanHe'], 1);
    const iRec = getColIndex(h, ['RecordID'], 2);
    const iAppV = getColIndex(h, ['AppVersion'], 3);
    const iSheetV = getColIndex(h, ['SheetVersion'], 4);
    const iAppAt = getColIndex(h, ['AppUpdatedAt'], 5);
    const iSheetAt = getColIndex(h, ['SheetUpdatedAt'], 6);
    const iLastSync = getColIndex(h, ['LastSyncedAt'], 7);
    const iHash = getColIndex(h, ['LastSyncedHash'], 8);
    const iSyncId = getColIndex(h, ['LastSyncId'], 10);

    input.tables.dataVersions.rows.forEach((row) => {
      const key = readCell(row, iKey);
      if (!key || versionMap.has(key)) return;
      versionMap.set(key, {
        id: key,
        entityType: (readCell(row, iType) || 'orders') as DataVersionEntry['entityType'],
        recordId: readCell(row, iRec),
        appVersion: parseSheetNumber(readCell(row, iAppV)) || 1,
        sheetVersion: parseSheetNumber(readCell(row, iSheetV)) || 1,
        appUpdatedAt: readCell(row, iAppAt),
        sheetUpdatedAt: readCell(row, iSheetAt),
        lastSyncedAt: readCell(row, iLastSync),
        lastSyncedHash: readCell(row, iHash),
        syncStatus: 'SYNCED',
        lastSyncId: readCell(row, iSyncId),
      });
    });
  }

  // Track already-unresolved conflicts so we don't spam duplicates
  const hasOpenConflict = (entityType: SyncConflictEntry['entityType'], recordId: string) =>
    input.existingConflicts.some(
      (c) => !c.resolution && c.entityType === entityType && c.recordId === recordId
    ) || conflicts.some((c) => c.entityType === entityType && c.recordId === recordId);

  // ------------------------------------------
  // 1. PULL CUSTOMERS (Controlled + Validation + Conflict Check)
  // ------------------------------------------
  const custTable = input.tables.customers;
  if (custTable && custTable.rows.length > 0) {
    const h = custTable.headers;
    const iId = getColIndex(h, ['MaKH', 'Mã KH'], 0);
    const iName = getColIndex(h, ['TenKhachHang', 'Tên Khách Hàng'], 1);
    const iType = getColIndex(h, ['LoaiKhach', 'Loại Khách'], 2);
    const iPhone = getColIndex(h, ['SoDienThoai', 'Điện Thoại'], 3);
    const iAddr = getColIndex(h, ['DiaChi', 'Địa Chỉ'], 4);
    const iEmail = getColIndex(h, ['Email'], 5);
    const iContact = getColIndex(h, ['NguoiLienHe'], 6);
    const iComp = getColIndex(h, ['TenCongTyVAT'], 7);
    const iTax = getColIndex(h, ['MaSoThue', 'Mã Số Thuế'], 8);
    const iCredit = getColIndex(h, ['HanMucNo', 'Hạn Mức Nợ'], 9);
    const iTerm = getColIndex(h, ['HanThanhToanNgay', 'Hạn Thanh Toán'], 10);
    const iNotes = getColIndex(h, ['GhiChu', 'Ghi Chú'], 11);
    const iUpdatedAt = getColIndex(h, ['ThoiGianCapNhat'], 14);

    custTable.rows.forEach((row) => {
      const code = readCell(row, iId);
      const name = readCell(row, iName);
      if (!code || code === 'TONG_CONG') return;
      if (!name) {
        errors.push({
          id: `ERR-VAL-CUS-${code}-${Date.now()}`,
          entityType: 'customers',
          recordId: code,
          errorCode: 'VALIDATION_ERROR',
          errorMessage: `Khách hàng ${code} trên Google Sheets bị trống tên (TenKhachHang bắt buộc).`,
          timestamp: now,
          status: 'unresolved',
          rawSheetValue: row,
        });
        return;
      }

      const rawCredit = readCell(row, iCredit);
      const rawTerm = readCell(row, iTerm);
      const creditLimit = rawCredit === '' ? 0 : parseSheetNumber(rawCredit);
      const paymentTermDays = rawTerm === '' ? 0 : parseSheetNumber(rawTerm);
      if (isNaN(creditLimit) || creditLimit < 0 || isNaN(paymentTermDays) || paymentTermDays < 0) {
        errors.push({
          id: `ERR-VAL-CUS-${code}-${Date.now()}`,
          entityType: 'customers',
          recordId: code,
          errorCode: 'VALIDATION_ERROR',
          errorMessage: `Khách hàng ${code} trên Sheets có HanMucNo (${rawCredit}) hoặc HanThanhToanNgay (${rawTerm}) âm/không hợp lệ.`,
          timestamp: now,
          status: 'unresolved',
          rawSheetValue: { creditLimit: rawCredit, paymentTermDays: rawTerm },
        });
        return;
      }

      const sheetBaselineObj = {
        name,
        customerType: readCell(row, iType) === 'Khách Lẻ' ? 'Khách Lẻ' : 'Khách Sỉ',
        phone: readCell(row, iPhone),
        address: readCell(row, iAddr),
        email: readCell(row, iEmail),
        contactPerson: readCell(row, iContact),
        companyName: readCell(row, iComp),
        taxCode: readCell(row, iTax),
        creditLimit,
        paymentTermDays,
        notes: readCell(row, iNotes),
      };
      const sheetHash = stableHash(sheetBaselineObj);
      const sheetUpdatedAt = readCell(row, iUpdatedAt) || now;

      const existing = customerMap.get(code);
      if (existing) {
        const appBaselineObj = buildCustomerBaseline(existing);
        const appHash = stableHash(appBaselineObj);
        if (appHash === sheetHash) return; // Identical, no-op

        const ver = versionMap.get(`customers::${code}`);
        const appChangedSinceSync = ver
          ? appHash !== ver.lastSyncedHash
          : Boolean(existing.updatedAt && ver === undefined && sheetUpdatedAt && existing.updatedAt > sheetUpdatedAt);
        const sheetChangedSinceSync = ver ? sheetHash !== ver.lastSyncedHash : true;

        if (ver && appChangedSinceSync && !sheetChangedSinceSync) {
          // App has newer un-pushed edits; do NOT overwrite App with older Sheet data!
          return;
        }

        if (appChangedSinceSync && sheetChangedSinceSync) {
          if (!hasOpenConflict('customers', code)) {
            const changedFields = Object.keys(appBaselineObj).filter(
              (k) => JSON.stringify(appBaselineObj[k]) !== JSON.stringify((sheetBaselineObj as any)[k])
            );
            conflicts.push({
              id: `CONF-CUS-${code}-${Date.now()}`,
              entityType: 'customers',
              recordId: code,
              recordName: existing.name,
              fieldName: changedFields.join(', ') || 'Customer Info',
              appValue: appBaselineObj,
              sheetValue: sheetBaselineObj,
              appSnapshot: appBaselineObj,
              sheetSnapshot: sheetBaselineObj,
              appVersion: ver?.appVersion || 1,
              sheetVersion: ver?.sheetVersion || 1,
              appUpdatedAt: existing.updatedAt || existing.createdAt || '',
              sheetUpdatedAt,
              operator: input.operatorName,
            });
            audits.push({
              id: `AUDIT-CONF-CUS-${code}-${Date.now()}`,
              entityType: 'customers',
              recordId: code,
              action: 'CONFLICT_DETECTED',
              changedBy: input.operatorName,
              timestamp: now,
              fieldChanged: changedFields.join(', '),
              oldValue: appBaselineObj,
              newValue: sheetBaselineObj,
              note: 'Phát hiện sửa đồng thời trên App và Sheets — tạm giữ để người dùng chọn.',
            });
          }
          return;
        }

        const updatedCustomer: Customer = {
          ...existing,
          name: sheetBaselineObj.name,
          customerType: sheetBaselineObj.customerType as 'Khách Sỉ' | 'Khách Lẻ',
          phone: sheetBaselineObj.phone,
          address: sheetBaselineObj.address,
          email: sheetBaselineObj.email || existing.email,
          contactPerson: sheetBaselineObj.contactPerson || existing.contactPerson,
          companyName: sheetBaselineObj.companyName || existing.companyName,
          taxCode: sheetBaselineObj.taxCode,
          creditLimit: sheetBaselineObj.creditLimit,
          paymentTermDays: sheetBaselineObj.paymentTermDays,
          notes: sheetBaselineObj.notes,
          updatedAt: now,
        };
        customerMap.set(code, updatedCustomer);
        touchedCustomerIds.add(code);
        pulledCount++;
        versionMap.set(`customers::${code}`, {
          id: `customers::${code}`,
          entityType: 'customers',
          recordId: code,
          appVersion: (ver?.appVersion || 1) + 1,
          sheetVersion: (ver?.sheetVersion || 1) + 1,
          appUpdatedAt: now,
          sheetUpdatedAt: now,
          lastSyncedAt: now,
          lastSyncedHash: sheetHash,
          baselineSnapshot: sheetBaselineObj,
          syncStatus: 'SYNCED',
          lastSyncId: `PULL-${now}`,
        });
        audits.push({
          id: `AUDIT-PULL-CUS-${code}-${Date.now()}`,
          entityType: 'customers',
          recordId: code,
          action: 'PULL_UPDATE',
          changedBy: input.operatorName,
          timestamp: now,
          fieldChanged: 'Customer Info',
          oldValue: appBaselineObj,
          newValue: sheetBaselineObj,
        });
      } else {
        const newCust: Customer = {
          id: code,
          name: sheetBaselineObj.name,
          customerType: sheetBaselineObj.customerType as 'Khách Sỉ' | 'Khách Lẻ',
          phone: sheetBaselineObj.phone,
          address: sheetBaselineObj.address,
          email: sheetBaselineObj.email,
          contactPerson: sheetBaselineObj.contactPerson,
          companyName: sheetBaselineObj.companyName,
          taxCode: sheetBaselineObj.taxCode,
          creditLimit: sheetBaselineObj.creditLimit,
          paymentTermDays: sheetBaselineObj.paymentTermDays,
          notes: sheetBaselineObj.notes || 'Tạo từ Google Sheets',
          customProducts: [],
          createdAt: now,
          updatedAt: now,
        };
        customerMap.set(code, newCust);
        touchedCustomerIds.add(code);
        pulledCount++;
        versionMap.set(`customers::${code}`, {
          id: `customers::${code}`,
          entityType: 'customers',
          recordId: code,
          appVersion: 1,
          sheetVersion: 1,
          appUpdatedAt: now,
          sheetUpdatedAt: now,
          lastSyncedAt: now,
          lastSyncedHash: sheetHash,
          baselineSnapshot: sheetBaselineObj,
          syncStatus: 'SYNCED',
          lastSyncId: `PULL-${now}`,
        });
        audits.push({
          id: `AUDIT-PULL-CUS-NEW-${code}-${Date.now()}`,
          entityType: 'customers',
          recordId: code,
          action: 'PULL_CREATE',
          changedBy: input.operatorName,
          timestamp: now,
          fieldChanged: 'New Customer',
          newValue: newCust.name,
        });
      }
    });
  }

  // ------------------------------------------
  // 2. PULL PRODUCT CATALOG (SanPham_BangGia -> Customer.customProducts)
  // ------------------------------------------
  const catalogTable = input.tables.catalog;
  if (catalogTable && catalogTable.rows.length > 0) {
    const h = catalogTable.headers;
    const iProdId = getColIndex(h, ['MaSP'], 0);
    const iCusId = getColIndex(h, ['MaKH'], 1);
    const iProdCode = getColIndex(h, ['MaMauSP'], 3);
    const iProdName = getColIndex(h, ['TenSanPham'], 4);
    const iCat = getColIndex(h, ['TheLoai'], 5);
    const iMat = getColIndex(h, ['ChatLieu'], 6);
    const iPrice = getColIndex(h, ['DonGiaChuan', 'DonGiaRieng'], 7);
    const iWholesale = getColIndex(h, ['GiaSi'], 8);
    const iRetail = getColIndex(h, ['GiaLe'], 9);
    const iNotes = getColIndex(h, ['GhiChu'], 13);

    catalogTable.rows.forEach((row) => {
      const prodId = readCell(row, iProdId);
      const cusId = readCell(row, iCusId);
      const prodName = readCell(row, iProdName);
      if (!cusId || !prodName) return;

      const cust = customerMap.get(cusId);
      if (!cust) return;

      const unitPrice = parseSheetNumber(readCell(row, iPrice));
      const wholesalePrice =
        readCell(row, iWholesale) !== '' ? parseSheetNumber(readCell(row, iWholesale)) : unitPrice;
      const retailPrice =
        readCell(row, iRetail) !== '' ? parseSheetNumber(readCell(row, iRetail)) : unitPrice;
      if (isNaN(unitPrice) || unitPrice < 0 || isNaN(wholesalePrice) || wholesalePrice < 0) {
        errors.push({
          id: `ERR-VAL-CAT-${prodId || prodName}-${Date.now()}`,
          entityType: 'catalog',
          recordId: prodId || `${cusId}:${prodName}`,
          errorCode: 'VALIDATION_ERROR',
          errorMessage: `Mẫu sản phẩm "${prodName}" (${cusId}) có đơn giá âm hoặc không hợp lệ trên Sheets.`,
          timestamp: now,
          status: 'unresolved',
        });
        return;
      }

      const list = [...(cust.customProducts || [])];
      const idx = list.findIndex(
        (p) => (prodId && p.id === prodId) || p.name.trim().toLowerCase() === prodName.toLowerCase()
      );
      const nextNotes = readCell(row, iNotes);
      const prodCode = readCell(row, iProdCode);
      const cat = readCell(row, iCat);
      const mat = readCell(row, iMat);

      if (idx >= 0) {
        const cur = list[idx];
        const changed =
          cur.unitPrice !== unitPrice ||
          (cur.notes || '') !== nextNotes ||
          (cur.wholesalePrice ?? cur.unitPrice) !== wholesalePrice ||
          (cur.retailPrice ?? cur.unitPrice) !== retailPrice;
        if (changed) {
          list[idx] = {
            ...cur,
            productCode: prodCode || cur.productCode,
            category: cat || cur.category,
            material: mat || cur.material,
            unitPrice,
            wholesalePrice,
            retailPrice,
            notes: nextNotes,
          };
          customerMap.set(cusId, { ...cust, customProducts: list, updatedAt: now });
          touchedCustomerIds.add(cusId);
          pulledCount++;
        }
      } else {
        const newProd: CustomerProduct = {
          id: prodId || `${cusId}-SP-${list.length + 1}`,
          customerId: cusId,
          productCode: prodCode || undefined,
          name: prodName,
          category: cat || 'Áo',
          material: mat || 'Vải chuẩn',
          unitPrice,
          wholesalePrice,
          retailPrice,
          notes: nextNotes,
        };
        list.push(newProd);
        customerMap.set(cusId, { ...cust, customProducts: list, updatedAt: now });
        touchedCustomerIds.add(cusId);
        pulledCount++;
      }
    });
  }

  // ------------------------------------------
  // 3. PULL ORDERS (Controlled Production/Status/Notes + Version Conflict + Financial Guard)
  // ------------------------------------------
  const orderTable = input.tables.orders;
  if (orderTable && orderTable.rows.length > 0) {
    const h = orderTable.headers;
    const iId = getColIndex(h, ['MaDonHang', 'Mã Đơn'], 0);
    const iDeadline = getColIndex(h, ['HanGiaoHang'], 5);
    const iStage = getColIndex(h, ['TienDoSanXuat'], 8);
    const iStatus = getColIndex(h, ['TrangThaiDonHang'], 9);
    const iProduced = getColIndex(h, ['SL_DaMay'], 10);
    const iDefect = getColIndex(h, ['SL_Loi'], 11);
    const iTotalWithVat = getColIndex(h, ['TongTienCoVAT', 'TongPhaiThuCoVAT'], 17);
    const iPaid = getColIndex(h, ['DaThanhToan'], 18);
    const iDebt = getColIndex(h, ['CongNoDonHang'], 20);
    const iNotes = getColIndex(h, ['GhiChu'], 21);
    const iVersion = getColIndex(h, ['PhienBan'], 22);
    const iUpdatedAt = getColIndex(h, ['ThoiGianCapNhat'], 23);

    orderTable.rows.forEach((row) => {
      const orderId = readCell(row, iId);
      if (!orderId) return;
      const existing = orderMap.get(orderId);
      if (!existing) return;

      // Guard 3A: Detect direct financial manipulation on DonHang tab
      const rawSheetTotal = readCell(row, iTotalWithVat);
      const rawSheetPaid = readCell(row, iPaid);
      const rawSheetDebt = readCell(row, iDebt);
      const sheetTotal = rawSheetTotal !== '' ? parseSheetNumber(rawSheetTotal) : existing.totalWithVat;
      const sheetPaid =
        rawSheetPaid !== '' ? parseSheetNumber(rawSheetPaid) : (existing.paidAmount ?? existing.deposit ?? 0);
      const sheetDebt = rawSheetDebt !== '' ? parseSheetNumber(rawSheetDebt) : existing.remainingDebt;
      const appPaid = existing.paidAmount ?? existing.deposit ?? 0;

      if (
        (!isNaN(sheetTotal) && Math.abs(sheetTotal - existing.totalWithVat) > 100) ||
        (!isNaN(sheetPaid) && Math.abs(sheetPaid - appPaid) > 100) ||
        (!isNaN(sheetDebt) && Math.abs(sheetDebt - existing.remainingDebt) > 100)
      ) {
        errors.push({
          id: `ERR-FIN-ORD-${orderId}-${Date.now()}`,
          entityType: 'orders',
          recordId: orderId,
          errorCode: 'UNAUTHORIZED_FINANCIAL_EDIT',
          errorMessage: `Từ chối ghi đè số tiền/công nợ đơn ${orderId} từ Sheets (Tổng/Đã thu/Nợ trên Sheet khác Data Core). Mọi thay đổi tiền phải thực hiện qua Phiếu Thu hoặc Điều Chỉnh Giá trên App.`,
          timestamp: now,
          status: 'unresolved',
          rawAppValue: {
            totalWithVat: existing.totalWithVat,
            paidAmount: appPaid,
            remainingDebt: existing.remainingDebt,
          },
          rawSheetValue: { totalWithVat: sheetTotal, paidAmount: sheetPaid, remainingDebt: sheetDebt },
        });
      }

      // Guard 3B: Validate allowed editable fields
      const stageRaw = readCell(row, iStage);
      const statusRaw = readCell(row, iStatus);
      const producedRaw = readCell(row, iProduced);
      const defectRaw = readCell(row, iDefect);
      const deadlineRaw = readCell(row, iDeadline);
      const notesRaw = readCell(row, iNotes);
      const sheetUpdatedAt = readCell(row, iUpdatedAt) || now;
      const sheetVersion = parseSheetNumber(readCell(row, iVersion)) || 1;

      const producedQty = producedRaw === '' ? (existing.producedQty || 0) : parseSheetNumber(producedRaw);
      const defectQty = defectRaw === '' ? (existing.defectQty || 0) : parseSheetNumber(defectRaw);

      if (isNaN(producedQty) || producedQty < 0 || isNaN(defectQty) || defectQty < 0) {
        errors.push({
          id: `ERR-VAL-ORD-${orderId}-${Date.now()}`,
          entityType: 'orders',
          recordId: orderId,
          errorCode: 'VALIDATION_ERROR',
          errorMessage: `Đơn ${orderId}: SL đã may (${producedRaw}) hoặc SL lỗi (${defectRaw}) trên Sheets không hợp lệ (số âm).`,
          timestamp: now,
          status: 'unresolved',
        });
        return;
      }
      if (stageRaw && !ALLOWED_PRODUCTION_STAGES.includes(stageRaw as ProductionStage)) {
        errors.push({
          id: `ERR-VAL-ORD-STG-${orderId}-${Date.now()}`,
          entityType: 'orders',
          recordId: orderId,
          errorCode: 'VALIDATION_ERROR',
          errorMessage: `Đơn ${orderId}: Tiến độ sản xuất "${stageRaw}" trên Sheets không nằm trong danh sách chuẩn (${ALLOWED_PRODUCTION_STAGES.join(', ')}).`,
          timestamp: now,
          status: 'unresolved',
        });
        return;
      }
      if (deadlineRaw && !isValidDateString(deadlineRaw)) {
        errors.push({
          id: `ERR-VAL-ORD-DL-${orderId}-${Date.now()}`,
          entityType: 'orders',
          recordId: orderId,
          errorCode: 'VALIDATION_ERROR',
          errorMessage: `Đơn ${orderId}: Hạn giao hàng "${deadlineRaw}" không đúng định dạng YYYY-MM-DD.`,
          timestamp: now,
          status: 'unresolved',
        });
        return;
      }

      // Note: Do not revert autoStatus ('Đã giao' vs 'Đang SX') into inputStatus if sheet col stored autoStatus
      const resolvedInputStatus: Order['inputStatus'] = ALLOWED_ORDER_INPUT_STATUSES.includes(
        statusRaw as Order['inputStatus']
      )
        ? (statusRaw as Order['inputStatus'])
        : existing.inputStatus;

      const sheetBaselineObj = {
        productionStage: (stageRaw || existing.productionStage || 'Chưa cọc') as ProductionStage,
        inputStatus: resolvedInputStatus,
        producedQty,
        defectQty,
        deadline: deadlineRaw || existing.deadline || '',
        notes: notesRaw,
      };
      const sheetHash = stableHash(sheetBaselineObj);
      const appBaselineObj = buildOrderBaseline(existing);
      const appHash = stableHash(appBaselineObj);

      if (appHash === sheetHash) return; // No differences in editable fields

      const ver = versionMap.get(`orders::${orderId}`);
      const appChangedSinceSync = ver
        ? appHash !== ver.lastSyncedHash || (existing.version || 1) > ver.appVersion
        : (existing.version || 1) > sheetVersion;
      const sheetChangedSinceSync = ver ? sheetHash !== ver.lastSyncedHash : true;

      if (ver && appChangedSinceSync && !sheetChangedSinceSync) {
        // App updated locally while Sheet still holds old baseline -> preserve App!
        return;
      }

      if (appChangedSinceSync && sheetChangedSinceSync) {
        if (!hasOpenConflict('orders', orderId)) {
          const changedFields = Object.keys(appBaselineObj).filter(
            (k) => JSON.stringify(appBaselineObj[k]) !== JSON.stringify((sheetBaselineObj as any)[k])
          );
          conflicts.push({
            id: `CONF-ORD-${orderId}-${Date.now()}`,
            entityType: 'orders',
            recordId: orderId,
            recordName: `${existing.customerName} - ${existing.productName}`,
            fieldName: changedFields.join(', ') || 'Order Fields',
            appValue: appBaselineObj,
            sheetValue: sheetBaselineObj,
            appSnapshot: appBaselineObj,
            sheetSnapshot: sheetBaselineObj,
            appVersion: existing.version || ver?.appVersion || 1,
            sheetVersion,
            appUpdatedAt: existing.updatedAt || existing.createdAt || '',
            sheetUpdatedAt,
            operator: input.operatorName,
          });
          audits.push({
            id: `AUDIT-CONF-ORD-${orderId}-${Date.now()}`,
            entityType: 'orders',
            recordId: orderId,
            action: 'CONFLICT_DETECTED',
            changedBy: input.operatorName,
            timestamp: now,
            fieldChanged: changedFields.join(', '),
            oldValue: appBaselineObj,
            newValue: sheetBaselineObj,
            note: 'Phát hiện xung đột sửa đồng thời đơn hàng trên App và Sheets.',
          });
        }
        return;
      }

      // Safe to apply Sheet updates to App
      const logEntry: OrderChangeLogEntry = {
        id: `LOG-SHEET-${Date.now()}-${orderId}`,
        at: now,
        action: 'Đồng bộ cập nhật từ Google Sheets',
        field: 'productionStage / producedQty / notes',
        oldValue: `${existing.productionStage} (May: ${existing.producedQty || 0})`,
        newValue: `${sheetBaselineObj.productionStage} (May: ${sheetBaselineObj.producedQty})`,
        changedBy: input.operatorName,
      };
      const nextVersion = (existing.version || 1) + 1;
      const recalced = recalculateOrder({
        ...existing,
        productionStage: sheetBaselineObj.productionStage,
        inputStatus: sheetBaselineObj.inputStatus,
        producedQty: sheetBaselineObj.producedQty,
        defectQty: sheetBaselineObj.defectQty,
        deadline: sheetBaselineObj.deadline,
        notes: sheetBaselineObj.notes,
        version: nextVersion,
        changeHistory: [logEntry, ...(existing.changeHistory || [])].slice(0, 80),
        updatedAt: now,
      }) as Order;

      orderMap.set(orderId, recalced);
      touchedOrderIds.add(orderId);
      pulledCount++;
      versionMap.set(`orders::${orderId}`, {
        id: `orders::${orderId}`,
        entityType: 'orders',
        recordId: orderId,
        appVersion: nextVersion,
        sheetVersion: nextVersion,
        appUpdatedAt: now,
        sheetUpdatedAt: now,
        lastSyncedAt: now,
        lastSyncedHash: sheetHash,
        baselineSnapshot: sheetBaselineObj,
        syncStatus: 'SYNCED',
        lastSyncId: `PULL-${now}`,
      });
      audits.push({
        id: `AUDIT-PULL-ORD-${orderId}-${Date.now()}`,
        entityType: 'orders',
        recordId: orderId,
        action: 'PULL_UPDATE',
        changedBy: input.operatorName,
        timestamp: now,
        fieldChanged: 'Production Stage / Qty / Notes',
        oldValue: appBaselineObj,
        newValue: sheetBaselineObj,
      });
    });
  }

  // ------------------------------------------
  // 4. FINANCIAL INTEGRITY AUDIT (PAYMENTS, DELIVERIES, ALLOCATIONS, ADVANCES)
  // ------------------------------------------
  if (input.tables.payments && input.tables.payments.rows.length > 0) {
    const h = input.tables.payments.headers;
    const iId = getColIndex(h, ['PAYMENT_ID'], 0);
    const iAmt = getColIndex(h, ['SoTienThu'], 6);
    const iMethod = getColIndex(h, ['PhuongThuc'], 10);
    const iStatus = getColIndex(h, ['TrangThaiHuy'], 15);
    const appPayMap = new Map(input.pools.payments.map((p) => [p.id, p]));
    const sheetPayIds = new Set<string>();

    input.tables.payments.rows.forEach((row) => {
      const payId = readCell(row, iId);
      if (!payId) return;
      sheetPayIds.add(payId);
      const appPay = appPayMap.get(payId);
      if (!appPay) return;

      const sheetAmount = parseSheetNumber(readCell(row, iAmt));
      const sheetMethod = readCell(row, iMethod);
      const sheetStatus = readCell(row, iStatus);
      const expectedStatus = appPay.isReversed ? 'ĐÃ HOÀN TRẢ/HỦY' : 'HỢP LỆ';

      if (
        isNaN(sheetAmount) ||
        Math.abs(sheetAmount - appPay.amount) > 1 ||
        (sheetMethod && sheetMethod !== appPay.method) ||
        (sheetStatus && sheetStatus !== expectedStatus)
      ) {
        errors.push({
          id: `ERR-FIN-PAY-${payId}-${Date.now()}`,
          entityType: 'payments',
          recordId: payId,
          errorCode: 'UNAUTHORIZED_FINANCIAL_EDIT',
          errorMessage: `Phát hiện sửa trực tiếp phiếu thu ${payId} trên Sheets (Sheet: ${
            isNaN(sheetAmount) ? readCell(row, iAmt) : `${sheetAmount.toLocaleString()}đ`
          } / ${sheetMethod} / ${sheetStatus} ≠ App: ${appPay.amount.toLocaleString()}đ / ${appPay.method} / ${expectedStatus}). Đã từ chối ghi đè Data Core!`,
          timestamp: now,
          status: 'unresolved',
          rawAppValue: { amount: appPay.amount, method: appPay.method, status: expectedStatus },
          rawSheetValue: { amount: isNaN(sheetAmount) ? readCell(row, iAmt) : sheetAmount, method: sheetMethod, status: sheetStatus },
        });
      }
    });

    // Detect if a confirmed payment row was deleted on Sheets
    input.pools.payments.forEach((p) => {
      if (!p.isReversed && !sheetPayIds.has(p.id)) {
        errors.push({
          id: `ERR-DEL-PAY-${p.id}-${Date.now()}`,
          entityType: 'payments',
          recordId: p.id,
          errorCode: 'MISSING_FINANCIAL_ROW',
          errorMessage: `Phiếu thu ${p.id} (${p.amount.toLocaleString()}đ) bị thiếu/xóa trên Google Sheets. Data Core giữ nguyên phiếu thu; vui lòng đồng bộ lại APP → SHEETS.`,
          timestamp: now,
          status: 'unresolved',
          rawAppValue: p.amount,
          rawSheetValue: null,
        });
      }
    });
  }

  if (input.tables.deliveries && input.tables.deliveries.rows.length > 0) {
    const h = input.tables.deliveries.headers;
    const iId = getColIndex(h, ['DELIVERY_ID'], 0);
    const iTotal = getColIndex(h, ['GiaTriGiaoCoVAT'], 10);
    const iPaid = getColIndex(h, ['DaPhanBoThanhToan'], 11);
    const iDebt = getColIndex(h, ['CongNoConLai'], 12);
    const appDelMap = new Map(input.pools.deliveries.map((d) => [d.id, d]));
    const sheetDelIds = new Set<string>();

    input.tables.deliveries.rows.forEach((row) => {
      const delId = readCell(row, iId);
      if (!delId) return;
      sheetDelIds.add(delId);
      const appDel = appDelMap.get(delId);
      if (!appDel) return;

      const sTotal = parseSheetNumber(readCell(row, iTotal));
      const sPaid = parseSheetNumber(readCell(row, iPaid));
      const sDebt = parseSheetNumber(readCell(row, iDebt));
      if (
        Math.abs((isNaN(sTotal) ? appDel.totalAmount : sTotal) - appDel.totalAmount) > 100 ||
        Math.abs((isNaN(sPaid) ? appDel.paidAmount : sPaid) - appDel.paidAmount) > 100 ||
        Math.abs((isNaN(sDebt) ? appDel.remainingDebt : sDebt) - appDel.remainingDebt) > 100
      ) {
        errors.push({
          id: `ERR-FIN-DEL-${delId}-${Date.now()}`,
          entityType: 'deliveries',
          recordId: delId,
          errorCode: 'UNAUTHORIZED_BILL_EDIT',
          errorMessage: `Phát hiện chỉnh sửa giá trị/thanh toán Bill ${appDel.deliveryNumber} (${delId}) trực tiếp trên Sheets. Không cho phép ghi đè bill đã khóa!`,
          timestamp: now,
          status: 'unresolved',
          rawAppValue: {
            totalAmount: appDel.totalAmount,
            paidAmount: appDel.paidAmount,
            remainingDebt: appDel.remainingDebt,
          },
          rawSheetValue: { totalAmount: sTotal, paidAmount: sPaid, remainingDebt: sDebt },
        });
      }
    });

    input.pools.deliveries.forEach((d) => {
      if (!d.isVoided && !sheetDelIds.has(d.id)) {
        errors.push({
          id: `ERR-DEL-BILL-${d.id}-${Date.now()}`,
          entityType: 'deliveries',
          recordId: d.id,
          errorCode: 'MISSING_FINANCIAL_ROW',
          errorMessage: `Bill giao hàng ${d.deliveryNumber} (${d.id}) bị xóa/thiếu trên Google Sheets. Data Core giữ nguyên công nợ bill.`,
          timestamp: now,
          status: 'unresolved',
          rawAppValue: d.totalAmount,
          rawSheetValue: null,
        });
      }
    });
  }

  if (input.tables.allocations && input.tables.allocations.rows.length > 0) {
    const h = input.tables.allocations.headers;
    const iId = getColIndex(h, ['ALLOC_ID'], 0);
    const iAmt = getColIndex(h, ['SoTienPhanBo'], 7);
    const appAllocMap = new Map(input.pools.allocations.map((a) => [a.id, a]));

    input.tables.allocations.rows.forEach((row) => {
      const allocId = readCell(row, iId);
      if (!allocId) return;
      const appAlloc = appAllocMap.get(allocId);
      if (!appAlloc) return;
      const sAmt = parseSheetNumber(readCell(row, iAmt));
      if (!isNaN(sAmt) && Math.abs(sAmt - appAlloc.allocatedAmount) > 1) {
        errors.push({
          id: `ERR-FIN-ALLOC-${allocId}-${Date.now()}`,
          entityType: 'payment_allocations',
          recordId: allocId,
          errorCode: 'UNAUTHORIZED_ALLOCATION_EDIT',
          errorMessage: `Phát hiện sửa dòng phân bổ ${allocId} trên Sheets (${sAmt.toLocaleString()}đ ≠ ${appAlloc.allocatedAmount.toLocaleString()}đ). Đã chặn!`,
          timestamp: now,
          status: 'unresolved',
          rawAppValue: appAlloc.allocatedAmount,
          rawSheetValue: sAmt,
        });
      }
    });
  }

  if (input.tables.advances && input.tables.advances.rows.length > 0) {
    const h = input.tables.advances.headers;
    const iId = getColIndex(h, ['ADV_ID'], 0);
    const iOrig = getColIndex(h, ['SoTienBanDau'], 4);
    const iRem = getColIndex(h, ['SoTienConLai'], 6);
    const appAdvMap = new Map(input.pools.advances.map((a) => [a.id, a]));

    input.tables.advances.rows.forEach((row) => {
      const advId = readCell(row, iId);
      if (!advId) return;
      const appAdv = appAdvMap.get(advId);
      if (!appAdv) return;
      const sOrig = parseSheetNumber(readCell(row, iOrig));
      const sRem = parseSheetNumber(readCell(row, iRem));
      if (
        (!isNaN(sOrig) && Math.abs(sOrig - appAdv.originalAmount) > 1) ||
        (!isNaN(sRem) && Math.abs(sRem - appAdv.remainingAmount) > 1)
      ) {
        errors.push({
          id: `ERR-FIN-ADV-${advId}-${Date.now()}`,
          entityType: 'customer_advances',
          recordId: advId,
          errorCode: 'UNAUTHORIZED_ADVANCE_EDIT',
          errorMessage: `Phát hiện sửa số dư tiền trả trước ${advId} trên Sheets. Đã từ chối ghi đè Data Core!`,
          timestamp: now,
          status: 'unresolved',
          rawAppValue: { original: appAdv.originalAmount, remaining: appAdv.remainingAmount },
          rawSheetValue: { original: sOrig, remaining: sRem },
        });
      }
    });
  }

  return {
    updatedOrders: Array.from(orderMap.values()),
    updatedCustomers: Array.from(customerMap.values()),
    touchedOrderIds: Array.from(touchedOrderIds),
    touchedCustomerIds: Array.from(touchedCustomerIds),
    conflicts,
    errors,
    audits,
    pulledCount,
    updatedDataVersions: Array.from(versionMap.values()),
  };
}

// ==========================================
// 5. COMPREHENSIVE RECONCILIATION COMPUTER
// ==========================================

export function computeComprehensiveReconciliation(params: {
  spreadsheetId: string;
  spreadsheetTitle: string;
  pools: {
    customers: Customer[];
    orders: Order[];
    deliveries: DeliveryRecord[];
    payments: PaymentTransaction[];
    allocations: PaymentAllocation[];
    advances: CustomerAdvance[];
    vatInvoices?: VatInvoice[];
  };
  tables: {
    customers: SheetTableData;
    orders: SheetTableData;
    deliveries: SheetTableData;
    payments: SheetTableData;
    allocations: SheetTableData;
    advances: SheetTableData;
    vatInvoices?: SheetTableData;
  };
  nowIso?: string;
}): ReconciliationSummary {
  const now = params.nowIso || new Date().toISOString();
  const { pools, tables } = params;
  const items: ReconciliationItem[] = [];
  let matchedCount = 0;
  let mismatchedCount = 0;

  // 1. Customers
  const sheetCustMap = new Map<string, string[]>();
  tables.customers.rows.forEach((r) => {
    if (r[0]) sheetCustMap.set(r[0], r);
  });
  pools.customers.forEach((c) => {
    const cDeliveries = pools.deliveries.filter(
      (d) =>
        !d.isVoided &&
        ((c.id && d.customerCode === c.id) ||
          d.customerName.trim().toLowerCase() === c.name.trim().toLowerCase())
    );
    const appDebt = cDeliveries.reduce((s, d) => s + (d.remainingDebt || 0), 0);
    const sheetRow = sheetCustMap.get(c.id);
    const isMatch = Boolean(sheetRow && sheetRow[1] === c.name);
    if (isMatch) matchedCount++;
    else mismatchedCount++;

    items.push({
      entityType: 'customer',
      id: c.id,
      name: c.name,
      appStatus: `Công nợ bill: ${appDebt.toLocaleString()}đ`,
      sheetStatus: sheetRow ? `Có trên Sheet (${sheetRow[1]})` : 'Chưa có trên Sheet',
      appValue: appDebt,
      sheetValue: sheetRow ? appDebt : 0,
      difference: sheetRow ? 0 : appDebt,
      isMatch,
      notes: isMatch ? 'Khớp mã CUS_ID' : sheetRow ? 'Khác tên KH giữa App & Sheet' : 'Thiếu trên Sheet',
    });
  });

  // 2. Orders
  const iOrdId = getColIndex(tables.orders.headers, ['MaDonHang', 'Mã Đơn'], 0);
  const iOrdStage = getColIndex(tables.orders.headers, ['TienDoSanXuat'], 8);
  const iOrdTotal = getColIndex(tables.orders.headers, ['TongTienCoVAT', 'TongPhaiThuCoVAT'], 17);
  const sheetOrderMap = new Map<string, string[]>();
  tables.orders.rows.forEach((r) => {
    const id = readCell(r, iOrdId);
    if (id) sheetOrderMap.set(id, r);
  });
  pools.orders.forEach((o) => {
    const sheetRow = sheetOrderMap.get(o.id);
    const sheetVal = sheetRow ? parseSheetNumber(readCell(sheetRow, iOrdTotal)) || 0 : 0;
    const isMatch = Boolean(sheetRow && Math.abs(sheetVal - o.totalWithVat) < 100);
    if (isMatch) matchedCount++;
    else mismatchedCount++;

    items.push({
      entityType: 'order',
      id: o.id,
      name: `${o.customerName} - ${o.productName || 'Đơn may'}`,
      appStatus: `${o.productionStage || 'Chưa cọc'} (${o.totalWithVat.toLocaleString()}đ)`,
      sheetStatus: sheetRow
        ? `Sheet: ${readCell(sheetRow, iOrdStage)} (${sheetVal.toLocaleString()}đ)`
        : 'Chưa có',
      appValue: o.totalWithVat,
      sheetValue: sheetVal,
      difference: o.totalWithVat - sheetVal,
      isMatch,
      notes: isMatch ? 'Khớp ORD_ID & Tổng tiền' : 'Lệch giá trị hoặc chưa đẩy lên Sheet',
    });
  });

  // 3. Deliveries
  const iDelId = getColIndex(tables.deliveries.headers, ['DELIVERY_ID'], 0);
  const iDelTotal = getColIndex(tables.deliveries.headers, ['GiaTriGiaoCoVAT'], 10);
  const iDelDebt = getColIndex(tables.deliveries.headers, ['CongNoConLai'], 12);
  const sheetDelMap = new Map<string, string[]>();
  tables.deliveries.rows.forEach((r) => {
    const id = readCell(r, iDelId);
    if (id) sheetDelMap.set(id, r);
  });
  pools.deliveries.forEach((d) => {
    const sheetRow = sheetDelMap.get(d.id);
    const sheetDebt = sheetRow ? parseSheetNumber(readCell(sheetRow, iDelDebt)) || 0 : 0;
    const isMatch = Boolean(sheetRow && Math.abs(sheetDebt - d.remainingDebt) < 100);
    if (isMatch) matchedCount++;
    else mismatchedCount++;

    items.push({
      entityType: 'delivery',
      id: d.id,
      name: `${d.deliveryNumber} - ${d.customerName}`,
      appStatus: `${d.paymentStatus} (Nợ: ${d.remainingDebt.toLocaleString()}đ)`,
      sheetStatus: sheetRow ? `Nợ trên Sheet: ${sheetDebt.toLocaleString()}đ` : 'Chưa có',
      appValue: d.remainingDebt,
      sheetValue: sheetDebt,
      difference: d.remainingDebt - sheetDebt,
      isMatch,
      notes: isMatch ? 'Khớp DELIVERY_ID & Công nợ Bill' : 'Lệch công nợ hoặc thiếu Bill trên Sheet',
    });
  });

  // 4. Payments
  const iPayId = getColIndex(tables.payments.headers, ['PAYMENT_ID'], 0);
  const iPayAmt = getColIndex(tables.payments.headers, ['SoTienThu'], 6);
  const sheetPayMap = new Map<string, string[]>();
  tables.payments.rows.forEach((r) => {
    const id = readCell(r, iPayId);
    if (id) sheetPayMap.set(id, r);
  });
  pools.payments.forEach((p) => {
    const sheetRow = sheetPayMap.get(p.id);
    const sheetAmt = sheetRow ? parseSheetNumber(readCell(sheetRow, iPayAmt)) || 0 : 0;
    const isMatch = Boolean(sheetRow && Math.abs(sheetAmt - p.amount) < 100);
    if (isMatch) matchedCount++;
    else mismatchedCount++;

    items.push({
      entityType: 'payment',
      id: p.id,
      name: `${p.customerName} - ${p.method}`,
      appStatus: `Thu: ${p.amount.toLocaleString()}đ`,
      sheetStatus: sheetRow ? `Thu trên Sheet: ${sheetAmt.toLocaleString()}đ` : 'Chưa có',
      appValue: p.amount,
      sheetValue: sheetAmt,
      difference: p.amount - sheetAmt,
      isMatch,
      notes: isMatch ? 'Khớp PAYMENT_ID' : 'Lệch số tiền hoặc chưa đẩy lên Sheet',
    });
  });

  // 5. Advances
  const iAdvId = getColIndex(tables.advances.headers, ['ADV_ID'], 0);
  const iAdvRem = getColIndex(tables.advances.headers, ['SoTienConLai'], 6);
  const sheetAdvMap = new Map<string, string[]>();
  tables.advances.rows.forEach((r) => {
    const id = readCell(r, iAdvId);
    if (id) sheetAdvMap.set(id, r);
  });
  pools.advances.forEach((a) => {
    const sheetRow = sheetAdvMap.get(a.id);
    const sheetRem = sheetRow ? parseSheetNumber(readCell(sheetRow, iAdvRem)) || 0 : 0;
    const isMatch = Boolean(sheetRow && Math.abs(sheetRem - a.remainingAmount) < 100);
    if (isMatch) matchedCount++;
    else mismatchedCount++;

    items.push({
      entityType: 'advance',
      id: a.id,
      name: `${a.customerName} (${a.status})`,
      appStatus: `Còn dư: ${a.remainingAmount.toLocaleString()}đ`,
      sheetStatus: sheetRow ? `Còn dư Sheet: ${sheetRem.toLocaleString()}đ` : 'Chưa có',
      appValue: a.remainingAmount,
      sheetValue: sheetRem,
      difference: a.remainingAmount - sheetRem,
      isMatch,
      notes: isMatch ? 'Khớp ADV_ID' : 'Lệch số dư trả trước',
    });
  });

  // 6. Accounting Invariant Checks inside Data Core
  const totalOrderValueApp = pools.orders
    .filter((o) => o.inputStatus !== 'Đã hủy')
    .reduce((s, o) => s + (o.totalWithVat || 0), 0);
  const activeDeliveries = pools.deliveries.filter((d) => !d.isVoided);
  const totalDeliveredValueApp = activeDeliveries.reduce((s, d) => s + (d.totalAmount || 0), 0);
  const totalPaidApp = pools.payments
    .filter((p) => !p.isReversed && p.kind !== 'adjustment')
    .reduce((s, p) => s + (p.amount || 0), 0);
  const totalAllocatedApp = activeDeliveries.reduce((s, d) => s + (d.paidAmount || 0), 0);
  const totalAdvanceRemainingApp = pools.advances.reduce((s, a) => s + (a.remainingAmount || 0), 0);
  const totalDebtApp = activeDeliveries.reduce((s, d) => s + (d.remainingDebt || 0), 0);

  const deliveryDebtDiff = Math.abs(totalDeliveredValueApp - totalAllocatedApp - totalDebtApp);
  const paymentAllocationDiff = Math.abs(totalPaidApp - (totalAllocatedApp + totalAdvanceRemainingApp));
  const invariants: AccountingInvariantCheck = {
    totalOrderValueApp,
    totalDeliveredValueApp,
    totalPaidApp,
    totalAllocatedApp,
    totalAdvanceRemainingApp,
    totalDebtApp,
    paymentAllocationDiff,
    deliveryDebtDiff,
    isBalanced: deliveryDebtDiff < 1000,
  };

  const totalItems = matchedCount + mismatchedCount;
  const matchRatePercent = totalItems > 0 ? Math.round((matchedCount / totalItems) * 100) : 100;

  return {
    timestamp: now,
    spreadsheetId: params.spreadsheetId,
    spreadsheetTitle: params.spreadsheetTitle,
    totalCustomersApp: pools.customers.length,
    totalCustomersSheet: tables.customers.rows.length,
    totalOrdersApp: pools.orders.length,
    totalOrdersSheet: tables.orders.rows.length,
    totalDeliveriesApp: pools.deliveries.length,
    totalDeliveriesSheet: tables.deliveries.rows.length,
    totalPaymentsApp: pools.payments.length,
    totalPaymentsSheet: tables.payments.rows.length,
    totalAllocationsApp: pools.allocations.length,
    totalAllocationsSheet: tables.allocations.rows.length,
    totalAdvancesApp: pools.advances.length,
    totalAdvancesSheet: tables.advances.rows.length,
    totalVatInvoicesApp: pools.vatInvoices?.length || 0,
    totalVatInvoicesSheet: tables.vatInvoices?.rows.length || 0,
    totalOrderValueApp,
    totalOrderValueSheet: tables.orders.rows.reduce((s, r) => s + (parseSheetNumber(readCell(r, iOrdTotal)) || 0), 0),
    totalDeliveredValueApp,
    totalDeliveredValueSheet: tables.deliveries.rows.reduce(
      (s, r) => s + (parseSheetNumber(readCell(r, iDelTotal)) || 0),
      0
    ),
    totalPaidAmountApp: pools.payments.reduce((s, p) => s + (p.amount || 0), 0),
    totalPaidAmountSheet: tables.payments.rows.reduce((s, r) => s + (parseSheetNumber(readCell(r, iPayAmt)) || 0), 0),
    totalRemainingDebtApp: totalDebtApp,
    totalRemainingDebtSheet: tables.deliveries.rows.reduce(
      (s, r) => s + (parseSheetNumber(readCell(r, iDelDebt)) || 0),
      0
    ),
    totalAdvanceBalanceApp: totalAdvanceRemainingApp,
    totalAdvanceBalanceSheet: tables.advances.rows.reduce(
      (s, r) => s + (parseSheetNumber(readCell(r, iAdvRem)) || 0),
      0
    ),
    matchedCount,
    mismatchedCount,
    matchRatePercent,
    invariants,
    items,
  };
}
