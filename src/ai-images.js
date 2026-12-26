(() => {
  "use strict";

  const MiB = 1024 * 1024;
  const maxImages = 4;
  const maxFrames = 12;
  // Three MiB of image data is about four MiB of base64 before JSON.
  const maxBytes = 3 * MiB;
  const maxSourceBytes = 32 * MiB;
  const maxSourceSide = 28_000;
  const maxSourcePixels = 50_000_000;
  const maxFrameSide = 3200;
  const maxFramePixels = 7_500_000;
  const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];

  const messages = {
    count: "每次最多发送 4 张原图，请分批发送。",
    unreadable: "有图片无法读取，请换成 JPG、PNG 或 WebP 后重试。",
    sourceSize: "有图片的尺寸或原文件过大，请先裁剪需要识别的部分再发送。",
    parts: "每次最多发送 12 个图片片段，请单独发送长截图，或先裁剪到需要识别的部分。",
    totalSize: "这批图片处理后仍超过 3 MB，请分批发送，或先裁剪到要识别的内容。"
  };

  class ImagePreparationError extends Error {}

  function decodedBytes(frame) {
    const header = typeof frame === "string" && /^data:image\/(?:jpeg|png|webp);base64,/.exec(frame);
    const length = header ? frame.length - header[0].length : 0;
    if (!length || length % 4) throw new ImagePreparationError(messages.unreadable);
    const padding = frame.endsWith("==") ? 2 : frame.endsWith("=") ? 1 : 0;
    return length * 3 / 4 - padding;
  }

  function checkSourceSize(width, height) {
    if (Math.max(width, height) > maxSourceSide || width * height > maxSourcePixels) {
      throw new ImagePreparationError(messages.sourceSize);
    }
  }

  function sourceSlices(width, height, availableFrames) {
    if (!availableFrames) throw new ImagePreparationError(messages.parts);
    if (height < 1800 || height < width * 2.7) return [{ top: 0, height }];

    const overlap = Math.min(160, Math.max(100, Math.round(width * 0.12)));
    const targetHeight = Math.max(overlap * 2, Math.min(maxFrameSide, width * 2));
    const preferredCount = Math.ceil((height - overlap) / (targetHeight - overlap));
    const count = Math.min(availableFrames, preferredCount);
    const stride = (height - overlap) / count;
    if (count < 2 || Math.ceil(stride) + overlap > Math.max(700, width * 2.6)) {
      throw new ImagePreparationError(messages.parts);
    }
    return Array.from({ length: count }, (_, index) => {
      const top = Math.round(index * stride);
      const bottom = Math.round((index + 1) * stride) + overlap;
      return { top, height: bottom - top };
    });
  }

  function scaleFor(width, slice, maxSide, maxPixels) {
    return Math.min(1, maxSide / Math.max(width, slice.height),
      Math.sqrt(maxPixels / (width * slice.height)));
  }

  function rasterize(source, slice, scale) {
    const width = source.naturalWidth;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(slice.height * scale));

    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new ImagePreparationError(messages.sourceSize);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, slice.top, width, slice.height, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function encode(canvas, type, quality) {
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  }

  function dataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new ImagePreparationError(messages.unreadable));
      reader.readAsDataURL(blob);
    });
  }

  async function encodeSlice(source, slice, keepPng, limit, isStrip) {
    const width = source.naturalWidth;
    const fit = scaleFor(width, slice, maxFrameSide, maxFramePixels);
    const preserveWidth = isStrip ? Math.min(fit, 750 / width) : 0;
    const scales = new Set([fit, Math.max(fit * 0.86, preserveWidth), Math.max(fit * 0.72, preserveWidth)]);
    for (const scale of scales) {
      const canvas = rasterize(source, slice, scale);
      try {
        if (keepPng && scale === fit) {
          const png = await encode(canvas, "image/png");
          if (png?.size && png.size <= limit) return png;
        }

        for (const quality of [0.94, 0.86, 0.78, 0.7]) {
          const jpeg = await encode(canvas, "image/jpeg", quality);
          if (jpeg?.size && jpeg.size <= limit) return jpeg;
        }
      } finally {
        canvas.width = canvas.height = 0;
      }
    }
    throw new ImagePreparationError(messages.totalSize);
  }

  async function fullPreview(source) {
    const slice = { top: 0, height: source.naturalHeight };
    const canvas = rasterize(source, slice, scaleFor(source.naturalWidth, slice, 720, 260_000));
    try {
      const blob = await encode(canvas, "image/jpeg", 0.84);
      if (!blob?.size) throw new ImagePreparationError(messages.unreadable);
      return await dataUrl(blob);
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  async function prepareImage(file, { availableBytes, availableFrames, remainingImages }) {
    if (!(file instanceof Blob) || !file.size || file.type === "image/svg+xml"
      || (file.type && file.type !== "application/octet-stream" && !file.type.startsWith("image/"))) {
      throw new ImagePreparationError(messages.unreadable);
    }
    if (file.size > maxSourceBytes) throw new ImagePreparationError(messages.sourceSize);

    const url = URL.createObjectURL(file);
    try {
      const header = new Uint8Array(await file.slice(0, 24).arrayBuffer());
      const keepPng = pngSignature.every((byte, index) => header[index] === byte);
      if (keepPng && header.length === 24 && header[12] === 73 && header[13] === 72
        && header[14] === 68 && header[15] === 82) {
        const size = new DataView(header.buffer);
        checkSourceSize(size.getUint32(16), size.getUint32(20));
      }
      const source = new Image();
      source.src = url;
      await source.decode();
      const width = source.naturalWidth;
      const height = source.naturalHeight;
      if (!width || !height) throw new ImagePreparationError(messages.unreadable);
      checkSourceSize(width, height);

      const slices = sourceSlices(width, height, availableFrames);
      const isStrip = slices.length > 1;
      const limit = Math.floor(availableBytes * slices.length / (slices.length + remainingImages));
      const frames = [];
      let bytes = 0;
      for (const slice of slices) {
        const budget = Math.floor((limit - bytes) / (slices.length - frames.length));
        if (budget <= 0) throw new ImagePreparationError(messages.totalSize);
        const blob = await encodeSlice(source, slice, keepPng, budget, isStrip);
        bytes += blob.size;
        frames.push(await dataUrl(blob));
      }
      const preview = frames.length === 1 ? frames[0] : await fullPreview(source);
      return { item: { preview, frames }, bytes };
    } catch (error) {
      if (error instanceof ImagePreparationError) throw error;
      throw new ImagePreparationError(messages.unreadable);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function prepare(files, existing = []) {
    const additions = Array.from(files);
    const next = [...existing];
    if (next.length + additions.length > maxImages) throw new ImagePreparationError(messages.count);

    let bytes = 0;
    let frames = 0;
    for (const item of next) {
      if (!Array.isArray(item?.frames) || !item.frames.length) {
        throw new ImagePreparationError(messages.unreadable);
      }
      frames += item.frames.length;
      for (const frame of item.frames) bytes += decodedBytes(frame);
    }
    if (bytes > maxBytes) throw new ImagePreparationError(messages.totalSize);
    if (frames + additions.length > maxFrames) throw new ImagePreparationError(messages.parts);

    for (const [index, file] of additions.entries()) {
      const remainingImages = additions.length - index - 1;
      const result = await prepareImage(file, {
        availableBytes: maxBytes - bytes,
        availableFrames: maxFrames - frames - remainingImages,
        remainingImages
      });
      bytes += result.bytes;
      frames += result.item.frames.length;
      next.push(result.item);
    }
    return next;
  }

  globalThis.TravelAIImages = Object.freeze({ prepare, maxImages, maxFrames });
})();
