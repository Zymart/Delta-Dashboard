import { useCallback, useEffect, useState } from 'react';
import {
  KeyRound,
  Lock,
  Smartphone,
  Copy,
  Check,
  Eye,
  EyeOff,
  LogOut,
  Download,
  Webhook,
  ShieldAlert,
  Crown,
  Bell,
  ShoppingBag,
  ReceiptText,
  Package,
  Sliders,
  Timer,
  LogIn,
} from 'lucide-react';
import AdminPanel from './components/AdminPanel.jsx';
import OwnerProductsPanel from './components/OwnerProductsPanel.jsx';
import ProductsView from './components/ProductsView.jsx';
import OrdersPanel from './components/OrdersPanel.jsx';
import NotificationsPanel from './components/NotificationsPanel.jsx';
import AuthPanel from './components/AuthPanel.jsx';
import SplashScreen from './components/SplashScreen.jsx';
import { formatCountdown, formatDurationLabel } from './lib/timeUtils.js';

function parseRoute(pathname) {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/orders') return { tab: 'orders', ownerSection: 'products' };
  if (clean === '/keys' || clean === '/license') return { tab: 'keys', ownerSection: 'products' };
  if (clean === '/notifications') return { tab: 'notifications', ownerSection: 'products' };
  if (clean === '/admin/configure') return { tab: 'admin', ownerSection: 'configure' };
  if (clean === '/admin' || clean === '/admin/products') return { tab: 'admin', ownerSection: 'products' };
  if (clean === '/login') return { tab: 'auth_login', ownerSection: 'products' };
  if (clean === '/register') return { tab: 'auth_register', ownerSection: 'products' };
  if (clean === '/forgot-password') return { tab: 'auth_forgot', ownerSection: 'products' };
  if (clean === '/reset-password') return { tab: 'auth_reset', ownerSection: 'products' };
  return { tab: 'products', ownerSection: 'products' };
}

export default function App() {
  const initialRoute = parseRoute(window.location.pathname);

  const [state, setState] = useState(null);
  const [products, setProducts] = useState([]);
  const [stockFeed, setStockFeed] = useState([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [showSplash, setShowSplash] = useState(true);
  const [tab, setTab] = useState(initialRoute.tab);
  const [ownerSection, setOwnerSection] = useState(initialRoute.ownerSection);
  const [resetToken, setResetToken] = useState(
    () => new URLSearchParams(window.location.search).get('token') || ''
  );

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [hiddenKeys, setHiddenKeys] = useState({});
  const [copiedKey, setCopiedKey] = useState('');
  const [webhookInput, setWebhookInput] = useState('');
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [redeemInput, setRedeemInput] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [bannerMsg, setBannerMsg] = useState('');
  const [bannerErr, setBannerErr] = useState('');

  const navigate = useCallback((path, replace = false) => {
    const targetUrl = new URL(path, window.location.origin);
    const next = parseRoute(targetUrl.pathname);
    setTab(next.tab);
    setOwnerSection(next.ownerSection);
    if (next.tab === 'auth_reset') {
      setResetToken(targetUrl.searchParams.get('token') || '');
    }
    if (replace) {
      window.history.replaceState({}, '', targetUrl.pathname + targetUrl.search);
    } else if (window.location.pathname + window.location.search !== targetUrl.pathname + targetUrl.search) {
      window.history.pushState({}, '', targetUrl.pathname + targetUrl.search);
    }
  }, []);

  const fetchProducts = useCallback(async (silent = false) => {
    if (!silent) setProductsLoading(true);
    try {
      const res = await fetch('/api/products', { credentials: 'include' });
      const data = await res.json();
      if (res.ok) {
        if (Array.isArray(data.products)) setProducts(data.products);
        if (Array.isArray(data.stockFeed)) setStockFeed(data.stockFeed);
      }
    } catch {
      // keep existing
    } finally {
      if (!silent) setProductsLoading(false);
    }
  }, []);

  const fetchOrders = useCallback(async (silent = false) => {
    if (!silent) setOrdersLoading(true);
    try {
      const res = await fetch('/api/orders', { credentials: 'include' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.orders)) {
        setOrders(data.orders);
      }
    } catch {
      // keep existing
    } finally {
      if (!silent) setOrdersLoading(false);
    }
  }, []);

  const fetchSession = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetch('/api/me', { credentials: 'include' });
        const data = await res.json();
        setState(data);
        if (!silent) {
          setWebhookInput(data.user?.webhookUrl || data.license?.webhookUrl || '');
        }
        if (data.authenticated && (data.onboardingComplete || data.isOwner)) {
          fetchOrders(silent);
        } else if (!data.authenticated) {
          setOrders([]);
        }
      } catch {
        if (!silent) setBannerErr('Unable to reach ReLife License API.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [fetchOrders]
  );

  // Initial load + popstate listener + 1s live timer tick
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authErr = params.get('auth_error');
    if (authErr) {
      const niceErr =
        authErr === 'register_first'
          ? 'No account is linked to that Discord yet. Please create an account with your Gmail first.'
          : authErr === 'discord_already_linked_to_another_account' || authErr === 'discord_already_linked'
            ? 'That Discord account is already linked to another ReLife account.'
            : 'Discord sign-in could not be completed. Please try again.';
      setBannerErr(niceErr);
      window.history.replaceState({}, '', window.location.pathname || '/products');
    }
    fetchSession(false);
    fetchProducts(false);

    const onPop = () => {
      const next = parseRoute(window.location.pathname);
      setTab(next.tab);
      setOwnerSection(next.ownerSection);
      if (next.tab === 'auth_reset') {
        setResetToken(new URLSearchParams(window.location.search).get('token') || '');
      }
    };
    window.addEventListener('popstate', onPop);

    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      window.removeEventListener('popstate', onPop);
      clearInterval(tick);
    };
  }, [fetchProducts, fetchSession]);

  // Auto-refresh every 20s + on window focus/visibility so new stock, order approvals, and 2FA codes appear live!
  useEffect(() => {
    const refreshSilent = () => {
      fetchProducts(true);
      fetchSession(true);
    };
    const interval = setInterval(refreshSilent, 20_000);
    const onFocus = () => refreshSilent();
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshSilent();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [fetchProducts, fetchSession]);

  function copyKeyCode(code) {
    if (!code) return;
    navigator.clipboard.writeText(code);
    setCopiedKey(code);
    setTimeout(() => setCopiedKey(''), 1800);
  }

  async function redeemKey(e) {
    e.preventDefault();
    const cleaned = redeemInput.trim().toUpperCase();
    if (!cleaned) return;
    setRedeeming(true);
    setBannerErr('');
    setBannerMsg('');
    try {
      const res = await fetch('/api/me', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'redeemKey', key: cleaned }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not redeem key.');
      setState(data);
      setRedeemInput('');
      setBannerMsg(
        `Redeemed ${data.redeemedKey || cleaned}! It is now dedicated to your account — sign into the ReLife app to pick and activate it.`
      );
    } catch (err) {
      setBannerErr(err.message);
    } finally {
      setRedeeming(false);
    }
  }

  async function saveWebhook(e) {
    e.preventDefault();
    setSavingWebhook(true);
    setBannerErr('');
    setBannerMsg('');
    try {
      const res = await fetch('/api/me', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ webhookUrl: webhookInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save webhook');
      setState(data);
      setBannerMsg('Discord Webhook URL saved to your account & license keys.');
    } catch (err) {
      setBannerErr(err.message);
    } finally {
      setSavingWebhook(false);
    }
  }

  async function logout() {
    await fetch('/api/auth-logout', { method: 'POST', credentials: 'include' });
    setOrders([]);
    navigate('/products');
    fetchSession(false);
  }

  if (showSplash) {
    return <SplashScreen dataReady={!loading && !productsLoading} onDone={() => setShowSplash(false)} />;
  }

  const authenticated = Boolean(state?.authenticated);
  const emailVerified = Boolean(state?.emailVerified);
  const discordConnected = Boolean(state?.discordConnected);
  const isOwner = Boolean(state?.isOwner);
  const onboardingComplete = isOwner || (authenticated && emailVerified && discordConnected);
  const keys = Array.isArray(state?.keys) ? state.keys : state?.license ? [state.license] : [];
  const notifications = Array.isArray(state?.notifications) ? state.notifications : [];
  const user = state?.user;
  const config = state?.config || {};
  const appVersion = config.latestAppVersion || '';

  const unreadActionCount = onboardingComplete
    ? notifications.filter(
        (n) => (n.type === 'delta_key_needed' || n.type === 'app_login_code') && !n.resolved
      ).length
    : 0;
  const pendingOrdersCount = orders.filter((o) => o.status === 'pending').length;

  const avatarUrl =
    user?.avatar && user?.id
      ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
      : null;

  // Enforce mandatory Email Verification -> Connect Discord gate for logged-in incomplete accounts!
  const needsOnboardingGate = authenticated && !onboardingComplete && tab !== 'auth_reset';
  const onboardingMode = !emailVerified ? 'verify_email' : 'connect_discord';

  return (
    <div className="relife-canvas min-h-screen text-[#F8FAFC]">
      <header className="glass-header sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => navigate('/products')}
            className="flex cursor-pointer items-center gap-3 text-left"
          >
            <img
              src="/relife-logo.png"
              alt="ReLife"
              className="h-9 w-9 rounded-xl border border-white/15 bg-black object-cover"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-[0.12em] text-white">RELIFE</h1>
                {appVersion && (
                  <span className="whitespace-nowrap rounded-full border border-white/12 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#CBD5E1]">
                    v{appVersion}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#94A3B8]">Store &amp; Client Console</p>
            </div>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {!needsOnboardingGate && (
              <div className="flex flex-wrap gap-0.5 rounded-2xl border border-white/10 bg-[#0D101B] p-1">
                <NavTab active={tab === 'products'} onClick={() => navigate('/products')}>
                  <ShoppingBag className="h-3.5 w-3.5" />
                  Products
                </NavTab>

                {onboardingComplete && (
                  <>
                    <NavTab
                      active={tab === 'orders'}
                      onClick={() => {
                        navigate('/orders');
                        fetchOrders(false);
                      }}
                    >
                      <ReceiptText className="h-3.5 w-3.5" />
                      Orders
                      {pendingOrdersCount > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.2 font-mono text-[9.5px] font-bold ${
                            tab === 'orders'
                              ? 'bg-[#04060A] text-[#86EFAC]'
                              : 'bg-amber-500/25 text-amber-300'
                          }`}
                        >
                          {pendingOrdersCount}
                        </span>
                      )}
                    </NavTab>

                    <NavTab active={tab === 'keys'} onClick={() => navigate('/keys')}>
                      <KeyRound className="h-3.5 w-3.5" />
                      My Keys
                      {keys.length > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.2 font-mono text-[9.5px] font-bold ${
                            tab === 'keys'
                              ? 'bg-[#04060A] text-[#86EFAC]'
                              : 'bg-[#22C55E]/20 text-[#86EFAC]'
                          }`}
                        >
                          {keys.length}
                        </span>
                      )}
                    </NavTab>

                    <NavTab
                      active={tab === 'notifications'}
                      onClick={() => {
                        navigate('/notifications');
                        fetchSession(true);
                      }}
                    >
                      <Bell className="h-3.5 w-3.5" />
                      Notifications
                      {unreadActionCount > 0 && (
                        <span className="rounded-full bg-amber-400 px-1.5 font-mono text-[9.5px] font-bold text-[#04060A]">
                          {unreadActionCount}
                        </span>
                      )}
                    </NavTab>
                  </>
                )}

                {isOwner && (
                  <NavTab
                    active={tab === 'admin'}
                    onClick={() =>
                      navigate(ownerSection === 'configure' ? '/admin/configure' : '/admin/products')
                    }
                  >
                    <Crown className="h-3.5 w-3.5" />
                    Owner Admin
                  </NavTab>
                )}
              </div>
            )}

            {!authenticated ? (
              <div className="flex items-center gap-2">
                {config.clonerApkUrl && (
                  <a
                    href={config.clonerApkUrl}
                    className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-white transition hover:border-[#22C55E]/60"
                  >
                    <Download className="h-3.5 w-3.5 text-[#22C55E]" />
                    APK
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="cta-primary inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-xs"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Login / Register
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5">
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="" className="h-5 w-5 rounded-full object-cover" />
                  ) : (
                    <div className="h-5 w-5 rounded-full bg-white/10" />
                  )}
                  <span className="max-w-[130px] truncate text-xs font-medium text-white">
                    {user?.globalName || user?.username || user?.email}
                  </span>
                  {isOwner && (
                    <span className="whitespace-nowrap rounded-md bg-[#22C55E]/20 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-[#86EFAC]">
                      OWNER
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={logout}
                  aria-label="Log out"
                  className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:border-[#EF4444]/60 hover:bg-[#EF4444]/10 hover:text-[#FCA5A5]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Logout
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        {config.maintenanceMode && isOwner && (
          <div className="rounded-xl border border-amber-400/50 bg-amber-500/15 px-4 py-2.5 text-xs font-semibold text-amber-200">
            Maintenance Mode is currently ON — regular users see the maintenance screen while you have full owner access.
          </div>
        )}

        {config.maintenanceMode && !isOwner && tab !== 'auth_login' && tab !== 'auth_reset' ? (
          <div className="mx-auto max-w-md py-12">
            <div className="relife-card rounded-2xl p-8 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-500/15 text-amber-300">
                <ShieldAlert className="h-6 w-6" />
              </div>
              <h2 className="text-xl font-bold text-white">Scheduled Maintenance</h2>
              <p className="text-xs leading-relaxed text-[#94A3B8]">
                {config.maintenanceMessage || 'ReLife is undergoing maintenance. Please check back shortly.'}
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {config.supportDiscordUrl && (
                  <a
                    href={config.supportDiscordUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#5865F2] px-4 py-2 text-xs font-bold text-white hover:bg-[#4752C4]"
                  >
                    Join Discord Support
                  </a>
                )}
                {!authenticated && (
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="cursor-pointer rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-[#94A3B8] hover:text-white"
                  >
                    Sign In
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
        <>
        {config.announcement && !needsOnboardingGate && (
          <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-200">
            {config.announcement}
          </div>
        )}

        {bannerErr && (
          <div className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#FCA5A5]">
            {bannerErr}
          </div>
        )}

        {bannerMsg && (
          <div className="rounded-xl border border-[#22C55E]/50 bg-[#22C55E]/10 px-4 py-3 text-sm text-[#86EFAC]">
            {bannerMsg}
          </div>
        )}

        {/* Mandatory Onboarding Gate: Verify Gmail -> Connect Discord before viewing site */}
        {needsOnboardingGate ? (
          <AuthPanel
            mode={onboardingMode}
            initialEmail={user?.email || ''}
            oauthConfigured={Boolean(state?.oauthConfigured)}
            onNavigate={navigate}
            onAuthChanged={() => fetchSession(false)}
            onLogout={logout}
          />
        ) : tab === 'auth_login' || tab === 'auth_register' || tab === 'auth_forgot' || tab === 'auth_reset' ? (
          <AuthPanel
            mode={
              tab === 'auth_register'
                ? 'register'
                : tab === 'auth_forgot'
                  ? 'forgot'
                  : tab === 'auth_reset'
                    ? 'reset'
                    : 'login'
            }
            initialEmail={user?.email || ''}
            resetToken={resetToken}
            oauthConfigured={Boolean(state?.oauthConfigured)}
            onNavigate={navigate}
            onAuthChanged={() => fetchSession(false)}
            onLogout={logout}
          />
        ) : (
          <>
            {tab === 'products' && (
              <ProductsView
                products={products}
                stockFeed={stockFeed}
                loading={productsLoading}
                authenticated={onboardingComplete}
                storeOpen={isOwner || config.storeOpen !== false}
                onRequireAuth={() => navigate('/login')}
                onOrderPlaced={() => {
                  setBannerMsg('Order submitted! It is now in queue — track updates and delivery here.');
                  fetchOrders(false);
                  navigate('/orders');
                }}
              />
            )}

            {tab === 'orders' &&
              (onboardingComplete ? (
                <OrdersPanel
                  orders={orders}
                  loading={ordersLoading}
                  onRefresh={() => fetchOrders(false)}
                  onGoRedeem={() => navigate('/keys')}
                />
              ) : (
                <AuthRequiredCard onLogin={() => navigate('/login')} title="Log in to view your Orders" />
              ))}

            {tab === 'admin' && isOwner && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2 rounded-xl border border-white/10 bg-[#0A0E15] p-1.5">
                  <button
                    type="button"
                    onClick={() => navigate('/admin/products')}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
                      ownerSection === 'products'
                        ? 'bg-[#22C55E] text-[#04060A]'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <Package className="h-4 w-4" />
                    Products &amp; Orders
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/admin/configure')}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
                      ownerSection === 'configure'
                        ? 'bg-[#22C55E] text-[#04060A]'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <Sliders className="h-4 w-4" />
                    Configure
                  </button>
                </div>

                {ownerSection === 'products' ? (
                  <OwnerProductsPanel
                    onProductsChanged={(nextProducts, nextFeed) => {
                      setProducts(nextProducts);
                      if (Array.isArray(nextFeed)) setStockFeed(nextFeed);
                    }}
                  />
                ) : (
                  <AdminPanel />
                )}
              </div>
            )}

            {tab === 'notifications' &&
              (onboardingComplete ? (
                <NotificationsPanel
                  notifications={notifications}
                  pendingDeltaKeyQueued={Boolean(state?.pendingDeltaKeyQueued)}
                  onRefresh={() => fetchSession(false)}
                />
              ) : (
                <AuthRequiredCard
                  onLogin={() => navigate('/login')}
                  title="Log in to view Notifications & App Login Codes"
                />
              ))}

            {tab === 'keys' &&
              (onboardingComplete ? (
                <div className="space-y-5 anim-enter">
                  {/* Bento KPI Summary Strip */}
                  <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
                    <div className="relife-card rounded-2xl p-4">
                      <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#A78BFA]">My Keys</div>
                      <div className="mt-1 font-display text-2xl font-bold text-white tabular-nums">{keys.length}</div>
                    </div>
                    <div className="relife-card rounded-2xl p-4">
                      <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#38BDF8]">Max Clones</div>
                      <div className="mt-1 font-display text-2xl font-bold text-white">9 / device</div>
                    </div>
                    <div className="relife-card rounded-2xl p-4">
                      <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#4ADE80]">Webhook Sync</div>
                      <div className="mt-1 font-display text-lg font-bold text-white">
                        {webhookInput.trim() ? 'Connected' : 'Not set'}
                      </div>
                    </div>
                    <div className="relife-card rounded-2xl p-4">
                      <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#94A3B8]">Latest App</div>
                      <div className="mt-1 font-mono text-lg font-bold text-[#38BDF8]">
                        {appVersion ? `v${appVersion}` : 'Latest'}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-5 lg:grid-cols-3">
                  <div className="space-y-5 lg:col-span-2">
                    {/* Redeem Key Card */}
                    <form onSubmit={redeemKey} className="relife-card rounded-2xl border border-[#22C55E]/35 p-5 sm:p-6">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#22C55E]/35 bg-[#22C55E]/15 text-[#22C55E]">
                          <KeyRound className="h-4 w-4" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-white">Redeem a ReLife Key</h3>
                          <p className="text-xs text-[#94A3B8]">
                            Paste the key from your Orders delivery message to claim it onto your account. Timer stays paused until first app use.
                          </p>
                        </div>
                      </div>
                      <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                        <input
                          type="text"
                          required
                          value={redeemInput}
                          onChange={(e) => setRedeemInput(e.target.value.toUpperCase())}
                          placeholder="RL-XXXX-XXXX-XXXX-XXXX"
                          className="relife-subcard min-w-0 flex-1 rounded-xl px-3.5 py-2.5 font-mono text-sm font-bold tracking-[0.08em] text-[#22C55E] placeholder-[#64748B] focus:border-[#22C55E]/70 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={redeeming || !redeemInput.trim()}
                          className="cursor-pointer whitespace-nowrap rounded-xl bg-[#22C55E] px-5 py-2.5 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] disabled:opacity-50"
                        >
                          {redeeming ? 'Redeeming...' : 'Redeem Key'}
                        </button>
                      </div>
                    </form>

                    {keys.length === 0 ? (
                      <div className="relife-card rounded-2xl p-8 text-center space-y-3">
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/12 bg-white/[0.04] text-[#94A3B8]">
                          <KeyRound className="h-6 w-6" />
                        </div>
                        <h3 className="text-base font-bold text-white">No Redeemed Keys Yet</h3>
                        <p className="mx-auto max-w-md text-xs leading-relaxed text-[#94A3B8]">
                          Buy a subscription in Products, copy the key sent in your Orders tab, and redeem it above. Once redeemed, you never have to type your key in the app — just log in and pick an available key!
                        </p>
                        <button
                          type="button"
                          onClick={() => navigate('/products')}
                          className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#22C55E] px-5 py-2.5 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A]"
                        >
                          <ShoppingBag className="h-4 w-4" />
                          Browse ReLife Products
                        </button>
                      </div>
                    ) : (
                      keys.map((lic, idx) => {
                        const isHidden = Boolean(hiddenKeys[lic.key]);
                        const cd = lic.expiresAt ? formatCountdown(lic.expiresAt, nowMs) : null;
                        return (
                          <div key={lic.key} className="relife-card rounded-2xl p-5 sm:p-6 space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#94A3B8]">
                                  License Key #{idx + 1}{lic.tier === 'owner' ? ' • OWNER' : ''}
                                </p>
                                <span
                                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                                    lic.status === 'banned' || cd?.expired
                                      ? 'bg-[#EF4444]/15 text-[#FCA5A5]'
                                      : 'bg-[#22C55E]/15 text-[#86EFAC]'
                                  }`}
                                >
                                  {cd?.expired ? 'EXPIRED' : (lic.status || 'active').toUpperCase()}
                                </span>
                              </div>
                              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-sky-400/30 bg-sky-500/10 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-sky-300">
                                <Lock className="h-3 w-3" />
                                1 Device
                              </span>
                            </div>

                            {/* Live Subscription Countdown Bar */}
                            <div
                              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 ${
                                cd?.expired
                                  ? 'border-[#EF4444]/40 bg-[#EF4444]/10'
                                  : cd?.urgent
                                    ? 'border-amber-400/40 bg-amber-500/10'
                                    : lic.firstActivatedAt && lic.expiresAt
                                      ? 'border-[#22C55E]/40 bg-[#22C55E]/[0.08]'
                                      : 'border-sky-400/35 bg-sky-500/[0.08]'
                              }`}
                            >
                              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                                <Timer className="h-4 w-4 text-[#22C55E]" />
                                {lic.firstActivatedAt && lic.expiresAt
                                  ? 'Subscription Time Remaining'
                                  : Number(lic.durationDays || 0) > 0
                                    ? 'Subscription Timer (Paused Until First App Use)'
                                    : 'Subscription Duration'}
                              </div>
                              <div
                                className={`font-mono text-sm font-extrabold ${
                                  cd?.expired
                                    ? 'text-[#FCA5A5]'
                                    : cd?.urgent
                                      ? 'text-amber-300'
                                      : lic.firstActivatedAt && lic.expiresAt
                                        ? 'text-[#22C55E]'
                                        : 'text-sky-300'
                                }`}
                              >
                                {lic.firstActivatedAt && lic.expiresAt
                                  ? cd.label
                                  : Number(lic.durationDays || 0) > 0
                                    ? `Ready • ${formatDurationLabel(lic.durationDays)}`
                                    : 'Lifetime'}
                              </div>
                            </div>

                            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                              <code className="relife-subcard min-w-0 flex-1 truncate rounded-xl px-4 py-3 font-mono text-base font-bold tracking-[0.12em] text-[#22C55E] sm:text-lg">
                                {isHidden ? '••-••••-••••-••••-••••' : lic.key}
                              </code>
                              <div className="flex shrink-0 gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setHiddenKeys((prev) => ({ ...prev, [lic.key]: !prev[lic.key] }))
                                  }
                                  aria-label={isHidden ? 'Reveal license key' : 'Hide license key'}
                                  className="cursor-pointer rounded-xl border border-white/12 bg-white/[0.03] p-3 text-[#94A3B8] transition hover:border-white/30 hover:text-white"
                                >
                                  {isHidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => copyKeyCode(lic.key)}
                                  className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-5 py-3 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] sm:flex-none"
                                >
                                  {copiedKey === lic.key ? (
                                    <Check className="h-4 w-4" />
                                  ) : (
                                    <Copy className="h-4 w-4" />
                                  )}
                                  {copiedKey === lic.key ? 'Copied' : 'Copy Key'}
                                </button>
                              </div>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="relife-subcard rounded-xl p-4">
                                <div className="flex items-center gap-2 text-xs font-semibold text-[#CBD5E1]">
                                  <Smartphone className="h-4 w-4 text-sky-400" />
                                  Bound Device (1 Max)
                                </div>
                                {lic.hwidBound ? (
                                  <div className="mt-2 space-y-1 text-xs">
                                    <div className="font-semibold text-[#86EFAC]">{lic.boundDeviceLabel}</div>
                                    <div className="font-mono text-[11px] text-[#94A3B8]">{lic.hwidPreview}</div>
                                    <div className="text-[11px] text-[#64748B]">
                                      Locked {new Date(lic.boundAt).toLocaleString()}
                                    </div>
                                  </div>
                                ) : (
                                  <div className="mt-2 text-xs leading-relaxed text-[#94A3B8]">
                                    No device connected yet. Open ReLife on your phone, log in with your Gmail &amp; password, and select this key to bind your 1 HWID and start the timer.
                                  </div>
                                )}
                              </div>

                              <div className="relife-subcard rounded-xl p-4">
                                <div className="flex items-center gap-2 text-xs font-semibold text-[#CBD5E1]">
                                  <ShieldAlert className="h-4 w-4 text-sky-400" />
                                  Activity
                                </div>
                                <div className="mt-2 space-y-1 text-xs text-[#94A3B8]">
                                  <div>
                                    Last active:{' '}
                                    <span className="font-medium text-white">
                                      {lic.lastSeenAt ? new Date(lic.lastSeenAt).toLocaleString() : 'Not used yet'}
                                    </span>
                                  </div>
                                  <div>
                                    Status:{' '}
                                    <span className="font-medium text-[#86EFAC]">
                                      {lic.hwidBound ? 'Active on device' : 'Ready to activate'}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}

                    <form onSubmit={saveWebhook} className="relife-card rounded-2xl p-5 sm:p-6">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]">
                          <Webhook className="h-4 w-4" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-white">Discord Webhook Sync</h3>
                          <p className="text-xs text-[#94A3B8]">
                            Auto-syncs into ReLife for crash, rejoin &amp; status alerts across your keys.
                          </p>
                        </div>
                      </div>
                      <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                        <input
                          type="url"
                          value={webhookInput}
                          onChange={(e) => setWebhookInput(e.target.value)}
                          placeholder="https://discord.com/api/webhooks/..."
                          className="relife-subcard min-w-0 flex-1 rounded-xl px-3.5 py-2.5 font-mono text-xs text-white placeholder-[#64748B] focus:border-[#22C55E]/70 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={savingWebhook}
                          className="cursor-pointer whitespace-nowrap rounded-xl bg-white px-5 py-2.5 text-xs font-bold text-[#04060A] transition hover:bg-[#E2E8F0] disabled:opacity-50"
                        >
                          {savingWebhook ? 'Saving...' : 'Save Webhook'}
                        </button>
                      </div>
                    </form>
                  </div>

                  <div className="space-y-5">
                    <div className="relife-card rounded-2xl p-5 sm:p-6">
                      <div className="flex items-center justify-between">
                        <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                          <Download className="h-4 w-4 text-[#22C55E]" />
                          Get ReLife App
                        </h3>
                        {appVersion && (
                          <span className="rounded-full border border-white/12 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#CBD5E1]">
                            v{appVersion}
                          </span>
                        )}
                      </div>

                      <ol className="mt-4 space-y-3 text-xs leading-relaxed text-[#94A3B8]">
                        {[
                          'Redeem your key above so it is linked to your account.',
                          'Download and open the ReLife APK, then log in with your Gmail & password.',
                          'Enter the 6-digit code sent to your Website Notifications tab.',
                          'Pick any available (unused) key on your account to bind & start your timer.',
                        ].map((txt, i) => (
                          <li key={i} className="flex items-start gap-2.5">
                            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/12 bg-white/[0.04] font-mono text-[10px] font-bold text-[#86EFAC]">
                              {i + 1}
                            </span>
                            <span>{txt}</span>
                          </li>
                        ))}
                      </ol>

                      {config.clonerApkUrl && (
                        <a
                          href={config.clonerApkUrl}
                          className="mt-5 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-4 py-3 text-xs font-bold text-[#04060A] shadow-[0_0_24px_rgba(34,197,94,0.22)] transition hover:bg-[#16A34A]"
                        >
                          <Download className="h-4 w-4" />
                          Download ReLife APK
                        </a>
                      )}
                    </div>
                  </div>
                </div>
                </div>
              ) : (
                <AuthRequiredCard onLogin={() => navigate('/login')} title="Log in to view My Keys" />
              ))}
          </>
        )}
        </>
        )}
      </main>

      <footer className="mt-12 border-t border-white/8 bg-[#090B12]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-xs text-[#94A3B8] sm:flex-row sm:px-6">
          <div className="flex items-center gap-3">
            <img src="/relife-logo.png" alt="ReLife" className="h-8 w-8 rounded-xl border border-white/12 object-cover" />
            <div>
              <div className="font-display text-sm font-bold text-white">ReLife</div>
              <div className="text-[11px] text-[#64748B]">Cloud Multi-Instance &amp; Auto-Rejoiner Platform</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-5 font-medium">
            <button type="button" onClick={() => navigate('/products')} className="cursor-pointer transition hover:text-white">
              Store
            </button>
            <button type="button" onClick={() => navigate('/keys')} className="cursor-pointer transition hover:text-white">
              My Keys
            </button>
            <button type="button" onClick={() => navigate('/orders')} className="cursor-pointer transition hover:text-white">
              Orders
            </button>
            {config.clonerApkUrl && (
              <a href={config.clonerApkUrl} className="cursor-pointer text-[#38BDF8] transition hover:text-white">
                Download APK
              </a>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}

function AuthRequiredCard({ title, onLogin }) {
  return (
    <div className="relife-card mx-auto max-w-md rounded-2xl p-8 text-center space-y-3">
      <Lock className="mx-auto h-9 w-9 text-[#22C55E]" />
      <h3 className="text-base font-bold text-white">{title}</h3>
      <p className="text-xs text-[#94A3B8]">
        Sign in with your verified Gmail &amp; Discord-linked ReLife account to access this section.
      </p>
      <button
        type="button"
        onClick={onLogin}
        className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#22C55E] px-5 py-2.5 text-xs font-bold text-[#04060A] hover:bg-[#16A34A]"
      >
        <LogIn className="h-4 w-4" />
        Sign In / Register
      </button>
    </div>
  );
}

function NavTab({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
        active
          ? 'bg-gradient-to-r from-[#8B5CF6] to-[#38BDF8] font-bold text-[#06070D] shadow-[0_4px_14px_rgba(139,92,246,0.28)]'
          : 'text-[#94A3B8] hover:bg-white/[0.05] hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}
