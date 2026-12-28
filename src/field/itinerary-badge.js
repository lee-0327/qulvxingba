(() => {
  "use strict";

  const PREVIEW_LIMIT = 3;
  const MAX_CUE_VIEWS = 2;
  const BADGE_CUE_KEY = "qulvxingba-cue-receipt-badge-v1";
  const STICKY_CUE_KEY = "qulvxingba-cue-sticky-note-v1";

  const currency = new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    currencyDisplay: "narrowSymbol"
  });
  const money = (cents) => currency.format(cents / 100);

  const receiptIcon = '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5h11v15l-2.2-1.4-2.2 1.4-2.2-1.4-2.2 1.4-2.2-1.4v-15Z"/><path d="M7.5 6.8h5M7.5 10h5M7.5 13h3.2"/></svg>';
  const caretIcon = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>';
  const noteIcon = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3.5h12v9l-3.5 4H4v-13Z"/><path d="M12.5 16.5v-4h3.5"/><path d="M7 7.5h6M7 10.5h4"/></svg>';
  const bowlIcon = '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h14a7 7 0 0 1-14 0Z"/><path d="M6.5 16h7M8 5.5c0-1 .8-1.5.8-2.5M12 5.5c0-1 .8-1.5.8-2.5"/></svg>';
  const pawIcon = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="7.5" cy="9.5" r="2.1"/><circle cx="12" cy="7.3" r="2.2"/><circle cx="16.5" cy="9.5" r="2.1"/><path d="M12 12.2c-3.1 0-5.4 2.1-5.4 4.4 0 1.7 1.3 2.7 3 2.7 1 0 1.7-.4 2.4-.4s1.4.4 2.4.4c1.7 0 3-1 3-2.7 0-2.3-2.3-4.4-5.4-4.4Z"/></svg>';

  // Lightweight built-in static keyword -> category dictionary (no backend, zero user config).
  const KEYWORD_CATEGORIES = [
    ["餐饮", /早饭|早餐|午饭|午餐|晚饭|晚餐|夜宵|拉面|米线|火锅|烧烤|奶茶|咖啡|茶饮|甜品|面包|小吃|餐馆|餐厅|饭店|聚餐|自助|水果|零食|点心|啤酒|饮料|吃饭|点菜|外卖|烤鱼|面馆|粉/],
    ["交通", /打车|出租|滴滴|高德|网约车|地铁|公交|高铁|动车|火车|机票|航班|飞机|船票|轮渡|租车|油费|加油|过路费|停车|接机|送机|接站|送站|大巴|专车|单车|骑行/],
    ["住宿", /酒店|民宿|客栈|青旅|房费|住宿|标间|大床房|套房|旅馆|续住|押金|宾馆/],
    ["门票", /门票|通票|入园|景区|索道|缆车|摆渡车|观光车|博物馆|公园|演出|游船|漂流|展览|导游|讲解/],
    ["购物", /伴手礼|特产|纪念品|手信|手镯|饰品|衣服|鞋|包|免税|代购|买买买|超市|文创|明信片|冰箱贴/],
    ["日用", /雨伞|防晒|纸巾|药|创可贴|矿泉水|充电宝|洗漱|日用|杂物|口罩|寄存|行李/]
  ];

  // Remember expanded stubs & "show all" state in memory across re-renders in this session.
  const openStubs = new Set();
  const expandedAllStubs = new Set();

  let stickyEl = null;
  let stickyState = null;
  let activeCtx = null;
  let stampTimer = null;
  let mounted = false;

  function readCount(key) {
    try {
      const value = Number(localStorage.getItem(key) || "0");
      return Number.isFinite(value) && value >= 0 ? value : 0;
    } catch {
      return 0;
    }
  }

  function bumpCount(key) {
    const next = readCount(key) + 1;
    try { localStorage.setItem(key, String(next)); } catch { /* Ignore private-mode storage errors. */ }
    return next;
  }

  function shouldShowBadgeCue() {
    return readCount(BADGE_CUE_KEY) < MAX_CUE_VIEWS;
  }

  function shouldShowStickyCue() {
    return readCount(STICKY_CUE_KEY) < MAX_CUE_VIEWS;
  }

  function classifyCategory(text, fallbackKind) {
    const clean = String(text || "").normalize("NFKC").trim();
    for (const [category, pattern] of KEYWORD_CATEGORIES) {
      if (pattern.test(clean)) return category;
    }
    const valid = globalThis.TravelCategories?.expenseNames || ["餐饮", "住宿", "交通", "门票", "购物", "日用", "其他"];
    if (fallbackKind === "用餐") return "餐饮";
    if (fallbackKind === "游玩" && /门票|通票|入园|景区|缆车|索道/.test(clean)) return "门票";
    return valid.includes(fallbackKind) ? fallbackKind : "其他";
  }

  function parseStickyDraft(rawText, planItem) {
    const text = String(rawText || "").normalize("NFKC").trim();
    if (!text) return null;
    const ledger = globalThis.TripLedger;
    if (!ledger) return null;

    const quick = ledger.parseQuickEntry(text);
    if (quick) {
      const title = quick.title.slice(0, 70);
      return {
        title,
        amountCents: quick.amountCents,
        category: classifyCategory(title, planItem?.kind)
      };
    }

    // Bare amount when attached to an itinerary stop: use the stop title automatically.
    const bareAmount = ledger.parseAmount(text);
    if (bareAmount && planItem?.title) {
      const title = planItem.title.slice(0, 70);
      return {
        title,
        amountCents: bareAmount,
        category: classifyCategory(title, planItem.kind)
      };
    }
    return null;
  }

  function summarizeStub(expenses) {
    const totalCents = expenses.reduce((sum, row) => sum + (Number(row.amountCents) || 0), 0);
    const counts = new Set(expenses.map((row) => new Set(row.participantIds || []).size).filter((n) => n > 0));
    let aaLabel = `${expenses.length}笔`;
    if (counts.size === 1) {
      const [only] = counts;
      if (only > 1) {
        aaLabel = expenses.length === 1 ? `${only}人AA` : `${expenses.length}笔·${only}人AA`;
      } else if (expenses.length === 1) {
        aaLabel = "1笔";
      }
    } else if ([...counts].some((n) => n > 1)) {
      aaLabel = `${expenses.length}笔·含AA`;
    }
    return { totalCents, aaLabel };
  }

  function buildExpenseMap(trip) {
    const map = new Map();
    for (const expense of trip?.expenses || []) {
      if (expense?.scope === "common") continue;
      const id = expense?.itineraryId;
      if (!id) continue;
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(expense);
    }
    return map;
  }

  function renderRestaurantSticker(item, restaurant, escapeHtml) {
    if (!item?.restaurantId || !restaurant) return "";
    return `<span class="plan-food-sticker" aria-label="来自吃什么收藏的餐厅">${bowlIcon}<span>想吃已排期</span></span>`;
  }

  function renderLinkedCosts(expenses, trip, item, escapeHtml) {
    if (!expenses?.length) return "";
    const { totalCents, aaLabel } = summarizeStub(expenses);
    const names = Object.fromEntries((trip?.members || []).map(({ id, name }) => [id, name]));
    const planId = item?.id || "";
    const isOpen = Boolean(planId && openStubs.has(planId));
    const showAll = Boolean(planId && expandedAllStubs.has(planId));
    const hiddenCount = Math.max(0, expenses.length - PREVIEW_LIMIT);

    const rows = expenses.map((expense, index) => {
      const payer = names[expense.payerId] || "成员";
      const splitCount = new Set(expense.participantIds || []).size;
      const splitText = splitCount > 1
        ? `${splitCount}人AA`
        : (expense.participantIds?.[0] === expense.payerId ? "个人花销" : "1人承担");
      const extraHidden = !showAll && index >= PREVIEW_LIMIT ? " hidden" : "";
      return `<button type="button" class="plan-cost-row receipt-stub-row" data-action="edit-expense" data-id="${escapeHtml(expense.id)}"${extraHidden} aria-label="查看或编辑支出 ${escapeHtml(expense.title)} ${money(expense.amountCents)}">
        <span class="receipt-stub-copy">
          <span class="receipt-stub-title">${escapeHtml(expense.title)}</span>
          <span class="receipt-stub-sub">${escapeHtml(payer)}垫付 · ${escapeHtml(splitText)}</span>
        </span>
        <strong class="receipt-stub-price">${money(expense.amountCents)}</strong>
      </button>`;
    }).join("");

    const moreButton = hiddenCount > 0
      ? `<button type="button" class="receipt-stub-more" data-action="receipt-stub-more" data-plan-id="${escapeHtml(planId)}" aria-expanded="${showAll}">${showAll ? "收起其余明细 ▴" : `展开其余 ${hiddenCount} 笔 ▾`}</button>`
      : "";

    const safePlanId = escapeHtml(planId);
    const safeTitle = escapeHtml(item?.title || "此站");

    return `<details class="plan-costs receipt-stub" data-receipt-plan="${safePlanId}"${isOpen ? " open" : ""}>
      <summary class="receipt-badge" aria-label="${safeTitle}已记 ${money(totalCents)}，${escapeHtml(aaLabel)}，点此原地展开或收起小票明细">
        <span class="receipt-badge-main">
          <span class="receipt-badge-icon">${receiptIcon}</span>
          <span class="receipt-badge-amount">${money(totalCents)}</span>
          <span class="receipt-badge-meta">${escapeHtml(aaLabel)}</span>
        </span>
        <span class="receipt-badge-caret" aria-hidden="true">${caretIcon}</span>
      </summary>
      <div class="receipt-stub-body">
        <div class="receipt-stub-list">${rows}</div>
        ${moreButton}
        <div class="receipt-stub-foot">
          <span class="receipt-stub-hint">点明细可改账</span>
          <button type="button" class="receipt-stub-quick" data-action="sticky-note-open" data-plan-id="${safePlanId}">${noteIcon}<span>便利贴速记</span></button>
        </div>
      </div>
    </details>`;
  }

  function enhanceItinerary(panel, trip, ctx) {
    if (!panel || !trip) return;
    activeCtx = ctx;
    let badgeCuePlaced = false;
    const allowBadgeCue = shouldShowBadgeCue();

    for (const itemEl of panel.querySelectorAll(".plan-item")) {
      const planId = itemEl.dataset.planId;
      const card = itemEl.querySelector(".plan-card");
      const stub = itemEl.querySelector(".plan-costs.receipt-stub");
      const actions = itemEl.querySelector(".item-actions");
      if (!card || !actions) continue;

      if (stub) {
        card.classList.add("has-receipt-stub");
        if (allowBadgeCue && !badgeCuePlaced && !stub.open) {
          badgeCuePlaced = true;
          const cue = document.createElement("span");
          cue.className = "receipt-cue";
          cue.textContent = "↑ 点锯齿小票角标，原地展开花销明细";
          stub.insertAdjacentElement("afterend", cue);
        }
      } else if (!actions.querySelector('[data-action="sticky-note-open"]')) {
        // Lightweight sticky-note trigger without crowding the main card.
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "plan-sticky-trigger";
        btn.dataset.action = "sticky-note-open";
        btn.dataset.planId = planId;
        btn.setAttribute("aria-label", `便利贴速记 · ${itemEl.querySelector("h3")?.textContent || ""}`);
        btn.innerHTML = `${noteIcon}<span>便签记</span>`;
        actions.append(btn);
      }
    }
  }

  // Track receipt-stub open/close state and retire the contextual micro-cue after 2 opens.
  if (typeof document !== "undefined") {
    document.addEventListener("toggle", ({ target }) => {
      if (!(target instanceof HTMLDetailsElement) || !target.matches(".plan-costs.receipt-stub[data-receipt-plan]")) return;
      const planId = target.dataset.receiptPlan;
      if (target.open) {
        openStubs.add(planId);
        const next = bumpCount(BADGE_CUE_KEY);
        if (next >= MAX_CUE_VIEWS) {
          for (const cue of document.querySelectorAll(".receipt-cue")) cue.remove();
        }
      } else {
        openStubs.delete(planId);
      }
    }, true);
  }

  // ── Slide-out Washi Sticky-Note Bar ────────────────────────────────────────

  function ensureStickyBar() {
    if (stickyEl && document.body.contains(stickyEl)) return stickyEl;
    const el = document.createElement("aside");
    el.id = "washi-sticky-bar";
    el.className = "washi-sticky-bar";
    el.setAttribute("role", "region");
    el.setAttribute("aria-label", "和纸速记便利贴");
    el.hidden = true;
    el.innerHTML = `<div class="washi-sticky-tape" aria-hidden="true"></div>
      <div class="washi-sticky-head">
        <div class="washi-sticky-badge">${noteIcon}<span id="washi-sticky-label">便签速记</span></div>
        <button type="button" class="washi-sticky-close" data-action="sticky-note-close" aria-label="撕掉便利贴">×</button>
      </div>
      <div id="washi-sticky-input-wrap" class="washi-sticky-input-row">
        <input id="washi-sticky-input" class="washi-sticky-input" type="text" maxlength="100" autocomplete="off" placeholder="输入项目和金额，如 拉面 55">
      </div>
      <p id="washi-sticky-summary" class="washi-sticky-summary" aria-live="polite"></p>
      <div id="washi-sticky-chips" class="washi-sticky-chips"></div>
      <p id="washi-sticky-error" class="washi-sticky-error" role="alert" hidden></p>
      <div class="washi-sticky-actions">
        <button type="button" class="washi-sticky-full" data-action="sticky-note-full">详细表单</button>
        <button type="button" class="washi-sticky-save" id="washi-sticky-save" data-action="sticky-note-save">贴进账本</button>
      </div>
      <p id="washi-sticky-cue" class="washi-sticky-cue" hidden>← 左滑撕掉 · 点「贴进账本」直接入账</p>
      <div id="washi-paw-stamp" class="washi-paw-stamp" hidden aria-live="polite">
        <span class="washi-paw-seal">${pawIcon}<span>已贴入账本</span></span>
      </div>`;
    document.body.append(el);
    bindStickyEvents(el);
    stickyEl = el;
    return el;
  }

  function bindStickyEvents(el) {
    const input = el.querySelector("#washi-sticky-input");
    input.addEventListener("input", () => {
      if (!stickyState) return;
      stickyState.rawText = input.value;
      stickyState.draft = parseStickyDraft(input.value, stickyState.plan);
      stickyState.error = "";
      renderStickyContents();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        void commitStickyNote();
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeStickyNote("escape");
      }
    });

    // Swipe-left to tear off the sticky note (touch + mouse pointer).
    let drag = null;
    el.addEventListener("pointerdown", (event) => {
      if (event.button && event.button !== 0) return;
      if (event.target.closest("input, button")) return;
      drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, dx: 0, active: false };
      el.setPointerCapture?.(event.pointerId);
    });
    el.addEventListener("pointermove", (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.active && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        drag.active = true;
        el.classList.add("is-dragging");
      }
      if (!drag.active) return;
      drag.dx = Math.min(18, dx);
      const tilt = -0.6 + drag.dx * 0.055;
      const opacity = Math.max(0.25, 1 - Math.abs(Math.min(0, drag.dx)) / 190);
      el.style.transform = `translate(calc(-50% + ${drag.dx}px), 0) rotate(${tilt.toFixed(2)}deg)`;
      el.style.opacity = String(opacity);
    });
    const finishDrag = (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const finalDx = drag.dx;
      const wasActive = drag.active;
      drag = null;
      el.classList.remove("is-dragging");
      el.style.transform = "";
      el.style.opacity = "";
      if (wasActive && finalDx <= -68) {
        closeStickyNote("swipe");
      }
    };
    el.addEventListener("pointerup", finishDrag);
    el.addEventListener("pointercancel", finishDrag);
  }

  function renderStickyContents() {
    if (!stickyEl || !stickyState) return;
    const { trip, plan, mode, draft, payerId, splitMode, error, saving } = stickyState;
    const esc = activeCtx?.escapeHtml || ((s) => String(s));
    const payer = trip.members.find((m) => m.id === payerId) || trip.members[0];
    const memberCount = trip.members.length;
    const isMulti = memberCount > 1;

    const labelEl = stickyEl.querySelector("#washi-sticky-label");
    labelEl.textContent = mode === "suggest"
      ? (plan ? `剪贴便签 · ${plan.title}` : "剪贴便签 · 识别到一笔花销")
      : (plan ? `贴小票到「${plan.title}」` : "随手便签速记");

    const inputWrap = stickyEl.querySelector("#washi-sticky-input-wrap");
    const input = stickyEl.querySelector("#washi-sticky-input");
    inputWrap.hidden = mode === "suggest";
    if (mode !== "suggest") {
      input.placeholder = plan ? `输金额或项目，如 55 或 ${plan.title} 55` : "输入项目和金额，如 午饭拉面 55";
    }

    const summaryEl = stickyEl.querySelector("#washi-sticky-summary");
    if (draft) {
      const splitTag = !isMulti ? "个人" : (splitMode === "all" ? `${memberCount}人AA` : "仅垫付人");
      summaryEl.innerHTML = mode === "suggest"
        ? `刚识别到 <strong>${money(draft.amountCents)}</strong> · ${esc(draft.title)}（${esc(draft.category)} · ${esc(splitTag)}）`
        : `将记入：<strong>${money(draft.amountCents)}</strong> · ${esc(draft.title)}（${esc(draft.category)}）`;
      summaryEl.hidden = false;
    } else if (stickyState.rawText?.trim()) {
      summaryEl.textContent = "没识别到金额，请写如「拉面 55」或直接输入数字金额";
      summaryEl.hidden = false;
    } else {
      summaryEl.hidden = true;
    }

    const chipsEl = stickyEl.querySelector("#washi-sticky-chips");
    if (payer) {
      const payerBtn = isMulti
        ? `<button type="button" class="washi-chip-btn" data-action="sticky-note-cycle-payer" title="点击切换垫付人">垫付：${esc(payer.name)} ↻</button>`
        : "";
      const splitBtn = isMulti
        ? `<button type="button" class="washi-chip-btn" data-action="sticky-note-toggle-split" data-active="${splitMode === "all"}">${splitMode === "all" ? `全员AA (${memberCount}人)` : "仅垫付人"}</button>`
        : `<span class="washi-chip-btn" data-active="true">单人记账</span>`;
      const catChip = draft ? `<span class="washi-chip-btn">${esc(draft.category)}</span>` : "";
      chipsEl.innerHTML = payerBtn + splitBtn + catChip;
      chipsEl.hidden = !chipsEl.innerHTML;
    } else {
      chipsEl.hidden = true;
    }

    const errEl = stickyEl.querySelector("#washi-sticky-error");
    errEl.textContent = error || "";
    errEl.hidden = !error;

    const saveBtn = stickyEl.querySelector("#washi-sticky-save");
    saveBtn.disabled = saving || !draft;
    saveBtn.textContent = saving ? "贴入中…" : "贴进账本";

    const cueEl = stickyEl.querySelector("#washi-sticky-cue");
    cueEl.hidden = !shouldShowStickyCue();
  }

  function openStickyNote({ planId = "", mode = "quick", rawText = "", draft = null } = {}, ctx = activeCtx) {
    if (!ctx) return false;
    activeCtx = ctx;
    const trip = ctx.getTrip();
    if (!trip || !trip.members?.length) return false;

    const plan = planId ? (trip.itinerary || []).find((entry) => entry.id === planId) : null;
    const resolvedDraft = draft || (rawText ? parseStickyDraft(rawText, plan) : null);
    if (mode === "suggest" && !resolvedDraft) return false;

    const el = ensureStickyBar();
    clearTimeout(stampTimer);
    el.querySelector("#washi-paw-stamp").hidden = true;
    el.classList.remove("is-tearing");

    stickyState = {
      trip,
      plan,
      mode,
      rawText: rawText || "",
      draft: resolvedDraft,
      payerId: trip.members[0].id,
      splitMode: trip.members.length > 1 ? "all" : "payer",
      error: "",
      saving: false
    };

    const input = el.querySelector("#washi-sticky-input");
    input.value = stickyState.rawText;
    renderStickyContents();

    el.hidden = false;
    requestAnimationFrame(() => {
      if (!stickyEl || stickyEl.hidden) return;
      stickyEl.classList.add("is-open");
      if (mode !== "suggest") input.focus({ preventScroll: true });
    });
    return true;
  }

  function closeStickyNote(reason = "close") {
    if (!stickyEl || stickyEl.hidden) return;
    if (reason === "swipe" || reason === "close") {
      bumpCount(STICKY_CUE_KEY);
    }
    const el = stickyEl;
    stickyState = null;
    el.classList.remove("is-open");
    if (reason === "swipe") {
      el.classList.add("is-tearing");
      setTimeout(() => {
        if (!stickyState) {
          el.classList.remove("is-tearing");
          el.hidden = true;
        }
      }, 220);
    } else {
      setTimeout(() => {
        if (!stickyState) el.hidden = true;
      }, 200);
    }
  }

  function buildExpenseFromSticky(stateObj, ctx) {
    const { trip, plan, draft, payerId, splitMode } = stateObj;
    const participantIds = splitMode === "all" && trip.members.length > 1
      ? trip.members.map((m) => m.id)
      : [payerId];
    const clockDate = globalThis.TripField?.clock(trip).date || ctx.today();
    const date = plan?.date || clockDate;
    const restaurant = plan?.restaurantId
      ? (trip.restaurants || []).find((r) => r.id === plan.restaurantId)
      : null;
    const place = (restaurant?.city || plan?.place || "").slice(0, 24).replace(/[\ud800-\udbff]$/, "");
    return {
      scope: plan?.id || restaurant?.id ? "node" : "trip",
      id: ctx.uid(),
      title: draft.title.slice(0, 70),
      amountCents: draft.amountCents,
      payerId,
      participantIds,
      date,
      category: draft.category,
      place,
      ...(plan?.id ? { itineraryId: plan.id } : {}),
      ...(restaurant?.id ? { restaurantId: restaurant.id } : {})
    };
  }

  function openFullFormFromSticky() {
    if (!stickyState || !activeCtx) return;
    const { plan, draft } = stickyState;
    const ctx = activeCtx;
    const trip = ctx.getTrip();
    const clockDate = globalThis.TripField?.clock(trip).date || ctx.today();
    const restaurant = plan?.restaurantId
      ? (trip?.restaurants || []).find((r) => r.id === plan.restaurantId)
      : null;
    const place = (restaurant?.city || plan?.place || "").slice(0, 24).replace(/[\ud800-\udbff]$/, "");
    const payload = {
      title: draft?.title || restaurant?.name || plan?.title || "",
      amountCents: draft?.amountCents || null,
      date: plan?.date || clockDate,
      category: draft?.category || classifyCategory(plan?.title || "", plan?.kind),
      place,
      ...(plan?.id ? { itineraryId: plan.id } : {}),
      ...(restaurant?.id ? { restaurantId: restaurant.id } : {})
    };
    closeStickyNote("handoff");
    ctx.record(payload);
  }

  async function commitStickyNote() {
    if (!stickyState || !activeCtx || stickyState.saving) return;
    const ctx = activeCtx;
    const stateObj = stickyState;
    if (!stateObj.draft) {
      stateObj.error = "请先输入金额，例如「拉面 55」";
      renderStickyContents();
      return;
    }

    const latestTrip = ctx.getTrip();
    if (!latestTrip || latestTrip.id !== stateObj.trip.id) {
      closeStickyNote("trip-changed");
      return;
    }

    const expense = buildExpenseFromSticky(stateObj, ctx);
    const duplicates = globalThis.TripDuplicates?.find?.(latestTrip, expense) || [];
    if (duplicates.length > 0) {
      stateObj.error = "账本里已有同日、同名、同金额支出，请点「详细表单」核对。";
      renderStickyContents();
      return;
    }

    stateObj.saving = true;
    stateObj.error = "";
    renderStickyContents();

    const success = await ctx.update(latestTrip.id, (trip) => {
      const memberIds = new Set(trip.members.map((m) => m.id));
      if (![expense.payerId, ...expense.participantIds].every((id) => memberIds.has(id))) {
        throw new ctx.LedgerChangeError("同行人名单已更新，请重新打开便签。");
      }
      trip.expenses.push(expense);
    });

    if (!stickyState || stickyState !== stateObj) return;
    stateObj.saving = false;

    if (!success) {
      stateObj.error = "暂时未能保存，请再试一次。";
      renderStickyContents();
      return;
    }

    if (expense.itineraryId) openStubs.add(expense.itineraryId);
    bumpCount(STICKY_CUE_KEY);

    const stamp = stickyEl?.querySelector("#washi-paw-stamp");
    if (stamp) stamp.hidden = false;
    ctx.notify(`已贴入账本 · ${expense.title} ${money(expense.amountCents)}`);

    stampTimer = setTimeout(() => {
      closeStickyNote("saved");
    }, 620);
  }

  function suggestFromText(text, ctx = activeCtx, opts = {}) {
    const clean = String(text || "").normalize("NFKC").trim();
    if (!clean || clean.length > 140) return false;
    const draft = parseStickyDraft(clean, null);
    if (!draft) return false;
    return openStickyNote({
      planId: opts.planId || "",
      mode: "suggest",
      rawText: clean,
      draft
    }, ctx);
  }

  function handle(action, button, trip, ctx) {
    if (!action) return false;
    activeCtx = ctx || activeCtx;
    switch (action) {
      case "receipt-stub-more": {
        const planId = button.dataset.planId;
        if (!planId) return true;
        const stub = button.closest(".receipt-stub");
        const expanded = expandedAllStubs.has(planId);
        if (expanded) expandedAllStubs.delete(planId);
        else expandedAllStubs.add(planId);
        if (stub) {
          const rows = [...stub.querySelectorAll(".receipt-stub-row")];
          rows.forEach((row, idx) => {
            if (idx >= PREVIEW_LIMIT) row.hidden = expanded;
          });
          const hiddenCount = Math.max(0, rows.length - PREVIEW_LIMIT);
          button.setAttribute("aria-expanded", String(!expanded));
          button.textContent = expanded ? `展开其余 ${hiddenCount} 笔 ▾` : "收起其余明细 ▴";
        }
        return true;
      }
      case "sticky-note-open":
        return openStickyNote({ planId: button.dataset.planId || "", mode: "quick" }, ctx);
      case "sticky-note-close":
        closeStickyNote("close");
        return true;
      case "sticky-note-save":
        void commitStickyNote();
        return true;
      case "sticky-note-full":
        openFullFormFromSticky();
        return true;
      case "sticky-note-cycle-payer": {
        if (!stickyState) return true;
        const members = stickyState.trip.members;
        const idx = members.findIndex((m) => m.id === stickyState.payerId);
        stickyState.payerId = members[(idx + 1) % members.length].id;
        stickyState.error = "";
        renderStickyContents();
        return true;
      }
      case "sticky-note-toggle-split": {
        if (!stickyState) return true;
        stickyState.splitMode = stickyState.splitMode === "all" ? "payer" : "all";
        stickyState.error = "";
        renderStickyContents();
        return true;
      }
      default:
        return false;
    }
  }

  function mount(ctx) {
    activeCtx = ctx;
    if (mounted) return;
    mounted = true;

    // Passive paste detection on itinerary view (zero intrusive clipboard permission popups).
    document.addEventListener("paste", (event) => {
      if (document.body.dataset.view !== "itinerary") return;
      if (document.querySelector("dialog[open]")) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("input, textarea, [contenteditable]")) return;
      const pasted = event.clipboardData?.getData("text");
      if (!pasted) return;
      if (suggestFromText(pasted, activeCtx)) {
        event.preventDefault();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && stickyEl && !stickyEl.hidden && !document.querySelector("dialog[open]")) {
        closeStickyNote("escape");
      }
    });
  }

  function onViewChange(view) {
    if (view !== "itinerary" && stickyState && !stickyState.saving) {
      closeStickyNote("view-change");
    }
  }

  globalThis.TripItineraryBadge = Object.freeze({
    PREVIEW_LIMIT,
    MAX_CUE_VIEWS,
    BADGE_CUE_KEY,
    STICKY_CUE_KEY,
    classifyCategory,
    parseStickyDraft,
    summarizeStub,
    buildExpenseMap,
    renderRestaurantSticker,
    renderLinkedCosts,
    enhanceItinerary,
    openStickyNote,
    closeStickyNote,
    suggestFromText,
    handle,
    mount,
    onViewChange
  });
})();
