export const invoiceMaxBytes = 3_800_000;

function oneLine(value: string | null, max: number) {
  return (value ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g," ").trim().slice(0,max);
}

export function invoiceMessage(name: string, destination: string | null, reference: string | null) {
  const title = oneLine(destination,130);
  const ref = oneLine(reference,60);
  const trip = [title, ref].filter(Boolean).join(" · ");
  const firstName = oneLine(name,120).split(" ")[0];
  return {
    subject: trip ? `Fatura da viagem | ${trip}` : "Fatura da tua viagem",
    body: `${firstName ? `Olá, ${firstName}!` : "Olá!"}\n\nSegue em anexo a fatura referente à tua viagem${trip ? ` (${trip})` : ""}.\n\nSe tiveres alguma dúvida, podes responder a este email.\n\nObrigado,\nTiago`,
  };
}
