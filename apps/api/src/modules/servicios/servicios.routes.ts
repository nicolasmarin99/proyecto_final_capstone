import { Router } from "express";
import { Rol } from "../../generated/prisma/client.js";
import { autenticar } from "../../middlewares/autenticar.js";
import { autorizar } from "../auth/auth.autorizar.js";
import { exigirCorreoVerificado } from "../auth/auth.exigirCorreoVerificado.js";
import { rutasImagenesServicio } from "../imagenes/imagenes.routes.js";
import { rutasReportesServicio } from "../reportes/reportes.routes.js";
import { rutasValoracionesServicio } from "../valoraciones/valoraciones.routes.js";
import {
  buscarServicios,
  crearServicio,
  editarServicio,
  eliminarServicio,
  servicioDestacados,
  listarCategorias,
  misServicios,
  servicioPublico,
} from "./servicios.controller.js";

export const rutasServicios = Router();

/** Escribir exige ser prestador y tener el correo confirmado. */
const prestadorVerificado = [autenticar, autorizar(Rol.PRESTADOR), exigirCorreoVerificado];

// /mios antes que /:id: si no, Express tomaría "mios" como un id.
rutasServicios.get("/mios", autenticar, autorizar(Rol.PRESTADOR), misServicios);
// Búsqueda pública: sin sesión, solo lo publicado (ver servicios.service.ts).
rutasServicios.get("/", buscarServicios);
// Antes que /:id. Una franja APARTE de los resultados: no cambia su orden.
rutasServicios.get("/destacados", servicioDestacados);
rutasServicios.get("/:id", servicioPublico);
rutasServicios.post("/", ...prestadorVerificado, crearServicio);
rutasServicios.put("/:id", ...prestadorVerificado, editarServicio);
rutasServicios.delete("/:id", ...prestadorVerificado, eliminarServicio);
// Fotos de trabajos: /servicios/:id/imagenes (ver imagenes.routes.ts).
rutasServicios.use("/:id/imagenes", rutasImagenesServicio);
// Reportes de usuarios: /servicios/:id/reportes (ver reportes.routes.ts).
rutasServicios.use("/:id/reportes", rutasReportesServicio);
// Valoraciones de ese servicio: /servicios/:id/valoraciones (ver valoraciones.routes.ts).
rutasServicios.use("/:id/valoraciones", rutasValoracionesServicio);

// /categorias: pública, para el selector del formulario.
export const rutasCategorias = Router();

rutasCategorias.get("/", listarCategorias);
