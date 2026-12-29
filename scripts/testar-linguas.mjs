// Confirma que todas as línguas têm todos os textos (bun scripts/testar-linguas.mjs):
// as mesmas chaves que o português, listas com o tamanho certo, e frases que
// não saem com "undefined" nem "NaN". As frases para o Nuvio só falam dele.
import { textos, textosDoNuvio, comNome, LINGUAS, linguaDe, codigoDoPais } from '../public/textos.js';
import { DE_OUTRO } from '../public/textos-partilha.js';

const base = textos('pt');
// Ferramentas com argumentos próprios (datas, códigos…), testadas à parte mais abaixo.
const FERRAMENTAS = new Set(['mesAno', 'dataLonga', 'diaMes', 'genero', 'pais', 'periodo', 'hora', 'noDia', 'numero', 'decimal']);
const TAMANHOS = { c_vazio: 4, c_painel: 5, c_sessao: 6, ordens: 4, meses: 12, mesesCurtos: 12, dias: 7, diasCurtos: 7, periodos: 4, retro_eixos: 5 };
let falhas = 0;
const falha = (l, msg) => { falhas++; console.log(`FALHA [${l}] ${msg}`); };

for (const l of Object.keys(LINGUAS)) {
  const t = textos(l);
  if (t.lingua !== l) falha(l, `textos('${l}') devolveu ${t.lingua}`);
  for (const [chave, valor] of Object.entries(base)) {
    if (FERRAMENTAS.has(chave)) continue;
    const v = t[chave];
    if (v === undefined) { falha(l, `falta "${chave}"`); continue; }
    if (typeof valor !== typeof v) { falha(l, `"${chave}" é ${typeof v}, devia ser ${typeof valor}`); continue; }
    const textosDe = typeof v === 'function'
      ? [v(1, '1'), v(3, '3'), v(22, '22'), v(1234, '1 234')]
      : Array.isArray(v) ? v : [v];
    for (const x of textosDe.flat()) {
      if (typeof x === 'string' && (/undefined|NaN|\[object/.test(x) || !x.trim()) && chave !== 'ext_exemplo') {
        falha(l, `"${chave}" dá "${x}"`);
      }
    }
    if (TAMANHOS[chave] && v.length !== TAMANHOS[chave]) falha(l, `"${chave}" tem ${v.length} elementos, devia ter ${TAMANHOS[chave]}`);
  }
  if (/undefined/.test(t.mesAno('2026-03') + t.mesAno('2026-12', true) + t.dataLonga(Date.UTC(2026, 8, 12), 'Europe/Lisbon') + t.diaMes(Date.UTC(2026, 8, 12), 'Europe/Lisbon'))) falha(l, 'datas com falhas');
  for (let d = 0; d < 7; d++) if (!t.noDia(d)) falha(l, `noDia(${d}) vazio`);
  for (const h of [3, 9, 15, 22]) if (!t.periodo(h) || !t.hora(h)) falha(l, `hora/período ${h} vazio`);
  if (t.genero('Drama') === undefined || t.genero('Sci-Fi') === 'Sci-Fi' && !['en', 'pl'].includes(l)) falha(l, `géneros por traduzir`);
  if (t.genero('Soap') === undefined) falha(l, 'géneros por traduzir');
  for (const p of ['Soviet Union', 'Czechoslovakia', 'East Germany', 'Serbia and Montenegro']) if (!t.pais(p) || t.pais(p) === p && l !== 'en') falha(l, `país antigo por traduzir: ${p}`);
  // Países que não estão na nossa lista, ou com outro nome: o navegador sabe-os.
  const soltos = ['Iraq', 'Namibia', 'Occupied Palestinian Territory', 'Bosnia and Herzegovina', 'Hong Kong'].map(t.pais);
  if (soltos.some((x) => !x || x.length > 24 || /Occupied|,|\(/.test(x)) || soltos[1] === 'Namibia' && !['en', 'es', 'it', 'de'].includes(l) && l !== 'pl') falha(l, `países: ${soltos.join(' · ')}`);
  if (t.pais('Atlântida') !== 'Atlântida') falha(l, 'um país desconhecido devia ficar como vem');
  if (!t.pais('Germany') || t.pais('Germany') === 'Germany' && l !== 'en') falha(l, `país não traduzido: ${t.pais('Germany')}`);
  console.log(`${l.padEnd(2)} ${LINGUAS[l].padEnd(22)} ${t.filmes(1)} · ${t.filmes(3)} · ${t.filmes(25)} · ${t.vezes(2)} · ${t.decada(1990)} · ${t.noDia(4)} · ${t.genero('Comedy')} · ${t.pais('Germany')} · ${t.mesAno('2026-03')}`);
}

// As frases da página partilhada: as mesmas em todas as línguas, com o tipo das
// originais, e sem tratar ninguém por "tu".
const TU = {
  pt: 'tu|te|ti|teus?|tuas?|contigo|viste|vês|costumas|acabas', en: 'you|your|yours|you’ve', fr: 'tu|te|toi|ton|ta|tes', es: 'tú|te|ti|tus?|viste|has|ves|sueles',
  it: 'tu|ti|te|tuoi?|tue|tua|hai|guardi', de: 'du|dich|dir|dein\\w*', nl: 'je|jij|jou|jouw', pl: 'ty|ci|tobie|tw[oó]j\\w*|oglądasz|obejrzałeś|oglądałeś', tr: 'sen|senin|sana|izlediğin\\w*|izliyorsun', br: 'você|seus?|suas?',
};
for (const l of Object.keys(LINGUAS)) {
  const t = textos(l);
  const p = DE_OUTRO[l] || {};
  const palavra = new RegExp(`(?<![\\p{L}’])(${TU[l]})(?![\\p{L}])`, 'iu');
  for (const chave of Object.keys(DE_OUTRO.pt)) {
    if (!p[chave]) { falha(l, `falta "${chave}" na página partilhada`); continue; }
    if (typeof t[chave] !== typeof p[chave]) falha(l, `"${chave}" da página partilhada é ${typeof p[chave]}`);
    for (const x of typeof p[chave] === 'function' ? [p[chave]('1', 1), p[chave]('3', 3)] : [p[chave]]) {
      if (/undefined|NaN/.test(x) || !x.trim() || palavra.test(x)) falha(l, `"${chave}" da página partilhada dá "${x}"`);
    }
  }
  if (Object.keys(p).length !== Object.keys(DE_OUTRO.pt).length) falha(l, 'frases a mais na página partilhada');
}

// Quem usa o Nuvio só lê "Stremio" nas frases que falam das duas aplicações, ou que só
// aparecem com uma conta do Stremio.
const COM_STREMIO = new Set(['descricao_pagina', 'entrada_titulo', 'entrada_texto', 'privacidade', 't_nos_dois_nota',
  'janela_local_html', 't_tempo', 'retro_nota_series', 'c_horas_desc']);
const escritas = (v) => (typeof v === 'function' ? [v('3', '3', 1, 2), v('1', null, 2, 1)] : [v].flat());
for (const l of Object.keys(LINGUAS)) {
  const t = textos(l);
  const n = textosDoNuvio(t);
  if (textosDoNuvio(t) !== n) falha(l, 'as frases do Nuvio fazem-se de novo de cada vez');
  for (const [chave, valor] of Object.entries(n)) {
    if (FERRAMENTAS.has(chave)) continue;
    const comStremio = escritas(valor).some((x) => /Stremio/i.test(x));
    if (comStremio !== COM_STREMIO.has(chave)) falha(l, `"${chave}" ${comStremio ? 'ainda fala' : 'já não fala'} do Stremio a quem usa o Nuvio`);
  }
  if (!/Nuvio/.test(n.janela_se_nao) || !/→.*→/.test(n.janela_se_nao)) falha(l, 'falta o caminho para colar o link no Nuvio');
  if (!t.entrada_texto.includes('Nuvio')) falha(l, 'a entrada não diz que a extensão também é do Nuvio');
}
if (comNome('ze Stremio', 'Nuvio') !== 'z Nuvio' || comNome('ze Stremio', 'Stremio / Nuvio') !== 'ze Stremio / Nuvio') falha('pl', '"ze Stremio" e "z Nuvio"');

// O código de cada país, para comparar com os da Wikidata: o de hoje, mesmo que o nome tenha um antigo.
for (const [nome, esperado] of [['Germany', 'DE'], ['UK', 'GB'], ['Zimbabwe', 'ZW'], ['Yemen', 'YE'], ['Vanuatu', 'VU'], ['Kenya', 'KE'], ['West Germany', 'DE'], ['Czechoslovakia', 'CS'], ['Atlântida', undefined]]) {
  if (codigoDoPais(nome) !== esperado) falha(nome, `codigoDoPais deu ${codigoDoPais(nome)}, devia dar ${esperado}`);
}

// Reconhecer a língua do navegador.
for (const [etiqueta, esperado] of [['pt-BR', 'br'], ['pt-PT', 'pt'], ['pt', 'pt'], ['de-AT', 'de'], ['nl-BE', 'nl'], ['pl', 'pl'], ['tr-TR', 'tr'], ['ru-RU', 'pt']]) {
  const obtido = linguaDe(etiqueta);
  if (obtido !== esperado) falha(etiqueta, `linguaDe deu ${obtido}, devia dar ${esperado}`);
}

console.log(falhas ? `\n${falhas} falha(s)` : `\nTudo certo (${Object.keys(LINGUAS).length} línguas)`);
process.exit(falhas ? 1 : 0);
