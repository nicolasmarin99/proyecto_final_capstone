import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { obtenerProveedorPagos, ProveedorSimulado } from "../src/modules/pagos/index.js";
import { firmaDe, firmaValida, urlConfirmacion } from "../src/modules/pagos/pagos.firma.js";
import { fechaFlow, firmarParametros, ProveedorFlow } from "../src/modules/pagos/pagos.flow.js";
import { ErrorProveedorPagos } from "../src/modules/pagos/pagos.tipos.js";

/*
  El adaptador de Flow se prueba SIN RED: cada prueba le inyecta un fetch
  falso que registra lo que se le pidió. Las credenciales son ficticias.
*/

const OPCIONES = { entorno: "sandbox" as const, apiKey: "CLAVE-FICTICIA", secretKey: "secreto-ficticio", planId: "PremiumMensual" };
const sinEspera = async () => {};

function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });
}

/** Un fetch falso que responde en orden y registra cada llamada. */
function fetchFalso(...respuestas: (Response | Error)[]) {
  const llamadas: { url: string; init: RequestInit | undefined }[] = [];
  const falso: typeof fetch = async (entrada, init) => {
    llamadas.push({ url: String(entrada), init });
    const siguiente = respuestas.shift();
    if (!siguiente) throw new Error("El fetch falso no tiene más respuestas.");
    if (siguiente instanceof Error) throw siguiente;
    return siguiente;
  };
  return { falso, llamadas };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("La firma de las peticiones a Flow", () => {
  it("es el HMAC-SHA256 en hex de los parámetros ordenados y concatenados, como el ejemplo de la documentación", () => {
    // Ejemplo oficial: apiKey, currency=CLP, amount=5000 → "amount5000apiKeyXXXX-XXXX-XXXXcurrencyCLP".
    const firma = firmarParametros({ apiKey: "XXXX-XXXX-XXXX", currency: "CLP", amount: "5000" }, "mi-secreto");
    const esperada = createHmac("sha256", "mi-secreto").update("amount5000apiKeyXXXX-XXXX-XXXXcurrencyCLP").digest("hex");
    expect(firma).toBe(esperada);
    expect(firma).toMatch(/^[0-9a-f]{64}$/);
  });

  it("ordena por código de carácter, no por idioma", () => {
    const firma = firmarParametros({ b: "2", B: "1", a: "3" }, "k");
    expect(firma).toBe(createHmac("sha256", "k").update("B1a3b2").digest("hex"));
  });

  it("un GET lleva apiKey y s en la query, y s firma todos los demás parámetros", async () => {
    const { falso, llamadas } = fetchFalso(json({ subscriptionId: "sus_1", customerId: "cus_1", status: 1, invoices: [] }));
    const flow = new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera });

    await flow.consultarSuscripcion("sus_1");

    const url = new URL(llamadas[0]?.url ?? "");
    expect(url.origin + url.pathname).toBe("https://sandbox.flow.cl/api/subscription/get");
    const { s, ...resto } = Object.fromEntries(url.searchParams);
    expect(resto).toEqual({ subscriptionId: "sus_1", apiKey: "CLAVE-FICTICIA" });
    expect(s).toBe(firmarParametros(resto, "secreto-ficticio"));
  });

  it("un POST va como formulario, con la firma en el cuerpo", async () => {
    const { falso, llamadas } = fetchFalso(json({ subscriptionId: "sus_1", status: 4 }));
    const flow = new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera });

    await flow.cancelarSuscripcion("sus_1", "al_final_del_periodo");

    const llamada = llamadas[0];
    expect(llamada?.url).toBe("https://sandbox.flow.cl/api/subscription/cancel");
    expect(llamada?.init?.method).toBe("POST");
    expect(new Headers(llamada?.init?.headers).get("Content-Type")).toBe("application/x-www-form-urlencoded");
    const cuerpo = Object.fromEntries(new URLSearchParams(String(llamada?.init?.body)));
    const { s, ...resto } = cuerpo;
    expect(resto).toEqual({ subscriptionId: "sus_1", at_period_end: "1", apiKey: "CLAVE-FICTICIA" });
    expect(s).toBe(firmarParametros(resto, "secreto-ficticio"));
  });

  it("cada llamada lleva un tiempo límite", async () => {
    const { falso, llamadas } = fetchFalso(json({ subscriptionId: "sus_1", customerId: "cus_1", status: 1, invoices: [] }));
    await new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera }).consultarSuscripcion("sus_1");
    expect(llamadas[0]?.init?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("Reintentos: solo ante errores transitorios", () => {
  it("reintenta un 503 y un tiempo agotado, y se queda con la respuesta buena", async () => {
    const agotado = new DOMException("Se agotó el tiempo", "TimeoutError");
    const { falso, llamadas } = fetchFalso(json({ code: 503, message: "x" }, 503), agotado, json({ subscriptionId: "sus_1", customerId: "cus_1", status: 1, invoices: [] }));
    const suscripcion = await new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera }).consultarSuscripcion("sus_1");
    expect(llamadas).toHaveLength(3);
    expect(suscripcion.estado).toBe("ACTIVA");
  });

  it("no reintenta un 400 ni un 401: es la respuesta de Flow", async () => {
    const { falso, llamadas } = fetchFalso(json({ code: 401, message: "subscription not found" }, 401));
    await expect(new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera }).consultarSuscripcion("sus_x")).rejects.toMatchObject({
      name: "ErrorProveedorPagos",
      transitorio: false,
    });
    expect(llamadas).toHaveLength(1);
  });

  it("se rinde tras 3 intentos transitorios", async () => {
    const { falso, llamadas } = fetchFalso(json({}, 502), json({}, 502), json({}, 502));
    await expect(new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera }).consultarSuscripcion("sus_1")).rejects.toBeInstanceOf(ErrorProveedorPagos);
    expect(llamadas).toHaveLength(3);
  });

  it("NO reintenta crear un cliente (no es idempotente): un tiempo agotado se informa y lo recoge la reconciliación", async () => {
    const { falso, llamadas } = fetchFalso(new DOMException("Se agotó el tiempo", "TimeoutError"));
    const flow = new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera });
    await expect(flow.crearCliente({ usuarioId: "u", nombre: "N", correo: "n@ejemplo.cl" })).rejects.toMatchObject({ transitorio: true });
    expect(llamadas).toHaveLength(1);
  });

  it("el mensaje de error nunca lleva la URL (que tiene la apiKey y la firma)", async () => {
    const { falso } = fetchFalso(new TypeError("fetch failed"));
    const error = await new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera })
      .cancelarSuscripcion("sus_1", "ahora")
      .catch((causa: unknown) => causa);
    expect(String(error instanceof Error ? error.message : error)).not.toMatch(/CLAVE-FICTICIA|apiKey|s=/);
  });
});

describe("Lectura de las respuestas de Flow", () => {
  it("traduce los estados documentados de la suscripción y de sus importes", async () => {
    const { falso } = fetchFalso(
      json({
        subscriptionId: "sus_1",
        customerId: "cus_1",
        external_subscription_id: "local-1",
        status: 4,
        invoices: [
          { id: 10, amount: 4990, currency: "CLP", status: 1, error: 0, period_start: "2026-12-01 00:00:00", period_end: "2027-01-01 00:00:00", payment: { flowOrder: 777, paymentData: { date: "2026-12-01 10:00:00" } } },
          { id: 11, amount: 4990, currency: "CLP", status: 0, error: 1, period_start: "2027-01-01 00:00:00", period_end: "2027-02-01 00:00:00" },
          { id: 12, amount: 4990, currency: "CLP", status: 2, error: 0 },
        ],
      }),
    );
    const suscripcion = await new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera }).consultarSuscripcion("sus_1");
    expect(suscripcion.estado).toBe("CANCELADA");
    expect(suscripcion.referencia).toBe("local-1");
    expect(suscripcion.cobros.map((cobro) => [cobro.idCobroExterno, cobro.estado, cobro.conError, cobro.ordenExterna])).toEqual([
      ["10", "PAGADO", false, "777"],
      ["11", "IMPAGO", true, null],
      ["12", "ANULADO", false, null],
    ]);
    // Las fechas de Flow vienen en hora de Chile: 00:00 del 1 de diciembre (verano, UTC-3).
    expect(suscripcion.cobros[0]?.periodoInicio?.toISOString()).toBe("2026-12-01T03:00:00.000Z");
  });

  it("lee la hora de Chile también en invierno y en la hora que no existe", () => {
    expect(fechaFlow("2027-06-01 00:00:00")?.toISOString()).toBe("2027-06-01T04:00:00.000Z");
    expect(fechaFlow("2027-09-05 00:30:00")?.toISOString()).toBe("2027-09-05T03:30:00.000Z");
    expect(fechaFlow("no es fecha")).toBeNull();
  });

  it("payment/getStatus: 2 es pagado; un token que Flow no reconoce (401) es null", async () => {
    const { falso } = fetchFalso(
      json({ flowOrder: 99, amount: 4990, currency: "CLP", status: 2, payer: "p@ejemplo.cl" }),
      json({ code: 401, message: "Invalid token" }, 401),
    );
    const flow = new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera });
    expect(await flow.consultarPago("bueno")).toEqual({ ordenExterna: "99", monto: 4990, moneda: "CLP", estado: "PAGADO", correoPagador: "p@ejemplo.cl" });
    expect(await flow.consultarPago("inventado")).toBeNull();
  });

  it("solo redirige a una página https de flow.cl, con el token", async () => {
    const bueno = fetchFalso(json({ url: "https://sandbox.flow.cl/app/customer/disclaimer.php", token: "TOK" }));
    const registro = await new ProveedorFlow({ ...OPCIONES, fetch: bueno.falso, esperar: sinEspera }).iniciarRegistro({
      idClienteExterno: "cus_1",
      urlRetorno: "https://api.ejemplo.cl/x",
    });
    expect(registro.urlRedireccion).toBe("https://sandbox.flow.cl/app/customer/disclaimer.php?token=TOK");
    const cuerpo = Object.fromEntries(new URLSearchParams(String(bueno.llamadas[0]?.init?.body)));
    expect(cuerpo).toMatchObject({ customerId: "cus_1", url_return: "https://api.ejemplo.cl/x" });

    const malo = fetchFalso(json({ url: "https://flow.cl.atacante.com/robar", token: "TOK" }));
    await expect(
      new ProveedorFlow({ ...OPCIONES, fetch: malo.falso, esperar: sinEspera }).iniciarRegistro({ idClienteExterno: "cus_1", urlRetorno: "https://api.ejemplo.cl/x" }),
    ).rejects.toBeInstanceOf(ErrorProveedorPagos);
  });

  it("crear un cliente que Flow ya tiene (un intento anterior falló después): lo busca por externalId y lo reutiliza", async () => {
    // Respuesta real del sandbox: 401 con «There is a customer with this externalId».
    const { falso, llamadas } = fetchFalso(
      json({ code: 501, message: "Internal Server Error - There is a customer with this externalId: u-1" }, 401),
      json({
        total: 2,
        hasMore: 0,
        data: [
          { customerId: "cus_otro", name: "Jorge Díaz", externalId: "u-otro" },
          { customerId: "cus_previo", name: "Jorge Díaz", externalId: "u-1" },
        ],
      }),
    );
    const id = await new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera }).crearCliente({ usuarioId: "u-1", nombre: "Jorge Díaz", correo: "j@ejemplo.cl" });

    expect(id).toBe("cus_previo");
    const busqueda = new URL(llamadas[1]?.url ?? "");
    expect(busqueda.pathname).toBe("/api/customer/list");
    expect(busqueda.searchParams.get("filter")).toBe("Jorge Díaz");
  });

  it("si Flow rechaza el cliente por otra razón y no existe uno previo, informa el rechazo original", async () => {
    const { falso } = fetchFalso(json({ code: 501, message: "Internal Server Error - email is not valid" }, 401), json({ total: 0, hasMore: 0, data: [] }));
    await expect(
      new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera }).crearCliente({ usuarioId: "u-1", nombre: "N", correo: "x@dominio-inexistente.cl" }),
    ).rejects.toMatchObject({ transitorio: false, detalleProveedor: "501: Internal Server Error - email is not valid" });
  });

  it("crear la suscripción es idempotente: si ya existe una con nuestra referencia, la reutiliza sin crear otra", async () => {
    const { falso, llamadas } = fetchFalso(json({ total: 1, hasMore: 0, data: [{ subscriptionId: "sus_previa", external_subscription_id: "local-1" }] }));
    const creada = await new ProveedorFlow({ ...OPCIONES, fetch: falso, esperar: sinEspera }).crearSuscripcion({ idClienteExterno: "cus_1", referencia: "local-1" });
    expect(creada.idSuscripcionExterna).toBe("sus_previa");
    expect(llamadas.map((llamada) => new URL(llamada.url).pathname)).toEqual(["/api/customer/getSubscriptions"]);
  });
});

describe("NINGUNA PRUEBA SALE A LA RED HACIA FLOW", () => {
  it("el entorno de pruebas usa el proveedor simulado, sin credenciales de Flow", () => {
    expect(obtenerProveedorPagos()).toBeInstanceOf(ProveedorSimulado);
    expect(process.env.PAGOS_PROVEEDOR).toBe("simulado");
    expect(process.env.FLOW_API_KEY).toBe("");
    expect(process.env.FLOW_SECRET_KEY).toBe("");
  });

  it("un fetch a flow.cl (producción, sandbox, con mayúsculas o con URL) falla en el acto", async () => {
    for (const destino of ["https://www.flow.cl/api/payment/getStatus?token=x", "https://sandbox.flow.cl/api/customer/create", "https://FLOW.CL/api", new URL("https://www.flow.cl/api/x")]) {
      await expect(fetch(destino)).rejects.toThrow(/BLOQUEADO: una prueba intentó llamar a Flow/);
    }
    await expect(fetch(new Request("https://www.flow.cl/api/plans/get"))).rejects.toThrow(/BLOQUEADO/);
  });

  it("aunque alguien construya el adaptador real de producción, la petición no sale: la frena la barrera", async () => {
    const espia = vi.spyOn(globalThis, "fetch");
    const flow = new ProveedorFlow({ ...OPCIONES, entorno: "produccion", esperar: sinEspera });

    await expect(flow.consultarPago("token")).rejects.toBeInstanceOf(ErrorProveedorPagos);

    expect(espia).toHaveBeenCalled();
    for (const resultado of espia.mock.results) {
      expect(resultado.type).toBe("return");
      await expect(resultado.value).rejects.toThrow(/BLOQUEADO/);
    }
    expect(String(espia.mock.calls[0]?.[0])).toMatch(/^https:\/\/www\.flow\.cl\/api\//);
  });
});

describe("La API se niega a arrancar mal configurada", () => {
  const directorioApi = fileURLToPath(new URL("..", import.meta.url));

  /** Carga env.ts en un proceso aparte, con estas variables. Devuelve la salida de error o "" si arrancó. */
  function arrancarCon(variables: Record<string, string>): string {
    const resultado = ejecutarCon(variables, "await import('./src/env.ts');");
    return resultado.error;
  }

  /** Corre `script` en un proceso aparte con estas variables. */
  function ejecutarCon(variables: Record<string, string>, script: string): { salida: string; error: string } {
    try {
      const salida = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
        cwd: directorioApi,
        // Todo explícito y neutro: dotenv no pisa variables ya definidas, así
        // que lo que haya en un .env local no cambia el resultado.
        env: {
          PATH: process.env.PATH ?? "",
          SYSTEMROOT: process.env.SYSTEMROOT ?? "",
          DATABASE_URL: "postgresql://ficticia@localhost/x",
          JWT_SECRET: "x".repeat(40),
          CORREO_TRANSPORTE: "memoria",
          ALMACENAMIENTO_TRANSPORTE: "memoria",
          ALMACENAMIENTO_PUBLICO_TRANSPORTE: "memoria",
          EMBEDDINGS_PROVEEDOR: "determinista",
          LECTURA_PROVEEDOR: "ninguno",
          PAGOS_PROVEEDOR: "ninguno",
          FLOW_ENTORNO: "sandbox",
          FLOW_API_KEY: "",
          FLOW_SECRET_KEY: "",
          FLOW_PLAN_ID: "",
          PAGOS_SECRETO_URL: "",
          PAGOS_URL_PUBLICA_API: "",
          ...variables,
        },
        stdio: "pipe",
      });
      return { salida: String(salida), error: "" };
    } catch (error) {
      return { salida: "", error: error instanceof Error && "stderr" in error ? String(error.stderr) : String(error) };
    }
  }

  it("un espacio pegado al final de las variables de pagos (como al pegar en Render) no rompe las URL ni las claves", () => {
    const { salida, error } = ejecutarCon(
      {
        NODE_ENV: "production",
        PAGOS_PROVEEDOR: "flow",
        FLOW_ENTORNO: "produccion",
        FLOW_API_KEY: " clave-ficticia  ",
        FLOW_SECRET_KEY: "secreto-ficticio \t",
        FLOW_PLAN_ID: "PremiumMensual ",
        PAGOS_SECRETO_URL: `${"s".repeat(40)}  `,
        // El caso real del sandbox: dos espacios al final.
        PAGOS_URL_PUBLICA_API: "https://api.ejemplo.cl  ",
      },
      [
        "const { env } = await import('./src/env.ts');",
        "const { urlConfirmacion, urlRetorno } = await import('./src/modules/pagos/pagos.firma.ts');",
        "console.log(JSON.stringify({ confirmacion: urlConfirmacion(), retorno: urlRetorno('abc'), claves: [env.FLOW_API_KEY, env.FLOW_SECRET_KEY, env.FLOW_PLAN_ID] }));",
      ].join("\n"),
    );
    expect(error).toBe("");
    const resultado = JSON.parse(salida) as { confirmacion: string; retorno: string; claves: string[] };
    expect(resultado.confirmacion).toMatch(/^https:\/\/api\.ejemplo\.cl\/pagos\/notificaciones\/confirmacion\?firma=[\w-]+$/);
    expect(resultado.retorno).toMatch(/^https:\/\/api\.ejemplo\.cl\/pagos\/notificaciones\/retorno\?s=abc&firma=[\w-]+$/);
    expect(resultado.claves).toEqual(["clave-ficticia", "secreto-ficticio", "PremiumMensual"]);
  });

  it("NODE_ENV=production con el proveedor simulado: NO ARRANCA", () => {
    expect(arrancarCon({ NODE_ENV: "production", PAGOS_PROVEEDOR: "simulado" })).toMatch(/PAGOS_PROVEEDOR: "simulado" no cobra/);
  });

  it("Flow sin credenciales: no arranca", () => {
    expect(arrancarCon({ NODE_ENV: "production", PAGOS_PROVEEDOR: "flow" })).toMatch(/FLOW_API_KEY/);
  });

  it("Flow de producción fuera de producción: no arranca (un desarrollo local no cobra de verdad)", () => {
    const salida = arrancarCon({
      NODE_ENV: "development",
      PAGOS_PROVEEDOR: "flow",
      FLOW_ENTORNO: "produccion",
      FLOW_API_KEY: "ficticia",
      FLOW_SECRET_KEY: "ficticia",
      FLOW_PLAN_ID: "Plan",
      PAGOS_SECRETO_URL: "s".repeat(40),
      PAGOS_URL_PUBLICA_API: "https://api.ejemplo.cl",
    });
    expect(salida).toMatch(/FLOW_ENTORNO=produccion cobra dinero real/);
  });

  it("producción con el pago apagado («ninguno»): arranca", () => {
    expect(arrancarCon({ NODE_ENV: "production", PAGOS_PROVEEDOR: "ninguno" })).toBe("");
  });
});

describe("La firma de nuestras URL de aviso", () => {
  it("valida la propia, rechaza otra, una vacía, un arreglo y la de otro propósito", () => {
    const firma = firmaDe("confirmacion");
    expect(firmaValida("confirmacion", firma)).toBe(true);
    expect(firmaValida("confirmacion", `${firma.slice(0, -1)}${firma.endsWith("A") ? "B" : "A"}`)).toBe(false);
    expect(firmaValida("confirmacion", "")).toBe(false);
    expect(firmaValida("confirmacion", undefined)).toBe(false);
    expect(firmaValida("confirmacion", [firma])).toBe(false);
    expect(firmaValida("retorno:abc", firma)).toBe(false);
    expect(firmaValida("retorno:abc", firmaDe("retorno:abd"))).toBe(false);
  });

  it("la URL de confirmación lleva la firma", () => {
    expect(new URL(urlConfirmacion()).searchParams.get("firma")).toBe(firmaDe("confirmacion"));
  });
});
