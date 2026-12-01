import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearClienteApi } from "../api/cliente";
import { ProveedorAuth } from "../auth/ContextoAuth";
import { PagosAdmin } from "../componentes/PagosAdmin";
import PaginaMiPlan from "./mi/MiPlan";

const PRESTADOR = { id: "p1", correo: "pedro@ejemplo.cl", nombre: "Pedro Soto", rol: "PRESTADOR", correoVerificado: true };

const PLANES = [
  { codigo: "GRATUITO", nombre: "Gratuito", precioMensual: 0, limiteServicios: 2, conDestacados: false },
  { codigo: "PREMIUM", nombre: "Premium", precioMensual: 4990, limiteServicios: null, conDestacados: true },
];

const TERMINOS = { version: "2026-12", vigenteDesde: "2026-12-01T03:00:00.000Z", contenido: "# Términos de la suscripción\n\n### 3. Renovación automática\n\nSe renueva cada mes." };

function json(cuerpo: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => cuerpo } as Response;
}

function planGratuito(extra: object = {}) {
  return { plan: PLANES[0], suscripcion: null, serviciosQueOcupanCupo: 1, puedeAgregarOtro: true, planes: PLANES, pagoEnLinea: true, contratacionPendiente: false, ...extra };
}

function planPremium(suscripcion: object) {
  return {
    plan: PLANES[1],
    suscripcion: { termino: "2027-01-02T03:00:00.000Z", origen: "PASARELA", estado: "ACTIVA", pagadoHasta: "2027-01-01T03:00:00.000Z", seRenueva: true, ...suscripcion },
    serviciosQueOcupanCupo: 4,
    puedeAgregarOtro: true,
    planes: PLANES,
    pagoEnLinea: true,
    contratacionPendiente: false,
  };
}

interface Escenario {
  miPlan?: object;
  contratar?: Response;
  cancelar?: Response;
  terminos?: () => Response;
}

function simularApi({ miPlan = planGratuito(), contratar, cancelar, terminos = () => json(TERMINOS) }: Escenario = {}) {
  vi.mocked(fetch).mockImplementation(async (entrada, opciones) => {
    const url = String(entrada);
    const metodo = opciones?.method ?? "GET";
    if (url === "/api/auth/refrescar") return json({ accessToken: "t", usuario: PRESTADOR });
    if (url === "/api/cuenta/foto") return json({ foto: null, retirada: null });
    if (url === "/api/prestadores/yo/plan" && metodo === "GET") return json(miPlan);
    if (url === "/api/terminos/suscripcion") return terminos();
    if (url === "/api/prestadores/yo/plan/contratar") return contratar ?? json({ urlPago: "https://sandbox.flow.cl/app/customer/disclaimer.php?token=TOK" }, 201);
    if (url === "/api/prestadores/yo/plan/cancelar") return cancelar ?? json({ mensaje: "ok", hasta: "2027-01-01T03:00:00.000Z" });
    return json({ error: { codigo: "NO_ENCONTRADO" } }, 404);
  });
}

function llamadas(metodo: string, patron: RegExp) {
  return vi.mocked(fetch).mock.calls.filter(([url, opciones]) => (opciones?.method ?? "GET") === metodo && patron.test(String(url)));
}

function renderizar(ruta = "/mi/plan", irA = vi.fn()) {
  const api = crearClienteApi();
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <ProveedorAuth cliente={api}>
        <Routes>
          <Route path="/mi/plan" element={<PaginaMiPlan irA={irA} />} />
        </Routes>
      </ProveedorAuth>
    </MemoryRouter>,
  );
  return irA;
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Contratar Premium desde «Mi plan»", () => {
  it("exige marcar la aceptación de los términos: sin la casilla no se envía nada", async () => {
    simularApi();
    const irA = renderizar();

    fireEvent.click(await screen.findByRole("button", { name: "Contratar Premium" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/marca que leíste y aceptas los términos/);
    expect(llamadas("POST", /contratar/)).toHaveLength(0);
    expect(irA).not.toHaveBeenCalled();
  });

  it("con la casilla, envía la versión leída y lleva el navegador a Flow", async () => {
    simularApi();
    const irA = renderizar();

    const seccion = (await screen.findByRole("heading", { name: "Contratar Premium" })).closest("section");
    if (!seccion) throw new Error("falta la sección");
    // Los términos se pueden leer ahí mismo, con su versión.
    expect(await within(seccion).findByText(/Leer los términos de la suscripción \(versión 2026-12\)/)).toBeInTheDocument();
    expect(within(seccion).getByText(/LocalCL no recibe ni guarda los datos de tu tarjeta/)).toBeInTheDocument();
    fireEvent.click(within(seccion).getByRole("checkbox", { name: /Leí y acepto los términos de la suscripción/ }));
    fireEvent.click(within(seccion).getByRole("button", { name: "Contratar Premium" }));

    await waitFor(() => expect(irA).toHaveBeenCalledWith("https://sandbox.flow.cl/app/customer/disclaimer.php?token=TOK"));
    const [llamada] = llamadas("POST", /\/api\/prestadores\/yo\/plan\/contratar$/);
    expect(JSON.parse(String(llamada?.[1]?.body))).toEqual({ aceptaTerminos: true, versionTerminos: "2026-12" });
  });

  it("la página nunca pide datos de tarjeta", async () => {
    simularApi();
    renderizar();
    await screen.findByRole("button", { name: "Contratar Premium" });
    expect(screen.queryByLabelText(/tarjeta|n[úu]mero|cvv|vencimiento/i)).not.toBeInTheDocument();
    expect(document.querySelector("input[autocomplete^='cc-']")).toBeNull();
  });

  it("si los términos cambiaron, lo dice y vuelve a cargarlos (hay que aceptarlos de nuevo)", async () => {
    simularApi({
      contratar: json({ error: { codigo: "TERMINOS_SUSCRIPCION_DESACTUALIZADOS", mensaje: "Los términos de la suscripción cambiaron. Léelos de nuevo y vuelve a aceptarlos." } }, 409),
    });
    const irA = renderizar();

    fireEvent.click(await screen.findByRole("checkbox", { name: /Leí y acepto/ }));
    fireEvent.click(screen.getByRole("button", { name: "Contratar Premium" }));

    expect(await screen.findByText(/Los términos de la suscripción cambiaron/)).toBeInTheDocument();
    await waitFor(() => expect(llamadas("GET", /\/api\/terminos\/suscripcion$/)).toHaveLength(2));
    expect(screen.getByRole("checkbox", { name: /Leí y acepto/ })).not.toBeChecked();
    expect(irA).not.toHaveBeenCalled();
  });

  it("sin pasarela configurada, el botón sigue deshabilitado con «pronto»", async () => {
    simularApi({ miPlan: planGratuito({ pagoEnLinea: false }) });
    renderizar();
    expect(await screen.findByRole("button", { name: "Contratar Premium" })).toBeDisabled();
    expect(screen.getByText("El pago en línea estará disponible pronto.")).toBeInTheDocument();
  });

  it("con una contratación esperando a Flow (salió del formulario sin terminar), ofrece volver a intentarlo", async () => {
    simularApi({ miPlan: planGratuito({ contratacionPendiente: true }) });
    const irA = renderizar("/mi/plan?pago=procesando");
    expect(await screen.findByText(/Tienes una contratación esperando la confirmación de Flow/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/esperando que Flow confirme tu pago/);

    const seccion = (await screen.findByRole("heading", { name: "Volver a intentarlo" })).closest("section");
    if (!seccion) throw new Error("falta la sección");
    expect(within(seccion).getByText(/no se te cobrará dos veces/)).toBeInTheDocument();
    fireEvent.click(await within(seccion).findByRole("checkbox", { name: /Leí y acepto/ }));
    fireEvent.click(within(seccion).getByRole("button", { name: "Contratar Premium" }));

    await waitFor(() => expect(irA).toHaveBeenCalled());
    expect(llamadas("POST", /\/api\/prestadores\/yo\/plan\/contratar$/)).toHaveLength(1);
  });
});

describe("Al volver de Flow", () => {
  it("pago=confirmado: lo anuncia", async () => {
    simularApi({ miPlan: planPremium({}) });
    renderizar("/mi/plan?pago=confirmado");
    expect(await screen.findByText(/Flow confirmó tu pago y tu plan Premium ya está activo/)).toBeInTheDocument();
  });

  it("pago=cancelado: dice que no se cobró nada", async () => {
    simularApi();
    renderizar("/mi/plan?pago=cancelado");
    expect(await screen.findByText(/No se te cobró nada/)).toBeInTheDocument();
  });
});

describe("Premium pagado con Flow", () => {
  it("muestra la renovación y permite cancelar, manteniendo el plan hasta lo pagado", async () => {
    simularApi({ miPlan: planPremium({}) });
    renderizar();

    expect(await screen.findByText(/Se renueva automáticamente el 1 de enero de 2027/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar suscripción" }));
    const confirmacion = screen.getByRole("group", { name: "Confirmar la cancelación" });
    expect(confirmacion).toHaveTextContent(/Mantienes el plan hasta el 1 de enero de 2027/);
    fireEvent.click(within(confirmacion).getByRole("button", { name: "Sí, cancelar" }));

    expect(await screen.findByText(/Cancelaste la renovación. Mantienes el plan hasta el 1 de enero de 2027/)).toBeInTheDocument();
    expect(llamadas("POST", /\/api\/prestadores\/yo\/plan\/cancelar$/)).toHaveLength(1);
  });

  it("si ya no se renueva, dice hasta cuándo y no ofrece cancelar", async () => {
    simularApi({ miPlan: planPremium({ seRenueva: false, termino: "2027-01-01T03:00:00.000Z" }) });
    renderizar();
    expect(await screen.findByText(/Vigente hasta el 1 de enero de 2027. No se renovará./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancelar suscripción" })).not.toBeInTheDocument();
  });

  it("en gracia avisa que el cobro falló y que conserva el plan", async () => {
    simularApi({ miPlan: planPremium({ estado: "EN_GRACIA", termino: "2027-01-06T03:00:00.000Z" }) });
    renderizar();
    expect(await screen.findByRole("alert")).toHaveTextContent(/No pudimos cobrar la renovación. Mantienes el plan hasta el 6 de enero de 2027/);
  });
});

describe("Panel: pagos e incidentes", () => {
  it("lista los pagos con su estado y los incidentes", async () => {
    vi.mocked(fetch).mockImplementation(async (entrada) => {
      const url = String(entrada);
      if (url === "/api/auth/refrescar") return json({ accessToken: "t", usuario: { ...PRESTADOR, rol: "ADMINISTRADOR" } });
      if (url === "/api/admin/pagos") {
        return json({
          pagos: [
            {
              id: "pa1",
              idCobroExterno: "1034",
              ordenExterna: "777",
              monto: 4990,
              moneda: "CLP",
              estado: "APROBADO",
              periodoInicio: "2026-12-01T03:00:00.000Z",
              periodoTermino: "2027-01-01T03:00:00.000Z",
              registradoEn: "2026-12-01T13:00:00.000Z",
              prestador: { nombre: "Carolina Muñoz", correo: "carolina@ejemplo.cl" },
            },
          ],
          incidentes: [{ id: "i1", tipo: "MONTO_NO_COINCIDE", detalle: "El cobro 1035 es por 100 CLP y el plan Premium cuesta 4990 CLP.", registradoEn: "2026-12-01T14:00:00.000Z" }],
        });
      }
      return json({ error: { codigo: "NO_ENCONTRADO" } }, 404);
    });

    render(<PagosAdmin cliente={crearClienteApi()} />);

    const pagos = await screen.findByRole("list", { name: "Pagos recibidos" });
    expect(within(pagos).getByText(/Carolina Muñoz/)).toBeInTheDocument();
    expect(within(pagos).getByText("$4.990")).toBeInTheDocument();
    expect(within(pagos).getByText("Aprobado")).toBeInTheDocument();
    expect(within(pagos).getByText(/Orden Flow 777/)).toBeInTheDocument();
    const incidentes = screen.getByRole("list", { name: "Incidentes de pago" });
    expect(within(incidentes).getByText("Monto distinto del precio del plan")).toBeInTheDocument();
  });
});
