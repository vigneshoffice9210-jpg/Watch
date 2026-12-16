import { useState } from 'react';
import { useApi } from '../../lib/hooks';
import { ErrorNote, Spinner, cx } from '../../components/ui';
import { PageTitle } from './kit';

const EVENTS = {
  'login.admin': { label: 'Admin signed in', tone: 'text-emerald-700 bg-emerald-50' },
  'login.success': { label: 'Customer signed in', tone: 'text-emerald-700 bg-emerald-50' },
  'login.failed': { label: 'Failed sign-in', tone: 'text-amber-800 bg-amber-50' },
  'login.blocked': { label: 'Account locked', tone: 'text-red-700 bg-red-50' },
  'admin.denied': { label: 'Admin access refused', tone: 'text-red-700 bg-red-50' },
  'admin.action': { label: 'Admin change', tone: 'text-blue-800 bg-blue-50' },
  'password.changed': { label: 'Password changed', tone: 'text-blue-800 bg-blue-50' },
  'account.created': { label: 'Account created', tone: 'text-slate-700 bg-slate-100' },
  logout: { label: 'Signed out', tone: 'text-slate-700 bg-slate-100' },
  'logout.all': { label: 'Signed out everywhere', tone: 'text-slate-700 bg-slate-100' },
};

const FILTERS = [
  ['', 'All activity'],
  ['login', 'Sign-ins'],
  ['login.failed', 'Failed sign-ins'],
  ['admin', 'Admin changes'],
];

export default function AdminSecurity() {
  const [event, setEvent] = useState('');
  const { data, loading, error } = useApi(`/admin/audit${event ? `?event=${event}` : ''}`, null, [event]);

  return (
    <div className="space-y-6">
      <PageTitle title="Security log" subtitle="Sign-ins, failed sign-ins, password changes and every change made in this admin panel." />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter activity">
        {FILTERS.map(([value, label]) => (
          <button key={value} type="button" onClick={() => setEvent(value)} aria-pressed={event === value}
            className={cx('rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
              event === value ? 'border-navy bg-navy text-white' : 'border-border bg-card hover:border-navy/40')}>
            {label}
          </button>
        ))}
      </div>
      {loading ? <Spinner /> : error ? <ErrorNote error={error} /> : !data.events.length ? (
        <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
      ) : (
        <div className="surface overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-border bg-muted/70 text-left text-xs font-medium text-muted-foreground">
              <tr><th className="p-3">When</th><th className="p-3">Event</th><th className="p-3">Who</th><th className="p-3">Details</th><th className="p-3">IP address</th></tr>
            </thead>
            <tbody>
              {data.events.map((e) => {
                const meta = EVENTS[e.event] || { label: e.event, tone: 'text-slate-700 bg-slate-100' };
                return (
                  <tr key={e.id} className="border-b border-border/60 align-top">
                    <td className="whitespace-nowrap p-3 text-muted-foreground">{new Date(e.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                    <td className="p-3"><span className={cx('inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', meta.tone)}>{meta.label}</span></td>
                    <td className="p-3">{e.userName ? <>{e.userName}<span className="block text-xs text-muted-foreground">{e.userEmail}</span></> : <span className="text-muted-foreground">Unknown</span>}</td>
                    <td className="p-3 font-mono text-xs break-all">{e.detail || '—'}</td>
                    <td className="p-3 font-mono text-xs text-muted-foreground">{e.ip || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
