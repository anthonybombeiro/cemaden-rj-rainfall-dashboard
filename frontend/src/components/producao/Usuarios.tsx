"use client";

import { useCallback, useEffect, useState } from "react";

import { criarUsuario, editarUsuario, EnvioConvite, fetchUsuarios, redefinirSenha, reenviarConvite, Usuario, UsuariosResposta } from "@/lib/avisosRisco";
import { agirComo, AuthUser } from "@/lib/api";
import { ErrosRegistro, fmtDataHora } from "@/lib/nivelMonitoramento";

const mensagens = (e: unknown) => (e instanceof ErrosRegistro ? e.erros : [e instanceof Error ? e.message : "Falha na requisição."]);
const BOTAO = "rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40";
const PRINCIPAL = "rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40";
type Form = { username: string; nome: string; email: string; tipo: string; ativo: boolean };
const VAZIO: Form = { username: "", nome: "", email: "", tipo: "", ativo: true };

/** Produção → Usuários (administrador): contas e tipos de acesso do sistema inteiro, o que cada tipo edita e "agir como" outro tipo. */
export default function Usuarios({ onUserUpdated }: { onUserUpdated: (u: AuthUser) => void }) {
  const [d, setD] = useState<UsuariosResposta | null>(null);
  const [erros, setErros] = useState<string[]>([]);
  const [inativos, setInativos] = useState(false);
  const [edicao, setEdicao] = useState<{ alvo: Usuario | null; f: Form } | null>(null);
  const [redefinir, setRedefinir] = useState<Usuario | null>(null);
  const [senha, setSenha] = useState<{ usuario: string; senha: string } | null>(null);
  const [convite, setConvite] = useState<EnvioConvite | null>(null);
  const [salvando, setSalvando] = useState(false);
  const carregar = useCallback(() => fetchUsuarios().then(setD, (e) => setErros(mensagens(e))), []);
  useEffect(() => { carregar(); }, [carregar]);
  if (!d) return <p className="p-6 text-center text-sm text-gray-500">{erros.join(" ") || "Carregando…"}</p>;

  const executar = async (acao: () => Promise<void>) => {
    setSalvando(true);
    setErros([]);
    try {
      await acao();
      await carregar();
    } catch (e) {
      setErros(mensagens(e));
    } finally {
      setSalvando(false);
    }
  };
  const salvar = () => executar(async () => {
    if (!edicao) return;
    if (edicao.alvo) await editarUsuario(edicao.alvo.id, edicao.f);
    else {
      const u = await criarUsuario(edicao.f);
      if (u.senha_provisoria) setSenha({ usuario: u.username, senha: u.senha_provisoria });
      setConvite(u.convite ?? null);
    }
    setEdicao(null);
  });
  const abrir = (alvo: Usuario | null) => { setErros([]); setSenha(null); setConvite(null); setRedefinir(null); setEdicao({ alvo, f: alvo ? { username: alvo.username, nome: alvo.nome, email: alvo.email, tipo: alvo.tipo, ativo: alvo.ativo } : VAZIO }); };
  const mudar = (m: Partial<Form>) => setEdicao((e) => e && { ...e, f: { ...e.f, ...m } });
  const oQueEdita = (tipo: string) => {
    const areas = d.areas_do_tipo[tipo] ?? [];
    if (tipo === "administrador") return "Tudo";
    if (!areas.length) return "Nada: só consulta";
    return areas.map((a) => d.areas[a]).join(" · ");
  };
  const lista = d.usuarios.filter((u) => u.ativo !== inativos);
  const total = (ativo: boolean) => d.usuarios.filter((u) => u.ativo === ativo).length;
  const campo = "mt-0.5 w-full rounded border border-gray-300 px-2 py-1.5 text-sm disabled:bg-gray-100";

  return (
    <div className="h-full w-full overflow-auto bg-white p-4">
     <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-gray-800">Produção — Usuários</h2>
        <p className="text-xs text-gray-500">Contas e tipos de acesso de todo o painel. O que mudar aqui vale na hora.</p>
      </div>
      {convite && (convite.enviado
        ? <p role="status" className="rounded border border-green-600 bg-green-50 p-3 text-xs text-green-900">Convite enviado para <b>{convite.email}</b>. A conta é liberada quando a pessoa confirmar pelo link, em até 7 dias.</p>
        : <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-xs text-red-800">A conta foi mantida, mas o convite não saiu para <b>{convite.email}</b>: {convite.erro}. Use &quot;Reenviar convite&quot; na lista.</p>)}
      {senha && (
        <div className="rounded border border-green-600 bg-green-50 p-3 text-xs text-green-900">
          <p>Senha provisória de <b>{senha.usuario}</b>. Ela aparece só esta vez; ao entrar, a pessoa será avisada para trocá-la.</p>
          <p className="my-2 select-all font-mono text-base font-bold">{senha.senha}</p>
          <div className="flex gap-2">
            <button type="button" className={BOTAO} onClick={() => navigator.clipboard.writeText(senha.senha).catch(() => {})}>Copiar senha</button>
            <button type="button" className={BOTAO} onClick={() => setSenha(null)}>Já anotei</button>
          </div>
        </div>
      )}
      {redefinir && (
        <div className="space-y-2 rounded border border-amber-400 bg-amber-50 p-3 text-xs text-amber-900">
          <p>Criar uma senha provisória para <b>{redefinir.nome || redefinir.username}</b>? A senha atual deixa de funcionar na hora.</p>
          <div className="flex gap-2">
            <button type="button" disabled={salvando} className={PRINCIPAL} onClick={() => executar(async () => { const r = await redefinirSenha(redefinir.id); setSenha({ usuario: redefinir.username, senha: r.senha_provisoria }); setRedefinir(null); })}>Redefinir senha</button>
            <button type="button" className={BOTAO} onClick={() => setRedefinir(null)}>Cancelar</button>
          </div>
        </div>
      )}
      {erros.length > 0 && <ul role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800">{erros.map((e) => <li key={e}>{e}</li>)}</ul>}
      {edicao && (
        <form autoComplete="off" onSubmit={(e) => { e.preventDefault(); salvar(); }} className="space-y-3 rounded-lg border-2 border-blue-600 p-3 text-xs">
          <h3 className="text-sm font-bold text-gray-800">{edicao.alvo ? `Editar ${edicao.alvo.username}` : "Novo usuário"}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>Usuário (para entrar)<input required disabled={!!edicao.alvo} className={campo} value={edicao.f.username} onChange={(e) => mudar({ username: e.target.value })} /></label>
            <label>Nome completo<input required={!edicao.alvo || !!edicao.alvo.nome} className={campo} value={edicao.f.nome} onChange={(e) => mudar({ nome: e.target.value })} /></label>
            <label>E-mail<input required={!edicao.alvo || !!edicao.alvo.email} type="email" className={campo} value={edicao.f.email} onChange={(e) => mudar({ email: e.target.value })} /></label>
            <label>Tipo de acesso
              <select required className={campo} value={edicao.f.tipo} onChange={(e) => mudar({ tipo: e.target.value })}>
                <option value="">Escolha…</option>
                {Object.entries(d.tipos).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
              </select>
              {edicao.f.tipo && <span className="mt-1 block text-gray-600">Edita: {oQueEdita(edicao.f.tipo)}</span>}
            </label>
          </div>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={edicao.f.ativo} onChange={(e) => mudar({ ativo: e.target.checked })} /> Conta ativa (consegue entrar no painel)</label>
          {!edicao.alvo && <p className="text-gray-600">Ao salvar, a pessoa recebe um e-mail para confirmar o cadastro e criar a senha dela.</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={salvando} className={PRINCIPAL}>{edicao.alvo ? "Salvar usuário" : "Criar usuário"}</button>
            <button type="button" className={BOTAO} onClick={() => { setEdicao(null); setErros([]); }}>Cancelar</button>
          </div>
        </form>
      )}
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1 text-xs">
            {[false, true].map((k) => <button key={String(k)} type="button" aria-pressed={inativos === k} onClick={() => setInativos(k)} className={`rounded-full px-3 py-1 font-medium ${inativos === k ? "bg-gray-800 text-white" : "bg-gray-100 text-gray-700"}`}>{k ? `Inativos (${total(false)})` : `Ativos (${total(true)})`}</button>)}
          </div>
          <button type="button" className={PRINCIPAL} onClick={() => abrir(null)}>Novo usuário</button>
        </div>
        {!lista.length && <p className="text-xs text-gray-500">Nenhum usuário aqui.</p>}
        <ul className="space-y-1">
          {lista.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-gray-200 px-3 py-2 text-xs">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-800">{u.nome || u.username}{u.id === d.eu && " (você)"}</p>
                <p className="break-words text-gray-600">{u.username}{u.email && ` · ${u.email}`} · {d.tipos[u.tipo] ?? u.tipo}</p>
                <p className="text-gray-500">Último acesso: {u.ultimo_acesso ? fmtDataHora(u.ultimo_acesso) : "nunca"}{u.aguardando_confirmacao ? " · aguardando confirmação do e-mail" : u.trocar_senha && " · senha provisória"}</p>
              </div>
              <div className="flex gap-1">
                <button type="button" className={BOTAO} onClick={() => abrir(u)}>Editar</button>
                {u.aguardando_confirmacao && u.ativo && u.email && <button type="button" disabled={salvando} className={BOTAO} onClick={() => { setSenha(null); setConvite(null); executar(async () => setConvite((await reenviarConvite(u.id)).convite)); }}>Reenviar convite</button>}
                {u.id !== d.eu && <button type="button" className={BOTAO} onClick={() => { setErros([]); setSenha(null); setConvite(null); setEdicao(null); setRedefinir(u); }}>Redefinir senha</button>}
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="text-sm font-semibold text-gray-700">Tipos de acesso</h3>
        <p className="mb-2 text-xs text-gray-500">Todos entram em todas as abas; a diferença está no que cada um edita. &quot;Agir como&quot; põe o seu painel com as permissões daquele tipo até você voltar a administrador; o que você gravar continua no seu nome.</p>
        <ul className="space-y-1">
          {Object.entries(d.tipos).map(([k, t]) => (
            <li key={k} className="flex flex-wrap items-center justify-between gap-2 rounded border border-gray-200 px-3 py-2 text-xs">
              <p className="min-w-0 flex-1 text-gray-600"><b className="text-sm text-gray-800">{t}</b><br />{oQueEdita(k)}</p>
              {k !== "administrador" && <button type="button" disabled={salvando} className={BOTAO} onClick={() => agirComo(k).then(onUserUpdated, (e) => setErros(mensagens(e)))}>Agir como</button>}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="mb-1 text-sm font-semibold text-gray-700">Registro de alterações</h3>
        {!d.log.length && <p className="text-xs text-gray-500">Nenhuma alteração registrada.</p>}
        <ul className="divide-y divide-gray-100 text-xs text-gray-700">{d.log.map((l) => <li key={l.id} className="py-1">{fmtDataHora(l.criado_em)} · <b>{l.acao}</b> · {l.usuario}{l.detalhe && ` · ${l.detalhe}`} · por {l.autor}</li>)}</ul>
      </section>
     </div>
    </div>
  );
}
