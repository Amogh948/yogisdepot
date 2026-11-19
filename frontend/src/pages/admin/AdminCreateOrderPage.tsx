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
};

export function AdminCreateOrderPage() {
  const navigate = useNavigate();
  const toast = useToastStore((s) => s.push);
  const [customerSearch, setCustomerSearch] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [addressId, setAddressId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"manual" | "interac" | "cod">("manual");
  const [paymentStatus, setPaymentStatus] = useState<"paid" | "pending">("paid");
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

  const addProduct = (product: Product) => {
    const id = entityId(product);
    setLines((current) => {
      const existing = current.find((line) => line.productId === id);
      if (existing) {
        return current.map((line) =>
          line.productId === id ? { ...line, quantity: line.quantity + 1 } : line,
        );
      }
      return [
        ...current,
        {
          key: `${id}-${Date.now()}`,
          productId: id,
          name: product.name,
          image: product.thumbnail || product.images?.[0],
          unitPrice: Number(product.price || 0),
          quantity: 1,
        },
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
        items: lines.map((line) => ({
          productId: line.productId,
          skuId: line.skuId,
          quantity: line.quantity,
        })),
        paymentMethod,
        paymentStatus: paymentMethod === "manual" ? "paid" : paymentStatus,
        confirmOrder: paymentMethod === "manual" || paymentStatus === "paid",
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
                onClick={() => addProduct(product)}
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
            {lines.map((line) => (
              <div key={line.key} className="flex items-center gap-3 rounded-xl border border-yd-border p-3">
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
                      current.map((row) => (row.key === line.key ? { ...row, quantity } : row)),
                    );
                  }}
                  className="w-20"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setLines((current) => current.filter((row) => row.key !== line.key))}
                >
                  Remove
                </Button>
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
            const next = event.target.value as "manual" | "interac" | "cod";
            setPaymentMethod(next);
            setPaymentStatus(next === "manual" ? "paid" : "pending");
          }}
        >
          <option value="manual">Already paid (cash / phone / other)</option>
          <option value="interac">Interac e-Transfer (pending verification)</option>
          <option value="cod">Cash on delivery</option>
        </Select>
        {paymentMethod !== "manual" ? (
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
