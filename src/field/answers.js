(() => {
  "use strict";

  const compact = text => text.normalize("NFKC").replace(/\s/g, "");
  const digits = {一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10};
  const clarify = {message: "没看清要查哪一部分。可以问「每个人花了多少」或「今天餐饮花了多少」。"};

  // Use local calendar labels supplied by the app. UTC arithmetic only moves between those labels.
  function period(token, today, trip) {
    if (!token || /^(这趟旅行|这次旅行|本次旅行|全程|这趟|这次)$/.test(token)) {
      return {label: "这趟旅行", all: true, includes: () => true};
    }
    const day = value => Date.parse(value + "T00:00:00Z");
    const iso = time => new Date(time).toISOString().slice(0, 10);
    const shift = (date, offset) => iso(day(date) + offset * 86400000);
    let date;
    if (/^(今天|昨天|前天)$/.test(token)) {
      date = shift(today(), -["今天", "昨天", "前天"].indexOf(token));
    } else if (token.endsWith("月")) {
      const first = today().slice(0, 7) + "-01";
      const month = shift(first, token.startsWith("上") ? -1 : 0).slice(0, 7);
      return {label: token, includes: value => value.startsWith(month)};
    } else if (token.endsWith("周")) {
      const now = today();
      const start = shift(now, -((new Date(day(now)).getUTCDay() + 6) % 7) - (token === "上周" ? 7 : 0));
      const end = shift(start, 6);
      return {label: token, includes: value => value >= start && value <= end};
    } else if (token.startsWith("第")) {
      const n = token.slice(1, -1);
      const count = digits[n] || Number(n);
      if (!trip.startDate || !count) return;
      date = shift(trip.startDate, count - 1);
      if (trip.endDate && date > trip.endDate) return;
    } else {
      const [year, month, dayOfMonth] = token.split(/年|月|[-/]/);
      date = [year, month.padStart(2, "0"), dayOfMonth.replace(/[日号]$/, "").padStart(2, "0")].join("-");
      if (!Number.isFinite(day(date)) || iso(day(date)) !== date) return;
    }
    const label = /^(今天|昨天|前天|第)/.test(token) ? token + "（" + date.slice(5).replace("-", "/") + "）" : date;
    return {label, includes: value => value === date};
  }

  // Consume the whole question. An unrecognised name or date must never silently become a trip total.
  function parse(trip, text, today) {
    let q = compact(text).replace(/[?。!]+$/, "").replace(/[呢呀啊吗]$/, "").replace(/多少块钱?$/, "多少钱")
      .replace(/^(?:请问|我想知道|(?:请)?(?:帮我)?(?:查一下|看一下|查查|看看))[,，]?/, "");
    if (!q || /添加|新增|记一下|记一笔|帮我记|入账|补记|改成|改为|删除|撤销|预算|预计|推荐|行程|明天|怎么去|需要花|要花|大概|\d+(?:\.\d+)?(?:元|块)|[¥￥]/.test(q)) return;
    const isQuery = /多少|谁|几人|人数|几笔|明细|概览|汇总|统计|分布|怎么[分算结]|花在哪/.test(q);
    if (!isQuery || !/花[了费销在]|开销|开支|支出|花多少|消费|账单|分[摊担]|平摊|均摊|承担|单独出|垫|结算|转[给账出了]|收款|还[要需]|应[付收]|AA/i.test(q)) return;

    let member, date, category;
    const members = trip.members.map(item => ({item, key: compact(item.name)}))
      .filter(({key}) => key && q.includes(key)).sort((a, b) => b.key.length - a.key.length);
    while (q) {
      const token = q.match(/^(这趟旅行|这次旅行|本次旅行|全程|这趟|这次|今天|昨天|前天|[这本上]个?月|[这本上]周|第(?:\d{1,3}|[一二两三四五六七八九十])天|\d{4}年\d{1,2}月\d{1,2}[日号]|\d{4}-\d{1,2}-\d{1,2}|\d{4}\/\d{1,2}\/\d{1,2})/)?.[0];
      const type = globalThis.TravelCategories?.expenseNames.find(name => q.startsWith(name));
      const match = members.find(({key}) => q.startsWith(key) && !(key === "我" && q.startsWith("我们")));
      if (match && (match.key === token || match.key === type)) return clarify;
      const prefix = token || type || match?.key;
      if (!prefix) break;
      if (token && !date) date = token;
      else if (type && !category) category = type;
      else if (match && !member && members.filter(({key}) => key === match.key).length === 1) member = match.item;
      else return clarify;
      q = q.slice(prefix.length).replace(/^的/, "");
    }
    const scope = period(date, today, trip);
    if (!scope) return clarify;
    if (/^我(?!们)/.test(q) && !member) return {message: "我还不知道你是哪位同行人。请用账本里的名字询问，例如「" + trip.members[0].name + "花了多少」。"};
    q = q.replace(/^(?:大家|我们|全团|全员)的?/, "").replace(/^(?:一共|总共|总计|合计|累计)/, "");
    const each = q.match(/^(?:每个?人|各自|每位成员|每个成员)(?:都|各自|分别|各|的)?/)?.[0];
    if (each) q = q.slice(each.length).replace(/^(?:一共|总共|总计|合计|累计)/, "");
    if (member && each) return clarify;

    let kind, count;
    const group = q.match(/^(\d{1,3}|[一二两三四五六七八九十])个?人(?:共同|一起)?(?:分摊|分担|均摊|平摊|单独承担|单独出|承担|AA)(?:的|了)?(?:支出|账单|总额|金额)?(?:合计|总共|一共)?(?:有|是)?多少(?:元|钱)?$/i);
    if (group) {
      count = digits[group[1]] || Number(group[1]);
      if (!count || member || each) return clarify;
      kind = "group";
    } else if (/^(?:谁(?:还)?(?:需要|需|要|该|应)?转给谁(?:多少钱?)?|谁给谁转账|(?:还有)?谁还?没转账|怎么结算|(?:AA|结算)怎么[算分]|转账(?:明细|汇总))$/i.test(q)) {
      kind = "transfer";
    } else if (member && /^(?:还要|还需|需要|应|要|该)?转给谁(?:多少钱?)?$/.test(q)) {
      kind = "send";
    } else if (/^(?:按)?分摊人数(?:的)?(?:明细|统计|汇总)$/.test(q) && !member) {
      kind = "groups";
    } else if ((q === "分摊人数" || /^(?:参与)?分摊(?:的)?(?:人数|人)?(?:有|是)?(?:几人|多少人?)$/.test(q)) && !member && /人/.test(q)) {
      kind = "people";
    } else if (/^(?:垫付|垫|已垫付)(?:了|过|金额|总额)?(?:是|有)?多少(?:元|钱)?$/.test(q)) {
      kind = "paid";
    } else if (/^(?:还要|还需|还需要|还应|应)(?:付|收|补|转|给)(?:款)?多少(?:元|钱)?$/.test(q)) {
      kind = "net";
    } else if (/^(?:(?:已经|已)(?:转出|转账|转)了?|(?:转出|转账|转)了)多少(?:元|钱)?$/.test(q)) {
      kind = "sent";
    } else if (/^(?:(?:已经|已)收款了?|收款了)多少(?:元|钱)?$/.test(q)) {
      kind = "received";
    } else if (/^(?:共同|多人)?(?:分担|分摊|均摊|平摊|AA|共同支出|共同花费)(?:了|金额|总额|总数|的)?(?:是|有)?多少(?:元|钱)?$/i.test(q)) {
      kind = "shared";
    } else if (/^(?:单独承担|个人消费|单独花了?)(?:了|金额)?(?:是|有)?多少(?:元|钱)?$/.test(q)) {
      kind = "solo";
    } else if (/^(?:实际|总)?(?:花了?|花费了?|花销|开销|开支|支出了?|消费了?|账单)(?:一共|总计|总额|总共)?(?:是|有)?多少(?:元|钱)?$/.test(q)
      || /^(?:(?:开销|支出|花费|消费|账单)(?:概览|汇总|统计|分布)|钱花在哪[里儿]?)$/.test(q)) {
      kind = "spend";
    } else {
      // Leave new records, open-ended travel planning and unrelated questions to the regular assistant.
      if (/订|帮我|记/.test(q)) return;
      return clarify;
    }
    if (["net", "transfer", "send", "sent", "received"].includes(kind) && (!scope.all || category)) {
      return {message: "转账按全程所有支出一起结算。可以问「谁转给谁」查看完整方案。"};
    }
    return {scope, member, category, each, kind, count};
  }

  function answer(trip, text, {today, money}) {
    if (!trip?.members?.length || !Array.isArray(trip.expenses) || typeof text !== "string" || !text.trim() || text.length > 180) return;
    const query = parse(trip, text, today);
    if (!query || query.message) return query;
    const {scope, category, member, each, kind, count} = query;
    const expenses = trip.expenses.filter(row => scope.includes(row.date) && (!category || category === row.category || category === globalThis.TravelCategories.parent(row.category)));
    const subject = scope.label + (category ? "的" + category : "");
    const payments = scope.all && !category ? trip.payments : undefined;
    if (!expenses.length && !payments?.length) return {message: subject + "还没有支出记录。"};
    const {summarize, splitGroupLabel} = globalThis.TripLedger;
    const {balances, transfers, splitGroups, sharedShares, categoryTotals, totalCents, sharedCents} = summarize({...trip, expenses,payments});
    const names = new Map(trip.members.map(({id, name}) => [id, name]));
    const rows = member ? balances.filter(row => row.id === member.id) : balances;
    const transferRows = transfers.filter(row => !member || row.fromId === member.id || (kind !== "send" && row.toId === member.id))
      .map(row => ({label: names.get(row.fromId) + " 转给 " + names.get(row.toId), value: money(row.amountCents)}));
    const balance = cents => cents ? (cents < 0 ? "应付 " : "应收 ") + money(Math.abs(cents)) : "已平衡";
    const result = (message, highlights) => ({
      message: message + (highlights.length > 12 ? "这里只列前 12 项，完整明细见「记账 → 查看结算」。" : ""),
      ...(scope.all && !category ? {open:member ? {type:"member",id:member.id} : {type:"settle"}} : {}),
      highlights: highlights.slice(0, 12)
    });
    if (kind === "transfer" || kind === "send") {
      const basis = payments?.length ? "已扣除登记的转账，剩余 " : "按全程账单结算，建议转账 ";
      return result(transferRows.length ? basis + transferRows.length + " 笔。" : (member?.name || "大家") + "无需转账。", transferRows);
    }
    if (kind === "net") return result("全程结算金额如下。", rows.map(row => ({label: row.name, value: balance(row.netCents)})));
    if (kind === "groups") return result(subject + "实际支出 " + money(totalCents) + "。", splitGroups.map(group =>
      ({label: splitGroupLabel(group.count) + " · " + group.items.length + " 笔", value: money(group.totalCents)})));
    if (kind === "people") return result(subject + "有 " + sharedShares.size + " 人参与多人分摊。",
      rows.filter(row => sharedShares.has(row.id)).map(row => ({label: row.name, value: money(sharedShares.get(row.id))})));
    if (kind === "group") {
      const group = splitGroups.find(item => item.count === count);
      const label = subject + "，" + splitGroupLabel(count) + "的支出";
      if (!group?.items.length) return {message: subject + "没有 " + splitGroupLabel(count) + "的支出。"};
      const sums = new Map();
      for (const {shares} of group.items) {
        for (const [id, cents] of Object.entries(shares)) sums.set(id, (sums.get(id) || 0) + cents);
      }
      return result(label + "共 " + group.items.length + " 笔，合计 " + money(group.totalCents) + "。",
        rows.filter(row => sums.has(row.id)).map(row => ({label: row.name + " 应摊", value: money(sums.get(row.id))})));
    }
    if (kind === "spend" && member) {
      const [{name, id, paidCents, shareCents, netCents, sentCents, receivedCents}] = rows;
      const shared = sharedShares.get(id) || 0;
      const full = scope.all && !category;
      return result(subject + "，" + name + "实际花了 " + money(shareCents) + "。", [
        {label: "共同分摊", value: money(shared)}, {label: "单独承担", value: money(shareCents - shared)},
        {label: "已垫付", value: money(paidCents)},
        ...(sentCents ? [{label:"已转出",value:money(sentCents)}] : []),
        ...(receivedCents ? [{label:"已收款",value:money(receivedCents)}] : []),
        ...(full ? (transferRows.length
          ? transferRows.map(row => ({...row,tone: netCents < 0 ? "negative" : "positive"}))
          : [{label:"结算",value:"无需转账"}]) : [])
      ]);
    }
    if (kind === "spend" && !each) return result(subject + "实际支出 " + money(totalCents) + "。",
      [...categoryTotals].sort((a, b) => b[1] - a[1]).map(([label, cents]) => ({label, value: money(cents)})));
    const [label, total, amount] = {
      spend: ["实际花费", totalCents, row => row.shareCents],
      shared: ["共同分摊", sharedCents, row => sharedShares.get(row.id) || 0],
      solo: ["单独承担", totalCents - sharedCents, row => row.shareCents - (sharedShares.get(row.id) || 0)],
      sent: ["已转出", balances.reduce((sum, row) => sum + row.sentCents, 0), row => row.sentCents],
      received: ["已收款", balances.reduce((sum, row) => sum + row.receivedCents, 0), row => row.receivedCents],
      paid: ["已垫付", totalCents, row => row.paidCents]
    }[kind];
    if (member) return {message: subject + "，" + member.name + label + " " + money(amount(rows[0])) + "。"};
    return result(subject + label + "共 " + money(total) + "。", rows.map(row => ({label: row.name, value: money(amount(row))})));
  }

  globalThis.TripFieldAnswers = Object.freeze({answer});
})();
