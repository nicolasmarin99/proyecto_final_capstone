import { createHmac } from "node:crypto";
import { instanteDesdeHoraChile } from "@localcl/shared";
import {
  ErrorProveedorPagos,
  type CobroExterno,
  type DatosCliente,
  type DatosRegistro,
  type EstadoCobro,
  type EstadoPagoExterno,
  type EstadoSuscripcionExterna,
  type PagoExterno,
  type ProveedorPagos,
  type RegistroIniciado,
  type ResultadoRegistro,
  type SuscripcionExterna,
} from "./pagos.tipos.js";

/*
  Flow (flow.cl), API REST 3.0, por fetch y sin SDK.
  Fuente: la especificación oficial, https://developers.flow.cl/api
  (es-openApiFlow.yaml). Lo que se usa de ella:

  - Autenticación: cada llamada lleva `apiKey` y `s`, «la firma de los
    parámetros efectuada con su secretKey». Se ordenan los parámetros por
    nombre, se concatenan nombre y valor sin separadores («amount5000apiKey
    XXXX-XXXX-XXXXcurrencyCLP») y se firma con HMAC-SHA256 usando la
    secretKey como llave (hexadecimal, como hash_hmac de PHP). GET: todo en
    la query; POST: application/x-www-form-urlencoded.
  - Respuestas: 200 éxito; 400 «Error del Api»; 401 «Error de negocio»,
    con cuerpo { code, message }.
  - Estados (componentes de la especificación):
      pago (PaymentStatus.status): 1 pendiente, 2 pagada, 3 rechazada, 4 anulada
      suscripción: 0 inactiva (no iniciada), 1 activa, 2 en trial, 4 cancelada
      importe (Invoice.status): 0 impago, 1 pagado, 2 anulado; error: 1 con error
      registro de tarjeta: "1" registrado, "0" no registrado
  - Fechas «yyyy-mm-dd hh:mm:ss», sin zona: se leen en hora de Chile.
*/

const URL_BASE = {
  sandbox: "https://sandbox.flow.cl/api",
  produccion: "https://www.flow.cl/api",
} as const;

/** Tiempo límite de CADA intento. Flow responde en milisegundos; 10 s ya es una falla. */
const TIEMPO_LIMITE_MS = 10_000;
/** Esperas antes del 2.º y 3.er intento, solo ante errores transitorios. */
const ESPERAS_REINTENTO_MS = [500, 1500];

type Parametros = Record<string, string>;

/**
 * La firma de Flow. Exportada para probarla contra el ejemplo de la
 * documentación. El orden es por código de carácter, como sort() de PHP en
 * el ejemplo oficial, y no por localeCompare, que ordena según el idioma
 * (mayúsculas y minúsculas juntas) y daría otra cadena y otra firma.
 */
export function firmarParametros(parametros: Parametros, secreto: string): string {
  const nombres = Object.keys(parametros).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const texto = nombres.map((nombre) => `${nombre}${parametros[nombre]}`).join("");
  return createHmac("sha256", secreto).update(texto, "utf8").digest("hex");
}

export interface OpcionesFlow {
  entorno: "sandbox" | "produccion";
  apiKey: string;
  secretKey: string;
  planId: string;
  /** Inyectables para las pruebas: nunca se prueba contra la red. */
  fetch?: typeof fetch;
  esperar?: (ms: number) => Promise<void>;
}

const esperarDeVerdad = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms));

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

function texto(valor: unknown): string | null {
  if (typeof valor === "string" && valor.length > 0) return valor;
  if (typeof valor === "number" && Number.isFinite(valor)) return String(valor);
  return null;
}

function numero(valor: unknown): number | null {
  const convertido = typeof valor === "string" ? Number(valor) : valor;
  return typeof convertido === "number" && Number.isFinite(convertido) ? convertido : null;
}

/** «2026-12-01 13:45:10» en hora de Chile → instante. */
export function fechaFlow(valor: unknown): Date | null {
  if (typeof valor !== "string") return null;
  const partes = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(valor);
  if (!partes?.[1]) return null;
  const resultado = instanteDesdeHoraChile(partes[1], `${partes[2]}:${partes[3]}`);
  if ("instante" in resultado) return resultado.instante;
  // Una hora que no existe en Chile (el salto al horario de verano, a las
  // 00:00): se lee con el desfase de verano, que es el que rige desde ahí.
  const respaldo = new Date(`${partes[1]}T${partes[2]}:${partes[3]}:00-03:00`);
  return Number.isNaN(respaldo.getTime()) ? null : respaldo;
}

const ESTADOS_PAGO: Record<number, EstadoPagoExterno> = { 1: "PENDIENTE", 2: "PAGADO", 3: "RECHAZADO", 4: "ANULADO" };
const ESTADOS_SUSCRIPCION: Record<number, EstadoSuscripcionExterna> = { 0: "INACTIVA", 1: "ACTIVA", 2: "EN_PRUEBA", 4: "CANCELADA" };
const ESTADOS_COBRO: Record<number, EstadoCobro> = { 0: "IMPAGO", 1: "PAGADO", 2: "ANULADO" };

function respuestaInesperada(que: string): ErrorProveedorPagos {
  return new ErrorProveedorPagos(`Flow devolvió una respuesta inesperada (${que}).`, false);
}

function leerCobro(valor: unknown): CobroExterno | null {
  if (!esObjeto(valor)) return null;
  const id = texto(valor.id);
  const monto = numero(valor.amount);
  const estado = ESTADOS_COBRO[numero(valor.status) ?? -1];
  if (!id || monto === null || !estado) return null;
  const pago = esObjeto(valor.payment) ? valor.payment : null;
  const datosPago = pago && esObjeto(pago.paymentData) ? pago.paymentData : null;
  return {
    idCobroExterno: id,
    ordenExterna: pago ? texto(pago.flowOrder) : null,
    monto,
    moneda: texto(valor.currency) ?? "CLP",
    estado,
    conError: numero(valor.error) === 1,
    periodoInicio: fechaFlow(valor.period_start),
    periodoTermino: fechaFlow(valor.period_end),
    pagadoEn: datosPago ? fechaFlow(datosPago.date) : null,
  };
}

/** La URL a la que se redirige el navegador: solo https y solo un dominio de Flow. */
function urlDeFlow(url: string, token: string): string {
  let destino: URL;
  try {
    destino = new URL(url);
  } catch {
    throw respuestaInesperada("url de registro inválida");
  }
  if (destino.protocol !== "https:" || !(destino.hostname === "flow.cl" || destino.hostname.endsWith(".flow.cl"))) {
    throw respuestaInesperada("url de registro fuera de flow.cl");
  }
  destino.searchParams.set("token", token);
  return destino.toString();
}

export class ProveedorFlow implements ProveedorPagos {
  readonly nombre = "flow" as const;
  private readonly base: string;
  private readonly fetch: typeof fetch;
  private readonly esperar: (ms: number) => Promise<void>;

  constructor(private readonly opciones: OpcionesFlow) {
    if (!opciones.apiKey || !opciones.secretKey || !opciones.planId) {
      throw new Error("ProveedorFlow necesita apiKey, secretKey y planId.");
    }
    this.base = URL_BASE[opciones.entorno];
    // Se lee globalThis.fetch al llamar, no al importar: así la barrera de
    // tests/setup.ts lo intercepta aunque el módulo se haya cargado antes.
    this.fetch = opciones.fetch ?? ((entrada, init) => globalThis.fetch(entrada, init));
    this.esperar = opciones.esperar ?? esperarDeVerdad;
  }

  /**
   * Una llamada firmada, con tiempo límite y reintentos SOLO ante errores
   * transitorios (sin conexión, tiempo agotado, 5xx, 429). Un 400 o 401 es
   * una respuesta de Flow y repetirla no la cambia.
   *
   * `reintentable: false` para lo que no es idempotente: si un POST se cortó
   * por tiempo, no se sabe si Flow lo ejecutó, y repetirlo podría crear un
   * segundo cliente. Ese caso lo recoge la reconciliación.
   */
  private async llamar(metodo: "GET" | "POST", ruta: string, parametros: Parametros, reintentable: boolean): Promise<unknown> {
    const conClave: Parametros = { ...parametros, apiKey: this.opciones.apiKey };
    const firmados = new URLSearchParams({ ...conClave, s: firmarParametros(conClave, this.opciones.secretKey) });
    const url = metodo === "GET" ? `${this.base}${ruta}?${firmados.toString()}` : `${this.base}${ruta}`;

    const intentos = reintentable ? 1 + ESPERAS_REINTENTO_MS.length : 1;
    let ultimo: ErrorProveedorPagos = new ErrorProveedorPagos("Flow no respondió.", true);

    for (let intento = 0; intento < intentos; intento += 1) {
      if (intento > 0) await this.esperar(ESPERAS_REINTENTO_MS[intento - 1] ?? 0);
      let respuesta: Response;
      try {
        respuesta = await this.fetch(url, {
          method: metodo,
          headers: metodo === "POST" ? { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" } : { Accept: "application/json" },
          body: metodo === "POST" ? firmados.toString() : undefined,
          signal: AbortSignal.timeout(TIEMPO_LIMITE_MS),
          redirect: "error",
        });
      } catch (error) {
        // Sin conexión o tiempo agotado. El mensaje nunca lleva la URL: en
        // un GET, la URL tiene la firma y la apiKey.
        const nombre = error instanceof Error ? error.name : "Error";
        ultimo = new ErrorProveedorPagos(`No se pudo contactar a Flow en ${ruta} (${nombre}).`, true);
        continue;
      }

      let cuerpo: unknown = null;
      try {
        cuerpo = await respuesta.json();
      } catch {
        cuerpo = null;
      }

      if (respuesta.ok) return cuerpo;

      const detalle = esObjeto(cuerpo) ? `${texto(cuerpo.code) ?? "?"}: ${texto(cuerpo.message) ?? "sin mensaje"}` : "sin cuerpo";
      const transitorio = respuesta.status >= 500 || respuesta.status === 429;
      ultimo = new ErrorProveedorPagos(`Flow respondió ${respuesta.status} en ${ruta} (${detalle}).`, transitorio, detalle);
      if (!transitorio) throw ultimo;
    }
    throw ultimo;
  }

  /**
   * Idempotente por usuario. Flow no deja crear dos clientes con el mismo
   * externalId («There is a customer with this externalId»): si un intento
   * anterior lo creó y falló en el paso siguiente, se busca y se reutiliza.
   * La búsqueda es por nombre (el único filtro de customer/list) y se
   * confirma por externalId, que es nuestro id de usuario.
   */
  async crearCliente(datos: DatosCliente): Promise<string> {
    try {
      const cliente = await this.llamar("POST", "/customer/create", { name: datos.nombre, email: datos.correo, externalId: datos.usuarioId }, false);
      const id = esObjeto(cliente) ? texto(cliente.customerId) : null;
      if (!id) throw respuestaInesperada("customer/create sin customerId");
      return id;
    } catch (error) {
      // Solo ante un rechazo de Flow; un error de red se informa tal cual.
      if (!(error instanceof ErrorProveedorPagos) || error.transitorio) throw error;
      const existente = await this.buscarClientePorExternalId(datos);
      if (existente) return existente;
      throw error;
    }
  }

  private async buscarClientePorExternalId(datos: DatosCliente): Promise<string | null> {
    const LIMITE = 100;
    for (let pagina = 0; pagina < 10; pagina += 1) {
      const lista = await this.llamar("GET", "/customer/list", { start: String(pagina * LIMITE), limit: String(LIMITE), filter: datos.nombre }, true);
      const filas = esObjeto(lista) && Array.isArray(lista.data) ? lista.data : [];
      for (const fila of filas) {
        if (esObjeto(fila) && texto(fila.externalId) === datos.usuarioId) {
          const id = texto(fila.customerId);
          if (id) return id;
        }
      }
      const hayMas = esObjeto(lista) && (lista.hasMore === true || numero(lista.hasMore) === 1);
      if (!hayMas) return null;
    }
    return null;
  }

  async iniciarRegistro(datos: DatosRegistro): Promise<RegistroIniciado> {
    const registro = await this.llamar("POST", "/customer/register", { customerId: datos.idClienteExterno, url_return: datos.urlRetorno }, true);
    const url = esObjeto(registro) ? texto(registro.url) : null;
    const token = esObjeto(registro) ? texto(registro.token) : null;
    if (!url || !token) throw respuestaInesperada("customer/register sin url o token");
    return { tokenRegistro: token, urlRedireccion: urlDeFlow(url, token) };
  }

  async resultadoRegistro(tokenRegistro: string): Promise<ResultadoRegistro> {
    const cuerpo = await this.llamar("GET", "/customer/getRegisterStatus", { token: tokenRegistro }, true);
    if (!esObjeto(cuerpo)) throw respuestaInesperada("customer/getRegisterStatus");
    return { registrada: texto(cuerpo.status) === "1", idClienteExterno: texto(cuerpo.customerId) };
  }

  /**
   * Idempotente: antes de crear, busca entre las suscripciones del cliente
   * una con nuestra referencia (external_subscription_id). Si un intento
   * anterior se cortó después de que Flow la creó, se reutiliza en vez de
   * crear una segunda (que además Flow rechazaría: la referencia es única).
   */
  async crearSuscripcion(datos: { idClienteExterno: string; referencia: string }): Promise<{ idSuscripcionExterna: string }> {
    const existentes = await this.llamar("GET", "/customer/getSubscriptions", { customerId: datos.idClienteExterno, start: "0", limit: "100" }, true);
    const lista = esObjeto(existentes) && Array.isArray(existentes.data) ? existentes.data : [];
    for (const suscripcion of lista) {
      if (esObjeto(suscripcion) && texto(suscripcion.external_subscription_id) === datos.referencia) {
        const id = texto(suscripcion.subscriptionId);
        if (id) return { idSuscripcionExterna: id };
      }
    }
    const creada = await this.llamar(
      "POST",
      "/subscription/create",
      { planId: this.opciones.planId, customerId: datos.idClienteExterno, external_subscription_id: datos.referencia },
      false,
    );
    const id = esObjeto(creada) ? texto(creada.subscriptionId) : null;
    if (!id) throw respuestaInesperada("subscription/create sin subscriptionId");
    return { idSuscripcionExterna: id };
  }

  async consultarSuscripcion(idSuscripcionExterna: string): Promise<SuscripcionExterna> {
    const cuerpo = await this.llamar("GET", "/subscription/get", { subscriptionId: idSuscripcionExterna }, true);
    if (!esObjeto(cuerpo)) throw respuestaInesperada("subscription/get");
    const id = texto(cuerpo.subscriptionId);
    const cliente = texto(cuerpo.customerId);
    const estado = ESTADOS_SUSCRIPCION[numero(cuerpo.status) ?? -1];
    if (!id || !cliente || !estado) throw respuestaInesperada("subscription/get incompleta");
    const cobros = Array.isArray(cuerpo.invoices) ? cuerpo.invoices.map(leerCobro).filter((cobro) => cobro !== null) : [];
    return { idSuscripcionExterna: id, idClienteExterno: cliente, referencia: texto(cuerpo.external_subscription_id), estado, cobros };
  }

  async consultarPago(token: string): Promise<PagoExterno | null> {
    let cuerpo: unknown;
    try {
      cuerpo = await this.llamar("GET", "/payment/getStatus", { token }, true);
    } catch (error) {
      // 400/401: Flow no reconoce el token. Es lo que pasa con un aviso
      // inventado. Un error transitorio, en cambio, se propaga.
      if (error instanceof ErrorProveedorPagos && !error.transitorio) return null;
      throw error;
    }
    if (!esObjeto(cuerpo)) throw respuestaInesperada("payment/getStatus");
    const orden = texto(cuerpo.flowOrder);
    const monto = numero(cuerpo.amount);
    const estado = ESTADOS_PAGO[numero(cuerpo.status) ?? -1];
    if (!orden || monto === null || !estado) throw respuestaInesperada("payment/getStatus incompleta");
    return { ordenExterna: orden, monto, moneda: texto(cuerpo.currency) ?? "CLP", estado, correoPagador: texto(cuerpo.payer) };
  }

  async cancelarSuscripcion(idSuscripcionExterna: string, cuando: "al_final_del_periodo" | "ahora"): Promise<void> {
    // Cancelar dos veces deja lo mismo: se puede reintentar.
    await this.llamar("POST", "/subscription/cancel", { subscriptionId: idSuscripcionExterna, at_period_end: cuando === "ahora" ? "0" : "1" }, true);
  }
}
