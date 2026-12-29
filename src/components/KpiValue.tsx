interface KpiValueProps {
  exact: string;
  compact?: string;
  unit?: string;
  className?: string;
  unitClassName?: string;
}

/**
 * Keeps large numbers strictly inside KPI cards at every screen width.
 * Shows compact alphanumeric (K / L / Cr) on narrow mobile screens when provided,
 * exact Indian-formatted value on sm+ screens, and truncates safely with full tooltip.
 */
export function KpiValue({
  exact,
  compact,
  unit,
  className = 'text-slate-900',
  unitClassName = 'text-slate-500',
}: KpiValueProps) {
  const showCompact = Boolean(compact && compact !== exact);
  return (
    <div
      title={unit ? `${exact} ${unit}` : exact}
      className={`mt-1 flex min-w-0 items-baseline gap-1 font-semibold tabular-nums leading-tight ${className}`}
    >
      {showCompact ? (
        <>
          <span className="truncate text-lg sm:hidden">{compact}</span>
          <span className="hidden truncate sm:inline sm:text-xl xl:text-2xl">{exact}</span>
        </>
      ) : (
        <span className="truncate text-lg sm:text-xl xl:text-2xl">{exact}</span>
      )}
      {unit && <span className={`shrink-0 text-xs font-normal sm:text-sm ${unitClassName}`}>{unit}</span>}
    </div>
  );
}
