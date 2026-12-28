// Em que ano estreou cada filme, na Wikidata (que não precisa de conta nem de chave).
//
// O Cinemeta dá, em quase um em cada cinco filmes, o ano em que chegaram aos Estados
// Unidos ("City of God", 2004) ou o de uma reposição ("Sissi", 2017). A Wikidata tem as
// várias datas de estreia de cada um, e a mais antiga é a certa (2002 e 1955).
//
// Vão num só pedido os ids do IMDb dos filmes que faltam, e mais nada: nem quando foram
// vistos, nem de quem são. Se a Wikidata não responder a tempo, ficam os anos do Cinemeta.

const WIKIDATA = 'https://query.wikidata.org/sparql';
const LOTE = 250;
const PRAZO = 6000;
// Costuma responder em menos de 2 segundos, mas às vezes um pedido fica preso: se
// demorar mais do que isto, faz-se outro igual, e vale o primeiro que responder.
const OUTRA_VEZ = 2500;

const pergunta = (ids) => `SELECT ?i (MIN(YEAR(?d)) AS ?a) WHERE { VALUES ?i { ${ids.map((id) => `"${id}"`).join(' ')} } ?f wdt:P345 ?i ; wdt:P577 ?d . } GROUP BY ?i`;

async function respostaDaWikidata(ids, signal) {
  const r = await fetch(WIKIDATA, {
    method: 'POST',
    headers: { Accept: 'application/sparql-results+json' },
    body: new URLSearchParams({ query: pergunta(ids) }),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal,
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()).results.bindings;
}

// Um pedido que falha logo (sem rede, bloqueado, demasiados pedidos) não se repete.
function comInsistencia(tentar) {
  const controlo = new AbortController();
  let outra;
  let prazo;
  return new Promise((ok, mal) => {
    let aEspera = 0;
    const ir = () => {
      aEspera += 1;
      tentar(controlo.signal).then(ok, (e) => { aEspera -= 1; if (!aEspera) mal(e); });
    };
    ir();
    outra = setTimeout(ir, OUTRA_VEZ);
    prazo = setTimeout(() => mal(new Error('não respondeu a tempo')), PRAZO);
  }).finally(() => { clearTimeout(outra); clearTimeout(prazo); controlo.abort(); });
}

async function pedir(ids) {
  const linhas = await comInsistencia((signal) => respostaDaWikidata(ids, signal));
  const lidos = new Map(linhas.map((x) => [x.i?.value, Number(x.a?.value)]));
  // O primeiro filme é de 1888; o que não está na Wikidata fica a 0, para não se voltar a pedir.
  return ids.map((id) => [id, lidos.get(id) >= 1888 ? lidos.get(id) : 0]);
}

// { id: ano } dos filmes que a Wikidata conhece (0 nos outros). Os lotes que falharem
// não vêm.
export async function anosDeEstreia(ids) {
  const validos = [...new Set(ids)].filter((id) => /^tt\d+$/.test(id));
  const lotes = Array.from({ length: Math.ceil(validos.length / LOTE) }, (_, i) => validos.slice(i * LOTE, (i + 1) * LOTE));
  const respostas = await Promise.allSettled(lotes.map(pedir));
  return Object.fromEntries(respostas.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])));
}
