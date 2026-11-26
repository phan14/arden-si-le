import React, { useState, useEffect } from 'react';
import {
  X,
  FileSpreadsheet,
  Upload,
  Download,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Plus,
  LogOut,
  Sparkles,
  Link2,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import {
  Order,
  Customer,
  DeliveryRecord,
  PaymentTransaction,
  PaymentAllocation,
  CustomerAdvance,
  SalesReturnRecord,
  ValueAdjustmentRecord,
  VatInvoice,
} from '../types/order';
import {
  initAuth,
  googleSignIn,
  googleSignOut,
  getAccessToken,
  GoogleUserInfo,
} from '../services/googleAuthService';
import {
  extractSpreadsheetId,
  getSpreadsheetMetadata,
  createNewSpreadsheet,
  pushOrdersToSheet,
  pullOrdersFromSheet,
  pushCustomersToSheet,
  pullCustomersFromSheet,
  findCustomerSheetName,
  findOrderSheetName,
  getSavedSyncConfig,
  saveSyncConfig,
  subscribeSyncConfig,
  SpreadsheetInfo,
  SheetSyncConfig,
} from '../services/googleSheetsService';
import {
  SHEET_TABS,
  ensureAllArdenSheetsExist,
  pushAllToGoogleSheets,
  pullAllFromGoogleSheets,
} from '../services/googleSheetsTwoWayService';
import { getLocalCachedDeliveries } from '../services/deliveryService';
import {
  getLocalCachedPayments,
  getLocalCachedPaymentAllocations,
  getLocalCachedCustomerAdvances,
  getLocalCachedSalesReturns,
  getLocalCachedValueAdjustments,
} from '../services/paymentService';
import { getLocalCachedVatInvoices } from '../services/vatInvoiceService';

interface GoogleSheetsSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  customers?: Customer[];
  deliveries?: DeliveryRecord[];
  payments?: PaymentTransaction[];
  paymentAllocations?: PaymentAllocation[];
  customerAdvances?: CustomerAdvance[];
  salesReturns?: SalesReturnRecord[];
  valueAdjustments?: ValueAdjustmentRecord[];
  vatInvoices?: VatInvoice[];
  operatorName?: string;
  onOrdersUpdated: (orders: Order[]) => Promise<void> | void;
  onCustomersUpdated?: (customers: Customer[]) => Promise<void> | void;
  onShowToast: (msg: string) => void;
  onOpenSyncManager?: () => void;
}

export const GoogleSheetsSyncModal: React.FC<GoogleSheetsSyncModalProps> = ({
  isOpen,
  onClose,
  orders,
  customers = [],
  deliveries,
  payments,
  paymentAllocations,
  customerAdvances,
  salesReturns,
  valueAdjustments,
  vatInvoices,
  operatorName,
  onOrdersUpdated,
  onCustomersUpdated,
  onShowToast,
  onOpenSyncManager,
}) => {
  const [currentUser, setCurrentUser] = useState<GoogleUserInfo | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  // Sheet configuration state
  const savedCfg = getSavedSyncConfig();
  const [sheetInput, setSheetInput] = useState<string>(savedCfg.spreadsheetId || '');
  const [selectedSheetName, setSelectedSheetName] = useState<string>(savedCfg.sheetName || 'QuanLyDonHang');
  const [selectedCustomerSheetName, setSelectedCustomerSheetName] = useState<string>(
    savedCfg.customerSheetName || 'KhachHang'
  );
  const [availableSheets, setAvailableSheets] = useState<string[]>([
    savedCfg.sheetName || 'QuanLyDonHang',
    savedCfg.customerSheetName || 'KhachHang',
  ]);
  const [spreadsheetInfo, setSpreadsheetInfo] = useState<SpreadsheetInfo | null>(
    savedCfg.spreadsheetId
      ? {
          id: savedCfg.spreadsheetId,
          title: savedCfg.spreadsheetTitle || 'Sổ Chi Tiết Đơn Hàng Thiên Ân',
          sheetNames: [savedCfg.sheetName || 'QuanLyDonHang', savedCfg.customerSheetName || 'KhachHang'],
          url: `https://docs.google.com/spreadsheets/d/${savedCfg.spreadsheetId}`,
        }
      : null
  );
  const [autoSync, setAutoSync] = useState<boolean>(savedCfg.autoSync ?? true);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(savedCfg.lastSyncedAt || null);

  // Operation loading and errors
  const [isLoadingMeta, setIsLoadingMeta] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [isWiping, setIsWiping] = useState(false);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Confirmation Modals
  const [showConfirmPushModal, setShowConfirmPushModal] = useState(false);
  const [showConfirmWipeModal, setShowConfirmWipeModal] = useState(false);

  // Subscribe to real-time cloud saved configuration (Firestore + LocalStorage)
  useEffect(() => {
    const unsubscribe = subscribeSyncConfig((saved) => {
      if (saved && saved.spreadsheetId) {
        setSheetInput((prev) => (prev.trim() ? prev : saved.spreadsheetId));
        if (saved.sheetName) setSelectedSheetName(saved.sheetName);
        setAutoSync(saved.autoSync ?? true);
        if (saved.lastSyncedAt) setLastSyncTime(saved.lastSyncedAt);
        setSpreadsheetInfo({
          id: saved.spreadsheetId,
          title: saved.spreadsheetTitle || 'Sổ Chi Tiết Đơn Hàng Thiên Ân',
          sheetNames: [saved.sheetName || 'QuanLyDonHang'],
          url: `https://docs.google.com/spreadsheets/d/${saved.spreadsheetId}`,
        });
      }
    });
    return () => unsubscribe();
  }, []);

  // Auth listener
  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setCurrentUser(user);
        if (token) setAccessToken(token);
      },
      () => {
        setCurrentUser(null);
        setAccessToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

  const buildPools = (overrideOrders?: Order[], overrideCustomers?: Customer[]) => ({
    customers: overrideCustomers ?? customers,
    orders: overrideOrders ?? orders,
    deliveries: deliveries ?? getLocalCachedDeliveries(),
    payments: payments ?? getLocalCachedPayments(),
    allocations: paymentAllocations ?? getLocalCachedPaymentAllocations(),
    advances: customerAdvances ?? getLocalCachedCustomerAdvances(),
    salesReturns: salesReturns ?? getLocalCachedSalesReturns(),
    valueAdjustments: valueAdjustments ?? getLocalCachedValueAdjustments(),
    vatInvoices: vatInvoices ?? getLocalCachedVatInvoices(),
    operatorName: operatorName || currentUser?.displayName || 'Nhân viên xưởng',
  });

  if (!isOpen) return null;

  // Handle Google Sign in
  const handleSignIn = async () => {
    setIsAuthenticating(true);
    setErrorMessage(null);
    try {
      const res = await googleSignIn();
      if (res) {
        setCurrentUser(res.user);
        setAccessToken(res.accessToken);
        onShowToast(`Đã đăng nhập thành công với Google: ${res.user.email}`);

        // If sheet ID already entered, fetch metadata and push any pending changes
        const cleanId = extractSpreadsheetId(sheetInput);
        if (cleanId) {
          await fetchMetadata(res.accessToken, cleanId);
          if (localStorage.getItem('garment_pending_sheet_push') === 'true') {
            try {
              const pushRes = await pushAllToGoogleSheets(res.accessToken, cleanId, buildPools());
              if (pushRes.errors.length === 0) {
                localStorage.removeItem('garment_pending_sheet_push');
              }
              onShowToast(
                orders.length === 0
                  ? 'Đã đồng bộ làm mới dữ liệu lên toàn bộ tab Google Sheet!'
                  : `Đã tự động đồng bộ ${orders.length} đơn hàng & toàn bộ bảng đối soát lên Google Sheet!`
              );
            } catch (pushErr) {
              console.warn('Auto push after sign-in warning:', pushErr);
            }
          }
        }
      }
    } catch (err: any) {
      console.warn('Google sign-in warning:', err);
      setErrorMessage(err.message || 'Đăng nhập Google không thành công. Hãy thử lại.');
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleSignOut = async () => {
    await googleSignOut();
    setCurrentUser(null);
    setAccessToken(null);
    onShowToast('Đã đăng xuất tài khoản Google');
  };

  // Ensure valid access token
  const getValidToken = async (): Promise<string> => {
    let token = accessToken || (await getAccessToken());
    if (!token) {
      // Prompt user to re-sign in
      const res = await googleSignIn();
      if (!res) throw new Error('Vui lòng đăng nhập Google để tiếp tục.');
      setAccessToken(res.accessToken);
      setCurrentUser(res.user);
      token = res.accessToken;
    }
    return token;
  };

  // Check spreadsheet metadata
  const fetchMetadata = async (token?: string, explicitId?: string) => {
    const targetId = explicitId || extractSpreadsheetId(sheetInput);
    if (!targetId) {
      setErrorMessage('Vui lòng nhập đường link Google Sheet hoặc ID bảng tính.');
      return;
    }

    setIsLoadingMeta(true);
    setErrorMessage(null);

    try {
      const validToken = token || (await getValidToken());
      const info = await getSpreadsheetMetadata(validToken, targetId);
      setSpreadsheetInfo(info);
      setAvailableSheets(info.sheetNames);

      const targetTab = info.sheetNames.includes(selectedSheetName)
        ? selectedSheetName
        : findOrderSheetName(info.sheetNames) || info.sheetNames[0] || 'QuanLyDonHang';
      setSelectedSheetName(targetTab);

      const targetCustTab = info.sheetNames.includes(selectedCustomerSheetName)
        ? selectedCustomerSheetName
        : findCustomerSheetName(info.sheetNames) || 'KhachHang';
      setSelectedCustomerSheetName(targetCustTab);

      const updatedConfig: SheetSyncConfig = {
        spreadsheetId: info.id,
        spreadsheetTitle: info.title,
        sheetName: targetTab,
        customerSheetName: targetCustTab,
        autoSync,
        lastSyncedAt: lastSyncTime || undefined,
      };
      saveSyncConfig(updatedConfig);
      onShowToast(`Đã kết nối thành công: ${info.title}`);
    } catch (err: any) {
      console.warn('Google Sheets metadata warning:', err.message || err);
      setErrorMessage(err.message || 'Không thể đọc thông tin Google Sheet. Hãy kiểm tra lại link hoặc quyền truy cập.');
    } finally {
      setIsLoadingMeta(false);
    }
  };

  // Create brand new Google Sheet (full 18 two-way tabs + QuanLyDonHang)
  const handleCreateNewSheet = async () => {
    setIsCreatingNew(true);
    setErrorMessage(null);
    try {
      const token = await getValidToken();
      const newSheet = await createNewSpreadsheet(token, 'QuanLyDonHang_XuongMayArden');
      await ensureAllArdenSheetsExist(token, newSheet.id);
      const updatedMeta = await getSpreadsheetMetadata(token, newSheet.id);

      setSpreadsheetInfo(updatedMeta);
      setSheetInput(updatedMeta.id);
      setAvailableSheets(updatedMeta.sheetNames);
      const defaultOrderTab = updatedMeta.sheetNames.includes('QuanLyDonHang')
        ? 'QuanLyDonHang'
        : updatedMeta.sheetNames[0] || 'QuanLyDonHang';
      setSelectedSheetName(defaultOrderTab);
      setSelectedCustomerSheetName(SHEET_TABS.CUSTOMERS);

      const now = new Date().toLocaleString('vi-VN');
      setLastSyncTime(now);

      const updatedConfig: SheetSyncConfig = {
        spreadsheetId: updatedMeta.id,
        spreadsheetTitle: updatedMeta.title,
        sheetName: defaultOrderTab,
        customerSheetName: SHEET_TABS.CUSTOMERS,
        autoSync,
        lastSyncedAt: now,
      };
      saveSyncConfig(updatedConfig);

      const pushRes = await pushAllToGoogleSheets(token, updatedMeta.id, buildPools());
      localStorage.removeItem('garment_pending_sheet_push');

      onShowToast(
        `Đã tạo mới "${updatedMeta.title}" và đồng bộ ${pushRes.pushedCount} bản ghi lên ${updatedMeta.sheetNames.length} tab!`
      );
    } catch (err: any) {
      console.warn('Google Sheets creation warning:', err.message || err);
      setErrorMessage(err.message || 'Không thể tạo mới Google Sheet.');
    } finally {
      setIsCreatingNew(false);
    }
  };

  // Trigger Push confirmation dialog
  const handleRequestPush = () => {
    const cleanId = extractSpreadsheetId(sheetInput);
    if (!cleanId) {
      setErrorMessage('Vui lòng chọn hoặc nhập Google Sheet trước.');
      return;
    }
    setErrorMessage(null);
    setShowConfirmPushModal(true);
  };

  // Execute Push to Sheet (Full 18 two-way tabs + QuanLyDonHang compatibility tab)
  const handleExecutePush = async () => {
    setShowConfirmPushModal(false);
    setIsPushing(true);
    setErrorMessage(null);

    try {
      const token = await getValidToken();
      const cleanId = extractSpreadsheetId(sheetInput);
      const now = new Date().toLocaleString('vi-VN');

      // Persist chosen config first so pushAllToGoogleSheets also refreshes selectedSheetName (e.g. QuanLyDonHang)
      saveSyncConfig({
        spreadsheetId: cleanId,
        spreadsheetTitle: spreadsheetInfo?.title || 'Google Sheet',
        sheetName: selectedSheetName,
        customerSheetName: selectedCustomerSheetName,
        autoSync,
        lastSyncedAt: now,
      });

      const pushRes = await pushAllToGoogleSheets(token, cleanId, buildPools());

      // Refresh metadata sheetNames in case new two-way tabs were auto-created
      try {
        const meta = await getSpreadsheetMetadata(token, cleanId);
        setSpreadsheetInfo(meta);
        setAvailableSheets(meta.sheetNames);
      } catch {
        // non-fatal
      }

      setLastSyncTime(now);
      if (pushRes.errors.length === 0) {
        localStorage.removeItem('garment_pending_sheet_push');
        onShowToast(
          orders.length === 0 && customers.length === 0
            ? 'Đã đồng bộ làm mới toàn bộ các tab trên Google Sheet!'
            : `✓ Đã đẩy đồng nhất ${pushRes.pushedCount} bản ghi (${orders.length} đơn, ${customers.length} khách, phiếu giao, phiếu thu, công nợ) lên Google Sheet!`
        );
      } else {
        setErrorMessage(
          `Đồng bộ hoàn tất một phần (${pushRes.pushedCount} bản ghi), nhưng có ${pushRes.errors.length} lỗi: ${pushRes.errors[0].errorMessage}`
        );
      }
    } catch (err: any) {
      console.warn('Google Sheets push warning:', err.message || err);
      setErrorMessage(err.message || 'Lỗi khi cập nhật Google Sheet.');
    } finally {
      setIsPushing(false);
    }
  };

  // Execute Pull from Sheet (Controlled Two-Way Pull preserving items & financial ledgers)
  const handleExecutePull = async () => {
    const cleanId = extractSpreadsheetId(sheetInput);
    if (!cleanId) {
      setErrorMessage('Vui lòng chọn hoặc nhập Google Sheet trước.');
      return;
    }

    setIsPulling(true);
    setErrorMessage(null);

    try {
      const token = await getValidToken();
      const meta = await getSpreadsheetMetadata(token, cleanId);
      setSpreadsheetInfo(meta);
      setAvailableSheets(meta.sheetNames);

      const hasTwoWaySchema =
        meta.sheetNames.includes(SHEET_TABS.ORDERS) ||
        meta.sheetNames.includes(SHEET_TABS.CUSTOMERS);

      if (hasTwoWaySchema) {
        const pools = buildPools();
        const pullRes = await pullAllFromGoogleSheets(token, cleanId, pools);

        if (pullRes.touchedCustomerIds.length > 0 && onCustomersUpdated) {
          await onCustomersUpdated(pullRes.updatedCustomers);
        }
        if (pullRes.touchedOrderIds.length > 0) {
          await onOrdersUpdated(pullRes.updatedOrders);
        }

        const now = new Date().toLocaleString('vi-VN');
        setLastSyncTime(now);
        saveSyncConfig({
          spreadsheetId: cleanId,
          spreadsheetTitle: meta.title || spreadsheetInfo?.title || 'Google Sheet',
          sheetName: selectedSheetName,
          customerSheetName: selectedCustomerSheetName,
          autoSync,
          lastSyncedAt: now,
        });

        if (pullRes.conflicts.length > 0 || pullRes.errors.length > 0) {
          setErrorMessage(
            `Đã kéo ${pullRes.pulledCount} bản ghi hợp lệ. Phát hiện ${pullRes.conflicts.length} xung đột & ${pullRes.errors.length} cảnh báo (xem chi tiết tại Trung tâm Đồng bộ 18 Tab).`
          );
          onShowToast(
            `⚠️ Kéo ${pullRes.pulledCount} bản ghi — có ${pullRes.conflicts.length} xung đột / ${pullRes.errors.length} cảnh báo.`
          );
        } else {
          onShowToast(
            `✓ Đã kiểm tra & đồng bộ ${pullRes.pulledCount} cập nhật hợp lệ từ Google Sheet về Web App!`
          );
        }
        return;
      }

      // Safe non-destructive fallback for legacy-only spreadsheets (preserves multi-item & payment ledgers)
      const importedOrders = await pullOrdersFromSheet(token, cleanId, selectedSheetName);
      if (importedOrders.length > 0) {
        const existingMap = new Map<string, Order>(orders.map((o) => [o.id, o]));
        const safeMerged: Order[] = orders.map((e) => ({ ...e }));
        const seen = new Set<string>();
        for (const imp of importedOrders) {
          seen.add(imp.id);
          const existing = existingMap.get(imp.id);
          if (existing) {
            const idx = safeMerged.findIndex((x) => x.id === imp.id);
            if (idx >= 0) {
              safeMerged[idx] = {
                ...existing,
                customerName: imp.customerName || existing.customerName,
                customerCode: imp.customerCode || existing.customerCode,
                productName: imp.productName || existing.productName,
                dueDate: imp.dueDate || existing.dueDate,
                notes: imp.notes ?? existing.notes,
              };
            }
          } else {
            safeMerged.unshift(imp);
          }
        }
        await onOrdersUpdated(safeMerged);
      }

      let importedCusts: Customer[] = [];
      try {
        importedCusts = await pullCustomersFromSheet(token, cleanId, selectedCustomerSheetName);
        if (importedCusts.length > 0 && onCustomersUpdated) {
          const existingCustMap = new Map<string, Customer>(customers.map((c) => [c.id, c]));
          const mergedCusts = [...customers];
          for (const ic of importedCusts) {
            const ec = existingCustMap.get(ic.id);
            if (ec) {
              const idx = mergedCusts.findIndex((c) => c.id === ic.id);
              if (idx >= 0) {
                mergedCusts[idx] = {
                  ...ec,
                  name: ic.name || ec.name,
                  phone: ic.phone || ec.phone,
                  address: ic.address || ec.address,
                  email: ic.email || ec.email,
                  contactPerson: ic.contactPerson || ec.contactPerson,
                  companyName: ic.companyName || ec.companyName,
                  taxCode: ic.taxCode || ec.taxCode,
                  notes: ic.notes ?? ec.notes,
                };
              }
            } else {
              mergedCusts.unshift(ic);
            }
          }
          await onCustomersUpdated(mergedCusts);
        }
      } catch (cErr) {
        console.warn('Pull customers notice:', cErr);
      }

      const now = new Date().toLocaleString('vi-VN');
      setLastSyncTime(now);
      saveSyncConfig({
        spreadsheetId: cleanId,
        spreadsheetTitle: meta.title || spreadsheetInfo?.title || 'Google Sheet',
        sheetName: selectedSheetName,
        customerSheetName: selectedCustomerSheetName,
        autoSync,
        lastSyncedAt: now,
      });

      onShowToast(
        `Đã đồng bộ an toàn ${importedOrders.length} đơn hàng & ${importedCusts.length} khách hàng từ Google Sheet về Web App!`
      );
    } catch (err: any) {
      console.warn('Google Sheets pull warning:', err.message || err);
      setErrorMessage(err.message || 'Lỗi khi tải dữ liệu từ Google Sheet.');
    } finally {
      setIsPulling(false);
    }
  };

  // Direct Wipe/Clear both sheets on Google Sheet
  const handleExecuteWipe = async () => {
    setShowConfirmWipeModal(false);
    setIsWiping(true);
    setErrorMessage(null);

    try {
      const token = await getValidToken();
      const cleanId = extractSpreadsheetId(sheetInput);

      await pushOrdersToSheet(token, cleanId, selectedSheetName, []);
      try {
        await pushCustomersToSheet(token, cleanId, [], selectedCustomerSheetName);
      } catch (cErr) {
        console.warn('Clear customers sheet notice:', cErr);
      }

      const now = new Date().toLocaleString('vi-VN');
      setLastSyncTime(now);

      saveSyncConfig({
        spreadsheetId: cleanId,
        spreadsheetTitle: spreadsheetInfo?.title || 'Google Sheet',
        sheetName: selectedSheetName,
        customerSheetName: selectedCustomerSheetName,
        autoSync,
        lastSyncedAt: now,
      });

      onShowToast('✓ Đã xóa sạch toàn bộ dòng dữ liệu trên cả 2 sheet Đơn Hàng & Khách Hàng của Google Sheet!');
    } catch (err: any) {
      console.warn('Google Sheets wipe warning:', err.message || err);
      setErrorMessage(err.message || 'Lỗi khi xóa dữ liệu trên Google Sheet.');
    } finally {
      setIsWiping(false);
    }
  };

  // Toggle Auto Sync
  const handleToggleAutoSync = () => {
    const nextVal = !autoSync;
    setAutoSync(nextVal);
    const cleanId = extractSpreadsheetId(sheetInput);
    if (cleanId) {
      saveSyncConfig({
        spreadsheetId: cleanId,
        spreadsheetTitle: spreadsheetInfo?.title,
        sheetName: selectedSheetName,
        autoSync: nextVal,
        lastSyncedAt: lastSyncTime || undefined,
      });
    }
    onShowToast(
      nextVal
        ? 'Đã bật chế độ tự động cập nhật Google Sheet khi thêm/sửa đơn'
        : 'Đã tắt chế độ tự động cập nhật Google Sheet'
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4.5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-emerald-50/50 via-teal-50/30 to-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/20">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                Đồng Bộ Dữ Liệu Google Sheets
                <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                  2 Chiều Live
                </span>
              </h2>
              <p className="text-xs text-slate-500">
                Kết nối trực tiếp web app với bảng tính Google Sheet gốc của xưởng may
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-sm">
          {/* Error Banner */}
          {errorMessage && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex flex-col gap-2 text-xs text-rose-800 animate-in fade-in">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-semibold text-rose-900">Thông báo kết nối Google Sheets:</p>
                  <p className="mt-0.5 text-rose-700 leading-relaxed">{errorMessage}</p>
                </div>
                <button
                  onClick={() => setErrorMessage(null)}
                  className="text-rose-500 hover:text-rose-700 font-bold p-1"
                >
                  ×
                </button>
              </div>

              {currentUser && (
                <div className="pl-6 pt-1 flex items-center gap-2">
                  <span className="text-[11px] text-slate-600">Gợi ý:</span>
                  <button
                    type="button"
                    onClick={handleCreateNewSheet}
                    disabled={isCreatingNew}
                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-bold text-[11px] inline-flex items-center gap-1 shadow-xs transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Tự động tạo mới 1 Google Sheet cho bạn</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Step 1: Authentication */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center">
                  1
                </div>
                <h3 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                  Tài Khoản Google Workspace
                </h3>
              </div>
              {currentUser && accessToken ? (
                <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-100/80 px-2.5 py-0.5 rounded-full border border-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  Đã kết nối
                </span>
              ) : currentUser && !accessToken ? (
                <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 bg-amber-100/90 px-2.5 py-0.5 rounded-full border border-amber-300 animate-pulse">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                  Phiên Google hết hạn
                </span>
              ) : null}
            </div>

            {!currentUser || !accessToken ? (
              <div className="space-y-2 pt-1">
                <p className="text-xs text-slate-600 leading-relaxed">
                  {currentUser && !accessToken ? (
                    <span className="text-amber-800 font-semibold block">
                      ⚠️ Phiên kết nối Google Sheets của ({currentUser.email}) đã hết hạn (tối đa 1 giờ theo chính sách bảo mật Google). Vui lòng bấm nút bên dưới để gia hạn nhanh:
                    </span>
                  ) : (
                    'Để đọc và cập nhật các dòng đơn hàng trên Google Sheet của bạn, vui lòng đăng nhập tài khoản Google bên dưới:'
                  )}
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleSignIn}
                    disabled={isAuthenticating}
                    className="gsi-material-button w-full sm:w-auto"
                  >
                    <div className="gsi-material-button-state"></div>
                    <div className="gsi-material-button-content-wrapper">
                      <div className="gsi-material-button-icon">
                        <svg
                          version="1.1"
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 48 48"
                          style={{ display: 'block' }}
                        >
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          ></path>
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          ></path>
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          ></path>
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          ></path>
                          <path fill="none" d="M0 0h48v48H0z"></path>
                        </svg>
                      </div>
                      <span className="gsi-material-button-contents font-bold">
                        {isAuthenticating
                          ? 'Đang kết nối Google...'
                          : currentUser && !accessToken
                          ? 'Gia Hạn Đăng Nhập Google (1-Click)'
                          : 'Đăng nhập với Google'}
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between bg-white rounded-lg p-3 border border-slate-200">
                <div className="flex items-center gap-3">
                  {currentUser.photoURL ? (
                    <img
                      src={currentUser.photoURL}
                      alt="Avatar"
                      className="w-9 h-9 rounded-full ring-2 ring-emerald-500/30"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-sm">
                      {currentUser.displayName?.[0] || currentUser.email?.[0] || 'G'}
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      {currentUser.displayName || 'Tài khoản Google'}
                    </p>
                    <p className="text-[11px] text-slate-500">{currentUser.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg flex items-center gap-1.5 transition-colors font-medium border border-slate-200"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Đăng xuất
                </button>
              </div>
            )}
          </div>

          {/* Step 2: Spreadsheet Selection */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center">
                  2
                </div>
                <h3 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                  Chọn Google Sheet Đồng Bộ
                </h3>
              </div>

              {spreadsheetInfo && (
                <a
                  href={spreadsheetInfo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-emerald-600 hover:text-emerald-700 flex items-center gap-1"
                >
                  Mở Google Sheet trên tab mới
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Đường link Google Sheet hoặc ID bảng tính:
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Dán link https://docs.google.com/spreadsheets/d/... hoặc ID bảng tính"
                      value={sheetInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSheetInput(val);
                        const extracted = extractSpreadsheetId(val);
                        if (extracted && extracted.length >= 20) {
                          saveSyncConfig({
                            spreadsheetId: extracted,
                            spreadsheetTitle: spreadsheetInfo?.title || 'Sổ Chi Tiết Đơn Hàng Thiên Ân',
                            sheetName: selectedSheetName || 'QuanLyDonHang',
                            autoSync: true,
                            lastSyncedAt: lastSyncTime || undefined,
                          });
                          setAutoSync(true);
                          setSpreadsheetInfo((prev) => ({
                            id: extracted,
                            title: prev?.title || 'Sổ Chi Tiết Đơn Hàng Thiên Ân',
                            sheetNames: prev?.sheetNames || [selectedSheetName || 'QuanLyDonHang'],
                            url: `https://docs.google.com/spreadsheets/d/${extracted}`,
                          }));
                        }
                      }}
                      className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => fetchMetadata()}
                    disabled={isLoadingMeta || !sheetInput.trim()}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 flex items-center gap-1.5 transition-colors shrink-0"
                  >
                    {isLoadingMeta ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    Kiểm tra
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Dán liên kết Google Sheet của bạn vào ô trên (hệ thống sẽ tự động lưu liên kết đồng bộ ngay lập tức).
                </p>
              </div>

              {/* Connected Sheet Information */}
              {spreadsheetInfo && spreadsheetInfo.id && (
                <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-3.5 space-y-3 animate-in fade-in">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-100 pb-2.5">
                    <div>
                      <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
                        Bảng tính đã kết nối:
                      </span>
                      <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5 mt-0.5">
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                        {spreadsheetInfo.title}
                      </h4>
                    </div>

                    <span className="text-[11px] text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md font-medium self-start sm:self-auto">
                      Đồng bộ song song 2 Sheet
                    </span>
                  </div>

                  {availableSheets.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="flex items-center gap-2">
                        <label className="text-[11px] font-semibold text-slate-700 shrink-0">
                          Trang Đơn hàng:
                        </label>
                        <select
                          value={selectedSheetName}
                          onChange={(e) => {
                            const newTab = e.target.value;
                            setSelectedSheetName(newTab);
                            if (spreadsheetInfo.id) {
                              saveSyncConfig({
                                spreadsheetId: spreadsheetInfo.id,
                                spreadsheetTitle: spreadsheetInfo.title,
                                sheetName: newTab,
                                customerSheetName: selectedCustomerSheetName,
                                autoSync,
                                lastSyncedAt: lastSyncTime || undefined,
                              });
                            }
                          }}
                          className="w-full text-xs border border-emerald-300 rounded-lg px-2 py-1.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
                        >
                          {availableSheets.map((s) => (
                            <option key={`order_${s}`} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center gap-2">
                        <label className="text-[11px] font-semibold text-slate-700 shrink-0">
                          Trang Khách hàng:
                        </label>
                        <select
                          value={selectedCustomerSheetName}
                          onChange={(e) => {
                            const newTab = e.target.value;
                            setSelectedCustomerSheetName(newTab);
                            if (spreadsheetInfo.id) {
                              saveSyncConfig({
                                spreadsheetId: spreadsheetInfo.id,
                                spreadsheetTitle: spreadsheetInfo.title,
                                sheetName: selectedSheetName,
                                customerSheetName: newTab,
                                autoSync,
                                lastSyncedAt: lastSyncTime || undefined,
                              });
                            }
                          }}
                          className="w-full text-xs border border-emerald-300 rounded-lg px-2 py-1.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
                        >
                          {availableSheets.map((s) => (
                            <option key={`cust_${s}`} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Or Quick Create New Sheet */}
              <div className="pt-1 flex items-center justify-between border-t border-slate-100 text-xs">
                <span className="text-slate-500">
                  Chưa có sẵn Sheet? Tạo ngay 1 Google Sheet chuẩn mẫu (Đơn hàng & Khách hàng):
                </span>
                <button
                  type="button"
                  onClick={handleCreateNewSheet}
                  disabled={isCreatingNew}
                  className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {isCreatingNew ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                  )}
                  Tạo mới Sheet trên Drive
                </button>
              </div>
            </div>
          </div>

          {/* Step 3: Sync Actions */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center">
                  3
                </div>
                <h3 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                  Thao Tác Đồng Bộ Dữ Liệu 2 Chiều
                </h3>
              </div>
              {lastSyncTime && (
                <span className="text-[11px] text-slate-500 font-mono">
                  Lần cuối: {lastSyncTime}
                </span>
              )}
            </div>

            {/* Clear explanation callout box */}
            <div className="bg-amber-50/80 border border-amber-200/90 rounded-xl p-3 text-xs text-amber-900 space-y-1">
              <p className="font-bold flex items-center gap-1.5 text-amber-950">
                <HelpCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Cơ chế đồng bộ chuẩn hóa 2 chiều (18 Tab + {selectedSheetName}):</span>
              </p>
              <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-900/90 pl-1 leading-relaxed">
                <li><strong>Đẩy lên Google Sheet (Push):</strong> Đồng bộ toàn bộ Đơn hàng, Khách hàng, Phiếu giao, Phiếu thu, Phân bổ, Tiền đặt trước ADV, Hóa đơn VAT & Đối soát công nợ.</li>
                <li><strong>Tải về Web App (Pull có kiểm soát):</strong> Bảo vệ mặt hàng chi tiết & giao dịch tài chính đã khóa, phát hiện xung đột phiên bản trước khi cập nhật App.</li>
                <li><strong>Làm mới / Xóa sạch:</strong> Bấm nút <strong>[Xóa trắng Google Sheet]</strong> bên dưới để dọn sạch các dòng trên 2 trang tương thích.</li>
              </ul>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Push to Sheet */}
              <div className="p-4 rounded-xl border border-emerald-200 bg-gradient-to-br from-emerald-50/40 to-white flex flex-col justify-between space-y-3">
                <div>
                  <div className="flex items-center gap-2 text-emerald-800 font-bold text-xs">
                    <Upload className="w-4 h-4 text-emerald-600" />
                    ĐẨY LÊN GOOGLE SHEET (PUSH)
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Ghi toàn bộ <span className="font-bold text-slate-800">{orders.length} đơn hàng</span> và <span className="font-bold text-slate-800">{customers.length} khách hàng</span> lên Google Sheet.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRequestPush}
                  disabled={isPushing || !sheetInput.trim()}
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm transition-all"
                >
                  {isPushing ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Đang đẩy lên Google Sheet...
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      {orders.length === 0 && customers.length === 0
                        ? 'Đồng Bộ Xóa Trắng Cả 2 Sheet'
                        : `Đẩy ${orders.length} Đơn & ${customers.length} Khách Lên Sheet`}
                    </>
                  )}
                </button>
              </div>

              {/* Pull from Sheet */}
              <div className="p-4 rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50/40 to-white flex flex-col justify-between space-y-3">
                <div>
                  <div className="flex items-center gap-2 text-blue-800 font-bold text-xs">
                    <Download className="w-4 h-4 text-blue-600" />
                    TẢI VỀ WEB APP (PULL)
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Đọc dữ liệu đơn hàng & danh sách khách hàng mới nhất từ Google Sheet về Web App & Firebase.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExecutePull}
                  disabled={isPulling || !sheetInput.trim()}
                  className="w-full py-2.5 px-3 rounded-xl bg-blue-600 text-white font-bold text-xs hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm transition-all"
                >
                  {isPulling ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Đang tải từ Google Sheet...
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      Tải Đơn & Khách Từ Sheet Về App
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Direct Wipe Action for Google Sheet */}
            <div className="p-3 bg-rose-50/60 border border-rose-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <p className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                  Xóa sạch dữ liệu trên Google Sheet (Làm mới bảng tính)
                </p>
                <p className="text-[11px] text-rose-700 mt-0.5">
                  Dọn sạch các dòng dữ liệu ở cả 2 trang (Đơn Hàng & Khách Hàng) trên Google Sheet về 0 dòng.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmWipeModal(true)}
                disabled={isWiping || !sheetInput.trim()}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 shrink-0 shadow-xs cursor-pointer"
              >
                {isWiping ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5" />
                )}
                <span>Xóa trắng Google Sheet</span>
              </button>
            </div>

            {/* Auto-Sync Toggle */}
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200">
                  <Zap className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-800">
                    Chế độ tự động cập nhật (Auto-Sync)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Tự động đồng bộ lên Google Sheet mỗi khi bạn thêm mới, sửa đơn, cập nhật khách hàng hoặc xóa dữ liệu
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleToggleAutoSync}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  autoSync ? 'bg-emerald-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                    autoSync ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Kết nối bảo mật trực tiếp qua Google OAuth API</span>
          </div>
          <div className="flex items-center gap-2">
            {onOpenSyncManager && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSyncManager();
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
                <span>Mở Trung tâm Đồng bộ 18 Tab</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 font-semibold transition-colors"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>

      {/* Mandatory Destructive Action Confirmation Modal for Push */}
      {showConfirmPushModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Xác nhận cập nhật dữ liệu lên Google Sheet
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Thao tác này sẽ cập nhật đồng nhất toàn bộ 18 tab nghiệp vụ & trang{' '}
                  <span className="font-mono text-emerald-700 font-semibold">{selectedSheetName}</span> ({' '}
                  <span className="font-bold text-slate-900">{orders.length} đơn hàng</span>,{' '}
                  <span className="font-bold text-slate-900">{customers.length} khách hàng</span>, phiếu giao, phiếu thu, phân bổ & công nợ đối soát) lên bảng tính{' '}
                  <span className="font-bold text-slate-900">
                    "{spreadsheetInfo?.title || 'Google Sheet'}"
                  </span>.
                </p>
                <p className="text-[11px] text-slate-500 mt-2">
                  Dữ liệu trên sheet sẽ được đồng bộ theo dữ liệu hiện tại của bạn. Bạn có muốn tiếp tục không?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowConfirmPushModal(false)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleExecutePush}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-sm transition-colors flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                Xác nhận ghi dữ liệu lên Sheet
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Direct Wipe on Google Sheet */}
      {showConfirmWipeModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5 text-rose-600" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Xác nhận xóa sạch toàn bộ dòng trên Google Sheet
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Thao tác này sẽ dọn sạch tất cả dòng dữ liệu trên bảng tính{' '}
                  <span className="font-bold text-slate-900">"{spreadsheetInfo?.title || 'Google Sheet'}"</span> ở cả 2 trang:
                </p>
                <ul className="list-disc list-inside text-xs text-rose-700 mt-1.5 space-y-0.5">
                  <li>Trang Đơn Hàng (<strong>{selectedSheetName}</strong>): xóa toàn bộ dòng đơn hàng</li>
                  <li>Trang Khách Hàng (<strong>{selectedCustomerSheetName}</strong>): xóa toàn bộ dòng khách hàng</li>
                </ul>
                <p className="text-[11px] text-slate-500 mt-2">
                  Chỉ dòng tiêu đề cột sẽ được giữ lại. Bạn có chắc chắn muốn xóa không?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowConfirmWipeModal(false)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleExecuteWipe}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-sm transition-colors flex items-center gap-1.5"
              >
                <AlertCircle className="w-3.5 h-3.5" />
                Xác nhận xóa sạch Google Sheet
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
