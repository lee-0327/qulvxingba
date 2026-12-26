(() => {
  "use strict";

  const key = "qingji-trip-ai-history-v1";
  const maxSerializedChars = 420_000;
  const maxConversations = 96;
  const maxConversationsPerTrip = 12;
  const maxMessages = 24;
  const maxActions = 32;
  const maxImages = 4;
  const maxCents = 99_999_999_999;
  const receiptDatabase = "qingji-trip-ai-receipts-v1";
  const receiptStore = "drafts";
  const maxDraftReceipts = 64;
  const draftMemory = new Map();
  const privateTokens = /\b(?:sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._~-]{12,}|(?:api[_-]?key|access[_-]?token|password)\s*[:=]\s*["']?[A-Za-z0-9._~+/=-]{8,})/gi;
  const mediaData = /data:(?:image|audio|video)\/[^,\s]*,[^\s]*/gi;
  const credentialParam = /^(?:api[_-]?key|access[_-]?token|password|authorization)$/i;
  const fields = {
    itinerary: {title: 70, date: 10, time: 5, category: 10, place: 40, notes: 400},
    restaurant: {name: 48, city: 24, address: 120, dishes: 160, notes: 400, link: 1000},
    expense: {title: 70, date: 10, category: 10, place: 24}
  };
  const itineraryKinds = ["交通", "住宿", "游玩", "用餐", "其他"];
  const expenseCategories = ["餐饮", "住宿", "交通", "门票", "购物", "日用", "其他"];
  const imageStatuses = new Set(["identified", "needs_review", "not_transaction", "unreadable"]);

  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function validId(value) {
    return typeof value === "string" && value.length <= 256 && Boolean(value.trim())
      && !/[\u0000-\u001f\u007f]/.test(value);
  }

  function validReceiptId(value) {
    return typeof value === "string" && /^ai-[a-z0-9-]{10,76}$/.test(value);
  }

  function normalizeReceiptRefs(value) {
    const refs = new Map();
    if (!Array.isArray(value)) return refs;
    for (const ref of value.slice(0, maxActions)) {
      if (!isRecord(ref) || !Number.isInteger(ref.index) || ref.index < 0 || ref.index >= maxActions
        || !validReceiptId(ref.id) || refs.has(ref.index)) continue;
      refs.set(ref.index, ref.id);
    }
    return refs;
  }

  let openingReceipts;

  function openReceipts() {
    if (!globalThis.indexedDB) return Promise.reject(new Error("Draft receipt storage is unavailable."));
    if (openingReceipts) return openingReceipts;
    openingReceipts = new Promise((resolve, reject) => {
      const request = indexedDB.open(receiptDatabase, 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(receiptStore, {keyPath: "id"});
        store.createIndex("created", "created");
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          openingReceipts = undefined;
        };
        resolve(database);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      openingReceipts = undefined;
      throw error;
    });
    return openingReceipts;
  }

  function withinTime(promise, milliseconds, fallback) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(fallback), milliseconds);
      const finish = (value) => {
        clearTimeout(timer);
        resolve(value);
      };
      promise.then(finish, () => finish(fallback));
    });
  }

  async function putReceipts(records) {
    const database = await openReceipts();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(receiptStore, "readwrite");
      const store = transaction.objectStore(receiptStore);
      try {
        for (const record of records) store.put(record);
      } catch (error) {
        transaction.abort();
        reject(error);
        return;
      }
      let kept = 0;
      const request = store.index("created").openKeyCursor(null, "prev");
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        kept++;
        if (kept > maxDraftReceipts) store.delete(cursor.primaryKey);
        cursor.continue();
      };
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = transaction.onerror;
    });
  }

  async function keepReceipts(tripId, byImage) {
    if (!validId(tripId) || !globalThis.TravelReceipts || !byImage.size) return [];
    const created = Date.now();
    const records = [];
    const refs = [];
    for (const [imageIndex, photo] of byImage) {
      const receipt = globalThis.TravelReceipts.normalize(photo);
      if (!receipt) continue;
      const source = globalThis.crypto?.randomUUID?.() || `${created.toString(36)}-${Math.random().toString(36).slice(2)}`;
      const id = `ai-${source}`;
      const record = {id, tripId, receipt, created};
      records.push(record);
      refs.push({imageIndex, id});
      draftMemory.set(id, record);
      if (draftMemory.size > 8) draftMemory.delete(draftMemory.keys().next().value);
    }
    if (records.length) await withinTime(putReceipts(records), 800);
    return refs;
  }

  async function readReceipt(tripId, id) {
    if (!validId(tripId) || !validReceiptId(id) || !globalThis.TravelReceipts) return null;
    const match = (record) => record?.tripId === tripId ? globalThis.TravelReceipts.normalize(record.receipt) : null;
    if (draftMemory.has(id)) return match(draftMemory.get(id));
    return withinTime(openReceipts().then((database) => new Promise((resolve, reject) => {
      const request = database.transaction(receiptStore).objectStore(receiptStore).get(id);
      request.onsuccess = () => resolve(match(request.result));
      request.onerror = () => reject(request.error);
    })), 1500, null);
  }

  function timestamp(value) {
    const ms = typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) ? Date.parse(value) : value;
    return Number.isSafeInteger(ms) && ms >= 0 && ms <= 8.64e15 ? ms : null;
  }

  function text(value, limit) {
    return typeof value === "string" ? value.slice(0, limit)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
      .replace(privateTokens, "[已隐藏]").replace(mediaData, "[媒体已省略]") : "";
  }

  function date(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return "";
    const calendar = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(calendar.getTime()) && calendar.toISOString().slice(0, 10) === value ? value : "";
  }

  function link(value) {
    if (value.includes("[已隐藏]")) return "";
    try {
      const url = new URL(value);
      const parameters = [...url.searchParams.keys(), ...new URLSearchParams(url.hash.slice(1)).keys()];
      return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password
        && url.href.length <= fields.restaurant.link && !parameters.some((name) => credentialParam.test(name)) ? url.href : "";
    } catch {
      return "";
    }
  }

  function normalizeAction(action) {
    if (!isRecord(action) || !Object.hasOwn(fields, action.kind)) return null;
    const {kind} = action;
    const result = {kind};
    for (const [name, limit] of Object.entries(fields[kind])) result[name] = text(action[name], limit);
    if (Number.isInteger(action.imageIndex) && action.imageIndex >= 1 && action.imageIndex <= 4) result.imageIndex = action.imageIndex;
    const dateLabel = text(action.dateLabel, 64).trim();
    if (dateLabel) result.dateLabel = dateLabel;
    if (kind === "restaurant") {
      result.link = link(result.link);
    } else {
      result.date = date(result.date);
    }
    if (kind === "itinerary") {
      result.time = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(result.time) ? result.time : "";
      result.category = result.category === "餐饮" ? "用餐" : itineraryKinds.includes(result.category) ? result.category : "";
    }
    if (kind === "expense") {
      const amount = action.amountCents;
      result.amountCents = Number.isSafeInteger(amount) && amount > 0 && amount <= maxCents ? amount : null;
      result.category = expenseCategories.includes(result.category) ? result.category : "其他";
    }
    return result;
  }

  function normalizeImageResults(value) {
    if (!Array.isArray(value)) return [];
    const results = new Map();
    for (const result of value.slice(0, maxImages)) {
      if (!isRecord(result) || !Number.isInteger(result.imageIndex) || result.imageIndex < 1
        || result.imageIndex > maxImages || !imageStatuses.has(result.status) || results.has(result.imageIndex)) continue;
      const {imageIndex, status} = result;
      results.set(imageIndex, {imageIndex, status, reason: text(result.reason, 160).trim()});
    }
    return [...results.values()].sort((a, b) => a.imageIndex - b.imageIndex);
  }

  function normalizeHighlights(value) {
    if (!Array.isArray(value)) return [];
    return value.slice(0, 12).flatMap((entry) => {
      if (!isRecord(entry)) return [];
      const label = text(entry.label, 100).trim();
      const amount = text(entry.value, 160).trim();
      if (!label || !amount) return [];
      const tone = ["positive", "negative", "neutral"].includes(entry.tone) ? entry.tone : "neutral";
      return [{label, value: amount, tone}];
    });
  }

  function normalizeMessage(entry) {
    if (!isRecord(entry) || entry.sent === false || entry.pending === true || entry.unsent === true) return null;
    const {role} = entry;
    if (role != null && role !== "user" && role !== "assistant") return null;
    if (entry.user != null && (typeof entry.user !== "boolean" || (role && entry.user !== (role === "user")))) return null;
    const user = role === "user" || entry.user === true;
    const message = {user, text: text(entry.text, user ? 4000 : 600)};
    if (role) message.role = role;

    if (user) {
      const count = Number.isInteger(entry.imageCount) ? entry.imageCount : (Array.isArray(entry.images) ? entry.images.length : undefined);
      if (count >= 0 && count <= maxImages) message.imageCount = count;
      return message.text.trim() || message.imageCount ? message : null;
    }

    const actions = Array.isArray(entry.actions) ? entry.actions.slice(0, maxActions) : [];
    const saved = new Set(Array.isArray(entry.savedIndices) ? entry.savedIndices.slice(0, maxActions) : []);
    const automatic = new Map(Array.isArray(entry.autoSaved) ? entry.autoSaved.slice(0, maxActions)
      .filter((item) => isRecord(item) && Number.isInteger(item.index) && validId(item.id))
      .map(({index, id}) => [index, id]) : []);
    const imageResults = normalizeImageResults(entry.imageResults);
    if (imageResults.length) message.imageResults = imageResults;
    const highlights = normalizeHighlights(entry.highlights);
    if (highlights.length) message.highlights = highlights;
    const receiptIds = normalizeReceiptRefs(entry.receiptRefs);
    message.actions = [];
    message.savedIndices = [];
    const autoSaved = [];
    const receiptRefs = [];
    for (const [index, action] of actions.entries()) {
      const draft = normalizeAction(action);
      if (!draft) continue;
      if (saved.has(index)) message.savedIndices.push(message.actions.length);
      if (draft.kind === "expense" && automatic.has(index)) {
        autoSaved.push({index: message.actions.length, id: automatic.get(index)});
      }
      if (draft.kind === "expense" && receiptIds.has(index)) {
        receiptRefs.push({index: message.actions.length, id: receiptIds.get(index)});
      }
      message.actions.push(draft);
    }
    if (autoSaved.length) message.autoSaved = autoSaved;
    if (receiptRefs.length) message.receiptRefs = receiptRefs;
    return message.text.trim() || message.actions.length || imageResults.length ? message : null;
  }

  function normalizeConversation(tripId, value) {
    if (!validId(tripId) || !isRecord(value) || !validId(value.id) || !Array.isArray(value.history)) return null;
    const updatedAt = timestamp(value.updatedAt);
    if (updatedAt === null) return null;
    const history = value.history.slice(-maxMessages).map(normalizeMessage).filter(Boolean);
    return history.length ? {tripId, id: value.id, updatedAt, history} : null;
  }

  function bounded(items) {
    const counts = new Map();
    const idsByTrip = new Map();
    const result = [];
    let chars = JSON.stringify({version: 1, items: []}).length;
    for (const item of items.sort((a, b) => b.updatedAt - a.updatedAt)) {
      const count = counts.get(item.tripId) || 0;
      const ids = idsByTrip.get(item.tripId) || new Set();
      if (count >= maxConversationsPerTrip || ids.has(item.id)) continue;
      const nextChars = chars + JSON.stringify(item).length + (result.length ? 1 : 0);
      if (result.length === maxConversations || nextChars > maxSerializedChars) break;
      result.push(item);
      chars = nextChars;
      counts.set(item.tripId, count + 1);
      ids.add(item.id);
      idsByTrip.set(item.tripId, ids);
    }
    return result;
  }

  function load() {
    const stored = localStorage.getItem(key);
    if (!stored || stored.length > maxSerializedChars) return [];
    let data;
    try { data = JSON.parse(stored); } catch { return []; }
    if (data?.version !== 1 || !Array.isArray(data.items)) return [];
    return bounded(data.items.map((item) => normalizeConversation(item?.tripId, item)).filter(Boolean));
  }

  function list(tripId) {
    if (!validId(tripId)) return [];
    try {
      return load().filter((item) => item.tripId === tripId)
        .map(({id, updatedAt, history}) => ({id, updatedAt, history}));
    } catch {
      return [];
    }
  }

  function save(tripId, value) {
    try {
      const conversation = normalizeConversation(tripId, value);
      if (!conversation) return false;
      const stored = load();
      const matches = (item) => item.tripId === tripId && item.id === conversation.id;
      const previous = stored.find(matches);
      if (previous && previous.updatedAt > conversation.updatedAt) return true;
      const items = bounded([conversation, ...stored.filter((item) => !matches(item))]);
      if (!items.includes(conversation)) return false;
      localStorage.setItem(key, JSON.stringify({version: 1, items}));
      return true;
    } catch {
      return false;
    }
  }

  globalThis.TravelAIHistory = Object.freeze({list, save, maxMessages, normalizeImageResults, normalizeHighlights, keepReceipts, readReceipt});
})();
