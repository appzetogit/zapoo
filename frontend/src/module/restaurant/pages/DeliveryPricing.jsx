import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Plus, Trash2, Save, Layers } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { restaurantAPI } from "@/lib/api";

const createClientId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  const timestampHex = Math.floor(Date.now() / 1000).toString(16).padStart(8, "0");
  const randomHex = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return `${timestampHex}${randomHex}`;
};

const normalizeNumberInput = (value) => {
  const sanitized = String(value ?? "").replace(/[^0-9.]/g, "");
  const parts = sanitized.split(".");
  return parts.length > 2 ? `${parts[0]}.${parts.slice(1).join("")}` : sanitized;
};

const formatDistanceRange = (slab) => {
  const min = Number(slab?.minKm || 0);
  const max = slab?.maxKm === null || slab?.maxKm === undefined ? null : Number(slab.maxKm);
  return max === null ? `${min}+ km` : `${min} - ${max} km`;
};

const formatCurrency = (value) => `Rs ${Number(value || 0).toFixed(2)}`;
const getFriendlyDeliveryPricingError = (message) => {
  const msg = String(message || "").toLowerCase();
  if (msg.includes("ordervalueslabs") && msg.includes("non-base")) {
    return "Please add at least one order value slab for non-base distance ranges, then save again.";
  }
  if (msg.includes("customersdeliveryrates") || msg.includes("customerdeliveryrates")) {
    return "Please fill delivery rates for all non-base distance slabs.";
  }
  if (msg.includes("baseslabflatfee")) {
    return "Please enter a valid base slab flat fee (0 or more).";
  }
  if (msg.includes("invalid distanceslabid")) {
    return "Distance slab setup changed. Please refresh this page and try again.";
  }
  if (msg.includes("invalid ordervalueslabid")) {
    return "Order value slab data is invalid. Please recheck slabs and save again.";
  }
  return message || "Unable to save delivery setup. Please check the form and try again.";
};

const getAdminReferencePrice = (distanceSlab, tier) => {
  if (distanceSlab?.isBaseSlab) {
    return Number(tier?.baseFee || 0);
  }
  return Number(distanceSlab?.adminPerKmRate || 0);
};
const getAdminReferenceLabel = (distanceSlab, tier) => {
  if (distanceSlab?.isBaseSlab) {
    return `Admin tier charge: ${formatCurrency(getAdminReferencePrice(distanceSlab, tier))}`;
  }
  return `Admin tier price: ${formatCurrency(getAdminReferencePrice(distanceSlab, tier))}/km`;
};

const buildSlabLabel = (slab) => {
  const min = Number(slab.minOrderValue || 0);
  const max = slab.maxOrderValue === "" || slab.maxOrderValue === null || slab.maxOrderValue === undefined
    ? null
    : Number(slab.maxOrderValue);
  return max === null ? `Above Rs ${min}` : `Rs ${min} - Rs ${max}`;
};

export default function DeliveryPricing() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tier, setTier] = useState(null);
  const [distanceSlabs, setDistanceSlabs] = useState([]);
  const [orderValueSlabs, setOrderValueSlabs] = useState([]);
  const [rateMap, setRateMap] = useState({});
  const [baseSlabFlatFee, setBaseSlabFlatFee] = useState("0");

  const activeDistanceSlabs = useMemo(
    () => distanceSlabs.filter((slab) => slab?.isActive !== false),
    [distanceSlabs]
  );
  const baseDistanceSlab = useMemo(
    () => activeDistanceSlabs.find((slab) => slab?.isBaseSlab === true) || null,
    [activeDistanceSlabs]
  );
  const nonBaseDistanceSlabs = useMemo(
    () => activeDistanceSlabs.filter((slab) => slab?.isBaseSlab !== true),
    [activeDistanceSlabs]
  );

  useEffect(() => {
    const fetchPricing = async () => {
      try {
        setLoading(true);
        const response = await restaurantAPI.getDeliveryPricing();
        const data = response?.data?.data || {};
        const config = data.deliveryPricingConfig || {};
        const fetchedDistanceSlabs = Array.isArray(data.distanceSlabs) ? data.distanceSlabs : [];
        const fetchedOrderSlabs = Array.isArray(config.orderValueSlabs) ? config.orderValueSlabs : [];
        const fetchedRates = Array.isArray(config.customerDeliveryRates) ? config.customerDeliveryRates : [];
        const hasNonBaseDistanceSlabs = fetchedDistanceSlabs.some(
          (slab) => slab?.isActive !== false && slab?.isBaseSlab !== true
        );

        setTier(data.tier || null);
        setDistanceSlabs(fetchedDistanceSlabs);
        const normalizedOrderValueSlabs = fetchedOrderSlabs.map((slab) => ({
          _id: String(slab._id || createClientId()),
          minOrderValue: String(slab.minOrderValue ?? 0),
          maxOrderValue:
            slab.maxOrderValue === null || slab.maxOrderValue === undefined
              ? ""
              : String(slab.maxOrderValue),
        }));
        if (normalizedOrderValueSlabs.length === 0 && hasNonBaseDistanceSlabs) {
          normalizedOrderValueSlabs.push({
            _id: createClientId(),
            minOrderValue: "0",
            maxOrderValue: "",
          });
        }
        setOrderValueSlabs(normalizedOrderValueSlabs);

        const nextRateMap = {};
        fetchedRates.forEach((rate) => {
          const key = `${String(rate.orderValueSlabId)}::${String(rate.distanceSlabId)}`;
          nextRateMap[key] = String(rate.perKmRate ?? 0);
        });
        setRateMap(nextRateMap);
        setBaseSlabFlatFee(String(config.baseSlabFlatFee ?? 0));
      } catch (error) {
        console.error("Error loading delivery pricing:", error);
        toast.error(error?.response?.data?.message || "Failed to load delivery setup");
      } finally {
        setLoading(false);
      }
    };

    fetchPricing();
  }, []);

  const updateOrderSlab = (slabId, field, value) => {
    setOrderValueSlabs((prev) =>
      prev.map((slab) => (slab._id === slabId ? { ...slab, [field]: normalizeNumberInput(value) } : slab))
    );
  };

  const addOrderSlab = () => {
    setOrderValueSlabs((prev) => [
      ...prev,
      {
        _id: createClientId(),
        minOrderValue: "",
        maxOrderValue: "",
      },
    ]);
  };

  const removeOrderSlab = (slabId) => {
    setOrderValueSlabs((prev) => prev.filter((slab) => slab._id !== slabId));
    setRateMap((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((key) => {
        if (key.startsWith(`${slabId}::`)) {
          delete next[key];
        }
      });
      return next;
    });
  };

  const setRateValue = (orderValueSlabId, distanceSlabId, value) => {
    const key = `${orderValueSlabId}::${distanceSlabId}`;
    setRateMap((prev) => ({
      ...prev,
      [key]: normalizeNumberInput(value),
    }));
  };

  const handleSave = async () => {
    if (activeDistanceSlabs.length === 0) {
      toast.error("No active distance slabs found for your assigned tier");
      return;
    }

    const normalizedOrderSlabs = [];
    const normalizedBaseFlatFee = Number(baseSlabFlatFee || 0);
    if (!Number.isFinite(normalizedBaseFlatFee) || normalizedBaseFlatFee < 0) {
      toast.error("Base slab flat fee must be 0 or more");
      return;
    }
    for (let index = 0; index < orderValueSlabs.length; index += 1) {
      const slab = orderValueSlabs[index];
      const minOrderValue = Number(slab.minOrderValue);
      const maxOrderValue =
        slab.maxOrderValue === "" || slab.maxOrderValue === null || slab.maxOrderValue === undefined
          ? null
          : Number(slab.maxOrderValue);

      if (!Number.isFinite(minOrderValue) || minOrderValue < 0) {
        toast.error(`Invalid minimum order value in slab ${index + 1}`);
        return;
      }
      if (maxOrderValue !== null && (!Number.isFinite(maxOrderValue) || maxOrderValue <= minOrderValue)) {
        toast.error(`Maximum order value must be greater than minimum in slab ${index + 1}`);
        return;
      }

      normalizedOrderSlabs.push({
        _id: slab._id,
        label: buildSlabLabel({ minOrderValue, maxOrderValue }),
        minOrderValue,
        maxOrderValue,
      });
    }

    const customerDeliveryRates = [];
    for (const orderSlab of normalizedOrderSlabs) {
      for (const distanceSlab of activeDistanceSlabs) {
        const key = `${orderSlab._id}::${String(distanceSlab._id)}`;
        const rawRateValue = rateMap[key];
        if (distanceSlab?.isBaseSlab === true && (rawRateValue === "" || rawRateValue === undefined)) {
          continue;
        }
        const perKmRate = Number(rawRateValue || 0);
        if (!Number.isFinite(perKmRate) || perKmRate < 0) {
          const rateLabel = distanceSlab?.isBaseSlab === true ? "flat charge" : "rate";
          toast.error(`Invalid ${rateLabel} for ${buildSlabLabel(orderSlab)} and ${formatDistanceRange(distanceSlab)}`);
          return;
        }
        customerDeliveryRates.push({
          orderValueSlabId: orderSlab._id,
          distanceSlabId: String(distanceSlab._id),
          perKmRate,
        });
      }
    }

    try {
      setSaving(true);
      await restaurantAPI.updateDeliveryPricing({
        isEnabled: true,
        baseSlabFlatFee: normalizedBaseFlatFee,
        orderValueSlabs: normalizedOrderSlabs,
        customerDeliveryRates,
      });
      toast.success("Delivery setup updated successfully");
    } catch (error) {
      console.error("Error saving delivery pricing:", error);
      toast.error(
        getFriendlyDeliveryPricingError(error?.response?.data?.message)
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100">
      <div className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
          <button
            onClick={() => navigate("/restaurant/explore")}
            className="p-2 rounded-full text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900">Delivery Setup</h1>
            <p className="text-[11px] sm:text-xs text-slate-500">Configure customer delivery charges by order value and distance slabs</p>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto p-3 sm:p-4 space-y-4 sm:space-y-5">
        <div className="grid gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg bg-blue-50 p-2">
                <Layers className="w-4 h-4 text-blue-700" />
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Assigned tier</p>
                <p className="text-base font-semibold text-slate-900 mt-1">
                  {loading ? "Loading..." : tier?.name || "Not assigned"}
                </p>
                <p className="text-xs text-slate-600 mt-2 inline-block rounded-full bg-slate-100 px-2.5 py-1">
                  Base fee: Rs {Number(tier?.baseFee || 0).toFixed(2)}
                </p>
                {baseDistanceSlab && (
                  <p className="text-xs text-slate-600 mt-2 inline-block rounded-full bg-slate-100 px-2.5 py-1 ml-2">
                    Base slab: {formatDistanceRange(baseDistanceSlab)}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex items-start sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Order value slabs</h2>
                <p className="text-xs text-slate-500 mt-1">Create the bill amount ranges you want to price separately.</p>
                {nonBaseDistanceSlabs.length > 0 && orderValueSlabs.length === 0 && (
                  <p className="text-xs text-amber-600 mt-1">
                    Add at least one order value slab to set rates for non-base distance ranges.
                  </p>
                )}
              </div>
            <Button type="button" onClick={addOrderSlab} className="hidden sm:inline-flex gap-2 shrink-0 h-10 px-3 sm:px-4 rounded-xl bg-slate-900 text-white hover:bg-slate-800">
              <Plus className="w-4 h-4" />
              <span>Add slab</span>
            </Button>
          </div>

          <div className="space-y-3">
            {orderValueSlabs.map((slab, index) => (
              <div key={slab._id} className="border border-slate-200 rounded-xl p-3 bg-slate-50/60">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <p className="text-sm font-semibold text-slate-900">Slab {index + 1}</p>
                  <button
                    type="button"
                    onClick={() => removeOrderSlab(slab._id)}
                    className="h-9 w-9 rounded-lg border border-red-200 text-red-600 flex items-center justify-center hover:bg-red-50 transition-colors"
                    title={`Remove slab ${index + 1}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr] gap-3">
                  <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Min order value</label>
                  <input
                    value={slab.minOrderValue}
                    onChange={(e) => updateOrderSlab(slab._id, "minOrderValue", e.target.value)}
                    placeholder="0"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Max order value</label>
                  <input
                    value={slab.maxOrderValue}
                    onChange={(e) => updateOrderSlab(slab._id, "maxOrderValue", e.target.value)}
                    placeholder="Leave blank for open ended"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-400"
                  />
                </div>
                </div>
              </div>
            ))}
            {orderValueSlabs.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">
                No price slab added yet. Tap <span className="font-semibold">Add slab</span> to create one.
              </div>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={addOrderSlab}
            className="sm:hidden w-full h-11 rounded-xl border-dashed border-slate-300 text-slate-700 gap-2"
          >
            <Plus className="w-4 h-4" />
            Add more pricing slab
          </Button>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">Rate matrix</h2>
            <p className="text-xs text-slate-500 mt-1">
              Configure customer charges for all active distance slabs. Base slab takes flat amount; non-base uses per-km rates.
            </p>
          </div>

          {activeDistanceSlabs.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700">
              No active distance slabs are available for your assigned tier. Ask admin to configure tier delivery slabs first.
            </div>
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {orderValueSlabs.map((orderSlab) => (
                  <div key={orderSlab._id} className="rounded-xl border border-slate-200 bg-slate-50/40 p-3">
                    <div className="mb-3">
                      <p className="text-sm font-semibold text-slate-900">{buildSlabLabel(orderSlab)}</p>
                      <p className="text-xs text-slate-500 mt-1">Slab-wise customer charge</p>
                    </div>
                    <div className="space-y-3">
                      {activeDistanceSlabs.map((distanceSlab) => {
                        const cellKey = `${orderSlab._id}::${String(distanceSlab._id)}`;
                        return (
                          <div key={cellKey} className="rounded-lg bg-white border border-slate-200 p-3">
                            <div className="mb-2">
                              <p className="text-xs font-semibold text-slate-900">{formatDistanceRange(distanceSlab)}</p>
                              <p className="text-[11px] text-slate-500 mt-1">
                                {getAdminReferenceLabel(distanceSlab, tier)}
                              </p>
                              <p className="text-[11px] text-slate-500 mt-1">
                                {distanceSlab?.isBaseSlab === true ? "Flat charge" : "Per-km charge"}
                              </p>
                            </div>
                            <div className="relative">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">Rs</span>
                              <input
                                value={rateMap[cellKey] ?? ""}
                                onChange={(e) => setRateValue(orderSlab._id, String(distanceSlab._id), e.target.value)}
                                placeholder="0"
                                className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2.5 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-400"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {orderValueSlabs.length === 0 && (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">
                    No order value slab found. Add a slab to set per-km customer rates.
                  </div>
                )}
              </div>

              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full border-separate border-spacing-0 bg-white">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="sticky left-0 bg-slate-50 z-10 text-left text-xs font-semibold text-slate-600 p-3 border-b border-slate-200 min-w-[220px]">
                      Order value slab
                    </th>
                    {activeDistanceSlabs.map((distanceSlab) => (
                      <th
                        key={String(distanceSlab._id)}
                        className="text-left text-xs font-semibold text-slate-600 p-3 border-b border-slate-200 min-w-[170px]"
                      >
                        <div>{formatDistanceRange(distanceSlab)}</div>
                        <div className="text-[11px] font-normal text-slate-400 mt-1">
                          {getAdminReferenceLabel(distanceSlab, tier)}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {orderValueSlabs.map((orderSlab) => (
                    <tr key={orderSlab._id}>
                      <td className="sticky left-0 bg-white z-10 p-3 border-b border-slate-100 align-top">
                        <div className="text-sm font-medium text-slate-900">{buildSlabLabel(orderSlab)}</div>
                        <div className="text-xs text-slate-500 mt-1">Slab-wise customer charge</div>
                      </td>
                      {activeDistanceSlabs.map((distanceSlab) => {
                        const cellKey = `${orderSlab._id}::${String(distanceSlab._id)}`;
                        return (
                          <td key={cellKey} className="p-3 border-b border-slate-100 align-top">
                            <p className="text-[11px] text-slate-500 mb-2">
                              {getAdminReferenceLabel(distanceSlab, tier)}
                            </p>
                            <p className="text-[11px] text-slate-500 mb-2">
                              {distanceSlab?.isBaseSlab === true ? "Flat charge" : "Per-km charge"}
                            </p>
                            <div className="relative">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">Rs</span>
                              <input
                                value={rateMap[cellKey] ?? ""}
                                onChange={(e) => setRateValue(orderSlab._id, String(distanceSlab._id), e.target.value)}
                                placeholder="0"
                                className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-400"
                              />
                            </div>
                          </td>
                        );
                      })}
                  </tr>
                ))}
                {orderValueSlabs.length === 0 && (
                  <tr>
                    <td colSpan={activeDistanceSlabs.length + 1} className="p-4 text-sm text-slate-600">
                      No order value slab found. Add a slab to set customer rates.
                    </td>
                  </tr>
                  )}
                </tbody>
              </table>
              </div>
            </>
          )}
        </div>

        <div className="sticky bottom-0 z-20 bg-white/95 border-t border-slate-200 backdrop-blur py-3">
          <Button
            type="button"
            onClick={handleSave}
            disabled={loading || saving}
            className="w-full h-12 rounded-xl gap-2 bg-slate-900 hover:bg-slate-800 text-white shadow-lg"
          >
            <Save className="w-4 h-4" />
            {saving ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
    </div>
  );
}
