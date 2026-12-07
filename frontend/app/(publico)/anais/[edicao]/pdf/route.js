import { NextResponse } from "next/server";

// Endereço permanente do PDF completo de uma edição dos Anais — do sistema
// ou volume anterior. O arquivo em si fica no bucket e muda de URL a cada
// nova geração/envio; os links do site e de quem cita apontam para cá, no
// domínio do evento (preservação de links exigida pelo CBISSN).

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  let dados = null;
  try {
    const resposta = await fetch(`${API_URL}/publico/anais/${encodeURIComponent(params.edicao)}`, { cache: "no-store" });
    if (resposta.ok) dados = await resposta.json();
  } catch {
    dados = null;
  }
  const pdfUrl = dados?.tipo === "volume" ? dados.volume?.pdfUrl : dados?.anais?.pdfUrl;
  if (!pdfUrl) {
    return NextResponse.redirect(new URL(`/anais/${encodeURIComponent(params.edicao)}`, request.url));
  }
  return NextResponse.redirect(pdfUrl, 302);
}
