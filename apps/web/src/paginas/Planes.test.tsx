import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearClienteApi } from "../api/cliente";
import { ProveedorAuth } from "../auth/ContextoAuth";
import { SuscripcionesAdmin } from "../componentes/SuscripcionesAdmin";
import PaginaBuscar from "./Buscar";
import PaginaInicio from "./Inicio";
import PaginaMiPlan from "./mi/MiPlan";

const PRESTADOR = { id: "p1", correo: "pedro@ejemplo.cl", nombre: "Pedro Soto", rol: "PRESTADOR", correoVerificado: true };

function json(cuerpo: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => cuerpo } as Response;
}

function resultado(id: string, titulo: string, prestador: string) {
  return {
    id,
    titulo,
    categoria: { slug: "gasfiteria", nombre: "Gasfitería" },
    categoriaPersonalizada: null,
    precioDesde: 20000,
    precioHasta: null,
    unidadPrecio: "POR_SERVICIO",
    aConvenir: false,
    imagen: null,
    prestador: { nombre: prestador, comunas: [{ id: 13101, nombre: "Santiago" }], comunasRestantes: 0, conCertificaciones: false },
    valoraciones: { cantidad: 0, promedio: null },
    coincidencia: null,
  };
}

const PLANES = [
  { codigo: "GRATUITO", nombre: "Gratuito", precioMensual: 0, limiteServicios: 2, conDestacados: false },
  { codigo: "PREMIUM", nombre: "Premium", precioMensual: 4990, limiteServicios: null, conDestacados: true },
];

interface Escenario {
  destacados?: object[];
  resultados?: object[];
  miPlan?: object;
  suscripciones?: object[];
}

function simularApi({ destacados = [], resultados = [], miPlan, suscripciones = [] }: Escenario = {}) {
  vi.mocked(fetch).mockImplementation(async (entrada) => {
    const url = String(entrada);
    if (url === "/api/auth/refrescar") return json({ accessToken: "t", usuario: PRESTADOR });
    if (url === "/api/cuenta/foto") return json({ foto: null, retirada: null });
    if (url === "/api/comunas") return json({ comunas: [] });
    if (url === "/api/categorias") return json({ categorias: [] });
    if (url.startsWith("/api/servicios/destacados")) return json({ destacados });
    if (url.startsWith("/api/servicios")) return json({ resultados, pagina: 1, porPagina: 12, total: resultados.length, incluyeRelacionados: false, sugerencias: [] });
    if (url === "/api/prestadores/yo/plan") return json(miPlan);
    if (url === "/api/admin/suscripciones") return json({ suscripciones });
    if (url.startsWith("/api/admin/suscripciones")) return json({ mensaje: "ok" }, 201);
    return json({ error: { codigo: "NO_ENCONTRADO" } }, 404);
  });
}

function llamadas(metodo: string, patron: RegExp) {
  return vi.mocked(fetch).mock.calls.filter(([url, opciones]) => (opciones?.method ?? "GET") === metodo && patron.test(String(url)));
}

function renderizar(ruta: string) {
  const api = crearClienteApi();
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <ProveedorAuth cliente={api}>
        <Routes>
          <Route path="/" element={<PaginaInicio cliente={api} />} />
          <Route path="/buscar" element={<PaginaBuscar />} />
          <Route path="/mi/plan" element={<PaginaMiPlan />} />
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

describe("Franja de destacados en la búsqueda", () => {
  it("va arriba, separada de los resultados y ROTULADA «Destacados», con los filtros de la búsqueda", async () => {
    simularApi({
      destacados: [resultado("d1", "Gasfitería premium", "Carolina Muñoz")],
      resultados: [resultado("r1", "Gasfitería a domicilio", "Pedro Soto"), resultado("r2", "Destapes", "Jorge Díaz")],
    });
    renderizar("/buscar?q=gasfiter&comuna=13101&categoria=gasfiteria");

    const franja = await screen.findByRole("region", { name: "Destacados" });
    // El rótulo es un título visible, del mismo tamaño que «Resultados».
    const rotulo = within(franja).getByRole("heading", { level: 2, name: "Destacados" });
    expect(rotulo).toHaveClass("text-xl");
    expect(screen.getByRole("heading", { level: 2, name: "Resultados" })).toHaveClass("text-xl");
    expect(within(franja).getByText(/publicidad: prestadores con plan premium/i)).toBeInTheDocument();
    expect(within(franja).getByText("Gasfitería premium")).toBeInTheDocument();
    // Los resultados siguen siendo los suyos, en su orden, y la franja va antes que ellos.
    const resultados = screen.getByRole("region", { name: "Resultados" });
    expect(within(resultados).queryByText("Gasfitería premium")).not.toBeInTheDocument();
    expect(franja.compareDocumentPosition(resultados) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Pide la franja con los mismos filtros, para el lugar «busqueda».
    const [llamada] = llamadas("GET", /\/api\/servicios\/destacados\?/);
    const parametros = new URL(String(llamada?.[0]), "http://x").searchParams;
    expect(Object.fromEntries(parametros)).toEqual({ q: "gasfiter", categoria: "gasfiteria", comuna: "13101", lugar: "busqueda" });
  });

  it("sin destacados, la franja no se dibuja", async () => {
    simularApi({ resultados: [resultado("r1", "Gasfitería a domicilio", "Pedro Soto")] });
    renderizar("/buscar");

    await screen.findByText("Gasfitería a domicilio");
    await waitFor(() => expect(llamadas("GET", /\/api\/servicios\/destacados/)).toHaveLength(1));
    expect(screen.queryByRole("region", { name: "Destacados" })).not.toBeInTheDocument();
    expect(screen.queryByText(/publicidad/i)).not.toBeInTheDocument();
  });
});

describe("Destacados en la portada", () => {
  it("una sección rotulada con hasta 6, pedida para la portada", async () => {
    simularApi({ destacados: [resultado("d1", "Electricidad premium", "Carolina Muñoz"), resultado("d2", "Cerrajería premium", "Jorge Díaz")] });
    renderizar("/");

    const franja = await screen.findByRole("region", { name: "Destacados" });
    expect(within(franja).getAllByRole("listitem")).toHaveLength(2);
    expect(llamadas("GET", /\/api\/servicios\/destacados\?lugar=portada$/)).toHaveLength(1);
  });

  it("sin premium que mostrar, no hay sección", async () => {
    simularApi();
    renderizar("/");

    await waitFor(() => expect(llamadas("GET", /\/api\/servicios\/destacados/)).toHaveLength(1));
    expect(screen.queryByRole("region", { name: "Destacados" })).not.toBeInTheDocument();
  });
});

describe("Mi plan", () => {
  it("gratuito sobre el límite: cuántos tiene y cuántos permite, que siguen visibles, y la comparación", async () => {
    simularApi({ miPlan: { plan: PLANES[0], suscripcion: null, serviciosQueOcupanCupo: 5, puedeAgregarOtro: false, planes: PLANES } });
    renderizar("/mi/plan");

    expect(await screen.findByText(/tienes 5; tu plan permite 2/i)).toBeInTheDocument();
    expect(screen.getByText(/todos siguen visibles/i)).toBeInTheDocument();
    const premium = screen.getByRole("article", { name: "Plan Premium" });
    expect(premium).toHaveTextContent("$4.990 al mes");
    expect(premium).toHaveTextContent("Servicios: Ilimitados");
    expect(premium).toHaveTextContent("Franja de destacados: Sí");
    expect(screen.getByRole("article", { name: "Plan Gratuito" })).toHaveTextContent("Tu plan");
    // El pago llega en otro PR: el botón está, deshabilitado, y lo dice.
    expect(screen.getByRole("button", { name: "Contratar Premium" })).toBeDisabled();
    expect(screen.getByText("El pago en línea estará disponible pronto.")).toBeInTheDocument();
  });

  it("premium: dice hasta cuándo, y que no tiene límite", async () => {
    simularApi({
      miPlan: { plan: PLANES[1], suscripcion: { termino: "2027-03-15T12:00:00.000Z", origen: "MANUAL" }, serviciosQueOcupanCupo: 4, puedeAgregarOtro: true, planes: PLANES },
    });
    renderizar("/mi/plan");

    expect(await screen.findByText(/vigente hasta el 15 de marzo de 2027/i)).toBeInTheDocument();
    expect(screen.getByText(/tienes 4; tu plan no tiene límite/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Contratar Premium" })).not.toBeInTheDocument();
  });
});

describe("Suscripciones en el panel", () => {
  it("activa el premium con correo, meses y motivo", async () => {
    simularApi();
    render(<SuscripcionesAdmin cliente={crearClienteApi()} />);

    const formulario = screen.getByRole("form", { name: "Activar el plan Premium" });
    fireEvent.change(within(formulario).getByLabelText("Correo del prestador"), { target: { value: "pedro@ejemplo.cl" } });
    fireEvent.change(within(formulario).getByLabelText("Duración (meses)"), { target: { value: "3" } });
    fireEvent.change(within(formulario).getByLabelText("Motivo"), { target: { value: "Convenio de lanzamiento." } });
    fireEvent.click(within(formulario).getByRole("button", { name: "Activar Premium" }));

    expect(await screen.findByText(/activaste el plan premium a pedro@ejemplo.cl por 3 meses/i)).toBeInTheDocument();
    expect(JSON.parse(String(llamadas("POST", /\/api\/admin\/suscripciones$/)[0]?.[1]?.body))).toEqual({
      correo: "pedro@ejemplo.cl",
      meses: 3,
      motivo: "Convenio de lanzamiento.",
    });
  });

  it("lista las vigentes con su término, destaca las que vencen en 7 días, y cancelar exige motivo", async () => {
    simularApi({
      suscripciones: [
        { id: "s1", plan: "Premium", origen: "MANUAL", inicio: "2026-11-01T12:00:00Z", termino: "2026-12-05T12:00:00Z", venceProntamente: true, prestador: { id: "p1", nombre: "Carolina Muñoz", correo: "carolina@ejemplo.cl" } },
        { id: "s2", plan: "Premium", origen: "MANUAL", inicio: "2026-11-01T12:00:00Z", termino: "2027-05-01T12:00:00Z", venceProntamente: false, prestador: { id: "p2", nombre: "Valentina Rojas", correo: "valentina@ejemplo.cl" } },
      ],
    });
    render(<SuscripcionesAdmin cliente={crearClienteApi()} />);

    const lista = await screen.findByRole("list", { name: "Suscripciones vigentes" });
    const [pronto, lejos] = within(lista).getAllByRole("listitem");
    expect(pronto).toHaveTextContent(/vence el 5 de diciembre de 2026/);
    expect(pronto).toHaveTextContent("Vence en los próximos 7 días");
    expect(lejos).not.toHaveTextContent("Vence en los próximos 7 días");

    fireEvent.click(within(pronto!).getByRole("button", { name: /cancelar la suscripción de carolina/i }));
    fireEvent.click(within(pronto!).getByRole("button", { name: "Cancelar suscripción" }));
    expect(await within(pronto!).findByText(/al menos 5 caracteres/i)).toBeInTheDocument();
    expect(llamadas("POST", /\/cancelar$/)).toHaveLength(0);

    fireEvent.change(within(pronto!).getByLabelText(/motivo de la cancelación/i), { target: { value: "Lo pidió la prestadora." } });
    fireEvent.click(within(pronto!).getByRole("button", { name: "Cancelar suscripción" }));
    await waitFor(() => expect(llamadas("POST", /\/api\/admin\/suscripciones\/s1\/cancelar$/)).toHaveLength(1));
  });
});
