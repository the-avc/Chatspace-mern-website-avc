import { uploadOnCloudinary, safeDeleteFile } from "../lib/cloudinary.js";
import { Message } from "../models/message-model.js";
import { User } from "../models/user-model.js";
import { io } from "../server.js";
import mongoose from "mongoose";

const MAX_MESSAGE_LENGTH = 2000;

//get all users list
export const getUsersForSidebar = async (req, res) => {
    try {
        const userId = req.user._id;

        // Only public profile fields: other users' emails are not exposed
        const filteredUsers = await User
            .find({ _id: { $ne: userId } })
            .select("fullName profilePic bio");

        // Count unseen msgs per sender in a single query
        const unseen = await Message.aggregate([
            { $match: { receiverId: userId, seen: false } },
            { $group: { _id: "$senderId", count: { $sum: 1 } } },
        ]);
        const unseenMsgs = Object.fromEntries(unseen.map((u) => [String(u._id), u.count]));

        res.status(200).json({ success: true, users: filteredUsers, unseenMsgs });
    } catch (error) {
        console.log("Get users error:", error);
        res.status(500).json({ success: false, message: "Internal server error" });
    }
}

//get all msgs between two users
export const getAllMessages = async (req, res) => {
    try {
        const userId = req.user._id;
        const otherUserId = req.params.userId;
        if (!mongoose.isValidObjectId(otherUserId)) {
            return res.status(400).json({ success: false, message: "Invalid user id" });
        }

        const messages = await Message
            .find({
                $or: [
                    { senderId: userId, receiverId: otherUserId },
                    { senderId: otherUserId, receiverId: userId }
                ]
            })
            .sort({ createdAt: 1, _id: 1 }) // _id breaks ties when two messages share a timestamp (AI prompt + reply)

        const result = await Message.updateMany({
            senderId: otherUserId,
            receiverId: userId,
            seen: false
        }, {
            $set: { seen: true }
        })
        // Read receipt: tell the sender (all their tabs) that we've now seen their messages
        if (result.modifiedCount > 0) {
            io.to(String(otherUserId)).emit("messagesSeen", { by: String(userId) });
        }
        res.status(200).json({ success: true, messages });
    } catch (error) {
        console.log("Get messages error:", error);
        res.status(500).json({ success: false, message: "Internal server error" });
    }
}

//make a msg seen using msgId
export const makeMsgSeen = async (req, res) => {
    try {
        const msgId = req.params.msgId;
        if (!mongoose.isValidObjectId(msgId)) {
            return res.status(400).json({ success: false, message: "Invalid message id" });
        }
        // Only the receiver of a message may mark it as seen
        const updated = await Message.findOneAndUpdate(
            { _id: msgId, receiverId: req.user._id },
            { seen: true }
        );
        if (!updated) {
            return res.status(404).json({ success: false, message: "Message not found" });
        }
        // Read receipt for a message that arrived while the chat was open
        if (!updated.seen) {
            io.to(String(updated.senderId)).emit("messagesSeen", { by: String(req.user._id) });
        }
        res.status(200).json({ success: true, message: "Message marked as seen" });
    } catch (error) {
        console.log("Mark message seen error:", error);
        res.status(500).json({ success: false, message: "Internal server error" });
    }
}

//send a msg from sender to receiver
export const sendMessage = async (req, res) => {
    try {
        const senderId = req.user._id;
        const receiverId = req.params.userId;
        const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
        // On early exits, remove the temp file multer may have saved
        const reject = (status, message) => {
            if (req.file) safeDeleteFile(req.file.path);
            return res.status(status).json({ success: false, message });
        };

        if (!mongoose.isValidObjectId(receiverId)) {
            return reject(400, "Invalid user id");
        }
        if (String(receiverId) === String(senderId)) {
            return reject(400, "You can't message yourself");
        }
        if (text.length > MAX_MESSAGE_LENGTH) {
            return reject(400, `Message must be ${MAX_MESSAGE_LENGTH} characters or less`);
        }
        // Validate that either text or image is provided
        if (!text && !req.file) {
            return reject(400, "Either text or image is required");
        }
        const receiverExists = await User.exists({ _id: receiverId });
        if (!receiverExists) {
            return reject(404, "User not found");
        }

        // Upload permission and file type are already enforced by the upload middleware
        let imageUrl = "";
        if (req.file) {
            const uploadResponse = await uploadOnCloudinary(req.file.path);
            if (!uploadResponse) {
                return res.status(500).json({ success: false, message: "Image upload failed" });
            }
            imageUrl = uploadResponse.secure_url;
        }

        const newMessage = await Message.create({
            senderId,
            receiverId,
            text,
            image: imageUrl
        });

        // Every socket of the receiver joins a room named after their userId (all tabs get it)
        io.to(String(receiverId)).emit("newMessage", newMessage);

        res.status(201).json({ success: true, newMessage });
    } catch (error) {
        console.log("Send message error:", error);
        if (req.file) safeDeleteFile(req.file.path);
        res.status(500).json({ success: false, message: "Internal server error" });
    }
}
