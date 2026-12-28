// Partilhar a página: o link leva dentro dele as estatísticas, tal como estão
// nesse dia. Vai tudo depois do "#", que o navegador nunca envia ao servidor:
// nada fica guardado, e o link não tem nenhuma chave das contas.
//
//   https://piratestats.stream/#p=<base64url>
//
// O que vai: os filmes vistos (id do IMDb, a hora em que foram vistos e quantas
// vezes), as séries (o mesmo, e os episódios) e o nome, se a pessoa o quiser. O
// resto (capas, géneros, realizadores…) vem do Cinemeta e da Wikidata, como no
// painel. Não vão os filmes que ficaram a meio, nem o fuso horário: as horas são
// as do relógio de quem partilha, escritas como se fossem UTC.
//
// Os números são escritos bit a bit para o link ficar curto (cerca de 5 bytes
// por filme), porque há aplicações de mensagens que cortam os links compridos.

import { partes, posterDe } from './estatisticas.js';

// 1: até à 1.8.0, sem as vezes das séries e só com o tempo a dar dos filmes.
// 2: na 1.9.0, com o tempo a dar e a data mais antiga dos filmes e das séries juntos.
const VERSAO = 3;
const HORA = 3600000;
const MODOS = ['conta', 'nuvio', 'juntos'];
const CONTAS = ['stremio', 'nuvio'];
export const MAX_NOME = 40;
// Mais episódios com data do que isto, só num link feito para bloquear a página de quem o abre.
const MAX_DATAS = 200000;
// Daqui para cima, há aplicações que não aceitam o link (uma mensagem do Discord tem 2000 carateres).
export const LINK_COMPRIDO = 1900;

// ——— Bits ———

class Escritor {
  bytes = [];
  livres = 0; // bits por usar no último byte
  bits(n, quantos) {
    for (let i = quantos - 1; i >= 0; i--) {
      if (!this.livres) { this.bytes.push(0); this.livres = 8; }
      this.livres -= 1;
      if (Math.floor(n / 2 ** i) % 2) this.bytes[this.bytes.length - 1] |= 1 << this.livres;
    }
  }
  // Números de tamanho livre: em grupos de `grupo` bits, cada um com um bit a dizer se há mais.
  livre(n, grupo = 4) {
    const g = [];
    do { g.unshift(n % 2 ** grupo); n = Math.floor(n / 2 ** grupo); } while (n);
    g.forEach((x, i) => { this.bits(i < g.length - 1 ? 1 : 0, 1); this.bits(x, grupo); });
  }
  // Rice: bom para as diferenças entre números ordenados. Os poucos muito grandes vão por extenso.
  rice(n, k) {
    const q = Math.floor(n / 2 ** k);
    if (q >= 12) { this.bits(2 ** 12 - 1, 12); this.livre(n, 7); return; }
    this.bits(2 ** (q + 1) - 2, q + 1);
    this.bits(n % 2 ** k, k);
  }
  texto(s) {
    const b = new TextEncoder().encode(s);
    this.livre(b.length);
    for (const x of b) this.bits(x, 8);
  }
}

class Leitor {
  posicao = 0;
  constructor(bytes) { this.dados = bytes; }
  bits(quantos) {
    let n = 0;
    for (let i = 0; i < quantos; i++) {
      const byte = this.dados[this.posicao >> 3];
      if (byte === undefined) throw new Error('link incompleto');
      n = n * 2 + ((byte >> (7 - (this.posicao & 7))) & 1);
      this.posicao += 1;
    }
    return n;
  }
  livre(grupo = 4) {
    let n = 0;
    for (;;) {
      const mais = this.bits(1);
      n = n * 2 ** grupo + this.bits(grupo);
      if (n > Number.MAX_SAFE_INTEGER) throw new Error('link estragado');
      if (!mais) return n;
    }
  }
  rice(k) {
    let q = 0;
    while (q < 12 && this.bits(1)) q += 1;
    return q === 12 ? this.livre(7) : q * 2 ** k + this.bits(k);
  }
  texto() {
    const n = this.livre();
    if (n > (this.dados.length - (this.posicao >> 3))) throw new Error('link estragado');
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from({ length: n }, () => this.bits(8)));
  }
}

const paraBase64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deBase64 = (texto) => Uint8Array.from(atob(texto.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// Um byte a somar tudo, no fim: um link cortado ou com uma letra trocada dá erro
// em vez de estatísticas erradas.
const soma = (bytes) => bytes.reduce((s, b) => (s * 31 + b) % 65521, 7);

// ——— Títulos ———

// Os ids do IMDb vão como número. Os que têm zeros a mais ou outra forma (de
// outros catálogos) vão por extenso, com o nome, que o Cinemeta não conhece.
const NUMERICO = /^tt(\d{7}|[1-9]\d{7,8})$/;
const numeroDe = (id) => Number(id.slice(2));
const idDe = (n) => `tt${String(n).padStart(7, '0')}`;

// O k de Rice que dá o link mais curto para estas diferenças.
function melhorK(valores) {
  const media = valores.length ? valores.reduce((a, b) => a + b, 0) / valores.length : 0;
  return Math.min(30, Math.max(0, Math.floor(Math.log2(Math.max(1, media * 0.7)))));
}

// Escreve uma lista de títulos: primeiro os do IMDb, por ordem, depois os outros.
// extra(x) escreve o que é próprio dos filmes ou das séries.
function escreverTitulos(e, lista, { metas, relogio, inicio, larguraHora, juntos, extra }) {
  const doImdb = lista.filter((x) => NUMERICO.test(x.id)).sort((a, b) => numeroDe(a.id) - numeroDe(b.id));
  const outros = lista.filter((x) => !NUMERICO.test(x.id));
  const saltos = doImdb.map((x, i) => numeroDe(x.id) - (i ? numeroDe(doImdb[i - 1].id) : 0));
  const k = melhorK(saltos.slice(1));
  e.livre(doImdb.length);
  e.livre(outros.length);
  e.bits(k, 5);
  [...doImdb, ...outros].forEach((x, i) => {
    const m = metas[x.id] || {};
    if (i < doImdb.length) e.rice(saltos[i], k);
    else e.texto(x.id);
    // O nome só vai quando o Cinemeta não o sabe; a duração, a mesma coisa.
    const nome = m.n || !x.nome || x.nome === x.id ? '' : x.nome;
    const minutos = m.m ? 0 : Math.min(9999, Math.round(x.minutos || 0));
    e.bits(nome || minutos ? 1 : 0, 1);
    if (nome || minutos) { e.texto(nome); e.livre(minutos); }
    e.bits(x.quando ? 1 : 0, 1);
    if (x.quando) e.bits(relogio(x.quando) - inicio, larguraHora);
    if (juntos) {
      const em = CONTAS.map((c) => !!x.em?.includes(c));
      e.bits(em[0] && em[1] ? 1 : 0, 1);
      e.bits(x.app === 'nuvio' ? 1 : 0, 1);
    }
    extra(x);
  });
}

function lerTitulos(l, { inicio, larguraHora, juntos, tipo, extra }) {
  const nImdb = l.livre();
  const nOutros = l.livre();
  const k = l.bits(5);
  if (nImdb + nOutros > l.dados.length * 8) throw new Error('link estragado');
  const lista = [];
  let anterior = 0;
  for (let i = 0; i < nImdb + nOutros; i++) {
    let id;
    if (i < nImdb) { anterior += l.rice(k); id = idDe(anterior); } else id = l.texto();
    let nome = '';
    let minutos = 0;
    if (l.bits(1)) { nome = l.texto(); minutos = l.livre(); }
    const quando = l.bits(1) ? (inicio + l.bits(larguraHora)) * HORA : null;
    const x = {
      id, tipo, nome: nome || id, poster: /^tt\d+$/.test(id) ? posterDe(id) : null, quando, adicionado: null,
      duracao: minutos * 60000,
    };
    if (juntos) {
      const nasDuas = l.bits(1);
      x.app = l.bits(1) ? 'nuvio' : 'stremio';
      x.em = nasDuas ? [...CONTAS] : [x.app];
    }
    extra(x);
    lista.push(x);
  }
  return lista;
}

const escreverVezes = (e, x) => {
  e.bits(x.vezes > 1 ? 1 : 0, 1);
  if (x.vezes > 1) e.livre(x.vezes - 2, 2);
};
const lerVezes = (l) => (l.bits(1) ? l.livre(2) + 2 : 1);

// ——— O link ———

// lido: { vistos, series } já com as contas do painel feitas (vezes, minutos).
export function criarPartilha({ vistos, series }, { metas = {}, fuso = 'UTC', modo = 'conta', nome = '', agora = Date.now() } = {}) {
  // A hora do relógio de quem partilha, em horas desde 1970.
  const relogio = (ms) => {
    const p = partes(ms, fuso);
    return Date.UTC(p.ano, p.mes - 1, p.dia, p.hora) / HORA;
  };
  const criado = relogio(agora);
  const horas = [...vistos, ...series, ...series.flatMap((x) => x.leituras || [])].filter((x) => x.quando).map((x) => relogio(x.quando));
  const inicio = Math.max(0, Math.min(criado, ...horas));
  const larguraHora = Math.max(1, Math.ceil(Math.log2(Math.max(criado, ...horas) - inicio + 1)));
  const juntos = modo === 'juntos';
  const e = new Escritor();
  e.bits(VERSAO, 4);
  e.bits(Math.max(0, MODOS.indexOf(modo)), 2);
  e.bits(criado, 24);
  e.livre(criado - inicio, 7);
  e.bits(larguraHora, 5);
  // Os totais dos filmes e, a seguir ao nome, os das séries: a data mais antiga (o "desde
  // fevereiro de 2023" do topo), em dias, e o tempo a dar, em minutos.
  const [filmes, eSeries] = [vistos, series].map((lista) => {
    const desde = lista.flatMap((x) => [x.quando, x.adicionado]).filter(Boolean).reduce((a, b) => Math.min(a, b), Infinity);
    return {
      dias: desde < Infinity ? Math.max(0, Math.floor(criado / 24) - Math.floor(relogio(desde) / 24)) + 1 : 0,
      minutos: Math.round(lista.reduce((s, x) => s + (x.tempoReal || 0), 0) / 60000),
    };
  });
  e.livre(filmes.dias, 7);
  e.texto([...nome.trim()].slice(0, MAX_NOME).join(''));
  e.livre(filmes.minutos, 7);
  e.livre(eSeries.dias, 7);
  e.livre(eSeries.minutos, 7);
  const comum = { metas, relogio, inicio, larguraHora, juntos };
  escreverTitulos(e, vistos, {
    ...comum,
    extra: (f) => escreverVezes(e, f),
  });
  escreverTitulos(e, series, {
    ...comum,
    extra: (s) => {
      escreverVezes(e, s);
      e.livre(s.episodios, 5);
      // Do Nuvio sabe-se a data de cada episódio: vai quantos foram em cada ano,
      // que é o que a retrospetiva usa.
      const leituras = s.leituras || [];
      e.livre(leituras.length, 2);
      for (const x of leituras) {
        e.bits(x.datas ? 1 : 0, 1);
        if (!x.datas) {
          const igual = x.episodios === s.episodios && x.quando === s.quando;
          e.bits(igual ? 1 : 0, 1);
          if (igual) continue;
          e.livre(x.episodios, 5);
          e.bits(x.quando ? 1 : 0, 1);
          if (x.quando) e.bits(relogio(x.quando) - inicio, larguraHora);
          continue;
        }
        const anos = new Map();
        for (const d of x.datas) { const a = partes(d, fuso).ano; anos.set(a, (anos.get(a) || 0) + 1); }
        e.livre(anos.size, 2);
        for (const [a, n] of anos) { e.livre(Math.max(0, a - 1970), 6); e.livre(n, 5); }
      }
    },
  });
  const s = soma(e.bytes);
  return `p=${paraBase64([...e.bytes, s >> 8, s & 255])}`;
}

export const ePartilha = (hash) => /^#?p=/.test(hash || '');

// O contrário: do que vem depois do "#" ao que o painel desenha. Os dados são de
// outra pessoa: tudo o que não bater certo dá erro. As datas leem-se em UTC.
export function lerPartilha(hash) {
  const bytes = deBase64(hash.replace(/^#?p=/, '').replace(/[^A-Za-z0-9_-].*$/s, ''));
  const dados = bytes.slice(0, -2);
  if (bytes.length < 12 || soma(dados) !== bytes[bytes.length - 2] * 256 + bytes[bytes.length - 1]) throw new Error('link estragado');
  const l = new Leitor(dados);
  const versao = l.bits(4);
  if (versao < 1 || versao > VERSAO) throw new Error('versão desconhecida');
  const modo = MODOS[l.bits(2)];
  if (!modo) throw new Error('link estragado');
  const criado = l.bits(24);
  const inicio = criado - l.livre(7);
  const larguraHora = l.bits(5);
  const filmes = { dias: l.livre(7) };
  const nome = l.texto().slice(0, MAX_NOME * 2);
  filmes.minutos = l.livre(7);
  const eSeries = versao > 2 ? { dias: l.livre(7), minutos: l.livre(7) } : null;
  const comum = { inicio, larguraHora, juntos: modo === 'juntos' };
  let comData = 0;
  const vistos = lerTitulos(l, {
    ...comum, tipo: 'movie',
    extra: (f) => {
      f.vezes = lerVezes(l);
      f.marcado = f.vezes;
      f.tempoReal = 0;
      f.progresso = 0;
    },
  });
  const series = lerTitulos(l, {
    ...comum, tipo: 'series',
    extra: (s) => {
      s.vezes = versao > 1 ? lerVezes(l) : 0; // 0: não se sabe
      s.tempoReal = 0;
      s.episodios = l.livre(5);
      const quantas = l.livre(2);
      if (quantas > CONTAS.length) throw new Error('link estragado');
      s.leituras = Array.from({ length: quantas }, () => {
        if (!l.bits(1)) {
          if (l.bits(1)) return { episodios: s.episodios, quando: s.quando, datas: null };
          const episodios = l.livre(5);
          return { episodios, quando: l.bits(1) ? (inicio + l.bits(larguraHora)) * HORA : null, datas: null };
        }
        const datas = [];
        for (let i = l.livre(2); i > 0; i--) {
          const meio = Date.UTC(1970 + l.livre(6), 6, 1);
          const n = l.livre(5);
          comData += n;
          if (comData > MAX_DATAS) throw new Error('link estragado');
          for (let j = 0; j < n; j++) datas.push(meio);
        }
        return { episodios: datas.length, quando: s.quando, datas };
      });
    },
  });
  // Os totais são de todos os filmes, e de todas as séries: ficam no primeiro de cada lista.
  // Nos links antigos são dos dois juntos (porSeparar), e o tempo da versão 1, que era só o
  // dos filmes, não serve se houver séries.
  const guardar = (titulo, { dias, minutos }) => {
    if (!titulo) return;
    titulo.tempoReal = minutos * 60000;
    titulo.adicionado = dias ? (Math.floor(criado / 24) - (dias - 1)) * 24 * HORA : null;
  };
  if (versao === 1 && series.length) filmes.minutos = 0;
  guardar(vistos[0] || (eSeries ? null : series[0]), filmes);
  if (eSeries) guardar(series[0], eSeries);
  const recente = (a, b) => (b.quando || 0) - (a.quando || 0);
  return {
    modo, nome, criado: criado * HORA, porSeparar: !eSeries && vistos.length > 0 && series.length > 0,
    lido: { vistos: vistos.sort(recente), porAcabar: [], series: series.sort((a, b) => b.episodios - a.episodios || recente(a, b)) },
  };
}
