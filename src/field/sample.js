/* Isolated workshop. No reads, migrations, service worker, or writes to the existing ledger. */
(() => {
  "use strict";
  const sampleId = "dali-sandbox";
  const dateAt = offset => {
    const now = new Date();
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offset)).toISOString().slice(0, 10);
  };
  // A clearly labelled, synthetic ticket, so the offline photo path can be tried without personal files.
  function ticket(title, day, amount) {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 760;
    const ctx = canvas.getContext("2d");
    if (!ctx) return [];
    ctx.fillStyle = "#fbf8ef";
    ctx.fillRect(0, 0, 640, 760);
    function line(label, y, size, bold, color = "#1c493d") {
      ctx.fillStyle = color;
      ctx.font = `${bold ? "bold " : ""}${size}px "PingFang SC","Microsoft YaHei",sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(label, 320, y, 550);
    }
    ctx.fillStyle = "#184739";
    ctx.fillRect(0, 0, 640, 112);
    line("去旅行吧   /   示例凭证", 72, 32, true, "#fffdf6");
    line(title, 248, 39, true);
    line(day, 312, 26, false);
    ctx.strokeStyle = "#a9b4a9";
    ctx.setLineDash([7, 8]);
    for (const y of [365, 570]) {
      ctx.beginPath(); ctx.moveTo(54, y); ctx.lineTo(586, y); ctx.stroke();
    }
    line(`¥ ${amount.toFixed(2)}`, 492, 74, true);
    line("仅作演示，不能作为付款证明", 670, 26, true, "#93432f");
    return [canvas.toDataURL("image/jpeg", 0.9)];
  }
  function example() {
    const trip = {id: sampleId, name: "大理慢游记", isDemo: true, startDate: dateAt(-2), endDate: dateAt(2), budgetCents:240000,
      members: [{id:"a", name:"阿宁"}, {id:"b", name:"小李"}, {id:"c", name:"小陈"}],
      restaurants: [
        {id:"rice", name:"古城米线铺", city:"大理", address:"人民路东口", dishes:"小锅米线、烤乳扇", visited:false},
        {id:"fish", name:"洱海边的白族菜", city:"大理", address:"才村码头", dishes:"酸辣鱼、树皮炒蛋", visited:false},
        {id:"pie", name:"喜洲小院", city:"喜洲", address:"四方街旁", dishes:"现烤喜洲粑粑", visited:false}
      ],
      itinerary: [
        ["arrive",-2,"14:00","抵达大理站","交通","大理站","南广场集合"],
        ["room",-2,"15:30","入住海景客栈","住宿","龙龛村","先放好大家的行李"],
        ["walk",-1,"09:00","去古城逛早市","游玩","北门菜市场"],
        ["silver",-1,"16:00","挑一件银饰","游玩","大理古城"],
        ["ride",0,"09:30","打车去大理古城","交通","龙龛村 → 古城南门"],
        ["lunch",0,"12:00","古城米线铺","用餐","大理","试试小锅米线和烤乳扇","rice"],
        ["cycle",0,"14:30","洱海生态廊道骑行","游玩","才村码头","沿湖往北骑，路上看海鸥"],
        ["sunset",0,"17:30","在湖边等日落","游玩","龙龛码头"],
        ["village",1,"10:00","去喜洲看白族民居","游玩","喜洲古镇"],
        ["cake",1,"12:30","喜洲小院","用餐","喜洲","尝尝刚出炉的甜粑粑","pie"],
        ["home",2,"13:10","坐动车回家","交通","大理站","给进站留半小时"]
      ].map(([id,offset,time,title,kind,place,notes="",restaurantId]) =>
        ({id,date:dateAt(offset),time,title,kind,place,notes,...(restaurantId ? {restaurantId} : {})})),
      expenses: [
        {id:"hotel",title:"海景客栈",date:dateAt(-2),amountCents:90000,payerId:"b",participantIds:["a","b","c"],category:"住宿",place:"龙龛村",itineraryId:"room",
          receiptImages:ticket("海景客栈",dateAt(-2),900)},
        {id:"gift",title:"手工银镯",date:dateAt(-1),amountCents:18000,payerId:"c",participantIds:["c"],category:"购物",place:"古城",itineraryId:"silver"},
        {id:"car",title:"古城打车",date:dateAt(0),amountCents:12000,payerId:"a",participantIds:["a","b"],category:"交通",place:"大理",itineraryId:"ride"}
      ]
    };
    return {version:1, activeId:trip.id, trips:[trip]};
  }
  let state, validate;
  const copy = value => structuredClone(value);
  globalThis.TravelLedgerStorage = Object.freeze({
    async init(options) {
      validate = options.validate;
      state = validate(example());
      return copy(state);
    },
    async read() { return copy(state); },
    async update(change) {
      const next = copy(state);
      const changed = change(next) !== false;
      if (changed) state = validate(next);
      return {changed, state: copy(state)};
    },
    subscribe() { return () => {}; }
  });
  globalThis.TripWorkshop = Object.freeze({sampleId, dateAt, ticket});
})();
