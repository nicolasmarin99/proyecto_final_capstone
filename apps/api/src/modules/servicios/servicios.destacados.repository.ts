import { prisma } from "../../db.js";
import { prestadorConCertificaciones } from "../certificaciones/certificaciones.publicas.js";
import { condicionPrestadorConDestacados } from "../planes/planes.repository.js";
import { columnasResumen } from "../valoraciones/valoraciones.resumen.js";
import type { FilaTarjeta } from "./servicios.busqueda.repository.js";
import { condicionServicioVisible } from "./servicios.visibilidad.js";

/*
  DESTACADOS: una franja APARTE de los resultados. Esta consulta es
  independiente de la del buscador (servicios.busqueda.repository.ts), que
  no sabe que los planes existen: el orden de los resultados no puede
  cambiar por el plan de nadie.
*/

export interface FilaDestacado extends FilaTarjeta {
  categoriaId: string;
  /** La comuna base del prestador: con la categoría, define el «cupo» (3 por combinación). */
  comunaBase: number;
  prestadorId: string;
}

/**
 * Candidatos a destacados, ya en el ORDEN DE ROTACIÓN de esta hora:
 * - la regla de visibilidad pública de siempre (servicios.visibilidad.ts):
 *   un premium sin identidad verificada no aparece;
 * - prestador con un plan con destacados vigente;
 * - los mismos filtros duros que el buscador (categoría, comuna, precio) y,
 *   si hay texto, la coincidencia por palabras.
 *
 * Rotación: ORDER BY md5(semilla || id). La semilla es la hora (cuántas
 * horas desde 1970): dentro de la misma hora el orden es siempre el mismo,
 * y al cambiar la hora cambia. Determinista, sin aleatorio puro y sin
 * escribir nada al leer. Los cupos se aplican después, en el servicio.
 */
export async function candidatosDestacados(p: {
  semilla: string;
  consulta: string | null;
  categoria: string | null;
  comuna: number | null;
  precioMax: number | null;
  comunasPorResultado: number;
  maximo: number;
}): Promise<FilaDestacado[]> {
  return prisma.$queryRaw<FilaDestacado[]>`
    WITH busqueda AS (
      SELECT t.q, (t.q IS NOT NULL AND numnode(t.q) > 0) AS con_texto
        FROM (SELECT to_tsquery('espanol_sin_tildes', ${p.consulta}::text) AS q) t
    )
    SELECT
      s.id,
      s.titulo,
      c.slug                     AS "categoriaSlug",
      c.nombre                   AS "categoriaNombre",
      s.categoria_personalizada  AS "categoriaPersonalizada",
      s.precio_desde             AS "precioDesde",
      s.precio_hasta             AS "precioHasta",
      s.unidad_precio::text      AS "unidadPrecio",
      u.nombre                   AS "prestadorNombre",
      (SELECT json_agg(json_build_object('id', x.id, 'nombre', x.nombre))
         FROM (SELECT co.id, co.nombre
                 FROM prestadores_comunas pc
                 JOIN comunas co ON co.id = pc.comuna_id
                WHERE pc.prestador_id = p.id
                ORDER BY (co.id = ${p.comuna}::int) IS TRUE DESC, co.nombre
                LIMIT ${p.comunasPorResultado}::int) x
      )                          AS comunas,
      (SELECT count(*)::int FROM prestadores_comunas pc WHERE pc.prestador_id = p.id) AS "totalComunas",
      ${prestadorConCertificaciones} AS "conCertificaciones",
      ${columnasResumen},
      (SELECT im.identificador
         FROM imagenes_servicio im
        WHERE im.servicio_id = s.id AND im.estado = 'VISIBLE'
        ORDER BY im.orden, im.creado_en
        LIMIT 1)                 AS "imagenIdentificador",
      s.categoria_id             AS "categoriaId",
      p.comuna_id                AS "comunaBase",
      s.prestador_id             AS "prestadorId"
    FROM servicios s
    JOIN categorias c          ON c.id = s.categoria_id
    JOIN perfiles_prestador p  ON p.id = s.prestador_id
    JOIN usuarios u            ON u.id = p.usuario_id
    CROSS JOIN busqueda b
   WHERE ${condicionServicioVisible}
     AND ${condicionPrestadorConDestacados}
     AND (${p.categoria}::text IS NULL OR c.slug = ${p.categoria}::text)
     AND (${p.comuna}::int IS NULL OR EXISTS (
            SELECT 1 FROM prestadores_comunas pc
             WHERE pc.prestador_id = p.id AND pc.comuna_id = ${p.comuna}::int))
     AND (${p.precioMax}::int IS NULL OR s.precio_desde <= ${p.precioMax}::int)
     AND (NOT b.con_texto
          OR s.busqueda @@ b.q
          OR to_tsvector('espanol_sin_tildes', c.nombre || ' ' || coalesce(s.categoria_personalizada, '')) @@ b.q)
   ORDER BY md5(${p.semilla}::text || s.id), s.id
   LIMIT ${p.maximo}::int
  `;
}
