/** O que a página pública mostra depois de achar o código. */
export interface RegistroVerificado {
  data_entrega: string | null;
  assinado_em: string | null;
  ciencia: string | null;
}

export const CIENCIA_COMPLEMENTAR = "Ciência complementar no SafetySoluções";

export function ehCienciaComplementar(registro: Pick<RegistroVerificado, "ciencia">): boolean {
  return registro.ciencia === CIENCIA_COMPLEMENTAR;
}

/** Na ciência complementar, a hora conferida é a da coleta, não a da entrega. */
export function instanteConferido(registro: RegistroVerificado): string | null {
  return registro.assinado_em;
}

export function rotuloDoInstante(registro: RegistroVerificado): string {
  return ehCienciaComplementar(registro)
    ? "Ciência complementar coletada em"
    : "Assinatura registrada em";
}
