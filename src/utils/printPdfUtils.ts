import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';

export interface ExportPdfOptions {
  fileName?: string;
  orientation?: 'p' | 'l';
  title?: string;
  documentTitle?: string;
}

export interface PrintSafelyOptions {
  fileName?: string;
  documentTitle?: string;
  onFallbackToPdf?: () => void;
  onNotify?: (message: string) => void;
}

/**
 * Exports an HTML element directly to a high-resolution PDF document.
 * Handles single or multi-page documents seamlessly.
 */
export async function exportElementToPdf(
  element: HTMLElement,
  fileNameOrOptions: string | ExportPdfOptions,
  options?: ExportPdfOptions
): Promise<boolean> {
  try {
    const opts: ExportPdfOptions =
      typeof fileNameOrOptions === 'string'
        ? { fileName: fileNameOrOptions, ...options }
        : fileNameOrOptions || {};

    const fileName = opts.fileName || 'tai_lieu.pdf';

    const dataUrl = await toPng(element, {
      cacheBust: true,
      backgroundColor: '#ffffff',
      pixelRatio: 2,
      fontEmbedCSS: '',
      skipFonts: true,
    });

    const orientation = opts.orientation || 'p';
    const pdf = new jsPDF(orientation, 'mm', 'a4');
    const imgProps = pdf.getImageProperties(dataUrl);
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
    const pageHeight = pdf.internal.pageSize.getHeight();

    // If the element is longer than 1 standard A4 page (e.g. long table or long bill)
    if (pdfHeight > pageHeight) {
      let heightLeft = pdfHeight;
      let position = 0;

      // First page
      pdf.addImage(dataUrl, 'PNG', 0, position, pdfWidth, pdfHeight);
      heightLeft -= pageHeight;

      // Subsequent pages
      while (heightLeft > 0) {
        position = heightLeft - pdfHeight;
        pdf.addPage();
        pdf.addImage(dataUrl, 'PNG', 0, position, pdfWidth, pdfHeight);
        heightLeft -= pageHeight;
      }
    } else {
      pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight);
    }

    const cleanFileName = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
    pdf.save(cleanFileName);
    return true;
  } catch (error) {
    console.error('Failed to export element to PDF:', error);
    return false;
  }
}

/**
 * Safely handles printing across standard browsers and sandboxed iframe environments.
 * If window.print() is blocked by browser iframe policies, automatically triggers PDF export.
 */
export async function printElementSafely(
  element: HTMLElement | null,
  optionsOrName?: string | PrintSafelyOptions,
  onNotify?: (message: string) => void
): Promise<void> {
  const opts: PrintSafelyOptions =
    typeof optionsOrName === 'string'
      ? { fileName: optionsOrName, onNotify }
      : optionsOrName || {};

  const notify = opts.onNotify || onNotify;
  const fallbackPdfName = opts.fileName || 'tai_lieu.pdf';

  if (!element) {
    notify?.('⚠️ Không tìm thấy nội dung tài liệu để in.');
    return;
  }

  // 1. Try standard window.print()
  let printTriggered = false;
  try {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
      printTriggered = true;
    }
  } catch (err) {
    console.warn('Standard window.print() was blocked or failed:', err);
    printTriggered = false;
  }

  // If window.print() worked, we can still inform the user
  if (printTriggered) {
    notify?.('🖨️ Đang mở hộp thoại in của trình duyệt (Ctrl + P)...');
  } else {
    // 2. Fallback: Automatically generate and download PDF
    opts.onFallbackToPdf?.();
    notify?.('📄 Hộp thoại in bị chặn bởi trình duyệt. Đang tự động xuất file PDF...');
    const ok = await exportElementToPdf(element, fallbackPdfName);
    if (ok) {
      notify?.('✅ Đã tải file PDF về máy thành công!');
    } else {
      notify?.('❌ Không thể tự động tạo PDF. Vui lòng bấm nút "Xuất File PDF".');
    }
  }
}
