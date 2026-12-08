import mongoose from "mongoose";

// AI Copilot ki ek chat (conversation) — har user ki apni alag
const messageSchema = new mongoose.Schema(
    {
        role: { type: String, enum: ["user", "assistant"], required: true },
        content: { type: String, required: true, maxlength: 20000 },
        tools_used: { type: [String], default: undefined },
        at: { type: Date, default: Date.now }
    },
    { _id: true }
);

const aiConversationSchema = new mongoose.Schema(
    {
        company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        title: { type: String, trim: true, maxlength: 80, default: "Naya chat" },
        pinned: { type: Boolean, default: false },
        messages: { type: [messageSchema], default: [] }
    },
    { timestamps: true }
);

// List jaldi khule: user ki chats, pinned upar, phir nayi
aiConversationSchema.index({ user: 1, company: 1, pinned: -1, updatedAt: -1 });

const AiConversation = mongoose.models.AiConversation || mongoose.model("AiConversation", aiConversationSchema);

export default AiConversation;