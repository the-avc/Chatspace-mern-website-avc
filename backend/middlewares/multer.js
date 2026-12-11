import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { User } from '../models/user-model.js';
import os from 'os';

// Use serverless-safe temp directory
const tempDir = path.join(os.tmpdir(), 'chat-app-uploads');
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

// Configure storage (files go to temp dir, then get uploaded to Cloudinary and deleted)
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, tempDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

// Only common raster formats (SVG is excluded: it can carry scripts)
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

// Runs only when a file is actually attached, so text-only requests are never blocked
const fileFilter = (req, file, cb) => {
    if (req.uploadsEnabled === false) {
        const err = new Error('Image uploads are disabled by admin');
        err.status = 403;
        return cb(err, false);
    }
    if (ALLOWED_TYPES.includes(file.mimetype)) {
        cb(null, true);
    } else {
        const err = new Error('Only JPG, PNG, WEBP or GIF images are allowed');
        err.status = 400;
        cb(err, false);
    }
};

const upload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 5 * 1024 * 1024, // 5MB limit
        files: 1,
    }
});

// Wraps upload.single() so multer errors come back as JSON instead of an HTML error page
export const uploadImage = (fieldName) => (req, res, next) => {
    upload.single(fieldName)(req, res, (err) => {
        if (!err) return next();
        let status = err.status || 400;
        let message = err.message;
        if (err.code === 'LIMIT_FILE_SIZE') {
            status = 413;
            message = 'Image must be 5MB or smaller';
        }
        return res.status(status).json({ success: false, message });
    });
};

// Reads the admin's upload switch. Only sets a flag: the fileFilter above enforces it
// when a file is present, so text messages / profile edits still work when uploads are off.
export async function checkUploadEnabled(req, res, next) {
    try {
        const adminId = process.env.ADMIN_ID;
        if (!adminId) {
            req.uploadsEnabled = false;
            return next();
        }
        const adminUser = await User.findById(adminId).select('uploadsEnabled').lean();
        req.uploadsEnabled = adminUser?.uploadsEnabled === true;
        next();
    } catch (error) {
        console.error("Error checking upload status:", error);
        req.uploadsEnabled = false;
        next();
    }
}
