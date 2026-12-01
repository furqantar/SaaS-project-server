import Groq from "groq-sdk";
import {
    getLowStockProducts,
    getOutOfStockProducts,
    getSalesSummary,
    getBestSellingProducts
} from "./aiTools.services.js";

const tools = [
    {
        type: "function",
        function: {
            name: "get_low_stock_products",
            description: "Un products ki list do jinka stock unki low_stock_alert limit ke barabar ya us se kam hai (lekin 0 nahi). User poochega 'kya kam ho raha hai', 'low stock kya hai' waghera.",
            parameters: { type: "object", properties: {}, required: [] }
        }
    },
    {
        type: "function",
        function: {
            name: "get_out_of_stock_products",
            description: "Un products ki list do jinka stock bilkul 0 hai.",
            parameters: { type: "object", properties: {}, required: [] }
        }
    },
    {
        type: "function",
        function: {
            name: "get_sales_summary",
            description: "Diye gaye period ke liye total sales count aur total revenue batao.",
            parameters: {
                type: "object",
                properties: {
                    period: {
                        type: "string",
                        enum: ["today", "week", "month", "all"],
                        description: "Kaunse time period ki sale chahiye"
                    }
                },
                required: ["period"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_best_selling_products",
            description: "Diye gaye period mein sabse zyada bikne wale products batao (quantity ke hisab se).",
            parameters: {
                type: "object",
                properties: {
                    period: {
                        type: "string",
                        enum: ["today", "week", "month", "all"],
                        description: "Kaunse time period ka data chahiye"
                    },
                    limit: {
                        type: "number",
                        description: "Kitne top products chahiye — default 5"
                    }
                },
                required: ["period"]
            }
        }
    }
];

async function executeTool(name, input, companyId) {
    switch (name) {
        case "get_low_stock_products":
            return await getLowStockProducts(companyId);
        case "get_out_of_stock_products":
            return await getOutOfStockProducts(companyId);
        case "get_sales_summary":
            return await getSalesSummary(companyId, input.period);
        case "get_best_selling_products":
            return await getBestSellingProducts(companyId, input.period, input.limit || 5);
        default:
            return { error: "Unknown tool" };
    }
}

// =======================
// CORE AI COPILOT LOGIC — reusable
// =======================
// Ye function Postman chat route aur WhatsApp dono use karenge, taake
// AI logic ek hi jagah maintain ho (duplicate code na ho)
export const askCopilot = async (message, companyId, botName) => {
    const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

    const name = botName || "AI Copilot";

    const systemPrompt = `Aapka naam "${name}" hai — aap ek chhote business ke liye Inventory Copilot ho.
Agar koi poochhe "tum kaun ho" ya "aap kya ho", to bata do ke aap "${name}" hain, isi company
ka AI assistant. Owner/manager ke sawalon ka jawab tools ke through database se real data
nikaal ke dete ho. Kabhi bhi guess mat karo, hamesha tool call karke asal data lo. Jawab
chhota, dost jaisa aur seedha do — jaisa WhatsApp pe koi helpful insaan reply karta hai,
lambi report nahi. Paison ke liye "Rs." use karo. Jis language (Roman Urdu ya English)
mein user ne poocha hai, usi mein jawab do.`;

    let messages = [
        { role: "system", content: systemPrompt },
        { role: "user", content: message }
    ];

    let finalText = "";
    let loopGuard = 0;

    while (loopGuard < 5) {
        loopGuard++;

        const response = await groq.chat.completions.create({
            model: "openai/gpt-oss-120b",
            messages: messages,
            tools: tools,
            tool_choice: "auto",
            temperature: 0.1
        });

        const responseMessage = response.choices[0].message;
        const toolCalls = responseMessage.tool_calls;

        if (!toolCalls || toolCalls.length === 0) {
            finalText = responseMessage.content;
            break;
        }

        messages.push(responseMessage);

        for (const toolCall of toolCalls) {
            const functionName = toolCall.function.name;
            const functionArgs = JSON.parse(toolCall.function.arguments);
            const toolResult = await executeTool(functionName, functionArgs, companyId);

            messages.push({
                role: "tool",
                tool_call_id: toolCall.id,
                name: functionName,
                content: JSON.stringify(toolResult)
            });
        }
    }

    return finalText || "Mujhe iska jawab nahi mil saka, dobara try karein.";
};