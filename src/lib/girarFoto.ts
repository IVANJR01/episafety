/*
 * Gira uma foto 90° no sentido horário e devolve um arquivo novo.
 *
 * Foto tirada apontando para o chão (ou para o teto) faz o celular errar a
 * orientação: ela fica salva deitada e sai deitada no relatório. Com o botão
 * "Girar", quem registrou corrige ali mesmo; ao salvar, a foto girada
 * substitui a antiga (com ou sem internet — vai pela mesma fila).
 */
export async function girarFoto90(origem: string, nome = "foto.jpg"): Promise<{ arquivo: File; dataUrl: string }> {
  const img = await new Promise<HTMLImageElement>((ok, erro) => {
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => ok(i);
    i.onerror = () => erro(new Error("Não foi possível abrir a foto para girar."));
    i.src = origem;
  });
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalHeight;
  canvas.height = img.naturalWidth;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível girar a foto neste aparelho.");
  ctx.translate(canvas.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise<Blob>((ok, erro) =>
    canvas.toBlob((b) => (b ? ok(b) : erro(new Error("Falha ao gerar a foto girada."))), "image/jpeg", 0.9));
  return { arquivo: new File([blob], nome, { type: "image/jpeg" }), dataUrl: canvas.toDataURL("image/jpeg", 0.9) };
}
