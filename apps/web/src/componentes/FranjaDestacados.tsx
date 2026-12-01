import { useId } from "react";
import type { ResultadoBusqueda } from "../api/cliente";
import { TarjetaResultado } from "./TarjetaResultado";

/**
 * La franja de destacados: servicios de prestadores con plan Premium.
 *
 * ROTULADO OBLIGATORIO: es publicidad pagada y tiene que reconocerse como
 * tal (criterio del SERNAC sobre identificación de publicidad). Por eso:
 * - el título dice «Destacados», visible, en un tamaño no menor al del
 *   resto del contenido (el mismo que «Resultados»);
 * - explica en una línea qué son;
 * - va en un recuadro propio, separado de los resultados.
 * No cambia el orden de los resultados: es otra lista.
 *
 * Sin destacados no se dibuja nada.
 */
export function FranjaDestacados({ destacados, lugar }: { destacados: ResultadoBusqueda[]; lugar: "portada" | "busqueda" }) {
  const idTitulo = useId();
  if (destacados.length === 0) return null;

  return (
    <section aria-labelledby={idTitulo} className="rounded-grande border-2 border-cielo bg-hielo p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={idTitulo} className="font-titulos text-xl font-bold text-noche">
          Destacados
        </h2>
        <p className="text-sm font-medium text-texto-suave">
          {lugar === "busqueda"
            ? "Publicidad: prestadores con plan Premium. No cambian el orden de los resultados."
            : "Publicidad: prestadores con plan Premium."}
        </p>
      </div>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {destacados.map((resultado) => (
          <li key={resultado.id}>
            <TarjetaResultado resultado={resultado} />
          </li>
        ))}
      </ul>
    </section>
  );
}
