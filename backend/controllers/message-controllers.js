import { uploadOnCloudinary, safeDeleteFile } from "../lib/cloudinary.js";
import { Message } from "../models/message-model.js";
import { User } from "../models/user-model.js";
import { io } from "../server.js";
import mongoose from "mongoose";

const MAX_MESSAGE_LENGTH = 2000;
const PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 50;

//get all users list
export const getUsersForSidebar = async (req, res) => {
    try {
        const userId = req.user._id;

        //only public fields, no emails
        const filteredUsers = await User
            .find({ _id: { $ne: userId } })
            .select("fullName profilePic bio");

        //count number of msgs not seen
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
        const { before } = req.query;
        const limit = Math.min(Number(req.query.limit) || PAGE_SIZE, MAX_PAGE_SIZE);
        if (!mongoose.isValidObjectId(otherUserId) || (before && !mongoose.isValidObjectId(before))) {
            return res.status(400).json({ success: false, message: "Invalid user id" });
        }

        //latest page first, older pages using ?before=<msgId>
        const query = {
            $or: [
                { senderId: userId, receiverId: otherUserId },
                { senderId: otherUserId, receiverId: userId }
            ]
        };
        if (before) query._id = { $lt: before };

        const page = await Message
            .find(query)
            .sort({ _id: -1 })
            .limit(limit + 1)
        const hasMore = page.length > limit;
        const messages = page.slice(0, limit).reverse();

        const result = await Message.updateMany({
            senderId: otherUserId,
            receiverId: userId,
            seen: false
        }, {
            $set: { seen: true }
        })
        //read receipt to sender
        if (result.modifiedCount > 0) {
            io.to(String(otherUserId)).emit("messagesSeen", { by: String(userId) });
        }
        res.status(200).json({ success: true, messages, hasMore });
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
        //only receiver can mark seen
        const updated = await Message.findOneAndUpdate(
            { _id: msgId, receiverId: req.user._id },
            { seen: true }
        );
        if (!updated) {
            return res.status(404).json({ success: false, message: "Message not found" });
        }
        //read receipt to sender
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
        //delete temp file on early return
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

        //emit new message to receiver's room (all tabs)
        io.to(String(receiverId)).emit("newMessage", newMessage);

        res.status(201).json({ success: true, newMessage });
    } catch (error) {
        console.log("Send message error:", error);
        if (req.file) safeDeleteFile(req.file.path);
        res.status(500).json({ success: false, message: "Internal server error" });
    }
}
