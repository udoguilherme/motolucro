/* Regras de cálculo. Sem tela e sem armazenamento: o app e os testes usam o mesmo arquivo. */
(function (raiz) {
  'use strict';

  /* Converte texto digitado em número. "milhar" trata 40.120 como quarenta mil. */
  function numero(texto, milhar) {
    if (typeof texto === 'number') return texto;
    let s = String(texto == null ? '' : texto).trim().replace(/\s|R\$/g, '');
    if (s === '') return null;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (milhar && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  }

  /* Aceita "8", "8,5" ou "8:30". */
  function horas(texto) {
    const m = String(texto == null ? '' : texto).trim().match(/^(\d{1,2})[:h]([0-5]\d)$/);
    return m ? Number(m[1]) + Number(m[2]) / 60 : numero(texto, false);
  }

  const soma = (lista, f) => lista.reduce((t, x) => t + f(x), 0);
  const positivo = (v) => typeof v === 'number' && v > 0;

  /* Foto da configuração. Fica gravada em cada dia para o passado não mudar. */
  function parametros(cfg) {
    const faltam = [];
    if (!positivo(cfg.consumo)) faltam.push('Consumo (km/l)');
    if (!positivo(cfg.preco)) faltam.push('Preço do litro');
    if (!positivo(cfg.dias)) faltam.push('Dias trabalhados por mês');
    const manut = [];
    const fora = [];
    for (const i of cfg.manut) {
      const temCusto = i.custo != null;
      const temInt = i.intervalo != null;
      if (!temCusto && !temInt) { fora.push(i.nome); continue; }
      if (!temCusto || !positivo(i.intervalo)) { faltam.push('Custo e intervalo de "' + i.nome + '"'); continue; }
      manut.push({ id: i.id, nome: i.nome, custo: i.custo, intervalo: i.intervalo });
    }
    let depKm = 0;
    if (cfg.depLigada) {
      if (cfg.compra == null || cfg.revenda == null || !positivo(cfg.kmPrevistos)) faltam.push('Dados da depreciação');
      else if (cfg.revenda > cfg.compra) faltam.push('Revenda esperada menor ou igual à compra');
      else depKm = (cfg.compra - cfg.revenda) / cfg.kmPrevistos;
    }
    if (cfg.reserva == null) fora.push('Reserva de imprevistos');
    for (const f of cfg.fixos) if (f.valor == null) fora.push(f.nome);
    return {
      faltam, fora,
      params: {
        consumo: cfg.consumo, preco: cfg.preco, manut, reserva: cfg.reserva || 0,
        fixosMes: soma(cfg.fixos, (f) => f.valor || 0), dias: cfg.dias, depKm
      }
    };
  }

  function validarDia(d) {
    const erros = [];
    const num = (v) => typeof v === 'number' && !Number.isNaN(v) && v >= 0;
    if (!d.data) erros.push('Informe a data.');
    if (!num(d.bruto)) erros.push('Informe o valor bruto.');
    if (!num(d.ini)) erros.push('Informe o odômetro inicial.');
    if (!num(d.fim)) erros.push('Informe o odômetro final.');
    if (num(d.ini) && num(d.fim) && d.fim < d.ini) erros.push('Odômetro final menor que o inicial.');
    if (!positivo(d.horas)) erros.push('Horas trabalhadas precisam ser maiores que zero.');
    else if (d.horas > 24) erros.push('Um dia não tem mais de 24 horas.');
    return erros;
  }

  function calcularDia(d, p) {
    const km = d.fim - d.ini;
    const combustivel = km / p.consumo * p.preco;
    const itens = p.manut.map((i) => ({ id: i.id, nome: i.nome, valor: i.custo / i.intervalo * km }));
    const manutencao = soma(itens, (i) => i.valor);
    const reserva = p.reserva * km;
    const fixos = p.fixosMes / p.dias;
    const depreciacao = p.depKm * km;
    const custo = combustivel + manutencao + reserva + fixos + depreciacao;
    const liquido = d.bruto - custo;
    return { km, bruto: d.bruto, horas: d.horas, combustivel, itens, manutencao, reserva, fixos, depreciacao, custo, liquido, porHora: liquido / d.horas };
  }

  /* Dias salvos entre duas datas (inclusive), já calculados. */
  function diasEntre(dias, de, ate) {
    return Object.keys(dias).filter((k) => k >= de && k <= ate).sort()
      .map((k) => Object.assign({ data: k }, calcularDia(dias[k], dias[k].params)));
  }

  function totais(lista) {
    const t = {};
    for (const c of ['km', 'bruto', 'horas', 'combustivel', 'manutencao', 'reserva', 'fixos', 'depreciacao', 'custo', 'liquido']) t[c] = soma(lista, (x) => x[c]);
    t.porHora = t.horas > 0 ? t.liquido / t.horas : null;
    t.diasTrabalhados = lista.length;
    return t;
  }

  const isoDe = (dt) => dt.toISOString().slice(0, 10);
  const dataUTC = (iso) => new Date(iso + 'T00:00:00Z');

  /* Semana de segunda a domingo. */
  function semana(iso) {
    const d = dataUTC(iso);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    const de = isoDe(d);
    d.setUTCDate(d.getUTCDate() + 6);
    return { de, ate: isoDe(d) };
  }

  function mes(aaaamm) {
    const [a, m] = aaaamm.split('-').map(Number);
    return { de: aaaamm + '-01', ate: isoDe(new Date(Date.UTC(a, m, 0))) };
  }

  /* No mês, os fixos entram pelo valor integral, e não pelo rateio diário. */
  function relatorioMes(dias, aaaamm, paramsAtuais, mesAtual) {
    const { de, ate } = mes(aaaamm);
    const lista = diasEntre(dias, de, ate);
    const t = totais(lista);
    let fixosMes = null;
    if (lista.length) fixosMes = dias[lista[lista.length - 1].data].params.fixosMes;
    else if (aaaamm === mesAtual && paramsAtuais) fixosMes = paramsAtuais.fixosMes;
    const variaveis = t.combustivel + t.manutencao + t.reserva + t.depreciacao;
    const liquido = t.bruto - variaveis - (fixosMes || 0);
    return Object.assign(t, { lista, fixosMes, variaveis, rateado: t.liquido, liquido, custo: variaveis + (fixosMes || 0), porHora: t.horas > 0 ? liquido / t.horas : null });
  }

  /* Dinheiro que saiu: abastecimentos + gastos lançados. Nunca entra no lucro. */
  function pagos(abast, gastos, de, ate) {
    const lista = [
      ...abast.map((a) => ({ id: a.id, tipo: 'abast', data: a.data, categoria: 'Gasolina', valor: a.valor, obs: String(a.litros).replace('.', ',') + ' L' })),
      ...gastos.map((g) => ({ id: g.id, tipo: 'gasto', data: g.data, categoria: g.categoria, valor: g.valor, obs: g.obs || '' }))
    ].filter((x) => x.data >= de && x.data <= ate).sort((a, b) => a.data.localeCompare(b.data));
    const porCategoria = {};
    for (const x of lista) porCategoria[x.categoria] = (porCategoria[x.categoria] || 0) + x.valor;
    return { lista, porCategoria, total: soma(lista, (x) => x.valor) };
  }

  /* Reservado pelo km rodado menos o que foi pago, por item. */
  function saldos(dias, gastos, itensCfg) {
    const nomes = new Map(itensCfg.map((i) => [i.id, i.nome]));
    const reservado = new Map(itensCfg.map((i) => [i.id, 0]));
    let imprevistos = 0;
    for (const k of Object.keys(dias)) {
      const r = calcularDia(dias[k], dias[k].params);
      imprevistos += r.reserva;
      for (const i of r.itens) {
        if (!nomes.has(i.id)) nomes.set(i.id, i.nome);
        reservado.set(i.id, (reservado.get(i.id) || 0) + i.valor);
      }
    }
    for (const g of gastos) if (g.itemId && !nomes.has(g.itemId)) { nomes.set(g.itemId, g.categoria); reservado.set(g.itemId, 0); }
    const linhas = [...reservado.keys()].map((id) => {
      const pago = soma(gastos.filter((g) => g.itemId === id), (g) => g.valor);
      return { id, nome: nomes.get(id), reservado: reservado.get(id), pago, saldo: reservado.get(id) - pago };
    });
    const pagoImp = soma(gastos.filter((g) => g.imprevisto), (g) => g.valor);
    linhas.push({ id: '_imprevistos', nome: 'Imprevistos e peças', reservado: imprevistos, pago: pagoImp, saldo: imprevistos - pagoImp });
    return linhas;
  }

  /* km/l entre tanques cheios: litros colocados depois do primeiro, até o segundo. */
  function consumoMedido(abast) {
    const ord = [...abast].sort((a, b) => a.odo - b.odo || a.data.localeCompare(b.data));
    const trechos = [];
    let ini = null;
    let litros = 0;
    for (const a of ord) {
      if (ini !== null) litros += a.litros;
      if (a.cheio) {
        if (ini !== null && a.odo > ini && litros > 0) trechos.push({ de: ini, ate: a.odo, litros, kml: (a.odo - ini) / litros, data: a.data });
        ini = a.odo;
        litros = 0;
      }
    }
    return {
      trechos,
      ultimo: trechos.length ? trechos[trechos.length - 1].kml : null,
      media: trechos.length ? soma(trechos, (t) => t.ate - t.de) / soma(trechos, (t) => t.litros) : null
    };
  }

  const api = { numero, horas, parametros, validarDia, calcularDia, diasEntre, totais, semana, mes, relatorioMes, pagos, saldos, consumoMedido };
  if (typeof module !== 'undefined') module.exports = api;
  else raiz.Calc = api;
})(this);
