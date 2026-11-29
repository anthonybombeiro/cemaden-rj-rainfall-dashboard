"use client";

/** Botão "Compartilhar" padrão do painel (mesmo rótulo, ícone e estilo em todas as abas): abre o modal de imagem/texto para WhatsApp e Telegram. */
export default function BotaoCompartilhar({ onClick, title, disabled = false, className = "" }: { onClick: () => void; title?: string; disabled?: boolean; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded border border-sedec-300 bg-sedec-50 px-2 py-1 text-xs font-medium text-sedec-700 hover:bg-sedec-100 disabled:opacity-50 ${className}`}
      title={title ?? "Gerar imagem e texto prontos para compartilhar no Telegram/WhatsApp"}
    >
      📤 Compartilhar
    </button>
  );
}
