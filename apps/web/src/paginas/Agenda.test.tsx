import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearClienteApi, type ClienteApi } from "../api/cliente";
import { ProveedorAuth } from "../auth/ContextoAuth";
import PaginaAgenda from "./Agenda";
import PaginaServicio from "./Servicio";

const CLIENTE = { id: "c1", correo: "camila@ejemplo.cl", nombre: "Camila Torres", rol: "CLIENTE", correoVerificado: true };
const PRESTADOR = { id: "p1", correo: "pedro@ejemplo.cl", nombre: "Pedro Soto", rol: "PRESTADOR", correoVerificado: true };

function json(cuerpo: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => cuerpo } as Response;
}

function cita(extra: object = {}) {
  return {
    id: "k1",
    inicio: "2099-06-15T14:30:00.000Z",
    duracionMinutos: 60,
    estado: "CONFIRMADA",
    nota: null,
    miParte: "CLIENTE",
    propuestaPorMi: true,
    puedoResponder: false,
    puedoCancelar: true,
    otraParte: { nombre: "Pedro Soto" },
    servicio: { id: "s1", titulo: "Mantención de calefont" },
    motivoRechazo: null,
    cancelacion: null,
    ...extra,
  };
}

interface Escenario {
  usuario?: object;
  citas?: object[];
  choques?: object[];
  contactos?: object[];
}

function simularApi({ usuario = CLIENTE, citas = [], choques = [], contactos = [] }: Escenario = {}) {
  vi.mocked(fetch).mockImplementation(async (entrada, opciones) => {
    const url = String(entrada);
    const metodo = opciones?.method ?? "GET";
    const cuerpo = opciones?.body ? (JSON.parse(String(opciones.body)) as Record<string, unknown>) : {};
    if (url === "/api/auth/refrescar") return json({ accessToken: "t", usuario });
    if (url === "/api/cuenta/foto") return json({ foto: null, retirada: null });
    if (url === "/api/citas" && metodo === "GET") return json({ citas });
    if (url === "/api/citas" && metodo === "POST") {
      return json({ cita: cita({ id: "nueva", estado: "PROPUESTA", puedoCancelar: false, otraParte: { nombre: "Matías" }, miParte: "PRESTADOR" }) }, 201);
    }
    if (url === "/api/citas/contactos") return json({ contactos });
    if (url === "/api/servicios/mios") {
      return json({ servicios: [{ id: "s1", titulo: "Mantención de calefont", visiblePublicamente: true, estado: "PUBLICADO", categoria: { slug: "gasfiteria", nombre: "Gasfitería" }, imagenes: [], descripcion: "x", categoriaPersonalizada: null, precioDesde: null, precioHasta: null, unidadPrecio: null, moderacion: null }], requisitosPendientes: [] });
    }
    const detalle = /^\/api\/citas\/([^/]+)$/.exec(url);
    if (detalle) return json({ cita: cita({ id: detalle[1], estado: "PROPUESTA", puedoResponder: true, puedoCancelar: false, propuestaPorMi: false }), choques });
    const accion = /^\/api\/citas\/([^/]+)\/(confirmar|rechazar|cancelar)$/.exec(url);
    if (accion && metodo === "POST") {
      const [, id, cual] = accion;
      const estado = cual === "confirmar" ? "CONFIRMADA" : cual === "rechazar" ? "RECHAZADA" : "CANCELADA";
      return json({
        cita: cita({
          id,
          estado,
          puedoResponder: false,
          puedoCancelar: estado === "CONFIRMADA",
          propuestaPorMi: false,
          motivoRechazo: cual === "rechazar" ? (cuerpo.motivo ?? null) : null,
          cancelacion: cual === "cancelar" ? { porMi: true, en: "2099-01-01T00:00:00Z", motivo: cuerpo.motivo } : null,
        }),
        choques: [],
      });
    }
    return json({ error: { codigo: "NO_ENCONTRADO" } }, 404);
  });
}

function llamadas(metodo: string, patron: RegExp) {
  return vi.mocked(fetch).mock.calls.filter(([url, opciones]) => (opciones?.method ?? "GET") === metodo && patron.test(String(url)));
}

function renderizar(ruta = "/agenda", api: ClienteApi = crearClienteApi()) {
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <ProveedorAuth cliente={api}>
        <Routes>
          <Route path="/agenda" element={<PaginaAgenda cliente={api} />} />
          <Route path="/servicios/:id" element={<PaginaServicio cliente={api} />} />
        </Routes>
      </ProveedorAuth>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Mi agenda", () => {
  it("sin citas: explica que se registran después de coordinar por WhatsApp, sin prometer «le avisaremos»", async () => {
    simularApi();
    renderizar();

    expect(await screen.findByText("Aún no tienes citas.")).toBeInTheDocument();
    expect(screen.getByText(/las citas se registran después de coordinar por whatsapp/i)).toBeInTheDocument();
    expect(screen.getByText(/la otra persona la verá en su cuenta y recibirá un correo/i)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/le avisaremos/i);
  });

  it("agrupa: las que esperan mi respuesta arriba y destacadas, luego las próximas, luego las pasadas", async () => {
    simularApi({
      citas: [
        cita({ id: "pasada", estado: "REALIZADA", inicio: "2026-01-10T13:00:00Z", puedoCancelar: false }),
        cita({ id: "proxima", inicio: "2099-03-10T13:00:00Z" }),
        cita({ id: "responder", estado: "PROPUESTA", puedoResponder: true, puedoCancelar: false, propuestaPorMi: false, inicio: "2099-05-01T13:00:00Z" }),
        cita({ id: "vencida", estado: "VENCIDA", inicio: "2026-02-01T13:00:00Z", puedoCancelar: false }),
      ],
    });
    renderizar();

    const titulos = (await screen.findAllByRole("heading", { level: 2 })).map((titulo) => titulo.textContent);
    expect(titulos).toEqual(["Esperan tu respuesta (1)", "Próximas (1)", "Pasadas y cerradas (2)"]);
    const esperan = screen.getByRole("region", { name: /esperan tu respuesta/i });
    expect(within(esperan).getByRole("article")).toHaveClass("border-primario");
    expect(within(esperan).getByText("Espera tu respuesta")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: /pasadas/i })).getByText("No se confirmó a tiempo")).toBeInTheDocument();
  });

  it("las fechas se muestran en hora de Chile, con el desfase de cada época del año", async () => {
    simularApi({
      citas: [
        cita({ id: "verano", inicio: "2099-01-15T13:30:00.000Z" }), // UTC-3
        cita({ id: "invierno", inicio: "2099-06-15T14:30:00.000Z" }), // UTC-4
      ],
    });
    renderizar();

    expect(await screen.findByText(/15 de enero de 2099.*10:30/)).toBeInTheDocument();
    expect(screen.getByText(/15 de junio de 2099.*10:30/)).toBeInTheDocument();
    expect(screen.queryByText(/13:30|14:30/)).not.toBeInTheDocument();
  });

  it("al confirmar con un choque de horario, avisa ANTES con la cita en conflicto, y deja confirmar igual", async () => {
    simularApi({
      citas: [cita({ id: "k2", estado: "PROPUESTA", puedoResponder: true, puedoCancelar: false, propuestaPorMi: false })],
      choques: [cita({ id: "k9", servicio: { id: "s9", titulo: "Instalación de lavaplatos" }, otraParte: { nombre: "Matías" } })],
    });
    renderizar();

    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));

    const aviso = await screen.findByRole("group", { name: /choque de horario/i });
    expect(within(aviso).getByText(/instalación de lavaplatos con matías/i)).toBeInTheDocument();
    // Todavía no se confirmó nada.
    expect(llamadas("POST", /\/confirmar$/)).toHaveLength(0);

    fireEvent.click(within(aviso).getByRole("button", { name: "Confirmar igual" }));

    expect(await screen.findByText(/confirmaste la cita con pedro soto/i)).toBeInTheDocument();
    expect(llamadas("POST", /\/api\/citas\/k2\/confirmar$/)).toHaveLength(1);
  });

  it("sin choques, confirma de inmediato", async () => {
    simularApi({ citas: [cita({ id: "k2", estado: "PROPUESTA", puedoResponder: true, puedoCancelar: false, propuestaPorMi: false })] });
    renderizar();

    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));

    await waitFor(() => expect(llamadas("POST", /\/api\/citas\/k2\/confirmar$/)).toHaveLength(1));
    expect(screen.queryByRole("group", { name: /choque de horario/i })).not.toBeInTheDocument();
  });

  it("al rechazar, la cita se cierra e indica coordinar la nueva fecha por WhatsApp", async () => {
    simularApi({ citas: [cita({ id: "k2", estado: "PROPUESTA", puedoResponder: true, puedoCancelar: false, propuestaPorMi: false })] });
    renderizar();

    fireEvent.click(await screen.findByRole("button", { name: "Rechazar" }));
    fireEvent.change(screen.getByLabelText(/motivo \(opcional\)/i), { target: { value: "Ese día no puedo." } });
    fireEvent.click(screen.getByRole("button", { name: "Rechazar cita" }));

    expect(await screen.findByText(/coordínenla por whatsapp y vuelvan a registrarla aquí/i)).toBeInTheDocument();
    const [llamada] = llamadas("POST", /\/rechazar$/);
    expect(JSON.parse(String(llamada?.[1]?.body))).toEqual({ motivo: "Ese día no puedo." });
    // Ya no se puede responder: no hay contrapropuesta.
    expect(screen.queryByRole("button", { name: "Confirmar" })).not.toBeInTheDocument();
  });

  it("cancelar exige un motivo; con motivo, lo envía", async () => {
    simularApi({ citas: [cita()] });
    renderizar();

    fireEvent.click(await screen.findByRole("button", { name: "Cancelar cita" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar cita" }));

    expect(await screen.findByText(/explica el motivo en al menos 5 caracteres/i)).toBeInTheDocument();
    expect(llamadas("POST", /\/cancelar$/)).toHaveLength(0);

    fireEvent.change(screen.getByLabelText(/motivo de la cancelación/i), { target: { value: "Se me enfermó un hijo." } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar cita" }));

    expect(await screen.findByText(/cancelaste la cita/i)).toBeInTheDocument();
    expect(JSON.parse(String(llamadas("POST", /\/cancelar$/)[0]?.[1]?.body))).toEqual({ motivo: "Se me enfermó un hijo." });
  });

  it("vista de mes: marca los días con citas y, al elegir uno, muestra sus citas", async () => {
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    // El día 20 del mes actual, a las 15:00 de Chile (sin importar el desfase, cae ese día).
    const inicio = new Date(`${hoy.slice(0, 7)}-20T18:30:00Z`).toISOString();
    simularApi({ citas: [cita({ id: "k5", inicio })] });
    renderizar();

    fireEvent.click(await screen.findByRole("button", { name: "Mes" }));
    const dia = screen.getByRole("gridcell", { name: /^20 de .*: 1 cita$/ });
    fireEvent.click(dia);

    expect(await screen.findByRole("article")).toHaveTextContent("Mantención de calefont");
  });

  it("el prestador registra una cita con alguien que lo contactó", async () => {
    simularApi({ usuario: PRESTADOR, contactos: [{ clienteId: "c7", nombre: "Matías", servicio: { id: "s1", titulo: "Mantención de calefont" }, contactadoEn: "2026-11-30T12:00:00Z" }] });
    renderizar();

    fireEvent.click(await screen.findByRole("button", { name: /registrar una cita con un contacto/i }));
    const contactos = await screen.findByRole("region", { name: "Quienes te contactaron" });
    fireEvent.click(await within(contactos).findByRole("button", { name: "Registrar cita" }));
    const formulario = within(contactos).getByRole("form", { name: /registrar una cita con matías/i });
    expect(formulario).toHaveTextContent("Matías la verá en su cuenta y recibirá un correo para confirmarla.");
    fireEvent.change(within(formulario).getByLabelText("Fecha"), { target: { value: "2099-03-10" } });
    fireEvent.change(within(formulario).getByLabelText(/hora/i), { target: { value: "09:30" } });
    fireEvent.click(within(formulario).getByRole("button", { name: "Registrar cita" }));

    expect(await screen.findByText(/registraste la cita con matías/i)).toBeInTheDocument();
    expect(JSON.parse(String(llamadas("POST", /\/api\/citas$/)[0]?.[1]?.body))).toEqual({
      servicioId: "s1",
      clienteId: "c7",
      fecha: "2099-03-10",
      hora: "09:30",
      duracionMinutos: null,
      nota: null,
    });
  });

  it("el formulario no deja registrar una fecha pasada", async () => {
    simularApi({ usuario: PRESTADOR, contactos: [{ clienteId: "c7", nombre: "Matías", servicio: { id: "s1", titulo: "Mantención de calefont" }, contactadoEn: "2026-11-30T12:00:00Z" }] });
    renderizar();

    fireEvent.click(await screen.findByRole("button", { name: /registrar una cita con un contacto/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Registrar cita" }));
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2020-01-01" } });
    fireEvent.change(screen.getByLabelText(/hora/i), { target: { value: "10:00" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Registrar cita" }).at(-1)!);

    expect(await screen.findByText("La fecha y hora de la cita ya pasaron.")).toBeInTheDocument();
    expect(llamadas("POST", /\/api\/citas$/)).toHaveLength(0);
  });
});

describe("Página del servicio", () => {
  const SERVICIO = {
    id: "s1",
    titulo: "Mantención de calefont",
    descripcion: "Mantención y reparación de calefont a domicilio.",
    precioDesde: null,
    precioHasta: null,
    unidadPrecio: null,
    categoria: { slug: "gasfiteria", nombre: "Gasfitería" },
    prestador: { id: "perfil-1", nombre: "Pedro Soto", comunas: [], conCertificaciones: false, certificaciones: [], cursos: [] },
  };

  function simularServicio(estado: object) {
    simularApi();
    const base = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation(async (entrada, opciones) => {
      const url = String(entrada);
      if (url === "/api/servicios/s1") return json({ servicio: SERVICIO });
      if (url === "/api/citas/servicio/s1") return json(estado);
      return base?.(entrada, opciones) ?? json({}, 500);
    });
  }

  it("un cliente con contacto registra la cita acordada; el texto dice que la otra persona la verá y recibirá un correo", async () => {
    simularServicio({ puedeProponer: true, motivo: null, propuestaAbierta: null });
    renderizar("/servicios/s1");

    fireEvent.click(await screen.findByRole("button", { name: /registrar una cita acordada/i }));
    const formulario = screen.getByRole("form", { name: /registrar una cita con pedro soto/i });
    expect(formulario).toHaveTextContent("Registra la fecha y hora que ya acordaron por WhatsApp.");
    fireEvent.change(within(formulario).getByLabelText("Fecha"), { target: { value: "2099-03-10" } });
    fireEvent.change(within(formulario).getByLabelText(/hora/i), { target: { value: "10:00" } });
    fireEvent.click(within(formulario).getByRole("button", { name: "Registrar cita" }));

    expect(await screen.findByText(/listo: registraste la cita. pedro soto la verá en su cuenta y recibirá un correo para confirmarla/i)).toBeInTheDocument();
    const enviado = JSON.parse(String(llamadas("POST", /\/api\/citas$/)[0]?.[1]?.body)) as Record<string, unknown>;
    expect(enviado).toMatchObject({ servicioId: "s1", fecha: "2099-03-10", hora: "10:00" });
    // El cliente nunca dice quién es el cliente: lo pone el servidor.
    expect(enviado).not.toHaveProperty("clienteId");
  });

  it("con una cita esperando respuesta, la muestra y enlaza a la agenda en vez de ofrecer otra", async () => {
    simularServicio({ puedeProponer: false, motivo: "PROPUESTA_ABIERTA", propuestaAbierta: cita({ id: "k3", estado: "PROPUESTA", puedoCancelar: false }) });
    renderizar("/servicios/s1");

    expect(await screen.findByRole("link", { name: "Verla en tu agenda" })).toHaveAttribute("href", "/agenda?cita=k3");
    expect(screen.queryByRole("button", { name: /registrar una cita acordada/i })).not.toBeInTheDocument();
  });

  it("si la cita abierta la registró el prestador, le dice al cliente que le toca responderla", async () => {
    simularServicio({
      puedeProponer: false,
      motivo: "PROPUESTA_ABIERTA",
      propuestaAbierta: cita({ id: "k4", estado: "PROPUESTA", propuestaPorMi: false, puedoResponder: true, puedoCancelar: false }),
    });
    renderizar("/servicios/s1");

    expect(await screen.findByText(/pedro soto registró una cita contigo .*: confírmala o recházala en tu agenda/i)).toBeInTheDocument();
    expect(screen.queryByText(/esperando que pedro soto la confirme/i)).not.toBeInTheDocument();
  });

  it("sin contacto, no aparece", async () => {
    simularServicio({ puedeProponer: false, motivo: "SIN_CONTACTO", propuestaAbierta: null });
    renderizar("/servicios/s1");

    await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(llamadas("GET", /\/api\/citas\/servicio\/s1$/)).toHaveLength(1));
    expect(screen.queryByText(/ya acordaron una fecha/i)).not.toBeInTheDocument();
  });
});
