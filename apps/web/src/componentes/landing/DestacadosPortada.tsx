import { useEffect, useState } from "react";
import { clienteApi, type ClienteApi, type ResultadoBusqueda } from "../../api/cliente";
import { FranjaDestacados } from "../FranjaDestacados";
import { Contenedor } from "./Contenedor";

/**
 * Hasta 6 servicios destacados en la portada (prestadores con plan Premium
 * que el público puede ver). Si no hay, o si la API falla, la sección no
 * existe: la portada queda igual que antes.
 */
export function DestacadosPortada({ cliente = clienteApi }: { cliente?: ClienteApi }) {
  const [destacados, setDestacados] = useState<ResultadoBusqueda[]>([]);

  useEffect(() => {
    let cancelado = false;
    cliente
      .obtenerDestacados({}, "portada")
      .then((lista) => {
        if (!cancelado) setDestacados(lista);
      })
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, [cliente]);

  if (destacados.length === 0) return null;
  return (
    <div className="bg-niebla py-12 md:py-16">
      <Contenedor>
        <FranjaDestacados destacados={destacados} lugar="portada" />
      </Contenedor>
    </div>
  );
}
