import Company from "../models/company.models.js";

// Plan ke "features" list mein yeh alfaaz hon to feature on hai.
// Platform Owner plan banate waqt features mein "AI Copilot" / "WhatsApp" likhta hai.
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
    return {
        ai: list.some((f) => MATCH.ai.test(String(f))),
        whatsapp: list.some((f) => MATCH.whatsapp.test(String(f)))
    };
};

export const getCompanyFeatures = async (companyId) => {
    if (!companyId) return { ai: false, whatsapp: false, plan_name: null };
    const company = await Company.findById(companyId).populate("plan", "plan_name features").select("plan");
    return { ...featuresFromPlan(company?.plan), plan_name: company?.plan?.plan_name || null };
};