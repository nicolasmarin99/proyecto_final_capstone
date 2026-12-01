import { Algorithm, hash } from "@node-rs/argon2";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app.js";
import { prisma } from "../../src/db.js";
import type { Rol } from "../../src/generated/prisma/client.js";
import { cargarMaestros } from "../../src/maestros/cargarMaestros.js";
import { destacados } from "../../src/modules/servicios/servicios.service.js";
import { TERMINOS_ACEPTADOS } from "../terminos.js";

const CONTRASENA = "contrasena-segura-123";
const SANTIAGO = 13101;
const PROVIDENCIA = 13123;
const DIA_MS = 24 * 60 * 60 * 1000;
const HORA_MS = 60 * 60 * 1000;

const SERVICIO = {
  categoria: "gasfiteria",
  titulo: "Gasfitería a domicilio",
  descripcion: "Reparación de calefont, filtraciones y destapes en toda la comuna.",
  precioDesde: 25000,
  precioHasta: 60000,
  unidadPrecio: "POR_SERVICIO",
  estado: "PUBLICADO",
};

async function vaciar() {
  // TRUNCATE no dispara los triggers de fila: es como se limpia una bitácora en las pruebas.
  await prisma.$executeRaw`TRUNCATE usuarios CASCADE`;
}

beforeAll(async () => {
  await cargarMaestros(prisma);
});
beforeEach(vaciar);
afterAll(async () => {
  await vaciar();
  // Por si una prueba cambió el precio: se deja como lo cargan los maestros.
  await prisma.plan.update({ where: { codigo: "PREMIUM" }, data: { precioMensual: 4990 } });
});

let secuencia = 0;

async function crearUsuario(rol: Rol, opciones: { rutVerificado?: boolean; nombre?: string } = {}) {
  secuencia += 1;
  const correo = `planes${secuencia}@ejemplo.cl`;
  const usuario = await prisma.usuario.create({
    data: {
      ...TERMINOS_ACEPTADOS,
      correo,
      nombre: opciones.nombre ?? `Persona ${secuencia}`,
      rol,
      rut: rol === "PRESTADOR" ? `${23000000 + secuencia}-K` : null,
      rutVerificado: opciones.rutVerificado ?? rol === "PRESTADOR",
      correoVerificado: true,
      hashContrasena: await hash(CONTRASENA, { algorithm: Algorithm.Argon2id }),
    },
  });
  const login = await request(app).post("/auth/login").send({ correo, contrasena: CONTRASENA });
  expect(login.status).toBe(200);
  return { ...usuario, token: String(login.body.accessToken) };
}

/** Prestador listo para publicar (identidad verificada y una comuna), o no, según `identidad`. */
async function crearPrestador(opciones: { identidad?: boolean; comuna?: number; nombre?: string } = {}) {
  const usuario = await crearUsuario("PRESTADOR", { rutVerificado: opciones.identidad ?? true, nombre: opciones.nombre });
  const comuna = opciones.comuna ?? SANTIAGO;
  const perfil = await prisma.perfilPrestador.create({
    data: { usuarioId: usuario.id, comunaId: comuna, telefono: "+56912345678", comunasAtencion: { create: [{ comunaId: comuna }] } },
  });
  return { ...usuario, perfilId: perfil.id };
}

/** Servicios que el prestador ya tenía, escritos directo en la base (como los anteriores a esta regla). */
async function serviciosPrevios(perfilId: string, cantidad: number, estado: "PUBLICADO" | "PAUSADO" = "PUBLICADO") {
  const categoria = await prisma.categoria.findUniqueOrThrow({ where: { slug: "gasfiteria" } });
  const ids: string[] = [];
  for (let i = 0; i < cantidad; i += 1) {
    const servicio = await prisma.servicio.create({
      data: { prestadorId: perfilId, categoriaId: categoria.id, titulo: `Servicio previo ${i + 1}`, descripcion: "Trabajo de gasfitería a domicilio, con garantía.", estado },
    });
    ids.push(servicio.id);
  }
  return ids;
}

/** Una suscripción premium escrita en la base, con el término a elección. */
async function premiumDirecto(usuarioId: string, terminoEn: number = 30 * DIA_MS) {
  const premium = await prisma.plan.findUniqueOrThrow({ where: { codigo: "PREMIUM" } });
  const termino = new Date(Date.now() + terminoEn);
  return prisma.suscripcion.create({
    data: { usuarioId, planId: premium.id, estado: "ACTIVA", origen: "MANUAL", inicio: new Date(termino.getTime() - 60 * DIA_MS), termino },
  });
}

const crear = (token: string, cuerpo: object = SERVICIO) => request(app).post("/servicios").set("Authorization", `Bearer ${token}`).send(cuerpo);
const editar = (token: string, id: string, cuerpo: object) => request(app).put(`/servicios/${id}`).set("Authorization", `Bearer ${token}`).send(cuerpo);
const buscarPublico = (consulta = "") => request(app).get(`/servicios${consulta}`);
const idsDeBusqueda = async (consulta = "") => ((await buscarPublico(consulta)).body.resultados as { id: string }[]).map((r) => r.id);
const franja = (consulta = "") => request(app).get(`/servicios/destacados${consulta}`);

describe("El límite de servicios del plan gratuito", () => {
  it("un prestador gratuito con 1 servicio publica el segundo", async () => {
    const prestador = await crearPrestador();
    expect((await crear(prestador.token)).status).toBe(201);

    const segundo = await crear(prestador.token, { ...SERVICIO, titulo: "Destape de cañerías" });

    expect(segundo.status).toBe(201);
    expect(segundo.body.servicio.estado).toBe("PUBLICADO");
  });

  it("con 2 servicios, el tercero se rechaza con un error específico que dice cuántos tiene, su límite y qué ofrece premium", async () => {
    const prestador = await crearPrestador();
    await crear(prestador.token);
    await crear(prestador.token, { ...SERVICIO, titulo: "Destape de cañerías" });

    const tercero = await crear(prestador.token, { ...SERVICIO, titulo: "Instalación de lavaplatos" });

    expect(tercero.status).toBe(409);
    expect(tercero.body.error.codigo).toBe("LIMITE_DE_PLAN");
    expect(tercero.body.error.mensaje).toMatch(/permite 2 servicios y ya tienes 2/);
    expect(tercero.body.error.mensaje).toMatch(/plan Premium puedes tener servicios ilimitados/);
    expect(await prisma.servicio.count({ where: { prestadorId: prestador.perfilId } })).toBe(2);
  });

  it("UN PRESTADOR QUE YA TENÍA 5 SERVICIOS LOS CONSERVA TODOS VISIBLES, y solo se le impide publicar el sexto", async () => {
    const prestador = await crearPrestador();
    const previos = await serviciosPrevios(prestador.perfilId, 5);

    const sexto = await crear(prestador.token, { ...SERVICIO, titulo: "El sexto servicio" });

    expect(sexto.status).toBe(409);
    expect(sexto.body.error.mensaje).toMatch(/ya tienes 5/);
    expect((await idsDeBusqueda()).sort()).toEqual([...previos].sort());
    for (const id of previos) expect((await request(app).get(`/servicios/${id}`)).status).toBe(200);
  });

  it("editar, pausar y reactivar un servicio existente estando sobre el límite: siempre funciona", async () => {
    const prestador = await crearPrestador();
    const [primero] = await serviciosPrevios(prestador.perfilId, 5);

    const editado = await editar(prestador.token, primero!, { ...SERVICIO, titulo: "Título nuevo del primero" });
    const pausado = await editar(prestador.token, primero!, { ...SERVICIO, estado: "PAUSADO" });
    const reactivado = await editar(prestador.token, primero!, { ...SERVICIO, estado: "PUBLICADO" });

    expect(editado.status).toBe(200);
    expect(pausado.body.servicio.estado).toBe("PAUSADO");
    expect(reactivado.status).toBe(200);
    expect(reactivado.body.servicio.estado).toBe("PUBLICADO");
  });

  it("los pausados ocupan cupo: pausar uno no libera espacio para crear otro y después reactivar los dos", async () => {
    const prestador = await crearPrestador();
    await serviciosPrevios(prestador.perfilId, 1, "PUBLICADO");
    await serviciosPrevios(prestador.perfilId, 1, "PAUSADO");

    const otro = await crear(prestador.token, { ...SERVICIO, estado: "PAUSADO" });

    expect(otro.status).toBe(409);
    expect(otro.body.error.codigo).toBe("LIMITE_DE_PLAN");
  });

  it("eliminar un servicio sí libera su cupo", async () => {
    const prestador = await crearPrestador();
    const [uno] = await serviciosPrevios(prestador.perfilId, 2);
    expect((await request(app).delete(`/servicios/${uno}`).set("Authorization", `Bearer ${prestador.token}`)).status).toBe(204);

    expect((await crear(prestador.token)).status).toBe(201);
  });

  it("dos altas simultáneas con un solo cupo libre: entra una, no las dos", async () => {
    const prestador = await crearPrestador();
    await serviciosPrevios(prestador.perfilId, 1);

    const respuestas = await Promise.all([crear(prestador.token, { ...SERVICIO, titulo: "Alta simultánea A" }), crear(prestador.token, { ...SERVICIO, titulo: "Alta simultánea B" })]);

    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.servicio.count({ where: { prestadorId: prestador.perfilId } })).toBe(2);
  });
});

describe("Plan premium y vencimiento", () => {
  it("un prestador premium publica sin límite", async () => {
    const prestador = await crearPrestador();
    await premiumDirecto(prestador.id);

    for (let i = 0; i < 4; i += 1) {
      expect((await crear(prestador.token, { ...SERVICIO, titulo: `Servicio premium número ${i + 1}` })).status).toBe(201);
    }
  });

  it("al vencer su suscripción, sus servicios siguen visibles pero no puede publicar uno nuevo; queda VENCIDA y en la bitácora", async () => {
    const prestador = await crearPrestador();
    const suscripcion = await premiumDirecto(prestador.id);
    for (let i = 0; i < 3; i += 1) await crear(prestador.token, { ...SERVICIO, titulo: `Servicio premium número ${i + 1}` });
    // El término llega: ayer.
    await prisma.suscripcion.update({ where: { id: suscripcion.id }, data: { termino: new Date(Date.now() - DIA_MS) } });

    const nuevo = await crear(prestador.token, { ...SERVICIO, titulo: "Uno más tras vencer" });
    const plan = await request(app).get("/prestadores/yo/plan").set("Authorization", `Bearer ${prestador.token}`);

    expect(nuevo.status).toBe(409);
    expect(nuevo.body.error.mensaje).toMatch(/plan Gratuito permite 2 servicios y ya tienes 3/);
    expect((await idsDeBusqueda()).length).toBe(3);
    expect(plan.body).toMatchObject({ plan: { codigo: "GRATUITO" }, suscripcion: null, serviciosQueOcupanCupo: 3, puedeAgregarOtro: false });
    // Se cerró al consultar, con su evento del sistema.
    expect((await prisma.suscripcion.findUniqueOrThrow({ where: { id: suscripcion.id } })).estado).toBe("VENCIDA");
    expect(await prisma.eventoSuscripcion.findMany({ where: { suscripcionId: suscripcion.id }, select: { tipo: true, autorId: true } })).toEqual([
      { tipo: "VENCIMIENTO", autorId: null },
    ]);
  });

  it("«Mi plan» muestra el plan, el término, cuántos servicios usa y la comparación; el precio sale de la base", async () => {
    const prestador = await crearPrestador();
    await serviciosPrevios(prestador.perfilId, 5);
    await prisma.plan.update({ where: { codigo: "PREMIUM" }, data: { precioMensual: 5990 } });

    const respuesta = await request(app).get("/prestadores/yo/plan").set("Authorization", `Bearer ${prestador.token}`);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toMatchObject({
      plan: { codigo: "GRATUITO", limiteServicios: 2, precioMensual: 0 },
      suscripcion: null,
      serviciosQueOcupanCupo: 5,
      puedeAgregarOtro: false,
    });
    expect(respuesta.body.planes).toEqual([
      expect.objectContaining({ codigo: "GRATUITO", limiteServicios: 2, conDestacados: false }),
      expect.objectContaining({ codigo: "PREMIUM", precioMensual: 5990, limiteServicios: null, conDestacados: true }),
    ]);
    await prisma.plan.update({ where: { codigo: "PREMIUM" }, data: { precioMensual: 4990 } });
  });
});

describe("Administración de suscripciones", () => {
  const activar = (token: string, cuerpo: object) => request(app).post("/admin/suscripciones").set("Authorization", `Bearer ${token}`).send(cuerpo);

  it("SOLO UN ADMINISTRADOR ACTIVA O CANCELA: un prestador o un cliente reciben 403", async () => {
    const prestador = await crearPrestador();
    const cliente = await crearUsuario("CLIENTE");
    const suscripcion = await premiumDirecto(prestador.id);

    for (const quien of [prestador, cliente]) {
      expect((await activar(quien.token, { correo: prestador.correo, meses: 12, motivo: "Me lo activo yo mismo." })).status).toBe(403);
      expect((await request(app).post(`/admin/suscripciones/${suscripcion.id}/cancelar`).set("Authorization", `Bearer ${quien.token}`).send({ motivo: "Quiero cancelarla." })).status).toBe(403);
      expect((await request(app).get("/admin/suscripciones").set("Authorization", `Bearer ${quien.token}`)).status).toBe(403);
    }
    expect(await prisma.suscripcion.count()).toBe(1);
    expect(await prisma.eventoSuscripcion.count()).toBe(0);
  });

  it("el administrador activa el premium por N meses: origen MANUAL, y queda en la bitácora con quién y por qué", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const prestador = await crearPrestador();

    const respuesta = await activar(admin.token, { correo: prestador.correo, meses: 3, motivo: "Convenio de lanzamiento." });

    expect(respuesta.status).toBe(201);
    const suscripcion = await prisma.suscripcion.findFirstOrThrow({ where: { usuarioId: prestador.id }, include: { eventos: true, plan: true } });
    expect(suscripcion).toMatchObject({ estado: "ACTIVA", origen: "MANUAL", plan: { codigo: "PREMIUM" } });
    const meses = (suscripcion.termino.getTime() - suscripcion.inicio.getTime()) / DIA_MS;
    expect(meses).toBeGreaterThanOrEqual(89);
    expect(meses).toBeLessThanOrEqual(92);
    expect(suscripcion.eventos).toEqual([expect.objectContaining({ tipo: "ACTIVACION", autorId: admin.id, motivo: "Convenio de lanzamiento." })]);
    // Ya puede publicar sin límite.
    await serviciosPrevios(prestador.perfilId, 2);
    expect((await crear(prestador.token)).status).toBe(201);
  });

  it("una segunda activación con una suscripción activa: 409, y la base tampoco acepta dos activas", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const prestador = await crearPrestador();
    await activar(admin.token, { correo: prestador.correo, meses: 1, motivo: "Primera activación." });

    const segunda = await activar(admin.token, { correo: prestador.correo, meses: 1, motivo: "Segunda activación." });

    expect(segunda.status).toBe(409);
    expect(segunda.body.error.codigo).toBe("SUSCRIPCION_ACTIVA");
    await expect(premiumDirecto(prestador.id)).rejects.toThrow();
    expect(await prisma.suscripcion.count({ where: { usuarioId: prestador.id, estado: "ACTIVA" } })).toBe(1);
  });

  it("solo a prestadores, y con motivo", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const cliente = await crearUsuario("CLIENTE");
    const prestador = await crearPrestador();

    expect((await activar(admin.token, { correo: cliente.correo, meses: 1, motivo: "No es prestador." })).status).toBe(404);
    expect((await activar(admin.token, { correo: prestador.correo, meses: 1 })).status).toBe(400);
    expect((await activar(admin.token, { correo: prestador.correo, meses: 0, motivo: "Cero meses no." })).status).toBe(400);
  });

  it("cancelar exige motivo y deja CANCELADA, con su evento; el prestador vuelve al plan gratuito", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const prestador = await crearPrestador();
    const suscripcion = await premiumDirecto(prestador.id);
    const cancelar = (cuerpo: object) => request(app).post(`/admin/suscripciones/${suscripcion.id}/cancelar`).set("Authorization", `Bearer ${admin.token}`).send(cuerpo);

    expect((await cancelar({})).status).toBe(400);
    const respuesta = await cancelar({ motivo: "Lo pidió el prestador." });

    expect(respuesta.status).toBe(200);
    expect((await prisma.suscripcion.findUniqueOrThrow({ where: { id: suscripcion.id } })).estado).toBe("CANCELADA");
    expect(await prisma.eventoSuscripcion.findMany({ where: { suscripcionId: suscripcion.id }, select: { tipo: true, autorId: true, motivo: true } })).toEqual([
      { tipo: "CANCELACION", autorId: admin.id, motivo: "Lo pidió el prestador." },
    ]);
    expect((await request(app).get("/prestadores/yo/plan").set("Authorization", `Bearer ${prestador.token}`)).body.plan.codigo).toBe("GRATUITO");
    expect((await cancelar({ motivo: "Otra vez, por si acaso." })).status).toBe(409);
  });

  it("el listado trae las vigentes con su término, y marca las que vencen en los próximos 7 días", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const pronto = await crearPrestador({ nombre: "Vence Pronto" });
    const lejos = await crearPrestador({ nombre: "Vence Lejos" });
    const vencida = await crearPrestador({ nombre: "Ya Vencida" });
    await premiumDirecto(pronto.id, 3 * DIA_MS);
    await premiumDirecto(lejos.id, 60 * DIA_MS);
    await premiumDirecto(vencida.id, -DIA_MS);

    const respuesta = await request(app).get("/admin/suscripciones").set("Authorization", `Bearer ${admin.token}`);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.suscripciones.map((s: { prestador: { nombre: string }; venceProntamente: boolean }) => [s.prestador.nombre, s.venceProntamente])).toEqual([
      ["Vence Pronto", true],
      ["Vence Lejos", false],
    ]);
  });
});

describe("Reglas que impone la base", () => {
  it("la bitácora de eventos de suscripción rechaza UPDATE y DELETE", async () => {
    const admin = await crearUsuario("ADMINISTRADOR");
    const prestador = await crearPrestador();
    await request(app).post("/admin/suscripciones").set("Authorization", `Bearer ${admin.token}`).send({ correo: prestador.correo, meses: 1, motivo: "Activación de prueba." });
    const evento = await prisma.eventoSuscripcion.findFirstOrThrow();

    await expect(prisma.eventoSuscripcion.update({ where: { id: evento.id }, data: { motivo: "Motivo reescrito." } })).rejects.toThrow("solo admite inserciones");
    await expect(prisma.eventoSuscripcion.delete({ where: { id: evento.id } })).rejects.toThrow("solo admite inserciones");
    expect(await prisma.eventoSuscripcion.findUniqueOrThrow({ where: { id: evento.id } })).toMatchObject({ motivo: "Activación de prueba." });
  });

  it("un usuario no puede tener dos suscripciones activas (índice único parcial)", async () => {
    const prestador = await crearPrestador();
    await premiumDirecto(prestador.id);

    await expect(premiumDirecto(prestador.id, 90 * DIA_MS)).rejects.toThrow(/Unique constraint|usuario_id/);
    // Una vencida o cancelada no estorba: son historia.
    const premium = await prisma.plan.findUniqueOrThrow({ where: { codigo: "PREMIUM" } });
    await prisma.suscripcion.create({ data: { usuarioId: prestador.id, planId: premium.id, estado: "VENCIDA", origen: "MANUAL", inicio: new Date(Date.now() - 90 * DIA_MS), termino: new Date(Date.now() - 60 * DIA_MS) } });
  });

  it("la fecha de término no puede ser anterior a la de inicio", async () => {
    const prestador = await crearPrestador();
    const premium = await prisma.plan.findUniqueOrThrow({ where: { codigo: "PREMIUM" } });

    await expect(
      prisma.suscripcion.create({ data: { usuarioId: prestador.id, planId: premium.id, origen: "MANUAL", inicio: new Date(), termino: new Date(Date.now() - DIA_MS) } }),
    ).rejects.toThrow("suscripciones_termino_desde_inicio");
  });
});

describe("Destacados", () => {
  it("solo premium que cumplen la regla de visibilidad: un premium con identidad NO verificada no aparece", async () => {
    const visible = await crearPrestador({ nombre: "Premium Verificado" });
    const sinIdentidad = await crearPrestador({ identidad: false, nombre: "Premium Sin Identidad" });
    const gratuito = await crearPrestador({ nombre: "Gratuito Verificado" });
    for (const p of [visible, sinIdentidad, gratuito]) await serviciosPrevios(p.perfilId, 1);
    await premiumDirecto(visible.id);
    await premiumDirecto(sinIdentidad.id);

    const respuesta = await franja("?lugar=portada");

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.destacados.map((d: { prestador: { nombre: string } }) => d.prestador.nombre)).toEqual(["Premium Verificado"]);
  });

  it("los destacados respetan la regla de visibilidad: ni servicios pausados, ni cuentas suspendidas, ni premium vencidos", async () => {
    const pausado = await crearPrestador();
    const suspendido = await crearPrestador();
    const vencido = await crearPrestador();
    await serviciosPrevios(pausado.perfilId, 1, "PAUSADO");
    await serviciosPrevios(suspendido.perfilId, 1);
    await serviciosPrevios(vencido.perfilId, 1);
    await premiumDirecto(pausado.id);
    await premiumDirecto(suspendido.id);
    await premiumDirecto(vencido.id, -HORA_MS);
    await prisma.usuario.update({ where: { id: suspendido.id }, data: { activo: false } });

    expect((await franja("?lugar=portada")).body.destacados).toEqual([]);
  });

  it("con 5 premium en una categoría y comuna, se muestran exactamente 3, en la búsqueda y en la portada", async () => {
    for (let i = 0; i < 5; i += 1) {
      const prestador = await crearPrestador({ nombre: `Premium ${i + 1}` });
      await serviciosPrevios(prestador.perfilId, 1);
      await premiumDirecto(prestador.id);
    }

    const enBusqueda = await franja(`?categoria=gasfiteria&comuna=${SANTIAGO}`);
    const enPortada = await franja("?lugar=portada");

    expect(enBusqueda.body.destacados).toHaveLength(3);
    expect(enPortada.body.destacados).toHaveLength(3);
  });

  it("filtra como la búsqueda: un premium de otra comuna no aparece en la franja de esta", async () => {
    const deSantiago = await crearPrestador({ nombre: "De Santiago" });
    const deProvidencia = await crearPrestador({ comuna: PROVIDENCIA, nombre: "De Providencia" });
    for (const p of [deSantiago, deProvidencia]) {
      await serviciosPrevios(p.perfilId, 1);
      await premiumDirecto(p.id);
    }

    const respuesta = await franja(`?comuna=${PROVIDENCIA}`);

    expect(respuesta.body.destacados.map((d: { prestador: { nombre: string } }) => d.prestador.nombre)).toEqual(["De Providencia"]);
  });

  it("la rotación es estable dentro de la misma hora y cambia entre horas", async () => {
    for (let i = 0; i < 6; i += 1) {
      const prestador = await crearPrestador({ nombre: `Rotación ${i + 1}`, comuna: i < 3 ? SANTIAGO : PROVIDENCIA });
      await serviciosPrevios(prestador.perfilId, 1);
      await premiumDirecto(prestador.id);
    }
    const filtros = { lugar: "busqueda" as const };
    const inicioDeHora = Math.floor(Date.now() / HORA_MS) * HORA_MS;
    const ids = async (instante: number) => (await destacados(filtros, new Date(instante))).destacados.map((d) => d.id);

    // Dentro de la misma hora: siempre el mismo orden.
    const alComienzo = await ids(inicioDeHora + 1000);
    expect(await ids(inicioDeHora + 30 * 60 * 1000)).toEqual(alComienzo);
    expect(await ids(inicioDeHora + HORA_MS - 1000)).toEqual(alComienzo);
    // Entre horas cambia: a lo largo de un día, la franja de 3 muestra a más de 3 prestadores distintos.
    const vistos = new Set<string>();
    let cambios = 0;
    let anterior = alComienzo.join();
    for (let h = 1; h <= 24; h += 1) {
      const lista = await ids(inicioDeHora + h * HORA_MS + 1000);
      lista.forEach((id) => vistos.add(id));
      if (lista.join() !== anterior) cambios += 1;
      anterior = lista.join();
    }
    expect(cambios).toBeGreaterThan(0);
    expect(vistos.size).toBeGreaterThan(3);
  });

  it("sin premium que mostrar, la franja viene vacía (y la web no la dibuja)", async () => {
    const gratuito = await crearPrestador();
    await serviciosPrevios(gratuito.perfilId, 2);

    expect((await franja()).body).toEqual({ destacados: [] });
  });
});

describe("El buscador no cambia por el plan", () => {
  it("EL ORDEN DE LOS RESULTADOS ES IDÉNTICO con y sin prestadores premium", async () => {
    const prestadores = [];
    for (let i = 0; i < 4; i += 1) {
      const prestador = await crearPrestador({ nombre: `Orden ${i + 1}` });
      const categoria = await prisma.categoria.findUniqueOrThrow({ where: { slug: "gasfiteria" } });
      for (let j = 0; j < 2; j += 1) {
        await prisma.servicio.create({
          data: {
            prestadorId: prestador.perfilId,
            categoriaId: categoria.id,
            titulo: `Gasfitería ${i}-${j}`,
            descripcion: j === 0 ? "Calefont y filtraciones a domicilio." : "Destapes de cañerías con máquina.",
            precioDesde: 10000 * (i + j + 1),
            unidadPrecio: "POR_SERVICIO",
            estado: "PUBLICADO",
            creadoEn: new Date(Date.now() - (i * 2 + j) * HORA_MS),
          },
        });
      }
      prestadores.push(prestador);
    }
    const consultas = ["", "?orden=precio", "?q=calefont", `?comuna=${SANTIAGO}&categoria=gasfiteria`];
    const antes = await Promise.all(consultas.map((consulta) => idsDeBusqueda(consulta)));

    // Dos de los cuatro pasan a premium: entran a la franja de destacados...
    await premiumDirecto(prestadores[2]!.id);
    await premiumDirecto(prestadores[3]!.id);
    expect((await franja()).body.destacados.length).toBeGreaterThan(0);

    // ...pero los resultados del buscador quedan exactamente en el mismo orden.
    const despues = await Promise.all(consultas.map((consulta) => idsDeBusqueda(consulta)));
    expect(despues).toEqual(antes);
    expect(antes[0]).toHaveLength(8);
  });
});
