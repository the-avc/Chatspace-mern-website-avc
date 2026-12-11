import Groq from "groq-sdk";
import { Message } from "../models/message-model.js";
import { User } from "../models/user-model.js";
import { io } from "../server.js";

const MAX_PROMPT_LENGTH = 2000;
// Model is chosen by the server only (clients can't switch to a pricier model)
const AI_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-20b";
const SYSTEM_PROMPT = "You are Alison A.I., a helpful assistant created by Mr. AVC for the Chatspace app. " +
	"Keep answers concise and conversational. You may use Markdown (bold, lists, code blocks) when it helps.";
const MAX_REPLY_TOKENS = 1024;  // bounds cost and response time
const STREAM_FLUSH_MS = 40;     // how often streamed text is pushed to the browser
// gpt-oss models "think" before answering: low effort is plenty for chat, and the hidden
// reasoning text isn't needed, so don't transfer it. Other models don't take these options.
const REASONING_OPTIONS = AI_MODEL.startsWith("openai/gpt-oss")
	? { reasoning_effort: "low", include_reasoning: false }
	: {};

// Initial load from env variable (env vars are strings)
let aiEnabled = String(process.env.AI_ENABLED || '').toLowerCase() === 'true';
export async function loadAiEnabled() {
	try {
		const aiAssistant = await User.findById(process.env.AI_ASSISTANT_ID).select('enabled').lean();
		if (aiAssistant && typeof aiAssistant.enabled === 'boolean') {
			aiEnabled = aiAssistant.enabled;
		}
	} catch (error) {
		console.error("Error loading AI enabled status:", error);
	}
}

// Conversation memory: how much past chat is sent to the model as context
const HISTORY_MESSAGES = 20;   // at most this many recent messages
const HISTORY_CHARS = 8000;    // and at most this many characters (keeps token cost bounded)

// Loads the recent user <-> AI conversation, oldest first, as chat-completion messages
async function loadConversationHistory(userId) {
	const aiId = process.env.AI_ASSISTANT_ID;
	const recent = await Message.find({
		$or: [
			{ senderId: userId, receiverId: aiId },
			{ senderId: aiId, receiverId: userId },
		],
		text: { $nin: [null, ""] },
	})
		.sort({ createdAt: -1, _id: -1 })
		.limit(HISTORY_MESSAGES)
		.select("senderId text")
		.lean();

	// Walk newest -> oldest, stop once the character budget is used up
	const history = [];
	let chars = 0;
	for (const msg of recent) {
		chars += msg.text.length;
		if (chars > HISTORY_CHARS) break;
		history.push({
			role: String(msg.senderId) === String(aiId) ? "assistant" : "user",
			content: msg.text,
		});
	}
	return history.reverse();
}

let groqClient = null;
const getGroq = () => (groqClient ??= new Groq({ apiKey: process.env.GROQ_API_KEY }));

// Simple AI chat completion controller
export const chatWithAI = async (req, res) => {
	try {
		const userId = req.user._id;
		// Only a plain prompt string is accepted: the system prompt and model stay server-side
		const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";

		if (!aiEnabled) {
			return res.status(503).json({ success: false, message: "AI service is currently disabled" });
		}
		if (!process.env.GROQ_API_KEY || !process.env.AI_ASSISTANT_ID) {
			return res.status(500).json({ success: false, message: "AI is not configured on the server" });
		}
		if (!prompt) {
			return res.status(400).json({ success: false, message: "prompt is required" });
		}
		if (prompt.length > MAX_PROMPT_LENGTH) {
			return res.status(400).json({ success: false, message: `Prompt must be ${MAX_PROMPT_LENGTH} characters or less` });
		}

		// Client-generated id so the browser can match streamed chunks to its placeholder bubble
		const requestId = typeof req.body?.requestId === "string" ? req.body.requestId.slice(0, 64) : null;

		const history = await loadConversationHistory(userId);
		const stream = await getGroq().chat.completions.create({
			model: AI_MODEL,
			messages: [
				{ role: "system", content: SYSTEM_PROMPT },
				...history,
				{ role: "user", content: prompt }
			],
			temperature: 0.3,
			max_completion_tokens: MAX_REPLY_TOKENS,
			stream: true,
			...REASONING_OPTIONS,
		});

		// Stream the reply to all of this user's tabs over the existing socket.
		// Chunks are batched (~every 40ms) so a long answer isn't hundreds of tiny socket events.
		const room = io.to(String(userId));
		let aiReply = "";
		let pending = "";
		let lastFlush = 0;
		const flush = () => {
			if (!pending || !requestId) return;
			room.emit("ai:chunk", { requestId, delta: pending });
			pending = "";
			lastFlush = Date.now();
		};
		for await (const chunk of stream) {
			const delta = chunk.choices?.[0]?.delta?.content;
			if (!delta) continue;
			aiReply += delta;
			pending += delta;
			if (Date.now() - lastFlush >= STREAM_FLUSH_MS) flush();
		}
		flush();
		aiReply = aiReply.trim() || "Sorry, I couldn't generate a response.";

		// Save both messages only after the AI answered, so failed calls leave no orphan message
		const [userMessage, aiMessage] = await Message.create([
			{ senderId: userId, receiverId: process.env.AI_ASSISTANT_ID, text: prompt, seen: true },
			{ senderId: process.env.AI_ASSISTANT_ID, receiverId: userId, text: aiReply, seen: true },
		], { ordered: true });

		return res.status(200).json({
			success: true,
			content: aiReply,
			userMessage,
			aiMessage
		});
	} catch (error) {
		console.log("AI chat error:", error?.message || error);
		return res.status(502).json({ success: false, message: "AI service error, please try again" });
	}
};

export const toggleAiStatus = async (req, res) => {
	try {
		const { enabled } = req.body || {};

		// Read current status if no enabled value provided
		if (enabled === undefined) {
			return res.json({ success: true, enabled: aiEnabled });
		}

		if (String(req.user._id) !== String(process.env.ADMIN_ID)) {
			return res.status(403).json({ success: false, message: 'Admin access required' });
		}

		if (typeof enabled !== 'boolean') {
			return res.status(400).json({ success: false, message: 'enabled must be boolean' });
		}

		aiEnabled = enabled;
		await User.findByIdAndUpdate(process.env.AI_ASSISTANT_ID, { enabled });
		io.emit("aiStatusChanged", aiEnabled);
		return res.json({ success: true, enabled });
	} catch (error) {
		console.error("AI toggle error:", error);
		return res.status(500).json({ success: false, message: 'Server error' });
	}
};

export const getAiStatus = (req, res) => {
	return res.json({ success: true, enabled: aiEnabled });
};
