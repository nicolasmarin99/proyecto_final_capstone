import { env } from "../../env.js";
import { ProveedorFlow } from "./pagos.flow.js";
import { ProveedorSimulado } from "./pagos.simulado.js";
import type { ProveedorPagos } from "./pagos.tipos.js";

export type { ProveedorPagos } from "./pagos.tipos.js";
export { ProveedorSimulado } from "./pagos.simulado.js";

let instancia: ProveedorPagos | null = null;

const PROVEEDORES: Record<Exclude<typeof env.PAGOS_PROVEEDOR, "ninguno">, () => ProveedorPagos> = {
  flow: () => new ProveedorFlow({ entorno: env.FLOW_ENTORNO, apiKey: env.FLOW_API_KEY, secretKey: env.FLOW_SECRET_KEY, planId: env.FLOW_PLAN_ID }),
  simulado: () => {
    // Segunda línea de defensa: env.ts ya impide arrancar así en producción.
    if (env.NODE_ENV === "production") throw new Error("El proveedor de pagos simulado no se usa en producción.");
    return new ProveedorSimulado();
  },
};

/**
 * Única puerta a la pasarela, elegida por PAGOS_PROVEEDOR. null: el pago en
 * línea está apagado («ninguno»): no se ofrece contratar y el premium solo
 * lo activa un administrador.
 *
 * El mapa obliga a cubrir todos los valores del enum: si mañana se agrega un
 * proveedor a env.ts y se olvida acá, no compila.
 */
export function obtenerProveedorPagos(): ProveedorPagos | null {
  if (env.PAGOS_PROVEEDOR === "ninguno") return null;
  instancia ??= PROVEEDORES[env.PAGOS_PROVEEDOR]();
  return instancia;
}
