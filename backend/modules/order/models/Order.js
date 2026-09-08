import mongoose from 'mongoose';

const orderItemSchema = new mongoose.Schema({
  itemId: {
    type: String,
    required: true
  },
  name: {
    type: String,
    required: true
  },
  price: {
    type: Number,
    required: true
  },
  quantity: {
    type: Number,
    required: true,
    min: 1
  },
  image: {
    type: String
  },
  description: {
    type: String
  },
  isVeg: {
    type: Boolean,
    default: true
  },
  isRecommended: {
    type: Boolean,
    default: false
  }
}, { _id: true });

const orderSchema = new mongoose.Schema({
  orderId: {
    type: String,
    required: true,
    unique: true
    // Note: unique: true automatically creates an index, so index: true is redundant
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  customerName: {
    type: String,
    trim: true,
    default: ''
  },
  customerPhone: {
    type: String,
    trim: true,
    default: ''
  },
  restaurantId: {
    type: String,
    required: true
  },
  restaurantName: {
    type: String,
    required: true
  },
  items: {
    type: [orderItemSchema],
    required: true,
    validate: {
      validator: function (items) {
        return items && items.length > 0;
      },
      message: 'Order must have at least one item'
    }
  },
  address: {
    label: {
      type: String,
      enum: ['Home', 'Office', 'Other']
    },
    street: String,
    additionalDetails: String,
    deliveryInstructions: {
      type: String,
      trim: true,
      default: ''
    },
    city: String,
    state: String,
    zipCode: String,
    formattedAddress: String, // Complete formatted address from live location
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point'
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        default: [0, 0]
      }
    }
  },
  pricing: {
    subtotal: {
      type: Number,
      required: true,
      min: 0
    },
    deliveryFee: {
      type: Number,
      default: 0,
      min: 0
    },
    platformFee: {
      type: Number,
      default: 0,
      min: 0
    },
    adminDeliveryCost: {
      type: Number,
      default: 0,
      min: 0
    },
    adminDeliveryGst: {
      type: Number,
      default: 0,
      min: 0
    },
    restaurantPayableToAdmin: {
      type: Number,
      default: 0,
      min: 0
    },
    gstCollected: {
      type: Number,
      default: 0,
      min: 0
    },
    distanceKm: {
      type: Number,
      default: 0,
      min: 0
    },
    pricingMeta: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    tax: {
      type: Number,
      default: 0,
      min: 0
    },
    discount: {
      type: Number,
      default: 0,
      min: 0
    },
    couponSource: {
      type: String,
      enum: ['admin', 'restaurant', null],
      default: null
    },
    total: {
      type: Number,
      required: true,
      min: 0
    },
    internalRecommendedFee: {
      type: Number,
      default: 0,
      min: 0,
      comment: 'Internal fee for recommended items (not visible to user)'
    },
    couponCode: {
      type: String
    }
  },
  payment: {
    method: {
      type: String,
      enum: ['razorpay', 'cash', 'wallet', 'upi', 'card'],
      required: true
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed', 'refunded'],
      default: 'pending'
    },
    // Used to avoid double-notifying restaurant in webhook vs fallback confirmation flows
    restaurantNotifiedAt: {
      type: Date,
      default: null
    },
    razorpayOrderId: {
      type: String
    },
    razorpayPaymentId: {
      type: String
    },
    razorpaySignature: {
      type: String
    },
    transactionId: {
      type: String
    }
  },
  status: {
    type: String,
    enum: ['payment_pending', 'pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled', 'failed', 'refunded'],
    default: 'pending',
    index: true
  },
  tracking: {
    confirmed: {
      status: { type: Boolean, default: false },
      timestamp: { type: Date }
    },
    preparing: {
      status: { type: Boolean, default: false },
      timestamp: { type: Date }
    },
    ready: {
      status: { type: Boolean, default: false },
      timestamp: { type: Date }
    },
    outForDelivery: {
      status: { type: Boolean, default: false },
      timestamp: { type: Date }
    },
    delivered: {
      status: { type: Boolean, default: false },
      timestamp: { type: Date }
    }
  },
  deliveryFleet: {
    type: String,
    enum: ['standard', 'fast', 'pure_veg'],
    default: 'standard'
  },
  note: {
    type: String
  },
  sendCutlery: {
    type: Boolean,
    default: true
  },
  deliveryPartnerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Delivery'
  },
  telephony: {
    virtualNumber: {
      type: String,
      trim: true,
      default: null,
    },
    virtualNumberAssignedAt: {
      type: Date,
      default: null,
    },
    virtualNumberSource: {
      type: String,
      enum: ['deterministic_env', 'manual'],
      default: 'deterministic_env',
    },
    lastBridgeCallAt: {
      type: Date,
      default: null,
    },
    lastBridgeCallSid: {
      type: String,
      trim: true,
      default: null,
    },
  },
  estimatedDeliveryTime: {
    type: Number, // in minutes
    default: 30
  },
  // Enhanced ETA tracking
  eta: {
    min: {
      type: Number, // minimum ETA in minutes
      default: 25
    },
    max: {
      type: Number, // maximum ETA in minutes
      default: 30
    },
    lastUpdated: {
      type: Date,
      default: Date.now
    },
    additionalTime: {
      type: Number, // Additional time added by restaurant (in minutes)
      default: 0
    }
  },
  // Preparation time from menu items
  preparationTime: {
    type: Number, // Maximum preparation time from order items (in minutes)
    default: 0
  },
  deliveredAt: {
    type: Date
  },
  billImageUrl: {
    type: String,
    default: null
  },
  cancelledAt: {
    type: Date
  },
  failedAt: {
    type: Date
  },
  refundedAt: {
    type: Date
  },
  cancellationReason: {
    type: String
  },
  cancelledBy: {
    type: String,
    enum: ['user', 'restaurant', 'admin', 'system'],
    default: null
  },
  // Customer Review and Rating
  review: {
    rating: {
      type: Number,
      min: 1,
      max: 5,
      sparse: true
    },
    comment: {
      type: String,
      trim: true,
      maxlength: 1000
    },
    submittedAt: {
      type: Date
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      sparse: true
    }
  },
  assignmentInfo: {
    restaurantId: String,
    distance: Number, // Distance in km
    assignedBy: {
      type: String,
      enum: ['zone_match', 'nearest_distance', 'manual', 'nearest_available', 'delivery_accept', 'manual_resend']
    },
    zoneId: String,
    zoneName: String,
    deliveryPartnerId: String,
    assignedAt: Date,
    // Notification tracking for priority assignment
    priorityNotifiedAt: Date,
    priorityDeliveryPartnerIds: [String],
    expandedNotifiedAt: Date,
    expandedDeliveryPartnerIds: [String],
    // Broadcast assignment tracking (notify all nearby riders at once)
    broadcastNotifiedAt: Date,
    broadcastDeliveryPartnerIds: [String],
    broadcastRejectedDeliveryPartnerIds: [String],
    // When no rider accepts within timeout / all rejected
    noPartnerNotifiedAt: Date,
    noPartnerReason: String,
    notificationPhase: {
      type: String,
      enum: ['none', 'priority', 'expanded', 'immediate', 'sequential', 'broadcast'],
      default: 'none'
    },
    // Sequential assignment tracking
    candidateDeliveryPartnerIds: [String],
    currentCandidateIndex: Number,
    currentCandidateId: String,
    rejectedDeliveryPartnerIds: [String],
    lastNotifiedAt: Date
  },
  deliveryState: {
    status: {
      type: String,
      enum: ['pending', 'accepted', 'reached_pickup', 'order_confirmed', 'en_route_to_delivery', 'delivered'],
      default: 'pending'
    },
    currentPhase: {
      type: String,
      enum: ['assigned', 'en_route_to_pickup', 'at_pickup', 'en_route_to_delivery', 'at_delivery', 'completed'],
      default: 'assigned'
    },
    acceptedAt: Date,
    reachedPickupAt: Date,
    orderIdConfirmedAt: Date,
    routeToPickup: {
      coordinates: [[Number]], // [[lat, lng], ...]
      distance: Number, // in km
      duration: Number, // in minutes
      calculatedAt: Date,
      method: String // 'osrm', 'dijkstra', 'haversine_fallback'
    },
    routeToDelivery: {
      coordinates: [[Number]], // [[lat, lng], ...]
      distance: Number, // in km
      duration: Number, // in minutes
      calculatedAt: Date,
      method: String // 'osrm', 'dijkstra', 'haversine'
    }
  },
  deliveryVerification: {
    dropOtp: {
      code: String,
      generatedAt: Date,
      verified: {
        type: Boolean,
        default: false
      },
      verifiedAt: Date
    }
  }
}, {
  timestamps: true
});

// Indexes for better query performance
// User order history
orderSchema.index({ userId: 1, createdAt: -1 });
// Restaurant dashboards / reports
orderSchema.index({ restaurantId: 1, createdAt: -1 });
orderSchema.index({ restaurantId: 1, status: 1 });
// Delivery partner trip history
orderSchema.index({ deliveryPartnerId: 1, createdAt: -1 });
// Active order lookup by delivery partner
orderSchema.index({ deliveryPartnerId: 1, status: 1 });
// Telephony virtual-number lookup
orderSchema.index({ 'telephony.virtualNumber': 1 });
// Admin lists by status + recency
orderSchema.index({ status: 1, createdAt: -1 });
// Payment gateway lookups
orderSchema.index({ 'payment.razorpayOrderId': 1 });

// Generate order ID before saving (fallback if not provided)
orderSchema.pre('save', async function (next) {
  if (!this.orderId) {
    const timestamp = Date.now();
    const random = Math.floor(Math.random() * 1000);
    this.orderId = `ORD-${timestamp}-${random}`;
  }
  next();
});

// Update tracking and handle coupon global usage count when status changes
orderSchema.pre('save', async function (next) {
  const now = new Date();

  if (this.isModified('status')) {
    let originalStatus = undefined;
    if (!this.isNew) {
      try {
        const originalDoc = await this.constructor.findById(this._id).select('status').lean();
        if (originalDoc) {
          originalStatus = originalDoc.status;
        }
      } catch (err) {
        console.error(`Error fetching original status in pre-save hook: ${err.message}`);
      }
    }

    // Determine coupon adjustments
    const isCouponAdmin = this.pricing?.couponSource === 'admin' && this.pricing?.couponCode;
    
    if (isCouponAdmin) {
      const isTransitionFromPaymentPending = originalStatus === 'payment_pending';
      
      // We increment if:
      // - The order is brand new and NOT initially in payment_pending status (e.g. COD/Wallet order starting as pending).
      // - OR the order is transitioning from payment_pending to a placed status (any status other than payment_pending, cancelled, failed, refunded).
      const shouldIncrement = (this.isNew && this.status !== 'payment_pending') ||
                              (isTransitionFromPaymentPending && !['payment_pending', 'cancelled', 'failed', 'refunded'].includes(this.status));

      // We decrement if:
      // - The status becomes cancelled or failed, and it was previously successfully placed (which means originalStatus was NOT payment_pending, and the order is not brand new in a cancelled/failed state).
      const shouldDecrement = !this.isNew && 
                              ['cancelled', 'failed'].includes(this.status) && 
                              originalStatus !== 'payment_pending';

      if (shouldIncrement) {
        try {
          const { default: AdminCoupon } = await import('../../admin/models/AdminCoupon.js');
          await AdminCoupon.updateOne(
            { code: this.pricing.couponCode },
            { $inc: { globalUsageCount: 1 } }
          );
        } catch (err) {
          console.error(`Error incrementing coupon global usage count: ${err.message}`);
        }
      } else if (shouldDecrement) {
        try {
          const { default: AdminCoupon } = await import('../../admin/models/AdminCoupon.js');
          await AdminCoupon.updateOne(
            { code: this.pricing.couponCode },
            { $inc: { globalUsageCount: -1 } }
          );
        } catch (err) {
          console.error(`Error decrementing coupon global usage count: ${err.message}`);
        }
      }
    }

    switch (this.status) {
      case 'confirmed':
        if (!this.tracking.confirmed.status) {
          this.tracking.confirmed = { status: true, timestamp: now };
        }
        break;
      case 'preparing':
        if (!this.tracking.preparing.status) {
          this.tracking.preparing = { status: true, timestamp: now };
        }
        break;
      case 'ready':
        if (!this.tracking.ready.status) {
          this.tracking.ready = { status: true, timestamp: now };
        }
        break;
      case 'out_for_delivery':
        if (!this.tracking.outForDelivery.status) {
          this.tracking.outForDelivery = { status: true, timestamp: now };
        }
        break;
      case 'delivered':
        if (!this.tracking.delivered.status) {
          this.tracking.delivered = { status: true, timestamp: now };
          this.deliveredAt = now;
        }
        break;
      case 'cancelled':
        if (!this.cancelledAt) {
          this.cancelledAt = now;
        }
        break;
      case 'failed':
        if (!this.failedAt) {
          this.failedAt = now;
        }
        break;
      case 'refunded':
        if (!this.refundedAt) {
          this.refundedAt = now;
        }
        break;
    }
  }

  next();
});

export default mongoose.model('Order', orderSchema);
