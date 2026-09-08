import axios from "axios";
import { toast } from "sonner";
import { API_BASE_URL } from "./config.js";
import { getRoleFromToken, clearModuleAuth } from "../utils/auth.js";
import { getCurrentLanguage } from "../i18n/language.js";

// Network error tracking to prevent spam
const networkErrorState = {
  lastErrorTime: 0,
  lastToastTime: 0,
  errorCount: 0,
  toastShown: false,
  COOLDOWN_PERIOD: 30000,
  // 30 seconds cooldown for console errors
  TOAST_COOLDOWN_PERIOD: 60000 // 60 seconds cooldown for toast notifications
};

// Validate API base URL on import
if (import.meta.env.DEV) {
  const backendUrl = API_BASE_URL.replace("/api", "");
  const frontendUrl = window.location.origin;
  if (API_BASE_URL.includes("5173") || backendUrl.includes("5173")) {
    console.error("❌ CRITICAL: API_BASE_URL is pointing to FRONTEND port (5173) instead of BACKEND port (5000)");
    console.error("💡 Current API_BASE_URL:", API_BASE_URL);
    console.error("💡 Frontend URL:", frontendUrl);
    console.error("💡 Backend should be at: http://localhost:5000");
    console.error("💡 Fix: Check .env file - VITE_API_BASE_URL should be http://localhost:5000/api");
  } else { }
}

/**
 * Create axios instance with default configuration
 */
const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  // 30 seconds
  headers: {
    "Content-Type": "application/json"
  },
  withCredentials: true // Include cookies for refresh token
});

/**
 * Get the appropriate module token based on context
 * @param {string} requestUrl - The URL of the outgoing request
 * @returns {string|null} - Access token for the current module or null
 */
function getTokenForContext(requestUrl = "") {
  const path = window.location.pathname;
  const url = requestUrl.toLowerCase();
  const isDeliveryPath = path.startsWith("/delivery") || path.startsWith("/food/delivery");
  const cleanUrl = (url.split("?")[0] || "").trim();
  const isRestaurantSubscriptionUrl =
    cleanUrl.startsWith("/subscription") || cleanUrl.startsWith("/subscriptions");

  const resolveModuleFromRequestUrl = () => {
    if (cleanUrl.startsWith("/admin/") || cleanUrl.includes("tokens/admin")) return "admin";
    if (
      (cleanUrl.startsWith("/restaurant/") || cleanUrl.includes("tokens/restaurant")) &&
      !cleanUrl.startsWith("/restaurant/list") &&
      !cleanUrl.startsWith("/restaurant/under-250")
    ) {
      return "restaurant";
    }
    if (isRestaurantSubscriptionUrl && !cleanUrl.startsWith("/admin/")) return "restaurant";
    if (cleanUrl.startsWith("/delivery/") || cleanUrl.includes("tokens/delivery")) return "delivery";
    if (cleanUrl.startsWith("/user/") || cleanUrl.includes("tokens/user") || cleanUrl.startsWith("/auth/")) {
      return "user";
    }
    return null;
  };

  const moduleFromRequest = resolveModuleFromRequestUrl();
  if (moduleFromRequest) {
    return localStorage.getItem(`${moduleFromRequest}_accessToken`);
  }

  // 1. Check Request URL first (priority) - this ensures background tasks like 
  // FCM registration use the correct token regardless of active page
  if (url.includes("/admin/") || url.includes("tokens/admin")) {
    return localStorage.getItem("admin_accessToken");
  } else if ((url.includes("/restaurant/") || url.includes("tokens/restaurant")) &&
    !url.includes("/restaurant/list") && !url.includes("/restaurant/under-250")) {
    return localStorage.getItem("restaurant_accessToken");
  } else if (url.includes("/delivery/") || url.includes("tokens/delivery")) {
    return localStorage.getItem("delivery_accessToken");
  } else if (url.includes("/user/") || url.includes("tokens/user") || url.includes("/auth/")) {
    return localStorage.getItem("user_accessToken");
  }

  // 2. Fallback to Browser Path if request URL is ambiguous
  if (path.startsWith("/admin")) {
    return localStorage.getItem("admin_accessToken") || localStorage.getItem("user_accessToken");
  } else if (path.startsWith("/restaurant") && !path.startsWith("/restaurants") && !path.startsWith("/restaurant/list") && !path.startsWith("/restaurant/under-250")) {
    // If a user is browsing a restaurant page, they won't have a restaurant token, so fallback to user token
    return localStorage.getItem("restaurant_accessToken") || localStorage.getItem("user_accessToken");
  } else if (isDeliveryPath) {
    return localStorage.getItem("delivery_accessToken") || localStorage.getItem("user_accessToken");
  } else if (path.startsWith("/user/") || path === "/") {
    return localStorage.getItem("user_accessToken");
  }

  // Fallback to legacy token for backward compatibility
  return localStorage.getItem("user_accessToken") || localStorage.getItem("accessToken");
}

/**
 * Request Interceptor
 * Adds authentication token to requests based on current route
 */
apiClient.interceptors.request.use(config => {
  // Get access token based on request URL and active module
  const requestUrl = config.url || "";
  let accessToken = getTokenForContext(requestUrl);

  // Fallback to legacy token if module-specific token not found
  if (!accessToken || accessToken.trim() === "") {
    accessToken = localStorage.getItem("accessToken");
  }

  // Ensure headers object exists
  if (!config.headers) {
    config.headers = {};
  }
  config.headers["X-Locale"] = getCurrentLanguage();

  // Debug logging for FormData requests
  if (import.meta.env.DEV && config.data instanceof FormData) { }

  // Determine if this is an authenticated route
  const path = window.location.pathname;
  const requestUrlLower = (requestUrl || "").toLowerCase();
  const requestPath = (requestUrlLower.split("?")[0] || "").trim();
  const requestModule = (() => {
    if (requestPath.startsWith("/admin/") || requestPath.includes("tokens/admin")) return "admin";
    if (
      (requestPath.startsWith("/restaurant/") || requestPath.includes("tokens/restaurant")) &&
      !requestPath.startsWith("/restaurant/list") &&
      !requestPath.startsWith("/restaurant/under-250")
    ) return "restaurant";
    if ((requestPath.startsWith("/subscription") || requestPath.startsWith("/subscriptions")) && !requestPath.startsWith("/admin/")) {
      return "restaurant";
    }
    if (requestPath.startsWith("/delivery/") || requestPath.includes("tokens/delivery")) return "delivery";
    if (requestPath.startsWith("/user/") || requestPath.includes("tokens/user") || requestPath.startsWith("/auth/")) return "user";
    return null;
  })();

  // Exclude auth-related pages from authentication requirements to avoid false warnings
  const isAuthPage =
    path.includes("/login") ||
    path.includes("/otp") ||
    path.includes("/register") ||
    path.includes("/sign-in") ||
    path.includes("/sign-up") ||
    path.includes("/auth/");

  // Check if this is a public restaurant route (should not require authentication)
  const isPublicRestaurantRoute =
    requestUrl.includes("/restaurant/list") ||
    requestUrl.includes("/restaurant/under-250") ||
    (requestUrl.includes("/restaurant/") &&
      !requestUrl.includes("/restaurant/outlet-timings") &&
      !requestUrl.includes("/restaurant/orders") &&
      !requestUrl.includes("/restaurant/reviews") &&
      !requestUrl.includes("/restaurant/preferences") &&
      !requestUrl.includes("/restaurant/auth") &&
      !requestUrl.includes("/restaurant/menu") &&
      !requestUrl.includes("/restaurant/profile") &&
      !requestUrl.includes("/restaurant/staff") &&
      !requestUrl.includes("/restaurant/offers") &&
      !requestUrl.includes("/restaurant/inventory") &&
      !requestUrl.includes("/restaurant/categories") &&
      !requestUrl.includes("/restaurant/onboarding") &&
      !requestUrl.includes("/restaurant/delivery-status") &&
      !requestUrl.includes("/restaurant/delivery-pricing") &&
      !requestUrl.includes("/restaurant/finance") &&
      !requestUrl.includes("/restaurant/wallet") &&
      !requestUrl.includes("/restaurant/analytics") &&
      !requestUrl.includes("/restaurant/complaints") &&
      !requestUrl.includes("/restaurant/challenges") &&
      !requestUrl.includes("/restaurant/preferences") &&
      (requestUrl.match(/\/restaurant\/[^/]+$/) ||
        requestUrl.match(/\/restaurant\/[^/]+\/menu/) ||
        requestUrl.match(/\/restaurant\/[^/]+\/addons/) ||
        requestUrl.match(/\/restaurant\/[^/]+\/inventory/) ||
        requestUrl.match(/\/restaurant\/[^/]+\/offers/)));

  const isDeliveryPath = path.startsWith("/delivery") || path.startsWith("/food/delivery");
  const isAuthenticatedRoute = !isAuthPage && (
    requestModule !== null ||
    (path.startsWith("/admin") || path.startsWith("/restaurant") && !path.startsWith("/restaurants") && !isPublicRestaurantRoute || isDeliveryPath)
  ) && !isPublicRestaurantRoute;

  // For authenticated routes, ALWAYS ensure Authorization header is set if we have a token
  // This ensures FormData requests and other requests always have the token
  if (isAuthenticatedRoute) {
    // If no Authorization header or invalid format, set it
    if (!config.headers.Authorization || typeof config.headers.Authorization === "string" && !config.headers.Authorization.startsWith("Bearer ")) {
      if (accessToken && accessToken.trim() !== "" && accessToken !== "null" && accessToken !== "undefined") {
        config.headers.Authorization = `Bearer ${accessToken.trim()}`;
        if (import.meta.env.DEV && config.data instanceof FormData) { }
      } else {
        // Log warning in development if token is missing for authenticated routes
        if (import.meta.env.DEV) {
          console.warn(`[API Interceptor] No access token found for authenticated route: ${path}. Request may fail with 401.`);
          console.warn(`[API Interceptor] Available tokens:`, {
            admin: localStorage.getItem("admin_accessToken") ? "exists" : "missing",
            restaurant: localStorage.getItem("restaurant_accessToken") ? "exists" : "missing",
            delivery: localStorage.getItem("delivery_accessToken") ? "exists" : "missing",
            user: localStorage.getItem("user_accessToken") ? "exists" : "missing",
            legacy: localStorage.getItem("accessToken") ? "exists" : "missing"
          });
        }
      }
    } else {
      // Authorization header already set (from getAuthConfig), log in dev mode for FormData
      if (import.meta.env.DEV && config.data instanceof FormData) { }
    }
  } else {
    // For non-authenticated routes (including public restaurant routes), don't add token
    // Public routes like /restaurant/list should work without authentication
    if (isPublicRestaurantRoute) {
      // Remove any existing Authorization header for public routes
      delete config.headers.Authorization;
    } else if (!config.headers.Authorization && accessToken && accessToken.trim() !== "" && accessToken !== "null" && accessToken !== "undefined") {
      // For other non-authenticated routes, add token if available (for optional auth)
      config.headers.Authorization = `Bearer ${accessToken.trim()}`;
    }
  }

  // If data is FormData, remove Content-Type header to let axios set it with boundary
  // BUT: Make sure Authorization header is preserved
  if (config.data instanceof FormData) {
    // Preserve Authorization header before removing Content-Type
    const authHeader = config.headers.Authorization;
    // Remove Content-Type to let axios set it with proper boundary
    delete config.headers["Content-Type"];
    // Always restore Authorization header if it was set (critical for authentication)
    if (authHeader) {
      config.headers.Authorization = authHeader;
      if (import.meta.env.DEV) { }
    } else if (accessToken && accessToken.trim() !== "" && accessToken !== "null" && accessToken !== "undefined") {
      // If no auth header but we have a token, add it
      config.headers.Authorization = `Bearer ${accessToken.trim()}`;
      if (import.meta.env.DEV) { }
    }
  }
  return config;
}, error => {
  return Promise.reject(error);
});

/**
 * Response Interceptor
 * Handles token refresh and error responses
 */
apiClient.interceptors.response.use(response => {
  // Reset network error state on successful response (backend is back online)
  if (networkErrorState.errorCount > 0) {
    networkErrorState.errorCount = 0;
    networkErrorState.lastErrorTime = 0;
    networkErrorState.toastShown = false;
    if (import.meta.env.DEV) { }
  }

  // If response contains new access token, store it for the current module
  if (response.data?.accessToken) {
    const currentPath = window.location.pathname;
    const isDeliveryPath = currentPath.startsWith("/delivery") || currentPath.startsWith("/food/delivery");
    let tokenKey = "accessToken"; // fallback
    let expectedRole = "user";
    if (currentPath.startsWith("/admin")) {
      tokenKey = "admin_accessToken";
      expectedRole = "admin";
    } else if (currentPath.startsWith("/restaurant") && !currentPath.startsWith("/restaurants")) {
      // /restaurant/* is for restaurant module, /restaurants/* is for user module viewing restaurants
      tokenKey = "restaurant_accessToken";
      expectedRole = "restaurant";
    } else if (isDeliveryPath) {
      tokenKey = "delivery_accessToken";
      expectedRole = "delivery";
    } else if (currentPath.startsWith("/user") || currentPath === "/" || currentPath.startsWith("/restaurants")) {
      tokenKey = "user_accessToken";
      expectedRole = "user";
    }
    const token = response.data.accessToken;
    const role = getRoleFromToken(token);

    // Only store the token if the role matches the current module
    if (!role || role !== expectedRole) {
      clearModuleAuth(tokenKey.replace("_accessToken", ""));
    } else {
      localStorage.setItem(tokenKey, token);
    }
  }
  return response;
}, async error => {
  const originalRequest = error.config;
  const errorData = error.response?.data;
  const rawMessage = errorData?.message || errorData?.error || error.message || "";
  const lowerMessage = String(rawMessage).toLowerCase();
  const isSubscription403 =
    error.response?.status === 403 &&
    (lowerMessage.includes("subscription") ||
      lowerMessage.includes("plan does not include") ||
      lowerMessage.includes("active subscription is required"));

  if (isSubscription403 && typeof window !== "undefined") {
    window.dispatchEvent(new Event("noPlanPopupToggle"));
  }

  // For subscription-blocked GET calls, return a handled response so screens don't spam catch logs.
  if (isSubscription403 && (originalRequest?.method || "get").toLowerCase() === "get") {
    return {
      ...error.response,
      data: {
        ...(error.response?.data || {}),
        success: false,
        subscriptionBlocked: true,
      },
    };
  }

  // If error is 401 and we haven't tried to refresh yet
  if (error.response?.status === 401 && !originalRequest._retry) {
    originalRequest._retry = true;
    try {
      // Determine which module's refresh endpoint using request module first (works in WebView too)
      const currentPath = window.location.pathname;
      const isDeliveryPath = currentPath.startsWith("/delivery") || currentPath.startsWith("/food/delivery");
      let refreshEndpoint = "/auth/refresh-token"; // default to user auth

      const requestPath = (originalRequest?.url || "").toLowerCase().split("?")[0];
      const moduleFromRequest =
        requestPath.startsWith("/admin/") ? "admin" :
          ((requestPath.startsWith("/restaurant/") || requestPath.startsWith("/subscription") || requestPath.startsWith("/subscriptions")) ? "restaurant" :
            (requestPath.startsWith("/delivery/") ? "delivery" : null));

      if (moduleFromRequest === "admin" || currentPath.startsWith("/admin")) {
        refreshEndpoint = "/admin/auth/refresh-token";
      } else if (moduleFromRequest === "restaurant" || (currentPath.startsWith("/restaurant") && !currentPath.startsWith("/restaurants"))) {
        // /restaurant/* is for restaurant module, /restaurants/* is for user module viewing restaurants
        refreshEndpoint = "/restaurant/auth/refresh-token";
      } else if (moduleFromRequest === "delivery" || isDeliveryPath) {
        refreshEndpoint = "/delivery/auth/refresh-token";
      }

      // Try to refresh the token.
      // Delivery: prefer module-specific refresh token from localStorage so a shared
      // httpOnly `refreshToken` cookie (e.g. from admin login) cannot block refresh.
      const isDeliveryRefresh = refreshEndpoint === "/delivery/auth/refresh-token";
      const deliveryRefreshToken = isDeliveryRefresh
        ? localStorage.getItem("delivery_refreshToken")
        : null;
      const refreshRequestConfig = {
        withCredentials: true,
        headers: {},
      };
      if (deliveryRefreshToken) {
        refreshRequestConfig.headers["x-refresh-token"] = deliveryRefreshToken;
        refreshRequestConfig.withCredentials = false;
      }

      const response = await axios.post(
        `${API_BASE_URL}${refreshEndpoint}`,
        {},
        refreshRequestConfig
      );
      const {
        accessToken
      } = response.data.data || response.data;
      if (accessToken) {
        // Determine which module's token to update (prefer request module over current route)
        const currentPath = window.location.pathname;
        const isDeliveryPath = currentPath.startsWith("/delivery") || currentPath.startsWith("/food/delivery");
        let tokenKey = "accessToken"; // fallback
        let expectedRole = "user";
        if (moduleFromRequest === "admin" || currentPath.startsWith("/admin")) {
          tokenKey = "admin_accessToken";
          expectedRole = "admin";
        } else if (moduleFromRequest === "restaurant" || (currentPath.startsWith("/restaurant") && !currentPath.startsWith("/restaurants"))) {
          // /restaurant/* is for restaurant module, /restaurants/* is for user module viewing restaurants
          tokenKey = "restaurant_accessToken";
          expectedRole = "restaurant";
        } else if (moduleFromRequest === "delivery" || isDeliveryPath) {
          tokenKey = "delivery_accessToken";
          expectedRole = "delivery";
        } else if (currentPath.startsWith("/user") || currentPath === "/" || currentPath.startsWith("/restaurants")) {
          // User module includes /restaurants/* paths
          tokenKey = "user_accessToken";
          expectedRole = "user";
        }
        const role = getRoleFromToken(accessToken);

        // Only store token if role matches expected module; otherwise treat as invalid for this module
        if (!role || role !== expectedRole) {
          clearModuleAuth(tokenKey.replace("_accessToken", ""));
          throw new Error("Role mismatch on refreshed token");
        }

        // Store new access token for the current module
        localStorage.setItem(tokenKey, accessToken);

        // Retry original request with new token
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return apiClient(originalRequest);
      }
    } catch (refreshError) {
      const currentPath = window.location.pathname;

      // Show error toast in development mode for refresh errors
      if (import.meta.env.DEV) {
        const refreshErrorMessage = refreshError.response?.data?.message || refreshError.response?.data?.error || refreshError.message || "Token refresh failed";
        const refreshErrorMessageLower = String(refreshErrorMessage).toLowerCase();
        const isRestaurantRejectedPath = currentPath.startsWith("/restaurant/rejected");
        const isOnboardingInactiveRefreshError =
          currentPath.startsWith("/restaurant/onboarding") &&
          refreshErrorMessageLower.includes("restaurant account is inactive");
        const isRejectedInactiveRefreshError =
          isRestaurantRejectedPath &&
          (refreshErrorMessageLower.includes("restaurant account is inactive") ||
            refreshErrorMessageLower.includes("wait for admin approval"));

        if (!isOnboardingInactiveRefreshError && !isRejectedInactiveRefreshError) {
          toast.error(refreshErrorMessage, {
            duration: 3000,
            style: {
              background: "linear-gradient(135deg, #ef4444 0%, #dc2626 100%)",
              color: "#ffffff",
              border: "1px solid #b91c1c",
              borderRadius: "12px",
              padding: "16px",
              fontSize: "14px",
              fontWeight: "500",
              boxShadow: "0 10px 25px -5px rgba(239, 68, 68, 0.3), 0 8px 10px -6px rgba(239, 68, 68, 0.2)"
            },
            className: "error-toast"
          });
        }
      }

      // Refresh failed, clear module-specific token and redirect to login
      // BUT: Don't auto-redirect on certain pages - let them handle errors gracefully
      const isDeliveryPath = currentPath.startsWith("/delivery") || currentPath.startsWith("/food/delivery");
      const isOnboardingPage = currentPath.includes("/onboarding");
      const isLandingPageManagement = currentPath.includes("/hero-banner-management") || currentPath.includes("/landing-page");

      // For landing page management, don't auto-logout on 401 - let component handle it
      // Only auto-logout for other pages after token refresh fails
      if (!isOnboardingPage && !isLandingPageManagement) {
        if (currentPath.startsWith("/admin")) {
          localStorage.removeItem("admin_accessToken");
          localStorage.removeItem("admin_authenticated");
          localStorage.removeItem("admin_user");
          window.location.href = "/admin/login";
        } else if (currentPath.startsWith("/restaurant") && !currentPath.startsWith("/restaurants")) {
          // /restaurant/* is for restaurant module, /restaurants/* is for user module viewing restaurants
          localStorage.removeItem("restaurant_accessToken");
          localStorage.removeItem("restaurant_authenticated");
          localStorage.removeItem("restaurant_user");
          window.location.href = "/restaurant/login";
        } else if (isDeliveryPath) {
          localStorage.removeItem("delivery_accessToken");
          localStorage.removeItem("delivery_authenticated");
          localStorage.removeItem("delivery_user");
          window.location.href = "/delivery/sign-in";
        } else {
          // User module includes /restaurants/* paths
          localStorage.removeItem("user_accessToken");
          localStorage.removeItem("user_authenticated");
          localStorage.removeItem("user");
          window.location.href = "/user/auth/sign-in";
        }
      }

      // For onboarding page, reject the promise so component can handle it
      return Promise.reject(refreshError);
    }
  }

  // Handle network errors specifically (backend not running)
  if (error.code === "ERR_NETWORK" || error.message === "Network Error") {
    if (import.meta.env.DEV) {
      const now = Date.now();
      const timeSinceLastError = now - networkErrorState.lastErrorTime;
      const timeSinceLastToast = now - networkErrorState.lastToastTime;

      // Only log console errors if cooldown period has passed
      if (timeSinceLastError >= networkErrorState.COOLDOWN_PERIOD) {
        networkErrorState.errorCount++;
        networkErrorState.lastErrorTime = now;

        // Log error details (only once per cooldown period)
        if (networkErrorState.errorCount === 1) {
          // Network error logging removed - errors handled via toast notifications
        } else {
          // For subsequent errors, show a brief message
          console.warn(`⚠️ Network Error (${networkErrorState.errorCount}x) - Backend still not connected`);
        }
      }

      // Only show toast if cooldown period has passed
      if (timeSinceLastToast >= networkErrorState.TOAST_COOLDOWN_PERIOD) {
        networkErrorState.lastToastTime = now;
        networkErrorState.toastShown = true;

        // Show helpful error message (only once per minute)
        toast.error(`Backend not connected! Start server: cd appzetofood/backend && npm run dev`, {
          duration: 10000,
          id: "network-error-toast",
          // Use ID to prevent duplicate toasts
          style: {
            background: "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)",
            color: "#ffffff",
            border: "1px solid #b45309",
            borderRadius: "12px",
            padding: "16px",
            fontSize: "14px",
            fontWeight: "500",
            boxShadow: "0 10px 25px -5px rgba(245, 158, 11, 0.3), 0 8px 10px -6px rgba(245, 158, 11, 0.2)"
          },
          className: "network-error-toast"
        });
      }
    }
    return Promise.reject(error);
  }

  // Handle timeout errors (ECONNABORTED)
  if (error.code === "ECONNABORTED" || error.message?.includes("timeout")) {
    // Timeout errors are usually due to slow backend or network issues
    // Don't spam console with timeout errors, but handle them gracefully
    if (import.meta.env.DEV) {
      const now = Date.now();
      const timeSinceLastError = now - networkErrorState.lastErrorTime;
      const timeSinceLastToast = now - networkErrorState.lastToastTime;

      // Only log console errors if cooldown period has passed
      if (timeSinceLastError >= networkErrorState.COOLDOWN_PERIOD) {
        networkErrorState.errorCount++;
        networkErrorState.lastErrorTime = now;
      }

      // Only show toast if cooldown period has passed
      if (timeSinceLastToast >= networkErrorState.TOAST_COOLDOWN_PERIOD) {
        networkErrorState.lastToastTime = now;

        // Show helpful error message (only once per minute)
        toast.error(`Request timeout - Backend may be slow or not responding. Check server status.`, {
          duration: 8000,
          id: "timeout-error-toast",
          // Use ID to prevent duplicate toasts
          style: {
            background: "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)",
            color: "#ffffff",
            border: "1px solid #b45309",
            borderRadius: "12px",
            padding: "16px",
            fontSize: "14px",
            fontWeight: "500",
            boxShadow: "0 10px 25px -5px rgba(245, 158, 11, 0.3), 0 8px 10px -6px rgba(245, 158, 11, 0.2)"
          },
          className: "timeout-error-toast"
        });
      }
    }
    return Promise.reject(error);
  }

  // Handle 404 errors (route not found)
  if (error.response?.status === 404) {
    if (import.meta.env.DEV) {
      const url = error.config?.url || "unknown";
      const fullUrl = error.config?.baseURL ? `${error.config.baseURL}${url}` : url;
      // 404 error logging removed - errors handled via toast notifications

      // Show toast for auth routes (important)
      if (url.includes("/auth/") || url.includes("/send-otp") || url.includes("/verify-otp")) {
        toast.error("Auth API endpoint not found. Make sure backend is running on port 5000.", {
          duration: 8000,
          style: {
            background: "linear-gradient(135deg, #ef4444 0%, #dc2626 100%)",
            color: "#ffffff",
            border: "1px solid #b91c1c",
            borderRadius: "12px",
            padding: "16px",
            fontSize: "14px",
            fontWeight: "500"
          }
        });
      }
      // Show toast for restaurant routes (but not for getRestaurantById which can legitimately return 404)
      else if (url.includes("/restaurant/")) {
        // Only show error for critical restaurant endpoints like /restaurant/list
        // Individual restaurant lookups (like /restaurant/:id) can legitimately return 404 if restaurant doesn't exist
        // So we silently handle those 404s
        const isIndividualRestaurantLookup = /\/restaurant\/[a-f0-9]{24}$/i.test(url) || url.match(/\/restaurant\/[^/]+$/) && !url.includes("/restaurant/list");
        if (!isIndividualRestaurantLookup && url.includes("/restaurant/list")) {
          toast.error("Restaurant API endpoint not found. Check backend routes.", {
            duration: 5000,
            style: {
              background: "linear-gradient(135deg, #ef4444 0%, #dc2626 100%)",
              color: "#ffffff",
              border: "1px solid #b91c1c",
              borderRadius: "12px",
              padding: "16px",
              fontSize: "14px",
              fontWeight: "500"
            }
          });
        }
        // Silently handle 404 for individual restaurant lookups (getRestaurantById)
        // These are expected to fail if restaurant doesn't exist in DB
      }
    }
    return Promise.reject(error);
  }

  // Show error toast in development mode only
  if (import.meta.env.DEV) {
    // Feature lock UI handles these; skip popup spam.
    if (isSubscription403) {
      return Promise.reject(error);
    }

    // Extract error messages from various possible locations
    // Handle array of error messages (common in validation errors)
    let errorMessages = [];
    if (Array.isArray(errorData?.message)) {
      errorMessages = errorData.message;
    } else if (Array.isArray(errorData?.errors)) {
      errorMessages = errorData.errors.map(err => err.message || err);
    } else if (errorData?.message) {
      errorMessages = [errorData.message];
    } else if (errorData?.error) {
      errorMessages = [errorData.error];
    } else if (errorData?.data?.message) {
      errorMessages = Array.isArray(errorData.data.message) ? errorData.data.message : [errorData.data.message];
    } else if (error.message) {
      errorMessages = [error.message];
    } else {
      errorMessages = ["An error occurred"];
    }

    // Prevent duplicate toasts for the same message within 10 seconds
    const toastCache = window._errorToastCache || {};
    window._errorToastCache = toastCache;
    const currentPath = window.location.pathname;
    const isOnboardingPath = currentPath.startsWith("/restaurant/onboarding");
    const isRejectedPath = currentPath.startsWith("/restaurant/rejected");
    const isAuthPath =
      currentPath.includes("/login") ||
      currentPath.includes("/otp") ||
      currentPath.includes("/signup") ||
      currentPath.includes("/sign-in") ||
      currentPath.includes("/sign-up") ||
      currentPath.includes("/forgot-password") ||
      currentPath.includes("/auth/");

    // Show beautiful error toast for each error message
    errorMessages.forEach((errorMessage, index) => {
      const errorMessageLower = String(errorMessage || "").toLowerCase();
      const isOnboardingInactiveMessage =
        isOnboardingPath &&
        (errorMessageLower.includes("restaurant account is inactive") ||
          errorMessageLower.includes("wait for admin approval"));
      const isAuthInactiveMessage =
        isAuthPath &&
        (errorMessageLower.includes("restaurant account is inactive") ||
          errorMessageLower.includes("wait for admin approval"));
      const isRejectedInactiveMessage =
        isRejectedPath &&
        (errorMessageLower.includes("restaurant account is inactive") ||
          errorMessageLower.includes("wait for admin approval"));

      // During onboarding, suppress inactive-account toasts so the flow isn't blocked/noisy.
      // The onboarding page will handle its own validation/errors.
      if (isOnboardingInactiveMessage) {
        return;
      }
      // On auth pages, suppress inactive-account toasts from background preference calls.
      if (isAuthInactiveMessage) {
        return;
      }
      // On the dedicated rejected screen, suppress pending/inactive approval toasts.
      if (isRejectedInactiveMessage) {
        return;
      }

      const now = Date.now();
      const lastShown = toastCache[errorMessage] || 0;

      // If same message shown in last 10 seconds, skip
      if (now - lastShown < 10000) {
        return;
      }

      toastCache[errorMessage] = now;

      // Add slight delay for multiple toasts to appear sequentially
      setTimeout(() => {
        toast.error(errorMessage, {
          duration: 5000,
          style: {
            background: "linear-gradient(135deg, #ef4444 0%, #dc2626 100%)",
            color: "#ffffff",
            border: "1px solid #b91c1c",
            borderRadius: "12px",
            padding: "16px",
            fontSize: "14px",
            fontWeight: "500",
            boxShadow: "0 10px 25px -5px rgba(239, 68, 68, 0.3), 0 8px 10px -6px rgba(239, 68, 68, 0.2)"
          },
          className: "error-toast"
        });
      }, index * 100); // Stagger multiple toasts by 100ms
    });
  }

  // Handle other errors
  return Promise.reject(error);
});
export default apiClient;
