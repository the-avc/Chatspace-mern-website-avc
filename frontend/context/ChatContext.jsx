import { createContext, useContext, useState, useEffect, useRef } from "react";
import { AuthContext } from "./AuthContext";
import toast from "react-hot-toast";

export const ChatContext = createContext(null);

export const ChatProvider = ({ children }) => {

    const [messages, setMessages] = useState([]); //all messages with selected user
    const [users, setUsers] = useState([]); //all users except logged in user
    const [selectedUser, setSelectedUser] = useState(null); //this user is the one we are chatting with
    const [unseenMessages, setUnseenMessages] = useState({}); //object with userId as key and number of unseen msgs as value

    const [typingUsers, setTypingUsers] = useState({}); //userId -> true while that user is typing to us
    const typingTimers = useRef({}); //safety timeouts so "typing…" never gets stuck

    const { socket, axios, authUser } = useContext(AuthContext);

    // Tell the other user we started/stopped typing (relayed by the server)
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

    //func to get all messages with selected user
    const getMessages = async (userId) => {
        try {
            const { data } = await axios.get(`/api/messages/${userId}`);
            if (data?.success) {
                setMessages(data.messages);
            }

        } catch (error) {
            toast.error(error.message);
        }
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
        clearTyping(newMessage.senderId); // their message arrived, so they've stopped typing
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

    // Typing indicator + read receipts
    useEffect(() => {
        if (!socket) return;
        const handleTyping = ({ from, isTyping }) => {
            if (!isTyping) return clearTyping(from);
            setTypingUsers((prev) => (prev[from] ? prev : { ...prev, [from]: true }));
            // If the "stopped typing" event is lost (tab closed, network drop), clear after 5s anyway
            clearTimeout(typingTimers.current[from]);
            typingTimers.current[from] = setTimeout(() => clearTyping(from), 5000);
        };
        // `by` has now seen every message we sent them -> show ✓✓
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

    // Clear all pending typing timers when the provider unmounts
    useEffect(() => () => Object.values(typingTimers.current).forEach(clearTimeout), []);

    const value = {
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