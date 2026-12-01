import { Router } from "express";
import { Rol } from "../../generated/prisma/client.js";
import { autenticar } from "../../middlewares/autenticar.js";
import { autorizar } from "../auth/auth.autorizar.js";
import { exigirCorreoVerificado } from "../auth/auth.exigirCorreoVerificado.js";
import { cancelarCita, confirmarCita, contactos, crear, enServicio, listar, obtener, rechazarCita } from "./citas.controller.js";

/*
  /citas — la agenda de cada cuenta. Todas las rutas hablan solo de citas en
  que quien tiene la sesión es una de las dos partes: a una cita ajena, 403
  (citas.service.ts, citaPropia).

  Cliente y prestador usan las mismas rutas: el rol de cada uno EN la cita
  sale de la cita, no de la cuenta (un prestador también contrata a otros).
  Un administrador no agenda.
*/
export const rutasCitas = Router();

const partes = [autenticar, autorizar(Rol.CLIENTE, Rol.PRESTADOR)];

rutasCitas.get("/", ...partes, listar);
// Proponer manda un correo a la otra persona: exige el correo confirmado, para que no sirva de spam.
rutasCitas.post("/", ...partes, exigirCorreoVerificado, crear);
// Para la página de un servicio: si quien mira puede proponer una cita.
rutasCitas.get("/servicio/:servicioId", ...partes, enServicio);
// Quienes contactaron al prestador, para proponerles una cita.
rutasCitas.get("/contactos", autenticar, autorizar(Rol.PRESTADOR), contactos);
rutasCitas.get("/:id", ...partes, obtener);
rutasCitas.post("/:id/confirmar", ...partes, confirmarCita);
rutasCitas.post("/:id/rechazar", ...partes, rechazarCita);
rutasCitas.post("/:id/cancelar", ...partes, cancelarCita);
