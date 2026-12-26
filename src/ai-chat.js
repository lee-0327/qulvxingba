(() => {
  "use strict";

  const get = (id) => document.getElementById(id);
  const dialog = get("ai-sheet");
  const text = get("ai-text");
  const messages = get("ai-messages");
  const attachments = get("ai-attachments");
  const settings = get("ai-connection");
  const options = dialog.querySelector(".ai-options");
  const modeSelect = get("ai-mode");
  const autoRecord = get("ai-auto-record");
  const parking = get("ai-parking");
  const client = globalThis.TravelAIClient;
  const imageTools = globalThis.TravelAIImages;
  const historyStore = globalThis.TravelAIHistory;
  const categories = globalThis.TravelCategories;
  const historySheet = get("ai-history-sheet");
  const emptyArt = "__AI_EMPTY_ART__";
  const modeByKind = { itinerary: "itinerary", restaurant: "restaurants", expense: "ledger" };
  const descriptions = {
    auto: ["发来车票、餐厅或付款截图，我会区分要记入行程、餐厅还是账单。"],
    itinerary: ["发来车票、行程截图或一句话，我会整理成可核对的安排。", "行程"],
    restaurants: ["发来餐厅截图或说出想吃的店，我会整理店名、地址和菜品。", "餐厅"],
    ledger: ["发来付款截图或一句话，我会整理支出。核对后就可以按垫付人和分摊人保存。", "支出"]
  };
  const sessions = new Map();
  const maxImages = imageTools.maxImages;
  const autoRecordKey = "go-travel-ai-auto-record-v1";
  const modeKey = "go-travel-ai-mode-v1";
  const voiceKey = "go-travel-ai-voice-v1";
  const transcriptionKey = "go-travel-ai-transcription-model-v1";
  const appleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const imageLabels = {
    identified: "已识别", needs_review: "待核对", not_transaction: "未发现可记内容", unreadable: "未能识别"
  };
  let active;
  let host;
  let settingsHost;
  let config;
  let inputMode = "image";
  let approvedConfig;
  let connectionGeneration = 0;
  let request;
  let savingAutomatically = false;
  let ledgerAction = false;
  let recognition;
  let recording;
  let preparing = false;
  let viewportFrame = 0;
  let viewportSettleTimer;
  let restingHeight = 0;
  let layoutWidth = 0;
  let focusScrollY = null;

  function remember(key, value) {
    try { localStorage.setItem(key, value); } catch { /* Use the selected option for the current page. */ }
  }

  function preference(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  const rememberedMode = preference(modeKey);
  let preferredMode = Object.hasOwn(descriptions, rememberedMode) ? rememberedMode : "auto";
  let preferredVoice = preference(voiceKey) === "provider" ? "provider" : "browser";
  let transcriptionModel = (preference(transcriptionKey) || "").slice(0, 150);

  if (autoRecord) {
    try { autoRecord.checked = localStorage.getItem(autoRecordKey) !== "off"; }
    catch { /* The current choice remains available when local storage is blocked. */ }
    autoRecord.addEventListener("change", () => {
      try { localStorage.setItem(autoRecordKey, autoRecord.checked ? "on" : "off"); }
      catch { /* The current choice applies until this page closes. */ }
    });
  }

  function status(id, message = "", {error = false} = {}) {
    const node = get(id);
    node.textContent = message;
    node.hidden = !message;
    if (error) node.dataset.type = "error";
    else delete node.dataset.type;
  }

  function addText(parent, className, value, tag = "p") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = value;
    parent.append(node);
    return node;
  }

  function image(parent, source, label) {
    const node = document.createElement("img");
    node.src = source;
    node.alt = label;
    parent.append(node);
  }

  function summarize(action) {
    if (action.kind === "restaurant") return [action.city, action.address, action.dishes].filter(Boolean).join(" · ");
    if (action.kind === "itinerary") return [action.date, action.time, action.place].filter(Boolean).join(" · ");
    return [action.amountCents != null ? `¥${(action.amountCents / 100).toFixed(2)}` : "金额待核对", action.date, action.category].filter(Boolean).join(" · ");
  }

  function headingForDay(date) {
    if (!date) return "日期待补充";
    const { startDate, endDate } = active.trip || {};
    if (!startDate || !endDate || date < startDate || date > endDate) return date;
    const elapsed = Date.parse(date) - Date.parse(startDate);
    return Number.isFinite(elapsed) ? `${date} · 第 ${elapsed / 86400000 + 1} 天` : date;
  }

  function actionGroups(actions) {
    const days = new Map();
    const pending = new Map();
    for (const action of actions) {
      if (action.kind !== "itinerary") continue;
      const group = action.date ? days : pending;
      const label = action.date || action.dateLabel || "";
      if (!group.has(label)) group.set(label, []);
      group.get(label).push(action);
    }
    const byTime = (a, b) => (a.time || "99:99").localeCompare(b.time || "99:99");
    const groups = [...days.keys()].sort().map((date) => ({title: headingForDay(date), actions: days.get(date).sort(byTime)}));
    const pendingLabels = [...pending.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }));
    for (const label of pendingLabels) groups.push({title: `${label} · 日期待补充`, actions: pending.get(label).sort(byTime)});
    if (pending.has("")) groups.push({title: "日期待补充", actions: pending.get("").sort(byTime)});
    for (const [kind, title] of [["restaurant", "餐厅"], ["expense", "支出"]]) {
      const matching = actions.filter((action) => action.kind === kind);
      if (matching.length) groups.push({title, actions: matching});
    }
    return groups;
  }

  function recordedExpense(id) {
    return active.trip?.expenses?.find((expense) => expense.id === id);
  }

  function draftState(entry, action) {
    const index = entry.actions.indexOf(action);
    const automatic = entry.autoSaved?.find((record) => record.index === index);
    const expense = automatic && recordedExpense(automatic.id);
    return {expense, saved: Boolean(expense) || active.saved.has(action), removed: Boolean(automatic && !expense)};
  }

  function ledgerBusy() {
    return Boolean(request) || preparing || ledgerAction;
  }

  async function runLedgerAction(conversation, failure, action) {
    if (!host || active !== conversation || ledgerBusy()) return;
    const container = host;
    const isCurrent = () => host === container && active === conversation;
    ledgerAction = true;
    sync();
    try {
      await action(isCurrent);
    } catch {
      if (isCurrent()) status("ai-status", failure, {error: true});
    } finally {
      ledgerAction = false;
      sync();
    }
  }

  function addDraft(parent, entry, action) {
    const card = document.createElement("div");
    card.className = "ai-draft";
    const [, kind] = descriptions[modeByKind[action.kind]];
    const {expense, saved, removed} = draftState(entry, action);
    const visible = expense ? {...action, ...expense} : action;
    addText(card, "hint", expense ? "已记下" : saved ? `已记入${kind}` : removed ? "已撤销或删除" : `${kind}草稿`);
    addText(card, "", visible.title || visible.name || "名称待核对", "strong");
    const details = summarize(visible);
    if (details) addText(card, "hint", details);
    const source = [action.imageIndex ? `图片 ${action.imageIndex}` : "", action.date && action.dateLabel && action.dateLabel !== action.date ? `日期依据 ${action.dateLabel}` : ""]
      .filter(Boolean).join(" · ");
    if (source) addText(card, "hint ai-draft-source", source);
    if (action.kind === "itinerary" && action.date && active.trip?.startDate && active.trip.endDate
      && (action.date < active.trip.startDate || action.date > active.trip.endDate)) {
      addText(card, "hint ai-draft-source", "日期超出这趟旅行的范围，请核对。");
    }
    if (!saved && !removed && action.kind === "expense" && action.date && action.amountCents
      && active.trip?.expenses?.some((record) => record.date === action.date && record.amountCents === action.amountCents)) {
      addText(card, "hint ai-draft-source", "这笔支出可能已经记过，请核对后再保存。");
    }
    if (!saved) {
      const review = addText(card, "button tonal", removed ? "重新核对" : "核对并记下", "button");
      review.type = "button";
      review.dataset.aiLedgerAction = "";
      review.disabled = ledgerBusy();
      const conversation = active;
      const ref = action.kind === "expense" && entry.receiptRefs?.find(({index}) => entry.actions[index] === action);
      review.addEventListener("click", () => {
        runLedgerAction(conversation, "暂时无法打开这条草稿。请重试。", async (isCurrent) => {
          stopSpeech();
          const receipt = ref ? await historyStore.readReceipt(conversation.trip.id, ref.id) : null;
          if (!isCurrent() || !conversation.history.includes(entry) || conversation.saved.has(action)) return;
          if (ref && !receipt) status("ai-status", "这张截图凭证已无法读取，可在核对支出时手动添加。");
          if (document.activeElement === text) text.blur();
          await conversation.review(action, () => {
            conversation.saved.add(action);
            persist(conversation);
            if (host && active === conversation) renderConversation({preserveScroll: true});
          }, {receipt, isCurrent});
        });
      });
    } else if (expense && typeof active.editSavedExpense === "function") {
      const edit = addText(card, "button tonal", "修改", "button");
      edit.type = "button";
      edit.dataset.aiLedgerAction = "";
      edit.disabled = ledgerBusy();
      const conversation = active;
      edit.addEventListener("click", () => {
        runLedgerAction(conversation, "暂时无法打开这笔支出。请重试。", async (isCurrent) => {
          stopSpeech();
          if (document.activeElement === text) text.blur();
          await conversation.editSavedExpense(conversation.trip.id, expense.id, {isCurrent});
        });
      });
    }
    parent.append(card);
  }

  function addAutomaticRecord(parent, entry) {
    if (!entry.autoSaved?.length) return;
    const count = entry.autoSaved.filter(({id}) => recordedExpense(id)).length;
    const removed = entry.autoSaved.length - count;
    const banner = addText(parent, "ai-auto-recorded", "", "div");
    const text = [count ? `已记下 ${count} 笔。` : "", removed ? `${removed} 笔已撤销或删除。` : ""].join("");
    addText(banner, "", text);
    if (!count || removed || typeof entry.undo !== "function") return;
    const undo = addText(banner, "button quiet", "撤销", "button");
    undo.type = "button";
    undo.dataset.aiUndo = "";
    undo.dataset.aiLedgerAction = "";
    undo.disabled = ledgerBusy();
    const conversation = active;
    undo.addEventListener("click", () => {
      const failure = "暂时无法撤销。请在记账页核对这笔支出。";
      runLedgerAction(conversation, failure, async (isCurrent) => {
        if (!conversation.history.includes(entry) || typeof entry.undo !== "function") return;
        if (!await entry.undo()) {
          if (isCurrent()) status("ai-status", failure, {error: true});
          return;
        }
        entry.undo = undefined;
        if (host && active === conversation) {
          status("ai-status", "已撤销本次自动记下的支出。");
          renderConversation({preserveScroll: true});
        }
      });
    });
  }

  function renderImageResults(parent, entry) {
    if (!entry.imageResults?.length) return;
    const list = addText(parent, "ai-image-results", "", "ul");
    list.setAttribute("aria-label", "逐图识别结果");
    for (const result of entry.imageResults) {
      const row = addText(list, "ai-image-result", "", "li");
      row.dataset.state = result.status;
      row.dataset.resultImage = String(result.imageIndex);
      const linked = entry.actions.filter(({imageIndex}) => imageIndex === result.imageIndex);
      const states = linked.map((action) => draftState(entry, action));
      const saved = states.filter((state) => state.saved).length;
      const removed = states.filter((state) => state.removed && !state.saved).length;
      const pending = linked.length - saved - removed;
      const details = [saved ? `${saved} 项已记下` : "", pending ? `${pending} 项待核对` : "", removed ? `${removed} 项已撤销或删除` : ""].filter(Boolean);
      addText(row, "", [`图片 ${result.imageIndex} · ${imageLabels[result.status]}`, ...details].join(" · "), "strong");
      if (result.reason) addText(row, "hint", result.reason, "small");
    }
  }

  function displayMessage(entry) {
    const node = document.createElement("div");
    node.className = entry.user ? "ai-message ai-message-user" : "ai-message";
    if (entry.state) node.dataset.state = entry.state;
    if (entry.text) addText(node, "ai-message-text", entry.text);
    if (entry.images?.length) {
      const images = addText(node, "ai-message-images", "", "div");
      for (const [index, source] of entry.images.entries()) image(images, source, `已发送的图片 ${index + 1}`);
    }
    if (entry.user && entry.imageCount && !entry.images?.length) addText(node, "hint", `已发送 ${entry.imageCount} 张图片`);
    if (entry.highlights?.length) {
      const values = addText(node, "ai-answer-values", "", "dl");
      for (const {label, value, tone} of entry.highlights) {
        const row = addText(values, "ai-answer-value", "", "div");
        if (tone) row.dataset.tone = tone;
        const title = addText(row, "", label, "dt");
        if (categories.expenseNames.includes(label)) {
          row.dataset.tone = categories.tone(label);
          row.dataset.category = "";
          const icon = document.createElement("span");
          icon.className = "ai-answer-icon";
          icon.innerHTML = categories.mark(label);
          title.prepend(icon);
        }
        addText(row, "", value, "dd");
      }
    }
    if (globalThis.TripField && entry.open) {
      const member = entry.open.type === "member" && active.trip.members.find(item => item.id === entry.open.id);
      if (entry.open.type === "budget" || entry.open.type === "audit") {
        const budget = entry.open.type === "budget";
        const link = addText(node, "answer-details", budget ? "查看全团预算  ›" : "核对账单  ›", "button");
        link.type = "button";
        if (budget) link.dataset.action = "field-budget";
        else link.dataset.view = "audit";
      }
      if (member || entry.open.type === "settle") {
        const link = addText(node,"answer-details", member ? `查看${member.name}的最新对账单  ›` : "查看最新结算  ›", "button");
        link.type = "button";
        link.dataset.action = member ? "field-person" : "settle";
        if (member) link.dataset.id = member.id;
      }
    }
    if (entry.settingsAction) {
      const open = addText(node, "button tonal ai-message-link", "去设置", "button");
      open.type = "button";
      open.addEventListener("click", () => active?.openSettings?.());
    }
    addAutomaticRecord(node, entry);
    renderImageResults(node, entry);
    if (entry.actions?.length) {
      const list = document.createElement("div");
      list.className = "ai-drafts";
      for (const group of actionGroups(entry.actions)) {
        const section = document.createElement("section");
        section.className = "ai-draft-group";
        addText(section, "ai-draft-day", group.title, "h4");
        for (const action of group.actions) addDraft(section, entry, action);
        list.append(section);
      }
      node.append(list);
    }
    messages.append(node);
  }

  function nearLatest() {
    return messages.scrollHeight - messages.clientHeight - messages.scrollTop < 24;
  }

  function renderConversation({preserveScroll = false} = {}) {
    const scrollTop = messages.scrollTop;
    const followLatest = !preserveScroll || nearLatest();
    messages.replaceChildren();
    if (!active.history.length && !active.pending) {
      const empty = document.createElement("div");
      empty.className = "ai-empty";
      const artwork = document.createElement("img");
      artwork.className = "ai-empty-art";
      artwork.alt = "";
      artwork.decoding = "async";
      artwork.src = emptyArt;
      empty.append(artwork);
      const workshop = Boolean(globalThis.TripWorkshop);
      const field = Boolean(globalThis.TripField);
      const hint = inputMode === "text" ? "当前只用文字。需要发截图时，在设置中选择「文字与图片」。"
        : config ? descriptions[active.mode][0] : "配置 AI 接口后，可发车票、餐厅或付款截图。";
      addText(empty, "", active.trip ? (workshop ? "想查哪一笔？" : "记下旅途，也能随时查账") : "先选一趟旅行", "h3");
      addText(empty, "", !active.trip ? "先新建或恢复一趟旅行，再把截图整理进对应的账本。"
        : workshop ? "用本机账本算清分摊，断网也可以问。" : hint + "查账在本机完成，离线也能问。");
      if (active.trip) {
        const examples = document.createElement("div");
        examples.className = "ai-examples";
        const exampleText = {restaurants:"收藏这家米线店", ledger:"今天打车 36 元"}[active.mode] || "明早 9 点去古城";
        const questions = workshop ? [`${active.trip.members.at(-1)?.name || "每个人"}花了多少？`, "2 人分摊了多少？", "谁转给谁？", "预算还剩多少？", "哪些支出没凭证？", "下一站去哪？", "今天打车 36 元"]
          : [exampleText, "每个人花了多少？", "谁转给谁？", "哪些支出没凭证？"];
        for (const example of questions) {
          const button = addText(examples, "button tonal", example, "button");
          button.type = "button";
          button.addEventListener("click", () => {
            if (!active?.trip || ledgerBusy() || recording || recognition) return;
            if (text.value.trim() || active.images.length) return status("ai-status", "请先处理输入框里的内容。");
            // Shortcuts never enter the provider request path, even after a previous approval.
            if (field && (workshop || example !== exampleText)) {
              if (!answerLocally(active, userMessage(example, []))) status("ai-status", "本机暂时无法回答，请到记账页查看。");
              return;
            }
            text.value = active.text = example;
            text.focus({preventScroll: true});
            sync();
          });
        }
        empty.append(examples);
      }
      messages.append(empty);
    } else {
      for (const entry of active.history) displayMessage(entry);
      if (active.pending) {
        displayMessage(active.pending.user);
        displayMessage(active.pending.reply);
      }
    }
    messages.scrollTop = (active.history.length || active.pending) ? (followLatest ? messages.scrollHeight : scrollTop) : 0;
  }

  function renderAttachments() {
    attachments.replaceChildren();
    attachments.hidden = !active.images.length;
    active.images.forEach((source, index) => {
      const tile = document.createElement("div");
      tile.className = "ai-attachment";
      const segmentCount = source.frames.length > 1 ? `，已分成 ${source.frames.length} 段` : "";
      image(tile, source.preview, `待发送图片 ${index + 1}${segmentCount}`);
      if (source.frames.length > 1) addText(tile, "hint ai-image-segments", `${source.frames.length} 段`, "span");
      const remove = addText(tile, "button quiet", "×", "button");
      remove.type = "button";
      remove.setAttribute("aria-label", `移除图片 ${index + 1}`);
      remove.disabled = ledgerBusy();
      remove.addEventListener("click", () => {
        active.images.splice(index, 1);
        renderAttachments();
        sync();
      });
      attachments.append(tile);
    });
  }

  options.querySelector("summary").textContent = "识别、记账与语音";
  const voiceLabel = addText(options, "field ai-voice-setting", "", "label");
  addText(voiceLabel, "", "语音输入方式", "span");
  const voiceSelect = addText(voiceLabel, "", "", "select");
  voiceSelect.id = "ai-voice-method";
  voiceSelect.append(new Option("浏览器直接语音识别", "browser"), new Option("使用已配置接口转写（按需）", "provider"));
  voiceSelect.value = preferredVoice;
  addText(options, "hint", "聊天里的麦克风可直接转成文字。iPhone 上请允许 Safari 使用麦克风，并打开 Siri。");
  const modelLabel = addText(options, "field ai-voice-setting", "", "label");
  addText(modelLabel, "", "语音转写模型", "span");
  const voiceModel = addText(modelLabel, "", "", "input");
  voiceModel.type = "text";
  voiceModel.id = "ai-transcribe-model";
  voiceModel.maxLength = 150;
  voiceModel.autocomplete = "off";
  voiceModel.spellcheck = false;
  voiceModel.placeholder = "你的接口提供的转写模型 ID";
  voiceModel.value = transcriptionModel;
  const voicePrivacy = addText(options, "hint", "只使用你的当前接口。发送录音前会显示地址并请你确认，接口可能按量计费。转写结果可修改，录音只在本次操作中保留。");
  const syncVoiceSettings = () => {
    modelLabel.hidden = preferredVoice !== "provider";
    voicePrivacy.hidden = preferredVoice !== "provider";
  };
  syncVoiceSettings();
  voiceSelect.addEventListener("change", () => {
    preferredVoice = voiceSelect.value;
    remember(voiceKey, preferredVoice);
    syncVoiceSettings();
  });
  voiceModel.addEventListener("input", () => {
    transcriptionModel = voiceModel.value.trim();
    remember(transcriptionKey, transcriptionModel);
  });
  const payloadDetails = addText(options, "ai-payload-preview", "", "details");
  payloadDetails.id = "ai-payload-details";
  addText(payloadDetails, "", "查看本次发送内容", "summary");
  const payloadText = addText(payloadDetails, "field", "", "label");
  addText(payloadText, "", "本次文字", "span");
  const payloadContent = addText(payloadText, "", "", "textarea");
  payloadContent.readOnly = true;
  payloadContent.rows = 3;
  const payloadScope = addText(payloadDetails, "hint", "");

  function syncPayload() {
    if (!payloadDetails.open) return;
    payloadContent.value = text.value.trim();
    const photos = active?.images || [];
    const count = photos.length;
    const frameCount = photos.reduce((sum, {frames}) => sum + frames.length, 0);
    const pending = active ? recentDrafts(active, text.value.trim(), active.mode, connectionGeneration).length : 0;
    const imageNotice = frameCount > count
      ? `${count} 张原图会按顺序发送为 ${frameCount} 段。`
      : count ? `${count} 张图片按下方预览发送。` : "本次没有附图。";
    const parts = [imageNotice];
    if (pending) parts.push(`同时发送 ${pending} 项相关待核对草稿。`);
    payloadScope.textContent = parts.join("");
  }

  payloadDetails.addEventListener("toggle", syncPayload);

  function sync() {
    const busy = ledgerBusy();
    const voiceBusy = Boolean(recognition || recording);
    get("ai-send").disabled = busy || voiceBusy || (!text.value.trim() && !active?.images.length);
    get("ai-add-image").disabled = busy || voiceBusy || active?.images.length >= maxImages;
    get("ai-add-image").title = inputMode === "text" ? "在接口设置切换到文字和图片" : "";
    get("ai-speech").disabled = busy || Boolean(recording && recording.phase !== "recording");
    get("ai-history-button").disabled = get("ai-new-chat").disabled = !active?.trip || savingAutomatically || ledgerAction;
    text.readOnly = busy;
    get("ai-cancel-send").hidden = !request || savingAutomatically;
    for (const button of attachments.querySelectorAll("button")) button.disabled = busy;
    for (const button of messages.querySelectorAll("[data-ai-ledger-action]")) button.disabled = busy;
    syncPayload();
  }

  const voice = get("ai-speech");
  const composer = get("ai-composer");
  const voiceActions = addText(composer, "ai-voice-actions", "", "div");
  get("ai-dictation").after(voiceActions);
  const keyboardButton = document.createElement("button");
  keyboardButton.type = "button";
  keyboardButton.className = "button quiet ai-dictation-fallback";
  keyboardButton.textContent = "打开键盘听写";
  keyboardButton.hidden = true;
  voiceActions.append(keyboardButton);
  const transcribeButton = addText(voiceActions, "button tonal", "发送录音转写", "button");
  transcribeButton.type = "button";
  transcribeButton.id = "ai-transcribe-audio";
  transcribeButton.hidden = true;
  const discardButton = addText(voiceActions, "button quiet", "放弃录音", "button");
  discardButton.type = "button";
  discardButton.id = "ai-discard-audio";
  discardButton.hidden = true;
  voiceActions.hidden = true;

  function updateDictation(message = "", showFallback = false) {
    const followLatest = nearLatest();
    keyboardButton.hidden = !showFallback;
    transcribeButton.hidden = recording?.phase !== "ready";
    discardButton.hidden = !recording;
    voiceActions.hidden = keyboardButton.hidden && transcribeButton.hidden && discardButton.hidden;
    status("ai-dictation", message);
    if (followLatest) messages.scrollTop = messages.scrollHeight;
  }

  function stopSpeech() {
    const take = recognition;
    recognition = undefined;
    if (take) {
      clearTimeout(take.timer);
      try { take.engine.abort(); } catch { /* Recognition has already stopped. */ }
    }
    discardRecording();
    voice.setAttribute("aria-label", "语音输入");
    voice.setAttribute("aria-pressed", "false");
    updateDictation();
  }

  function keyboardDictation() {
    stopSpeech();
    // iPhone can open the software keyboard only while the tap is still active.
    text.focus({preventScroll: true});
    if (document.activeElement !== text) text.focus();
    updateDictation("点系统键盘上的麦克风听写，核对后发送。");
    sync();
  }

  function speechFallback(message) {
    updateDictation(message, true);
    sync();
  }

  function fillSpeech(result, message, showFallback = false) {
    const next = [text.value, result].filter(Boolean).join("\n");
    const max = text.maxLength;
    text.value = max > 0 ? next.slice(0, max) : next;
    active.text = text.value;
    updateDictation(max > 0 && next.length > max ? "输入已达长度上限，请核对已填入的文字。" : message, showFallback);
    sync();
  }

  function finishSpeech(take, message) {
    if (recognition !== take) return;
    stopSpeech();
    if (active !== take.conversation || !host) return;
    if (take.final) return fillSpeech(take.final, "听写已填入，可以修改后发送。");
    if (take.interim) return fillSpeech(take.interim, "识别尚未完成，已保留收到的文字，请核对。", true);
    speechFallback(message || "暂未收到语音文字，可再点麦克风重试。");
  }

  function speechUnavailable(message) {
    if (!appleMobile) return message;
    return navigator.standalone || matchMedia("(display-mode: standalone)").matches
      ? `${message} 可用 Safari 打开网页再试。`
      : `${message} 请检查 Siri 和 Safari 的麦克风权限。`;
  }

  function speechError(code) {
    const messages = {
      "not-allowed": "麦克风或语音识别权限未开启。",
      "service-not-allowed": "当前浏览器无法使用语音识别服务。",
      "audio-capture": "暂时无法使用麦克风。请检查权限或关闭正在占用麦克风的应用。",
      "language-not-supported": "当前语音服务不支持中文听写。",
      "no-speech": "未检测到清晰语音。可再点麦克风重试。",
      network: "语音识别连接失败，请检查网络后重试。",
      aborted: "语音识别已中断。可再点麦克风重试。"
    };
    const message = Object.hasOwn(messages, code) ? messages[code] : "浏览器未能完成本次语音识别。";
    return ["not-allowed", "service-not-allowed"].includes(code) ? speechUnavailable(message) : message;
  }

  keyboardButton.addEventListener("click", keyboardDictation);
  voice.addEventListener("click", () => {
    if (!active?.trip || ledgerBusy()) return;
    if (preferredVoice === "provider") return void recordForProvider();
    if (recognition) {
      const take = recognition;
      clearTimeout(take.timer);
      updateDictation("正在完成听写…");
      take.timer = setTimeout(() => finishSpeech(take), 3000);
      try { take.engine.stop(); } catch { finishSpeech(take); }
      return;
    }
    const Speech = [globalThis.SpeechRecognition, globalThis.webkitSpeechRecognition].find((type) => typeof type === "function");
    if (!Speech) return speechFallback(speechUnavailable("当前页面无法直接语音识别。"));
    let take;
    try {
      const engine = new Speech();
      take = {engine, conversation: active, final: "", interim: "", started: false};
      recognition = take;
      engine.lang = "zh-CN";
      engine.continuous = false;
      engine.interimResults = true;
      const startHearing = () => {
        if (recognition !== take || take.started) return;
        take.started = true;
        clearTimeout(take.timer);
        take.timer = setTimeout(() => finishSpeech(take, speechUnavailable("语音服务没有返回文字。")), 20000);
        updateDictation("正在听写，再点一次结束。");
      };
      engine.onstart = startHearing;
      engine.onaudiostart = startHearing;
      engine.onresult = (event) => {
        if (recognition !== take) return;
        const results = Array.from(event.results || []);
        const read = (isFinal) => results.filter((result) => Boolean(result.isFinal) === isFinal)
          .map((result) => result[0]?.transcript || "").join("").trim();
        take.final = read(true);
        take.interim = read(false) || take.interim;
        if (take.final) finishSpeech(take);
      };
      engine.onerror = ({error}) => finishSpeech(take, speechError(error));
      engine.onend = () => finishSpeech(take);
      voice.setAttribute("aria-label", "停止听写");
      voice.setAttribute("aria-pressed", "true");
      updateDictation("正在启动听写…");
      take.timer = setTimeout(() => finishSpeech(take, speechUnavailable("浏览器未能启动语音识别。")), 15000);
      sync();
      engine.start();
    } catch {
      const message = speechUnavailable("浏览器未能启动语音识别。");
      if (take) finishSpeech(take, message);
      else speechFallback(message);
    }
  });

  const maxRecordingBytes = 5 * 1024 * 1024;

  function releaseMicrophone(take) {
    for (const track of take.stream?.getTracks() || []) track.stop();
    take.stream = undefined;
  }

  function discardRecording() {
    const take = recording;
    recording = undefined;
    if (!take) return;
    clearTimeout(take.timer);
    take.controller?.abort();
    if (take.recorder?.state === "recording") {
      try { take.recorder.stop(); } catch { /* The microphone is released below. */ }
    }
    releaseMicrophone(take);
  }

  function recorderFailure(take, message) {
    if (recording !== take) return;
    stopSpeech();
    speechFallback(message);
  }

  function stopRecording(take) {
    if (recording !== take || take.phase !== "recording") return;
    take.phase = "finishing";
    clearTimeout(take.timer);
    updateDictation("正在结束录音…");
    sync();
    take.timer = setTimeout(() => recorderFailure(take, "没有收到录音文件，可重新录音。"), 4000);
    try { take.recorder.stop(); } catch { recorderFailure(take, "录音未能完成，可重新录音。"); }
  }

  async function recordForProvider() {
    if (recording) return stopRecording(recording);
    if (!config || !/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,149}$/.test(transcriptionModel)) {
      return speechFallback("先在设置保存 AI 接口，并填写该接口的转写模型。");
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder !== "function") {
      return speechFallback(speechUnavailable("当前页面无法录音。"));
    }
    const take = {conversation: active, config, model: transcriptionModel, phase: "permission", chunks: [], bytes: 0};
    recording = take;
    updateDictation("正在请求麦克风权限…");
    sync();
    try {
      take.stream = await navigator.mediaDevices.getUserMedia({audio: true});
      if (recording !== take || active !== take.conversation || !host) return releaseMicrophone(take);
      const mime = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]
        .find((type) => MediaRecorder.isTypeSupported?.(type));
      const engine = mime ? new MediaRecorder(take.stream, {mimeType: mime}) : new MediaRecorder(take.stream);
      take.recorder = engine;
      engine.ondataavailable = ({data}) => {
        if (recording !== take || !data?.size) return;
        take.bytes += data.size;
        if (take.bytes >= maxRecordingBytes) return recorderFailure(take, "录音文件过大，请缩短后重录。");
        take.chunks.push(data);
      };
      engine.onerror = () => recorderFailure(take, "录音未能完成，可重新录音。");
      engine.onstop = () => {
        releaseMicrophone(take);
        if (recording !== take) return;
        clearTimeout(take.timer);
        const format = engine.mimeType || take.chunks[0]?.type;
        if (!take.bytes || !format) return recorderFailure(take, "没有收到有效录音，可重新录音。");
        take.clip = new Blob(take.chunks, {type: format});
        take.chunks = [];
        take.phase = "ready";
        voice.setAttribute("aria-label", "语音输入");
        voice.setAttribute("aria-pressed", "false");
        updateDictation("录音已完成。可以发送给当前接口转写，或放弃录音。");
        sync();
      };
      engine.start(250);
      take.phase = "recording";
      voice.setAttribute("aria-label", "停止录音");
      voice.setAttribute("aria-pressed", "true");
      updateDictation("正在录音，再点一次结束。最长 30 秒。");
      take.timer = setTimeout(() => stopRecording(take), 30000);
      sync();
    } catch (error) {
      const denied = ["NotAllowedError", "SecurityError"].includes(error?.name);
      recorderFailure(take, speechUnavailable(denied ? "麦克风权限未开启。" : "暂时无法启动录音。"));
    }
  }

  discardButton.addEventListener("click", () => {
    const sent = recording?.phase === "transcribing";
    stopSpeech();
    updateDictation(sent ? "已停止等待。已发出的录音仍可能由接口处理并计费。" : "已放弃这段录音。");
    sync();
  });

  transcribeButton.addEventListener("click", async () => {
    const take = recording;
    if (take?.phase !== "ready" || active !== take.conversation || take.config !== config) return;
    const target = new URL(take.config.endpoint).hostname;
    if (!confirm(`把本次录音发送到 ${target} 转写成文字？接口可能产生费用。`)) return;
    take.phase = "transcribing";
    take.controller = new AbortController();
    updateDictation("正在转写录音…");
    sync();
    try {
      const result = await client.transcribe(take.config, {audio: take.clip, model: take.model}, take.controller.signal);
      if (recording !== take || active !== take.conversation || !host || take.config !== config) return;
      stopSpeech();
      fillSpeech(result, "转写已填入，可以修改后发送。");
    } catch (error) {
      if (recording !== take) return;
      take.phase = "ready";
      updateDictation(error.message || "转写未完成，可以重试或放弃录音。");
      sync();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && recording?.phase === "recording") stopRecording(recording);
  });
  window.addEventListener("pagehide", () => {
    stopSpeech();
    sync();
  });

  get("ai-add-image").addEventListener("click", () => {
    if (inputMode === "text") {
      active?.openSettings?.();
      status("ai-settings-status", "使用方式当前为「只用文字」。选择「文字与图片」并保存后，就可以上传截图。");
    } else {
      get("ai-images").click();
    }
  });
  get("ai-images").addEventListener("change", async ({ target }) => {
    const files = [...target.files];
    target.value = "";
    const conversation = active;
    if (!files.length || ledgerBusy() || inputMode === "text" || !conversation) return;
    if (conversation.images.length + files.length > maxImages) {
      return status("ai-status", `每次最多发送 ${maxImages} 张图片，可以分批发送。`, {error: true});
    }
    preparing = true;
    sync();
    status("ai-status", "正在准备图片…");
    try {
      const firstNewImage = conversation.images.length;
      const prepared = await imageTools.prepare(files, conversation.images);
      for (const [index, file] of files.entries()) prepared[firstNewImage + index].originalFile = file;
      conversation.images = prepared;
      if (active === conversation && host) {
        const split = conversation.images.some(({frames}) => frames.length > 1);
        status("ai-status", split
          ? "长图已按阅读顺序切分。可以在「设置 → 识别、记账与语音」选择只整理行程。"
          : conversation.mode === "auto" ? "" : `当前只整理${descriptions[conversation.mode][1]}，可在设置中切回自动识别。`);
      }
    } catch (error) {
      if (active === conversation && host) status("ai-status", error.message || "图片无法读取，请重新选择。", {error: true});
    } finally {
      preparing = false;
      renderAttachments();
      sync();
    }
  });

  const connection = globalThis.TravelAISettings.mount(get("ai-settings-host"), {client,
    onApply(next, {mode}) {
      request?.abort();
      config = next;
      inputMode = mode;
      connectionGeneration += 1;
      approvedConfig = undefined;
      get("ai-connection-summary").textContent = "AI 接口 · 已配置";
      sync();
    },
    onInvalidate() {
      request?.abort();
      connectionGeneration += 1;
      config = undefined;
      inputMode = "image";
      approvedConfig = undefined;
      get("ai-connection-summary").textContent = "配置自己的 AI 接口";
      sync();
    }
  });

  globalThis.TravelReceiptRecognizer?.bind(() => inputMode === "image" ? config : undefined);

  settings.addEventListener("toggle", () => {
    if (!settings.open) connection.cancel();
  });

  get("ai-cancel-send").addEventListener("click", () => {
    if (!savingAutomatically) request?.abort();
  });

  function recentDrafts(conversation, input, mode, generation) {
    if (conversation.images.length || !/(刚才|刚刚|上一(?:条|轮|笔|个|张)|前面|上面|之前|这(?:个|条|笔|家|天)|改成|改为|改到|调整为|补充|把.{1,24}改)/u.test(input)) return [];
    const previous = conversation.history.at(-1);
    if (previous?.generation !== generation) return [];
    return previous.actions.filter((action, index) => !conversation.saved.has(action)
      && !previous.autoSaved?.some((record) => record.index === index)
      && (mode === "auto" || modeByKind[action.kind] === mode)).slice(0, 4);
  }

  async function automaticallyRecord(conversation, actions, receipts) {
    if (conversation.trip.members?.length !== 1 || typeof conversation.commitAutoExpenses !== "function"
      || !actions.some((action) => action.kind === "expense" && action.autoSaveEligible === true)) return {};
    savingAutomatically = true;
    conversation.pending.reply = {state: "thinking", text: "正在保存支出…"};
    renderConversation({preserveScroll: true});
    sync();
    try {
      const {saved, undo} = await conversation.commitAutoExpenses(conversation.trip.id, actions, {receipts});
      return saved?.length ? {autoSaved: saved, undo} : {};
    } catch {
      return {}; // Keep every draft available for manual review when the ledger can't be updated.
    } finally {
      savingAutomatically = false;
    }
  }

  function imageOutcomes(data, count) {
    const results = historyStore.normalizeImageResults(data);
    return Array.from({length: count}, (_, index) => results.find(({imageIndex}) => imageIndex === index + 1) || {
      imageIndex: index + 1, status: "needs_review", reason: "模型未说明这张图片的识别结果，请核对。"
    });
  }

  function receiptSource(action, originals, input) {
    if (action.kind !== "expense") return 0;
    if (action.imageIndex !== undefined) {
      return Number.isInteger(action.imageIndex) && action.imageIndex > 0 && action.imageIndex <= originals.length ? action.imageIndex : 0;
    }
    return originals.length === 1 && !input && action.currency === "CNY" && action.paymentState === "completed" ? 1 : 0;
  }

  async function prepareReceipts(conversation, actions, originals, input, signal) {
    const sources = new Map();
    const byImage = new Map();
    const receipts = new Map();
    const tools = globalThis.TravelReceipts;
    if (!tools || !originals.length) return {receipts, receiptRefs: []};
    for (const [index, action] of actions.entries()) {
      const source = receiptSource(action, originals, input);
      if (source) sources.set(index, source);
    }
    const requestedImages = new Set(sources.values());
    for (const source of requestedImages) {
      if (signal.aborted) return {receipts, receiptRefs: []};
      const {originalFile, preview} = originals[source - 1];
      let receipt;
      try { if (originalFile) receipt = await tools.prepare(originalFile); } catch { /* Try the original's whole-image preview. */ }
      if (!receipt) {
        try { receipt = await tools.fromAI(preview); } catch { /* The expense can still be reviewed. */ }
      }
      if (receipt) byImage.set(source, receipt);
    }
    if (signal.aborted || active !== conversation || !host) return {receipts, receiptRefs: []};
    const stored = await historyStore.keepReceipts(conversation.trip.id, byImage);
    const ids = new Map(stored.map(({imageIndex, id}) => [imageIndex, id]));
    const receiptRefs = [];
    for (const [index, source] of sources) {
      if (byImage.has(source)) receipts.set(index, byImage.get(source));
      if (ids.has(source)) receiptRefs.push({index, id: ids.get(source)});
    }
    return {receipts, receiptRefs, missingReceipt: byImage.size < requestedImages.size};
  }

  function userMessage(input, originals) {
    return {user: true, text: input, images: originals.map(({preview}) => preview), imageCount: originals.length};
  }

  function showExchange(conversation, user, reply) {
    conversation.pending = {user, reply};
    renderConversation();
  }

  function finishExchange(conversation, user, reply, {keepDraft = false} = {}) {
    conversation.pending = undefined;
    for (const entry of conversation.history) if (entry.images) delete entry.images;
    conversation.history.push(user, reply);
    if (conversation.history.length > historyStore.maxMessages) conversation.history.splice(0, 2);
    if (!keepDraft) {
      conversation.text = "";
      conversation.images = [];
    }
    persist(conversation);
    if (!host || active !== conversation) return;
    text.value = conversation.text;
    renderConversation({preserveScroll: true});
    renderAttachments();
    sync();
  }

  function answerLocally(conversation, user) {
    if (!conversation.localAnswer) return false;
    let answer;
    try { answer = conversation.localAnswer(user.text); }
    catch {
      showExchange(conversation, user, {state: "notice", text: "暂时读不到这趟旅行的账目，请到记账页查看。"});
      return true;
    }
    if (typeof answer?.message !== "string" || !answer.message.trim()) return false;
    stopSpeech();
    status("ai-status");
    conversation.pending = {user, reply: {state: "thinking", text: "正在查看这趟旅行的账目…"}};
    renderConversation();
    finishExchange(conversation, user, {text: answer.message, actions: answer.actions || [], open:answer.open, highlights: historyStore.normalizeHighlights(answer.highlights)});
    return true;
  }

  get("ai-composer").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (ledgerBusy() || recognition || recording || !active?.trip) return;
    const input = text.value.trim();
    if (!input && !active.images.length) return;
    const conversation = active;
    const originals = [...conversation.images];
    const user = userMessage(input, originals);
    if (!originals.length && answerLocally(conversation, user)) return;
    if (navigator.onLine === false) return status("ai-status", "AI 识别需要联网。离线时可以在行程、吃什么和记账里手动添加。");
    if (!config) {
      text.blur();
      status("ai-status");
      showExchange(conversation, user, {state: "notice", settingsAction: true, text: "先设置 AI 接口，再回来发送这条消息。输入和图片会保留。"});
      return;
    }
    if (inputMode === "text" && active.images.length) {
      return status("ai-status", "当前选择仅文字。请移除图片，或在接口设置切换到文字和图片。");
    }
    if (approvedConfig !== config) {
      if (!confirm(`本次文字和已预览的图片将发送到 ${new URL(config.endpoint).hostname}。明确补充草稿时也会带上相关内容，接口可能按量计费。发送吗？`)) return;
      approvedConfig = config;
    }
    stopSpeech();
    const mode = conversation.mode;
    const generation = connectionGeneration;
    const recent = recentDrafts(conversation, input, mode, generation);
    const editingEarlier = !originals.length && conversation.history.length > 0 && (recent.length > 0
      || /(刚才|刚刚|上一笔|前一笔|那一笔|那笔|改成|改为|改到|更正|修改|纠正)/u.test(input));
    const allowAutomatic = autoRecord?.checked === true && conversation.trip.members?.length === 1 && !editingEarlier;
    const images = originals.flatMap(({frames}, index) => frames.map((dataUrl, part) => ({
      dataUrl, imageIndex: index + 1, part: part + 1, totalParts: frames.length
    })));
    const running = new AbortController();
    request = running;
    const hasStrips = images.length > originals.length;
    status("ai-status");
    text.value = "";
    attachments.hidden = true;
    showExchange(conversation, user, {state: "thinking", text: hasStrips
      ? `正在按顺序读取 ${images.length} 段截图，长图需要多等一会儿…` : "正在整理…"});
    sync();
    try {
      const data = await client.request(config, {
        mode, text: input, images, recent,
        dates: { today: conversation.today(), startDate: conversation.trip.startDate, endDate: conversation.trip.endDate }
      }, running.signal);
      if (running.signal.aborted || active !== conversation || generation !== connectionGeneration || !host) return;
      const {receipts, receiptRefs, missingReceipt} = await prepareReceipts(conversation, data.actions, originals, input, running.signal);
      if (running.signal.aborted || active !== conversation || generation !== connectionGeneration || !host) return;
      const automatic = allowAutomatic && autoRecord.checked ? await automaticallyRecord(conversation, data.actions, receipts) : {};
      const noImageDrafts = Boolean(originals.length && !data.actions.length);
      if (host && active === conversation) {
        status("ai-status", noImageDrafts
          ? "这次没整理出草稿。截图还在，可以补一句用途再发，或从「AI 接口」测试图片识别。"
          : missingReceipt ? "有截图未能保留为凭证，可在核对支出时手动添加。" : "");
      }
      finishExchange(conversation, user, {
        text: data.message, actions: data.actions, generation, imageResults: imageOutcomes(data.imageResults, originals.length), receiptRefs, ...automatic
      }, {keepDraft: noImageDrafts});
    } catch (error) {
      if (host && active === conversation && generation === connectionGeneration && conversation.pending?.user === user) {
        const description = running.signal.aborted ? "已停止等待，文字和图片还在。"
          : error.message || "暂时未能整理这条消息，可以重试。";
        conversation.pending.reply = {state: "notice", text: description};
      }
    } finally {
      if (request === running) request = undefined;
      if (conversation.pending?.user === user) {
        if (conversation.pending.reply.state === "thinking") {
          conversation.pending.reply = {state: "notice", text: "这次整理已中断，可以再次发送。"};
        }
        if (host && active === conversation) {
          text.value = conversation.text;
          renderAttachments();
          renderConversation({preserveScroll: true});
        }
      }
      sync();
    }
  });

  text.addEventListener("input", () => {
    active.text = text.value;
    if (!recognition && !recording && keyboardButton.hidden) updateDictation();
    sync();
  });

  function cancelInput() {
    if (!savingAutomatically) request?.abort();
    connection.cancel();
    stopSpeech();
  }

  function unmount() {
    if (!host) return;
    cancelInput();
    if (document.activeElement === text) text.blur();
    clearTimeout(viewportSettleTimer);
    clearKeyboard(host);
    restingHeight = 0;
    focusScrollY = null;
    host.closest(".page")?.style.removeProperty("--ai-viewport-height");
    get("ai-parking").append(dialog);
    host = undefined;
  }

  const mobileLayout = matchMedia("(max-width: 760px), (pointer: coarse)");

  function clearKeyboard(container) {
    container.removeAttribute("data-ai-keyboard");
    container.style.removeProperty("--ai-keyboard-height");
    container.style.removeProperty("--ai-keyboard-top");
  }

  function syncViewport() {
    const viewport = window.visualViewport;
    if (!host || !viewport || viewport.height <= 0) return;
    const wasOpen = host.hasAttribute("data-ai-keyboard");
    if (!mobileLayout.matches || Math.abs(viewport.scale - 1) > 0.02) {
      if (wasOpen) clearKeyboard(host);
      restingHeight = 0;
      return;
    }

    const layout = document.documentElement;
    const height = Math.floor(viewport.height);
    const focused = document.activeElement === text;
    const editingAnotherField = !focused && document.activeElement?.matches("input, textarea, [contenteditable='true']");
    if (layoutWidth !== layout.clientWidth || !restingHeight || (!focused && !wasOpen)) restingHeight = height;
    layoutWidth = layout.clientWidth;
    // Safari can pan the visual viewport independently of the document when opening its keyboard.
    const fullHeight = Math.max(restingHeight, layout.clientHeight);
    const keyboard = (focused || (wasOpen && !editingAnotherField))
      && fullHeight - height >= Math.min(145, Math.max(96, fullHeight * 0.2));
    const followLatest = (active.history.length || active.pending) && nearLatest();

    if (keyboard) {
      host.style.setProperty("--ai-keyboard-top", `${Math.max(0, viewport.offsetTop)}px`);
      host.style.setProperty("--ai-keyboard-height", `${height}px`);
      host.setAttribute("data-ai-keyboard", "");
    } else {
      if (wasOpen) clearKeyboard(host);
      host.closest(".page")?.style.setProperty("--ai-viewport-height", `${height}px`);
      if (wasOpen && !editingAnotherField && focusScrollY !== null && window.scrollY !== focusScrollY) {
        window.scrollTo(0, focusScrollY);
      }
      if (wasOpen || !focused) focusScrollY = null;
    }
    if (followLatest) messages.scrollTop = messages.scrollHeight;
  }

  function queueViewportSync() {
    if (!host || viewportFrame) return;
    viewportFrame = requestAnimationFrame(() => {
      viewportFrame = 0;
      syncViewport();
    });
  }

  function syncAfterFocus() {
    queueViewportSync();
    clearTimeout(viewportSettleTimer);
    // Some Safari configurations report their final viewport after the keyboard animation.
    viewportSettleTimer = setTimeout(queueViewportSync, 320);
  }

  text.addEventListener("focus", () => {
    if (host && !host.hasAttribute("data-ai-keyboard")) focusScrollY = window.scrollY;
    syncAfterFocus();
  });
  text.addEventListener("blur", syncAfterFocus);
  window.visualViewport?.addEventListener("resize", queueViewportSync);
  window.visualViewport?.addEventListener("scroll", queueViewportSync);
  window.addEventListener("resize", queueViewportSync);

  function newConversation(record) {
    const history = record ? [...record.history] : [];
    const saved = new Set();
    for (const entry of history) {
      for (const index of entry.savedIndices || []) saved.add(entry.actions[index]);
    }
    const id = record?.id || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return { id, mode: preferredMode, history, saved, text: "", images: [] };
  }

  function persist(conversation) {
    if (!conversation.trip || !conversation.history.length) return;
    const entries = conversation.history.map((entry) => entry.user
      ? { user: true, text: entry.text, imageCount: entry.imageCount || 0 }
      : { user: false, text: entry.text, actions: entry.actions,
        autoSaved: entry.autoSaved, imageResults: entry.imageResults, highlights: entry.highlights, receiptRefs: entry.receiptRefs,
        savedIndices: entry.actions.flatMap((action, index) => conversation.saved.has(action) ? [index] : []) });
    const saved = historyStore.save(conversation.trip.id, {id: conversation.id, updatedAt: Date.now(), history: entries});
    if (host && active === conversation) {
      get("ai-history-note").textContent = saved ? "聊天文字和草稿保存在本机" : "浏览器暂时无法保存聊天历史，本次对话仍可使用。";
    }
  }

  function changeConversation(record) {
    if (!host || !active?.trip || active.id === record?.id || savingAutomatically || ledgerAction) return;
    if ((active.text.trim() || active.images.length) && !confirm("切换对话会清空当前未发送的消息和图片。继续吗？")) return;
    const {trip, today, review, commitAutoExpenses, editSavedExpense, openSettings, localAnswer} = active;
    sessions.set(trip.id, newConversation(record));
    mount(host, {trip, today, review, commitAutoExpenses, editSavedExpense, openSettings, localAnswer});
  }

  get("ai-new-chat").addEventListener("click", () => changeConversation());
  get("ai-history-button").addEventListener("click", () => {
    if (!active?.trip || historySheet.open || savingAutomatically || ledgerAction) return;
    const list = get("ai-history-list");
    list.replaceChildren();
    const records = historyStore.list(active.trip.id);
    if (!records.length) addText(list, "hint", "这趟旅行还没有已发送的对话。");
    for (const record of records) {
      const first = record.history.find((entry) => entry.user);
      const item = document.createElement("button");
      item.type = "button";
      item.className = "button tonal ai-history-item";
      addText(item, "", first?.text.trim().slice(0, 56) || (first?.imageCount ? `发送了 ${first.imageCount} 张图片` : "旅途对话"), "strong");
      addText(item, "hint", new Date(record.updatedAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }), "span");
      item.addEventListener("click", () => {
        historySheet.close();
        changeConversation(record);
      });
      list.append(item);
    }
    historySheet.showModal();
  });

  function mount(container, { trip, today, review, commitAutoExpenses, editSavedExpense, openSettings, localAnswer }) {
    const id = trip?.id ?? "";
    if (!sessions.has(id)) sessions.set(id, newConversation(trip && historyStore.list(id)[0]));
    const next = sessions.get(id);
    const changed = active !== next || host !== container;
    const ledgerChanged = next.trip !== trip;
    if (host && active !== next) cancelInput();
    active = next;
    Object.assign(active, { trip, review, today, commitAutoExpenses, editSavedExpense, openSettings, localAnswer });
    if (host !== container) container.append(dialog);
    host = container;
    get("ai-trip-name").textContent = trip?.name || "尚未选择旅行";
    get("ai-composer").hidden = !trip;
    if (!changed) {
      if (ledgerChanged && active.history.some((entry) => entry.autoSaved?.length)) renderConversation({preserveScroll: true});
      return;
    }
    text.value = active.text;
    updateModeLabel();
    status("ai-status");
    updateDictation();
    renderConversation();
    renderAttachments();
    sync();
    syncViewport();
  }

  function updateModeLabel() {
    const mode = active?.mode || preferredMode;
    if (!settingsHost) modeSelect.value = mode;
    dialog.dataset.mode = mode;
    text.placeholder = globalThis.TripWorkshop ? "问账，或输入「打车 36 元」" : mode === "auto" ? "输入消息…" : `输入消息，整理${descriptions[mode][1]}…`;
  }

  modeSelect.addEventListener("change", () => {
    preferredMode = modeSelect.value;
    remember(modeKey, preferredMode);
    for (const conversation of sessions.values()) {
      conversation.mode = preferredMode;
    }
    updateModeLabel();
    syncPayload();
  });

  function mountSettings(container) {
    if (!container) return;
    settingsHost = container;
    container.append(settings, options);
    modeSelect.value = preferredMode;
    syncPayload();
  }

  function unmountSettings() {
    if (!settingsHost) return;
    connection.cancel();
    settingsHost = undefined;
    parking.append(settings, options);
  }

  function showSettings() {
    if (!settingsHost) return;
    settings.open = true;
    settings.querySelector("summary").focus();
  }

  parking.append(settings, options);
  historySheet.insertBefore(get("ai-history-note"), get("ai-history-list"));
  globalThis.TravelAI = Object.freeze({ mount, unmount, mountSettings, unmountSettings, showSettings, get hasConnection() { return Boolean(config); } });
})();
