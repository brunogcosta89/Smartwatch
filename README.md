# Smartwatch

Lê dados do **QCY Watch GT** por Bluetooth, direto do navegador, sem o app da QCY.

Mostra passos, sono, batimentos, oxigênio e estresse por dia, com gráficos. Um botão conecta, pareia e lê tudo. Os dados ficam guardados no navegador do celular (até 120 dias). Só saem dele se você ligar a página ao seu painel, pelo link que o painel gera. A cada conexão, a hora do relógio é acertada pela do celular.

Na aba **Mostrador** dá para montar mostradores (hora, ponteiros, data, passos, batimentos, bateria, anel da meta, textos, cor, degradê ou foto) e enviá-los ao relógio.

## Usar no iPhone

1. Publique o repositório no GitHub Pages (Settings > Pages > Deploy from a branch).
2. Instale o app gratuito [Bluefy](https://apps.apple.com/app/id1492822055). O Safari não acessa Bluetooth.
3. Feche o app da QCY e abra o endereço da página no Bluefy.
4. Toque em **Conectar**, escolha o relógio e, na primeira vez, aceite na tela dele.

## Arquivos

- `watch.js`: comunicação com o relógio, sem interface, para reaproveitar em outros sites.
- `history.js`: decodifica o histórico (passos, batimentos, sono, oxigênio e estresse).
- `face.js`: monta o arquivo de mostrador.
- `mostrador.js`: editor de mostradores.
- `index.html`: a interface.
- `test.mjs`: testes do arquivo e do envio (`node test.mjs`).

Não guarde dados de saúde neste repositório: ele é público.

O protocolo e o formato dos mostradores foram entendidos a partir dos projetos [WatchGT](https://github.com/Mashrafi-Zaman/WatchGT) e [solis-gts](https://github.com/Vyr0-the-dev/solis-gts). Projeto independente, sem ligação com a QCY.
