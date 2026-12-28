(() => {
  "use strict";

  const format = "qingji-trip-backup";
  const schemaVersion = 1;
  const shareSchemaVersion = 2;
  const maxBytes = 64 * 1024 * 1024;
  const maxExpenseCents = 99_999_999_999;
  const badData = "备份数据不完整或已损坏，请重新导出备份。";
  const badDates = "备份中的日期无效，请重新导出备份。";
  const badMembers = "备份中的同行人或分摊关系无效，请重新导出备份。";
  const badCover = "备份中的封面照片无效，请重新导出备份。";
  const badReceipts = "备份中的支出凭证照片无效，请重新导出备份。";
  const tooLarge = "备份文件超过 64 MB，暂时无法处理。";

  function check(condition, message = badData) {
    if (!condition) throw new Error(message);
  }

  function object(value) {
    check(value !== null && typeof value === "object" && !Array.isArray(value));
    return value;
  }

  function text(value, required = false) {
    check(typeof value === "string" && (!required || Boolean(value.trim())));
    return value;
  }

  function identifier(value) {
    check(typeof value === "string" && value.length <= 256 && Boolean(value.trim())
      && !/[\u0000-\u001f\u007f<>"'`]/.test(value)
      && !["__proto__", "prototype", "constructor"].includes(value));
    return value;
  }

  function calendarDate(value) {
    check(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
      && !value.startsWith("0000-"), badDates);
    const date = new Date(`${value}T00:00:00Z`);
    check(Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value, badDates);
    return value;
  }

  function optionalDate(value) {
    return value === "" ? value : calendarDate(value);
  }

  function time(value) {
    check(typeof value === "string" && (value === ""
      || /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?$/.test(value)), badDates);
    return value;
  }

  function link(value) {
    const address = text(value);
    if (!address) return address;
    let url;
    try { url = new URL(address); } catch { /* Invalid URL. */ }
    check(url && (url.protocol === "https:" || url.protocol === "http:"), "备份中的参考链接无效，请重新导出备份。");
    return address;
  }

  function flag(value) {
    check(typeof value === "boolean");
    return value;
  }

  function cover(value) {
    const url = globalThis.TravelCover?.photoUrl(value);
    check(url, badCover);
    return url;
  }

  function receiptImages(value) {
    check(Array.isArray(value), badReceipts);
    const images = globalThis.TravelReceipts?.normalizeList(value);
    check(images, badReceipts);
    return images;
  }

  function list(value, normalize) {
    check(Array.isArray(value));
    return value.map(normalize);
  }

  function uniqueIds(items) {
    const ids = new Set(items.map((item) => item.id));
    check(ids.size === items.length);
    return ids;
  }

  function copyOptional(source, target, fields) {
    for (const [key, normalize] of fields) {
      if (source[key] != null) target[key] = normalize(source[key]);
    }
    return target;
  }

  function normalizeMember(value) {
    const member = object(value);
    return {id: identifier(member.id), name: text(member.name, true)};
  }

  function normalizePlan(value) {
    const plan = object(value);
    return copyOptional(plan, {id: identifier(plan.id), title: text(plan.title, true)}, [
      ["date", optionalDate], ["time", time], ["kind", text], ["place", text],
      ["notes", text], ["restaurantId", identifier]
    ]);
  }

  function normalizeRestaurant(value) {
    const restaurant = object(value);
    return copyOptional(restaurant, {id: identifier(restaurant.id), name: text(restaurant.name, true)}, [
      ["city", text], ["address", text], ["dishes", text], ["notes", text], ["link", link], ["visited", flag]
    ]);
  }

  function normalizeExpense(value, members) {
    const expense = object(value);
    const {amountCents} = expense;
    check(Number.isSafeInteger(amountCents) && amountCents > 0 && amountCents <= maxExpenseCents,
      "备份中的支出金额无效，请重新导出备份。");
    const payerId = identifier(expense.payerId);
    const participantIds = list(expense.participantIds, identifier);
    check(members.has(payerId) && participantIds.length > 0
      && new Set(participantIds).size === participantIds.length && participantIds.every((id) => members.has(id)), badMembers);
    const normalized = copyOptional(expense, {
      id: identifier(expense.id), title: text(expense.title, true), amountCents, payerId, participantIds,
      date: calendarDate(expense.date), category: text(expense.category), place: text(expense.place)
    }, [["restaurantId", identifier], ["itineraryId", identifier]]);
    if (expense.scope !== undefined) {
      check(["trip", "node", "common"].includes(expense.scope), "支出归属无效，请检查备份。");
      normalized.scope = expense.scope;
    }
    if (Object.hasOwn(expense, "receiptImages")) normalized.receiptImages = receiptImages(expense.receiptImages);
    return normalized;
  }

  function normalizeTrip(value) {
    const trip = object(value);
    const members = list(trip.members, normalizeMember);
    const memberIds = uniqueIds(members);
    check(members.length > 0 && new Set(members.map((member) => member.name)).size === members.length, badMembers);
    let totalCents = 0;
    const expenses = list(trip.expenses, (value) => {
      const expense = normalizeExpense(value, memberIds);
      totalCents += expense.amountCents;
      check(Number.isSafeInteger(totalCents), "备份中的旅行总金额超出计算范围。");
      return expense;
    });
    uniqueIds(expenses);

    const normalized = copyOptional(trip, {
      id: identifier(trip.id), name: text(trip.name, true), members, expenses
    }, [["link", link], ["startDate", optionalDate], ["endDate", optionalDate], ["isDemo", flag], ["coverPhoto", cover]]);
    check(!normalized.startDate || !normalized.endDate || normalized.endDate >= normalized.startDate, badDates);

    if (trip.budgetCents !== undefined) normalized.budgetCents = trip.budgetCents;
    if (trip.payments !== undefined) {
      normalized.payments = list(trip.payments, (value) => {
        const {id, fromId, toId, amountCents, date} = object(value);
        return {id: identifier(id), fromId: identifier(fromId), toId: identifier(toId), amountCents, date};
      });
    }
    if (normalized.budgetCents !== undefined || normalized.payments !== undefined) {
      // Reuse the live ledger's checks for payment identifiers, members, dates, cents and overflow.
      globalThis.TripLedger.summarize(normalized);
    }
    if (trip.itinerary != null) {
      normalized.itinerary = list(trip.itinerary, normalizePlan);
      uniqueIds(normalized.itinerary);
    }
    if (trip.restaurants != null) {
      normalized.restaurants = list(trip.restaurants, normalizeRestaurant);
      uniqueIds(normalized.restaurants);
    }
    // Source arrangements and restaurants may legitimately have been removed after an expense was recorded.
    return normalized;
  }

  function normalizeState(input) {
    const state = object(input);
    check(state.version === 1);
    const trips = list(state.trips, normalizeTrip);
    const tripIds = uniqueIds(trips);
    const activeId = state.activeId == null ? trips[0]?.id ?? null : identifier(state.activeId);
    check(activeId === null || tripIds.has(activeId));
    return {version: 1, trips, activeId};
  }

  // Keep JSON data lossless even if a file is later embedded in an HTML document.
  function encode(value, indent) {
    return JSON.stringify(value, null, indent).replace(/[<>&\u2028\u2029]/g,
      ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  }

  function download(state) {
    const data = normalizeState(state);
    const now = new Date();
    const exportedAt = now.toISOString();
    const contents = encode({format, schemaVersion, exportedAt, data}, 2);
    const blob = new Blob([contents], {type: "application/json;charset=utf-8"});
    check(blob.size <= maxBytes, tooLarge);

    const localDate = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((part) => String(part).padStart(2, "0")).join("-");
    const filename = `去旅行吧-备份-${localDate}.json`;
    const anchor = document.createElement("a");
    const url = URL.createObjectURL(blob);
    anchor.href = url;
    anchor.download = filename;
    try {
      document.body.append(anchor);
      anchor.click();
    } finally {
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    return filename;
  }

  async function read(file) {
    check(file && typeof file.text === "function" && Number.isSafeInteger(file.size) && file.size >= 0, "请选择一个 JSON 备份文件。");
    check(file.size > 0, "备份文件是空的，请重新选择。");
    check(file.size <= maxBytes, tooLarge);
    let raw;
    let parsed;
    try { raw = await file.text(); } catch { throw new Error("无法读取备份文件，请重新选择后再试。"); }
    try { parsed = JSON.parse(raw.replace(/^\uFEFF/, "")); } catch { throw new Error("无法解析这个 JSON 文件，请选择完整的备份。"); }
    check(parsed?.format === format, "请选择由「去旅行吧」导出的 JSON 备份。");
    const isShare = parsed.mode === "share";
    if (isShare) {
      check(parsed.schemaVersion === shareSchemaVersion, "暂不支持这个分享版本，请更新「去旅行吧」后再试。");
    } else {
      check(parsed.mode === undefined, "暂不支持这个备份类型，请更新「去旅行吧」后再试。");
      check(parsed.schemaVersion === schemaVersion, "暂不支持这个备份版本，请更新「去旅行吧」后再试。");
    }
    check(typeof parsed.exportedAt === "string" && Number.isFinite(Date.parse(parsed.exportedAt)));
    const state = normalizeState(parsed.data);
    if (isShare) {
      check(file.size <= 1500000 && state.trips.length === 1);
      check(Number.isSafeInteger(parsed.part) && Number.isSafeInteger(parsed.parts)
        && parsed.part > 0 && parsed.parts >= parsed.part);
      state.share = {part: parsed.part, parts: parsed.parts};
    }
    const verifiedReceipts = new Set();
    for (const {coverPhoto, expenses} of state.trips) {
      if (coverPhoto) check(await globalThis.TravelCover.canDecode(coverPhoto), badCover);
      for (const expense of expenses) {
        for (const url of expense.receiptImages || []) {
          if (verifiedReceipts.has(url)) continue;
          check(await globalThis.TravelReceipts.canDecode(url), badReceipts);
          verifiedReceipts.add(url);
        }
      }
    }
    return state;
  }

  globalThis.TravelBackup = Object.freeze({download, read, encode, normalizeState, format, schemaVersion, shareSchemaVersion});
})();
