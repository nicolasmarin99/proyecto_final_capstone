import type { Request, Response } from "express";
import { ErrorHttp } from "../../shared/errores.js";
import { esquemaActivar, esquemaCancelar, esquemaIdSuscripcion } from "./planes.schema.js";
import { activarPremium, cancelar, miPlan, vigentes } from "./planes.service.js";

function idDelUsuario(req: Request): string {
  if (!req.usuario) {
    throw new ErrorHttp(401, "NO_AUTENTICADO", "Debes iniciar sesión para continuar.");
  }
  return req.usuario.id;
}

export async function obtenerMiPlan(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  res.status(200).json(await miPlan(idDelUsuario(req)));
}

export async function listarVigentes(_req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  res.status(200).json(await vigentes());
}

export async function activar(req: Request, res: Response) {
  const datos = esquemaActivar.parse(req.body);
  res.status(201).json(await activarPremium(idDelUsuario(req), datos));
}

export async function cancelarSuscripcion(req: Request, res: Response) {
  const { id } = esquemaIdSuscripcion.parse(req.params);
  const { motivo } = esquemaCancelar.parse(req.body);
  res.status(200).json(await cancelar(idDelUsuario(req), id, motivo));
}
