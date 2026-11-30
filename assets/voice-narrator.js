(function (global) {
  "use strict";

  const root = global.EbookIA = global.EbookIA || {};
  let rate = 1.0;
  let speaking = false;
  let currentAudio = null;
  let seqCancelled = false;
  let cachedVoices = [];

  function loadVoices() {
    if (!("speechSynthesis" in global)) return [];
    cachedVoices = global.speechSynthesis.getVoices() || [];
    return cachedVoices;
  }

  if ("speechSynthesis" in global) {
    loadVoices();
    if (typeof global.speechSynthesis.addEventListener === "function") {
      global.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    } else {
      global.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }

  function pickSpanishVoice() {
    const voices = cachedVoices.length ? cachedVoices : loadVoices();
    if (!voices.length) return null;
    const score = (v) => {
      const lang = (v.lang || "").toLowerCase();
      const name = (v.name || "").toLowerCase();
      if (!lang.startsWith("es")) return -1;
      let pts = 0;
      if (lang.includes("mx")) pts += 40;
      else if (lang.includes("us") || lang.includes("419")) pts += 30;
      else if (lang.includes("es")) pts += 20;
      if (/natural|neural|google|microsoft|sabina|raul|dalia|jorge|paulina/i.test(name)) pts += 25;
      return pts;
    };
    const sorted = voices
      .map(v => ({ v, s: score(v) }))
      .filter(x => x.s >= 0)
      .sort((a, b) => b.s - a.s);
    return sorted.length ? sorted[0].v : null;
  }

  function stop() {
    seqCancelled = true;
    speaking = false;
    if (currentAudio) {
      try {
        currentAudio.pause();
        currentAudio.currentTime = 0;
      } catch {
        // ignore
      }
      currentAudio = null;
    }
    if ("speechSynthesis" in global) {
      try {
        global.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  function speakWebSpeech(text, opts) {
    const onEnd = opts?.onEnd || (() => {});
    const onError = opts?.onError || onEnd;
    if (!("speechSynthesis" in global)) {
      speaking = false;
      setTimeout(onEnd, 1800);
      return;
    }
    try {
      global.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(String(text || ""));
      utt.lang = "es-MX";
      utt.rate = opts?.rate || rate;
      const v = pickSpanishVoice();
      if (v) utt.voice = v;
      utt.onend = () => {
        speaking = false;
        onEnd();
      };
      utt.onerror = () => {
        speaking = false;
        onError();
      };
      speaking = true;
      global.speechSynthesis.speak(utt);
    } catch {
      speaking = false;
      onError();
    }
  }

  function speak(text, opts = {}) {
    stop();
    seqCancelled = false;
    if (opts.audioSrc) {
      try {
        const audio = new Audio(opts.audioSrc);
        audio.playbackRate = opts.rate || rate;
        currentAudio = audio;
        speaking = true;
        audio.onended = () => {
          speaking = false;
          currentAudio = null;
          if (opts.onEnd) opts.onEnd();
        };
        audio.onerror = () => {
          currentAudio = null;
          speakWebSpeech(text, opts);
        };
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => {
            currentAudio = null;
            speakWebSpeech(text, opts);
          });
        }
        return;
      } catch {
        // fallback to Web Speech
      }
    }
    speakWebSpeech(text, opts);
  }

  function speakSequence(lines, opts = {}) {
    stop();
    seqCancelled = false;
    const list = Array.isArray(lines) ? lines : [];
    let idx = 0;

    const next = () => {
      if (seqCancelled || idx >= list.length) {
        speaking = false;
        if (!seqCancelled && opts.onComplete) opts.onComplete();
        return;
      }
      const item = list[idx];
      if (opts.onLine) opts.onLine(idx, item);
      idx++;
      speakWebSpeech(item, {
        rate: opts.rate || rate,
        onEnd: next,
        onError: () => {
          speaking = false;
          if (opts.onComplete) opts.onComplete();
        }
      });
    };
    next();
  }

  root.Voice = {
    speak,
    speakSequence,
    stop,
    setRate(r) {
      const n = Number(r);
      if (Number.isFinite(n)) rate = Math.min(1.5, Math.max(0.7, n));
      if (currentAudio) currentAudio.playbackRate = rate;
      return rate;
    },
    getRate() { return rate; },
    isSpeaking() { return speaking; }
  };
})(window);
