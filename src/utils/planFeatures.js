import Company from "../models/company.models.js";

// Plan ke "features" list mein yeh alfaaz hon to feature on hai.
// Saath mein plan ke naam se bhi check hota hai (Pro = AI, Pro Max = AI + WhatsApp).
const MATCH = {
    ai: /ai\s*copilot/i,
    whatsapp: /whats\s*app/i
};

export const FEATURE_PLAN_HINT = {
    ai: "Pro",
    whatsapp: "Pro Max"
};

export const FEATURE_LABEL = {
    ai: "AI Copilot",
    whatsapp: "WhatsApp Copilot"
};

export const featuresFromPlan = (plan) => {
    const list = Array.isArray(plan?.features) ? plan.features : [];
    const name = String(plan?.plan_name || "").toLowerCase().trim();

    const isProMax = /pro\s*max/.test(name);
    const isPro = !isProMax && /\bpro\b/.test(name);

    return {
        ai: isPro || isProMax || list.some((f) => MATCH.ai.test(String(f))),
        whatsapp: isProMax || list.some((f) => MATCH.whatsapp.test(String(f)))
    };
};

export const getCompanyFeatures = async (companyId) => {
    const company = await Company.findById(companyId)
        .populate("plan", "plan_name features")
        .lean();

    const plan = company?.plan || null;

    return {
        ...featuresFromPlan(plan),
        plan_name: plan?.plan_name || null
    };
};