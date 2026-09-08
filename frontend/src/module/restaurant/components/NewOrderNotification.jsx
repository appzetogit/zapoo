import { motion, AnimatePresence } from 'framer-motion';
import { Bell, X, ShoppingBag, MapPin, Clock, IndianRupee, Truck, CreditCard } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

/**
 * New Order Notification Component
 * Displays a notification popup when a new order is received
 */
export default function NewOrderNotification({ order, onClose, onViewOrder }) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  if (!order) return null;

  const handleViewOrder = () => {
    if (onViewOrder) {
      onViewOrder(order);
    } else {
      navigate(`/restaurant/orders/${order.orderMongoId || order.orderId}`);
    }
    onClose();
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -50 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -50 }}
        transition={{ type: "spring", damping: 25, stiffness: 300 }}
        className="fixed top-4 left-4 right-4 z-50 max-w-md mx-auto"
      >
        <div className="bg-white rounded-2xl shadow-2xl border-2 border-green-500 overflow-hidden">
          {/* Header with bell icon */}
          <div className="bg-gradient-to-r from-green-500 to-green-600 px-6 py-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-white/20 rounded-full flex items-center justify-center">
                <Bell className="w-6 h-6 text-white animate-pulse" />
              </div>
              <div>
                <h3 className="text-white font-bold text-lg">{t("restaurant.newOrderNotification.title")}</h3>
                <p className="text-white/90 text-sm">{t("restaurant.newOrderNotification.orderNumber", { id: order.orderId })}</p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition-colors"
              aria-label={t("restaurant.newOrderNotification.aria.close")}
            >
              <X className="w-5 h-5 text-white" />
            </button>
          </div>

          {/* Order Details */}
          <div className="p-6">
            <div className="space-y-4">
              {/* Total Amount */}
              <div className="flex items-center justify-between p-4 bg-green-50 rounded-xl">
                <div className="flex items-center gap-2">
                  <IndianRupee className="w-5 h-5 text-green-600" />
                  <span className="text-gray-600 font-medium">{t("restaurant.newOrderNotification.totalAmount")}</span>
                </div>
                <span className="text-2xl font-bold text-green-600">
                  ₹{order.total?.toFixed(2) || '0.00'}
                </span>
              </div>

              {/* Payment Method */}
              {(() => {
                const raw = order.paymentMethod ?? order.payment?.method;
                const m = raw != null ? String(raw).toLowerCase().trim() : '';
                const isCod = m === 'cash' || m === 'cod' || m === 'cash on delivery';
                return (
                  <div className={`flex items-center gap-2 px-3 py-2 rounded-lg ${isCod ? 'bg-amber-50 border border-amber-200' : 'bg-emerald-50 border border-emerald-200'}`}>
                    <CreditCard className={`w-4 h-4 ${isCod ? 'text-amber-600' : 'text-emerald-600'}`} />
                    <span className={`text-sm font-semibold ${isCod ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {isCod
                        ? t("restaurant.newOrderNotification.payment.cashOnDelivery")
                        : t("restaurant.newOrderNotification.payment.onlinePayment")}
                    </span>
                  </div>
                );
              })()}

              {/* Items */}
              <div>
                <h4 className="text-sm font-semibold text-gray-700 mb-2">{t("restaurant.newOrderNotification.items")}</h4>
                <div className="space-y-2">
                  {order.items?.slice(0, 3).map((item, index) => (
                    <div key={index} className="flex items-center justify-between text-sm">
                      <span className="text-gray-600">
                        {item.name} × {item.quantity}
                      </span>
                      <span className="text-gray-800 font-medium">
                        ₹{(item.price * item.quantity).toFixed(2)}
                      </span>
                    </div>
                  ))}
                  {order.items?.length > 3 && (
                    <p className="text-xs text-gray-500 mt-2">
                      +{order.items.length - 3} {t("restaurant.newOrderNotification.moreItems")}
                    </p>
                  )}
                </div>
              </div>

              {/* Delivery Charge & Restaurant Earnings */}
              {(order.deliveryFee > 0 || order.adminDeliveryCost > 0) && (() => {
                const adminCost = order.adminDeliveryCost || 0;
                const custFee = order.deliveryFee || 0;
                const restaurantEarning = Math.max(custFee - adminCost, 0);
                return (
                  <div className="p-3 bg-blue-50 rounded-xl space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Truck className="w-4 h-4 text-blue-600" />
                        <span className="text-gray-600 font-medium text-sm">{t("restaurant.newOrderNotification.deliveryCharge")}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-lg font-bold text-blue-600">
                          ₹{adminCost.toFixed(2)}
                        </span>
                        {order.distanceKm > 0 && (
                          <p className="text-[11px] text-gray-500">{t("restaurant.newOrderNotification.distanceKm", { km: order.distanceKm.toFixed(1) })}</p>
                        )}
                      </div>
                    </div>
                    {restaurantEarning > 0 && (
                      <div className="flex items-center justify-between pt-1.5 border-t border-blue-100">
                        <span className="text-xs text-gray-500">{t("restaurant.newOrderNotification.yourDeliveryEarnings")}</span>
                        <span className="text-sm font-semibold text-green-600">+₹{restaurantEarning.toFixed(2)}</span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Delivery Address */}
              {order.customerAddress && (
                <div className="flex items-start gap-2 p-3 bg-gray-50 rounded-lg">
                  <MapPin className="w-4 h-4 text-gray-500 mt-0.5 flex-shrink-0" />
                  <div className="flex-1">
                    <p className="text-xs text-gray-500 mb-1">{t("restaurant.newOrderNotification.deliveryAddress")}</p>
                    <p className="text-sm text-gray-800">
                      {order.customerAddress.street || order.customerAddress.label || t("restaurant.newOrderNotification.address")}
                      {order.customerAddress.city && `, ${order.customerAddress.city}`}
                    </p>
                  </div>
                </div>
              )}

              {/* Estimated Time */}
              {order.estimatedDeliveryTime && (
                <div className="flex items-center gap-2 text-sm text-gray-600">
                  <Clock className="w-4 h-4" />
                  <span>{t("restaurant.newOrderNotification.estimatedDelivery", { mins: order.estimatedDeliveryTime })}</span>
                </div>
              )}

              {/* Note */}
              {order.note && (
                <div className="p-3 bg-yellow-50 rounded-lg border border-yellow-200">
                  <p className="text-xs text-yellow-800 font-medium mb-1">{t("restaurant.newOrderNotification.note")}</p>
                  <p className="text-sm text-yellow-900">{order.note}</p>
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3 mt-6">
              <button
                onClick={onClose}
                className="flex-1 px-4 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold rounded-xl transition-colors"
              >
                {t("restaurant.newOrderNotification.actions.dismiss")}
              </button>
              <button
                onClick={handleViewOrder}
                className="flex-1 px-4 py-3 bg-green-600 hover:bg-green-700 text-white font-semibold rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                <ShoppingBag className="w-5 h-5" />
                {t("restaurant.newOrderNotification.actions.viewOrder")}
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
