import "dotenv/config";

const uri = process.env.MONGO_URI || "NAHI MILA";
console.log("MONGO_URI =", uri.replace(/\/\/([^:@/]+):([^@]*)@/, "//$1:****@"));