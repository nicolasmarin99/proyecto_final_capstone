import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { ErrorApi, type ClienteApi, type MiPlan, type Plan, type Terminos } from "../../api/cliente";
import { useAuth } from "../../auth/ContextoAuth";
import { SeccionArea } from "../../componentes/AreaPrestador";
import { Boton } from "../../componentes/Boton";
import { DocumentoLegal } from "../../componentes/DocumentoLegal";
import { textoLimite, textoPrecioPlan } from "../../componentes/planes";

const fecha = new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "America/Santiago" });

/** Cada cuánto se vuelve a preguntar mientras Flow confirma, y hasta cuántas veces. */
const ESPERA_CONFIRMACION_MS = 5000;
const CONSULTAS_MAXIMAS = 12;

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

const MENSAJES_RETORNO = {
  confirmado: { texto: "¡Listo! Flow confirmó tu pago y tu plan Premium ya está activo.", clases: "border-exito-700/20 bg-exito-50 text-exito-700" },
  procesando: { texto: "Estamos esperando que Flow confirme tu pago. Puede tardar unos minutos; esta página se actualiza sola.", clases: "border-borde bg-niebla text-noche" },
  cancelado: { texto: "No se completó el registro de la tarjeta en Flow. No se te cobró nada; puedes intentarlo de nuevo.", clases: "border-alerta-700/30 bg-alerta-50 text-noche" },
} as const;

type ResultadoRetorno = keyof typeof MENSAJES_RETORNO;

function esResultadoRetorno(valor: string | null): valor is ResultadoRetorno {
  return valor === "confirmado" || valor === "procesando" || valor === "cancelado";
}

/**
 * Contratar: leer y aceptar los términos de la suscripción y seguir a Flow.
 * La tarjeta se escribe en el sitio de Flow: esta página nunca la pide.
 */
function ContratarPremium({ cliente, premium, irA, reintento }: { cliente: ClienteApi; premium: Plan; irA(url: string): void; reintento: boolean }) {
  const idCasilla = useId();
  const idError = `${idCasilla}-error`;
  const [terminos, setTerminos] = useState<Terminos | null>(null);
  const [errorTerminos, setErrorTerminos] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [acepta, setAcepta] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let cancelado = false;
    setErrorTerminos(false);
    cliente
      .obtenerTerminosSuscripcion()
      .then((respuesta) => {
        if (!cancelado) setTerminos(respuesta);
      })
      .catch(() => {
        if (!cancelado) setErrorTerminos(true);
      });
    return () => {
      cancelado = true;
    };
  }, [cliente, recarga]);

  async function contratar(evento: FormEvent) {
    evento.preventDefault();
    if (!terminos) return;
    if (!acepta) {
      setError("Para contratar, marca que leíste y aceptas los términos de la suscripción.");
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      irA(await cliente.contratarPremium(terminos.version));
      // No se apaga «enviando»: el navegador se va a Flow.
    } catch (causa) {
      setEnviando(false);
      if (causa instanceof ErrorApi && causa.codigo === "TERMINOS_SUSCRIPCION_DESACTUALIZADOS") {
        setAcepta(false);
        setRecarga((actual) => actual + 1);
      }
      setError(causa instanceof ErrorApi ? causa.message : "No fue posible iniciar la contratación. Intenta de nuevo.");
    }
  }

  return (
    <section aria-labelledby={`${idCasilla}-titulo`} className="mt-8 rounded-medio border border-primario/40 p-4 sm:p-5">
      <h2 id={`${idCasilla}-titulo`} className="font-titulos text-lg font-bold text-noche">
        {reintento ? "Volver a intentarlo" : `Contratar ${premium.nombre}`}
      </h2>
      {reintento && (
        <p className="mt-1 text-sm text-noche">
          Si no terminaste en Flow, contrata de nuevo: la contratación anterior se anula. Si ya habías registrado tu tarjeta, te lo diremos y no se te cobrará dos veces.
        </p>
      )}
      <p className="mt-1 text-sm text-noche">
        {textoPrecioPlan(premium.precioMensual)}, con renovación automática. Puedes cancelar cuando quieras y mantienes el plan hasta el final del mes pagado.
      </p>
      <p className="mt-2 text-sm text-texto-suave">
        El pago lo procesa Flow: te llevaremos a su sitio para registrar tu tarjeta. LocalCL no recibe ni guarda los datos de tu tarjeta.
      </p>

      {errorTerminos && (
        <p role="alert" className="mt-4 text-sm font-medium text-error-700">
          No fue posible cargar los términos de la suscripción.{" "}
          <button type="button" className="underline" onClick={() => setRecarga((actual) => actual + 1)}>
            Reintentar
          </button>
        </p>
      )}
      {!errorTerminos && !terminos && <p className="mt-4 text-sm text-texto-suave">Cargando los términos de la suscripción…</p>}

      {terminos && (
        <form onSubmit={(evento) => void contratar(evento)} noValidate className="mt-4">
          <details className="rounded-chico border border-borde bg-blanco">
            <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-primario">Leer los términos de la suscripción (versión {terminos.version})</summary>
            <div className="max-h-80 overflow-y-auto border-t border-borde px-3 py-2 text-sm">
              <DocumentoLegal contenido={terminos.contenido} nivelTitulo={2} />
            </div>
          </details>
          <div className="mt-4 flex items-start gap-3">
            <input
              id={idCasilla}
              type="checkbox"
              checked={acepta}
              onChange={(evento) => {
                setAcepta(evento.target.checked);
                setError(null);
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? idError : undefined}
              className="mt-0.5 size-5 shrink-0 cursor-pointer accent-primario"
            />
            <label htmlFor={idCasilla} className="cursor-pointer text-sm leading-relaxed text-noche">
              Leí y acepto los términos de la suscripción al plan {premium.nombre} (versión {terminos.version}), incluida la renovación automática mensual.
            </label>
          </div>
          {error && (
            <p id={idError} role="alert" className="mt-2 text-sm font-medium text-error-700">
              {error}
            </p>
          )}
          <Boton type="submit" cargando={enviando} className="mt-4 sm:w-auto sm:px-6">
            {enviando ? "Te estamos llevando a Flow…" : `Contratar ${premium.nombre}`}
          </Boton>
        </form>
      )}
    </section>
  );
}

/** Cancelar la suscripción de la pasarela, con un paso de confirmación. */
function CancelarSuscripcion({ cliente, hasta, enGracia, alCancelar }: { cliente: ClienteApi; hasta: string; enGracia: boolean; alCancelar(mensaje: string): void }) {
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancelar() {
    setEnviando(true);
    setError(null);
    try {
      const respuesta = await cliente.cancelarMiSuscripcion();
      alCancelar(respuesta.hasta ? `Cancelaste la renovación. Mantienes el plan hasta el ${fecha.format(new Date(respuesta.hasta))}.` : respuesta.mensaje);
    } catch (causa) {
      setError(causa instanceof ErrorApi ? causa.message : "No fue posible cancelar. Intenta de nuevo.");
      setEnviando(false);
    }
  }

  if (!confirmando) {
    return (
      <Boton type="button" variante="secundario" className="mt-4 sm:w-auto sm:px-6" onClick={() => setConfirmando(true)}>
        Cancelar suscripción
      </Boton>
    );
  }
  return (
    <div role="group" aria-label="Confirmar la cancelación" className="mt-4 rounded-chico border border-borde bg-niebla p-3">
      <p className="text-sm text-noche">
        {enGracia
          ? "Tu último cobro falló: si cancelas ahora, el plan termina hoy."
          : `No se te cobrará más. Mantienes el plan hasta el ${fecha.format(new Date(hasta))}; después pasas al gratuito y tus servicios siguen publicados.`}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm font-medium text-error-700">
          {error}
        </p>
      )}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <Boton type="button" variante="secundario" disabled={enviando} onClick={() => setConfirmando(false)}>
          Volver
        </Boton>
        <Boton type="button" cargando={enviando} onClick={() => void cancelar()}>
          {enviando ? "Cancelando…" : "Sí, cancelar"}
        </Boton>
      </div>
    </div>
  );
}

const irAlNavegador = (url: string) => window.location.assign(url);

/**
 * «Mi plan»: el plan del prestador, hasta cuándo, cuántos servicios usa de
 * los que le permite, la comparación de los dos planes, y contratar o
 * cancelar el premium con Flow.
 */
export default function PaginaMiPlan({ irA = irAlNavegador }: { irA?: (url: string) => void }) {
  const { cliente } = useAuth();
  const [parametros] = useSearchParams();
  const retorno = parametros.get("pago");
  const [datos, setDatos] = useState<MiPlan | null>(null);
  const [error, setError] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [consultas, setConsultas] = useState(0);

  const cargar = useCallback(() => {
    cliente
      .obtenerMiPlan()
      .then((respuesta) => {
        setDatos(respuesta);
        setError(false);
      })
      .catch(() => setError(true));
  }, [cliente]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  // Mientras Flow confirma, se vuelve a preguntar cada 5 s (hasta un minuto).
  const esperandoPago = datos !== null && datos.contratacionPendiente && datos.suscripcion === null;
  useEffect(() => {
    if (!esperandoPago || consultas >= CONSULTAS_MAXIMAS) return;
    const temporizador = setTimeout(() => {
      setConsultas((actual) => actual + 1);
      cargar();
    }, ESPERA_CONFIRMACION_MS);
    return () => clearTimeout(temporizador);
  }, [esperandoPago, consultas, cargar]);

  const limite = datos?.plan.limiteServicios ?? null;
  const sobreElLimite = datos !== null && limite !== null && datos.serviciosQueOcupanCupo > limite;
  const premium = datos?.planes.find((plan) => plan.limiteServicios === null && plan.codigo !== datos.plan.codigo) ?? null;
  const suscripcion = datos?.suscripcion ?? null;
  // Si el pago ya se confirmó, el aviso de «procesando» deja de tener sentido.
  const mensajeRetorno = esResultadoRetorno(retorno) ? MENSAJES_RETORNO[retorno === "procesando" && suscripcion ? "confirmado" : retorno] : null;

  return (
    <SeccionArea titulo="Mi plan" bajada="Tu plan, cuántos servicios te permite y qué incluye cada uno.">
      {mensajeRetorno && (
        <p role="status" className={`mb-4 rounded-chico border px-4 py-3 text-sm font-medium ${mensajeRetorno.clases}`}>
          {mensajeRetorno.texto}
        </p>
      )}
      {aviso && (
        <p role="status" className="mb-4 rounded-chico border border-exito-700/20 bg-exito-50 px-4 py-3 text-sm font-medium text-exito-700">
          {aviso}
        </p>
      )}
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
            {suscripcion && suscripcion.estado === "EN_GRACIA" && (
              <p role="alert" className="mt-2 rounded-chico border border-alerta-700/30 bg-alerta-50 px-3 py-2 text-sm text-noche">
                No pudimos cobrar la renovación. Mantienes el plan hasta el {fecha.format(new Date(suscripcion.termino))} mientras Flow reintenta el cobro.
              </p>
            )}
            {suscripcion && suscripcion.estado === "ACTIVA" && suscripcion.origen === "PASARELA" && suscripcion.seRenueva && (
              <p className="mt-1 text-sm text-noche">
                Se renueva automáticamente el {fecha.format(new Date(suscripcion.pagadoHasta ?? suscripcion.termino))}.
              </p>
            )}
            {suscripcion && suscripcion.estado === "ACTIVA" && !suscripcion.seRenueva && (
              <p className="mt-1 text-sm text-noche">
                Vigente hasta el {fecha.format(new Date(suscripcion.termino))}. No se renovará.
              </p>
            )}
            {esperandoPago && (
              <p className="mt-2 rounded-chico bg-niebla px-3 py-2 text-sm text-noche">
                Tienes una contratación esperando la confirmación de Flow. Tu plan cambia en cuanto se confirme el pago. Si saliste del formulario de Flow sin
                terminar, puedes intentarlo de nuevo más abajo.
              </p>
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
            {suscripcion && suscripcion.origen === "PASARELA" && suscripcion.seRenueva && (
              <CancelarSuscripcion
                cliente={cliente}
                hasta={suscripcion.pagadoHasta ?? suscripcion.termino}
                enGracia={suscripcion.estado === "EN_GRACIA"}
                alCancelar={(mensaje) => {
                  setAviso(mensaje);
                  cargar();
                }}
              />
            )}
          </section>

          <h2 className="mt-8 font-titulos text-lg font-bold text-noche">Compara los planes</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {datos.planes.map((plan) => (
              <TarjetaPlan key={plan.codigo} plan={plan} actual={plan.codigo === datos.plan.codigo} />
            ))}
          </div>

          {/*
            Con una contratación pendiente también se ofrece: quien salió del
            formulario de Flow sin terminar no debe esperar a que caduque. La
            API, antes de reemplazarla, le pregunta a Flow si esa ya se pagó
            (y en ese caso no crea otra), así que no hay doble cobro.
          */}
          {premium && !suscripcion && datos.pagoEnLinea && <ContratarPremium cliente={cliente} premium={premium} irA={irA} reintento={esperandoPago} />}

          {premium && !suscripcion && !datos.pagoEnLinea && (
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
