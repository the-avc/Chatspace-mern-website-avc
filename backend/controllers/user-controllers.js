import { uploadOnCloudinary, safeDeleteFile } from "../lib/cloudinary.js";
import { generateRefreshToken, generateToken } from "../lib/util.js";
import { User } from "../models/user-model.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const refreshCookieOptions = {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
};
const REFRESH_COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days

const setRefreshCookie = (res, token) =>
    res.cookie('refreshToken', token, { ...refreshCookieOptions, maxAge: REFRESH_COOKIE_MAX_AGE });

// Removes fields that must never leave the server
const toSafeUser = (userDoc) => {
    const { password, refreshToken, ...safe } = userDoc.toObject();
    return safe;
};

//signup new user
export const signup = async (req, res) => {
    try {
        const { fullName, email, password } = req.body || {};
        // typeof checks also block NoSQL operator injection like { "$ne": null }
        if (typeof fullName !== "string" || typeof email !== "string" || typeof password !== "string") {
            return res.status(400).json({ success: false, message: "All fields are required" });
        }
        const name = fullName.trim();
        const normalizedEmail = email.trim().toLowerCase();
        if (name.length < 3 || name.length > 50) {
            return res.status(400).json({ success: false, message: "Name must be 3-50 characters" });
        }
        if (!EMAIL_REGEX.test(normalizedEmail)) {
            return res.status(400).json({ success: false, message: "Invalid email address" });
        }
        // bcrypt only uses the first 72 bytes of a password
        if (password.length < 6 || password.length > 72) {
            return res.status(400).json({ success: false, message: "Password must be 6-72 characters" });
        }

        const existing = await User.findOne({ email: normalizedEmail });
        if (existing) {
            return res.status(400).json({ success: false, message: "User already exists" });
        }
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);
        // profilePic/bio are not taken from the request: pictures only come from Cloudinary uploads
        const newUser = await User.create({ fullName: name, email: normalizedEmail, password: hashedPassword });

        const accessToken = generateToken(newUser._id);
        const refreshToken = generateRefreshToken(newUser._id);
        newUser.refreshToken = refreshToken;
        await newUser.save();
        setRefreshCookie(res, refreshToken);
        res.status(201).json({ success: true, message: "User created successfully", userData: toSafeUser(newUser), token: accessToken });
    } catch (error) {
        if (error?.code === 11000) { // unique email index (two signups at the same moment)
            return res.status(400).json({ success: false, message: "User already exists" });
        }
        console.log("Signup error:", error);
        res.status(500).json({ success: false, message: "Internal Server Error" });
    }
}

//login user
export const login = async (req, res) => {
    try {
        const { email, password } = req.body || {};
        if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
            return res.status(400).json({ success: false, message: "All fields are required" });
        }
        const user = await User.findOne({ email: email.trim().toLowerCase() }).select("+password");
        if (!user) {
            return res.status(400).json({ success: false, message: "Invalid credentials" });
        }
        const isPasswordCorrect = await bcrypt.compare(password, user.password);
        if (!isPasswordCorrect) {
            return res.status(400).json({ success: false, message: "Invalid credentials" });
        }

        const accessToken = generateToken(user._id);
        const refreshToken = generateRefreshToken(user._id);
        user.refreshToken = refreshToken;
        await user.save();
        setRefreshCookie(res, refreshToken);
        res.status(200).json({ success: true, message: "User logged in successfully", userData: toSafeUser(user), token: accessToken });
    } catch (error) {
        console.log("Login error:", error);
        res.status(500).json({ success: false, message: "Internal server error" });
    }
}

//update user profile
export const updateProfile = async (req, res) => {
    try {
        const { fullName, bio } = req.body || {};
        const updates = {};
        // On early exits, remove the temp file multer may have saved
        const reject = (status, message) => {
            if (req.file) safeDeleteFile(req.file.path);
            return res.status(status).json({ success: false, message });
        };

        if (fullName !== undefined) {
            const name = String(fullName).trim();
            if (name.length < 3 || name.length > 50) {
                return reject(400, "Name must be 3-50 characters");
            }
            updates.fullName = name;
        }
        if (bio !== undefined) {
            const cleanBio = String(bio).trim();
            if (cleanBio.length > 200) {
                return reject(400, "Bio must be 200 characters or less");
            }
            updates.bio = cleanBio;
        }

        // Upload permission and file type are already enforced by the upload middleware
        if (req.file) {
            const uploadResponse = await uploadOnCloudinary(req.file.path);
            if (!uploadResponse) {
                return res.status(500).json({ success: false, message: "Image upload failed" });
            }
            updates.profilePic = uploadResponse.secure_url;
        }

        const updatedUser = await User.findByIdAndUpdate(req.user._id, updates, { returnDocument: 'after' });
        res.status(200).json({ success: true, message: "User profile updated successfully", updatedUser });
    } catch (error) {
        console.log("Update profile error:", error);
        if (req.file) safeDeleteFile(req.file.path);
        res.status(500).json({ success: false, message: "Internal server error" });
    }
}

export const getUserProfile = async (req, res) => {
    res.status(200).json({ success: true, message: "User profile fetched successfully", user: req.user });
}

//refresh token endpoint
export const refreshToken = async (req, res) => {
    try {
        const refreshToken = req.cookies?.refreshToken;
        if (!refreshToken) {
            return res.status(401).json({ success: false, message: "No refresh token provided" });
        }

        // Verify refresh token
        const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET_KEY);
        const user = await User.findById(decoded.id).select("+refreshToken");

        if (!user || user.refreshToken !== refreshToken) {
            // Token reuse detected (old token presented again): end every session for this user
            await User.findByIdAndUpdate(decoded.id, { refreshToken: null });
            res.clearCookie('refreshToken', refreshCookieOptions);
            return res.status(401).json({ success: false, message: "Invalid refresh token" });
        }

        // Rotate: every refresh issues a new refresh token
        const newAccessToken = generateToken(user._id);
        const newRefreshToken = generateRefreshToken(user._id);
        user.refreshToken = newRefreshToken;
        await user.save();
        setRefreshCookie(res, newRefreshToken);

        res.status(200).json({
            success: true,
            message: "Token refreshed successfully",
            token: newAccessToken,
            userData: toSafeUser(user)
        });
    } catch (error) {
        if (error.name !== 'TokenExpiredError' && error.name !== 'JsonWebTokenError') {
            console.log("Refresh token error:", error);
        }
        res.clearCookie('refreshToken', refreshCookieOptions);
        res.status(401).json({ success: false, message: "Invalid refresh token" });
    }
}

//logout user: identified by the refresh cookie, so it works even after the access token expired
export const logout = async (req, res) => {
    try {
        const refreshToken = req.cookies?.refreshToken;
        if (refreshToken) {
            await User.updateOne({ refreshToken }, { refreshToken: null });
        }
        res.clearCookie('refreshToken', refreshCookieOptions);
        res.status(200).json({ success: true, message: "User logged out successfully" });
    } catch (error) {
        console.log("Logout error:", error);
        res.status(500).json({ success: false, message: "Internal server error" });
    }
};
