(() => {
  "use strict";

  const types = {
    餐饮: ["food", '<path d="M4 3v6a3 3 0 0 0 6 0V3M7 3v18m13 0V3c-4 0-6 5-6 10h6"/>'],
    住宿: ["lodging", '<path d="M3 20V7m18 13v-6a3 3 0 0 0-3-3H9v6M3 17h18M5 14h2"/>'],
    交通: ["transport", '<rect x="5" y="3" width="14" height="14" rx="4"/><path d="M5 10h14M8 21l2-4m6 4-2-4m-6-3h.01m8 0h.01"/>'],
    门票: ["tickets", '<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4V7Zm11 0v2m0 2v2m0 2v2"/>'],
    购物: ["shopping", '<path d="M4 8h16l1 13H3L4 8Zm5 2V6a3 3 0 0 1 6 0v4"/>'],
    日用: ["daily", '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 15h6m-3-3v6"/>'],
    其他: ["other", '<circle cx="12" cy="12" r="9"/><path d="M8 12h.01m4 0h.01m4 0h.01"/>'],
    游玩: ["tickets", '<path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3Z"/>'],
    钱包: ["transport", '<path d="M19 7V5H5a2 2 0 0 0 0 4h16v11H5a2 2 0 0 1-2-2V7m18 6h-5v3h5"/>'],
    分摊: ["lodging", '<circle cx="6" cy="12" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="18" cy="18" r="3"/><path d="m9 11 6-4m-6 6 6 4"/>'],
    人均: ["shopping", '<circle cx="12" cy="7" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2H5Z"/>'],
    同行: ["tickets", '<circle cx="9" cy="7" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2H3Zm13-16a3 3 0 0 1 0 6m1 3a5 5 0 0 1 4 5v2h-3"/>'],
    想吃: ["shopping", '<path d="M20 8a4.5 4.5 0 0 0-8-3 4.5 4.5 0 0 0-8 3c0 4 6 8 8 10 2-2 8-6 8-10Z"/>'],
    已安排: ["tickets", '<rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4m8-4v4M4 10h16m-9 5h2m-1-1v2"/>'],
    吃过: ["transport", '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'],
    备份: ["lodging", '<path d="M5 7h14l2 4v7H3v-7l2-4Zm-2 6h6l1 2h4l1-2h6M8 4h8"/>'],
    离线: ["daily", '<path d="M5 9a12 12 0 0 1 14 0m-11 4a7 7 0 0 1 8 0m-5 4a2 2 0 0 1 2 0m-1 3h.01"/>']
  };

  function category(label) {
    const key = label === "用餐" ? "餐饮" : parent(label);
    return Object.hasOwn(types, key) ? types[key] : types.其他;
  }

  // A row defines a selectable category, its icon family and local search words.
  const scenes = [
    ["机票", "交通", "机票 航班 飞机票 燃油附加费 机场建设费"],
    ["火车", "交通", "火车 高铁 动车 卧铺 铁路"],
    ["公交地铁", "交通", "公交 地铁 轻轨 巴士 公共汽车"],
    ["轮渡", "交通", "轮渡 船票 渡船 游轮"],
    ["租车", "交通", "租车 包车 租自行车 租电动车"],
    ["油费", "交通", "加油 油费 汽油 柴油 充电费"],
    ["路桥费", "交通", "高速费 过路费 过桥费 路桥费 通行费"],
    ["停车", "交通", "停车 泊车"],
    ["行李", "交通", "托运 行李 寄存"],
    ["饮品", "餐饮", "饮品 咖啡 奶茶 矿泉水 果汁 饮料 啤酒"],
    ["零食", "餐饮", "零食 水果 冰淇淋 小吃 蛋糕"],
    ["导游", "门票", "导游 讲解 领队"],
    ["娱乐", "门票", "娱乐 演出 电影 漂流 滑雪 潜水 游乐园 温泉"],
    ["旅拍", "门票", "旅拍 摄影 拍照 跟拍"],
    ["纪念品", "购物", "纪念品 特产 伴手礼 明信片"],
    ["装备", "购物", "装备 帐篷 登山杖 睡袋 租装备"],
    ["通讯", "日用", "电话卡 流量卡 漫游 通讯 esim sim卡"],
    ["洗衣", "日用", "洗衣 烘干"],
    ["医疗", "日用", "医疗 医院 药店 诊所 买药 挂号"],
    ["保险", "其他", "保险 旅行险 意外险"],
    ["签证", "其他", "签证 护照 通行证"],
    ["小费", "其他", "小费 服务费"],
    ["餐饮", "餐饮", "餐饮 早餐 早饭 午饭 午餐 晚饭 晚餐 夜宵 吃饭 餐厅 火锅 米线 面馆 外卖 饭钱 饭"],
    ["住宿", "住宿", "住宿 酒店 旅馆 客栈 民宿 青旅 房费 宾馆"],
    ["交通", "交通", "交通 打车 出租车 的士 网约车 滴滴 拼车 接机 送机 大巴 车票 接送"],
    ["门票", "门票", "门票 景区 博物馆 索道 缆车 入场券"],
    ["购物", "购物", "购物 商场 超市 免税店"],
    ["日用", "日用", "日用 纸巾 防晒 牙刷 雨伞 洗漱"]
  ];
  const parents = new Map(scenes.map(([name, group]) => [name, group]));
  const parent = name => parents.get(name) || name;
  const expenseNames = Object.freeze([...new Set(["餐饮", "住宿", "交通", "门票", "购物", "日用",
    ...parents.keys(), "其他"])]);
  const words = scenes.flatMap(([name,, aliases]) => aliases.split(" ").map(word => [word, name]))
    .sort(([a], [b]) => b.length - a.length);
  const memoryKey = "qingji-local-categories-v1";
  const normalize = title => title.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

  function memory() {
    try {
      return new Map(JSON.parse(localStorage.getItem(memoryKey) || "[]"));
    } catch { return new Map(); }
  }

  function classify(title) {
    const key = normalize(title);
    const learned = memory().get(key);
    if (expenseNames.includes(learned)) return learned;
    return words.find(([word]) => key.includes(word))?.[1] || "其他";
  }

  function remember(title, name) {
    const key = normalize(title);
    if (!key || !expenseNames.includes(name)) return;
    const entries = memory();
    entries.delete(key);
    entries.set(key, name);
    try { localStorage.setItem(memoryKey, JSON.stringify([...entries].slice(-100))); }
    catch { /* Saving an expense must work even with local storage disabled. */ }
  }
  globalThis.TravelCategories = Object.freeze({
    expenseNames, classify, remember, parent,
    tone: (label) => category(label)[0],
    mark: (label) => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${category(label)[1]}</svg>`
  });
})();
