import { useState, useEffect, useRef } from "react"
import { useNavigate } from "react-router-dom"
import { ArrowLeft, Upload, X, Check, Camera, Image as ImageIcon } from "lucide-react"
import { deliveryAPI } from "@food/api"
import { uploadAPI } from "@food/api"
import { toast } from "sonner"
import { isFlutterBridgeAvailable, openCamera } from "@food/utils/imageUploadUtils"
import useDeliveryBackNavigation from "../../hooks/useDeliveryBackNavigation"

const isDebugEnabled = import.meta.env.DEV
const debugLog = (...args) => {
  if (isDebugEnabled) console.log("[DeliveryV2][SignupStep2]", ...args)
}
const debugWarn = (...args) => {
  if (isDebugEnabled) console.warn("[DeliveryV2][SignupStep2]", ...args)
}
const debugError = (...args) => {
  if (isDebugEnabled) console.error("[DeliveryV2][SignupStep2]", ...args)
}

const createEmptyUploadedDocs = () => ({
  profilePhoto: null,
  aadharPhoto: null,
  panPhoto: null,
  drivingLicensePhoto: null
})

const sanitizeUploadedDocValue = (value) => {
  if (!value) return null

  if (typeof value === "string") {
    return value.startsWith("blob:") ? null : value
  }

  if (typeof value === "object") {
    const url = typeof value.url === "string" ? value.url : ""
    if (url.startsWith("blob:")) {
      return null
    }
    return value
  }

  return null
}

const sanitizeUploadedDocs = (docs) => ({
  profilePhoto: sanitizeUploadedDocValue(docs?.profilePhoto),
  aadharPhoto: sanitizeUploadedDocValue(docs?.aadharPhoto),
  panPhoto: sanitizeUploadedDocValue(docs?.panPhoto),
  drivingLicensePhoto: sanitizeUploadedDocValue(docs?.drivingLicensePhoto)
})

const getFriendlyRegistrationError = (error) => {
  const rawMessage =
    error?.response?.data?.message ||
    error?.response?.data?.error ||
    error?.message ||
    ""

  if (/E11000 duplicate key error/i.test(rawMessage)) {
    if (/vehicleNumber_1/i.test(rawMessage) || /vehicleNumber/i.test(rawMessage)) {
      return "This vehicle number is already registered. Please use a different vehicle number."
    }

    if (/panNumber_1/i.test(rawMessage) || /panNumber/i.test(rawMessage)) {
      return "This PAN number is already registered."
    }

    if (/aadharNumber_1/i.test(rawMessage) || /aadharNumber/i.test(rawMessage)) {
      return "This Aadhar number is already registered."
    }

    if (/drivingLicense/i.test(rawMessage)) {
      return "This driving license number is already registered."
    }

    return "This account detail is already registered. Please check your information."
  }

  return rawMessage || "Failed to register. Please try again."
}


export default function SignupStep2() {
  const navigate = useNavigate()
  const goBack = useDeliveryBackNavigation()
  const isMobileDevice =
    typeof navigator !== "undefined" &&
    /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || "")

  const [isBicycle, setIsBicycle] = useState(() => {
    try {
      const raw = sessionStorage.getItem("deliverySignupDetails")
      if (raw) {
        const details = JSON.parse(raw)
        return details?.vehicleType === "bicycle"
      }
    } catch (e) {
      debugError("Error parsing signup details for isBicycle:", e)
    }
    return false
  })
  const fileInputRefs = useRef({
    profilePhoto: null,
    aadharPhoto: null,
    panPhoto: null,
    drivingLicensePhoto: null
  })
  const [documents, setDocuments] = useState({
    profilePhoto: null,
    aadharPhoto: null,
    panPhoto: null,
    drivingLicensePhoto: null
  })
  const [uploadedDocs, setUploadedDocs] = useState(() => {
    const saved = sessionStorage.getItem("deliverySignupDocs")
    if (saved) {
      try {
        return sanitizeUploadedDocs(JSON.parse(saved))
      } catch (e) {
        debugError("Error parsing saved docs:", e)
      }
    }
    return createEmptyUploadedDocs()
  })
  const [activePicker, setActivePicker] = useState(null) // { docType: string, title: string, ref: any }
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [uploading, setUploading] = useState({})

  const hasResolvedDocument = (docType) =>
    Boolean(documents[docType] || sanitizeUploadedDocValue(uploadedDocs[docType]))

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" })
    document.documentElement.scrollTop = 0
    document.body.scrollTop = 0
  }, [])

  // Save uploaded docs to session storage whenever they change
  useEffect(() => {
    sessionStorage.setItem("deliverySignupDocs", JSON.stringify(uploadedDocs))
  }, [uploadedDocs])

  const documentsRef = useRef(documents)
  useEffect(() => {
    documentsRef.current = documents
  }, [documents])

  useEffect(() => {
    return () => {
      // Cleanup object URLs only on unmount to prevent broken previews during flow
      Object.values(documentsRef.current).forEach((file) => {
        if (file instanceof File && file._previewUrl) {
          URL.revokeObjectURL(file._previewUrl)
        }
      })
    }
  }, [])

  const getPreviewSrc = (docType) => {
    const uploaded = uploadedDocs[docType]
    if (typeof uploaded === "string") return uploaded
    if (uploaded?.url) return uploaded.url

    const localFile = documents[docType]
    if (localFile instanceof File) {
      return localFile._previewUrl || null
    }
    return null
  }

  const handleOpenUploadOptions = (docType) => {
    fileInputRefs.current[docType]?.click()
  }

  const handleFileSelect = async (docType, file) => {
    if (!file) return

    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file")
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image size should be less than 5MB")
      return
    }

    // Revoke old URL if replacing a file
    const oldFile = documents[docType]
    if (oldFile instanceof File && oldFile._previewUrl) {
      URL.revokeObjectURL(oldFile._previewUrl)
    }

    // Create new preview URL
    file._previewUrl = URL.createObjectURL(file)

    setDocuments((prev) => ({ ...prev, [docType]: file }))
    setUploadedDocs((prev) => ({ ...prev, [docType]: { file: true } }))
    toast.success(`${docType.replace(/([A-Z])/g, " $1").trim()} selected`)
  }

  const handleTakeCameraPhoto = (docType, label) => {
    openCamera({
      onSelectFile: (file) => handleFileSelect(docType, file),
      fileNamePrefix: `signup-${docType}`
    })
  }

  const handlePickFromGallery = (docType) => {
    fileInputRefs.current[docType]?.click()
  }

  const handleRemove = (docType) => {
    const file = documents[docType]
    if (file instanceof File && file._previewUrl) {
      URL.revokeObjectURL(file._previewUrl)
    }
    setDocuments(prev => ({
      ...prev,
      [docType]: null
    }))
    setUploadedDocs(prev => ({
      ...prev,
      [docType]: null
    }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()

    const requiredDocs = ["profilePhoto", "aadharPhoto", "panPhoto"]
    if (!isBicycle) {
      requiredDocs.push("drivingLicensePhoto")
    }

    const missingDocs = requiredDocs.filter(docType => !hasResolvedDocument(docType))
    if (missingDocs.length > 0) {
      toast.error("Please upload all required documents")
      return
    }

    const raw = sessionStorage.getItem("deliverySignupDetails")
    if (!raw) {
      toast.error("Session expired. Please start from Create Account.")
      navigate("/food/delivery/signup", { replace: true })
      return
    }

    let details
    try {
      details = JSON.parse(raw)
    } catch {
      toast.error("Invalid session. Please start from Create Account.")
      navigate("/food/delivery/signup", { replace: true })
      return
    }

    const isCompleteProfile = sessionStorage.getItem("deliveryNeedsRegistration") === "true"

    setIsSubmitting(true)

    try {
      const resolveDocumentPayload = async (docType) => {
        const localFile = documents[docType]
        if (localFile instanceof File) {
          const uploaded = await uploadAPI.uploadMedia(localFile, { folder: "delivery/docs" })
          return {
            url: uploaded?.data?.data?.url,
            publicId: uploaded?.data?.data?.publicId || null
          }
        }

        const existing = sanitizeUploadedDocValue(uploadedDocs[docType])
        if (typeof existing === "string") {
          return { url: existing, publicId: null }
        }
        if (existing?.url) {
          return {
            url: existing.url,
            publicId: existing.publicId || null
          }
        }
        return null
      }

      debugLog("Submitting signup documents", {
        phone: String(details?.phone || ""),
        hasEmail: Boolean(details?.email),
        isCompleteProfile,
        docs: {
          profilePhoto: Boolean(documents.profilePhoto),
          aadharPhoto: Boolean(documents.aadharPhoto),
          panPhoto: Boolean(documents.panPhoto),
          drivingLicensePhoto: Boolean(documents.drivingLicensePhoto)
        }
      })
      const [profileUpload, aadharUpload, panUpload, dlUpload] = await Promise.all([
        resolveDocumentPayload("profilePhoto"),
        resolveDocumentPayload("aadharPhoto"),
        resolveDocumentPayload("panPhoto"),
        isBicycle ? Promise.resolve(null) : resolveDocumentPayload("drivingLicensePhoto")
      ])

      const payload = {
        profilePhoto: profileUpload,
        aadharPhoto: aadharUpload,
        panPhoto: panUpload,
        drivingLicensePhoto: dlUpload
      }

      if (!payload.profilePhoto.url || !payload.aadharPhoto.url || !payload.panPhoto.url || (!isBicycle && !payload.drivingLicensePhoto?.url)) {
        throw new Error("Document upload failed. Please retry.")
      }

      const response = isCompleteProfile
        ? await deliveryAPI.register(payload)
        : await deliveryAPI.completeProfile(payload)

      if (response?.data?.success) {
        debugLog("Signup documents submitted successfully", { isCompleteProfile })
        sessionStorage.removeItem("deliverySignupDetails")
        sessionStorage.removeItem("deliverySignupDocs")
        if (isCompleteProfile) {
          sessionStorage.removeItem("deliveryNeedsRegistration")
          sessionStorage.setItem("deliveryAuthData", JSON.stringify({
            phone: String(details.phone || "").replace(/\D/g, "").slice(0, 15),
            purpose: "login"
          }))
          sessionStorage.setItem("deliveryPendingState", JSON.stringify({
            pendingMessage: "Your profile is under review. We'll notify you once approved."
          }))
          toast.success("Profile submitted successfully")
          setTimeout(() => navigate("/food/delivery/otp", { replace: true }), 900)
        } else {
          toast.success("Profile submitted. Waiting for admin approval.")
          setTimeout(() => navigate("/food/delivery", { replace: true }), 1500)
        }
      }
    } catch (error) {
      debugError("Error submitting registration:", error)
      const message = getFriendlyRegistrationError(error)
      toast.error(message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const DocumentUpload = ({ docType, label, required = true }) => {
    const uploaded = uploadedDocs[docType]
    const isUploading = uploading[docType]

    return (
      <div className="bg-white rounded-lg p-4 border border-gray-200">
        <label className="block text-sm font-medium text-gray-700 mb-2">
          {label} {required && <span className="text-red-500">*</span>}
        </label>

        {uploaded ? (
          <div className="relative">
            <img
              src={getPreviewSrc(docType)}
              alt={label}
              className="w-full h-48 object-cover rounded-lg"
            />
            <button
              type="button"
              onClick={() => handleRemove(docType)}
              className="absolute top-2 right-2 bg-red-500 text-white p-2 rounded-full hover:bg-red-600 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="absolute bottom-2 left-2 bg-[#ff525d] text-white px-3 py-1 rounded-full flex items-center gap-1 text-sm">
              <Check className="w-4 h-4" />
              <span>Uploaded</span>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center w-full h-48 border-2 border-dashed border-gray-300 rounded-lg hover:border-[#ff525d] transition-colors px-4">
            <div className="flex flex-col items-center justify-center pt-5 pb-3">
              {isUploading ? (
                <>
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#ff525d] mb-2"></div>
                  <p className="text-sm text-gray-500">Uploading...</p>
                </>
              ) : (
                <>
                  <Upload className="w-8 h-8 text-gray-400 mb-2" />
                  <p className="text-sm text-gray-500 mb-1">Upload document</p>
                  <p className="text-xs text-gray-400">PNG, JPG up to 5MB</p>
                </>
              )}
            </div>

            {!isUploading && (
              <div className="w-full grid grid-cols-2 gap-2 pb-4">
                <button
                  type="button"
                  onClick={() => handleTakeCameraPhoto(docType, label)}
                  className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-gray-900 text-white text-xs font-bold cursor-pointer hover:bg-black transition-all active:scale-95"
                >
                  <Camera className="w-4 h-4" />
                  <span>Take Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePickFromGallery(docType)}
                  className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#ff525d] text-white text-xs font-bold cursor-pointer hover:bg-[#ff3e4c] transition-all active:scale-95"
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>Gallery</span>
                </button>
              </div>
            )}

            <input
              ref={(node) => {
                fileInputRefs.current[docType] = node
              }}
              type="file"
              className="hidden"
              accept=".jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif"
              onClick={(e) => {
                e.target.value = ""
              }}
              onChange={(e) => {
                const selectedFile = e.target.files[0]
                if (selectedFile) {
                  handleFileSelect(docType, selectedFile)
                }
                e.target.value = ""
              }}
              disabled={isUploading}
            />
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#fff8f8]">
      {/* Header */}
      <div className="bg-white px-4 py-3 flex items-center gap-4 border-b border-[#ffd7db]">
        <button
          onClick={goBack}
          className="p-2 hover:bg-[#fff1f2] rounded-full transition-colors"
        >
          <ArrowLeft className="w-5 h-5 text-[#ff525d]" />
        </button>
        <h1 className="text-lg font-black text-[#1f2430]">Upload Documents</h1>
      </div>

      {/* Content */}
      <div className="px-4 py-6">
        <div className="mb-6">
          <h2 className="text-xl font-black text-[#1f2430] mb-2">Document Verification</h2>
          <p className="text-sm text-gray-600">Please upload clear photos of your documents</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <DocumentUpload docType="profilePhoto" label="Profile Photo" required={true} />
          <DocumentUpload docType="aadharPhoto" label="Aadhar Card Photo" required={true} />
          <DocumentUpload docType="panPhoto" label="PAN Card Photo" required={true} />
          {!isBicycle && <DocumentUpload docType="drivingLicensePhoto" label="Driving License Photo" required={true} />}

          {/* Submit Button */}
          <button
            type="submit"
            disabled={isSubmitting || !hasResolvedDocument("profilePhoto") || !hasResolvedDocument("aadharPhoto") || !hasResolvedDocument("panPhoto") || (!isBicycle && !hasResolvedDocument("drivingLicensePhoto"))}
            className={`w-full py-4 rounded-lg font-bold text-white text-base transition-colors mt-6 ${isSubmitting || !hasResolvedDocument("profilePhoto") || !hasResolvedDocument("aadharPhoto") || !hasResolvedDocument("panPhoto") || (!isBicycle && !hasResolvedDocument("drivingLicensePhoto"))
              ? "bg-gray-400 cursor-not-allowed"
              : "bg-[#ff525d] hover:bg-[#ff3e4c]"
              }`}
          >
            {isSubmitting ? "Submitting..." : "Complete Signup"}
          </button>
        </form>
      </div>

    </div>
  )
}
