/**
 * API Client
 * Centralized API client for all modules (user, restaurant, delivery, admin)
 *
 * Usage:
 * import api from '@/lib/api'
 *
 * // GET request
 * const response = await api.get('/user/profile')
 *
 * // POST request
 * const response = await api.post('/auth/login', { email, password })
 *
 * // PUT request
 * const response = await api.put('/user/profile', { name, email })
 *
 * // DELETE request
 * const response = await api.delete('/user/addresses/:id')
 */

import apiClient from "./axios.js";
import { API_ENDPOINTS } from "./config.js";
import { getCachedResource, invalidateCachedResource } from "./requestCache.js";

// Export the configured axios instance
export default apiClient;

// Export API endpoints for convenience
export { API_ENDPOINTS };

// Export helper functions for common operations
export const api = {
  // GET request
  get: (url, config = {}) => {
    return apiClient.get(url, config);
  },

  // POST request
  post: (url, data = {}, config = {}) => {
    return apiClient.post(url, data, config);
  },

  // PUT request
  put: (url, data = {}, config = {}) => {
    return apiClient.put(url, data, config);
  },

  // PATCH request
  patch: (url, data = {}, config = {}) => {
    return apiClient.patch(url, data, config);
  },

  // DELETE request
  delete: (url, config = {}) => {
    return apiClient.delete(url, config);
  },
};

// Public cached GET helper used by delivery V2 utilities
export const publicGetOnce = (url, options = {}) => {
  const { force = false, ttl = 5 * 60 * 1000, config = {} } = options;
  const key = `public:${url}`;
  return getCachedResource(
    key,
    () => apiClient.get(url, config),
    { ttl, force }
  );
};

// Export auth helper functions
export const authAPI = {
  // Send OTP (supports both phone and email)
  sendOTP: (phone = null, purpose = "login", email = null) => {
    const payload = { purpose };
    if (phone) payload.phone = phone;
    if (email) payload.email = email;
    return apiClient.post(API_ENDPOINTS.AUTH.SEND_OTP, payload);
  },

  // Verify OTP (supports both phone and email)
  // 'password' is used only for email/password registrations (e.g. admin signup)
  verifyOTP: (
    phone = null,
    otp,
    purpose = "login",
    name = null,
    email = null,
    role = "user",
    password = null,
  ) => {
    const payload = {
      otp,
      purpose,
      role,
    };
    if (phone != null) payload.phone = phone;
    if (email != null) payload.email = email;
    if (name != null) payload.name = name;
    if (password != null) payload.password = password; // don't send null, Joi expects string
    return apiClient.post(API_ENDPOINTS.AUTH.VERIFY_OTP, payload);
  },

  // Register with email/password
  register: (name, email, password, phone = null, role = "user") => {
    return apiClient.post(API_ENDPOINTS.AUTH.REGISTER, {
      name,
      email,
      password,
      phone,
      role,
    });
  },

  // Login with email/password
  login: (email, password, role = null) => {
    const payload = { email, password };
    if (role) payload.role = role;
    return apiClient.post(API_ENDPOINTS.AUTH.LOGIN, payload);
  },

  // Login/Register via Firebase Google ID token
  firebaseGoogleLogin: (idToken, role = "restaurant") => {
    return apiClient.post(API_ENDPOINTS.AUTH.FIREBASE_GOOGLE_LOGIN, {
      idToken,
      role,
    });
  },

  // Refresh token
  refreshToken: () => {
    return apiClient.post(API_ENDPOINTS.AUTH.REFRESH_TOKEN);
  },

  // Logout
  logout: () => {
    return apiClient.post(API_ENDPOINTS.AUTH.LOGOUT);
  },

  // Get current user
  getCurrentUser: (options = {}) => {
    const { force = false } = options;
    return getCachedResource(
      "auth:current-user",
      () => apiClient.get(API_ENDPOINTS.AUTH.ME),
      { ttl: 5 * 60 * 1000, force }
    );
  },

  googleNativeLogin: (data) => {
    return apiClient.post(API_ENDPOINTS.AUTH.NATIVE_GOOGLE_LOGIN, data);
  },
};

// Export user API helper functions
export const userAPI = {
  // Get user profile
  getProfile: () => {
    return apiClient.get(API_ENDPOINTS.USER.PROFILE);
  },

  // Update user profile
  updateProfile: (data) => {
    return apiClient.put(API_ENDPOINTS.USER.PROFILE, data);
  },

  // Delete user account
  deleteAccount: () => {
    return apiClient.delete(API_ENDPOINTS.USER.PROFILE);
  },

  // Upload profile image
  uploadProfileImage: (file) => {
    const formData = new FormData();
    formData.append("image", file);
    return apiClient.post("/user/profile/avatar", formData, {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    });
  },

  // Get user addresses
  getAddresses: (options = {}) => {
    const { force = false } = options;
    return getCachedResource(
      "user:addresses",
      () => apiClient.get(API_ENDPOINTS.USER.ADDRESSES),
      { ttl: 5 * 60 * 1000, force }
    );
  },

  // Add address
  addAddress: (address) => {
    invalidateCachedResource("user:addresses");
    return apiClient.post(API_ENDPOINTS.USER.ADDRESSES, address);
  },

  // Update address
  updateAddress: (addressId, address) => {
    invalidateCachedResource("user:addresses");
    return apiClient.put(
      `${API_ENDPOINTS.USER.ADDRESSES}/${addressId}`,
      address,
    );
  },

  // Delete address
  deleteAddress: (addressId) => {
    invalidateCachedResource("user:addresses");
    return apiClient.delete(`${API_ENDPOINTS.USER.ADDRESSES}/${addressId}`);
  },

  // Get user preferences
  getPreferences: () => {
    return apiClient.get(API_ENDPOINTS.USER.PREFERENCES);
  },

  // Update preferences
  updatePreferences: (preferences) => {
    return apiClient.put(API_ENDPOINTS.USER.PREFERENCES, preferences);
  },

  // Get wallet
  getWallet: () => {
    return apiClient.get(API_ENDPOINTS.USER.WALLET);
  },

  // Get wallet transactions
  getWalletTransactions: (params = {}) => {
    return apiClient.get(`${API_ENDPOINTS.USER.WALLET}/transactions`, {
      params,
    });
  },

  // Create Razorpay order for wallet top-up
  createWalletTopupOrder: (amount) => {
    return apiClient.post(`${API_ENDPOINTS.USER.WALLET}/create-topup-order`, {
      amount,
    });
  },

  // Verify payment and add money to wallet
  verifyWalletTopupPayment: (data) => {
    return apiClient.post(
      `${API_ENDPOINTS.USER.WALLET}/verify-topup-payment`,
      data,
    );
  },

  // Add money to wallet (direct - internal use)
  addMoneyToWallet: (data) => {
    return apiClient.post(`${API_ENDPOINTS.USER.WALLET}/add-money`, data);
  },

  // Get user orders
  getOrders: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.USER.ORDERS, { params });
  },

  // Get user location
  getLocation: () => {
    return apiClient.get(API_ENDPOINTS.USER.LOCATION);
  },

  // Update user location
  updateLocation: (locationData) => {
    return apiClient.put(API_ENDPOINTS.USER.LOCATION, locationData);
  },

  triggerTestPush: () => {
    return apiClient.post('/notification/test/user');
  },
};

// Export location API helper functions
export const locationAPI = {
  // Reverse geocode coordinates to address
  reverseGeocode: (lat, lng) => {
    return apiClient.get(API_ENDPOINTS.LOCATION.REVERSE_GEOCODE, {
      params: { lat, lng },
    });
  },
  // Get nearby locations
  getNearbyLocations: (lat, lng, radius = 500, query = "") => {
    return apiClient.get(API_ENDPOINTS.LOCATION.NEARBY, {
      params: { lat, lng, radius, query },
    });
  },
};

// Export zone API helper functions
export const zoneAPI = {
  // Detect user's zone based on location
  detectZone: (lat, lng) => {
    return apiClient.get(API_ENDPOINTS.ZONE.DETECT, {
      params: { lat, lng },
    });
  },
  // Get all active zones (public)
  getActiveZones: () => {
    return apiClient.get(API_ENDPOINTS.ZONE.ACTIVE);
  },
};

// Export restaurant API helper functions
export const restaurantAPI = {
  // Restaurant Authentication
  sendOTP: (phone = null, purpose = "login", email = null) => {
    const payload = { purpose };
    if (phone) payload.phone = phone;
    if (email) payload.email = email;
    return apiClient.post(API_ENDPOINTS.RESTAURANT.AUTH.SEND_OTP, payload);
  },

  verifyOTP: (
    phone = null,
    otp,
    purpose = "login",
    name = null,
    email = null,
    password = null,
  ) => {
    const payload = {
      otp,
      purpose,
    };
    if (phone != null) payload.phone = phone;
    if (email != null) payload.email = email;
    if (name != null) payload.name = name;
    if (password != null) payload.password = password;
    return apiClient.post(API_ENDPOINTS.RESTAURANT.AUTH.VERIFY_OTP, payload);
  },

  register: (
    name,
    email,
    password,
    phone = null,
    ownerName = null,
    ownerEmail = null,
    ownerPhone = null,
  ) => {
    return apiClient.post(API_ENDPOINTS.RESTAURANT.AUTH.REGISTER, {
      name,
      email,
      password,
      phone,
      ownerName,
      ownerEmail,
      ownerPhone,
    });
  },

  login: (email, password) => {
    return apiClient.post(API_ENDPOINTS.RESTAURANT.AUTH.LOGIN, {
      email,
      password,
    });
  },

  firebaseGoogleLogin: (idToken) => {
    return apiClient.post(API_ENDPOINTS.RESTAURANT.AUTH.FIREBASE_GOOGLE_LOGIN, {
      idToken,
    });
  },

  googleNativeLogin: (data) => {
    return apiClient.post(API_ENDPOINTS.RESTAURANT.AUTH.NATIVE_GOOGLE_LOGIN, data);
  },

  refreshToken: () => {
    return apiClient.post(API_ENDPOINTS.RESTAURANT.AUTH.REFRESH_TOKEN);
  },

  logout: () => {
    return apiClient.post(API_ENDPOINTS.RESTAURANT.AUTH.LOGOUT);
  },

  getCurrentRestaurant: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.AUTH.ME);
  },

  reverify: () => {
    return apiClient.post(API_ENDPOINTS.RESTAURANT.AUTH.REVERIFY);
  },

  resetPassword: (email, otp, newPassword) => {
    return apiClient.post(API_ENDPOINTS.RESTAURANT.AUTH.RESET_PASSWORD, {
      email,
      otp,
      newPassword,
    });
  },

  triggerTestPush: () => {
    return apiClient.post('/notification/test/restaurant');
  },

  // Get restaurant profile
  getProfile: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.PROFILE);
  },

  // Update restaurant profile
  updateProfile: (data) => {
    return apiClient.put(API_ENDPOINTS.RESTAURANT.PROFILE, data);
  },
  getPreferences: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.PREFERENCES);
  },
  updatePreferences: (preferences) => {
    return apiClient.put(API_ENDPOINTS.RESTAURANT.PREFERENCES, preferences);
  },

  // Delete restaurant account
  deleteAccount: () => {
    return apiClient.delete(API_ENDPOINTS.RESTAURANT.PROFILE);
  },

  // Update delivery status (isAcceptingOrders)
  updateDeliveryStatus: (isAcceptingOrders) => {
    return apiClient.put(API_ENDPOINTS.RESTAURANT.DELIVERY_STATUS, {
      isAcceptingOrders,
    });
  },

  // Outlet timings
  getOutletTimings: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.OUTLET_TIMINGS);
  },

  // Public outlet timings (by restaurant id, no route conflict with /restaurant/:id)
  getOutletTimingsByRestaurantId: (restaurantId) => {
    if (!restaurantId) throw new Error("restaurantId is required");
    return apiClient.get(`/restaurant/${restaurantId}/outlet-timings`);
  },

  upsertOutletTimings: (timings) => {
    return apiClient.put(API_ENDPOINTS.RESTAURANT.OUTLET_TIMINGS, { timings });
  },

  // Delivery pricing config
  getDeliveryPricing: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.DELIVERY_PRICING);
  },

  updateDeliveryPricing: (data) => {
    return apiClient.put(API_ENDPOINTS.RESTAURANT.DELIVERY_PRICING, data);
  },

  // Upload profile image
  uploadProfileImage: (file) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiClient.post(
      `${API_ENDPOINTS.RESTAURANT.PROFILE}/image`,
      formData,
      {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      },
    );
  },

  // Upload menu image
  uploadMenuImage: (file) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiClient.post(
      `${API_ENDPOINTS.RESTAURANT.PROFILE}/menu-image`,
      formData,
      {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      },
    );
  },

  // Staff Management
  addStaff: (data) => {
    // If data is FormData, set appropriate headers
    const config =
      data instanceof FormData
        ? {
          headers: {
            "Content-Type": "multipart/form-data",
          },
        }
        : {};
    return apiClient.post(API_ENDPOINTS.RESTAURANT.STAFF, data, config);
  },
  getStaff: (role) => {
    const url = role
      ? `${API_ENDPOINTS.RESTAURANT.STAFF}?role=${role}`
      : API_ENDPOINTS.RESTAURANT.STAFF;
    return apiClient.get(url);
  },
  getStaffById: (id) => {
    return apiClient.get(`${API_ENDPOINTS.RESTAURANT.STAFF}/${id}`);
  },
  updateStaff: (id, data) => {
    return apiClient.put(`${API_ENDPOINTS.RESTAURANT.STAFF}/${id}`, data);
  },
  deleteStaff: (id) => {
    return apiClient.delete(`${API_ENDPOINTS.RESTAURANT.STAFF}/${id}`);
  },

  // Menu operations
  getMenu: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.MENU);
  },
  updateMenu: (menuData) => {
    return apiClient.put(API_ENDPOINTS.RESTAURANT.MENU, menuData);
  },
  addSection: (name, foodType = "Non-Veg") => {
    return apiClient.post(`${API_ENDPOINTS.RESTAURANT.MENU}/section`, { name, foodType });
  },
  addItemToSection: (sectionId, item) => {
    return apiClient.post(`${API_ENDPOINTS.RESTAURANT.MENU}/section/item`, {
      sectionId,
      item,
    });
  },
  addSubsectionToSection: (sectionId, name) => {
    return apiClient.post(
      `${API_ENDPOINTS.RESTAURANT.MENU}/section/subsection`,
      { sectionId, name },
    );
  },
  addItemToSubsection: (sectionId, subsectionId, item) => {
    return apiClient.post(`${API_ENDPOINTS.RESTAURANT.MENU}/subsection/item`, {
      sectionId,
      subsectionId,
      item,
    });
  },
  getMenuByRestaurantId: (restaurantId) => {
    return apiClient.get(
      API_ENDPOINTS.RESTAURANT.MENU_BY_RESTAURANT_ID.replace(
        ":id",
        restaurantId,
      ),
    );
  },

  // Get orders
  getOrders: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.ORDERS, { params });
  },

  // Get order by ID
  getOrderById: (id) => {
    return apiClient.get(
      API_ENDPOINTS.RESTAURANT.ORDER_BY_ID.replace(":id", id),
    );
  },

  // Accept order
  acceptOrder: (id, preparationTime = null) => {
    return apiClient.patch(
      API_ENDPOINTS.RESTAURANT.ORDER_ACCEPT.replace(":id", id),
      {
        preparationTime,
      },
    );
  },

  // Reject order
  rejectOrder: (id, reason = "") => {
    return apiClient.patch(
      API_ENDPOINTS.RESTAURANT.ORDER_REJECT.replace(":id", id),
      {
        reason,
      },
    );
  },

  // Mark order as preparing
  markOrderPreparing: (id, options = {}) => {
    const url = API_ENDPOINTS.RESTAURANT.ORDER_PREPARING.replace(":id", id);
    // Add resend query parameter if provided
    if (options.resend) {
      return apiClient.patch(`${url}?resend=true`);
    }
    return apiClient.patch(url);
  },

  // Mark order as ready
  markOrderReady: (id) => {
    return apiClient.patch(
      API_ENDPOINTS.RESTAURANT.ORDER_READY.replace(":id", id),
    );
  },

  // Resend delivery notification for unassigned order
  resendDeliveryNotification: (id) => {
    return apiClient.post(
      API_ENDPOINTS.RESTAURANT.ORDER_RESEND_DELIVERY_NOTIFICATION.replace(
        ":id",
        id,
      ),
    );
  },

  // Get wallet
  getWallet: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.WALLET);
  },
  getWalletTransactions: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.WALLET_TRANSACTIONS, {
      params,
    });
  },
  getWalletStats: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.WALLET_STATS, { params });
  },
  // Withdrawal
  createWithdrawalRequest: (amount) => {
    return apiClient.post(API_ENDPOINTS.RESTAURANT.WITHDRAWAL_REQUEST, {
      amount,
    });
  },
  getWithdrawalRequests: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.WITHDRAWAL_REQUESTS, {
      params,
    });
  },

  // Get analytics
  getAnalytics: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.ANALYTICS, { params });
  },

  // Get all restaurants (for user module)
  getRestaurants: (params = {}) => {
    const includesAvailabilityListing =
      params?.includeOfflineForSearch === "true" ||
      params?.includeOfflineForSearch === true ||
      params?.includeInactiveForSearch === "true" ||
      params?.includeInactiveForSearch === true;
    return getCachedResource(
      ["restaurant:list", params],
      () => apiClient.get(API_ENDPOINTS.RESTAURANT.LIST, { params }),
      { ttl: includesAvailabilityListing ? 15 * 1000 : 60 * 1000 }
    );
  },

  // Get restaurants with dishes under ₹250. Pass { zoneId, latitude, longitude } for zone and deliveryRange filtering.
  getRestaurantsUnder250: (params = {}) => {
    const query = typeof params === 'string' ? { zoneId: params } : params;
    return apiClient.get(API_ENDPOINTS.RESTAURANT.UNDER_250, { params: query });
  },

  // Get restaurant by ID or slug. Pass { latitude, longitude } to get outOfRange flag when user is beyond deliveryRange.
  getRestaurantById: (id, params = {}) => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.BY_ID.replace(":id", id), { params });
  },
  // Get coupons for item (public - for user cart)
  getCouponsByItemIdPublic: (restaurantId, itemId) => {
    return apiClient.get(
      API_ENDPOINTS.RESTAURANT.COUPONS_BY_ITEM_ID_PUBLIC.replace(
        ":restaurantId",
        restaurantId,
      ).replace(":itemId", itemId),
    );
  },
  // Get public offers (for user offers page)
  getPublicOffers: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.OFFERS_PUBLIC);
  },

  // Get restaurant by owner (for restaurant module)
  getRestaurantByOwner: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.BY_OWNER);
  },
  getMyChallenges: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.CHALLENGES, { params });
  },

  // Menu operations (for restaurant module)
  getMenu: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.MENU);
  },
  updateMenu: (menuData) => {
    return apiClient.put(API_ENDPOINTS.RESTAURANT.MENU, menuData);
  },
  addSection: (name, foodType = "Non-Veg") => {
    return apiClient.post(`${API_ENDPOINTS.RESTAURANT.MENU}/section`, { name, foodType });
  },
  addItemToSection: (sectionId, item) => {
    return apiClient.post(`${API_ENDPOINTS.RESTAURANT.MENU}/section/item`, {
      sectionId,
      item,
    });
  },
  addSubsectionToSection: (sectionId, name) => {
    return apiClient.post(
      `${API_ENDPOINTS.RESTAURANT.MENU}/section/subsection`,
      { sectionId, name },
    );
  },
  addItemToSubsection: (sectionId, subsectionId, item) => {
    return apiClient.post(`${API_ENDPOINTS.RESTAURANT.MENU}/subsection/item`, {
      sectionId,
      subsectionId,
      item,
    });
  },

  // Add-on operations
  addAddon: (addonData) => {
    return apiClient.post(API_ENDPOINTS.RESTAURANT.ADDON, addonData);
  },
  getAddons: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.ADDONS);
  },
  updateAddon: (id, addonData) => {
    return apiClient.put(
      API_ENDPOINTS.RESTAURANT.ADDON_BY_ID.replace(":id", id),
      addonData,
    );
  },
  deleteAddon: (id) => {
    return apiClient.delete(
      API_ENDPOINTS.RESTAURANT.ADDON_BY_ID.replace(":id", id),
    );
  },
  getAddonsByRestaurantId: (restaurantId) => {
    return apiClient.get(
      API_ENDPOINTS.RESTAURANT.ADDONS_BY_RESTAURANT_ID.replace(
        ":id",
        restaurantId,
      ),
    );
  },

  getMenuByRestaurantId: (restaurantId) => {
    return apiClient.get(
      API_ENDPOINTS.RESTAURANT.MENU_BY_RESTAURANT_ID.replace(
        ":id",
        restaurantId,
      ),
    );
  },

  // Menu item scheduling operations
  scheduleItemAvailability: (scheduleData) => {
    return apiClient.post(
      API_ENDPOINTS.RESTAURANT.MENU_ITEM_SCHEDULE,
      scheduleData,
    );
  },
  cancelScheduledAvailability: (scheduleId) => {
    return apiClient.delete(
      API_ENDPOINTS.RESTAURANT.MENU_ITEM_SCHEDULE_BY_ID.replace(
        ":scheduleId",
        scheduleId,
      ),
    );
  },
  getItemSchedule: (sectionId, itemId) => {
    return apiClient.get(
      API_ENDPOINTS.RESTAURANT.MENU_ITEM_SCHEDULE_BY_ITEM.replace(
        ":sectionId",
        sectionId,
      ).replace(":itemId", itemId),
    );
  },

  // Category operations (for restaurant module)
  getCategories: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.CATEGORIES);
  },
  getAllCategories: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.CATEGORIES_ALL);
  },
  createCategory: (categoryData) => {
    return apiClient.post(API_ENDPOINTS.RESTAURANT.CATEGORIES, categoryData);
  },
  updateCategory: (id, categoryData) => {
    return apiClient.put(
      API_ENDPOINTS.RESTAURANT.CATEGORY_BY_ID.replace(":id", id),
      categoryData,
    );
  },
  deleteCategory: (id) => {
    return apiClient.delete(
      API_ENDPOINTS.RESTAURANT.CATEGORY_BY_ID.replace(":id", id),
    );
  },
  reorderCategories: (categories) => {
    return apiClient.put(API_ENDPOINTS.RESTAURANT.CATEGORIES_REORDER, {
      categories,
    });
  },

  // Inventory operations (for restaurant module)
  getInventory: () => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.INVENTORY);
  },
  updateInventory: (inventoryData) => {
    return apiClient.put(API_ENDPOINTS.RESTAURANT.INVENTORY, inventoryData);
  },
  getInventoryByRestaurantId: (restaurantId) => {
    return apiClient.get(
      API_ENDPOINTS.RESTAURANT.INVENTORY_BY_RESTAURANT_ID.replace(
        ":id",
        restaurantId,
      ),
    );
  },

  // Offer operations (for restaurant module)
  createOffer: (offerData) => {
    return apiClient.post(API_ENDPOINTS.RESTAURANT.OFFERS, offerData);
  },
  getOffers: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.OFFERS, { params });
  },
  getOfferPerformance: (params = {}) => {
    return apiClient.get(`${API_ENDPOINTS.RESTAURANT.OFFERS}/performance`, { params });
  },
  getOfferById: (id) => {
    return apiClient.get(
      API_ENDPOINTS.RESTAURANT.OFFER_BY_ID.replace(":id", id),
    );
  },
  updateOfferStatus: (id, status) => {
    return apiClient.put(
      API_ENDPOINTS.RESTAURANT.OFFER_STATUS.replace(":id", id),
      { status },
    );
  },
  deleteOffer: (id) => {
    return apiClient.delete(
      API_ENDPOINTS.RESTAURANT.OFFER_BY_ID.replace(":id", id),
    );
  },
  getCouponsByItemId: (itemId) => {
    return apiClient.get(
      API_ENDPOINTS.RESTAURANT.COUPONS_BY_ITEM_ID.replace(":itemId", itemId),
    );
  },

  // Finance operations (for restaurant module)
  getFinance: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.FINANCE, { params });
  },

  // Complaint operations
  getComplaints: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.RESTAURANT.COMPLAINTS, { params });
  },
  getComplaintById: (id) => {
    return apiClient.get(
      API_ENDPOINTS.RESTAURANT.COMPLAINT_BY_ID.replace(":id", id),
    );
  },
  respondToComplaint: (id, response) => {
    return apiClient.put(
      API_ENDPOINTS.RESTAURANT.COMPLAINT_RESPOND.replace(":id", id),
      { response },
    );
  },
};

// Export marketing API helper functions
export const marketingAPI = {
  // Get the restaurant's own zone with pricing
  getMyZone: () => {
    return apiClient.get(API_ENDPOINTS.MARKETING.MY_ZONE);
  },

  // Submit new ad request
  createAdRequest: (payload) => {
    return apiClient.post(API_ENDPOINTS.MARKETING.REQUEST, payload);
  },

  // Update an existing (pending) ad request
  updateAdRequest: (adId, formData) => {
    if (!adId || adId === "undefined") {
      console.error("marketingAPI.updateAdRequest called with invalid adId:", adId);
      return Promise.reject(new Error("Invalid Advertisement ID"));
    }
    return apiClient.put(
      API_ENDPOINTS.MARKETING.UPDATE_REQUEST.replace(":adId", adId),
      formData,
      {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      }
    );
  },

  // Create Razorpay order for ad payment
  createAdPaymentOrder: (adId) => {
    if (!adId || adId === "undefined") {
      console.error("marketingAPI.createAdPaymentOrder called with invalid adId:", adId);
      return Promise.reject(new Error("Invalid Advertisement ID"));
    }
    return apiClient.post(
      API_ENDPOINTS.MARKETING.PAYMENT_CREATE_ORDER.replace(":adId", adId)
    );
  },

  // Verify ad payment
  verifyAdPayment: (paymentData) => {
    return apiClient.post(API_ENDPOINTS.MARKETING.PAYMENT_VERIFY, paymentData);
  },


  // Get authenticated restaurant's ads
  getMyAds: () => {
    return apiClient.get(API_ENDPOINTS.MARKETING.MY_ADS);
  },

  // Get ad details by ID
  getAdDetails: (adId) => {
    if (!adId || adId === "undefined") {
      console.error("marketingAPI.getAdDetails called with invalid adId:", adId);
      return Promise.reject(new Error("Invalid Advertisement ID"));
    }
    return apiClient.get(API_ENDPOINTS.MARKETING.AD_DETAILS.replace(":adId", adId));
  },

  // Track ad metric (impression/click/order)
  trackMetric: (adId, type) => {
    if (!adId || adId === "undefined") {
      console.error("marketingAPI.trackMetric called with invalid adId:", adId);
      return Promise.reject(new Error("Invalid Advertisement ID"));
    }
    return apiClient.post(API_ENDPOINTS.MARKETING.TRACK.replace(":adId", adId), { type });
  },

  // Get active ads for a zone (user app)
  getActiveAds: (zoneId) => {
    return getCachedResource(
      ["marketing:active-ads", zoneId],
      () => apiClient.get(API_ENDPOINTS.MARKETING.ACTIVE_BY_ZONE.replace(":zoneId", zoneId)),
      { ttl: 30 * 1000 }
    );
  },

  // Admin: Get all ad requests
  getAllRequests: (options = {}) => {
    const { force = false } = options;
    return getCachedResource(
      "marketing:all-requests",
      () => apiClient.get(API_ENDPOINTS.MARKETING.ALL_REQUESTS),
      { ttl: 30 * 1000, force }
    );
  },

  // Admin: Update ad status
  updateStatus: (adId, status, notes = "") => {
    if (!adId || adId === "undefined") {
      console.error("marketingAPI.updateStatus called with invalid adId:", adId);
      return Promise.reject(new Error("Invalid Advertisement ID"));
    }
    invalidateCachedResource("marketing:all-requests");
    return apiClient.put(API_ENDPOINTS.MARKETING.UPDATE_STATUS.replace(":adId", adId), { status, notes });
  },
};

// Export tier API helper functions
export const tierAPI = {
  // Tier CRUD
  getAllTiers: (options = {}) => {
    const { force = false } = options;
    return getCachedResource(
      "admin:tiers",
      () => apiClient.get('/admin/tiers'),
      { ttl: 60 * 1000, force }
    );
  },
  createTier: (data) => {
    invalidateCachedResource("admin:tiers");
    return apiClient.post('/admin/tiers', data);
  },
  updateTier: (id, data) => {
    invalidateCachedResource("admin:tiers");
    return apiClient.put(`/admin/tiers/${id}`, data);
  },
  deleteTier: (id) => {
    invalidateCachedResource("admin:tiers");
    return apiClient.delete(`/admin/tiers/${id}`);
  },
  // Drill down
  getZonesByTier: (id) => {
    return apiClient.get(`/admin/tiers/${id}/zones`);
  },
  getRestaurantsByZone: (zoneId, filter) => {
    const params = filter ? { filter } : {};
    return apiClient.get(`/admin/tiers/zones/${zoneId}/restaurants`, { params });
  }
};

// Export delivery API helper functions
export const deliveryAPI = {
  // Delivery Authentication
  sendOTP: (phone, purpose = "login") => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.AUTH.SEND_OTP, {
      phone,
      purpose,
    });
  },
  verifyOTP: (phone, otp, purpose = "login", name = null, fcmToken = null, platform = null) => {
    const payload = { phone, otp, purpose };
    // Only include name if it's provided and is a string
    if (name && typeof name === "string" && name.trim()) {
      payload.name = name.trim();
    }
    if (typeof fcmToken === "string" && fcmToken.trim()) {
      payload.fcmToken = fcmToken.trim();
    }
    if (typeof platform === "string" && platform.trim()) {
      payload.platform = platform.trim();
    }
    return apiClient.post(API_ENDPOINTS.DELIVERY.AUTH.VERIFY_OTP, payload);
  },
  refreshToken: () => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.AUTH.REFRESH_TOKEN);
  },
  logout: (token = null) => {
    const payload = typeof token === 'string' && token.trim() ? { token: token.trim() } : {};
    return apiClient.post(API_ENDPOINTS.DELIVERY.AUTH.LOGOUT, payload);
  },
  getCurrentDelivery: () => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.AUTH.ME);
  },
  getMe: () => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.AUTH.ME);
  },

  // Dashboard
  getDashboard: () => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.DASHBOARD);
  },
  getMyChallenges: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.CHALLENGES, { params });
  },

  // Wallet
  getWallet: () => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.WALLET);
  },
  getWalletBalance: () => {
    // Backward compatibility - use getWallet instead
    return apiClient.get(API_ENDPOINTS.DELIVERY.WALLET);
  },
  getWalletTransactions: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.WALLET_TRANSACTIONS, {
      params,
    });
  },
  getWalletStats: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.WALLET_STATS, { params });
  },
  createWithdrawalRequest: (data) => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.WALLET_WITHDRAW, data);
  },
  addEarning: (data) => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.WALLET_EARNINGS, data);
  },
  collectPayment: (data) => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.WALLET_COLLECT_PAYMENT, data);
  },
  claimJoiningBonus: () => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.CLAIM_JOINING_BONUS);
  },
  createDepositOrder: (amount) => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.WALLET_DEPOSIT_CREATE_ORDER, {
      amount,
    });
  },
  verifyDepositPayment: (data) => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.WALLET_DEPOSIT_VERIFY, data);
  },
  getOrderStats: (period = "all") => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.ORDER_STATS, {
      params: { period },
    });
  },
  getCashLimit: () => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.CASH_LIMIT);
  },
  getPocketDetails: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.POCKET_DETAILS, { params });
  },
  getActiveEarningAddons: () => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.EARNING_ADDONS_ACTIVE);
  },
  getReferralStats: () => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.REFERRAL_STATS);
  },

  // Get emergency help numbers
  getEmergencyHelp: () => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.EMERGENCY_HELP);
  },

  triggerTestPush: () => {
    return apiClient.post('/notification/test/delivery');
  },

  // Support Tickets
  getSupportTickets: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.SUPPORT_TICKETS, { params });
  },

  getSupportTicketById: (id) => {
    return apiClient.get(
      API_ENDPOINTS.DELIVERY.SUPPORT_TICKET_BY_ID.replace(":id", id),
    );
  },

  createSupportTicket: (data) => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.SUPPORT_TICKETS, data);
  },

  // Get delivery profile
  getProfile: () => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.PROFILE);
  },

  // Update delivery profile
  updateProfile: (data) => {
    return apiClient.put(API_ENDPOINTS.DELIVERY.PROFILE, data);
  },
  updateBankDetailsMultipart: (formData) => {
    return apiClient.put(API_ENDPOINTS.DELIVERY.PROFILE, formData, {
      headers: { "Content-Type": "multipart/form-data" }
    });
  },
  deleteAccount: () => {
    return apiClient.delete(API_ENDPOINTS.DELIVERY.PROFILE);
  },
  getPreferences: () => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.PREFERENCES);
  },
  updatePreferences: (preferences) => {
    return apiClient.put(API_ENDPOINTS.DELIVERY.PREFERENCES, preferences);
  },

  // Get orders
  getOrders: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.ORDERS, { params });
  },
  getOrderDetails: (orderId) => {
    return apiClient.get(
      API_ENDPOINTS.DELIVERY.ORDER_BY_ID.replace(":orderId", orderId),
    );
  },
  acceptOrder: (orderId, currentLocation = {}) => {
    const payload = {};
    if (currentLocation.lat !== undefined && currentLocation.lat !== null) {
      payload.currentLat = currentLocation.lat;
    }
    if (currentLocation.lng !== undefined && currentLocation.lng !== null) {
      payload.currentLng = currentLocation.lng;
    }
    return apiClient.patch(
      API_ENDPOINTS.DELIVERY.ORDER_ACCEPT.replace(":orderId", orderId),
      payload,
    );
  },
  rejectOrder: (orderId) => {
    return apiClient.patch(
      API_ENDPOINTS.DELIVERY.ORDER_REJECT.replace(":orderId", orderId),
    );
  },
  confirmReachedPickup: (orderId) => {
    return apiClient.patch(
      API_ENDPOINTS.DELIVERY.ORDER_REACHED_PICKUP.replace(":orderId", orderId),
    );
  },
  confirmOrderId: (
    orderId,
    confirmedOrderId,
    currentLocation = {},
    additionalData = {},
  ) => {
    return apiClient.patch(
      API_ENDPOINTS.DELIVERY.ORDER_CONFIRM_ID.replace(":orderId", orderId),
      {
        confirmedOrderId,
        currentLat: currentLocation.lat,
        currentLng: currentLocation.lng,
        ...additionalData,
      },
    );
  },
  confirmReachedDrop: (orderId) => {
    return apiClient.patch(
      API_ENDPOINTS.DELIVERY.ORDER_REACHED_DROP.replace(":orderId", orderId),
    );
  },
  verifyDropOtp: (orderId, otp) => {
    return apiClient.post(
      API_ENDPOINTS.DELIVERY.ORDER_VERIFY_DROP_OTP.replace(":orderId", orderId),
      { otp }
    );
  },
  createCollectQr: (orderId, customerInfo = {}) => {
    return apiClient.post(
      API_ENDPOINTS.DELIVERY.ORDER_COLLECT_QR.replace(":orderId", orderId),
      customerInfo,
    );
  },
  getPaymentStatus: (orderId) => {
    return apiClient.get(
      API_ENDPOINTS.DELIVERY.ORDER_PAYMENT_STATUS.replace(":orderId", orderId),
    );
  },
  switchToCash: (orderId) => {
    return apiClient.post(
      API_ENDPOINTS.DELIVERY.ORDER_COLLECT_CASH.replace(":orderId", orderId),
    );
  },
  completeDelivery: (orderId, rating = null, review = "") => {
    return apiClient.patch(
      API_ENDPOINTS.DELIVERY.ORDER_COMPLETE_DELIVERY.replace(
        ":orderId",
        orderId,
      ),
      {
        rating,
        review,
      },
    );
  },

  // Get trip history
  getTripHistory: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.TRIP_HISTORY, { params });
  },

  // Get earnings
  getEarnings: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.EARNINGS, { params });
  },

  // Update location
  updateLocation: (latitude, longitude, isOnline = null) => {
    const payload = {
      latitude,
      longitude,
    };
    if (typeof isOnline === "boolean") {
      payload.isOnline = isOnline;
    }
    return apiClient.post(API_ENDPOINTS.DELIVERY.LOCATION, payload);
  },

  // Update online status
  updateOnlineStatus: (isOnline) => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.LOCATION, {
      isOnline,
    });
  },

  // Signup
  submitSignupDetails: (data) => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.SIGNUP.DETAILS, data);
  },
  submitSignupDocuments: (data) => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.SIGNUP.DOCUMENTS, data);
  },
  register: (payload) => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.SIGNUP.DOCUMENTS, payload);
  },

  // Reverify (resubmit for approval)
  reverify: () => {
    return apiClient.post(API_ENDPOINTS.DELIVERY.REVERIFY);
  },

  // Get zones within radius (for delivery boy to see nearby zones)
  getZonesInRadius: (latitude, longitude, radius = 70) => {
    return apiClient.get(API_ENDPOINTS.DELIVERY.ZONES_IN_RADIUS, {
      params: { latitude, longitude, radius },
    });
  },
};

// Export telephony API helper functions
export const telephonyAPI = {
  initiateMaskedCall: ({ orderId, targetRole }) => {
    // DEBUG: trace masked-call request payload from the frontend into the backend bridge API
    console.log("[MASKING][FRONTEND][REQUEST] initiateMaskedCall", {
      orderId,
      targetRole,
      endpoint: API_ENDPOINTS.TELEPHONY.CALL,
      timestamp: new Date(),
    });

    return apiClient
      .post(API_ENDPOINTS.TELEPHONY.CALL, {
        orderId,
        targetRole,
      })
      .then((response) => {
        // DEBUG: trace the backend bridge response returned to the frontend caller
        console.log("[MASKING][FRONTEND][RESPONSE] initiateMaskedCall", {
          orderId,
          targetRole,
          status: response?.status,
          data: response?.data,
          timestamp: new Date(),
        });
        return response;
      })
      .catch((error) => {
        // DEBUG: capture frontend-visible masking failures with backend error details
        console.error("[MASKING][FRONTEND][ERROR] initiateMaskedCall", {
          orderId,
          targetRole,
          status: error?.response?.status,
          data: error?.response?.data,
          message: error?.message,
          timestamp: new Date(),
        });
        throw error;
      });
  },

  getVirtualNumbers: () => {
    // DEBUG: trace virtual-number lookup requests from the frontend
    console.log("[MASKING][FRONTEND][REQUEST] getVirtualNumbers", {
      endpoint: API_ENDPOINTS.TELEPHONY.VIRTUAL_NUMBERS,
      timestamp: new Date(),
    });

    return apiClient
      .get(API_ENDPOINTS.TELEPHONY.VIRTUAL_NUMBERS)
      .then((response) => {
        // DEBUG: trace the configured masking-number response returned to the frontend
        console.log("[MASKING][FRONTEND][RESPONSE] getVirtualNumbers", {
          status: response?.status,
          data: response?.data,
          timestamp: new Date(),
        });
        return response;
      })
      .catch((error) => {
        // DEBUG: capture virtual-number lookup failures for masking configuration debugging
        console.error("[MASKING][FRONTEND][ERROR] getVirtualNumbers", {
          status: error?.response?.status,
          data: error?.response?.data,
          message: error?.message,
          timestamp: new Date(),
        });
        throw error;
      });
  },
};

export const publicAPI = {
  getPrivacy: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.PRIVACY_PUBLIC, { params });
  },
  getTerms: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.TERMS_PUBLIC, { params });
  },
  getSupportContact: () => {
    return apiClient.get(API_ENDPOINTS.ADMIN.SUPPORT_PUBLIC);
  },
  getBusinessSettings: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.BUSINESS_SETTINGS_PUBLIC, { params });
  },
  getPublicEnv: () => {
    return apiClient.get("/env/public");
  }
};

// Export admin API helper functions
export const adminAPI = {
  // Admin Auth
  signup: (name, email, password, phone = null) => {
    const payload = { name, email, password };
    if (phone) payload.phone = phone;
    return apiClient.post(API_ENDPOINTS.ADMIN.AUTH.SIGNUP, payload);
  },

  signupWithOTP: (name, email, password, otp, phone = null) => {
    const payload = { name, email, password, otp };
    if (phone) payload.phone = phone;
    return apiClient.post(API_ENDPOINTS.ADMIN.AUTH.SIGNUP_OTP, payload);
  },

  login: (email, password) => {
    return apiClient.post(API_ENDPOINTS.ADMIN.AUTH.LOGIN, { email, password });
  },

  logout: () => {
    return apiClient.post(API_ENDPOINTS.ADMIN.AUTH.LOGOUT);
  },

  getCurrentAdmin: () => {
    return apiClient.get(API_ENDPOINTS.ADMIN.AUTH.ME);
  },

  // Get admin profile
  getAdminProfile: () => {
    return apiClient.get(API_ENDPOINTS.ADMIN.PROFILE);
  },

  // Update admin profile
  updateAdminProfile: (profileData) => {
    return apiClient.put(API_ENDPOINTS.ADMIN.PROFILE, profileData);
  },
  getPreferences: () => {
    return apiClient.get(API_ENDPOINTS.ADMIN.PREFERENCES);
  },
  updatePreferences: (preferences) => {
    return apiClient.put(API_ENDPOINTS.ADMIN.PREFERENCES, preferences);
  },

  // Change admin password
  changePassword: (currentPassword, newPassword) => {
    return apiClient.put(API_ENDPOINTS.ADMIN.CHANGE_PASSWORD, {
      currentPassword,
      newPassword,
    });
  },

  // Get dashboard stats
  getDashboardStats: (params = {}) => {
    return getCachedResource(
      ["admin:dashboard-stats", params],
      () => apiClient.get(API_ENDPOINTS.ADMIN.DASHBOARD_STATS, { params }),
      { ttl: 5 * 1000 }
    );
  },
  getDeliveryRetentionByTier: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.DASHBOARD_DELIVERY_RETENTION_BY_TIER, { params });
  },

  // Get users
  getUsers: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.USERS, { params });
  },

  // Get user by ID
  getUserById: (id) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.USER_BY_ID.replace(":id", id));
  },

  // Update user status
  updateUserStatus: (id, isActive) => {
    return apiClient.put(API_ENDPOINTS.ADMIN.USER_STATUS.replace(":id", id), {
      isActive,
    });
  },

  // Get restaurants
  getRestaurants: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.RESTAURANTS, { params });
  },

  // Create restaurant
  createRestaurant: (data) => {
    return apiClient.post(API_ENDPOINTS.ADMIN.RESTAURANTS, data);
  },

  // Get restaurant by ID
  getRestaurantById: (id) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.RESTAURANT_BY_ID.replace(":id", id),
    );
  },

  // Get restaurant analytics
  getRestaurantAnalytics: (restaurantId) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.RESTAURANT_ANALYTICS.replace(
        ":restaurantId",
        restaurantId,
      ),
    );
  },

  // Update restaurant status
  updateRestaurantStatus: (id, isActive) => {
    return apiClient.put(
      API_ENDPOINTS.ADMIN.RESTAURANT_STATUS.replace(":id", id),
      { isActive },
    );
  },


  // Get restaurant join requests
  getRestaurantJoinRequests: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.RESTAURANT_REQUESTS, { params });
  },

  // Approve restaurant
  approveRestaurant: (id) => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.RESTAURANT_APPROVE.replace(":id", id),
    );
  },

  // Reject restaurant
  rejectRestaurant: (id, reason) => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.RESTAURANT_REJECT.replace(":id", id),
      { reason },
    );
  },

  // Delete restaurant
  deleteRestaurant: (id) => {
    return apiClient.delete(
      API_ENDPOINTS.ADMIN.RESTAURANT_DELETE.replace(":id", id),
    );
  },

  // Extend restaurant subscription
  extendRestaurantSubscription: (id, days) => {
    return apiClient.post(
      `/admin/restaurants/${id}/extend-subscription`,
      { days }
    );
  },

  // Get all offers (with restaurant and dish details)
  getAllOffers: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.OFFERS, { params });
  },
  getCustomerCoupons: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.CUSTOMER_COUPONS, { params });
  },
  createCustomerCoupon: (couponData) => {
    return apiClient.post(API_ENDPOINTS.ADMIN.CUSTOMER_COUPONS, couponData);
  },
  updateCustomerCoupon: (id, couponData) => {
    return apiClient.put(
      API_ENDPOINTS.ADMIN.CUSTOMER_COUPON_BY_ID.replace(":id", id),
      couponData,
    );
  },
  updateCustomerCouponStatus: (id, status) => {
    return apiClient.patch(
      API_ENDPOINTS.ADMIN.CUSTOMER_COUPON_STATUS.replace(":id", id),
      { status },
    );
  },

  // Restaurant Commission Management
  getRestaurantCommissions: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.RESTAURANT_COMMISSION, { params });
  },

  getApprovedRestaurants: (params = {}) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.RESTAURANT_COMMISSION_APPROVED_RESTAURANTS,
      { params },
    );
  },

  getRestaurantCommissionById: (id) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.RESTAURANT_COMMISSION_BY_ID.replace(":id", id),
    );
  },

  getCommissionByRestaurantId: (restaurantId) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.RESTAURANT_COMMISSION_BY_RESTAURANT_ID.replace(
        ":restaurantId",
        restaurantId,
      ),
    );
  },

  createRestaurantCommission: (data) => {
    return apiClient.post(API_ENDPOINTS.ADMIN.RESTAURANT_COMMISSION, data);
  },

  updateRestaurantCommission: (id, data) => {
    return apiClient.put(
      API_ENDPOINTS.ADMIN.RESTAURANT_COMMISSION_BY_ID.replace(":id", id),
      data,
    );
  },

  deleteRestaurantCommission: (id) => {
    return apiClient.delete(
      API_ENDPOINTS.ADMIN.RESTAURANT_COMMISSION_BY_ID.replace(":id", id),
    );
  },

  toggleRestaurantCommissionStatus: (id) => {
    return apiClient.patch(
      API_ENDPOINTS.ADMIN.RESTAURANT_COMMISSION_STATUS.replace(":id", id),
    );
  },

  calculateRestaurantCommission: (restaurantId, orderAmount) => {
    return apiClient.post(API_ENDPOINTS.ADMIN.RESTAURANT_COMMISSION_CALCULATE, {
      restaurantId,
      orderAmount,
    });
  },

  // Restaurant Complaint Management
  getRestaurantComplaints: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.RESTAURANT_COMPLAINTS, { params });
  },
  getRestaurantComplaintById: (id) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.RESTAURANT_COMPLAINT_BY_ID.replace(":id", id),
    );
  },
  updateRestaurantComplaintStatus: (
    id,
    status,
    adminResponse,
    internalNotes,
  ) => {
    return apiClient.put(
      API_ENDPOINTS.ADMIN.RESTAURANT_COMPLAINT_STATUS.replace(":id", id),
      {
        status,
        adminResponse,
        internalNotes,
      },
    );
  },
  updateRestaurantComplaintNotes: (id, internalNotes) => {
    return apiClient.put(
      API_ENDPOINTS.ADMIN.RESTAURANT_COMPLAINT_NOTES.replace(":id", id),
      {
        internalNotes,
      },
    );
  },

  // Get delivery partners
  getDelivery: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.DELIVERY, { params });
  },

  // Get delivery partner join requests
  getDeliveryPartnerJoinRequests: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.DELIVERY_PARTNERS_REQUESTS, {
      params,
    });
  },

  // Get delivery partner by ID
  getDeliveryPartnerById: (id) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.DELIVERY_PARTNER_BY_ID.replace(":id", id),
    );
  },

  // Approve delivery partner
  approveDeliveryPartner: (id) => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.DELIVERY_PARTNER_APPROVE.replace(":id", id),
    );
  },

  // Reject delivery partner
  rejectDeliveryPartner: (id, reason) => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.DELIVERY_PARTNER_REJECT.replace(":id", id),
      { reason },
    );
  },

  // Reverify delivery partner
  reverifyDeliveryPartner: (id) => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.DELIVERY_PARTNER_REVERIFY.replace(":id", id),
    );
  },

  // Get all delivery partners
  getDeliveryEarnings: (params = {}) => {
    return apiClient.get("/admin/delivery-partners/earnings", { params });
  },

  getDeliveryPartners: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.DELIVERY_PARTNERS, { params });
  },

  // Update delivery partner status
  updateDeliveryPartnerStatus: (id, status, isActive = null) => {
    const payload = {};
    if (status) payload.status = status;
    if (isActive !== null) payload.isActive = isActive;
    return apiClient.patch(
      API_ENDPOINTS.ADMIN.DELIVERY_PARTNER_STATUS.replace(":id", id),
      payload,
    );
  },

  // Delete delivery partner
  deleteDeliveryPartner: (id) => {
    return apiClient.delete(
      API_ENDPOINTS.ADMIN.DELIVERY_PARTNER_DELETE.replace(":id", id),
    );
  },

  // Add bonus to delivery partner
  addDeliveryPartnerBonus: (deliveryPartnerId, amount, reference = "") => {
    return apiClient.post(API_ENDPOINTS.ADMIN.DELIVERY_PARTNER_BONUS, {
      deliveryPartnerId,
      amount: parseFloat(amount),
      reference,
    });
  },

  // Get bonus transactions
  getDeliveryPartnerBonusTransactions: (params = {}) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.DELIVERY_PARTNER_BONUS_TRANSACTIONS,
      { params },
    );
  },

  // Get orders
  getOrders: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.ORDERS, { params });
  },

  // Admin cancel order with partner settlement
  cancelOrderByAdmin: (orderId, reason) => {
    return apiClient.patch(
      API_ENDPOINTS.ADMIN.ORDERS_CANCEL.replace(":orderId", encodeURIComponent(orderId)),
      { reason },
    );
  },

  // Get orders searching for deliveryman
  getSearchingDeliverymanOrders: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.ORDERS_SEARCHING_DELIVERYMAN, {
      params,
    });
  },

  // Get ongoing orders
  getOngoingOrders: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.ORDERS_ONGOING, { params });
  },

  // Get transaction report
  getTransactionReport: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.ORDERS_TRANSACTION_REPORT, {
      params,
    });
  },

  // Get restaurant report
  getRestaurantReport: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.ORDERS_RESTAURANT_REPORT, {
      params,
    });
  },

  // Get refund requests
  getRefundRequests: (params = {}) => {
    return apiClient.get("/api/admin/refund-requests", { params });
  },

  // Process refund (supports both old and new endpoints)
  processRefund: (orderId, data = {}) => {
    // Backend accepts either MongoDB ObjectId (24 chars) or orderId string
    // Note: Don't include /api prefix - apiClient baseURL already includes it
    if (!orderId) {
      return Promise.reject(new Error("Order ID is required"));
    }
    // Use the working endpoint: /admin/refund-requests/:orderId/process
    // apiClient baseURL is already /api, so this becomes /api/admin/refund-requests/:orderId/process
    return apiClient.post(
      `/admin/refund-requests/${encodeURIComponent(orderId)}/process`,
      data,
    );
  },

  // Withdrawal Request Management
  getWithdrawalRequests: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.WITHDRAWAL_REQUESTS, { params });
  },
  approveWithdrawalRequest: (id) => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.WITHDRAWAL_APPROVE.replace(":id", id),
    );
  },
  rejectWithdrawalRequest: (id, rejectionReason = "") => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.WITHDRAWAL_REJECT.replace(":id", id),
      { rejectionReason },
    );
  },

  // Get customer wallet report
  getCustomerWalletReport: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.CUSTOMER_WALLET_REPORT, {
      params,
    });
  },

  // Business Settings Management - cached for dashboard/setup
  getBusinessSettings: (options = {}) => {
    const { force = false } = options;
    return getCachedResource(
      "admin:business-settings",
      () => apiClient.get(API_ENDPOINTS.ADMIN.BUSINESS_SETTINGS),
      { ttl: 5 * 60 * 1000, force }
    );
  },

  updateBusinessSettings: (data, files = {}) => {
    invalidateCachedResource("admin:business-settings");
    const formData = new FormData();

    // Add text fields
    Object.keys(data).forEach((key) => {
      if (key !== "logo") {
        const value = data[key];
        if (value && typeof value === "object" && !(value instanceof File)) {
          formData.append(key, JSON.stringify(value));
        } else {
          formData.append(key, value);
        }
      }
    });

    // Add files
    if (files.logo) {
      formData.append("logo", files.logo);
    }


    return apiClient.put(API_ENDPOINTS.ADMIN.BUSINESS_SETTINGS, formData, {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    });
  },

  // Get analytics
  getAnalytics: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.ANALYTICS, { params });
  },

  // Category Management
  getCategories: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.CATEGORIES, { params });
  },

  // Get public categories (for user frontend) - cached to avoid duplicate calls
  getPublicCategories: (options = {}) => {
    const { force = false } = options;
    return getCachedResource(
      "admin:categories-public",
      () => apiClient.get(API_ENDPOINTS.ADMIN.CATEGORIES_PUBLIC),
      { ttl: 2 * 60 * 1000, force }
    );
  },

  getCategoryById: (id) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.CATEGORY_BY_ID.replace(":id", id));
  },

  createCategory: (data) => {
    invalidateCachedResource("admin:categories-public");
    return apiClient.post(API_ENDPOINTS.ADMIN.CATEGORIES, data);
  },

  updateCategory: (id, data) => {
    invalidateCachedResource("admin:categories-public");
    return apiClient.put(
      API_ENDPOINTS.ADMIN.CATEGORY_BY_ID.replace(":id", id),
      data,
    );
  },

  deleteCategory: (id) => {
    invalidateCachedResource("admin:categories-public");
    return apiClient.delete(
      API_ENDPOINTS.ADMIN.CATEGORY_BY_ID.replace(":id", id),
    );
  },

  toggleCategoryStatus: (id) => {
    invalidateCachedResource("admin:categories-public");
    return apiClient.patch(
      API_ENDPOINTS.ADMIN.CATEGORY_STATUS.replace(":id", id),
    );
  },

  updateCategoryPriority: (id, priority) => {
    invalidateCachedResource("admin:categories-public");
    return apiClient.patch(
      API_ENDPOINTS.ADMIN.CATEGORY_PRIORITY.replace(":id", id),
      { priority },
    );
  },

  // Fee Settings Management (Delivery & Platform Fee)
  getFeeSettings: () => {
    return apiClient.get(API_ENDPOINTS.ADMIN.FEE_SETTINGS);
  },

  getPublicFeeSettings: () => {
    return apiClient.get(API_ENDPOINTS.ADMIN.FEE_SETTINGS_PUBLIC);
  },

  getFeeSettingsHistory: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.FEE_SETTINGS_HISTORY, { params });
  },

  createOrUpdateFeeSettings: (data) => {
    return apiClient.post(API_ENDPOINTS.ADMIN.FEE_SETTINGS, data);
  },

  updateFeeSettings: (id, data) => {
    return apiClient.put(
      API_ENDPOINTS.ADMIN.FEE_SETTINGS_BY_ID.replace(":id", id),
      data,
    );
  },

  // Settlement Management
  getOrderSettlementDetails: (orderId) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.SETTLEMENTS_ORDER.replace(":orderId", orderId),
    );
  },

  getRestaurantSettlements: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.SETTLEMENTS_RESTAURANTS, {
      params,
    });
  },

  getDeliverySettlements: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.SETTLEMENTS_DELIVERY, { params });
  },

  markSettlementsProcessed: (settlementIds, actorType = "admin", actorId) => {
    const payload = { settlementIds, actorType };
    if (actorId) payload.actorId = actorId;
    return apiClient.post(API_ENDPOINTS.ADMIN.SETTLEMENTS_MARK_PROCESSED, payload);
  },

  getSettlementStatistics: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.SETTLEMENTS_STATISTICS, { params });
  },

  getAdminWalletSummary: () => {
    return apiClient.get(API_ENDPOINTS.ADMIN.SETTLEMENTS_ADMIN_WALLET);
  },

  // Tier Management
  getAllTiers: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.TIERS, { params });
  },

  // Challenge Management
  getChallengeTemplates: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.CHALLENGE_TEMPLATES, { params });
  },
  getChallenges: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.CHALLENGES, { params });
  },
  getChallengeById: (id) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.CHALLENGE_BY_ID.replace(":id", id),
    );
  },
  createChallenge: (data) => {
    return apiClient.post(API_ENDPOINTS.ADMIN.CHALLENGES, data);
  },
  updateChallenge: (id, data) => {
    return apiClient.put(
      API_ENDPOINTS.ADMIN.CHALLENGE_BY_ID.replace(":id", id),
      data,
    );
  },
  updateChallengeStatus: (id, status) => {
    return apiClient.patch(
      API_ENDPOINTS.ADMIN.CHALLENGE_STATUS.replace(":id", id),
      { status },
    );
  },
  getChallengeProgress: (id, params = {}) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.CHALLENGE_PROGRESS.replace(":id", id),
      { params },
    );
  },

  // Zone Management
  getZones: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.ZONES, { params });
  },

  getZoneById: (id) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.ZONE_BY_ID.replace(":id", id));
  },

  createZone: (data) => {
    return apiClient.post(API_ENDPOINTS.ADMIN.ZONES, data);
  },

  updateZone: (id, data) => {
    return apiClient.put(
      API_ENDPOINTS.ADMIN.ZONE_BY_ID.replace(":id", id),
      data,
    );
  },

  deleteZone: (id) => {
    return apiClient.delete(API_ENDPOINTS.ADMIN.ZONE_BY_ID.replace(":id", id));
  },

  toggleZoneStatus: (id) => {
    return apiClient.patch(API_ENDPOINTS.ADMIN.ZONE_STATUS.replace(":id", id));
  },
  // Environment Variables Management
  getEnvVariables: () => {
    return apiClient.get(API_ENDPOINTS.ADMIN.ENV_VARIABLES);
  },

  saveEnvVariables: (envData) => {
    return apiClient.post(API_ENDPOINTS.ADMIN.ENV_VARIABLES, envData);
  },

  // Public Environment Variables (for frontend use)
  getPublicEnvVariables: () => {
    return apiClient.get("/env/public");
  },

  // Delivery Boy Commission Management
  getCommissionRules: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.DELIVERY_BOY_COMMISSION, {
      params,
    });
  },

  getCommissionRuleById: (id) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.DELIVERY_BOY_COMMISSION_BY_ID.replace(":id", id),
    );
  },

  createCommissionRule: (data) => {
    return apiClient.post(API_ENDPOINTS.ADMIN.DELIVERY_BOY_COMMISSION, data);
  },

  updateCommissionRule: (id, data) => {
    return apiClient.put(
      API_ENDPOINTS.ADMIN.DELIVERY_BOY_COMMISSION_BY_ID.replace(":id", id),
      data,
    );
  },

  deleteCommissionRule: (id) => {
    return apiClient.delete(
      API_ENDPOINTS.ADMIN.DELIVERY_BOY_COMMISSION_BY_ID.replace(":id", id),
    );
  },

  toggleCommissionRuleStatus: (id, status) => {
    return apiClient.patch(
      API_ENDPOINTS.ADMIN.DELIVERY_BOY_COMMISSION_STATUS.replace(":id", id),
      { status },
    );
  },

  calculateCommission: (distance) => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.DELIVERY_BOY_COMMISSION_CALCULATE,
      { distance },
    );
  },

  // Delivery Partner global cash limit
  getDeliveryCashLimit: () => {
    return apiClient.get(API_ENDPOINTS.ADMIN.DELIVERY_CASH_LIMIT);
  },

  updateDeliveryCashLimit: (data) => {
    return apiClient.put(
      API_ENDPOINTS.ADMIN.DELIVERY_CASH_LIMIT,
      typeof data === "object" ? data : { deliveryCashLimit: data },
    );
  },

  // Deliveryman Reviews
  getDeliverymanReviews: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.DELIVERY_PARTNER_REVIEWS, {
      params,
    });
  },

  getCashLimitSettlements: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.CASH_LIMIT_SETTLEMENT, { params });
  },

  getDeliveryWithdrawalRequests: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.DELIVERY_WITHDRAWAL_REQUESTS, {
      params,
    });
  },
  approveDeliveryWithdrawal: (id) => {
    const sid = id != null ? String(id) : "";
    return apiClient.post(
      API_ENDPOINTS.ADMIN.DELIVERY_WITHDRAWAL_APPROVE.replace(":id", sid),
    );
  },
  rejectDeliveryWithdrawal: (id, rejectionReason = "") => {
    const sid = id != null ? String(id) : "";
    return apiClient.post(
      API_ENDPOINTS.ADMIN.DELIVERY_WITHDRAWAL_REJECT.replace(":id", sid),
      { rejectionReason },
    );
  },

  getDeliveryBoyWallets: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.DELIVERY_BOY_WALLET, { params });
  },
  addDeliveryBoyWalletAdjustment: (data) => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.DELIVERY_BOY_WALLET_ADJUSTMENT,
      data,
    );
  },

  // Delivery Emergency Help Management
  getEmergencyHelp: () => {
    return apiClient.get(API_ENDPOINTS.ADMIN.DELIVERY_EMERGENCY_HELP);
  },

  createOrUpdateEmergencyHelp: (data) => {
    return apiClient.post(API_ENDPOINTS.ADMIN.DELIVERY_EMERGENCY_HELP, data);
  },

  toggleEmergencyHelpStatus: () => {
    return apiClient.patch(API_ENDPOINTS.ADMIN.DELIVERY_EMERGENCY_HELP_STATUS);
  },

  // Delivery Support Tickets Management
  getDeliverySupportTickets: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.DELIVERY_SUPPORT_TICKETS, {
      params,
    });
  },

  getDeliverySupportTicketById: (id) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.DELIVERY_SUPPORT_TICKET_BY_ID.replace(":id", id),
    );
  },

  updateDeliverySupportTicket: (id, data) => {
    return apiClient.put(
      API_ENDPOINTS.ADMIN.DELIVERY_SUPPORT_TICKET_BY_ID.replace(":id", id),
      data,
    );
  },

  getDeliverySupportTicketStats: () => {
    return apiClient.get(API_ENDPOINTS.ADMIN.DELIVERY_SUPPORT_TICKETS_STATS);
  },

  // Food Approval
  getPendingFoodApprovals: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.FOOD_APPROVALS, { params });
  },

  approveFoodItem: (id) => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.FOOD_APPROVAL_APPROVE.replace(":id", id),
    );
  },

  rejectFoodItem: (id, reason) => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.FOOD_APPROVAL_REJECT.replace(":id", id),
      { reason },
    );
  },

  approveSpecialRecommendation: (id) => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.FOOD_APPROVAL_SPECIAL_APPROVE.replace(":id", id),
    );
  },

  rejectSpecialRecommendation: (id, reason) => {
    return apiClient.post(
      API_ENDPOINTS.ADMIN.FOOD_APPROVAL_SPECIAL_REJECT.replace(":id", id),
      { reason },
    );
  },

  // Feedback Experience Management
  createFeedbackExperience: (data) => {
    return apiClient.post(API_ENDPOINTS.ADMIN.FEEDBACK_EXPERIENCE, data);
  },

  getFeedbackExperiences: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ADMIN.FEEDBACK_EXPERIENCE, { params });
  },

  getFeedbackExperienceById: (id) => {
    return apiClient.get(
      API_ENDPOINTS.ADMIN.FEEDBACK_EXPERIENCE_BY_ID.replace(":id", id),
    );
  },

  deleteFeedbackExperience: (id) => {
    return apiClient.delete(
      API_ENDPOINTS.ADMIN.FEEDBACK_EXPERIENCE_BY_ID.replace(":id", id),
    );
  },
};

export const subscriptionAPI = {
  // Public / Restaurant
  getPlans: () => {
    return apiClient.get(API_ENDPOINTS.SUBSCRIPTION.PLANS_V2);
  },
  subscribe: (data) => {
    return apiClient.post(API_ENDPOINTS.SUBSCRIPTION.CREATE_ORDER, data);
  },
  verifyPayment: (data) => {
    return apiClient.post(API_ENDPOINTS.SUBSCRIPTION.VERIFY_PAYMENT_V2, data);
  },
  getMySubscription: () => {
    return apiClient.get(API_ENDPOINTS.SUBSCRIPTION.MY_PLAN);
  },
  cancelSubscription: () => {
    return apiClient.post(API_ENDPOINTS.SUBSCRIPTION.CANCEL_V2);
  },
  stopSubscriptionNow: () => {
    return apiClient.post(API_ENDPOINTS.SUBSCRIPTION.STOP_NOW_V2);
  },
  requestRMCall: (data) => {
    return apiClient.post(API_ENDPOINTS.SUBSCRIPTION.RM_REQUEST, data);
  },
  getHistory: () => {
    return apiClient.get(API_ENDPOINTS.SUBSCRIPTION.HISTORY);
  },
  claimTrial: () => {
    return apiClient.post(API_ENDPOINTS.SUBSCRIPTION.CLAIM_TRIAL_V2 || API_ENDPOINTS.SUBSCRIPTION.CLAIM_TRIAL);
  },

  // Admin: Manage Plans
  getAdminPlans: () => {
    return apiClient.get(API_ENDPOINTS.SUBSCRIPTION.ADMIN_PLANS);
  },
  getFeatureCatalog: () => {
    return apiClient.get(API_ENDPOINTS.SUBSCRIPTION.ADMIN_FEATURE_CATALOG);
  },
  createPlan: (data) => {
    return apiClient.post(API_ENDPOINTS.SUBSCRIPTION.ADMIN_CREATE_PLAN, data);
  },
  updatePlan: (id, data) => {
    return apiClient.put(API_ENDPOINTS.SUBSCRIPTION.ADMIN_UPDATE_PLAN.replace(":id", id), data);
  },
  deletePlan: (id) => {
    return apiClient.delete(API_ENDPOINTS.SUBSCRIPTION.PLAN_BY_ID.replace(":id", id));
  },
  togglePlanStatus: (id) => {
    return apiClient.patch(API_ENDPOINTS.SUBSCRIPTION.ADMIN_TOGGLE_PLAN, { planId: id });
  },
  updatePlanPrice: (planId, pricing) => {
    return apiClient.patch(API_ENDPOINTS.SUBSCRIPTION.ADMIN_UPDATE_PRICE, { planId, pricing });
  },
  getRestaurantSubscriptions: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.SUBSCRIPTION.ADMIN_RESTAURANTS, { params });
  },
  getSubscriptionHistory: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.SUBSCRIPTION.ADMIN_HISTORY, { params });
  },
};

// Upload / media helper functions
export const uploadAPI = {
  /**
     * Upload a single image/video file to Cloudinary via backend
     * @param {File} file - Browser File object
     * @param {Object} options - Optional { folder }
     */
  uploadMedia: (file, options = {}) => {
    const formData = new FormData();
    formData.append("file", file);
    if (options.folder) {
      formData.append("folder", options.folder);
    }

    return apiClient.post(API_ENDPOINTS.UPLOAD.MEDIA, formData, {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    });
  },
};

// Export order API helper functions
export const orderAPI = {
  // Calculate order pricing
  calculateOrder: (orderData) => {
    return apiClient.post(API_ENDPOINTS.ORDER.CALCULATE, orderData);
  },

  // Create order and get Razorpay order
  createOrder: (orderData) => {
    return apiClient.post(API_ENDPOINTS.ORDER.CREATE, orderData);
  },

  // Verify payment
  verifyPayment: (paymentData) => {
    return apiClient.post(API_ENDPOINTS.ORDER.VERIFY_PAYMENT, paymentData);
  },

  // Get user orders
  getOrders: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.ORDER.LIST, { params });
  },

  // Complaint operations
  submitComplaint: (data) => {
    return apiClient.post(API_ENDPOINTS.USER.COMPLAINTS, data);
  },
  getUserComplaints: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.USER.COMPLAINTS, { params });
  },
  getComplaintDetails: (id) => {
    return apiClient.get(API_ENDPOINTS.USER.COMPLAINT_BY_ID.replace(":id", id));
  },

  // Get order details
  getOrderDetails: (orderId) => {
    return apiClient.get(API_ENDPOINTS.ORDER.DETAILS.replace(":id", orderId));
  },

  // Submit order review/rating
  submitOrderReview: (orderId, data) => {
    return apiClient.patch(API_ENDPOINTS.ORDER.REVIEW.replace(":id", orderId), data);
  },

  // Update delivery instructions
  updateDeliveryInstructions: (orderId, deliveryInstructions) => {
    return apiClient.patch(
      API_ENDPOINTS.ORDER.DELIVERY_INSTRUCTIONS.replace(":id", orderId),
      {
        deliveryInstructions,
      }
    );
  },

  // Cancel order
  cancelOrder: (orderId, reason) => {
    return apiClient.patch(API_ENDPOINTS.ORDER.CANCEL.replace(":id", orderId), {
      reason,
    });
  },
};


// Export hero banner API helper functions
export const heroBannerAPI = {
  // Get Top 10 restaurants (public)
  getTop10Restaurants: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.HERO_BANNER.TOP_10_PUBLIC, { params });
  },

  // Get Gourmet restaurants (public)
  getGourmetRestaurants: (params = {}) => {
    return apiClient.get(API_ENDPOINTS.HERO_BANNER.GOURMET_PUBLIC, { params });
  },
};

// Export notification API helper functions
export const notificationAPI = {
  // Remove device token on logout
  removeToken: (token) => {
    return apiClient.delete(API_ENDPOINTS.NOTIFICATION.TOKENS, {
      data: { token },
    });
  },
};
