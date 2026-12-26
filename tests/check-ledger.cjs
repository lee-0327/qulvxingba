"use strict";

const assert = require("node:assert/strict");
require("../src/ledger.js");
const {parseAmount, splitEven, summarize} = globalThis.TripLedger;

// All amounts below are integer cents. A remainder goes to the lowest member IDs
// regardless of selection order. A duplicate tick must not add another share.
assert.equal(parseAmount("￥1,200.03"), 120003);
for (const invalid of ["1.001", "1,00", "-8", "0", "1e2"]) {
  assert.equal(parseAmount(invalid), null, invalid);
}
assert.deepEqual(splitEven(10001, ["c", "a", "b", "a"]), {a:3334, b:3334, c:3333});
assert.deepEqual(splitEven(1, ["b", "a"]), {a:1, b:0});

const trip = {
  members: ["阿宁", "小李", "小陈"].map((name, i) => ({id: "abc"[i], name})),
  expenses: [
    {amountCents:90000, category:"住宿", date:"2026-12-13", payerId:"b", participantIds:["a","b","c"]},
    {amountCents:12000, category:"交通", date:"2026-12-14", payerId:"a", participantIds:["a","b"]},
    {amountCents:18000, category:"购物", date:"2026-12-14", payerId:"c", participantIds:["c"]}
  ]
};
const initial = structuredClone(trip);
const bill = summarize(trip);
assert.equal(bill.totalCents, 120000);
assert.equal(bill.sharedCents, 102000);
assert.deepEqual(bill.splitGroups.map(g => [g.count, g.items.length, g.totalCents]), [
  [3, 1, 90000], [2, 1, 12000], [1, 1, 18000]
]);
assert.deepEqual(Object.fromEntries(bill.sharedShares), {a:36000, b:36000, c:30000});
assert.deepEqual(bill.balances.map(b => [b.id, b.paidCents, b.shareCents, b.netCents]), [
  ["a", 12000, 36000, -24000], ["b", 90000, 36000, 54000], ["c", 18000, 48000, -30000]
]);

const toB = (fromId, amountCents) => ({fromId, toId:"b", amountCents});
assert.deepEqual(bill.transfers, [toB("a", 24000), toB("c", 30000)]);
const sent = {id:"t1", date:"2026-12-14", ...toB("a", 10000)};
const partial = summarize({...trip, payments:[sent]});
assert.deepEqual(partial.transfers, [toB("a", 14000), toB("c", 30000)]);
assert.deepEqual(partial.balances.map(b => [b.sentCents, b.receivedCents, b.netCents]), [
  [10000, 0, -14000], [0, 10000, 44000], [0, 0, -30000]
]);
const payments = [sent, ...partial.transfers.map((t, i) => ({...t, id:"p"+i, date:sent.date}))];
const settled = summarize({...trip, payments});
assert.deepEqual(settled.transfers, []);
assert.ok(settled.balances.every(b => b.netCents === 0));
for (const state of [partial, settled]) {
  for (const field of ["totalCents", "sharedCents", "dailyTotals", "categoryTotals", "splitGroups"]) {
    assert.deepEqual(state[field], bill[field], field);
  }
}

// Undo recalculates debt from the retained transfers. Editing a past expense
// must not erase money that has already changed hands.
assert.deepEqual(summarize({...trip, payments:payments.slice(0, 1)}), partial);
assert.deepEqual(summarize({...trip, payments:[]}), bill);
assert.deepEqual(summarize({...trip, expenses:[], payments:[sent]}).transfers,
  [{fromId:"b", toId:"a", amountCents:10000}]);
assert.throws(() => summarize({...trip, payments:[sent, sent]}), TypeError);
assert.throws(() => summarize({...trip, payments:[{...sent, amountCents:0}]}), RangeError);
assert.deepEqual(trip, initial);
console.log("PASS ledger: cent rounding, split groups, personal totals, partial transfers, undo and recalculation.");
