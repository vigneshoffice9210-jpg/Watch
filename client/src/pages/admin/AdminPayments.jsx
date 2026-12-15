import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, CircleAlert, CreditCard, ExternalLink, Eye, EyeOff, Banknote, Smartphone, PlugZap, Save, IndianRupee, RotateCcw, Clock } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useStore } from '../../context/StoreContext';
import { api } from '../../lib/api';
import { formatDate, formatPrice } from '../../lib/format';
import { Button, ErrorNote, Field, Spinner, cx } from '../../components/ui';
import { Card, CopyField, PageTitle, StatCard, StatusBadge, Toggle } from './kit';
import PaymentReports from './PaymentReports';

function SecretInput({ value, onChange, placeholder }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input type={show ? 'text' : 'password'} className="field pr-10 font-mono" value={value} onChange={onChange} placeholder={placeholder} autoComplete="new-password" spellCheck={false} />
      <button type="button" onClick={() => setShow(!show)} className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground" aria-label={show ? 'Hide' : 'Show'}>
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

function ModeBadge({ mode }) {
  if (!mode) return null;
  return <span className={cx('rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', mode === 'live' ? 'bg-success/10 text-success' : 'bg-gold/25 text-[#7a5800]')}>{mode} mode</span>;
}

export default function AdminPayments() {
  const { toast } = useStore();
  const settings = useApi('/admin/settings/payments');
  const txns = useApi('/admin/payments');
  const [f, setF] = useState(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState(null);
  const [err, setErr] = useState(null);

  // Copy server settings into the editable form (secrets start empty: empty means "keep saved").
  useEffect(() => {
    const s = settings.data;
    if (s) setF({ cod: s.cod.enabled, upiEnabled: s.upi.enabled, upiId: s.upi.id, rzpEnabled: s.razorpay.enabled, keyId: s.razorpay.keyId, keySecret: '', webhookSecret: '' });
  }, [settings.data]);

  if (settings.loading && !settings.data) return <Spinner />;
  if (settings.error) return <ErrorNote error={settings.error} />;
  if (!f) return <Spinner />;

  const s = settings.data;
  const rz = s.razorpay;
  const set = (k) => (e) => { setF({ ...f, [k]: e?.target ? e.target.value : e }); setTest(null); };
  const mode = f.keyId.startsWith('rzp_live_') ? 'live' : f.keyId.startsWith('rzp_test_') ? 'test' : null;
  const webhookUrl = `${window.location.origin}/api/razorpay/webhook`;
  const dirty = f.cod !== s.cod.enabled || f.upiEnabled !== s.upi.enabled || f.upiId !== s.upi.id || f.rzpEnabled !== rz.enabled || f.keyId !== rz.keyId || !!f.keySecret || !!f.webhookSecret;

  const save = async () => {
    setSaving(true); setErr(null);
    try {
      await api('/admin/settings/payments', {
        method: 'PUT',
        body: {
          cod: { enabled: f.cod },
          upi: { enabled: f.upiEnabled, id: f.upiId },
          razorpay: { enabled: f.rzpEnabled, keyId: f.keyId, keySecret: f.keySecret || undefined, webhookSecret: f.webhookSecret || undefined },
        },
      });
      toast('Payment settings saved');
      settings.reload();
    } catch (e) { setErr(e); } finally { setSaving(false); }
  };

  const runTest = async () => {
    setTesting(true); setTest(null);
    try {
      const r = await api('/admin/settings/payments/test', { method: 'POST', body: { keyId: f.keyId, keySecret: f.keySecret || undefined } });
      setTest({ ok: true, message: r.message });
    } catch (e) { setTest({ ok: false, message: e.message }); } finally { setTesting(false); }
  };

  const status = rz.ready
    ? { icon: CheckCircle2, cls: 'text-success', text: 'Connected — customers can pay online at checkout.' }
    : rz.keyId && rz.hasKeySecret
      ? { icon: CircleAlert, cls: 'text-[#7a5800]', text: 'Keys saved, but online payments are turned off.' }
      : { icon: CircleAlert, cls: 'text-muted-foreground', text: 'Not connected yet. Follow the steps below.' };

  return (
    <>
      <PageTitle
        title="Payments"
        subtitle="Choose how customers pay, connect Razorpay and track online payments."
        actions={<Button onClick={save} disabled={saving || !dirty} variant="navy" size="sm"><Save /> {saving ? 'Saving…' : 'Save changes'}</Button>}
      />
      <ErrorNote error={err} />

      {txns.data && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard label="Collected online" value={formatPrice(txns.data.summary.collected)} hint={`${txns.data.summary.paidCount} paid order(s)`} icon={IndianRupee} tone="green" />
          <StatCard label="Waiting for payment" value={txns.data.summary.pendingCount} hint="Online orders not paid yet" icon={Clock} tone="yellow" />
          <StatCard label="Refunded" value={formatPrice(txns.data.summary.refunded)} hint="Through Razorpay" icon={RotateCcw} tone="blue" />
        </div>
      )}

      <PaymentReports />

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        {/* Razorpay */}
        <Card
          title={<span className="flex items-center gap-2"><CreditCard className="h-4 w-4 text-primary" /> Razorpay — online payments</span>}
          action={<ModeBadge mode={rz.ready ? rz.mode : null} />}
        >
          <div className="space-y-6">
            <p className={cx('flex items-center gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm font-medium', status.cls)}><status.icon className="h-4 w-4 shrink-0" /> {status.text}</p>

            <Toggle checked={f.rzpEnabled} onChange={set('rzpEnabled')} label="Accept online payments" description="Shows “Pay online” at checkout: cards, UPI, net banking and wallets." />

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Key ID">
                <input className="field font-mono" value={f.keyId} onChange={set('keyId')} placeholder="rzp_test_xxxxxxxxxxxx" spellCheck={false} />
              </Field>
              <Field label={rz.hasKeySecret ? `Key Secret (saved ${rz.keySecretHint})` : 'Key Secret'}>
                <SecretInput value={f.keySecret} onChange={set('keySecret')} placeholder={rz.hasKeySecret ? 'Leave empty to keep the saved secret' : 'Paste your key secret'} />
              </Field>
            </div>
            {mode === 'test' && <p className="-mt-3 text-xs text-[#7a5800]">Test keys: payments are simulated and no money moves. Switch to live keys when you're ready to sell.</p>}
            {mode === 'live' && <p className="-mt-3 text-xs text-success">Live keys: real payments will be collected.</p>}

            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" size="sm" onClick={runTest} disabled={testing || !f.keyId}><PlugZap /> {testing ? 'Testing…' : 'Test connection'}</Button>
              {test && <span className={cx('flex items-center gap-1.5 text-sm font-medium', test.ok ? 'text-success' : 'text-destructive')}>{test.ok ? <CheckCircle2 className="h-4 w-4" /> : <CircleAlert className="h-4 w-4" />}{test.message}</span>}
            </div>

            <details className="group rounded-lg border border-border">
              <summary className="cursor-pointer select-none px-4 py-3 text-sm font-medium">Webhook (recommended) {rz.hasWebhookSecret && <span className="ml-2 text-xs text-success">· configured</span>}</summary>
              <div className="space-y-4 border-t border-border px-4 py-4 text-sm">
                <p className="text-muted-foreground">A webhook lets Razorpay confirm payments even if the customer closes the browser right after paying.</p>
                <Field label="Webhook URL — paste this in Razorpay"><CopyField value={webhookUrl} /></Field>
                <p className="text-xs text-muted-foreground">Select the events <b>payment.captured</b> and <b>order.paid</b>. Your site must be online at a public address (not localhost) for Razorpay to reach it.</p>
                <Field label={rz.hasWebhookSecret ? 'Webhook secret (saved — leave empty to keep)' : 'Webhook secret'}>
                  <SecretInput value={f.webhookSecret} onChange={set('webhookSecret')} placeholder="The secret you typed when creating the webhook" />
                </Field>
              </div>
            </details>
          </div>
        </Card>

        <div className="space-y-6">
          <Card title="Set up Razorpay in 4 steps">
            <ol className="space-y-4 text-sm">
              {[
                <>Sign in or create an account at <a href="https://dashboard.razorpay.com/signup" target="_blank" rel="noreferrer" className="font-semibold text-primary hover:underline">dashboard.razorpay.com <ExternalLink className="inline h-3 w-3" /></a>.</>,
                <>Go to <b>Account &amp; Settings → API Keys</b> and click <b>Generate Key</b>. Start with <b>Test mode</b> to try it safely.</>,
                <>Copy the <b>Key ID</b> and <b>Key Secret</b> into the form, then click <b>Test connection</b>.</>,
                <>Turn on <b>Accept online payments</b> and click <b>Save changes</b>. Place a test order to see it work.</>,
              ].map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-bold text-gold">{i + 1}</span>
                  <span className="leading-relaxed">{step}</span>
                </li>
              ))}
            </ol>
            <p className="mt-5 rounded-lg bg-muted p-3 text-xs text-muted-foreground">Test card: <b>4111 1111 1111 1111</b>, any future expiry, any CVV. Live payments need your Razorpay account to be activated (KYC).</p>
          </Card>

          <Card title="Other payment methods">
            <div className="space-y-5">
              <div className="flex gap-3">
                <Banknote className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                <div className="flex-1"><Toggle checked={f.cod} onChange={set('cod')} label="Cash on delivery" description="Customer pays the courier. Mark the order paid when cash is received." /></div>
              </div>
              <div className="flex gap-3">
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                <div className="flex-1 space-y-3">
                  <Toggle checked={f.upiEnabled} onChange={set('upiEnabled')} label="UPI (manual)" description="Customer pays your UPI ID and types the reference. You check it and mark the order paid." />
                  {f.upiEnabled && <Field label="Your UPI ID"><input className="field" value={f.upiId} onChange={set('upiId')} placeholder="yourshop@okicici" /></Field>}
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      <Card title="Online payments" action={<Link to="/admin/orders?payment=pending" className="text-xs font-medium text-primary hover:underline">Unpaid orders</Link>} bodyClassName="p-0">
        {txns.loading && !txns.data ? <Spinner /> : txns.error ? <div className="p-5"><ErrorNote error={txns.error} /></div> : !txns.data.payments.length ? (
          <p className="p-5 text-sm text-muted-foreground">No online payments yet. Once Razorpay is on, every online order shows up here.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-muted/70 text-left text-xs text-muted-foreground">
                <tr><th className="px-5 py-2.5 font-medium">Order</th><th className="px-5 py-2.5 font-medium">Customer</th><th className="px-5 py-2.5 font-medium">Razorpay payment</th><th className="px-5 py-2.5 font-medium">Payment</th><th className="px-5 py-2.5 text-right font-medium">Amount</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {txns.data.payments.map((p) => (
                  <tr key={p.id} className="hover:bg-muted/50">
                    <td className="px-5 py-3"><Link to={`/admin/orders?q=${p.orderNumber}`} className="font-semibold text-primary hover:underline">{p.orderNumber}</Link><span className="block text-xs text-muted-foreground">{formatDate(p.createdAt)}</span></td>
                    <td className="px-5 py-3">{p.customerName}<span className="block text-xs text-muted-foreground">{p.email}</span></td>
                    <td className="px-5 py-3 font-mono text-xs">
                      {p.razorpayPaymentId
                        ? <a href={`https://dashboard.razorpay.com/app/payments/${p.razorpayPaymentId}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">{p.razorpayPaymentId} <ExternalLink className="h-3 w-3" /></a>
                        : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-5 py-3"><StatusBadge status={p.status === 'cancelled' && p.paymentStatus === 'pending' ? 'cancelled' : p.paymentStatus} label={p.status === 'cancelled' && p.paymentStatus === 'pending' ? 'Abandoned' : undefined} /></td>
                    <td className="px-5 py-3 text-right font-semibold">{formatPrice(p.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
