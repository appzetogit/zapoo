import { asyncHandler } from '../../../shared/middleware/asyncHandler.js';
import { successResponse, errorResponse } from '../../../shared/utils/response.js';
import Delivery from '../models/Delivery.js';
import Order from '../../order/models/Order.js';
import Payment from '../../payment/models/Payment.js';
import Restaurant from '../../restaurant/models/Restaurant.js';
import DeliveryWallet from '../models/DeliveryWallet.js';
import DeliveryBoyCommission from '../../admin/models/DeliveryBoyCommission.js';
import RestaurantWallet from '../../restaurant/models/RestaurantWallet.js';
import RestaurantCommission from '../../admin/models/RestaurantCommission.js';
import AdminCommission from '../../admin/models/AdminCommission.js';
import BusinessSettings from '../../admin/models/BusinessSettings.js';
import { calculateRoute } from '../../order/services/routeCalculationService.js';
import { notifyNextDeliveryPartner, clearAssignmentTimer } from '../../order/services/deliveryAssignmentService.js';
import { notifyDeliveryPartnersOrderTaken, buildDeliveryOfferPresentation } from '../../order/services/deliveryNotificationService.js';
import { notifyRestaurantOrderMessage } from '../../order/services/restaurantNotificationService.js';
import {
  evaluateChallengesOnOrderCompleted,
  evaluateChallengesOnDeliveryCompleted,
  evaluateChallengesOnDeliveryAccepted
} from '../../order/services/challengeEngineService.js';
import { syncOutForDeliveryStatusIfNeeded } from '../../order/services/orderStatusSyncService.js';
import { createPaymentLink, fetchPaymentLink } from '../../payment/services/razorpayService.js';
import mongoose from 'mongoose';
import winston from 'winston';
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.json(),
  transports: [new winston.transports.Console({
    format: winston.format.simple()
  })]
});

const applyCustomerSnapshot = (order) => {
  if (!order || typeof order !== 'object') return order;
  const snapshotName = order.customerName?.trim();
  const snapshotPhone = order.customerPhone?.trim();
  if (!snapshotName && !snapshotPhone) return order;
  const patchedUser = order.userId && typeof order.userId === 'object' ? {
    ...order.userId,
    ...(snapshotName ? { name: snapshotName } : {}),
    ...(snapshotPhone ? { phone: snapshotPhone } : {})
  } : order.userId;
  return {
    ...order,
    userId: patchedUser
  };
};

const buildOrderLookupQuery = (orderId) => {
  const normalizedOrderId = String(orderId || '').trim();
  if (mongoose.Types.ObjectId.isValid(normalizedOrderId) && normalizedOrderId.length === 24) {
    return {
      $or: [{ _id: normalizedOrderId }, { orderId: normalizedOrderId }]
    };
  }
  return { orderId: normalizedOrderId };
};

const mapPaymentStatusForDeliveryClient = (status) => {
  const normalized = String(status || '').toLowerCase();
  if (['paid', 'captured', 'authorized', 'success', 'completed'].includes(normalized)) return 'paid';
  if (['partially_paid'].includes(normalized)) return 'partially_paid';
  if (['failed', 'cancelled', 'expired'].includes(normalized)) return 'failed';
  if (['pending', 'created', 'processing', 'issued'].includes(normalized)) return 'pending';
  return normalized || 'pending';
};

const generateDropOtpCode = () => String(Math.floor(1000 + Math.random() * 9000));
const roundCurrency = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
const clampPercent = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  if (numeric < 0) return 0;
  if (numeric > 100) return 100;
  return numeric;
};
const calculateDeliverySplit = (adminDeliveryCost, adminRetentionPercent) => {
  const normalizedCost = Math.max(0, Number(adminDeliveryCost) || 0);
  const retention = clampPercent(adminRetentionPercent);
  let adminRetained = roundCurrency(normalizedCost * (retention / 100));
  let deliveryPartnerShare = roundCurrency(normalizedCost - adminRetained);
  if (deliveryPartnerShare < 0) {
    deliveryPartnerShare = 0;
    adminRetained = roundCurrency(normalizedCost);
  }
  const delta = roundCurrency(normalizedCost - (adminRetained + deliveryPartnerShare));
  if (delta !== 0) {
    deliveryPartnerShare = roundCurrency(deliveryPartnerShare + delta);
  }
  return {
    adminRetentionPercent: retention,
    adminRetainedDelivery: adminRetained,
    deliveryPartnerShare
  };
};

/**
 * Get Delivery Partner Orders
 * GET /api/delivery/orders
 * Query params: status, page, limit
 */
export const getOrders = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery;
    const {
      status,
      page = 1,
      limit = 20,
      includeDelivered
    } = req.query;
    const currentDeliveryId = delivery._id;
    const currentDeliveryIdStr = delivery._id?.toString?.() || String(delivery._id);

    // Build query
    const query = {};
    if (status) {
      query.status = status;
    } else {
      // By default, exclude delivered and cancelled orders unless explicitly requested
      if (includeDelivered !== 'true' && includeDelivered !== true) {
        query.status = {
          $nin: ['delivered', 'cancelled']
        };
        // Also exclude orders with completed delivery phase
        query.$or = [{
          'deliveryState.currentPhase': {
            $ne: 'completed'
          }
        }, {
          'deliveryState.currentPhase': {
            $exists: false
          }
        }];
      }
    }

    const visibilityFilter = {
      $or: [{
        deliveryPartnerId: currentDeliveryId
      }, {
        deliveryPartnerId: currentDeliveryIdStr
      }, {
        'assignmentInfo.currentCandidateId': {
          $in: [currentDeliveryId, currentDeliveryIdStr]
        }
      }, {
        'assignmentInfo.priorityDeliveryPartnerIds': {
          $in: [currentDeliveryId, currentDeliveryIdStr]
        }
      }, {
        'assignmentInfo.expandedDeliveryPartnerIds': {
          $in: [currentDeliveryId, currentDeliveryIdStr]
        }
      }, {
        $and: [{
          'assignmentInfo.broadcastDeliveryPartnerIds': {
            $in: [currentDeliveryId, currentDeliveryIdStr]
          }
        }, {
          'assignmentInfo.broadcastRejectedDeliveryPartnerIds': {
            $nin: [currentDeliveryId, currentDeliveryIdStr]
          }
        }]
      }]
    };

    if (query.$or) {
      query.$and = [{
        $or: query.$or
      }, visibilityFilter];
      delete query.$or;
    } else {
      query.$and = [visibilityFilter];
    }

    // Calculate pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Fetch orders
    const orders = await Order.find(query).sort({
      createdAt: -1
    }).skip(skip).limit(parseInt(limit)).populate('restaurantId', 'name slug profileImage address location phone ownerPhone').populate('userId', 'name phone').lean();

    // Get total count
    const total = await Order.countDocuments(query);
    const patchedOrders = (orders || []).map(applyCustomerSnapshot);
    return successResponse(res, 200, 'Orders retrieved successfully', {
      orders: patchedOrders,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    logger.error(`Error fetching delivery orders: ${error.message}`);
    return errorResponse(res, 500, 'Failed to fetch orders');
  }
});

/**
 * Get Single Order Details
 * GET /api/delivery/orders/:orderId
 */
export const getOrderDetails = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery;
    const {
      orderId
    } = req.params;

    // Build query to find order by either _id or orderId field
    // Allow access if order is assigned to this delivery partner OR if they were notified about it
    let query = {};

    // Check if orderId is a valid MongoDB ObjectId
    if (mongoose.Types.ObjectId.isValid(orderId) && orderId.length === 24) {
      query._id = orderId;
    } else {
      // If not a valid ObjectId, search by orderId field
      query.orderId = orderId;
    }

    // First, try to find order (without deliveryPartnerId filter)
    let order = await Order.findOne(query).populate('restaurantId', 'name slug profileImage address phone ownerPhone location zoneId').populate('userId', 'name phone email').lean();
    if (!order) {
      return errorResponse(res, 404, 'Order not found');
    }

    // Check if order is assigned to this delivery partner OR if they were notified
    const orderDeliveryPartnerId = order.deliveryPartnerId?.toString();
    const currentDeliveryId = delivery._id.toString();

    // Helper function to normalize ID for comparison (handles ObjectId, string, etc.)
    const normalizeId = id => {
      if (!id) return null;
      if (typeof id === 'string') return id;
      if (id.toString) return id.toString();
      return String(id);
    };

    // If order is assigned to this delivery partner, allow access
    if (orderDeliveryPartnerId === currentDeliveryId) {} else if (!orderDeliveryPartnerId) {
      const assignmentInfo = order.assignmentInfo || {};
      const normalizedCurrentId = normalizeId(currentDeliveryId);
      const notificationPhase = assignmentInfo.notificationPhase;

      if (notificationPhase === 'sequential') {
        const currentCandidateId = normalizeId(assignmentInfo.currentCandidateId);
        if (!currentCandidateId || currentCandidateId !== normalizedCurrentId) {
          console.warn(`⚠️ Delivery partner ${currentDeliveryId} cannot access order ${order.orderId} - Not current candidate`);
          return errorResponse(res, 403, 'Order not found or not available for you');
        }
      } else {
        const broadcastIds = assignmentInfo.broadcastDeliveryPartnerIds || [];
        const broadcastRejectedIds = assignmentInfo.broadcastRejectedDeliveryPartnerIds || [];
        const priorityIds = assignmentInfo.priorityDeliveryPartnerIds || [];
        const expandedIds = assignmentInfo.expandedDeliveryPartnerIds || [];
        const normalizedBroadcastIds = broadcastIds.map(normalizeId).filter(Boolean);
        const normalizedBroadcastRejectedIds = broadcastRejectedIds.map(normalizeId).filter(Boolean);
        const normalizedPriorityIds = priorityIds.map(normalizeId).filter(Boolean);
        const normalizedExpandedIds = expandedIds.map(normalizeId).filter(Boolean);
        const isBroadcastRejected = normalizedBroadcastRejectedIds.includes(normalizedCurrentId);
        const wasNotified =
          normalizedBroadcastIds.includes(normalizedCurrentId) ||
          normalizedPriorityIds.includes(normalizedCurrentId) ||
          normalizedExpandedIds.includes(normalizedCurrentId);
        if (isBroadcastRejected) {
          return errorResponse(res, 403, 'Order not found or not available for you');
        }
        if (!wasNotified) {
          console.warn(`⚠️ Delivery partner ${currentDeliveryId} cannot access order ${order.orderId} - Not notified for this request`);
          return errorResponse(res, 403, 'Order not found or not available for you');
        }
      }
    } else {
      // Order is assigned to another delivery partner
      console.warn(`⚠️ Order ${order.orderId} is assigned to ${orderDeliveryPartnerId}, but current delivery partner is ${currentDeliveryId}`);
      return errorResponse(res, 403, 'Order not found or not available for you');
    }

    // Resolve payment method for delivery boy (COD vs Online)
    let paymentMethod = order.payment?.method || 'razorpay';
    if (paymentMethod !== 'cash') {
      try {
        const paymentRecord = await Payment.findOne({
          orderId: order._id
        }).select('method').lean();
        if (paymentRecord?.method === 'cash') paymentMethod = 'cash';
      } catch (e) {/* ignore */}
    }
    const orderWithPayment = {
      ...order,
      paymentMethod
    };
    const patchedOrderWithPayment = applyCustomerSnapshot(orderWithPayment);
    const offerPresentation = await buildDeliveryOfferPresentation(patchedOrderWithPayment, delivery);
    const enrichedOrder = {
      ...patchedOrderWithPayment,
      ...offerPresentation
    };
    return successResponse(res, 200, 'Order details retrieved successfully', {
      order: enrichedOrder
    });
  } catch (error) {
    logger.error(`Error fetching order details: ${error.message}`, {
      error: error.stack
    });
    return errorResponse(res, 500, 'Failed to fetch order details');
  }
});

/**
 * Accept Order (Delivery Boy accepts the assigned order)
 * PATCH /api/delivery/orders/:orderId/accept
 */
export const acceptOrder = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery;
    const {
      orderId
    } = req.params;
    const {
      currentLat,
      currentLng,
      lat,
      lng
    } = req.body; // Delivery boy's current location
    const effectiveLat = currentLat || lat;
    const effectiveLng = currentLng || lng;

    // Validate orderId
    if (!orderId || typeof orderId !== 'string' && typeof orderId !== 'object') {
      console.error(`❌ Invalid orderId provided: ${orderId}`);
      return errorResponse(res, 400, 'Invalid order ID');
    }
    const buildOrderLookupQuery = (idValue) => {
      const normalized = idValue?.toString?.() || String(idValue || '');
      const conditions = [{ orderId: normalized }];
      if (mongoose.Types.ObjectId.isValid(normalized) && normalized.length === 24) {
        conditions.unshift({ _id: normalized });
      }
      return { $or: conditions };
    };

    // Find order - try both by _id and orderId (ObjectId-safe)
    // First check if order exists (without deliveryPartnerId filter)
    let order = await Order.findOne(buildOrderLookupQuery(orderId))
      .populate('restaurantId', 'name location address phone ownerPhone')
      .populate('userId', 'name phone')
      .lean();
    if (!order) {
      console.error(`❌ Order ${orderId} not found in database`);
      return errorResponse(res, 404, 'Order not found');
    }

    // COD cash limit enforcement: block acceptance if cashInHand + orderTotal > deliveryCashLimit
    const payMethod = (order.payment?.method || '').toLowerCase();
    if (payMethod === 'cash' || payMethod === 'cod') {
      try {
        const [wallet, settings] = await Promise.all([
          DeliveryWallet.findOne({ deliveryId: delivery._id }).select('cashInHand').lean(),
          BusinessSettings.getSettings()
        ]);
        const cashInHand = Number(wallet?.cashInHand) || 0;
        const cashLimit = Number(settings?.deliveryCashLimit) || 0;
        const orderTotal = Number(order.pricing?.total) || 0;
        if (cashLimit > 0 && cashInHand + orderTotal > cashLimit) {
          return errorResponse(res, 400,
            `Cannot accept COD order. Your cash in hand (₹${cashInHand.toFixed(0)}) plus this order (₹${orderTotal.toFixed(0)}) would exceed your cash limit (₹${cashLimit.toFixed(0)}). Please deposit cash first.`
          );
        }
      } catch (cashLimitErr) {
        console.warn('⚠️ Cash limit check failed, allowing acceptance:', cashLimitErr.message);
      }
    }

    // Check if order is assigned to this delivery partner
    const orderDeliveryPartnerId = order.deliveryPartnerId?.toString();
    const currentDeliveryId = delivery._id.toString();

    // Helper function to normalize ID for comparison
    const normalizeId = id => {
      if (!id) return null;
      if (typeof id === 'string') return id;
      if (id.toString) return id.toString();
      return String(id);
    };

    if (orderDeliveryPartnerId && orderDeliveryPartnerId !== currentDeliveryId) {
      console.error(`❌ Order ${order.orderId} is assigned to ${orderDeliveryPartnerId}, but current delivery partner is ${currentDeliveryId}`);
      return errorResponse(res, 403, 'Order is assigned to another delivery partner');
    }

    // If order is not assigned, only current sequential candidate can accept
    if (!orderDeliveryPartnerId) {
      const assignmentInfo = order.assignmentInfo || {};
      const notificationPhase = assignmentInfo.notificationPhase;
      const normalizedCurrentId = normalizeId(currentDeliveryId);

      // Keep track of who was notified so we can tell others to remove the request after accept.
      const broadcastIds = assignmentInfo.broadcastDeliveryPartnerIds || [];
      const priorityIds = assignmentInfo.priorityDeliveryPartnerIds || [];
      const expandedIds = assignmentInfo.expandedDeliveryPartnerIds || [];
      const normalizedBroadcastIds = broadcastIds.map(normalizeId).filter(Boolean);
      const normalizedPriorityIds = priorityIds.map(normalizeId).filter(Boolean);
      const normalizedExpandedIds = expandedIds.map(normalizeId).filter(Boolean);
      const notifiedIdsForTaken = Array.from(new Set([
        ...normalizedBroadcastIds,
        ...normalizedPriorityIds,
        ...normalizedExpandedIds
      ]));

      if (notificationPhase === 'sequential') {
        const currentCandidateId = normalizeId(assignmentInfo.currentCandidateId);
        if (!currentCandidateId || currentCandidateId !== normalizedCurrentId) {
          console.error(`❌ Order ${order.orderId} not available for delivery partner ${currentDeliveryId} (not current candidate)`);
          return errorResponse(res, 403, 'This order is not available for you.');
        }
      } else {
        // Broadcast/legacy phases: allow acceptance if delivery partner was notified.
        const wasNotified =
          normalizedBroadcastIds.includes(normalizedCurrentId) ||
          normalizedPriorityIds.includes(normalizedCurrentId) ||
          normalizedExpandedIds.includes(normalizedCurrentId);
        if (!wasNotified) {
          return errorResponse(res, 403, 'This order is not available for you.');
        }
      }

      // Proceed with assignment
      let orderDoc;
      try {
        orderDoc = await Order.findOne(buildOrderLookupQuery(orderId));
        if (!orderDoc) {
          console.error(`❌ Order document not found for ID: ${orderId}`);
          return errorResponse(res, 404, 'Order not found');
        }
      } catch (findError) {
        console.error(`❌ Error finding order document: ${findError.message}`);
        console.error(`❌ Error stack: ${findError.stack}`);
        return errorResponse(res, 500, 'Error finding order. Please try again.');
      }

      // Check again if order was assigned in the meantime (race condition)
      if (orderDoc.deliveryPartnerId) {
        const assignedId = orderDoc.deliveryPartnerId.toString();
        if (assignedId !== currentDeliveryId) {
          console.error(`❌ Order ${order.orderId} was just assigned to another delivery partner ${assignedId}`);
          return errorResponse(res, 403, 'Order was just assigned to another delivery partner. Please try another order.');
        }
      }

      // Assign order to this delivery partner (atomic: first accept wins)
      try {
        const assignedAt = new Date();
        const updated = await Order.findOneAndUpdate(
          {
            _id: orderDoc._id,
            $or: [{ deliveryPartnerId: null }, { deliveryPartnerId: { $exists: false } }]
          },
          {
            $set: {
              deliveryPartnerId: delivery._id,
              'assignmentInfo.deliveryPartnerId': currentDeliveryId,
              'assignmentInfo.assignedAt': assignedAt,
              'assignmentInfo.assignedBy': 'delivery_accept',
              'assignmentInfo.acceptedFromNotification': true,
              'assignmentInfo.noPartnerNotifiedAt': null,
              'assignmentInfo.noPartnerReason': null
            }
          },
          { new: true }
        );
        if (!updated) {
          return errorResponse(res, 403, 'Order was just assigned to another delivery partner. Please try another order.');
        }
        orderDoc = updated;
        clearAssignmentTimer(orderDoc._id.toString());

        // Tell other notified delivery partners to remove the offer.
        try {
          const otherPartners = (notifiedIdsForTaken || []).filter(id => id && id !== normalizedCurrentId);
          await notifyDeliveryPartnersOrderTaken(
            {
              orderMongoId: orderDoc._id?.toString?.() || orderDoc._id,
              orderId: orderDoc.orderId || order.orderId,
              acceptedBy: currentDeliveryId
            },
            otherPartners
          );
        } catch (takenErr) {
          console.warn('⚠️ Failed to emit order_taken:', takenErr?.message || takenErr);
        }

        try {
          const { calculateOrderSettlement } = await import('../../order/services/orderSettlementService.js');
          await calculateOrderSettlement(orderDoc._id);
        } catch (settlementErr) {
          console.error('⚠️ Settlement recalc after delivery accept failed:', settlementErr.message);
        }
      } catch (saveError) {
        console.error(`❌ Error saving order assignment: ${saveError.message}`);
        console.error(`❌ Error stack: ${saveError.stack}`);
        if (saveError.errors) {
          console.error(`❌ Validation errors:`, JSON.stringify(saveError.errors, null, 2));
        }
        if (saveError.name === 'ValidationError') {
          const validationMessages = Object.values(saveError.errors || {}).map(err => err.message).join(', ');
          return errorResponse(res, 400, `Validation error: ${validationMessages || saveError.message}`);
        }
        return errorResponse(res, 500, 'Failed to assign order. Please try again.');
      }

      // Reload order with populated data (use orderDoc._id to ensure we get the updated order)
      const updatedOrderId = orderDoc._id || orderId;
      try {
        order = await Order.findOne(buildOrderLookupQuery(updatedOrderId || orderId))
          .populate('restaurantId', 'name location address phone ownerPhone')
          .populate('userId', 'name phone')
          .lean();
        if (!order) {
          console.error(`❌ Order not found after assignment: ${updatedOrderId}`);
          return errorResponse(res, 500, 'Order not found after assignment. Please try again.');
        }
      } catch (reloadError) {
        console.error(`❌ Error reloading order after assignment: ${reloadError.message}`);
        console.error(`❌ Error stack: ${reloadError.stack}`);
        return errorResponse(res, 500, 'Error reloading order. Please try again.');
      }

      const updatedOrderDeliveryPartnerId = order.deliveryPartnerId?.toString();
      if (updatedOrderDeliveryPartnerId !== currentDeliveryId) {
        console.error(`❌ Order assignment failed - order still not assigned to ${currentDeliveryId}, got ${updatedOrderDeliveryPartnerId}`);
        return errorResponse(res, 500, 'Failed to assign order. Please try again.');
      }
    }
    // Check if order is in valid state to accept
    // 'confirmed' = restaurant accepted & notifications sent; 'preparing'/'ready' = food is being made
    const validStatuses = ['confirmed', 'preparing', 'ready'];
    if (!validStatuses.includes(order.status)) {
      console.warn(`⚠️ Order ${order.orderId} cannot be accepted. Current status: ${order.status}, Valid statuses: ${validStatuses.join(', ')}`);
      return errorResponse(res, 400, `Order cannot be accepted. Current status: ${order.status}. Order must be in 'confirmed', 'preparing' or 'ready' status.`);
    }

    // Get restaurant location
    let restaurantLat, restaurantLng;
    try {
      if (order.restaurantId && order.restaurantId.location && order.restaurantId.location.coordinates) {
        [restaurantLng, restaurantLat] = order.restaurantId.location.coordinates;
      } else {
        // Try to fetch restaurant from database

        const restaurantId = order.restaurantId?._id || order.restaurantId;
        const restaurant = await Restaurant.findById(restaurantId);
        if (restaurant && restaurant.location && restaurant.location.coordinates) {
          [restaurantLng, restaurantLat] = restaurant.location.coordinates;
        } else {
          console.error(`❌ Restaurant location not found for restaurant ID: ${restaurantId}`);
          console.error(`❌ Restaurant data:`, {
            restaurantExists: !!restaurant,
            hasLocation: !!restaurant?.location,
            hasCoordinates: !!restaurant?.location?.coordinates,
            locationType: typeof restaurant?.location
          });
          return errorResponse(res, 400, 'Restaurant location not found');
        }
      }

      // Validate coordinates
      if (!restaurantLat || !restaurantLng || isNaN(restaurantLat) || isNaN(restaurantLng)) {
        console.error(`❌ Invalid restaurant coordinates: lat=${restaurantLat}, lng=${restaurantLng}`);
        return errorResponse(res, 400, 'Invalid restaurant location coordinates');
      }
    } catch (locationError) {
      console.error(`❌ Error getting restaurant location: ${locationError.message}`);
      console.error(`❌ Location error stack: ${locationError.stack}`);
      return errorResponse(res, 500, 'Error getting restaurant location. Please try again.');
    }

    // Get delivery boy's current location
    let deliveryLat = effectiveLat;
    let deliveryLng = effectiveLng;
    if (!deliveryLat || !deliveryLng) {
      // Try to get from delivery partner's current location
      try {
        const deliveryPartner = await Delivery.findById(delivery._id).select('availability.currentLocation').lean();
        if (deliveryPartner?.availability?.currentLocation?.coordinates) {
          [deliveryLng, deliveryLat] = deliveryPartner.availability.currentLocation.coordinates;
        } else {
          console.error(`❌ Delivery partner location not found in profile`);
          return errorResponse(res, 400, 'Delivery partner location not found. Please enable location services.');
        }
      } catch (deliveryLocationError) {
        console.error(`❌ Error fetching delivery partner location: ${deliveryLocationError.message}`);
        return errorResponse(res, 500, 'Error getting delivery partner location. Please try again.');
      }
    }

    // Validate coordinates before calculating route
    if (!deliveryLat || !deliveryLng || isNaN(deliveryLat) || isNaN(deliveryLng) || !restaurantLat || !restaurantLng || isNaN(restaurantLat) || isNaN(restaurantLng)) {
      console.error(`❌ Invalid coordinates for route calculation:`, {
        deliveryLat,
        deliveryLng,
        restaurantLat,
        restaurantLng,
        deliveryLatValid: !!(deliveryLat && !isNaN(deliveryLat)),
        deliveryLngValid: !!(deliveryLng && !isNaN(deliveryLng)),
        restaurantLatValid: !!(restaurantLat && !isNaN(restaurantLat)),
        restaurantLngValid: !!(restaurantLng && !isNaN(restaurantLng))
      });
      return errorResponse(res, 400, 'Invalid location coordinates. Please ensure location services are enabled.');
    }

    // Calculate route from delivery boy to restaurant

    let routeData;
    const haversineDistance = (lat1, lng1, lat2, lng2) => {
      const R = 6371;
      const dLat = (lat2 - lat1) * Math.PI / 180;
      const dLng = (lng2 - lng1) * Math.PI / 180;
      const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      return R * c;
    };
    try {
      routeData = await calculateRoute(deliveryLat, deliveryLng, restaurantLat, restaurantLng);
      // Validate route data - ensure all required fields are present and valid
      if (!routeData || !routeData.coordinates || !Array.isArray(routeData.coordinates) || routeData.coordinates.length === 0 || typeof routeData.distance !== 'number' || isNaN(routeData.distance) || typeof routeData.duration !== 'number' || isNaN(routeData.duration)) {
        console.warn('⚠️ Route calculation returned invalid data, using fallback');
        // Fallback to straight line
        const distance = haversineDistance(deliveryLat, deliveryLng, restaurantLat, restaurantLng);
        routeData = {
          coordinates: [[deliveryLat, deliveryLng], [restaurantLat, restaurantLng]],
          distance: distance,
          duration: distance / 30 * 60,
          // Assume 30 km/h average speed
          method: 'haversine_fallback'
        };
      } else {}
    } catch (routeError) {
      console.error('❌ Error calculating route:', routeError);
      console.error('❌ Route error stack:', routeError.stack);
      // Fallback to straight line
      const distance = haversineDistance(deliveryLat, deliveryLng, restaurantLat, restaurantLng);
      routeData = {
        coordinates: [[deliveryLat, deliveryLng], [restaurantLat, restaurantLng]],
        distance: distance,
        duration: distance / 30 * 60,
        method: 'haversine_fallback'
      };
    }

    // Final validation - ensure routeData is valid before using it
    if (!routeData || !routeData.coordinates || !Array.isArray(routeData.coordinates) || routeData.coordinates.length === 0 || typeof routeData.distance !== 'number' || isNaN(routeData.distance) || typeof routeData.duration !== 'number' || isNaN(routeData.duration)) {
      console.error('❌ Route data validation failed after all fallbacks');
      console.error('❌ Route data:', JSON.stringify(routeData, null, 2));
      return errorResponse(res, 500, 'Failed to calculate route. Please try again.');
    }

    // Update order status and tracking

    // Use order._id (MongoDB ObjectId) - ensure it exists
    if (!order._id) {
      console.error(`❌ Order ${order.orderId} does not have _id field`);
      return errorResponse(res, 500, 'Order data is invalid');
    }
    const orderMongoId = order._id;
    // Prepare route data for storage - ensure coordinates are valid
    const routeToPickup = {
      coordinates: routeData.coordinates,
      distance: Number(routeData.distance),
      duration: Number(routeData.duration),
      calculatedAt: new Date(),
      method: routeData.method || 'unknown'
    };
    // Validate route coordinates before saving
    if (!Array.isArray(routeToPickup.coordinates) || routeToPickup.coordinates.length === 0) {
      console.error('❌ Invalid route coordinates');
      console.error('❌ Route coordinates:', routeToPickup.coordinates);
      return errorResponse(res, 500, 'Invalid route data. Please try again.');
    }
    let updatedOrder;
    try {
      // If order is still 'confirmed' when delivery boy accepts, advance to 'preparing'
      // This handles the case where delivery boy accepts quickly (restaurant confirmed but not yet marked preparing)
      const statusUpdate = {};
      if (order.status === 'confirmed') {
        statusUpdate.status = 'preparing';
        statusUpdate['tracking.preparing'] = {
          status: true,
          timestamp: new Date()
        };
      }
      updatedOrder = await Order.findByIdAndUpdate(orderMongoId, {
        $set: {
          'deliveryState.status': 'accepted',
          'deliveryState.acceptedAt': new Date(),
          'deliveryState.currentPhase': 'en_route_to_pickup',
          'deliveryState.routeToPickup': routeToPickup,
          ...statusUpdate
        }
      }, {
        new: true
      }).populate('restaurantId', 'name location address phone ownerPhone').populate('userId', 'name phone').lean();
      if (!updatedOrder) {
        console.error(`❌ Order ${orderMongoId} not found after update attempt`);
        return errorResponse(res, 404, 'Order not found');
      }
      // Push initial polyline / route array to Firebase Realtime DB
      try {
        const {
          getDb
        } = await import('../../../config/firebaseConfig.js');
        const db = getDb();
        const orderRef = db.ref(`active_orders/${updatedOrder._id}`);
        await orderRef.update({
          routeToPickup: routeToPickup,
          // Array of arrays [[lat, lng]]
          status: updatedOrder.status,
          boy_id: delivery._id.toString(),
          boy_lat: deliveryLat,
          boy_lng: deliveryLng,
          last_updated: Date.now()
        });
      } catch (firebaseErr) {
        console.error(`❌ Firebase Error saving route to pickup for order ${updatedOrder.orderId}:`, firebaseErr);
      }

      // Notify relevant parties if status was advanced to 'preparing'
      if (statusUpdate.status === 'preparing') {
        try {
          const {
            notifyRestaurantOrderUpdate
          } = await import('../../order/services/restaurantNotificationService.js');
          await notifyRestaurantOrderUpdate(updatedOrder._id.toString(), 'preparing');
        } catch (notifError) {
          console.error('⚠️ Could not notify about preparing status change:', notifError.message);
          // Non-critical - don't fail the acceptance
        }
      }
    } catch (updateError) {
      console.error('❌ Error updating order:', updateError);
      console.error('❌ Update error message:', updateError.message);
      console.error('❌ Update error name:', updateError.name);
      console.error('❌ Update error stack:', updateError.stack);
      if (updateError.errors) {
        console.error('❌ Update validation errors:', updateError.errors);
      }
      return errorResponse(res, 500, `Failed to update order: ${updateError.message || 'Unknown error'}`);
    }

    try {
      await evaluateChallengesOnDeliveryAccepted({
        orderId: updatedOrder._id,
        deliveryPartnerId: delivery._id,
        eventDate: new Date(),
        zoneId: updatedOrder?.assignmentInfo?.zoneId || null
      });
    } catch {
      // Challenge evaluation is non-blocking for order acceptance flow.
    }
    // Calculate delivery distance (restaurant to customer) for earnings calculation
    let deliveryDistance = 0;
    if (updatedOrder.restaurantId?.location?.coordinates && updatedOrder.address?.location?.coordinates) {
      const [restaurantLng, restaurantLat] = updatedOrder.restaurantId.location.coordinates;
      const [customerLng, customerLat] = updatedOrder.address.location.coordinates;

      // Calculate distance using Haversine formula
      const R = 6371; // Earth radius in km
      const dLat = (customerLat - restaurantLat) * Math.PI / 180;
      const dLng = (customerLng - restaurantLng) * Math.PI / 180;
      const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(restaurantLat * Math.PI / 180) * Math.cos(customerLat * Math.PI / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      deliveryDistance = R * c;
    }

    // Calculate estimated earnings based on delivery distance
    let estimatedEarnings = null;
    try {
      const DeliveryBoyCommission = (await import('../../admin/models/DeliveryBoyCommission.js')).default;

      // Resolve tier details from restaurant zone if available
      let tierName = null;
      let adminRetentionPercent = 0;
      try {
        const Zone = (await import('../../admin/models/Zone.js')).default;
        const Tier = (await import('../../admin/models/Tier.js')).default;
        const restaurantZoneId = updatedOrder.restaurantId?.zoneId;
        if (restaurantZoneId) {
          const zone = await Zone.findById(restaurantZoneId).select('tierId').lean();
          if (zone?.tierId) {
            const tier = await Tier.findById(zone.tierId).select('name deliveryPricing.adminRetentionPercent').lean();
            tierName = tier?.name || null;
            adminRetentionPercent = clampPercent(tier?.deliveryPricing?.adminRetentionPercent ?? 0);
          }
        }
      } catch (tierError) {
        console.error('Error resolving tier for delivery commission:', tierError.message);
      }

      const commissionResult = await DeliveryBoyCommission.calculateCommission(
        deliveryDistance,
        tierName
      );

      // Validate commission result
      if (!commissionResult || !commissionResult.breakdown || typeof commissionResult.commission !== 'number' || isNaN(commissionResult.commission)) {
        throw new Error('Invalid commission result structure');
      }
      const breakdown = commissionResult.breakdown || {};
      const rule = commissionResult.rule || {
        minDistance: 4
      };
      const split = calculateDeliverySplit(
        updatedOrder?.pricing?.adminDeliveryCost ?? updatedOrder?.pricing?.deliveryFee ?? 0,
        adminRetentionPercent
      );
      estimatedEarnings = {
        basePayout: Math.round((Number(breakdown.basePayout ?? 0)) * 100) / 100,
        distance: Math.round(deliveryDistance * 100) / 100,
        commissionPerKm: Math.round((Number(breakdown.commissionPerKm ?? 0)) * 100) / 100,
        distanceCommission: Math.round((Number(breakdown.distanceCommission ?? 0)) * 100) / 100,
        totalEarning: Math.round(Number(split.deliveryPartnerShare ?? 0) * 100) / 100,
        breakdown: {
          basePayout: Number(breakdown.basePayout ?? 0),
          distance: deliveryDistance,
          commissionPerKm: Number(breakdown.commissionPerKm ?? 0),
          distanceCommission: Number(breakdown.distanceCommission ?? 0),
          minDistance: Number(rule.minDistance ?? 0),
          adminRetentionPercent: Number(split.adminRetentionPercent || 0),
          adminRetainedDelivery: Number(split.adminRetainedDelivery || 0)
        }
      };
    } catch (earningsError) {
      console.error('❌ Error calculating estimated earnings:', earningsError);
      console.error('❌ Earnings error stack:', earningsError.stack);
      estimatedEarnings = {
        basePayout: 0,
        distance: Math.round(deliveryDistance * 100) / 100,
        commissionPerKm: 0,
        distanceCommission: 0,
        totalEarning: 0,
        breakdown: {
          basePayout: 0,
          distance: deliveryDistance,
          commissionPerKm: 0,
          distanceCommission: 0,
          minDistance: 0
        }
      };
    }

    // Resolve payment method for delivery boy (COD vs Online) - use Payment collection if order.payment is wrong
    let paymentMethod = updatedOrder.payment?.method || 'razorpay';
    if (paymentMethod !== 'cash') {
      try {
        const paymentRecord = await Payment.findOne({
          orderId: updatedOrder._id
        }).select('method').lean();
        if (paymentRecord?.method === 'cash') paymentMethod = 'cash';
      } catch (e) {/* ignore */}
    }
    const orderWithPayment = {
      ...updatedOrder,
      paymentMethod
    };
    // Fire-and-forget FCM lifecycle notification for delivery partner.
    (async () => {
      try {
        const { notifyDeliveryOrderLifecycle } = await import('../../order/services/deliveryNotificationService.js');
        await notifyDeliveryOrderLifecycle(delivery._id?.toString(), updatedOrder, 'accepted');
      } catch (deliveryPushErr) {
        console.error('Error sending delivery accepted notification:', deliveryPushErr);
      }
    })();

    return successResponse(res, 200, 'Order accepted successfully', {
      order: orderWithPayment,
      route: {
        coordinates: routeData.coordinates,
        distance: routeData.distance,
        duration: routeData.duration,
        method: routeData.method
      },
      estimatedEarnings: estimatedEarnings,
      deliveryDistance: deliveryDistance
    });
  } catch (error) {
    logger.error(`Error accepting order: ${error.message}`);
    console.error('❌ Error accepting order - Full error:', {
      message: error.message,
      stack: error.stack,
      name: error.name,
      orderId: req.params?.orderId,
      deliveryId: req.delivery?._id
    });
    return errorResponse(res, 500, error.message || 'Failed to accept order');
  }
});

/**
 * Reject Order (Delivery Boy rejects the offered order)
 * PATCH /api/delivery/orders/:orderId/reject
 */
export const rejectOrder = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery;
    const { orderId } = req.params;

    if (!orderId) {
      return errorResponse(res, 400, 'Invalid order ID');
    }

    const orderLookup = mongoose.Types.ObjectId.isValid(orderId) && String(orderId).length === 24
      ? { $or: [{ _id: orderId }, { orderId }] }
      : { orderId };

    const orderDoc = await Order.findOne(orderLookup);
    if (!orderDoc) {
      return errorResponse(res, 404, 'Order not found');
    }

    if (orderDoc.deliveryPartnerId) {
      return errorResponse(res, 400, 'Order already assigned');
    }

    const assignmentInfo = orderDoc.assignmentInfo || {};
    const currentCandidateId = assignmentInfo.currentCandidateId?.toString();
    const currentDeliveryId = delivery._id.toString();
    const phase = assignmentInfo.notificationPhase;

    if (phase === 'sequential') {
      if (!currentCandidateId || currentCandidateId !== currentDeliveryId) {
        return errorResponse(res, 403, 'Order not available for you');
      }

      const rejectedSet = new Set(
        (assignmentInfo.rejectedDeliveryPartnerIds || []).map(id => id?.toString()).filter(Boolean)
      );
      rejectedSet.add(currentDeliveryId);

      orderDoc.assignmentInfo = {
        ...(assignmentInfo || {}),
        rejectedDeliveryPartnerIds: Array.from(rejectedSet),
        currentCandidateId: null
      };
      await orderDoc.save();
      clearAssignmentTimer(orderDoc._id.toString());

      // Notify next candidate in sequence (legacy)
      try {
        const freshOrderDoc = await Order.findById(orderDoc._id).select('orderId restaurantId assignmentInfo deliveryPartnerId');
        if (!freshOrderDoc || freshOrderDoc.deliveryPartnerId) {
          return successResponse(res, 200, 'Order rejected successfully', {
            orderId: orderDoc.orderId || orderDoc._id
          });
        }

        const restaurantId = freshOrderDoc.restaurantId?._id || freshOrderDoc.restaurantId;
        let restaurant = null;
        if (restaurantId) {
          restaurant = await Restaurant.findById(restaurantId).select('location').lean();
        }
        if (!restaurant && restaurantId) {
          restaurant = await Restaurant.findOne({
            $or: [{ restaurantId }, { _id: restaurantId }]
          }).select('location').lean();
        }

        if (restaurant?.location?.coordinates?.length >= 2) {
          const [restaurantLng, restaurantLat] = restaurant.location.coordinates;
          const result = await notifyNextDeliveryPartner(freshOrderDoc, restaurantLat, restaurantLng);
          if (!result?.notified) {
            console.warn(`⚠️ [DeliveryAssign] No next delivery partner notified after reject for order ${freshOrderDoc.orderId || freshOrderDoc._id}`);
          }
          try {
            const { notifyDeliveryOrderLifecycle } = await import('../../order/services/deliveryNotificationService.js');
            await notifyDeliveryOrderLifecycle(currentDeliveryId, { _id: freshOrderDoc._id, orderId: freshOrderDoc.orderId }, 'reassigned');
          } catch (deliveryNotifErr) {
            console.error('Error notifying delivery reassign after reject:', deliveryNotifErr);
          }
        } else {
          console.warn(`⚠️ [DeliveryAssign] Restaurant location missing while advancing reject flow for order ${freshOrderDoc.orderId || freshOrderDoc._id}`);
        }
      } catch (notifyErr) {
        console.error('❌ Error notifying next delivery partner after reject:', notifyErr);
      }
    } else {
      // Broadcast/priority/expanded offers: rider can reject if they were notified.
      const notifiedIds = Array.from(new Set([
        ...(assignmentInfo.broadcastDeliveryPartnerIds || []),
        ...(assignmentInfo.priorityDeliveryPartnerIds || []),
        ...(assignmentInfo.expandedDeliveryPartnerIds || [])
      ].map(id => id?.toString?.() || String(id || '')).filter(Boolean)));

      if (notifiedIds.length === 0) {
        return errorResponse(res, 400, 'Order rejection not available for this order');
      }
      if (!notifiedIds.includes(currentDeliveryId)) {
        return errorResponse(res, 403, 'Order not available for you');
      }

      const rejectedSet = new Set(
        (assignmentInfo.broadcastRejectedDeliveryPartnerIds || []).map(id => id?.toString?.() || String(id || '')).filter(Boolean)
      );
      rejectedSet.add(currentDeliveryId);

      orderDoc.assignmentInfo = {
        ...(assignmentInfo || {}),
        broadcastRejectedDeliveryPartnerIds: Array.from(rejectedSet)
      };
      await orderDoc.save();
      clearAssignmentTimer(orderDoc._id.toString());

      // If everyone rejected, notify restaurant immediately (no auto-cancel).
      if (rejectedSet.size >= notifiedIds.length) {
        await Order.findByIdAndUpdate(orderDoc._id, {
          $set: {
            'assignmentInfo.noPartnerNotifiedAt': new Date(),
            'assignmentInfo.noPartnerReason': 'all_rejected'
          }
        });
        await notifyRestaurantOrderMessage(orderDoc._id.toString(), {
          status: orderDoc.status,
          type: 'delivery_assignment_failed',
          message: `All notified delivery partners rejected Order #${orderDoc.orderId}. You can tap Resend to notify nearby delivery partners again.`
        });
      }
      try {
        const { notifyDeliveryOrderLifecycle } = await import('../../order/services/deliveryNotificationService.js');
        await notifyDeliveryOrderLifecycle(currentDeliveryId, { _id: orderDoc._id, orderId: orderDoc.orderId }, 'reassigned');
      } catch (deliveryNotifErr) {
        console.error('Error notifying delivery reassign after broadcast reject:', deliveryNotifErr);
      }
    }

    return successResponse(res, 200, 'Order rejected successfully', {
      orderId: orderDoc.orderId || orderDoc._id
    });
  } catch (error) {
    console.error('❌ Error rejecting order:', error);
    return errorResponse(res, 500, 'Failed to reject order');
  }
});

/**
 * Confirm Reached Pickup
 * PATCH /api/delivery/orders/:orderId/reached-pickup
 */
export const confirmReachedPickup = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery;
    const {
      orderId
    } = req.params;
    const deliveryId = delivery._id;
    // Find order by _id or orderId field
    let order = null;

    // Check if orderId is a valid MongoDB ObjectId
    if (mongoose.Types.ObjectId.isValid(orderId) && orderId.length === 24) {
      order = await Order.findOne({
        _id: orderId,
        deliveryPartnerId: deliveryId
      });
    } else {
      // If not a valid ObjectId, search by orderId field
      order = await Order.findOne({
        orderId: orderId,
        deliveryPartnerId: deliveryId
      });
    }
    if (!order) {
      console.warn(`⚠️ Order not found - orderId: ${orderId}, deliveryId: ${deliveryId}`);
      return errorResponse(res, 404, 'Order not found or not assigned to you');
    }
    // Initialize deliveryState if it doesn't exist
    if (!order.deliveryState) {
      order.deliveryState = {
        status: 'accepted',
        currentPhase: 'en_route_to_pickup'
      };
    }

    // Ensure currentPhase exists
    if (!order.deliveryState.currentPhase) {
      order.deliveryState.currentPhase = 'en_route_to_pickup';
    }

    // Check if order is already past pickup phase (order ID confirmed or out for delivery)
    // If so, return success with current state (idempotent)
    const isPastPickupPhase = order.deliveryState.currentPhase === 'en_route_to_delivery' || order.deliveryState.currentPhase === 'picked_up' || order.deliveryState.status === 'order_confirmed' || order.status === 'out_for_delivery';
    if (isPastPickupPhase) {
      const syncedOrder = await syncOutForDeliveryStatusIfNeeded(order);
      return successResponse(res, 200, 'Order is already past pickup phase', {
        order: syncedOrder || order,
        message: 'Order is already out for delivery'
      });
    }

    // Check if order is in valid state
    // Allow reached pickup if:
    // - currentPhase is 'en_route_to_pickup' OR
    // - currentPhase is 'at_pickup' (already at pickup - idempotent, allow re-confirmation)
    // - status is 'accepted' OR  
    // - currentPhase is 'accepted' (alternative phase name)
    // - order status is 'preparing' or 'ready' (restaurant preparing/ready)
    const isValidState = order.deliveryState.currentPhase === 'en_route_to_pickup' || order.deliveryState.currentPhase === 'at_pickup' ||
    // Already at pickup - idempotent
    order.deliveryState.status === 'accepted' || order.deliveryState.status === 'reached_pickup' ||
    // Already reached - idempotent
    order.deliveryState.currentPhase === 'accepted' || order.status === 'preparing' ||
    // Order is preparing, can reach pickup
    order.status === 'ready'; // Order is ready, can reach pickup

    // If already at pickup, just return success (idempotent operation)
    if (order.deliveryState.currentPhase === 'at_pickup' || order.deliveryState.status === 'reached_pickup') {
      return successResponse(res, 200, 'Reached pickup already confirmed', {
        order,
        message: 'Order was already marked as reached pickup'
      });
    }
    if (!isValidState) {
      return errorResponse(res, 400, `Order is not in valid state for reached pickup. Current phase: ${order.deliveryState?.currentPhase || 'unknown'}, Status: ${order.deliveryState?.status || 'unknown'}, Order status: ${order.status || 'unknown'}`);
    }

    // Update order state
    order.deliveryState.status = 'reached_pickup';
    order.deliveryState.currentPhase = 'at_pickup';
    order.deliveryState.reachedPickupAt = new Date();
    await order.save();
    // After 10 seconds, trigger order ID confirmation request
    // Use order._id (MongoDB ObjectId) instead of orderId string
    const orderMongoId = order._id;
    setTimeout(async () => {
      try {
        const freshOrder = await Order.findById(orderMongoId);
        if (freshOrder && freshOrder.deliveryState?.currentPhase === 'at_pickup') {
          // Emit socket event to request order ID confirmation
          let getIO;
          try {
            const serverModule = await import('../../../server.js');
            getIO = serverModule.getIO;
          } catch (importError) {
            console.error('Error importing server module:', importError);
            return;
          }
          if (getIO) {
            const io = getIO();
            if (io) {
              const deliveryNamespace = io.of('/delivery');
              const deliveryId = delivery._id.toString();
              deliveryNamespace.to(`delivery:${deliveryId}`).emit('request_order_id_confirmation', {
                orderId: freshOrder.orderId,
                orderMongoId: freshOrder._id.toString()
              });
            }
          }
        }
      } catch (error) {
        console.error('Error sending order ID confirmation request:', error);
      }
    }, 10000); // 10 seconds delay

    return successResponse(res, 200, 'Reached pickup confirmed', {
      order,
      message: 'Order ID confirmation will be requested in 10 seconds'
    });
  } catch (error) {
    logger.error(`Error confirming reached pickup: ${error.message}`);
    return errorResponse(res, 500, 'Failed to confirm reached pickup');
  }
});

/**
 * Confirm Order ID
 * PATCH /api/delivery/orders/:orderId/confirm-order-id
 */
export const confirmOrderId = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery;
    const {
      orderId
    } = req.params;
    const {
      confirmedOrderId,
      billImageUrl
    } = req.body; // Order ID confirmed by delivery boy, bill image URL
    const {
      currentLat,
      currentLng
    } = req.body; // Current location for route calculation

    // Find order by _id or orderId - try multiple methods for better compatibility
    let order = null;
    const deliveryId = delivery._id;

    // Method 1: Try as MongoDB ObjectId
    if (mongoose.Types.ObjectId.isValid(orderId) && orderId.length === 24) {
      order = await Order.findOne({
        $and: [{
          _id: orderId
        }, {
          deliveryPartnerId: deliveryId
        }]
      }).populate('userId', 'name phone').populate('restaurantId', 'name location address phone ownerPhone').lean();
    }

    // Method 2: Try by orderId field
    if (!order) {
      order = await Order.findOne({
        $and: [{
          orderId: orderId
        }, {
          deliveryPartnerId: deliveryId
        }]
      }).populate('userId', 'name phone').populate('restaurantId', 'name location address phone ownerPhone').lean();
    }

    // Method 3: Try with string comparison for deliveryPartnerId
    if (!order) {
      order = await Order.findOne({
        $and: [{
          $or: [{
            _id: orderId
          }, {
            orderId: orderId
          }]
        }, {
          deliveryPartnerId: deliveryId.toString()
        }]
      }).populate('userId', 'name phone').populate('restaurantId', 'name location address phone ownerPhone').lean();
    }
    if (!order) {
      console.error(`❌ Order ${orderId} not found or not assigned to delivery ${deliveryId}`);
      return errorResponse(res, 404, 'Order not found or not assigned to you');
    }

    // Verify order ID matches
    if (confirmedOrderId && confirmedOrderId !== order.orderId) {
      return errorResponse(res, 400, 'Order ID does not match');
    }

    // Check if order is in valid state
    // Initialize deliveryState if it doesn't exist
    if (!order.deliveryState) {
      // If deliveryState doesn't exist, initialize it but still allow confirmation
      // This can happen if reached pickup was confirmed but deliveryState wasn't saved properly
      order.deliveryState = {
        status: 'reached_pickup',
        currentPhase: 'at_pickup'
      };
    }

    // Ensure currentPhase exists
    if (!order.deliveryState.currentPhase) {
      order.deliveryState.currentPhase = 'at_pickup';
    }

    // Check if order ID is already confirmed (idempotent check)
    const isAlreadyConfirmed = order.deliveryState?.status === 'order_confirmed' || order.deliveryState?.currentPhase === 'en_route_to_delivery' || order.deliveryState?.currentPhase === 'picked_up' || order.status === 'out_for_delivery' || order.deliveryState?.orderIdConfirmedAt;
    if (isAlreadyConfirmed) {
      // Order ID is already confirmed - return success with current order data (idempotent)
      let orderForResponse = await syncOutForDeliveryStatusIfNeeded(order) || order;

      // Get customer location for route calculation if not already calculated
      const [customerLng, customerLat] = orderForResponse.address.location.coordinates;

      // Get delivery boy's current location
      let deliveryLat = currentLat;
      let deliveryLng = currentLng;
      if (!deliveryLat || !deliveryLng) {
        const deliveryPartner = await Delivery.findById(delivery._id).select('availability.currentLocation').lean();
        if (deliveryPartner?.availability?.currentLocation?.coordinates) {
          [deliveryLng, deliveryLat] = deliveryPartner.availability.currentLocation.coordinates;
        } else if (order.restaurantId) {
          let restaurant = null;
          if (mongoose.Types.ObjectId.isValid(order.restaurantId)) {
            restaurant = await Restaurant.findById(order.restaurantId).select('location').lean();
          } else {
            restaurant = await Restaurant.findOne({
              restaurantId: order.restaurantId
            }).select('location').lean();
          }
          if (restaurant?.location?.coordinates) {
            [deliveryLng, deliveryLat] = restaurant.location.coordinates;
          }
        }
      }

      // Return existing route if available, otherwise calculate new route
      let routeData = null;
      if (orderForResponse.deliveryState?.routeToDelivery?.coordinates?.length > 0) {
        // Use existing route
        routeData = {
          coordinates: orderForResponse.deliveryState.routeToDelivery.coordinates,
          distance: orderForResponse.deliveryState.routeToDelivery.distance,
          duration: orderForResponse.deliveryState.routeToDelivery.duration,
          method: orderForResponse.deliveryState.routeToDelivery.method || 'dijkstra'
        };
      } else if (deliveryLat && deliveryLng && customerLat && customerLng) {
        // Calculate new route if not available
        routeData = await calculateRoute(deliveryLat, deliveryLng, customerLat, customerLng, {
          useDijkstra: true
        });
      }
      return successResponse(res, 200, 'Order ID already confirmed', {
        order: orderForResponse,
        route: routeData
      });
    }

    // Check if order is in valid state for order ID confirmation
    // Allow confirmation if:
    // - currentPhase is 'at_pickup' (after Reached Pickup) OR
    // - status is 'reached_pickup' OR
    // - order status is 'preparing' or 'ready' (restaurant preparing/ready) OR
    // - currentPhase is 'en_route_to_pickup' or status is 'accepted' (Reached Pickup not yet persisted / edge case)
    const isValidState = order.deliveryState.currentPhase === 'at_pickup' || order.deliveryState.status === 'reached_pickup' || order.status === 'preparing' || order.status === 'ready' || order.deliveryState.currentPhase === 'en_route_to_pickup' || order.deliveryState.status === 'accepted';
    if (!isValidState) {
      return errorResponse(res, 400, `Order is not at pickup. Current phase: ${order.deliveryState?.currentPhase || 'unknown'}, Status: ${order.deliveryState?.status || 'unknown'}, Order status: ${order.status || 'unknown'}`);
    }

    // Get customer location
    if (!order.address?.location?.coordinates || order.address.location.coordinates.length < 2) {
      return errorResponse(res, 400, 'Customer location not found');
    }
    const [customerLng, customerLat] = order.address.location.coordinates;

    // Get delivery boy's current location (should be at restaurant)
    let deliveryLat = currentLat;
    let deliveryLng = currentLng;
    if (!deliveryLat || !deliveryLng) {
      // Try to get from delivery partner's current location
      const deliveryPartner = await Delivery.findById(delivery._id).select('availability.currentLocation').lean();
      if (deliveryPartner?.availability?.currentLocation?.coordinates) {
        [deliveryLng, deliveryLat] = deliveryPartner.availability.currentLocation.coordinates;
      } else {
        // Use restaurant location as fallback
        // order.restaurantId might be a string or ObjectId
        let restaurant = null;
        if (mongoose.Types.ObjectId.isValid(order.restaurantId)) {
          restaurant = await Restaurant.findById(order.restaurantId).select('location').lean();
        } else {
          // Try to find by restaurantId field if it's a string
          restaurant = await Restaurant.findOne({
            restaurantId: order.restaurantId
          }).select('location').lean();
        }
        if (restaurant?.location?.coordinates) {
          [deliveryLng, deliveryLat] = restaurant.location.coordinates;
        } else {
          return errorResponse(res, 400, 'Location not found for route calculation');
        }
      }
    }

    // Calculate route from restaurant to customer using Dijkstra algorithm
    const routeData = await calculateRoute(deliveryLat, deliveryLng, customerLat, customerLng, {
      useDijkstra: true
    });

    // Update order state - use order._id (MongoDB _id) not orderId string
    // Since we found the order, order._id should exist (from .lean() it's a plain object with _id)
    const orderMongoId = order._id;
    if (!orderMongoId) {
      return errorResponse(res, 500, 'Order ID not found in order object');
    }
    const updateData = {
      'deliveryState.status': 'order_confirmed',
      'deliveryState.currentPhase': 'en_route_to_delivery',
      'deliveryState.orderIdConfirmedAt': new Date(),
      'deliveryState.routeToDelivery': {
        coordinates: routeData.coordinates,
        distance: routeData.distance,
        duration: routeData.duration,
        calculatedAt: new Date(),
        method: routeData.method
      },
      status: 'out_for_delivery',
      'tracking.outForDelivery': {
        status: true,
        timestamp: new Date()
      }
    };

    // Add bill image URL if provided (with validation)
    if (billImageUrl) {
      // Validate URL format
      try {
        const url = new URL(billImageUrl);
        // Ensure it's a valid HTTP/HTTPS URL
        if (!['http:', 'https:'].includes(url.protocol)) {
          return errorResponse(res, 400, 'Bill image URL must be HTTP or HTTPS');
        }
        // Optional: Validate it's from Cloudinary (security check)
        if (!url.hostname.includes('cloudinary.com') && !url.hostname.includes('res.cloudinary.com')) {
          console.warn(`⚠️ Bill image URL is not from Cloudinary: ${url.hostname}`);
          // Don't reject, but log warning for monitoring
        }
        updateData.billImageUrl = billImageUrl;
      } catch (urlError) {
        console.error(`❌ Invalid bill image URL format: ${billImageUrl}`, urlError);
        return errorResponse(res, 400, 'Invalid bill image URL format');
      }
    }
    const updatedOrder = await Order.findByIdAndUpdate(orderMongoId, {
      $set: updateData
    }, {
      new: true
    }).populate('userId', 'name phone').populate('restaurantId', 'name location address').lean();
    // Push delivery polyline / route array to Firebase Realtime DB
    try {
      const {
        getDb
      } = await import('../../../config/firebaseConfig.js');
      const db = getDb();
      const orderRef = db.ref(`active_orders/${updatedOrder._id}`);
      await orderRef.update({
        routeToDelivery: {
          coordinates: routeData.coordinates,
          distance: routeData.distance,
          duration: routeData.duration,
          calculatedAt: Date.now(),
          method: routeData.method
        },
        status: updatedOrder.status,
        boy_id: delivery._id.toString(),
        boy_lat: deliveryLat,
        boy_lng: deliveryLng,
        last_updated: Date.now()
      });
    } catch (firebaseErr) {
      console.error(`❌ Firebase Error saving route to delivery for order ${updatedOrder.orderId}:`, firebaseErr);
    }

    // Send response first, then handle socket notification asynchronously
    const responseData = {
      order: updatedOrder,
      route: {
        coordinates: routeData.coordinates,
        distance: routeData.distance,
        duration: routeData.duration,
        method: routeData.method
      }
    };
    const response = successResponse(res, 200, 'Order ID confirmed', responseData);

    // Emit socket event + FCM push to customer asynchronously (don't block response)
    (async () => {
      try {
        // Get IO instance dynamically to avoid circular dependencies
        const serverModule = await import('../../../server.js');
        const getIO = serverModule.getIO;
        const io = getIO ? getIO() : null;
        if (io) {
          // Emit to customer tracking this order
          // Format matches server.js: order:${orderId}
          io.to(`order:${updatedOrder._id.toString()}`).emit('order_status_update', {
            title: "Order Update",
            message: "Your delivery partner is on the way! 🏍️",
            status: 'out_for_delivery',
            orderId: updatedOrder.orderId,
            deliveryStartedAt: new Date(),
            estimatedDeliveryTime: routeData.duration || null
          });
        } else {
          console.warn('⚠️ Socket.IO not initialized, skipping customer notification');
        }

        // Also send FCM push to user for out_for_delivery
        try {
          const {
            notifyUserOrderUpdate
          } = await import('../../order/services/userNotificationService.js');
          if (notifyUserOrderUpdate) {
            await notifyUserOrderUpdate(updatedOrder._id.toString(), 'out_for_delivery');
          }
        } catch (notifError) {
          console.error('Error sending customer FCM notification:', notifError);
        }

        // Also notify delivery app for lifecycle visibility.
        try {
          const { notifyDeliveryOrderLifecycle } = await import('../../order/services/deliveryNotificationService.js');
          await notifyDeliveryOrderLifecycle(delivery._id?.toString(), updatedOrder, 'out_for_delivery');
        } catch (notifError) {
          console.error('Error sending delivery FCM notification:', notifError);
        }

      } catch (notifError) {
        console.error('Error sending customer notification:', notifError);
        // Don't fail the response if notification fails
      }
    })();
    return response;
  } catch (error) {
    logger.error(`Error confirming order ID: ${error.message}`);
    console.error('Error stack:', error.stack);
    return errorResponse(res, 500, 'Failed to confirm order ID');
  }
});

/**
 * Confirm Reached Drop (Delivery Boy reached customer location)
 * PATCH /api/delivery/orders/:orderId/reached-drop
 */
export const confirmReachedDrop = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery;
    const {
      orderId
    } = req.params;
    if (!delivery || !delivery._id) {
      return errorResponse(res, 401, 'Delivery partner authentication required');
    }
    if (!orderId) {
      return errorResponse(res, 400, 'Order ID is required');
    }

    // Find order by _id or orderId, and ensure it's assigned to this delivery partner
    // Use ObjectId-safe lookup for custom IDs like ORD-xxxx
    const deliveryId = delivery._id;
    const orderLookup = buildOrderLookupQuery(orderId);
    // Try finding order with different deliveryPartnerId comparison methods
    // First try without lean() to get Mongoose document (needed for proper ObjectId comparison)
    let order = await Order.findOne({
      $and: [orderLookup, {
        deliveryPartnerId: deliveryId // Try as ObjectId first (most common)
      }]
    });

    // If not found, try with string comparison
    if (!order) {
      order = await Order.findOne({
        $and: [orderLookup, {
          deliveryPartnerId: deliveryId.toString() // Try as string
        }]
      });
    }
    if (!order) {
      console.error(`❌ Order ${orderId} not found or not assigned to delivery ${deliveryId}`);
      return errorResponse(res, 404, 'Order not found or not assigned to you');
    }
    // Initialize deliveryState if it doesn't exist
    if (!order.deliveryState) {
      order.deliveryState = {
        status: 'pending',
        currentPhase: 'assigned'
      };
    }

    // Ensure deliveryState.currentPhase exists
    if (!order.deliveryState.currentPhase) {
      order.deliveryState.currentPhase = 'assigned';
    }

    // Check if order is in valid state
    // Allow reached drop if order is out_for_delivery OR if currentPhase is en_route_to_delivery OR status is order_confirmed
    const isValidState = order.status === 'out_for_delivery' || order.deliveryState?.currentPhase === 'en_route_to_delivery' || order.deliveryState?.status === 'order_confirmed' || order.deliveryState?.currentPhase === 'at_delivery'; // Allow if already at delivery (idempotent)

    if (!isValidState) {
      return errorResponse(res, 400, `Order is not in valid state for reached drop. Current status: ${order.status}, Phase: ${order.deliveryState?.currentPhase || 'unknown'}`);
    }

    // Update order state - only if not already at delivery (idempotent)
    let finalOrder = null;
    if (order.deliveryState.currentPhase !== 'at_delivery') {
      try {
        const otpCode = generateDropOtpCode();
        // Update the order document directly since we have it
        order.deliveryState.status = 'en_route_to_delivery';
        order.deliveryState.currentPhase = 'at_delivery';
        order.deliveryState.reachedDropAt = new Date();
        order.deliveryVerification = order.deliveryVerification || {};
        order.deliveryVerification.dropOtp = {
          code: otpCode,
          generatedAt: new Date(),
          verified: false,
          verifiedAt: null
        };

        // Save the order
        await order.save();

        // Populate and get the updated order for response
        const updatedOrder = await Order.findById(order._id).populate('restaurantId', 'name location address phone ownerPhone').populate('userId', 'name phone').lean(); // Use lean() for better performance

        if (!updatedOrder) {
          console.error(`❌ Failed to fetch updated order ${order._id}`);
          return errorResponse(res, 500, 'Failed to update order state');
        }
        finalOrder = updatedOrder;
        console.log('🔐 [DeliveryOTP] Drop OTP generated', {
          orderId: finalOrder.orderId || finalOrder._id?.toString?.() || orderId,
          orderMongoId: finalOrder._id?.toString?.() || null,
          otpCode
        });
      } catch (updateError) {
        console.error(`❌ Error updating order ${order._id}:`, updateError);
        console.error('Update error stack:', updateError.stack);
        console.error('Update error details:', {
          message: updateError.message,
          name: updateError.name,
          orderId: order._id,
          orderStatus: order.status,
          deliveryPhase: order.deliveryState?.currentPhase
        });
        throw updateError; // Re-throw to be caught by outer catch
      }
    } else {
      // If already at delivery, populate the order for response
      try {
        const populatedOrder = await Order.findById(order._id).populate('restaurantId', 'name location address phone ownerPhone').populate('userId', 'name phone').lean(); // Use lean() for better performance

        if (!populatedOrder) {
          console.error(`❌ Failed to fetch order ${order._id} details`);
          return errorResponse(res, 500, 'Failed to fetch order details');
        }
        finalOrder = populatedOrder;
      } catch (fetchError) {
        console.error(`❌ Error fetching order ${order._id}:`, fetchError);
        console.error('Fetch error stack:', fetchError.stack);
        throw fetchError; // Re-throw to be caught by outer catch
      }
    }
    if (!finalOrder) {
      return errorResponse(res, 500, 'Failed to process order');
    }
    const orderIdForLog = finalOrder.orderId || finalOrder._id?.toString() || orderId;
    return successResponse(res, 200, 'Reached drop confirmed', {
      order: finalOrder,
      message: 'Reached drop location confirmed'
    });
  } catch (error) {
    logger.error(`Error confirming reached drop: ${error.message}`);
    console.error('Error stack:', error.stack);
    console.error('Error details:', {
      message: error.message,
      name: error.name,
      orderId: req.params?.orderId,
      deliveryId: req.delivery?._id
    });
    return errorResponse(res, 500, `Failed to confirm reached drop: ${error.message}`);
  }
});

/**
 * Verify Drop OTP (Delivery Boy verifies customer code)
 * POST /api/delivery/orders/:orderId/verify-drop-otp
 */
export const verifyDropOtp = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery;
    const { orderId } = req.params;
    const enteredOtp = String(req.body?.otp || '').trim();

    if (!delivery?._id) {
      return errorResponse(res, 401, 'Delivery partner authentication required');
    }
    if (!orderId) {
      return errorResponse(res, 400, 'Order ID is required');
    }
    if (!/^\d{4}$/.test(enteredOtp)) {
      return errorResponse(res, 400, 'OTP must be 4 digits');
    }

    const orderLookup = buildOrderLookupQuery(orderId);
    const deliveryId = delivery._id;
    let order = await Order.findOne({ $and: [orderLookup, { deliveryPartnerId: deliveryId }] });
    if (!order) {
      order = await Order.findOne({ $and: [orderLookup, { deliveryPartnerId: deliveryId.toString() }] });
    }
    if (!order) {
      return errorResponse(res, 404, 'Order not found or not assigned to you');
    }

    const savedOtp = String(order?.deliveryVerification?.dropOtp?.code || '').trim();
    const isAlreadyVerified = Boolean(order?.deliveryVerification?.dropOtp?.verified);

    if (!savedOtp) {
      return errorResponse(res, 400, 'Drop OTP not generated yet');
    }

    if (isAlreadyVerified) {
      const latestOrder = await Order.findById(order._id)
        .populate('restaurantId', 'name location address phone ownerPhone')
        .populate('userId', 'name phone')
        .lean();
      return successResponse(res, 200, 'OTP already verified', { order: latestOrder });
    }

    if (savedOtp !== enteredOtp) {
      return errorResponse(res, 400, 'Invalid OTP');
    }

    order.deliveryVerification = order.deliveryVerification || {};
    order.deliveryVerification.dropOtp = {
      ...(order.deliveryVerification.dropOtp || {}),
      verified: true,
      verifiedAt: new Date()
    };
    await order.save();

    const updatedOrder = await Order.findById(order._id)
      .populate('restaurantId', 'name location address phone ownerPhone')
      .populate('userId', 'name phone')
      .lean();

    console.log('✅ [DeliveryOTP] Drop OTP verified', {
      orderId: updatedOrder?.orderId || order.orderId || orderId,
      orderMongoId: updatedOrder?._id?.toString?.() || order._id?.toString?.(),
      deliveryId: deliveryId?.toString?.()
    });

    return successResponse(res, 200, 'OTP verified successfully', {
      order: updatedOrder
    });
  } catch (error) {
    logger.error(`Error verifying drop OTP: ${error.message}`);
    return errorResponse(res, 500, `Failed to verify OTP: ${error.message}`);
  }
});

/**
 * Confirm Delivery Complete
 * PATCH /api/delivery/orders/:orderId/complete-delivery
 */
export const completeDelivery = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery;
    const {
      orderId
    } = req.params;
    const {
      rating,
      review
    } = req.body; // Optional rating and review from delivery boy

    if (!delivery || !delivery._id) {
      return errorResponse(res, 401, 'Delivery partner authentication required');
    }
    if (!orderId) {
      return errorResponse(res, 400, 'Order ID is required');
    }

    // Find order - try both by _id and orderId (ObjectId-safe), and ensure it's assigned to this delivery partner
    const deliveryId = delivery._id;
    const orderLookup = buildOrderLookupQuery(orderId);
    let order = null;

    order = await Order.findOne({
      $and: [orderLookup, { deliveryPartnerId: deliveryId }]
    }).populate('restaurantId', 'name location address phone ownerPhone').populate('userId', 'name phone').lean();

    // If still not found, try with string comparison for deliveryPartnerId
    if (!order) {
      order = await Order.findOne({
        $and: [orderLookup, {
          deliveryPartnerId: deliveryId.toString()
        }]
      }).populate('restaurantId', 'name location address phone ownerPhone').populate('userId', 'name phone').lean();
    }
    if (!order) {
      return errorResponse(res, 404, 'Order not found or not assigned to you');
    }

    // Check if order is already delivered/completed (idempotent - allow if already completed)
    const isAlreadyDelivered = order.status === 'delivered' || order.deliveryState?.currentPhase === 'completed' || order.deliveryState?.status === 'delivered';
    if (isAlreadyDelivered) {
      try {
        await evaluateChallengesOnOrderCompleted(order);
        await evaluateChallengesOnDeliveryCompleted(order);
      } catch {
        // Challenge reconciliation is non-blocking for idempotent complete flow.
      }

      // Return success with existing order data (idempotent operation)
      // Still calculate earnings if not already calculated
      let earnings = null;
      try {
        // Check if earnings were already calculated
        const wallet = await DeliveryWallet.findOne({
          deliveryPartnerId: delivery._id
        });
        const orderIdForTransaction = order._id?.toString ? order._id.toString() : order._id;
        const existingTransaction = wallet?.transactions?.find(t => t.orderId && t.orderId.toString() === orderIdForTransaction && t.type === 'payment');
        if (existingTransaction) {
          earnings = {
            amount: existingTransaction.amount,
            transactionId: existingTransaction._id?.toString() || existingTransaction.id
          };
        } else {
          // Calculate earnings even if order is already delivered (for consistency)
          let deliveryDistance = 0;
          if (order.pricing?.distanceKm != null && Number(order.pricing.distanceKm) > 0) {
            deliveryDistance = Number(order.pricing.distanceKm);
          } else if (order.deliveryState?.routeToDelivery?.distance) {
            deliveryDistance = order.deliveryState.routeToDelivery.distance;
          } else if (order.assignmentInfo?.distance) {
            deliveryDistance = order.assignmentInfo.distance;
          }
          if (deliveryDistance > 0) {
            const tierName = order.pricing?.pricingMeta?.tierName || null;
            const commissionResult = await DeliveryBoyCommission.calculateCommission(deliveryDistance, tierName);
            earnings = {
              amount: commissionResult.commission,
              breakdown: commissionResult.breakdown
            };
          }
        }
      } catch (earningsError) {
        console.error('⚠️ Error calculating earnings for already delivered order:', earningsError.message);
      }
      return successResponse(res, 200, 'Order already delivered', {
        order: order,
        earnings: earnings,
        message: 'Order was already marked as delivered'
      });
    }

    // Check if order is in valid state for completion
    // Allow completion if order is out_for_delivery OR at_delivery phase
    const isValidState = order.status === 'out_for_delivery' || order.deliveryState?.currentPhase === 'at_delivery' || order.deliveryState?.currentPhase === 'en_route_to_delivery';
    if (!isValidState) {
      return errorResponse(res, 400, `Order cannot be completed. Current status: ${order.status}, Phase: ${order.deliveryState?.currentPhase || 'unknown'}`);
    }

    // Ensure we have order._id - from .lean() it's a plain object with _id
    const orderMongoId = order._id;
    if (!orderMongoId) {
      return errorResponse(res, 500, 'Order ID not found in order object');
    }

    // Prepare update object
    const updateData = {
      status: 'delivered',
      'tracking.delivered': {
        status: true,
        timestamp: new Date()
      },
      deliveredAt: new Date(),
      'deliveryState.status': 'delivered',
      'deliveryState.currentPhase': 'completed'
    };

    // Add review and rating if provided
    if (rating && rating >= 1 && rating <= 5) {
      updateData['review.rating'] = rating;
      updateData['review.submittedAt'] = new Date();
      if (order.userId) {
        updateData['review.reviewedBy'] = order.userId;
      }
    }
    if (review && review.trim()) {
      updateData['review.comment'] = review.trim();
      if (!updateData['review.submittedAt']) {
        updateData['review.submittedAt'] = new Date();
      }
      if (order.userId && !updateData['review.reviewedBy']) {
        updateData['review.reviewedBy'] = order.userId;
      }
    }

    // Update order to delivered
    const updatedOrder = await Order.findByIdAndUpdate(orderMongoId, {
      $set: updateData
    }, {
      new: true,
      runValidators: true
    }).populate('restaurantId', 'name location address phone ownerPhone').populate('userId', 'name phone').lean();
    if (!updatedOrder) {
      return errorResponse(res, 500, 'Failed to update order status');
    }

    try {
      await evaluateChallengesOnOrderCompleted(updatedOrder);
      await evaluateChallengesOnDeliveryCompleted(updatedOrder);
    } catch {
      // Challenge evaluation is non-blocking for delivery completion flow.
    }
    const orderIdForLog = updatedOrder.orderId || order.orderId || orderMongoId?.toString() || orderId;
    // Mark COD payment as collected (admin Payment Status → Collected)
    if (order.payment?.method === 'cash' || order.payment?.method === 'cod') {
      try {
        await Payment.updateOne({
          orderId: orderMongoId
        }, {
          $set: {
            status: 'completed',
            completedAt: new Date()
          }
        });
        await Order.updateOne({
          _id: orderMongoId
        }, {
          $set: {
            'payment.status': 'completed'
          }
        });
      } catch (paymentUpdateError) {
        console.warn('⚠️ Could not update COD payment status:', paymentUpdateError.message);
      }
    }

    try {
      const { calculateOrderSettlement } = await import('../../order/services/orderSettlementService.js');
      await calculateOrderSettlement(orderMongoId);
    } catch (settlementPreReleaseErr) {
      console.error('⚠️ Settlement recompute on delivered failed:', settlementPreReleaseErr.message);
    }

    // Release escrow and distribute funds
    let escrowReleased = false;
    try {
      const {
        releaseEscrow
      } = await import('../../order/services/escrowWalletService.js');
      await releaseEscrow(orderMongoId);
      escrowReleased = true;
    } catch (escrowError) {
      console.error(`Error releasing escrow for order ${orderIdForLog}:`, escrowError);
      // Continue with legacy wallet update as fallback
    }
    if (escrowReleased) {
      const {
        default: OrderSettlement
      } = await import('../../order/models/OrderSettlement.js');
      const settlement = await OrderSettlement.findOne({
        orderId: orderMongoId
      }).lean();
      // Ensure restaurant wallet is credited in idempotent escrow-release scenarios.
      try {
        const settlementRestaurantEarning = Number(settlement?.restaurantEarning?.netEarning) || 0;
        if (settlement?.restaurantId && settlementRestaurantEarning > 0) {
          const restaurantWallet = await RestaurantWallet.findOrCreateByRestaurantId(settlement.restaurantId);
          const orderIdForTransaction = orderMongoId?.toString ? orderMongoId.toString() : orderMongoId;
          const existingRestaurantTransaction = restaurantWallet.transactions?.find(
            t => t.orderId && t.orderId.toString() === orderIdForTransaction && t.type === 'payment'
          );
          if (!existingRestaurantTransaction) {
            restaurantWallet.addTransaction({
              amount: settlementRestaurantEarning,
              type: 'payment',
              status: 'Completed',
              description: `Settlement credit for order ${settlement.orderNumber || orderIdForLog}`,
              orderId: orderMongoId || order._id
            });
            await restaurantWallet.save();
          }
        }
      } catch (restaurantWalletEscrowError) {
        logger.error('❌ Error adding restaurant earning to wallet (escrow flow):', restaurantWalletEscrowError);
      }
      // Ensure delivery wallet is updated even when escrow flow handles payouts
      try {
        const earningsAmount = Number(settlement?.deliveryPartnerEarning?.totalEarning) || 0;
        if (earningsAmount > 0) {
          const wallet = await DeliveryWallet.findOrCreateByDeliveryId(delivery._id);
          const orderIdForTransaction = orderMongoId?.toString ? orderMongoId.toString() : orderMongoId;
          const existingTransaction = wallet.transactions?.find(
            t => t.orderId && t.orderId.toString() === orderIdForTransaction && t.type === 'payment'
          );
          if (!existingTransaction) {
            wallet.addTransaction({
              amount: earningsAmount,
              type: 'payment',
              status: 'Completed',
              description: `Delivery earnings for Order #${orderIdForLog}`,
              orderId: orderMongoId || order._id,
              paymentCollected: false
            });
            await wallet.save();
          }
        }

        // COD: add cash collected (order total) to cashInHand
        const codAmount = Number(order.pricing?.total) || 0;
        const paymentMethod = (order.payment?.method || '').toString().toLowerCase();
        const isCashOrder = paymentMethod === 'cash' || paymentMethod === 'cod';
        if (isCashOrder && codAmount > 0) {
          await DeliveryWallet.updateOne(
            { deliveryId: delivery._id },
            { $inc: { cashInHand: codAmount } }
          );
        }
      } catch (walletEscrowError) {
        logger.error('❌ Error adding earning to wallet (escrow flow):', walletEscrowError);
      }
      const orderIdForNotification = orderMongoId?.toString ? orderMongoId.toString() : orderMongoId;
      Promise.all([(async () => {
        try {
          const {
            notifyRestaurantOrderUpdate
          } = await import('../../order/services/restaurantNotificationService.js');
          await notifyRestaurantOrderUpdate(orderIdForNotification, 'delivered');
        } catch (notifError) {
          console.error('Error sending restaurant notification:', notifError);
        }
      })(), (async () => {
        try {
          const {
            notifyUserOrderUpdate
          } = await import('../../order/services/userNotificationService.js');
          if (notifyUserOrderUpdate) {
            await notifyUserOrderUpdate(orderIdForNotification, 'delivered');
          }
        } catch (notifError) {
          console.error('Error sending user notification:', notifError);
        }
      })(), (async () => {
        try {
          const { notifyDeliveryOrderLifecycle } = await import('../../order/services/deliveryNotificationService.js');
          await notifyDeliveryOrderLifecycle(delivery._id?.toString(), updatedOrder, 'delivered');
        } catch (notifError) {
          console.error('Error sending delivery notification:', notifError);
        }
      })()]).catch(error => {
        console.error('Error in notification promises:', error);
      });
      return successResponse(res, 200, 'Delivery completed successfully', {
        order: updatedOrder,
        settlement: {
          restaurantEligibleAt: settlement?.settlementWindows?.restaurantEligibleAt || null,
          deliveryPartnerEligibleAt: settlement?.settlementWindows?.deliveryPartnerEligibleAt || null
        },
        earnings: {
          amount: settlement?.deliveryPartnerEarning?.totalEarning || 0,
          currency: 'INR',
          distance: settlement?.deliveryPartnerEarning?.distance || 0,
          breakdown: settlement?.deliveryPartnerEarning || null
        },
        message: 'Order completed. Restaurant settlement is on a 3-day window and delivery payout is weekly.'
      });
    }

    // Calculate delivery earnings based on admin's commission rules
    // Get delivery distance (in km) from order
    let deliveryDistance = 0;

    // Priority 0: Snapshot at order time (restaurant ↔ customer), same as pricing/settlement slabs
    if (order.pricing?.distanceKm != null && Number(order.pricing.distanceKm) > 0) {
      deliveryDistance = Number(order.pricing.distanceKm);
    } else if (order.deliveryState?.routeToDelivery?.distance) {
      deliveryDistance = order.deliveryState.routeToDelivery.distance;
    } else if (order.assignmentInfo?.distance) {
      deliveryDistance = order.assignmentInfo.distance;
    } else if (order.restaurantId?.location?.coordinates && order.address?.location?.coordinates) {
      const [restaurantLng, restaurantLat] = order.restaurantId.location.coordinates;
      const [customerLng, customerLat] = order.address.location.coordinates;

      // Calculate distance using Haversine formula
      const R = 6371; // Earth radius in km
      const dLat = (customerLat - restaurantLat) * Math.PI / 180;
      const dLng = (customerLng - restaurantLng) * Math.PI / 180;
      const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(restaurantLat * Math.PI / 180) * Math.cos(customerLat * Math.PI / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      deliveryDistance = R * c;
    }
    // Calculate earnings using admin's commission rules
    let totalEarning = 0;
    let commissionBreakdown = null;
    try {
      const tierName = order.pricing?.pricingMeta?.tierName || null;
      let adminRetentionPercent = 0;
      if (tierName) {
        try {
          const Tier = (await import('../../admin/models/Tier.js')).default;
          const tierDoc = await Tier.findOne({ name: tierName }).select('deliveryPricing.adminRetentionPercent').lean();
          adminRetentionPercent = clampPercent(tierDoc?.deliveryPricing?.adminRetentionPercent ?? 0);
        } catch (tierLookupError) {
          console.error('Error resolving tier retention for delivery earning:', tierLookupError.message);
        }
      }
      const commissionResult = await DeliveryBoyCommission.calculateCommission(deliveryDistance, tierName);
      const split = calculateDeliverySplit(
        order?.pricing?.adminDeliveryCost ?? order?.pricing?.deliveryFee ?? 0,
        adminRetentionPercent
      );
      totalEarning = Number(split.deliveryPartnerShare || 0);
      commissionBreakdown = {
        ...(commissionResult.breakdown || {}),
        adminRetentionPercent: Number(split.adminRetentionPercent || 0),
        adminRetainedDelivery: Number(split.adminRetainedDelivery || 0),
        payoutSource: 'adminDeliveryCost_split'
      };
    } catch (commissionError) {
      console.error('⚠️ Error calculating commission using rules:', commissionError.message);
      totalEarning = 0;
      console.warn('⚠️ Commission calculation failed; keeping delivery earning as ₹0 to avoid incorrect payout.');
    }

    // Add earning to delivery boy's wallet
    let walletTransaction = null;
    try {
      // Find or create wallet for delivery boy
      let wallet = await DeliveryWallet.findOrCreateByDeliveryId(delivery._id);

      // Check if transaction already exists for this order
      const orderIdForTransaction = orderMongoId?.toString ? orderMongoId.toString() : orderMongoId;
      const existingTransaction = wallet.transactions?.find(t => t.orderId && t.orderId.toString() === orderIdForTransaction && t.type === 'payment');
      if (existingTransaction) {
        console.warn(`⚠️ Earning already added for order ${orderIdForLog}, skipping wallet update`);
      } else {
        // Add payment transaction (earning) with paymentCollected: false so cashInHand gets COD amount, not commission
        const isCOD = order.payment?.method === 'cash' || order.payment?.method === 'cod';
        walletTransaction = wallet.addTransaction({
          amount: totalEarning,
          type: 'payment',
          status: 'Completed',
          description: `Delivery earnings for Order #${orderIdForLog} (Distance: ${deliveryDistance.toFixed(2)} km)`,
          orderId: orderMongoId || order._id,
          paymentCollected: false
        });
        await wallet.save();

        // COD: add cash collected (order total) to cashInHand so Pocket balance shows it
        const codAmount = Number(order.pricing?.total) || 0;
        const paymentMethod = (order.payment?.method || '').toString().toLowerCase();
        const isCashOrder = paymentMethod === 'cash' || paymentMethod === 'cod';
        if (isCashOrder && codAmount > 0) {
          try {
            const updateResult = await DeliveryWallet.updateOne({
              deliveryId: delivery._id
            }, {
              $inc: {
                cashInHand: codAmount
              }
            });
            if (updateResult.modifiedCount > 0) {} else {
              console.warn(`⚠️ Wallet update for cashInHand had no effect (deliveryId: ${delivery._id})`);
            }
          } catch (codErr) {
            console.error(`❌ Failed to add COD to cashInHand:`, codErr.message);
          }
        }
        const cashCollectedThisOrder = isCOD ? codAmount : 0;
      }
    } catch (walletError) {
      logger.error('❌ Error adding earning to wallet:', walletError);
      console.error('❌ Error processing delivery wallet:', walletError);
      // Don't fail the delivery completion if wallet update fails
      // But log it for investigation
    }

    // Calculate restaurant commission and update restaurant wallet
    let restaurantWalletTransaction = null;
    let adminCommissionRecord = null;
    try {
      // Get order total amount (subtotal, excluding delivery fee and tax for commission calculation)
      const orderTotal = order.pricing?.subtotal || order.pricing?.total || 0;
      const orderIdForTransaction = orderMongoId?.toString ? orderMongoId.toString() : orderMongoId;

      // Find restaurant by restaurantId (can be string or ObjectId)
      let restaurant = null;
      if (mongoose.Types.ObjectId.isValid(order.restaurantId)) {
        restaurant = await Restaurant.findById(order.restaurantId);
      } else {
        restaurant = await Restaurant.findOne({
          restaurantId: order.restaurantId
        });
      }
      if (!restaurant) {
        console.warn(`⚠️ Restaurant not found for order ${orderIdForLog}, skipping commission calculation`);
      } else {
        // Calculate restaurant commission
        const commissionResult = await RestaurantCommission.calculateCommissionForOrder(restaurant._id, orderTotal);
        const commissionAmount = commissionResult.commission || 0;
        const restaurantEarning = orderTotal - commissionAmount;
        // Update restaurant wallet
        if (restaurant._id) {
          const restaurantWallet = await RestaurantWallet.findOrCreateByRestaurantId(restaurant._id);

          // Check if transaction already exists for this order
          const existingRestaurantTransaction = restaurantWallet.transactions?.find(t => t.orderId && t.orderId.toString() === orderIdForTransaction && t.type === 'payment');
          if (existingRestaurantTransaction) {
            console.warn(`⚠️ Restaurant earning already added for order ${orderIdForLog}, skipping wallet update`);
          } else {
            // Get settlement to find net Earning (restaurant payout) - Only credit from real settlement data
            const { default: OrderSettlement } = await import('../../order/models/OrderSettlement.js');
            const settlement = await OrderSettlement.findOne({ orderId: orderMongoId || order._id }).lean();
            const actualPayout = settlement?.restaurantEarning?.netEarning;

            if (Number.isFinite(actualPayout) && actualPayout > 0) {
              // Add payment transaction to restaurant wallet
              restaurantWalletTransaction = restaurantWallet.addTransaction({
                amount: actualPayout,
                type: 'payment',
                status: 'Completed',
                description: `Order #${orderIdForLog} - Amount: ₹${orderTotal.toFixed(2)}, Commission: ₹${commissionAmount.toFixed(2)}`,
                orderId: orderMongoId || order._id
              });
              await restaurantWallet.save();
            }
          }
        }

        // Track admin commission earned
        try {
          // Check if commission record already exists
          const existingCommission = await AdminCommission.findOne({
            orderId: orderMongoId || order._id
          });
          if (!existingCommission) {
            adminCommissionRecord = await AdminCommission.create({
              orderId: orderMongoId || order._id,
              orderAmount: orderTotal,
              commissionAmount: commissionAmount,
              commissionPercentage: commissionResult.value,
              restaurantId: restaurant._id,
              restaurantName: restaurant.name || order.restaurantName,
              restaurantEarning: restaurantEarning,
              status: 'completed',
              orderDate: order.createdAt || new Date()
            });
          } else {
            console.warn(`⚠️ Admin commission already recorded for order ${orderIdForLog}`);
          }
        } catch (adminCommissionError) {
          logger.error('❌ Error recording admin commission:', adminCommissionError);
          console.error('❌ Error recording admin commission:', adminCommissionError);
          // Don't fail the delivery completion if commission tracking fails
        }
      }
    } catch (restaurantWalletError) {
      logger.error('❌ Error processing restaurant wallet:', restaurantWalletError);
      console.error('❌ Error processing restaurant wallet:', restaurantWalletError);
      // Don't fail the delivery completion if restaurant wallet update fails
      // But log it for investigation
    }

    // Send response first, then handle notifications asynchronously
    // This prevents timeouts if notifications take too long
    const responseData = {
      order: updatedOrder,
      earnings: {
        amount: totalEarning,
        currency: 'INR',
        distance: deliveryDistance,
        breakdown: commissionBreakdown || {
          basePayout: 0,
          distance: deliveryDistance,
          commissionPerKm: 0,
          distanceCommission: 0
        }
      },
      wallet: walletTransaction ? {
        transactionId: walletTransaction._id,
        balance: walletTransaction.amount
      } : null,
      message: 'Delivery completed successfully'
    };

    // Send response immediately
    const response = successResponse(res, 200, 'Delivery completed successfully', responseData);

    // Handle notifications asynchronously (don't block response)
    const orderIdForNotification = orderMongoId?.toString ? orderMongoId.toString() : orderMongoId;
    Promise.all([
    // Notify restaurant about delivery completion
    (async () => {
      try {
        const {
          notifyRestaurantOrderUpdate
        } = await import('../../order/services/restaurantNotificationService.js');
        await notifyRestaurantOrderUpdate(orderIdForNotification, 'delivered');
      } catch (notifError) {
        console.error('Error sending restaurant notification:', notifError);
      }
    })(),
    // Notify user about delivery completion
    (async () => {
      try {
        const {
          notifyUserOrderUpdate
        } = await import('../../order/services/userNotificationService.js');
        if (notifyUserOrderUpdate) {
          await notifyUserOrderUpdate(orderIdForNotification, 'delivered');
        }
      } catch (notifError) {
        console.error('Error sending user notification:', notifError);
      }
      try {
        const { notifyDeliveryOrderLifecycle } = await import('../../order/services/deliveryNotificationService.js');
        await notifyDeliveryOrderLifecycle(delivery._id?.toString(), updatedOrder, 'delivered');
      } catch (notifError) {
        console.error('Error sending delivery notification:', notifError);
      }
    })()]).catch(error => {
      console.error('Error in notification promises:', error);
    });
    return response;
  } catch (error) {
    logger.error(`Error completing delivery: ${error.message}`);
    console.error('Error stack:', error.stack);
    console.error('Error details:', {
      message: error.message,
      name: error.name,
      orderId: req.params?.orderId,
      deliveryId: req.delivery?._id
    });
    return errorResponse(res, 500, `Failed to complete delivery: ${error.message}`);
  }
});

/**
 * Create QR link for COD collection (delivery app)
 * POST /api/delivery/orders/:orderId/collect/qr
 */
export const createCollectQr = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery;
    const { orderId } = req.params;
    const customerName = String(req.body?.name || '').trim();
    const customerPhone = String(req.body?.phone || '').trim();

    if (!delivery?._id) {
      return errorResponse(res, 401, 'Delivery partner authentication required');
    }
    if (!orderId) {
      return errorResponse(res, 400, 'Order ID is required');
    }

    const orderLookup = buildOrderLookupQuery(orderId);
    const deliveryId = delivery._id;
    let order = await Order.findOne({ $and: [orderLookup, { deliveryPartnerId: deliveryId }] }).lean();
    if (!order) {
      order = await Order.findOne({ $and: [orderLookup, { deliveryPartnerId: deliveryId.toString() }] }).lean();
    }
    if (!order) {
      return errorResponse(res, 404, 'Order not found or not assigned to you');
    }

    const amount = Number(order?.pricing?.total || 0);
    const displayOrderId = order.orderId || order._id?.toString();
    const payeeName = customerName || order?.customerName || order?.userId?.name || 'Customer';
    const payeePhone = customerPhone || order?.customerPhone || order?.userId?.phone || '';
    const amountPaise = Math.round(Math.max(amount, 0) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      return errorResponse(res, 400, 'Invalid amount for QR generation');
    }

    let shortUrl = null;
    try {
      const link = await createPaymentLink({
        amount: amountPaise,
        currency: 'INR',
        description: `COD collect for order ${displayOrderId}`,
        reference_id: displayOrderId,
        customer: { name: payeeName || undefined, contact: payeePhone || undefined },
        notify: { sms: false, email: false },
        notes: {
          source: 'delivery_app',
          flow: 'cod_collect',
          orderId: displayOrderId,
          orderMongoId: order._id?.toString?.() || ''
        }
      });
      shortUrl = link?.short_url || link?.payment_link || null;
      if (!shortUrl) {
        throw new Error('Razorpay did not return a short payment URL');
      }

      await Order.updateOne(
        { _id: order._id },
        {
          $set: {
            'payment.razorpayPaymentId': link?.id || null,
            'payment.transactionId': link?.reference_id || displayOrderId,
            'payment.method': 'upi',
            'payment.status': 'pending'
          }
        }
      );

      console.log('💳 [COD] Razorpay payment link generated', {
        orderId: displayOrderId,
        orderMongoId: order._id?.toString?.(),
        deliveryId: deliveryId?.toString?.(),
        amount,
        amountPaise,
        paymentLinkId: link?.id || null,
        shortUrl: link?.short_url || null
      });
    } catch (rzError) {
      logger.error(`COD QR payment link creation failed: ${rzError.message}`);
      return errorResponse(
        res,
        502,
        `Failed to generate Razorpay payment link: ${rzError?.error?.description || rzError.message}`
      );
    }

    console.log('💳 [COD] Collect QR generated', {
      orderId: displayOrderId,
      orderMongoId: order._id?.toString?.(),
      deliveryId: deliveryId?.toString?.(),
      amount,
      amountPaise,
      customerPhone: payeePhone || null
    });

    return successResponse(res, 200, 'QR generated successfully', { shortUrl });
  } catch (error) {
    logger.error(`Error generating collect QR: ${error.message}`);
    return errorResponse(res, 500, `Failed to generate QR: ${error.message}`);
  }
});

/**
 * Get payment status for a delivery order
 * GET /api/delivery/orders/:orderId/payment-status
 */
export const getPaymentStatus = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery;
    const { orderId } = req.params;

    if (!delivery?._id) {
      return errorResponse(res, 401, 'Delivery partner authentication required');
    }
    if (!orderId) {
      return errorResponse(res, 400, 'Order ID is required');
    }

    const orderLookup = buildOrderLookupQuery(orderId);
    const deliveryId = delivery._id;
    let order = await Order.findOne({ $and: [orderLookup, { deliveryPartnerId: deliveryId }] }).lean();
    if (!order) {
      order = await Order.findOne({ $and: [orderLookup, { deliveryPartnerId: deliveryId.toString() }] }).lean();
    }
    if (!order) {
      return errorResponse(res, 404, 'Order not found or not assigned to you');
    }

    let payment = await Payment.findOne({ orderId: order._id }).sort({ createdAt: -1 }).lean();
    let normalizedStatus = mapPaymentStatusForDeliveryClient(payment?.status || order?.payment?.status || 'pending');
    let normalizedMethod = String(payment?.method || order?.payment?.method || 'cash').toLowerCase();

    const paymentLinkId = String(order?.payment?.razorpayPaymentId || '').trim();
    if (paymentLinkId && paymentLinkId.startsWith('plink_')) {
      try {
        const link = await fetchPaymentLink(paymentLinkId);
        const linkStatus = String(link?.status || '').toLowerCase();
        normalizedMethod = 'upi';
        normalizedStatus = mapPaymentStatusForDeliveryClient(linkStatus);

        if (normalizedStatus === 'paid' || normalizedStatus === 'partially_paid') {
          await Order.updateOne(
            { _id: order._id },
            {
              $set: {
                'payment.method': 'upi',
                'payment.status': normalizedStatus === 'paid' ? 'completed' : 'processing'
              }
            }
          );
        }

        console.log('💳 [COD] Razorpay link status sync', {
          orderId: order.orderId || order._id?.toString?.(),
          orderMongoId: order._id?.toString?.(),
          paymentLinkId,
          linkStatus,
          normalizedStatus,
          amountPaid: Number(link?.amount_paid || 0) / 100,
          amountDue: Number(link?.amount_due || 0) / 100
        });
      } catch (syncErr) {
        logger.warn(`COD payment status sync failed for ${paymentLinkId}: ${syncErr.message}`);
      }
    }

    console.log('💳 [COD] Payment status check', {
      orderId: order.orderId || order._id?.toString?.(),
      orderMongoId: order._id?.toString?.(),
      paymentStatus: normalizedStatus,
      paymentMethod: normalizedMethod,
      paymentLinkId: paymentLinkId || null
    });

    return successResponse(res, 200, 'Payment status fetched', {
      payment: {
        status: normalizedStatus,
        method: normalizedMethod,
        amount: Number(payment?.amount ?? order?.pricing?.total ?? 0),
        paymentId: payment?.paymentId || null
      }
    });
  } catch (error) {
    logger.error(`Error fetching payment status: ${error.message}`);
    return errorResponse(res, 500, `Failed to fetch payment status: ${error.message}`);
  }
});

/**
 * Switch order payment mode to cash collection
 * POST /api/delivery/orders/:orderId/collect/cash
 */
export const switchToCash = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery;
    const { orderId } = req.params;

    if (!delivery?._id) {
      return errorResponse(res, 401, 'Delivery partner authentication required');
    }
    if (!orderId) {
      return errorResponse(res, 400, 'Order ID is required');
    }

    const orderLookup = buildOrderLookupQuery(orderId);
    const deliveryId = delivery._id;
    let order = await Order.findOne({ $and: [orderLookup, { deliveryPartnerId: deliveryId }] });
    if (!order) {
      order = await Order.findOne({ $and: [orderLookup, { deliveryPartnerId: deliveryId.toString() }] });
    }
    if (!order) {
      return errorResponse(res, 404, 'Order not found or not assigned to you');
    }

    order.payment = order.payment || {};
    order.payment.method = 'cash';
    order.payment.status = 'pending';
    await order.save();

    console.log('💳 [COD] Switched to cash collection', {
      orderId: order.orderId || order._id?.toString?.(),
      orderMongoId: order._id?.toString?.(),
      deliveryId: deliveryId?.toString?.()
    });

    return successResponse(res, 200, 'Switched to cash collection successfully', {
      payment: { method: 'cash', status: 'pending' }
    });
  } catch (error) {
    logger.error(`Error switching to cash: ${error.message}`);
    return errorResponse(res, 500, `Failed to switch to cash: ${error.message}`);
  }
});
