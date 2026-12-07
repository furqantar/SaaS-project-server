import fs from "fs/promises";
import path from "path";
import makeWASocket, { useMultiFileAuthState, DisconnectReason } from "baileys";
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

const AUTH_ROOT = "whatsapp_auth";
const MAX_RECONNECT = 5;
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

    const existing = sessions.get(companyId);
    if (existing && (existing.status === "connected" || existing.status === "qr" || existing.status === "connecting") && existing.sock) {
        if (botName) existing.botName = botName;
        return existing;
    }

    const { state, saveCreds } = await useMultiFileAuthState(authFolder(companyId));

    const sock = makeWASocket({
        auth: state,
        printQRInTerminal: false,
        logger: pino({ level: "silent" }),
        markOnlineOnConnect: false
    });

    const session = {
        sock,
        status: "connecting",
        qr: null,
        phone: null,
        connected_at: null,
        attempts: existing?.attempts || 0,
        botName: botName || existing?.botName || "AI Copilot",
        timer: null
    };
    sessions.set(companyId, session);

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async (update) => {
        const { connection, lastDisconnect, qr } = update;

        // Yeh purana socket hai to kuch na karo
        if (sessions.get(companyId)?.sock !== sock) return;

        if (qr) {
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
            session.status = "connected";
            session.qr = null;
            session.attempts = 0;
            session.phone = jidToDigits(sock.user?.id);
            session.connected_at = new Date();
            console.log(`✅ WhatsApp connected for company ${companyId} (${session.phone})`);

            // Thora ruk kar profile ka naam lagao (foran lagane se "app state key" error aata hai)
            setTimeout(async () => {
                try {
                    if (sessions.get(companyId)?.sock === sock) await sock.updateProfileName(session.botName);
                } catch (err) {
                    console.error("WhatsApp display name set nahi hua (koi masla nahi):", err.message);
                }
            }, 5000);
        }

        if (connection === "close") {
            const code = new Boom(lastDisconnect?.error)?.output?.statusCode;
            const loggedOut = code === DisconnectReason.loggedOut;

            if (loggedOut) {
                // Phone se "Log out" kiya gaya — session khatam, naya QR chahiye hoga
                console.log(`WhatsApp (company ${companyId}) logged out`);
                sessions.delete(companyId);
                await removeAuth(companyId);
                return;
            }

            session.attempts += 1;
            if (session.attempts > MAX_RECONNECT) {
                console.log(`WhatsApp (company ${companyId}) reconnect band — ${MAX_RECONNECT} dafa fail`);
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
        // "notify" = naya message. Purane (sync wale) messages ka jawab nahi dena
        if (type !== "notify") return;

        for (const msg of messages) {
            try {
                if (!msg.message || msg.key.fromMe) continue;

                const from = msg.key.remoteJid;
                if (!from || from.endsWith("@g.us") || from === "status@broadcast" || from.endsWith("@newsletter")) continue;

                const text = (msg.message.conversation || msg.message.extendedTextMessage?.text || "").trim();
                if (!text) continue;

                // Naye WhatsApp mein "@lid" aata hai — asal number remoteJidAlt mein hota hai
                const phoneJid = msg.key.remoteJidAlt || msg.key.senderPn || from;

                if (messageHandler) {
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
export const sendWhatsAppMessage = async (companyId, to, message) => {
    const session = sessions.get(String(companyId));
    if (!session?.sock || session.status !== "connected") {
        console.error(`WhatsApp not connected for company ${companyId}`);
        return false;
    }
    try {
        await session.sock.sendPresenceUpdate("paused", to).catch(() => {});
        await session.sock.sendMessage(to, { text: message });
        return true;
    } catch (err) {
        console.error(`WhatsApp send error (${companyId}):`, err.message);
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
    if (!s) return { status: "disconnected", qr: null, phone: null, connected_at: null };
    return { status: s.status, qr: s.status === "qr" ? s.qr : null, phone: s.phone, connected_at: s.connected_at };
};

export const isCompanyConnected = (companyId) => sessions.get(String(companyId))?.status === "connected";

// =======================
// DISCONNECT (logout + session delete)
// =======================
export const disconnectCompanyWhatsApp = async (companyId) => {
    companyId = String(companyId);
    const s = sessions.get(companyId);
    sessions.delete(companyId); // pehle hatao taake "close" event reconnect na kare

    if (s?.timer) clearTimeout(s.timer);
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

// Bot ka naam foran badlo (agar connected hai)
export const updateLiveBotName = async (companyId, botName) => {
    const s = sessions.get(String(companyId));
    if (!s) return false;
    s.botName = botName;
    if (s.sock && s.status === "connected") {
        try {
            await s.sock.updateProfileName(botName);
            return true;
        } catch {
            return false;
        }
    }
    return false;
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