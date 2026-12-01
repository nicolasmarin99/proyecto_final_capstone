import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { ClienteApi, MiPlan } from "../api/cliente";
import { clasesBoton } from "./Boton";
import { textoPrecioPlan } from "./planes";

/**
 * Cuando un servicio nuevo choca con el límite del plan: en vez de un error
 * seco, explica la situación (sus servicios actuales siguen igual) y qué
 * ofrece Premium. El mensaje de la API ya trae los números; el plan se
 * pide aparte para mostrar la oferta con su precio real.
 */
export function AvisoLimitePlan({ mensaje, cliente }: { mensaje: string; cliente: ClienteApi }) {
  const [plan, setPlan] = useState<MiPlan | null>(null);

  useEffect(() => {
    let cancelado = false;
    cliente
      .obtenerMiPlan()
      .then((datos) => {
        if (!cancelado) setPlan(datos);
      })
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, [cliente]);

  const premium = plan?.planes.find((p) => p.limiteServicios === null) ?? null;

  return (
    <div role="alert" className="mt-5 rounded-medio border border-alerta-700/30 bg-alerta-50 p-4 text-sm text-noche">
      <p className="font-titulos text-base font-bold">Llegaste al límite de tu plan</p>
      <p className="mt-1">{mensaje}</p>
      {premium && (
        <p className="mt-2">
          El plan <span className="font-semibold">{premium.nombre}</span> cuesta {textoPrecioPlan(premium.precioMensual)}
          {premium.conDestacados ? " e incluye presencia en la franja de destacados" : ""}.
        </p>
      )}
      <Link to="/mi/plan" className={`mt-3 sm:w-auto sm:px-6 ${clasesBoton("secundario")}`}>
        Ver los planes
      </Link>
    </div>
  );
}
