// Confirma os anos de estreia e os países de origem (bun scripts/testar-wikidata.mjs), sem
// rede: o que se pede à Wikidata, o que se lê da resposta, e o que acontece quando ela falha.
import { daWikidata } from '../public/wikidata.js';

let falhas = 0;
function verifica(nome, obtido, esperado) {
  const [a, b] = [JSON.stringify(obtido), JSON.stringify(esperado)];
  const certo = a === b;
  if (!certo) falhas++;
  console.log(`${certo ? 'ok   ' : 'FALHA'} ${nome}${certo ? '' : ` — obtido ${a}, esperado ${b}`}`);
}

// Uma Wikidata a fingir: responde com os anos e os países que conhece.
const CONHECE = { tt0317248: ['2002', 'BR'], tt0048624: ['1955', 'AT'], tt0000099: ['20', 'US'], tt0082096: ['1981', 'Q713750'], tt0117951: ['1996', 'GB Q22'], tt0903747: ['2008', ''], tt0000100: [null, 'JP FR'], tt15239678: ['2024', 'CA HU US IT'], tt0116282: ['1996', 'GB US'] };
const linha = (id, ano, paises) => ({ i: { value: id }, ...(ano && { a: { value: ano } }), p: { value: paises } });
const responde = (linhas) => new Response(JSON.stringify({ results: { bindings: linhas } }));
const PISTAS = { tt0117951: [['e', 'GB', 2], ['l', 'en', 1]], tt0000100: [['e', 'FR', 9], ['d', 'FR', 1], ['l', 'ja', 1]],
  tt15239678: [['e', 'US', 1], ['l', 'en', 1], ['d', 'CA', 1], ['w', 'CA', 1], ['w', 'US', 2], ['a', 'US', 8], ['a', 'GB', 3], ['a', 'FR', 3], ['a', 'SE', 2]], tt0116282: [['e', 'GB', 2], ['d', 'US', 2], ['w', 'US', 2], ['a', 'US', 18], ['a', 'SE', 1], ['l', 'en', 1]] };
const linhasDasPistas = (ids) => ids.flatMap((id) => (PISTAS[id] || []).map(([t, c, n]) => ({ i: { value: id }, t: { value: t }, c: { value: c }, n: { value: String(n) } })));
let pedidos = [];
let responder = null;
globalThis.fetch = async (endereco, opcoes) => {
  const query = opcoes.body.get('query');
  const ids = [...query.matchAll(/"(tt\d+)"/g)].map((m) => m[1]);
  pedidos.push({ endereco, opcoes, query, ids });
  if (responder) return responder(ids, query);
  if (query.includes('P272')) return responde(linhasDasPistas(ids));
  return responde(ids.filter((id) => CONHECE[id]).map((id) => linha(id, ...CONHECE[id])));
};
const limpar = () => { pedidos = []; responder = null; };

const DE_DEUS = { ano: 2002, paises: { BR: 0 } };
verifica('o que a Wikidata conhece (0 e sem países nos outros)', await daWikidata(['tt0317248', 'tt0048624', 'tt1111111']),
  { tt0317248: DE_DEUS, tt0048624: { ano: 1955, paises: { AT: 0 } }, tt1111111: { ano: 0, paises: {} } });
const [p] = pedidos;
verifica('um só pedido, por POST, sem cookies nem de onde vem', [pedidos.length, p.endereco, p.opcoes.method, p.opcoes.credentials, p.opcoes.referrerPolicy], [1, 'https://query.wikidata.org/sparql', 'POST', 'omit', 'no-referrer']);
verifica('no pedido vão só os ids', [[...p.opcoes.body.keys()], p.query.replace(/"tt\d+"/g, '#').replace(/\s+/g, ' ')], [['query'],
  'SELECT ?i (MIN(YEAR(?d)) AS ?a) (GROUP_CONCAT(DISTINCT ?c; SEPARATOR=" ") AS ?p) WHERE { VALUES ?i { # # # } ?f wdt:P345 ?i .'
  + ' OPTIONAL { ?f wdt:P577 ?d } OPTIONAL { ?f wdt:P495 ?o . OPTIONAL { ?o p:P297/ps:P297 ?x } BIND(COALESCE(?x, STRAFTER(STR(?o), "entity/")) AS ?c) } } GROUP BY ?i']);

limpar();
verifica('um ano impossível não conta', await daWikidata(['tt0000099']), { tt0000099: { ano: 0, paises: { US: 0 } } });
verifica('a Alemanha Ocidental é a Alemanha; outro sem código fica com o número', await daWikidata(['tt0082096', 'tt0117951']), { tt0082096: { ano: 1981, paises: { DE: 0 } }, tt0117951: { ano: 1996, paises: { GB: 2.5, Q22: 0 } } });
verifica('só o ano, ou só os países', await daWikidata(['tt0903747', 'tt0000100']), { tt0903747: { ano: 2008, paises: {} }, tt0000100: { ano: 0, paises: { JP: 1, FR: 2.5 } } });
limpar();
verifica('com vários países, pesam as produtoras, os realizadores, os argumentistas, os atores e a língua', await daWikidata(['tt15239678', 'tt0317248']), { tt15239678: { ano: 2024, paises: { CA: 2.33, HU: 0, US: 4.17, IT: 0 } }, tt0317248: DE_DEUS });
verifica('as pistas só se pedem para esses, e também só com os ids', [pedidos.map((x) => x.ids), [...pedidos[1].opcoes.body.keys()], pedidos[1].opcoes.credentials], [[['tt15239678', 'tt0317248'], ['tt15239678']], ['query'], 'omit']);
limpar();
verifica('o elenco conta mais do que as produtoras (Fargo: inglesas, com atores dos Estados Unidos)', await daWikidata(['tt0116282']), { tt0116282: { ano: 1996, paises: { GB: 2.5, US: 4.89 } } });
limpar();
responder = (ids, query) => (query.includes('P272') ? new Response('', { status: 429 }) : responde(ids.map((id) => linha(id, ...CONHECE[id]))));
verifica('sem as pistas, o ano serve; os países ficam por saber', await daWikidata(['tt15239678', 'tt0317248']), { tt15239678: { ano: 2024 }, tt0317248: DE_DEUS });
limpar();
verifica('ids de outros catálogos ou com aspas não vão', [await daWikidata(['tmdb:603', 'kitsu:1', 'tt1" } #', 'tt0317248', 'tt0317248']), pedidos.map((x) => x.ids)], [{ tt0317248: DE_DEUS }, [['tt0317248']]]);
limpar();
verifica('sem títulos, nenhum pedido', [await daWikidata([]), pedidos.length], [{}, 0]);

// Muitos títulos: lotes de 250, até 4 ao mesmo tempo. O que falhar não vem, e volta a pedir-se
// na próxima visita.
limpar();
const muitos = (n) => Array.from({ length: n }, (_, i) => `tt${1000000 + i}`);
let juntos = 0;
let maximo = 0;
const quaseTodos = async (ids) => {
  juntos += 1;
  maximo = Math.max(maximo, juntos);
  await new Promise((ok) => { setTimeout(ok, 5); });
  juntos -= 1;
  if (ids.includes('tt1000300')) return new Response('', { status: 429 });
  return responde(ids.map((id) => linha(id, '1999', 'US')));
};
responder = quaseTodos;
let lidos = await daWikidata(muitos(600));
verifica('600 títulos em 3 pedidos, com um a falhar', [pedidos.map((x) => x.ids.length), Object.keys(lidos).length, lidos.tt1000000, 'tt1000300' in lidos], [[250, 250, 100], 350, { ano: 1999, paises: { US: 0 } }, false]);
limpar();
responder = quaseTodos;
maximo = 0;
lidos = await daWikidata(muitos(2100));
verifica('2100 títulos em 9 pedidos, 4 de cada vez', [pedidos.length, maximo, Object.keys(lidos).length], [9, 4, 1850]);
limpar();
responder = async () => { throw new Error('sem rede'); };
verifica('sem rede não dá erro', await daWikidata(['tt0317248']), {});
limpar();
responder = async () => new Response('<html>manutenção</html>');
verifica('uma resposta que não é o esperado também não', await daWikidata(['tt0317248']), {});

// Um pedido preso: ao fim de 2,5 s faz-se outro igual; aos 6 s desiste. (Com o relógio 50 vezes mais rápido.)
const esperar = globalThis.setTimeout;
globalThis.setTimeout = (f, ms) => esperar(f, ms / 50);
const preso = (signal) => new Promise((_, mal) => { signal.addEventListener('abort', () => mal(new Error('cancelado'))); });
limpar();
const bem = (ids) => responde([linha(ids[0], '2002', 'BR')]);
responder = (ids) => (pedidos.length === 1 ? preso(pedidos[0].opcoes.signal) : bem(ids));
verifica('se o primeiro ficar preso, vale o segundo', [await daWikidata(['tt0317248']), pedidos.length, pedidos[0].query === pedidos[1]?.query, pedidos[0].opcoes.signal.aborted], [{ tt0317248: DE_DEUS }, 2, true, true]);
limpar();
responder = () => preso(pedidos[0].opcoes.signal);
verifica('se nenhum responder, desiste', [await daWikidata(['tt0317248']), pedidos.length, pedidos[0].opcoes.signal.aborted], [{}, 2, true]);
const depois = () => new Promise((ok) => { esperar(() => ok(pedidos.length), 150); });
limpar();
responder = async () => new Response('', { status: 429 });
verifica('se for recusado, não insiste', [await daWikidata(['tt0317248']), await depois()], [{}, 1]);
limpar();
responder = async (ids) => (pedidos.length === 1 ? new Response('', { status: 502 }) : bem(ids));
verifica('um erro do servidor tenta-se outra vez', [await daWikidata(['tt0317248']), await depois()], [{ tt0317248: DE_DEUS }, 2]);
limpar();
responder = async () => new Response('', { status: 502 });
verifica('mas só uma', [await daWikidata(['tt0317248']), await depois()], [{}, 2]);

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
