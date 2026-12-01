import { useEffect, useId, useState } from "react";
import type { ClienteApi, IncidentePago, PagoAdmin } from "../api/cliente";

const fechaHora = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago" });
const fechaCorta = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "America/Santiago" });
const pesos = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });

const NOMBRE_INCIDENTE: Record<IncidentePago["tipo"], string> = {
  MONTO_NO_COINCIDE: "Monto distinto del precio del plan",
  SUSCRIPCION_INEXISTENTE: "Pago sin suscripción",
  SUSCRIPCION_AJENA: "Cobro de otra suscripción",
  COBRO_EN_SUSCRIPCION_CERRADA: "Cobro en una suscripción cerrada",
};

/**
 * Pagos e incidentes, en el panel: los últimos 100 pagos que Flow confirmó
 * (con su estado) y los avisos verificados que no cuadraron. Solo lectura:
 * cualquier corrección (reembolso, activación a mano) se hace aparte.
 */
export function PagosAdmin({ cliente }: { cliente: ClienteApi }) {
  const idTitulo = useId();
  const [datos, setDatos] = useState<{ pagos: PagoAdmin[]; incidentes: IncidentePago[] } | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelado = false;
    cliente
      .listarPagosAdmin()
      .then((respuesta) => {
        if (!cancelado) setDatos(respuesta);
      })
      .catch(() => {
        if (!cancelado) setError(true);
      });
    return () => {
      cancelado = true;
    };
  }, [cliente]);

  return (
    <section aria-labelledby={idTitulo} className="mt-8 border-t border-borde pt-6">
      <h2 id={idTitulo} className="font-titulos text-lg font-bold text-noche">
        Pagos e incidentes
      </h2>
      <p className="mt-1 text-sm text-texto-suave">Los cobros que Flow confirmó y los avisos que no cuadraron. Los intentos con firma inválida no se guardan: llegan por correo.</p>
      {error && <p className="mt-2 text-sm text-error-700">No fue posible cargar los pagos.</p>}
      {!error && !datos && <p className="mt-2 text-sm text-texto-suave">Cargando…</p>}

      {datos && (
        <>
          <h3 className="mt-4 font-titulos text-base font-bold text-noche">Incidentes</h3>
          {datos.incidentes.length === 0 ? (
            <p className="mt-2 text-sm text-texto-suave">Sin incidentes.</p>
          ) : (
            <ul aria-label="Incidentes de pago" className="mt-2 space-y-2">
              {datos.incidentes.map((incidente) => (
                <li key={incidente.id} className="rounded-medio border border-error-700/30 bg-error-50 p-3">
                  <p className="font-semibold text-error-700">{NOMBRE_INCIDENTE[incidente.tipo]}</p>
                  <p className="mt-0.5 text-sm break-words text-noche">{incidente.detalle}</p>
                  <p className="mt-0.5 text-xs text-texto-suave">{fechaHora.format(new Date(incidente.registradoEn))}</p>
                </li>
              ))}
            </ul>
          )}

          <h3 className="mt-6 font-titulos text-base font-bold text-noche">Pagos recibidos</h3>
          {datos.pagos.length === 0 ? (
            <p className="mt-2 text-sm text-texto-suave">Todavía no hay pagos.</p>
          ) : (
            <ul aria-label="Pagos recibidos" className="mt-2 space-y-2">
              {datos.pagos.map((pago) => (
                <li key={pago.id} className="rounded-medio border border-borde bg-blanco p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="font-semibold break-words text-noche">
                      {pago.prestador.nombre} <span className="font-normal text-texto-suave">· {pago.prestador.correo}</span>
                    </p>
                    <p className="font-titulos font-bold text-noche">{pago.moneda === "CLP" ? pesos.format(pago.monto) : `${pago.monto} ${pago.moneda}`}</p>
                  </div>
                  <p className="mt-0.5 text-sm text-noche">
                    <span className={pago.estado === "APROBADO" ? "font-semibold text-exito-700" : "font-semibold text-error-700"}>
                      {pago.estado === "APROBADO" ? "Aprobado" : "Monto no coincide"}
                    </span>
                    {pago.periodoInicio && pago.periodoTermino && ` · período ${fechaCorta.format(new Date(pago.periodoInicio))} – ${fechaCorta.format(new Date(pago.periodoTermino))}`}
                  </p>
                  <p className="mt-0.5 text-xs break-all text-texto-suave">
                    Orden Flow {pago.ordenExterna ?? "—"} · importe {pago.idCobroExterno} · registrado {fechaHora.format(new Date(pago.registradoEn))}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
