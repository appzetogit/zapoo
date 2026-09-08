import { useState, useEffect, useMemo } from "react"
import { toast } from "sonner"
import { useNavigate, useParams } from "react-router-dom"
import api from "@/lib/api"
import { API_ENDPOINTS } from "@/lib/api/config"
import { Heart, Users, Shield, Clock, Star, Award, Plus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useCompanyName } from "@/lib/hooks/useCompanyName"

const CONTENT_MODULES = [
  { key: "user", label: "User" },
  { key: "delivery", label: "Delivery" }
]

const getRememberedModule = (pageKey) => {
  if (typeof window === "undefined") return "user"
  const stored = window.localStorage.getItem(`admin_psm_module_${pageKey}`)
  return CONTENT_MODULES.some((item) => item.key === stored) ? stored : "user"
}

const normalizeModule = (value) => {
  if (typeof value !== "string") return null
  const normalized = value.toLowerCase()
  return CONTENT_MODULES.some((item) => item.key === normalized) ? normalized : null
}

// Icon mapping
const iconMap = {
  Heart,
  Users,
  Shield,
  Clock,
  Star,
  Award
}

const iconOptions = [
  { value: 'Heart', label: 'Heart' },
  { value: 'Users', label: 'Users' },
  { value: 'Shield', label: 'Shield' },
  { value: 'Clock', label: 'Clock' },
  { value: 'Star', label: 'Star' },
  { value: 'Award', label: 'Award' }
]

const colorOptions = [
  { value: 'text-[#FD7675]', label: 'Theme Color', bg: 'bg-[#FD7675]/10' },
  { value: 'text-blue-600 dark:text-blue-400', label: 'Blue', bg: 'bg-blue-100 dark:bg-blue-900/30' },
  { value: 'text-green-600 dark:text-green-400', label: 'Green', bg: 'bg-green-100 dark:bg-green-900/30' },
  { value: 'text-orange-600 dark:text-orange-400', label: 'Orange', bg: 'bg-orange-100 dark:bg-orange-900/30' },
  { value: 'text-purple-600 dark:text-purple-400', label: 'Purple', bg: 'bg-purple-100 dark:bg-purple-900/30' },
  { value: 'text-red-600 dark:text-red-400', label: 'Red', bg: 'bg-red-100 dark:bg-red-900/30' }
]

const languageTabs = [
  { key: 'en', label: 'English' },
  { key: 'hi', label: 'Hindi' },
  { key: 'bn', label: 'Bengali' }
]

export default function AboutUs() {
  const navigate = useNavigate()
  const { module: routeModule } = useParams()
  const companyName = useCompanyName()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [activeLanguage, setActiveLanguage] = useState('en')
  const [initialSnapshot, setInitialSnapshot] = useState("")
  const [aboutData, setAboutData] = useState({
    appName: 'Appzeto Food',
    version: '1.0.0',
    description: '',
    localizedDescription: { en: '', hi: '', bn: '' },
    logo: '',
    features: []
  })
  const activeModule = normalizeModule(routeModule)
  const hasUnsavedChanges = useMemo(() => {
    if (!initialSnapshot) return false
    return JSON.stringify(aboutData) !== initialSnapshot
  }, [aboutData, initialSnapshot])

  useEffect(() => {
    if (!activeModule) {
      navigate(`/admin/pages-social-media/${getRememberedModule("about")}/about`, {
        replace: true
      })
      return
    }
    window.localStorage.setItem("admin_psm_module_about", activeModule)
  }, [activeModule, navigate])

  useEffect(() => {
    if (!activeModule) return
    fetchAboutData()
  }, [activeModule])

  const fetchAboutData = async () => {
    try {
      setLoading(true)
      const response = await api.get(API_ENDPOINTS.ADMIN.ABOUT, {
        params: { module: activeModule }
      })
      if (response.data.success) {
        const payload = response.data.data || {}
        const nextData = {
          ...payload,
          localizedDescription: {
            en: payload.localizedDescription?.en || payload.description || '',
            hi: payload.localizedDescription?.hi || '',
            bn: payload.localizedDescription?.bn || ''
          },
          features: (payload.features || []).map((feature, index) => ({
            ...feature,
            order: typeof feature.order === 'number' ? feature.order : index,
            localizedTitle: {
              en: feature.localizedTitle?.en || feature.title || '',
              hi: feature.localizedTitle?.hi || '',
              bn: feature.localizedTitle?.bn || ''
            },
            localizedDescription: {
              en: feature.localizedDescription?.en || feature.description || '',
              hi: feature.localizedDescription?.hi || '',
              bn: feature.localizedDescription?.bn || ''
            }
          }))
        }
        setAboutData(nextData)
        setInitialSnapshot(JSON.stringify(nextData))
      }
    } catch (error) {
      console.error('Error fetching about data:', error)
      toast.error('Failed to load about page data')
    } finally {
      setLoading(false)
    }
  }

  const handleSave = async () => {
    try {
      setSaving(true)
      const response = await api.put(API_ENDPOINTS.ADMIN.ABOUT, {
        ...aboutData,
        description: aboutData.localizedDescription?.en || aboutData.description || '',
        locale: activeLanguage,
        autoTranslate: activeLanguage === 'en'
      }, {
        params: { module: activeModule }
      })
      if (response.data.success) {
        toast.success('About page updated successfully')
        const nextData = response.data.data
        setAboutData(nextData)
        setInitialSnapshot(JSON.stringify(nextData))
      }
    } catch (error) {
      console.error('Error saving about data:', error)
      toast.error(error.response?.data?.message || 'Failed to save about page')
    } finally {
      setSaving(false)
    }
  }

  const addFeature = () => {
    setAboutData(prev => ({
      ...prev,
      features: [
        ...prev.features,
        {
          icon: 'Heart',
          title: '',
          localizedTitle: { en: '', hi: '', bn: '' },
          description: '',
          localizedDescription: { en: '', hi: '', bn: '' },
          color: 'text-pink-600 dark:text-pink-400',
          bgColor: 'bg-pink-100 dark:bg-pink-900/30',
          order: prev.features.length
        }
      ]
    }))
  }

  const removeFeature = async (index) => {
    try {
      // Update state immediately for better UX
      const updatedData = {
        ...aboutData,
        features: aboutData.features.filter((_, i) => i !== index)
      }

      setAboutData(updatedData)

      // Save to backend immediately
      setSaving(true)
      const response = await api.put(API_ENDPOINTS.ADMIN.ABOUT, {
        ...updatedData,
        description: updatedData.localizedDescription?.en || updatedData.description || '',
        locale: activeLanguage,
        autoTranslate: activeLanguage === 'en'
      }, {
        params: { module: activeModule }
      })
      if (response.data.success) {
        toast.success('Feature deleted successfully')
        const nextData = response.data.data
        setAboutData(nextData)
        setInitialSnapshot(JSON.stringify(nextData))
      }
    } catch (error) {
      console.error('Error deleting feature:', error)
      toast.error(error.response?.data?.message || 'Failed to delete feature')
      // Revert state on error
      fetchAboutData()
    } finally {
      setSaving(false)
    }
  }

  const handleModuleChange = (nextModule) => {
    if (nextModule === activeModule) return
    if (
      hasUnsavedChanges &&
      !window.confirm("You have unsaved changes. Switch module and discard the current edits?")
    ) {
      return
    }
    window.localStorage.setItem("admin_psm_module_about", nextModule)
    navigate(`/admin/pages-social-media/${nextModule}/about`)
  }

  const updateFeature = (index, field, value) => {
    setAboutData(prev => {
      const newFeatures = [...prev.features]
      newFeatures[index] = { ...newFeatures[index], [field]: value }

      // Update bgColor when color changes
      if (field === 'color') {
        const colorOption = colorOptions.find(opt => opt.value === value)
        if (colorOption) {
          newFeatures[index].bgColor = colorOption.bg
        }
      }

      return { ...prev, features: newFeatures }
    })
  }

  const updateFeatureTextByLocale = (index, field, value) => {
    setAboutData(prev => {
      const newFeatures = [...prev.features]
      const current = newFeatures[index]
      const localizedKey = field === 'title' ? 'localizedTitle' : 'localizedDescription'
      const nextLocalized = {
        en: current?.[localizedKey]?.en || current?.[field] || '',
        hi: current?.[localizedKey]?.hi || '',
        bn: current?.[localizedKey]?.bn || '',
        [activeLanguage]: value
      }

      newFeatures[index] = {
        ...current,
        [localizedKey]: nextLocalized,
        [field]: nextLocalized.en
      }
      return { ...prev, features: newFeatures }
    })
  }

  if (loading) {
    return (
      <div className="p-4 lg:p-6 bg-slate-50 min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-slate-600">Loading...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="p-4 lg:p-6 bg-slate-50 min-h-screen">
      <div className="max-w-6xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-slate-900">About Us</h1>
          <p className="text-sm text-slate-600 mt-1">Manage your About page content</p>
        </div>

        <div className="mb-4 flex items-center gap-2 flex-wrap">
          {CONTENT_MODULES.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => handleModuleChange(item.key)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                activeModule === item.key
                  ? "bg-orange-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="mb-6 flex items-center gap-2 flex-wrap">
          {languageTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveLanguage(tab.key)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                activeLanguage === tab.key
                  ? "bg-blue-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Basic Information */}
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Basic Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label htmlFor="appName">App Name</Label>
              <Input
                id="appName"
                value={aboutData.appName}
                onChange={(e) => setAboutData(prev => ({ ...prev, appName: e.target.value }))}
                placeholder={companyName}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="version">Version</Label>
              <Input
                id="version"
                value={aboutData.version}
                onChange={(e) => setAboutData(prev => ({ ...prev, version: e.target.value }))}
                placeholder="1.0.0"
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={aboutData.localizedDescription?.[activeLanguage] || ''}
                onChange={(e) => setAboutData(prev => {
                  const nextLocalized = {
                    en: prev.localizedDescription?.en || prev.description || '',
                    hi: prev.localizedDescription?.hi || '',
                    bn: prev.localizedDescription?.bn || '',
                    [activeLanguage]: e.target.value
                  }
                  return {
                    ...prev,
                    localizedDescription: nextLocalized,
                    description: nextLocalized.en
                  }
                })}
                placeholder="Your trusted food delivery partner..."
                rows={4}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="logo">Logo URL</Label>
              <Input
                id="logo"
                value={aboutData.logo}
                onChange={(e) => setAboutData(prev => ({ ...prev, logo: e.target.value }))}
                placeholder="https://example.com/logo.png"
                className="mt-1"
              />
            </div>
          </CardContent>
        </Card>

        {/* Features */}
        <Card className="mb-6">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Features</CardTitle>
            <Button onClick={addFeature} size="sm" variant="outline">
              <Plus className="h-4 w-4 mr-2" />
              Add Feature
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {aboutData.features.map((feature, index) => {
              const IconComponent = iconMap[feature.icon] || Heart
              return (
                <Card key={index} className="border-2">
                  <CardContent className="p-4">
                    <div className="flex items-start gap-4">
                      <div className={`${feature.bgColor} rounded-lg p-3 flex-shrink-0`}>
                        <IconComponent className={`h-6 w-6 ${feature.color}`} />
                      </div>
                      <div className="flex-1 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <Label>Icon</Label>
                            <Select
                              value={feature.icon}
                              onValueChange={(value) => updateFeature(index, 'icon', value)}
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {iconOptions.map(opt => (
                                  <SelectItem key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div>
                            <Label>Color</Label>
                            <Select
                              value={feature.color}
                              onValueChange={(value) => updateFeature(index, 'color', value)}
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {colorOptions.map(opt => (
                                  <SelectItem key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div>
                          <Label>Title</Label>
                          <Input
                            value={feature.localizedTitle?.[activeLanguage] || ''}
                            onChange={(e) => updateFeatureTextByLocale(index, 'title', e.target.value)}
                            placeholder="Feature title"
                          />
                        </div>
                        <div>
                          <Label>Description</Label>
                          <Textarea
                            value={feature.localizedDescription?.[activeLanguage] || ''}
                            onChange={(e) => updateFeatureTextByLocale(index, 'description', e.target.value)}
                            placeholder="Feature description"
                            rows={2}
                          />
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => removeFeature(index)}
                        className="text-red-600 hover:text-red-700"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
            {aboutData.features.length === 0 && (
              <p className="text-center text-slate-500 py-8">No features added yet. Click "Add Feature" to get started.</p>
            )}
          </CardContent>
        </Card>

        {/* Save Button */}
        <div className="flex justify-end">
          <Button onClick={handleSave} disabled={saving} size="lg">
            {saving ? 'Saving...' : 'Save Changes'}
          </Button>
        </div>
      </div>
    </div>
  )
}
