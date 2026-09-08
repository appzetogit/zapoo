import { useState, useEffect } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { motion, AnimatePresence } from "framer-motion"
import Lenis from "lenis"
import { useTranslation } from "react-i18next"
import {
  ArrowLeft,
  Mail,
  CheckCircle2,
  Upload,
  ImageIcon,
  X,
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

export default function InviteUser() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const roleFromUrl = searchParams.get("role") || "staff"
  // Ensure role is not "owner" - default to "staff" if owner is provided
  const validRole = roleFromUrl === "owner" ? "staff" : (roleFromUrl === "manager" ? "manager" : "staff")
  
  const countryCode = "+91"
  const [phoneNumber, setPhoneNumber] = useState("")
  const [email, setEmail] = useState("")
  const [selectedRole, setSelectedRole] = useState(validRole)
  const [phoneError, setPhoneError] = useState("")
  const [emailError, setEmailError] = useState("")
  const [name, setName] = useState("")
  const [nameError, setNameError] = useState("")
  const [showUserAddedDialog, setShowUserAddedDialog] = useState(false)
  const [addMethod, setAddMethod] = useState("phone") // "phone" or "email"
  const [photo, setPhoto] = useState(null)
  const [photoPreview, setPhotoPreview] = useState(null)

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

  // Phone number validation
  const validatePhone = (phone) => {
    if (!phone.trim()) {
      setPhoneError(t("restaurant.inviteUser.validation.phoneRequired"))
      return false
    }
    // Remove any non-digit characters for validation
    const digitsOnly = phone.replace(/\D/g, "")
    if (digitsOnly.length < 10) {
      setPhoneError(t("restaurant.inviteUser.validation.phoneMinLength"))
      return false
    }
    if (digitsOnly.length > 10) {
      setPhoneError(t("restaurant.inviteUser.validation.phoneMaxLength"))
      return false
    }
    setPhoneError("")
    return true
  }

  // Email validation
  const validateEmail = (email) => {
    if (!email.trim()) {
      setEmailError(t("restaurant.inviteUser.validation.emailRequired"))
      return false
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(email)) {
      setEmailError(t("restaurant.inviteUser.validation.emailInvalid"))
      return false
    }
    setEmailError("")
    return true
  }

  const handlePhoneChange = (e) => {
    const value = e.target.value.replace(/\D/g, "").slice(0, 10) // Only allow up to 10 digits
    setPhoneNumber(value)
    if (value) {
      validatePhone(value)
    } else {
      setPhoneError("")
    }
  }

  const handleEmailChange = (e) => {
    const value = e.target.value
    setEmail(value)
    if (value) {
      validateEmail(value)
    } else {
      setEmailError("")
    }
  }

  // Name validation
  const validateName = (name) => {
    if (!name.trim()) {
      setNameError(t("restaurant.inviteUser.validation.nameRequired"))
      return false
    }
    if (name.trim().length < 2) {
      setNameError(t("restaurant.inviteUser.validation.nameMinLength"))
      return false
    }
    setNameError("")
    return true
  }

  const handleNameChange = (e) => {
    const value = e.target.value
    setName(value)
    if (value) {
      validateName(value)
    } else {
      setNameError("")
    }
  }

  const handlePhotoChange = (e) => {
    const file = e.target.files?.[0]
    if (file) {
      setPhoto(file)
      // Create preview
      const reader = new FileReader()
      reader.onload = (event) => {
        setPhotoPreview(event.target?.result)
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
        file = flutterBase64ToFile(result, `invite-user-${Date.now()}.jpg`)
      }

      if (file) {
        setPhoto(file)
        const reader = new FileReader()
        reader.onload = (event) => {
          setPhotoPreview(event.target?.result)
        }
        reader.readAsDataURL(file)
        return true
      }

      return false
    } catch (error) {
      console.error(`Error capturing invite user photo from Flutter ${source}:`, error)
      return false
    }
  }

  const handleRemovePhoto = () => {
    setPhoto(null)
    setPhotoPreview(null)
    // Reset file input
    const fileInput = document.getElementById('photoInput')
    if (fileInput) {
      fileInput.value = ''
    }
  }

  const handleAddUser = async () => {
    // Validate name
    if (!validateName(name)) return

    // Validate phone or email based on method
    let isValid = false
    if (addMethod === "phone") {
      isValid = validatePhone(phoneNumber)
    } else {
      isValid = validateEmail(email)
    }

    if (!isValid) return

    try {
      // Prepare FormData for API (to support file upload)
      const formData = new FormData()
      formData.append('name', name.trim())
      formData.append('role', selectedRole)
      if (addMethod === "phone") {
        formData.append('phone', phoneNumber)
      } else {
        formData.append('email', email.trim())
      }
      
      // Add photo if selected
      if (photo) {
        formData.append('photo', photo)
      }

      // Call backend API to add staff
      const response = await restaurantAPI.addStaff(formData)
      
      if (response?.data?.success) {
        // Dispatch event to notify ContactDetails page
        window.dispatchEvent(new Event("invitesUpdated"))
        
        // Show success dialog
        setShowUserAddedDialog(true)
      } else {
        throw new Error(t("restaurant.inviteUser.validation.invalidServerResponse"))
      }
    } catch (error) {
      console.error("Error adding user:", error)
      const errorMessage =
        error.response?.data?.message ||
        error.message ||
        t("restaurant.inviteUser.validation.addFailed")
      alert(errorMessage)
    }
  }

  const handleUserAddedClose = () => {
    setShowUserAddedDialog(false)
    // Navigate back after a short delay
    setTimeout(() => {
      navigate(-1)
    }, 300)
  }

  const isFormValid = name.trim().length >= 2 && !nameError && (
    addMethod === "phone" 
      ? phoneNumber.trim().length >= 10 && !phoneError
      : email.trim() && !emailError
  )

  return (
    <div className="min-h-screen bg-white overflow-x-hidden pb-24">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 py-3 sticky top-0 z-50">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 flex-1">
            <button
              onClick={() => navigate(-1)}
              className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors"
              aria-label={t("restaurant.inviteUser.aria.goBack")}
            >
              <ArrowLeft className="w-6 h-6 text-gray-900" />
            </button>
            <h1 className="text-lg font-bold text-gray-900">{t("restaurant.inviteUser.title")}</h1>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="px-4 py-6 space-y-6">
        {/* Name Input Section */}
        <div>
          <label className="text-sm font-medium text-gray-700 mb-2 block">{t("restaurant.inviteUser.fields.name")} *</label>
          <Input
            type="text"
            value={name}
            onChange={handleNameChange}
            placeholder={t("restaurant.inviteUser.placeholders.name")}
            className={`w-full h-12 border-gray-200 rounded-lg ${nameError ? "border-red-500" : ""}`}
          />
          {nameError && (
            <p className="text-sm text-red-600 mt-1">{nameError}</p>
          )}
        </div>

        {/* Phone Number Input Section */}
        <div>
          <label className="text-sm font-medium text-gray-700 mb-2 block">{t("restaurant.inviteUser.fields.phone")} *</label>
          <div className="flex gap-2 items-stretch">
            <div className="w-[74px] h-12 border border-gray-200 rounded-lg flex items-center justify-center shrink-0 bg-gray-50 text-sm font-medium text-gray-900">
              {countryCode}
            </div>
            <Input
              type="tel"
              value={phoneNumber}
              onChange={handlePhoneChange}
              placeholder={t("restaurant.inviteUser.placeholders.phone")}
              className={`flex-1 h-12 border-gray-200 rounded-lg ${phoneError ? "border-red-500" : ""}`}
              maxLength={10}
            />
          </div>
          {phoneError && (
            <p className="text-sm text-red-600 mt-1">{phoneError}</p>
          )}
          <button
            onClick={() => {
              setAddMethod("email")
              setPhoneNumber("")
              setPhoneError("")
            }}
            className="text-blue-600 text-sm font-normal hover:text-blue-700 transition-colors mt-2"
          >
            {t("restaurant.inviteUser.actions.addByEmail")}
          </button>
        </div>

        {/* Email Input Section (shown when add by email is clicked) */}
        {addMethod === "email" && (
          <div>
            <label className="text-sm font-medium text-gray-700 mb-2 block">{t("restaurant.inviteUser.fields.email")} *</label>
            <Input
              type="email"
              value={email}
              onChange={handleEmailChange}
              placeholder={t("restaurant.inviteUser.placeholders.email")}
              className={`w-full h-12 border-gray-200 rounded-lg ${emailError ? "border-red-500" : ""}`}
            />
            {emailError && (
              <p className="text-sm text-red-600 mt-1">{emailError}</p>
            )}
            <button
              onClick={() => {
                setAddMethod("phone")
                setEmail("")
                setEmailError("")
              }}
              className="text-blue-600 text-sm font-normal hover:text-blue-700 transition-colors mt-2"
            >
              {t("restaurant.inviteUser.actions.addByPhone")}
            </button>
          </div>
        )}

        {/* Photo Upload Section */}
        <div>
          <label className="text-sm font-medium text-gray-700 mb-2 block">{t("restaurant.inviteUser.fields.photoOptional")}</label>
          <div className="flex items-center gap-4">
            <div className="h-20 w-20 rounded-full bg-gray-100 flex items-center justify-center overflow-hidden border-2 border-gray-200">
              {photoPreview ? (
                <img
                  src={photoPreview}
                  alt={t("restaurant.inviteUser.aria.photoPreview")}
                  className="w-full h-full object-cover"
                />
              ) : (
                <ImageIcon className="w-8 h-8 text-gray-400" />
              )}
            </div>
            <div className="flex-1">
              {photo ? (
                <div className="flex items-center gap-2">
                  <span className="text-sm text-gray-600">{photo.name}</span>
                  <button
                    onClick={handleRemovePhoto}
                    className="text-red-600 hover:text-red-700"
                    aria-label={t("restaurant.inviteUser.aria.removePhoto")}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={async () => {
                      if (isFlutterInAppWebViewAvailable()) {
                        const picked = await capturePhotoFromFlutter("gallery")
                        if (picked) return
                      }
                      document.getElementById("photoInput")?.click()
                    }}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-white border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{t("restaurant.inviteUser.actions.uploadPhoto")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (isFlutterInAppWebViewAvailable()) {
                        const picked = await capturePhotoFromFlutter("camera")
                        if (picked) return
                      }
                      document.getElementById("photoInput")?.click()
                    }}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-black text-white text-sm font-medium hover:bg-gray-900 transition-colors"
                  >
                    <span>{t("restaurant.inviteUser.actions.takePhoto", { defaultValue: "Take photo" })}</span>
                  </button>
                </div>
              )}
              <input
                id="photoInput"
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handlePhotoChange}
              />
            </div>
          </div>
        </div>

        {/* User Role Selection */}
        <div>
          <h2 className="text-base font-bold text-gray-900 mb-0 bg-gray-100 -mx-4 px-4 py-2">
            {t("restaurant.inviteUser.sections.selectRole")}
          </h2>
          <div className="mt-2 border-b border-gray-200">
            {["staff", "manager"].map((role, index, arr) => (
              <button
                key={role}
                onClick={() => setSelectedRole(role)}
                className={`w-full flex items-center justify-between py-3 text-left hover:bg-gray-50 transition-colors ${
                  index < arr.length - 1 ? "border-b border-gray-200" : ""
                }`}
              >
                <span className="text-base font-normal text-gray-900 capitalize">
                  {t(`restaurant.inviteUser.roles.${role}`)}
                </span>
                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                  selectedRole === role
                    ? "border-blue-600 bg-blue-600"
                    : "border-gray-300"
                }`}>
                  {selectedRole === role && (
                    <div className="w-2.5 h-2.5 rounded-full bg-white" />
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Add User Button - Fixed at bottom */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4 z-40">
        <Button
          onClick={handleAddUser}
          disabled={!isFormValid}
          className={`w-full py-3 ${
            isFormValid
              ? "bg-blue-600 hover:bg-blue-700 text-white"
              : "bg-gray-200 text-gray-500 cursor-not-allowed"
          } transition-colors`}
        >
          {t("restaurant.inviteUser.actions.addUser")}
        </Button>
      </div>

      {/* User Added Success Dialog */}
      <Dialog open={showUserAddedDialog} onOpenChange={setShowUserAddedDialog}>
        <DialogContent className="sm:max-w-md p-4 w-[90%] gap-2 flex flex-col"> 
          <DialogHeader className="text-center">
            <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
              <CheckCircle2 className="w-8 h-8 text-green-600" />
            </div>
            <DialogTitle className="text-lg font-semibold text-gray-900 text-center">
              {selectedRole === "manager"
                ? t("restaurant.inviteUser.success.managerTitle")
                : t("restaurant.inviteUser.success.staffTitle")}
            </DialogTitle>
            <DialogDescription className="mt-2 text-sm text-gray-600">
              {t("restaurant.inviteUser.success.description", {
                name,
                role: selectedRole === "manager"
                  ? t("restaurant.inviteUser.roles.manager")
                  : t("restaurant.inviteUser.roles.staff"),
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              onClick={handleUserAddedClose}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white"
            >
              {t("restaurant.inviteUser.actions.done")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
