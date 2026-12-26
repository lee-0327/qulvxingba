/* Completed cash movements are separate from expenses. Only confirm an actual transfer. */
(() => {
  "use strict";

  function render(body, trip, summary, ctx) {
    const {money, escapeHtml: h, today} = ctx;
    const names = new Map(trip.members.map(m => [m.id,m.name]));
    const label = (id) => h(names.get(id));
    const past = trip.payments || [];
    const remaining = summary.transfers.reduce((n,t) => n+t.amountCents,0);
    const section = body.querySelector('[aria-labelledby="settlement-transfers-title"]');
    const dialog = body.closest("dialog");
    const settled = remaining === 0 && past.length > 0;
    const info = body.querySelector(".settlement-totals");
    const outstanding = info?.lastElementChild;
    if (outstanding) {
      outstanding.className = "net-rest";
      outstanding.innerHTML = `<dt>${settled ? "全部结清" : "还需转账"}</dt><dd>${money(remaining)}</dd>`;
    }
    const beforeCheck = document.createElement("button");
    beforeCheck.type = "button";
    beforeCheck.className = "audit-link";
    beforeCheck.dataset.view = "audit";
    const missed = trip.expenses.filter(e => !e.receiptImages?.length).length;
    beforeCheck.innerHTML = `<span>核对账单</span><span>${missed ? missed+" 笔未附凭证" : "查看凭证与相似记录"}　›</span>`;
    if (trip.expenses.length) body.querySelector(".settlement-split-groups")?.before(beforeCheck);

    // Every displayed amount is derived from the newly recomputed balances, including payments.
    body.querySelectorAll(".settlement-member").forEach((card,i)=>{
      const {sentCents,receivedCents} = summary.balances[i];
      if (!sentCents && !receivedCents) return;
      const line = document.createElement("p");
      line.className = "history-note";
      line.textContent = [sentCents && "已转出 " + money(sentCents),receivedCents && "已收到 " + money(receivedCents)].filter(Boolean).join(" · ");
      card.querySelector(".settlement-member-meta").after(line);
    });
    if (!section) return;

    const title = section.querySelector("h3");
    if (settled) {
      title.textContent = "这趟旅行已结清";
      section.classList.add("settled");
      section.querySelector(".settlement-clear").textContent = "已计入全部转账。后续补记支出，会重新计算差额。";
    } else if (remaining) title.textContent = past.length ? "剩余转账" : "建议转账";

    let busy = false;
    function showInline(parent, markup) {
      if (busy) return;
      for (const old of body.querySelectorAll(".pay-editor")) old.remove();
      const form = document.createElement("form");
      form.className = "pay-editor";
      form.noValidate = true;
      form.innerHTML = markup;
      parent.append(form);
      const close = () => {
        if (busy) return;
        form.remove();
        parent.querySelector("button")?.focus({preventScroll:true});
      };
      form.querySelector("[data-stop]").addEventListener("click",close);
      form.addEventListener("keydown",e=>{
        if (e.key === "Escape") {e.preventDefault();close();}
      });
      form.scrollIntoView({block:"nearest"});
      return form;
    }
    function submit(form, change, notice) {
      if (busy || !form.isConnected || !dialog.open) return;
      busy = true;
      dialog.dataset.saving = "1";
      const failure = form.querySelector("[role=alert]");
      const buttons = [...dialog.querySelectorAll("button:not(:disabled)")];
      buttons.forEach(b=>b.disabled = true);
      form.inert = true;
      ctx.update(trip.id, change, failure).then(ok=>{
        if (ok) {
          ctx.notify(notice);
          const target = body.querySelector(".net-rest");
          target.tabIndex = -1;
          target.focus({preventScroll:true});
        }
      }).finally(()=>{
        busy = false;
        delete dialog.dataset.saving;
        buttons.forEach(b=>{if (b.isConnected) b.disabled = false;});
        form.inert = false;
      });
    }
    function pay(item, parent) {
      const {fromId,toId,amountCents} = item;
      const form = showInline(parent,`
        <p><b>${label(fromId)} → ${label(toId)}</b>　登记实际转账</p>
        <div class="pay-inputs">
          <label>金额（元）<input name="amount" type="text" maxlength="24" inputmode="decimal" autocomplete="off" value="${(amountCents/100).toFixed(2)}"></label>
          <label>转账日期<input name="date" type="date" max="${today()}" value="${today()}"></label>
        </div>
        <p class="pay-rest" aria-live="polite"></p>
        <p class="form-error" role="alert" hidden></p>
        <div class="pay-actions"><button type="button" class="button quiet" data-stop>取消</button><button type="submit" class="button primary">确认已转账</button></div>`);
      if (!form) return;
      const amount = form.elements.amount;
      const date = form.elements.date;
      const error = form.querySelector("[role=alert]");
      const rest = form.querySelector(".pay-rest");
      function parse() {
        const v = amount.value.trim().normalize("NFKC");
        if (!/^\d+(?:\.\d{1,2})?$/.test(v)) return null;
        const [unit,part=""] = v.split(".");
        const cents = Number(unit)*100 + Number(part.padEnd(2,"0"));
        return Number.isSafeInteger(cents) && cents>0 ? cents : null;
      }
      function update() {
        const cents = parse();
        error.hidden = true;
        rest.textContent = !cents || cents>amountCents ? "可分次登记，最多 " + money(amountCents) :
          cents === amountCents ? "这笔将结清，支出总额不变。" : "登记后这笔还差 " + money(amountCents-cents) + "。";
      }
      update();
      form.oninput = update;
      form.onsubmit = event => {
        event.preventDefault();
        const cents = parse();
        const badDate = !date.value || date.value > today() || !date.checkValidity() || !/^(?!0000)\d{4}-\d\d-\d\d$/.test(date.value);
        if (!cents || cents>amountCents || badDate) {
          error.textContent = !cents ? "请填大于 0 的金额，最多两位小数。" : cents>amountCents ?
            "金额不能超过这笔还需转的 " + money(amountCents) + "。" : "请选择今天或更早的实际转账日期。";
          error.hidden = false;
          (!cents || cents>amountCents ? amount : date).focus();
          return;
        }
        const payment = {id:ctx.uid(),fromId,toId,amountCents:cents,date:date.value};
        submit(form, current=>{
          const match = TripLedger.summarize(current).transfers.find(t=>t.fromId===fromId && t.toId===toId);
          if (match?.amountCents !== amountCents || current.members.some(m=>names.get(m.id)!==m.name) || (current.payments||[]).length!==past.length)
            throw new ctx.LedgerChangeError("结算金额或成员有变化，请重新打开结算核对。");
          (current.payments ||= []).push(payment);
        },`已登记 ${names.get(fromId)} 转给 ${names.get(toId)} ${money(cents)}`);
      };
      amount.focus({preventScroll:true});
      amount.select();
    }

    if (summary.transfers.length) {
      const list = section.querySelector(".settlement-transfers");
      list.innerHTML = summary.transfers.map(({fromId,toId,amountCents},i)=>`
        <li class="pay-line">
          <div class="transfer-row"><span>${label(fromId)}</span><span class="pay-direction"><span class="visually-hidden">转给</span><span aria-hidden="true"></span></span><span>${label(toId)}</span><strong>${money(amountCents)}</strong></div>
          <button type="button" class="pay-register" data-pay="${i}" aria-label="登记${label(fromId)}转给${label(toId)}">登记</button>
        </li>`).join("");
      for (const b of list.querySelectorAll("[data-pay]")) b.onclick = () => pay(summary.transfers[Number(b.dataset.pay)], b.parentElement);
      list.insertAdjacentHTML("afterend",'<p class="history-note">到账后可分次登记。这里只记账，不会发起付款。</p>');
    }
    if (!past.length) return;
    const history = document.createElement("section");
    history.className = "settlement-block pay-history";
    history.innerHTML = `<div class="settlement-title-row"><h3>已转账记录</h3><span>${past.length} 笔 · ${money(past.reduce((n,t)=>n+t.amountCents,0))}</span></div>
      <ul>${past.slice().reverse().map(({fromId,toId,amountCents,date},i)=>`
        <li class="pay-line">
          <div class="pay-old"><div><strong>${label(fromId)} → ${label(toId)}</strong><time>${h(date)}</time></div><b>${money(amountCents)}</b></div>
          <button type="button" class="pay-undo" data-undo="${past.length-i-1}" aria-label="撤销${label(fromId)}转给${label(toId)}的${money(amountCents)}">撤销</button>
        </li>`).join("")}</ul>`;
    section.after(history);
    history.querySelectorAll(".pay-undo").forEach(button=>{
      const item = past[Number(button.dataset.undo)];
      button.onclick = () => {
        const form = showInline(button.parentElement,`<p>撤销这笔 ${money(item.amountCents)} 的登记？将重算剩余金额，实际转账不会退回。</p>
          <p class="form-error" role="alert" hidden></p>
          <div class="pay-actions"><button type="button" class="button quiet" data-stop>取消</button><button type="submit" class="button danger">确认撤销</button></div>`);
        if (!form) return;
        form.onsubmit = e=>{
          e.preventDefault();
          submit(form,current=>{
            const index = current.payments?.findIndex(p=>p.id===item.id && p.fromId===item.fromId && p.toId===item.toId && p.amountCents===item.amountCents && p.date===item.date);
            if (!(index>=0)) throw new ctx.LedgerChangeError("转账记录已变化，请重新核对。");
            current.payments.splice(index,1);
            if (!current.payments.length) delete current.payments;
          },"已撤销登记，剩余金额已重算。");
        };
        form.querySelector("[data-stop]").focus({preventScroll:true});
      };
    });
  }

  globalThis.TripPayments = Object.freeze({render});
})();
