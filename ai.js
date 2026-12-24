// On-device AI helpers for Pairroom:
// - Live conversation summary, action items, open questions & topic extraction
// - Contextual smart reply suggestions
// - Sensitive info / privacy guard for chat drafts
// - Live speech-to-text captions wrapper (Web Speech API)
// - Markdown meeting notes formatter

const STOP_WORDS = new Set([
  "a","an","the","and","or","but","if","then","else","when","at","by","for","with",
  "about","against","between","into","through","during","before","after","above","below",
  "to","from","up","down","in","out","on","off","over","under","again","further","once",
  "here","there","where","why","how","all","any","both","each","few","more","most","other",
  "some","such","no","nor","not","only","own","same","so","than","too","very","can","will",
  "just","should","now","is","are","was","were","be","been","being","have","has","had",
  "do","does","did","i","you","he","she","it","we","they","me","him","her","us","them",
  "my","your","his","its","our","their","this","that","these","those","am","what","which",
  "who","whom","as","of","also","like","really","yeah","yes","okay","ok","well","hey","hi",
  "hello","thanks","thank","please","got","get","going","gonna","want","know","think","make",
  "would","could","might","must","shall","let","lets","im","dont","cant","wont","thats",
  "youre","were","ive","weve","theyre","its","didnt","doesnt","isnt","arent","wasnt",
]);

const ACTION_RE =
  /\b(i'll|i will|we'll|we will|let's|lets|need to|have to|should|must|can you|could you|please|action item|todo|to-do|follow up|follow-up|send me|i can send|schedule|share|review|check|update|fix|deploy|push|commit|prepare|book|email|call|deadline|by tomorrow|by monday|by tuesday|by wednesday|by thursday|by friday|next week)\b/i;

const POSITIVE_WORDS = new Set([
  "great","good","awesome","nice","love","perfect","thanks","thank","excited","happy",
  "agree","sounds","works","ready","done","fixed","clean","helpful","cool","wonderful",
  "glad","sure","yes","yep","definitely","absolutely","brilliant","appreciate",
]);

const NEGATIVE_WORDS = new Set([
  "bad","issue","problem","bug","broken","fail","failed","error","sorry","cant","cannot",
  "blocked","stuck","hard","difficult","worried","late","delay","delayed","wrong","crash",
  "miss","missing","confusing","unclear","no","nope","never","unfortunately",
]);

function normalizeItems(messages = [], captions = [], selfRole = "") {
  const combined = [
    ...messages.map((m) => ({
      source: "chat",
      speaker: m.role === selfRole ? "You" : m.name || "Peer",
      text: (m.body || "").trim(),
      at: m.createdAt || new Date().toISOString(),
    })),
    ...captions
      .filter((c) => c.final && c.text?.trim())
      .map((c) => ({
        source: "voice",
        speaker: c.self ? "You" : c.speaker || "Peer",
        text: c.text.trim(),
        at: c.at || new Date().toISOString(),
      })),
  ].filter((x) => x.text.length > 0);
  return combined.sort((a, b) => a.at.localeCompare(b.at));
}

function tokenize(text) {
  return (text.toLowerCase().match(/[a-z0-9']{3,}/g) || []).filter(
    (w) =>
      !STOP_WORDS.has(w) &&
      !STOP_WORDS.has(w.replace(/'/g, "")) &&
      !/^\d+$/.test(w),
  );
}

export function analyzeConversation(messages = [], captions = [], selfRole = "") {
  const items = normalizeItems(messages, captions, selfRole);
  if (!items.length) {
    return {
      empty: true,
      summary: [],
      actionItems: [],
      questions: [],
      topics: [],
      sentiment: { label: "Neutral", score: 0 },
      stats: { totalTurns: 0, chatCount: 0, voiceCount: 0, wordCount: 0 },
    };
  }

  const freq = new Map();
  let pos = 0, neg = 0, wordCount = 0;
  for (const item of items) {
    const words = item.text.toLowerCase().match(/[a-z0-9']+/g) || [];
    wordCount += words.length;
    for (const w of words) {
      if (POSITIVE_WORDS.has(w)) pos++;
      if (NEGATIVE_WORDS.has(w)) neg++;
    }
    for (const tok of tokenize(item.text)) {
      freq.set(tok, (freq.get(tok) || 0) + 1);
    }
  }

  const topics = [...freq.entries()]
    .filter(([, count]) => count >= 1)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([word, count]) => ({ word, count }));

  const actionItems = [];
  const questions = [];
  const scored = [];

  items.forEach((item, idx) => {
    const t = item.text;
    if (ACTION_RE.test(t) && t.length >= 10) {
      actionItems.push({ speaker: item.speaker, text: t, source: item.source });
    }
    if (t.includes("?") && t.length >= 5) {
      questions.push({ speaker: item.speaker, text: t, source: item.source });
    }

    const toks = tokenize(t);
    const unique = new Set(toks);
    let score = 0;
    for (const tok of unique) score += Math.min(3, freq.get(tok) || 0);
    if (ACTION_RE.test(t)) score += 2.2;
    if (t.includes("?")) score += 0.8;
    // Slight bonus for medium-length informative sentences and recency
    if (t.length >= 24 && t.length <= 220) score += 1.4;
    score += (idx / items.length) * 0.6;
    scored.push({ ...item, score, idx });
  });

  const summary = scored
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(3, items.length))
    .sort((a, b) => a.idx - b.idx)
    .map(({ speaker, text, source }) => ({ speaker, text, source }));

  const rawSent = pos - neg;
  let label = "Neutral";
  if (rawSent >= 2) label = "Positive";
  else if (rawSent === 1) label = "Upbeat";
  else if (rawSent <= -2) label = "Tense";
  else if (rawSent === -1) label = "Cautious";

  return {
    empty: false,
    summary,
    actionItems: actionItems.slice(-6),
    questions: questions.slice(-5),
    topics,
    sentiment: { label, score: rawSent },
    stats: {
      totalTurns: items.length,
      chatCount: items.filter((i) => i.source === "chat").length,
      voiceCount: items.filter((i) => i.source === "voice").length,
      wordCount,
    },
  };
}

export function suggestReplies(messages = [], selfRole = "") {
  const last = [...messages].reverse().find((m) => m.body?.trim());
  if (!last) {
    return ["Hey! Ready when you are.", "Can you hear me clearly?", "Let's jump right in."];
  }
  if (last.role === selfRole) return [];

  const text = last.body.toLowerCase();
  if (/\b(hear|audio|mic|sound|volume|mute|echo)\b/.test(text)) {
    return ["Loud and clear!", "Audio is a bit quiet on my end.", "Let me toggle my mic."];
  }
  if (/\b(see|camera|video|screen|blur|dark|light)\b/.test(text)) {
    return ["Yes, I can see you clearly!", "One sec, adjusting my camera.", "Let me enable Auto-Light."];
  }
  if (/\b(schedule|time|tomorrow|meeting|sync|next week|calendar|when)\b/.test(text)) {
    return ["Tomorrow works for me!", "I'll send a calendar invite.", "What time suits you best?"];
  }
  if (/\b(send|share|link|doc|file|repo|url|email)\b/.test(text)) {
    return ["Sure, sending it over now.", "Got it, thanks for sharing!", "I'll follow up right after the call."];
  }
  if (/\b(thanks|thank you|appreciate)\b/.test(text)) {
    return ["Anytime!", "Happy to help!", "Great talking with you."];
  }
  if (text.includes("?")) {
    return ["Yes, that sounds good.", "Let me check and get back to you.", "Could you share a bit more detail?"];
  }
  if (/\b(bye|later|wrap up|gotta go|good talk)\b/.test(text)) {
    return ["Great catching up!", "Talk soon — I'll share the notes.", "Have a great rest of your day!"];
  }
  return ["Makes sense!", "Sounds good to me.", "I'll add that to our notes."];
}

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_RE = /(?<!\w)(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}(?!\w)/g;
const SECRET_RE = /\b(?:sk-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,})\b/g;

export function detectSensitiveInfo(text = "") {
  const findings = [];
  if (!text) return { hasSensitive: false, findings, redacted: text };
  const emails = text.match(EMAIL_RE);
  const phones = text.match(PHONE_RE);
  const secrets = text.match(SECRET_RE);
  if (emails?.length) findings.push({ type: "email", count: emails.length, label: "email address" });
  if (phones?.length) findings.push({ type: "phone", count: phones.length, label: "phone number" });
  if (secrets?.length) findings.push({ type: "secret", count: secrets.length, label: "API key / token" });

  const redacted = text
    .replace(EMAIL_RE, "[redacted email]")
    .replace(PHONE_RE, "[redacted phone]")
    .replace(SECRET_RE, "[redacted token]");

  return { hasSensitive: findings.length > 0, findings, redacted };
}

export function formatMeetingNotes(analysis, captions = [], messages = [], selfRole = "") {
  const lines = [
    `# Pairroom Meeting Notes`,
    `Generated: ${new Date().toLocaleString()}`,
    `Tone: ${analysis.sentiment.label} · ${analysis.stats.wordCount} words (${analysis.stats.chatCount} chat, ${analysis.stats.voiceCount} voice turns)`,
    "",
  ];
  if (analysis.topics.length) {
    lines.push(`## Topics`, analysis.topics.map((t) => `- ${t.word} (${t.count})`).join("\n"), "");
  }
  if (analysis.summary.length) {
    lines.push(
      `## Summary`,
      ...analysis.summary.map((s) => `- **${s.speaker}:** ${s.text}`),
      "",
    );
  }
  if (analysis.actionItems.length) {
    lines.push(
      `## Action Items`,
      ...analysis.actionItems.map((a) => `- [ ] **${a.speaker}:** ${a.text}`),
      "",
    );
  }
  if (analysis.questions.length) {
    lines.push(
      `## Open Questions`,
      ...analysis.questions.map((q) => `- **${q.speaker}:** ${q.text}`),
      "",
    );
  }
  const transcript = normalizeItems(messages, captions, selfRole);
  if (transcript.length) {
    lines.push(
      `## Transcript`,
      ...transcript.map((item) => `- [${item.source}] **${item.speaker}:** ${item.text}`),
    );
  }
  return lines.join("\n");
}

export function supportsSpeechRecognition() {
  return typeof window !== "undefined" && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function startCaptions({ onInterim, onFinal, onError, lang = navigator.language || "en-US" }) {
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Ctor) {
    onError?.("Live captions aren't supported in this browser. Try Chrome or Edge.");
    return { stop() {} };
  }

  let active = true;
  let rec = null;

  function boot() {
    if (!active) return;
    rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = lang;

    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript?.trim() || "";
        if (!text) continue;
        if (res.isFinal) {
          onFinal?.(text);
        } else {
          interim += (interim ? " " : "") + text;
        }
      }
      onInterim?.(interim);
    };

    rec.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        active = false;
        onError?.("Microphone access for captions was blocked.");
      } else if (event.error === "audio-capture") {
        active = false;
        onError?.("No microphone detected for captions.");
      }
    };

    rec.onend = () => {
      onInterim?.("");
      if (active) {
        setTimeout(boot, 250);
      }
    };

    try {
      rec.start();
    } catch {
      // Ignore already-started errors
    }
  }

  boot();

  return {
    stop() {
      active = false;
      onInterim?.("");
      try {
        rec?.stop();
      } catch {
        // Ignore stop errors
      }
    },
  };
}
