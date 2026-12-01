import { Request, Response } from "express";
import { z } from "zod";
import { BadRequestError } from "../../errors/AppError";
import { CA_PROVINCES } from "../../models/CanadianTaxRate";
import { deliveryLocationCsvService } from "../../services/delivery/deliveryLocationCsv.service";
import { deliveryLocationService } from "../../services/delivery/deliveryLocation.service";
import { sendSuccess } from "../../utils/apiResponse";
import { asyncHandler } from "../../utils/asyncHandler";

const areaNamesSchema = z.union([
  z.array(z.string().trim().min(1)).min(1),
  z
    .string()
    .trim()
    .min(1)
    .transform((value) =>
      value
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean),
    ),
]);

export const deliveryLocationSchema = z.object({
  postalCodePrefix: z.string().trim().min(1).max(10),
  areaNames: areaNamesSchema,
  deliveryFeeCents: z.coerce.number().int().min(0),
  freeShippingThresholdCents: z.coerce.number().int().min(0),
  superfastDeliveryFeeCents: z.coerce.number().int().min(0),
  sameDayEnabled: z.boolean().optional(),
  sameDayCutoffTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm 24-hour time")
    .optional()
    .or(z.literal("")),
  name: z.string().min(1).max(80).optional(),
  country: z.string().optional(),
  province: z.enum(CA_PROVINCES).optional(),
  city: z.string().max(80).optional().or(z.literal("")),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

export const deliveryLocationUpdateSchema = deliveryLocationSchema.partial();

export const deliveryCheckSchema = z.object({
  country: z.string().min(2),
  state: z.string().optional(),
  city: z.string().optional(),
  postalCode: z.string().optional(),
  addressId: z.string().optional(),
});

export const adminDeliveryLocationController = {
  list: asyncHandler(async (_req: Request, res: Response) => {
    sendSuccess(res, await deliveryLocationService.listAdmin(), "Delivery locations fetched");
  }),

  get: asyncHandler(async (req: Request, res: Response) => {
    sendSuccess(res, await deliveryLocationService.get(req.params.id), "Delivery location fetched");
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const body = deliveryLocationSchema.parse(req.body);
    sendSuccess(res, await deliveryLocationService.create(body), "Delivery location created", 201);
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const body = deliveryLocationUpdateSchema.parse(req.body);
    sendSuccess(res, await deliveryLocationService.update(req.params.id, body), "Delivery location updated");
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    await deliveryLocationService.remove(req.params.id);
    sendSuccess(res, null, "Delivery location deleted");
  }),

  downloadCsvTemplate: asyncHandler(async (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="yogisdepot-delivery-areas-template.csv"');
    res.status(200).send(deliveryLocationCsvService.templateCsv());
  }),

  previewCsv: asyncHandler(async (req: Request, res: Response) => {
    if (!req.file?.buffer?.length) throw new BadRequestError("CSV file is required");
    const result = await deliveryLocationCsvService.processCsv(req.file.buffer, { commit: false });
    sendSuccess(res, result, "CSV preview ready");
  }),

  importCsv: asyncHandler(async (req: Request, res: Response) => {
    if (!req.file?.buffer?.length) throw new BadRequestError("CSV file is required");
    const result = await deliveryLocationCsvService.processCsv(req.file.buffer, { commit: true });
    sendSuccess(res, result, "Delivery areas imported");
  }),
};

export const publicDeliveryLocationController = {
  list: asyncHandler(async (_req: Request, res: Response) => {
    sendSuccess(res, await deliveryLocationService.listActive(), "Delivery locations fetched");
  }),

  check: asyncHandler(async (req: Request, res: Response) => {
    const body = deliveryCheckSchema.parse(req.body);
    const result = await deliveryLocationService.checkDeliverable({
      country: body.country,
      state: body.state,
      city: body.city,
      postalCode: body.postalCode,
    });
    sendSuccess(res, result, result.deliverable ? "Location is deliverable" : "Location is undeliverable");
  }),
};
