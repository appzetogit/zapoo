import { useState, useEffect } from "react"
import { Link, useNavigate } from "react-router-dom"
import { ArrowLeft, Star, Clock, Bookmark, BadgePercent, Trophy, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import api, { heroBannerAPI } from "@/lib/api"
import { useLocation } from "../hooks/useLocation"
import { useZone } from "../hooks/useZone"
import { toast } from "sonner"
import DynamicEtaText from "../components/DynamicEtaText"
import { useTranslation } from "react-i18next"
import FeaturedStyleRestaurantCard from "../components/FeaturedStyleRestaurantCard";
import { useProfile } from "../context/ProfileContext";

import top10Banner from "@/assets/top10pagebanner.png";

export default function Top10() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { location } = useLocation();
  const { zoneId, isOutOfService } = useZone(location);
  const { addFavorite, removeFavorite, isFavorite } = useProfile();
  const [top10Restaurants, setTop10Restaurants] = useState([]);
  const [recommendedPreviewByRestaurantId, setRecommendedPreviewByRestaurantId] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const getImageUrl = (value) => {
    if (!value) return "";
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "object") {
      if (typeof value.url === "string" && value.url.trim()) return value.url;
      if (typeof value.secure_url === "string" && value.secure_url.trim()) return value.secure_url;
      if (typeof value.image === "string" && value.image.trim()) return value.image;
    }
    return "";
  };

  const getRestaurantImages = (restaurant) => {
    if (!restaurant) return [];
    const candidates = [
      ...(Array.isArray(restaurant.coverImages) ? restaurant.coverImages : []),
      ...(Array.isArray(restaurant.images) ? restaurant.images : []),
      ...(Array.isArray(restaurant.menuImages) ? restaurant.menuImages : []),
      restaurant.coverImage,
      restaurant.profileImage,
      restaurant.image,
      restaurant.logo,
      restaurant.onboarding?.step2?.coverImage,
      restaurant.onboarding?.step2?.profileImage,
      restaurant.onboarding?.step3?.images,
    ];

    return candidates
      .flatMap((item) => (Array.isArray(item) ? item : [item]))
      .map(getImageUrl)
      .filter(Boolean);
  };

  const getRestaurantImageUrl = (restaurant) => getRestaurantImages(restaurant)[0] || "";

  useEffect(() => {
    const fetchTop10Restaurants = async () => {
      try {
        const hasCoords = location?.latitude != null && location?.longitude != null;
        if (!hasCoords) {
          setLoading(true);
          setError(null);
          setTop10Restaurants([]);
          return;
        }
        if (isOutOfService) {
          setTop10Restaurants([]);
          setError(null);
          setLoading(false);
          return;
        }
        setLoading(true);
        setError(null);
        const params = {};
        if (zoneId) params.zoneId = zoneId;
        params.latitude = location.latitude;
        params.longitude = location.longitude;
        const response = await heroBannerAPI.getTop10Restaurants(params);
        const data = response?.data?.data;

        if (data && data.restaurants) {
          setTop10Restaurants(data.restaurants);
        } else {
          setTop10Restaurants([]);
        }
      } catch (err) {
        console.error("Error fetching Top Restaurants:", err);
        const errorMessage = err?.response?.data?.message || err?.message || t("user.top10.errorFallback");
        setError(errorMessage);
        toast.error(errorMessage);
        setTop10Restaurants([]);
      } finally {
        setLoading(false);
      }
    };

    fetchTop10Restaurants();
  }, [location?.latitude, location?.longitude, zoneId, isOutOfService]);

  useEffect(() => {
    const ids = (top10Restaurants || [])
      .map((r) => String(r?._id || r?.id || ""))
      .filter((id) => id && id.length === 24);
    const uniqueIds = [...new Set(ids)].slice(0, 60);
    if (uniqueIds.length === 0) {
      setRecommendedPreviewByRestaurantId({});
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await api.post("/restaurant/recommended-preview", {
          restaurantIds: uniqueIds,
        });
        const previews = res?.data?.data?.previews || {};
        if (!cancelled) setRecommendedPreviewByRestaurantId(previews);
      } catch (_) {
        if (!cancelled) setRecommendedPreviewByRestaurantId({});
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [top10Restaurants]);

  const toggleFavorite = (_id, restaurant) => {
    const restaurantSlug = restaurant?.slug || restaurant?.name?.toLowerCase().replace(/\s+/g, "-") || "";
    if (!restaurantSlug) return;

    if (isFavorite(restaurantSlug)) {
      removeFavorite(restaurantSlug);
      return;
    }

    addFavorite({
      slug: restaurantSlug,
      name: restaurant?.name || "",
      cuisine: restaurant?.cuisine || (Array.isArray(restaurant?.cuisines) ? restaurant.cuisines.join(", ") : ""),
      rating: Number(restaurant?.rating) || 0,
      deliveryTime: restaurant?.deliveryTime || restaurant?.estimatedDeliveryTime || "",
      distance: restaurant?.distance || "",
      priceRange: restaurant?.priceRange || restaurant?.price || "",
      image: getRestaurantImageUrl(restaurant)
    });
  };

  return (
    <div className="min-h-screen bg-white dark:bg-[#0a0a0a]">
      <div className="relative w-full overflow-hidden min-h-[25vh] md:min-h-[30vh]">
        <button
          onClick={() => navigate(-1)}
          className="absolute top-4 left-4 md:top-6 md:left-6 z-20 w-10 h-10 md:w-12 md:h-12 bg-gray-800/60 backdrop-blur-sm rounded-full flex items-center justify-center hover:bg-gray-800/80 transition-colors"
        >
          <ArrowLeft className="h-5 w-5 md:h-6 md:w-6 text-white" />
        </button>
        <div className="absolute inset-0 z-0">
          <img src={top10Banner} alt={t("user.top10.title")} className="w-full h-full object-cover" />
        </div>
      </div>

      <div className="px-4 sm:px-6 md:px-8 lg:px-10 py-6 md:py-8 lg:py-10 space-y-4 md:space-y-6">
        <div className="max-w-7xl mx-auto space-y-4 md:space-y-6">
          <div className="mb-2">
            <div className="flex items-center gap-2 mb-1">
              <Trophy className="h-6 w-6 text-yellow-500 fill-yellow-500" />
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-gray-100">{t("user.top10.title")}</h1>
            </div>
            <p className="text-sm text-gray-500 dark:text-gray-400">{t("user.top10.subtitle")}</p>
          </div>

          {loading && (
            <div className="flex flex-col items-center justify-center py-20">
              <Loader2 className="h-10 w-10 animate-spin text-gray-400" />
              <p className="mt-4 text-gray-500 dark:text-gray-400">{t("user.top10.loading")}</p>
            </div>
          )}

          {error && !loading && (
            <div className="flex flex-col items-center justify-center py-20">
              <p className="text-red-500 dark:text-red-400 text-center">{error}</p>
              <Button onClick={() => window.location.reload()} className="mt-4">
                {t("user.top10.retry")}
              </Button>
            </div>
          )}

          {!loading && !error && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
              {top10Restaurants.length === 0 ? (
                <div className="col-span-full text-center py-12">
                  <p className="text-gray-500 dark:text-gray-400">{t("user.top10.empty")}</p>
                </div>
              ) : (
                top10Restaurants.map((restaurant, index) => {
                  const restaurantId = restaurant._id || restaurant.restaurantId || restaurant.id;
                  const restaurantSlug = restaurant.slug || restaurant.name?.toLowerCase().replace(/\s+/g, "-") || "";
                  const favorite = isFavorite(restaurantSlug);
                  const restaurantImages = getRestaurantImages(restaurant);
                  const normalizedRecommendedItems = (recommendedPreviewByRestaurantId[String(restaurantId)] || [])
                    .map((item) => ({
                      ...item,
                      image: getImageUrl(item?.image) || "",
                    }))
                    .filter((item) => Boolean(item?.image));
                  const restaurantForCard = {
                    ...restaurant,
                    // Top-10 should render slider from recommended items (Home featured style).
                    // Keep restaurant image only as final fallback when recommended data is unavailable.
                    images: normalizedRecommendedItems.length > 0 ? [] : restaurantImages,
                    image: normalizedRecommendedItems.length > 0 ? "" : restaurantImages[0] || restaurant.image || "",
                    profileImage: getImageUrl(restaurant.profileImage) || restaurant.profileImage,
                  };

                  return (
                    <FeaturedStyleRestaurantCard
                      key={restaurantId}
                      restaurant={restaurantForCard}
                      recommendedItems={normalizedRecommendedItems}
                      priority={index < 3}
                      favorite={favorite}
                      onToggleFavorite={toggleFavorite}
                    />
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
