import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Package, ShoppingCart, Users, Handshake, Image, FileText, CreditCard, Menu, X, ExternalLink, LogOut,
  IndianRupee, PackageCheck, Clock, AlertTriangle, Plus, ArrowRight, Store, Zap, TrendingUp, ShieldCheck,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useApi, useTitle } from '../../lib/hooks';
import { formatDate, formatPrice, PAYMENT_LABELS } from '../../lib/format';
import { Button, ErrorNote, Spinner, cx } from '../../components/ui';
import { Logo, Toasts } from '../../components/Layout';
import AdminProducts from './AdminProducts';
import AdminOrders from './AdminOrders';
import AdminPayments from './AdminPayments';
import AdminSecurity from './AdminSecurity';
import { AdminCustomers, AdminPartners, AdminCommunity, AdminContent } from './AdminMisc';
import { Card, PageTitle, StatCard, StatusBadge } from './kit';

const NAV = [
  { group: 'Overview', items: [{ to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true }] },
  { group: 'Sales', items: [
    { to: '/admin/orders', label: 'Orders', icon: ShoppingCart, badge: (s) => s.pendingOrders },
    { to: '/admin/payments', label: 'Payments', icon: CreditCard, badge: (s) => (!s.razorpayReady ? 'Set up' : null) },
    { to: '/admin/customers', label: 'Customers', icon: Users },
  ] },
  { group: 'Catalogue', items: [{ to: '/admin/products', label: 'Products', icon: Package, badge: (s) => s.lowStock?.length }] },
  { group: 'Engagement', items: [
    { to: '/admin/partners', label: 'Partner requests', icon: Handshake, badge: (s) => s.newPartners },
    { to: '/admin/community', label: 'Style Board', icon: Image },
    { to: '/admin/content', label: 'Drops & Policies', icon: FileText },
  ] },
  { group: 'System', items: [{ to: '/admin/security', label: 'Security log', icon: ShieldCheck }] },
];

function Sidebar({ open, onClose, stats, user, onLogout }) {
  return (
    <>
      <div className={cx('fixed inset-0 z-40 bg-black/50 transition-opacity lg:hidden', open ? 'opacity-100' : 'pointer-events-none opacity-0')} onClick={onClose} />
      <aside className={cx('on-navy fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-deep transition-transform duration-300 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <Logo size="sm" subtitle="Admin panel" />
          <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-md hover:bg-accent lg:hidden" aria-label="Close menu"><X className="h-5 w-5" /></button>
        </div>
        <nav className="no-scrollbar flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {NAV.map(({ group, items }) => (
            <div key={group}>
              <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">{group}</p>
              <ul className="space-y-0.5">
                {items.map(({ to, label, icon: Icon, end, badge }) => {
                  const b = stats && badge ? badge(stats) : null;
                  return (
                    <li key={to}>
                      <NavLink to={to} end={end} className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors', isActive ? 'bg-gold text-navy' : 'text-foreground/85 hover:bg-accent hover:text-foreground')}>
                        {({ isActive }) => (
                          <>
                            <Icon className="h-[18px] w-[18px]" />
                            <span className="flex-1">{label}</span>
                            {!!b && <span className={cx('rounded-full px-2 py-0.5 text-[10px] font-bold', isActive ? 'bg-navy text-gold' : typeof b === 'string' ? 'bg-gold/20 text-gold' : 'bg-gold text-navy')}>{b}</span>}
                          </>
                        )}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="space-y-1 border-t border-border p-3">
          <Link to="/" className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-foreground/85 hover:bg-accent"><Store className="h-[18px] w-[18px]" /> View store <ExternalLink className="ml-auto h-3.5 w-3.5 opacity-60" /></Link>
          <div className="flex items-center gap-3 rounded-lg bg-accent/60 px-3 py-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gold text-sm font-bold text-navy">{user.name?.[0]?.toUpperCase() || 'A'}</span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-sm font-medium">{user.name}</span>
              <span className="block truncate text-[11px] text-muted-foreground">Administrator</span>
            </span>
            <button onClick={onLogout} className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-accent" aria-label="Sign out" title="Sign out"><LogOut className="h-4 w-4" /></button>
          </div>
        </div>
      </aside>
    </>
  );
}

export default function Admin() {
  useTitle('Admin');
  const { user, authReady, logout } = useStore();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const isAdmin = user?.role === 'admin';
  // Sidebar badges refresh whenever the admin moves between pages.
  const { data: stats } = useApi(isAdmin ? '/admin/stats' : null, null, [pathname]);
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);

  if (!authReady) return <Spinner />;
  if (!user) return <Navigate to="/auth?next=/admin" replace />;
  if (!isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted p-6">
        <div className="surface max-w-sm space-y-4 p-6 text-center">
          <ErrorNote error={{ message: 'Admin access required. Sign in with an administrator account.' }} />
          <Button to="/" variant="navy">Back to store</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted lg:grid lg:grid-cols-[16rem_1fr]">
      <Sidebar open={open} onClose={() => setOpen(false)} stats={stats} user={user} onLogout={logout} />
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-card/90 px-4 backdrop-blur lg:hidden">
          <button onClick={() => setOpen(true)} className="flex h-9 w-9 items-center justify-center rounded-md hover:bg-accent" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <span className="font-serif text-base font-bold">Admin</span>
        </header>
        <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
          <Routes>
            <Route index element={<Dashboard user={user} />} />
            <Route path="products" element={<AdminProducts />} />
            <Route path="orders" element={<AdminOrders />} />
            <Route path="payments" element={<AdminPayments />} />
            <Route path="customers" element={<AdminCustomers />} />
            <Route path="partners" element={<AdminPartners />} />
            <Route path="community" element={<AdminCommunity />} />
            <Route path="content" element={<AdminContent />} />
            <Route path="security" element={<AdminSecurity />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Routes>
        </main>
      </div>
      <Toasts />
    </div>
  );
}

/* ---------------- Dashboard ---------------- */

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

/** Last 14 days, with zero for days that had no orders. */
function fillDays(daily) {
  const map = Object.fromEntries(daily.map((d) => [d.day, d]));
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (13 - i));
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { key, date: d, revenue: Number(map[key]?.revenue || 0), orders: Number(map[key]?.orders || 0) };
  });
}

function RevenueChart({ daily }) {
  const days = fillDays(daily);
  const max = Math.max(1, ...days.map((d) => d.revenue));
  const total = days.reduce((s, d) => s + d.revenue, 0);
  const orders = days.reduce((s, d) => s + d.orders, 0);
  return (
    <Card title="Revenue · last 14 days" action={<span className="text-xs text-muted-foreground">{orders} orders</span>}>
      <p className="font-serif text-3xl font-bold">{formatPrice(total)}</p>
      <div className="mt-6 flex h-44 items-end gap-1.5 sm:gap-2">
        {days.map((d, i) => (
          <div key={d.key} className="group relative flex h-full flex-1 flex-col justify-end">
            <div className={cx('w-full rounded-t-md transition-colors', d.revenue ? 'bg-navy group-hover:bg-gold' : 'bg-border')} style={{ height: `${Math.max(3, (d.revenue / max) * 100)}%` }} />
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-navy px-2 py-1 text-[11px] text-white shadow-lg group-hover:block">
              {d.date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}: {formatPrice(d.revenue)} · {d.orders} order{d.orders === 1 ? '' : 's'}
            </span>
            <span className={cx('mt-1.5 text-center text-[10px] text-muted-foreground', i % 2 && 'invisible sm:visible')}>{d.date.getDate()}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function PaymentMix({ payments, unpaid }) {
  const order = ['razorpay', 'cod', 'upi'];
  const rows = order.map((m) => payments.find((p) => p.method === m) || { method: m, orders: 0, amount: 0, paid: 0 });
  const total = Math.max(1, rows.reduce((s, r) => s + r.amount, 0));
  const colors = { razorpay: 'bg-navy', cod: 'bg-gold', upi: 'bg-primary/60' };
  return (
    <Card title="Payments" action={<Link to="/admin/payments" className="text-xs font-medium text-primary hover:underline">Settings</Link>}>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
        {rows.map((r) => <div key={r.method} className={colors[r.method]} style={{ width: `${(r.amount / total) * 100}%` }} />)}
      </div>
      <ul className="mt-5 space-y-4">
        {rows.map((r) => (
          <li key={r.method} className="flex items-start justify-between gap-3 text-sm">
            <span className="flex items-center gap-2.5"><span className={cx('h-2.5 w-2.5 rounded-full', colors[r.method])} />
              <span><span className="block font-medium">{PAYMENT_LABELS[r.method]}</span><span className="text-xs text-muted-foreground">{r.orders} order{r.orders === 1 ? '' : 's'} · {formatPrice(r.paid)} received</span></span>
            </span>
            <span className="font-semibold">{formatPrice(r.amount)}</span>
          </li>
        ))}
      </ul>
      {unpaid.count > 0 && (
        <Link to="/admin/orders?payment=pending" className="mt-5 flex items-center justify-between rounded-lg bg-gold/15 px-3 py-2.5 text-xs font-medium hover:bg-gold/25">
          <span><Clock className="mr-1.5 inline h-3.5 w-3.5" />{unpaid.count} unpaid · {formatPrice(unpaid.amount)} to collect</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      )}
    </Card>
  );
}

function Dashboard({ user }) {
  const { data, loading, error } = useApi('/admin/stats');
  if (loading) return <Spinner />;
  if (error) return <ErrorNote error={error} />;
  const firstName = user.name?.split(' ')[0] || 'there';

  return (
    <>
      <PageTitle
        title={`${greeting()}, ${firstName}`}
        subtitle={`Here's how your store is doing · ${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}`}
        actions={<>
          <Button to="/admin/orders" variant="outline" size="sm"><ShoppingCart /> Orders</Button>
          <Button to="/admin/products?new=1" size="sm"><Plus /> Add product</Button>
        </>}
      />

      {!data.razorpayReady && (
        <div className="on-navy flex flex-col gap-4 rounded-xl bg-deep p-5 sm:flex-row sm:items-center">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gold text-navy"><Zap className="h-5 w-5" /></span>
          <div className="flex-1">
            <p className="font-semibold">Accept online payments with Razorpay</p>
            <p className="text-sm text-muted-foreground">Let customers pay by card, UPI, net banking and wallets at checkout. Setup takes about 2 minutes.</p>
          </div>
          <Button to="/admin/payments" size="sm">Set up Razorpay <ArrowRight /></Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Total revenue" value={formatPrice(data.revenue)} hint={`${formatPrice(data.today.revenue)} today`} icon={IndianRupee} tone="navy" />
        <StatCard label="Orders" value={data.orders} hint={`${data.today.orders} today`} icon={TrendingUp} tone="blue" to="/admin/orders" />
        <StatCard label="Orders to fulfil" value={data.pendingOrders} hint="New and confirmed — ready to pack" icon={PackageCheck} tone="yellow" to="/admin/orders?status=placed" />
        <StatCard label="Awaiting payment" value={data.unpaid.count} hint={`${formatPrice(data.unpaid.amount)} to collect`} icon={Clock} tone="yellow" to="/admin/orders?payment=pending" />
        <StatCard label="Customers" value={data.customers} hint={data.newPartners ? `${data.newPartners} new partner request(s)` : 'Registered accounts'} icon={Users} tone="blue" to="/admin/customers" />
        <StatCard label="Stock alerts" value={data.lowStock.length} hint={`${data.products} products in catalogue`} icon={AlertTriangle} tone={data.lowStock.length ? 'red' : 'green'} to="/admin/products" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[2fr_1fr]">
        <RevenueChart daily={data.daily} />
        <PaymentMix payments={data.payments} unpaid={data.unpaid} />
      </div>

      <Card title="Recent orders" action={<Link to="/admin/orders" className="text-xs font-medium text-primary hover:underline">View all</Link>} bodyClassName="p-0">
        {!data.recentOrders.length ? <p className="p-5 text-sm text-muted-foreground">No orders yet. They'll appear here as soon as customers check out.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-muted/70 text-left text-xs text-muted-foreground">
                <tr><th className="px-5 py-2.5 font-medium">Order</th><th className="px-5 py-2.5 font-medium">Customer</th><th className="px-5 py-2.5 font-medium">Payment</th><th className="px-5 py-2.5 font-medium">Status</th><th className="px-5 py-2.5 text-right font-medium">Total</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.recentOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-muted/50">
                    <td className="px-5 py-3"><Link to={`/admin/orders?q=${o.orderNumber}`} className="font-semibold text-primary hover:underline">{o.orderNumber}</Link><span className="block text-xs text-muted-foreground">{formatDate(o.createdAt)}</span></td>
                    <td className="px-5 py-3">{o.customerName}</td>
                    <td className="px-5 py-3"><span className="block text-xs text-muted-foreground">{PAYMENT_LABELS[o.paymentMethod]}</span><StatusBadge status={o.paymentStatus} /></td>
                    <td className="px-5 py-3"><StatusBadge status={o.status} /></td>
                    <td className="px-5 py-3 text-right font-semibold">{formatPrice(o.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Top sellers">
          {!data.topProducts.length ? <p className="text-sm text-muted-foreground">No sales yet.</p> : (
            <ol className="space-y-3 text-sm">
              {data.topProducts.map((t, i) => (
                <li key={t.name} className="flex items-center gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{t.brand} {t.name}</span>
                  <span className="text-xs text-muted-foreground">{t.sold} sold</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <Card title="Stock alerts" action={<Link to="/admin/products" className="text-xs font-medium text-primary hover:underline">Manage</Link>}>
          {!data.lowStock.length ? <p className="text-sm text-muted-foreground">All stock levels are healthy.</p> : (
            <ul className="space-y-3 text-sm">
              {data.lowStock.slice(0, 6).map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate">{p.brand} {p.name}</span>
                  <StatusBadge status={p.stockStatus === 'out_of_stock' ? 'cancelled' : 'pending'} label={p.stockStatus === 'out_of_stock' ? 'Out of stock' : `${p.stock} left`} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Quick actions">
          <div className="grid gap-2">
            {[
              ['/admin/products?new=1', Plus, 'Add a new product'],
              ['/admin/orders?status=placed', PackageCheck, 'Process new orders'],
              ['/admin/payments', CreditCard, 'Payment settings'],
              ['/admin/content', FileText, 'Schedule a watch drop'],
            ].map(([to, Icon, label]) => (
              <Link key={to} to={to} className="group flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-sm font-medium transition-colors hover:border-primary/40 hover:bg-accent/60">
                <Icon className="h-4 w-4 text-primary" /> {label}
                <ArrowRight className="ml-auto h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100" />
              </Link>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}
