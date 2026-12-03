import { normalizarBusca } from "@/lib/texto";

// Filtros da programação completa (/programacao). Ficam aqui, fora do
// componente, porque a mesma lista alimenta a tela e o PDF — o PDF exporta
// exatamente o que está filtrado, como as tabelas da área interna.

export const FILTROS_VAZIOS = { busca: "", tipo: "", local: "", horario: "", minhas: false };

// Não há marcação no cadastro: atividade de 6 h ou mais (exposições, feira)
// conta como "o dia todo". Os conversatórios de 4 h ficam no período deles.
const HORAS_O_DIA_TODO = 6;

export function duraODiaTodo(atividade) {
  const duracao = new Date(atividade.fimAtividade) - new Date(atividade.inicioAtividade);
  return duracao >= HORAS_O_DIA_TODO * 60 * 60 * 1000;
}

export const OPCOES_HORARIO = [
  { valor: "manha", rotulo: "Manhã (até 12h)" },
  { valor: "tarde", rotulo: "Tarde (12h às 18h)" },
  { valor: "noite", rotulo: "Noite (a partir das 18h)" },
  { valor: "dia-todo", rotulo: "O dia todo" },
];

// Pelo horário de início (datas "ingênuas": componentes UTC = Brasília).
function horarioDaAtividade(atividade) {
  if (duraODiaTodo(atividade)) return "dia-todo";
  const hora = new Date(atividade.inicioAtividade).getUTCHours();
  if (hora < 12) return "manha";
  return hora < 18 ? "tarde" : "noite";
}

export function temFiltroAtivo(filtros) {
  return Boolean(filtros.busca.trim() || filtros.tipo || filtros.local || filtros.horario || filtros.minhas);
}

// Catálogos para os seletores, montados a partir das próprias atividades
// (não há endpoint público de tipos/locais, e só interessa o que a edição usa).
export function tiposDaProgramacao(atividades) {
  const porId = new Map();
  for (const atividade of atividades) {
    const tipo = atividade.tipoAtividade;
    if (tipo && !porId.has(tipo.id)) porId.set(tipo.id, tipo);
  }
  return Array.from(porId.values()).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export function locaisDaProgramacao(atividades) {
  const locais = new Set();
  for (const atividade of atividades) {
    if (atividade.local) locais.add(atividade.local);
  }
  return Array.from(locais).sort((a, b) => a.localeCompare(b, "pt-BR"));
}

// A busca olha nome, tipo, local, quem conduz e o texto da descrição — no
// corredor do evento é comum lembrar só do tema ou de quem facilita, não do
// título exato. A descrição é rich text: aqui só interessa o texto.
export function textoBuscavelDaAtividade(atividade) {
  return normalizarBusca(
    [
      atividade.nome,
      atividade.tipoAtividade?.nome,
      atividade.local,
      atividade.destaque,
      (atividade.pessoas || []).map((pessoa) => pessoa.nome).join(" "),
      String(atividade.descricao || "").replace(/<[^>]*>/g, " "),
    ]
      .filter(Boolean)
      .join(" ")
  );
}

// `minhasIds` são as atividades em que a pessoa logada está inscrita
// (confirmada ou em lista de espera) — o filtro "só as minhas" sem ninguém
// logado nunca é oferecido, mas aqui ele simplesmente não casa nada.
export function filtrarProgramacao(atividades, filtros, textosPorId, minhasIds = new Set()) {
  const termos = normalizarBusca(filtros.busca).split(/\s+/).filter(Boolean);

  return atividades.filter((atividade) => {
    if (filtros.tipo && atividade.tipoAtividade?.id !== filtros.tipo) return false;
    if (filtros.local && atividade.local !== filtros.local) return false;
    if (filtros.horario && horarioDaAtividade(atividade) !== filtros.horario) return false;
    if (filtros.minhas && !minhasIds.has(atividade.id)) return false;
    if (termos.length === 0) return true;

    const texto = textosPorId.get(atividade.id) || "";
    return termos.every((termo) => texto.includes(termo));
  });
}

// Linha de apoio do cartão: local sempre rotulado ("Sala 4" sozinho não diz
// do que se trata — mesmo raciocínio de DetalheAtividade.jsx).
export function metaDaAtividade(atividade) {
  return [
    atividade.local ? `Local: ${atividade.local}` : null,
    atividade.cargaHoraria ? `Carga horária: ${atividade.cargaHoraria}h` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function vagasDaAtividade(atividade) {
  if (!atividade.exigeInscricao) return "Sem inscrição necessária";
  if (atividade.semLimiteVagas) return "Exige inscrição · vagas ilimitadas";
  if (!atividade.vagas) return "Exige inscrição";
  return `Exige inscrição · ${atividade.vagas} vagas`;
}

export function linkDaAtividade(atividade, { temEdicaoAtual, edicaoSlug }) {
  if (temEdicaoAtual) return `/atividades/${atividade.slug}`;
  return edicaoSlug ? `/edicoes/${edicaoSlug}/atividades/${atividade.slug}` : null;
}

export const TODOS_OS_DIAS = "todos";

export function ancoraDoDia(chave) {
  return `dia-${chave}`;
}

export function diaDaAncora(hash) {
  return String(hash || "").match(/^#dia-(\d{4}-\d{2}-\d{2}|todos)$/)?.[1] || null;
}

// Qual dia mostrar: o escolhido, se ainda tiver atividade no filtro; senão
// hoje (durante o evento); senão o primeiro com resultado.
export function diaVisivel(dias, escolhido, hoje) {
  if (escolhido === TODOS_OS_DIAS) return TODOS_OS_DIAS;
  const tem = (chave) => dias.some((dia) => dia.chave === chave);
  if (tem(escolhido)) return escolhido;
  if (tem(hoje)) return hoje;
  return dias[0]?.chave || null;
}
