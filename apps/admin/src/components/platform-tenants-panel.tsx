"use client";

import { FormEvent, useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";
import type { PlatformTenantList } from "@/lib/types";

const PAGE_SIZE = 20;

export function PlatformTenantsPanel({ accessToken }: { accessToken: string }) {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<PlatformTenantList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      limit: String(PAGE_SIZE),
      offset: String(page * PAGE_SIZE),
    });
    if (appliedSearch) params.set("search", appliedSearch);

    setLoading(true);
    setError("");
    apiRequest<PlatformTenantList>(
      `tenant/platform/tenants?${params.toString()}`,
      {},
      accessToken,
    ).then((rows) => {
      if (active) setResult(rows);
    }).catch((requestError: unknown) => {
      if (active) {
        setError(requestError instanceof Error ? requestError.message : "Não foi possível carregar as empresas.");
      }
    }).finally(() => {
      if (active) setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [accessToken, appliedSearch, page]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setAppliedSearch(search.trim());
  }

  const total = result?.total ?? 0;
  const firstItem = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const lastItem = Math.min((page + 1) * PAGE_SIZE, total);

  return (
    <section className="panel platform-tenants-panel" id="platform-tenants">
      <div className="panel-heading">
        <div>
          <h2>Empresas clientes</h2>
          <p>Visão global das empresas que utilizam a plataforma.</p>
        </div>
        <span className="count-pill">{total} {total === 1 ? "empresa" : "empresas"}</span>
      </div>

      <form className="platform-tenant-search" onSubmit={submitSearch}>
        <label className="sr-only" htmlFor="platform-tenant-search">Buscar empresa</label>
        <input
          id="platform-tenant-search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          maxLength={100}
          placeholder="Buscar por nome ou identificador"
        />
        <button className="button button-primary" type="submit" disabled={loading}>
          Buscar
        </button>
      </form>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {loading && <p className="platform-tenant-state" role="status">Carregando empresas...</p>}
      {!loading && !error && result?.items.length === 0 && (
        <p className="platform-tenant-state">Nenhuma empresa encontrada.</p>
      )}
      {!error && result && result.items.length > 0 && (
        <>
          <div className="platform-tenant-table-wrap">
            <table className="platform-tenant-table">
              <thead>
                <tr>
                  <th>Empresa</th>
                  <th>Responsável</th>
                  <th>Plano</th>
                  <th>Assinatura</th>
                  <th>Lojas</th>
                  <th>Cadastro</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((tenant) => (
                  <tr key={tenant.id}>
                    <td>
                      <strong>{tenant.name}</strong>
                      <small>{tenant.slug} · {tenantStatus(tenant.status)}</small>
                    </td>
                    <td>
                      <strong>{tenant.owner_name ?? "—"}</strong>
                      <small>{tenant.owner_email ?? "Sem responsável cadastrado"}</small>
                    </td>
                    <td>{tenant.plan_name ?? "Sem plano"}</td>
                    <td>{tenant.subscription_status ? subscriptionStatus(tenant.subscription_status) : "Não iniciada"}</td>
                    <td>{tenant.stores_count}</td>
                    <td>{formatDate(tenant.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="platform-tenant-pagination">
            <span>{firstItem}–{lastItem} de {total}</span>
            <div>
              <button
                className="button button-light"
                type="button"
                onClick={() => setPage((current) => Math.max(0, current - 1))}
                disabled={page === 0 || loading}
              >
                Anterior
              </button>
              <button
                className="button button-light"
                type="button"
                onClick={() => setPage((current) => current + 1)}
                disabled={lastItem >= total || loading}
              >
                Próxima
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function tenantStatus(status: string) {
  const labels: Record<string, string> = {
    active: "Ativa",
    trial: "Em avaliação",
    suspended: "Suspensa",
  };
  return labels[status] ?? status;
}

function subscriptionStatus(status: string) {
  const labels: Record<string, string> = {
    active: "Ativa",
    trialing: "Período de teste",
    pending_payment: "Pagamento pendente",
    past_due: "Em atraso",
    canceled: "Cancelada",
    suspended: "Suspensa",
  };
  return labels[status] ?? status;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(new Date(value));
}
