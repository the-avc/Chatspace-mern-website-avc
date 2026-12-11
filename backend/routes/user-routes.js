import { Router } from "express";
import { signup, login, updateProfile, getUserProfile, refreshToken, logout } from "../controllers/user-controllers.js";
import { verifyToken } from "../middlewares/auth.js";
import { checkUploadEnabled, uploadImage } from "../middlewares/multer.js";
import { authLimiter } from "../middlewares/rate-limit.js";

const router = Router();

router.post('/signup', authLimiter, signup);
router.post('/login', authLimiter, login);
router.post('/refresh-token', refreshToken);
router.put('/update-profile', verifyToken, checkUploadEnabled, uploadImage('profilePic'), updateProfile);
router.get('/get-profile', verifyToken, getUserProfile);
// No verifyToken: logout must work even when the access token has already expired
router.post('/logout', logout);

export default router;
