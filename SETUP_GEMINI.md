# Guía rápida: Conectar la API de Gemini en el E-Book IA

El proyecto funciona en **modo local (offline)** automáticamente si no configuras una API key, pero puedes activar **Gemini en vivo** de dos maneras:

---

## 1. Obtener tu API Key gratuita en Google AI Studio

1. Entra a [Google AI Studio](https://aistudio.google.com/).
2. Inicia sesión con tu cuenta de Google y selecciona **Get API key → Create API key**.
3. Copia la clave generada (empieza por `AIza...`). **Nunca la subas a GitHub.**

---

## 2. Opción recomendada para publicar (Proxy en Netlify — Clave oculta)

Tu libro en Book Creator incrusta páginas estáticas desde GitHub Pages. Para que nadie pueda ver tu clave en el código fuente:

1. Entra a [Netlify](https://app.netlify.com/) → **Add new site → Import an existing project** y conecta tu repositorio `DanielJuarez-AI/ebook-ia`.
2. Netlify detectará automáticamente `netlify.toml` y la función en `netlify/functions/gemini.mjs`.
3. Ve a **Site configuration → Environment variables** y agrega:
   - **Key:** `GEMINI_API_KEY`
   - **Value:** tu API key de Google AI Studio.
4. Haz deploy del sitio. Tu endpoint quedará en:
   `https://TU-SITIO.netlify.app/.netlify/functions/gemini`
5. Abre `assets/config.js` en este repositorio y pega esa URL en `proxyUrl`:
   ```js
   proxyUrl: "https://TU-SITIO.netlify.app/.netlify/functions/gemini",
   ```
6. Sube el cambio a GitHub (`git push`). Todas las conexiones en Book Creator quedarán activas automáticamente con *guardrails* y límite de peticiones desde el servidor.

### Alternativa: Cloudflare Worker
Si prefieres Cloudflare Workers, crea un Worker con el contenido de `cloudflare-worker/worker.js`, agrega el secreto `GEMINI_API_KEY` en **Settings → Variables and Secrets**, y pega la URL del Worker en `assets/config.js`.

---

## 3. Opción rápida para pruebas o demo en clase (Sin servidor)

En cualquiera de las páginas del e-book (o en `index.html`), haz clic en el botón **🟡 Modo local · Configurar IA** (o **⚙️ Configurar API de Gemini**):

- Elige **API Key local (solo este navegador)**, pega tu clave de Google AI Studio y haz clic en **Probar conexión → Guardar**.
- La clave se guarda únicamente en `localStorage` de tu navegador actual (nunca se sube al repositorio).
