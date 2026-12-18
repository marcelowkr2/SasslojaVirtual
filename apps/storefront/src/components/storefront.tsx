"use client";

import { useEffect, useMemo, useState } from "react";

type Category = {
  id: string;
  name: string;
  icon?: string;
};

type StoreBranding = {
  name: string;
  settings?: {
    logoUrl?: string;
    bannerUrl?: string;
    headline?: string;
    subtitle?: string;
  };
};

type Product = {
  id: string;
  category_id: string | null;
  name: string;
  slug: string;
  description: string | null;
  sku: string | null;
  price_cents: number;
  compare_at_price_cents: number | null;
  stock_quantity: number;
  variants_count: number;
  images: Array<{ id: string; public_url: string; alt_text: string | null }>;
};

type CartLine = { product: Product; quantity: number };
type StoreContext = { tenantId: string; storeId: string };

const DEMO_CATEGORIES = [
  { id: "vestidos", name: "Vestidos", icon: "dress" },
  { id: "blusas", name: "Blusas", icon: "shirt" },
  { id: "calcados", name: "Calçados", icon: "shoe" },
  { id: "bolsas", name: "Bolsas e acessórios", icon: "bag" },
  { id: "beleza", name: "Beleza", icon: "beauty" },
];

const DEMO_PRODUCTS: Product[] = [
  { id: "1", category_id: "vestidos", name: "Vestido Midi Floral", slug: "vestido-midi-floral", description: null, sku: "MODA-001", price_cents: 14990, compare_at_price_cents: 18990, stock_quantity: 12, variants_count: 0, images: [{ id: "1", public_url: "https://images.unsplash.com/photo-1595777457583-95e059d581b8?auto=format&fit=crop&w=700&q=85", alt_text: "Vestido Midi Floral" }] },
  { id: "2", category_id: "calcados", name: "Tênis Casual Branco", slug: "tenis-casual-branco", description: null, sku: "MODA-002", price_cents: 12990, compare_at_price_cents: null, stock_quantity: 18, variants_count: 0, images: [{ id: "2", public_url: "https://images.unsplash.com/photo-1549298916-b41d501d3772?auto=format&fit=crop&w=700&q=85", alt_text: "Tênis Casual Branco" }] },
  { id: "3", category_id: "bolsas", name: "Bolsa Transversal Premium", slug: "bolsa-transversal-premium", description: null, sku: "MODA-003", price_cents: 19990, compare_at_price_cents: null, stock_quantity: 8, variants_count: 0, images: [{ id: "3", public_url: "https://images.unsplash.com/photo-1584917865442-de89df76afd3?auto=format&fit=crop&w=700&q=85", alt_text: "Bolsa Transversal Premium" }] },
  { id: "4", category_id: "beleza", name: "Óculos de Sol Aviador", slug: "oculos-de-sol-aviador", description: null, sku: "MODA-004", price_cents: 8990, compare_at_price_cents: null, stock_quantity: 20, variants_count: 0, images: [{ id: "4", public_url: "https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=700&q=85", alt_text: "Óculos de Sol Aviador" }] },
];

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000").replace(/\/$/, "");

export function Storefront() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const [favorites, setFavorites] = useState<string[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [storeContext, setStoreContext] = useState<StoreContext | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [orderConfirmation, setOrderConfirmation] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [storeBranding, setStoreBranding] = useState<StoreBranding | null>(null);

  useEffect(() => {
    async function resolveAndLoadStore() {
      const params = new URLSearchParams(window.location.search);
      let tenantId = params.get("tenantId");
      let storeId = params.get("storeId");
      const hostname = window.location.hostname;

      if (!tenantId || !storeId) {
        if (!tenantId && !storeId && (hostname === "localhost" || hostname === "127.0.0.1")) {
          setCategories(DEMO_CATEGORIES);
          setProducts(DEMO_PRODUCTS);
          setStoreBranding({ name: "AuraModa" });
          return;
        }
        if (hostname !== "localhost" && hostname !== "127.0.0.1") {
          const resolution = await fetch(
            `${API_URL}/api/v1/tenant/public/domains/${encodeURIComponent(hostname)}`,
          ).then((response) => response.ok ? response.json() : null);
          if (resolution?.tenant_id && resolution?.store_id) {
            tenantId = resolution.tenant_id;
            storeId = resolution.store_id;
          }
        }
      }
      if (!tenantId || !storeId) return;
      setStoreContext({ tenantId, storeId });

      Promise.all([
        fetch(`${API_URL}/api/v1/tenant/public/tenants/${tenantId}/stores/${storeId}`).then((response) => response.ok ? response.json() : null),
        fetch(`${API_URL}/api/v1/catalog/public/tenants/${tenantId}/stores/${storeId}/categories`).then((response) => response.ok ? response.json() : []),
        fetch(`${API_URL}/api/v1/catalog/public/tenants/${tenantId}/stores/${storeId}/products?limit=24&offset=0`).then((response) => response.ok ? response.json() : { items: [] }),
      ]).then(([store, categoryRows, productRows]: [StoreBranding | null, Category[], { items: Product[] }]) => {
        if (store) setStoreBranding(store);
        setCategories(categoryRows);
        setProducts(productRows.items);
      }).catch(() => {});
    }

    void resolveAndLoadStore();
  }, []);

  useEffect(() => {
    document.title = storeBranding?.name
      ? `${storeBranding.name} | VitrinePro`
      : "VitrinePro | Sua loja";
  }, [storeBranding?.name]);

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((product) =>
      (!selectedCategoryId || product.category_id === selectedCategoryId) &&
      (!term ||
        product.name.toLowerCase().includes(term) ||
        product.sku?.toLowerCase().includes(term)),
    );
  }, [products, search, selectedCategoryId]);
  const selectedCategory = categories.find((category) => category.id === selectedCategoryId);
  const cartCount = useMemo(
    () => Object.values(cart).reduce((count, line) => count + line.quantity, 0),
    [cart],
  );
  const cartSubtotal = useMemo(
    () => Object.values(cart).reduce((total, line) => total + line.product.price_cents * line.quantity, 0),
    [cart],
  );

  function addToCart(product: Product) {
    if (product.variants_count > 0 || product.stock_quantity < 1) return;
    setCheckoutError("");
    setOrderConfirmation("");
    setIdempotencyKey("");
    setCart((current) => {
      const currentQuantity = current[product.id]?.quantity ?? 0;
      if (currentQuantity >= product.stock_quantity) return current;
      return { ...current, [product.id]: { product, quantity: currentQuantity + 1 } };
    });
  }

  function changeCartQuantity(productId: string, quantity: number) {
    setCheckoutError("");
    setOrderConfirmation("");
    setIdempotencyKey("");
    setCart((current) => {
      const line = current[productId];
      if (!line) return current;
      if (quantity < 1) {
        const next = { ...current };
        delete next[productId];
        return next;
      }
      return {
        ...current,
        [productId]: {
          ...line,
          quantity: Math.min(quantity, line.product.stock_quantity),
        },
      };
    });
  }

  function toggleFavorite(productId: string) {
    setFavorites((current) =>
      current.includes(productId)
        ? current.filter((id) => id !== productId)
        : [...current, productId],
    );
  }

  async function submitCheckout(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCheckoutError("");
    setOrderConfirmation("");
    if (!storeContext) {
      setCheckoutError("Esta loja ainda não está configurada para receber pedidos.");
      return;
    }
    if (!cartCount) {
      setCheckoutError("Adicione ao menos um produto ao carrinho.");
      return;
    }

    setCheckoutBusy(true);
    const data = new FormData(event.currentTarget);
    const requestKey = idempotencyKey || crypto.randomUUID();
    setIdempotencyKey(requestKey);
    const localHost = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    try {
      const response = await fetch(`${API_URL}/api/v1/orders/public/checkout`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": requestKey,
        },
        body: JSON.stringify({
          storeDomain: window.location.hostname,
          ...(localHost ? storeContext : {}),
          customer: {
            name: String(data.get("name") ?? ""),
            email: String(data.get("email") ?? ""),
            phone: String(data.get("phone") ?? ""),
          },
          deliveryAddress: {
            postalCode: String(data.get("postalCode") ?? ""),
            street: String(data.get("street") ?? ""),
            number: String(data.get("number") ?? ""),
            complement: String(data.get("complement") ?? "") || null,
            neighborhood: String(data.get("neighborhood") ?? ""),
            city: String(data.get("city") ?? ""),
            state: String(data.get("state") ?? ""),
          },
          items: Object.values(cart).map(({ product, quantity }) => ({
            productId: product.id,
            quantity,
          })),
        }),
      });
      const payload = await response.json().catch(() => null) as { id?: string; message?: string | string[] } | null;
      if (!response.ok) {
        const message = Array.isArray(payload?.message) ? payload.message.join(", ") : payload?.message;
        throw new Error(message || "Não foi possível registrar o pedido.");
      }
      setOrderConfirmation(payload?.id ?? "Pedido recebido");
      setCart({});
      setCartOpen(false);
      setIdempotencyKey("");
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : "Não foi possível registrar o pedido.");
    } finally {
      setCheckoutBusy(false);
    }
  }

  const storeName = storeBranding?.name || "Sua loja";
  const nameParts = storeName.split(/\s+/);
  const logoTextFirst = nameParts[0] || "Aura";
  const logoTextRest = nameParts.slice(1).join(" ");
  const headline = storeBranding?.settings?.headline || "Encontre o que você procura";
  const subtitle = storeBranding?.settings?.subtitle || "Confira os produtos disponíveis. A loja confirmará o pagamento e o frete.";
  const bannerUrl = storeBranding?.settings?.bannerUrl;
  const logoUrl = storeBranding?.settings?.logoUrl;

  return (
    <main className="storefront">
      <header className="store-header">
        <a className="store-brand" href="#" aria-label={`${storeName} início`}>
          {logoUrl
            ? <img className="store-brand-logo" src={logoUrl} alt={storeName} />
            : <><span>{logoTextFirst}</span>{logoTextRest && <strong>{logoTextRest}</strong>}</>}
        </a>
        <nav className="store-nav" aria-label="Navegação da loja">
          {categories.length > 0 && <a href="#categories" onClick={() => setSelectedCategoryId(null)}>Categorias</a>}
          <a href="#products">Produtos</a>
        </nav>
        <form className="store-search" onSubmit={(event) => event.preventDefault()}>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Pesquisar produtos" aria-label="Pesquisar produtos" />
          <button type="submit" aria-label="Buscar"><Icon name="search" /></button>
        </form>
        <div className="store-actions">
          <button type="button" className="cart-button" aria-label={`Carrinho com ${cartCount} itens`} onClick={() => setCartOpen((open) => !open)}>
            <Icon name="cart" /><b>{cartCount}</b>
          </button>
        </div>
      </header>

      <div className="store-content">
        <section className="hero" id="novidades">
          <div className="hero-copy">
            <span className="hero-kicker">LOJA ONLINE</span>
            <h1>{headline}</h1>
            <p>{subtitle}</p>
            <a href="#products">Ver produtos</a>
          </div>
          <div className="hero-art" aria-hidden="true">
            {bannerUrl
              ? <img src={bannerUrl} alt="" />
              : <div className="hero-art-placeholder"><span>{storeName}</span></div>}
          </div>
        </section>

        <section className="benefits" aria-label="Benefícios">
          <Benefit icon="grid" title="Catálogo atualizado" text="Produtos ativos da loja" />
          <Benefit icon="card" title="Pedido sem cobrança" text="Pagamento combinado depois" />
          <Benefit icon="shield" title="Estoque verificado" text="Sem reserva de unidades" />
          <Benefit icon="truck" title="Frete sob consulta" text="Confirmado pela loja" />
        </section>

        {categories.length > 0 && (
          <section className="category-section" id="categories">
            <div className="section-heading">
              <h2>Categorias</h2>
              <button type="button" onClick={() => setSelectedCategoryId(null)}>Ver todas</button>
            </div>
            <div className="category-grid">
              {categories.map((category) => (
                <button
                  type="button"
                  className={`category-card${selectedCategoryId === category.id ? " selected" : ""}`}
                  key={category.id}
                  aria-pressed={selectedCategoryId === category.id}
                  onClick={() => setSelectedCategoryId((current) => current === category.id ? null : category.id)}
                >
                  <span className={`category-illustration ${category.icon ?? "category"}`}><CategoryArt icon={category.icon ?? "category"} /></span>
                  <strong>{category.name}</strong>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="product-section" id="products">
          <div className="section-heading">
            <div>
              <h2>{selectedCategory?.name ?? "Produtos"}</h2>
              <small className="product-count">{filteredProducts.length} {filteredProducts.length === 1 ? "produto" : "produtos"}</small>
            </div>
            {(selectedCategoryId || search) && (
              <button type="button" onClick={() => { setSelectedCategoryId(null); setSearch(""); }}>Limpar filtros</button>
            )}
          </div>
          <div className="product-grid">
            {filteredProducts.map((product) => (
              <article className="product-card" key={product.id}>
                <button
                  type="button"
                  className={`favorite${favorites.includes(product.id) ? " active" : ""}`}
                  aria-label={`${favorites.includes(product.id) ? "Remover dos favoritos" : "Favoritar"} ${product.name}`}
                  aria-pressed={favorites.includes(product.id)}
                  onClick={() => toggleFavorite(product.id)}
                ><Icon name="heart" /></button>
                <div className="product-image">
                  {product.images[0] ? (
                    <img src={product.images[0].public_url} alt={product.images[0].alt_text ?? product.name} loading="lazy" decoding="async" />
                  ) : <CategoryArt icon="category" />}
                </div>
                <div className="product-info">
                  <h3>{product.name}</h3>
                  {product.compare_at_price_cents && (
                    <span className="old-price">{formatMoney(product.compare_at_price_cents)}</span>
                  )}
                  <strong>{formatMoney(product.price_cents)}</strong>
                </div>
                <button
                  type="button"
                  className="quick-add"
                  disabled={!storeContext || product.variants_count > 0 || product.stock_quantity < 1}
                  onClick={() => addToCart(product)}
                >
                  <Icon name="cart" />{!storeContext || product.stock_quantity < 1 ? "Indisponível" : product.variants_count > 0 ? "Variações em breve" : "Comprar"}
                </button>
              </article>
            ))}
          </div>
          {filteredProducts.length === 0 && (
            <div className="empty-products">
              <span className="empty-products-icon"><Icon name="search" /></span>
              <strong>{search.trim() || selectedCategoryId ? "Nenhum produto encontrado" : "Catálogo em preparação"}</strong>
              <p>{search.trim() || selectedCategoryId
                ? "Tente outro termo ou remova os filtros."
                : "Esta loja ainda não publicou produtos. Volte em breve."}</p>
              {(search.trim() || selectedCategoryId) && (
                <button type="button" onClick={() => { setSelectedCategoryId(null); setSearch(""); }}>Limpar filtros</button>
              )}
            </div>
          )}
        </section>

      </div>
      {cartOpen && (
        <aside className="cart-panel" aria-label="Carrinho e finalização do pedido">
          <div className="cart-panel-heading">
            <div><h2>Seu carrinho</h2><small>{cartCount} {cartCount === 1 ? "item" : "itens"}</small></div>
            <button type="button" aria-label="Fechar carrinho" onClick={() => setCartOpen(false)}>×</button>
          </div>
          {Object.values(cart).length === 0 ? (
            <p className="cart-empty">Seu carrinho está vazio.</p>
          ) : (
            <>
              <div className="cart-lines">
                {Object.values(cart).map(({ product, quantity }) => (
                  <div className="cart-line" key={product.id}>
                    <div><strong>{product.name}</strong><small>{formatMoney(product.price_cents)} cada</small></div>
                    <div className="cart-quantity">
                      <button type="button" aria-label={`Remover uma unidade de ${product.name}`} onClick={() => changeCartQuantity(product.id, quantity - 1)}>−</button>
                      <span>{quantity}</span>
                      <button type="button" aria-label={`Adicionar uma unidade de ${product.name}`} onClick={() => changeCartQuantity(product.id, quantity + 1)}>+</button>
                    </div>
                    <strong>{formatMoney(product.price_cents * quantity)}</strong>
                  </div>
                ))}
              </div>
              <div className="cart-total"><span>Subtotal</span><strong>{formatMoney(cartSubtotal)}</strong></div>
              <p className="checkout-disclaimer">Frete e pagamento ainda não estão integrados. O pedido não gera cobrança nem reserva o estoque.</p>
              <form className="checkout-form" onChange={() => setIdempotencyKey("")} onSubmit={submitCheckout}>
                <h3>Seus dados</h3>
                <label>Nome completo<input name="name" autoComplete="name" required minLength={2} maxLength={120} /></label>
                <label>E-mail<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
                <label>Telefone<input name="phone" type="tel" autoComplete="tel" required minLength={8} maxLength={24} /></label>
                <h3>Endereço de entrega</h3>
                <div className="checkout-address-row">
                  <label>CEP<input name="postalCode" autoComplete="postal-code" required pattern="\\d{5}-?\\d{3}" title="Informe um CEP válido" /></label>
                  <label>Estado<input name="state" autoComplete="address-level1" required minLength={2} maxLength={2} /></label>
                </div>
                <label>Rua<input name="street" autoComplete="street-address" required minLength={2} maxLength={160} /></label>
                <div className="checkout-address-row">
                  <label>Número<input name="number" required maxLength={20} /></label>
                  <label>Complemento<input name="complement" maxLength={100} /></label>
                </div>
                <label>Bairro<input name="neighborhood" required minLength={2} maxLength={100} /></label>
                <label>Cidade<input name="city" autoComplete="address-level2" required minLength={2} maxLength={100} /></label>
                {checkoutError && <p className="checkout-error" role="alert">{checkoutError}</p>}
                <button className="checkout-submit" type="submit" disabled={checkoutBusy || !storeContext}>
                  {checkoutBusy ? "Enviando pedido..." : "Enviar pedido"}
                </button>
              </form>
            </>
          )}
        </aside>
      )}
      {orderConfirmation && (
        <div className="order-confirmation" role="status">
          <strong>Pedido recebido!</strong>
          <span>O pagamento não foi iniciado. Guarde o código {orderConfirmation.slice(0, 8)}.</span>
          <button type="button" onClick={() => setOrderConfirmation("")} aria-label="Fechar confirmação">×</button>
        </div>
      )}
    </main>
  );
}

function Benefit({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <div className="benefit">
      <span><Icon name={icon} /></span>
      <div><strong>{title}</strong><small>{text}</small></div>
    </div>
  );
}

function formatMoney(cents: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(cents / 100);
}

function CategoryArt({ icon }: { icon: string }) {
  if (icon === "dress") {
    return <span className="art-symbol art-dress">👗</span>;
  }
  if (icon === "shirt") {
    return <span className="art-symbol">👕</span>;
  }
  if (icon === "shoe") {
    return <span className="art-symbol">👟</span>;
  }
  if (icon === "bag") {
    return <span className="art-symbol">👜</span>;
  }
  if (icon === "beauty") {
    return <span className="art-symbol">💄</span>;
  }
  return <span className="art-symbol">✦</span>;
}

function Icon({ name }: { name: string }) {
  const paths: Record<string, React.ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    chevron: <path d="m6 9 6 6 6-6"/>,
    search: <><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></>,
    user: <><circle cx="12" cy="8" r="3"/><path d="M5 21c.7-4 3-6 7-6s6.3 2 7 6"/></>,
    cart: <><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/><path d="M3 4h2l2.4 10.2A3 3 0 0 0 10.3 17H18a3 3 0 0 0 2.9-2.3L22 8H6"/></>,
    heart: <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/>,
    truck: <><path d="M3 6h11v9H3z"/><path d="M14 10h4l3 3v2h-7z"/><circle cx="7" cy="17" r="2"/><circle cx="18" cy="17" r="2"/></>,
    exchange: <><path d="M7 7h11l-3-3"/><path d="m15 4 3 3-3 3"/><path d="M17 17H6l3 3"/><path d="m9 20-3-3 3-3"/></>,
    card: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/></>,
    shield: <><path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z"/><path d="m9 12 2 2 4-4"/></>,
    tag: <><path d="M20 13 13 20l-9-9V4h7z"/><circle cx="8" cy="9" r="1"/></>,
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name] ?? paths.grid}
    </svg>
  );
}
