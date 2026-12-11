// Sends a prompt to Alison. The reply streams in over the socket as "ai:chunk" events tagged with
// requestId; this promise resolves with both saved messages once the reply is complete.
export async function askAI(axios, { prompt, requestId }) {
	const { data } = await axios.post("/api/ai/chat", { prompt, requestId });
	return data;
}

// Unique id to match streamed chunks to the right placeholder bubble
export function newRequestId() {
	return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

//function to toggle aiEnabled state on server
export async function toggleAI(axios, enabled) {
	try {
		const { data } = await axios.post("/api/ai/limiter", { enabled });
		if (data?.success && typeof data.enabled === 'boolean') {
			return data.enabled;
		}
	} catch (error) {
		console.error("Error toggling AI status:", error);
		return null;
	}
}

//function to fetch aiEnabled state from server
export async function fetchAiStatus(axios) {
	try {
		const { data } = await axios.get("/api/ai/limiter");
		if (data?.success && typeof data.enabled === 'boolean') {
			return data.enabled;
		}
	} catch (error) {
		console.error("Error fetching AI status:", error);
		return null;
	}
}