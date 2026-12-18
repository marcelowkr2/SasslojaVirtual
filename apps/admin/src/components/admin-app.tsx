"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, apiRequest } from "@/lib/api";
import { ProductCatalog } from "@/components/product-catalog";
import { StoreOrdersPanel } from "@/components/store-orders-panel";
import { PlatformTenantsPanel } from "@/components/platform-tenants-panel";
import { SuperadminBootstrap } from "@/components/superadmin-bootstrap";
import type {
  AdminSession,
  Invoice,
  LoginResponse,
  Plan,
  Store,
  StoreDomain,
  Subscription,
} from "@/lib/types";

const SESSION_KEY = "loja-admin-session";
const STORE_BASE_DOMAIN = (process.env.NEXT_PUBLIC_STORE_BASE_DOMAIN ?? "localhost").replace(/^\.+|\.+$/g, "");
type AuthMode = "login" | "register";
type BillingCycle = "monthly" | "annual";

export function AdminApp() {
  const [session, setSession] = useState<AdminSession | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [notice, setNotice] = useState("");
  const [dashboardError, setDashboardError] = useState("");
  const [stores, setStores] = useState<Store[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [storeName, setStoreName] = useState("");
  const [creatingStore, setCreatingStore] = useState(false);
  const [selectedStoreId, setSelectedStoreId] = useState("");
  const [brandingHeadline, setBrandingHeadline] = useState("");
  const [brandingSubtitle, setBrandingSubtitle] = useState("");
  const [brandingSaving, setBrandingSaving] = useState(false);
  const [storeDomains, setStoreDomains] = useState<StoreDomain[]>([]);
  const [domainInput, setDomainInput] = useState("");
  const [domainSaving, setDomainSaving] = useState(false);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("monthly");

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_KEY);
      if (saved) {
        const restored: unknown = JSON.parse(saved);
        if (isAdminSession(restored)) setSession(restored);
        else sessionStorage.removeItem(SESSION_KEY);
      }
    } catch {
      sessionStorage.removeItem(SESSION_KEY);
    } finally {
      setRestoring(false);
    }
  }, []);

  const loadDashboard = useCallback(async (activeSession: AdminSession) => {
    setDashboardError("");
    try {
      const [storeRows, planRows, currentSubscription] = await Promise.all([
        apiRequest<Store[]>(
          `tenant/tenants/${activeSession.membership.tenantId}/stores`,
          {},
          activeSession.accessToken,
        ),
        apiRequest<Plan[]>("subscription/plans"),
        apiRequest<Subscription>(
          "subscription/subscriptions/current",
          {},
          activeSession.accessToken,
        ).catch((error: unknown) => {
          if (error instanceof ApiError && error.status === 404) return null;
          throw error;
        }),
      ]);
      setStores(storeRows);
      setPlans(planRows);
      setSubscription(currentSubscription);
      if (currentSubscription) {
        const invoiceRows = await apiRequest<Invoice[]>(
          "subscription/subscriptions/current/invoices",
          {},
          activeSession.accessToken,
        );
        setInvoices(invoiceRows);
      } else {
        setInvoices([]);
      }
    } catch (error) {
      setDashboardError(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    if (session) void loadDashboard(session);
  }, [session, loadDashboard]);

  const storeLimit = subscription?.limits.stores;
  const storeLimitReached = storeLimit !== undefined && storeLimit !== -1 && stores.length >= storeLimit;
  const selectedStore = stores.find((store) => store.id === selectedStoreId) ?? stores[0] ?? null;

  useEffect(() => {
    if (!stores.length) {
      setSelectedStoreId("");
      setBrandingHeadline("");
      setBrandingSubtitle("");
      setStoreDomains([]);
      return;
    }
    const nextStore = stores.find((store) => store.id === selectedStoreId) ?? stores[0];
    if (nextStore.id !== selectedStoreId) setSelectedStoreId(nextStore.id);
    setBrandingHeadline(nextStore.settings?.headline ?? "");
    setBrandingSubtitle(nextStore.settings?.subtitle ?? "");
  }, [stores, selectedStoreId]);

  useEffect(() => {
    if (!session || !selectedStoreId) {
      setStoreDomains([]);
      return;
    }
    apiRequest<StoreDomain[]>(
      `tenant/tenants/${session.membership.tenantId}/stores/${selectedStoreId}/domains`,
      {},
      session.accessToken,
    ).then(setStoreDomains).catch(() => setStoreDomains([]));
  }, [session, selectedStoreId]);
  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.slug === subscription?.plan_slug),
    [plans, subscription],
  );

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setAuthError("");
    setNotice("");
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");

    try {
      if (authMode === "register") {
        const name = String(data.get("name") ?? "").trim();
        const companyName = String(data.get("companyName") ?? "").trim();
        await apiRequest("identity/auth/register", {
          method: "POST",
          body: JSON.stringify({ email, password, name, companyName }),
        });
      }

      const result = await apiRequest<LoginResponse>("identity/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      if (!result.accessToken || !result.memberships?.length) {
        throw new Error("Conta sem empresa vinculada. Entre em contato com o suporte.");
      }
      const membership = result.memberships[0];
      const activeSession: AdminSession = {
        accessToken: result.accessToken,
        user: result.user,
        membership,
        platformRoles: result.platformRoles ?? [],
        expiresAt: result.expiresAt,
      };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(activeSession));
      setSession(activeSession);
    } catch (error) {
      setAuthError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function addStoreDomain(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !selectedStore) return;
    setDomainSaving(true);
    setNotice("");
    setDashboardError("");
    try {
      const domain = await apiRequest<StoreDomain>(
        `tenant/tenants/${session.membership.tenantId}/stores/${selectedStore.id}/domains`,
        { method: "POST", body: JSON.stringify({ domain: domainInput.trim() }) },
        session.accessToken,
      );
      setStoreDomains((current) => [domain, ...current]);
      setDomainInput("");
      setNotice("Domínio vinculado à loja.");
    } catch (error) {
      setDashboardError(errorMessage(error));
    } finally {
      setDomainSaving(false);
    }
  }

  async function saveStoreBranding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !selectedStore) return;
    setBrandingSaving(true);
    setNotice("");
    setDashboardError("");
    try {
      await apiRequest(
        `tenant/tenants/${session.membership.tenantId}/stores/${selectedStore.id}/branding`,
        {
          method: "PATCH",
          body: JSON.stringify({
            headline: brandingHeadline.trim() || null,
            subtitle: brandingSubtitle.trim() || null,
          }),
        },
        session.accessToken,
      );
      setNotice("Identidade da loja atualizada.");
      await loadDashboard(session);
    } catch (error) {
      setDashboardError(errorMessage(error));
    } finally {
      setBrandingSaving(false);
    }
  }

  async function updateStoreStatus(status: "draft" | "active") {
    if (!session || !selectedStore) return;
    setBrandingSaving(true);
    setNotice("");
    setDashboardError("");
    try {
      await apiRequest(
        `tenant/tenants/${session.membership.tenantId}/stores/${selectedStore.id}/status`,
        { method: "PATCH", body: JSON.stringify({ status }) },
        session.accessToken,
      );
      setNotice(status === "active" ? "Loja ativada." : "Loja voltou para rascunho.");
      await loadDashboard(session);
    } catch (error) {
      setDashboardError(errorMessage(error));
    } finally {
      setBrandingSaving(false);
    }
  }

  async function uploadStoreBranding(kind: "logo" | "banner", file: File | undefined) {
    if (!session || !selectedStore || !file) return;
    setBrandingSaving(true);
    setNotice("");
    setDashboardError("");
    try {
      await apiRequest(
        `tenant/tenants/${session.membership.tenantId}/stores/${selectedStore.id}/branding/${kind}`,
        {
          method: "POST",
          headers: { "content-type": file.type },
          body: file,
        },
        session.accessToken,
      );
      setNotice(kind === "logo" ? "Logo da loja atualizada." : "Banner principal atualizado.");
      await loadDashboard(session);
    } catch (error) {
      setDashboardError(errorMessage(error));
    } finally {
      setBrandingSaving(false);
    }
  }

  async function createStore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    setCreatingStore(true);
    setNotice("");
    setDashboardError("");
    try {
      const createdStore = await apiRequest<Store>(
        `tenant/tenants/${session.membership.tenantId}/stores`,
        { method: "POST", body: JSON.stringify({ name: storeName.trim() }) },
        session.accessToken,
      );
      await apiRequest(
        `tenant/tenants/${session.membership.tenantId}/stores/${createdStore.id}/domains`,
        { method: "POST", body: JSON.stringify({ domain: `${createdStore.slug}.${STORE_BASE_DOMAIN}` }) },
        session.accessToken,
      );
      setStoreName("");
      setNotice("Loja criada. Você já pode continuar a configuração.");
      await loadDashboard(session);
    } catch (error) {
      setDashboardError(errorMessage(error));
    } finally {
      setCreatingStore(false);
    }
  }

  async function startPlan(plan: Plan) {
    if (!session) return;
    setBusy(true);
    setNotice("");
    setDashboardError("");
    try {
      const response = plan.slug === "trial"
        ? await apiRequest<{ message?: string }>(
          "subscription/subscriptions/trial",
          { method: "POST" },
          session.accessToken,
        )
        : await apiRequest<{ message?: string }>(
          "subscription/subscriptions",
          {
            method: "POST",
            body: JSON.stringify({ planSlug: plan.slug, billingCycle }),
          },
          session.accessToken,
        );
      setNotice(response.message ?? "Assinatura atualizada.");
      await loadDashboard(session);
    } catch (error) {
      setDashboardError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function signOut() {
    sessionStorage.removeItem(SESSION_KEY);
    setSession(null);
    setStores([]);
    setPlans([]);
    setSubscription(null);
    setInvoices([]);
    setNotice("");
    setDashboardError("");
  }

  if (restoring) return <main className="loading-screen"><span className="loader" />Carregando painel...</main>;
  if (!session) {
    return (
      <AuthScreen
        mode={authMode}
        busy={busy}
        error={authError}
        onModeChange={(mode) => {
          setAuthMode(mode);
          setAuthError("");
        }}
        onSubmit={handleAuth}
      />
    );
  }

  return (
    <main className="dashboard-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Lojavirtual início">
          <span className="brand-mark">L</span>
          <span>loja<span className="brand-light">virtual</span></span>
        </a>
        <div className="workspace-label">ESPAÇO DE TRABALHO</div>
        <div className="workspace-card">
          <span className="workspace-avatar">{session.membership.tenantName.slice(0, 1).toUpperCase()}</span>
          <span className="workspace-copy">
            <strong>{session.membership.tenantName}</strong>
            <small>{session.platformRoles?.includes("superadmin") ? "Superadministrador global" : session.membership.roles[0] ?? "membro"}</small>
          </span>
          <span className="chevron">⌄</span>
        </div>
        <nav className="side-nav" aria-label="Navegação principal">
          <a className="nav-item active" href="#overview"><span>◫</span> Visão geral</a>
          <a className="nav-item" href="#stores"><span>▣</span> Minhas lojas</a>
          <a className="nav-item" href="#subscription"><span>◇</span> Assinatura</a>
          <a className="nav-item" href="#products"><span>▤</span> Produtos</a>
          {session.platformRoles?.includes("superadmin") && (
            <a className="nav-item" href="#platform-tenants"><span>◉</span> Empresas clientes</a>
          )}
          <a className="nav-item" href="#orders"><span>▧</span> Pedidos</a>
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <span className="help-icon">?</span>
            <div><strong>Precisa de ajuda?</strong><small>Estamos aqui para você.</small></div>
          </div>
          <button className="profile-button" onClick={signOut}>
            <span className="profile-avatar">{session.user.name.slice(0, 1).toUpperCase()}</span>
            <span className="profile-copy"><strong>{session.user.name}</strong><small>{session.user.email}</small></span>
            <span className="profile-menu">↗</span>
          </button>
        </div>
      </aside>

      <section className="main-content">
        <header className="topbar">
          <div className="breadcrumbs">Painel <span>/</span> Visão geral</div>
          <div className="topbar-actions"><span className="status-dot" /> Ambiente de teste <span className="topbar-divider" /><button className="icon-button" title="Notificações">♧</button></div>
        </header>
        <div className="page-content" id="overview">
          <div className="welcome-row">
            <div>
              <p className="eyebrow">SEU NEGÓCIO, EM UM SÓ LUGAR</p>
              <h1>Olá, {session.user.name.split(" ")[0]} <span className="wave">✦</span></h1>
              <p className="welcome-subtitle">Acompanhe e gerencie suas lojas por aqui.</p>
            </div>
            <button className="button button-dark" onClick={() => document.getElementById("store-name")?.focus()}>
              <span>＋</span> Criar nova loja
            </button>
          </div>

          {dashboardError && <div className="alert alert-error" role="alert">{dashboardError}</div>}
          {notice && <div className="alert alert-success" role="status">{notice}</div>}

          {!session.platformRoles?.includes("superadmin") && (
            <SuperadminBootstrap
              accessToken={session.accessToken}
              onComplete={() => setNotice("Acesso global ativado. Entre novamente para atualizar o painel.")}
            />
          )}

          <div className="stats-grid">
            <article className="stat-card">
              <div className="stat-top"><span>Lojas cadastradas</span><span className="stat-icon mint">▣</span></div>
              <strong className="stat-value">{stores.length}<small>{storeLimit === -1 ? " / ilimitadas" : storeLimit ? ` / ${storeLimit}` : ""}</small></strong>
              <span className="stat-foot">no seu espaço de trabalho</span>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Plano atual</span><span className="stat-icon lilac">◇</span></div>
              <strong className="stat-value stat-plan">{subscription?.plan_name ?? "Sem plano"}</strong>
              <span className="stat-foot">{subscription ? statusLabel(subscription.status) : "Escolha um plano para começar"}</span>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Produtos disponíveis</span><span className="stat-icon peach">▤</span></div>
              <strong className="stat-value">{subscription?.limits.products ?? "—"}</strong>
              <span className="stat-foot">limite do seu plano</span>
            </article>
          </div>

          {session.platformRoles?.includes("superadmin") && (
            <PlatformTenantsPanel accessToken={session.accessToken} />
          )}

          <StoreOrdersPanel accessToken={session.accessToken} storeId={selectedStore?.id} />

          <div className="content-grid">
            <section className="panel stores-panel" id="stores">
              <div className="panel-heading">
                <div><h2>Minhas lojas</h2><p>Gerencie seus espaços de venda.</p></div>
                <span className="count-pill">{stores.length} {stores.length === 1 ? "loja" : "lojas"}</span>
              </div>
              <form className="store-create" onSubmit={createStore}>
                <label className="sr-only" htmlFor="store-name">Nome da nova loja</label>
                <input
                  id="store-name"
                  name="storeName"
                  value={storeName}
                  onChange={(event) => setStoreName(event.target.value)}
                  minLength={2}
                  maxLength={160}
                  placeholder="Nome da nova loja"
                  required
                />
                <button className="button button-primary" type="submit" disabled={creatingStore || storeLimitReached}>
                  {creatingStore ? "Criando..." : "Adicionar loja"}
                </button>
              </form>
              {storeLimitReached && <p className="limit-note">Você atingiu o limite de lojas do seu plano.</p>}
              <div className="store-list">
                {stores.map((store) => (
                  <article className="store-row" key={store.id}>
                    {store.settings?.logoUrl
                      ? <img className="store-logo store-logo-image" src={store.settings.logoUrl} alt={`Logo de ${store.name}`} />
                      : <span className="store-logo">{store.name.slice(0, 1).toUpperCase()}</span>}
                    <div className="store-details"><strong>{store.name}</strong><span>loja/{store.slug}</span></div>
                    <span className={`store-status ${store.status === "active" ? "online" : "draft"}`}>
                      <i /> {store.status === "active" ? "Ativa" : "Rascunho"}
                    </span>
                    <button
                      className="row-action"
                      type="button"
                      onClick={() => setSelectedStoreId(store.id)}
                      aria-label={`Personalizar a loja ${store.name}`}
                    >Personalizar</button>
                  </article>
                ))}
                {stores.length === 0 && <div className="empty-stores"><span>▣</span><strong>Sua primeira loja começa aqui</strong><p>Crie uma loja para dar início à configuração do seu negócio.</p></div>}
              </div>
              {selectedStore && (
                <form className="store-branding" onSubmit={saveStoreBranding}>
                  <div className="store-branding-heading">
                    <div><strong>Identidade da loja</strong><small>{selectedStore.name}</small></div>
                  </div>
                  <div className="branding-previews">
                    <label>
                      <span>Logo</span>
                      {selectedStore.settings?.logoUrl
                        ? <img src={selectedStore.settings.logoUrl} alt={`Logo de ${selectedStore.name}`} />
                        : <span className="branding-placeholder">Adicionar logo</span>}
                      <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void uploadStoreBranding("logo", event.target.files?.[0])} />
                    </label>
                    <label>
                      <span>Banner principal</span>
                      {selectedStore.settings?.bannerUrl
                        ? <img src={selectedStore.settings.bannerUrl} alt={`Banner de ${selectedStore.name}`} />
                        : <span className="branding-placeholder banner-placeholder">Adicionar banner</span>}
                      <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void uploadStoreBranding("banner", event.target.files?.[0])} />
                    </label>
                  </div>
                  <div className="branding-fields">
                    <label>Título principal
                      <input value={brandingHeadline} onChange={(event) => setBrandingHeadline(event.target.value)} maxLength={160} placeholder="Estilo que te acompanha" />
                    </label>
                    <label>Descrição
                      <textarea value={brandingSubtitle} onChange={(event) => setBrandingSubtitle(event.target.value)} maxLength={300} rows={3} placeholder="Moda e estilo para todos os momentos." />
                    </label>
                  </div>
                  <form className="store-domain-form" onSubmit={addStoreDomain}>
                    <div>
                      <strong>Domínio da loja</strong>
                      <small>Use um subdomínio da plataforma ou um domínio próprio já configurado no DNS.</small>
                    </div>
                    <div className="store-domain-input">
                      <input
                        value={domainInput}
                        onChange={(event) => setDomainInput(event.target.value)}
                        minLength={3}
                        maxLength={253}
                        placeholder="minhaloja.com.br"
                        required
                      />
                      <button className="button button-light" type="submit" disabled={domainSaving}>
                        {domainSaving ? "Vinculando..." : "Adicionar domínio"}
                      </button>
                    </div>
                    {storeDomains.length > 0 && (
                      <div className="store-domain-list">
                        {storeDomains.map((domain) => (
                          <span key={domain.id}>
                            <b>{domain.domain}</b>
                            <small>{domain.type === "custom" ? "Domínio próprio" : "Subdomínio"} · {domain.status === "active" ? "Ativo" : "Pendente"}</small>
                          </span>
                        ))}
                      </div>
                    )}
                  </form>
                  <div className="store-branding-actions">
                    <button
                      className="button button-light"
                      type="button"
                      onClick={() => void updateStoreStatus(selectedStore.status === "active" ? "draft" : "active")}
                      disabled={brandingSaving}
                    >
                      {brandingSaving ? "Atualizando..." : selectedStore.status === "active" ? "Desativar loja" : "Ativar loja"}
                    </button>
                    <a
                      className="button button-light"
                      href={
                        (() => {
                          const storeDomain = storeDomains.find((domain) => domain.type === "subdomain");
                          if (storeDomain) {
                            return storeDomain.domain.endsWith(".localhost")
                              ? `http://${storeDomain.domain}:8085`
                              : `https://${storeDomain.domain}`;
                          }
                          return STORE_BASE_DOMAIN === "localhost"
                            ? `http://localhost:3005/?tenantId=${session.membership.tenantId}&storeId=${selectedStore.id}`
                            : `https://${selectedStore.slug}.${STORE_BASE_DOMAIN}`;
                        })()
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      Abrir loja
                    </a>
                    <button className="button button-primary" type="submit" disabled={brandingSaving}>
                      {brandingSaving ? "Salvando..." : "Salvar identidade"}
                    </button>
                  </div>
                </form>
              )}
            </section>

            <section className="panel subscription-panel" id="subscription">
              <div className="panel-heading">
                <div><h2>Assinatura</h2><p>Seu plano e histórico de cobrança.</p></div>
                <span className={`subscription-badge ${subscription ? "badge-active" : "badge-empty"}`}>
                  {subscription ? statusLabel(subscription.status) : "Não configurada"}
                </span>
              </div>
              {subscription ? (
                <>
                  <div className="current-plan">
                    <span className="plan-symbol">◇</span>
                    <div><small>PLANO ATUAL</small><strong>{subscription.plan_name}</strong></div>
                    {selectedPlan && <span className="plan-price">{formatMoney(billingCycle === "monthly" ? selectedPlan.monthly_price_cents : selectedPlan.annual_price_cents)}<small>/{billingCycle === "monthly" ? "mês" : "ano"}</small></span>}
                  </div>
                  <div className="period-row"><span>Período atual</span><strong>{formatDate(subscription.current_period_start)} – {formatDate(subscription.current_period_end)}</strong></div>
                  {subscription.trial_ends_at && <div className="trial-note">Seu período de teste termina em {formatDate(subscription.trial_ends_at)}.</div>}
                  {subscription.cancel_at_period_end && <div className="trial-note">O cancelamento está programado para o fim do período.</div>}
                  <h3 className="invoice-title">Faturas recentes</h3>
                  {invoices.length ? invoices.slice(0, 3).map((invoice) => (
                    <div className="invoice-row" key={invoice.id}>
                      <span>{formatDate(invoice.created_at)}</span><strong>{formatMoney(invoice.amount_cents)}</strong><span className={`invoice-status ${invoice.status}`}>{invoiceLabel(invoice.status)}</span>
                    </div>
                  )) : <p className="no-invoices">Nenhuma fatura registrada.</p>}
                </>
              ) : (
                <>
                  <div className="subscription-empty"><span className="empty-icon">◇</span><strong>Escolha como começar</strong><p>Ative seu período de teste ou selecione um plano para continuar.</p></div>
                  <BillingCyclePicker value={billingCycle} onChange={setBillingCycle} />
                  <div className="plan-list">
                    {plans.map((plan) => (
                      <article className={`plan-option ${plan.slug === "trial" ? "trial-option" : ""}`} key={plan.slug}>
                        <div className="plan-option-copy"><strong>{plan.name}</strong><small>{plan.description}</small></div>
                        <span className="plan-option-price">{plan.slug === "trial" ? `${plan.trial_days} dias grátis` : formatMoney(billingCycle === "monthly" ? plan.monthly_price_cents : plan.annual_price_cents)}{plan.slug !== "trial" && <small>/{billingCycle === "monthly" ? "mês" : "ano"}</small>}</span>
                        <button className="choose-plan" onClick={() => void startPlan(plan)} disabled={busy}>{busy ? "..." : "Escolher"}</button>
                      </article>
                    ))}
                    {plans.length === 0 && <p className="no-invoices">Não foi possível carregar os planos.</p>}
                  </div>
                  <p className="billing-disclaimer">Planos pagos serão registrados como pendentes. A cobrança online ainda não está ativada.</p>
                </>
              )}
            </section>
          </div>
          <ProductCatalog
            accessToken={session.accessToken}
            stores={stores}
            productLimit={subscription?.limits.products}
          />
          <footer className="page-footer"><span>© {new Date().getFullYear()} Lojavirtual</span><span>Feito para ajudar seu negócio a crescer <b>♥</b></span></footer>
        </div>
      </section>
    </main>
  );
}

function AuthScreen({
  mode,
  busy,
  error,
  onModeChange,
  onSubmit,
}: {
  mode: AuthMode;
  busy: boolean;
  error: string;
  onModeChange: (mode: AuthMode) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <main className="auth-shell">
      <section className="auth-brand-panel">
        <a className="brand auth-brand" href="#"><span className="brand-mark">L</span><span>loja<span className="brand-light">virtual</span></span></a>
        <div className="auth-promo">
          <span className="promo-kicker">SUA PRÓXIMA GRANDE IDEIA</span>
          <h1>Um mundo de possibilidades para a sua loja.</h1>
          <p>Tenha tudo o que precisa para vender online, em um só lugar.</p>
          <div className="promo-art" aria-hidden="true">
            <div className="art-sun" /><div className="art-card art-card-back" /><div className="art-card art-card-front"><span>✦</span><i /><i /><i /></div><div className="art-orbit" /><div className="art-sparkle">✳</div>
          </div>
        </div>
        <span className="auth-brand-footer">Uma plataforma. Muitas possibilidades.</span>
      </section>
      <section className="auth-form-panel">
        <div className="auth-mobile-brand"><span className="brand-mark">L</span><span>loja<span className="brand-light">virtual</span></span></div>
        <div className="auth-form-wrap">
          <p className="eyebrow">{mode === "login" ? "BEM-VINDO DE VOLTA" : "COMECE A VENDER ONLINE"}</p>
          <h2>{mode === "login" ? "Acesse sua conta" : "Crie sua conta"}</h2>
          <p className="auth-subtitle">{mode === "login" ? "Entre para gerenciar suas lojas." : "Crie seu espaço de trabalho em poucos passos."}</p>
          <div className="auth-tabs" role="tablist">
            <button className={mode === "login" ? "selected" : ""} onClick={() => onModeChange("login")} role="tab" aria-selected={mode === "login"}>Entrar</button>
            <button className={mode === "register" ? "selected" : ""} onClick={() => onModeChange("register")} role="tab" aria-selected={mode === "register"}>Criar conta</button>
          </div>
          <form className="auth-form" onSubmit={onSubmit}>
            {mode === "register" && <>
              <label htmlFor="name">Seu nome</label>
              <input id="name" name="name" autoComplete="name" minLength={2} maxLength={120} placeholder="Como podemos te chamar?" required />
              <label htmlFor="companyName">Nome da empresa</label>
              <input id="companyName" name="companyName" autoComplete="organization" minLength={2} maxLength={160} placeholder="Nome do seu negócio" required />
            </>}
            <label htmlFor="email">E-mail</label>
            <input id="email" name="email" type="email" autoComplete="email" placeholder="voce@empresa.com" required />
            <label htmlFor="password">Senha</label>
            <input id="password" name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "register" ? 12 : undefined} maxLength={128} placeholder={mode === "register" ? "Mínimo de 12 caracteres" : "Digite sua senha"} required />
            {error && <div className="alert alert-error auth-error" role="alert">{error}</div>}
            <button className="button button-primary auth-submit" type="submit" disabled={busy}>{busy ? "Aguarde..." : mode === "login" ? "Entrar na plataforma" : "Criar conta gratuita"}<span>→</span></button>
          </form>
          <p className="auth-terms">Ao continuar, você concorda com nossos <a href="#terms">Termos de uso</a> e <a href="#privacy">Política de privacidade</a>.</p>
        </div>
        <span className="auth-copyright">© {new Date().getFullYear()} Lojavirtual. Todos os direitos reservados.</span>
      </section>
    </main>
  );
}

function BillingCyclePicker({ value, onChange }: { value: BillingCycle; onChange: (value: BillingCycle) => void }) {
  return (
    <div className="billing-cycle" aria-label="Ciclo de cobrança">
      <button className={value === "monthly" ? "chosen" : ""} onClick={() => onChange("monthly")}>Mensal</button>
      <button className={value === "annual" ? "chosen" : ""} onClick={() => onChange("annual")}>Anual <span>Economize</span></button>
    </div>
  );
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    trialing: "Em período de teste",
    active: "Ativa",
    pending_payment: "Pagamento pendente",
    past_due: "Em atraso",
    canceled: "Cancelada",
    suspended: "Suspensa",
  };
  return labels[status] ?? status;
}

function invoiceLabel(status: string) {
  const labels: Record<string, string> = {
    draft: "Rascunho",
    pending: "Pendente",
    paid: "Paga",
    void: "Cancelada",
    past_due: "Em atraso",
  };
  return labels[status] ?? status;
}

function formatMoney(amountCents: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: amountCents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amountCents / 100);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(new Date(value));
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Ocorreu um erro inesperado.";
}

function isAdminSession(value: unknown): value is AdminSession {
  if (!value || typeof value !== "object") return false;
  const session = value as Partial<AdminSession>;
  return typeof session.accessToken === "string" &&
    typeof session.user?.id === "string" &&
    typeof session.user.email === "string" &&
    typeof session.user.name === "string" &&
    typeof session.membership?.tenantId === "string" &&
    typeof session.membership.tenantName === "string" &&
    Array.isArray(session.membership.roles) &&
    (session.platformRoles === undefined ||
      (Array.isArray(session.platformRoles) && session.platformRoles.every((role) => typeof role === "string")));
}
