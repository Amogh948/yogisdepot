import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { adminApi } from "../../services/api/admin.api";
import { PageHeader } from "../../layouts/DashboardLayout";
import { Button } from "../../components/ui/Button";
import { Input, Select } from "../../components/ui/Input";
import { EmptyState, Skeleton } from "../../components/ui/Feedback";
import { entityId, mediaUrl, type Address, type Product, type User } from "../../types";
import { useToastStore } from "../../store/toast.store";
import { ApiError } from "../../services/api/client";
import { formatCad } from "../../utils/money";
import { AdminBackLink } from "../../components/admin/AdminBackLink";

type DraftLine = {
  key: string;
  productId: string;
  skuId?: string;
  name: string;
  image?: string;
  unitPrice: number;
  quantity: number;
  parentProductId?: string;
  includedPerParent?: number;
};

function childChargePrice(parent: Product, childPrice: number): number {
  if (parent.addChildPricesToParent === false && (parent.price ?? 0) > 0) return 0;
  return childPrice;
}

function includedChildLines(parent: Product, parentQty: number): DraftLine[] {
  const parentId = entityId(parent);
  return (parent.childProducts || [])
    .filter((child) => child.productId && child.productId !== parentId)
    .map((child) => {
      const per = Math.max(1, Math.floor(Number(child.quantity) || 1));
      return {
        key: `${parentId}-${child.productId}`,
        productId: child.productId,
        name: child.name || "Included item",
        image: child.image,
        unitPrice: childChargePrice(parent, Number(child.price || 0)),
        quantity: parentQty * per,
        parentProductId: parentId,
        includedPerParent: per,
      };
    });
}

export function AdminCreateOrderPage() {
  const navigate = useNavigate();
  const toast = useToastStore((s) => s.push);
  const [customerSearch, setCustomerSearch] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [addressId, setAddressId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"manual" | "interac" | "cod" | "square">("manual");
  const [paymentStatus, setPaymentStatus] = useState<"paid" | "pending">("paid");
  const [paymentEmail, setPaymentEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [saving, setSaving] = useState(false);

  const customers = useQuery({
    queryKey: ["admin-customers-search", customerSearch],
    queryFn: () => adminApi.customers(customerSearch.trim() || undefined),
  });
  const customerDetail = useQuery({
    queryKey: ["admin-customer", customerId],
    queryFn: () => adminApi.customer(customerId),
    enabled: Boolean(customerId),
  });
  const products = useQuery({
    queryKey: ["admin-products-search", productSearch],
    queryFn: () => adminApi.products({ search: productSearch.trim() || undefined, limit: 20 }),
    enabled: productSearch.trim().length >= 2,
  });

  const addresses = (customerDetail.data?.data?.addresses || []) as Address[];
  const selectedCustomer = customerDetail.data?.data as (User & { addresses?: Address[] }) | undefined;

  const estimatedTotal = useMemo(
    () => lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0),
    [lines],
  );

  const addProduct = async (product: Product) => {
    const id = entityId(product);
    let source = product;
    try {
      const stack = await adminApi.productStack(id);
      const data = stack.data as {
        name?: string;
        price?: number;
        childProducts?: Product["childProducts"];
        addChildPricesToParent?: boolean;
      };
      source = {
        ...product,
        name: data.name || product.name,
        price: typeof data.price === "number" ? data.price : product.price,
        childProducts: data.childProducts || product.childProducts,
        addChildPricesToParent: data.addChildPricesToParent ?? product.addChildPricesToParent,
      };
    } catch {
      source = product;
    }
    setLines((current) => {
      const existing = current.find((line) => line.productId === id && !line.parentProductId);
      if (existing) {
        const quantity = existing.quantity + 1;
        return current.map((line) => {
          if (line.key === existing.key) return { ...line, quantity };
          if (line.parentProductId === id) {
            return { ...line, quantity: quantity * Math.max(1, line.includedPerParent || 1) };
          }
          return line;
        });
      }
      return [
        ...current,
        {
          key: `${id}-${Date.now()}`,
          productId: id,
          name: source.name || product.name,
          image: source.thumbnail || source.images?.[0] || product.thumbnail || product.images?.[0],
          unitPrice: Number(source.price ?? product.price ?? 0),
          quantity: 1,
        },
        ...includedChildLines(source, 1),
      ];
    });
  };

  const submit = async () => {
    if (!customerId) {
      toast("Select a customer", "error");
      return;
    }
    if (!addressId) {
      toast("Select a delivery address", "error");
      return;
    }
    if (!lines.length) {
      toast("Add at least one product", "error");
      return;
    }
    setSaving(true);
    try {
      const result = await adminApi.createOrder({
        customerId,
        addressId,
        items: lines
          .filter((line) => !line.parentProductId)
          .map((line) => ({
            productId: line.productId,
            skuId: line.skuId,
            quantity: line.quantity,
          })),
        paymentMethod,
        paymentStatus: paymentMethod === "manual" || paymentMethod === "square" ? (paymentMethod === "square" ? "pending" : "paid") : paymentStatus,
        confirmOrder: paymentMethod !== "square" && (paymentMethod === "manual" || paymentStatus === "paid"),
        paymentEmail: paymentMethod === "square" ? paymentEmail.trim() || selectedCustomer?.email : undefined,
        notes: notes.trim() || undefined,
      });
      toast("Order created");
      navigate(`/admin/orders/${entityId(result.data)}`);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : "Could not create order", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Create order" action={<AdminBackLink fallback="/admin/orders" />} />
      <p className="text-sm text-yd-muted">
        Place a phone or offline order for a registered customer. Totals (tax/delivery) are calculated on the server.
      </p>

      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-soft">
        <h2 className="font-display text-lg text-yd-forest">Customer</h2>
        <Input
          label="Search customers"
          value={customerSearch}
          onChange={(event) => setCustomerSearch(event.target.value)}
          placeholder="Name or email"
        />
        {customers.isLoading ? <Skeleton className="h-20" /> : null}
        <div className="max-h-48 space-y-2 overflow-y-auto">
          {(customers.data?.items || []).slice(0, 8).map((user) => {
            const id = entityId(user);
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setCustomerId(id);
                  setAddressId("");
                }}
                className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-sm ${
                  customerId === id ? "border-yd-green bg-yd-green/5" : "border-yd-border"
                }`}
              >
                <span>
                  {user.firstName} {user.lastName}
                  <span className="block text-xs text-yd-muted">{user.email}</span>
                </span>
              </button>
            );
          })}
        </div>
        {selectedCustomer ? (
          <p className="text-sm text-yd-ink">
            Selected: {selectedCustomer.firstName} {selectedCustomer.lastName} ({selectedCustomer.email})
          </p>
        ) : null}
        {customerId ? (
          addresses.length ? (
            <Select
              label="Delivery address"
              value={addressId}
              onChange={(event) => setAddressId(event.target.value)}
            >
              <option value="">Select address</option>
              {addresses.map((address) => (
                <option key={entityId(address)} value={entityId(address)}>
                  {address.fullName} — {address.addressLine1}, {address.city} {address.postalCode}
                </option>
              ))}
            </Select>
          ) : (
            <EmptyState
              title="No saved addresses"
              body="Add an address on the customer profile first."
              action={
                <Link className="font-semibold text-yd-green" to={`/admin/customers/${customerId}`}>
                  Open customer →
                </Link>
              }
            />
          )
        ) : null}
      </section>

      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-soft">
        <h2 className="font-display text-lg text-yd-forest">Products</h2>
        <Input
          label="Search products"
          value={productSearch}
          onChange={(event) => setProductSearch(event.target.value)}
          placeholder="Type at least 2 characters"
        />
        {productSearch.trim().length >= 2 ? (
          <div className="max-h-48 space-y-2 overflow-y-auto">
            {(products.data?.items || []).map((product) => (
              <button
                key={entityId(product)}
                type="button"
                onClick={() => void addProduct(product)}
                className="flex w-full items-center gap-3 rounded-xl border border-yd-border px-3 py-2 text-left text-sm hover:border-yd-green/40"
              >
                {product.thumbnail || product.images?.[0] ? (
                  <img
                    src={mediaUrl(product.thumbnail || product.images?.[0] || "")}
                    alt=""
                    className="h-10 w-10 rounded-lg object-cover"
                  />
                ) : null}
                <span className="flex-1">
                  {product.name}
                  <span className="block text-xs text-yd-muted">{formatCad(product.price)}</span>
                </span>
                <span className="font-semibold text-yd-green">Add</span>
              </button>
            ))}
          </div>
        ) : null}
        {lines.length ? (
          <div className="space-y-2">
            {lines
              .filter((line) => !line.parentProductId)
              .map((line) => (
                <div key={line.key} className="space-y-2">
                  <div className="flex items-center gap-3 rounded-xl border border-yd-border p-3">
                    {line.image ? (
                      <img src={mediaUrl(line.image)} alt="" className="h-12 w-12 rounded-lg object-cover" />
                    ) : null}
                    <div className="flex-1">
                      <p className="font-semibold text-yd-ink">{line.name}</p>
                      <p className="text-xs text-yd-muted">{formatCad(line.unitPrice)} each</p>
                    </div>
                    <Input
                      label="Qty"
                      type="number"
                      min={1}
                      value={String(line.quantity)}
                      onChange={(event) => {
                        const quantity = Math.max(1, Number(event.target.value) || 1);
                        setLines((current) =>
                          current.map((row) => {
                            if (row.key === line.key) return { ...row, quantity };
                            if (row.parentProductId === line.productId) {
                              return { ...row, quantity: quantity * Math.max(1, row.includedPerParent || 1) };
                            }
                            return row;
                          }),
                        );
                      }}
                      className="w-20"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        setLines((current) =>
                          current.filter((row) => row.key !== line.key && row.parentProductId !== line.productId),
                        )
                      }
                    >
                      Remove
                    </Button>
                  </div>
                  {lines
                    .filter((child) => child.parentProductId === line.productId)
                    .map((child) => (
                      <div
                        key={child.key}
                        className="ml-6 flex items-center gap-3 rounded-xl border border-dashed border-yd-border bg-yd-cream/40 p-3"
                      >
                        {child.image ? (
                          <img src={mediaUrl(child.image)} alt="" className="h-10 w-10 rounded-lg object-cover" />
                        ) : (
                          <div className="h-10 w-10 rounded-lg bg-white" />
                        )}
                        <div className="flex-1">
                          <p className="font-semibold text-yd-ink">{child.name}</p>
                          <p className="text-xs text-yd-muted">Included with {line.name}</p>
                          <p className="text-xs text-yd-muted">
                            Qty {child.quantity} · {formatCad(child.unitPrice)} each
                          </p>
                        </div>
                      </div>
                    ))}
                </div>
              ))}
            <p className="text-sm text-yd-muted">
              Merchandise estimate {formatCad(estimatedTotal)} (before tax &amp; delivery)
            </p>
          </div>
        ) : (
          <p className="text-sm text-yd-muted">No products added yet.</p>
        )}
      </section>

      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-soft">
        <h2 className="font-display text-lg text-yd-forest">Payment</h2>
        <Select
          label="Payment method"
          value={paymentMethod}
          onChange={(event) => {
            const next = event.target.value as "manual" | "interac" | "cod" | "square";
            setPaymentMethod(next);
            setPaymentStatus(next === "manual" ? "paid" : "pending");
            if (next === "square" && selectedCustomer?.email) setPaymentEmail(selectedCustomer.email);
          }}
        >
          <option value="manual">Already paid (cash / phone / other)</option>
          <option value="interac">Interac e-Transfer (pending verification)</option>
          <option value="cod">Cash on delivery</option>
          <option value="square">Pay Using Card</option>
        </Select>
        {paymentMethod === "square" ? (
          <div className="space-y-1">
            <Input
              label="Payment link email"
              type="email"
              value={paymentEmail}
              onChange={(event) => setPaymentEmail(event.target.value)}
              placeholder={selectedCustomer?.email || "customer@example.com"}
            />
            <p className="text-xs text-yd-muted">
              The customer will receive a secure card payment link. The order stays unpaid until they complete payment.
            </p>
          </div>
        ) : null}
        {paymentMethod !== "manual" && paymentMethod !== "square" ? (
          <Select
            label="Payment status"
            value={paymentStatus}
            onChange={(event) => setPaymentStatus(event.target.value as "paid" | "pending")}
          >
            <option value="pending">Pending verification</option>
            <option value="paid">Already received</option>
          </Select>
        ) : null}
        <Input label="Notes (optional)" value={notes} onChange={(event) => setNotes(event.target.value)} />
        <Button type="button" loading={saving} onClick={() => void submit()}>
          Create order
        </Button>
      </section>
    </div>
  );
}
