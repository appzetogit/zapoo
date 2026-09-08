import mongoose from 'mongoose';

const deliveryFeeRangeSchema = new mongoose.Schema({
  min: {
    type: Number,
    required: true,
    min: 0,
  },
  max: {
    type: Number,
    required: true,
    min: 0,
  },
  fee: {
    type: Number,
    required: true,
    min: 0,
  },
}, { _id: false });

const distanceSlabSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
  },
  minKm: {
    type: Number,
    required: true,
    min: 0,
  },
  maxKm: {
    type: Number,
    default: null,
    min: 0,
  },
  isBaseSlab: {
    type: Boolean,
    default: false,
  },
  adminPerKmRate: {
    type: Number,
    default: 0,
    min: 0,
  },
  isActive: {
    type: Boolean,
    default: true,
  }
}, { _id: true });

const feeSettingsSchema = new mongoose.Schema(
  {
    deliveryFee: {
      type: Number,
      default: 25,
      min: 0,
      comment: 'Default delivery fee (used if no range matches)'
    },
    deliveryFeeRanges: {
      type: [deliveryFeeRangeSchema],
      default: [],
      comment: 'Delivery fee based on order value ranges'
    },
    distanceSlabs: {
      type: [distanceSlabSchema],
      default: [],
      comment: 'Admin-managed distance slabs for delivery pricing and settlement'
    },
    freeDeliveryThreshold: {
      type: Number,
      default: 149,
      min: 0,
      comment: 'Free delivery if order value is above this amount'
    },
    codOrderLimit: {
      type: Number,
      default: null,
      min: 0,
      comment: 'Maximum order total allowed for COD. COD is disabled above this amount.'
    },
    platformFee: {
      type: Number,
      required: [true, 'Platform fee is required'],
      default: 5,
      min: 0,
    },
    gstRate: {
      type: Number,
      required: [true, 'GST rate is required'],
      default: 5, // 5% GST
      min: 0,
      max: 100,
      comment: 'GST rate in percentage (e.g., 5 for 5%)'
    },
    recommendedItemFee: {
      type: Number,
      default: 0,
      min: 0,
      comment: 'Internal fee charged to restaurant for recommended items'
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
feeSettingsSchema.index({ isActive: 1 });
feeSettingsSchema.index({ createdAt: -1 });

const FeeSettings = mongoose.model('FeeSettings', feeSettingsSchema);

export default FeeSettings;
