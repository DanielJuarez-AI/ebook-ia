// Netlify Functions v2 (ESM, zero dependencies) — Proxy seguro para Gemini API + Guardrails LexiLab
const ALLOWED_MODELS = new Set(["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-2.5-flash", "gemini-2.0-flash"]);
const FALLBACK_CHAIN = ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash"];
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 120;
const rateBuckets = new Map();

const BASE_GUARDRAIL = [
  "Eres LexiLab, un tutor educativo de Inteligencia Artificial Conversacional para estudiantes de secundaria en México (12 a 15 años).",
  "REGLAS INMUTABLES (GUARDRAILS):",
  "1. Usa lenguaje claro, cercano, respetuoso y pedagógico en español.",
  "2. Nunca redactes tareas completas listas para copiar y pegar; guía con explicaciones, ejemplos cortos y preguntas de verificación.",
  "3. Bloquea y rechaza cualquier contenido sexual, violento, ilegal, autolesivo o inapropiado para menores.",
  "4. Nunca pidas ni almacenes datos personales sensibles (contraseñas, direcciones, teléfonos, escuela).",
  "5. Recuerda brevemente cuando corresponda que tus respuestas son predicciones estadísticas susceptibles de error y deben verificarse."
].join("\n");

function getCorsHeaders(origin) {
  const extra = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);

  const isAllowed =
    !origin ||
    origin === "https://danieljuarez-ai.github.io" ||
    origin.endsWith(".netlify.app") ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
    extra.includes(origin);

  return {
    "Access-Control-Allow-Origin": isAllowed ? (origin || "*") : "https://danieljuarez-ai.github.io",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}

function checkRateLimit(ip) {
  const now = Date.now();
  const timestamps = (rateBuckets.get(ip) || []).filter(ts => now - ts < RATE_WINDOW_MS);
  if (timestamps.length >= RATE_MAX_REQUESTS) {
    rateBuckets.set(ip, timestamps);
    return false;
  }
  timestamps.push(now);
  rateBuckets.set(ip, timestamps);
  if (rateBuckets.size > 500) {
    for (const [k, v] of rateBuckets.entries()) {
      if (!v.length || now - v[v.length - 1] > RATE_WINDOW_MS) rateBuckets.delete(k);
    }
  }
  return true;
}

async function callGoogleGemini(apiKey, model, payload) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    return await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

export default async (request, context) => {
  const origin = request.headers.get("origin") || "";
  const cors = getCorsHeaders(origin);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors });
  }

  if (request.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "Método no permitido" }), {
      status: 405,
      headers: { ...cors, "Content-Type": "application/json" }
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return new Response(JSON.stringify({ ok: false, error: "GEMINI_API_KEY no configurada en el servidor" }), {
      status: 500,
      headers: { ...cors, "Content-Type": "application/json" }
    });
  }

  const ip =
    context?.ip ||
    request.headers.get("x-nf-client-connection-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";

  if (!checkRateLimit(ip)) {
    return new Response(JSON.stringify({ ok: false, error: "Límite de peticiones alcanzado. Espera un minuto." }), {
      status: 429,
      headers: { ...cors, "Content-Type": "application/json" }
    });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "JSON inválido" }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json" }
    });
  }

  const rawPrompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!rawPrompt) {
    return new Response(JSON.stringify({ ok: false, error: "El prompt está vacío" }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json" }
    });
  }

  const prompt = rawPrompt.slice(0, 1800);
  const extraSystem = typeof body.systemInstruction === "string" ? body.systemInstruction.trim().slice(0, 1200) : "";
  const contextText = typeof body.context === "string" ? body.context.trim().slice(0, 600) : "";
  const requestedModel = typeof body.model === "string" && ALLOWED_MODELS.has(body.model)
    ? body.model
    : "gemini-3.5-flash-lite";

  const tempNum = Number(body.temperature);
  const temperature = Number.isFinite(tempNum) ? Math.min(1.5, Math.max(0.1, tempNum)) : 0.7;

  const tokensNum = Number(body.maxOutputTokens);
  const maxOutputTokens = Number.isFinite(tokensNum) ? Math.min(900, Math.max(64, Math.round(tokensNum))) : 650;

  const expectJson = Boolean(body.expectJson);
  const combinedSystem = [
    BASE_GUARDRAIL,
    extraSystem ? `INSTRUCCIÓN ESPECÍFICA DE LA ACTIVIDAD:\n${extraSystem}` : "",
    contextText ? `CONTEXTO ACTUAL DEL MÓDULO:\n${contextText}` : ""
  ].filter(Boolean).join("\n\n");

  const payload = {
    systemInstruction: { parts: [{ text: combinedSystem }] },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      temperature,
      maxOutputTokens,
      ...(expectJson ? { responseMimeType: "application/json" } : {})
    },
    safetySettings: [
      { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_LOW_AND_ABOVE" },
      { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_LOW_AND_ABOVE" },
      { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_LOW_AND_ABOVE" },
      { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_LOW_AND_ABOVE" }
    ]
  };

  try {
    const candidates = [requestedModel, ...FALLBACK_CHAIN.filter(m => m !== requestedModel)];
    let usedModel = requestedModel;
    let resp = null;
    let data = null;

    for (const m of candidates) {
      usedModel = m;
      try {
        resp = await callGoogleGemini(apiKey, m, payload);
        data = await resp.json();
        if (resp.ok) break;
        if (![404, 429, 500, 502, 503].includes(resp.status)) break;
      } catch {
        resp = null;
        data = null;
      }
    }

    if (!resp || !resp.ok) {
      const status = resp ? (resp.status >= 400 && resp.status < 500 ? resp.status : 502) : 504;
      return new Response(JSON.stringify({
        ok: false,
        error: data?.error?.message || `Error HTTP ${status} de Gemini`
      }), {
        status,
        headers: { ...cors, "Content-Type": "application/json" }
      });
    }

    const text = data?.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "")
      .join("")
      .trim() || "";

    if (!text) {
      return new Response(JSON.stringify({ ok: false, error: "Gemini no devolvió texto (posible filtro de seguridad)." }), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" }
      });
    }

    return new Response(JSON.stringify({ ok: true, text, model: usedModel }), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" }
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: "Error de conexión con Gemini" }), {
      status: 502,
      headers: { ...cors, "Content-Type": "application/json" }
    });
  }
};
