(() => {
  "use strict";

  const seenKey = "qingji-trip-release-seen";
  const autoCheckInterval = 120000;
  const requestTimeout = 8000;
  const element = (id) => document.getElementById(id);
  const validVersion = (value) => Number.isSafeInteger(value) && value > 0;

  function embeddedRelease() {
    try {
      const release = JSON.parse(element("app-release")?.textContent || "null");
      if (!validVersion(release?.version) || typeof release.date !== "string"
        || !/^\d{4}-\d{2}-\d{2}$/.test(release.date) || !Array.isArray(release.notes)
        || !release.notes.every((note) => typeof note === "string")) return null;
      return release;
    } catch {
      return null;
    }
  }

  function releaseFeed() {
    const path = document.querySelector('meta[name="trip-release-feed"]')?.content.trim() || "";
    if (!/^(?:\.\/)?release\.json$/.test(path) || !/^https?:$/.test(location.protocol)) return null;
    const url = new URL(path, location.href);
    return url.origin === location.origin ? url.href : null;
  }

  function readSeenVersion() {
    try {
      const value = localStorage.getItem(seenKey);
      const version = Number(value);
      return /^[1-9]\d*$/.test(value || "") && validVersion(version) ? version : 0;
    } catch {
      return 0;
    }
  }

  const release = embeddedRelease();
  const button = element("app-updates");
  const label = element("app-update-label");
  const indicator = button?.querySelector(".update-indicator");
  const sheet = element("update-sheet");
  const date = element("update-date");
  const notes = element("update-notes");
  const status = element("update-status");
  const checkButton = element("check-updates");
  const applyButton = element("apply-update");
  if (!release || !button || !label || !indicator || !sheet || !date || !notes
    || !status || !checkButton || !applyButton) return;

  const feed = releaseFeed();
  if (feed) {
    const current = new URL(location.href);
    if (current.searchParams.has("trip-update")) {
      current.searchParams.delete("trip-update");
      current.searchParams.delete("trip-retry");
      try { history.replaceState(history.state, "", current.href); }
      catch { /* The page still works with the update query. */ }
    }
  }
  const normalLabel = label.textContent.trim() || "更新";
  checkButton.hidden = !feed;
  let seenVersion = readSeenVersion();
  let confirmedVersion = release.version;
  let lastAttemptAt = 0;
  let pendingCheck;
  let checkingManually = false;

  date.textContent = release.date;
  if (date instanceof HTMLTimeElement) date.dateTime = release.date;
  notes.replaceChildren(...release.notes.map((note) => {
    const item = document.createElement("li");
    item.textContent = note;
    return item;
  }));

  const hasNewVersion = () => confirmedVersion > release.version;
  const isOnline = () => navigator.onLine !== false;
  const foundVersionMessage = () => isOnline() ? "有新版本，点「立即更新」载入。" : "有新版本，联网后可以更新。";

  function setStatus(message = "") {
    status.hidden = !message;
    status.textContent = message;
  }

  function syncControls() {
    const newer = hasNewVersion();
    label.textContent = newer ? "有新版本" : normalLabel;
    indicator.hidden = !newer && seenVersion >= release.version;
    applyButton.hidden = !newer;
    applyButton.disabled = !isOnline();
  }

  function markCurrentReleaseSeen() {
    seenVersion = Math.max(seenVersion, release.version, readSeenVersion());
    try { localStorage.setItem(seenKey, String(seenVersion)); }
    catch { /* Updates still work without persistent read markers. */ }
    syncControls();
  }

  async function fetchReleaseVersion() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), requestTimeout);
    try {
      const response = await fetch(feed, {
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        headers: {Accept: "application/json"},
        signal: controller.signal
      });
      const type = response.headers.get("content-type") || "";
      if (!response.ok || response.url !== feed || !/^application\/(?:json|[\w.+-]+\+json)(?:\s*;|\s*$)/i.test(type)) return null;
      const data = await response.json();
      return validVersion(data?.version) ? data.version : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  function launchCheck() {
    if (pendingCheck) return pendingCheck;
    lastAttemptAt = Date.now();
    pendingCheck = fetchReleaseVersion().then((version) => {
      if (version === null || version < release.version) return "unavailable";
      confirmedVersion = Math.max(confirmedVersion, version);
      syncControls();
      return hasNewVersion() ? "new" : "current";
    }).finally(() => { pendingCheck = undefined; });
    return pendingCheck;
  }

  function autoCheck() {
    if (!feed || document.visibilityState !== "visible" || !isOnline()
      || pendingCheck || (lastAttemptAt && Date.now() - lastAttemptAt < autoCheckInterval)) return;
    void launchCheck().then((result) => {
      if (result === "new" && sheet.open && !checkingManually) setStatus(foundVersionMessage());
    });
  }

  async function manualCheck() {
    if (checkingManually) return;
    if (!feed) return setStatus("本地文件可查看当前版本记录。在线版支持检查更新。");
    if (!isOnline()) return setStatus("当前离线，联网后可以检查更新。");
    checkingManually = true;
    checkButton.disabled = true;
    setStatus("正在检查更新…");
    try {
      const result = await launchCheck();
      if (result === "new") setStatus(foundVersionMessage());
      else if (result === "current") setStatus("当前已是最新版本。");
      else setStatus("暂时无法检查更新，请稍后重试。");
    } finally {
      checkingManually = false;
      checkButton.disabled = false;
    }
  }

  button.addEventListener("click", () => {
    if (!sheet.open) sheet.showModal();
    markCurrentReleaseSeen();
    if (!checkingManually) setStatus(hasNewVersion() ? foundVersionMessage() : "");
  });
  checkButton.addEventListener("click", () => { void manualCheck(); });
  applyButton.addEventListener("click", () => {
    if (!hasNewVersion()) return;
    if (!isOnline()) return setStatus("当前离线，联网后可以刷新到新版本。");
    const current = new URL(location.href);
    current.searchParams.set("trip-update", String(confirmedVersion));
    current.searchParams.set("trip-retry", String(Date.now()));
    location.replace(current.href);
  });

  window.addEventListener("storage", (event) => {
    if (event.key !== seenKey) return;
    seenVersion = Math.max(seenVersion, readSeenVersion());
    syncControls();
  });
  window.addEventListener("offline", () => {
    syncControls();
    if (sheet.open && hasNewVersion() && !checkingManually) setStatus(foundVersionMessage());
  });
  window.addEventListener("online", () => { syncControls(); autoCheck(); });
  window.addEventListener("focus", autoCheck);
  window.addEventListener("pageshow", autoCheck);
  document.addEventListener("visibilitychange", autoCheck);
  syncControls();
  autoCheck();
})();
