// Espelho de frontend/lib/avisoAtividade.js — mudou um, muda o outro.
// Aviso da atividade (Atividade.destaque) e onde ele aparece
// (Atividade.destaqueLocais, enum LocalAvisoAtividade do schema).
const TODOS_LOCAIS_AVISO = ["PROGRAMACAO", "PAGINA_ATIVIDADE", "INSCRICAO", "COMPROVANTE"];

// Texto do aviso a mostrar em `local`, ou null. Sem destaqueLocais (atividade
// anterior à coluna) vale o padrão do banco: todos os lugares.
function avisoAtividade(atividade, local) {
  if (!atividade?.destaque) return null;
  const locais = atividade.destaqueLocais || TODOS_LOCAIS_AVISO;
  return locais.includes(local) ? atividade.destaque : null;
}

module.exports = { TODOS_LOCAIS_AVISO, avisoAtividade };
