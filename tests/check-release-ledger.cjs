"use strict";

// Exercise the GitHub Pages artifact in fresh browser profiles. All HTTP(S) requests
// are intercepted; the input records and images exist only in this isolated test.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spawnSync} = require("node:child_process");
const {chromium, webkit} = require("playwright-core");

const root = path.resolve(__dirname, "..");
const address = "http://127.0.0.1:48216/qulvxingba/";
const key = "qingji-trip-ledger-v1";
const chrome = process.env.TRIP_QA_CHROME || undefined;
const safari = process.env.TRIP_QA_WEBKIT || undefined;
const runWebKit = Boolean(safari) || fs.existsSync(webkit.executablePath());
if (!runWebKit) console.log("WebKit unavailable. Running Chromium only.");
const clean = value => value.replace(/\s+/gu, "").replaceAll("￥","¥");
const compactMoney = async locator => clean(await locator.innerText());
const routeTypes = {html:"text/html; charset=utf-8", js:"text/javascript", json:"application/json",
  webmanifest:"application/manifest+json", png:"image/png", webp:"image/webp"};

async function artifacts() {
  const assets = (await fs.promises.readdir(path.join(root,"assets"))).filter(name => name.endsWith(".webp"));
  const files = ["index.html","release.json","manifest.webmanifest","register-offline.js","sw.js",
    "icon-180.png","icon-192.png","icon-512.png",...assets.map(p=>"assets/"+p)];
  const routes = new Map(await Promise.all(files.map(async name => [name, {
    body:await fs.promises.readFile(path.join(root,name)), contentType:routeTypes[name.split(".").pop()]
  }])));
  const html = routes.get("index.html").body.toString("utf8");
  const release = JSON.parse(routes.get("release.json").body.toString("utf8"));
  assert.ok(html.includes("TripPayments") && html.includes("qingji-trip-ledger-v1"),
    "Build the production candidate before running this check");
  assert.doesNotMatch(html, /<iframe[^>]+可操作的手机预览/);
  return {routes, release};
}

async function seed(page) {
  await page.goto(address+"seed");
  return page.evaluate(key => {
    const receipt = (color, number, mime) => {
      const c = document.createElement("canvas");
      c.width = 320; c.height = 440;
      const ctx = c.getContext("2d");
      ctx.fillStyle = color; ctx.fillRect(0,0,c.width,c.height);
      ctx.fillStyle = "white"; ctx.font = "bold 24px sans-serif";
      ctx.fillText("TEST "+number, 64, 210);
      return c.toDataURL(mime,0.9);
    };
    const members = ["姜莱","小北","安安"].map((name,i)=>({id:"xyz"[i],name}));
    const spend = (id,title,amountCents,category,payerId,who,date="2026-12-14") => ({
      id,title,amountCents,category,payerId,participantIds:[...who],date,place:"苏州"
    });
    const trip = {
      id:"real-old-v1", name:"旧账本·苏州三人行", startDate:"2026-12-13",endDate:"2026-12-16",members,
      restaurants:[{id:"food",name:"旧账本面馆",city:"苏州",address:"河岸",visited:false}],
      itinerary:[{id:"train",title:"旧行程接站",date:"2026-12-14",time:"09:40",place:"苏州",kind:"交通"},
        {id:"museum",title:"参观苏州博物馆",date:"2026-12-14",time:"10:20",place:"苏州",kind:"游玩"}],
      expenses:[
        {...spend("inn","水巷客栈",90000,"住宿","y","xyz","2026-12-13"),receiptImages:[receipt("#355582","900","image/jpeg")]},
        {...spend("ride","车站接送",12000,"交通","x","xy"),itineraryId:"train"},
        spend("gift1","绣品",9000,"购物","z","z"),
        spend("gift2","绣 品！",9000,"购物","z","z")
      ]
    };
    const other = {id:"second-trip",name:"留存的另一本",members:[{name:"小齐",id:"q"}],expenses:[]};
    const data = {version:1,activeId:trip.id,trips:[other,trip]};
    localStorage.setItem(key,JSON.stringify(data));
    localStorage.setItem("qingji-trip-release-seen","27");
    return {data, upload:receipt("#ba421f","120","image/png").split(",")[1]};
  },key);
}

// Read the committed IndexedDB value directly, without trusting the in-memory UI.
async function read(page) {
  return page.evaluate(key => new Promise((resolve,reject)=>{
    const req = indexedDB.open(key);
    req.onerror = () => reject(req.error);
    req.onupgradeneeded = () => {req.transaction.abort(); reject(Error("Migration missing"));};
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("state");
      const item = tx.objectStore("state").get("ledger");
      tx.oncomplete = () => {db.close();resolve(item.result.state);};
      tx.onabort = () => {db.close();reject(tx.error);};
    };
  }), key);
}

const python = process.env.TRIP_QA_PYTHON || (process.platform === "win32" ? "python" : "python3");

function verifyWorkbook(buffer) {
  const audit = String.raw`
import io,sys,zipfile
from PIL import Image
from openpyxl import load_workbook
data = sys.stdin.buffer.read()
with zipfile.ZipFile(io.BytesIO(data)) as z:
    assert z.testzip() is None
    media = [z.read(p) for p in z.namelist() if p.startswith('xl/media/')]
    assert len(set(media)) == 2
    for photo in media:
        pic = Image.open(io.BytesIO(photo))
        pic.load()
        assert pic.format=='JPEG' and pic.size==(320,440)
book = load_workbook(io.BytesIO(data))
assert book.sheetnames==['消费明细','成员汇总','转账清单','按分摊人数','凭证照片','已转账记录'], book.sheetnames
assert sum(r[4] for r in list(book['消费明细'].values)[1:])==1200
assert list(book['成员汇总'].values)[1:] == [
    ('姜莱',120,360,0,0,-240),('小北',900,360,0,100.05,439.95),('安安',180,480,100.05,0,-199.95)]
assert list(book['转账清单'].values)[1:] == [('姜莱','小北',240),('安安','小北',199.95)]
assert list(book['已转账记录'].values)[1:] == [('2026-12-14','安安','小北',100.05)]
assert [r[:3] for r in list(book['按分摊人数'].values)[1:4]] == [
    ('3 人分摊',1,900),('2 人分摊',1,120),('1 人单独承担',2,180)]
assert len(book['凭证照片']._images)==2
for sheet,column in [('消费明细',10),('按分摊人数',11)]:
    anchors = [(im.anchor._from.col+1,im.anchor._from.row+1) for im in book[sheet]._images]
    assert anchors == ([(column,2),(column,3)] if column==10 else [(column,7),(column,8)])
    for col,row in anchors:
        assert book[sheet].cell(row,col-1).hyperlink.location.startswith("'凭证照片'!")
`;
  const run = spawnSync(python,["-B","-X","utf8","-c",audit],{input:buffer,timeout:20000});
  assert.equal(run.status,0,run.error?.message || run.stderr?.toString("utf8"));
}

async function exercise(engine, executablePath, width, {routes,release}) {
  const browser = await engine.launch({headless:true,executablePath,
    ...(engine===chromium?{args:["--disable-background-networking"]}:{})});
  const errors = [];
  const context = await browser.newContext({viewport:{width,height:width===320?720:844},
    locale:"zh-CN",timezoneId:"Asia/Shanghai",reducedMotion:"reduce",isMobile:true,hasTouch:true,
    deviceScaleFactor:1,serviceWorkers:"block",acceptDownloads:true});
  await context.routeWebSocket(/.*/, socket => {
    errors.push("Unexpected WebSocket: " + socket.url());
    return socket.close();
  });
  await context.route(/^https?:\/\//, async route => {
    const url = route.request().url().split("?")[0];
    if (url === address+"seed") return route.fulfill({contentType:"text/html",body:"<!doctype html><body></body>"});
    const asset = url.startsWith(address) && routes.get(url.slice(address.length)||"index.html");
    if (asset) return route.fulfill(asset);
    errors.push("Unexpected URL: "+url);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  page.on("pageerror",error=>errors.push(error.message));
  let discardNext = false;
  page.on("dialog",dialog=>{
    if (discardNext && /不会保存/.test(dialog.message())) {
      discardNext = false;
      void dialog.accept();
    } else {
      errors.push(dialog.message());
      void dialog.dismiss();
    }
  });
  await page.clock.setFixedTime(new Date("2026-12-14T02:00:00Z"));
  const $ = selector => page.locator(selector);
  const tap = selector => $(selector).tap();
  const text = selector => compactMoney($(selector));
  const nav = view => tap('.travel-nav [data-view="'+view+'"]');
  const closed = selector => $(selector).waitFor({state:"hidden"});
  const settle = () => tap('.bill-links [data-action="settle"]');
  const fits = async label => {
    const over = await page.evaluate(()=>[document.documentElement,...document.querySelectorAll("dialog[open]")]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.id,el.clientWidth,el.scrollWidth]));
    assert.deepEqual(over,[],label);
  };
  const download = async (selector,name) => {
    const [file] = await Promise.all([page.waitForEvent("download"),tap(selector)]);
    assert.match(file.suggestedFilename(),name);
    const chunks=[];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk);
    return Buffer.concat(chunks);
  };
  const bill = async net => {
    assert.deepEqual((await $(".field-numbers dd").allTextContents()).map(clean),["¥1,200.00","¥1,020.00","¥340.0"]);
    assert.equal(await text('.field-members [data-id="z"] b'),"¥480.00");
    assert.equal(await text('.field-members [data-id="z"] .field-net'),"应付¥"+net);
    assert.equal(await $(".expense-row").count(),4);
  };
  try {
    const {data,upload} = await seed(page);
    await page.goto(address);
    await $(".travel-nav").waitFor();
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),'{"migration":"indexeddb"}');
    assert.deepEqual(await read(page),data);
    assert.deepEqual(JSON.parse(await $("#app-release").textContent()),release);
    assert.equal(await $("#app-updates").isVisible(),true);
    assert.equal(await $("#preview-state, #field-guide, iframe").count(),0);
    assert.doesNotMatch(await $("body").innerText(), /体验版|示例数据|大理慢游记/);
    await nav("itinerary");
    assert.match(await text("h1"), /旧账本·苏州三人行/);
    assert.match(await text(".field-next"),/10:20.*参观苏州博物馆.*20分钟/);
    await fits("itinerary");
    await nav("ledger");
    await bill("300.00");
    await tap(".budget-strip");
    await $("#budget-amount").fill("1800.03");
    assert.match(await text(".budget-overview"),/还剩¥600\.03.*日均可用¥200\.01/);
    await tap("#budget-save");
    await closed("#budget-sheet");
    assert.equal((await read(page)).trips[1].budgetCents,180003);
    await tap('.bill-links [data-view="audit"]');
    assert.match(await text(".audit-stats"),/1\/4笔.*3笔未附图.*¥300\.00/);
    await tap('[data-audit="duplicates"]');
    assert.equal(await $(".audit-expense").count(),2);
    assert.match(await text(".audit-count"),/2笔.*¥180\.00/);
    await tap('[data-audit="photos"]');
    await tap(".proof-thumb");
    await $("#receipt-viewer[open] #receipt-image").evaluate(img=>img.decode());
    assert.equal(await $("#receipt-image").getAttribute("src"),data.trips[1].expenses[0].receiptImages[0]);
    await tap("#receipt-viewer [data-close]");
    await tap('[data-audit="missing"]');
    await $(".audit-search input").fill("车站接送");
    assert.equal(await $(".audit-expense").count(),1);
    await tap('.proof-add[data-id="ride"]');
    assert.equal(await $("#sample-photo").count(),0);
    await $("#expense-receipt-input").setInputFiles({name:"local.png",mimeType:"image/png",buffer:Buffer.from(upload,"base64")});
    await $("#expense-receipt-list .receipt-preview").waitFor();
    await tap('#expense-form [type="submit"]');
    await closed("#expense-sheet");
    await $(".audit-search input").fill("");
    await tap('[data-audit="photos"]');
    assert.equal(await $(".proof-thumb").count(),2);
    await fits("audit");
    await tap('.audit-head [data-view="ledger"]');
    await tap('.field-bill [data-action="new-expense"]');
    await $("#expense-title").fill("车站 接送！");
    await $("#expense-amount").fill("120");
    await tap('#payer-pills label:has(input[value="x"])');
    await tap('#expense-form [type="submit"]');
    assert.match(await text("#duplicate-warning"),/这笔可能记过了.*车站接送/);
    assert.equal((await read(page)).trips[1].expenses.length,4);
    await tap("#duplicate-back");
    discardNext = true;
    await tap("#expense-sheet .sheet-head [data-close]");
    await closed("#expense-sheet");
    assert.equal(discardNext,false);
    const before = await read(page);
    assert.deepEqual(before.trips[0],data.trips[0]);
    assert.match(before.trips[1].expenses[1].receiptImages[0],/^data:image\/(?:jpeg|webp);base64,/);
    const expected = structuredClone(data);
    expected.trips[1].expenses[1].scope = "node";
    expected.trips[1].expenses[1].receiptImages = before.trips[1].expenses[1].receiptImages;
    expected.trips[1].budgetCents = 180003;
    assert.deepEqual(before,expected);
    await settle();
    assert.equal(await text(".net-rest dd"),"¥540.00");
    await tap('.pay-register[data-pay="1"]');
    const amount = $(".pay-editor input[name=amount]");
    assert.equal(await amount.inputValue(),"300.00");
    await amount.fill("300.01");
    await tap(".pay-editor [type=submit]");
    assert.match(await text(".pay-editor [role=alert]"),/不能超过/);
    assert.deepEqual(await read(page),before);
    await amount.fill("100.05");
    assert.match(await text(".pay-rest"),/199\.95/);
    await fits("payment editor");
    await tap(".pay-editor [type=submit]");
    await $(".pay-history").waitFor();
    assert.equal(await text(".net-rest dd"),"¥439.95");
    const paid = await read(page);
    assert.equal(paid.trips[1].payments.length,1);
    const [payment] = paid.trips[1].payments;
    assert.ok(payment.id);
    assert.deepEqual(payment,{id:payment.id,fromId:"z",toId:"y",amountCents:10005,date:"2026-12-14"});
    expected.trips[1].payments = [payment];
    assert.deepEqual(paid,expected);

    await page.reload();
    await $(".travel-nav").waitFor();
    await nav("ledger");
    assert.deepEqual(await read(page),paid);
    await bill("199.95");
    assert.match(await text(".budget-strip"),/还剩¥600\.03/);
    await tap('.field-members [data-id="z"]');
    assert.match(await text(".person-past"),/安安已转给小北¥100\.05/);
    assert.match(await text(".person-transfers:not(.person-past)"),/安安转给小北¥199\.95/);
    await tap("#person-sheet [data-close]");
    await nav("ai");
    for (const [question,expected] of [
      ["谁转给谁？",/姜莱转给小北¥240\.00.*安安转给小北¥199\.95/],
      ["预算还剩多少？",/¥600\.03/],
      ["安安花了多少？",/¥480\.00.*已转出¥100\.05.*安安转给小北¥199\.95/]
    ]) {
      await $("#ai-text").fill(question);
      await tap("#ai-send");
      assert.match(await compactMoney($(".ai-message:not(.ai-message-user)").last()),expected);
    }
    await nav("ledger");
    await settle();
    assert.equal(await text(".net-rest dd"),"¥439.95");
    assert.equal(await $(".pay-history .pay-old").count(),1);
    await fits("settlement");
    verifyWorkbook(await download("#export-settlement",/旧账本·苏州三人行-AA账单\.xlsx$/));
    await tap("#settlement-sheet [data-close]");
    await nav("settings");
    assert.equal(await $('[data-action="settings-restore"]').isVisible(),true);
    assert.equal(await $("#settings-ai-title").isVisible(),true);
    assert.equal(await $("#settings-offline-title").isVisible(),true);
    const json = JSON.parse((await download('[data-action="settings-backup"]',/\.json$/)).toString("utf8"));
    assert.deepEqual(json.data,paid);
    await nav("ledger");
    await settle();
    await tap(".pay-undo");
    await tap(".pay-editor [type=submit]");
    await closed(".pay-history");
    assert.equal(await text(".net-rest dd"),"¥540.00");
    await page.reload();
    await $(".travel-nav").waitFor();
    await nav("ledger");
    await bill("300.00");
    assert.deepEqual(await read(page),before);
    for(const [id,name,count] of [["second-trip","留存的另一本",0],["real-old-v1","旧账本·苏州三人行",4]]) {
      await tap("#switch-button");
      await tap('#trip-list [data-id="'+id+'"]');
      await closed("#switch-sheet");
      assert.equal(await text(".field-bill h1"),name);
      assert.equal(await $(".expense-row").count(),count);
    }
    assert.deepEqual(await read(page),before);
    const retiredEntry = '[data-action="new-common"],.common-pocket,#expense-common';
    assert.equal(await $(retiredEntry).count(),0);
    await tap('.field-bill [data-action="new-expense"]');
    assert.equal(await $("#split-pills input:checked").count(),3);
    await $("#quick-text").fill("打车 38.50");
    await tap("#quick-fill");
    assert.equal(await $("#expense-amount").inputValue(),"38.50");
    assert.equal(await $("#expense-category").inputValue(),"交通");
    await $("#quick-text").fill("3 人午饭 120，我付 80");
    await tap("#quick-fill");
    assert.equal(await $("#expense-amount").inputValue(),"38.50");
    await tap("#expense-details summary");
    await $("#expense-category").selectOption("租车");
    await tap('#payer-pills label:has(input[value="x"])');
    await tap('[data-split="payer"]');
    assert.equal(await text("#split-preview"),"本笔计为个人花销");
    await tap('[data-split="all"]');
    assert.equal(await text("#split-preview"),"3人，每人¥12.83–¥12.84");
    await tap('#split-pills label:has(input[value="z"])');
    assert.equal(await text("#split-preview"),"2人，每人¥19.25");
    await fits("unified expense editor");
    await tap('#expense-form [type="submit"]');
    await closed("#expense-sheet");
    const updated = await read(page);
    const added = updated.trips[1].expenses.at(-1);
    assert.equal(added.scope,"trip");
    assert.equal(added.payerId,"x");
    assert.deepEqual(added.participantIds,["x","y"]);
    assert.match(await text('.expense-row[data-id="'+added.id+'"]'),/2人分摊/);
    assert.equal(added.category,"租车");
    assert.equal(await page.evaluate(()=>TravelCategories.classify("打车")),"租车");
    await nav("itinerary");
    assert.equal(await $(retiredEntry).count(),0);
    await fits("itinerary");
    await nav("settings");
    await tap('[data-action="settings-share"]');
    await tap("#share-create");
    await fits("share");
    const stress = await page.evaluate(async () => {
      const trip = (await TravelLedgerStorage.read()).trips[1];
      const template = trip.expenses.find(e=>e.receiptImages?.length);
      const many = {...trip,expenses:Array.from({length:200},(_,i)=>({...template,id:"pic-"+i}))};
      const shared = TripExchange.shareFiles(many);
      const content = await shared[0].text();
      const archive = new Blob([TravelBackup.encode({format:TravelBackup.format,schemaVersion:1,
        exportedAt:new Date().toISOString(),data:{version:1,trips:[many],activeId:many.id}})]);
      const full = await TravelBackup.read(archive);
      return [JSON.parse(content).data.trips[0].expenses.length,content.includes("receiptImages"),
        full.trips[0].expenses.flatMap(e=>e.receiptImages).length];
    });
    assert.deepEqual(stress,[200,false,200]);
    const lite = await download("#share-files a",/\.json$/);
    assert.ok(lite.length<=1500000);
    assert.doesNotMatch(lite.toString("utf8"),/苏州|姜莱|小北|安安|receiptImages|coverPhoto|旧行程|打车/);
    assert.equal(JSON.parse(lite.toString("utf8")).data.trips[0].expenses.length,5);
    await tap("#share-pictures summary");
    await tap("#share-images label:first-child");
    await tap("#share-create");
    const illustrated = JSON.parse((await download("#share-files a",/\.json$/)).toString("utf8"));
    const pictures = illustrated.data.trips[0].expenses.flatMap(row=>row.receiptImages || []);
    assert.equal(pictures.length,1);
    assert.match(pictures[0],/^data:image\/jpeg;base64,/);
    assert.notEqual(pictures[0],updated.trips[1].expenses[0].receiptImages[0]);
    await tap("#share-sheet [data-close]");
    const delta = {...json,data:structuredClone(updated)};
    delta.data.trips[1].expenses[0].amountCents = 90001;
    delta.data.trips[1].expenses.push({...added,id:"delta",title:"<b>仅文本</b>",amountCents:100,scope:"common",itineraryId:"train"});
    const load = async () => {
      await $("#trip-restore-input").setInputFiles({name:"delta.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(delta))});
      await $("#merge-sheet[open]").waitFor();
    };
    await load();
    assert.match(await text("#merge-summary"),/新增1项.*冲突1项/);
    assert.equal(await $("#merge-details b").count(),0);
    await fits("diff");
    await tap('#merge-sheet [value="cancel"]');
    await closed("#merge-sheet");
    assert.deepEqual(await read(page),updated);
    await load();
    await tap("#merge-confirm");
    await closed("#merge-sheet");
    await page.waitForFunction(()=>document.getElementById("status").textContent.includes("已合并"));
    const after = await read(page);
    assert.equal(after.trips[1].expenses.length,6);
    assert.equal(after.trips[1].expenses[0].amountCents,90000);
    assert.equal(after.trips[1].expenses.at(-1).id,"delta");
    await load();
    assert.equal(await $("#merge-confirm").isDisabled(),true);
    await tap('#merge-sheet [value="cancel"]');
    await closed("#merge-sheet");
    await nav("ledger");
    assert.equal(await $('.expense-row[data-id="delta"] b').count(),0);
    assert.equal(await $('.expense-row[data-id="delta"] strong').innerText(),"<b>仅文本</b>");
    await tap('.expense-row[data-id="delta"]');
    await $("#expense-title").fill("旧账改名");
    await tap('#expense-form [type="submit"]');
    await closed("#expense-sheet");
    const edited = (await read(page)).trips[1].expenses.at(-1);
    assert.equal(edited.title,"旧账改名");
    assert.equal(edited.scope,"common");
    assert.equal(edited.itineraryId,"train");
    assert.deepEqual(edited.participantIds,["x","y"]);
    assert.deepEqual(errors,[]);
    console.log("PASS",engine.name(),"unified entry, split preview, legacy expenses, quick fill, anonymous share, thumbnails, preview, cancellation and incremental merge");
    console.log("PASS",engine.name(),width,"v"+release.version,"old storage + receipts, budget, audit and duplicate guard, partial transfer, reload + undo, AI, JPEG-backed XLSX and JSON.");
  } catch (error) {
    console.error(engine.name(),width,errors,await $("body").innerText().then(s=>s.slice(-900)).catch(()=>""));
    throw error;
  } finally {
    await browser.close();
  }
}

(async()=>{
  const files = await artifacts();
  const variants = [[chromium,chrome,390]];
  if (runWebKit) variants.push([webkit,safari,320]);
  await Promise.all(variants.map(args=>exercise(...args,files)));
})().catch(error=>{console.error(error);process.exitCode=1;});
