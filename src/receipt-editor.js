(() => {
  "use strict";

  const {prepare, normalize, normalizeList, maxPerExpense} = globalThis.TravelReceipts;
  const $ = (id) => document.getElementById(id);
  const sheet = $("expense-sheet");
  const list = $("expense-receipt-list");
  const input = $("expense-receipt-input");
  const add = $("expense-receipt-add");
  const status = $("expense-receipt-status");
  const viewer = $("receipt-viewer");
  const viewport = $("receipt-viewport");
  const image = $("receipt-image");
  const zoom = $("receipt-zoom");
  const viewError = $("receipt-view-error");
  let original = [];
  let images = [];
  let pending = false;
  let generation = 0;

  function feedback(message = "") {
    status.textContent = message;
    status.hidden = !message;
  }

  function setZoom(enabled) {
    viewport.classList.toggle("is-zoomed", enabled);
    zoom.setAttribute("aria-pressed", String(enabled));
    zoom.textContent = enabled ? "还原" : "放大";
  }

  function openPhoto(url, label) {
    if (viewer.open || !normalize(url)) return;
    viewError.hidden = true;
    viewport.hidden = false;
    zoom.disabled = false;
    $("receipt-heading").textContent = label;
    image.alt = label;
    image.src = url;
    setZoom(false);
    viewer.showModal();
    viewport.scrollTo(0, 0);
  }

  function tile(url, index) {
    const title = `凭证照片 ${index + 1}`;
    const item = document.createElement("li");
    const preview = document.createElement("button");
    preview.type = "button";
    preview.className = "receipt-preview";
    preview.setAttribute("aria-label", `查看${title}`);
    const thumbnail = new Image();
    thumbnail.alt = "";
    thumbnail.decoding = "async";
    thumbnail.loading = "lazy";
    thumbnail.src = url;
    preview.append(thumbnail);
    preview.addEventListener("click", () => openPhoto(url, title));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "button receipt-remove";
    remove.setAttribute("aria-label", `移除${title}`);
    remove.textContent = "移除";
    remove.addEventListener("click", () => {
      images.splice(index, 1);
      sheet.dataset.dirty = "1";
      feedback();
      render();
      (list.children[index]?.lastElementChild || list.lastElementChild?.lastElementChild || add).focus();
    });
    item.append(preview, remove);
    return item;
  }

  function render() {
    list.replaceChildren(...images.map(tile));
    list.hidden = !images.length;
    add.disabled = pending || images.length >= maxPerExpense;
    $("expense-receipt-count").textContent = `${images.length} / ${maxPerExpense} 张`;
  }

  function reset(value) {
    generation += 1;
    original = normalizeList(value) || [];
    images = [...original];
    pending = false;
    input.value = "";
    feedback();
    render();
  }

  add.addEventListener("click", () => input.click());
  input.addEventListener("input", (event) => event.stopPropagation());
  input.addEventListener("change", async () => {
    const files = Array.from(input.files);
    input.value = "";
    if (!sheet.open || pending || !files.length) return;
    if (files.length > maxPerExpense - images.length) {
      feedback(`每笔最多保存 ${maxPerExpense} 张凭证照片，请减少选择的照片。`);
      return;
    }
    const selection = generation;
    const statusMessages = new Set();
    pending = true;
    add.disabled = true;
    feedback("正在准备凭证照片…");
    for (const file of files) {
      let url;
      try {
        url = await prepare(file);
      } catch (error) {
        statusMessages.add(error.message || "无法读取这张照片，请换一张再试。");
      }
      if (!sheet.open || generation !== selection) return;
      if (!url) continue;
      if (images.includes(url)) {
        statusMessages.add("已跳过相同的照片。");
        continue;
      }
      images.push(url);
      sheet.dataset.dirty = "1";
    }
    pending = false;
    feedback([...statusMessages].join(""));
    render();
  });

  sheet.addEventListener("close", () => {
    if (!sheet.open) reset();
  });
  zoom.addEventListener("click", () => {
    const enabled = !viewport.classList.contains("is-zoomed");
    const scale = enabled ? 2 : 0.5;
    const middle = viewport.clientHeight / 2;
    const top = (viewport.scrollTop + middle) * scale - middle;
    setZoom(enabled);
    viewport.scrollTo(enabled ? viewport.clientWidth / 2 : 0, top);
  });
  image.addEventListener("error", () => {
    if (!viewer.open) return;
    viewError.hidden = false;
    viewport.hidden = true;
    zoom.disabled = true;
  });
  viewer.addEventListener("close", () => {
    if (!viewer.open) image.removeAttribute("src");
  });

  globalThis.TravelReceiptEditor = Object.freeze({
    reset,
    openPhoto,
    ...(globalThis.TripWorkshop ? {appendExample(url) {
      if (!sheet.open || pending || !normalize(url) || images.length >= maxPerExpense || images.includes(url)) return false;
      images.push(url);
      sheet.dataset.dirty = "1";
      feedback("示例凭证已添加，保存支出后生效。");
      render();
      return true;
    }} : {}),
    value: () => ({images, original, pending, changed: images.length !== original.length
      || images.some((url, index) => url !== original[index])})
  });
})();
