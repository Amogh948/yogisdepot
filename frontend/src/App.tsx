import { Navigate, Route, Routes } from "react-router-dom";
import { PublicLayout } from "./layouts/PublicLayout";
import { AdminLayout, VendorLayout } from "./layouts/DashboardLayout";
import { GuestRoute, ProtectedRoute } from "./routes/guards";
import { HomePage } from "./pages/public/HomePage";
import { SurveyPage } from "./pages/public/SurveyPage";
import { ProductListingPage } from "./pages/public/ProductListingPage";
import { ProductDetailPage } from "./pages/public/ProductDetailPage";
import { CategoriesPage } from "./pages/public/CategoriesPage";
import { LoginPage, RegisterPage } from "./pages/public/AuthPages";
import {
  BrandDetailPage,
  BrandsPage,
  FestivalDetailPage,
  FestivalPage,
  GiftsPage,
  HelpPage,
  MerchandisingCollectionPage,
  OffersPage,
} from "./pages/public/DiscoveryPages";
import { CartPage } from "./pages/customer/CartPage";
import { CheckoutPage } from "./pages/customer/CheckoutPage";
import { OrderSuccessPage } from "./pages/customer/OrderSuccessPage";
import { PayOrderPage } from "./pages/customer/PayOrderPage";
import { OrderDetailPage, OrdersPage } from "./pages/customer/OrdersPage";
import { AddressesPage, ProfilePage, VendorApplyPage, WishlistPage } from "./pages/customer/AccountPages";
import {
  AdminCategoriesPage,
  AdminCategoryDetailPage,
  AdminCouponFormPage,
  AdminCouponsPage,
  AdminCustomerFormPage,
  AdminCustomersPage,
  AdminOrderDetailPage,
  AdminOrdersPage,
  AdminProductEditPage,
  AdminProductsPage,
  AdminProductWizardPage,
  AdminReviewsPage,
  AdminSettingsPage,
} from "./pages/admin/AdminPages";
import { AdminCreateOrderPage } from "./pages/admin/AdminCreateOrderPage";
import { AdminMerchandisingFormPage, AdminMerchandisingPage, AdminFestivalFormPage, AdminFestivalsPage } from "./pages/admin/AdminMerchandisingPages";
import { AdminAnalyticsPage, AdminDashboardPage } from "./pages/admin/AdminDashboardPage";
import { AdminBrandFormPage, AdminBrandsPage } from "./pages/admin/AdminBrandPages";
import { AdminExhibitionLeadsPage } from "./pages/admin/AdminExhibitionLeadsPage";
import {
  AdminDeliveryLocationFormPage,
  AdminDeliveryLocationsPage,
} from "./pages/admin/AdminDeliveryLocationsPage";
import { AdminTaxRatesPage } from "./pages/admin/AdminTaxRatesPage";
import { AdminHomeSectionFormPage, AdminHomeSectionsPage } from "./pages/admin/AdminHomeSectionsPage";
import { AdminVendorFormPage, AdminVendorsPage } from "./pages/admin/AdminVendorPages";
import {
  VendorAnalyticsPage,
  VendorDashboardPage,
  VendorInventoryPage,
  VendorOrderDetailPage,
  VendorOrdersPage,
  VendorProductFormPage,
  VendorProductsPage,
  VendorProfilePage,
} from "./pages/vendor/VendorPages";

export default function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<HomePage />} />
        <Route path="survey" element={<SurveyPage />} />
        <Route path="products" element={<ProductListingPage mode="all" />} />
        <Route path="products/:slug" element={<ProductDetailPage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="categories/:slug" element={<ProductListingPage mode="category" />} />
        <Route path="search" element={<ProductListingPage mode="search" />} />
        <Route path="offers" element={<OffersPage />} />
        <Route path="collections/:slug" element={<MerchandisingCollectionPage />} />
        <Route path="festival" element={<FestivalPage />} />
        <Route path="festival/:slug" element={<FestivalDetailPage />} />
        <Route path="gifts" element={<GiftsPage />} />
        <Route path="brands" element={<BrandsPage />} />
        <Route path="brands/:slug" element={<BrandDetailPage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="pay/:token" element={<PayOrderPage />} />
        <Route path="account" element={<Navigate to="/profile" replace />} />
        <Route path="account/orders" element={<Navigate to="/orders" replace />} />
        <Route path="account/wishlist" element={<Navigate to="/wishlist" replace />} />
        <Route path="account/addresses" element={<Navigate to="/addresses" replace />} />
        <Route path="account/notifications" element={<Navigate to="/profile" replace />} />
        <Route path="account/payments" element={<Navigate to="/profile" replace />} />
        <Route path="cart" element={<CartPage />} />
        <Route element={<GuestRoute />}>
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
        </Route>
        <Route element={<ProtectedRoute roles={["customer", "admin", "vendor"]} />}>
          <Route path="profile" element={<ProfilePage />} />
          <Route path="vendors/apply" element={<VendorApplyPage />} />
        </Route>
        <Route element={<ProtectedRoute roles={["customer", "admin"]} />}>
          <Route path="checkout" element={<CheckoutPage />} />
          <Route path="order-success" element={<OrderSuccessPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="orders/:id" element={<OrderDetailPage />} />
          <Route path="wishlist" element={<WishlistPage />} />
          <Route path="addresses" element={<AddressesPage />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute roles={["admin"]} />}>
        <Route path="admin" element={<AdminLayout />}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<AdminDashboardPage />} />
          <Route path="vendors" element={<AdminVendorsPage />} />
          <Route path="vendors/new" element={<AdminVendorFormPage />} />
          <Route path="vendors/:id" element={<AdminVendorFormPage />} />
          <Route path="products" element={<AdminProductsPage />} />
          <Route path="products/new" element={<AdminProductWizardPage />} />
          <Route path="products/:id/edit" element={<AdminProductEditPage />} />
          <Route path="merchandising" element={<AdminMerchandisingPage />} />
          <Route path="merchandising/new" element={<AdminMerchandisingFormPage />} />
          <Route path="merchandising/:id" element={<AdminMerchandisingFormPage />} />
          <Route path="home-sections" element={<AdminHomeSectionsPage />} />
          <Route path="home-sections/:keyOrId" element={<AdminHomeSectionFormPage />} />
          <Route path="festivals" element={<AdminFestivalsPage />} />
          <Route path="festivals/new" element={<AdminFestivalFormPage />} />
          <Route path="festivals/:id" element={<AdminFestivalFormPage />} />
          <Route path="brands" element={<AdminBrandsPage />} />
          <Route path="brands/new" element={<AdminBrandFormPage />} />
          <Route path="brands/:id" element={<AdminBrandFormPage />} />
          <Route path="categories" element={<AdminCategoriesPage />} />
          <Route path="categories/new" element={<AdminCategoryDetailPage />} />
          <Route path="categories/:id" element={<AdminCategoryDetailPage />} />
          <Route path="orders" element={<AdminOrdersPage />} />
          <Route path="orders/new" element={<AdminCreateOrderPage />} />
          <Route path="orders/:id" element={<AdminOrderDetailPage />} />
          <Route path="customers" element={<AdminCustomersPage />} />
          <Route path="customers/new" element={<AdminCustomerFormPage />} />
          <Route path="customers/:id" element={<AdminCustomerFormPage />} />
          <Route path="coupons" element={<AdminCouponsPage />} />
          <Route path="coupons/new" element={<AdminCouponFormPage />} />
          <Route path="coupons/:id" element={<AdminCouponFormPage />} />
          <Route path="reviews" element={<AdminReviewsPage />} />
          <Route path="analytics" element={<AdminAnalyticsPage />} />
          <Route path="delivery-locations" element={<AdminDeliveryLocationsPage />} />
          <Route path="delivery-locations/new" element={<AdminDeliveryLocationFormPage />} />
          <Route path="delivery-locations/:id" element={<AdminDeliveryLocationFormPage />} />
          <Route path="tax-rates" element={<AdminTaxRatesPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
          <Route path="exhibition-leads" element={<AdminExhibitionLeadsPage />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute roles={["vendor"]} />}>
        <Route path="vendor" element={<VendorLayout />}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<VendorDashboardPage />} />
          <Route path="products" element={<VendorProductsPage />} />
          <Route path="products/create" element={<VendorProductFormPage />} />
          <Route path="products/:id/edit" element={<VendorProductFormPage />} />
          <Route path="orders" element={<VendorOrdersPage />} />
          <Route path="orders/:id" element={<VendorOrderDetailPage />} />
          <Route path="inventory" element={<VendorInventoryPage />} />
          <Route path="analytics" element={<VendorAnalyticsPage />} />
          <Route path="profile" element={<VendorProfilePage />} />
        </Route>
      </Route>
    </Routes>
  );
}
