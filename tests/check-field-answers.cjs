"use strict";
const assert = require("node:assert/strict");
require("../src/ledger.js");
require("../src/categories.js");
require("../src/ai-history.js");
require("../src/field/answers.js");

const {answer} = globalThis.TripFieldAnswers;
const money = cents => "¥" + (cents / 100).toLocaleString("zh-CN", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const options = {today: () => "2026-12-14", money};
const members = ["阿宁", "小李", "小陈"].map((name, i) => ({id: "p" + i, name}));
const row = (amountCents, payerId, participants, category, date) => ({
  amountCents, payerId: "p" + payerId, participantIds: participants.map(i => "p" + i), category, date
});
const trip = {
  members, startDate: "2026-12-13", endDate: "2026-12-14",
  expenses: [
    row(90000, 1, [0, 1, 2], "住宿", "2026-12-13"),
    row(12000, 0, [0, 1], "交通", "2026-12-14"),
    row(18000, 2, [2], "购物", "2026-12-14")
  ]
};
const before = JSON.stringify(trip);
globalThis.fetch = () => {throw new Error("Local answers must never fetch");};
const ask = (q, ledger = trip) => {
  const reply = answer(ledger, q, options);
  assert.ok(reply?.message, "No reply to " + q);
  assert.ok(reply.message.length <= 600);
  if (reply.highlights) {
    assert.equal(TravelAIHistory.normalizeHighlights(reply.highlights).length, reply.highlights.length);
  }
  return [reply.message, ...(reply.highlights || []).map(x => x.label + " " + x.value)].join(" ");
};
assert.match(ask("小陈花了多少？"), /小陈实际花了 ¥480\.00。 共同分摊 ¥300\.00 单独承担 ¥180\.00 已垫付 ¥180\.00 小陈 转给 小李 ¥300\.00/);
assert.match(ask("谁转给谁？"), /阿宁 转给 小李 ¥240\.00 小陈 转给 小李 ¥300\.00/);
assert.match(ask("小陈要转给谁？"), /小陈 转给 小李 ¥300\.00/);
assert.match(ask("小李还要转给谁？"), /小李无需转账/);
assert.match(ask("按分摊人数汇总"), /3 人分摊.*¥900\.00.*2 人分摊.*¥120\.00.*1 人单独承担.*¥180\.00/);
assert.match(ask("分摊人数有多少？"), /3 人参与多人分摊/);
assert.match(ask("2 人分摊了多少？"), /2 人分摊.*1 笔.*¥120\.00.*阿宁 应摊 ¥60\.00 小李 应摊 ¥60\.00/);
assert.match(ask("今天花了多少？"), /¥300\.00.*购物 ¥180\.00 交通 ¥120\.00/);
assert.match(ask("这趟旅行一共花了多少"), /^这趟旅行实际支出 ¥1,200\.00。 住宿 ¥900\.00/);
assert.match(ask("每个人都花了多少钱？"), /阿宁 ¥360\.00 小李 ¥360\.00 小陈 ¥480\.00/);
assert.match(ask("每个人垫付了多少？"), /阿宁 ¥120\.00 小李 ¥900\.00 小陈 ¥180\.00/);
assert.match(ask("小李垫付了多少"), /小李已垫付 ¥900\.00/);
assert.match(ask("小李应收多少？"), /小李 应收 ¥540\.00/);
assert.match(ask("小陈共同分摊多少？"), /小陈共同分摊 ¥300\.00/);
assert.match(ask("小陈单独承担了多少？"), /小陈单独承担 ¥180\.00/);
assert.match(ask("两个人分摊的有多少钱？"), /¥120\.00/);
assert.match(ask("1 人单独承担了多少？"), /¥180\.00/);
assert.match(ask("1 人单独出的是多少？"), /¥180\.00/);
assert.match(ask("三人分摊多少"), /¥900\.00/);
assert.match(ask("本周花了多少？"), /¥300\.00/);
assert.match(ask("上周花了多少？"), /¥900\.00/);
assert.match(ask("昨天支出多少？"), /¥900\.00/);
assert.match(ask("第二天花了多少？"), /¥300\.00/);
assert.match(ask("2026年12月13日花了多少？"), /¥900\.00/);
assert.match(ask("这月的开销是多少？"), /¥1,200\.00/);
assert.match(ask("今天的交通花了多少？"), /¥120\.00/);
assert.match(ask("小陈今天购物花了多少？"), /¥180\.00/);
assert.doesNotMatch(ask("今天小陈花了多少"), /应付|转给/);
assert.match(ask("这趟旅行花了多少", {...trip, expenses: []}), /还没有支出记录/);
assert.match(ask("小陈花了多少？", {...trip, expenses: [row(1, 2, [0, 1], "餐饮", "2026-12-14")]}), /实际花了 ¥0\.00。.*阿宁 转给 小陈 ¥0\.01/);
assert.match(ask("两人分摊多少", {...trip, expenses: [row(1, 2, [0, 1], "餐饮", "2026-12-14")]}), /阿宁 应摊 ¥0\.01 小李 应摊 ¥0\.00/);
assert.match(ask("每人花了多少", {...trip, members: Array.from({length: 15}, (_, i) => ({id: "p" + i, name: "成员" + i}))}), /前 12 项/);
assert.match(ask("我们花了多少", {...trip, members: [{id: "p0", name: "我"}, ...members.slice(1)]}), /¥1,200\.00/);
for (const q of ["今天打车 36 元", "请帮我记小陈花了 12 元", "明天要花多少钱", "订酒店需要花多少？", "餐饮 36", "这次账单删除多少钱？"]) {
  assert.equal(answer(trip, q, options), undefined, q);
}
for (const q of ["阿青花了多少", "小陈和小李花了多少", "昨天和今天共花多少", "昨天谁转给谁", "2026-02-30花了多少", "我花了多少"]) {
  assert.doesNotMatch(ask(q), /¥/, q);
}
assert.equal(JSON.stringify(trip), before);
console.log("Local ledger questions passed: names, transfers, groups, scoped totals, dates, cents, private queries and ambiguous requests.");
