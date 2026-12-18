"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";

type OrderItem = {
  id: string;
  product_name: string;
  sku: string | null;
  quantity: number;
  unit_price_cents: number | string;
  line_total_cents: number | string;
};

type Order = {
  id: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  delivery_address: {
    postalCode: string;
    street: string;
    number: string;
    complement: string | null;
    neighborhood: string;
    city: string;
    state: string;
  };
  subtotal_cents: number | string;
  total_cents: number | string;
  status: string;
  payment_status: string;
  shipping_status: string;
  created_at: string;
  items: OrderItem[];
};

type OrdersResponse = { items: Order[]; total: number };

export function StoreOrdersPanel({
  accessToken,
  storeId,
}: {
  accessToken: string;
  storeId: string | undefined;
}) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!storeId) {
      setOrders([]);
      setTotal(0);
      setError("");
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    setOrders([]);
    setTotal(0);
    apiRequest<OrdersResponse>(
      `orders/stores/${storeId}?limit=25&offset=0`,
      {},
      accessToken,
    ).then((result) => {
      if (!active) return;
      setOrders(result.items);
      setTotal(result.total);
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar os pedidos.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [accessToken, storeId]);

  return (
    <section className="panel store-orders-panel" id="orders">
      <div className="panel-heading">
        <div><h2>Pedidos</h2><p>Pedidos recentes recebidos pela loja selecionada.</p></div>
        <span className="count-pill">{total} {total === 1 ? "pedido" : "pedidos"}</span>
      </div>
      {!storeId && <p className="orders-empty">Selecione uma loja para consultar os pedidos.</p>}
      {loading && <p className="orders-empty">Carregando pedidos...</p>}
      {error && <p className="orders-error" role="alert">{error}</p>}
      {!loading && !error && storeId && orders.length === 0 && (
        <p className="orders-empty">Ainda não há pedidos para esta loja.</p>
      )}
      <div className="order-list">
        {orders.map((order) => (
          <details className="order-card" key={order.id}>
            <summary>
              <span><strong>#{order.id.slice(0, 8)}</strong><small>{formatDate(order.created_at)}</small></span>
              <span><strong>{order.customer_name}</strong><small>{order.items.length} {order.items.length === 1 ? "item" : "itens"}</small></span>
              <span className={`order-status ${order.status}`}>{orderStatus(order.status)}</span>
              <strong>{formatMoney(order.total_cents)}</strong>
            </summary>
            <div className="order-detail">
              <div><strong>Contato</strong><span>{order.customer_email}</span><span>{order.customer_phone}</span></div>
              <div><strong>Entrega</strong><span>{order.delivery_address.street}, {order.delivery_address.number}{order.delivery_address.complement ? `, ${order.delivery_address.complement}` : ""}</span><span>{order.delivery_address.neighborhood}, {order.delivery_address.city} - {order.delivery_address.state} · {order.delivery_address.postalCode}</span></div>
              <div className="order-item-list">
                {order.items.map((item) => (
                  <span key={item.id}>
                    {item.quantity} × {item.product_name} — {formatMoney(item.line_total_cents)}
                  </span>
                ))}
              </div>
              <p>Pagamento: não iniciado · Frete: não calculado</p>
            </div>
          </details>
        ))}
      </div>
      {total > 25 && <p className="orders-empty">Exibindo os 25 pedidos mais recentes.</p>}
    </section>
  );
}

function formatMoney(value: number | string) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(value) / 100);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function orderStatus(value: string) {
  if (value === "pending_payment") return "Aguardando contato";
  if (value === "paid") return "Pago";
  if (value === "cancelled") return "Cancelado";
  if (value === "fulfilled") return "Concluído";
  return value;
}
