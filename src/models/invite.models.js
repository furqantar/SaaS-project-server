import mongoose from "mongoose";
import crypto from "crypto";

const inviteSchema = new mongoose.Schema(
    {
        email: {
            type: String,
            required: true,
            trim: true,
            lowercase: true
        },

        role: {
            type: String,
            enum: ["manager", "cashier", "helper", "floor-helper"], // owner kabhi invite se nahi banta
            required: true
        },

        company: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Company",
            required: true
        },

        invitedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        token: {
            type: String,
            required: true,
            unique: true
        },

        status: {
            type: String,
            enum: ["pending", "accepted", "expired"],
            default: "pending"
        },

        expiresAt: {
            type: Date,
            required: true
        }
    },
    {
        timestamps: true
    }
);

inviteSchema.statics.generateToken = function () {
    return crypto.randomBytes(32).toString("hex");
};

const Invite = mongoose.model("Invite", inviteSchema);

export default Invite;