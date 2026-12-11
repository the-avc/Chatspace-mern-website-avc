import { Router } from "express";
import { getAllMessages, makeMsgSeen, getUsersForSidebar, sendMessage } from "../controllers/message-controllers.js";
import { verifyToken } from "../middlewares/auth.js";
import { checkUploadEnabled, uploadImage } from "../middlewares/multer.js";

const router = Router();
router.get("/users", verifyToken, getUsersForSidebar);
router.get("/:userId", verifyToken, getAllMessages);
router.put("/seen/:msgId", verifyToken, makeMsgSeen);

// Image is optional: text-only messages skip the file filter entirely
router.post("/send/:userId", verifyToken, checkUploadEnabled, uploadImage('image'), sendMessage);

export default router;
