process.on('unhandledRejection', (err) => {
  console.error('[Guard] Unhandled rejection (kept alive):', err?.message || err);
});
const fs = require('fs');
const cron = require('node-cron');
const { execSync } = require('child_process');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, fetchLatestWaWebVersion, Browsers } = require('@whiskeysockets/baileys');
const qrcode = require('qrcode-terminal');
const pino = require('pino');

let pdfParse = null;
try { pdfParse = require('pdf-parse'); } catch {}

const ALLOWED_NUMBER = '918892265263';
const MODEL = 'gemma4:e2b-it-q4_K_M';
const NTFY_TOPIC = 'Simplibot';
let notifyEnabled = true;

async function pushNtfy(title, body, priority = 'high', tags = 'robot') {
  if (!notifyEnabled || !NTFY_TOPIC) return;
  try {
    const mdStrip = new RegExp('[*_~\x60]', 'g');
    const cleanBody = String(body || '')
      .replace(mdStrip, '')
      .replace(/\n{2,}/g, '\n')
      .trim();
    if (!cleanBody) return;
    const preview = cleanBody.length > 280 ? cleanBody.slice(0, 277) + '...' : cleanBody;
    await fetch('https://ntfy.sh/' + encodeURIComponent(NTFY_TOPIC), {
      method: 'POST',
      headers: {
        'Title': title,
        'Priority': priority,
        'Tags': tags,
        'Click': 'https://wa.me/' + ALLOWED_NUMBER
      },
      body: preview
    });
  } catch (e) {
    console.error('ntfy push error:', e.message);
  }
}

let aiMode = process.env.LLM_MODE || "auto"; // "auto" | "cloud" | "local"
let customModelOverride = "";
const cachedModels = {};
const providerMetrics = {};

function captureQuotaHeaders(name, headers, usageObj) {
  if (!headers) return;
  const getH = (k) => headers.get ? headers.get(k) : headers[k];
  const prev = providerMetrics[name] || { sessionTokens: 0, sessionCalls: 0 };
  const addedTokens = usageObj?.total_tokens || 0;
  providerMetrics[name] = {
    limitTokens: getH('x-ratelimit-limit-tokens') || prev.limitTokens || null,
    remainingTokens: getH('x-ratelimit-remaining-tokens') || prev.remainingTokens || null,
    resetTokens: getH('x-ratelimit-reset-tokens') || prev.resetTokens || null,
    limitRequests: getH('x-ratelimit-limit-requests') || prev.limitRequests || null,
    remainingRequests: getH('x-ratelimit-remaining-requests') || prev.remainingRequests || null,
    resetRequests: getH('x-ratelimit-reset-requests') || prev.resetRequests || null,
    sessionTokens: prev.sessionTokens + addedTokens,
    sessionCalls: prev.sessionCalls + (addedTokens > 0 ? 1 : 0),
    updatedAt: new Date().toLocaleTimeString()
  };
}
let lastUsedBrain = "None yet";

async function resolveProviderModel(name, apiUrl, apiKey, defaultModel) {
  if (customModelOverride) return customModelOverride;
  if (defaultModel) return defaultModel;
  if (cachedModels[name]) return cachedModels[name];
  try {
    const modelsUrl = apiUrl.replace(/\/chat\/completions\/?$/, "/models");
    const r = await fetch(modelsUrl, { headers: { "Authorization": "Bearer " + apiKey } });
    if (r.ok) {
      const d = await r.json();
      let ids = (d.data || []).map(m => (m.id || "").replace(/^models\//, "")).filter(id => id && !/whisper|orpheus|tts|guard|embed|moderation|audio|dall-e|image/i.test(id));
      if (apiUrl.includes("openrouter.ai") || apiUrl.includes("kilo.ai")) {
        const freeIds = ids.filter(id => id.endsWith(":free") || id === "openrouter/free");
        if (freeIds.length) ids = freeIds;
      }
      const prefs = [/qwen.*27b|qwen.*32b|qwen.*72b/i, /gpt-oss-120b/i, /llama-3\.3-70b|llama-3\.1-70b/i, /gemini-2\.5-flash|gemini-2\.0-flash/i, /gpt-oss-20b/i, /deepseek/i, /120b|70b|32b|27b|20b/i];
      for (const rx of prefs) {
        const hit = ids.find(id => rx.test(id));
        if (hit) { cachedModels[name] = hit; break; }
      }
      if (!cachedModels[name] && ids.length) cachedModels[name] = ids[0];
      if (cachedModels[name]) console.log(`Auto-selected ${name} model:`, cachedModels[name]);
    }
  } catch (e) {
    console.warn(`${name} model discovery failed:`, e.message);
  }
  return cachedModels[name] || "";
}

const PROVIDERS_FILE = require('path').join(process.env.HOME, 'wa-claude', 'providers.json');

function getCloudChain() {
  const fs = require('fs');
  try {
    if (fs.existsSync(PROVIDERS_FILE)) {
      const data = JSON.parse(fs.readFileSync(PROVIDERS_FILE, 'utf8'));
      return (data.providers || []).filter(p => p.enabled !== false && p.key);
    }
  } catch (e) {
    console.warn("Failed to read providers.json, falling back to .env:", e.message);
  }

  const chain = [];
  if (process.env.GROQ_API_KEY) {
    chain.push({ id: "groq", name: "Groq", url: "https://api.groq.com/openai/v1/chat/completions", key: process.env.GROQ_API_KEY, defaultModel: "", enabled: true });
  }
  if (process.env.OPENROUTER_API_KEY) {
    chain.push({ id: "openrouter", name: "OpenRouter", url: "https://openrouter.ai/api/v1/chat/completions", key: process.env.OPENROUTER_API_KEY, defaultModel: "openrouter/free", enabled: true });
  }
  if (process.env.NVIDIA_API_KEY) {
    chain.push({ id: "nvidia", name: "NVIDIA NIM", url: "https://integrate.api.nvidia.com/v1/chat/completions", key: process.env.NVIDIA_API_KEY, defaultModel: "", enabled: true });
  }
  if (process.env.LLM_API_KEY) {
    chain.push({ id: "custom", name: "CustomCloud", url: process.env.LLM_API_URL || "https://api.groq.com/openai/v1/chat/completions", key: process.env.LLM_API_KEY, defaultModel: "", enabled: true });
  }
  try {
    fs.writeFileSync(PROVIDERS_FILE, JSON.stringify({ providers: chain }, null, 2));
  } catch (e) {}
  return chain;
}

async function callLLM(payload, forceLocal = false) {
  const chain = getCloudChain();
  if (!forceLocal && aiMode !== "local" && chain.length > 0) {
    const oaiMessages = (payload.messages || []).map(m => {
      if (Array.isArray(m.images) && m.images.length > 0) {
        return {
          role: m.role,
          content: [
            { type: "text", text: m.content || "" },
            ...m.images.map(img => ({ type: "image_url", image_url: { url: "data:image/jpeg;base64," + img } }))
          ]
        };
      }
      return { role: m.role, content: m.content };
    });

    for (const p of chain) {
      try {
        const mdl = await resolveProviderModel(p.name, p.url, p.key, p.defaultModel);
        if (!mdl) continue;
        const body = { model: mdl, messages: oaiMessages, temperature: payload.options?.temperature ?? 0.2 };
        if (payload.format === "json") body.response_format = { type: "json_object" };
        const r = await fetch(p.url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + p.key },
          body: JSON.stringify(body)
        });
        if (r.ok) {
          const d = await r.json();
          captureQuotaHeaders(p.name, r.headers, d.usage);
          const txt = d.choices?.[0]?.message?.content;
          if (txt) {
            const actualModel = d.model || mdl;
            lastUsedBrain = `${p.name} (${actualModel})`;
            console.log("Replied via:", lastUsedBrain);
            return { ok: true, json: async () => ({ message: { content: txt } }) };
          }
        }
        console.warn(`${p.name} (${mdl}) failed HTTP ${r.status}, trying next fallback...`);
      } catch (e) {
        console.warn(`${p.name} error (${e.message}), trying next fallback...`);
      }
    }
  }
  lastUsedBrain = `Local Ollama (${MODEL})`;
  console.log("Replied via:", lastUsedBrain);
  return fetch("http://127.0.0.1:11434/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

const TAVILY_KEY = process.env.TAVILY_KEY || '';
const STORE_PATH = './wa-store.json';
const STATE_PATH = './state.json';
const DOCS_DIR = '/data/data/com.termux/files/home/simplibot/docs';
const MAX_STORED_MESSAGES = 3000;

if (!fs.existsSync(DOCS_DIR)) fs.mkdirSync(DOCS_DIR, { recursive: true });

const sentIds = new Set();
const HISTORY_PATH = "./chat-history.json";
let history = [];
try {
  if (fs.existsSync(HISTORY_PATH)) history = JSON.parse(fs.readFileSync(HISTORY_PATH, "utf8")) || [];
} catch {}
function saveHistory() {
  try {
    while (history.length > 10) history.shift();
    fs.writeFileSync(HISTORY_PATH, JSON.stringify(history));
  } catch {}
}
let lastTopic = '';
let isProcessing = false;
let saveTimer = null;

// Persistent state (auto-reply, exclusions, active folder)
let autoReplyMode = 'off'; // 'off' | 'away' | 'ai'
let awayMessage = 'Simplibot: Chandan will reply as soon as he saw u r messages';
let excludedNumbers = [];
let activeFolder = '';
const lastAutoReply = new Map();

try {
  if (fs.existsSync(STATE_PATH)) {
    const s = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    if (s.autoReplyMode) autoReplyMode = s.autoReplyMode;
    if (s.awayMessage) awayMessage = s.awayMessage;
    if (Array.isArray(s.excludedNumbers)) excludedNumbers = s.excludedNumbers;
    if (typeof s.activeFolder === 'string') activeFolder = s.activeFolder;
  }
} catch (e) {
  console.error('State load error:', e.message);
}

function saveState() {
  try {
    fs.writeFileSync(STATE_PATH, JSON.stringify({ autoReplyMode, awayMessage, excludedNumbers, activeFolder }));
  } catch (e) {
    console.error('State save error:', e.message);
  }
}

// Local WhatsApp message & contact store
let store = { contacts: {}, messages: [] };
try {
  if (fs.existsSync(STORE_PATH)) {
    store = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    store.contacts = store.contacts || {};
    store.messages = store.messages || [];
  }
} catch (e) {
  console.error('Store load error, starting fresh:', e.message);
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      if (store.messages.length > MAX_STORED_MESSAGES) {
        store.messages = store.messages.slice(-MAX_STORED_MESSAGES);
      }
      fs.writeFileSync(STORE_PATH, JSON.stringify(store));
    } catch (e) {
      console.error('Store save error:', e.message);
    }
  }, 2000);
}

function extractText(msg) {
  const m = msg?.message;
  if (!m) return '';
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentWithCaptionMessage?.message?.documentMessage?.caption ||
    ''
  ).trim();
}

function saveContact(id, name) {
  if (!id || !name) return;
  store.contacts[id] = name;
}

function recordMessage(msg) {
  const jid = msg?.key?.remoteJid || '';
  if (!jid || jid === 'status@broadcast' || jid.endsWith('@newsletter')) return;

  let text = extractText(msg);
  if (!text) return;

  const id = msg.key.id || `${jid}:${Date.now()}`;
  if (store.messages.some((m) => m.id === id)) return;

  const senderJid = msg.key.fromMe ? 'ME' : (msg.key.participant || jid);
  if (msg.pushName && !msg.key.fromMe) saveContact(senderJid, msg.pushName);

  const tsRaw = Number(msg.messageTimestamp || Math.floor(Date.now() / 1000));
  const ts = tsRaw > 1e12 ? tsRaw : tsRaw * 1000;

  store.messages.push({
    id,
    jid,
    senderJid,
    senderName: msg.key.fromMe ? 'You' : (store.contacts[senderJid] || msg.pushName || senderJid.split('@')[0]),
    chatName: store.contacts[jid] || (jid.endsWith('@g.us') ? 'Group' : (msg.pushName || jid.split('@')[0])),
    text: text.slice(0, 500),
    ts
  });
  scheduleSave();
}

// --- Document & Folder Helpers ---
function getAllDocFiles(dir, relBase = '') {
  let out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relBase ? path.join(relBase, entry.name) : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out = out.concat(getAllDocFiles(full, rel));
    } else if (/\.(txt|md|csv|json|pdf)$/i.test(entry.name)) {
      out.push({ rel, full });
    }
  }
  return out;
}

async function readDocText(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.pdf') {
    if (!pdfParse) return '';
    const data = await pdfParse(fs.readFileSync(filePath));
    return data.text || '';
  }
  return fs.readFileSync(filePath, 'utf8');
}

async function searchDocs(query) {
  let targetDir = DOCS_DIR;
  let relPrefix = '';
  let cleanQuery = query.trim();

  const folderMatch = cleanQuery.match(/^@([\w\-]+)\s+([\s\S]+)$/);
  if (folderMatch) {
    targetDir = path.join(DOCS_DIR, folderMatch[1]);
    relPrefix = folderMatch[1];
    cleanQuery = folderMatch[2].trim();
  }

  const files = getAllDocFiles(targetDir, relPrefix);
  if (!files.length) return '';
  const terms = cleanQuery.toLowerCase().replace(/[^\w\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
  const chunks = [];

  for (const f of files) {
    try {
      let text = await readDocText(f.full);
      const parts = text.match(/[\s\S]{1,450}/g) || [];
      for (const part of parts) {
        const lower = part.toLowerCase();
        const score = terms.reduce((acc, t) => acc + (lower.includes(t) ? 1 : 0), 0);
        if (score > 0 || parts.length <= 2) {
          chunks.push({ file: f.rel, score, text: part.replace(/\s+/g, ' ').trim() });
        }
      }
    } catch (e) {
      console.error('Doc read error:', f.rel, e.message);
    }
  }
  chunks.sort((a, b) => b.score - a.score);
  return chunks.slice(0, 4).map((c) => `[${c.file}]: ${c.text}`).join('\n');
}

// --- WhatsApp Search Helpers ---
function isWhatsAppSearch(text) {
  return (
    /^\/wa\s+/i.test(text) ||
    /\b(last message|latest message|whatsapp|what did .+ say|message from|messages from|msg from|sent by|chat with)\b/i.test(text)
  );
}

function searchLocalWhatsApp(query) {
  const clean = query.replace(/^\/wa\s+/i, "").toLowerCase();
  const stopWords = new Set([
    "what", "whats", "what's", "when", "where", "who", "whom", "whose", "why", "how", "which",
    "is", "are", "was", "were", "will", "would", "can", "could", "should", "do", "does", "did",
    "the", "a", "an", "and", "or", "but", "if", "then", "else", "for", "with", "about", "against",
    "last", "latest", "recent", "previous", "earlier", "before", "after", "ago", "back", "day", "days",
    "message", "messages", "msg", "msgs", "chat", "chats", "history", "group", "person",
    "sent", "send", "by", "from", "in", "on", "at", "to", "me", "my", "we", "us", "our", "you", "your",
    "he", "she", "it", "they", "them", "this", "that", "these", "those", "there", "here",
    "say", "said", "says", "tell", "told", "ask", "asked", "discuss", "discussed", "discussion",
    "talk", "talked", "talking", "mention", "mentioned", "find", "search", "check", "show", "give",
    "any", "some", "all", "of", "part", "may", "maybe", "be", "been", "being", "have", "has", "had"
  ]);
  const terms = clean.replace(/[^\w\s+]/g, " ").split(/\s+/).filter((w) => w.length >= 2 && !stopWords.has(w));

  if (terms.length === 0) {
    return store.messages.slice(-15).reverse()
      .map((m) => `[${new Date(m.ts).toLocaleString("en-IN")}] ${m.senderName} (${m.chatName}): ${m.text}`).join("\n");
  }

  const scored = [];
  for (let i = store.messages.length - 1; i >= 0; i--) {
    const m = store.messages[i];
    const resolvedSender = (store.contacts[m.senderJid] || m.senderName || "").toLowerCase();
    const resolvedChat = (store.contacts[m.jid] || m.chatName || "").toLowerCase();
    const haystack = `${resolvedSender} ${resolvedChat} ${m.senderJid} ${m.jid} ${m.text}`.toLowerCase();
    let hits = 0;
    for (const t of terms) {
      if (haystack.includes(t)) hits++;
    }
    if (hits > 0) {
      const displaySender = store.contacts[m.senderJid] || m.senderName;
      const displayChat = store.contacts[m.jid] || m.chatName;
      scored.push({
        hits,
        idx: i,
        line: `[${new Date(m.ts).toLocaleString("en-IN")}] ${displaySender} (chat: ${displayChat}): ${m.text}`
      });
    }
  }
  scored.sort((a, b) => b.hits - a.hits || b.idx - a.idx);
  return scored.slice(0, 25).map((s) => s.line).join("\n");
}

// --- Web Search Helpers ---
function needsWebSearch(text) {
  const t = text.trim();
  if (/^\/(local|wa|doc)\s+/i.test(t)) return false;
  if (/^\/web\s+/i.test(t)) return true;
  if (/^(hi|hello|hey|yo|good morning|good evening|thanks|thank you|ok|okay|cool|nice|bye|who are you|what can you do|help)\b[!?.]*$/i.test(t)) {
    return false;
  }
  return (
    t.includes('?') ||
    /^(who|what|when|where|why|how|which|whose|whom|is|are|was|were|will|can|does|did|tell|check|find|search|latest|news|weather|price|score|match|schedule|update|give)\b/i.test(t) ||
    t.split(/\s+/).length >= 3
  );
}

async function searchDuckDuckGo(query) {
  try {
    const res = await fetch("https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query), {
      headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36" }
    });
    const html = await res.text();
    const parts = [];
    const rx = /<a[^>]*class="result__a"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = rx.exec(html)) !== null && parts.length < 4) {
      const title = m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      const snippet = m[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      if (title && snippet) parts.push(`- ${title}: ${snippet}`);
    }
    return parts.join("\n");
  } catch (e) {
    console.error("DuckDuckGo error:", e.message);
    return "";
  }
}

async function searchWeb(query, preferTavily = false) {
  if (!preferTavily) {
    const ddg = await searchDuckDuckGo(query);
    if (ddg) return ddg;
  }
  if (!TAVILY_KEY) return '(Tavily API key not set)';
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: TAVILY_KEY,
        query,
        search_depth: 'basic',
        include_answer: true,
        max_results: 4
      })
    });
    const data = await res.json();
    const parts = [];
    if (data.answer) parts.push('Direct Summary: ' + data.answer);
    for (const r of data.results || []) {
      const content = (r.content || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      if (content) parts.push(`- ${r.title}: ${content}`);
    }
    return parts.join('\n');
  } catch (e) {
    console.error('Tavily error:', e.message);
    return '';
  }
}

function buildSearchQuery(prompt) {
  const clean = prompt.replace(/^\/(web|local|wa|doc)\s+/i, '').trim();
  const isFollowUp =
    /^(when|where|what time|which|and|how about|what about|1st|2nd|3rd|first|second|details|more|why|who)\b/i.test(clean) &&
    clean.split(/\s+/).length <= 7 &&
    lastTopic;
  const combined = isFollowUp ? `${lastTopic} ${clean}` : clean;
  if (!isFollowUp) lastTopic = clean;
  return combined;
}

// --- Ollama Chat ---
async function askOllama(prompt) {
  try {
    const cleanPrompt = prompt.replace(/^\/(web|local|wa|doc)\s+/i, '').trim();
    let userPayload = cleanPrompt;

    if (/^\/doc\s+/i.test(prompt)) {
      console.log('Searching local docs for:', cleanPrompt);
      const docSnippets = await searchDocs(cleanPrompt);
      if (!docSnippets) return 'No matching text found in ~/simplibot/docs. Upload a .txt, .csv, .md, .json, or .pdf file first.';
      userPayload =
        `User Question: ${cleanPrompt}\n\n` +
        `Excerpts from Uploaded Files:\n${docSnippets}\n\n` +
        `Answer the user's question directly using only the file excerpts above.`;
    } else if (/^\/(wa|search)\b|\b(whatsapp\s+(chat|msg|message|history)|my\s+(whatsapp|chats|messages)|chat\s+history|indexed\s+messages)\b/i.test(prompt)) {
      console.log('Searching local WhatsApp store for:', cleanPrompt);
      const waMatches = searchLocalWhatsApp(prompt);
      if (waMatches) {
        userPayload =
          `User Question: ${cleanPrompt}\n\n` +
          `Matching WhatsApp Messages (newest first):\n${waMatches}\n\n` +
          `Answer the user's question directly using these WhatsApp messages. Quote the exact message and timestamp.`;
      } else {
        return `No matching messages found in local store yet (${store.messages.length} messages indexed).`;
      }
    } else if (needsWebSearch(prompt)) {
      const searchQuery = buildSearchQuery(prompt);
      const isExplicitWeb = /^\/web\b/i.test(prompt.trim());
      console.log(isExplicitWeb ? "Searching Tavily for:" : "Searching DuckDuckGo for:", searchQuery);
      const snippets = await searchWeb(searchQuery, isExplicitWeb);
      if (snippets) {
        userPayload =
          `User Question: ${cleanPrompt}\n\n` +
          `Live Web Facts (Today is ${new Date().toDateString()}):\n` +
          `${snippets}\n\n` +
          `Use the web facts above if relevant, along with your own general knowledge and reasoning, to give a helpful, direct answer.`;
      }
    }

    history.push({ role: 'user', content: userPayload });
    while (history.length > 10) history.shift();

    const res = await callLLM({
        model: MODEL,
        think: false,
        options: { temperature: 0.2, num_ctx: 2048, use_mmap: true, use_mlock: false },
        messages: [
          {
            role: 'system',
            content: "You are Simplibot, a helpful, smart personal AI assistant on WhatsApp. If web facts, files, or WhatsApp messages are provided, use them as helpful context—otherwise use your own general knowledge and reasoning to analyze, summarize, or answer naturally. Never say \"The provided sources do not contain...\" or refuse because something is not in the context."
          },
          ...history
        ],
        stream: false
      }, typeof forceLocal !== "undefined" ? forceLocal : false);

    const data = await res.json();
    const reply = (data.message?.content || data.message?.thinking || '').trim() || '(Empty response)';
    history.push({ role: 'assistant', content: reply });
    saveHistory();
    return reply;
  } catch (e) {
    return 'Error talking to Ollama: ' + e.message;
  }
}


const WHISPER_BIN = path.join(process.env.HOME, 'whisper.cpp/build/bin/whisper-cli');
const WHISPER_MODEL = path.join(process.env.HOME, 'whisper.cpp/models/ggml-tiny.bin');
let lowBatteryAlertSent = false;
let callReplyEnabled = false;
let menuActive = false;
let translateTarget = '';

function getBatteryInfo() {
  try {
    const out = execFileSync('termux-battery-status', [], { timeout: 5000 }).toString();
    return JSON.parse(out);
  } catch {
    return null;
  }
}

function getPhoneStatus() {
  const bat = getBatteryInfo();
  const batText = bat
    ? `${bat.percentage}% (${bat.status}, ${bat.temperature}°C)`
    : 'Unavailable (install Termux:API app)';
  const freeMB = Math.round(os.freemem() / 1024 / 1024);
  const totalMB = Math.round(os.totalmem() / 1024 / 1024);
  const upMins = Math.floor(process.uptime() / 60);
  const upText = upMins >= 60 ? `${Math.floor(upMins / 60)}h ${upMins % 60}m` : `${upMins}m`;
  const docCount = getAllDocFiles(DOCS_DIR).length;

  return `*Simplibot Server Status*
• Battery: ${batText}
• Free RAM: ${freeMB} MB / ${totalMB} MB
• Bot Uptime: ${upText}
• Auto-Reply: ${autoReplyMode.toUpperCase()} (${excludedNumbers.length} excluded)
• Indexed WA Msgs: ${store.messages.length}
• Uploaded Docs: ${docCount} (folder: ${activeFolder || 'root'})`;
}

function transcribeVoice(oggBuffer) {
  const oggPath = path.join(__dirname, 'tmp-voice.ogg');
  const wavPath = path.join(__dirname, 'tmp-voice.wav');
  try {
    fs.writeFileSync(oggPath, oggBuffer);
    execFileSync('ffmpeg', ['-y', '-i', oggPath, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavPath], { stdio: 'ignore' });
    const out = execFileSync(WHISPER_BIN, ['-m', WHISPER_MODEL, '-f', wavPath, '-l', 'auto', '-nt', '-t', '4'], { timeout: 60000 }).toString();
    return out.replace(/\s+/g, ' ').trim();
  } finally {
    try { fs.unlinkSync(oggPath); } catch {}
    try { fs.unlinkSync(wavPath); } catch {}
  }
}


// --- Headless Workflow Engine (workflows.json) ---
const WORKFLOWS_PATH = './workflows.json';
let workflows = [];
let cronJobs = [];

async function runWorkflow(wf, sock, replyJid) {
  sock = global._activeWaSock || sock;
  console.log(`[${new Date().toLocaleString("en-IN", {timeZone: "Asia/Kolkata"})}] Starting workflow:`, wf.name);
  let prev = '';
    console.log('Running workflow:', wf.name);
  for (const step of wf.steps || []) {
    const fill = (s) => String(s || '').replace(/\{\{prev\}\}/g, prev);
    try {
      if (step.type === 'web') {
        const qStr = fill(step.query);
        const rm = qStr.match(/from\s+(.+?)\s+to\s+(.+?)(?:\s+(?:at|every|on|in)\b|$)/i);
        let webRes;
        if (rm && /route|map|dir/i.test(qStr + " " + (wf.name || ""))) {
          const orig = encodeURIComponent(rm[1].trim());
          const dest = encodeURIComponent(rm[2].trim());
          webRes = `🚗 *Directions:*\nhttps://www.google.com/maps/dir/?api=1&origin=${orig}&destination=${dest}&travelmode=driving`;
        } else {
          webRes = await searchWeb(qStr);
        }
        prev = step.append ? (prev + '\n\n' + webRes).trim() : webRes;
      } else if (step.type === 'http') {
        const res = await fetch(fill(step.url), {
          method: step.method || 'GET',
          headers: step.headers || { 'Content-Type': 'application/json' },
          body: step.body ? fill(typeof step.body === 'string' ? step.body : JSON.stringify(step.body)) : undefined
        });
        prev = await res.text();
      } else if (step.type === 'ai') {
        const res = await callLLM({
            model: MODEL,
            think: false,
            options: { temperature: 0.2, num_ctx: 2048, use_mmap: true, use_mlock: false },
            messages: [{ role: 'user', content: fill(step.prompt) }],
            stream: false
          }, typeof forceLocal !== "undefined" ? forceLocal : false);
        const data = await res.json();
        prev = (data.message?.content || data.message?.thinking || '').trim();
      } else if (step.type === 'shell') {
        prev = execSync(fill(step.command), { timeout: 60000 }).toString().trim();
      } else if (step.type === 'wa') {
        if (prev && prev.includes("google.com/maps") && step.message && !step.message.includes("{{prev}}") && !step.message.includes("google.com/maps")) {
          step.message = step.message + "\n" + prev;
        }
        const target = (!step.to || step.to === 'self')
          ? (replyJid || global._selfChatJid || '207975369203957@lid')
          : (step.to.includes('@') ? step.to : step.to.replace(/\D/g, '') + '@s.whatsapp.net');
        const sent = await sock.sendMessage(target, { text: fill(step.text || '{{prev}}') });
        if (sent?.key?.id) sentIds.add(sent.key.id);
      }
    } catch (e) {
      prev = `Error in ${step.type} step: ${e.message}`;
      console.error('Workflow error:', wf.name, prev);
    }
  }
  return prev;
}

function saveWorkflows() {
  try {
    fs.writeFileSync(WORKFLOWS_PATH, JSON.stringify(workflows, null, 2));
  } catch (e) {
    console.error('Workflows save error:', e.message);
  }
}

function loadWorkflows(sock) {
  if (sock) global._activeWaSock = sock;
  for (const job of cronJobs) job.stop();
  cronJobs = [];
  workflows = [];
  if (!fs.existsSync(WORKFLOWS_PATH)) return;
  try {
    workflows = JSON.parse(fs.readFileSync(WORKFLOWS_PATH, 'utf8')) || [];
    for (const wf of workflows) {
      if (!wf.paused && wf.trigger?.type === 'cron' && cron.validate(wf.trigger.schedule)) {
        const job = cron.schedule(wf.trigger.schedule, () => runWorkflow(wf, global._activeWaSock || sock), { timezone: "Asia/Kolkata" });
        cronJobs.push(job);
      }
    }
    console.log(`Loaded ${workflows.length} workflows (${cronJobs.length} scheduled).`);
  } catch (e) {
    console.error('Workflows load error:', e.message);
  }
}

// --- WhatsApp Socket ---
async function start() {
  let version = [2, 3000, 1056109635];
  try {
    const wa = await fetchLatestWaWebVersion({});
    if (wa && wa.version && wa.isLatest) version = wa.version;
  } catch {}
  console.log("Using Live WA Web v" + version.join("."));
  
  
  
  const { state, saveCreds } = await useMultiFileAuthState('./auth');
  // Hardcoded stable version to bypass 405 gateway rejection
  
  
  const sock = makeWASocket({
    version,
    browser: ['Chrome', 'Mac OS', '122.0.0.0'],
    auth: state,
    logger: pino({ level: 'warn' }),
    printQRInTerminal: false,
    markOnlineOnConnect: true,
    generateHighQualityLinkPreview: false
  });

  const origSendMessage = sock.sendMessage.bind(sock);
  sock.sendMessage = async (jid, content, options) => {
    const res = await origSendMessage(jid, content, options);
    try {
      const jidStr = String(jid || '');
      const targetNum = jidStr.split('@')[0].split(':')[0];
      const isSelfChat = targetNum === ALLOWED_NUMBER || jidStr.endsWith('@lid');
      if (notifyEnabled && isSelfChat && content) {
        const msgText = content.text || content.caption || (content.document ? ('File: ' + (content.fileName || 'Document')) : '');
        if (msgText && !/^(Still processing previous message|Thinking\.\.\.|⏳)/i.test(msgText.trim())) {
          console.log('[ntfy] Pushing reply to ' + NTFY_TOPIC); pushNtfy('Simplibot Reply', msgText, 'high', 'robot');
        }
      }
    } catch (e) {}
    return res;
  };

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('contacts.upsert', (contacts) => {
    for (const c of contacts || []) saveContact(c.id, c.name || c.notify || c.verifiedName);
    scheduleSave();
  });

  sock.ev.on('contacts.update', (contacts) => {
    for (const c of contacts || []) saveContact(c.id, c.name || c.notify || c.verifiedName);
    scheduleSave();
  });

  // --- Call Handler: Auto-reject incoming WhatsApp calls & send reply ---
  const handledCalls = new Set();
  sock.ev.on('call', async (calls) => {
    if (!callReplyEnabled) return;
    for (const call of calls) {
      console.log('📞 Call event:', JSON.stringify(call));
      if (call.status === 'offer' && !handledCalls.has(call.id)) {
        handledCalls.add(call.id);
        setTimeout(() => handledCalls.delete(call.id), 60000);
        const callerJid = call.from || call.chatId;
        try {
          await sock.rejectCall(call.id, callerJid);
          console.log('✅ Rejected call:', call.id, 'from', callerJid);
        } catch (e) {
          console.error('❌ rejectCall error:', e.message);
        }
        try {
          if (callReplyEnabled && callerJid) {
            const sent = await sock.sendMessage(callerJid, {
              text: "🤖 *Simplibot:* I'm currently away or busy. Please leave a text message or a voice note here, and I'll review it when I'm back!"
            });
            if (sent?.key?.id) sentIds.add(sent.key.id);
          }
        } catch (e) {
          console.error('❌ Call auto-reply send error:', e.message);
        }
      }
    }
  });

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('\nScan this QR code from WhatsApp -> Linked Devices:\n');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) {
        console.log('Reconnecting WhatsApp... code:', code);
        setTimeout(start, 3000);
      } else {
        console.log('Logged out. Delete ~/simplibot/auth and restart to re-link.');
      }
    } else if (connection === 'open') {
      if (!sock._botPrefixed) {
        const origSend = sock.sendMessage.bind(sock);
        sock.sendMessage = (to, content, opts) => {
          if (content && typeof content === "object") {
            content = { ...content };
            if (typeof content.text === "string" && !content.text.startsWith("🤖")) {
              content.text = "🤖 " + content.text;
            } else if (typeof content.caption === "string" && !content.caption.startsWith("🤖")) {
              content.caption = "🤖 " + content.caption;
            } else if ((content.image || content.document || content.video || content.audio) && !content.caption && !content.text) {
              content.caption = "🤖";
            }
          }
          return origSend(to, content, opts);
        };
        sock._botPrefixed = true;
      }
      loadWorkflows(sock);
      console.log(`Simplibot connected (Gemma 4 E2B + Vision + Voice + Tavily + WA Search + Docs + Auto-Reply + Maps | ${store.messages.length} msgs indexed)`);
      if (!global.batteryInterval) {
        const testFlag = '/data/data/com.termux/files/home/wa-claude/.test_bat';
        const runBatteryCheck = async () => {
          const bat = getBatteryInfo();
          if (!bat) return;
          const isTest = require('fs').existsSync(testFlag);
          if (isTest) { try { require('fs').unlinkSync(testFlag); } catch {} }
          const unplugged = bat.plugged === 'UNPLUGGED';
          if ((isTest || (unplugged && bat.percentage < 20)) && !lowBatteryAlertSent) {
            const activeSock = global._activeWaSock || sock;
            if (!activeSock) return;
            try {
              const selfJid = '207975369203957@lid';
              const sent = await activeSock.sendMessage(selfJid, {
                text: `🔋 *Low Battery Alert (${bat.percentage}%):* Phone is unplugged and below 20%. Please plug in the charger.`
              });
              if (sent?.key?.id) sentIds.add(sent.key.id);
              lowBatteryAlertSent = true;
              console.log(`[Battery] Sent WhatsApp alert at ${bat.percentage}%`);
            } catch (e) {
              console.error('[Battery] Send failed (will retry next cycle):', e?.message || e);
            }
          } else if (!unplugged || bat.percentage >= 25) {
            lowBatteryAlertSent = false;
          }
        };
        setTimeout(runBatteryCheck, 15000);
        global.batteryInterval = setInterval(runBatteryCheck, 5 * 60 * 1000);
      }
    }
  });

  
  

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    for (const msg of messages) {
      if (!sentIds.has(msg.key.id)) recordMessage(msg);
    }

    if (type !== 'notify') return;
    for (const msg of messages) {
      if (!msg.message || sentIds.has(msg.key.id)) continue;

      const jid = msg.key.remoteJid || '';
      const myLid = sock.user?.lid ? sock.user.lid.split(':')[0].split('@')[0] : '';
      const isSelfChat =
        jid.startsWith(ALLOWED_NUMBER + '@') ||
        (myLid && jid.startsWith(myLid + '@')) ||
        jid === '207975369203957@lid';

      let text = extractText(msg);
      const hasMedia = !!(msg.message.imageMessage || msg.message.audioMessage || msg.message.documentMessage || msg.message.documentWithCaptionMessage);
      if (!text && !hasMedia) continue;

      // --- Auto-reply for incoming 1-on-1 DMs ---
      if (!isSelfChat) {
        const senderDigits = (msg.key.remoteJidAlt || jid).split('@')[0].replace(/\D/g, '');
        const isExcluded = excludedNumbers.some((num) => {
          const clean = num.replace(/\D/g, '');
          return clean && (senderDigits === clean || senderDigits.endsWith(clean) || clean.endsWith(senderDigits));
        });
        if (isExcluded || autoReplyMode === 'off' || msg.key.fromMe || jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@newsletter') || !text) {
          continue;
        }
        const now = Date.now();
        const cooldown = autoReplyMode === 'away' ? 300000 : 15000;
        if (now - (lastAutoReply.get(jid) || 0) < cooldown) continue;
        lastAutoReply.set(jid, now);

        console.log('⏳ Waiting 15s before auto-reply to:', jid);
        await new Promise(r => setTimeout(r, 15000));
        if (autoReplyMode === 'off') continue;
        if (autoReplyMode === 'away') {
          const sent = await sock.sendMessage(jid, { text: awayMessage });
          if (sent?.key?.id) sentIds.add(sent.key.id);
          console.log('Auto-replied (away) to:', jid);
        } else if (autoReplyMode === 'ai' && !isProcessing) {
          isProcessing = true;
        await sock.sendPresenceUpdate("composing", jid).catch(() => {});
          try {
            await sock.sendPresenceUpdate('composing', jid);
            const res = await callLLM({
                model: MODEL,
                think: false,
                options: { temperature: 0.3, num_ctx: 1024, use_mmap: true, use_mlock: false },
                messages: [
                  { role: 'system', content: 'You are Simplibot replying on WhatsApp on behalf of Chandan while he is busy. Keep it brief, polite, and natural in 1-2 sentences.' },
                  { role: 'user', content: text }
                ],
                stream: false
              }, typeof forceLocal !== "undefined" ? forceLocal : false);
            const data = await res.json();
            const reply = (data.message?.content || '').trim() || awayMessage;
            const sent = await sock.sendMessage(jid, { text: reply });
            if (sent?.key?.id) sentIds.add(sent.key.id);
            console.log('Auto-replied (AI) to:', jid);
          } catch (e) {
            console.error('Auto-reply AI error:', e.message);
          } finally {
            await sock.sendPresenceUpdate('paused', jid);
            isProcessing = false;
          }
        }
        continue;
      }

      // --- Self-Chat: Interactive Numbered Menu (hi) ---
      const menuSections = [
        {
          heading: '⚡ *Workflows & Automation*',
          items: [
            { num: '1', cmd: '/workflows', label: 'List all scheduled & manual workflows' },
            { num: '2', cmd: '/run morning', label: 'Run morning briefing now' },
            { num: '3', cmd: '/run backup', label: 'Run backup now' },
            { num: '4', cmd: '/run <name>', label: 'Run any custom workflow' },
            { num: '5', cmd: '/addwf <desc>', label: 'Create workflow in plain English' },
            { num: '6', cmd: '/pause <name>', label: 'Pause a scheduled workflow' },
            { num: '7', cmd: '/resume <name>', label: 'Resume a paused workflow' },
            { num: '8', cmd: '/delworkflow <name>', label: 'Delete a workflow' },
            { num: '9', cmd: '/reload', label: 'Reload workflows.json' }
          ]
        },
        {
          heading: '🌐 *Translation & Voice*',
          items: [
            { num: '10', cmd: '/tr <lang> <text>', label: 'Offline text translation' },
            { num: '11', cmd: '/translate <lang|off>', label: 'Offline voice note translation mode' }
          ]
        },
        {
          heading: '📁 *Document & File Management*',
          items: [
            { num: '12', cmd: '/folder [name|root]', label: 'Show, create, switch or reset upload folder' },
            { num: '13', cmd: '/docs', label: 'List all uploaded documents' },
            { num: '14', cmd: '/doc <question>', label: 'Ask AI across uploaded docs (@folder supported)' },
            { num: '15', cmd: '/deldoc <name>', label: 'Delete a stored document' },
            { num: '16', cmd: '/delfolder <name>', label: 'Delete an entire document folder' }
          ]
        },
        {
          heading: '🔍 *Search & Chat Memory*',
          items: [
            { num: '17', cmd: '/wa <query>', label: 'Search indexed WhatsApp chat history (/search)' },
            { num: '18', cmd: '/history', label: 'Show recent persistent chat memory' },
            { num: '19', cmd: '/clear', label: 'Reset current conversation memory (/reset)' }
          ]
        },
        {
          heading: '📍 *Maps, TV & Auto-Reply Controls*',
          items: [
            { num: '20', cmd: '/loc', label: 'Get current device GPS location' },
            { num: '21', cmd: '/map <place>', label: 'Get Google Maps pin link' },
            { num: '22', cmd: '/route <from> to <to>', label: 'Get Google Maps directions link' },
            { num: '23', cmd: '/tv', label: 'Android TV remote (/vol, /mute, /unmute, /home)' },
            { num: '24', cmd: '/callreply <on|off>', label: 'Toggle incoming call auto-reject & reply' },
            { num: '25', cmd: '/autoreply <away|ai|off>', label: 'Toggle DM away or AI auto-reply' },
            { num: '26', cmd: '/exclude <number>', label: 'Exclude contact (/unexclude, /excluded)' }
          ]
        },
        {
          heading: '🖥️ *System, AI & Help*',
          items: [
            { num: '27', cmd: '/ai <auto|cloud|local>', label: 'Switch AI mode or check active brain' },
            { num: '28', cmd: '/model [name|auto]', label: 'View or switch active cloud LLM model' },
            { num: '29', cmd: '/local <prompt>', label: 'Force pure offline Gemma 4 chat (no web)' },
            { num: '30', cmd: '/web <query>', label: 'Deep live web search via Tavily' },
            { num: '31', cmd: '/status', label: 'Phone battery, RAM, uptime & stats' },
            { num: '32', cmd: '/notify <on|off|test>', label: 'Push notifications to OnePlus N6x (ntfy)' },
            { num: '33', cmd: '/cmd', label: 'Show full command list (hi / /help)' }
          ]
        }
      ];

      const quickMenu = {};
      for (const sec of menuSections) {
        for (const item of sec.items) quickMenu[item.num] = item;
      }

      const buildMenuText = (header = '👋 *Simplibot Menu*') => {
        const body = menuSections.map((sec) => {
          const rows = sec.items
            .map((i) => `  *${i.num}.* ${i.cmd} — ${i.label}`)
            .join('\n');
          return `${sec.heading}\n${rows}`;
        }).join('\n\n');
        return `${header}\nReply with a number (1-${Object.keys(quickMenu).length}):\n\n${body}`;
      };

      if (/^hi$/i.test(text.trim())) {
        menuActive = true;
        const sent = await sock.sendMessage(jid, { text: buildMenuText('👋 *Simplibot Menu*') });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      if (menuActive && quickMenu[text.trim()]) {
        menuActive = false;
        text = quickMenu[text.trim()].cmd;
      } else if (menuActive) {
        menuActive = false;
      }

      // --- Self-Chat: Voice Note Transcription ---
      if (msg.message.audioMessage) {
        if (isProcessing) {
          const busyMsg = await sock.sendMessage(jid, { text: 'Still processing previous message, please wait...' });
          if (busyMsg?.key?.id) sentIds.add(busyMsg.key.id);
          continue;
        }
        isProcessing = true;
        await sock.sendPresenceUpdate("composing", jid).catch(() => {});
        console.log('Incoming voice note...');
        try {
          await sock.sendPresenceUpdate('composing', jid);
          const buf = await downloadMediaMessage(msg, 'buffer', {});
          const transcript = transcribeVoice(buf);
          console.log('Transcribed:', transcript);
          if (!transcript) {
            const sent = await sock.sendMessage(jid, { text: '(Could not hear any speech in that voice note.)' });
            if (sent?.key?.id) sentIds.add(sent.key.id);
          } else if (translateTarget) {
            const res = await callLLM({
                model: MODEL,
                think: false,
                options: { temperature: 0.1, num_ctx: 2048, use_mmap: true, use_mlock: false },
                messages: [
                  { role: 'system', content: `You are a precise offline translator. Translate the user's text into ${translateTarget}. Output ONLY the translation, with no extra notes or explanations.` },
                  { role: 'user', content: transcript }
                ],
                stream: false
              }, typeof forceLocal !== "undefined" ? forceLocal : false);
            const data = await res.json();
            const translated = (data.message?.content || '').trim();
            const sent = await sock.sendMessage(jid, { text: `🎤 *Heard:* ${transcript}\n🌐 *${translateTarget}:* ${translated}` });
            if (sent?.key?.id) sentIds.add(sent.key.id);
          } else {
            const reply = await askOllama(transcript);
            const sent = await sock.sendMessage(jid, { text: `🎤 *Heard:* ${transcript}\n\n${reply}` });
            if (sent?.key?.id) sentIds.add(sent.key.id);
          }
        } catch (e) {
          console.error('Voice note error:', e.message);
          const errMsg = await sock.sendMessage(jid, { text: 'Voice error: ' + e.message });
          if (errMsg?.key?.id) sentIds.add(errMsg.key.id);
        } finally {
          await sock.sendPresenceUpdate('paused', jid);
          isProcessing = false;
        }
        continue;
      }

      // --- Self-Chat: Image Vision ---
      if (msg.message.imageMessage) {
        if (isProcessing) {
          const busyMsg = await sock.sendMessage(jid, { text: 'Still processing previous message, please wait...' });
          if (busyMsg?.key?.id) sentIds.add(busyMsg.key.id);
          continue;
        }
        isProcessing = true;
        await sock.sendPresenceUpdate("composing", jid).catch(() => {});
        console.log('Incoming image. Caption:', text || '(none)');
        try {
          await sock.sendPresenceUpdate('composing', jid);
          const buf = await downloadMediaMessage(msg, 'buffer', {});
          const base64Img = buf.toString('base64');
          const prompt = text || 'Extract all visible text, numbers, dates, and key details from this image clearly.';
          const res = await callLLM({
              model: MODEL,
              think: false,
              options: { temperature: 0.2, num_ctx: 2048, use_mmap: true, use_mlock: false },
              messages: [{ role: 'user', content: prompt, images: [base64Img] }],
              stream: false
            }, typeof forceLocal !== "undefined" ? forceLocal : false);
          const data = await res.json();
          const reply = (data.message?.content || data.message?.thinking || '').trim() || '(Could not read image)';
          history.push({ role: 'user', content: '[Image] ' + prompt });
          history.push({ role: 'assistant', content: reply });
          saveHistory();
          const sent = await sock.sendMessage(jid, { text: reply });
          if (sent?.key?.id) sentIds.add(sent.key.id);
          console.log('Replied to image.');
        } catch (e) {
          console.error('Image error:', e.message);
          const errMsg = await sock.sendMessage(jid, { text: 'Image error: ' + e.message });
          if (errMsg?.key?.id) sentIds.add(errMsg.key.id);
        } finally {
          await sock.sendPresenceUpdate('paused', jid);
          isProcessing = false;
        }
        continue;
      }

      // --- Self-Chat: Document Upload ---
      const docMsg = msg.message.documentMessage || msg.message.documentWithCaptionMessage?.message?.documentMessage;
      if (docMsg) {
        try {
          const fileName = (docMsg.fileName || 'file_' + Date.now() + '.txt').replace(/[^\w.\-]/g, '_');
          const buf = await downloadMediaMessage(msg, 'buffer', {});
          const saveDir = activeFolder ? path.join(DOCS_DIR, activeFolder) : DOCS_DIR;
          if (!fs.existsSync(saveDir)) fs.mkdirSync(saveDir, { recursive: true });
          fs.writeFileSync(path.join(saveDir, fileName), buf);
          const loc = activeFolder ? `docs/${activeFolder}/${fileName}` : `docs/${fileName}`;
          const sent = await sock.sendMessage(jid, {
            text: `Saved to ${loc}\nAsk questions with: /doc <question>` + (activeFolder ? ` or /doc @${activeFolder} <question>` : '')
          });
          if (sent?.key?.id) sentIds.add(sent.key.id);
        } catch (e) {
          console.error('File upload error:', e.message);
        }
        continue;
      }

      // --- Self-Chat: Clear Chat Memory (/clear) ---
      if (/^\/(clear|reset)$/i.test(text)) {
        history = [];
        lastTopic = '';
        saveHistory();
        const sent = await sock.sendMessage(jid, { text: 'Chat memory cleared. Starting fresh!' });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      // --- Self-Chat: Server Phone Status (/status) ---
      if (/^\/status$/i.test(text)) {
        const sent = await sock.sendMessage(jid, { text: getPhoneStatus() });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      // --- Self-Chat: Workflows (/workflows, /run, /reload) ---
      if (/^\/workflows$/i.test(text)) {
        const list = workflows.length
          ? workflows.map((w) => `• *${w.name}*${w.paused ? ' [PAUSED]' : ''} — ${w.trigger?.type === 'cron' ? 'cron (' + w.trigger.schedule + ')' : 'manual (/run ' + w.name + ')'}`).join('\n')
          : 'No workflows configured in workflows.json.';
        const sent = await sock.sendMessage(jid, { text: '*Configured Workflows*\n' + list + '\n\nUse /run <name> to trigger, or /reload after editing workflows.json.' });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      if (/^\/reload$/i.test(text)) {
        loadWorkflows(sock);
        const sent = await sock.sendMessage(jid, { text: `Reloaded workflows.json (${workflows.length} total, ${cronJobs.length} scheduled).` });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      if (/^\/(pause|resume)\b/i.test(text)) {
        const isPause = /^\/pause\b/i.test(text);
        const name = text.replace(/^\/(pause|resume)\s*/i, '').trim().toLowerCase();
        const wf = workflows.find((w) => w.name.toLowerCase() === name);
        let replyText = '';
        if (!name) {
          replyText = `Usage: /${isPause ? 'pause' : 'resume'} <workflow_name>`;
        } else if (!wf) {
          replyText = `Workflow "${name}" not found. Send /workflows to see available ones.`;
        } else {
          wf.paused = isPause;
          saveWorkflows();
          loadWorkflows(sock);
          replyText = `Workflow *${wf.name}* is now ${isPause ? 'PAUSED ⏸️' : 'RESUMED ▶️'}.`;
        }
        const sent = await sock.sendMessage(jid, { text: replyText });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      if (/^\/(delworkflow|delwf)\b/i.test(text)) {
        const name = text.replace(/^\/(delworkflow|delwf)\s*/i, '').trim().toLowerCase();
        const idx = workflows.findIndex((w) => w.name.toLowerCase() === name);
        let replyText = '';
        if (!name) {
          replyText = 'Usage: /delworkflow <workflow_name>';
        } else if (idx === -1) {
          replyText = `Workflow "${name}" not found. Send /workflows to see available ones.`;
        } else {
          const removed = workflows.splice(idx, 1)[0];
          saveWorkflows();
          loadWorkflows(sock);
          replyText = `Deleted workflow: *${removed.name}* 🗑️`;
        }
        const sent = await sock.sendMessage(jid, { text: replyText });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      if (/^\/(addworkflow|addwf)\b/i.test(text)) {
        const desc = text.replace(/^\/(addworkflow|addwf)\s*/i, '').trim();
        if (!desc) {
          const sent = await sock.sendMessage(jid, { text: 'Usage: /addwf <plain English description>\nExample: /addwf Every day at 9pm check Bengaluru weather and send me a short summary' });
          if (sent?.key?.id) sentIds.add(sent.key.id);
          continue;
        }
        if (isProcessing) {
          const busyMsg = await sock.sendMessage(jid, { text: 'Still processing previous message, please wait...' });
          if (busyMsg?.key?.id) sentIds.add(busyMsg.key.id);
          continue;
        }
        isProcessing = true;
        await sock.sendPresenceUpdate("composing", jid).catch(() => {});
        try {
          await sock.sendPresenceUpdate('composing', jid);
          const schemaPrompt = `Convert this request into a single JSON workflow object. Return ONLY valid JSON matching this schema:
{
  "name": "short_lowercase_name",
  "trigger": { "type": "cron", "schedule": "0 21 * * *" } OR { "type": "command" },
  "steps": [
    { "type": "web", "query": "search query" },
    { "type": "ai", "prompt": "instruction using {{prev}}" },
    { "type": "shell", "command": "termux command" },
    { "type": "wa", "to": "self", "text": "message using {{prev}}" }
  ]
}
Rules:
- Use "cron" trigger if a time/schedule is mentioned (5-field cron: min hour dom mon dow). Otherwise use "command".
- Always end with a "wa" step to "self" unless told otherwise.
- Output of each step is passed to the next as {{prev}}.

User request: ${desc}`;

          const res = await callLLM({
              model: MODEL,
              think: false,
              format: 'json',
              options: { temperature: 0.1, num_ctx: 2048, use_mmap: true, use_mlock: false },
              messages: [{ role: 'user', content: schemaPrompt }],
              stream: false
            }, typeof forceLocal !== "undefined" ? forceLocal : false);
          const data = await res.json();
          const raw = (data.message?.content || '').trim();
          const wf = JSON.parse(raw);

          if (!wf.name || !Array.isArray(wf.steps) || wf.steps.length === 0) {
            throw new Error('Missing workflow name or steps.');
          }
          wf.name = String(wf.name).toLowerCase().replace(/[^a-z0-9_-]/g, '_');
          if (wf.trigger?.type === 'cron' && !cron.validate(wf.trigger.schedule)) {
            throw new Error('Invalid cron schedule generated: ' + wf.trigger.schedule);
          }

          // Strip AI step and bind {{prev}} ONLY when /addwf explicitly asks for a Google Map route
          if (/google\s*maps?\s*route|map\s*route/i.test(text || "") && Array.isArray(wf.steps)) {
            wf.steps = wf.steps.filter(s => s.type !== "ai");
            const waStep = wf.steps.find(s => s.type === "wa");
            if (waStep) { waStep.text = "{{prev}}"; waStep.message = "{{prev}}"; }
          }

          const existingIdx = workflows.findIndex((w) => w.name === wf.name);
          if (existingIdx >= 0) workflows[existingIdx] = wf;
          else workflows.push(wf);

          saveWorkflows();
          loadWorkflows(sock);

          const trigText = wf.trigger?.type === 'cron' ? `cron (${wf.trigger.schedule})` : `manual (/run ${wf.name})`;
          const stepList = wf.steps.map((s, i) => `${i + 1}. ${s.type}`).join(' → ');
          const sent = await sock.sendMessage(jid, {
            text: `✅ Created workflow: *${wf.name}*\n• Trigger: ${trigText}\n• Pipeline: ${stepList}\n\nTest it now with: /run ${wf.name}`
          });
          if (sent?.key?.id) sentIds.add(sent.key.id);
        } catch (e) {
          console.error('Add workflow error:', e.message);
          const sent = await sock.sendMessage(jid, { text: 'Could not create workflow: ' + e.message + '\nTry phrasing the time and steps a bit more clearly.' });
          if (sent?.key?.id) sentIds.add(sent.key.id);
        } finally {
          await sock.sendPresenceUpdate('paused', jid);
          isProcessing = false;
        }
        continue;
      }

      if (/^\/run\b/i.test(text)) {
        const name = text.replace(/^\/run\s*/i, '').trim().toLowerCase();
        const wf = workflows.find((w) => w.name.toLowerCase() === name);
        if (!wf) {
          const sent = await sock.sendMessage(jid, { text: `Workflow "${name}" not found. Send /workflows to see available ones.` });
          if (sent?.key?.id) sentIds.add(sent.key.id);
        } else {
          const ack = await sock.sendMessage(jid, { text: `Running workflow: *${wf.name}*...` });
          if (ack?.key?.id) sentIds.add(ack.key.id);
          global._selfChatJid = jid;
          await runWorkflow(wf, sock, jid);
        }
        continue;
      }

      // --- Self-Chat: Offline Voice Translation (/translate) ---
      if (/^\/translate\b/i.test(text)) {
        const arg = text.replace(/^\/translate\s*/i, '').trim();
        let replyText = '';
        if (!arg) {
          replyText = translateTarget
            ? `🌐 Voice translation is ON (target: *${translateTarget}*).\nSend /translate off to disable.`
            : 'Usage: /translate <language> (e.g. /translate Kannada)\nSend /translate off to return to normal voice chat.';
        } else if (/^(off|stop|disable)$/i.test(arg)) {
          translateTarget = '';
          replyText = '🌐 Voice translation turned *OFF*. Voice notes will now chat normally with Gemma 4.';
        } else {
          translateTarget = arg.charAt(0).toUpperCase() + arg.slice(1);
          replyText = `🌐 Voice translation *ON* → *${translateTarget}*.\nSend any voice note in any language to translate it offline.`;
        }
        const sent = await sock.sendMessage(jid, { text: replyText });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      // --- Self-Chat: One-Off Text Translation (/tr <lang> <text>) ---
      if (/^\/tr\b/i.test(text)) {
        const match = text.match(/^\/tr\s+(\S+)\s+([\s\S]+)$/i);
        if (!match) {
          const sent = await sock.sendMessage(jid, { text: 'Usage: /tr <language> <text>\nExample: /tr Kannada Where is the nearest metro station?' });
          if (sent?.key?.id) sentIds.add(sent.key.id);
          continue;
        }
        const targetLang = match[1].charAt(0).toUpperCase() + match[1].slice(1);
        const phrase = match[2].trim();
        if (isProcessing) {
          const busyMsg = await sock.sendMessage(jid, { text: 'Still processing previous message, please wait...' });
          if (busyMsg?.key?.id) sentIds.add(busyMsg.key.id);
          continue;
        }
        isProcessing = true;
        await sock.sendPresenceUpdate("composing", jid).catch(() => {});
        try {
          await sock.sendPresenceUpdate('composing', jid);
          const res = await callLLM({
              model: MODEL,
              think: false,
              options: { temperature: 0.1, num_ctx: 2048, use_mmap: true, use_mlock: false },
              messages: [
                { role: 'system', content: `You are an expert multilingual translator specializing in Indian languages. The user may input text in native script (Devanagari, Kannada, etc.), English, or Romanized/transliterated form (Hinglish or Kanglish like 'kaise ho' or 'nimage hegide'). Accurately understand the intended meaning and translate it strictly into ${targetLang}. Output ONLY the final translation with zero commentary or labels.` },
                { role: 'user', content: phrase }
              ],
              stream: false
            }, typeof forceLocal !== "undefined" ? forceLocal : false);
          const data = await res.json();
          const translated = (data.message?.content || '').trim();
          const sent = await sock.sendMessage(jid, { text: `🌐 *${targetLang}:* ${translated}` });
          if (sent?.key?.id) sentIds.add(sent.key.id);
        } catch (e) {
          const sent = await sock.sendMessage(jid, { text: 'Translation error: ' + e.message });
          if (sent?.key?.id) sentIds.add(sent.key.id);
        } finally {
          await sock.sendPresenceUpdate('paused', jid);
          isProcessing = false;
        }
        continue;
      }

      if (text.trim() === "/loc") {
        require("child_process").exec("termux-location -p network", (err, out) => {
          if (err) return sock.sendMessage(msg.key.remoteJid, { text: "⚠️ Enable Location & install Termux:API app." });
          try {
            const d = JSON.parse(out);
            sock.sendMessage(msg.key.remoteJid, { text: `📍 *Current Location:*\nhttps://maps.google.com/?q=${d.latitude},${d.longitude}` });
          } catch { sock.sendMessage(msg.key.remoteJid, { text: "⚠️ Could not parse GPS coordinates." }); }
        });
        return;
      }
      if (text.toLowerCase().startsWith("/map ")) {
        const q = encodeURIComponent(text.slice(5).trim());
        await sock.sendMessage(msg.key.remoteJid, { text: `🗺️ *Google Maps:*\nhttps://www.google.com/maps/search/?api=1&query=${q}` });
        return;
      }
      if (text.toLowerCase().startsWith("/route ")) {
        const parts = text.slice(7).split(/\s+to\s+/i);
        if (parts.length === 2) {
          const orig = encodeURIComponent(parts[0].trim()), dest = encodeURIComponent(parts[1].trim());
          await sock.sendMessage(msg.key.remoteJid, { text: `🚗 *Directions:*\nhttps://www.google.com/maps/dir/?api=1&origin=${orig}&destination=${dest}` });
        } else {
          await sock.sendMessage(msg.key.remoteJid, { text: "Usage: /route <origin> to <destination>" });
        }
        return;
      }
      // --- Self-Chat: OnePlus Push Notification Toggle (/notify) ---
      if (/^\/notify\b/i.test(text)) {
        const arg = text.replace(/^\/notify\s*/i, '').trim();
        let replyText = '';
        if (!arg) {
          replyText = '🔔 Mobile push notifications (ntfy topic: *' + NTFY_TOPIC + '*) are currently *' + (notifyEnabled ? 'ON ✅' : 'OFF ❌') + '*.\nUse /notify on, /notify off, or /notify test.';
        } else if (/^(on|enable|true)$/i.test(arg)) {
          notifyEnabled = true;
          replyText = '🔔 Mobile push notifications turned *ON* (topic: *' + NTFY_TOPIC + '*).';
        } else if (/^(off|disable|false)$/i.test(arg)) {
          notifyEnabled = false;
          replyText = '🔕 Mobile push notifications turned *OFF*.';
        } else if (/^test$/i.test(arg)) {
          const prev = notifyEnabled;
          notifyEnabled = true;
          await pushNtfy('Simplibot Test', 'Push notifications to your OnePlus N6x are working!', 'high', 'white_check_mark');
          notifyEnabled = prev;
          replyText = '🔔 Sent test notification to topic *' + NTFY_TOPIC + '*!';
        } else {
          await pushNtfy('Simplibot Alert', arg, 'high', 'bell');
          replyText = '🔔 Pushed alert to *' + NTFY_TOPIC + '*: "' + arg + '"';
        }
        const sent = await sock.sendMessage(jid, { text: replyText });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      // --- Self-Chat: Call Auto-Reply Toggle (/callreply) ---
      if (/^\/callreply\b/i.test(text)) {
        const arg = text.replace(/^\/callreply\s*/i, '').trim();
        let replyText = '';
        if (!arg) {
          replyText = `📞 Call auto-reply is currently *${callReplyEnabled ? 'ON ✅' : 'OFF ❌'}*.\nUse /callreply on or /callreply off to toggle.`;
        } else if (/^(on|enable|true)$/i.test(arg)) {
          callReplyEnabled = true;
          replyText = '📞 Call auto-reply turned *ON*. Incoming calls will be automatically rejected with a "leave a voice note" message.';
        } else if (/^(off|disable|false)$/i.test(arg)) {
          callReplyEnabled = false;
          replyText = '📞 Call auto-reply turned *OFF*. Incoming calls will ring normally.';
        } else {
          replyText = 'Usage: /callreply on or /callreply off';
        }
        const sent = await sock.sendMessage(jid, { text: replyText });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }      // --- Self-Chat: Smart TV Control via ADB (/tv, /vol, /mute, /home) ---
      if (/^\/(tv|vol|mute|unmute|home)\b/i.test(text)) {
        const { exec } = require("child_process");
        const parts = text.trim().split(/\s+/);
        const cmd = parts[0].toLowerCase();
        const arg = parts.slice(1).join(" ").toLowerCase();
        let pyCmd = "", count = 1, replyText = "";

        if (cmd === "/tv") {
          if (/^(on|wake)$/.test(arg)) { pyCmd = "POWER"; replyText = "📺 Waking up TV..."; }
          else if (/^(off|sleep)$/.test(arg)) { pyCmd = "KEYCODE_POWER"; replyText = "📺 Putting TV to sleep..."; }
          else { replyText = "Usage: /tv on or /tv off"; }
        } else if (cmd === "/vol") {
          const numMatch = arg.match(/\d+/);
          const num = numMatch ? parseInt(numMatch[0], 10) : null;
          if (/\b(up|\+)\b/.test(arg)) {
            pyCmd = "KEYCODE_VOLUME_UP";
            count = num ? Math.max(1, Math.min(15, num > 15 ? Math.round((num / 100) * 15) : num)) : 2;
            replyText = `🔊 TV Volume UP (+${count} steps)`;
          } else if (/\b(down|-)\b/.test(arg)) {
            pyCmd = "KEYCODE_VOLUME_DOWN";
            count = num ? Math.max(1, Math.min(15, num > 15 ? Math.round((num / 100) * 15) : num)) : 2;
            replyText = `🔉 TV Volume DOWN (-${count} steps)`;
          } else if (num !== null && num >= 0 && num <= 100) {
            pyCmd = "KEYCODE_VOLUME_UP";
            count = Math.max(1, Math.round((num / 100) * 15));
            replyText = `🔊 Boosting TV volume by ${count} steps (~${num}%)`;
          } else {
            replyText = "Usage: /vol up [steps] | /vol down [steps] | /vol <0-100>";
          }
        } else if (cmd === "/mute" || cmd === "/unmute") {
          pyCmd = "KEYCODE_MUTE";
          replyText = "🔇 Toggling TV mute";
        } else if (cmd === "/home") {
          pyCmd = "KEYCODE_HOME";
          replyText = "🏠 Opening TV Home screen";
        }

        if (pyCmd) {
          exec(`PATH=/data/data/com.termux/files/usr/bin:$PATH /data/data/com.termux/files/usr/bin/python3 ${process.env.HOME}/tv_cmd.py ${pyCmd} ${count}`, (err, _out, stderr) => {
            if (err) console.error("TV Remote error:", stderr || err.message);
          });
        }
        const sent = await sock.sendMessage(jid, { text: replyText || "Usage: /tv on|off | /vol up|down | /mute | /home" });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      
      // --- Self-Chat: AI Brain Mode (/ai) ---
      if (/^\/ai(?:\s+(auto|cloud|local))?$/i.test(text)) {
        const m = text.match(/^\/ai(?:\s+(auto|cloud|local))?$/i);
        if (m && m[1]) aiMode = m[1].toLowerCase();
        const chainNames = getCloudChain().map(c => c.name).join(" -> ");
        const activeBrain = (aiMode !== "local" && chainNames)
          ? `${chainNames} -> Local Ollama (${MODEL})`
          : `Local Offline Ollama (${MODEL})`;
        const sent = await sock.sendMessage(jid, {
          text: `🧠 *AI Mode:* ${aiMode.toUpperCase()}\n*Active Brain:* ${activeBrain}\n*Last Reply By:* ${lastUsedBrain}\n\nSwitch anytime: /ai cloud, /ai local, or /ai auto`
        });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      
      // --- Self-Chat: Switch Cloud Model (/model) ---
      if (/^\/model(?:\s+(.+))?$/i.test(text)) {
        const m = text.match(/^\/model(?:\s+(.+))?$/i);
        const arg = m && m[1] ? m[1].trim() : "";
        if (arg) customModelOverride = arg === "auto" ? "" : arg;
        const activeModels = customModelOverride || Object.values(cachedModels).join(", ") || "auto (Groq -> OpenRouter)";
        const sent = await sock.sendMessage(jid, {
          text: `🤖 *Cloud Model:* ${activeModels}\n*Local Fallback:* ${MODEL}\n\nSwitch anytime: /model qwen/qwen3.8-27b, /model openai/gpt-oss-120b, or /model auto`
        });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      // --- Self-Chat: Menu (cmd) ---
      if (/^\/?(cmd|commands|help)$/i.test(text.trim())) {
        menuActive = true;
        const sent = await sock.sendMessage(jid, { text: buildMenuText('📋 *Simplibot Commands*') });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      // --- Self-Chat: Folders (/folder) ---
      if (/^\/folder\b/i.test(text)) {
        const arg = text.replace(/^\/folder\s*/i, '').trim().replace(/[^\w\-]/g, '');
        let replyText = '';
        if (!arg) {
          const folders = fs.readdirSync(DOCS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
          replyText = `Active upload folder: ${activeFolder || 'root (docs/)'}\nFolders: ${folders.length ? folders.join(', ') : '(none)'}\n\nUse /folder <name> to create/switch, or /folder root to reset.`;
        } else if (/^root$/i.test(arg)) {
          activeFolder = '';
          saveState();
          replyText = 'Switched upload folder back to root (docs/).';
        } else {
          const dirPath = path.join(DOCS_DIR, arg);
          if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
          activeFolder = arg;
          saveState();
          replyText = `Active folder set to: docs/${activeFolder}/\nAny file you send now will be saved here.`;
        }
        const sent = await sock.sendMessage(jid, { text: replyText });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      // --- Self-Chat: Delete File (/deldoc) ---
      if (/^\/deldoc\b/i.test(text)) {
        const arg = text.replace(/^\/deldoc\s*/i, "").trim();
        let replyText = "";
        if (!arg) {
          replyText = "Usage: /deldoc <file> or /deldoc <folder/file>\nRun /docs to see exact paths.";
        } else {
          const base = path.resolve(DOCS_DIR);
          let target = path.resolve(DOCS_DIR, arg);
          if (!fs.existsSync(target) && activeFolder) {
            target = path.resolve(DOCS_DIR, activeFolder, arg);
          }
          if (!target.startsWith(base + path.sep) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
            replyText = `File not found: ${arg}\nRun /docs to check exact file names.`;
          } else {
            fs.unlinkSync(target);
            replyText = `Deleted file: ${path.relative(base, target)}`;
          }
        }
        const sent = await sock.sendMessage(jid, { text: replyText });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      // --- Self-Chat: Delete Folder (/delfolder) ---
      if (/^\/delfolder\b/i.test(text)) {
        const arg = text.replace(/^\/delfolder\s*/i, "").trim().replace(/[^\w\-]/g, "");
        let replyText = "";
        if (!arg) {
          replyText = "Usage: /delfolder <folder_name>";
        } else {
          const target = path.join(DOCS_DIR, arg);
          if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
            replyText = `Folder not found: ${arg}`;
          } else {
            fs.rmSync(target, { recursive: true, force: true });
            if (activeFolder === arg) {
              activeFolder = "";
              saveState();
            }
            replyText = `Deleted folder: docs/${arg}/ (and all files inside).`;
          }
        }
        const sent = await sock.sendMessage(jid, { text: replyText });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      // --- Self-Chat: List Files (/docs) ---
      if (/^\/docs$/i.test(text)) {
        const files = getAllDocFiles(DOCS_DIR).map((f) => f.rel);
        const list = files.length
          ? `Active folder: ${activeFolder || 'root'}\n\nUploaded files:\n- ` + files.join('\n- ')
          : 'No files in ~/simplibot/docs yet. Send any file here to upload.';
        const sent = await sock.sendMessage(jid, { text: list });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      // --- Self-Chat: Exclude Numbers ---
      if (/^\/(exclude|unexclude|include|excluded)\b/i.test(text)) {
        const parts = text.trim().split(/\s+/);
        const cmd = parts[0].toLowerCase();
        const rawNum = parts.slice(1).join('').replace(/\D/g, '');
        let replyText = '';

        if (cmd === '/excluded' || (cmd === '/exclude' && !rawNum)) {
          replyText = excludedNumbers.length
            ? 'Excluded numbers (no auto-reply):\n- ' + excludedNumbers.join('\n- ')
            : 'No numbers excluded yet.\nUse /exclude <mobile_no> to add one.';
        } else if (cmd === '/exclude') {
          if (rawNum.length < 10) {
            replyText = 'Please enter a valid mobile number (at least 10 digits). Example: /exclude 9876543210';
          } else if (!excludedNumbers.includes(rawNum)) {
            excludedNumbers.push(rawNum);
            saveState();
            replyText = `Added ${rawNum} to auto-reply exclusion list.`;
          } else {
            replyText = `${rawNum} is already excluded.`;
          }
        } else {
          const before = excludedNumbers.length;
          excludedNumbers = excludedNumbers.filter((n) => !(n === rawNum || n.endsWith(rawNum) || rawNum.endsWith(n)));
          if (excludedNumbers.length < before) {
            saveState();
            replyText = `Removed ${rawNum} from exclusion list.`;
          } else {
            replyText = `${rawNum} was not in the exclusion list.`;
          }
        }
        const sent = await sock.sendMessage(jid, { text: replyText });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      // --- Self-Chat: Auto-Reply Controls ---
      if (/^\/autoreply\b/i.test(text)) {
        const arg = text.replace(/^\/autoreply\s*/i, '').trim();
        let statusMsg = '';
        if (/^off$/i.test(arg)) {
          autoReplyMode = 'off';
          statusMsg = 'Auto-reply turned OFF.';
        } else if (/^ai$/i.test(arg)) {
          autoReplyMode = 'ai';
          statusMsg = 'AI auto-reply turned ON for incoming DMs (groups ignored).';
        } else if (/^away\b/i.test(arg)) {
          const custom = arg.replace(/^away\s*/i, '').trim();
          if (custom) awayMessage = custom;
          autoReplyMode = 'away';
          statusMsg = 'Away auto-reply turned ON:\n' + awayMessage;
        } else {
          statusMsg = 'Auto-reply status: ' + autoReplyMode.toUpperCase() + '\nDefault: ' + awayMessage + '\n\nCommands:\n/autoreply away\n/autoreply away <custom msg>\n/autoreply ai\n/autoreply off';
        }
        saveState();
        const sent = await sock.sendMessage(jid, { text: statusMsg });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        continue;
      }

      // --- Self-Chat: General AI / Web / WA / Doc Chat ---
      if (isProcessing) {
        const busyMsg = await sock.sendMessage(jid, { text: 'Still processing previous message, please wait...' });
        if (busyMsg?.key?.id) sentIds.add(busyMsg.key.id);
        continue;
      }

      isProcessing = true;
        await sock.sendPresenceUpdate("composing", jid).catch(() => {});
      console.log('Incoming:', text);
      try {
        await sock.sendPresenceUpdate('composing', jid);
        const reply = await askOllama(text);
        const sent = await sock.sendMessage(jid, { text: reply });
        if (sent?.key?.id) sentIds.add(sent.key.id);
        console.log('Replied.');
      } finally {
        await sock.sendPresenceUpdate('paused', jid);
        isProcessing = false;
      }
    }
  });
}

start();


// --- SIMPLIBOT_WEB_API: Local HTTP Bridge for Google Apps Script UI ---
const http = require('http');

async function callNativeGemini(apiKey, model, messages, maxTokens = 1024) {
  const cleanModel = (model || "gemini-2.5-flash").replace(/^models\//, "");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const systemMsg = messages.find(m => m.role === "system");
  const contents = messages
    .filter(m => m.role !== "system")
    .map(m => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: String(m.content || "") }]
    }));
  const body = {
    contents,
    generationConfig: { maxOutputTokens: maxTokens }
  };
  if (systemMsg) {
    body.systemInstruction = { parts: [{ text: String(systemMsg.content || "") }] };
  }
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `HTTP ${res.status}`);
  const text = data.candidates?.[0]?.content?.parts?.map(p => p.text).join("") || "";
  if (!text) throw new Error("Empty native Gemini response");
  return { text, model: cleanModel, usage: data.usageMetadata || {} };
}

const WEB_API_PORT = 3000;
const WEB_API_KEY = process.env.SIMPLIBOT_API_KEY || process.env.SIMPLIBOT_WEB_KEY || "simplibot-chandu-2026";

async function quickWebContext(query) {
  try {
    const r = await fetch('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query), {
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36' }
    });
    const html = await r.text();
    const snippets = [];
    const re = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) && snippets.length < 4) {
      const clean = m[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").trim();
      if (clean) snippets.push(clean);
    }
    return snippets.join('\n- ');
  } catch (e) {
    return '';
  }
}

const webServer = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Simplibot-Key');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  if ((req.url === "/" || req.url === "/index.html") && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "text/html" });
    return res.end(fs.readFileSync(path.join(__dirname, "cockpit.html")));
  }
  if (req.url === "/api/ping" && req.method === "POST") {
    const key = req.headers["x-simplibot-key"] || "";
    if (key !== WEB_API_KEY) { res.writeHead(401, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ error: "Unauthorized" })); }
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true }));
  }
  const reqPath = req.url.split("?")[0];
  if ((reqPath === "/" || reqPath === "/index.html") && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "text/html" });
    return res.end(fs.readFileSync(path.join(__dirname, "cockpit.html")));
  }
  if (reqPath === "/api/ping" && req.method === "POST") {
    const key = req.headers["x-simplibot-key"] || "";
    if (key !== WEB_API_KEY) { res.writeHead(401, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ error: "Unauthorized" })); }
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true }));
  }
  if (reqPath === "/api/sessions") {
    const key = req.headers["x-simplibot-key"] || "";
    if (key !== WEB_API_KEY) { res.writeHead(401, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ error: "Unauthorized" })); }
    const sessFile = path.join(__dirname, "web_sessions.json");
    if (req.method === "GET") {
      try {
        const raw = fs.existsSync(sessFile) ? fs.readFileSync(sessFile, "utf8") : '{"sessions":[],"activeId":null}';
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(raw);
      } catch (e) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end('{"sessions":[],"activeId":null}');
      }
    }
    if (req.method === "POST") {
      let body = "";
      req.on("data", c => { body += c; if (body.length > 5e6) req.destroy(); });
      req.on("end", () => {
        try {
          const parsed = JSON.parse(body);
          fs.writeFileSync(sessFile, JSON.stringify({ sessions: parsed.sessions || [], activeId: parsed.activeId || null }));
          res.writeHead(200, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ ok: true }));
        } catch (e) {
          res.writeHead(400, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ error: e.message }));
        }
      });
      return;
    }
  }
  if (reqPath === "/health" && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, brain: typeof lastUsedBrain !== 'undefined' ? lastUsedBrain : MODEL, uptimeSec: Math.round(process.uptime()) }));
  }

  
  // --- PROVIDER MANAGEMENT API ---
  if (req.url === '/api/providers' && req.method === 'GET') {
    const fs = require('fs');
    try {
      let chain = fs.existsSync(PROVIDERS_FILE)
        ? (JSON.parse(fs.readFileSync(PROVIDERS_FILE, 'utf8')).providers || [])
        : getCloudChain();
      const safeChain = chain.map(p => ({
        ...p,
        key: p.key ? (p.key.substring(0, 6) + "••••••••" + p.key.slice(-4)) : "",
        activeModel: cachedModels[p.name] || p.defaultModel || "Auto-discover",
        quota: providerMetrics[p.name] || null
      }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, providers: safeChain }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: e.message }));
    }
  }

  if (req.url === '/api/providers' && req.method === 'POST') {
    const fs = require('fs');
    let bodyStr = '';
    req.on('data', chunk => bodyStr += chunk);
    req.on('end', () => {
      try {
        const incoming = JSON.parse(bodyStr);
        let existing = fs.existsSync(PROVIDERS_FILE)
          ? (JSON.parse(fs.readFileSync(PROVIDERS_FILE, 'utf8')).providers || [])
          : [];
        const updated = (incoming.providers || []).map(inc => {
          const found = existing.find(e => e.id === inc.id);
          const keyToSave = (inc.key && inc.key.includes('••••')) ? (found ? found.key : '') : (inc.key || '').trim();
          return {
            id: inc.id || ('p_' + Math.random().toString(36).substring(2, 9)),
            name: (inc.name || 'Provider').trim(),
            url: (inc.url || '').trim(),
            key: keyToSave,
            defaultModel: (inc.defaultModel || '').trim(),
            enabled: inc.enabled !== false
          };
        });
        fs.writeFileSync(PROVIDERS_FILE, JSON.stringify({ providers: updated }, null, 2));
        for (const k in cachedModels) delete cachedModels[k];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, message: "Saved " + updated.length + " providers" }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  
  if (req.url === '/api/providers/quota' && req.method === 'POST') {
    const fs = require('fs');
    let bodyStr = '';
    req.on('data', chunk => bodyStr += chunk);
    req.on('end', async () => {
      try {
        const { id, name, url, key, defaultModel } = JSON.parse(bodyStr);
        let realKey = (key || '').trim();
        if (realKey.includes('••••') && fs.existsSync(PROVIDERS_FILE)) {
          const existing = JSON.parse(fs.readFileSync(PROVIDERS_FILE, 'utf8')).providers || [];
          const found = existing.find(e => e.id === id);
          if (found) realKey = found.key;
        }
        if (!realKey) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: "API key is empty" }));
        }

        // OpenRouter dedicated key & credit endpoint
        if (url.includes('openrouter.ai')) {
          const kr = await fetch('https://openrouter.ai/api/v1/key', {
            headers: { 'Authorization': 'Bearer ' + realKey }
          });
          const kd = await kr.json().catch(() => ({}));
          if (kr.ok && kd.data) {
            const info = {
              type: 'credits',
              usageUsd: kd.data.usage ?? 0,
              limitRemaining: kd.data.limit_remaining,
              isFreeTier: kd.data.is_free_tier,
              rateLimit: kd.data.rate_limit || null,
              updatedAt: new Date().toLocaleTimeString()
            };
            providerMetrics[name] = { ...(providerMetrics[name] || {}), openrouter: info, updatedAt: info.updatedAt };
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ success: true, quota: providerMetrics[name] }));
          }
        }

        // Standard OpenAI-compatible 1-token probe to read x-ratelimit-* headers
        const probeName = (name || 'Probe') + '_' + Date.now();
        const mdl = await resolveProviderModel(probeName, url, realKey, defaultModel);
        delete cachedModels[probeName];
        if (!mdl) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: "No model ID resolved for probe" }));
        }
        const pr = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + realKey },
          body: JSON.stringify({ model: mdl, messages: [{ role: "user", content: "." }], max_tokens: 1 })
        });
        const pd = await pr.json().catch(() => ({}));
        captureQuotaHeaders(name, pr.headers, pd.usage);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: pr.ok,
          quota: providerMetrics[name] || null,
          error: pr.ok ? null : (pd.error?.message || ("HTTP " + pr.status))
        }));
      } catch (e) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  if (req.url === '/api/providers/test' && req.method === 'POST') {
    const fs = require('fs');
    let bodyStr = '';
    req.on('data', chunk => bodyStr += chunk);
    req.on('end', async () => {
      try {
        const { id, name, url, key, defaultModel } = JSON.parse(bodyStr);
        let realKey = (key || '').trim();
        if (realKey.includes('••••') && fs.existsSync(PROVIDERS_FILE)) {
          const existing = JSON.parse(fs.readFileSync(PROVIDERS_FILE, 'utf8')).providers || [];
          const found = existing.find(e => e.id === id);
          if (found) realKey = found.key;
        }
        const testName = (name || 'Test') + '_' + Date.now();
        const mdl = await resolveProviderModel(testName, url, realKey, defaultModel);
        delete cachedModels[testName];
        if (!mdl) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: "Could not discover or resolve a model ID. Enter a Model ID manually." }));
        }
        const testRes = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + realKey },
          body: JSON.stringify({ model: mdl, messages: [{ role: "user", content: "Reply OK" }], max_tokens: 256 })
        });
        const d = await testRes.json().catch(() => ({}));
        const reply = d.choices?.[0]?.message?.content || d.choices?.[0]?.message?.reasoning_content || d.choices?.[0]?.message?.reasoning;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: testRes.ok && !!reply,
          model: d.model || mdl,
          error: (testRes.ok && reply) ? null : (d.error?.message || d.detail || ("HTTP " + testRes.status + " (empty reply from " + mdl + ")"))
        }));
      } catch (e) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  // --- Headless Workflows Manager API (/api/workflows) ---
  if (req.url === "/api/workflows" && req.method === "GET") {
    const key = req.headers["x-simplibot-key"] || "";
    if (key !== WEB_API_KEY) {
      res.writeHead(401, {"Content-Type": "application/json"});
      return res.end(JSON.stringify({ error: "Unauthorized" }));
    }
    try {
      const fs = require("fs");
      const pathMod = require("path");
      const wfPath = pathMod.join(__dirname, "workflows.json");
      const list = fs.existsSync(wfPath) ? JSON.parse(fs.readFileSync(wfPath, "utf8")) : [];
      res.writeHead(200, {"Content-Type": "application/json"});
      return res.end(JSON.stringify({ success: true, workflows: list }));
    } catch (e) {
      res.writeHead(500, {"Content-Type": "application/json"});
      return res.end(JSON.stringify({ success: false, error: e.message }));
    }
  }

  if (req.url === "/api/workflows" && req.method === "POST") {
    const key = req.headers["x-simplibot-key"] || "";
    if (key !== WEB_API_KEY) {
      res.writeHead(401, {"Content-Type": "application/json"});
      return res.end(JSON.stringify({ error: "Unauthorized" }));
    }
    let bodyStr = "";
    req.on("data", chunk => bodyStr += chunk);
    req.on("end", () => {
      try {
        const { workflows: newWfs } = JSON.parse(bodyStr || "{}");
        if (!Array.isArray(newWfs)) throw new Error("Invalid workflows array");
        const fs = require("fs");
        const pathMod = require("path");
        const wfPath = pathMod.join(__dirname, "workflows.json");
        fs.writeFileSync(wfPath, JSON.stringify(newWfs, null, 2));
        if (typeof loadWorkflows === "function") loadWorkflows();
        res.writeHead(200, {"Content-Type": "application/json"});
        return res.end(JSON.stringify({ success: true, count: newWfs.length }));
      } catch (e) {
        res.writeHead(400, {"Content-Type": "application/json"});
        return res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  // --- Local Docs Folder Manager (/api/docs) ---
  if (req.url.startsWith('/api/docs')) {
    const key = req.headers['x-simplibot-key'] || '';
    if (key !== WEB_API_KEY) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    const fs = require('fs');
    const pathMod = require('path');
    const baseDocs = typeof DOCS_DIR !== 'undefined' ? DOCS_DIR : pathMod.join(process.env.HOME, 'simplibot', 'docs');
    if (!fs.existsSync(baseDocs)) fs.mkdirSync(baseDocs, { recursive: true });

    const safeSub = (rel) => {
      const cleaned = String(rel || '').replace(/^\/+/, '');
      const full = pathMod.resolve(baseDocs, cleaned);
      if (!full.startsWith(pathMod.resolve(baseDocs))) throw new Error('Invalid path');
      return full;
    };

    if (req.url.startsWith('/api/docs/list') && req.method === 'GET') {
      try {
        const u = new URL(req.url, 'http://localhost');
        const sub = u.searchParams.get('dir') || '';
        const targetDir = safeSub(sub);
        const entries = fs.existsSync(targetDir) ? fs.readdirSync(targetDir, { withFileTypes: true }) : [];
        const items = entries.map(e => {
          const full = pathMod.join(targetDir, e.name);
          const st = fs.statSync(full);
          return {
            name: e.name,
            isDir: e.isDirectory(),
            size: e.isDirectory() ? 0 : st.size,
            mtime: st.mtimeMs
          };
        }).sort((a, b) => (b.isDir - a.isDir) || a.name.localeCompare(b.name));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, root: baseDocs, dir: sub, items }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: e.message }));
      }
    }

    if (req.url === '/api/docs/upload' && req.method === 'POST') {
      let raw = '';
      req.on('data', c => { raw += c; if (raw.length > 25e6) req.destroy(); });
      req.on('end', () => {
        try {
          const { dir, filename, base64 } = JSON.parse(raw || '{}');
          const safeName = pathMod.basename(String(filename || '')).replace(/[^\w.\-() ]+/g, '_');
          if (!safeName || !base64) throw new Error('Missing filename or data');
          const destDir = safeSub(dir || '');
          if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
          const destFile = pathMod.join(destDir, safeName);
          fs.writeFileSync(destFile, Buffer.from(base64, 'base64'));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: true, saved: safeName }));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: e.message }));
        }
      });
      return;
    }

    if (req.url === '/api/docs/mkdir' && req.method === 'POST') {
      let raw = '';
      req.on('data', c => raw += c);
      req.on('end', () => {
        try {
          const { dir, folder } = JSON.parse(raw || '{}');
          const safeFolder = pathMod.basename(String(folder || '')).replace(/[^\w\-]+/g, '-');
          if (!safeFolder) throw new Error('Invalid folder name');
          const dest = pathMod.join(safeSub(dir || ''), safeFolder);
          fs.mkdirSync(dest, { recursive: true });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: true }));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: e.message }));
        }
      });
      return;
    }

    if (req.url === '/api/docs/delete' && req.method === 'POST') {
      let raw = '';
      req.on('data', c => raw += c);
      req.on('end', () => {
        try {
          const { dir, name } = JSON.parse(raw || '{}');
          const target = pathMod.join(safeSub(dir || ''), pathMod.basename(String(name || '')));
          if (target === pathMod.resolve(baseDocs)) throw new Error('Cannot delete root');
          fs.rmSync(target, { recursive: true, force: true });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: true }));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: e.message }));
        }
      });
      return;
    }
  }

  if (req.url === '/api/ask' && req.method === 'POST') {

    const key = req.headers['x-simplibot-key'] || '';
    if (key !== WEB_API_KEY) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }

    let raw = '';
    req.on('data', chunk => { raw += chunk; if (raw.length > 25e6) req.destroy(); });
    req.on('end', async () => {
      try {
        const body = JSON.parse(raw || '{}');
        
    // Ensure image attachments are formatted for vision-capable models (Groq/OpenAI/Ollama)
    let imageUrlForVision = null;
    if (body.attachment && body.attachment.type && body.attachment.type.startsWith('image/')) {
      imageUrlForVision = body.attachment.dataUrl;
    }

        // Explicitly handle and save incoming chat attachment to test folder
    let prompt = String(body.prompt || '').trim();
    if (body.attachment && body.attachment.dataUrl) {
      try {
        const att = body.attachment;
        const testDir = '/data/data/com.termux/files/home/simplibot/docs/test';
        if (!fs.existsSync(testDir)) {
          fs.mkdirSync(testDir, { recursive: true, mode: 0o755 });
        }
        const parts = att.dataUrl.split(';base64,');
        if (parts.length === 2) {
          const buffer = Buffer.from(parts[1], 'base64');
          const safeName = (att.name || 'upload_' + Date.now()).replace(/[^a-zA-Z0-9_.-]/g, '_');
          const filePath = path.join(testDir, safeName);
          fs.writeFileSync(filePath, buffer);
          console.log("SUCCESS: Saved chat attachment to disk ->", filePath);
          if (att.type && att.type.startsWith("image/")) {
            prompt += `\n![Uploaded Image](/docs/test/${safeName})\n`;
          }
          prompt += `\n[Attached file saved locally: test/${safeName}]\n`;
        }
      } catch (err) {
        console.error("CRITICAL: Failed to save chat attachment:", err);
      }
    }
    
    // Save incoming chat attachment to test folder & inject context
    if (body.attachment && body.attachment.dataUrl) {
      try {
        const att = body.attachment;
        const testDir = '/data/data/com.termux/files/home/simplibot/docs/test';
        if (!fs.existsSync(testDir)) {
          fs.mkdirSync(testDir, { recursive: true });
        }
        const base64Data = att.dataUrl.split(';base64,').pop();
        const buffer = Buffer.from(base64Data, 'base64');
        const safeName = (att.name || 'upload_' + Date.now()).replace(/[^a-zA-Z0-9_.-]/g, '_');
        const filePath = path.join(testDir, safeName);
        fs.writeFileSync(filePath, buffer);
        console.log("Saved chat attachment to:", filePath);
        
        let fileInfo = `\n[Attached File saved to test/${safeName}]\n`;
        if (att.type && att.type.startsWith('image/')) {
          fileInfo += `[Image attachment processed successfully. Path: test/${safeName}]\n`;
        } else if (att.type && (att.type.startsWith('text/') || safeName.match(/\.(txt|md|csv|json|xml|log)$/i))) {
          fileInfo += buffer.toString('utf8') + '\n';
        }
        prompt += fileInfo;
      } catch (e) {
        console.error("Error saving chat attachment in /api/ask:", e);
      }
    }
        const mode = String(body.mode || 'auto').toLowerCase();
        let useWeb = Boolean(body.web);
        let useDocs = Boolean(body.docs);
        let useWa = Boolean(body.wa);

        if (!prompt) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Empty prompt' }));
        }

        
     // --- Shared Command Dispatcher for WhatsApp & Web Cockpit ---
     let cmdReply = null;
     const trimmedPrompt = prompt.trim();

     if (/^\/status$/i.test(trimmedPrompt)) {
       cmdReply = getPhoneStatus();
     } else if (/^\/workflows$/i.test(trimmedPrompt)) {
       cmdReply = '*Configured Workflows*\n' + (workflows.length
         ? workflows.map((w) => `• *${w.name}*${w.paused ? ' [PAUSED]' : ''} — ${w.trigger?.type === 'cron' ? 'cron (' + w.trigger.schedule + ')' : 'manual (/run ' + w.name + ')'}`).join('\n')
         : 'No workflows configured in workflows.json.');
     } else if (/^\/reload$/i.test(trimmedPrompt)) {
       loadWorkflows(global._activeWaSock);
       cmdReply = `Reloaded workflows.json (${workflows.length} total, ${cronJobs.length} scheduled).`;
     } else if (/^\/run\b/i.test(trimmedPrompt)) {
       const name = trimmedPrompt.replace(/^\/run\s*/i, '').trim().toLowerCase();
       const wf = workflows.find((w) => w.name.toLowerCase() === name);
       if (!wf) {
         cmdReply = `Workflow "${name}" not found.`;
       } else {
         const result = await runWorkflow(wf, global._activeWaSock);
         cmdReply = `Executed workflow *${wf.name}*\n\nResult:\n${result}`;
       }
     } else if (/^\/ai(?:\s+(auto|cloud|local))?$/i.test(trimmedPrompt)) {
       const m = trimmedPrompt.match(/^\/ai(?:\s+(auto|cloud|local))?$/i);
       if (m && m[1]) aiMode = m[1].toLowerCase();
       const chainNames = getCloudChain().map(c => c.name).join(" -> ");
       const activeBrain = (aiMode !== "local" && chainNames)
         ? `${chainNames} -> Local Ollama (${MODEL})`
         : `Local Offline Ollama (${MODEL})`;
       cmdReply = `🧠 *AI Mode:* ${aiMode.toUpperCase()}\n*Active Brain:* ${activeBrain}\n*Last Reply By:* ${lastUsedBrain}`;
     } else if (/^\/model(?:\s+(.+))?$/i.test(trimmedPrompt)) {
       const m = trimmedPrompt.match(/^\/model(?:\s+(.+))?$/i);
       const arg = m && m[1] ? m[1].trim() : "";
       if (arg) customModelOverride = arg === "auto" ? "" : arg;
       const activeModels = customModelOverride || Object.values(cachedModels).join(", ") || "auto (Groq -> OpenRouter)";
       cmdReply = `🤖 *Cloud Model:* ${activeModels}\n*Local Fallback:* ${MODEL}`;
     } else if (/^\/notify\b/i.test(trimmedPrompt)) {
       const arg = trimmedPrompt.replace(/^\/notify\s*/i, '').trim();
       if (!arg) {
         cmdReply = '🔔 Mobile push notifications (ntfy topic: *' + NTFY_TOPIC + '*) are currently *' + (notifyEnabled ? 'ON ✅' : 'OFF ❌') + '*\nUse /notify on, /notify off, or /notify test.';
       } else if (/^(on|enable|true)$/i.test(arg)) {
         notifyEnabled = true;
         cmdReply = '🔔 Mobile push notifications turned *ON*.';
       } else if (/^(off|disable|false)$/i.test(arg)) {
         notifyEnabled = false;
         cmdReply = '🔕 Mobile push notifications turned *OFF*.';
       } else if (/^test$/i.test(arg)) {
         const prev = notifyEnabled;
         notifyEnabled = true;
         await pushNtfy('Simplibot Test', 'Push notifications are working!', 'high', 'white_check_mark');
         notifyEnabled = prev;
         cmdReply = '🔔 Sent test notification!';
       } else {
         await pushNtfy('Simplibot Alert', arg, 'high', 'bell');
         cmdReply = '🔔 Pushed alert: "' + arg + '"';
       }
     } else if (/^\/docs$/i.test(trimmedPrompt)) {
       const files = getAllDocFiles(DOCS_DIR).map((f) => f.rel);
       cmdReply = files.length
         ? `Active folder: ${activeFolder || 'root'}\n\nUploaded files:\n- ` + files.join('\n- ')
         : 'No files in ~/simplibot/docs yet.';
     } else if (/^\/folder\b/i.test(trimmedPrompt)) {
       const arg = trimmedPrompt.replace(/^\/folder\s*/i, '').trim().replace(/[^\w\-]/g, '');
       if (!arg) {
         const folders = fs.readdirSync(DOCS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
         cmdReply = `Active upload folder: ${activeFolder || 'root (docs/)'}\nFolders: ${folders.length ? folders.join(', ') : '(none)'}`;
       } else if (/^root$/i.test(arg)) {
         activeFolder = '';
         saveState();
         cmdReply = 'Switched upload folder back to root (docs/).';
       } else {
         const dirPath = path.join(DOCS_DIR, arg);
         if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
         activeFolder = arg;
         saveState();
         cmdReply = `Active folder set to: docs/${activeFolder}/`;
       }
     } else if (/^\/(clear|reset)$/i.test(trimmedPrompt)) {
       history = [];
       lastTopic = '';
       saveHistory();
       cmdReply = 'Chat memory cleared. Starting fresh!';
     }

     if (cmdReply) {
       res.writeHead(200, { 'Content-Type': 'application/json' });
       return res.end(JSON.stringify({ reply: cmdReply, brain: 'System Command', toolsUsed: ['⚙️ Cmd'] }));
     }

        // 1. Direct TV Remote Commands (/tv, /vol, /mute, /unmute, /home)
        const tvMatch = prompt.match(/^(\/(?:tv|vol|mute|unmute|home))(?:\s+(.*))?$/i);
        if (tvMatch) {
          const cmd = tvMatch[1].toLowerCase();
          const arg = (tvMatch[2] || '').trim().toLowerCase();
          let pyCmd = '', count = 1, replyText = '';
          if (cmd === '/tv') {
            if (/^(on|wake)$/.test(arg)) { pyCmd = 'POWER'; replyText = '📺 Waking up TV...'; }
            else if (/^(off|sleep)$/.test(arg)) { pyCmd = 'KEYCODE_POWER'; replyText = '📺 Putting TV to sleep...'; }
            else replyText = 'Usage: /tv on | /tv off';
          } else if (cmd === '/vol') {
            const numMatch = arg.match(/\d+/);
            const num = numMatch ? parseInt(numMatch[0], 10) : null;
            if (/\b(up|\+)\b/.test(arg)) {
              pyCmd = 'KEYCODE_VOLUME_UP';
              count = num ? Math.max(1, Math.min(15, num > 15 ? Math.round((num / 100) * 15) : num)) : 2;
              replyText = `🔊 TV Volume UP (+${count} steps)`;
            } else if (/\b(down|-)\b/.test(arg)) {
              pyCmd = 'KEYCODE_VOLUME_DOWN';
              count = num ? Math.max(1, Math.min(15, num > 15 ? Math.round((num / 100) * 15) : num)) : 2;
              replyText = `🔉 TV Volume DOWN (-${count} steps)`;
            } else if (num !== null && num >= 0 && num <= 100) {
              pyCmd = 'KEYCODE_VOLUME_UP';
              count = Math.max(1, Math.round((num / 100) * 15));
              replyText = `🔊 Boosting TV volume by ${count} steps (~${num}%)`;
            } else replyText = 'Usage: /vol up [steps] | /vol down [steps] | /vol <0-100>';
          } else if (cmd === '/mute' || cmd === '/unmute') {
            pyCmd = 'KEYCODE_MUTE'; replyText = '🔇 Toggling TV mute';
          } else if (cmd === '/home') {
            pyCmd = 'KEYCODE_HOME'; replyText = '🏠 Opening TV Home screen';
          }
          if (pyCmd) require('child_process').exec(`PATH=/data/data/com.termux/files/usr/bin:$PATH /data/data/com.termux/files/usr/bin/python3 ${process.env.HOME}/tv_cmd.py ${pyCmd} ${count}`, () => {});
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ reply: replyText, brain: 'TV Remote', toolsUsed: ['📺 TV'] }));
        }

        // 2. Optional Slash Shortcuts (/doc, /wa, /web)
        if (/^\/doc\s+/i.test(prompt)) { useDocs = true; prompt = prompt.replace(/^\/doc\s+/i, '').trim(); }
        if (/^\/wa\s+/i.test(prompt)) { useWa = true; prompt = prompt.replace(/^\/wa\s+/i, '').trim(); }
        if (/^\/web\s+/i.test(prompt)) { useWeb = true; prompt = prompt.replace(/^\/web\s+/i, '').trim(); }

        let sysPrompt = 'You are Simplibot, a sharp, concise personal AI assistant running on Chandan\'s Android server in Bengaluru, India. Current IST time: ' + new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + '.';
        const toolsUsed = [];

        // 3. Local Docs Search
        if (useDocs && typeof searchDocs === 'function') {
          try {
            const docRes = await searchDocs(prompt);
            const docText = typeof docRes === 'string' ? docRes : (docRes ? JSON.stringify(docRes) : '');
            if (docText && docText.trim()) {
              sysPrompt += '\n\nLOCAL DOCUMENTS MATCHES:\n' + docText.slice(0, 4000);
              toolsUsed.push('📄 Docs');
            }
          } catch (e) { console.warn('[WebAPI] searchDocs error:', e.message); }
        }

        // 4. Local WhatsApp History Search
        if (useWa && typeof searchLocalWhatsApp === 'function') {
          try {
            const waRes = await searchLocalWhatsApp(prompt);
            const waText = typeof waRes === 'string' ? waRes : (waRes ? JSON.stringify(waRes) : '');
            if (waText && waText.trim()) {
              sysPrompt += '\n\nWHATSAPP CHAT HISTORY MATCHES:\n' + waText.slice(0, 4000);
              toolsUsed.push('💬 WA');
            }
          } catch (e) { console.warn('[WebAPI] searchLocalWhatsApp error:', e.message); }
        }

        // 5. Live Web Search (uses existing searchWeb + Tavily/RSS fallback)
        if (useWeb && !/^(hi|hello|hey|yo|sup|good morning|good evening)[!.?\s]*$/i.test(prompt)) {
          let webText = '';
          try {
            if (typeof searchWeb === 'function') {
              const w = await searchWeb(prompt, true);
              webText = typeof w === 'string' ? w : (w ? JSON.stringify(w) : '');
            }
            if (!webText || !webText.trim()) webText = await quickWebContext(prompt);
          } catch (e) {
            webText = await quickWebContext(prompt);
          }
          if (webText && webText.trim()) {
            sysPrompt += '\n\nIMPORTANT: Live web search results are provided below. Use them directly to answer the user and DO NOT say you lack real-time internet access.\n' + webText.slice(0, 4000);
            toolsUsed.push('🌐 Web');
          }
        }

        let userMsg = { role: 'user', content: prompt };
        if (typeof imageUrlForVision !== 'undefined' && imageUrlForVision) {
          const b64 = imageUrlForVision.split(';base64,').pop();
          if (b64) userMsg.images = [b64];
        }
        const messages = Array.isArray(body.history) && body.history.length
          ? [{ role: 'system', content: sysPrompt }, ...body.history.slice(-8), userMsg]
          : [{ role: 'system', content: sysPrompt }, userMsg];

        const llmRes = await callLLM({
          model: MODEL,
          think: false,
          options: { temperature: 0.3, num_ctx: mode === 'local' ? 1024 : 4096, use_mmap: true, use_mlock: false },
          messages,
          stream: false
        }, mode === 'local');

        const data = await llmRes.json();
        const reply = (data.message?.content || '').trim() || '(No response generated)';
        const brain = typeof lastUsedBrain !== 'undefined' ? lastUsedBrain : MODEL;

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reply, brain, toolsUsed }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

webServer.listen(WEB_API_PORT, '127.0.0.1', () => {
  console.log('🌐 Simplibot Web API listening on http://127.0.0.1:' + WEB_API_PORT);
});


// Doze-proof catch-up watchdog (runs missed cron workflows within 15 mins of wake)
if (!global._wfCatchupTimer) {
  global._wfFiredToday = global._wfFiredToday || {};
  global._wfCatchupTimer = setInterval(() => {
    try {
      const istNow = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
      const dateKey = istNow.toISOString().slice(0, 10);
      const curMins = istNow.getHours() * 60 + istNow.getMinutes();
      const dow = istNow.getDay(); // 0=Sun..6=Sat

      for (const wf of workflows) {
        if (wf.paused || wf.trigger?.type !== "cron") continue;
        const parts = String(wf.trigger.schedule || "").trim().split(/\s+/);
        if (parts.length !== 5) continue;
        const [mStr, hStr, domStr, monStr, dowStr] = parts;
        if (!/^\d+$/.test(mStr) || !/^\d+$/.test(hStr) || domStr !== "*" || monStr !== "*") continue;

        // Check day-of-week filter (*, 1-5, or comma-separated)
        if (dowStr !== "*") {
          let allowed = false;
          for (const seg of dowStr.split(",")) {
            if (seg.includes("-")) {
              const [a, b] = seg.split("-").map(Number);
              if (dow >= a && dow <= b) allowed = true;
            } else if (Number(seg) === dow) {
              allowed = true;
            }
          }
          if (!allowed) continue;
        }

        const schedMins = Number(hStr) * 60 + Number(mStr);
        const runKey = `${dateKey}_${wf.name}_${schedMins}`;
        if (!global._wfFiredToday[runKey] && curMins >= schedMins && curMins <= schedMins + 15) {
          global._wfFiredToday[runKey] = true;
          console.log(`[Catch-Up] Triggering workflow ${wf.name} at ${istNow.toTimeString().slice(0, 5)} IST`);
          runWorkflow(wf, global._activeWaSock);
        }
      }
    } catch (e) {
      console.error("Workflow catch-up error:", e.message);
    }
  }, 30000);
}


// Local Sleep / Freeze Gap Detector
if (!global._sleepWatchdog) {
  let lastTick = Date.now();
  global._sleepWatchdog = setInterval(async () => {
    const now = Date.now();
    const gapSec = Math.round((now - lastTick) / 1000);
    lastTick = now;

    // If > 180s passed between 30s ticks, Android Doze/Sleep froze Node
    if (gapSec > 180) {
      const mins = Math.round(gapSec / 60);
      const msg = `⚠️ *Simplibot Sleep Alert*\nServer was paused by Android sleep/Doze for ~${mins} min(s) and just resumed.`;
      console.log(msg.replace(/\n/g, " "));
      require("child_process").exec(`termux-notification --id simplibot-sleep -t "Simplibot Resumed" -c "Paused for ~${mins}m due to phone sleep" 2>/dev/null`);
      try {
        const sock = global._activeWaSock;
        if (sock && sock.user?.id) {
          const selfJid = sock.user.id.split(":")[0] + "@s.whatsapp.net";
          // await sock.sendMessage(selfJid, { text: msg }); // muted sleep spam
        }
      } catch (_) {}
    }
  }, 30000);

}


// --- Graceful Shutdown Handler ---
function gracefulExit() {
  console.log('Shutting down Simplibot cleanly...');
  try { if (global._activeWaSock) global._activeWaSock.end(undefined); } catch {}
  setTimeout(() => process.exit(0), 500);
}
process.on('SIGINT', gracefulExit);
process.on('SIGTERM', gracefulExit);
