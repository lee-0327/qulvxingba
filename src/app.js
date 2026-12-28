(() => {
  "use strict";

  const { parseAmount, parseQuickEntry, splitEven, summarize } = globalThis.TripLedger;
  const receipts = globalThis.TravelReceipts;
  const receiptEditor = globalThis.TravelReceiptEditor;
  const storage = globalThis.TravelLedgerStorage;
  const field = globalThis.TripField;
  const TAB_KEY = "qingji-trip-ledger-tab";
  const APP_NAME = "去旅行吧";
  const coverSource = "__TRIP_COVER_DATA__";
  /*
   * Navigation icons adapted from Lucide (https://lucide.dev).
   * Copyright (c) Cole Bemis 2013-2022 (Feather).
   * Copyright (c) Lucide Contributors 2022.
   * Permission to use, copy, modify, and/or distribute this software for any
   * purpose with or without fee is hereby granted, provided that the above
   * copyright notice and this permission notice appear in all copies.
   * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
   * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
   * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
   * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
   * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
   * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
   * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
   */
  const navItems = [
    ["itinerary", "行程", '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4m8-4v4M3 10h18m-13 5h3m2 2h3"/>'],
    ["restaurants", "吃什么", '<path d="M3 8h18c0 5-3.6 9-9 9s-9-4-9-9Zm5 12h8"/>'],
    ["ai", "AI记", '<path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3Z"/>'],
    ["ledger", "记账", '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'],
    ["settings", "设置", '<circle cx="12" cy="12" r="4"/><path d="m9.5 3-1 2-2 .7-2.2-.1L2 9l1.2 2v2L2 15l2.3 3.4 2.2-.1 2 .7 1 2h5l1-2 2-.7 2.2.1L22 15l-1.2-2v-2L22 9l-2.3-3.4-2.2.1-2-.7-1-2Z"/>']
  ];
  const views = new Set([...navItems.map(([id]) => id), "spending", ...(field ? ["audit"] : [])]);
  const {expenseNames: categories, mark: categoryMark, tone: categoryTone} = globalThis.TravelCategories;
  const yuanFormat = {
    style: "currency",
    currency: "CNY",
    currencyDisplay: "narrowSymbol"
  };
  const currency = new Intl.NumberFormat("zh-CN", yuanFormat);
  const roundedCurrency = new Intl.NumberFormat("zh-CN", {...yuanFormat, minimumFractionDigits: 1, maximumFractionDigits: 1});
  const participantTones = ["transport", "lodging", "tickets", "shopping", "food", "daily", "other"];
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
  const money = (cents) => currency.format(cents / 100);
  const uid = () => typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const today = () => {
    const date = new Date();
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((part) => String(part).padStart(2, "0")).join("-");
  };
  const readableDate = (date) => {
    const [year, month, day] = date.split("-").map(Number);
    const weekday = ["日", "一", "二", "三", "四", "五", "六"][new Date(year, month - 1, day).getDay()];
    return `${month}月${day}日 · 周${weekday}`;
  };

  const tripSheet = $("trip-sheet");
  const newTripButton = document.querySelector('.top-actions [data-action="new-trip"]');
  const cover = globalThis.TravelCover;
  const coverEditor = cover.mountEditor(tripSheet);
  const expenseSheet = $("expense-sheet");
  const switchSheet = $("switch-sheet");
  const settlementSheet = $("settlement-sheet");
  const blankState = () => ({ version: 1, activeId: null, trips: [] });
  let state = blankState();
  let ledgerReady = false;
  let ledgerQueue = Promise.resolve();
  let activeView = globalThis.TripWorkshop ? "ledger" : readView();
  let categoriesFilter = "";
  let tripFormId = null;
  let tripFormDates;
  let expenseFormTripId = null;
  let expenseFormId = null;
  let expenseFromAI = false;
  let expenseOnSaved;
  let expenseLinks = {};
  let pickedCategory = false;
  let settlementTripId = null;
  let settlementMode = "combined";
  let exportingWorkbook = false;
  let statusTimer;

  function setMessage(element, message = "") {
    element.textContent = message;
    element.hidden = !message;
  }

  function notify(message) {
    clearTimeout(statusTimer);
    setMessage($("status"));
    setMessage($("settlement-notice"));
    const element = settlementSheet.open ? $("settlement-notice") : $("status");
    setMessage(element, message);
    statusTimer = setTimeout(() => setMessage(element), 4200);
  }

  function readView() {
    try {
      const tab = sessionStorage.getItem(TAB_KEY);
      if (tab === "stats") return "ledger";
      return views.has(tab) ? tab : "itinerary";
    } catch {
      return "itinerary";
    }
  }

  function setView(view) {
    if (!views.has(view)) return;
    const changed = activeView !== view;
    if (field && changed) setMessage($("status"));
    if (changed && field && view === "audit" && getTrip()) globalThis.TripReview.reset(getTrip());
    activeView = view;
    try { sessionStorage.setItem(TAB_KEY, view); } catch { /* The current page still works. */ }
    render();
    if (changed) window.scrollTo(0, 0);
  }

  function validateLedgerState(data) {
    if (data?.version !== 1 || !Array.isArray(data.trips)) throw new Error("Invalid ledger data");
    for (const trip of data.trips) {
      if (!trip?.id || !trip.name || !Array.isArray(trip.expenses) || !Array.isArray(trip.members)) {
        throw new Error("Invalid trip");
      }
      if (trip.payments !== undefined || trip.budgetCents !== undefined) summarize(trip);
      if (trip.isDemo && trip.name === "云南丽江游") trip.name = APP_NAME;
      if (trip.isDemo && !trip.itinerary && !trip.restaurants) Object.assign(trip, samplePlan(trip.id));
    }
    return data;
  }

  function queueLedger(work) {
    const pending = ledgerQueue.then(work);
    ledgerQueue = pending.catch(() => {});
    return pending;
  }

  function showReadFailure(error) {
    const message = error?.name === "LedgerStorageError" ? error.message
      : "暂时无法读取此浏览器中的账本。请在原来使用的浏览器窗口重新打开网页后重试。";
    setMessage($("storage-error"), message);
  }

  function refresh() {
    return queueLedger(async () => {
      if (!ledgerReady) return;
      try {
        state = await storage.read();
      } catch (error) {
        return showReadFailure(error);
      }
      renderLedgerState();
    });
  }

  function renderLedgerState() {
    setMessage($("storage-error"));
    render();
    globalThis.TripPerson?.refresh?.(getTrip());
    const opened = getTrip(settlementTripId);
    if (settlementSheet.open && opened) renderSettlement(opened);
  }

  function save(change, errorElement) {
    return queueLedger(async () => {
      let result;
      try {
        result = await storage.update(change);
      } catch (error) {
        const message = error instanceof LedgerChangeError || error?.name === "LedgerStorageError"
          ? error.message
          : (error?.name === "QuotaExceededError" || error?.name === "NS_ERROR_DOM_QUOTA_REACHED")
            ? "网页存储空间不足，这次更改还在当前界面。请在原来使用的浏览器中打开后重试。"
            : "这次更改还没有保存。请确认浏览器允许此网页保存数据，再试一次。";
        if (errorElement) setMessage(errorElement, message);
        else notify(message);
        return false;
      }
      if (!result.changed) return false;
      state = result.state;
      renderLedgerState();
      return true;
    });
  }

  async function whileSaving(sheet, operation) {
    sheet.dataset.saving = "1";
    const body = sheet.querySelector(".sheet-body");
    const buttons = [...sheet.querySelectorAll(".sheet-actions button:not(:disabled)")];
    body.inert = true;
    buttons.forEach((button) => { button.disabled = true; });
    sheet.setAttribute("aria-busy", "true");
    try {
      return await operation();
    } finally {
      delete sheet.dataset.saving;
      body.inert = false;
      buttons.forEach((button) => { button.disabled = false; });
      sheet.removeAttribute("aria-busy");
    }
  }

  class LedgerChangeError extends Error {}

  function calendarDay(date) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000-")) return NaN;
    const midnight = new Date(`${date}T00:00:00Z`);
    return Number.isFinite(midnight.getTime()) && midnight.toISOString().slice(0, 10) === date
      ? midnight.getTime() : NaN;
  }

  function tripDates({ startDate, endDate }) {
    const start = calendarDay(startDate);
    const end = calendarDay(endDate);
    if (!(end >= start)) return null;
    return { startDate, endDate, days: (end - start) / 86400000 + 1 };
  }

  function formatTripDates(trip) {
    const dates = tripDates(trip);
    if (!dates) return "";
    const { startDate, endDate, days } = dates;
    const offset = startDate.slice(0, 4) === endDate.slice(0, 4) ? 5 : 0;
    const format = (date) => date.slice(offset).replaceAll("-", ".");
    const range = days === 1 ? format(startDate) : `${format(startDate)} — ${format(endDate)}`;
    return `${range} · ${days} 天`;
  }

  function getTrip(id = state.activeId) {
    return state.trips.find((trip) => trip.id === id);
  }

  function getCurrentTrip(current, id) {
    const entry = current.trips.find((trip) => trip.id === id);
    if (!entry) throw new LedgerChangeError("这个账本已找不到。请关闭窗口后重新打开账本。");
    return entry;
  }

  function getAITrip(current, id) {
    const currentId = current.trips.find((trip) => trip.id === current.activeId)?.id ?? current.trips[0]?.id;
    if (currentId !== id) throw new LedgerChangeError("旅行已切换。请返回原旅行后再确认这条草稿。");
    return getCurrentTrip(current, id);
  }

  const viewContext = {
    getTrip: () => getTrip() || state.trips[0],
    update: (tripId, mutate, errorElement) => save(
      (current) => mutate(getCurrentTrip(current, tripId)), errorElement
    ),
    notify, escapeHtml, uid, today, readLink, setView, tripDates, LedgerChangeError, money, readableDate, coverSource,
    record(draft) {
      const trip = getTrip() || state.trips[0];
      if (trip) openExpenseForm(trip, null, draft);
    },
    planRestaurant(restaurantId) {
      globalThis.TravelItinerary.open(viewContext, { restaurantId });
    }
  };

  function filterChip(name) {
    return `<button type="button" class="category-filter" data-filter="category"
      data-value="${escapeHtml(name)}" aria-pressed="${name === categoriesFilter}"${name ? ` data-tone="${categoryTone(name)}"` : ""}>
      ${name ? categoryMark(name) : ""}${escapeHtml(name || "全部")}</button>`;
  }

  function categoryFiltersMarkup(usedCategories) {
    if (!usedCategories.length) return "";
    return `<div class="filters">
      <div class="category-filters" id="category-filters" role="group" aria-label="筛选分类">
        ${filterChip("")}
        ${usedCategories.map(filterChip).join("")}
      </div>
    </div>`;
  }

  function overviewMarkup({totalCents, sharedCents, sharedShares}) {
    const perPerson = sharedShares.size ? sharedCents / sharedShares.size : 0;
    const cards = [
      ["tone-total", "钱包", "实际支出", money(totalCents)],
      ["tone-shared", "分摊", "分摊总数", money(sharedCents)],
      ["tone-average", "人均", "实际单人数额", roundedCurrency.format(perPerson / 100)]
    ];
    return `<section class="trip-overview" aria-label="全程账本概览">
      ${cards.map(([className, icon, label, value]) => `<div class="overview-card ${className}" data-tone="${categoryTone(icon)}">
        <div class="overview-copy">
          <span class="overview-icon" aria-hidden="true">${categoryMark(icon)}</span>
          <span class="overview-label">${label}</span>
          <strong class="overview-value${className === "tone-total" ? " hero-number" : ""}">${value}</strong>
        </div>
      </div>`).join("")}
    </section>`;
  }

  function answerLedgerQuestion(trip, text) {
    if (field) return field.answer(trip, text, {today, money});
    const question = text.trim();
    if (!trip || !/花(?:了|费|销|在)|开销|开支|支出|账单|分[摊担]|垫付|结算|AA/i.test(question)
      || !/多少|人数|怎么(?:分|算)|哪[些里儿]|概览|汇总|统计|分布|明细|情况|看一下/.test(question)
      || /(?:帮我|请|再|添加|新)记|记成|入账|\d+\s*(?:元|块)|(?:上|本|这|下)周|去年|明年|下个?月|\d+月/.test(question)) return;

    const currentDay = today();
    let scope = "这趟旅行";
    let matchDate = () => true;
    if (/(?:本|这|上)个?月/.test(question)) {
      const monthDate = new Date(`${currentDay.slice(0, 7)}-01T00:00:00Z`);
      const previous = /上个?月/.test(question);
      if (previous) monthDate.setUTCMonth(monthDate.getUTCMonth() - 1);
      const month = monthDate.toISOString().slice(0, 7);
      scope = previous ? "上月" : "本月";
      matchDate = (date) => date.startsWith(month);
    } else if (/今天|昨天|前天/.test(question)) {
      const offset = /前天/.test(question) ? 2 : /昨天/.test(question) ? 1 : 0;
      const day = new Date(calendarDay(currentDay) - offset * 86400000).toISOString().slice(0, 10);
      scope = ["今天", "昨天", "前天"][offset];
      matchDate = (date) => date === day;
    }

    const filter = categories.filter((label) => question.includes(label));
    const expenses = trip.expenses.filter(({date, category}) => matchDate(date)
      && (!filter.length || filter.includes(category) || filter.includes(globalThis.TravelCategories.parent(category))));
    let summary;
    try { summary = summarize({...trip, expenses}); }
    catch { return {message: "当前账本金额超出可汇总范围，可以到「记账」核对明细。"}; }
    const subject = filter.length ? `${scope}的${filter.join("、")}` : scope;
    if (!summary.totalCents) return {message: `${subject}还没有支出记录。`};
    if (/分[摊担]|垫付|结算|AA/i.test(question)) {
      const split = /分[摊担]|共同|AA/i.test(question);
      const paid = /垫付/.test(question) && !split;
      const amountsOnly = /共同.*多少|共同.*总额|分摊人数/.test(question);
      const highlights = amountsOnly
        ? [{label: "共同分担总数", value: money(summary.sharedCents)}, {label: "分摊人数", value: `${summary.sharedShares.size} 人`}]
        : summary.balances.map(({name, paidCents, shareCents, netCents}) => ({
          label: name,
          value: paid ? money(paidCents) : /结算|还要|还需/.test(question) ? balanceLabel(netCents) : money(shareCents)
        }));
      return {message: `${subject}的${paid ? "垫付" : /结算|还要|还需/.test(question) ? "结算" : "分摊"}如下。`, highlights};
    }
    const highlights = [...summary.categoryTotals].sort((a, b) => b[1] - a[1])
      .map(([label, cents]) => ({label, value: money(cents)}));
    return {message: `${subject}实际支出 ${money(summary.totalCents)}。`, highlights};
  }

  function expensesMarkup(expenses, names, hasEntries) {
    const items = expenses.slice().reverse().sort((a, b) => b.date.localeCompare(a.date));
    if (!items.length) {
      return `<div class="empty">
        <span class="empty-mark" aria-hidden="true">≡</span>
        <h3>${hasEntries ? "这个筛选下没有支出" : "还没有支出"}</h3>
        <button type="button" class="button tonal" data-action="${hasEntries ? "reset-filters" : "new-expense"}">${hasEntries ? "清除筛选" : "记第一笔"}</button>
      </div>`;
    }

    const days = new Map();
    for (const item of items) {
      if (!days.has(item.date)) days.set(item.date, []);
      days.get(item.date).push(item);
    }
    return [...days].map(([date, dayItems]) => `<section class="day-group">
      <header class="day-heading"><h3>${readableDate(date)}</h3><span>${money(dayItems.reduce((sum, item) => sum + item.amountCents, 0))}</span></header>
      <ul class="expense-list">${dayItems.map((expense) => {
        const category = categories.includes(expense.category) ? expense.category : "其他";
        const note = [expense.scope === "common" && "公共开销", category, expense.place, `${names[expense.payerId] || "成员"}垫付`,
          expense.participantIds.length > 1 ? `${expense.participantIds.length} 人分摊`
            : (expense.participantIds[0] === expense.payerId ? "个人花销" : "1 人承担")].filter(Boolean);
        const receiptCount = Array.isArray(expense.receiptImages) ? expense.receiptImages.length : 0;
        const receiptBadge = receiptCount ? `<span class="expense-receipts">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
          ${receiptCount} 张凭证</span>` : "";
        return `<li><button type="button" class="expense-row" data-action="edit-expense" data-id="${escapeHtml(expense.id)}" data-tone="${categoryTone(category)}">
          <span class="category-icon" aria-hidden="true">${categoryMark(category)}</span>
          <span class="expense-copy"><strong>${escapeHtml(expense.title)}</strong><small>${note.map(escapeHtml).join(" · ")}</small>${receiptBadge}</span>
          <span class="expense-amount">${money(expense.amountCents)}</span>
        </button></li>`;
      }).join("")}</ul>
    </section>`).join("");
  }

  function balanceLabel(cents) {
    if (cents > 0) return `应收 ${money(cents)}`;
    if (cents < 0) return `应付 ${money(-cents)}`;
    return "已平衡";
  }

  function readLink(value) {
    if (!value) return "";
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  }

  function coverMarkup(value) {
    const photo = cover.photoUrl(value);
    if (photo) return `<img class="trip-cover-image trip-cover-photo" alt="" aria-hidden="true" src="${photo}">`;
    return coverSource.startsWith("data:image/webp;base64,") || /^assets\/trip-cover\.[0-9a-f]{12}\.webp$/.test(coverSource)
      ? `<img class="trip-cover-image" alt="" aria-hidden="true" loading="lazy" decoding="async" fetchpriority="low" src="${coverSource}">`
      : "";
  }

  function navigationMarkup() {
    const currentTab = activeView === "spending" || activeView === "audit" ? "ledger" : activeView;
    return `<nav class="travel-nav" aria-label="主导航">
      ${navItems.map(([id, label, icon]) => `<button type="button" data-view="${id}"
        ${id === currentTab ? 'aria-current="page"' : ''}>
        <svg class="travel-nav-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>
        <span>${label}</span>
      </button>`).join("")}
    </nav>`;
  }

  function render() {
    const trip = getTrip() || state.trips[0];
    field?.beforeView(trip, activeView);
    $("switch-button").hidden = state.trips.length < 2;
    const content = $("content");
    globalThis.TravelAI.unmountSettings();
    if (activeView === "ai") {
      document.body.dataset.view = "ai";
      if (!$("ai-view")) content.innerHTML = `<div id="ai-view" class="ai-view"></div>${navigationMarkup()}`;
      globalThis.TravelAI.mount($("ai-view"), {
        trip, today, commitAutoExpenses, editSavedExpense,
        openSettings() { setView("settings"); globalThis.TravelAI.showSettings(); },
        localAnswer: (text) => answerLedgerQuestion(trip, text),
        review: (action, onSaved, options) => trip && reviewAIAction(trip.id, action, onSaved, options)
      });
      return;
    }
    globalThis.TravelAI.unmount();
    if (activeView === "settings") {
      document.body.dataset.view = "settings";
      content.innerHTML = globalThis.TravelSettings.render(trip) + navigationMarkup();
      globalThis.TravelAI.mountSettings($("settings-ai-host"));
      globalThis.TravelSettings.hydrate(content);
      globalThis.TripWorkshopUI?.settings(content);
      return;
    }
    document.body.dataset.view = trip ? activeView : "empty";
    if (!trip) {
      $("content").innerHTML = `<section class="hero travel-hero hero-empty" data-view="empty">
        ${coverMarkup()}
        <div class="hero-inner">
          <div class="hero-copy">
            <h1>${APP_NAME}</h1>
            <p class="hero-meta">排行程、存餐厅，回程算 AA。</p>
          </div>
          <div class="hero-actions">
            <button type="button" class="button primary" data-action="new-trip">＋ 新建旅行</button>
          </div>
        </div>
      </section>
      <section class="starter">
        <div><h2>试一趟云南游</h2><p>看看餐厅怎样排进行程，餐费怎样记进账本。</p></div>
        <button type="button" class="button tonal" data-action="demo">打开示例账本</button>
      </section>${navigationMarkup()}`;
      return;
    }

    if (field && activeView === "audit") {
      globalThis.TripReview.render(content, trip, viewContext, navigationMarkup());
      return;
    }
    if (activeView === "spending") {
      let statistics;
      try {
        statistics = globalThis.TravelSpendingStats.render(trip, summarize(trip), {escapeHtml, money, readableDate});
      } catch {
        statistics = `<p class="storage-error" role="alert">暂时无法统计这本账的支出。</p>
          <button type="button" class="button tonal" data-view="ledger">返回记账</button>`;
      }
      content.innerHTML = statistics + navigationMarkup();
      return;
    }

    const places = [...new Set(trip.expenses.map((item) => item.place).filter(Boolean))];
    const heroPlaces = [...new Set([
      ...places,
      ...(trip.itinerary || []).map((item) => item.place),
      ...(trip.restaurants || []).map((item) => item.city)
    ].filter(Boolean))];
    const route = readLink(trip.link);
    const heroCopy = `<div class="hero-copy">
      ${trip.isDemo ? '<p class="hero-kicker">示例旅行</p>' : ""}
      <h1>${escapeHtml(trip.name)}</h1>
      <p class="hero-meta">${trip.members.length} 人同行${heroPlaces.length ? ` <span aria-hidden="true">·</span> ${heroPlaces.length} 个地点` : ""}</p>
    </div>`;
    if (activeView === "ledger") {
      content.innerHTML = ledgerMarkup(trip, heroCopy) + navigationMarkup();
      return;
    }
    const dateRange = formatTripDates(trip);
    const hero = `<section class="hero travel-hero" data-view="${activeView}">
      ${coverMarkup(trip.coverPhoto)}
      <div class="hero-inner">
        ${heroCopy}
        <div class="hero-context">
          <button type="button" class="button tonal hero-settings-button" data-action="edit-trip">旅行设置</button>
        </div>
      </div>
      ${dateRange ? `<span class="trip-date-range">${dateRange}</span>` : ""}
    </section>`;
    const page = {
      itinerary: () => globalThis.TravelItinerary.render(trip, viewContext)
        + (route ? `<div class="existing-plan-link"><a class="button tonal" href="${escapeHtml(route)}" target="_blank" rel="noopener noreferrer">打开外部行程</a></div>` : ""),
      restaurants: () => globalThis.TravelRestaurants.render(trip, viewContext)
    };
    content.innerHTML = (field ? field.hero(trip, activeView, coverMarkup(trip.coverPhoto), viewContext) : hero)
      + page[activeView]() + navigationMarkup();
    field?.afterView(trip, activeView, viewContext);
  }

  function ledgerMarkup(trip, heroCopy) {
    let summary;
    try {
      summary = summarize(trip);
    } catch {
      return '<p class="storage-error" role="alert">这本账的记录无法读取。请切换到其他账本。</p>';
    }
    const names = Object.fromEntries(trip.members.map(({id, name}) => [id, name]));
    const usedCategories = categories.filter((name) => trip.expenses.some((item) => item.category === name));
    if (!usedCategories.includes(categoriesFilter)) categoriesFilter = "";
    const visibleExpenses = categoriesFilter
      ? trip.expenses.filter(({category}) => category === categoriesFilter) : trip.expenses;
    const head = field ? field.ledger(trip, summary, viewContext) : `<section class="hero travel-hero" data-view="ledger">
      <div class="hero-inner">
        ${heroCopy}
        <div class="hero-context">
          <div class="hero-actions ledger-hero-actions">
            <button type="button" class="button primary" data-action="new-expense">＋ 记一笔</button>
          </div>
        </div>
      </div>
      ${overviewMarkup(summary)}
      <div class="ledger-hero-footer">
        <p class="hint">单人金额按参与多人分摊的成员平均</p>
        <div class="ledger-detail-actions">
          <button type="button" class="button tonal" data-action="settle">查看结算</button>
          <button type="button" class="button quiet" data-view="spending">消费统计</button>
        </div>
      </div>
    </section>`;
    return `${head}
    <div class="ledger-stack">
      ${field ? "" : participantsMarkup(trip.members, summary.sharedShares)}
      <section class="ledger-panel" aria-labelledby="ledger-title">
        <header class="ledger-heading">
          <div class="ledger-title-group"><h2 id="ledger-title">支出明细</h2><span class="count">${visibleExpenses.length} 笔${field && visibleExpenses.length ? " · " + visibleExpenses.filter(e => e.receiptImages?.length).length + " 笔有凭证" : ""}</span></div>
          ${trip.expenses.length ? '<button type="button" class="button tonal" data-action="receipt-batch">批量补凭证</button>' : ""}
          ${categoryFiltersMarkup(usedCategories)}
        </header>
        ${expensesMarkup(visibleExpenses, names, Boolean(trip.expenses.length))}
      </section>
    </div>`;
  }

  function participantsMarkup(members, sharedShares) {
    const participants = members.filter(({id}) => sharedShares.has(id));
    return `<section class="ledger-participants" aria-labelledby="members-title">
      <h2 id="members-title">参与分摊</h2>
      ${participants.length ? `<ul class="ledger-participant-list">${participants.map(({name}, index) => `<li class="ledger-participant">
        <span class="ledger-avatar" data-tone="${participantTones[index % participantTones.length]}" aria-hidden="true">${escapeHtml([...name][0] || "")}</span>
        <span>${escapeHtml(name)}</span>
      </li>`).join("")}</ul>` : '<p class="hint">暂无参与多人分摊的成员</p>'}
    </section>`;
  }

  function openTripForm(trip) {
    tripFormId = trip?.id || null;
    tripFormDates = { startDate: trip?.startDate || "", endDate: trip?.endDate || "" };
    $("trip-form").reset();
    coverEditor.reset(trip?.coverPhoto);
    $("trip-heading").textContent = trip ? "旅行设置" : "新建旅行";
    $("trip-submit").textContent = trip ? "保存设置" : "创建旅行";
    $("trip-member-label").textContent = trip ? "新增同行人" : "同行人";
    $("trip-name").value = trip?.name || "";
    $("trip-start-date").value = tripFormDates.startDate;
    $("trip-end-date").value = tripFormDates.endDate;
    $("trip-link").value = trip?.link || "";
    $("trip-existing-members").innerHTML = trip
      ? `<div class="form-grid existing-members">${trip.members.map(({id, name}, index) => `<label class="field">
         同行人 ${index + 1}<input name="existing-member" data-id="${escapeHtml(id)}" value="${escapeHtml(name)}" maxlength="20" required></label>`).join("")}</div>`
      : "";
    setMessage($("trip-error"));
    tripSheet.dataset.dirty = "";
    tripSheet.showModal();
    if (!trip) $("trip-name").focus();
  }

  async function saveTrip(event) {
    event.preventDefault();
    if (tripSheet.dataset.saving) return;
    const error = $("trip-error");
    const coverChange = coverEditor.value();
    if (coverChange.pending) return setMessage(error, "封面照片正在准备，请稍后再保存。");
    const name = $("trip-name").value.trim();
    const startDate = $("trip-start-date").value;
    const endDate = $("trip-end-date").value;
    const rawLink = $("trip-link").value.trim();
    const link = readLink(rawLink);
    const existingMembers = [...$("trip-existing-members").querySelectorAll("input")].map((input) => ({
      id: input.dataset.id, name: input.value.trim()
    }));
    const added = $("trip-members").value.split(/[,，、;；\n]+/)
      .map((name) => name.trim()).filter(Boolean).map((name) => ({ id: uid(), name }));
    const members = [...existingMembers, ...added];
    if (!name) return setMessage(error, "请填写旅行名称。");
    if (Boolean(startDate) !== Boolean(endDate)) return setMessage(error, "请同时填写出发日期和到达日期，也可以都留空。");
    if (startDate && !tripDates({ startDate, endDate })) return setMessage(error, "请检查日期，到达日期须为出发当天或之后。");
    if (!members.length || members.some((member) => !member.name)) return setMessage(error, "请填写至少一位同行人的昵称。");
    if (members.some((member) => [...member.name].length > 20)) return setMessage(error, "每个昵称最多 20 个字。");
    if (new Set(members.map((member) => member.name)).size !== members.length) return setMessage(error, "有重复昵称，请给每位同行人一个不同的昵称。");
    if (rawLink && !link) return setMessage(error, "行程链接请用 http:// 或 https:// 开头。");

    const id = tripFormId || uid();
    const details = { name, members, link, startDate, endDate };
    const success = await whileSaving(tripSheet, () => save((current) => {
      if (tripFormId) {
        const trip = getCurrentTrip(current, id);
        if (trip.members.length !== existingMembers.length
          || trip.members.some((member, index) => member.id !== existingMembers[index].id)) {
          throw new LedgerChangeError("同行人已在另一个窗口更新。请关闭后重新打开编辑。");
        }
        if ((trip.startDate || "") !== tripFormDates.startDate || (trip.endDate || "") !== tripFormDates.endDate) {
          throw new LedgerChangeError("旅行日期已在另一个窗口更新。请关闭后重新打开编辑。");
        }
        if (coverChange.changed && cover.photoUrl(trip.coverPhoto) !== coverChange.original) {
          throw new LedgerChangeError("封面已在另一个窗口更新。请关闭后重新打开编辑。");
        }
        Object.assign(trip, details);
        if (coverChange.changed) {
          if (coverChange.photo) trip.coverPhoto = coverChange.photo;
          else delete trip.coverPhoto;
        }
      } else {
        const trip = { id, ...details, expenses: [] };
        if (coverChange.photo) trip.coverPhoto = coverChange.photo;
        current.trips.unshift(trip);
      }
      current.activeId = id;
    }, error));
    if (success) {
      tripSheet.close();
      if (!tripFormId) setView("itinerary");
      notify(tripFormId ? "旅行设置已保存" : "旅行已创建");
    }
  }

  function openExpenseForm(trip, expense, draft = {}, {fromAI = false, onSaved} = {}) {
    globalThis.TripDuplicates?.reset();
    expenseFormTripId = trip.id;
    expenseFormId = expense?.id || null;
    expenseFromAI = fromAI;
    expenseOnSaved = onSaved;
    const values = expense || draft;
    expenseLinks = {};
    if (values.itineraryId) expenseLinks.itineraryId = values.itineraryId;
    if (values.restaurantId) expenseLinks.restaurantId = values.restaurantId;
    $("expense-form").reset();
    pickedCategory = false;
    $("expense-common").checked = values.scope === "common";
    receiptEditor.reset(values.receiptImages);
    globalThis.TripWorkshopUI?.prepareEditor(trip,expense,receiptEditor);
    $("expense-heading").textContent = expense ? "编辑支出" : fromAI ? "核对记账草稿" : "记一笔";
    $("expense-delete").hidden = !expense;
    $("quick-entry").hidden = Boolean(expense || fromAI || values.itineraryId || values.restaurantId);
    $("expense-details").open = fromAI;
    $("expense-amount").value = values.amountCents ? (values.amountCents / 100).toFixed(2) : "";
    $("expense-title").value = values.title || "";
    $("expense-date").value = values.date || (fromAI ? "" : today());
    $("expense-category").value = categories.includes(values.category) ? values.category : "其他";
    $("expense-place").value = values.place || "";
    const payer = expense?.payerId || (trip.members.length === 1 ? trip.members[0].id : "");
    const selected = new Set(expense?.participantIds || trip.members.map((member) => member.id));
    $("payer-pills").innerHTML = trip.members.map(({id, name}) => `<label class="pill">
      <input type="radio" name="payer" value="${escapeHtml(id)}" ${id === payer ? "checked" : ""}>
      <span>${escapeHtml(name)}</span></label>`).join("");
    $("split-pills").innerHTML = trip.members.map(({id, name}) => `<label class="pill">
      <input type="checkbox" name="participant" value="${escapeHtml(id)}" ${selected.has(id) ? "checked" : ""}>
      <span>${escapeHtml(name)}</span></label>`).join("");
    setMessage($("quick-feedback"));
    clearExpenseProblem();
    refreshExpenseContext();
    updateSplitPreview();
    expenseSheet.dataset.dirty = "";
    expenseSheet.showModal();
    expenseSheet.scrollTop = 0;
    if (!matchMedia("(max-width: 700px)").matches) $("expense-amount").focus({preventScroll: true});
    return true;
  }

  function getPayer() {
    return $("payer-pills").querySelector(":checked")?.value || "";
  }

  function getSelected() {
    return [...$("split-pills").querySelectorAll(":checked")].map((input) => input.value);
  }

  function updateSplitPreview() {
    const amount = parseAmount($("expense-amount").value);
    const selected = getSelected();
    const payerId = getPayer();
    const preview = $("split-preview");
    field?.impact(getTrip(expenseFormTripId), expenseFormId, amount, payerId, selected, money);
    if (!selected.length) {
      preview.textContent = "请选择至少一位分摊人。";
    } else if (!amount) {
      preview.textContent = `已选 ${selected.length} 人`;
    } else if (selected.length === 1 && selected[0] === payerId) {
      preview.textContent = "本笔计为个人花销";
    } else {
      const portions = Object.values(splitEven(amount, selected));
      const min = Math.min(...portions);
      const max = Math.max(...portions);
      preview.textContent = min === max
        ? `${selected.length} 人，每人 ${money(min)}`
        : `${selected.length} 人，每人 ${money(min)}–${money(max)}`;
    }
  }

  function applyQuick() {
    const result = parseQuickEntry($("quick-text").value);
    if (!result) {
      setMessage($("quick-feedback"), "请只写一个项目和实际总额，例如「打车 38.5」。未修改表单。");
      return;
    }
    $("expense-title").value = result.title.slice(0, 70);
    $("expense-amount").value = (result.amountCents / 100).toFixed(2);
    $("expense-category").value = result.category;
    pickedCategory = false;
    setMessage($("quick-feedback"), `已填入项目和金额，分类为「${result.category}」。可展开下方分类修改。`);
    expenseSheet.dataset.dirty = "1";
    updateSplitPreview();
    const payer = $("payer-pills").querySelector("input");
    if (payer) payer.focus();
  }

  function updateSelected(mode) {
    const payer = getPayer();
    if (mode === "payer" && !payer) {
      showExpenseProblem("请先选择垫付人。", $("payer-pills").querySelector("input"));
      return;
    }
    for (const input of $("split-pills").querySelectorAll("input")) {
      input.checked = mode === "all" || input.value === payer;
    }
    expenseSheet.dataset.dirty = "1";
    clearExpenseProblem();
    refreshExpenseContext();
    updateSplitPreview();
  }

  function clearExpenseProblem() {
    setMessage($("expense-error"));
    for (const field of expenseSheet.querySelectorAll('[aria-invalid="true"]')) field.removeAttribute("aria-invalid");
  }

  function showExpenseProblem(message, field) {
    setMessage($("expense-error"), message);
    if (!field) return;
    if (field.id === "expense-date") $("expense-details").open = true;
    field.setAttribute("aria-invalid", "true");
    (field.closest("label.field, fieldset") || field).scrollIntoView({block: "center", inline: "nearest"});
    field.focus({preventScroll: true});
  }

  async function saveExpense(event) {
    event.preventDefault();
    if (expenseSheet.dataset.saving) return;
    clearExpenseProblem();
    const error = $("expense-error");
    const receiptChange = receiptEditor.value();
    if (receiptChange.pending) return setMessage(error, "凭证照片正在准备，请稍后再保存。");
    const title = $("expense-title").value.trim();
    const amountCents = parseAmount($("expense-amount").value);
    const payerId = getPayer();
    const participantIds = getSelected();
    const date = $("expense-date").value;
    const category = $("expense-category").value;
    const place = $("expense-place").value.trim();
    if (!amountCents) {
      return showExpenseProblem("请输入大于 0 元的金额，最多保留两位小数。", $("expense-amount"));
    }
    if (!title || title.length > 70) return showExpenseProblem("请填写支出项目，最多 70 个字。", $("expense-title"));
    if (!Number.isFinite(calendarDay(date))) return showExpenseProblem("请选择这笔支出的日期。", $("expense-date"));
    if (!payerId) return showExpenseProblem("请选择是谁垫付的。", $("payer-pills").querySelector("input"));
    if (!participantIds.length) return showExpenseProblem("请选择至少一位分摊人。", $("split-pills").querySelector("input"));
    if (place.length > 24) {
      $("expense-details").open = true;
      return showExpenseProblem("地点最多 24 个字。", $("expense-place"));
    }

    const scope = $("expense-common").checked ? "common"
      : expenseLinks.itineraryId || expenseLinks.restaurantId ? "node" : "trip";
    const expense = { scope, id: expenseFormId || uid(), title, amountCents, payerId, participantIds, date, category, place, ...expenseLinks };
    const hasDuplicate = (trip) => trip.expenses.some((entry) => entry.title === title && entry.date === date
      && entry.amountCents === amountCents);
    let confirmedDuplicate = false;
    let matchesReviewed;
    if (field) {
      const trip = getTrip(expenseFormTripId);
      if (!trip) return setMessage(error,"找不到这趟旅行，请返回账本重试。");
      const pending = {...expense,receiptImages:receiptChange.images};
      if (!globalThis.TripDuplicates.check(trip,pending,viewContext)) return;
      matchesReviewed = globalThis.TripDuplicates.guard(trip,pending);
    } else if (expenseFromAI) {
      try {
        if (hasDuplicate(getAITrip(state, expenseFormTripId))) {
          confirmedDuplicate = confirm("已有一笔同日、同名、同金额的支出。确认再记一笔吗？");
          if (!confirmedDuplicate) return setMessage(error, "请核对账本中的同一笔支出。");
        }
      } catch (failure) {
        return setMessage(error, failure instanceof LedgerChangeError ? failure.message : "暂时读不到这趟旅行。");
      }
    }
    const success = await whileSaving(expenseSheet, () => save((current) => {
      const trip = expenseFromAI ? getAITrip(current, expenseFormTripId) : getCurrentTrip(current, expenseFormTripId);
      if (matchesReviewed && !matchesReviewed(trip)) {
        void refresh();
        throw new LedgerChangeError("另一个页面刚更新了相似支出。草稿仍在，请再次点保存核对。");
      }
      if (!matchesReviewed && expenseFromAI && !confirmedDuplicate && hasDuplicate(trip)) {
        throw new LedgerChangeError("刚出现一笔同日、同名、同金额的支出。请核对后再次保存。");
      }
      const memberIds = new Set(trip.members.map((member) => member.id));
      if (![payerId, ...participantIds].every((id) => memberIds.has(id))) {
        throw new LedgerChangeError("同行人名单已更新，请重新打开记账窗口。");
      }
      if (expenseFormId) {
        const index = trip.expenses.findIndex((item) => item.id === expenseFormId);
        if (index < 0) throw new LedgerChangeError("这笔支出已删除，请重新记一笔。");
        const currentImages = receipts.normalizeList(trip.expenses[index].receiptImages) || [];
        if (receiptChange.changed && (currentImages.length !== receiptChange.original.length
          || currentImages.some((image, i) => image !== receiptChange.original[i]))) {
          throw new LedgerChangeError("这笔支出的凭证已在另一个页面更新，请重新打开后再编辑。");
        }
        const nextImages = receiptChange.changed ? receiptChange.images : currentImages;
        if (nextImages.length) expense.receiptImages = nextImages;
        trip.expenses[index] = expense;
      } else {
        if (receiptChange.images.length) expense.receiptImages = receiptChange.images;
        trip.expenses.push(expense);
      }
    }, error));
    if (success) {
      if (pickedCategory) globalThis.TravelCategories.remember(title, category);
      expenseSheet.close();
      expenseOnSaved?.();
      notify(expenseFormId ? "支出已更新" : "已记下一笔");
    }
  }

  async function deleteExpense() {
    if (expenseSheet.dataset.saving || !expenseFormId || !confirm("删除这笔支出？AA 结算会随之更新。")) return;
    const success = await whileSaving(expenseSheet, () => save((current) => {
      const trip = getCurrentTrip(current, expenseFormTripId);
      trip.expenses = trip.expenses.filter((item) => item.id !== expenseFormId);
    }, $("expense-error")));
    if (success) {
      expenseSheet.close();
      notify("支出已删除");
    }
  }

  function openReceiptBatch(trip) {
    const openedExpenses = new Map(trip.expenses.map((expense) => [expense.id, expense]));
    const latestTrip = () => {
      const active = getTrip() || state.trips[0];
      return active?.id === trip.id ? active : null;
    };
    const commit = async (assignments, errorElement) => {
      let added = 0;
      let skipped = 0;
      let duplicateOnly = false;
      const success = await save((current) => {
        const active = current.trips.find(({id}) => id === current.activeId) || current.trips[0];
        if (active?.id !== trip.id) throw new LedgerChangeError("旅行已切换，请关闭窗口后在原账本重新补传。");
        const currentExpenses = new Map(active.expenses.map((expense) => [expense.id, expense]));
        for (const {expenseId, image} of assignments) {
          const expense = currentExpenses.get(expenseId);
          const opened = openedExpenses.get(expenseId);
          if (!expense || !opened || ["date", "amountCents", "title", "place"].some((field) => expense[field] !== opened[field])) {
            throw new LedgerChangeError("有支出已改动，请关闭窗口并重新核对后补传。");
          }
          const receipt = receipts.normalize(image);
          if (!receipt) throw new LedgerChangeError("有照片无法读取，请重新选择后保存。");
          const saved = receipts.normalizeList(expense.receiptImages);
          if (!saved) throw new LedgerChangeError("有支出的凭证无法读取，请先打开该笔支出检查。");
          if (saved.includes(receipt)) {
            skipped++;
            continue;
          }
          if (saved.length >= receipts.maxPerExpense) {
            throw new LedgerChangeError(`「${expense.title}」已满 ${receipts.maxPerExpense} 张，请修改这次的选择。`);
          }
          expense.receiptImages = [...saved, receipt];
          added++;
        }
        duplicateOnly = !added && skipped > 0;
        return added > 0;
      }, errorElement);
      if (!success && !duplicateOnly) return false;
      notify(added ? `已补上 ${added} 张凭证${skipped ? `，跳过 ${skipped} 张重复照片` : ""}。` : "所选照片已在对应账目中。");
      requestAnimationFrame(() => document.querySelector('[data-action="receipt-batch"]')?.focus({preventScroll: true}));
      return true;
    };
    globalThis.TravelReceiptBatch.open({trip, getTrip: latestTrip, commit, openPhoto: receiptEditor.openPhoto});
  }

  function openSwitch() {
    $("trip-list").innerHTML = state.trips.map((trip) => {
      const dates = formatTripDates(trip);
      return `<button type="button" class="trip-choice" data-action="select-trip" data-id="${escapeHtml(trip.id)}">
        <strong>${escapeHtml(trip.name)}</strong>
        <span>${trip.id === state.activeId ? "当前账本 · " : ""}${trip.members.length} 人 · ${trip.expenses.length} 笔${dates ? ` · ${dates}` : ""}</span>
      </button>`;
    }).join("");
    switchSheet.showModal();
  }

  function hasBill(trip) {
    return Boolean(trip?.expenses.length || trip?.payments?.length);
  }

  function openSettlement(trip) {
    settlementTripId = trip.id;
    settlementMode = "combined";
    setMessage($("settlement-notice"));
    renderSettlement(trip);
    settlementSheet.showModal();
  }

  function renderSettlement(trip) {
    const summary = summarize(trip);
    $("settlement-body").innerHTML = globalThis.TravelSettlementView.render(trip, summary, {escapeHtml, money, readableDate}, settlementMode);
    field?.settlement($("settlement-body"), settlementMode, trip, summary, viewContext);
    $("copy-settlement").disabled = !hasBill(trip);
    $("export-settlement").disabled = !hasBill(trip) || exportingWorkbook;
  }

  async function copySettlement(trip, includeDetails = false) {
    const {transfers, totalCents} = summarize(trip);
    const names = Object.fromEntries(trip.members.map(({id, name}) => [id, name]));
    const lines = transfers.map(({fromId, toId, amountCents}) =>
      `${names[fromId]} 转给 ${names[toId]} ${money(amountCents)}`);
    const details = includeDetails ? ["", "支出明细", ...[...trip.expenses]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(({date, title, amountCents, payerId}) => `${date} ${title} ${money(amountCents)}（${names[payerId]}垫付）`)] : [];
    const text = [`${trip.name} · AA 结算`, `总支出 ${money(totalCents)} · ${trip.expenses.length} 笔`,
      ...(trip.payments?.length ? [`已计入 ${trip.payments.length} 笔转账，以下为剩余结算。`] : []),
      ...(lines.length ? lines : ["已结清，无需再转账。"]), ...details].join("\n");
    const copied = includeDetails ? "账单已复制，可以到微信粘贴。" : "结算已复制";
    try {
      await navigator.clipboard.writeText(text);
      notify(copied);
      return;
    } catch {
      if (!settlementSheet.open) openSettlement(trip);
      $("copy-fallback").hidden = false;
      const field = $("copy-text");
      field.value = text;
      field.focus();
      field.select();
      field.setSelectionRange(0, text.length);
      try {
        if (document.execCommand?.("copy")) notify(copied);
      } catch { /* Selected text stays available for manual copying. */ }
    }
  }

  async function restoreBackup(file) {
    if (!file) return;
    try {
      const incoming = await globalThis.TravelBackup.read(file);
      if (!incoming.trips.length) return notify("这份备份没有旅行账本。");
      const exchange = globalThis.TripExchange;
      const baseline = await storage.read();
      const preview = exchange.plan(baseline, incoming);
      if (!await exchange.review(preview, incoming.share)) return;
      const success = await save(current => {
        if (!exchange.equal(current, baseline)) throw new LedgerChangeError("账本刚有变化，请重新选择文件核对差异。");
        current.trips = preview.next.trips;
        current.activeId = preview.next.activeId;
      });
      if (success) notify(`已合并 ${preview.counts.added} 项，保留本机冲突项 ${preview.counts.conflicts} 项。`);
    } catch (error) {
      notify(error.message || "这份备份无法恢复。");
    }
  }

  async function exportSettlement(trip, button) {
    if (exportingWorkbook || !hasBill(trip)) return;
    const buttonLabel = button.textContent;
    exportingWorkbook = true;
    button.disabled = true;
    button.textContent = "正在导出…";
    button.setAttribute("aria-busy", "true");
    try {
      const hasPhotos = trip.expenses.some(({receiptImages}) => receiptImages != null
        && (!Array.isArray(receiptImages) || receiptImages.length));
      const photos = hasPhotos ? await globalThis.TravelExportReceipts.prepare(trip.expenses) : undefined;
      const workbook = globalThis.TripExport.makeWorkbook(trip, summarize(trip), photos);
      const url = URL.createObjectURL(workbook);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      const download = document.createElement("a");
      const safeName = trip.name.replace(/[\\/:*?"<>|]/g, "_");
      download.href = url;
      download.download = `${safeName}-AA账单.xlsx`;
      document.body.append(download);
      download.click();
      download.remove();
      notify(photos?.size ? "Excel 已导出，含凭证照片。" : "Excel 账单已生成");
    } catch (error) {
      notify(error?.name === "TravelReceiptExportError" ? error.message : "Excel 账单暂时无法生成。请重试，或先复制结算结果。");
    } finally {
      exportingWorkbook = false;
      button.textContent = buttonLabel;
      button.removeAttribute("aria-busy");
      button.disabled = false;
      $("export-settlement").disabled = !hasBill(getTrip(settlementTripId));
    }
  }

  function samplePlan(tripId) {
    const noodleId = `${tripId}-food-noodles`;
    return {
      restaurants: [
        { id: noodleId, name: "古城米线铺", city: "大理", address: "大理古城",
          dishes: "砂锅米线、烤乳扇", notes: "示例餐厅", link: "", visited: false },
        { id: `${tripId}-food-dinner`, name: "巷口菌菇锅", city: "丽江", address: "丽江古城",
          dishes: "菌菇锅", notes: "晚餐备选 · 示例餐厅", link: "", visited: false }
      ],
      itinerary: [
        { id: `${tripId}-plan-1`, title: "入住古城客栈", date: "2026-10-01", time: "15:00",
          kind: "住宿", place: "丽江", notes: "到店后放行李" },
        { id: `${tripId}-plan-2`, title: "大理站集合", date: "2026-10-02", time: "10:30",
          kind: "交通", place: "大理", notes: "出站后在广场集合" },
        { id: `${tripId}-plan-3`, title: "古城米线铺", date: "2026-10-02", time: "12:00",
          kind: "用餐", place: "大理", notes: "午餐", restaurantId: noodleId }
      ]
    };
  }

  function addSample() {
    const existing = state.trips.find((trip) => trip.isDemo);
    if (existing) return selectTrip(existing.id);
    const id = uid();
    const [you, li, chen] = [`${id}-1`, `${id}-2`, `${id}-3`];
    const members = [{id: you, name: "你"}, {id: li, name: "小李"}, {id: chen, name: "小陈"}];
    const rows = [
      ["古城客栈", 90000, li, [you, li, chen], "2026-10-01", "住宿", "丽江"],
      ["大理站打车", 12000, you, [you, li], "2026-10-02", "交通", "大理"],
      ["银手镯", 18000, chen, [chen], "2026-10-02", "购物", "丽江"]
    ];
    const expenses = rows.map(([title, amountCents, payerId, participantIds, date, category, place]) =>
      ({id: uid(), title, amountCents, payerId, participantIds, date, category, place}));
    save((current) => {
      const prior = current.trips.find((trip) => trip.isDemo);
      if (!prior) current.trips.unshift({id, name: APP_NAME, members, expenses, isDemo: true,
        startDate: "2026-10-01", endDate: "2026-10-02", ...samplePlan(id)});
      current.activeId = prior?.id || id;
    });
  }

  async function selectTrip(id) {
    categoriesFilter = "";
    if (await save((current) => {
      getCurrentTrip(current, id);
      current.activeId = id;
    })) {
      setMessage($("status"));
      if (switchSheet.open) switchSheet.close();
    }
  }

  function mayClose(dialog) {
    if (dialog.dataset.saving) return false;
    return !dialog.dataset.dirty || confirm("离开后，这次填写的内容不会保存。要关闭吗？");
  }

  function refreshExpenseContext() {
    const date = $("expense-date").value;
    if (expenseFromAI) {
      const missing = [];
      if (!parseAmount($("expense-amount").value)) missing.push("金额");
      if (!$("expense-title").value.trim()) missing.push("项目");
      if (!Number.isFinite(calendarDay(date))) missing.push("日期");
      if (!getPayer()) missing.push("垫付人");
      if (!getSelected().length) missing.push("分摊人");
      return setMessage($("expense-context"), missing.length ? `还需填写或选择${missing.join("、")}` : "核对支出和分摊后保存");
    }
    const origin = expenseLinks.itineraryId ? "行程" : "餐厅";
    const linked = Boolean(expenseLinks.itineraryId || expenseLinks.restaurantId);
    setMessage($("expense-context"), linked
      ? (date ? `来自${origin} · ${readableDate(date)}` : `来自${origin}`) : "");
  }

  const aiText = (value) => typeof value === "string" ? value.trim() : "";

  async function commitAutoExpenses(tripId, actions, {receipts: actionReceipts} = {}) {
    const saved = [];
    if (activeView !== "ai" || !actions.some((action) => action.autoSaveEligible)) return {saved};
    const records = new Map();
    const todayValue = today();
    const success = await save((current) => {
      if (activeView !== "ai") return false;
      const trip = getAITrip(current, tripId);
      if (trip.members.length !== 1) return false;
      const [{id: payerId}] = trip.members;
      for (const [index, action] of actions.entries()) {
        const {kind, autoSaveEligible, paymentState, currency, date, amountCents} = action;
        const title = aiText(action.title);
        if (kind !== "expense" || !autoSaveEligible || !["completed", "stated"].includes(paymentState)
          || currency !== "CNY" || !Number.isFinite(calendarDay(date)) || date > todayValue
          || !title || title.length > 70 || !Number.isSafeInteger(amountCents)
          || parseAmount((amountCents / 100).toFixed(2)) !== amountCents) continue;
        if (trip.expenses.some((entry) => entry.date === date && entry.amountCents === amountCents)) continue;
        const category = categories.includes(action.category) ? action.category : "其他";
        const record = {scope: "trip", id: uid(), title, amountCents, payerId, participantIds: [payerId], date,
          category, place: aiText(action.place).slice(0, 24)};
        const receipt = receipts.normalize(actionReceipts?.get(index));
        if (receipt) record.receiptImages = [receipt];
        if (globalThis.TripDuplicates?.find(trip,record).length) continue;
        trip.expenses.push(record);
        saved.push({index, id: record.id});
        records.set(record.id, JSON.stringify(record));
      }
      return saved.length > 0;
    });
    if (!success) return {saved: []};
    const undo = () => save((current) => {
      const trip = getCurrentTrip(current, tripId);
      const unchanged = trip.expenses.filter((entry) => records.get(entry.id) === JSON.stringify(entry));
      if (unchanged.length !== records.size) {
        throw new LedgerChangeError("这批支出已有修改或删除。请到「记账」里单独处理。");
      }
      trip.expenses = trip.expenses.filter((entry) => !records.has(entry.id));
    });
    return {saved, undo};
  }

  function editSavedExpense(tripId, expenseId, {isCurrent} = {}) {
    if (activeView !== "ai" || expenseSheet.open || isCurrent?.() === false) return false;
    try {
      const trip = getAITrip(state, tripId);
      const expense = trip.expenses.find(({id}) => id === expenseId);
      if (expense) return openExpenseForm(trip, expense);
      notify("这笔支出已经删除。");
    } catch (error) {
      notify(error instanceof LedgerChangeError ? error.message : "暂时读不到这趟旅行。");
    }
    return false;
  }

  function reviewAIAction(tripId, action, onSaved, {receipt, isCurrent} = {}) {
    if (isCurrent?.() === false) return false;
    if (activeView !== "ai" || !["itinerary", "restaurant", "expense"].includes(action?.kind)) {
      notify("这条草稿无法在当前功能中打开。");
      return false;
    }

    let trip;
    try {
      trip = getAITrip(state, tripId);
    } catch (error) {
      notify(error instanceof LedgerChangeError ? error.message : "暂时读不到这趟旅行。");
      return false;
    }

    const context = {
      ...viewContext,
      getTrip: () => trip,
      setView: () => setView("ai"),
      update: async (id, mutate, errorElement) => {
        const success = await save((current) => {
          if (id !== tripId) throw new LedgerChangeError("这条草稿属于另一趟旅行。");
          return mutate(getAITrip(current, tripId));
        }, errorElement);
        if (success) onSaved?.();
        return success;
      }
    };
    const date = Number.isFinite(calendarDay(action.date)) ? action.date : "";
    if (action.kind === "itinerary") {
      const kind = action.category === "餐饮" ? "用餐" : aiText(action.category);
      return globalThis.TravelItinerary.open(context, {draft: {
        title: aiText(action.title), date, time: aiText(action.time), kind,
        place: aiText(action.place), notes: aiText(action.notes)
      }});
    }
    if (action.kind === "restaurant") {
      return globalThis.TravelRestaurants.open(context, {
        name: aiText(action.name), city: aiText(action.city), address: aiText(action.address),
        dishes: aiText(action.dishes), notes: aiText(action.notes), link: readLink(aiText(action.link))
      });
    }

    if (expenseSheet.open) return false;
    const cents = action.amountCents;
    const amountCents = Number.isSafeInteger(cents) && parseAmount((cents / 100).toFixed(2)) === cents ? cents : null;
    const category = categories.includes(action.category) ? action.category : "其他";
    const receiptImage = receipts.normalize(receipt);
    return openExpenseForm(trip, null, {title: aiText(action.title), amountCents, date, category,
      place: aiText(action.place), receiptImages: receiptImage ? [receiptImage] : []}, {fromAI: true, onSaved});
  }

  function handleAction(button) {
    const trip = getTrip() || state.trips[0];
    const action = button.dataset.action;
    if (field?.handle(action, button, trip, viewContext)) return;
    if (action.startsWith("plan-")) return globalThis.TravelItinerary.handle(action, button, viewContext);
    if (action.startsWith("food-")) return globalThis.TravelRestaurants.handle(action, button, viewContext);
    switch (action) {
      case "new-trip": return openTripForm();
      case "demo": return addSample();
      case "switch": return openSwitch();
      case "select-trip": return selectTrip(button.dataset.id);
      case "edit-trip": if (trip) openTripForm(trip); return;
      case "settings-export": if (hasBill(trip)) void exportSettlement(trip, button); return;
      case "settings-copy": if (hasBill(trip)) void copySettlement(trip, true); return;
      case "settings-share": if (hasBill(trip)) globalThis.TripExchange.openShare(trip); return;
      case "settings-backup": {
        try { globalThis.TravelBackup.download(state); notify("JSON 备份已生成。"); }
        catch (error) { notify(error.message || "暂时无法生成备份。"); }
        return;
      }
      case "settings-restore": return $("trip-restore-input").click();
      case "settings-updates": return $("app-updates").click();
      case "new-common": if (trip) openExpenseForm(trip, null, {scope: "common"}); return;
      case "new-expense": if (trip) openExpenseForm(trip); return;
      case "receipt-batch": if (trip?.expenses.length) openReceiptBatch(trip); return;
      case "edit-expense": {
        const expense = trip?.expenses.find((item) => item.id === button.dataset.id);
        if (expense) openExpenseForm(trip, expense);
        return;
      }
      case "delete-expense": return deleteExpense();
      case "settle": if (trip) openSettlement(trip); return;
      case "settlement-mode": {
        const active = getTrip(settlementTripId);
        const mode = button.dataset.mode;
        if (settlementSheet.open && active && ["combined", "personal"].includes(mode) && mode !== settlementMode) {
          settlementMode = mode;
          renderSettlement(active);
          settlementSheet.querySelector("[data-action='settlement-mode'][aria-pressed='true']")?.focus({preventScroll: true});
        }
        return;
      }
      case "copy": {
        const active = getTrip(settlementTripId);
        if (active) void copySettlement(active);
        return;
      }
      case "export": {
        const active = getTrip(settlementTripId);
        if (active) void exportSettlement(active, button);
        return;
      }
      case "reset-filters":
        categoriesFilter = "";
        render();
        return;
    }
  }

  $("trip-form").addEventListener("submit", saveTrip);
  $("trip-restore-input").addEventListener("change", ({target}) => {
    const file = target.files[0];
    target.value = "";
    void restoreBackup(file);
  });
  $("expense-form").addEventListener("submit", saveExpense);
  $("expense-category").innerHTML = categories.map((name) => `<option>${name}</option>`).join("");
  $("expense-category").addEventListener("change", () => {
    pickedCategory = true;
    if (!$("quick-entry").hidden) setMessage($("quick-feedback"), "保存后，本机会记住同名项目的分类。");
  });
  $("expense-title").addEventListener("input", () => {
    if (!pickedCategory && !$("quick-entry").hidden) {
      $("expense-category").value = globalThis.TravelCategories.classify($("expense-title").value);
      setMessage($("quick-feedback"));
    }
  });
  $("quick-fill").addEventListener("click", applyQuick);
  $("quick-text").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      applyQuick();
    }
  });
  for (const [sheet, message] of [[tripSheet, $("trip-error")], [expenseSheet, $("expense-error")]]) {
    sheet.addEventListener("input", (event) => {
      sheet.dataset.dirty = "1";
      if (sheet === expenseSheet) {
        globalThis.TripDuplicates?.reset();
        clearExpenseProblem();
        updateSplitPreview();
        if (expenseFromAI || event.target.id === "expense-date") refreshExpenseContext();
      } else setMessage(message);
    });
    sheet.addEventListener("cancel", (event) => {
      if (!mayClose(sheet)) event.preventDefault();
    });
    sheet.addEventListener("close", () => { sheet.dataset.dirty = ""; });
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-close")) {
      const dialog = button.closest("dialog");
      if (dialog && mayClose(dialog)) dialog.close();
    } else if (button.dataset.split) {
      updateSelected(button.dataset.split);
    } else if (button.dataset.view) {
      const view = button.dataset.view;
      if (["spending","audit"].includes(view) && settlementSheet.open && settlementSheet.contains(button)) settlementSheet.close();
      setView(view);
      const target = view === "spending" ? $("spending-title") : null;
      (target || $("content").querySelector(".travel-nav [aria-current='page']"))?.focus({preventScroll: true});
    } else if (button.dataset.filter === "category") {
      const {value} = button.dataset;
      categoriesFilter = value;
      render();
      const replacement = [...$("content").querySelectorAll("button[data-filter='category']")]
        .find((chip) => chip.dataset.value === value);
      replacement?.focus();
    } else if (ledgerReady && button.dataset.action) {
      handleAction(button);
    }
  });

  storage.subscribe(() => void refresh());
  document.addEventListener("visibilitychange", () => {
    // Returning from a photo picker or a payment app must not reset an open form.
    if (!globalThis.TripWorkshop && document.visibilityState === "visible"
        && !document.querySelector("dialog[open]") && activeView !== "settings") void refresh();
  });

  async function initializeLedger() {
    try {
      state = await storage.init({empty: blankState, validate: validateLedgerState});
    } catch (error) {
      $("startup-loading").hidden = true;
      return showReadFailure(error);
    }
    ledgerReady = true;
    newTripButton.disabled = false;
    field?.mount(viewContext);
    renderLedgerState();
  }

  void initializeLedger();
})();
