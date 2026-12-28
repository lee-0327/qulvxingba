(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const icon = (body, size=18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  const arrow = icon('<path d="m9 5 7 7-7 7"/>',16);
  const share = icon('<path d="M12 14V3m-4 4 4-4 4 4M6 10H4v10h16V10h-2"/>',17);
  const edit = icon('<path d="m5 15 11-11 4 4-11 11-5 1zM14 6l4 4"/>',16);
  const brand = '<svg viewBox="0 0 36 36" width="32" height="32" aria-hidden="true"><rect width="36" height="36" rx="11" fill="#144d3d"/><circle cx="24.5" cy="10" r="3.2" fill="#ffbd7c"/><path d="m4 24 10-15 7.5 11 4-5.5L32 24M8 27q5 2 10 0t10 0M10 16l4 1 3-2" fill="none" stroke="#fffdf1" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  const shortDate = date => date.slice(5).replace("-", ".");
  function clock(trip) {
    const simulated = globalThis.TripWorkshopUI?.clock(trip);
    if (simulated) return simulated;
    const d = new Date();
    const pad = value => String(value).padStart(2,"0");
    const date = [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join("-");
    return {date, time:pad(d.getHours()) + ":" + pad(d.getMinutes())};
  }
  const stamp = ({date,time}) => Date.parse(`${date}T${time}:00Z`);
  const byTime = (a,b) => (a.date + (a.time || "99:99")).localeCompare(b.date + (b.time || "99:99"));
  const periods = ["transport","lodging","shopping","food","tickets","daily"];
  let currentView, lastClock;
  function nextPlan(trip) {
    const now = clock(trip);
    if (trip.endDate && trip.endDate < now.date) return;
    return (trip.itinerary || []).filter(p => p.date && p.time && stamp(p) >= stamp(now)).sort(byTime)[0];
  }

  function details(trip, ctx) {
    const range = ctx.tripDates(trip);
    const now = clock(trip);
    const count = trip.members.length + " 人同行";
    if (!range) return [count];
    const day = (Date.parse(now.date) - Date.parse(range.startDate))/86400000 + 1;
    const progress = day < 1 ? `距出发 ${1-day} 天` : day > range.days ? "旅程结束" : `第 ${day} 天 / 共 ${range.days} 天`;
    return [progress, count];
  }

  function nextStrip(trip, ctx) {
    const now = clock(trip);
    const next = nextPlan(trip);
    const esc = ctx.escapeHtml;
    const closed = trip.endDate && trip.endDate < now.date;
    const today = next?.date === now.date;
    const away = next && (stamp(next)-stamp(now))/60000;
    const clue = !today ? (next ? shortDate(next.date) : "") :
      away === 0 ? "现在" : away < 60 ? `还有 ${away} 分钟` : `还有 ${Math.floor(away/60)} 小时${away%60 ? " " + (away%60) + " 分钟" : ""}`;
    if (next) return `<button class="field-next" type="button" data-action="field-jump" data-id="${esc(next.id)}">
        <div class="field-time"><span>${today ? "下一站" : "下个安排"}</span><strong>${esc(next.time)}</strong></div>
        <div class="field-to"><strong>${esc(next.title)}</strong><span>${esc([clue,next.place].filter(Boolean).join(" · "))}</span></div>${arrow}
      </button>`;
    if (closed) return `<button class="field-next end" type="button" data-view="ledger"><span>旅程回顾</span><strong>看看每个人花了多少</strong>${arrow}</button>`;
    const dated = (trip.itinerary || []).filter(p => p.date === now.date);
    if (!dated.length && !trip.itinerary?.length) return `<button class="field-next end" type="button" data-action="plan-add"><span>第一站</span><strong>添加行程安排</strong>${arrow}</button>`;
    return "";
  }

  function hero(trip, view, image, ctx) {
    const dates = ctx.tripDates(trip);
    const range = dates ? `${shortDate(dates.startDate)} – ${shortDate(dates.endDate)}` : "";
    const info = [range,...details(trip,ctx)].filter(Boolean).join("  ·  ");
    const next = view === "itinerary" ? nextStrip(trip,ctx) : "";
    return `<section class="field-cover${next ? " has-next" : ""}">
      <div class="field-picture">${image}
        <button class="field-cover-edit" type="button" data-action="edit-trip" aria-label="旅行设置">${edit}<span>旅行设置</span></button>
        <div class="field-cover-copy"><h1>${ctx.escapeHtml(trip.name)}</h1><p>${ctx.escapeHtml(info)}</p></div>
      </div>${next}</section>${view === "itinerary" ? pocket(trip,ctx,true) : ""}`;
  }
  const catEmpty = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 140" fill="none" stroke="#23211E" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="34" y="74" width="92" height="54" rx="8"/><path d="M62 74v-8a8 8 0 0 1 8-8h20a8 8 0 0 1 8 8v8"/><line x1="80" y1="78" x2="80" y2="128"/><line x1="34" y1="101" x2="126" y2="101"/><ellipse cx="80" cy="46" rx="20" ry="18"/><path d="M66 32l-7-12 12 9"/><path d="M94 32l7-12-12 9"/><ellipse cx="73" cy="44" rx="2.4" ry="3.2" fill="#23211E" stroke="none"/><ellipse cx="87" cy="44" rx="2.4" ry="3.2" fill="#23211E" stroke="none"/><path d="M78 50q2 2 4 0"/><line x1="58" y1="46" x2="68" y2="48"/><line x1="58" y1="50" x2="68" y2="51"/><line x1="92" y1="48" x2="102" y2="46"/><line x1="92" y1="51" x2="102" y2="50"/><path d="M99 64q18-8 16-22-1-8-7-6"/><ellipse cx="62" cy="76" rx="7" ry="4.5"/><ellipse cx="98" cy="76" rx="7" ry="4.5"/><path d="M46 92q-3-5 2-8"/><path d="M114 92q3-5-2-8"/></svg>';

  function pocket(trip, {money, escapeHtml: h}, showUnlinked = false) {
    const plans = new Set((trip.itinerary || []).map(plan => plan.id));
    const common = trip.expenses.filter(row => row.scope === "common");
    const other = showUnlinked ? trip.expenses.filter(row => row.scope !== "common" && !plans.has(row.itineraryId)) : [];
    const total = rows => money(rows.reduce((sum, row) => sum + row.amountCents, 0));
    const list = rows => rows.map(row => `<button type="button" data-action="edit-expense" data-id="${h(row.id)}">
      <span>${h(row.date)} · ${h(row.title)}</span><b>${money(row.amountCents)}</b></button>`).join("");
    return `<div class="common-pocket">
      <details>
        <summary>公共开销袋 · ${common.length} 笔 <strong>${total(common)}</strong>${other.length ? `<small>另有 ${other.length} 笔未关联行程</small>` : ""}</summary>
        <p>公共开销已计入总额，按每笔所选成员分摊。</p>
        ${list(common)}
        ${other.length ? `<p>未关联行程 · ${total(other)}</p>${list(other)}` : ""}
      </details>
      <button type="button" class="button quiet compact" data-action="new-common">＋ 公共开销</button>
    </div>`;
  }

  function ledger(trip, summary, ctx) {
    const {balances, totalCents, sharedCents, sharedShares} = summary;
    const {money, escapeHtml: h} = ctx;
    const empty = !trip.expenses?.length;
    const sharedAverage = !empty && sharedShares.size
      ? "¥" + (sharedCents / 100 / sharedShares.size).toLocaleString("zh-CN",{minimumFractionDigits:1, maximumFractionDigits:1})
      : "—";
    const pair = (title,price) => `<div><dt>${title}</dt><dd>${price}</dd></div>`;
    return `<section class="field-bill">
      <div class="field-bill-heading"><h1>${h(trip.name)}</h1><button type="button" class="button" data-action="new-expense">＋ 记一笔</button></div>
      ${pocket(trip,ctx)}
      ${empty ? `<div class="bill-empty">${catEmpty}<p>还没有记账，出发记第一笔吧 🧾</p></div>` : `
      <dl class="field-numbers">${pair("实际支出",money(totalCents))}${pair("分摊总数",money(sharedCents))}${pair("共同人均参考",sharedAverage)}</dl>
      ${TripBudget.strip(trip,summary,ctx)}
      <div class="bill-links">
        <button class="bill-link-card" data-action="settle"><span>查看结算</span>${arrow}</button>
        <button class="bill-link-card" data-view="audit"><span>核对账单</span>${arrow}</button>
        <button class="bill-link-card" data-view="spending"><span>消费统计</span>${arrow}</button>
      </div>`}
    </section>
    <section class="field-members" aria-labelledby="field-members-title">
      <header><h2 id="field-members-title">每人花了多少</h2><span>点名字看明细</span></header>
      ${balances.map(({id,name,shareCents,netCents},i) => `<button type="button" data-action="field-person" data-id="${h(id)}" data-tone="${periods[i%periods.length]}">
        <span class="field-initial" aria-hidden="true">${h([...name].at(-1))}</span><strong>${h(name)}</strong>
        <b>${money(shareCents)}</b><span class="field-net" data-net="${Math.sign(netCents)}">${netCents ? (netCents > 0 ? "应收 " : "应付 ") + money(Math.abs(netCents)) : "已平衡"}</span>${arrow}
      </button>`).join("")}
    </section>`;
  }

  function handle(action, button, trip, ctx) {
    if (!trip) return false;
    if (globalThis.TripItineraryBadge?.handle(action, button, trip, ctx)) return true;
    if (action === "field-budget") {
      TripBudget.open(trip,ctx);
      return true;
    }
    if (action === "field-person") {
      TripPerson.open(trip,button.dataset.id,ctx);
      return true;
    }
    if (action === "field-jump") {
      TravelItinerary.jumpToPlan(ctx,button.dataset.id);
      return true;
    }
    if (action === "food-view-plan") {
      const now = clock(trip);
      const plans = (trip.itinerary || []).filter(item => item.restaurantId === button.dataset.id).sort(byTime);
      const best = plans.find(p => p.date === now.date) || plans.find(p => p.date > now.date) || plans.at(-1);
      if (best) TravelItinerary.jumpToPlan(ctx,best.id);
      else ctx.notify("还没有这家餐厅的行程安排。");
      return true;
    }
    return false;
  }
  function impact(trip, editingId, amount, payerId, selected, money) {
    const panel = $("field-impact");
    if (!panel) return;
    panel.hidden = true;
    if (!trip || !amount || !payerId || !selected.length || editingId || trip.members.length < 2) return;
    let payer;
    try { payer = TripLedger.summarize(trip).balances.find(member => member.id === payerId); }
    catch { return; }
    if (!payer) return;
    const own = TripLedger.splitEven(amount, selected)[payerId] ?? 0;
    if (own === amount || !Number.isSafeInteger(payer.netCents + amount)) return;
    const net = value => value === 0 ? "已平衡" : (value > 0 ? "应收 " : "应付 ") + money(Math.abs(value));
    panel.querySelector("span").textContent = payer.name + "垫付 " + money(amount) + "，自己承担 " + money(own);
    panel.querySelector("strong").textContent = net(payer.netCents) + "  →  " + net(payer.netCents + amount - own);
    panel.hidden = false;
  }
  function settlement(body, mode, trip, summary, ctx) {
    const head = body.querySelector(".settlement-top");
    head.querySelector(".settlement-mode-guide")?.remove();
    for (const b of head.querySelectorAll("[data-mode]")) b.textContent = b.dataset.mode === "personal" ? "每人明细" : "谁转给谁";
    const switcher = head.querySelector(".settlement-modes");
    switcher.removeAttribute("aria-describedby");
    switcher.prepend(switcher.querySelector('[data-mode="combined"]'));
    head.append(switcher);
    const transfers = body.querySelector('[aria-labelledby="settlement-transfers-title"]');
    if (transfers) head.after(transfers);
    if (mode === "combined") body.querySelector('[aria-labelledby="settlement-members-title"]')?.remove();
    TripPayments.render(body, trip, summary, ctx);
    TripSettlementCard.attach(body,trip,summary,ctx);
    body.closest("dialog").scrollTop = 0;
  }

  function beforeView(trip, view) {
    currentView = view;
    lastClock = clock(trip);
    globalThis.TripItineraryBadge?.onViewChange?.(view);
    globalThis.TripWorkshopUI?.beforeView(trip,view);
  }
  function afterView(trip, view, ctx) {
    if (view === "restaurants") {
      for (const card of document.querySelectorAll(".food-card")) {
        const editButton = card.querySelector('[data-action="food-edit"]');
        if (editButton) {
          editButton.innerHTML = edit;
          card.querySelector(".food-card-head").append(editButton);
        }
      }
      return;
    }
    const panel = document.querySelector(".itinerary-panel");
    const day = TravelItinerary.selectedDate(trip, ctx);
    const actions = panel.querySelector(".section-heading");
    const shareButton = actions.querySelector('[data-action="plan-share"]');
    if (shareButton) shareButton.innerHTML = share + (day === "all" ? "分享全程" : day === clock(trip).date ? "分享今天" : "分享当天");
    actions.querySelector('[data-action="plan-add"]').textContent = "＋ 添加";
    const dates = panel.querySelector(".plan-date-toolbar");
    if (dates) actions.before(dates);
    const chosen = day === "all" ? "全程" : day === clock(trip).date ? "今日" : day ? shortDate(day) : "待定";
    const costs = trip.expenses.filter(row => day === "all" || row.date === day);
    const sum = costs.reduce((acc,row) => acc + row.amountCents,0);
    const header = actions.querySelector("h2");
    const details = panel.querySelector(".plan-day");
    if (day !== "all" && details) {
      details.querySelector("summary").hidden = true;
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "field-fold";
      toggle.textContent = details.querySelector(".plan-day-count").textContent;
      const syncFold = () => {
        toggle.setAttribute("aria-expanded",String(details.open));
        toggle.setAttribute("aria-label",(details.open ? "收起" : "展开") + chosen + "安排");
      };
      toggle.onclick = () => {details.open = !details.open; syncFold();};
      details.addEventListener("toggle",syncFold);
      syncFold();
      header.replaceChildren(toggle);
    } else header.textContent = chosen + (sum ? "支出" : "安排");
    if (sum) {
      const total = document.createElement("span");
      total.className = "go-costs";
      total.textContent = (day !== "all" && details ? "已花 " : "") + ctx.money(sum);
      header.append(total);
    }
    const next = nextPlan(trip);
    for (const item of panel.querySelectorAll(".plan-item")) {
      if (item.dataset.planId === next?.id) item.classList.add("next-stop");
      const editButton = item.querySelector('[data-action="plan-edit"]');
      editButton.innerHTML = edit;
      item.querySelector(".plan-item-heading").append(editButton);
      const add = item.querySelector('[data-action="plan-record"]');
      const costs = item.querySelector(".plan-costs");
      if (costs) item.querySelector(".item-actions").prepend(costs);
      else item.querySelector(".plan-item-heading").after(item.querySelector(".item-actions"));
      if (add) {
        add.textContent = costs ? "＋ 追加" : "＋ 记一笔";
        add.setAttribute("aria-label", add.textContent + " · " + item.querySelector("h3").textContent);
      }
    }
    globalThis.TripItineraryBadge?.enhanceItinerary?.(panel, trip, ctx);
  }

  // Simple local drafts require a positive, unambiguous price and explicit review.
  function answer(trip, text, ctx) {
    if (!trip) return;
    const prompt = text.normalize("NFKC").replace(/[\s?。!]/g,"");
    if (/^(?:我们|全团|这趟旅行|这趟)?(?:还有多少预算|还剩多少预算|预算(?:还剩|还有|剩|还剩下|是)?多少(?:钱|元)?|还能花多少(?:钱|元)?|预算够吗)$/.test(prompt)) {
      const open = {type:"budget"};
      if (!trip.budgetCents) return {message:"这趟旅行还没有设置全团预算。",open};
      const {totalCents} = TripLedger.summarize(trip);
      const left = trip.budgetCents-totalCents;
      return {message:`全团${left<0?"已超支":"还能花"} ${ctx.money(Math.abs(left))}。AA 转账不计入花费。`,open,
        highlights:[{label:"全团预算",value:ctx.money(trip.budgetCents)},{label:"实际支出",value:ctx.money(totalCents)}]};
    }
    if (/^(?:哪几笔|哪些|还有哪些|有几笔|几笔|多少笔)(?:支出|开销|消费|账单|账)?(?:没附|没有|还没|没|无|缺|缺少)(?:凭证|发票|照片|图|附图|补图)$/.test(prompt)) {
      const list = trip.expenses.filter(e=>!e.receiptImages?.length);
      const amount = list.reduce((n,e)=>n+e.amountCents,0);
      return {message:!trip.expenses.length?"还没有支出。":!list.length?"所有支出都已附图。":
        `${list.length} 笔未附图，共 ${ctx.money(amount)}。${list.length>12?"下面显示前 12 笔。":""}凭证可选，不影响分摊。`,
        highlights:list.slice(0,12).map(e=>({label:e.date.slice(5)+" · "+e.title,value:ctx.money(e.amountCents)})),open:{type:"audit"}};
    }
    const result = TripFieldAnswers.answer(trip,text,ctx);
    if (result) return result;
    const query = text.normalize("NFKC").trim().replace(/[?？。]+$/,"");
    if (/^(下一站|下一站去哪[里儿]?|接下来去哪[里儿]?|下个安排)$/.test(query)) {
      const p = nextPlan(trip);
      if (!p) return {message:"没有找到接下来已定时间的安排。可以到行程页查看待定项目。"};
      return {message:`${p.date===ctx.today() ? "今天" : p.date} ${p.time}，${p.title}。`,highlights:[p.place && {label:"地点",value:p.place}, p.notes && {label:"备注",value:p.notes}].filter(Boolean)};
    }
    if (globalThis.TravelAI?.hasConnection && navigator.onLine !== false) return;
    const draft = TripLedger.parseQuickEntry(query.replace(/^(?:帮我记一笔|记一笔|记下|记(?!念品)|今天)\s*/, ""));
    if (draft && !/明天|昨天|上周|前天|预算|转账|报销|退款|退回|预计|付给|借|还款|明早|收入|减免|[\-+?？]|[年月日号]|每晚|每位/.test(draft.title)) {
      const {amountCents, title, category} = draft;
      if (category !== "其他" || /^(记|帮我记)/.test(query)) return {
        message:"已按今天生成草稿，请核对日期、垫付人和分摊人。", actions:[{kind:"expense",title,category,date:ctx.today(),amountCents,currency:"CNY",paymentState:"unknown"}]
      };
    }
    return globalThis.TripWorkshopUI?.fallback();
  }

  function mount(ctx) {
    document.querySelector(".brand-mark").outerHTML = brand;
    const create = document.querySelector(".top-actions [data-action='new-trip']");
    create.setAttribute("aria-label","新建旅行");
    create.textContent = "＋ 新建";
    $("switch-button").setAttribute("aria-label","切换账本");
    $("switch-button").textContent = "切换";
    $("ai-heading").textContent = "AI记";
    document.querySelector(".split-tools").insertAdjacentHTML("afterend",'<div id="field-impact" role="status" hidden><span></span><strong></strong></div>');
    globalThis.TripItineraryBadge?.mount?.(ctx);
    globalThis.TripWorkshopUI?.mount(ctx);
    setInterval(() => {
      const trip = ctx.getTrip();
      if (!trip || currentView !== "itinerary" || document.hidden || document.querySelector("dialog[open]")) return;
      const now = clock(trip);
      if (now.date !== lastClock.date) return ctx.setView("itinerary");
      if (now.time === lastClock.time) return;
      lastClock = now;
      // Update the countdown without rebuilding the timeline or losing scroll position.
      const next = document.querySelector(".field-next[data-id]");
      if (!next) return;
      const plan = nextPlan(trip);
      if (plan?.id !== next.dataset.id) return ctx.setView("itinerary");
      const template = document.createElement("template");
      template.innerHTML = nextStrip(trip,ctx);
      next.querySelector(".field-to span").textContent = template.content.querySelector(".field-to span").textContent;
    }, 15000);
  }
  globalThis.TripField = Object.freeze({clock, hero, ledger, handle, impact, settlement, beforeView, afterView, mount, answer});
})();
