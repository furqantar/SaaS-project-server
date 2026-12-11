import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import PDFDocument from "pdfkit";

// =======================
// Font code ke saath (assets/fonts) — Vercel/VPS pe system fonts na hon tab bhi likhai aaye
// =======================
const here = path.dirname(fileURLToPath(import.meta.url));
const FONT_DIRS = [path.join(process.cwd(), "assets", "fonts"), path.join(here, "..", "..", "assets", "fonts")];
let fontReady = false;
const loadFonts = () => {
    if (fontReady) return;
    fontReady = true;
    const dir = FONT_DIRS.find((d) => fs.existsSync(path.join(d, "DejaVuSans.ttf")));
    if (!dir) {
        console.log("⚠️ Report font (assets/fonts) nahi mila — system font use hoga");
        return;
    }
    GlobalFonts.registerFromPath(path.join(dir, "DejaVuSans.ttf"), "AppSans");
    GlobalFonts.registerFromPath(path.join(dir, "DejaVuSans-Bold.ttf"), "AppSansBold");
};

// =======================
// Report ko IMAGE (PNG) ya PDF mein badalna
// doc = { company, title, subtitle, width?, sections: [...] }
// sections:
//   { type: "stats", items: [[label, value], ...] }
//   { type: "table", heading, columns: [{ label, w, align }], rows: [[...]], max? }
//   { type: "bars",  heading, data: [{ label, value }] }
//   { type: "note",  text }
// =======================

const FONT = `"AppSans", "Segoe UI", "DejaVu Sans", "Noto Sans", "Liberation Sans", Arial, sans-serif`;
const C = {
    brand1: "#0EA47A",
    brand2: "#2946C8",
    text: "#0F172A",
    muted: "#64748B",
    line: "#E2E8F0",
    card: "#F1F5F9",
    head: "#1E293B",
    zebra: "#F8FAFC",
    bar: "#2563EB",
    barTop: "#0EA47A"
};

const stamp = () =>
    new Date().toLocaleString("en-GB", {
        timeZone: "Asia/Karachi",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true
    });

const compact = (n) => {
    const v = Math.round(Number(n) || 0);
    if (Math.abs(v) >= 1e7) return `${(v / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
    if (Math.abs(v) >= 1e5) return `${Math.round(v / 1e3)}k`;
    if (Math.abs(v) >= 1e3) return `${(v / 1e3).toFixed(1).replace(/\.0$/, "")}k`;
    return String(v);
};

const str = (v) => (v === null || v === undefined || v === "" ? "-" : String(v));

// =======================
// IMAGE (PNG)
// =======================
const font = (size, weight = "normal") =>
    weight === "normal" ? `${size}px ${FONT}` : `${size}px "AppSansBold", ${FONT.replace('"AppSans", ', "")}`;

const fit = (ctx, text, maxW) => {
    text = str(text);
    if (ctx.measureText(text).width <= maxW) return text;
    while (text.length > 1 && ctx.measureText(`${text}…`).width > maxW) text = text.slice(0, -1);
    return `${text}…`;
};

const wrap = (ctx, text, maxW) => {
    const lines = [];
    for (const para of str(text).split("\n")) {
        let cur = "";
        for (const word of para.split(" ")) {
            const next = cur ? `${cur} ${word}` : word;
            if (ctx.measureText(next).width > maxW && cur) {
                lines.push(cur);
                cur = word;
            } else cur = next;
        }
        lines.push(cur);
    }
    return lines;
};

const roundRect = (ctx, x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
};

// draw=false pe sirf height naapte hain, draw=true pe asal mein banate hain
function paint(ctx, doc, W, draw) {
    const P = 44;
    const CW = W - P * 2;
    let y = 0;

    if (draw) {
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, W, ctx.canvas.height);
    }

    // ---- Header ----
    const HH = doc.subtitle ? 196 : 160;
    if (draw) {
        const g = ctx.createLinearGradient(0, 0, W, HH);
        g.addColorStop(0, C.brand1);
        g.addColorStop(1, C.brand2);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, HH);
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.font = font(24, "600");
        ctx.fillText(fit(ctx, doc.company || "Inventory Copilot", CW), P, 58);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = font(44, "bold");
        ctx.fillText(fit(ctx, doc.title, CW), P, 116);
        if (doc.subtitle) {
            ctx.font = font(26);
            ctx.fillStyle = "rgba(255,255,255,0.92)";
            ctx.fillText(fit(ctx, doc.subtitle, CW), P, 162);
        }
    }
    y = HH + 34;

    const heading = (text) => {
        if (!text) return;
        if (draw) {
            ctx.fillStyle = C.text;
            ctx.font = font(30, "bold");
            ctx.fillText(fit(ctx, text, CW), P, y + 30);
        }
        y += 52;
    };

    for (const s of doc.sections || []) {
        if (s.type === "stats" && s.items?.length) {
            heading(s.heading);
            let cols = W >= 1000 ? 4 : 2;
            if (s.items.length === 3 || s.items.length === 6) cols = 3;
            cols = Math.min(cols, s.items.length);
            const gap = 16;
            const cw = (CW - gap * (cols - 1)) / cols;
            const ch = 112;
            s.items.forEach(([label, value], i) => {
                const cx = P + (i % cols) * (cw + gap);
                const cy = y + Math.floor(i / cols) * (ch + gap);
                if (!draw) return;
                ctx.fillStyle = C.card;
                roundRect(ctx, cx, cy, cw, ch, 18);
                ctx.fill();
                ctx.fillStyle = C.muted;
                ctx.font = font(22);
                ctx.fillText(fit(ctx, label, cw - 40), cx + 20, cy + 40);
                ctx.fillStyle = C.text;
                let size = 34;
                ctx.font = font(size, "bold");
                while (size > 20 && ctx.measureText(str(value)).width > cw - 40) {
                    size -= 2;
                    ctx.font = font(size, "bold");
                }
                ctx.fillText(fit(ctx, value, cw - 40), cx + 20, cy + 88);
            });
            y += Math.ceil(s.items.length / cols) * (ch + gap) + 22;
        }

        if (s.type === "table") {
            heading(s.heading);
            const max = s.max || 40;
            const rows = (s.rows || []).slice(0, max);
            const total = s.columns.reduce((t, c) => t + (c.w || 1), 0);
            const widths = s.columns.map((c) => ((c.w || 1) / total) * CW);
            const rh = 52;
            const cell = (text, i, x, yy, color, f) => {
                const col = s.columns[i];
                const w = widths[i];
                ctx.font = f;
                ctx.fillStyle = color;
                const t = fit(ctx, text, w - 24);
                const tw = ctx.measureText(t).width;
                const tx = col.align === "right" ? x + w - 12 - tw : col.align === "center" ? x + (w - tw) / 2 : x + 12;
                ctx.fillText(t, tx, yy + 34);
            };
            if (draw) {
                ctx.fillStyle = C.head;
                roundRect(ctx, P, y, CW, rh + 2, 12);
                ctx.fill();
                let x = P;
                s.columns.forEach((c, i) => {
                    cell(c.label, i, x, y, "#FFFFFF", font(22, "bold"));
                    x += widths[i];
                });
            }
            y += rh + 2;
            if (!rows.length) {
                if (draw) {
                    ctx.fillStyle = C.muted;
                    ctx.font = font(23);
                    ctx.fillText(s.empty || "Koi record nahi", P + 12, y + 36);
                }
                y += rh;
            }
            rows.forEach((r, ri) => {
                if (draw) {
                    if (ri % 2 === 1) {
                        ctx.fillStyle = C.zebra;
                        ctx.fillRect(P, y, CW, rh);
                    }
                    ctx.fillStyle = C.line;
                    ctx.fillRect(P, y + rh - 1, CW, 1);
                    let x = P;
                    r.forEach((v, i) => {
                        cell(v, i, x, y, C.text, font(23, s.columns[i].bold ? "bold" : "normal"));
                        x += widths[i];
                    });
                }
                y += rh;
            });
            if ((s.rows || []).length > max) {
                if (draw) {
                    ctx.fillStyle = C.muted;
                    ctx.font = font(21);
                    ctx.fillText(`...aur ${s.rows.length - max} (poori list PDF mein)`, P + 12, y + 32);
                }
                y += 46;
            }
            y += 28;
        }

        if (s.type === "bars" && s.data?.length) {
            heading(s.heading);
            const chartH = 300;
            const n = s.data.length;
            const maxV = Math.max(...s.data.map((d) => d.value || 0), 1);
            const slot = CW / n;
            const bw = Math.min(64, slot * 0.62);
            const every = Math.ceil(n / 12);
            if (draw) {
                ctx.fillStyle = C.line;
                for (let k = 0; k <= 4; k++) ctx.fillRect(P, y + 30 + (chartH * k) / 4, CW, 1);
                s.data.forEach((d, i) => {
                    const h = ((d.value || 0) / maxV) * chartH;
                    const bx = P + i * slot + (slot - bw) / 2;
                    const by = y + 30 + chartH - h;
                    if (h > 0) {
                        const g = ctx.createLinearGradient(0, by, 0, by + h);
                        g.addColorStop(0, C.barTop);
                        g.addColorStop(1, C.bar);
                        ctx.fillStyle = g;
                        roundRect(ctx, bx, by, bw, Math.max(h, 6), Math.min(10, bw / 2));
                        ctx.fill();
                    }
                    if (n <= 16 && d.value) {
                        ctx.fillStyle = C.text;
                        ctx.font = font(19, "bold");
                        const t = compact(d.value);
                        ctx.fillText(t, bx + bw / 2 - ctx.measureText(t).width / 2, by - 8);
                    }
                    if (i % every === 0) {
                        ctx.fillStyle = C.muted;
                        ctx.font = font(19);
                        const t = fit(ctx, d.label, slot * every - 4);
                        ctx.fillText(t, bx + bw / 2 - ctx.measureText(t).width / 2, y + 30 + chartH + 30);
                    }
                });
            }
            y += 30 + chartH + 64;
        }

        if (s.type === "note" && s.text) {
            ctx.font = font(24);
            const lines = wrap(ctx, s.text, CW - 40);
            const h = lines.length * 34 + 36;
            if (draw) {
                ctx.fillStyle = "#FFF7ED";
                roundRect(ctx, P, y, CW, h, 14);
                ctx.fill();
                ctx.fillStyle = "#9A3412";
                lines.forEach((l, i) => ctx.fillText(l, P + 20, y + 42 + i * 34));
            }
            y += h + 26;
        }
    }

    // ---- Footer ----
    if (draw) {
        ctx.fillStyle = C.line;
        ctx.fillRect(P, y, CW, 1);
        ctx.fillStyle = C.muted;
        ctx.font = font(20);
        ctx.fillText(`Inventory Copilot  |  Bana: ${stamp()}`, P, y + 40);
    }
    return y + 70;
}

export const renderImage = async (doc) => {
    loadFonts();
    const W = doc.width || 1080;
    const measure = createCanvas(W, 10).getContext("2d");
    const H = Math.ceil(paint(measure, doc, W, false));
    const canvas = createCanvas(W, H);
    paint(canvas.getContext("2d"), doc, W, true);
    return canvas.encode("png");
};

// =======================
// PDF (download / print ke liye)
// =======================
// Helvetica sirf English/Roman huroof chhapta hai — baqi hata do taake kachra na chhape
const clean = (v) => str(v).replace(/[^\x20-\x7E -ÿ–—•…]/g, "").trim() || "-";

export const renderPdf = (doc) =>
    new Promise((resolve, reject) => {
        const pdf = new PDFDocument({ size: "A4", margin: 40, bufferPages: true, info: { Title: clean(doc.title) } });
        const chunks = [];
        pdf.on("data", (c) => chunks.push(c));
        pdf.on("end", () => resolve(Buffer.concat(chunks)));
        pdf.on("error", reject);

        const L = 40;
        const R = pdf.page.width - 40;
        const CW = R - L;
        const bottom = () => pdf.page.height - 60;
        let y;

        // Header
        const grad = pdf.linearGradient(0, 0, pdf.page.width, 0);
        grad.stop(0, C.brand1).stop(1, C.brand2);
        pdf.rect(0, 0, pdf.page.width, 96).fill(grad);
        pdf.fillColor("#FFFFFF").font("Helvetica").fontSize(10).text(clean(doc.company || "Inventory Copilot"), L, 22, { width: CW });
        pdf.font("Helvetica-Bold").fontSize(20).text(clean(doc.title), L, 38, { width: CW, lineBreak: false, ellipsis: true });
        if (doc.subtitle) pdf.font("Helvetica").fontSize(11).text(clean(doc.subtitle), L, 66, { width: CW, lineBreak: false, ellipsis: true });
        y = 116;

        const ensure = (h) => {
            if (y + h > bottom()) {
                pdf.addPage();
                y = 40;
                return true;
            }
            return false;
        };
        const heading = (t) => {
            if (!t) return;
            ensure(40);
            pdf.fillColor(C.text).font("Helvetica-Bold").fontSize(13).text(clean(t), L, y);
            y += 22;
        };

        for (const s of doc.sections || []) {
            if (s.type === "stats" && s.items?.length) {
                heading(s.heading);
                const cols = s.items.length === 3 || s.items.length === 6 ? 3 : Math.min(4, s.items.length);
                const gap = 8;
                const cw = (CW - gap * (cols - 1)) / cols;
                const ch = 44;
                const rowsN = Math.ceil(s.items.length / cols);
                ensure(rowsN * (ch + gap));
                s.items.forEach(([label, value], i) => {
                    const x = L + (i % cols) * (cw + gap);
                    const yy = y + Math.floor(i / cols) * (ch + gap);
                    pdf.roundedRect(x, yy, cw, ch, 6).fill(C.card);
                    pdf.fillColor(C.muted).font("Helvetica").fontSize(8).text(clean(label), x + 8, yy + 8, { width: cw - 16, lineBreak: false, ellipsis: true });
                    pdf.fillColor(C.text).font("Helvetica-Bold").fontSize(12).text(clean(value), x + 8, yy + 22, { width: cw - 16, lineBreak: false, ellipsis: true });
                });
                y += rowsN * (ch + gap) + 10;
            }

            if (s.type === "table") {
                heading(s.heading);
                const total = s.columns.reduce((t, c) => t + (c.w || 1), 0);
                const widths = s.columns.map((c) => ((c.w || 1) / total) * CW);
                const rh = 20;
                const drawHead = () => {
                    pdf.rect(L, y, CW, rh).fill(C.head);
                    let x = L;
                    s.columns.forEach((c, i) => {
                        pdf.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(9)
                            .text(clean(c.label), x + 5, y + 6, { width: widths[i] - 10, align: c.align || "left", lineBreak: false, ellipsis: true });
                        x += widths[i];
                    });
                    y += rh;
                };
                ensure(rh * 3);
                drawHead();
                const rows = s.rows || [];
                if (!rows.length) {
                    pdf.fillColor(C.muted).font("Helvetica").fontSize(9).text(clean(s.empty || "Koi record nahi"), L + 5, y + 6);
                    y += rh;
                }
                rows.forEach((r, ri) => {
                    if (ensure(rh)) drawHead();
                    if (ri % 2 === 1) pdf.rect(L, y, CW, rh).fill(C.zebra);
                    let x = L;
                    r.forEach((v, i) => {
                        pdf.fillColor(C.text).font(s.columns[i].bold ? "Helvetica-Bold" : "Helvetica").fontSize(9)
                            .text(clean(v), x + 5, y + 6, { width: widths[i] - 10, align: s.columns[i].align || "left", lineBreak: false, ellipsis: true });
                        x += widths[i];
                    });
                    pdf.rect(L, y + rh - 0.5, CW, 0.5).fill(C.line);
                    y += rh;
                });
                y += 14;
            }

            if (s.type === "bars" && s.data?.length) {
                const chartH = 130;
                ensure(chartH + 60);
                heading(s.heading);
                const n = s.data.length;
                const maxV = Math.max(...s.data.map((d) => d.value || 0), 1);
                const slot = CW / n;
                const bw = Math.min(26, slot * 0.62);
                const every = Math.ceil(n / 12);
                const top = y + 12;
                for (let k = 0; k <= 4; k++) pdf.rect(L, top + (chartH * k) / 4, CW, 0.5).fill(C.line);
                s.data.forEach((d, i) => {
                    const h = ((d.value || 0) / maxV) * chartH;
                    const bx = L + i * slot + (slot - bw) / 2;
                    if (h > 0) pdf.roundedRect(bx, top + chartH - h, bw, Math.max(h, 2), Math.min(3, bw / 2)).fill(C.bar);
                    if (n <= 16 && d.value)
                        pdf.fillColor(C.text).font("Helvetica-Bold").fontSize(7).text(compact(d.value), bx - 10, top + chartH - h - 10, { width: bw + 20, align: "center" });
                    if (i % every === 0)
                        pdf.fillColor(C.muted).font("Helvetica").fontSize(7).text(clean(d.label), bx - 14, top + chartH + 5, { width: bw + 28, align: "center", lineBreak: false });
                });
                y = top + chartH + 28;
            }

            if (s.type === "note" && s.text) {
                pdf.font("Helvetica").fontSize(10);
                const h = pdf.heightOfString(clean(s.text), { width: CW - 20 }) + 16;
                ensure(h);
                pdf.roundedRect(L, y, CW, h, 6).fill("#FFF7ED");
                pdf.fillColor("#9A3412").text(clean(s.text), L + 10, y + 8, { width: CW - 20 });
                y += h + 12;
            }
        }

        // Har page ke neeche footer
        const range = pdf.bufferedPageRange();
        for (let i = 0; i < range.count; i++) {
            pdf.switchToPage(range.start + i);
            pdf.page.margins.bottom = 0; // warna footer likhte hi khali naya page ban jata hai
            pdf.fillColor(C.muted).font("Helvetica").fontSize(8)
                .text(`Inventory Copilot  |  Bana: ${stamp()}  |  Page ${i + 1}/${range.count}`, L, pdf.page.height - 40, { width: CW, align: "center", lineBreak: false });
        }
        pdf.end();
    });