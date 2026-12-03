export function legacyPortugalEvidence(messages) {
  if (!Array.isArray(messages)) return '';
  return messages.slice(-24).findLast(message =>
    typeof message?.text === 'string' &&
    /\bserra da estrela\b/i.test(message.text) &&
    (/dibujo|sierra con la estrella/i.test(message.text) ||
      message.from === 'topotina' && /cinco efes/i.test(message.text)))?.text.slice(0, 420) || '';
}

export function createPortugalClient({ channel, cursor, receive, render, legacyEvidence, reconnect }) {
  let channelId;
  let snapshot = {};
  let draft = null;
  let running = null;
  let transmitting = false;
  let notice = '';
  let recoveredText = '';
  let checkedAfterTrip = false;

  function storageKey(id) {
    return 'topotino_portugal_2026:' + id;
  }

  function remember() {
    if (!channelId) return;
    try { localStorage.setItem(storageKey(channelId), JSON.stringify({ snapshot, draft, recoveredText })); }
    catch { /* The current session can still keep the message. */ }
  }

  function selectChannel() {
    const id = channel().channelId;
    if (channelId === id) return;
    channelId = id;
    let cache;
    try { cache = id && JSON.parse(localStorage.getItem(storageKey(id))); }
    catch { /* Start again from the server with a clean view. */ }
    snapshot = cache?.snapshot || {};
    draft = cache?.draft || null;
    recoveredText = cache?.recoveredText || '';
    notice = '';
    checkedAfterTrip = false;
  }

  async function exchange(operation) {
    selectChannel();
    const credentials = channel();
    if (!credentials.channelId || !credentials.recoveryCode) return false;
    if (running) { await running; return controller.active; }
    const now = new Date().toISOString();
    const afterTrip = now > '2026-12-09T01:00:00.000Z';
    if (!snapshot.active && !cursor() && (now < '2026-12-01T22:55:00.000Z' ||
      (afterTrip && checkedAfterTrip))) return false;

    const request = async () => {
      const pending = operation === 'turn' ? draft : null;
      transmitting = Boolean(pending);
      try {
        const status = operation === 'status';
        const evidence = status && !snapshot.active ? legacyEvidence?.() : '';
        const fetchPortugal = (identity) => fetch('/api/portugal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...identity, ...pending, operation, cursor: cursor(), evidence }),
          signal: AbortSignal.timeout(19000)
        });
        let identity = credentials;
        let response = await fetchPortugal(identity);
        if (channel().channelId !== identity.channelId) return;
        if (response.status === 403 && evidence && reconnect) {
          identity = await reconnect(credentials);
          if (!identity) return;
          selectChannel();
          response = await fetchPortugal(identity);
        }
        if (channel().channelId !== identity.channelId) return;
        if (response.status === 409 && pending) {
          recoveredText = pending.action ? '' : pending.text;
          draft = null;
          notice = 'El chat ha cambiado. Podéis volver a enviar vuestro mensaje.';
          remember();
          return;
        }
        if (!response.ok) throw new Error('PORTUGAL_UNAVAILABLE');
        const data = await response.json();
        const { messages = [], stale, stillPaused, directorOnly, ...next } = data;
        snapshot = next;
        checkedAfterTrip = afterTrip;
        notice = '';
        if (pending) {
          draft = null;
          if (stale || stillPaused || directorOnly) {
            recoveredText = pending.action || directorOnly ? '' : pending.text;
            notice = directorOnly ? 'Las indicaciones del director van en la Mesa de viaje.'
              : stillPaused ? 'Guardad el mensaje para cuando retoméis la conversación.'
                : 'El chat ha cambiado. Podéis volver a enviar vuestro mensaje.';
          }
        }
        remember();
        transmitting = false;
        if (messages.length) await receive(messages);
      } catch {
        if (channel().channelId !== credentials.channelId) return;
        if (snapshot.active || cursor()) {
          notice = draft ? 'Mensaje guardado. Volved a enviarlo cuando regrese la señal.'
            : 'No llega señal. Podéis leer los mensajes que ya tenéis.';
        }
      }
    };
    running = request();
    render();
    try { await running; }
    finally { running = null; transmitting = false; render(); }
    return controller.active;
  }

  const controller = {
    get active() { selectChannel(); return Boolean(snapshot.active || cursor()); },
    get actions() { return snapshot.actions || []; },
    get paused() { return Boolean(snapshot.paused); },
    get busy() { return Boolean(running); },
    get notice() { return transmitting ? 'Enviando vuestro mensaje…' : notice; },
    get pending() { return Boolean(draft); },
    takeRecoveredText() {
      if (!recoveredText) return '';
      const text = recoveredText;
      recoveredText = '';
      remember();
      return text;
    },
    refresh() { return exchange('status'); },
    retry() { return draft && exchange('turn'); },
    send(text, action) {
      if (draft) return false;
      if (text.length > 2000) {
        notice = 'El mensaje no cabe entero. Probad a enviarlo en dos partes.';
        render();
        return false;
      }
      recoveredText = '';
      draft = { text, action, revision: snapshot.revision, turnContext: snapshot.turnContext, turnId: crypto.randomUUID() };
      const submitted = draft;
      remember();
      if (running) {
        running.then(() => {
          if (draft === submitted) exchange('turn');
        });
      } else {
        exchange('turn');
      }
      return true;
    }
  };
  return controller;
}
