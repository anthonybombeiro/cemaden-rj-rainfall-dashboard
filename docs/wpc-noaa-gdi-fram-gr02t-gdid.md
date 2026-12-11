# Produtos do WPC/NOAA no painel (11/12/2026)

Fonte: https://www.wpc.ncep.noaa.gov/international/ (mesas internacionais do WPC). Imagens GIF/PNG fixas geradas do GFS; sem API. Ferramentas de apoio à previsão, não são previsões oficiais.

| Produto | Rodadas (UTC) | Horas | Endereço das imagens | Legenda |
|---|---|---|---|---|
| GDI (Tropical South America) | 00, 06, 12, 18 | 0–168 h (3 h até 36 h, depois 6 h) | `/international/gdi/tsam_gdi_gfs{HH}f{hhh}.gif` · lista `/international/gdi/loop_gfs{HH}_gdi_tsam_files.txt` | `/international/gdi/GDI_Table.png` |
| GDID (arquivos EGDI, área "NES") | 00, 12 | 0–156 h | `/international/wng/test/EGDI_{HH}NES_{hhh}.PNG` · lista `/international/wng/{HH}/egdi_nes_files.txt` | `/international/wng/figs/legend_gdid.png` |
| FRAM | 00, 12 | 0–156 h | `/international/wng/test/FRONT_{HH}TSA_{hhh}.PNG` · lista `.../front_tsa_files.txt` | `legend_fram.png` |
| GR02T | 00, 12 | 0–156 h | `/international/wng/test/GR02T_{HH}TSA_{hhh}.PNG` · lista `.../gr02t_tsa_files.txt` | `legend_gr02t.png` |

- O nome do arquivo não traz a data: a pasta é sobrescrita a cada rodada. O servidor descobre a rodada pelo `Last-Modified` da imagem +000 h e descarta horas que ainda são da rodada anterior (uma rodada leva até ~1 h para ser gravada).
- Os arquivos do WNG ficam em `/test/`: o caminho pode mudar sem aviso.
- A página do WNG liga o GDID da América do Sul tropical a arquivos "NES" (`egdi_nes`); não existe `egdi_tsa`. TWIN e TROPW não têm imagem para esta área e ficaram de fora.
- O fetch automático (agente web) recebe 403 da NOAA; o navegador e o servidor da HostGator acessam normalmente.

## Implementação
- Backend: `backend/api/wpc_views.py` (`GET /api/imagery/wpc/`, cache 15 min) devolve rodadas e horas por produto. As imagens são baixadas pelo navegador direto da NOAA (`?v=` = instante da gravação, para não usar imagem velha do cache).
- Front: fonte "WPC — convecção e frentes (GFS)" (grupo NOAA) na sub-aba Meteorologia → Previsão numérica (`PrevisaoNumericaPanel.tsx`, `lib/previsaoNumerica.ts`): produto, rodada, hora, animação e sincronia como nos outros modelos, com link para a legenda.
