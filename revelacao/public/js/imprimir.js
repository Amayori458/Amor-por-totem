/* Impressão pelo navegador. Com o Chrome/Edge aberto pelo "Iniciar-Totem.bat"
   (--kiosk-printing), window.print() manda direto para a impressora padrão do Windows. */

import { api, plural } from './comum.js';

const LOTE = 25; // folhas por trabalho de impressão

function raiz() {
  let r = document.getElementById('impressao');
  if (!r) {
    r = document.createElement('div');
    r.id = 'impressao';
    document.body.append(r);
  }
  return r;
}

function estiloPagina() {
  let s = document.getElementById('impressao-pagina');
  if (!s) {
    s = document.createElement('style');
    s.id = 'impressao-pagina';
    document.head.append(s);
  }
  return s;
}

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

function mandarImprimir() {
  return new Promise((resolve) => {
    let feito = false;
    const fim = () => {
      if (feito) return;
      feito = true;
      window.removeEventListener('afterprint', fim);
      resolve();
    };
    window.addEventListener('afterprint', fim);
    window.print(); // com diálogo, só retorna quando ele fecha
    setTimeout(fim, 1500);
  });
}

/**
 * @param {Array<{formato:{largura:number, altura:number}, folhas:string[]}>} grupos
 *        Um grupo por tamanho de papel; `folhas` são URLs de imagens já no tamanho final
 *        (repita a URL para imprimir mais de uma cópia).
 * @param {(feitas:number, total:number)=>void} [progresso]
 */
export async function imprimirGrupos(grupos, progresso) {
  const total = grupos.reduce((s, g) => s + g.folhas.length, 0);
  let feitas = 0;
  const r = raiz();
  const estilo = estiloPagina();
  try {
    for (const g of grupos) {
      const { largura, altura } = g.formato;
      estilo.textContent = `@page { size: ${largura}mm ${altura}mm; margin: 0; } @media print { #impressao .folha { width: ${largura}mm; height: ${altura}mm; } }`;
      for (let i = 0; i < g.folhas.length; i += LOTE) {
        const lote = g.folhas.slice(i, i + LOTE);
        const imagens = lote.map((url) => {
          const img = new Image();
          img.src = url;
          const folha = document.createElement('div');
          folha.className = 'folha';
          folha.append(img);
          return { folha, img };
        });
        r.replaceChildren(...imagens.map((x) => x.folha));
        await Promise.all(imagens.map((x) => x.img.decode().catch(() => {})));
        await pausa(60);
        await mandarImprimir();
        feitas += lote.length;
        if (progresso) progresso(feitas, total);
        await pausa(400);
      }
    }
  } finally {
    r.replaceChildren();
  }
}

/**
 * Imprime um pedido já gravado no totem.
 *   modo 'windows'   — direto pelo Windows (escolhe impressora e papel pelo driver)
 *   modo 'navegador' — pelo navegador, na impressora padrão
 *   modo 'auto'      — direto; o que falhar ANTES de ir para a impressora sai pelo navegador
 * `grupos` é a lista usada pelo navegador ({formato:{id,largura,altura}, folhas:[url]}) ou
 * uma função que a monta só se for preciso.
 * Devolve { via: 'windows' | 'navegador' | 'misto', detalhes }.
 */
export async function imprimirPedido({ pedidoId, grupos, modo = 'auto', progresso, itens = null }) {
  let direto = [];
  if (modo !== 'navegador') {
    let r;
    try {
      r = await api(`/api/pedidos/${pedidoId}/imprimir`, { metodo: 'POST', corpo: itens ? { itens } : {} });
    } catch (e) {
      // não deu para saber se o programa chegou a mandar algo para a impressora: nada de reimprimir
      throw Object.assign(new Error(`Não recebi a resposta da impressão (${e.message}).`), { impressao: true });
    }
    direto = r.grupos || [];
    // qualquer falha depois de começar a mandar folhas: para tudo e avisa (reimprimir aqui repetiria fotos)
    const parou = direto.find((g) => !g.ok && g.fase !== 'preparo');
    if (parou) {
      const prontos = direto.filter((g) => g.ok).map((g) => `${g.nome}: ${plural(g.total, 'folha enviada', 'folhas enviadas')}`);
      const quanto = parou.enviadas != null ? `${parou.enviadas} de ${parou.total} folhas de ${parou.nome} foram para a impressora` : `parte das folhas de ${parou.nome} pode ter ido para a impressora`;
      throw Object.assign(new Error(`A impressão parou: ${quanto} (${parou.erro}).${prontos.length ? ` Já tinham ido: ${prontos.join('; ')}.` : ''}`), { impressao: true });
    }
    const excluida = direto.find((g) => !g.ok && g.codigo === 'impressora-excluida');
    if (excluida) {
      throw new Error(
        `Nada foi impresso: o Windows está removendo a impressora “${excluida.impressora || 'escolhida'}” (normalmente sobram documentos presos na fila dela). ` +
          'No Windows, abra a fila de impressão da ASK-400 e cancele todos os documentos; depois, no Painel → Impressora, toque em “Atualizar lista” e em “Usar esta” na ASK-400 que estiver funcionando.',
      );
    }
    if (r.ok) return { via: 'windows', detalhes: direto };
    if (modo === 'windows') throw new Error(direto.find((g) => !g.ok)?.erro || r.erro || 'A impressão direta não respondeu.');
  }
  const todos = typeof grupos === 'function' ? await grupos() : grupos;
  const feitos = new Set(direto.filter((g) => g.ok).map((g) => g.formato));
  const pendentes = todos.filter((g) => !feitos.has(g.formato.id));
  await imprimirGrupos(pendentes, progresso);
  return { via: feitos.size ? 'misto' : 'navegador', detalhes: direto };
}
