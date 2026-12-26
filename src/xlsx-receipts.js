(() => {
  "use strict";

  const jpeg = "image/jpeg";
  const jpegPrefix = `data:${jpeg};base64,`;

  function exportError(expense, index) {
    const label = [expense.date, expense.title]
      .filter((value) => typeof value === "string" && value.trim())
      .join(" · ");
    const name = label ? `「${label}」` : "这笔支出";
    const problem = index === undefined ? "的凭证数据无法导出" : `的第 ${index + 1} 张凭证无法导出`;
    const error = new Error(`${name}${problem}，请在账本里核对后再试。`);
    error.name = "TravelReceiptExportError";
    return error;
  }

  function jpegBytes(source) {
    const original = atob(source.slice(jpegPrefix.length));
    const bytes = new Uint8Array(original.length);
    for (let index = 0; index < original.length; index += 1) bytes[index] = original.charCodeAt(index);
    return bytes;
  }

  async function convert(image, width, height) {
    const canvas = document.createElement("canvas");
    try {
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", {alpha: false});
      if (!context) throw new Error("Could not open a canvas");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, jpeg, 0.9));
      if (!blob?.size || blob.type !== jpeg) throw new Error("Could not encode a JPEG");
      return new Uint8Array(await blob.arrayBuffer());
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  async function load(image, source) {
    if (typeof image.decode === "function") {
      image.src = source;
      await image.decode();
      return;
    }
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
      image.src = source;
    });
  }

  async function preparePhoto(source) {
    if (!globalThis.TravelReceipts.normalize(source)) throw new Error("Invalid receipt image");
    const image = new Image();
    try {
      await load(image, source);
      const {naturalWidth: width, naturalHeight: height} = image;
      if (!width || !height) throw new Error("Empty receipt image");
      const bytes = source.startsWith(jpegPrefix) ? jpegBytes(source) : await convert(image, width, height);
      return {bytes, width, height};
    } finally {
      image.removeAttribute("src");
    }
  }

  async function prepare(expenses) {
    const result = new Map();
    for (const expense of expenses) {
      const saved = expense.receiptImages;
      if (saved == null) continue;
      if (!Array.isArray(saved)) throw exportError(expense);
      if (!saved.length) continue;
      if (typeof expense.id !== "string" || !expense.id || result.has(expense.id)) throw exportError(expense);
      const photos = [];
      for (const [index, source] of saved.entries()) {
        try {
          photos.push(await preparePhoto(source));
        } catch {
          throw exportError(expense, index);
        }
      }
      result.set(expense.id, photos);
    }
    return result;
  }

  globalThis.TravelExportReceipts = Object.freeze({prepare});
})();
