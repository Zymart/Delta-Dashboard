import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  ChevronRight,
  Download,
  Gift,
  KeyRound,
  LogOut,
  Menu,
  MessagesSquare,
  Star,
  ShieldCheck,
  Package,
  PanelLeft,
  ReceiptText,
  Shield,
  ShoppingBag,
  Smartphone,
  Store,
  UserPlus,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import AdminPanel from './components/AdminPanel.jsx';
import OwnerProductsPanel from './components/OwnerProductsPanel.jsx';
import ProductsView from './components/ProductsView.jsx';
import OrdersPanel from './components/OrdersPanel.jsx';
import NotificationsPanel from './components/NotificationsPanel.jsx';
import AuthPanel from './components/AuthPanel.jsx';
import Dialog from './components/Dialog.jsx';
import GiveawaysPanel from './components/GiveawaysPanel.jsx';
import Marketplace from './components/Marketplace.jsx';
import OnboardingGate from './components/OnboardingGate.jsx';
import ProfilePanel from './components/ProfilePanel.jsx';
import ReferralsPanel from './components/ReferralsPanel.jsx';
import Keys from './components/Keys.jsx';
import Transactions from './components/Transactions.jsx';
import Vouches from './components/Vouches.jsx';
import { useDeals, DealAlerts } from './components/DealAlerts.jsx';
import { request } from './lib/api.js';
import { Brand, FestiveBanner, useHoliday } from './components/Holiday.jsx';
import './mobile.css';
import './motion.css';

const pages = {
  '/products': ['Store & Market', ShoppingBag, 'Explore'],
  '/giveaways': ['Giveaways', Gift, 'Explore'],
  '/vouches': ['Vouches', Star, 'Explore'],
  '/midman-vouches': ['Midman vouches', ShieldCheck, 'Explore'],
  '/profile': ['Profile', UserRound, 'Account'],
  '/referrals': ['Refer & Invite', UserPlus, 'Account'],
  '/my-store': ['My store', Store, 'Account'],
  '/transactions': ['Transactions', MessagesSquare, 'Account'],
  '/orders': ['My orders', ReceiptText, 'Account'],
  '/keys': ['My keys', KeyRound, 'Account'],
  '/notifications': ['Notifications', Bell, 'Account'],
  '/admin/products': ['Store admin', Shield, 'Administration'],
  '/admin/configure': ['Management', Users, 'Administration'],
};
const authModes = {
  '/login': 'login',
  '/register': 'register',
  '/forgot-password': 'forgot',
  '/reset-password': 'reset',
};

function currentPath() {
  const path = location.pathname.replace(/\/+$/, '');
  if (path === '/license') return '/keys';
  if (path === '/admin') return '/admin/products';
  if (path === '/marketplace') return '/products';
  return pages[path] || authModes[path] ? path : '/products';
}

export default function App() {
  const holiday = useHoliday();
  const [path, setPath] = useState(currentPath);
  const [dealId, setDealId] = useState(() => new URLSearchParams(location.search).get('id'));
  const [state, setState] = useState(null);
  const [products, setProducts] = useState(null);
  const [orders, setOrders] = useState(null);
  const [storeSection, setStoreSection] = useState('all');
  const [sidebar, setSidebar] = useState(false);
  const [compact, setCompact] = useState(false);
  const [discordModal, setDiscordModal] = useState(false);
  const [appModal, setAppModal] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isInstalledApp, setIsInstalledApp] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true ||
      navigator.userAgent.includes('ReLifeMobileApp')
    );
  });
  const isIosBrowser =
    typeof navigator !== 'undefined' &&
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !window.MSStream;
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const drawer = useRef(null);
  const sessionRequest = useRef(0);
  const ordersRequest = useRef(0);
  const navigate = useCallback((target) => {
    if (location.pathname + location.search !== target) history.pushState({}, '', target);
    setPath(currentPath());
    setDealId(new URLSearchParams(location.search).get('id'));
    setSidebar(false);
    setError('');
    setNotice('');
    window.scrollTo(0, 0);
  }, []);
  const loadSession = useCallback(async () => {
    const id = ++sessionRequest.current;
    try {
      const next = await request('me');
      if (id !== sessionRequest.current) return;
      setState(next);
      if (!next.authenticated) {
        ordersRequest.current++;
        setOrders(null);
      }
    } catch {
      if (id === sessionRequest.current) setError('Could not load your account. Refresh to try again.');
    }
  }, []);
  useEffect(() => {
    const onPrompt = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      setIsInstalledApp(true);
      setAppModal(false);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function triggerPwaInstall() {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        setInstallPrompt(null);
        setIsInstalledApp(true);
        setAppModal(false);
      }
    } catch {
      // Ignore if browser rejects prompt
    }
  }

  const loadProducts = useCallback(async () => {
    try {
      setProducts((await request('products')).products);
    } catch {
      setProducts((prev) => prev ?? []);
      setError('Could not load products. Refresh to try again.');
    }
  }, []);
  const loadOrders = useCallback(async () => {
    const id = ++ordersRequest.current;
    try {
      const next = await request('orders');
      if (id === ordersRequest.current) setOrders(next.orders);
    } catch {
      if (id === ordersRequest.current) setError('Could not load orders. Refresh to try again.');
    }
  }, []);

  const {
    authenticated,
    emailVerified,
    discordConnected,
    isOwner,
    isStaff,
    isSupport,
    user,
    permissions = [],
    notifications = [],
    config = {},
  } = state || {};
  const ready = authenticated && (isOwner || (emailVerified && discordConnected));
  const { deals, alerts, refresh, dealError } = useDeals(
    ready && (user?.accountId || user?.id),
    path,
    dealId,
  );
  const openDeal = (id) => navigate('/transactions' + (id ? '?id=' + encodeURIComponent(id) : ''));
  const setup = authenticated && !ready && path !== '/reset-password';
  const needsProfile = Boolean(ready && !state?.profileConfigured);
  const needsDiscovery = Boolean(ready && !isOwner && !state?.discoveryAnswered);
  const needsOnboarding = (needsProfile || needsDiscovery) && path !== '/reset-password';
  const allowProducts =
    isOwner ||
    permissions.some(
      (p) => p === 'orders' || p === 'products' || p.startsWith('orders_') || p.startsWith('products_'),
    );
  const allowManagement =
    isOwner ||
    permissions.some((p) => p === 'members' || p === 'keys' || p.startsWith('members_') || p.startsWith('keys_'));
  const canAccess = (route) => {
    if (route === '/admin/products') return ready && allowProducts;
    if (route === '/admin/configure') return ready && allowManagement;
    return pages[route]?.[2] === 'Explore' || ready;
  };
  const [title, , section] = pages[path] || ['Account'];
  const discordInviteUrl = config.discordInviteUrl || config.supportDiscordUrl || '';
  const discordServerName = config.discordServerName || 'ReLife Discord Server';
  const mobileApkUrl =
    config.mobileApkUrl || 'https://github.com/Zymart/Delta-Dashboard/releases/latest/download/ReLife-Mobile.apk';
  const name = user?.globalName || user?.username || user?.email || 'Account';
  const unread =
    notifications.filter(
      (n) =>
        ['delta_key_needed', 'app_login_code', 'tandem_invite'].includes(n.type) &&
        !n.resolved &&
        (!n.expiresAt || Date.parse(n.expiresAt) > Date.now()),
    ).length + alerts.length;
  const counts = {
    '/notifications': unread,
    '/transactions': alerts.length,
    '/orders': orders?.filter((o) => o.status === 'pending').length,
  };
  const login = () => navigate('/login?next=' + encodeURIComponent(path + location.search));
  const returnTo = new URLSearchParams(location.search).get('next');
  const safeReturnTo =
    returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') && pages[returnTo.split('?')[0]]
      ? returnTo
      : '';
  const showTabs = !setup && !needsOnboarding && !authModes[path] && !(path === '/transactions' && dealId);
  const tabRoutes = ready
    ? ['/products', '/giveaways', '/transactions', '/referrals']
    : ['/products', '/giveaways', '/vouches'];
  const activeTab = tabRoutes.includes(path) && !sidebar ? tabRoutes.indexOf(path) : tabRoutes.length;
  const tabLabels = {
    '/products': 'Store',
    '/transactions': 'Deals',
    '/referrals': 'Invite',
    '/midman-vouches': 'Midman',
  };

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const refParam = (params.get('ref') || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (refParam) {
      try {
        localStorage.setItem('relife_pending_ref', refParam);
      } catch {}
      params.delete('ref');
      const qs = params.toString();
      history.replaceState({}, '', location.pathname + (qs ? '?' + qs : ''));
    }
    const authError = params.get('auth_error');
    if (authError) {
      setError(
        authError === 'register_first'
          ? 'Create an account with your email before linking Discord.'
          : authError.startsWith('discord_already_linked')
            ? 'That Discord account is already linked.'
            : 'Discord sign-in failed. Try again.',
      );
      history.replaceState({}, '', location.pathname);
    }
    const pop = () => {
      setPath(currentPath());
      setDealId(new URLSearchParams(location.search).get('id'));
      setSidebar(false);
      setNotice('');
      setError('');
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  useEffect(() => {
    document.title = (authModes[path] ? 'Account' : title) + ' · ReLife';
    function refresh() {
      if (document.hidden) return;
      loadSession();
      if (path === '/products') loadProducts();
      if (ready) loadOrders();
    }
    refresh();
    const interval = setInterval(refresh, 20000);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, [path, ready, title, loadSession, loadProducts, loadOrders]);
  useEffect(() => {
    if (sidebar) drawer.current.showModal();
    else drawer.current.close();
  }, [sidebar]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 901px)');
    const dismissDrawer = () => {
      if (desktop.matches) setSidebar(false);
    };
    desktop.addEventListener('change', dismissDrawer);
    return () => desktop.removeEventListener('change', dismissDrawer);
  }, []);

  async function logout() {
    try {
      await request('auth-logout', {});
      sessionRequest.current++;
      ordersRequest.current++;
      setOrders(null);
      setState(null);
      navigate('/products');
      loadSession();
    } catch {
      setError('Sign out failed. Try again.');
    }
  }

  function sidebarContent(mobile) {
    return (
      <>
        <div className="brand-row">
          <Brand holiday={holiday} home={() => navigate('/products')} />
          {mobile && (
            <button className="icon-btn" onClick={() => setSidebar(false)} aria-label="Close menu">
              <X />
            </button>
          )}
        </div>
        {!setup && !needsOnboarding && (
          <nav aria-label="Dashboard">
            {['Explore', 'Account', 'Administration'].map((group) => {
              const items = Object.entries(pages).filter(
                ([route, info]) => info[2] === group && (group !== 'Administration' || canAccess(route)),
              );
              return (
                items.length > 0 && (
                  <div key={group} className="nav-group">
                    <p>{group}</p>
                    {items.map(([route, [label, Icon]]) => (
                      <button
                        key={route}
                        className="nav-link"
                        aria-current={path === route ? 'page' : undefined}
                        onClick={() => navigate(route)}
                      >
                        <Icon size={19} />
                        <span>{label}</span>
                        {counts[route] > 0 && <b>{counts[route]}</b>}
                      </button>
                    ))}
                  </div>
                )
              );
            })}
          </nav>
        )}
        <div className="side-foot">
          {!isInstalledApp && (
            <button
              type="button"
              className="nav-link text-cyan-200 hover:text-white"
              onClick={() => {
                setSidebar(false);
                setAppModal(true);
              }}
            >
              <Smartphone size={18} />
              Get Mobile App
            </button>
          )}
          {config.clonerApkUrl && (
            <a href={config.clonerApkUrl} className="nav-link">
              <Download size={18} />
              Cloner APK (Cloud)
              <ArrowUpRight size={15} className="ml-auto" />
            </a>
          )}
          {authenticated && (
            <button className="nav-link" onClick={logout}>
              <LogOut size={18} />
              Sign out
            </button>
          )}
        </div>
      </>
    );
  }

  function content() {
    if (!state)
      return (
        !error && (
          <div className="empty" role="status">
            Loading…
          </div>
        )
      );
    if (config.maintenanceMode && !isOwner && !['/login', '/reset-password'].includes(path))
      return (
        <section className="empty">
          <Shield />
          <h1 className="page-title">Maintenance</h1>
          <p>{config.maintenanceMessage || 'ReLife will be back soon.'}</p>
          {config.supportDiscordUrl && (
            <a className="btn primary" href={config.supportDiscordUrl}>
              Discord support
            </a>
          )}
        </section>
      );
    if (setup || authModes[path])
      return (
        <AuthPanel
          mode={setup ? (emailVerified ? 'connect_discord' : 'verify_email') : authModes[path]}
          initialEmail={user?.email || ''}
          oauthConfigured={!!state.oauthConfigured}
          resetToken={new URLSearchParams(location.search).get('token') || ''}
          onNavigate={(target) => navigate(target === '/products' && safeReturnTo ? safeReturnTo : target)}
          onAuthChanged={loadSession}
          onLogout={logout}
        />
      );
    if (needsOnboarding && !authModes[path])
      return (
        <OnboardingGate
          user={user}
          needsProfile={needsProfile}
          needsDiscovery={needsDiscovery}
          onCompleted={loadSession}
          onLogout={logout}
        />
      );
    if (!canAccess(path))
      return (
        <section className="empty">
          <Shield size={32} />
          <h1 className="page-title">
            {authenticated ? 'Access restricted' : 'Sign in to open ' + title.toLowerCase()}
          </h1>
          <button className="btn primary" onClick={authenticated ? () => navigate('/products') : login}>
            {authenticated ? 'Back to products' : 'Sign in'}
          </button>
        </section>
      );
    switch (path) {
      case '/giveaways':
        return <GiveawaysPanel onNavigate={navigate} onRequireAuth={login} />;
      case '/referrals':
        return <ReferralsPanel onNavigate={navigate} onSessionRefresh={loadSession} />;
      case '/vouches':
      case '/midman-vouches':
        return <Vouches key={path} midman={path === '/midman-vouches'} />;
      case '/transactions':
        return (
          <>
            {dealError && (
              <div role="alert" className="notice error">
                {dealError}
                <button onClick={refresh}>Retry</button>
              </div>
            )}
            <Transactions
              key={user.accountId || user.id}
              deals={deals}
              refresh={refresh}
              selectedId={dealId}
              onSelect={openDeal}
            />
          </>
        );
      case '/profile':
        return <ProfilePanel onProfileUpdated={loadSession} />;
      case '/my-store':
        return (
          <Marketplace
            key={(user?.accountId || user?.id || 'guest') + ':mine'}
            mine
            currentProfileId={user?.profileId || ''}
            onDeal={openDeal}
            authenticated={ready}
            navigate={navigate}
          />
        );
      case '/orders':
        return (
          <OrdersPanel
            orders={orders || []}
            loading={!orders}
            onRefresh={loadOrders}
            onGoRedeem={() => navigate('/keys')}
            onOpenChat={openDeal}
          />
        );
      case '/keys':
        return (
          <Keys key={user.accountId || user.id} state={state} refresh={loadSession} navigate={navigate} />
        );
      case '/notifications':
        return (
          <NotificationsPanel
            notifications={notifications}
            pendingDeltaKeyQueued={state.pendingDeltaKeyQueued}
            onRefresh={() => Promise.all([loadSession(), refresh()])}
            dealAlerts={
              alerts.length ? <DealAlerts alerts={alerts} openDeal={openDeal} refresh={refresh} /> : null
            }
            dealError={dealError}
          />
        );
      case '/admin/products':
        return (
          <>
            <h1 className="page-title">{title}</h1>
            <OwnerProductsPanel
              isOwner={isOwner}
              permissions={permissions}
              onProductsChanged={setProducts}
              onOpenChat={openDeal}
            />
          </>
        );
      case '/admin/configure':
        return (
          <>
            <h1 className="page-title">{title}</h1>
            <AdminPanel isOwner={isOwner} isStaff={isStaff} permissions={permissions} />
          </>
        );
      default:
        return (
          <div className="space-y-8">
            <div className="bar flex-wrap gap-3">
              <h1 className="page-title">Store & Marketplace</h1>
              <div className="store-sections" data-section={storeSection} role="group" aria-label="Store sections">
                {[
                  ['all', 'All'],
                  ['official', 'Official Store'],
                  ['market', 'Marketplace'],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setStoreSection(id)}
                    aria-pressed={storeSection === id}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {(storeSection === 'all' || storeSection === 'official') && (
              <section className="space-y-4">
                <ProductsView
                  embedded
                  products={products || []}
                  loading={!products}
                  authenticated={ready}
                  storeOpen={isOwner || config.storeOpen !== false}
                  onRequireAuth={login}
                  onOrderPlaced={(order) => {
                    if (order?.chatDealId) {
                      refresh();
                      openDeal(order.chatDealId);
                      setNotice('Order submitted! Your private order chat is ready.');
                    } else {
                      navigate('/orders');
                      setNotice('Order submitted for review.');
                    }
                  }}
                />
              </section>
            )}
            {(storeSection === 'all' || storeSection === 'market') && (
              <section className="space-y-4 border-t border-white/10 pt-6">
                <Marketplace
                  key={(user?.accountId || user?.id || 'guest') + ':public'}
                  embedded
                  currentProfileId={user?.profileId || ''}
                  onDeal={openDeal}
                  authenticated={ready}
                  navigate={navigate}
                />
              </section>
            )}
          </div>
        );
    }
  }
  return (
    <div
      className={'shell' + (compact ? ' collapsed' : '') + (showTabs ? ' has-tabs' : '')}
      data-season={holiday?.theme}
    >
      {holiday && (
        <div className="season-sky" aria-hidden="true">
          <i className="sky-comet" />
          <i className="sky-comet" />
        </div>
      )}
      <aside className="sidebar">{sidebarContent(false)}</aside>
      <dialog
        className="sidebar drawer"
        ref={drawer}
        onCancel={() => setSidebar(false)}
        onClick={(e) => {
          if (e.clientX > e.currentTarget.offsetWidth) setSidebar(false);
        }}
        aria-label="Navigation"
      >
        {sidebar && sidebarContent(true)}
      </dialog>
      <div className="workspace">
        <header className="topbar">
          <button
            className="icon-btn desktop"
            aria-label="Toggle sidebar"
            onClick={() => setCompact(!compact)}
          >
            <PanelLeft size={19} />
          </button>
          {!showTabs && (
            <button className="icon-btn mobile" aria-label="Open menu" onClick={() => setSidebar(true)}>
              <Menu size={21} />
            </button>
          )}
          <Brand holiday={holiday} home={() => navigate('/products')} />
          <div className="crumb">
            {!setup && section && (
              <>
                <span>{section}</span>
                <ChevronRight size={14} />
              </>
            )}
            {setup ? 'Account' : title}
          </div>
          <div className="ml-auto flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="icon-btn text-[#8ea1ff] hover:text-white"
              aria-label="Join ReLife Discord server"
              title="Join ReLife Discord server"
              onClick={() => setDiscordModal(true)}
            >
              <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true">
                <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
              </svg>
            </button>
            {authenticated ? (
              <>
                {ready && (
                  <button
                    className="icon-btn relative"
                    aria-label="View notifications"
                    onClick={() => navigate('/notifications')}
                  >
                    <Bell size={19} />
                    {unread > 0 && <i className="unread" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/profile')}
                  className="profile cursor-pointer"
                  title="Edit my profile"
                >
                  {user?.customAvatar ? (
                    <img alt="" className="avatar" src={user.customAvatar} />
                  ) : user?.avatar && user?.id ? (
                    <img
                      alt=""
                      className="avatar"
                      src={
                        'https://cdn.discordapp.com/avatars/' + user.id + '/' + user.avatar + '.png?size=64'
                      }
                    />
                  ) : (
                    <span className="avatar">{name[0].toUpperCase()}</span>
                  )}
                  <strong className="truncate">{name}</strong>
                  {(isOwner || isStaff || isSupport) && (
                    <span className="rank">{isOwner ? 'Owner' : isStaff ? 'Staff' : 'Support'}</span>
                  )}
                </button>
              </>
            ) : (
              state &&
              !authModes[path] && (
                <>
                  <button className="btn plain" onClick={login}>
                    Sign in
                  </button>
                  <button className="btn primary" onClick={() => navigate('/register')}>
                    Register
                  </button>
                </>
              )
            )}
          </div>
        </header>
        <main>
          {holiday && !setup && !config.maintenanceMode && ['/products', '/marketplace'].includes(path) && (
            <FestiveBanner holiday={holiday} />
          )}
          {config.maintenanceMode && isOwner && <div className="notice">Maintenance mode is on.</div>}
          {config.announcement && !setup && <div className="notice">{config.announcement}</div>}
          {error && (
            <div className="notice error" role="alert">
              {error}
              <button onClick={() => location.reload()}>Refresh</button>
            </div>
          )}
          {notice && (
            <div className="notice" role="status">
              {notice}
            </div>
          )}
          {content()}
        </main>
        {showTabs && (
          <nav
            className="phone-tabs"
            aria-label="Quick navigation"
            style={{ '--tab-count': tabRoutes.length + 1, '--tab-index': activeTab }}
          >
            <span className="phone-tab-marker" aria-hidden="true" />
            {tabRoutes.map((route) => {
              const [label, Icon] = pages[route];
              return (
                <button
                  key={route}
                  onClick={() => navigate(route)}
                  aria-label={route === '/transactions' ? 'Deals and transactions' : label}
                  aria-current={path === route ? 'page' : undefined}
                >
                  <span>
                    <Icon size={21} />
                    {counts[route] > 0 && <b>{counts[route] > 99 ? '99+' : counts[route]}</b>}
                  </span>
                  {tabLabels[route] || label}
                </button>
              );
            })}
            <button
              onClick={() => setSidebar(true)}
              aria-label="Open menu"
              aria-expanded={sidebar}
              className={!tabRoutes.includes(path) ? 'in-menu' : undefined}
            >
              <span>
                <Menu size={22} />
              </span>
              Menu
            </button>
          </nav>
        )}
        {appModal && (
          <Dialog title="Get ReLife Mobile App" close={() => setAppModal(false)}>
            <div className="editor space-y-4">
              <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <img src="/icons/icon-192.png" alt="ReLife" className="h-12 w-12 rounded-xl" />
                <div className="min-w-0">
                  <strong className="block text-sm text-white">ReLife for Your Main Phone</strong>
                  <span className="muted text-xs">
                    Browse Store &amp; Market, Midman chats, Giveaways, and Keys fullscreen — no root needed.
                  </span>
                </div>
              </div>
              <div className="space-y-2.5 rounded-xl border border-cyan-400/25 bg-cyan-400/[0.06] p-3.5">
                <strong className="block text-xs font-semibold uppercase tracking-wide text-cyan-200">
                  Option 1 · Instant Web App (Android &amp; iPhone)
                </strong>
                {installPrompt ? (
                  <>
                    <p className="text-xs leading-5 text-zinc-300">
                      Installs straight to your home screen with 0 storage bloat and automatic updates.
                    </p>
                    <button type="button" className="btn primary w-full" onClick={triggerPwaInstall}>
                      <Smartphone size={16} />
                      Install ReLife Web App
                    </button>
                  </>
                ) : isIosBrowser ? (
                  <p className="text-xs leading-5 text-zinc-300">
                    On iPhone Safari: tap the <b>Share</b> icon at the bottom of your screen, then choose{' '}
                    <b>Add to Home Screen</b>.
                  </p>
                ) : (
                  <p className="text-xs leading-5 text-zinc-300">
                    Open your browser menu (<b>⋮</b>) and tap <b>Install app</b> or <b>Add to Home screen</b> to run
                    ReLife fullscreen on Android or iPhone.
                  </p>
                )}
              </div>
              <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
                <strong className="block text-xs font-semibold uppercase tracking-wide text-zinc-200">
                  Option 2 · Android APK (Main Phone)
                </strong>
                <p className="text-xs leading-5 text-zinc-400">
                  Prefer a standalone Android installer? Download the official ReLife Mobile APK (separate from the
                  Cloud Phone Root Cloner).
                </p>
                <a
                  href={mobileApkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn w-full"
                  onClick={() => setAppModal(false)}
                >
                  <Download size={16} />
                  Download ReLife Mobile APK
                  <ArrowUpRight size={15} className="ml-auto" />
                </a>
              </div>
            </div>
          </Dialog>
        )}
        {discordModal && (
          <Dialog title="Join ReLife Discord Server?" close={() => setDiscordModal(false)}>
            <div className="editor space-y-4">
              <p className="text-sm leading-6 text-zinc-300">
                {discordInviteUrl
                  ? `Would you like to join ${discordServerName}? Get daily updates, support, giveaways, and instant Delta key notifications in Discord.`
                  : 'The Discord invite link is refreshing via the ReLife bot — please try again in a moment!'}
              </p>
              <div className="form-actions">
                <button type="button" className="btn" onClick={() => setDiscordModal(false)}>
                  No, maybe later
                </button>
                {discordInviteUrl && (
                  <a
                    href={discordInviteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn primary"
                    onClick={() => setDiscordModal(false)}
                  >
                    Yes, Join Discord
                    <ArrowUpRight size={16} />
                  </a>
                )}
              </div>
            </div>
          </Dialog>
        )}
      </div>
    </div>
  );
}
