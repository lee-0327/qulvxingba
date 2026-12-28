(() => {
  "use strict";

  const kinds = ["交通", "住宿", "游玩", "用餐", "其他"];
  const dayFormat = new Intl.DateTimeFormat("zh-CN", {month: "long", day: "numeric", weekday: "short"});
  const weekdayFormat = new Intl.DateTimeFormat("zh-CN", {weekday: "short", timeZone: "UTC"});
  const dayMs = 86400000;
  const fullDateLimit = 31;
  const plansOf = (trip) => trip?.itinerary || [];
  const restaurantsOf = (trip) => trip?.restaurants || [];
  const restaurantOf = (trip, id) => id ? restaurantsOf(trip).find((restaurant) => restaurant.id === id) : undefined;
  const foldedDays = new Map();
  const selectedDates = new Map();
  const currency = new Intl.NumberFormat("zh-CN", {style: "currency", currency: "CNY", currencyDisplay: "narrowSymbol"});
  const money = (cents) => currency.format(cents / 100);
  let editor;
  let picker;
  let sharedPlan;

  function dateLabel(date) {
    const afternoon = new Date(`${date}T12:00:00`);
    return Number.isNaN(afternoon.getTime()) ? "日期待定" : dayFormat.format(afternoon);
  }

  function withinTripDates(date, range) {
    return !range || (date >= range.startDate && date <= range.endDate);
  }

  function defaultDate(today, range) {
    if (!range) return today;
    if (today < range.startDate) return range.startDate;
    return today > range.endDate ? range.endDate : today;
  }

  // An explicit choice (including 全程) stays put. Only an automatic choice follows the clock.
  function selectedDate(trip, ctx, today = globalThis.TripField?.clock(trip).date) {
    const selected = selectedDates.get(trip.id);
    const range = ctx.tripDates(trip);
    if (selected !== undefined) {
      if (selected === "all" || (range && withinTripDates(selected, range))
          || plansOf(trip).some((entry) => (entry.date || "") === selected)) return selected;
      selectedDates.delete(trip.id);
    }
    return range && today && withinTripDates(today, range) ? today : "all";
  }

  function daysOf(trip) {
    const entries = [...plansOf(trip)].sort((a, b) =>
      (a.date || "9999-12-31").localeCompare(b.date || "9999-12-31")
        || (a.time || "99:99").localeCompare(b.time || "99:99"));
    const days = new Map();
    for (const entry of entries) {
      const date = entry.date || "";
      if (!days.has(date)) days.set(date, []);
      days.get(date).push(entry);
    }
    return days;
  }

  function dateOptions(days, range, selected, today) {
    const dates = new Set([...days.keys()].filter(Boolean));
    if (range) {
      if (selected && selected !== "all" && withinTripDates(selected, range)) dates.add(selected);
      if (today && withinTripDates(today, range)) dates.add(today);
      const start = Date.parse(`${range.startDate}T00:00:00Z`);
      const count = range.days <= fullDateLimit ? range.days : 8;
      for (let index = 0; index < count; index += 1) {
        dates.add(new Date(start + index * dayMs).toISOString().slice(0, 10));
      }
      dates.add(range.endDate);
    }
    const options = [...dates].sort();
    if (days.has("")) options.push("");
    return options;
  }

  function renderDateToolbar(dates, selected, range, escapeHtml, today) {
    if (!dates.length) return "";
    const showYear = new Set(dates.filter(Boolean).map((date) => date.slice(0, 4))).size > 1;
    const buttonAttributes = (date) => `data-action="plan-filter" data-plan-date="${escapeHtml(date)}" aria-pressed="${selected === date}" aria-controls="plan-timeline"`;
    const buttons = dates.map((date) => {
      if (!date) return `<button type="button" class="plan-date-choice" ${buttonAttributes(date)}>待定</button>`;
      const display = date.slice(showYear ? 0 : 5).replaceAll("-", ".");
      const week = new Date(`${date}T12:00:00Z`);
      const current = date === today;
      const weekday = current ? "今天" : Number.isFinite(week.getTime()) ? weekdayFormat.format(week) : "";
      return `<button type="button" class="plan-date-choice" ${buttonAttributes(date)}${current ? ' aria-current="date"' : ""} aria-label="${current ? "今天，" : ""}${escapeHtml(date.slice(0, 4))}年${escapeHtml(dateLabel(date))}">
        <time datetime="${escapeHtml(date)}">${escapeHtml(display)}</time>${weekday ? `<span>${weekday}</span>` : ""}
      </button>`;
    }).join("");
    return `<div class="plan-date-toolbar" role="group" aria-label="按日期查看行程">
      <button type="button" class="plan-date-choice plan-date-all" ${buttonAttributes("all")}>全程</button>
      <div class="plan-date-rail">${buttons}</div>
      ${range?.days > fullDateLimit ? '<button type="button" class="plan-date-choice plan-date-jump" data-action="plan-jump">选日期</button>' : ""}
    </div>`;
  }

  function placeDescription(item, restaurant) {
    return [...new Set([item.place || restaurant?.city, restaurant?.address].filter(Boolean))].join(" · ");
  }

  function linkedCosts(expenses, trip, item, escapeHtml) {
    if (!expenses?.length) return "";
    if (globalThis.TripItineraryBadge) {
      return globalThis.TripItineraryBadge.renderLinkedCosts(expenses, trip, item, escapeHtml);
    }
    const total = expenses.reduce((sum, expense) => sum + expense.amountCents, 0);
    return `<details class="plan-costs">
      <summary>已记 ${money(total)} · ${expenses.length} 笔</summary>
      ${expenses.map((expense) => `<button type="button" class="plan-cost-row" data-action="edit-expense" data-id="${escapeHtml(expense.id)}" aria-label="查看支出 ${escapeHtml(expense.title)} ${money(expense.amountCents)}">
        <span>${escapeHtml(expense.title)}</span><strong>${money(expense.amountCents)}</strong>
      </button>`).join("")}
    </details>`;
  }

  function renderItem(item, trip, escapeHtml, expenses) {
    const restaurant = restaurantOf(trip, item.restaurantId);
    const place = placeDescription(item, restaurant);
    const foodSticker = globalThis.TripItineraryBadge?.renderRestaurantSticker?.(item, restaurant, escapeHtml) || "";
    const id = escapeHtml(item.id);
    const kind = kinds.includes(item.kind) ? item.kind : "其他";
    const categories = globalThis.TravelCategories;
    const time = item.time ? `<time class="plan-time" datetime="${escapeHtml(item.time)}">${escapeHtml(item.time)}</time>`
      : '<span class="plan-time">待定</span>';
    return `<article class="plan-item${item.time ? " plan-timed" : ""}" data-plan-id="${id}">
      <div class="plan-stop">${time}</div>
      <div class="plan-marker" aria-hidden="true"></div>
      <div class="plan-card">
        <div class="plan-item-main">
          <div class="plan-item-heading"><span class="category-chip" data-tone="${escapeHtml(categories?.tone(kind) || "other")}">${categories?.mark(kind) || ""}${escapeHtml(kind)}</span><h3>${escapeHtml(item.title)}</h3></div>
          ${foodSticker}
          ${place ? `<p class="travel-meta">${escapeHtml(place)}</p>` : ""}
          ${item.notes ? `<p class="plan-notes">${escapeHtml(item.notes)}</p>` : ""}
        </div>
        <div class="item-actions">
          ${restaurant || globalThis.TripField ? `<button type="button" class="button tonal compact" data-action="plan-record" data-plan-id="${id}">${expenses?.length ? "再记一笔" : "记一笔"}</button>` : ""}
          <button type="button" class="button quiet compact" data-action="plan-edit" data-plan-id="${id}" aria-label="编辑 ${escapeHtml(item.title)}">编辑</button>
        </div>
        ${linkedCosts(expenses, trip, item, escapeHtml)}
      </div>
    </article>`;
  }

  function render(trip, ctx) {
    const {escapeHtml, tripDates} = ctx;
    const days = daysOf(trip);
    const range = tripDates(trip);
    const today = globalThis.TripField?.clock(trip).date;
    const selected = selectedDate(trip, ctx, today);
    const options = dateOptions(days, range, selected, today);
    const singleDay = globalThis.TripField && selected !== "all";
    if (singleDay) queueMicrotask(() => revealDate());
    const expenses = globalThis.TripItineraryBadge
      ? globalThis.TripItineraryBadge.buildExpenseMap(trip)
      : new Map();
    if (!globalThis.TripItineraryBadge && globalThis.TripField) {
      for (const expense of trip.expenses) {
        if (expense.scope === "common") continue;
        const id = expense.itineraryId;
        if (!id) continue;
        if (!expenses.has(id)) expenses.set(id, []);
        expenses.get(id).push(expense);
      }
    }
    const folded = foldedDays.get(trip.id);
    const visibleDays = selected === "all" ? days : [...days].filter(([date]) => date === selected);
    const items = [...visibleDays].map(([date, entries]) => {
      const label = singleDay && date ? (date === today ? "今日安排" : "当日安排") : escapeHtml(dateLabel(date));
      return `<details class="plan-day" data-trip-id="${escapeHtml(trip.id)}" data-date="${escapeHtml(date)}"${folded?.has(date) ? "" : " open"}>
        <summary class="plan-day-heading">
          <span class="plan-day-date">${date ? `<time datetime="${escapeHtml(date)}">${label}</time>` : label}</span>
          <span class="plan-day-count">${entries.length} 项安排</span>
          <span class="plan-day-chevron" aria-hidden="true"></span>
        </summary>
        <div class="plan-list">${entries.map((entry) => renderItem(entry, trip, escapeHtml, expenses.get(entry.id))).join("")}</div>
      </details>`;
    }).join("");

    const empty = selected !== "all" && !days.has(selected)
      ? `<div class="empty plan-empty-day"><h3>${escapeHtml(dateLabel(selected))}</h3><p>当天还没有安排。</p></div>`
      : !days.size ? '<div class="empty"><h3>还没有行程安排</h3><p>添加景点、交通或用餐安排，按天查看。</p></div>' : "";

    return `<section class="travel-panel itinerary-panel${singleDay ? " is-single-day" : ""}" aria-labelledby="plan-heading">
      <header class="section-heading">
        <h2 id="plan-heading">行程安排</h2>
        <div class="item-actions">
          ${(singleDay ? days.has(selected) : days.size) ? '<button type="button" class="button quiet" data-action="plan-share">分享行程</button>' : ""}
          <button type="button" class="button tonal" data-action="plan-add">添加安排</button>
        </div>
      </header>
      ${renderDateToolbar(options, selected, range, escapeHtml, today)}
      <div id="plan-timeline">${items}${empty}</div>
    </section>`;
  }

  function unfoldDay(tripId, date) {
    const folded = foldedDays.get(tripId);
    folded?.delete(date);
    if (folded?.size === 0) foldedDays.delete(tripId);
  }

  document.addEventListener("toggle", ({target}) => {
    if (!(target instanceof HTMLDetailsElement) || !target.matches(".plan-day[data-trip-id][data-date]")) return;
    const {tripId, date} = target.dataset;
    if (target.open) {
      unfoldDay(tripId, date);
    } else {
      if (!foldedDays.has(tripId)) foldedDays.set(tripId, new Set());
      foldedDays.get(tripId).add(date);
    }
  }, true);

  function bindCloseButtons(dialog) {
    for (const button of dialog.querySelectorAll("[data-plan-close]")) {
      button.addEventListener("click", () => {
        if (!button.disabled) dialog.close();
      });
    }
  }

  function revealDate(scrollLeft) {
    const rail = document.querySelector(".plan-date-rail");
    const current = document.querySelector('.plan-date-choice[aria-pressed="true"]');
    if (rail) {
      if (scrollLeft !== undefined) rail.scrollLeft = scrollLeft;
      if (rail.contains(current)) {
        const viewport = rail.getBoundingClientRect();
        const button = current.getBoundingClientRect();
        if (button.left < viewport.left) rail.scrollLeft += button.left - viewport.left - 4;
        if (button.right > viewport.right) rail.scrollLeft += button.right - viewport.right + 4;
      }
    }
    return current;
  }

  function selectDate(ctx, tripId, date) {
    const scrollLeft = document.querySelector(".plan-date-rail")?.scrollLeft || 0;
    if (date === "all" && !globalThis.TripField) selectedDates.delete(tripId);
    else selectedDates.set(tripId, date);
    ctx.setView("itinerary");
    revealDate(scrollLeft)?.focus({preventScroll: true});
  }

  function jumpToPlan(ctx, planId) {
    const trip = ctx.getTrip();
    const plan = plansOf(trip).find((entry) => entry.id === planId);
    if (!plan) return ctx.notify("这条安排已找不到。");
    const date = plan.date || "";
    unfoldDay(trip.id, date);
    selectDate(ctx, trip.id, date);
    const item = [...document.querySelectorAll("article.plan-item")].find((node) => node.dataset.planId === planId);
    if (!item) return;
    item.tabIndex = -1;
    item.focus({preventScroll: true});
    item.classList.add("is-located");
    item.querySelector(".plan-item-heading").scrollIntoView({block: "center", inline: "nearest"});
    setTimeout(() => item.classList.remove("is-located"), 1800);
  }

  function openDatePicker(trip, ctx) {
    const range = ctx.tripDates(trip);
    if (!range) return;
    let sheet = document.getElementById("plan-jump-sheet");
    if (!sheet) {
      sheet = document.createElement("dialog");
      sheet.className = "sheet";
      sheet.id = "plan-jump-sheet";
      sheet.setAttribute("aria-labelledby", "plan-jump-heading");
      sheet.innerHTML = `<form>
        <div class="sheet-head"><h2 id="plan-jump-heading">按日期查看</h2>
          <button type="button" class="button icon-button quiet" data-plan-close aria-label="关闭">×</button></div>
        <div class="sheet-body"><label class="field">日期<input id="plan-jump-date" type="date" required></label></div>
        <div class="sheet-actions"><button type="button" class="button quiet" data-plan-close>取消</button>
          <button type="submit" class="button primary">查看当天</button></div>
      </form>`;
      document.body.append(sheet);
      bindCloseButtons(sheet);
      sheet.querySelector("form").addEventListener("submit", (event) => {
        event.preventDefault();
        const active = picker.ctx.getTrip();
        const date = sheet.querySelector("#plan-jump-date").value;
        sheet.close();
        if (active?.id === picker.tripId && withinTripDates(date, picker.ctx.tripDates(active))) {
          selectDate(picker.ctx, active.id, date);
        }
      });
    }
    if (sheet.open) return;
    picker = {ctx, tripId: trip.id};
    const input = sheet.querySelector("#plan-jump-date");
    const selected = selectedDate(trip, ctx);
    input.min = range.startDate;
    input.max = range.endDate;
    input.value = selected && withinTripDates(selected, range) ? selected : defaultDate(globalThis.TripField?.clock(trip).date ?? ctx.today(), range);
    sheet.showModal();
  }

  function ensureEditor() {
    const existing = document.getElementById("plan-sheet");
    if (existing) return existing;

    const sheet = document.createElement("dialog");
    sheet.className = "sheet";
    sheet.id = "plan-sheet";
    sheet.setAttribute("aria-labelledby", "plan-sheet-heading");
    sheet.innerHTML = `<form id="plan-form">
      <div class="sheet-head">
        <h2 id="plan-sheet-heading">添加安排</h2>
        <button type="button" class="button icon-button quiet" data-plan-close aria-label="关闭">×</button>
      </div>
      <div class="sheet-body">
        <label class="field">安排名称<input id="plan-title" maxlength="70" required placeholder="例如 去古城吃午饭"></label>
        <div class="form-grid">
          <div class="field"><label for="plan-date">日期</label><input type="date" id="plan-date" aria-describedby="plan-date-hint" required>
            <span class="hint" id="plan-date-hint" hidden></span></div>
          <label class="field">时间 <span class="optional">选填</span><input type="time" id="plan-time"></label>
        </div>
        <div class="form-grid">
          <label class="field">类型<select id="plan-kind">${kinds.map((kind) => `<option>${kind}</option>`).join("")}</select></label>
          <label class="field">地点 <span class="optional">选填</span><input id="plan-place" maxlength="40" placeholder="例如 丽江"></label>
        </div>
        <label class="field" id="plan-restaurant-field" hidden>关联餐厅 <span class="optional">选填</span><select id="plan-restaurant"></select></label>
        <label class="field">备注 <span class="optional">选填</span><textarea id="plan-notes" rows="2" maxlength="400"></textarea></label>
        <p class="form-error" id="plan-error" role="alert" hidden></p>
      </div>
      <div class="sheet-actions">
        <button type="button" class="button danger" id="plan-delete" hidden>删除安排</button>
        <button type="button" class="button quiet" data-plan-close>取消</button>
        <button type="submit" class="button primary">保存安排</button>
      </div>
    </form>`;

    document.body.append(sheet);
    bindCloseButtons(sheet);
    sheet.querySelector("form").addEventListener("submit", (event) => {
      event.preventDefault();
      void savePlan(sheet);
    });
    sheet.querySelector("#plan-delete").addEventListener("click", () => { void deletePlan(sheet); });
    sheet.querySelector("#plan-restaurant").addEventListener("change", () => applyRestaurant(sheet));
    sheet.addEventListener("cancel", (event) => {
      if (editor?.pending) event.preventDefault();
    });
    return sheet;
  }

  function applyRestaurant(sheet) {
    const trip = editor.ctx.getTrip();
    const select = sheet.querySelector("#plan-restaurant");
    const previous = restaurantOf(trip, editor.restaurantId);
    const restaurant = restaurantOf(trip, select.value);
    editor.restaurantId = select.value;
    if (!restaurant) return;

    const title = sheet.querySelector("#plan-title");
    const place = sheet.querySelector("#plan-place");
    if (!title.value.trim() || title.value === previous?.name) title.value = restaurant.name;
    if (!place.value.trim() || place.value === previous?.city) place.value = restaurant.city || "";
    sheet.querySelector("#plan-kind").value = "用餐";
  }

  function open(ctx, {id, restaurantId, draft, date} = {}) {
    const trip = ctx.getTrip();
    if (!trip) return false;
    const item = id ? plansOf(trip).find((plan) => plan.id === id) : undefined;
    if (id && !item) {
      ctx.notify("这条安排已找不到。");
      return false;
    }
    const restaurant = restaurantOf(trip, item?.restaurantId || restaurantId);
    const sheet = ensureEditor();
    if (sheet.open || editor?.pending) return false;

    editor = {ctx, tripId: trip.id, id, fromDraft: Boolean(draft), restaurantId: restaurant?.id, pending: false};
    const restaurants = restaurantsOf(trip);
    const {escapeHtml} = ctx;
    const select = sheet.querySelector("#plan-restaurant");
    select.innerHTML = '<option value="">不关联餐厅</option>' + restaurants.map((entry) =>
      `<option value="${escapeHtml(entry.id)}">${escapeHtml([entry.name, entry.city].filter(Boolean).join(" · "))}</option>`).join("");
    select.value = restaurant?.id || "";
    sheet.querySelector("#plan-restaurant-field").hidden = restaurants.length === 0;
    sheet.querySelector("#plan-sheet-heading").textContent = item ? "编辑安排" : draft ? "核对行程草稿" : "添加安排";
    sheet.querySelector("#plan-title").value = item?.title || draft?.title || restaurant?.name || "";
    const range = ctx.tripDates(trip);
    const legacyDate = Boolean(item?.date && !withinTripDates(item.date, range));
    const dateInput = sheet.querySelector("#plan-date");
    if (range && !legacyDate) {
      dateInput.min = range.startDate;
      dateInput.max = range.endDate;
    } else {
      dateInput.removeAttribute("min");
      dateInput.removeAttribute("max");
    }
    const suggested = /^\d{4}-\d{2}-\d{2}$/.test(date || "") && withinTripDates(date, range) ? date : "";
    dateInput.value = item?.date || (draft ? draft.date || "" : suggested || defaultDate(globalThis.TripField?.clock(trip).date ?? ctx.today(), range));
    const dateHint = sheet.querySelector("#plan-date-hint");
    dateHint.textContent = legacyDate ? `可保留原日期。要改日期时，请选 ${range.startDate} 至 ${range.endDate}。` : "";
    dateHint.hidden = !legacyDate;
    sheet.querySelector("#plan-time").value = item?.time || draft?.time || "";
    const kind = draft ? (kinds.includes(draft.kind) ? draft.kind : "其他") : (restaurant ? "用餐" : "游玩");
    sheet.querySelector("#plan-kind").value = item?.kind || kind;
    sheet.querySelector("#plan-place").value = item?.place ?? draft?.place ?? restaurant?.city ?? "";
    sheet.querySelector("#plan-notes").value = item?.notes || draft?.notes || "";
    sheet.querySelector("#plan-error").hidden = true;
    sheet.querySelector("#plan-delete").hidden = !item;
    sheet.showModal();
    if (!matchMedia("(max-width: 700px)").matches) sheet.querySelector("#plan-title").focus();
    return true;
  }

  function showPlanError(sheet, message = "") {
    const error = sheet.querySelector("#plan-error");
    error.textContent = message;
    error.hidden = !message;
  }

  async function updatePlan(sheet, session, change, failureMessage) {
    const error = sheet.querySelector("#plan-error");
    const controls = sheet.querySelectorAll(":is(button, input, select, textarea):not(:disabled)");
    session.pending = true;
    sheet.setAttribute("aria-busy", "true");
    for (const control of controls) control.disabled = true;
    showPlanError(sheet);
    try {
      if (await session.ctx.update(session.tripId, change, error)) return true;
    } catch {
      // The ledger adapter normally reports its own write failure.
    } finally {
      session.pending = false;
      sheet.removeAttribute("aria-busy");
      for (const control of controls) control.disabled = false;
    }
    if (error.hidden && sheet.open) showPlanError(sheet, failureMessage);
    return false;
  }

  async function savePlan(sheet) {
    const session = editor;
    if (!sheet.open || !session || session.pending) return;
    const {ctx, tripId, id, fromDraft} = session;
    const value = (field) => sheet.querySelector(`#plan-${field}`).value.trim();
    const title = value("title");
    const date = value("date");
    const place = value("place");
    const notes = value("notes");
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return showPlanError(sheet, "请填写安排名称和有效日期。");
    if (title.length > 70 || place.length > 40 || notes.length > 400) {
      return showPlanError(sheet, "安排名称最多 70 个字，地点最多 40 个字，备注最多 400 个字。");
    }

    const restaurantId = value("restaurant");
    const plan = {id: id || ctx.uid(), title, date, time: value("time"), kind: value("kind"), place, notes};
    let focusDate = false;
    const success = await updatePlan(sheet, session, (trip) => {
      const entries = plansOf(trip);
      const original = id ? entries.find((entry) => entry.id === id) : undefined;
      if (id && !original) throw new ctx.LedgerChangeError("这条安排已删除，请重新添加。");
      const range = ctx.tripDates(trip);
      if (date !== original?.date && !withinTripDates(date, range)) {
        focusDate = true;
        throw new ctx.LedgerChangeError(`请选择 ${range.startDate} 至 ${range.endDate} 之间的日期。`);
      }
      if (restaurantOf(trip, restaurantId)) plan.restaurantId = restaurantId;
      trip.itinerary = id ? entries.map((entry) => entry.id === id ? plan : entry) : [...entries, plan];
    }, "暂时无法保存这条安排，请再试一次。");
    if (!sheet.open || editor !== session) return;
    if (!success) {
      if (focusDate) sheet.querySelector("#plan-date").focus();
      return;
    }
    unfoldDay(tripId, date);
    sheet.close();
    const current = ctx.getTrip();
    const selected = globalThis.TripField && current?.id === tripId ? selectedDate(current, ctx) : "all";
    if (globalThis.TripField ? selected !== "all" && selected !== date : !fromDraft && selectedDates.has(tripId)) {
      selectDate(ctx, tripId, date);
    } else ctx.setView("itinerary");
    ctx.notify(id ? "安排已更新" : "已加入行程");
  }

  async function deletePlan(sheet) {
    const session = editor;
    if (!sheet.open || !session || session.pending) return;
    const {ctx, id} = session;
    if (!id || !confirm("删除这条行程安排？")) return;
    const deleted = await updatePlan(sheet, session, (trip) => {
      const entries = plansOf(trip);
      const next = entries.filter((entry) => entry.id !== id);
      if (next.length === entries.length) throw new ctx.LedgerChangeError("这条安排已删除。");
      trip.itinerary = next;
    }, "暂时无法删除这条安排，请再试一次。");
    if (!deleted || !sheet.open || editor !== session) return;
    sheet.close();
    ctx.notify("安排已删除");
  }

  // Keep the image exporter on the same allowlist as the visible text preview.
  function shareSnapshot(trip, selected = "all", includeNotes = true) {
    const days = [];
    for (const [date, entries] of daysOf(trip)) {
      if (selected !== "all" && selected !== date) continue;
      days.push({date, label: dateLabel(date), entries: entries.map((entry) => ({
        time: entry.time || "",
        title: globalThis.TripField ? entry.title : `【${entry.kind || "其他"}】${entry.title}`,
        place: placeDescription(entry, restaurantOf(trip, entry.restaurantId)),
        notes: includeNotes ? entry.notes || "" : ""
      }))});
    }
    return {name: trip.name, days};
  }

  function shareText({name, days}) {
    const lines = [`${name} · 行程`];
    for (const {date, label, entries} of days) {
      lines.push("", `${date}${date ? " · " : ""}${label}`);
      for (const entry of entries) {
        lines.push([entry.time, entry.title, entry.place].filter(Boolean).join("  "));
        if (entry.notes) lines.push(`备注：${entry.notes}`);
      }
    }
    return lines.join("\n");
  }

  function openShare(trip, ctx) {
    let sheet = document.getElementById("plan-share-sheet");
    if (!sheet) {
      sheet = document.createElement("dialog");
      sheet.id = "plan-share-sheet";
      sheet.className = "sheet";
      sheet.setAttribute("aria-labelledby", "plan-share-title");
      sheet.innerHTML = `<div class="sheet-head">
          <h2 id="plan-share-title">分享行程</h2>
          <button type="button" class="button icon-button quiet" data-plan-close aria-label="关闭">×</button>
        </div>
        <div class="sheet-body">
          ${globalThis.TripField ? `<label class="field">分享范围<select id="plan-share-scope"></select></label>
          <div class="pills"><label class="pill"><input id="plan-share-notes" type="checkbox">附上行程备注</label></div>
          <p class="hint">只分享下方预览的内容，不附账单和凭证。</p>`
          : '<p class="hint">复制到群聊，或保存为文本发给同行人。内容是当前行程。</p>'}
          <label class="field">行程预览<textarea id="plan-share-text" rows="8" readonly></textarea></label>
          <p class="hint" id="plan-share-status" role="status" hidden></p>
        </div>
        <div class="sheet-actions">
          <button type="button" class="button tonal" data-action="plan-download">导出 TXT</button>
          ${globalThis.TripField && globalThis.TripFieldPostcard ? '<button type="button" class="button tonal" data-action="plan-postcard">存行程图</button>' : ""}
          <button type="button" class="button primary" data-action="plan-copy">复制行程</button>
        </div>`;
      document.body.append(sheet);
      bindCloseButtons(sheet);
    }

    sheet.dataset.tripName = trip.name;
    const preview = sheet.querySelector("#plan-share-text");
    const status = sheet.querySelector("#plan-share-status");
    status.hidden = true;
    const scope = sheet.querySelector("#plan-share-scope");
    if (scope) {
      const notes = sheet.querySelector("#plan-share-notes");
      const dates = [...daysOf(trip).keys()];
      scope.replaceChildren(new Option("全程", "all"), ...dates.map((date) =>
        new Option(date ? `${date.slice(0, 4)}年${dateLabel(date)}` : "日期待定", date)));
      scope.value = selectedDate(trip, ctx);
      notes.checked = false;
      sheet.onchange = () => {
        sharedPlan = shareSnapshot(trip, scope.value, notes.checked);
        preview.value = shareText(sharedPlan);
        preview.scrollTop = 0;
        status.hidden = true;
      };
      sheet.onchange();
      sheet.onclose = () => { sheet.onchange = null; sharedPlan = null; };
    } else preview.value = shareText(shareSnapshot(trip));
    if (!sheet.open) sheet.showModal();
  }

  async function copyShare() {
    const text = document.getElementById("plan-share-text");
    const status = document.getElementById("plan-share-status");
    try {
      await navigator.clipboard.writeText(text.value);
      status.textContent = "行程已复制";
    } catch {
      text.focus();
      text.select();
      status.textContent = document.execCommand?.("copy") ? "行程已复制" : "已选中行程，可手动复制。";
    }
    status.hidden = false;
  }

  function saveShare(blob, filename) {
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = filename.replace(/[\\/:*?"<>|]/g, "_");
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function downloadShare() {
    const sheet = document.getElementById("plan-share-sheet");
    const text = sheet.querySelector("#plan-share-text").value;
    saveShare(new Blob(["\uFEFF", text], {type: "text/plain;charset=utf-8"}), `${sheet.dataset.tripName}-行程.txt`);
  }

  async function downloadPostcard(button) {
    const snapshot = sharedPlan;
    if (!snapshot || button.disabled) return;
    const sheet = button.closest("dialog");
    const scope = sheet.querySelector("#plan-share-scope").value;
    const status = sheet.querySelector("#plan-share-status");
    status.hidden = true;
    button.disabled = true;
    button.textContent = "生成中…";
    try {
      const blob = await globalThis.TripFieldPostcard.render(snapshot);
      if (snapshot !== sharedPlan || !sheet.open) return;
      saveShare(blob, `${snapshot.name}-${scope === "all" ? "全程" : scope || "待定"}-行程.png`);
      status.textContent = "行程图已生成，可在浏览器的下载中查看。";
    } catch (error) {
      if (snapshot !== sharedPlan || !sheet.open) return;
      status.textContent = error.name === "PostcardTooLong"
        ? "行程太长，无法完整放进一张图。请分天保存，或导出 TXT。"
        : "暂时无法生成行程图，请重试或导出 TXT。";
    } finally {
      button.disabled = false;
      button.textContent = "存行程图";
    }
    status.hidden = false;
    status.scrollIntoView({block: "nearest"});
  }

  function recordPlan(trip, id, ctx) {
    const entry = plansOf(trip).find((plan) => plan.id === id);
    const restaurant = restaurantOf(trip, entry?.restaurantId);
    if (!entry) return ctx.notify("这条安排已找不到。");
    if (!restaurant && !globalThis.TripField) return ctx.notify("这条安排已找不到关联餐厅。");
    const category = restaurant || entry.kind === "用餐" ? "餐饮"
      : entry.kind === "游玩" && /门票|通票|入园券|景区票/.test(entry.title) ? "门票"
      : globalThis.TravelCategories.expenseNames.includes(entry.kind) ? entry.kind : "其他";
    const place = (restaurant?.city || entry.place || "").slice(0, 24).replace(/[\ud800-\udbff]$/, "");
    ctx.record({title: restaurant?.name || entry.title, date: entry.date || globalThis.TripField?.clock(trip).date,
      category, place, ...(restaurant ? {restaurantId: restaurant.id} : {}), itineraryId: entry.id});
  }

  function handle(action, button, ctx) {
    if (!action?.startsWith("plan-")) return false;
    const trip = ctx.getTrip();
    if (!trip) return true;
    switch (action) {
      case "plan-filter": selectDate(ctx, trip.id, button.dataset.planDate); break;
      case "plan-jump": openDatePicker(trip, ctx); break;
      case "plan-add": open(ctx, {date: selectedDate(trip, ctx)}); break;
      case "plan-edit": open(ctx, {id: button.dataset.planId}); break;
      case "plan-share": openShare(trip, ctx); break;
      case "plan-copy": void copyShare(); break;
      case "plan-download": downloadShare(); break;
      case "plan-postcard": void downloadPostcard(button); break;
      case "plan-record": recordPlan(trip, button.dataset.planId, ctx); break;
      default: return false;
    }
    return true;
  }

  globalThis.TravelItinerary = Object.freeze({render, handle, open, jumpToPlan, selectedDate});
})();
