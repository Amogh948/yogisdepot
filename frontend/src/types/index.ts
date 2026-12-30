export type UserRole = "admin" | "vendor" | "customer";

export interface User {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  role: UserRole;
  avatar?: string;
  isActive: boolean;
  isEmailVerified: boolean;
  vendorId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccess<T> {
  success: true;
  message: string;
  data: T;
  pagination?: Pagination;
}

export interface Category {
  id?: string;
  _id?: string;
  name: string;
  slug: string;
  description?: string;
  image?: string;
  parentId?: string | null;
  isActive: boolean;
  /** Products assigned to this category (admin list). */
  productCount?: number;
  children?: Category[];
}

export interface VendorSummary {
  id?: string;
  _id?: string;
  businessName: string;
  slug: string;
  logo?: string;
}

export interface Product {
  id?: string;
  _id?: string;
  name: string;
  slug: string;
  description: string;
  shortDescription?: string;
  sku: string;
  vendorId: VendorSummary | string;
  categoryId: { name: string; slug: string } | string;
  brand?: string;
  festivalId?: string | null;
  images: string[];
  thumbnail?: string;
  price: number;
  compareAtPrice?: number;
  discount: number;
  stock: number;
  lowStockThreshold: number;
  unit: string;
  ingredients?: string;
  allergens?: string[];
  nutritionInformation?: {
    calories?: number;
    protein?: number;
    carbohydrates?: number;
    fat?: number;
    fiber?: number;
    sugar?: number;
  };
  tags: string[];
  isVegetarian: boolean;
  isVegan: boolean;
  isFeatured: boolean;
  isActive: boolean;
  /** When true, skip the per-order quantity cap (stock still applies). */
  unlimitedQuantity?: boolean;
  foodType?: string;
  dietaryTags?: string[];
  calories?: number;
  servingSize?: string;
  storageInstructions?: string;
  usageInstructions?: string;
  rating: number;
  reviewCount: number;
  /** Original/MRP in cents when provided by API. */
  mrpCents?: number;
  sellingPriceCents?: number;
  discountCents?: number;
  discountPercentage?: number;
  returnWindowDays?: number;
  deliveryEstimateDays?: number;
  /** False when this product can only be added as part of another product. */
  sellIndependently?: boolean;
  /** When false, included children are display-only if the parent has a price. */
  addChildPricesToParent?: boolean;
  childProducts?: Array<{
    productId: string;
    quantity: number;
    name?: string;
    price?: number;
    image?: string;
  }>;
}

export interface CartItem {
  productId: string;
  quantity: number;
  product: Product;
  lineTotal: number;
  inStock: boolean;
  /** Present when this line was added automatically with a parent product. */
  parentProductId?: string;
  locked?: boolean;
}

export interface Cart {
  id: string;
  items: CartItem[];
  subtotal: number;
  itemCount: number;
}

export interface Address {
  id?: string;
  _id?: string;
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  landmark?: string;
  addressType: "home" | "work" | "other";
  isDefault: boolean;
}

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "packed"
  | "shipped"
  | "out_for_delivery"
  | "delivered"
  | "cancelled"
  | "returned"
  | "refunded";

export interface OrderItem {
  productId: string;
  vendorId: string;
  productName: string;
  productImage?: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  fulfillmentStatus: OrderStatus;
  /** Present when this line was included by a parent/kit product. */
  parentProductId?: string;
}

export interface Order {
  id?: string;
  _id?: string;
  orderNumber: string;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  shippingFee: number;
  tax: number;
  total: number;
  subtotalCents?: number;
  productDiscountCents?: number;
  scratchDiscountCents?: number;
  couponDiscountCents?: number;
  deliveryFeeCents?: number;
  platformFeeCents?: number;
  handlingFeeCents?: number;
  taxCents?: number;
  totalCents?: number;
  taxSnapshot?: {
    jurisdiction?: string;
    components?: Array<{ type: string; taxAmountCents: number; rateBps?: number }>;
    taxableAmountCents?: number;
    excludedNonTaxableAmountCents?: number;
    excludesNonTaxableItems?: boolean;
    excludesGroceries?: boolean;
    groceryOnlyCart?: boolean;
    hasTaxableGrocery?: boolean;
    deliveryFeeTaxed?: boolean;
  };
  coupon?: { code: string; amount: number; amountCents?: number; feeCategory?: string };
  couponFeeCategory?: string;
  shippingAddress: Address;
  paymentMethod: "cod" | "square" | "mock_online" | "razorpay" | "interac" | "manual";
  paymentStatus: string;
  orderStatus: OrderStatus;
  trackingNumber?: string;
  trackingUrl?: string;
  notes?: string;
  cancelledAt?: string;
  cancellationReason?:
    | "changed_my_mind"
    | "better_deal"
    | "ordered_by_mistake"
    | "delivery_too_long"
    | "other";
  cancellationBetterDealDetails?: string;
  cancellationFeedbackAt?: string;
  refundRequestStatus?: "requested" | "approved" | "rejected";
  refundRequestedAt?: string;
  refundRequestReason?: string;
  refundRequestResolvedAt?: string;
  refundRequestAdminNote?: string;
  createdAt: string;
}

export interface Review {
  id?: string;
  _id?: string;
  rating: number;
  title?: string;
  comment: string;
  images?: string[];
  isVerifiedPurchase: boolean;
  customerId?: { firstName: string; lastName: string };
  createdAt: string;
}

export interface Vendor {
  id?: string;
  _id?: string;
  businessName: string;
  slug: string;
  description?: string;
  email: string;
  phone: string;
  logo?: string;
  status: string;
  approvalStatus: string;
  commissionRate: number;
  address: {
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  userId?: { firstName: string; lastName: string; email: string; phone?: string };
}

export interface Coupon {
  id?: string;
  _id?: string;
  couponCode: string;
  discountType: "percentage" | "fixed";
  /** fixed = cents; percentage = percent points */
  discountValue: number;
  minimumOrderValue: number;
  minimumOrderValueCents?: number;
  maximumDiscount?: number;
  maximumDiscountCents?: number;
  startDate: string;
  endDate: string;
  usageLimit?: number;
  usedCount: number;
  perUserLimit: number;
  isActive: boolean;
  assignedCustomerEmail?: string;
  feeCategory?: "product" | "delivery" | "platform" | "handling" | "small_cart";
}

export interface NotificationItem {
  id?: string;
  _id?: string;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export function entityId(value: { id?: string; _id?: string } | string): string {
  if (typeof value === "string") return value;
  return value.id || value._id || "";
}

export function mediaUrl(url?: string): string {
  if (!url) return "";
  if (url.startsWith("http") || url.startsWith("data:")) return url;
  const path = url.startsWith("/") ? url : `/${url}`;
  const configured = (import.meta.env.VITE_API_URL || "").trim();
  if (configured.startsWith("http")) {
    return `${new URL(configured).origin}${path}`;
  }
  return path;
}
