(() => {
  "use strict";

  const prefix = "data:image/jpeg;base64,";
  const maxDataLength = 320 * 1024;
  const maxSide = 1440;
  const maxSourceBytes = 32 * 1024 * 1024;
  const maxSourcePixels = 50_000_000;
  const unreadable = "这张照片无法读取，请换一张 JPG、PNG 或 WebP 照片。";

  function hasCoverDimensions(bytes) {
    let offset = 2;
    while (offset + 7 < bytes.length && bytes.charCodeAt(offset) === 0xff) {
      const marker = bytes.charCodeAt(offset + 1);
      const length = bytes.charCodeAt(offset + 2) * 256 + bytes.charCodeAt(offset + 3);
      if (length < 2 || offset + 2 + length > bytes.length - 2) return false;
      if (marker === 0xc0 || marker === 0xc2) {
        if (length < 8 || bytes.charCodeAt(offset + 4) !== 8) return false;
        const height = bytes.charCodeAt(offset + 5) * 256 + bytes.charCodeAt(offset + 6);
        const width = bytes.charCodeAt(offset + 7) * 256 + bytes.charCodeAt(offset + 8);
        return width >= 1 && height >= 1 && Math.max(width, height) <= maxSide;
      }
      if (marker === 0xda || marker === 0xd9) return false;
      offset += 2 + length;
    }
    return false;
  }

  function photoUrl(value) {
    if (typeof value !== "string" || value.length > maxDataLength || !value.startsWith(prefix)) return "";
    const payload = value.slice(prefix.length);
    if (payload.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return "";
    try {
      const bytes = atob(payload);
      return bytes.startsWith("\xff\xd8") && bytes.endsWith("\xff\xd9") && hasCoverDimensions(bytes) ? value : "";
    } catch {
      return "";
    }
  }

  async function decode(url) {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  }

  async function prepare(file) {
    if (!(file instanceof File) || !file.size || file.type === "image/svg+xml"
      || (file.type && file.type !== "application/octet-stream" && !file.type.startsWith("image/"))) {
      throw new Error(unreadable);
    }
    const tooLarge = "这张照片太大，请先裁剪照片或选择一张较小的照片。";
    if (file.size > maxSourceBytes) throw new Error(tooLarge);

    const url = URL.createObjectURL(file);
    try {
      let image;
      try { image = await decode(url); } catch { throw new Error(unreadable); }
      const { naturalWidth: width, naturalHeight: height } = image;
      if (!width || !height) throw new Error(unreadable);
      if (width * height > maxSourcePixels) throw new Error(tooLarge);

      const fit = Math.min(1, maxSide / Math.max(width, height));
      const canvas = document.createElement("canvas");
      try {
        for (const factor of [1, .82, .65]) {
          const scale = fit * factor;
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          const context = canvas.getContext("2d", {alpha: false});
          if (!context) throw new Error(tooLarge);
          context.fillStyle = "#fff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.imageSmoothingQuality = "high";
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          for (const quality of [.86, .76, .65]) {
            const data = canvas.toDataURL("image/jpeg", quality);
            if (photoUrl(data)) return data;
          }
        }
      } finally {
        canvas.width = canvas.height = 0;
      }
      throw new Error(tooLarge);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function canDecode(value) {
    const url = photoUrl(value);
    if (!url) return false;
    try {
      const image = await decode(url);
      return image.naturalWidth > 0 && image.naturalHeight > 0;
    } catch {
      return false;
    }
  }

  function mountEditor(sheet) {
    const input = sheet.querySelector("#trip-cover-input");
    const pick = sheet.querySelector("#trip-cover-pick");
    const remove = sheet.querySelector("#trip-cover-remove");
    const preview = sheet.querySelector("#trip-cover-preview");
    const status = sheet.querySelector("#trip-cover-status");
    const submit = sheet.querySelector("#trip-submit");
    let original = "";
    let photo = "";
    let pending = false;
    let generation = 0;

    function showMessage(message = "", error = false) {
      status.hidden = !message;
      status.textContent = message;
      status.classList.toggle("form-error", error);
    }

    function update() {
      preview.hidden = !photo;
      if (photo) preview.src = photo;
      else preview.removeAttribute("src");
      pick.textContent = photo ? "更换照片" : "选择照片";
      remove.hidden = !photo;
      pick.disabled = remove.disabled = submit.disabled = pending;
    }

    function reset(value) {
      generation += 1;
      original = photo = photoUrl(value);
      pending = false;
      input.value = "";
      showMessage();
      update();
    }

    pick.addEventListener("click", () => input.click());
    input.addEventListener("input", (event) => event.stopPropagation());
    input.addEventListener("change", async () => {
      const file = input.files[0];
      input.value = "";
      if (!file || pending) return;
      const request = ++generation;
      pending = true;
      showMessage("正在准备封面照片…");
      update();
      try {
        const next = await prepare(file);
        if (request !== generation) return;
        photo = next;
        sheet.dataset.dirty = "1";
        showMessage("保存旅行后，照片将用作封面。");
      } catch (error) {
        if (request === generation) showMessage(error.message || unreadable, true);
      } finally {
        if (request === generation) {
          pending = false;
          update();
        }
      }
    });
    remove.addEventListener("click", () => {
      photo = "";
      sheet.dataset.dirty = "1";
      showMessage("保存旅行后，将恢复默认封面。");
      update();
      pick.focus();
    });
    sheet.addEventListener("close", () => { if (!sheet.open) reset(); });

    return Object.freeze({
      reset,
      value: () => ({ original, photo, pending, changed: photo !== original })
    });
  }

  globalThis.TravelCover = Object.freeze({ photoUrl, canDecode, mountEditor });
})();
