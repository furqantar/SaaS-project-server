// .env sab se PEHLE load ho — "dotenv/config" import hote hi chal jata hai,
// is liye baaki files (app.js waghera) ko bhi .env ki values mil jaati hain
import "dotenv/config";

// Node pehle IPv4 se connect kare (IPv6 pe Google API atak jati hai)
import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first");

import app from "./src/app.js";
import connectDB from "./src/config/database.js";
import { restoreWhatsApp } from "./src/controllers/whatsapp.controllers.js";

const PORT = process.env.PORT || 7000;

// Database judne ke baad pehle se connected WhatsApp sessions wapis jodo
connectDB().then(() => {
    restoreWhatsApp().catch((err) => console.error("WhatsApp restore error:", err.message));
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});