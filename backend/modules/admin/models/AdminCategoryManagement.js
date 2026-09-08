import mongoose from 'mongoose';
import { localizedTextSchema } from '../../../shared/i18n/localizedText.js';

const adminCategoryManagementSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Category name is required'],
      trim: true
    },
    localizedName: {
      type: localizedTextSchema,
      default: () => ({ en: '', hi: '', bn: '' })
    },
    image: {
      type: String,
      default: 'https://via.placeholder.com/40'
    },
    type: {
      type: String,
      trim: true,
      enum: ['Starters', 'Main course', 'Desserts', 'Beverages', 'Varieties']
    },
    foodType: {
      type: String,
      trim: true,
      enum: ['Veg', 'Non-Veg'],
      default: 'Veg'
    },
    priority: {
      type: String,
      enum: ['High', 'Normal', 'Low'],
      default: 'Normal'
    },
    status: {
      type: Boolean,
      default: true
    },
    description: {
      type: String,
      trim: true
    },
    localizedDescription: {
      type: localizedTextSchema,
      default: () => ({ en: '', hi: '', bn: '' })
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin'
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin'
    },
    // Landing page specific properties so we can reuse this model
    landingOrder: {
      type: Number,
      default: 0
    },
    landingStatus: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

// Indexes
adminCategoryManagementSchema.index({ name: 1 });
adminCategoryManagementSchema.index({ status: 1 });
adminCategoryManagementSchema.index({ priority: 1 });
adminCategoryManagementSchema.index({ createdAt: -1 });
adminCategoryManagementSchema.index({ landingStatus: 1, landingOrder: 1 });

// Virtual for serial number (for display purposes)
adminCategoryManagementSchema.virtual('sl').get(function() {
  // This will be calculated in the controller based on query results
  return null;
});

const AdminCategoryManagement = mongoose.model('AdminCategoryManagement', adminCategoryManagementSchema);

export default AdminCategoryManagement;
