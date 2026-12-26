(() => {
  "use strict";

  const titleKey = (title) => String(title ?? "").normalize("NFKC").replace(/[\s\p{P}]+/gu, "").toLowerCase();
  const photos = (entry) => Array.isArray(entry.receiptImages) ? entry.receiptImages.filter((p) => typeof p === "string" && p.length) : [];
  const samePhoto = (entry, input) => input.length > 0 && photos(entry).some((photo) => input.includes(photo));

  function find(trip, expense) {
    const key = titleKey(expense.title);
    const images = photos(expense);
    return trip.expenses.filter((old) => old !== expense && (expense.id == null || old.id !== expense.id)
      && (samePhoto(old, images) || (key && expense.date && expense.amountCents > 0
        && old.date === expense.date && old.amountCents === expense.amountCents && titleKey(old.title) === key)));
  }

  function scan(trip) {
    const ids = new Set();
    const byPhoto = new Map(), byDetails = new Map();
    function register(index, key, id) {
      if (!index.has(key)) index.set(key, id);
      else if (index.get(key) !== id) {
        ids.add(index.get(key));
        ids.add(id);
      }
    }
    for (const row of trip.expenses) {
      const title = titleKey(row.title);
      if (title && row.date && row.amountCents > 0) {
        register(byDetails, JSON.stringify([row.date, row.amountCents, title]), row.id);
      }
      for (const photo of photos(row)) register(byPhoto, photo, row.id);
    }
    return ids;
  }

  // New forms create a fresh id on each submit. Keep the editing id, the actual fields,
  // and each candidate (including its images) without serializing large receipt strings.
  function signature(trip, expense, matches) {
    const editing = trip.expenses.some((old) => old.id === expense.id);
    const values = [trip.id, JSON.stringify(trip.members.map(({id, name}) => [id, name]))];
    for (const row of [expense, ...matches]) {
      const images = photos(row);
      values.push(row === expense && !editing ? null : row.id, row.title, row.amountCents, row.date, row.payerId,
        JSON.stringify(row.participantIds), row.category, row.place, row.itineraryId, row.restaurantId, images.length, ...images);
    }
    return values;
  }

  let ui;
  let pending;
  let approval;
  const $ = (id) => document.getElementById(id);

  function reset() {
    pending = approval = null;
    if (!ui || ui.panel.hidden) return;
    delete ui.form.dataset.duplicate;
    ui.panel.hidden = ui.actions.hidden = true;
    ui.panel.replaceChildren();
  }

  function mount() {
    const sheet = $("expense-sheet");
    const form = $("expense-form");
    const panel = document.createElement("section");
    panel.id = "duplicate-warning";
    panel.setAttribute("aria-labelledby", "duplicate-heading");
    panel.tabIndex = -1;
    panel.hidden = true;
    form.querySelector(".sheet-body").append(panel);
    const actions = document.createElement("div");
    actions.id = "duplicate-actions";
    actions.hidden = true;
    actions.innerHTML = `<button type="button" class="button quiet" id="duplicate-keep"></button>
      <button type="button" class="button primary" id="duplicate-back">返回修改</button>`;
    form.querySelector(".sheet-actions").append(actions);
    ui = {sheet, form, panel, actions};

    $("duplicate-back").addEventListener("click", () => {
      reset();
      const amount = $("expense-amount");
      amount.focus({preventScroll: true});
      amount.scrollIntoView({block: "center", inline: "nearest"});
    });
    $("duplicate-keep").addEventListener("click", () => {
      if (!pending || sheet.dataset.saving || !sheet.open) return;
      // The permit exists only for this synchronous resubmission, never for Enter or a retry.
      approval = pending.signature;
      try { form.requestSubmit(); } finally { approval = null; }
    });
    panel.addEventListener("click", (event) => {
      const button = event.target.closest(".duplicate-photo");
      if (!button || !pending) return;
      const {row, index} = button.dataset;
      const photo = photos(pending.matches[row])[index];
      if (!globalThis.TravelReceipts.normalize(photo)) {
        button.textContent = "凭证暂时无法打开";
        return;
      }
      globalThis.TravelReceiptEditor.openPhoto(photo, `已有凭证 ${Number(index) + 1}`);
    });
    // These controls can update values without firing a bubbling form input event.
    form.addEventListener("click", (event) => {
      if (event.target.closest("[data-split], #quick-fill, .receipt-remove")) reset();
    }, true);
    $("expense-receipt-input").addEventListener("change", reset);
    sheet.addEventListener("close", () => { if (!sheet.open) reset(); });
  }

  function card(old, row, names, images, {escapeHtml: html, money, readableDate}) {
    const {title, amountCents, date, payerId, participantIds} = old;
    const namesOf = (id) => html(names.get(id) || "未知成员");
    const buttons = photos(old).map((photo, index, list) => `<button type="button" class="duplicate-photo"
      data-row="${row}" data-index="${index}" aria-label="查看${html(title)}的已有凭证 ${index + 1}">
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><rect x="2.5" y="3" width="15" height="14" rx="2"/><path d="m3 14 4-5 3 3 2-2 5 5"/><circle cx="13" cy="7" r="1"/></svg>
      ${images.includes(photo) ? "相同凭证" : "查看凭证"}${list.length > 1 ? " " + (index + 1) : ""}</button>`).join("");
    return `<div class="duplicate-match">
      <div class="duplicate-line"><strong>${html(title)}</strong><strong>${money(amountCents)}</strong></div>
      <p>${html(date.slice(0, 4))}年${html(readableDate(date))} · ${namesOf(payerId)}垫付</p>
      <p>${participantIds.length > 1 ? "分摊人" : "单独承担"}　${participantIds.map(namesOf).join("、")}</p>
      ${buttons ? `<div class="duplicate-photos">${buttons}</div>` : ""}
    </div>`;
  }

  function check(trip, expense, ctx) {
    const matches = find(trip, expense);
    if (!matches.length) {
      reset();
      return true;
    }
    const key = signature(trip, expense, matches);
    if (approval?.length === key.length && key.every((value, i) => value === approval[i])) {
      reset();
      return true;
    }
    if (!ui) mount();
    const {sheet, form, panel, actions} = ui;
    const images = photos(expense);
    const names = new Map(trip.members.map(({id, name}) => [id, name]));
    matches.sort((a, b) => Number(samePhoto(b, images)) - Number(samePhoto(a, images)) || b.date.localeCompare(a.date));
    pending = {signature:key, matches};
    const editing = trip.expenses.some((old) => old.id === expense.id);
    const reason = samePhoto(matches[0], images) ? "账本里已有相同的凭证照片。" : "账本里有日期、项目和金额相同的支出。";
    const cards = matches.map((old, i) => card(old, i, names, images, ctx));
    panel.innerHTML = `<h3 id="duplicate-heading">这笔可能记过了</h3><p>${reason}</p>
      <div class="duplicate-line duplicate-current"><span>本次 · ${ctx.escapeHtml(expense.title)}</span><strong>${ctx.money(expense.amountCents)}</strong></div>
      <h4>已有记录 · ${matches.length} 笔</h4>${cards[0]}
      ${cards.length > 1 ? `<details><summary>另有 ${cards.length - 1} 笔相似记录</summary>${cards.slice(1).join("")}</details>` : ""}`;
    $("duplicate-keep").textContent = editing ? "仍保存修改" : "仍记一笔";
    form.dataset.duplicate = "1";
    panel.hidden = actions.hidden = false;
    panel.focus({preventScroll: true});
    sheet.scrollTop += panel.getBoundingClientRect().top - form.querySelector(".sheet-head").getBoundingClientRect().bottom - 8;
    return false;
  }

  // The ledger can change in another tab while a save is waiting for IndexedDB.
  // Only the candidates the user actually saw may pass this transaction.
  function guard(trip, expense) {
    const reviewed = signature(trip, expense, find(trip, expense));
    return current => {
      const matches = find(current, expense);
      if (!matches.length) return true;
      const latest = signature(current, expense, matches);
      return latest.length === reviewed.length && latest.every((v, i) => reviewed[i] === v);
    };
  }

  globalThis.TripDuplicates = Object.freeze({check, reset, find, scan, guard});
})();
