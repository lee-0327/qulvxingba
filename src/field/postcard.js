(() => {
  "use strict";

  // One 360-point card at 3×. Measure everything before allocating a phone-sized canvas.
  const width = 1080, maxHeight = 7200, margin = 60, track = 226, textStart = 276;
  const paper = "#fffdf6", ink = "#183f34", muted = "#516a60", coral = "#c65940";
  const font = (size, weight = 400) =>
    `${weight} ${size}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
  const segmenter = typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("zh-CN", {granularity: "grapheme"}) : null;

  function checkHeight(height) {
    if (height > maxHeight) throw new DOMException("行程太长", "PostcardTooLong");
  }

  function layout(ctx, snapshot) {
    let y = 130;
    const labels = [], tracks = [];
    function paragraph(value, left, size, step, color, weight = 400) {
      const type = font(size, weight);
      ctx.font = type;
      const emit = (line) => {
        labels.push({value: line, left, middle: y + step / 2, type, color});
        y += step;
        checkHeight(y);
      };
      for (const line of value.split(/\r\n?|\n/)) {
        let buffer = "";
        for (const unit of segmenter ? segmenter.segment(line) : line) {
          const char = segmenter ? unit.segment : unit;
          if (buffer && ctx.measureText(buffer + char).width > width - margin - left) {
            emit(buffer);
            buffer = "";
          }
          buffer += char;
        }
        emit(buffer);
      }
    }
    paragraph(snapshot.name, margin, 78, 104, ink, 700);
    const header = y + 72;
    y = header;
    for (const day of snapshot.days) {
      y += 48;
      const label = day.date ? `${day.date.slice(0, 4)}年${day.label}` : day.label;
      paragraph(label, margin, 41, 60, "#376454", 700);
      y += 42;
      const stops = [];
      for (const entry of day.entries) {
        stops.push({middle: y + 32, time: entry.time});
        paragraph(entry.title, textStart, 47, 64, ink, 700);
        if (entry.place) {
          y += 9;
          paragraph(entry.place, textStart, 38, 54, muted);
        }
        if (entry.notes) {
          y += 12;
          paragraph(`备注：${entry.notes}`, textStart, 37, 54, "#82502f");
        }
        y += 56;
      }
      checkHeight(y);
      tracks.push({stops, end: y});
    }
    checkHeight(y + 26);
    return {height: y + 26, labels, tracks, header};
  }

  function paintHeader(ctx, height) {
    ctx.fillStyle = "#e9efe2";
    ctx.fillRect(0, 0, width, height);
    // Only the app's built-in watercolour may be used. Never load a trip's private cover.
    const image = document.querySelector(".field-cover img.trip-cover-image:not(.trip-cover-photo)");
    if (image?.complete && image.naturalWidth) {
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();
      ctx.drawImage(image, width - w, (height - h) / 2, w, h);
      const wash = ctx.createLinearGradient(0, 0, width, 0);
      wash.addColorStop(0, "#f0f3e9");
      wash.addColorStop(.48, "#eff3e9e8");
      wash.addColorStop(1, "#eff3e993");
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(margin + 27, 78, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = paper;
    ctx.font = font(32, 700);
    ctx.textAlign = "center";
    ctx.fillText("旅", margin + 27, 78);
    ctx.textAlign = "left";
    ctx.fillStyle = ink;
    ctx.font = font(34, 600);
    ctx.fillText("去旅行吧  ·  行程", margin + 72, 78);
  }

  async function render(snapshot) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = 1;
    try {
      const ctx = canvas.getContext("2d", {alpha: false});
      if (!ctx) throw new Error("Canvas unavailable");
      const {height, labels, tracks, header} = layout(ctx, snapshot);
      canvas.height = height;
      ctx.textBaseline = "middle";
      ctx.fillStyle = paper;
      ctx.fillRect(0, 0, width, height);
      paintHeader(ctx, header);
      for (const {value, left, middle, type, color} of labels) {
        ctx.font = type;
        ctx.fillStyle = color;
        ctx.fillText(value, left, middle);
      }
      for (const {stops, end} of tracks) {
        if (end < height - 26) {
          ctx.fillStyle = "#d9e1d6";
          ctx.fillRect(margin, end, width - 2 * margin, 2);
        }
        ctx.fillStyle = "#e8b7a6";
        ctx.fillRect(track - 1, stops[0].middle, 3, stops[stops.length - 1].middle - stops[0].middle);
        for (const {middle, time} of stops) {
          ctx.fillStyle = time ? ink : muted;
          ctx.font = font(42, 700);
          ctx.fillText(time || "待定", margin, middle, track - margin - 34);
          ctx.beginPath();
          ctx.arc(track, middle, 13, 0, Math.PI * 2);
          ctx.strokeStyle = paper;
          ctx.lineWidth = 12;
          ctx.stroke();
          ctx.fillStyle = time ? coral : "#9ba89e";
          ctx.fill();
        }
      }
      return await new Promise((resolve, reject) => canvas.toBlob(
        (blob) => blob?.size ? resolve(blob) : reject(new Error("PNG unavailable")), "image/png"));
    } finally {
      canvas.width = canvas.height = 1;
    }
  }

  globalThis.TripFieldPostcard = Object.freeze({render});
})();
