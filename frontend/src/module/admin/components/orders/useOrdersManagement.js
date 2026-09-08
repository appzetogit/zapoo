import { useState, useMemo, useEffect } from "react"
import { exportToCSV, exportToExcel, exportToPDF, exportToJSON } from "./ordersExportUtils"

export function useOrdersManagement(orders, statusKey, title) {
  const includeCancelColumn = statusKey === "food-on-the-way"

  const buildDefaultColumns = () => ({
    si: true,
    orderId: true,
    orderDate: true,
    customer: true,
    restaurant: true,
    foodItems: true,
    totalAmount: true,
    paymentType: true,
    paymentCollectionStatus: true,
    orderStatus: true,
    ...(includeCancelColumn ? { cancelOrder: true } : {}),
    actions: true,
  })

  const [searchQuery, setSearchQuery] = useState("")
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isViewOrderOpen, setIsViewOrderOpen] = useState(false)
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [filters, setFilters] = useState({
    paymentStatus: "",
    deliveryType: "",
    minAmount: "",
    maxAmount: "",
    fromDate: "",
    toDate: "",
    restaurant: "",
  })
  const [visibleColumns, setVisibleColumns] = useState(buildDefaultColumns)

  // OrdersPage is reused across /admin/orders/* routes; reset columns when tab changes.
  useEffect(() => {
    setVisibleColumns(buildDefaultColumns())
  }, [statusKey])

  const restaurants = useMemo(() => {
    return [...new Set(orders.map((o) => o.restaurant))]
  }, [orders])

  const filteredOrders = useMemo(() => {
    let result = [...orders]

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim()
      result = result.filter(
        (order) =>
          order.orderId.toLowerCase().includes(query) ||
          order.customerName.toLowerCase().includes(query) ||
          order.restaurant.toLowerCase().includes(query) ||
          order.customerPhone.includes(query) ||
          order.totalAmount.toString().includes(query),
      )
    }

    if (filters.paymentStatus) {
      result = result.filter((order) => order.paymentStatus === filters.paymentStatus)
    }

    if (filters.deliveryType) {
      result = result.filter((order) => order.deliveryType === filters.deliveryType)
    }

    if (filters.minAmount) {
      result = result.filter((order) => order.totalAmount >= parseFloat(filters.minAmount))
    }

    if (filters.maxAmount) {
      result = result.filter((order) => order.totalAmount <= parseFloat(filters.maxAmount))
    }

    if (filters.restaurant) {
      result = result.filter((order) => order.restaurant === filters.restaurant)
    }

    const parseOrderDate = (dateStr) => {
      const months = {
        JAN: "01",
        FEB: "02",
        MAR: "03",
        APR: "04",
        MAY: "05",
        JUN: "06",
        JUL: "07",
        AUG: "08",
        SEP: "09",
        OCT: "10",
        NOV: "11",
        DEC: "12",
      }
      const parts = dateStr.split(" ")
      if (parts.length === 3) {
        const day = parts[0].padStart(2, "0")
        const month = months[parts[1].toUpperCase()] || "01"
        const year = parts[2]
        return new Date(`${year}-${month}-${day}`)
      }
      return new Date(dateStr)
    }

    if (filters.fromDate) {
      result = result.filter((order) => {
        const orderDate = parseOrderDate(order.date)
        const fromDate = new Date(filters.fromDate)
        return orderDate >= fromDate
      })
    }

    if (filters.toDate) {
      result = result.filter((order) => {
        const orderDate = parseOrderDate(order.date)
        const toDate = new Date(filters.toDate)
        toDate.setHours(23, 59, 59, 999)
        return orderDate <= toDate
      })
    }

    return result
  }, [orders, searchQuery, filters])

  const count = filteredOrders.length

  const activeFiltersCount = useMemo(() => {
    return Object.values(filters).filter((value) => value !== "").length
  }, [filters])

  const handleApplyFilters = () => {
    setIsFilterOpen(false)
  }

  const handleResetFilters = () => {
    setFilters({
      paymentStatus: "",
      deliveryType: "",
      minAmount: "",
      maxAmount: "",
      fromDate: "",
      toDate: "",
      restaurant: "",
    })
  }

  const handleExport = (format) => {
    const filename = title.toLowerCase().replace(/\s+/g, "_")
    switch (format) {
      case "csv":
        exportToCSV(filteredOrders, filename)
        break
      case "excel":
        exportToExcel(filteredOrders, filename)
        break
      case "pdf":
        exportToPDF(filteredOrders, filename)
        break
      case "json":
        exportToJSON(filteredOrders, filename)
        break
      default:
        break
    }
  }

  const handleViewOrder = (order) => {
    setSelectedOrder(order)
    setIsViewOrderOpen(true)
  }

  const handlePrintOrder = async (order) => {
    try {
      const { default: jsPDF } = await import("jspdf")
      const { default: autoTable } = await import("jspdf-autotable")

      const doc = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      })

      doc.setFontSize(18)
      doc.setTextColor(30, 30, 30)
      doc.text("Order Invoice", 105, 20, { align: "center" })

      doc.setFontSize(12)
      doc.setTextColor(100, 100, 100)
      const orderId = order.orderId || order.id || order.subscriptionId || "N/A"
      doc.text(`Order ID: ${orderId}`, 105, 28, { align: "center" })

      doc.setFontSize(10)
      const orderDate = order.date && order.time ? `${order.date}, ${order.time}` : order.date || new Date().toLocaleDateString()
      doc.text(`Date: ${orderDate}`, 105, 34, { align: "center" })

      let startY = 45

      if (order.customerName || order.customerPhone) {
        doc.setFontSize(12)
        doc.setTextColor(30, 30, 30)
        doc.text("Customer Information", 14, startY)
        startY += 8

        doc.setFontSize(10)
        doc.setTextColor(60, 60, 60)
        if (order.customerName) {
          doc.text(`Name: ${order.customerName}`, 14, startY)
          startY += 6
        }
        if (order.customerPhone) {
          doc.text(`Phone: ${order.customerPhone}`, 14, startY)
          startY += 6
        }
        startY += 5
      }

      if (order.restaurant) {
        doc.setFontSize(12)
        doc.setTextColor(30, 30, 30)
        doc.text("Restaurant", 14, startY)
        startY += 8

        doc.setFontSize(10)
        doc.setTextColor(60, 60, 60)
        doc.text(order.restaurant, 14, startY)
        startY += 10
      }

      if (order.deliveryType) {
        doc.setFontSize(10)
        doc.text(`Delivery Type: ${order.deliveryType}`, 14, startY)
        startY += 8
      }

      if (order.items && Array.isArray(order.items) && order.items.length > 0) {
        const tableData = order.items.map((item) => [
          item.quantity || 1,
          item.name || "Unknown Item",
          `Rs.${(item.price || 0).toFixed(2)}`,
          `Rs.${((item.quantity || 1) * (item.price || 0)).toFixed(2)}`,
        ])

        autoTable(doc, {
          startY,
          head: [["Qty", "Item Name", "Price", "Total"]],
          body: tableData,
          theme: "striped",
          headStyles: {
            fillColor: [59, 130, 246],
            textColor: 255,
            fontStyle: "bold",
            fontSize: 10,
          },
          bodyStyles: {
            fontSize: 9,
            textColor: [30, 30, 30],
          },
          alternateRowStyles: {
            fillColor: [245, 247, 250],
          },
          styles: {
            cellPadding: 4,
            lineColor: [200, 200, 200],
            lineWidth: 0.5,
          },
          columnStyles: {
            0: { cellWidth: 20, halign: "center" },
            1: { cellWidth: 80 },
            2: { cellWidth: 35, halign: "right" },
            3: { cellWidth: 35, halign: "right", fontStyle: "bold" },
          },
          margin: { left: 14, right: 14 },
        })

        startY = doc.lastAutoTable.finalY + 10
      }

      if (order.totalAmount) {
        doc.setFontSize(14)
        doc.setTextColor(30, 30, 30)
        doc.setFont(undefined, "bold")
        const totalAmount = typeof order.totalAmount === "number" ? order.totalAmount.toFixed(2) : order.totalAmount
        doc.text(`Total Amount: Rs.${totalAmount}`, 14, startY)
        startY += 8
      }

      if (order.paymentStatus) {
        doc.setFontSize(10)
        doc.setTextColor(100, 100, 100)
        doc.setFont(undefined, "normal")
        doc.text(`Payment Status: ${order.paymentStatus}`, 14, startY)
        startY += 6
      }

      if (order.orderStatus) {
        doc.setFontSize(10)
        doc.text(`Order Status: ${order.orderStatus}`, 14, startY)
      }

      const filename = `Invoice_${orderId}_${new Date().toISOString().split("T")[0]}.pdf`
      doc.save(filename)
    } catch (error) {
      console.error("Error generating PDF invoice:", error)
      alert("Failed to download PDF invoice. Please try again.")
    }
  }

  const toggleColumn = (columnKey) => {
    setVisibleColumns((prev) => ({
      ...prev,
      [columnKey]: !prev[columnKey],
    }))
  }

  const resetColumns = () => {
    setVisibleColumns(buildDefaultColumns())
  }

  return {
    searchQuery,
    setSearchQuery,
    isFilterOpen,
    setIsFilterOpen,
    isSettingsOpen,
    setIsSettingsOpen,
    isViewOrderOpen,
    setIsViewOrderOpen,
    selectedOrder,
    filters,
    setFilters,
    visibleColumns,
    filteredOrders,
    count,
    activeFiltersCount,
    restaurants,
    handleApplyFilters,
    handleResetFilters,
    handleExport,
    handleViewOrder,
    handlePrintOrder,
    toggleColumn,
    resetColumns,
  }
}
