(() => {
  "use strict";

  const dayMs = 86_400_000;
  const genericTitle = /^(?:(?:餐饮|早餐|午餐|晚餐|午饭|晚饭|住宿|酒店|交通|打车|地铁|门票|购物|其他|旅行|消费|支付|微信|支付宝|账单|退款|费用|凭证)(?:费用|订单|金额|支出|消费|记录|交易|支付|成功|付款|费)?|payment|receipt|purchase|dinner|lunch|breakfast|hotel|transport)$/u;

  function dateIndex(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return null;
    const date = new Date(`${value}T00:00:00Z`);
    const instant = date.getTime();
    return Number.isFinite(instant) && date.toISOString().slice(0, 10) === value ? instant / dayMs : null;
  }

  function compactText(value) {
    return typeof value === "string" ? value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") : "";
  }

  function merchantTitle(value) {
    const title = compactText(value);
    const length = Array.from(title).length;
    return (length >= 4 || /^\p{Script=Han}{3}$/u.test(title)) && /\p{L}/u.test(title) && !genericTitle.test(title)
      ? title : "";
  }

  function details(record) {
    const amount = record?.amountCents;
    return {
      amount: Number.isSafeInteger(amount) && amount > 0 ? amount : null,
      date: dateIndex(record?.date),
      merchant: merchantTitle(record?.title),
      place: compactText(record?.place)
    };
  }

  function compare(evidence, expense) {
    const sameAmount = evidence.amount !== null && evidence.amount === expense.amount;
    const sameDate = evidence.date !== null && evidence.date === expense.date;
    const merchant = Boolean(evidence.merchant && evidence.merchant === expense.merchant);
    const similarTitle = Boolean(evidence.merchant && expense.merchant
      && (evidence.merchant.includes(expense.merchant) || expense.merchant.includes(evidence.merchant)));
    const samePlace = Boolean(evidence.place && evidence.place === expense.place);
    const exact = sameAmount && sameDate;
    const score = Number(sameAmount) * 160 + Number(sameDate) * 100
      + (merchant ? 70 : similarTitle ? 45 : 0) + Number(samePlace) * 15;
    const dateDistance = evidence.date === null || expense.date === null ? Infinity : Math.abs(evidence.date - expense.date);
    const amountDistance = evidence.amount === null || expense.amount === null ? Infinity : Math.abs(evidence.amount - expense.amount);
    return {exact, merchant, score, dateDistance, amountDistance};
  }

  function rank(a, b) {
    return Number(b.exact) - Number(a.exact) || b.score - a.score
      || a.dateDistance - b.dateDistance || a.amountDistance - b.amountDistance;
  }

  function suggest(evidenceList, expenses) {
    if (!Array.isArray(evidenceList) || !evidenceList.length || !Array.isArray(expenses)) {
      return {preferredId: null, candidateIds: []};
    }
    const evidence = evidenceList.map(details);
    const candidates = [];
    for (const expense of expenses) {
      if (typeof expense?.id !== "string" || !expense.id.trim()) continue;
      const known = details(expense);
      let best;
      for (const item of evidence) {
        const match = compare(item, known);
        if (match.score && (!best || rank(match, best) < 0)) best = match;
      }
      if (best) candidates.push({id: expense.id, ...best});
    }
    candidates.sort(rank);
    const exact = evidence.length === 1 ? candidates.filter((candidate) => candidate.exact) : [];
    const merchantMatches = exact.filter((candidate) => candidate.merchant);
    const preferred = exact.length === 1 ? exact[0] : merchantMatches.length === 1 ? merchantMatches[0] : null;
    return {
      preferredId: preferred?.id ?? null,
      candidateIds: [...new Set(candidates.map(({id}) => id))]
    };
  }

  globalThis.TravelReceiptMatch = Object.freeze({suggest});
})();
