import { Router } from "express";
import { Rol } from "../../generated/prisma/client.js";
import { autenticar } from "../../middlewares/autenticar.js";
import { autorizar } from "../auth/auth.autorizar.js";
import { activar, cancelarSuscripcion, listarVigentes, obtenerMiPlan } from "./planes.controller.js";

// /prestadores/yo/plan — el plan del prestador con sesión.
export const rutasMiPlan = Router();
rutasMiPlan.get("/", autenticar, autorizar(Rol.PRESTADOR), obtenerMiPlan);

// /admin/suscripciones — SOLO un administrador activa (a mano, origen
// MANUAL) o cancela. Un prestador no puede activarse el premium a sí mismo:
// lo contrata por la pasarela (pagos.routes.ts), y el premium llega recién
// con el pago confirmado.
export const rutasSuscripcionesAdmin = Router();
const administrador = [autenticar, autorizar(Rol.ADMINISTRADOR)];
rutasSuscripcionesAdmin.get("/", ...administrador, listarVigentes);
rutasSuscripcionesAdmin.post("/", ...administrador, activar);
rutasSuscripcionesAdmin.post("/:id/cancelar", ...administrador, cancelarSuscripcion);
