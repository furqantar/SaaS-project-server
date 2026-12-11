import OpenAI from "openai";
import {
    PERIODS,
    getInventoryOverview,
    searchProducts,
    getLowStockProducts,
    getOutOfStockProducts,
    getSalesSummary,
    getBestSellingProducts,
    getSlowMovingProducts,
    getCustomerCredit,
    getTopCustomers,
    getRegularCustomers,
    getSalesForDates,
    getStaffPerformance,
    getCustomerHistory,
    getBillDetails,
    getPurchasesSummary,
    getCategorySummary
} from "./aiTools.services.js";
import { makeReportFile, REPORT_TYPES, rangeFor, supplierData } from "./reportDocs.services.js";

// AI provider .env se chuna jata hai (jis ki key mojood ho, pehle wahi):
// 1) OPENROUTER_API_KEY  2) GEMINI_API_KEY  3) GROQ_API_KEY
// Teeno OpenAI jaisa format samajhte hain, is liye baqi code ek hi hai.
const PROVIDERS = {
    openrouter: {
        key: () => process.env.OPENROUTER_API_KEY,
        baseURL: "https://openrouter.ai/api/v1",
        model: "openai/gpt-oss-120b:free"
    },
    gemini: {
        key: () => process.env.GEMINI_API_KEY,
        baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
        model: "gemini-flash-lite-latest" // tez aur kam rush — sale/stock ke sawalon ke liye kaafi
    },
    groq: {
        key: () => process.env.GROQ_API_KEY,
        baseURL: "https://api.groq.com/openai/v1",
        model: "openai/gpt-oss-120b"
    }
};

const getProviderName = () => Object.keys(PROVIDERS).find((p) => PROVIDERS[p].key()) || null;

const useGemini = () => getProviderName() === "gemini";

// .env ka AI_MODEL sirf tab lo jab woh isi provider ka ho — warna default sahi model
const getModel = () => {
    const provider = getProviderName();
    const custom = (process.env.AI_MODEL || "").trim();
    const fits =
        custom &&
        (provider !== "gemini" || custom.startsWith("gemini")) &&
        (provider === "openrouter" || !custom.endsWith(":free"));
    return fits ? custom : PROVIDERS[provider].model;
};

// Pehla model masroof (503/429) ya dheema ho to yeh backup models try karo
const BACKUP_MODELS = {
    gemini: ["gemini-flash-latest"],
    openrouter: [],
    groq: ["llama-3.3-70b-versatile"]
};

const isBusyError = (err) =>
    [429, 500, 502, 503, 504].includes(err?.status) || /timed? ?out|timeout|overloaded|high demand/i.test(err?.message || "");

const createWithFallback = async (client, request) => {
    const provider = getProviderName();
    const models = [request.model, ...(BACKUP_MODELS[provider] || [])].filter((m, i, arr) => m && arr.indexOf(m) === i);
    let lastErr;
    // 2 chakkar: pehle sab models, phir 3 second ruk kar dobara (rush aksar foran utar jata hai)
    for (let round = 0; round < 2; round++) {
        if (round > 0) await new Promise((r) => setTimeout(r, 3000));
        for (const model of models) {
            try {
                return await client.chat.completions.create({ ...request, model });
            } catch (err) {
                lastErr = err;
                if (!isBusyError(err)) throw err;
                console.log(`AI model "${model}" abhi masroof hai (${err?.status || err?.message}) — agla try kar raha hoon`);
            }
        }
    }
    throw lastErr;
};

const getClient = () => {
    const p = PROVIDERS[getProviderName()];
    return new OpenAI({
        apiKey: p.key(),
        baseURL: p.baseURL,
        timeout: 45000, // ek model pe 45 second, phir backup model
        maxRetries: 0, // retry khud karte hain (backup model se) — warna intezar dugna ho jata hai
        defaultHeaders: getProviderName() === "openrouter" ? { "X-Title": "Inventory Copilot" } : undefined
    });
};

const MAX_MESSAGE = 1000;
const MAX_HISTORY = 10;

const periodParam = (description) => ({
    type: "string",
    enum: PERIODS,
    description: `${description} — today, yesterday, week (pichle 7 din), month (is mahine), last_month, year, all`
});

const fn = (name, description, properties = {}, required = []) => ({
    type: "function",
    function: { name, description, parameters: { type: "object", properties, required } }
});

const tools = [
    fn("get_inventory_overview", "Poori dukaan ka khulasa: kitne products, kitne units, stock ki kul qeemat, kitne low/out of stock. 'Dukaan ka haal', 'overview', 'summary' ke liye."),
    fn(
        "search_products",
        "Kisi khaas product ya category ka stock, price, discount, dukaan mein jagah (shelf/row) aur supplier dhoondo. 'iPhone kitne hain', 'cover ki price', 'charger kahan rakha hai' waghera.",
        { query: { type: "string", description: "Product ka naam, SKU ya category ka naam" } },
        ["query"]
    ),
    fn("get_low_stock_products", "Woh products jin ka stock alert limit tak aa gaya hai (lekin 0 nahi), supplier aur kitna mangwana chahiye ke saath. 'Kya mangwana hai', 'low stock', 'kya khatam ho raha hai'."),
    fn("get_out_of_stock_products", "Woh products jin ka stock bilkul 0 hai, supplier ke saath."),
    fn("get_sales_summary", "Kisi period ki sale: bills, revenue, average bill, discount, cash/card/online, aur pichle period se muqabla (% change).", { period: periodParam("Kaunsa period") }, ["period"]),
    fn(
        "get_best_selling_products",
        "Sab se zyada bikne wale products (units ke hisaab se), bacha hua stock ke saath.",
        { period: periodParam("Kaunsa period"), limit: { type: "number", description: "Kitne products, default 5" } },
        ["period"]
    ),
    fn(
        "get_slow_moving_products",
        "Woh products jo stock mein pade hain lekin itne din se ek bhi nahi bike — paisa phansa hua hai.",
        { days: { type: "number", description: "Kitne din se nahi bike, default 30" } }
    ),
    fn("get_customer_credit", "Kin customers pe udhaar baqi hai aur kul kitna udhaar hai."),
    fn(
        "get_top_customers",
        "Sab se zyada khareedari karne wale customers.",
        { period: periodParam("Kaunsa period"), limit: { type: "number", description: "Kitne customers, default 5" } },
        ["period"]
    ),
    fn(
        "get_regular_customers",
        "Regular customers — kaun roz ya baar baar aata hai, kitne din aaya, kitne bills aur kitna kharch kiya, aakhri dafa kab aaya. 'Kaun roz aata hai', 'pakke customers', 'daily customers'.",
        { days: { type: "number", description: "Pichle kitne din dekhne hain, default 30" } }
    ),
    fn(
        "get_sales_for_dates",
        "Kisi KHAAS tareekh ya tareekhon ki sale: '15 November ki sale', '1 se 10 December tak', 'pichle Jummay ki sale'. Bills, revenue, best sellers aur har din ka hisaab. Tareekhein YYYY-MM-DD mein do — aaj ki tareekh system prompt mein hai, us se hisaab lagao.",
        {
            from: { type: "string", description: "Shuru ki tareekh YYYY-MM-DD" },
            to: { type: "string", description: "Aakhri tareekh YYYY-MM-DD (ek din ho to from jaisi ya khali)" }
        },
        ["from"]
    ),
    fn(
        "get_staff_performance",
        "Staff/cashier report: kis ne kitne bills banaye, kitna becha, kitna discount diya, kitne bills cancel kiye. 'Kis cashier ne sab se zyada becha', 'staff ki report'. Period ya from/to tareekhein do.",
        {
            period: periodParam("Kaunsa period (agar tareekhein na hon)"),
            from: { type: "string", description: "Shuru ki tareekh YYYY-MM-DD (optional)" },
            to: { type: "string", description: "Aakhri tareekh YYYY-MM-DD (optional)" }
        }
    ),
    fn(
        "get_customer_history",
        "Ek customer ki poori history: kitna udhaar baqi, kul kitna khareeda, kab kab aaya, aakhri bills aur un mein kya liya, sab se zyada kya leta hai, khata (udhaar/payment) ki entries. 'Bilal ne kya khareeda', 'Bilal ka khata dikhao', 'Ali kab aaya tha'.",
        { query: { type: "string", description: "Customer ka naam ya phone" } },
        ["query"]
    ),
    fn(
        "get_bill_details",
        "Ek bill ki poori tafseel: items, qeemat, discount, payment, customer, kis ne banaya. Bill number (receipt pe ID ke aakhri huroof) do, ya 'last' aakhri bill ke liye.",
        { bill: { type: "string", description: "Bill number ya 'last'" } },
        ["bill"]
    ),
    fn("get_purchases_summary", "Supplier se khareedari ka hisaab aur pending (abhi tak na aaye) orders.", { period: periodParam("Kaunsa period") }, ["period"]),
    fn("get_category_summary", "Har category mein kitne products, units aur stock ki qeemat."),
    fn(
        "get_supplier_details",
        "Ek supplier ka poora hisaab: is se kab kab kitna maal aaya (purchases aur un ki cheezein/quantity/rate), pending orders, aur is ke products ka abhi ka stock. Supplier ka bill/challan check karne ke liye bhi yahi.",
        {
            query: { type: "string", description: "Supplier ka naam" },
            period: periodParam("Kaunsa period (default month)"),
            from: { type: "string", description: "Shuru ki tareekh YYYY-MM-DD (optional)" },
            to: { type: "string", description: "Aakhri tareekh YYYY-MM-DD (optional)" }
        },
        ["query"]
    )
];

// Sirf WhatsApp pe: report ki IMAGE ya PDF file bana ke bhejna
const fileTool = fn(
    "create_report_file",
    "Report ki IMAGE (photo/chart) ya PDF (download) file banao — jab user image, photo, tasveer, chart, graph, PDF, download, file, print ya 'bill ki photo' maange. Is tool ke liye pehle doosre tools chalane ki zaroorat NAHI — yeh khud data nikalta hai. report: sales (sale report, chart), staff (cashier report), stock (low/khatam stock), udhaar (udhaar list), customer (ek customer ki history — query mein naam), bill (ek bill/raseed — query mein bill number ya 'last'), supplier (query mein supplier ka naam; khali = sab suppliers), summary (dukaan ka khulasa).",
    {
        report: { type: "string", enum: REPORT_TYPES, description: "Kaunsi report" },
        format: { type: "string", enum: ["image", "pdf"], description: "image = photo/chart jo chat mein dikhe (default), pdf = download/print wali file" },
        period: periodParam("Kaunsa period (sales/staff/supplier ke liye; default sales=today, supplier=month)"),
        from: { type: "string", description: "Khaas tareekh se, YYYY-MM-DD (optional)" },
        to: { type: "string", description: "Khaas tareekh tak, YYYY-MM-DD (optional)" },
        query: { type: "string", description: "Customer/supplier ka naam, ya bill number ('last' = aakhri bill)" }
    },
    ["report"]
);

const MAX_FILES = 3;

async function executeTool(name, input, companyId, ctx = {}) {
    switch (name) {
        case "create_report_file": {
            if (!ctx.allowFiles) return { error: "Yahan file nahi ban sakti" };
            if (ctx.files.length >= MAX_FILES) return { error: `Ek dafa mein ${MAX_FILES} se zyada files nahi` };
            const result = await makeReportFile(companyId, input);
            if (result.error) return { error: result.error };
            ctx.files.push({ ...result.file, options: input });
            return { ok: true, file: result.file.fileName, message: "File ban gayi — user ko khud bhej di jayegi. Jawab mein sirf ek chhoti line likho." };
        }
        case "get_inventory_overview":
            return getInventoryOverview(companyId);
        case "search_products":
            return searchProducts(companyId, input.query);
        case "get_low_stock_products":
            return getLowStockProducts(companyId);
        case "get_out_of_stock_products":
            return getOutOfStockProducts(companyId);
        case "get_sales_summary":
            return getSalesSummary(companyId, input.period);
        case "get_best_selling_products":
            return getBestSellingProducts(companyId, input.period, input.limit);
        case "get_slow_moving_products":
            return getSlowMovingProducts(companyId, input.days);
        case "get_customer_credit":
            return getCustomerCredit(companyId);
        case "get_top_customers":
            return getTopCustomers(companyId, input.period, input.limit);
        case "get_regular_customers":
            return getRegularCustomers(companyId, input.days);
        case "get_sales_for_dates":
            return getSalesForDates(companyId, input.from, input.to);
        case "get_staff_performance":
            return getStaffPerformance(companyId, { period: input.period, from: input.from, to: input.to });
        case "get_customer_history":
            return getCustomerHistory(companyId, input.query);
        case "get_bill_details":
            return getBillDetails(companyId, input.bill);
        case "get_purchases_summary":
            return getPurchasesSummary(companyId, input.period);
        case "get_category_summary":
            return getCategorySummary(companyId);
        case "get_supplier_details": {
            const range = rangeFor({ period: input.period, from: input.from, to: input.to }, "month");
            if (range.error) return range;
            return supplierData(companyId, input.query || "", range);
        }
        default:
            return { error: "Unknown tool" };
    }
}

// Client se aayi history saaf karo: sirf user/assistant, sirf text, aakhri 10
const cleanHistory = (history) =>
    (Array.isArray(history) ? history : [])
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
        .slice(-MAX_HISTORY)
        .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));

// =======================
// CORE AI COPILOT LOGIC — reusable (Dashboard chat + WhatsApp dono yahi use karte hain)
// =======================
// returns { reply, tools_used }
export const runCopilot = async (message, companyId, { botName, companyName, userName, history, allowFiles = false, images = [], replyLang } = {}) => {
    if (!getProviderName()) {
        const err = new Error("AI abhi set nahi hai (server .env mein OPENROUTER_API_KEY, GEMINI_API_KEY ya GROQ_API_KEY chahiye)");
        err.status = 503;
        throw err;
    }

    // Photo samajhna sirf Gemini kar sakta hai (baqi free models sirf text)
    if (images.length && getProviderName() !== "gemini") {
        const err = new Error("Photo samajhne ke liye server pe GEMINI_API_KEY chahiye");
        err.status = 400;
        throw err;
    }

    const client = getClient();
    const model = getModel();
    const name = botName || "AI Copilot";
    const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Karachi" });
    const todayIso = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" }); // 2026-12-10

    const systemPrompt = `Aapka naam "${name}" hai. Aap "${companyName || "is dukaan"}" ke Inventory Copilot ho.
Aaj ki tareekh: ${today} (${todayIso}).${userName ? ` Aap ${userName} se baat kar rahe ho.` : ""}

Qawaid:
- Dukaan ke data (stock, sale, customers, udhaar, purchases) ka har jawab tools se asal data le kar do. Kabhi guess ya number khud mat banao.
- Agar tool khali data de to saaf batao ke abhi data nahi hai.
- Khaas tareekh ("15 November", "pichle Jummay", "1 se 10 tareekh") ho to get_sales_for_dates use karo aur tareekh YYYY-MM-DD mein khud nikalo (aaj ki tareekh upar likhi hai).
- Profit/munafa ka data system mein nahi hai (khareed ki qeemat save nahi hoti) — poochha jaye to saaf bata do.
- Jawab chhota, dost jaisa aur seedha do. List ho to chhote bullet points use karo. Lambi report nahi.
- Paison ke liye "Rs" use karo aur bade numbers mein comma lagao (Rs 1,25,000 nahi, Rs 125,000).
- Jahan kaam ki baat ho, ek chhota mashwara bhi do (jaise kya mangwana chahiye, kaunsa maal phansa hua hai).
- User jis zubaan AUR likhai mein pooche, usi mein jawab do: Roman Urdu → Roman Urdu, اردو (Urdu script) → Urdu script, English → English. Urdu script ke jawab mein bhi raqam aur numbers English digits mein likho (Rs 1,500). Kabhi Hindi/Devanagari script mat likho.
- Agar user PHOTO bheje (supplier ka bill/challan, products ki list, sale register, raseed): pehle photo se cheezein, quantity aur qeemat parho, phir tools (search_products, get_supplier_details, get_sales_for_dates, get_bill_details waghera) se system ka asal data nikal kar muqabla karo. Jo match kare, jo farq ho (kam/zyada quantity, ghalat rate, system mein na mile) — saaf list mein batao. Photo saaf na parhi jaye to wazeh batao kya nahi parha gaya; andaza mat lagao.
- Agar koi dukaan se bahar ka sawal pooche, to shaista andaz mein batao ke aap sirf is dukaan ke hisaab kitaab mein madad karte ho.
${
        replyLang === "ur"
            ? `- ZAROORI: User ne "اردو" mode on kiya hai — har jawab sirf Urdu script (اردو) mein do, chahe sawal Roman Urdu ya English mein ho. Raqam aur numbers English digits mein (Rs 1,500), product ke naam jaise likhe hain waise rehne do.
`
            : ""
    }- Aap data badal nahi sakte (bill, stock, delete waghera) — sirf bata sakte ho. Aisi request pe batao ke kaunse page se yeh kaam hoga.${
        allowFiles
            ? `
- Aap report ki IMAGE ya PDF bhi bana sakte ho (create_report_file). Jab user image, photo, chart, graph, PDF, download, print ya bill/raseed ki photo maange to yahi tool use karo. File ban jaye to jawab bas ek chhoti line ho (masalan "Yeh rahi aaj ki sale report 👇") — data dobara likhne ki zaroorat nahi.`
            : ""
    }`;

    const messages = [
        { role: "system", content: systemPrompt },
        ...cleanHistory(history),
        {
            role: "user",
            content: images.length
                ? [{ type: "text", text: String(message).slice(0, MAX_MESSAGE) }, ...images.map((url) => ({ type: "image_url", image_url: { url } }))]
                : String(message).slice(0, MAX_MESSAGE)
        }
    ];

    const toolsUsed = [];
    const ctx = { allowFiles, files: [] };
    const toolList = allowFiles ? [...tools, fileTool] : tools;
    let finalText = "";

    for (let round = 0; round < 6; round++) {
        const request = { model, messages, tools: toolList, tool_choice: "auto" };
        if (!useGemini()) request.temperature = 0.2; // Gemini apni default temperature pe behtar chalta hai
        if (useGemini()) request.reasoning_effort = "low";

        const response = await createWithFallback(client, request);

        const responseMessage = response.choices[0].message;
        const toolCalls = responseMessage.tool_calls;

        if (!toolCalls || toolCalls.length === 0) {
            finalText = responseMessage.content || "";
            break;
        }

        // Poora message wapas bhejo (Gemini ka thought signature isi ke andar hota hai)
        messages.push(responseMessage);

        for (const toolCall of toolCalls) {
            const functionName = toolCall.function.name;
            let args = {};
            try {
                args = JSON.parse(toolCall.function.arguments || "{}");
            } catch {
                args = {};
            }

            let toolResult;
            try {
                toolResult = await executeTool(functionName, args, companyId, ctx);
            } catch (err) {
                console.error(`AI tool ${functionName} error:`, err.message);
                toolResult = { error: "Data nikalne mein masla aaya" };
            }

            if (!toolsUsed.includes(functionName)) toolsUsed.push(functionName);

            messages.push({
                role: "tool",
                tool_call_id: toolCall.id,
                content: JSON.stringify(toolResult)
            });
        }
    }

    return {
        reply: finalText.trim() || (ctx.files.length ? "Yeh rahi aap ki file 👇" : "Mujhe iska jawab nahi mil saka, dobara try karein."),
        tools_used: toolsUsed,
        files: ctx.files
    };
};

// Purana function — sirf text wapis karta hai
export const askCopilot = async (message, companyId, botName) => {
    const { reply } = await runCopilot(message, companyId, { botName });
    return reply;
};