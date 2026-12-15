import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, ExternalLink, MessageCircle, RotateCcw, Search, Truck, CheckCircle2, PackageCheck, XCircle, BadgeIndianRupee, AlertTriangle, Gift } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useStore } from '../../context/StoreContext';
import { api } from '../../lib/api';
import { formatDate, formatPrice, PAYMENT_LABELS } from '../../lib/format';
import { Button, ErrorNote, Spinner, cx } from '../../components/ui';
import { PageTitle, StatusBadge } from './kit';

const STATUS_FILTERS = [['', 'All'], ['placed', 'New'], ['confirmed', 'Confirmed'], ['shipped', 'Shipped'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled']];
const PAYMENT_FILTERS = [['', 'Any payment'], ['pending', 'Unpaid'], ['paid', 'Paid'], ['refunded', 'Refunded']];

// The one obvious next action for each order status.
const NEXT = {
  placed: { status: 'confirmed', label: 'Confirm order', icon: PackageCheck },
  confirmed: { status: 'shipped', label: 'Mark as shipped', icon: Truck },
  shipped: { status: 'delivered', label: 'Mark as delivered', icon: CheckCircle2 },
};
const STEPS = ['placed', 'confirmed', 'shipped', 'delivered'];

export default function AdminOrders() {
  const { toast } = useStore();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const payment = params.get('payment') || '';
  const [search, setSearch] = useState(params.get('q') || '');
  const [openId, setOpenId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const { data, loading, error, reload } = useApi('/orders', { status, payment, q: search });

  const setFilter = (k, v) => {
    const p = new URLSearchParams(params);
    v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
  };

  const run = async (o, fn, ok) => {
    setBusyId(o.id);
    try { await fn(); toast(ok); reload(); } catch (e) { toast(e.message, 'error'); } finally { setBusyId(null); }
  };
  const update = (o, body, ok) => run(o, () => api(`/orders/${o.id}`, { method: 'PATCH', body }), ok || `Order ${o.orderNumber} updated`);
  const cancel = (o) => {
    if (!window.confirm(`Cancel order ${o.orderNumber}? Stock will be returned to inventory.`)) return;
    update(o, { status: 'cancelled' }, `Order ${o.orderNumber} cancelled`);
  };
  const refund = (o) => {
    if (!window.confirm(`Refund ${formatPrice(o.total)} to ${o.customerName} through Razorpay? This cannot be undone.`)) return;
    run(o, () => api(`/orders/${o.id}/refund`, { method: 'POST' }), `Refund started for ${o.orderNumber}`);
  };

  const orders = data?.orders || [];
  return (
    <>
      <PageTitle title="Orders" subtitle="Click an order to see details, move it to the next step or manage its payment." />

      <div className="surface space-y-3 p-4">
        <div className="flex flex-wrap gap-3">
          <label className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input className="field pl-9" placeholder="Search by order #, name, email or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <select className="field w-auto" value={payment} onChange={(e) => setFilter('payment', e.target.value)} aria-label="Payment status">
            {PAYMENT_FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {STATUS_FILTERS.map(([v, l]) => <button key={v} className="chip" data-active={status === v} onClick={() => setFilter('status', v)}>{l}</button>)}
        </div>
      </div>

      {loading && !data ? <Spinner /> : error ? <ErrorNote error={error} /> : !orders.length ? (
        <div className="surface p-10 text-center text-sm text-muted-foreground">No orders match these filters.</div>
      ) : (
        <div className="surface divide-y divide-border overflow-hidden">
          <div className="hidden grid-cols-[1.2fr_1.4fr_1.2fr_0.8fr_1fr_24px] gap-4 bg-muted/70 px-5 py-2.5 text-xs font-medium text-muted-foreground md:grid">
            <span>Order</span><span>Customer</span><span>Payment</span><span>Items</span><span>Status</span><span />
          </div>
          {orders.map((o) => {
            const open = openId === o.id;
            const next = NEXT[o.status];
            const busy = busyId === o.id;
            const needsRefund = o.status === 'cancelled' && o.paymentMethod === 'razorpay' && o.paymentStatus === 'paid';
            return (
              <div key={o.id} className={cx(open && 'bg-muted/40')}>
                <button onClick={() => setOpenId(open ? null : o.id)} aria-expanded={open} className="grid w-full grid-cols-2 items-center gap-3 px-5 py-4 text-left text-sm hover:bg-muted/50 md:grid-cols-[1.2fr_1.4fr_1.2fr_0.8fr_1fr_24px] md:gap-4">
                  <span><span className="block font-semibold text-primary">{o.orderNumber}</span><span className="text-xs text-muted-foreground">{formatDate(o.createdAt)}</span></span>
                  <span className="min-w-0"><span className="block truncate font-medium">{o.customerName}</span><span className="text-xs text-muted-foreground">{o.phone}</span></span>
                  <span><span className="block font-semibold">{formatPrice(o.total)}</span><span className="text-xs text-muted-foreground">{PAYMENT_LABELS[o.paymentMethod]}</span> <StatusBadge status={o.paymentStatus} /></span>
                  <span className="text-muted-foreground">{o.items.reduce((s, i) => s + i.qty, 0)} item(s)</span>
                  <span className="flex items-center gap-2"><StatusBadge status={o.status} />{needsRefund && <AlertTriangle className="h-4 w-4 text-destructive" aria-label="Refund needed" />}</span>
                  <ChevronDown className={cx('hidden h-4 w-4 text-muted-foreground transition-transform md:block', open && 'rotate-180')} />
                </button>

                {open && (
                  <div className="grid gap-6 border-t border-border bg-card px-5 py-5 text-sm lg:grid-cols-[1.4fr_1fr]">
                    <div className="space-y-5">
                      {o.status !== 'cancelled' && (
                        <ol className="grid grid-cols-4 gap-2">
                          {STEPS.map((s, i) => {
                            const done = i <= STEPS.indexOf(o.status);
                            return (
                              <li key={s}>
                                <div className={cx('h-1.5 rounded-full', done ? 'bg-success' : 'bg-border')} />
                                <p className={cx('mt-1.5 text-[11px] font-medium capitalize', done ? 'text-foreground' : 'text-muted-foreground')}>{s === 'placed' ? 'New' : s}</p>
                              </li>
                            );
                          })}
                        </ol>
                      )}
                      <div>
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Items</p>
                        <ul className="divide-y divide-border rounded-lg border border-border">
                          {o.items.map((i, k) => (
                            <li key={k} className="flex items-center gap-3 p-3">
                              {i.image && <img src={i.image} alt="" className="h-11 w-11 rounded-md bg-ivory object-contain p-1" />}
                              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{i.name}</span><span className="text-xs text-muted-foreground">{i.brand} · {formatPrice(i.price)} × {i.qty}</span></span>
                              <span className="font-medium">{formatPrice(i.price * i.qty)}</span>
                            </li>
                          ))}
                        </ul>
                        <dl className="mt-3 space-y-1 text-sm">
                          <div className="flex justify-between text-muted-foreground"><dt>Subtotal</dt><dd>{formatPrice(o.subtotal)}</dd></div>
                          <div className="flex justify-between text-muted-foreground"><dt>Shipping</dt><dd>{o.shipping ? formatPrice(o.shipping) : 'Free'}</dd></div>
                          <div className="flex justify-between text-base font-bold"><dt>Total</dt><dd>{formatPrice(o.total)}</dd></div>
                        </dl>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Customer</p>
                          <p className="font-medium">{o.customerName}</p>
                          <p className="text-muted-foreground">{o.email}</p>
                          <p className="text-muted-foreground">{o.phone}</p>
                          <a href={`https://wa.me/${o.phone.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}?text=${encodeURIComponent(`Hi ${o.customerName}, about your order ${o.orderNumber}`)}`} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-success hover:underline">
                            <MessageCircle className="h-3.5 w-3.5" /> Message on WhatsApp
                          </a>
                        </div>
                        <div>
                          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Deliver to</p>
                          <p className="text-muted-foreground">{o.address.line1}{o.address.line2 && `, ${o.address.line2}`}<br />{o.address.city}, {o.address.state} {o.address.pincode}</p>
                          {o.giftWrap && <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-gold/20 px-2.5 py-0.5 text-xs font-semibold"><Gift className="h-3.5 w-3.5" /> Gift wrap</p>}
                          {o.notes && <p className="mt-2 text-xs text-muted-foreground">Notes: {o.notes}</p>}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="rounded-lg border border-border p-4">
                        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Order status</p>
                        {o.status === 'cancelled' ? <p className="text-sm text-muted-foreground">This order was cancelled.</p> : (
                          <div className="flex flex-wrap gap-2">
                            {next && <Button size="sm" variant="navy" disabled={busy} onClick={() => update(o, { status: next.status })}><next.icon /> {next.label}</Button>}
                            {o.status === 'delivered' && <p className="flex items-center gap-1.5 text-sm font-medium text-success"><CheckCircle2 className="h-4 w-4" /> Delivered — all done</p>}
                            {['placed', 'confirmed'].includes(o.status) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => cancel(o)} className="text-destructive"><XCircle /> Cancel</Button>}
                          </div>
                        )}
                      </div>

                      <div className="rounded-lg border border-border p-4">
                        <div className="mb-3 flex items-center justify-between">
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Payment</p>
                          <StatusBadge status={o.paymentStatus} />
                        </div>
                        <p className="font-medium">{PAYMENT_LABELS[o.paymentMethod]}</p>
                        {o.paymentMethod === 'upi' && o.paymentRef && <p className="mt-1 text-xs text-muted-foreground">UPI reference (UTR): <span className="font-semibold text-foreground">{o.paymentRef}</span> — check it in your bank app before marking paid.</p>}
                        {o.paymentMethod === 'razorpay' && (
                          <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                            {o.razorpayPaymentId ? (
                              <a href={`https://dashboard.razorpay.com/app/payments/${o.razorpayPaymentId}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                                {o.razorpayPaymentId} <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : <p>Customer hasn't completed the online payment yet{o.status !== 'cancelled' && ' — the order is released automatically after 30 minutes'}.</p>}
                            {o.refundRef && <p>Refund ID: <span className="font-semibold text-foreground">{o.refundRef}</span></p>}
                          </div>
                        )}
                        {needsRefund && <p className="mt-3 rounded-md bg-destructive/10 p-2.5 text-xs font-medium text-destructive">This order is cancelled but the customer paid online. Refund the payment.</p>}
                        <div className="mt-3 flex flex-wrap gap-2">
                          {o.paymentStatus === 'pending' && o.paymentMethod !== 'razorpay' && o.status !== 'cancelled' && (
                            <Button size="sm" variant="outline" disabled={busy} onClick={() => update(o, { paymentStatus: 'paid' }, `${o.orderNumber} marked as paid`)}><BadgeIndianRupee /> Mark as paid</Button>
                          )}
                          {o.paymentStatus === 'paid' && o.paymentMethod === 'razorpay' && (
                            <Button size="sm" variant="outline" disabled={busy} onClick={() => refund(o)}><RotateCcw /> Refund via Razorpay</Button>
                          )}
                          {o.paymentStatus === 'paid' && o.paymentMethod !== 'razorpay' && (
                            <Button size="sm" variant="ghost" disabled={busy} onClick={() => update(o, { paymentStatus: 'refunded' }, `${o.orderNumber} marked as refunded`)}><RotateCcw /> Mark as refunded</Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
