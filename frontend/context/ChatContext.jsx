import { createContext, useContext, useState, useEffect, useRef } from "react";
import { AuthContext } from "./AuthContext";
import toast from "react-hot-toast";

export const ChatContext = createContext(null);

export const ChatProvider = ({ children }) => {

    const [messages, setMessages] = useState([]); //all messages with selected user
    const [users, setUsers] = useState([]); //all users except logged in user
    const [selectedUser, setSelectedUser] = useState(null); //this user is the one we are chatting with
    const [unseenMessages, setUnseenMessages] = useState({}); //object with userId as key and number of unseen msgs as value

    const [hasMore, setHasMore] = useState(false); //older messages available
    const [loadingOlder, setLoadingOlder] = useState(false);
    const selectedUserRef = useRef(null);
    const [typingUsers, setTypingUsers] = useState({}); //userIds who are typing
    const typingTimers = useRef({});

    const { socket, axios, authUser } = useContext(AuthContext);

    //func to send typing status
    const sendTyping = (toUserId, isTyping) => {
        if (socket?.connected && toUserId) socket.emit("typing", { to: toUserId, isTyping });
    };

    const clearTyping = (userId) => {
        clearTimeout(typingTimers.current[userId]);
        delete typingTimers.current[userId];
        setTypingUsers((prev) => {
            if (!prev[userId]) return prev;
            const next = { ...prev };
            delete next[userId];
            return next;
        });
    };

    //func to get all users for sidebar
    const getUsers = async () => {
        try {
            const { data } = await axios.get("/api/messages/users");
            if (data?.success) {
                setUsers(data.users);
                setUnseenMessages(data.unseenMsgs);
            }

        } catch (error) {
            toast.error(error.message);
        }
    }

    //func to get latest messages with selected user
    const getMessages = async (userId) => {
        try {
            const { data } = await axios.get(`/api/messages/${userId}`);
            if (data?.success && selectedUserRef.current === userId) {
                setMessages(data.messages);
                setHasMore(data.hasMore);
            }

        } catch (error) {
            toast.error(error.message);
        }
    }

    //func to load older messages when scrolled to top
    const loadOlderMessages = async () => {
        const oldest = messages[0];
        if (!selectedUser || !hasMore || loadingOlder || !oldest || String(oldest._id).startsWith("temp-")) return false;
        const userId = selectedUser._id;
        setLoadingOlder(true);
        try {
            const { data } = await axios.get(`/api/messages/${userId}`, { params: { before: oldest._id } });
            if (data?.success && selectedUserRef.current === userId) {
                setMessages((prev) => [...data.messages, ...prev]);
                setHasMore(data.hasMore);
                return data.messages.length > 0;
            }
        } catch (error) {
            toast.error(error.message);
        } finally {
            setLoadingOlder(false);
        }
        return false;
    }

    //func to send message to selected user
    const sendMessage = async (msgData) => {
        try {
            // axios automatically detects FormData and sets proper headers
            // No need for manual config - axios handles both JSON and FormData
            const { data } = await axios.post(`/api/messages/send/${selectedUser._id}`, msgData);
            if (data?.success) {
                setMessages(prev => [...prev, data.newMessage]);
            } else {
                toast.error(data.message || "Failed to send message");
            }

        } catch (error) {
            console.error("Send message error:", error);
            const errorMessage = error.response?.data?.message || error.message || "Failed to send message";
            // Check if it's an authentication error
            if (error.response?.status === 401) {
                toast.error("Session expired. Please login again.");
                return;
            }
            toast.error(errorMessage);
        }
    }

    // define the event handler
    const handleNewMessage = (newMessage) => {
        clearTyping(newMessage.senderId);
        if (selectedUser && newMessage.senderId === selectedUser._id) {
            newMessage.seen = true;
            setMessages((prev) => [...prev, newMessage]);
            axios.put(`/api/messages/seen/${newMessage._id}`);
        } else {
            setUnseenMessages((prev) => ({
                ...prev,
                [newMessage.senderId]: prev[newMessage.senderId]
                    ? prev[newMessage.senderId] + 1
                    : 1,
            }));
        }
    };

    useEffect(() => {
        if (!socket) return;
        // subscribe
        socket.on("newMessage", handleNewMessage);

        // unsubscribe when component unmounts OR deps change
        return () => {
            socket.off("newMessage", handleNewMessage);
        };

    }, [socket, selectedUser]);

    //typing indicator and read receipts
    useEffect(() => {
        if (!socket) return;
        const handleTyping = ({ from, isTyping }) => {
            if (!isTyping) return clearTyping(from);
            setTypingUsers((prev) => (prev[from] ? prev : { ...prev, [from]: true }));
            //clear after 5s if stop event is lost
            clearTimeout(typingTimers.current[from]);
            typingTimers.current[from] = setTimeout(() => clearTyping(from), 5000);
        };
        //mark our msgs as seen
        const handleSeen = ({ by }) => {
            setMessages((prev) => prev.map((m) =>
                m.receiverId === by && m.senderId === authUser?._id && !m.seen ? { ...m, seen: true } : m
            ));
        };
        socket.on("typing", handleTyping);
        socket.on("messagesSeen", handleSeen);
        return () => {
            socket.off("typing", handleTyping);
            socket.off("messagesSeen", handleSeen);
        };
    }, [socket, authUser?._id]);

    //clear timers on unmount
    useEffect(() => () => Object.values(typingTimers.current).forEach(clearTimeout), []);

    useEffect(() => {
        selectedUserRef.current = selectedUser?._id ?? null;
        setHasMore(false);
    }, [selectedUser?._id]);

    const value = {
        hasMore,
        loadingOlder,
        loadOlderMessages,
        typingUsers,
        sendTyping,
        messages,
        users,
        selectedUser,
        getUsers,
        setMessages,
        sendMessage,
        setSelectedUser,
        unseenMessages,
        setUnseenMessages,
        getMessages,
    }
    return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}