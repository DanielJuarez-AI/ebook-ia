(function (global) {
  "use strict";

  const root = global.EbookIA = global.EbookIA || {};

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  root.escapeHtml = escapeHtml;

  const STORAGE_KEY = "ebook_ia_progress_v1";
  const BADGE_DEFS = {
    declarativo: { id: "declarativo", icon: "📘", name: "Explorador Declarativo", desc: "Explora Módulos 1 y 2 o RA 1 y 2" },
    prompt: { id: "prompt", icon: "🧠", name: "Maestro del Prompt", desc: "Completa Misión 1 y 2 en LexiLab" },
    etico: { id: "etico", icon: "🛡️", name: "Guardián Ético", desc: "Completa Dilemas y Detector PII en Módulo 4" },
    graduado: { id: "graduado", icon: "🏆", name: "Graduado IA Crítica", desc: "Obtén 7 o más aciertos en el Reto Final" }
  };

  function defaultProgress() {
    return {
      xp: 0,
      streak: 0,
      completed: {},
      badges: {},
      stats: {},
      promptHistory: []
    };
  }

  function readProgress() {
    try {
      const raw = root.storage.get(STORAGE_KEY);
      if (!raw) return defaultProgress();
      const p = JSON.parse(raw);
      return {
        xp: Number(p.xp) || 0,
        streak: Number(p.streak) || 0,
        completed: p.completed && typeof p.completed === "object" ? p.completed : {},
        badges: p.badges && typeof p.badges === "object" ? p.badges : {},
        stats: p.stats && typeof p.stats === "object" ? p.stats : {},
        promptHistory: Array.isArray(p.promptHistory) ? p.promptHistory : []
      };
    } catch {
      return defaultProgress();
    }
  }

  function writeProgress(p) {
    root.storage.set(STORAGE_KEY, JSON.stringify(p));
    refreshBarStats();
    global.dispatchEvent(new CustomEvent("ebookia:progresschange", { detail: p }));
  }

  function showToast(msg) {
    let wrap = document.getElementById("eia-toast-wrap");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.id = "eia-toast-wrap";
      wrap.className = "eia-toast-wrap";
      wrap.setAttribute("aria-live", "polite");
      document.body.appendChild(wrap);
    }
    const t = document.createElement("div");
    t.className = "eia-toast";
    t.textContent = msg;
    wrap.appendChild(t);
    setTimeout(() => {
      t.remove();
    }, 3200);
  }

  function addXP(pts, reason) {
    const p = readProgress();
    const inc = Math.max(0, Math.round(Number(pts) || 0));
    if (!inc) return p;
    p.xp += inc;
    writeProgress(p);
    showToast(`+${inc} XP${reason ? " · " + reason : ""}`);
    return p;
  }

  function markComplete(modId) {
    const p = readProgress();
    const firstTime = !p.completed[modId];
    p.completed[modId] = true;
    if (firstTime) p.xp += 15;
    // Check declarative badge automatically
    if ((p.completed.m1 && p.completed.m2) || (p.completed.ra1 && p.completed.ra2)) {
      if (!p.badges.declarativo) {
        p.badges.declarativo = true;
        showToast("📘 ¡Insignia desbloqueada: Explorador Declarativo!");
      }
    }
    writeProgress(p);
    if (firstTime) showToast("✓ Conexión completada (+15 XP)");
    return p;
  }

  function unlockBadge(badgeId) {
    const def = BADGE_DEFS[badgeId];
    if (!def) return;
    const p = readProgress();
    if (p.badges[badgeId]) return;
    p.badges[badgeId] = true;
    p.xp += 25;
    writeProgress(p);
    showToast(`${def.icon} ¡Insignia desbloqueada: ${def.name}! (+25 XP)`);
  }

  function updateStat(key, valOrFn) {
    const p = readProgress();
    const nextVal = typeof valOrFn === "function" ? valOrFn(p.stats[key]) : valOrFn;
    p.stats[key] = nextVal;
    writeProgress(p);
    return p;
  }

  function savePromptHistory(entry) {
    const p = readProgress();
    const next = [entry, ...p.promptHistory].slice(0, 6);
    p.promptHistory = next;
    writeProgress(p);
    return next;
  }

  function resetProgress() {
    writeProgress(defaultProgress());
    showToast("Progreso reiniciado");
  }

  function refreshBarStats() {
    const p = readProgress();
    const xpEl = document.getElementById("eia-xp-val");
    const badgeEl = document.getElementById("eia-badge-val");
    const statusBtn = document.getElementById("eia-status-btn");
    if (xpEl) xpEl.textContent = `${p.xp} XP`;
    if (badgeEl) {
      const count = Object.keys(p.badges).filter(k => p.badges[k]).length;
      badgeEl.textContent = `${count}/4 insignias`;
    }
    if (statusBtn && root.Gemini) {
      const mode = root.Gemini.getMode();
      statusBtn.classList.toggle("live", mode !== "offline");
      statusBtn.textContent =
        mode === "proxy"
          ? "🟢 Gemini en vivo (Proxy)"
          : mode === "apikey"
            ? "🟢 Gemini en vivo (Local)"
            : "🟡 Modo local · Configurar IA";
    }
  }

  function offlineGlossaryAnswer(question, customAnswers) {
    const q = question.toLowerCase();
    for (const [kw, ans] of Object.entries(customAnswers || {})) {
      if (q.includes(kw.toLowerCase())) return ans;
    }
    if (q.includes("token")) {
      return "Un token es la pieza mínima de texto (palabra, sílaba o signo) en la que un LLM divide tus frases para procesarlas con números y probabilidad.";
    }
    if (q.includes("alucinaci")) {
      return "Una alucinación ocurre cuando un modelo de lenguaje genera una respuesta muy fluida y segura, pero inventa fechas, datos o citas sin respaldo real. Siempre hay que verificar.";
    }
    if (q.includes("prompt") || q.includes("rol") || q.includes("formato")) {
      return "La fórmula de un buen prompt combina 4 piezas: Rol (quién es la IA), Contexto (tu nivel y meta), Tarea (acción exacta) y Formato (tabla, lista o pasos).";
    }
    if (q.includes("eliza") || q.includes("regla")) {
      return "ELIZA (1966) fue creado por Joseph Weizenbaum. Usaba reglas rígidas IF-THEN buscando palabras clave para responder con plantillas fijas sin aprender.";
    }
    if (q.includes("transformer") || q.includes("atenci")) {
      return "La arquitectura Transformer (Vaswani et al., 2017) analiza todos los tokens en paralelo mediante capas de atención para entender qué palabras se relacionan dentro de la ventana de contexto.";
    }
    if (q.includes("privacidad") || q.includes("dato") || q.includes("sesgo") || q.includes("ética") || q.includes("etica")) {
      return "Nunca compartas contraseñas, dirección, teléfono ni datos de tu escuela o compañeros en chats públicos. Además, revisa posibles sesgos y usa la IA como guía, no para copiar tareas.";
    }
    if (q.includes("webar") || q.includes("realidad") || q.includes("ra")) {
      return "WebAR permite visualizar modelos 3D directamente en el navegador usando la cámara o un código QR sin instalar aplicaciones adicionales.";
    }
    return "Estoy funcionando en modo local. Puedo responder dudas sobre tokens, alucinaciones, prompts (Rol-Contexto-Tarea-Formato), ELIZA, Transformers, WebAR y privacidad; o activa Gemini en ⚙️ para respuestas abiertas en vivo.";
  }

  function buildShellHtml(opts) {
    const darkClass = opts.theme === "dark" ? "eia-dark" : "";
    const hideLexi = Boolean(opts.hideDrawerButton);
    const chips = (opts.quickQuestions || []).map((q, idx) =>
      `<button type="button" class="eia-q-chip" data-qidx="${idx}">${escapeHtml(q)}</button>`
    ).join("");

    return `
      <nav class="eia-bar ${darkClass}" aria-label="Barra de progreso e IA del E-Book">
        <div class="eia-bar-left">
          <span class="eia-chip eia-xp" id="eia-xp-val">0 XP</span>
          <span class="eia-chip" id="eia-badge-val">0/4 insignias</span>
        </div>
        <div class="eia-bar-right">
          <button type="button" class="eia-status-btn" id="eia-status-btn">🟡 Modo local · Configurar IA</button>
          ${hideLexi ? "" : `<button type="button" class="eia-lexi-btn" id="eia-open-drawer">💬 Pregúntale a LexiLab</button>`}
        </div>
      </nav>

      <!-- Modal Configurar Gemini -->
      <div class="eia-modal-backdrop" id="eia-cfg-modal" role="dialog" aria-modal="true" aria-labelledby="eia-cfg-title">
        <div class="eia-modal">
          <div class="eia-modal-head">
            <h3 id="eia-cfg-title">⚙️ Conectar API de Gemini (LexiLab en vivo)</h3>
            <button type="button" class="eia-close-x" id="eia-cfg-close" aria-label="Cerrar configuración">✕</button>
          </div>
          <p class="eia-hint">
            Sin configuración, todas las actividades funcionan con el motor local. Para activar respuestas reales de Gemini, elige una opción:
          </p>
          <div class="eia-mode-tabs" role="tablist">
            <button type="button" class="eia-mode-tab active" data-mode-tab="proxy">Proxy (Recomendado)</button>
            <button type="button" class="eia-mode-tab" data-mode-tab="apikey">API Key local (Demo)</button>
          </div>

          <div id="eia-tab-proxy">
            <div class="eia-field">
              <label for="eia-proxy-input">URL del Proxy (Netlify Function o Cloudflare Worker)</label>
              <input id="eia-proxy-input" type="url" placeholder="https://tu-sitio.netlify.app/.netlify/functions/gemini" />
            </div>
            <p class="eia-hint">La API key permanece oculta en el servidor con guardrails y límite de uso. Consulta <code>SETUP_GEMINI.md</code>.</p>
          </div>

          <div id="eia-tab-apikey" style="display:none;">
            <div class="eia-field">
              <label for="eia-apikey-input">API Key de Google AI Studio (solo en este navegador)</label>
              <input id="eia-apikey-input" type="password" placeholder="AIza..." autocomplete="off" />
            </div>
            <p class="eia-hint">Ideal para pruebas rápidas en clase. Se guarda únicamente en tu navegador actual (<code>localStorage</code>) y nunca en GitHub.</p>
          </div>

          <div class="eia-field">
            <label for="eia-model-select">Modelo de Gemini</label>
            <select id="eia-model-select">
              <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Recomendado · Menor consumo)</option>
              <option value="gemini-3.6-flash">gemini-3.6-flash (Respaldo rápido)</option>
              <option value="gemini-3.8-flash">gemini-3.8-flash (Avanzado)</option>
            </select>
          </div>

          <div class="eia-modal-actions">
            <button type="button" class="eia-btn teal" id="eia-test-btn">Probar conexión</button>
            <button type="button" class="eia-btn primary" id="eia-save-btn">Guardar</button>
            <button type="button" class="eia-btn" id="eia-clear-btn">Usar modo local</button>
          </div>
          <div class="eia-test-out" id="eia-test-out" aria-live="polite"></div>
        </div>
      </div>

      <!-- Drawer LexiLab -->
      <div class="eia-drawer-backdrop" id="eia-drawer-bg" role="dialog" aria-modal="true" aria-labelledby="eia-drawer-title">
        <div class="eia-drawer">
          <div class="eia-drawer-head">
            <div>
              <div id="eia-drawer-title" style="font-weight:800;font-size:0.96rem;">🤖 LexiLab · Tutor Contextual</div>
              <div style="font-size:0.74rem;opacity:0.85;">${escapeHtml(opts.moduleName || "E-Book IA")}</div>
            </div>
            <button type="button" class="eia-close-x" id="eia-drawer-close" aria-label="Cerrar tutor LexiLab">✕</button>
          </div>
          <div class="eia-drawer-guard">🛡️ Guardrail activo · Tutor secundaria · Predicción estadística: verifica datos</div>
          ${chips ? `<div class="eia-drawer-quick" id="eia-drawer-quick">${chips}</div>` : ""}
          <div class="eia-drawer-msgs" id="eia-drawer-msgs" aria-live="polite">
            <div class="eia-dmsg bot">
              ¡Hola! Soy <strong>LexiLab</strong>. Pregúntame cualquier duda sobre lo que estás viendo en <strong>${escapeHtml(opts.moduleName || "este módulo")}</strong>.
              <small>Recuerda: nunca compartas datos personales reales en un chat.</small>
            </div>
          </div>
          <form class="eia-drawer-form" id="eia-drawer-form">
            <label for="eia-drawer-input" class="sr-only">Escribe tu duda para LexiLab</label>
            <input id="eia-drawer-input" type="text" placeholder="Escribe tu duda aquí..." maxlength="400" />
            <button type="submit">Enviar</button>
          </form>
        </div>
      </div>
    `;
  }

  function mountShell(opts = {}) {
    if (document.getElementById("eia-shell-root")) return;
    const host = document.createElement("div");
    host.id = "eia-shell-root";
    host.innerHTML = buildShellHtml(opts);
    document.body.insertBefore(host, document.body.firstChild);

    const modal = document.getElementById("eia-cfg-modal");
    const proxyInput = document.getElementById("eia-proxy-input");
    const keyInput = document.getElementById("eia-apikey-input");
    const modelSelect = document.getElementById("eia-model-select");
    const testOut = document.getElementById("eia-test-out");
    let modalTab = "proxy";

    function syncModalInputs() {
      if (!root.Gemini) return;
      const cfg = root.Gemini.getConfig();
      proxyInput.value = cfg.proxyUrl || "";
      keyInput.value = cfg.apiKey || "";
      modelSelect.value = cfg.model || "gemini-3.5-flash-lite";
      if (!cfg.proxyUrl && cfg.apiKey) setModalTab("apikey");
      else setModalTab("proxy");
    }

    function setModalTab(m) {
      modalTab = m;
      document.querySelectorAll(".eia-mode-tab").forEach(b => {
        b.classList.toggle("active", b.dataset.modeTab === m);
      });
      document.getElementById("eia-tab-proxy").style.display = m === "proxy" ? "block" : "none";
      document.getElementById("eia-tab-apikey").style.display = m === "apikey" ? "block" : "none";
    }

    document.querySelectorAll(".eia-mode-tab").forEach(b => {
      b.addEventListener("click", () => setModalTab(b.dataset.modeTab));
    });

    function openConfigModal() {
      syncModalInputs();
      testOut.className = "eia-test-out";
      testOut.textContent = "";
      modal.classList.add("open");
    }

    function closeConfigModal() {
      modal.classList.remove("open");
    }

    document.getElementById("eia-status-btn").addEventListener("click", openConfigModal);
    document.getElementById("eia-cfg-close").addEventListener("click", closeConfigModal);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeConfigModal(); });

    function applyConfigFromModal() {
      if (!root.Gemini) return;
      root.Gemini.saveConfig({
        proxyUrl: modalTab === "proxy" ? proxyInput.value : (proxyInput.value.trim() ? proxyInput.value : ""),
        apiKey: keyInput.value,
        model: modelSelect.value
      });
    }

    document.getElementById("eia-save-btn").addEventListener("click", () => {
      if (modalTab === "proxy" && proxyInput.value.trim() && !root.Gemini.isValidProxyUrl(proxyInput.value)) {
        testOut.className = "eia-test-out open err";
        testOut.textContent = "La URL del proxy debe empezar con https:// (o http://localhost para pruebas).";
        return;
      }
      applyConfigFromModal();
      refreshBarStats();
      testOut.className = "eia-test-out open ok";
      testOut.textContent = "Configuración guardada correctamente.";
      setTimeout(closeConfigModal, 700);
    });

    document.getElementById("eia-clear-btn").addEventListener("click", () => {
      root.Gemini.clearConfig();
      syncModalInputs();
      refreshBarStats();
      testOut.className = "eia-test-out open ok";
      testOut.textContent = "Cambiado a modo local sin API externa.";
    });

    document.getElementById("eia-test-btn").addEventListener("click", async () => {
      applyConfigFromModal();
      testOut.className = "eia-test-out open";
      testOut.textContent = "⏳ Probando conexión con Gemini...";
      const res = await root.Gemini.testConnection();
      if (res.ok) {
        testOut.className = "eia-test-out open ok";
        testOut.textContent = `✓ ${res.text}`;
      } else {
        testOut.className = "eia-test-out open err";
        testOut.textContent = `✕ ${res.error}`;
      }
      refreshBarStats();
    });

    // Drawer contextual
    const drawerBg = document.getElementById("eia-drawer-bg");
    const openBtn = document.getElementById("eia-open-drawer");
    const closeBtn = document.getElementById("eia-drawer-close");
    const msgsEl = document.getElementById("eia-drawer-msgs");
    const formEl = document.getElementById("eia-drawer-form");
    const inputEl = document.getElementById("eia-drawer-input");

    function openDrawer() {
      drawerBg.classList.add("open");
      inputEl.focus();
    }

    function closeDrawer() {
      drawerBg.classList.remove("open");
    }

    if (openBtn) openBtn.addEventListener("click", openDrawer);
    closeBtn.addEventListener("click", closeDrawer);
    drawerBg.addEventListener("click", (e) => { if (e.target === drawerBg) closeDrawer(); });

    async function askLexi(question) {
      const q = String(question || "").trim();
      if (!q) return;
      // Local quick privacy guard on drawer input
      if (/\b\d{10}\b|contraseñ|password/i.test(q)) {
        const warnDiv = document.createElement("div");
        warnDiv.className = "eia-dmsg bot";
        warnDiv.innerHTML = "🛡️ <strong>Guardrail de Privacidad:</strong> Detecté lo que parece un teléfono o contraseña. Recuerda nunca enviar datos personales reales a un chatbot.<small>Mensaje bloqueado localmente antes de enviarse.</small>";
        msgsEl.appendChild(warnDiv);
        msgsEl.scrollTop = msgsEl.scrollHeight;
        return;
      }

      const uDiv = document.createElement("div");
      uDiv.className = "eia-dmsg user";
      uDiv.textContent = q;
      msgsEl.appendChild(uDiv);

      const loadDiv = document.createElement("div");
      loadDiv.className = "eia-dmsg bot";
      loadDiv.textContent = "⏳ LexiLab está pensando...";
      msgsEl.appendChild(loadDiv);
      msgsEl.scrollTop = msgsEl.scrollHeight;

      const ctxStr = typeof opts.getContext === "function" ? opts.getContext() : "";
      let replyText = "";
      let tag = "Modo local";

      if (root.Gemini && root.Gemini.getMode() !== "offline") {
        const res = await root.Gemini.call({
          task: `drawer_${opts.moduleId || "ebook"}`,
          prompt: q,
          context: ctxStr,
          systemInstruction: "Responde en máximo 3 oraciones claras para un estudiante de secundaria usando el contexto del módulo.",
          temperature: 0.6,
          maxOutputTokens: 280
        });
        if (res.ok && res.text) {
          replyText = res.text;
          tag = "✨ Gemini en vivo · Predicción estadística";
        }
      }

      if (!replyText) {
        replyText = offlineGlossaryAnswer(q, opts.offlineAnswers);
      }

      loadDiv.innerHTML = `${escapeHtml(replyText)}<small>${escapeHtml(tag)}</small>`;
      msgsEl.scrollTop = msgsEl.scrollHeight;
    }

    formEl.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = inputEl.value;
      inputEl.value = "";
      askLexi(val);
    });

    document.querySelectorAll(".eia-q-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.qidx);
        const q = (opts.quickQuestions || [])[idx];
        if (q) askLexi(q);
      });
    });

    global.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeConfigModal();
        closeDrawer();
      }
    });

    global.addEventListener("ebookia:configchange", refreshBarStats);
    refreshBarStats();

    return { openConfigModal, openDrawer };
  }

  root.Core = {
    BADGE_DEFS,
    getProgress: readProgress,
    addXP,
    markComplete,
    unlockBadge,
    updateStat,
    savePromptHistory,
    resetProgress,
    mountShell,
    showToast,
    refreshBarStats
  };
})(window);
