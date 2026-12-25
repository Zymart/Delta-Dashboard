import { useEffect, useRef, useState } from 'react';
import { Edit3, Package, Plus, ReceiptText, Trash2 } from 'lucide-react';
import { currencySymbol } from '../lib/imageUtils.js';
import { formatDurationLabel } from '../lib/timeUtils.js';
import {
  AdminTabs,
  SearchBox,
  Status,
  danger,
  empty,
  muted,
  panel,
  primary,
  request,
  row,
  secondary,
  toolbar,
} from './AdminControls.jsx';
import AdminProductEditor from './AdminProductEditor.jsx';
import AdminOrderQueue from './AdminOrderQueue.jsx';

function ProductList({ products, canAdd, canEdit, canDelete, edit, remove }) {
  const [query, setQuery] = useState('');
  const matches = products.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <div className={toolbar + ' admin-filters'}>
        <SearchBox value={query} setValue={setQuery} label="Search products" />
        {canAdd && (
          <button className={primary} onClick={() => edit({})}>
            <Plus size={16} />
            Add product
          </button>
        )}
      </div>
      <div className={panel + ' divide-y divide-white/10'}>
        {!matches.length && (
          <p className={empty}>{products.length ? 'No matching products.' : 'No products yet.'}</p>
        )}
        {matches.map((p) => (
          <article key={p.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
              <div className="grid aspect-video w-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-white/5 text-[#acadb7] sm:w-28">
                {p.bannerImage ? (
                  <img loading="lazy" src={p.bannerImage} alt="" className="size-full object-cover" />
                ) : (
                  <Package size={24} />
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <strong>{p.name}</strong>
                <div className="flex flex-wrap gap-2">
                  {p.includeRelifeSub && <span className={muted}>ReLife · {formatDurationLabel(p.relifeDays)}</span>}
                  {p.options?.length > 0 && (
                    <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[11px] text-zinc-300">
                      {p.options.length} {p.options.length === 1 ? 'choice' : 'choices'}
                    </span>
                  )}
                  {p.createChatOnOrder && (
                    <span className="rounded-md bg-cyan-400/15 px-1.5 py-0.5 text-[11px] text-cyan-300">
                      Auto-chat
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className={toolbar + ' admin-product-price flex-1 basis-72'}>
              <div className="space-y-1">
                <strong>
                  {p.options?.length > 1 ? 'From ' : ''}
                  {currencySymbol(p.currency)}
                  {Number(p.price).toLocaleString()} {p.currency}
                </strong>
                <p className={p.stock > 0 ? 'text-xs text-emerald-300' : 'text-xs text-[#ff979b]'}>
                  {p.stock > 0 ? p.stock + ' in stock' : 'Sold out'}
                </p>
              </div>
              <div className={row}>
                {canEdit && (
                  <button className={secondary} onClick={() => edit(p)}>
                    <Edit3 size={15} />
                    Edit
                  </button>
                )}
                {canDelete && (
                  <button
                    className={danger}
                    aria-label={'Delete ' + p.name}
                    onClick={() => window.confirm('Delete ' + p.name + '?') && remove(p.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

export default function OwnerProductsPanel({ onProductsChanged, onOpenChat, isOwner, permissions = [] }) {
  const canAdd = isOwner || permissions.includes('products') || permissions.includes('products_add');
  const canEdit = isOwner || permissions.includes('products') || permissions.includes('products_edit');
  const canDelete = isOwner || permissions.includes('products') || permissions.includes('products_delete');
  const canProducts = canAdd || canEdit || canDelete;
  const canOrders =
    isOwner || permissions.includes('orders') || permissions.some((p) => p.startsWith('orders_'));
  const [selected, setSelected] = useState('');
  const [catalog, setCatalog] = useState(null);
  const [orders, setOrders] = useState(null);
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const activeRequest = useRef(null);
  const pending = orders?.filter((o) => o.status === 'pending').length;
  const tabs = [
    canProducts && ['products', 'Products', Package],
    canOrders && ['orders', pending ? 'Order queue (' + pending + ')' : 'Order queue', ReceiptText],
  ].filter(Boolean);
  const current = tabs.some(([id]) => id === selected) ? selected : tabs[0]?.[0];

  function clearNotice() {
    setError('');
    setNotice('');
  }

  async function load(silent = false, notifyProducts = false) {
    if (silent && activeRequest.current) return;
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    if (!silent) setLoading(true);
    try {
      await Promise.all([
        (canProducts || notifyProducts) &&
          request('products', null, controller.signal)
            .then((result) => {
              if (canProducts) setCatalog(result);
              if (notifyProducts) onProductsChanged?.(result.products, result.stockFeed);
            })
            .catch(handleError),
        canOrders &&
          request('orders?all=1', null, controller.signal)
            .then((result) => setOrders(result.orders))
            .catch(handleError),
      ]);
    } finally {
      if (!controller.signal.aborted) {
        activeRequest.current = null;
        setLoading(false);
      }
    }

    function handleError(err) {
      if (!controller.signal.aborted && !silent) setError(err.message);
    }
  }

  useEffect(() => {
    if (!canOrders) setOrders(null);
    if (!canProducts) {
      setCatalog(null);
      setEditing(null);
    }
    load();
    return () => activeRequest.current?.abort();
  }, [canProducts, canOrders]);

  useEffect(() => {
    if (editing || saving) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load(true);
    }, 20000);
    return () => clearInterval(timer);
  }, [editing, saving, canProducts, canOrders]);

  function edit(product) {
    clearNotice();
    setEditing(product);
  }

  async function submit(body) {
    if (saving) return;
    setSaving(true);
    activeRequest.current?.abort();
    activeRequest.current = null;
    setLoading(false);
    clearNotice();
    try {
      if (current === 'products') {
        const result = await request('products', body);
        setCatalog((prev) => ({ ...prev, products: result.products }));
        onProductsChanged?.(result.products, result.stockFeed);
        setEditing(null);
        setNotice(body.action === 'saveProduct' ? 'Product saved.' : 'Product deleted.');
      } else {
        const result = await request('orders', body);
        setOrders((prev) => prev.map((o) => (o.id === body.orderId ? result.order : o)));
        setNotice(body.action === 'approveOrder' ? 'Order approved.' : 'Order rejected.');
        await load(false, body.action === 'approveOrder');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (!current) return null;
  return (
    <div className="admin-panel space-y-5 text-sm text-white [overflow-wrap:anywhere]">
      <AdminTabs
        tabs={tabs}
        current={current}
        loading={loading || saving}
        refresh={() => {
          clearNotice();
          load();
        }}
        select={(id) => {
          if (saving || id === current) return;
          if (editing && !window.confirm('Discard product changes?')) return;
          edit(null);
          setSelected(id);
        }}
      />
      {!(editing && current === 'products') && <Status error={error} notice={notice} />}
      {loading && !(current === 'products' ? catalog : orders) && (
        <p className={empty} role="status">
          Loading…
        </p>
      )}
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        {current === 'products' &&
          catalog &&
          (editing ? (
            <AdminProductEditor
              product={editing}
              save={(product) => submit({ action: 'saveProduct', product })}
              cancel={() => edit(null)}
              currencies={catalog.currencies}
              rates={catalog.rates}
              busy={saving}
              error={error}
            />
          ) : (
            <ProductList
              products={catalog.products}
              canAdd={canAdd}
              canEdit={canEdit}
              canDelete={canDelete}
              edit={edit}
              remove={(id) => submit({ action: 'deleteProduct', id })}
            />
          ))}
        {current === 'orders' && orders && (
          <AdminOrderQueue orders={orders} review={submit} setError={setError} onOpenChat={onOpenChat} />
        )}
      </fieldset>
    </div>
  );
}
