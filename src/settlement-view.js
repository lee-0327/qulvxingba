(() => {
  "use strict";

  const modes = [["personal", "按个人"], ["combined", "合并结算"]];
  const arrowIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15m-5-5 5 5-5 5"/></svg>';

  function avatar(name, escapeHtml) {
    const letter = [...name.trim()][0] || "？";
    return `<span class="settlement-avatar" aria-hidden="true" data-initial="${escapeHtml(letter)}"></span>`;
  }

  function expenseDetails(trip, names) {
    const detail = new Map([...names.keys()].map((id) => [id, []]));
    const records = [...trip.expenses].sort((a, b) => b.date.localeCompare(a.date));
    for (const expense of records) {
      const {amountCents, payerId, participantIds} = expense;
      if (!names.has(payerId) || !participantIds?.length || participantIds.some((id) => !names.has(id))) continue;
      const shares = globalThis.TripLedger.splitEven(amountCents, participantIds);
      const members = Object.keys(shares);
      if (!members.length) continue;
      for (const id of new Set([payerId, ...members])) {
        detail.get(id).push({expense, paid: id === payerId ? amountCents : null,
          share: Object.hasOwn(shares, id) ? shares[id] : null});
      }
    }
    return detail;
  }

  function transferList(transfers, names, {escapeHtml, money}) {
    return `<ul class="settlement-list settlement-transfers">${transfers.map(({fromId, toId, amountCents}) => {
      const from = names.get(fromId);
      const to = names.get(toId);
      return `<li class="transfer-row">
        <span class="settlement-party settlement-sender">${avatar(from, escapeHtml)}<strong>${escapeHtml(from)}</strong></span>
        <span class="settlement-direction"><span class="visually-hidden">转给</span>${arrowIcon}</span>
        <span class="settlement-party settlement-receiver">${avatar(to, escapeHtml)}<strong>${escapeHtml(to)}</strong></span>
        <strong class="settlement-transfer-amount">${money(amountCents)}</strong>
      </li>`;
    }).join("")}</ul>`;
  }

  function personalTransfers(transfers, member, names, {escapeHtml, money}) {
    const rows = transfers.filter(({fromId, toId}) => fromId === member.id || toId === member.id);
    if (!rows.length) return '<p class="hint">无需转账。</p>';
    return `<ul class="settlement-person-transfers">${rows.map(({fromId, toId, amountCents}) => {
      const sends = fromId === member.id;
      const other = names.get(sends ? toId : fromId);
      return `<li><span>${sends ? "建议转给" : "建议向"} <strong>${escapeHtml(other)}</strong>${sends ? "" : " 收款"}</span>
        <strong>${money(amountCents)}</strong></li>`;
    }).join("")}</ul>`;
  }

  function personalExpenses(rows, names, {escapeHtml, money, readableDate}) {
    if (!rows.length) return '<p class="hint">还没有这位同行人的支出明细。</p>';
    return `<ul class="settlement-person-expenses">${rows.map(({expense, paid, share}) => {
      const payer = names.get(expense.payerId);
      return `<li>
        <div><strong>${escapeHtml(expense.title)}</strong><p class="hint">${escapeHtml(readableDate(expense.date))} · ${escapeHtml(payer)}垫付</p></div>
        <dl>${paid === null ? "" : `<div><dt>已付</dt><dd>${money(paid)}</dd></div>`}
          ${share === null ? "" : `<div><dt>应摊</dt><dd>${money(share)}</dd></div>`}</dl>
      </li>`;
    }).join("")}</ul>`;
  }

  function memberCards(summary, details, names, ctx, mode) {
    const {escapeHtml, money} = ctx;
    return `<div class="settlement-members">${summary.balances.map((member, index) => {
      const {id, name, paidCents, shareCents, netCents} = member;
      const shared = summary.sharedShares.get(id) ?? 0;
      const rows = details.get(id);
      const netClass = netCents > 0 ? "receive" : netCents < 0 ? "send" : "balanced";
      const balance = netCents ? `${netCents > 0 ? "应收" : "应付"} ${money(Math.abs(netCents))}` : "已平衡";
      return `<article class="settlement-member" data-balance="${netClass}">
        <div class="settlement-member-top">
          ${avatar(name, escapeHtml)}
          <div class="settlement-member-title"><h4>${escapeHtml(name)}</h4></div>
          <dl class="settlement-member-cost"><dt>实际花费</dt><dd class="settlement-member-spend">${money(shareCents)}</dd></dl>
        </div>
        <div class="settlement-member-meta">
          <span class="settlement-member-paid">已垫付 ${money(paidCents)}</span>
          <span class="settlement-net">${balance}</span>
        </div>
        <details class="settlement-person"${mode === "personal" && index === 0 ? " open" : ""}>
          <summary>个人明细 <span>${rows.length} 笔</span></summary>
          <div class="settlement-person-body">
            <dl class="settlement-person-breakdown">
              <div data-spend-kind="shared"><dt>共同分摊</dt><dd>${money(shared)}</dd></div>
              <div data-spend-kind="solo"><dt>单独承担</dt><dd>${money(shareCents - shared)}</dd></div>
            </dl>
            <h5>建议转账</h5>${personalTransfers(summary.transfers, member, names, ctx)}
            <h5>逐笔明细</h5>${personalExpenses(rows, names, ctx)}
          </div>
        </details>
      </article>`;
    }).join("")}</div>`;
  }

  function splitExpense({expense, shares}, names, {escapeHtml, money, readableDate}) {
    const date = escapeHtml(expense.date);
    return `<li class="settlement-split-expense">
      <div class="settlement-split-expense-head">
        <div><strong>${escapeHtml(expense.title)}</strong>
          <p class="hint"><time datetime="${date}">${escapeHtml(readableDate(expense.date))}</time> · ${escapeHtml(names.get(expense.payerId))}垫付</p></div>
        <strong class="settlement-split-expense-amount">${money(expense.amountCents)}</strong>
      </div>
      <dl class="settlement-split-shares" aria-label="每人应摊">
        ${Object.entries(shares).map(([id, cents]) => `<div><dt>${escapeHtml(names.get(id))}</dt><dd>${money(cents)}</dd></div>`).join("")}
      </dl>
    </li>`;
  }

  function splitGroups(groups, names, ctx) {
    if (!groups?.length) return "";
    return `<section class="settlement-block settlement-split-groups" aria-labelledby="settlement-split-title">
      <div class="settlement-title-row"><h3 id="settlement-split-title">按分摊人数</h3></div>
      <div class="settlement-split-list">${groups.map(({count, totalCents, items}) => `<details class="settlement-split-group" data-split-count="${count}">
        <summary>
          <span class="settlement-split-label"><strong>${ctx.escapeHtml(globalThis.TripLedger.splitGroupLabel(count))}</strong><small>${items.length} 笔</small></span>
          <strong class="settlement-split-total">${ctx.money(totalCents)}</strong>
        </summary>
        ${items.length ? `<ul class="settlement-split-items">${items.map((item) => splitExpense(item, names, ctx)).join("")}</ul>`
          : '<p class="hint settlement-split-empty">此组暂无支出。</p>'}
      </details>`).join("")}</div>
    </section>`;
  }

  function render(trip, summary, ctx, mode = "combined") {
    const {escapeHtml, money} = ctx;
    const selected = mode === "personal" ? "personal" : "combined";
    const names = new Map(trip.members.map(({id, name}) => [id, name]));
    const details = expenseDetails(trip, names);
    const transferSection = selected === "combined" ? `<section class="settlement-block" aria-labelledby="settlement-transfers-title">
      <div class="settlement-title-row"><h3 id="settlement-transfers-title">建议转账</h3>${summary.transfers.length ? `<span>${summary.transfers.length} 笔</span>` : ""}</div>
      ${summary.transfers.length ? transferList(summary.transfers, names, ctx)
        : `<p class="settlement-clear">${trip.expenses.length ? "大家的垫付和分摊已平衡。" : "记下第一笔支出后，这里会显示结算结果。"}</p>`}
    </section>` : "";
    return `<div class="settlement-top">
      <div class="settlement-trip"><h3>${escapeHtml(trip.name)}</h3><p>${trip.members.length} 人 · ${trip.expenses.length} 笔支出</p></div>
      <div class="settlement-modes" role="group" aria-label="结算查看方式" aria-describedby="settlement-mode-guide">
        ${modes.map(([name, label]) => `<button type="button" class="button quiet" data-action="settlement-mode" data-mode="${name}" aria-pressed="${name === selected}">${label}</button>`).join("")}
      </div>
      <dl class="settlement-mode-guide" id="settlement-mode-guide">
        <div><dt>按个人</dt><dd>查看每个人的实际花费、垫付和逐笔明细。</dd></div>
        <div><dt>合并结算</dt><dd>把已垫付和应摊的金额相抵，列出谁转给谁。</dd></div>
      </dl>
      <dl class="settlement-totals"><div><dt>总支出</dt><dd>${money(summary.totalCents)}</dd></div>
        <div><dt>共同分担</dt><dd>${money(summary.sharedCents)}</dd></div></dl>
    </div>
    <section class="settlement-block" aria-labelledby="settlement-members-title">
      <div class="settlement-title-row"><h3 id="settlement-members-title">每人花了多少</h3></div>
      <p class="hint settlement-spend-note">实际花费包含共同分摊和单独承担。</p>
      ${memberCards(summary, details, names, ctx, selected)}
    </section>
    ${splitGroups(summary.splitGroups, names, ctx)}
    ${transferSection}
    <div class="settlement-bottom"><button type="button" class="button quiet" data-view="spending">查看消费统计</button></div>
    <div class="copy-fallback" id="copy-fallback" hidden>
      <label class="field">结算文本<textarea id="copy-text" rows="5" readonly></textarea></label>
      <p class="hint">长按已选中的文字即可复制。</p>
    </div>`;
  }

  globalThis.TravelSettlementView = Object.freeze({render});
})();
