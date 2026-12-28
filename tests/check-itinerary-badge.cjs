"use strict";

const assert = require("node:assert/strict");
require("../src/ledger.js");
require("../src/categories.js");
require("../src/field/itinerary-badge.js");

const badge = globalThis.TripItineraryBadge;
assert.ok(badge, "TripItineraryBadge should be registered on globalThis");

const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

// 1. Offline keyword -> category classifier
assert.equal(badge.classifyCategory("午饭拉面", "其他"), "餐饮");
assert.equal(badge.classifyCategory("大理站打车", "其他"), "交通");
assert.equal(badge.classifyCategory("入住客栈押金", "其他"), "住宿");
assert.equal(badge.classifyCategory("玉龙雪山索道门票", "游玩"), "门票");
assert.equal(badge.classifyCategory("古镇伴手礼", "其他"), "购物");
assert.equal(badge.classifyCategory("买雨伞和创可贴", "其他"), "日用");
assert.equal(badge.classifyCategory("未知项目", "用餐"), "餐饮");
assert.equal(badge.classifyCategory("未知项目", "其他"), "其他");

// 2. Offline sticky-note draft parsing (text + bare amount fallback on stop)
assert.deepEqual(badge.parseStickyDraft("午饭拉面 55", null), {
  title: "午饭拉面",
  amountCents: 5500,
  category: "餐饮"
});
assert.deepEqual(badge.parseStickyDraft("¥120.5 打车去古城", null), {
  title: "打车去古城",
  amountCents: 12050,
  category: "交通"
});
assert.deepEqual(badge.parseStickyDraft("48.5", { id: "p1", title: "古城米线铺", kind: "用餐" }), {
  title: "古城米线铺",
  amountCents: 4850,
  category: "餐饮"
});
assert.equal(badge.parseStickyDraft("48.5", null), null);
assert.equal(badge.parseStickyDraft("明天去古城", null), null);

// 3. Memory-grouped expense map & stub summary
const trip = {
  id: "t1",
  members: [{ id: "a", name: "你" }, { id: "b", name: "小李" }, { id: "c", name: "小陈" }],
  expenses: [
    { id: "e1", title: "砂锅米线", amountCents: 6000, payerId: "a", participantIds: ["a", "b", "c"], itineraryId: "plan-1" },
    { id: "e2", title: "烤乳扇", amountCents: 3000, payerId: "b", participantIds: ["a", "b", "c"], itineraryId: "plan-1" },
    { id: "e3", title: "冰粉", amountCents: 2000, payerId: "a", participantIds: ["a", "b", "c"], itineraryId: "plan-1" },
    { id: "e4", title: "鲜花饼", amountCents: 4000, payerId: "c", participantIds: ["a", "b", "c"], itineraryId: "plan-1" },
    { id: "e5", title: "未关联行程的机票", amountCents: 120000, payerId: "a", participantIds: ["a", "b", "c"] },
    { id: "e6", title: "公共房费", amountCents: 50000, payerId: "a", participantIds: ["a", "b", "c"], itineraryId: "plan-1", scope: "common" }
  ]
};
const map = badge.buildExpenseMap(trip);
assert.equal(map.size, 1);
assert.equal(map.get("plan-1").length, 4);

const summary = badge.summarizeStub(map.get("plan-1"));
assert.equal(summary.totalCents, 15000);
assert.equal(summary.aaLabel, "4笔·3人AA");

// 4. Serrated receipt badge + 3-row preview limit + expand-more toggle + XSS escaping
const html = badge.renderLinkedCosts(
  map.get("plan-1"),
  trip,
  { id: "plan-1", title: '米线铺<script>alert(1)</script>' },
  esc
);
assert.ok(html.includes('class="plan-costs receipt-stub"'));
assert.ok(html.includes('class="receipt-badge"'));
assert.ok(html.includes("150.00"));
assert.ok(html.includes("4笔·3人AA"));
assert.ok(html.includes('data-action="receipt-stub-more"'));
assert.ok(html.includes("展开其余 1 笔"));
assert.ok(html.includes('data-action="sticky-note-open"'));
assert.ok(!html.includes("<script>"), "Must escape HTML in itinerary titles");

// Check that 4th row starts hidden while first 3 rows are visible
const hiddenRows = html.match(/class="plan-cost-row receipt-stub-row"[^>]*hidden/g) || [];
assert.equal(hiddenRows.length, 1);

// 5. Restaurant sticker
const sticker = badge.renderRestaurantSticker({ restaurantId: "r1" }, { id: "r1", name: "米线铺" }, esc);
assert.ok(sticker.includes("plan-food-sticker"));
assert.equal(badge.renderRestaurantSticker({}, null, esc), "");

console.log("PASS itinerary-badge: classifier, sticky parser, serrated receipt stub, 3-item preview cap and escaping.");
