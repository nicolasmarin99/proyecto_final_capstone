import type { Request, Response } from "express";
import { ErrorHttp } from "../../shared/errores.js";
import { esquemaCancelacion, esquemaIdCita, esquemaIdServicio, esquemaProponerCita, esquemaRechazo } from "./citas.schema.js";
import { agenda, cancelar, confirmar, contactosParaAgendar, detalle, estadoEnServicio, proponer, rechazar } from "./citas.service.js";

/** Sin try/catch: Express 5 entrega los rechazos al manejador central. El usuario sale del token. */
function idDelUsuario(req: Request): string {
  if (!req.usuario) {
    throw new ErrorHttp(401, "NO_AUTENTICADO", "Debes iniciar sesión para continuar.");
  }
  return req.usuario.id;
}

// La agenda es personal: ningún intermediario la guarda.
function sinCache(res: Response) {
  res.set("Cache-Control", "no-store");
}

export async function listar(req: Request, res: Response) {
  sinCache(res);
  res.status(200).json(await agenda(idDelUsuario(req)));
}

export async function crear(req: Request, res: Response) {
  const datos = esquemaProponerCita.parse(req.body);
  sinCache(res);
  res.status(201).json({ cita: await proponer(idDelUsuario(req), datos) });
}

export async function obtener(req: Request, res: Response) {
  const { id } = esquemaIdCita.parse(req.params);
  sinCache(res);
  res.status(200).json(await detalle(idDelUsuario(req), id));
}

export async function confirmarCita(req: Request, res: Response) {
  const { id } = esquemaIdCita.parse(req.params);
  sinCache(res);
  res.status(200).json(await confirmar(idDelUsuario(req), id));
}

export async function rechazarCita(req: Request, res: Response) {
  const { id } = esquemaIdCita.parse(req.params);
  const { motivo } = esquemaRechazo.parse(req.body ?? {});
  sinCache(res);
  res.status(200).json(await rechazar(idDelUsuario(req), id, motivo));
}

export async function cancelarCita(req: Request, res: Response) {
  const { id } = esquemaIdCita.parse(req.params);
  const { motivo } = esquemaCancelacion.parse(req.body);
  sinCache(res);
  res.status(200).json(await cancelar(idDelUsuario(req), id, motivo));
}

export async function enServicio(req: Request, res: Response) {
  const { servicioId } = esquemaIdServicio.parse(req.params);
  sinCache(res);
  res.status(200).json(await estadoEnServicio(idDelUsuario(req), servicioId));
}

export async function contactos(req: Request, res: Response) {
  sinCache(res);
  res.status(200).json(await contactosParaAgendar(idDelUsuario(req)));
}
