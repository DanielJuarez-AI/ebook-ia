(function (global) {
  "use strict";

  const root = global.EbookIA = global.EbookIA || {};
  const memStore = new Map();

  function safeGet(key) {
    try {
      return global.localStorage.getItem(key);
    } catch {
      return memStore.has(key) ? memStore.get(key) : null;
    }
  }

  function safeSet(key, val) {
    try {
      global.localStorage.setItem(key, val);
    } catch {
      memStore.set(key, String(val));
    }
  }

  function safeRemove(key) {
    try {
      global.localStorage.removeItem(key);
    } catch {
      memStore.delete(key);
    }
  }

  root.storage = { get: safeGet, set: safeSet, remove: safeRemove };

  const KEY_PROXY = "ebook_ia_proxy_url";
  const KEY_API = "ebook_ia_api_key";
  const KEY_MODEL = "ebook_ia_model";
  const KEY_CACHE = "ebook_ia_cache_v1";
  const CACHE_TTL_MS = 30 * 60 * 1000;
  const MAX_CACHE_ENTRIES = 25;

  const BASE_GUARDRAIL = [
    "Eres LexiLab, un tutor educativo de Inteligencia Artificial Conversacional para estudiantes de secundaria en México (12 a 15 años).",
    "REGLAS PEDAGÓGICAS (GUARDRAILS):",
    "1. Responde en español claro, amable, breve y adecuado para adolescentes.",
    "2. Nunca entregues tareas completas listas para copiar y pegar; guía paso a paso.",
    "3. Rechaza cualquier contenido inapropiado para menores.",
    "4. Nunca pidas datos personales (contraseñas, teléfono, dirección, escuela).",
    "5. Cuando corresponda, recuerda que tus salidas son predicciones estadísticas susceptibles de error."
  ].join("\n");

  function isValidProxyUrl(url) {
    if (!url || typeof url !== "string") return false;
    const trimmed = url.trim();
    return /^https:\/\//i.test(trimmed) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(trimmed);
  }

  function readQueryProxy() {
    try {
      const p = new URLSearchParams(global.location.search).get("proxy");
      if (isValidProxyUrl(p)) {
        safeSet(KEY_PROXY, p.trim());
        return p.trim();
      }
    } catch {
      // ignore
    }
    return "";
  }

  function getConfig() {
    const baseCfg = global.EBOOK_CONFIG || {};
    const qProxy = readQueryProxy();
    const storedProxy = safeGet(KEY_PROXY) || "";
    const defaultProxy = baseCfg.proxyUrl || "";
    const proxyUrl = isValidProxyUrl(qProxy)
      ? qProxy
      : isValidProxyUrl(storedProxy)
        ? storedProxy
        : isValidProxyUrl(defaultProxy)
          ? defaultProxy.trim()
          : "";

    const apiKey = (safeGet(KEY_API) || "").trim();
    const model = safeGet(KEY_MODEL) || baseCfg.defaultModel || "gemini-3.5-flash-lite";
    const fallbackModel = baseCfg.fallbackModel || "gemini-3.6-flash";
    return { proxyUrl, apiKey, model, fallbackModel };
  }

  function getMode() {
    const cfg = getConfig();
    if (cfg.proxyUrl) return "proxy";
    if (cfg.apiKey) return "apikey";
    return "offline";
  }

  function saveConfig({ proxyUrl, apiKey, model }) {
    if (typeof proxyUrl === "string") {
      const p = proxyUrl.trim();
      if (p && isValidProxyUrl(p)) safeSet(KEY_PROXY, p);
      else if (!p) safeRemove(KEY_PROXY);
    }
    if (typeof apiKey === "string") {
      const k = apiKey.trim();
      if (k) safeSet(KEY_API, k);
      else safeRemove(KEY_API);
    }
    if (typeof model === "string" && model.trim()) {
      safeSet(KEY_MODEL, model.trim());
    }
    global.dispatchEvent(new CustomEvent("ebookia:configchange"));
  }

  function clearConfig() {
    safeRemove(KEY_PROXY);
    safeRemove(KEY_API);
    safeRemove(KEY_MODEL);
    global.dispatchEvent(new CustomEvent("ebookia:configchange"));
  }

  function readCache(cacheKey) {
    if (!cacheKey) return null;
    try {
      const raw = safeGet(KEY_CACHE);
      if (!raw) return null;
      const map = JSON.parse(raw);
      const entry = map[cacheKey];
      if (!entry) return null;
      if (Date.now() - entry.ts > CACHE_TTL_MS) {
        delete map[cacheKey];
        safeSet(KEY_CACHE, JSON.stringify(map));
        return null;
      }
      return entry;
    } catch {
      return null;
    }
  }

  function writeCache(cacheKey, value) {
    if (!cacheKey) return;
    try {
      const raw = safeGet(KEY_CACHE);
      const map = raw ? JSON.parse(raw) : {};
      map[cacheKey] = { ...value, ts: Date.now() };
      const keys = Object.keys(map);
      if (keys.length > MAX_CACHE_ENTRIES) {
        keys.sort((a, b) => (map[a].ts || 0) - (map[b].ts || 0));
        while (keys.length > MAX_CACHE_ENTRIES) {
          const oldest = keys.shift();
          delete map[oldest];
        }
      }
      safeSet(KEY_CACHE, JSON.stringify(map));
    } catch {
      // ignore storage quota
    }
  }

  function parseJsonResponse(text) {
    if (!text || typeof text !== "string") return null;
    const cleaned = text
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    try {
      return JSON.parse(cleaned);
    } catch {
      const firstBrace = cleaned.indexOf("{");
      const lastBrace = cleaned.lastIndexOf("}");
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        try {
          return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
        } catch {
          return null;
        }
      }
      return null;
    }
  }

  async function callDirectGoogle(apiKey, model, fallbackModel, opts) {
    const combinedSystem = [
      BASE_GUARDRAIL,
      opts.systemInstruction ? `INSTRUCCIÓN ESPECÍFICA:\n${opts.systemInstruction}` : "",
      opts.context ? `CONTEXTO ACTUAL:\n${opts.context}` : ""
    ].filter(Boolean).join("\n\n");

    const payload = {
      systemInstruction: { parts: [{ text: combinedSystem }] },
      contents: [{ role: "user", parts: [{ text: String(opts.prompt).slice(0, 1800) }] }],
      generationConfig: {
        temperature: opts.temperature,
        maxOutputTokens: opts.maxOutputTokens,
        ...(opts.expectJson ? { responseMimeType: "application/json" } : {})
      },
      safetySettings: [
        { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_LOW_AND_ABOVE" },
        { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_LOW_AND_ABOVE" },
        { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_LOW_AND_ABOVE" },
        { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_LOW_AND_ABOVE" }
      ]
    };

    const runModel = async (m) => {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      return fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: opts.signal
      });
    };

    let usedModel = model;
    let resp = await runModel(usedModel);
    if (resp.status === 404 && fallbackModel && usedModel !== fallbackModel) {
      usedModel = fallbackModel;
      resp = await runModel(usedModel);
    }

    const data = await resp.json();
    if (!resp.ok) {
      return { ok: false, error: data?.error?.message || `HTTP ${resp.status}` };
    }
    const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim() || "";
    if (!text) {
      return { ok: false, error: "Gemini no devolvió texto (posible filtro de seguridad)." };
    }
    return { ok: true, text, model: usedModel };
  }

  async function call(options) {
    const opts = {
      task: options?.task || "general",
      prompt: String(options?.prompt || "").trim(),
      systemInstruction: options?.systemInstruction || "",
      context: options?.context || "",
      temperature: Number.isFinite(Number(options?.temperature)) ? Number(options.temperature) : 0.7,
      maxOutputTokens: Number.isFinite(Number(options?.maxOutputTokens)) ? Number(options.maxOutputTokens) : 650,
      expectJson: Boolean(options?.expectJson),
      cacheKey: options?.cacheKey || null
    };

    const mode = getMode();
    if (!opts.prompt) {
      return { ok: false, text: "", json: null, cached: false, mode, error: "Prompt vacío" };
    }

    if (mode === "offline") {
      return { ok: false, text: "", json: null, cached: false, mode: "offline", error: "Gemini no configurado (modo local)" };
    }

    if (opts.cacheKey) {
      const hit = readCache(opts.cacheKey);
      if (hit) {
        return { ok: true, text: hit.text || "", json: hit.json || null, cached: true, mode, error: null };
      }
    }

    const cfg = getConfig();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);

    try {
      let rawRes;
      if (mode === "proxy") {
        const resp = await fetch(cfg.proxyUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            task: opts.task,
            prompt: opts.prompt,
            systemInstruction: opts.systemInstruction,
            context: opts.context,
            model: cfg.model,
            temperature: opts.temperature,
            maxOutputTokens: opts.maxOutputTokens,
            expectJson: opts.expectJson
          }),
          signal: controller.signal
        });
        const data = await resp.json();
        rawRes = data?.ok
          ? { ok: true, text: data.text, model: data.model || cfg.model }
          : { ok: false, error: data?.error || `Error del proxy (${resp.status})` };
      } else {
        rawRes = await callDirectGoogle(cfg.apiKey, cfg.model, cfg.fallbackModel, {
          ...opts,
          signal: controller.signal
        });
      }

      clearTimeout(timer);
      if (!rawRes.ok) {
        return { ok: false, text: "", json: null, cached: false, mode, error: rawRes.error };
      }

      let parsed = null;
      if (opts.expectJson) {
        parsed = parseJsonResponse(rawRes.text);
        if (!parsed) {
          return {
            ok: false,
            text: rawRes.text,
            json: null,
            cached: false,
            mode,
            fallback: true,
            error: "Respuesta JSON inválida"
          };
        }
      }

      if (opts.cacheKey) {
        writeCache(opts.cacheKey, { text: rawRes.text, json: parsed });
      }
      return { ok: true, text: rawRes.text, json: parsed, cached: false, mode, error: null };
    } catch (err) {
      clearTimeout(timer);
      const msg = err?.name === "AbortError" ? "Tiempo de espera agotado (18 s)" : "Error de red al conectar con Gemini";
      return { ok: false, text: "", json: null, cached: false, mode, error: msg };
    }
  }

  async function testConnection() {
    const mode = getMode();
    if (mode === "offline") {
      return { ok: false, mode, error: "Ingresa una URL de proxy o una API Key primero." };
    }
    return call({
      task: "healthcheck",
      prompt: "Responde únicamente con: Conexión exitosa con LexiLab.",
      temperature: 0.2,
      maxOutputTokens: 60
    });
  }

  root.Gemini = {
    getConfig,
    saveConfig,
    clearConfig,
    getMode,
    isValidProxyUrl,
    call,
    testConnection
  };
})(window);
