/** As 11 imagens do tempo da previsão do painel (`ICONES_TEMPO`), em desenho vetorial: as originais têm 91 px e borram nas artes. À noite o sol vira lua. */
const RAIOS = Array.from({ length: 8 }, (_, i) => i * 45);
const Sol = ({ x, y, r }: { x: number; y: number; r: number }) => (
  <g transform={`translate(${x} ${y})`}>
    {RAIOS.map((a) => <rect key={a} x={-r * 0.12} y={-r * 1.72} width={r * 0.24} height={r * 0.44} rx={r * 0.12} fill="#ffb41f" transform={`rotate(${a})`} />)}
    <circle r={r} fill="#ffc42e" />
  </g>
);
const Lua = ({ x, y, r }: { x: number; y: number; r: number }) => (
  <path transform={`translate(${x} ${y}) scale(${r / 10}) rotate(-20)`} d="M3 -10.4 A11 11 0 1 0 10.4 3.6 A9 9 0 0 1 3 -10.4 Z" fill="#ffe28a" />
);
const Nuvem = ({ x, y, s, cor }: { x: number; y: number; s: number; cor: string }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`} fill={cor}>
    <circle cx={-38} cy={-20} r={20} />
    <circle cx={-4} cy={-34} r={33} />
    <circle cx={39} cy={-24} r={25} />
    <rect x={-60} y={-32} width={125} height={33} rx={16.5} />
  </g>
);
const Gota = ({ x, y, cor }: { x: number; y: number; cor: string }) => <path transform={`translate(${x} ${y}) rotate(18)`} d="M0 -13 C5 -4 8 0 8 5 A8 8 0 0 1 -8 5 C-8 0 -5 -4 0 -13 Z" fill={cor} />;

export default function IconeTempo({ nome, noite = false, tamanho }: { nome: string; noite?: boolean; tamanho: number }) {
  const chuva = /Chuva/.test(nome);
  const raio = /Raio/.test(nome);
  const Astro = noite ? Lua : Sol;
  const sobe = chuva ? -24 : 0; // abre espaço para as gotas
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 200 200" style={{ display: "block", flex: "none", overflow: "visible" }} aria-hidden>
      {nome === "ceuClaro" && <Astro x={100} y={100} r={noite ? 66 : 54} />}
      {nome === "ceuPoucasNuvens" && <><Astro x={114} y={86} r={noite ? 58 : 47} /><Nuvem x={66} y={166} s={0.86} cor="#f4f8fc" /></>}
      {/^ceuParcialmente/.test(nome) && <><Astro x={74} y={78 + sobe / 2} r={noite ? 48 : 38} /><Nuvem x={108} y={150 + sobe} s={1.3} cor="#f4f8fc" /></>}
      {/^ceuNublado/.test(nome) && <Nuvem x={98} y={146 + sobe} s={1.45} cor="#f4f8fc" />}
      {/^ceuEncoberto/.test(nome) && <><Nuvem x={118} y={112 + sobe} s={1.15} cor="#a9b9c9" /><Nuvem x={94} y={150 + sobe} s={1.38} cor="#eef3f8" /></>}
      {chuva && (raio ? [[42, 150], [64, 178], [142, 148], [164, 174]] : [[42, 150], [76, 150], [110, 150], [144, 150], [58, 180], [92, 180], [126, 180]]).map(([x, y]) => <Gota key={`${x}-${y}`} x={x} y={y} cor={noite ? "#9bd6ff" : "#2f9bf0"} />)}
      {raio && <path d="M96 128 L130 128 L112 154 L134 154 L84 202 L98 166 L78 166 Z" fill="#ffb000" stroke="#fff" strokeWidth={2.5} strokeLinejoin="round" />}
    </svg>
  );
}
