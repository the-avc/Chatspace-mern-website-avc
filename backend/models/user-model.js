import mongoose from 'mongoose';

const UserSchema = new mongoose.Schema({
    fullName: {
        type: String,
        required: true,
        trim: true,
    },
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true,
    },
    password: {
        type: String,
        required: true,
        select: false,
    },
    profilePic: {
        type: String,
        default: "",
    },
    bio: {
        type: String,
        default: "Hey there! I am using Chatspace.",
    },
    refreshToken: {
        type: String,
        select: false,
        default: null,
    },
    // Admin switches (only set on the admin / AI assistant documents)
    uploadsEnabled: { type: Boolean },
    enabled: { type: Boolean },
}, { timestamps: true });

export const User = mongoose.model("User", UserSchema);
