(() => {
  "use strict";
  let active = null;
  const icon = (path,size=18)=>`<svg width="${size}" height="${size}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  const searchIcon = icon('<circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>');
  const imageIcon = icon('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="1.5"/><path d="m3 18 4-4 3 3 6-6 5 5"/>',21);
  const have = expense => !!expense.receiptImages?.length;
  const normalize = value => value.normalize("NFKC").replace(/[\s,￥¥]+/gu,"").toLowerCase();

  // The receipt checker never treats a photo count as proof that the amount was verified.
  function render(host,trip,ctx,nav) {
    const {money,escapeHtml:h} = ctx;
    const members = new Map(trip.members.map(m=>[m.id,m.name]));
    const who = id => members.get(id) || "未知";
    const duplicates = TripDuplicates.scan(trip);
    const items = trip.expenses.slice().reverse().sort((a,b)=>b.date.localeCompare(a.date));
    const missing = items.filter(e=>!have(e));
    const sum = list=>money(list.reduce((a,e)=>a+e.amountCents,0));
    const covered = items.length - missing.length;
    if (active?.tripId !== trip.id) active = {tripId:trip.id,filter:"all",query:""};
    const filters = [
      ["all","全部",items.length],["missing","未附图",missing.length],
      ["photos","有凭证",covered],["duplicates","疑似重复",duplicates.size]
    ];
    host.innerHTML = `<div class="audit-view">
      <header class="audit-head"><button type="button" data-view="ledger" aria-label="返回记账">${icon('<path d="m14 5-7 7 7 7"/>')}记账</button>
      <h1>核对账单</h1><button type="button" data-action="receipt-batch" ${items.length ? "" : "disabled"}>批量补图</button></header>
      <section class="audit-stats">
        <div class="audit-top"><div><p>${h(trip.name)} · 已附凭证</p>
          <strong>${covered}<small> / ${items.length} 笔</small></strong>
        </div><div class="audit-picture">${imageIcon}</div></div>
        <div class="audit-progress" aria-hidden="true"><i style="width:${items.length ? covered*100/items.length : 0}%"></i></div>
        <p>${!items.length ? "还没有消费记录。" : missing.length ? `${missing.length} 笔未附图，合计 ${sum(missing)}。凭证可选。` : "每笔消费都已附图，点缩略图可查看大图。"}</p>
      </section>
      <label class="audit-search">${searchIcon}<input type="search" autocomplete="off" aria-label="搜索账单" placeholder="搜项目、金额、地点或同行人"></label>
      <div class="audit-tabs" role="group" aria-label="核对范围">
        ${filters.map(([key,title,count])=>`<button type="button" data-audit="${key}" aria-pressed="false">${title} <b>${count}</b></button>`).join("")}
      </div>
      <div class="audit-results" aria-live="polite"></div>
      <button class="audit-finish button primary" type="button" data-action="settle">查看结算 ${icon('<path d="m9 6 6 6-6 6"/>')}</button>
    </div>${nav}`;
    const input = host.querySelector(".audit-search input");
    input.value = active.query;
    const results = host.querySelector(".audit-results");
    const match = e=>normalize([e.title,e.category,e.place,e.date,who(e.payerId),...e.participantIds.map(who),
      (e.amountCents/100).toFixed(2)].join("|"));
    function paint() {
      const search = normalize(active.query);
      const filter = active.filter;
      const list = items.filter(e=>(!search || match(e).includes(search)) && (
        filter==="all" || (filter==="photos" && have(e)) || (filter==="missing" && !have(e)) ||
        (filter==="duplicates" && duplicates.has(e.id))));
      for(const tab of host.querySelectorAll("[data-audit]")) tab.setAttribute("aria-pressed",String(tab.dataset.audit===filter));
      if (!list.length) {
        const text = search ? "试着换个关键词，或切换筛选条件。" :
          filter==="missing" && items.length ? "所有支出都已附图。" :
          filter==="duplicates" ? "未发现重复凭证或同日、同名、同金额的记录。" :
          filter==="photos" ? "还没有凭证，选择一笔支出即可补图。" : "先记下第一笔支出吧。";
        results.innerHTML = `<div class="audit-empty">${text}${search || filter!=="all" ?
          '<button type="button" class="button quiet" data-audit-clear>查看全部</button>' :
          '<button type="button" class="button tonal" data-action="new-expense">记一笔</button>'}</div>`;
        return;
      }
      results.innerHTML = `<p class="audit-count">${list.length} 笔 · ${sum(list)}${filter==="duplicates"?"　请逐笔比较后再修改":""}</p>
      <ul>${list.map((e,i)=>{
        const edit = `data-action="edit-expense" data-id="${h(e.id)}"`;
        return `<li>
          ${have(e) ? `<button type="button" class="proof-thumb" data-proof="${i}" aria-label="查看${h(e.title)}凭证"><img alt="" loading="lazy"><span>${e.receiptImages.length} 张</span></button>` :
            `<button type="button" class="proof-add" ${edit} aria-label="给${h(e.title)}补图">${imageIcon}补图</button>`}
          <button type="button" class="audit-expense" ${edit}>
            <span><strong>${h(e.title)}</strong><b>${money(e.amountCents)}</b></span>
            <small>${h(e.date.slice(5).replace("-","."))} · ${h(who(e.payerId))}垫付 · ${e.participantIds.length} 人承担</small>
            ${duplicates.has(e.id)?'<em>疑似重复</em>':""}
          </button></li>`;
      }).join("")}</ul>`;
      for (const b of results.querySelectorAll("[data-proof]")) {
        const e = list[Number(b.dataset.proof)];
        const photos = e.receiptImages;
        const photo = TravelReceipts.normalize(photos[0]);
        if (photo) b.querySelector("img").src = photo;
        b.onclick=()=>{
          if (photos.length>1 || !photo) b.nextElementSibling.click();
          else TravelReceiptEditor.openPhoto(photo, e.title+" · "+money(e.amountCents));
        };
      }
    }
    input.oninput = ()=>{active.query=input.value;paint();};
    host.querySelector(".audit-view").addEventListener("click",e=>{
      const b = e.target.closest("[data-audit],[data-audit-clear]");
      if (!b) return;
      if (b.hasAttribute("data-audit-clear")) active.query=input.value="";
      active.filter=b.dataset.audit || "all";
      paint();
    });
    paint();
  }
  function reset(trip,filter="all") {
    active={tripId:trip.id,query:"",filter};
  }
  globalThis.TripReview=Object.freeze({render,reset});
})();
