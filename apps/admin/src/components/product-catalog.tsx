"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/api";
import type {
  Category,
  Product,
  ProductListResponse,
  ProductVariant,
  Store,
} from "@/lib/types";

const PAGE_SIZE = 20;
const EMPTY_FORM = {
  name: "",
  sku: "",
  description: "",
  price: "",
  compareAtPrice: "",
  categoryId: "",
  stockQuantity: "0",
};

export function ProductCatalog({
  accessToken,
  stores,
  productLimit,
}: {
  accessToken: string;
  stores: Store[];
  productLimit?: number;
}) {
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "");
  const [products, setProducts] = useState<ProductListResponse>({
    items: [],
    total: 0,
    limit: PAGE_SIZE,
    offset: 0,
  });
  const [categories, setCategories] = useState<Category[]>([]);
  const [page, setPage] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [categoryName, setCategoryName] = useState("");
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [variantProduct, setVariantProduct] = useState<Product | null>(null);
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [variantForm, setVariantForm] = useState({
    name: "",
    sku: "",
    price: "",
    stockQuantity: "0",
    attributes: "",
  });
  const [variantSaving, setVariantSaving] = useState(false);
  const requestSequence = useRef(0);

  useEffect(() => {
    if (!stores.length) {
      setStoreId("");
    } else if (!stores.some((store) => store.id === storeId)) {
      setStoreId(stores[0].id);
    }
  }, [stores, storeId]);

  const loadCategories = useCallback(async () => {
    if (!storeId) {
      setCategories([]);
      return;
    }
    try {
      setCategories(await apiRequest<Category[]>(
        `catalog/stores/${storeId}/categories`,
        {},
        accessToken,
      ));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível carregar as categorias.");
    }
  }, [accessToken, storeId]);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  const loadProducts = useCallback(async () => {
    if (!storeId) return;
    const requestId = ++requestSequence.current;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(page * PAGE_SIZE),
      });
      if (search) params.set("search", search);
      const response = await apiRequest<ProductListResponse>(
        `catalog/stores/${storeId}/products?${params.toString()}`,
        {},
        accessToken,
      );
      if (requestId !== requestSequence.current) return;
      if (page > 0 && response.offset >= response.total) {
        setPage(Math.max(0, Math.ceil(response.total / PAGE_SIZE) - 1));
        return;
      }
      setProducts(response);
    } catch (reason) {
      if (requestId === requestSequence.current) {
        setError(reason instanceof Error ? reason.message : "Não foi possível carregar os produtos.");
      }
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [accessToken, page, search, storeId]);

  useEffect(() => {
    void loadProducts();
    return () => { requestSequence.current += 1; };
  }, [loadProducts]);

  function openCreateForm() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
    setImageFiles([]);
    setError("");
    setNotice("");
  }

  function openEditForm(product: Product) {
    setEditing(product);
    setForm({
      name: product.name,
      sku: product.sku ?? "",
      description: product.description ?? "",
      price: (product.price_cents / 100).toFixed(2),
      compareAtPrice: product.compare_at_price_cents === null
        ? ""
        : (product.compare_at_price_cents / 100).toFixed(2),
      categoryId: product.category_id ?? "",
      stockQuantity: String(product.stock_quantity),
    });
    setFormOpen(true);
    setImageFiles([]);
    setError("");
    setNotice("");
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!storeId) return;
    setSaving(true);
    setError("");
    setNotice("");
    const body = {
      name: form.name.trim(),
      sku: form.sku.trim() || null,
      description: form.description.trim() || null,
      categoryId: form.categoryId || null,
      priceCents: Math.round(Number(form.price) * 100),
      compareAtPriceCents: form.compareAtPrice.trim()
        ? Math.round(Number(form.compareAtPrice) * 100)
        : null,
      ...(editing?.variants_count ? {} : { stockQuantity: Number(form.stockQuantity) }),
    };
    let productSaved = false;
    let uploadedImages = 0;
    try {
      if (imageFiles.length + (editing?.images.length ?? 0) > 5) {
        throw new Error("Cada produto pode ter no máximo 5 imagens.");
      }
      let savedProduct: Product;
      if (editing) {
        savedProduct = await apiRequest<Product>(
          `catalog/stores/${storeId}/products/${editing.id}`,
          { method: "PATCH", body: JSON.stringify(body) },
          accessToken,
        );
      } else {
        savedProduct = await apiRequest<Product>(
          `catalog/stores/${storeId}/products`,
          { method: "POST", body: JSON.stringify(body) },
          accessToken,
        );
        setPage(0);
      }
      productSaved = true;
      for (const file of imageFiles) {
        await apiRequest(
          `catalog/stores/${storeId}/products/${savedProduct.id}/images?altText=${encodeURIComponent(file.name)}`,
          { method: "POST", headers: { "content-type": file.type }, body: file },
          accessToken,
        );
        uploadedImages += 1;
      }
      setFormOpen(false);
      setEditing(null);
      setForm(EMPTY_FORM);
      setImageFiles([]);
      setNotice(editing ? "Produto atualizado." : "Produto cadastrado como rascunho.");
      if (page === 0 || editing) await loadProducts();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Ocorreu um erro inesperado.";
      setError(productSaved
        ? `Produto salvo, mas não foi possível concluir o upload das imagens (${uploadedImages}/${imageFiles.length} enviadas): ${message}`
        : message);
      if (productSaved) {
        setFormOpen(false);
        setEditing(null);
        setForm(EMPTY_FORM);
        setImageFiles([]);
        await loadProducts();
      }
    } finally {
      setSaving(false);
    }
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!storeId) return;
    setError("");
    setNotice("");
    try {
      const category = await apiRequest<Category>(
        `catalog/stores/${storeId}/categories`,
        {
          method: "POST",
          body: JSON.stringify({ name: categoryName.trim() }),
        },
        accessToken,
      );
      setCategories((current) => [...current, category].sort((a, b) => a.name.localeCompare(b.name)));
      setCategoryName("");
      setNotice("Categoria criada.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível criar a categoria.");
    }
  }

  async function deleteCategory(category: Category) {
    if (!window.confirm(`Excluir a categoria "${category.name}"?`)) return;
    setError("");
    setNotice("");
    try {
      await apiRequest(
        `catalog/stores/${storeId}/categories/${category.id}`,
        { method: "DELETE" },
        accessToken,
      );
      setCategories((current) => current.filter((item) => item.id !== category.id));
      if (form.categoryId === category.id) setForm((current) => ({ ...current, categoryId: "" }));
      setNotice("Categoria excluída; os produtos continuam cadastrados sem categoria.");
      await loadProducts();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível excluir a categoria.");
    }
  }

  async function openVariants(product: Product) {
    setVariantProduct(product);
    setVariants([]);
    setVariantForm({ name: "", sku: "", price: "", stockQuantity: "0", attributes: "" });
    setError("");
    try {
      setVariants(await apiRequest<ProductVariant[]>(
        `catalog/stores/${storeId}/products/${product.id}/variants`,
        {},
        accessToken,
      ));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível carregar as variações.");
    }
  }

  async function saveVariant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!storeId || !variantProduct) return;
    setVariantSaving(true);
    setError("");
    setNotice("");
    try {
      const attributes = Object.fromEntries(
        variantForm.attributes
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
          .map((item) => {
            const separator = item.indexOf("=");
            return separator < 0
              ? [item, "Sim"]
              : [item.slice(0, separator).trim(), item.slice(separator + 1).trim()];
          }),
      );
      const variant = await apiRequest<ProductVariant>(
        `catalog/stores/${storeId}/products/${variantProduct.id}/variants`,
        {
          method: "POST",
          body: JSON.stringify({
            name: variantForm.name.trim(),
            sku: variantForm.sku.trim() || null,
            priceCents: variantForm.price.trim()
              ? Math.round(Number(variantForm.price) * 100)
              : null,
            stockQuantity: Number(variantForm.stockQuantity),
            attributes,
          }),
        },
        accessToken,
      );
      setVariants((current) => [...current, variant]);
      setVariantProduct((current) => current
        ? { ...current, variants_count: current.variants_count + 1 }
        : current);
      setVariantForm({ name: "", sku: "", price: "", stockQuantity: "0", attributes: "" });
      setNotice("Variação criada.");
      await loadProducts();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível criar a variação.");
    } finally {
      setVariantSaving(false);
    }
  }

  function changeVariantStock(variantId: string, value: string) {
    const stockQuantity = Number(value);
    setVariants((current) => current.map((variant) => variant.id === variantId
      ? { ...variant, stock_quantity: Number.isFinite(stockQuantity) ? stockQuantity : 0 }
      : variant));
  }

  async function saveVariantStock(variant: ProductVariant) {
    if (!storeId || !variantProduct) return;
    setError("");
    setNotice("");
    try {
      const updated = await apiRequest<ProductVariant>(
        `catalog/stores/${storeId}/products/${variantProduct.id}/variants/${variant.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ stockQuantity: variant.stock_quantity }),
        },
        accessToken,
      );
      setVariants((current) => current.map((item) => item.id === updated.id ? updated : item));
      setNotice("Estoque atualizado.");
      await loadProducts();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível atualizar o estoque.");
    }
  }

  async function deleteVariant(variant: ProductVariant) {
    if (!storeId || !variantProduct || !window.confirm(`Excluir a variação "${variant.name}"?`)) return;
    setError("");
    setNotice("");
    try {
      await apiRequest(
        `catalog/stores/${storeId}/products/${variantProduct.id}/variants/${variant.id}`,
        { method: "DELETE" },
        accessToken,
      );
      setVariants((current) => current.filter((item) => item.id !== variant.id));
      setVariantProduct((current) => current
        ? { ...current, variants_count: Math.max(0, current.variants_count - 1) }
        : current);
      setNotice("Variação excluída.");
      await loadProducts();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível excluir a variação.");
    }
  }

  async function deleteImage(product: Product, imageId: string) {
    if (!window.confirm("Excluir esta imagem do produto?")) return;
    setError("");
    setNotice("");
    try {
      await apiRequest(
        `catalog/stores/${storeId}/products/${product.id}/images/${imageId}`,
        { method: "DELETE" },
        accessToken,
      );
      setNotice("Imagem excluída.");
      await loadProducts();
      if (editing?.id === product.id) {
        setEditing((current) => current
          ? { ...current, images: current.images.filter((image) => image.id !== imageId) }
          : current);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível excluir a imagem.");
    }
  }

  async function updateStatus(product: Product, status: "draft" | "active") {
    setError("");
    setNotice("");
    try {
      await apiRequest(
        `catalog/stores/${storeId}/products/${product.id}`,
        { method: "PATCH", body: JSON.stringify({ status }) },
        accessToken,
      );
      setNotice(status === "active" ? "Produto publicado na loja." : "Produto voltou para rascunho.");
      await loadProducts();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível alterar o status.");
    }
  }

  async function archiveProduct(product: Product) {
    if (!window.confirm(`Arquivar "${product.name}"? Ele deixará de aparecer no catálogo ativo.`)) return;
    setError("");
    setNotice("");
    try {
      await apiRequest(
        `catalog/stores/${storeId}/products/${product.id}/archive`,
        { method: "PATCH" },
        accessToken,
      );
      setNotice("Produto arquivado.");
      await loadProducts();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível arquivar o produto.");
    }
  }

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setSearch(searchInput.trim());
  }

  const pageCount = Math.max(1, Math.ceil(products.total / PAGE_SIZE));

  return (
    <section className="panel product-catalog-panel" id="products">
      <div className="panel-heading product-heading">
        <div><h2>Catálogo de produtos</h2><p>Cadastre e organize os produtos da sua loja.</p></div>
        <div className="product-heading-actions">
          {stores.length > 0 && (
            <label className="store-picker">
              <span>Loja</span>
              <select value={storeId} onChange={(event) => { setStoreId(event.target.value); setPage(0); }}>
                {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
              </select>
            </label>
          )}
          <button className="button button-primary" type="button" onClick={openCreateForm} disabled={!storeId}>
            <span>＋</span> Novo produto
          </button>
        </div>
      </div>
      {productLimit !== undefined && (
        <p className="catalog-limit">
          {productLimit === -1
            ? "Sua assinatura permite produtos ilimitados."
            : `Limite da conta: ${productLimit} produtos somados entre as lojas.`}
        </p>
      )}
      {error && <div className="alert alert-error catalog-alert" role="alert">{error}</div>}
      {notice && <div className="alert alert-success catalog-alert" role="status">{notice}</div>}

      {storeId && (
        <div className="category-toolbar">
          <form onSubmit={saveCategory}>
            <label htmlFor="new-category">Categorias</label>
            <input id="new-category" value={categoryName} onChange={(event) => setCategoryName(event.target.value)} minLength={2} maxLength={100} placeholder="Nova categoria" required />
            <button type="submit" className="button button-light">Adicionar</button>
          </form>
          <div className="category-chips">
            {categories.map((category) => (
              <span className="category-chip" key={category.id}>
                {category.name}
                <button type="button" onClick={() => void deleteCategory(category)} aria-label={`Excluir categoria ${category.name}`}>×</button>
              </span>
            ))}
          </div>
        </div>
      )}

      {formOpen && (
        <form className="product-form" onSubmit={saveProduct}>
          <div className="product-form-title">
            <div><strong>{editing ? "Editar produto" : "Novo produto"}</strong><small>O produto será salvo como rascunho.</small></div>
            <button type="button" className="form-close" onClick={() => setFormOpen(false)} aria-label="Fechar formulário">×</button>
          </div>
          <div className="product-form-grid">
            <label className="field-wide">Nome do produto
              <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} minLength={2} maxLength={160} required />
            </label>
            <label>SKU <span>(opcional)</span>
              <input value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} maxLength={64} />
            </label>
            <label>Preço (R$)
              <input type="number" inputMode="decimal" min="0" max="20000000" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} required />
            </label>
            <label>Preço comparativo (R$) <span>(opcional)</span>
              <input type="number" inputMode="decimal" min="0" max="20000000" step="0.01" value={form.compareAtPrice} onChange={(event) => setForm({ ...form, compareAtPrice: event.target.value })} />
            </label>
            <label>Categoria
              <select value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })}>
                <option value="">Sem categoria</option>
                {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>
            {editing?.variants_count ? (
              <label>Estoque total
                <input value={`${form.stockQuantity} unidades`} readOnly aria-describedby="variant-stock-help" />
                <span id="variant-stock-help">Gerencie o estoque pelas variações do produto.</span>
              </label>
            ) : (
              <label>Estoque
                <input type="number" min="0" max="2000000000" step="1" value={form.stockQuantity} onChange={(event) => setForm({ ...form, stockQuantity: event.target.value })} required />
              </label>
            )}
            <label className="field-wide">Descrição <span>(opcional)</span>
              <textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} maxLength={5000} rows={3} />
            </label>
            <label className="field-wide">Imagens do produto <span>(PNG, JPEG ou WebP; até 5 MB por imagem e 5 imagens por produto)</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={(event) => setImageFiles(Array.from(event.target.files ?? []))} />
            </label>
          </div>
          {editing?.images.length ? (
            <div className="product-image-list">
              {editing.images.map((image) => (
                <div key={image.id}>
                  <img src={image.public_url} alt={image.alt_text ?? editing.name} />
                  <button type="button" onClick={() => void deleteImage(editing, image.id)} aria-label="Excluir imagem">×</button>
                </div>
              ))}
            </div>
          ) : null}
          {imageFiles.length > 0 && <p className="image-selection">{imageFiles.length} imagem(ns) selecionada(s)</p>}
          <div className="product-form-actions">
            <button type="button" className="button button-light" onClick={() => setFormOpen(false)}>Cancelar</button>
            <button type="submit" className="button button-primary" disabled={saving}>{saving ? "Salvando..." : editing ? "Salvar alterações" : "Cadastrar produto"}</button>
          </div>
        </form>
      )}

      {variantProduct && (
        <section className="variant-manager" aria-label={`Variações de ${variantProduct.name}`}>
          <div className="variant-manager-heading">
            <div><strong>Variações e estoque</strong><small>{variantProduct.name}</small></div>
            <button type="button" className="form-close" onClick={() => setVariantProduct(null)} aria-label="Fechar variações">×</button>
          </div>
          {!variantProduct.variants_count && variantProduct.stock_quantity > 0 && (
            <p className="variant-stock-warning">Defina o estoque do produto como zero antes de adicionar variações.</p>
          )}
          {variants.map((variant) => (
            <div className="variant-row" key={variant.id}>
              <span><strong>{variant.name}</strong><small>{variant.sku || "Sem SKU"}{Object.keys(variant.attributes).length ? ` · ${Object.entries(variant.attributes).map(([key, value]) => `${key}: ${value}`).join(", ")}` : ""}</small></span>
              <label>Estoque
                <input type="number" min="0" max="2000000000" value={variant.stock_quantity} onChange={(event) => changeVariantStock(variant.id, event.target.value)} />
              </label>
              <button type="button" className="button button-light" onClick={() => void saveVariantStock(variant)}>Salvar</button>
              <button type="button" className="archive-action" onClick={() => void deleteVariant(variant)}>Excluir</button>
            </div>
          ))}
          <form className="variant-form" onSubmit={saveVariant}>
            <label>Nome da variação
              <input value={variantForm.name} onChange={(event) => setVariantForm({ ...variantForm, name: event.target.value })} maxLength={100} placeholder="Ex.: P, Azul ou P / Azul" required />
            </label>
            <label>SKU <span>(opcional)</span>
              <input value={variantForm.sku} onChange={(event) => setVariantForm({ ...variantForm, sku: event.target.value })} maxLength={64} />
            </label>
            <label>Preço específico (R$) <span>(opcional)</span>
              <input type="number" min="0" max="20000000" step="0.01" value={variantForm.price} onChange={(event) => setVariantForm({ ...variantForm, price: event.target.value })} />
            </label>
            <label>Estoque inicial
              <input type="number" min="0" max="2000000000" step="1" value={variantForm.stockQuantity} onChange={(event) => setVariantForm({ ...variantForm, stockQuantity: event.target.value })} required />
            </label>
            <label className="variant-attributes">Atributos <span>(separados por vírgula; ex.: Cor=Azul, Tamanho=M)</span>
              <input value={variantForm.attributes} onChange={(event) => setVariantForm({ ...variantForm, attributes: event.target.value })} maxLength={500} />
            </label>
            <button type="submit" className="button button-primary" disabled={variantSaving || (!variantProduct.variants_count && variantProduct.stock_quantity > 0)}>
              {variantSaving ? "Salvando..." : "Adicionar variação"}
            </button>
          </form>
        </section>
      )}

      {!stores.length ? (
        <div className="catalog-empty"><span>▤</span><strong>Crie uma loja para começar</strong><p>O catálogo de produtos fica vinculado a uma loja.</p></div>
      ) : (
        <>
          <form className="product-search" onSubmit={applySearch}>
            <label className="sr-only" htmlFor="product-search">Buscar produtos</label>
            <span aria-hidden="true">⌕</span>
            <input id="product-search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Buscar por nome ou SKU" maxLength={100} />
            <button className="button button-light" type="submit">Buscar</button>
          </form>
          <div className="product-table-wrap">
            <div className="product-table product-table-header">
              <span>Produto</span><span>Categoria</span><span>SKU</span><span>Estoque</span><span>Preço</span><span>Status</span><span>Ações</span>
            </div>
            {loading ? <div className="catalog-empty compact"><span className="loader" />Carregando produtos...</div> : products.items.map((product) => (
              <article className="product-table product-row" key={product.id}>
                <div className="product-name-cell">
                  {product.images[0]
                    ? <img className="product-thumb product-thumb-image" src={product.images[0].public_url} alt={product.images[0].alt_text ?? product.name} loading="lazy" />
                    : <span className="product-thumb">{product.name.slice(0, 1).toUpperCase()}</span>}
                  <span><strong>{product.name}</strong><small>{product.slug}</small></span>
                </div>
                <span className="product-sku">{categories.find((category) => category.id === product.category_id)?.name ?? "—"}</span>
                <span className="product-sku">{product.sku || "—"}</span>
                <span className="product-sku">{product.stock_quantity}{product.variants_count ? ` (${product.variants_count} var.)` : ""}</span>
                <strong className="product-price">{formatProductPrice(product.price_cents)}</strong>
                <span className={`product-state ${product.status}`}>{product.status === "active" ? "Ativo" : "Rascunho"}</span>
                <div className="product-actions">
                  <button type="button" onClick={() => openEditForm(product)}>Editar</button>
                  <button type="button" onClick={() => void openVariants(product)}>Estoque/variações</button>
                  <button type="button" onClick={() => void updateStatus(product, product.status === "active" ? "draft" : "active")}>
                    {product.status === "active" ? "Desativar" : "Ativar"}
                  </button>
                  <button type="button" className="archive-action" onClick={() => void archiveProduct(product)}>Arquivar</button>
                </div>
              </article>
            ))}
            {!loading && products.items.length === 0 && (
              <div className="catalog-empty compact">
                <span>▤</span>
                <strong>{search ? "Nenhum produto encontrado" : "Seu catálogo está vazio"}</strong>
                <p>{search ? "Tente buscar por outro nome ou SKU." : "Cadastre o primeiro produto para esta loja."}</p>
              </div>
            )}
          </div>
          <div className="product-pagination">
            <span>{products.total} {products.total === 1 ? "produto" : "produtos"} nesta loja</span>
            <div>
              <button type="button" className="button button-light" onClick={() => setPage(Math.max(0, page - 1))} disabled={page === 0 || loading}>Anterior</button>
              <span>Página {page + 1} de {pageCount}</span>
              <button type="button" className="button button-light" onClick={() => setPage(Math.min(pageCount - 1, page + 1))} disabled={page >= pageCount - 1 || loading}>Próxima</button>
            </div>
          </div>
        </>
      )}
      <p className="catalog-footnote">Imagens são armazenadas no RustFS e publicadas para exibição no catálogo.</p>
    </section>
  );
}

function formatProductPrice(priceCents: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: priceCents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(priceCents / 100);
}
