(() => {
  "use strict";

  const MiB = 1024 * 1024;
  const maxPerExpense = 3;
  const maxDataLength = 280 * 1024;
  const maxSourceBytes = 32 * MiB;
  const maxSourceSide = 28_000;
  const maxSourcePixels = 50_000_000;
  const maxPreviewLength = 4 * MiB + 64;
  const maxWidth = 1600;
  const maxHeight = 7600;
  const maxPixels = 5_200_000;
  const jpeg = "image/jpeg";
  const webp = "image/webp";

  const unreadable = "无法读取这张凭证，请选择 JPG、PNG 或 WebP 图片。";
  const tooLarge = "凭证图片太大，请先裁剪无关部分或选择较小的图片。";

  function validBase64(value) {
    return value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value) && value.trim() === value;
  }

  function jpegDimensions(bytes) {
    if (!bytes.startsWith("\xff\xd8") || !bytes.endsWith("\xff\xd9")) return null;
    let offset = 2;
    while (offset + 3 < bytes.length && bytes.charCodeAt(offset) === 0xff) {
      const marker = bytes.charCodeAt(offset + 1);
      const length = bytes.charCodeAt(offset + 2) * 256 + bytes.charCodeAt(offset + 3);
      if (length < 2 || offset + 2 + length > bytes.length - 2) return null;
      if (marker === 0xc0 || marker === 0xc2) {
        if (length < 8 || bytes.charCodeAt(offset + 4) !== 8) return null;
        return {
          height: bytes.charCodeAt(offset + 5) * 256 + bytes.charCodeAt(offset + 6),
          width: bytes.charCodeAt(offset + 7) * 256 + bytes.charCodeAt(offset + 8)
        };
      }
      if (marker === 0xda || marker === 0xd9) return null;
      offset += 2 + length;
    }
    return null;
  }

  function littleEndian(bytes, offset, length) {
    let result = 0;
    for (let index = 0; index < length; index += 1) {
      result += bytes.charCodeAt(offset + index) * 256 ** index;
    }
    return result;
  }

  function webpDimensions(bytes) {
    if (bytes.length < 30 || !bytes.startsWith("RIFF") || bytes.slice(8, 12) !== "WEBP"
      || littleEndian(bytes, 4, 4) !== bytes.length - 8) return null;
    let offset = 12;
    let surface;
    // Some encoders wrap the opaque frame with a color profile.
    if (bytes.slice(offset, offset + 4) === "VP8X") {
      if (littleEndian(bytes, 16, 4) !== 10 || bytes.charCodeAt(20) !== 0x20
        || bytes.slice(30, 34) !== "ICCP") return null;
      surface = {width: littleEndian(bytes, 24, 3) + 1, height: littleEndian(bytes, 27, 3) + 1};
      const profileLength = littleEndian(bytes, 34, 4);
      offset = 38 + profileLength + (profileLength % 2);
    }
    if (bytes.slice(offset, offset + 4) !== "VP8 " || bytes.slice(offset + 11, offset + 14) !== "\x9d\x01\x2a") return null;
    const length = littleEndian(bytes, offset + 4, 4);
    if (length < 10 || length + (length % 2) !== bytes.length - offset - 8) return null;
    const dimensions = {
      width: littleEndian(bytes, offset + 14, 2) & 0x3fff,
      height: littleEndian(bytes, offset + 16, 2) & 0x3fff
    };
    return !surface || (surface.width === dimensions.width && surface.height === dimensions.height) ? dimensions : null;
  }

  function normalize(value) {
    const header = typeof value === "string" && value.length <= maxDataLength
      && /^data:(image\/(?:jpeg|webp));base64,/.exec(value);
    if (!header) return "";
    const payload = value.slice(header[0].length);
    if (!validBase64(payload)) return "";
    const bytes = atob(payload);
    const dimensions = header[1] === jpeg ? jpegDimensions(bytes) : webpDimensions(bytes);
    if (!dimensions) return "";
    const {width, height} = dimensions;
    return width > 0 && height > 0 && width <= maxWidth && height <= maxHeight && width * height <= maxPixels ? value : "";
  }

  function normalizeList(values) {
    if (values == null) return [];
    if (!Array.isArray(values) || values.length > maxPerExpense) return null;
    const result = [];
    for (const value of values) {
      const receipt = normalize(value);
      if (!receipt) return null;
      result.push(receipt);
    }
    return result;
  }

  async function decode(source) {
    try {
      const image = new Image();
      image.src = source;
      await image.decode();
      if (image.naturalWidth && image.naturalHeight) return image;
    } catch { /* Let unsupported or damaged images use the same message. */ }
    throw new Error(unreadable);
  }

  async function canDecode(value) {
    if (!normalize(value)) return false;
    try {
      await decode(value);
      return true;
    } catch {
      return false;
    }
  }

  function checkSourceSize(width, height) {
    if (Math.max(width, height) > maxSourceSide || width * height > maxSourcePixels) throw new Error(tooLarge);
  }

  async function rejectOversizedPng(file) {
    const header = new DataView(await file.slice(0, 24).arrayBuffer());
    if (header.byteLength === 24 && header.getUint32(0) === 0x89504e47 && header.getUint32(4) === 0x0d0a1a0a
      && header.getUint32(12) === 0x49484452) {
      checkSourceSize(header.getUint32(16), header.getUint32(20));
    }
  }

  function encode(canvas, type, quality) {
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  }

  function dataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error(unreadable));
      reader.readAsDataURL(blob);
    });
  }

  async function compress(image) {
    const {naturalWidth: width, naturalHeight: height} = image;
    checkSourceSize(width, height);
    const fit = Math.min(1, maxWidth / width, maxHeight / height, Math.sqrt(maxPixels / (width * height)));
    const canvas = document.createElement("canvas");
    let preferWebp = height > width * 2;
    try {
      for (const factor of [1, 0.85, 0.72, 0.6, 0.52]) {
        const scale = fit * factor;
        canvas.width = Math.max(1, Math.floor(width * scale));
        canvas.height = Math.max(1, Math.floor(height * scale));
        const context = canvas.getContext("2d", {alpha: false});
        if (!context) continue;
        try {
          context.fillStyle = "#fff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.imageSmoothingQuality = "high";
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
        } catch { continue; }

        // Keep native proportions and favor readable text before reducing pixel count.
        for (const type of preferWebp ? [webp, jpeg] : [jpeg]) {
          for (const quality of type === webp ? [0.9, 0.78, 0.65] : [0.92, 0.82, 0.72, 0.62]) {
            const encoded = await encode(canvas, type, quality).catch(() => null);
            if (!encoded?.size || encoded.type !== type) {
              if (type === webp) preferWebp = false;
              break;
            }
            if (`data:${type};base64,`.length + Math.ceil(encoded.size / 3) * 4 <= maxDataLength) {
              const prepared = normalize(await dataUrl(encoded));
              if (prepared) return prepared;
              if (type === webp) preferWebp = false;
              break;
            }
          }
        }
      }
    } catch {
      throw new Error(tooLarge);
    } finally {
      canvas.width = canvas.height = 0;
    }
    throw new Error(tooLarge);
  }

  async function prepare(file) {
    if (!(file instanceof Blob) || !file.size || file.type === "image/svg+xml"
      || (file.type && file.type !== "application/octet-stream" && !file.type.startsWith("image/"))) {
      throw new Error(unreadable);
    }
    if (file.size > maxSourceBytes) throw new Error(tooLarge);
    await rejectOversizedPng(file);

    const url = URL.createObjectURL(file);
    try {
      return await compress(await decode(url));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function fromAI(value) {
    const thumbnail = typeof value === "string" && value.length <= maxPreviewLength
      && /^data:image\/(?:jpeg|png|webp);base64,/.exec(value);
    if (!thumbnail || !validBase64(value.slice(thumbnail[0].length))) throw new Error(unreadable);
    return compress(await decode(value));
  }

  globalThis.TravelReceipts = Object.freeze({prepare, fromAI, normalize, normalizeList, canDecode, maxPerExpense, maxDataLength});
})();
