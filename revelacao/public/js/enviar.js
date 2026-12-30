/* Página do celular: escolhe as fotos e manda para a sessão aberta no totem. */
import { $, el, api, plural, prepararFoto, enviarFoto } from './comum.js';

const POR_VEZ = 2; // duas por vez: rápido sem derrubar o Wi-Fi
const PARADO_MS = 20000; // sem nenhum avanço por este tempo, o envio é dado como parado
const sessao = new URLSearchParams(location.search).get('s') || '';
const lista = $('#lista');
const resumo = $('#resumo');
const entrada = $('#arquivo');
const botao = $('#escolher');
/** Cada foto escolhida: { arquivo, estado: 'fila' | 'enviando' | 'ok' | 'falha', li, img, veu, pronta, controle, avancou } */
const itens = [];
let encerrada = false;
let mensagem = ''; // aviso do totem que vale mais que a contagem (limite de fotos)

const em = (...estados) => itens.filter((i) => estados.includes(i.estado));

function mostrarErro(texto) {
  encerrada = true;
  $('#tela-envio').hidden = true;
  $('#tela-erro').hidden = false;
  if (texto) $('#erro-texto').textContent = texto;
}

function atualizar() {
  const enviadas = em('ok').length;
  const falhas = em('falha').length;
  const faltam = em('fila', 'enviando').length;
  $('#rotulo-escolher').textContent = enviadas ? 'Enviar mais fotos' : 'Escolher fotos';
  resumo.classList.toggle('erro', !!mensagem);
  if (mensagem) resumo.textContent = mensagem;
  else if (faltam) resumo.textContent = `Enviando… ${plural(faltam, 'foto restante', 'fotos restantes')}. Mantenha esta página aberta.`;
  else if (enviadas) resumo.textContent = `${plural(enviadas, 'foto enviada', 'fotos enviadas')}${falhas ? ` · ${plural(falhas, 'não foi', 'não foram')}` : ''}. Agora é só continuar no totem.`;
  else resumo.textContent = falhas ? `${plural(falhas, 'foto não foi enviada', 'fotos não foram enviadas')}.` : '';
  const repetiveis = em('falha').filter((i) => !i.semConserto).length;
  $('#reenviar').hidden = faltam > 0 || repetiveis < 2;
  $('#reenviar').textContent = `Enviar as ${repetiveis} que faltaram`;
}

/* ───────────── envio ───────────── */

function novoItem(arquivo) {
  const veu = el('button', { type: 'button', class: 'veu', disabled: true }, '…');
  const img = el('img', { alt: '' });
  const item = { arquivo, estado: 'fila', img, veu, li: el('li', { class: 'item' }, img, veu) };
  veu.addEventListener('click', () => repetir([item]));
  itens.push(item);
  return item;
}

function falhar(item, texto, semConserto = false) {
  item.estado = 'falha';
  item.semConserto = semConserto;
  item.li.className = 'item falha';
  item.veu.textContent = semConserto ? texto : `${texto}. Toque para tentar de novo`;
  item.veu.disabled = semConserto;
}

function repetir(quais) {
  mensagem = '';
  for (const item of quais) {
    item.estado = 'fila';
    item.li.className = 'item';
    item.veu.textContent = '…';
    item.veu.disabled = true;
  }
  atualizar();
  enviarFila();
}

function enviarFila() {
  while (!encerrada && em('enviando').length < POR_VEZ) {
    const [item] = em('fila');
    if (!item) return;
    enviarUma(item).then(enviarFila);
  }
}

async function enviarUma(item) {
  item.estado = 'enviando';
  item.desfecho = '';
  item.controle = new AbortController();
  try {
    try {
      item.pronta = item.pronta || (await prepararFoto(item.arquivo));
    } catch {
      falhar(item, 'Este arquivo não abre como foto', true);
      return;
    }
    item.img.src = item.pronta.miniUrl;
    if (item.desfecho) throw new Error('interrompido');
    item.avancou = Date.now();
    await enviarFoto(sessao, item.arquivo.name || 'foto', item.pronta, {
      sinal: item.controle.signal,
      progresso: (p) => {
        item.avancou = Date.now();
        item.veu.textContent = `${Math.round(p * 100)}%`;
      },
    });
    item.estado = 'ok';
    item.li.classList.add('ok');
    item.veu.setAttribute('aria-label', 'Enviada');
    item.pronta = null;
  } catch (e) {
    if (item.desfecho === 'repetir') {
      item.estado = 'fila';
      item.veu.textContent = '…';
    } else if (item.desfecho === 'cancelar') falhar(item, 'Cancelada');
    else if (e.status === 404) mostrarErro();
    else if (e.status === 409) {
      mensagem = e.message;
      for (const i of [item, ...em('fila')]) falhar(i, 'Limite atingido');
    } else falhar(item, 'Não enviada');
  } finally {
    item.avancou = 0;
    conferirParados();
    atualizar();
  }
}

/** Interrompe o que está subindo: 'repetir' volta para a fila, 'cancelar' deixa para a pessoa decidir. */
function interromper(quais, desfecho) {
  for (const item of quais) {
    item.desfecho = desfecho;
    item.controle.abort();
  }
}

const parados = () => em('enviando').filter((i) => i.avancou && Date.now() - i.avancou > PARADO_MS);
function conferirParados() {
  $('#parado').hidden = !parados().length;
}
setInterval(conferirParados, 1000);

botao.addEventListener('click', () => entrada.click());
entrada.addEventListener('change', () => {
  const novos = [...entrada.files].map(novoItem);
  entrada.value = '';
  if (!novos.length) return;
  mensagem = '';
  lista.prepend(...novos.map((i) => i.li));
  atualizar();
  enviarFila();
});
$('#reenviar').addEventListener('click', () => {
  botao.focus();
  repetir(em('falha').filter((i) => !i.semConserto));
});
$('#parado-repetir').addEventListener('click', () => {
  botao.focus();
  interromper(parados(), 'repetir');
});
$('#parado-cancelar').addEventListener('click', () => {
  botao.focus();
  for (const item of em('fila')) falhar(item, 'Cancelada');
  interromper(em('enviando'), 'cancelar');
});

/* ───────────── "Você ainda está aí?" (o totem pergunta aqui também) ───────────── */

let resta = 0;
let contagem = null;
function mostrarPergunta(segundos) {
  resta = segundos;
  $('#pergunta-seg').textContent = String(resta);
  $('#pergunta').hidden = !resta;
  clearInterval(contagem);
  if (resta) contagem = setInterval(() => ($('#pergunta-seg').textContent = String((resta = Math.max(0, resta - 1)))), 1000);
}

let vigia = null;
async function vigiar() {
  if (document.hidden || encerrada || !vigia) return;
  try {
    mostrarPergunta((await api(`/api/sessoes/${sessao}/info`)).apagaEm);
  } catch (e) {
    if (e.status !== 404) return;
    clearInterval(vigia); // o pedido terminou: nada mais a perguntar
    vigia = null;
    if (!$('#pergunta').hidden) mostrarErro('O pedido foi encerrado por falta de toque e as fotos foram apagadas. Toque em “Começar” no totem e leia o novo QR Code.');
  }
}
$('#pergunta-continuar').addEventListener('click', () => {
  mostrarPergunta(0);
  botao.focus();
  api(`/api/sessoes/${sessao}/continuar`, { metodo: 'POST' }).catch(() => {});
});

if (!/^[a-f0-9]{24}$/.test(sessao)) mostrarErro('Leia o QR Code na tela do totem para enviar suas fotos.');
else {
  api(`/api/sessoes/${sessao}/info`)
    .then((info) => {
      document.title = `Enviar fotos — ${info.loja}`;
      $('#logo').alt = info.loja;
      // as cópias prontas para impressão ficam guardadas pelo prazo escolhido no Painel
      const dias = info.diasGuardar;
      $('#prazo').textContent += dias > 0 ? ` As cópias prontas para impressão ficam guardadas na loja por ${plural(dias, 'dia', 'dias')} e depois são apagadas.` : ' As cópias prontas para impressão ficam guardadas na loja.';
      vigia = setInterval(vigiar, 4000);
      document.addEventListener('visibilitychange', vigiar);
    })
    .catch((e) => mostrarErro(e.status === 404 ? '' : 'Não consegui falar com o totem. Confira se o celular está no Wi-Fi da loja.'));
}
