import axios from "axios";

//api calls go to the same site (vite proxy in dev, vercel rewrite in prod) so the refresh cookie is first-party
const apiURL = "";

// Create axios instance
const axiosInstance = axios.create({
    baseURL: apiURL,
    withCredentials: true,
});

// Token management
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

//single refresh call shared by parallel 401s
export const refreshSession = () => {
    if (!refreshPromise) {
        //plain axios to skip interceptor
        refreshPromise = axios
            .post(`${apiURL}/api/auth/refresh-token`, null, { withCredentials: true })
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

        // Only handle 401s that haven't been retried and aren't auth requests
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
