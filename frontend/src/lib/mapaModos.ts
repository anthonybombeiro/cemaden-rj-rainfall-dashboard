/** Modos de visualização das bolinhas do mapa (botão "Estações", 08/10/2026). */
export type ModoMapa = "redes" | "sirenes" | "chuva1h" | "chuva24h" | "vento" | "floodhub" | "hidrologia" | "vazao" | "temperatura" | "tmax" | "tmin" | "umax" | "umin" | "calor";

export const MODOS_MAPA: { key: ModoMapa; label: string; descricao: string }[] = [
  { key: "redes", label: "Todas as estações (por rede)", descricao: "Uma cor por rede/fonte (padrão)" },
  { key: "sirenes", label: "Sirenes", descricao: "Só as sirenes: tocando × não tocando, com as cores da tabela Sirenes" },
  { key: "chuva1h", label: "Chuva em 1 h", descricao: "Acumulado de 1 h dentro da bolinha, com as faixas de chuva do painel" },
  { key: "chuva24h", label: "Chuva em 24 h", descricao: "Acumulado de 24 h dentro da bolinha" },
  { key: "vento", label: "Vento (rajada)", descricao: "Rajada em km/h dentro da bolinha, só estações que informam rajada" },
  { key: "hidrologia", label: "Rios (nível e cotas)", descricao: "Nível do rio em metros dentro da bolinha, na cor da cota (normal, atenção, alerta, transbordo, extrema)" },
  { key: "vazao", label: "Rios (vazão)", descricao: "Vazão do rio em m³/s dentro da bolinha (estações que informam vazão, como as da ANA); o clique traz nível, cotas e vazão" },
  { key: "temperatura", label: "Temperatura (agora)", descricao: "Temperatura atual em °C dentro da bolinha" },
  { key: "tmax", label: "Temperatura máxima (24 h)", descricao: "Maior temperatura das últimas 24 h" },
  { key: "tmin", label: "Temperatura mínima (24 h)", descricao: "Menor temperatura das últimas 24 h" },
  { key: "umax", label: "Umidade máxima (24 h)", descricao: "Maior umidade relativa das últimas 24 h" },
  { key: "umin", label: "Umidade mínima (24 h)", descricao: "Menor umidade relativa das últimas 24 h" },
  { key: "calor", label: "Mapa de calor da chuva (acumulado)", descricao: "Chuva acumulada por município e REDEC: 7, 15 ou 30 dias, mês cheio ou data; escolha das redes e descarte de estações fora do ar e valores espúrios" },
  { key: "floodhub", label: "Flood Hub (cheias)", descricao: "Situação dos postos do Google Flood Hub: sem cheia, acima do normal, severo, extremo" },
];

const CHAVE = "mapa-modo-estacoes-v1";

export function lerModoSalvo(): ModoMapa {
  try {
    const v = window.localStorage.getItem(CHAVE);
    if (v && MODOS_MAPA.some((m) => m.key === v)) return v as ModoMapa;
  } catch {
    /* navegação privada / armazenamento bloqueado: segue o padrão */
  }
  return "redes";
}

export function salvarModo(modo: ModoMapa): void {
  try {
    window.localStorage.setItem(CHAVE, modo);
  } catch {
    /* ignora */
  }
}
