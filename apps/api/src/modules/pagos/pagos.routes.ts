import express, { Router } from "express";
import { Rol } from "../../generated/prisma/client.js";
import { autenticar } from "../../middlewares/autenticar.js";
import { autorizar } from "../auth/auth.autorizar.js";
import {
  cancelarMiSuscripcion,
  contratarPremium,
  exigirFirmaConfirmacion,
  exigirFirmaRetorno,
  listarPagos,
  obtenerTerminosSuscripcion,
  recibirConfirmacion,
  recibirRetorno,
} from "./pagos.controller.js";

/*
  /pagos/notificaciones — PÚBLICAS: las llama Flow (o el navegador que
  vuelve de Flow) desde internet, sin sesión.

  El orden de los middlewares ES la regla de seguridad: primero la firma de
  la URL, DESPUÉS el parser del formulario. Un aviso sin firma válida nunca
  llega a leerse. Este router se monta en app.ts antes de express.json(),
  así que ningún parser global toca el cuerpo antes de la firma.
*/
const formulario = express.urlencoded({ extended: false, limit: "4kb", parameterLimit: 10 });

export const rutasNotificacionesPago = Router();
rutasNotificacionesPago.post("/confirmacion", exigirFirmaConfirmacion, formulario, recibirConfirmacion);
rutasNotificacionesPago.post("/retorno", exigirFirmaRetorno, formulario, recibirRetorno);
rutasNotificacionesPago.get("/retorno", exigirFirmaRetorno, recibirRetorno);

// /terminos/suscripcion — el texto vigente, para leerlo antes de contratar.
export const rutasTerminosSuscripcion = Router();
rutasTerminosSuscripcion.get("/", obtenerTerminosSuscripcion);

// /prestadores/yo/plan/... — el prestador contrata o cancela lo suyo.
export const rutasContratacionPlan = Router();
rutasContratacionPlan.post("/contratar", autenticar, autorizar(Rol.PRESTADOR), contratarPremium);
rutasContratacionPlan.post("/cancelar", autenticar, autorizar(Rol.PRESTADOR), cancelarMiSuscripcion);

// /admin/pagos — solo administradores.
export const rutasPagosAdmin = Router();
rutasPagosAdmin.get("/", autenticar, autorizar(Rol.ADMINISTRADOR), listarPagos);
