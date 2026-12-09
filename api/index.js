import "dotenv/config";

let appPromise;

async function loadApp() {
    // Agar koi file server band karne ki koshish kare to crash ke bajaye error dikhao
    process.exit = (code) => {
        throw new Error(`process.exit(${code}) call hua — aksar MONGO_URI ghalat hone se`);
    };

    const { default: app } = await import("../src/app.js");
    const { default: connectDB } = await import("../src/config/database.js");
    await connectDB();
    return app;
}

export default async function handler(req, res) {
    try {
        if (!appPromise) appPromise = loadApp();
        const app = await appPromise;
        return app(req, res);
    } catch (err) {
        appPromise = undefined;
        console.error("Startup error:", err);
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(
            JSON.stringify({
                success: false,
                message: "Server start nahi hua",
                error: err.message,
                where: String(err.stack || "").split("\n").slice(0, 5)
            })
        );
    }
}