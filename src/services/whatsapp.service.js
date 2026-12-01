import makeWASocket, { useMultiFileAuthState, DisconnectReason } from "baileys";
import { Boom } from "@hapi/boom";
import qrcode from "qrcode-terminal";
import pino from "pino";

// Har company ka apna alag connection yahan store hota hai — companyId ke against
// { companyId: { sock, ... } }
const connections = new Map();

// =======================
// CONNECT A COMPANY'S WHATSAPP (har company apna QR scan karke apna number jodegi)
// =======================
// companyId — kis company ke liye connect ho raha hai
// onMessageReceived(companyId, from, text, matchId) — jab message aaye to ye call hoga
// botName — jo naam WhatsApp pe display hona chahiye (jaise "Furqan Electronics Assistant")
export const connectCompanyWhatsApp = async (companyId, onMessageReceived, botName) => {
    // Har company ka apna alag folder — session mix nahi hongi
    const authFolder = `whatsapp_auth/${companyId}`;
    const { state, saveCreds } = await useMultiFileAuthState(authFolder);

    const sock = makeWASocket({
        auth: state,
        printQRInTerminal: false,
        logger: pino({ level: "silent" })
    });

    connections.set(companyId, sock);

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            console.log(`\n=== WhatsApp QR for company ${companyId} (isi company ke phone se scan karo) ===\n`);
            qrcode.generate(qr, { small: true });
        }

        if (connection === "close") {
            const shouldReconnect =
                new Boom(lastDisconnect?.error)?.output?.statusCode !== DisconnectReason.loggedOut;

            console.log(`WhatsApp (company ${companyId}) closed. Reconnecting:`, shouldReconnect);

            if (shouldReconnect) {
                connectCompanyWhatsApp(companyId, onMessageReceived, botName);
            } else {
                connections.delete(companyId);
            }
        } else if (connection === "open") {
            console.log(`✅ WhatsApp connected for company ${companyId}!`);

            // Connect hote hi WhatsApp profile ka naam set kar do — taake jab customer
            // message kare, unko phone number ki jagah ye naam dikhe.
            // NOTE: Thoda wait karna zaroori hai — turant connect hote hi app state
            // sync poora nahi hota, warna "App state key not present" error aata hai.
            if (botName) {
                setTimeout(async () => {
                    try {
                        await sock.updateProfileName(botName);
                        console.log(`WhatsApp display name set to: "${botName}"`);
                    } catch (err) {
                        console.error("Could not set WhatsApp display name (non-critical):", err.message);
                    }
                }, 5000); // 5 second wait
            }
        }
    });

    sock.ev.on("messages.upsert", async ({ messages }) => {
        const msg = messages[0];

        if (!msg.message || msg.key.fromMe) return;

        const from = msg.key.remoteJid;
        if (from.endsWith("@g.us")) return; // groups ignore

        const matchId = msg.key.remoteJidAlt || from;

        const text =
            msg.message.conversation ||
            msg.message.extendedTextMessage?.text ||
            "";

        if (text && onMessageReceived) {
            await onMessageReceived(companyId, from, text, matchId);
        }
    });

    return sock;
};

// =======================
// SEND MESSAGE (kis company ke connection se bhejna hai, wo batana zaroori hai)
// =======================
export const sendWhatsAppMessage = async (companyId, to, message) => {
    const sock = connections.get(companyId);
    if (!sock) {
        console.error(`WhatsApp not connected for company ${companyId}`);
        return;
    }
    await sock.sendMessage(to, { text: message });
};

// =======================
// CHECK IF A COMPANY IS ALREADY CONNECTED
// =======================
export const isCompanyConnected = (companyId) => {
    return connections.has(companyId);
};