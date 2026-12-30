# Revelação de fotos — Amor por Fotos

Programa para revelar fotos **pelo computador do balcão**: o atendente abre as fotos do cliente (do computador, pendrive ou cartão de memória), escolhe tamanho, produto, cópias e enquadramento, e o programa imprime na hora. Tem também **polaroid com escrita**. **Não tem pagamento**: se quiser, ele mostra o total para cobrar no balcão.

Roda no Windows, numa janela própria do Chrome ou do Edge, sem `npm install` e sem internet depois de instalado. O **totem** (tela touch para o cliente, com envio pelo celular) continua no mesmo programa, guardado para depois — veja o fim deste guia.

## Instalar

1. Baixe a pasta `revelacao` para o computador do balcão (por exemplo em `C:\Revelacao`).
2. Dê dois cliques em **`Iniciar-Revelacao.bat`**.
   - Na primeira vez, se o computador não tiver o Node.js, o atalho baixa uma cópia só para o programa (precisa de internet nessa vez).
   - Abre uma janela preta (o servidor — deixe aberta) e a janela da revelação.
3. Clique em **Painel**, digite o PIN `1234` e abra a aba **Verificação**: ela confere o programa, o navegador, a impressora e o papel de cada tamanho, e diz em uma frase o que fazer com o que não estiver certo.
4. Com a verificação sem itens em vermelho, imprima a **página de teste** (aba Impressora) e faça um pedido de teste. Esses dois testes são a prova de que está tudo funcionando neste computador.

Para abrir sozinho ao ligar o computador: aperte `Win + R`, digite `shell:startup` e coloque ali um atalho do `Iniciar-Revelacao.bat`.

## Como revelar

1. **Abra as fotos**: botão **Abrir fotos** (escolha várias de uma vez), **Abrir pasta** (abre todas as fotos de uma pasta, de um pendrive ou cartão) ou **arraste** fotos e pastas para a janela. As fotos entram na ordem do nome do arquivo.
2. Se quiser, escreva o **nome do cliente** — ele fica gravado no pedido e aparece no Painel.
3. **Tamanho de todas**: clique num tamanho ou produto na barra de cima para aplicar a todas as fotos.
4. **Clique numa foto** para ajustar só ela: tamanho ou produto, posição (arrastando), zoom (barra ou **roda do mouse**), girar, foto inteira, cópias e, na polaroid, a escrita. `Esc` fecha o ajuste.
5. **Revelar fotos** → confere o resumo → **Revelar agora**. Ao terminar, **Fazer novo pedido** limpa a tela para o próximo cliente (os arquivos do computador não são apagados).

O aviso vermelho num cartão quer dizer que a foto tem poucos pixels para aquele tamanho e pode sair sem nitidez.

## Polaroid com escrita

Cada polaroid é um cartão de **7,5 × 10 cm**: moldura de 4,5 mm, foto quadrada de **6,6 × 6,6 cm** e, embaixo, um espaço de cerca de 2 cm para a escrita. Saem **2 por folha 10x15**; corte a folha ao meio.

No ajuste da foto, escolha **Polaroid com escrita** e preencha:

- **Escrita**: até 60 letras. Texto comprido quebra sozinho em duas linhas e diminui até caber. Deixe vazio para uma polaroid sem texto (para escrever à mão depois).
- **Letra**: Manuscrita, Cursiva, Simples ou Clássica — as quatro já vêm no programa e funcionam sem internet.
- **Tamanho da letra**, **cor da letra** e **moldura** (branca, preta ou creme). Na moldura preta a letra passa para branca sozinha.

Cada foto tem a sua escrita; as cópias de uma mesma foto saem com o mesmo texto. Se o número de polaroids for ímpar, um lado da última folha sai em branco (a tela avisa antes de revelar).

## Impressora (Fujifilm ASK-400)

O programa gera cada foto já recortada, em 300 dpi, e tem **dois caminhos de impressão**:

- **Direto pelo Windows** (principal): manda as fotos para a impressora escolhida no painel, usando o papel do driver que tem a medida do tamanho pedido.
- **Pelo navegador** (reserva): se o caminho direto não estiver disponível, a janela de impressão do navegador aparece, com a impressora padrão do Windows.

Em *Configurações → Impressão → Como imprimir* dá para fixar um dos dois, se no seu teste um sair melhor que o outro.

1. Ligue a ASK-400 pelo cabo USB e instale o driver dela (uma vez só).
2. Abra o programa. **Ele procura a ASK-400 e a define como impressora padrão do Windows sozinho** — na janela preta aparece `[impressora] … definida como padrão do Windows`. Para conferir ou trocar: Painel → aba **Impressora** → **Usar esta**. Na mesma aba, **Papel e margens** abre as preferências do driver: escolha o papel carregado (por exemplo `4x6` para 10x15) e deixe **sem margem**.
3. Todos os tamanhos da ASK-400 vêm ativos. Cada rolo só faz os tamanhos da sua largura, então em *Configurações → Tamanhos de foto* desative os que o rolo carregado não faz:

   | Rolo | Tamanhos | Medida (mm) |
   | --- | --- | --- |
   | 6" (152 mm) | 10x15 · 15x15 · 15x20 | 102×152 · 152×152 · 152×203 |
   | 5" (127 mm) | 9x13 · 13x13 · 13x18 | 89×127 · 127×127 · 127×178 |

   Todos os produtos usam o rolo de 6": em folha 10x15, e o calendário em 15x20.

4. Na aba **Impressora** do painel, imprima a **página de teste**: a linha vermelha deve ficar rente às quatro bordas.

Cada folha vai para a impressora como **um trabalho separado** na fila do Windows (“Pedido 0007 10x15 - folha 3 de 38”). Se algo falhar no meio, o programa **para e avisa quantas folhas foram enviadas** — nunca reimprime sozinho — e o pedido fica no Painel como “Parou na impressão”, para reimprimir só o que faltou (o que já foi vem desmarcado). Cada tentativa de impressão fica anotada em `dados\impressao.log`.

Se o pedido tiver tamanhos diferentes, eles saem um tamanho de cada vez. Prefere imprimir por outro programa? Desligue *Imprimir automaticamente* no painel: as fotos prontas ficam em `dados\pedidos\<data>_<número>\`, uma por arquivo, com o tamanho e as cópias no nome (`001_10x15_2x.jpg`).

## Produtos com foto

| Produto | Na folha 10x15 | Como funciona | Preço |
| --- | --- | --- | --- |
| Polaroid com escrita | 2 cartões de 7,5 × 10 cm | uma foto por cartão, com texto | por unidade |
| Ímã 6,5x9 | 2 janelas de 65 × 90 mm | uma foto por janela | por unidade |
| Bolinha de Natal | 2 janelas redondas de cerca de 68 mm | uma foto por janela | por unidade |
| 3x4 com 8 fotos | 8 janelas de 35 × 45 mm | a mesma foto nas 8 | por folha |
| 3x4 + 5x7 | 4 de 35 × 45 mm + 1 de 75 × 100 mm | a mesma foto nas 5 | por folha |
| 5x7 (2 por folha) | 2 janelas de 55 × 75 mm, moldura branca, preta ou creme | uma foto por janela | por unidade |
| Calendário 2027 | folha 15x21: foto de 150 × 108 mm em cima, calendário embaixo | uma foto | por folha |

- **Calendário 2027**: a ASK-400 não tem papel 15x21 (o maior é 15x20), então a folha sai **inteira em papel 15x20, reduzida a 96,7%**, com uns 3 mm de branco de cada lado. Nada do calendário é cortado. Para o ano seguinte, é só mandar o arquivo novo do Photoshop.
- **5x7**: no ajuste da foto, escolha a **cor da moldura** (branca, preta ou creme); cada foto tem a sua.
- **Polaroid, ímã, bolinha e 5x7**: cópias = unidades (para a mesma foto nos dois lados de uma bolinha, peça 2 cópias). O programa junta as unidades de 2 em 2.
- **Fotos 3x4 e calendário**: o enquadramento vale para a folha inteira; cópias = folhas. O cartão do pedido mostra a folha montada.
- Nome, preço e ligar/desligar de cada produto: *Configurações → Produtos com foto*.

Os gabaritos vieram dos arquivos do Photoshop e estão em `public/modelos/` (PNG sem alterações; do calendário foi usada só a camada do calendário, sem a foto de exemplo). A polaroid é desenhada pelo programa.

## Painel

Botão **Painel** na barra de cima (abre em outra janela, sem perder o pedido em andamento) ou `http://localhost:3000/admin`. O PIN inicial é **1234** — troque em *Configurações → Segurança*.

- **Pedidos**: número, cliente, tamanhos, cópias e total de cada pedido; reimprimir; abrir a pasta; apagar.
- **Configurações**: tamanhos, produtos e preços, limite de fotos e cópias, borda branca, textos, PIN.
- **Impressora**: escolher a impressora, papel e margens, página de teste.
- **Verificação**: o que está certo e o que falta resolver.
- **Fechar programa**: encerra a janela e o servidor.

## Se algo não funcionar

| Sintoma | O que conferir |
| --- | --- |
| A janela não abre | A janela preta mostra o motivo. Se disser que a porta já está em uso, o programa já está aberto: o atalho só abre outra janela. |
| Não imprime | Painel → **Verificação** mostra se a impressora está instalada, ligada e com papel para cada tamanho. Se a página de teste não sair por um caminho, troque em *Configurações → Impressão → Como imprimir* e teste de novo. |
| A impressora não para / sai foto repetida | **Antes de religar a impressora, limpe a fila do Windows**: *Configurações → Bluetooth e dispositivos → Impressoras → ASK-400 → Abrir fila de impressão → Impressora → Cancelar todos os documentos*. Senão, ao ligar, ela continua o que ficou na fila. Depois, no Painel → Pedidos → **Reimprimir**, desmarque o que já saiu e reimprima só o que faltou. |
| “A impressora especificada foi excluída” | O Windows está removendo aquela impressora, normalmente porque ficaram documentos presos na fila (e ele recriou a ASK-400 com outro nome, como “(Cópia 1)”). Nada foi impresso. Abra a fila de impressão da ASK-400 e **cancele todos os documentos**; se não sumir, reinicie o computador. Depois, Painel → Impressora → **Atualizar lista** → **Usar esta** na ASK-400 que estiver funcionando. Se já existir outra ASK-400 funcionando, o programa passa a usar ela sozinho. |
| Documento com “Erro” na fila do Windows | O Windows mandou, mas a impressora não imprimiu. Painel → **Verificação** e aba **Impressora** mostram os documentos com erro e o que a impressora avisa (sem papel, tampa aberta…). Se aparecerem **duas ASK-400** (uma “(Copiar 1)”), só uma está ligada na porta USB certa: imprima a página de teste do Windows em cada uma, use a que imprimir (**Usar esta**) e remova a outra no Windows. |
| Sai com margem ou cortado | Papel e “sem margem” nas preferências do driver; medidas do tamanho no painel. |
| Uma foto não abre | Só JPG, PNG e WebP. Fotos HEIC de iPhone: converta antes, ou envie do iPhone já em JPG. |
| A letra da polaroid saiu diferente | As letras ficam na pasta `public/fonts`; se ela foi apagada, baixe a pasta do programa de novo. |

## Totem (para depois)

O mesmo programa tem um modo **totem**: tela touch em tela cheia para o próprio cliente, que envia as fotos do celular pelo QR Code (pelo 4G/5G dele, sem o Wi-Fi da loja) ou por pendrive, monta o pedido e revela. Tudo o que existe no balcão — tamanhos, produtos, polaroid e impressão — vale no totem.

- Para usar: dois cliques em **`Iniciar-Totem.bat`** (ou abra `http://localhost:3000/totem`). Painel: 5 toques seguidos no logo.
- O envio pelo celular usa um **túnel seguro da Cloudflare** (gratuito, sem cadastro), que só é aberto quando a tela do totem é usada — o balcão nunca abre. O `cloudflared` é baixado na primeira vez. Pela internet só existe a página de envio; painel, pedidos e configurações não respondem por ela.
- Sem internet, o QR Code passa a usar o Wi-Fi da loja (cadastre nome e senha no painel para o totem mostrar um QR de Wi-Fi).
- As fotos que o cliente envia são apagadas do totem ao fim do pedido, ao recomeçar e depois de um tempo sem toque (com um celular conectado, a tela de envio espera 3 vezes mais, e o aviso aparece também no celular). As cópias prontas para impressão ficam em `dados\pedidos` pelo prazo de *Configurações → Impressão → Guardar pedidos por* (7 dias, se ninguém mudar), e a página do celular avisa isso.
- Esse túnel gratuito não tem garantia de disponibilidade; para um endereço fixo, use um túnel com conta na Cloudflare apontando para `http://localhost:3001` e informe o endereço em *Configurações → Endereço fixo do QR Code*.

## Para quem for mexer no código

- `server.js` — servidor HTTP em Node puro (sem dependências): sessões, pedidos, painel, impressão, túnel do totem.
- `public/index.html` + `js/totem.js` — a mesma tela em dois modos: balcão em `/` e totem em `/totem` (`MODO` no começo do script). `enviar.html` é a página do celular; `admin.html` o painel. JavaScript sem etapa de build; visual conforme o design system Amor por Fotos (`css/tokens.css`).
- `js/comum.js` — enquadramento, folhas dos produtos e polaroid (`desenharCartao`, `desenharLegenda`). Geometria dos produtos em `PADRAO.modelos` (`server.js`), em pixels de uma folha de 150 × 100 mm a 300 dpi.
- `dados/` — criado ao rodar: `config.json`, `pedidos/` e as fotos temporárias. Não vai para o Git.
- Duas portas: `3000` (telas e rede local) e `3001` (só `127.0.0.1`, usada pelo túnel do totem). Tudo que chega pela 3001 é tratado como “de fora” e só alcança a página de envio.
- `imprimir.ps1` faz a impressão direta (System.Drawing.Printing); o servidor só cai para o navegador quando a falha é anterior ao envio para a impressora.
- `npm test` roda os testes da API (o túnel é simulado por `ferramentas/falso-cloudflared.js`). Variáveis: `TOTEM_PORTA` (padrão 3000), `TOTEM_PORTA_INTERNET`, `TOTEM_DADOS`, `TOTEM_NAVEGADOR`, `TOTEM_CLOUDFLARED`.

Fontes Figtree, Fraunces, Caveat e Dancing Script (licença OFL) e `qrcode-generator` (MIT) estão incluídos na pasta para funcionar sem internet.
