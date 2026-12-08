import { getCompanyFeatures, FEATURE_LABEL, FEATURE_PLAN_HINT } from "../utils/planFeatures.js";

// Route sirf tab chale jab company ke plan mein yeh feature ho
// Istemal: router.post("/chat", protect, requireFeature("ai"), handler)
export const requireFeature = (feature) => async (req, res, next) => {
    try {
        if (!req.user?.company) {
            return res.status(400).json({ success: false, message: "Please create a company first" });
        }

        const features = await getCompanyFeatures(req.user.company);

        if (!features[feature]) {
            return res.status(403).json({
                success: false,
                code: "FEATURE_LOCKED",
                feature,
                message: `${FEATURE_LABEL[feature]} aap ke ${features.plan_name || "maujooda"} plan mein nahi hai. ${FEATURE_PLAN_HINT[feature]} plan lein.`
            });
        }

        next();
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};