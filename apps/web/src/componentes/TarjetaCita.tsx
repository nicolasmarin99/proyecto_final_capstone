import { useId, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { LARGO_MAXIMO_MOTIVO_CITA, LARGO_MINIMO_MOTIVO_CANCELACION, textoCitaChile } from "@localcl/shared";
import { ErrorApi, type Cita, type ClienteApi } from "../api/cliente";
import { Boton } from "./Boton";
import { CampoAreaTexto } from "./CampoAreaTexto";

/** El estado de la cita dicho para quien la mira. */
export function textoEstado(cita: Cita): { texto: string; tono: "espera" | "accion" | "ok" | "cerrada" } {
  const otra = cita.otraParte.nombre;
  switch (cita.estado) {
    case "PROPUESTA":
      return cita.propuestaPorMi
        ? { texto: `Esperando a ${otra}`, tono: "espera" }
        : { texto: "Espera tu respuesta", tono: "accion" };
    case "CONFIRMADA":
      return { texto: "Confirmada", tono: "ok" };
    case "RECHAZADA":
      return { texto: cita.propuestaPorMi ? `${otra} la rechazó` : "La rechazaste", tono: "cerrada" };
    case "CANCELADA":
      return { texto: cita.cancelacion?.porMi ? "La cancelaste" : `${otra} la canceló`, tono: "cerrada" };
    case "REALIZADA":
      return { texto: "Realizada", tono: "cerrada" };
    case "VENCIDA":
      return { texto: "No se confirmó a tiempo", tono: "cerrada" };
  }
}

const TONOS = {
  espera: "bg-alerta-50 text-alerta-700",
  accion: "bg-primario text-blanco",
  ok: "bg-exito-50 text-exito-700",
  cerrada: "bg-niebla text-texto-suave",
};

function textoDuracion(minutos: number): string {
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (horas === 0) return `${resto} minutos`;
  return resto === 0 ? `${horas} ${horas === 1 ? "hora" : "horas"}` : `${horas} h ${resto} min`;
}

type Modo = "leer" | "revisandoChoques" | "avisoChoques" | "rechazar" | "cancelar";

/**
 * Una cita con lo que se puede hacer con ella. Confirmar no es inmediato si
 * hay choques: primero se piden a la API las otras citas confirmadas que se
 * superponen y, si hay, se muestran ANTES de confirmar. Es un aviso: se
 * puede confirmar igual.
 */
export function TarjetaCita({
  cita,
  cliente,
  destacada = false,
  alCambiar,
}: {
  cita: Cita;
  cliente: ClienteApi;
  destacada?: boolean;
  alCambiar(cita: Cita, aviso: string): void;
}) {
  const idTitulo = useId();
  const idMotivo = useId();
  const [modo, setModo] = useState<Modo>("leer");
  const [choques, setChoques] = useState<Cita[]>([]);
  const [motivo, setMotivo] = useState("");
  const [errorMotivo, setErrorMotivo] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const estado = textoEstado(cita);
  const otra = cita.otraParte.nombre;

  async function accion(hacer: () => Promise<void>) {
    setError(null);
    setEnviando(true);
    try {
      await hacer();
    } catch (causa) {
      setError(causa instanceof ErrorApi ? (causa.mensajeDe("motivo") ?? causa.message) : "No fue posible conectar con el servidor. Intenta de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  const confirmar = () =>
    accion(async () => {
      const { cita: confirmada } = await cliente.confirmarCita(cita.id);
      setModo("leer");
      alCambiar(confirmada, `Confirmaste la cita con ${otra}. ${otra} la verá confirmada en su cuenta y recibirá un correo.`);
    });

  // Primero los choques; si no hay, se confirma de una.
  const revisarYConfirmar = () =>
    accion(async () => {
      setModo("revisandoChoques");
      const detalle = await cliente.obtenerCita(cita.id);
      if (detalle.choques.length > 0) {
        setChoques(detalle.choques);
        setModo("avisoChoques");
        return;
      }
      const { cita: confirmada } = await cliente.confirmarCita(cita.id);
      setModo("leer");
      alCambiar(confirmada, `Confirmaste la cita con ${otra}. ${otra} la verá confirmada en su cuenta y recibirá un correo.`);
    }).finally(() => setModo((actual) => (actual === "revisandoChoques" ? "leer" : actual)));

  function rechazar(evento: FormEvent) {
    evento.preventDefault();
    void accion(async () => {
      const rechazada = await cliente.rechazarCita(cita.id, motivo.trim() || null);
      setModo("leer");
      alCambiar(
        rechazada,
        `Rechazaste la cita. Si quieren otra fecha, coordínenla por WhatsApp y vuelvan a registrarla aquí. ${otra} lo verá en su cuenta y recibirá un correo.`,
      );
    });
  }

  function cancelar(evento: FormEvent) {
    evento.preventDefault();
    if (motivo.trim().length < LARGO_MINIMO_MOTIVO_CANCELACION) {
      setErrorMotivo(`Explica el motivo en al menos ${LARGO_MINIMO_MOTIVO_CANCELACION} caracteres.`);
      return;
    }
    void accion(async () => {
      const cancelada = await cliente.cancelarCita(cita.id, motivo.trim());
      setModo("leer");
      alCambiar(cancelada, `Cancelaste la cita. ${otra} lo verá en su cuenta y recibirá un correo con el motivo.`);
    });
  }

  return (
    <article
      id={`cita-${cita.id}`}
      aria-labelledby={idTitulo}
      className={`scroll-mt-6 rounded-medio border p-4 ${destacada ? "border-primario bg-hielo" : "border-borde bg-blanco"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm font-bold text-primario first-letter:uppercase">{textoCitaChile(new Date(cita.inicio))}</p>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${TONOS[estado.tono]}`}>{estado.texto}</span>
      </div>
      <h3 id={idTitulo} className="mt-1 font-titulos text-base font-bold break-words text-noche">
        <Link to={`/servicios/${cita.servicio.id}`} className="hover:text-primario hover:underline">
          {cita.servicio.titulo}
        </Link>
      </h3>
      <p className="mt-0.5 text-sm text-texto-suave">
        {cita.miParte === "CLIENTE" ? "Con" : "Para"} {otra}
        {cita.duracionMinutos ? ` · ${textoDuracion(cita.duracionMinutos)}` : ""}
      </p>
      {cita.nota && <p className="mt-2 text-sm break-words whitespace-pre-line text-noche">{cita.nota}</p>}
      {cita.estado === "RECHAZADA" && (
        <p className="mt-2 text-sm text-noche">
          {cita.motivoRechazo && <span className="block">Motivo: {cita.motivoRechazo}</span>}
          Si todavía quieren hacerlo, coordinen otra fecha por WhatsApp y vuelvan a registrarla aquí.
        </p>
      )}
      {cita.cancelacion && <p className="mt-2 text-sm text-noche">Motivo: {cita.cancelacion.motivo}</p>}

      {error && (
        <p role="alert" className="mt-3 rounded-chico border border-error-700/20 bg-error-50 px-3 py-2 text-sm font-medium text-error-700">
          {error}
        </p>
      )}

      {modo === "avisoChoques" && (
        <div role="group" aria-label="Aviso de choque de horario" className="mt-3 rounded-chico border border-alerta-700/30 bg-alerta-50 p-3 text-sm text-alerta-700">
          <p className="font-semibold">Ya tienes otra cita confirmada a esa hora:</p>
          <ul className="mt-1 list-disc pl-5">
            {choques.map((choque) => (
              <li key={choque.id}>
                {choque.servicio.titulo} con {choque.otraParte.nombre}, {textoCitaChile(new Date(choque.inicio))}
              </li>
            ))}
          </ul>
          <p className="mt-1">Puedes confirmar igual si alcanzas a hacer las dos.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Boton type="button" variante="secundario" disabled={enviando} onClick={() => setModo("leer")}>
              Volver
            </Boton>
            <Boton type="button" cargando={enviando} onClick={() => void confirmar()}>
              {enviando ? "Confirmando…" : "Confirmar igual"}
            </Boton>
          </div>
        </div>
      )}

      {(modo === "rechazar" || modo === "cancelar") && (
        <form onSubmit={modo === "rechazar" ? rechazar : cancelar} noValidate className="mt-1">
          <CampoAreaTexto
            id={idMotivo}
            etiqueta={modo === "rechazar" ? "Motivo (opcional)" : "Motivo de la cancelación"}
            valor={motivo}
            alCambiar={(valor) => {
              setMotivo(valor);
              setErrorMotivo(undefined);
            }}
            minimo={modo === "rechazar" ? 0 : LARGO_MINIMO_MOTIVO_CANCELACION}
            maximo={LARGO_MAXIMO_MOTIVO_CITA}
            error={errorMotivo}
            ayuda={modo === "rechazar" ? `${otra} lo verá junto con el rechazo.` : `La cancelación es definitiva. ${otra} verá el motivo.`}
          />
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Boton type="button" variante="secundario" disabled={enviando} onClick={() => setModo("leer")}>
              Volver
            </Boton>
            <Boton type="submit" cargando={enviando}>
              {modo === "rechazar" ? (enviando ? "Rechazando…" : "Rechazar cita") : enviando ? "Cancelando…" : "Cancelar cita"}
            </Boton>
          </div>
        </form>
      )}

      {(modo === "leer" || modo === "revisandoChoques") && (cita.puedoResponder || cita.puedoCancelar) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {cita.puedoResponder && (
            <>
              <Boton type="button" cargando={modo === "revisandoChoques"} className="w-auto! px-5" onClick={() => void revisarYConfirmar()}>
                Confirmar
              </Boton>
              <Boton type="button" variante="secundario" disabled={enviando} className="w-auto! px-5" onClick={() => setModo("rechazar")}>
                Rechazar
              </Boton>
            </>
          )}
          {cita.puedoCancelar && (
            <Boton type="button" variante="secundario" className="w-auto! px-5" onClick={() => setModo("cancelar")}>
              Cancelar cita
            </Boton>
          )}
        </div>
      )}
    </article>
  );
}
