import { useEffect, useId, useState } from "react";
import { Link } from "react-router";
import { textoCitaChile } from "@localcl/shared";
import type { CitaEnServicio as Estado, ClienteApi } from "../api/cliente";
import { useAuth } from "../auth/ContextoAuth";
import { Boton } from "./Boton";
import { FormularioCita } from "./FormularioCita";

/**
 * «Registrar una cita», en la página del servicio. Solo para quien contactó
 * a este prestador desde LocalCL (la API lo decide y lo revisa de nuevo al
 * registrar). Si ya hay una cita esperando respuesta con este prestador, se
 * muestra esa: no se registra otra encima (un solo ciclo, sin contrapropuestas).
 *
 * `version` sube cuando el cliente acaba de contactar: el bloque aparece sin recargar.
 */
export function CitaEnServicio({
  servicio,
  nombrePrestador,
  cliente,
  version,
}: {
  servicio: { id: string; titulo: string };
  nombrePrestador: string;
  cliente: ClienteApi;
  version: number;
}) {
  const { usuario } = useAuth();
  const idTitulo = useId();
  const [estado, setEstado] = useState<Estado | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const puedeAgendar = usuario?.rol === "CLIENTE" || usuario?.rol === "PRESTADOR";

  useEffect(() => {
    if (!puedeAgendar) return;
    let cancelado = false;
    cliente
      .citaEnServicio(servicio.id)
      .then((respuesta) => {
        if (!cancelado) setEstado(respuesta);
      })
      .catch(() => {
        // Es un extra de la página: si falla, no se ofrece.
        if (!cancelado) setEstado(null);
      });
    return () => {
      cancelado = true;
    };
  }, [cliente, servicio.id, puedeAgendar, version]);

  if (!estado || (!estado.puedeProponer && !estado.propuestaAbierta)) return null;

  return (
    <section aria-labelledby={idTitulo} className="mt-6 rounded-medio border border-borde p-4 sm:p-5">
      <h3 id={idTitulo} className="font-titulos text-base font-bold text-noche">
        ¿Ya acordaron una fecha?
      </h3>
      {estado.propuestaAbierta ? (
        <p className="mt-2 text-sm text-noche">
          {/* Puede haberla registrado cualquiera de los dos: a quién le toca responder cambia el mensaje. */}
          {estado.propuestaAbierta.propuestaPorMi
            ? `Registraste una cita para el ${textoCitaChile(new Date(estado.propuestaAbierta.inicio))} y está esperando que ${nombrePrestador} la confirme.`
            : `${nombrePrestador} registró una cita contigo para el ${textoCitaChile(new Date(estado.propuestaAbierta.inicio))}: confírmala o recházala en tu agenda.`}{" "}
          <Link
            to={`/agenda?cita=${estado.propuestaAbierta.id}`}
            className="font-semibold text-primario underline decoration-cielo decoration-2 underline-offset-2 hover:text-noche"
          >
            Verla en tu agenda
          </Link>
        </p>
      ) : abierto ? (
        <FormularioCita
          cliente={cliente}
          servicios={[servicio]}
          nombreOtraParte={nombrePrestador}
          alCancelar={() => setAbierto(false)}
          alRegistrar={(cita) => {
            setAbierto(false);
            setEstado({ puedeProponer: false, motivo: "PROPUESTA_ABIERTA", propuestaAbierta: cita });
            setAviso(`Listo: registraste la cita. ${nombrePrestador} la verá en su cuenta y recibirá un correo para confirmarla.`);
          }}
        />
      ) : (
        <>
          <p className="mt-1 text-sm text-texto-suave">
            Si ya coordinaron día y hora por WhatsApp, regístrala aquí para tenerla en tu agenda.
          </p>
          <Boton type="button" variante="secundario" className="mt-3 sm:w-auto sm:px-6" onClick={() => setAbierto(true)}>
            Registrar una cita acordada
          </Boton>
        </>
      )}
      <p role="status" className={aviso ? "mt-3 text-sm font-medium text-exito-700" : "sr-only"}>
        {aviso}
      </p>
    </section>
  );
}
