// O que o Cinemeta não dá certo, na Wikidata (que não precisa de conta nem de chave): em que
// ano estreou cada filme, e de que países vem cada filme e cada série.
//
// O ano: em quase um em cada cinco filmes, o Cinemeta dá aquele em que chegaram aos Estados
// Unidos ("City of God", 2004) ou o de uma reposição ("Sissi", 2017). A Wikidata tem as
// várias datas de estreia de cada um, e a mais antiga é a certa (2002 e 1955).
//
// Os países: o Cinemeta dá todos os que puseram dinheiro ou trabalho num título ("WALL·E",
// Estados Unidos e Japão). A Wikidata tem o país de origem (só Estados Unidos).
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

async function respostaDaWikidata(ids, signal) {
  const r = await fetch(WIKIDATA, {
    method: 'POST',
    headers: { Accept: 'application/sparql-results+json' },
    body: new URLSearchParams({ query: pergunta(ids) }),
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
  const linhas = await comInsistencia((signal) => respostaDaWikidata(ids, signal));
  const lidos = new Map(linhas.map((x) => [x.i?.value, x]));
  return ids.map((id) => {
    const { a, p } = lidos.get(id) || {};
    const ano = Number(a?.value);
    const paises = (p?.value || '').split(' ').filter(Boolean).map((c) => SEM_CODIGO[c] || c);
    return [id, { ano: ano >= 1888 ? ano : 0, paises }]; // o primeiro filme é de 1888
  });
}

// { id: { ano, paises } }: o ano da primeira estreia e os códigos dos países de origem. O que a
// Wikidata não souber fica a 0 e sem países. Os lotes que falharem não vêm.
export async function daWikidata(ids) {
  const validos = [...new Set(ids)].filter((id) => /^tt\d+$/.test(id));
  const lotes = Array.from({ length: Math.ceil(validos.length / LOTE) }, (_, i) => validos.slice(i * LOTE, (i + 1) * LOTE));
  const lidos = [];
  const trabalhador = async () => {
    while (lotes.length) {
      try { lidos.push(...await pedir(lotes.shift())); } catch { /* fica para a próxima visita */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AO_MESMO_TEMPO, lotes.length) }, trabalhador));
  return Object.fromEntries(lidos);
}
