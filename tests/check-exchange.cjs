"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {execFileSync} = require("node:child_process");
for (const mod of ["categories","ledger","receipts","backup","exchange"]) require("../src/" + mod + ".js");
const {classify, remember, expenseNames} = TravelCategories;
const {summarize,parseQuickEntry} = TripLedger;
const {plan, shareFiles, equal} = TripExchange;
const {read,encode,normalizeState,format,schemaVersion,shareSchemaVersion} = TravelBackup;
const cache = new Map();
global.localStorage = {getItem:k=>cache.get(k), setItem:(k,v)=>cache.set(k,v)};
const e = {id:"row",date:"2026-12-01",title:"私密房费",amountCents:80001,category:"住宿",place:"天街",
  payerId:"b",participantIds:["a","b"],scope:"common",itineraryId:"stay"};
const book = {id:"trip",name:"张三的假期",members:[{id:"a",name:"张三"},{id:"b",name:"李四"}],
  expenses:[e,{...e,id:"other",date:"2026-12-02",amountCents:101,participantIds:["a"],scope:"node"}],
  payments:[{id:"tx",fromId:"a",toId:"b",amountCents:300,date:e.date}],
  itinerary:[{id:"stay",title:"入住"}],restaurants:[{id:"meal",name:"美味"}],budgetCents:100000};
const state = trip => ({version:1, activeId:trip?.id || null, trips:trip?[trip]:[]});
const archive = data => new Blob([encode({format,schemaVersion,exportedAt:new Date().toISOString(),data})]);
async function test() {
  assert.ok(expenseNames.length >= 20);
  for (const name of expenseNames) assert.equal(classify(name),name);
  assert.deepEqual(parseQuickEntry("打车 ￥３８．５"), {title:"打车",amountCents:3850,category:"交通"});
  assert.equal(parseQuickEntry("2 晚民宿 1,200.09元").amountCents,120009);
  assert.equal(parseQuickEntry("3人晚饭 120").category,"餐饮");
  for (const text of ["3 人午饭 120，我付 80","打车 -3","住宿 2晚","人均 38","咖啡 1.234","咖啡 0","预算 90","退款 23","房费 200 美元","每晚 200","住宿 200元/晚"])
    assert.equal(parseQuickEntry(text),null,text);
  remember("古城小铺","纪念品");
  assert.equal(parseQuickEntry("古城小铺 35").category,"纪念品");
  assert.equal(classify("古城小铺分店"),"其他");
  global.localStorage = {getItem(){throw Error()},setItem(){throw Error()}};
  remember("面馆","日用");
  assert.equal(classify("面馆"),"餐饮");
  const local = state(book), summary = summarize(book);
  assert.equal(summary.totalCents,80102);
  assert.equal(summary.commonCents,80001);
  assert.equal(summary.sharedCents,80001);
  assert.equal(summary.balances.find(b=>b.id==="a").shareCents,40102);
  assert.deepEqual(await read(archive(local)),local);
  const legacy = structuredClone(local);
  delete legacy.trips[0].expenses[0].scope;
  assert.deepEqual(await read(archive(legacy)),legacy);
  for (const props of [{scope:"xxx"},{id:"__proto__"},{amountCents:2.5},{participantIds:["z"]},
    {receiptImages:["data:image/svg+xml,abc"]}]) {
    const bad = state({...book,expenses:[{...e,...props}]});
    await assert.rejects(read(archive(bad)));
  }
  assert.doesNotMatch(encode({title:"<img> & 中文"}), /[<>&]/);
  const incoming = structuredClone(local);
  const source = incoming.trips[0];
  source.expenses[0].amountCents++;
  source.expenses.push({...e,id:"new"});
  source.members.push({id:"c",name:"小何"});
  source.payments.push({...book.payments[0],id:"new-tx",fromId:"c"});
  source.restaurants.push({id:"other",name:"咖啡"});
  const original = structuredClone(local);
  const result = plan(local,incoming);
  assert.deepEqual(local,original);
  assert.equal(result.counts.added,4);
  assert.equal(result.counts.conflicts,1);
  assert.equal(result.next.trips[0].expenses[0].amountCents,80001);
  assert.equal(plan(result.next,incoming).counts.added,0);
  assert.ok(!equal(local,result.next));
  const colliding = structuredClone(incoming);
  colliding.trips[0].members[2].name = "刘七";
  const another = structuredClone(local);
  another.trips[0].members.push({id:"d",name:"刘七"});
  const collision = plan(another,colliding);
  assert.equal(collision.next.trips[0].payments.length,1);
  assert.equal(collision.counts.conflicts,3);
  const huge = {...book,apiKey:"SECRET",coverPhoto:"PRIVATE",expenses:Array.from({length:11000},(_,i)=>({
    ...e,id:"expense-"+i,title:"私密房费",receiptImages:["PRIVATE"]}))};
  const files = shareFiles(huge);
  assert.ok(files.length>1);
  assert.ok(Number.isSafeInteger(shareSchemaVersion) && shareSchemaVersion > schemaVersion);
  let merged = state();
  for (const file of files.reverse()) {
    assert.ok(file.size<=1500000);
    const rawText = await file.text();
    assert.doesNotMatch(rawText,/私密|天街|张三|李四|美味|入住|SECRET|PRIVATE|receiptImages|coverPhoto|budgetCents/);
    const envelope = JSON.parse(rawText);
    assert.equal(envelope.format, format);
    assert.equal(envelope.mode, "share");
    assert.equal(envelope.schemaVersion, shareSchemaVersion);
    assert.notEqual(envelope.schemaVersion, 1);
    const share = await read(file);
    merged = plan(merged,share).next;
    assert.equal(plan(merged,share).counts.added,0);
  }
  const legacyShare = JSON.parse(await files[0].text());
  legacyShare.schemaVersion = schemaVersion;
  await assert.rejects(read(new Blob([encode(legacyShare)])), /分享版本/);
  await assert.rejects(read(new Blob([encode({format,schemaVersion,mode:"future",exportedAt:new Date().toISOString(),data:local})])), /备份类型/);
  const repoRoot = path.resolve(__dirname, "..");
  if (fs.existsSync(path.join(repoRoot, ".git"))) {
    const v29BackupSource = execFileSync("git", ["show", "5919959:src/backup.js"], {cwd: repoRoot, encoding: "utf8"});
    const v29Context = {
      Blob, URL, Error, JSON, Number, String, Array, Set, Date, Math, Object,
      TravelReceipts: globalThis.TravelReceipts, TripLedger: globalThis.TripLedger
    };
    v29Context.globalThis = v29Context;
    vm.runInNewContext(v29BackupSource, v29Context);
    for (const partFile of files) {
      await assert.rejects(v29Context.TravelBackup.read(partFile), /暂不支持这个备份版本/);
    }
  }
  const restored = normalizeState(merged).trips[0];
  assert.equal(restored.expenses.length,huge.expenses.length);
  assert.deepEqual(restored.payments,book.payments);
  assert.deepEqual(summarize(restored).balances.map(b=>b.netCents),summarize(huge).balances.map(b=>b.netCents));
  assert.throws(()=>shareFiles(book,new Map(),100));
  console.log("PASS local categories, scopes, validation, preview & merge, 11000 rows split into bytes",files.map(file=>file.size));
}
test().catch(error=>{console.error(error);process.exitCode=1});
