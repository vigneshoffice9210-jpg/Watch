import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Banknote, CreditCard, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useCartDetails } from '../lib/useCart';
import { useApi, useTitle } from '../lib/hooks';
import { payWithRazorpay } from '../lib/razorpay';
import { api } from '../lib/api';
import { formatPrice } from '../lib/format';
import { Button, ErrorNote, Field, PageHeader, Spinner, cx } from '../components/ui';
import { Summary } from './Cart';
import { BRAND } from '../config';

const STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Lakshadweep'];

export default function Checkout() {
  useTitle('Checkout');
  const nav = useNavigate();
  const { cart, clearCart, user, refreshUser } = useStore();
  const [giftWrap, setGiftWrap] = useState(false);
  const { loading, lines, quote } = useCartDetails(giftWrap);
  const [f, setF] = useState({ customerName: '', email: '', phone: '', line1: '', line2: '', city: '', state: 'Tamil Nadu', pincode: '', notes: '', paymentMethod: '', paymentRef: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  // An online order that was created but not paid yet: { order, razorpay }
  const [pending, setPending] = useState(null);
  const { data: pay, loading: payLoading } = useApi('/settings/payments');

  const methods = [
    pay?.razorpay?.enabled && { k: 'razorpay', label: 'Pay online', desc: 'Cards, UPI, net banking & wallets — secured by Razorpay.', icon: CreditCard, badge: 'Recommended' },
    pay?.cod && { k: 'cod', label: 'Cash on delivery', desc: 'Pay when your watch arrives.', icon: Banknote },
    pay?.upi?.enabled && { k: 'upi', label: 'UPI (manual)', desc: 'Pay to our UPI ID and enter the reference.', icon: Smartphone },
  ].filter(Boolean);
  const method = methods.find((m) => m.k === f.paymentMethod) ? f.paymentMethod : methods[0]?.k;
  const upiId = pay?.upi?.id || BRAND.upiId;

  useEffect(() => {
    if (user) setF((x) => ({ ...x, customerName: x.customerName || user.name, email: x.email || user.email, phone: x.phone || user.phone || '' }));
  }, [user]);

  if (!cart.length && !busy && !pending) return <Navigate to="/cart" replace />;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const finish = (order) => {
    clearCart();
    refreshUser();
    nav(`/order/${order.orderNumber}`, { state: { order } });
  };

  const collect = async ({ order, razorpay }) => {
    try {
      const resp = await payWithRazorpay({ ...razorpay, orderNumber: order.orderNumber });
      const { order: paid } = await api(`/orders/${order.orderNumber}/razorpay/verify`, { method: 'POST', body: resp });
      setPending(null);
      finish(paid);
    } catch (e2) {
      setPending({ order, razorpay });
      setErr(e2.dismissed ? null : e2);
      setBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!method) return;
    setBusy(true); setErr(null);
    try {
      const res = await api('/orders', { method: 'POST', body: { ...f, paymentMethod: method, giftWrap, items: cart } });
      if (res.razorpay) return collect(res);
      finish(res.order);
    } catch (e2) { setErr(e2); setBusy(false); }
  };

  const retry = () => { setBusy(true); setErr(null); collect(pending); };

  return (
    <>
      <PageHeader eyebrow="Checkout" lines={['ALMOST', 'YOURS.']}>
        {!user && <>Have an account? <Link to="/auth?next=/checkout" className="text-primary hover:underline">Sign in</Link> to earn reward points.</>}
      </PageHeader>
      <form onSubmit={submit} className="container-x grid gap-10 py-10 lg:grid-cols-[1fr_380px]">
        <fieldset disabled={!!pending} className="min-w-0 space-y-10 disabled:opacity-60">
          <section>
            <p className="eyebrow mb-5">Contact</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" className="sm:col-span-2"><input className="field" value={f.customerName} onChange={set('customerName')} required autoComplete="name" /></Field>
              <Field label="Email"><input type="email" className="field" value={f.email} onChange={set('email')} required autoComplete="email" /></Field>
              <Field label="Phone / WhatsApp"><input type="tel" className="field" value={f.phone} onChange={set('phone')} required pattern="[0-9+ ]{10,15}" autoComplete="tel" /></Field>
            </div>
          </section>
          <section>
            <p className="eyebrow mb-5">Delivery address</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Address line 1" className="sm:col-span-2"><input className="field" value={f.line1} onChange={set('line1')} required autoComplete="address-line1" /></Field>
              <Field label="Address line 2 (optional)" className="sm:col-span-2"><input className="field" value={f.line2} onChange={set('line2')} autoComplete="address-line2" /></Field>
              <Field label="City"><input className="field" value={f.city} onChange={set('city')} required autoComplete="address-level2" /></Field>
              <Field label="State">
                <select className="field" value={f.state} onChange={set('state')}>{STATES.map((s) => <option key={s}>{s}</option>)}</select>
              </Field>
              <Field label="PIN code"><input className="field" value={f.pincode} onChange={set('pincode')} required pattern="\d{6}" inputMode="numeric" maxLength={6} autoComplete="postal-code" /></Field>
              <Field label="Order notes (optional)"><input className="field" value={f.notes} onChange={set('notes')} /></Field>
            </div>
            <label className="mt-5 flex items-center gap-3 text-sm">
              <input type="checkbox" checked={giftWrap} onChange={(e) => setGiftWrap(e.target.checked)} className="h-4 w-4 accent-gold" />
              Add signature gift wrap (₹99)
            </label>
          </section>
          <section>
            <p className="eyebrow mb-5">Payment</p>
            {payLoading ? <Spinner label="Loading payment options…" /> : !methods.length ? (
              <ErrorNote error={{ message: 'Checkout is paused right now. Please message us on WhatsApp to order.' }} />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {methods.map(({ k, label, desc, icon: Icon, badge }) => (
                  <button type="button" key={k} onClick={() => setF({ ...f, paymentMethod: k })} aria-pressed={method === k}
                    className={cx('relative flex gap-3 rounded-lg border-2 bg-card p-4 text-left transition-all', method === k ? 'border-primary shadow-[var(--shadow-card)]' : 'border-border hover:border-primary/40')}>
                    <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', method === k ? 'bg-navy text-gold' : 'bg-muted text-primary')}><Icon className="h-5 w-5" /></span>
                    <span>
                      <span className="flex items-center gap-2 text-sm font-semibold">{label}{badge && <span className="rounded-full bg-gold px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-navy">{badge}</span>}</span>
                      <span className="text-xs text-muted-foreground">{desc}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {method === 'razorpay' && (
              <p className="mt-4 flex items-start gap-2 rounded-lg bg-muted p-4 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                You'll pay in a secure Razorpay window after placing the order. We never see or store your card details.
              </p>
            )}
            {method === 'upi' && quote && (
              <div className="mt-4 rounded-lg border border-primary/25 bg-accent/60 p-5 text-sm">
                <p>Pay <span className="font-semibold text-primary">{formatPrice(quote.total)}</span> to UPI ID <span className="font-semibold text-primary">{upiId}</span>, then enter the transaction reference (UTR) below.</p>
                <a href={`upi://pay?pa=${upiId}&pn=${encodeURIComponent(BRAND.name)}&am=${quote.total}&cu=INR`} className="mt-3 inline-block text-xs font-semibold text-primary underline sm:hidden">Open UPI app</a>
                <Field label="UPI transaction reference" className="mt-4"><input className="field" value={f.paymentRef} onChange={set('paymentRef')} required /></Field>
              </div>
            )}
          </section>
        </fieldset>
        <div className="space-y-4 lg:sticky lg:top-28 lg:self-start">
          {loading && !quote ? <Spinner /> : (
            <Summary quote={quote}>
              <ul className="mt-6 space-y-3 border-t border-border pt-5">
                {lines.map(({ product: p, qty }) => (
                  <li key={p.id} className="flex items-center gap-3 text-sm">
                    <img src={p.image} alt="" className="h-12 w-12 bg-ivory object-contain p-1" />
                    <span className="flex-1 leading-tight">{p.name} <span className="text-muted-foreground">× {qty}</span></span>
                    <span>{formatPrice(p.price * qty)}</span>
                  </li>
                ))}
              </ul>
              {quote?.problems?.length > 0 && <p className="mt-4 text-xs text-destructive">{quote.problems[0].message}</p>}
              <ErrorNote error={err} className="mt-4" />
              {pending ? (
                <div className="mt-6 space-y-3">
                  <p className="rounded-lg border border-gold-deep/40 bg-gold/15 p-3 text-xs leading-relaxed">
                    Payment not completed. Order <span className="font-semibold">{pending.order.orderNumber}</span> is reserved for 30 minutes — complete the payment to confirm it.
                  </p>
                  <Button type="button" className="w-full" onClick={retry} disabled={busy}><Lock /> {busy ? 'Opening Razorpay…' : `Pay ${formatPrice(pending.order.total)} now`}</Button>
                </div>
              ) : (
                <Button className="mt-6 w-full" disabled={busy || !method || !!quote?.problems?.length}>
                  {busy ? (method === 'razorpay' ? 'Opening secure payment…' : 'Placing order…') : method === 'razorpay' ? <><Lock /> Pay securely · {formatPrice(quote?.total)}</> : `Place order · ${formatPrice(quote?.total)}`}
                </Button>
              )}
            </Summary>
          )}
        </div>
      </form>
    </>
  );
}
