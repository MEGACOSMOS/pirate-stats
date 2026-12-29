// O que o Cinemeta não dá certo, na Wikidata (que não precisa de conta nem de chave): em que
// ano estreou cada filme, e de que países vem cada filme e cada série.
//
// O ano: em quase um em cada cinco filmes, o Cinemeta dá aquele em que chegaram aos Estados
// Unidos ("City of God", 2004) ou o de uma reposição ("Sissi", 2017). A Wikidata tem as
// várias datas de estreia de cada um, e a mais antiga é a certa (2002 e 1955).
//
// Os países: o Cinemeta dá todos os que puseram dinheiro ou trabalho num título ("WALL·E",
// Estados Unidos e Japão). A Wikidata tem os de origem (só Estados Unidos), mas às vezes também
// são demais ("Dune: Part Two" tem oito, com a Itália, onde só se filmou). Nesses títulos, vê-se
// de que país é mais quem os fez: produtoras, realizadores, argumentistas, atores e língua.
//
// Vão num só pedido os ids do IMDb dos títulos que faltam, e mais nada: nem quando foram
// vistos, nem de quem são. Se a Wikidata não responder a tempo, fica o que diz o Cinemeta.

const WIKIDATA = 'https://query.wikidata.org/sparql';
const LOTE = 250;
const AO_MESMO_TEMPO = 4; // a Wikidata não aceita mais de 5 pedidos juntos da mesma pessoa
const PRAZO = 6000;
// Costuma responder em menos de 2 segundos, mas às vezes um pedido fica preso: se
// demorar mais do que isto, faz-se outro igual, e vale o primeiro que responder.
const OUTRA_VEZ = 2500;

// Os países vêm pelo código (US, JP…), que é bem mais rápido do que pelo nome; os poucos sem
// código, pelo número que têm na Wikidata.
const pergunta = (ids) => `SELECT ?i (MIN(YEAR(?d)) AS ?a) (GROUP_CONCAT(DISTINCT ?c; SEPARATOR=" ") AS ?p) WHERE {
  VALUES ?i { ${ids.map((id) => `"${id}"`).join(' ')} } ?f wdt:P345 ?i .
  OPTIONAL { ?f wdt:P577 ?d }
  OPTIONAL { ?f wdt:P495 ?o . OPTIONAL { ?o p:P297/ps:P297 ?x } BIND(COALESCE(?x, STRAFTER(STR(?o), "entity/")) AS ?c) }
} GROUP BY ?i`;
// A Alemanha Ocidental não tem código: conta como a Alemanha.
const SEM_CODIGO = { Q713750: 'DE' };

// As pistas de cada título com vários países: quantas produtoras (e), realizadores (d),
// argumentistas (w) e atores (a) há de cada um, e em que línguas foi feito (l).
const perguntaDasPistas = (ids) => `SELECT ?i ?t ?c (COUNT(DISTINCT ?x) AS ?n) WHERE {
  VALUES ?i { ${ids.map((id) => `"${id}"`).join(' ')} } ?f wdt:P345 ?i .
  { ?f wdt:P272 ?x . ?x wdt:P17/p:P297/ps:P297 ?c . BIND("e" AS ?t) }
  UNION { ?f wdt:P57 ?x . ?x wdt:P27/p:P297/ps:P297 ?c . BIND("d" AS ?t) }
  UNION { ?f wdt:P58 ?x . ?x wdt:P27/p:P297/ps:P297 ?c . BIND("w" AS ?t) }
  UNION { ?f wdt:P161 ?x . ?x wdt:P27/p:P297/ps:P297 ?c . BIND("a" AS ?t) }
  UNION { ?f wdt:P364 ?x . ?x wdt:P424 ?c . BIND("l" AS ?t) }
} GROUP BY ?i ?t ?c`;

// Os países do cinema de cada língua. As que não estão aqui são só do país que o navegador lhes dá.
const PAISES_DA_LINGUA = {
  en: 'US GB CA AU NZ IE ZA', es: 'ES MX AR CL CO PE UY CU VE EC BO PY CR DO GT PR PA', pt: 'PT BR', fr: 'FR BE CA CH LU',
  de: 'DE AT CH DD LU', it: 'IT CH', nl: 'NL BE', sv: 'SE FI', el: 'GR CY', ro: 'RO MD', cs: 'CZ CS', ru: 'RU SU',
  sh: 'YU RS HR BA ME', sr: 'RS YU CS ME', zh: 'CN TW HK SG', cmn: 'CN TW SG', yue: 'HK', ko: 'KR KP', fa: 'IR AF',
  ar: 'EG LB PS JO MA TN DZ SY IQ SA AE QA KW SD YE', arz: 'EG', hi: 'IN', ta: 'IN', te: 'IN', ml: 'IN', bn: 'IN BD', ur: 'PK IN',
};
function eDaLingua(pais, lingua) {
  if (PAISES_DA_LINGUA[lingua]) return PAISES_DA_LINGUA[lingua].split(' ').includes(pais);
  try { return new Intl.Locale(lingua).maximize().region === pais; } catch { return false; }
}

// Quanto pesa cada país num título. O elenco é o que mais distingue: no "Fargo", com produtoras
// inglesas, são todos dos Estados Unidos; no "Harry Potter", quase todos do Reino Unido. Os
// pesos foram acertados com 249 títulos difíceis, de que se sabia o país.
const parte = (x, pais, minimo = 1) => (x[pais] || 0) / Math.max(minimo, Object.values(x).reduce((a, b) => a + b, 0));
function peso(pais, { e = {}, d = {}, w = {}, a = {}, l = {} }) {
  const total = 1.5 * parte(e, pais) + (d[pais] ? 1 : 0) + parte(w, pais) + 2 * parte(a, pais, 4)
    + (Object.keys(l).some((lingua) => eDaLingua(pais, lingua)) ? 1 : 0);
  return Math.round(total * 100) / 100;
}

async function respostaDaWikidata(query, signal) {
  const r = await fetch(WIKIDATA, {
    method: 'POST',
    headers: { Accept: 'application/sparql-results+json' },
    body: new URLSearchParams({ query }),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal,
  });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { passageiro: r.status >= 500 });
  return (await r.json()).results.bindings;
}

// Um pedido que falha logo (sem rede, bloqueado, demasiados pedidos) não se repete. Um erro do
// servidor (5xx) costuma passar: espera-se pelo segundo pedido.
function comInsistencia(tentar) {
  const controlo = new AbortController();
  let outra;
  let prazo;
  return new Promise((ok, mal) => {
    let aEspera = 0;
    const ir = (ultima) => {
      aEspera += 1;
      tentar(controlo.signal).then(ok, (e) => { aEspera -= 1; if (!aEspera && (ultima || !e.passageiro)) mal(e); });
    };
    ir(false);
    outra = setTimeout(() => ir(true), OUTRA_VEZ);
    prazo = setTimeout(() => mal(new Error('não respondeu a tempo')), PRAZO);
  }).finally(() => { clearTimeout(outra); clearTimeout(prazo); controlo.abort(); });
}

async function pedir(ids) {
  const linhas = await comInsistencia((signal) => respostaDaWikidata(pergunta(ids), signal));
  const lidos = new Map(linhas.map((x) => [x.i?.value, x]));
  return ids.map((id) => {
    const { a, p } = lidos.get(id) || {};
    const ano = Number(a?.value);
    const paises = (p?.value || '').split(' ').filter(Boolean).map((c) => SEM_CODIGO[c] || c);
    return [id, { ano: ano >= 1888 ? ano : 0, paises: [...new Set(paises)] }]; // o primeiro filme é de 1888
  });
}

async function pedirPistas(ids) {
  const linhas = await comInsistencia((signal) => respostaDaWikidata(perguntaDasPistas(ids), signal));
  const pistas = Object.fromEntries(ids.map((id) => [id, {}]));
  for (const { i, t, c, n } of linhas) (pistas[i.value][t.value] ??= {})[c.value] = Number(n.value);
  return Object.entries(pistas);
}

// Em lotes, alguns ao mesmo tempo. Os que falharem não vêm: ficam para a próxima visita.
async function emLotes(ids, pedirLote) {
  const lotes = Array.from({ length: Math.ceil(ids.length / LOTE) }, (_, i) => ids.slice(i * LOTE, (i + 1) * LOTE));
  const lidos = [];
  const trabalhador = async () => {
    while (lotes.length) {
      try { lidos.push(...await pedirLote(lotes.shift())); } catch { /* fica para a próxima visita */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AO_MESMO_TEMPO, lotes.length) }, trabalhador));
  return lidos;
}

// { id: { ano, paises: { código: peso } } }: o ano da primeira estreia e os países de origem. O
// que a Wikidata não souber fica a 0 e sem países. O que não se conseguiu saber não vem.
export async function daWikidata(ids) {
  const lidos = await emLotes([...new Set(ids)].filter((id) => /^tt\d+$/.test(id)), pedir);
  const pistas = Object.fromEntries(await emLotes(lidos.filter(([, x]) => x.paises.length > 1).map(([id]) => id), pedirPistas));
  return Object.fromEntries(lidos.map(([id, { ano, paises }]) => {
    if (paises.length > 1 && !pistas[id]) return [id, { ano }];
    return [id, { ano, paises: Object.fromEntries(paises.map((c) => [c, paises.length > 1 ? peso(c, pistas[id]) : 0])) }];
  }));
}
