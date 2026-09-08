import { asyncHandler } from '../../../shared/middleware/asyncHandler.js';
import { successResponse, errorResponse } from '../../../shared/utils/response.js';
import Menu from '../../restaurant/models/Menu.js';
import Restaurant from '../../restaurant/models/Restaurant.js';
import winston from 'winston';
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.json(),
  transports: [new winston.transports.Console({
    format: winston.format.simple()
  })]
});
export const getPendingFoodApprovals = asyncHandler(async (req, res) => {
  try {
    const menus = await Menu.find({
      isActive: true
    }).populate('restaurant', 'name restaurantId').lean();
    const standardRequests = [];
    const specialRequests = [];

    // Iterate through all menus and extract pending items
    for (const menu of menus) {
      if (!menu.restaurant) continue;

      // Helper function to process item
      const processItem = (item, section, subsection = null) => {
        const itemData = {
          _id: item.id,
          id: item.id,
          itemName: item.name,
          category: item.category || '',
          restaurantId: menu.restaurant.restaurantId,
          restaurantName: menu.restaurant.name,
          restaurantMongoId: menu.restaurant._id,
          sectionName: section.name,
          sectionId: section.id,
          subsectionName: subsection?.name || null,
          subsectionId: subsection?.id || null,
          price: item.price,
          foodType: item.foodType,
          description: item.description,
          image: item.image || item.images && item.images[0] || '',
          images: Array.isArray(item.images) && item.images.length > 0 ? item.images.filter(img => img && typeof img === 'string' && img.trim() !== '') : [],
          requestedAt: item.requestedAt || menu.createdAt,
          item: item // Full item data
        };
        if (item.isRecommendationRequest && item.recommendationStatus === 'pending') {
          specialRequests.push(itemData);
        } else if (item.approvalStatus === 'pending') {
          // Only add to standard requests if it's NOT a pending special request
          standardRequests.push(itemData);
        }
      };

      // Check items in sections
      for (const section of menu.sections || []) {
        for (const item of section.items || []) {
          processItem(item, section);
        }

        // Check items in subsections
        for (const subsection of section.subsections || []) {
          for (const item of subsection.items || []) {
            processItem(item, section, subsection);
          }
        }
      }

      // Check add-ons (Normal approval only)
      for (const addon of menu.addons || []) {
        if (addon.approvalStatus === 'pending') {
          standardRequests.push({
            _id: addon.id,
            id: addon.id,
            itemName: addon.name,
            category: 'Add-on',
            type: 'addon',
            // Mark as addon
            restaurantId: menu.restaurant.restaurantId,
            restaurantName: menu.restaurant.name,
            restaurantMongoId: menu.restaurant._id,
            price: addon.price,
            foodType: addon.foodType,
            description: addon.description,
            image: addon.image || addon.images && addon.images[0] || '',
            images: Array.isArray(addon.images) && addon.images.length > 0 ? addon.images.filter(img => img && typeof img === 'string' && img.trim() !== '') : [],
            requestedAt: addon.requestedAt || menu.createdAt,
            item: addon // Full addon data
          });
        }
      }
    }

    // Sort by requested date (newest first)
    const sortByDate = (a, b) => new Date(b.requestedAt) - new Date(a.requestedAt);
    standardRequests.sort(sortByDate);
    specialRequests.sort(sortByDate);
    return successResponse(res, 200, 'Food approvals retrieved successfully', {
      standardRequests,
      specialRequests,
      totalStandard: standardRequests.length,
      totalSpecial: specialRequests.length
    });
  } catch (error) {
    logger.error(`Error fetching pending food approvals: ${error.message}`, {
      error: error.stack
    });
    return errorResponse(res, 500, 'Failed to fetch pending food approvals');
  }
});

/**
 * Approve a food item
 * POST /api/admin/food-approvals/:id/approve
 */
export const approveFoodItem = asyncHandler(async (req, res) => {
  try {
    const {
      id
    } = req.params;
    const adminId = req.user._id;
    const menus = await Menu.find({
      isActive: true
    }).lean();
    let foundItem = null;
    let foundMenu = null;
    let foundSection = null;
    let foundSubsection = null;
    let itemIndex = -1;
    let isAddon = false; // Flag to track if this is an addon

    // Search for the item/addon across all menus
    for (const menu of menus) {
      // Check add-ons first
      itemIndex = (menu.addons || []).findIndex(addon => addon.id === id);
      if (itemIndex !== -1) {
        foundItem = menu.addons[itemIndex];
        foundMenu = menu;
        isAddon = true;
        break;
      }

      // Check items in sections
      for (const section of menu.sections || []) {
        // Check items in section
        itemIndex = section.items.findIndex(item => item.id === id);
        if (itemIndex !== -1) {
          foundItem = section.items[itemIndex];
          foundMenu = menu;
          foundSection = section;
          break;
        }

        // Check items in subsections
        for (const subsection of section.subsections || []) {
          itemIndex = subsection.items.findIndex(item => item.id === id);
          if (itemIndex !== -1) {
            foundItem = subsection.items[itemIndex];
            foundMenu = menu;
            foundSection = section;
            foundSubsection = subsection;
            break;
          }
        }
        if (foundItem) break;
      }
      if (foundItem) break;
    }
    if (!foundItem) {
      return errorResponse(res, 404, 'Food item or add-on not found');
    }
    if (foundItem.approvalStatus === 'approved') {
      return errorResponse(res, 400, 'Food item is already approved');
    }

    // Update the item's approval status - Use direct document update for reliability

    // Get the actual Mongoose document (not lean) and update directly

    const menu = await Menu.findById(foundMenu._id);
    if (!menu) {
      console.error(`[APPROVE] ❌ Menu not found: ${foundMenu._id}`);
      return errorResponse(res, 404, 'Menu not found');
    }
    // Handle add-on approval
    if (isAddon) {
      const addonIndex = menu.addons.findIndex(a => String(a.id) === String(id));
      if (addonIndex !== -1) {
        const addon = menu.addons[addonIndex];
        addon.approvalStatus = 'approved';
        addon.approvedAt = new Date();
        addon.approvedBy = adminId;
        addon.rejectionReason = '';
        menu.markModified(`addons.${addonIndex}`);
        menu.markModified('addons');
        await menu.save();
        return successResponse(res, 200, 'Add-on approved successfully', {
          addon: {
            id: addon.id,
            name: addon.name,
            approvalStatus: addon.approvalStatus,
            approvedAt: addon.approvedAt
          }
        });
      }
      return errorResponse(res, 404, 'Add-on not found in menu');
    }

    const removeOldApprovedItemById = (menuDoc, oldItemId, keepItemId) => {
      if (!oldItemId) return;
      for (let sIdx = 0; sIdx < (menuDoc.sections || []).length; sIdx++) {
        const sec = menuDoc.sections[sIdx];

        if (Array.isArray(sec.items)) {
          const originalLen = sec.items.length;
          sec.items = sec.items.filter(it => !(String(it?.id) === String(oldItemId) && String(it?.id) !== String(keepItemId)));
          if (sec.items.length !== originalLen) {
            menuDoc.markModified(`sections.${sIdx}.items`);
            menuDoc.markModified(`sections.${sIdx}`);
            menuDoc.markModified('sections');
          }
        }

        if (Array.isArray(sec.subsections)) {
          for (let subIdx = 0; subIdx < sec.subsections.length; subIdx++) {
            const sub = sec.subsections[subIdx];
            if (!Array.isArray(sub.items)) continue;
            const originalLen = sub.items.length;
            sub.items = sub.items.filter(it => !(String(it?.id) === String(oldItemId) && String(it?.id) !== String(keepItemId)));
            if (sub.items.length !== originalLen) {
              menuDoc.markModified(`sections.${sIdx}.subsections.${subIdx}.items`);
              menuDoc.markModified(`sections.${sIdx}.subsections.${subIdx}`);
              menuDoc.markModified(`sections.${sIdx}.subsections`);
              menuDoc.markModified(`sections.${sIdx}`);
              menuDoc.markModified('sections');
            }
          }
        }
      }
    };

    // Find and update the item directly in the document
    let itemUpdated = false;
    let previousApprovedItemId = null;
    let approvedItemId = String(id);
    for (let sectionIndex = 0; sectionIndex < menu.sections.length; sectionIndex++) {
      const section = menu.sections[sectionIndex];

      // Check if this is the correct section
      if (String(section.id) !== String(foundSection.id)) {
        continue;
      }
      if (foundSubsection) {
        // Item is in a subsection
        const subsectionIndex = section.subsections.findIndex(s => String(s.id) === String(foundSubsection.id));
        if (subsectionIndex !== -1) {
          const subsection = section.subsections[subsectionIndex];
          const itemIndex = subsection.items.findIndex(i => String(i.id) === String(id));
          if (itemIndex !== -1) {
            const item = subsection.items[itemIndex];
            // Update the item directly
            previousApprovedItemId = item?.lastApprovedSnapshot?.id || null;
            approvedItemId = String(item?.id || id);
            item.approvalStatus = 'approved';
            item.approvedAt = new Date();
            item.approvedBy = adminId;
            item.rejectionReason = '';
            item.lastApprovedSnapshot = null;
            itemUpdated = true;
            // Mark all nested paths as modified - CRITICAL for Mongoose
            menu.markModified(`sections.${sectionIndex}.subsections.${subsectionIndex}.items.${itemIndex}`);
            menu.markModified(`sections.${sectionIndex}.subsections.${subsectionIndex}.items`);
            menu.markModified(`sections.${sectionIndex}.subsections.${subsectionIndex}`);
            menu.markModified(`sections.${sectionIndex}.subsections`);
            menu.markModified(`sections.${sectionIndex}`);
            menu.markModified('sections');
            break;
          }
        }
      } else {
        // Item is directly in section
        const itemIndex = section.items.findIndex(i => String(i.id) === String(id));
        if (itemIndex !== -1) {
          const item = section.items[itemIndex];
          // Update the item directly
          previousApprovedItemId = item?.lastApprovedSnapshot?.id || null;
          approvedItemId = String(item?.id || id);
          item.approvalStatus = 'approved';
          item.approvedAt = new Date();
          item.approvedBy = adminId;
          item.rejectionReason = '';
          item.lastApprovedSnapshot = null;
          itemUpdated = true;
          // Mark all nested paths as modified - CRITICAL for Mongoose
          menu.markModified(`sections.${sectionIndex}.items.${itemIndex}`);
          menu.markModified(`sections.${sectionIndex}.items`);
          menu.markModified(`sections.${sectionIndex}`);
          menu.markModified('sections');
          break;
        }
      }
    }
    if (!itemUpdated) {
      console.error(`[APPROVE] ❌ Failed to find item ${id} in menu for update`);
      console.error(`[APPROVE] Menu sections:`, menu.sections.map(s => ({
        id: s.id,
        name: s.name,
        itemsCount: s.items?.length || 0
      })));
      return errorResponse(res, 404, 'Food item not found in menu');
    }

    // If this approval is for an edited item, remove the previous approved version by its exact id.
    // This ensures user sees only the latest approved item, never old + new together.
    if (previousApprovedItemId) {
      removeOldApprovedItemById(menu, previousApprovedItemId, approvedItemId);
    }

    // Save the menu - this is the CRITICAL step

    await menu.save();

    // Force a fresh query to verify the save

    const savedMenu = await Menu.findById(foundMenu._id).lean();
    const savedItem = savedMenu.sections.flatMap(s => [...(s.items || []), ...(s.subsections || []).flatMap(sub => sub.items || [])]).find(i => String(i.id) === String(id));
    if (savedItem) {
      if (savedItem.approvalStatus !== 'approved') {
        console.error(`[APPROVE] ❌ ERROR: Item status is ${savedItem.approvalStatus}, expected 'approved'`);
        return errorResponse(res, 500, 'Failed to update approval status in database');
      }
    } else {
      console.error(`[APPROVE] ❌ ERROR: Item ${id} not found in saved menu`);
      return errorResponse(res, 404, 'Food item not found after update');
    }
    return successResponse(res, 200, 'Food item approved successfully', {
      itemId: id,
      itemName: savedItem.name,
      approvalStatus: savedItem.approvalStatus,
      approvedAt: savedItem.approvedAt,
      approvedBy: savedItem.approvedBy,
      restaurantId: foundMenu.restaurant,
      message: 'Food item has been approved and is now visible to users (if toggle is ON)'
    });
  } catch (error) {
    logger.error(`Error approving food item: ${error.message}`, {
      error: error.stack
    });
    return errorResponse(res, 500, 'Failed to approve food item');
  }
});

/**
 * Reject a food item
 * POST /api/admin/food-approvals/:id/reject
 */
export const rejectFoodItem = asyncHandler(async (req, res) => {
  try {
    const {
      id
    } = req.params;
    const {
      reason
    } = req.body;
    const adminId = req.user._id;
    if (!reason || !reason.trim()) {
      return errorResponse(res, 400, 'Rejection reason is required');
    }
    const menus = await Menu.find({
      isActive: true
    }).lean();
    let foundItem = null;
    let foundMenu = null;
    let foundSection = null;
    let foundSubsection = null;
    let isAddon = false; // Flag to track if this is an addon

    // Search for the item/addon across all menus
    for (const menu of menus) {
      // Check add-ons first
      const addonIndex = (menu.addons || []).findIndex(addon => addon.id === id);
      if (addonIndex !== -1) {
        foundItem = menu.addons[addonIndex];
        foundMenu = menu;
        isAddon = true;
        break;
      }

      // Check items in sections
      for (const section of menu.sections || []) {
        // Check items in section
        const itemIndex = section.items.findIndex(item => item.id === id);
        if (itemIndex !== -1) {
          foundItem = section.items[itemIndex];
          foundMenu = menu;
          foundSection = section;
          break;
        }

        // Check items in subsections
        for (const subsection of section.subsections || []) {
          const itemIndex = subsection.items.findIndex(item => item.id === id);
          if (itemIndex !== -1) {
            foundItem = subsection.items[itemIndex];
            foundMenu = menu;
            foundSection = section;
            foundSubsection = subsection;
            break;
          }
        }
        if (foundItem) break;
      }
      if (foundItem) break;
    }
    if (!foundItem) {
      return errorResponse(res, 404, 'Food item or add-on not found');
    }
    if (foundItem.approvalStatus === 'rejected') {
      return errorResponse(res, 400, 'Food item is already rejected');
    }

    // Update the item's approval status - Use direct document update for reliability

    // Get the actual Mongoose document (not lean) and update directly

    const menu = await Menu.findById(foundMenu._id);
    if (!menu) {
      console.error(`[REJECT] ❌ Menu not found: ${foundMenu._id}`);
      return errorResponse(res, 404, 'Menu not found');
    }
    // Handle add-on rejection
    if (isAddon) {
      const addonIndex = menu.addons.findIndex(a => String(a.id) === String(id));
      if (addonIndex !== -1) {
        const addon = menu.addons[addonIndex];
        addon.approvalStatus = 'rejected';
        addon.rejectionReason = reason.trim();
        addon.rejectedAt = new Date();
        addon.approvedBy = adminId;
        addon.approvedAt = null;
        menu.markModified(`addons.${addonIndex}`);
        menu.markModified('addons');
        await menu.save();
        return successResponse(res, 200, 'Add-on rejected successfully', {
          addon: {
            id: addon.id,
            name: addon.name,
            approvalStatus: addon.approvalStatus,
            rejectedAt: addon.rejectedAt,
            rejectionReason: addon.rejectionReason
          }
        });
      }
      return errorResponse(res, 404, 'Add-on not found in menu');
    }

    // Find and update the item directly in the document
    let itemUpdated = false;
    for (let sectionIndex = 0; sectionIndex < menu.sections.length; sectionIndex++) {
      const section = menu.sections[sectionIndex];

      // Check if this is the correct section
      if (String(section.id) !== String(foundSection.id)) {
        continue;
      }
      if (foundSubsection) {
        // Item is in a subsection
        const subsectionIndex = section.subsections.findIndex(s => String(s.id) === String(foundSubsection.id));
        if (subsectionIndex !== -1) {
          const subsection = section.subsections[subsectionIndex];
          const itemIndex = subsection.items.findIndex(i => String(i.id) === String(id));
          if (itemIndex !== -1) {
            const item = subsection.items[itemIndex];
            // Update the item directly
            item.approvalStatus = 'rejected';
            item.rejectionReason = reason.trim();
            item.rejectedAt = new Date();
            item.approvedBy = adminId;
            item.approvedAt = null;
            itemUpdated = true;
            // Mark all nested paths as modified - CRITICAL for Mongoose
            menu.markModified(`sections.${sectionIndex}.subsections.${subsectionIndex}.items.${itemIndex}`);
            menu.markModified(`sections.${sectionIndex}.subsections.${subsectionIndex}.items`);
            menu.markModified(`sections.${sectionIndex}.subsections.${subsectionIndex}`);
            menu.markModified(`sections.${sectionIndex}.subsections`);
            menu.markModified(`sections.${sectionIndex}`);
            menu.markModified('sections');
            break;
          }
        }
      } else {
        // Item is directly in section
        const itemIndex = section.items.findIndex(i => String(i.id) === String(id));
        if (itemIndex !== -1) {
          const item = section.items[itemIndex];
          // Update the item directly
          item.approvalStatus = 'rejected';
          item.rejectionReason = reason.trim();
          item.rejectedAt = new Date();
          item.approvedBy = adminId;
          item.approvedAt = null;
          itemUpdated = true;
          // Mark all nested paths as modified - CRITICAL for Mongoose
          menu.markModified(`sections.${sectionIndex}.items.${itemIndex}`);
          menu.markModified(`sections.${sectionIndex}.items`);
          menu.markModified(`sections.${sectionIndex}`);
          menu.markModified('sections');
          break;
        }
      }
    }
    if (!itemUpdated) {
      console.error(`[REJECT] ❌ Failed to find item ${id} in menu for update`);
      console.error(`[REJECT] Menu sections:`, menu.sections.map(s => ({
        id: s.id,
        name: s.name,
        itemsCount: s.items?.length || 0
      })));
      return errorResponse(res, 404, 'Food item not found in menu');
    }

    // Save the menu - this is the CRITICAL step

    await menu.save();

    // Force a fresh query to verify the save

    const savedMenu = await Menu.findById(foundMenu._id).lean();
    const savedItem = savedMenu.sections.flatMap(s => [...(s.items || []), ...(s.subsections || []).flatMap(sub => sub.items || [])]).find(i => String(i.id) === String(id));
    if (savedItem) {
      if (savedItem.approvalStatus !== 'rejected') {
        console.error(`[REJECT] ❌ ERROR: Item status is ${savedItem.approvalStatus}, expected 'rejected'`);
        return errorResponse(res, 500, 'Failed to update rejection status in database');
      }
    } else {
      console.error(`[REJECT] ❌ ERROR: Item ${id} not found in saved menu`);
      return errorResponse(res, 404, 'Food item not found after update');
    }
    return successResponse(res, 200, 'Food item rejected successfully', {
      itemId: id,
      itemName: savedItem.name,
      approvalStatus: savedItem.approvalStatus,
      rejectionReason: savedItem.rejectionReason,
      rejectedAt: savedItem.rejectedAt,
      restaurantId: foundMenu.restaurant,
      message: 'Food item has been rejected and will not be visible to users'
    });
  } catch (error) {
    logger.error(`Error rejecting food item: ${error.message}`, {
      error: error.stack
    });
    return errorResponse(res, 500, 'Failed to reject food item');
  }
});

/**
 * Approve a special recommendation request
 * POST /api/admin/food-approvals/:id/approve-special
 */
export const approveSpecialRecommendation = asyncHandler(async (req, res) => {
  try {
    const {
      id
    } = req.params;
    const adminId = req.user._id;
    const menus = await Menu.find({
      isActive: true
    });
    let foundMenu = null;
    let foundSection = null;
    let foundSubsection = null;
    let foundItem = null;
    for (const menu of menus) {
      for (const section of menu.sections || []) {
        let item = section.items.find(i => String(i.id) === String(id));
        if (item) {
          foundMenu = menu;
          foundSection = section;
          foundItem = item;
          break;
        }
        for (const subsection of section.subsections || []) {
          item = subsection.items.find(i => String(i.id) === String(id));
          if (item) {
            foundMenu = menu;
            foundSection = section;
            foundSubsection = subsection;
            foundItem = item;
            break;
          }
        }
        if (foundItem) break;
      }
      if (foundItem) break;
    }
    if (!foundItem) return errorResponse(res, 404, 'Food item not found');
    foundItem.recommendationStatus = 'approved';
    foundItem.isRecommended = true;
    foundItem.approvalStatus = 'approved'; // Also approve the item for the menu
    foundItem.approvedAt = new Date();
    foundItem.approvedBy = adminId;
    foundMenu.markModified('sections');
    await foundMenu.save();
    return successResponse(res, 200, 'Special recommendation approved');
  } catch (error) {
    return errorResponse(res, 500, error.message);
  }
});

/**
 * Reject a special recommendation request
 * POST /api/admin/food-approvals/:id/reject-special
 */
export const rejectSpecialRecommendation = asyncHandler(async (req, res) => {
  try {
    const {
      id
    } = req.params;
    const {
      reason
    } = req.body;
    if (!reason || !reason.trim()) return errorResponse(res, 400, 'Rejection reason is required');
    const menus = await Menu.find({
      isActive: true
    });
    let foundMenu = null;
    let foundSection = null;
    let foundSubsection = null;
    let foundItem = null;
    for (const menu of menus) {
      for (const section of menu.sections || []) {
        let item = section.items.find(i => String(i.id) === String(id));
        if (item) {
          foundMenu = menu;
          foundSection = section;
          foundItem = item;
          break;
        }
        for (const subsection of section.subsections || []) {
          item = subsection.items.find(i => String(i.id) === String(id));
          if (item) {
            foundMenu = menu;
            foundSection = section;
            foundSubsection = subsection;
            foundItem = item;
            break;
          }
        }
        if (foundItem) break;
      }
      if (foundItem) break;
    }
    if (!foundItem) return errorResponse(res, 404, 'Food item not found');
    foundItem.recommendationStatus = 'rejected';
    foundItem.rejectionReason = reason;
    foundMenu.markModified('sections');
    await foundMenu.save();
    return successResponse(res, 200, 'Special recommendation rejected');
  } catch (error) {
    return errorResponse(res, 500, error.message);
  }
});
