// As caras e os perfis (bun scripts/testar-pessoas.mjs), com uma Wikipédia a fingir:
// não trocar pessoas com o mesmo nome, pedir pouco e aguentar as falhas.
import { procurarPessoas, perfilDaPessoa } from '../public/pessoas.js';

let falhas = 0;
function verifica(nome, obtido, esperado) {
  const [a, b] = [JSON.stringify(obtido), JSON.stringify(esperado)];
  const certo = a === b;
  if (!certo) falhas++;
  console.log(`${certo ? 'ok   ' : 'FALHA'} ${nome}${certo ? '' : ` — obtido ${a}, esperado ${b}`}`);
}

const foto = (n) => `https://upload.wikimedia.org/wikipedia/commons/thumb/${n}/250px-${n}`;
const WIKI = {
  'Ana Lima': { description: 'Portuguese filmmaker (born 1970)', img: 'Ana.jpg', q: 'Q1' },
  'Steve McQueen': { description: 'American actor (1930–1980)', img: 'Ator.jpg', q: 'Q2' },
  'Steve McQueen (director)': { description: 'British film director (born 1969)', img: 'Real.jpg', q: 'Q3' },
  'Michael Jordan': { description: 'American basketball player (born 1963)', img: 'MJ.jpg', q: 'Q4' },
  'Michael B. Jordan': { description: 'American actor (born 1987)', img: 'MBJ.jpg', q: 'Q5' },
  'Rita Sol': { description: 'Spanish actress', img: 'Rita.jpg', q: 'Q6', servidor: 'https://exemplo.com/' },
  'Toshiro Mifune': { description: 'Japanese actor (1920–1997)', q: 'Q7' },
  'Um Filme': { description: '1994 film directed by Ana Lima', img: 'Filme.jpg', q: 'Q8' },
};
const REDIRECTS = { 'Michael Jordan (actor)': 'Michael B. Jordan', 'Toshirô Mifune': 'Toshiro Mifune' };
const PT = { Q1: ['cineasta portuguesa', 'https://pt.wikipedia.org/wiki/Ana_Lima'], Q3: [null, 'https://pt.wikipedia.org/wiki/Steve_McQueen_(cineasta)'], Q2: ['ator norte-americano', 'https://maldoso.com/'] };
let pedidos = []; let avariada = null;
globalThis.fetch = async (url, opcoes) => {
  const u = new URL(url); pedidos.push({ u, opcoes });
  if (avariada && u.host.includes(avariada)) throw new TypeError('sem rede');
  const p = u.searchParams;
  if (u.host === 'en.wikipedia.org') {
    const titulos = p.get('titles').split('|');
    if (titulos.length > 50) return Response.json({ error: { code: 'toomanyvalues' } });
    const redirects = titulos.filter((t) => REDIRECTS[t]).map((from) => ({ from, to: REDIRECTS[from] }));
    const pages = [...new Set(titulos.map((t) => REDIRECTS[t] || t))].map((title) => {
      const w = WIKI[title];
      return w ? { title, description: w.description, pageprops: { wikibase_item: w.q }, ...(w.img ? { pageimage: w.img, thumbnail: { source: w.servidor ? w.servidor + w.img : foto(w.img) } } : {}) } : { title, missing: true };
    });
    return Response.json({ query: { redirects, pages } });
  }
  return Response.json({ entities: Object.fromEntries(p.get('ids').split('|').map((q) => [q, { descriptions: PT[q]?.[0] ? { pt: { value: PT[q][0] } } : {}, sitelinks: PT[q] ? { ptwiki: { url: PT[q][1] } } : {} }])) });
};

const cache = {};
const pessoas = [['Ana Lima', 'realizador'], ['Steve McQueen', 'realizador'], ['Steve McQueen', 'ator'], ['Michael Jordan', 'ator'], ['Rita Sol', 'ator'], ['Toshirô Mifune', 'ator'], ['Um Filme', 'realizador'], ['Não Existe', 'ator']].map(([nome, papel]) => ({ nome, papel }));
const ver = (nome, papel, lingua = 'pt') => perfilDaPessoa(cache, nome, papel, lingua);
verifica('a primeira vez muda a cache', await procurarPessoas(pessoas, 'pt', cache, 1000), true);
verifica('poucos pedidos: nomes, profissões e a língua', pedidos.length, 3);
verifica('só vão os nomes, sem cookies nem a página de onde se vem', [pedidos[0].opcoes.credentials, pedidos[0].opcoes.referrerPolicy, pedidos[0].u.searchParams.get('origin')], ['omit', 'no-referrer', '*']);
verifica('perfil na língua do painel', ver('Ana Lima', 'realizador'), { foto: foto('Ana.jpg'), descricao: 'cineasta portuguesa', linguaDescricao: 'pt', pagina: 'https://pt.wikipedia.org/wiki/Ana_Lima', creditos: 'https://commons.wikimedia.org/wiki/File:Ana.jpg' });
verifica('o mesmo nome: o realizador', [ver('Steve McQueen', 'realizador').foto, ver('Steve McQueen', 'realizador').linguaDescricao], [foto('Real.jpg'), 'en']);
verifica('o mesmo nome: o ator, e um endereço que não é da Wikipédia não serve', [ver('Steve McQueen', 'ator').foto, ver('Steve McQueen', 'ator').pagina], [foto('Ator.jpg'), 'https://en.wikipedia.org/wiki/Steve_McQueen']);
verifica('outra pessoa não serve', ver('Michael Jordan', 'ator'), null);
verifica('uma fotografia de outro servidor não se usa', [ver('Rita Sol', 'ator').foto, ver('Rita Sol', 'ator').creditos], [null, null]);
verifica('nome escrito de outra maneira, sem fotografia', [ver('Toshirô Mifune', 'ator').foto, ver('Toshirô Mifune', 'ator').descricao], [null, 'Japanese actor (1920–1997)']);
verifica('um filme não é uma pessoa', ver('Um Filme', 'realizador'), null);
verifica('quem não existe', ver('Não Existe', 'ator'), null);

pedidos = [];
verifica('a segunda vez não pede nada', [await procurarPessoas(pessoas, 'pt', cache, 2000), pedidos.length], [false, 0]);
await procurarPessoas(pessoas, 'br', cache, 2000); verifica('o português do Brasil usa a mesma Wikipédia', pedidos.length, 0);
await procurarPessoas(pessoas, 'en', cache, 2000); verifica('em inglês já está tudo', [pedidos.length, ver('Ana Lima', 'realizador', 'en').descricao], [0, 'Portuguese filmmaker (born 1970)']);
await procurarPessoas(pessoas, 'pt', cache, 1000 + 61 * 86400000); verifica('passados 60 dias, procura outra vez', pedidos.length, 3);

pedidos = [];
const muitos = {}; await procurarPessoas(Array.from({ length: 60 }, (_, i) => ({ nome: `Pessoa ${i}`, papel: 'ator' })), 'pt', muitos, 1);
verifica('mais de 50 nomes: em vários pedidos', [Object.keys(muitos).length, pedidos.every((p) => p.u.searchParams.get('titles').split('|').length <= 50)], [60, true]);

const semRede = {}; avariada = 'wikipedia'; let erro = null;
try { await procurarPessoas(pessoas, 'pt', semRede, 1); } catch (e) { erro = e.message; }
verifica('sem rede: dá erro e não fica nada guardado', [erro, semRede], ['sem rede', {}]);
avariada = 'wikidata'; const meia = {};
try { await procurarPessoas(pessoas, 'pt', meia, 1); } catch { /* esperado */ }
verifica('sem a Wikidata: ficam as fotografias, em inglês', [perfilDaPessoa(meia, 'Ana Lima', 'realizador', 'pt').foto, perfilDaPessoa(meia, 'Ana Lima', 'realizador', 'pt').linguaDescricao], [foto('Ana.jpg'), 'en']);

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
