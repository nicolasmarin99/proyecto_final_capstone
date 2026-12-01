import { Algorithm, hash } from "@node-rs/argon2";
import { partesHoraChile } from "@localcl/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app.js";
import { prisma } from "../../src/db.js";
import type { Rol } from "../../src/generated/prisma/client.js";
import { cargarMaestros } from "../../src/maestros/cargarMaestros.js";
import { enviarRecordatorios } from "../../src/modules/citas/citas.service.js";
import { bandeja } from "../bandeja.js";
import { TERMINOS_ACEPTADOS } from "../terminos.js";

const CONTRASENA = "contrasena-segura-123";
const DIA_MS = 24 * 60 * 60 * 1000;

async function vaciar() {
  await prisma.$executeRaw`TRUNCATE usuarios CASCADE`;
}

beforeAll(async () => {
  await cargarMaestros(prisma);
});
beforeEach(async () => {
  await vaciar();
  bandeja().vaciar();
});
afterAll(vaciar);

let secuencia = 0;

async function crearUsuario(rol: Rol, nombre?: string) {
  secuencia += 1;
  const correo = `agenda${secuencia}@ejemplo.cl`;
  const usuario = await prisma.usuario.create({
    data: {
      ...TERMINOS_ACEPTADOS,
      correo,
      nombre: nombre ?? `Persona${secuencia} Apellido Segundo`,
      rol,
      rut: rol === "PRESTADOR" ? `${22000000 + secuencia}-K` : null,
      rutVerificado: rol === "PRESTADOR",
      correoVerificado: true,
      hashContrasena: await hash(CONTRASENA, { algorithm: Algorithm.Argon2id }),
    },
  });
  const login = await request(app).post("/auth/login").send({ correo, contrasena: CONTRASENA });
  expect(login.status).toBe(200);
  return { ...usuario, token: String(login.body.accessToken) };
}

const crearCliente = (nombre?: string) => crearUsuario("CLIENTE", nombre);

async function nuevoServicio(prestadorId: string, titulo: string) {
  const categoria = await prisma.categoria.findUniqueOrThrow({ where: { slug: "gasfiteria" } });
  const servicio = await prisma.servicio.create({
    data: { prestadorId, categoriaId: categoria.id, titulo, descripcion: "Trabajo a domicilio con garantía.", estado: "PUBLICADO" },
  });
  return servicio.id;
}

/** Prestador con perfil y un servicio publicado (visible). */
async function crearPrestador(nombre = "Pedro Soto Rivas") {
  const usuario = await crearUsuario("PRESTADOR", nombre);
  const perfil = await prisma.perfilPrestador.create({ data: { usuarioId: usuario.id, comunaId: 13101, telefono: "+56912345678" } });
  return { ...usuario, perfilId: perfil.id, servicioId: await nuevoServicio(perfil.id, "Mantención de calefont") };
}

async function contactar(clienteId: string, prestador: { perfilId: string; servicioId: string }) {
  return prisma.contacto.create({ data: { clienteId, prestadorId: prestador.perfilId, servicioId: prestador.servicioId, canal: "WHATSAPP" } });
}

/** «AAAA-MM-DD» de hoy en Chile, corrido `dias` días. */
function diaChile(dias: number): string {
  const hoy = partesHoraChile(new Date()).fecha;
  return new Date(new Date(`${hoy}T00:00:00Z`).getTime() + dias * DIA_MS).toISOString().slice(0, 10);
}

/** La próxima vez (a más de 20 días) que es `mes`/`dia`: siempre futura y dentro del año permitido. */
function proximaFecha(mes: number, dia: number): string {
  const desde = new Date(Date.now() + 20 * DIA_MS);
  let anio = desde.getUTCFullYear();
  if (new Date(Date.UTC(anio, mes - 1, dia)) < desde) anio += 1;
  return `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

const conSesion = (token: string | null) => ({
  get: (ruta: string) => (token ? request(app).get(ruta).set("Authorization", `Bearer ${token}`) : request(app).get(ruta)),
  post: (ruta: string, cuerpo: object = {}) =>
    token ? request(app).post(ruta).set("Authorization", `Bearer ${token}`).send(cuerpo) : request(app).post(ruta).send(cuerpo),
});

function proponer(token: string | null, cuerpo: object) {
  return conSesion(token).post("/citas", cuerpo);
}

/** Cliente con contacto que propone una cita para mañana a las 10:00 (hora de Chile). */
async function escenario(opciones: { fecha?: string; hora?: string; duracionMinutos?: number } = {}) {
  const prestador = await crearPrestador();
  const cliente = await crearCliente("Camila Torres Vidal");
  await contactar(cliente.id, prestador);
  const respuesta = await proponer(cliente.token, {
    servicioId: prestador.servicioId,
    fecha: opciones.fecha ?? diaChile(1),
    hora: opciones.hora ?? "10:00",
    ...(opciones.duracionMinutos ? { duracionMinutos: opciones.duracionMinutos } : {}),
  });
  expect(respuesta.status).toBe(201);
  return { prestador, cliente, id: String(respuesta.body.cita.id) };
}

/** Una cita escrita directo en la base, con fechas a elección (para las que ya pasaron). */
async function citaEnLaBase(datos: {
  clienteId: string;
  prestador: { perfilId: string; servicioId: string };
  estado: "PROPUESTA" | "CONFIRMADA";
  inicio: Date;
  creadoEn: Date;
}) {
  return prisma.cita.create({
    data: {
      clienteId: datos.clienteId,
      prestadorId: datos.prestador.perfilId,
      servicioId: datos.prestador.servicioId,
      inicio: datos.inicio,
      estado: datos.estado,
      propuestaPor: "CLIENTE",
      respondidaEn: datos.estado === "CONFIRMADA" ? datos.creadoEn : null,
      creadoEn: datos.creadoEn,
    },
  });
}

describe("Proponer una cita", () => {
  it("un cliente con contacto propone: queda PROPUESTA, él figura como proponente y el prestador recibe un correo", async () => {
    const { prestador, cliente, id } = await escenario();

    const fila = await prisma.cita.findUniqueOrThrow({ where: { id } });
    expect(fila).toMatchObject({ estado: "PROPUESTA", propuestaPor: "CLIENTE", clienteId: cliente.id, prestadorId: prestador.perfilId, respondidaEn: null });
    const correo = bandeja().ultimoPara(prestador.correo);
    expect(correo?.asunto).toBe("Camila registró una cita contigo en LocalCL");
    expect(correo?.cuerpo).toContain("Mantención de calefont");
    expect(correo?.cuerpo).toContain("10:00");
    expect(correo?.cuerpo).toContain(`/agenda?cita=${id}`);
    // Del cliente solo va el nombre de pila: ni el apellido ni su correo.
    expect(correo?.cuerpo).not.toContain("Torres");
    expect(correo?.cuerpo).not.toContain(cliente.correo);
  });

  it("la respuesta indica que la propuso él y que no puede responderla", async () => {
    const prestador = await crearPrestador();
    const cliente = await crearCliente();
    await contactar(cliente.id, prestador);

    const respuesta = await proponer(cliente.token, { servicioId: prestador.servicioId, fecha: diaChile(2), hora: "15:30", duracionMinutos: 90, nota: "Llevar escalera." });

    expect(respuesta.body.cita).toMatchObject({
      estado: "PROPUESTA",
      miParte: "CLIENTE",
      propuestaPorMi: true,
      puedoResponder: false,
      duracionMinutos: 90,
      nota: "Llevar escalera.",
      otraParte: { nombre: "Pedro Soto Rivas" },
    });
  });

  it("el prestador propone a una persona que lo contactó: queda como proponente el prestador", async () => {
    const prestador = await crearPrestador();
    const cliente = await crearCliente("Matías Fuentes");
    await contactar(cliente.id, prestador);

    const respuesta = await proponer(prestador.token, { servicioId: prestador.servicioId, clienteId: cliente.id, fecha: diaChile(3), hora: "09:00" });

    expect(respuesta.status).toBe(201);
    expect(respuesta.body.cita).toMatchObject({ miParte: "PRESTADOR", propuestaPorMi: true, otraParte: { nombre: "Matías" } });
    expect(bandeja().ultimoPara(cliente.correo)?.asunto).toBe("Pedro Soto Rivas registró una cita contigo en LocalCL");
  });

  it("sin contacto registrado con ese prestador: rechazado, en las dos direcciones", async () => {
    const prestador = await crearPrestador();
    const cliente = await crearCliente();

    const delCliente = await proponer(cliente.token, { servicioId: prestador.servicioId, fecha: diaChile(1), hora: "10:00" });
    const delPrestador = await proponer(prestador.token, { servicioId: prestador.servicioId, clienteId: cliente.id, fecha: diaChile(1), hora: "10:00" });

    expect(delCliente.status).toBe(403);
    expect(delCliente.body.error.codigo).toBe("SIN_CONTACTO");
    expect(delPrestador.status).toBe(403);
    expect(await prisma.cita.count()).toBe(0);
  });

  it("un prestador no agenda consigo mismo", async () => {
    const prestador = await crearPrestador();
    await contactar(prestador.id, prestador);

    const respuesta = await proponer(prestador.token, { servicioId: prestador.servicioId, clienteId: prestador.id, fecha: diaChile(1), hora: "10:00" });

    expect(respuesta.status).toBe(403);
    expect(respuesta.body.error.codigo).toBe("AUTOAGENDA");
  });

  it("un cliente no puede agendar a nombre de otra persona: el clienteId del cuerpo no cuenta", async () => {
    const prestador = await crearPrestador();
    const cliente = await crearCliente();
    const otro = await crearCliente();
    await contactar(cliente.id, prestador);
    await contactar(otro.id, prestador);

    const respuesta = await proponer(cliente.token, { servicioId: prestador.servicioId, clienteId: otro.id, fecha: diaChile(1), hora: "10:00" });

    expect(respuesta.status).toBe(201);
    expect((await prisma.cita.findUniqueOrThrow({ where: { id: respuesta.body.cita.id } })).clienteId).toBe(cliente.id);
  });

  it("sin sesión: 401 en todas las rutas", async () => {
    const sin = conSesion(null);
    expect((await sin.get("/citas")).status).toBe(401);
    expect((await sin.post("/citas", { servicioId: "x", fecha: diaChile(1), hora: "10:00" })).status).toBe(401);
    expect((await sin.get("/citas/x")).status).toBe(401);
    expect((await sin.post("/citas/x/confirmar")).status).toBe(401);
    expect((await sin.post("/citas/x/rechazar")).status).toBe(401);
    expect((await sin.post("/citas/x/cancelar", { motivo: "Ya no puedo ir." })).status).toBe(401);
    expect((await sin.get("/citas/contactos")).status).toBe(401);
  });

  it("fecha en el pasado: 400, y la base también la rechaza (CHECK citas_fecha_futura_al_crearse)", async () => {
    const prestador = await crearPrestador();
    const cliente = await crearCliente();
    await contactar(cliente.id, prestador);

    const ayer = await proponer(cliente.token, { servicioId: prestador.servicioId, fecha: diaChile(-1), hora: "10:00" });

    expect(ayer.status).toBe(400);
    expect(ayer.body.error.detalles).toEqual([{ campo: "fecha", mensaje: "La fecha y hora de la cita ya pasaron." }]);
    await expect(
      prisma.cita.create({
        data: {
          clienteId: cliente.id,
          prestadorId: prestador.perfilId,
          servicioId: prestador.servicioId,
          inicio: new Date(Date.now() - DIA_MS),
          propuestaPor: "CLIENTE",
        },
      }),
    ).rejects.toThrow("citas_fecha_futura_al_crearse");
  });

  it("una sola propuesta abierta por pareja: la segunda es 409, y la base tampoco la acepta", async () => {
    const { prestador, cliente } = await escenario();

    const segunda = await proponer(cliente.token, { servicioId: prestador.servicioId, fecha: diaChile(5), hora: "10:00" });
    const delPrestador = await proponer(prestador.token, { servicioId: prestador.servicioId, clienteId: cliente.id, fecha: diaChile(6), hora: "10:00" });

    expect(segunda.status).toBe(409);
    expect(segunda.body.error.codigo).toBe("PROPUESTA_ABIERTA");
    expect(delPrestador.status).toBe(409);
    await expect(
      prisma.cita.create({
        data: { clienteId: cliente.id, prestadorId: prestador.perfilId, servicioId: prestador.servicioId, inicio: new Date(Date.now() + 9 * DIA_MS), propuestaPor: "CLIENTE" },
      }),
    ).rejects.toThrow();
    expect(await prisma.cita.count({ where: { estado: "PROPUESTA" } })).toBe(1);
  });
});

describe("Responder una propuesta", () => {
  it("quien propuso no puede confirmar ni rechazar su propia cita", async () => {
    const { cliente, id } = await escenario();

    const confirmar = await conSesion(cliente.token).post(`/citas/${id}/confirmar`);
    const rechazar = await conSesion(cliente.token).post(`/citas/${id}/rechazar`);

    expect(confirmar.status).toBe(403);
    expect(confirmar.body.error.codigo).toBe("PROPUESTA_PROPIA");
    expect(rechazar.status).toBe(403);
    expect((await prisma.cita.findUniqueOrThrow({ where: { id } })).estado).toBe("PROPUESTA");
  });

  it("el otro confirma: pasa a CONFIRMADA y quien propuso recibe un correo", async () => {
    const { prestador, cliente, id } = await escenario();
    bandeja().vaciar();

    const respuesta = await conSesion(prestador.token).post(`/citas/${id}/confirmar`);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.cita).toMatchObject({ estado: "CONFIRMADA", puedoResponder: false, puedoCancelar: true });
    expect((await prisma.cita.findUniqueOrThrow({ where: { id } })).respondidaEn).not.toBeNull();
    expect(bandeja().ultimoPara(cliente.correo)?.asunto).toMatch(/^Pedro Soto Rivas confirmó la cita del /);
    // Confirmar dos veces no hace nada: ya no espera respuesta.
    expect((await conSesion(prestador.token).post(`/citas/${id}/confirmar`)).status).toBe(409);
  });

  it("el otro rechaza: la cita se cierra, no queda ninguna propuesta abierta y se puede volver a proponer", async () => {
    const { prestador, cliente, id } = await escenario();

    const respuesta = await conSesion(prestador.token).post(`/citas/${id}/rechazar`, { motivo: "Ese día no alcanzo." });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.cita).toMatchObject({ estado: "RECHAZADA", motivoRechazo: "Ese día no alcanzo.", puedoResponder: false, puedoCancelar: false });
    expect(await prisma.cita.count({ where: { estado: "PROPUESTA" } })).toBe(0);
    expect(bandeja().ultimoPara(cliente.correo)?.cuerpo).toContain("Ese día no alcanzo.");
    // Sin contrapropuesta: se acuerda otra fecha por WhatsApp y se propone de nuevo, como cita nueva.
    const nueva = await proponer(cliente.token, { servicioId: prestador.servicioId, fecha: diaChile(4), hora: "11:00" });
    expect(nueva.status).toBe(201);
    expect(nueva.body.cita.id).not.toBe(id);
  });

  it("rechazar sin motivo también vale", async () => {
    const { prestador, id } = await escenario();

    const respuesta = await conSesion(prestador.token).post(`/citas/${id}/rechazar`);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.cita).toMatchObject({ estado: "RECHAZADA", motivoRechazo: null });
  });
});

describe("Cancelar una cita confirmada", () => {
  async function confirmada() {
    const datos = await escenario();
    expect((await conSesion(datos.prestador.token).post(`/citas/${datos.id}/confirmar`)).status).toBe(200);
    bandeja().vaciar();
    return datos;
  }

  it("sin motivo: rechazado, y la base exige el motivo de una CANCELADA", async () => {
    const { cliente, id } = await confirmada();

    for (const cuerpo of [{}, { motivo: "" }, { motivo: "  no " }]) {
      expect((await conSesion(cliente.token).post(`/citas/${id}/cancelar`, cuerpo)).status).toBe(400);
    }
    expect((await prisma.cita.findUniqueOrThrow({ where: { id } })).estado).toBe("CONFIRMADA");
    await expect(prisma.cita.update({ where: { id }, data: { estado: "CANCELADA", canceladaPor: "CLIENTE", canceladaEn: new Date() } })).rejects.toThrow(
      "citas_cancelada_con_motivo",
    );
  });

  it("con motivo: queda registrado quién canceló y cuándo, y la otra parte recibe el motivo", async () => {
    const { prestador, cliente, id } = await confirmada();
    const antes = Date.now();

    const respuesta = await conSesion(cliente.token).post(`/citas/${id}/cancelar`, { motivo: "Se resolvió el problema solo." });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.cita.cancelacion).toMatchObject({ porMi: true, motivo: "Se resolvió el problema solo." });
    const fila = await prisma.cita.findUniqueOrThrow({ where: { id } });
    expect(fila).toMatchObject({ estado: "CANCELADA", canceladaPor: "CLIENTE", motivoCancelacion: "Se resolvió el problema solo." });
    expect(fila.canceladaEn!.getTime()).toBeGreaterThanOrEqual(antes - 1000);
    expect(bandeja().ultimoPara(prestador.correo)?.cuerpo).toContain("Motivo: Se resolvió el problema solo.");
    // Definitivo: no se vuelve a cancelar ni a confirmar.
    expect((await conSesion(prestador.token).post(`/citas/${id}/cancelar`, { motivo: "Otra vez, por si acaso." })).status).toBe(409);
    expect((await conSesion(prestador.token).post(`/citas/${id}/confirmar`)).status).toBe(409);
  });

  it("una propuesta todavía no confirmada no se cancela: se rechaza", async () => {
    const { cliente, id } = await escenario();

    expect((await conSesion(cliente.token).post(`/citas/${id}/cancelar`, { motivo: "Me equivoqué de fecha." })).status).toBe(409);
  });
});

describe("Privacidad: un tercero no ve ni toca la cita", () => {
  it("cualquier cuenta ajena recibe 403 al consultarla, confirmarla, rechazarla o cancelarla", async () => {
    const { prestador, id } = await escenario();
    const otroCliente = await crearCliente();
    const otroPrestador = await crearPrestador("Carolina Muñoz");

    for (const ajeno of [otroCliente, otroPrestador]) {
      const como = conSesion(ajeno.token);
      for (const respuesta of [
        await como.get(`/citas/${id}`),
        await como.post(`/citas/${id}/confirmar`),
        await como.post(`/citas/${id}/rechazar`),
        await como.post(`/citas/${id}/cancelar`, { motivo: "No es mía, pero lo intento." }),
      ]) {
        expect(respuesta.status).toBe(403);
        expect(respuesta.body.error.codigo).toBe("CITA_AJENA");
        expect(JSON.stringify(respuesta.body)).not.toContain("Mantención de calefont");
      }
      expect((await como.get("/citas")).body.citas).toEqual([]);
    }
    expect((await prisma.cita.findUniqueOrThrow({ where: { id } })).estado).toBe("PROPUESTA");
    // El dueño de la cita sí la ve.
    expect((await conSesion(prestador.token).get(`/citas/${id}`)).status).toBe(200);
  });

  it("un id que no existe: 404", async () => {
    const cliente = await crearCliente();
    expect((await conSesion(cliente.token).get("/citas/no-existe")).status).toBe(404);
  });
});

describe("Las que ya pasaron se cierran al consultar, sin proceso programado", () => {
  it("una CONFIRMADA cuya hora pasó aparece como REALIZADA, y una PROPUESTA sin respuesta como VENCIDA", async () => {
    const prestador = await crearPrestador();
    const cliente = await crearCliente();
    await contactar(cliente.id, prestador);
    const haceUnaSemana = new Date(Date.now() - 7 * DIA_MS);
    const confirmada = await citaEnLaBase({ clienteId: cliente.id, prestador, estado: "CONFIRMADA", inicio: new Date(Date.now() - 2 * DIA_MS), creadoEn: haceUnaSemana });
    const propuesta = await citaEnLaBase({ clienteId: cliente.id, prestador, estado: "PROPUESTA", inicio: new Date(Date.now() - 60 * 60 * 1000), creadoEn: haceUnaSemana });

    const respuesta = await conSesion(cliente.token).get("/citas");

    const estados = Object.fromEntries((respuesta.body.citas as { id: string; estado: string }[]).map((cita) => [cita.id, cita.estado]));
    expect(estados).toEqual({ [confirmada.id]: "REALIZADA", [propuesta.id]: "VENCIDA" });
    // Quedó así en la base: el cierre se guarda, no solo se muestra.
    expect((await prisma.cita.findUniqueOrThrow({ where: { id: confirmada.id } })).estado).toBe("REALIZADA");
    // Una vencida ya no se confirma, y deja libre a la pareja para proponer otra.
    expect((await conSesion(prestador.token).post(`/citas/${propuesta.id}/confirmar`)).status).toBe(409);
    expect((await proponer(cliente.token, { servicioId: prestador.servicioId, fecha: diaChile(2), hora: "10:00" })).status).toBe(201);
  });

  it("una CONFIRMADA con duración sigue siendo CONFIRMADA mientras no termina", async () => {
    const prestador = await crearPrestador();
    const cliente = await crearCliente();
    await contactar(cliente.id, prestador);
    const cita = await prisma.cita.create({
      data: {
        clienteId: cliente.id,
        prestadorId: prestador.perfilId,
        servicioId: prestador.servicioId,
        inicio: new Date(Date.now() - 30 * 60 * 1000),
        duracionMinutos: 120,
        estado: "CONFIRMADA",
        propuestaPor: "CLIENTE",
        respondidaEn: new Date(Date.now() - DIA_MS),
        creadoEn: new Date(Date.now() - 2 * DIA_MS),
      },
    });

    const respuesta = await conSesion(cliente.token).get(`/citas/${cita.id}`);

    expect(respuesta.body.cita.estado).toBe("CONFIRMADA");
  });
});

describe("Choques de horario", () => {
  it("si quien confirma ya tiene otra cita confirmada que se superpone, se le muestra antes, pero puede confirmar igual", async () => {
    const prestador = await crearPrestador();
    const camila = await crearCliente("Camila Torres");
    const matias = await crearCliente("Matías Fuentes");
    await contactar(camila.id, prestador);
    await contactar(matias.id, prestador);
    const manana = diaChile(1);
    // Ya confirmada: mañana de 10:00 a 11:00.
    const primera = await proponer(camila.token, { servicioId: prestador.servicioId, fecha: manana, hora: "10:00", duracionMinutos: 60 });
    expect((await conSesion(prestador.token).post(`/citas/${primera.body.cita.id}/confirmar`)).status).toBe(200);
    // La nueva cae a las 10:30.
    const segunda = await proponer(matias.token, { servicioId: prestador.servicioId, fecha: manana, hora: "10:30" });

    const antes = await conSesion(prestador.token).get(`/citas/${segunda.body.cita.id}`);
    expect(antes.body.choques).toHaveLength(1);
    expect(antes.body.choques[0]).toMatchObject({ id: primera.body.cita.id, estado: "CONFIRMADA", otraParte: { nombre: "Camila" } });

    const confirmar = await conSesion(prestador.token).post(`/citas/${segunda.body.cita.id}/confirmar`);
    expect(confirmar.status).toBe(200);
    expect(confirmar.body.cita.estado).toBe("CONFIRMADA");
    expect(await prisma.cita.count({ where: { estado: "CONFIRMADA" } })).toBe(2);
  });

  it("sin superposición no hay aviso: termina 10:30, la otra empieza 10:30", async () => {
    const prestador = await crearPrestador();
    const camila = await crearCliente();
    const matias = await crearCliente();
    await contactar(camila.id, prestador);
    await contactar(matias.id, prestador);
    const manana = diaChile(1);
    const primera = await proponer(camila.token, { servicioId: prestador.servicioId, fecha: manana, hora: "09:30", duracionMinutos: 60 });
    await conSesion(prestador.token).post(`/citas/${primera.body.cita.id}/confirmar`);
    const segunda = await proponer(matias.token, { servicioId: prestador.servicioId, fecha: manana, hora: "10:30" });

    expect((await conSesion(prestador.token).get(`/citas/${segunda.body.cita.id}`)).body.choques).toEqual([]);
  });
});

describe("Zona horaria: se guarda en UTC y se muestra en hora de Chile", () => {
  async function proponerEn(fecha: string, hora: string) {
    const prestador = await crearPrestador();
    const cliente = await crearCliente();
    await contactar(cliente.id, prestador);
    const respuesta = await proponer(cliente.token, { servicioId: prestador.servicioId, fecha, hora });
    return { respuesta, prestador };
  }

  it("las 10:30 de enero (verano, UTC-3) y las 10:30 de junio (invierno, UTC-4) son instantes distintos en UTC", async () => {
    const enero = proximaFecha(1, 15);
    const junio = proximaFecha(6, 15);

    const deEnero = await proponerEn(enero, "10:30");
    const deJunio = await proponerEn(junio, "10:30");

    expect(deEnero.respuesta.body.cita.inicio).toBe(`${enero}T13:30:00.000Z`);
    expect(deJunio.respuesta.body.cita.inicio).toBe(`${junio}T14:30:00.000Z`);
    // La base guarda el instante (timestamptz): en UTC dice 13:30 y 14:30; en hora de Chile, las dos 10:30.
    const filas = await prisma.$queryRaw<{ utc: string; chile: string }[]>`
      SELECT to_char(inicio AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS utc,
             to_char(inicio AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD HH24:MI') AS chile
        FROM citas ORDER BY inicio`;
    expect(filas.map((fila) => fila.chile).sort()).toEqual([`${enero} 10:30`, `${junio} 10:30`].sort());
    expect(filas.map((fila) => fila.utc).sort()).toEqual([`${enero} 13:30`, `${junio} 14:30`].sort());
    // Y el correo dice la hora de Chile, no la de UTC.
    expect(bandeja().ultimoPara(deJunio.prestador.correo)?.cuerpo).toContain("10:30");
    expect(bandeja().ultimoPara(deJunio.prestador.correo)?.cuerpo).not.toContain("14:30");
  });

  it("una hora que no existe por el cambio a horario de verano se rechaza en el campo hora", async () => {
    // Primer domingo de septiembre del próximo año con septiembre por delante: a las 00:00 se salta a las 01:00.
    const base = proximaFecha(9, 1);
    const anio = Number(base.slice(0, 4));
    let dia = 1;
    while (new Date(Date.UTC(anio, 8, dia)).getUTCDay() !== 0) dia += 1;
    const domingo = `${anio}-09-${String(dia).padStart(2, "0")}`;

    const { respuesta } = await proponerEn(domingo, "00:30");

    expect(respuesta.status).toBe(400);
    expect(respuesta.body.error.detalles[0]).toMatchObject({ campo: "hora" });
  });
});

describe("Recordatorio del día anterior", () => {
  it("escribe a las dos partes de cada cita confirmada de mañana, una sola vez", async () => {
    const { prestador, cliente, id } = await escenario({ fecha: diaChile(1), hora: "15:00" });
    await conSesion(prestador.token).post(`/citas/${id}/confirmar`);
    // Otra confirmada, pero en tres días: todavía no se recuerda.
    const lejana = await escenario({ fecha: diaChile(3), hora: "15:00" });
    await conSesion(lejana.prestador.token).post(`/citas/${lejana.id}/confirmar`);
    bandeja().vaciar();

    const primera = await enviarRecordatorios();
    const segunda = await enviarRecordatorios();

    expect(primera).toEqual({ citas: 1, correos: 2 });
    expect(segunda).toEqual({ citas: 0, correos: 0 });
    expect(bandeja().ultimoPara(cliente.correo)?.asunto).toBe("Recordatorio: mañana tienes una cita con Pedro Soto Rivas");
    expect(bandeja().ultimoPara(prestador.correo)?.asunto).toBe("Recordatorio: mañana tienes una cita con Camila");
    expect(bandeja().ultimoPara(lejana.cliente.correo)).toBeNull();
  });
});

describe("Página del servicio y contactos del prestador", () => {
  it("el cliente con contacto puede proponer; con una propuesta abierta, la ve; el dueño, no", async () => {
    const prestador = await crearPrestador();
    const cliente = await crearCliente();
    const sinContacto = await crearCliente();
    await contactar(cliente.id, prestador);
    const ruta = `/citas/servicio/${prestador.servicioId}`;

    expect((await conSesion(cliente.token).get(ruta)).body).toEqual({ puedeProponer: true, motivo: null, propuestaAbierta: null });
    expect((await conSesion(sinContacto.token).get(ruta)).body).toEqual({ puedeProponer: false, motivo: "SIN_CONTACTO", propuestaAbierta: null });
    expect((await conSesion(prestador.token).get(ruta)).body).toEqual({ puedeProponer: false, motivo: "PROPIO", propuestaAbierta: null });

    await proponer(cliente.token, { servicioId: prestador.servicioId, fecha: diaChile(2), hora: "10:00" });
    const conAbierta = await conSesion(cliente.token).get(ruta);
    expect(conAbierta.body).toMatchObject({ puedeProponer: false, motivo: "PROPUESTA_ABIERTA", propuestaAbierta: { estado: "PROPUESTA" } });
  });

  it("el prestador ve a quienes lo contactaron, una vez cada uno, solo con el nombre de pila", async () => {
    const prestador = await crearPrestador();
    const camila = await crearCliente("Camila Torres Vidal");
    await contactar(camila.id, prestador);
    await contactar(camila.id, prestador);

    const respuesta = await conSesion(prestador.token).get("/citas/contactos");

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.contactos).toEqual([
      expect.objectContaining({ clienteId: camila.id, nombre: "Camila", servicio: { id: prestador.servicioId, titulo: "Mantención de calefont" } }),
    ]);
    expect(JSON.stringify(respuesta.body)).not.toContain(camila.correo);
    expect(JSON.stringify(respuesta.body)).not.toContain("Torres");
    // Un cliente no tiene esa lista.
    expect((await conSesion(camila.token).get("/citas/contactos")).status).toBe(403);
  });

  it("un servicio con citas no se puede borrar (409, no un error de la base)", async () => {
    const prestador = await crearPrestador();
    const otro = await nuevoServicio(prestador.perfilId, "Instalación de lavaplatos");
    const cliente = await crearCliente();
    // El contacto fue por el primer servicio; la cita, por el segundo.
    await contactar(cliente.id, prestador);
    expect((await proponer(cliente.token, { servicioId: otro, fecha: diaChile(2), hora: "10:00" })).status).toBe(201);

    const borrado = await request(app).delete(`/servicios/${otro}`).set("Authorization", `Bearer ${prestador.token}`);

    expect(borrado.status).toBe(409);
    expect(borrado.body.error.codigo).toBe("SERVICIO_CON_HISTORIAL");
  });
});
