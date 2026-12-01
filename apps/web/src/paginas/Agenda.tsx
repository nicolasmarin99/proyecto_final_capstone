import { useEffect, useId, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { partesHoraChile } from "@localcl/shared";
import { clienteApi, type Cita, type ClienteApi, type ContactoAgenda } from "../api/cliente";
import { useAuth } from "../auth/ContextoAuth";
import { Boton } from "../componentes/Boton";
import { FormularioCita } from "../componentes/FormularioCita";
import { Pagina } from "../componentes/Pagina";
import { TarjetaCita } from "../componentes/TarjetaCita";

/*
  «Mi agenda»: la misma página para clientes y prestadores. Cada cita viene
  de la API ya vista desde la parte que es la cuenta en ELLA (un prestador
  también contrata a otros), así que la página no decide nada por el rol.

  Todas las fechas se muestran en hora de Chile, con las funciones de
  @localcl/shared: el navegador puede estar en otra zona horaria.
*/

const ABIERTAS = new Set(["PROPUESTA", "CONFIRMADA"]);
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS_SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

/** Esperan mi respuesta / próximas / pasadas y cerradas. */
function agrupar(citas: Cita[]) {
  const porFecha = (a: Cita, b: Cita) => a.inicio.localeCompare(b.inicio);
  return {
    esperanRespuesta: citas.filter((cita) => cita.puedoResponder).sort(porFecha),
    proximas: citas.filter((cita) => ABIERTAS.has(cita.estado) && !cita.puedoResponder).sort(porFecha),
    pasadas: citas.filter((cita) => !ABIERTAS.has(cita.estado)).sort((a, b) => porFecha(b, a)),
  };
}

function Grupo({ titulo, citas, ...resto }: { titulo: string; citas: Cita[]; cliente: ClienteApi; resaltada: string | null; destacadas?: boolean; alCambiar(cita: Cita, aviso: string): void }) {
  const idTitulo = useId();
  if (citas.length === 0) return null;
  return (
    <section aria-labelledby={idTitulo} className="mt-6">
      <h2 id={idTitulo} className="font-titulos text-lg font-bold text-noche">
        {titulo} <span className="text-sm font-medium text-texto-suave">({citas.length})</span>
      </h2>
      <ul className="mt-3 space-y-3">
        {citas.map((cita) => (
          <li key={cita.id}>
            <TarjetaCita cita={cita} cliente={resto.cliente} destacada={resto.destacadas || resto.resaltada === cita.id} alCambiar={resto.alCambiar} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Un mes en cuadrícula (lunes a domingo), con las citas de cada día en hora de Chile. */
function VistaMes({ citas, cliente, alCambiar }: { citas: Cita[]; cliente: ClienteApi; alCambiar(cita: Cita, aviso: string): void }) {
  const hoy = partesHoraChile(new Date()).fecha;
  const [mes, setMes] = useState(() => ({ anio: Number(hoy.slice(0, 4)), mes: Number(hoy.slice(5, 7)) }));
  const [dia, setDia] = useState<string | null>(null);

  const porDia = useMemo(() => {
    const mapa = new Map<string, Cita[]>();
    for (const cita of citas) {
      const fecha = partesHoraChile(new Date(cita.inicio)).fecha;
      mapa.set(fecha, [...(mapa.get(fecha) ?? []), cita]);
    }
    return mapa;
  }, [citas]);

  const dos = (n: number) => String(n).padStart(2, "0");
  const diasDelMes = new Date(Date.UTC(mes.anio, mes.mes, 0)).getUTCDate();
  // getUTCDay: 0 domingo … 6 sábado → columnas de lunes a domingo.
  const vaciosAntes = (new Date(Date.UTC(mes.anio, mes.mes - 1, 1)).getUTCDay() + 6) % 7;
  const celdas = [...Array<null>(vaciosAntes).fill(null), ...Array.from({ length: diasDelMes }, (_, i) => `${mes.anio}-${dos(mes.mes)}-${dos(i + 1)}`)];
  const mover = (delta: number) => {
    setDia(null);
    setMes((actual) => {
      const fecha = new Date(Date.UTC(actual.anio, actual.mes - 1 + delta, 1));
      return { anio: fecha.getUTCFullYear(), mes: fecha.getUTCMonth() + 1 };
    });
  };
  const delDia = dia ? [...(porDia.get(dia) ?? [])].sort((a, b) => a.inicio.localeCompare(b.inicio)) : [];

  return (
    <section aria-label="Calendario del mes" className="mt-6">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => mover(-1)} className="min-h-11 cursor-pointer rounded-boton px-3 text-sm font-bold text-primario hover:bg-hielo" aria-label="Mes anterior">
          ‹ Anterior
        </button>
        <h2 className="font-titulos text-lg font-bold text-noche first-letter:uppercase" aria-live="polite">
          {MESES[mes.mes - 1]} {mes.anio}
        </h2>
        <button type="button" onClick={() => mover(1)} className="min-h-11 cursor-pointer rounded-boton px-3 text-sm font-bold text-primario hover:bg-hielo" aria-label="Mes siguiente">
          Siguiente ›
        </button>
      </div>
      <div role="grid" aria-label={`${MESES[mes.mes - 1]} ${mes.anio}`} className="mt-3 grid grid-cols-7 gap-1 text-center">
        {DIAS_SEMANA.map((nombre) => (
          <div key={nombre} role="columnheader" className="py-1 text-xs font-bold text-texto-suave">
            {nombre}
          </div>
        ))}
        {celdas.map((fecha, indice) => {
          if (!fecha) return <div key={`vacio-${indice}`} />;
          const citasDia = porDia.get(fecha) ?? [];
          const pendiente = citasDia.some((cita) => cita.puedoResponder);
          const seleccionado = dia === fecha;
          return (
            <button
              key={fecha}
              type="button"
              role="gridcell"
              aria-selected={seleccionado}
              aria-label={`${Number(fecha.slice(8))} de ${MESES[mes.mes - 1]}${citasDia.length ? `: ${citasDia.length} ${citasDia.length === 1 ? "cita" : "citas"}` : ""}`}
              onClick={() => setDia(fecha)}
              className={`flex min-h-12 cursor-pointer flex-col items-center justify-start rounded-chico border pt-1 text-sm focus-visible:outline-2 focus-visible:outline-primario ${
                seleccionado ? "border-primario bg-hielo" : "border-borde bg-blanco hover:bg-niebla"
              } ${fecha === hoy ? "font-bold text-primario" : "text-noche"}`}
            >
              {Number(fecha.slice(8))}
              {citasDia.length > 0 && (
                <span className={`mt-0.5 rounded-full px-1.5 text-[11px] font-bold ${pendiente ? "bg-primario text-blanco" : "bg-exito-50 text-exito-700"}`}>
                  {citasDia.length}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {dia && (
        <div className="mt-4">
          <h3 className="font-titulos text-base font-bold text-noche">
            {Number(dia.slice(8))} de {MESES[Number(dia.slice(5, 7)) - 1]}
          </h3>
          {delDia.length === 0 ? (
            <p className="mt-2 text-sm text-texto-suave">No tienes citas este día.</p>
          ) : (
            <ul className="mt-2 space-y-3">
              {delDia.map((cita) => (
                <li key={cita.id}>
                  <TarjetaCita cita={cita} cliente={cliente} destacada={cita.puedoResponder} alCambiar={alCambiar} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** Para el prestador: quienes lo contactaron, con la acción de registrar una cita con cada uno. */
function ContactosParaAgendar({ cliente, alRegistrar }: { cliente: ClienteApi; alRegistrar(cita: Cita, aviso: string): void }) {
  const idTitulo = useId();
  const [contactos, setContactos] = useState<ContactoAgenda[] | null>(null);
  const [servicios, setServicios] = useState<{ id: string; titulo: string }[]>([]);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!visible || contactos) return;
    let cancelado = false;
    Promise.all([cliente.contactosParaAgendar(), cliente.listarMisServicios()])
      .then(([lista, mios]) => {
        if (cancelado) return;
        setContactos(lista);
        setServicios(mios.servicios.filter((servicio) => servicio.visiblePublicamente).map((servicio) => ({ id: servicio.id, titulo: servicio.titulo })));
      })
      .catch(() => {
        if (!cancelado) setContactos([]);
      });
    return () => {
      cancelado = true;
    };
  }, [cliente, visible, contactos]);

  return (
    <section aria-labelledby={idTitulo} className="mt-6 rounded-medio border border-borde p-4 sm:p-5">
      <h2 id={idTitulo} className="font-titulos text-base font-bold text-noche">
        Quienes te contactaron
      </h2>
      <p className="mt-1 text-sm text-texto-suave">Si ya acordaste día y hora con alguno por WhatsApp, registra la cita aquí.</p>
      {!visible ? (
        <Boton type="button" variante="secundario" className="mt-3 sm:w-auto sm:px-6" onClick={() => setVisible(true)}>
          Registrar una cita con un contacto
        </Boton>
      ) : !contactos ? (
        <p className="mt-3 text-sm text-texto-suave">Cargando tus contactos…</p>
      ) : contactos.length === 0 ? (
        <p className="mt-3 rounded-chico bg-niebla px-4 py-3 text-sm text-noche">
          Todavía nadie te contactó desde LocalCL. Cuando alguien te escriba por WhatsApp desde uno de tus servicios, aparecerá aquí.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-borde">
          {contactos.map((contacto) => (
            <li key={contacto.clienteId} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold break-words text-noche">{contacto.nombre}</p>
                  {contacto.servicio && <p className="text-sm break-words text-texto-suave">Te escribió por «{contacto.servicio.titulo}»</p>}
                </div>
                {abierto !== contacto.clienteId && (
                  <Boton type="button" variante="secundario" className="w-auto! px-4" onClick={() => setAbierto(contacto.clienteId)}>
                    Registrar cita
                  </Boton>
                )}
              </div>
              {abierto === contacto.clienteId && (
                <FormularioCita
                  cliente={cliente}
                  servicios={
                    // El servicio por el que escribió, primero; luego los demás publicados.
                    contacto.servicio && servicios.some((servicio) => servicio.id === contacto.servicio?.id)
                      ? [contacto.servicio, ...servicios.filter((servicio) => servicio.id !== contacto.servicio?.id)]
                      : servicios
                  }
                  clienteId={contacto.clienteId}
                  nombreOtraParte={contacto.nombre}
                  alCancelar={() => setAbierto(null)}
                  alRegistrar={(cita) => {
                    setAbierto(null);
                    alRegistrar(cita, `Registraste la cita con ${contacto.nombre}. La verá en su cuenta y recibirá un correo para confirmarla.`);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function PaginaAgenda({ cliente = clienteApi }: { cliente?: ClienteApi }) {
  const { usuario } = useAuth();
  const [parametros] = useSearchParams();
  const resaltada = parametros.get("cita");
  const [citas, setCitas] = useState<Cita[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vista, setVista] = useState<"lista" | "mes">("lista");
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    cliente
      .listarCitas()
      .then((lista) => {
        if (!cancelado) setCitas(lista);
      })
      .catch(() => {
        if (!cancelado) setError("No fue posible cargar tu agenda.");
      });
    return () => {
      cancelado = true;
    };
  }, [cliente]);

  // Llegando desde el enlace de un correo (/agenda?cita=…): se baja hasta esa cita.
  const cargada = citas !== null;
  useEffect(() => {
    if (cargada && resaltada) document.getElementById(`cita-${resaltada}`)?.scrollIntoView?.({ block: "center" });
  }, [cargada, resaltada]);

  function alCambiar(cambiada: Cita, mensaje: string) {
    setAviso(mensaje);
    setCitas((actuales) => {
      const lista = actuales ?? [];
      return lista.some((cita) => cita.id === cambiada.id) ? lista.map((cita) => (cita.id === cambiada.id ? cambiada : cita)) : [...lista, cambiada];
    });
  }

  const grupos = agrupar(citas ?? []);
  const botonVista = (valor: "lista" | "mes", texto: string) => (
    <button
      type="button"
      aria-pressed={vista === valor}
      onClick={() => setVista(valor)}
      className={`min-h-11 flex-1 cursor-pointer rounded-boton px-4 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primario sm:flex-none ${
        vista === valor ? "bg-primario text-blanco" : "text-primario hover:bg-hielo"
      }`}
    >
      {texto}
    </button>
  );

  return (
    <Pagina titulo="Mi agenda" ancho="amplio">
      <p className="mt-2 text-[15px] text-texto-suave">Las citas que acordaste por WhatsApp, en hora de Chile.</p>

      <p role="status" className={aviso ? "mt-4 rounded-chico border border-exito-700/20 bg-exito-50 px-4 py-3 text-sm font-medium text-exito-700" : "sr-only"}>
        {aviso}
      </p>

      {usuario?.rol === "PRESTADOR" && <ContactosParaAgendar cliente={cliente} alRegistrar={alCambiar} />}

      {error && (
        <p role="alert" className="mt-6 rounded-chico border border-error-700/20 bg-error-50 px-4 py-3 text-sm font-medium text-error-700">
          {error}
        </p>
      )}
      {!error && !citas && <p className="mt-6 text-sm text-texto-suave">Cargando tu agenda…</p>}

      {citas && citas.length === 0 && (
        <div className="mt-6 rounded-medio bg-niebla px-4 py-5 text-sm text-noche">
          <p className="font-semibold">Aún no tienes citas.</p>
          <p className="mt-1">
            Las citas se registran después de coordinar por WhatsApp: cuando acuerdes día y hora,{" "}
            {usuario?.rol === "PRESTADOR"
              ? "regístrala aquí arriba, con la persona que te contactó,"
              : "regístrala desde la página del servicio,"}{" "}
            para tenerla en tu agenda. La otra persona la verá en su cuenta y recibirá un correo para confirmarla.
          </p>
        </div>
      )}

      {citas && citas.length > 0 && (
        <>
          <div role="group" aria-label="Cómo ver la agenda" className="mt-6 flex gap-1 rounded-boton border border-borde p-1 sm:inline-flex">
            {botonVista("lista", "Lista")}
            {botonVista("mes", "Mes")}
          </div>
          {vista === "lista" ? (
            <>
              <Grupo titulo="Esperan tu respuesta" citas={grupos.esperanRespuesta} cliente={cliente} resaltada={resaltada} destacadas alCambiar={alCambiar} />
              <Grupo titulo="Próximas" citas={grupos.proximas} cliente={cliente} resaltada={resaltada} alCambiar={alCambiar} />
              <Grupo titulo="Pasadas y cerradas" citas={grupos.pasadas} cliente={cliente} resaltada={resaltada} alCambiar={alCambiar} />
            </>
          ) : (
            <VistaMes citas={citas} cliente={cliente} alCambiar={alCambiar} />
          )}
        </>
      )}
    </Pagina>
  );
}
