import type { Address, Coupon, Order, Pagination, Product, User, Vendor } from "../../types";
import { api, unwrap } from "./client";

export type AdminMerchandising = {
  id?: string;
  _id?: string;
  name: string;
  slug: string;
  subtitle?: string;
  placement: "home" | "offers" | "gifts" | "festival";
  festivalTheme?: "diwali" | "navratri" | "holi" | "eid" | "generic" | null;
  image?: string;
  images?: string[];
  sortOrder: number;
  isActive: boolean;
  startDate?: string | null;
  endDate?: string | null;
  productIds: string[];
  productCount?: number;
  products?: Array<{
    id: string;
    name: string;
    slug: string;
    thumbnail?: string;
    isActive?: boolean;
    price?: number;
  }>;
};

export type AdminBrand = {
  id?: string;
  _id?: string;
  name: string;
  slug: string;
  description?: string;
  logoUrl?: string;
  isActive: boolean;
  productCount?: number;
};

export type BrandBulkMode = "delete_products" | "delete_brands" | "delete_brands_and_products";

export type ExhibitionLead = {
  id?: string;
  _id?: string;
  name: string;
  phone: string;
  email: string;
  quadrant: "NW" | "NE" | "SW" | "SE" | "Other";
  createdAt?: string;
};

export type AdminDeliveryLocation = {
  id?: string;
  _id?: string;
  name: string;
  country: string;
  province: string;
  city?: string;
  postalCodePrefix?: string;
  areaNames?: string[];
  deliveryFeeCents?: number;
  freeShippingThresholdCents?: number;
  superfastDeliveryFeeCents?: number;
  sameDayEnabled?: boolean;
  sameDayCutoffTime?: string;
  isActive: boolean;
  sortOrder: number;
};

export type AdminHomeSection = {
  id?: string;
  _id?: string;
  key: "bestsellers" | "deals" | "featured" | "new_arrivals";
  title: string;
  subtitle?: string;
  productIds: string[];
  productCount?: number;
  isActive: boolean;
  sortOrder: number;
  products?: Array<{
    id: string;
    name: string;
    slug: string;
    thumbnail?: string;
    isActive?: boolean;
    price?: number;
  }>;
};

export const adminApi = {
  analytics: () => unwrap<Record<string, unknown>>(api.get("/admin/analytics")),
  settings: () => unwrap<Record<string, unknown>>(api.get("/admin/settings")),
  updateSettings: (payload: Record<string, unknown>) => unwrap<Record<string, unknown>>(api.patch("/admin/settings", payload)),
  customers: async (search?: string) => {
    const result = await unwrap<User[]>(api.get("/admin/customers", { params: { search } }));
    return { items: result.data, pagination: result.pagination as Pagination };
  },
  customer: (id: string) => unwrap<User & { addresses?: Address[] }>(api.get(`/admin/customers/${id}`)),
  createCustomer: (payload: Record<string, unknown>) =>
    unwrap<User & { addresses?: Address[] }>(api.post("/admin/customers", payload)),
  updateCustomer: (id: string, payload: Record<string, unknown>) =>
    unwrap<User & { addresses?: Address[] }>(api.put(`/admin/customers/${id}`, payload)),
  setCustomerActive: (id: string, isActive: boolean) => unwrap<User>(api.patch(`/admin/customers/${id}`, { isActive })),
  vendors: async (params?: Record<string, string>) => {
    const result = await unwrap<Vendor[]>(api.get("/admin/vendors", { params }));
    return { items: result.data, pagination: result.pagination as Pagination };
  },
  vendor: (id: string) => unwrap<Vendor>(api.get(`/admin/vendors/${id}`)),
  createVendor: (payload: Record<string, unknown>) => unwrap<Vendor>(api.post("/admin/vendors", payload)),
  updateVendor: (id: string, payload: Record<string, unknown>) => unwrap<Vendor>(api.put(`/admin/vendors/${id}`, payload)),
  deleteVendor: (id: string) => unwrap<null>(api.delete(`/admin/vendors/${id}`)),
  vendorStatus: (id: string, payload: Record<string, unknown>) => unwrap<Vendor>(api.patch(`/admin/vendors/${id}/status`, payload)),
  categories: () => unwrap<unknown[]>(api.get("/admin/categories")),
  category: (id: string) => unwrap<unknown>(api.get(`/admin/categories/${id}`)),
  createCategory: (payload: Record<string, unknown>) => unwrap<unknown>(api.post("/admin/categories", payload)),
  updateCategory: (id: string, payload: Record<string, unknown>) => unwrap<unknown>(api.put(`/admin/categories/${id}`, payload)),
  deleteCategory: (id: string) => unwrap<null>(api.delete(`/admin/categories/${id}`)),
  products: async (params?: Record<string, unknown>) => {
    const result = await unwrap<Product[]>(api.get("/admin/products", { params }));
    return { items: result.data, pagination: result.pagination as Pagination };
  },
  productStack: (id: string) => unwrap<Record<string, unknown>>(api.get(`/admin/products/${id}`)),
  createProduct: (payload: Record<string, unknown>) => unwrap<Product>(api.post("/admin/products", payload)),
  createProductWizard: (payload: Record<string, unknown>) => unwrap<Product>(api.post("/admin/products/wizard", payload)),
  updateProductStack: (id: string, payload: Record<string, unknown>) =>
    unwrap<Record<string, unknown>>(api.put(`/admin/products/${id}/stack`, payload)),
  updateProduct: (id: string, payload: Record<string, unknown>) => unwrap<Product>(api.put(`/admin/products/${id}`, payload)),
  productStatus: (id: string, isActive: boolean) => unwrap<Product>(api.patch(`/admin/products/${id}/status`, { isActive })),
  deleteProduct: (id: string) => unwrap<Product>(api.delete(`/admin/products/${id}`)),
  bulkDeleteProducts: (productIds: string[]) =>
    unwrap<{ deleted: number; failed: Array<{ productId: string; message: string }>; total: number }>(
      api.post("/admin/products/bulk-delete", { productIds }),
    ),
  cloneProduct: (id: string) => unwrap<Record<string, unknown>>(api.post(`/admin/products/${id}/clone`)),
  downloadProductCsvTemplate: async () => {
    const response = await api.get("/admin/products/csv-template", { responseType: "blob" });
    return response.data as Blob;
  },
  previewProductCsv: (file: File) => {
    const body = new FormData();
    body.append("file", file);
    return unwrap<{
      commit: boolean;
      total: number;
      created: number;
      updated: number;
      failed: number;
      rows: Array<{
        rowNumber: number;
        action: "create" | "update" | "skip";
        skuCode?: string;
        productId?: string;
        name?: string;
        ok: boolean;
        errors: string[];
      }>;
    }>(api.post("/admin/products/csv-preview", body, { headers: { "Content-Type": "multipart/form-data" } }));
  },
  importProductCsv: (file: File) => {
    const body = new FormData();
    body.append("file", file);
    return unwrap<{
      commit: boolean;
      total: number;
      created: number;
      updated: number;
      failed: number;
      rows: Array<{
        rowNumber: number;
        action: "create" | "update" | "skip";
        skuCode?: string;
        productId?: string;
        name?: string;
        ok: boolean;
        errors: string[];
      }>;
    }>(api.post("/admin/products/csv-import", body, { headers: { "Content-Type": "multipart/form-data" } }));
  },
  brands: () => unwrap<AdminBrand[]>(api.get("/admin/brands")),
  createBrand: (payload: Record<string, unknown>) => unwrap<AdminBrand>(api.post("/admin/brands", payload)),
  updateBrand: (id: string, payload: Record<string, unknown>) => unwrap<AdminBrand>(api.put(`/admin/brands/${id}`, payload)),
  deleteBrand: (id: string) => unwrap<null>(api.delete(`/admin/brands/${id}`)),
  bulkBrands: (payload: { brandIds: string[]; mode: BrandBulkMode }) =>
    unwrap<{ deletedBrands: number; deletedProducts: number; unlinkedProducts: number }>(
      api.post("/admin/brands/bulk", payload),
    ),
  taxCategories: () =>
    unwrap<
      Array<{
        id?: string;
        _id?: string;
        name: string;
        code: string;
        taxability: "TAXABLE" | "ZERO_RATED" | "EXEMPT";
        isActive?: boolean;
      }>
    >(api.get("/admin/tax-categories")),
  taxRates: () =>
    unwrap<
      Array<{
        id?: string;
        _id?: string;
        province: string;
        component: string;
        rateBps: number;
        effectiveFrom: string;
        effectiveTo?: string | null;
        isActive: boolean;
        appliesToAllTaxable?: boolean;
      }>
    >(api.get("/admin/tax-rates")),
  createTaxRate: (payload: Record<string, unknown>) => unwrap<unknown>(api.post("/admin/tax-rates", payload)),
  updateTaxRate: (id: string, payload: Record<string, unknown>) =>
    unwrap<unknown>(api.patch(`/admin/tax-rates/${id}`, payload)),
  warehouses: () => unwrap<unknown[]>(api.get("/admin/warehouses")),
  skus: () => unwrap<unknown[]>(api.get("/admin/skus")),
  inventory: () => unwrap<unknown[]>(api.get("/admin/inventory")),
  scratchCampaigns: () => unwrap<unknown[]>(api.get("/admin/scratch-campaigns")),
  createScratchCampaign: (payload: Record<string, unknown>) => unwrap<unknown>(api.post("/admin/scratch-campaigns", payload)),
  orders: async (params?: Record<string, unknown>) => {
    const result = await unwrap<Order[]>(api.get("/admin/orders", { params }));
    return { items: result.data, pagination: result.pagination as Pagination };
  },
  downloadOrderReport: async (date: string) => {
    const response = await api.get("/admin/orders/export", { params: { date }, responseType: "blob" });
    return response.data as Blob;
  },
  order: (id: string) => unwrap<Order>(api.get(`/admin/orders/${id}`)),
  deleteOrder: (id: string) => unwrap<{ id: string; orderNumber: string }>(api.delete(`/admin/orders/${id}`)),
  createOrder: (payload: Record<string, unknown>) => unwrap<Order>(api.post("/admin/orders", payload)),
  orderStatus: (
    id: string,
    statusOrPayload: string | { status: string; trackingNumber?: string; trackingUrl?: string },
  ) => {
    const payload = typeof statusOrPayload === "string" ? { status: statusOrPayload } : statusOrPayload;
    return unwrap<Order>(api.patch(`/admin/orders/${id}/status`, payload));
  },
  syncSquarePayment: (id: string) => unwrap<Order>(api.post(`/admin/orders/${id}/sync-square-payment`)),
  markPaymentReceived: (id: string, payload?: { adminNote?: string; confirmOrder?: boolean }) =>
    unwrap<Order>(api.post(`/admin/orders/${id}/mark-payment-received`, payload || {})),
  sendOrderEmail: (id: string, email: string) =>
    unwrap<{ to: string; result: string }>(api.post(`/admin/orders/${id}/email`, { email })),
  sendPaymentLink: (id: string, email?: string) =>
    unwrap<{ sentTo: string; expiresAt?: string }>(api.post(`/admin/orders/${id}/payment-link`, email ? { email } : {})),
  approveRefundRequest: (id: string, payload?: { adminNote?: string }) =>
    unwrap<Order>(api.post(`/admin/orders/${id}/refund-request/approve`, payload || {})),
  rejectRefundRequest: (id: string, payload?: { adminNote?: string }) =>
    unwrap<Order>(api.post(`/admin/orders/${id}/refund-request/reject`, payload || {})),
  coupons: async () => {
    const result = await unwrap<Coupon[]>(api.get("/admin/coupons"));
    return result.data;
  },
  createCoupon: (payload: Record<string, unknown>) => unwrap<Coupon>(api.post("/admin/coupons", payload)),
  updateCoupon: (id: string, payload: Record<string, unknown>) =>
    unwrap<Coupon>(api.put(`/admin/coupons/${id}`, payload)),
  deleteCoupon: (id: string) => unwrap<Coupon>(api.delete(`/admin/coupons/${id}`)),
  reviews: async () => {
    const result = await unwrap<unknown[]>(api.get("/admin/reviews"));
    return result.data;
  },
  moderateReview: (id: string, isApproved: boolean) => unwrap<unknown>(api.patch(`/admin/reviews/${id}`, { isApproved })),
  merchandising: () => unwrap<AdminMerchandising[]>(api.get("/admin/merchandising")),
  merchandisingItem: (id: string) => unwrap<AdminMerchandising>(api.get(`/admin/merchandising/${id}`)),
  createMerchandising: (payload: Record<string, unknown>) =>
    unwrap<AdminMerchandising>(api.post("/admin/merchandising", payload)),
  updateMerchandising: (id: string, payload: Record<string, unknown>) =>
    unwrap<AdminMerchandising>(api.put(`/admin/merchandising/${id}`, payload)),
  deleteMerchandising: (id: string) => unwrap<null>(api.delete(`/admin/merchandising/${id}`)),
  homeSections: () => unwrap<AdminHomeSection[]>(api.get("/admin/home-sections")),
  homeSection: (keyOrId: string) => unwrap<AdminHomeSection>(api.get(`/admin/home-sections/${keyOrId}`)),
  updateHomeSection: (keyOrId: string, payload: Record<string, unknown>) =>
    unwrap<AdminHomeSection>(api.put(`/admin/home-sections/${keyOrId}`, payload)),
  productMerchandising: (productId: string) =>
    unwrap<Array<{ id?: string; _id?: string; name: string; placement: string; isActive: boolean }>>(
      api.get(`/admin/products/${productId}/merchandising`),
    ),
  setProductMerchandising: (productId: string, collectionIds: string[]) =>
    unwrap<unknown>(api.put(`/admin/products/${productId}/merchandising`, { collectionIds })),
  deliveryLocations: () => unwrap<AdminDeliveryLocation[]>(api.get("/admin/delivery-locations")),
  downloadDeliveryCsvTemplate: async () => {
    const response = await api.get("/admin/delivery-locations/csv-template", { responseType: "blob" });
    return response.data as Blob;
  },
  previewDeliveryCsv: (file: File) => {
    const body = new FormData();
    body.append("file", file);
    return unwrap<{
      total: number;
      created: number;
      updated: number;
      failed: number;
      rows: Array<{ rowNumber: number; postalCodePrefix?: string; ok: boolean; errors: string[] }>;
    }>(api.post("/admin/delivery-locations/csv-preview", body, { headers: { "Content-Type": "multipart/form-data" } }));
  },
  importDeliveryCsv: (file: File) => {
    const body = new FormData();
    body.append("file", file);
    return unwrap<{
      total: number;
      created: number;
      updated: number;
      failed: number;
      rows: Array<{ rowNumber: number; postalCodePrefix?: string; ok: boolean; errors: string[] }>;
    }>(api.post("/admin/delivery-locations/csv-import", body, { headers: { "Content-Type": "multipart/form-data" } }));
  },
  deliveryLocation: (id: string) => unwrap<AdminDeliveryLocation>(api.get(`/admin/delivery-locations/${id}`)),
  createDeliveryLocation: (payload: Record<string, unknown>) =>
    unwrap<AdminDeliveryLocation>(api.post("/admin/delivery-locations", payload)),
  updateDeliveryLocation: (id: string, payload: Record<string, unknown>) =>
    unwrap<AdminDeliveryLocation>(api.put(`/admin/delivery-locations/${id}`, payload)),
  deleteDeliveryLocation: (id: string) => unwrap<null>(api.delete(`/admin/delivery-locations/${id}`)),
  exhibitionLeads: () => unwrap<ExhibitionLead[]>(api.get("/admin/exhibition-leads")),
  deleteExhibitionLead: (id: string) => unwrap<null>(api.delete(`/admin/exhibition-leads/${id}`)),
};

export const vendorApi = {
  me: () => unwrap<Vendor>(api.get("/vendors/me")),
  updateMe: (payload: Record<string, unknown>) => unwrap<Vendor>(api.patch("/vendors/me", payload)),
  analytics: () => unwrap<Record<string, unknown>>(api.get("/vendors/analytics")),
  products: async (params?: Record<string, unknown>) => {
    const result = await unwrap<Product[]>(api.get("/vendors/products", { params }));
    return { items: result.data, pagination: result.pagination as Pagination };
  },
  createProduct: (payload: Record<string, unknown>) => unwrap<Product>(api.post("/vendors/products", payload)),
  updateProduct: (id: string, payload: Record<string, unknown>) => unwrap<Product>(api.put(`/vendors/products/${id}`, payload)),
  productStatus: (id: string, isActive: boolean) => unwrap<Product>(api.patch(`/vendors/products/${id}/status`, { isActive })),
  adjustInventory: (id: string, payload: Record<string, unknown>) => unwrap<Product>(api.post(`/vendors/products/${id}/inventory`, payload)),
  orders: async () => {
    const result = await unwrap<Order[]>(api.get("/vendors/orders"));
    return { items: result.data, pagination: result.pagination as Pagination };
  },
  order: (id: string) => unwrap<Order>(api.get(`/vendors/orders/${id}`)),
  orderStatus: (id: string, status: string) => unwrap<Order>(api.patch(`/vendors/orders/${id}/status`, { status })),
};
