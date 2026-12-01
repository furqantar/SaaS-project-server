import dotenv from "dotenv";
dotenv.config();
import app from "./src/app.js";
import connectDB from "./src/config/database.js";

const PORT = process.env.PORT || 7000;

connectDB();

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});

// NOTE: WhatsApp connections ab yahan automatically start nahi hoti —
// har company apne "POST /api/whatsapp/connect" endpoint call karke
// apna khud ka WhatsApp connect karti hai (multi-tenant, alag QR code har company ke liye)