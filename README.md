# Smartwatch

Lê dados do **QCY Watch GT** por Bluetooth, direto do navegador, sem o app da QCY.

Esta primeira versão é um teste: mostra bateria, firmware, tamanho do mostrador, batimentos ao vivo e o histórico por dia. Pareia com o relógio, não muda configurações e não envia dados para a internet.

## Usar no iPhone

1. Publique o repositório no GitHub Pages (Settings > Pages > Deploy from a branch).
2. Instale o app gratuito [Bluefy](https://apps.apple.com/app/id1492822055). O Safari não acessa Bluetooth.
3. Feche o app da QCY e abra o endereço da página no Bluefy.
4. Toque em **Conectar**, escolha o relógio, toque em **Parear** e aceite na tela dele.

## Arquivos

- `watch.js`: comunicação com o relógio, sem interface, para reaproveitar em outros sites.
- `history.js`: decodifica o histórico (passos, batimentos, sono, oxigênio e estresse).
- `index.html`: página de teste.

Não guarde dados de saúde neste repositório: ele é público.

O protocolo foi entendido a partir do projeto [WatchGT](https://github.com/Mashrafi-Zaman/WatchGT). Projeto independente, sem ligação com a QCY.
