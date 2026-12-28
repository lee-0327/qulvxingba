(() => {
  "use strict";

  const cacheNamespace = "go-travel-shell:";
  let offlinePanel;
  let revision = 0;
  let subscribed = false;

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function hasHostedShell() {
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    return (location.protocol === "https:" || (location.protocol === "http:" && loopback))
      && Boolean(document.querySelector('link[rel="manifest"]'));
  }

  function initialOfflineState() {
    if (location.protocol === "file:") {
      return {state: "local", title: "正在使用本地 HTML", detail: "保留原 HTML 文件，断网时可以从原文件打开。换设备前请先导出 JSON 备份。"};
    }
    if (!hasHostedShell()) {
      return {state: "pending", title: "当前入口没有离线页面", detail: "可从支持离线的网页入口打开，或在设备上保留原 HTML 文件。"};
    }
    return {state: "checking", title: "正在检查离线页面", detail: "首次使用时先保持联网，等待页面缓存完成。"};
  }

  function render(trip) {
    const {mark, tone} = globalThis.TravelCategories;
    const settingIcon = (label) => `<span class="category-icon" data-tone="${tone(label)}">${mark(label)}</span>`;
    const hasExpenses = Boolean(trip?.expenses?.length || trip?.payments?.length);
    const canExport = hasExpenses ? "" : " disabled";
    const offline = initialOfflineState();
    const tripLabel = trip?.name ? `<p>${escapeHtml(trip.name)}</p>` : "";

    return `<section class="settings-page travel-panel" aria-labelledby="settings-page-title">
      <div class="section-heading"><h2 id="settings-page-title">设置</h2></div>
      <div class="settings-groups">
        <section class="settings-group" aria-labelledby="settings-trip-title">
          <div class="settings-heading"><h3 id="settings-trip-title">${settingIcon("钱包")}当前旅行</h3>${tripLabel}</div>
          <ul class="settings-rows">
            <li class="settings-row">
              <div class="settings-row-copy"><strong>导出账单</strong><p>${hasExpenses ? "Excel 包含按分摊人数的统计与明细，并在对应支出旁显示凭证照片。" : "记下支出后，可以导出 Excel 或复制结算。"}</p></div>
              <div class="settings-row-actions"><button class="button tonal" type="button" data-action="settings-export"${canExport}>导出 Excel</button></div>
            </li>
            <li class="settings-row">
              <div class="settings-row-copy"><strong>微信轻量分享</strong><p>只含当前账本。隐藏姓名、项目原文和地点，默认不带图。每份不超过 1.5 MB。</p></div>
              <div class="settings-row-actions"><button class="button tonal" type="button" data-action="settings-share"${canExport}>生成分享版</button></div>
            </li>
            <li class="settings-row">
              <div class="settings-row-copy"><strong>复制账单到微信</strong><p>含支出明细和 AA 结算，复制后到微信粘贴。</p></div>
              <div class="settings-row-actions"><button class="button quiet" type="button" data-action="settings-copy"${canExport}>复制账单</button></div>
            </li>
          </ul>
        </section>

        <section class="settings-group" aria-labelledby="settings-data-title">
          <div class="settings-heading"><h3 id="settings-data-title">${settingIcon("备份")}备份与恢复</h3><p>旅行资料保存在当前浏览器。换设备或清理浏览器前，先导出一份备份。</p></div>
          <ul class="settings-rows">
            <li class="settings-row">
              <div class="settings-row-copy"><strong>完整归档全部旅行</strong><p>包含行程、餐厅、同行人、支出、凭证照片和旅行封面。文件可直接读取，请妥善保存。</p></div>
              <div class="settings-row-actions"><button class="button tonal" type="button" data-action="settings-backup">导出 JSON 备份</button></div>
            </li>
            <li class="settings-row">
              <div class="settings-row-copy"><strong>从备份恢复</strong><p>选择归档或分享版 JSON，先预览差异，再合并新增记录。已有记录不会被覆盖。</p></div>
              <div class="settings-row-actions"><button class="button quiet" type="button" data-action="settings-restore">恢复 JSON 备份</button></div>
            </li>
          </ul>
        </section>

        <section class="settings-group settings-offline" aria-labelledby="settings-offline-title">
          <div class="settings-heading"><h3 id="settings-offline-title">${settingIcon("离线")}离线使用</h3></div>
          <div class="settings-status" id="settings-offline-status" data-state="${offline.state}" role="status">
            <strong>${offline.title}</strong><p>${offline.detail}</p>
          </div>
          <details class="settings-detail">
            <summary>添加到 iPhone 主屏幕</summary>
            <p>在 Safari 打开网页，从分享菜单选「添加到主屏幕」。添加后先联网从主屏幕图标打开一次，出发前可以断网试开。</p>
          </details>
        </section>

        <section class="settings-group" aria-labelledby="settings-ai-title">
          <div class="settings-heading"><h3 id="settings-ai-title">${settingIcon("游玩")}AI 记设置</h3></div>
          <div id="settings-ai-host"></div>
          <details class="settings-detail">
            <summary>接口地址、模型和密钥怎么填</summary>
            <dl class="settings-help">
              <div><dt>接口地址</dt><dd>填写你信任的 HTTPS 地址，支持 Chat Completions 格式。</dd></div>
              <div><dt>模型</dt><dd>填写接口提供的模型名。点「图片识别测试」可确认当前接口和模型能否读出一张简单的测试图。</dd></div>
              <div><dt>密钥</dt><dd>接口要求密钥时再填。默认仅在当前页面使用，也可以选择在本机加密记住。密钥独立于旅行备份。</dd></div>
              <div><dt>跨域权限</dt><dd>接口需要允许本网页发起跨域（CORS）请求。连接失败时，可在接口端检查来源和 Authorization 请求头是否放行。</dd></div>
              <div><dt>连接检测</dt><dd>默认只查询模型列表。勾选回复测试才会发一条固定消息，可能产生少量 API 费用。</dd></div>
            </dl>
          </details>
        </section>

        <section class="settings-group" aria-labelledby="settings-help-title">
          <div class="settings-heading"><h3 id="settings-help-title">${settingIcon("人均")}帮助与更新</h3></div>
          <details class="settings-detail">
            <summary>麦克风、照片和剪贴板权限</summary>
            <p>使用语音时，按浏览器或系统提示允许麦克风。图片由你选择，确认发送后才交给你配置的 AI 接口。复制失败时，可手动选中文本再复制。</p>
          </details>
          <ul class="settings-rows">
            <li class="settings-row">
              <div class="settings-row-copy"><strong>版本说明</strong><p>查看这次更新的内容。</p></div>
              <div class="settings-row-actions"><button class="button quiet" type="button" data-action="settings-updates">查看更新</button></div>
            </li>
          </ul>
        </section>
      </div>
    </section>`;
  }

  function releaseVersion(value) {
    try {
      const version = JSON.parse(value).version;
      return Number.isSafeInteger(version) && version > 0 ? version : null;
    } catch {
      return null;
    }
  }

  async function checkShellCache() {
    const worker = navigator.serviceWorker;
    if (!worker?.controller || !globalThis.caches) return "missing";
    const registration = await worker.getRegistration(location.href);
    const scope = registration?.scope;
    const workerUrl = scope && new URL("sw.js", scope).href;
    if (!scope || workerUrl !== worker.controller?.scriptURL) return "missing";

    const version = releaseVersion(document.getElementById("app-release")?.textContent);
    const names = await caches.keys();
    const prefix = cacheNamespace + scope + ":";
    let found = false;
    for (const cacheName of names) {
      if (!cacheName.startsWith(prefix)) continue;
      const response = await caches.match(scope, {cacheName});
      if (!response?.ok || !/^text\/html(?:;|$)/i.test(response.headers.get("content-type") || "")) continue;
      const source = await response.text();
      const metadata = /<script\b[^>]*\bid=["']app-release["'][^>]*>([\s\S]*?)<\/script>/i.exec(source)?.[1];
      const cachedVersion = releaseVersion(metadata);
      if (version && cachedVersion === version) return "current";
      if (cachedVersion) found = true;
    }
    return found ? "older" : "missing";
  }

  function paint(panel, state, title, detail) {
    panel.dataset.state = state;
    panel.querySelector("strong").textContent = title;
    panel.querySelector("p").textContent = detail;
  }

  async function refreshOffline() {
    const panel = offlinePanel;
    const request = ++revision;
    if (!panel?.isConnected || !hasHostedShell()) return;

    let shell;
    try { shell = await checkShellCache(); } catch { shell = "unavailable"; }
    if (request !== revision || !panel.isConnected) return;
    const offline = navigator.onLine === false;
    if (shell === "current") {
      paint(panel, "ready", "离线页面已就绪", offline
        ? "当前设备离线。从这个网页入口仍可打开旅行、记账和导出。"
        : "当前版本已缓存在这台设备，可以从同一个入口断网打开。");
    } else if (shell === "older") {
      paint(panel, "pending", "设备上缓存了其他版本", "请联网重开页面，等待当前版本缓存完成后再断网测试。");
    } else if (shell === "unavailable") {
      paint(panel, "pending", "暂时无法确认离线状态", "出发前可先断网试开，或保留本地 HTML 文件备用。");
    } else {
      paint(panel, offline ? "offline" : "pending", "离线页面还未就绪", offline
        ? "当前设备离线，请联网打开网页一次，再检查离线状态。"
        : "首次打开请保持联网。若仍未就绪，可用系统浏览器打开或保留本地 HTML 文件备用。");
    }
  }

  function hydrate(container) {
    offlinePanel = container?.querySelector("#settings-offline-status") ?? null;
    if (!offlinePanel || !hasHostedShell()) return;
    if (!subscribed) {
      subscribed = true;
      for (const event of ["online", "offline", "pageshow"]) window.addEventListener(event, refreshOffline);
      try { navigator.serviceWorker?.addEventListener("controllerchange", refreshOffline); }
      catch { /* An embedded browser can restrict service-worker access. */ }
    }
    void refreshOffline();
  }

  globalThis.TravelSettings = Object.freeze({render, hydrate});
})();
