import React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;

export interface PaginatedSlice<T> {
  pagedItems: T[];
  totalItems: number;
  totalPages: number;
  validPage: number;
  startItem: number;
  endItem: number;
}

/**
 * Safely slices an array for the current page & pageSize.
 * Clamps page number within [1, totalPages] so add/edit/delete or filter changes
 * never leave the user stuck on an empty out-of-range page or duplicate rows.
 */
export function paginateItems<T>(
  items: T[],
  currentPage: number,
  pageSize: number
): PaginatedSlice<T> {
  const safeSize = pageSize > 0 ? pageSize : 20;
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const validPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (validPage - 1) * safeSize;
  const pagedItems = items.slice(startIndex, startIndex + safeSize);
  const startItem = totalItems === 0 ? 0 : startIndex + 1;
  const endItem = Math.min(totalItems, startIndex + pagedItems.length);

  return {
    pagedItems,
    totalItems,
    totalPages,
    validPage,
    startItem,
    endItem,
  };
}

interface PaginationBarProps {
  totalItems: number;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  itemLabel?: string;
  compact?: boolean;
  pageSizeOptions?: readonly number[];
  className?: string;
}

export const PaginationBar: React.FC<PaginationBarProps> = ({
  totalItems,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  itemLabel = 'bản ghi',
  compact = false,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  className = '',
}) => {
  const safeSize = pageSize > 0 ? pageSize : 20;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const validPage = Math.min(Math.max(1, currentPage), totalPages);
  const startItem = totalItems === 0 ? 0 : (validPage - 1) * safeSize + 1;
  const endItem = Math.min(totalItems, validPage * safeSize);

  const buildPageNumbers = (): Array<number | 'ellipsis'> => {
    if (totalPages <= (compact ? 5 : 7)) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    const pages: Array<number | 'ellipsis'> = [1];
    const windowRadius = compact ? 0 : 1;
    const start = Math.max(2, validPage - windowRadius);
    const end = Math.min(totalPages - 1, validPage + windowRadius);

    if (start > 2) pages.push('ellipsis');
    for (let p = start; p <= end; p++) {
      pages.push(p);
    }
    if (end < totalPages - 1) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  };

  const pageTokens = buildPageNumbers();

  if (totalItems === 0) {
    return null;
  }

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 bg-slate-50/90 border-t border-slate-200 text-xs text-slate-600 select-none ${className}`}
    >
      {/* Left: Page Size Selector & Total Records */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-slate-500 whitespace-nowrap">Hiển thị</span>
          <select
            aria-label="Số bản ghi mỗi trang"
            value={safeSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="px-2 py-1 border border-slate-300 rounded-lg bg-white text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
          <span className="text-[11px] text-slate-500 whitespace-nowrap">/ trang</span>
        </div>

        <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
          |
        </span>

        <div className="text-[11px] sm:text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
          <strong className="text-slate-900">
            {startItem}–{endItem}
          </strong>{' '}
          / <strong className="text-slate-900">{totalItems.toLocaleString('vi-VN')}</strong>{' '}
          <span className="font-sans text-slate-500">{itemLabel}</span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="font-sans text-slate-500">Trang</span>{' '}
          <strong className="text-slate-900">
            {validPage}/{totalPages}
          </strong>
        </div>
      </div>

      {/* Right: First, Prev, Numbered Pages, Next, Last */}
      <div className="flex items-center gap-1 flex-wrap">
        {!compact && (
          <button
            type="button"
            disabled={validPage <= 1}
            onClick={() => onPageChange(1)}
            title="Trang đầu"
            aria-label="Trang đầu"
            className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          disabled={validPage <= 1}
          onClick={() => onPageChange(Math.max(1, validPage - 1))}
          className="h-7 px-2 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0 transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Trang trước</span>
        </button>

        <div className="hidden sm:flex items-center gap-1">
          {pageTokens.map((token, idx) =>
            token === 'ellipsis' ? (
              <span
                key={`ellipsis-${idx}`}
                className="px-1 text-xs font-mono text-slate-400"
              >
                …
              </span>
            ) : (
              <button
                key={token}
                type="button"
                onClick={() => onPageChange(token)}
                className={`h-7 min-w-[28px] px-1.5 inline-flex items-center justify-center rounded-lg text-xs font-mono font-semibold tabular-nums cursor-pointer transition-colors ${
                  token === validPage
                    ? 'bg-slate-900 text-white border border-slate-900 shadow-2xs'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {token}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          disabled={validPage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, validPage + 1))}
          className="h-7 px-2 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0 transition-colors"
        >
          <span>Trang sau</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>

        {!compact && (
          <button
            type="button"
            disabled={validPage >= totalPages}
            onClick={() => onPageChange(totalPages)}
            title="Trang cuối"
            aria-label="Trang cuối"
            className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
