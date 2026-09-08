import { useState, useEffect, useRef } from "react"
import { useNavigate } from "react-router-dom"
import Lenis from "lenis"
import { useTranslation } from "react-i18next"
import {
  ArrowLeft,
  User,
  Edit,
  Trash2,
  Upload,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { restaurantAPI } from "@/lib/api"
import OptimizedImage from "@/components/OptimizedImage"
import { clearModuleAuth } from "@/lib/utils/auth"
import { firebaseAuth } from "@/lib/firebase"
import { revokeFcmTokenOnLogout } from "@/lib/utils/fcmTokenLifecycle"

const STORAGE_KEY = "restaurant_owner_contact"

const isFlutterInAppWebViewAvailable = () =>
  typeof window !== "undefined" &&
  typeof window.flutter_inappwebview?.callHandler === "function"

const flutterBase64ToFile = (result, fallbackName) => {
  if (!result || result.success === false || !result.base64) return null

  let base64Data = String(result.base64)
  if (base64Data.includes(",")) {
    base64Data = base64Data.split(",")[1]
  }

  const byteCharacters = atob(base64Data)
  const byteNumbers = new Array(byteCharacters.length)
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i)
  }
  const byteArray = new Uint8Array(byteNumbers)
  const mimeType = result.mimeType || "image/jpeg"
  const blob = new Blob([byteArray], { type: mimeType })
  return new File([blob], result.fileName || fallbackName, { type: mimeType })
}

export default function EditOwner() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [errors, setErrors] = useState({
    name: "",
    phone: "",
    email: "",
  })
  const [ownerData, setOwnerData] = useState({
    name: "",
    phone: "",
    email: "",
    photo: null
  })
  
  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    email: "",
    photo: null
  })
  const [hasChanges, setHasChanges] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [profileImageFile, setProfileImageFile] = useState(null)
  const fileInputRef = useRef(null)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  // Lenis smooth scrolling
  useEffect(() => {
    const lenis = new Lenis({
      duration: 1.2,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    })

    function raf(time) {
      lenis.raf(time)
      requestAnimationFrame(raf)
    }

    requestAnimationFrame(raf)

    return () => {
      lenis.destroy()
    }
  }, [])

  // Fetch restaurant data from backend on mount
  useEffect(() => {
    const fetchRestaurantData = async () => {
      try {
        setLoading(true)
        const response = await restaurantAPI.getCurrentRestaurant()
        const data = response?.data?.data?.restaurant || response?.data?.restaurant
        if (data) {
          const ownerDataFromBackend = {
            name: data.ownerName || data.name || "",
            phone: data.ownerPhone || data.primaryContactNumber || data.phone || "",
            email: data.ownerEmail || data.email || "",
            photo: data.profileImage?.url || null
          }
          setOwnerData(ownerDataFromBackend)
          setFormData(ownerDataFromBackend)
        }
      } catch (error) {
        // Only log error if it's not a network/timeout error (backend might be down/slow)
        if (error.code !== 'ERR_NETWORK' && error.code !== 'ECONNABORTED' && !error.message?.includes('timeout')) {
          console.error("Error fetching restaurant data:", error)
        }
        // Fallback to localStorage
        try {
          const saved = localStorage.getItem(STORAGE_KEY)
          if (saved) {
            const parsed = JSON.parse(saved)
            setOwnerData(parsed)
            setFormData(parsed)
          }
        } catch (e) {
          console.error("Error loading owner data from localStorage:", e)
        }
      } finally {
        setLoading(false)
      }
    }

    fetchRestaurantData()
  }, [])

  // Check for changes
  useEffect(() => {
    const changed = 
      formData.name !== ownerData.name ||
      formData.phone !== ownerData.phone ||
      formData.email !== ownerData.email ||
      profileImageFile !== null
    setHasChanges(changed)
  }, [formData.name, formData.phone, formData.email, ownerData.name, ownerData.phone, ownerData.email, profileImageFile])

  const handleInputChange = (field, value) => {
    const nextValue = field === "phone" ? value.replace(/\D/g, "").slice(0, 10) : value
    setFormData(prev => ({
      ...prev,
      [field]: nextValue
    }))
    validateField(field, nextValue)
  }

  const validateField = (field, value) => {
    let message = ""
    const trimmed = String(value || "").trim()

    if (field === "name") {
      if (!trimmed) {
        message = t("restaurant.editOwner.validation.nameRequired", { defaultValue: "Name is required" })
      } else if (trimmed.length < 2) {
        message = t("restaurant.editOwner.validation.nameMinLength", { defaultValue: "Name must be at least 2 characters" })
      } else if (!/^[A-Za-z\s.'-]+$/.test(trimmed)) {
        message = t("restaurant.editOwner.validation.nameInvalid", { defaultValue: "Name can contain letters and spaces only" })
      }
    }

    if (field === "phone") {
      if (!trimmed) {
        message = t("restaurant.editOwner.validation.phoneRequired", { defaultValue: "Phone number is required" })
      } else if (!/^\d+$/.test(trimmed)) {
        message = t("restaurant.editOwner.validation.phoneDigitsOnly", { defaultValue: "Phone number must contain digits only" })
      } else if (trimmed.length !== 10) {
        message = t("restaurant.editOwner.validation.phoneLength", { defaultValue: "Phone number must be exactly 10 digits" })
      } else if (!/^[6-9]\d{9}$/.test(trimmed)) {
        message = t("restaurant.editOwner.validation.phoneInvalid", { defaultValue: "Enter a valid Indian mobile number" })
      }
    }

    if (field === "email") {
      if (!trimmed) {
        message = t("restaurant.editOwner.validation.emailRequired", { defaultValue: "Email is required" })
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        message = t("restaurant.editOwner.validation.emailInvalid", { defaultValue: "Enter a valid email address" })
      }
    }

    setErrors(prev => ({
      ...prev,
      [field]: message,
    }))
    return !message
  }

  const handlePhotoChange = (event) => {
    const file = event.target.files?.[0]
    if (file) {
      setProfileImageFile(file)
      const reader = new FileReader()
      reader.onload = (e) => {
        const photoData = e.target?.result
        setFormData(prev => ({
          ...prev,
          photo: photoData
        }))
      }
      reader.readAsDataURL(file)
    }
  }

  const capturePhotoFromFlutter = async (source) => {
    if (!isFlutterInAppWebViewAvailable()) return false

    try {
      const result = await window.flutter_inappwebview.callHandler(
        source === "camera" ? "openCamera" : "openGallery",
        {
          source,
          accept: "image/*",
          multiple: false,
          quality: 0.8,
        }
      )

      if (!result || result.success === false) return false

      let file = null
      if (result.file) {
        file = result.file
      } else if (result.base64) {
        file = flutterBase64ToFile(result, `owner-photo-${Date.now()}.jpg`)
      }

      if (file) {
        setProfileImageFile(file)
        const reader = new FileReader()
        reader.onload = (e) => {
          const photoData = e.target?.result
          setFormData(prev => ({
            ...prev,
            photo: photoData
          }))
        }
        reader.readAsDataURL(file)
        return true
      }

      return false
    } catch (error) {
      console.error(`Error capturing owner photo from Flutter ${source}:`, error)
      return false
    }
  }

  const handleSave = async () => {
    const isNameValid = validateField("name", formData.name)
    const isPhoneValid = validateField("phone", formData.phone)
    const isEmailValid = validateField("email", formData.email)

    if (!isNameValid || !isPhoneValid || !isEmailValid) {
      return
    }

    try {
      setSaving(true)

      // First, upload profile image if changed
      if (profileImageFile) {
        try {
          const imageResponse = await restaurantAPI.uploadProfileImage(profileImageFile)
          const imageData = imageResponse?.data?.data?.image || imageResponse?.data?.image
          if (imageData?.url) {
            formData.photo = imageData.url
          }
        } catch (error) {
          console.error("Error uploading profile image:", error)
          alert(t("restaurant.editOwner.alerts.uploadImageFailed"))
          setSaving(false)
          return
        }
      }

      // Update owner details in backend
      const updatePayload = {
        // Keep restaurant public identity/contact in sync with contact-details edits
        // so user app reflects latest values immediately.
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        email: formData.email.trim(),
        primaryContactNumber: formData.phone.trim(),
        ownerName: formData.name.trim(),
        ownerEmail: formData.email.trim(),
        ownerPhone: formData.phone.trim(),
      }

      // If profile image was uploaded, include it
      if (profileImageFile && formData.photo) {
        // Extract publicId from the uploaded image response if available
        // For now, we'll let the backend handle it via the profileImage field
        // The uploadProfileImage already updates it, so we might not need to send it again
      }

      const response = await restaurantAPI.updateProfile(updatePayload)
      
      if (response?.data?.success) {
        // Save to localStorage as backup
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(formData))
        } catch (e) {
          console.error("Error saving to localStorage:", e)
        }
        
        // Dispatch event to notify parent page
        window.dispatchEvent(new Event("ownerDataUpdated"))
        
        // Update local state
        setOwnerData({ ...formData })
        setProfileImageFile(null)
        setHasChanges(false)
        
        // Navigate back
        navigate(-1)
      } else {
        throw new Error(t("restaurant.editOwner.alerts.invalidServerResponse"))
      }
    } catch (error) {
      console.error("Error saving owner data:", error)
      alert(t("restaurant.editOwner.alerts.saveFailed", {
        message: error.response?.data?.message || error.message || t("restaurant.editOwner.alerts.tryAgain")
      }))
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteAccount = async () => {
    if (isDeleting) return // Prevent multiple clicks
    
    setIsDeleting(true)
    
    try {
      // Call backend API to delete the account
      await revokeFcmTokenOnLogout("restaurant")
      await restaurantAPI.deleteAccount()
      
      // Sign out from Firebase if restaurant logged in via Google
      try {
        const { signOut } = await import("firebase/auth")
        const currentUser = firebaseAuth.currentUser
        if (currentUser) {
          await signOut(firebaseAuth)
        }
      } catch (firebaseError) {
        // Continue even if Firebase logout fails
        console.warn("Firebase logout failed, continuing with cleanup:", firebaseError)
      }

      // Clear restaurant module authentication data
      clearModuleAuth("restaurant")
      
      // Clear all restaurant-related localStorage data
      localStorage.removeItem(STORAGE_KEY)
      localStorage.removeItem("restaurant_onboarding")
      localStorage.removeItem("restaurant_accessToken")
      localStorage.removeItem("restaurant_authenticated")
      localStorage.removeItem("restaurant_user")
      localStorage.removeItem("restaurant_invited_users")
      
      // Clear sessionStorage
      sessionStorage.removeItem("restaurantAuthData")
      
      // Dispatch auth change event to notify other components
      window.dispatchEvent(new Event("restaurantAuthChanged"))
      
      setShowDeleteDialog(false)
      
      // Navigate to welcome page
      setTimeout(() => {
        navigate("/restaurant/welcome", { replace: true })
      }, 300)
    } catch (error) {
      console.error("Error deleting account:", error)
      alert(t("restaurant.editOwner.alerts.deleteFailed", {
        message: error.response?.data?.message || error.message || t("restaurant.editOwner.alerts.tryAgain")
      }))
      setIsDeleting(false)
    }
  }

  return (
    <div className="min-h-screen bg-white overflow-x-hidden">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 py-3 sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors"
            aria-label={t("restaurant.editOwner.aria.goBack")}
          >
            <ArrowLeft className="w-6 h-6 text-gray-900" />
          </button>
          <h1 className="text-lg font-bold text-gray-900">{t("restaurant.editOwner.title")}</h1>
        </div>
      </div>

      {/* Content */}
      <div className="px-4 py-6 space-y-6">
        {/* Profile Photo Section */}
        <div className="flex flex-col items-center gap-3">
          <div className="relative">
            <div className="w-24 h-24 bg-gray-200 rounded-full flex items-center justify-center overflow-hidden">
              {loading ? (
                <User className="w-12 h-12 text-gray-500" />
              ) : formData.photo ? (
                <OptimizedImage
                  src={formData.photo}
                  alt={t("restaurant.editOwner.aria.ownerProfile")}
                  className="w-full h-full object-cover"
                />
              ) : (
                <User className="w-12 h-12 text-gray-500" />
              )}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={async () => {
                if (isFlutterInAppWebViewAvailable()) {
                  const picked = await capturePhotoFromFlutter("gallery")
                  if (picked) return
                }
                fileInputRef.current?.click()
              }}
              disabled={loading || saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 text-blue-600 text-sm font-normal hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Upload className="w-4 h-4" />
              <span>{t("restaurant.editOwner.actions.editPhoto")}</span>
            </button>
            <button
              onClick={async () => {
                if (isFlutterInAppWebViewAvailable()) {
                  const picked = await capturePhotoFromFlutter("camera")
                  if (picked) return
                }
                fileInputRef.current?.click()
              }}
              disabled={loading || saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-black text-white text-sm font-normal hover:bg-gray-900 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span>{t("restaurant.editOwner.actions.takePhoto", { defaultValue: "Take photo" })}</span>
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handlePhotoChange}
            disabled={loading || saving}
          />
        </div>

        {/* Editable Fields */}
        <div className="space-y-4">
          {/* Name Field */}
          <div>
            <label className="text-sm font-medium text-gray-700 mb-2 block">{t("restaurant.editOwner.fields.name")}</label>
            <div className="relative">
              <Input
                type="text"
                value={loading ? t("restaurant.editOwner.common.loading") : formData.name}
                onChange={(e) => handleInputChange("name", e.target.value)}
                placeholder={t("restaurant.editOwner.placeholders.name")}
                className={`w-full pr-10 ${errors.name ? "border-red-500 focus-visible:ring-red-500" : ""}`}
                disabled={loading || saving}
              />
              <Edit className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-blue-600" />
            </div>
            {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name}</p>}
          </div>

          {/* Phone Number Field */}
          <div>
            <label className="text-sm font-medium text-gray-700 mb-2 block">{t("restaurant.editOwner.fields.phone")}</label>
            <div className="relative">
              <Input
                type="tel"
                value={loading ? t("restaurant.editOwner.common.loading") : formData.phone}
                onChange={(e) => handleInputChange("phone", e.target.value)}
                placeholder={t("restaurant.editOwner.placeholders.phone")}
                className={`w-full pr-10 focus-visible:border-black focus-visible:ring-0 ${errors.phone ? "border-red-500 focus-visible:ring-red-500 focus-visible:border-red-500" : ""}`}
                disabled={loading || saving}
                maxLength={10}
              />
              <Edit className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-blue-600" />
            </div>
            {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone}</p>}
          </div>

          {/* Email Field */}
          <div>
            <label className="text-sm font-medium text-gray-700 mb-2 block">{t("restaurant.editOwner.fields.email")}</label>
            <div className="relative">
              <Input
                type="email"
                value={loading ? t("restaurant.editOwner.common.loading") : formData.email}
                onChange={(e) => handleInputChange("email", e.target.value)}
                placeholder={t("restaurant.editOwner.placeholders.email")}
                className={`w-full pr-10 focus-visible:border-black focus-visible:ring-0 ${errors.email ? "border-red-500 focus-visible:ring-red-500 focus-visible:border-red-500" : ""}`}
                disabled={loading || saving}
              />
              <Edit className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-blue-600" />
            </div>
            {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email}</p>}
          </div>
        </div>

        {/* Delete Account Section */}
        <div className="pt-4">
          <button
            onClick={() => setShowDeleteDialog(true)}
            className="flex items-center gap-2 text-red-600 hover:text-red-700 transition-colors"
          >
            <Trash2 className="w-5 h-5" />
            <span className="text-sm font-normal">{t("restaurant.editOwner.actions.deleteAccount")}</span>
          </button>
        </div>
      </div>

      {/* Delete Account Confirmation Dialog */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent className="sm:max-w-md p-4 w-[90%]">
          <DialogHeader className="text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
              <span className="text-2xl leading-none text-red-600">!</span>
            </div>
            <DialogTitle className="text-base font-semibold text-gray-900 text-center">
              {t("restaurant.editOwner.deleteDialog.title")}
            </DialogTitle>
            <DialogDescription className="mt-2 text-sm text-gray-600">
              {t("restaurant.editOwner.deleteDialog.description")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex flex-col gap-2 sm:flex-col">
            <Button
              onClick={handleDeleteAccount}
              disabled={isDeleting}
              className="w-full bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isDeleting ? t("restaurant.editOwner.actions.deleting") : t("restaurant.editOwner.actions.confirm")}
            </Button>
            <Button
              variant="outline"
              onClick={() => setShowDeleteDialog(false)}
              disabled={isDeleting}
              className="w-full disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {t("restaurant.editOwner.actions.cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Save Button - Fixed at bottom */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4 z-40">
        <Button
          onClick={handleSave}
          disabled={!hasChanges || loading || saving || Boolean(errors.name || errors.phone || errors.email)}
          className={`w-full py-3 ${
            hasChanges && !loading && !saving && !Boolean(errors.name || errors.phone || errors.email)
              ? "bg-black hover:bg-gray-900 text-white" 
              : "bg-gray-200 text-gray-500 cursor-not-allowed"
          } transition-colors`}
        >
          {saving ? t("restaurant.editOwner.actions.saving") : t("restaurant.editOwner.actions.save")}
        </Button>
      </div>
    </div>
  )
}
