"use client";

import { FormEvent, useState } from "react";
import { apiRequest } from "@/lib/api";

export function SuperadminBootstrap({
  accessToken,
  onComplete,
}: {
  accessToken: string;
  onComplete: () => void;
}) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await apiRequest(
        "identity/auth/superadmin/bootstrap",
        { method: "POST", body: JSON.stringify({ token }) },
        accessToken,
      );
      setToken("");
      setComplete(true);
      onComplete();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Não foi possível ativar o acesso.");
    } finally {
      setBusy(false);
    }
  }

  if (complete) {
    return (
      <div className="alert alert-success" role="status">
        Superadministrador ativado. Saia e entre novamente para abrir a lista de empresas.
      </div>
    );
  }

  return (
    <section className="panel superadmin-bootstrap-panel">
      <div className="panel-heading">
        <div>
          <h2>Ativar administração global</h2>
          <p>Use o token único de configuração para liberar a gestão das empresas do SaaS.</p>
        </div>
      </div>
      <form className="platform-tenant-search" onSubmit={submit}>
        <label className="sr-only" htmlFor="superadmin-bootstrap-token">Token de configuração</label>
        <input
          id="superadmin-bootstrap-token"
          type="password"
          autoComplete="off"
          minLength={32}
          maxLength={256}
          value={token}
          onChange={(event) => setToken(event.target.value)}
          placeholder="Token de configuração"
          required
        />
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy ? "Ativando..." : "Ativar"}
        </button>
      </form>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
    </section>
  );
}
