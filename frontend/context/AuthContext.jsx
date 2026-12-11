import { createContext, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { io } from "socket.io-client";
import axiosInstance, { setAccessToken, getAccessToken, setTokenRefreshFailCallback, refreshSession } from "../src/lib/axiosInstance";

const backendURL = import.meta.env.VITE_BACKEND_URL;

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
    const [authUser, setAuthUser] = useState(null);
    const [onlineUsers, setOnlineUsers] = useState([]);
    const [socket, setSocket] = useState(null);
    const [loading, setLoading] = useState(true);
    const socketRef = useRef(null);

    //when token refresh fails => re-route
    const handleTokenRefreshFail = () => {
        setAuthUser(null);
        setAccessToken(null);
        const s = socketRef.current;
        if (s) {
            s.removeAllListeners();
            s.disconnect();
        }
        socketRef.current = null;
        setSocket(null);
        setOnlineUsers([]);
        toast.error("Session expired, please login again", { id: "session-expired" });
    }

    useEffect(() => {
        setTokenRefreshFailCallback(handleTokenRefreshFail);
        return () => {
            setTokenRefreshFailCallback(null);
        }
    }, [handleTokenRefreshFail]);

    //check if user is authenticated and set user data and connect to socket
    const checkAuth = async () => {
        try {
            // Restores the session from the httpOnly refresh cookie (no token in localStorage)
            const data = await refreshSession();
            setAuthUser(data.userData);
            connectSocket(data.userData);
        } catch {
            // No valid session cookie: user simply isn't logged in
            setAccessToken(null);
            setAuthUser(null);
        } finally {
            setLoading(false);
        }
    };

    //login func to handle socket connection on login
    const login = async (state, credentials) => {
        try {
            const { data } = await axiosInstance.post(`/api/auth/${state}`, credentials);
            if (data?.success) {
                setAccessToken(data.token);
                setAuthUser(data.userData);
                connectSocket(data.userData);
                toast.success(data.message);
                return { success: true, user: data.userData, isSignup: state === 'signup' };
            } else {
                toast.error(data.message);
                return { success: false, message: data.message };
            }
        } catch (error) {
            const errorMessage = error.response?.data?.message || error.message || "An error occurred";
            toast.error(errorMessage);
            return { success: false, message: errorMessage };
        }
    }

    //logout func to disconnect socket on logout
    const logout = async () => {
        try {
            await axiosInstance.post('/api/auth/logout');
        } catch (error) {
            console.error("Logout error:", error);
        }
        const s = socketRef.current;
        if (s) {
            s.removeAllListeners();
            s.disconnect();
        }
        socketRef.current = null;
        setAuthUser(null);
        setOnlineUsers([]);
        setAccessToken(null);
        setSocket(null);
        toast.success("Logged out successfully");
    }

    //update profile func to update authUser state
    const updateProfile = async (formData) => {
        try {
            const { data } = await axiosInstance.put("/api/auth/update-profile", formData, {
                headers: {
                    'Content-Type': 'multipart/form-data',
                },
            });
            if (data?.success) {
                setAuthUser(data.updatedUser);
                toast.success("Profile updated successfully");
                return { success: true, user: data.updatedUser };
            } else {
                toast.error(data.message);
                return { success: false, message: data.message };
            }

        } catch (error) {
            const errorMessage = error.response?.data?.message || error.message || "Profile update failed";
            toast.error(errorMessage);
            return { success: false, message: errorMessage };
        }
    }

    //connect socket to handle real-time events
    const connectSocket = (userData) => {
        if (!userData || socket?.connected) return;
        if (socketRef.current?.connected) return;

        const token = getAccessToken();
        if (!token) {
            console.error("No token found, cannot connect socket");
            return;
        }

        const newSocket = io(backendURL, { // this creates a new socket connection for the user to the backend
            // A function, so every (re)connect sends the *current* access token, not the one from login time
            auth: (cb) => cb({ token: getAccessToken() }),
        });
        let authRetried = false;
        newSocket.connect();
        socketRef.current = newSocket;
        setSocket(newSocket);

        newSocket.on("getOnlineUsers", (userIds) => {
            // server should emit an array of userIds;
            console.debug("getOnlineUsers payload:", userIds);
            if (Array.isArray(userIds)) {
                setOnlineUsers(userIds);
            } else if (userIds && typeof userIds === 'object') {
                try {
                    setOnlineUsers(Array.from(Object.keys(userIds)));
                } catch (e) {
                    setOnlineUsers([]);
                }
            } else {
                setOnlineUsers([]);
            }
        });

        newSocket.on('connect_error', async (err) => {
            if (!err.message.includes('Authentication error')) {
                console.error('Socket connection failed:', err.message);
                return; // network problem: socket.io keeps retrying on its own
            }
            // Access token expired while the socket was disconnected: refresh once, then reconnect
            if (!authRetried) {
                authRetried = true;
                try {
                    await refreshSession();
                    newSocket.connect();
                    return;
                } catch {
                    // fall through to session-expired handling
                }
            }
            handleTokenRefreshFail();
        });

        newSocket.on('connect', () => {
            authRetried = false;
        });

        newSocket.on('disconnect', (reason) => {
            console.log('Socket disconnected:', reason);
        });
    }

    useEffect(() => { // on initial load, check for token and set axios header
        checkAuth();
    }, []);

    const value = {
        axios: axiosInstance, // Provide axiosInstance instead of plain axios
        authUser,
        onlineUsers,
        socket,
        loading,
        login,
        logout,
        updateProfile,
    };
    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}