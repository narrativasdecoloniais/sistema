// Distância em metros entre dois pontos (fórmula de haversine). Usada para
// validar, no servidor, que o monitor está dentro do raio do local do evento.
const RAIO_TERRA_M = 6371000;

function grausParaRadianos(graus) {
  return (graus * Math.PI) / 180;
}

function distanciaEmMetros(lat1, lon1, lat2, lon2) {
  const dLat = grausParaRadianos(lat2 - lat1);
  const dLon = grausParaRadianos(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(grausParaRadianos(lat1)) * Math.cos(grausParaRadianos(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * RAIO_TERRA_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

module.exports = { distanciaEmMetros };
