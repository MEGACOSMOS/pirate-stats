// Confirma os anos de estreia (bun scripts/testar-anos.mjs), sem rede: o que se
// pede à Wikidata, o que se lê da resposta, e o que acontece quando ela falha.
import { anosDeEstreia } from '../public/anos.js';

let falhas = 0;
function verifica(nome, obtido, esperado) {
  const [a, b] = [JSON.stringify(obtido), JSON.stringify(esperado)];
  const certo = a === b;
  if (!certo) falhas++;
  console.log(`${certo ? 'ok   ' : 'FALHA'} ${nome}${certo ? '' : ` — obtido ${a}, esperado ${b}`}`);
}

// Uma Wikidata a fingir: responde com os anos que conhece.
const CONHECE = { tt0317248: '2002', tt0048624: '1955', tt0000099: '20' };
let pedidos = [];
let responder = null;
globalThis.fetch = async (endereco, opcoes) => {
  const query = opcoes.body.get('query');
  const ids = [...query.matchAll(/"(tt\d+)"/g)].map((m) => m[1]);
  pedidos.push({ endereco, opcoes, query, ids });
  if (responder) return responder(ids);
  return new Response(JSON.stringify({ results: { bindings: ids.filter((id) => CONHECE[id]).map((id) => ({ i: { value: id }, a: { value: CONHECE[id] } })) } }));
};
const limpar = () => { pedidos = []; responder = null; };

verifica('os anos que a Wikidata conhece (0 nos outros)', await anosDeEstreia(['tt0317248', 'tt0048624', 'tt1111111']), { tt0317248: 2002, tt0048624: 1955, tt1111111: 0 });
const [p] = pedidos;
verifica('um só pedido, por POST, sem cookies nem de onde vem', [pedidos.length, p.endereco, p.opcoes.method, p.opcoes.credentials, p.opcoes.referrerPolicy], [1, 'https://query.wikidata.org/sparql', 'POST', 'omit', 'no-referrer']);
verifica('no pedido vão só os ids', [[...p.opcoes.body.keys()], p.query.replace(/"tt\d+"/g, '#')], [['query'], 'SELECT ?i (MIN(YEAR(?d)) AS ?a) WHERE { VALUES ?i { # # # } ?f wdt:P345 ?i ; wdt:P577 ?d . } GROUP BY ?i']);

limpar();
verifica('um ano impossível não conta', await anosDeEstreia(['tt0000099']), { tt0000099: 0 });
limpar();
verifica('ids de outros catálogos ou com aspas não vão', [await anosDeEstreia(['tmdb:603', 'kitsu:1', 'tt1" } #', 'tt0317248', 'tt0317248']), pedidos.map((x) => x.ids)], [{ tt0317248: 2002 }, [['tt0317248']]]);
limpar();
verifica('sem filmes, nenhum pedido', [await anosDeEstreia([]), pedidos.length], [{}, 0]);

// Muitos filmes: lotes de 250. O que falhar não vem, e volta a pedir-se na próxima visita.
limpar();
const muitos = Array.from({ length: 600 }, (_, i) => `tt${1000000 + i}`);
responder = async (ids) => {
  if (ids.includes('tt1000300')) return new Response('', { status: 429 });
  return new Response(JSON.stringify({ results: { bindings: ids.map((id) => ({ i: { value: id }, a: { value: '1999' } })) } }));
};
const anos = await anosDeEstreia(muitos);
verifica('600 filmes em 3 pedidos, com um a falhar', [pedidos.map((x) => x.ids.length), Object.keys(anos).length, anos.tt1000000, 'tt1000300' in anos], [[250, 250, 100], 350, 1999, false]);
limpar();
responder = async () => { throw new Error('sem rede'); };
verifica('sem rede não dá erro', await anosDeEstreia(['tt0317248']), {});
limpar();
responder = async () => new Response('<html>manutenção</html>');
verifica('uma resposta que não é o esperado também não', await anosDeEstreia(['tt0317248']), {});

// Um pedido preso: ao fim de 2,5 s faz-se outro igual; aos 6 s desiste. (Com o relógio 50 vezes mais rápido.)
const esperar = globalThis.setTimeout;
globalThis.setTimeout = (f, ms) => esperar(f, ms / 50);
const preso = (signal) => new Promise((_, mal) => { signal.addEventListener('abort', () => mal(new Error('cancelado'))); });
limpar();
responder = (ids) => (pedidos.length === 1 ? preso(pedidos[0].opcoes.signal) : new Response(JSON.stringify({ results: { bindings: [{ i: { value: ids[0] }, a: { value: '2002' } }] } })));
verifica('se o primeiro ficar preso, vale o segundo', [await anosDeEstreia(['tt0317248']), pedidos.length, pedidos[0].query === pedidos[1]?.query, pedidos[0].opcoes.signal.aborted], [{ tt0317248: 2002 }, 2, true, true]);
limpar();
responder = () => preso(pedidos[0].opcoes.signal);
verifica('se nenhum responder, desiste', [await anosDeEstreia(['tt0317248']), pedidos.length, pedidos[0].opcoes.signal.aborted], [{}, 2, true]);
limpar();
responder = async () => new Response('', { status: 429 });
verifica('se for recusado, não insiste', [await anosDeEstreia(['tt0317248']), await new Promise((ok) => { esperar(() => ok(pedidos.length), 150); })], [{}, 1]);

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
