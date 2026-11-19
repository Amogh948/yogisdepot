import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { addressApi, cartApi, couponsApi, deliveryApi, ordersApi } from "../../services/api/commerce.api";
import { Button } from "../../components/ui/Button";
import { Input, Select } from "../../components/ui/Input";
import { EmptyState } from "../../components/ui/Feedback";
import { CheckoutCouponsSection, SavingsBanner } from "../../components/commerce/CheckoutCoupons";
import {
  CheckoutPaymentLoading,
  CheckoutQuoteLoading,
  useDelayedShow,
} from "../../components/commerce/CheckoutQuoteLoading";
import { entityId, mediaUrl } from "../../types";
import { useToastStore } from "../../store/toast.store";
import { ApiError } from "../../services/api/client";
import { paymentsApi } from "../../services/api/payments.api";
import {
  attachSquareCheckoutMethods,
  canAttemptApplePay,
  centsToSquareAmount,
  prefetchSquare,
  toSquareCountryCode,
  type SquareCheckoutMethods,
  type SquareEnvironment,
} from "../../utils/square";
import { detectCurrentAddress } from "../../utils/geolocation";
import { useAuthStore } from "../../store/auth.store";
import { formatCad, formatCadFromCents } from "../../utils/money";
import { scrollToTop } from "../../utils/scroll";
import {
  SameDayDeliveryBanner,
  useSameDayDeliveryStatus,
} from "../../components/commerce/SameDayDeliveryBanner";
import { formatPostalCode, isValidPostalCode, postalCodeForSquare } from "../../utils/postalCode";
import { BackLink } from "../../components/navigation/BackLink";
import {
  cartFingerprint,
  ensureCartSynced,
  waitForCartSync,
  useCartSyncPending,
} from "../../hooks/useCommerceActions";

type SquareCheckoutSession = {
  orderId: string;
  applicationId: string;
  locationId: string;
  environment: SquareEnvironment;
  amountCents: number;
  currency: string;
};

const steps = ["Address", "Delivery", "Payment"] as const;

/** Temporarily hide Superfast at checkout; admin/backend wiring stays intact. */
const SUPERFAST_DELIVERY_ENABLED = false;

const checkoutAddressSchema = z
  .object({
    fullName: z.string().min(2, "Enter the full name"),
    phone: z.string().min(8, "Enter a valid phone"),
    addressLine1: z.string().min(3, "Enter the street address"),
    addressLine2: z.string().optional(),
    city: z.string().min(2, "Enter the city"),
    state: z.string().min(2, "Enter the state"),
    postalCode: z.string().min(3, "Enter the postal code"),
    country: z.string().min(2),
    landmark: z.string().optional(),
    addressType: z.enum(["home", "work", "other"]),
  })
  .superRefine((values, ctx) => {
    const formatted = formatPostalCode(values.postalCode, values.country);
    if (!isValidPostalCode(formatted, values.country)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["postalCode"],
        message:
          (values.country || "").toLowerCase().includes("united") || values.country === "US"
            ? "Enter a valid ZIP code (12345 or 12345-6789)"
            : "Enter a Canadian postal code (e.g. T2W 1A1)",
      });
    }
  });

type CheckoutAddressForm = z.infer<typeof checkoutAddressSchema>;

export function CheckoutPage() {
  const navigate = useNavigate();
  const toast = useToastStore((s) => s.push);
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();
  const [step, setStep] = useState(1);
  const [addressId, setAddressId] = useState("");
  const [deliverySpeed, setDeliverySpeed] = useState<"standard" | "superfast">("standard");
  const effectiveDeliverySpeed = SUPERFAST_DELIVERY_ENABLED ? deliverySpeed : "standard";
  const sameDayStatus = useSameDayDeliveryStatus();

  // Land at the top so the bike loading animation (and later the totals) are in view.
  useEffect(() => {
    scrollToTop("auto");
  }, []);

  // When advancing to Delivery (or Payment), start at the top of the new step content.
  useEffect(() => {
    if (step === 1) return;
    scrollToTop();
  }, [step]);
  const [paymentMethod, setPaymentMethod] = useState<"square" | "interac">("square");
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [paying, setPaying] = useState(false);
  const [squareSession, setSquareSession] = useState<SquareCheckoutSession | null>(null);
  const [cardReady, setCardReady] = useState(false);
  const [applePayAvailable, setApplePayAvailable] = useState(false);
  const [googlePayAvailable, setGooglePayAvailable] = useState(false);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const autoStartedCardCheckout = useRef(false);
  const squareCheckoutRef = useRef<SquareCheckoutMethods | null>(null);
  const applePayLikely = canAttemptApplePay();

  const cartSyncPending = useCartSyncPending();
  const [cartBarrierReady, setCartBarrierReady] = useState(false);
  const cart = useQuery({ queryKey: ["cart"], queryFn: () => cartApi.get() });
  const addresses = useQuery({ queryKey: ["addresses"], queryFn: () => addressApi.list() });
  const paymentConfig = useQuery({ queryKey: ["payments-config"], queryFn: () => paymentsApi.config() });
  const squareEnabled = paymentConfig.data?.data.squareEnabled === true;
  const interacEnabled = paymentConfig.data?.data.interacEnabled === true;
  const interacDetails = paymentConfig.data?.data;

  useEffect(() => {
    if (!paymentConfig.isSuccess) return;
    if (squareEnabled) {
      setPaymentMethod((current) => (current === "interac" && !interacEnabled ? "square" : current));
      return;
    }
    if (interacEnabled) setPaymentMethod("interac");
  }, [paymentConfig.isSuccess, squareEnabled, interacEnabled]);

  // Barrier: wait for in-flight qty sync only. Do not re-GET /cart or invalidate
  // quote/eligible here — Cart → Checkout already refreshed, and payment must not
  // block on another hydrate round-trip.
  useEffect(() => {
    let cancelled = false;
    if (cartSyncPending) {
      setCartBarrierReady(false);
      void waitForCartSync(queryClient).finally(() => {
        if (!cancelled) setCartBarrierReady(true);
      });
      return () => {
        cancelled = true;
      };
    }
    setCartBarrierReady(true);
    return () => {
      cancelled = true;
    };
  }, [cartSyncPending, queryClient]);

  const savedAddresses = addresses.data?.data || [];
  const selected = useMemo(
    () => savedAddresses.find((item) => entityId(item) === addressId) || savedAddresses.find((item) => item.isDefault) || savedAddresses[0],
    [savedAddresses, addressId],
  );
  const resolvedAddressId = addressId || (selected ? entityId(selected) : "");
  const fingerprint = useMemo(() => cartFingerprint(cart.data?.data), [cart.data?.data]);
  const cartReady = cartBarrierReady && !cartSyncPending;

  const quote = useQuery({
    queryKey: [
      "checkout-quote",
      fingerprint,
      appliedCoupon,
      resolvedAddressId,
      effectiveDeliverySpeed,
    ],
    queryFn: () =>
      ordersApi.quote({
        coupon: appliedCoupon || undefined,
        addressId: resolvedAddressId || undefined,
        deliverySpeed: effectiveDeliverySpeed,
      }),
    enabled: Boolean(fingerprint) && cartReady,
    // Keep prior totals visible while a background quote refresh runs.
    placeholderData: (previous) => previous,
  });

  // After tax/quote settles, jump back to top so the amount breakdown is visible.
  useEffect(() => {
    if (!cartReady || !quote.isSuccess) return;
    scrollToTop("auto");
  }, [cartReady, quote.isSuccess]);

  const deliveryCheck = useQuery({
    queryKey: [
      "delivery-check",
      selected?.country,
      selected?.state,
      selected?.city,
      selected?.postalCode,
    ],
    queryFn: () =>
      deliveryApi.check({
        country: selected!.country,
        state: selected!.state,
        city: selected!.city,
        postalCode: selected!.postalCode,
      }),
    enabled: Boolean(selected),
  });
  const undeliverable =
    Boolean(selected) &&
    deliveryCheck.isSuccess &&
    deliveryCheck.data?.data?.deliverable === false;
  const undeliverableMessage =
    deliveryCheck.data?.data?.message || "The product is undeliverable in this location.";

  const addressDefaults: CheckoutAddressForm = {
    fullName: user ? `${user.firstName} ${user.lastName}`.trim() : "",
    phone: user?.phone || "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "ON",
    postalCode: "",
    country: "Canada",
    landmark: "",
    addressType: "home",
  };

  const form = useForm<CheckoutAddressForm>({
    resolver: zodResolver(checkoutAddressSchema),
    defaultValues: addressDefaults,
  });

  useEffect(() => {
    if (!addresses.isLoading && savedAddresses.length === 0) {
      setShowAddressForm(true);
    }
  }, [addresses.isLoading, savedAddresses.length]);

  const createAddress = useMutation({
    mutationFn: (values: CheckoutAddressForm) =>
      addressApi.create({
        ...values,
        postalCode: formatPostalCode(values.postalCode, values.country),
      }),
    onSuccess: async (result) => {
      const createdId = entityId(result.data);
      setAddressId(createdId);
      setShowAddressForm(false);
      form.reset(addressDefaults);
      toast("Address saved");
      await queryClient.invalidateQueries({ queryKey: ["addresses"] });
    },
    onError: (error) => toast(error instanceof ApiError ? error.message : "Could not save address", "error"),
  });

  const detectLiveAddress = async () => {
    setDetecting(true);
    setShowAddressForm(true);
    try {
      const detected = await detectCurrentAddress();
      form.setValue("addressLine1", detected.addressLine1, { shouldDirty: true, shouldValidate: true });
      form.setValue("addressLine2", detected.addressLine2 || "", { shouldDirty: true });
      form.setValue("city", detected.city, { shouldDirty: true, shouldValidate: true });
      form.setValue("state", detected.state, { shouldDirty: true, shouldValidate: true });
      form.setValue(
        "postalCode",
        formatPostalCode(detected.postalCode, detected.country || "Canada"),
        { shouldDirty: true, shouldValidate: true },
      );
      form.setValue("country", detected.country || "Canada", { shouldDirty: true, shouldValidate: true });
      form.setValue("landmark", detected.landmark || "", { shouldDirty: true });
      toast("Address filled from your current location");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not detect your location", "error");
    } finally {
      setDetecting(false);
    }
  };

  const cartHold = useRef(cart.data?.data);
  if (cart.data?.data?.items.length) {
    cartHold.current = cart.data.data;
  }

  const finish = async (
    orderId: string,
    message = "Order placed successfully",
    options?: { celebrate?: boolean },
  ) => {
    toast(message);
    await queryClient.invalidateQueries({ queryKey: ["cart"] });
    await queryClient.invalidateQueries({ queryKey: ["orders"] });
    scrollToTop("auto");
    navigate(`/order-success?orderId=${orderId}`, {
      state: options?.celebrate ? { celebrateOrderId: orderId } : undefined,
      replace: true,
    });
  };

  const abandonPayment = async (orderId: string) => {
    try {
      const current = await ordersApi.get(orderId);
      if (current.data.paymentStatus === "pending" || current.data.paymentStatus === "failed") {
        await ordersApi.cancel(orderId);
      }
    } catch {
      // Order may already be paid, cancelled, or missing.
    }
    await queryClient.invalidateQueries({ queryKey: ["cart"] });
    await queryClient.invalidateQueries({ queryKey: ["orders"] });
  };

  // If cart changed after a Square session started, abandon stale payment amount.
  useEffect(() => {
    if (!squareSession || !fingerprint) return;
    const sessionKey = `square-fp:${squareSession.orderId}`;
    const prior = sessionStorage.getItem(sessionKey);
    if (!prior) {
      sessionStorage.setItem(sessionKey, fingerprint);
      return;
    }
    if (prior !== fingerprint) {
      sessionStorage.removeItem(sessionKey);
      void abandonPayment(squareSession.orderId);
      setSquareSession(null);
      autoStartedCardCheckout.current = false;
      toast("Cart changed — refreshing payment amount", "info");
    }
  }, [fingerprint, squareSession, toast]);

  // Prefetch Square while the buyer is still on address/delivery so payment step feels instant.
  useEffect(() => {
    if (!squareEnabled || !paymentConfig.data?.data) return;
    const cfg = paymentConfig.data.data;
    void prefetchSquare({
      applicationId: cfg.squareApplicationId,
      locationId: cfg.squareLocationId,
      environment: cfg.squareEnvironment,
    });
  }, [squareEnabled, paymentConfig.data?.data]);

  useEffect(() => {
    if (!squareSession) {
      setCardReady(false);
      setApplePayAvailable(false);
      setGooglePayAvailable(false);
      return;
    }
    let cancelled = false;
    setCardReady(false);
    setApplePayAvailable(false);
    setGooglePayAvailable(false);
    void attachSquareCheckoutMethods({
      applicationId: squareSession.applicationId,
      locationId: squareSession.locationId,
      environment: squareSession.environment,
      containerSelector: "#square-card-container",
      postalCode: selected ? postalCodeForSquare(selected.postalCode, selected.country) : undefined,
      amount: centsToSquareAmount(squareSession.amountCents),
      currencyCode: squareSession.currency || "CAD",
      countryCode: selected ? toSquareCountryCode(selected.country) : "CA",
      label: "Yogis Depot",
      googlePayContainerSelector: "#square-google-pay-button",
      wallets: true,
    })
      .then((checkout) => {
        if (cancelled) {
          void checkout.destroy();
          return;
        }
        squareCheckoutRef.current = checkout;
        setCardReady(checkout.cardReady);
        setApplePayAvailable(checkout.applePayAvailable);
        setGooglePayAvailable(checkout.googlePayAvailable);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        toast(error instanceof Error ? error.message : "Unable to load payment form", "error");
        void abandonPayment(squareSession.orderId);
        setSquareSession(null);
      });

    return () => {
      cancelled = true;
      const current = squareCheckoutRef.current;
      squareCheckoutRef.current = null;
      void current?.destroy();
    };
  }, [squareSession, toast, selected?.postalCode, selected?.country]);

  const placeOrder = useMutation({
    mutationFn: async () => {
      if (undeliverable) {
        throw new ApiError(undeliverableMessage, 400);
      }
      // Soft sync only — a full cart/quote/eligible refresh here delayed Square load
      // and re-triggered the checkout loading gate when the fingerprint changed.
      await ensureCartSynced(queryClient, { refresh: false });
      return ordersApi.create({
        addressId: entityId(selected!),
        paymentMethod,
        deliverySpeed: effectiveDeliverySpeed,
        couponCode: appliedCoupon || couponCode || undefined,
      });
    },
    onSuccess: async (result) => {
      const orderId = entityId(result.data.order);
      if (paymentMethod === "interac") {
        await finish(
          orderId,
          "Order placed — complete your Interac e-Transfer to confirm",
          { celebrate: false },
        );
        return;
      }
      const payload = result.data.payment.clientPayload;
      const applicationId = String(payload?.applicationId || "");
      const locationId = String(payload?.locationId || "");
      if (!payload || !applicationId || !locationId) {
        toast("Unable to start card checkout", "error");
        await abandonPayment(orderId);
        autoStartedCardCheckout.current = false;
        return;
      }
      const amountCents = Number(payload.amountCents);
      if (!Number.isFinite(amountCents) || amountCents <= 0) {
        toast("Unable to start card checkout (invalid amount)", "error");
        await abandonPayment(orderId);
        autoStartedCardCheckout.current = false;
        return;
      }
      setSquareSession({
        orderId,
        applicationId,
        locationId,
        environment: (String(payload.environment || "sandbox") as SquareEnvironment) || "sandbox",
        amountCents,
        currency: String(payload.currency || "CAD"),
      });
    },
    onError: (error) => {
      autoStartedCardCheckout.current = false;
      toast(error instanceof ApiError ? error.message : "Checkout failed", "error");
    },
  });

  const completeSquarePayment = async (sourceId: string) => {
    if (!squareSession) return;
    const order = await ordersApi.verifyPayment(squareSession.orderId, { sourceId });
    const orderId = squareSession.orderId;
    setSquareSession(null);
    const status = order.data.paymentStatus;
    if (status === "paid") {
      await finish(orderId, "Payment successful", { celebrate: true });
    } else if (status === "pending") {
      await finish(orderId, "Payment is processing — we will confirm shortly", { celebrate: false });
    } else {
      toast("Payment could not be confirmed", "error");
      await abandonPayment(orderId);
    }
  };

  const handleSquarePayError = async (error: unknown) => {
    if (!squareSession) return;
    const message = error instanceof ApiError || error instanceof Error ? error.message : "Payment failed";
    // Keep the pending order + form on challenge/sheet cancel so the buyer can retry.
    const cancelled =
      /transaction was cancell?ed|verif(?:ication|y).*cancell?ed|tokeniz(?:ation|e).*cancell?ed|cancell?ed/i.test(
        message,
      );
    toast(cancelled ? "Transaction was cancelled" : message, cancelled ? "info" : "error");
    if (!cancelled) {
      await abandonPayment(squareSession.orderId);
      setSquareSession(null);
    }
  };

  const payWithSquare = async () => {
    if (!squareSession || !squareCheckoutRef.current || !selected || paying) return;
    setPaying(true);
    try {
      const [givenName, ...familyParts] = (selected.fullName || "").trim().split(/\s+/);
      const familyName = familyParts.join(" ") || user?.lastName || givenName;
      const tokenized = await squareCheckoutRef.current.tokenizeCard({
        amount: centsToSquareAmount(squareSession.amountCents),
        currencyCode: squareSession.currency || "CAD",
        intent: "CHARGE",
        customerInitiated: true,
        sellerKeyedIn: false,
        billingContact: {
          givenName: givenName || user?.firstName || "Customer",
          familyName: familyName || "Customer",
          email: user?.email,
          phone: selected.phone || user?.phone,
          addressLines: [selected.addressLine1, selected.addressLine2].filter(Boolean) as string[],
          city: selected.city,
          state: selected.state,
          postalCode: postalCodeForSquare(selected.postalCode, selected.country),
          countryCode: toSquareCountryCode(selected.country),
        },
      });
      await completeSquarePayment(tokenized.sourceId);
    } catch (error) {
      await handleSquarePayError(error);
    } finally {
      setPaying(false);
    }
  };

  /**
   * Apple Pay requires tokenize() to run from the click handler without prior awaits.
   * Order/session is already created before the wallet buttons render.
   */
  const payWithDigitalWallet = async (method: "apple" | "google") => {
    if (!squareSession || !squareCheckoutRef.current || paying) return;
    setPaying(true);
    try {
      const tokenized =
        method === "apple"
          ? await squareCheckoutRef.current.tokenizeApplePay()
          : await squareCheckoutRef.current.tokenizeGooglePay();
      await completeSquarePayment(tokenized.sourceId);
    } catch (error) {
      await handleSquarePayError(error);
    } finally {
      setPaying(false);
    }
  };

  const cancelSquareCheckout = async () => {
    if (!squareSession) return;
    toast("Payment was cancelled. Your cart is still saved.", "info");
    await abandonPayment(squareSession.orderId);
    setSquareSession(null);
    autoStartedCardCheckout.current = false;
  };

  // Start Square session once cart is synced and a quote is available.
  useEffect(() => {
    if (step !== 3) {
      autoStartedCardCheckout.current = false;
      return;
    }
    if (
      paymentMethod !== "square" ||
      !squareEnabled ||
      undeliverable ||
      !selected ||
      squareSession ||
      placeOrder.isPending ||
      !cartReady ||
      !quote.data
    ) {
      return;
    }
    if (autoStartedCardCheckout.current) return;
    autoStartedCardCheckout.current = true;
    placeOrder.mutate();
  }, [
    step,
    paymentMethod,
    squareEnabled,
    undeliverable,
    selected,
    squareSession,
    placeOrder.isPending,
    cartReady,
    quote.data,
  ]);

  const cartData = cart.data?.data?.items.length ? cart.data.data : paying ? cartHold.current : cart.data?.data;

  // Payment options (order create + Square attach) — delay loader to avoid a flash on fast responses.
  const paymentOptionsPending =
    step === 3 &&
    paymentMethod === "square" &&
    squareEnabled &&
    !undeliverable &&
    (placeOrder.isPending || (Boolean(squareSession) && !cardReady));
  const showPaymentLoading = useDelayedShow(paymentOptionsPending, 200);
  const paymentLoadingImages = useMemo(
    () =>
      (cartData?.items || [])
        .filter((item) => !item.parentProductId)
        .map((item) => item.product.thumbnail || item.product.images?.[0] || "")
        .filter(Boolean)
        .slice(0, 4),
    [cartData?.items],
  );

  useEffect(() => {
    if (!appliedCoupon || !quote.isSuccess) return;
    const error = (quote.data?.data as { couponError?: string } | undefined)?.couponError;
    if (!error) return;
    setAppliedCoupon("");
    toast(error, "error");
  }, [appliedCoupon, quote.isSuccess, quote.data, toast]);

  if (!cartData?.items.length) {
    return <EmptyState title="Nothing to checkout" body="Add items to your cart first." />;
  }

  // Hold the whole checkout behind the bike only until the first quote arrives.
  // Background refreshes keep placeholderData so payment UI is not torn down.
  const awaitingQuote = !cartReady || (Boolean(fingerprint) && !quote.data && !quote.isError);

  if (awaitingQuote) {
    return (
      <CheckoutQuoteLoading
        message={!cartReady ? "Updating your cart…" : "Calculating tax & totals…"}
      />
    );
  }

  if (quote.isError) {
    return (
      <div className="space-y-4">
        <BackLink fallback="/cart" className="text-sm font-semibold text-yd-green">
          ← Back to cart
        </BackLink>
        <EmptyState
          title="Couldn’t calculate totals"
          body={(quote.error as ApiError)?.message || "Refresh and try again."}
        />
        <Button
          className="mx-auto block"
          onClick={() => {
            void ensureCartSynced(queryClient);
            void quote.refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  const quoteData = (quote.data?.data || {}) as {
    subtotal?: number;
    discount?: number;
    shippingFee?: number;
    tax?: number;
    total?: number;
    platformFeeCents?: number;
    handlingFeeCents?: number;
    deliveryFeeCents?: number;
    standardDeliveryFeeCents?: number;
    superfastDeliveryFeeCents?: number;
    superfastSurchargeCents?: number;
    totalMrpCents?: number;
    discountOnMrpCents?: number;
    couponDiscountCents?: number;
    totalSavingsCents?: number;
    couponError?: string;
    couponSnapshot?: { code?: string; discountType?: string; discountValue?: number; amountCents?: number };
    taxSnapshot?: {
      jurisdiction?: string;
      components?: Array<{ type: string; taxAmountCents: number }>;
      excludesNonTaxableItems?: boolean;
      excludesGroceries?: boolean;
      groceryOnlyCart?: boolean;
      hasTaxableGrocery?: boolean;
      deliveryFeeTaxed?: boolean;
    };
  };
  const shipping = Number(quoteData.shippingFee ?? 0);
  const standardDeliveryFeeCents = Number(quoteData.standardDeliveryFeeCents ?? 0);
  const superfastSurchargeCents = Number(quoteData.superfastDeliveryFeeCents ?? 0);
  const standardDeliveryLabel =
    standardDeliveryFeeCents <= 0 ? "Free" : formatCadFromCents(standardDeliveryFeeCents);
  const superfastDeliveryLabel = formatCadFromCents(standardDeliveryFeeCents + superfastSurchargeCents);
  const tax = Number(quoteData.tax ?? 0);
  const couponDiscountCents = Number(quoteData.couponDiscountCents ?? quoteData.couponSnapshot?.amountCents ?? 0);
  const discountOnMrpCents = Number(
    quoteData.discountOnMrpCents ??
      Math.max(0, (quoteData.totalMrpCents ?? 0) - Math.round(Number(quoteData.subtotal ?? cartData.subtotal) * 100)),
  );
  const totalMrpCents =
    quoteData.totalMrpCents ?? Math.round(Number(quoteData.subtotal ?? cartData.subtotal) * 100) + discountOnMrpCents;
  const totalSavingsCents = Number(
    quoteData.totalSavingsCents ?? discountOnMrpCents + couponDiscountCents,
  );
  const total = Number(quoteData.total ?? cartData.subtotal);
  const platformFee = (quoteData.platformFeeCents ?? 0) / 100;
  const handlingFee = (quoteData.handlingFeeCents ?? 0) / 100;
  const couponLabel = quoteData.couponSnapshot?.code || appliedCoupon;

  const applyCouponCode = async (code: string) => {
    const result = await couponsApi.validate(code, Number(quoteData.subtotal ?? cartData.subtotal));
    setAppliedCoupon(result.data.code);
    setCouponCode(result.data.code);
    await queryClient.invalidateQueries({ queryKey: ["checkout-quote"] });
  };

  const removeCouponCode = async () => {
    setAppliedCoupon("");
    setCouponCode("");
    await queryClient.invalidateQueries({ queryKey: ["checkout-quote"] });
  };

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div>
        <div className="mb-3">
          <BackLink fallback="/cart" className="text-sm font-semibold text-yd-green">
            ← Back
          </BackLink>
        </div>
        <ol className="mb-5 flex items-center gap-0 overflow-x-auto text-xs font-semibold">
          {steps.map((label, index) => {
            const stepNumber = index + 1;
            const isCurrent = stepNumber === step;
            const isDone = stepNumber < step;
            return (
              <li key={label} className="flex items-center">
                <button
                  type="button"
                  onClick={() => setStep(stepNumber)}
                  aria-current={isCurrent ? "step" : undefined}
                  className="flex items-center gap-2 whitespace-nowrap px-1 py-1"
                >
                  <span
                    className={`grid h-7 w-7 place-items-center rounded-full text-[11px] font-bold ${
                      isCurrent || isDone ? "bg-yd-green text-white" : "bg-yd-cream text-yd-muted"
                    }`}
                  >
                    {stepNumber}
                  </span>
                  <span className={isCurrent ? "text-yd-forest" : "text-yd-muted"}>{label}</span>
                </button>
                {index < steps.length - 1 ? <span className="mx-2 h-px w-6 bg-yd-border sm:w-10" aria-hidden /> : null}
              </li>
            );
          })}
        </ol>
        {step === 1 ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl text-yd-forest">Deliver to</h2>
              <button type="button" className="text-sm font-semibold text-yd-green" onClick={() => setShowAddressForm(true)}>
                + Add new
              </button>
            </div>
            {savedAddresses.map((address) => (
              <label
                key={entityId(address)}
                className={`flex cursor-pointer gap-3 rounded-[14px] border bg-white p-4 shadow-soft ${
                  selected && entityId(selected) === entityId(address) ? "border-yd-green ring-1 ring-yd-green/30" : "border-yd-border"
                }`}
              >
                <input type="radio" name="address" className="mt-1 accent-yd-green" checked={selected ? entityId(selected) === entityId(address) : false} onChange={() => setAddressId(entityId(address))} />
                <span className="text-sm">
                  <strong className="capitalize text-yd-ink">{address.addressType}</strong>
                  <span className="text-yd-muted"> · {address.fullName}</span>
                  <br />
                  <span className="text-yd-muted">
                    {address.addressLine1}, {address.city} {address.postalCode}
                  </span>
                </span>
              </label>
            ))}
            {!savedAddresses.length && !showAddressForm ? (
              <p className="rounded-[14px] border border-yd-border bg-white p-4 text-sm text-yd-muted">
                No saved addresses yet. Add one below or detect your current location.
              </p>
            ) : null}
            {undeliverable ? (
              <p className="rounded-[14px] border border-yd-error/30 bg-yd-error/10 px-4 py-3 text-sm font-medium text-yd-error">
                {undeliverableMessage}
              </p>
            ) : null}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" variant="outline" className="w-full" loading={detecting} onClick={() => void detectLiveAddress()}>
                Detect live address
              </Button>
            </div>
            {showAddressForm ? (
              <form className="space-y-3 rounded-[14px] border border-yd-border bg-white p-4 shadow-soft" onSubmit={form.handleSubmit((values) => createAddress.mutate(values))}>
                <h2 className="font-display text-xl text-yd-forest">New delivery address</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label="Full name" {...form.register("fullName")} error={form.formState.errors.fullName?.message} />
                  <Input label="Phone" {...form.register("phone")} error={form.formState.errors.phone?.message} />
                  <div className="sm:col-span-2">
                    <Input label="Address" {...form.register("addressLine1")} error={form.formState.errors.addressLine1?.message} />
                  </div>
                  <div className="sm:col-span-2">
                    <Input label="Apartment / landmark" {...form.register("addressLine2")} />
                  </div>
                  <Input label="City" {...form.register("city")} error={form.formState.errors.city?.message} />
                  <Select label="Province" {...form.register("state")}>
                    {["AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "QC", "SK", "YT"].map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </Select>
                  <Input
                    label="Postal Code"
                    type="text"
                    inputMode="text"
                    autoComplete="postal-code"
                    autoCapitalize="characters"
                    spellCheck={false}
                    placeholder="T2W 1A1"
                    {...form.register("postalCode", {
                      onChange: (event) => {
                        const next = formatPostalCode(event.target.value, form.getValues("country"));
                        form.setValue("postalCode", next, { shouldValidate: true, shouldDirty: true });
                      },
                    })}
                    error={form.formState.errors.postalCode?.message}
                    hint="Canadian format: letter-number-letter number-letter-number (e.g. T2W 1A1)"
                  />
                  <Input label="Country" {...form.register("country")} error={form.formState.errors.country?.message} />
                  <Select label="Address type" {...form.register("addressType")}>
                    <option value="home">Home</option>
                    <option value="work">Work</option>
                    <option value="other">Other</option>
                  </Select>
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" className="flex-1" onClick={() => setShowAddressForm(false)}>
                    Cancel
                  </Button>
                  <Button className="flex-1" loading={createAddress.isPending}>
                    Save address
                  </Button>
                </div>
              </form>
            ) : null}
            <Button
              className="w-full"
              size="lg"
              disabled={!selected || undeliverable || deliveryCheck.isFetching}
              onClick={() => {
                if (undeliverable) {
                  toast(undeliverableMessage, "error");
                  return;
                }
                setStep(2);
              }}
            >
              Continue to delivery →
            </Button>
          </div>
        ) : null}
        {step === 2 ? (
          <div className="space-y-5">
            <section className="rounded-[14px] border border-yd-border bg-white p-4 shadow-soft">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-xl text-yd-forest">Confirm delivery address</h2>
                <button
                  type="button"
                  className="text-sm font-semibold text-yd-green"
                  onClick={() => setShowAddressForm(true)}
                >
                  + Add new address
                </button>
              </div>
              <p className="mt-1 text-sm text-yd-muted">
                Delivery fee and tax use the postal code and province of the address you confirm.
              </p>
              <div className="mt-3 space-y-2">
                {savedAddresses.map((address) => {
                  const id = entityId(address);
                  const isSelected = selected ? entityId(selected) === id : false;
                  return (
                    <label
                      key={id}
                      className={`flex cursor-pointer gap-3 rounded-[12px] border p-3 ${
                        isSelected ? "border-yd-green bg-yd-green/5 ring-1 ring-yd-green/30" : "border-yd-border"
                      }`}
                    >
                      <input
                        type="radio"
                        name="delivery-address"
                        className="mt-1 accent-yd-green"
                        checked={isSelected}
                        onChange={() => setAddressId(id)}
                      />
                      <span className="text-sm">
                        <strong className="capitalize text-yd-ink">{address.addressType}</strong>
                        <span className="text-yd-muted"> · {address.fullName}</span>
                        <br />
                        <span className="text-yd-muted">
                          {address.addressLine1}
                          {address.addressLine2 ? `, ${address.addressLine2}` : ""}, {address.city},{" "}
                          {address.state} {address.postalCode}
                        </span>
                        {isSelected ? (
                          <span className="mt-1 block text-xs font-semibold text-yd-green">Selected for delivery</span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </div>
              {undeliverable ? (
                <p className="mt-3 rounded-[12px] border border-yd-error/30 bg-yd-error/10 px-4 py-3 text-sm font-medium text-yd-error">
                  {undeliverableMessage}
                </p>
              ) : null}
              {showAddressForm ? (
                <form
                  className="mt-4 space-y-3 rounded-[12px] border border-yd-border bg-yd-cream/30 p-4"
                  onSubmit={form.handleSubmit((values) => createAddress.mutate(values))}
                >
                  <h3 className="font-semibold text-yd-ink">New delivery address</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input label="Full name" {...form.register("fullName")} error={form.formState.errors.fullName?.message} />
                    <Input label="Phone" {...form.register("phone")} error={form.formState.errors.phone?.message} />
                    <div className="sm:col-span-2">
                      <Input label="Address" {...form.register("addressLine1")} error={form.formState.errors.addressLine1?.message} />
                    </div>
                    <div className="sm:col-span-2">
                      <Input label="Apartment / landmark" {...form.register("addressLine2")} />
                    </div>
                    <Input label="City" {...form.register("city")} error={form.formState.errors.city?.message} />
                    <Select label="Province" {...form.register("state")}>
                      {["AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "QC", "SK", "YT"].map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </Select>
                    <Input
                      label="Postal Code"
                      type="text"
                      inputMode="text"
                      autoComplete="postal-code"
                      autoCapitalize="characters"
                      spellCheck={false}
                      placeholder="T2W 1A1"
                      {...form.register("postalCode", {
                        onChange: (event) => {
                          const next = formatPostalCode(event.target.value, form.getValues("country"));
                          form.setValue("postalCode", next, { shouldValidate: true, shouldDirty: true });
                        },
                      })}
                      error={form.formState.errors.postalCode?.message}
                      hint="Canadian format: e.g. T2W 1A1"
                    />
                    <Input label="Country" {...form.register("country")} error={form.formState.errors.country?.message} />
                    <Select label="Address type" {...form.register("addressType")}>
                      <option value="home">Home</option>
                      <option value="work">Work</option>
                      <option value="other">Other</option>
                    </Select>
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" className="flex-1" onClick={() => setShowAddressForm(false)}>
                      Cancel
                    </Button>
                    <Button className="flex-1" loading={createAddress.isPending}>
                      Save address
                    </Button>
                  </div>
                </form>
              ) : null}
            </section>

            <section className="rounded-[14px] border border-yd-border bg-white p-4 shadow-soft">
              <h2 className="font-display text-xl text-yd-forest">Delivery options</h2>
              <div className="mt-3">
                <SameDayDeliveryBanner compact />
              </div>
              <div className="mt-3 space-y-2">
                <label
                  className={`flex cursor-pointer gap-3 rounded-[12px] border p-4 ${
                    effectiveDeliverySpeed === "standard" ? "border-yd-green bg-yd-green/5" : "border-yd-border"
                  }`}
                >
                  <input
                    type="radio"
                    name="delivery-speed"
                    className="mt-1 accent-yd-green"
                    checked={effectiveDeliverySpeed === "standard"}
                    onChange={() => setDeliverySpeed("standard")}
                  />
                  <span className="flex-1">
                    <span className="flex items-start justify-between gap-3">
                      <p className="font-semibold text-yd-ink">Standard Delivery</p>
                      <p className="shrink-0 text-sm font-semibold text-yd-ink">{standardDeliveryLabel}</p>
                    </span>
                    <p className="mt-0.5 text-sm text-yd-muted">
                      {sameDayStatus?.mode === "same_day"
                        ? "Place this order before the cutoff for same-day delivery (subject to stock)."
                        : sameDayStatus?.mode === "next_day"
                          ? "Same-day cutoff has passed — expect next-day delivery (subject to stock)."
                          : "Products will be delivered as per the estimated time."}
                    </p>
                  </span>
                </label>
                {SUPERFAST_DELIVERY_ENABLED ? (
                  <label
                    className={`flex cursor-pointer gap-3 rounded-[12px] border p-4 ${
                      deliverySpeed === "superfast" ? "border-yd-green bg-yd-green/5" : "border-yd-border"
                    }`}
                  >
                    <input
                      type="radio"
                      name="delivery-speed"
                      className="mt-1 accent-yd-green"
                      checked={deliverySpeed === "superfast"}
                      onChange={() => setDeliverySpeed("superfast")}
                    />
                    <span className="flex-1">
                      <span className="flex items-start justify-between gap-3">
                        <p className="font-semibold text-yd-ink">Superfast Delivery</p>
                        <p className="shrink-0 text-sm font-semibold text-yd-ink">{superfastDeliveryLabel}</p>
                      </span>
                      <p className="mt-0.5 text-sm text-yd-muted">Products delivered the same day.</p>
                      {superfastSurchargeCents > 0 ? (
                        <p className="mt-1 text-xs text-yd-muted">
                          Includes {formatCadFromCents(superfastSurchargeCents)} Superfast surcharge
                          {standardDeliveryFeeCents <= 0 ? " on free standard delivery" : ""}.
                        </p>
                      ) : null}
                    </span>
                  </label>
                ) : null}
              </div>
              <Button
                className="mt-4 w-full"
                size="lg"
                disabled={!selected || undeliverable || deliveryCheck.isFetching}
                onClick={() => {
                  if (!selected) {
                    toast("Select a delivery address", "error");
                    return;
                  }
                  if (undeliverable) {
                    toast(undeliverableMessage, "error");
                    return;
                  }
                  setStep(3);
                  // Start the Square session immediately — don't wait for the step-3 effect.
                  if (
                    paymentMethod === "square" &&
                    squareEnabled &&
                    !squareSession &&
                    !placeOrder.isPending &&
                    cartReady &&
                    quote.data &&
                    !autoStartedCardCheckout.current
                  ) {
                    autoStartedCardCheckout.current = true;
                    placeOrder.mutate();
                  }
                }}
              >
                Confirm address & continue →
              </Button>
            </section>
          </div>
        ) : null}
        {step === 3 ? (
          <div className="relative space-y-3 rounded-[14px] border border-yd-border bg-white p-4 shadow-soft">
            {showPaymentLoading ? (
              <CheckoutPaymentLoading cover="screen" itemImages={paymentLoadingImages} />
            ) : null}
            <h2 className="font-display text-xl text-yd-forest">Payment</h2>
            <p className="text-sm text-yd-muted">
              Deliver to {selected?.fullName}, {selected?.city}
            </p>
            {undeliverable ? (
              <p className="rounded-[12px] border border-yd-error/30 bg-yd-error/10 px-4 py-3 text-sm font-medium text-yd-error">
                {undeliverableMessage}
              </p>
            ) : null}
            {!squareEnabled && !interacEnabled && paymentConfig.isSuccess ? (
              <p className="rounded-[12px] border border-yd-error/30 bg-yd-error/10 px-4 py-3 text-sm font-medium text-yd-error">
                Payments are not available right now. Please try again later.
              </p>
            ) : null}
            <div className="space-y-3">
              {squareEnabled ? (
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-[12px] border p-4 ${
                    paymentMethod === "square" ? "border-yd-green bg-yd-green/5" : "border-yd-border bg-white"
                  }`}
                >
                  <input
                    type="radio"
                    className="mt-1 accent-yd-green"
                    name="checkout-payment-method"
                    checked={paymentMethod === "square"}
                    onChange={() => {
                      setPaymentMethod("square");
                      autoStartedCardCheckout.current = false;
                    }}
                  />
                  <span>
                    <p className="font-semibold">Pay securely</p>
                    <p className="text-xs text-yd-muted">Apple Pay, Google Pay, or card via Square</p>
                  </span>
                </label>
              ) : null}
              {interacEnabled ? (
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-[12px] border p-4 ${
                    paymentMethod === "interac" ? "border-yd-green bg-yd-green/5" : "border-yd-border bg-white"
                  }`}
                >
                  <input
                    type="radio"
                    className="mt-1 accent-yd-green"
                    name="checkout-payment-method"
                    checked={paymentMethod === "interac"}
                    onChange={() => {
                      if (squareSession) void abandonPayment(squareSession.orderId);
                      setSquareSession(null);
                      setPaymentMethod("interac");
                      autoStartedCardCheckout.current = false;
                    }}
                  />
                  <span>
                    <p className="font-semibold">Interac e-Transfer</p>
                    <p className="text-xs text-yd-muted">
                      Manual verification — order ships after we confirm your transfer
                    </p>
                  </span>
                </label>
              ) : null}
            </div>
            {paymentMethod === "interac" && interacEnabled && !undeliverable ? (
              <div className="space-y-3 rounded-[12px] border border-yd-border bg-white p-4">
                <p className="text-sm text-yd-ink">
                  Your order will not be processed until we manually verify your Interac e-Transfer.
                </p>
                {interacDetails?.interacInstructions ? (
                  <p className="text-sm text-yd-muted">{interacDetails.interacInstructions}</p>
                ) : null}
                <div className="rounded-[12px] bg-yd-cream/50 p-3 text-sm text-yd-ink">
                  {interacDetails?.interacEmail ? (
                    <p>
                      Send to email: <span className="font-semibold">{interacDetails.interacEmail}</span>
                    </p>
                  ) : null}
                  {interacDetails?.interacPhone ? (
                    <p className="mt-1">
                      Or phone: <span className="font-semibold">{interacDetails.interacPhone}</span>
                    </p>
                  ) : null}
                  <p className="mt-2 text-xs text-yd-muted">
                    Include your name and order number in the transfer message once the order is created.
                  </p>
                </div>
                <Button
                  className="w-full"
                  size="lg"
                  loading={placeOrder.isPending}
                  disabled={undeliverable || !cartReady || quote.isFetching}
                  onClick={() => placeOrder.mutate()}
                >
                  Place order &amp; get transfer details →
                </Button>
              </div>
            ) : null}
            {paymentMethod === "square" && squareEnabled ? (
            <div className="rounded-[12px] border border-yd-green bg-yd-green/5 p-4">
              {!undeliverable ? (
                <div className="relative mt-4 space-y-3 border-t border-yd-green/20 pt-4">
                  {/* Mount nodes stay laid out under the overlay so Square can attach. */}
                  <div
                    className={`space-y-3 ${showPaymentLoading ? "pointer-events-none opacity-0" : ""}`}
                    aria-hidden={showPaymentLoading}
                  >
                    {squareSession || showPaymentLoading || placeOrder.isPending ? (
                      <div className="relative space-y-2">
                        {applePayAvailable || googlePayAvailable ? (
                          <p className="text-sm font-semibold text-yd-ink">Express checkout</p>
                        ) : null}
                        {applePayAvailable ? (
                          <button
                            type="button"
                            className="apple-pay-button"
                            disabled={paying || undeliverable || !cartReady || quote.isFetching}
                            aria-label="Pay with Apple Pay"
                            onClick={(event) => {
                              event.preventDefault();
                              void payWithDigitalWallet("apple");
                            }}
                          />
                        ) : null}
                        <div
                          id="square-google-pay-button"
                          className={
                            googlePayAvailable
                              ? "min-h-[48px] w-full overflow-hidden rounded-lg [&:not(:empty)]:cursor-pointer"
                              : "min-h-[48px] w-full"
                          }
                          role={googlePayAvailable ? "button" : undefined}
                          tabIndex={googlePayAvailable && !paying ? 0 : -1}
                          aria-label={googlePayAvailable ? "Pay with Google Pay" : undefined}
                          onClick={(event) => {
                            if (!googlePayAvailable || paying || undeliverable || !cartReady || quote.isFetching) {
                              event.preventDefault();
                              event.stopPropagation();
                              return;
                            }
                            void payWithDigitalWallet("google");
                          }}
                          onKeyDown={(event) => {
                            if (event.key !== "Enter" && event.key !== " ") return;
                            event.preventDefault();
                            if (!googlePayAvailable || paying || undeliverable || !cartReady || quote.isFetching) {
                              return;
                            }
                            void payWithDigitalWallet("google");
                          }}
                        />
                        {cardReady && !applePayAvailable && !applePayLikely ? (
                          <p className="text-xs text-yd-muted">
                            Apple Pay appears in Safari on the live HTTPS site after the domain is registered
                            with Square.
                          </p>
                        ) : null}
                        {applePayAvailable || googlePayAvailable ? (
                          <div className="flex items-center gap-3 py-1">
                            <div className="h-px flex-1 bg-yd-border" />
                            <span className="text-xs font-medium uppercase tracking-wide text-yd-muted">
                              or pay with card
                            </span>
                            <div className="h-px flex-1 bg-yd-border" />
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <div id="square-google-pay-button" className="hidden" />
                    )}
                    <p className="text-sm font-semibold text-yd-ink">Enter your card details</p>
                    <p className="text-xs text-yd-muted">
                      Postal Code is prefilled from your delivery address
                      {selected?.postalCode
                        ? ` (${postalCodeForSquare(selected.postalCode, selected.country)})`
                        : ""}
                      . Canadian postal codes are alphanumeric (e.g. T2W 1A1).
                    </p>
                    <div id="square-card-container" className="min-h-[56px]" />
                    {placeOrder.isError && !squareSession ? (
                      <div className="space-y-2">
                        <p className="text-xs text-yd-error">
                          {(placeOrder.error as ApiError)?.message || "Unable to start card checkout."}
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full"
                          onClick={() => {
                            autoStartedCardCheckout.current = false;
                            placeOrder.reset();
                            placeOrder.mutate();
                          }}
                        >
                          Try again
                        </Button>
                      </div>
                    ) : null}
                    {squareSession ? (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Button
                          type="button"
                          variant="outline"
                          className="flex-1"
                          disabled={paying}
                          onClick={() => void cancelSquareCheckout()}
                        >
                          Cancel
                        </Button>
                        <Button
                          className="flex-1"
                          size="lg"
                          loading={paying}
                          disabled={!cardReady || undeliverable || !cartReady || quote.isFetching}
                          onClick={() => void payWithSquare()}
                        >
                          {!cartReady || quote.isFetching ? "Updating totals…" : "Pay now →"}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <aside className="h-fit rounded-[14px] border border-yd-border bg-white p-4 shadow-soft lg:sticky lg:top-28">
        <h2 className="font-display text-xl text-yd-forest">Order summary</h2>
        <div className="mt-3 flex gap-2 overflow-x-auto no-scrollbar">
          {cartData.items
            .filter((item) => !item.parentProductId)
            .slice(0, 4)
            .map((item) => {
            const src = mediaUrl(item.product.thumbnail || item.product.images[0]);
            const qty = Math.max(1, Number(item.quantity) || 1);
            return (
              <div key={item.productId} className="flex w-12 shrink-0 flex-col items-center gap-1">
                {src ? (
                  <img src={src} alt="" className="h-12 w-12 rounded-lg object-cover bg-yd-cream" />
                ) : (
                  <div className="h-12 w-12 rounded-lg bg-yd-cream" />
                )}
                <span className="rounded-full bg-yd-forest px-1.5 py-0.5 text-[10px] font-bold leading-none text-white shadow-soft">
                  x{qty}
                </span>
              </div>
            );
          })}
        </div>
        <h3 className="mt-4 text-sm font-semibold text-yd-muted">Price Details</h3>
        {!cartReady || quote.isFetching ? (
          <p className="mt-2 text-xs text-yd-muted">Updating totals…</p>
        ) : null}
        <dl className="mt-2 space-y-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-yd-muted">Total MRP</dt>
            <dd>{formatCadFromCents(totalMrpCents)}</dd>
          </div>
          {discountOnMrpCents > 0 ? (
            <div className="flex justify-between">
              <dt className="text-yd-green">Discount on MRP</dt>
              <dd className="text-yd-green">−{formatCadFromCents(discountOnMrpCents)}</dd>
            </div>
          ) : null}
          {couponDiscountCents > 0 ? (
            <div className="flex justify-between">
              <dt className="text-yd-green">Coupon discount{couponLabel ? ` (${couponLabel})` : ""}</dt>
              <dd className="text-yd-green">−{formatCadFromCents(couponDiscountCents)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between">
            <dt className="text-yd-muted">
              Delivery{effectiveDeliverySpeed === "superfast" ? " (Superfast)" : ""}
            </dt>
            <dd>{shipping <= 0 ? "Free" : formatCad(shipping)}</dd>
          </div>
          {platformFee > 0 ? (
            <div className="flex justify-between"><dt className="text-yd-muted">Platform fee</dt><dd>{formatCad(platformFee)}</dd></div>
          ) : null}
          {handlingFee > 0 ? (
            <div className="flex justify-between"><dt className="text-yd-muted">Handling</dt><dd>{formatCad(handlingFee)}</dd></div>
          ) : null}
          <div className="flex justify-between gap-3">
            <dt className="text-yd-muted">
              Tax
              {quoteData.taxSnapshot?.jurisdiction ? ` (${quoteData.taxSnapshot.jurisdiction})` : ""}
              <span className="mt-0.5 block text-[11px] font-normal leading-snug">
                {quoteData.taxSnapshot?.groceryOnlyCart && !quoteData.taxSnapshot?.deliveryFeeTaxed
                  ? "Non-taxable groceries excluded; tax on platform fee only (delivery not taxed)"
                  : quoteData.taxSnapshot?.excludesGroceries
                    ? "Excludes non-taxable groceries; includes taxable items, platform & delivery fees"
                    : "On items + platform & delivery fees"}
              </span>
            </dt>
            <dd className="shrink-0">{formatCad(tax)}</dd>
          </div>
          <div className="flex justify-between border-t border-dashed border-yd-border pt-2 text-base font-semibold">
            <dt>Total amount</dt>
            <dd>{formatCad(total)}</dd>
          </div>
        </dl>
        <SavingsBanner totalSavingsCents={totalSavingsCents} />
        <p className="mt-2 text-[11px] text-yd-muted">Totals are calculated server-side in CAD. Tax uses your shipping province.</p>
        <div className="mt-4">
          <CheckoutCouponsSection
            appliedCoupon={appliedCoupon}
            onApply={applyCouponCode}
            onRemove={removeCouponCode}
            cartFingerprint={fingerprint}
            enabled={cartReady}
          />
        </div>
        {step === 1 ? (
          <Button className="mt-3 w-full" disabled={!selected} onClick={() => setStep(2)}>
            Continue to delivery
          </Button>
        ) : null}
      </aside>
    </div>
  );
}
