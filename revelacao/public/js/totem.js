/*
 * Tela de revelação. Dois modos na mesma página:
 *   balcão (/)      — o atendente abre as fotos do computador, monta o pedido e revela;
 *   totem  (/totem) — o cliente envia do celular pelo QR Code (início → enviar → escolher → revelar).
 */
import {
  $, $$, el, api, brl, plural, ocupar, carregarImagem, prepararFoto, enviarFoto, novoAjuste, dimsGiradas, ehPaisagem,
  moldura, limitarAjuste, dpiEfetivo, pintarPrevia, renderizarImpressao, qrSvg, textoWifi,
  formatoDoModelo, dividirEmFolhas, renderizarFolha, pintarFolha,
  carregarLetras, novaLegenda, LETRAS, CORES_LETRA, MOLDURAS, TAMANHOS_LETRA, focarJanela, acertarFundo,
} from './comum.js';
import { icone, aplicarIcones } from './icones.js';
import { imprimirPedido } from './imprimir.js';

const DPI_MINIMO = 110; // abaixo disso a foto sai visivelmente sem nitidez
const MODO = location.pathname.replace(/\/+$/, '') === '/totem' ? 'totem' : 'computador';
const BALCAO = MODO === 'computador';
const LARG_CARTAO = BALCAO ? 320 : 420; // px da prévia em cada cartão
document.documentElement.dataset.modo = MODO;
const app = $('#app');
const modais = $('#modais');

const E = {
  cfg: null,
  tela: 'inicio',
  sessao: null, // { id, urlEnvio }
  fotos: [], // { id, nome, w, h, mini, formato, copias, ...ajuste }
  borda: false,
  formato: null, // tamanho aplicado às fotos novas
  lendoLocal: null, // { feitas, total, enviando } enquanto lê o pendrive
  aCaminho: new Set(), // fotos já enviadas por este computador que ainda não apareceram na tela
  removidas: new Set(), // fotos retiradas do pedido: nunca voltam, mesmo que uma consulta antiga as traga
  ocupado: false,
  cancelar: false, // pediram para cancelar enquanto o pedido é preparado
  ultimoToque: Date.now(),
};

/* ───────────── utilidades ───────────── */

const formatoDe = (foto) => E.cfg.formatos.find((f) => f.id === foto.formato) || E.cfg.formatos[0];
// borda branca só existe em foto comum; nos produtos com gabarito quem manda é a janela
const bordaDe = (foto) => (E.borda && E.cfg.permitirBorda && !formatoDe(foto).modelo ? E.cfg.bordaMm : 0);
const urlOriginal = (foto) => `/api/sessoes/${E.sessao.id}/fotos/${foto.id}`;
const urlMini = (foto) => `${urlOriginal(foto)}/mini`;
const tocou = () => (E.ultimoToque = Date.now());

function ajustarLimites(foto) {
  const m = moldura(formatoDe(foto), foto, bordaDe(foto));
  limitarAjuste(foto, m.util[0], m.util[1]);
  return m;
}

function irPara(tela) {
  E.tela = tela;
  app.dataset.tela = tela;
  for (const s of $$('.tela', app)) s.classList.toggle('ativa', s.dataset.tela === tela);
  const ordem = ['fotos', 'pedido', 'imprimindo'];
  for (const li of $$('.etapas li')) {
    const i = ordem.indexOf(li.dataset.etapa);
    const atual = ordem.indexOf(tela);
    li.classList.toggle('atual', i === atual);
    li.classList.toggle('feita', atual > i);
  }
  tocou();
}

function abrirModal(conteudo, { classe = '', fecharFora = false, comEsc = fecharFora, aoFechar } = {}) {
  const caixa = el('div', { class: `modal-caixa ${classe}` }, conteudo);
  const fundo = el('div', { class: 'modal' }, caixa);
  let aberto = true;
  const fechar = () => {
    if (!aberto) return;
    aberto = false;
    fundo.remove();
    soltarFoco();
    if (aoFechar) aoFechar();
  };
  if (fecharFora) fundo.addEventListener('pointerdown', (e) => e.target === fundo && fechar());
  modais.append(fundo);
  const soltarFoco = focarJanela(caixa, comEsc ? fechar : null);
  return { fechar, caixa };
}

function fecharModais() {
  modais.replaceChildren();
  acertarFundo();
}

function botao(rotulo, { variante = '', iconeNome, iconeFim, classe = '', onclick, ...resto } = {}) {
  return el(
    'button',
    { type: 'button', class: `af-btn ${variante ? `af-btn-${variante}` : ''} ${classe}`, onclick, ...resto },
    iconeNome && icone(iconeNome),
    rotulo && el('span', {}, rotulo),
    iconeFim && icone(iconeFim),
  );
}

function aviso(titulo, texto, acoes = [['Entendi', null]]) {
  const m = abrirModal(
    el(
      'div',
      { class: 'aviso' },
      el('h2', { class: 't-title' }, titulo),
      el('p', { class: 't-lead' }, texto),
      el(
        'div',
        { class: 'modal-acoes' },
        acoes.map(([rotulo, fn], i) =>
          botao(rotulo, {
            variante: i === acoes.length - 1 ? 'primary' : '',
            classe: 'btn-lg',
            onclick: () => {
              m.fechar();
              if (fn) fn();
            },
          }),
        ),
      ),
    ),
    // Esc só vale quando a primeira escolha é desistir ou só fechar o aviso
    { comEsc: !acoes[0][1] },
  );
  return m;
}

/** Seletor de quantidade: − n + */
function passo(valor, min, max, aoMudar) {
  const num = el('output', { class: 'passo-valor' }, String(valor));
  const menos = botao('', { iconeNome: 'menos', classe: 'passo-btn', 'aria-label': 'Menos uma cópia' });
  const mais = botao('', { iconeNome: 'mais', classe: 'passo-btn', 'aria-label': 'Mais uma cópia' });
  const definir = (v, avisar = true) => {
    valor = Math.min(max, Math.max(min, v));
    num.textContent = String(valor);
    menos.disabled = valor <= min;
    mais.disabled = valor >= max;
    if (avisar) aoMudar(valor);
  };
  menos.addEventListener('click', () => definir(valor - 1));
  mais.addEventListener('click', () => definir(valor + 1));
  definir(valor, false);
  const raiz = el('div', { class: 'passo' }, menos, num, mais);
  raiz.definir = (v) => definir(v, false);
  return raiz;
}

/* ───────────── configuração e início ───────────── */

async function carregarConfig() {
  // só vira E.cfg no fim: duas cargas ao mesmo tempo (abrir e já tocar em começar) não se misturam
  const cfg = await api(BALCAO ? '/api/config' : '/api/config?modo=totem');
  document.title = `${cfg.loja} — ${BALCAO ? 'Revelação' : 'Totem'}`;
  $('#chamada').textContent = cfg.chamada;
  for (const img of $$('.inicio-logo, .topo-logo')) img.alt = cfg.loja;
  await carregarLetras();
  // ímã, bolinha de Natal…: cada modelo vira um "tamanho" cuja moldura é uma janela do gabarito
  const modelos = (cfg.modelos || []).map(formatoDoModelo);
  cfg.formatos = [...cfg.formatos, ...modelos];
  // as máscaras das fotos de documento já ficam carregadas para a prévia da folha nos cartões
  await Promise.all(modelos.filter((f) => f.modelo.repetir).map(async (f) => (f.mascara = await carregarImagem(`/modelos/${f.modelo.arquivo}`).catch(() => null))));
  E.cfg = cfg;
  E.formato = E.cfg.formatos[0].id;
  $('#rotulo-tamanhos').textContent = modelos.length ? 'Tamanho ou produto de todas' : 'Tamanho de todas';
  $('#bloco-pendrive').hidden = !E.cfg.pendrive;
  $('#bloco-borda').hidden = !E.cfg.permitirBorda || !(E.cfg.bordaMm > 0);
  $('#bloco-tamanhos').hidden = E.cfg.formatos.length < 2;
}

const LARGURAS_CHIPS = 'revelacao-chips'; // larguras dos botões de tamanho da última vez, para reservar o lugar

/** Mostra a mesa vazia do balcão antes de qualquer resposta do servidor. */
function mostrarMesa() {
  $('#cancelar').textContent = 'Novo pedido';
  $('#dica-pedido').textContent = 'Clique em uma foto para ajustar o enquadramento, o tamanho ou a escrita. Role o mouse sobre a foto para dar zoom.';
  if (!E.cfg) {
    let larguras = [82, 81, 83, 79, 80, 74, 108, 155, 155, 109, 184, 157, 157];
    try {
      larguras = JSON.parse(localStorage.getItem(LARGURAS_CHIPS)) || larguras;
    } catch {}
    $('#chips-tamanho').replaceChildren(...larguras.map((l) => el('span', { class: 'af-chip osso', 'aria-hidden': 'true', style: `width:${Number(l)}px` })));
  }
  $('#pedido-vazio').hidden = false;
  $('#resumo-linha').textContent = '0 fotos · 0 cópias';
  $('#revelar').disabled = true;
  irPara('pedido');
}

/** Começa um pedido. O botão que abre as fotos mostra "Abrindo…" até o programa responder. */
function comecar() {
  if (E.sessao || E.ocupado) return;
  if (BALCAO) mostrarMesa();
  const botoes = BALCAO ? $$('[data-abre^="abrir-"]') : [$('#comecar')];
  const pronto = abrirPedido();
  for (const b of botoes) ocupar(b, b.classList.contains('af-btn-primary') ? 'Abrindo…' : '', () => pronto);
  return pronto;
}

async function abrirPedido() {
  E.ocupado = true;
  try {
    await carregarConfig();
    E.sessao = await api(`/api/sessoes${BALCAO ? '?modo=computador' : ''}`, { metodo: 'POST' });
    E.fotos = [];
    E.aCaminho.clear();
    E.removidas.clear();
    ultimaSessao = { conectado: false, pendentes: 0, fotos: [] };
    E.borda = false;
    $('#borda').checked = false;
    $('#grade-minis').replaceChildren();
    atualizarGaleria();
    if (BALCAO) {
      montarPedido();
      try {
        localStorage.setItem(LARGURAS_CHIPS, JSON.stringify($$('#chips-tamanho .af-chip').map((c) => Math.ceil(c.getBoundingClientRect().width))));
      } catch {}
    } else {
      montarEnvio();
      irPara('fotos');
    }
    sondar();
  } catch (e) {
    aviso(BALCAO ? 'O programa não respondeu' : 'O totem não respondeu', `${e.message} ${BALCAO ? 'Confira se a janela preta do programa está aberta.' : 'Chame um atendente.'}`, [['Tentar de novo', comecar]]);
  } finally {
    E.ocupado = false;
  }
}

/** Desenha o QR Code de envio. É refeito sozinho se o endereço mudar (túnel conectou ou caiu). */
function montarEnvio() {
  const temRede = !!E.sessao.urlEnvio;
  const internet = temRede && E.sessao.viaInternet;
  $('.envio-qr').hidden = !temRede;
  $('#sem-rede').hidden = temRede;
  if (temRede) $('#qr-envio').innerHTML = qrSvg(E.sessao.urlEnvio);
  const w = E.cfg.wifi;
  // pela internet o cliente usa o próprio 4G/5G; o Wi-Fi da loja só entra quando o QR é da rede local
  const temWifi = temRede && !internet && !!w.ssid;
  $('#envio-rede').textContent = !temRede ? '' : internet ? 'Funciona com a internet do seu celular (4G, 5G ou Wi-Fi).' : temWifi ? '' : 'Seu celular precisa estar no Wi-Fi da loja.';
  $('#bloco-wifi').hidden = !temWifi;
  if (temWifi) {
    $('#qr-wifi').innerHTML = qrSvg(textoWifi(w));
    $('#wifi-nome').textContent = w.ssid;
  }
}

async function reiniciar() {
  const antiga = E.sessao;
  E.sessao = null;
  E.fotos = [];
  E.lendoLocal = null;
  E.ocupado = false;
  clearTimeout(reiniciar.volta);
  fecharModais();
  $('#grade-minis').replaceChildren();
  $('#grade-cartoes').replaceChildren();
  if (antiga) api(`/api/sessoes/${antiga.id}`, { metodo: 'DELETE' }).catch(() => {});
  if (BALCAO) {
    // no balcão não há tela de início: já abre um pedido novo, vazio
    $('#cliente').value = '';
    return comecar();
  }
  irPara('inicio');
  carregarConfig().catch(() => {});
}

/* ───────────── etapa 1: receber fotos ───────────── */

async function sondar() {
  const minha = E.sessao;
  while (E.sessao === minha && minha) {
    await receberNovas(minha);
    await new Promise((r) => setTimeout(r, 1200));
  }
}

/** Traz para a tela as fotos que já chegaram. Uma consulta por vez, para nenhuma foto entrar repetida. */
let consulta = null;
const receberNovas = (minha) => (consulta = consulta || consultarSessao(minha).finally(() => (consulta = null)));

async function consultarSessao(minha) {
  try {
    const s = await api(`/api/sessoes/${minha.id}`);
    if (E.sessao !== minha) return;
    if (s.urlEnvio !== minha.urlEnvio || s.viaInternet !== minha.viaInternet) {
      minha.urlEnvio = s.urlEnvio;
      minha.viaInternet = s.viaInternet;
      montarEnvio();
    }
    s.fotos = s.fotos.filter((f) => !E.removidas.has(f.id));
    const conhecidas = new Set(E.fotos.map((f) => f.id));
    const novas = s.fotos.filter((f) => !conhecidas.has(f.id));
    if (novas.length) atualizarGaleria(s);
    for (const n of novas) {
      const mini = await carregarImagem(`/api/sessoes/${minha.id}/fotos/${n.id}/mini`).catch(() => null);
      if (!mini || E.sessao !== minha) continue;
      const foto = { ...n, mini, w: n.w || mini.naturalWidth, h: n.h || mini.naturalHeight, formato: E.formato, copias: 1, legenda: novaLegenda(), ...novoAjuste() };
      ajustarLimites(foto);
      E.fotos.push(foto);
      E.aCaminho.delete(foto.id);
      adicionarMini(foto);
      if (E.tela === 'pedido') encaixar('#grade-cartoes', cartao(foto));
    }
    if (E.sessao !== minha) return;
    const respondeu = s.continuou && s.continuou !== minha.continuou; // "Continuar" no celular
    minha.continuou = s.continuou;
    if (novas.length || s.pendentes || respondeu) {
      tocou();
      if (perguntaAberta) perguntaAberta.continuar();
    }
    atualizarGaleria(s);
    if (novas.length && E.tela === 'pedido') atualizarResumo();
  } catch (e) {
    if (e.status === 404 && E.sessao === minha) reiniciar();
  }
}

/** Quantas fotos ainda não entraram no pedido: sendo lidas aqui, a caminho ou vindo do celular. */
function quantasFaltam() {
  const naTela = new Set(E.fotos.map((f) => f.id));
  const lendo = E.lendoLocal ? E.lendoLocal.total - E.lendoLocal.feitas : 0;
  const prontas = ultimaSessao.fotos.filter((f) => !naTela.has(f.id) && !E.aCaminho.has(f.id) && !E.removidas.has(f.id)).length;
  // no balcão tudo é lido aqui; no totem, a foto do pendrive que está subindo já foi contada
  const chegando = BALCAO ? 0 : Math.max(0, ultimaSessao.pendentes - (E.lendoLocal?.enviando ? 1 : 0));
  return lendo + E.aCaminho.size + prontas + chegando;
}

/** Um quadro vazio, do tamanho certo, para cada foto que ainda está chegando. */
function reservarQuadros() {
  const faltam = Math.min(quantasFaltam(), Math.max(0, E.cfg.maxFotos - E.fotos.length));
  for (const [grade, criar] of [
    ['#grade-minis', () => el('div', { class: 'mini osso', 'aria-hidden': 'true' })],
    ['#grade-cartoes', () => el('div', { class: 'cartao osso', 'aria-hidden': 'true' }, el('div', { class: 'cartao-foto' }), el('div', { class: 'cartao-acoes' }))],
  ]) {
    const ossos = $$('.osso', $(grade));
    for (const sobra of ossos.slice(faltam)) sobra.remove();
    for (let i = ossos.length; i < faltam; i++) $(grade).append(criar());
  }
}
/** Põe a foto no lugar do primeiro quadro reservado. */
function encaixar(grade, bloco) {
  const osso = $('.osso', $(grade));
  if (osso) osso.replaceWith(bloco);
  else $(grade).append(bloco);
}

function adicionarMini(foto) {
  const tile = el(
    'div',
    { class: 'mini', 'data-id': foto.id },
    el('img', { src: urlMini(foto), alt: foto.nome, draggable: 'false' }),
    botao('', { iconeNome: 'fechar', classe: 'mini-x', 'aria-label': `Remover ${foto.nome}`, onclick: () => removerFoto(foto) }),
  );
  encaixar('#grade-minis', tile);
}

/** A pessoa já mexeu nesta foto? (enquadramento, giro, papel ou escrita) */
function temAjuste(foto) {
  const novo = novoAjuste();
  return !!foto.legenda?.texto?.trim() || Object.keys(novo).some((k) => foto[k] !== novo[k]);
}

function removerFoto(foto) {
  if (foto.removendo) return;
  if (!temAjuste(foto)) return tirarFoto(foto);
  aviso('Remover esta foto?', `Você já ajustou “${foto.nome}”. O ajuste${foto.legenda?.texto?.trim() ? ' e a escrita se perdem' : ' se perde'}.`, [
    ['Manter', null],
    ['Remover', () => tirarFoto(foto)],
  ]);
}

/** Cobre a foto com "Removendo…" (ou descobre) onde ela estiver aparecendo. */
function cobrirFoto(foto) {
  for (const [bloco, onde] of [[$(`.mini[data-id="${foto.id}"]`), null], [foto.cartao, '.cartao-foto']]) {
    if (!bloco) continue;
    $('.veu', bloco)?.remove();
    bloco.inert = !!foto.removendo;
    if (foto.removendo) (onde ? $(onde, bloco) : bloco).append(el('span', { class: 'veu' }, 'Removendo…'));
  }
}

/** Só sai da tela depois que o servidor confirma: se falhar, a foto continua no pedido. */
async function tirarFoto(foto) {
  const minha = E.sessao;
  if (!minha || foto.removendo) return;
  const bloco = document.activeElement?.closest('.mini, .cartao'); // para devolver o foco à foto vizinha
  const vizinha = bloco && [bloco.nextElementSibling, bloco.previousElementSibling].find((x) => x && !x.classList.contains('osso'));
  foto.removendo = true;
  cobrirFoto(foto);
  try {
    await api(urlOriginal(foto), { metodo: 'DELETE' });
  } catch (e) {
    if (E.sessao !== minha) return;
    foto.removendo = false;
    cobrirFoto(foto);
    aviso('Não consegui remover a foto', `${e.message} Ela continua no pedido.`);
    return;
  }
  if (E.sessao !== minha) return;
  E.removidas.add(foto.id);
  E.fotos = E.fotos.filter((f) => f !== foto);
  $(`.mini[data-id="${foto.id}"]`)?.remove();
  foto.cartao?.remove();
  atualizarGaleria();
  atualizarResumo();
  if (vizinha?.isConnected) $('.mini-x, .cartao-lixo', vizinha)?.focus();
  if (!E.fotos.length && E.tela === 'pedido' && !BALCAO) irPara('fotos');
}

let ultimaSessao = { conectado: false, pendentes: 0, fotos: [] };
let aoReceber = null; // quem quer saber quando muda o que falta chegar
function atualizarGaleria(s) {
  if (s) ultimaSessao = s;
  const n = E.fotos.length;
  $('#conta-fotos').textContent = n ? String(n) : '';
  const faltam = quantasFaltam();
  $('#galeria-vazia').hidden = n > 0 || faltam > 0;
  $('#continuar').disabled = n === 0;
  const cheio = n >= E.cfg.maxFotos;
  $('#info-fotos').textContent = cheio
    ? `Você chegou ao limite de ${E.cfg.maxFotos} fotos por pedido.`
    : n
      ? `${plural(n, 'foto pronta', 'fotos prontas')}. Envie mais ou continue.`
      : 'Envie ao menos uma foto para continuar.';
  const st = $('#status-envio');
  let texto = '';
  let vivo = false;
  if (E.lendoLocal) {
    texto = `Lendo fotos do pendrive… ${E.lendoLocal.feitas} de ${E.lendoLocal.total}`;
    vivo = true;
  } else if (ultimaSessao.pendentes) {
    texto = `Recebendo ${plural(ultimaSessao.pendentes, 'foto', 'fotos')}…`;
    vivo = true;
  } else if (ultimaSessao.conectado) texto = 'Celular conectado';
  else if (E.sessao?.urlEnvio) texto = 'Aguardando seu celular';
  st.textContent = texto;
  st.classList.toggle('vivo', vivo);
  st.classList.toggle('ok', !vivo && ultimaSessao.conectado);
  // na montagem do pedido o andamento aparece na barra de baixo
  $('#status-pedido').textContent = E.lendoLocal
    ? `Abrindo fotos… ${E.lendoLocal.feitas} de ${E.lendoLocal.total}`
    : faltam
      ? BALCAO
        ? 'Preparando as últimas fotos…'
        : `Recebendo ${plural(faltam, 'foto', 'fotos')}…`
      : '';
  $('#pedido-vazio').hidden = !BALCAO || n > 0 || faltam > 0;
  reservarQuadros();
  if (aoReceber) aoReceber();
}

const EXTENSOES_FOTO = /\.(jpe?g|png|webp|heic|heif|bmp|gif|avif)$/i;

/** Abre arquivos escolhidos ou arrastados: só imagens, na ordem do nome (1, 2, 10…). */
function abrirArquivos(lista) {
  const fotos = [...lista]
    .filter((a) => (a.type || '').startsWith('image/') || EXTENSOES_FOTO.test(a.name || ''))
    .sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, 'pt-BR', { numeric: true }));
  if (!fotos.length) {
    if (lista.length) aviso('Nenhuma foto aqui', 'Não encontrei fotos (JPG, PNG ou WebP) no que foi aberto.');
    return;
  }
  if (E.lendoLocal) return aviso('Ainda abrindo fotos', 'Espere terminar de abrir as fotos anteriores e tente de novo.');
  lerPendrive(fotos);
}

/** Lê o que foi arrastado para a janela, entrando nas pastas. */
async function arquivosSoltos(dt) {
  // as entradas precisam ser pegas antes de qualquer await, enquanto o evento ainda vale
  const entradas = [...(dt.items || [])].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (!entradas.length) return [...(dt.files || [])];
  const saida = [];
  const ler = async (ent) => {
    if (ent.isFile) saida.push(await new Promise((ok, falha) => ent.file(ok, falha)));
    else if (ent.isDirectory) {
      const leitor = ent.createReader();
      for (;;) {
        const lote = await new Promise((ok, falha) => leitor.readEntries(ok, falha));
        if (!lote.length) break;
        for (const x of lote) await ler(x);
      }
    }
  };
  for (const ent of entradas) await ler(ent).catch(() => {});
  return saida;
}

async function lerPendrive(arquivos) {
  if (!arquivos.length || !E.sessao) return;
  const minha = E.sessao;
  E.lendoLocal = { feitas: 0, total: arquivos.length };
  let falhas = 0;
  let limite = null;
  atualizarGaleria();
  for (const arq of arquivos) {
    if (E.sessao !== minha) return;
    tocou();
    try {
      const pronta = await prepararFoto(arq);
      URL.revokeObjectURL(pronta.miniUrl);
      if (E.sessao !== minha) return;
      E.lendoLocal.enviando = true;
      const id = await enviarFoto(minha.id, arq.name, pronta);
      if (E.sessao !== minha) return;
      if (!E.fotos.some((f) => f.id === id)) E.aCaminho.add(id);
    } catch (e) {
      if (E.sessao !== minha) return;
      if (e.status === 409) {
        limite = e.message;
        break;
      }
      falhas++;
    }
    E.lendoLocal.enviando = false;
    E.lendoLocal.feitas++;
    atualizarGaleria();
  }
  if (E.sessao !== minha) return;
  E.lendoLocal = null;
  atualizarGaleria();
  if (limite) aviso('Limite de fotos', limite);
  else if (falhas) aviso('Algumas fotos ficaram de fora', `${plural(falhas, 'arquivo não pôde ser aberto', 'arquivos não puderam ser abertos')}. Só aceitamos fotos JPG, PNG ou WebP.`);
}

/* ───────────── etapa 2: montar o pedido ───────────── */

function precoTexto(f) {
  return E.cfg.mostrarPrecos && f.preco > 0 ? brl(f.preco) : '';
}

function chipsTamanho(alvo, atualId, aoEscolher) {
  alvo.replaceChildren(
    ...E.cfg.formatos.map((f) =>
      el(
        'button',
        { type: 'button', class: 'af-chip', 'aria-pressed': String(f.id === atualId), onclick: () => aoEscolher(f) },
        el('span', {}, f.nome),
        precoTexto(f) && el('span', { class: 'af-chip-count' }, precoTexto(f)),
      ),
    ),
  );
}

function montarPedido() {
  const ids = new Set(E.fotos.map((f) => f.formato));
  chipsTamanho($('#chips-tamanho'), ids.size === 1 ? [...ids][0] : null, (f) => {
    E.formato = f.id;
    for (const foto of E.fotos) {
      foto.formato = f.id;
      ajustarLimites(foto);
    }
    montarPedido();
  });
  $('#grade-cartoes').replaceChildren(...E.fotos.map(cartao));
  reservarQuadros();
  atualizarResumo();
}

function cartao(foto) {
  const canvas = el('canvas', { class: 'cartao-canvas' });
  const selo = el('span', { class: 'af-badge cartao-tamanho' });
  const alerta = el('span', { class: 'cartao-alerta', title: 'Baixa resolução' }, icone('alerta'));
  const foto_ = el('button', { type: 'button', class: 'cartao-foto', 'aria-label': `Ajustar ${foto.nome}`, onclick: () => abrirEditor(foto) }, canvas, selo, alerta);
  const qtd = passo(foto.copias, 1, E.cfg.maxCopias, (v) => {
    foto.copias = v;
    atualizarResumo();
  });
  const raiz = el(
    'article',
    { class: 'cartao' },
    foto_,
    el('div', { class: 'cartao-acoes' }, qtd, botao('', { iconeNome: 'lixo', classe: 'cartao-lixo', 'aria-label': `Remover ${foto.nome}`, onclick: () => removerFoto(foto) })),
  );
  foto.cartao = raiz;
  foto.pintarCartao = () => {
    const f = formatoDe(foto);
    // foto de documento: o cartão mostra a folha inteira, com a mesma foto em todas as janelas
    if (f.modelo?.repetir) pintarFolha(canvas, f.modelo, f.mascara, f.modelo.janelas.map(() => ({ img: foto.mini, foto })), 520);
    else pintarPrevia(canvas, foto.mini, foto, f, bordaDe(foto), LARG_CARTAO);
    selo.textContent = f.nome;
    selo.hidden = E.cfg.formatos.length < 2;
    alerta.hidden = dpiEfetivo(foto, f, bordaDe(foto)) >= DPI_MINIMO;
    qtd.definir(foto.copias);
  };
  foto.pintarCartao();
  if (foto.removendo) cobrirFoto(foto);
  return raiz;
}

function atualizarResumo() {
  const copias = E.fotos.reduce((s, f) => s + f.copias, 0);
  $('#resumo-linha').textContent = `${plural(E.fotos.length, 'foto', 'fotos')} · ${plural(copias, 'cópia', 'cópias')}`;
  const total = E.fotos.reduce((s, f) => s + f.copias * formatoDe(f).preco, 0);
  const comPreco = E.cfg.mostrarPrecos && total > 0;
  $('#resumo-total').textContent = comPreco ? brl(total) : '';
  $('#resumo-total').hidden = !comPreco;
  $('#revelar').disabled = !E.fotos.length;
  $('#pedido-vazio').hidden = !BALCAO || E.fotos.length > 0 || quantasFaltam() > 0;
}

/* — editor de enquadramento — */

function abrirEditor(foto) {
  let img = foto.mini;
  let aberto = true;
  const canvas = el('canvas', { class: 'editor-canvas' });
  const palco = el('div', { class: 'editor-palco' }, canvas);
  const alerta = el('p', { class: 'editor-alerta' }, icone('alerta'), el('span', {}, 'Esta foto tem poucos pixels para este tamanho e pode sair sem nitidez.'));
  const chips = el('div', { class: 'chips' });
  const modoPreencher = el('button', { type: 'button', class: 'af-chip' }, 'Preencher o papel');
  const modoInteira = el('button', { type: 'button', class: 'af-chip' }, 'Foto inteira');
  const zoom = el('input', { type: 'range', min: '1', max: '3', step: '0.01', class: 'zoom', 'aria-label': 'Zoom' });
  const qtd = passo(foto.copias, 1, E.cfg.maxCopias, (v) => (foto.copias = v));

  function pintar() {
    if (!aberto) return;
    const f = formatoDe(foto);
    const m = ajustarLimites(foto);
    const cs = getComputedStyle(palco);
    const livreW = palco.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const livreH = palco.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (livreW <= 0 || livreH <= 0) return;
    const escala = Math.min(livreW / m.largura, livreH / m.altura);
    const cssW = Math.floor(m.largura * escala);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${Math.floor(m.altura * escala)}px`;
    pintarPrevia(canvas, img, foto, f, bordaDe(foto), Math.min(1800, cssW * (window.devicePixelRatio || 1)));
    canvas.classList.toggle('arrastavel', foto.modo === 'preencher');
    alerta.hidden = dpiEfetivo(foto, f, bordaDe(foto)) >= DPI_MINIMO;
    modoPreencher.setAttribute('aria-pressed', String(foto.modo === 'preencher'));
    modoInteira.setAttribute('aria-pressed', String(foto.modo === 'inteira'));
    zoom.value = String(foto.zoom);
    zoom.disabled = foto.modo === 'inteira';
    botaoPapel.hidden = f.deitadaFixa != null; // a janela do gabarito tem orientação fixa
    dicaFolha.hidden = !f.modelo?.repetir || f.modelo.janelas.length < 2;
    if (f.modelo?.repetir) dicaFolha.textContent = `A mesma foto sai nas ${f.modelo.janelas.length} janelas da folha. Ajuste aqui uma vez só.`;
    modoPreencher.textContent = f.modelo ? 'Preencher a janela' : 'Preencher o papel';
    escrita.hidden = !f.polaroid;
    grupoMoldura.hidden = !f.cartao;
    if (f.cartao) marcarEscrita();
    chipsTamanho(chips, foto.formato, (novo) => {
      foto.formato = novo.id;
      pintar();
    });
  }

  // arrastar com um dedo, pinça com dois
  const dedos = new Map();
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  canvas.addEventListener('pointermove', (e) => {
    const antes = dedos.get(e.pointerId);
    if (!antes || foto.modo !== 'preencher') return;
    const agora = { x: e.clientX, y: e.clientY };
    if (dedos.size === 1) {
      const m = moldura(formatoDe(foto), foto, bordaDe(foto));
      const pxMm = canvas.clientWidth / m.largura;
      const [ew, eh] = dimsGiradas(foto.w, foto.h, foto.giro);
      const s = Math.max((m.util[0] * pxMm) / ew, (m.util[1] * pxMm) / eh) * foto.zoom;
      foto.cx -= (agora.x - antes.x) / (s * ew);
      foto.cy -= (agora.y - antes.y) / (s * eh);
    } else if (dedos.size === 2) {
      const outro = [...dedos.entries()].find(([id]) => id !== e.pointerId)[1];
      const d0 = Math.hypot(antes.x - outro.x, antes.y - outro.y);
      const d1 = Math.hypot(agora.x - outro.x, agora.y - outro.y);
      if (d0 > 0) foto.zoom *= d1 / d0;
    }
    dedos.set(e.pointerId, agora);
    pintar();
  });
  for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, (e) => dedos.delete(e.pointerId));
  // roda do mouse = zoom
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (foto.modo !== 'preencher') return;
      e.preventDefault();
      foto.zoom *= e.deltaY < 0 ? 1.08 : 1 / 1.08;
      pintar();
    },
    { passive: false },
  );

  zoom.addEventListener('input', () => {
    foto.zoom = Number(zoom.value);
    pintar();
  });
  modoPreencher.addEventListener('click', () => {
    foto.modo = 'preencher';
    pintar();
  });
  modoInteira.addEventListener('click', () => {
    foto.modo = 'inteira';
    pintar();
  });

  // — escrita da polaroid —
  foto.legenda = foto.legenda || novaLegenda();
  const leg = foto.legenda;
  const campoTexto = el('input', { type: 'text', class: 'campo-texto', maxlength: '60', placeholder: 'Escreva uma mensagem (opcional)', value: leg.texto, 'aria-label': 'Texto da polaroid' });
  campoTexto.addEventListener('input', () => {
    leg.texto = campoTexto.value;
    pintar();
  });
  const opcao = (rotulo, aoEscolher, extra = {}) => el('button', { type: 'button', class: 'af-chip', onclick: () => { aoEscolher(); pintar(); }, ...extra }, rotulo);
  const chipsLetra = LETRAS.map((l) => opcao(l.nome, () => (leg.letra = l.id), { class: 'af-chip letra', style: `font-family:${l.familia};font-weight:${l.peso}`, 'data-v': l.id }));
  const chipsTamLetra = TAMANHOS_LETRA.map(([id, nome]) => opcao(nome, () => (leg.tamanho = id), { 'data-v': id }));
  const amostra = (cor, nome, aoEscolher) => el('button', { type: 'button', class: 'amostra', title: nome, 'aria-label': nome, style: `background:${cor}`, 'data-v': cor, onclick: () => { aoEscolher(); pintar(); } });
  const chipsCor = CORES_LETRA.map(([cor, nome]) => amostra(cor, nome, () => (leg.cor = cor)));
  const chipsMoldura = MOLDURAS.map(([cor, nome]) =>
    amostra(cor, `Moldura ${nome.toLowerCase()}`, () => {
      // moldura escura com letra preta não aparece: troca para branca (e o contrário)
      if (cor === '#1d1d1d' && leg.cor === '#1d2b2a') leg.cor = '#ffffff';
      if (cor !== '#1d1d1d' && leg.cor === '#ffffff') leg.cor = '#1d2b2a';
      leg.moldura = cor;
    }),
  );
  const marcar = (lista, valor) => lista.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === valor)));
  function marcarEscrita() {
    marcar(chipsLetra, leg.letra);
    marcar(chipsTamLetra, leg.tamanho);
    marcar(chipsCor, leg.cor);
    marcar(chipsMoldura, leg.moldura);
  }

  const dicaFolha = el('p', { class: 'pequeno' });
  const botaoPapel = botao('Papel em pé ou deitado', {
    iconeNome: 'trocar',
    onclick: () => {
      foto.paisagem = !ehPaisagem(foto);
      pintar();
    },
  });
  const grupo = (rotulo, ...filhos) => el('div', { class: 'editor-grupo' }, el('span', { class: 'rotulo' }, rotulo), ...filhos);
  const escrita = el(
    'div',
    { class: 'escrita' },
    grupo('Escrita da polaroid', campoTexto),
    grupo('Letra', el('div', { class: 'chips' }, chipsLetra)),
    grupo('Tamanho da letra', el('div', { class: 'chips' }, chipsTamLetra)),
    grupo('Cor da letra', el('div', { class: 'chips' }, chipsCor)),
  );
  // moldura colorida: polaroid e 5x7
  const grupoMoldura = el('div', { class: 'escrita' }, grupo('Cor da moldura', el('div', { class: 'chips' }, chipsMoldura)));
  const painel = el(
    'div',
    { class: 'editor-painel' },
    el('h2', { class: 't-heading' }, 'Ajustar foto'),
    E.cfg.formatos.length > 1 && grupo(E.cfg.formatos.some((f) => f.modelo) ? 'Tamanho ou produto' : 'Tamanho', chips),
    grupo('Enquadramento', el('div', { class: 'chips' }, modoPreencher, modoInteira)),
    grupo('Zoom', zoom),
    grupo(
      'Posição',
      el(
        'div',
        { class: 'chips' },
        botao('Girar foto', {
          iconeNome: 'girar',
          onclick: () => {
            foto.giro = (foto.giro + 90) % 360;
            foto.paisagem = null;
            foto.cx = foto.cy = 0.5;
            pintar();
          },
        }),
        botaoPapel,
      ),
    ),
    escrita,
    grupoMoldura,
    grupo('Cópias', qtd),
    dicaFolha,
    alerta,
    el(
      'div',
      { class: 'modal-acoes' },
      botao('Remover', {
        iconeNome: 'lixo',
        classe: 'btn-lg',
        onclick: () => {
          m.fechar();
          removerFoto(foto);
        },
      }),
      botao('Pronto', { variante: 'primary', iconeNome: 'certo', classe: 'btn-lg', onclick: () => m.fechar() }),
    ),
  );

  const observador = new ResizeObserver(pintar);
  const m = abrirModal(el('div', { class: 'editor' }, palco, painel), {
    classe: 'modal-editor',
    comEsc: true,
    aoFechar: () => {
      aberto = false;
      observador.disconnect();
      img = null;
      if (E.fotos.includes(foto)) {
        ajustarLimites(foto);
        foto.pintarCartao?.();
        montarChipsGerais();
        atualizarResumo();
      }
    },
  });
  observador.observe(palco);
  pintar();
  if (BALCAO && formatoDe(foto).polaroid) campoTexto.focus();
  // troca a miniatura pelo original assim que carregar, para a prévia ficar nítida no zoom
  carregarImagem(urlOriginal(foto))
    .then((original) => {
      if (!aberto) return;
      img = original;
      pintar();
    })
    .catch(() => {});
}

function montarChipsGerais() {
  const ids = new Set(E.fotos.map((f) => f.formato));
  for (const chip of $$('#chips-tamanho .af-chip')) chip.setAttribute('aria-pressed', 'false');
  if (ids.size === 1) {
    const i = E.cfg.formatos.findIndex((f) => f.id === [...ids][0]);
    $$('#chips-tamanho .af-chip')[i]?.setAttribute('aria-pressed', 'true');
  }
}

/* ───────────── etapa 3: revelar ───────────── */

/** Botão "Revelar fotos": confere se ainda falta chegar foto antes de mostrar o resumo. */
async function revisarPedido() {
  if (!E.fotos.length || !E.sessao) return;
  await receberNovas(E.sessao);
  if (E.tela !== 'pedido') return;
  if (E.fotos.some((f) => f.removendo)) return aviso('Ainda removendo uma foto', 'Espere um instante e toque em “Revelar fotos” de novo.');
  if (quantasFaltam()) avisarFaltando();
  else confirmarPedido();
}

function avisarFaltando() {
  const titulo = el('h2', { class: 't-title' });
  const texto = el('p', { class: 't-lead' });
  const semElas = botao('Revelar sem elas', {
    classe: 'btn-lg',
    onclick: () => {
      m.fechar();
      confirmarPedido({ semElas: true });
    },
  });
  const contar = () => {
    const n = quantasFaltam();
    $('span', semElas).textContent = n === 1 ? 'Revelar sem ela' : 'Revelar sem elas';
    titulo.textContent = `Ainda ${n === 1 ? 'falta' : 'faltam'} chegar ${plural(n, 'foto', 'fotos')}`;
    const fora = n === 1 ? 'ela fica de fora' : 'elas ficam de fora';
    texto.textContent = `Se você revelar agora, ${fora}${BALCAO ? ' deste pedido' : n === 1 ? ' e é apagada no fim do pedido' : ' e são apagadas no fim do pedido'}.`;
    return n;
  };
  contar();
  const m = abrirModal(
    el(
      'div',
      { class: 'aviso' },
      titulo,
      texto,
      el(
        'div',
        { class: 'modal-acoes' },
        semElas,
        botao('Esperar', { variante: 'primary', classe: 'btn-lg', onclick: () => m.fechar() }),
      ),
    ),
    { comEsc: true, aoFechar: () => (aoReceber = null) },
  );
  // o número diminui conforme as fotos chegam; quando chega a última, segue para o resumo
  aoReceber = () => {
    if (contar()) return;
    m.fechar();
    confirmarPedido();
  };
}

function confirmarPedido({ semElas = false, mudou = false } = {}) {
  if (!E.fotos.length) return;
  const conferidas = [...E.fotos];
  const faltam = quantasFaltam();
  const porFormato = new Map();
  for (const f of E.fotos) {
    const fmt = formatoDe(f);
    const g = porFormato.get(fmt.id) || { fmt, fotos: 0, copias: 0 };
    g.fotos++;
    g.copias += f.copias;
    porFormato.set(fmt.id, g);
  }
  const total = [...porFormato.values()].reduce((s, g) => s + g.copias * g.fmt.preco, 0);
  const comPreco = E.cfg.mostrarPrecos && total > 0;
  const sobras = [];
  const linhas = [...porFormato.values()].map((g) => {
    let quanto = plural(g.copias, 'cópia', 'cópias');
    if (g.fmt.modelo?.repetir) {
      const n = g.fmt.modelo.janelas.length;
      quanto = n > 1 ? `${plural(g.copias, 'folha', 'folhas')} · ${n} fotos em cada` : plural(g.copias, 'folha', 'folhas');
    } else if (g.fmt.modelo) {
      const porFolha = g.fmt.modelo.janelas.length;
      const folhas = Math.ceil(g.copias / porFolha);
      quanto = `${plural(g.copias, 'unidade', 'unidades')} · ${plural(folhas, 'folha', 'folhas')}`;
      const vazios = folhas * porFolha - g.copias;
      if (vazios) sobras.push(`${g.fmt.nome}: ${plural(vazios, 'espaço fica', 'espaços ficam')} em branco na última folha (cabem ${porFolha} por folha).`);
    }
    return el('tr', {}, el('th', { scope: 'row' }, g.fmt.nome), el('td', {}, quanto), comPreco && el('td', { class: 'num' }, brl(g.copias * g.fmt.preco)));
  });
  const baixas = E.fotos.filter((f) => dpiEfetivo(f, formatoDe(f), bordaDe(f)) < DPI_MINIMO).length;
  const m = abrirModal(
    el(
      'div',
      { class: 'aviso' },
      el('h2', { class: 't-title' }, 'Tudo certo para revelar?'),
      mudou && el('p', { class: 'editor-alerta' }, icone('alerta'), el('span', {}, 'Chegaram mais fotos agora há pouco. Confira o resumo de novo.')),
      el('table', { class: 'resumo' }, el('tbody', {}, linhas), comPreco && el('tfoot', {}, el('tr', {}, el('th', { scope: 'row' }, 'Total'), el('td', {}), el('td', { class: 'num' }, brl(total))))),
      comPreco && el('p', { class: 'pequeno' }, 'O pagamento é feito no balcão, na retirada.'),
      E.fotos.some((f) => bordaDe(f) > 0) && el('p', { class: 'pequeno' }, 'Fotos com borda branca.'),
      sobras.map((t) => el('p', { class: 'pequeno' }, t)),
      semElas && faltam > 0 && el('p', { class: 'editor-alerta' }, icone('alerta'), el('span', {}, `${plural(faltam, 'foto que ainda está chegando fica', 'fotos que ainda estão chegando ficam')} de fora.`)),
      baixas > 0 && el('p', { class: 'editor-alerta' }, icone('alerta'), el('span', {}, `${plural(baixas, 'foto tem', 'fotos têm')} baixa resolução e ${baixas === 1 ? 'pode' : 'podem'} sair sem nitidez.`)),
      el(
        'div',
        { class: 'modal-acoes' },
        botao('Voltar', { classe: 'btn-lg', onclick: () => m.fechar() }),
        botao('Revelar agora', {
          variante: 'primary',
          classe: 'btn-lg',
          iconeNome: 'impressora',
          onclick: () => {
            m.fechar();
            // o que vai para a impressora é o que está no resumo: se chegou foto enquanto isso, mostra de novo
            if (!mesmasFotos(conferidas)) confirmarPedido({ semElas, mudou: true });
            else if (!semElas && quantasFaltam()) avisarFaltando();
            else revelar();
          },
        }),
      ),
    ),
    { fecharFora: true },
  );
}

const mesmasFotos = (lista) => lista.length === E.fotos.length && lista.every((f, i) => f === E.fotos[i]);

/**
 * Registra no servidor como o pedido terminou. As fotos já foram para a impressora, então vale
 * insistir: sem o registro, o pedido fica "Incompleto" no Painel e pode ser impresso de novo.
 */
async function registrar(pedido, corpo) {
  for (const espera of [0, 1000, 3000, 5000]) {
    if (espera) {
      progresso(1, null, 'Registrando o pedido no Painel…');
      await new Promise((r) => setTimeout(r, espera));
    }
    try {
      await api(`/api/pedidos/${pedido.id}/concluir`, { metodo: 'POST', corpo });
      return true;
    } catch {}
  }
  return false;
}

/** Dá para cancelar só enquanto nada foi para a impressora. */
function permitirCancelar(sim) {
  const b = $('#imp-cancelar');
  b.classList.toggle('invisivel', !sim);
  b.textContent = 'Cancelar';
  b.removeAttribute('aria-busy');
}
function cancelarSePediram() {
  if (E.cancelar) throw Object.assign(new Error('Cancelado.'), { cancelado: true });
}

function progresso(fracao, titulo, texto) {
  const pct = Math.round(Math.min(1, Math.max(0, fracao)) * 100);
  $('#imp-barra').setAttribute('aria-valuenow', String(pct));
  $('#imp-barra i').style.width = `${pct}%`;
  if (titulo) $('#imp-titulo').textContent = titulo;
  if (texto != null) $('#imp-texto').textContent = texto;
}

async function revelar() {
  if (E.ocupado || !E.fotos.length) return;
  E.ocupado = true;
  const deste = [...E.fotos];
  // plano de impressão: cada foto comum é um arquivo; as unidades de cada produto (uma por
  // janela, repetidas conforme as cópias) são agrupadas em folhas do gabarito
  const plano = [];
  const porModelo = new Map();
  for (const f of E.fotos) {
    const fmt = formatoDe(f);
    if (!fmt.modelo) {
      plano.push({ fmt, foto: f });
      continue;
    }
    if (fmt.modelo.repetir) {
      // foto de documento: uma folha com a mesma foto em todas as janelas; cópias = folhas
      plano.push({ fmt, folha: fmt.modelo.janelas.map(() => f), repetida: f });
      continue;
    }
    const lista = porModelo.get(fmt.id) || { fmt, unidades: [] };
    for (let c = 0; c < f.copias; c++) lista.unidades.push(f);
    porModelo.set(fmt.id, lista);
  }
  for (const { fmt, unidades } of porModelo.values()) {
    for (const folha of dividirEmFolhas(unidades, fmt.modelo.janelas.length)) plano.push({ fmt, folha });
  }
  const n = plano.length;
  const pesoPreparo = E.cfg.imprimir ? 0.7 : 1;
  const urls = [];
  irPara('imprimindo');
  progresso(0, 'Preparando suas fotos', 'Só um instante.');
  E.cancelar = false;
  permitirCancelar(true);
  await carregarLetras();
  let pedido = null;
  try {
    pedido = await api('/api/pedidos', {
      metodo: 'POST',
      corpo: {
        borda: E.borda,
        cliente: BALCAO ? $('#cliente').value : '',
        itens: plano.map((p) => {
          if (p.repetida) return { modelo: p.fmt.id, copias: p.repetida.copias, nome: p.repetida.nome };
          if (p.folha) return { modelo: p.fmt.id, unidades: p.folha.length, textos: p.fmt.polaroid ? p.folha.map((f) => f.legenda?.texto || '') : undefined };
          return { formato: p.fmt.id, copias: p.foto.copias, nome: p.foto.nome };
        }),
      },
    });
    const grupos = new Map();
    const mascaras = new Map();
    for (const [i, p] of plano.entries()) {
      cancelarSePediram();
      progresso((i / n) * pesoPreparo, null, `${p.folha ? 'Folha' : 'Foto'} ${i + 1} de ${n}`);
      let blob;
      let papel = p.fmt;
      let vezes = 1;
      if (p.folha) {
        const modelo = p.fmt.modelo;
        // a polaroid não tem arquivo de gabarito: o cartão é desenhado pelo programa
        if (!mascaras.has(modelo.id)) mascaras.set(modelo.id, modelo.arquivo ? await carregarImagem(`/modelos/${modelo.arquivo}`) : null);
        const originais = new Map(); // a mesma foto pode ocupar as duas janelas
        const unidades = [];
        for (const f of p.folha) {
          if (!originais.has(f.id)) originais.set(f.id, await carregarImagem(urlOriginal(f)));
          unidades.push({ img: originais.get(f.id), foto: f });
        }
        blob = await renderizarFolha(modelo, mascaras.get(modelo.id), unidades, E.cfg.dpi);
        for (const img of originais.values()) img.src = '';
        papel = { id: modelo.id, largura: modelo.papel.largura, altura: modelo.papel.altura };
        if (p.repetida) vezes = p.repetida.copias;
      } else {
        let original = await carregarImagem(urlOriginal(p.foto));
        blob = await renderizarImpressao(original, p.foto, p.fmt, bordaDe(p.foto), E.cfg.dpi);
        original.src = '';
        original = null;
        vezes = p.foto.copias;
      }
      await api(`/api/pedidos/${pedido.id}/itens/${i + 1}`, { metodo: 'PUT', bruto: blob });
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const g = grupos.get(papel.id) || { formato: papel, folhas: [] };
      for (let c = 0; c < vezes; c++) g.folhas.push(url);
      grupos.set(papel.id, g);
      tocou();
    }
    cancelarSePediram();
    permitirCancelar(false);
    let via = '';
    const inicio = Date.now();
    if (E.cfg.imprimir) {
      progresso(pesoPreparo, 'Revelando suas fotos', 'Enviando para a impressora.');
      const r = await imprimirPedido({
        pedidoId: pedido.id,
        grupos: [...grupos.values()],
        modo: E.cfg.modoImpressao,
        aoEnviar: (folha, total) => progresso(pesoPreparo + ((folha - 1) / total) * (1 - pesoPreparo), null, `Folha ${folha} de ${total} indo para a impressora.`),
        progresso: (feitas, total) => {
          progresso(pesoPreparo + (feitas / total) * (1 - pesoPreparo), null, `${feitas} de ${plural(total, 'cópia', 'cópias')}`);
          tocou();
        },
      });
      via = r.via;
    }
    const registrado = await registrar(pedido, { impresso: E.cfg.imprimir, via });
    progresso(1);
    const folhas = [...grupos.values()].reduce((s, g) => s + g.folhas.length, 0);
    mostrarPronto(pedido, registrado, E.cfg.imprimir ? tempoDeSaida(folhas, inicio) : '');
  } catch (e) {
    E.ocupado = false;
    if (e.cancelado) {
      if (pedido) api(`/api/pedidos/${pedido.id}/concluir`, { metodo: 'POST', corpo: { cancelado: true } }).catch(() => {});
      montarPedido();
      irPara('pedido');
      $('#revelar').focus();
      return;
    }
    if (e.impressao && pedido) {
      // já pode ter saído folha: o pedido fica salvo e a reimpressão é escolhida no Painel, folha a folha
      const registrado = await registrar(pedido, { falhou: true, erro: e.message, enviados: e.enviados });
      const numero = String(pedido.numero).padStart(4, '0');
      const oQueFazer = BALCAO
        ? `As fotos estão salvas no pedido nº ${numero}. Confira a impressora e a fila de impressão do Windows; depois, no Painel → Pedidos → Reimprimir, confira se está marcado só o que faltou.${registrado ? '' : ' Não consegui registrar a parada: no Painel ele aparece como “Incompleto”, com tudo marcado.'}`
        : 'Chame um atendente: as fotos ficaram salvas no pedido.';
      aviso('A impressão parou', `${e.message} ${oQueFazer}`, BALCAO ? [['Novo pedido', reiniciar], ['Abrir o Painel', () => { window.open('/admin', '_blank'); reiniciar(); }]] : [['Entendi', reiniciar]]);
      return;
    }
    montarPedido(); // inclui as fotos que chegaram durante o preparo
    irPara('pedido');
    aviso('Não consegui revelar', `${e.message} Suas fotos continuam aqui.`, [
      ['Voltar', null],
      ['Tentar de novo', () => (mesmasFotos(deste) ? revelar() : confirmarPedido({ mudou: true }))],
    ]);
  } finally {
    for (const u of urls) URL.revokeObjectURL(u);
  }
}

const SEGUNDOS_POR_FOLHA = 10; // a sublimação leva uns 10 s por folha

/** Quanto falta para a última folha sair, descontando o que já passou desde o começo do envio. */
function tempoDeSaida(folhas, inicio) {
  const resta = folhas * SEGUNDOS_POR_FOLHA - (Date.now() - inicio) / 1000;
  if (resta <= 0) return '';
  const min = Math.ceil(resta / 60);
  const quando = resta < 60 ? 'menos de 1 minuto' : `cerca de ${plural(min, 'minuto', 'minutos')}`;
  if (folhas === 1) return `${BALCAO ? 'A' : 'Sua'} folha sai em ${quando}.`;
  return `${BALCAO ? 'As' : 'Suas'} ${folhas} folhas saem em ${quando}.`;
}

function mostrarPronto(pedido, registrado, saida) {
  const antiga = E.sessao;
  E.sessao = null; // encerra a sondagem; as fotos do cliente são apagadas agora
  E.fotos = [];
  E.ocupado = false;
  if (antiga) api(`/api/sessoes/${antiga.id}`, { metodo: 'DELETE' }).catch(() => {});
  $('#pronto-numero').textContent = String(pedido.numero).padStart(4, '0');
  $('#pronto-texto').textContent = [saida, E.cfg.mensagemFinal].filter(Boolean).join(' ');
  const alerta = $('#pronto-aviso');
  alerta.hidden = registrado;
  alerta.textContent = registrado
    ? ''
    : `${E.cfg.imprimir ? 'Impresso' : 'Fotos salvas'}, mas não consegui registrar o pedido nº ${String(pedido.numero).padStart(4, '0')}. No Painel ele aparece como “Incompleto”${E.cfg.imprimir ? ': não imprima de novo' : ''}.${BALCAO ? '' : ' Avise um atendente.'}`;
  const balcao = $('#pronto-balcao');
  balcao.hidden = !(E.cfg.mostrarPrecos && pedido.total > 0);
  balcao.textContent = balcao.hidden ? '' : `Total ${brl(pedido.total)} — pague no balcão.`;
  if (BALCAO) {
    const cliente = $('#cliente').value.trim();
    $('#pronto-texto').textContent = `${E.cfg.imprimir ? 'Enviado para a impressora' : 'Fotos salvas na pasta de pedidos'}${cliente ? ` — ${cliente}` : ''}.${saida ? ` ${saida}` : ''}`;
    $('#pronto-volta').textContent = '';
    irPara('pronto');
    return;
  }
  irPara('pronto');
  let resta = 30;
  const tique = () => {
    if (E.tela !== 'pronto') return;
    $('#pronto-volta').textContent = `Esta tela volta ao início em ${resta} s.`;
    if (resta-- <= 0) return reiniciar();
    reiniciar.volta = setTimeout(tique, 1000);
  };
  tique();
}

/* ───────────── ociosidade ───────────── */

let perguntaAberta = null;
/** Com um celular conectado, a pessoa pode estar escolhendo fotos nele: a tela de envio espera mais. */
const comCelular = () => E.tela === 'fotos' && ultimaSessao.conectado;
setInterval(() => {
  if (BALCAO || !E.cfg || perguntaAberta || E.ocupado) return;
  if (E.tela !== 'fotos' && E.tela !== 'pedido') return;
  if (Date.now() - E.ultimoToque < E.cfg.ociosoSeg * 1000 * (comCelular() ? 3 : 1)) return;
  const minha = E.sessao;
  let resta = comCelular() ? 45 : 20; // tempo de pegar o celular, que mostra o mesmo aviso
  const avisarCelular = (segundos) => api(`/api/sessoes/${minha.id}/aviso`, { metodo: 'POST', corpo: { segundos } }).catch(() => {});
  const conta = el('strong', {}, String(resta));
  const fim = () => {
    clearInterval(relogio);
    perguntaAberta = null;
  };
  const continuar = () => {
    fim();
    m.fechar();
    tocou();
    avisarCelular(0);
  };
  const m = abrirModal(
    el(
      'div',
      { class: 'aviso' },
      el('h2', { class: 't-title' }, 'Você ainda está aí?'),
      el('p', { class: 't-lead' }, 'Por segurança, suas fotos serão apagadas em ', conta, ' segundos.'),
      el(
        'div',
        { class: 'modal-acoes' },
        botao('Encerrar', {
          classe: 'btn-lg',
          onclick: () => {
            fim();
            reiniciar();
          },
        }),
        botao('Continuar aqui', {
          variante: 'primary',
          classe: 'btn-lg',
          onclick: continuar,
        }),
      ),
    ),
  );
  perguntaAberta = { continuar };
  avisarCelular(resta);
  const relogio = setInterval(async () => {
    conta.textContent = String(Math.max(0, --resta));
    if (resta !== 0) return;
    await receberNovas(minha); // última chance: o cliente pode ter acabado de responder no celular
    if (!perguntaAberta || E.sessao !== minha) return;
    fim();
    reiniciar();
  }, 1000);
}, 1000);

/* ───────────── eventos ───────────── */

aplicarIcones();
$('.tela.inicio').addEventListener('click', comecar);
$('#cancelar').addEventListener('click', () => {
  if (!E.fotos.length) return reiniciar();
  if (BALCAO) {
    return aviso('Começar um novo pedido?', 'As fotos abertas saem da lista. Os arquivos no computador não são apagados.', [
      ['Continuar este', null],
      ['Novo pedido', reiniciar],
    ]);
  }
  aviso('Recomeçar do zero?', 'As fotos enviadas serão apagadas do totem.', [
    ['Continuar aqui', null],
    ['Recomeçar', reiniciar],
  ]);
});
for (const id of ['#abrir-fotos', '#abrir-pasta']) {
  $(id).addEventListener('change', (e) => {
    const arquivos = [...e.target.files];
    e.target.value = '';
    abrirArquivos(arquivos);
  });
}
if (BALCAO) {
  // arrastar fotos ou pastas para qualquer lugar da janela
  const temArquivos = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  let dentro = 0;
  window.addEventListener('dragenter', (e) => {
    if (!temArquivos(e) || !E.sessao) return;
    e.preventDefault();
    dentro++;
    $('#soltar').hidden = false;
  });
  window.addEventListener('dragover', (e) => temArquivos(e) && e.preventDefault());
  window.addEventListener('dragleave', () => {
    if (--dentro <= 0) {
      dentro = 0;
      $('#soltar').hidden = true;
    }
  });
  window.addEventListener('drop', async (e) => {
    if (!temArquivos(e)) return;
    e.preventDefault();
    dentro = 0;
    $('#soltar').hidden = true;
    if (!E.sessao || E.ocupado) return;
    abrirArquivos(await arquivosSoltos(e.dataTransfer));
  });
}
for (const b of $$('[data-abre]')) b.addEventListener('click', () => $(`#${b.dataset.abre}`).click());
$('#continuar').addEventListener('click', () => {
  montarPedido();
  irPara('pedido');
});
$('#mais-fotos').addEventListener('click', () => irPara('fotos'));
$('#revelar').addEventListener('click', (e) => ocupar(e.currentTarget, 'Conferindo…', revisarPedido));
$('#novo').addEventListener('click', reiniciar);
$('#imp-cancelar').addEventListener('click', (e) => {
  E.cancelar = true;
  e.currentTarget.textContent = 'Cancelando…';
  e.currentTarget.setAttribute('aria-busy', 'true');
});
$('#borda').addEventListener('change', (e) => {
  E.borda = e.target.checked;
  for (const f of E.fotos) {
    ajustarLimites(f);
    f.pintarCartao?.();
  }
});
$('#arquivo').addEventListener('change', (e) => {
  const arquivos = [...e.target.files];
  e.target.value = '';
  lerPendrive(arquivos);
});

// cinco toques seguidos no logo abrem o painel do lojista
let toquesLogo = [];
for (const logo of $$('.topo-logo, .inicio-logo')) {
  logo.addEventListener('click', (e) => {
    e.stopPropagation();
    const agora = Date.now();
    toquesLogo = [...toquesLogo.filter((t) => agora - t < 3000), agora];
    if (toquesLogo.length >= 5) location.href = '/admin';
  });
}

for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, tocou, { passive: true });
if (!BALCAO) window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('dragstart', (e) => e.preventDefault());

if (BALCAO) comecar();
else {
  irPara('inicio');
  carregarConfig().catch(() => aviso('O totem não respondeu', 'Confira se o servidor está aberto e toque para tentar de novo.', [['Tentar de novo', () => location.reload()]]));
}
