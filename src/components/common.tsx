import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AlertOctagon, AlertTriangle, Ban, CheckCircle2, CircleDashed, Info, Link2Off, XCircle } from 'lucide-react';
import type { Severity, StepOutcome } from '../domain/types';
import ui from './ui.module.css';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'ghost';
  pressed?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'default', pressed, className, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx(ui.btn, variant === 'primary' && ui.primary, variant === 'ghost' && ui.ghost, pressed && ui.pressed, className)}
      {...rest}
    />
  );
});

/** Icon-only button: always carries an accessible label and a tooltip. */
export function IconButton({ label, children, className, ...rest }: ButtonProps & { label: string; children: ReactNode }) {
  return (
    <Button aria-label={label} title={label} className={cx(ui.icon, className)} {...rest}>
      {children}
    </Button>
  );
}

const SEVERITY_ICON = { error: AlertOctagon, warning: AlertTriangle, info: Info } as const;
const SEVERITY_CLASS = { error: ui.sevError, warning: ui.sevWarning, info: ui.sevInfo } as const;
export const SEVERITY_LABEL: Record<Severity, string> = { error: 'Error', warning: 'Warning', info: 'Info' };

export function SeverityIcon({ severity, size = 14 }: { severity: Severity; size?: number }) {
  const Icon = SEVERITY_ICON[severity];
  return <Icon size={size} aria-hidden="true" style={{ color: `var(--${severity})`, flex: 'none' }} />;
}

/** Severity is conveyed by icon + text, never by colour alone. */
export function SeverityBadge({ severity, count, compact }: { severity: Severity; count?: number; compact?: boolean }) {
  const Icon = SEVERITY_ICON[severity];
  return (
    <span className={cx(ui.badge, SEVERITY_CLASS[severity])} title={SEVERITY_LABEL[severity]}>
      <Icon aria-hidden="true" />
      {compact ? <span className="visually-hidden">{SEVERITY_LABEL[severity]}</span> : SEVERITY_LABEL[severity]}
      {count !== undefined && <span>{count}</span>}
    </span>
  );
}

export type DisplayOutcome = StepOutcome | 'pending';

const OUTCOME_META: Record<DisplayOutcome, { label: string; Icon: typeof CheckCircle2; className: string | undefined }> = {
  applied: { label: 'Applied', Icon: CheckCircle2, className: ui.outcomeApplied },
  rejected: { label: 'Rejected', Icon: XCircle, className: ui.outcomeRejected },
  blocked: { label: 'Blocked', Icon: Link2Off, className: ui.outcomeBlocked },
  disabled: { label: 'Disabled', Icon: Ban, className: ui.outcomeDisabled },
  pending: { label: 'Pending', Icon: CircleDashed, className: ui.outcomePending },
};

export function OutcomeBadge({ outcome, compact }: { outcome: DisplayOutcome; compact?: boolean }) {
  const { label, Icon, className } = OUTCOME_META[outcome];
  return (
    <span className={cx(ui.badge, className)} title={label} data-outcome={outcome}>
      <Icon aria-hidden="true" />
      <span className={compact ? 'visually-hidden' : 'badge-label'}>{label}</span>
    </span>
  );
}

export function Spinner({ label }: { label: string }) {
  return <span className={ui.spinner} role="status" aria-label={label} />;
}

export function formatTime(iso: string): string {
  // Show the time part with milliseconds; the date is shown in tooltips.
  const match = /T(\d{2}:\d{2}:\d{2})(\.\d+)?/.exec(iso);
  return match ? `${match[1]}${match[2] ? match[2].slice(0, 4) : ''}` : iso;
}

export function formatValue(value: unknown): string {
  if (value === undefined) return '—';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}
