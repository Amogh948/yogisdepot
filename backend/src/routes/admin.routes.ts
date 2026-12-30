import { Router } from "express";
import {
  adminAnalyticsController,
  adminCustomerController,
  adminCustomerCreateSchema,
  adminCustomerUpdateSchema,
  adminSettingsController,
  settingsUpdateSchema,
  uploadController,
} from "../controllers/admin/admin.controller";
import { adminCategoryController } from "../controllers/products/category.controller";
import { adminProductController } from "../controllers/products/product.controller";
import { adminOrderController } from "../controllers/orders/order.controller";
import { adminVendorController } from "../controllers/vendor/vendor.controller";
import { adminReviewController } from "../controllers/products/review.controller";
import { adminCouponController } from "../controllers/coupons/coupon.controller";
import {
  adminFmcgController,
  productStackUpdateSchema,
  productBulkDeleteSchema,
  bulkBrandSchema,
  productWizardSchema,
} from "../controllers/fmcg/fmcg.controller";
import {
  adminMerchandisingController,
  merchandisingSchema,
  merchandisingUpdateSchema,
  productMerchandisingSchema,
} from "../controllers/merchandising/merchandising.controller";
import {
  adminHomeSectionController,
  homeSectionUpdateSchema,
} from "../controllers/catalog/homeSection.controller";
import {
  adminDeliveryLocationController,
  deliveryLocationSchema,
  deliveryLocationUpdateSchema,
} from "../controllers/delivery/deliveryLocation.controller";
import { authenticate } from "../middleware/auth.middleware";
import { requireRoles } from "../middleware/role.middleware";
import { validate } from "../middleware/validation.middleware";
import { categorySchema, categoryUpdateSchema } from "../schemas/categories/category.schema";
import { vendorStatusSchema, vendorListQuerySchema, adminVendorCreateSchema, vendorUpdateSchema } from "../schemas/vendors/vendor.schema";
import { createProductSchema, productStatusSchema, updateProductSchema } from "../schemas/products/product.schema";
import {
  adminCreateOrderSchema,
  adminRefundDecisionSchema,
  markPaymentReceivedSchema,
  orderStatusSchema,
  paymentLinkSchema,
  sendOrderEmailSchema,
} from "../schemas/orders/order.schema";
import { couponSchema, couponUpdateSchema } from "../schemas/coupons/coupon.schema";
import { reviewModerationSchema } from "../schemas/reviews/review.schema";
import { uploadCsv, uploadImage } from "../middleware/upload.middleware";
import { exhibitionLeadController } from "../controllers/exhibition/exhibitionLead.controller";
import { z } from "zod";

const router = Router();

router.use(authenticate, requireRoles("admin"));

router.get("/analytics", adminAnalyticsController.overview);
router.get("/exhibition-leads", exhibitionLeadController.list);
router.delete("/exhibition-leads/:id", exhibitionLeadController.remove);
router.get("/settings", adminSettingsController.get);
router.patch("/settings", validate(settingsUpdateSchema), adminSettingsController.update);

router.get("/customers", adminCustomerController.list);
router.post("/customers", validate(adminCustomerCreateSchema), adminCustomerController.create);
router.get("/customers/:id", adminCustomerController.get);
router.put("/customers/:id", validate(adminCustomerUpdateSchema), adminCustomerController.update);
router.patch(
  "/customers/:id",
  validate(z.object({ isActive: z.boolean() })),
  adminCustomerController.setActive,
);

router.get("/vendors", validate(vendorListQuerySchema, "query"), adminVendorController.list);
router.post("/vendors", validate(adminVendorCreateSchema), adminVendorController.create);
router.get("/vendors/:id", adminVendorController.get);
router.put("/vendors/:id", validate(vendorUpdateSchema), adminVendorController.update);
router.patch("/vendors/:id/status", validate(vendorStatusSchema), adminVendorController.setStatus);
router.delete("/vendors/:id", adminVendorController.remove);

router.get("/categories", adminCategoryController.list);
router.post("/categories", validate(categorySchema), adminCategoryController.create);
router.get("/categories/:id", adminCategoryController.get);
router.put("/categories/:id", validate(categoryUpdateSchema), adminCategoryController.update);
router.delete("/categories/:id", adminCategoryController.remove);

router.get("/products", adminProductController.list);
router.post("/products", validate(createProductSchema), adminProductController.create);
router.post("/products/wizard", validate(productWizardSchema), adminFmcgController.createProductWizard);
router.post("/products/bulk-delete", validate(productBulkDeleteSchema), adminFmcgController.bulkDeleteProducts);
router.get("/products/csv-template", adminFmcgController.downloadProductCsvTemplate);
router.post("/products/csv-preview", uploadCsv.single("file"), adminFmcgController.previewProductCsv);
router.post("/products/csv-import", uploadCsv.single("file"), adminFmcgController.importProductCsv);
router.get("/products/:id", adminFmcgController.getProductStack);
router.post("/products/:id/clone", adminFmcgController.cloneProduct);
router.get("/products/:id/merchandising", adminMerchandisingController.forProduct);
router.put("/products/:id/merchandising", validate(productMerchandisingSchema), adminMerchandisingController.setProduct);
router.put("/products/:id/stack", validate(productStackUpdateSchema), adminFmcgController.updateProductStack);
router.put("/products/:id", validate(updateProductSchema), adminProductController.update);
router.patch("/products/:id/status", validate(productStatusSchema), adminProductController.setStatus);
router.delete("/products/:id", adminProductController.remove);

router.get("/brands", adminFmcgController.brands);
router.post("/brands/bulk", validate(bulkBrandSchema), adminFmcgController.bulkBrands);
router.post("/brands", adminFmcgController.createBrand);
router.put("/brands/:id", adminFmcgController.updateBrand);
router.delete("/brands/:id", adminFmcgController.removeBrand);
router.get("/tax-categories", adminFmcgController.taxCategories);
router.post("/tax-categories", adminFmcgController.createTaxCategory);
router.get("/tax-rates", adminFmcgController.taxRates);
router.post("/tax-rates", adminFmcgController.createTaxRate);
router.patch("/tax-rates/:id", adminFmcgController.updateTaxRate);
router.get("/warehouses", adminFmcgController.warehouses);
router.post("/warehouses", adminFmcgController.createWarehouse);
router.get("/skus", adminFmcgController.skus);
router.get("/inventory", adminFmcgController.inventory);
router.get("/batches", adminFmcgController.batches);
router.get("/pricing", adminFmcgController.pricing);
router.get("/scratch-campaigns", adminFmcgController.scratchCampaigns);
router.post("/scratch-campaigns", adminFmcgController.createScratchCampaign);

router.get("/orders/export", adminOrderController.exportDaily);
router.get("/orders", adminOrderController.list);
router.post("/orders", validate(adminCreateOrderSchema), adminOrderController.create);
router.get("/orders/:id", adminOrderController.get);
router.delete("/orders/:id", adminOrderController.remove);
router.patch("/orders/:id/status", validate(orderStatusSchema), adminOrderController.updateStatus);
router.post(
  "/orders/:id/refund-request/approve",
  validate(adminRefundDecisionSchema),
  adminOrderController.approveRefund,
);
router.post(
  "/orders/:id/refund-request/reject",
  validate(adminRefundDecisionSchema),
  adminOrderController.rejectRefund,
);
router.post("/orders/:id/sync-square-payment", adminOrderController.syncSquarePayment);
router.post(
  "/orders/:id/mark-payment-received",
  validate(markPaymentReceivedSchema),
  adminOrderController.markPaymentReceived,
);
router.post("/orders/:id/email", validate(sendOrderEmailSchema), adminOrderController.sendEmail);
router.post("/orders/:id/payment-link", validate(paymentLinkSchema), adminOrderController.sendPaymentLink);

router.get("/coupons", adminCouponController.list);
router.post("/coupons", validate(couponSchema), adminCouponController.create);
router.put("/coupons/:id", validate(couponUpdateSchema), adminCouponController.update);
router.delete("/coupons/:id", adminCouponController.remove);

router.get("/reviews", adminReviewController.list);
router.patch("/reviews/:id", validate(reviewModerationSchema), adminReviewController.moderate);

router.post("/uploads", uploadImage.array("files", 8), uploadController.upload);

router.get("/merchandising", adminMerchandisingController.list);
router.post("/merchandising", validate(merchandisingSchema), adminMerchandisingController.create);
router.get("/merchandising/:id", adminMerchandisingController.get);
router.put("/merchandising/:id", validate(merchandisingUpdateSchema), adminMerchandisingController.update);
router.delete("/merchandising/:id", adminMerchandisingController.remove);

router.get("/home-sections", adminHomeSectionController.list);
router.get("/home-sections/:keyOrId", adminHomeSectionController.get);
router.put("/home-sections/:keyOrId", validate(homeSectionUpdateSchema), adminHomeSectionController.update);

router.get("/delivery-locations", adminDeliveryLocationController.list);
router.get("/delivery-locations/csv-template", adminDeliveryLocationController.downloadCsvTemplate);
router.post("/delivery-locations/csv-preview", uploadCsv.single("file"), adminDeliveryLocationController.previewCsv);
router.post("/delivery-locations/csv-import", uploadCsv.single("file"), adminDeliveryLocationController.importCsv);
router.post("/delivery-locations", validate(deliveryLocationSchema), adminDeliveryLocationController.create);
router.get("/delivery-locations/:id", adminDeliveryLocationController.get);
router.put("/delivery-locations/:id", validate(deliveryLocationUpdateSchema), adminDeliveryLocationController.update);
router.delete("/delivery-locations/:id", adminDeliveryLocationController.remove);

export const adminRoutes = router;
