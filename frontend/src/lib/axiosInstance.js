import axios from "axios";

const backendURL = import.meta.env.VITE_BACKEND_URL;

// Create axios instance
const axiosInstance = axios.create({
    baseURL: backendURL,
    withCredentials: true,
});

// Token management (access token lives only in memory, refresh token in an httpOnly cookie)
let currentAccessToken = null;
let tokenRefreshFail = null;
let refreshPromise = null;

export const setAccessToken = (token) => {
    currentAccessToken = token;
    if (token) {
        axiosInstance.defaults.headers.common["Authorization"] = `Bearer ${token}`;
    } else {
        delete axiosInstance.defaults.headers.common["Authorization"];
    }
};

export const getAccessToken = () => currentAccessToken;

export const setTokenRefreshFailCallback = (cb) => {
    tokenRefreshFail = cb;
}

// Single-flight refresh: if several requests hit 401 at once, they all wait for ONE refresh call.
// (The server rotates the refresh token, so a second parallel refresh would look like token
// reuse and log the user out.)
export const refreshSession = () => {
    if (!refreshPromise) {
        // Plain axios so this call never goes through the interceptor below
        refreshPromise = axios
            .post(`${backendURL}/api/auth/refresh-token`, null, { withCredentials: true })
            .then(({ data }) => {
                if (!data?.success || !data.token) throw new Error("Refresh failed");
                setAccessToken(data.token);
                return data;
            })
            .finally(() => {
                refreshPromise = null;
            });
    }
    return refreshPromise;
};

// Response interceptor for automatic token refresh
axiosInstance.interceptors.response.use(
    (response) => response,
    async (error) => {
        const { config: originalRequest, response } = error;
        const url = originalRequest?.url || "";

        // Only handle 401s that haven't been retried and aren't auth requests themselves
        const isAuthCall = ["/refresh-token", "/login", "/signup", "/logout"].some((p) => url.includes(p));
        if (response?.status === 401 && originalRequest && !originalRequest._retry && !isAuthCall) {
            originalRequest._retry = true;
            try {
                const data = await refreshSession();
                originalRequest.headers.Authorization = `Bearer ${data.token}`;
                return axiosInstance(originalRequest);
            } catch {
                setAccessToken(null);
                if (tokenRefreshFail) tokenRefreshFail();
            }
        }

        return Promise.reject(error);
    }
);

export default axiosInstance;
