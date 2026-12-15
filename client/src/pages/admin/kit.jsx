// Small building blocks shared by the admin pages.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy } from 'lucide-react';
import { cx } from '../../components/ui';

export function PageTitle({ title, subtitle, actions }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-serif text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, action, children, className, bodyClassName }) {
  return (
    <section className={cx('surface overflow-hidden', className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <h2 className="text-sm font-semibold">{title}</h2>
          {action}
        </header>
      )}
      <div className={cx('p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

const TONES = {
  navy: 'bg-navy text-gold',
  yellow: 'bg-gold/25 text-[#8a6400]',
  blue: 'bg-accent text-primary',
  green: 'bg-success/10 text-success',
  red: 'bg-destructive/10 text-destructive',
};

export function StatCard({ label, value, hint, icon: Icon, tone = 'blue', to, onClick }) {
  const Tag = to ? Link : onClick ? 'button' : 'div';
  return (
    <Tag to={to} onClick={onClick} className={cx('surface flex items-start gap-4 p-5 text-left', (to || onClick) && 'transition-shadow hover:shadow-[0_12px_30px_-16px_rgb(var(--navy-rgb)/0.45)]')}>
      {Icon && <span className={cx('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', TONES[tone])}><Icon className="h-5 w-5" /></span>}
      <span className="min-w-0">
        <span className="block text-xs font-medium text-muted-foreground">{label}</span>
        <span className="mt-1 block truncate font-serif text-2xl font-bold">{value}</span>
        {hint && <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </Tag>
  );
}

const STATUS_STYLES = {
  placed: 'bg-gold/25 text-[#7a5800]',
  confirmed: 'bg-accent text-primary',
  shipped: 'bg-[#e0e7ff] text-[#3730a3]',
  delivered: 'bg-success/10 text-success',
  cancelled: 'bg-destructive/10 text-destructive',
  pending: 'bg-gold/25 text-[#7a5800]',
  paid: 'bg-success/10 text-success',
  refunded: 'bg-muted text-muted-foreground',
};
const STATUS_TEXT = { placed: 'New', pending: 'Unpaid' };

export function StatusBadge({ status, label }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold', STATUS_STYLES[status] || 'bg-muted text-muted-foreground')}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label || STATUS_TEXT[status] || (status ? status[0].toUpperCase() + status.slice(1) : '')}
    </span>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }) {
  return (
    <label className={cx('flex cursor-pointer items-start justify-between gap-4', disabled && 'cursor-not-allowed opacity-50')}>
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>}
      </span>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors', checked ? 'bg-success' : 'bg-input')}>
        <span className={cx('inline-block h-5 w-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-5' : 'translate-x-0.5')} />
      </button>
    </label>
  );
}

export function CopyField({ value }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  };
  return (
    <div className="flex items-stretch overflow-hidden rounded-md border border-input">
      <code className="min-w-0 flex-1 truncate bg-muted px-3 py-2 text-xs">{value}</code>
      <button type="button" onClick={copy} className="flex items-center gap-1.5 border-l border-input px-3 text-xs font-medium hover:bg-accent">
        {copied ? <><Check className="h-3.5 w-3.5 text-success" /> Copied</> : <><Copy className="h-3.5 w-3.5" /> Copy</>}
      </button>
    </div>
  );
}
