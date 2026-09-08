import Order from '../../order/models/Order.js';
import OrderSettlement from '../../order/models/OrderSettlement.js';
import Payment from '../../payment/models/Payment.js';
import Restaurant from '../models/Restaurant.js';
import { successResponse, errorResponse } from '../../../shared/utils/response.js';
import asyncHandler from '../../../shared/middleware/asyncHandler.js';
import { notifyRestaurantOrderUpdate } from '../../order/services/restaurantNotificationService.js';
import { notifyUserOrderUpdate } from '../../order/services/userNotificationService.js';
import { broadcastDeliveryRequest } from '../../order/services/deliveryAssignmentService.js';
import mongoose from 'mongoose';

const extractRestaurantCoordinates = (location) => {
  const coords = location?.coordinates;
  if (Array.isArray(coords) && coords.length >= 2) {
    const [lng, lat] = coords;
    if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
      return {
        restaurantLat: Number(lat),
        restaurantLng: Number(lng)
      };
    }
  }

  const lat = location?.latitude;
  const lng = location?.longitude;
  if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
    return {
      restaurantLat: Number(lat),
      restaurantLng: Number(lng)
    };
  }

  return null;
};

const resolveRestaurantCoordinatesForAssignment = async (order, restaurantId, populatedOrder = null) => {
  const restaurantLookupId = order?.restaurantId || restaurantId;
  let restaurantDoc = null;

  if (restaurantLookupId && mongoose.Types.ObjectId.isValid(restaurantLookupId)) {
    restaurantDoc = await Restaurant.findById(restaurantLookupId)
      .select('restaurantId location.coordinates location.latitude location.longitude')
      .lean();
  }

  if (!restaurantDoc && restaurantLookupId) {
    restaurantDoc = await Restaurant.findOne({
      $or: [{ _id: restaurantLookupId }, { restaurantId: restaurantLookupId }]
    })
      .select('restaurantId location.coordinates location.latitude location.longitude')
      .lean();
  }

  const dbCoords = extractRestaurantCoordinates(restaurantDoc?.location);
  if (dbCoords) return dbCoords;

  const populatedCoords = extractRestaurantCoordinates(populatedOrder?.restaurantId?.location);
  if (populatedCoords) return populatedCoords;

  return null;
};

/**
 * Get all orders for restaurant
 * GET /api/restaurant/orders
 */
export const getRestaurantOrders = asyncHandler(async (req, res) => {
  try {
    const restaurant = req.restaurant;
    const {
      status,
      page = 1,
      limit = 50
    } = req.query;

    // Get restaurant ID - normalize to string (Order.restaurantId is String type)
    const restaurantIdString = restaurant._id?.toString() || restaurant.restaurantId?.toString() || restaurant.id?.toString();
    if (!restaurantIdString) {
      console.error('❌ No restaurant ID found:', restaurant);
      return errorResponse(res, 500, 'Restaurant ID not found');
    }

    // Query orders by restaurantId (stored as String in Order model)
    // Try multiple restaurantId formats to handle different storage formats
    const restaurantIdVariations = [restaurantIdString];

    // Also add ObjectId string format if valid (both directions)
    if (mongoose.Types.ObjectId.isValid(restaurantIdString)) {
      const objectIdString = new mongoose.Types.ObjectId(restaurantIdString).toString();
      if (!restaurantIdVariations.includes(objectIdString)) {
        restaurantIdVariations.push(objectIdString);
      }

      // Also try the original ObjectId if restaurantIdString is already a string
      try {
        const objectId = new mongoose.Types.ObjectId(restaurantIdString);
        const objectIdStr = objectId.toString();
        if (!restaurantIdVariations.includes(objectIdStr)) {
          restaurantIdVariations.push(objectIdStr);
        }
      } catch (e) {
        // Ignore if not a valid ObjectId
      }
    }

    // Also try direct match without ObjectId conversion
    restaurantIdVariations.push(restaurantIdString);

    // Build query - search for orders with any matching restaurantId variation
    // Use $in for multiple variations and also try direct match as fallback
    const baseRestaurantFilter = {
      $or: [{
        restaurantId: {
          $in: restaurantIdVariations
        }
      },
      // Direct match fallback
      {
        restaurantId: restaurantIdString
      }]
    };

    // Do not show unpaid online orders to restaurant (Razorpay/UPI/Card before verification)
    const paymentVisibilityFilter = {
      $or: [{
        'payment.method': { $in: ['cash', 'wallet'] }
      }, {
        'payment.status': 'completed'
      }, {
        'payment.method': { $exists: false }
      }]
    };

    const query = {
      $and: [baseRestaurantFilter, paymentVisibilityFilter]
    };

    // If status filter is provided, add it to query
    if (status && status !== 'all') {
      query.$and.push({ status });
    }
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Strict field projection for order listing
    const projection = 'orderId userId items pricing payment status address createdAt deliveredAt cancelledAt cancelledBy cancellationReason eta preparationTime note sendCutlery review deliveryPartnerId assignmentInfo deliveryState tracking';

    const sortField = status === 'cancelled' ? { cancelledAt: -1, updatedAt: -1, createdAt: -1 } : { createdAt: -1 };

    const orders = await Order.find(query)
      .populate('userId', 'name email phone')
      .select(projection)
      .sort(sortField)
      .limit(parseInt(limit))
      .skip(skip)
      .lean();

    const total = await Order.countDocuments(query);

    // Resolve paymentMethod: order.payment.method or Payment collection (COD fallback)
    const orderIds = orders.map(o => o._id);
    const codOrderIds = new Set();
    try {
      const codPayments = await Payment.find({
        orderId: {
          $in: orderIds
        },
        method: 'cash'
      }).select('orderId').lean();
      codPayments.forEach(p => codOrderIds.add(p.orderId?.toString()));
    } catch (e) {/* ignore */ }
    const ordersWithPaymentMethod = orders.map(o => {
      let paymentMethod = o.payment?.method ?? 'razorpay';
      if (paymentMethod !== 'cash' && codOrderIds.has(o._id?.toString())) paymentMethod = 'cash';
      const snapshotName = o.customerName?.trim();
      const snapshotPhone = o.customerPhone?.trim();
      const patchedUser = o.userId && typeof o.userId === 'object' ? {
        ...o.userId,
        ...(snapshotName ? {
          name: snapshotName
        } : {}),
        ...(snapshotPhone ? {
          phone: snapshotPhone
        } : {})
      } : o.userId;
      return {
        ...o,
        paymentMethod,
        userId: patchedUser
      };
    });

    // Log detailed order info for debugging

    if (orders.length === 0 && total === 0) {
      // No orders for this restaurant (normal for new restaurants)
    }
    return successResponse(res, 200, 'Orders retrieved successfully', {
      orders: ordersWithPaymentMethod,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Error fetching restaurant orders:', error);
    return errorResponse(res, 500, 'Failed to fetch orders');
  }
});

/**
 * Get order by ID
 * GET /api/restaurant/orders/:id
 */
export const getRestaurantOrderById = asyncHandler(async (req, res) => {
  try {
    const restaurant = req.restaurant;
    const {
      id
    } = req.params;
    const restaurantId = restaurant._id?.toString() || restaurant.restaurantId || restaurant.id;

    // Try to find order by MongoDB _id or orderId (custom order ID)
    let order = null;

    // First try MongoDB _id if it's a valid ObjectId
    if (mongoose.Types.ObjectId.isValid(id) && id.length === 24) {
      order = await Order.findOne({
        _id: id,
        restaurantId
      }).populate('userId', 'name email phone').lean();
    }

    // If not found, try by orderId (custom order ID like "ORD-123456-789")
    if (!order) {
      order = await Order.findOne({
        orderId: id,
        restaurantId
      }).populate('userId', 'name email phone').lean();
    }
    if (!order) {
      return errorResponse(res, 404, 'Order not found');
    }
    const snapshotName = order?.customerName?.trim();
    const snapshotPhone = order?.customerPhone?.trim();
    const settlement = await OrderSettlement.findOne({
      orderId: order._id
    }).lean();

    const patchedOrder = {
      ...order,
      userId: order?.userId && typeof order.userId === 'object' ? {
        ...order.userId,
        ...(snapshotName ? {
          name: snapshotName
        } : {}),
        ...(snapshotPhone ? {
          phone: snapshotPhone
        } : {})
      } : order?.userId
    };
    return successResponse(res, 200, 'Order retrieved successfully', {
      order: patchedOrder,
      settlement: settlement || null
    });
  } catch (error) {
    console.error('Error fetching order:', error);
    return errorResponse(res, 500, 'Failed to fetch order');
  }
});

/**
 * Accept order
 * PATCH /api/restaurant/orders/:id/accept
 */
export const acceptOrder = asyncHandler(async (req, res) => {
  try {
    const restaurant = req.restaurant;
    const {
      id
    } = req.params;
    const {
      preparationTime
    } = req.body;
    const restaurantId = restaurant._id?.toString() || restaurant.restaurantId || restaurant.id;

    // Try to find order by MongoDB _id or orderId (custom order ID)
    let order = null;

    // First try MongoDB _id if it's a valid ObjectId
    if (mongoose.Types.ObjectId.isValid(id) && id.length === 24) {
      order = await Order.findOne({
        _id: id,
        restaurantId
      });
    }

    // If not found, try by orderId (custom order ID like "ORD-123456-789")
    if (!order) {
      order = await Order.findOne({
        orderId: id,
        restaurantId
      });
    }
    if (!order) {
      return errorResponse(res, 404, 'Order not found');
    }

    // Allow accepting orders with status 'pending' or 'confirmed'
    // 'confirmed' status means payment is verified, restaurant can still accept
    if (!['pending', 'confirmed'].includes(order.status)) {
      return errorResponse(res, 400, `Order cannot be accepted. Current status: ${order.status}`);
    }

    // When restaurant accepts order, it means they're starting to prepare it
    // So set status to 'preparing' and mark as confirmed if it was pending
    if (order.status === 'pending') {
      order.tracking.confirmed = {
        status: true,
        timestamp: new Date()
      };
    }

    // Set status to 'confirmed' (Accepted) when restaurant accepts
    order.status = 'confirmed';
    order.tracking.confirmed = {
      status: true,
      timestamp: new Date()
    };
    if (!order.tracking.preparing?.status) {
      order.tracking.preparing = {
        status: true,
        timestamp: new Date()
      };
    }

    // Handle preparation time update from restaurant
    if (preparationTime) {
      const restaurantPrepTime = parseInt(preparationTime, 10);
      const initialPrepTime = order.preparationTime || 0;

      // Calculate additional time restaurant is adding
      const additionalTime = Math.max(0, restaurantPrepTime - initialPrepTime);

      // Update ETA with additional time (add to both min and max)
      if (order.eta) {
        const currentMin = order.eta.min || 0;
        const currentMax = order.eta.max || 0;
        order.eta.min = currentMin + additionalTime;
        order.eta.max = currentMax + additionalTime;
        order.eta.additionalTime = (order.eta.additionalTime || 0) + additionalTime;
        order.eta.lastUpdated = new Date();

        // Update estimated delivery time to average of new min and max
        order.estimatedDeliveryTime = Math.ceil((order.eta.min + order.eta.max) / 2);
      } else {
        // If ETA doesn't exist, create it
        order.eta = {
          min: (order.estimatedDeliveryTime || 30) + additionalTime,
          max: (order.estimatedDeliveryTime || 30) + additionalTime,
          additionalTime: additionalTime,
          lastUpdated: new Date()
        };
        order.estimatedDeliveryTime = Math.ceil((order.eta.min + order.eta.max) / 2);
      }
    }
    await order.save();

    // Trigger ETA recalculation for restaurant accepted event
    try {
      const etaEventService = (await import('../../order/services/etaEventService.js')).default;
      await etaEventService.handleRestaurantAccepted(order._id.toString(), new Date());
    } catch (etaError) {
      console.error('Error updating ETA after restaurant accept:', etaError);
      // Continue even if ETA update fails
    }

    // Notify about status update
    try {
      await notifyRestaurantOrderUpdate(order._id.toString(), 'confirmed');
      await notifyUserOrderUpdate(order._id.toString(), 'confirmed');
    } catch (notifError) {
      console.error('Error sending notification:', notifError);
    }

    // Broadcast delivery request on ACCEPT stage only once per order.
    try {
      const freshOrder = await Order.findById(order._id).select('status deliveryPartnerId assignmentInfo orderId restaurantId').lean();
      const alreadyBroadcasted = Boolean(freshOrder?.assignmentInfo?.broadcastNotifiedAt);

      if (!freshOrder?.deliveryPartnerId && !alreadyBroadcasted && freshOrder?.status === 'confirmed') {
        const coords = await resolveRestaurantCoordinatesForAssignment(freshOrder, restaurantId);

        if (coords?.restaurantLat && coords?.restaurantLng) {
          const result = await broadcastDeliveryRequest(
            freshOrder._id.toString(),
            coords.restaurantLat,
            coords.restaurantLng,
            { trigger: 'accept' }
          );

          const notifiedCount = Number(result?.notifiedCount || 0);
          const candidateCount = Array.isArray(result?.deliveryPartnerIds) ? result.deliveryPartnerIds.length : 0;
          if (notifiedCount === 0 || candidateCount === 0) {
            console.warn('⚠️ [DeliveryAssign] Empty recipients on accept-stage broadcast', {
              orderId: freshOrder.orderId || null,
              orderMongoId: freshOrder._id?.toString?.() || null,
              restaurantId: restaurantId?.toString?.() || String(restaurantId || ''),
              trigger: 'accept',
              status: freshOrder.status,
              notifiedCount,
              candidatesCount: candidateCount
            });
          } else {
            console.log('📊 [DeliveryAssign] Accept broadcast recipients', {
              orderId: freshOrder.orderId || null,
              orderMongoId: freshOrder._id?.toString?.() || null,
              restaurantId: restaurantId?.toString?.() || String(restaurantId || ''),
              trigger: 'accept',
              status: freshOrder.status,
              notifiedCount,
              candidatesCount: candidateCount
            });
          }
        } else {
          console.error('❌ [DeliveryAssign] Restaurant location missing on accept for order', freshOrder.orderId || freshOrder._id.toString());
        }
      }
    } catch (assignmentError) {
      // Keep accept flow successful even if broadcast fails.
      console.error('❌ Error broadcasting delivery request on accept:', assignmentError);
    }

    return successResponse(res, 200, 'Order accepted successfully', {
      order
    });
  } catch (error) {
    console.error('Error accepting order:', error);
    return errorResponse(res, 500, 'Failed to accept order');
  }
});

/**
 * Reject order
 * PATCH /api/restaurant/orders/:id/reject
 */
export const rejectOrder = asyncHandler(async (req, res) => {
  try {
    const restaurant = req.restaurant;
    const {
      id
    } = req.params;
    const {
      reason
    } = req.body;
    const restaurantId = restaurant._id?.toString() || restaurant.restaurantId || restaurant.id;

    // Log for debugging

    // Prepare restaurantId variations for query (handle both _id and restaurantId formats)
    const restaurantIdVariations = [restaurantId];
    if (mongoose.Types.ObjectId.isValid(restaurantId) && restaurantId.length === 24) {
      const objectIdString = new mongoose.Types.ObjectId(restaurantId).toString();
      if (!restaurantIdVariations.includes(objectIdString)) {
        restaurantIdVariations.push(objectIdString);
      }
    }
    // Also add restaurant._id if different
    if (restaurant._id) {
      const restaurantMongoId = restaurant._id.toString();
      if (!restaurantIdVariations.includes(restaurantMongoId)) {
        restaurantIdVariations.push(restaurantMongoId);
      }
    }
    // Also add restaurant.restaurantId if different
    if (restaurant.restaurantId && !restaurantIdVariations.includes(restaurant.restaurantId)) {
      restaurantIdVariations.push(restaurant.restaurantId);
    }

    // Try to find order by MongoDB _id or orderId (custom order ID)
    let order = null;

    // First try MongoDB _id if it's a valid ObjectId
    if (mongoose.Types.ObjectId.isValid(id) && id.length === 24) {
      order = await Order.findOne({
        _id: id,
        restaurantId: {
          $in: restaurantIdVariations
        }
      });
    }

    // If not found, try by orderId (custom order ID like "ORD-123456-789")
    if (!order) {
      order = await Order.findOne({
        orderId: id,
        restaurantId: {
          $in: restaurantIdVariations
        }
      });
    }
    if (!order) {
      console.error('❌ Order not found for rejection:', {
        orderIdParam: id,
        restaurantId: restaurantId,
        restaurantIdVariations,
        restaurant_id: restaurant._id?.toString(),
        restaurant_restaurantId: restaurant.restaurantId
      });
      return errorResponse(res, 404, 'Order not found');
    }
    // Allow rejecting/cancelling orders with status 'pending', 'confirmed', or 'preparing'
    if (!['pending', 'confirmed', 'preparing'].includes(order.status)) {
      return errorResponse(res, 400, `Order cannot be cancelled. Current status: ${order.status}`);
    }
    order.status = 'cancelled';
    order.cancellationReason = reason || 'Cancelled by restaurant';
    order.cancelledBy = 'restaurant';
    order.cancelledAt = new Date();
    await order.save();

    try {
      const { clearAssignmentTimer } = await import('../../order/services/deliveryAssignmentService.js');
      clearAssignmentTimer(order._id.toString());
    } catch (timerError) {
      console.error('Error clearing assignment timer after restaurant cancel:', timerError);
    }

    // Trigger payment-source specific auto-refund for restaurant rejection.
    try {
      const {
        initiateRazorpayRefundForOrder,
        processWalletRefund
      } = await import('../../order/services/cancellationRefundService.js');
      const paymentMethod = String(order?.payment?.method || '').toLowerCase().trim();
      if (paymentMethod === 'wallet') {
        await processWalletRefund(order._id, null);
      } else if (['razorpay', 'upi', 'card'].includes(paymentMethod)) {
        await initiateRazorpayRefundForOrder({
          orderId: order._id,
          trigger: 'restaurant',
          reason: reason || 'Rejected by restaurant'
        });
      }
    } catch (refundError) {
      console.error(`❌ Error calculating cancellation refund for order ${order.orderId}:`, refundError);
      // Don't fail order cancellation if refund calculation fails
      // But log it for investigation
    }

    // Notify about status update
    try {
      await notifyRestaurantOrderUpdate(order._id.toString(), 'cancelled');
      await notifyUserOrderUpdate(order._id.toString(), 'cancelled');
      const assignedDeliveryId = order.deliveryPartnerId?._id?.toString?.() || order.deliveryPartnerId?.toString?.() || order.deliveryPartnerId;
      const { notifyDeliveryPartnerOrderCancelled } = await import('../../order/services/deliveryNotificationService.js');
      await notifyDeliveryPartnerOrderCancelled(assignedDeliveryId, order);
    } catch (notifError) {
      console.error('Error sending notification:', notifError);
    }
    return successResponse(res, 200, 'Order rejected successfully', {
      order
    });
  } catch (error) {
    console.error('Error rejecting order:', error);
    return errorResponse(res, 500, 'Failed to reject order');
  }
});

/**
 * Update order status to preparing
 * PATCH /api/restaurant/orders/:id/preparing
 */
export const markOrderPreparing = asyncHandler(async (req, res) => {
  try {
    const restaurant = req.restaurant;
    const {
      id
    } = req.params;
    const restaurantId = restaurant._id?.toString() || restaurant.restaurantId || restaurant.id;

    // Try to find order by MongoDB _id or orderId (custom order ID)
    let order = null;

    // First try MongoDB _id if it's a valid ObjectId
    if (mongoose.Types.ObjectId.isValid(id) && id.length === 24) {
      order = await Order.findOne({
        _id: id,
        restaurantId
      });
    }

    // If not found, try by orderId (custom order ID like "ORD-123456-789")
    if (!order) {
      order = await Order.findOne({
        orderId: id,
        restaurantId
      });
    }
    if (!order) {
      return errorResponse(res, 404, 'Order not found');
    }

    // Allow marking as preparing if status is 'confirmed', 'pending', or already 'preparing' (for retry scenarios)
    // If already preparing, we allow it to retry delivery assignment if no delivery partner is assigned
    const allowedStatuses = ['confirmed', 'pending', 'preparing'];
    if (!allowedStatuses.includes(order.status)) {
      return errorResponse(res, 400, `Order cannot be marked as preparing. Current status: ${order.status}`);
    }

    // Only update status if it's not already preparing
    // If already preparing, we're just retrying delivery assignment
    const wasAlreadyPreparing = order.status === 'preparing';
    if (!wasAlreadyPreparing) {
      order.status = 'preparing';
      order.tracking.preparing = {
        status: true,
        timestamp: new Date()
      };
      await order.save();
    }

    // Notify about status update only if status actually changed
    if (!wasAlreadyPreparing) {
      try {
        await notifyRestaurantOrderUpdate(order._id.toString(), 'preparing');
        await notifyUserOrderUpdate(order._id.toString(), 'preparing');
      } catch (notifError) {
        console.error('Error sending notification:', notifError);
      }
    }

    // Assign order to nearest delivery boy and notify them (if not already assigned)
    // This is critical - even if order is already preparing, we need to assign delivery partner
    // Reload order first to get the latest state (in case it was updated elsewhere)
    let freshOrder = await Order.findById(order._id);
    if (!freshOrder) {
      console.error(`❌ Order ${order.orderId} not found after save`);
      return errorResponse(res, 404, 'Order not found after update');
    }

    // CRITICAL: Don't assign delivery partner if order is cancelled
    if (freshOrder.status === 'cancelled') {
      return successResponse(res, 200, 'Order is cancelled. Cannot assign delivery partner.', {
        order: freshOrder
      });
    }

    // Check if delivery partner is already assigned (after reload)
    if (!freshOrder.deliveryPartnerId) {
      try {
        // Get restaurant location
        let restaurantDoc = null;
        if (mongoose.Types.ObjectId.isValid(restaurantId)) {
          restaurantDoc = await Restaurant.findById(restaurantId).lean();
        }
        if (!restaurantDoc) {
          restaurantDoc = await Restaurant.findOne({
            $or: [{
              restaurantId: restaurantId
            }, {
              _id: restaurantId
            }]
          }).lean();
        }
        if (!restaurantDoc) {
          console.error(`❌ Restaurant not found for restaurantId: ${restaurantId}`);
          return errorResponse(res, 500, 'Restaurant location not found. Cannot assign delivery partner.');
        }
        if (!restaurantDoc.location || !restaurantDoc.location.coordinates || restaurantDoc.location.coordinates.length < 2 || restaurantDoc.location.coordinates[0] === 0 && restaurantDoc.location.coordinates[1] === 0) {
          console.error(`❌ Restaurant location not found or invalid for restaurant ${restaurantId}`);
          return errorResponse(res, 500, 'Restaurant location is invalid. Please update restaurant location.');
        }
        const [restaurantLng, restaurantLat] = restaurantDoc.location.coordinates;
        // Check if order already has delivery partner assigned
        const orderCheck = await Order.findById(freshOrder._id).select('deliveryPartnerId');

        // If order already has delivery partner, just return
        if (orderCheck && orderCheck.deliveryPartnerId) {
          const updatedOrder = await Order.findById(freshOrder._id);
          return successResponse(res, 200, 'Order marked as preparing', {
            order: updatedOrder
          });
        }

        // NOTE: Do not notify delivery partners on preparing. Assignment happens on "ready".

        const finalOrder = await Order.findById(freshOrder._id);
        return successResponse(res, 200, 'Order marked as preparing', {
          order: finalOrder
        });
      } catch (assignmentError) {
        console.error('❌ Error assigning order to delivery boy:', assignmentError);
        console.error('❌ Error stack:', assignmentError.stack);
        // Return error so restaurant knows assignment failed
        const finalOrder = await Order.findById(freshOrder._id);
        return errorResponse(res, 500, `Order marked as preparing, but delivery assignment failed: ${assignmentError.message}`, {
          order: finalOrder
        });
      }
    } else {
      // Reload full order for response
      const finalOrder = await Order.findById(freshOrder._id);
      return successResponse(res, 200, 'Order marked as preparing', {
        order: finalOrder
      });
    }
  } catch (error) {
    console.error('Error updating order status:', error);
    return errorResponse(res, 500, 'Failed to update order status');
  }
});

/**
 * Update order status to ready
 * PATCH /api/restaurant/orders/:id/ready
 */
export const markOrderReady = asyncHandler(async (req, res) => {
  try {
    const restaurant = req.restaurant;
    const {
      id
    } = req.params;
    const restaurantId = restaurant._id?.toString() || restaurant.restaurantId || restaurant.id;

    // Try to find order by MongoDB _id or orderId (custom order ID)
    let order = null;

    // First try MongoDB _id if it's a valid ObjectId
    if (mongoose.Types.ObjectId.isValid(id) && id.length === 24) {
      order = await Order.findOne({
        _id: id,
        restaurantId
      });
    }

    // If not found, try by orderId (custom order ID like "ORD-123456-789")
    if (!order) {
      order = await Order.findOne({
        orderId: id,
        restaurantId
      });
    }
    if (!order) {
      return errorResponse(res, 404, 'Order not found');
    }
    if (order.status !== 'preparing') {
      return errorResponse(res, 400, `Order cannot be marked as ready. Current status: ${order.status}`);
    }

    // Update order status and tracking
    const now = new Date();
    order.status = 'ready';
    if (!order.tracking) {
      order.tracking = {};
    }
    order.tracking.ready = {
      status: true,
      timestamp: now
    };
    await order.save();

    // Populate order for notifications
    const populatedOrder = await Order.findById(order._id).populate('restaurantId', 'name location address phone').populate('userId', 'name phone').populate('deliveryPartnerId', 'name phone').lean();
    try {
      await notifyRestaurantOrderUpdate(order._id.toString(), 'ready');
      await notifyUserOrderUpdate(order._id.toString(), 'ready');
    } catch (notifError) {
      console.error('Error sending restaurant notification:', notifError);
    }

    const latestOrderForAssignment = await Order.findById(order._id).select('deliveryPartnerId assignmentInfo orderId status restaurantId').lean();
    const alreadyBroadcasted = Boolean(latestOrderForAssignment?.assignmentInfo?.broadcastNotifiedAt);
    const priorBroadcastIds = Array.isArray(latestOrderForAssignment?.assignmentInfo?.broadcastDeliveryPartnerIds)
      ? latestOrderForAssignment.assignmentInfo.broadcastDeliveryPartnerIds
      : [];
    const hasPriorRecipients = priorBroadcastIds.length > 0;

    // READY-stage broadcast acts as fallback only when no prior ACCEPT-stage broadcast happened.
    if (!latestOrderForAssignment?.deliveryPartnerId) {
      // Skip READY fallback only when ACCEPT-stage broadcast already reached at least one rider.
      // If ACCEPT-stage broadcast had zero recipients, retry on READY.
      if (alreadyBroadcasted && hasPriorRecipients) {
        console.log('ℹ️ [DeliveryAssign] skipped_already_broadcasted', {
          orderId: latestOrderForAssignment?.orderId || order.orderId || null,
          orderMongoId: latestOrderForAssignment?._id?.toString?.() || order._id?.toString?.() || null,
          trigger: 'ready',
          status: latestOrderForAssignment?.status || order.status,
          priorRecipients: priorBroadcastIds.length
        });
      } else {
        if (alreadyBroadcasted && !hasPriorRecipients) {
          console.log('ℹ️ [DeliveryAssign] ready_fallback_retry_due_to_empty_accept_recipients', {
            orderId: latestOrderForAssignment?.orderId || order.orderId || null,
            orderMongoId: latestOrderForAssignment?._id?.toString?.() || order._id?.toString?.() || null,
            trigger: 'ready',
            status: latestOrderForAssignment?.status || order.status
          });
        }
        try {
          const coords = await resolveRestaurantCoordinatesForAssignment(latestOrderForAssignment || order, restaurantId, populatedOrder);
          if (coords?.restaurantLat && coords?.restaurantLng) {
            console.log('📣 [DeliveryAssign] Broadcast on ready for order', order.orderId || order._id.toString());
            const result = await broadcastDeliveryRequest(order._id.toString(), coords.restaurantLat, coords.restaurantLng, { trigger: 'ready' });
            console.log('📊 [DeliveryAssign] Ready broadcast recipients', {
              orderId: order.orderId || null,
              orderMongoId: order._id?.toString?.() || null,
              notifiedCount: Number(result?.notifiedCount || 0),
              candidatesCount: Array.isArray(result?.deliveryPartnerIds) ? result.deliveryPartnerIds.length : 0
            });
          } else {
            console.error('❌ [DeliveryAssign] Restaurant location missing on ready for order', order.orderId || order._id.toString());
          }
        } catch (assignmentError) {
          console.error('❌ Error broadcasting delivery request on ready:', assignmentError);
        }
      }
    }

    // Notify delivery boy that order is ready for pickup
    if (populatedOrder.deliveryPartnerId) {
      try {
        const {
          notifyDeliveryBoyOrderReady
        } = await import('../../order/services/deliveryNotificationService.js');
        const deliveryPartnerId = populatedOrder.deliveryPartnerId._id || populatedOrder.deliveryPartnerId;
        await notifyDeliveryBoyOrderReady(populatedOrder, deliveryPartnerId);
      } catch (deliveryNotifError) {
        console.error('Error sending delivery boy notification:', deliveryNotifError);
      }
    }
    return successResponse(res, 200, 'Order marked as ready', {
      order: populatedOrder || order
    });
  } catch (error) {
    console.error('Error updating order status:', error);
    return errorResponse(res, 500, 'Failed to update order status');
  }
});

/**
 * Resend delivery notification for unassigned order
 * POST /api/restaurant/orders/:id/resend-delivery-notification
 */
export const resendDeliveryNotification = asyncHandler(async (req, res) => {
  return errorResponse(res, 400, 'Resend delivery notification is disabled.');
});
