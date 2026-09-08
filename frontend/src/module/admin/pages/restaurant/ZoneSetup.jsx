import { useState, useEffect } from "react"
import { useNavigate } from "react-router-dom"
import { MapPin, Plus, Search, Edit, Trash2, Eye, Map, Bike } from "lucide-react"
import { adminAPI } from "@/lib/api"

export default function ZoneSetup() {
  const navigate = useNavigate()
  const [zones, setZones] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState("")
  const [togglingZoneId, setTogglingZoneId] = useState(null)

  useEffect(() => {
    fetchZones()
  }, [])

  const fetchZones = async () => {
    try {
      setLoading(true)
      const response = await adminAPI.getZones()
      if (response.data?.success && response.data.data?.zones) {
        setZones(response.data.data.zones)
      }
    } catch (error) {
      console.error("Error fetching zones:", error)
      setZones([])
    } finally {
      setLoading(false)
    }
  }


  const handleDeleteZone = async (zoneId) => {
    if (!window.confirm("Are you sure you want to delete this zone?")) {
      return
    }
    try {
      await adminAPI.deleteZone(zoneId)
      alert("Zone deleted successfully!")
      fetchZones()
    } catch (error) {
      console.error("Error deleting zone:", error)
      alert(error.response?.data?.message || "Failed to delete zone")
    }
  }

  const handleToggleZoneStatus = async (zone) => {
    const zoneId = zone?._id || zone?.id
    if (!zoneId) return

    const nextLabel = zone?.isActive ? "inactive" : "active"
    const isConfirmed = window.confirm(
      `Change zone status to ${nextLabel}? This will immediately affect ordering availability for this zone.`
    )
    if (!isConfirmed) return

    try {
      setTogglingZoneId(zoneId)
      await adminAPI.toggleZoneStatus(zoneId)
      await fetchZones()
    } catch (error) {
      console.error("Error toggling zone status:", error)
      alert(error.response?.data?.message || "Failed to update zone status")
    } finally {
      setTogglingZoneId(null)
    }
  }

  const filteredZones = zones.filter(zone =>
    zone.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    zone.serviceLocation?.toLowerCase().includes(searchQuery.toLowerCase())
  )

  return (
    <div className="p-2 lg:p-3 bg-slate-50 min-h-screen">
      <div className="w-full mx-auto max-w-7xl">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-6">
          <div className="flex items-center gap-3 mb-4 md:mb-0">
            <div className="w-10 h-10 rounded-lg bg-red-500 flex items-center justify-center">
              <MapPin className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">Zone Setup Restaurant</h1>
              <p className="text-sm text-slate-600">Manage delivery zones for restaurants</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate("/admin/zone-setup/delivery-boy-view")}
              className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors"
            >
              <Bike className="w-5 h-5" />
              <span>Delivery Boy View</span>
            </button>
            <button
              onClick={() => navigate("/admin/zone-setup/map")}
              className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
            >
              <Map className="w-5 h-5" />
              <span>View Map</span>
            </button>
            <button
              onClick={() => navigate("/admin/zone-setup/add")}
              className="flex items-center gap-2 px-4 py-2 bg-[#FF5200] text-white rounded-lg hover:bg-[#E64A00] transition-colors"
            >
              <Plus className="w-5 h-5" />
              <span>Add Zone</span>
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-4 mb-6">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-slate-400" />
            <input
              type="text"
              placeholder="Search zones by name or location..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#FF5200] focus:border-[#FF5200]"
            />
          </div>
        </div>

        {/* Zones List */}
        {loading ? (
          <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-8 text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#FF5200] mx-auto mb-4"></div>
            <p className="text-slate-600">Loading zones...</p>
          </div>
        ) : filteredZones.length === 0 ? (
          <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-12 text-center">
            <MapPin className="w-16 h-16 text-slate-400 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-slate-900 mb-2">No zones found</h3>
            <p className="text-slate-600 mb-6">
              {searchQuery ? "Try adjusting your search query" : "Create your first delivery zone to get started"}
            </p>
            {!searchQuery && (
              <button
                onClick={() => navigate("/admin/zone-setup/add")}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#FF5200] text-white rounded-lg hover:bg-[#E64A00] transition-colors"
              >
                <Plus className="w-5 h-5" />
                <span>Add Zone</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredZones.map((zone) => (
              <div
                key={zone._id || zone.id}
                className="bg-white rounded-lg shadow-sm border border-slate-200 p-6 hover:shadow-md transition-shadow"
              >
                <div className="flex items-start justify-between mb-4">
                  <div className="flex-1">
                    <h3 className="text-lg font-semibold text-slate-900 mb-1">{zone.name || "Unnamed Zone"}</h3>
                    <p className="text-sm text-slate-600">{zone.serviceLocation || "N/A"}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => navigate(`/admin/zone-setup/view/${zone._id || zone.id}`)}
                      className="p-2 text-slate-600 hover:text-[#FF5200] hover:bg-orange-50 rounded-lg transition-colors"
                      title="View"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => navigate(`/admin/zone-setup/edit/${zone._id || zone.id}`)}
                      className="p-2 text-slate-600 hover:text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                      title="Edit"
                    >
                      <Edit className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDeleteZone(zone._id || zone.id)}
                      className="p-2 text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                      title="Delete"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">Tier:</span>
                    <span className="font-medium text-slate-900">
                      {zone.tierId?.name ? (
                        <span className="px-2 py-0.5 bg-blue-100 text-blue-700 rounded-md text-xs">
                          {zone.tierId.name}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">No Tier</span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">Status:</span>
                    <div className="flex items-center gap-3">
                      <span className={`px-2 py-1 rounded-full text-xs font-semibold tracking-wide ${zone.isActive ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"
                        }`}>
                        {zone.isActive ? "LIVE" : "PAUSED"}
                      </span>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={zone.isActive}
                        aria-label={`Toggle ${zone.name || "zone"} status`}
                        onClick={() => handleToggleZoneStatus(zone)}
                        disabled={togglingZoneId === (zone._id || zone.id)}
                        className={`relative inline-flex h-7 w-12 items-center rounded-full transition-all focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:opacity-60 disabled:cursor-not-allowed ${zone.isActive
                          ? "bg-emerald-500 focus:ring-emerald-300"
                          : "bg-slate-300 focus:ring-slate-300"
                          }`}
                        title={zone.isActive ? "Set Inactive" : "Set Active"}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${zone.isActive ? "translate-x-6" : "translate-x-1"
                            }`}
                        />
                      </button>

                      {togglingZoneId === (zone._id || zone.id) && (
                        <span className="text-[11px] font-medium text-slate-500">Updating...</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">Zone Area:</span>
                    <span className="font-medium text-slate-900">
                      {zone.area !== undefined && zone.area !== null && zone.area !== ""
                        ? `${zone.area} km2`
                        : "N/A"}
                    </span>
                  </div>

                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
