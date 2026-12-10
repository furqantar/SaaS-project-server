// Sab dates/reports Pakistan ke time se ("aaj" ka matlab Pakistan ka aaj) — sab se pehle
process.env.TZ = process.env.TZ || "Asia/Karachi";

// .env sab se PEHLE load ho — "dotenv/config" import hote hi chal jata hai,
// is liye baaki files (app.js waghera) ko bhi .env ki values mil jaati hain
import "dotenv/config";

// Node pehle IPv4 se connect kare (IPv6 pe Google API atak jati hai)
import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first");

import app from "./src/app.js";
import connectDB from "./src/config/database.js";
import { restoreWhatsApp } from "./src/controllers/whatsapp.controllers.js";
import { startWhatsAppScheduler } from "./src/services/waScheduler.services.js";

// Koi bhi bhoola hua error poora server na giraye — sirf log ho
process.on("unhandledRejection", (err) => {
    console.error("⚠️ Unhandled error (server chalta rahega):", err?.message || err);
});
process.on("uncaughtException", (err) => {
    console.error("⚠️ Uncaught error (server chalta rahega):", err?.message || err);
});

const PORT = process.env.PORT || 7000;

// Database judne ke baad: purane WhatsApp sessions wapis jodo + reports/alerts shuru
connectDB().then(() => {
    restoreWhatsApp().catch((err) => console.error("WhatsApp restore error:", err.message));
    startWhatsAppScheduler();
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});