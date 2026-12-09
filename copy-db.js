// Laptop wala MongoDB (saas_inventory_db) -> Atlas pe copy
// Chalane ka tareeqa (server folder mein):
//   node copy-db.js "mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/"
import mongoose from "mongoose";

const { MongoClient } = mongoose.mongo;

const SOURCE_URI = "mongodb://127.0.0.1:27017"; // laptop
const TARGET_URI = process.argv[2]; // Atlas
const DB_NAME = "saas_inventory_db";

if (!TARGET_URI || !TARGET_URI.startsWith("mongodb")) {
    console.log('❌ Atlas ki string do:  node copy-db.js "mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/"');
    process.exit(1);
}

const source = new MongoClient(SOURCE_URI);
const target = new MongoClient(TARGET_URI);

try {
    console.log("⏳ Laptop wale MongoDB se jud raha hoon...");
    await source.connect();
    console.log("⏳ Atlas se jud raha hoon...");
    await target.connect();

    const from = source.db(DB_NAME);
    const to = target.db(DB_NAME);

    const collections = await from.listCollections({}, { nameOnly: true }).toArray();
    if (!collections.length) {
        console.log(`❌ Laptop pe "${DB_NAME}" mein koi collection nahi mili`);
        process.exit(1);
    }

    let total = 0;
    for (const { name, type } of collections) {
        if (name.startsWith("system.") || type === "view") continue;

        // Dobara chalane pe duplicate na bane
        const already = await to.collection(name).countDocuments();
        if (already > 0) {
            console.log(`⏭️  ${name}: Atlas pe pehle se ${already} documents hain, chhod diya`);
            continue;
        }

        const docs = await from.collection(name).find().toArray();
        if (docs.length) await to.collection(name).insertMany(docs, { ordered: false });

        // Indexes bhi copy karo (unique SKU, phone waghera)
        const indexes = await from.collection(name).indexes();
        for (const idx of indexes) {
            if (idx.name === "_id_") continue;
            const { key, name: idxName, v, ns, ...options } = idx;
            await to
                .collection(name)
                .createIndex(key, { name: idxName, ...options })
                .catch((e) => console.log(`   ⚠️ index ${idxName}: ${e.message}`));
        }

        total += docs.length;
        console.log(`✅ ${name}: ${docs.length} documents`);
    }

    console.log(`\n🎉 Mukammal! Kul ${total} documents Atlas pe copy ho gaye (database: ${DB_NAME})`);
} catch (err) {
    console.error("❌ Masla:", err.message);
    if (/auth/i.test(err.message)) console.error("   Atlas ka username/password ghalat hai");
    if (/ECONNREFUSED.*27017/.test(err.message)) console.error("   Laptop wala MongoDB band hai — MongoDB service chalao");
    process.exitCode = 1;
} finally {
    await source.close().catch(() => {});
    await target.close().catch(() => {});
}