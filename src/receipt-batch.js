(() => {
  "use strict";

  const maxPhotos = 12;
  const scanGroup = 4;
  const money = new Intl.NumberFormat("zh-CN", {style: "currency", currency: "CNY", currencyDisplay: "narrowSymbol"});
  let sheet;
  let controls;
  let active;

  function tell(message = "", error = false) {
    const element = error ? controls.error : controls.status;
    element.textContent = message;
    element.hidden = !message;
  }

  function isActive(session) {
    return active === session && sheet.open;
  }

  function currentExpenses(session) {
    try {
      const trip = session.getTrip();
      return trip?.id === session.tripId ? [...trip.expenses].sort((a, b) => (b.date || "").localeCompare(a.date || "")) : null;
    } catch {
      return null;
    }
  }

  function expenseLabel(expense) {
    return [expense.title, money.format(expense.amountCents / 100), expense.date].filter(Boolean).join(" · ");
  }

  function evidenceLabel(evidence) {
    return evidence.slice(0, 2).map(({amountCents, date, title, place}) => [
      Number.isSafeInteger(amountCents) && amountCents > 0 ? money.format(amountCents / 100) : "",
      date, title || place
    ].filter(Boolean).join(" · ")).filter(Boolean).join(" / ");
  }

  function unavailable(expense, row, session) {
    if (!expense) return "该笔支出已找不到";
    const photos = Array.isArray(expense.receiptImages) ? expense.receiptImages : [];
    if (photos.includes(row.image)) return "已有这张照片";
    const reserved = session.rows.filter((entry) => entry !== row && entry.expenseId === expense.id).length;
    return photos.length + reserved >= globalThis.TravelReceipts.maxPerExpense ? "凭证已满" : "";
  }

  function updateRow(row, expenses, session) {
    const options = [new Option("选择对应支出", "")];
    const selected = expenses.find(({id}) => id === row.expenseId);
    const conflict = row.expenseId ? unavailable(selected, row, session) : "";
    if (row.expenseId && !selected) options.push(new Option("该笔支出已找不到", row.expenseId));
    const byId = new Map(expenses.map((expense) => [expense.id, expense]));
    const promoted = new Set([row.preferred, ...row.candidates]);
    const ranked = [...[...promoted].map((id) => byId.get(id)).filter(Boolean), ...expenses.filter(({id}) => !promoted.has(id))];
    for (const expense of ranked) {
      const reason = unavailable(expense, row, session);
      const suggestion = row.preferred === expense.id ? "建议 · " : row.candidates.includes(expense.id) ? "可能 · " : "";
      const option = new Option(`${suggestion}${expenseLabel(expense)}${reason ? `（${reason}）` : ""}`, expense.id);
      option.disabled = Boolean(reason) && expense.id !== row.expenseId;
      options.push(option);
    }
    const existing = row.select.options;
    if (existing.length !== options.length || options.some((option, index) =>
      option.text !== existing[index].text || option.value !== existing[index].value || option.disabled !== existing[index].disabled)) {
      row.select.replaceChildren(...options);
    }
    row.select.value = row.expenseId;
    row.select.disabled = session.busy === "save";
    row.select.setAttribute("aria-invalid", String(Boolean(conflict)));
    row.remove.disabled = Boolean(session.busy);
    row.preview.disabled = session.busy === "save";
    row.evidenceText.textContent = row.evidence?.length ? evidenceLabel(row.evidence) : "";
    row.evidenceText.hidden = !row.evidenceText.textContent;

    let guidance = "";
    if (conflict) guidance = `${conflict}，请重新选择。`;
    else if (!expenses.length) guidance = "当前没有可选的支出。";
    else if (row.evidence && row.preferred) guidance = "找到了建议匹配，请核对账目。";
    else if (row.evidence && row.candidates.length > 1) guidance = `有 ${row.candidates.length} 笔可能的支出，请核对后选择。`;
    else if (row.evidence?.length) guidance = "暂未找到明确匹配，请手动选择。";
    else if (row.evidence) guidance = "没有读到可用于匹配的信息，请查看照片。";
    row.guidance.textContent = guidance;
    row.guidance.hidden = !guidance;
    return Boolean(conflict);
  }

  function sync(session) {
    const expenses = currentExpenses(session);
    const selected = session.rows.filter((row) => row.expenseId).length;
    const online = navigator.onLine !== false;
    const recognizer = globalThis.TravelReceiptRecognizer;
    const available = online && recognizer?.available();
    const saving = session.busy === "save";
    let conflict = false;
    for (const row of session.rows) if (updateRow(row, expenses || [], session)) conflict = true;

    controls.count.textContent = selected ? `已选 ${selected} / ${session.rows.length} 张` : `${session.rows.length} / ${maxPhotos} 张照片`;
    controls.save.textContent = saving ? "正在保存…" : selected ? `保存 ${selected} 张凭证` : "保存凭证";
    controls.save.disabled = !selected || Boolean(session.busy) || !expenses || conflict;
    controls.add.disabled = Boolean(session.busy) || session.rows.length >= maxPhotos || !expenses?.length;
    controls.scan.disabled = Boolean(session.busy) || !session.rows.length || !available || !expenses?.length;
    controls.stop.hidden = session.busy !== "scan";
    controls.list.hidden = !session.rows.length;
    for (const button of sheet.querySelectorAll("[data-close]")) button.disabled = saving;
    if (saving) sheet.setAttribute("aria-busy", "true");
    else sheet.removeAttribute("aria-busy");
    controls.availability.textContent = !expenses ? "这趟旅行暂时无法读取，请重新打开。"
      : !expenses.length ? "记下第一笔支出后，可以为它添加凭证。"
      : !online ? "当前离线，可以手动选择支出。"
      : !available ? "可手动匹配。到设置配置支持图片的 AI 接口后，也能识别截图。" : "";
    controls.availability.hidden = !controls.availability.textContent;
    sheet.dataset.dirty = session.rows.length || session.busy ? "1" : "";
  }

  function addRow(session, image) {
    const number = ++session.sequence;
    const label = `凭证照片 ${number}`;
    const node = document.createElement("li");
    node.className = "receipt-batch-row";
    node.innerHTML = `<button type="button" class="receipt-batch-preview"><img loading="lazy" decoding="async" alt=""></button>
      <div class="receipt-batch-details">
        <div class="receipt-batch-row-head"><label class="receipt-batch-label"></label><button type="button" class="button quiet receipt-batch-remove">移除</button></div>
        <select class="receipt-batch-select"></select>
        <p class="receipt-batch-evidence" hidden></p><p class="hint receipt-batch-guidance" hidden></p>
      </div>`;
    const select = node.querySelector("select");
    select.id = `receipt-batch-choice-${number}`;
    const name = node.querySelector("label");
    name.htmlFor = select.id;
    name.textContent = label;
    const guidance = node.querySelector(".receipt-batch-guidance");
    guidance.id = `receipt-batch-guide-${number}`;
    select.setAttribute("aria-describedby", guidance.id);
    const preview = node.querySelector(".receipt-batch-preview");
    preview.setAttribute("aria-label", `查看${label}`);
    preview.querySelector("img").src = image;
    preview.addEventListener("click", () => session.openPhoto(image, label));
    const remove = node.querySelector(".receipt-batch-remove");
    remove.setAttribute("aria-label", `移除${label}`);
    const row = {image, expenseId: "", manual: false, candidates: [], preferred: "", evidence: null, node, select, remove, preview,
      guidance, evidenceText: node.querySelector(".receipt-batch-evidence")};
    select.addEventListener("change", () => {
      row.expenseId = select.value;
      row.manual = true;
      tell("", true);
      sync(session);
    });
    remove.addEventListener("click", () => {
      const index = session.rows.indexOf(row);
      session.rows.splice(index, 1);
      node.remove();
      tell();
      tell("", true);
      sync(session);
      (session.rows[index]?.remove || session.rows.at(-1)?.remove || controls.add).focus({preventScroll: true});
    });
    session.rows.push(row);
    controls.list.append(node);
  }

  async function selectPhotos() {
    const files = Array.from(controls.input.files);
    controls.input.value = "";
    const session = active;
    if (!session || !isActive(session) || session.busy || !files.length) return;
    if (files.length > maxPhotos - session.rows.length) {
      tell(`一次最多处理 ${maxPhotos} 张。还可选择 ${maxPhotos - session.rows.length} 张。`, true);
      return;
    }

    session.busy = "prepare";
    const notices = new Set();
    tell("", true);
    tell("正在准备凭证照片…");
    sync(session);
    for (const file of files) {
      let image;
      try { image = await globalThis.TravelReceipts.prepare(file); }
      catch (error) { notices.add(error?.message || "无法读取一张照片，请换一张再试。"); }
      if (!isActive(session)) return;
      if (!image) continue;
      if (session.rows.some((row) => row.image === image)) notices.add("已跳过相同的照片。");
      else addRow(session, image);
    }
    session.busy = "";
    tell([...notices].join(" "));
    sync(session);
  }

  function applyEvidence(row, evidence, expenses, session) {
    row.evidence = Array.isArray(evidence) ? evidence : [];
    const {preferredId, candidateIds} = globalThis.TravelReceiptMatch.suggest(row.evidence, expenses);
    row.preferred = preferredId || "";
    row.candidates = Array.isArray(candidateIds) ? candidateIds : [];
    if (!row.expenseId && !row.manual && row.preferred
      && !unavailable(expenses.find(({id}) => id === row.preferred), row, session)) row.expenseId = row.preferred;
  }

  async function recognize() {
    const session = active;
    const recognizer = globalThis.TravelReceiptRecognizer;
    if (!session || !isActive(session) || session.busy || !session.rows.length
      || navigator.onLine === false || !recognizer?.available()) return;
    const destination = recognizer.destination();
    if (!destination) return;
    if (!confirm(`将把 ${session.rows.length} 张凭证照片发送到 ${destination} 识别。服务商可能按量计费。现在发送吗？`)) return;

    const controller = new AbortController();
    session.controller = controller;
    session.busy = "scan";
    tell("", true);
    const rows = [...session.rows];
    let completed = 0;
    try {
      sync(session);
      for (let index = 0; index < rows.length; index += scanGroup) {
        if (recognizer.destination() !== destination) throw new Error("AI 接口已更改，请重新确认后再识别。");
        const group = rows.slice(index, index + scanGroup);
        tell(`正在识别 ${index + 1}–${index + group.length} / ${rows.length} 张照片…`);
        const results = await recognizer.scan(group.map(({image}) => image), {signal: controller.signal});
        if (!isActive(session) || controller.signal.aborted) return;
        const expenses = currentExpenses(session);
        if (!expenses) throw new Error("这趟旅行暂时无法读取，请重新打开。");
        group.forEach((row, offset) => applyEvidence(row, results[offset], expenses, session));
        completed += group.length;
        sync(session);
      }
      tell("识别完成，请核对每张照片对应的支出。");
    } catch (error) {
      if (isActive(session) && !controller.signal.aborted) {
        tell(completed ? `已识别前 ${completed} 张，可核对这些建议并手动匹配其余照片。` : "可继续手动选择对应支出。");
        tell(error?.message || "这次识别未完成。", true);
      }
    } finally {
      if (isActive(session)) {
        session.controller = null;
        session.busy = "";
        if (controller.signal.aborted) tell("已停止等待，照片和已选支出仍可核对。");
        sync(session);
      }
    }
  }

  async function save(event) {
    event.preventDefault();
    const session = active;
    if (!session || !isActive(session) || session.busy) return;
    tell("", true);
    const expenses = currentExpenses(session);
    if (!expenses) return tell("这趟旅行暂时无法读取，请重新打开。", true);
    const selected = session.rows.filter(({expenseId}) => expenseId);
    if (!selected.length) return;
    if (selected.some((row) => unavailable(expenses.find(({id}) => id === row.expenseId), row, session))) {
      sync(session);
      return tell("有凭证需要重新选择对应的支出。", true);
    }
    const skipped = session.rows.length - selected.length;
    const note = skipped ? `还有 ${skipped} 张未选支出，本次会跳过，原照片仍在设备中。` : "";
    if (!confirm(`保存这 ${selected.length} 张凭证照片？${note}`)) return;
    const assignments = selected.map(({expenseId, image}) => ({expenseId, image}));
    session.busy = "save";
    sync(session);
    try {
      const saved = await session.commit(assignments, controls.error);
      if (!isActive(session)) return;
      if (saved) {
        sheet.dataset.dirty = "";
        sheet.close();
      } else if (controls.error.hidden) {
        tell("凭证暂时没有保存，请再试一次。", true);
      }
    } catch {
      if (isActive(session) && controls.error.hidden) tell("凭证暂时没有保存，请再试一次。", true);
    } finally {
      session.busy = "";
      if (isActive(session)) sync(session);
    }
  }

  function ensureSheet() {
    if (sheet) return;
    sheet = document.createElement("dialog");
    sheet.className = "sheet receipt-batch-sheet";
    sheet.id = "receipt-batch-sheet";
    sheet.setAttribute("aria-labelledby", "receipt-batch-title");
    sheet.innerHTML = `<form>
      <div class="sheet-head"><h2 id="receipt-batch-title">批量补凭证</h2>
        <button type="button" class="button icon-button quiet" data-close aria-label="关闭">×</button></div>
      <div class="sheet-body">
        <p class="hint">选取付款截图，再为每张照片选择对应的支出。</p>
        <div class="receipt-batch-tools">
          <button type="button" class="button tonal" id="receipt-batch-add" autofocus>选择照片</button>
          <button type="button" class="button quiet" id="receipt-batch-scan">AI 识别匹配</button>
          <button type="button" class="button quiet" id="receipt-batch-stop" hidden>停止识别</button>
        </div>
        <input type="file" id="receipt-batch-input" accept="image/*" multiple hidden>
        <p class="hint" id="receipt-batch-availability" hidden></p>
        <p class="hint" id="receipt-batch-status" role="status" hidden></p>
        <ul class="receipt-batch-list" id="receipt-batch-list" hidden></ul>
        <p class="form-error" id="receipt-batch-error" role="alert" hidden></p>
      </div>
      <div class="sheet-actions receipt-batch-actions">
        <p class="hint" id="receipt-batch-count" aria-live="polite"></p>
        <button type="button" class="button quiet" data-close>取消</button>
        <button type="submit" class="button primary" id="receipt-batch-save">保存凭证</button>
      </div></form>`;
    controls = Object.fromEntries(["add", "scan", "stop", "input", "availability", "status", "list", "error", "count", "save"]
      .map((name) => [name, sheet.querySelector(`#receipt-batch-${name}`)]));
    document.body.append(sheet);

    controls.add.addEventListener("click", () => controls.input.click());
    controls.input.addEventListener("change", selectPhotos);
    controls.scan.addEventListener("click", recognize);
    controls.stop.addEventListener("click", () => active?.controller?.abort());
    sheet.querySelector("form").addEventListener("submit", save);
    sheet.addEventListener("cancel", (event) => {
      if (active?.busy === "save" || (sheet.dataset.dirty && !confirm("离开后，这次填写的内容不会保存。要关闭吗？"))) event.preventDefault();
    });
    sheet.addEventListener("close", () => {
      if (sheet.open) return;
      active?.controller?.abort();
      active = null;
      sheet.dataset.dirty = "";
      sheet.removeAttribute("aria-busy");
      controls.list.replaceChildren();
      controls.input.value = "";
    });
    for (const event of ["online", "offline"]) window.addEventListener(event, () => {
      if (active && sheet.open) sync(active);
    });
  }

  function open({trip, getTrip, commit, openPhoto} = {}) {
    if (!trip?.id || typeof getTrip !== "function" || typeof commit !== "function" || typeof openPhoto !== "function") return false;
    ensureSheet();
    if (sheet.open || active?.busy === "save") return false;
    active?.controller?.abort();
    active = {tripId: trip.id, getTrip, commit, openPhoto, rows: [], sequence: 0, busy: "", controller: null};
    controls.list.replaceChildren();
    controls.input.value = "";
    tell();
    tell("", true);
    sync(active);
    sheet.showModal();
    sheet.scrollTop = 0;
    return true;
  }

  globalThis.TravelReceiptBatch = Object.freeze({open});
})();
