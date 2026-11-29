export const Colors = {
  // Midnight Sapphire Executive Surfaces
  bgPrimary: '#060b16',
  bgSecondary: '#0c1424',
  bgCard: '#101b30',
  bgElevated: '#192845',
  bgInput: '#09101f',
  border: 'rgba(148, 163, 184, 0.14)',
  borderStrong: 'rgba(148, 163, 184, 0.28)',

  // Typography
  textPrimary: '#f8fafc',
  textSecondary: '#a8b7cc',
  textMuted: '#6c7f99',

  // Cobalt & Champagne Gold Brand
  accent: '#2563eb',
  accentDark: '#1d4ed8',
  accentSoft: 'rgba(37, 99, 235, 0.16)',
  accentText: '#60a5fa',
  gold: '#d4a24c',
  goldSoft: 'rgba(212, 162, 76, 0.15)',
  goldBorder: 'rgba(212, 162, 76, 0.38)',
  goldText: '#e6be73',

  // Semantic
  success: '#10b981',
  successSoft: 'rgba(16, 185, 129, 0.14)',

  warning: '#f59e0b',
  warningSoft: 'rgba(245, 158, 11, 0.14)',

  danger: '#ef4444',
  dangerSoft: 'rgba(239, 68, 68, 0.14)',

  // Services
  didi: '#fb923c',
  indrive: '#84cc16',
  indriveSoft: 'rgba(132, 204, 22, 0.14)',
  otro: '#a78bfa',
};

export function formatMXN(value: number): string {
  const num = Number(value) || 0;
  return `$${num.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatDateES(dateStr: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function formatShortDateES(dateStr: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
}

export function formatUploadDateTimeES(isoStr: string): string {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-MX', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getWeekRange(dateStr: string): { start: string; end: string } {
  const date = new Date(dateStr + 'T12:00:00');
  const day = date.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(date);
  monday.setDate(date.getDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return {
    start: monday.toISOString().split('T')[0],
    end: sunday.toISOString().split('T')[0],
  };
}

export function getCurrentWeekRange(): { start: string; end: string } {
  return getWeekRange(new Date().toISOString().split('T')[0]);
}
