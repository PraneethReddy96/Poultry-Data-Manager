export function todayLocal(): string {
  const dt = new Date();
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysAgoLocal(days: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatShortDate(dateStr: string): string {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
}

export function formatFullDate(dateStr: string): string {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function fmtNum(n: number, decimals = 0): string {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function fmtRupees(n: number, decimals = 0): string {
  if (!Number.isFinite(n)) return '₹0';
  return `₹${n.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function trimFixed(val: number, decimals = 2): string {
  return String(Number(val.toFixed(decimals)));
}

export function fmtCompactNum(n: number, decimals = 2): string {
  if (!Number.isFinite(n)) return '0';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 1_00_00_000) return `${sign}${trimFixed(abs / 1_00_00_000, decimals)} Cr`;
  if (abs >= 1_00_000) return `${sign}${trimFixed(abs / 1_00_000, decimals)} L`;
  if (abs >= 10_000) return `${sign}${trimFixed(abs / 1_000, 1)} K`;
  return fmtNum(n, Math.abs(n) % 1 === 0 ? 0 : Math.min(decimals, 2));
}

export function fmtCompactRupees(n: number, decimals = 2): string {
  if (!Number.isFinite(n)) return '₹0';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 1_00_00_000) return `${sign}₹${trimFixed(abs / 1_00_00_000, decimals)} Cr`;
  if (abs >= 1_00_000) return `${sign}₹${trimFixed(abs / 1_00_000, decimals)} L`;
  if (abs >= 10_000) return `${sign}₹${trimFixed(abs / 1_000, 1)} K`;
  return fmtRupees(n, Math.abs(n) % 1 === 0 ? 0 : decimals);
}

export const KG_PER_TON = 1000;

export function kgToTons(kg: number): number {
  if (!Number.isFinite(kg)) return 0;
  return kg / KG_PER_TON;
}

export function fmtTons(kg: number, maxDecimals = 3): string {
  if (!Number.isFinite(kg)) return '0';
  return (kg / KG_PER_TON).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

export const EGGS_PER_TRAY = 30;

export function splitEggsToTrays(eggs: number): { trays: number; loose: number; total: number } {
  const total = Math.max(0, Math.round(eggs || 0));
  return {
    trays: Math.floor(total / EGGS_PER_TRAY),
    loose: total % EGGS_PER_TRAY,
    total,
  };
}

export function formatTraysAndEggs(eggs: number, trayWord = 'trays', eggWord = 'eggs'): string {
  const { trays, loose } = splitEggsToTrays(eggs);
  if (loose === 0) return `${fmtNum(trays)} ${trayWord}`;
  return `${fmtNum(trays)} ${trayWord} + ${loose} ${eggWord}`;
}

export function splitDaysToWeeksDays(totalDays: number): { weeks: number; days: number; totalDays: number } {
  const d = Math.max(0, Math.round(totalDays || 0));
  return {
    weeks: Math.floor(d / 7),
    days: d % 7,
    totalDays: d,
  };
}

export function formatBirdAge(
  totalDays: number,
  weekLabel = 'wk',
  dayLabel = 'days',
  daySingular?: string
): string {
  const { weeks, days } = splitDaysToWeeksDays(totalDays);
  if (days === 0) return `${weeks} ${weekLabel}`;
  const unit = days === 1 ? (daySingular ?? (dayLabel === 'days' ? 'day' : dayLabel)) : dayLabel;
  return `${weeks} ${weekLabel} ${days} ${unit}`;
}

export const FEED_TYPES = ['Layer', 'Grower'];
export const VACCINE_METHODS = ['Drinking Water', 'Eye Drop', 'Injection (IM)', 'Injection (SC)', 'Spray', 'Wing Web'];
export const BIRD_TYPES = ['Layer', 'Chick / Grower'];

export function isNonLayingFlock(birdType?: string): boolean {
  const bt = String(birdType || '').toLowerCase();
  return bt.includes('chick') || bt.includes('grower') || bt === 'pullet';
}
