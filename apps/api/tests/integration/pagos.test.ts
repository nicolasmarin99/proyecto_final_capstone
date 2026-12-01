import { Algorithm, hash } from "@node-rs/argon2";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../src/app.js";
import { prisma } from "../../src/db.js";
import type { Rol } from "../../src/generated/prisma/client.js";
import { cargarMaestros } from "../../src/maestros/cargarMaestros.js";
import { TERMINOS_SUSCRIPCION_2026_12 } from "../../src/maestros/terminosSuscripcion.js";
import { obtenerProveedorPagos, ProveedorSimulado } from "../../src/modules/pagos/index.js";
import { reiniciarLimiteAlertas } from "../../src/modules/pagos/pagos.alertas.js";
import { firmaDe } from "../../src/modules/pagos/pagos.firma.js";
import { DIAS_GRACIA, reconciliar } from "../../src/modules/pagos/pagos.service.js";
import { bandeja } from "../bandeja.js";
import { TERMINOS_ACEPTADOS } from "../terminos.js";

/*
  Pasarela de pago, de punta a punta, con el PROVEEDOR SIMULADO: en memoria,
  sin red. tests/setup.ts lo fuerza y bloquea cualquier petición a flow.cl.
*/

const CONTRASENA = "contrasena-segura-123";
const SANTIAGO = 13101;
const DIA_MS = 24 * 60 * 60 * 1000;
const VERSION = TERMINOS_SUSCRIPCION_2026_12.version;

function simulador(): ProveedorSimulado {
  const proveedor = obtenerProveedorPagos();
  if (!(proveedor instanceof ProveedorSimulado)) throw new Error("Las pruebas de pagos requieren el proveedor simulado.");
  return proveedor;
}

async function vaciar() {
  // TRUNCATE no dispara los triggers de fila (pagos e incidentes son solo inserción).
  await prisma.$executeRaw`TRUNCATE usuarios CASCADE`;
}

let precioPremium = 0;

beforeAll(async () => {
  await cargarMaestros(prisma);
  precioPremium = (await prisma.plan.findUniqueOrThrow({ where: { codigo: "PREMIUM" } })).precioMensual;
});
beforeEach(async () => {
  await vaciar();
  simulador().reiniciar();
  simulador().configurar({ montoPlan: precioPremium });
  bandeja().vaciar();
  reiniciarLimiteAlertas();
});
afterAll(vaciar);

let secuencia = 0;

async function crearUsuario(rol: Rol) {
  secuencia += 1;
  const correo = `pagos${secuencia}@ejemplo.cl`;
  const usuario = await prisma.usuario.create({
    data: {
      ...TERMINOS_ACEPTADOS,
      correo,
      nombre: `Persona ${secuencia}`,
      rol,
      rut: rol === "PRESTADOR" ? `${24000000 + secuencia}-K` : null,
      rutVerificado: rol === "PRESTADOR",
      correoVerificado: true,
      hashContrasena: await hash(CONTRASENA, { algorithm: Algorithm.Argon2id }),
    },
  });
  const login = await request(app).post("/auth/login").send({ correo, contrasena: CONTRASENA });
  expect(login.status).toBe(200);
  return { ...usuario, token: String(login.body.accessToken) };
}

async function crearPrestador() {
  const usuario = await crearUsuario("PRESTADOR");
  const perfil = await prisma.perfilPrestador.create({
    data: { usuarioId: usuario.id, comunaId: SANTIAGO, telefono: "+56912345678", comunasAtencion: { create: [{ comunaId: SANTIAGO }] } },
  });
  return { ...usuario, perfilId: perfil.id };
}

const contratar = (token: string, cuerpo: object = { aceptaTerminos: true, versionTerminos: VERSION }) =>
  request(app).post("/prestadores/yo/plan/contratar").set("Authorization", `Bearer ${token}`).send(cuerpo);
const miPlan = (token: string) => request(app).get("/prestadores/yo/plan").set("Authorization", `Bearer ${token}`);
const cancelar = (token: string) => request(app).post("/prestadores/yo/plan/cancelar").set("Authorization", `Bearer ${token}`).send({});

/** Un aviso de Flow: POST de formulario con un único campo, token. */
function confirmacion(token: string, firma: string | null = firmaDe("confirmacion")) {
  const ruta = firma === null ? "/pagos/notificaciones/confirmacion" : `/pagos/notificaciones/confirmacion?firma=${encodeURIComponent(firma)}`;
  return request(app).post(ruta).type("form").send({ token });
}

/** El navegador sigue la redirección a la «página de Flow»: en el simulado, el retorno firmado. */
function seguirRetorno(urlPago: string) {
  const url = new URL(urlPago);
  return request(app).get(`${url.pathname}${url.search}`);
}

async function suscripcionDe(usuarioId: string) {
  return prisma.suscripcion.findFirstOrThrow({ where: { usuarioId }, orderBy: { creadoEn: "desc" } });
}

/** Lo que una petición no debería cambiar: todo lo de pagos, en una foto. */
async function fotoDeLaBase() {
  const [suscripciones, pagos, incidentes, eventos, aceptaciones] = await Promise.all([
    prisma.suscripcion.findMany({ orderBy: { id: "asc" } }),
    prisma.pago.count(),
    prisma.incidentePago.count(),
    prisma.eventoSuscripcion.count(),
    prisma.aceptacionTerminosSuscripcion.count(),
  ]);
  return { suscripciones, pagos, incidentes, eventos, aceptaciones };
}

/**
 * Contrata y vuelve del formulario con la tarjeta registrada, pero SIN que
 * Flow haya cobrado todavía: queda PENDIENTE, con la suscripción ya creada
 * en el proveedor. Devuelve su id en el proveedor.
 */
async function pendienteConSuscripcionEnProveedor(prestador: { id: string; token: string }) {
  simulador().configurar({ primerCobro: "ninguno" });
  const respuesta = await contratar(prestador.token);
  expect(respuesta.status).toBe(201);
  const retorno = await seguirRetorno(respuesta.body.urlPago);
  expect(retorno.status).toBe(303);
  expect(retorno.headers.location).toMatch(/\/mi\/plan\?pago=procesando$/);
  const suscripcion = await suscripcionDe(prestador.id);
  expect(suscripcion.estado).toBe("PENDIENTE");
  expect(suscripcion.idSuscripcionExterna).toBeTruthy();
  return String(suscripcion.idSuscripcionExterna);
}

/** Un prestador con el premium pagado (por aviso de Flow con firma válida). */
async function premiumPagado() {
  const prestador = await crearPrestador();
  const idExterna = await pendienteConSuscripcionEnProveedor(prestador);
  const { token } = simulador().emitirCobro(idExterna, { periodoInicio: new Date() });
  expect((await confirmacion(token)).status).toBe(200);
  const suscripcion = await suscripcionDe(prestador.id);
  expect(suscripcion.estado).toBe("ACTIVA");
  return { prestador, idExterna, suscripcion };
}

describe("Contratar", () => {
  it("crea la suscripción PENDIENTE con los datos del proveedor y NO activa el premium", async () => {
    const prestador = await crearPrestador();

    const respuesta = await contratar(prestador.token);

    expect(respuesta.status).toBe(201);
    expect(respuesta.body.urlPago).toMatch(/^http:\/\/localhost:\d+\/pagos\/notificaciones\/retorno\?/);
    const suscripcion = await suscripcionDe(prestador.id);
    expect(suscripcion).toMatchObject({ estado: "PENDIENTE", origen: "PASARELA", proveedor: "simulado", pagadoHasta: null });
    expect(suscripcion.idClienteExterno).toMatch(/^cus_sim_/);
    expect(suscripcion.tokenRegistroExterno).toMatch(/^reg_sim_/);
    expect(suscripcion.caducaEn?.getTime()).toBeGreaterThan(Date.now());
    // La aceptación de los términos quedó registrada, con su versión.
    const aceptacion = await prisma.aceptacionTerminosSuscripcion.findUniqueOrThrow({ where: { suscripcionId: suscripcion.id }, include: { version: true } });
    expect(aceptacion.usuarioId).toBe(prestador.id);
    expect(aceptacion.version.version).toBe(VERSION);
    // Sin premium: sigue en el gratuito y no hay ningún pago.
    const plan = await miPlan(prestador.token);
    expect(plan.body.plan.codigo).toBe("GRATUITO");
    expect(plan.body.contratacionPendiente).toBe(true);
    expect(plan.body.pagoEnLinea).toBe(true);
    expect(await prisma.pago.count()).toBe(0);
  });

  it("SIN ACEPTAR LOS TÉRMINOS: rechazado, sin nada en la base ni en el proveedor", async () => {
    const prestador = await crearPrestador();
    const antes = await fotoDeLaBase();

    const sinCasilla = await contratar(prestador.token, { versionTerminos: VERSION });
    const casillaFalsa = await contratar(prestador.token, { aceptaTerminos: false, versionTerminos: VERSION });
    const comoTexto = await contratar(prestador.token, { aceptaTerminos: "true", versionTerminos: VERSION });
    const versionVieja = await contratar(prestador.token, { aceptaTerminos: true, versionTerminos: "2020-01" });

    expect([sinCasilla.status, casillaFalsa.status, comoTexto.status]).toEqual([400, 400, 400]);
    expect(sinCasilla.body.error.detalles[0].campo).toBe("aceptaTerminos");
    expect(versionVieja.status).toBe(409);
    expect(versionVieja.body.error.codigo).toBe("TERMINOS_SUSCRIPCION_DESACTUALIZADOS");
    expect(await fotoDeLaBase()).toEqual(antes);
    // Nada salió hacia el proveedor: ni siquiera se creó el cliente.
    await expect(simulador().resultadoRegistro("reg_sim_1")).resolves.toEqual({ registrada: false, idClienteExterno: null });
  });

  it("solo un prestador contrata: un cliente recibe 403", async () => {
    const cliente = await crearUsuario("CLIENTE");
    expect((await contratar(cliente.token)).status).toBe(403);
  });

  it("los términos de la suscripción se leen sin sesión", async () => {
    const respuesta = await request(app).get("/terminos/suscripcion");
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.version).toBe(VERSION);
    expect(respuesta.body.contenido).toMatch(/Renovación automática/);
  });

  it("con el pago confirmado de inmediato, el retorno lo activa y redirige a «Mi plan» con pago=confirmado", async () => {
    const prestador = await crearPrestador();
    const respuesta = await contratar(prestador.token);

    const retorno = await seguirRetorno(respuesta.body.urlPago);

    expect(retorno.status).toBe(303);
    expect(retorno.headers.location).toBe("http://localhost:5173/mi/plan?pago=confirmado");
    expect((await miPlan(prestador.token)).body.plan.codigo).toBe("PREMIUM");
  });

  it("si no registra la tarjeta, vuelve con pago=cancelado y sigue sin premium", async () => {
    simulador().configurar({ registroExitoso: false });
    const prestador = await crearPrestador();
    const respuesta = await contratar(prestador.token);

    const retorno = await seguirRetorno(respuesta.body.urlPago);

    expect(retorno.headers.location).toMatch(/pago=cancelado$/);
    expect((await suscripcionDe(prestador.id)).estado).toBe("PENDIENTE");
    expect((await miPlan(prestador.token)).body.plan.codigo).toBe("GRATUITO");
  });

  it("un retorno con la firma de OTRA suscripción no hace nada", async () => {
    const a = await crearPrestador();
    const b = await crearPrestador();
    simulador().configurar({ primerCobro: "pagado" });
    const urlA = new URL((await contratar(a.token)).body.urlPago);
    const urlB = new URL((await contratar(b.token)).body.urlPago);
    const antes = await fotoDeLaBase();
    // La firma de A con el id de B.
    urlB.searchParams.set("firma", urlA.searchParams.get("firma") ?? "");

    const retorno = await request(app).get(`${urlB.pathname}${urlB.search}`);

    expect(retorno.headers.location).toMatch(/pago=procesando$/);
    expect(await fotoDeLaBase()).toEqual(antes);
  });

  it("volver a contratar con una pendiente sin pagar la reemplaza: la anterior caduca", async () => {
    // Abandonó el formulario de Flow sin registrar la tarjeta.
    simulador().configurar({ registroExitoso: false });
    const prestador = await crearPrestador();
    await contratar(prestador.token);
    const primera = await suscripcionDe(prestador.id);

    expect((await contratar(prestador.token)).status).toBe(201);

    expect((await prisma.suscripcion.findUniqueOrThrow({ where: { id: primera.id } })).estado).toBe("CADUCADA");
    expect(await prisma.suscripcion.count({ where: { usuarioId: prestador.id, estado: "PENDIENTE" } })).toBe(1);
  });

  it("con el premium vigente no se puede contratar otro", async () => {
    const { prestador } = await premiumPagado();
    const respuesta = await contratar(prestador.token);
    expect(respuesta.status).toBe(409);
    expect(respuesta.body.error.codigo).toBe("YA_TIENE_PREMIUM");
  });

  it("SIN DOBLE COBRO: si la contratación pendiente ya se pagó (el navegador no volvió), reintentar no crea otra", async () => {
    const prestador = await crearPrestador();
    // Registró la tarjeta en Flow y Flow cobró, pero cerró la pestaña sin volver.
    await contratar(prestador.token);
    const pendiente = await suscripcionDe(prestador.id);

    const reintento = await contratar(prestador.token);

    expect(reintento.status).toBe(409);
    expect(reintento.body.error.mensaje).toMatch(/Tu pago anterior se confirmó/);
    expect(await prisma.suscripcion.count({ where: { usuarioId: prestador.id } })).toBe(1);
    expect((await prisma.suscripcion.findUniqueOrThrow({ where: { id: pendiente.id } })).estado).toBe("ACTIVA");
    expect(await prisma.pago.count()).toBe(1);
  });

  it("SI FALLA DESPUÉS DE CREAR EL CLIENTE, el reintento reutiliza ese cliente (no pide otro)", async () => {
    const prestador = await crearPrestador();
    // Lo que pasó en el sandbox: el cliente se creó y falló el paso siguiente.
    simulador().fallarProximaLlamada({ transitorio: false, metodo: "iniciarRegistro", detalle: "7004: The url_return is not valid URL" });

    const fallida = await contratar(prestador.token);

    expect(fallida.status).toBe(502);
    expect(fallida.body.error.codigo).toBe("PASARELA_RECHAZO");
    expect(await prisma.suscripcion.count()).toBe(0);
    const guardado = await prisma.clientePasarela.findUniqueOrThrow({ where: { usuarioId_proveedor: { usuarioId: prestador.id, proveedor: "simulado" } } });

    const reintento = await contratar(prestador.token);

    expect(reintento.status).toBe(201);
    expect(simulador().clientesCreados).toBe(1);
    expect((await suscripcionDe(prestador.id)).idClienteExterno).toBe(guardado.idClienteExterno);
  });

  it("si Flow no acepta el correo de la cuenta, lo dice así (no «no pudimos comunicarnos»)", async () => {
    const prestador = await crearPrestador();
    simulador().fallarProximaLlamada({ transitorio: false, metodo: "crearCliente", detalle: "501: Internal Server Error - email is not valid" });

    const respuesta = await contratar(prestador.token);

    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.codigo).toBe("CORREO_NO_ACEPTADO");
    expect(respuesta.body.error.mensaje).toMatch(/Flow no acepta el correo de tu cuenta/);
    expect(respuesta.body.error.mensaje).not.toMatch(/501|Internal Server Error/);
    expect(await prisma.clientePasarela.count()).toBe(0);
  });

  it("si Flow no responde, se informa sin crear nada", async () => {
    const prestador = await crearPrestador();
    simulador().fallarProximaLlamada();
    const antes = await fotoDeLaBase();
    const respuesta = await contratar(prestador.token);
    expect(respuesta.status).toBe(502);
    expect(respuesta.body.error.codigo).toBe("PASARELA_NO_DISPONIBLE");
    expect(await fotoDeLaBase()).toEqual(antes);
  });
});

describe("Confirmación de pago (endpoint público)", () => {
  it("UNA CONFIRMACIÓN CON FIRMA INVÁLIDA NO ACTIVA NADA NI ESCRIBE EN LA BASE, y avisa al administrador", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const prestador = await crearPrestador();
    const idExterna = await pendienteConSuscripcionEnProveedor(prestador);
    const { token } = simulador().emitirCobro(idExterna, { periodoInicio: new Date() });
    const antes = await fotoDeLaBase();
    const firmaBuena = firmaDe("confirmacion");

    const respuestas = [
      await confirmacion(token, "firma-inventada"),
      await confirmacion(token, `${firmaBuena.slice(0, -1)}${firmaBuena.endsWith("A") ? "B" : "A"}`),
      await confirmacion(token, firmaDe("retorno:otra")),
    ];

    // Se responde igual que a uno aceptado: nada revela por qué se descartó.
    for (const respuesta of respuestas) {
      expect(respuesta.status).toBe(200);
      expect(respuesta.text).toBe("ok");
    }
    expect(await fotoDeLaBase()).toEqual(antes);
    expect((await miPlan(prestador.token)).body.plan.codigo).toBe("GRATUITO");
    // Correo al administrador (no demora la respuesta: se espera aquí), uno
    // solo pese a los tres intentos, por el límite por ventana.
    const alertas = () => bandeja().paraDireccion(admin.correo).filter((correo) => /firma inválida/.test(correo.asunto));
    await vi.waitFor(() => expect(alertas()).toHaveLength(1));
    await new Promise((resolver) => setTimeout(resolver, 100));
    expect(alertas()).toHaveLength(1);
  });

  it("UNA CONFIRMACIÓN SIN FIRMA: lo mismo", async () => {
    const prestador = await crearPrestador();
    const idExterna = await pendienteConSuscripcionEnProveedor(prestador);
    const { token } = simulador().emitirCobro(idExterna, { periodoInicio: new Date() });
    const antes = await fotoDeLaBase();

    const respuesta = await confirmacion(token, null);
    const firmaVacia = await confirmacion(token, "");
    const firmaRepetida = await request(app)
      .post(`/pagos/notificaciones/confirmacion?firma=x&firma=${firmaDe("confirmacion")}`)
      .type("form")
      .send({ token });

    expect([respuesta.status, firmaVacia.status, firmaRepetida.status]).toEqual([200, 200, 200]);
    expect(await fotoDeLaBase()).toEqual(antes);
  });

  it("con firma válida pero un token que Flow no reconoce: tampoco escribe nada", async () => {
    const prestador = await crearPrestador();
    await pendienteConSuscripcionEnProveedor(prestador);
    const antes = await fotoDeLaBase();

    expect((await confirmacion("token-inventado")).status).toBe(200);
    expect(await fotoDeLaBase()).toEqual(antes);
  });

  it("con firma válida, el pago confirmado activa la suscripción por el período pagado y avisa por correo", async () => {
    const prestador = await crearPrestador();
    const idExterna = await pendienteConSuscripcionEnProveedor(prestador);
    const { token, cobro } = simulador().emitirCobro(idExterna, { periodoInicio: new Date() });

    const respuesta = await confirmacion(token);

    expect(respuesta.status).toBe(200);
    const suscripcion = await suscripcionDe(prestador.id);
    expect(suscripcion.estado).toBe("ACTIVA");
    expect(suscripcion.pagadoHasta?.toISOString()).toBe(cobro.periodoTermino?.toISOString());
    // El término es el fin de lo pagado más el margen de un día para la renovación.
    expect(suscripcion.termino.getTime()).toBe((cobro.periodoTermino?.getTime() ?? 0) + DIA_MS);
    const pagos = await prisma.pago.findMany();
    expect(pagos).toHaveLength(1);
    expect(pagos[0]).toMatchObject({ estado: "APROBADO", monto: precioPremium, moneda: "CLP", idCobroExterno: cobro.idCobroExterno, suscripcionId: suscripcion.id });
    const plan = (await miPlan(prestador.token)).body;
    expect(plan.plan.codigo).toBe("PREMIUM");
    expect(plan.suscripcion).toMatchObject({ origen: "PASARELA", estado: "ACTIVA", seRenueva: true });
    const correo = bandeja().ultimoPara(prestador.correo);
    expect(correo?.asunto).toMatch(/está activo/);
    expect(correo?.cuerpo).toMatch(/Monto pagado: \$4\.990/);
    expect(correo?.cuerpo).toMatch(/N\.º de orden en Flow: ord_sim_/);
  });

  it("LA MISMA CONFIRMACIÓN RECIBIDA TRES VECES activa una sola vez y no extiende el plazo", async () => {
    const prestador = await crearPrestador();
    const idExterna = await pendienteConSuscripcionEnProveedor(prestador);
    const { token } = simulador().emitirCobro(idExterna, { periodoInicio: new Date() });

    await confirmacion(token);
    const despuesDeLaPrimera = await suscripcionDe(prestador.id);
    // La segunda, en paralelo con la tercera: el bloqueo de la fila las ordena.
    await Promise.all([confirmacion(token), confirmacion(token)]);
    const despuesDeLaTercera = await suscripcionDe(prestador.id);

    expect(await prisma.pago.count()).toBe(1);
    expect(despuesDeLaTercera.termino.toISOString()).toBe(despuesDeLaPrimera.termino.toISOString());
    expect(despuesDeLaTercera.pagadoHasta?.toISOString()).toBe(despuesDeLaPrimera.pagadoHasta?.toISOString());
    expect(await prisma.eventoSuscripcion.count({ where: { suscripcionId: despuesDeLaPrimera.id, tipo: { in: ["ACTIVACION", "RENOVACION"] } } })).toBe(1);
    expect(bandeja().paraDireccion(prestador.correo).filter((correo) => /está activo/.test(correo.asunto))).toHaveLength(1);
  });

  it("una renovación pagada extiende el plazo hasta el fin del nuevo período", async () => {
    const { prestador, idExterna, suscripcion } = await premiumPagado();
    const { token, cobro } = simulador().emitirCobro(idExterna);

    await confirmacion(token);

    const renovada = await suscripcionDe(prestador.id);
    expect(renovada.pagadoHasta?.toISOString()).toBe(cobro.periodoTermino?.toISOString());
    expect(renovada.pagadoHasta?.getTime()).toBeGreaterThan(suscripcion.pagadoHasta?.getTime() ?? 0);
    expect(await prisma.pago.count()).toBe(2);
    expect(bandeja().ultimoPara(prestador.correo)?.asunto).toMatch(/^Renovamos tu plan/);
  });

  it("UN MONTO DISTINTO AL DEL PLAN: no activa nada y queda registrado como incidente, con aviso al administrador", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const prestador = await crearPrestador();
    const idExterna = await pendienteConSuscripcionEnProveedor(prestador);
    const { token } = simulador().emitirCobro(idExterna, { monto: 100, periodoInicio: new Date() });

    await confirmacion(token);
    await confirmacion(token);

    expect((await suscripcionDe(prestador.id)).estado).toBe("PENDIENTE");
    expect((await miPlan(prestador.token)).body.plan.codigo).toBe("GRATUITO");
    const pagos = await prisma.pago.findMany();
    expect(pagos).toHaveLength(1);
    expect(pagos[0]).toMatchObject({ estado: "MONTO_NO_COINCIDE", monto: 100 });
    const incidentes = await prisma.incidentePago.findMany();
    expect(incidentes).toHaveLength(1);
    expect(incidentes[0]?.tipo).toBe("MONTO_NO_COINCIDE");
    expect(incidentes[0]?.detalle).toMatch(new RegExp(`100 CLP y el plan Premium cuesta ${precioPremium} CLP`));
    expect(bandeja().paraDireccion(admin.correo).filter((correo) => /monto distinto/.test(correo.asunto))).toHaveLength(1);
  });

  it("UNA CONFIRMACIÓN PARA UNA SUSCRIPCIÓN DE OTRO USUARIO: rechazada y registrada", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const a = await crearPrestador();
    const b = await crearPrestador();
    await pendienteConSuscripcionEnProveedor(a);
    const idExternaB = await pendienteConSuscripcionEnProveedor(b);
    // Un cobro de la suscripción de B, que Flow informa como pagado por A.
    const { cobro } = simulador().emitirCobro(idExternaB, { periodoInicio: new Date() });
    const token = simulador().avisoDeCobro(idExternaB, cobro.idCobroExterno, a.correo);

    await confirmacion(token);

    expect((await suscripcionDe(a.id)).estado).toBe("PENDIENTE");
    expect((await suscripcionDe(b.id)).estado).toBe("PENDIENTE");
    expect(await prisma.pago.count()).toBe(0);
    const incidentes = await prisma.incidentePago.findMany();
    expect(incidentes.map((incidente) => incidente.tipo)).toEqual(["SUSCRIPCION_AJENA"]);
    expect(bandeja().paraDireccion(admin.correo).some((correo) => /suscripción ajena/.test(correo.asunto))).toBe(true);
  });

  it("un pago real que no es de ninguna suscripción: incidente SUSCRIPCION_INEXISTENTE, nada activado", async () => {
    await crearUsuario("ADMINISTRADOR");
    const token = simulador().pagoSuelto({ correo: "nadie@ejemplo.cl", monto: precioPremium });

    await confirmacion(token);
    await confirmacion(token);

    const incidentes = await prisma.incidentePago.findMany();
    expect(incidentes.map((incidente) => incidente.tipo)).toEqual(["SUSCRIPCION_INEXISTENTE"]);
    expect(await prisma.suscripcion.count()).toBe(0);
  });

  it("no lee usuario ni plan del cuerpo: campos extra se ignoran", async () => {
    const prestador = await crearPrestador();
    const otro = await crearPrestador();
    const idExterna = await pendienteConSuscripcionEnProveedor(prestador);
    const { token } = simulador().emitirCobro(idExterna, { periodoInicio: new Date() });

    await request(app)
      .post(`/pagos/notificaciones/confirmacion?firma=${firmaDe("confirmacion")}`)
      .type("form")
      .send({ token, usuarioId: otro.id, plan: "PREMIUM", amount: "1", status: "2" });

    expect((await suscripcionDe(prestador.id)).estado).toBe("ACTIVA");
    expect(await prisma.suscripcion.count({ where: { usuarioId: otro.id } })).toBe(0);
    expect((await prisma.pago.findFirstOrThrow()).monto).toBe(precioPremium);
  });
});

describe("Caducidad, gracia, cancelación y vencimiento", () => {
  it("UNA SUSCRIPCIÓN PENDIENTE ABANDONADA CADUCA SIN DEJAR PREMIUM", async () => {
    const prestador = await crearPrestador();
    const idExterna = await pendienteConSuscripcionEnProveedor(prestador);
    const pendiente = await suscripcionDe(prestador.id);
    // Pasó el plazo sin pago.
    await prisma.suscripcion.update({ where: { id: pendiente.id }, data: { caducaEn: new Date(Date.now() - 60_000) } });
    expect((await miPlan(prestador.token)).body.contratacionPendiente).toBe(false);

    const resultado = await reconciliar();

    expect(resultado.caducadas).toBe(1);
    const caducada = await prisma.suscripcion.findUniqueOrThrow({ where: { id: pendiente.id } });
    expect(caducada.estado).toBe("CADUCADA");
    expect(await prisma.eventoSuscripcion.count({ where: { suscripcionId: pendiente.id, tipo: "CADUCIDAD" } })).toBe(1);
    // Se canceló también en el proveedor, de inmediato: nadie le cobrará después.
    expect(simulador().cancelaciones).toEqual([{ idSuscripcionExterna: idExterna, cuando: "ahora" }]);
    expect((await miPlan(prestador.token)).body.plan.codigo).toBe("GRATUITO");
    // Y puede volver a contratar.
    expect((await contratar(prestador.token)).status).toBe(201);
  });

  it("una pendiente que caducó sin llegar a crearse en el proveedor también caduca", async () => {
    const prestador = await crearPrestador();
    await contratar(prestador.token);
    const pendiente = await suscripcionDe(prestador.id);
    await prisma.suscripcion.update({ where: { id: pendiente.id }, data: { caducaEn: new Date(Date.now() - 60_000) } });

    await reconciliar();

    expect((await prisma.suscripcion.findUniqueOrThrow({ where: { id: pendiente.id } })).estado).toBe("CADUCADA");
    expect(simulador().cancelaciones).toEqual([]);
  });

  it("UN COBRO FALLIDO DEJA LA SUSCRIPCIÓN EN GRACIA, NO CANCELADA, con aviso por correo", async () => {
    const { prestador, idExterna, suscripcion } = await premiumPagado();
    const { token } = simulador().emitirCobro(idExterna, { estado: "IMPAGO", conError: true });

    await confirmacion(token);

    const enGracia = await suscripcionDe(prestador.id);
    expect(enGracia.estado).toBe("EN_GRACIA");
    expect(enGracia.termino.getTime()).toBe((suscripcion.pagadoHasta?.getTime() ?? 0) + DIAS_GRACIA * DIA_MS);
    // Conserva el premium.
    expect((await miPlan(prestador.token)).body.plan.codigo).toBe("PREMIUM");
    expect(simulador().cancelaciones).toEqual([]);
    expect(bandeja().ultimoPara(prestador.correo)?.asunto).toMatch(/No pudimos cobrar la renovación/);

    // Si el reintento de Flow se cobra, vuelve a ACTIVA.
    const suscripcionExterna = simulador().verSuscripcion(idExterna);
    const fallido = suscripcionExterna?.cobros.at(-1);
    if (!fallido) throw new Error("falta el cobro");
    fallido.estado = "PAGADO";
    fallido.ordenExterna = "ord_reintento";
    await reconciliar();
    expect((await suscripcionDe(prestador.id)).estado).toBe("ACTIVA");
  });

  it("CANCELAR MANTIENE EL PREMIUM HASTA LA FECHA PAGADA", async () => {
    const { prestador, idExterna, suscripcion } = await premiumPagado();

    const respuesta = await cancelar(prestador.token);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.hasta).toBe(suscripcion.pagadoHasta?.toISOString());
    // En Flow, al final del período: no se cobra más, pero lo pagado se respeta.
    expect(simulador().cancelaciones).toEqual([{ idSuscripcionExterna: idExterna, cuando: "al_final_del_periodo" }]);
    const cancelada = await suscripcionDe(prestador.id);
    expect(cancelada.estado).toBe("ACTIVA");
    expect(cancelada.termino.toISOString()).toBe(suscripcion.pagadoHasta?.toISOString());
    const plan = (await miPlan(prestador.token)).body;
    expect(plan.plan.codigo).toBe("PREMIUM");
    expect(plan.suscripcion.seRenueva).toBe(false);
    expect(bandeja().ultimoPara(prestador.correo)?.cuerpo).toMatch(/Mantienes el plan Premium hasta el/);
    // Cancelar dos veces: no hay nada más que cancelar.
    expect((await cancelar(prestador.token)).body.error.codigo).toBe("YA_CANCELADA");

    // Llega la fecha pagada: termina.
    await prisma.suscripcion.update({ where: { id: cancelada.id }, data: { inicio: new Date(Date.now() - 40 * DIA_MS), termino: new Date(Date.now() - 1000) } });
    expect((await miPlan(prestador.token)).body.plan.codigo).toBe("GRATUITO");
    expect((await suscripcionDe(prestador.id)).estado).toBe("VENCIDA");
  });

  it("una suscripción manual no se cancela desde «Mi plan» (no se renueva)", async () => {
    const prestador = await crearPrestador();
    const premium = await prisma.plan.findUniqueOrThrow({ where: { codigo: "PREMIUM" } });
    await prisma.suscripcion.create({
      data: { usuarioId: prestador.id, planId: premium.id, estado: "ACTIVA", origen: "MANUAL", inicio: new Date(), termino: new Date(Date.now() + 30 * DIA_MS) },
    });
    const respuesta = await cancelar(prestador.token);
    expect(respuesta.status).toBe(409);
    expect(respuesta.body.error.codigo).toBe("SUSCRIPCION_MANUAL");
  });

  it("AL VENCER, LOS SERVICIOS EXISTENTES SIGUEN VISIBLES; solo sale de destacados", async () => {
    const { prestador, suscripcion } = await premiumPagado();
    const categoria = await prisma.categoria.findUniqueOrThrow({ where: { slug: "gasfiteria" } });
    const ids: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const servicio = await prisma.servicio.create({
        data: { prestadorId: prestador.perfilId, categoriaId: categoria.id, titulo: `Gasfitería ${i + 1}`, descripcion: "Trabajo de gasfitería a domicilio, con garantía.", estado: "PUBLICADO" },
      });
      ids.push(servicio.id);
    }
    const idsDestacados = async () => ((await request(app).get("/servicios/destacados")).body.destacados as { id: string }[]).map((s) => s.id);
    expect((await idsDestacados()).length).toBeGreaterThan(0);

    // Vence (sin renovación) y se cierra al consultar.
    await prisma.suscripcion.update({ where: { id: suscripcion.id }, data: { inicio: new Date(Date.now() - 40 * DIA_MS), termino: new Date(Date.now() - 1000) } });
    expect((await miPlan(prestador.token)).body.plan.codigo).toBe("GRATUITO");

    const visibles = ((await request(app).get("/servicios")).body.resultados as { id: string }[]).map((s) => s.id);
    expect(visibles.sort()).toEqual([...ids].sort());
    expect(await prisma.servicio.count({ where: { id: { in: ids }, estado: "PUBLICADO" } })).toBe(4);
    expect(await idsDestacados()).toEqual([]);
    // Y no puede publicar uno nuevo por sobre el límite del gratuito.
    const nuevo = await request(app)
      .post("/servicios")
      .set("Authorization", `Bearer ${prestador.token}`)
      .send({
        categoria: "gasfiteria",
        titulo: "Destape de cañerías",
        descripcion: "Reparación de calefont, filtraciones y destapes en toda la comuna.",
        precioDesde: 25000,
        precioHasta: 60000,
        unidadPrecio: "POR_SERVICIO",
        estado: "PUBLICADO",
      });
    expect(nuevo.status).toBe(409);
    expect(nuevo.body.error.codigo).toBe("LIMITE_DE_PLAN");
  });

  it("la activación manual del administrador sigue funcionando, con origen MANUAL", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const prestador = await crearPrestador();
    const respuesta = await request(app)
      .post("/admin/suscripciones")
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ correo: prestador.correo, meses: 1, motivo: "Convenio con la municipalidad" });
    expect(respuesta.status).toBe(201);
    expect((await suscripcionDe(prestador.id)).origen).toBe("MANUAL");
  });

  it("el administrador no activa a mano sobre una contratación en curso", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const prestador = await crearPrestador();
    await contratar(prestador.token);
    const respuesta = await request(app)
      .post("/admin/suscripciones")
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ correo: prestador.correo, meses: 1, motivo: "Convenio con la municipalidad" });
    expect(respuesta.status).toBe(409);
  });

  it("el administrador que cancela una de la pasarela la cancela también en Flow, de inmediato", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const { idExterna, suscripcion } = await premiumPagado();
    const respuesta = await request(app)
      .post(`/admin/suscripciones/${suscripcion.id}/cancelar`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ motivo: "Solicitud de retracto dentro de plazo" });
    expect(respuesta.status).toBe(200);
    expect(simulador().cancelaciones).toEqual([{ idSuscripcionExterna: idExterna, cuando: "ahora" }]);
  });
});

describe("Reconciliación", () => {
  it("aplica un pago cuyo aviso se perdió, y ES IDEMPOTENTE: correrla de nuevo no cambia nada", async () => {
    const prestador = await crearPrestador();
    const idExterna = await pendienteConSuscripcionEnProveedor(prestador);
    // Flow cobró, pero el aviso nunca llegó (la API dormía).
    simulador().emitirCobro(idExterna, { periodoInicio: new Date() });

    const primera = await reconciliar();
    const despuesDeLaPrimera = await suscripcionDe(prestador.id);
    const segunda = await reconciliar();
    const despuesDeLaSegunda = await suscripcionDe(prestador.id);

    expect(primera).toMatchObject({ revisadas: 1, activas: 1, errores: 0 });
    expect(segunda).toMatchObject({ revisadas: 1, activas: 1, errores: 0 });
    expect(despuesDeLaPrimera.estado).toBe("ACTIVA");
    expect(despuesDeLaSegunda.termino.toISOString()).toBe(despuesDeLaPrimera.termino.toISOString());
    expect(despuesDeLaSegunda.actualizadoEn.toISOString()).toBe(despuesDeLaPrimera.actualizadoEn.toISOString());
    expect(await prisma.pago.count()).toBe(1);
    expect(bandeja().paraDireccion(prestador.correo).filter((correo) => /está activo/.test(correo.asunto))).toHaveLength(1);

    // Y si el aviso llega tarde, después de la reconciliación, tampoco duplica.
    const cobro = simulador().verSuscripcion(idExterna)?.cobros[0];
    await confirmacion(simulador().avisoDeCobro(idExterna, cobro?.idCobroExterno ?? ""));
    expect(await prisma.pago.count()).toBe(1);
  });

  it("si el retorno del navegador se perdió, crea la suscripción en el proveedor y aplica el pago", async () => {
    const prestador = await crearPrestador();
    await contratar(prestador.token); // La tarjeta se registra, pero el navegador nunca vuelve.

    await reconciliar();

    const suscripcion = await suscripcionDe(prestador.id);
    expect(suscripcion.estado).toBe("ACTIVA");
    expect(suscripcion.idSuscripcionExterna).toMatch(/^sus_sim_/);
  });

  it("un pago que llega tarde reabre la suscripción que se había cerrado al vencer", async () => {
    const { prestador, idExterna, suscripcion } = await premiumPagado();
    await prisma.suscripcion.update({ where: { id: suscripcion.id }, data: { inicio: new Date(Date.now() - 40 * DIA_MS), termino: new Date(Date.now() - 1000) } });
    expect((await miPlan(prestador.token)).body.plan.codigo).toBe("GRATUITO");
    simulador().emitirCobro(idExterna, { periodoInicio: new Date() });

    await reconciliar();

    expect((await suscripcionDe(prestador.id)).estado).toBe("ACTIVA");
    expect((await miPlan(prestador.token)).body.plan.codigo).toBe("PREMIUM");
  });

  it("si el proveedor falla con una suscripción, la cuenta como error y sigue con las demás", async () => {
    const a = await crearPrestador();
    const b = await crearPrestador();
    const idA = await pendienteConSuscripcionEnProveedor(a);
    const idB = await pendienteConSuscripcionEnProveedor(b);
    simulador().emitirCobro(idA, { periodoInicio: new Date() });
    simulador().emitirCobro(idB, { periodoInicio: new Date() });
    simulador().fallarProximaLlamada();

    const resultado = await reconciliar();

    expect(resultado.errores).toBe(1);
    expect(resultado.activas).toBe(1);
    // La siguiente corrida completa la que faltó.
    await reconciliar();
    expect((await suscripcionDe(a.id)).estado).toBe("ACTIVA");
    expect((await suscripcionDe(b.id)).estado).toBe("ACTIVA");
  });

  it("avisa una vez antes del vencimiento de un plan que no se renueva", async () => {
    const { prestador } = await premiumPagado();
    await cancelar(prestador.token);
    const suscripcion = await suscripcionDe(prestador.id);
    await prisma.suscripcion.update({ where: { id: suscripcion.id }, data: { termino: new Date(Date.now() + 2 * DIA_MS) } });

    await reconciliar();
    await reconciliar();

    expect(bandeja().paraDireccion(prestador.correo).filter((correo) => /termina el/.test(correo.asunto))).toHaveLength(1);
  });
});

describe("Panel de administración", () => {
  it("lista los pagos con su estado y los incidentes; solo para administradores", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const { prestador } = await premiumPagado();
    const token = simulador().pagoSuelto({ correo: "nadie@ejemplo.cl", monto: 1 });
    await confirmacion(token);

    const respuesta = await request(app).get("/admin/pagos").set("Authorization", `Bearer ${admin.token}`);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.pagos).toHaveLength(1);
    expect(respuesta.body.pagos[0]).toMatchObject({ estado: "APROBADO", monto: precioPremium, prestador: { correo: prestador.correo } });
    expect(respuesta.body.incidentes.map((incidente: { tipo: string }) => incidente.tipo)).toEqual(["SUSCRIPCION_INEXISTENTE"]);
    expect((await request(app).get("/admin/pagos").set("Authorization", `Bearer ${prestador.token}`)).status).toBe(403);
  });
});
