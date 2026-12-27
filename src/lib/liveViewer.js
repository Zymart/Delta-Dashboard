const RETRY_MS = [1000, 2500, 6000, 12000];
const IDLE_MS = 5 * 60_000;
const FRAME_TIMEOUT_MS = 25_000;
const decoder = new TextDecoder();

function cloneInfo(raw) {
  const pkg = raw?.pkg;
  // Older Cloner versions could send a phone screenshot when no game was running.
  if (typeof pkg !== 'string' || !/^[a-zA-Z]\w*(?:\.\w+)+$/.test(pkg) || pkg.length > 160) return null;
  const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.slice(0, 100) : pkg;
  return {
    pkg,
    label,
    slot: Number(raw.slot) || 0,
    username: typeof raw.username === 'string' ? raw.username.slice(0, 80) : '',
    gameName: typeof raw.gameName === 'string' ? raw.gameName.slice(0, 120) : '',
    status: typeof raw.status === 'string' ? raw.status.slice(0, 60) : '',
  };
}

// Android sends a big-endian JSON header length, the UTF-8 metadata, then one JPEG.
export function readLiveFrame(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 10 || buffer.byteLength > 512 * 1024) return;
  const length = new DataView(buffer).getUint32(0);
  if (!length || length > 4096 || length + 8 > buffer.byteLength) return;
  const bytes = new Uint8Array(buffer, 4 + length);
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return;
  try {
    const info = cloneInfo(JSON.parse(decoder.decode(new Uint8Array(buffer, 4, length))));
    if (info) return { ...info, image: new Blob([bytes], { type: 'image/jpeg' }) };
  } catch {
    // A malformed packet must not replace a good frame.
  }
}

export function viewerUrl(relayUrl, token) {
  const base = new URL(relayUrl);
  if (!['https:', 'wss:'].includes(base.protocol) || base.username || base.password || !token) {
    throw new Error('Invalid live relay address.');
  }
  base.protocol = 'wss:';
  base.pathname = base.pathname.replace(/\/+$/, '') + '/ws/view';
  base.hash = '';
  base.search = new URLSearchParams({ token }).toString();
  return base.href;
}

// Each instance belongs to one mounted key. Every retry gets a new grant and
// endpoint because the bot's tunnel can change while the viewer is open.
export function startLiveViewer({ authorize, onChange, exchange, openSocket = (url) => new WebSocket(url) }) {
  let phase = 'authorizing';
  let deviceLabel = '';
  let focusPkg = '';
  let tiles = new Map();
  let current;
  let watchId;
  let next;
  let stopped = false;
  let retries = 0;
  let lastActivity = Date.now();
  let check;

  function publish(state, error = '') {
    phase = state;
    onChange({
      phase, error, deviceLabel, focusPkg,
      tiles: [...tiles.values()].sort((a, b) => (a.slot || 99) - (b.slot || 99)),
    });
  }

  function releaseWatch() {
    if (!watchId) return;
    // The server also expires abandoned tabs without a close message.
    exchange({ action: 'close', id: watchId }).catch(() => {});
    watchId = null;
  }

  function release() {
    const attempt = current;
    current = null;
    clearTimeout(next);
    if (attempt) {
      attempt.abort.abort();
      const ws = attempt.socket;
      if (ws) {
        ws.onmessage = ws.onclose = ws.onerror = ws.onopen = null;
        try { ws.close(1000, 'Viewer closed'); } catch { /* already closed */ }
      }
    }
    tiles.clear();
    focusPkg = '';
  }

  function finish(state, message) {
    stopped = true;
    clearInterval(check);
    release();
    releaseWatch();
    if (state) publish(state, message);
  }

  function retry(message) {
    release();
    if (retries >= RETRY_MS.length) return finish('error', message);
    next = setTimeout(connect, RETRY_MS[retries++]);
    publish('retrying', message);
  }

  function send(payload) {
    const ws = current?.socket;
    if (ws?.readyState !== 1) return;
    try { ws.send(JSON.stringify(payload)); } catch { retry('The preview connection was interrupted.'); }
  }

  function receive(attempt, data) {
    if (current !== attempt) return;
    const now = Date.now();
    if (typeof data !== 'string') {
      const frame = readLiveFrame(data);
      if (!frame || (!tiles.has(frame.pkg) && tiles.size >= 12)) return;
      tiles.set(frame.pkg, { ...frame, received: now });
      attempt.lastMessage = attempt.lastFrame = now;
      retries = 0;
      publish('live');
      return;
    }
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    receiveStatus(attempt, msg);
  }

  function receiveStatus(attempt, msg) {
    const now = Date.now();
    if (!['status', 'clones', 'pong'].includes(msg?.type)) return;
    attempt.lastMessage = now;
    if (msg.online === false) {
      tiles.clear();
      focusPkg = '';
      attempt.lastFrame = 0;
      publish('waiting');
      return;
    }
    if (msg.type === 'pong') return;
    if (typeof msg.deviceLabel === 'string' && msg.deviceLabel) deviceLabel = msg.deviceLabel;
    if (Array.isArray(msg.clones)) {
      const list = new Map();
      for (const item of msg.clones.slice(0, 12)) {
        const clone = cloneInfo(item);
        if (clone) list.set(clone.pkg, { ...tiles.get(clone.pkg), ...clone });
      }
      tiles = list;
      if (focusPkg && !tiles.has(focusPkg)) {
        focusPkg = '';
        send({ cmd: 'focus', pkg: '' });
        if (current !== attempt) return;
      }
    }
    if (!tiles.size) attempt.lastFrame = 0;
    else if (!attempt.lastFrame) attempt.lastFrame = now;
    publish([...tiles.values()].some((tile) => tile.image) ? 'live' : 'connected');
  }

  // The same-origin fallback requests one recent frame per round trip. Never
  // overlap requests or continue polling after the viewer has closed.
  async function poll(attempt) {
    if (current !== attempt) return;
    try {
      const result = await exchange({
        action: 'watch', id: attempt.id, focusPkg, lastSeq: attempt.lastSeq,
      }, attempt.abort.signal);
      if (current !== attempt) return;
      if (!result?.ok) return finish('error', 'Sign in again to view this device.');
      receiveStatus(attempt, { type: 'clones', online: result.online === true, clones: result.clones || [] });
      if (result.online && result.packet && result.seq !== attempt.lastSeq) {
        if (typeof result.packet !== 'string' || result.packet.length > 175000) throw new Error('Invalid frame');
        const bytes = atob(result.packet);
        const buffer = new Uint8Array(bytes.length);
        for (let i = 0; i < bytes.length; i++) buffer[i] = bytes.charCodeAt(i);
        receive(attempt, buffer.buffer);
        attempt.lastSeq = result.seq;
      }
      next = setTimeout(() => poll(attempt), 2000);
    } catch (error) {
      if (current !== attempt) return;
      if (error?.status && error.status < 500) return finish('error', error.message);
      retry('Could not refresh the game preview.');
    }
  }

  async function connect() {
    if (stopped) return;
    const attempt = { abort: new AbortController(), started: Date.now(), lastMessage: 0, lastFrame: 0 };
    current = attempt;
    publish('authorizing');
    try {
      const auth = await authorize(attempt.abort.signal);
      if (current !== attempt) return;
      if (auth?.authenticated === false) return finish('error', 'Sign in again to view this device.');
      if (!auth?.ok) return finish('error', 'Live preview is unavailable.');
      deviceLabel = auth.deviceLabel || '';
      publish('connecting');
      if (auth.transport === 'https' && exchange) {
        if (!watchId) {
          const bytes = crypto.getRandomValues(new Uint8Array(16));
          watchId = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
        }
        attempt.id = watchId;
        return poll(attempt);
      }
      releaseWatch();
      if (!auth.relayUrl || !auth.token) return finish('error', 'Live preview is unavailable.');
      const ws = openSocket(viewerUrl(auth.relayUrl, auth.token));
      attempt.socket = ws;
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => {
        if (current !== attempt) return;
        attempt.lastPing = Date.now();
        publish('waiting');
      };
      ws.onmessage = (event) => receive(attempt, event.data);
      ws.onerror = () => {
        if (current === attempt) retry('Could not reach the live preview server.');
      };
      ws.onclose = ({ code }) => {
        if (current !== attempt) return;
        if (code === 4003) return finish('error', 'Another viewer replaced this session.');
        if (code === 4004) return retry('Your viewing session expired.');
        retry(code === 4001 ? 'The relay could not authorize this preview.' : 'The preview connection was interrupted.');
      };
    } catch (error) {
      if (current !== attempt) return;
      if (error?.status && error.status < 500) return finish('error', error.message);
      retry(error?.status ? error.message : 'Could not connect to the preview server.');
    }
  }

  check = setInterval(() => {
    const now = Date.now();
    if (now - lastActivity >= IDLE_MS) return finish('paused');
    const attempt = current;
    if (!attempt) return;
    if (!attempt.lastMessage && now - attempt.started > 15000) return retry('The preview server did not respond.');
    if (attempt.lastMessage && now - attempt.lastMessage > 46000) return retry('The preview connection went quiet.');
    if (attempt.lastFrame && now - attempt.lastFrame > FRAME_TIMEOUT_MS) {
      return retry('No game frames arrived. Open a clone in the Cloner’s Live Dashboard.');
    }
    if (attempt.socket && now - attempt.lastPing >= 18000) {
      attempt.lastPing = now;
      send({ cmd: 'ping' });
    }
  }, 1000);
  next = setTimeout(connect, 0);
  return {
    close: () => finish(),
    pause: () => { if (!stopped) finish('paused'); },
    activity: () => { lastActivity = Date.now(); },
    focus(pkg) {
      if (stopped || !current || (pkg && !tiles.has(pkg))) return;
      lastActivity = Date.now();
      focusPkg = pkg;
      publish(phase);
      send({ cmd: 'focus', pkg });
    },
  };
}
