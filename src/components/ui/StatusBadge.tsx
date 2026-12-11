import { AlertCircle, AlertTriangle, CheckCircle2, HelpCircle, ShieldOff } from 'lucide-react';
import { EvidenceClassification, RequirementStatus } from '../../types/parallax';

interface StatusBadgeProps {
  status: RequirementStatus;
  compact?: boolean;
}

export function StatusBadge({ status, compact = false }: StatusBadgeProps) {
  if (status === 'Confirmed') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-md border border-[#B9D1C2] bg-[#DCE8DF] font-medium text-[#365445] whitespace-nowrap shrink-0 ${
          compact ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs'
        }`}
      >
        <CheckCircle2 className="h-3.5 w-3.5 text-[#557665] shrink-0" aria-hidden="true" />
        <span>Confirmed</span>
      </span>
    );
  }

  if (status === 'Unclear') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-md border border-[#E4CEB4] bg-[#F7EFE4] font-medium text-[#8C5A2B] whitespace-nowrap shrink-0 ${
          compact ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs'
        }`}
      >
        <HelpCircle className="h-3.5 w-3.5 text-[#B0733B] shrink-0" aria-hidden="true" />
        <span>Unclear</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border border-[#E6C3B8] bg-[#F9ECE8] font-medium text-[#9B4E38] whitespace-nowrap shrink-0 ${
        compact ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs'
      }`}
    >
      <AlertCircle className="h-3.5 w-3.5 text-[#C9826B] shrink-0" aria-hidden="true" />
      <span>Missing</span>
    </span>
  );
}

interface EvidenceClassificationBadgeProps {
  classification: EvidenceClassification;
  compact?: boolean;
}

export function EvidenceClassificationBadge({
  classification,
  compact = false,
}: EvidenceClassificationBadgeProps) {
  const sizeClass = compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs';

  if (classification === 'CONFIRMED') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md border border-[#B9D1C2] bg-[#DCE8DF]/75 font-mono font-semibold text-[#365445] whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <CheckCircle2 className="h-3 w-3 text-[#557665] shrink-0" aria-hidden="true" />
        <span>CONFIRMED</span>
      </span>
    );
  }

  if (classification === 'CONFLICTING') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md border border-[#E6C3B8] bg-[#F9ECE8] font-mono font-semibold text-[#9B4E38] whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <AlertTriangle className="h-3 w-3 text-[#9B4E38] shrink-0" aria-hidden="true" />
        <span>CONFLICTING</span>
      </span>
    );
  }

  if (classification === 'UNCLEAR') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md border border-[#E4CEB4] bg-[#F7EFE4] font-mono font-semibold text-[#8C5A2B] whitespace-nowrap shrink-0 ${sizeClass}`}
      >
        <HelpCircle className="h-3 w-3 text-[#B0733B] shrink-0" aria-hidden="true" />
        <span>UNCLEAR</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border border-[#E6C3B8] bg-[#F9ECE8]/70 font-mono font-semibold text-[#9B4E38] whitespace-nowrap shrink-0 ${sizeClass}`}
    >
      <ShieldOff className="h-3 w-3 text-[#C9826B] shrink-0" aria-hidden="true" />
      <span>UNSUPPORTED</span>
    </span>
  );
}
