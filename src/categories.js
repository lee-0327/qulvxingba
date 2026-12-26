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
    const key = label === "用餐" ? "餐饮" : label;
    return Object.hasOwn(types, key) ? types[key] : types.其他;
  }

  const expenseNames = Object.freeze(["餐饮", "住宿", "交通", "门票", "购物", "日用", "其他"]);
  globalThis.TravelCategories = Object.freeze({
    expenseNames,
    tone: (label) => category(label)[0],
    mark: (label) => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${category(label)[1]}</svg>`
  });
})();
