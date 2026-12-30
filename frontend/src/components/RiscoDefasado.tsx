import type { RiskAlert } from "@/lib/api";

/** A coleta roda a cada 15 min; com três rodadas perdidas, o risco mostrado pode já não ser o oficial. */
const LIMITE_MIN = 45;

/** Texto do aviso, ou null se as leituras estão em dia. A fonte por município falha muito (docs/registro-de-acoes.md, 29/12/2026), e o painel guarda o último valor. */
export function textoRiscoDefasado(redec: RiskAlert[], municipio: RiskAlert[], agora = Date.now()): string | null {
  const partes = ([["por REDEC", redec], ["por município", municipio]] as const).flatMap(([nome, alertas]) => {
    const ultima = Math.max(0, ...alertas.map((a) => (a.ingested_at ? Date.parse(a.ingested_at) : 0)));
    if (!ultima || agora - ultima <= LIMITE_MIN * 60_000) return [];
    return [`${nome} lido na fonte pela última vez em ${new Date(ultima).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`];
  });
  return partes.length ? `Risco ${partes.join("; ")}` : null;
}

export default function RiscoDefasado({ redec, municipio, rotulo }: { redec: RiskAlert[]; municipio: RiskAlert[]; rotulo: string }) {
  const texto = textoRiscoDefasado(redec, municipio);
  if (!texto) return null;
  return (
    <p role="alert" className="mb-2 shrink-0 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900">
      ⚠️ <strong>{rotulo}: pode estar desatualizado.</strong> {texto}. Confirme no painel da Defesa Civil.
    </p>
  );
}
