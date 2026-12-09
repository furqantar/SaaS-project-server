import "dotenv/config";
import app from "../src/app.js";
import connectDB from "../src/config/database.js";

// Vercel har request pe yeh function chalata hai — DB ek hi dafa jode
let dbReady;

export default async function handler(req, res) {
    if (!dbReady) dbReady = connectDB();
    await dbReady;
    return app(req, res);
}