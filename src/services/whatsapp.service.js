import fs from "fs/promises";
import path from "path";
import makeWASocket, { useMultiFileAuthState, DisconnectReason } from "baileys";
import * as baileys from "baileys";
import { Boom } from "@hapi/boom";
import QRCode from "qrcode";
import qrcodeTerminal from "qrcode-terminal";
import pino from "pino";

// =======================
// Har company ka apna alag WhatsApp connection (multi-tenant)
// =======================
// companyId -> {
//   sock, status: "connecting" | "qr" | "connected",
//   qr: "data:image/png;base64,..." (jab scan karna ho),
//   phone, connected_at, attempts, botName, timer
// }
const sessions = new Map();
const failedSessions = new Map(); // companyId -> aakhri error (dashboard pe dikhane ke liye)

// "Message yourself" mode: jab bot aur owner ka number ek hi ho.
// Bot ke jawab is nishan se shuru hote hain, taake bot apne hi jawab ko dobara sawal na samjhe.
const BOT_MARK = "🤖";
const botSentIds = new Set(); // bot ke bheje messages ki IDs
const handledIds = new Set(); // jin sawalon ka jawab de chuke
const rememberSent = (id) => {
    if (!id) return;
    botSentIds.add(id);
    if (botSentIds.size > 500) botSentIds.delete(botSentIds.values().next().value);
};
const toMillis = (ts) => {
    if (!ts) return 0;
    let n;
    if (typeof ts === "object") n = typeof ts.toNumber === "function" ? ts.toNumber() : Number(ts.low || 0);
    else n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return n > 1e12 ? n : n * 1000; // seconds ya milliseconds, dono samjho
};

// Is socket ka apna number (aur naya "lid" number) — "Message yourself" chat pehchanne ke liye
const ownDigitsOf = (sock) => [jidToDigits(sock?.user?.id), jidToDigits(sock?.user?.lid)].filter(Boolean);
const isSelfChat = (sock, jid) => ownDigitsOf(sock).includes(jidToDigits(jid));

const AUTH_ROOT = "whatsapp_auth";
const MAX_RECONNECT = 5;
const QR_TIMEOUT_MS = 30_000; // itni der mein QR na bane to ruk jao aur saaf error do

// =======================
// WhatsApp Web ka latest version (purana version bhejo to WhatsApp 405 de kar reject karta hai
// aur QR kabhi nahi banta). 6 ghante ke liye yaad rakhte hain.
// =======================
let cachedVersion = null;
let cachedAt = 0;

const withTimeout = (promise, ms) =>
    Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);

const getWaVersion = async () => {
    if (cachedVersion && Date.now() - cachedAt < 6 * 60 * 60 * 1000) return cachedVersion;

    const sources = [
        ["WhatsApp Web", baileys.fetchLatestWaWebVersion],
        ["Baileys", baileys.fetchLatestBaileysVersion]
    ];
    for (const [label, fn] of sources) {
        if (typeof fn !== "function") continue;
        try {
            const res = await withTimeout(fn({}), 8000);
            if (Array.isArray(res?.version)) {
                cachedVersion = res.version;
                cachedAt = Date.now();
                console.log(`WhatsApp version (${label}): ${res.version.join(".")}`);
                return cachedVersion;
            }
        } catch (err) {
            console.log(`WhatsApp version (${label}) nahi mila: ${err.message}`);
        }
    }
    return undefined; // Baileys ka apna default use hoga
};

// Close hone ki wajah aasan alfaaz mein
const closeReason = (code, message = "") => {
    if (code === 405) return "WhatsApp ne connection reject kiya (405). Thori der baad dobara koshish karein.";
    if (code === 403) return "Yeh WhatsApp number band/ban hai (403).";
    if (code === DisconnectReason.connectionLost || code === DisconnectReason.timedOut)
        return "Internet ka masla — WhatsApp se raabta toot gaya.";
    if (code === DisconnectReason.connectionReplaced) return "Yeh WhatsApp kisi aur jagah se jod diya gaya.";
    if (code === DisconnectReason.badSession) return "Purana session kharab tha — dobara QR scan karein.";
    return message ? `WhatsApp band hua: ${message}` : "WhatsApp se connection band ho gaya.";
};
const authFolder = (companyId) => path.join(AUTH_ROOT, String(companyId));

// Message aane pe kya karna hai — controller ek dafa register karta hai
let messageHandler = null;
export const registerMessageHandler = (fn) => {
    messageHandler = fn;
};

const removeAuth = async (companyId) => {
    try {
        await fs.rm(authFolder(companyId), { recursive: true, force: true });
    } catch (err) {
        console.error(`WhatsApp auth delete error (${companyId}):`, err.message);
    }
};

// "923001234567:12@s.whatsapp.net" -> "923001234567"
export const jidToDigits = (jid = "") => String(jid).split("@")[0].split(":")[0].replace(/\D/g, "");

// =======================
// CONNECT (QR banta hai, phone se scan hota hai)
// =======================
export const connectCompanyWhatsApp = async (companyId, { botName } = {}) => {
    companyId = String(companyId);
    failedSessions.delete(companyId);

    const existing = sessions.get(companyId);
    if (existing && (existing.status === "connected" || existing.status === "qr" || existing.status === "connecting") && existing.sock) {
        if (botName) existing.botName = botName;
        return existing;
    }

    const { state, saveCreds } = await useMultiFileAuthState(authFolder(companyId));
    const version = await getWaVersion();

    const sock = makeWASocket({
        auth: state,
        ...(version ? { version } : {}),
        printQRInTerminal: false,
        logger: pino({ level: "silent" }),
        markOnlineOnConnect: false,
        connectTimeoutMs: 25_000
    });

    const session = {
        sock,
        status: "connecting",
        qr: null,
        phone: null,
        connected_at: null,
        error: null,
        attempts: existing?.attempts || 0,
        botName: botName || existing?.botName || "AI Copilot",
        timer: null,
        qrTimer: null
    };
    sessions.set(companyId, session);
    console.log(`⏳ WhatsApp jud raha hai (company ${companyId})...`);

    // Naya connection (abhi scan nahi hua) — 30 second mein QR na aaye to ruk jao
    if (!state.creds?.registered) {
        session.qrTimer = setTimeout(() => {
            const current = sessions.get(companyId);
            if (current?.sock !== sock || current.status !== "connecting") return;
            console.log(`⌛ WhatsApp QR ${QR_TIMEOUT_MS / 1000} second mein nahi bana (company ${companyId})`);
            failedSessions.set(companyId, "QR nahi ban saka — internet check karein aur dobara 'WhatsApp jorein' dabayein.");
            sessions.delete(companyId);
            try {
                sock.end(undefined);
            } catch {
                /* pehle hi band */
            }
        }, QR_TIMEOUT_MS);
    }

    // Session save — folder mit chuka ho (logout ke baad) to server crash na ho
    sock.ev.on("creds.update", async () => {
        if (sessions.get(companyId)?.sock !== sock) return; // purana socket — save mat karo
        try {
            await fs.mkdir(authFolder(companyId), { recursive: true });
            await saveCreds();
        } catch (err) {
            console.error(`WhatsApp session save error (${companyId}):`, err.message);
        }
    });

    sock.ev.on("connection.update", async (update) => {
        const { connection, lastDisconnect, qr } = update;

        // Yeh purana socket hai to kuch na karo
        if (sessions.get(companyId)?.sock !== sock) return;

        if (qr) {
            if (session.qrTimer) clearTimeout(session.qrTimer);
            session.qrTimer = null;
            failedSessions.delete(companyId);
            session.status = "qr";
            try {
                session.qr = await QRCode.toDataURL(qr, { margin: 1, width: 320 });
            } catch {
                session.qr = null;
            }
            if (process.env.NODE_ENV !== "production") {
                console.log(`\n=== WhatsApp QR (company ${companyId}) — dashboard pe bhi dikh raha hai ===`);
                qrcodeTerminal.generate(qr, { small: true });
            }
        }

        if (connection === "open") {
            if (session.qrTimer) clearTimeout(session.qrTimer);
            session.qrTimer = null;
            failedSessions.delete(companyId);
            session.status = "connected";
            session.openedAt = Date.now();
            session.qr = null;
            session.attempts = 0;
            session.phone = jidToDigits(sock.user?.id);
            session.connected_at = new Date();
            console.log(`✅ WhatsApp connected for company ${companyId} (${session.phone})`);

            // NOTE: Hum WhatsApp ka profile naam KHUD nahi badalte — jis number se scan hua
            // us ka naam/photo wahi rehta hai. Bot ka naam sirf jawab ke andar istemal hota hai.
        }

        if (connection === "close") {
            const code = new Boom(lastDisconnect?.error)?.output?.statusCode;
            const loggedOut = code === DisconnectReason.loggedOut;
            const reason = closeReason(code, lastDisconnect?.error?.message);
            console.log(`WhatsApp close (company ${companyId}) — code ${code ?? "?"}: ${reason}`);
            if (session.qrTimer) clearTimeout(session.qrTimer);
            session.qrTimer = null;

            if (loggedOut) {
                // Phone se "Log out" kiya gaya — session khatam, naya QR chahiye hoga
                console.log(`WhatsApp (company ${companyId}) logged out`);
                sessions.delete(companyId);
                await removeAuth(companyId);
                return;
            }

            // 405/403 pe baar baar koshish faida nahi — foran ruk jao
            if (code === 405 || code === 403) {
                cachedVersion = null; // agli dafa naya version mangwao
                failedSessions.set(companyId, reason);
                sessions.delete(companyId);
                if (code === 403) await removeAuth(companyId);
                return;
            }

            session.attempts += 1;
            if (session.attempts > MAX_RECONNECT) {
                console.log(`WhatsApp (company ${companyId}) reconnect band — ${MAX_RECONNECT} dafa fail`);
                failedSessions.set(companyId, reason);
                sessions.delete(companyId);
                return;
            }

            // Thora ruk kar dobara jodo (restartRequired QR scan ke foran baad aata hai — normal hai)
            const wait = code === DisconnectReason.restartRequired ? 500 : Math.min(2000 * session.attempts, 15000);
            session.status = "connecting";
            session.sock = null;
            session.timer = setTimeout(() => {
                sessions.delete(companyId);
                connectCompanyWhatsApp(companyId, { botName: session.botName }).catch((err) =>
                    console.error(`WhatsApp reconnect error (${companyId}):`, err.message)
                );
            }, wait);
        }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
        for (const msg of messages) {
            try {
                if (!msg.message) continue;

                const from = msg.key.remoteJid;
                if (!from || from.endsWith("@g.us") || from === "status@broadcast" || from.endsWith("@newsletter")) continue;

                const text = (msg.message.conversation || msg.message.extendedTextMessage?.text || "").trim();
                if (!text) continue;

                const selfChat = isSelfChat(sock, from);

                if (msg.key.fromMe) {
                    // Apne bheje messages sirf "Message yourself" chat mein sawal maane jate hain
                    if (!selfChat) continue;
                    // Bot ka apna jawab — dobara mat parho
                    if (botSentIds.has(msg.key.id) || text.startsWith(BOT_MARK)) continue; // bot ka apna jawab
                    // Connect hote hi WhatsApp purane messages ka dher bhejta hai — un ka jawab nahi dena.
                    // (Ghadi pe bharosa nahi karte: laptop ka time ghalat ho tab bhi theek chale)
                    if (!session.openedAt || Date.now() - session.openedAt < 8000) {
                        continue;
                    }
                    // Ek hi message ka do dafa jawab na jaye
                    if (handledIds.has(msg.key.id)) continue;
                    handledIds.add(msg.key.id);
                    if (handledIds.size > 500) handledIds.delete(handledIds.values().next().value);
                } else if (type !== "notify") {
                    // "notify" = naya message. Purane (sync wale) messages ka jawab nahi dena
                    continue;
                }

                // Naye WhatsApp mein "@lid" aata hai — asal number remoteJidAlt mein hota hai.
                // Apni chat mein sawal poochne wala khud is number ka maalik hai.
                const phoneJid = selfChat ? sock.user?.id : msg.key.remoteJidAlt || msg.key.senderPn || from;

                if (messageHandler) {
                    console.log(`💬 WhatsApp sawal aaya (company ${companyId}) — ${selfChat ? "apni chat" : "number " + jidToDigits(phoneJid)}`);
                    await messageHandler({ companyId, from, text, phone: jidToDigits(phoneJid) });
                }
            } catch (err) {
                console.error(`WhatsApp message error (${companyId}):`, err.message);
            }
        }
    });

    return session;
};

// =======================
// SEND MESSAGE
// =======================
// WhatsApp kabhi kabhi chand second ke liye toot kar khud jud jata hai — jawab bhejne se pehle thora intezar
const waitForConnection = async (companyId, ms = 20_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        const s = sessions.get(String(companyId));
        if (s?.sock && s.status === "connected") return s;
        await new Promise((r) => setTimeout(r, 1000));
    }
    return null;
};

export const sendWhatsAppMessage = async (companyId, to, message) => {
    const session = await waitForConnection(companyId);
    if (!session) {
        console.error(`WhatsApp not connected for company ${companyId} — jawab nahi bheja ja saka`);
        return false;
    }
    try {
        await session.sock.sendPresenceUpdate("paused", to).catch(() => {});
        // Apni chat mein jawab pe 🤖 lagao — pehchan ke liye aur taake bot apna jawab dobara na parhe
        const text = isSelfChat(session.sock, to) && !String(message).startsWith(BOT_MARK) ? `${BOT_MARK} ${message}` : message;
        const sent = await session.sock.sendMessage(to, { text });
        rememberSent(sent?.key?.id);
        return true;
    } catch (err) {
        console.error(`WhatsApp send error (${companyId}):`, err.message);
        return false;
    }
};

// =======================
// SEND FILE — report ki image (photo) ya PDF (download)
// file = { buffer, fileName, mimetype, caption, kind: "image" | "document" }
// =======================
export const sendWhatsAppFile = async (companyId, to, file) => {
    const session = await waitForConnection(companyId);
    if (!session) {
        console.error(`WhatsApp not connected for company ${companyId} — file nahi bheji ja saki`);
        return false;
    }
    try {
        await session.sock.sendPresenceUpdate("paused", to).catch(() => {});
        const caption = isSelfChat(session.sock, to) ? `${BOT_MARK} ${file.caption || ""}`.trim() : file.caption || "";
        const content =
            file.kind === "image"
                ? { image: file.buffer, mimetype: file.mimetype || "image/png", caption }
                : { document: file.buffer, mimetype: file.mimetype || "application/pdf", fileName: file.fileName, caption };
        const sent = await session.sock.sendMessage(to, content);
        rememberSent(sent?.key?.id);
        return true;
    } catch (err) {
        console.error(`WhatsApp file send error (${companyId}):`, err.message);
        return false;
    }
};

// "typing..." dikhao jab tak AI soch raha hai
export const sendTyping = async (companyId, to) => {
    const session = sessions.get(String(companyId));
    if (session?.sock && session.status === "connected") {
        await session.sock.sendPresenceUpdate("composing", to).catch(() => {});
    }
};

// =======================
// STATUS
// =======================
export const getCompanyStatus = (companyId) => {
    const s = sessions.get(String(companyId));
    if (!s) {
        const error = failedSessions.get(String(companyId)) || null;
        return { status: "disconnected", qr: null, phone: null, connected_at: null, error };
    }
    return { status: s.status, qr: s.status === "qr" ? s.qr : null, phone: s.phone, connected_at: s.connected_at, error: null };
};

export const isCompanyConnected = (companyId) => sessions.get(String(companyId))?.status === "connected";

// Jin companies ka WhatsApp abhi juda hua hai (alerts/reports bhejne ke liye)
export const getConnectedCompanyIds = () =>
    [...sessions.entries()].filter(([, s]) => s.status === "connected" && s.sock).map(([id]) => id);

// =======================
// DISCONNECT (logout + session delete)
// =======================
export const disconnectCompanyWhatsApp = async (companyId) => {
    companyId = String(companyId);
    const s = sessions.get(companyId);
    sessions.delete(companyId); // pehle hatao taake "close" event reconnect na kare
    failedSessions.delete(companyId);

    if (s?.timer) clearTimeout(s.timer);
    if (s?.qrTimer) clearTimeout(s.qrTimer);
    if (s?.sock) {
        try {
            await s.sock.logout();
        } catch {
            try {
                s.sock.end(undefined);
            } catch {
                /* pehle hi band */
            }
        }
    }
    await removeAuth(companyId);
};

// Bot ka naam sirf jawab mein istemal hota hai — WhatsApp profile ka naam nahi badalte
export const updateLiveBotName = async (companyId, botName) => {
    const s = sessions.get(String(companyId));
    if (!s) return false;
    s.botName = botName;
    return true;
};

// =======================
// RESTORE — server restart pe pehle se jude hue WhatsApp khud wapis jud jayein
// =======================
// getBotName(companyId) -> bot ka naam (DB se); isActive(companyId) -> company chal rahi hai ya nahi
export const restoreWhatsAppSessions = async ({ getBotName, isAllowed } = {}) => {
    let folders = [];
    try {
        folders = await fs.readdir(AUTH_ROOT, { withFileTypes: true });
    } catch {
        return; // abhi tak koi folder nahi
    }

    for (const dir of folders) {
        if (!dir.isDirectory()) continue;
        const companyId = dir.name;
        try {
            await fs.access(path.join(AUTH_ROOT, companyId, "creds.json"));
            if (isAllowed && !(await isAllowed(companyId))) continue;
            const botName = getBotName ? await getBotName(companyId) : undefined;
            await connectCompanyWhatsApp(companyId, { botName });
            console.log(`↻ WhatsApp session restore ho raha hai: company ${companyId}`);
        } catch {
            /* creds nahi — skip */
        }
    }
};