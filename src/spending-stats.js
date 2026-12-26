(() => {
  "use strict";

  function amounts(totals) {
    return [...totals].filter(([, cents]) => Number.isSafeInteger(cents) && cents > 0);
  }

  function shareLabel(cents, total) {
    const percent = cents / total * 100;
    if (percent < 0.1) return "不足 0.1%";
    return `${Number(percent.toFixed(1))}%`;
  }

  function categoryPanel(total, categories, {escapeHtml, money}) {
    const {tone, mark} = globalThis.TravelCategories;
    let cumulative = 0;
    const slices = categories.map(([label, cents], index) => {
      const start = cumulative / total;
      cumulative += cents;
      const end = index === categories.length - 1 ? 1 : cumulative / total;
      return `<span class="spending-ring-slice" data-tone="${tone(label)}"
        style="--spending-slice-start:${start}turn;--spending-slice-end:${end}turn"></span>`;
    }).join("");
    const topAmount = categories[0]?.[1];
    const tied = topAmount === categories[1]?.[1];
    const highest = categories[0]?.[0];
    const rows = categories.map(([label, cents]) => `<li data-tone="${tone(label)}">
      <span class="spending-category-label"><span class="category-icon" aria-hidden="true">${mark(label)}</span>${escapeHtml(label)}</span>
      <strong class="spending-number">${escapeHtml(money(cents))}</strong>
      <span class="spending-percent">${shareLabel(cents, total)}</span>
    </li>`).join("");

    return `<section class="spending-panel" aria-labelledby="spending-categories">
      <h2 id="spending-categories">分类支出</h2>
      <figure class="spending-ring-chart">
        <div class="spending-ring" aria-hidden="true">${slices}</div>
        <figcaption class="spending-ring-caption">
          <span>总花费</span>
          <strong class="spending-number">${escapeHtml(money(total))}</strong>
          ${highest ? `<span>${tied ? "并列最多" : "花费最多"} · ${escapeHtml(highest)}</span>` : ""}
        </figcaption>
      </figure>
      ${rows ? `<ul class="spending-category-list">${rows}</ul>` : ""}
    </section>`;
  }

  function dailyPanel(days, {escapeHtml, money, readableDate}) {
    const peak = days.reduce((highest, [, cents]) => Math.max(highest, cents), 0);
    const dailyTotal = days.reduce((sum, [, cents]) => sum + cents, 0);
    const average = days.length ? Math.round(dailyTotal / days.length) : 0;
    const spansYears = new Set(days.map(([date]) => date.slice(0, 4))).size > 1;
    const rows = days.map(([date, cents]) => `<li class="spending-day-row"${cents === peak ? ' data-peak="true"' : ""}>
      <span class="spending-day-label">
        <time datetime="${escapeHtml(date)}">${escapeHtml(`${spansYears ? `${date.slice(0, 4)}年` : ""}${readableDate(date)}`)}</time>
        ${cents === peak ? '<span class="spending-peak">最高</span>' : ""}
      </span>
      <strong class="spending-number">${escapeHtml(money(cents))}</strong>
      <span class="spending-day-track" aria-hidden="true">
        <span style="--spending-day-width:${cents / peak * 100}%"></span>
      </span>
    </li>`).join("");

    return `<section class="spending-panel" aria-labelledby="spending-daily">
      <h2 id="spending-daily">每天花了多少</h2>
      ${days.length ? `<p class="spending-daily-summary">有消费的 ${days.length} 天，日均 <strong class="spending-number">${escapeHtml(money(average))}</strong></p>
      <ol class="spending-day-list">${rows}</ol>` : '<p class="hint">这趟旅行的支出没有可用的日期。</p>'}
    </section>`;
  }

  function render(trip, summary, presentation) {
    const {escapeHtml} = presentation;
    const total = summary?.totalCents;
    const hasExpenses = Number.isSafeInteger(total) && total > 0;
    const heading = `<div class="spending-heading">
      <button type="button" class="button quiet spending-back" data-view="ledger"><span aria-hidden="true">‹</span> 返回记账</button>
      <h1 id="spending-title" tabindex="-1">消费统计</h1>
      ${trip?.name ? `<p class="hint">${escapeHtml(trip.name)}</p>` : ""}
    </div>`;
    let body = '<div class="spending-panel empty"><p>记下一笔支出后，就能查看分类占比和每日花费。</p></div>';
    if (hasExpenses) {
      const categories = amounts(summary.categoryTotals).sort(([a, left], [b, right]) => right - left || a.localeCompare(b, "zh-CN"));
      const days = amounts(summary.dailyTotals).sort(([left], [right]) => left.localeCompare(right));
      body = `<div class="spending-panels">
        ${categoryPanel(total, categories, presentation)}
        ${dailyPanel(days, presentation)}
      </div>`;
    }
    return `<section class="spending-stats" aria-labelledby="spending-title">${heading}${body}</section>`;
  }

  globalThis.TravelSpendingStats = Object.freeze({render});
})();
