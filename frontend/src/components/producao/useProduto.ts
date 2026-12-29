import { useCallback, useEffect, useState } from "react";

import { Produto } from "@/lib/briefing";

type Acoes<R, F> = {
  buscar: () => Promise<R>;
  /** Formulário a partir do que está salvo ou, sem nada salvo, da sugestão do painel. */
  montar: (r: R) => F;
  salvar: (r: R, numero: string, form: F) => Promise<R>;
  marcar: (r: R, enviado: boolean) => Promise<R>;
};

/** Estado comum de briefing e tendência: carregar, editar, salvar e marcar como enviado. `acoes` precisa ser estável (useMemo): quando muda, recarrega. */
export function useProduto<C, S, R extends Produto<C, S>, F>(acoes: Acoes<R, F>) {
  const [resposta, setResposta] = useState<R | null>(null);
  const [form, setForm] = useState<F | null>(null);
  const [numero, setNumero] = useState("");
  const [sujo, setSujo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const abrir = useCallback((r: R) => {
    setResposta(r);
    setForm(acoes.montar(r));
    setNumero(String((r.registro ?? r.no_checklist)?.numero ?? ""));
    setSujo(false);
    setErro(null);
  }, [acoes]);
  useEffect(() => {
    let vivo = true; // troca rápida de turno: a resposta antiga não pode sobrescrever a nova
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResposta(null);
    acoes.buscar().then((r) => vivo && abrir(r)).catch((e) => vivo && setErro(e instanceof Error ? e.message : "Falha ao carregar."));
    return () => {
      vivo = false;
    };
  }, [acoes, abrir]);

  const executar = async (f: (r: R, form: F) => Promise<R>) => {
    if (!resposta || !form) return;
    setOcupado(true);
    try {
      const nova = await f(resposta, form);
      abrir({ ...nova, sugestao: resposta.sugestao });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao gravar.");
    } finally {
      setOcupado(false);
    }
  };
  return {
    resposta, form, numero, sujo, ocupado, erro,
    editar: (f: F) => { setForm(f); setSujo(true); },
    editarNumero: (n: string) => { setNumero(n); setSujo(true); },
    salvar: () => executar((r, f) => acoes.salvar(r, numero, f)),
    enviar: () => executar(async (r, f) => acoes.marcar(await acoes.salvar(r, numero, f), true)),
    desfazerEnvio: () => executar((r) => acoes.marcar(r, false)),
    /** Grava o que mudou antes de mandar a arte ao Telegram. A falha sobe para quem chamou. */
    gravarAntes: async () => {
      if (resposta && form && (sujo || !resposta.registro)) abrir({ ...(await acoes.salvar(resposta, numero, form)), sugestao: resposta.sugestao });
    },
    receber: (nova: R) => abrir({ ...nova, sugestao: resposta?.sugestao }),
    /** Antes de trocar de turno ou período. */
    podeSair: () => !sujo || window.confirm("Há alterações não salvas. Sair assim mesmo?"),
  };
}
