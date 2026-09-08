import express from 'express';
import { initializeRazorpay } from './services/razorpayService.js';
import { handleRazorpayWebhook } from './webhookHandler.js';

// Initialize Razorpay on module load
initializeRazorpay();

const router = express.Router();

// Payment routes can be added here if needed
router.get('/health', (req, res) => {
  res.json({ 
    success: true, 
    message: 'Payment module is active',
    razorpayConfigured: !!process.env.RAZORPAY_API_KEY
  });
});

router.post('/razorpay/webhook', handleRazorpayWebhook);

export default router;
