(() => {
  "use strict";

  let sheet;
  let active;
  const brief = (value) => String(value ?? "").replace(/\s+/gu, " ").trim();
  const receiptIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6m-6 4h4"/></svg>';

  function statement(trip, id, ctx) {
    const {money} = ctx;
    const summary = globalThis.TripLedger.summarize(trip);
    const member = summary.balances.find((person) => person.id === id);
    if (!member) return;
    const {shareCents, paidCents, netCents} = member;
    const shared = summary.sharedShares.get(id) ?? 0;
    const solo = shareCents - shared;
    const net = netCents ? `${netCents > 0 ? "应收" : "应付"} ${money(Math.abs(netCents))}` : "无需转账";
    const names = new Map(trip.members.map((person) => [person.id, brief(person.name)]));
    const label = (key) => /^(你|我|自己|本人)$/.test(names.get(key)) ? `成员「${names.get(key)}」` : names.get(key);
    const name = label(id);
    const payments = (trip.payments || []).filter(p => p.fromId === id || p.toId === id)
      .map(({fromId,toId,date,amountCents})=>({date,from:label(fromId),to:label(toId),amount:money(amountCents)}));
    const transfers = summary.transfers.filter(({fromId, toId}) => id === fromId || id === toId)
      .map(({fromId, toId, amountCents}) => ({from: label(fromId), to: label(toId), amount: money(amountCents)}));

    // Reuse the ledger's cent allocations, including zero-cent shares and payer-only records.
    const byExpense = new Map();
    for (const {items, count} of summary.splitGroups) {
      for (const {expense, shares} of items) {
        const paid = expense.payerId === id;
        const participates = Object.hasOwn(shares, id);
        if (!paid && !participates) continue;
        byExpense.set(expense, {expense, count, paid, participates, payer: label(expense.payerId),
          share: participates ? money(shares[id]) : null, total: money(expense.amountCents)});
      }
    }
    const rows = trip.expenses.slice().reverse().filter((expense) => byExpense.has(expense))
      .sort((a, b) => b.date.localeCompare(a.date)).map((expense) => byExpense.get(expense));
    return {tripId: trip.id, tripName: brief(trip.name), id, name, rows, transfers, payments, net, netCents, ctx,
      spent: money(shareCents), covered: money(paidCents), shared: money(shared), solo: money(solo)};
  }

  function copyText(data) {
    const {tripName, name, spent, shared, solo, covered, net, rows, transfers} = data;
    const lines = [`${tripName} · ${name}的个人对账单`, `实际花费 ${spent}（共同分摊 ${shared}，单独承担 ${solo}）`,
      `已垫付 ${covered}，${net}`];
    if (data.payments.length) lines.push("", "已转账记录", ...data.payments.map(({date,from,to,amount})=>`${date} ${from} 已转给 ${to} ${amount}`));
    if (transfers.length) lines.push("", "还需转账", ...transfers.map(({from, to, amount}) => `${from} 转给 ${to} ${amount}`));
    const included = rows.filter(({participates}) => participates);
    if (included.length) lines.push("", `${name}的花费明细 · ${included.length} 笔`);
    for (const {expense, count, share, total, payer} of included) {
      const split = count === 1 ? "单独承担" : `共 ${total}，${count} 人分摊`;
      lines.push(`${expense.date} ${brief(expense.title)} · ${share}（${split}，${payer}垫付）`);
    }
    // Never list someone else's personal items in a message, even if this member paid for them.
    if (included.length < rows.length) lines.push("", `另有 ${rows.length - included.length} 笔仅代垫，计入已垫付，不计入个人花费。`);
    return lines.join("\n");
  }

  function rowMarkup({expense, paid, participates, count, total, share, payer}, index, html) {
    const {tone, mark} = globalThis.TravelCategories;
    const kind = expense.category || "其他";
    const split = count === 1 ? "单独承担" : `${count} 人分摊`;
    const description = !participates ? `已垫付 ${total}，未参与分摊`
      : paid ? `已垫付全款 ${total} · ${split}` : `共 ${total} · ${split} · ${html(payer)}垫付`;
    const photos = Array.isArray(expense.receiptImages) ? expense.receiptImages : [];
    const buttons = photos.map((_, n) => `<button type="button" class="person-photo" data-row="${index}" data-photo="${n}"
      aria-label="查看${html(expense.title)}的凭证 ${n + 1}">${receiptIcon}凭证${photos.length > 1 ? " " + (n + 1) : ""}</button>`).join("");
    return `<li class="person-row" data-tone="${tone(kind)}">
      <span class="person-kind" aria-label="${html(kind)}">${mark(kind)}</span>
      <div class="person-line"><strong>${html(expense.title)}</strong>
        <span class="person-share">${participates ? share : "仅代垫"}</span></div>
      <p${paid ? ' class="person-advance"' : ""}>${description}</p>
      ${buttons ? `<div class="person-photos">${buttons}</div>` : ""}
    </li>`;
  }

  function render(data) {
    const {name, tripName, shared, solo, covered, spent, net, netCents, transfers, rows, ctx} = data;
    const {escapeHtml: html, readableDate} = ctx;
    const direction = netCents > 0 ? "receive" : netCents < 0 ? "send" : "balanced";
    const days = new Map();
    rows.forEach((row, i) => {
      const date = row.expense.date;
      if (!days.has(date)) days.set(date, []);
      days.get(date).push(rowMarkup(row, i, html));
    });
    const showYear = new Set([...days.keys()].map((day) => day.slice(0, 4))).size > 1;
    sheet.querySelector(".person-body").innerHTML = `
      <div class="person-summary" data-direction="${direction}">
        <p class="person-trip">${html(tripName)}</p>
        <div class="person-line person-name"><h3>${html(name)}的实际花费</h3><span>${net}</span></div>
        <strong class="person-total">${spent}</strong>
        <dl class="person-breakdown">
          <div><dt>共同分摊</dt><dd>${shared}</dd></div>
          <div><dt>单独承担</dt><dd>${solo}</dd></div>
          <div><dt>已垫付</dt><dd>${covered}</dd></div>
        </dl>
      </div>
      ${data.payments.length ? `<section class="person-transfers person-past"><h3>已转账记录</h3>
        <ul>${data.payments.slice().reverse().map(({date,from,to,amount})=>`<li class="person-line">
          <span><time>${html(date)}</time>${html(from)} 已转给 ${html(to)}</span><strong>${amount}</strong></li>`).join("")}</ul></section>` : ""}
      ${transfers.length ? `<section class="person-transfers"><h3>${data.payments.length ? "还需转账" : "建议转账"}</h3>
        <ul>${transfers.map(({from, to, amount}) => `<li class="person-line">
          <span>${html(from)} <span class="person-to">转给</span> ${html(to)}</span><strong>${amount}</strong></li>`).join("")}</ul></section>` : ""}
      <section class="person-detail">
        <div class="person-line"><h3>逐笔核对 · ${rows.length} 笔</h3><span class="person-caption">个人承担</span></div>
        ${rows.length ? [...days].map(([date, entries]) => `<h4>${showYear ? html(date.slice(0, 4)) + "年" : ""}${html(readableDate(date))}</h4>
          <ul>${entries.join("")}</ul>`).join("") : '<p class="hint">这位同行人还没有垫付或分摊记录。</p>'}
      </section>`;
    sheet.querySelector(".person-status").textContent = "只复制文字，不含照片";
    sheet.querySelector(".person-fallback").hidden = true;
    sheet.querySelector("textarea").value = "";
  }

  async function copy(data) {
    const text = copyText(data);
    const status = sheet.querySelector(".person-status");
    try {
      await navigator.clipboard.writeText(text);
      if (active === data) {
        sheet.querySelector(".person-fallback").hidden = true;
        status.textContent = "已复制，可粘贴到微信";
      }
    } catch {
      if (active !== data || !sheet.open) return;
      const field = sheet.querySelector("textarea");
      sheet.querySelector(".person-fallback").hidden = false;
      field.value = text;
      field.focus();
      field.select();
      field.setSelectionRange(0, text.length);
      sheet.scrollTop = sheet.scrollHeight;
      status.textContent = "长按上方文字即可复制";
    }
  }

  function createSheet() {
    sheet = document.createElement("dialog");
    sheet.id = "person-sheet";
    sheet.className = "sheet person-sheet";
    sheet.setAttribute("aria-labelledby", "person-heading");
    sheet.innerHTML = `<header class="sheet-head"><h2 id="person-heading">${receiptIcon}个人对账单</h2>
      <button type="button" class="button icon-button quiet" data-close aria-label="关闭个人对账单" autofocus>×</button></header>
      <div class="person-body"></div>
      <label class="field person-fallback" hidden>账单文字<textarea readonly rows="5"></textarea></label>
      <div class="sheet-actions"><p class="person-status" role="status"></p>
        <button type="button" class="button primary person-copy">复制个人账单</button></div>`;
    document.body.append(sheet);
    sheet.querySelector(".person-copy").addEventListener("click", () => void copy(active));
    sheet.addEventListener("click", (event) => {
      const target = event.target.closest(".person-photo");
      if (!target) return;
      const {row, photo} = target.dataset;
      const image = active.rows[row]?.expense.receiptImages?.[photo];
      if (!globalThis.TravelReceipts.normalize(image)) {
        sheet.querySelector(".person-status").textContent = "这张凭证暂时无法打开";
        return;
      }
      globalThis.TravelReceiptEditor.openPhoto(image, `凭证照片 ${Number(photo) + 1}`);
    });
    sheet.addEventListener("close", () => {
      if (sheet.open) return;
      active = null;
      sheet.querySelector(".person-body").replaceChildren();
      sheet.querySelector("textarea").value = "";
    });
  }

  function open(trip, memberId, ctx) {
    const data = statement(trip, memberId, ctx);
    if (!data) return;
    if (!sheet) createSheet();
    active = data;
    render(active);
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
  }

  function refresh(trip) {
    if (!sheet?.open) return;
    const latest = trip?.id === active.tripId && statement(trip, active.id, active.ctx);
    if (!latest) {
      const viewer = document.getElementById("receipt-viewer");
      if (viewer?.open) viewer.close();
      sheet.close();
      return;
    }
    const top = sheet.scrollTop;
    active = latest;
    render(active);
    sheet.scrollTop = top;
  }

  globalThis.TripPerson = Object.freeze({open, refresh});
})();
