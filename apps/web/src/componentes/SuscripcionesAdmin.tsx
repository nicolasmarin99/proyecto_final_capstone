import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { ErrorApi, type ClienteApi, type SuscripcionAdmin } from "../api/cliente";
import { Boton } from "./Boton";
import { CampoAreaTexto } from "./CampoAreaTexto";
import { CampoTexto } from "./CampoTexto";

const fecha = new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "America/Santiago" });

/** Cancelar una suscripción: siempre con motivo (queda en la bitácora). */
function Cancelar({ suscripcion, cliente, alCancelar }: { suscripcion: SuscripcionAdmin; cliente: ClienteApi; alCancelar(): void }) {
  const idMotivo = useId();
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (motivo.trim().length < 5) {
      setError("Explica el motivo en al menos 5 caracteres.");
      return;
    }
    setEnviando(true);
    try {
      await cliente.cancelarSuscripcion(suscripcion.id, motivo.trim());
      alCancelar();
    } catch (causa) {
      setError(causa instanceof ErrorApi ? (causa.mensajeDe("motivo") ?? causa.message) : "No fue posible cancelarla.");
      setEnviando(false);
    }
  }

  if (!abierto) {
    return (
      <Boton type="button" variante="secundario" className="w-auto! px-4" onClick={() => setAbierto(true)}>
        Cancelar<span className="sr-only"> la suscripción de {suscripcion.prestador.nombre}</span>
      </Boton>
    );
  }
  return (
    <form onSubmit={(evento) => void enviar(evento)} noValidate className="mt-2 w-full">
      <CampoAreaTexto
        id={idMotivo}
        etiqueta="Motivo de la cancelación"
        valor={motivo}
        alCambiar={(valor) => {
          setMotivo(valor);
          setError(undefined);
        }}
        minimo={5}
        maximo={300}
        error={error}
        ayuda="Queda en la bitácora de la suscripción."
      />
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <Boton type="button" variante="secundario" disabled={enviando} onClick={() => setAbierto(false)}>
          Volver
        </Boton>
        <Boton type="submit" cargando={enviando}>
          {enviando ? "Cancelando…" : "Cancelar suscripción"}
        </Boton>
      </div>
    </form>
  );
}

/**
 * Suscripciones, en el panel: activar el premium a mano (origen MANUAL,
 * aparte de lo que se paga con Flow), cancelar, y la lista de vigentes con las que vencen en los
 * próximos 7 días destacadas. Todo con motivo, que queda en la bitácora.
 */
export function SuscripcionesAdmin({ cliente }: { cliente: ClienteApi }) {
  const idTitulo = useId();
  const ids = { correo: useId(), meses: useId(), motivo: useId() };
  const [lista, setLista] = useState<SuscripcionAdmin[] | null>(null);
  const [errorLista, setErrorLista] = useState(false);
  const [correo, setCorreo] = useState("");
  const [meses, setMeses] = useState("1");
  const [motivo, setMotivo] = useState("");
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(() => {
    cliente
      .listarSuscripcionesVigentes()
      .then((respuesta) => {
        setLista(respuesta);
        setErrorLista(false);
      })
      .catch(() => setErrorLista(true));
  }, [cliente]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function activar(evento: FormEvent) {
    evento.preventDefault();
    setErrorGeneral(null);
    setAviso(null);
    const problemas: Record<string, string> = {};
    if (!correo.trim()) problemas.correo = "Indica el correo del prestador.";
    const numero = Number(meses);
    if (!Number.isInteger(numero) || numero < 1 || numero > 24) problemas.meses = "Entre 1 y 24 meses.";
    if (motivo.trim().length < 5) problemas.motivo = "Explica el motivo en al menos 5 caracteres.";
    setErrores(problemas);
    if (Object.keys(problemas).length > 0) return;

    setEnviando(true);
    try {
      await cliente.activarPremium({ correo: correo.trim(), meses: numero, motivo: motivo.trim() });
      setAviso(`Activaste el plan Premium a ${correo.trim()} por ${numero} ${numero === 1 ? "mes" : "meses"}.`);
      setCorreo("");
      setMotivo("");
      setMeses("1");
      cargar();
    } catch (causa) {
      if (causa instanceof ErrorApi && causa.detalles.length > 0) {
        setErrores(Object.fromEntries(causa.detalles.map((detalle) => [detalle.campo, detalle.mensaje])));
      } else {
        setErrorGeneral(causa instanceof ErrorApi ? causa.message : "No fue posible activar el plan.");
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section aria-labelledby={idTitulo} className="mt-8 border-t border-borde pt-6">
      <h2 id={idTitulo} className="font-titulos text-lg font-bold text-noche">
        Suscripciones
      </h2>
      <p className="mt-1 text-sm text-texto-suave">
        Los prestadores contratan el plan Premium con Flow. Aquí se activa a mano (convenios, cortesías o un pago que hubo que corregir); queda como «activada a mano».
      </p>

      <form onSubmit={(evento) => void activar(evento)} noValidate aria-label="Activar el plan Premium" className="mt-4 rounded-medio border border-borde p-4">
        <h3 className="font-titulos text-base font-bold text-noche">Activar el plan Premium</h3>
        <div className="grid gap-x-4 sm:grid-cols-[2fr_1fr]">
          <CampoTexto id={ids.correo} etiqueta="Correo del prestador" tipo="email" autoComplete="off" valor={correo} alCambiar={setCorreo} error={errores.correo} />
          <CampoTexto id={ids.meses} etiqueta="Duración (meses)" tipo="number" autoComplete="off" inputMode="numeric" valor={meses} alCambiar={setMeses} error={errores.meses} />
        </div>
        <CampoAreaTexto
          id={ids.motivo}
          etiqueta="Motivo"
          valor={motivo}
          alCambiar={setMotivo}
          minimo={5}
          maximo={300}
          error={errores.motivo}
          ayuda="Queda en la bitácora de la suscripción."
        />
        {errorGeneral && (
          <p role="alert" className="mt-4 rounded-chico border border-error-700/20 bg-error-50 px-4 py-3 text-sm font-medium text-error-700">
            {errorGeneral}
          </p>
        )}
        <Boton type="submit" cargando={enviando} className="mt-4 sm:w-auto sm:px-6">
          {enviando ? "Activando…" : "Activar Premium"}
        </Boton>
      </form>
      <p role="status" className={aviso ? "mt-3 text-sm font-medium text-exito-700" : "sr-only"}>
        {aviso}
      </p>

      <h3 className="mt-6 font-titulos text-base font-bold text-noche">Vigentes</h3>
      {errorLista && <p className="mt-2 text-sm text-error-700">No fue posible cargar las suscripciones.</p>}
      {!errorLista && lista?.length === 0 && <p className="mt-2 text-sm text-texto-suave">No hay suscripciones vigentes.</p>}
      {lista && lista.length > 0 && (
        <ul aria-label="Suscripciones vigentes" className="mt-2 space-y-2">
          {lista.map((suscripcion) => (
            <li
              key={suscripcion.id}
              className={`rounded-medio border p-3 ${suscripcion.venceProntamente ? "border-alerta-700/40 bg-alerta-50" : "border-borde bg-blanco"}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold break-words text-noche">
                    {suscripcion.prestador.nombre} <span className="font-normal text-texto-suave">· {suscripcion.prestador.correo}</span>
                  </p>
                  <p className="text-sm text-noche">
                    {suscripcion.plan} · vence el {fecha.format(new Date(suscripcion.termino))}
                    {suscripcion.origen === "MANUAL" ? " · activada a mano" : suscripcion.seRenueva ? " · pagada con Flow, se renueva" : " · pagada con Flow, no se renueva"}
                  </p>
                  {suscripcion.estado === "EN_GRACIA" && <p className="text-sm font-bold text-alerta-700">En gracia: falló el cobro de la renovación</p>}
                  {suscripcion.venceProntamente && <p className="text-sm font-bold text-alerta-700">Vence en los próximos 7 días</p>}
                </div>
                <Cancelar
                  suscripcion={suscripcion}
                  cliente={cliente}
                  alCancelar={() => {
                    setAviso(`Cancelaste la suscripción de ${suscripcion.prestador.nombre}.`);
                    cargar();
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
