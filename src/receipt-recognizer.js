(() => {
  "use strict";

  const batchLimit = 4;
  const instructions = "仅识别每张原图上的已支付人民币支出，提取实付金额、交易日期、消费项目和地点。每笔都填写对应的原图序号，无法辨认的信息留空。";
  let readConnection;

  function bind(reader) {
    if (!readConnection && typeof reader === "function") readConnection = reader;
  }

  function available() {
    return navigator.onLine !== false && Boolean(readConnection?.());
  }

  function destination() {
    const config = readConnection?.();
    return config ? new URL(config.endpoint).host : "";
  }

  async function scan(images, {signal} = {}) {
    if (signal?.aborted) throw new DOMException("凭证识别已取消。", "AbortError");
    if (!Array.isArray(images) || images.length > batchLimit) throw new Error("每批最多识别 4 张凭证。");
    if (!images.length) return [];
    if (navigator.onLine === false) throw new Error("当前离线，可手动关联凭证。");
    const config = readConnection?.();
    if (!config) throw new Error("请在设置中配置可识图的 AI 接口，或手动关联凭证。");

    const prepared = Array.from(images, (image) => globalThis.TravelReceipts.normalize(image));
    if (prepared.some((image) => !image)) throw new Error("这批凭证中有图片无法读取，请重新选择。");
    const result = await globalThis.TravelAIClient.request(config, {mode: "ledger", text: instructions, images: prepared}, signal);
    if (signal?.aborted) throw new DOMException("凭证识别已取消。", "AbortError");
    if (config !== readConnection?.()) throw new Error("AI 接口设置已更改，请重新识别。");

    const evidence = Array.from(prepared, () => []);
    for (const action of result.actions) {
      if (action.kind !== "expense" || action.paymentState !== "completed" || action.currency !== "CNY") continue;
      // In a multi-image request absent provenance never implies an original index.
      const source = action.imageIndex === undefined && evidence.length === 1 ? 1 : action.imageIndex;
      if (!Number.isInteger(source) || source < 1 || source > evidence.length) continue;
      const {amountCents, date, title, place} = action;
      evidence[source - 1].push({amountCents, date, title, place});
    }
    return evidence;
  }

  globalThis.TravelReceiptRecognizer = Object.freeze({bind, available, destination, scan});
})();
