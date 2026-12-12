/* Telas e armazenamento. Tudo fica no navegador deste aparelho; nada é enviado. */
(function () {
  'use strict';
  const C = window.Calc;
  const CHAVE = 'motolucro';
  const COPIA = 'motolucro_antes_da_restauracao';
  const $ = (s) => document.querySelector(s);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const hoje = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const moeda = (v) => (Math.round(v * 100) / 100 || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const dec = (v, casas = 2) => v == null ? '' : v.toLocaleString('pt-BR', { maximumFractionDigits: casas, useGrouping: false });
  const dataBR = (iso) => iso.split('-').reverse().join('/');
  const sinal = (v) => v < -0.004 ? 'ruim' : 'bom';

  function vazio() {
    const item = (id, nome) => ({ id, nome, custo: null, intervalo: null });
    const fixo = (id, nome) => ({ id, nome, valor: null });
    return {
      versao: 1,
      config: {
        consumo: null, preco: null, reserva: null, dias: null, meta: null,
        depLigada: false, compra: null, revenda: null, kmPrevistos: null,
        manut: [item('oleo', 'Troca de óleo'), item('pneus', 'Pneus'), item('relacao', 'Relação'), item('revisao', 'Revisão')],
        fixos: [fixo('seguro', 'Seguro'), fixo('ipva', 'IPVA e licenciamento (valor por mês)'), fixo('celular', 'Celular'), fixo('mei', 'MEI'), fixo('parcela', 'Parcela do financiamento')]
      },
      dias: {}, abast: [], gastos: [], lixeira: [], ultimoBackup: null
    };
  }

  function valido(d) {
    return d && d.versao === 1 && d.config && Array.isArray(d.config.manut) && Array.isArray(d.config.fixos) &&
      d.dias && typeof d.dias === 'object' && Array.isArray(d.abast) && Array.isArray(d.gastos) && Array.isArray(d.lixeira);
  }

  let dados = vazio();
  let travado = false;
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (bruto) {
      const lido = JSON.parse(bruto);
      if (!valido(lido)) throw new Error('formato');
      dados = lido;
    }
  } catch (e) {
    travado = true; /* não grava por cima do que não conseguiu ler */
  }

  const estado = { aba: 'diario', data: hoje(), semana: hoje(), mes: hoje().slice(0, 7), gastoData: hoje(), abastData: hoje() };

  function aviso(texto, erro) {
    const a = $('#aviso');
    a.textContent = texto || '';
    a.hidden = !texto;
    a.className = erro ? 'erro' : '';
    if (texto) a.scrollIntoView({ block: 'nearest' });
  }

  function salvar() {
    if (travado) { aviso('Os dados salvos não puderam ser lidos. Nada será gravado por cima. Restaure um backup em Configurações.', true); return false; }
    try { localStorage.setItem(CHAVE, JSON.stringify(dados)); return true; }
    catch (e) { aviso('Falha ao salvar no aparelho: ' + e.message, true); return false; }
  }

  /* Guarda cópia de tudo o que for alterado ou excluído. */
  function paraLixeira(tipo, item) {
    dados.lixeira.push({ id: uid(), tipo, item: JSON.parse(JSON.stringify(item)), quando: new Date().toISOString() });
  }

  function baixar(nome, texto, mime) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texto], { type: mime }));
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  const carimbo = () => hoje() + '_' + new Date().toTimeString().slice(0, 8).replace(/:/g, '');

  function csv(nome, linhas) {
    const celula = (v) => {
      if (typeof v === 'number') return v.toFixed(2).replace('.', ',');
      let s = String(v == null ? '' : v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; /* impede fórmula em texto livre */
      return '"' + s.replace(/"/g, '""') + '"';
    };
    baixar(nome + '_' + carimbo() + '.csv', '﻿' + linhas.map((l) => l.map(celula).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  }

  const campo = (rotulo, nome, valor, extra = '') =>
    `<label>${rotulo}<input name="${nome}" value="${esc(valor)}" inputmode="decimal" autocomplete="off" ${extra}></label>`;
  const tabela = (cab, linhas) => linhas.length
    ? `<table><thead><tr>${cab.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${linhas.map((l) => `<tr>${l.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : '<p class="fraco">Nada lançado.</p>';

  function detalhe(r, fixos, rotuloFixos) {
    const l = [['Bruto', moeda(r.bruto)], ['Combustível', moeda(-r.combustivel)], ['Manutenção', moeda(-r.manutencao)],
      ['Reserva de imprevistos', moeda(-r.reserva)], [rotuloFixos, moeda(-fixos)]];
    if (r.depreciacao > 0) l.push(['Depreciação', moeda(-r.depreciacao)]);
    l.push(['<b>Custo total</b>', `<b>${moeda(r.custo)}</b>`]);
    return tabela(['Item', 'Valor'], l) + `<p class="fraco">${dec(r.km, 1)} km, ${dec(r.horas)} h</p>`;
  }

  function blocoPagos(p, titulo, detalhado) {
    let h = `<section><h2>${titulo}</h2><p class="grande">${moeda(p.total)}</p>`;
    h += tabela(['Categoria', 'Pago'], Object.entries(p.porCategoria).map(([c, v]) => [esc(c), moeda(v)]));
    if (detalhado && p.lista.length) {
      h += tabela(['Lançamento', 'Valor', ''], p.lista.map((x) => [
        `${dataBR(x.data).slice(0, 5)} ${esc(x.categoria)} <span class="fraco">${esc(x.obs)}</span>`, moeda(x.valor),
        `<button type="button" class="pequeno" data-acao="excluir-${x.tipo}" data-id="${x.id}">Excluir</button>`]));
    }
    return h + '<p class="fraco">Dinheiro que saiu. Não é descontado do lucro de novo.</p></section>';
  }

  const telas = {
    diario() {
      const d = dados.dias[estado.data];
      const anteriores = Object.keys(dados.dias).filter((k) => k < estado.data).sort();
      const ini = d ? d.ini : anteriores.length ? dados.dias[anteriores[anteriores.length - 1]].fim : null;
      const p = C.parametros(dados.config);
      let h = '';
      if (p.faltam.length && !d) h += `<section><h2>Preencha antes de lançar</h2><p>${p.faltam.map(esc).join('<br>')}</p><button type="button" data-aba="config">Abrir configurações</button></section>`;
      h += `<section><form id="f-dia" novalidate><label>Data<input type="date" name="data" value="${estado.data}"></label>
        ${campo('Valor bruto (R$, já sem a taxa do app)', 'bruto', d ? dec(d.bruto) : '')}
        <div class="dupla">${campo('Odômetro inicial', 'ini', dec(ini, 1))}${campo('Odômetro final', 'fim', d ? dec(d.fim, 1) : '')}</div>
        ${campo('Horas trabalhadas (8, 8,5 ou 8:30)', 'horas', d ? dec(d.horas) : '')}
        ${d ? '<label class="linha"><input type="checkbox" name="recalcular">Recalcular este dia com a configuração atual</label>' : ''}
        <button class="principal">${d ? 'Salvar alteração' : 'Salvar o dia'}</button></form></section>`;
      if (p.fora.length) h += `<p class="fraco">Sem valor, fora da conta: ${p.fora.map(esc).join(', ')}.</p>`;
      if (d) {
        const r = C.calcularDia(d, d.params);
        h += `<section><h2>Líquido de ${dataBR(estado.data)}</h2><p class="grande ${sinal(r.liquido)}" id="liquido-dia">${moeda(r.liquido)}</p>
          <p id="hora-dia">${moeda(r.porHora)} por hora</p>${detalhe(r, r.fixos, 'Fixos (rateio do dia)')}
          <button type="button" data-acao="excluir-dia">Excluir este dia</button></section>`;
      }
      return h + blocoPagos(C.pagos(dados.abast, dados.gastos, estado.data, estado.data), 'Gastos pagos no dia', true);
    },

    semanal() {
      const s = C.semana(estado.semana);
      const lista = C.diasEntre(dados.dias, s.de, s.ate);
      const t = C.totais(lista);
      const meta = dados.config.meta;
      let h = `<section><label>Qualquer data da semana<input type="date" data-estado="semana" value="${estado.semana}"></label>
        <h2>${dataBR(s.de)} a ${dataBR(s.ate)}</h2><p class="grande ${sinal(t.liquido)}" id="liquido-semana">${moeda(t.liquido)}</p>
        <p>${t.porHora == null ? 'Sem horas lançadas' : moeda(t.porHora) + ' por hora'} · ${t.diasTrabalhados} dia(s)</p>`;
      if (meta > 0) {
        const falta = Math.round((meta - t.liquido) * 100) / 100;
        h += `<progress max="${meta}" value="${Math.max(0, Math.min(meta, t.liquido))}"></progress>
          <p id="meta">Meta ${moeda(meta)}: ${falta > 0 ? 'faltam ' + moeda(falta) : 'atingida, sobra ' + moeda(-falta)}</p>`;
      } else h += '<p class="fraco">Meta semanal não configurada.</p>';
      h += tabela(['Dia', 'Bruto', 'Líquido', 'R$/h'], lista.map((r) => [dataBR(r.data).slice(0, 5), moeda(r.bruto), moeda(r.liquido), moeda(r.porHora)]));
      h += '</section>';
      if (lista.length) h += `<section><h2>Custos da semana</h2>${detalhe(t, t.fixos, 'Fixos (rateio dos dias)')}</section>`;
      return h + blocoPagos(C.pagos(dados.abast, dados.gastos, s.de, s.ate), 'Gastos pagos na semana', false);
    },

    mensal() {
      const p = C.parametros(dados.config);
      const r = C.relatorioMes(dados.dias, estado.mes, p.params, hoje().slice(0, 7));
      const m = C.mes(estado.mes);
      const pg = C.pagos(dados.abast, dados.gastos, m.de, m.ate);
      const nomesManut = new Set(dados.config.manut.map((i) => i.id));
      const soma = (f) => dados.gastos.filter((g) => g.data >= m.de && g.data <= m.ate && f(g)).reduce((t, g) => t + g.valor, 0);
      const parcela = soma((g) => g.fixoId === 'parcela');
      const revisao = soma((g) => g.itemId === 'revisao');
      const manut = soma((g) => g.itemId !== 'revisao' && (nomesManut.has(g.itemId) || g.imprevisto));
      let h = `<section><label>Mês<input type="month" data-estado="mes" value="${estado.mes}"></label>
        <h2>Lucro líquido do mês</h2><p class="grande ${sinal(r.liquido)}" id="liquido-mes">${moeda(r.liquido)}</p>
        <p>${r.porHora == null ? 'Sem horas lançadas' : moeda(r.porHora) + ' por hora'} · ${r.diasTrabalhados} dia(s)</p>
        ${detalhe(r, r.fixosMes || 0, 'Fixos do mês (integral)')}
        <p class="fraco">A soma dos líquidos diários é ${moeda(r.rateado)}. Difere porque o mês desconta os fixos inteiros.</p>
        <button type="button" data-acao="csv-mes">Exportar relatório do mês (CSV)</button></section>`;
      h += `<section><h2>Pago no mês</h2>${tabela(['Grupo', 'Valor'], [
        ['Revisão', `<span id="pago-revisao">${moeda(revisao)}</span>`],
        ['Manutenção, óleo, pneus e peças', `<span id="pago-manut">${moeda(manut)}</span>`],
        ['Parcela do financiamento', `<span id="pago-parcela">${moeda(parcela)}</span>`]])}</section>`;
      h += blocoPagos(pg, 'Todos os gastos pagos no mês', false);
      h += `<section><h2>Saldo por item (desde o primeiro lançamento)</h2>${tabela(['Item', 'Reservado', 'Pago', 'Saldo'],
        C.saldos(dados.dias, dados.gastos, dados.config.manut).map((l) => [esc(l.nome), moeda(l.reservado), moeda(l.pago), `<span class="${sinal(l.saldo)}">${moeda(l.saldo)}</span>`]))}
        <p class="fraco">Reservado é o que o km rodado já separou. Saldo negativo: você pagou mais do que o app reservou até agora.</p></section>`;
      return h;
    },

    lancar() {
      const cfg = dados.config;
      const opcoes = [
        ...cfg.manut.map((i) => [`m:${i.id}`, i.nome]),
        ['i:', 'Peça ou imprevisto'],
        ...cfg.fixos.map((f) => [`f:${f.id}`, f.id === 'ipva' ? 'IPVA e licenciamento' : f.nome]),
        ['o:', 'Outros']];
      const c = C.consumoMedido(dados.abast);
      const ult = dados.abast.length ? dados.abast[dados.abast.length - 1] : null;
      let h = `<section><h2>Abastecimento</h2><form id="f-abast" novalidate><label>Data<input type="date" name="data" value="${estado.abastData}"></label>
        <div class="dupla">${campo('Odômetro', 'odo', '')}${campo('Litros', 'litros', '')}</div>
        ${campo('Valor pago (R$)', 'valor', '')}
        <label class="linha"><input type="checkbox" name="cheio">Enchi o tanque</label>
        <button class="principal">Salvar abastecimento</button></form></section>
        <section><h2>Outro gasto</h2><form id="f-gasto" novalidate><label>Data<input type="date" name="data" value="${estado.gastoData}"></label>
        <label>Categoria<select name="categoria">${opcoes.map(([v, n]) => `<option value="${v}">${esc(n)}</option>`).join('')}</select></label>
        ${campo('Valor pago (R$)', 'valor', '')}
        <label>Observação<input name="obs" autocomplete="off"></label>
        <button class="principal">Salvar gasto</button></form></section>`;
      h += `<section><h2>Consumo medido</h2>${c.ultimo == null
        ? '<p class="fraco">Precisa de dois abastecimentos com tanque cheio. Lance todos os que fizer entre eles.</p>'
        : `<p>Último trecho: <b id="kml">${dec(c.ultimo)} km/l</b> · média: ${dec(c.media)} km/l</p>
           <button type="button" data-acao="usar-consumo">Usar ${dec(c.ultimo)} km/l na configuração</button>`}
        ${ult ? `<p class="fraco">Último preço: ${moeda(ult.valor / ult.litros)} por litro.</p><button type="button" data-acao="usar-preco">Usar esse preço na configuração</button>` : ''}</section>`;
      const ultimos = C.pagos(dados.abast, dados.gastos, '0000', '9999');
      ultimos.lista = ultimos.lista.slice(-20).reverse();
      h += `<section><h2>Últimos lançamentos</h2>${tabela(['Lançamento', 'Valor', ''], ultimos.lista.map((x) => [
        `${dataBR(x.data)} ${esc(x.categoria)} <span class="fraco">${esc(x.obs)}</span>`, moeda(x.valor),
        `<button type="button" class="pequeno" data-acao="excluir-${x.tipo}" data-id="${x.id}">Excluir</button>`]))}</section>`;
      return h;
    },

    config() {
      const c = dados.config;
      const lista = (itens, f) => itens.map(f).join('');
      return `<form id="f-config" novalidate>
        <section><h2>Combustível e reserva</h2>
          <div class="dupla">${campo('Consumo (km/l)', 'consumo', dec(c.consumo))}${campo('Preço do litro (R$)', 'preco', dec(c.preco, 3))}</div>
          ${campo('Reserva de imprevistos (R$ por km)', 'reserva', dec(c.reserva, 4))}</section>
        <section><h2>Manutenção</h2>${lista(c.manut, (i) => `<div class="tripla">
            <label>Item<input name="mn-${i.id}" value="${esc(i.nome)}"></label>
            ${campo('Custo R$', 'mc-' + i.id, dec(i.custo))}${campo('A cada km', 'mi-' + i.id, dec(i.intervalo, 0))}</div>`)}
          <button type="button" data-acao="novo-manut">Adicionar item</button></section>
        <section><h2>Custos fixos por mês (R$)</h2>${lista(c.fixos, (f) => campo(esc(f.nome), 'fv-' + f.id, dec(f.valor)))}
          <button type="button" data-acao="novo-fixo">Adicionar custo fixo</button>
          ${campo('Dias trabalhados por mês', 'dias', dec(c.dias))}</section>
        <section><h2>Depreciação (opcional)</h2>
          <label class="linha"><input type="checkbox" name="depLigada" ${c.depLigada ? 'checked' : ''}>Descontar depreciação</label>
          ${campo('Valor de compra (R$)', 'compra', dec(c.compra))}${campo('Revenda esperada (R$)', 'revenda', dec(c.revenda))}${campo('Km previstos até a revenda', 'kmPrevistos', dec(c.kmPrevistos, 0))}
          <p class="fraco">Se a parcela do financiamento estiver nos fixos, ligar isto desconta a compra da moto duas vezes (salvo os juros).</p></section>
        <section><h2>Meta</h2>${campo('Meta semanal de lucro líquido (R$)', 'meta', dec(c.meta))}
          <button class="principal">Salvar configurações</button>
          <p class="fraco">Vale para os próximos lançamentos. Dias já salvos só mudam se você marcar "recalcular" no próprio dia.</p></section>
        </form>
        <section><h2>Planilha</h2><button type="button" data-acao="csv-dias">Exportar dias (CSV)</button>
          <button type="button" data-acao="csv-gastos">Exportar gastos (CSV)</button></section>
        <section><h2>Backup</h2><p class="fraco">Último backup: ${dados.ultimoBackup ? dataBR(dados.ultimoBackup) : 'nunca'}</p>
          <button type="button" data-acao="backup">Fazer backup</button>
          <label>Restaurar de um arquivo<input type="file" id="restaurar" accept=".json,application/json"></label>
          ${localStorage.getItem(COPIA) ? '<button type="button" data-acao="desfazer">Desfazer a última restauração</button>' : ''}</section>
        <section><h2>Excluídos e versões anteriores</h2>${tabela(['Registro', ''], dados.lixeira.slice(-10).reverse().map((l) => [
          `${{ dia: 'Dia', abast: 'Abastecimento', gasto: 'Gasto' }[l.tipo]} de ${dataBR(l.item.data)}`,
          `<button type="button" class="pequeno" data-acao="recuperar" data-id="${l.id}">Recuperar</button>`]))}</section>`;
    }
  };

  function desenhar() {
    $('#tela').innerHTML = telas[estado.aba]();
    document.querySelectorAll('header [data-aba], nav [data-aba]').forEach((b) => b.classList.toggle('ativo', b.dataset.aba === estado.aba));
  }

  /* Lê os campos da configuração. Retorna null se houver texto que não é número. */
  function lerConfig(form) {
    const c = JSON.parse(JSON.stringify(dados.config));
    const ruins = [];
    const n = (nome, milhar, rotulo) => {
      const v = C.numero(form.elements[nome].value, milhar);
      if (Number.isNaN(v)) ruins.push(rotulo);
      return v;
    };
    c.consumo = n('consumo', false, 'consumo');
    c.preco = n('preco', false, 'preço');
    c.reserva = n('reserva', false, 'reserva');
    c.dias = n('dias', false, 'dias');
    c.meta = n('meta', true, 'meta');
    c.depLigada = form.elements.depLigada.checked;
    c.compra = n('compra', true, 'compra');
    c.revenda = n('revenda', true, 'revenda');
    c.kmPrevistos = n('kmPrevistos', true, 'km previstos');
    for (const i of c.manut) {
      i.nome = form.elements['mn-' + i.id].value.trim() || i.nome;
      i.custo = n('mc-' + i.id, true, 'custo de ' + i.nome);
      i.intervalo = n('mi-' + i.id, true, 'intervalo de ' + i.nome);
    }
    for (const f of c.fixos) f.valor = n('fv-' + f.id, true, f.nome);
    if (ruins.length) { aviso('Número inválido em: ' + ruins.join(', ') + '.', true); return null; }
    return c;
  }

  const acoes = {
    'novo-manut'() { novoItem('manut', 'Nome do item de manutenção', { custo: null, intervalo: null }); },
    'novo-fixo'() { novoItem('fixos', 'Nome do custo fixo', { valor: null }); },
    'excluir-dia'() {
      if (!confirm('Excluir o dia ' + dataBR(estado.data) + '? Dá para recuperar em Configurações.')) return;
      paraLixeira('dia', Object.assign({ data: estado.data }, dados.dias[estado.data]));
      delete dados.dias[estado.data];
      if (salvar()) desenhar();
    },
    'excluir-abast'(id) { excluir('abast', 'abast', id); },
    'excluir-gasto'(id) { excluir('gastos', 'gasto', id); },
    recuperar(id) {
      const k = dados.lixeira.findIndex((l) => l.id === id);
      const { tipo, item } = dados.lixeira[k];
      dados.lixeira.splice(k, 1);
      if (tipo === 'dia') {
        const { data, ...d } = item;
        if (dados.dias[data]) paraLixeira('dia', Object.assign({ data }, dados.dias[data]));
        dados.dias[data] = d;
      } else dados[tipo === 'abast' ? 'abast' : 'gastos'].push(item);
      if (salvar()) { desenhar(); aviso('Registro recuperado.'); }
    },
    'usar-consumo'() {
      dados.config.consumo = Math.round(C.consumoMedido(dados.abast).ultimo * 100) / 100;
      if (salvar()) aviso('Consumo atualizado para ' + dec(dados.config.consumo) + ' km/l.');
    },
    'usar-preco'() {
      const u = dados.abast[dados.abast.length - 1];
      dados.config.preco = Math.round(u.valor / u.litros * 1000) / 1000;
      if (salvar()) aviso('Preço atualizado para R$ ' + dec(dados.config.preco, 3) + '.');
    },
    backup() {
      dados.ultimoBackup = hoje();
      salvar();
      baixar('motolucro_backup_' + carimbo() + '.json', JSON.stringify(dados, null, 2), 'application/json');
      desenhar();
      aviso('Backup gerado. Confira na pasta Downloads e copie para o computador.');
    },
    desfazer() {
      if (!confirm('Voltar aos dados de antes da restauração?')) return;
      const atual = JSON.stringify(dados);
      dados = JSON.parse(localStorage.getItem(COPIA));
      travado = false;
      if (salvar()) { localStorage.setItem(COPIA, atual); desenhar(); aviso('Dados anteriores de volta.'); }
    },
    'csv-dias'() {
      const l = C.diasEntre(dados.dias, '0000', '9999');
      csv('motolucro_dias', [['Data', 'Bruto', 'Odômetro inicial', 'Odômetro final', 'Km', 'Horas', 'Combustível', 'Manutenção', 'Reserva', 'Fixos (rateio)', 'Depreciação', 'Líquido', 'Líquido por hora'],
        ...l.map((r) => [dataBR(r.data), r.bruto, dados.dias[r.data].ini, dados.dias[r.data].fim, r.km, r.horas, r.combustivel, r.manutencao, r.reserva, r.fixos, r.depreciacao, r.liquido, r.porHora])]);
    },
    'csv-gastos'() {
      csv('motolucro_gastos', [['Data', 'Categoria', 'Valor', 'Observação'],
        ...C.pagos(dados.abast, dados.gastos, '0000', '9999').lista.map((x) => [dataBR(x.data), x.categoria, x.valor, x.obs])]);
    },
    'csv-mes'() {
      const r = C.relatorioMes(dados.dias, estado.mes, C.parametros(dados.config).params, hoje().slice(0, 7));
      const m = C.mes(estado.mes);
      const pg = C.pagos(dados.abast, dados.gastos, m.de, m.ate);
      csv('motolucro_mes_' + estado.mes, [['Item', 'Valor'], ['Bruto', r.bruto], ['Combustível', r.combustivel], ['Manutenção', r.manutencao],
        ['Reserva', r.reserva], ['Depreciação', r.depreciacao], ['Fixos (integral)', r.fixosMes || 0], ['Lucro líquido', r.liquido],
        ['Horas', r.horas], ['Km', r.km], ['', ''], ['Pago no mês', ''], ...Object.entries(pg.porCategoria), ['Total pago', pg.total]]);
    }
  };

  function novoItem(lista, pergunta, campos) {
    const lido = lerConfig($('#f-config'));
    if (!lido) return;
    const nome = (prompt(pergunta) || '').trim();
    if (!nome) return;
    lido[lista].push(Object.assign({ id: uid(), nome }, campos));
    dados.config = lido;
    if (salvar()) desenhar();
  }

  function excluir(lista, tipo, id) {
    const k = dados[lista].findIndex((x) => x.id === id);
    if (k < 0 || !confirm('Excluir este lançamento? Dá para recuperar em Configurações.')) return;
    paraLixeira(tipo, dados[lista][k]);
    dados[lista].splice(k, 1);
    if (salvar()) desenhar();
  }

  const formularios = {
    'f-dia'(f) {
      const v = (n) => f.elements[n].value;
      const d = { data: v('data'), bruto: C.numero(v('bruto'), true), ini: C.numero(v('ini'), true), fim: C.numero(v('fim'), true), horas: C.horas(v('horas')) };
      const erros = C.validarDia(d);
      if (erros.length) return aviso(erros.join(' '), true);
      const antigo = dados.dias[d.data];
      let params = antigo && antigo.params;
      if (!antigo || f.elements.recalcular.checked) {
        const p = C.parametros(dados.config);
        if (p.faltam.length) return aviso('Falta em Configurações: ' + p.faltam.join('; ') + '.', true);
        params = p.params;
      }
      if (antigo) paraLixeira('dia', Object.assign({ data: d.data }, antigo));
      dados.dias[d.data] = { bruto: d.bruto, ini: d.ini, fim: d.fim, horas: d.horas, params };
      estado.data = d.data;
      if (salvar()) { desenhar(); aviso('Dia salvo.'); }
    },
    'f-abast'(f) {
      const v = (n) => f.elements[n].value;
      const a = { id: uid(), data: v('data'), odo: C.numero(v('odo'), true), litros: C.numero(v('litros'), false), valor: C.numero(v('valor'), true), cheio: f.elements.cheio.checked };
      if (!a.data || !(a.odo >= 0) || a.odo === null || !(a.litros > 0) || !(a.valor > 0)) return aviso('Preencha data, odômetro, litros e valor.', true);
      dados.abast.push(a);
      if (salvar()) { desenhar(); aviso('Abastecimento salvo. O lucro não muda.'); }
    },
    'f-gasto'(f) {
      const v = (n) => f.elements[n].value;
      const sel = f.elements.categoria;
      const [tipo, id] = sel.value.split(':');
      const g = { id: uid(), data: v('data'), categoria: sel.options[sel.selectedIndex].text, valor: C.numero(v('valor'), true), obs: v('obs').trim() };
      if (tipo === 'm') g.itemId = id;
      if (tipo === 'f') g.fixoId = id;
      if (tipo === 'i') g.imprevisto = true;
      if (!g.data || !(g.valor > 0)) return aviso('Preencha data e valor.', true);
      dados.gastos.push(g);
      if (salvar()) { desenhar(); aviso('Gasto salvo. O lucro não muda.'); }
    },
    'f-config'(f) {
      const c = lerConfig(f);
      if (!c) return;
      dados.config = c;
      if (!salvar()) return;
      desenhar();
      const faltam = C.parametros(c).faltam;
      aviso(faltam.length ? 'Salvo, mas ainda falta: ' + faltam.join('; ') + '.' : 'Configurações salvas.', faltam.length > 0);
    }
  };

  async function restaurar(arquivo) {
    let novo;
    try {
      novo = JSON.parse(await arquivo.text());
      if (!valido(novo)) throw new Error();
      for (const d of Object.values(novo.dias)) C.calcularDia(d, d.params);
    } catch (e) { return aviso('Arquivo não é um backup válido. Nada foi alterado.', true); }
    if (!confirm('Substituir os dados do aparelho por este backup? Uma cópia dos atuais será guardada.')) return;
    const atual = travado ? localStorage.getItem(CHAVE) : JSON.stringify(dados);
    try { localStorage.setItem(COPIA, atual); }
    catch (e) { return aviso('Sem espaço para a cópia de segurança. Nada foi alterado.', true); }
    baixar('motolucro_antes_da_restauracao_' + carimbo() + '.json', atual, 'application/json');
    dados = novo;
    travado = false;
    if (salvar()) { desenhar(); aviso('Backup restaurado. A cópia anterior foi para Downloads.'); }
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.aba) { estado.aba = b.dataset.aba; aviso(''); desenhar(); window.scrollTo(0, 0); }
    else if (b.dataset.acao) { aviso(''); acoes[b.dataset.acao](b.dataset.id); }
  });
  document.addEventListener('submit', (e) => { e.preventDefault(); aviso(''); formularios[e.target.id](e.target); });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'restaurar' && t.files[0]) restaurar(t.files[0]);
    else if (t.dataset.estado && t.value) { estado[t.dataset.estado] = t.value; desenhar(); }
    else if (t.name === 'data' && t.value && t.form) {
      if (t.form.id === 'f-dia') { estado.data = t.value; aviso(''); desenhar(); }
      else estado[t.form.id === 'f-abast' ? 'abastData' : 'gastoData'] = t.value;
    }
  });

  desenhar();
  if (travado) salvar();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => aviso('Modo offline indisponível neste endereço.', true));
})();
