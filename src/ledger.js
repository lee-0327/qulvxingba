(() => {
  'use strict';

  const MAX_EXPENSE_CENTS = 99_999_999_999;
  const AMOUNT = /^(?:\+\s*)?(?:(?:¥|人民币|RMB|CNY)\s*)?(\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d{1,2}))?(?:\s*(?:元|块钱?|人民币|RMB|CNY))?$/i;
  const QUICK_AMOUNT = /(?:[+-]\s*)?(?:(?:¥|人民币|RMB|CNY)\s*)?\d+(?:[.,]\d+)*(?:\s*(?:元|块钱?|人民币|RMB|CNY))?/gi;
  const COUNT_UNIT = /^(?:人|位|张|个|份|杯|瓶|斤|件|套|趟|次|公里|分钟|小时|号|年|月|日|天|晚(?!饭|餐)|间|折)/;

  function isExpenseAmount(cents) {
    return Number.isSafeInteger(cents) && cents > 0 && cents <= MAX_EXPENSE_CENTS;
  }

  function parseAmount(input) {
    if (typeof input !== 'string' && typeof input !== 'number') return null;
    const match = String(input).normalize('NFKC').trim().match(AMOUNT);
    if (!match) return null;

    const units = Number(match[1].replaceAll(',', ''));
    const fraction = Number((match[2] || '').padEnd(2, '0'));
    const cents = units * 100 + fraction;
    return isExpenseAmount(cents) ? cents : null;
  }

  function parseQuickEntry(input) {
    if (typeof input !== 'string') return null;
    const text = input.normalize('NFKC').trim();
    const candidates = [...text.matchAll(QUICK_AMOUNT)].filter((match) => {
      const end = match.index + match[0].length;
      const before = text.slice(0, match.index).slice(-1);
      const after = text.slice(end);
      return !/[A-Za-z\d.]/.test(before)
        && !/^[A-Za-z\d.%]/.test(after)
        && !COUNT_UNIT.test(after.trimStart());
    });
    if (candidates.length !== 1) return null;

    const [match] = candidates;
    const amountCents = parseAmount(match[0]);
    if (amountCents === null) return null;

    const title = [text.slice(0, match.index), text.slice(match.index + match[0].length)]
      .map((part) => part.replace(/^[\s,、:;。=]+|[\s,、:;。=]+$/g, ''))
      .filter(Boolean)
      .join(' ');
    if (!title || title.length > 70 || /人均|每人|每位|每晚|每份|退款|退了|退回|预计|预算|转账|收入|报销|还款|[×*÷]|(?:USD|EUR|JPY|HKD|美元|美金|港币|日元|欧元|泰铢|[$€£])|\d+\s*(?:元|块)\s*[/／]/i.test(text)) return null;
    return { title, amountCents, category: globalThis.TravelCategories?.classify(title) || "其他" };
  }

  function splitEven(amountCents, participantIds) {
    if (!isExpenseAmount(amountCents)) return {};
    const ids = [...new Set(participantIds)].sort();
    if (ids.length === 0) return {};

    const base = Math.floor(amountCents / ids.length);
    const remainder = amountCents % ids.length;
    return Object.fromEntries(ids.map((id, index) => [id, base + (index < remainder ? 1 : 0)]));
  }

  function suggestTransfers(balances) {
    const owes = balances.filter(({ netCents }) => netCents < 0)
      .map(({ id, netCents }) => ({ id, remainingCents: -netCents }));
    const receives = balances.filter(({ netCents }) => netCents > 0)
      .map(({ id, netCents }) => ({ id, remainingCents: netCents }));

    const transfers = [];
    let owingIndex = 0;
    let receivingIndex = 0;
    while (owingIndex < owes.length && receivingIndex < receives.length) {
      const owing = owes[owingIndex];
      const receiving = receives[receivingIndex];
      const amountCents = Math.min(owing.remainingCents, receiving.remainingCents);
      transfers.push({ fromId: owing.id, toId: receiving.id, amountCents });
      owing.remainingCents -= amountCents;
      receiving.remainingCents -= amountCents;
      if (owing.remainingCents === 0) owingIndex += 1;
      if (receiving.remainingCents === 0) receivingIndex += 1;
    }
    return transfers;
  }

  function splitGroupLabel(count) {
    return count === 1 ? '1 人单独承担' : `${count} 人分摊`;
  }

  function emptySplitGroup(count) {
    return { count, totalCents: 0, items: [] };
  }

  function validId(value) {
    return typeof value === 'string' && value.length <= 256 && value.trim().length > 0
      && !/[\u0000-\u001f\u007f]/.test(value);
  }

  function validPaymentDate(value) {
    if (typeof value !== 'string' || !/^(?!0000-)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const day = new Date(value + 'T00:00:00Z');
    return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
  }

  // A completed transfer survives later edits to the trip, even deletion of the last expense.
  // It never enters the expense, budget, category or individual consumption totals.
  function applyPayments(payments, members) {
    if (payments === undefined) return;
    if (!Array.isArray(payments)) throw new TypeError('已转账记录格式无效。');
    const seen = new Set();
    let transferred = 0;
    for (const payment of payments) {
      const {id, fromId, toId, amountCents, date} = payment ?? {};
      if (!validId(id) || seen.has(id)) throw new TypeError('转账记录编号无效或重复。');
      seen.add(id);
      const from = members.get(fromId);
      const to = members.get(toId);
      if (!validId(fromId) || !validId(toId) || !from || !to || from === to) {
        throw new TypeError('转出人和收款人必须是两位不同的同行人。');
      }
      if (!validPaymentDate(date)) throw new TypeError('转账日期无效。');
      if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new RangeError('转账金额无效。');
      // A transfer may settle several expenses and exceed the single-expense limit.
      transferred += amountCents;
      if (!Number.isSafeInteger(transferred)) throw new RangeError('转账总金额超出计算上限。');
      from.sentCents += amountCents;
      to.receivedCents += amountCents;
    }
  }

  function summarize(trip) {
    if (trip.budgetCents !== undefined && (!Number.isSafeInteger(trip.budgetCents) || trip.budgetCents <= 0)) {
      throw new RangeError('旅行预算金额无效。');
    }
    const members = new Map(trip.members.map(({ id, name }) => [id, {
      id, name, paidCents: 0, shareCents: 0, sentCents: 0, receivedCents: 0, netCents: 0,
    }]));
    if (trip.payments?.length && members.size !== trip.members.length) throw new TypeError('转账涉及的同行人编号重复。');
    const categoryTotals = new Map();
    const dailyTotals = new Map();
    const sharedShares = new Map();
    const groupsByCount = new Map();
    for (let count = 1; count <= Math.min(3, trip.members.length); count += 1) {
      groupsByCount.set(count, emptySplitGroup(count));
    }
    let totalCents = 0;
    let sharedCents = 0;
    let commonCents = 0;

    for (const expense of trip.expenses) {
      const { amountCents, payerId, participantIds, category, date } = expense;
      const payer = members.get(payerId);
      if (!payer || !isExpenseAmount(amountCents) || !participantIds?.length
        || participantIds.some((id) => !members.has(id))) continue;

      const participants = [...new Set(participantIds)];
      const shares = splitEven(amountCents, participants);
      // Every individual sum is bounded by the trip total.
      if (!Number.isSafeInteger(totalCents + amountCents)) throw new RangeError('旅行总金额超出计算上限');
      totalCents += amountCents;
      if (expense.scope === "common") commonCents += amountCents;
      const count = participants.length;
      if (!groupsByCount.has(count)) groupsByCount.set(count, emptySplitGroup(count));
      const group = groupsByCount.get(count);
      group.totalCents += amountCents;
      group.items.push({ expense, shares });
      const label = category || "其他";
      categoryTotals.set(label, (categoryTotals.get(label) || 0) + amountCents);
      if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
        dailyTotals.set(date, (dailyTotals.get(date) || 0) + amountCents);
      }
      if (participants.length > 1) {
        sharedCents += amountCents;
        for (const id of participants) sharedShares.set(id, (sharedShares.get(id) || 0) + shares[id]);
      }
      payer.paidCents += amountCents;

      for (const id of participants) members.get(id).shareCents += shares[id];
    }

    applyPayments(trip.payments, members);
    const balances = [...members.values()];
    for (const balance of balances) {
      const {paidCents, shareCents, sentCents, receivedCents} = balance;
      balance.netCents = (paidCents - shareCents) + (sentCents - receivedCents);
      if (!Number.isSafeInteger(balance.netCents)) throw new RangeError('待结算金额超出计算上限。');
    }
    const splitGroups = [...groupsByCount.values()].sort((a, b) => b.count - a.count);
    return { totalCents, commonCents, sharedCents, sharedShares, balances, transfers: suggestTransfers(balances), categoryTotals, dailyTotals, splitGroups };
  }

  globalThis.TripLedger = Object.freeze({ parseAmount, parseQuickEntry, splitEven, splitGroupLabel, summarize });
})();
