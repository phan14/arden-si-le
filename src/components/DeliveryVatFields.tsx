import React from 'react';

export function DeliveryVatFields({ requested, rate, onRequestedChange, onRateChange }: {
  requested: boolean;
  rate: number;
  onRequestedChange: (value: boolean) => void;
  onRateChange: (value: number) => void;
}) {
  return <div className="p-3 rounded-lg border border-blue-200 bg-blue-50 space-y-2 text-sm no-print">
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={requested} onChange={(e) => onRequestedChange(e.target.checked)} />
      Khách yêu cầu xuất hóa đơn VAT
    </label>
    {requested ? <label className="flex items-center gap-2">
      Thuế suất VAT
      <select aria-label="Thuế suất VAT khi giao hàng" value={rate} onChange={(e) => onRateChange(Number(e.target.value))} className="border rounded p-1 bg-white">
        <option value={0}>0%</option><option value={0.08}>8%</option><option value={0.1}>10%</option><option value={0.13}>13%</option>
      </select>
    </label> : <p className="text-xs text-slate-600">Không cộng VAT cho đợt giao này.</p>}
  </div>;
}
