process.env.TZ = process.env.TZ || "Asia/Karachi";

import "dotenv/config";

let appPromise;
const recent = []; // aakhri errors/logs — browser mein dikhane ke liye

const keep = (fn) => (...args) => {
    recent.push(args.map((a) => (a instanceof Error ? a.message : String(a))).join(" ").slice(0, 300));
    if (recent.length > 8) recent.shift();
    fn(...args);
};
console.error = keep(console.error.bind(console));
console.log = keep(console.log.bind(console));

// MONGO_URI dikhao lekin password chhupa ke
const safeUri = () => {
    const u = process.env.MONGO_URI;
    if (!u) return "❌ MONGO_URI Vercel pe set NAHI hai";
    return u.replace(/\/\/([^:@/]+):([^@]*)@/, "//$1:****@");
};

async function loadApp() {
    const realExit = process.exit;
    process.exit = (code) => {
        throw new Error(`process.exit(${code}) — database se connect nahi hua`);
    };
    try {
        const { default: app } = await import("../src/app.js");
        const { default: connectDB } = await import("../src/config/database.js");
        await connectDB();
        return app;
    } finally {
        process.exit = realExit;
    }
}

export default async function handler(req, res) {
    try {
        if (!appPromise) appPromise = loadApp();
        const app = await appPromise;
        return app(req, res);
    } catch (err) {
        appPromise = undefined;
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(
            JSON.stringify(
                {
                    success: false,
                    message: "Server start nahi hua",
                    error: err.message,
                    mongo_uri: safeUri(),
                    logs: recent
                },
                null,
                2
            )
        );
    }
}