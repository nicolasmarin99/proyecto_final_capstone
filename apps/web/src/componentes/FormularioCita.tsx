import { useId, useState, type FormEvent } from "react";
import { LARGO_MAXIMO_NOTA_CITA, instanteDesdeHoraChile, partesHoraChile } from "@localcl/shared";
import { ErrorApi, type Cita, type ClienteApi } from "../api/cliente";
import { Boton } from "./Boton";
import { CampoAreaTexto } from "./CampoAreaTexto";
import { CampoSelector } from "./CampoSelector";
import { CampoTexto } from "./CampoTexto";

const DURACIONES = [
  { valor: "30", texto: "30 minutos" },
  { valor: "60", texto: "1 hora" },
  { valor: "90", texto: "1 hora y media" },
  { valor: "120", texto: "2 horas" },
  { valor: "180", texto: "3 horas" },
  { valor: "240", texto: "4 horas" },
  { valor: "480", texto: "Jornada completa (8 horas)" },
];

/**
 * Registrar una cita ya acordada por WhatsApp. No es para negociar: la
 * fecha y hora son las que ya se pusieron de acuerdo.
 *
 * La fecha y la hora se escriben en hora de Chile, y la API las convierte
 * con la misma función que se usa aquí para avisar antes de enviar
 * (instanteDesdeHoraChile): una hora pasada o una que no existe por el
 * cambio de horario se explican sin esperar al servidor.
 *
 * `servicios`: si viene más de uno (el prestador propone), se elige cuál.
 */
export function FormularioCita({
  cliente,
  servicios,
  clienteId,
  nombreOtraParte,
  alRegistrar,
  alCancelar,
}: {
  cliente: ClienteApi;
  servicios: { id: string; titulo: string }[];
  clienteId?: string;
  nombreOtraParte: string;
  alRegistrar(cita: Cita): void;
  alCancelar(): void;
}) {
  const ids = { fecha: useId(), hora: useId(), duracion: useId(), nota: useId(), servicio: useId() };
  const hoy = partesHoraChile(new Date()).fecha;
  const [servicioId, setServicioId] = useState(servicios.length === 1 ? (servicios[0]?.id ?? "") : "");
  const [fecha, setFecha] = useState("");
  const [hora, setHora] = useState("");
  const [duracion, setDuracion] = useState("");
  const [nota, setNota] = useState("");
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  function revisar(): Record<string, string> {
    const problemas: Record<string, string> = {};
    if (!servicioId) problemas.servicioId = "Elige el servicio.";
    if (!fecha) problemas.fecha = "Indica la fecha que acordaron.";
    if (!hora) problemas.hora = "Indica la hora que acordaron.";
    if (fecha && hora) {
      const resultado = instanteDesdeHoraChile(fecha, hora);
      if ("error" in resultado) {
        problemas.hora = resultado.error === "HORA_INEXISTENTE" ? "Esa hora no existe ese día por el cambio de horario. Elige otra." : "Revisa la fecha y la hora.";
      } else if (resultado.instante.getTime() <= Date.now()) {
        problemas.fecha = "La fecha y hora de la cita ya pasaron.";
      }
    }
    if (nota.trim().length > LARGO_MAXIMO_NOTA_CITA) problemas.nota = `La nota no puede superar los ${LARGO_MAXIMO_NOTA_CITA} caracteres.`;
    return problemas;
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErrorGeneral(null);
    const problemas = revisar();
    setErrores(problemas);
    if (Object.keys(problemas).length > 0) return;

    setEnviando(true);
    try {
      const cita = await cliente.proponerCita({
        servicioId,
        ...(clienteId ? { clienteId } : {}),
        fecha,
        hora,
        duracionMinutos: duracion ? Number(duracion) : null,
        nota: nota.trim() || null,
      });
      alRegistrar(cita);
    } catch (causa) {
      if (causa instanceof ErrorApi && causa.detalles.length > 0) {
        setErrores(Object.fromEntries(causa.detalles.map((detalle) => [detalle.campo, detalle.mensaje])));
      } else {
        setErrorGeneral(causa instanceof ErrorApi ? causa.message : "No fue posible registrar la cita. Intenta de nuevo.");
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={(evento) => void enviar(evento)} noValidate aria-label={`Registrar una cita con ${nombreOtraParte}`} className="mt-3">
      <p className="rounded-chico bg-niebla px-4 py-3 text-sm text-noche">
        Registra la fecha y hora que ya acordaron por WhatsApp. {nombreOtraParte} la verá en su cuenta y recibirá un correo para confirmarla.
      </p>
      {servicios.length > 1 && (
        <CampoSelector
          id={ids.servicio}
          etiqueta="Servicio"
          valor={servicioId}
          alCambiar={setServicioId}
          opciones={servicios.map((servicio) => ({ valor: servicio.id, texto: servicio.titulo }))}
          vacio="Elige el servicio"
          error={errores.servicioId}
        />
      )}
      <div className="grid gap-x-4 sm:grid-cols-2">
        <CampoTexto id={ids.fecha} etiqueta="Fecha" tipo="date" autoComplete="off" valor={fecha} alCambiar={setFecha} min={hoy} error={errores.fecha} />
        <CampoTexto
          id={ids.hora}
          etiqueta="Hora (de Chile)"
          tipo="time"
          autoComplete="off"
          valor={hora}
          alCambiar={setHora}
          error={errores.hora}
        />
      </div>
      <CampoSelector
        id={ids.duracion}
        etiqueta="Duración estimada (opcional)"
        valor={duracion}
        alCambiar={setDuracion}
        opciones={DURACIONES}
        vacio="Sin indicar"
        error={errores.duracionMinutos}
      />
      <CampoAreaTexto
        id={ids.nota}
        etiqueta="Nota (opcional)"
        valor={nota}
        alCambiar={setNota}
        minimo={0}
        maximo={LARGO_MAXIMO_NOTA_CITA}
        error={errores.nota}
        ayuda="Por ejemplo, la dirección o qué llevar. La ven los dos."
      />
      {errorGeneral && (
        <p role="alert" className="mt-4 rounded-chico border border-error-700/20 bg-error-50 px-4 py-3 text-sm font-medium text-error-700">
          {errorGeneral}
        </p>
      )}
      <div className="mt-5 grid gap-2 sm:grid-cols-2">
        <Boton type="button" variante="secundario" disabled={enviando} onClick={alCancelar}>
          Cancelar
        </Boton>
        <Boton type="submit" cargando={enviando}>
          {enviando ? "Registrando…" : "Registrar cita"}
        </Boton>
      </div>
    </form>
  );
}
