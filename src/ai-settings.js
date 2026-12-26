(() => {
  "use strict";

  const settingsKey = "go-travel-ai-settings-v1";
  const databaseName = "go-travel-ai-credentials-v1";
  const credentialStore = "credentials";
  const entry = "current";
  const modelId = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,149}$/;
  const keyPattern = /^[\x21-\x7e]{8,2048}$/;
  const providers = [
    ["openai", "OpenAI · 官方", "https://api.openai.com/v1", "https://developers.openai.com/api/reference/resources/models/methods/list", "官方密钥需保存在服务端。请填写你自己的兼容接口地址。"],
    ["deepseek", "DeepSeek · 官方", "https://api.deepseek.com", "https://api-docs.deepseek.com/api/list-models/", "使用 DeepSeek 开放平台密钥。"],
    ["dashscope", "阿里云百炼 · 北京", "https://dashscope.aliyuncs.com/compatible-mode/v1", "https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope", "使用北京地域密钥。也可自填业务空间的专属地址。"],
    ["siliconflow", "硅基流动 · 中国站", "https://api.siliconflow.cn/v1", "https://docs.siliconflow.cn/docs/userguide/quickstart", "使用中国站密钥，请选择支持对话的模型。"],
    ["moonshot", "Kimi · 月之暗面", "https://api.moonshot.cn/v1", "https://platform.kimi.com/docs/get-api-key", "使用 Kimi 开放平台密钥，请按模型能力选择文字或图片方式。"],
    ["zhipu", "智谱 · GLM", "https://open.bigmodel.cn/api/paas/v4", "https://docs.bigmodel.cn/cn/guide/develop/openai/introduction", "使用开放平台密钥。通用 API 与编程套餐的地址和权限可能不同。"],
    ["gemini", "Google · Gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "https://ai.google.dev/gemini-api/docs/openai#list-models", "使用 Gemini API 密钥。此地址使用兼容接口。"],
    ["groq", "Groq · 官方", "https://api.groq.com/openai/v1", "https://console.groq.com/docs/models", "使用 GroqCloud 密钥，请选择支持对话的模型。"]
  ];
  const domestic = new Set(["deepseek", "dashscope", "siliconflow", "moonshot", "zhipu"]);
  const safeErrors = {
    config: "请填写有效的 HTTPS 地址和模型名称。",
    official: "OpenAI 官方密钥需要保存在服务端。请填写你自己的兼容接口地址。",
    key: "请核对 API 密钥。地址、模型名称和发给 AI 的内容中都不要写入密钥。",
    auth: "服务未允许访问。请检查密钥及其接口权限。",
    rate: "服务提示额度不足或请求过于频繁，请到服务商处查看。",
    network: "暂时连不上所选接口。请检查网络和服务商的跨域权限。",
    server: "所选接口未返回结果。可以核对模型名后手动填入，或稍后再试。",
    response: "服务返回的格式不符合预期。可以核对模型名后手动填入。",
    "model-missing": "服务返回的列表里没有这个模型，请重新选择或确认后仅保存。",
    visionProbe: "图片测试未通过。模型没有读出测试图上的代码，请核对模型和接口的图片支持。",
    "vision-image": "浏览器未能生成测试图。可以刷新页面后重试。",
    timeout: "等待超时。已经发出的回复测试仍可能被服务商处理并计费。",
    cancelled: "已取消等待。已经发出的回复测试仍可能被服务商处理并计费。",
    storage: "浏览器未能更新本机设置，请检查存储权限后再试。",
    vault: "本机密钥无法加密读写，请保留本次密钥或检查浏览器存储权限。"
  };
  const visionErrors = {
    server: "接口未完成图片测试。请核对当前模型和接口是否支持图片输入。",
    response: "接口没有返回可验证的图片识别结果。请核对当前模型和接口是否支持图片输入。",
    imageUnsupported: "接口提示当前模型或接口不支持图片输入。请选择支持图片的模型后重试。",
    imageContent: "接口拒绝了测试图片。请核对当前模型和接口支持的图片格式。",
    payload: "接口拒绝接收测试图片，请核对服务商的请求限制。",
    gateway: "接口网关暂时不可用，可以稍后重新测试。",
    gatewayTimeout: "接口网关等待图片识别超时。已经发出的请求仍可能被服务商处理并计费。",
    timeout: "图片测试等待超时。已经发出的请求仍可能被服务商处理并计费。"
  };

  function settingsError(code) {
    const error = new Error(safeErrors[code]);
    error.code = code;
    return error;
  }

  function makeVisionSample() {
    const alphabet = "3479ACDEFHJKMNPQ";
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 88;
    const drawing = canvas.getContext("2d");
    if (!globalThis.crypto?.getRandomValues || !drawing) throw settingsError("vision-image");
    const random = crypto.getRandomValues(new Uint8Array(6));
    const expected = Array.from(random, (byte) => alphabet[byte % alphabet.length]).join("");
    drawing.fillStyle = "#fff";
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    drawing.fillStyle = "#111";
    drawing.font = "bold 42px monospace";
    drawing.textAlign = "center";
    drawing.textBaseline = "middle";
    drawing.fillText(expected, canvas.width / 2, canvas.height / 2);
    const dataUrl = canvas.toDataURL("image/png");
    if (!dataUrl.startsWith("data:image/png;base64,")) throw settingsError("vision-image");
    return {dataUrl, expected};
  }

  function openVault() {
    if (!globalThis.indexedDB) throw settingsError("vault");
    return new Promise((resolve, reject) => {
      let settled = false;
      const request = indexedDB.open(databaseName, 1);
      const timer = setTimeout(fail, 5000);
      function fail() {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(settingsError("vault"));
      }
      request.onupgradeneeded = () => request.result.createObjectStore(credentialStore);
      request.onerror = fail;
      request.onblocked = fail;
      request.onsuccess = () => {
        const db = request.result;
        if (settled) { db.close(); return; }
        settled = true;
        clearTimeout(timer);
        db.onversionchange = () => db.close();
        resolve(db);
      };
    });
  }

  async function vault(mode, operation) {
    const db = await openVault();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(credentialStore, mode);
        const request = operation(tx.objectStore(credentialStore));
        const timer = setTimeout(() => {
          try { tx.abort(); } catch { /* The transaction already ended. */ }
          fail();
        }, 5000);
        function fail() {
          clearTimeout(timer);
          reject(settingsError("vault"));
        }
        tx.onerror = fail;
        tx.onabort = fail;
        tx.oncomplete = () => {
          clearTimeout(timer);
          resolve(request.result);
        };
      });
    } catch {
      throw settingsError("vault");
    } finally {
      db.close();
    }
  }

  function vaultBinding(baseUrl, iv) {
    return {name: "AES-GCM", iv, additionalData: new TextEncoder().encode(`${databaseName}\n${baseUrl}`)};
  }

  async function rememberCredential(baseUrl, key) {
    if (!globalThis.isSecureContext || !globalThis.crypto?.subtle || !keyPattern.test(key)) throw settingsError("vault");
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = new TextEncoder().encode(key);
    try {
      const cryptoKey = await crypto.subtle.generateKey({name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
      const ciphertext = await crypto.subtle.encrypt(vaultBinding(baseUrl, iv), cryptoKey, bytes);
      await vault("readwrite", (store) => store.put({baseUrl, cryptoKey, iv, ciphertext}, entry));
    } catch {
      throw settingsError("vault");
    } finally {
      bytes.fill(0);
    }
  }

  async function restoreCredential(baseUrl) {
    if (!globalThis.isSecureContext || !globalThis.crypto?.subtle) throw settingsError("vault");
    const data = await vault("readonly", (store) => store.get(entry));
    if (!data || data.baseUrl !== baseUrl) return "";
    if (!(data.iv instanceof Uint8Array) || data.iv.byteLength !== 12 || !(data.ciphertext instanceof ArrayBuffer)
      || data.ciphertext.byteLength < 24 || data.ciphertext.byteLength > 2064
      || data.cryptoKey?.extractable !== false || data.cryptoKey.algorithm?.name !== "AES-GCM"
      || data.cryptoKey.algorithm?.length !== 256) throw settingsError("vault");
    let bytes;
    try {
      bytes = new Uint8Array(await crypto.subtle.decrypt(vaultBinding(baseUrl, data.iv), data.cryptoKey, data.ciphertext));
      const key = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
      if (!keyPattern.test(key)) throw settingsError("vault");
      return key;
    } catch {
      throw settingsError("vault");
    } finally {
      bytes?.fill(0);
    }
  }

  function forgetCredential() {
    return vault("readwrite", (store) => store.delete(entry));
  }

  function mount(host, {client, onApply, onInvalidate}) {
    if (!host) return {cancel() {}};
    host.innerHTML = `<form id="ai-settings" class="ai-setup form-grid">
      <label class="field full">服务商<select id="ai-provider"><option value="">选择服务商，或填写自己的地址</option></select></label>
      <p id="ai-provider-note" class="hint full" hidden></p>
      <a id="ai-provider-docs" class="ai-setup-link full" target="_blank" rel="noopener noreferrer" hidden>服务商文档</a>
      <label class="field full">接口地址<input id="ai-base" type="url" maxlength="1800" placeholder="https://你的接口地址/v1" autocomplete="off" spellcheck="false" required></label>
      <label class="field full">API 密钥 <span class="optional">按需填写</span><input id="ai-key" type="password" maxlength="2048" autocomplete="off" spellcheck="false" placeholder="填你自己的 API 密钥"></label>
      <p id="ai-key-state" class="hint full" role="status"></p>
      <div class="ai-setup-actions full"><button id="ai-list-models" class="button tonal" type="button">获取模型列表</button><button id="ai-cancel-detect" class="button quiet" type="button" hidden>取消等待</button></div>
      <p id="ai-models-status" class="hint full" role="status" hidden></p>
      <label id="ai-model-select-row" class="field full" hidden>从结果选择模型<select id="ai-model-select"></select></label>
      <label class="field">模型名称<input id="ai-model" maxlength="150" placeholder="也可以手动填模型 ID" autocomplete="off" spellcheck="false" required></label>
      <label class="field">使用方式<select id="ai-input-mode"><option value="image">文字与图片</option><option value="text">只用文字</option></select></label>
      <label class="ai-setup-choice full"><input id="ai-remember-config" type="checkbox" checked>在这台设备上记住地址和模型</label>
      <label class="ai-setup-choice full"><input id="ai-remember-key" type="checkbox">在这台设备上加密记住密钥</label>
      <p class="hint full">记住密钥仅适合自己的设备。当前网站代码仍可读取保存的密钥。</p>
      <label class="ai-setup-choice full"><input id="ai-test-reply" type="checkbox">检测时测试一次 AI 回复，可能产生费用</label>
      <p id="ai-detection-target" class="hint full"></p>
      <div class="ai-setup-actions full"><button id="ai-test-save" class="button primary" type="submit">检测并保存</button><button id="ai-save-only" class="button tonal" type="button">仅保存，不检测</button></div>
      <p id="ai-settings-status" class="hint full" role="status" hidden></p>
      <div class="ai-setup-actions full"><button id="ai-test-image" class="button tonal" type="button" aria-describedby="ai-vision-note">图片识别测试</button><button id="ai-cancel-image-test" class="button quiet" type="button" hidden>取消等待</button></div>
      <p id="ai-vision-note" class="hint full">单独验证当前模型能否读图。会发送一张临时测试图，可能产生费用。</p>
      <p id="ai-vision-status" class="hint full" role="status" hidden></p>
      <div class="ai-setup-actions ai-setup-manage full"><button id="ai-forget-key" class="button quiet" type="button">忘记密钥</button><button id="ai-reset-config" class="button quiet" type="button">清除接口配置</button></div>
      <p class="hint full">接口需允许浏览器跨域访问。</p>
    </form>`;

    const get = (id) => host.querySelector(`#${id}`);
    const form = get("ai-settings");
    const provider = get("ai-provider");
    const base = get("ai-base");
    const keyInput = get("ai-key");
    const modelInput = get("ai-model");
    const modelSelect = get("ai-model-select");
    const inputMode = get("ai-input-mode");
    const rememberConfig = get("ai-remember-config");
    const rememberKey = get("ai-remember-key");
    const testReply = get("ai-test-reply");
    let active;
    let revision = 0;
    let writing = false;
    let restoring = false;
    let storedCredential = false;
    let savedBase = "";
    let liveKey = "";

    for (const [label, isDomestic] of [["国内服务", true], ["国际服务", false]]) {
      const group = document.createElement("optgroup");
      group.label = label;
      for (const [id, name] of providers.filter(([id]) => domestic.has(id) === isDomestic)) {
        group.append(new Option(name, id));
      }
      provider.append(group);
    }
    provider.append(new Option("自定义兼容接口", "custom"));

    function status(id, message = "", isError = false) {
      const element = get(id);
      element.textContent = message;
      element.hidden = !message;
      element.dataset.kind = isError ? "error" : "";
    }

    function explainProvider() {
      const selected = providers.find(([id]) => id === provider.value);
      const link = get("ai-provider-docs");
      status("ai-provider-note", selected?.[4]);
      link.hidden = !selected;
      if (selected) link.href = selected[3];
      else link.removeAttribute("href");
    }

    function renderModelList(models = []) {
      modelSelect.replaceChildren(new Option("选择一个模型", ""), ...models.map((id) => new Option(id, id)));
      if (models.includes(modelInput.value)) modelSelect.value = modelInput.value;
      get("ai-model-select-row").hidden = models.length === 0;
    }

    function sync() {
      for (const control of form.querySelectorAll("input, select")) control.disabled = writing;
      rememberKey.disabled = writing || !rememberConfig.checked;
      for (const id of ["ai-list-models", "ai-test-save", "ai-save-only", "ai-test-image"]) get(id).disabled = Boolean(active || writing || restoring);
      get("ai-cancel-detect").hidden = !active || active.type === "vision";
      get("ai-cancel-image-test").hidden = active?.type !== "vision";
      get("ai-forget-key").disabled = writing || !(storedCredential || liveKey || keyInput.value);
      get("ai-reset-config").disabled = writing || !(savedBase || base.value || modelInput.value || liveKey || storedCredential);
      status("ai-key-state", liveKey ? (storedCredential ? "已从这台设备准备好密钥。" : "本次页面的密钥已就绪。") : "接口需要密钥时，请在这里填写。");
      status("ai-detection-target", testReply.checked
        ? "检测将向所选接口发送一次简短的固定文字。"
        : "默认检测查询模型列表，不发送账单或图片。");
    }

    function stop(announce = false) {
      const operation = active;
      active = null;
      operation?.controller.abort();
      if (operation && announce) {
        if (operation.type === "vision") status("ai-vision-status", "已取消等待。已发出的图片测试仍可能被处理并计费。");
        else status(operation.type === "models" ? "ai-models-status" : "ai-settings-status", safeErrors.cancelled);
      }
      sync();
    }

    function edit({target = false, clearModels = false, invalidate = true} = {}) {
      revision++;
      restoring = false;
      stop();
      status("ai-vision-status");
      if (target) {
        keyInput.value = "";
        liveKey = "";
        rememberKey.checked = false;
      }
      if (clearModels) {
        renderModelList();
        status("ai-models-status");
      }
      testReply.checked = false;
      if (invalidate) onInvalidate();
      status("ai-settings-status", "设置已修改，保存后生效。");
      sync();
    }

    function messageFor(error, fallback) {
      return Object.hasOwn(safeErrors, error?.code) ? safeErrors[error.code] : fallback;
    }

    function candidate(requireModel = true) {
      const seed = {baseUrl: base.value, model: requireModel ? modelInput.value : "model-list"};
      const checked = client.configure(seed);
      const typed = keyInput.value.trim();
      const key = typed || (checked.baseUrl === savedBase ? liveKey : "");
      const config = client.configure({...seed, apiKey: key});
      const mode = inputMode.value === "text" ? "text" : "image";
      return {config, key, mode};
    }

    function begin(type) {
      active = {type, controller: new AbortController()};
      sync();
      return active;
    }

    function end(operation) {
      if (active === operation) active = null;
      sync();
    }

    async function discover() {
      if (active || writing || restoring) return;
      let operation;
      try {
        const {config, key} = candidate(false);
        operation = begin("models");
        status("ai-models-status", "正在获取模型列表…");
        const ids = await client.models({baseUrl: config.baseUrl, apiKey: key}, operation.controller.signal);
        if (active !== operation) return;
        const models = [...new Set(ids.filter((id) => typeof id === "string" && modelId.test(id) && (!key || !id.includes(key))))].slice(0, 1000);
        renderModelList(models);
        status("ai-models-status", models.length
          ? `返回 ${models.length} 个模型，可从结果选择或手动填写。`
          : "服务没有返回可选模型，可以手动填写模型名。");
      } catch (error) {
        if (!operation || active === operation) {
          status("ai-models-status", messageFor(error, "未能获取模型，请检查地址和密钥。"), true);
        }
      } finally {
        end(operation);
      }
    }

    async function testImage() {
      if (active || writing || restoring) return;
      let operation;
      try {
        const {config} = candidate();
        const target = new URL(config.endpoint).hostname;
        if (!confirm(`向 ${target} 发送一张临时测试图来验证图片识别能力。测试可能产生费用。继续吗？`)) return;
        const sample = makeVisionSample();
        operation = begin("vision");
        status("ai-vision-status", "正在测试模型能否读图…");
        await client.probeImage(config, sample, operation.controller.signal);
        if (active === operation) status("ai-vision-status", "图片识别测试通过。当前模型读出了测试图上的代码。");
      } catch (error) {
        if (!operation || active === operation) {
          const message = Object.hasOwn(visionErrors, error?.code) ? visionErrors[error.code]
            : messageFor(error, "图片测试未完成。请检查模型和接口的图片支持后重试。");
          status("ai-vision-status", message, true);
        }
      } finally {
        end(operation);
      }
    }

    async function persist(config, key, mode, keepConfig, keepKey) {
      if (keepKey && !key) throw settingsError("key");
      const next = keepConfig ? JSON.stringify({baseUrl: config.baseUrl, model: config.model, mode, rememberKey: keepKey}) : null;
      let previous;
      try {
        previous = localStorage.getItem(settingsKey);
        if (next !== null) localStorage.setItem(settingsKey, next);
        else if (previous !== null) localStorage.removeItem(settingsKey);
      } catch {
        throw settingsError("storage");
      }
      try {
        if (keepKey) await rememberCredential(config.baseUrl, key);
        else if (storedCredential) await forgetCredential();
        storedCredential = keepKey;
      } catch {
        try {
          if (localStorage.getItem(settingsKey) === next) {
            if (previous === null) localStorage.removeItem(settingsKey);
            else localStorage.setItem(settingsKey, previous);
          }
        } catch { /* Keep the key out of plaintext even if preference storage fails. */ }
        throw settingsError("vault");
      }
    }

    async function save(detect) {
      if (active || writing || restoring) return;
      let operation;
      let ownsWrite = false;
      try {
        const {config, key, mode} = candidate();
        const remember = rememberConfig.checked;
        const rememberSecret = remember && rememberKey.checked;
        const reply = detect && testReply.checked;
        if (rememberSecret && !key) throw settingsError("key");
        if (detect) {
          operation = begin("probe");
          status("ai-settings-status", reply ? "正在测试一次 AI 回复…" : "正在检查接口和所选模型…");
          await client.probe(config, {reply}, operation.controller.signal);
          if (active !== operation) return;
        }
        active = null;
        writing = true;
        ownsWrite = true;
        sync();
        await persist(config, key, mode, remember, rememberSecret);
        savedBase = config.baseUrl;
        liveKey = key;
        keyInput.value = "";
        testReply.checked = false;
        const message = reply ? "文字回复测试通过。识图能力可单独测试。"
          : detect ? "接口和模型列表检查通过。" : "已保存本次填写的设置。";
        status("ai-settings-status", message);
        onApply(config, {mode, feedback: message});
      } catch (error) {
        if (!operation || active === operation || ownsWrite) {
          status("ai-settings-status", messageFor(error, "未能应用设置，请核对后再试。"), true);
        }
      } finally {
        if (ownsWrite) writing = false;
        end(operation);
      }
    }

    async function clear(reset) {
      if (writing) return;
      edit({target: true, clearModels: true});
      writing = true;
      sync();
      try {
        if (storedCredential) await forgetCredential();
        storedCredential = false;
        const previous = JSON.parse(localStorage.getItem(settingsKey) || "null");
        if (reset) localStorage.removeItem(settingsKey);
        else if (previous?.baseUrl && previous?.model) {
          localStorage.setItem(settingsKey, JSON.stringify({
            baseUrl: previous.baseUrl, model: previous.model,
            mode: previous.mode === "text" ? "text" : "image", rememberKey: false
          }));
        }
        if (reset) {
          form.reset();
          provider.value = "";
          savedBase = "";
          explainProvider();
        }
        status("ai-settings-status", reset ? "已清除这台设备上的接口设置。" : "已清除密钥。需要时可重新填写。");
      } catch (error) {
        status("ai-settings-status", messageFor(error, "暂时无法清除本机设置，请重试。"), true);
      } finally {
        writing = false;
        sync();
      }
    }

    async function restore() {
      let saved;
      try { saved = JSON.parse(localStorage.getItem(settingsKey) || "null"); }
      catch { return; }
      if (!saved) return;
      let config;
      try { config = client.configure({baseUrl: saved.baseUrl, model: saved.model}); }
      catch { return; }
      const mode = saved.mode === "text" ? "text" : "image";
      base.value = config.baseUrl;
      modelInput.value = config.model;
      inputMode.value = mode;
      provider.value = providers.find(([, , url]) => url === config.baseUrl)?.[0] ?? "custom";
      savedBase = config.baseUrl;
      storedCredential = saved.rememberKey === true;
      rememberKey.checked = storedCredential;
      explainProvider();
      if (!storedCredential) {
        onApply(config, {mode, restored: true});
        status("ai-settings-status", "地址和模型已从本机恢复。");
        sync();
        return;
      }
      const run = revision;
      restoring = true;
      sync();
      status("ai-settings-status", "正在恢复本机密钥…");
      try {
        const restored = await restoreCredential(config.baseUrl);
        if (run !== revision) return;
        if (restored) {
          const withKey = client.configure({baseUrl: config.baseUrl, model: config.model, apiKey: restored});
          liveKey = restored;
          onApply(withKey, {mode, restored: true});
          status("ai-settings-status", "地址、模型和密钥已从本机恢复。");
        } else {
          rememberKey.checked = false;
          onApply(config, {mode, restored: true});
          status("ai-settings-status", "地址和模型已恢复。请重新填写密钥。");
        }
      } catch {
        if (run === revision) {
          rememberKey.checked = false;
          onApply(config, {mode, restored: true});
          status("ai-settings-status", "无法恢复本机密钥，请重新填写或清除旧密钥。", true);
        }
      } finally {
        if (run === revision) restoring = false;
        sync();
      }
    }

    provider.addEventListener("change", () => {
      const selected = providers.find(([id]) => id === provider.value);
      if (selected) base.value = selected[2];
      else if (provider.value !== "custom") base.value = "";
      modelInput.value = "";
      edit({target: true, clearModels: true});
      explainProvider();
    });
    base.addEventListener("input", () => {
      provider.value = "custom";
      edit({target: true, clearModels: true});
      explainProvider();
    });
    keyInput.addEventListener("input", () => edit({clearModels: true}));
    modelInput.addEventListener("input", () => {
      modelSelect.value = modelInput.value;
      edit();
    });
    modelSelect.addEventListener("change", () => {
      if (!modelSelect.value) return;
      modelInput.value = modelSelect.value;
      edit();
    });
    inputMode.addEventListener("change", () => edit());
    rememberConfig.addEventListener("change", () => {
      if (!rememberConfig.checked) rememberKey.checked = false;
      edit({invalidate: false});
    });
    rememberKey.addEventListener("change", () => edit({invalidate: false}));
    testReply.addEventListener("change", () => stop());
    form.addEventListener("submit", (event) => { event.preventDefault(); void save(true); });
    get("ai-list-models").addEventListener("click", () => void discover());
    get("ai-test-image").addEventListener("click", () => void testImage());
    get("ai-save-only").addEventListener("click", () => void save(false));
    get("ai-cancel-detect").addEventListener("click", () => stop(true));
    get("ai-cancel-image-test").addEventListener("click", () => stop(true));
    get("ai-forget-key").addEventListener("click", () => void clear(false));
    get("ai-reset-config").addEventListener("click", () => void clear(true));

    const details = host.closest("details");
    details?.addEventListener("toggle", () => { if (!details.open) stop(true); });
    host.closest("dialog")?.addEventListener("close", () => stop(true));
    window.addEventListener("pagehide", () => stop());
    renderModelList();
    sync();
    void restore();
    return {cancel: () => stop(true)};
  }

  globalThis.TravelAISettings = Object.freeze({mount});
})();
