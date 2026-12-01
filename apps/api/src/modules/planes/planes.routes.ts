import { Router } from "express";
import { Rol } from "../../generated/prisma/client.js";
import { autenticar } from "../../middlewares/autenticar.js";
import { autorizar } from "../auth/auth.autorizar.js";
import { activar, cancelarSuscripcion, listarVigentes, obtenerMiPlan } from "./planes.controller.js";

// /prestadores/yo/plan — el plan del prestador con sesión.
export const rutasMiPlan = Router();
rutasMiPlan.get("/", autenticar, autorizar(Rol.PRESTADOR), obtenerMiPlan);

// /admin/suscripciones — SOLO un administrador activa o cancela. Un
// prestador no puede activarse el premium a sí mismo: eso llegará con la
// pasarela de pago, con origen PASARELA.
export const rutasSuscripcionesAdmin = Router();
const administrador = [autenticar, autorizar(Rol.ADMINISTRADOR)];
rutasSuscripcionesAdmin.get("/", ...administrador, listarVigentes);
rutasSuscripcionesAdmin.post("/", ...administrador, activar);
rutasSuscripcionesAdmin.post("/:id/cancelar", ...administrador, cancelarSuscripcion);
