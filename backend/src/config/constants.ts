export const APP_NAME = "Yogi's Depot";
export const API_PREFIX = "/api/v1";

export const USER_ROLES = ["admin", "vendor", "customer"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const VENDOR_APPROVAL_STATUSES = [
  "pending",
  "approved",
  "rejected",
] as const;
export type VendorApprovalStatus = (typeof VENDOR_APPROVAL_STATUSES)[number];

export const VENDOR_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "suspended",
  "active",
  "inactive",
] as const;
export type VendorStatus = (typeof VENDOR_STATUSES)[number];

export const ADDRESS_TYPES = ["home", "work", "other"] as const;
export type AddressType = (typeof ADDRESS_TYPES)[number];

/** Visual atmosphere for Festival Store detail pages. */
export const FESTIVAL_THEMES = ["diwali", "navratri", "holi", "eid", "generic"] as const;
export type FestivalTheme = (typeof FESTIVAL_THEMES)[number];

export const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "processing",
  "packed",
  "shipped",
  "out_for_delivery",
  "delivered",
  "cancelled",
  "returned",
  "refunded",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Methods accepted for customer checkouts. */
export const PAYMENT_METHODS = ["square", "mock_online", "interac"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** Includes legacy + admin-only values stored on orders. */
export const ORDER_PAYMENT_METHODS = ["cod", "square", "mock_online", "razorpay", "interac", "manual"] as const;
export type OrderPaymentMethod = (typeof ORDER_PAYMENT_METHODS)[number];
/** Admin phone/manual order payment choices. */
export const ADMIN_ORDER_PAYMENT_METHODS = ["manual", "interac", "cod", "square"] as const;

export const COUPON_FEE_CATEGORIES = [
  "product",
  "delivery",
  "platform",
  "handling",
  "small_cart",
] as const;
export type CouponFeeCategory = (typeof COUPON_FEE_CATEGORIES)[number];
export type AdminOrderPaymentMethod = (typeof ADMIN_ORDER_PAYMENT_METHODS)[number];

export const DISCOUNT_TYPES = ["percentage", "fixed"] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

export const INVENTORY_TYPES = [
  "sale",
  "restock",
  "adjustment",
  "return",
  "damage",
] as const;
export type InventoryType = (typeof INVENTORY_TYPES)[number];

export const COOKIE_NAME = "yd_token";
export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

/** Per-order quantity cap when a product does not have unlimitedQuantity enabled. */
export const MAX_ORDER_QUANTITY = 99;
/** Absolute ceiling accepted by cart APIs (stock / per-order rules still apply in the service). */
export const ABSOLUTE_MAX_ORDER_QUANTITY = 9999;

/** @deprecated Checkout tax uses CanadianTaxRate — not this flat rate. */
export const DEFAULT_TAX_RATE = 0;
/** CAD cents defaults for Canada market */
export const DEFAULT_DELIVERY_FEE_CENTS = 499; // $4.99
/** Extra surcharge for Superfast Delivery (on top of standard / free-shipping base). */
export const DEFAULT_SUPERFAST_DELIVERY_FEE_CENTS = 999; // $9.99
export const DEFAULT_FREE_SHIPPING_THRESHOLD_CENTS = 7500; // $75.00
export const DEFAULT_PLATFORM_FEE_CENTS = 99; // $0.99
export const DEFAULT_HANDLING_FEE_CENTS = 49; // $0.49
export const DEFAULT_SMALL_CART_FEE_CENTS = 199; // $1.99
export const DEFAULT_SMALL_CART_THRESHOLD_CENTS = 2500; // $25.00
/** PDP stock label: 1..this → yellow "{n} available" */
export const DEFAULT_LOW_STOCK_DISPLAY_THRESHOLD = 5;
/** PDP stock label: above this → green "In stock" */
export const DEFAULT_IN_STOCK_DISPLAY_THRESHOLD = 10;
export const DELIVERY_SPEEDS = ["standard", "superfast"] as const;
export type DeliverySpeed = (typeof DELIVERY_SPEEDS)[number];

/** Same-day delivery cutoff (store local time, 24h HH:mm). Separate from Superfast surcharge. */
export const DEFAULT_SAME_DAY_DELIVERY_ENABLED = true;
export const DEFAULT_SAME_DAY_CUTOFF_TIME = "16:00";
export const DEFAULT_SAME_DAY_TIMEZONE = "America/Edmonton";
/** JS weekday numbers: 0=Sun … 6=Sat. Default Mon–Sat. */
export const DEFAULT_SAME_DAY_WEEKDAYS = [1, 2, 3, 4, 5, 6] as const;
/** Legacy aliases (dollars) — prefer *_CENTS */
export const DEFAULT_SHIPPING_FEE = DEFAULT_DELIVERY_FEE_CENTS / 100;
export const FREE_SHIPPING_THRESHOLD = DEFAULT_FREE_SHIPPING_THRESHOLD_CENTS / 100;
export const DEFAULT_CURRENCY = "CAD";
export const DEFAULT_WAREHOUSE_CODE = "YYZ-WH-01";
export const DEFAULT_COUNTRY = "Canada";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/** Customer may cancel immediately only while Order Placed. */
export const CANCELLABLE_STATUSES: OrderStatus[] = ["pending"];

/** Customer may request a refund (admin approval) for these fulfillment stages. */
export const REFUND_REQUESTABLE_STATUSES: OrderStatus[] = [
  "confirmed",
  "processing",
  "packed",
  "shipped",
];

/** No cancel / refund request once out for delivery or later. */
export const CANCEL_BLOCKED_STATUSES: OrderStatus[] = ["out_for_delivery", "delivered"];

export const CANCEL_BLOCKED_MESSAGE =
  "Your order is already out for delivery and is on its way; hence, it cannot be cancelled.";

export const REFUND_REQUEST_STATUSES = ["requested", "approved", "rejected"] as const;
export type RefundRequestStatus = (typeof REFUND_REQUEST_STATUSES)[number];

/** Optional customer cancellation feedback reasons (COD flow). */
export const CANCELLATION_REASONS = [
  "changed_my_mind",
  "better_deal",
  "ordered_by_mistake",
  "delivery_too_long",
  "other",
] as const;
export type CancellationReason = (typeof CANCELLATION_REASONS)[number];
