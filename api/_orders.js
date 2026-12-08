// Read-only order records for the FICTIONAL brand. A real version would call the Shopify Orders API.
// Dates are days from today, so the demo never goes stale.
const RAW = {
  TT10482: { placed: -4, status: "Shipped", courier: "Delhivery", eta: 1, payment: "Prepaid", items: "Indigo block-print kurta (M)", total: 1499 },
  TT10477: { placed: -2, status: "Packed, ships within 1 working day", eta: 4, payment: "COD", items: "Mustard palazzo set (Free size)", total: 1899 },
  TT10455: { placed: -10, status: "Delivered", delivered: -6, courier: "Blue Dart", payment: "Prepaid", items: "Ivory chikankari kurta (L)", total: 2299 },
  TT10431: { placed: -18, status: "Delivered", delivered: -13, courier: "Delhivery", payment: "COD", items: "Rust cotton dupatta", total: 799 },
  TT10419: { placed: -1, status: "Confirmed, not yet packed", eta: 5, payment: "Prepaid", items: "Green ajrakh kurta (S), Black palazzo", total: 2598 },
  TT10398: { placed: -14, status: "In transit, delayed at hub", courier: "Ecom Express", eta: -8, payment: "Prepaid", items: "Pink anarkali kurta (XL)", total: 2899 },
};

const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export function getOrder(id) {
  const o = RAW[id];
  if (!o) return null;
  const out = { ...o };
  for (const k of ["placed", "eta", "delivered"]) if (k in o) out[k] = day(o[k]);
  return out;
}

export function lookupOrders(text) {
  const ids = [...new Set((String(text).toUpperCase().match(/\bTT\s?\d{5}\b/g) || []).map(x => x.replace(/\s/, "")))];
  return ids.map(id => { const o = getOrder(id); return o ? { id, ...o } : { id, not_found: true }; });
}
