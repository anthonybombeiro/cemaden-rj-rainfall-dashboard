"use client";

import { useEffect, useState } from "react";

import ConfirmarCadastro from "@/components/ConfirmarCadastro";
import Login from "@/components/Login";
import { AuthUser, fetchMe, logout as apiLogout } from "@/lib/api";
import { tela } from "@/lib/tela";

// Baixa em paralelo com a conferência do login: a tela de entrada não espera o código do painel, e quem já entrou não espera duas vezes.
const baixarPainel = () => import("@/components/Dashboard");
const Dashboard = tela(baixarPainel);

/** Painel inteiro exige login (pedido do usuário, 2026-09-23) — este
 * componente só decide "logado ou não" e mostra a tela certa; toda a
 * lógica do painel em si mora em Dashboard.tsx. Estático (Next.js
 * `output: "export"`, sem servidor) então essa checagem só pode acontecer
 * no cliente: `/api/auth/me/` usa o cookie de sessão pra responder 200
 * (logado) ou 403 (não logado) — não tem "middleware" de rota aqui. */
type AuthState = "checking" | "anon" | "authed";

export default function HomePage() {
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [convite, setConvite] = useState<string | null>(null); // link do e-mail de boas-vindas

  useEffect(() => {
    let cancelled = false;
    void baixarPainel().catch(() => {});
    // eslint-disable-next-line react-hooks/set-state-in-effect -- o endereço só existe no navegador (site estático)
    setConvite(location.hash.match(/^#confirmar=([\w-]+\.[\w-]+)$/)?.[1] ?? null);
    fetchMe()
      .then((u) => {
        if (!cancelled) {
          setUser(u);
          setAuthState("authed");
        }
      })
      .catch(() => {
        if (!cancelled) setAuthState("anon");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (convite) {
    const fechar = () => { history.replaceState(null, "", "/"); setConvite(null); };
    return <ConfirmarCadastro codigo={convite} onSair={fechar} onPronto={(u) => { setUser(u); setAuthState("authed"); fechar(); }} />;
  }

  if (authState === "checking") {
    return (
      <div className="flex h-screen items-center justify-center text-sm text-gray-400">Carregando…</div>
    );
  }

  if (authState === "anon" || !user) {
    return (
      <Login
        onLoggedIn={(loggedInUser) => {
          setUser(loggedInUser);
          setAuthState("authed");
        }}
      />
    );
  }

  return (
    <Dashboard
      user={user}
      onLogout={async () => {
        await apiLogout();
        setUser(null);
        setAuthState("anon");
      }}
      onUserUpdated={setUser}
    />
  );
}
