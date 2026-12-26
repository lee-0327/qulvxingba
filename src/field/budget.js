(() => {
  "use strict";

  const arrow = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>';
  const wallet = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8V6q0-2 2-2h12v4M3 6q0 2 2 2h14q2 0 2 2v8q0 2-2 2H5q-2 0-2-2V6Zm18 6h-5a2 2 0 0 0 0 4h5M16 14h.1"/></svg>';
  const budgetOf = trip => Number.isSafeInteger(trip.budgetCents) && trip.budgetCents > 0 ? trip.budgetCents : null;
  const balanceLabel = cents => cents < 0 ? "超支" : "还剩";
  const progress = (spent, budget) => `<span class="budget-track" aria-hidden="true"><i style="width:${Math.min(100, spent / budget * 100)}%"></i></span>`;

  function strip(trip, {totalCents}, {money}) {
    const budget = budgetOf(trip);
    const left = budget ? budget - totalCents : 0;
    const balance = left ? balanceLabel(left) + " " + money(Math.abs(left)) : "已用完";
    const label = budget ? `全团预算 ${money(budget)}，已花 ${money(totalCents)}，${balance}` : "设置全团预算";
    return `<button type="button" class="budget-strip" data-action="field-budget" aria-haspopup="dialog"
      aria-label="${label}" data-over="${Boolean(budget && left < 0)}">
      ${budget ? `<span>全团预算</span>${progress(totalCents, budget)}<strong>${balance}</strong>`
        : '<span>＋ 设置全团预算</span><span class="budget-invite">看看每天还能花多少</span>'}
      ${arrow}</button>`;
  }

  function allowance(trip, today, left, ctx) {
    const range = ctx.tripDates(trip);
    if (!range) return "还没设置旅行日期，填好起止日期后可查看日均预算。";
    if (today > range.endDate) return "旅程已结束，以上为全程预算使用情况。";
    const before = today < range.startDate;
    // ISO calendar dates at UTC midnight avoid daylight-saving gaps or repeated hours.
    const days = before ? range.days : 1 + (Date.parse(range.endDate) - Date.parse(today)) / 86400000;
    const period = before ? `尚未出发 · 全程 ${days} 天` : days > 1 ? `含今天还剩 ${days} 天` : "今天是最后一天";
    const amount = Math.max(left, 0);
    const value = amount > 0 && amount < days ? "不足 ¥0.01" : ctx.money(Math.floor(amount / days));
    return `<span>${period}</span><strong>日均可用 ${value}</strong>`;
  }

  function overview(trip, today, spent, budget, ctx) {
    const {money, escapeHtml: h} = ctx;
    const name = `<span class="budget-name">${h(trip.name)}</span>`;
    if (!budget) return `${name}<div class="budget-balance">已花 <strong>${money(spent)}</strong></div>
      <p class="budget-pace">输入全程预算，查看剩余金额和日均预算。</p>`;
    const left = budget - spent;
    const percent = Math.floor(spent * 100 / budget);
    const usage = left < 0 ? "已超预算" : !left ? "预算已用完" : spent && !percent ? "已用不足 1%" : `已用 ${percent}%`;
    return `<div class="budget-line">${name}<span class="budget-used">${usage}</span></div>
      <div class="budget-balance">${balanceLabel(left)} <strong>${money(Math.abs(left))}</strong></div>
      ${progress(spent, budget)}
      <div class="budget-line"><span>已花 ${money(spent)}</span><span>预算 ${money(budget)}</span></div>
      <p class="budget-pace">${allowance(trip, today, left, ctx)}</p>`;
  }

  function dailyList(dailyTotals, today, ctx) {
    if (!dailyTotals.size) return '<p class="hint">还没有支出。</p>';
    const dates = [...dailyTotals.keys()].sort();
    const year = dates[0].slice(0, 4) !== dates.at(-1).slice(0, 4);
    const max = dates.reduce((peak, date) => Math.max(peak, dailyTotals.get(date)), 0);
    return `<ul>${dates.map(date => {
      const cents = dailyTotals.get(date);
      const label = (year ? date.slice(0, 4) + "年" : "") + ctx.readableDate(date).split(" · ")[0];
      return `<li><time datetime="${date}"${date === today ? ' aria-current="date"' : ""}>${ctx.escapeHtml(label)}${date === today ? " · 今天" : ""}</time>
        ${progress(cents, max)}<strong>${ctx.money(cents)}</strong></li>`;
    }).join("")}</ul>`;
  }

  function open(trip, ctx) {
    const prior = document.getElementById("budget-sheet");
    if (prior?.open) return;
    prior?.remove();
    const {totalCents, dailyTotals} = globalThis.TripLedger.summarize(trip);
    const today = globalThis.TripField?.clock(trip).date ?? ctx.today();
    const initial = budgetOf(trip);
    const sheet = document.createElement("dialog");
    sheet.id = "budget-sheet";
    sheet.className = "sheet";
    sheet.setAttribute("aria-labelledby", "budget-title");
    sheet.innerHTML = `<form novalidate>
      <div class="sheet-head"><h2 id="budget-title">${wallet}全团预算</h2>
        <button type="button" class="button icon-button quiet" aria-label="关闭" id="budget-close">×</button></div>
      <div class="sheet-body">
        <div class="budget-overview" aria-live="polite" aria-atomic="true"></div>
        <div class="budget-edit">
          <label for="budget-amount">全程预算（元）</label>
          <input id="budget-amount" type="text" inputmode="decimal" maxlength="24" autocomplete="off"
            value="${initial ? (initial / 100).toFixed(2) : ""}" placeholder="输入金额" aria-describedby="budget-hint budget-error">
          <p class="hint" id="budget-hint">含共同支出和个人消费，AA 转账不重复计算。</p>
        </div>
        <section class="budget-days"><h3>每日实际支出</h3>${dailyList(dailyTotals, today, ctx)}</section>
      </div>
      <div class="sheet-actions">
        <p class="form-error" role="alert" id="budget-error" hidden></p>
        ${initial ? '<button type="button" class="button quiet" id="budget-clear">清除预算</button>' : ""}
        <button type="submit" class="button primary" id="budget-save">保存预算</button>
      </div>
    </form>`;
    const input = sheet.querySelector("#budget-amount");
    const panel = sheet.querySelector(".budget-overview");
    const saveButton = sheet.querySelector("#budget-save");
    const error = sheet.querySelector("#budget-error");
    const amount = () => globalThis.TripLedger.parseAmount(input.value);
    const dirty = () => input.value !== input.defaultValue && (!amount() || amount() !== initial);
    let pending = false;
    function preview() {
      const budget = amount();
      panel.dataset.over = String(Boolean(budget && totalCents > budget));
      panel.innerHTML = overview(trip, today, totalCents, budget, ctx);
      saveButton.textContent = initial && budget === initial ? "完成" : "保存预算";
      error.hidden = true;
      input.removeAttribute("aria-invalid");
    }
    function fail(message) {
      error.textContent = message;
      error.hidden = false;
    }
    function mayClose() {
      return !pending && (!dirty() || confirm("预算还没有保存，放弃这次修改吗？"));
    }
    async function save(value) {
      if (pending) return;
      if (ctx.getTrip()?.id !== trip.id) return fail("旅行已切换，请重新打开预算。");
      pending = true;
      sheet.setAttribute("aria-busy", "true");
      error.hidden = true;
      const controls = sheet.querySelectorAll("button, input");
      for (const control of controls) control.disabled = true;
      try {
        const saved = await ctx.update(trip.id, current => {
          if (budgetOf(current) !== initial) throw new ctx.LedgerChangeError("预算已在其他页面修改，请重新打开后核对。");
          if (value === null) delete current.budgetCents;
          else current.budgetCents = value;
        }, error);
        if (saved) {
          sheet.close();
          ctx.notify(value === null ? "已清除预算，支出记录已保留" : "全团预算已保存");
        } else if (error.hidden) fail("这次修改没有保存，请重试。");
      } catch {
        fail("暂时无法保存预算，请重试。");
      } finally {
        pending = false;
        sheet.removeAttribute("aria-busy");
        for (const control of controls) control.disabled = false;
      }
    }
    input.addEventListener("input", preview);
    sheet.addEventListener("cancel", event => { if (!mayClose()) event.preventDefault(); });
    sheet.addEventListener("close", () => sheet.remove(), {once: true});
    sheet.querySelector("#budget-close").onclick = () => { if (mayClose()) sheet.close(); };
    sheet.querySelector("#budget-clear")?.addEventListener("click", () => {
      if (!pending && confirm("清除这趟旅行的预算？所有支出和分摊都会保留。")) void save(null);
    });
    sheet.querySelector("form").onsubmit = event => {
      event.preventDefault();
      const value = amount();
      if (!value) {
        fail("请输入大于 0 的金额，最多保留两位小数。");
        input.setAttribute("aria-invalid", "true");
        input.focus();
      } else if (value === initial) sheet.close();
      else void save(value);
    };
    preview();
    document.body.append(sheet);
    sheet.showModal();
  }

  globalThis.TripBudget = Object.freeze({strip, open});
})();
