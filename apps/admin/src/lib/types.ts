export type Membership = {
  tenantId: string;
  tenantName: string;
  roles: string[];
};

export type User = {
  id: string;
  email: string;
  name: string;
};

export type LoginResponse = {
  user: User;
  memberships: Membership[];
  platformRoles?: string[];
  accessToken: string | null;
  expiresAt?: string;
};

export type AdminSession = {
  accessToken: string;
  user: User;
  membership: Membership;
  platformRoles?: string[];
  expiresAt?: string;
};

export type Store = {
  id: string;
  name: string;
  slug: string;
  status: string;
  settings?: {
    logoUrl?: string;
    bannerUrl?: string;
    headline?: string;
    subtitle?: string;
  };
  created_at: string;
};

export type StoreDomain = {
  id: string;
  tenant_id: string;
  store_id: string;
  domain: string;
  type: "subdomain" | "custom";
  status: "pending" | "active";
  verified_at: string | null;
  created_at: string;
};

export type Category = {
  id: string;
  tenant_id: string;
  store_id: string;
  name: string;
  slug: string;
  description: string | null;
  created_at: string;
  updated_at: string;
};

export type ProductImage = {
  id: string;
  product_id: string;
  public_url: string;
  alt_text: string | null;
  position: number;
  created_at: string;
};

export type ProductVariant = {
  id: string;
  product_id: string;
  name: string;
  sku: string | null;
  price_cents: number | null;
  stock_quantity: number;
  attributes: Record<string, string>;
  created_at: string;
  updated_at: string;
};

export type Product = {
  id: string;
  tenant_id: string;
  store_id: string;
  category_id: string | null;
  name: string;
  slug: string;
  description: string | null;
  sku: string | null;
  price_cents: number;
  compare_at_price_cents: number | null;
  stock_quantity: number;
  variants_count: number;
  images: ProductImage[];
  currency: string;
  status: "draft" | "active";
  created_at: string;
  updated_at: string;
};

export type ProductListResponse = {
  items: Product[];
  total: number;
  limit: number;
  offset: number;
};

export type Plan = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  monthly_price_cents: number;
  annual_price_cents: number;
  trial_days: number;
  limits: Record<string, number>;
  features: Record<string, boolean>;
};

export type Subscription = {
  id: string;
  status: string;
  billing_cycle: "monthly" | "annual";
  current_period_start: string;
  current_period_end: string;
  trial_ends_at: string | null;
  cancel_at_period_end: boolean;
  plan_slug: string;
  plan_name: string;
  limits: Record<string, number>;
};

export type Invoice = {
  id: string;
  amount_cents: number;
  currency: string;
  status: string;
  due_at: string | null;
  created_at: string;
};

export type PlatformTenant = {
  id: string;
  name: string;
  slug: string;
  status: string;
  created_at: string;
  owner_name: string | null;
  owner_email: string | null;
  stores_count: number;
  plan_name: string | null;
  subscription_status: string | null;
  current_period_end: string | null;
};

export type PlatformTenantList = {
  items: PlatformTenant[];
  total: number;
  limit: number;
  offset: number;
};
