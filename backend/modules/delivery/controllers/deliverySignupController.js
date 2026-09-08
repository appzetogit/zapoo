import { asyncHandler } from '../../../shared/middleware/asyncHandler.js';
import { successResponse, errorResponse } from '../../../shared/utils/response.js';
import Delivery from '../models/Delivery.js';
import { validate } from '../../../shared/middleware/validate.js';
import Joi from 'joi';
import winston from 'winston';
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.json(),
  transports: [new winston.transports.Console({
    format: winston.format.simple()
  })]
});

/**
 * Submit Delivery Signup Step 1 - Basic Details
 * POST /api/delivery/signup/details
 */
const signupDetailsSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).required(),
  email: Joi.string().email().lowercase().trim().optional().allow(null, ''),
  address: Joi.string().trim().required(),
  city: Joi.string().trim().required(),
  state: Joi.string().trim().required(),
  vehicleType: Joi.string().valid('bike', 'scooter', 'bicycle', 'car').required(),
  vehicleName: Joi.string().trim().optional().allow(null, ''),
  vehicleNumber: Joi.when('vehicleType', {
    is: 'bicycle',
    then: Joi.string().trim().optional().allow(null, ''),
    otherwise: Joi.string().trim().required()
  }),
  panNumber: Joi.string().trim().uppercase().pattern(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/).required().messages({
    'string.pattern.base': 'Invalid PAN number format (e.g., ABCDE1234F)'
  }),
  aadharNumber: Joi.string().trim().pattern(/^\d{12}$/).required().messages({
    'string.pattern.base': 'Aadhar number must be exactly 12 digits'
  })
});
export const submitSignupDetails = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery; // From authenticate middleware
    const {
      name,
      email,
      address,
      city,
      state,
      vehicleType,
      vehicleName,
      vehicleNumber,
      panNumber,
      aadharNumber
    } = req.body;
    const normalizedVehicleNumber = vehicleType === 'bicycle' ? null : vehicleNumber.trim();

    // Validate input
    const {
      error
    } = signupDetailsSchema.validate(req.body);
    if (error) {
      return errorResponse(res, 400, error.details[0].message);
    }

    // Update delivery profile with signup details
    const updateData = {
      name: name.trim(),
      email: email ? email.trim().toLowerCase() : null,
      location: {
        addressLine1: address.trim(),
        city: city.trim(),
        state: state.trim()
      },
      vehicle: {
        type: vehicleType,
        number: normalizedVehicleNumber,
        model: vehicleName ? vehicleName.trim() : null,
        brand: vehicleName ? vehicleName.trim() : null // Use vehicleName as brand if provided
      },
      documents: {
        ...delivery.documents,
        pan: {
          ...delivery.documents?.pan,
          number: panNumber.trim()
        },
        aadhar: {
          ...delivery.documents?.aadhar,
          number: aadharNumber.trim()
        }
      }
    };
    const updatedDelivery = await Delivery.findByIdAndUpdate(delivery._id, {
      $set: updateData
    }, {
      new: true,
      runValidators: true
    }).select('-password -refreshToken');
    if (!updatedDelivery) {
      return errorResponse(res, 404, 'Delivery partner not found');
    }
    return successResponse(res, 200, 'Signup details saved successfully', {
      profile: updatedDelivery,
      nextStep: 'documents'
    });
  } catch (error) {
    logger.error(`Error saving signup details: ${error.message}`);

    // Handle duplicate email error
    if (error.code === 11000) {
      return errorResponse(res, 400, 'Email already exists');
    }
    return errorResponse(res, 500, 'Failed to save signup details');
  }
});

/**
 * Submit Delivery Signup Step 2 - Documents
 * POST /api/delivery/signup/documents
 */
const signupDocumentsSchema = Joi.object({
  profilePhoto: Joi.object({
    url: Joi.string().uri().required(),
    publicId: Joi.string().trim().optional().allow(null, '')
  }).required(),
  aadharPhoto: Joi.object({
    url: Joi.string().uri().required(),
    publicId: Joi.string().trim().optional().allow(null, '')
  }).required(),
  panPhoto: Joi.object({
    url: Joi.string().uri().required(),
    publicId: Joi.string().trim().optional().allow(null, '')
  }).required(),
  drivingLicensePhoto: Joi.object({
    url: Joi.string().uri().required(),
    publicId: Joi.string().trim().optional().allow(null, '')
  }).optional().allow(null, '')
});
export const submitSignupDocuments = asyncHandler(async (req, res) => {
  try {
    const delivery = req.delivery; // From authenticate middleware
    const {
      profilePhoto,
      aadharPhoto,
      panPhoto,
      drivingLicensePhoto
    } = req.body;

    // Validate input
    const {
      error
    } = signupDocumentsSchema.validate(req.body);
    if (error) {
      return errorResponse(res, 400, error.details[0].message);
    }

    const isBicycle = delivery?.vehicle?.type === 'bicycle';

    // Validate that all required documents are provided
    if (!profilePhoto || !aadharPhoto || !panPhoto || (!isBicycle && !drivingLicensePhoto)) {
      return errorResponse(res, 400, 'All documents are required');
    }

    // Log document URLs for debugging

    // Update delivery profile with documents
    // Store all documents in database with Cloudinary URLs
    const updateData = {
      // Store profile image with URL and publicId
      profileImage: {
        url: profilePhoto.url,
        publicId: profilePhoto.publicId || null
      },
      // Store all documents in documents schema (profile photo is only in profileImage)
      documents: {
        // Aadhar card document
        aadhar: {
          ...delivery.documents?.aadhar,
          document: aadharPhoto.url
        },
        // PAN card document
        pan: {
          ...delivery.documents?.pan,
          document: panPhoto.url
        },
        // Driving license document
        drivingLicense: {
          ...delivery.documents?.drivingLicense,
          document: drivingLicensePhoto?.url || null
        }
      },
      // Mark signup as complete - status remains pending until admin approval
      status: 'pending'
    };
    const updatedDelivery = await Delivery.findByIdAndUpdate(delivery._id, {
      $set: updateData,
      $unset: {
        rejectionReason: 1,
        rejectedAt: 1,
        rejectedBy: 1
      }
    }, {
      new: true,
      runValidators: true
    }).select('-password -refreshToken');
    if (!updatedDelivery) {
      return errorResponse(res, 404, 'Delivery partner not found');
    }

    // Log successful document storage

    return successResponse(res, 200, 'Documents uploaded successfully', {
      profile: updatedDelivery,
      signupComplete: true
    });
  } catch (error) {
    logger.error(`Error uploading documents: ${error.message}`);
    return errorResponse(res, 500, 'Failed to upload documents');
  }
});
