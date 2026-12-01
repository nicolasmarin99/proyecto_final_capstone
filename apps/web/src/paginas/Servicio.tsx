import { useEffect, useId, useState } from "react";
import { Link, useParams } from "react-router";
import { mensajeContactoWhatsApp } from "@localcl/shared";
import { clienteApi, ErrorApi, type ClienteApi, type ServicioPublico } from "../api/cliente";
import { useAuth } from "../auth/ContextoAuth";
import { Avatar } from "../componentes/Avatar";
import { Boton } from "../componentes/Boton";
import { ListaCertificaciones, ListaCursos, SelloCertificaciones } from "../componentes/Certificaciones";
import { CitaEnServicio } from "../componentes/CitaEnServicio";
import { ContratacionServicio } from "../componentes/ContratacionServicio";
import { FormularioValoracion } from "../componentes/FormularioValoracion";
import { GaleriaServicio } from "../componentes/GaleriaServicio";
import { ReportarServicio } from "../componentes/ReportarServicio";
import { Contenedor } from "../componentes/landing/Contenedor";
import { Footer } from "../componentes/landing/Footer";
import { ResumenEnLinea, ValoracionesPublicas } from "../componentes/Valoraciones";
import { nombreCategoria, textoPrecio } from "../servicios/formato";

/**
 * Contacto por WhatsApp, solo con sesión.
 *
 * El mensaje sale de mensajeContactoWhatsApp (@localcl/shared), el único
 * lugar donde se compone: el enlace y la vista previa usan el mismo texto,
 * así lo que el cliente lee bajo el botón es exactamente lo que se envía.
 * Lleva solo su nombre de pila; la función recibe el nombre y nada más, así
 * que el correo y el RUT no pueden terminar en el mensaje.
 *
 * El orden importa:
 * 1. Se abre la pestaña nueva en el mismo clic. Si se abriera después de
 *    esperar a la API, el navegador la bloquearía como ventana emergente.
 * 2. Se le quita `opener`: la página de destino no puede tocar la de LocalCL.
 * 3. Recién cuando la API registró el contacto y entregó el teléfono, la
 *    pestaña va a wa.me. Si la API rechaza, se cierra sin ir a ningún lado.
 *
 * `alContactar` avisa que el contacto quedó registrado (habilita «Contraté
 * este servicio» sin recargar).
 */
function BotonWhatsApp({
  servicio,
  cliente,
  nombreCliente,
  alContactar,
}: {
  servicio: ServicioPublico;
  cliente: ClienteApi;
  nombreCliente: string | null;
  alContactar(): void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idVistaPrevia = useId();
  const mensaje = mensajeContactoWhatsApp({ nombrePrestador: servicio.prestador.nombre, tituloServicio: servicio.titulo, nombreCliente });

  async function contactar() {
    setError(null);
    setEnviando(true);
    const ventana = window.open("", "_blank");
    if (ventana) ventana.opener = null;

    try {
      const telefono = await cliente.obtenerContacto(servicio.prestador.id, servicio.id);
      // wa.me espera el número sin "+" ni espacios: 56912345678.
      const destino = `https://wa.me/${telefono.replace(/\D/g, "")}?text=${encodeURIComponent(mensaje)}`;

      if (ventana) {
        ventana.location.href = destino;
      } else {
        // El navegador bloqueó la pestaña: se va en la misma.
        window.location.assign(destino);
      }
      alContactar();
    } catch (causa) {
      ventana?.close();
      setError(causa instanceof ErrorApi ? causa.message : "No fue posible obtener el contacto. Intenta de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div>
      <Boton type="button" cargando={enviando} onClick={contactar} aria-describedby={idVistaPrevia}>
        {enviando ? "Abriendo WhatsApp…" : "Contactar por WhatsApp"}
      </Boton>
      {error && (
        <p role="alert" className="motion-safe:animate-aparecer-corto mt-3 text-sm font-medium text-error-700">
          {error}
        </p>
      )}
      <figure className="mt-3 rounded-chico border border-borde bg-niebla px-4 py-3">
        <figcaption className="text-xs font-bold text-texto-suave">Se enviará este mensaje a tu nombre</figcaption>
        <blockquote id={idVistaPrevia} className="mt-1 text-sm break-words text-noche">
          {mensaje}
        </blockquote>
      </figure>
      <p className="mt-2 text-xs text-texto-suave">
        Solo va tu nombre de pila. Al contactarlo queda registrado en tu cuenta: así después podrás dejarle una valoración.
      </p>
    </div>
  );
}

export default function PaginaServicio({ cliente = clienteApi }: { cliente?: ClienteApi }) {
  const { id = "" } = useParams();
  const { usuario } = useAuth();
  const [servicio, setServicio] = useState<ServicioPublico | null>(null);
  // Sube cada vez que el cliente valora, edita o retira: la lista se recarga.
  const [versionValoraciones, setVersionValoraciones] = useState(0);
  // Sube cuando el cliente acaba de contactar: «Contraté este servicio» se vuelve a consultar.
  const [versionContacto, setVersionContacto] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    setServicio(null);
    setError(null);

    cliente
      .obtenerServicioPublico(id)
      .then((encontrado) => {
        if (!cancelado) setServicio(encontrado);
      })
      .catch((causa: unknown) => {
        if (cancelado) return;
        setError(
          causa instanceof ErrorApi && causa.estado === 404
            ? "Este servicio no existe o no está publicado."
            : "No fue posible cargar el servicio.",
        );
      });

    return () => {
      cancelado = true;
    };
  }, [cliente, id]);

  return (
    <div className="flex flex-1 flex-col bg-niebla font-texto text-noche">
      <main className="grow">
        <Contenedor className="py-10 md:py-16">
          <div className="mx-auto max-w-3xl">
            {error && (
              <div className="rounded-grande border border-borde bg-blanco p-8 text-center">
                <p className="text-lg text-noche">{error}</p>
                <Link to="/" className="mt-4 inline-block font-bold text-primario hover:text-noche">
                  Volver al inicio
                </Link>
              </div>
            )}

            {!error && !servicio && <p className="text-texto-suave">Cargando el servicio…</p>}

            {servicio && (
              <article className="motion-safe:animate-aparecer rounded-grande border border-borde bg-blanco p-6 shadow-tarjeta sm:p-8">
                <p className="text-sm font-bold tracking-[1.2px] text-primario uppercase">{nombreCategoria(servicio)}</p>
                <h1 className="mt-2 font-titulos text-[28px] leading-[1.15] font-bold tracking-[-0.5px] md:text-[36px]">
                  {servicio.titulo}
                </h1>
                <p className="mt-3 flex items-center gap-2.5 text-texto-suave">
                  <Avatar nombre={servicio.prestador.nombre} foto={servicio.prestador.foto} />
                  <span className="min-w-0">
                    Ofrecido por{" "}
                    <Link
                      to={`/prestadores/${servicio.prestador.id}`}
                      className="font-semibold break-words text-noche underline decoration-cielo decoration-2 underline-offset-2 hover:text-primario"
                    >
                      {servicio.prestador.nombre}
                    </Link>
                  </span>
                </p>
                {/* Las de ESTE servicio; lleva a la lista de esta misma página. */}
                <a href="#valoraciones" className="mt-1.5 inline-flex rounded-chico hover:underline focus-visible:outline-2 focus-visible:outline-primario">
                  <ResumenEnLinea resumen={servicio.valoraciones} />
                </a>
                {servicio.prestador.conCertificaciones && (
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <SelloCertificaciones />
                    {/* Un ancla común: baja a la sección de esta misma página. */}
                    <a
                      href="#certificaciones"
                      className="text-sm font-semibold text-primario underline decoration-cielo decoration-2 underline-offset-2 hover:text-noche"
                    >
                      Ver certificaciones
                    </a>
                  </div>
                )}
                <p className="mt-4 inline-block rounded-chico bg-hielo px-4 py-2 font-titulos text-lg font-bold text-noche">
                  {textoPrecio(servicio)}
                </p>

                {/* Opcional: sin fotos, la página queda igual que antes. */}
                <GaleriaServicio imagenes={servicio.imagenes} titulo={servicio.titulo} categoria={nombreCategoria(servicio)} />

                <p className="mt-6 leading-relaxed whitespace-pre-line text-noche">{servicio.descripcion}</p>

                <section className="mt-8">
                  <h2 className="font-titulos text-lg font-bold">Comunas donde atiende</h2>
                  <ul aria-label="Comunas donde atiende" className="mt-3 flex flex-wrap gap-2">
                    {servicio.prestador.comunas.map((comuna) => (
                      <li key={comuna.id} className="rounded-full border border-borde-fuerte bg-blanco px-3 py-1 text-sm" title={comuna.region}>
                        {comuna.nombre}
                      </li>
                    ))}
                  </ul>
                </section>

                <section id="certificaciones" aria-labelledby="titulo-certificaciones" className="mt-8 scroll-mt-6">
                  <h2 id="titulo-certificaciones" className="font-titulos text-lg font-bold">
                    Certificaciones
                  </h2>
                  {servicio.prestador.certificaciones.length === 0 ? (
                    <p className="mt-2 text-sm text-texto-suave">Este prestador todavía no tiene certificaciones aprobadas.</p>
                  ) : (
                    <ListaCertificaciones certificaciones={servicio.prestador.certificaciones} />
                  )}
                  {servicio.prestador.cursos.length > 0 && (
                    <>
                      <h3 className="mt-6 font-titulos text-base font-bold">Cursos</h3>
                      <ListaCursos cursos={servicio.prestador.cursos} />
                    </>
                  )}
                  <Link
                    to={`/prestadores/${servicio.prestador.id}`}
                    className="mt-4 inline-block text-sm font-semibold text-primario underline decoration-cielo decoration-2 underline-offset-2 hover:text-noche"
                  >
                    Ver el perfil de {servicio.prestador.nombre}
                  </Link>
                </section>

                <ValoracionesPublicas fuente="servicio" id={servicio.id} cliente={cliente} version={versionValoraciones} />
                <FormularioValoracion
                  nombrePrestador={servicio.prestador.nombre}
                  servicioId={servicio.id}
                  cliente={cliente}
                  alCambiar={() => setVersionValoraciones((version) => version + 1)}
                />

                <section aria-labelledby="titulo-contacto" className="mt-8 border-t border-borde pt-6">
                  <h2 id="titulo-contacto" className="font-titulos text-lg font-bold">
                    Contactar a {servicio.prestador.nombre}
                  </h2>
                  <div className="mt-3">
                    {usuario ? (
                      <BotonWhatsApp
                        servicio={servicio}
                        cliente={cliente}
                        nombreCliente={usuario.nombre}
                        alContactar={() => setVersionContacto((version) => version + 1)}
                      />
                    ) : (
                      <p className="rounded-chico bg-niebla px-4 py-3 text-sm text-noche">
                        Para ver cómo contactarlo,{" "}
                        <Link
                          to="/iniciar-sesion"
                          state={{ desde: `/servicios/${servicio.id}` }}
                          className="font-semibold text-noche underline decoration-cielo decoration-2 underline-offset-2 hover:text-primario"
                        >
                          inicia sesión
                        </Link>{" "}
                        o crea una cuenta. Pedimos sesión para proteger el teléfono de los prestadores.
                      </p>
                    )}
                  </div>
                  {usuario && (
                    <CitaEnServicio
                      servicio={{ id: servicio.id, titulo: servicio.titulo }}
                      nombrePrestador={servicio.prestador.nombre}
                      cliente={cliente}
                      version={versionContacto}
                    />
                  )}
                  {usuario && (
                    <ContratacionServicio
                      servicioId={servicio.id}
                      nombrePrestador={servicio.prestador.nombre}
                      cliente={cliente}
                      version={versionContacto}
                    />
                  )}
                </section>

                {/* Discreto a propósito: está para quien lo necesite, no para invitar a reportar. */}
                <div className="mt-6 flex justify-end">
                  <ReportarServicio servicioId={servicio.id} />
                </div>
              </article>
            )}
          </div>
        </Contenedor>
      </main>
      <Footer />
    </div>
  );
}
