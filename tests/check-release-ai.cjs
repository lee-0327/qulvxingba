"use strict";

// Isolated production build, synthetic ledger and mocked model only. Block all other HTTP(S).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {chromium, webkit} = require("playwright-core");
const html = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");
const site = "https://local.test/qulvxingba/";
const provider = "https://model.test/v1";
const chrome = process.env.TRIP_QA_CHROME || undefined;
const safari = process.env.TRIP_QA_WEBKIT || undefined;
const runWebKit = Boolean(safari) || fs.existsSync(webkit.executablePath());
if (!runWebKit) console.log("WebKit unavailable. Running Chromium only.");
const ledger = {
  id:"fixture", name:"本机旅行", budgetCents:20000, members:[{id:"a",name:"旅客甲"},{id:"b",name:"旅客乙"}],
  expenses:[{id:"e",title:"仅本机可见的晚饭",date:"2026-12-12",category:"餐饮",payerId:"b",participantIds:["a","b"],amountCents:10001}],
  payments:[{id:"p",fromId:"a",toId:"b",amountCents:1000,date:"2026-12-13"}]
};

async function scenario(browser, configured) {
  const context = await browser.newContext({locale:"zh-CN", timezoneId:"Asia/Shanghai", viewport:{width:320,height:740},
    isMobile:true, hasTouch:true, serviceWorkers:"block", reducedMotion:"reduce"});
  const errors = [], requests = [], confirmations = [];
  try {
    await context.addInitScript(({ledger, configured, provider}) => {
      localStorage.setItem("qingji-trip-ledger-v1", JSON.stringify({version:1,activeId:ledger.id,trips:[ledger]}));
      if (configured) localStorage.setItem("go-travel-ai-settings-v1", JSON.stringify({baseUrl:provider,model:"mock",mode:"image"}));
    }, {ledger, configured, provider});
    await context.routeWebSocket(/.*/, socket => {
      errors.push("Unexpected WebSocket: " + socket.url());
      return socket.close();
    });
    await context.route(/^https?:\/\//, route => {
      const request = route.request();
      if (request.url() === site) return route.fulfill({body:html, contentType:"text/html; charset=utf-8"});
      if (request.url().startsWith(site)) return route.abort();
      if (request.url() !== provider + "/chat/completions") { errors.push(request.url()); return route.abort(); }
      const headers = {"Access-Control-Allow-Origin":new URL(site).origin,"Access-Control-Allow-Headers":"Content-Type, Authorization",
        "Access-Control-Allow-Methods":"POST, OPTIONS"};
      if (request.method() === "OPTIONS") return route.fulfill({headers,status:204});
      requests.push(request.postDataJSON());
      const content = JSON.stringify({message:"模拟接口返回",actions:[]});
      return route.fulfill({headers,json:{choices:[{finish_reason:"stop",message:{content}}]}});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on("pageerror", e => errors.push(e.message));
    page.on("dialog", async d => {confirmations.push(d.message()); await d.accept();});
    await page.clock.setFixedTime(new Date("2026-12-14T02:00:00Z"));
    await page.goto(site);
    const $ = s=>page.locator(s);
    const nav = view => $('.travel-nav [data-view="'+view+'"]').click();
    await nav("settings");
    assert.equal(await $("#settings-ai-host #ai-connection").isVisible(), true);
    await nav("ai");
    assert.deepEqual(await page.evaluate(()=>[!!window.TripField,!!window.TripWorkshop,TravelAI.hasConnection]),[true,false,configured]);
    assert.equal(await $("#ai-add-image").isVisible(),true);
    assert.equal(await $("#ai-speech").isVisible(),true);
    assert.match(await $(".ai-empty").innerText(), /截图.*本机/);
    const send = async q => {
      const replies = $(".ai-message:not(.ai-message-user)");
      const n = await replies.count();
      await $("#ai-text").fill(q);
      await $("#ai-send").click();
      await replies.nth(n).waitFor();
      return replies.nth(n);
    };
    const check = async (q,regex) => {
      const reply = await send(q);
      assert.match((await reply.innerText()).replaceAll("￥","¥"),regex,q);
    };
    await $(".ai-examples button").first().click();
    assert.equal(await $("#ai-text").inputValue(),"明早 9 点去古城");
    await $(".ai-examples button").last().click();
    assert.equal(await $("#ai-text").inputValue(),"明早 9 点去古城");
    await $("#ai-text").fill("");
    await $(".ai-examples button").filter({hasText:"谁转给谁"}).click();
    assert.match(await $(".ai-message:not(.ai-message-user)").innerText(), /旅客甲 转给 旅客乙[\s\S]*40\.01/);
    await check("旅客甲已经转出了多少钱？",/已转出 ¥10\.00/);
    await check("旅客乙已收款多少？",/已收款 ¥10\.00/);
    await check("旅客甲花了多少？",/实际花了 ¥50\.01/);
    await check("2026-12-12旅客乙花了多少？",/实际花了 ¥50\.00/);
    await check("分摊人数",/2 人参与/);
    await check("预算还剩多少？",/99\.99/);
    await check("哪些支出没凭证？",/仅本机可见的晚饭/);
    await check("旅客丙花了多少？",/没看清/);
    assert.equal(requests.length,0);
    assert.equal(confirmations.length,0);
    if (configured) {
      await send("打车 36 元");
      await $(".ai-message").filter({hasText:"模拟接口返回"}).waitFor();
      assert.equal(requests.length,1);
      assert.equal(confirmations.length,1);
      assert.match(JSON.stringify(requests[0].messages),/打车 36 元/);
      assert.doesNotMatch(JSON.stringify(requests),/旅客甲|旅客乙|仅本机可见|本机旅行/);
      await $("#ai-new-chat").click();
      await $(".ai-examples button").filter({hasText:"每个人"}).click();
      await $(".ai-message").filter({hasText:"旅客甲"}).waitFor();
      await $("#ai-new-chat").click();
      const png = await $("#ai-text").screenshot();
      await $("#ai-images").setInputFiles({name:"mock.png",mimeType:"image/png",buffer:png});
      await $("#ai-attachments img").waitFor();
      await $(".ai-examples button").filter({hasText:"谁转给谁"}).click();
      assert.equal(await $("#ai-attachments img").count(),1);
      assert.equal(await $("#ai-text").inputValue(),"");
      assert.equal(requests.length,1);
      await send("图片里的支出是多少？");
      await $(".ai-message").filter({hasText:"模拟接口返回"}).waitFor();
      assert.equal(requests.length,2);
      assert.match(JSON.stringify(requests[1].messages), /image_url/);
    } else {
      await context.setOffline(true);
      await check("两个人分摊多少",/¥100\.01/);
      await send("打车 36 元");
      await $(".ai-draft button").first().click();
      assert.equal(await $("#expense-amount").inputValue(),"36.00");
      assert.equal(await $("#expense-category").inputValue(),"交通");
      assert.equal(requests.length,0);
    }
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
}

async function run(engine, executablePath) {
  const browser = await engine.launch({headless:true,executablePath,
    ...(engine===chromium?{args:["--disable-background-networking"]}:{})});
  try {
    await Promise.all([scenario(browser,true),scenario(browser,false)]);
    console.log(engine.name(),"AI release checks passed. Local privacy, payments, shortcuts, offline drafts, configured text and image routing.");
  } finally { await browser.close(); }
}
Promise.all([run(chromium,chrome),...(runWebKit?[run(webkit,safari)]:[])]).catch(e=>{console.error(e);process.exitCode=1;});
