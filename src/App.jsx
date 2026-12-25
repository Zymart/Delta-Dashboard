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
  const login = () => navigate('/login?next=' + encodeURIComponent(path));
  const returnTo = new URLSearchParams(location.search).get('next');
  const showTabs = !setup && !needsOnboarding && !authModes[path] && !(path === '/transactions' && dealId);
  const tabRoutes = ready
    ? ['/products', '/giveaways', '/transactions', '/referrals']
    : ['/products', '/giveaways', '/vouches'];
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
          {config.clonerApkUrl && (
            <a href={config.clonerApkUrl} className="nav-link">
              <Download size={18} />
              Download APK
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
          onNavigate={(target) => navigate(target === '/products' && pages[returnTo] ? returnTo : target)}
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
              <div className="flex flex-wrap gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] p-1">
                {[
                  ['all', 'All'],
                  ['official', 'Official Store'],
                  ['market', 'Marketplace'],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setStoreSection(id)}
                    className={
                      'cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ' +
                      (storeSection === id
                        ? 'bg-[#ff686e] text-white'
                        : 'text-zinc-300 hover:bg-white/5 hover:text-white')
                    }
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
      {holiday && <div className="season-sky" aria-hidden="true" />}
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
          <nav className="phone-tabs" aria-label="Quick navigation">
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
      </div>
    </div>
  );
}
