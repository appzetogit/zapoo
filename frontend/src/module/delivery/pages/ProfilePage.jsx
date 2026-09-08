import { useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import Lenis from "lenis";
import { useNavigate, useLocation } from "react-router-dom";
import {
  Home,
  FileText,
  UtensilsCrossed,
  User,
  ArrowLeft,
  ArrowRight,
  Star,
  Briefcase,
  Bike,
  Headphones,
  Ticket,
  Bell,
  ChevronRight,
  IndianRupee,
  Sparkles,
  LogOut,
  Trash2,
  X,
  Trophy,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { deliveryAPI } from "@/lib/api";
import { toast } from "sonner";
import { clearModuleAuth } from "@/lib/utils/auth";
import { revokeFcmTokenOnLogout } from "@/lib/utils/fcmTokenLifecycle";
import alertSound from "@/assets/audio/alert.mp3";
import originalSound from "@/assets/audio/original.mp3";

export default function ProfilePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [animationKey, setAnimationKey] = useState(0);
  const profileRef = useRef(null);
  const navButtonsRef = useRef(null);
  const sectionsRef = useRef(null);
  const previewAudioRef = useRef(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showAlertSoundPopup, setShowAlertSoundPopup] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState("");
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [selectedAlertSound, setSelectedAlertSound] = useState(() => {
    // Load from localStorage, normalize legacy value, default to "zapoo_tone"
    const storedSound = localStorage.getItem('delivery_alert_sound');
    if (storedSound === "zomato_tone") {
      localStorage.setItem("delivery_alert_sound", "zapoo_tone");
      return "zapoo_tone";
    }
    return storedSound || "zapoo_tone";
  });

  useEffect(() => {
    // Initialize Lenis for smooth scrolling
    const lenis = new Lenis({
      duration: 1.2,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });
    function raf(time) {
      lenis.raf(time);
      requestAnimationFrame(raf);
    }
    requestAnimationFrame(raf);

    // Small delay to ensure refs are set
    const timeoutId = setTimeout(() => {
      // Reset GSAP animations
      if (profileRef.current) {
        gsap.set(profileRef.current, { opacity: 0, y: 30 });
      }
      if (navButtonsRef.current) {
        gsap.set(navButtonsRef.current, { opacity: 0, y: 30 });
      }
      if (sectionsRef.current) {
        gsap.set(sectionsRef.current, { opacity: 0, y: 30 });
      }

      // GSAP animations
      const tl = gsap.timeline();
      if (profileRef.current) {
        tl.to(profileRef.current, {
          opacity: 1,
          y: 0,
          duration: 0.6,
          ease: "power3.out",
        });
      }
      if (navButtonsRef.current) {
        tl.to(
          navButtonsRef.current,
          {
            opacity: 1,
            y: 0,
            duration: 0.6,
            ease: "power3.out",
          },
          "-=0.4"
        );
      }
      if (sectionsRef.current) {
        tl.to(
          sectionsRef.current,
          {
            opacity: 1,
            y: 0,
            duration: 0.6,
            ease: "power3.out",
          },
          "-=0.4"
        );
      }
    }, 100);

    return () => {
      lenis.destroy();
      clearTimeout(timeoutId);
    };
  }, [location.pathname, animationKey]);

  // Fetch profile data
  useEffect(() => {
    const fetchProfile = async () => {
      try {
        setLoading(true);
        const response = await deliveryAPI.getProfile();
        if (response?.data?.success && response?.data?.data?.profile) {
          const profileData = response.data.data.profile;
          setProfile(profileData);
        }
      } catch (error) {
        console.error("Error fetching profile:", error);
        toast.error("Failed to load profile data");
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  }, []);

  // Listen for refresh events from bottom navigation
  useEffect(() => {
    const handleProfileRefresh = () => {
      setAnimationKey((prev) => prev + 1);
      // Refetch profile data
      const fetchProfile = async () => {
        try {
          const response = await deliveryAPI.getProfile();
          if (response?.data?.success && response?.data?.data?.profile) {
            setProfile(response.data.data.profile);
          }
        } catch (error) {
          console.error("Error fetching profile:", error);
        }
      };
      fetchProfile();
    };
    window.addEventListener("deliveryProfileRefresh", handleProfileRefresh);
    return () => {
      window.removeEventListener("deliveryProfileRefresh", handleProfileRefresh);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current.currentTime = 0;
      }
    };
  }, []);

  const stopPreviewTone = () => {
    if (!previewAudioRef.current) return;
    previewAudioRef.current.pause();
    previewAudioRef.current.currentTime = 0;
    previewAudioRef.current = null;
  };

  const playPreviewTone = (soundFile) => {
    stopPreviewTone();
    try {
      const audio = new Audio(soundFile);
      audio.volume = 0.7;
      previewAudioRef.current = audio;
      audio.play().catch((err) => console.error("Preview audio error:", err));
    } catch (err) {
      console.error("Could not create preview audio:", err);
    }
  };

  const handleLogout = async () => {
    if (!window.confirm("Are you sure you want to logout?")) {
      return;
    }
    try {
      await revokeFcmTokenOnLogout("delivery");
      // Call logout API
      await deliveryAPI.logout();
    } catch (error) {
      console.error("Logout API error:", error);
    }

    clearModuleAuth("delivery");
    localStorage.removeItem("delivery_gig_storage");
    localStorage.removeItem("delivery_module_storage");
    localStorage.removeItem("app:isOnline");
    sessionStorage.removeItem("deliveryAuthData");

    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("delivery_")) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key));

    window.dispatchEvent(new Event("deliveryAuthChanged"));
    window.dispatchEvent(new Event("onlineStatusChanged"));
    toast.success("Logged out successfully");

    setTimeout(() => {
      navigate("/delivery/sign-in", { replace: true });
    }, 100);
  };

  const handleDeleteConfirmationChange = (event) => {
    setDeleteConfirmationText((event.target.value || "").toUpperCase());
  };

  const handleDeleteDialogOpenChange = (open) => {
    if (isDeletingAccount) return;
    setDeleteConfirmOpen(open);
    if (!open) {
      setDeleteConfirmationText("");
    }
  };

  const handleDeleteAccount = async () => {
    if (isDeletingAccount || deleteConfirmationText !== "DELETE") return;

    setIsDeletingAccount(true);
    try {
      await revokeFcmTokenOnLogout("delivery");
      await deliveryAPI.deleteAccount();

      clearModuleAuth("delivery");
      localStorage.removeItem("delivery_gig_storage");
      localStorage.removeItem("delivery_module_storage");
      localStorage.removeItem("app:isOnline");
      sessionStorage.removeItem("deliveryAuthData");

      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("delivery_")) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((key) => localStorage.removeItem(key));

      window.dispatchEvent(new Event("deliveryAuthChanged"));
      window.dispatchEvent(new Event("onlineStatusChanged"));
      toast.success("Account deleted successfully");

      setDeleteConfirmationText("");
      setDeleteConfirmOpen(false);
      navigate("/delivery/sign-in", { replace: true });
    } catch (error) {
      toast.error(error?.response?.data?.message || "Failed to delete account. Please try again.");
      setIsDeletingAccount(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 text-gray-900 font-poppins overflow-x-hidden">
      {/* Back Button and Profile Section */}
      <div ref={profileRef} className="mb-0">
        <div className="bg-white p-4 w-full shadow-sm">
          <button onClick={() => navigate(-1)} className="mb-6">
            <ArrowLeft className="w-6 h-6" />
          </button>

          <div
            onClick={() => navigate("/delivery/profile/details")}
            className="flex items-start justify-between"
          >
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-2">
                <h2 className="text-2xl md:text-3xl font-bold">
                  {loading ? "Loading..." : profile?.name || "Delivery Partner"}
                </h2>
                <ChevronRight className="w-5 h-5" />
              </div>
              <p className="text-gray-600 text-sm md:text-base mb-3">
                {profile?.deliveryId || "N/A"}
              </p>
            </div>
            <div className="relative shrink-0 ml-4">
              {profile?.profileImage?.url ? (
                <>
                  <img
                    src={profile?.profileImage?.url}
                    alt="Profile"
                    className="w-20 h-20 md:w-24 md:h-24 rounded-full object-cover border-2 border-gray-200"
                    onError={(e) => {
                      e.target.style.display = "none";
                      e.target.nextElementSibling?.classList.remove("hidden");
                    }}
                  />
                  <div className="hidden w-20 h-20 md:w-24 md:h-24 rounded-full bg-gray-300 flex items-center justify-center border-2 border-gray-200">
                    <User className="w-10 h-10 md:w-12 md:h-12 text-gray-500" />
                  </div>
                </>
              ) : (
                <div className="w-20 h-20 md:w-24 md:h-24 rounded-full bg-gray-300 flex items-center justify-center border-2 border-gray-200">
                  <User className="w-10 h-10 md:w-12 md:h-12 text-gray-500" />
                </div>
              )}
              <div className="absolute bottom-0 right-0 bg-white rounded-full p-2 border-2 border-white">
                <Briefcase className="w-4 h-4" />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="px-4 py-6 pb-24 md:pb-6">
        {/* Navigation Buttons */}
        <div ref={navButtonsRef} className="grid grid-cols-1 gap-3 mb-6">
          <button
            onClick={() => navigate("/delivery/trip-history")}
            className="bg-white rounded-lg p-4 flex flex-col items-center gap-1 hover:bg-gray-200 transition-colors"
          >
            <div className="rounded-lg p-2">
              <Bike className="w-5 h-5" />
            </div>
            <span className="text-xs font-medium">Trips history</span>
          </button>
        </div>

        {/* Sections */}
        <div ref={sectionsRef} className="space-y-4">
          {/* Support Section */}
          <div>
            <h3 className="text-base font-medium mb-3 px-1">Support</h3>
            <div className="space-y-0">
              <div className="h-px bg-gray-200"></div>
              <Card
                onClick={() => navigate("/delivery/help/tickets")}
                className="bg-white py-0 border-0 shadow-none rounded-none first:rounded-t-lg last:rounded-b-lg cursor-pointer hover:bg-gray-200 transition-colors"
              >
                <CardContent className="p-4 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Ticket className="w-5 h-5" />
                    <span className="text-sm font-medium">Support tickets</span>
                  </div>
                  <ArrowRight className="w-5 h-5 text-gray-400" />
                </CardContent>
              </Card>
            </div>
          </div>

          {/* Partner options Section */}
          <div>
            <h3 className="text-base font-medium mb-3 px-1">Partner options</h3>
            <div className="space-y-3">
              {/* Today's Earnings entry moved from home screen */}
              <Card
                onClick={() => navigate("/delivery/earnings", {
                  state: {
                    initialTab: "day"
                  }
                })}
                className="bg-white py-0 border-0 shadow-none rounded-lg cursor-pointer hover:bg-gray-200 transition-colors"
              >
                <CardContent className="p-4 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <IndianRupee className="w-5 h-5 text-emerald-600" />
                    <span className="text-sm font-medium">Today's Earnings</span>
                  </div>
                  <ArrowRight className="w-5 h-5 text-gray-400" />
                </CardContent>
              </Card>

              <Card
                onClick={() => setShowAlertSoundPopup(true)}
                className="bg-white py-0 border-0 shadow-none rounded-lg cursor-pointer hover:bg-gray-200 transition-colors"
              >
                <CardContent className="p-4 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Bell className="w-5 h-5" />
                    <span className="text-sm font-medium">Order alert sound</span>
                  </div>
                  <ArrowRight className="w-5 h-5 text-gray-400" />
                </CardContent>
              </Card>

              <Card
                onClick={() => navigate("/delivery/challenges")}
                className="bg-white py-0 border-0 shadow-none rounded-lg cursor-pointer hover:bg-gray-200 transition-colors"
              >
                <CardContent className="p-4 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Trophy className="w-5 h-5 text-purple-600" />
                    <span className="text-sm font-medium">Earnings Challenges</span>
                  </div>
                  <ArrowRight className="w-5 h-5 text-gray-400" />
                </CardContent>
              </Card>
            </div>
          </div>

          {/* Logout Section */}
          <div className="pt-4">
            <Card
              onClick={handleLogout}
              className="bg-white py-0 border-0 shadow-none rounded-lg cursor-pointer hover:bg-gray-200 transition-colors"
            >
              <CardContent className="p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <LogOut className="w-5 h-5 text-[#DC2626]" />
                  <span className="text-sm font-medium text-[#DC2626]">Log out</span>
                </div>
                <ArrowRight className="w-5 h-5 text-gray-400" />
              </CardContent>
            </Card>
            <Card
              onClick={() => handleDeleteDialogOpenChange(true)}
              className="mt-3 bg-white py-0 border-0 shadow-none rounded-lg cursor-pointer hover:bg-red-50 transition-colors"
            >
              <CardContent className="p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Trash2 className="w-5 h-5 text-[#DC2626]" />
                  <span className="text-sm font-medium text-[#DC2626]">Delete Account</span>
                </div>
                <ArrowRight className="w-5 h-5 text-gray-400" />
              </CardContent>
            </Card>
          </div>
        </div>
      </div>

      <Dialog open={deleteConfirmOpen} onOpenChange={handleDeleteDialogOpenChange}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-sm rounded-2xl p-4 sm:p-5 [&>button]:hidden">
          <DialogHeader className="space-y-2 text-center">
            <DialogTitle className="text-base sm:text-lg font-bold text-red-600">Delete Your Account?</DialogTitle>
            <DialogDescription className="text-sm leading-5 text-gray-600">
              Are you sure you want to delete your account? All your data will be permanently lost. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Type DELETE to confirm"
            value={deleteConfirmationText}
            onChange={handleDeleteConfirmationChange}
            disabled={isDeletingAccount}
            className="h-11 mt-2"
          />
          <DialogFooter className="mt-4 flex-col gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleDeleteDialogOpenChange(false)}
              disabled={isDeletingAccount}
              className="h-11 w-full"
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="h-11 w-full bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
              onClick={handleDeleteAccount}
              disabled={isDeletingAccount || deleteConfirmationText !== "DELETE"}
            >
              {isDeletingAccount ? "Deleting..." : "Delete Account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Order Alert Sound Popup */}
      {showAlertSoundPopup && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end justify-center">
          <div className="bg-white w-full max-w-md rounded-t-2xl shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="flex items-center justify-between p-4 border-b border-gray-200">
              <h3 className="text-lg font-semibold">Order alert sound</h3>
              <button
                onClick={() => {
                  stopPreviewTone();
                  setShowAlertSoundPopup(false);
                }}
                className="p-1 hover:bg-gray-100 rounded-full transition-colors"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>

            <div className="p-4">
              <div className="space-y-4">
                <label className="flex items-center justify-between p-3 cursor-pointer hover:bg-gray-50 rounded-lg transition-colors">
                  <span className="text-base font-medium">Original</span>
                  <input
                    type="radio"
                    name="alertSound"
                    value="original"
                    checked={selectedAlertSound === "original"}
                    onChange={(e) => {
                      setSelectedAlertSound(e.target.value);
                      localStorage.setItem("delivery_alert_sound", e.target.value);
                      playPreviewTone(originalSound);
                    }}
                    className="w-5 h-5 text-[#DC2626] focus:ring-2 focus:ring-[#DC2626]"
                  />
                </label>

                <label className="flex items-center justify-between p-3 cursor-pointer hover:bg-gray-50 rounded-lg transition-colors">
                  <span className="text-base font-medium">Zapoo Tone</span>
                  <input
                    type="radio"
                    name="alertSound"
                    value="zapoo_tone"
                    checked={selectedAlertSound === "zapoo_tone"}
                    onChange={(e) => {
                      setSelectedAlertSound(e.target.value);
                      localStorage.setItem("delivery_alert_sound", e.target.value);
                      playPreviewTone(alertSound);
                    }}
                    className="w-5 h-5 text-[#DC2626] focus:ring-2 focus:ring-[#DC2626]"
                  />
                </label>
              </div>
            </div>

            <div className="p-4 border-t border-gray-200">
              <button
                onClick={() => {
                  stopPreviewTone();
                  setShowAlertSoundPopup(false);
                }}
                className="w-full bg-[#DC2626] text-white py-3 rounded-lg font-semibold hover:bg-[#B91C1C] transition-colors"
              >
                Ok
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
