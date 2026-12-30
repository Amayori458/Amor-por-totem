/* Painel do lojista: pedidos, configurações e teste de impressão. */
import { $, $$, el, api, brl, plural, ocupar, focarJanela } from './comum.js';
import { icone, aplicarIcones } from './icones.js';
import { imprimirGrupos, imprimirPedido } from './imprimir.js';

const CHAVE = 'totem-admin';
let token = sessionStorage.getItem(CHAVE) || '';
let dados = null; // resposta de /api/admin/config
let formatoTeste = null;

const adm = (caminho, opts = {}) => api(caminho, { ...opts, cabecalhos: { 'X-Admin': token } });

function botao(rotulo, { variante = '', iconeNome, onclick, ...resto } = {}) {
  return el('button', { type: 'button', class: `af-btn ${variante ? `af-btn-${variante}` : ''}`, onclick, ...resto }, iconeNome && icone(iconeNome), rotulo && el('span', {}, rotulo));
}

function modal(titulo, texto, acoes) {
  const fundo = el('div', { class: 'modal' });
  const fechar = () => {
    fundo.remove();
    soltarFoco();
  };
  fundo.append(
    el(
      'div',
      { class: 'modal-caixa' },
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
              onclick: () => {
                fechar();
                if (fn) fn();
              },
            }),
          ),
        ),
      ),
    ),
  );
  $('#modais').append(fundo);
  // Esc só vale quando a primeira escolha é desistir ou só fechar o aviso
  const soltarFoco = focarJanela($('.modal-caixa', fundo), acoes[0][1] ? null : fechar);
}

const falhou = (e) => {
  if (e.status === 401) return sair();
  modal('Não deu certo', e.message, [['Entendi', null]]);
};

/** Todo botão do Painel que espera resposta passa por aqui: trava, avisa e mostra o erro. */
const trabalhar = (b, rotulo, fn) => ocupar(b, rotulo, () => Promise.resolve().then(fn).catch(falhou));

/* ───────────── PIN ───────────── */

let pin = '';
function desenharPin() {
  $('#pin-pontos').replaceChildren(...[...pin].map(() => el('i')));
}

async function entrar() {
  if (pin.length < 4) return;
  const tentativa = pin;
  pin = '';
  desenharPin();
  $('#pin-texto').textContent = 'Conferindo…';
  $('#pin-texto').classList.remove('erro');
  try {
    token = (await api('/api/admin/entrar', { metodo: 'POST', corpo: { pin: tentativa } })).token;
    sessionStorage.setItem(CHAVE, token);
    await abrirPainel();
  } catch (e) {
    $('#pin-texto').textContent = e.message;
    $('#pin-texto').classList.add('erro');
  }
}

function montarPin() {
  const tecla = (rotulo, fn, extra = {}) => el('button', { type: 'button', class: 'af-btn', onclick: fn, ...extra }, rotulo);
  const digito = (d) =>
    tecla(String(d), () => {
      if (pin.length < 8) pin += d;
      desenharPin();
    });
  $('#pin-teclas').replaceChildren(
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(digito),
    tecla(icone('apagar'), () => {
      pin = pin.slice(0, -1);
      desenharPin();
    }, { 'aria-label': 'Apagar' }),
    digito(0),
    tecla(icone('certo'), entrar, { class: 'af-btn af-btn-primary', 'aria-label': 'Entrar' }),
  );
  window.addEventListener('keydown', (e) => {
    if (!$('#tela-pin').classList.contains('ativa')) return;
    if (/^\d$/.test(e.key) && pin.length < 8) pin += e.key;
    else if (e.key === 'Backspace') pin = pin.slice(0, -1);
    else if (e.key === 'Enter') return entrar();
    desenharPin();
  });
}

function sair() {
  token = '';
  sessionStorage.removeItem(CHAVE);
  $('#tela-painel').classList.remove('ativa');
  $('#tela-pin').classList.add('ativa');
  $('#pin-texto').textContent = 'Digite o PIN.';
  $('#pin-texto').classList.remove('erro');
}

/* ───────────── painel ───────────── */

async function abrirPainel() {
  dados = await adm('/api/admin/config');
  $('#tela-pin').classList.remove('ativa');
  $('#tela-painel').classList.add('ativa');
  $('#faixa-pin').hidden = !dados.pinPadrao;
  $('#teclado').hidden = dados.plataforma !== 'win32';
  avisarPrecoEscondido();
  montarForm();
  acompanharTunel();
  montarTeste();
  await carregarPedidos();
  verificar().catch(() => {}); // já deixa a aba Verificação marcada se algo precisar de atenção
}

function trocarAba(nome) {
  for (const b of $$('#abas .af-chip')) b.setAttribute('aria-pressed', String(b.dataset.aba === nome));
  for (const a of $$('.aba')) a.hidden = a.dataset.aba !== nome;
  if (nome === 'pedidos') carregarPedidos().catch(falhou);
  if (nome === 'impressora') carregarImpressoras().catch(falhou);
  if (nome === 'verificacao') verificar().catch(falhou);
}

/* — pedidos — */

const ESTADOS = { impresso: 'Impresso', salvo: 'Salvo na pasta', recebendo: 'Incompleto', falhou: 'Parou na impressão', cancelado: 'Cancelado' };
const dataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

async function carregarPedidos() {
  const { pedidos } = await adm('/api/admin/pedidos');
  const hoje = new Date().toDateString();
  const deHoje = pedidos.filter((p) => new Date(p.criado).toDateString() === hoje && p.status !== 'recebendo' && p.status !== 'cancelado');
  const soma = (lista, campo) => lista.reduce((s, p) => s + p[campo], 0);
  const indicador = (rotulo, valor) => el('div', { class: 'indicador' }, el('span', { class: 'rotulo' }, rotulo), el('strong', {}, valor));
  $('#indicadores').replaceChildren(
    ...[
      indicador('Pedidos hoje', String(deHoje.length)),
      indicador('Cópias hoje', String(soma(deHoje, 'totalCopias'))),
      dados.config.mostrarPrecos && indicador('Total hoje', brl(soma(deHoje, 'total'))),
    ].filter(Boolean),
  );
  const tabela = $('#tabela-pedidos');
  if (!pedidos.length) {
    tabela.replaceChildren(el('tbody', {}, el('tr', {}, el('td', { class: 'vazio' }, 'Nenhum pedido ainda. Eles aparecem aqui assim que um cliente revelar.'))));
    return;
  }
  const porTamanho = (p) => {
    const m = new Map();
    for (const i of p.itens) m.set(i.formatoNome, (m.get(i.formatoNome) || 0) + (i.unidades || i.copias));
    return [...m].map(([nome, n]) => `${n}× ${nome}`).join(' · ');
  };
  tabela.replaceChildren(
    el('thead', {}, el('tr', {}, ...['Nº', 'Quando', 'Cliente', 'Cópias', 'Total', 'Situação', ''].map((t, i) => el('th', { class: i === 4 ? 'num' : '' }, t)))),
    el(
      'tbody',
      {},
      pedidos.map((p) =>
        el(
          'tr',
          {},
          el('td', {}, el('strong', {}, String(p.numero).padStart(4, '0'))),
          el('td', {}, dataHora(p.criado)),
          el('td', {}, p.cliente || '—'),
          el('td', {}, `${porTamanho(p)}${p.borda ? ' · com borda' : ''}`),
          el('td', { class: 'num' }, p.total > 0 ? brl(p.total) : '—'),
          el('td', { class: `estado ${p.status === 'recebendo' ? 'incompleto' : p.status === 'falhou' ? 'falhou' : ''}`, title: p.erro || null }, ESTADOS[p.status] || p.status),
          el(
            'td',
            {},
            el(
              'div',
              { class: 'acoes' },
              botao(reimprimindo.has(p.id) ? 'Reimprimindo…' : 'Reimprimir', { 'data-reimprimir': p.id, iconeNome: 'impressora', 'aria-busy': reimprimindo.has(p.id) ? 'true' : null, onclick: () => reimprimir(p).catch(falhou) }),
              botao('', { iconeNome: 'pasta', 'aria-label': 'Abrir pasta do pedido', onclick: (e) => trabalhar(e.currentTarget, '', () => adm('/api/admin/pasta', { metodo: 'POST', corpo: { pedido: p.id } })) }),
              botao('', {
                iconeNome: 'lixo',
                'aria-label': 'Apagar pedido',
                onclick: ({ currentTarget: lixeira }) =>
                  modal(`Apagar o pedido ${String(p.numero).padStart(4, '0')}?`, 'Os arquivos das fotos deste pedido serão apagados deste computador.', [
                    ['Cancelar', null],
                    ['Apagar', () => trabalhar(lixeira, '', () => adm(`/api/admin/pedidos/${p.id}`, { metodo: 'DELETE' }).then(carregarPedidos))],
                  ]),
              }),
            ),
          ),
        ),
      ),
    ),
  );
}

/** Pergunta quais folhas reimprimir (todas marcadas); devolve a lista de itens ou null. */
function escolherItens(p) {
  return new Promise((resolve) => {
    const itens = p.itens.filter((i) => i.recebido);
    const descr = (i) => {
      const quanto = i.unidades ? plural(i.unidades, 'unidade', 'unidades') : plural(i.copias, 'cópia', 'cópias');
      return `${String(i.n).padStart(3, '0')} · ${i.formatoNome} · ${quanto}${i.nome ? ` · ${i.nome}` : ''}${i.textos?.length ? ` · “${i.textos.filter(Boolean).join('”, “')}”` : ''}`;
    };
    // num pedido que parou no meio, o que já foi para a impressora vem desmarcado
    const foram = p.status === 'falhou' && p.enviados?.length < itens.length ? p.enviados : [];
    const caixas = itens.map((i) => el('input', { type: 'checkbox', checked: !foram.includes(i.n), 'data-n': String(i.n) }));
    const fundo = el('div', { class: 'modal' });
    const fechar = (valor) => {
      fundo.remove();
      soltarFoco();
      resolve(valor);
    };
    const marcarTodos = (v) => caixas.forEach((c) => (c.checked = v));
    fundo.append(
      el(
        'div',
        { class: 'modal-caixa' },
        el(
          'div',
          { class: 'aviso' },
          el('h2', { class: 't-title' }, `Reimprimir o pedido ${String(p.numero).padStart(4, '0')}`),
          p.erro && el('p', { class: 'editor-alerta' }, el('span', {}, p.erro)),
          el('p', {}, `${foram.length ? 'O que já foi para a impressora está desmarcado. Confira as folhas que saíram.' : 'Desmarque o que já saiu certo.'} Antes, confira se a fila de impressão do Windows está vazia.`),
          el('div', { class: 'chips' }, botao('Marcar tudo', { onclick: () => marcarTodos(true) }), botao('Desmarcar tudo', { onclick: () => marcarTodos(false) })),
          el('div', { class: 'lista-reimprimir' }, itens.map((i, k) => el('label', { class: 'chave-item' }, caixas[k], el('span', {}, descr(i))))),
          el(
            'div',
            { class: 'modal-acoes' },
            botao('Cancelar', { onclick: () => fechar(null) }),
            botao('Reimprimir marcadas', {
              variante: 'primary',
              iconeNome: 'impressora',
              onclick: () => {
                const n = caixas.filter((c) => c.checked).map((c) => Number(c.dataset.n));
                if (n.length) fechar(n);
              },
            }),
          ),
        ),
      ),
    );
    $('#modais').append(fundo);
    const soltarFoco = focarJanela($('.modal-caixa', fundo), () => fechar(null));
  });
}

/** Pedidos sendo reimpressos agora (o botão da linha fica travado, mesmo se a tabela for refeita). */
const reimprimindo = new Set();
function marcarReimpressao(id, sim) {
  if (sim) reimprimindo.add(id);
  else reimprimindo.delete(id);
  const b = $(`[data-reimprimir="${id}"]`);
  if (!b) return;
  if (sim) b.setAttribute('aria-busy', 'true');
  else b.removeAttribute('aria-busy');
  $('span', b).textContent = sim ? 'Reimprimindo…' : 'Reimprimir';
}

async function reimprimir(p) {
  if (reimprimindo.has(p.id)) return;
  const urls = [];
  if (!p.itens.some((i) => i.recebido)) throw new Error('Este pedido não tem fotos gravadas.');
  const escolhidos = await escolherItens(p);
  if (!escolhidos) return;
  // só baixa as fotos para o navegador se a impressão direta pelo Windows não resolver
  const montar = async () => {
    const grupos = new Map();
    for (const item of p.itens.filter((i) => i.recebido && escolhidos.includes(i.n))) {
      const resp = await fetch(`/api/admin/pedidos/${p.id}/itens/${item.n}`, { headers: { 'X-Admin': token } });
      if (!resp.ok) throw Object.assign(new Error('Não encontrei os arquivos deste pedido.'), { status: resp.status });
      const url = URL.createObjectURL(await resp.blob());
      urls.push(url);
      const g = grupos.get(item.formato) || { formato: { id: item.formato, largura: item.largura, altura: item.altura }, folhas: [] };
      for (let c = 0; c < item.copias; c++) g.folhas.push(url);
      grupos.set(item.formato, g);
    }
    return [...grupos.values()];
  };
  marcarReimpressao(p.id, true);
  try {
    await imprimirPedido({
      pedidoId: p.id,
      grupos: montar,
      modo: dados.config.modoImpressao,
      itens: escolhidos,
      aoEnviar: (folha, total) => {
        const b = $(`[data-reimprimir="${p.id}"] span`);
        if (b) b.textContent = `Folha ${folha} de ${total}…`;
      },
    });
    modal('Enviado para a impressora', `${plural(escolhidos.length, 'item reenviado', 'itens reenviados')} do pedido ${String(p.numero).padStart(4, '0')}.`, [['Entendi', null]]);
  } finally {
    marcarReimpressao(p.id, false);
    for (const u of urls) URL.revokeObjectURL(u);
  }
}

/* — configurações — */

/* Conferência dos campos: cada um tem uma regra (texto → mensagem de erro, ou '' se estiver certo).
   O aviso aparece embaixo do campo ao sair dele e some assim que o valor fica certo. */
const regras = new WeakMap();
let proximoId = 0;

function conferir(entrada) {
  const mensagem = regras.get(entrada)(entrada.value.trim());
  let alvo = entrada.nextElementSibling?.classList.contains('erro-campo') ? entrada.nextElementSibling : null;
  if (mensagem) {
    if (!alvo) {
      alvo = el('small', { class: 'erro-campo', role: 'alert', id: `erro-${++proximoId}` });
      entrada.after(alvo);
    }
    if (alvo.textContent !== mensagem) alvo.textContent = mensagem;
    entrada.setAttribute('aria-invalid', 'true');
  } else {
    alvo?.remove();
    entrada.removeAttribute('aria-invalid');
  }
  const descricao = [mensagem && alvo.id, entrada.dataset.dica].filter(Boolean).join(' ');
  if (descricao) entrada.setAttribute('aria-describedby', descricao);
  else entrada.removeAttribute('aria-describedby');
  return !mensagem;
}
const comRegra = (entrada, regra) => {
  regras.set(entrada, regra);
  return entrada;
};

/** Aceita 2,50 · 2.50 · R$ 1.250,00. Devolve NaN quando não dá para ter certeza do valor. */
function lerPreco(v) {
  const s = String(v).replace(/^\s*R\$/i, '').trim();
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) return Number(s.replaceAll('.', '').replace(',', '.'));
  return /^\d+([.,]\d{1,2})?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
}
/** Medida em milímetros: 102 · 101,6 · 101.6 */
const lerMedida = (v) => (/^\d+([.,]\d+)?$/.test(String(v).trim()) ? Number(String(v).trim().replace(',', '.')) : NaN);
const comVirgula = (n) => String(n).replace('.', ',');

const dentro = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const regraNome = (exemplo) => (v) => (v ? '' : `Escreva um nome. Exemplo: ${exemplo}`);
const regraPreco = (v) => (dentro(lerPreco(v), 0, 9999) ? '' : 'Escreva o preço. Exemplo: 2,50 (ou 0)');
const regraMedida = (min, max, exemplo) => (v) => (dentro(lerMedida(v), min, max) ? '' : `De ${min} a ${max} mm. Exemplo: ${exemplo}`);
const regraInteiro = (min, max, exemplo) => (v) => (/^\d+$/.test(v) && dentro(Number(v), min, max) ? '' : `Número inteiro de ${min} a ${max}. Exemplo: ${exemplo}`);
const regraEndereco = (v) => {
  try {
    if (!v || /^https?:$/.test(new URL(v).protocol)) return '';
  } catch {}
  return 'Escreva o endereço inteiro. Exemplo: https://fotos.sualoja.com.br';
};
const regraPin = (v) => (!v || /^\d{4,8}$/.test(v) ? '' : 'De 4 a 8 números, sem letras. Exemplo: 482615');

function campo(rotulo, entrada, dica) {
  const small = dica && el('small', { id: `dica-${++proximoId}` }, dica);
  // o nome do campo é só o rótulo; a dica e o aviso de erro entram como descrição
  entrada.setAttribute('aria-label', rotulo);
  if (small) {
    entrada.dataset.dica = small.id;
    entrada.setAttribute('aria-describedby', small.id);
  }
  return el('label', { class: 'campo' }, el('span', {}, rotulo), entrada, small);
}
const texto = (nome, valor, extra = {}) => el('input', { type: 'text', name: nome, value: valor ?? '', ...extra });
const numero = (nome, valor, extra = {}) => el('input', { type: 'number', name: nome, value: String(valor), inputmode: 'decimal', ...extra });
function chave(nome, rotulo, ligado) {
  return el('label', { class: 'chave' }, el('input', { type: 'checkbox', name: nome, checked: ligado }), el('span', { class: 'chave-trilho', 'aria-hidden': 'true' }), el('span', {}, rotulo));
}

function linhaFormato(f) {
  const tr = el(
    'tr',
    {},
    el('td', {}, el('input', { type: 'checkbox', 'data-f': 'ativo', checked: f.ativo, 'aria-label': 'Ativo' })),
    el('td', {}, comRegra(el('input', { type: 'text', 'data-f': 'nome', value: f.nome, maxlength: '20', 'aria-label': 'Nome' }), regraNome('10x15'))),
    el('td', {}, comRegra(el('input', { type: 'text', inputmode: 'decimal', 'data-f': 'largura', value: comVirgula(f.largura), 'aria-label': 'Largura em mm' }), regraMedida(20, 620, '102'))),
    el('td', {}, comRegra(el('input', { type: 'text', inputmode: 'decimal', 'data-f': 'altura', value: comVirgula(f.altura), 'aria-label': 'Altura em mm' }), regraMedida(20, 620, '152'))),
    el('td', {}, comRegra(el('input', { type: 'text', inputmode: 'decimal', 'data-f': 'preco', value: comVirgula(f.preco.toFixed(2)), 'aria-label': 'Preço por cópia' }), regraPreco)),
    el('td', {}, botao('', { iconeNome: 'lixo', 'aria-label': 'Remover tamanho', onclick: () => tr.remove() })),
  );
  tr.dataset.id = f.id || '';
  return tr;
}

function montarForm() {
  const c = dados.config;
  const corpo = el('tbody', {}, c.formatos.map(linhaFormato));
  const rede = dados.enderecos.length ? dados.enderecos.map((e) => `${e.url} (${e.nome})`).join(' · ') : 'nenhuma rede encontrada';
  const bloco = (titulo, classe, ...filhos) => el('fieldset', { class: `bloco ${classe}` }, el('legend', {}, titulo), ...filhos);
  $('#form').replaceChildren(
    bloco(
      'Tamanhos de foto',
      'largo',
      el('small', {}, 'Todos os tamanhos vêm ativos. Desative os que o papel carregado na impressora não consegue fazer. O primeiro da lista é o tamanho inicial das fotos. Medidas do papel em milímetros (lado menor primeiro).'),
      el('table', { class: 'formatos', id: 'tabela-formatos' }, el('thead', {}, el('tr', {}, ...['Ativo', 'Nome', 'Largura (mm)', 'Altura (mm)', 'Preço (R$)', ''].map((t) => el('th', {}, t)))), corpo),
      el('div', {}, botao('Adicionar tamanho', { iconeNome: 'mais', onclick: () => corpo.append(linhaFormato({ nome: '', largura: 102, altura: 152, preco: 0, ativo: true })) })),
    ),
    bloco(
      'Produtos com foto',
      'largo',
      el('small', {}, 'O cliente ajusta a posição e o zoom da foto na janela do gabarito. Todos usam o rolo de 6". Na polaroid, no ímã, na bolinha e no 5x7 cada foto ocupa uma janela e o preço é por unidade; nas fotos 3x4 e no calendário a mesma foto preenche a folha e o preço é por folha.'),
      el(
        'table',
        { class: 'formatos', id: 'tabela-modelos' },
        el('thead', {}, el('tr', {}, ...['Ativo', 'Nome', 'Na folha', 'Preço (R$)'].map((t) => el('th', {}, t)))),
        el(
          'tbody',
          {},
          (c.modelos || []).map((m) => {
            const mm = m.folha.largura / m.mascara.largura;
            const j = m.janelas[0];
            const cm = (v) => ((v * mm) / 10).toFixed(1).replace('.', ',');
            const medida = `${cm(j.l)} × ${cm(j.a)} cm${j.forma === 'elipse' ? ' (redonda)' : ''}`;
            const iguais = m.janelas.filter((x) => x.l === j.l && x.a === j.a).length;
            const maior = m.janelas.find((x) => x.l !== j.l);
            const dims = (o) => [o.largura, o.altura].map((v) => Math.round(v / 10)).sort((x, y) => x - y).join('x');
            const ondeSai = dims(m.folha) === dims(m.papel) ? `papel ${dims(m.papel)}` : `folha ${dims(m.folha)}, sai em papel ${dims(m.papel)}`;
            const descricao = m.polaroid
              ? `${m.janelas.length} cartões de ${cm(m.cartoes[0].l)} × ${cm(m.cartoes[0].a)} cm, foto de ${medida} e escrita · ${ondeSai} · preço por unidade`
              : m.cartoes
                ? `${iguais} de ${medida} · ${ondeSai} · moldura branca, preta ou creme · uma foto por janela, preço por unidade`
                : m.janelas.length === 1
                ? `foto de ${medida} · ${ondeSai} · preço por folha`
                : `${iguais} de ${medida}${maior ? ` + 1 de ${cm(maior.l)} × ${cm(maior.a)} cm` : ''} · ${ondeSai} · ${m.repetir ? 'mesma foto, preço por folha' : 'uma foto por janela, preço por unidade'}`;
            const tr = el(
              'tr',
              {},
              el('td', {}, el('input', { type: 'checkbox', 'data-m': 'ativo', checked: m.ativo, 'aria-label': 'Ativo' })),
              el('td', {}, comRegra(el('input', { type: 'text', 'data-m': 'nome', value: m.nome, maxlength: '30', 'aria-label': 'Nome' }), regraNome('Ímã 6,5x9'))),
              el('td', {}, descricao),
              el('td', {}, comRegra(el('input', { type: 'text', inputmode: 'decimal', 'data-m': 'preco', value: comVirgula(m.preco.toFixed(2)), 'aria-label': 'Preço' }), regraPreco)),
            );
            tr.dataset.id = m.id;
            return tr;
          }),
        ),
      ),
    ),
    bloco(
      'Loja',
      '',
      campo('Nome da loja', comRegra(texto('loja', c.loja, { maxlength: '60' }), regraNome('Amor por Fotos'))),
      campo('Frase da tela inicial', comRegra(texto('chamada', c.chamada, { maxlength: '80' }), (v) => (v ? '' : 'Escreva uma frase. Exemplo: Revele suas fotos na hora'))),
      campo('Mensagem ao terminar', texto('mensagemFinal', c.mensagemFinal, { maxlength: '160' })),
    ),
    bloco(
      'Pedido',
      '',
      chave('mostrarPrecos', 'Mostrar preços e total (pagamento no balcão)', c.mostrarPrecos),
      el('small', {}, 'O programa nunca cobra. Com esta opção ligada, ele só mostra o total para o cliente pagar no balcão.'),
      el('div', { class: 'dupla' }, campo('Máximo de fotos por pedido', comRegra(numero('maxFotos', c.maxFotos, { min: '1', max: '500' }), regraInteiro(1, 500, 300))), campo('Máximo de cópias por foto', comRegra(numero('maxCopias', c.maxCopias, { min: '1', max: '99' }), regraInteiro(1, 99, 20)))),
      chave('permitirBorda', 'Oferecer borda branca', c.permitirBorda),
      el('div', { class: 'dupla' }, campo('Largura da borda (mm)', comRegra(texto('bordaMm', comVirgula(c.bordaMm), { inputmode: 'decimal' }), regraMedida(0, 20, '4'))), campo('Voltar ao início sem toque (s)', comRegra(numero('ociosoSeg', c.ociosoSeg, { min: '30', max: '900' }), regraInteiro(30, 900, 120)), 'Com um celular conectado, a tela de envio espera 3 vezes mais.')),
    ),
    bloco(
      'Fotos pelo celular (só no totem)',
      '',
      chave('internet', 'Receber pelo 4G/5G do cliente (sem Wi-Fi da loja)', c.internet),
      el('small', { id: 'estado-tunel' }, textoTunel()),
      campo('Endereço fixo do QR Code (opcional)', comRegra(texto('enderecoPublico', c.enderecoPublico, { placeholder: 'automático' }), regraEndereco), `Só preencha se você tiver um domínio próprio apontando para a porta ${dados.portaInternet} deste computador. Vazio, o totem escolhe sozinho. Rede local encontrada: ${rede}.`),
      el('div', { class: 'dupla' }, campo('Wi-Fi da loja (nome)', texto('wifi.ssid', c.wifi.ssid, { maxlength: '32' })), campo('Senha do Wi-Fi', texto('wifi.senha', c.wifi.senha, { maxlength: '63' }))),
      el('small', {}, 'O Wi-Fi é o plano B: se o totem ficar sem internet, o QR Code passa a usar a rede da loja e um segundo código conecta o celular do cliente a ela.'),
      chave('pendrive', 'Aceitar pendrive ou cartão', c.pendrive),
    ),
    bloco(
      'Impressão',
      '',
      chave('imprimir', 'Imprimir automaticamente ao confirmar', c.imprimir),
      campo(
        'Como imprimir',
        el(
          'select',
          { name: 'modoImpressao' },
          ...[
            ['auto', 'Automático (recomendado)'],
            ['windows', 'Só direto pelo Windows'],
            ['navegador', 'Só pelo navegador'],
          ].map(([valor, rotulo]) => el('option', { value: valor, selected: c.modoImpressao === valor }, rotulo)),
        ),
        'Automático: o totem manda direto para a impressora escolhendo o papel pelo driver; se isso não estiver disponível, imprime pelo navegador na impressora padrão. Troque aqui se um dos dois caminhos não sair bem no teste.',
      ),
      el('small', {}, `Desligado, o totem só grava as fotos prontas na pasta de pedidos (${dados.pastaPedidos}) para você imprimir por outro programa.`),
      el('div', { class: 'dupla' }, campo('Resolução (dpi)', comRegra(numero('dpi', c.dpi, { min: '150', max: '600' }), regraInteiro(150, 600, 300))), campo('Guardar pedidos por (dias)', comRegra(numero('diasGuardar', c.diasGuardar, { min: '0', max: '365' }), regraInteiro(0, 365, 7)), '0 = nunca apagar')),
    ),
    bloco('Segurança', '', campo('Novo PIN do painel', comRegra(texto('novoPin', '', { inputmode: 'numeric', maxlength: '8', placeholder: 'deixe vazio para manter' }), regraPin), 'De 4 a 8 números.')),
  );
}

/** Confere tudo antes de salvar; se algo estiver errado, avisa e leva até o primeiro campo. */
function podeSalvar(f) {
  const errados = $$('input', f).filter((x) => regras.has(x) && !conferir(x));
  const semTamanho = !$$('#tabela-formatos [data-f="ativo"]', f).some((x) => x.checked);
  const aviso = errados.length ? `Não salvei: ${plural(errados.length, 'campo precisa', 'campos precisam')} de correção.` : semTamanho ? 'Não salvei: deixe pelo menos um tamanho de foto ativo.' : '';
  $('#salvo').textContent = aviso;
  $('#salvo').classList.toggle('erro', !!aviso);
  if (aviso) (errados[0] || $('#tabela-formatos input', f))?.focus();
  return !aviso;
}

async function salvar() {
  const f = $('#form');
  if (!podeSalvar(f)) return;
  const v = (nome) => f.elements[nome];
  const novo = {
    loja: v('loja').value,
    chamada: v('chamada').value,
    mensagemFinal: v('mensagemFinal').value,
    mostrarPrecos: v('mostrarPrecos').checked,
    maxFotos: Number(v('maxFotos').value),
    maxCopias: Number(v('maxCopias').value),
    permitirBorda: v('permitirBorda').checked,
    bordaMm: lerMedida(v('bordaMm').value),
    ociosoSeg: Number(v('ociosoSeg').value),
    internet: v('internet').checked,
    enderecoPublico: v('enderecoPublico').value,
    wifi: { ssid: v('wifi.ssid').value, senha: v('wifi.senha').value, tipo: v('wifi.senha').value ? 'WPA' : 'nopass' },
    pendrive: v('pendrive').checked,
    imprimir: v('imprimir').checked,
    modoImpressao: v('modoImpressao').value,
    dpi: Number(v('dpi').value),
    diasGuardar: Number(v('diasGuardar').value),
    modelos: $$('#tabela-modelos tbody tr', f).map((tr) => {
      const c = (n) => $(`[data-m="${n}"]`, tr);
      return { id: tr.dataset.id, nome: c('nome').value, preco: lerPreco(c('preco').value), ativo: c('ativo').checked };
    }),
    formatos: $$('#tabela-formatos tbody tr', f).map((tr) => {
      const c = (n) => $(`[data-f="${n}"]`, tr);
      return { id: tr.dataset.id, nome: c('nome').value, largura: lerMedida(c('largura').value), altura: lerMedida(c('altura').value), preco: lerPreco(c('preco').value), ativo: c('ativo').checked };
    }),
  };
  const novoPin = v('novoPin').value.trim();
  f.inert = true; // o formulário é refeito com o que ficou salvo: nada digitado agora pode se perder
  const resp = await adm('/api/admin/config', { metodo: 'PUT', corpo: novo }).finally(() => (f.inert = false));
  if (novoPin) {
    await adm('/api/admin/pin', { metodo: 'POST', corpo: { novo: novoPin } });
    dados.pinPadrao = false;
    $('#faixa-pin').hidden = true;
  }
  dados.config = resp.config;
  dados.tunel = resp.tunel;
  avisarPrecoEscondido();
  montarForm();
  acompanharTunel();
  montarTeste();
  $('#salvo').textContent = `Salvo às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. Vale a partir do próximo cliente.`;
}

/** Preço cadastrado com "Mostrar preços" desligado: o total é gravado, mas o cliente não vê. */
function avisarPrecoEscondido() {
  const c = dados.config;
  const temPreco = [...c.formatos, ...(c.modelos || [])].some((x) => x.ativo && x.preco > 0);
  $('#faixa-preco').hidden = c.mostrarPrecos || !temPreco;
}

/** Liga só esta opção; o que estiver sendo editado no formulário continua como está. */
async function ligarPrecos() {
  dados.config.mostrarPrecos = (await adm('/api/admin/config', { metodo: 'PUT', corpo: { mostrarPrecos: true } })).config.mostrarPrecos;
  $('#form').elements.mostrarPrecos.checked = true;
  avisarPrecoEscondido();
  $('#salvo').textContent = 'Preços à mostra a partir do próximo cliente.';
  $('#salvo').classList.remove('erro');
  await carregarPedidos(); // o total do dia passa a aparecer
}

/* — túnel da internet — */

function textoTunel() {
  const t = dados.tunel || { estado: 'desligado' };
  if (dados.config.enderecoPublico) return 'O QR Code usa o endereço fixo informado abaixo.';
  if (!dados.config.internet) return 'Desligado: o celular do cliente precisa estar no Wi-Fi da loja.';
  return {
    ativo: `Funcionando: o QR Code leva para ${t.url}`,
    conectando: 'Conectando à internet… o QR Code usa o Wi-Fi da loja enquanto isso.',
    baixando: 'Baixando o programa do túnel (só na primeira vez)…',
    erro: `Sem conexão no momento (${t.erro}). O totem tenta de novo sozinho e usa o Wi-Fi da loja enquanto isso.`,
    desligado: dados.totemEmUso ? 'Ligando…' : 'Liga sozinho quando a tela do totem for aberta. No balcão não é usado.',
  }[t.estado];
}

/** Enquanto o túnel está subindo, consulta o estado de novo para atualizar o texto. */
let relogioTunel = null;
function acompanharTunel() {
  clearTimeout(relogioTunel);
  const alvo = $('#estado-tunel');
  if (alvo) alvo.textContent = textoTunel();
  if (!dados.config.internet || dados.tunel?.estado === 'ativo') return;
  relogioTunel = setTimeout(async () => {
    try {
      dados.tunel = (await adm('/api/admin/config')).tunel;
    } catch {
      return;
    }
    acompanharTunel();
  }, 3000);
}

/* — verificação — */

const ROTULO_ESTADO = { ok: 'Certo', aviso: 'Atenção', erro: 'Resolver' };

async function verificar() {
  const alvo = $('#ver-lista');
  $('#ver-resumo').textContent = 'Verificando…';
  $('#ver-resumo').className = 'ver-resumo';
  const r = await adm('/api/admin/diagnostico');
  const erros = r.itens.filter((i) => i.estado === 'erro').length;
  const avisos = r.itens.filter((i) => i.estado === 'aviso').length;
  $('#ver-resumo').textContent = erros
    ? `${plural(erros, 'item precisa', 'itens precisam')} ser resolvido${erros === 1 ? '' : 's'} antes de abrir para os clientes.`
    : avisos
      ? `Pode funcionar, mas ${plural(avisos, 'item merece', 'itens merecem')} sua atenção. Depois, imprima a página de teste e faça um pedido de teste pelo celular.`
      : 'Tudo certo por aqui. Para fechar, imprima a página de teste e faça um pedido de teste pelo celular.';
  $('#ver-resumo').classList.add(erros ? 'erro' : avisos ? 'aviso' : 'ok');
  $('#abas [data-aba="verificacao"]').classList.toggle('pendente', erros > 0);
  alvo.replaceChildren(
    ...r.itens.map((i) =>
      el(
        'li',
        { class: `ver-item ${i.estado}` },
        el('span', { class: 'ver-estado' }, ROTULO_ESTADO[i.estado]),
        el('div', {}, el('strong', {}, i.titulo), el('p', {}, i.texto), i.acao && el('p', { class: 'ver-acao' }, i.acao)),
      ),
    ),
  );
}

/* — impressora — */

function desenharImpressoras(r) {
  const resumo = $('#imp-resumo');
  const lista = $('#imp-lista');
  $('#imp-preferencias').hidden = !r.windows;
  if (!r.windows) {
    resumo.textContent = 'Este computador não é Windows: o programa imprime na impressora padrão do sistema.';
    lista.replaceChildren();
    return;
  }
  if (!r.impressoras.length) {
    resumo.textContent = 'Nenhuma impressora instalada no Windows. Ligue a impressora pelo cabo USB, instale o driver e toque em “Atualizar lista”.';
    lista.replaceChildren();
    return;
  }
  const emUso = r.impressoras.find((i) => i.padrao);
  resumo.textContent = emUso ? `O programa imprime em: ${emUso.nome}.` : 'Nenhuma impressora está como padrão. Toque em “Usar esta” na impressora de fotos.';
  lista.replaceChildren(
    ...r.impressoras.map((i) =>
      el(
        'li',
        { class: i.padrao ? 'em-uso' : '' },
        el(
          'span',
          { class: 'imp-nome' },
          el('strong', {}, i.nome),
          i.excluindo
            ? el('small', { class: 'alerta' }, 'O Windows está removendo esta impressora — cancele os documentos da fila dela')
            : i.desligada
              ? el('small', { class: 'alerta' }, 'Desligada ou sem cabo')
              : i.problema
                ? el('small', { class: 'alerta' }, `A impressora avisa: ${i.problema}`)
                : el('small', {}, i.virtual ? 'Não imprime em papel' : i.driver || 'Pronta'),
          i.fila?.length
            ? el(
                'small',
                { class: i.fila.some((j) => j.erro) ? 'alerta' : '' },
                `Na fila: ${plural(i.fila.length, 'documento', 'documentos')}${i.fila.some((j) => j.erro) ? ` — ${plural(i.fila.filter((j) => j.erro).length, 'com erro', 'com erro')}` : ''}`,
              )
            : null,
        ),
        i.padrao
          ? el('span', { class: 'af-badge af-badge-novo' }, 'Em uso')
          : botao('Usar esta', { variante: i.virtual || i.excluindo ? '' : 'primary', disabled: i.excluindo || null, onclick: (e) => usarImpressora(e.currentTarget, i.nome) }),
      ),
    ),
  );
}

/** Troca a impressora; enquanto o Windows responde, nenhuma outra pode ser escolhida. */
async function usarImpressora(b, nome) {
  if ($('#imp-lista [aria-busy="true"]')) return;
  await trabalhar(b, 'Trocando…', () => adm('/api/admin/impressora', { metodo: 'POST', corpo: { nome } }).then(desenharImpressoras));
}

const carregarImpressoras = () => adm('/api/admin/impressoras').then(desenharImpressoras);

/* — página de teste — */

function montarTeste() {
  const ativos = dados.config.formatos.filter((f) => f.ativo);
  if (!ativos.some((f) => f.id === formatoTeste)) formatoTeste = ativos[0].id;
  $('#teste-tamanhos').replaceChildren(
    ...ativos.map((f) =>
      el('button', { type: 'button', class: 'af-chip', 'aria-pressed': String(f.id === formatoTeste), onclick: () => { formatoTeste = f.id; montarTeste(); } }, f.nome),
    ),
  );
}

function paginaTeste(f, dpi) {
  const mm = dpi / 25.4;
  const W = Math.round(f.largura * mm);
  const H = Math.round(f.altura * mm);
  const c = el('canvas', { width: String(W), height: String(H) });
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, W, H);
  // moldura externa rente à borda do papel e moldura de segurança a 5 mm
  x.strokeStyle = '#be202f';
  x.lineWidth = Math.max(2, mm * 0.5);
  x.strokeRect(x.lineWidth / 2, x.lineWidth / 2, W - x.lineWidth, H - x.lineWidth);
  x.strokeStyle = '#16706e';
  x.setLineDash([mm * 2, mm * 2]);
  x.strokeRect(5 * mm, 5 * mm, W - 10 * mm, H - 10 * mm);
  x.setLineDash([]);
  // régua de 10 em 10 mm nas quatro bordas
  x.fillStyle = '#1d2b2a';
  for (let d = 10; d < f.largura; d += 10) { x.fillRect(d * mm, 0, 2, 3 * mm); x.fillRect(d * mm, H - 3 * mm, 2, 3 * mm); }
  for (let d = 10; d < f.altura; d += 10) { x.fillRect(0, d * mm, 3 * mm, 2); x.fillRect(W - 3 * mm, d * mm, 3 * mm, 2); }
  // faixas de cor e degradê
  const cores = ['#43bbb9', '#16706e', '#be202f', '#f2c14e', '#1d2b2a', '#888888', '#ffffff'];
  const fx = 12 * mm, fw = W - 24 * mm, fy = H * 0.56, fh = 14 * mm;
  cores.forEach((cor, i) => { x.fillStyle = cor; x.fillRect(fx + (fw / cores.length) * i, fy, fw / cores.length + 1, fh); });
  const g = x.createLinearGradient(fx, 0, fx + fw, 0);
  g.addColorStop(0, '#000'); g.addColorStop(1, '#fff');
  x.fillStyle = g;
  x.fillRect(fx, fy + fh + 3 * mm, fw, 8 * mm);
  x.strokeStyle = '#1d2b2a'; x.lineWidth = 2;
  x.strokeRect(fx, fy, fw, fh); x.strokeRect(fx, fy + fh + 3 * mm, fw, 8 * mm);
  x.fillStyle = '#1d2b2a';
  x.textAlign = 'center';
  x.font = `600 ${9 * mm}px Fraunces, Georgia, serif`;
  x.fillText(dados.config.loja, W / 2, H * 0.24, W - 24 * mm);
  x.font = `700 ${6.5 * mm}px Figtree, sans-serif`;
  x.fillText(`Teste ${f.nome}`, W / 2, H * 0.34);
  x.font = `400 ${3.6 * mm}px Figtree, sans-serif`;
  x.fillText(`Papel ${f.largura} × ${f.altura} mm · ${dpi} dpi`, W / 2, H * 0.40);
  x.fillText('A linha vermelha deve ficar rente às quatro bordas.', W / 2, H * 0.46, W - 16 * mm);
  x.fillText('A linha tracejada fica a 5 mm da borda.', W / 2, H * 0.50, W - 16 * mm);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.95));
}

async function imprimirTeste() {
  const f = dados.config.formatos.find((x) => x.id === formatoTeste);
  await document.fonts.ready;
  const folha = await paginaTeste(f, dados.config.dpi);
  const modo = dados.config.modoImpressao;
  let motivo = '';
  if (modo !== 'navegador') {
    const r = await adm(`/api/admin/teste-impressao?formato=${encodeURIComponent(f.id)}`, { metodo: 'POST', bruto: folha });
    if (r.ok) return modal('Teste enviado', `Foi para a impressora ${r.impressora}, no papel “${r.papel}” do driver. Confira se a linha vermelha ficou rente às quatro bordas.`, [['Entendi', null]]);
    if (modo === 'windows' || r.fase === 'impressao') return modal('O teste não saiu', `${r.erro} Veja a aba Verificação.`, [['Entendi', null]]);
    motivo = r.erro;
  }
  const url = URL.createObjectURL(folha);
  try {
    await imprimirGrupos([{ formato: f, folhas: [url] }]);
  } finally {
    URL.revokeObjectURL(url);
  }
  modal('Teste enviado pelo navegador', `${motivo ? `A impressão direta não estava disponível (${motivo}) — ` : ''}o teste foi para a impressora padrão do Windows, no papel definido nas preferências do driver.`, [['Entendi', null]]);
}

/* ───────────── eventos ───────────── */

aplicarIcones();
montarPin();
for (const voltar of $$('a.voltar')) {
  let destino = '/';
  try {
    if (document.referrer && new URL(document.referrer).pathname.startsWith('/totem')) destino = '/totem';
  } catch {}
  voltar.href = destino;
  voltar.addEventListener('click', (e) => {
    // aberto pelo botão "Painel" do balcão: só fecha esta janela, o pedido continua na outra
    if (window.opener && !window.opener.closed) {
      e.preventDefault();
      window.close();
    }
  });
}
for (const b of $$('#abas .af-chip')) b.addEventListener('click', () => trocarAba(b.dataset.aba));
// confere cada campo ao sair dele; enquanto houver aviso, reconfere a cada letra para ele sumir logo
$('#form').addEventListener('focusout', (e) => regras.has(e.target) && conferir(e.target));
$('#form').addEventListener('input', (e) => {
  if (regras.has(e.target) && e.target.hasAttribute('aria-invalid')) conferir(e.target);
  $('#salvo').textContent = '';
});
for (const [id, rotulo, fn] of [
  ['#atualizar', 'Atualizando…', carregarPedidos],
  ['#pasta', 'Abrindo a pasta…', () => adm('/api/admin/pasta', { metodo: 'POST', corpo: {} })],
  ['#salvar', 'Salvando…', salvar],
  ['#ligar-precos', 'Ligando…', ligarPrecos],
  ['#teste', 'Enviando teste…', imprimirTeste],
  ['#ver-de-novo', 'Verificando…', verificar],
  ['#imp-atualizar', 'Atualizando…', carregarImpressoras],
  ['#imp-preferencias', 'Abrindo…', () => adm('/api/admin/impressora/preferencias', { metodo: 'POST' })],
  ['#teclado', 'Abrindo…', () => adm('/api/admin/teclado', { metodo: 'POST' })],
]) {
  $(id).addEventListener('click', (e) => trabalhar(e.currentTarget, rotulo, fn));
}
$('#encerrar').addEventListener('click', () =>
  modal('Fechar o programa?', 'A janela de revelação e o servidor serão encerrados. Para abrir de novo, use o atalho “Iniciar-Revelacao”.', [
    ['Cancelar', null],
    ['Fechar programa', () => trabalhar($('#encerrar'), 'Fechando…', () => adm('/api/admin/encerrar', { metodo: 'POST' }).then(() => document.body.replaceChildren(el('p', { class: 'vazio t-lead' }, 'Programa encerrado. Você já pode fechar esta janela.'))))],
  ]),
);

if (token) abrirPainel().catch(sair);
