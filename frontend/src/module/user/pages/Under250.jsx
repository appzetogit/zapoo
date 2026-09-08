import { Link, useNavigate } from "react-router-dom"
import { useState, useMemo, useCallback, useEffect } from "react"
import { Star, Clock, MapPin, ArrowDownUp, Timer, ArrowRight, ChevronDown, Bookmark, Share2, Plus, Minus, X, Loader2 } from "lucide-react"
import { motion, AnimatePresence } from "framer-motion"
import { toast } from "sonner"
import AnimatedPage from "../components/AnimatedPage"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { useLocationSelector } from "../components/UserLayout"
import { useLocation } from "../hooks/useLocation"
import { useZone } from "../hooks/useZone"
import { useCart } from "../context/CartContext"
import { useProfile } from "../context/ProfileContext"
import PageNavbar from "../components/PageNavbar"
import { foodImages } from "@/constants/images"
import zapooFoodLogo from "@/assets/zapoo_logo.png"
import AddToCartAnimation from "../components/AddToCartAnimation"
import OptimizedImage from "@/components/OptimizedImage"
import api from "@/lib/api"
import { restaurantAPI } from "@/lib/api"
import { isOpenForDeliveryNow } from "../utils/restaurantAvailability"
import { isModuleAuthenticated } from "@/lib/utils/auth"
import DynamicEtaText from "../components/DynamicEtaText"
import { useTranslation } from "react-i18next"

export default function Under250() {
  const { t } = useTranslation()
  const { location } = useLocation()
  const { zoneId, zoneStatus, isInService, isOutOfService } = useZone(location)
  const navigate = useNavigate()
  const { addToCart, updateQuantity, removeFromCart, getCartItem, cart } = useCart()
  const { vegMode, addDishFavorite, removeDishFavorite, isDishFavorite } = useProfile()
  const [activeCategory, setActiveCategory] = useState(null)
  const [showSortPopup, setShowSortPopup] = useState(false)
  const [selectedSort, setSelectedSort] = useState(null)
  const [under30MinsFilter, setUnder30MinsFilter] = useState(false)
  const [showItemDetail, setShowItemDetail] = useState(false)
  const [selectedItem, setSelectedItem] = useState(null)
  const [quantities, setQuantities] = useState({})
  const [categories, setCategories] = useState([])
  const [loadingCategories, setLoadingCategories] = useState(true)
  const [bannerImage, setBannerImage] = useState(null)
  const [loadingBanner, setLoadingBanner] = useState(true)
  const [under250Restaurants, setUnder250Restaurants] = useState([])
  const [loadingRestaurants, setLoadingRestaurants] = useState(true)
  const hasValidUserCoords =
    location?.latitude != null &&
    location?.longitude != null &&
    Number.isFinite(Number(location.latitude)) &&
    Number.isFinite(Number(location.longitude))

  const sortOptions = useMemo(() => [
    { id: null, label: t("user.categoryPage.sortOptions.relevance") },
    { id: 'rating-high', label: t("user.categoryPage.sortOptions.ratingHighToLow") },
    { id: 'delivery-time-low', label: t("user.under250.sortOptions.deliveryTimeLowToHigh") },
    { id: 'distance-low', label: t("user.under250.sortOptions.distanceLowToHigh") },
  ], [t])

  const handleClearAll = () => {
    setSelectedSort(null)
  }

  const handleApply = () => {
    setShowSortPopup(false)
  }

  // Helper function to parse delivery time (e.g., "12-15 mins" -> 12 or average)
  const parseDeliveryTime = (deliveryTime) => {
    if (!deliveryTime) return 999 // Default high value for sorting
    const match = deliveryTime.match(/(\d+)/)
    if (match) {
      return parseInt(match[1])
    }
    // Try to find range (e.g., "12-15 mins")
    const rangeMatch = deliveryTime.match(/(\d+)\s*-\s*(\d+)/)
    if (rangeMatch) {
      return (parseInt(rangeMatch[1]) + parseInt(rangeMatch[2])) / 2 // Average
    }
    return 999
  }

  // Helper function to parse distance (e.g., "0.4 km" -> 0.4)
  const parseDistance = (distance) => {
    if (!distance) return 999 // Default high value for sorting
    const match = distance.match(/(\d+\.?\d*)/)
    if (match) {
      return parseFloat(match[1])
    }
    return 999
  }

  // Sort and filter restaurants based on selected sort and filters
  const sortedAndFilteredRestaurants = useMemo(() => {
    let filtered = [...under250Restaurants]

    // Apply availability filter (open now; offline restaurants stay visible in grayscale)
    filtered = filtered.filter((restaurant) => {
      const openNow = isOpenForDeliveryNow({
        openDays: restaurant.openDays,
        deliveryTimings: restaurant.deliveryTimings,
      })
      return openNow
    })

    // Apply "Under 30 mins" filter
    if (under30MinsFilter) {
      filtered = filtered.filter(restaurant => {
        const deliveryTime = parseDeliveryTime(restaurant.deliveryTime)
        return deliveryTime <= 30
      })
    }

    // Apply sorting
    if (selectedSort === 'rating-high') {
      filtered.sort((a, b) => {
        const ratingA = a.rating || 0
        const ratingB = b.rating || 0
        if (ratingB !== ratingA) {
          return ratingB - ratingA
        }
        // Secondary sort by number of dishes
        return (b.menuItems?.length || 0) - (a.menuItems?.length || 0)
      })
    } else if (selectedSort === 'delivery-time-low') {
      filtered.sort((a, b) => {
        const timeA = parseDeliveryTime(a.deliveryTime)
        const timeB = parseDeliveryTime(b.deliveryTime)
        if (timeA !== timeB) {
          return timeA - timeB
        }
        // Secondary sort by rating
        return (b.rating || 0) - (a.rating || 0)
      })
    } else if (selectedSort === 'distance-low') {
      filtered.sort((a, b) => {
        const distA = parseDistance(a.distance)
        const distB = parseDistance(b.distance)
        if (distA !== distB) {
          return distA - distB
        }
        // Secondary sort by rating
        return (b.rating || 0) - (a.rating || 0)
      })
    } else {
      // Default: Relevance (keep original order from backend - already sorted by rating)
      // Push offline restaurants to the end
      filtered.sort((a, b) => {
        const aAvailable = a.isAcceptingOrders !== false
        const bAvailable = b.isAcceptingOrders !== false
        if (aAvailable !== bAvailable) {
          return aAvailable ? -1 : 1
        }
        return 0
      })
    }

    return filtered
  }, [under250Restaurants, selectedSort, under30MinsFilter])

  // Fetch under 250 banners from API
  useEffect(() => {
    const fetchBanners = async () => {
      try {
        setLoadingBanner(true)
        const response = await api.get('/hero-banners/under-250/public')
        if (response.data.success && response.data.data.banners && response.data.data.banners.length > 0) {
          // Use the first banner
          setBannerImage(response.data.data.banners[0])
        } else {
          setBannerImage(null)
        }
      } catch (error) {
        console.error('Error fetching under 250 banners:', error)
        setBannerImage(null)
      } finally {
        setLoadingBanner(false)
      }
    }

    fetchBanners()
  }, [])

  // Fetch restaurants with dishes under ₹250 from backend (filtered by deliveryRange when location available)
  useEffect(() => {
    const fetchRestaurantsUnder250 = async () => {
      try {
        setLoadingRestaurants(true)
        if (!hasValidUserCoords) {
          setUnder250Restaurants([])
          return
        }

        const params = {}
        const pureVegOnlySelected =
          vegMode === true &&
          (typeof window !== "undefined" && localStorage.getItem("userVegModeOption") === "pure-veg")
        if (pureVegOnlySelected) {
          params.pureVeg = "true"
        }
        if (zoneId) params.zoneId = zoneId
        params.latitude = location.latitude
        params.longitude = location.longitude
        params.includeOfflineForSearch = "true"
        const response = await restaurantAPI.getRestaurantsUnder250(params)
        if (response.data.success && response.data.data.restaurants) {
          const restaurantsArray = response.data.data.restaurants
          const userLat = location?.latitude
          const userLng = location?.longitude
          const calculateDistance = (lat1, lng1, lat2, lng2) => {
            const R = 6371
            const dLat = (lat2 - lat1) * Math.PI / 180
            const dLng = (lng2 - lng1) * Math.PI / 180
            const a =
              Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) *
                Math.cos(lat2 * Math.PI / 180) *
                Math.sin(dLng / 2) *
                Math.sin(dLng / 2)
            const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
            return R * c
          }

          const normalized = restaurantsArray.map((restaurant) => {
            const restaurantLocation = restaurant.location
            const restaurantLat =
              restaurantLocation?.latitude ||
              (restaurantLocation?.coordinates && Array.isArray(restaurantLocation.coordinates)
                ? restaurantLocation.coordinates[1]
                : null)
            const restaurantLng =
              restaurantLocation?.longitude ||
              (restaurantLocation?.coordinates && Array.isArray(restaurantLocation.coordinates)
                ? restaurantLocation.coordinates[0]
                : null)

            let distanceInKm = null
            if (restaurant.distanceMeters != null && Number.isFinite(Number(restaurant.distanceMeters))) {
              distanceInKm = Number(restaurant.distanceMeters) / 1000
            } else if (
              userLat &&
              userLng &&
              restaurantLat &&
              restaurantLng &&
              !Number.isNaN(userLat) &&
              !Number.isNaN(userLng) &&
              !Number.isNaN(restaurantLat) &&
              !Number.isNaN(restaurantLng)
            ) {
              distanceInKm = calculateDistance(userLat, userLng, restaurantLat, restaurantLng)
            } else if (Number.isFinite(Number(restaurant.distanceInKm))) {
              distanceInKm = Number(restaurant.distanceInKm)
            } else if (restaurant.distance) {
              const match = String(restaurant.distance).match(/(\d+(\.\d+)?)/)
              distanceInKm = match ? Number(match[1]) : null
            }

            let distance = restaurant.distance || null
            if (distanceInKm != null && Number.isFinite(distanceInKm)) {
              if (distanceInKm >= 1) {
                distance = `${distanceInKm.toFixed(1)} km`
              } else {
                const distanceInMeters = Math.round(distanceInKm * 1000)
                distance = `${distanceInMeters} m`
              }
            }

            const deliveryRange =
              restaurant.deliveryRange != null && Number.isFinite(Number(restaurant.deliveryRange))
                ? Number(restaurant.deliveryRange)
                : restaurant.deliveryRangeKm != null && Number.isFinite(Number(restaurant.deliveryRangeKm))
                  ? Number(restaurant.deliveryRangeKm)
                  : null

            return {
              ...restaurant,
              distanceInKm,
              distance,
              deliveryRange,
              isActive: restaurant.isActive,
              isAcceptingOrders: restaurant.isAcceptingOrders !== false,
              openDays: restaurant.openDays,
              deliveryTimings: restaurant.deliveryTimings,
            }
          })

          setUnder250Restaurants(normalized)
        } else {
          setUnder250Restaurants([])
        }
      } catch (error) {
        console.error('Error fetching restaurants under 250:', error)
        setUnder250Restaurants([])
      } finally {
        setLoadingRestaurants(false)
      }
    }

    fetchRestaurantsUnder250()
  }, [zoneId, isOutOfService, hasValidUserCoords, location?.latitude, location?.longitude, vegMode])

  // Fetch categories from admin API
  useEffect(() => {
    const fetchCategories = async () => {
      try {
        setLoadingCategories(true)
        const response = await api.get('/categories/public')
        if (response.data.success && response.data.data.categories) {
          const adminCategories = response.data.data.categories.map(cat => ({
            id: cat.id,
            name: cat.name,
            image: cat.image || foodImages[0], // Fallback to default image if not provided
            slug: cat.slug || cat.name.toLowerCase().replace(/\s+/g, '-')
          }))
          setCategories(adminCategories)
        } else {
          // Fallback to default categories if API fails
          const defaultCategories = [
            { id: 1, name: "Biryani", image: foodImages[0] },
            { id: 2, name: "Cake", image: foodImages[1] },
            { id: 3, name: "Chhole Bhature", image: foodImages[2] },
            { id: 4, name: "Chicken Tanduri", image: foodImages[3] },
          ]
          setCategories(defaultCategories)
        }
      } catch (error) {
        console.error('Error fetching categories:', error)
        // Fallback to default categories on error
        const defaultCategories = [
          { id: 1, name: "Biryani", image: foodImages[0] },
          { id: 2, name: "Cake", image: foodImages[1] },
          { id: 3, name: "Chhole Bhature", image: foodImages[2] },
        ]
        setCategories(defaultCategories)
      } finally {
        setLoadingCategories(false)
      }
    }

    fetchCategories()
  }, [])

  // Sync quantities from cart on mount
  useEffect(() => {
    const cartQuantities = {}
    cart.forEach((item) => {
      cartQuantities[item.id] = item.quantity || 0
    })
    setQuantities(cartQuantities)
  }, [cart])

  // Helper function to update item quantity in bothlocal state and cart
  const updateItemQuantity = (item, newQuantity, event = null, restaurantName = null) => {
    // Check authentication
    if (!isModuleAuthenticated('user')) {
      toast.error(t("user.restaurantDetails.toast.loginToAddItems"))
      navigate('/user/auth/sign-in', { state: { from: location.pathname } })
      return
    }

    // CRITICAL: Check if user is in service zone
    if (isOutOfService) {
      toast.error(t("user.restaurantDetails.toast.outsideServiceZone"))
      return
    }

    // Update local state
    setQuantities((prev) => ({
      ...prev,
      [item.id]: newQuantity,
    }))

    // Find restaurant name from the item or use provided parameter
    const restaurant = restaurantName || item.restaurant || t("user.under250.title")

    // Prepare cart item with all required properties
    const cartItem = {
      id: item.id,
      name: item.name,
      price: item.price,
      image: item.image,
      restaurant: restaurant,
      description: item.description || "",
      originalPrice: item.originalPrice || item.price,
    }

    // Get source position for animation from event target
    let sourcePosition = null
    if (event) {
      let buttonElement = event.currentTarget
      if (!buttonElement && event.target) {
        buttonElement = event.target.closest('button') || event.target
      }

      if (buttonElement) {
        const rect = buttonElement.getBoundingClientRect()
        const scrollX = window.pageXOffset || window.scrollX || 0
        const scrollY = window.pageYOffset || window.scrollY || 0

        sourcePosition = {
          viewportX: rect.left + rect.width / 2,
          viewportY: rect.top + rect.height / 2,
          scrollX: scrollX,
          scrollY: scrollY,
          itemId: item.id,
        }
      }
    }

    // Update cart context
    if (newQuantity <= 0) {
      const productInfo = {
        id: item.id,
        name: item.name,
        imageUrl: item.image,
      }
      removeFromCart(item.id, sourcePosition, productInfo)
    } else {
      const existingCartItem = getCartItem(item.id)
      if (existingCartItem) {
        const productInfo = {
          id: item.id,
          name: item.name,
          imageUrl: item.image,
        }

        if (newQuantity > existingCartItem.quantity && sourcePosition) {
          addToCart(cartItem, sourcePosition)
          if (newQuantity > existingCartItem.quantity + 1) {
            updateQuantity(item.id, newQuantity)
          }
        } else if (newQuantity < existingCartItem.quantity && sourcePosition) {
          updateQuantity(item.id, newQuantity, sourcePosition, productInfo)
        } else {
          updateQuantity(item.id, newQuantity)
        }
      } else {
        addToCart(cartItem, sourcePosition)
        if (newQuantity > 1) {
          updateQuantity(item.id, newQuantity)
        }
      }
    }
  }

  const handleItemClick = (item, restaurant) => {
    if (restaurant?.isAcceptingOrders === false) {
      return
    }
    const restaurantId = restaurant?.restaurantId || restaurant?._id || restaurant?.id || null
    const dishId = item?.id || item?._id || null
    // Add restaurant info to item for display
    const itemWithRestaurant = {
      ...item,
      id: dishId,
      restaurant: restaurant.name,
      restaurantId,
      restaurantName: restaurant?.name || "",
      restaurantSlug: restaurant?.slug || restaurant?.name?.toLowerCase().replace(/\s+/g, "-") || "",
      foodType: item?.foodType || (item?.isVeg ? "Veg" : "Non-Veg"),
      description: item.description || t("user.under250.itemDescriptionFallback", {
        item: item.name,
        restaurant: restaurant.name
      }),
      customisable: item.customisable || false,
      notEligibleForCoupons: item.notEligibleForCoupons || false,
    }
    setSelectedItem(itemWithRestaurant)
    setShowItemDetail(true)
  }

  const handleBookmarkClick = (item) => {
    const restaurantId = item?.restaurantId
    const dishId = item?.id || item?._id

    if (!restaurantId || !dishId) {
      toast.error(t("user.restaurantDetails.toast.dishInfoMissing"))
      return
    }

    if (isDishFavorite(dishId, restaurantId)) {
      removeDishFavorite(dishId, restaurantId)
      toast.success(t("user.restaurantDetails.toast.dishRemoved"))
      return
    }

    addDishFavorite({
      id: dishId,
      name: item?.name || "",
      description: item?.description || "",
      price: item?.price || 0,
      originalPrice: item?.originalPrice || item?.price || 0,
      image: item?.image || "",
      restaurantId,
      restaurantName: item?.restaurantName || item?.restaurant || "",
      restaurantSlug: item?.restaurantSlug || "",
      foodType: item?.foodType || (item?.isVeg ? "Veg" : "Non-Veg"),
      isSpicy: item?.isSpicy,
      customisable: item?.customisable
    })
    toast.success(t("user.restaurantDetails.toast.dishAdded"))
  }

  // Keep out-of-service action guards unchanged, but never apply page-level grayscale styling.
  const disableUnder250Actions = isOutOfService
  const bannerImageUrl = typeof bannerImage === "string"
    ? bannerImage
    : bannerImage?.imageUrl || bannerImage?.url || bannerImage?.image || ""

  return (
    <div className="relative min-h-screen bg-white dark:bg-[#0a0a0a]">
      {/* Sticky Navbar Section - same as Home */}
      <motion.div
        className="md:hidden sticky top-0 z-50 bg-white dark:bg-[#0a0a0a]"
        initial={{ y: -100 }}
        animate={{ y: 0 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
      >
        <PageNavbar textColor="black" zIndex={50} disableLocationClickWhileLoading={false} />
      </motion.div>

      {/* Banner Section */}
      <div className="relative w-full overflow-hidden">
        <div className="relative z-10 w-full pt-0">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
            {loadingBanner ? (
              <div className="w-full rounded-2xl bg-gray-100 dark:bg-gray-900 flex items-center justify-center" style={{ minHeight: '220px' }}>
                <Loader2 className="w-8 h-8 animate-spin text-orange-500" />
              </div>
            ) : (
              <div className="relative w-full rounded-2xl overflow-hidden shadow-md border border-gray-100 dark:border-gray-800 bg-white dark:bg-[#1a1a1a]" style={{ height: '230px' }}>
                {/* Full image area */}
                <div className="relative w-full h-full overflow-hidden bg-white dark:bg-[#1a1a1a]">
                  {bannerImageUrl ? (
                    <OptimizedImage
                      src={bannerImageUrl}
                      alt={t("user.under250.bannerAlt")}
                      className="w-full h-full"
                      objectFit="cover"
                      priority={true}
                      sizes="100vw"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-green-100 to-blue-100 dark:from-green-900 dark:to-blue-900" />
                  )}

                </div>
              </div>
            )}
          </div>
        </div>

      </div>

      {/* Content Section */}
      <div className="relative max-w-7xl mx-auto px-3 sm:px-4 md:px-6 lg:px-8 xl:px-12 space-y-0 pt-5 pb-28 md:pb-16 lg:pb-20">

        <section className="space-y-1 sm:space-y-1.5">
          <div
            className="flex gap-3 sm:gap-4 md:gap-5 lg:gap-6 overflow-x-auto md:overflow-x-visible overflow-y-visible scrollbar-hide scroll-smooth px-2 sm:px-3 pt-0 pb-2 sm:pb-3 md:pb-4"
            style={{
              scrollbarWidth: "none",
              msOverflowStyle: "none",
              touchAction: "pan-x pan-y pinch-zoom",
              overflowY: "hidden",
            }}
          >
            {categories.map((category, index) => {
              const isActive = activeCategory === category.id
              const categorySlug = category.slug || category.name.toLowerCase().replace(/\s+/g, '-')
              return (
                <div key={category.id} className="flex-shrink-0">
                  <Link to={`/user/category/${categorySlug}`}>
                    <motion.div
                      className="flex flex-col items-center gap-2 w-[62px] sm:w-24 md:w-28"
                      onClick={() => setActiveCategory(category.id)}
                      whileHover={{ scale: 1.1, y: -4 }}
                      whileTap={{ scale: 0.95 }}
                      transition={{ type: "spring", stiffness: 300, damping: 20 }}
                    >
                      <div className="w-14 h-14 sm:w-20 sm:h-20 md:w-24 md:h-24 rounded-full overflow-hidden shadow-md transition-all">
                        <OptimizedImage
                          src={category.image}
                          alt={category.name}
                          className="w-full h-full bg-white rounded-full"
                          objectFit="cover"
                          sizes="(max-width: 640px) 62px, (max-width: 768px) 96px, 112px"
                          placeholder="blur"
                        />
                      </div>
                      <span className={`text-xs sm:text-sm md:text-base font-semibold text-gray-800 dark:text-gray-200 text-center pb-1 ${isActive ? 'border-b-2 border-green-600' : ''}`}>
                        {category.name.length > 7 ? `${category.name.slice(0, 7)}...` : category.name}
                      </span>
                    </motion.div>
                  </Link>
                </div>
              )
            })}
          </div>
        </section>

        <section className="py-2 sm:py-3 md:py-4">
          <div className="flex items-center gap-2 md:gap-3">
            <Button
              variant="outline"
              onClick={() => setShowSortPopup(true)}
              className="h-8 sm:h-9 md:h-10 px-3 sm:px-4 md:px-5 rounded-md flex items-center gap-2 whitespace-nowrap flex-shrink-0 font-medium transition-all bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300 text-sm md:text-base"
            >
              <ArrowDownUp className="h-4 w-4 md:h-5 md:w-5 rotate-90" />
              <span className="text-sm md:text-base font-medium">
                {selectedSort ? sortOptions.find(opt => opt.id === selectedSort)?.label : t("user.under250.sort")}
              </span>
              <ChevronDown className="h-3 w-3 md:h-4 md:w-4" />
            </Button>
            <Button
              variant="outline"
              onClick={() => setUnder30MinsFilter(!under30MinsFilter)}
              className={`h-8 sm:h-9 md:h-10 px-3 sm:px-4 md:px-5 rounded-md flex items-center gap-1.5 whitespace-nowrap flex-shrink-0 font-medium transition-all text-sm md:text-base ${under30MinsFilter
                ? 'bg-green-600 text-white border border-green-600 hover:bg-green-600/90'
                : 'bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300'
                }`}
            >
              <Timer className="h-3 w-3 sm:h-4 sm:w-4 md:h-5 md:w-5" />
              <span className="text-xs sm:text-sm md:text-base font-medium">{t("user.categoryPage.filterPills.under30mins")}</span>
            </Button>
          </div>
        </section>


        {/* Restaurant Menu Sections */}
        {loadingRestaurants ? (
          <div className="flex justify-center items-center py-12">
            <div className="text-gray-500 dark:text-gray-400">{t("user.home.loadingRestaurants")}</div>
          </div>
        ) : sortedAndFilteredRestaurants.length === 0 ? (
          <div className="flex justify-center items-center py-12">
            <div className="text-gray-500 dark:text-gray-400">
              {under250Restaurants.length === 0
                ? t("user.under250.noRestaurantsUnder250")
                : t("user.under250.noRestaurantsWithFilters")}
            </div>
          </div>
        ) : (
          sortedAndFilteredRestaurants.map((restaurant) => {
            const restaurantSlug = restaurant.slug || restaurant.name.toLowerCase().replace(/\s+/g, "-")
            const isRestaurantOffline = restaurant.isAcceptingOrders === false
            const disableRestaurantActions = disableUnder250Actions || isRestaurantOffline
            return (
              <section key={restaurant.id} className={`pt-4 sm:pt-6 md:pt-8 lg:pt-10 ${isRestaurantOffline ? "grayscale opacity-75" : ""}`}>
                {/* Restaurant Header */}
                <div className="flex items-start justify-between mb-3 md:mb-4 lg:mb-6">
                  <div className="flex-1">
                    <h3 className="text-lg sm:text-xl md:text-2xl lg:text-3xl xl:text-4xl font-bold text-gray-900 dark:text-white mb-1 md:mb-2">
                      {restaurant.name}
                    </h3>
                    {isRestaurantOffline && (
                      <p className="text-xs md:text-sm font-semibold text-gray-500 mb-1">Restaurant is offline</p>
                    )}
                    <div className="flex items-center gap-2 text-sm md:text-base lg:text-lg text-gray-500 dark:text-gray-400">
                      <Clock className="h-4 w-4 md:h-5 md:w-5 lg:h-6 lg:w-6" strokeWidth={1.5} />
                      <span className="font-medium">
                        <DynamicEtaText
                          restaurantId={restaurant.id}
                          fallback={restaurant.deliveryTime}
                        />
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end">
                    <div className="flex items-center gap-1 bg-green-800 text-white px-1 py-1 md:px-2 md:py-1.5 lg:px-3 lg:py-2 rounded-full">
                      <div className="bg-white text-green-700 px-1 py-1 md:px-1.5 md:py-1.5 lg:px-2 lg:py-2 rounded-full">
                        <Star className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 fill-green-800 text-green-800" />
                      </div>
                      <span className="text-xs md:text-sm lg:text-base font-bold">{restaurant.rating}</span>
                    </div>
                    <span className="text-xs md:text-sm lg:text-base text-gray-400 dark:text-gray-500 mt-0.5">
                      {restaurant.totalRatings > 0 ? t("user.home.byRatings", {
                      value: restaurant.totalRatings >= 1000 ? `${(restaurant.totalRatings / 1000).toFixed(1)}K+` : `${restaurant.totalRatings}+`
                    }) : ''}
                    </span>
                  </div>
                </div>

                {/* Menu Items Horizontal Scroll */}
                {restaurant.menuItems && restaurant.menuItems.length > 0 && (
                  <div className="space-y-2 md:space-y-3 lg:space-y-4">
                    <div
                      className="flex md:grid gap-3 sm:gap-4 md:gap-5 lg:gap-6 overflow-x-auto md:overflow-x-visible overflow-y-visible scrollbar-hide scroll-smooth pb-2 md:pb-0 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                      style={{
                        scrollbarWidth: "none",
                        msOverflowStyle: "none",
                        touchAction: "pan-x pan-y pinch-zoom",
                        overflowY: "hidden",
                      }}
                    >
                      {restaurant.menuItems.map((item, itemIndex) => {
                        const quantity = quantities[item.id] || 0
                        return (
                          <motion.div
                            key={item.id}
                            className="flex-shrink-0 w-[200px] sm:w-[220px] md:w-full bg-white dark:bg-[#1a1a1a] rounded-lg md:rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden cursor-pointer"
                            onClick={() => handleItemClick(item, restaurant)}
                            initial={false}
                            whileHover={{ y: -8, scale: 1.02 }}
                            style={{ boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)" }}
                          >
                            {/* Item Image */}
                            <div className="relative w-full h-32 sm:h-36 md:h-40 lg:h-48 xl:h-52 overflow-hidden">
                              <motion.div
                                className="absolute inset-0"
                                whileHover={{ scale: 1.1 }}
                                transition={{ duration: 0.5, ease: "easeOut" }}
                              >
                                <OptimizedImage
                                  src={item.image}
                                  alt={item.name}
                                  className="w-full h-full"
                                  objectFit="cover"
                                  sizes="(max-width: 640px) 200px, (max-width: 768px) 220px, 100vw"
                                  placeholder="blur"
                                  priority={itemIndex < 4}
                                />
                              </motion.div>
                              {/* Gradient Overlay on Hover */}
                              <motion.div
                                className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent"
                                initial={{ opacity: 0 }}
                                whileHover={{ opacity: 1 }}
                                transition={{ duration: 0.3 }}
                              />
                              {/* Veg Indicator */}
                              {item.isVeg && (
                                <motion.div
                                  className="absolute top-2 left-2 md:top-3 md:left-3 h-4 w-4 md:h-5 md:w-5 lg:h-6 lg:w-6 rounded border-2 border-green-600 bg-white flex items-center justify-center z-10"
                                  whileHover={{ scale: 1.2, rotate: 5 }}
                                  transition={{ duration: 0.2 }}
                                >
                                  <div className="h-2 w-2 md:h-2.5 md:w-2.5 lg:h-3 lg:w-3 rounded-full bg-green-600" />
                                </motion.div>
                              )}
                            </div>

                            {/* Item Details */}
                            <div className="p-3 md:p-4 lg:p-5">
                              <div className="flex items-center gap-1 md:gap-2 mb-1 md:mb-2 lg:mb-3">
                                {item.isVeg && (
                                  <div className="h-3 w-3 md:h-4 md:w-4 lg:h-5 lg:w-5 rounded border border-green-600 bg-green-50 dark:bg-green-900/20 flex items-center justify-center">
                                    <div className="h-1.5 w-1.5 md:h-2 md:w-2 lg:h-2.5 lg:w-2.5 rounded-full bg-green-600" />
                                  </div>
                                )}
                                <span className="text-sm md:text-base lg:text-lg font-semibold text-gray-900 dark:text-white">
                                  1 x {item.name}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <div>
                                  <p className="text-base md:text-lg lg:text-xl xl:text-2xl font-bold text-gray-900 dark:text-white">
                                    ₹{Math.round(item.price)}
                                  </p>
                                  {item.bestPrice && (
                                    <p className="text-xs md:text-sm lg:text-base text-gray-500 dark:text-gray-400">{t("user.under250.bestPrice")}</p>
                                  )}
                                </div>
                                {quantity > 0 ? (
                                  <Link to="/user/cart" onClick={(e) => e.stopPropagation()}>
                                    <Button
                                      variant={"outline"}
                                      size="sm"
                                      className="bg-green-600/10 text-green-500 border-green-500 hover:bg-green-700 hover:text-white h-7 md:h-8 lg:h-9 px-3 md:px-4 lg:px-5 text-xs md:text-sm lg:text-base"
                                    >
                                      {t("user.stickyCart.viewCart")}
                                    </Button>
                                  </Link>
                                ) : (
                                  <Button
                                    variant={"outline"}
                                    size="sm"
                                    disabled={disableRestaurantActions}
                                    className={`h-7 md:h-8 lg:h-9 px-3 md:px-4 lg:px-5 text-xs md:text-sm lg:text-base ${disableRestaurantActions
                                      ? 'bg-gray-100 dark:bg-gray-800 text-gray-400 border-gray-300 dark:border-gray-700 cursor-not-allowed opacity-50'
                                      : 'bg-green-600/10 text-green-500 border-green-500 hover:bg-green-700 hover:text-white'
                                      }`}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      if (!disableRestaurantActions) {
                                        handleItemClick(item, restaurant)
                                      }
                                    }}
                                  >
                                    {t("user.under250.add")}
                                  </Button>
                                )}
                              </div>
                            </div>
                          </motion.div>
                        )
                      })}
                    </div>

                    {/* View Full Menu Button */}
                    <Link className="flex justify-center mt-2 md:mt-3 lg:mt-4" to={`/user/restaurants/${restaurantSlug}?under250=true`}>
                      <Button
                        variant="outline"
                        className="w-min align-center text-center rounded-lg md:rounded-xl mx-auto bg-gray-50 dark:bg-[#1a1a1a] hover:bg-gray-100 dark:hover:bg-gray-800 dark:text-white text-gray-700 border-gray-200 dark:border-gray-800 h-9 md:h-10 lg:h-11 px-4 md:px-6 lg:px-8 text-sm md:text-base lg:text-lg"
                      >
                        {t("user.under250.viewFullMenu")} <ArrowRight className="h-4 w-4 md:h-5 md:w-5 lg:h-6 lg:w-6 ml-2 text-gray-700 dark:text-gray-300" />
                      </Button>
                    </Link>
                  </div>
                )}
              </section>
            )
          }))}
      </div>

      {/* Sort Popup - Bottom Sheet */}
      <AnimatePresence>
        {showSortPopup && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setShowSortPopup(false)}
              className="fixed inset-0 bg-black/50 z-100"
            />

            {/* Bottom Sheet */}
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{
                type: "spring",
                stiffness: 300,
                damping: 30
              }}
              className="fixed bottom-0 left-0 right-0 md:left-1/2 md:right-auto md:-translate-x-1/2 md:max-w-lg lg:max-w-2xl bg-white dark:bg-[#1a1a1a] rounded-t-3xl shadow-2xl z-[110] max-h-[60vh] md:max-h-[80vh] overflow-hidden flex flex-col"
            >
              {/* Drag Handle */}
              <div className="flex justify-center pt-3 pb-2">
                <div className="w-12 h-1 bg-gray-300 rounded-full" />
              </div>

              {/* Header */}
              <div className="flex items-center justify-between px-4 md:px-6 py-4 md:py-5 border-b dark:border-gray-800">
                <h2 className="text-lg md:text-xl lg:text-2xl font-bold text-gray-900 dark:text-white">{t("user.categoryPage.tabs.sortBy")}</h2>
                <button
                  onClick={handleClearAll}
                  className="text-green-600 dark:text-green-400 font-medium text-sm md:text-base"
                >
                  {t("user.categoryPage.clearAll")}
                </button>
              </div>

              {/* Content */}
              <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4 md:py-6">
                <div className="flex flex-col gap-3 md:gap-4">
                  {sortOptions.map((option) => (
                    <button
                      key={option.id || 'relevance'}
                      onClick={() => setSelectedSort(option.id)}
                      className={`px-4 md:px-5 lg:px-6 py-3 md:py-4 rounded-xl border text-left transition-colors ${selectedSort === option.id
                        ? 'border-green-600 bg-green-50 dark:bg-green-900/20'
                        : 'border-gray-200 dark:border-gray-800 hover:border-green-600'
                        }`}
                    >
                      <span className={`text-sm md:text-base lg:text-lg font-medium ${selectedSort === option.id ? 'text-green-600 dark:text-green-400' : 'text-gray-700 dark:text-gray-300'}`}>
                        {option.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Footer */}
              <div className="flex items-center gap-4 md:gap-6 px-4 md:px-6 py-4 md:py-5 border-t dark:border-gray-800 bg-white dark:bg-[#1a1a1a]">
                <button
                  onClick={() => setShowSortPopup(false)}
                  className="flex-1 py-3 md:py-4 text-center font-semibold text-gray-700 dark:text-gray-300 text-sm md:text-base"
                >
                  {t("user.categoryPage.close")}
                </button>
                <button
                  onClick={handleApply}
                  className={`flex-1 py-3 md:py-4 font-semibold rounded-xl transition-colors text-sm md:text-base ${selectedSort
                    ? 'bg-green-600 text-white hover:bg-green-700'
                    : 'bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400'
                    }`}
                >
                  {t("user.under250.apply")}
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Item Detail Popup */}
      <AnimatePresence>
        {showItemDetail && selectedItem && (
          <>
            {/* Backdrop */}
            <motion.div
              className="fixed inset-0 bg-black/40 z-[9999]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setShowItemDetail(false)}
            />

            {/* Item Detail Bottom Sheet */}
            <motion.div
              className="fixed left-0 right-0 bottom-0 md:left-1/2 md:right-auto md:-translate-x-1/2 md:max-w-2xl lg:max-w-4xl xl:max-w-5xl z-[10000] bg-white dark:bg-[#1a1a1a] rounded-t-3xl shadow-2xl max-h-[90vh] md:max-h-[85vh] flex flex-col"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ duration: 0.15, type: "spring", damping: 30, stiffness: 400 }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Close Button - Top Center Above Popup with 4px gap */}
              <div className="absolute -top-[44px] left-1/2 -translate-x-1/2 z-[10001]">
                <motion.button
                  onClick={() => setShowItemDetail(false)}
                  className="h-10 w-10 md:h-12 md:w-12 rounded-full bg-gray-800 dark:bg-gray-700 flex items-center justify-center hover:bg-gray-900 dark:hover:bg-gray-600 transition-colors shadow-lg"
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.2 }}
                >
                  <X className="h-5 w-5 md:h-6 md:w-6 text-white" />
                </motion.button>
              </div>

              {/* Image Section */}
              <div className="relative w-full h-64 md:h-80 lg:h-96 xl:h-[500px] overflow-hidden rounded-t-3xl">
                <OptimizedImage
                  src={selectedItem.image}
                  alt={selectedItem.name}
                  className="w-full h-full"
                  objectFit="cover"
                  sizes="100vw"
                  priority={true}
                  placeholder="blur"
                />
                {/* Bookmark and Share Icons Overlay */}
                <div className="absolute bottom-4 right-4 flex items-center gap-3">
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      handleBookmarkClick(selectedItem)
                    }}
                    className={`h-10 w-10 rounded-full border flex items-center justify-center transition-all duration-300 ${isDishFavorite(selectedItem.id, selectedItem.restaurantId)
                      ? "border-red-500 bg-red-50 text-red-500"
                      : "border-white bg-white/90 text-gray-600 hover:bg-white"
                      }`}
                  >
                    <Bookmark
                      className={`h-5 w-5 transition-all duration-300 ${isDishFavorite(selectedItem.id, selectedItem.restaurantId) ? "fill-red-500" : ""
                        }`}
                    />
                  </button>
                  <button className="h-10 w-10 rounded-full border border-white bg-white/90 text-gray-600 hover:bg-white flex items-center justify-center transition-colors">
                    <Share2 className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Content Section */}
              <div className="flex-1 overflow-y-auto px-4 md:px-6 lg:px-8 xl:px-10 py-4 md:py-6 lg:py-8">
                {/* Item Name and Indicator */}
                <div className="flex items-start justify-between mb-3 md:mb-4 lg:mb-6">
                  <div className="flex items-center gap-2 md:gap-3 flex-1">
                    {selectedItem.isVeg && (
                      <div className="h-5 w-5 md:h-6 md:w-6 lg:h-7 lg:w-7 rounded border-2 border-green-600 bg-green-50 dark:bg-green-900/20 flex items-center justify-center flex-shrink-0">
                        <div className="h-2.5 w-2.5 md:h-3 md:w-3 lg:h-3.5 lg:w-3.5 rounded-full bg-green-600" />
                      </div>
                    )}
                    <h2 className="text-xl md:text-2xl lg:text-3xl xl:text-4xl font-bold text-gray-900 dark:text-white">
                      {selectedItem.name}
                    </h2>
                  </div>
                  {/* Bookmark and Share Icons (Desktop) */}
                  <div className="hidden md:flex items-center gap-2 lg:gap-3">
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        handleBookmarkClick(selectedItem)
                      }}
                      className={`h-8 w-8 lg:h-10 lg:w-10 rounded-full border flex items-center justify-center transition-all duration-300 ${isDishFavorite(selectedItem.id, selectedItem.restaurantId)
                        ? "border-red-500 bg-red-50 dark:bg-red-900/20 text-red-500 dark:text-red-400"
                        : "border-gray-300 dark:border-gray-600 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300"
                        }`}
                    >
                      <Bookmark
                        className={`h-4 w-4 lg:h-5 lg:w-5 transition-all duration-300 ${isDishFavorite(selectedItem.id, selectedItem.restaurantId) ? "fill-red-500 dark:fill-red-400" : ""
                          }`}
                      />
                    </button>
                    <button className="h-8 w-8 lg:h-10 lg:w-10 rounded-full border border-gray-300 dark:border-gray-600 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 flex items-center justify-center transition-colors">
                      <Share2 className="h-4 w-4 lg:h-5 lg:w-5" />
                    </button>
                  </div>
                </div>

                {/* Description */}
                <p className="text-sm md:text-base lg:text-lg text-gray-600 dark:text-gray-400 mb-4 md:mb-6 lg:mb-8 leading-relaxed">
                  {selectedItem.description || t("user.under250.itemDescriptionFallback", {
                  item: selectedItem.name,
                  restaurant: selectedItem.restaurant || t("user.under250.title")
                })}
                </p>

                {/* Highly Reordered Progress Bar */}
                {selectedItem.customisable && (
                  <div className="flex items-center gap-2 mb-4">
                    <div className="flex-1 h-0.5 bg-gray-200 rounded-full overflow-hidden">
                      <div className="h-full bg-green-500 rounded-full" style={{ width: '50%' }} />
                    </div>
                    <span className="text-xs text-gray-600 dark:text-gray-400 font-medium whitespace-nowrap">
                      {t("user.restaurantDetails.highlyReordered")}
                    </span>
                  </div>
                )}

                {/* Not Eligible for Coupons */}
                {selectedItem.notEligibleForCoupons && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-4">
                    {t("user.restaurantDetails.notEligibleForCoupons")}
                  </p>
                )}
              </div>

              {/* Bottom Action Bar */}
              <div className="border-t dark:border-gray-800 border-gray-200 px-4 md:px-6 lg:px-8 xl:px-10 py-4 md:py-5 lg:py-6 bg-white dark:bg-[#1a1a1a]">
                <div className="flex items-center gap-4 md:gap-5 lg:gap-6">
                  {/* Quantity Selector */}
                  <div className={`flex items-center gap-3 md:gap-4 lg:gap-5 border-2 rounded-lg md:rounded-xl px-3 md:px-4 lg:px-5 h-[44px] md:h-[50px] lg:h-[56px] ${disableUnder250Actions
                    ? 'border-gray-300 dark:border-gray-700 opacity-50'
                    : 'border-gray-300 dark:border-gray-700'
                    }`}>
                    <button
                      onClick={(e) => {
                        if (!disableUnder250Actions) {
                          updateItemQuantity(selectedItem, Math.max(0, (quantities[selectedItem.id] || 0) - 1), e)
                        }
                      }}
                      disabled={(quantities[selectedItem.id] || 0) === 0 || disableUnder250Actions}
                      className={`${disableUnder250Actions
                        ? 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 disabled:text-gray-300 dark:disabled:text-gray-600 disabled:cursor-not-allowed'
                        }`}
                    >
                      <Minus className="h-5 w-5 md:h-6 md:w-6 lg:h-7 lg:w-7" />
                    </button>
                    <span className={`text-lg md:text-xl lg:text-2xl font-semibold min-w-[2rem] md:min-w-[2.5rem] lg:min-w-[3rem] text-center ${disableUnder250Actions
                      ? 'text-gray-400 dark:text-gray-600'
                      : 'text-gray-900 dark:text-white'
                      }`}>
                      {quantities[selectedItem.id] || 0}
                    </span>
                    <button
                      onClick={(e) => {
                        if (!disableUnder250Actions) {
                          updateItemQuantity(selectedItem, (quantities[selectedItem.id] || 0) + 1, e)
                        }
                      }}
                      disabled={disableUnder250Actions}
                      className={disableUnder250Actions
                        ? 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                      }
                    >
                      <Plus className="h-5 w-5 md:h-6 md:w-6 lg:h-7 lg:w-7" />
                    </button>
                  </div>

                  {/* Add Item Button */}
                  <Button
                    className={`flex-1 h-[44px] md:h-[50px] lg:h-[56px] rounded-lg md:rounded-xl font-semibold flex items-center justify-center gap-2 text-sm md:text-base lg:text-lg ${disableUnder250Actions
                      ? 'bg-gray-300 dark:bg-gray-700 text-gray-500 dark:text-gray-600 cursor-not-allowed opacity-50'
                      : 'bg-red-500 hover:bg-red-600 dark:bg-red-600 dark:hover:bg-red-700 text-white'
                      }`}
                    onClick={(e) => {
                      if (!disableUnder250Actions) {
                        updateItemQuantity(selectedItem, (quantities[selectedItem.id] || 0) + 1, e)
                        setShowItemDetail(false)
                      }
                    }}
                    disabled={disableUnder250Actions}
                  >
                    <span>{t("user.restaurantDetails.addItem")}</span>
                    <div className="flex items-center gap-1 md:gap-2">
                      {selectedItem.originalPrice && selectedItem.originalPrice > selectedItem.price && (
                        <span className="text-sm md:text-base lg:text-lg line-through text-red-200">
                          ₹{Math.round(selectedItem.originalPrice)}
                        </span>
                      )}
                      <span className="text-base md:text-lg lg:text-xl font-bold">
                        ₹{Math.round(selectedItem.price)}
                      </span>
                    </div>
                  </Button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Add to Cart Animation */}
      <AddToCartAnimation bottomOffset={86} hideWhileScrolling={true} showAfterScrollDelay={180} />
    </div>
  )
}
