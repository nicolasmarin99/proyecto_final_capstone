import { useEffect, useState } from "react";
import type { MiPlan, Plan } from "../../api/cliente";
import { useAuth } from "../../auth/ContextoAuth";
import { SeccionArea } from "../../componentes/AreaPrestador";
import { Boton } from "../../componentes/Boton";
import { textoLimite, textoPrecioPlan } from "../../componentes/planes";

const fecha = new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "America/Santiago" });

/** Una columna de la comparación. */
function TarjetaPlan({ plan, actual }: { plan: Plan; actual: boolean }) {
  return (
    <article
      aria-label={`Plan ${plan.nombre}`}
      className={`flex flex-col rounded-medio border p-4 sm:p-5 ${actual ? "border-primario bg-hielo" : "border-borde bg-blanco"}`}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-titulos text-lg font-bold text-noche">{plan.nombre}</h3>
        {actual && <span className="rounded-full bg-primario px-2.5 py-0.5 text-xs font-bold text-blanco">Tu plan</span>}
      </div>
      <p className="mt-1 font-titulos text-2xl font-bold text-noche">{textoPrecioPlan(plan.precioMensual)}</p>
      <ul className="mt-3 space-y-1.5 text-sm text-noche">
        <li>
          <span className="font-semibold">Servicios:</span> {textoLimite(plan.limiteServicios)}
        </li>
        <li>
          <span className="font-semibold">Franja de destacados:</span> {plan.conDestacados ? "Sí" : "No"}
        </li>
        <li>
          <span className="font-semibold">Orden en los resultados:</span> el mismo para todos
        </li>
      </ul>
    </article>
  );
}

/**
 * «Mi plan»: el plan del prestador, hasta cuándo, cuántos servicios usa de
 * los que le permite, y la comparación de los dos planes. El pago en línea
 * todavía no existe: por ahora un administrador activa el premium.
 */
export default function PaginaMiPlan() {
  const { cliente } = useAuth();
  const [datos, setDatos] = useState<MiPlan | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelado = false;
    cliente
      .obtenerMiPlan()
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

  const limite = datos?.plan.limiteServicios ?? null;
  const sobreElLimite = datos !== null && limite !== null && datos.serviciosQueOcupanCupo > limite;

  return (
    <SeccionArea titulo="Mi plan" bajada="Tu plan, cuántos servicios te permite y qué incluye cada uno.">
      {error && (
        <p role="alert" className="rounded-chico border border-error-700/20 bg-error-50 px-4 py-3 text-sm font-medium text-error-700">
          No fue posible cargar tu plan. Recarga la página para intentarlo de nuevo.
        </p>
      )}
      {!error && !datos && <p className="text-sm text-texto-suave">Cargando tu plan…</p>}

      {datos && (
        <>
          <section aria-label="Tu plan actual" className="rounded-medio border border-borde p-4 sm:p-5">
            <p className="text-sm text-texto-suave">Tu plan actual</p>
            <p className="font-titulos text-2xl font-bold text-noche">{datos.plan.nombre}</p>
            {datos.suscripcion && (
              <p className="mt-1 text-sm text-noche">Vigente hasta el {fecha.format(new Date(datos.suscripcion.termino))}.</p>
            )}
            <p className="mt-3 text-sm text-noche">
              <span className="font-semibold">Servicios:</span>{" "}
              {limite === null
                ? `tienes ${datos.serviciosQueOcupanCupo}; tu plan no tiene límite.`
                : `tienes ${datos.serviciosQueOcupanCupo}; tu plan permite ${limite}.`}
            </p>
            <p className="mt-1 text-xs text-texto-suave">Cuentan los publicados y los pausados.</p>
            {sobreElLimite && (
              <p className="mt-3 rounded-chico bg-niebla px-3 py-2 text-sm text-noche">
                Tienes más servicios que los que permite tu plan porque los publicaste antes. Todos siguen visibles; solo no puedes agregar
                uno nuevo hasta tener menos de {limite}.
              </p>
            )}
            {!sobreElLimite && !datos.puedeAgregarOtro && (
              <p className="mt-3 rounded-chico bg-niebla px-3 py-2 text-sm text-noche">Llegaste al límite: para agregar otro servicio, elimina uno o cambia de plan.</p>
            )}
          </section>

          <h2 className="mt-8 font-titulos text-lg font-bold text-noche">Compara los planes</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {datos.planes.map((plan) => (
              <TarjetaPlan key={plan.codigo} plan={plan} actual={plan.codigo === datos.plan.codigo} />
            ))}
          </div>

          {datos.planes.some((plan) => plan.limiteServicios === null && plan.codigo !== datos.plan.codigo) && (
            <div className="mt-6">
              <Boton type="button" disabled aria-describedby="pago-pronto" className="sm:w-auto sm:px-6">
                Contratar Premium
              </Boton>
              <p id="pago-pronto" className="mt-2 text-sm text-texto-suave">
                El pago en línea estará disponible pronto.
              </p>
            </div>
          )}
        </>
      )}
    </SeccionArea>
  );
}
