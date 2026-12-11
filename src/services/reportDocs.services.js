import mongoose from "mongoose";
import Company from "../models/company.models.js";
import Product from "../models/product.models.js";
import Purchase from "../models/purchase.models.js";
import {
    resolveRange,
    getSalesForDates,
    getStaffPerformance,
    getLowStockProducts,
    getOutOfStockProducts,
    getCustomerCredit,
    getCustomerHistory,
    getBillDetails,
    getInventoryOverview,
    getSalesSummary
} from "./aiTools.services.js";
import { renderImage, renderPdf } from "./reportRender.services.js";

// =======================
// Dukaandar jo report maange — us ki IMAGE ya PDF file banao
// makeReportFile(companyId, { report, format, period, from, to, query })
// =======================

export const REPORT_TYPES = ["sales", "staff", "stock", "udhaar", "customer", "bill", "supplier", "summary"];

const DAY = 24 * 60 * 60 * 1000;
const oid = (id) => new mongoose.Types.ObjectId(String(id));
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const rs = (n) => `Rs ${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
const num = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");
const pkDay = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" }); // 2026-12-10
const nice = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });
const shortDay = (ymd) =>
    new Date(`${ymd}T12:00:00+05:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Karachi" });

const PERIOD_NAMES = {
    today: "Aaj",
    yesterday: "Kal",
    week: "Pichle 7 din",
    month: "Is mahine",
    last_month: "Pichla mahina",
    year: "Is saal",
    all: "Shuru se ab tak"
};

// period ya from/to se range + parhne wala label
export const rangeFor = ({ period, from, to } = {}, fallback = "today") => {
    const r = resolveRange({ period: from ? undefined : period || fallback, from, to });
    if (r.error) return r;
    const last = new Date(r.end.getTime() - 1);
    const a = nice(r.start);
    const b = nice(last);
    const dates = r.start.getTime() === 0 ? `${b} tak` : a === b ? a : `${a} - ${b}`;
    const name = from ? null : PERIOD_NAMES[r.label];
    return { ...r, text: name ? `${name} (${dates})` : dates, fromDay: pkDay(r.start), toDay: pkDay(last) };
};

// =======================
// DOC BANANE WALE (data -> doc) — alag rakhe hain taake test ho sakein
// =======================

// Har din ka hisaab — jis din sale nahi hui woh bhi 0 ke saath dikhe
const fillDays = (fromDay, toDay, daily = []) => {
    const map = new Map(daily.map((d) => [d.date, d]));
    const out = [];
    for (let t = new Date(`${fromDay}T12:00:00+05:00`).getTime(); pkDay(t) <= toDay && out.length < 40; t += DAY) {
        const k = pkDay(t);
        out.push(map.get(k) || { date: k, bills: 0, revenue_rs: 0 });
    }
    return out;
};

export const salesToDoc = (s, range) => {
    const sections = [
        {
            type: "stats",
            items: [
                ["Kul sale", rs(s.revenue_rs)],
                ["Bills", num(s.bills)],
                ["Average bill", rs(s.average_bill_rs)],
                ["Discount diya", rs(s.extra_discount_given_rs)],
                ["Cash", rs(s.by_payment_rs?.cash)],
                ["Card", rs(s.by_payment_rs?.card)],
                ["Online", rs(s.by_payment_rs?.online)],
                ["Cancel bills", num(s.cancelled_bills)]
            ]
        }
    ];

    if (!s.bills) sections.push({ type: "note", text: "Is muddat mein koi sale nahi hui." });

    if (s.daily && range.fromDay !== range.toDay) {
        const days = fillDays(range.fromDay, range.toDay, s.daily);
        sections.push({ type: "bars", heading: "Har din ki sale", data: days.map((d) => ({ label: shortDay(d.date), value: d.revenue_rs })) });
        sections.push({
            type: "table",
            heading: "Din ba din",
            columns: [{ label: "Din", w: 3 }, { label: "Bills", w: 1.5, align: "right" }, { label: "Sale", w: 2.5, align: "right", bold: true }],
            rows: days.map((d) => [shortDay(d.date), num(d.bills), rs(d.revenue_rs)]),
            max: 31
        });
    }

    if (s.best_sellers?.length) {
        sections.push({
            type: "table",
            heading: "Sab se zyada bikne wali cheezein",
            columns: [{ label: "#", w: 0.6 }, { label: "Product", w: 4 }, { label: "Units", w: 1.4, align: "right" }, { label: "Sale", w: 2.2, align: "right" }],
            rows: s.best_sellers.map((p, i) => [i + 1, p.name, num(p.units_sold), rs(p.revenue_rs)])
        });
    }

    return { title: "Sale Report", subtitle: range.text, sections, fileBase: "Sale-Report" };
};

export const staffToDoc = (data, range) => ({
    title: "Staff Report",
    subtitle: range.text,
    fileBase: "Staff-Report",
    sections: data.staff?.length
        ? [
              { type: "bars", heading: "Kis ne kitna becha", data: data.staff.map((s) => ({ label: s.name, value: s.revenue_rs })) },
              {
                  type: "table",
                  columns: [
                      { label: "Naam", w: 3, bold: true },
                      { label: "Role", w: 1.8 },
                      { label: "Bills", w: 1.2, align: "right" },
                      { label: "Sale", w: 2.2, align: "right" },
                      { label: "Discount", w: 2, align: "right" },
                      { label: "Cancel", w: 1.2, align: "right" }
                  ],
                  rows: data.staff.map((s) => [s.name, s.role, num(s.bills), rs(s.revenue_rs), rs(s.discount_given_rs), num(s.cancelled_bills)])
              }
          ]
        : [{ type: "note", text: "Is muddat mein kisi ne sale nahi ki." }]
});

export const stockToDoc = (low, out) => ({
    title: "Stock Alert",
    subtitle: `${nice(new Date())} tak`,
    fileBase: "Stock-Alert",
    sections:
        !low.count && !out.count
            ? [{ type: "note", text: "Stock theek hai — koi cheez khatam nahi ho rahi." }]
            : [
                  { type: "stats", items: [["Bilkul khatam", num(out.count)], ["Khatam hone wale", num(low.count)]] },
                  {
                      type: "table",
                      heading: "Khatam hone wale (kya mangwana hai)",
                      columns: [
                          { label: "Product", w: 3.5, bold: true },
                          { label: "Bache", w: 1.2, align: "right" },
                          { label: "Mangwayein", w: 1.8, align: "right" },
                          { label: "Supplier", w: 3.5 }
                      ],
                      rows: low.products.map((p) => [p.name, num(p.stock), num(p.suggested_order_qty), p.supplier]),
                      empty: "Koi nahi"
                  },
                  {
                      type: "table",
                      heading: "Bilkul khatam",
                      columns: [{ label: "Product", w: 4, bold: true }, { label: "Supplier", w: 4 }],
                      rows: out.products.map((p) => [p.name, p.supplier]),
                      empty: "Koi nahi"
                  }
              ]
});

export const udhaarToDoc = (credit) => ({
    title: "Udhaar ki List",
    subtitle: `${nice(new Date())} tak`,
    fileBase: "Udhaar-List",
    sections: credit.customers_with_credit
        ? [
              { type: "stats", items: [["Kul udhaar baqi", rs(credit.total_credit_rs)], ["Customers", num(credit.customers_with_credit)]] },
              {
                  type: "table",
                  columns: [{ label: "#", w: 0.6 }, { label: "Customer", w: 3.5, bold: true }, { label: "Phone", w: 2.4 }, { label: "Udhaar", w: 2.2, align: "right", bold: true }],
                  rows: credit.customers.map((c, i) => [i + 1, c.name, c.phone, rs(c.owes_rs)])
              }
          ]
        : [{ type: "note", text: "Kisi customer pe udhaar baqi nahi." }]
});

export const customerToDoc = (h) => ({
    title: h.name,
    subtitle: `Customer ki history${h.phone ? ` — ${h.phone}` : ""}`,
    fileBase: `Customer-${String(h.name).replace(/[^\w]+/g, "-")}`,
    sections: [
        {
            type: "stats",
            items: [
                ["Udhaar baqi", rs(h.udhaar_baqi_rs)],
                ["Kul khareedari", rs(h.total_spent_rs)],
                ["Kul bills", num(h.total_bills)],
                ["Aakhri dafa", h.last_visit || "-"]
            ]
        },
        {
            type: "table",
            heading: "Aakhri bills",
            columns: [
                { label: "Bill", w: 1.4, bold: true },
                { label: "Tareekh", w: 2.6 },
                { label: "Cheezein", w: 4 },
                { label: "Amount", w: 1.8, align: "right" }
            ],
            rows: (h.recent_bills || []).map((b) => [b.bill_no, b.date, b.items + (b.status === "cancelled" ? " (cancel)" : ""), rs(b.amount_rs)]),
            empty: "Koi bill nahi"
        },
        ...(h.most_bought?.length
            ? [
                  {
                      type: "table",
                      heading: "Sab se zyada kya leta hai",
                      columns: [{ label: "Product", w: 5 }, { label: "Kul units", w: 2, align: "right" }],
                      rows: h.most_bought.map((p) => [p.name, num(p.qty)])
                  }
              ]
            : []),
        ...(h.khata_entries?.length
            ? [
                  {
                      type: "table",
                      heading: "Khata (udhaar / payment)",
                      columns: [
                          { label: "Tareekh", w: 2.6 },
                          { label: "Kya hua", w: 2 },
                          { label: "Amount", w: 1.8, align: "right" },
                          { label: "Baad mein baqi", w: 2.2, align: "right" }
                      ],
                      rows: h.khata_entries.map((k) => [k.date, k.type, rs(k.amount_rs), rs(k.balance_after_rs)])
                  }
              ]
            : [])
    ]
});

// Bill — chhapi hui raseed jaisa (patla)
export const billToDoc = (b) => ({
    title: `Bill #${b.bill_no}`,
    subtitle: b.date,
    width: 760,
    fileBase: `Bill-${b.bill_no}`,
    sections: [
        {
            type: "table",
            columns: [{ label: "Tafseel", w: 2 }, { label: "Maloomat", w: 4, bold: true }],
            rows: [
                ["Customer", b.customer],
                ["Cashier", b.sold_by || "-"],
                ["Payment", String(b.payment || "-").toUpperCase()],
                ["Status", b.status === "cancelled" ? "CANCEL" : "Mukammal"]
            ]
        },
        {
            type: "table",
            heading: "Cheezein",
            columns: [
                { label: "Cheez", w: 4, bold: true },
                { label: "Qty", w: 1, align: "right" },
                { label: "Rate", w: 1.8, align: "right" },
                { label: "Total", w: 2, align: "right" }
            ],
            rows: b.items.map((i) => [i.product, num(i.qty), rs(i.price_rs), rs(i.line_total_rs)])
        },
        {
            type: "stats",
            items: [
                ["Total", rs(b.total_rs)],
                ["Discount", rs(b.extra_discount_rs)],
                ["Final", rs(b.final_rs)],
                ["Items", num(b.items.reduce((t, i) => t + (i.qty || 0), 0))]
            ]
        },
        ...(b.status === "cancelled" ? [{ type: "note", text: "Yeh bill cancel ho chuka hai." }] : [])
    ]
});

export const supplierToDoc = (d, range) => ({
    title: d.name,
    subtitle: `Supplier report — ${range.text}`,
    fileBase: `Supplier-${String(d.name).replace(/[^\w]+/g, "-")}`,
    sections: [
        {
            type: "stats",
            items: [
                ["Maal aaya (received)", rs(d.received_rs)],
                ["Orders aaye", num(d.received_count)],
                ["Pending orders", `${num(d.pending_count)} (${rs(d.pending_rs)})`],
                ["Is ke products", num(d.products.length)]
            ]
        },
        ...(d.phone ? [{ type: "note", text: `Phone: ${d.phone}` }] : []),
        {
            type: "table",
            heading: "Purchases",
            columns: [
                { label: "Tareekh", w: 2 },
                { label: "Status", w: 1.6 },
                { label: "Cheezein", w: 4.4 },
                { label: "Amount", w: 2, align: "right", bold: true }
            ],
            rows: d.purchases.map((p) => [p.date, p.status, p.items, rs(p.amount_rs)]),
            empty: "Is muddat mein koi purchase nahi"
        },
        ...(d.top_items.length
            ? [
                  {
                      type: "table",
                      heading: "Is se kya kya liya",
                      columns: [
                          { label: "Product", w: 4, bold: true },
                          { label: "Units", w: 1.4, align: "right" },
                          { label: "Avg rate", w: 2, align: "right" },
                          { label: "Kul", w: 2, align: "right" }
                      ],
                      rows: d.top_items.map((i) => [i.name, num(i.qty), rs(i.avg_cost_rs), rs(i.total_rs)])
                  }
              ]
            : []),
        {
            type: "table",
            heading: "Is ke products ka stock",
            columns: [{ label: "Product", w: 4.5 }, { label: "Stock", w: 1.5, align: "right", bold: true }, { label: "Haal", w: 2 }],
            rows: d.products.map((p) => [p.name, num(p.stock), p.stock <= 0 ? "Khatam" : p.stock <= p.alert ? "Kam hai" : "Theek"]),
            empty: "Is supplier ka koi product nahi"
        },
        { type: "note", text: "Supplier ko kitni payment di ya baqi hai, yeh system mein save nahi hota — sirf purchases ka hisaab hai." }
    ]
});

export const allSuppliersToDoc = (rows, range) => ({
    title: "Suppliers Report",
    subtitle: range.text,
    fileBase: "Suppliers-Report",
    sections: rows.length
        ? [
              { type: "bars", heading: "Kis se kitna maal liya", data: rows.slice(0, 12).map((r) => ({ label: r.name, value: r.received_rs })) },
              {
                  type: "table",
                  columns: [
                      { label: "Supplier", w: 3.5, bold: true },
                      { label: "Orders", w: 1.3, align: "right" },
                      { label: "Received", w: 2.2, align: "right" },
                      { label: "Pending", w: 2.2, align: "right" }
                  ],
                  rows: rows.map((r) => [r.name, num(r.orders), rs(r.received_rs), rs(r.pending_rs)])
              }
          ]
        : [{ type: "note", text: "Is muddat mein kisi supplier se purchase nahi hui." }]
});

export const summaryToDoc = (inv, month, credit, pending) => ({
    title: "Dukaan ka Khulasa",
    subtitle: nice(new Date()),
    fileBase: "Dukaan-Khulasa",
    sections: [
        {
            type: "stats",
            heading: "Stock",
            items: [
                ["Products", num(inv.total_products)],
                ["Stock units", num(inv.total_units_in_stock)],
                ["Stock ki qeemat", rs(inv.stock_value_rs)],
                ["Categories", num(inv.categories)],
                ["Low stock", num(inv.low_stock_products)],
                ["Khatam", num(inv.out_of_stock_products)]
            ]
        },
        {
            type: "stats",
            heading: "Is mahine",
            items: [
                ["Sale", rs(month.revenue_rs)],
                ["Bills", num(month.bills)],
                ["Pichle mahine se", month.previous_period ? `${month.previous_period.change_percent > 0 ? "+" : ""}${month.previous_period.change_percent}%` : "-"],
                ["Kul udhaar baqi", rs(credit.total_credit_rs)],
                ["Udhaar wale customers", num(credit.customers_with_credit)],
                ["Pending purchases", num(pending)]
            ]
        }
    ]
});

// =======================
// DATA NIKALNA (supplier ka — aiTools mein nahi tha)
// =======================
const model = (name) => mongoose.model(name); // server start pe sab models register ho chuke hote hain

export const supplierData = async (companyId, query, range) => {
    const Supplier = model("Supplier");
    const rx = { $regex: escapeRegex(String(query).trim().slice(0, 60)), $options: "i" };
    const matches = await Supplier.find({ company: companyId, supplier_name: rx }).limit(8);
    if (!matches.length) return { error: `"${query}" naam ka koi supplier nahi mila` };
    const exact = matches.find((s) => s.supplier_name.toLowerCase() === String(query).trim().toLowerCase());
    if (!exact && matches.length > 1) return { error: `Kai suppliers mile: ${matches.map((s) => s.supplier_name).join(", ")} — kaunsa?` };
    const sup = exact || matches[0];

    const dateMatch = { $gte: range.start, $lt: range.end };
    const purchases = await Purchase.find({ company: companyId, supplier: sup._id, purchase_date: dateMatch }).sort({ purchase_date: -1 }).limit(60);

    let PurchaseItem = null;
    try {
        PurchaseItem = model("PurchaseItem");
    } catch {
        /* model nahi mila — items ke baghair chalao */
    }
    const items = PurchaseItem
        ? await PurchaseItem.find({ purchase: { $in: purchases.map((p) => p._id) } }).populate("product", "product_name")
        : [];

    const top = new Map();
    for (const i of items) {
        const pur = purchases.find((p) => String(p._id) === String(i.purchase));
        if (pur?.status !== "received") continue;
        const k = String(i.product?._id || i.product);
        const t = top.get(k) || { name: i.product?.product_name || "Product", qty: 0, total: 0 };
        t.qty += i.quantity || 0;
        t.total += i.subtotal || 0;
        top.set(k, t);
    }

    const products = await Product.find({ company: companyId, supplier: sup._id, isActive: true }).sort({ stock_quantity: 1 }).limit(40);
    const sum = (st) => purchases.filter((p) => p.status === st).reduce((t, p) => t + (p.total_amount || 0), 0);
    const statusName = { received: "Aa gaya", pending: "Pending", cancelled: "Cancel" };

    return {
        name: sup.supplier_name,
        phone: sup.phone || null,
        received_rs: sum("received"),
        received_count: purchases.filter((p) => p.status === "received").length,
        pending_rs: sum("pending"),
        pending_count: purchases.filter((p) => p.status === "pending").length,
        purchases: purchases.map((p) => ({
            date: nice(p.purchase_date),
            status: statusName[p.status] || p.status,
            amount_rs: p.total_amount,
            items:
                items
                    .filter((i) => String(i.purchase) === String(p._id))
                    .map((i) => `${i.product?.product_name || "Product"} x${i.quantity}`)
                    .join(", ") || "-"
        })),
        top_items: [...top.values()]
            .sort((a, b) => b.total - a.total)
            .slice(0, 15)
            .map((t) => ({ name: t.name, qty: t.qty, total_rs: t.total, avg_cost_rs: t.qty ? t.total / t.qty : 0 })),
        products: products.map((p) => ({ name: p.product_name, stock: p.stock_quantity, alert: p.low_stock_alert }))
    };
};

const allSuppliersData = async (companyId, range) => {
    const rows = await Purchase.aggregate([
        { $match: { company: oid(companyId), purchase_date: { $gte: range.start, $lt: range.end }, status: { $ne: "cancelled" } } },
        {
            $group: {
                _id: "$supplier",
                orders: { $sum: 1 },
                received: { $sum: { $cond: [{ $eq: ["$status", "received"] }, "$total_amount", 0] } },
                pending: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, "$total_amount", 0] } }
            }
        },
        { $sort: { received: -1 } },
        { $limit: 40 }
    ]);
    const sups = await model("Supplier").find({ _id: { $in: rows.map((r) => r._id) } }).select("supplier_name");
    return rows.map((r) => ({
        name: sups.find((s) => String(s._id) === String(r._id))?.supplier_name || "Purana supplier",
        orders: r.orders,
        received_rs: r.received,
        pending_rs: r.pending
    }));
};

// =======================
// MAIN — file banao
// returns { file: { buffer, fileName, mimetype, kind, caption } } ya { error }
// =======================
export const makeReportFile = async (companyId, { report = "sales", format = "image", period, from, to, query } = {}) => {
    const type = REPORT_TYPES.includes(report) ? report : "sales";
    const asPdf = String(format).toLowerCase() === "pdf";
    let doc;

    if (type === "sales") {
        const range = rangeFor({ period: period === "all" ? "year" : period, from, to });
        if (range.error) return range;
        const s = await getSalesForDates(companyId, range.fromDay, range.toDay);
        if (s.error) return s;
        doc = salesToDoc(s, range);
    } else if (type === "staff") {
        const range = rangeFor({ period, from, to });
        if (range.error) return range;
        const data = await getStaffPerformance(companyId, { period: from ? undefined : period || "today", from, to });
        if (data.error) return data;
        doc = staffToDoc(data, range);
    } else if (type === "stock") {
        const [low, out] = await Promise.all([getLowStockProducts(companyId), getOutOfStockProducts(companyId)]);
        doc = stockToDoc(low, out);
    } else if (type === "udhaar") {
        doc = udhaarToDoc(await getCustomerCredit(companyId));
    } else if (type === "customer") {
        if (!query) return { error: "Kis customer ki report? Naam ya phone batayein" };
        const h = await getCustomerHistory(companyId, query);
        if (h.error) return h;
        if (h.matches) return { error: `Kai customers mile: ${h.matches.map((m) => m.name).join(", ")} — kaunsa?` };
        if (!h.name) return { error: h.message || "Customer nahi mila" };
        doc = customerToDoc(h);
    } else if (type === "bill") {
        const b = await getBillDetails(companyId, query || "last");
        if (b.error) return b;
        if (!b.bill_no) return { error: b.message || "Bill nahi mila" };
        doc = billToDoc(b);
    } else if (type === "supplier") {
        const range = rangeFor({ period, from, to }, "month");
        if (range.error) return range;
        if (query) {
            const d = await supplierData(companyId, query, range);
            if (d.error) return d;
            doc = supplierToDoc(d, range);
        } else {
            doc = allSuppliersToDoc(await allSuppliersData(companyId, range), range);
        }
    } else if (type === "summary") {
        const [inv, month, credit, pending] = await Promise.all([
            getInventoryOverview(companyId),
            getSalesSummary(companyId, "month"),
            getCustomerCredit(companyId),
            Purchase.countDocuments({ company: companyId, status: "pending" })
        ]);
        doc = summaryToDoc(inv, month, credit, pending);
    }

    const company = await Company.findById(companyId).select("company_name");
    doc.company = company?.company_name || "Inventory Copilot";

    const day = pkDay(new Date());
    if (asPdf) {
        return {
            file: {
                buffer: await renderPdf(doc),
                fileName: `${doc.fileBase}-${day}.pdf`,
                mimetype: "application/pdf",
                kind: "document",
                caption: `${doc.title}${doc.subtitle ? ` — ${doc.subtitle}` : ""}`
            }
        };
    }
    return {
        file: {
            buffer: await renderImage(doc),
            fileName: `${doc.fileBase}-${day}.png`,
            mimetype: "image/png",
            kind: "image",
            caption: `${doc.title}${doc.subtitle ? ` — ${doc.subtitle}` : ""}`
        }
    };
};