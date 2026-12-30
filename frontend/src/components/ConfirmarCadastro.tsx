"use client";

import { useEffect, useState } from "react";

import { AuthUser, confirmarCadastro, conferirConvite, Convite } from "@/lib/api";

const CAMPO = "mt-1 w-full rounded-lg border border-gray-300 p-2 text-sm text-gray-900 focus:border-sedec-400 focus:outline-none focus:ring-1 focus:ring-sedec-400";

/** Tela aberta pelo link do e-mail de boas-vindas (`/#confirmar=<uid>.<token>`): a pessoa confirma o cadastro e cria a própria senha. */
export default function ConfirmarCadastro({ codigo, onPronto, onSair }: { codigo: string; onPronto: (u: AuthUser) => void; onSair: () => void }) {
  const [convite, setConvite] = useState<Convite | null>(null);
  const [invalido, setInvalido] = useState("");
  const [f, setF] = useState({ provisoria: "", nova: "", repetir: "" });
  const [mostrar, setMostrar] = useState(false);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    conferirConvite(codigo).then(setConvite, (e) => setInvalido(e instanceof Error ? e.message : "Não foi possível conferir o link."));
  }, [codigo]);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.nova !== f.repetir) return setErro("As duas senhas novas não são iguais.");
    setErro("");
    setSalvando(true);
    try {
      onPronto(await confirmarCadastro(codigo, f.provisoria, f.nova));
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Falha ao confirmar.");
      setSalvando(false);
    }
  };
  const campo = (id: "provisoria" | "nova" | "repetir", rotulo: string, completar: string, dica?: string) => (
    <label className="mt-3 block text-xs font-medium text-gray-600">
      {rotulo}
      <input type={mostrar ? "text" : "password"} required minLength={id === "provisoria" ? undefined : 8} autoComplete={completar} value={f[id]} onChange={(e) => setF({ ...f, [id]: e.target.value })} className={CAMPO} />
      {dica && <span className="mt-0.5 block font-normal text-gray-500">{dica}</span>}
    </label>
  );

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-gray-900 px-4 py-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <img src="/logo-cemadenrj-leve.webp" alt="CEMADEN-RJ" className="h-14 w-auto" />
        <h1 className="text-lg font-bold text-white">Painel Integrado de Monitoramento</h1>
      </div>
      <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
        {invalido ? (
          <>
            <h2 className="text-base font-semibold text-gray-900">Não foi possível confirmar</h2>
            <p role="alert" className="mt-2 text-sm text-gray-700">{invalido}</p>
            <button type="button" onClick={onSair} className="mt-4 w-full rounded-lg bg-sedec-600 py-2 text-sm font-semibold text-white hover:bg-sedec-700">Ir para a entrada</button>
          </>
        ) : !convite ? (
          <p className="text-sm text-gray-500">Conferindo o link…</p>
        ) : (
          <form onSubmit={enviar}>
            <h2 className="text-base font-semibold text-gray-900">Confirme o seu cadastro</h2>
            <p className="mt-1 text-sm text-gray-700">Olá, <b>{convite.nome || convite.username}</b>! Confira os dados e crie a sua senha.</p>
            <dl className="mt-3 space-y-1 break-words rounded-lg bg-gray-50 p-3 text-xs text-gray-700">
              <div><dt className="inline text-gray-500">Usuário: </dt><dd className="inline font-semibold">{convite.username}</dd></div>
              <div><dt className="inline text-gray-500">E-mail: </dt><dd className="inline font-semibold">{convite.email}</dd></div>
              <div><dt className="inline text-gray-500">Tipo de acesso: </dt><dd className="inline font-semibold">{convite.perfil}</dd></div>
            </dl>
            <input type="text" name="username" autoComplete="username" value={convite.username} readOnly hidden />
            {campo("provisoria", "Senha provisória", "off", "Está no e-mail do convite.")}
            {campo("nova", "Nova senha", "new-password", "Pelo menos 8 caracteres.")}
            {campo("repetir", "Repita a nova senha", "new-password")}
            <label className="mt-3 flex items-center gap-2 text-xs text-gray-600"><input type="checkbox" checked={mostrar} onChange={(e) => setMostrar(e.target.checked)} /> Mostrar as senhas</label>
            {erro && <p role="alert" className="mt-3 rounded bg-red-50 p-2 text-xs text-red-600">{erro}</p>}
            <button type="submit" disabled={salvando} className="mt-4 w-full rounded-lg bg-sedec-600 py-2 text-sm font-semibold text-white hover:bg-sedec-700 disabled:opacity-50">{salvando ? "Confirmando…" : "Confirmar cadastro e entrar"}</button>
          </form>
        )}
      </div>
    </div>
  );
}
