# Smartwatch

Lê dados do **QCY Watch GT** por Bluetooth, direto do navegador, sem o app da QCY.

Mostra passos, sono, batimentos, oxigênio e estresse por dia, com gráficos. Um botão conecta, pareia e lê tudo. Os dados ficam guardados no navegador do celular (até 120 dias). Só saem dele se você ligar a página ao seu painel, pelo link que o painel gera; as configurações do relógio não mudam.

## Usar no iPhone

1. Publique o repositório no GitHub Pages (Settings > Pages > Deploy from a branch).
2. Instale o app gratuito [Bluefy](https://apps.apple.com/app/id1492822055). O Safari não acessa Bluetooth.
3. Feche o app da QCY e abra o endereço da página no Bluefy.
4. Toque em **Conectar**, escolha o relógio e, na primeira vez, aceite na tela dele.

## Arquivos

- `watch.js`: comunicação com o relógio, sem interface, para reaproveitar em outros sites.
- `history.js`: decodifica o histórico (passos, batimentos, sono, oxigênio e estresse).
- `index.html`: a interface.

Não guarde dados de saúde neste repositório: ele é público.

O protocolo foi entendido a partir do projeto [WatchGT](https://github.com/Mashrafi-Zaman/WatchGT). Projeto independente, sem ligação com a QCY.
