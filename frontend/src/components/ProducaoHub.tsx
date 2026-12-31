"use client";

import { useState } from "react";

import BarraDeslizante from "@/components/ui/BarraDeslizante";
import type { AuthUser } from "@/lib/api";
import { usePode } from "@/lib/permissoes";
import { tela } from "@/lib/tela";

const AlertasIdap = tela(() => import("@/components/producao/alertas/AlertasIdap"));
const AvisosRisco = tela(() => import("@/components/producao/AvisosRisco"));
const Contatos = tela(() => import("@/components/producao/Contatos"));
const MetProducao = tela(() => import("@/components/producao/MetProducao"));
const Telegram = tela(() => import("@/components/producao/Telegram"));
const Usuarios = tela(() => import("@/components/producao/Usuarios"));
const ProducaoPanel = tela(() => import("@/components/ProducaoPanel"));

type Equipe = "nm" | "met" | "alertas" | "avisos" | "contatos" | "telegram" | "usuarios";

/** Aba Produção: seletor de equipe. "Nível de Monitoramento" é o painel já existente; "Meteorologia" reúne o plantão, o informativo, os acumulados, o aviso e o livro de ocorrências; "Alertas à população" prepara, aprova e registra os envios pela Idap; "Avisos e alertas" é a área própria de inserção dos riscos, ainda em teste; "Contatos" (quem edita a área) atualiza os contatos das Defesas Civis; "Telegram" cuida da revisão, da divulgação e dos grupos; "Usuários" (só administrador) cuida das contas de todo o sistema. */
export default function ProducaoHub({ selecaoInicial = [], onUserUpdated }: { selecaoInicial?: string[]; onUserUpdated: (u: AuthUser) => void }) {
  const administra = usePode("administracao");
  const editaContatos = usePode("contatos");
  const [escolhida, setEquipe] = useState<Equipe>("nm");
  const equipe = (escolhida === "usuarios" && !administra) || (escolhida === "contatos" && !editaContatos) ? "nm" : escolhida;
  return (
    <div className="flex h-full w-full flex-col bg-white">
      <BarraDeslizante ativo={equipe} className="shrink-0" linha="gap-1.5 px-4 pt-3 text-xs" rotulo="Equipes">
        {([["nm", "Nível de Monitoramento"], ["met", "Meteorologia"], ["alertas", "Alertas à população"], ["avisos", "Avisos e alertas (teste)"], ["telegram", "Telegram"], ...(editaContatos ? [["contatos", "Contatos"]] : []), ...(administra ? [["usuarios", "Usuários"]] : [])] as [Equipe, string][]).map(([k, t]) => (
          <button key={k} type="button" data-ativo={equipe === k} onClick={() => setEquipe(k)} className={`shrink-0 whitespace-nowrap rounded-md border px-3 py-1.5 font-semibold ${equipe === k ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"}`}>{t}</button>
        ))}
      </BarraDeslizante>
      <div className="min-h-0 flex-1">{equipe === "nm" ? <ProducaoPanel selecaoInicial={selecaoInicial} /> : equipe === "met" ? <MetProducao /> : equipe === "alertas" ? <AlertasIdap /> : equipe === "contatos" ? <Contatos /> : equipe === "telegram" ? <Telegram /> : equipe === "usuarios" ? <Usuarios onUserUpdated={onUserUpdated} /> : <AvisosRisco />}</div>
    </div>
  );
}
