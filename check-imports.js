// Har import ka naam asal file se bilkul match karta hai ya nahi (chhote/bade huroof samait)
// Chalao (server folder mein):  node check-imports.js
import fs from "fs";
import path from "path";

const ROOT = process.cwd();
const START = ["src", "api", "server.js"];
const IMPORT_RE = /(?:from\s*|import\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+)["']/g;

const walk = (p, out = []) => {
    if (!fs.existsSync(p)) return out;
    const st = fs.statSync(p);
    if (st.isFile()) {
        if (/\.(m?js)$/.test(p)) out.push(p);
        return out;
    }
    for (const name of fs.readdirSync(p)) {
        if (name === "node_modules" || name.startsWith(".")) continue;
        walk(path.join(p, name), out);
    }
    return out;
};

// Path ka har hissa exact naam ke saath mojood hai?
const checkExact = (target) => {
    const rel = path.relative(ROOT, target);
    const parts = rel.split(path.sep);
    let dir = ROOT;
    const fixed = [];
    for (const part of parts) {
        if (!fs.existsSync(dir)) return { ok: false, missing: true };
        const names = fs.readdirSync(dir);
        if (names.includes(part)) {
            fixed.push(part);
            dir = path.join(dir, part);
            continue;
        }
        const ci = names.find((n) => n.toLowerCase() === part.toLowerCase());
        if (!ci) return { ok: false, missing: true };
        fixed.push(ci);
        dir = path.join(dir, ci);
        return { ok: false, wrongCase: true, actual: fixed.concat(parts.slice(fixed.length)).join("/") };
    }
    return { ok: true };
};

const files = START.flatMap((s) => walk(path.join(ROOT, s)));
let problems = 0;

for (const file of files) {
    const code = fs.readFileSync(file, "utf8");
    for (const m of code.matchAll(IMPORT_RE)) {
        const spec = m[1];
        const target = path.resolve(path.dirname(file), spec);
        const res = checkExact(target);
        if (res.ok) continue;
        problems++;
        const where = path.relative(ROOT, file).split(path.sep).join("/");
        if (res.wrongCase) {
            const correct = path
                .relative(path.dirname(file), path.join(ROOT, res.actual))
                .split(path.sep)
                .join("/");
            const fix = correct.startsWith(".") ? correct : `./${correct}`;
            console.log(`❌ ${where}\n   likha hai: "${spec}"\n   hona chahiye: "${fix}"\n`);
        } else {
            console.log(`❌ ${where}\n   "${spec}" — yeh file mili hi nahi\n`);
        }
    }
}

console.log(problems ? `⚠️  ${problems} masle mile. Upar wali lines theek karo.` : `✅ Saari imports theek hain (${files.length} files check hui)`);