import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  ChevronDown,
  Copy,
  ImagePlus,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { request } from '../lib/api';
import { compressImageFile } from '../lib/imageUtils';
import Dialog from './Dialog';

const pesos = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  trailingZeroDisplay: 'stripIfInteger',
});
const colors = ['#ff9494', '#a8bcff', '#f2bd73', '#79dec3', '#c49bff', '#f4a3c9'];
function Seller({ store }) {
  const color = colors[store.owner.charCodeAt(0) % colors.length];
  return (
    <span className="seller">
      <span className="avatar" style={{ color, background: color + '20' }}>
        {store.owner[0].toUpperCase()}
      </span>
      <span className="truncate">{store.owner}</span>
    </span>
  );
}

function Stock({ value }) {
  return (
    <span className={'stock' + (value ? '' : ' sold')}>
      {value ? value.toLocaleString() + ' in stock' : 'Sold out'}
    </span>
  );
}

function StoreForm({ store, save, cancel }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    try {
      await save({ action: 'saveStore', ...fields });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <form className="editor" onSubmit={submit}>
      <label>
        Store name
        <input
          className="field"
          name="name"
          placeholder="Name your store"
          required
          maxLength={60}
          defaultValue={store?.name}
        />
      </label>
      <label>
        Store description <span className="muted">(optional)</span>
        <textarea
          className="field"
          rows="4"
          name="description"
          placeholder="What do you sell?"
          maxLength={500}
          defaultValue={store?.description}
        />
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="btn" onClick={cancel} disabled={busy}>
          Cancel
        </button>
        <button className="btn primary" disabled={busy}>
          {busy ? 'Saving…' : store ? 'Save changes' : 'Create store'}
        </button>
      </div>
    </form>
  );
}

async function prepare(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw Error('Choose a JPG, PNG or WebP file.');
  for (const width of [1440, 1080, 800]) {
    const result = await compressImageFile(file, {
      maxWidth: width,
      maxHeight: width,
      quality: 0.84,
      forceJpeg: true,
    });
    if (result.length <= 900000) return result;
  }
  throw Error('Choose a smaller image.');
}

function PostForm({ post, save, cancel }) {
  const [banner, setBanner] = useState(post?.banner || '');
  const [images, setImages] = useState(post?.images || []);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [deleting, confirmDelete] = useState(false);
  const warning = useRef(null);
  const bannerPicker = useRef(null);
  const galleryPicker = useRef(null);
  useEffect(() => {
    if (error) warning.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);
  async function pick(e, cover) {
    const files = Array.from(e.target.files);
    e.target.value = '';
    if (!files.length) return;
    if (!cover && files.length + images.length > 3) {
      setError('Use up to 3 product images.');
      return;
    }
    setBusy('Processing…');
    setError('');
    try {
      if (cover) setBanner(await prepare(files[0]));
      else {
        const added = [];
        for (const file of files) added.push(await prepare(file));
        setImages((prev) => prev.concat(added));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (!banner) {
      setError('Add a product banner.');
      return;
    }
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    setError('');
    setBusy('Saving…');
    try {
      await save(
        deleting
          ? { action: 'deletePost', id: post.id }
          : {
              action: 'savePost',
              id: post?.id,
              ...fields,
              price: Number(fields.price),
              stock: Number(fields.stock),
              banner,
              images,
            },
      );
    } catch (err) {
      setError(err.message);
      setBusy('');
    }
  }
  return (
    <Dialog title={post ? 'Edit post' : 'New post'} close={cancel} wide busy={!!busy}>
      <form className="editor" onSubmit={submit}>
        <div className="post-columns">
          <div className="space-y-4">
            <div>
              Product banner
              <input
                hidden
                type="file"
                accept="image/png,image/jpeg,image/webp"
                ref={bannerPicker}
                onChange={(e) => pick(e, true)}
              />
              <button
                type="button"
                disabled={!!busy}
                className="upload banner"
                onClick={() => bannerPicker.current.click()}
              >
                {banner && <img src={banner} alt="Banner preview" />}
                <span>
                  <ImagePlus size={20} />
                  {banner ? 'Replace banner' : 'Upload banner'}
                </span>
              </button>
            </div>
            <div>
              Product images <span className="muted">{images.length} / 3</span>
              <input
                hidden
                type="file"
                multiple
                ref={galleryPicker}
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => pick(e, false)}
              />
              <div className="thumbs">
                {images.map((src, i) => (
                  <div key={i} className="relative">
                    <img src={src} alt={'Product image ' + (i + 1)} />
                    <button
                      type="button"
                      aria-label={'Remove image ' + (i + 1)}
                      className="remove"
                      disabled={!!busy}
                      onClick={() => setImages(images.filter((_, j) => j !== i))}
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
                {images.length < 3 && (
                  <button
                    type="button"
                    className="upload"
                    aria-label="Add product images"
                    onClick={() => galleryPicker.current.click()}
                    disabled={!!busy}
                  >
                    <Plus size={21} />
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="space-y-4">
            <label>
              Product name
              <input
                name="name"
                className="field"
                defaultValue={post?.name}
                placeholder="Product name"
                maxLength={100}
                required
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label>
                Price (₱)
                <input
                  className="field"
                  name="price"
                  type="number"
                  defaultValue={post?.price}
                  min="0"
                  step="0.01"
                  max="99999999.99"
                  placeholder="0.00"
                  required
                />
              </label>
              <label>
                Stock
                <input
                  className="field"
                  name="stock"
                  type="number"
                  defaultValue={post?.stock}
                  min="0"
                  max="999999"
                  step="1"
                  placeholder="0"
                  required
                />
              </label>
            </div>
            <label>
              Description
              <textarea
                name="description"
                className="field"
                rows="5"
                maxLength={3000}
                required
                placeholder="Describe your product"
                defaultValue={post?.description}
              />
            </label>
          </div>
        </div>
        {error && (
          <p role="alert" ref={warning} className="error">
            {error}
          </p>
        )}
        {deleting ? (
          <div className="form-actions">
            <span className="mr-auto">Delete this post permanently?</span>
            <button className="btn" type="button" onClick={() => confirmDelete(false)} disabled={!!busy}>
              Keep post
            </button>
            <button className="btn primary" type="submit" formNoValidate disabled={!!busy}>
              Delete post
            </button>
          </div>
        ) : (
          <div className="form-actions">
            {post && (
              <button
                type="button"
                className="btn plain error mr-auto"
                onClick={() => confirmDelete(true)}
                disabled={!!busy}
              >
                <Trash2 size={16} />
                Delete
              </button>
            )}
            <button type="button" className="btn" onClick={cancel} disabled={!!busy}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={!!busy}>
              {busy || (post ? 'Save changes' : 'Publish post')}
            </button>
          </div>
        )}
      </form>
    </Dialog>
  );
}

function Details({ post, store, close, visit, edit }) {
  const [current, select] = useState(0);
  const [copied, setCopied] = useState(false);
  const [zoom, setZoom] = useState(false);
  const pictures = [post.banner, ...post.images];
  return (
    <Dialog title="Product details" close={close} wide>
      <div className="post-columns detail">
        <div>
          <button
            className="block w-full cursor-zoom-in"
            aria-label="Enlarge image"
            onClick={() => setZoom(true)}
          >
            <img className="main-image" src={pictures[current]} alt={post.name} />
          </button>
          {zoom && (
            <Dialog wide title={post.name} close={() => setZoom(false)}>
              <img className="mx-auto max-h-[78dvh] object-contain" src={pictures[current]} alt={post.name} />
            </Dialog>
          )}
          {pictures.length > 1 && (
            <div className="thumbs">
              {pictures.map((url, i) => (
                <button key={i} aria-pressed={current === i} onClick={() => select(i)}>
                  <img src={url} alt={i === 0 ? 'Banner' : 'Product photo ' + i} />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <h2 className="page-title">{post.name}</h2>
          <div className="bar">
            <b className="price">{pesos.format(post.price)}</b>
            <Stock value={post.stock} />
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">{post.description}</p>
          <div className="bar border-t border-white/10 pt-4">
            <Seller store={store} />
            {store.username && (
              <button
                className="btn min-w-0"
                title="Copy Discord username"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(store.username);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                <span className="truncate">@{store.username}</span>
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
            )}
          </div>
          <div className="bar">
            <button className="btn min-w-0" onClick={visit}>
              <Store size={17} />
              <span className="truncate">{store.name}</span>
            </button>
            {edit && (
              <button className="btn primary" onClick={edit}>
                <Pencil size={16} />
                Edit post
              </button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

export default function Marketplace({ mine, authenticated, navigate }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [modal, open] = useState(null);
  const [storeId, visit] = useState('');
  const [query, search] = useState('');
  const [available, filter] = useState(false);
  const [sort, order] = useState('Newest');
  const [list, toggle] = useState(false);
  const version = useRef(0);
  async function load() {
    const id = ++version.current;
    try {
      const next = await request('marketplace');
      if (id === version.current) {
        setData(next);
        setError('');
      }
    } catch (err) {
      if (id === version.current) setError(err.message);
    }
  }
  useEffect(() => {
    load();
    const refresh = () => {
      if (!document.hidden) load();
    };
    window.addEventListener('focus', refresh);
    return () => {
      version.current++;
      window.removeEventListener('focus', refresh);
    };
  }, []);
  function reset() {
    search('');
    filter(false);
    order('Newest');
  }
  useEffect(() => {
    reset();
    visit('');
    open(null);
  }, [mine]);

  async function save(payload) {
    const { store, post } = await request('marketplace', payload);
    version.current++;
    setData((prev) => {
      if (store)
        return { ...prev, myStore: store, stores: [store, ...prev.stores.filter((s) => s.id !== store.id)] };
      const posts = prev.posts.filter((p) => p.id !== payload.id);
      return { ...prev, posts: post ? [post, ...posts] : posts };
    });
    open(null);
    reset();
    setError('');
    if (!mine) navigate('/my-store');
    load();
  }
  const close = () => open(null);
  if (!data)
    return (
      <div className="empty">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="btn" onClick={load}>
              Try again
            </button>
          </>
        ) : (
          'Loading marketplace…'
        )}
      </div>
    );
  const { myStore, stores, posts } = data;
  const byId = new Map(stores.map((s) => [s.id, s]));
  const store = mine ? myStore : byId.get(storeId);
  const newPost = () => open({ type: 'post' });
  if (mine && !myStore)
    return (
      <>
        <h1 className="page-title">Create store</h1>
        <div className="relife-card max-w-lg rounded-2xl">
          <StoreForm save={save} cancel={() => navigate('/marketplace')} />
        </div>
      </>
    );
  const term = query.toLowerCase().trim();
  const visible = posts.filter((p) => {
    const seller = byId.get(p.storeId);
    return (
      seller &&
      (!store || p.storeId === store.id) &&
      (!available || p.stock > 0) &&
      [p.name, seller.name, seller.owner, seller.username].some((v) => v.toLowerCase().includes(term))
    );
  });
  if (sort !== 'Newest') visible.sort((a, b) => (sort === 'Price ↑' ? a.price - b.price : b.price - a.price));
  const selected = modal?.post;
  const manage = store && store.id === myStore?.id;
  return (
    <>
      {store && !mine && (
        <button
          className="link"
          onClick={() => {
            visit('');
            reset();
          }}
        >
          <ArrowLeft size={16} />
          Marketplace
        </button>
      )}
      <div className="bar">
        <h1 className="page-title">{store?.name || 'Marketplace'}</h1>
        <div className="flex flex-wrap gap-2">
          {manage && (
            <button className="btn" onClick={() => open({ type: 'store' })}>
              <Pencil size={16} />
              Edit store
            </button>
          )}
          {(!store || manage) &&
            (myStore ? (
              <button className="btn primary" onClick={newPost}>
                <Plus size={18} />
                New post
              </button>
            ) : (
              <button
                className="btn primary"
                onClick={
                  authenticated ? () => navigate('/my-store') : () => navigate('/login?next=/my-store')
                }
              >
                <Plus size={18} />
                Create store
              </button>
            ))}
        </div>
      </div>
      {store && (
        <div className="space-y-3">
          <Seller store={store} />
          {store.description && (
            <p className="whitespace-pre-wrap text-sm text-zinc-300">{store.description}</p>
          )}
        </div>
      )}
      {error && (
        <div className="notice error">
          {error}
          <button onClick={load}>Refresh</button>
        </div>
      )}
      {posts.length > 0 && (!store || posts.some((p) => p.storeId === store.id)) && (
        <div className="tools">
          <label className="search">
            <Search size={18} />
            <input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder={store ? 'Search this store' : 'Search products or sellers'}
              aria-label="Search products or sellers"
            />
          </label>
          <button className="filter" onClick={() => filter(!available)} aria-pressed={available}>
            <i />
            In stock
          </button>
          <label className="sort">
            <ArrowUpDown size={16} />
            <select value={sort} onChange={(e) => order(e.target.value)} aria-label="Sort posts">
              <option>Newest</option>
              <option value="Price ↑">Price low to high</option>
              <option value="Price ↓">Price high to low</option>
            </select>
            <ChevronDown size={15} />
          </label>
          <div className="switch">
            <button aria-label="Grid view" aria-pressed={!list} onClick={() => toggle(false)}>
              <LayoutGrid size={17} />
            </button>
            <button aria-label="List view" aria-pressed={list} onClick={() => toggle(true)}>
              <List size={19} />
            </button>
          </div>
        </div>
      )}
      {visible.length ? (
        <div className={list ? 'listings list-layout' : 'listings'}>
          {visible.map((p) => (
            <article className="listing" key={p.id}>
              <button className="listing-body" onClick={() => open({ type: 'detail', post: p })}>
                <img className="cover" src={p.banner} alt="" loading="lazy" />
                <span className="listing-info">
                  <strong className="listing-title" title={p.name}>
                    {p.name}
                  </strong>
                  <Seller store={byId.get(p.storeId)} />
                  <span className="bar">
                    <b className="price">{pesos.format(p.price)}</b>
                    <Stock value={p.stock} />
                  </span>
                </span>
              </button>
              {manage && (
                <button
                  className="edit-post"
                  aria-label={'Edit ' + p.name}
                  onClick={() => open({ type: 'post', post: p })}
                >
                  <Pencil size={16} />
                  Edit
                </button>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="empty">
          <ShoppingBag size={30} />
          {term || available ? (
            <>
              <p>No matching posts</p>
              <button className="btn" onClick={reset}>
                Clear filters
              </button>
            </>
          ) : (
            <>
              <p>No posts yet</p>
              {manage && (
                <button className="btn" onClick={newPost}>
                  Add your first product
                </button>
              )}
            </>
          )}
        </div>
      )}
      {modal?.type === 'store' && (
        <Dialog title="Edit store" close={close}>
          <StoreForm store={myStore} cancel={close} save={save} />
        </Dialog>
      )}
      {modal?.type === 'post' && <PostForm post={selected} cancel={close} save={save} />}
      {modal?.type === 'detail' && (
        <Details
          post={selected}
          store={byId.get(selected.storeId)}
          close={close}
          visit={() => {
            close();
            reset();
            visit(selected.storeId);
            window.scrollTo(0, 0);
          }}
          edit={myStore?.id === selected.storeId ? () => open({ type: 'post', post: selected }) : null}
        />
      )}
    </>
  );
}
