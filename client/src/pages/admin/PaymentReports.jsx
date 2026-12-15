// Payment reports: pick a date range, see the totals, download CSV (transactions or day-by-day summary).
import { useState } from 'react';
import { Download, FileSpreadsheet, ListOrdered } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { formatPrice, PAYMENT_LABELS } from '../../lib/format';
import { downloadText, toCSV } from '../../lib/csv';
import { Button, ErrorNote, Field, Spinner, cx } from '../../components/ui';
import { Card } from './kit';

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

const prettyDate = (s) => new Date(`${s}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** Every day in the range, with zeros for days without orders. */
function fillDays(from, to, daily) {
  const map = Object.fromEntries(daily.map((d) => [d.day, d]));
  const out = [];
  for (let d = new Date(`${from}T00:00:00`); ymd(d) <= to; d = addDays(d, 1)) {
    const k = ymd(d);
    out.push(map[k] || { day: k, orders: 0, gross: 0, paid: 0, pending: 0, refunded: 0, cancelled: 0, paidOnline: 0, paidCod: 0, paidUpi: 0 });
  }
  return out;
}

export default function PaymentReports() {
  // Starts on the 1st of this month up to today; the admin picks any dates.
  const [range, setRange] = useState(() => { const t = new Date(); return { from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to: ymd(t) }; });
  const [method, setMethod] = useState('');
  const [status, setStatus] = useState('');

  const valid = range.from && range.to && range.from <= range.to;
  const { data, loading, error } = useApi(valid ? '/admin/payments/report' : null, { ...range, method, status });

  const label = range.from === range.to ? prettyDate(range.from) : `${prettyDate(range.from)} – ${prettyDate(range.to)}`;
  const fileSuffix = `${range.from}_to_${range.to}${method ? `_${method}` : ''}${status ? `_${status}` : ''}`;

  const downloadTransactions = () => {
    const cols = ['Date', 'Time', 'Order number', 'Customer', 'Email', 'Phone', 'Payment method', 'Payment status', 'Order status', 'Subtotal', 'Shipping', 'Total', 'Razorpay payment ID', 'UPI reference', 'Refund ID'];
    const rows = data.orders.map((o) => ({
      Date: o.date, Time: o.time, 'Order number': o.orderNumber, Customer: o.customerName, Email: o.email, Phone: o.phone,
      'Payment method': PAYMENT_LABELS[o.paymentMethod] || o.paymentMethod, 'Payment status': o.paymentStatus, 'Order status': o.status,
      Subtotal: o.subtotal, Shipping: o.shipping, Total: o.total,
      'Razorpay payment ID': o.razorpayPaymentId || '', 'UPI reference': o.paymentMethod === 'upi' ? o.paymentRef || '' : '', 'Refund ID': o.refundRef || '',
    }));
    const s = data.summary;
    rows.push({}, { Date: 'TOTAL', 'Order number': `${s.orders} orders`, Total: s.gross, 'Payment status': `received ${s.paid}` });
    downloadText(`payments-transactions_${fileSuffix}.csv`, toCSV(cols, rows));
  };

  const downloadDaily = () => {
    const cols = ['Date', 'Orders', 'Gross sales', 'Received', 'Online (Razorpay)', 'Cash on delivery', 'UPI', 'To collect', 'Refunded', 'Cancelled orders'];
    const days = fillDays(range.from, range.to, data.daily);
    const row = (d, date) => ({
      Date: date, Orders: d.orders, 'Gross sales': d.gross, Received: d.paid, 'Online (Razorpay)': d.paidOnline, 'Cash on delivery': d.paidCod, UPI: d.paidUpi,
      'To collect': d.pending, Refunded: d.refunded, 'Cancelled orders': d.cancelled,
    });
    const sum = (k) => days.reduce((a, d) => a + Number(d[k] || 0), 0);
    const total = Object.fromEntries(['orders', 'gross', 'paid', 'paidOnline', 'paidCod', 'paidUpi', 'pending', 'refunded', 'cancelled'].map((k) => [k, sum(k)]));
    downloadText(`payments-daily-summary_${fileSuffix}.csv`, toCSV(cols, [...days.map((d) => row(d, d.day)), {}, row(total, 'TOTAL')]));
  };

  const s = data?.summary;
  return (
    <Card title={<span className="flex items-center gap-2"><FileSpreadsheet className="h-4 w-4 text-primary" /> Payment reports</span>}>
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="From date"><input type="date" className="field" value={range.from} max={range.to || undefined} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
          <Field label="To date"><input type="date" className="field" value={range.to} min={range.from || undefined} max={ymd(new Date())} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
          <Field label="Payment method">
            <select className="field" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="">All methods</option>
              {Object.entries(PAYMENT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Payment status">
            <select className="field" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Any status</option><option value="paid">Paid</option><option value="pending">Unpaid</option><option value="refunded">Refunded</option>
            </select>
          </Field>
        </div>

        {!valid ? <ErrorNote error={{ message: 'Choose a start date on or before the end date.' }} /> : error ? <ErrorNote error={error} /> : loading && !data ? <Spinner label="Building report…" /> : data && (
          <div className={cx('space-y-5 transition-opacity', loading && 'opacity-50')}>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              {[
                ['Orders', s.orders, `${s.cancelled} cancelled`],
                ['Gross sales', formatPrice(s.gross), 'Excludes cancelled'],
                ['Received', formatPrice(s.paid), 'Marked paid'],
                ['To collect', formatPrice(s.pending), 'Unpaid, not cancelled'],
                ['Refunded', formatPrice(s.refunded), 'Returned to customers'],
              ].map(([k, v, h], i) => (
                <div key={k} className={cx('rounded-lg p-3.5', i === 2 ? 'bg-navy text-white' : 'bg-muted')}>
                  <p className={cx('text-xs font-medium', i === 2 ? 'text-gold' : 'text-muted-foreground')}>{k}</p>
                  <p className="mt-1 font-serif text-xl font-bold">{v}</p>
                  <p className={cx('text-[11px]', i === 2 ? 'text-white/70' : 'text-muted-foreground')}>{h}</p>
                </div>
              ))}
            </div>

            {data.byMethod.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[520px] text-sm">
                  <thead className="bg-muted/70 text-left text-xs text-muted-foreground">
                    <tr><th className="px-4 py-2 font-medium">Method</th><th className="px-4 py-2 text-right font-medium">Orders</th><th className="px-4 py-2 text-right font-medium">Gross</th><th className="px-4 py-2 text-right font-medium">Received</th><th className="px-4 py-2 text-right font-medium">To collect</th><th className="px-4 py-2 text-right font-medium">Refunded</th></tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.byMethod.map((m) => (
                      <tr key={m.method}>
                        <td className="px-4 py-2 font-medium">{PAYMENT_LABELS[m.method] || m.method}</td>
                        <td className="px-4 py-2 text-right">{m.orders}</td>
                        <td className="px-4 py-2 text-right">{formatPrice(m.gross)}</td>
                        <td className="px-4 py-2 text-right font-semibold text-success">{formatPrice(m.paid)}</td>
                        <td className="px-4 py-2 text-right">{formatPrice(m.pending)}</td>
                        <td className="px-4 py-2 text-right">{formatPrice(m.refunded)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
              <Button size="sm" variant="navy" onClick={downloadTransactions} disabled={!data.orders.length}><ListOrdered /> Download transactions</Button>
              <Button size="sm" variant="outline" onClick={downloadDaily}><Download /> Download daily summary</Button>
              <p className="text-xs text-muted-foreground">
                {data.orders.length ? `${data.orders.length} order(s) · ${label}. CSV files open in Excel or Google Sheets.` : `No orders for ${label}. The daily summary will show zeros.`}
              </p>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
