(() => {
  "use strict";

  const legacyKey = "qingji-trip-ledger-v1";
  const databaseName = legacyKey;
  const storeName = "state";
  const recordKey = "ledger";
  const sentinel = '{"migration":"indexeddb"}';
  const signalKey = "qingji-trip-ledger-change-v1";
  const listeners = new Set();
  let initializing;
  let database;
  let mode;
  let empty;
  let validate;
  let channel;

  const legacyValue = () => globalThis.localStorage.getItem(legacyKey);

  function storageError(message) {
    const error = new Error(message);
    error.name = "LedgerStorageError";
    return error;
  }

  function missingLedger() {
    return storageError("这个浏览器曾迁移账本，但暂时无法读取账本数据库。请在原来的浏览器窗口重试。");
  }

  function legacyConflict() {
    return storageError("检测到旧版页面上的账本发生了变化。两份数据均已保留，请关闭其他旧版页面后重试。");
  }

  function legacyState(value) {
    if (value === sentinel) throw missingLedger();
    return validate(value === null ? empty() : JSON.parse(value));
  }

  function isUnavailable(error) {
    return ["SecurityError", "NotSupportedError", "NotAllowedError", "InvalidStateError"].includes(error?.name);
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const factory = globalThis.indexedDB;
      if (typeof factory?.open !== "function") {
        reject(new DOMException("IndexedDB is unavailable", "NotSupportedError"));
        return;
      }
      const request = factory.open(databaseName, 1);
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        reject(storageError("账本数据库正在其他窗口中使用。请关闭其他旅行账本页面后重试。"));
      };
      request.onupgradeneeded = () => {
        if (blocked) request.transaction.abort();
        else request.result.createObjectStore(storeName);
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const connection = request.result;
        if (blocked || !connection.objectStoreNames.contains(storeName)) {
          connection.close();
          reject(missingLedger());
          return;
        }
        connection.onversionchange = () => connection.close();
        resolve(connection);
      };
    });
  }

  function transact(kind, visit) {
    return new Promise((resolve, reject) => {
      const transaction = kind === "readwrite"
        ? database.transaction(storeName, kind, {durability: "strict"})
        : database.transaction(storeName, kind);
      const store = transaction.objectStore(storeName);
      let result;
      let failure;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure ?? transaction.error ?? storageError("账本数据库操作没有完成，请重试。"));

      const finish = (value) => { result = value; };
      const put = (record) => store.put(record, recordKey);
      const read = (callback) => {
        const request = store.get(recordKey);
        request.onsuccess = () => {
          try {
            callback(request.result);
          } catch (error) {
            failure = error;
            transaction.abort();
          }
        };
      };
      read((record) => visit({record, put, read, finish}));
    });
  }

  function ensureSentinel(value) {
    if (value === sentinel) return;
    if (value !== null) throw legacyConflict();
    globalThis.localStorage.setItem(legacyKey, sentinel);
  }

  async function migrate() {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const ready = await transact("readwrite", ({record, put, finish}) => {
        const value = legacyValue();
        if (record && !record.pending) {
          const state = validate(record.state);
          ensureSentinel(value);
          finish({state});
          return;
        }
        if (value === sentinel) {
          if (!record) throw missingLedger();
          const state = validate(record.state);
          put({state});
          finish({state});
          return;
        }
        if (value === null && record?.pending === "legacy") throw legacyConflict();
        const state = legacyState(value);
        const pending = value === null ? "empty" : "legacy";
        if (record?.pending !== pending || JSON.stringify(record.state) !== JSON.stringify(state)) {
          put({state, pending});
          return;
        }
        // A prior transaction already committed this copy before we free legacy storage.
        if (legacyValue() !== value) return;
        globalThis.localStorage.setItem(legacyKey, sentinel);
        put({state});
        finish({state});
      });
      if (ready) return ready.state;
    }
    throw legacyConflict();
  }

  async function initialize() {
    if (!database) {
      try {
        database = await openDatabase();
      } catch (error) {
        if (!isUnavailable(error)) throw error;
        const state = legacyState(legacyValue());
        mode = "legacy";
        return state;
      }
    }
    const state = await migrate();
    mode = "indexeddb";
    return state;
  }

  async function init({empty: emptyState, validate: validateState}) {
    if (mode) return read();
    if (!initializing) {
      empty = emptyState;
      validate = validateState;
      initializing = initialize().finally(() => { initializing = undefined; });
    }
    return initializing;
  }

  async function waitForInit() {
    if (initializing) await initializing;
    if (!mode) throw storageError("账本还没载入，请关闭这个窗口后重试。");
  }

  function readCanonical(record) {
    if (!record || record.pending) throw missingLedger();
    const state = validate(record.state);
    ensureSentinel(legacyValue());
    return state;
  }

  async function read() {
    await waitForInit();
    if (mode === "legacy") return legacyState(legacyValue());
    return transact("readonly", ({record, finish}) => finish(readCanonical(record)));
  }

  function apply(mutate, state) {
    const outcome = mutate(state);
    if (typeof outcome?.then === "function") {
      Promise.resolve(outcome).catch(() => {});
      throw new TypeError("Ledger changes must be synchronous.");
    }
    return outcome !== false;
  }

  function observersChanged() {
    for (const listener of listeners) listener();
  }

  function storageChanged(event) {
    if (event.key === null || event.key === legacyKey || event.key === signalKey) observersChanged();
  }

  function connectChannel() {
    if (channel || typeof globalThis.BroadcastChannel !== "function") return;
    try {
      channel = new BroadcastChannel(databaseName);
      channel.onmessage = (event) => {
        if (event.data === "changed") observersChanged();
      };
    } catch { /* Storage events can signal tabs without BroadcastChannel. */ }
  }

  function announce() {
    connectChannel();
    if (channel) {
      try {
        channel.postMessage("changed");
        return;
      } catch { /* Send a storage event instead. */ }
    }
    try {
      globalThis.localStorage.setItem(signalKey, `${Date.now()}-${Math.random()}`);
    } catch { /* The database commit has already succeeded. */ }
  }

  async function update(mutate) {
    await waitForInit();
    if (mode === "legacy") {
      const value = legacyValue();
      const state = legacyState(value);
      if (!apply(mutate, state)) return {changed: false, state: legacyState(legacyValue())};
      const next = validate(state);
      const serialized = JSON.stringify(next);
      if (legacyValue() !== value) throw legacyConflict();
      globalThis.localStorage.setItem(legacyKey, serialized);
      return {changed: true, state: next};
    }
    const result = await transact("readwrite", ({record, put, read, finish}) => {
      const state = readCanonical(record);
      if (!apply(mutate, state)) {
        read((current) => finish({changed: false, state: readCanonical(current)}));
        return;
      }
      const next = validate(state);
      put({state: next});
      finish({changed: true, state: next});
    });
    if (result.changed) announce();
    return result;
  }

  function subscribe(listener) {
    if (!listeners.size) globalThis.addEventListener("storage", storageChanged);
    listeners.add(listener);
    connectChannel();
    return () => {
      listeners.delete(listener);
      if (!listeners.size) globalThis.removeEventListener("storage", storageChanged);
    };
  }

  globalThis.TravelLedgerStorage = Object.freeze({init, read, update, subscribe});
})();
