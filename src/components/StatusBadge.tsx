import React from 'react';

type Tone = 'brand' | 'success' | 'warning' | 'danger' | 'neutral';

const TONE_CLASSES: Record<Tone, string> = {
  brand: 'bg-[#EFF5FB] text-[#0F4C81] border-[#D7E3F0]',
  success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-red-50 text-red-700 border-red-200',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
};

export function StatusBadge({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      {label}
    </span>
  );
}

export function getApprovalTone(status: string): Tone {
  if (status === 'Approved' || status === 'Disetujui') return 'success';
  if (status === 'Rejected' || status === 'Ditolak') return 'danger';
  return 'warning';
}

export function getStockTone(status: string): Tone {
  if (status === 'Aman') return 'success';
  if (status === 'Perlu Restock') return 'warning';
  return 'danger';
}
