/* Only included by --experience. Never load sample data in the hosted app. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const icon = (body, size=18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  const arrow = icon('<path d="m9 5 7 7-7 7"/>',16);
  const sample = trip => trip?.id === TripWorkshop.sampleId;
  const clock = trip => sample(trip) ? {date: TripWorkshop.dateAt(0), time: "11:40"} : null;
  function beforeView(trip,view) {
    const badge = $("preview-state");
    if (badge) badge.textContent = sample(trip) ? (view === "itinerary" ? "示例 · 11:40" : "体验指南") : "体验版";
    if (window.parent !== window) window.parent.postMessage({type:"field-view", view},"*");
  }
  function fallback() {
    return {message:"体验版可按姓名、日期或分摊人数查账，也能整理简单支出。试试「谁转给谁？」或「打车 36 元」。"};
  }
  function prepareEditor(trip,expense,editor) {
    document.getElementById("sample-photo")?.remove();
    if (trip.id !== TripWorkshop.sampleId || !expense || expense.receiptImages?.length || !["car","gift"].includes(expense.id)) return;
    const b = document.createElement("button");
    b.type = "button";
    b.id = "sample-photo";
    b.className = "button quiet";
    b.textContent = "试用示例凭证";
    b.onclick = ()=>{
      const image = TripWorkshop.ticket(expense.title,expense.date,expense.amountCents/100)[0];
      if (editor.appendExample(image)) {
        TripDuplicates.reset();
        b.hidden=true;
      }
    };
    document.querySelector(".receipt-tools").append(b);
  }
  function settings(content) {
    const title = content.querySelector("#settings-page-title");
    title.textContent = "体验版设置";
    title.closest("header, .section-heading").insertAdjacentHTML("afterend", '<p class="demo-note">示例数据仅在本次体验中保留，刷新后复原。可试用凭证、导出与备份，请勿录入真实账单。</p>');
    for (const selector of ["#settings-ai-title","#settings-help-title","#settings-offline-title"]) content.querySelector(selector)?.closest(".settings-group")?.remove();
    content.querySelector('[data-action="settings-restore"]')?.closest("li")?.remove();
    content.querySelector("#settings-data-title").lastChild.textContent = "备份";
    content.querySelector('[aria-labelledby="settings-data-title"] .settings-heading p').textContent = "可以将本次体验的旅行资料保存为备份文件。";
  }

  function startScene(name,ctx) {
    const open = document.querySelector("dialog[open]");
    if (open) {
      if (open.dataset.saving || open.dataset.dirty || open.hasAttribute("aria-busy") || open.querySelector(".pay-editor") ||
          document.querySelectorAll("dialog[open]").length>1) return false;
      if (open.id==="budget-sheet" && $("budget-amount").value !== $("budget-amount").defaultValue) return false;
      if (!["person-sheet","settlement-sheet","plan-share-sheet","budget-sheet","expense-sheet"].includes(open.id)) return false;
      open.close();
    }
    const trip = ctx.getTrip();
    if (!sample(trip)) return false;
    const view = {today:"itinerary", lunch:"itinerary", ask:"ai", ledger:"ledger", person:"ledger", share:"itinerary",
      budget:"ledger",duplicate:"ledger",audit:"audit",pay:"ledger"}[name];
    if (!view) return false;
    ctx.setView(view);
    window.scrollTo(0,0);
    if (view === "itinerary") {
      document.querySelector('.plan-date-choice[aria-current="date"]')?.click();
      const today = document.querySelector(".plan-day");
      if (today) today.open = true;
    }
    const find = selector => document.querySelector(selector);
    if (name === "budget") find('[data-action="field-budget"]').click();
    if (name === "audit") {
      find(trip.expenses.some(e=>!e.receiptImages?.length) ? '[data-audit="missing"]' : '[data-audit="all"]')?.click();
    }
    if (name === "duplicate") {
      const old = trip.expenses.find(e=>e.id==="hotel") || trip.expenses[0];
      if (!old) {ctx.notify("先记一笔支出，再试查重。");return true;}
      const {id,receiptImages,...draft} = old;
      ctx.record(draft);
      for (const input of $("payer-pills").querySelectorAll("input")) input.checked = input.value===draft.payerId;
      for (const input of $("split-pills").querySelectorAll("input")) input.checked = draft.participantIds.includes(input.value);
      $("expense-amount").dispatchEvent(new Event("input",{bubbles:true}));
      $("expense-sheet").dataset.dirty = "";
      // Preview a possible duplicate without submitting or mutating the ledger.
      TripDuplicates.check(trip,draft,ctx);
    }
    if (name === "pay") {
      find('.bill-links [data-action="settle"]').click();
    }
    if (name === "lunch") {
      const action = find('[data-action="plan-record"][data-plan-id="lunch"]');
      const existing = find('article[data-plan-id="lunch"] .plan-costs');
      if (existing) {
        existing.open = true;
        existing.scrollIntoView({block:"center"});
        ctx.notify("这一站已经记过账了，展开看看明细。");
      } else if (action) action.click();
      else ctx.notify("午餐安排已修改，可以从时间线中选择一站。");
    }
    if (name === "ask") {
      const input = $("ai-text");
      if (!input.value.trim() && !$("ai-attachments").childElementCount) {
        input.value = "小陈花了多少？";
        input.dispatchEvent(new Event("input",{bubbles:true}));
        $("ai-composer").requestSubmit();
      }
    }
    if (name === "person") find('.field-members [data-action="field-person"][data-id="c"]')?.click();
    if (name === "share") find('[data-action="plan-share"]')?.click();
    return true;
  }
  function workshopGuide(ctx) {
    const sheet = document.createElement("dialog");
    sheet.className = "sheet";
    sheet.id = "field-guide";
    sheet.setAttribute("aria-labelledby","guide-title");
    sheet.innerHTML = `<div class="sheet-head"><h2 id="guide-title">试一趟大理慢游</h2>
      <button type="button" class="button quiet icon-button" data-close aria-label="关闭体验指南">×</button></div>
      <div class="sheet-body">
        <p class="demo-note">本地体验版使用独立的示例账本。刷新后还原，请勿在这里保存真实开销。</p>
        <div class="guide-scenes">
          <strong>一起对账</strong>
          <button data-scene="budget">看看剩下几天还能花多少${arrow}</button>
          <button data-scene="duplicate">试着再记一次客栈费用${arrow}</button>
          <button data-scene="audit">找出没附图的支出，补上示例凭证${arrow}</button>
          <button data-scene="pay">登记小陈已转给小李的 100 元${arrow}</button>
          <strong>旅途中</strong>
          <button data-scene="today">看看今天的下一站${arrow}</button>
          <button data-scene="lunch">午餐 96 元，小陈垫付，三人平摊${arrow}</button>
          <button data-scene="ask">问问小陈实际花了多少${arrow}</button>
          <button data-scene="person">核对小陈的个人账单${arrow}</button>
        </div>
        <p class="hint">示例时间固定在上午 11:40。AI记演示本机查账和简单文字草稿，无需配置接口。</p>
      </div>`;
    document.body.append(sheet);
    $("preview-state").addEventListener("click", () => {
      const showing = sample(ctx.getTrip());
      sheet.querySelector(".guide-scenes").hidden = !showing;
      sheet.querySelector(".hint").hidden = !showing;
      $("guide-title").textContent = showing ? "试一趟大理慢游" : "体验版说明";
      sheet.showModal();
    });
    sheet.addEventListener("click", event => {
      const button = event.target.closest("[data-scene]");
      if (!button) return;
      sheet.close();
      startScene(button.dataset.scene,ctx);
    });
  }
  function mount(ctx) {
    $("app-updates").hidden = true;
    document.querySelector(".brand").insertAdjacentHTML("beforeend",'<button type="button" id="preview-state" aria-label="打开体验指南" aria-haspopup="dialog"></button>');
    workshopGuide(ctx);
    document.querySelector(".page-footer").textContent = "本地体验版 · 刷新后还原示例";
    $("ai-add-image").hidden = true;
    $("ai-speech").hidden = true;
    $("ai-text").placeholder = "查账，或说一句打车 36 元";
    window.TripDemoScene = name => startScene(name,ctx);
    window.TripDemoBalance = () => {
      const trip = ctx.getTrip();
      const empty = {total:"—", spent:"—", net:"—", "net-name":"小陈还需转出"};
      if (!sample(trip)) return empty;
      const summary = TripLedger.summarize(trip);
      const chen = summary.balances.find(m => m.id === "c" && m.name === "小陈");
      if (!chen) return empty;
      return {total:ctx.money(summary.totalCents), spent:ctx.money(chen.shareCents),
        net:ctx.money(Math.abs(chen.netCents)), "net-name":chen.netCents>0 ? "小陈还应收回" : "小陈还需转出"};
    };
  }
  globalThis.TripWorkshopUI = Object.freeze({mount, clock, settings, prepareEditor, beforeView, fallback});
})();
