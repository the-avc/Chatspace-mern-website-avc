import mongoose from 'mongoose';

const MessageSchema = new mongoose.Schema({
    senderId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    receiverId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    image: {
        type: String,
    },
    text: {
        type: String,
    },
    seen: {
        type: Boolean,
        default: false,
    }
}, { timestamps: true })

// Speeds up loading a conversation and counting unread messages
MessageSchema.index({ senderId: 1, receiverId: 1, createdAt: 1 });
MessageSchema.index({ receiverId: 1, seen: 1 });

export const Message = mongoose.model("Message", MessageSchema)