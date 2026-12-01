import type { PrismaClient } from "../generated/prisma/client.js";
import { CATEGORIAS, COMUNAS, PLANES, REGIONES, TERMINOS_INICIALES, TIPOS_CREDENCIAL } from "./datos.js";
import { TERMINOS_2026_11 } from "./terminos.js";
import { TERMINOS_SUSCRIPCION_2026_12 } from "./terminosSuscripcion.js";

/** Todas las versiones publicadas, de la más antigua a la vigente. Rige la de vigenteDesde más reciente ya alcanzada. */
const VERSIONES_TERMINOS = [TERMINOS_INICIALES, TERMINOS_2026_11];
/** Los términos de la suscripción premium, aparte: se aceptan al contratar. */
const VERSIONES_TERMINOS_SUSCRIPCION = [TERMINOS_SUSCRIPCION_2026_12];

export interface ResumenMaestros {
  regiones: number;
  comunas: number;
  categorias: number;
  tiposCredencial: number;
  versionesTerminos: number;
  versionesTerminosSuscripcion: number;
  planes: number;
}

/**
 * Carga los datos maestros. Es idempotente: cada fila se busca por su clave
 * natural (código CUT, slug, código, versión) y se crea o se actualiza, así
 * que correrlo dos veces deja la base igual que correrlo una.
 *
 * Qué se actualiza y qué no:
 * - Nombres y orden se sincronizan con este código.
 * - "activa" / "activo" no se tocan al actualizar: los decide un
 *   administrador, y volver a correr el seed no debe deshacer esa decisión.
 * - Una versión de términos ya publicada no se modifica nunca (update vacío):
 *   es lo que alguien aceptó.
 *
 * Todo va en una transacción: si algo falla, no queda una carga a medias.
 * El límite de tiempo se sube de los 5 s por defecto a 2 min: son unos 370
 * upserts uno tras otro, y contra una base remota (Neon) cada uno paga un
 * viaje de red.
 */
export async function cargarMaestros(prisma: PrismaClient): Promise<ResumenMaestros> {
  return prisma.$transaction(async (tx) => {
    for (const { id, nombre, orden } of REGIONES) {
      await tx.region.upsert({ where: { id }, create: { id, nombre, orden }, update: { nombre, orden } });
    }

    for (const { id, nombre, regionId } of COMUNAS) {
      await tx.comuna.upsert({ where: { id }, create: { id, nombre, regionId }, update: { nombre, regionId } });
    }

    for (const { slug, nombre, orden } of CATEGORIAS) {
      await tx.categoria.upsert({ where: { slug }, create: { slug, nombre, orden }, update: { nombre, orden } });
    }

    for (const { codigo, ...resto } of TIPOS_CREDENCIAL) {
      await tx.tipoCredencial.upsert({ where: { codigo }, create: { codigo, ...resto }, update: resto });
    }

    for (const version of VERSIONES_TERMINOS) {
      await tx.versionTerminos.upsert({ where: { version: version.version }, create: version, update: {} });
    }

    for (const version of VERSIONES_TERMINOS_SUSCRIPCION) {
      await tx.versionTerminosSuscripcion.upsert({ where: { version: version.version }, create: version, update: {} });
    }

    // Se crean si faltan; si existen no se tocan: precio y límite son datos de la base.
    for (const plan of PLANES) {
      await tx.plan.upsert({ where: { codigo: plan.codigo }, create: plan, update: {} });
    }

    return {
      regiones: REGIONES.length,
      comunas: COMUNAS.length,
      categorias: CATEGORIAS.length,
      tiposCredencial: TIPOS_CREDENCIAL.length,
      versionesTerminos: VERSIONES_TERMINOS.length,
      versionesTerminosSuscripcion: VERSIONES_TERMINOS_SUSCRIPCION.length,
      planes: PLANES.length,
    };
  }, { timeout: 120_000, maxWait: 10_000 });
}
