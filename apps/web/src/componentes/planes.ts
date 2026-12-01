const pesos = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });

/** «$4.990 al mes», o «Gratis» si el plan no cuesta nada. */
export function textoPrecioPlan(precioMensual: number): string {
  return precioMensual === 0 ? "Gratis" : `${pesos.format(precioMensual)} al mes`;
}

/** «2 servicios», o «Ilimitados». */
export function textoLimite(limite: number | null): string {
  if (limite === null) return "Ilimitados";
  return `${limite} ${limite === 1 ? "servicio" : "servicios"}`;
}
