// Um "slot" identifica onde mora um modelo/lista de certificado na tela de
// Certificados: o próprio tipo ("PARTICIPACAO_EVENTO"…) ou, para as categorias
// extras da equipe (ex.: "Intérprete de Libras"), "EQUIPE_EVENTO:<categoriaId>".
// Só EQUIPE_EVENTO tem categoria.

const SEPARADOR_SLOT = ":";

function slotDe(tipo, categoriaId) {
  return categoriaId ? `${tipo}${SEPARADOR_SLOT}${categoriaId}` : tipo;
}

function separarSlot(slot) {
  const [tipo, categoriaId] = String(slot).split(SEPARADOR_SLOT);
  return { tipo, categoriaId: categoriaId || null };
}

// Formato válido (a existência da categoria é conferida no serviço).
function slotValido(slot, tipos) {
  const { tipo, categoriaId } = separarSlot(slot);
  if (!tipos.includes(tipo)) return false;
  if (!categoriaId) return !String(slot).includes(SEPARADOR_SLOT);
  return tipo === "EQUIPE_EVENTO" && /^[0-9a-f-]{36}$/i.test(categoriaId);
}

module.exports = { slotDe, separarSlot, slotValido };
