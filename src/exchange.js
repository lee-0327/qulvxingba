(() => {
  "use strict";
  const {format, shareSchemaVersion, encode, normalizeState} = globalThis.TravelBackup;
  const shareBytes = 1_500_000;
  const bytes = value => new TextEncoder().encode(encode(value)).length;
  const $ = id => document.getElementById(id);
  const labels = {members:"同行人", restaurants:"餐厅", itinerary:"行程", expenses:"支出", payments:"转账"};
  const amount = cents => "¥" + (cents / 100).toFixed(2);

  // Explicit allowlist. Keep stable row/member IDs for merges and allocation of spare cents.
  function shareFiles(source, thumbnails = new Map(), limit = shareBytes) {
    limit = Math.min(limit, shareBytes);
    const trip = {
      id: source.id, name: "同行账本",
      members: source.members.map(({id}, i) => ({id, name:"同行人" + (i + 1)})),
      expenses: [], payments: []
    };
    const exportedAt = new Date().toISOString();
    const pack = (book, part, parts) => ({format, schemaVersion: shareSchemaVersion, mode:"share", exportedAt, part, parts,
      data: {version:1, activeId:book.id, trips:[book]}});
    const count = source.expenses.length + (source.payments || []).length || 1;
    const base = bytes(pack(trip, count, count));
    if (base > limit) throw new Error("同行人信息超过分享上限，请使用完整归档。");
    const books = [trip];
    let size = base;
    function add(key, row) {
      const extra = bytes(row) + 1;
      if (base + extra > limit) throw new Error("单笔记录超过分享上限，请减少图片或使用完整归档。");
      if (size + extra > limit) {
        books.push({...trip, expenses:[], payments:[]});
        size = base;
      }
      books.at(-1)[key].push(row);
      size += extra;
    }
    for (const e of source.expenses) {
      const {id, date, amountCents, payerId, participantIds} = e;
      const category = globalThis.TravelCategories.expenseNames.includes(e.category) ? e.category : "其他";
      const row = {id, date, amountCents, payerId, participantIds, category, title:category, place:"",
        scope:e.scope === "common" ? "common" : "trip"};
      if (thumbnails.has(id)) row.receiptImages = thumbnails.get(id);
      add("expenses", row);
    }
    for (const {id, fromId, toId, amountCents, date} of source.payments || []) {
      add("payments", {id, fromId, toId, amountCents, date});
    }
    return books.map((book, i) => {
      const envelope = pack(book, i + 1, books.length);
      envelope.data = normalizeState(envelope.data);
      const file = new Blob([encode(envelope)], {type:"application/json;charset=utf-8"});
      if (file.size > limit) throw new Error("文件超过分享上限，未导出。请减少所选图片。");
      return file;
    });
  }

  function equal(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
  }

  // Compute a new state without modifying either input. Never resolve a collision by name.
  function plan(local, incoming) {
    const next = {...local, trips:local.trips.slice()};
    const positions = new Map(next.trips.map((trip, i) => [trip.id, i]));
    const counts = {books:0, added:0, unchanged:0, conflicts:0};
    const sections = [];
    for (const source of incoming.trips) {
      const index = positions.get(source.id);
      const current = next.trips[index];
      const target = {...(current || source)};
      const lines = [];
      const names = new Map(source.members.map(row => [row.id, row.name]));
      for (const member of current?.members || []) names.set(member.id, member.name);
      const describe = (key, row) => {
        if (key === "payments") return row.date + " " + names.get(row.fromId) + " → " + names.get(row.toId) + " " + amount(row.amountCents);
        if (key === "expenses") return [row.date, row.title, amount(row.amountCents), names.get(row.payerId) + "垫付",
          row.participantIds.map(id => names.get(id)).join("、") + "分摊", row.scope === "common" ? "公共" : "", row.receiptImages?.length ? "含凭证" : ""].filter(Boolean).join(" · ");
        return row.title || row.name;
      };
      const conflict = line => { counts.conflicts++; lines.push("保留本机 · " + line); };
      if (!current) counts.books++;
      else if (!incoming.share) {
        for (const [key, title] of Object.entries({name:"旅行名称", startDate:"出发日期", endDate:"结束日期",
          budgetCents:"预算", coverPhoto:"封面", link:"旅行链接"})) {
          if (source[key] === undefined || source[key] === current[key]) continue;
          if (current[key] == null || current[key] === "") {
            target[key] = source[key];
            counts.added++;
            lines.push("新增 · " + title);
          } else conflict(title);
        }
      }
      const blocked = new Set();
      const existingNames = new Set((current?.members || []).map(row => row.name));
      for (const key of Object.keys(labels)) {
        if (!source[key]) continue;
        const records = new Map((current?.[key] || []).map(row => [row.id, row]));
        const added = [];
        for (const row of source[key]) {
          const old = records.get(row.id);
          if (old) {
            const fields = [...new Set([...Object.keys(row), ...Object.keys(old)])].filter(field => {
              if (incoming.share && (key === "members" || (key === "expenses" &&
                (["title","place","itineraryId","restaurantId"].includes(field) ||
                  (field === "receiptImages" && !row.receiptImages?.length))))) return false;
              if (field === "scope") {
                const scope = x => incoming.share ? x.scope === "common" : x.scope || (x.itineraryId || x.restaurantId ? "node" : "trip");
                return scope(row) !== scope(old);
              }
              return !equal(old[field], row[field]);
            });
            if (!fields.length) counts.unchanged++;
            else {
              const parts = fields.map(f => ({title:"项目", name:"名称", category:"分类", participantIds:"分摊人", payerId:"付款人",
                amountCents:"金额", date:"日期", receiptImages:"凭证", scope:"归属", place:"地点", notes:"备注",
                fromId:"转出人", toId:"收款人", itineraryId:"关联行程", restaurantId:"关联餐厅"}[f] || "资料"));
              conflict(labels[key] + " · " + describe(key, row) + "（" + parts.join("、") + "有差异" +
                (key === "members" ? "，本机 " + old.name : "") +
                (fields.includes("amountCents") ? "，本机 " + amount(old.amountCents) : "") + "）");
            }
            continue;
          }
          if (key === "members" && existingNames.has(row.name)) {
            blocked.add(row.id);
            conflict("同行人同名但编号不同 · " + row.name);
            continue;
          }
          if ((key === "expenses" && [row.payerId,...row.participantIds].some(id => blocked.has(id))) ||
              (key === "payments" && [row.fromId,row.toId].some(id => blocked.has(id)))) {
            conflict(labels[key] + "涉及未合并的同行人 · " + describe(key, row));
            continue;
          }
          added.push(row);
          counts.added++;
          lines.push("新增" + labels[key] + " · " + describe(key, row));
        }
        if (current && added.length) target[key] = [...(current[key] || []), ...added];
      }
      if (current) next.trips[index] = target;
      else next.trips.push(target);
      sections.push({name:(current ? "合并 · " : "新账本 · ") + target.name, lines});
      globalThis.TripLedger.summarize(target);
      if (target.endDate && target.startDate && target.endDate < target.startDate) throw new Error("合并后旅行日期冲突，未写入任何记录。");
    }
    if (!positions.has(next.activeId)) next.activeId = incoming.activeId || next.trips[0]?.id || null;
    return {next, counts, sections};
  }

  function review({counts, sections}, share) {
    const sheet = $("merge-sheet");
    const info = share ? "轻量分享第 " + share.part + " / " + share.parts + " 份。请核对同行人编号。" : "";
    $("merge-summary").textContent = info + " 新账本 " + counts.books + " 本，新增 " + counts.added +
      " 项，相同 " + counts.unchanged + " 项，冲突 " + counts.conflicts + " 项。";
    const host = $("merge-details");
    host.replaceChildren();
    for (const {name, lines} of sections) {
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = name + " · " + lines.length + " 项差异";
      details.append(summary, document.createTextNode(lines.join("\n")));
      details.open = sections.length === 1 && lines.length > 0;
      host.append(details);
    }
    $("merge-confirm").disabled = !counts.added;
    sheet.returnValue = "";
    sheet.showModal();
    return new Promise(resolve => sheet.addEventListener("close", () => {
      host.replaceChildren();
      resolve(sheet.returnValue === "merge" && counts.added > 0);
    }, {once:true}));
  }

  async function thumbnail(url) {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 480 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const result = globalThis.TravelReceipts.normalize(canvas.toDataURL("image/jpeg", 0.72));
    if (!result) throw new Error("有凭证无法压缩，请取消勾选该图片后重试。");
    return result;
  }

  function openShare(trip) {
    const sheet = $("share-sheet"), files = $("share-files"), images = $("share-images");
    const create = $("share-create"), status = $("share-status"), pictures = $("share-pictures");
    const urls = [], choices = [];
    let closed = false;
    function clear() {
      for (const url of urls.splice(0)) URL.revokeObjectURL(url);
      files.replaceChildren();
      status.textContent = "";
    }
    pictures.open = false;
    const total = trip.expenses.reduce((n,e) => n + (e.receiptImages?.length || 0), 0);
    pictures.hidden = !total;
    $("share-count").textContent = "可选凭证缩略图 · 共 " + total + " 张，默认不带图";
    pictures.ontoggle = () => {
      if (!pictures.open || choices.length) return;
      for (const expense of trip.expenses) {
        for (const [index, url] of (expense.receiptImages || []).entries()) {
          const label = document.createElement("label"), input = document.createElement("input");
          const image = document.createElement("img");
          image.alt = "凭证 " + (index + 1);
          image.loading = "lazy";
          image.src = globalThis.TravelReceipts.normalize(url);
          input.type = "checkbox";
          input.onchange = clear;
          label.append(input, image, document.createTextNode(expense.title + " · 已确认遮挡"));
          images.append(label);
          choices.push({input, id:expense.id, url});
        }
      }
    };
    create.disabled = false;
    create.onclick = async () => {
      clear();
      create.disabled = images.inert = true;
      status.textContent = "正在生成分享文件…";
      try {
        const selected = new Map();
        let count = 0;
        for (const {input,id,url} of choices) {
          if (!input.checked) continue;
          if (!selected.has(id)) selected.set(id, []);
          selected.get(id).push(await thumbnail(url));
          if (closed) return;
          count++;
        }
        const parts = shareFiles(trip, selected);
        status.textContent = trip.expenses.length + " 笔支出，" + (trip.payments?.length || 0) + " 笔转账，" +
          count + " 张缩略图。请逐份下载并发送，收件人需逐份导入。";
        for (const [i, blob] of parts.entries()) {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          urls.push(a.href);
          a.download = "去旅行吧-分享-" + (i+1) + "-共" + parts.length + "份.json";
          a.textContent = "下载第 " + (i+1) + " / " + parts.length + " 份 · " + Math.ceil(blob.size/1000) + " KB";
          a.className = "button tonal";
          files.append(a);
        }
      } catch (error) {
        if (!closed) status.textContent = "未生成文件。" + error.message;
      } finally {
        if (!closed) create.disabled = images.inert = false;
      }
    };
    sheet.addEventListener("close", () => {
      closed = true;
      clear();
      images.replaceChildren();
      images.inert = false;
      pictures.ontoggle = create.onclick = null;
    }, {once:true});
    sheet.showModal();
  }

  globalThis.TripExchange = Object.freeze({plan, equal, review, openShare, shareFiles});
})();
